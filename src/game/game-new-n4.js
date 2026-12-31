// W2C-N4: a new game's competitions told apart by their names (00406560 and
// under it: the kind and the age group of each club competition, the club,
// team or nation it belongs to, the competitions added for some clubs'
// teams), and the ready-made tactics (006a8590, 006a7de0), ported from
// cm0304.exe 4.1.5 by the disassembly (docs/game-w2c.md, section 17).
//
// Conventions as in game-new-n2.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's esp
// for the call with the callee-saved registers the original holds then
// (R.regs). Locals are kept where the original has them. Branches the
// recorded calls do not take are marked untested (h(...) labels: the block's
// address). The texts looked for are named by their address only.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const ST = node ? require('../core/start.js') : root.CMStart;
  const { at, vat, saveReg, withRegs } = B;

  const u32 = v => v >>> 0;
  const i32 = v => v | 0;
  const i16 = v => (v << 16) >> 16;
  const i8 = v => (v << 24) >> 24;
  const lo = (r, b) => u32((r & ~0xff) | (b & 0xff));
  const lo16 = (r, w) => u32((r & ~0xffff) | (w & 0xffff));
  // signed division toward zero (idiv, and the multiply-and-shift forms)
  const div = (a, n) => Math.trunc((a | 0) / n) | 0;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  // __RTDynamicCast (00a40114) and the functions that do nothing but cast:
  // what the cast leaves below its entry (see game-day-s10.js)
  const TEB = 0x0efe0000, NONE = 0xffffffff;
  const CASTS = new Set([0x00722010, 0x00722030, 0x00722050, 0x007220d0]);
  function cast(R, t, x, got) {
    const m = R.m;
    if (x === 0 || !m.segments.some(g => g.base === TEB)) return;
    m.w32(u32(t - 8), NONE);
    m.w32(u32(t - 0xc), 0x7c380f78);
    m.w32(u32(t - 0x10), 0x7c34240d);
    m.w32(u32(t - 0x14), m.u32(TEB));
    m.w32(u32(t - 0x1c), u32(t - 0x54));
    m.w32(u32(t - 0x24), got);
  }
  // the virtual base of x at the k-th entry of its table: x + 4 + [[x+4] + k]
  const vb = (m, x, k = 4) => u32(x + 4 + m.u32(u32(m.u32(u32(x + 4)) + k)));

  // the branches taken (labels; read by src/test/game-new-n4.test.js)
  const HIT = new Set();
  const h = k => { HIT.add(k); };
  const hx = a => '0x' + (a >>> 0).toString(16).padStart(8, '0');
  // code nobody ported (a branch no recorded step takes)
  const no = a => { throw new Error(hx(a) + ' not ported'); };

  const RAND = 0x00982790, RNG = 0x00eee510, NEW = 0x009740c0, DELETE = 0x009740b0, FREE = 0x00a3ff52, QSORT = 0x00a4010e;
  const COMPS = 0x00d54ed4, CLUBS = 0x00d54ef4, TEAMS = 0x00d54ee0, NATIONS = 0x00d54ee4, DATE_VT = 0x00ab53bc, DB = 0x00d54ec8;
  const STR = 0x00ab53f8, EMPTY = 0x00ab6849;
  const SEARCH = 0x0097c380, NEW_TEXT = 0x0097cd70, DROP = 0x0097acb0, DROP2 = 0x00401290, COPY = 0x0097ab00, TEXT0 = 0x0097ac30;
  const POOL_NEW = 0x0071d440, POOL_DELETE = 0x0071d2d0, REALLOC = 0x00401050, HEAP = 0x00eecc70;

  // f run with the register shadow of one port: r (the registers it holds,
  // changed in place) and c (its calls: o.esp is where the original's stack
  // pointer is before the pushes; r.eax is kept up to date). A / X: a call
  // by address / by vtable slot; a / x: the same, the low byte; rnd: a number
  // below n from the generator g. push(v): an argument pushed ahead of
  // another call; pop(n): gone again.
  function run(R, esp, f) {
    const m = R.m, old = R.regs, q = old || {};
    const r = { eax: q.eax === undefined || q.eax === null ? 0 : u32(q.eax), ebx: q.ebx, ebp: q.ebp, esi: q.esi, edi: q.edi };
    const c = { r, r0: q, esp: u32(esp) };
    c.A = (addr, ecx, ...a) => {
      const sp = u32(c.esp - 4 - 4 * a.length);
      r.eax = u32(at(R, sp, addr, ecx, ...a));
      if (CASTS.has(addr)) cast(R, u32(sp - 0x18), u32(ecx), r.eax);
      return r.eax;
    };
    c.X = (obj, slot, ...a) => (r.eax = u32(vat(R, u32(c.esp - 4 - 4 * a.length), u32(obj), slot, ...a)));
    c.a = (...x) => c.A(...x) & 0xff;
    c.x = (...x) => c.X(...x) & 0xff;
    c.rnd = (g, n) => {
      const s = R.sp;
      m.w32(u32(c.esp - 4), n);
      R.sp = u32(c.esp - 8);
      r.eax = u32(R.call(RAND, g, u32(n)));
      R.sp = s;
      return r.eax;
    };
    c.push = (...v) => { for (const x of v) { c.esp = u32(c.esp - 4); m.w32(c.esp, x); } };
    c.pop = n => { c.esp = u32(c.esp + 4 * n); };
    // _ftol called from here, returning to ra
    c.ftol = (ra, x) => { m.w32(u32(c.esp - 4), ra); saveReg(R, u32(c.esp - 8), 'ebp'); return (r.eax = u32(ftol(x))); };
    R.regs = r;
    try { return f(c, r, m); } finally { R.regs = old; }
  }
  // the callee-saved registers pushed one after another below `a`
  const save = (R, a, ...names) => names.forEach((n, i) => saveReg(R, u32(a - 4 - 4 * i), n));

  // the exception record at E-4 .. E-0xc (fs:[0] while a TEB is there)
  function seh(R, E, handler) {
    const m = R.m;
    m.w32(u32(E - 4), NONE);
    m.w32(u32(E - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }

  // _ftol (00a40030): toward zero, the low dword of the 64-bit integer
  function ftol(x) {
    if (!Number.isFinite(x) || Math.abs(x) >= 9223372036854775808) return 0;
    const t = Math.trunc(x);
    if (Math.abs(t) < 2147483648) return t | 0;
    return Number(BigInt.asIntN(32, BigInt(t)));
  }


  // ---- texts --------------------------------------------------------------------

  // msvcr71 strstr (import 00ab5208) on two narrow texts, and strlen
  function strstr(m, hay, needle) {
    for (let p = u32(hay); ; p = u32(p + 1)) {
      let k = 0;
      for (let b; (b = m.u8(u32(needle + k))) !== 0 && m.u8(u32(p + k)) === b;) k++;
      if (m.u8(u32(needle + k)) === 0) return p;
      if (m.u8(p) === 0) return 0;
    }
  }
  const strlen = (m, a) => { let n = 0; while (m.u8(u32(a + n)) !== 0) n++; return n; };
  // the inlined strcmp: equal or not
  function same(m, a, b) {
    for (let k = 0; ; k++) {
      const x = m.u8(u32(a + k));
      if (x !== m.u8(u32(b + k))) return false;
      if (x === 0) return true;
    }
  }

  // 00979850 (a unit; cdecl): the capital letter of a unit. The small letters
  // of Latin-1 (e0 to fd, not f7) by its own table, the rest by msvcr71's
  // towupper (import 00ab5144): the game never sets a locale, so there only a
  // to z change (all 65,536 units compared with both in
  // tools/game-oracle/w2cn4_cases.py).
  const upper = v => {
    const w = v & 0xffff;
    if (w >= 0xe0 && w <= 0xfd && w !== 0xf7) return w - 0x20;
    return w >= 0x61 && w <= 0x7a ? w - 0x20 : w;
  };
  def(0x00979850, 1, 'u32', (R, _, v) => upper(v));

  // 0097c030 (thiscall on a STRING; a position; ret 4): the text in capital
  // letters, in place (a text shared with others is copied first); position
  // -1 for all of it, else that one unit only
  def(0x0097c030, 1, 'none', (R, t, i) => run(R, R.sp - 0x14, (c, r, m) => {
    const E = R.sp;
    t = u32(t);
    save(R, u32(E - 4), 'ebp', 'esi');
    r.ebp = u32(t + 4);
    let node_ = r.eax = m.u32(r.ebp);
    const n = m.u16(u32(node_ + 4));
    saveReg(R, u32(E - 0x10), 'edi');
    r.edi = n;
    m.w32(u32(E - 4), n);
    if (i32(i) > -1) {                                           // one unit (game-day-tx2.js)
      if (i32(i) < n) c.A(0x0097bd00, r.ebp, i, c.A(0x00979850, null, m.u16(u32(m.u32(u32(node_ + 8)) + 2 * i))));
      return u32(r.eax);
    }
    if (n === 0) return u32(r.eax);
    saveReg(R, u32(E - 0x14), 'ebx');
    for (let k = 0; k < n; k++) {
      node_ = r.eax = m.u32(r.ebp);
      r.esi = k;
      const u = lo16(r.eax, k > m.u16(u32(node_ + 4)) ? 0 : m.u16(u32(m.u32(u32(node_ + 8)) + 2 * k)));
      r.ebx = c.A(0x00979850, null, u);
      node_ = m.u32(r.ebp);
      if (k < m.u16(u32(node_ + 4))) {
        r.edi = c.A(0x004b1710, node_, m.u16(u32(node_ + 4)));
        m.w16(u32(m.u32(u32(r.edi + 8)) + 2 * k), r.ebx);
        c.X(m.u32(0x00d4bd14), 8);
        node_ = r.edi;
        r.edi = n;
      }
      m.w32(r.ebp, node_);
    }
    return u32(r.eax);
  }));

  // ---- texts a name's place holder stands for ----------------------------------------

  // 0072b240 (thiscall on a team; the STRING to fill, a narrow place holder;
  // ret 8): the team's name in the form asked for; al its gender byte. The
  // teams of the kinds 1, 2, 3, 5, 6 and 7 (+0x57) have fixed names.
  const HOLD = [0x00d1fbc4, 0x00d1fbcc, 0x00d1fbd4, 0x00d1fbdc];
  const FIXED = {
    2: [0x00c0c530, 0x00c0c544, 0x00c0c53c], 3: [0x00c0c508, 0x00c0c520, 0x00c0c514], 7: [0x00c0c4ec, 0x00c0c504, 0x00c0c4f8],
    5: [0x00ae437c, 0x00c0c4e8, 0x00c0c4dc], 6: [0x00c0c4c0, 0x00c0c4d8, 0x00c0c4cc],
  };
  def(0x0072b240, 2, 'u8', (R, t, out, fmt) => run(R, R.sp - 0x2c, (c, r, m) => {
    const E = R.sp;
    t = u32(t); out = u32(out); fmt = u32(fmt);
    const undo = seh(R, E, 0x00a736b8);
    save(R, u32(E - 0x1c), 'ebx', 'ebp', 'esi', 'edi');
    m.w32(u32(E - 0x1c), t);
    r.ebp = t; r.edi = fmt;
    const is = a => { r.esi = a; return same(m, fmt, a); };
    const end = al => { undo(); return lo(r.eax, al); };
    const fixed = a => { c.A(0x00977690, out, a, 0); return end(m.u8(u32(t + 0x18))); };
    const kind = m.u8(u32(t + 0x57));
    if (kind === 1 && is(HOLD[3])) { h('b3cf'); return fixed(0x00c0c524); } // untested
    if (FIXED[kind]) {
      h('kind'); // untested
      const f = FIXED[kind];
      if (fmt === 0 || is(HOLD[0]) || is(HOLD[1])) return fixed(f[0]);
      if (is(HOLD[2])) return fixed(f[1]);
      if (is(HOLD[3])) return fixed(f[2]);
    }
    const first = () => {
      const from = m.u16(u32(m.u32(u32(t + 0x10)) + 4)) !== 0 ? 0xc : 0x1c;
      c.A(COPY, out, u32(t + from));
      return end(m.u8(u32(t + 0x18)));
    };
    if (fmt === 0) { h('bb2d'); return first(); } // untested
    const n = strlen(m, fmt);
    m.w32(u32(E + 8), n);
    if (n === 0 || is(HOLD[0])) { h('bb2d:0'); return first(); } // untested
    if (is(HOLD[1])) {
      const own = m.u16(u32(m.u32(u32(t + 0x20)) + 4)) !== 0;
      h(own ? 'b93b' : 'b960');
      c.A(COPY, out, u32(t + (own ? 0x1c : 0xc)));
      return end(m.u8(u32(t + 0x28)));
    }
    if (is(HOLD[2])) { h('b9c1'); c.A(COPY, out, u32(t + 0x2c)); return end(0); } // untested
    if (is(0x00d1fbe8)) {
      h('ba25'); // untested
      // a name of more than 10 units is broken near its middle (004b1b50)
      if (m.u16(u32(m.u32(u32(t + 0x20)) + 4)) > 0xa) return no(0x0072ba33);
      c.A(COPY, out, u32(t + 0x1c));
      return end(m.u8(u32(t + 0x28)));
    }
    h('bb28'); // untested
    c.A(COPY, out, u32(t + 0xc));
    return end(m.u8(u32(t + 0x18)));
  }));

  // 0074c460 (thiscall on a club competition's name part, +0xc of it; the
  // STRING to fill, a narrow place holder; ret 8): its long name, or the
  // short one where the place holder asks for it; two kinds of competition
  // (+0x3e 0xf, +0x3f 2 or 3) have a text of their own
  def(0x0074c460, 2, 'u8', (R, t, out, fmt) => run(R, R.sp - 0x30, (c, r, m) => {
    const E = R.sp, S = u32(E - 0x30);
    t = u32(t); out = u32(out); fmt = u32(fmt);
    const undo = seh(R, E, 0x00a75f90);
    save(R, u32(E - 0x24), 'ebx', 'esi', 'edi');
    r.ebx = m.u32(0x00ab5208); r.esi = fmt; r.edi = t;
    const end = al => { undo(); return lo(r.eax, al); };
    const LONG = 0x00d21df0, SHORT = 0x00d21df8;
    // a place holder that is there and does not ask for the long name
    const other = () => {
      if (fmt === 0) return false;
      const n = strlen(m, fmt);
      m.w32(u32(E + 8), n);
      return n !== 0 && strstr(m, fmt, LONG) === 0;
    };
    const k = m.u8(u32(t + 0x3e)) === 0xf ? m.u8(u32(t + 0x3f)) : 0;
    for (const [kind, box, state, brief, full] of [[2, 0xc, 0, 0x00c10d84, 0x00c10d28], [3, 0x18, 1, 0x00c10d14, 0x00c10cb8]]) {
      if (k !== kind) continue;
      h('c49c:' + kind); // untested
      if (!other()) {
        r.esi = out;
        c.A(0x00977690, out, full, 0);
        const of = m.u32(u32(t + 0x2c));
        c.A(0x00979650, out, 1, of !== 0 ? u32(of + 0xc) : 0, NONE);
        return end(m.u8(u32(t + 0x10)));
      }
      if (strstr(m, fmt, SHORT) === 0) continue;
      const T = u32(S + box);
      c.A(TEXT0, T);
      m.w32(T, STR);
      m.w32(u32(E - 4), state);
      c.A(0x00977690, T, brief, 0);
      c.A(COPY, out, T);
      const al = m.u8(u32(t + 0x20));
      m.w32(u32(E - 4), NONE);
      c.A(DROP2, T);
      return end(al);
    }
    if (other() && strstr(m, fmt, SHORT) !== 0) {
      h('c681'); // untested
      c.A(COPY, out, u32(t + 0x14));
      return end(m.u8(u32(t + 0x20)));
    }
    c.A(COPY, out, u32(t + 4));
    return end(m.u8(u32(t + 0x10)));
  }));

  // 00775bf0 (thiscall on a nation's name part; the STRING to fill, a narrow
  // place holder; ret 8): one of the nation's texts; al the gender byte that
  // goes with it, or 0
  def(0x00775bf0, 2, 'u8', (R, t, out, fmt) => run(R, R.sp - 0xc, (c, r, m) => {
    const E = R.sp;
    t = u32(t); out = u32(out); fmt = u32(fmt);
    save(R, E, 'ebx', 'esi', 'edi');
    const ADJ = 0x00d22b54, ONCE = 0x00d550a0, LEN = 0x00d5509e;
    r.ebx = t;
    if ((m.u8(ONCE) & 1) === 0) { h('5bfe'); m.w32(ONCE, m.u32(ONCE) | 1); m.w8(LEN, strlen(m, ADJ)); }
    r.esi = fmt;
    const give = (from, al) => { c.A(COPY, out, u32(from)); return lo(r.eax, al); };
    const plain = () => give(t + 4, m.u8(u32(t + 0x10)));
    if (fmt === 0) { h('5d59'); return plain(); } // untested
    const n = strlen(m, fmt);
    m.w32(u32(E + 8), n);
    if (n === 0) { h('5d59:0'); return plain(); } // untested
    r.edi = m.u32(0x00ab5208);
    if (strstr(m, fmt, 0x00d22b4c) !== 0) { h('5d59:1'); return plain(); } // untested
    const p = strstr(m, fmt, ADJ);
    if (p !== 0) {
      const k = u32(m.i8(u32(p + m.i8(LEN))) - 0x31);
      if (k <= 5) {
        h('5c9b'); // untested
        m.w8(u32(E + 8), k);
        if (i32(k) < m.i8(u32(t + 0x5c))) return give(c.X(u32(t + 0x54), 0x24, m.u32(u32(E + 8))), 0);
      }
      r.ebx = u32(t + 0x20);
      return give(t + 0x20, 0);
    }
    h('5cd9'); // untested
    if (strstr(m, fmt, 0x00d22b64) !== 0) return give(t + 0x14, 0);
    if (strstr(m, fmt, 0x00d22b6c) !== 0) return give(t + 0x3c, m.u8(u32(t + 0x48)));
    if (strstr(m, fmt, 0x00d22b80) !== 0) return give(t + 0x2c, m.u8(u32(t + 0x38)));
    return plain();
  }));

  // ---- a competition added --------------------------------------------------------------

  // 0074bbd0 (an age group, the STRING to fill; cdecl): its words (4 and 6
  // have none); al 0
  const AGES = [0, 0x00c10c70, 0x00c10c28, 0x00c10be0, 0, 0x00c10b98, 0, 0x00c10b50, 0x00c10af8];
  def(0x0074bbd0, 2, 'u8', (R, _, k, out) => run(R, R.sp, (c, r) => {
    k = i8(k); out = u32(out);
    const a = k >= 1 && k <= 8 ? AGES[k] : 0;
    h('age:' + (a === 0 ? 0 : k));
    if (a !== 0) c.A(0x00977690, out, a, 0);
    else c.A(0x0097cef0, out, EMPTY);
    return lo(r.eax, 0);
  }));

  // 0074cb60 (a kind of competition, an age group, the STRING to fill;
  // cdecl): the words for both, the age group's behind the kind's; al 0
  const KINDS = [
    0x00c11640, 0x00c11604, 0x00c115c8, 0x00c11588, 0x00c11540, 0x00c11508, 0x00c114cc, 0x00c11490, 0x00c11454,
    0x00c11418, 0x00c113dc, 0x00c113a0, 0x00c11360, 0x00c11320, 0x00c112e8, 0x00c112ac, 0x00c1126c, 0x00c11234,
    0x00c111f4, 0x00c111b0, 0x00c11174, 0x00c1113c, 0x00c110f8, 0x00c110c0, 0x00c11088, 0x00c1104c, 0x00c11008,
    0x00c10fc0, 0x00c10f78, 0x00c10f34, 0x00c10ef4, 0x00c10eb0, 0x00c10e6c, 0x00c10e28, 0x00c10de0, 0x00c10d98,
  ];
  def(0x0074cb60, 3, 'u8', (R, _, kind, age, out) => run(R, R.sp - 0x28, (c, r, m) => {
    const E = R.sp, S = u32(E - 0x28), T = u32(S + 4), V = u32(S + 0x10);
    out = u32(out);
    const undo = seh(R, E, 0x00a75fb8);
    save(R, u32(E - 0x24), 'esi');
    r.esi = out;
    c.A(0x0097cef0, out, EMPTY);
    c.A(NEW_TEXT, T, EMPTY);
    m.w32(T, STR);
    m.w32(u32(S + 0x24), 0);
    c.A(0x0074bbd0, null, age, T);
    const k = i8(kind);
    if (k >= 1 && k <= 0x24) { h('kind:' + k); c.A(0x00977690, out, KINDS[k - 1], 0); }
    if (m.u16(u32(m.u32(u32(S + 8)) + 4)) > 0) {
      h('cd62');
      c.A(NEW_TEXT, V, 0x00af3a30);
      m.w32(V, STR);
      m.w8(u32(S + 0x24), 1);
      c.A(0x0097bb70, out, u32(V + 4));
      m.w8(u32(S + 0x24), 0);
      c.A(DROP2, V);
      c.A(0x00979600, out, 1, T, 0x00eeefe4);
    }
    m.w32(T, STR);
    m.w32(u32(S + 0x24), 2);
    c.A(0x009c58d0, T);
    m.w32(u32(S + 0x24), NONE);
    c.A(DROP, T);
    undo();
    return lo(r.eax, 0);
  }));

  // 0074ce80 (thiscall on a new club competition; two STRINGs by value, its
  // number, how it came (+0x2d), the nation's, club's and team's numbers,
  // three colours, a word (+0x48), its kind, its age group, a date; ret 0x48):
  // the constructor. Names left empty are made of the kind, the age group and
  // the name of the club, nation or team.
  def(0x0074ce80, 18, 'u32', (R, t) => run(R, R.sp - 0x38, (c, r, m) => {
    const E = R.sp, S = u32(E - 0x38), F = k => u32(S + k);
    t = u32(t);
    const undo = seh(R, E, 0x00a76029), state = v => m.w8(F(0x34), v);
    save(R, u32(E - 0x28), 'ebx', 'ebp', 'esi', 'edi');
    r.esi = t; r.ebx = 0;
    m.w32(F(0x10), t);
    m.w32(F(0x34), 0);
    const f = k => u32(t + k), LONG = f(0x10), SHORT = f(0x20);
    m.w32(f(4), m.u32(F(0x54)));
    r.edi = LONG;
    state(2);
    m.w32(t, 0x00c0cbcc); m.w32(f(0xc), 0x00c0cbbc);
    c.A(TEXT0, LONG);
    r.ebp = SHORT;
    state(3);
    c.A(TEXT0, SHORT);
    m.w32(f(0x3c), 0); m.w32(f(0x40), 0); m.w32(f(0x44), 0);
    m.w32(f(0x50), DATE_VT); m.w16(f(0x56), 0x76c); m.w16(f(0x54), 0);
    state(5);
    m.w32(f(0x34), 0); m.w32(f(0x38), 0); m.w32(f(0x30), 0);
    m.w8(f(0x4a), 0); m.w8(f(0x2d), 0); m.w8(f(0x4b), 0); m.w8(f(0x4c), 2); m.w8(f(0x4d), 0);
    c.A(COPY, LONG, F(0x3c));
    c.A(COPY, SHORT, F(0x48));
    m.w8(f(0x2d), m.u8(F(0x58)));
    m.w32(f(0x3c), m.u32(F(0x68))); m.w32(f(0x40), m.u32(F(0x6c))); m.w32(f(0x44), m.u32(F(0x70)));
    m.w8(f(0x4b), m.u8(F(0x7c)));
    m.w16(f(0x48), m.u16(F(0x74)));
    m.w8(f(0x4a), m.u8(F(0x78)));
    const date = m.u32(F(0x80));
    m.w16(f(0x56), m.u16(u32(date + 6))); m.w16(f(0x54), m.u16(u32(date + 4)));
    const find = (arg, list, fn) => { const id = r.eax = m.u32(F(arg)); return id === NONE ? (r.eax = 0) : c.A(fn, m.u32(list), id); };
    m.w32(f(0x30), find(0x5c, NATIONS, 0x004570d0));
    m.w32(f(0x34), find(0x60, CLUBS, 0x00418180));
    m.w32(f(0x38), find(0x64, TEAMS, 0x00404230));
    const words = (st, T) => {
      c.A(TEXT0, T);
      m.w32(T, STR);
      state(st);
      c.A(0x0074cb60, null, m.u8(f(0x4a)), m.u8(f(0x4b)), T);
    };
    const U = F(0x68);
    if (m.u16(u32(m.u32(f(0x14)) + 4)) === 0) {
      h('cfdc');
      const T = F(0x14), V = F(0x20);
      words(6, T);
      c.A(TEXT0, U);
      m.w32(U, STR);
      state(7);
      for (const [k, text] of [[0x34, 0x00ae57f4], [0x30, 0x00c11678], [0x38, 0x00ae4cfc]]) {
        if (m.u32(f(k)) === 0) continue;
        h('of:' + k.toString(16)); // (0x30, 0x38 untested)
        c.A(0x0097cef0, U, text);
        c.A(0x00979650, U, 1, u32(m.u32(f(k)) + 0xc), NONE);
        break;
      }
      if (m.u16(u32(m.u32(u32(U + 4)) + 4)) > 0) {
        c.A(COPY, LONG, U);
        c.A(NEW_TEXT, V, 0x00ae2d84);
        state(8);
        c.A(0x0097bb70, LONG, u32(V + 4));
        state(7);
        c.A(DROP, V);
        c.A(0x0097bb70, LONG, u32(T + 4));
      } else { h('d0e6'); c.A(COPY, LONG, T); } // untested
      state(6);
      c.A(DROP2, U);
      state(5);
      c.A(DROP2, T);
    }
    if (m.u16(u32(m.u32(f(0x24)) + 4)) === 0) {
      h('d117');
      words(9, U);
      c.A(COPY, SHORT, U);
      state(5);
      c.A(DROP2, U);
    }
    state(0);
    c.A(DROP, F(0x3c));
    m.w32(F(0x34), NONE);
    c.A(DROP, F(0x48));
    undo();
    return t;
  }));

  // 0072e410 (thiscall on the database; a competition's number, its kind, its
  // age group, how it came, the nation's, club's and team's numbers, three
  // colours, a word, a date, the two names as narrow texts; ret 0x38): a new
  // club competition put into the table; its place there
  def(0x0072e410, 14, 'u32', (R, db) => run(R, R.sp - 0x18, (c, r, m) => {
    const E = R.sp, S = u32(E - 0x18);
    const a = Array.from({ length: 14 }, (_, i) => m.u32(u32(E + 4 + 4 * i)));
    const undo = seh(R, E, 0x00a73867);
    save(R, u32(E - 0x10), 'esi', 'edi');
    r.edi = u32(db);
    let x = r.esi = c.A(POOL_NEW, null, 0x60);
    m.w32(u32(S + 8), x);
    m.w32(u32(S + 0x14), 0);
    if (x !== 0) {
      c.push(a[11], a[2], a[1], a[10], a[9], a[8], a[7]);
      m.w32(u32(S + 0x48), c.esp);
      c.push(a[6], a[5], a[4], a[3], a[0]);
      c.esp = u32(c.esp - 0xc);
      m.w32(u32(S + 0x48), c.esp);
      const B2 = c.esp;
      c.A(NEW_TEXT, B2, a[13]);
      c.esp = u32(c.esp - 0xc);
      m.w32(u32(S + 0x24), c.esp);
      const B1 = c.esp;
      m.w8(u32(S + 0x14), 1);
      c.A(NEW_TEXT, B1, a[12]);
      m.w8(u32(S + 0x14), 0);
      const all = Array.from({ length: 18 }, (_, i) => m.u32(u32(B1 + 4 * i)));
      c.pop(18);
      x = r.esi = c.A(0x0074ce80, x, ...all);
    } else no(0x0072e4d5);
    m.w32(u32(S + 0x14), NONE);
    const list = m.u32(m.u32(u32(r.edi + 0xc)));
    m.w32(u32(x + 8), c.X(list, 4, x));
    undo();
    return r.eax;
  }));

  // 00404750 (thiscall on a club competition; the DATE to fill; ret 4): its
  // date
  def(0x00404750, 1, 'u32', (R, t, out) => {
    const m = R.m;
    out = u32(out);
    m.w32(out, DATE_VT);
    m.w16(u32(out + 4), m.u16(u32(t + 0x54)));
    m.w32(u32(R.sp - 4), 0);
    m.w16(u32(out + 6), m.u16(u32(t + 0x56)));
    return out;
  });

  // ---- the competitions told apart --------------------------------------------------------

  // The groups of words 00406560 looks for in a competition's name, by the
  // exception state of the first: [the number of the first text's flag, the
  // register the flags are in, [the word's address, its STRING's place in the
  // frame, ...]] (made from the disassembly by a script, which also checked
  // that each group is built, searched and dropped the same way).
  const WORDS = {
    0x04: [0, 'ebx', [0x00ab6838, 0xb0, 0x00ab6830, 0x2a8, 0x00ab6828, 0x98, 0x00ab6818, 0x410, 0x00ab680c, 0x58]],
    0x09: [5, 'ebx', [0x00ab67fc, 0x2c0, 0x00ab67f0, 0xc8, 0x00ab67e8, 0x3b0]],
    0x0c: [8, 'ebx', [0x00ab67dc, 0xf8, 0x00ab67d4, 0x470, 0x00ab67cc, 0xe0]],
    0x0f: [11, 'ebx', [0x00ab67c4, 0x1a0, 0x00ab67b8, 0x320, 0x00ab67b0, 0x188, 0x00ab67a4, 0x3e0, 0x00ab6798, 0x170, 0x00ab6790, 0x308, 0x00ab6788, 0x158, 0x00ab6784, 0x440, 0x00ab6774, 0x140, 0x00ab6764, 0x2f0, 0x00ab675c, 0x128, 0x00ab674c, 0x3c8, 0x00ab673c, 0x110, 0x00ab672c, 0x2d8]],
    0x1d: [-1, null, [0x00ab6724, 0x4a0]],
    0x1e: [-1, null, [0x00ab6718, 0x1b8]],
    0x1f: [25, 'ebx', [0x00ab670c, 0x1d0, 0x00ab6700, 0x338]],
    0x21: [27, 'ebx', [0x00ab66f4, 0x350, 0x00ab66e8, 0x1e8, 0x00ab66dc, 0x3f8]],
    0x24: [-1, null, [0x00ab66d4, 0x200]],
    0x25: [-1, null, [0x00ab66c8, 0x458]],
    0x26: [30, 'ebx', [0x00ab66c0, 0x230, 0x00ab66b4, 0x368, 0x00ab66ac, 0x218]],
    0x29: [33, 'ebx', [0x00ab66a0, 0x290, 0x00ab6694, 0x398, 0x00ab6688, 0x278, 0x00ab667c, 0x488, 0x00ab6668, 0x260, 0x00ab665c, 0x380, 0x00ab6650, 0x248, 0x00ab6644, 0x80]],
    0x31: [41, 'ebx', [0x00ab663c, 0x11c, 0x00ab6630, 0x104, 0x00ab6624, 0xec, 0x00ab6614, 0xd4, 0x00ab6608, 0xbc, 0x00ab6600, 0xa4, 0x00ab65f8, 0x8c, 0x00ab65f0, 0x428]],
    0x39: [-1, null, [0x00ab65e8, 0x134]],
    0x3a: [49, 'ebx', [0x00ab65d8, 0x164, 0x00ab65cc, 0x14c]],
    0x3c: [-1, null, [0x00ab65c0, 0x17c]],
    0x3d: [-1, null, [0x00ab65b4, 0x194]],
    0x3e: [51, 'ebp', [0x00ab6790, 0x224, 0x00ab6788, 0x20c, 0x00ab6784, 0x1f4, 0x00ab67b0, 0x1dc, 0x00ab67a4, 0x1c4, 0x00ab65a8, 0x1ac]],
    0x44: [-1, null, [0x00ab6598, 0x23c]],
    0x45: [-1, null, [0x00ab6590, 0x254]],
    0x46: [57, 'ebp', [0x00ab6564, 0x284, 0x00ab655c, 0x26c]],
    0x48: [-1, null, [0x00ab6548, 0x29c]],
    0x49: [59, 'esi', [0x00ab6540, 0x41c, 0x00ab6538, 0x404, 0x00ab652c, 0x3ec, 0x00ab651c, 0x3d4, 0x00ab6514, 0x3bc, 0x00ab6500, 0x3a4, 0x00ab672c, 0x38c, 0x00ab64e8, 0x374, 0x00ab64d4, 0x35c, 0x00ab64c4, 0x344, 0x00ab64bc, 0x32c, 0x00ab6774, 0x314, 0x00ab6764, 0x2fc, 0x00ab64b0, 0x2e4, 0x00ab64a0, 0x2cc, 0x00ab65b4, 0x2b4]],
    0x59: [75, 'ebx', [0x00ab6480, 0x464, 0x00ab6458, 0x44c, 0x00ab6430, 0x434]],
    0x5c: [78, 'ebx', [0x00ab6400, 0x494, 0x00ab63d0, 0x47c]],
  };
  const SLOTS = [0x18, 0x14, 0x1c];
  // the groups whose result is the byte at +0x13 (the others keep it in bl)
  const IN13 = new Set([4, 9, 0xc, 0xf, 0x1d, 0x1e, 0x1f, 0x21, 0x24, 0x25, 0x26, 0x29, 0x31, 0x39, 0x3a, 0x49, 0x59, 0x5c]);

  // 00406560 (thiscall on the database): each club competition's kind
  // (+0x4a), age group (+0x4b), +0x5a, +0x58, +0x2d and what it belongs to
  // (nation +0x30, club +0x34, team +0x38), read off its name where the
  // database leaves them empty; then two competitions for each team of the
  // clubs marked at +0xbf
  def(0x00406560, 0, 'none', (R, t) => {
    const E = R.sp, A = u32((E - 4) & ~7), S = u32(A - 0x4c8);
    return run(R, S, (c, r, m) => {
      const F = k => u32(S + k);
      t = u32(t);
      saveReg(R, u32(E - 4), 'ebp');
      const undo = seh(R, A, 0x00a41562);
      withRegs(R, { ebp: u32(E - 4) }, () => save(R, u32(A - 0x4b8), 'ebx', 'ebp', 'esi', 'edi'));
      const state = v => m.w32(F(0x4c4), v);
      const count = list => m.u32(u32(m.u32(m.u32(list)) + 8));
      const search = tag => i32(c.A(SEARCH, F(0x20), F(tag), 0, 0)) !== -1;
      r.edi = t; r.ebx = 0;
      m.w32(F(0x38), t);
      for (const k of SLOTS) m.w32(F(k), 0);
      const comps = r.ebp = count(COMPS);
      m.w32(F(0x3c), count(CLUBS)); m.w32(F(0x48), count(NATIONS)); m.w32(F(0x34), count(TEAMS));
      m.w32(F(0x7c), comps);
      [0x20, 0x64, 0x4c, 0x70].forEach((k, i) => {
        r.esi = i === 0 ? r.esi : STR;
        c.A(NEW_TEXT, F(k), EMPTY);
        m.w32(F(k), STR);
        state(i);
      });
      c.push(0);
      const lang = c.A(0x004043e0, m.u32(u32(t + 0x28)), 8);
      c.pop(1);
      c.A(0x0072e070, t, lang, 0);

      // the words of a group, one after another until one is in the name;
      // then the STRINGs made are dropped, the last first. `also` is asked
      // while they are still there.
      const any = (st, also) => {
        const [first, reg, list] = WORDS[st], n = list.length >> 1;
        let found = false;
        for (let k = 0; k < n && !found; k++) {
          c.A(NEW_TEXT, F(list[2 * k + 1]), list[2 * k]);
          if (first >= 0) {
            const b = first + k, s = F(SLOTS[b >> 5]), v = u32(m.u32(s) | 1 << (b & 31));
            m.w32(s, v);
            r[b >> 5 === 2 ? 'ebx' : reg] = v;
          }
          state(st + k);
          found = search(list[2 * k + 1]);
          if (found) h('word:' + list[2 * k].toString(16));
        }
        if (found && also) found = also();
        if (IN13.has(st)) m.w8(F(0x13), found ? 1 : 0);
        for (let k = n - 1; k >= 0; k--) {
          state(k > 0 ? st + k - 1 : 3);
          if (first >= 0) {
            const b = first + k, s = F(SLOTS[b >> 5]), v = m.u32(s);
            if ((v >>> (b & 31) & 1) === 0) continue;
            m.w32(s, v & ~(1 << (b & 31)));
          }
          c.A(DROP, F(list[2 * k + 1]));
        }
        return found;
      };
      // the i-th of a double list (0 when there is none)
      const item = (list, i) => {
        const L = m.u32(list);
        if (i < m.i32(u32(L + 0x14))) { h('pick:low'); return c.X(u32(L + 0xc), 0x24, i); } // untested
        const l = m.u32(L);
        return i < m.i32(u32(l + 8)) ? c.X(l, 0x24, i) : (r.eax = 0);
      };
      // the name of x (its name part at +0xc) by a place holder into a STRING
      const name = (x, k, holder) => c.X(u32(x + 0xc), 0, F(k), holder);

      for (let i = 0; i < i32(comps); m.w32(F(0x30), ++i)) {
        m.w32(F(0x30), i);
        const x = item(COMPS, i);
        m.w32(F(0x2c), x);
        if (x === 0) continue;
        r.esi = x;
        const f = k => u32(x + k), b = k => m.u8(f(k)), w = k => m.u32(f(k)), put = (k, v) => m.w8(f(k), v);
        const kind0 = b(0x4a);
        if (kind0 === 0xf || kind0 === 5) { // (0xf untested)
          h(kind0 === 5 ? '66b9' : '66ac');
          put(0x4a, 0xff);
          continue;
        }
        name(x, 0x20, 0x00ab6844);
        if (b(0x4b) === 0) {
          r.ebx = m.u32(F(0x18));
          if (any(4)) put(0x4b, 3);
          else if (any(9)) put(0x4b, 2);
          else put(0x4b, any(0xc) ? 1 : 5);
        }
        r.edi = 3;
        if (b(0x4a) === 0) {
          if (any(0xf)) put(0x4a, 6);
          else if (any(0x1d)) put(0x4a, 0xd);
          else if (any(0x1e)) put(0x4a, 7);
          else if (any(0x1f)) put(0x4a, 0xa);
          else if (any(0x21)) put(0x4a, 9);
          else if (any(0x24)) put(0x4a, 8);
          else if (any(0x25)) put(0x4a, 0xb);
          else if (any(0x26)) put(0x4a, 0xc);
          if (any(0x29)) put(0x4a, 4);
          if (any(0x31)) put(0x4a, 1);
          if (any(0x39)) put(0x4a, 3);
          if (any(0x3a)) put(0x4a, 5);
          if (any(0x3c)) put(0x4a, 2);
          if (any(0x3d)) put(0x4a, 0xe);
        }
        if (m.i8(f(0x5a)) < 0x10 || m.i8(f(0x5a)) > 0x28) { h('7ec9'); put(0x5a, any(0x3e) ? 0x15 : 0xff); }
        r.ebp = m.u32(F(0x14));
        if (b(0x58) === 0) {
          if (any(0x44)) put(0x58, 3);
          else if (any(0x45)) put(0x58, 2);
        }
        if (b(0x2d) === 0) { h('821b'); put(0x2d, 1); }
        const alone = () => w(0x34) === 0 && w(0x38) === 0 && w(0x30) === 0;
        if (alone()) { h('8238'); put(0x4c, 6); }
        else if (w(0x34) === 0 && w(0x38) === 0 && b(0x4c) !== 5) { h('825a'); put(0x4c, 8); }
        // the club its name has, and that club's team
        if (alone()) {
          const n = r.edi = m.u32(F(0x3c));
          for (let k = 0; k < i32(n); k++) {
            r.esi = k;
            const club = r.ebx = item(CLUBS, k);
            if (club === 0) continue;
            name(club, 0x64, 0x00ab6584);
            if (!search(0x64)) continue;
            h('82fa'); // untested
            for (let j = 0; j < m.i32(F(0x34)); j++) {
              r.edi = j;
              const team = r.esi = item(TEAMS, j);
              if (team === 0 || m.u32(u32(team + 0x4c)) !== club) continue;
              name(team, 0x4c, 0x00ab657c);
              if (search(0x4c)) { m.w32(f(0x38), team); break; }
            }
            if (w(0x34) === 0) m.w32(f(0x34), club);
            break;
          }
        }
        // the nation
        if (alone()) {
          for (let k = 0; k < m.i32(F(0x48)); k++) {
            r.esi = k;
            const nation = r.edi = item(NATIONS, k);
            if (nation === 0) continue;
            name(nation, 0x70, 0x00ab656c);
            if (search(0x70)) { h('841d'); m.w32(f(0x30), nation); break; } // untested
          }
        }
        // a team of no country, where the name has one of two words
        if (alone()) {
          for (let k = 0; k < m.i32(F(0x34)); k++) {
            r.edi = k;
            const team = r.esi = item(TEAMS, k);
            if (team === 0 || m.u32(u32(team + 0x48)) !== 0) continue;
            name(team, 0x4c, 0x00ab657c);
            if (any(0x46, () => search(0x4c))) { h('85b7'); m.w32(f(0x38), team); break; }
          }
        }
        if (b(0x4a) === 1 && b(0x59) === 0) { h('85cf'); put(0x59, 3); }
        if (b(0x4b) === 5 && w(0x38) !== 0) { h('85e0'); put(0x4b, 4); }
        if (any(0x48)) { h('8630'); m.w32(f(0x38), c.A(0x00404230, m.u32(TEAMS), 0x1900e)); }
        r.ebp = x;
        r.ebx = m.u32(F(0x1c));
        // kinds that are none for a new game (0xff)
        const off = l => { h(l); put(0x4a, 0xff); };
        if (any(0x49)) off('8cdf');
        r.edi = 3;
        if (any(0x59)) off('8e20');
        if (any(0x5c)) off('8efa');
        if (b(0x2d) !== 1 && c.a(0x0074be30, x) === 0 && !alone()) { h('8f24'); put(0x2d, 1); }
        if (b(0x4a) === 2) off('8f2e');
        if (b(0x4a) === 6 && b(0x4b) === 1) off('8f3e');
        const age = b(0x4b);
        if (age === 4 && w(0x38) === 0) off('8f50');
        if (alone() && age === 0) {
          h('8f6d'); // untested
          const s = F(0x1c), d = c.A(0x00404750, x, F(0x40));
          const never = m.u16(u32(d + 6)) === 0x76c && m.u16(u32(d + 4)) === 0;
          m.w32(F(0x40), DATE_VT);
          m.w32(s, m.u32(s) & ~0x30000);
          if (never) off('8fc8');
        }
        if ((b(0x4a) === 0 || b(0x4b) === 0 || b(0x2d) === 0) && b(0x4a) !== 0xff) off('8fe5'); // untested
        if (b(0x4a) === 5 && w(0x38) !== 0 && b(0x4b) !== 4) { h('8ffc'); put(0x4b, 4); } // untested
        const last = m.i8(f(0x4b));
        if (last === 6) off('9008'); // untested
        const now = m.i8(f(0x4a));
        if (now >= 0x18 && now <= 0x24 && now !== 0x1b && now !== 0x1e) { h('9026'); put(0x4a, 0); } // untested
        if (last === 7 || last === 8) { h('9034'); put(0x4a, 0); }
      }

      // the added ones, numbered from 1000
      const LIST = F(0x4ac);
      c.A(0x0097b010, null, LIST);
      state(0x5e);
      let made = r.ebx = 0;
      c.A(0x007306d0, t, LIST, 0);
      m.w32(F(0x30), 0);
      for (let k = 0; k < m.i32(F(0x3c)); m.w32(F(0x30), ++k)) {
        const club = item(CLUBS, k);
        if (club === 0) continue;
        r.edi = club;
        if (m.u8(u32(club + 0xbf)) === 0) continue;
        m.w32(F(0x2c), 0);
        if (m.i32(F(0x34)) <= 0) continue;
        r.ebp = u32(made + 0x3e8);
        for (let j = 0; j < m.i32(F(0x34)); m.w32(F(0x2c), ++j)) {
          const team = item(TEAMS, j);
          if (team === 0) continue;
          r.esi = team;
          if (m.u32(u32(team + 0x4c)) !== club) continue;
          if (c.x(team, 0x1c, 1) === 0 || c.x(team, 0x30) === 0) continue;
          [[0x40, 2, 0x5f], [0x58, 3, 0x60]].forEach(([date, age, st]) => {
            const id = u32(made + 0x3e8);
            r.ebx = made++;
            r.ebp = id;
            m.w32(F(date), DATE_VT); m.w16(F(date + 4), 0); m.w16(F(date + 6), 0x76c);
            c.push(EMPTY, EMPTY, F(date), 1, 0xff000000, 0xff000000, NONE);
            state(st);
            m.w32(F(0x38), c.esp);
            const own = c.X(team, 8);
            c.push(own);
            const his = c.X(club, 8);
            c.pop(8);
            c.A(0x0072e410, DB, id, 0xf, age, 1, NONE, his, own, NONE, 0xff000000, 0xff000000, 1, F(date), EMPTY, EMPTY);
          });
          r.ebx = made; r.ebp = u32(made + 0x3e8);
          m.w32(F(0x58), DATE_VT); m.w32(F(0x40), DATE_VT);
          state(0x5e);
        }
      }
      state(3);
      c.A(DROP, LIST);
      r.esi = STR;
      for (const [k, s1, s2] of [[0x70, 0x61, 2], [0x4c, 0x62, 1], [0x64, 0x63, 0], [0x20, 0x64, NONE]]) {
        m.w32(F(k), STR);
        state(s1);
        c.A(0x009c58d0, F(k));
        state(s2);
        c.A(DROP, F(k));
      }
      undo();
      return r.eax;
    });
  });

  // ---- the ready-made tactics -------------------------------------------------------------

  // 008becc0 (a FOLDER, a version; cdecl): al 1 when it is the tactics'
  // folder: it has the first file, and before version 0xdc the second too
  def(0x008becc0, 2, 'u8', (R, _, folder, ver) => run(R, R.sp - 0x8c, (c, r, m) => {
    const E = R.sp, S = u32(E - 0x8c);
    const undo = seh(R, E, 0x00a86683);
    save(R, u32(E - 0x88), 'esi');
    folder = r.esi = u32(folder);
    const end = al => { undo(); return lo(r.eax, al); };
    if (c.a(0x00981d00, folder, 0x00eee4f8) === 0) { h('ed61'); return end(0); } // untested
    c.A(0x00981770, u32(S + 8), 0x00addd10);
    m.w32(u32(S + 0x88), 0);
    const there = c.x(folder, 0x10, u32(S + 8)) !== 0;
    m.w8(u32(S + 7), there ? 0 : 1);
    m.w32(u32(S + 0x88), NONE);
    if (!there) { h('ed61:1'); return end(0); } // untested
    if (i16(ver) < 0xdc) {
      h('ed38'); // untested
      c.A(0x00981770, u32(S + 0x44), 0x00c422a4);
      m.w32(u32(S + 0x88), 1);
      if (c.x(folder, 0x10, u32(S + 0x44)) === 0) return end(0);
    }
    return end(1);
  }));

  // the four words of a file's type (00ab60ac and 00d55970 .. 00d55979) as a
  // by-value argument behind the arguments `last`, then the file opened
  function openFile(R, c, fn, file, folder, name, slot, ...last) {
    const m = R.m;
    c.push(...last.slice().reverse());
    const TYPE = c.esp = u32(c.esp - 0x10);
    m.w32(TYPE, 0x00ab60ac);
    m.w32(u32(TYPE + 4), m.u32(0x00d55970));
    m.w32(u32(TYPE + 8), m.u32(0x00d55974));
    m.w32(slot, TYPE);
    m.w16(u32(TYPE + 0xc), m.u16(0x00d55978));
    c.push(name, folder);
    const sp = R.sp;
    R.sp = u32(c.esp - 4);
    try { c.r.eax = u32(R.call(fn, file, folder, name, TYPE, ...last)); } finally { R.sp = sp; }
    c.pop(6 + last.length);
    return (c.r.eax & 0xff) !== 0;
  }

  // 008c1650 (thiscall on a TACTICS; the folder, the file's name; ret 8): a
  // tactics file of the old form (its own first bytes, then the parts one by
  // one); a file that is not one is only closed. The original's four bytes at
  // 00c423c0 tell the old form.
  def(0x008c1650, 2, 'none', (R, t, folder, name) => run(R, R.sp - 0x470, (c, r, m) => {
    const E = R.sp, S = u32(E - 0x470), F = k => u32(S + k), FILE = F(0x28);
    const undo = seh(R, E, 0x00a86796);
    save(R, u32(E - 0x460), 'ebx', 'ebp', 'esi', 'edi');
    folder = u32(folder); name = u32(name);
    r.esi = u32(t);
    c.A(0x00401110, FILE);
    r.ebp = name;
    m.w32(F(0x46c), 0);
    if (!openFile(R, c, 0x009748e0, FILE, folder, name, F(0x24), 0, 3)) {
      h('16da'); // untested
      m.w32(FILE, 0x00ab5384);
      m.w32(F(0x46c), 1);
      c.A(0x00975390, FILE);
      undo();
      return r.eax;
    }
    const old = () => {
      if (c.a(0x009741a0, FILE, F(0x17)) === 0) { h('1901:a'); return false; } // untested
      if (c.x(FILE, 0x18, F(0x20), 4) === 0) { h('1901:b'); return false; } // untested
      if (c.a(0x009741b0, FILE, F(0x18)) === 0) { h('1901:c'); return false; } // untested
      if (c.a(0x009741a0, FILE, F(0x1f)) === 0) { h('1901:d'); return false; } // untested
      if (m.u8(F(0x17)) !== 0) { h('1901:e'); return false; } // untested
      h('1763');
      // strncmp of 4
      for (let k = 0; k < 4; k++) {
        const a = m.u8(F(0x20 + k)), b = m.u8(0x00c423c0 + k);
        if (a !== b) return false;
        if (a === 0) break;
      }
      return true;
    };
    if (old()) return no(0x008c1780);
    c.A(0x00975390, FILE);
    m.w32(F(0x46c), NONE);
    c.A(0x00401170, FILE);
    undo();
    return r.eax;
  }));

  // 008c0990 (thiscall on a TACTICS; where to say that it was an old one;
  // ret 4): the places on the pitch worked out again; the match code's port
  // (src/core/start.js), its frame not kept. Tactics from before version 10
  // stop there.
  def(0x008c0990, 1, 'none', (R, t) => { ST.formationGrid(R.m, u32(t)); return 0; });

  // 008c19a0 (thiscall on a TACTICS; the folder, the file's name; ret 8): it
  // read from a file; al 1 when that went well
  def(0x008c19a0, 2, 'u8', (R, t, folder, name) => run(R, R.sp - 0x45c, (c, r, m) => {
    const E = R.sp, S = u32(E - 0x45c), F = k => u32(S + k), FILE = F(0x14);
    const undo = seh(R, E, 0x00a86796);
    save(R, u32(E - 0x450), 'ebp', 'esi', 'edi');
    folder = u32(folder); name = u32(name);
    t = r.esi = u32(t);
    m.w8(F(0xf), 0);
    c.A(0x00401110, FILE);
    r.edi = name; r.ebp = folder;
    m.w32(F(0x458), 0);
    c.A(0x008c1650, t, folder, name);
    const end = al => { undo(); return lo(r.eax, al); };
    if (!openFile(R, c, 0x009750a0, FILE, folder, name, F(0x10), 3, 0, 0)) {
      h('1a39'); // untested
      m.w32(FILE, 0x00ab5384);
      m.w32(F(0x458), 1);
      c.A(0x00975390, FILE);
      return end(0);
    }
    m.w8(u32(t + 0x2f), m.u8(F(0x43e)));
    const ok = c.x(t, 8, FILE) !== 0;
    c.A(0x00975390, FILE);
    if (!ok) {
      h('1a77'); // untested
      m.w32(F(0x458), NONE);
      c.A(0x00401170, FILE);
      return end(0);
    }
    c.A(0x008c0990, t, F(0xf));
    if (m.u8(F(0xf)) !== 0) return no(0x008c1aad);
    m.w32(F(0x458), NONE);
    c.A(0x00401170, FILE);
    return end(1);
  }));

  // 006a5e90 (thiscall on the TACTICS manager; a file's name by value, 0x3c
  // bytes; ret 0x3c): one ready-made tactics read from its file and put into
  // the list at +8; al 1 when it was
  def(0x006a5e90, 15, 'u8', (R, t) => run(R, R.sp - 0x40, (c, r, m) => {
    const E = R.sp, S = u32(E - 0x40), DIR = u32(S + 0x10), state = v => m.w8(u32(E - 4), v);
    const undo = seh(R, E, 0x00a6b90b);
    save(R, u32(E - 0x34), 'ebx', 'esi', 'edi');
    r.ebx = 0;
    m.w32(u32(E - 4), 0);
    r.edi = u32(t + 8);
    const x = c.A(NEW, null, 0x3c8);
    m.w32(u32(S + 0xc), x);
    state(1);
    if (x === 0) return no(0x006a5ed9);
    r.esi = c.A(0x008beab0, x);
    state(0);
    c.A(0x00980d00, DIR);
    state(2);
    if (c.a(0x008becc0, null, DIR, 0xe0) === 0) {
      h('5fa9'); // untested
      state(0);
      c.A(0x0097f700, DIR);
      undo();
      return lo(r.eax, 0);
    }
    if (c.a(0x008c19a0, r.esi, DIR, u32(E + 4)) === 0) return no(0x006a5f20);     // (a message box: 00981390)
    c.X(r.edi, 4, r.esi);
    state(0);
    c.A(0x0097f700, DIR);
    undo();
    return lo(r.eax, 1);
  }));

  // 006a7de0 (thiscall on the TACTICS manager): the list at +0x28 made again:
  // for each club team its tactics, the ready-made one its manager likes
  // (its slot 0x9c, 1 to 0x15), else number 3
  def(0x006a7de0, 0, 'none', (R, t) => run(R, R.sp - 0x3f0, (c, r, m) => {
    const E = R.sp, S = u32(E - 0x3f0), F = k => u32(S + k), TAC = F(0x1c);
    const undo = seh(R, E, 0x00a6ba89), state = v => m.w8(F(0x3ec), v);
    save(R, u32(E - 0x3e4), 'ebx', 'esi', 'edi');
    r.esi = u32(t);
    const n = r.edi = m.u32(u32(m.u32(m.u32(0x00d54f2c)) + 8));
    m.w32(F(0x14), n);
    c.A(0x008beab0, TAC);
    const LIST = r.ebx = u32(t + 0x28);
    m.w32(F(0x3ec), 0);
    c.X(LIST, 0x18, 1, 1);
    r.esi = 0;
    m.w32(F(0x10), 0);
    if (i32(n) > 0) {
      saveReg(R, u32(S - 4), 'ebp');
      c.esp = u32(S - 4);
      for (let i = 0; i < i32(n); i++) {
        r.esi = i;
        const team = r.ebp = c.A(0x00732240, DB, i);
        if (team !== 0) {
          const p = c.A(NEW, null, 0x4bc);
          m.w32(F(0x18), p);
          state(1);
          if (p === 0) return no(0x006a7e7f);
          const x = r.edi = c.A(0x006a7c50, p, 0);
          state(0);
          const man = r.esi = c.A(0x0074f5b0, team, 1);
          let k = F(0xf);
          if (man !== 0) {
            const v = i8(c.X(man, 0x9c));
            if (v >= 1 && v <= 0x15) { h('7eae'); k = F(0xe); m.w8(k, c.X(man, 0x9c)); }
            else { h('7ec3'); k = F(0xd); m.w8(k, 3); }
          } else { h('7ecf'); m.w8(k, 3); }
          c.A(0x008bef10, TAC, k);
          m.w32(u32(x + 4), team);
          c.A(0x008bd120, u32(x + 0xe0), TAC);
          c.X(LIST, 4, x);
        }
        m.w32(F(0x10), i + 1);
      }
      c.esp = S;
      r.ebp = c.r0.ebp;
    }
    m.w32(F(0x3ec), NONE);
    c.A(0x004014b0, TAC);
    undo();
    return r.eax;
  }));

  // 006a8590 (thiscall on the TACTICS manager): its lists emptied, the 29
  // ready-made tactics read from their files, then 006a7de0
  const FILES = [
    0x00bfec00, 0x00bfebf8, 0x00bfebe8, 0x00bfebd8, 0x00bfebd0, 0x00bfebc0, 0x00bfebb8, 0x00bfebb0, 0x00bfeba8, 0x00bfeba0,
    0x00bfeb98, 0x00bfeb90, 0x00bfeb88, 0x00bfeb80, 0x00bfeb78, 0x00bfeb70, 0x00bfeb68, 0x00bfeb60, 0x00bfeb58, 0x00bfeb50,
    0x00bfeb48, 0x00bfeb38, 0x00bfeb2c, 0x00bfeb1c, 0x00bfeb10, 0x00bfeb08, 0x00bfeb00, 0x00bfeaf4, 0x00bfeaec,
  ];
  def(0x006a8590, 0, 'none', (R, t) => {
    const E = R.sp;
    t = u32(t);
    run(R, E - 8, (c, r, m) => {
      const S = c.esp;
      save(R, u32(E - 4), 'esi');
      r.esi = t;
      c.X(u32(t + 8), 0x18, 1, 1);
      c.X(u32(t + 0x18), 0x18, 1, 1);
      // left below by this call (its return address and the ebx 005989e0
      // saves), never written over: 006a7de0 copies them, unset, into every
      // team's TACTICS (+0x3be to +0x3c3 of it)
      m.w32(u32(E - 0xc), 1); m.w32(u32(E - 0x10), 1);
      m.w32(u32(E - 0x14), 0x006a85ae); saveReg(R, u32(E - 0x18), 'ebx');
      for (const a of FILES) {
        const N = c.esp = u32(S - 0x3c);
        m.w32(u32(S + 4), N);
        c.A(0x00981770, N, a);
        const words = Array.from({ length: 15 }, (_, i) => m.u32(u32(N + 4 * i)));
        c.esp = S;
        c.A(0x006a5e90, t, ...words);
      }
      if (m.u16(u32(t + 0x10)) !== FILES.length) no(0x006a88a7);                   // (a report: 00981500)
    });
    return at(R, E, 0x006a7de0, t);
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node) module.exports = api;
  else root.CMGameNewN4 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
