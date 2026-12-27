// W2C-N7: the dates of the competitions' draws and the past seasons as a new
// game is made (command 5, 0043e360(0), inside 007af0a0): the past seasons
// go to their files (007d3c80, 007d3170), each competition in play lists the
// days of its draws (007d1fa0 and the functions behind vtable slot 0x88),
// and the two functions above them, 007af0a0 and 007d53b0. Ported from
// cm0304.exe 4.1.5 by the disassembly (docs/game-w2c.md, section 21).
//
// Conventions as in game-new-n9.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's esp
// for the call with the callee-saved registers the original holds then
// (R.regs). Branches the recorded calls do not take are marked untested
// (h(...) labels: the block's address).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, withRegs, saveReg } = B;

  const u32 = v => v >>> 0;
  const i16 = v => (v << 16) >> 16;
  const i8 = v => (v << 24) >> 24;
  const lo = (r, b) => u32((r & ~0xff) | (b & 0xff));
  const lo16 = (r, w) => u32((r & ~0xffff) | (w & 0xffff));
  const hx = a => '0x' + (a >>> 0).toString(16).padStart(8, '0');

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn) {
    P[addr] = fn;
    SPEC[addr] = { args, ret };
  }
  // the branches taken (labels; read by src/test/game-new-n7.test.js)
  const HIT = new Set();
  const h = k => { HIT.add(k); };

  // One port's calls: o.esp is where the original's stack pointer is before
  // the pushes; r the registers it holds; r.eax is kept up to date. A / X:
  // a call by address / by vtable slot (a, x: its al). under: f run with the
  // arguments given already pushed.
  function caller(R, esp, r) {
    const m = R.m, o = { r, esp };
    o.A = (addr, ecx, ...a) => (r.eax = u32(withRegs(R, r, () => at(R, u32(o.esp - 4 - 4 * a.length), addr, ecx, ...a))));
    o.X = (obj, slot, ...a) => (r.eax = u32(withRegs(R, r, () => vat(R, u32(o.esp - 4 - 4 * a.length), u32(obj), slot, ...a))));
    o.a = (...x) => o.A(...x) & 0xff;
    o.x = (...x) => o.X(...x) & 0xff;
    o.under = (a, f) => {
      o.esp = u32(o.esp - 4 * a.length);
      a.forEach((v, i) => m.w32(u32(o.esp + 4 * i), v));
      try { return f(); } finally { o.esp = u32(o.esp + 4 * a.length); }
    };
    return o;
  }
  const regs = (R, v) => {
    const r0 = R.regs || {};
    return Object.assign({ eax: r0.eax ? u32(r0.eax) : 0, ebx: r0.ebx, ebp: r0.ebp, esi: r0.esi, edi: r0.edi }, v);
  };
  // the callee-saved registers pushed one after another below `a`
  const save = (R, a, ...names) => names.forEach((n, i) => saveReg(R, u32(a - 4 - 4 * i), n));

  // the exception record at E-4 .. E-0xc (fs:[0] while a TEB is there)
  const TEB = 0x0efe0000;
  function seh(R, E, handler) {
    const m = R.m;
    m.w32(u32(E - 4), NONE);
    m.w32(u32(E - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }
  // the locals by their distance from the esp S of the body
  function frame(m, S) {
    return {
      w: (o, v) => m.w32(u32(S + o), v), s: (o, v) => m.w16(u32(S + o), v), b: (o, v) => m.w8(u32(S + o), v),
      d: o => m.u32(u32(S + o)), uw: o => m.u16(u32(S + o)), at: o => u32(S + o),
    };
  }

  const NEW = 0x009740c0, DELETE = 0x009740b0, FREE = 0x00a3ff52, CREALLOC = 0x00a3ff4c, QSORT = 0x00a4010e, PART = 0x009824d0;
  const HEAP = 0x00eecc70, REALLOC = 0x00401050, NOROOM = 0x00973fe0;
  const GAME = 0x00d0d30c, SCREEN = 0x00d0d309;             // which parts (u8): the game's, the progress window's
  const YEAR = 0x00d54f9e, NODATE = 0x00ab53bc, NEXT_KIND = 0x00d5555f;
  const DB_COMPS = 0x00d54ee0, DB_PAST = 0x00d54f34;
  const NONE = 0xffffffff;
  const many = (m, all) => m.i32(u32(m.u32(all) + 8));

  // ---- the lists of days in the code --------------------------------------------------------------
  // These functions are nothing but calls of one or two others with fixed
  // numbers: `push esi`, `mov esi, ecx`, then for each call its arguments
  // pushed (the last first) and `mov ecx, esi` (not where ecx is still the
  // object), `pop esi`, `ret`. The numbers are read from the user's exe at
  // run time and not kept here. setExe(bytes) gives the exe in a web page.
  const YEAR1 = 0x007b4c60, DAY1 = 0x007b4d30, DAY2 = 0x007b4da0, KIND = 0x007f16f0;
  const TAKES = { [YEAR1]: 1, [DAY1]: 10, [DAY2]: 10, [KIND]: 5 };
  // behind vtable slot 0x88 of the competitions
  const DAYS = [0x007fe820, 0x007fee60, 0x0088a320, 0x0088a750, 0x0089d440, 0x0089d730, 0x0089de10, 0x008a02d0, 0x008a0630,
    0x008a09a0, 0x008a0ec0, 0x008a1330, 0x008a9bd0, 0x008aa0d0, 0x008aa4d0, 0x008aad70, 0x008ab1b0, 0x008ab720];
  // the other competitions' (a new game with other leagues; no recorded step
  // calls them: they are tested by calls made for it)
  const MORE = [0x00821640, 0x008237b0, 0x008293a0, 0x00829640, 0x008296e0, 0x0082d3d0, 0x00830ea0, 0x008311f0, 0x00836790, 0x00837eb0,
    0x00838230, 0x00839a70, 0x0083d000, 0x0083e7b0, 0x0083ea50, 0x008407c0, 0x00842580, 0x008427f0, 0x00852cb0, 0x00855330,
    0x00856ac0, 0x00856ce0, 0x00859550, 0x0085afb0, 0x0085b450, 0x0085edd0, 0x0085f210, 0x00860c30, 0x00860ca0, 0x00861100,
    0x008639d0, 0x00865040, 0x00867ea0, 0x00868260, 0x0086a220, 0x0086fdb0, 0x008749b0, 0x00876d50, 0x00876e10, 0x00877040,
    0x00877160, 0x008772b0, 0x00879970, 0x0087bcf0, 0x0087bd90, 0x0087bfb0, 0x0087e710, 0x00880180, 0x00880520, 0x00883730,
    0x00885ec0, 0x0088aa30, 0x00890960, 0x00890bd0, 0x008950a0, 0x008957f0, 0x008991a0, 0x00899540, 0x00899760, 0x0089bd20,
    0x008aaa20];
  const KINDS = 0x007f1ce0;
  let lists = null;
  function setExe(exe) {
    const GM = node ? require('./game-mem.js') : root.CMGameMem;
    const all = GM.peSections(exe), got = {};
    for (const fn of [KINDS, ...DAYS, ...MORE]) {
      const s = all.find(x => x.va <= fn && fn < x.va + x.bytes.length);
      if (!s) throw new Error('cm0304.exe: ' + hx(fn) + ' is not in a section');
      const b = v => s.bytes[v - s.va], rd = v => u32(b(v) | b(v + 1) << 8 | b(v + 2) << 16 | b(v + 3) << 24);
      const calls = [];
      let args = [], v = fn, self = true, saved = false;     // self: ecx is the object
      const odd = () => { throw new Error(hx(fn) + ': unexpected instruction at ' + hx(v)); };
      if (b(v++) !== 0x56) odd();                            // push esi
      for (;;) {
        const o = b(v);
        if (o === 0x6a) { args.unshift(u32(i8(b(v + 1)))); v += 2; }
        else if (o === 0x68) { args.unshift(rd(v + 1)); v += 5; }
        else if (o === 0x8b && b(v + 1) === 0xf1) { if (saved || !self) odd(); saved = true; v += 2; }       // mov esi, ecx
        else if (o === 0x8b && b(v + 1) === 0xce) { if (!saved) odd(); self = true; v += 2; }                // mov ecx, esi
        else if (o === 0xe8) {
          const to = u32(v + 5 + rd(v + 1));
          if (!saved || !self || TAKES[to] !== args.length) odd();
          calls.push([to, ...args]);
          args = []; self = false; v += 5;
        } else if (o === 0x5e && b(v + 1) === 0xc3) { if (args.length) odd(); break; }                       // pop esi; ret
        else odd();
      }
      got[fn] = calls;
    }
    lists = got;
  }
  function fixedNumbers() {
    if (lists === null) {
      if (!node) throw new Error(hx(KINDS) + ': its code is not set (setExe)');
      setExe(require('./game-mem.js').readExe());
    }
    return lists;
  }
  // each (thiscall on a competition): its first year, then its days one by
  // one; 007f1ce0 (thiscall on the friendlies' manager): the five kinds of
  // tours. The last call's eax
  for (const fn of [KINDS, ...DAYS, ...MORE]) {
    def(fn, 0, 'u32', (R, t) => {
      const E = R.sp;
      t = u32(t);
      save(R, E, 'esi');
      const c = caller(R, u32(E - 4), regs(R, { esi: t }));
      for (const [to, ...a] of fixedNumbers()[fn]) c.A(to, t, ...a);
      return c.r.eax;
    });
  }

  // ---- a day of a draw ----------------------------------------------------------------------------

  // 007b4c60 (thiscall, the object not read; a year; ret 4): 007cef80 of the
  // game's rules with it
  def(0x007b4c60, 1, 'u32', (R, _, year) => {
    const m = R.m, E = R.sp, c = caller(R, E, regs(R, { eax: m.u8(GAME) }));
    const part = c.A(PART, null, m.u8(GAME));
    return u32(withRegs(R, c.r, () => at(R, E, 0x007cef80, m.u32(u32(part + 8)), year)));
  });
  // 007b4d30 (thiscall on a competition; ten numbers; ret 0x28): a day of
  // its season (+0x8a, +0x89) put into the list; 007b4da0: of the season
  // the first two numbers say
  def(0x007b4d30, 10, 'u32', (R, t, ...a) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { eax: m.u8(GAME), esi: t }));
    const part = c.A(PART, null, m.u8(GAME));
    return c.A(0x007ce320, m.u32(u32(part + 8)), m.u16(u32(t + 0x8a)), m.u8(u32(t + 0x89)), ...a.slice(0, 5), t, ...a.slice(5));
  });
  def(0x007b4da0, 10, 'u32', (R, t, ...a) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { eax: m.u8(GAME), esi: t }));
    const part = c.A(PART, null, m.u8(GAME));
    return c.A(0x007ce320, m.u32(u32(part + 8)), ...a.slice(0, 7), t, ...a.slice(7), NONE, NONE);
  });
  // 007ce320 (thiscall on the game's rules; ret 0x34): a new day (0x18
  // bytes) for the list at +0x604: the season's year and number, the
  // time of day, how many days the date (weekday, day, month, year) is from
  // the first (+0x5f8), whose it is, and five more
  def(0x007ce320, 13, 'u32', (R, t, year, no_, time, wday, day, month, y, x, a9, a10, a11, a12, a13) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c), done = seh(R, E, 0x00a7aa18), date = u32(S + 8);
    t = u32(t);
    save(R, u32(E - 0x14), 'esi', 'edi');
    const c = caller(R, S, regs(R, { edi: t }));
    const o = c.r.esi = c.A(NEW, null, 0x18);
    m.w32(date, NODATE);
    c.r.eax = u32(y);
    c.A(0x009773e0, date, day, month, y, wday);
    m.w32(u32(E - 4), 0);
    m.w16(u32(o + 4), c.A(0x00975ee0, date, u32(t + 0x5f8)));
    m.w16(u32(o + 6), time);
    m.w16(o, year);
    m.w8(u32(o + 2), no_);
    m.w32(u32(o + 0x10), a10);
    m.w32(u32(o + 8), x);
    m.w32(u32(o + 0xc), a9);
    m.w8(u32(o + 0x16), a13);
    m.w8(u32(o + 0x14), a11);
    m.w8(u32(o + 0x15), a12);
    c.r.eax = lo(u32(a9), a12);
    const v = c.X(u32(t + 0x604), 4, o);
    done();
    return v;
  });

  // ---- the friendlies' tours ------------------------------------------------------------------------

  // 007f16f0 (thiscall on the friendlies' manager; time, weekday, day,
  // month, years after 2000; ret 0x14): the day a kind of tour is drawn, and
  // the kind's number (one byte) into the list at +0x38
  def(0x007f16f0, 5, 'u32', (R, t, time, wday, day, month, years) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { eax: m.u8(GAME), edi: t }), c = caller(R, u32(E - 8), r);
    r.esi = m.u32(u32(c.A(PART, null, m.u8(GAME)) + 8));
    c.A(0x007cef80, r.esi, 0x7d0);
    const y = u32(lo16(r.eax, i8(years)) + 0x7d0);
    c.A(0x007ce320, r.esi, 0x7d0, 1, time, wday, day, month, y, m.u32(t), u32(m.i8(NEXT_KIND)), NONE, 1, NONE, NONE);
    const o = c.A(NEW, null, 1);
    if (o !== 0) m.w8(o, m.u8(NEXT_KIND));
    c.X(u32(t + 0x38), 4, o);
    const n = m.u8(NEXT_KIND) + 1;
    m.w8(NEXT_KIND, n);
    return lo(r.eax, n);
  });
  // 007f3540 (thiscall on it): no tour yet, the five kinds, no date yet
  def(0x007f3540, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20), F = frame(m, S), done = seh(R, E, 0x00a7ccc8);
    t = u32(t);
    save(R, u32(E - 0x18), 'ebx', 'esi');
    const c = caller(R, S, regs(R, { ebx: 0, esi: t }));
    F.w(8, 0x00aeb9f0); F.w(0xc, 0); F.w(0x10, 0); F.w(0x1c, 0);
    m.w8(u32(t + 0x25), 0);
    m.w8(u32(t + 0x24), 0);
    const v = c.A(KINDS, t);
    m.w16(u32(t + 0x4c), 0);
    m.w16(u32(t + 0x4e), 0x76c);
    done();
    return v;
  });

  // ---- the past seasons -----------------------------------------------------------------------------

  // 0079d020 (a comparator of past seasons; Ghidra lists it nowhere): by
  // their competition, of one the older first
  def(0x0079d020, 2, 'u32', (R, _, a, b) => {
    const m = R.m, x = m.u32(u32(a)), y = m.u32(u32(b));
    const d = u32(m.u32(u32(x + 0x10)) - m.u32(u32(y + 0x10)));
    return d !== 0 ? d : u32(m.i16(u32(x + 0x14)) - m.i16(u32(y + 0x14)));
  });
  // 007d3170 (thiscall on the history files; a competition's number there,
  // -1 for a new one; a list of past seasons; ret 8): each of them behind
  // what the files have (007d2c90), and the competition's entry of the index
  // file written again
  def(0x007d3170, 2, 'none', (R, t, own, list) => {
    const m = R.m, E = R.sp, S = u32(E - 0x8a4), F = frame(m, S), done = seh(R, E, 0x00a7af17);
    t = u32(t); own = u32(own); list = u32(list);
    save(R, u32(E - 0x894), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, S, r);
    const idx = F.at(0x20), dat = F.at(0x45c), rec = F.at(0x10), STATE = 0x8a0;
    c.A(0x00401110, idx);
    r.ebx = 0;
    F.w(STATE, 0);
    c.A(0x00401110, dat);
    r.ebp = NONE;
    F.w(0x10, 0x00becc2c); F.w(0x14, NONE); F.w(0x18, NONE);
    // the file's type goes by value (at V, four words), the port takes V
    const V = u32(S - 0x1c), day = u32(t + 0x88);
    m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 1); m.w32(u32(S - 0xc), 5);
    m.w32(V, 0x00ab60ac);
    m.w32(u32(V + 4), m.u32(day)); m.w32(u32(V + 8), m.u32(u32(day + 4)));
    m.w16(u32(V + 0xc), m.u16(u32(day + 8)));
    F.w(0x1c, V);
    m.w32(u32(S - 0x20), u32(t + 0xc)); m.w32(u32(S - 0x24), t);
    F.b(STATE, 2);
    const sp = R.sp;
    R.sp = u32(S - 0x28);
    try { r.eax = u32(withRegs(R, r, () => R.call(0x009750a0, idx, t, u32(t + 0xc), V, 5, 1, 0))); } finally { R.sp = sp; }
    if ((r.eax & 0xff) === 0) {
      h('3211');                                                              // untested
      r.esi = 0x00ab5384;
      F.w(0x10, 0x00ab534c);
      F.w(0x45c, 0x00ab5384);
      F.b(STATE, 3);
      c.A(0x00975390, dat);
      F.w(0x45c, 0x00ab535c);
      F.w(0x20, 0x00ab5384);
      F.w(STATE, 4);
      c.A(0x00975390, idx);
      done();
      return r.eax;
    }
    if (body() && c.x(rec, 4, idx) !== 0) c.A(0x00975390, idx);
    F.b(STATE, 0);
    F.w(0x10, 0x00ab534c);
    c.A(0x00401170, dat);
    F.w(STATE, NONE);
    c.A(0x00401170, idx);
    done();
    return r.eax;

    // whether the entry is to be written
    function body() {
      r.edi = own;
      if (m.u32(own) === NONE) {
        const n = c.A(0x00975490, idx) | 0;
        m.w32(own, Math.trunc(n / 8));
        F.w(0x14, NONE); F.w(0x18, NONE);
        if (c.x(rec, 4, idx) === 0) return false;                             // untested
      } else {
        h('32a3');
        if (c.a(0x00975440, idx, u32(m.u32(own) << 3)) === 0) return false;   // untested
        if (c.x(rec, 8, idx) === 0) return false;                             // untested
      }
      if (c.a(0x00975440, idx, u32(c.A(0x00975490, idx) - 8)) === 0) return false; // untested
      r.edi = list;
      m.w32(u32(list + 0xc), m.u32(u32(list + 4)));
      for (;;) {
        const n = m.u32(u32(list + 0xc));
        if (n === 0) break;
        const x = m.u32(n);
        m.w32(u32(list + 0xc), m.u32(u32(n + 4)));
        if (x === 0) break;                                                   // untested
        c.A(0x007d2c90, t, own, x, rec);
      }
      return true;
    }
  });
  // 007d3c80 (thiscall on the game's rules): each competition's latest past
  // season is its last one (+0x10); the older ones go to the history files
  // (+0x33d8), competition by competition, and leave the list with those of
  // no competition; those left are numbered again
  def(0x007d3c80, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x48), F = frame(m, S), done = seh(R, E, 0x00a7afc0);
    t = u32(t);
    save(R, u32(E - 0x38), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: 0, ebp: 0 }), c = caller(R, S, r);
    // the numbers of those to leave it at +0x1c (its block +0x20, how many
    // +0x24, room for +0x28); a competition's past seasons at +0x2c; the
    // competition at +0x10
    F.w(0x14, t);
    F.w(0x30, 0); F.w(0x34, 0); F.w(0x38, 0); F.s(0x2c, 0);
    F.w(0x44, 0);
    F.w(0x10, 0); F.w(0x20, 0); F.w(0x24, 0); F.w(0x1c, 0x00c25c84); F.w(0x28, 0);
    const all = r.edi = m.u32(DB_PAST);
    F.b(0x44, 1);
    F.w(0x18, all);
    const get = i => c.X(m.u32(all), 0x24, i);
    r.esi = 0;
    for (let i = 0; i < many(m, all); r.esi = ++i) {
      const x = get(i), of = m.u32(u32(x + 0x10));
      if (of === 0) { h('3d14'); continue; }
      const last = m.u32(u32(of + 0x10));
      if (last === 0 || m.i16(u32(last + 0x14)) <= m.i16(u32(x + 0x14))) m.w32(u32(of + 0x10), x);
    }
    const L = m.u32(all);
    if (m.u32(u32(L + 4)) !== 0 && many(m, all) >= 2) c.A(QSORT, null, m.u32(u32(L + 4)), many(m, all), 4, 0x0079d020);
    const number = () => { r.esi = 0; for (let i = 0; i < many(m, all); r.esi = ++i) m.w32(u32(get(i) + 8), i); };
    number();
    // one that leaves it
    const out = i => {
      m.w32(u32(F.d(0x20) + 4 * F.d(0x24)), i);
      F.w(0x24, F.d(0x24) + 1);
    };
    const write = of => c.A(0x007d3170, u32(t + 0x33d8), u32(of + 0x14), F.at(0x2c));
    if (many(m, all) > 0) {
      r.ebp = m.u32(0x00ab51d8);
      for (let i = 0; i < many(m, all); r.ebx = ++i) {
        const x = r.esi = get(i), of = r.eax = m.u32(u32(x + 0x10));
        if (of === 0) {
          h('3d85');
          if (F.d(0x24) === F.d(0x28)) {
            const old = r.edi = F.d(0x20), cap = u32(F.d(0x28) + 0x32), size = r.esi = u32(4 * cap);
            F.w(0x28, cap);
            let p = c.A(CREALLOC, null, old, size);
            while (p === 0 && size !== 0) { c.A(NOROOM, HEAP); p = c.A(CREALLOC, null, old, size); } // untested
            r.edi = all;
            F.w(0x20, p);
          }
          out(i);
          continue;
        }
        if (m.u32(u32(of + 0x10)) === x) continue;
        const now = F.d(0x10);
        if (of !== now) {
          if (now !== 0) {
            h('3def');
            write(now);
            c.A(0x007d7530, F.at(0x2c));
          }
          r.eax = of;
          F.w(0x10, of);
        }
        c.A(0x007d1ca0, F.at(0x2c), x, 1);
        if (F.d(0x24) === F.d(0x28)) {
          h('3e34');
          F.w(0x28, F.d(0x28) + 0x32);
          F.w(0x20, c.A(REALLOC, HEAP, F.d(0x20), u32(F.d(0x28) * 4)));
        }
        out(i);
      }
      if (F.d(0x10) !== 0 && F.uw(0x2c) !== 0) { h('3e7f'); write(F.d(0x10)); }
      r.ebp = F.d(0x30);
      r.ebx = 0;
    }
    for (let i = (F.d(0x24) - 1) | 0; i >= 0; i--) {
      r.esi = i;
      const k = c.X(F.at(0x1c), 0x24, i);
      c.X(m.u32(all), 0x10, k, 1, 1);
    }
    number();
    r.esi = m.u32(0x00ab51dc);
    r.eax = F.d(0x20);
    F.w(0x1c, 0x00c25c84);
    if (F.d(0x20) !== 0) { c.A(FREE, null, F.d(0x20)); F.w(0x20, 0); }
    F.w(0x24, 0); F.w(0x28, 0); F.w(0x1c, 0x00ab5f20);
    F.w(0x44, NONE);
    for (let n = r.ebp; n !== 0; n = r.ebp = r.esi) {
      const x = m.u32(n);
      r.esi = m.u32(u32(n + 4));
      if (x !== 0) c.X(x, 0, 1);
      c.A(DELETE, null, n);
      F.w(0x30, r.esi);
    }
    done();
    return r.eax;
  });

  // ---- the functions above them -----------------------------------------------------------------------

  // 007d1fa0 (thiscall on the game's rules): each competition of the data
  // base that is in play (vf 0x1c) lists its days (vf 0x88); the days in
  // order; the year's (007d0b80)
  def(0x007d1fa0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'ebp', 'esi');
    const all = m.u32(DB_COMPS), r = regs(R, { ebx: all, ebp: t, esi: 0 }), c = caller(R, u32(E - 0xc), r);
    if (many(m, all) > 0) {
      save(R, u32(E - 0xc), 'edi');
      const own = r.edi;
      c.esp = u32(E - 0x10);
      for (let i = 0; i < many(m, all); r.esi = ++i) {
        const x = c.X(m.u32(all), 0x24, i);
        r.edi = x;
        if (c.x(x, 0x1c, 1) !== 0) c.X(x, 0x88);
      }
      r.edi = own;
      c.esp = u32(E - 0xc);
    }
    const buf = r.eax = m.u32(u32(t + 0x608)), n = m.i16(u32(t + 0x60c));
    if (buf !== 0 && n >= 2) c.A(QSORT, null, buf, u32(n), 4, 0x007ce570);
    return c.A(0x007d0b80, t, m.u16(YEAR));
  });
  // 007d53b0 (thiscall on the game's rules): the parts of a new game's
  // rules one after another, the progress told in between (00437ba0)
  def(0x007d53b0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { eax: m.u8(GAME), esi: t }), c = caller(R, u32(E - 0xc), r);
    const its = o => m.u32(u32(t + o));
    c.A(PART, null, m.u8(GAME));
    const win = r.edi = c.under([m.u8(GAME)], () => c.A(PART, null, m.u8(SCREEN)));
    const tell = () => c.A(0x00437ba0, win);
    tell();
    c.A(0x007d3c80, t);
    c.A(0x007da030, t, m.u16(YEAR));
    c.A(0x007f3540, its(0x5f0));
    c.A(0x007d1fa0, t);
    tell();
    tell();
    c.A(0x007f05b0, its(0x5dc));
    const nat = r.ebx = its(0x5e0);
    c.A(0x008b2e40, nat);
    c.A(0x008b31c0, nat);
    c.A(0x00820220, its(0x5e4));
    tell();
    c.A(0x007df790, its(0x5d4));
    c.A(0x007cdd70, its(0x5d8));
    const r0 = R.regs || {};                                 // (popped before the jump)
    Object.assign(r, { ebx: r0.ebx, esi: r0.esi, edi: r0.edi });
    return u32(withRegs(R, r, () => at(R, E, 0x0080e260, its(0x5ec))));
  });
  // 007af0a0 (thiscall on the rules' holder; the date; ret 4): the rules of
  // a new game, then each group of rules (the list at +0xc, how many +0x14)
  // brought to the date and, if it is in play (+0x14), started; the
  // calendar's lists; ready (+0x18)
  def(0x007af0a0, 1, 'u8', (R, t, date) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'edi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 8), r), n = () => m.i8(u32(t + 0x14)), I = u32(E - 4);
    c.A(0x007d53b0, m.u32(u32(t + 8)));
    r.eax = lo(r.eax, n());
    m.w8(I, 0);
    if (n() > 0) {
      const { ebx, ebp, esi } = r;
      save(R, u32(E - 8), 'ebx', 'ebp', 'esi');
      c.esp = u32(E - 0x14);
      r.ebx = u32(date); r.ebp = u32(t + 0xc);
      do {
        const g = r.esi = c.X(r.ebp, 0x24, m.u32(I));
        c.A(0x007a8400, g, date);
        if (m.u8(u32(g + 0x14)) !== 0) c.A(0x007aa2d0, g, date);
        m.w8(I, m.u8(I) + 1);
      } while (m.i8(I) < n());
      Object.assign(r, { ebx, ebp, esi });
      c.esp = u32(E - 8);
    }
    c.A(0x007dd540, c.A(0x007ce600, m.u32(u32(t + 8))));
    c.A(0x007fab00, c.A(0x007ce650, m.u32(u32(t + 8))));
    m.w8(u32(t + 0x18), 1);
    return lo(r.eax, 1);
  });

  const api = { PORTS: P, SPEC, HIT, setExe, fixedNumbers };
  if (node) module.exports = api;
  else root.CMGameNewN7 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
