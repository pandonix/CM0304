// W2C-N8: the new game's list of past hosts, the results its first season
// starts with, the posts of nations and clubs, and the loans (command 5, 0043e360(0), inside 007d53b0), ported from cm0304.exe
// 4.1.5 by the disassembly (docs/game-w2c.md, section 12).
//
// Conventions as in game-new-n9.js: a port is fn(R, ecx, ...stack arguments);
// E is its entry esp; callees are entered at the original's esp for the call
// with the callee-saved registers the original holds then (R.regs). Branches
// the recorded calls do not take are marked untested (h(...) labels: the
// block's address).
//
// 0089e560 and 007eecc0 are long lists of calls whose figures are operands of
// their own code. They are read from the user's exe at run time (tables), not
// kept here.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, withRegs, saveReg } = B;

  const u32 = v => v >>> 0;
  const i32 = v => v | 0;
  const i16 = v => (v << 16) >> 16;
  const i8 = v => (v << 24) >> 24;
  const lo = (r, b) => u32((r & ~0xff) | (b & 0xff));
  const lo16 = (r, w) => u32((r & ~0xffff) | (w & 0xffff));

  const P = {};
  const SPEC = {};
  const TEB = 0x0efe0000, NONE = 0xffffffff;
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const C = (R, sp, regs, addr, ecx, ...args) => withRegs(R, regs, () => at(R, u32(sp), addr, ecx, ...args));
  const V = (R, sp, regs, obj, slot, ...args) => withRegs(R, regs, () => vat(R, u32(sp), u32(obj), slot, ...args));

  // the branches taken (labels; read by src/test/game-new-n8.test.js)
  const HIT = new Set();
  const h = k => { HIT.add(k); };
  const hx = a => '0x' + (a >>> 0).toString(16).padStart(8, '0');
  // code nobody ported (a branch no recorded step takes)
  const no = a => { throw new Error(hx(a) + ' not ported'); };

  const eaxIn = R => (R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? u32(R.regs.eax) : 0);

  // One port's calls: o.esp is where the original's stack pointer is before
  // the pushes; r the registers it holds; r.eax is kept up to date. A / X:
  // a call by address / by vtable slot. under: arguments pushed
  // before another call is made for a later one.
  function caller(R, esp, r) {
    const m = R.m;
    const o = { r, esp };
    o.A = (addr, ecx, ...a) => (r.eax = u32(C(R, o.esp - 4 - 4 * a.length, r, addr, ecx, ...a)));
    o.X = (obj, slot, ...a) => (r.eax = u32(V(R, o.esp - 4 - 4 * a.length, r, obj, slot, ...a)));
    o.a = (...x) => o.A(...x) & 0xff;
    o.x = (...x) => o.X(...x) & 0xff;
    // f run with the arguments a (first argument first) already pushed
    o.under = (a, f) => {
      o.esp = u32(o.esp - 4 * a.length);
      a.forEach((v, i) => { if (v !== undefined) m.w32(u32(o.esp + 4 * i), v); });
      try { return f(); } finally { o.esp = u32(o.esp + 4 * a.length); }
    };
    return o;
  }
  const regs = (R, v) => {
    const r0 = R.regs || {};
    return Object.assign({ eax: eaxIn(R), ebx: r0.ebx, ebp: r0.ebp, esi: r0.esi, edi: r0.edi }, v);
  };

  // the exception record at E-4 .. E-0xc (fs:[0] while a TEB is there)
  function seh(R, E, handler) {
    const m = R.m;
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }

  // the callee-saved registers pushed one after another below `a`
  const save = (R, a, ...names) => names.forEach((n, i) => saveReg(R, u32(a - 4 - 4 * i), n));
  const u8 = v => v & 0xff;
  const u16 = v => v & 0xffff;
  // the locals by their distance from the esp S of the body: w / s / b store
  // a dword, a word, a byte; d / uw / sw / ub / sb read
  function frame(m, S) {
    return {
      w: (o, v) => m.w32(u32(S + o), v), s: (o, v) => m.w16(u32(S + o), v), b: (o, v) => m.w8(u32(S + o), v),
      d: o => m.u32(u32(S + o)), uw: o => m.u16(u32(S + o)), sw: o => m.i16(u32(S + o)),
      ub: o => m.u8(u32(S + o)), sb: o => m.i8(u32(S + o)), at: o => u32(S + o),
    };
  }

  const NEW = 0x009740c0, NEW2 = 0x0071d440, QSORT = 0x00a4010e, PART = 0x009824d0;
  const TODAY = 0x00d54f9c, YEAR = 0x00d54f9e, NODATE = 0x00ab53bc, REF = 0x00ae4b14;
  const CLUBS = 0x00d54ef4;
  // two days (a year without sign, a day with): below, equal, above 0
  const cmp16 = (y1, d1, y2, d2) => u16(y1) - u16(y2) || i16(d1) - i16(d2);

  // ---- the figures in the code ------------------------------------------------------------
  // The code from 007eecc0 and from 0089e560 is a straight run of calls with
  // immediate operands. decode() walks it and gives what each call gets: the
  // operands pushed since the last call (the last pushed first), null for a
  // pointer or an object.
  const TEXTS = { a: [0x0089e560, 0x008a0220], b: [0x007eecc0, 0x007f0396] };
  const texts = {};
  // the two ranges from an exe's bytes (a page has no copy/ to read)
  function setExe(exe) {
    const GM = node ? require('./game-mem.js') : root.CMGameMem;
    for (const [k, [lo_, hi]] of Object.entries(TEXTS)) {
      const s = GM.peSections(exe).find(x => x.va <= lo_ && hi <= x.va + x.bytes.length);
      if (!s) throw new Error('cm0304.exe: ' + hx(lo_) + ' is not in a section');
      texts[k] = s.bytes.slice(lo_ - s.va, hi - s.va);
    }
    made = {};
  }
  function text(k) {
    if (!texts[k]) {
      if (!node) throw new Error(hx(TEXTS[k][0]) + ': its code is not set (setExe)');
      setExe(require('./game-mem.js').readExe());
    }
    const b = texts[k], base = TEXTS[k][0];
    return { base, u8: a => b[a - base], u32: a => u32(b[a - base] | b[a - base + 1] << 8 | b[a - base + 2] << 16 | b[a - base + 3] << 24) };
  }
  // the lengths of the instructions passed over, by their first bytes
  const PASS = [
    [[0x8b, 0xce], 2], [[0x8b, 0xc8], 2], [[0x8b, 0xcf], 2], [[0x8b, 0x06], 2], [[0x8b, 0x16], 2],         // mov between registers, a vftable
    [[0x8b, 0x0d], 6],                                                                                      // mov ecx, [global]
    [[0x8b, 0x44, 0x24], 4], [[0x8b, 0x4c, 0x24], 4], [[0x8b, 0x7c, 0x24], 4], [[0x8b, 0x74, 0x24], 4],     // mov r, [esp + n]
    [[0x89, 0x44, 0x24], 4], [[0x89, 0x7c, 0x24], 4], [[0x89, 0x6c, 0x24], 4], [[0x88, 0x5c, 0x24], 4],     // mov [esp + n], r
    [[0x89, 0x5c, 0x24], 4],
    [[0x8d, 0x44, 0x24], 4], [[0x8d, 0x4c, 0x24], 4], [[0x8d, 0x54, 0x24], 4],                              // lea r, [esp + n]
    [[0xc7, 0x44, 0x24], 8], [[0x83, 0xc4], 3], [[0x3b, 0xc5], 2], [[0x74], 2],                             // mov [esp + n], imm; add esp; cmp; je
    [[0xbb], 5],                                                                                            // mov ebx, 1
  ];
  function decode(k, from, until, regs_, call) {
    const c = text(k);
    let args = [];
    for (let a = from; a !== until;) {
      const op = c.u8(a);
      if (op === 0x6a) { args.unshift(i8(c.u8(a + 1))); a += 2; continue; }
      if (op === 0x68) { args.unshift(i32(c.u32(a + 1))); a += 5; continue; }
      if (op >= 0x50 && op <= 0x57) { args.unshift(op in regs_ ? regs_[op] : null); a += 1; continue; }
      if (op === 0xe9) { a = u32(a + 5 + c.u32(a + 1)); continue; }
      if (op === 0xeb) { a = u32(a + 2 + i8(c.u8(a + 1))); continue; }
      if (op === 0xe8) { call(u32(a + 5 + c.u32(a + 1)), args); args = []; a += 5; continue; }
      if (op === 0xff && (c.u8(a + 1) === 0x50 || c.u8(a + 1) === 0x52)) { call(0, args); args = []; a += 3; continue; }
      const p = PASS.find(([b]) => b.every((v, i) => c.u8(a + i) === v));
      if (!p) throw new Error(hx(a) + ': an instruction decode() does not know');
      a += p[1];
    }
  }
  let made = {};
  // 0089e560: for each of the ten groups the operands of its calls of 007e5aa0
  function results() {
    if (made.results) return made.results;
    const c = text('a'), out = [];
    for (let g = 0; g < 10; g++) {
      const l = [];
      decode('a', c.u32(0x008a01f8 + 4 * g), 0x008a01f3, {}, (to, args) => {
        if (to !== 0x007e5aa0 || args.length !== 9) throw new Error('0089e560: not the calls expected');
        l.push(args);
      });
      out.push(l);
    }
    return (made.results = out);
  }
  // 007eecc0: the entries of its first part { ids, kind, from, to }, then the
  // objects { args, refs: [{ ids, year }] }
  function past() {
    if (made.past) return made.past;
    const entries = [], objects = [];
    let ids = [], cur = null;
    // (ebx is 1 there, ebp 0; the first push of ebp is an operand too)
    decode('b', 0x007eeceb, 0x007f031b, { 0x53: 1, 0x55: 0 }, (to, args) => {
      switch (to) {
        case 0x00418180: ids.push(args[0]); break;
        case 0x007ee030: entries.push({ ids, kind: args[0], from: args[2], to: args[3] }); ids = []; break;
        case NEW: cur = { args: null, refs: [] }; break;
        case 0x007eec00: cur.args = args; break;
        case 0x007edf40: cur.refs.push({ ids, year: args[0] }); ids = []; break;
        case 0: objects.push(cur); cur = null; break;
        default: throw new Error('007eecc0: a call of ' + hx(to) + ' not expected');
      }
    });
    return (made.past = { entries, objects });
  }

  // ---- the first results ----------------------------------------------------------------------

  // 007e5aa0 (thiscall on a stage; its round, the time, day, month, year, the
  // two sides' ids, the goals of each, 0xff for none; ret 0x24): a pair for
  // that day, played already when the day is before the first one
  def(0x007e5aa0, 9, 'u32', (R, t, round, time, day, month, year, ida, idb, ga, gb) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28), done = seh(R, E, 0x00a7bf8c);
    const FLAG = 0x00d55530, FIRST = 0x00d5552c;
    t = u32(t);
    try {
      save(R, u32(E - 0x18), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { edi: t }), c = caller(R, S, r), F = frame(m, S);
      if ((m.u8(FLAG) & 1) === 0) {
        h('5ac7');
        m.w32(FLAG, m.u32(FLAG) | 1);
        F.w(0x24, 0);
        m.w32(FIRST, c.A(PART, null, m.u8(0x00d0d309)));
        F.w(0x24, NONE);
      }
      c.A(0x00436900, F.at(0x10), time, day, month, year, 0);
      F.w(0x24, 1);
      const a = r.ebp = c.X(m.u32(u32(t + 0x10)), 0x94, ida);
      const b = c.X(m.u32(u32(t + 0x10)), 0x94, idb);
      r.ebx = b;
      if (a === 0 || b === 0) { h('5c3a'); return r.eax; }                       // untested
      const now = c.A(0x004357a0, m.u32(FIRST));
      const past_ = cmp16(m.u16(u32(now + 6)), m.u16(u32(now + 4)), F.uw(0x16), F.uw(0x14)) > 0;
      let p;
      if (past_ && u8(ga) !== 0xff && u8(gb) !== 0xff) {
        h('5b87');
        p = c.A(NEW, null, 0x74);
        F.w(0x3c, p);
        F.b(0x24, 2);
        if (p !== 0) p = c.A(0x005ea110, p);
      } else {
        h(past_ ? '5ba7:none' : '5ba7');
        p = c.A(NEW, null, 0x64);
        F.w(0x3c, p);
        F.b(0x24, 3);
        if (p !== 0) p = c.A(0x007b24f0, p);
      }
      r.esi = p;
      F.b(0x24, 1);
      c.A(0x007e2900, m.u32(u32(t + 0x10)), p);
      m.w16(u32(p + 0x2a), F.uw(0x16));
      m.w16(u32(p + 0x28), F.uw(0x14));
      m.w8(u32(p + 0x2c), F.ub(0x18));
      m.w8(u32(p + 0x4a), round);
      m.w32(u32(p + 0x10), m.u32(a));
      m.w32(u32(p + 0x18), m.u32(b));
      c.under([p, 1], () => c.A(0x008b24f0, null));
      c.A(0x008b41e0, r.eax, p, 1);
      if (c.x(p, 0) !== 0) {
        h('5c1d');
        m.w8(u32(p + 0x6e), gb);
        m.w8(u32(p + 0x68), ga);
        c.A(0x007b1a80, p);
      }
      c.X(t, 4, p);
      return r.eax;
    } finally { done(); }
  });
  // 0089e560 (thiscall on a competition; its group, the group's stage; ret 8):
  // in the first season, the pairs of that group with their results so far
  def(0x0089e560, 2, 'u32', (R, t, group, stage) => {
    const m = R.m, E = R.sp;
    if (m.u16(u32(t + 0x7c)) !== 0x7d2) { h('01f4'); return eaxIn(R); }           // untested
    const g = m.i8(u32(group + 8));
    if (u32(g) > 9) { h('01f4:9'); return u32(g); }                             // untested
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: u32(stage), eax: u32(g) }));
    for (const a of results()[g]) c.A(0x007e5aa0, u32(stage), ...a);
    return c.r.eax;
  });

  // ---- the jobs of a club ---------------------------------------------------------------------------

  // 00820220: the posts of each nation (by the bits its team's settings have:
  // +0x9c, vf 0x20, +0x28, +0x30) and of each club
  def(0x00820220, 0, 'u32', (R) => {
    const m = R.m, E = R.sp;
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const nations = m.u32(0x00d54edc), clubs = m.u32(CLUBS);
    const r = regs(R, { ebx: nations, ebp: clubs, edi: 0 }), c = caller(R, u32(E - 0x10), r);
    const list = q => m.u32(q), size = q => m.i32(u32(list(q) + 8));
    r.eax = size(nations);
    for (let i = 0; i < size(nations); i++) {
      r.edi = i;
      const n = r.esi = c.X(list(nations), 0x24, i);
      const its = () => c.X(m.u32(u32(n + 0x9c)), 0x20, 1);
      if (m.u32(u32(n + 0x9c)) === 0 || its() === 0 || m.u8(u32(its() + 0x14)) === 0) continue;
      if (c.X(n, 8) === 0x00770855) { h('0290'); continue; }
      for (const [bit, post] of [[1, 1], [4, 3], [8, 0xb], [0x40, 0x12], [0x10, 0xa], [0x20, 0xc]])
        if ((m.u8(m.u32(u32(m.u32(u32(its() + 0x28)) + 0x30))) & bit) !== 0) { h('0220:' + bit); c.A(0x00753300, n, post); }
    }
    r.esi = 0;
    for (let i = 0; i < size(clubs); i++) {
      r.esi = i;
      const b = r.edi = c.X(list(clubs), 0x24, i);
      if (c.a(0x0075b980, b) !== 0) { h('0391'); c.A(0x00753300, b, 9); }
      c.A(0x00753300, b, 0xa);
    }
    return u32(size(clubs));
  });
  // 0075b980 (thiscall on a club): whether its nation (+0x8c) is not 0xe and
  // it is not club 0x314
  def(0x0075b980, 0, 'u8', (R, t) => {
    const m = R.m;
    save(R, R.sp, 'esi');
    const r = regs(R, { esi: u32(t) }), c = caller(R, u32(R.sp - 4), r), n = m.u32(u32(t + 0x8c));
    if (n === 0) { h('b98d'); return lo(r.eax, 0); }
    if (c.X(n, 8) === 0xe) { h('b98d:e'); return lo(r.eax, 0); }
    const own = c.X(t, 8) === 0x314;
    if (own) h('b9a7');
    return lo(r.eax, own ? 0 : 1);
  });
  // 00753300 (thiscall on a nation or a club; a post; ret 4): that post made,
  // unless it is there; 1 when made
  def(0x00753300, 1, 'u8', (R, t, post) => {
    const m = R.m, E = R.sp, X10 = u32(E - 0x10), done = seh(R, E, 0x00a762f4);
    t = u32(t);
    try {
      m.w32(X10, t);
      save(R, X10, 'ebx', 'ebp', 'esi');
      const { edi } = R.regs || {};
      const r = regs(R, { esi: t, ebx: 0, ebp: 0 }), c = caller(R, u32(E - 0x1c), r);
      const n = () => m.i8(u32(t + 0x60)), posts = u32(t + 0x58);
      if (!(c.x(t, 0x18) !== 0 && c.x(t, 0x1c) !== 0) && n() >= 3) { h('3339'); return lo(r.eax, 0); }
      if (edi !== undefined && edi !== null) m.w32(u32(E - 0x20), edi);
      c.esp = u32(E - 0x20);
      r.edi = u32(post);
      if (c.A(0x00752b10, t, post) !== 0) { h('3360'); return lo(r.eax, 0); }
      if (u32(post) === 1 && c.A(0x00752b10, t, 3) !== 0) { h('3360:3'); return lo(r.eax, 0); }   // untested
      let p;
      if (c.x(t, 0x18) !== 0) {
        h('3394');
        p = c.A(NEW2, null, 0xd0);
        m.w32(X10, p); m.w32(u32(E - 4), 0);
        if (p !== 0) p = c.A(0x00752240, p);
      } else {
        h('33b6');
        p = c.A(NEW2, null, 0xe8);
        m.w32(X10, p); m.w32(u32(E - 4), 1);
        if (p !== 0) p = c.A(0x0078c840, p);
      }
      r.edi = p;
      m.w32(u32(E - 4), NONE);
      if (p === 0) return lo(r.eax, 0);                                          // (no memory left)
      let who = 0, two = false;
      if (n() > 1) {
        const second = r.ebx = c.X(posts, 0x24, 1);
        const first = c.A(0x0074f9c0, n() > 0 ? c.X(posts, 0x24, 0) : 0);
        m.w32(X10, first);
        two = c.A(0x0074f9c0, second) !== m.u32(X10);
        if (two) { h('3434'); c.A(0x004027d0, t, 1); who = r.ebp = c.A(0x0074f9c0, r.eax); } else h('3448');
      }
      if (!two) {
        const e = c.A(0x00753150, t, 0x17, X10);                               // (the byte of the place; above it what is there)
        if (e !== 0) { h('345a'); who = r.ebp = m.u32(u32(e + 4)); c.A(0x007530d0, t, m.u32(X10)); }
      }
      c.A(0x0074ea10, p, t, m.u32(u32(E + 4)), 1, who);
      c.X(posts, 4, p);
      m.w32(u32(p + 8), c.X(m.u32(m.u32(0x00d54f2c)), 4, p));
      return lo(r.eax, 1);
    } finally { done(); }
  });
  // 00753150 (thiscall on a nation or a club; a kind, where its place goes;
  // ret 8): the first of its list +0x64 of that kind, 0 for none
  def(0x00753150, 2, 'u32', (R, t, kind, to) => {
    const m = R.m, E = R.sp, L = u32(t + 0x64);
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    m.w8(u32(E - 4), 0);
    const r = regs(R, { ebp: t }), c = caller(R, u32(E - 0x14), r);
    r.ebx = lo(r.ebx, 0);
    for (let i = 0; i < m.i8(u32(t + 0x6c)); i++) {
      r.esi = L;
      r.ebx = lo(r.ebx, i);
      m.w8(u32(E - 4), i);
      const k = r.edi = m.u32(u32(E - 4));                                      // (above the byte: of the address)
      if (m.u8(c.X(L, 0x1c, k)) !== u8(kind)) continue;
      h('3192');
      if (u32(to) !== 0) m.w8(u32(to), i);
      return c.X(L, 0x1c, k);
    }
    m.w8(u32(E - 4), Math.max(0, m.i8(u32(t + 0x6c))));
    return 0;
  });
  // 0074ea10 (thiscall on a new post; whose, what, a byte, whose agreement;
  // ret 0x10)
  def(0x0074ea10, 4, 'u32', (R, t, of, post, b, who) => {
    const m = R.m, E = R.sp, w = (o, v) => m.w32(u32(t + o), v), NEXT = 0x00d54f70;
    t = u32(t); of = u32(of);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    if (u32(post) === 0) {
      h('ea24');                                                               // untested
      w(4, caller(R, u32(E - 0x10), regs(R, { ebx: 0, ebp: 0, esi: t, edi: of })).X(of, 8));
    } else { const v = m.u32(NEXT); m.w32(NEXT, v + 1); w(4, v); }
    w(0x1c, of); w(0x20, post);
    w(0x28, m.u32(0x00ab62b8)); w(0x2c, m.u32(0x00ab62bc));
    for (const o of [0x30, 0x40, 0x38, 0x34, 0x4c, 0x88, 0x90, 0xa0]) w(o, 0);
    for (const o of [0x3c, 0x8c, 0x94]) m.w8(u32(t + o), 0);
    m.w16(u32(t + 0xba), 0);
    m.w8(u32(t + 0x24), m.u8(u32(of + 0x10)));
    m.w8(u32(t + 0x25), b);
    w(0x44, who);
    m.w16(u32(t + 0x48), 0x64);
    w(0x9c, NONE);
    m.w16(u32(t + 0xb8), 0x2710);
    return u32(who);
  });

  // ---- the hosts and winners of the past ---------------------------------------------------------------

  // the club or clubs of a record at p (its +8: two of them, +0x14 a byte)
  // copied from the one at q
  const copyRef = (m, p, q) => {
    m.w32(u32(p + 0xc), m.u32(u32(q + 4)));
    m.w32(u32(p + 0x10), m.u32(u32(q + 8)));
    m.w8(u32(p + 0x14), m.u8(u32(q + 0xc)));
  };
  const newRef = (R, c, size, vt) => {
    const m = R.m, p = c.A(NEW, null, size);
    if (p === 0) no(0x007edf6c);                                               // (no memory left)
    m.w32(p, vt); m.w32(u32(p + 8), REF);
    return p;
  };
  // 007edf40 (thiscall on a contest; a year, who; ret 8): added to its list +4
  def(0x007edf40, 2, 'u32', (R, t, year, who) => {
    const m = R.m;
    save(R, R.sp, 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: u32(t) })), p = newRef(R, c, 0x18, 0x00c26ffc);
    m.w16(u32(p + 4), year);
    copyRef(m, p, who);
    m.w8(u32(p + 0x14), m.u8(u32(t + 0x1a)));
    return c.X(u32(t + 4), 4, p);
  });
  // 007ee030 (thiscall on the list of contests; a kind, who, two years; ret
  // 0x10): added to its list +0x10
  def(0x007ee030, 4, 'u32', (R, t, kind, who, from, to) => {
    const m = R.m;
    save(R, R.sp, 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: u32(t) })), p = newRef(R, c, 0x1c, 0x00c26fec);
    m.w8(u32(p + 4), kind);
    copyRef(m, p, who);
    m.w16(u32(p + 0x1a), to);
    m.w16(u32(p + 0x18), from);
    return c.X(u32(t + 0x10), 4, p);
  });
  // 007eec00 (thiscall on a new contest; its competition's id, the year of the
  // last, the years between two, a byte, the day, the month, a byte; ret 0x1c)
  def(0x007eec00, 7, 'u32', (R, t, id, last, every, b, day, month, b2) => {
    const m = R.m, E = R.sp, D = u32(E - 0x14), done = seh(R, E, 0x00a7c633);
    t = u32(t);
    try {
      save(R, u32(E - 0x18), 'esi');
      m.w32(u32(E - 0x18), t);
      const c = caller(R, u32(E - 0x1c), regs(R, { esi: t }));
      m.w32(t, 0x00c270d0);
      m.w32(u32(t + 8), 0);
      m.w8(u32(t + 0xc), 0);
      m.w32(u32(t + 4), 0x00c270a0);
      m.w32(u32(E - 4), 1);
      const comp = c.A(0x00404230, m.u32(0x00d54ee0), id);
      m.w16(u32(t + 0x14), last);
      m.w8(u32(t + 0x16), every);
      m.w32(u32(t + 0x10), comp);
      m.w8(u32(t + 0x17), b);
      m.w32(D, NODATE);
      c.A(0x009773e0, D, day, month, 0x7d0, 0);
      m.w8(u32(t + 0x1a), b2);
      m.w16(u32(t + 0x18), m.u16(u32(D + 4)));
      return t;
    } finally { done(); }
  });
  // 007ee0a0 (cdecl, what qsort asks; Ghidra does not list it): contests by
  // their day of the year
  def(0x007ee0a0, 2, 'u32', (R, _, a, b) => u32(R.m.i16(u32(R.m.u32(u32(a)) + 0x18)) - R.m.i16(u32(R.m.u32(u32(b)) + 0x18))));
  // 007eecc0 (thiscall on the list of contests): who may not host, the
  // contests with their past hosts, by their day; the next one (+0x20)
  def(0x007eecc0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x30), done = seh(R, E, 0x00a7caf9);
    t = u32(t);
    try {
      save(R, u32(E - 0x20), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { esi: t, ebx: 1, ebp: 0, edi: REF }), c = caller(R, S, r), F = frame(m, S);
      const { entries, objects } = past();
      let state = 0;
      const next = () => F.w(0x2c, state++);
      // one or two clubs by their ids, at S + 0x14
      const who = ids => {
        next();
        F.w(0x14, REF);
        const one = c.A(0x00418180, m.u32(CLUBS), ids[0]);
        F.w(0x18, one);
        F.w(0x1c, ids.length > 1 ? c.A(0x00418180, m.u32(CLUBS), ids[1]) : 0);
        F.b(0x20, 1);
        next();
        return F.at(0x14);
      };
      for (const e of entries) { const w = who(e.ids); c.A(0x007ee030, t, e.kind, w, e.from, e.to); }
      for (const [i, o] of objects.entries()) {
        F.w(0x2c, NONE);
        const p = c.A(NEW, null, 0x1c);
        F.w(0x10, p);
        next();
        if (p === 0) no(0x007efb55);                                           // (no memory left)
        F.w(0x10, c.A(0x007eec00, p, ...o.args));
        o.refs.forEach((e, k) => {
          const w = who(e.ids);
          if (i === objects.length - 1 && k === o.refs.length - 1) r.edi = F.d(0x10);
          c.A(0x007edf40, F.d(0x10), e.year, w);
        });
        F.w(0x2c, NONE);
        c.X(t, 4, F.d(0x10));
      }
      const list = m.u32(u32(t + 4)), n = () => m.i16(u32(t + 8));
      if (list !== 0 && n() >= 2) c.A(QSORT, null, list, n(), 4, 0x007ee0a0);
      for (let i = 0; i < n(); i++) {
        r.edi = i;
        const day = m.i16(u32(c.X(t, 0x24, i) + 0x18));
        r.eax = lo16(r.eax, day);
        if (day > m.i16(TODAY)) { m.w16(u32(t + 0x20), i); return r.eax; }
      }
      h('036c');                                                               // untested
      return r.eax;
    } finally { done(); }
  });
  // 007f05b0: goes on in 007eecc0
  def(0x007f05b0, 0, 'u32', (R, t) => u32(at(R, R.sp, 0x007eecc0, t)));

  // ---- the staff with a history and the clubs' two dates -----------------------------------------------

  // 008b2630 (cdecl, what qsort asks; Ghidra does not list it): pairs by
  // their number (+8's address), the one that has the post first, then by +0x28
  def(0x008b2630, 2, 'u32', (R, _, pa, pb) => {
    const m = R.m, E = R.sp, a = m.u32(u32(pa)), b = m.u32(u32(pb));
    save(R, E, 'esi', 'edi');
    const x = m.u32(u32(a + 8)), y = m.u32(u32(b + 8));
    if (x !== y) return u32(x - y);
    const p = m.u32(u32(a + 4)), q = m.u32(u32(b + 4));
    const d = (m.u32(u32(y + 0xc0)) === q ? 1 : 0) - (m.u32(u32(x + 0xc0)) === p ? 1 : 0);
    return u32(d || m.u32(u32(q + 0x28)) - m.u32(u32(p + 0x28)));
  });
  // 008b2e40 (thiscall on a list): the people of 00d54f20 for whom 007935a0
  // gives something, with it, sorted
  def(0x008b2e40, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x24), done = seh(R, E, 0x00a85fc3);
    t = u32(t);
    try {
      const all = m.u32(0x00d54f20), n = () => m.i32(u32(m.u32(all) + 8));
      save(R, u32(E - 0x14), 'ebx', 'ebp');
      m.w32(u32(E - 0x14), t);
      const back = regs(R), r = regs(R, { ebx: all }), c = caller(R, S, r);
      r.eax = u32(n());
      if (n() > 0) save(R, u32(E - 0x1c), 'esi', 'edi');
      for (let i = 0; i < n(); i++) {
        r.ebp = i;
        const x = r.edi = c.X(m.u32(all), 0x24, i);
        if (c.A(0x007935a0, x) === 0) continue;
        const p = r.esi = c.A(NEW, null, 0xc);
        m.w32(u32(E - 0x10), p);
        m.w32(u32(E - 4), 0);
        if (p !== 0) {
          m.w8(u32(E - 4), 1);
          m.w32(p, 0x00c40e68);
          m.w32(u32(p + 4), x);
          m.w32(u32(p + 8), c.A(0x007935a0, x));
        }
        m.w32(u32(E - 4), NONE);
        if (p !== 0) c.X(t, 4, p);
      }
      const list = m.u32(u32(t + 4)), k = m.i32(u32(t + 8));
      const d = caller(R, u32(E - 0x14), Object.assign(back, { eax: list }));
      if (list !== 0 && k >= 2) d.A(QSORT, null, list, u32(k), 4, 0x008b2630);
      return d.r.eax;
    } finally { done(); }
  });
  // whether the day at e + o is after today
  const later = (m, e, o) => cmp16(m.u16(u32(e + o + 2)), m.u16(u32(e + o)), m.u16(YEAR), m.u16(TODAY)) > 0;
  // 008b30c0 (thiscall on the loans): the first day after today (+0x14, +0x16)
  // on which one of 00d54f24 begins (+0x1c) or ends (+0x24)
  def(0x008b30c0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, all = m.u32(0x00d54f24), n = () => m.i32(u32(m.u32(all) + 8));
    t = u32(t);
    save(R, E, 'ebp', 'esi', 'edi');
    m.w16(u32(t + 0x14), 1);
    m.w16(u32(t + 0x16), 0x1388);
    if (n() > 0) save(R, u32(E - 0xc), 'ebx');
    const r = regs(R, { ebp: all, esi: t }), c = caller(R, u32(E - 0x10), r);
    for (let i = 0; i < n(); i++) {
      r.edi = i;
      r.ebx = lo16(r.ebx, m.u16(YEAR));
      const e = c.X(m.u32(all), 0x24, i);
      for (const o of [0x1c, 0x24]) {
        const y = m.u16(u32(e + o + 2)), d = m.u16(u32(e + o));
        if (cmp16(y, d, m.u16(u32(t + 0x16)), m.u16(u32(t + 0x14))) >= 0 || !later(m, e, o)) continue;
        h('30c0:' + o);
        m.w16(u32(t + 0x16), y);
        m.w16(u32(t + 0x14), d);
      }
    }
    return u32(n());
  });
  // 008b31c0 (thiscall on the loans): the marks (+0x38: 8 to come, 4 under
  // way) of the people of 00d54f24, then the first day of 008b30c0
  def(0x008b31c0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, all = m.u32(0x00d54f24), n = () => m.i32(u32(m.u32(all) + 8));
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebp', 'edi');
    const back = regs(R), r = regs(R, { ebp: all }), c = caller(R, u32(E - 0x14), r);
    if (n() > 0) { save(R, u32(E - 0xc), 'ebx', 'esi'); r.ebx = lo(r.ebx, 0xf7); }
    for (let i = 0; i < n(); i++) {
      r.edi = i;
      const e = c.X(m.u32(all), 0x24, i), f = u32(m.u32(u32(e + 0x10)) + 0x38);
      const put = (off, on) => m.w8(f, (m.u8(f) & ~off) | on);
      if (m.u16(u32(e + 0x1e)) <= m.u16(YEAR)) r.esi = lo16(r.esi, m.u16(TODAY));
      if (later(m, e, 0x1c)) { h('3213'); put(4, 8); }
      else if (later(m, e, 0x24)) { h('327e'); put(8, 4); }
      else if (m.u8(u32(e + 0x2c)) === 1) {
        h('3247');
        put(8, 4);
        if (m.u32(u32(e + 0xc)) !== 0) { h('325a'); c.A(0x008b2b10, t, m.u32(u32(e + 0xc)), m.u32(u32(e + 0x10)), m.u32(u32(e + 0x14))); }   // untested
      } else { h('326e'); put(0xc, 0); }
    }
    r.ebx = back.ebx; r.esi = back.esi;
    if (n() <= 0) r.edi = 0; else r.edi = n();
    c.esp = u32(E - 0xc);
    c.A(0x008b30c0, t);
    if (m.u16(YEAR) !== 0x7d3) { h('32d2'); return r.eax; }                       // untested
    r.edi = back.edi; r.ebp = back.ebp;
    c.esp = u32(E - 4);
    const p = c.A(0x00547fb0, m.u32(0x00d54f20), 0x000190f6);
    if (p !== 0) { h('32cb'); m.w32(u32(p + 0x2c), m.u32(u32(p + 0x2c)) + 0x5b9); }
    return r.eax;
  });

  const api = { PORTS: P, SPEC, HIT, setExe, results, past };
  if (node) module.exports = api;
  else root.CMGameNewN8 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
