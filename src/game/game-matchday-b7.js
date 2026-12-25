// W1-Z7: block b7 of the match-day set-up (tools/game-oracle/w1z5-blocks.tsv):
// the four tail calls of 0061c970 (00652ff0, 0042cb50, 00618950, 0043b950)
// and what they call, ported from cm0304.exe 4.1.5. Same conventions as
// game-matchday.js: a port is fn(R, ecx, ...stack arguments), `E` is its
// entry esp (R.sp when called: the return-address slot), callees are
// entered at the original's esp for the call (`at` / `vat`).
//
// The block also holds four functions the block table lists under b4b, b5
// and b6 (007bb880, 0066b640, 00402840, 00618640), which b7 needs to run,
// and the qsort comparator 00429b10 (not in the call tree: the qsort port
// calls it).
//
// On save 2007-205 each root runs once in the D2 step 0043cb6e/0061c970#1
// (00652ff0 ten times; src/test/game-matchday-b7.test.js). Branches the
// traced calls do not take are ported from the disassembly (marked
// untested) or throw Unported; a call of an unregistered function throws
// Unported by itself (docs/game-heap.md 51 lists them).
// Registered through game-load.js's PORTS.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const Rt = node ? require('./game-rt.js') : root.CMGameRt;
  const { at, vat } = B;

  const u32 = v => v >>> 0;
  const i8 = v => (v << 24) >> 24;
  const i16 = v => (v << 16) >> 16;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const NEW = 0x009740c0, FREE = 0x00a3ff52, REALLOC = 0x00401050, HEAP = 0x00eecc70;
  const RNG = 0x00eee510, RANDOM_BELOW = 0x00982790;
  const PERSON = 0x0074d2f0;
  // the secondary base of an object with a virtual base (game-matchday.js)
  const vbase = (m, p) => u32(p + 4 + (m.u32(u32(m.u32(u32(p + 4)) + 4)) | 0));

  // ---------------------------------------------------------------------
  // 00652ff0 and its callees
  // ---------------------------------------------------------------------

  // 007bb6c0 / 007bb730 / 007bb880: kind tests on the byte +0x8d (with or
  // without the pointer +0x4c); eax 1 or 0
  def(0x007bb6c0, 0, 'u32', (R, t) => {
    const m = R.m;
    if (m.u32(u32(t + 0x4c)) === 0) return 0;
    const k = m.u8(u32(t + 0x8d));
    return k >= 2 && k <= 5 ? 1 : 0;
  });
  def(0x007bb730, 0, 'u32', (R, t) => {
    const m = R.m;
    if (m.u32(u32(t + 0x4c)) !== 0) return 0;
    const k = m.u8(u32(t + 0x8d));
    return k === 2 || k === 4 || k === 5 ? 1 : 0;
  });
  def(0x007bb880, 0, 'u32', (R, t) => {
    const k = R.m.u8(u32(t + 0x8d));
    return k === 9 || k === 0xd ? 1 : 0;
  });
  // 00402840 (thiscall; list): the list's vf +0x18 (1, 1), then its vf +4
  // with this's +0x48 when that is set; al = the list's byte +8
  def(0x00402840, 1, 'u8', (R, t, l) => {
    const m = R.m;
    const E = R.sp;
    vat(R, u32(E - 0x14), l, 0x18, 1, 1);
    const v = m.u32(u32(t + 0x48));
    if (v !== 0) vat(R, u32(E - 0x10), l, 4, v);
    return m.u8(u32(l + 8));
  });
  // 00618640 (thiscall): a pointer holder's destructor: vftable 00bf4770,
  // the buffer +4 freed and cleared, the byte +8 cleared
  def(0x00618640, 0, null, (R, t) => {
    const m = R.m;
    m.w32(t, 0x00bf4770);
    const p = m.u32(u32(t + 4));
    if (p !== 0) {
      at(R, u32(R.sp - 0xc), FREE, null, p);
      m.w32(u32(t + 4), 0);
    }
    m.w8(u32(t + 8), 0);
  });
  // 00651e90 (thiscall; who, a, b): a random entry of one of this's lists
  // (by who's type, its vf +8: 1 .. 6 the lists at +0x44, +0x54, +0x34,
  // +0x64, +0x84, +0x74; else the object a itself), starting at
  // random_below(count) and wrapping round: the first entry [item] whose
  // owner (the virtual base's vf +0x60) is set and is neither a nor b, and
  // whose byte +4 is 0. 0 when there is none or an argument is 0.
  const LIST_AT = [0x44, 0x54, 0x34, 0x64, 0x84, 0x74];
  def(0x00651e90, 3, 'u32', (R, t, who, a, b) => {
    const m = R.m;
    const E = R.sp;
    if (u32(who) === 0 || u32(a) === 0 || u32(b) === 0) return 0;
    const ty = u32(vat(R, u32(E - 8), who, 8));
    const k = u32(ty - 1);
    const l = k <= 5 ? u32(t + LIST_AT[k]) : u32(a);
    let n = m.i32(u32(l + 8));
    let lo = 0;
    if (n < 0) { lo = n; n = 0; }
    const start = u32(u32(at(R, u32(E - 0x18), RANDOM_BELOW, RNG, u32(n - lo))) + lo) | 0;
    let i = start;
    for (;;) {
      const e = m.u32(u32(vat(R, u32(E - 0x18), l, 0x20, i)));
      if (e !== 0 && m.u32(e) !== 0) {
        const o = u32(vat(R, u32(E - 0x14), vbase(m, m.u32(e)), 0x60));
        if (o !== 0 && m.u8(u32(e + 4)) === 0 && o !== u32(a) && o !== u32(b)) return e;
      }
      i = (i + 1) | 0;
      if (i >= m.i32(u32(l + 8))) i = 0;
      if (i === start) return 0;
    }
  });
  // 00652ff0 (thiscall; fixture): the fixture's competition (+4; its vf
  // +0x1c with 1) and its two clubs (+0x10, +0x18) decide where a person is
  // picked from (00651e90 with the clubs' managers, 0074d2f0, and their
  // +0x88; 00651e20 / 00651f90 / 00652bb0 for the other kinds, not ported).
  // A pointer holder (vftable 00bf4770, 00618640) lives at E-0x18; the
  // competition's vf +0x70 fills it. On a pick: this +0x30 = 1, the pick's
  // byte +4 = 1, eax = the pick's [0]; else 0.
  //   competition vf +0x58: the branch by the clubs' byte +0x24 (untested;
  //     00461360 and 00651e20 not ported)
  //   vf +0x44, or vf +0x50 / +0x40 when +0x30 and +0x34 are not set: the
  //     holder filled (vf +0x70); a result over 1, or no next stage (+0x48),
  //     goes to 00652bb0 (not ported) when both managers exist
  //   vf +0x30 / +0x34: 00651e20 or 00651f90 (not ported)
  def(0x00652ff0, 1, 'u32', (R, t, fx) => {
    const m = R.m;
    const E = R.sp;
    const H = u32(E - 0x18);
    m.w32(H, 0x00bf4770); m.w32(u32(E - 0x14), 0); m.w8(u32(E - 0x10), 0);
    if (u32(fx) === 0) return 0;
    if (m.u32(u32(fx + 4)) === 0) return 0;
    if ((vat(R, u32(E - 0x2c), m.u32(u32(fx + 4)), 0x1c, 1) & 0xff) === 0) {
      // the holder's buffer is freed (never set here) and its vftable kept
      const p = m.u32(u32(E - 0x14));
      m.w32(H, 0x00bf4770);
      if (p !== 0) at(R, u32(E - 0x2c), FREE, null, p);
      return 0;
    }
    const S = u32(E - 0x2c);
    const done = () => { at(R, S, 0x00618640, H); return 0; };
    let c = m.u32(u32(fx + 4));
    if (c === 0) return done();
    const ca = m.u32(u32(fx + 0x10)), cb = m.u32(u32(fx + 0x18));
    if (ca === 0 || cb === 0) return done();
    const person = o => u32(at(R, S, PERSON, o));
    // 00653134: the pick from c's stage
    const pick3 = st => {
      const pb = person(cb);
      const pa = u32(at(R, u32(E - 0x30), PERSON, ca));
      return u32(at(R, u32(E - 0x38), 0x00651e90, t, st, pa, pb));
    };
    // 00653173 / 0065320a: 00652bb0 with both managers' +0x88, or 0
    const stage2 = () => {
      if (person(ca) === 0 || person(cb) === 0) return 0;
      const xb = m.u32(u32(person(cb) + 0x88));
      const xa = m.u32(u32(person(ca) + 0x88));
      return u32(at(R, u32(E - 0x34), 0x00652bb0, t, xa, xb));
    };
    // 0065315c / 006531ef: the holder filled by vf +0x70
    const filled = () => {
      const r = i8(vat(R, u32(E - 0x30), c, 0x70, H));
      if (r <= 1) {
        const nx = m.u32(u32(c + 0x48));
        if (nx !== 0) return pick3(nx);
      }
      return pick3(stage2());
    };
    let r;
    if ((vat(R, S, c, 0x58) & 0xff) !== 0) {
      // untested
      if (m.u8(u32(ca + 0x24)) === 1 || m.u8(u32(cb + 0x24)) === 1) {
        let o;
        if (person(ca) !== 0) o = ca;
        else if (person(cb) !== 0) o = cb;
        else return done();
        r = pick3(m.u32(u32(person(o) + 0x88)));
      } else {
        const pa = person(ca);
        if (pa === 0) return done();
        const e = m.u32(u32(vat(R, u32(E - 0x30), u32(t + 0x20), 0x20, m.u32(u32(pa + 8)))));
        r = 0;
        let tried = false;
        if (m.i16(u32(e + 6)) <= 3 && m.u32(u32(pa + 0x88)) !== 0 &&
            (u32(at(R, u32(E - 0x34), 0x00461360, RNG, 0, 0x64)) | 0) <= 0x4b) {
          const x = m.u32(u32(pa + 0x88));
          const pb = person(cb);
          r = u32(at(R, u32(E - 0x38), 0x00651e90, t, x, pa, pb));
          tried = true;
        }
        if (!tried || r === 0) r = u32(at(R, u32(E - 0x34), 0x00651e20, t, pa, 0));
      }
    } else if ((vat(R, S, c, 0x44) & 0xff) !== 0) {
      r = filled();
    } else if ((vat(R, S, c, 0x30) & 0xff) !== 0 || (vat(R, S, c, 0x34) & 0xff) !== 0) {
      // untested
      if ((vat(R, S, c, 0x34) & 0xff) !== 0) {
        const big = m.u8(u32(fx + 0x4f)) > 5 ? 1 : 0;
        r = u32(at(R, u32(E - 0x34), 0x00651e20, t, u32(at(R, u32(E - 0x30), PERSON, ca)), big));
      } else r = u32(at(R, u32(E - 0x30), 0x00651f90, t, c));
    } else if ((vat(R, S, c, 0x50) & 0xff) !== 0 || (vat(R, S, c, 0x40) & 0xff) !== 0) {
      r = filled();
    } else return done();
    if (r === 0) return done();
    m.w8(u32(t + 0x30), 1);
    const v = m.u32(r);
    m.w8(u32(r + 4), 1);
    at(R, S, 0x00618640, H);
    return v;
  });

  // ---------------------------------------------------------------------
  // 0042cb50 and its callees
  // ---------------------------------------------------------------------

  // 0072ae60 (cdecl; kind byte): 1 for kinds 2, 3, 5, 6, 7 (the table at
  // 0072ae88); al only
  def(0x0072ae60, 1, 'u8', (R, _, k) => {
    const v = i8(k);
    return v === 2 || v === 3 || v === 5 || v === 6 || v === 7 ? 1 : 0;
  }, { cdecl: true });
  // 0055b9d0: the u32 at +0x80
  def(0x0055b9d0, 0, 'u32', (R, t) => R.m.u32(u32(t + 0x80)));
  // 0042c6d0 (thiscall): an empty pointer array (vftable 00adbbf4); eax = this
  def(0x0042c6d0, 0, 'u32', (R, t) => {
    const m = R.m;
    m.w32(u32(t + 0xc), 0); m.w16(u32(t + 0x10), 0); m.w16(u32(t + 0x14), 0);
    m.w32(u32(t + 8), 0x00adbbf4);
    return u32(t);
  });
  // 00429b10 (cdecl qsort comparator; two element pointers): 0097a3d0 on
  // the texts +0x24 of [[*a] + 0x1c] and [[*b] + 0x1c]
  def(0x00429b10, 2, 'u32', (R, _, a, b) => {
    const m = R.m;
    const s = p => u32(m.u32(u32(m.u32(m.u32(p)) + 0x1c)) + 0x24);
    return at(R, u32(R.sp - 8), 0x0097a3d0, s(a), s(b));
  }, { cdecl: true });
  // 0042a190 (thiscall; competition): the group (this's list +0x10, count
  // +0x18) whose first item [0] is the competition, or whose item has the
  // same kind byte +0x63 and that kind passes 0072ae60; else 0. The kind is
  // stored in the low byte of the argument slot before the test, as the
  // original does.
  def(0x0042a190, 1, 'u32', (R, t, c) => {
    const m = R.m;
    const E = R.sp;
    for (let i = 0; i < m.i16(u32(t + 0x18)); i++) {
      const g = u32(vat(R, u32(E - 0x1c), u32(t + 0x10), 0x24, i));
      const o = m.u32(g);
      if (o === u32(c)) return g;
      const k = m.u8(u32(o + 0x63));
      if (k === m.u8(u32(c + 0x63))) {
        m.w8(u32(E + 4), k);
        if ((at(R, u32(E - 0x1c), 0x0072ae60, null, m.u32(u32(E + 4))) & 0xff) !== 0) return g;
      }
    }
    return 0;
  });
  // 0042cb50 (thiscall; fixtures a, competitions b): for each competition
  // of b (vf +0x24) a new group (0x18 bytes: [0] the competition, byte +4
  // its vf +0x100's byte +0x2d or -1, an empty pointer array at +8,
  // vftable 00adbb94) appended to this's list +0x10 (vf +4); competitions
  // of a kind that 0072ae60 passes get one group per kind (the kinds seen
  // are kept in a byte array at E-0x14 / E-0x10, searched through the
  // functor at E-0x20 whose vf 0 compares with the byte at E-0x28). Then
  // for each fixture of a (vf +0x24) a new record (0x44 bytes: two
  // 0x18-byte arrays made by 00a400ac / 0042c6d0, then fields from the
  // fixture) appended to its competition's group (0042a190, the group
  // array's vf +4); the argument slot b keeps the last record. Last, each
  // group's array of two or more is sorted (qsort with 00429b10), and the
  // kinds array freed.
  def(0x0042cb50, 2, null, (R, t, a, b) => {
    const m = R.m;
    const E = R.sp;
    const S = u32(E - 0x4c);
    const V = u32(E - 0x18), VP = u32(E - 0x14), VN = u32(E - 0x10), KEY = u32(E - 0x28), I = u32(E - 0x2c);
    m.w32(u32(E - 0x30), t);
    m.w32(V, 0x00adb898); m.w32(VP, 0); m.w8(VN, 0);
    m.w32(I, 0);
    for (let i = 0; i < m.i16(u32(b + 8)); i = m.i32(I)) {
      const c = u32(vat(R, S, b, 0x24, m.u32(I)));
      m.w8(KEY, m.u8(u32(c + 0x63)));
      let seen = false;
      if ((at(R, S, 0x0072ae60, null, m.u32(KEY)) & 0xff) !== 0) {
        const F = u32(E - 0x20);
        m.w32(F, 0x00adb9a8); m.w32(u32(E - 0x1c), KEY);
        const p = m.u32(VP);
        if (p !== 0) {
          const last = i8(m.u8(VN)) - 1;
          for (let j = 0; j <= last; j++) {
            if ((at(R, S, m.u32(m.u32(F)), F, u32(m.u32(VP) + j)) & 0xff) !== 0) { seen = true; break; }
          }
        }
        if (!seen) {
          const n = (m.u8(VN) + 1) & 0xff;
          m.w8(u32(E - 0x31), m.u8(u32(c + 0x63)));
          const q = u32(at(R, u32(E - 0x50), REALLOC, HEAP, m.u32(VP), u32(i8(n))));
          const old = i8(m.u8(VN));
          m.w8(VN, n);
          m.w32(VP, q);
          m.w8(u32(q + old), m.u8(u32(E - 0x31)));
        }
      }
      if (!seen) {
        const g = u32(at(R, S, NEW, null, 0x18));
        m.w32(u32(E - 0x24), g);
        let o = 0;
        if (g !== 0) {
          let k = 0xff;
          if (u32(vat(R, u32(E - 0x48), c, 0x100)) !== 0) k = m.u8(u32(u32(vat(R, u32(E - 0x48), c, 0x100)) + 0x2d));
          m.w32(u32(g + 0xc), 0); m.w16(u32(g + 0x10), 0); m.w16(u32(g + 0x14), 0);
          m.w32(u32(g + 8), 0x00adbb94);
          m.w32(g, c);
          m.w8(u32(g + 4), k);
          o = g;
        }
        vat(R, S, u32(t + 0x10), 4, o);
      }
      m.w32(I, u32(i + 1));
    }
    for (let i = 0; i < m.i16(u32(a + 8)); i++) {
      const pe = u32(vat(R, S, a, 0x24, i));
      const r = u32(at(R, S, NEW, null, 0x44));
      m.w32(u32(E + 8), r);
      let o = 0;
      if (r !== 0) {
        at(R, u32(E - 0x5c), 0x00a400ac, null, r, 0x18, 2, 0x0042c6d0, 0x0042c6f0);
        m.w8(u32(r + 0x30), 1);
        m.w32(r, m.u32(u32(pe + 0x10)));
        m.w32(u32(r + 0x18), m.u32(u32(pe + 0x18)));
        m.w8(u32(r + 4), m.u8(u32(pe + 0x14)));
        m.w8(u32(r + 0x1c), m.u8(u32(pe + 0x1c)));
        m.w32(u32(r + 0x34), 0xffffffff);
        m.w32(u32(r + 0x38), m.u32(u32(pe + 4)));
        m.w8(u32(r + 0x3c), m.u8(u32(pe + 0x48)));
        m.w8(u32(r + 0x3d), m.u8(u32(pe + 0x49)));
        m.w8(u32(r + 0x3e), 0); m.w8(u32(r + 0x3f), 0); m.w8(u32(r + 0x40), 0);
        o = r;
      }
      if (o !== 0) {
        const g = u32(at(R, S, 0x0042a190, t, m.u32(u32(pe + 4))));
        if (g !== 0) vat(R, S, u32(g + 8), 4, o);
      }
    }
    for (let i = 0; i < m.i16(u32(t + 0x18)); i++) {
      const g = u32(vat(R, S, u32(t + 0x10), 0x24, i));
      const d = m.u32(u32(g + 0xc));
      const n = m.i16(u32(g + 0x10));
      if (d !== 0 && n >= 2) at(R, u32(E - 0x58), 0x00a4010e, null, d, u32(n), 4, 0x00429b10);
    }
    const p = m.u32(VP);
    if (p !== 0) at(R, u32(E - 0x3c), FREE, null, p);
  });

  // ---------------------------------------------------------------------
  // 00618950 and its callees
  // ---------------------------------------------------------------------

  // 00404050 (thiscall; i): the address of element i of the pointer array
  // (+4 buffer, i16 count +8), 0 out of range
  def(0x00404050, 1, 'u32', (R, t, i) => {
    const m = R.m;
    const k = i16(i);
    if (k < 0 || k >= m.i16(u32(t + 8))) return 0;
    return u32(m.u32(u32(t + 4)) + 4 * k);
  });
  // 0066b640 (thiscall; v, i, c): put v at index i of the pointer array
  // (+4 buffer, i16 count +8, i16 capacity +0xc): inside the count through
  // 004fd6d0; else the capacity grown by 100s past i (00401050, the new
  // part zeroed), v stored and the count set to i + 1; eax = v
  def(0x0066b640, 3, 'u32', (R, t, v, i, c) => {
    const m = R.m;
    const E = R.sp;
    const k = i16(i);
    if (k < m.i16(u32(t + 8))) return at(R, u32(E - 0x18), 0x004fd6d0, t, v, i, c);
    if (k >= m.i16(u32(t + 0xc))) {
      let cap = m.u16(u32(t + 0xc));
      do cap = (cap + 0x64) & 0xffff; while (k >= i16(cap));
      const n = i16(cap);
      m.w16(u32(t + 0xc), cap);
      const p = u32(at(R, u32(E - 0x1c), REALLOC, HEAP, m.u32(u32(t + 4)), u32(n * 4)));
      const old = m.i16(u32(t + 8));
      m.w32(u32(t + 4), p);
      for (let q = old; q < n; q++) m.w32(u32(p + 4 * q), 0);
    }
    m.w32(u32(m.u32(u32(t + 4)) + 4 * k), v);
    m.w16(u32(t + 8), (k + 1) & 0xffff);
    return u32(v);
  });
  // 00616b80 (thiscall; x): whether an entry [item] of this's list +0x60
  // (i16 count +0x68) has x at +4; al only
  def(0x00616b80, 1, 'u8', (R, t, x) => {
    const m = R.m;
    const E = R.sp;
    const n = m.i16(u32(t + 0x68));
    for (let i = 0; i < n; i++) {
      const e = m.u32(u32(vat(R, u32(E - 0x18), u32(t + 0x60), 0x24, i)));
      if (e !== 0 && m.u32(u32(e + 4)) === u32(x)) return 1;
    }
    return 0;
  });
  // 006168f0 (thiscall; fixture): whether either club (+0x10, +0x18) has a
  // set +0x20 and a 00753030 result (its +0x1c) whose virtual base's vf
  // +0x140 says yes (00753030 is not ported: untested); al only
  def(0x006168f0, 1, 'u8', (R, t, fx) => {
    const m = R.m;
    const sp = u32(R.sp - 0xc);
    for (const off of [0x10, 0x18]) {
      const c = m.u32(u32(fx + off));
      if (c === 0 || m.u32(u32(c + 0x20)) === 0) continue;
      if (u32(at(R, sp, 0x00753030, m.u32(u32(c + 0x1c)))) === 0) continue;
      const o = u32(at(R, sp, 0x00753030, m.u32(u32(c + 0x1c))));
      if ((vat(R, sp, vbase(m, o), 0x140) & 0xff) !== 0) return 1;
    }
    return 0;
  });
  // 007d9b10 (the slot destructor of a fixture pointer array; slot): the
  // item's destructor 00461420 (not ported: untested) and free; slot = 0
  def(0x007d9b10, 1, null, (R, t, s) => {
    const m = R.m;
    B.saveReg(R, u32(R.sp - 4), 'esi'); B.saveReg(R, u32(R.sp - 8), 'edi');
    const p = m.u32(s);
    if (p === 0) return;
    at(R, u32(R.sp - 0xc), 0x00461420, p);
    at(R, u32(R.sp - 0x10), 0x009740b0, null, p);
    m.w32(s, 0);
  });
  // 00618950 (thiscall): re-orders the fixtures of the list at +8 into a
  // pointer array at E-0x1c (vftable 00bf4888, +4 buffer, i16 count, i16
  // capacity; vf +0x1c 00404050): first those whose +4 is in this's list
  // +0x60 (00616b80) and that 00616bd0 and 006168f0 reject (not reached:
  // 00482f40 not ported), then those not matched in +0x60 by their +0x10 /
  // +0x18 and that 006168f0 rejects, then the rest; each one taken is
  // cleared from the list (vf +0xc with 0, i, 0). Then the list is
  // cleared (vf +0x18 with 1, 1) and refilled (vf +4) from the array,
  // which is freed. No list: 006186a0 (not ported).
  def(0x00618950, 0, null, (R, t) => {
    const m = R.m;
    const E = R.sp;
    const V = u32(E - 0x1c), VP = u32(E - 0x18), VN = u32(E - 0x14), VC = u32(E - 0x10);
    const S = u32(E - 0x38), S3 = u32(E - 0x40);
    m.w32(VP, 0); m.w16(VN, 0); m.w32(V, 0x00bf4888); m.w16(VC, 0);
    if (m.u32(u32(t + 8)) === 0) { at(R, u32(E - 0x2c), 0x006186a0, V); return; }
    const n0 = m.i16(u32(m.u32(u32(t + 8)) + 8));
    if (n0 === 0) at(R, u32(E - 0x34), m.u32(0x00bf48a0), V, 1, 1);
    else if (n0 > 0) {
      m.w16(VC, n0 & 0xffff);
      m.w32(VP, at(R, u32(E - 0x34), REALLOC, HEAP, 0, u32(n0 * 4)));
    }
    const L = () => m.u32(u32(t + 8));
    const push = e => {
      if (m.i16(VN) === m.i16(VC)) {
        const c = i16(m.u16(VC) + 1);
        m.w16(VC, c & 0xffff);
        m.w32(VP, at(R, u32(E - 0x3c), REALLOC, HEAP, m.u32(VP), u32(c * 4)));
      }
      m.w32(u32(m.u32(VP) + 4 * m.i16(VN)), e);
      m.w16(VN, (m.u16(VN) + 1) & 0xffff);
    };
    for (let i = 0; i < m.i16(u32(L() + 8)); i++) {
      const e = u32(vat(R, S, L(), 0x24, i));
      if ((at(R, S, 0x00616b80, t, m.u32(u32(e + 4))) & 0xff) === 0) continue;
      if (u32(at(R, S, 0x00616bd0, t, e)) !== 0) continue;
      if ((at(R, S, 0x006168f0, t, e) & 0xff) !== 0) continue;
      at(R, S, 0x00482f40, V, e);
      vat(R, S3, L(), 0xc, 0, i, 0);
    }
    const I = u32(E - 0x20);
    m.w32(I, 0);
    for (let i = 0; i < m.i16(u32(L() + 8)); i = m.i32(I)) {
      const e = u32(vat(R, S, L(), 0x24, i));
      if (e !== 0) {
        let hit = false;
        for (let j = 0; j < m.i16(u32(t + 0x68)); j++) {
          const f = m.u32(u32(vat(R, S, u32(t + 0x60), 0x24, j)));
          if (m.u32(u32(f + 0x10)) === m.u32(u32(e + 0x10)) && m.u32(u32(f + 0x18)) === m.u32(u32(e + 0x18))) { hit = true; break; }
        }
        if (!hit && (at(R, S, 0x006168f0, t, e) & 0xff) === 0) {
          push(e);
          vat(R, S3, L(), 0xc, 0, i, 0);
        }
      }
      m.w32(I, u32(i + 1));
    }
    for (let i = 0; i < m.i16(u32(L() + 8)); i++) {
      const e = u32(vat(R, S, L(), 0x24, i));
      m.w32(I, e);
      if (e !== 0) {
        if (m.i16(VN) === m.i16(VC)) {
          const c = i16(m.u16(VC) + 1);
          m.w16(VC, c & 0xffff);
          const size = u32(c * 4);
          let q = u32(at(R, u32(E - 0x3c), 0x00a3ff4c, null, m.u32(VP), size));
          while (q === 0 && size !== 0) {
            at(R, u32(E - 0x34), 0x00973fe0, HEAP);
            q = u32(at(R, u32(E - 0x3c), 0x00a3ff4c, null, m.u32(VP), size));
          }
          m.w32(VP, q);
        }
        m.w32(u32(m.u32(VP) + 4 * m.i16(VN)), e);
        m.w16(VN, (m.u16(VN) + 1) & 0xffff);
      }
      vat(R, S3, L(), 0xc, 0, i, 0);
    }
    const l = L();
    vat(R, u32(E - 0x3c), l, 0x18, 1, 1);
    for (let i = 0; i < m.i16(VN); i++) {
      const e = m.u32(u32(vat(R, S, V, 0x1c, i)));
      vat(R, S, l, 4, e);
    }
    const p = m.u32(VP);
    m.w32(V, 0x00bf4888);
    if (p !== 0) { at(R, u32(E - 0x30), FREE, null, p); m.w32(VP, 0); }
    m.w16(VN, 0); m.w16(VC, 0); m.w32(V, 0x00bf479c);
  });

  // ---------------------------------------------------------------------
  // 0043b950 and its callees
  // ---------------------------------------------------------------------

  // 00607110 / 00607160 (thiscall): of the list +8 (i16 count +0x10), the
  // entries whose i16 +0xa0 is not -2 and byte +0xa2 is 0 (00607160: and
  // byte +0xa3 set); ax = that count
  function countIf(extra) {
    return (R, t) => {
      const m = R.m;
      const E = R.sp;
      let n = 0;
      for (let i = 0; i < m.i16(u32(t + 0x10)); i++) {
        const e = u32(vat(R, u32(E - 0x18), u32(t + 8), 0x24, i));
        if (extra && m.u8(u32(e + 0xa3)) === 0) continue;
        if (m.i16(u32(e + 0xa0)) !== -2 && m.u8(u32(e + 0xa2)) === 0) n++;
      }
      return n & 0xffff;
    };
  }
  def(0x00607110, 0, 'u16', countIf(false));
  def(0x00607160, 0, 'u16', countIf(true));
  // the loops over the entries (this +0xcc, count +0xd4) of 00437560,
  // 00437510, 00439ef0, 004373a0 and 0043ad80 call functions not ported
  // (0098ba60, 004361c0, 00438eb0, 00435fc0, 0043aa00): with entries they
  // throw (untested; the saves have none here)
  const noEntries = (R, t, who) => {
    if (R.m.i32(u32(t + 0xd4)) - 1 > -1) throw new Rt.Unported(who + ': the loop over the entries');
  };
  // 00437560 (thiscall; 4 args): with no entries, only the local STRING
  // at E-0x30 made (00981f20) and destroyed (0097f180)
  def(0x00437560, 4, null, (R, t, a1, a2, a3, a4) => {
    const m = R.m;
    const E = R.sp;
    const S = u32(E - 0x30);
    at(R, u32(E - 0x44), 0x00981f20, S);
    if (!(u32(a4) !== 0 && m.i16(u32(a4 + 0xa0)) === -2)) noEntries(R, t, '00437560');
    at(R, u32(E - 0x44), 0x0097f180, S);
  });
  def(0x00437510, 1, null, (R, t) => noEntries(R, t, '00437510'));
  def(0x00439ef0, 1, null, (R, t) => noEntries(R, t, '00439ef0'));
  // 004373a0 (thiscall): the counts of the static list (00d4a424, made
  // once from 009824d0 with the byte 00d0d30d) by 00607110 / 00607160 into
  // +0x104 / +0x106; when the month code at 00d54fa0 gives a whole number
  // of 600 (((c - 1) / 4 + 6) * 100 + ((c - 1) % 4) * 15), +0xdc = 0
  def(0x004373a0, 0, null, (R, t) => {
    const m = R.m;
    const E = R.sp;
    const c = i8(m.u8(0x00d54fa0));
    let v = 0;
    if (c !== 0) { const x = c - 1; v = (((x / 4) | 0) + 6) * 100 + (x % 4) * 15; }
    const whole = i16(v) % 0x258 === 0;
    if ((m.u8(0x00d4a428) & 1) === 0) {
      m.w32(0x00d4a428, m.u32(0x00d4a428) | 1);
      m.w32(0x00d4a424, at(R, u32(E - 0x20), 0x009824d0, null, m.u8(0x00d0d30d)));
    }
    m.w16(u32(t + 0x104), at(R, u32(E - 0x1c), 0x00607110, m.u32(0x00d4a424)) & 0xffff);
    m.w16(u32(t + 0x106), at(R, u32(E - 0x1c), 0x00607160, m.u32(0x00d4a424)) & 0xffff);
    noEntries(R, t, '004373a0');
    if (whole) m.w32(u32(t + 0xdc), 0);
  });
  // 0043ad80 (thiscall; a, b): unless +0x10a is set: (the entries' loop),
  // +0xe0 cleared when +0xd8 is below the entry count, or when there are
  // none and a is set; then 00437560 (-0x3e5, 6, 0, 0), 00437510 (1),
  // 00439ef0 (1), 004373a0, and +0x109 = 0
  def(0x0043ad80, 2, null, (R, t, a) => {
    const m = R.m;
    const E = R.sp;
    if (m.u8(u32(t + 0x10a)) !== 0) return;
    noEntries(R, t, '0043ad80');
    const n = m.i32(u32(t + 0xd4));
    if (m.i32(u32(t + 0xd8)) < n && m.u8(u32(t + 0xe0)) !== 0) m.w8(u32(t + 0xe0), 0);
    if (n === 0 && (a & 0xff) !== 0 && m.u8(u32(t + 0xe0)) !== 0) m.w8(u32(t + 0xe0), 0);
    at(R, u32(E - 0x28), 0x00437560, t, 0xfffffc1b, 6, 0, 0);
    at(R, u32(E - 0x1c), 0x00437510, t, 1);
    at(R, u32(E - 0x1c), 0x00439ef0, t, 1);
    at(R, u32(E - 0x18), 0x004373a0, t);
    m.w8(u32(t + 0x109), 0);
  });
  // 0043b950 (thiscall): the static list 00d4a480 (made once from 009824d0
  // with the byte 00d0d311); when its i16 +0x54 is positive, 0043ad80
  // (0, 1); then +0xfc = 1
  def(0x0043b950, 0, null, (R, t) => {
    const m = R.m;
    const E = R.sp;
    if ((m.u8(0x00d4a484) & 1) === 0) {
      m.w32(0x00d4a484, m.u32(0x00d4a484) | 1);
      m.w32(0x00d4a480, at(R, u32(E - 0x1c), 0x009824d0, null, m.u8(0x00d0d311)));
    }
    if (m.i16(u32(m.u32(0x00d4a480) + 0x54)) > 0) at(R, u32(E - 0x20), 0x0043ad80, t, 0, 1);
    m.w8(u32(t + 0xfc), 1);
  });

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameMatchdayB7 = api;
})(this);
