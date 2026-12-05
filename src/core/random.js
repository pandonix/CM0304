// RANDOM (MT19937) and the match's logged draws, on the byte heap.
//
// Layout of a RANDOM object: +0 vftable, +4 state[624] (u32), +0x9c4 the
// read index. RANDOM::get (00974850) reads the state from the top down and
// decrements the index first. The twist sets the index to 625, not 624, so
// the first draw after every twist reads the index cell itself (value 624)
// as if it were state[624]. That quirk is part of the original sequence.
(function (root) {
  'use strict';
  const C = typeof require === 'function' ? require('./cint.js') : root.CInt;

  const N = 624, M = 397, IDX = 0x9c0;

  // 009747a0 RANDOM::mt_twist. st points at state[0].
  function mtTwist(m, st) {
    const s = i => m.u32(st + i * 4);
    const mix = (a, b, c) => {
      const y = ((((a ^ b) & 0x7ffffffe) ^ a) >>> 1);
      return (y ^ ((-(b & 1)) & 0x9908b0df) ^ c) >>> 0;
    };
    let i = 0;
    for (; i < N - M; i++) m.w32(st + i * 4, mix(s(i), s(i + 1), s(i + M)));
    for (; i < N - 1; i++) m.w32(st + i * 4, mix(s(i), s(i + 1), s(i + M - N)));
    m.w32(st + (N - 1) * 4, mix(s(N - 1), s(0), s(M - 1)));
    m.w32(st + IDX, 625);
  }

  // 009748f0 RANDOM::mt_seed.
  function mtSeed(m, st, seed) {
    m.w32(st, seed);
    let prev = seed >>> 0;
    for (let i = 1; i < N; i++) {
      prev = (Math.imul((prev >>> 30) ^ prev, 0x6c078965) + i) >>> 0;
      m.w32(st + i * 4, prev);
    }
    m.w32(st + IDX, 0);
    mtTwist(m, st);
  }

  // 00974850 RANDOM::get(n): 0..n-1 for n > 0, 0 for n = 0, n..-1 for n < 0.
  function get(m, st, n) {
    if (m.u32(st + IDX) === 0) mtTwist(m, st);
    const i = (m.u32(st + IDX) - 1) >>> 0;
    m.w32(st + IDX, i);
    let y = m.u32(st + i * 4);
    y = (y ^ (y >>> 11)) >>> 0;
    y = (y ^ ((y & 0xff3a58ad) << 7)) >>> 0;
    y = (y ^ ((y & 0xffffdf8c) << 15)) >>> 0;
    y = ((y >>> 18) ^ y) & 0x7fffffff;
    return C.mulHigh(y, (n * 2) | 0);
  }

  // 009748c0 random_below: the RANDOM object's state starts 4 bytes in.
  const randomBelow = (m, rnd, n) => get(m, rnd + 4, n);

  const MATCH_RANDOM = 0x427b8, MATCH_RANDOM_LOG = 0x427a8;

  // 008bca20 MATCH::rand_logged. `self` is any match object whose +0x68
  // points at the MATCH. A non-null logger receives the value (network
  // sync); the port reports it through m.hooks.randLog.
  function randLogged(m, self, n) {
    const match = m.u32(self + 0x68);
    const v = randomBelow(m, match + MATCH_RANDOM, n);
    if (m.u32(match + MATCH_RANDOM_LOG) !== 0) {
      if (!m.hooks.randLog) throw new Error('random logger set but no hook installed');
      m.hooks.randLog(v);
    }
    return v;
  }

  // 008bca50 MATCH::rand_range_logged: a value in [lo, hi), arguments in either order.
  function randRangeLogged(m, self, lo, hi) {
    if (hi < lo) { const t = hi; hi = lo; lo = t; }
    const match = m.u32(self + 0x68);
    const v = (randomBelow(m, match + MATCH_RANDOM, (hi - lo) | 0) + lo) | 0;
    if (m.u32(match + MATCH_RANDOM_LOG) !== 0) {
      if (!m.hooks.randLog) throw new Error('random logger set but no hook installed');
      m.hooks.randLog(v);
    }
    return v;
  }

  const api = { mtTwist, mtSeed, get, randomBelow, randLogged, randRangeLogged, MATCH_RANDOM, MATCH_RANDOM_LOG };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMRandom = api;
})(this);
