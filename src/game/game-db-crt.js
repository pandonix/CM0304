// W1-E2: C runtime functions the database code calls, as the game's own
// msvcr71.dll (7.10.3052) runs them (read from its machine code; the
// oracle runs the DLL's code itself: tools/game-oracle/gamevm.py REAL).
//
// They are called through the exe's import thunks, so they are registered
// at the thunk addresses: bsearch 00a400a6. The comparator is a game
// function, called through the runtime (cdecl: key, element); the id
// comparator 0071d170 is here too (not a ledger row: Ghidra did not cut it).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const u32 = v => v >>> 0;

  // msvcr71 bsearch (7c36679d): lo and hi are element addresses (unsigned
  // compares); with num elements left, the middle one is lo + half * width
  // for odd num and lo + (half - 1) * width for even num. A miss below
  // moves hi under the middle and leaves half elements for odd num, half -
  // 1 for even; a miss above moves lo past the middle and leaves half.
  // With one element left it is compared once more on its own. The
  // element's address, or 0. Its frame: ebp, ebx, esi, edi saved, then the
  // element and the key pushed for the comparator; lo and the odd bit go to
  // the slots of `base` and `num`, when the caller has put them there.
  function bsearch(R, key, base, num, width, cmp) {
    num = u32(num); width = u32(width);
    let lo = u32(base);
    let hi = u32(Math.imul(u32(num - 1), width) + lo);
    const m = R.m, E = R.sp, regs = R.regs, r0 = regs || {};
    ['ebp', 'ebx', 'esi', 'edi'].forEach((k, i) => { if (r0[k] !== undefined && r0[k] !== null) m.w32(u32(E - 4 - 4 * i), r0[k]); });
    const slots = m.u32(u32(E + 4)) === u32(key) && m.u32(u32(E + 8)) === lo && m.u32(u32(E + 0xc)) === num;
    let esi = r0.esi;
    const compare = (at, half, ret) => {
      m.w32(u32(E - 0x14), at); m.w32(u32(E - 0x18), key); m.w32(u32(E - 0x1c), ret);
      R.sp = u32(E - 0x1c); R.regs = Object.assign({}, r0, { ebp: u32(E - 4), ebx: half, esi, edi: hi });
      try { return R.call(cmp, 0, key, at) | 0; } finally { R.sp = E; R.regs = regs; }
    };
    if (lo > hi) return 0;
    for (;;) {
      const half = num >>> 1;
      if (slots) m.w32(u32(E + 8), lo);
      if (half === 0) {
        if (num === 0) return 0;
        return compare(lo, 0, 0x7c36681c) === 0 ? lo : 0;
      }
      const odd = num & 1;
      if (slots) m.w32(u32(E + 0xc), odd);
      const mid = u32(Math.imul(odd ? half : u32(half - 1), width) + lo);
      esi = mid;
      const r = compare(mid, half, 0x7c3667dd);
      if (r === 0) return mid;
      if (r < 0) {
        hi = esi = u32(mid - width);
        num = odd ? half : u32(half - 1);
      } else {
        lo = esi = u32(mid + width);
        num = half;
      }
      if (lo > hi) return 0;
    }
  }

  // 0071d170: the bsearch comparator of records by id (cdecl: two
  // pointers to record pointers): key id - element id (+4 each)
  function byId(R, a, b) {
    const m = R.m;
    return (m.u32(u32(m.u32(a) + 4)) - m.u32(u32(m.u32(b) + 4))) | 0;
  }

  // -- msvcr71 __RTDynamicCast (7c35a28f) -------------------------------
  // The MSVC RTTI layout: an object's vftable -4 is its complete object
  // locator (+4 offset of this subobject, +8 constructor displacement
  // offset, +0x10 class hierarchy descriptor: +4 attributes (1 multiple,
  // 2 virtual inheritance), +8 number of base classes, +0xc base class
  // array). A base class descriptor: +0 type descriptor (its name at +8),
  // +4 number of bases it contains (listed right after it), +8 the member
  // displacement (mdisp, pdisp, vdisp), +0x14 attributes. Types are equal
  // when the descriptors are the same or the names are (strcmp).
  function sameType(m, a, b) {
    if (a === b) return true;
    for (let k = 0; ; k++) {
      const x = m.u8(u32(a + 8 + k));
      if (x !== m.u8(u32(b + 8 + k))) return false;
      if (x === 0) return true;
    }
  }
  // 7c359fe6: the offset of a base given its displacement at pmd, in the
  // object at p (through the virtual base table when pdisp >= 0)
  function pmdOffset(m, p, pmd) {
    const pdisp = m.i32(u32(pmd + 4));
    let o = 0;
    if (pdisp >= 0) o = (pdisp + m.i32(u32(m.u32(u32(p + pdisp)) + m.i32(u32(pmd + 8))))) | 0;
    return (m.i32(pmd) + o) | 0;
  }
  // 7c359f7b: the complete object of p
  function completeObject(m, p) {
    const col = m.u32(u32(m.u32(p) - 4));
    let o = u32(p - m.u32(col + 4));
    const cd = m.u32(col + 8);
    if (cd !== 0) o = u32(o + m.u32(u32(p - cd)));
    return o;
  }
  const bases = (m, col) => { const chd = m.u32(col + 0x10); return [m.u32(chd + 8), m.u32(chd + 0xc)]; };
  // 7c359f91: single inheritance: the first visible base of the target type
  function findSI(m, col, target) {
    const [n, arr] = bases(m, col);
    for (let i = 0; i < n; i++) {
      const b = m.u32(u32(arr + 4 * i));
      if (sameType(m, m.u32(b), target) && !(m.u32(b + 0x14) & 1)) return b;
    }
    return 0;
  }
  // 7c35a061: multiple inheritance: a target base that contains the source
  // type at the source pointer's offset; else the first public target base
  function findMI(m, col, obj, src, delta, target) {
    const [n, arr] = bases(m, col);
    for (let i = 0; i < n; i++) {
      const b = m.u32(u32(arr + 4 * i));
      if (!sameType(m, m.u32(b), target)) continue;
      const nc = m.u32(b + 4);
      for (let j = 0; j < nc; j++) {
        const s = m.u32(u32(arr + 4 * (i + 1 + j)));
        if (sameType(m, m.u32(s), src) && pmdOffset(m, obj, u32(s + 8)) === delta) return b;
      }
    }
    for (let i = 0; i < n; i++) {
      const b = m.u32(u32(arr + 4 * i));
      if (sameType(m, m.u32(b), target) && !(m.u32(b + 0x14) & 3)) return b;
    }
    return 0;
  }
  // 7c35a15a: virtual inheritance: as findMI, but every target base that
  // contains the source at that offset must sit at the same offset
  // (else 0: ambiguous), the last one is taken
  function findVI(m, col, obj, src, delta, target) {
    const [n, arr] = bases(m, col);
    let found = 0;
    for (let i = 0; i < n; i++) {
      const b = m.u32(u32(arr + 4 * i));
      if (!sameType(m, m.u32(b), target)) continue;
      const nc = m.u32(b + 4);
      for (let j = 0; j < nc; j++) {
        const s = m.u32(u32(arr + 4 * (i + 1 + j)));
        if (!sameType(m, m.u32(s), src) || pmdOffset(m, obj, u32(s + 8)) !== delta) continue;
        if (found !== 0 && pmdOffset(m, obj, u32(found + 8)) !== pmdOffset(m, obj, u32(b + 8))) return 0;
        found = b;
      }
    }
    if (found !== 0) return found;
    for (let i = 0; i < n; i++) {
      const b = m.u32(u32(arr + 4 * i));
      if (sameType(m, m.u32(b), target) && !(m.u32(b + 0x14) & 3)) return b;
    }
    return 0;
  }
  // (p, vfDelta, source type, target type, isReference): the target
  // subobject or 0. A failed reference cast throws bad_cast in the
  // original (not ported); a bad object faults inside the DLL's __try.
  function dynamicCast(R, p, vfDelta, src, target, isRef) {
    const m = R.m;
    p = u32(p);
    if (p === 0) return 0;
    const obj = completeObject(m, p);
    const col = m.u32(u32(m.u32(p) - 4));
    const delta = (u32(p - vfDelta) - obj) | 0;
    const attr = m.u32(u32(m.u32(col + 0x10) + 4));
    const b = !(attr & 1) ? findSI(m, col, target)
      : !(attr & 2) ? findMI(m, col, obj, src, delta, target) : findVI(m, col, obj, src, delta, target);
    if (b !== 0) return u32(obj + pmdOffset(m, obj, u32(b + 8)));
    if (isRef) throw new Error('__RTDynamicCast: bad_cast of a reference (not ported)');
    return 0;
  }

  const PORTS = {
    0x0071d170: (R, _c, a, b) => byId(R, a, b),
    0x00a40114: (R, _c, p, vfDelta, src, target, isRef) => dynamicCast(R, p, vfDelta, src, target, isRef),
    0x00a400a6: (R, _c, key, base, num, width, cmp) => bsearch(R, key, base, num, width, cmp),
  };

  const api = { PORTS, bsearch, byId };
  if (node && module.exports) module.exports = api;
  else root.CMGameDbCrt = api;
})(this);
