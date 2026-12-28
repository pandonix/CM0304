// W1-I1: the localised-names database (lang_db.dat) steps of the database
// load 00749ae0 (cm0304.exe 4.1.5):
//   0074a240 -> 0072fce0: open lang_db (or language_database), read the
//     (language id, value) pairs and store each value at the LANGUAGE
//     record's +0x20;
//   0074a2b9 -> 0072e070: switch the database to a language: read that
//     language's lists (12 kinds of names) from the file and copy the names
//     into the records (0079f2f0), then drop the lists.
//
// A port is fn(R, ecx, ...stack arguments), as in game-rt.js. Locals whose
// address the original passes on sit where the original keeps them (entry
// esp minus the same offset) and callees are entered with R.sp at the
// original's esp (`at`), so stack addresses agree with the original's.
// Comments are in our own words; addresses only.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const u32 = v => v >>> 0;
  const s8 = v => (v << 24) >> 24;

  // a call with the callee's entry esp (its return-address slot) at sp; the
  // stack arguments are stored where the original pushed them
  function push(R, sp, args) {
    for (let i = 0; i < args.length; i++) if (args[i] !== undefined && args[i] !== null) R.m.w32(u32(sp + 4 + 4 * i), args[i]);
  }
  function at(R, sp, addr, ecx, ...args) {
    const s = R.sp;
    push(R, sp, args);
    R.sp = u32(sp);
    try { return R.call(addr, ecx, ...args); } finally { R.sp = s; }
  }
  function vat(R, sp, obj, slot, ...args) {
    const s = R.sp;
    push(R, sp, args);
    R.sp = u32(sp);
    try { return R.vcall(obj, slot, ...args); } finally { R.sp = s; }
  }

  const VT_FILE_TYPE0 = 0x00ab534c, VT_FILE_TYPE = 0x00ab60ac, VT_FILE_STREAM = 0x00ab5384;
  const TYPE_DAT = 0x00adda74;

  // open a file of the folder into the stream at FS: the FILE_TYPE is passed
  // by value (0x10 bytes built in the outgoing argument area, 00401090
  // fills it), mode 3. sp0 is the caller's esp before the pushes.
  function openIn(R, sp0, fs, folder, name) {
    const m = R.m;
    const ft = u32(sp0 - 0x1c);
    m.w32(u32(sp0 - 4), 0); m.w32(u32(sp0 - 8), 0); m.w32(u32(sp0 - 0xc), 3);
    m.w32(ft, VT_FILE_TYPE0);
    m.w32(ft, VT_FILE_TYPE);
    at(R, u32(sp0 - 0x24), 0x00401090, ft, TYPE_DAT);
    const sp = u32(sp0 - 0x28);
    m.w32(u32(sp + 4), folder); m.w32(u32(sp + 8), name);
    return R.call.bind(R, 0x009750a0, fs, folder, name, ft, 3, 0, 0);
  }
  function callAt(R, sp, f) { const s = R.sp; R.sp = u32(sp); try { return f(); } finally { R.sp = s; } }

  // -- 004043e0: a LANGUAGE record by id ---------------------------------------
  // The database's language container (this: its +0 holds the sorted
  // pointer array, +4 base, +8 count). A key record is built in the frame
  // (00401370) next to a PLAYER-shaped object (00401680, top); dynamic_cast
  // of the key picks the key form and comparator (the key never casts, so
  // it is the record itself with the id at +4, comparator 0071d170); bsearch
  // over the array; the frame objects are torn down. 0 when absent.
  function languageById(R, ecx, id) {
    const m = R.m, E = R.sp, S = u32(E - 0x74);      // S: esp after the prologue
    const K = u32(S + 0xc), O = u32(S + 0x38), VB = u32(S + 0x3c);
    at(R, u32(S - 4), 0x00401370, K);
    m.w32(u32(E - 4), 0);
    at(R, u32(S - 8), 0x00401680, O, 1);
    m.w8(u32(E - 4), 1);
    let cmp;
    if (at(R, u32(S - 0x18), 0x00a40114, null, K, 0, 0x00d0b604, 0x00d0b6d4, 0)) {
      const vb = m.u32(u32(m.u32(VB) + 4));
      const r = at(R, u32(S - 0x18), 0x00a40114, null, u32(VB + vb), 0, 0x00d0b604, 0x00d0b6bc, 0);
      m.w32(u32(S + 8), r);
      m.w32(u32(r + 4), id);
      cmp = 0x0071d120;
    } else {
      m.w32(u32(S + 8), K);
      m.w32(u32(S + 0x10), id);
      cmp = 0x0071d170;
    }
    let found = 0, state = 3;
    const arr = m.u32(ecx);
    const base = m.u32(u32(arr + 4));
    if (base) {
      const hit = at(R, u32(S - 0x18), 0x00a400a6, null, u32(S + 8), base, m.u32(u32(arr + 8)), 4, cmp);
      if (hit) { found = m.u32(hit); state = 2; }
    }
    m.w32(O, 0x00ab586c);
    m.w32(u32(VB + m.u32(u32(m.u32(VB) + 4))), 0x00ab5674);
    m.w32(u32(S + 0x48 + m.u32(u32(m.u32(VB) + 4))), 0x00ab5660);
    const v = m.u32(u32(m.u32(VB) + 4));
    m.w32(u32(O + v), u32(v - 8));
    m.w32(u32(S + 0x60), 0x00ab544c);
    m.w32(u32(S + 0x54), 0x00ab53dc);
    m.w32(u32(E - 4), state);
    at(R, u32(S - 4), 0x0097acb0, u32(S + 0x1c));
    return found;
  }

  // -- 0072fce0: the languages' file indices -------------------------------------
  // this: the database (its +0x28: the language container). Opens "lang_db"
  // in the folder, else "language_database"; no file: 0. A u8 count, then
  // count pairs of u32 (language id, value); the value goes to the found
  // LANGUAGE's +0x20. A failed read of an id closes the stream and gives 0;
  // a failed read of a value only tears the stream down (00401170) and
  // gives 0. 1 when all pairs are read.
  function langIndex(R, ecx, folder) {
    const m = R.m, E = R.sp, S = u32(E - 0x4a0);
    const FS = u32(S + 0x58), NAME = u32(S + 0x1c), CNT = u32(S + 0xf), K = u32(S + 0xe);
    const ID = u32(S + 0x18), VAL = u32(S + 0x10);
    at(R, u32(S - 4), 0x00401110, FS);
    m.w32(u32(E - 4), 0);
    at(R, u32(S - 8), 0x00981770, NAME, 0x00c0cc38);
    const tryOpen = st => {
      const call = openIn(R, S, FS, folder, NAME);
      m.w32(u32(S + 0x14), u32(S - 0x1c));
      m.w8(u32(E - 4), st);
      const ok = callAt(R, u32(S - 0x28), call) & 0xff;
      m.w8(u32(E - 4), 0);
      return ok;
    };
    const fail = () => {
      m.w32(u32(E - 4), 0xffffffff);
      at(R, u32(S - 4), 0x00401170, FS);
      return 0;
    };
    if (!tryOpen(1)) {
      at(R, u32(S - 8), 0x00981770, NAME, 0x00c0cc50);
      const ok = tryOpen(2);
      m.w32(NAME, VT_FILE_TYPE0);
      if (!ok) return fail();
    }
    if (!(at(R, u32(S - 8), 0x009741a0, FS, CNT) & 0xff)) return fail();
    m.w8(K, 0);
    if (s8(m.u8(CNT)) > 0) {
      do {
        if (!(at(R, u32(S - 8), 0x00974210, FS, ID) & 0xff)) {
          m.w32(FS, VT_FILE_STREAM);
          m.w32(u32(E - 4), 3);
          at(R, u32(S - 4), 0x00975390, FS);
          return 0;
        }
        if (!(at(R, u32(S - 8), 0x00974210, FS, VAL) & 0xff)) return fail();
        const rec = at(R, u32(S - 8), 0x004043e0, m.u32(u32(ecx + 0x28)), m.u32(ID));
        if (rec) m.w32(u32(rec + 0x20), m.u32(VAL));
        m.w8(K, m.u8(K) + 1);
      } while (s8(m.u8(K)) < s8(m.u8(CNT)));
    }
    m.w32(FS, VT_FILE_STREAM);
    m.w32(u32(E - 4), 4);
    at(R, u32(S - 4), 0x00975390, FS);
    return 1;
  }


  // -- the record lookups by id (the 004043e0 pattern) ---------------------------
  // Each builds a key record of its class in the frame and a PLAYER-shaped
  // object (00401680, top) beside it, picks the key form by dynamic_cast,
  // bsearches the container's sorted pointer array (this: +0 the array,
  // +4 base, +8 count) and tears both frame objects down (the PLAYER by
  // restoring its vftables in place, the key by its destructor). The record,
  // or 0. f: frame size (E - S), k / o: key and PLAYER offsets from S,
  // slot: the key-pointer local, ctor / dtor: the key's (null: inline,
  // given as keyNew / keyDel), target: the class's type descriptor.
  function findById(R, ecx, id, d) {
    const m = R.m, E = R.sp, S = u32(E - d.f);
    const K = u32(S + d.k), O = u32(S + d.o), VB = u32(O + 4), SLOT = u32(S + d.slot);
    // esi and edi as each saves them (copied later with a match's fields)
    const g = R.regs || {};
    if (g.esi !== undefined && g.esi !== null) m.w32(u32(S + 4), g.esi);
    if (g.edi !== undefined && g.edi !== null) m.w32(S, g.edi);
    if (d.ctor) at(R, u32(S - 4), d.ctor, K); else d.keyNew(R, K);
    m.w32(u32(E - 4), 0);
    at(R, u32(S - 8), 0x00401680, O, 1);
    m.w8(u32(E - 4), 1);
    let cmp;
    if (at(R, u32(S - 0x18), 0x00a40114, null, K, 0, 0x00d0b604, 0x00d0b6d4, 0)) {
      const vb = m.u32(u32(m.u32(VB) + 4));
      const r = at(R, u32(S - 0x18), 0x00a40114, null, u32(VB + vb), 0, 0x00d0b604, d.target, 0);
      m.w32(SLOT, r);
      m.w32(u32(r + 4), id);
      cmp = 0x0071d120;
    } else {
      m.w32(SLOT, K);
      m.w32(u32(K + 4), id);
      cmp = 0x0071d170;
    }
    let found = 0, hit = 0;
    const arr = m.u32(ecx);
    const base = m.u32(u32(arr + 4));
    if (base) hit = at(R, u32(S - 0x18), 0x00a400a6, null, SLOT, base, m.u32(u32(arr + 8)), 4, cmp);
    if (hit) found = m.u32(hit);
    m.w32(O, 0x00ab586c);
    m.w32(u32(VB + m.u32(u32(m.u32(VB) + 4))), 0x00ab5674);
    m.w32(u32(O + 0x10 + m.u32(u32(m.u32(VB) + 4))), 0x00ab5660);
    const v = m.u32(u32(m.u32(VB) + 4));
    m.w32(u32(O + v), u32(v - 8));
    m.w32(u32(O + 0x28), 0x00ab544c);
    m.w32(u32(O + 0x1c), 0x00ab53dc);
    if (d.dtor) { m.w32(u32(E - 4), 0xffffffff); at(R, u32(S - 4), d.dtor, K); } else d.keyDel(R, K, E, S, hit);
    return found;
  }
  const strDel = (R, sp, p) => at(R, sp, 0x0097acb0, u32(p));
  const FIND = {
    // CLUB (key 0075b320 / 0075b4d0)
    0x0040f330: { f: 0x180, k: 0x3c, o: 0xc, slot: 8, ctor: 0x0075b320, dtor: 0x0075b4d0, target: 0x00d0bfcc },
    // NATION (0075e720 / 0075e890)
    0x00418180: { f: 0x234, k: 0x3c, o: 0xc, slot: 8, ctor: 0x0075e720, dtor: 0x0075e890, target: 0x00d0c108 },
    // INJURY (0042e2a0 / 0042e310)
    0x0042eaf0: { f: 0x80, k: 0x3c, o: 0xc, slot: 8, ctor: 0x0042e2a0, dtor: 0x0042e310, target: 0x00d0cc34 },
    // PLAYER_TYPE: the key built inline, torn down by 00431910
    0x00431980: { f: 0x6c, k: 0x10, o: 0x30, slot: 0xc, ctor: 0, dtor: 0x00431910, target: 0x00d0cd1c,
      keyNew: (R, K) => {
        const m = R.m;
        m.w32(K, 0x00adc750); m.w32(u32(K + 0x10), 0); m.w8(u32(K + 0x14), 0); m.w8(u32(K + 0x18), 0);
        m.w32(u32(K + 0xc), 0x00adc720);
      } },
    // CONTINENT (00775d90 / 00775e40)
    0x004570d0: { f: 0xbc, k: 0x3c, o: 0xc, slot: 8, ctor: 0x00775d90, dtor: 0x00775e40, target: 0x00d0ff9c },
    // STAGE_NAME (00461440 / 004614c0)
    0x00466d50: { f: 0x88, k: 0x3c, o: 0xc, slot: 8, ctor: 0x00461440, dtor: 0x004614c0, target: 0x00d10750 },
    // CITY (004b32c0 / 004b3330)
    0x004b7770: { f: 0x8c, k: 0x3c, o: 0xc, slot: 8, ctor: 0x004b32c0, dtor: 0x004b3330, target: 0x00d12b14 },
    // STADIUM (00793310; its destructor inline: the name string at +0x10)
    0x00547fb0: { f: 0x94, k: 0x3c, o: 0xc, slot: 8, ctor: 0x00793310, dtor: 0, target: 0x00d16bdc,
      keyDel: (R, K, E, S, hit) => { R.m.w32(u32(E - 4), hit ? 2 : 3); strDel(R, u32(S - 4), u32(K + 0x10)); } },
    // MEDIA_SOURCE (00552220 / 005522b0)
    0x005526c0: { f: 0x88, k: 0x3c, o: 0xc, slot: 8, ctor: 0x00552220, dtor: 0x005522b0, target: 0x00d16c38 },
    // AWARD (0074c1e0 / 0072bb70)
    0x0072eeb0: { f: 0xa8, k: 0x3c, o: 0xc, slot: 8, ctor: 0x0074c1e0, dtor: 0x0072bb70, target: 0x00d20198 },
  };

  // -- destructors of the key records and their arrays ---------------------------
  const free = (R, sp, p) => at(R, sp, 0x00a3ff52, null, u32(p));
  // the "delete" arrays: vt, then each element dropped through the
  // array's vf28 (given the element's slot) and cleared, the block freed.
  // w: the count's width (1, 2 or 4 bytes, signed) at +8.
  // Their frames: an exception record, the array, the registers saved at
  // once (`first`), esi; for the drops edi (the index) and one more (`off`,
  // the slot's offset). [first, off, handler, and the return addresses of
  // the drop, of the free, and of the next level or the last free]
  const LEVELS = {
    0x00431850: ['ebx', 'ebp', 0x00a42918, 0x004318a4, 0x004318c2, 0x004318dd],
    0x00431790: ['ebx', 'ebp', 0x00a428f8, 0x004317e4, 0x00431802, 0x0043181d],
    0x00431550: ['ebx', 'ebp', 0x00a428d8, 0x004315a4, 0x004315c2, 0x004315de],
    0x0075b280: ['ebx', 'ebp', 0x00a76568, 0x0075b2d4, 0x0075b2f3, 0x0075b30e],
    0x0075b180: ['ebx', 'ebp', 0x00a76548, 0x0075b1d4, 0x0075b1f3, 0x0075b20e],
    0x0075ab00: ['ebx', 'ebp', 0x00a764e8, 0x0075ab54, 0x0075ab73, 0x0075ab90],
    0x0075af70: [null, 'ebp', 0x00a76528, 0x0075afc4, 0x0075afe7, 0x0075b004],
    0x0075a990: ['ebx', 'ebp', 0x00a764c8, 0x0075a9e4, 0x0075aa03, 0x0075aa20],
    0x0075aec0: [null, 'ebx', 0x00a76508, 0x0075af14, 0x0075af37, 0x0075af56],
    0x0075a840: ['ebp', 'ebx', 0x00a764a8, 0x0075a894, 0x0075a8b3, 0x0075a8d1],
    0x0075e650: [null, 'ebp', 0x00a76768, 0x0075e6a4, 0x0075e6c7, 0x0075e6e4],
    0x0075e440: ['ebx', 'ebp', 0x00a76748, 0x0075e494, 0x0075e4b3, 0x0075e4d0],
  };
  const TEB = 0x0efe0000;
  function levelFrame(R, o, addr) {
    const m = R.m, E = R.sp, old = R.regs || {}, [first, off, handler, dropRet, freeRet, nextRet] = LEVELS[addr];
    const w = (k, v) => { if (v !== undefined && v !== null) m.w32(u32(E - k), v); };
    const teb = m.segments && m.segments.some(g => g.base === TEB);
    w(4, 0xffffffff); w(8, handler);
    if (teb) { w(0xc, m.u32(TEB)); m.w32(TEB, u32(E - 0xc)); }
    w(0x10, o);
    let top = 0x14;
    const held = Object.assign({}, old, { esi: u32(o) });
    if (first) { w(top, old[first]); held[first] = 0; top += 4; }
    w(top, old.esi);
    w(4, 0);
    const call = (sp, ret, regs, f) => {
      const was = R.regs;
      w(sp, ret); R.sp = u32(E - sp); R.regs = regs;
      try { return f(); } finally { R.sp = E; R.regs = was; }
    };
    const F = {
      drops(count) {                   // the elements, then the block
        const arr = () => m.u32(u32(o + 4));
        if (arr() === 0) return;
        w(top + 4, old.edi);
        if (count() > 0) w(top + 8, old[off]);
        for (let i = 0; i < count(); i++) {
          const slot = u32(arr() + 4 * i);
          w(top + 0xc, slot);
          call(top + 0x10, dropRet, Object.assign({}, held, { edi: i, [off]: 4 * i }), () => R.vcall(o, 0x28, slot));
          m.w32(u32(arr() + 4 * i), 0);
        }
        F.free(freeRet);
      },
      free(ret) {
        const p = m.u32(u32(o + 4));
        if (p === 0) return;
        w(top + 4, p);
        call(top + 8, ret, held, () => R.call(0x00a3ff52, null, p));
        m.w32(u32(o + 4), 0);
      },
      next(addr2) { w(4, 0xffffffff); call(top + 4, nextRet, held, () => R.call(addr2, u32(o))); },
      last() { F.free(nextRet); },
      end() { if (teb) m.w32(TEB, m.u32(u32(E - 0xc))); },
    };
    return F;
  }
  const counter = (m, o, w) => () => (w === 1 ? s8(m.u8(u32(o + 8))) : w === 2 ? ((m.u16(u32(o + 8)) << 16) >> 16) : (m.u32(u32(o + 8)) | 0));
  const setW = (R, p, w, v) => (w === 1 ? R.m.w8(u32(p), v) : w === 2 ? R.m.w16(u32(p), v) : R.m.w32(u32(p), v));
  // a delete-array level: vt, drop all, count (and capacity) cleared, then
  // the next level's destructor
  function delLevel(R, addr, o, vt, w, cap, next) {
    const F = levelFrame(R, o, addr);
    R.m.w32(o, vt);
    F.drops(counter(R.m, o, w));
    setW(R, o + 8, w, 0);
    if (cap) setW(R, o + 0xc, w, 0);
    F.next(next);
    F.end();
  }
  // the last level: drop all, count cleared, the base vftable, the block
  // freed again if there is one, count cleared
  function delBase(R, addr, o, vt, w, vt0) {
    const F = levelFrame(R, o, addr);
    R.m.w32(o, vt);
    F.drops(counter(R.m, o, w));
    setW(R, o + 8, w, 0);
    R.m.w32(o, vt0);
    F.last();
    setW(R, o + 8, w, 0);
    F.end();
  }
  // a record's destructor: its members (strings; or [offset, destructor])
  // in order, then its base vftable vt0 when it has one. The frame: an
  // exception record (its state counts down; -1 for the last member of an
  // item without a base), the record, esi; every member's destructor is
  // entered at E-0x18. PARTS: [handler, the return addresses of the calls]
  const PARTS = {
    0x00431910: [0x00a42938, 0x00431943],
    0x004b3330: [0x00a4e6b3, 0x004b335d, 0x004b336a],
    0x0042e310: [0x00a42873, 0x0042e33d, 0x0042e34a],
    0x004614c0: [0x00a46eee, 0x004614ed, 0x004614fa, 0x00461507],
    0x005522b0: [0x00a59d63, 0x005522ff, 0x0055230c],
    0x0072bb70: [0x00a73723, 0x0072bba4, 0x0072bbb1],
    0x0079d960: [0x00a77c7b, 0x0079d98d, 0x0079d99d],
    0x007a0040: [0x00a7804c, 0x007a006d, 0x007a007a, 0x007a0087, 0x007a0094, 0x007a00a4],
    0x0079d9c0: [0x00a77ca6, 0x0079d9ed, 0x0079d9fa, 0x0079da0a],
    0x007a0f60: [0x00a78337, 0x007a0f8d, 0x007a0f9a, 0x007a0fa7, 0x007a0fb4, 0x007a0fc1, 0x007a0fd1],
    0x007a0ff0: [0x00a7804c, 0x007a101d, 0x007a102a, 0x007a1037, 0x007a1044, 0x007a1054],
    0x00775e40: [0x00a7713f, 0x00775e7a, 0x00775e87, 0x00775e94, 0x00775ea1, 0x00775eae, 0x00775ebb],
  };
  function partsDel(R, addr, o, offs, vt0, before) {
    const m = R.m, E = R.sp, old = R.regs, r = old || {}, [handler, ...rets] = PARTS[addr];
    const w = (k, v) => m.w32(u32(E - k), v), n = offs.length - (vt0 ? 1 : 2);
    const teb = m.segments && m.segments.some(g => g.base === TEB);
    w(4, n); w(8, handler);
    if (teb) { w(0xc, m.u32(TEB)); m.w32(TEB, u32(E - 0xc)); }
    w(0x10, o);
    if (r.esi !== undefined && r.esi !== null) w(0x14, r.esi);
    R.regs = Object.assign({}, r, { esi: u32(o) });
    R.sp = u32(E - 0x18);
    try {
      if (before) before(w);
      offs.forEach((x, i) => {
        const [k, f] = typeof x === 'number' ? [x, 0x0097acb0] : x;
        w(4, n - i); w(0x18, rets[i]);
        R.call(f, u32(o + k));
      });
    } finally { R.sp = E; R.regs = old; }
    if (vt0) m.w32(o, vt0);
    if (teb) m.w32(TEB, m.u32(u32(E - 0xc)));
  }
  const VT_DBREC = 0x00ab53dc;
  // 0075e240: an element of NATION's +0x14c arrays
  function natArrDel(R, o) {
    const m = R.m, E = R.sp;
    m.w32(o, 0x00c12c80);
    if (m.u32(u32(o + 4))) { free(R, u32(E - 0x14), m.u32(u32(o + 4))); m.w32(u32(o + 4), 0); }
    m.w8(u32(o + 8), 0); m.w8(u32(o + 0xc), 0);
    m.w32(o, 0x00ae2990);
    if (m.u32(u32(o + 4))) { free(R, u32(E - 0x14), m.u32(u32(o + 4))); m.w32(u32(o + 4), 0); }
    m.w8(u32(o + 8), 0);
  }
  // 00724ea0: a singly linked list at +4 (node: +0 payload, +4 next), each
  // payload and node deleted
  function chainDel(R, o) {
    const m = R.m, E = R.sp;
    while (m.u32(u32(o + 4))) {
      const n = m.u32(u32(o + 4));
      const next = m.u32(u32(n + 4));
      if (n) { at(R, u32(E - 0x14), 0x009740b0, null, m.u32(n)); at(R, u32(E - 0x18), 0x009740b0, null, n); }
      m.w32(u32(o + 4), next);
    }
  }
  // 00759b10: TEAM_CONTAINER's part of CLUB and NATION
  function teamContDel(R, o) {
    const m = R.m, E = R.sp, sp = u32(E - 0x20);
    m.w32(o, 0x00c127bc); m.w32(u32(o + 0xc), 0x00c127ac);
    m.w32(u32(E - 4), 6);
    at(R, u32(E - 0x20), 0x006aa6f0, o);
    m.w32(u32(o + 0x64), 0x00c124e4);
    if (m.u32(u32(o + 0x68))) { free(R, sp, m.u32(u32(o + 0x68))); m.w32(u32(o + 0x68), 0); }
    m.w8(u32(o + 0x6c), 0);
    m.w32(u32(o + 0x58), 0x00aca3cc);
    if (m.u32(u32(o + 0x5c))) { free(R, sp, m.u32(u32(o + 0x5c))); m.w32(u32(o + 0x5c), 0); }
    m.w8(u32(o + 0x60), 0);
    m.w32(u32(o + 0x40), 0x00c124b8);
    if (m.u32(u32(o + 0x44))) { free(R, sp, m.u32(u32(o + 0x44))); m.w32(u32(o + 0x44), 0); }
    m.w8(u32(o + 0x48), 0);
    for (const k of [0x34, 0x24, 0x14]) strDel(R, u32(E - 0x20), u32(o + k));
    m.w32(o, VT_DBREC);
  }
  // 006aa6f0: the objects at +0x50 and +0x4c (00579740) and +0x54
  // (006a9830) destroyed and deleted
  function teamContTail(R, o) {
    const m = R.m, E = R.sp;
    for (const [k, d] of [[0x50, 0x00579740], [0x4c, 0x00579740], [0x54, 0x006a9830]]) {
      const p = m.u32(u32(o + k));
      if (!p) continue;
      at(R, u32(E - 0xc), d, p);
      at(R, u32(E - 0x10), 0x009740b0, null, p);
      m.w32(u32(o + k), 0);
    }
  }
  // 0075b4d0: CLUB
  function clubDel(R, o) {
    const m = R.m, E = R.sp, sp = u32(E - 0x24);
    m.w32(o, 0x00c12ae4); m.w32(u32(o + 0xc), 0x00c12ad4);
    m.w32(u32(E - 4), 0xb);
    const a = m.u32(u32(o + 0xd0));
    if (a) vat(R, u32(E - 0x24), a, 0, 1);
    const b = m.u32(u32(o + 0xd4));
    if (b) { m.w32(u32(b + 8), 0x00ab53bc); at(R, sp, 0x009740b0, null, b); }
    at(R, u32(E - 0x20), 0x0075b280, u32(o + 0x124));
    at(R, u32(E - 0x20), 0x00724ea0, u32(o + 0x114));
    m.w32(u32(o + 0x100), 0x00c129e8);
    if (m.u32(u32(o + 0x104))) { free(R, sp, m.u32(u32(o + 0x104))); m.w32(u32(o + 0x104), 0); }
    m.w16(u32(o + 0x108), 0); m.w16(u32(o + 0x10c), 0);
    m.w32(u32(o + 0x100), 0x00acee28);
    if (m.u32(u32(o + 0x104))) { free(R, sp, m.u32(u32(o + 0x104))); m.w32(u32(o + 0x104), 0); }
    m.w16(u32(o + 0x108), 0);
    at(R, u32(E - 0x20), 0x009c58d0, u32(o + 0xf4));
    at(R, u32(E - 0x20), 0x0075af70, u32(o + 0xe8));
    at(R, u32(E - 0x20), 0x0075aec0, u32(o + 0xdc));
    m.w32(u32(o + 0xc4), 0x00adb57c);
    if (m.u32(u32(o + 0xc8))) { free(R, sp, m.u32(u32(o + 0xc8))); m.w32(u32(o + 0xc8), 0); }
    m.w8(u32(o + 0xcc), 0);
    m.w32(u32(o + 0xb8), 0x00adb57c);
    if (m.u32(u32(o + 0xbc))) { free(R, sp, m.u32(u32(o + 0xbc))); m.w32(u32(o + 0xbc), 0); }
    m.w8(u32(o + 0xc0), 0);
    for (const k of [0x8c, 0x7c, 0x70]) strDel(R, u32(E - 0x20), u32(o + k));
    m.w32(u32(E - 4), 0xffffffff);
    at(R, u32(E - 0x20), 0x00759b10, o);
  }
  // 0075e890: NATION
  function nationDel(R, o) {
    const m = R.m, E = R.sp, sp = u32(E - 0x24);
    m.w32(o, 0x00c12d74); m.w32(u32(o + 0xc), 0x00c12d64);
    m.w32(u32(E - 4), 9);
    at(R, u32(E - 0x30), 0x00a3ffce, null, u32(o + 0x14c), 0x14, 8, 0x0075e240);
    m.w32(u32(o + 0x138), 0x00c12d08);
    if (m.u32(u32(o + 0x13c))) { free(R, sp, m.u32(u32(o + 0x13c))); m.w32(u32(o + 0x13c), 0); }
    m.w16(u32(o + 0x140), 0); m.w16(u32(o + 0x144), 0);
    m.w32(u32(o + 0x138), 0x00acee28);
    if (m.u32(u32(o + 0x13c))) { free(R, sp, m.u32(u32(o + 0x13c))); m.w32(u32(o + 0x13c), 0); }
    m.w16(u32(o + 0x140), 0);
    m.w32(u32(o + 0xfc), 0x00c12b70);
    if (m.u32(u32(o + 0x100))) { free(R, sp, m.u32(u32(o + 0x100))); m.w32(u32(o + 0x100), 0); }
    m.w8(u32(o + 0x104), 0);
    at(R, u32(E - 0x20), 0x0075aec0, u32(o + 0xf0));
    at(R, u32(E - 0x20), 0x0075e650, u32(o + 0xe4));
    m.w32(u32(o + 0xd4), 0x00c12cac);
    if (m.u32(u32(o + 0xd8))) { free(R, sp, m.u32(u32(o + 0xd8))); m.w32(u32(o + 0xd8), 0); }
    m.w8(u32(o + 0xdc), 0); m.w8(u32(o + 0xe0), 0);
    m.w32(u32(o + 0xd4), 0x00ab5fa4);
    if (m.u32(u32(o + 0xd8))) { free(R, sp, m.u32(u32(o + 0xd8))); m.w32(u32(o + 0xd8), 0); }
    m.w8(u32(o + 0xdc), 0);
    at(R, u32(E - 0x20), 0x00431850, u32(o + 0xac));
    m.w32(u32(o + 0x94), 0x00c12b44);
    if (m.u32(u32(o + 0x98))) { free(R, sp, m.u32(u32(o + 0x98))); m.w32(u32(o + 0x98), 0); }
    m.w8(u32(o + 0x9c), 0);
    for (const k of [0x7c, 0x70]) strDel(R, u32(E - 0x20), u32(o + k));
    m.w32(u32(E - 4), 0xffffffff);
    at(R, u32(E - 0x20), 0x00759b10, o);
  }
  // 005522b0: MEDIA_SOURCE (an array at +0x34, two strings)
  function mediaDel(R, o) {
    const m = R.m;
    m.w32(u32(o + 0x34), 0x00ae2990);
    partsDel(R, 0x005522b0, o, [0x20, 0x10], VT_DBREC, w => {
      const p = m.u32(u32(o + 0x38));
      if (p) { w(0x18, p); w(0x1c, 0x005522e9); R.call(0x00a3ff52, null, p); m.w32(u32(o + 0x38), 0); }
      m.w8(u32(o + 0x3c), 0);
    });
  }
  // 00775e40: CONTINENT
  function continentDel(R, o) {
    const m = R.m;
    m.w32(o, 0x00c173bc); m.w32(u32(o + 0xc), 0x00c173ac);
    partsDel(R, 0x00775e40, o, [[0x60, 0x00431850], 0x48, 0x38, 0x2c, 0x20, 0x10], VT_DBREC);
  }
  // 00431910: PLAYER_TYPE
  function playerTypeDel(R, o) {
    R.m.w32(o, 0x00adc750);
    partsDel(R, 0x00431910, o, [[0xc, 0x00431850]], VT_DBREC);
  }

  // -- the language lists ------------------------------------------------------------
  // A list (0x10: vt, +4 base, +8 count, +0xc capacity) holds item pointers;
  // vf8 is 0073d170 (insert at an index; the readers insert at 0, so the
  // list ends up in reverse file order), vf24 0079e100 (item i), vf28 the
  // item's delete.
  // 0073d170: insert p at index k (capacity grows by 100)
  function listInsert(R, o, p, k) {
    const m = R.m, E = R.sp;
    if ((m.u32(u32(o + 8)) | 0) === (m.u32(u32(o + 0xc)) | 0)) {
      const c = u32(m.u32(u32(o + 0xc)) + 0x64);
      m.w32(u32(o + 0xc), c);
      m.w32(u32(o + 4), at(R, u32(E - 0x10), 0x00401050, 0x00eecc70, m.u32(u32(o + 4)), u32(c << 2)));
    }
    let n = m.u32(u32(o + 8)) | 0;
    k |= 0;
    if (n > k) {
      const b = m.u32(u32(o + 4));
      // the original moves the dwords one by one from the top; the same
      // bytes result from one memmove
      m.copy(u32(b + 4 * (k + 1)), u32(b + 4 * k), 4 * (n - k));
    }
    m.w32(u32(o + 8), u32(m.u32(u32(o + 8)) + 1));
    m.w32(u32(m.u32(u32(o + 4)) + 4 * k), p);
  }

  // A list reader: a u32 count (its result ignored), then count items:
  // new(size), the item constructor, the item's read; a failed read ends
  // with 0 (the item is left as it is); else the item is inserted at 0.
  // f: frame (E - S); cnt: the counter's offset from S.
  function readList(R, list, s, d) {
    const m = R.m, E = R.sp, S = u32(E - d.f), CNT = u32(S + d.cnt);
    let ok = 1;
    m.w32(CNT, 0);
    at(R, u32(S - 8), 0x00974210, s, CNT);
    for (;;) {
      const c = m.u32(CNT);
      m.w32(CNT, u32(c - 1));
      if (c === 0) return ok;
      const p = u32(at(R, u32(S - 8), 0x009740c0, null, d.size));
      const item = p ? d.make(R, p, S) : 0;
      ok &= at(R, u32(S - 8), d.read, item, s) & 0xff;
      if (!ok) return 0;
      vat(R, u32(S - 0xc), list, 8, item, 0);
    }
  }
  const strNew = (R, S, p) => at(R, u32(S - 4), 0x0097ac30, u32(p));
  const twoStr = (R, p, S) => { strNew(R, S, p + 4); strNew(R, S, p + 0x14); R.m.w32(p, 0); return p; };
  const threeStr = (R, p, S) => { strNew(R, S, p + 4); strNew(R, S, p + 0x14); strNew(R, S, p + 0x24); R.m.w32(p, 0); return p; };
  const LISTS = {
    0x0079dae0: { f: 0x20, cnt: 0xc, size: 0x24, make: twoStr, read: 0x00781980 },          // CITY
    0x0079da20: { f: 0x20, cnt: 0xc, size: 0x24, make: twoStr, read: 0x00793840 },          // AWARD, INJURY, MEDIA_SOURCE
    0x0079ddc0: { f: 0x20, cnt: 0xc, size: 0x34, make: threeStr, read: 0x00776160 },        // STAGE_NAME
    0x0079dc40: { f: 0x20, cnt: 0xc, size: 0x30, make: threeStr, read: 0x0072ae90 },        // COMP
    0x0079dba0: { f: 0x20, cnt: 0x10, size: 0x50, read: 0x007552d0,                          // CLUB
      make: (R, p, S) => at(R, u32(S - 8), 0x0079d8e0, p, 0) },
    0x007a1070: { f: 0x20, cnt: 0x10, size: 0x5c, read: 0x00775980,                         // CONTINENT
      make: (R, p, S) => at(R, u32(S - 8), 0x007a09b0, p, 0) },
    0x0079dd10: { f: 0x20, cnt: 0x10, size: 0x14, read: 0x007935b0,                         // STADIUM
      make: (R, p, S) => { strNew(R, S, p + 4); R.m.w32(p, 0); return p; } },
    0x007a1110: { f: 0x20, cnt: 0x10, size: 0x4c, read: 0x0075c050,                         // NATION
      make: (R, p, S) => at(R, u32(S - 8), 0x007a0a40, p, 0) },
    0x007a0670: { f: 0x24, cnt: 0x14, size: 0x24, read: 0x0078beb0,                         // REGION
      make: (R, p, S) => {
        const m = R.m;
        strNew(R, S, p + 8);
        m.w32(u32(p + 0x18), 0); m.w8(u32(p + 0x1c), 0); m.w8(u32(p + 0x20), 0);
        m.w32(u32(p + 0x14), 0x00af4ae0); m.w32(p, 0);
        return p;
      } },
    0x007a11e0: { f: 0x18, cnt: 0x14, size: 0x18, read: 0x00772cc0,                         // PLAYER_TYPE
      make: (R, p) => {
        const m = R.m;
        m.w32(u32(p + 0xc), 0); m.w8(u32(p + 0x10), 0); m.w8(u32(p + 0x14), 0);
        m.w32(u32(p + 8), 0x00adc720); m.w32(p, 0);
        return p;
      } },
  };

  // the item constructors (this, vt: stored at +0)
  function strsNew(R, p, offs, E) { for (const k of offs) at(R, u32(E - 0x18), 0x0097ac30, u32(p + k)); }
  function itemClubNew(R, p, vt) { strsNew(R, p, [4, 0x14, 0x24, 0x30, 0x40], R.sp); R.m.w32(p, vt); return p; }
  function itemContNew(R, p, vt) {
    const m = R.m;
    strsNew(R, p, [4, 0x14, 0x20, 0x2c, 0x3c], R.sp);
    m.w32(u32(p + 0x50), 0); m.w8(u32(p + 0x54), 0); m.w8(u32(p + 0x58), 0); m.w32(u32(p + 0x4c), 0x00adc720);
    m.w32(p, vt);
    return p;
  }
  function itemNatNew(R, p, vt) {
    const m = R.m;
    strsNew(R, p, [4, 0x14, 0x24, 0x30], R.sp);
    m.w32(u32(p + 0x40), 0); m.w8(u32(p + 0x44), 0); m.w8(u32(p + 0x48), 0); m.w32(u32(p + 0x3c), 0x00adc720);
    m.w32(p, vt);
    return p;
  }

  // the item reads (this: the item; the stream). Plain ones ignore every
  // result: a u32 id, then strings (vf8) and bytes in order; '?' marks the
  // ones read only from database version 0x3c on (the stream's vf10).
  function plainRead(R, o, s, steps) {
    const E = R.sp;
    at(R, u32(E - 0x10), 0x00974210, s, o);
    for (const [k, t] of steps) {
      if (t === '?') {
        if ((vat(R, u32(E - 0xc), s, 0x10) & 0xffff) < 0x3c) break;
        continue;
      }
      if (t === 's') vat(R, u32(E - 0x10), u32(o + k), 8, s);
      else at(R, u32(E - 0x10), 0x009741a0, s, u32(o + k));
    }
    return 1;
  }
  const READS = {
    0x00781980: [[4, 's'], [0x10, 'b'], [0, '?'], [0x14, 's'], [0x20, 'b']],
    0x007552d0: [[4, 's'], [0x10, 'b'], [0x14, 's'], [0x20, 'b'], [0x24, 's'], [0, '?'], [0x3c, 'b'], [0x30, 's'], [0x4c, 'b'], [0x40, 's']],
    0x00793840: [[4, 's'], [0x10, 'b'], [0x14, 's'], [0x20, 'b']],
    0x007935b0: [[4, 's'], [0x10, 'b']],
    0x00776160: [[4, 's'], [0x10, 'b'], [0x14, 's'], [0x20, 'b'], [0x24, 's'], [0x30, 'b']],
    0x0072ae90: [[4, 's'], [0x10, 'b'], [0x14, 's'], [0x20, 'b'], [0x24, 's']],
  };
  // 007552d0 reads the byte before the string in its second half; the
  // table above keeps the original's order

  // the string-array tail of the CONTINENT, NATION and PLAYER_TYPE item
  // reads: the array at `arr` reset (vf18 1, 1), a u8 count read into the
  // stream argument's slot (E + 4), then count strings: one from the RAW
  // string pool (0097aa90), constructed, read (vf8), appended (vf4). Any
  // failure: 0.
  // P: esp at the reset, P2: esp in the loop.
  function strArrayRead(R, arr, s, E, P, P2) {
    const m = R.m, N = u32(E + 4);
    vat(R, u32(P - 0xc), arr, 0x18, 1, 1);
    if (!(at(R, u32(P - 8), 0x009741a0, s, N) & 0xff)) return 0;
    for (let k = 0; s8(k) < s8(m.u8(N)); k = (k + 1) & 0xff) {
      const p = u32(at(R, u32(P2 - 8), 0x0097aa90, null, 0xc));
      const str = p ? u32(at(R, u32(P2 - 4), 0x0097ac30, p)) : 0;
      if (!str) return 0;
      if (!(vat(R, u32(P2 - 8), str, 8, s) & 0xff)) return 0;
      vat(R, u32(P2 - 8), arr, 4, str);
    }
    return 1;
  }
  // 00775980: CONTINENT item
  function contRead(R, o, s) {
    const E = R.sp, S = u32(E - 0x18);
    at(R, u32(S - 8), 0x00974210, s, o);
    const str = k => vat(R, u32(S - 8), u32(o + k), 8, s) & 0xff;
    const b = k => at(R, u32(S - 8), 0x009741a0, s, u32(o + k)) & 0xff;
    if (!str(4) || !b(0x10) || !str(0x14) || !str(0x20) || !str(0x2c) || !b(0x38) || !str(0x3c) || !b(0x48)) return 0;
    return strArrayRead(R, u32(o + 0x4c), s, E, u32(S - 4), u32(S - 8));
  }
  // 00772cc0: PLAYER_TYPE item
  function ptRead(R, o, s) {
    const E = R.sp, S = u32(E - 0x18);
    if (!(at(R, u32(S - 8), 0x00974210, s, o) & 0xff) || !(at(R, u32(S - 8), 0x009741a0, s, u32(o + 4)) & 0xff)) return 0;
    return strArrayRead(R, u32(o + 8), s, E, u32(S - 4), u32(S - 8));
  }
  // 0075c050: NATION item. After the five fields: when the first name
  // equals a fixed text and the game's language object (00d54ec8) reports
  // language 8, the first name and +0x30 are replaced by two fixed texts.
  function natRead(R, o, s) {
    const m = R.m, E = R.sp, S0 = u32(E - 0x24), S = u32(E - 0x2c);
    m.w32(u32(S0 + 8), 0);
    if (!(at(R, u32(S0 - 8), 0x00974210, s, o) & 0xff)) return 0;
    const str = (k, sp) => vat(R, sp, u32(o + k), 8, s) & 0xff;
    const b = (k, sp) => at(R, sp, 0x009741a0, s, u32(o + k)) & 0xff;
    if (!str(4, u32(S - 4))) return 0;
    if (!b(0x10, u32(S - 4)) || !str(0x14, u32(S - 4)) || !b(0x20, u32(S - 4)) || !str(0x24, u32(S - 4))) return 0;
    if (!str(0x30, u32(S - 8))) return 0;
    const TMP = u32(S + 0x14);
    at(R, u32(S - 8), 0x0097cd70, TMP, 0x00c12b38);
    m.w32(u32(E - 4), 0);
    m.w32(u32(S + 0x10), 1);
    let eight = 0;
    if (at(R, u32(S - 8), 0x0097a7e0, u32(o + 4), TMP) & 0xff) eight = (at(R, u32(S - 4), 0x00435220, 0x00d54ec8) | 0) === 8;
    m.w32(u32(E - 4), 0xffffffff);
    at(R, u32(S - 4), 0x0097acb0, TMP);
    if (eight) {
      at(R, u32(S - 8), 0x0097cef0, u32(o + 4), 0x00c12b2c);
      at(R, u32(S - 8), 0x0097cef0, u32(o + 0x30), 0x00c12b20);
    }
    return strArrayRead(R, u32(o + 0x3c), s, E, S, S);
  }
  // 00435220: the language object's vf8 (its +0xa4), -1 without one
  function langOf(R, o) {
    const a = R.m.u32(u32(o + 0xa4));
    if (!a) return 0xffffffff;
    return vat(R, R.sp, a, 8);
  }

  // the items' delete (vf28 of the lists: the item in *slot) and their
  // destructors
  function itemDrop(dtor) {
    return (R, _list, slot) => {
      const m = R.m, E = R.sp;
      const p = m.u32(slot);
      if (p) {
        at(R, u32(E - 0xc), dtor, p);
        at(R, u32(E - 0x10), 0x009740b0, null, p);
        m.w32(slot, 0);
      }
    };
  }
  // the list destructors: three levels each (12 lists, i: the list's
  // index in the language database object)
  const L3 = [0x007a0170, 0x007a0210, 0x007a02b0, 0x007a0350, 0x007a03f0, 0x007a0490, 0x007a0530, 0x007a05d0,
    0x007a0730, 0x007a07d0, 0x007a0870, 0x007a0910];
  // the handlers of their exception records; the frame as LEVELS has it
  const L3_EH = [0x00a78088, 0x00a780a8, 0x00a780c8, 0x00a780e8, 0x00a78108, 0x00a78128, 0x00a78148, 0x00a78168, 0x00a78188, 0x00a781a8, 0x00a781c8, 0x00a781e8];
  const LIST_PORTS = {};
  for (let i = 0; i < 12; i++) {
    const l2 = 0x0079f6e0 + 0xa0 * i, l1 = 0x0079e7f0 + 0xb0 * i;
    for (const [a, eh, next] of [[L3[i], L3_EH[i], 0x8d], [l2, 0x00a77ea8 + 0x20 * i, 0x8d], [l1, 0x00a77d08 + 0x20 * i, 0x8f]]) {
      LEVELS[a] = ['ebp', 'ebx', eh, a + 0x54, a + 0x72, a + next];
    }
    LIST_PORTS[L3[i]] = (R, o) => { delLevel(R, L3[i], o, 0x00c1de6c + 0x30 * i, 4, true, l2); };
    LIST_PORTS[l2] = (R, o) => { delLevel(R, l2, o, 0x00c1dc2c + 0x30 * i, 4, true, l1); };
    LIST_PORTS[l1] = (R, o) => { delBase(R, l1, o, 0x00c1d9c0 + 0x30 * i, 4, 0x00c1d7b0 + 0x2c * i); };
  }

  // -- 007a1260 / 007a1360 / 007a0e80: the language database object --------------------
  // 0xc4 bytes: 12 lists of 0x10 (AWARD, CITY, CLUB, COMP, CONTINENT,
  // INJURY, MEDIA_SOURCE, NATION, REGION, STADIUM, STAGE_NAME,
  // PLAYER_TYPE), +0xc0 the LANGUAGE record
  function langDbNew(R, o, lang) {
    const m = R.m;
    for (let i = 0; i < 12; i++) {
      const b = u32(o + 0x10 * i);
      m.w32(b, 0x00c1e0ac + 0x30 * i);
      m.w32(u32(b + 4), 0); m.w32(u32(b + 8), 0); m.w32(u32(b + 0xc), 0);
    }
    m.w32(u32(o + 0xc0), lang);
    return o;
  }
  // the order the lists are read in, with their readers
  const READ_ORDER = [[0x10, 0x0079dae0], [0x20, 0x0079dba0], [0x40, 0x007a1070], [0x50, 0x0079da20],
    [0x70, 0x007a1110], [0x00, 0x0079da20], [0x90, 0x0079dd10], [0xa0, 0x0079ddc0], [0x30, 0x0079dc40],
    [0x80, 0x007a0670], [0xb0, 0x007a11e0], [0x60, 0x0079da20]];
  function langDbRead(R, o, s) {
    const E = R.sp;
    for (const [k, f] of READ_ORDER) at(R, u32(E - 0x10), f, u32(o + k), s);
    return 1;
  }
  function langDbDel(R, o) {
    const m = R.m, E = R.sp;
    for (let i = 11; i >= 0; i--) {
      m.w32(u32(E - 4), i === 0 ? 0xffffffff : i - 1);
      at(R, u32(E - 0x14), L3[i], u32(o + 0x10 * i));
    }
  }

  // -- 0079f2f0: copy the names into the records ---------------------------------------
  // this: the language database object; the database. First an array of
  // the competitions (database +0x18: its first part up to +0x14, then the
  // second) whose ids (vf8) rise, published at 00d54df4 for the COMP
  // names (0072b1e0); then each list from its last item down, through the
  // kind's copy; the first 0 stops everything (0). The array is dropped.
  const APPLY_ORDER = [[0x10, 0x00781a90], [0x20, 0x0075b6b0], [0x40, 0x00775f00], [0x50, 0x00772c20],
    [0x70, 0x0075ea70], [0x00, 0x0074cb10], [0x90, 0x007937e0], [0xa0, 0x00776330], [0x30, 0x0072b1e0],
    [0x80, 0x0078c280], [0xb0, 0x00773d40], [0x60, 0x00793aa0]];
  const SORTED = 0x00d54df4;
  function applyNames(R, o, db) {
    const m = R.m, E = R.sp, S = u32(E - 0x34);
    const A = u32(S + 0x18);
    m.w32(u32(S + 0x10), o);
    m.w32(u32(A + 4), 0); m.w32(u32(A + 8), 0); m.w32(A, 0x00c1dc00); m.w32(u32(A + 0xc), 0);
    const comps = m.u32(u32(db + 0x18));
    const n = m.u32(u32(m.u32(comps) + 8)) | 0;
    m.w32(u32(E - 4), 0);
    m.w32(u32(S + 0x14), 0xffffffff);
    if (n >= 0) {
      if (n === 0) at(R, u32(S - 0xc), m.u32(0x00c1dc18), A, 1, 1);
      else { m.w32(u32(A + 0xc), n); m.w32(u32(A + 4), at(R, u32(S - 0xc), 0x00401050, 0x00eecc70, 0, u32(n * 4))); }
      for (let i = 0; i < n; i++) {
        const c = m.u32(u32(db + 0x18));
        let rec;
        if (i < (m.u32(u32(c + 0x14)) | 0)) rec = vat(R, u32(S - 8), u32(c + 0xc), 0x24, i);
        else if (i < (m.u32(u32(m.u32(c) + 8)) | 0)) rec = vat(R, u32(S - 8), m.u32(c), 0x24, i);
        else rec = 0;
        rec = u32(rec);
        if (rec && (vat(R, u32(S - 4), rec, 8) | 0) > (m.u32(u32(S + 0x14)) | 0)) {
          if (m.u32(u32(A + 8)) === m.u32(u32(A + 0xc))) {
            const cap = u32(m.u32(u32(A + 0xc)) + 1);
            m.w32(u32(A + 0xc), cap);
            m.w32(u32(A + 4), at(R, u32(S - 0xc), 0x00401050, 0x00eecc70, m.u32(u32(A + 4)), u32(cap * 4)));
          }
          m.w32(u32(m.u32(u32(A + 4)) + 4 * m.u32(u32(A + 8))), rec);
          m.w32(u32(A + 8), u32(m.u32(u32(A + 8)) + 1));
          m.w32(u32(S + 0x14), vat(R, u32(S - 4), rec, 8));
        }
      }
    }
    m.w32(SORTED, A);
    let ok = 1;
    for (const [k, f] of APPLY_ORDER) {
      const list = u32(o + k);
      for (let i = (m.u32(u32(list + 8)) | 0) - 1; i >= 0; i--) {
        const item = u32(vat(R, u32(S - 0xc), list, 0x24, i, db));
        ok &= at(R, u32(S - 8), f, item, db) & 0xff;
        if (!ok) break;
      }
      if (!ok) break;
    }
    m.w32(SORTED, 0);
    m.w32(A, 0x00c1dc00);
    let b = m.u32(u32(A + 4));
    if (b) { free(R, u32(S - 8), b); b = 0; m.w32(u32(A + 4), 0); }
    m.w32(u32(A + 8), 0); m.w32(u32(A + 0xc), 0);
    m.w32(A, 0x00c1d784);
    return ok;
  }

  // the copies (this: the item; the database): the record by the item's
  // id (+0) through the kind's lookup on its container, then the item's
  // strings (0097ab00 assigns) and bytes into it. Always 1.
  // fs / cs: the lookup's and the assigns' entry esp below E
  function copyInto(R, o, db, d, fs = 0x10, cs = 0x10) {
    const m = R.m, E = R.sp;
    const r = u32(at(R, u32(E - fs), d.find, m.u32(u32(db + d.db)), m.u32(o)));
    if (!r) return 0;
    for (const [from, to, t] of d.steps) {
      if (t === 's') at(R, u32(E - cs), 0x0097ab00, u32(r + to), u32(o + from));
      else m.w8(u32(r + to), m.u8(u32(o + from)));
    }
    return r;
  }
  const COPIES = {
    0x00781a90: { find: 0x004b7770, db: 0x10, steps: [[4, 0x10, 's'], [0x10, 0x1c, 'b'], [0x14, 0x34, 's'], [0x20, 0x40, 'b']] },
    0x0074cb10: { find: 0x0072eeb0, db: 0x0c, steps: [[4, 0x10, 's'], [0x10, 0x1c, 'b'], [0x14, 0x20, 's'], [0x20, 0x2c, 'b']] },
    0x00772c20: { find: 0x0042eaf0, db: 0x20, steps: [[4, 0x10, 's'], [0x10, 0x1c, 'b'], [0x14, 0x20, 's'], [0x20, 0x2c, 'b']] },
    0x00793aa0: { find: 0x005526c0, db: 0x24, steps: [[4, 0x10, 's'], [0x10, 0x1c, 'b'], [0x14, 0x20, 's'], [0x20, 0x2c, 'b']] },
    0x007937e0: { find: 0x00547fb0, db: 0x58, steps: [[4, 0x10, 's'], [0x10, 0x1c, 'b']] },
    0x00776330: { find: 0x00466d50, db: 0x60, steps: [[4, 0x10, 's'], [0x10, 0x1c, 'b'], [0x14, 0x20, 's'], [0x20, 0x2c, 'b'],
      [0x24, 0x30, 's'], [0x30, 0x3c, 'b']] },
  };
  // the language object of the game is not English-like: [db + 0xa4]
  // present and its vf8 not 8
  function otherLang(R, db, sp) {
    const c = R.m.u32(u32(db + 0xa4));
    return c !== 0 && (vat(R, sp, c, 8) | 0) !== 8;
  }
  // 0075b6b0: CLUB (five strings and three bytes; then either the two
  // long-name strings get a fixed text, or the short name +0x34 = +0x14)
  function clubCopy(R, o, db) {
    const E = R.sp;
    const r = copyInto(R, o, db, { find: 0x0040f330, db: 0x14, steps: [[4, 0x14, 's'], [0x10, 0x20, 'b'], [0x14, 0x24, 's'],
      [0x20, 0x30, 'b'], [0x24, 0x70, 's'], [0x3c, 0x88, 'b'], [0x30, 0x7c, 's'], [0x4c, 0x98, 'b'], [0x40, 0x8c, 's']] }, 0x10, 0x18);
    if (!r) return 1;
    if (otherLang(R, db, u32(E - 0x14))) {
      at(R, u32(E - 0x18), 0x0097cef0, u32(r + 0x7c), 0x00ab6849);
      at(R, u32(E - 0x18), 0x0097cef0, u32(r + 0x8c), 0x00ab6849);
    } else at(R, u32(E - 0x18), 0x0097ab00, u32(r + 0x34), u32(r + 0x14));
    return 1;
  }
  // the string-array copy: the record's array reset (vf18 1, 1), then for
  // k below n (signed bytes) a copy of the item array's string k
  // (vf24 with the counter's dword: low byte k, the rest whatever the
  // stack held) appended (vf4). CNT: the counter's address; sp: esp in
  // the loop.
  function strArrayCopy(R, arr, src, n, CNT, P, P2) {
    const m = R.m;
    vat(R, u32(P - 0xc), arr, 0x18, 1, 1);
    m.w8(CNT, 0);
    for (let k = 0; s8(k) < s8(n); ) {
      const p = u32(at(R, u32(P2 - 8), 0x0097aa90, null, 0xc));
      let s = 0;
      if (p) {
        const e = vat(R, u32(P2 - 8), src, 0x24, m.u32(CNT));
        s = u32(at(R, u32(P2 - 8), 0x0097ac50, p, e));
      }
      vat(R, u32(P2 - 8), arr, 4, s);
      k = (m.u8(CNT) + 1) & 0xff;
      m.w8(CNT, k);
    }
  }
  // 0075ea70: NATION (four strings, two bytes, the +0x3c names into the
  // record's +0xac array; then +0x34 = +0x14 when the language is not 8)
  function nationCopy(R, o, db) {
    const m = R.m, E = R.sp, S = u32(E - 0x28);
    const r = copyInto(R, o, db, { find: 0x00418180, db: 0x2c, steps: [[4, 0x14, 's'], [0x10, 0x20, 'b'], [0x14, 0x24, 's'],
      [0x20, 0x30, 'b'], [0x24, 0x70, 's'], [0x30, 0x7c, 's']] }, 0x28, 0x30);
    if (!r) return 1;
    const n = m.u8(u32(o + 0x44));
    m.w8(u32(S + 0x13), n);
    strArrayCopy(R, u32(r + 0xac), u32(o + 0x3c), n, u32(S + 0x14), S, S);
    if (otherLang(R, db, u32(E - 0x24))) at(R, u32(E - 0x28), 0x0097ab00, u32(r + 0x34), u32(r + 0x14));
    return 1;
  }
  // 00775f00: CONTINENT (six strings, two bytes; +0x4c names into +0x60)
  function contCopy(R, o, db) {
    const m = R.m, E = R.sp, S = u32(E - 0x20);
    const r = copyInto(R, o, db, { find: 0x004570d0, db: 0x1c, steps: [[4, 0x10, 's'], [0x10, 0x1c, 'b'], [0x14, 0x20, 's'],
      [0x20, 0x2c, 's'], [0x2c, 0x38, 's'], [0x38, 0x44, 'b'], [0x3c, 0x48, 's'], [0x48, 0x54, 'b']] }, 0x20, 0x28);
    if (!r) return 1;
    const n = m.u8(u32(o + 0x54));
    m.w8(u32(E + 4), n);
    strArrayCopy(R, u32(r + 0x60), u32(o + 0x4c), n, u32(S + 0xc), S, u32(S - 4));
    return 1;
  }
  // 00773d40: PLAYER_TYPE (a byte; the item's names into the record's +0xc)
  function ptCopy(R, o, db) {
    const m = R.m, E = R.sp, S = u32(E - 0x20);
    const r = u32(at(R, u32(E - 0x1c), 0x00431980, m.u32(u32(db + 0x48)), m.u32(o)));
    if (!r) return 1;
    m.w8(u32(r + 0x1c), m.u8(u32(o + 4)));
    const n = m.u8(u32(o + 0x10));
    m.w8(u32(E + 4), n);
    strArrayCopy(R, u32(r + 0xc), u32(o + 8), n, u32(S + 0xc), S, u32(S - 4));
    return 1;
  }
  // 0072b1e0: COMP: the item's id published at 00d1f794, the competition
  // found by 0072af20 in the rising-id array (00d54df4), three strings and
  // two bytes into it
  function compCopy(R, o) {
    const m = R.m, E = R.sp;
    const arr = m.u32(SORTED);
    m.w32(0x00d1f794, m.u32(o));
    if (!arr) return 1;
    const hit = u32(at(R, u32(E - 0xc), 0x0072af20, arr, 0x0071d190));
    if (!hit) return 1;
    const r = m.u32(hit);
    at(R, u32(E - 0x10), 0x0097ab00, u32(r + 0x18), u32(o + 4));
    m.w8(u32(r + 0x24), m.u8(u32(o + 0x10)));
    at(R, u32(E - 0x10), 0x0097ab00, u32(r + 0x28), u32(o + 0x14));
    m.w8(u32(r + 0x34), m.u8(u32(o + 0x20)));
    at(R, u32(E - 0x10), 0x0097ab00, u32(r + 0x38), u32(o + 0x24));
    return 1;
  }
  // 0072af20: binary search of a pointer array (this: +4 base, +8 count)
  // with a one-argument comparator (cdecl, the element's address); the
  // element's address or 0
  function searchArr(R, o, cmp) {
    const m = R.m, E = R.sp;
    const n = m.u32(u32(o + 8)) | 0;
    let lo = 0, hi = n - 1;
    if (n === 0) return 0;
    while (lo <= hi) {
      const s = lo + hi;
      const mid = (s - (s >> 31)) >> 1;
      const r = at(R, u32(E - 0x18), cmp, null, u32(m.u32(u32(o + 4)) + 4 * mid)) | 0;
      if (r === 0) return u32(m.u32(u32(o + 4)) + 4 * mid);
      if (r < 0) hi = mid - 1; else lo = mid + 1;
    }
    return 0;
  }
  // 0071d190: 00d1f794 minus the id (vf8) of the record in the element;
  // 0 for an empty element
  function cmpById(R, e) {
    const m = R.m;
    const r = m.u32(e);
    if (!r) return 0;
    return u32(m.u32(0x00d1f794) - vat(R, u32(R.sp - 4), r, 8));
  }

  // -- 0072df20 / 0072ded0 / 0072e070: switching language ---------------------------------
  // 0072df20 (lang, folder): the language's file index is LANGUAGE +0x20
  // (-1: none). Opens lang_db, makes the 0xc4 object (007a1260), seeks to
  // the index (FILE_STREAM vf2 00975440) and reads the lists (007a1360).
  // The object, or 0 (no language or file).
  function langDbLoad(R, lang, folder) {
    const m = R.m, E = R.sp, S = u32(E - 0x490);
    const FS = u32(S + 0x48), NAME = u32(S + 0xc);
    let out = 0;
    at(R, u32(S - 4), 0x00401110, FS);
    m.w32(u32(E - 4), 0);
    if (lang === 0 || m.u32(u32(lang + 0x20)) === 0xffffffff) {
      m.w32(FS, VT_FILE_STREAM);
      m.w32(u32(E - 4), 1);
      at(R, u32(S - 4), 0x00975390, FS);
      return 0;
    }
    at(R, u32(S - 8), 0x00981770, NAME, 0x00c0cc38);
    const call = openIn(R, S, FS, folder, NAME);
    m.w32(u32(S + 8), u32(S - 0x1c));
    m.w8(u32(E - 4), 2);
    const ok = callAt(R, u32(S - 0x28), call) & 0xff;
    m.w8(u32(E - 4), 0);
    m.w32(NAME, VT_FILE_TYPE0);
    if (ok) {
      const p = u32(at(R, u32(S - 8), 0x009740c0, null, 0xc4));
      m.w32(u32(S + 8), p);
      m.w8(u32(E - 4), 3);
      out = p ? u32(at(R, u32(S - 8), 0x007a1260, p, lang)) : 0;
      m.w8(u32(E - 4), 0);
      at(R, u32(S - 8), 0x00975440, FS, m.u32(u32(lang + 0x20)));
      at(R, u32(S - 8), 0x007a1360, out, FS);
      at(R, u32(S - 4), 0x00975390, FS);
    }
    m.w32(u32(E - 4), 0xffffffff);
    at(R, u32(S - 4), 0x00401170, FS);
    return out;
  }
  // 00975440: FILE_STREAM seek to an offset from the data start (the
  // header's length at +0x42e unless +0x430 is set); 1 when fseek succeeds
  function streamSeek(R, s, off) {
    const m = R.m, E = R.sp;
    const f = m.u32(u32(s + 0xc));
    if (f === 0) return 0;
    at(R, u32(E - 8), 0x00975020, s);
    const base = m.u8(u32(s + 0x430)) ? 0 : ((m.u16(u32(s + 0x42e)) << 16) >> 16);
    const r = R.fseek(m.u32(u32(s + 0xc)), u32(base + off), 0) | 0;
    return r === 0 ? 1 : (u32(-r) & 0xffffff00);
  }
  // 0072ded0: the slot of the database's loaded-language list (+0xa0)
  // whose object has this language (+0xc0), from the last; -1 (0xff)
  // without a list or a match. The slot is passed as the low byte of the
  // dword where ecx was pushed.
  function langSlot(R, db, lang) {
    const m = R.m, E = R.sp;
    const L = m.u32(u32(db + 0xa0));
    if (!L) return 0xff;
    m.w32(u32(E - 4), db);
    let k = m.u8(u32(L + 8));
    for (;;) {
      k = (k - 1) & 0xff;
      m.w8(u32(E - 4), k);
      if (s8(k) < 0) break;
      const o = u32(vat(R, u32(E - 0x18), m.u32(u32(db + 0xa0)), 0x24, m.u32(u32(E - 4))));
      if (m.u32(u32(o + 0xc0)) === lang) break;
    }
    return k;
  }
  // 0072e070 (this: the database; lang, folder): nothing to do when +0xa4
  // already is lang; the language's object from the loaded list, else read
  // from the file (folder or a fresh FOLDER); its names copied (0079f2f0);
  // a read object is dropped again (007a0e80, delete). The copy's result.
  function setLanguage(R, db, lang, folder) {
    const m = R.m, E = R.sp, S = u32(E - 0x28);
    if (m.u32(u32(db + 0xa4)) === lang) return 1;
    let read = false, obj;
    const k = at(R, u32(S - 8), 0x0072ded0, db, lang) & 0xff;
    m.w8(u32(E + 4), k);
    if (s8(k) >= 0) {
      const L = m.u32(u32(db + 0xa0));
      if (!L) return 0;
      obj = u32(vat(R, u32(S - 8), L, 0x24, m.u32(u32(E + 4))));
    } else {
      const F = u32(S + 0x10);
      at(R, u32(S - 8), 0x009800e0, F, 0x00eee4f4);
      m.w32(u32(E - 4), 0);
      obj = u32(at(R, u32(S - 0xc), 0x0072df20, null, lang, folder || F));
      read = true;
      m.w32(u32(E - 4), 0xffffffff);
      at(R, u32(S - 4), 0x0097f700, F);
    }
    if (!obj) return 0;
    m.w32(u32(db + 0xa4), lang);
    const r = at(R, u32(S - 8), 0x0079f2f0, obj, db) & 0xff;
    m.w8(u32(E + 4), r);
    if (read) {
      at(R, u32(S - 4), 0x007a0e80, obj);
      at(R, u32(S - 8), 0x009740b0, null, obj);
    }
    return r;
  }

  // -- the string array of 0xadc720 (T_DEL_STEP_ARRAY of RAW_STRING) ------------------
  // 00431620: append (byte count at +8, byte capacity at +0xc grows by 4);
  // the new index
  function strArrAppend(R, o, p) {
    const m = R.m, E = R.sp;
    if (m.u8(u32(o + 8)) === m.u8(u32(o + 0xc))) {
      const old = m.u32(u32(o + 4));
      const c = (m.u8(u32(o + 0xc)) + 4) & 0xff;
      const n = u32(s8(c) << 2);
      m.w8(u32(o + 0xc), c);
      let q = at(R, u32(E - 0x18), 0x00a3ff4c, null, old, n);
      while (q === 0 && n !== 0) {
        at(R, u32(E - 0x14), 0x00973fe0, 0x00eecc70);
        q = at(R, u32(E - 0x18), 0x00a3ff4c, null, old, n);
      }
      m.w32(u32(o + 4), q);
    }
    m.w32(u32(m.u32(u32(o + 4)) + 4 * s8(m.u8(u32(o + 8)))), p);
    const n = (m.u8(u32(o + 8)) + 1) & 0xff;
    m.w8(u32(o + 8), n);
    return u32(n - 1);
  }
  // 004f9570: reset (004336e0 with the two arguments); the flag clears the
  // capacity byte too
  function strArrReset(R, o, a, f) {
    at(R, u32(R.sp - 0x14), 0x004336e0, o, a, f);
    if (f & 0xff) R.m.w8(u32(o + 0xc), 0);
  }
  // 0097aa90: a RAW_STRING from the shared pool (00eecfe4, made on first use)
  function rawFromPool(R) {
    const m = R.m, E = R.sp;
    let pool = m.u32(0x00eecfe4);
    if (!pool) {
      const p = u32(at(R, u32(E - 0x14), 0x009740c0, null, 0x24));
      m.w32(u32(E - 0x10), p);
      m.w32(u32(E - 4), 0);
      pool = p ? u32(at(R, u32(E - 0x10), 0x0097a9f0, p)) : 0;
      m.w32(u32(E - 4), 0xffffffff);
      m.w32(0x00eecfe4, pool);
    }
    return at(R, u32(E - 0x10), 0x009be490, pool);
  }
  // 0097b110: RAW_STRING vf0 (deleting destructor): the text dropped; with
  // bit 0 the node back to the pool
  function rawDelete(R, o, f) {
    const E = R.sp;
    at(R, u32(E - 8), 0x0097acb0, o);
    if (f & 1) at(R, u32(E - 0xc), 0x009be530, R.m.u32(0x00eecfe4), o);
    return o;
  }
  // == W1-I2 ==========================================================================

  // -- 004d48e0: a person record by id -------------------------------------------
  // The 004043e0 pattern with the key inline in the frame (vt 0xab545c at
  // S+0xc, id at S+0x10; a second vt at S+0x18 and a zero byte at S+0x1c)
  // and the cast target 0xd0b6d4 on both casts. The PLAYER-shaped object
  // (S+0x20) gets only its first three vftables back; nothing else is torn
  // down and the frame state stays 1.
  function personById(R, ecx, id) {
    const m = R.m, E = R.sp, S = u32(E - 0x5c);
    const K = u32(S + 0xc), O = u32(S + 0x20), VB = u32(S + 0x24), SLOT = u32(S + 8);
    m.w32(K, 0x00ab545c);
    m.w32(u32(S + 0x18), 0x00ab544c);
    m.w8(u32(S + 0x1c), 0);
    m.w32(u32(E - 4), 0);
    at(R, u32(S - 8), 0x00401680, O, 1);
    m.w8(u32(E - 4), 1);
    let cmp;
    if (at(R, u32(S - 0x18), 0x00a40114, null, K, 0, 0x00d0b604, 0x00d0b6d4, 0)) {
      const vb = m.u32(u32(m.u32(VB) + 4));
      const r = at(R, u32(S - 0x18), 0x00a40114, null, u32(VB + vb), 0, 0x00d0b604, 0x00d0b6d4, 0);
      m.w32(SLOT, r);
      m.w32(u32(r + 4), id);
      cmp = 0x0071d120;
    } else {
      m.w32(SLOT, K);
      m.w32(u32(S + 0x10), id);
      cmp = 0x0071d170;
    }
    let found = 0;
    const arr = m.u32(ecx);
    const base = m.u32(u32(arr + 4));
    if (base) {
      const hit = at(R, u32(S - 0x18), 0x00a400a6, null, SLOT, base, m.u32(u32(arr + 8)), 4, cmp);
      if (hit) found = m.u32(hit);
    }
    m.w32(O, 0x00ab586c);
    m.w32(u32(VB + m.u32(u32(m.u32(VB) + 4))), 0x00ab5674);
    m.w32(u32(O + 0x10 + m.u32(u32(m.u32(VB) + 4))), 0x00ab5660);
    const v = m.u32(u32(m.u32(VB) + 4));
    m.w32(u32(O + v), u32(v - 8));
    return found;
  }

  // -- 0071d120: bsearch comparator of two record pointers by their ids ----------
  // Each pointed-to record is cast to the class 0xd0b6d4 and asked for its
  // id (method +8); the result is the first id minus the second (the second
  // record's id is asked for first).
  function cmpByCastId(R, pa, pb) {
    const m = R.m, E = R.sp;
    const a = at(R, u32(E - 0x20), 0x00a40114, null, m.u32(pa), 0, 0x00d0b604, 0x00d0b6d4, 0);
    const b = at(R, u32(E - 0x34), 0x00a40114, null, m.u32(pb), 0, 0x00d0b604, 0x00d0b6d4, 0);
    const ib = vat(R, u32(E - 0xc), b, 8);
    const ia = vat(R, u32(E - 0xc), a, 8);
    return u32(ia - ib);
  }

  // -- 00722030: dynamic_cast of a record to the class 0xd1f8e4 (0 stays 0) ------
  function castPlayer(R, p) {
    return at(R, u32(R.sp - 0x18), 0x00a40114, null, p, 0, 0x00d0b6d4, 0x00d1f8e4, 0);
  }

  // -- 007303c0: pl_hist_index.dat ------------------------------------------------
  // this: the database. The frame is 8-aligned (A: ebp rounded down). The
  // list at this+0x90 is first emptied (method +0x18 (1, 1)); the file is opened in
  // the folder (arg 1); no file: 0. A u32 count, then count records of two
  // u32. With `lookup` (arg 2, low byte) set: the first u32 is a person id
  // (-1: none), the person (004d48e0 on this+0x34) cast by 00722030 gets
  // the second u32 at +0xac. Without it: each pair goes into a new 8-byte
  // object added to the list (method +4); the list is sized first (00789fc0).
  // A failed read tears the stream down (00401170) and gives 0; at the end
  // the stream is closed twice (00975390) and the result is 1.
  function plHistIndex(R, ecx, folder, lookup) {
    const m = R.m, E = R.sp, A = u32((E - 4) & ~7), S = u32(A - 0x4a8);
    const ST = u32(A - 4), FS = u32(S + 0x58), NAME = u32(S + 0x1c), CNT = u32(S + 0xc);
    const I = u32(S + 0x10), ID = u32(S + 0x14), VAL = u32(S + 0x18);
    const list = u32(ecx + 0x90);
    lookup &= 0xff;
    at(R, u32(S - 4), 0x00401110, FS);
    m.w32(ST, 0);
    m.w32(VAL, 0xffffffff);
    vat(R, u32(S - 0xc), list, 0x18, 1, 1);
    at(R, u32(S - 8), 0x00981770, NAME, 0x00c0cc40);
    const call = openIn(R, S, FS, folder, NAME);
    m.w32(u32(S + 0x10), u32(S - 0x1c));
    m.w8(ST, 1);
    const ok = callAt(R, u32(S - 0x28), call) & 0xff;
    m.w8(ST, 0);
    m.w32(NAME, VT_FILE_TYPE0);
    if (!ok) {
      m.w32(FS, VT_FILE_STREAM);
      m.w32(ST, 2);
      at(R, u32(S - 4), 0x00975390, FS);
      return 0;
    }
    const fail = () => {
      m.w32(ST, 0xffffffff);
      at(R, u32(S - 4), 0x00401170, FS);
      return 0;
    };
    if (!(at(R, u32(S - 8), 0x00974210, FS, CNT) & 0xff)) return fail();
    if (!lookup) at(R, u32(S - 8), 0x00789fc0, list, m.u32(CNT));
    m.w32(I, 0);
    if ((m.u32(CNT) | 0) > 0) {
      do {
        if (lookup) {
          if (!(at(R, u32(S - 8), 0x00974210, FS, ID) & 0xff)) return fail();
          if (!(at(R, u32(S - 8), 0x00974210, FS, VAL) & 0xff)) return fail();
          const id = m.u32(ID);
          if (id !== 0xffffffff) {
            const p = at(R, u32(S - 8), 0x004d48e0, m.u32(u32(ecx + 0x34)), id);
            const q = p ? at(R, u32(S - 4), 0x00722030, p) : 0;
            if (q) m.w32(u32(q + 0xac), m.u32(VAL));
          }
        } else {
          const p = u32(at(R, u32(S - 8), 0x009740c0, null, 8));
          if (p) m.w32(u32(p + 4), 0xffffffff);
          if (!(at(R, u32(S - 8), 0x00974210, FS, p) & 0xff)) return fail();
          if (!(at(R, u32(S - 8), 0x00974210, FS, u32(p + 4)) & 0xff)) return fail();
          vat(R, u32(S - 8), list, 4, p);
        }
        m.w32(I, u32(m.u32(I) + 1));
      } while ((m.u32(I) | 0) < (m.u32(CNT) | 0));
    }
    at(R, u32(S - 4), 0x00975390, FS);
    m.w32(FS, VT_FILE_STREAM);
    m.w32(ST, 3);
    at(R, u32(S - 4), 0x00975390, FS);
    return 1;
  }

  // -- 007856d0: the person-language links ------------------------------------------
  // this: a list (vt, +4 base, +8 count, +0xc capacity); arg: the stream.
  // The u32 count is read into the argument's own slot (E+4). A count not
  // below the list's count resizes it: 0 empties it (method +0x18 (1, 1)), else the
  // capacity becomes count and the array is reallocated (00401050). Then
  // count items of 0xc bytes (u32, u32, u8; read results unchecked) go in
  // by method +0xc (item, index, 1). al is 1; the rest of eax is the count's.
  function personLangs(R, o, s) {
    const m = R.m, E = R.sp, CNT = u32(E + 4);
    at(R, u32(E - 0x14), 0x00974210, s, CNT);
    let n = m.u32(CNT);
    if (!((m.u32(u32(o + 8)) | 0) > (n | 0))) {
      if (n === 0) vat(R, u32(E - 0x18), o, 0x18, 1, 1);
      else {
        m.w32(u32(o + 0xc), n);
        m.w32(u32(o + 4), at(R, u32(E - 0x18), 0x00401050, 0x00eecc70, m.u32(u32(o + 4)), u32(n << 2)));
      }
      n = m.u32(CNT);
    }
    for (let i = 0; (i | 0) < (n | 0); i++) {
      const p = u32(at(R, u32(E - 0x18), 0x009740c0, null, 0xc));
      at(R, u32(E - 0x18), 0x00974210, s, p);
      at(R, u32(E - 0x18), 0x00974210, s, u32(p + 4));
      at(R, u32(E - 0x18), 0x009741a0, s, u32(p + 8));
      vat(R, u32(E - 0x20), o, 0xc, p, i, 1);
      n = m.u32(CNT);
    }
    return u32((n & ~0xff) | 1);
  }

  // -- 0073d1d0: put p at index k (vf3); c is passed on only to 0079e770 (method +0xc)
  // Below the count: 0079e770 (insert, shifting). Else at or past the
  // capacity the capacity grows in steps of 100 until it exceeds k, the
  // array is reallocated and the new tail (from the old count) zeroed;
  // then slot k is set and the count becomes k + 1.
  function listPut(R, o, p, k, c) {
    const m = R.m, E = R.sp;
    k |= 0;
    if (k < (m.u32(u32(o + 8)) | 0)) return at(R, u32(E - 0x18), 0x0079e770, o, p, k, c);
    if (!(k < (m.u32(u32(o + 0xc)) | 0))) {
      let cap = m.u32(u32(o + 0xc)) | 0;
      do cap = (cap + 0x64) | 0; while (k >= cap);
      m.w32(u32(o + 0xc), cap);
      const b = u32(at(R, u32(E - 0x1c), 0x00401050, 0x00eecc70, m.u32(u32(o + 4)), u32(cap << 2)));
      const n = m.u32(u32(o + 8)) | 0;
      m.w32(u32(o + 4), b);
      const z = u32(cap - n);
      if (z) m.fill(u32(b + 4 * n), u32(4 * z), 0);
    }
    m.w32(u32(m.u32(u32(o + 4)) + 4 * k), p);
    m.w32(u32(o + 8), u32(k + 1));
    return undefined;
  }

  const PORTS = Object.assign({
    0x004d48e0: (R, ecx, id) => personById(R, ecx, id),
    0x00722030: (R, p) => castPlayer(R, p),
    0x0071d120: (R, _, a, b) => cmpByCastId(R, a, b),
    0x007303c0: (R, db, folder, lookup) => plHistIndex(R, db, folder, lookup),
    0x007856d0: (R, o, s) => personLangs(R, o, s),
    0x0073d1d0: (R, o, p, k, c) => listPut(R, o, p, k, c),
    0x004043e0: (R, ecx, id) => languageById(R, ecx, id),
    0x0072fce0: (R, ecx, folder) => langIndex(R, ecx, folder),
    0x0072e070: (R, db, lang, folder) => setLanguage(R, db, lang, folder),
    0x0072ded0: (R, db, lang) => langSlot(R, db, lang),
    0x0072df20: (R, _, lang, folder) => langDbLoad(R, lang, folder),
    0x00975440: (R, s, off) => streamSeek(R, s, off),
    0x007a1260: (R, o, lang) => langDbNew(R, o, lang),
    0x007a1360: (R, o, s) => langDbRead(R, o, s),
    0x007a0e80: (R, o) => { langDbDel(R, o); },
    0x0079f2f0: (R, o, db) => applyNames(R, o, db),
    0x0073d170: (R, o, p, k) => { listInsert(R, o, p, k); },
    0x0079d8e0: (R, p, vt) => itemClubNew(R, p, vt),
    0x007a09b0: (R, p, vt) => itemContNew(R, p, vt),
    0x007a0a40: (R, p, vt) => itemNatNew(R, p, vt),
    0x00775980: (R, o, s) => contRead(R, o, s),
    0x00772cc0: (R, o, s) => ptRead(R, o, s),
    0x0075c050: (R, o, s) => natRead(R, o, s),
    0x00435220: (R, o) => langOf(R, o),
    0x0079ffe0: itemDrop(0x0079d960), 0x007a0010: itemDrop(0x007a0040), 0x007a00c0: itemDrop(0x0079d9c0),
    0x007a13f0: itemDrop(0x007a0f60), 0x007a1420: itemDrop(0x007a0ff0), 0x007a00f0: itemDrop(0x0079d9b0),
    0x007a1450: itemDrop(0x007a1480),
    0x0079d960: (R, p) => { partsDel(R, 0x0079d960, p, [0x14, 4], 0); },
    0x007a0040: (R, p) => { partsDel(R, 0x007a0040, p, [0x40, 0x30, 0x24, 0x14, 4], 0); },
    0x0079d9c0: (R, p) => { partsDel(R, 0x0079d9c0, p, [0x24, 0x14, 4], 0); },
    0x0079d9b0: (R, p) => { at(R, R.sp, 0x0097acb0, u32(p + 4)); },
    0x007a0f60: (R, p) => { partsDel(R, 0x007a0f60, p, [[0x4c, 0x00431850], 0x3c, 0x2c, 0x20, 0x14, 4], 0); },
    0x007a0ff0: (R, p) => { partsDel(R, 0x007a0ff0, p, [[0x3c, 0x00431850], 0x30, 0x24, 0x14, 4], 0); },
    0x007a1480: (R, p) => { at(R, R.sp, 0x00431850, u32(p + 8)); },
    0x0074cb10: (R, o, db) => { copyInto(R, o, db, COPIES[0x0074cb10]); return 1; },
    0x00781a90: (R, o, db) => { copyInto(R, o, db, COPIES[0x00781a90]); return 1; },
    0x00772c20: (R, o, db) => { copyInto(R, o, db, COPIES[0x00772c20]); return 1; },
    0x00793aa0: (R, o, db) => { copyInto(R, o, db, COPIES[0x00793aa0]); return 1; },
    0x007937e0: (R, o, db) => { copyInto(R, o, db, COPIES[0x007937e0]); return 1; },
    0x00776330: (R, o, db) => { copyInto(R, o, db, COPIES[0x00776330]); return 1; },
    0x0075b6b0: (R, o, db) => clubCopy(R, o, db),
    0x0075ea70: (R, o, db) => nationCopy(R, o, db),
    0x00775f00: (R, o, db) => contCopy(R, o, db),
    0x00773d40: (R, o, db) => ptCopy(R, o, db),
    0x0072b1e0: (R, o) => compCopy(R, o),
    0x0072af20: (R, o, cmp) => searchArr(R, o, cmp),
    0x0071d190: (R, _, e) => cmpById(R, e),
    // key-record destructors
    0x0075b4d0: (R, o) => { clubDel(R, o); },
    0x0075e890: (R, o) => { nationDel(R, o); },
    0x00759b10: (R, o) => { teamContDel(R, o); },
    0x006aa6f0: (R, o) => { teamContTail(R, o); },
    0x00724ea0: (R, o) => { chainDel(R, o); },
    0x0075e240: (R, o) => { natArrDel(R, o); },
    0x0042e310: (R, o) => { partsDel(R, 0x0042e310, o, [0x20, 0x10], VT_DBREC); },
    0x004b3330: (R, o) => { partsDel(R, 0x004b3330, o, [0x34, 0x10], VT_DBREC); },
    0x004614c0: (R, o) => { partsDel(R, 0x004614c0, o, [0x30, 0x20, 0x10], VT_DBREC); },
    0x005522b0: (R, o) => { mediaDel(R, o); },
    0x00775e40: (R, o) => { continentDel(R, o); },
    0x00431910: (R, o) => { playerTypeDel(R, o); },
    0x0072bb70: (R, o) => { R.m.w32(u32(o + 0x50), 0x00ab53bc); partsDel(R, 0x0072bb70, o, [0x20, 0x10], VT_DBREC); },
    // delete-arrays (byte counts; 0075aec0 / 0075a840 short counts)
    0x00431850: (R, o) => { delLevel(R, 0x00431850, o, 0x00adc720, 1, true, 0x00431790); },
    0x00431790: (R, o) => { delLevel(R, 0x00431790, o, 0x00adc6f0, 1, true, 0x00431550); },
    0x00431550: (R, o) => { delBase(R, 0x00431550, o, 0x00adc6c0, 1, 0x00adc694); },
    0x0075b280: (R, o) => { delLevel(R, 0x0075b280, o, 0x00c12aa4, 1, true, 0x0075b180); },
    0x0075b180: (R, o) => { delLevel(R, 0x0075b180, o, 0x00c12a74, 1, true, 0x0075ab00); },
    0x0075ab00: (R, o) => { delBase(R, 0x0075ab00, o, 0x00c1277c, 1, 0x00c12568); },
    0x0075af70: (R, o) => { delLevel(R, 0x0075af70, o, 0x00c12a44, 1, false, 0x0075a990); },
    0x0075a990: (R, o) => { delBase(R, 0x0075a990, o, 0x00c129b8, 1, 0x00c1253c); },
    0x0075aec0: (R, o) => { delLevel(R, 0x0075aec0, o, 0x00c12a14, 2, false, 0x0075a840); },
    0x0075a840: (R, o) => { delBase(R, 0x0075a840, o, 0x00c12988, 2, 0x00c12510); },
    0x0075e650: (R, o) => { delLevel(R, 0x0075e650, o, 0x00c12d34, 1, false, 0x0075e440); },
    0x0075e440: (R, o) => { delBase(R, 0x0075e440, o, 0x00c12cd8, 1, 0x00c12b9c); },
    0x00431620: (R, o, p) => strArrAppend(R, o, p),
    0x004f9570: (R, o, a, f) => { strArrReset(R, o, a, f); },
    0x0097aa90: R => rawFromPool(R),
    0x0097b110: (R, o, f) => rawDelete(R, o, f),
  }, LIST_PORTS);
  for (const [a, d] of Object.entries(FIND)) PORTS[a] = (R, ecx, id) => findById(R, ecx, id, d);
  for (const [a, d] of Object.entries(LISTS)) PORTS[a] = (R, list, s) => readList(R, list, s, d);
  for (const [a, st] of Object.entries(READS)) PORTS[a] = (R, o, s) => plainRead(R, o, s, st);

  const api = { PORTS, at, vat };
  if (node && module.exports) module.exports = api;
  else root.CMGameDbLang = api;
})(this);
