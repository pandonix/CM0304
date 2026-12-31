// W2C: the player's match, third part: the lines of a record of the match
// (008ecb60): its text taken from the game's table, its tags put in as the
// formatter's, each line bound to its people, teams and competition. Ported
// from cm0304.exe 4.1.5 by the disassembly (docs/game-w2c.md, section 29);
// src/ui/text-builder.js tells what each tag means.
//
// The texts it compares with stay in the exe: only their addresses are here.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const S08 = node ? require('./game-day-s08.js') : root.CMGameDayS08;
  const { u32, i32, i16, i8, lo, lo16, caller, regs, seh, f64, w64, save, NONE } = S08.HELP;
  const { imm } = node ? require('./game-mem.js') : root.CMGameMem;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }
  const HIT = new Set();
  const h = k => { HIT.add(k); };
  const no = a => { throw new Error('0x' + (a >>> 0).toString(16).padStart(8, '0') + ' not ported'); };

  const EVENTS = 0x00eecb9c, WSTR = 0x00ab53f8, TEXT0 = 0x00ab6849, NUMBERS = 0x00eeefe4;
  const STR = 0x0097ac30, STR_LIT = 0x0097cd70, SET_LIT = 0x0097cef0, ADD = 0x0097bb70, ADD_LIT = 0x0097bdb0, ADD_CH = 0x0097bb50;
  const OF_INT = 0x0097ef40, OF_INT_W = 0x0058c670, FIND = 0x0097c380, END = 0x0097acb0, END_W = 0x00401290, UNWRAP = 0x009c58d0;
  const UI = 0x00977690, NUMBER = 0x00979560, BIND = 0x00979650, CLEAN = 0x009776b0, UPPER = 0x0097c030;

  // the tags in the order they are looked for: [their texts' addresses], the
  // places of the texts made of them, the first state, 1 as written / 0 any
  // case, characters, what is put in, [the place of its number, its state],
  // which person or side (0 the record's first, 1 its second), upper case
  const TAGS = [
    [[0x00c43200, 0x00c431f8], [0x190, 0x4c], 3, 1, 4, 'person', [0x1f0, 5], 0],
    [[0x00c431a4, 0x00c431a0], [0x124, 0x130], 6, 1, 3, 'person', [0x2a4, 8], 0],
    [[0x00c43198, 0x00c43190], [0x13c, 0x88], 9, 0, 5, 'person', [0x208, 0xb], 0, 1],
    [[0x00c43188, 0x00c43180], [0x154, 0xa0], 0xc, 1, 4, 'person', [0x280, 0xe], 1],
    [[0x00c43178], [0xb8], 0xf, 0, 5, 'person', [0x220, 0x10], 1, 1],
    [[0x00c43174], [0x16c], 0x11, 1, 3, 'team', [0x268, 0x12], 0],
    [[0x00c43158], [0xd0], 0x13, 1, 3, 'team', [0x238, 0x14], 0],
    [[0x00c43150], [0x184], 0x15, 1, 4, 'team', [0x298, 0x16], 0],
    [[0x00c43148], [0xe8], 0x17, 1, 4, 'team', [0x250, 0x18], 0],
    [[0x00c43140, 0x00c43138], [0x100, 0x19c], 0x19, 1, 4, 'team', [0x1fc, 0x1b], 0, 1],
    [[0x00c43130], [0x1b4], 0x1c, 1, 4, 'team', [0x214, 0x1d], 1],
    [[0x00c43128], [0x118], 0x1e, 1, 4, 'team', [0x22c, 0x1f], 1],
    [[0x00c43124], [0x1cc], 0x20, 1, 3, 'value', [0x244, 0x21], 0],
    [[0x00c43120], [0x1e4], 0x22, 1, 3, 'value', [0x25c, 0x23], 0],
    [[0x00c43118], [0x64], 0x24, 1, 4, 'value', [0x274, 0x25], 1],
    [[0x00c43110], [0x148], 0x26, 1, 4, 'value', [0x28c, 0x27], 1],
    [[0x00c4310c], [0x1c0], 0x28, 1, 3, 'nth'],
    [[0x00c43108], [0x160], 0x29, 1, 3, 'value', [0x58, 0x2a], 0],
    [[0x00c43104, 0x00c43100], [0x178, 0x1a8], 0x2b, 1, 3, 'other kit'],
    [[0x00c430bc, 0x00c430b8], [0x70, 0x1d8], 0x2d, 1, 3, 'colour', 0x00d45528],
    [[0x00c430c4, 0x00c430c0], [0x94, 0x7c], 0x2f, 1, 3, 'colour', 0x00d45514],
    [[0x00c430f8], [0xac], 0x31, 1, 4, 'formation'],
    [[0x00c430f0], [0xc4], 0x32, 1, 4, 'words', 0x00c430e4],
    [[0x00c430dc], [0xdc], 0x33, 1, 4, 'words', 0x00c430d0],
    [[0x00c430cc, 0x00c430c8], [0x10c, 0xf4], 0x34, 1, 3, 'competition'],
  ];

  // which text a replay shows when it has none of its own (the two switches
  // at 008ecd01): none, the one of the match, else the report's
  function noReplayText(code) {
    if (code > 0x21f4) return (code >= 0x21f9 && code <= 0x21fe) || (code >= 0x2200 && code <= 0x2208) ? 'none' : 'report';
    if (code >= 0x21f1 || code === 0x1f5b) return 'none';
    return code === 0x1fd2 || code === 0x1fd3 || code === 0x200a ? 'match' : 'report';
  }

  // 008ecb60 (cdecl; a match, a record, the lines, how many, flags: 2 the time
  // before each, 4 the report's text, 8 the replay's; two lists of ten colours,
  // whose kits or 0, where the record's own flag goes). al: 1 when there are any
  def(0x008ecb60, 9, 'u8', (R, _t, mt, ev, out, count, flags, colA, colB, kits, flagAt) => {
    const m = R.m, E = R.sp, S = u32(E - 0x2bc), LINE = u32(S + 0x24), STATE = u32(E - 4);
    [mt, ev, out, count, colA, colB, kits, flagAt] = [mt, ev, out, count, colA, colB, kits, flagAt].map(u32);
    flags = u32(flags) & 0xff;
    const done = seh(R, E, 0x00a874c6);
    save(R, u32(E - 0x2ac), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { esi: 0 }), c = caller(R, S, r);
    const L_ = o => u32(S + o), w = (o, v) => m.w32(L_(o), v), b = (o, v) => m.w8(L_(o), v), st = v => m.w32(STATE, v);
    w(0x14, 0);
    c.A(STR, LINE);
    r.ebp = WSTR;
    w(0x24, WSTR);
    r.ebx = ev; r.edi = count;
    m.w8(count, 0);
    st(0);
    w(0x48, 0); w(0x4c, 0); w(0x3c, 0); w(0x40, 0);
    const def_ = r.esi = c.X(EVENTS, 0x24, u32(m.i16(ev) - 0x1f40));
    const quit = () => { st(NONE); c.A(END_W, LINE); done(); return 0; };
    if (m.u8(u32(def_ + 1)) !== 0) { h('ecce8'); return quit(); }
    if (kits !== 0) {
      for (let k = 0; k < 10; k++) {
        const home = m.u8(u32(ev + 0xd)) === 0;
        m.w32(u32(colA + 4 * k), m.u32(u32(kits + (home ? 0x61c : 0xca4))));
        m.w32(u32(colB + 4 * k), m.u32(u32(kits + (home ? 0x624 : 0xcac))));
      }
    }
    const v = m.i16(u32(ev + 2));
    if (v < 0 || v > m.i16(u32(def_ + 0x10)) - 1) { h('ecc61'); m.w16(u32(ev + 2), 0); }
    const texts = c.X(u32(def_ + 8), 0x24, m.u16(u32(ev + 2)));
    let text = u32(texts + 4);
    if (flags & 4) { h('ecc83'); text = u32(texts + 0x10); }                // untested
    else if (flags & 8) {                                                   // untested
      h('ecc98');
      text = u32(texts + 0x1c);
      w(0x20, text);
      if (m.u16(u32(m.u32(u32(text + 4)) + 4)) !== 0) {
        c.A(STR_LIT, L_(0x4c), 0x00c43224);
        m.w8(STATE, 1);
        const same = c.a(0x0097a7e0, text, L_(0x4c));
        r.ebx = lo(ev, same);
        m.w8(STATE, 0);
        c.A(END, L_(0x4c));
        if (same !== 0) return quit();
      } else {
        const f = noReplayText(m.i16(ev));
        if (f === 'none') return quit();
        text = u32(texts + (f === 'match' ? 4 : 0x10));
      }
    }
    w(0x20, text);
    if (m.u16(u32(m.u32(u32(text + 4)) + 4)) === 0) {
      h('eeaba');
      w(0x24, WSTR);
      st(2);
      c.A(UNWRAP, LINE);
      st(NONE);
      c.A(END, LINE);
      done();
      return 0;
    }
    m.w8(flagAt, m.u8(u32(def_ + 3)) !== 0 ? 1 : 0);
    r.esi = mt; r.ebx = out;
    const timed = flags & 2;
    b(0x37, timed);
    const line = () => u32(out + 12 * m.i8(count));
    const time = m.i32(u32(ev + 8)), value = m.u32(u32(ev + 0x10));
    if (timed) {
      h('ecda7');
      c.A(UI, line(), 0x00c43208, 0);
      r.ebp = ev;
      const t = time * f64(m, u32(mt + 0xa0f48));
      c.A(NUMBER, line(), 1, c.under([NUMBERS], () => c.ftol(0x008ecdd9, t * f64(m, 0x00be8b00))), NUMBERS);
      c.A(NUMBER, line(), 2, i32(c.under([NUMBERS], () => c.ftol(0x008ece03, t * f64(m, 0x00be8f98)))) % 0x3c, NUMBERS);
    } else c.A(SET_LIT, line(), TEXT0);
    r.ebp = text; r.esi = 0;
    const PEOPLE = 0x30, TEAMS = 0x1c;
    let people = 0, teams = 0;
    const setPeople = n => { people = n; w(PEOPLE, n); }, setTeams = n => { teams = n; w(TEAMS, n); };
    setPeople(0); setTeams(0); w(0x40, 0); b(0x1b, 0);
    const side = o => m.u32(u32(mt + 4 * m.i8(u32(ev + o)) + 0x88));

    // whether the tag is at i
    const found = (i, [names, at, s0, exact], n) => {
      const one = k => {
        c.A(STR_LIT, L_(at[k]), names[k]);
        const bits = names.length > 1 ? m.u32(L_(0x14)) | 1 << (n + k) : 0;
        if (names[0] === 0x00c430cc) r.ebp = bits;
        m.w8(STATE, s0 + k);
        if (names.length > 1) w(0x14, bits);
        return c.A(FIND, text, L_(at[k]), i, exact) === u32(i);
      };
      const last = names[0] === 0x00c430cc, quiet = last || names[0] === 0x00c430dc;
      if (last) { r.ebx = text; r.ebp = m.u32(L_(0x14)); }
      const yes = one(0) || (names.length > 1 && one(1));
      if (quiet) r.ebx = lo(names.length > 1 ? text : out, yes ? 1 : 0); else b(0x13, yes ? 1 : 0);
      if (names.length > 1) {
        st(s0);
        for (const k of [1, 0]) {
          const bit = 1 << (n + k), fl = m.u32(L_(0x14));
          if (k === 0) st(0);
          if (fl & bit) { w(0x14, fl & ~bit); if (last) r.ebp = u32(fl & ~bit); c.A(END, L_(at[k])); }
        }
      } else { m.w8(STATE, 0); c.A(END, L_(at[0])); }
      return yes;
    };
    // LINE's text with a number in it, and what follows the number
    const numbered = (what, n, [at, s]) => {
      c.A(SET_LIT, LINE, what);
      r.ebp = n;
      const p = c.A(OF_INT, L_(at), n);
      m.w8(STATE, s);
      c.A(ADD, LINE, p !== 0 ? u32(p + 4) : 0);
      m.w8(STATE, 0);
      c.A(END, L_(at));
    };
    const put = tag => {
      const [names, , , , , kind, x, which, upper] = tag;
      h('tag:' + names[0].toString(16));
      if (kind === 'person') {
        numbered(0x00c431ec, people + 1, x);
        const k = m.i8(u32(ev + 0xc + 2 * which));
        const p = m.u32(u32(side(0xd + 2 * which) + 4 * (k > 0 ? k : 0) + 0x4cc));
        w(4 * people + 0x44, p);
        const family = m.u8(u32(p + 0x784)) === 0 && i32(m.u32(u32(p + 8)) - m.u32(u32(ev + 4))) % 5 !== 0;
        c.A(ADD_LIT, LINE, family ? 0x00c431a8 : 0x00c255d0);
        c.A(ADD, line(), u32(LINE + 4));
        setPeople(people + 1);
        if (upper) b(0x1b, 1);
      } else if (kind === 'team') {
        numbered(0x00c4316c, teams + 1, x);
        w(4 * teams + 0x38, side(0xd + 2 * which));
        c.A(ADD_LIT, LINE, 0x00c4315c);
        c.A(ADD, line(), u32(LINE + 4));
        setTeams(teams + 1);
        if (upper) b(0x1b, 1);
      } else if (kind === 'value') {
        const p = c.A(OF_INT_W, L_(x[0]), u32(value + which));
        m.w8(STATE, x[1]);
        c.A(ADD, line(), p !== 0 ? u32(p + 4) : 0);
        m.w8(STATE, 0);
        c.A(END_W, L_(x[0]));
      } else if (kind === 'nth') {
        c.A(UI, LINE, 0x00ae36f0, 0);
        c.A(NUMBER, LINE, 1, value, NUMBERS);
        c.A(ADD, line(), u32(LINE + 4));
      } else if (kind === 'other kit') {
        if (kits !== 0) {
          const home = m.u8(u32(ev + 0xd)) === 1, n = 4 * m.i8(count);
          m.w32(u32(colA + n), m.u32(u32(kits + (home ? 0x61c : 0xca4))));
          m.w32(u32(colB + n), m.u32(u32(kits + (home ? 0x624 : 0xcac))));
        }
      } else if (kind === 'colour') {
        m.w32(u32(colA + 4 * m.i8(count)), m.u32(0x00d454f8));
        m.w32(u32(colB + 4 * m.i8(count)), m.u32(x));
      } else if (kind === 'formation' || kind === 'words') {
        if (kind === 'words') c.A(UI, LINE, x, 0);
        else c.A(0x00969b70, m.u32(u32(side(0xd) + 0x444)), LINE, value);
        c.A(ADD, line(), u32(LINE + 4));
      } else {
        w(0x40, m.u32(u32(mt + 0x18)));
        c.A(ADD_LIT, line(), 0x00ae3a54);
      }
    };
    // the line is whole: its tags bound
    const bound = last => {
      c.A(CLEAN, line(), 0);
      const one = (k, p) => c.A(BIND, line(), k, u32(p + 0xc), NONE);
      const his = (o, k, f) => { const x = m.u32(u32(m.u32(L_(o)) + f)); if (x !== 0) one(k, x); };
      if (last) r.esi = people;
      if (people >= 1) his(0x44, 1, 0x788);
      if (people >= 2) his(0x48, 2, 0x788);
      if (last) r.esi = teams;
      if (teams >= 1) his(0x38, 1, 0x4a8);
      if (teams >= 2) his(0x3c, last ? 2 : 1, 0x4a8);
      if (m.u32(L_(0x40)) !== 0) one(1, m.u32(L_(0x40)));
      if (m.u8(L_(0x1b)) !== 0) c.A(UPPER, line(), NONE);
      m.w8(count, m.u8(count) + 1);
    };

    const node_ = () => m.u32(u32(text + 4));
    for (let i = 0; i < m.u16(u32(node_() + 4));) {
      r.esi = i; r.ebp = text; r.ebx = out;
      const ch = m.u16(u32(m.u32(u32(node_() + 8)) + 2 * i));
      if (ch === 0x3c) {
        let n = 0, tag = null;
        for (const t of TAGS) { if (found(i, t, n)) { tag = t; break; } if (t[0].length > 1) n += 2; }
        r.ebx = out; r.ebp = text;
        if (tag) { put(tag); i += tag[4]; } else { h('ee8e0'); c.A(ADD_CH, line(), 0x3c); i++; }
      } else if (ch === 0x7c) {
        h('ee911');
        bound(false);
        setTeams(0); setPeople(0); b(0x1b, 0); w(0x40, 0);
        if (timed) {
          c.A(UI, line(), 0x00c43208, 0);
          c.A(NUMBER, line(), 1, Math.trunc(time / 0x1e0), NUMBERS);
          c.A(NUMBER, line(), 2, Math.trunc(time / 8) % 0x3c, NUMBERS);
        } else c.A(SET_LIT, line(), TEXT0);
        i++;
      } else { c.A(ADD_CH, line(), lo16(node_(), ch)); i++; }
    }
    r.esi = m.u16(u32(node_() + 4));
    c.A(STR_LIT, L_(0x58), 0x00c431e0);
    m.w8(STATE, 0x36);
    const minutes = i32(c.A(FIND, line(), L_(0x58), 0, 1)) > -1;
    b(0x37, minutes ? 1 : 0);
    m.w8(STATE, 0);
    c.A(END, L_(0x58));
    if (minutes) { h('ecfe8'); c.A(SET_LIT, line(), 0x00c431b4); }
    bound(true);
    st(NONE);
    c.A(END_W, LINE);
    done();
    return 1;
  });

  // 00969b70 (thiscall on a team; a string, a formation's number or -1 for its
  // own; ret 8): the formation in words. With all its men on and no more than
  // three off: the name its number has in the code, if any; else the men on the
  // field counted line by line
  def(0x00969b70, 2, 'u8', (R, t, out, id) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a87e70);
    t = u32(t); out = u32(out);
    save(R, u32(E - 0x40), 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: NONE, esi: out, edi: t }), c = caller(R, u32(E - 0x4c), r);
    try {
      c.A(SET_LIT, out, 0x00ab6849);
      id = i32(id) === -1 ? m.i32(u32(t + 0xd2c)) : i32(id);
      const side = m.u32(u32(t + 0x6c)), at4 = a => imm(a, 4) | 0, at1 = a => imm(a, 1);
      if (m.i32(u32(side + 0x568)) >= 0xb && m.i8(u32(t + 0x878)) <= 3) {
        const table = (add, last, bytes, jumps) => {
          const k = (id + at4(add + 1)) >>> 0;
          return k <= at1(last + 2) ? at4(jumps + 4 * (at1(bytes + k) & 0xff)) : 0;
        };
        const c5d = at4(0x00969d1d), c1e = at4(0x00969d6c), one = [
          [at4(0x00969bcc), 0x00969cf1], [at4(0x00969bdd), 0x00969c6f], [c5d, 0x00969d49], [c5d + at4(0x00969d24), 0x00969d38],
          [c5d + at4(0x00969d24) + at1(0x00969d2c), 0x00969dce], [at4(0x00969d14), 0x00969d5a], [c1e, 0x00969d8c],
          [c1e + at1(0x00969d74), 0x00969d7b], [at4(0x00969d03), 0x00969d9d], [at4(0x00969dbd), 0x00969ddf], [at4(0x00969dc4), 0x00969dce]];
        const say = one.find(([n]) => n === id);
        let at = say ? say[1] : 0;
        if (at === 0 && id < at4(0x00969bdd)) at = table(0x00969bed, 0x00969bf2, 0x0096a0d4, 0x0096a0b8);
        else if (at === 0 && id < at4(0x00969bcc)) at = table(0x00969c80, 0x00969c85, 0x0096a15c, 0x0096a144);
        else if (at === 0 && id >= at4(0x00969db6) && id <= at4(0x00969daf)) at = 0x00969df0;
        else if (at === 0 && ((id >= at4(0x00969e02) && id <= at4(0x00969e0d)) || id === at4(0x00969e14))) at = 0x00969e1e;
        if (at !== 0 && at1(at) === 0x68) c.A(SET_LIT, out, at4(at + 1));   // (a `push` of the name)
        return 1;
      }
      save(R, u32(E - 0x4c), 'ebx');
      c.esp = u32(E - 0x50);
      const from = u32(side + 0x4cc), to = u32(from + 4 * m.u8(u32(side + 0x528)));
      const BACK = u32(E - 0x3f), DEEP = u32(E + 8), MID = u32(E + 4), HIGH = u32(E - 0x3d), FRONT = u32(E - 0x3e);
      for (const a of [BACK, DEEP, MID, HIGH, FRONT]) m.w8(a, 0);
      r.edi = to; r.ebx = lo(r.ebx, 0);
      for (let p = from; p < to; p = u32(p + 4)) {
        const x = m.u32(p), on = m.u8(u32(x + 0x8a6)), at = m.u16(u32(x + 0x882));
        if ((on !== 1 && on !== 4 && on !== 7) || (at & 1) !== 0) continue;
        const wide = (at & 0x700) !== 0;
        const line = (at & 6) !== 0 || ((at & 8) !== 0 && (at & 0x880) !== 0) ? BACK : (at & 8) !== 0 ? DEEP
          : (at & 0x30) !== 0 && wide ? MID : (at & 0x40) !== 0 ? FRONT : (at & 0x20) === 0 || !wide ? MID : HIGH;
        m.w8(line, m.u8(line) + 1);
        if (line === HIGH) r.ebx = lo(r.ebx, m.u8(line));
      }
      const put = (count, state, n, sum) => {
        if (state !== 0) c.A(ADD_LIT, out, 0x00ae338c);
        c.A(OF_INT, n, u32(m.i8(count)));
        m.w32(u32(E - 4), state);
        const s = c.A(0x0097bba0, out, sum, n);
        m.w8(u32(E - 4), state + 1);
        c.A(0x0097ab00, out, s);
        m.w8(u32(E - 4), state);
        c.A(END, sum);
        m.w32(u32(E - 4), NONE);
        c.A(END, n);
      };
      const N = u32(E - 0x3c), SUM = u32(E - 0x24);
      put(BACK, 0, N, SUM);
      if (m.u8(DEEP) !== 0) put(DEEP, 2, N, SUM);
      put(MID, 4, N, SUM);
      if (m.u8(HIGH) !== 0) put(HIGH, 6, N, SUM);
      put(FRONT, 8, u32(E - 0x30), u32(E - 0x18));
    } finally { done(); }
    return 1;
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node) module.exports = api;
  else root.CMGameDayWa3 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
