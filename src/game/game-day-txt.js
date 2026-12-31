// W2D: the words of the player's news (vf 0x18 of a message: 0, a string, 0
// for the heading and 1 for the words). Each picks a sentence of the
// original's by what the message holds and binds names, numbers and dates to
// it; the sentences are read in the user's exe. Ported from cm0304.exe 4.1.5
// by the disassembly (docs/game-w2c.md, section 32). The strings are this
// function's own, so they lie in a frame of our own layout: what stays on the
// stack below a returned call is not the original's here.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const S08 = node ? require('./game-day-s08.js') : root.CMGameDayS08;
  const WG = node ? require('./game-day-wg.js') : root.CMGameDayWg;
  const GM = node ? require('./game-mem.js') : root.CMGameMem;
  const { u32, i32, i16, i8, lo, f64, f32, caller, regs } = S08.HELP;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }
  const HIT = new Set();
  const h = k => { HIT.add(k); };
  const no = a => { throw new Error('0x' + (a >>> 0).toString(16).padStart(8, '0') + ' not ported'); };
  const STRING = 0x0097ac30, STRING_VT = 0x00ab53f8, GONE = 0x00401290, OVER = 0x009c58d0, END = 0x0097acb0;
  const SAY = 0x00977690, SET = 0x0097cef0, ADD = 0x0097bdb0, JOIN = 0x0097bb70, FROM = 0x0097cd70, COPY = 0x0097ac50;
  const BIND = 0x00979650, NUMBER = 0x00979560, TEXT = 0x00979600, PLAIN = 0x00eeefe4, NONE = 0xffffffff;
  const MONEY = 0x00989610, FIXTURE = 0x00774fb0, FIXTURE_GONE = 0x00449890, FULL = 0x00ab6849;
  const NEW_PARAGRAPH = 0x00ac37c4;

  // the sentence a branch of the original pushes (6a 00: its last argument 0)
  function pushed(at) {
    for (let k = 0; k < 24; k++) if (GM.imm(u32(at + k), 1) === 0x68 && (k === 0 || GM.imm(u32(at + k - 2), 2) === 0x006a)) return GM.imm(u32(at + k + 1), 4);
    return no(at);
  }
  const target = (table, i) => GM.imm(u32(table + 4 * i), 4);
  const pick = (table, i) => pushed(target(table, i));

  // what the functions below work with: the object, the string written, a
  // frame of `room` bytes for their own strings (S(k), 0x10 each)
  function scribe(R, t, out, room = 0x100) {
    const m = R.m, E = R.sp, r = regs(R, { esi: t, edi: out }), c = caller(R, u32(E - room), r);
    const x = { R, m, c, r, t, out, E,
      d: o => m.u32(u32(t + o)), b: o => m.u8(u32(t + o)), s: o => i8(m.u8(u32(t + o))), w: o => i16(m.u16(u32(t + o))),
      S: k => u32(E - room + 0x10 + 0x10 * k),
      say: (lit, s = out) => c.A(SAY, s, lit, 0),
      set: (lit, s = out) => c.A(SET, s, lit),
      add: (lit, s = out) => c.A(ADD, s, lit),
      join: (s, to = out) => c.A(JOIN, to, u32(s + 4)),
      open: s => { c.A(STRING, s); m.w32(s, STRING_VT); return s; },
      shut: s => c.A(GONE, s),
      drop: s => { m.w32(s, STRING_VT); c.A(OVER, s); c.A(END, s); },
      filled: s => m.u16(u32(m.u32(u32(s + 4)) + 4)) !== 0,
      bind: (k, p, form = 0, s = out) => c.A(BIND, s, k, u32(p), form),
      num: (k, v, s = out) => c.A(NUMBER, s, k, u32(v), PLAIN),
      str: (k, v, s = out) => c.A(TEXT, s, k, v, PLAIN),
      name: p => (p !== 0 ? u32(p + 0xc) : 0),                       // a record's name
      money: (k, v, s = out) => { const M = u32(E - 0x10); c.A(MONEY, M, v); c.A(BIND, s, k, r.eax, NONE); },
      at: (list, i) => c.X(u32(t + list), 0x24, u32(i)),             // the record i of a list
    };
    x.rec = (k, o, s = out) => x.bind(k, x.name(x.d(o)), 0, s);      // a record of the message, or nothing
    x.must = (k, o, s = out, form = 0) => { if (x.d(o) !== 0) x.bind(k, x.name(x.d(o)), form, s); };
    x.id = o => c.X(x.d(o), 8) | 0;                                  // the number of a record
    x.sort = o => c.A(0x004143b0, u32(t + o)) & 0xffff;             // the kind of match at o
    x.tell = (v, s = out) => { if (v > 0) x.say(v, s); else if (v < 0) x.set(-v, s); };   // a sentence of game-day-txp.js
    return x;
  }
  // a message's words: body(x, part)
  function words(addr, body, room) {
    def(addr, 3, 'u8', (R, t, zero, out, part) => {
      part &= 0xff;
      h((addr & 0xffffff).toString(16) + ':' + (part ? 1 : 0));
      const x = scribe(R, u32(t), u32(out), room), v = body(x, part, u32(zero));
      return v === undefined ? 1 : v;
    });
  }
  // the first pair whose key it is, else the last value
  const by = (v, pairs, other) => { const p = pairs.find(q => q[0] === v); return p ? p[1] : other; };

  // ---- parts of several ----------------------------------------------------------------

  // 005866b0 (list, string; ret 8): the men of a transfer by name, more than three by number
  def(0x005866b0, 2, 'none', (R, t, list, out) => {
    const x = scribe(R, u32(list), u32(out)), n = x.s(8);
    if (n === 1) x.set(0x00adb7c4); else x.say(n === 2 ? 0x00afdfdc : n === 3 ? 0x00afdfb0 : 0x00bdc060);
    if (n >= 1 && n <= 3) for (let i = 0; i < n; i++) x.bind(i + 1, x.name(x.c.X(x.t, 0x24, i)));
    else if (n >= 4) x.num(1, n);
  });

  // 0041e8e0 (string; ret 4): what the board thinks (+0x3d, +0x3e: kinds of
  // it, +0x42 how content, +0x14)
  def(0x0041e8e0, 1, 'none', (R, t, out) => {
    const x = scribe(R, u32(t), u32(out));
    if (x.d(4) === 0) x.set(0x00ad5fc0);                         // untested
    const v = x.w(0x42), level = [0xbb8, 0xdac, 0x10b3, 0x1964, 0x2134, 0x251c].filter(k => v > k).length + 1;
    const kind = x.s(0x3d), of = x.s(0x3e), first = x.s(0x14);
    const block = (table, i, n) => (i >= 0 && i < n ? target(table, i) : 0);
    let lit = 0;
    h('board:' + kind + ':' + of + ':' + level);
    if (kind === 1) lit = of >= 1 && of <= 4 ? pick(0x0041eb8c, of - 1) : 0;
    else if (kind === 2) {
      const a = block(0x0041eb58, of - 1, 4);
      const some = (yes, none) => (first === 0 ? none : first === 1 || first === 2 ? yes : 0);
      if (a === 0x0041ea41) {
        const b = block(0x0041eb68, level - 4, 4);
        lit = b ? pushed(b) : some(0x00ad5990, 0x00ad5918);
      } else if (a === 0x0041ea92) {
        const b = block(0x0041eb78, level - 3, 5);
        lit = b === 0 ? 0x00ad5778 : b === 0x0041ead0 ? 0x00ad57f0 : some(b === 0x0041eaa4 ? 0x00ad58c0 : 0x00ad5860, 0x00ad57f0);
      }
    } else if (kind === 3) lit = level >= 2 ? pick(0x0041eb40, level - 2) : 0x00ad5aa8;
    else if (level < 2) lit = 0x00ad5cd8;
    else if (target(0x0041eb28, level - 2) === 0x0041e961) lit = of >= 3 && of <= 4 ? 0x00ad5f60 : 0x00ad5f08;
    else lit = pick(0x0041eb28, level - 2);
    if (lit) x.say(lit);
    x.must(1, 4);
  });

  // 007248c0 (cdecl: string, job, not as a player, short; -> the string): a
  // man's job in words, his playing (bit 0) before it
  const JOBS = [[[4], 0x00c0bca8, 0x00c0bc9c], [[6], 0x00c0bc6c, 0x00c0bc60], [[0xa], 0x00c0bc2c, 0x00c0bc14], [[8], 0x00c0bbe0, 0x00c0bbcc],
    [[0x18], 0x00c0bb9c, 0x00c0bb8c], [[0x1a, 0x1c], 0x00c0bb58, 0x00c0bb44], [[0x10, 0x12], 0x00c0bb1c, 0x00ae4118], [[0x14], 0x00c0bae8, 0x00c0bad4],
    [[2], 0x00c0bab0, 0x00af5e2c], [[0xe], 0x00c0ba8c, 0x00af5e34], [[0xc], 0x00c0ba64, 0x00af5e24], [[0x16], 0x00c0ba40, 0x00c0ba38]];
  def(0x007248c0, 4, 'u32', (R, t, out, job, notPlayer, short) => {
    out = u32(out); job &= 0xff; notPlayer &= 0xff; short &= 0xff;
    const x = scribe(R, 0, out), A = x.S(0), B = x.S(1), SPACE = 0x00aed62c;
    x.c.A(FROM, A, FULL);
    x.open(B);
    if (notPlayer === 0 && (job & 1) !== 0) {
      h('job:player');                                           // untested
      const lit = short ? 0x00c0bcd8 : 0x00af440c;
      if (x.filled(A)) x.add(SPACE, A);
      x.c.A(0x0097d920, A, lit, 0);
      x.say(lit, B);
    }
    const j = JOBS.find(q => q[0].includes(job & 0xfe));
    if (j) {
      h('job:' + (job & 0xfe));
      if (x.filled(A)) x.add(SPACE, A);
      x.say(short ? j[1] : j[2], B);
      x.join(B, A);
    }
    x.c.A(COPY, out, A);
    x.shut(B);
    x.c.A(END, A);
    return out;
  }, { cdecl: true });

  // 00975c70 (cdecl: days, string; -> how many): a time in days, weeks, months or years
  def(0x00975c70, 2, 'u16', (R, t, days, out) => {
    days = i32(days);
    if (days < 0) { h('time:none'); return 0xffff; }             // untested
    const x = scribe(R, 0, u32(out)), m = x.m, A = x.open(x.S(0));
    const unit = [[0x2d0, 0x00c4579c, 0x00c45794, 0x00c4578c, 0x00975d09], [0x1e, 0x00c45788, 0x00af1564, 0x00c45780, 0x00975d75],
      [7, 0x00c4577c, 0x00af1574, 0x00c45774, 0x00975ddb], [0, 0, 0x00c4576c, 0x00c45764, 0x00975dfd]].find(k => days >= k[0]);
    h('time:' + unit[0]);
    let v = days;
    if (unit[1]) {
      v = Math.fround(days * f32(m, unit[1]));
      if (v - Math.trunc(v) >= f64(m, 0x00ab5ec8)) v += f64(m, 0x00ab62b8);
    }
    const n = i16(x.c.ftol(u32(unit[4] + 5), v) & 0xffff);
    x.say(n > 1 ? unit[2] : unit[3], A);
    x.say(n > 1 ? 0x00c4574c : 0x00aeb718);
    if (n > 1) x.num(1, n);
    x.str(1, A);
    x.shut(A);
    return n & 0xffff;
  }, { cdecl: true });

  // 00612090 (cdecl: a team, its standing, competition, the aim, stage, the
  // next competition, string, two flags): what is expected of a new manager
  def(0x00612090, 9, 'u8', (R, t, team, standing, comp, aim, stage, next, out, all, short) => {
    team = u32(team); comp = u32(comp); next = u32(next); out = u32(out); standing = i16(standing & 0xffff);
    if (team === 0) { h('aim:none'); return 0; }                 // untested
    const x = scribe(R, 0, out, 0x180), c = x.c;
    if ((all & 0xff) === 0) { h('aim:part'); x.say(0x00bf3d04); x.bind(1, team + 0xc); return 1; }   // untested
    const brief = (short & 0xff) !== 0, nation = form => x.bind(1, x.name(c.A(0x0074d2f0, team)), form);
    if (comp === 0) { x.say(brief ? 0x00bf4270 : 0x00bf41e8); nation(0); return 1; }
    const [targets, kinds] = brief ? [0x00612548, 0x00612558] : [0x00612564, 0x00612574];
    const kind = u32(aim) <= 8 ? GM.imm(u32(kinds + aim), 1) : 3;
    h('aim:' + (brief ? 1 : 0) + ':' + kind);
    if (kind > 3 || (brief ? 0x0061228f : 0x006124cd) !== target(targets, 3)) no(0x00612558);
    const high = standing > 0x1676, mid = standing > 0x109a;
    if (kind === 1) {                                            // to reach a stage
      x.say(brief ? (high ? 0x00bf40f8 : mid ? 0x00bf40bc : 0x00bf4078) : high ? 0x00bf3e88 : mid ? 0x00bf3e20 : 0x00bf3da8);
      const F = x.S(0);
      x.bind(1, c.A(FIXTURE, F, comp, stage, 0, 0), NONE);
      c.A(FIXTURE_GONE, F);
      if (!brief) nation(0);
    } else if (kind === 2) {                                     // to qualify for another
      x.say(brief ? (high ? 0x00bf4170 : 0x00bf4134) : high ? 0x00bf3f58 : 0x00bf3ef0);
      x.bind(1, x.name(next));
      if (!brief) nation(NONE);
    } else if (kind === 0) {                                     // to win it
      x.say(brief ? 0x00bf41b4 : 0x00bf3fc8);
      x.bind(1, comp + 0xc);
      if (!brief) nation(NONE);
    } else {
      x.say(brief ? 0x00bf4028 : 0x00bf3d30);
      if (!brief) nation(0);
      x.bind(1, comp + 0xc);
    }
    return 1;
  }, { cdecl: true });

  // ---- what a name leads to ------------------------------------------------------------

  // a name's third function (an action, one more; ret 8): what a click and a
  // context click on it do, two records put into the string's own. links():
  // [[key, number], ...] or 0; the first for the click. order: the records made
  const LINK = 0x00986090, UNLINK = 0x00982fd0, WORD = 0x009852a0, WHOLE = 0x00985240, RECORD_GONE = 0x00986400;
  const CLICK = [0x4c494e4b, 0x636c6b65], CONTEXT = [0x47455441, 0x636f6e78];
  function link(addr, links, order = [CLICK, CONTEXT]) {
    def(addr, 2, 'u8', (R, t, to) => {
      const E = R.sp, x = scribe(R, u32(t), u32(to)), { c } = x, tmp = u32(E - 0x10), recs = [u32(E - 0x40), u32(E - 0x60)];
      const keys = links(x);
      if (!keys) { h('link:none'); return 0; }
      order.forEach(([what, key], k) => {
        const rec = recs[k], put = (into, id) => { c.A(LINK, into, id, tmp); c.A(UNLINK, tmp); };
        c.A(0x00436b10, rec, what);
        for (const [id, v] of what === CLICK[0] ? keys : keys.slice(0, 1)) { c.A(WHOLE, tmp, v); put(rec, id); }
        c.A(WORD, tmp, 0x7363726e);
        put(rec, 0x65767467);
        c.A(0x00983dd0, tmp, rec);
        put(x.out, key);
      });
      for (let k = order.length - 1; k >= 0; k--) c.A(RECORD_GONE, recs[k]);
      return 1;
    });
  }
  const own = (x, key) => [[key, x.m.u32(u32(x.t - 4))]], NATION = 0x6e61746e, COMP = 0x636f6d70;
  link(0x00492360, x => own(x, 0x70657273));                     // a person
  link(0x00492960, x => x.d(0x7c) !== 0 && own(x, NATION));      // a nation
  link(0x004926c0, x => own(x, COMP));                           // a competition
  link(0x00492b30, x => {                                        // a club, or the nation of a national side
    const club = (x.c.X(u32(x.t - 0xc), 0x18) & 0xff) !== 0;
    return club ? x.d(0x90) !== 0 && own(x, 0x636c7562) : x.d(0x7c) !== 0 && own(x, NATION);
  });
  link(0x00492f10, x => {                                        // a match's name: competition, stage, group
    const id = o => (x.d(o) !== 0 ? x.m.u32(u32(x.d(o) + 8)) : NONE);
    return x.d(8) !== NONE && [[COMP, x.d(8)], [0x636d736e, id(0xc)], [0x6373736e, id(0x10)]];
  }, [CONTEXT, CLICK]);
  link(0x00492870, x => own(x, 0x61777264), [CLICK]);            // an award: a click only

  // 00978a30: the marks of the links (1 ... 2) taken out of a string
  def(0x00978a30, 0, 'none', (R, t) => {
    const x = scribe(R, u32(t), 0), { c, m } = x, q = () => x.d(4), len = () => m.u16(u32(q() + 4));
    const find = (i, ch) => { const n = len(), at = m.u32(u32(q() + 8)); while (i < n && m.u16(u32(at + 2 * i)) !== ch) i++; return Math.min(i, n); };
    const cut = (a, b) => m.w32(u32(x.t + 4), c.A(0x00481400, q(), a, b));
    let end = len(), i = find(0, 1);
    while (i < end) {
      const next = find(i + 1, 1);
      if (next >= end) { cut(i, next - 1); return; }
      const close = find(i + 1, 2);
      if (close < next) {
        const n = next - close - 1;
        c.A(0x0097bc80, x.t, next);
        cut(i, close);
        end += n - next + i - 1;
        i += n;
      } else { h('marks:open'); cut(i, next); end += i - next - 1; }   // untested
      i = find(i, 1);
    }
  });

  // 00979df0 (an owner of room, a size, a length; ret 0xc): a string's node
  // on room it hands out
  def(0x00979df0, 3, 'u32', (R, t, from, size, n) => {
    const x = scribe(R, u32(t), 0), { c, m } = x;
    const o = c.X(u32(from), 0x14, u32(size), u32(n), u32(x.t + 8), u32(x.t + 6));
    c.X(o, 0x24, x.t);
    m.w16(u32(x.t + 4), n);
    m.w16(x.t, 1);
    return x.t;
  });

  // ---- money ---------------------------------------------------------------------------

  // 0098b530 (string, form; ret 8): an amount in the currency in use. At
  // 00eef140 on, set at the start: how many figures stand together (+0), one
  // figure or two before the short word (+0xa0), the point (+0xb0), the mark
  // between groups (+0xb4), the marks and words of the currency
  def(0x0098b530, 2, 'u8', (R, t, out, form) => {
    form = u32(form);
    const x = scribe(R, u32(t), u32(out)), { c, m } = x, [A, B, C, T, U] = [0, 1, 2, 3, 4].map(x.S);
    const has = lit => WG.strstr(R, form, lit) !== 0, over = (...l) => l.forEach(s => c.A(END, s));
    const BEFORE = 0x00eef230;
    for (const s of [A, B, C]) c.A(STRING, s);
    const only = has(0x00d44980) ? BEFORE : has(0x00d4498c) ? 0x00eef220 : 0;
    if (only) { h('cash:mark'); c.A(0x0097ab00, x.out, only); over(C, B, A); return 0; }   // untested
    const round = has(0x00d44940) ? 4 : has(0x00d4494c) ? 8 : has(0x00d44958) ? 0x10 : 0x20;
    const low = c.A(0x0098af30, x.t, u32((form & 0xffffff00) | round));
    let v = Number(BigInt.asIntN(64, (BigInt(u32(R.edx)) << 32n) | BigInt(u32(low))));
    const minus = v < 0;
    if (minus) v = -v;
    { const w = new DataView(new ArrayBuffer(8)); w.setFloat64(0, v); c.A(0x0097cf80, null, C, 0x00c47f14, w.getUint32(4), w.getUint32(0)); }
    if (has(0x00d44974)) { h('cash:number'); c.A(0x0097ab00, x.out, C); over(C, B, A); return 0; }   // untested
    const chars = m.u16(u32(m.u32(u32(C + 4)) + 4)), by3 = m.u8(0x00eef140), q = Math.trunc(chars / by3), rest = chars % by3;
    c.A(0x0097ab00, A, BEFORE);
    const piece = (a, b) => { const p = c.A(0x0097cb50, C, T, u32(a), u32(b)); c.A(JOIN, A, u32(p + 4)); c.A(END, T); };
    const point = () => c.A(0x0097bb50, A, m.u16(0x00eef1f0));
    const long = has(0x00d44964), groups = q + (rest ? 1 : 0);
    h('cash:' + (long ? 'long' : groups + ':' + (rest !== 0)));
    if (long) {
      const mark = x.S(5);
      for (let i = 1; i <= (rest === 0 ? (q - 1) & 0xff : q); i++) {
        m.w32(mark, m.u32(0x00eef1f4));
        m.w32(u32(C + 4), c.A(0x004b19f0, m.u32(u32(C + 4)), chars - by3 * i, mark, 1));
      }
      x.join(C, A);
    } else if (groups === 1) x.join(C, A);
    else if (groups === 2 && m.u8(0x00eef1e0) !== 0) { piece(0, rest - 1); point(); piece(rest, by3 + rest - 1); }
    else {
      const digit = i => c.A(0x0050b1d0, C, i) & 0xffff;
      if (rest === 0) piece(0, by3 - 1);
      else {
        piece(0, rest - 1);
        if (digit(rest + 1) !== 0x30) { point(); piece(rest, rest + 1); } else if (digit(rest) !== 0x30) { point(); piece(rest, rest); }
      }
      if (groups < 2 || groups > 5) { h('cash:none'); over(C, B, A); return 0xff; }   // untested
      c.A(JOIN, A, [0x00eef240, 0x00eef218, 0x00eef258, 0x00eef208][groups - 2]);
    }
    c.A(JOIN, A, 0x00eef224);
    if (minus) {
      h('cash:minus');                                           // untested
      c.A(0x0097ab00, A, c.A(0x0097bba0, c.A(FROM, U, 0x00ae338c), T, A));
      over(T, U);
    }
    c.A(0x0097ab00, B, A);
    c.A(0x0097ab00, x.out, B);
    over(C, B, A);
    return 0;
  });

  // 00765640 (cdecl: an amount a week, string, how: 2 long, 4 alone, 8 the
  // one form or the other, 0x20 not rounded): a wage, by the week, month or year
  def(0x00765640, 3, 'none', (R, t, v, out, how) => {
    const x = scribe(R, 0, u32(out)), { c, m } = x, M = x.S(1);
    v = i32(v); how &= 0xff;
    c.A(MONEY, M, v);
    const A = x.open(x.S(0));
    if (how & 2) {
      const low = c.A(0x0098abb0, null, 0, 0, 8, 0, 0), high = i32(R.edx);
      if (high > 0 || (high === 0 && u32(low) > 0x190)) { h('wage:short'); how = (how & 0xfd) | 1; }   // untested
    }
    const per = m.u8(0x00d22611), whole = (how & 0x20) !== 0;
    h('wage:' + per + ':' + (how & 0x2e));
    if (per !== 1) m.w32(u32(M + 4), Math.imul(v, per === 2 ? 4 : 0x34));
    const small = per === 1 || per === 2;
    x.set((how & 2) ? (whole ? 0x00c13bf0 : small ? 0x00c13bd4 : 0x00bff1c0) : whole ? 0x00c13bb8 : small ? 0x00af7408 : 0x00af46c0, A);
    x.bind(1, M, NONE, A);
    if (how & 4) c.A(0x0097ab00, x.out, A);
    else {
      const lits = (how & 8) ? [0x00c13b34, 0x00c13b8c, 0x00c13b60] : [0x00c13a98, 0x00c13b00, 0x00c13acc];
      x.say(lits[small ? per : 0]);
      x.str(1, A);
    }
    x.drop(A);
  }, { cdecl: true });

  // 00773e30 (string, team, how many now or -1, of the team; ret 0x10): a
  // rule on the squad. Per rule: the sentences [of the team, for one; of any
  // squad, for one], then what it binds
  const RULES = new Map();
  const rule = (kinds, lits, more) => kinds.forEach(k => RULES.set(k, Object.assign({ lits }, more)));
  rule([1], [0x00c16fb8, 0x00c16f7c, 0x00c16f38, 0x00c16ef8]);
  rule([2, 3, 4], [0x00c16e88, 0x00c16e38, 0x00c16df0, 0x00c16db0]);
  rule([5, 6, 7], [0x00c16c20, 0x00c16bd8, 0x00c16b90, 0x00c16b58]);
  rule([8], [0x00c168a8, 0x00c16858, 0x00c16810, 0x00c167d0]);
  rule([0x12], [0x00c16b08, 0x00c16ac0, 0x00c16a80, 0x00c16a4c]);
  rule([0x1e], [0x00c169f8, 0x00c169b0, 0x00c16950, 0x00c16900]);
  rule([0x11], [0x00c15ba8, 0x00c15b58, 0x00c15b10, 0x00c15ad8]);
  rule([0x18], [0x00c15a80, 0x00c15a30, 0x00c159e8, 0x00c159ac]);
  [[9, 0x00c16788, 0x00c16750], [0xa, 0x00c16700, 0x00c166c0], [0xb, 0x00c16668, 0x00c16620], [0xc, 0x00c165d0, 0x00c16594], [0x19, 0x00c16540, 0x00c164f8],
    [0x1a, 0x00c164a0, 0x00c16458], [0xd, 0x00c16408, 0x00c163cc], [0x1b, 0x00c16378, 0x00c16330], [0x1c, 0x00c162d8, 0x00c16290]].forEach(([k, a, b]) => rule([k], [a, a, b, b]));
  rule([0x10, 0x16, 0x17], [0x00c16158, 0x00c160f8, 0x00c160a8, 0x00c16060], { age: k => (k === 0x10 ? 0x15 : k) });
  rule([0x1d], [0x00c16000, 0x00c15fa8, 0x00c15f58, 0x00c15f10], { age: () => 0x15 });
  rule([0x13], [0x00c15ea0, 0x00c15e38, 0x00c15dd8, 0x00c15d88], { nation: true });
  rule([0x14], [0x00c15d18, 0x00c15cb0, 0x00c15c50, 0x00c15c00], { nation: true });
  def(0x00773e30, 4, 'u8', (R, t, out, team, now, ofTeam) => {
    const x = scribe(R, u32(t), u32(out)), { c } = x, A = x.S(0), kind = x.s(0), v = i32(x.d(4));
    team = u32(team); now = i32(now); ofTeam = (ofTeam & 0xff) !== 0;
    x.open(A);
    h('rule:' + kind + (ofTeam ? ':team' : ''));
    if (u32(kind) > 0x1e) { x.shut(A); return 0; }
    const its = () => { if (team !== 0) x.bind(1, team + 0xc); };
    if (kind === 0) {                                            // what the squad may earn
      x.say(ofTeam ? 0x00c170c8 : now === -1 ? 0x00c17000 : 0x00c17050);
      [v, now].forEach((k, i) => { c.A(0x00765640, null, Math.trunc(k / 0x34), A, 0x32); x.str(i + 1, A); });
      its();
    } else if (kind === 0xe) { x.say(ofTeam ? 0x00c16238 : 0x00c161f8); its(); } else if (kind === 0xf) x.say(0x00c161c0);
    else {
      if (kind === 0x15) {                                       // foreign players
        const lit = ofTeam && v > 1 ? 0x00c16d60 : ofTeam && v === 1 ? 0x00c16d18 : v > 1 ? 0x00c16cd4 : v === 1 ? 0x00c16ca0 : v === 0 ? 0x00c16c74 : 0;
        if (lit) x.say(lit);
      } else x.say(RULES.get(kind).lits[(ofTeam ? 0 : 2) + (v === (kind === 1 && ofTeam ? -1 : 1) ? 1 : 0)]);
      const more = RULES.get(kind) || {};
      x.num(1, v);
      its();
      if (more.nation && team !== 0) { const p = c.A(0x0074d2f0, team); x.bind(1, p !== 0 ? c.A(0x0074d2f0, team) + 0xc : 0); }
      if (more.age) x.num(2, more.age(kind));
      if (now > -1) { x.say(0x00c16edc, A); x.num(1, now, A); x.join(A); }
    }
    x.shut(A);
    return 1;
  });

  // ---- competitions --------------------------------------------------------------------

  words(0x00550a50, (x, part) => {                               // a group drawn
    const F = x.S(1), n = x.s(0x2c);
    if (!part) { x.c.A(FIXTURE, F, x.d(0x38), x.d(0x3c), 0, 0); x.say(0x00b103e0); x.bind(1, F); return; }
    const A = x.open(x.S(0));
    x.c.A(FIXTURE, F, x.d(0x38), x.d(0x3c), x.d(0x40), 0);
    x.say(by(n, [[1, 0x00b109b0], [2, 0x00b10910], [3, 0x00b10858], [4, 0x00b10790], [5, 0x00b106b8], [6, 0x00b105d0], [7, 0x00b104d8]], 0x00b10460));
    x.rec(1, 0x20);
    x.bind(1, F);
    x.rec(1, 0x38);
    for (let i = 0; i < n; i++) x.bind(i + 2, x.name(x.at(0x24, i)));
    if (!(x.w(0x36) === 0x76c && x.w(0x34) === 0)) { x.say(0x00b10430, A); x.bind(1, x.t + 0x30, NONE, A); }
    x.join(A);
    x.drop(A);
  });
  words(0x0054ef50, (x, part) => {                               // players to register
    const k = x.b(0x28), most = x.s(0x29), now = x.s(0x2b);
    h('register:' + k);
    if (!part) {
      const lit = by(k, [[1, 0x00b0a374], [2, 0x00b0a2b0], [4, 0x00b0a2b0], [3, 0x00b0a33c], [5, 0x00b0a2e4], [6, 0x00b0a2e4], [7, 0x00b0a308]], 0);
      if (lit) x.say(lit);
      x.rec(1, 0x20);
      return;
    }
    const some = (a, b, c) => (now === 0 ? a : now + 1 === most ? b : c);
    const lit = by(k, [[1, 0x00b0a890], [2, some(0x00b0a818, 0x00b0a7a8, 0x00b0a730)], [4, some(0x00b0a6b8, 0x00b0a648, 0x00b0a5d0)],
      [3, 0x00b0a548], [5, 0x00b0a4d0], [6, 0x00b0a450], [7, 0x00b0a3d8]], 0);
    if (lit) { x.say(lit); x.num(1, k === 2 || k === 4 ? most - now : k === 3 ? x.s(0x2a) : most); }
    if ((x.c.X(x.t, 0x34) & 0xff) !== 0xfe) {
      const A = x.open(x.S(0));
      x.say(0x00b0a3b0, A);
      x.join(A);
      x.shut(A);
    }
    x.rec(1, 0x20);
    x.rec(1, 0x24);
  });
  words(0x0054f440, (x, part) => {                               // prize money
    const k = x.s(0x44);
    if (!part) x.say(0x00b0a920); else if (k >= 0 && k <= 8) x.say(pick(0x0054f588, k));
    x.rec(1, 0x20);
    x.money(1, x.d(0x40));
    x.bind(1, x.t + 0x28);
    const comp = () => x.c.A(0x00775140, x.t + 0x28);
    if (comp() !== 0) x.bind(1, x.name(comp()));
    x.must(2, 0x24);
  });
  words(0x0054f8f0, (x, part) => {                               // a match moved
    x.say(!part ? 0x00b0ae68 : x.b(0x5c) ? 0x00b0af90 : 0x00b0aea0);
    x.rec(1, 0x20);
    x.rec(2, 0x24);
    if (!part) return;
    x.bind(1, x.t + 0x28);
    x.bind(1, x.t + 0x40, NONE);
    x.must(3, 0x48);
    x.must(4, 0x4c);
    x.bind(2, x.t + 0x54, NONE);
    x.must(1, 0x50);
  });
  words(0x00552090, (x, part) => {                               // who the winners meet
    if (!part) { x.say(0x00b09af0); x.bind(1, x.t + 0x20); return; }
    const of = i => x.m.u32(u32(x.c.X(u32(x.t + 0x38), 0x20, i)));
    x.say(of(1) !== 0 && of(3) !== 0 ? 0x00b11098 : of(1) !== 0 ? 0x00b11030 : 0x00b10fc8);
    x.bind(1, x.t + 0x20);
    for (let i = 0; i < x.s(0x40); i++) if (of(i) !== 0) x.bind(i + 1, x.name(of(i)));
  });
  words(0x005747d0, (x, part) => {                               // called up
    x.say(part ? 0x00b912a8 : 0x00b91270);
    x.rec(1, 0x24);
    x.rec(1, 0x20);
  });

  // ---- transfers -----------------------------------------------------------------------

  words(0x0058a130, (x, part) => {                               // an offer accepted
    if (!part) { x.say(0x00be0ac0); x.must(1, 0x20); return; }
    const A = x.open(x.S(0)), k = x.b(0x2c);
    h('accepted:' + k);
    x.say(x.d(0x30) !== 0 ? (x.d(0x28) !== 0 ? by(k, [[3, 0x00be0ff0], [4, 0x00be0f80]], 0x00be0f18) : by(k, [[3, 0x00be0ec0], [4, 0x00be0e68]], 0x00be0e10))
      : by(k, [[3, 0x00be0db8], [4, 0x00be0d60], [6, 0x00be0d00], [5, 0x00be0ca0]], 0x00be0c50));
    const why = by(x.w(0x2e), [[0x50, 0x00be0c10], [0x51, 0x00be0bc8], [0x52, 0x00be0b78], [0x53, 0x00be0b34], [0x54, 0x00be0ae8]], 0);
    if (why) x.say(why, A);
    if (x.filled(A)) { x.add(NEW_PARAGRAPH); x.join(A); }
    x.must(1, 0x28);
    x.must(1, 0x30);
    x.must(2, 0x24);
    x.must(1, 0x20);
    x.shut(A);
  });
  words(0x005847c0, (x, part) => {                               // waiting for a permit
    x.say(!part ? 0x00bda900 : i32(x.d(0x18)) % 2 !== 0 ? 0x00bda9b8 : 0x00bda938);
    x.rec(1, 0x20);
    if (part) { x.rec(1, 0x24); x.bind(1, x.t + 0x28, NONE); }
  });
  words(0x00584da0, (x, part) => {                               // the time for transfers
    const [a, b, c] = [0x25, 0x26, 0x27].map(o => x.b(o) !== 0);
    const k = a ? (c ? 2 : 3) : b && c ? 0 : !b && c ? 1 : 3;
    h('window:' + k);
    x.say((part ? [0x00bdaf98, 0x00bdaf50, 0x00bdaf08, 0x00bdaea0] : [0x00bdae88, 0x00bdae70, 0x00bdae50, 0x00bdae34])[k]);
    if (part) x.rec(1, 0x20);
  });
  words(0x00584ef0, (x, part) => {                               // a transfer off
    x.say(!part ? 0x00bdafdc : x.d(0x28) !== 0 ? 0x00bdb078 : 0x00bdb008);
    x.rec(1, 0x20);
    if (part) { x.must(1, 0x28); x.rec(2, 0x24); }
  });
  words(0x00588770, (x, part) => {                               // a transfer agreed
    if (!part) { x.say(0x00bdde70); x.rec(1, 0x24); x.rec(1, 0x20); return; }
    const A = x.open(x.S(0)), B = x.open(x.S(1));
    x.c.A(0x005866b0, x.t, u32(x.t + 0x44), A);
    const now = i32(x.d(0x2c)), all = i32(x.d(0x34)), men = x.b(0x4c) !== 0, more = x.b(0x50) !== 0;
    x.say(all > now ? (men ? 0x00bde260 : 0x00bde320)
      : now > 0 ? (men ? (more ? 0x00bde008 : 0x00bddf50) : more ? 0x00bde1d8 : 0x00bde160)
        : men ? 0x00bddea0 : x.d(0x28) !== 0 ? 0x00bde108 : 0x00bde0c8);
    x.say(0x00aea878, B);
    x.join(B);
    x.rec(1, 0x20);
    x.rec(1, 0x24);
    x.must(2, 0x28);
    x.money(1, x.d(0x34));
    x.bind(1, x.t + 0x38, NONE);
    x.str(1, A);
    x.shut(B);
    x.shut(A);
  });

  // a paragraph's mark, then what a string holds
  function paragraph(x, A, T) {
    x.c.A(FROM, T, NEW_PARAGRAPH);
    x.join(T);
    x.c.A(END, T);
    x.join(A);
  }
  words(0x0058b4f0, (x, part) => {                               // a transfer that waits, or is off
    const { c, t } = x, [A, B, C, T] = [0, 1, 2, 3].map(x.S), k = x.b(0x3c), off = x.b(0x3d);
    h('waits:' + off + ':' + k);
    for (const s of [A, B, C]) x.open(s);
    if (!part) {
      const last = [[0x00be5930, 0x00be5850], [0x00be5628, 0x00be54b8], [0x00be57f8, 0x00be5680]][off === 0 ? 0 : off === 2 ? 2 : 1];
      const between = [[0x00be58f4, 0x00be58bc, 0x00be5884], [0x00be55d0, 0x00be5570, 0x00be5510], [0x00be57a0, 0x00be5740, 0x00be56e0]][off === 0 ? 0 : off === 2 ? 2 : 1];
      const from = [-1, 0, 2, 1][i8(k) - 3];
      if (from === -1) x.say(last[0]);
      else {                                                     // (each goes on into the next: the last one stays)
        if (from !== undefined) for (const lit of between.slice(from)) x.say(lit);   // untested
        x.say(last[1]);
      }
      x.must(1, 0x24);
      x.must(1, 0x20);
    } else {
      const men = x.s(0x48), paid = i32(x.d(0x30)), all = i32(x.d(0x4c)), plain = x.b(0x50) === 0, more = x.b(0x51) !== 0;
      c.A(0x005866b0, t, u32(t + 0x5c), C);
      if (off === 0) {
        const known = k === 3 ? 0x00be63d0 : k === 4 ? (x.d(0x28) !== 0 ? 0x00be6378 : 0x00be6330) : k === 6 ? 0x00be62c8 : k === 5 ? 0x00be6258 : 0;
        if (known) x.say(known);
        else {
          if (men !== 0) { x.say(men === 1 ? 0x00be624c : 0x00bdc060, B); x.num(1, men, B); }
          x.say(all > paid && plain ? (men === 0 ? (more ? 0x00be61c8 : 0x00be6150) : more ? 0x00be6080 : 0x00be5fb8)
            : men === 0 ? (paid > 0 && plain ? 0x00be5f40 : x.d(0x28) !== 0 ? 0x00be5ee0 : 0x00be5e90)
              : paid > 0 ? (more ? 0x00be5dc8 : 0x00be5d10) : 0x00be5ca0);
        }
        if (!(x.w(0x5a) === 0x76c && x.w(0x58) === 0)) { x.say(0x00aea878, A); x.bind(1, t + 0x54, NONE, A); x.join(A); }
      } else {
        x.say(off === 2 ? by(k, [[3, 0x00be5bd8], [4, 0x00be5c18]], 0x00be5c58) : by(k, [[3, 0x00be5b00], [4, 0x00be5b48]], 0x00be5b90));
        x.must(1, 0x24);
        const why = x.w(0x3e);
        h('waits:why:' + why);
        if (why === 0x29) c.A(0x00773e30, u32(t + 0x40), A, x.d(0x2c), NONE, 0);
        else if (why === 0x24) { x.say(0x00bda478); x.rec(3, 0x2c); x.rec(1, 0x20); }
        else if (why === 3) { x.say(0x00be5aa0); x.rec(1, 0x24); x.rec(1, 0x20); }
        if (x.filled(A)) paragraph(x, A, T);
        if (off === 1 && x.b(0x1c) >= 0xfd && x.b(0x1c) !== 0xff) { h('waits:ask'); x.say(0x00be5a7c, A); paragraph(x, A, T); }
      }
      const box = c.X(t, 0x34) & 0xff;
      h('waits:box:' + box);
      const tell = (lit, k_, o) => { x.say(lit, A); x.must(k_, o, A); x.join(A); };
      if (box === 4 || box === 0x14) tell(0x00be596c, 3, 0x2c);
      else if ([3, 5, 0x11, 0x13].includes(box)) tell(0x00be5998, 3, 0x2c);
      else if (box === 0xd) tell(0x00be5a3c, 3, 0x2c);
      else if (box === 0xc) {
        x.say(0x00be5a14, A);
        x.join(A);
        const why = x.w(0x3e);
        if (why === 0x29) { c.A(0x00773e30, u32(t + 0x40), A, x.d(0x2c), NONE, 1); x.join(A); }
        else if (why === 3) tell(0x00be59c8, 1, 0x2c);
        else if (why === 0x24) tell(x.d(0x28) !== 0 ? 0x00bda4e0 : 0x00bda478, 3, 0x2c);
        else x.join(A);
      }
      if ([0x14, 0x11, 0x13].includes(box)) { x.say(0x00bdc0d8, A); x.join(A); }
      x.must(1, 0x28);
      x.must(2, 0x24);
      x.must(1, 0x20);
      if (x.filled(B)) x.str(1, B);
      x.money(1, all > paid && !more ? all : paid);
    }
    for (const s of [C, B, A]) x.drop(s);
  });

  // an offer turned down (+0x38 why, +0x3a yours, +0x3c for a part of him,
  // +0x3d 2: by his club, 3: taken back, +0x3e what for): the sentences by
  // [a competition's side: yours, not; a team: yours, not]
  words(0x005826a0, (x, part) => {
    const { c } = x, why = x.w(0x38), side = x.b(0x3d), k = x.b(0x3e), yours = x.b(0x3a) !== 0, paid = x.d(0x2c) !== 0;
    h('refused:' + side + ':' + k + ':' + why + ':' + x.b(0x3c));
    if (!part) {
      const lit = side === 2 ? (why === 6 ? 0x00bd7810 : by(k, [[3, 0x00bd78f8], [7, 0x00bd78b0], [5, 0x00bd7860]], 0x00bd7838))
        : side === 3 ? (k === 7 ? (x.b(0x3b) !== 0 ? 0x00bd77e0 : 0x00bd77a8) : why === 0 ? (k === 3 ? 0x00bd776c : 0x00bd7734) : (why & 2) !== 0 ? 0x00bd7704 : 0x00bd76d0) : 0;
      if (lit) x.say(lit);
      x.rec(1, 0x20);
      x.must(1, 0x28);
      x.rec(2, 0x24);
      return;
    }
    const A = x.open(x.S(0)), special = lit => c.A(0x0097d920, x.out, lit, 0), eighth = () => c.A(0x00435220, 0x00d54ec8) === 8;
    if (side === 2) {
      const LIST = [0xc, 5, 0x00411db0, 0x00401290], at = i => u32(x.S(4) + 0xc * i);
      c.A(0x00a400ac, null, at(0), ...LIST);
      let n = 0;
      const reason = lit => { h('refused:why:' + lit.toString(16)); x.say(lit, at(n)); n++; };
      if ((why & 0xa) === 0) {
        if (why & 0x200) reason(0x00bd9dbc);
        if ((why & 0x400) && !(why & 0x200)) reason(0x00bd9d90);
        if (n < 2 && (why & 0x100)) reason(0x00bd9d6c);
        if (n < 2 && (why & 0x800)) reason(0x00bd9d44);
        if (n < 2 && (why & 0x1000) && !(why & 0x800)) { reason(0x00bd9d0c); x.bind(1, x.name(x.d(0x30)), NONE, at(n - 1)); }
        if (n < 2 && (why & 0x2000) && !(why & 0x600)) reason(0x00bd9cd8);
      }
      if (n === 1) c.A(0x0097ab00, A, at(0));
      else if (n === 2) { x.say(0x00b12c64, A); x.str(1, at(0), A); x.str(2, at(1), A); }
      const four = (a, b, p, q) => (x.d(0x34) !== 0 ? (yours ? a : b) : yours ? p : q);
      let lit;
      if (x.b(0x3c) === 0) {
        if (why === 0) {
          if (k === 3) lit = four(0x00bd9c80, 0x00bd9c28, 0x00bd9bd0, 0x00bd9b78);
          else if (paid) lit = k === 5 ? four(0x00bd9b08, 0x00bd9a88, 0x00bd9a10, 0x00bd9998) : four(0x00bd9928, 0x00bd98b8, 0x00bd9850, 0x00bd8d70);
          else if (k !== 7) lit = four(0x00bd9638, 0x00bd95e8, 0x00bd9598, 0x00bd8b28);
          else if (x.d(0x34) === 0 && yours && eighth()) { h('refused:eighth'); special(0x00bd9750); lit = 0; }   // untested
          else lit = four(0x00bd9808, 0x00bd97a8, 0x00bd96f8, 0x00bd9690);
        } else if (why === 6) lit = x.d(0x34) !== 0 ? 0x00bd9500 : x.d(0x28) !== 0 ? 0x00bd9470 : 0x00bd9400;
        else if (why === 0xa) lit = paid ? four(0x00bd9378, 0x00bd92f0, 0x00bd9268, 0x00bd91e8) : four(0x00bd9178, 0x00bd9108, 0x00bd90a0, 0x00bd9038);
        else if (paid) lit = n !== 0 ? four(0x00bd8fa0, 0x00bd8f08, 0x00bd8e70, 0x00bd8dd8) : yours ? 0x00bd9850 : 0x00bd8d70;
        else lit = n !== 0 ? four(0x00bd8cf0, 0x00bd8c70, 0x00bd8bf0, 0x00bd8b78) : yours ? 0x00bd9598 : 0x00bd8b28;
      } else {
        const two = (a, b, p, q) => (paid ? (yours ? a : b) : yours ? p : q);
        lit = why === 0 ? two(0x00bd8ab0, 0x00bd8a38, 0x00bd89d8, 0x00bd8978) : why === 6 ? 0x00bd88d8
          : why === 0xa ? two(0x00bd8848, 0x00bd87b8, 0x00bd8740, 0x00bd86c8) : two(0x00bd8620, 0x00bd8580, 0x00bd84f8, 0x00bd8470);
      }
      if (lit) x.say(lit);
      c.A(0x00a3ffce, null, at(0), ...LIST.slice(0, 2), LIST[3]);
    } else if (side === 3) {
      let lit = 0;
      if (x.b(0x3c) !== 0) lit = by(why, [[0, 0x00bd7aa8], [3, 0x00bd7a20], [6, 0x00bd7980]], 0);
      else if (k !== 7) lit = by(why, [[0, x.d(0x28) !== 0 ? 0x00bd7cd0 : 0x00bd7c94], [0x16, 0x00bd7c10], [3, 0x00bd7b98], [6, 0x00bd7b08]], 0);
      else if (x.b(0x3b) === 0) lit = 0x00bd7d20;
      else if (why === 7 && eighth()) { h('refused:eighth'); special(0x00bd7ef8); }   // untested
      else lit = by(why, [[1, 0x00bd8398], [2, 0x00bd82c8], [3, 0x00bd8208], [4, 0x00bd8158], [5, 0x00bd80a0], [6, 0x00bd7fd0], [7, 0x00bd7e00]], 0x00bd7d98);
      if (lit) x.say(lit);
      if (why === 2 && k !== 7) x.say(0x00bd7920);
    }
    x.must(1, 0x28);
    x.must(1, 0x34);
    x.rec(2, 0x24);
    x.rec(1, 0x20);
    x.money(1, x.d(0x2c));
    x.str(1, A);
    x.shut(A);
  });

  // 004a21c0 (string; ret 4): a copy made
  def(0x004a21c0, 1, 'u32', (R, t, from) => { const x = scribe(R, u32(t), 0); x.c.A(COPY, x.t, u32(from)); x.m.w32(x.t, STRING_VT); return x.t; });
  // 006c27c0 (cdecl: why, string): the reason in words; no such reason: 0
  def(0x006c27c0, 2, 'u8', (R, t, why, out) => {
    why = i16(why & 0xffff);
    let lit = by(why, [[0x54, 0x00c01db0], [0x200, 0x00c01d58], [0x400, 0x00c01d80], [0x800, 0x00c01d30], [0x1000, 0x00c01cc8], [0x2000, 0x00c01d04]], 0);
    if (u32(why) <= 0x53) { const at = target(0x006c28e0, GM.imm(u32(0x006c28f8 + why), 1)); lit = at === 0x006c28b7 ? 0 : pushed(at); }
    h('why:' + why);
    if (lit) scribe(R, 0, u32(out)).say(lit);
    return lit ? 1 : 0;
  }, { cdecl: true });
  // a man's job in words, in the string s
  const jobIn = (x, s, T, job, copy) => { x.c.A(copy, s, x.c.A(0x007248c0, null, T, job, 0, 0)); x.c.A(END, T); };
  const isStaff = (x, job) => (x.c.A(0x00722530, null, job) & 0xff) !== 0;

  words(0x00587e70, (x, part) => {                               // a man signed
    const { c, t } = x, [A, B, C, D, T] = [0, 1, 2, 3, 4].map(x.S), k = x.b(0x30), n32 = x.w(0x32), from = x.d(0x28) !== 0;
    h('signed:' + k);
    for (const s of [A, B, C, D]) x.open(s);
    if (!part) {
      x.say(by(k, [[3, 0x00bdc924], [4, 0x00bdc8f0], [5, 0x00bdc8b8], [8, 0x00bdc88c]], 0x00bdbb80));
      x.must(1, 0x24);
      x.must(1, 0x20);
    } else {
      const months = () => i8(c.A(0x007190d0, null, n32 & 0xffff) & 0xff);
      const men = () => c.A(0x005866b0, t, u32(t + 0x3c), B);
      if (k === 3) {                                             // on loan
        if (n32 === 0x1000) x.say(0x00bdde10); else { x.say(months() === 1 ? 0x00bdddc0 : 0x00bddd60); x.num(1, months()); }
      } else if (k === 8) {                                      // picked in a draft
        const round = x.b(0x34);
        if (round === 0) x.say(0x00bddd10); else if (round === 1) x.say(0x00bddcb8); else x.set(0x00bddc68);
        x.rec(1, 0x38);
      } else if (k === 9) {
        const n = x.s(0x48), others = x.b(0x44) !== 0;
        if (others) men();
        const lits = others ? [0x00bddbe0, 0x00bddb60, 0x00bddaf8] : [0x00bdda88, 0x00bdda28, 0x00bdd9d8];
        x.say(lits[n > 1 ? 0 : n === 1 ? 1 : 2]);
        x.str(2, B);
        x.num(2, n);
      } else if (k === 4) {                                      // on trial
        x.say(from ? (n32 === 1 ? 0x00bdd988 : 0x00bdd928) : n32 === 1 ? 0x00bdd8e8 : 0x00bdd8a0);
        x.num(1, n32);
      } else if (k === 5) x.say(0x00bdd830);
      else if (k === 6) {                                        // a half of him
        x.say(0x00bdd7b0);
        x.say(x.b(0x79) === 2 ? 0x00bdd760 : 0x00bdd700, A);
        x.join(A);
        x.money(1, x.d(0x2c));
      } else {
        const paid = i32(x.d(0x2c)), of = i32(x.d(0x18)) % 3, others = x.s(0x44), known = x.b(0x71) !== 0, more = x.d(0x74);
        const three = (...l) => l[of === 0 ? 0 : of === 1 ? 1 : 2];
        if (others >= 1 && others <= 3) men();
        const staff = isStaff(x, x.b(0x70));
        const free = () => (from ? three(0x00bdce28, 0x00bdce98, 0x00bdd5e8) : three(0x00bdcd38, 0x00bdcd90, 0x00bdcde8));
        let lit;
        if (staff && known) lit = from ? 0x00bdd690 : 0x00bdd640;
        else if (!staff && known && paid === 0) lit = free();
        else if (others !== 0) lit = paid > 0 ? three(0x00bdcb68, 0x00bdcc00, 0x00bdccb8) : three(0x00bdc9f8, 0x00bdca78, 0x00bdcaf0);
        else if (paid <= 0) lit = free();
        else {
          const form = x.b(0x78);
          h('signed:form:' + form);
          lit = form === 1 ? three(0x00bdd330, 0x00bdd408, 0x00bdd510) : form === 2 ? three(0x00bdd070, 0x00bdd150, 0x00bdd258) : three(0x00bdcf18, 0x00bdcf80, 0x00bdd010);
        }
        h('signed:lit:' + lit.toString(16));
        x.say(lit);
        jobIn(x, C, T, x.b(0x70), 0x0097ab00);
        x.money(1, paid);
        x.str(1, C);
        x.str(2, B);
        x.bind(1, t + 0x50, NONE);
        x.bind(1, t + 0x68, NONE);
        if (more !== 0) {
          const M = x.S(5), N = x.S(6), m0 = c.A(MONEY, M, paid), m1 = c.A(MONEY, N, u32(paid + more));
          const shown = p => { const low = u32(c.A(0x0098af30, p, 4)); return [low, u32(R_edx(x))]; };
          const a = shown(m1), b = shown(m0);
          if (a[0] !== b[0] || a[1] !== b[1]) { h('signed:more'); x.say(paid !== 0 ? 0x00bdc9a0 : 0x00bdc950, D); x.money(2, u32(paid + more), D); x.join(D); }
        }
      }
      x.rec(1, 0x24);
      x.must(2, 0x28);
      x.rec(1, 0x20);
    }
    for (const s of [D, C, B, A]) x.drop(s);
  });
  const R_edx = x => x.R.edx;

  words(0x00589280, (x, part) => {                               // an offer made
    const { c, t } = x, [A, B, S, T] = [0, 1, 2, 3].map(x.S), k = x.b(0x20), his = x.d(0x2c) !== 0;
    h('offer:' + k);
    x.open(A);
    x.open(B);
    if (!part) {
      const id = o => x.m.u32(u32(x.d(o) + 8)), odd = (Math.imul(id(0x28), id(0x24)) & 1) !== 0;
      x.say(k === 4 ? 0x00bde5fc : k === 3 ? (odd ? 0x00bde5c8 : 0x00bde580) : k === 7 ? (odd ? 0x00bde54c : 0x00bde500) : k === 5 || k === 6 ? 0x00bde3d8
        : isStaff(x, x.b(0x45)) ? (odd ? 0x00bde4b8 : 0x00bde480) : odd ? 0x00bde438 : 0x00bde408);
      x.rec(1, 0x28);
      x.rec(1, 0x24);
    } else {
      const fee = i32(x.d(0x3c)), all = i32(x.d(0x40)), box = c.X(t, 0x34) & 0xff;
      c.A(0x005866b0, t, u32(t + 0x54), B);
      if (k === 4) x.say(his ? 0x00be0a48 : 0x00be09e0);
      else if (k === 3) {
        const time = x.w(0x6a);
        if (time === 1) x.say(his ? 0x00be0988 : 0x00be0940); else if (time === 0x1000) x.say(his ? 0x00be08d8 : 0x00be0880);
        else { x.say(his ? 0x00be0818 : 0x00be07c8); x.num(1, i8(c.A(0x007190d0, null, time & 0xffff) & 0xff)); }
      } else if (k === 5) {
        x.say(fee > 0 ? (his ? 0x00be0748 : 0x00be06d8) : his ? 0x00be0678 : 0x00be0628);
        x.say(0x00be05b0, A);
        x.join(A);
        x.set(FULL, A);
        x.money(1, fee);
        x.money(2, u32(all - fee));
      } else if (k === 7) x.say(0x00be0520);
      else if (k === 6) {
        x.say(fee > 0 ? (his ? 0x00be04b0 : 0x00be0458) : his ? 0x00be0408 : 0x00be03cc);
        if (fee > 0) x.money(1, fee);
      } else if (x.b(0x46) !== 0) {                              // a contract, his old one over
        if (isStaff(x, x.b(0x45))) {
          h('offer:staff');
          jobIn(x, S, T, x.b(0x45), 0x004a21c0);
          x.say(his ? 0x00be0378 : 0x00be0334);
          x.str(1, S);
          x.shut(S);
        } else {
          const lits = x.b(0x44) === 0 && his ? [0x00be02d0, 0x00be0230, 0x00be01e0] : [0x00be0190, 0x00be0100, 0x00be00c4];
          x.say(lits[x.b(0x48) !== 0 ? 0 : x.w(0x52) !== 0 && x.b(0x68) === 8 ? 1 : 2]);
        }
      } else if (x.b(0x6f) !== 0) {
        const goal = x.b(0x6f);
        h('offer:goal:' + goal);
        x.say(0x00be0050);
        x.money(1, fee);
        x.say(goal === 1 ? 0x00bdfff8 : goal === 2 ? 0x00bdff90 : 0x00bdff08, A);
        if (x.d(0x74) !== 0) x.bind(3, x.name(x.d(0x74)), NONE, A);
        x.join(A);
      } else {
        // how the offer reads: by its place in the row (1 not serious, 2 the last), who is in it, why
        const others = x.b(0x5c) !== 0, plain = x.b(0x44) === 0, more = x.b(0x6e) !== 0, need = x.b(0x60), rival = x.d(0x64) !== 0;
        const turn = (a, b, e) => (x.b(0x47) === 1 ? a : x.b(0x47) === 2 ? b : e), or = (a, b) => (more ? a : b);
        const both = (need & 3) === 3;
        const lit = all > fee
          ? (others ? (plain ? turn(or(0x00bdf958, 0x00bdf8a0), or(0x00bdf7e8, 0x00bdf738), or(0x00bdf688, 0x00bdf5e0)) : turn(0x00bdf538, 0x00bdf498, 0x00bdf400))
            : plain ? turn(0x00bdfeb0, 0x00bdfe60, need & 3 ? (rival ? 0x00bdfdf8 : 0x00bdfd80) : 0x00bdfd38)
              : turn(or(0x00bdfcc8, 0x00bdfc60), or(0x00bdfbf8, 0x00bdfb98), both && rival ? 0x00bdfb10 : need & 2 ? 0x00bdfa80 : 0x00bdfa18))
          : others ? (fee > 0 ? (plain ? turn(0x00bdef18, 0x00bdee68, 0x00bdedc0) : turn(0x00bded20, 0x00bdec88, 0x00bdebf0))
            : plain ? turn(0x00bdeb50, 0x00bdeab8, 0x00bdea20) : turn(0x00bde990, 0x00bde908, 0x00bde888))
            : fee > 0 ? (plain ? turn(0x00bdf388, 0x00bdf318, both ? (rival ? 0x00bdf288 : 0x00bdf200) : (need & 1) && rival && fee >= 0x7a120 ? 0x00bdfb10
              : need & 2 ? 0x00bdf200 : 0x00bdf198) : turn(0x00bdf138, 0x00bdf0e0, 0x00bdf088))
              : plain ? turn(0x00bdfeb0, 0x00bdfe60, 0x00bdfd38) : turn(0x00bdf040, 0x00bdf000, 0x00bdefcc);
        h('offer:lit:' + lit.toString(16));
        x.say(lit);
        x.money(1, all > fee ? all : fee);
      }
      x.set(FULL, A);
      if (x.b(0x46) !== 0 && fee !== 0) { x.say(x.d(0x30) !== 0 ? 0x00bde820 : 0x00bde7c0, A); x.money(1, fee, A); } else {
        h('offer:box:' + box);
        const lit = box === 6 || box === 0x12 ? (k === 7 ? 0x00bde690 : 0x00bde658) : box === 0 || box === 0x10 ? 0x00bde6d4
          : box === 5 || box === 0x11 ? (k === 7 ? 0x00bde700 : 0x00bde734) : box === 2 ? 0x00bde798 : box === 0xd ? 0x00bde760 : 0;
        if (lit) x.say(lit, A);
      }
      if (x.filled(A)) {
        x.join(A);
        if (x.w(0x6c) !== 0) {
          x.open(S);
          c.A(0x006c27c0, null, x.w(0x6c) & 0xffff, S);
          x.say(0x00bde630, A);
          x.str(1, S, A);
          c.A(FROM, T, 0x00ae2d84);
          x.join(T);
          c.A(END, T);
          x.join(A);
          x.shut(S);
        }
      }
      if ([0x10, 0x11, 0x12].includes(box)) { x.say(0x00bdc0d8, A); x.join(A); }
      x.rec(1, 0x28);
      x.must(2, 0x2c);
      for (const o of [0x30, 0x24, 0x64]) x.must(1, o);
      if (x.filled(B)) x.str(1, B);
    }
    x.drop(B);
    x.drop(A);
  });

  // ---- the club and its people ---------------------------------------------------------

  words(0x0055ed20, (x, part) => {                               // the board
    if (!part) { x.say(0x00b2956c); return; }
    x.c.A(0x0041e8e0, u32(x.t + 0x20), x.out);
    x.must(1, 0x24);
  });
  words(0x00577b80, (x, part) => {                               // a man retires
    const { c, t } = x, A = x.S(0), B = x.S(1), T = x.S(2);
    c.A(FROM, A, FULL);
    x.set(FULL);
    if (!part) { x.say(0x00b936c4, A); c.A(0x0097ab00, x.out, A); x.rec(1, 0x20); }
    else if (x.d(0x28) === 0) { x.say(0x00b936f0); x.rec(1, 0x20); }   // untested
    else {
      const staff = x.b(0x2c) !== 0, long = x.b(0x38) !== 0;
      if (staff) {
        h('retires:staff');
        const s = c.A(0x007248c0, null, T, x.b(0x2e), 0, 0);
        c.A(COPY, B, s);
        c.A(END, T);
        x.say(long ? 0x00b93a88 : 0x00b93a08);
        x.str(1, B);
        x.shut(B);
      } else x.say(long ? 0x00b93988 : 0x00b93910);
      const next = staff ? 0x00b938c8 : x.b(0x2d) === 0 ? 0
        : by(x.b(0x24), [[0x20, 0x00b93884], [0x10, 0x00b93828], [8, 0x00b937e0], [4, 0x00b93798], [2, 0x00b93764], [1, 0x00b93724]], 0);
      if (next) { h('retires:' + x.b(0x24)); x.say(next, A); x.join(A); }
      x.rec(1, 0x20);
      x.bind(1, x.name(c.A(0x0074d2e0, x.d(0x28))));
      x.bind(1, t + 0x30, NONE);
    }
    x.drop(A);
  });
  words(0x0055f660, (x, part) => {                               // a manager appointed
    const A = x.open(x.S(0));
    if (!part) { x.say(0x00b2a140); x.rec(1, 0x24); x.rec(1, 0x20); } else {
      x.say(0x00b2a178);
      x.bind(1, x.name(x.c.A(0x0074d2f0, x.d(0x24))));
      x.rec(1, 0x20);
      if (x.b(0x3b) !== 0) {
        x.add(NEW_PARAGRAPH);
        x.c.A(0x00612090, null, x.d(0x24), x.w(0x38) & 0xffff, x.d(0x28), x.d(0x30), x.d(0x34), x.d(0x2c), A, 1, 1);
        x.join(A);
      }
    }
    x.drop(A);
  });
  words(0x0055c9c0, (x, part) => {                               // the physio after a match
    const { c, m } = x;
    x.set(FULL);
    x.say(part ? 0x00b26f28 : 0x00b26fcc);
    x.rec(1, 0x50);
    if (!part) { x.rec(1, 0x54); return; }
    const [A, B, C, D] = [0, 1, 2, 3].map(x.S), hurt = x.s(0x28), tired = x.s(0x4c);
    x.open(A);
    if (hurt !== 0 || tired === 0) { x.say(0x00b26f0c, A); x.join(A); }
    if (hurt !== 0) {
      for (const s of [B, C, D]) x.open(s);
      for (let i = 0; i < hurt; i++) {
        x.say(0x00b26ea8, B);
        x.bind(1, x.name(x.at(0x20, i)), 0, B);
        x.set(FULL, C);
        const what = x.at(0x2c, i);
        c.X(u32(what + 0xc), 0, C, FULL);
        x.str(1, C, B);
        x.set(FULL, D);
        c.A(0x00975c70, null, i16(x.at(0x38, i) & 0xffff), D);
        x.str(2, D, B);
        x.join(B);
      }
      x.add(0x00ac9c9c);
      for (const s of [D, C, B]) x.drop(s);
    } else if (tired === 0) { h('physio:none'); x.open(C); x.say(0x00b26e78, C); x.join(C); x.shut(C); }
    if (tired !== 0) {
      x.say(0x00b26e64, A);
      x.join(A);
      for (const s of [C, B, D]) x.open(s);
      for (let i = 0; i < tired; i++) { x.say(0x00ac9ca0, C); x.bind(1, x.name(x.at(0x44, i)), 0, C); x.join(C); }
      for (const s of [D, B, C]) x.drop(s);
    }
    x.drop(A);
  });
  words(0x005555c0, (x, part) => {                               // contracts running out
    const { c } = x, kind = x.b(0x28), men = x.s(0x34), man = i => x.name(x.at(0x2c, i));
    h('contracts:' + kind);
    if (!part) {
      x.say(kind === 6 && men > 1 ? 0x00b13a28 : 0x00b13a08);
      x.rec(1, 0x24);
      if (kind === 6 && men === 1) x.bind(1, man(0));
    } else if (kind === 6) {
      const A = x.open(x.S(0)), T = x.S(1), teams = x.s(0x44), from = i => i8(x.at(0x4c, i) & 0xff);
      x.say(men > 1 ? 0x00b13c10 : 0x00b13bb8);
      x.rec(1, 0x24);
      for (let k = 0; k < teams; k++) {
        const more = k + 1 < teams, a = from(k), end = more ? Math.min(from(k + 1), 127) : men;
        if ((more && end === a) || a >= men) continue;           // nobody of this team
        c.A(FROM, T, NEW_PARAGRAPH);
        x.join(T);
        c.A(END, T);
        if (k !== 0 || (more && end < men)) {
          h('contracts:team');
          x.open(T);
          x.set(0x00b13bac, T);
          x.bind(1, x.name(x.at(0x3c, k)), 0, T);
          x.join(T);
          x.shut(T);
        }
        if (men === 1) { x.bind(1, man(0)); continue; }
        for (let i = a; i < end; i++) { x.set(i < end - 1 ? 0x00b13b9c : 0x00b13b8c, A); x.bind(1, man(i), 0, A); x.join(A); }
      }
      x.drop(A);
    } else if (kind >= 1 && kind <= 5) x.say(pick(0x00555a2c, kind - 1));
    x.must(1, 0x20);
  });

  const api = { PORTS: P, SPEC, HIT, scribe, words, by, pick, FULL, NEW_PARAGRAPH, NONE, FROM, COPY, END, STRING, MONEY, PLAIN };
  if (node) module.exports = api;
  else root.CMGameDayTxt = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
