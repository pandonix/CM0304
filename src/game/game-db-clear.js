// W1-E: emptying the database's tables before a load (cm0304.exe 4.1.5):
// 00740ef0, run by the DATABASE load 00749ae0 at 00749b82, and the array
// functions it reaches.
//
// The database keeps 32 tables at +0xc..+0x88 (each: +0 its record array,
// +0xc a second, embedded array); each array is emptied through its vf6
// (+0x18) with (1, 1). The person-language link array at +0xec is destroyed
// and freed, and a new empty one (0x10 bytes) put in its place.
//
// Emptying an array with elements calls its vf10 (+0x28) on every slot (the
// element's deleting destructor, through 0073d8b0 for the tables): in the
// load the arrays are still empty here, so no destructor runs.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const u32 = v => v >>> 0;
  const VT_LINKS = 0x00c0e51c;              // T_DEL_STEP_ARRAY_PAUPERSON_LANGUAGE_LINK_J_0GE
  const VT_LINKS_BASE = 0x00c0e09c;         // T_BASE_DEL_STEP_ARRAY_...
  const VT_LINKS_BASE2 = 0x00c0d294;        // T_BASE_DEL_ARRAY_...
  const VT_LINKS_ARRAY = 0x00c0ca04;        // T_ARRAY_...

  // every slot through vf10, then 0; the block freed when `free` is set
  function dropAll(R, a) {
    const m = R.m;
    for (let i = 0; i < m.i32(a + 8); i++) {
      R.vcall(a, 0x28, u32(m.u32(a + 4) + 4 * i));
      m.w32(u32(m.u32(a + 4) + 4 * i), 0);
    }
  }

  // 007c0020 (array clear): with `drop`, every slot through vf10 and 0;
  // with `release`, the block freed; the count 0
  function clear(R, a, drop, release) {
    const m = R.m;
    if (m.u32(a + 4) !== 0) {
      if ((drop & 0xff) && m.i32(a + 8) > 0) dropAll(R, a);
      if ((release & 0xff) && m.u32(a + 4) !== 0) {
        R.free(m.u32(a + 4));
        m.w32(a + 4, 0);
      }
    }
    m.w32(a + 8, 0);
  }

  // 0072f9d0 (table array vf6): clear; with `release` also the capacity 0
  function clearTable(R, a, drop, release) {
    R.call(0x007c0020, a, drop, release);
    if (release & 0xff) R.m.w32(a + 0xc, 0);
  }

  // 0078a050 (index array vf6): with `release` the block freed and the
  // capacity 0; the count 0
  function clearIndex(R, a, _drop, release) {
    const m = R.m;
    if ((release & 0xff) && m.u32(a + 4) !== 0) {
      R.free(m.u32(a + 4));
      m.w32(a + 4, 0);
    }
    m.w32(a + 8, 0);
    if (release & 0xff) m.w32(a + 0xc, 0);
  }

  // the three destructor bodies of the link array: 0073f230 -> 0073d250 ->
  // 00739430, each setting its class's vftable, emptying (vf10 on every
  // slot, then free), and the last one freeing again under the base class
  function linksDtor(R, a, vt, next) {
    const m = R.m;
    m.w32(a, vt);
    if (m.u32(a + 4) !== 0) {
      dropAll(R, a);
      if (m.u32(a + 4) !== 0) {
        R.free(m.u32(a + 4));
        m.w32(a + 4, 0);
      }
    }
    m.w32(a + 8, 0);
    m.w32(a + 0xc, 0);
    R.call(next, a);
  }
  function linksDtorLast(R, a) {
    const m = R.m;
    m.w32(a, VT_LINKS_BASE2);
    if (m.u32(a + 4) !== 0) {
      dropAll(R, a);
      if (m.u32(a + 4) !== 0) {
        R.free(m.u32(a + 4));
        m.w32(a + 4, 0);
      }
    }
    m.w32(a + 8, 0);
    m.w32(a, VT_LINKS_ARRAY);
    if (m.u32(a + 4) !== 0) {
      R.free(m.u32(a + 4));
      m.w32(a + 4, 0);
    }
    m.w32(a + 8, 0);
  }

  // 0040ae00 (the link array's vf10): delete the element a slot points at
  // (operator delete 009740b0) and clear the slot. Not a ledger row (save
  // 222 never empties a link array with elements); W1-E2 ports it for the
  // targeted cases of 0073f230.
  function dropLink(R, slot) {
    const m = R.m;
    const p = m.u32(slot);
    if (p !== 0) {
      const E = R.sp;                      // esi and p pushed
      if (R.regs && R.regs.esi !== undefined && R.regs.esi !== null) m.w32((E - 4) >>> 0, R.regs.esi);
      m.w32((E - 8) >>> 0, p); m.w32((E - 0xc) >>> 0, 0x0040ae11);
      R.sp = (E - 0xc) >>> 0;
      try { R.call(0x009740b0, 0, p); } finally { R.sp = E; }
      m.w32(slot, 0);
    }
  }

  // 00740ef0 (ecx: the DATABASE); 1
  function clearDatabase(R, db) {
    const m = R.m;
    if (m.u32(db + 0xc) === 0) return 1;
    for (let off = 0xc; off <= 0x88; off += 4) {
      const t = m.u32(u32(db + off));
      R.vcall(m.u32(t), 0x18, 1, 1);
      R.vcall(u32(t + 0xc), 0x18, 1, 1);
    }
    const old = m.u32(db + 0xec);
    if (old !== 0) {
      R.call(0x0073f230, old);
      R.call(0x009740b0, 0, old);
    }
    const p = R.newMem(0x10);
    if (p === 0) { m.w32(db + 0xec, 0); return 1; }
    m.w32(p + 4, 0); m.w32(p + 8, 0); m.w32(p + 0xc, 0);
    m.w32(p, VT_LINKS);
    m.w32(db + 0xec, p);
    return 1;
  }

  const PORTS = {
    0x00740ef0: (R, c) => clearDatabase(R, c),
    0x007c0020: (R, c, d, r) => { clear(R, c, d, r); },
    0x0072f9d0: (R, c, d, r) => { clearTable(R, c, d, r); },
    0x0078a050: (R, c, d, r) => { clearIndex(R, c, d, r); },
    0x0073f230: (R, c) => { linksDtor(R, c, VT_LINKS, 0x0073d250); },
    0x0073d250: (R, c) => { linksDtor(R, c, VT_LINKS_BASE, 0x00739430); },
    0x00739430: (R, c) => { linksDtorLast(R, c); },
    0x0040ae00: (R, _c, slot) => { dropLink(R, slot); },
  };

  const api = { PORTS, clearDatabase, clear };
  if (node && module.exports) module.exports = api;
  else root.CMGameDbClear = api;
})(this);
