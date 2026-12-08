// The few C runtime functions the match code calls, on the byte memory.
// They mirror the oracle's stand-ins (tools/match-oracle/machine.py CRT).
(function (root) {
  'use strict';

  function cstr(m, a) {
    const out = [];
    for (let b = m.u8(a); b !== 0; b = m.u8(++a)) out.push(b);
    return out;
  }

  // strcoll in the "C" locale: byte-wise comparison, -1 / 0 / 1.
  function strcoll(m, a, b) {
    const x = cstr(m, a), y = cstr(m, b);
    const n = Math.min(x.length, y.length);
    for (let i = 0; i < n; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
    return x.length === y.length ? 0 : (x.length < y.length ? -1 : 1);
  }

  function wstr(m, a) {
    const out = [];
    for (let c = m.u16(a); c !== 0; a += 2, c = m.u16(a)) out.push(c);
    return out;
  }

  // wcscoll in the "C" locale: comparison by UTF-16 code unit, -1 / 0 / 1.
  // The 4.1.5 Chinese exe keeps names as wide strings; its callers in the
  // match code only test the result for 0.
  // msvcr71 runs wcscmp here: both strings in step, one unit of each per
  // step, stopping at the first difference or the end of b; the port reads
  // no further than that either.
  function wcscoll(m, a, b) {
    for (;; a += 2, b += 2) {
      const x = m.u16(a), y = m.u16(b);
      if (x !== y) return x < y ? -1 : 1;
      if (y === 0) return 0;
    }
  }

  const api = {
    cstr, strcoll, wstr, wcscoll,
    malloc: (m, n) => m.malloc(n),
    realloc: (m, p, n) => m.realloc(p, n),
    free: (m, p) => m.free(p),
    memmove: (m, d, s, n) => { m.copy(d, s, n); return d; },
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMCrt = api;
})(this);
