// msvcr71's _CIpow (x ** y on the x87 stack) as a real PC computes it
// (user decision D4: where Unicorn's x87 differs from hardware, follow the
// hardware; the oracle is corrected to match, tools/match-oracle/groups_p3p.py).
//
// The DLL's x87 path, with the control word the game sets at start-up
// (0x027f: 53-bit precision control, round to nearest), for x > 0 and y
// finite and non-zero:
//   fyl2x           t = y * log2(x)      64-bit result (PC does not apply)
//   frndint         r = round(t), ties to even
//   fsubr / fchs    d = t - r            rounded to 53 bits (PC 53)
//   f2xm1           e = 2 ** d - 1       64-bit result (PC does not apply)
//   fld1 / faddp    s = 1 + e            rounded to 53 bits (PC 53)
//   fscale          s * 2 ** r           exact
// Each step is modelled as the correctly rounded result at its precision.
// fyl2x and f2xm1 are evaluated in BigInt fixed point to ~200 bits and
// rounded only when the error bound cannot straddle a rounding boundary
// (otherwise this throws rather than guess).
//
// Unicorn works fyl2x and f2xm1 out in doubles with the host libm, so its
// results are often an ulp or more off: pow(200, 2) is 39999.99999999998
// there (ftol: 39999). On the gaps 0..3000000, 2909654 of Unicorn's results
// are not gap * gap (-30 to +47 ulps) and 890303 truncate to gap * gap - 1;
// this model gives exactly gap * gap for every gap up to
// 94906265 (the largest whose square fits 53 bits), and so does the SSE2
// pow msvcr71 runs on an SSE2 CPU. The model agrees with the Python one
// (groups_p3p.ci_pow) on every gap 0..3000000 and the edge cases.
(function (root) {
  'use strict';

  const P = 200;                       // fixed-point fraction bits for the series
  const LN2_BITS = 1400;
  const one = 1n;

  function bitlen(n) {
    if (n < 0n) n = -n;
    return n === 0n ? 0 : n.toString(2).length;
  }

  // atanh(N / D) * 2 ** bits, N / D <= 1/3
  function atanhFix(N, D, bits) {
    const S = (N << BigInt(bits)) / D;
    const S2 = (S * S) >> BigInt(bits);
    let pw = S, sum = 0n;
    for (let k = 1n; pw !== 0n; k += 2n) {
      sum += pw / k;
      pw = (pw * S2) >> BigInt(bits);
    }
    return sum;
  }
  // ln 2 = 2 atanh(1/3), to LN2_BITS bits (error a few units of the last bit)
  const LN2 = 2n * atanhFix(1n, 3n, LN2_BITS + 16) >> 16n;
  const ln2 = bits => LN2 >> BigInt(LN2_BITS - bits);

  // A double as M * 2 ** E (M an integer, BigInt); finite non-zero only.
  const DV = new DataView(new ArrayBuffer(8));
  function decompose(x) {
    DV.setFloat64(0, x);
    const hi = DV.getUint32(0), lo = DV.getUint32(4);
    const ex = (hi >>> 20) & 0x7ff;
    let M = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo);
    let E;
    if (ex === 0) E = -1074;
    else { M |= one << 52n; E = ex - 1075; }
    if (hi >>> 31) M = -M;
    return [M, E];
  }

  // N * 2 ** sh, known to within err units of N, rounded to `bits`
  // significant bits, ties to even. Returns [N', sh'].
  function roundBits(N, sh, err, bits) {
    const neg = N < 0n;
    let a = neg ? -N : N;
    if (a === 0n) {
      if (err !== 0n) throw new Error('crt-pow: zero not resolved');
      return [0n, 0];
    }
    const drop = bitlen(a) - bits;
    if (drop <= 0) {
      if (err !== 0n) throw new Error('crt-pow: not enough precision');
      return [N, sh];
    }
    const D = BigInt(drop);
    let q = a >> D;
    const rem = a - (q << D), half = one << (D - 1n);
    if (err !== 0n) {
      const gap = rem > half ? rem - half : half - rem;
      if (gap <= err || err >= (one << D) >> 2n) throw new Error('crt-pow: too close to a rounding boundary');
    }
    if (rem > half || (rem === half && (q & one))) q += one;
    return [neg ? -q : q, sh + drop];
  }

  // m * 2 ** e as a double, exact (m an integer below 2 ** 54).
  function ldexp(m, e) {
    let v = Number(m);
    while (e > 0) { const k = Math.min(e, 1000); v *= 2 ** k; e -= k; }
    while (e < 0) { const k = Math.min(-e, 1000); v /= 2 ** k; e += k; }
    return v;
  }

  // fyl2x: y * log2(x) to 64 bits, as [T, ts] (t = T * 2 ** ts).
  function fyl2x(x, y) {
    const [M, E] = decompose(x);
    const bl = bitlen(M);
    // x = m * 2 ** k, m = M / 2 ** (bl - 1) in [1, 2); halve m above sqrt 2
    let k = bl - 1 + E, Dn = one << BigInt(bl - 1);
    if (M * M > (one << BigInt(2 * (bl - 1) + 1))) { Dn <<= one; k += 1; }
    // ln m = 2 atanh((m - 1) / (m + 1)); |(m - 1) / (m + 1)| < 0.172
    const num = M - Dn, den = M + Dn;
    const neg = num < 0n;
    let L = 2n * atanhFix(neg ? -num : num, den, P);
    if (neg) L = -L;
    // log2 x = k + ln m / ln 2, to P bits (error under 2 ** 8 units)
    const lg = (BigInt(k) << BigInt(P)) + (L << BigInt(P)) / ln2(P);
    const [Y, Ey] = decompose(y);
    const prod = lg * Y;
    // exact when m = 1 (x a power of two)
    return roundBits(prod, Ey - P, num === 0n ? 0n : (Y < 0n ? -Y : Y) << 8n, 64);
  }

  // f2xm1: 2 ** d - 1 to 64 bits, d = Dn * 2 ** ds, |d| <= 0.5.
  function f2xm1(Dn, ds) {
    if (Dn === 0n) return [0n, 0];
    // keep about P significant bits in z = d ln 2 however small d is
    const mag = bitlen(Dn) + ds;                  // |d| < 2 ** mag
    const Q = P + Math.max(0, -mag);
    const shift = ds + Q - (Q + 8);               // Dn * LN2_(Q+8) * 2 ** ds -> scale 2 ** -Q
    let Z = Dn * ln2(Q + 8);
    Z = shift >= 0 ? Z << BigInt(shift) : Z >> BigInt(-shift);
    const Qn = BigInt(Q);
    let sum = Z, term = Z;
    for (let n = 2n; term !== 0n; n += one) {
      term = ((term * Z) >> Qn) / n;
      sum += term;
    }
    return roundBits(sum, -Q, 256n, 64);
  }

  function model(x, y) {
    const [T, ts] = fyl2x(x, y);
    // frndint (ties to even)
    let r;
    if (ts >= 0) r = T << BigInt(ts);
    else {
      const S = BigInt(-ts), neg = T < 0n, a = neg ? -T : T;
      let q = a >> S;
      const rem = a - (q << S), half = one << (S - one);
      if (rem > half || (rem === half && (q & one))) q += one;
      r = neg ? -q : q;
    }
    // d = t - r, rounded to 53 bits
    const sh = Math.min(ts, 0);
    const exactD = (ts >= 0 ? T << BigInt(ts) : T) - (r << BigInt(-sh));
    const [Dn, ds] = roundBits(exactD, sh, 0n, 53);
    // s = 1 + e, rounded to 53 bits
    const [En, es] = f2xm1(Dn, ds);
    let Sn, ss;
    if (En === 0n) { Sn = one; ss = 0; }
    else { [Sn, ss] = roundBits((one << BigInt(-es)) + En, es, 0n, 53); }
    const R = Number(r);
    if (Math.abs(R) > 1000) throw new Error('crt-pow: fscale near overflow / underflow');
    return ldexp(Sn, ss + R);
  }

  const cache = new Map();

  // _CIpow(x, y). The match code gives it x = a tick gap (an integer >= 5)
  // and y = 2. Inputs the DLL sends down other branches (x <= 0, infinities,
  // NaN, denormals, y = 0) are outside what the engine passes; x = 0 with
  // y > 0 gives +0 as the DLL does.
  function ciPow(x, y) {
    const key = x + ',' + y;
    let v = cache.get(key);
    if (v !== undefined) return v;
    if (x === 0 && y > 0) return 0;
    if (!(x > 0) || !isFinite(x) || x < 2 ** -1022 || !isFinite(y) || y === 0 || Math.abs(y) < 2 ** -1022)
      throw new Error(`crt-pow: _CIpow(${x}, ${y}) is outside the modelled path`);
    v = model(x, y);
    if (cache.size > 65536) cache.clear();
    cache.set(key, v);
    return v;
  }

  const api = { ciPow, model };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMCrtPow = api;
})(this);
