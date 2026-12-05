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

  const api = {
    cstr, strcoll,
    malloc: (m, n) => m.malloc(n),
    realloc: (m, p, n) => m.realloc(p, n),
    free: (m, p) => m.free(p),
    memmove: (m, d, s, n) => { m.copy(d, s, n); return d; },
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMCrt = api;
})(this);
