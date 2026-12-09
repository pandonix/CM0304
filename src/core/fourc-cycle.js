// Phase P3, stream C2: the functions of the 4c cycle (00921510 / 00932250 /
// 0094a690) and 0091f280 below it, ported from cm0304.exe 4.1.5 (the target,
// plan D3) and compared with it (tools/match-oracle/groups_p3c2.py).
// Addresses are 4.1.5 entry points; the 4.1.0 partner follows in brackets.
//
// 0091f280 (00913bb0) MATCH_PLAYER: a player in the ball's path decides
// whether and how to go for a ball in the air. Results: 0 (leave it, or a
// late try that only counts in the per-tick tally MATCH+0x43190), 3 (a try
// the tally books one tick on), 0x258 (too high), the challenge codes 0x320
// .. 0x326 with a score in *out, or whatever 0091cd80 (fourd-root.js)
// chooses when the ball is on the ground or comes down before he can get
// there.
//
// The locals live in a byte image of the 0x44-byte frame, addressed as the
// original addresses them from esp with its four registers pushed (0x10 ..
// 0x53; the argument slot 0x58 is reused as a local). Callees that get the
// address of a local (the ball's point at a tick, the player's position at
// a tick) write into it through fourc-leaves.js's frame view. Offsets:
//   0x13 byte  the close-range test may still give 0x321 / 0x324 / 0x320
//   0x14 / 0x18 / 0x1c / 0x28  the ball's point (y, x, height, tag)
//   0x20 / 0x24  the player's position at that tick (y, x); 0x3c .. 0x44 and
//              0x58 the rest of 008c5980's answer
//   0x2c       the reach figure; 0x30 / 0x50 the y / x shortfalls
//   0x34       the height shortfall, 0x4c its share kept on a low ball
//   0x38       the spot's distance figure MATCH+0x6dc, adjusted when the
//              ball lands late; 0x48 a draw on +0xbf8
// Fields beyond those named in fourd-root.js: MATCH +0x42688 the tick of
// a pending pick, +0x423dc / +0x423e0 a recent player and his tick,
// +0xa0f38 a percentage the reach is scaled by; MATCH_BALL +8 / +0x3f20 /
// +4 the flight's end figures; MATCH_PLAYER +0x7bc a signed byte, +0x344,
// +0xbe0, +0xbe4, +0xbb0, +0xbf8, +0xb90 attribute figures the draws use,
// +0x8f4 / +0x8fc his last action and its tick.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const B = node ? require('./ball.js') : root.CMBall;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const S = node ? require('./shared-leaves.js') : root.CMSharedLeaves;
  const L = node ? require('./fourc-leaves.js') : root.CMFourCLeaves;
  const RT = node ? require('./fourd-root.js') : root.CMFourDRoot;
  const CP = node ? require('./crt-pow.js') : root.CMCrtPow;
  const IP = node ? require('./intercept-point.js') : root.CMInterceptPoint;
  const G = node ? require('./geometry.js') : root.CMGeometry;
  const Q = node ? require('./query.js') : root.CMQuery;
  const { div } = C;

  const DEBUG = 0x00ea5a8c;      // the original's abs() scratch global (4.1.0 00e907e4)
  const TEMP_A = 0x00dbf118;     // scratch globals the engine leaves draws in (4.1.0 00da9e70)
  const TEMP_B = 0x00dbf11c;     // (4.1.0 00da9e74)
  const SQRT_TABLE = 0x00e74d48; // square roots of 0..49999 (4.1.0 00e5faa0)
  const TWO = 0x00ab5ec0;        // double 2.0, the pow exponent
  const HIGH_28 = 0x00c0a140;    // double 28.0
  const HIGH_25 = 0x00ab5ed0;    // double 25.0
  const FSIZE = 0x5c;
  // the actions after which only the arrival counts (as in 0091cd80)
  const LATE5 = new Set([0x1c4, 0x19e, 0x19f, 0x190, 0x191]);
  const LATE3 = new Set([0x1c4, 0x19e, 0x19f]);

  // 0091f280 (00913bb0), thiscall with one argument (out).
  function airChallenge(m, p, out) {
    p >>>= 0; out >>>= 0;
    const fm = L.frameView(m, FSIZE);
    const F = L.FRAME;
    const w32 = (o, v) => fm.w32(F + o, v);
    const r32 = o => fm.i32(F + o);
    w32(0x58, out);
    const mt = () => m.u32(p + 0x68);
    const roll = (off, add) => R.randLogged(m, p, (m.i32(p + off) + add) | 0);
    const absd = v => { m.w32(DEBUG, v | 0); return v > 0 ? v | 0 : -v | 0; };
    const lim3 = add => (div((m.i32(p + 0xbb0) + 2) | 0, 3) + add) | 0;
    const pointAt = t => B.pointAt(fm, m.u32(mt() + 0x68), t | 0,
      { x: F + 0x18, y: F + 0x14, h: F + 0x1c, tag: F + 0x28 });
    const positionAt = t => Mv.positionAt(fm, p, { x: F + 0x24, y: F + 0x20, b: F + 0x58, h: F + 0x44, a: F + 0x40, c: F + 0x3c }, t | 0);
    const clamp0 = v => (v < 0 ? 0 : v);

    // ---- entry: the spot's figure, a draw, zeroed locals ---------------------------
    w32(0x38, m.i32(mt() + 0x6dc));
    w32(0x34, 0); w32(0x4c, 0); w32(0x50, 0); w32(0x3c, 0);
    w32(0x48, roll(0xbf8, 2));
    let M = mt();
    for (const o of [0x18, 0x14, 0x1c, 0x24, 0x20, 0x28, 0x40, 0x44]) w32(o, 0);
    {
      const n = m.i32(M + 0xb0);
      const bt = m.i32(m.u32(M + 0x68) + 0x3ef8);
      fm.w8(F + 0x13, 1);
      if (n === bt) return 0;
      if (bt > -1 && bt < n) return RT.chooseChallenge(m, p, out);
    }
    if (!P.mayAttackBox(m, p, m.i32(M + 0x6d0), m.i32(M + 0x6d4))) return RT.chooseChallenge(m, p, out);
    M = mt();
    {
      const h = m.u32(M + 0x423f8);
      if (h !== 0 && m.u32(h + 0x6c) === m.u32(p + 0x6c)) return 0;
    }
    pointAt(m.i32(M + 0xb0) - 2);
    if (!A.facing(m, p, r32(0x18), r32(0x14), 0xfa, 0)) {
      const M1 = mt();
      if (m.i32(M1 + 0x6dc) > 100 && m.u8(p + 0x8a2) === 0) {
        if (!LATE5.has(m.i32(p + 0x8f4))) return 0;
        if (m.i32(p + 0x64) !== 0) {
          const n = m.i32(M1 + 0xb0);
          if (m.i32(M1 + 0x1f0) !== n
            && !(m.u32(M1 + 0x423dc) === p && m.i32(M1 + 0x423e0) === n)) {
            if (m.u32(M1 + 0x42408) !== p) return 0;
            if (m.i32(M1 + 0x1ec) !== n) return 0;
          }
        }
      }
    }

    // ---- 0091f41a: the reach and the height shortfall -----------------------------
    let ebx = 0;
    {
      const r1 = roll(0x344, 0);
      const bv = m.i8(p + 0x7bc);
      let edi = (r1 + div(Math.imul(bv, 3), 2)) | 0;
      const r2 = roll(0xbe4, 2);
      const Mb = mt();
      edi = (edi + r2) | 0;
      const pct = m.i32(Mb + 0xa0f38);
      const h = m.i32(Mb + 0x6d8);
      w32(0x2c, div(Math.imul(pct, edi), 100));
      if (h <= 0xf) {
        // 0091f577
        let go = false;
        if (m.i32(Mb + 0x42414) === 0) {
          if (!(S.ownBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c)) && h < 0x14 && m.i32(p + 0x64) <= 10)) {
            if ((L.ballPastLine(m, p, m.u32(p + 0x70)) & 0xff) === 0 && m.i32(p + 0x64) <= 10) go = true;
            else if (m.i32(p + 0x64) === 0 && m.i32(Mb + 0x6dc) < 500) go = true;
          }
        }
        if (go) {
          const r = RT.chooseChallenge(m, p, out);
          m.w32(p + 0x8cc, r);
          if (r !== 0x259 && r !== 0x2bc) return r;
        }
      } else {
        if (h > 0x12) {
          if (h > lim3(0x1b)) return 0;
          if (m.i32(Mb + 0x42414) === 0) {
            if ((L.ballPastLine(m, p, m.u32(p + 0x70)) & 0xff) === 0
              || (m.i32(p + 0x64) === 0 && m.i32(Mb + 0x6dc) < 500)) return RT.chooseChallenge(m, p, out);
          }
        }
        // 0091f4e9
        const a1 = roll(0xbe4, 2);
        let ebp = (h + h - 0x19) | 0;
        const a2 = roll(0xbb0, 2);
        const a3 = roll(0x344, 0);
        const sum = (a1 + a2 + a3) | 0;
        const third = div((m.i32(p + 0xbb0) + 2) | 0, 3);
        const hh = m.i32(mt() + 0x6d8);
        if (hh > ((third + 0x13) | 0)) {
          const floor = (div(ebp, 2) - hh + third + 0x13) | 0;
          ebp = (ebp - sum) | 0;
          if (floor > ebp) ebp = floor;
        } else ebp = (ebp - sum) | 0;
        ebx = r32(0x50);
        w32(0x34, clamp0(ebp));
      }
    }
    // 0091f5e3
    if (m.i32(mt() + 0x6d8) < 10) {
      roll(0x344, 0);
      w32(0x4c, clamp0(r32(0x34)));
    }
    {
      const Me = mt();
      const ball = m.u32(Me + 0x68);
      if (m.i32(ball + 8) > m.i32(ball + 0x3f20)) {
        const n = m.i32(Me + 0xb0);
        const t4 = m.i32(ball + 4);
        if (t4 >= ((n - 4) | 0)) {
          const k = Math.imul((t4 - n + 5) | 0, (m.i32(p + 0x64) + 10) | 0);
          w32(0x38, (r32(0x38) + k + Math.imul(k, 4)) | 0);
        }
      }
      const d = r32(0x38);
      if (d > 0x15e) {
        const q = div((d - 0x15e) | 0, 50);
        ebx = Math.imul(q, q);
        if (ebx > 10) ebx = (div(ebx, 8) + 10) | 0;
      } else if (d < 200) {
        ebx = div((200 - d) | 0, -30);
      }
      const pend = m.i32(Me + 0x42688);
      if (pend > -1) {
        const n = m.i32(Me + 0xb0);
        if (pend < ((n - 4) | 0)) {
          const gap = (n - pend) | 0;
          w32(0x50, gap);
          ebx = (ebx - Mv.ftol(CP.ciPow(gap, A.f64(m, TWO)))) | 0;
          if (ebx < 0) {
            if (ebx < -49999) ebx = -49999;
            const sq = m.i32((SQRT_TABLE - Math.imul(ebx, 4)) >>> 0);
            const v = (div(m.i32(p + 0x64), 2) - sq) | 0;
            ebx = v < 0 ? v : 0;
          }
        }
      }
    }
    if (ebx > 0) {
      const base = ebx;
      const k = r32(0x48) < 2 ? 2 : r32(0x48);
      ebx = (ebx - Math.imul(roll(0xbe4, 2), k)) | 0;
      const fifth = div(base, 5);
      if (ebx <= fifth) ebx = fifth;
    }
    // 0091f757: the shortfalls against the reach. From here on the code is a
    // loop over the original's labels.
    let at = 0x91f757;
    for (;;) {
      switch (at) {
        case 0x91f757: {
          const dx = absd(m.i32(mt() + 0x6d0) - m.i32(p + 0x48));
          const py = m.i32(p + 0x4c);
          const sx = (dx + ebx + r32(0x4c) + r32(0x34)) | 0;
          w32(0x50, sx);
          const sy = (absd(m.i32(mt() + 0x6d4) - py) + ebx + r32(0x34)) | 0;
          w32(0x30, sy);
          const reach = r32(0x2c);
          if (sx <= reach && sy <= reach) { at = 0x91f953; continue; }
          fm.w8(F + 0x13, 0);
          const p64 = m.i32(p + 0x64);
          if (p64 === 0 && r32(0x34) === 0 && r32(0x48) !== 0) { at = 0x91f953; continue; }
          if (p64 <= 10 && absd(m.i32(mt() + 0x6d0) - m.i32(p + 0x48)) < 5
            && absd(m.i32(mt() + 0x6d4) - m.i32(p + 0x4c)) < 0xf) {
            const h = m.i32(mt() + 0x6d8);
            if (h >= 5 && h <= 0xf) { at = 0x91f953; continue; }
          }
          // 0091f826
          if (m.u8(p + 0x5b) !== 0) {
            if (m.i32(mt() + 0x6d4) < m.i32(p + 0x4c)) { at = 0x91f855; continue; }
            at = 0x91ffd3; continue;
          }
          if (m.i32(mt() + 0x6d4) <= m.i32(p + 0x4c)) { at = 0x91ffd3; continue; }
          at = 0x91f855; continue;
        }
        case 0x91f855: {
          // the ball half way down to its next tick
          pointAt(m.i32(mt() + 0xb0) - 1);
          const M3 = mt();
          const x = div((m.i32(M3 + 0x6d0) + r32(0x18)) | 0, 2);
          w32(0x18, x);
          const y = div((m.i32(M3 + 0x6d4) + r32(0x14)) | 0, 2);
          w32(0x14, y);
          const h = div((m.i32(M3 + 0x6d8) + r32(0x1c)) | 0, 2);
          w32(0x1c, h);
          let edx = 0;
          if (h > 0xf) {
            if (h > 0x12 && h > 0x1c) { at = 0x92019f; continue; }
            let v = (h + h - 0x19) | 0;
            v = (v - roll(0xbe4, 2)) | 0;
            v = (v - roll(0xbb0, 2)) | 0;
            edx = v < 0 ? 0 : v;
          }
          const ax = absd(x - m.i32(p + 0x48));
          const sx = (ax + ebx + r32(0x4c) + edx) | 0;
          const ay = absd(y - m.i32(p + 0x4c));
          const reach = r32(0x2c);
          if (sx > reach) { at = 0x91ffd3; continue; }
          if (((ay + ebx + edx) | 0) > reach) { at = 0x91ffd3; continue; }
          at = 0x91f953; continue;
        }
        case 0x91f953: {
          // within reach: the score
          const sx = r32(0x50) <= 0 ? 0 : r32(0x50);
          w32(0x50, sx);
          const sy = r32(0x30) <= 0 ? 0 : r32(0x30);
          let half = div(ebx, 2);
          w32(0x30, sy);
          ebx = half > 1 ? half : 1;
          m.w32(out, (r32(0x2c) - ebx) | 0);
          for (let k = 0; k < 3; k++) {
            const r = roll(0xbe0, 2);
            m.w32(out, (m.i32(out) + r) | 0);
          }
          m.w32(TEMP_B, Math.imul((Math.imul(sy, sy) + Math.imul(sx, sx)) | 0, ebx));
          {
            const r = roll(0xbe0, 2);
            const q = div(m.i32(TEMP_B), (r + 1) | 0);
            m.w32(TEMP_B, q);
            const v = (m.i32(out) - q) | 0;
            m.w32(out, v);
            if (sx >= 10 && r32(0x30) >= 10 && ebx !== 0) m.w32(out, v < 0x19 ? v : 0x19);
          }
          // 0091fa33: the pitch kind takes a draw off
          {
            const kind = (m.i8(mt() + 0x59) - 1) | 0;
            const TOP = [200, 100, 300, 400, 800, 300];
            if ((kind >>> 0) <= 5) {
              const r = roll(0xbe0, 2);
              const d = R.randLogged(m, p, div(TOP[kind], (r + 1) | 0));
              m.w32(out, (m.i32(out) - d) | 0);
            }
          }
          {
            const d = m.i32(mt() + 0x6dc);
            if (d > 400) {
              const p64 = m.i32(p + 0x64);
              if (p64 > 10) {
                const cap = (100 - div(Math.imul(p64, d), 200)) | 0;
                const v = m.i32(out);
                m.w32(out, v >= cap ? cap : v);
              }
            }
          }
          if (m.i32(out) < 0x1e || fm.u8(F + 0x13) === 0) { at = 0x91fb9a; continue; }
          {
            const Mb = mt();
            const h = m.i32(Mb + 0x6d8);
            if (h > lim3(0x18)) { at = 0x91fb9a; continue; }
            const q = m.u32(Mb + 0x42420);
            if (q !== 0 && A.winningBall(m, q)) {
              m.w32(out, (m.i32(out) + 200) | 0);
              return 0x321;
            }
            const f = m.i32(m.u32(Mb + 0x68) + 0x3f10);
            if (f >= 300 && f <= 0x13c) { at = 0x91fc87; continue; }
            if (h <= 10) { at = 0x91fc87; continue; }
            m.w32(out, 1000);
            return 0x324;
          }
        }
        case 0x91fb9a: {
          if (m.i32(mt() + 0x6d8) > lim3(0x13)) { at = 0x91fc9c; continue; }
          const q = m.u32(p + 0xac4);
          if (q !== 0 && m.i32(q + 0x64) < m.i32(p + 0x64) && A.winningBall(m, q)) { at = 0x91fc9c; continue; }
          const r = roll(0xbe0, 2);
          const d = r32(0x38);
          m.w32(TEMP_A, r);
          if (!(d < 300 && r > div((d - 200) | 0, 10))) {
            if (m.i32(p + 0x64) > 10) { at = 0x91fc9c; continue; }
            if (d >= ((r + r + 400) | 0)) { at = 0x91fc9c; continue; }
            if (A.pressureField(m, p, 0x8b0, false) >= 0x32) { at = 0x91fc9c; continue; }
          }
          const Mb = mt();
          const f = m.i32(m.u32(Mb + 0x68) + 0x3f10);
          if (f >= 300 && f <= 0x13c) { at = 0x91fc87; continue; }
          if (m.i32(Mb + 0x6d8) <= 10) { at = 0x91fc87; continue; }
          m.w32(out, 1000);
          return 0x324;
        }
        case 0x91fc87:
          m.w32(out, 1000);
          return 0x320;
        case 0x91fc9c: {
          const n1 = (m.i32(mt() + 0xb0) - 1) | 0;
          if (m.i32(p + 0x8fc) === n1) {
            const a = m.i32(p + 0x8f4);
            if ((a === 0x322 || a === 0x323) && (L.ballPastLine(m, p, m.u32(p + 0x70)) & 0xff) === 0) return 0;
          }
          const r = roll(0xb90, 5);
          m.w32(TEMP_A, r);
          if (r === 0 && !LATE3.has(m.i32(p + 0x8f4))) { at = 0x91ff16; continue; }
          // 0091fd10: the next tick
          pointAt(m.i32(mt() + 0xb0) + 1);
          positionAt(m.i32(mt() + 0xb0) + 1);
          let y = r32(0x14);
          if (y < 0 || y > m.i32(p + 0x78)) { at = 0x91ff16; continue; }
          {
            const Mb = mt();
            const mid = (div(m.i32(Mb + 0x6d8), 2) + div(r32(0x1c), 2)) | 0;
            w32(0x58, mid);
            if (!(mid > lim3(0x1b))) {
              const y1 = div((m.i32(Mb + 0x6d4) + y) | 0, 2);
              const x1 = div((m.i32(Mb + 0x6d0) + r32(0x18)) | 0, 2);
              const y0 = div((m.i32(p + 0x4c) + r32(0x20)) | 0, 2);
              const x0 = div((m.i32(p + 0x48) + r32(0x24)) | 0, 2);
              if (B.distanceBetween(x0, y0, x1, y1) < m.i32(p + 0x64)) { at = 0x91fe09; continue; }
              y = r32(0x14);
            }
          }
          // 0091fe1c
          if (!(r32(0x1c) > lim3(0x1b))) {
            if (B.distanceBetween(r32(0x24), r32(0x20), r32(0x18), y) < m.i32(p + 0x64)) { at = 0x91fe09; continue; }
          }
          if (roll(0xb90, 5) === 0) { at = 0x91ff16; continue; }
          pointAt(m.i32(mt() + 0xb0) + 2);
          positionAt(m.i32(mt() + 0xb0) + 2);
          if (r32(0x1c) > lim3(0x1b)) { at = 0x91ff16; continue; }
          if (B.distanceBetween(r32(0x24), r32(0x20), r32(0x18), r32(0x14)) < m.i32(p + 0x64)) { at = 0x920134; continue; }
          at = 0x91ff16; continue;
        }
        case 0x91ff16: {
          const Mb = mt();
          const q = m.u32(Mb + 0x42420);
          if (q !== 0 && A.winningBall(m, q)) {
            m.w32(out, (m.i32(out) + 200) | 0);
            return 0x326;
          }
          const f = m.i32(m.u32(Mb + 0x68) + 0x3f10);
          if (!(f >= 300 && f <= 0x13c)) {
            if (!(m.i32(Mb + 0x42414) !== 0 && f === 0x96) && m.i32(Mb + 0x6d8) > 0xf) {
              m.w32(out, 1000);
              return 0x325;
            }
          }
          const r = R.randRangeLogged(m, p, -20000, -100);
          const reach = r32(0x2c);
          const low = m.i32(out) < r || r32(0x50) === reach || r32(0x30) === reach;
          m.w32(out, 1000);
          return low ? 0x323 : 0x322;
        }
        case 0x91ffd3: {
          // out of reach: try for it over the next two ticks
          if (roll(0xb90, 5) === 0) { at = 0x920153; continue; }
          pointAt(m.i32(mt() + 0xb0) + 1);
          positionAt(m.i32(mt() + 0xb0) + 1);
          const y = r32(0x14);
          if (y < 0 || y > m.i32(p + 0x78)) { at = 0x920153; continue; }
          if (r32(0x1c) < A.f64(m, HIGH_28)
            && B.distanceBetween(r32(0x24), r32(0x20), r32(0x18), y) <= m.i32(p + 0x64)) { at = 0x91fe09; continue; }
          if (roll(0xb90, 5) === 0) { at = 0x920153; continue; }
          pointAt(m.i32(mt() + 0xb0) + 2);
          positionAt(m.i32(mt() + 0xb0) + 2);
          if (!(r32(0x1c) < A.f64(m, HIGH_25))) { at = 0x920153; continue; }
          if (B.distanceBetween(r32(0x24), r32(0x20), r32(0x18), r32(0x14)) >= m.i32(p + 0x64)) { at = 0x920153; continue; }
          at = 0x920134; continue;
        }
        case 0x91fe09: {
          const Mb = mt();
          const a = (Mb + 0x43190 + 4 * ((m.i32(Mb + 0xb0) + 1) | 0)) >>> 0;
          m.w32(a, (m.i32(a) + 1) | 0);
          return 0;
        }
        case 0x920134: {
          const Mb = mt();
          const a = (Mb + 0x43190 + 4 * ((m.i32(Mb + 0xb0) + 2) | 0)) >>> 0;
          m.w32(a, (m.i32(a) + 1) | 0);
          return 0;
        }
        case 0x920153: {
          const side = m.u8(p + 0x5b) !== 0;
          let Mb;
          if (side) {
            Mb = mt();
            if (!(m.i32(Mb + 0x6d4) > m.i32(p + 0x4c))) return 0x258;
          } else {
            Mb = mt();
            if (m.i32(Mb + 0x6d4) >= m.i32(p + 0x4c)) return 0x258;
          }
          const n = m.i32(Mb + 0xb0);
          const a = (Mb + 0x43194 + 4 * n) >>> 0;
          m.w32(a, (m.i32(a) + 1) | 0);
          return 3;
        }
        case 0x92019f:
          return 0x258;
        default:
          throw new Error('airChallenge: no label ' + at.toString(16));
      }
    }
  }


  // ---- 00932250 (00914b30) -------------------------------------------------------
  //
  // 00932250 (00914b30), fastcall on a player, no arguments, no result: the
  // player's move for this tick of the 4c cycle. It sets where he runs
  // (+0x8bc / +0x8c0), at what pace (+0x8c4), by which tick (+0x8d0), the
  // run options (+0x8d8) and his action code (+0x8cc). On the way it may
  // pass the ball's challenge to 0091f280 / 0091cd80 (a loose ball near
  // him), queue a commentary event, keep track of who chases the ball, and
  // in one case hand the tick to 00921510 (the 4c giant, which may call
  // chase_ball again: required lazily).
  //
  // Frame image (esp offsets with the four registers pushed, 0x10 .. 0x33):
  //   0x11 byte  the player is the one winning the ball (008fc2c0)
  //   0x12 / 0x13 bytes  the two retries of the path point were used
  //   0x14 / 0x18 / 0x1c / 0x28  a point of the ball's path (h, x, y, tag)
  //   0x20 / 0x24  saved y / x of the run target
  //   0x2c       a draw on +0xb90 (4.1.5 0xdb+), later a heading
  //   0x30       a draw of 3 .. 7
  // Fields: +0x9c8 a tick before which he does not chase again, +0x94c the
  // tick of his last commentary line, +0xb28 / +0xc6c / +0xc4c / +0xc50 /
  // +0xba8 / +0xbf4 / +0xb8c figures the tests and draws use; MATCH +0x43190
  // a per-tick tally of chasers, +0x5ed4 the side that chased last, +0xe8
  // the tick that side started, +0x423dc / +0x423e0 a recent player and the
  // tick of his touch. TABLE holds a step (x, y) per heading, 0x3c apart.
  const TABLE = 0x00dbf120;      // (4.1.0 00da9e78)
  const CHASE_FRAME = 0x34;
  // giant -> chase_ball -> giant: fourc-giant.js requires this file, so take it lazily
  const giant = () => (node ? require('./fourc-giant.js') : root.CMFourCGiant);

  class NotPorted extends Error {
    constructor(at) { super(`00932250: call of ${at.toString(16)} not ported`); this.at = at; }
  }

  function chaseBall(m, p) {
    p >>>= 0;
    const fm = L.frameView(m, CHASE_FRAME);
    const F = L.FRAME;
    const w32 = (o, v) => fm.w32(F + o, v);
    const r32 = o => fm.i32(F + o);
    const w8 = (o, v) => fm.w8(F + o, v);
    const r8 = o => fm.u8(F + o);
    m = fm;
    const mt = () => m.u32(p + 0x68);
    const ballOf = () => m.u32(mt() + 0x68);
    const rand = n => R.randLogged(m, p, n | 0);
    const pf = () => A.pressureField(m, p, 0x8b0, false);
    const pointAt = t => B.pointAt(m, ballOf(), t | 0,
      { x: F + 0x18, y: F + 0x1c, h: F + 0x14, tag: F + 0x28 });
    const limit = () => (div(m.i32(p + 0xbb0), 5) + 0x14) | 0;
    const head = (x, y) => Mv.headingTo(m, p, x | 0, y | 0);
    const tx = h => m.i32((TABLE + C.i16(h) * 0x3c) >>> 0);
    const ty = h => m.i32((TABLE + C.i16(h) * 0x3c + 4) >>> 0);
    const hdiff = (a, b) => {
      const d = C.i16(B.headingDifference(m, a, b));
      m.w32(TEMP_B, d);
      return d;
    };
    const pace = () => Mv.paceA(m, p);
    const arrive = (x, y, speed, flags) => L.arrivalTick(m, p, x, y, speed, flags);
    const intercept = flags => {
      const r = IP.interceptPoint(m, p, p + 0x8bc, p + 0x8c0, F + 0x14, flags >>> 0);
      m.w32(p + 0x8d0, r);
      return r | 0;
    };
    const facing = (x, y, width) => A.facing(m, p, x | 0, y | 0, width | 0, 0) & 0xff;
    const mayAttack = (x, y) => P.mayAttackBox(m, p, x | 0, y | 0) & 0xff;
    const rx = () => m.i32(p + 0x8bc), ry = () => m.i32(p + 0x8c0);
    const sx = v => m.w32(p + 0x8bc, v), sy = v => m.w32(p + 0x8c0, v);
    // the run target (+0x8bc / +0x8c0) a step back along the heading to it;
    // if the step turns the heading by 20 .. 60, one step back along the new
    // heading from the saved target (0x24 / 0x20) instead
    const stepBackTarget = () => {
      const h1 = head(rx(), ry());
      w32(0x2c, h1);
      sx((rx() - tx(h1)) | 0);
      sy((ry() - ty(h1)) | 0);
      const h2 = head(rx(), ry());
      const d = hdiff(h2, r32(0x2c));
      if (d >= 0x14 && d <= 0x3c) {
        sx((r32(0x24) - tx(h2)) | 0);
        sy((r32(0x20) - ty(h2)) | 0);
      }
    };
    // the turn from the ball's heading: 1 past 90, one more past 130 and
    // past 170 while the ball is low
    const turnCost = a0 => {
      m.w32(DEBUG, a0 | 0);
      let a = a0 > 0 ? a0 | 0 : -a0 | 0;
      if (C.i16(a) > 0xb4) a = (0x168 - a) | 0;
      let n = 0;
      if (C.i16(a) > 0x5a) n = 1;
      if (C.i16(a) > 0x82 && r32(0x14) < 0xf) n++;
      if (C.i16(a) > 0xaa && r32(0x14) < 0xf) n++;
      return n;
    };
    const code8cc = () => (r8(0x11) ? 0xd2 : 0x196);

    w32(0x30, (rand(5) + 3) | 0);
    w32(0x18, 0); w32(0x1c, 0); w32(0x14, 0); w32(0x28, 0);
    let eax = 0;
    if (m.u16(mt() + 6) >= 0xdb) eax = rand((m.i32(p + 0xb90) + 5) | 0);
    let bl = 0;
    w32(0x2c, eax);
    w8(0x11, 0);
    P.keeperClears(m, p);
    let flags = 0, ver = 0;
    let at = 0x9322a6;
    for (;;) {
      switch (at) {
        case 0x9322a6: {
          const M = mt();
          const now = m.i32(M + 0xb0);
          if (m.i32(p + 0x94c) >= ((now - 0x50) | 0)) { at = 0x93236e; continue; }
          let line = false;
          if (m.u8(p + 0x9c0) !== 0) {
            if (m.i32(M + 0x1ec) > -1 && (LATE5.has(m.i32(p + 0x8f4)) || m.i32(p + 0x8f4) === 0x196)) line = true;
            else if (m.i32(p + 0x64) < 0x3c) line = true;
          }
          if (!line) {
            if (m.u8(M + 0x1f5) === 0) { at = 0x93236e; continue; }
            if ((A.farBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), 0xb4, 0xdc) & 0xff) === 0) { at = 0x93236e; continue; }
            const c = m.i32(p + 0x8f4);
            if (LATE5.has(c) || c === 0x196) { at = 0x93236e; continue; }
          }
          const team = m.u32(p + 0x6c);
          m.w32(p + 0x94c, now);
          A.queueEvent(m, M, 0x2166, team, 0);
          at = 0x93236e; continue;
        }
        case 0x93236e: {
          if ((A.winningBall(m, p) & 0xff) !== 0) { w8(0x11, 1); bl = 1; }
          const M = mt();
          if (m.i32(M + 0x6d8) > 0x1e) { at = 0x9324cd; continue; }
          let c = m.i32(p + 0x64);
          if (c >= 0x19) { at = 0x9324cd; continue; }
          if (c >= 0x14 && m.i32(M + 0x1ec) === -1) { at = 0x9324cd; continue; }
          if (m.u8(p + 0x8a2) === 0) { at = 0x932420; continue; }
          if (m.u8(p + 0x882) & 1) {
            if ((A.pressureField(m, p, 0x8b8, true) & 0xff) !== 0) { at = 0x932420; continue; }
            c = m.i32(p + 0x64);
            if (c < 0x14) { at = 0x932420; continue; }
          }
          const M2 = mt();
          if (m.i32(M2 + 0x1ec) <= m.i32(M2 + 0xb0)) { at = 0x932420; continue; }
          if (m.i32(p + 0x24) <= m.i32(m.u32(M2 + 0x68) + 4)) { at = 0x932420; continue; }
          if (c <= 0xa && m.i32(M2 + 0x6d8) <= 0xa) { at = 0x932420; continue; }
          if (pf() < 0x32) { at = 0x933977; continue; }
          if (pf() < 0x64) { at = 0x9324cd; continue; }
          at = 0x932420; continue;
        }
        case 0x932420: {
          m.w32(p + 0x8bc, -1); m.w32(p + 0x8c0, -1); m.w32(p + 0x8c4, -1);
          m.w32(p + 0x8d8, 0x10);
          const r = (m.u8(p + 0x882) & 1)
            ? airChallenge(m, p, p + 0x8c8)
            : RT.chooseChallenge(m, p, (p + 0x8c8) >>> 0);
          m.w32(p + 0x8cc, r);
          if ((r | 0) !== 0x259) {
            const M = mt();
            if (m.u32(M + 0x42408) !== 0) return;
            A.setMarked(m, M, p, m.i32(M + 0xb0));
            return;
          }
          const M = mt();
          const now = m.i32(M + 0xb0);
          if (m.i32(M + 0x1ec) >= now) { at = 0x9324cd; continue; }
          const t = m.i32(p + 0x34);
          if (t <= now) { at = 0x9324cd; continue; }
          m.w32(p + 0x8cc, 0);
          A.setMarks(m, p, t, 0);
          return;
        }
        case 0x9324cd: {
          if (m.u8(p + 0x8a2) === 0) { at = 0x9329e0; continue; }
          const M = mt();
          const q = m.u32(M + 0x423dc);
          if (q === 0) { at = 0x932786; continue; }
          let c = m.i32(M + 0x423e0);
          if (c <= -1) { at = 0x932786; continue; }
          const e = m.i32(q + 0x34);
          if (e > c) c = e;
          if (c > m.i32(M + 0x1ec)) { at = 0x932786; continue; }
          if (m.u16(M + 6) >= 0xd4) { at = 0x9329f5; continue; }
          if ((A.rollBac(m, p) | 0) === 0) { at = 0x932786; continue; }
          const d = rand((m.i32(p + 0xb8c) + 2) | 0);
          m.w32(TEMP_A, d);
          const q2 = m.u32(mt() + 0x423dc);
          if (facing(m.i32(q2 + 0x48), m.i32(q2 + 0x4c), (d * 3 + 0xfa) | 0) === 0) { at = 0x932786; continue; }
          m.w32(TEMP_A, rand((m.u8(p + 0x882) & 1) ? 5 : 0x14));
          if (rand((m.i32(p + 0xb8c) + 2) | 0) <= m.i32(TEMP_A)) { at = 0x932786; continue; }
          const t = (m.i32(mt() + 0x423e0) - 2) | 0;
          m.w32(p + 0x8d0, t);
          pointAt(t);
          bl = 0;
          w8(0x12, 0);
          at = 0x9325dd; continue;
        }
        case 0x9325dd:
          w8(0x13, bl);
          at = 0x9325e1; continue;
        case 0x9325e1: {
          const h = r32(0x14);
          if (h > limit()) { at = 0x9326f3; continue; }
          if (h < 0xf) {
            const h1 = head(r32(0x18), r32(0x1c));
            const x = r32(0x18), y = r32(0x1c);
            w32(0x20, y);
            const nx = (x - tx(h1)) | 0, ny = (y - ty(h1)) | 0;
            w32(0x18, nx); w32(0x1c, ny);
            const h2 = head(nx, ny);
            const d = hdiff(h2, h1);
            if (d >= 0x14 && d <= 0x3c) {
              w32(0x18, (x - tx(h2)) | 0);
              w32(0x1c, (r32(0x20) - ty(h2)) | 0);
            }
          }
          const sp = pace();
          let t = (arrive(r32(0x18), r32(0x1c), sp, 0) - 1) | 0;
          if (rand((m.i32(p + 0xb90) + 5) | 0) === 0 && rand((m.i32(p + 0xb8c) + 2) | 0) === 0)
            t = (t + R.randRangeLogged(m, p, -3, 3)) | 0;
          if (t <= m.i32(p + 0x8d0)) {
            m.w32(p + 0x8bc, r32(0x18));
            m.w32(p + 0x8c0, r32(0x1c));
            at = 0x9338d2; continue;
          }
          bl = r8(0x13);
          at = 0x9326f3; continue;
        }
        case 0x9326f3: {
          if (bl === 0) {
            const t = (m.i32(mt() + 0x423e0) - 1) | 0;
            m.w32(p + 0x8d0, t);
            pointAt(t);
            bl = 1;
            at = 0x9325dd; continue;
          }
          if (r8(0x12) !== 0) { at = 0x932782; continue; }
          const t = m.i32(mt() + 0x423e0);
          m.w32(p + 0x8d0, t);
          pointAt(t);
          w8(0x12, 1);
          at = 0x9325e1; continue;
        }
        case 0x932782:
          bl = r8(0x11);
          at = 0x932786; continue;
        case 0x932786: {
          if (m.u8(p + 0x8a2) === 0) { at = 0x9329e0; continue; }
          if (m.i32(mt() + 0x1ec) <= -1) { at = 0x9329e0; continue; }
          if (rand((m.i32(p + 0xb8c) + 2) | 0) === 0) { at = 0x9329e0; continue; }
          const M = mt();
          const slot = (M + 4 * ((0x108fb - m.i8(p + 0x74)) | 0)) >>> 0;
          const q = m.u32(slot);
          if (!LATE5.has(m.i32(q + 0x8f4))) { at = 0x9329e0; continue; }
          const tickOf = () => {
            const r = m.u32(slot);
            return m.i32(r + 0x8d0) > m.i32(r + 0x34) ? m.i32(q + 0x8d0) : m.i32(q + 0x34);
          };
          if (tickOf() <= m.i32(M + 0xb0)) {
            if (m.i32(m.u32(M + 0x68) + 4) >= m.i32(q + 0x24)) { at = 0x9329e0; continue; }
          }
          if (tickOf() >= m.i32(M + 0x1ec)) { at = 0x9329e0; continue; }
          pointAt((m.i32(q + 0x8d0) - 2) | 0);
          bl = 0;
          if (r32(0x14) > limit()) {
            for (;;) {
              if (bl !== 0) break;
              const M2 = mt();
              const q2 = m.u32((M2 + 4 * ((0x108fb - m.i8(p + 0x74)) | 0)) >>> 0);
              pointAt((m.i32(q2 + 0x8d0) - 1) | 0);
              bl = 1;
              if (!(r32(0x14) > limit())) break;
            }
            if (r32(0x14) > limit()) { at = 0x9329dc; continue; }
          }
          if (r32(0x14) < 0xf) {
            const x = r32(0x18), y = r32(0x1c);
            const h1 = head(x, y);
            w32(0x2c, h1);
            const nx = (x - tx(h1)) | 0, ny = (y - ty(h1)) | 0;
            w32(0x18, nx); w32(0x1c, ny);
            const h2 = head(nx, ny);
            const d = hdiff(h2, r32(0x2c));
            if (d >= 0x14 && d <= 0x3c) {
              w32(0x18, (x - tx(h2)) | 0);
              w32(0x1c, (y - ty(h2)) | 0);
            }
          }
          m.w32(p + 0x8bc, r32(0x18));
          m.w32(p + 0x8c0, r32(0x1c));
          m.w32(p + 0x8c4, pace());
          const M3 = mt();
          const q3 = m.u32((M3 + 4 * ((0x108fb - m.i8(p + 0x74)) | 0)) >>> 0);
          m.w32(p + 0x8d8, 0x10);
          m.w32(p + 0x8d0, (m.i32(q3 + 0x8d0) - 2) | 0);
          at = 0x9338e9; continue;
        }
        case 0x9329dc:
          bl = r8(0x11);
          at = 0x9329e0; continue;
        case 0x9329e0:
          if (m.i32(p + 0x9c8) > m.i32(mt() + 0xb0)) { at = 0x933909; continue; }
          at = 0x9329f5; continue;
        case 0x9329f5: {
          w32(0x24, rand((m.i32(p + 0xbf4) + 2) | 0));
          const team = m.u32(p + 0x6c);
          const M = mt();
          if (m.u32(M + 0x5ed4) !== team) m.w32(M + 0xe8, m.i32(M + 0xb0));
          const a = (M + 0x43194 + 4 * m.i32(M + 0xb0)) >>> 0;
          m.w32(a, (m.i32(a) + 1) | 0);
          m.w32(M + 0x5ed4, team);
          const M2 = mt();
          if (m.u8(M2 + 0x1f5) === 0) { at = 0x932b75; continue; }
          intercept(0x415a);
          const M3 = mt();
          if (m.u32(M3 + 0x42408) === 0) A.setMarked(m, M3, p, -1);
          w32(0x24, rx());
          w32(0x20, ry());
          if (r32(0x14) < 0xf && mayAttack(rx(), ry()) === 0) {
            stepBackTarget();
            bl = r8(0x11);
          }
          m.w32(p + 0x8c4, pace());
          m.w32(p + 0x8d8, 0x10);
          m.w32(p + 0x8cc, bl ? 0xd2 : 0x196);
          return;
        }
        case 0x932b75: {
          const M = mt();
          if (m.u32(M + 0x42408) === 0) { intercept(0x514a); at = 0x93327f; continue; }
          if ((L.ballPastLine(m, p, m.u32(p + 0x70)) & 0xff) !== 0) { at = 0x9330c4; continue; }
          if (m.u8(p + 0x882) & 1) { at = 0x9330c4; continue; }
          if (m.u16(M + 6) >= 0xd4) {
            if ((A.flag882Any(m, p, 6) & 0xffff) !== 0) {
              if ((A.shortOf84(m, p, m.i32(p + 0x4c)) & 0xff) !== 0 && pf() !== 0) { at = 0x9330c9; continue; }
              if ((A.nearFarEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff) === 0) {
                const M2 = mt();
                if (m.i32(m.u32(M2 + 0x68) + 4) === m.i32(M2 + 0xf8)) { at = 0x9330c9; continue; }
              }
            }
          }
          const box = m.u32(m.u32(p + 0x6c) + 0x444);
          if (m.u8(box + 0x890) === 0) { at = 0x932c59; continue; }
          if ((G.inAttackedBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c)) & 0xff) !== 0) { at = 0x932c59; continue; }
          const M2 = mt();
          flags = m.i32(M2 + 0x124) >= 10 ? 0x4546 : 0x44c6;
          if (m.u16(M2 + 6) >= 0xd2) flags |= 0x18;
          at = 0x932f02; continue;
        }
        case 0x932c59: {
          const M = mt();
          if (m.u8(M + 0x144) !== 0) { at = 0x932f27; continue; }
          if (m.u8(p + 0x9c0) !== 0 || m.i32(p + 0xba8) > pf()) {
            if ((A.nearFarEnd(m, p, m.i32(p + 0x4c), 0x1c2) & 0xff) !== 0 && (m.i32(p + 0xc6c) & 0x800) === 0) {
              at = 0x932f27; continue;
            }
          }
          const M2 = mt();
          const by = m.i32(M2 + 0x120), bx = m.i32(M2 + 0x11c);
          if ((A.nearOwnEnd(m, p, by, 0x1c2) & 0xff) === 0
            && (A.farBox(m, p, bx, by, 0xb4, 0xdc) & 0xff) === 0
            && (m.i32(p + 0xc6c) & 0x800) !== 0
            && r8(0x11) === 0
            && Mv.distanceTo(m, p, m.i32(M2 + 0x6d0), m.i32(M2 + 0x6d4), 1) > 0x64
            && r32(0x24) !== 0) {
            flags = 0x4546; at = 0x932f02; continue;
          }
          const M3 = mt();
          if ((B.nearOwnLine(m, m.u32(M3 + 0x68), m.i32(p + 0x6c), m.i32(M3 + 0x120)) & 0xff) !== 0 && pf() < 0x32) {
            flags = 0x4546; at = 0x932f02; continue;
          }
          if (pf() < 0xc) {
            const lim = r32(0x30);
            const turn = () => C.i16(Q.headingDelta(m.u16(ballOf() + 0x3eec), m.u16(p + 0x50)));
            let hit = false;
            if (((m.i32(p + 0xc50) - m.i32(p + 0xc4c)) | 0) > lim) {
              const d = turn();
              if (d > 0x2d && d < 0x87) hit = true;
            }
            if (!hit && ((m.i32(p + 0xc4c) - m.i32(p + 0xc50)) | 0) > lim) {
              const d = turn();
              if (d < -0x2d && d > -0x87) hit = true;
            }
            if (hit) { flags = 0x4546; at = 0x932f02; continue; }
          }
          let f = 0x455a;
          if (r8(0x11) === 0) {
            const M4 = mt();
            if (m.i32(M4 + 0x124) >= 0xf && m.u32(M4 + 0x14c) === p && pf() < 0xb) f = 0x445a;
          }
          let wide = false;
          if (pf() === 0) {
            if ((m.u8(p + 0x882) & 1) === 0) wide = true;
            else {
              const q = A.pressureField(m, p, 0x8b4, false) >>> 0;
              if (Mv.distanceTo(m, q, m.i32(p + 0x48), m.i32(p + 0x4c), 1) >= 0x15e) wide = true;
            }
          }
          if (!wide) {
            const y = m.u8(p + 0x5b) ? m.i32(p + 0x78) : 0;
            if (facing(m.i32(p + 0x80), y, 0x4b) !== 0) { flags = f; at = 0x932f02; continue; }
            const di = m.u16(p + 0x882) & 1;
            if ((di === 0 && (A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) !== 0)
              || (P.notInOwnEndBox(m, p) & 0xff) !== 0) f = (f & ~0x100) | 0x80;
            if (di !== 0) { flags = f; at = 0x932f02; continue; }
            if ((A.flag882Any(m, p, 6) & 0xffff) !== 0) {
              if (pf() !== 0) { flags = f; at = 0x932f02; continue; }
              if ((A.pressureField(m, p, 0x8b8, true) & 0xff) !== 0) { flags = f; at = 0x932f02; continue; }
            }
            if ((A.toGoal(m, p, true) | 0) <= 0xfa) { flags = f; at = 0x932f02; continue; }
            const s = m.i32(mt() + 0x118);
            if (s === 0x75 || s === 0x76 || s === 0x77) { flags = f; at = 0x932f02; continue; }
          }
          flags = (f & ~0x10) | 0x1000;
          at = 0x932f02; continue;
        }
        case 0x932f02:
          intercept(flags);
          at = 0x93328a; continue;
        case 0x932f27: {
          const open = () => {
            if (pf() !== 0) return false;
            const M = mt();
            return m.u32(M + 0x42410) === 0 || m.u32(M + 0x150) === 0;
          };
          if (open()) {
            const M = mt();
            if (m.i32(M + 0x124) >= 0xa && m.i32(m.u32(M + 0x68) + 0xc) > m.i32(M + 0xb0)) flags = 0x5546;
            else flags = 0x54c6;
            at = 0x932f02; continue;
          }
          let f = 0x455a;
          if (open()) {
            let near = false;
            if (m.u8(p + 0x882) & 1) {
              const q = A.pressureField(m, p, 0x8b4, false) >>> 0;
              near = Mv.distanceTo(m, q, m.i32(p + 0x48), m.i32(p + 0x4c), 1) < 0x15e;
            }
            if (!near) { flags = 0x554a; at = 0x932f02; continue; }
          }
          const y = m.u8(p + 0x5b) ? m.i32(p + 0x78) : 0;
          if (facing(m.i32(p + 0x80), y, 0x4b) !== 0) { flags = f; at = 0x932f02; continue; }
          const di = m.u16(p + 0x882) & 1;
          if ((di === 0 && (A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) !== 0)
            || (P.notInOwnEndBox(m, p) & 0xff) !== 0) f = 0x44da;
          if (di !== 0) { flags = f; at = 0x932f02; continue; }
          if ((A.flag882Any(m, p, 6) & 0xffff) !== 0) {
            if (pf() !== 0) { flags = f; at = 0x932f02; continue; }
            if ((A.pressureField(m, p, 0x8b8, true) & 0xff) !== 0) { flags = f; at = 0x932f02; continue; }
          }
          if ((A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300) & 0xff) !== 0) { flags = f; at = 0x932f02; continue; }
          const s = m.i32(mt() + 0x118);
          if (s === 0x75 || s === 0x76 || s === 0x77) { flags = f; at = 0x932f02; continue; }
          flags = (f & ~0x10) | 0x1000;
          at = 0x932f02; continue;
        }
        case 0x9330c4:
        case 0x9330c9: {
          if ((m.u8(p + 0x882) & 1) === 0) { at = 0x9331e3; continue; }
          ver = 0xdb;
          const M = mt();
          let f = 0x9a;
          if (m.u16(M + 6) >= ver && m.u32(M + 0x423dc) !== 0 && r32(0x2c) !== 0) f = 0xc09a;
          if (intercept(f) !== -1) {
            if (arrive(rx(), ry(), pace(), 0) <= m.i32(p + 0x8d0)) { at = 0x93327f; continue; }
            flags = 0x805a; at = 0x93326b; continue;
          }
          const M2 = mt();
          if (!(m.u16(M2 + 6) >= ver && m.u32(M2 + 0x423dc) !== 0 && r32(0x2c) !== 0)) {
            flags = 0x805a; at = 0x93326b; continue;
          }
          if (intercept(0xc01a) !== -1) { at = 0x93327f; continue; }
          const M3 = mt();
          const q = m.u32(M3 + 0x42410);
          if (q !== 0 && m.u32(q + 0x6c) === m.u32(p + 0x6c)
            && m.u32(m.u32(M3 + 0x423dc) + 0x6c) === m.u32(p + 0x70)) A.setLastTouch(m, M3, q, 0x64);
          L.forgetLastMan(m, mt());
          // 00921510 (the 4c giant, fourc-giant.js), then chase_ball returns
          giant().giant(m, p);
          return;
        }
        case 0x9331e3: {
          ver = 0xd4;
          const newer = () => m.u16(mt() + 6) >= ver;
          if (intercept(newer() ? 0x409a : 0x9a) === -1) {
            flags = newer() ? 0x405a : 0x5a; at = 0x93326b; continue;
          }
          if (arrive(rx(), ry(), pace(), 0) <= m.i32(p + 0x8d0)) { at = 0x93327f; continue; }
          flags = newer() ? 0x405a : 0x5a; at = 0x93326b; continue;
        }
        case 0x93326b:
          intercept(flags);
          at = 0x93327f; continue;
        case 0x93327f:
          A.setMarked(m, mt(), p, -1);
          at = 0x93328a; continue;
        case 0x93328a: {
          w32(0x20, ry());
          const x = rx();
          w32(0x24, x);
          m.w32(p + 0x8c4, pace());
          if (m.u8(p + 0x882) & 1) { at = 0x933412; continue; }
          if (r8(0x11) !== 0) { at = 0x933412; continue; }
          if (Mv.distanceTo(m, p, x, r32(0x20), 1) <= 0x32) { at = 0x933412; continue; }
          let lim = (0x32 - C.div(m.i32(p + 0x64), 2)) | 0;
          m.w32(TEMP_B, lim);
          if (m.u8(mt() + 0x144) !== 0) {
            const c = (m.i32(p + 0x348) - 10) | 0;
            const e = c < 0 ? 0 : c;
            lim = (lim + C.div(Math.imul(e, c), 2)) | 0;
            m.w32(TEMP_B, lim);
          }
          if (pf() <= m.i32(TEMP_B)) { at = 0x933412; continue; }
          sx(r32(0x24)); sy(r32(0x20));
          if (r32(0x14) < 0xf && mayAttack(r32(0x24), r32(0x20)) === 0) stepBackTarget();
          if (arrive(rx(), ry(), m.i32(p + 0x8c4), 0x10) > m.i32(p + 0x8d0)) { at = 0x933412; continue; }
          m.w32(p + 0x8d8, 0x10);
          m.w32(p + 0x8cc, 0x196);
          return;
        }
        case 0x933412: {
          const M = mt();
          let skip = false;
          if (m.u16(M + 6) >= 0xd1 && (A.managerInstruction(m, p, 0x40000, 0x400000) & 0xff) === 0) skip = true;
          else if (m.u8(p + 0xb28) === 0 || m.u8(M + 0x144) !== 0 || m.u8(p + 0x9c0) !== 0) skip = true;
          else if ((A.nearFarEnd(m, p, ry(), 300) & 0xff) !== 0) skip = true;
          if (skip) { at = 0x9335e8; continue; }
          const h = head(m.i32(M + 0x6d0), m.i32(M + 0x6d4));
          sy(r32(0x20)); sx(r32(0x24));
          if (r32(0x14) < 0xf && mayAttack(r32(0x24), r32(0x20)) === 0) {
            sx((rx() - tx(h)) | 0); sy((ry() - ty(h)) | 0);
          }
          at = 0x9334c6; continue;
        }
        case 0x9334c6:
        case 0x9336b6: {
          const bh = m.i16(ballOf() + 0x3eec);
          const n = turnCost((C.i16(head(rx(), ry())) - bh) | 0);
          const r = (arrive(rx(), ry(), m.i32(p + 0x8c4), 4) - n) | 0;
          if (r <= m.i32(p + 0x8d0)) { m.w32(p + 0x8d8, 4); at = 0x9338e9; continue; }
          if (at === 0x9336b6) { at = 0x933743; continue; }
          const y = m.u8(p + 0x5b) ? m.i32(p + 0x78) : 0;
          const h = head(m.i32(p + 0x80), y);
          if (r32(0x14) < 0xf && mayAttack(rx(), ry()) === 0) {
            sx((rx() - tx(h)) | 0); sy((ry() - ty(h)) | 0);
          }
          if (arrive(rx(), ry(), m.i32(p + 0x8c4), 2) > m.i32(p + 0x8d0)) { at = 0x933743; continue; }
          m.w32(p + 0x8d8, 2);
          at = 0x9338e9; continue;
        }
        case 0x9335e8: {
          const y = m.u8(p + 0x5b) ? m.i32(p + 0x78) : 0;
          const h = head(m.i32(p + 0x80), y);
          if (r32(0x14) < 0xf && mayAttack(rx(), ry()) === 0) {
            sx((rx() - tx(h)) | 0); sy((ry() - ty(h)) | 0);
          }
          if (arrive(rx(), ry(), m.i32(p + 0x8c4), 2) <= m.i32(p + 0x8d0)) {
            m.w32(p + 0x8d8, 2); at = 0x9338e9; continue;
          }
          const M = mt();
          const h2 = head(m.i32(M + 0x6d0), m.i32(M + 0x6d4));
          sy(r32(0x20)); sx(r32(0x24));
          if (r32(0x14) < 0xf && mayAttack(r32(0x24), r32(0x20)) === 0) {
            sx((rx() - tx(h2)) | 0); sy((ry() - ty(h2)) | 0);
          }
          at = 0x9336b6; continue;
        }
        case 0x933743: {
          const ph = m.u16(p + 0x50);
          sx(r32(0x24)); sy(r32(0x20));
          if (r32(0x14) < 0xf && mayAttack(r32(0x24), r32(0x20)) === 0) {
            sx((rx() - tx(ph)) | 0); sy((ry() - ty(ph)) | 0);
          }
          const n = turnCost((m.i16(p + 0x50) - m.i16(ballOf() + 0x3eec)) | 0);
          const b = ballOf();
          if (m.i32(b + 8) <= m.i32(b + 0x3f20)) { m.w32(p + 0x8d8, 0x200); at = 0x9338e9; continue; }
          const r = (arrive(rx(), ry(), m.i32(p + 0x8c4), 0x200) - n) | 0;
          if (r <= m.i32(p + 0x8d0)) { m.w32(p + 0x8d8, 0x200); at = 0x9338e9; continue; }
          sx(r32(0x24)); sy(r32(0x20));
          if (r32(0x14) < 0xf && mayAttack(r32(0x24), r32(0x20)) === 0) stepBackTarget();
          at = 0x9338d2; continue;
        }
        case 0x9338d2:
          m.w32(p + 0x8c4, pace());
          m.w32(p + 0x8d8, 0x10);
          at = 0x9338e9; continue;
        case 0x9338e9:
          m.w32(p + 0x8cc, code8cc());
          return;
        case 0x933909: {
          const M = mt();
          if (!(m.u16(M + 6) >= 0xd7 && m.i32(p + 0x8f4) === 0x196)) {
            const width = (0x78 - C.div(m.i32(p + 0x64), 2)) | 0;
            if (facing(m.i32(M + 0x6d0), m.i32(M + 0x6d4), width) !== 0)
              m.w32(p + 0x9c8, (m.i32(mt() + 0xb0) + 1) | 0);
          }
          m.w32(p + 0x8bc, -1); m.w32(p + 0x8c0, -1); m.w32(p + 0x8c4, -1);
          m.w32(p + 0x8d8, 0x10);
          at = 0x933977; continue;
        }
        case 0x933977:
          m.w32(p + 0x8cc, bl ? 0xd3 : 0);
          return;
        default:
          throw new Error('chaseBall: no label ' + at.toString(16));
      }
    }
  }

  const api = { airChallenge, chaseBall, NotPorted };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMFourCCycle = api;
})(this);
