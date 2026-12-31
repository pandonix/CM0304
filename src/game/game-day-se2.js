// W2C-S2: the first season of a new game (2003, nobody at the keyboard), on
// from day 238: what the walk stopped at after game-day-sea.js, ported from
// cm0304.exe 4.1.5 by the disassembly (docs/game-w2c.md, section 23).
//
// Conventions as in game-day-sea.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's esp
// for the call with the callee-saved registers the original holds then
// (R.regs). Labels h(...): the block's address. Blocks no confirmed pass has
// run are marked untested.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const S08 = node ? require('./game-day-s08.js') : root.CMGameDayS08;
  const { imm } = node ? require('./game-mem.js') : root.CMGameMem;
  const { u32, i32, i16, i8, lo, lo16, div, C, vb, caller, regs, seh, f64, f32, wf32, w64, save, person, NONE } = S08.HELP;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }
  const HIT = new Set();
  const h = k => { HIT.add(k); };
  const no = a => { throw new Error('0x' + (a >>> 0).toString(16).padStart(8, '0') + ' not ported'); };

  const NEW = 0x009740c0, DELETE = 0x009740b0, DATE = 0x00d54f98, YEAR = 0x00d54f9e, DATE_VT = 0x00ab53bc, ADD = 0x009761a0, SETDATE = 0x009773e0;
  const STAFF = 0x00722050, SAME = 0x007ce5c0, PART = 0x009824d0;

  // ---- what a table tells the clubs once it is certain ----------------------

  // 007b4ee0, 007b4f60, 007b5000 (thiscall on a competition; a club; ret 4):
  // its board told (vf +0x14c, by how far below its competition stood; its
  // byte +0x8c); the first two (up; down) once in a row for a club, whose
  // +0x34 is then the competition above or below
  function told(addr, last, next, kinds) {
    def(addr, 1, 'none', (R, t, club) => {                                  // untested
      const m = R.m, E = R.sp;
      t = u32(t); club = u32(club);
      const r = regs(R, {});
      if (last) { save(R, E, 'ebx', 'ebp'); Object.assign(r, addr === 0x007b4ee0 ? { ebx: t, ebp: club } : { ebx: club, ebp: t }); }
      else { save(R, E, 'ebp'); r.ebp = t; }
      if (m.u8(u32(club + 0x24)) === 1 || (last && club === m.u32(last))) return;
      const top = u32(E - (last ? 0xc : 8));
      m.w32(top, r.edi);
      const c = caller(R, top, r), team = r.edi = c.A(0x0074f520, club);
      if (team !== 0 && m.u32(u32(team + 0x30)) !== 0 && c.x(m.u32(u32(team + 0x30)), 0x1c, 1) !== 0) {
        h(addr.toString(16));
        m.w32(u32(top - 4), r.esi);
        c.esp = u32(top - 4);
        const his = r.esi = m.u32(u32(team + 0x30)), k = kinds[m.i8(u32(his + 0x98)) - m.i8(u32(t + 0x98)) - 1];
        if (k) c.X(his, 0x14c, team, k, addr === 0x007b4f60 ? 1 : 0);
        m.w8(u32(his + 0x8c), 1);
        c.esp = top;
      }
      if (last) { m.w32(last, club); m.w32(u32(club + 0x34), c.X(t, next)); }
    });
  }
  told(0x007b4ee0, 0x00d55370, 0x128, [0x10]);
  told(0x007b4f60, 0x00d55374, 0x12c, [8, 0x20]);
  told(0x007b5000, 0, 0, [4, 0x10]);

  // 007a8600 (thiscall on a division; a flag, a year or 0: its own; ret 8):
  // does a championship of nations fall into its summer (or: does its
  // country take part, or hold one)
  def(0x007a8600, 2, 'u8', (R, t, flag, year) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, u32(E - 0x1c), 'ebp', 'esi');
    const r = regs(R, { ebp: t }), c = caller(R, u32(E - 0x24), r), kind = m.u8(u32(t + 0x2d));
    let y = (year & 0xffff) !== 0 ? year & 0xffff : m.u16(u32(t + 0x3c));
    if (kind > 1 && m.i16(u32(t + 0x4c)) < m.i16(u32(t + 0x44))) y = (y + 1) & 0xffff;
    r.esi = y;
    const land = () => m.u32(u32(t + 0xc));
    const there = (id, team) => {
      const x = r.esi = c.A(0x00a40114, null, c.under([0, 0x00d0b73c, 0x00d102a4, 0], () => c.A(0x00404230, m.u32(0x00d54ee0), id)), 0, 0x00d0b73c, 0x00d102a4, 0);
      if (x === 0 || land() === 0) return 0;
      return c.a(0x007b5890, x, team()) !== 0 ? 1 : 0;
    };
    if ((y - 0x7ce) % 4 === 0) {
      h('8644');
      if ((flag & 0xff) === 0) return 1;
      h('8656');                                                            // untested
      return there(0x13db89, () => (m.i8(u32(land() + 0x60)) > 0 ? c.X(u32(land() + 0x58), 0x24, 0) : 0));
    }
    const area = m.u32(u32(t + 0x10));
    if (area !== 0 && c.X(area, 8) === 3 && (y - 0x7d0) % 4 === 0) {
      h('86fe');                                                            // untested
      if ((flag & 0xff) === 0) return 1;
      return there(0x13db8c, () => c.A(0x004027d0, land(), 0));
    }
    save(R, u32(E - 0x24), 'ebx', 'edi');
    c.esp = u32(E - 0x2c);
    if ((y & 1) === 0) return 0;
    h('8782');                                                              // untested
    const L = u32(E - 0x1c);
    [0x13db89, 0x13db8e, 0x13db8c, 0x1900e, 0x1fbc2, 0x23865, NONE].forEach((id, k) => m.w32(u32(L + 4 * k), id));
    for (let k = 0; k < 6; k++) {
      r.ebx = lo(r.ebx || 0, k);
      const x = r.esi = c.A(0x00404230, m.u32(0x00d54ee0), m.u32(u32(L + 4 * k)));
      if (x === 0) return 0;
      for (const o of [0x18, 0x1c]) {
        const a = m.u32(u32(x + 0x10)), host = a !== 0 ? m.u32(u32(a + o)) : 0;
        if (host !== 0 && c.A(0x0074d2f0, host) === land()) return 1;
      }
    }
    return 0;
  });

  // 007b5890 (thiscall on a competition; a team; ret 4): is it on its list +0xec
  def(0x007b5890, 1, 'u8', (R, t, team) => {                                 // untested
    const m = R.m, E = R.sp, L = u32(u32(t) + 0xec);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: u32(t), ebp: u32(team), edi: L }), c = caller(R, u32(E - 0x10), r);
    for (let i = r.esi = 0; i < m.i16(u32(u32(t) + 0xf4)); r.esi = ++i) if (m.u32(c.X(L, 0x24, i)) === u32(team)) return 1;
    return 0;
  });

  // 00653e10 (thiscall on a month's best of the statistics; a file; ret 4):
  // read back: its day, a kind, two clubs, a person, two more references and
  // three numbers
  def(0x00653e10, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, V4 = u32(E - 4);
    t = u32(t); s = u32(s);
    save(R, u32(E - 4), 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: 0, esi: t, edi: s }), c = caller(R, u32(E - 0x10), r);
    m.w32(V4, 0);
    if (c.x(u32(t + 4), 0x10, s) === 0 || c.a(0x009741a0, s, u32(t + 0x10)) === 0) return 0;
    for (const [f, o] of [[0x0073bf10, 0x14], [0x0073bf10, 0x18], [0x00741360, 0x1c], [0x0073bbe0, 0x20], [0x0073e660, 0x24]]) {
      if (c.a(f, 0x00d54ec8, u32(t + o), s) === 0) return 0;
    }
    for (let k = 0; k < 3; r.ebx = ++k) {
      if (c.a(0x00974210, s, V4) === 0) return 0;
      m.w32(u32(t + 0x28 + 4 * k), m.u32(V4));
    }
    return 1;
  });

  // where the sides of a round come from, put on a rule's list: 007e4d10
  // (+0x58, by 008b73b0; ret 0x14), 00815430 (a round's name first; +0x18,
  // by 008b9b00; ret 0x10); 0081af70 (three bytes in a record of their own,
  // +0x1c; ret 0xc)
  def(0x007e4d10, 5, 'none', (R, t, ...q) => {                               // untested
    const E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 8), r), p = c.A(NEW, null, 0x10);
    const o = r.esi = p !== 0 ? c.A(0x007e4a90, p) : 0;
    c.A(0x008b73b0, o, ...q);
    c.X(u32(t + 0x58), 4, o);
  });
  def(0x00815430, 4, 'none', (R, t, name, a, b, d) => {
    const E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 8), r), x = r.ebx = c.A(0x00811950, t, name);
    if (x === 0) return;
    h('815444');
    save(R, u32(E - 8), 'esi');
    c.esp = u32(E - 0xc);
    const p = c.A(NEW, null, 0x14), o = r.esi = p !== 0 ? c.A(0x00811640, p) : 0;
    c.A(0x008b9b00, o, x, a, b, d);
    c.X(u32(t + 0x18), 4, o);
  });
  def(0x0081af70, 3, 'none', (R, t, a, b, d) => {                            // untested
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t })), p = c.A(NEW, null, 8), o = p !== 0 ? c.A(0x00818f70, p) : 0;
    m.w32(u32(t + 0x1c), o);
    if (o !== 0) { m.w8(u32(o + 4), a); m.w8(u32(o + 5), b); m.w8(u32(o + 6), d); }
  });

  // 008b73b0 (a source: its place, the competition's number, three bytes;
  // ret 0x14), 008b9b00 (one for a round; a competition's number or -1; ret
  // 0x10), 00818f70 (those three bytes' own table)
  def(0x008b73b0, 5, 'none', (R, o, a, id, b, d, e) => {                     // untested
    const m = R.m, E = R.sp;
    o = u32(o);
    save(R, E, 'esi');
    m.w8(u32(o + 4), a);
    m.w32(u32(o + 8), caller(R, u32(E - 4), regs(R, { esi: o })).A(0x008b5f30, o, id));
    m.w8(u32(o + 0xc), b); m.w8(u32(o + 0xd), d); m.w8(u32(o + 0xe), e);
  });
  def(0x008b9b00, 4, 'none', (R, o, rd, a, id, d) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    save(R, E, 'esi');
    m.w8(u32(o + 8), 0xff);
    m.w32(u32(o + 0xc), u32(id) !== NONE ? caller(R, u32(E - 4), regs(R, { esi: o })).A(0x008b5f30, o, id) : 0);
    m.w8(u32(o + 4), m.u8(u32(rd))); m.w8(u32(o + 5), a); m.w8(u32(o + 0x10), d);
  });
  def(0x00818f70, 0, 'u32', (R, o) => { R.m.w32(u32(o), 0x00c28df8); return u32(o); });   // untested

  // 0042c190 (thiscall on a list of pointers; an item, its place, a flag;
  // ret 0xc): put in its place (004fd6d0) or, past the end, after the last;
  // the room (+0xc) then grows by tens, what is new of it empty
  def(0x0042c190, 3, 'u32', (R, t, item, at, flag) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebp', 'esi');
    const r = regs(R, { ebp: u32(at), esi: t }), c = caller(R, u32(E - 8), r), k = i16(at);
    if (k < m.i16(u32(t + 8))) return c.A(0x004fd6d0, t, item, at, flag);
    let room = m.i16(u32(t + 0xc));
    if (k >= room) {
      h('42c1bb');                                                          // untested
      do room = i16(room + 0xa); while (k >= room);
      save(R, u32(E - 8), 'ebx', 'edi');
      c.esp = u32(E - 0x10);
      r.edi = u32(room);
      m.w16(u32(t + 0xc), room);
      const p = c.A(0x00401050, 0x00eecc70, m.u32(u32(t + 4)), u32(room * 4));
      m.w32(u32(t + 4), p);
      for (let i = m.i16(u32(t + 8)), n = room - i; n !== 0; n--, i++) m.w32(u32(p + 4 * i), 0);
    }
    m.w32(u32(m.u32(u32(t + 4)) + 4 * k), item);
    m.w16(u32(t + 8), k + 1);
    return u32(item);
  });

  // a list of bans to come: 007d3ba0 (a place; ret 4): what is there let go
  // of (007f84f0: its own part first) and the place empty; 007cf9f0 (an
  // index; ret 4): the place
  def(0x007d3ba0, 1, 'none', (R, t, at) => {
    const m = R.m, E = R.sp, x = m.u32(u32(at));
    save(R, E, 'esi', 'edi');
    if (x === 0) return;
    const c = caller(R, u32(E - 8), regs(R, { esi: x, edi: u32(at) }));
    c.A(0x007f84f0, x);
    c.A(DELETE, null, x);
    m.w32(u32(at), 0);
  });
  def(0x007f84f0, 0, 'none', (R, x) => {
    const m = R.m, E = R.sp, done = seh(R, E, 0x00a7d2eb);
    x = u32(x);
    try {
      m.w32(u32(E - 0x10), x);
      save(R, u32(E - 0x10), 'esi');
      m.w32(u32(E - 4), 0);
      const y = m.u32(u32(x + 4));
      if (y !== 0) { h('7f851c'); caller(R, u32(E - 0x14), regs(R, { esi: x })).X(y, 0, 1); }
      m.w32(u32(x + 0xc), DATE_VT);
    } finally { done(); }
  });
  def(0x007cf9f0, 1, 'u32', (R, t, i) => {
    const m = R.m;
    if (i16(i) < 0 || i16(i) >= m.i16(u32(t + 8))) no(0x007cfa0c);
    return u32(m.u32(u32(t + 4)) + 4 * i16(i));
  });

  // 007b9d40 (thiscall on a competition; a club; ret 4): put on its list of
  // those that come in, when it is not there and does not play in it
  def(0x007b9d40, 1, 'none', (R, t, club) => {                               // untested
    const m = R.m, E = R.sp, l = u32(u32(t) + 0xc4), P2 = u32(E - 8);
    t = u32(t); club = u32(club);
    save(R, u32(E - 8), 'ebx', 'ebp', 'esi', 'edi');
    m.w32(u32(E - 4), u32(E + 4)); m.w32(P2, 0x00af2fa4);
    const r = regs(R, { ebx: l, ebp: t }), c = caller(R, u32(E - 0x18), r);
    if (m.u32(u32(l + 4)) !== 0) {
      const last = r.edi = u32(m.i16(u32(l + 8)) - 1);
      for (let i = r.esi = 0; i <= i32(last); r.esi = ++i) if (c.x(P2, 0, u32(m.u32(u32(l + 4)) + 4 * i)) !== 0) return;
    }
    const at = o => m.u32(u32(club + o));
    if (at(0x30) === t || at(0x40) === t) return;
    for (const o of [0x30, 0x40]) if (at(o) !== 0 && c.x(at(o), 0x1c, 1) !== 0 && c.X(at(o), 0x104) === t) return;
    c.X(l, 4, club);
  });
  // 008119b0 (thiscall on the rules of a draw; a competition's number, a
  // place; ret 8): the entry for it
  def(0x008119b0, 2, 'u32', (R, t, id, place) => {                           // untested
    const m = R.m, E = R.sp, l = u32(u32(t) + 0x24);
    t = u32(t);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: u32(id), ebp: t, edi: l }), c = caller(R, u32(E - 0x10), r);
    for (let i = r.esi = 0; i16(i) < m.i16(u32(t + 0x2c)); r.esi = ++i) {
      const e = c.X(l, 0x1c, i);
      if (m.u32(u32(e + 8)) === u32(id) && m.u8(u32(e + 0xc)) === (place & 0xff)) return e;
    }
    return 0;
  });
  // 00815ed0 (thiscall on a draw; a club, its place, the stage it comes from;
  // ret 0xc): put in where that place stands, its ties seen to
  def(0x00815ed0, 3, 'none', (R, t, club, place, stage) => {                 // untested
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club); stage = u32(stage);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: NONE, esi: stage, edi: t }), c = caller(R, u32(E - 0xc), r);
    if (c.X(stage, 0xc) !== 0) r.ebx = c.X(c.X(stage, 0xc), 8);
    const own = () => m.u32(u32(t + 0x1c)), e = c.A(0x008119b0, own(), r.ebx, place);
    if (e === 0) return;
    const id = m.i16(u32(e + 4));
    m.w32(u32(E + 8), id);
    m.w32(u32(m.u32(u32(t + 0x20)) + 8 * id), club);
    r.ebx = lo(r.ebx, 0);
    m.w8(u32(E + 0xc), 0);
    if (m.i8(u32(own() + 0x14)) <= 0) return;
    save(R, u32(E - 0xc), 'ebp');
    c.esp = u32(E - 0x10);
    for (let k = 0; k < m.i8(u32(own() + 0x14)); m.w8(u32(E + 0xc), ++k)) {
      const rd = r.ebp = c.X(u32(own() + 0xc), 0x24, m.u32(u32(E + 0xc)));
      if ((m.u8(u32(rd + 0x4c)) & 4) === 0) continue;
      r.ebx = u32(4 * k);
      for (let i = r.esi = 0; i16(i) < m.i16(u32(rd + 0x28)); r.esi = ++i) {
        const x = u32(m.u32(u32(m.u32(u32(t + 0x28)) + 4 * k)) + 0x46 * i16(i));
        if (m.u8(u32(x + 0x1f)) === 2 && (m.i16(x) === i16(id) || m.i16(u32(x + 8)) === i16(id))) c.A(0x00814360, t, rd, i);
      }
    }
  });
  // 006b5260, 006b5300, 006b53a0 (thiscall on the clubs' histories; a club, a
  // competition; ret 8): written in the club's own: champion, up, down
  for (const [a, kind] of [[0x006b5260, 5], [0x006b5300, 8], [0x006b53a0, 9]]) {
    def(a, 2, 'none', (R, t, club, comp) => {                                // untested
      const m = R.m, E = R.sp, S = u32(E - 0x2c), w = (o, v) => m.w32(u32(S + o), v);
      club = u32(club);
      const done = seh(R, E, 0x00a6c498);
      w(0, 0x00bff034); w(4, 0x00add61c); w(0x14, 0);
      m.w16(u32(S + 0xa), m.u16(YEAR)); m.w16(u32(S + 8), m.u16(0x00d54f9c)); m.w8(u32(S + 0xc), m.u8(0x00d54fa0));
      w(0x18, u32(comp)); w(0x28, 0);
      m.w8(u32(S + 0x10), kind);
      if (club !== 0 && m.u32(u32(club + 0x20)) === 0) {
        caller(R, S, regs(R, {})).A(0x006b2ef0, m.u32(u32(u32(t) + 0x18)), u32(m.u32(u32(m.u32(u32(club + 0x1c)) + 0x54)) + 0xc), S, 0);
      }
      done();
    });
  }
  // 006489b0 (thiscall): room for a piece of news of that kind
  def(0x006489b0, 0, 'u32', (R, t) => {                                      // untested
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    caller(R, u32(E - 4), regs(R, { esi: t })).A(0x0074b770, t);
    m.w32(t, 0x00bf95d4); m.w32(u32(t + 4), 0x00bf95c4);
    return t;
  });
  // 007e0ee0 (thiscall on a table; a club, a sum, was it a draw, the other
  // club; ret 0x10): the sum paid for a win or a draw, and told
  def(0x007e0ee0, 4, 'none', (R, t, club, sum, draw, other) => {             // untested
    const m = R.m, E = R.sp, S = u32(E - 0x64), M = u32(S + 0x10), w = (o, v) => m.w32(u32(S + o), v);
    t = u32(t); club = u32(club); sum = u32(sum);
    const done = seh(R, E, 0x00a7bdc8);
    try {
      save(R, u32(E - 0x58), 'ebx', 'esi', 'edi');
      const r = regs(R, { edi: t }), c = caller(R, S, r);
      c.A(0x0074b770, M);
      r.ebx = 0;
      w(0x10, 0x00bf9724); w(0x14, 0x00bf9718); w(0x38, 0x00ae0f88); w(0x3c, 0x00ae0f78); w(0x40, NONE);
      for (const o of [0x44, 0x48, 0x4c, 0x30, 0x34, 0x60]) w(o, 0);
      const news = c.A(PART, null, m.u8(0x00d0d30e));
      r.esi = club;
      w(0xc, news);
      if (c.A(0x0074d2e0, club) === 0) return;
      save(R, S, 'ebp');
      c.esp = u32(S - 4);
      const purse = m.u32(u32(c.A(0x0074d2e0, club) + 0xd0));
      r.ebp = sum;
      c.X(purse, 0x7c, sum);
      c.A(0x0054f3f0, M, club, sum, m.u32(u32(t + 0x18)), m.u32(u32(t + 4)) || t, (draw & 0xff) !== 0 ? 2 : 1, other);
      c.A(0x0064fd50, news, M, club, 0);
    } finally { done(); }
  });

  // ---- the Italian cup's knock-out ----------------------------------------

  // 00890540 (thiscall on it; a stage over; ret 4): after the first one
  def(0x00890540, 1, 'none', (R, t, stage) => {                              // untested
    if (R.m.u8(u32(stage + 8)) === 0) { h('90540'); caller(R, R.sp, regs(R, { eax: u32(stage) })).A(0x0088fc60, t); }
  });
  // 0088fc60 (thiscall on it; al): the sides of its next stage put in their
  // order: those through from the first (B, 0081ada0) and the two lists it
  // keeps (C +0x12c, D +0x11c)
  const ORDER = 'B1 C6 B0 C0 B5 C4 B6 C3 B4 C5 B2 C2 B3 C1 B7 C7 D0 D7 D4 D3 D2 D5 D6 D1'.split(' ');
  def(0x0088fc60, 0, 'u8', (R, t) => {                                       // untested
    const m = R.m, E = R.sp, S = u32(E - 0x14c), at0 = o => u32(S + o), w = (o, v) => m.w32(at0(o), v), VEC = 0x00af7590, FREE = 0x00a3ff52;
    t = u32(t);
    const done = seh(R, E, 0x00a84baa);
    try {
      save(R, u32(E - 0x13c), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, ebp: t }), c = caller(R, S, r), st = v => m.w8(u32(E - 4), v);
      const A = at0(0x10), B = at0(0x20);
      for (const l of [A, B]) { m.w32(u32(l + 4), 0); m.w16(u32(l + 8), 0); m.w32(l, VEC); m.w16(u32(l + 0xc), 0); }
      w(0x148, 0);
      st(1);
      for (let i = 0; i < 0x30; i++) m.w8(at0(0x40 + i), 0);
      c.A(0x00752240, at0(0x70));
      w(0x30, 0x00c267d8); w(0x34, 6); w(0x38, NONE);
      st(3);
      const kind = [at0(0x30), B, NONE];
      c.A(0x0081ada0, c.under(kind, () => c.A(0x007b7bc0, t, 0, NONE)), ...kind);
      st(2);
      const from = { B, C: u32(t + 0x12c), D: u32(t + 0x11c) };
      for (const x of ORDER) {
        const e = c.X(from[x[0]], 0x24, +x[1]), n = m.u16(at0(0x18));
        let room = m.u16(at0(0x1c));
        r.edi = e;
        if (n === room) {
          room = (room + 0x1e) & 0xffff;
          m.w16(at0(0x1c), room);
          w(0x14, c.A(0x00401050, 0x00eecc70, m.u32(at0(0x14)), 4 * i16(room)));
        }
        r.esi = x[0] === 'D' ? from.D : from.C;
        m.w32(u32(m.u32(at0(0x14)) + 4 * i16(n)), e);
        m.w16(at0(0x18), n + 1);
      }
      const o = c.A(NEW, null, 0x30);
      w(0x3c, o);
      st(4);
      const s = o !== 0 ? c.A(0x00815cd0, o, 1, A, at0(0x40), 0) : 0;
      st(2);
      c.A(0x007b5cb0, t, s, 1);
      st(1);
      c.A(0x00752330, at0(0x70));
      r.esi = m.u32(0x00ab51dc); r.ebp = VEC;
      for (const l of [B, A]) {
        const p = m.u32(u32(l + 4));
        m.w32(l, VEC);
        if (p !== 0) { c.A(FREE, null, p); m.w32(u32(l + 4), 0); }
        r.edi = 0x00af2bc0;
        m.w16(u32(l + 8), 0); m.w16(u32(l + 0xc), 0);
        m.w32(l, 0x00af2bc0);
      }
      return 1;
    } finally { done(); }
  });
  // 008a5e60, 008a5ef0 (thiscall on a competition of nations; a stage over;
  // ret 4): after the first of them (not in 2003 for Asia's)
  def(0x008a5e60, 1, 'none', (R, t, stage) => {                              // untested
    if (R.m.u8(u32(stage + 8)) === 0) caller(R, R.sp, regs(R, { eax: u32(stage) })).A(0x008a2aa0, t);
  });
  // 008a2aa0 (thiscall on Europe's qualifying): the play-offs drawn: the
  // stage's rule 0x15 for who is in them
  def(0x008a2aa0, 0, 'none', (R, t) => {                                     // untested
    const m = R.m, E = R.sp, S = u32(E - 0x38), at0 = o => u32(S + o), w = (o, v) => m.w32(at0(o), v);
    t = u32(t);
    const done = seh(R, E, 0x00a8555b);
    try {
      save(R, u32(E - 0x30), 'ebx', 'esi');
      const r = regs(R, { ebx: 0, esi: t }), c = caller(R, S, r), st = v => m.w8(u32(E - 4), v), L = at0(0x1c), rule = [at0(0x10), L, NONE];
      w(0x20, 0); m.w16(at0(0x24), 0); w(0x1c, 0x00af7590); m.w16(at0(0x28), 0);
      w(0x34, 0);
      const s = c.A(0x007b7bc0, t, 0, NONE);
      w(0x10, 0x00c267d8); w(0x14, 0x15); w(0x18, NONE);
      st(1);
      c.A(0x0081ada0, s, ...rule);
      st(0);
      m.w8(at0(8), m.u8(u32(t + 0x78)) === 2 ? 2 : 1);
      const p = c.A(NEW, null, 0x30);
      w(0xc, p);
      st(2);
      const o = p !== 0 ? c.A(0x00815cd0, p, m.u32(at0(8)), L, 0, 0) : 0;
      st(0);
      c.A(0x007b5cb0, t, o, 1);
      r.esi = m.u32(0x00ab51dc);
      if (m.u32(at0(0x20)) !== 0) c.A(0x00a3ff52, null, m.u32(at0(0x20)));
    } finally { done(); }
  });
  // 008a5ef0 (thiscall on Asia's qualifying; a stage; ret 4): its second
  // round drawn, but not in the season the database begins in; 008a4250: those
  // that go on (+0xec) in groups of seven (at most 28), and the list emptied
  def(0x008a5ef0, 1, 'none', (R, t, stage) => {
    if (R.m.u16(u32(u32(t) + 0x7c)) === 0x7d3) return;
    h('a5ef8');                                                             // untested
    if (R.m.u8(u32(stage + 8)) === 0) caller(R, R.sp, regs(R, { eax: u32(stage) })).A(0x008a4250, t);
  });
  def(0x008a4250, 0, 'none', (R, t) => {                                     // untested
    const m = R.m, E = R.sp, S = u32(E - 0x60), at0 = o => u32(S + o), w = (o, v) => m.w32(at0(o), v), w2 = (o, v) => m.w16(at0(o), v);
    t = u32(t);
    const done = seh(R, E, 0x00a8562b);
    try {
      save(R, u32(E - 0x50), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, edi: t }), c = caller(R, S, r), st = v => m.w8(u32(E - 4), v), L = at0(0x28);
      w(0x10, t); w(0x2c, 0); w2(0x30, 0); w(0x28, 0x00af7590); w2(0x34, 0);
      m.w32(u32(E - 4), 0);
      const s = c.A(0x007b7bc0, t, 0, NONE), n = () => m.i16(at0(0x30));
      w(0x18, s);
      for (let i = 0; i < m.i16(u32(t + 0xf4)); r.ebx = ++i) {
        w(0x14, m.u32(c.X(u32(t + 0xec), 0x24, i)));
        if (n() === m.i16(at0(0x34))) {
          const room = i16(m.u16(at0(0x34)) + 0x1e);
          w2(0x34, room);
          r.edi = m.u32(at0(0x2c)); r.esi = u32(room * 4);
          w(0x2c, c.A(0x00a3ff4c, null, r.edi, r.esi));
          r.edi = t;
        }
        m.w32(u32(m.u32(at0(0x2c)) + 4 * n()), m.u32(at0(0x14)));
        w2(0x30, n() + 1);
      }
      r.ebx = 0;
      w(0x1c, 0x00c267d8); w(0x20, 0x49); w(0x24, NONE);
      st(1);
      c.A(0x0081ada0, s, at0(0x1c), L, NONE);
      r.ebp = lo16(r.ebp || 0, n());
      st(0);
      let i = 0;
      for (; i < n() && i < 0x1c; i++) m.w8(at0(0x38 + i), div(i, 7));
      r.esi = i;
      const p = c.A(NEW, null, 0x34);
      w(0x18, p);
      st(2);
      const o = p !== 0 ? c.A(0x0081dbe0, p, 1, L, at0(0x38)) : 0;
      st(0);
      c.A(0x007b5cb0, t, o, 1);
      c.A(0x007b48f0, t);
      r.esi = m.u32(0x00ab51dc);
      if (m.u32(at0(0x2c)) !== 0) c.A(0x00a3ff52, null, m.u32(at0(0x2c)));
    } finally { done(); }
  });
  def(0x007b48f0, 0, 'none', (R, t) => {
    caller(R, R.sp, regs(R, {})).X(u32(u32(t) + 0xec), 0x18, 1, 1);
  });

  // 005d1340 (thiscall on an award's data; a date to fill; ret 4): the day it
  // is given (00404750), or no date
  def(0x005d1340, 1, 'u32', (R, t, out) => {                                 // untested
    const m = R.m, E = R.sp, D = u32(E - 8);
    out = u32(out);
    m.w32(D, 0);
    const a = m.u32(u32(u32(t) + 4));
    let x = D;
    if (a !== 0) x = caller(R, D, regs(R, {})).A(0x00404750, a, D);
    else { m.w32(D, DATE_VT); m.w16(u32(D + 4), 0); m.w16(u32(D + 6), 0x76c); }
    m.w32(out, DATE_VT);
    m.w16(u32(out + 4), m.u16(u32(x + 4))); m.w16(u32(out + 6), m.u16(u32(x + 6)));
    return out;
  });

  // ---- a team of the week or the month -------------------------------------

  const FREE_ = 0x00a3ff52, RESIZE = 0x00a3ff4c, VEC = 0x00ab5ef4;
  const w16s = (m, a) => m.i16(u32(a));
  // 00401dc0 ... 00401f40 (cdecl; qsort's comparators of two entries): the
  // best first: by the mark's mean, by one count and then the points, by the
  // figure +0x28 (down, up), by what a goalkeeper let in a game
  def(0x00401dc0, 2, 'i32', (R, _e, a, b) => {                               // untested
    const m = R.m, E = R.sp, x = m.u32(a), y = m.u32(b), K = f64(m, 0x00ab5ee8);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: x }));
    const f = (e, ra) => c.ftol(ra, w16s(m, e + 0x18) / w16s(m, e + 0x1a) * K);
    const q = c.r.edi = f(y, 0x00401df3);
    return (f(x, 0x00401e1a) - q) | 0;
  });
  for (const [a, o] of [[0x00401e20, 0x12], [0x00401e50, 0x14], [0x00401e80, 0], [0x00401ea0, 0x1c], [0x00401ed0, 0x1e]]) {
    def(a, 2, 'i32', (R, _e, p, q) => {                                      // untested
      const m = R.m, x = m.u32(p), y = m.u32(q), d = o === 0 ? 0 : w16s(m, y + o) - w16s(m, x + o);
      return d !== 0 ? d : w16s(m, y + 0x16) - w16s(m, x + 0x16);
    });
  }
  for (const [a, s] of [[0x00401f00, -1], [0x00401f20, 1]]) {
    def(a, 2, 'i32', (R, _e, p, q) => {                                      // untested
      const m = R.m, d = f64(m, u32(m.u32(p) + 0x28)) - f64(m, u32(m.u32(q) + 0x28));
      return caller(R, u32(R.sp + 4), regs(R, {})).ftol(m.u32(R.sp), s * d);
    });
  }
  // (goals by the games' figure, more for more than 15 and than 25)
  function rate(m, e) {
    const v = f64(m, u32(e + 0x28));
    if (!(v > f64(m, 0x00ab5ee0))) return f64(m, 0x00ab5eb8);
    const x = w16s(m, e + 0x12) / v;
    if (!(v > f64(m, 0x00ab5ed8))) return x;
    return x + f64(m, v > f64(m, 0x00ab5ed0) ? 0x00ab5ec0 : 0x00ab5ec8);
  }
  def(0x00401f40, 2, 'i32', (R, _e, p, q) => {                               // untested
    const m = R.m, x = m.u32(p), y = m.u32(q), d = rate(m, y) - rate(m, x), Z = f64(m, 0x00ab5ee0);
    return d < Z ? -1 : d > Z ? 1 : w16s(m, y + 0x12) - w16s(m, x + 0x12);
  });
  // 00401a80 (thiscall on an entry; another; ret 4): copied, but its first dword
  def(0x00401a80, 1, 'u32', (R, t, s) => {                                   // untested
    const m = R.m, at = o => u32(u32(t) + o), of = o => u32(u32(s) + o);
    for (const o of [4, 8, 0xc, 0x28, 0x2c]) m.w32(at(o), m.u32(of(o)));
    m.w8(at(0x10), m.u8(of(0x10))); m.w8(at(0x11), m.u8(of(0x11)));
    for (let o = 0x12; o <= 0x22; o += 2) m.w16(at(o), m.u16(of(o)));
    return u32(t);
  });
  // 0047afd0 (thiscall on a predicate; ret 4): the same dword
  def(0x0047afd0, 1, 'u32', (R, t, p) => (R.m.u32(R.m.u32(u32(u32(t) + 4))) === R.m.u32(p) ? 1 : 0));
  // 00403f20 (thiscall on an array of dwords, vf +0x20; ret 4): a place's address
  def(0x00403f20, 1, 'u32', (R, t, i) => {
    const m = R.m;
    if (i32(i) < 0 || i32(i) >= m.i32(u32(u32(t) + 8))) no(0x00403f36);
    return u32(m.u32(u32(u32(t) + 4)) + 4 * i32(i));
  });
  // 004534d0 (thiscall on a list, vf +0x10; a place, a byte, is the order
  // kept; ret 0xc): one taken out; the last put there first when it is not
  def(0x004534d0, 3, 'none', (R, t, i, own, keep) => {
    const m = R.m, at = k => u32(m.u32(u32(u32(t) + 4)) + 4 * k);
    t = u32(t);
    const last = m.i16(u32(t + 8)) - 1;
    let k = i16(i);
    if ((keep & 0xff) === 0 && k !== last) {
      const x = m.u32(at(k)), z = last;
      h('34f0');
      m.w32(at(k), m.u32(at(z))); m.w32(at(z), x);
      m.w32(u32(R.sp + 4), last & 0xffff); m.w32(u32(R.sp + 8), 1); m.w32(u32(R.sp + 0xc), 1);
      k = z;
    }
    for (; k < m.i16(u32(t + 8)) - 1; k++) m.w32(at(k), m.u32(at(k + 1)));
    m.w16(u32(t + 8), m.u16(u32(t + 8)) - 1);
  });
  // 0060c880 (thiscall on an array of dwords; a value, a place, a byte; ret
  // 0xc): put there, the array made longer (by 10s), the new ones 0
  def(0x0060c880, 3, 'none', (R, t, v, i) => {                               // untested
    const m = R.m, E = R.sp;
    t = u32(t); i = i32(i);
    if (i >= m.i32(u32(t + 8))) {
      let room = m.i32(u32(t + 0xc));
      if (i >= room) {
        do room += 10; while (i >= room);
        save(R, E, 'ebx', 'esi', 'edi', 'ebp');
        m.w32(u32(t + 0xc), room);
        const p = caller(R, u32(E - 0x10), regs(R, { ebx: u32(i), esi: t, edi: u32(room) })).A(0x00401050, 0x00eecc70, m.u32(u32(t + 4)), 4 * room);
        m.w32(u32(t + 4), p);
        for (let k = m.i32(u32(t + 8)); k < room; k++) m.w32(u32(p + 4 * k), 0);
      }
      m.w32(u32(m.u32(u32(t + 4)) + 4 * i), v);
      m.w32(u32(t + 8), i + 1);
    } else m.w32(u32(m.u32(u32(t + 4)) + 4 * i), v);
  });
  // 00405d40 (thiscall on a list): emptied
  def(0x00405d40, 0, 'none', (R, t) => {                                     // untested
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    m.w32(t, VEC);
    if (m.u32(u32(t + 4)) !== 0) { caller(R, u32(E - 4), regs(R, { esi: t })).A(FREE_, null, m.u32(u32(t + 4))); m.w32(u32(t + 4), 0); }
    m.w16(u32(t + 8), 0);
  });
  // 00404710 (thiscall on a chain): the next, or 0
  def(0x00404710, 0, 'u32', (R, t) => {                                      // untested
    const m = R.m, e = m.u32(u32(u32(t) + 0xc));
    if (e === 0) return 0;
    m.w32(u32(u32(t) + 0xc), m.u32(u32(e + 8)));
    return m.u32(e);
  });
  // 00405da0 (thiscall on a list; a dword's address; ret 4): its place or -1
  def(0x00405da0, 1, 'u32', (R, t, p) => {                                   // untested
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, u32(E - 8), 'edi');
    m.w32(u32(E - 4), u32(p)); m.w32(u32(E - 8), 0x00ab628c);
    if (m.u32(u32(t + 4)) === 0) return NONE;
    save(R, u32(E - 0xc), 'ebx', 'esi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 0x14), r), last = m.i16(u32(t + 8)) - 1;
    r.ebx = u32(last);
    for (let i = r.esi = 0; i <= last; r.esi = ++i) if (c.x(u32(E - 8), 0, u32(m.u32(u32(t + 4)) + 4 * i)) !== 0) return i;
    return NONE;
  });
  // 00829980 (thiscall on a list; a dword; ret 4): put at its end (room by 25)
  def(0x00829980, 1, 'u32', (R, t, x) => {                                   // untested
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const n = m.u16(u32(t + 0xc));
    if (m.u16(u32(t + 8)) === n) {
      m.w16(u32(t + 0xc), n + 0x19);
      m.w32(u32(t + 4), caller(R, u32(E - 4), regs(R, { esi: t })).A(0x00401050, 0x00eecc70, m.u32(u32(t + 4)), 4 * i16(n + 0x19)));
    }
    const k = m.i16(u32(t + 8));
    m.w32(u32(m.u32(u32(t + 4)) + 4 * k), x);
    m.w16(u32(t + 8), k + 1);
    return u32(i16(k + 1) - 1);
  });
  // 00657860 (thiscall on one of the staff): the chain of his news kept, or 0
  def(0x00657860, 0, 'u32', (R, t) => {                                      // untested
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t })), p = c.A(PART, null, m.u8(0x00d0d326));
    if (p === 0 || m.u32(u32(p + 8)) === 0) return 0;
    return c.A(0x00657430, m.u32(u32(p + 8)), m.u32(u32(t + 0x98)));
  });
  // 00402b80 (thiscall on what is asked of the candidates; an award; ret 4):
  // filled: the games at least (+0), whose nation or continent (+4, +0x14,
  // +0x24), the age at most (+8), a formation (+0x2c), the order (+0x30), how
  // many of a club and of a place (+0x34, +0x35)
  def(0x00402b80, 1, 'none', (R, t, a) => {                                  // untested
    const m = R.m, E = R.sp;
    t = u32(t); a = u32(a);
    save(R, E, 'esi', 'edi');
    if (a === 0) return;
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: a })), at = o => m.u32(u32(a + o)), b = o => m.u8(u32(a + o));
    const w = (o, v) => m.w32(u32(t + o), v), wb = (o, v) => m.w8(u32(t + o), v);
    for (let o = 0; o <= 0x28; o += 4) if (o !== 8) w(o, NONE);
    wb(8, 0xff); wb(0x2c, 0); w(0x30, 0); wb(0x34, 3); wb(0x35, 2);
    const age = i8(b(0x5a));
    wb(8, age >= 0x10 && age <= 0x28 ? age : 0xff);
    wb(0x34, 3); wb(0x35, 2);
    if (at(0x38) !== 0) w(4, c.X(at(0x38), 8));
    else if (at(0x34) !== 0) w(0x14, c.X(at(0x34), 8));
    else if (c.a(0x0074be30, a) !== 0) w(0x24, c.X(at(0x30), 8));
    const what = b(0x4a), kind = b(0x4b);
    if (what === 1) wb(0x2c, i8(b(0x59)) >= 1 && i8(b(0x59)) <= 0x15 ? 3 : b(0x59));
    let least;
    if (what === 4 || what === 0x1e || kind === 1) least = 1;
    else if (kind === 2) least = 3;
    else if (kind === 5 || kind === 3) least = 0xa;
    else if (at(0x38) !== 0) least = at(0x34) !== 0 ? 0xa : at(0x30) !== 0 ? 5 : 3;
    else least = 2;
    w(0, least);
    const by = v => w(0x30, v);
    if (what === 5) return by(0x00401f00);
    if (what === 2) return by(0x00401f20);
    if (what === 4) return by(0x00401ea0);
    if (what === 0x1e) return by(0x00401ed0);
    if (c.a(0x00401300, a) !== 0) return by(0x00401e20);
    if (c.a(0x0074be30, a) !== 0) return by(0x00401e50);
    if (c.a(0x00401320, a) !== 0) return by(0x00401e80);
    if (kind === 1 || kind === 2) return by(0x00401dc0);
    if (kind === 5) return by(at(0x34) !== 0 ? 0x00401e20 : at(0x30) === 0 ? 0x00401e80 : 0x00401e50);
    if (kind === 3) return by(at(0x34) !== 0 ? 0x00401f40 : at(0x30) === 0 ? 0x00401e80 : 0x00401e50);
    if (at(0x38) === 0) return by(0x00401dc0);
    by(at(0x34) !== 0 ? 0x00401e20 : at(0x30) !== 0 ? 0x00401e50 : 0x00401e80);
  });
  // 0040a5f0 (thiscall on the list of those with a mark; a list to fill, how
  // many at most, an award, what is asked (00402b80) by value; ret 0x44; ax):
  // the best who meet it, the games asked for one fewer each round
  def(0x0040a5f0, 17, 'u32', (R, t, out, max, a, ...q) => {                  // untested
    const m = R.m, E = R.sp, S = u32(E - 0x4c), w = (o, v) => m.w32(u32(S + o), v), g = o => m.u32(u32(S + o));
    t = u32(t); out = u32(out); a = u32(a);
    const done = seh(R, E, 0x00a41648);
    try {
      save(R, u32(E - 0x3c), 'ebx', 'ebp', 'esi');
      const r = regs(R, { ebx: 0, ebp: t, esi: a }), c = caller(R, u32(S + 4), r);
      w(0x28, t);
      if (a === 0) return 0;
      if (i16(max) < 0 || i16(max) > m.i16(u32(t + 8))) m.w16(u32(E + 8), m.u16(u32(t + 8)));
      max = m.i16(u32(E + 8));
      if (i32(q[0]) < 0) w(0x5c, 3);
      c.X(out, 0x18, 1, 1);
      if (m.u32(u32(t + 4)) !== 0 && m.i16(u32(t + 8)) >= 2) c.A(0x00a4010e, null, m.u32(u32(t + 4)), m.i16(u32(t + 8)), 4, q[12]);
      save(R, u32(S + 4), 'edi');
      c.esp = S;
      const L = u32(S + 0x30);
      w(0x34, 0); m.w16(u32(S + 0x38), 0); w(0x30, 0x00ab6348); m.w16(u32(S + 0x3c), 0);
      const comp = m.u32(u32(a + 0x38)), what = m.u8(u32(a + 0x4a));
      r.edi = 0;
      w(0x48, 0); w(0x10, 0); w(0x14, 0);
      let Q = 0, stage = 0;
      if (comp !== 0 && c.x(comp, 0x1c, 1) !== 0) { Q = r.edi = comp; w(0x10, Q); stage = c.X(Q, 0x100); w(0x14, stage); }
      const age = q[2] & 0xff, nation = x => c.A(0x0074d2f0, x), num = x => c.X(x, 8), up = x => m.u32(u32(x + 0x88));
      const fits = e => {
        if (Q !== 0 && c.x(Q, 0x30) !== 0 && m.u8(u32(a + 0x4b)) === 3) { if (i32(g(0x5c)) > f64(m, u32(e + 0x28))) return false; }
        else if (m.i16(u32(e + 0x1a)) < i32(g(0x5c))) return false;
        const p = r.ebx = m.u32(u32(e + 4));
        w(0x18, p);
        if (p === 0 || c.A(0x00722030, p) === 0) return false;
        const nat = r.ebp = c.X(p, 0x60);
        if (nat === 0) return false;
        const club = r.edi = c.X(p, Q !== 0 && stage !== 0 && m.u8(u32(stage + 0x2d)) <= 1 ? 0x84 : 0x90);
        if (club === 0) return false;
        if (age !== 0xff && i8(c.X(p, 0x28, 0)) > i8(age)) return false;
        for (let j = r.esi = 0; i16(j) < m.i16(u32(out + 8)); r.esi = ++j) {
          if (c.X(out, 0x24, j) !== 0 && m.u32(u32(c.X(out, 0x24, j) + 4)) === p) return false;
        }
        r.ebx = a;
        if (c.a(0x0074c6d0, a, p, 0) === 0) return false;
        const [, n60, , n68, n6c, n70, n74, n78, n7c, n80, n84] = q.map(u32);
        r.esi = n68;
        if (n68 !== NONE && num(nat) !== n68) return false;
        r.esi = n6c;
        if (n6c !== NONE && nation(club) !== 0 && num(nation(club)) !== n6c) return false;
        r.esi = n74;
        if (n74 !== NONE && num(nat) === n74) return false;
        r.esi = n70;
        if (n70 !== NONE && num(nat) !== n70 && (nation(club) === 0 || num(nation(club)) !== n70)) return false;
        r.esi = n78;
        if (n78 !== NONE && up(nat) !== 0 && num(up(nat)) !== n78) return false;
        r.esi = n7c;
        if (n7c !== NONE && nation(club) !== 0 && up(nation(club)) !== 0 && num(up(nation(club))) !== n7c) return false;
        r.esi = n84;
        if (n84 !== NONE && up(nat) !== 0 && num(up(nat)) === n84) return false;
        r.esi = n80;
        if (n80 !== NONE && up(nat) !== 0 && num(up(nat)) !== n80
          && (nation(club) === 0 || up(nation(club)) === 0 || num(up(nation(club))) !== n80)) return false;
        r.esi = n60;
        if (n60 !== NONE && m.u8(u32(club + 0x24)) !== 1 && m.u32(u32(club + 0x30)) !== 0 && num(m.u32(u32(club + 0x30))) !== n60) {
          let x = up(club);
          if (x === 0) {
            x = m.u32(u32(a + 0x38));
            if (x === 0 || c.x(x, 0x34) === 0) return false;
            x = m.u32(u32(a + 0x38));
          }
          if (num(x) !== n60) return false;
        }
        // one told of in the last days for the same is passed over
        r.ebx = lo(r.ebx, 1);
        let free = true;
        const l = c.A(0x00657860, c.A(0x00722030, p));
        r.ebp = a; r.esi = l;
        if (l !== 0 && what !== 1) {
          const last = m.i16(l) - 1;
          let k = r.edi = 0;
          m.w32(u32(l + 0xc), m.u32(u32(l + 8)));
          w(0x2c, last);
          if (last >= 0) {
            while (k < 5) {
              const x = c.A(0x00404710, l);
              if (x === 0) break;
              const y = m.u32(u32(x + 0x24));
              if (y !== 0 && m.u8(u32(y + 0x4a)) === 4) continue;
              r.edi = ++k;
              if (m.u32(u32(a + 0x38)) !== m.u32(u32(x + 0x20)) || m.u8(u32(x + 0x10)) === 0x1e) continue;
              if (i32(c.A(0x00975770, DATE, u32(x + 4))) >= 4) continue;
              h('aa71');
              free = false;
              r.ebx = lo(r.ebx, 0);
              break;
            }
          }
          c.A(0x004ca380, l);
          c.A(0x009740b0, null, l);
        }
        if (what === 4 || what === 0x1e) return true;
        if (what === 1 || !free) return free;
        const his = c.X(p, 0x98);
        w(0x1c, his);
        if (c.A(0x00405da0, L, u32(S + 0x1c)) !== NONE) return false;
        c.A(0x00829980, L, his);
        return true;
      };
      for (; i32(g(0x5c)) > 0; w(0x5c, i32(g(0x5c)) - 1)) {
        for (let i = 0; i16(i) < m.i16(u32(t + 8)); w(0x20, ++i)) {
          w(0x20, i);
          if (m.i16(u32(out + 8)) >= max) break;
          const e = r.esi = c.X(t, 0x24, i);
          w(0x24, e);
          if (e !== 0 && fits(e)) c.X(out, 4, e);
          r.ebp = t; r.edi = Q;
        }
      }
      r.esi = lo16(r.esi, m.u16(u32(out + 8)));
      c.esp = u32(S + 4);
      if (g(0x34) !== 0) c.A(FREE_, null, g(0x34));
      return m.u16(u32(out + 8));
    } finally { done(); }
  });
  // 008bffb0 (thiscall on a set of orders for a team; a formation; ret 4)
  def(0x008bffb0, 1, 'u32', (R, t) => {                                      // untested
    const m = R.m, E = R.sp, at = o => u32(u32(t) + o), st = v => m.w8(u32(E - 4), v);
    t = u32(t);
    const done = seh(R, E, 0x00a866fd);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebx', 'ebp', 'esi', 'edi');
      const c = caller(R, u32(E - 0x20), regs(R, { esi: t, edi: at(6) }));
      m.w32(u32(E - 4), 0);
      m.w32(t, 0x00ab5650);
      [[6, 'edi'], [0x12, 'ebp'], [0x1e, 'ebx']].forEach(([o, n], i) => {
        c.r[n] = at(o);
        if (i !== 0) st(i);
        c.A(0x0097ac30, at(o));
        m.w32(at(o), 0x00ab53f8);
      });
      st(3);
      c.A(0x00a400ac, null, at(0x30), 0x52, 0xb, 0x008be6c0, 0x0081afc0);
      m.w32(at(0x3b6), 0x00beaf7c); m.w32(at(0x3ba), 0);
      st(5);
      c.A(0x00977690, at(6), 0x00c41aa4, 0);
      c.A(0x0097cef0, at(0x12), 0x00c41aa0);
      c.A(0x0097cef0, at(0x1e), 0x00ab6849);
      m.w32(at(0x2a), 0); m.w8(at(0x2e), 0); m.w8(at(0x3c6), 1); m.w16(at(4), 0); m.w8(at(0x2f), 0xa);
      c.A(0x008bd1b0, null, t, u32(E + 4));
      return t;
    } finally { done(); }
  });
  // 004099a0 (thiscall on a team's award; a list, what is asked by value;
  // ret 0x3c): those too many of a club or of a place taken out, from the
  // last, down to 70
  def(0x004099a0, 15, 'none', (R, t, arr, ...q) => {                         // untested
    const m = R.m, E = R.sp, A = u32((E - 4) & ~7), S = u32(A - 0x460);
    save(R, E, 'ebp');
    arr = u32(arr);
    const done = seh(R, A, 0x00a41607), w = (o, v) => m.w32(u32(S + o), v), g = o => m.u32(u32(S + o)), b = o => m.u8(u32(S + o)), at0 = o => u32(S + o);
    try {
      save(R, u32(A - 0x454), 'ebx', 'esi', 'edi');
      const r = regs(R, { ebp: u32(E - 4), ebx: 0 }), c = caller(R, S, r), st = v => m.w8(at0(0x45c), v), n = m.i16(u32(arr + 8));
      const LIST = at0(0x1c), CLUBS_ = at0(0x58), PLACES = at0(0x30);
      m.w16(at0(0x2c), n);
      c.A(0x008bffb0, at0(0x88), i8(q[11]) > 0 ? i8(q[11]) : 3);
      w(0x45c, 0);
      w(0x20, 0); m.w8(at0(0x24), 0); w(0x1c, 0x00ab62f0); m.w8(at0(0x28), 0);
      st(1);
      for (let i = r.esi = 0; i < 0xb; r.esi = ++i) {
        w(0x10, i);
        const v = c.A(0x008bd070, at0(0x88), i);
        w(0x14, v);
        if (b(0x24) === b(0x28)) {
          m.w8(at0(0x28), b(0x28) + 0xc);
          w(0x20, c.A(RESIZE, null, g(0x20), 2 * i8(b(0x28))));
        }
        m.w16(u32(g(0x20) + 2 * i8(b(0x24))), v);
        m.w8(at0(0x24), b(0x24) + 1);
      }
      w(0x4c, 0); w(0x50, 0); w(0x48, 0x00ab68dc); w(0x54, 0);
      st(2);
      const find = (P2, last) => {
        w(P2 + 4, at0(0x18)); w(P2, 0x00ab6284);
        if (g(0x4c) === 0) return -1;
        r.edi = g(0x4c);
        for (let i = r.esi = 0; i <= last; r.esi = ++i, r.edi = u32(r.edi + 4)) if (c.x(at0(P2), 0, u32(g(0x4c) + 4 * i)) !== 0) return i;
        return -1;
      };
      w(0x18, 0);
      for (let i = 0; i16(i) < n; i++) {
        const club = m.u32(u32(c.X(arr, 0x24, i) + 8));
        w(0x18, club);
        if (club === 0 || find(0x40, i32(g(0x50)) - 1) >= 0) continue;
        const k = i32(g(0x50));
        w(0x14, club);
        if (k === i32(g(0x54))) { w(0x54, k + 0xa); w(0x4c, c.A(RESIZE, null, g(0x4c), 4 * (k + 0xa))); }
        m.w32(u32(g(0x4c) + 4 * k), club);
        w(0x50, k + 1);
      }
      for (const o of [0x5c, 0x60, 0x64, 0x34, 0x38, 0x3c]) w(o, 0);
      w(0x58, 0x00ab631c); w(0x30, 0x00ab631c);
      st(4);
      r.ebx = 0;
      const last = i32(g(0x50)) - 1;
      w(0x14, last);
      c.A(0x0060c880, CLUBS_, 0, last, 1);
      c.A(0x0060c880, PLACES, 0, i8(b(0x24)) - 1, 1);
      const cell = (l, i) => c.X(l, 0x20, i);
      const his = e => { const x = m.u32(u32(e + 4)), s = c.A(0x00722050, x); return s === 0 || c.X(c.A(0x00722050, x), 0x80) === 0 ? 0 : c.A(0x00722050, x); };
      // the places of the formation he can fill, one after another
      const places = (s, f) => {
        const v = c.under([at0(0x80)], () => c.X(s, 0x80)), pos = m.u16(u32(c.A(0x0071e9d0, v, at0(0x80)) + 4));
        m.w16(at0(0x74), pos);
        m.w8(at0(0x40), 0);
        for (let i = 0; i < i8(b(0x24)); m.w8(at0(0x40), ++i)) {
          r.ebx = lo(r.ebx, i);
          const x = m.u16(cell(LIST, g(0x40)));
          m.w16(at0(0x7c), x);
          if ((x & pos) !== 0 && f(i) === false) return false;
        }
        return true;
      };
      const more = (p, d) => m.w32(p, m.i32(p) + d);
      for (let i = 0; i16(i) < n; i++) {
        w(0x10, i);
        const e = r.ebx = c.X(arr, 0x24, i);
        if (e === 0 || m.u32(u32(e + 4)) === 0) continue;
        w(0x18, m.u32(u32(e + 8)));
        if (g(0x18) === 0) continue;
        const k = find(0x68, last);
        if (k >= 0) more(cell(CLUBS_, k), 1);
        const s = his(e);
        if (s !== 0) places(s, j => { more(cell(PLACES, j), 1); });
      }
      const of = i8(q[13]), at = i8(q[13] >> 8);
      for (let i = r.ebx = n - 1; i >= 0; r.ebx = u32(--i)) {
        w(0x10, i);
        if (m.i16(u32(arr + 8)) <= 0x46) break;
        const e = r.esi = c.X(arr, 0x24, i);
        w(0x18, m.u32(u32(c.X(arr, 0x24, i) + 8)));
        if (g(0x18) === 0) { c.X(arr, 0x10, i, 1, 1); continue; }
        const s = his(e);
        if (s !== 0 && !places(s, j => {
          if (m.i32(cell(PLACES, j)) <= of || m.i32(cell(PLACES, j)) <= at) return false;
          more(cell(PLACES, j), -1);
        })) continue;
        r.ebx = u32(i);
        const k = find(0x68, last);
        if (k < 0 || m.i32(cell(CLUBS_, k)) <= of) continue;
        h('9ee7');
        c.X(arr, 0x10, i, 1, 1);
        more(cell(CLUBS_, k), -1);
      }
      r.esi = 0; r.edi = 0x00ab631c; r.ebx = 0x00ab5f20;
      for (const o of [0x34, 0x5c, 0x4c, 0x20]) if (g(o) !== 0) { c.A(FREE_, null, g(o)); w(o, 0); }
      w(0x45c, NONE);
      c.A(0x004014b0, at0(0x88));
    } finally { done(); }
  });
  // 00654730 (thiscall on a piece of a person's news; a club, an award, a
  // year, a byte; ret 0x10): an award won, today
  def(0x00654730, 4, 'none', (R, t, club, a, year, x) => {                   // untested
    const m = R.m, w = (o, v) => m.w32(u32(u32(t) + o), v);
    a = u32(a);
    m.w16(u32(u32(t) + 0xa), m.u16(YEAR)); m.w16(u32(u32(t) + 8), m.u16(DATE + 4)); m.w8(u32(u32(t) + 0xc), m.u8(DATE + 8));
    m.w8(u32(u32(t) + 0x10), 0x1e);
    w(0x14, club); w(0x24, a);
    w(0x20, a !== 0 ? m.u32(u32(a + 0x38)) : 0);
    w(0x28, year & 0xffff); w(0x2c, i8(x));
  });
  // 0065bb00 (thiscall on the people's news; a person, a club, an award, a
  // year, a byte; ret 0x14): written for them
  def(0x0065bb00, 5, 'none', (R, t, p, club, a, year, x) => {                // untested
    const m = R.m, E = R.sp, M = u32(E - 0x40);
    t = u32(t); p = u32(p); a = u32(a);
    const done = seh(R, E, 0x00a69f58);
    save(R, u32(E - 0x40), 'ebx', 'edi');
    if (p !== 0 && a !== 0) {
      save(R, u32(E - 0x48), 'esi');
      const c = caller(R, u32(E - 0x4c), regs(R, { ebx: p, edi: t, esi: a }));
      c.A(0x00654280, M);
      m.w32(u32(E - 4), 0);
      c.A(0x00654730, M, club, a, year, x);
      c.A(0x00657b40, t, p, M);
    }
    done();
  });
  // 0076ab80, 0076aac0, 0076ac20 (thiscall on a player; a sum; ret 4): his
  // standing (+0xe, +0x10, +0x12) raised by it, less the higher it is
  for (const [a, o, steps, least, ras] of [
    // (where each bound stands, its factor; last, where the bound below all is)
    [0x0076ab80, 0xe, [[0x0076ab8b, 0x00adb6f8], [0x0076abae, 0x00bf3388]], 0x0076abd1, [0x0076aba7, 0x0076abca, 0x0076abed]],
    [0x0076aac0, 0x10, [[0x0076aadc, 0x00adb6f8], [0x0076aaff, 0x00bf3388]], 0x0076ab22, [0x0076aaf8, 0x0076ab1b, 0x0076ab3e]],
    [0x0076ac20, 0x12, [[0x0076ac2b, 0x00ab6e98], [0x0076ac4e, 0x00adb6f8], [0x0076ac71, 0x00bf3388]], 0x0076ac94, [0x0076ac47, 0x0076ac6a, 0x0076ac8d, 0x0076acb0]]]) {
    def(a, 1, 'none', (R, t, x) => {                                         // untested
      const m = R.m, E = R.sp;
      t = u32(t);
      save(R, E, 'esi', 'edi');
      const c = caller(R, u32(E - 8), regs(R, { edi: t }));
      if (o === 0x10) c.X(vb(m, t, 4), 8);
      const v = m.i16(u32(t + o));
      let k = steps.findIndex(s => v > imm(s[0], 2)), by = 0;
      if (k < 0 && v < imm(least, 2)) { k = steps.length; by = 0x00c13d50; } else if (k >= 0) by = steps[k][1];
      let s;
      if (by !== 0) { m.w32(u32(E + 4), i16(x)); s = v - c.ftol(ras[k], i16(x) * f64(m, by)); } else s = v + i32(x);
      s = i16(s);
      m.w16(u32(t + o), s > 0x2710 ? 0x2710 : s < 1 ? 1 : s);
    });
  }
  // 005d13f0 (thiscall; one of the staff, an award; ret 8; al): what it does
  // for a player's standing, or for a coach's and for the club
  def(0x005d13f0, 2, 'u8', (R, t, p, a) => {                                 // untested
    const m = R.m, E = R.sp;
    p = u32(p); a = u32(a);
    save(R, u32(E - 0xc), 'esi');
    if (p === 0) return 0;
    save(R, u32(E - 0x10), 'edi');
    if (a === 0) return 0;
    save(R, u32(E - 0x14), 'ebx', 'ebp');
    const r = regs(R, { esi: p, edi: a }), c = caller(R, u32(E - 0x1c), r), K = f => f64(m, f), b = o => m.u8(u32(a + o));
    if (c.A(0x00722050, p) !== 0 && b(0x4a) === 6) {
      const q = r.ebp = c.A(0x00722050, p);
      c.X(q, 0xc);
      let s = m.i16(u32(a + 0x48)) || i8(b(0x5b)) || i8(b(0x5c)) || (m.u32(u32(a + 0x38)) !== 0 ? m.i16(u32(m.u32(u32(a + 0x38)) + 0x60)) : 0);
      if (s < 1) s = c.a(0x00401320, a) !== 0 ? 0xa : c.a(0x0074be30, a) !== 0 ? 5 : 1;
      else if (s > 0x14) s = 0x14;
      if (b(0x5a) === 0x15) s = c.ftol(0x005d14ce, i16(s) * K(0x00ab5ec8));
      if (c.a(0x00401320, a) !== 0) s = c.ftol(0x005d150f, i16(s) * K(0x00becc58));
      else if (c.a(0x0074be30, a) !== 0) s = c.ftol(0x005d150f, i16(s) * K(0x00adb608));
      if (b(0x4b) === 2) s = Math.imul(s, 7); else if (b(0x4b) === 5) s = Math.imul(s, 0x32);
      r.esi = u32(s);
      const v = i16(s);
      c.A(0x0076ac20, q, c.ftol(0x005d1542, v * K(0x00ab6c28)));
      const club = r.edi = c.X(vb(m, q, 4), 0x90);
      if (club !== 0) {
        const nat = r.ebx = c.X(vb(m, q, 4), 0x60);
        if (c.A(0x0074d2f0, club) === nat) { h('1582'); c.A(0x0076ab80, q, s); c.A(0x0076aac0, q, s); return 1; }
      }
      c.A(0x0076ab80, q, c.ftol(0x005d15ad, v * K(0x00ab6d28)));
      c.A(0x0076aac0, q, s);
      return 1;
    }
    if (c.A(0x00722010, p) === 0 || (b(0x4a) !== 3 && b(0x4a) !== 0x17)) return 1;
    h('15e7');
    const s = r.esi = c.A(0x00722010, p), v = m.i16(u32(a + 0x48));
    const had = c.X(s, 8), up = c.ftol(0x005d1612, v * K(0x00becc50));
    c.X(s, 0xa8, had - c.ftol(0x005d1623, v * K(0x00becc48)));
    const club = r.ebp = c.X(vb(m, s, 4), 0x90);
    let home = false;
    if (club !== 0) { const nat = r.ebx = c.X(vb(m, s, 4), 0x60); home = c.A(0x0074d2f0, club) === nat; }
    const now = c.X(s, 0x10), F = c.ftol(home ? 0x005d168a : 0x005d16b6, v * K(0x00becc40));
    c.X(s, 0xb0, now - c.ftol(0x005d16c7, v * K(home ? 0x00becc38 : 0x00becc48)));
    const third = c.X(s, 0xc);
    c.X(s, 0xac, third - c.ftol(0x005d16fc, v * K(0x00becc38)));
    if (club !== 0) c.A(0x0074f750, club, c.under([F, up], () => c.ftol(0x005d1724, v * K(0x00becc40))), F, up);
    return 1;
  });
  // 0055e000 (thiscall; a person, a club, three bytes; ret 0x14): kept
  def(0x0055e000, 5, 'none', (R, t, p, club, x, y, z) => {                   // untested
    const m = R.m;
    t = u32(t);
    m.w32(t, p); m.w32(u32(t + 4), club); m.w8(u32(t + 8), x); m.w8(u32(t + 9), y); m.w8(u32(t + 0xa), z);
  });
  // 005483d0 (thiscall on a message; a list, an award, a club, a byte; ret
  // 0x10): filled with the first three of the list (of the club's for a team)
  def(0x005483d0, 4, 'none', (R, t, list, a, team, x) => {                   // untested
    const m = R.m, E = R.sp;
    t = u32(t); list = u32(list); a = u32(a); team = u32(team);
    const done = seh(R, E, 0x00a598db);
    try {
      save(R, u32(E - 0x14), 'esi', 'edi');
      if (a === 0) return;
      save(R, u32(E - 0x1c), 'ebx');
      if (m.i16(u32(list + 8)) <= 0) return;
      save(R, u32(E - 0x20), 'ebp');
      const r = regs(R, { ebx: list, edi: t, esi: a, ebp: 0 }), c = caller(R, u32(E - 0x24), r), L = u32(t + 0x20), b = o => m.u8(u32(a + o)), wb = (o, v) => m.w8(u32(t + o), v);
      wb(0x43, 0); wb(0x44, 0);
      c.X(L, 0x18, 1, 1);
      for (let i = r.ebp = 0; i16(i) < m.i16(u32(list + 8)); r.ebp = ++i) {
        if (m.i16(u32(t + 0x28)) >= 3) break;
        if (b(0x4a) === 1 && m.u32(u32(c.X(list, 0x24, i) + 8)) !== team) continue;
        const p = c.A(NEW, null, 0x30);
        m.w32(u32(E + 4), p);
        m.w32(u32(E - 4), 0);
        const o = r.esi = p !== 0 ? c.A(0x00402dc0, p) : 0;
        m.w32(u32(E - 4), NONE);
        c.A(0x00401a80, o, c.X(list, 0x24, i));
        const club = m.u32(u32(o + 8));
        if (club !== 0 && c.x(club, 0x18) === 0 && m.u8(u32(m.u32(u32(o + 8)) + 0x24)) !== 1) {
          const top = m.u32(u32(m.u32(u32(o + 8)) + 0x1c));
          m.w32(u32(o + 8), m.i8(u32(top + 0x60)) > 0 ? c.X(u32(top + 0x58), 0x24, 0) : 0);
        }
        if (team !== 0 && i === 0) m.w32(u32(o + 8), team);
        c.X(L, 4, o);
        r.esi = a;
      }
      wb(0x40, x); m.w32(u32(t + 0x30), a); wb(0x41, b(0x4a) === 1 ? 1 : 0); wb(0x42, 0);
      const comp = m.u32(u32(a + 0x38));
      if (comp !== 0 && c.x(comp, 0x1c, 1) !== 0) {
        r.esi = comp;
        if (c.x(comp, 0x4c) !== 0 || c.x(comp, 0x44) !== 0 || c.x(comp, 0x48) !== 0) wb(0x42, 1);
      }
      if (m.u16(u32(t + 0x28)) === 0) return;
      const e = r.esi = c.X(L, 0x24, 0), who = () => m.u32(u32(e + 4));
      if (e === 0) return;
      if ((b(0x4a) === 3 || b(0x4a) === 0x17) && b(0x4b) === 2 && who() !== 0 && c.A(0x00722010, who()) !== 0
        && c.A(0x00654f30, c.A(0x00722010, who())) !== 0) {
        h('859b');
        const j = r.ebx = c.A(0x00654f30, c.A(0x00722010, who()));
        if (j !== 0 && c.X(who(), 0x90) !== 0) {
          const p = r.ebp = who(), g = [m.u8(u32(j + 0xe8)), m.u8(u32(j + 0xe9)), 1];
          c.A(0x0055e000, u32(t + 0x34), p, c.under(g, () => c.X(p, 0x90)), ...g);
          wb(0x43, 1);
        }
      }
      if (b(0x4a) !== 6 || b(0x4b) !== 2 || who() === 0 || c.A(0x007220f0, who()) === 0) return;
      h('861e');
      if (c.A(0x007220f0, who()) !== 0 && c.X(c.A(0x007220f0, who()), 0x80) !== 0) {
        const T = u32(E - 0x14), s = c.A(0x007220f0, who());
        m.w16(u32(t + 0x4c), m.u16(u32(c.A(0x0071e9d0, c.under([T], () => c.X(s, 0x80)), T) + 4)));
      }
      wb(0x44, 1);
      m.w32(u32(t + 0x50), 0);
      if (c.X(who(), 0x90) !== 0) m.w32(u32(t + 0x50), c.A(0x0074f9c0, c.X(who(), 0x90)));
      if (m.u32(u32(t + 0x50)) === 0) m.w32(u32(t + 0x50), c.A(0x00547fb0, m.u32(0x00d54f20), 0x23e56));
      if (c.X(who(), 0x98) !== 0) c.A(0x0042f0d0, u32(t + 0x58), who());
    } finally { done(); }
  });
  // 00409490, 004096c0, 0040ad20 (thiscall on a list of entries it owns): its
  // destructor: every one freed, then the array; the next class's after it
  for (const [a, handler, vt, next] of [[0x00409490, 0x00a41598, 0x00ab63a4, 0], [0x004096c0, 0x00a415b8, 0x00ab6880, 0x00409490], [0x0040ad20, 0x00a416a8, 0x00ab6990, 0x004096c0]]) {
    def(a, 0, 'none', (R, t) => {                                            // untested
      const m = R.m, E = R.sp;
      t = u32(t);
      const done = seh(R, E, handler);
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebp', 'esi');
      m.w32(t, vt);
      const r = regs(R, { ebp: 0, esi: t }), c = caller(R, u32(E - 0x18), r), data = () => m.u32(u32(t + 4));
      m.w32(u32(E - 4), 0);
      if (data() !== 0) {
        save(R, u32(E - 0x18), 'edi', 'ebx');
        c.esp = u32(E - 0x20);
        for (let i = r.edi = 0; i < m.i16(u32(t + 8)); r.edi = ++i) { r.ebx = 4 * i; c.X(t, 0x28, u32(data() + 4 * i)); m.w32(u32(data() + 4 * i), 0); }
        c.esp = u32(E - 0x18);
        if (data() !== 0) { c.A(FREE_, null, data()); m.w32(u32(t + 4), 0); }
      }
      m.w16(u32(t + 8), 0);
      if (next !== 0) { m.w16(u32(t + 0xc), 0); m.w32(u32(E - 4), NONE); c.A(next, t); } else m.w32(t, VEC);
      done();
    });
  }
  // 0040b040 (thiscall on a team's award, vf +0x14; a date, a list or 0 for
  // its own; ret 8): the team chosen, a place of the formation after another;
  // written for each of them, told to their clubs
  def(0x0040b040, 2, 'none', (R, t, date, from) => {                         // untested
    const m = R.m, E = R.sp, A = u32((E - 4) & ~7), S = u32(A - 0x4d8), at0 = o => u32(S + o), w = (o, v) => m.w32(at0(o), v), g = o => m.u32(at0(o));
    t = u32(t); date = u32(date); from = u32(from);
    save(R, E, 'ebp');
    const done = seh(R, A, 0x00a4177b);
    try {
      save(R, u32(A - 0x4cc), 'ebx', 'esi', 'edi');
      w(0x24, t);
      const award = () => m.u32(u32(t + 4)), own = u32(t + 0x480), LIST = at0(0x10), HAVE = at0(0x90);
      if (date === 0 || award() === 0) return;
      const r = regs(R, { ebp: u32(E - 4), ebx: t, esi: 0 }), c = caller(R, S, r), st = v => m.w8(at0(0x4d4), v), n = () => m.i16(at0(0x18));
      c.A(0x00402090, t);
      for (let o = 0x48; o <= 0x70; o += 4) if (o !== 0x50) w(o, NONE);
      m.w8(at0(0x50), 0xff); m.w8(at0(0x74), 0); w(0x78, 0); m.w8(at0(0x7c), 3); m.w8(at0(0x7d), 2);
      w(0x10, VEC); w(0x14, 0); m.w16(at0(0x18), 0);
      w(0x4d4, 0);
      c.A(0x00402b80, at0(0x48), award());
      const asked = () => [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map(i => g(0x48 + 4 * i));
      c.A(0x0040a5f0, from !== 0 ? from : own, LIST, 0xfa, award(), ...asked());
      const end = () => { const p = g(0x14); w(0x10, VEC); if (p !== 0) c.A(FREE_, null, p); };
      if (n() === 0) { c.X(own, 0x18, 1, 1); return end(); }
      if (n() <= 0x32) { c.X(own, 0x18, 1, 1); c.A(0x00405d40, LIST); return; }
      h('b19a');
      c.A(0x004099a0, t, LIST, ...asked());
      w(0x84, 0); m.w16(at0(0x88), 0); w(0x80, 0x00ab62c4); m.w16(at0(0x8c), 0);
      const kind = () => m.u8(u32(award() + 0x4b)), comp = m.u32(u32(award() + 0x38));
      let places = kind() === 1 ? 0xb : 0x10;
      st(1);
      if (comp !== 0 && c.x(comp, 0x1c, 1) !== 0 && kind() !== 1 && m.i8(u32(m.u32(u32(award() + 0x38)) + 0x78)) > 0) {
        const s = r.esi = c.A(0x007b7bc0, m.u32(u32(award() + 0x38)), 0, NONE);
        if (s !== 0) {
          let x = 0;
          if (c.x(s, 0x40) !== 0) x = c.X(s, 0x98);
          else if (c.x(s, 0x44) !== 0) x = c.X(c.X(s, 0x74, 0), 0x98);
          if (x !== 0) { h('b268'); places = i8(c.A(0x007b2180, null, m.i8(u32(x + 0x2a)), 0) + 0xb); }
        }
      }
      m.w8(at0(0xf), places);
      for (let i = 0; i < 0x17; i++) w(0x90 + 4 * i, 0);
      const form = m.i8(u32(award() + 0x59));
      c.A(0x008bffb0, at0(0x100), form >= 1 && form <= 0x15 ? form : 3);
      st(2);
      for (let i = r.esi = 0; i < 0xb; r.esi = ++i) m.w16(at0(0x48 + 2 * i), c.A(0x008bd070, at0(0x100), i));
      [[0x5e, 1], [0x60, 0x204], [0x62, 0x210], [0x64, 0x210], [0x66, 0x240]].forEach(([o, v]) => m.w16(at0(o), v));
      const item = i => c.X(LIST, 0x24, i);
      for (let k = 0; k < places; k++) {
        r.ebx = at0(0x48 + 2 * k);
        for (let i = r.edi = 0; i16(i) < n(); r.edi = ++i) {
          if (m.u32(u32(item(i) + 4)) === 0 || c.A(0x007220f0, m.u32(u32(item(i) + 4))) === 0) continue;
          const x = r.esi = c.A(0x007220f0, m.u32(u32(item(i) + 4)));
          if (x === 0 || c.X(x, 0x80) === 0) continue;
          c.A(0x0071e9d0, c.under([at0(0x40)], () => c.X(x, 0x80)), at0(0x40));
          c.A(0x0071edd0, c.under([at0(0x30)], () => c.X(x, 0x80)), at0(0x30));
          w(0x28, 0x00ab5410); m.w16(at0(0x2c), m.u16(r.ebx));
          if (c.a(0x0071d670, at0(0x40), at0(0x28)) === 0 && c.a(0x0071d670, at0(0x30), at0(0x28)) === 0) continue;
          let had = false;
          for (let j = 0; j < places && !had; j++) had = g(0x90 + 4 * j) === x;
          if (had) continue;
          w(0x90 + 4 * k, x);
          break;
        }
      }
      if ((m.u32(0x00d4a234) & 1) === 0) {
        m.w32(0x00d4a234, m.u32(0x00d4a234) | 1);
        st(3);
        m.w32(0x00d4a230, c.A(PART, null, m.u8(0x00d0d326)));
        st(2);
      }
      const who = j => { const x = g(0x90 + 4 * j); return x === 0 ? 0 : vb(m, x, 4); };
      let count = 0;
      for (let k = r.edi = 0; k < places && k < 0x17 && count < 0x17; r.edi = ++k) {
        for (let i = r.esi = 0; i16(i) < n(); r.esi = ++i) {
          const e = item(i);
          if (e === 0 || m.u32(u32(e + 4)) !== who(k)) continue;
          const d = u32(t + 0x30 * count + 0x30);
          r.esi = u32(d - 0x30);
          c.A(0x00401a80, d, e);
          c.A(0x0065bb00, m.u32(0x00d4a230), m.u32(u32(d + 4)), m.u32(u32(d + 8)), award(), m.u16(u32(date + 6)), 0);
          r.ebx = lo(r.ebx, ++count);
          break;
        }
      }
      for (let i = r.esi = n() - 1; i > -1; r.esi = u32(--i)) {
        r.edi = i;
        const e = item(i);
        let in_ = false;
        if (e !== 0) for (let j = 0; j < 0x17 && !in_; j++) in_ = m.u32(u32(e + 4)) === who(j);
        if (in_) continue;
        for (let j = i; j < n() - 1; j++) m.w32(u32(g(0x14) + 4 * j), m.u32(u32(g(0x14) + 4 * j + 4)));
        m.w16(at0(0x18), n() - 1);
      }
      if ((kind() === 3 || kind() === 5) && n() > 0) {
        h('b5e7');
        w(0x34, 0); m.w16(at0(0x38), 0); w(0x30, 0x00ab68b0); m.w16(at0(0x3c), 0);
        st(4);
        for (let i = 0; i16(i) < n(); i++) {
          w(0x20, i);
          const p = r.esi = m.u32(u32(item(i) + 4));
          if (p === 0) continue;
          const club = r.esi = c.X(p, 0x90) !== 0 ? c.A(0x0074d2e0, c.X(p, 0x90)) : 0;
          w(0x28, club);
          c.A(0x0040aeb0, HAVE);
          st(5);
          const team = club !== 0 && m.i8(u32(club + 0x60)) > 0 ? c.X(u32(club + 0x58), 0x24, 0) : 0;
          w(0x1c, team);
          w(0x40, 0x00ab6294); w(0x44, at0(0x1c));
          let told_ = false;
          const last = m.i16(at0(0x38)) - 1;
          if (g(0x34) !== 0) for (let j = r.esi = 0; j <= last && !told_; r.esi = ++j) { r.ebx = u32(g(0x34) + 4 * j); told_ = c.x(at0(0x40), 0, r.ebx) !== 0; }
          if (!told_) {
            h('b6ce');
            if (m.u16(at0(0x38)) === m.u16(at0(0x3c))) {
              const room = i16(m.u16(at0(0x3c)) + 1), p0 = g(0x34);
              m.w16(at0(0x3c), room);
              w(0x34, c.A(RESIZE, null, p0, 4 * room));
            }
            m.w32(u32(g(0x34) + 4 * m.i16(at0(0x38))), team);
            m.w16(at0(0x38), m.u16(at0(0x38)) + 1);
            c.A(0x005483d0, HAVE, LIST, award(), team, 1);
            m.w8(at0(0xd0), 0);
            c.A(0x0064fe90, c.A(PART, null, m.u8(0x00d0d30e)), HAVE, club, 0);
          }
          w(0x90, 0x00ab6a8c); w(0x94, 0x00ab6a80);
          st(7);
          c.A(0x0040ad20, at0(0xb0));
          st(4);
          w(0x9c, DATE_VT); w(0x94, 0x00ab5e84); w(0x90, 0x00ab534c);
        }
        st(2);
        if (g(0x34) !== 0) c.A(FREE_, null, g(0x34));
      }
      const club = c.A(PART, null, m.u8(0x00d0d325));
      w(0x28, club);
      r.edi = t;
      for (let k = 0; k < 0x17; k++) {
        r.esi = u32(t + 0x34 + 0x30 * k);
        if (m.u32(r.esi) !== 0) c.A(0x005d13f0, club, m.u32(r.esi), award());
      }
      c.X(own, 0x18, 1, 1);
      st(1);
      c.A(0x004014b0, at0(0x100));
      end();
    } finally { done(); }
  });

  // 00420dc0 (thiscall on a figure; a step; ret 4): moved, 0 to 10000
  def(0x00420dc0, 1, 'none', (R, t, by) => {                                 // untested
    const v = i16(R.m.u16(t) + (by & 0xffff));
    R.m.w16(t, v > 0x2710 ? 0x2710 : v < 0 ? 0 : v);
  });

  // ---- a league won, a club up or down: what it does for its people ---------

  const COACH = 0x0074f5b0, TOP = 0x0074d2e0, NEWS = 0x00657b40;
  // the parts the three share: c, m, the club; its coach's (or manager's)
  // base; what one who came within the year gets of a figure
  function clubs(c, m, club) {
    const man = x => c.A(COACH, x === undefined ? club : x, 1), base = x => vb(m, man(x), 4), top = x => c.A(TOP, x === undefined ? club : x);
    const days = () => i32(c.X(base(), 0x1cc, 1));
    const less = v => (m.u8(u32(club + 0x24)) !== 1 && days() < 0x16d ? div(Math.imul(days(), v), 0x16d) : v);
    const staff = () => c.A(0x00722010, base());
    // told to a person: a piece of news of theirs kept
    const keep = (t, who, M) => c.A(NEWS, t, c.under([M], who), M);
    // a new contract offered (vf +0x1d8), once a player has none in hand
    const offer = (b, T) => {
      const one = [0x00ab62b8, 0x00ab62bc].map(a => m.u32(a)), rest = [0, one[0], one[1], 0, 0, 0, 0];
      const C1 = c.under(rest, () => top(T));
      c.X(b, 0x1d8, C1, ...rest);
    };
    const free = (b, T, any) => {
      const p = c.A(PART, null, m.u8(0x00d0d310)), who = c.under([0], () => c.A(SAME, b));
      const z = c.A(0x0067b570, p, c.under([who, 0], () => top(T)), who, 0);
      return z !== 0 && (any || m.u32(u32(z + 0x1c)) === m.u32(u32(z + 0x14)));
    };
    // (its days past; the date at D; state n while it is there)
    const since = (con, D, n, st) => {
      const y = c.A(0x004c4610, con, D);
      st(n);
      const x = i32(c.A(0x00975770, DATE, y));
      return x;
    };
    // is he another than the coach of x
    const other = (e, x) => man(x) === 0 || (() => { const q = c.A(SAME, base(x)); return c.A(SAME, vb(m, e, 4)) !== q; })();
    return { man, base, top, less, staff, keep, offer, free, since, other };
  }
  const step8 = (c, e, slot, by) => { const v = c.X(e, 0x174); c.X(e, slot, ((v & ~0xff) | ((v + by) & 0xff)) >>> 0); };

  // 00654000 (thiscall on a piece of news; a club, a league; ret 8): champion
  def(0x00654000, 2, 'none', (R, t, club, lg) => {                           // untested
    const m = R.m;
    t = u32(t);
    m.w16(u32(t + 0xa), m.u16(YEAR)); m.w16(u32(t + 8), m.u16(u32(DATE + 4))); m.w8(u32(t + 0xc), m.u8(u32(DATE + 8)));
    m.w8(u32(t + 0x10), 5); m.w32(u32(t + 0x14), club); m.w32(u32(t + 0x20), lg);
  });
  // what the standing of a club's people (three figures) and the club's gain
  function told3(c, m, club, H, lg, s) { c.A(0x0074f750, club, ...s.map(u32)); }
  // the board's opinion raised by v
  function board(c, m, H, club, value) {
    const p = c.A(PART, null, m.u8(0x00d0d314)), C1 = H.top();
    if (p === 0 || C1 === 0) return;
    const b = c.A(0x00612b10, p, C1);
    if (b === 0) return;
    const v = u32(value());
    c.A(0x004222b0, b, v, 0);
    c.A(0x00422320, b, v, 0);
  }

  // 00658700 (thiscall on the people's news; a club, its league, the one it
  // goes up to, a per cent; ret 0x10)
  def(0x00658700, 4, 'none', (R, t, club, lg, to, x) => {                    // untested
    const m = R.m, E = R.sp, A = u32((E - 4) & ~7), S = u32(A - 0x70), at0 = o => u32(S + o), w = (o, v) => m.w32(at0(o), v), K = 0x00bfc690;
    t = u32(t); club = u32(club); lg = u32(lg); to = u32(to);
    save(R, E, 'ebp');
    const done = seh(R, A, 0x00a69e81);
    try {
      save(R, u32(A - 0x64), 'ebx', 'esi', 'edi');
      const r = regs(R, { ebp: u32(E - 4), edi: club, esi: lg, ebx: to }), c = caller(R, S, r), H = clubs(c, m, club), M = at0(0x2c), st = v => m.w8(at0(0x6c), v);
      w(0x1c, t); w(0x14, 0);
      if (club === 0 || lg === 0 || to === 0) no(0x00659005);
      const W = q => m.i16(u32(q + 0x60)), ft = (ra, v) => c.ftol(ra, v * f64(m, K));
      c.A(0x00654280, M);
      m.w16(at0(0x36), m.u16(YEAR)); w(0x6c, 0); m.w16(at0(0x34), m.u16(u32(DATE + 4))); m.w8(at0(0x38), m.u8(u32(DATE + 8)));
      m.w8(at0(0x3c), 8); w(0x40, club); w(0x4c, lg);
      if (m.u32(u32(club + 0x20)) === 0) {
        const v = Math.min(Math.abs(i16(W(to) - W(lg))), 4) * 0xfa, y = Math.max(i16(c.ftol(0x006587d3, m.i16(u32(club + 0x48)) * f64(m, 0x00adb5d8))), 0xfa);
        const by = Math.min(v, y);
        c.A(0x007545e0, c.under([by], () => H.top()), by);
      }
      const fans = o => u32(H.top() + o);
      if (H.top() !== 0 && m.i32(fans(0xb0)) < 0x249f0) {
        const v = m.i32(fans(0xb0));
        if (v < ((m.i32(fans(0xa8)) + 0x1f4) | 0)) { h('8835'); const a = fans(0xb0); m.w32(a, m.i32(a) + W(lg) * 0x19); }
      }
      if (H.man() !== 0) {
        if (c.X(H.man(), 0x1c) !== 0) {
          h('887d');
          let k = 0x190, k2 = 0x190;
          if (m.u32(u32(lg + 0x4c)) !== 0) { k2 = 0xc8; k = c.a(0x00723610, H.base(), club, 1, 1) !== 0 ? 0xc8 : 0x190; }
          w(0x18, k2);
          const s1 = H.less(ft(0x006588e4, W(to) * 0x190));
          c.A(0x006165e0, H.staff(), s1);
          const s2 = H.less(ft(0x00658991, W(to) * k));
          c.A(0x00616620, H.staff(), s2);
          const s3 = H.less(ft(0x00658a38, W(to) * k2));
          c.A(0x00616660, H.staff(), s3);
          told3(c, m, club, H, lg, [s1, s2, s3]);
          board(c, m, H, club, () => W(lg) * ((W(lg) + 1) * 0x1f4 > m.i16(u32(club + 0x48)) ? 0x7d : 0x32));
        }
        H.keep(t, () => c.A(SAME, H.base()), M);
        const j = c.A(0x00654f30, H.staff());
        if (j !== 0) { const v = div(W(lg) * i8(x) * 0x9c4, 100); for (const o of [0xcc, 0xd0, 0xe0]) m.w32(u32(j + o), m.i32(u32(j + o)) + v); }
      }
      if (H.top() !== 0 && m.u32(fans(0xb4)) !== 0) H.keep(t, () => c.A(SAME, vb(m, m.u32(fans(0xb4)), 4)), M);
      const each = (T, f) => {
        for (let i = 0; i < m.i16(u32(T + 0x64)); w(0x10, ++i)) {
          w(0x10, i);
          const e = r.esi = c.X(u32(T + 0x5c), 0x24, i);
          if (e === 0 || c.x(vb(m, e, 4), 0x144) !== 0 || !H.other(e, T)) continue;
          step8(c, e, 0x190, 0xf);
          const con = c.X(vb(m, e, 4), 0xe4, T);
          if (con === 0) continue;
          const old = H.since(con, at0(0x24), 1, st) < 0x12c;
          st(0);
          w(0x24, DATE_VT);
          if (old) continue;
          c.A(0x0052c560, con, 0x4b);
          f(e, con);
        }
      };
      if (H.top() === 0) { h('8ef2'); each(club, () => {}); return; }
      for (let k = 0; k < m.i8(u32(H.top() + 0x60)); m.w8(at0(0x18), ++k)) {
        m.w8(at0(0x18), k);
        const T = r.ebx = c.X(u32(H.top() + 0x58), 0x24, m.u32(at0(0x18)));
        if (T === 0) continue;
        each(T, (e, con) => {
          let is = false;
          if (H.top(T) !== 0 && c.a(0x0074ecf0, T, 1) === 0) { is = H.since(con, at0(0x1c), 2, st) > 0x12c; w(0x1c, DATE_VT); }
          w(0x6c, 0);
          if (!is) return;
          const kind = () => c.x(con, 0x20), b = vb(m, e, 4);
          if (kind() === 1 || ([3, 2, 5].some(q => kind() === q) && H.free(b, T))) { h('8ddd'); H.offer(b, T); }
        });
      }
    } finally { done(); }
  });

  // 00657bb0 (thiscall on the people's news; a club, the league it has won;
  // ret 8)
  def(0x00657bb0, 2, 'none', (R, t, club, lg) => {                           // untested
    const m = R.m, E = R.sp, A = u32((E - 4) & ~7), S = u32(A - 0x78), at0 = o => u32(S + o), w = (o, v) => m.w32(at0(o), v), K = 0x00bfc690;
    t = u32(t); club = u32(club); lg = u32(lg);
    save(R, E, 'ebp');
    const done = seh(R, A, 0x00a69e41);
    try {
      save(R, u32(A - 0x6c), 'ebx', 'esi', 'edi');
      const r = regs(R, { ebp: u32(E - 4), edi: club, esi: lg }), c = caller(R, S, r), H = clubs(c, m, club), M = at0(0x34), st = v => m.w8(at0(0x74), v);
      w(0x1c, t); w(0x18, 0);
      const own = () => m.u32(u32(club + 0x30)), W = () => m.i16(u32(lg + 0x60));
      if (club === 0 || lg === 0 || c.x(lg, 0x1c, 1) === 0 || c.x(lg, 0x5c) !== 0 || own() !== lg || c.x(own(), 0x1c, 1) === 0 || c.X(own(), 0x114) === 0) return;
      const row = () => c.A(0x007c3e50, c.under([club, 0], () => c.X(own(), 0x114)), club, 0);
      if (row() === 0) return;
      const e0 = r.ebx = row();
      w(0x24, e0);
      if (e0 === 0) return;
      if (H.top() !== 0 && m.u32(u32(club + 0x20)) === 0 && i16(c.A(0x00754570, H.top())) < i16(W() * 0x1f4)) {
        h('7cb7');
        const v = u32(div(i16(c.A(0x00754570, H.top())), 2) + W() * 0xfa);
        c.A(0x007545a0, c.under([v], () => H.top()), v);
      }
      const team = () => c.A(0x0074f9c0, club), fans = o => u32(H.top() + o);
      if (own() !== 0 && team() !== 0) {
        if (H.top() !== 0 && m.i32(fans(0xb0)) < 0x249f0) {
          const v = m.i32(fans(0xb0));
          if (v < ((m.i32(fans(0xa8)) + 0x4e2) | 0)) { h('7d49'); const n = m.i32(fans(0xb0)); m.w32(fans(0xb0), n + W() * 0x32); }
        }
        if (m.i32(u32(team() + 0x34)) < 0x1d4c0) { h('7d89'); const a = u32(team() + 0x34); m.w32(a, m.i32(a) + (W() + 0xf) * 0x32); }
      }
      w(0x24, m.i8(u32(e0 + 0xa)));
      const most = c.ftol(0x00657dbf, m.i8(u32(e0 + 0xa)) * f64(m, 0x00bfc698));
      w(0x28, most);
      c.A(0x00654280, M);
      w(0x74, 0);
      c.A(0x00654000, M, club, lg);
      if (H.man() !== 0) {
        if (c.X(H.man(), 0x1c) !== 0 && c.A(SAME, H.base()) !== 0) {
          h('7e28');
          let k = 5, k2 = 5;
          if (m.u32(u32(lg + 0x4c)) !== 0) { k2 = 2; k = c.a(0x00723610, H.base(), club, 1, 1) !== 0 ? 2 : 5; }
          w(0x20, k2); w(0x10, k);
          // each figure (by its slot) toward 500 for each of the league's
          // points of weight: n tenths of the way, at least a fifth of that
          const gain = (slot, n, ra, put) => {
            const x = div(i16(c.X(H.staff(), slot)) * (0xa - n) + W() * n * 0x1f4, 0xa);
            let s = c.ftol(ra, W() * n * 0x64 * f64(m, K));
            if (s <= x - i16(c.X(H.staff(), slot))) s = x - i16(c.X(H.staff(), slot));
            s = H.less(s);
            c.A(put, H.staff(), u32(s));
            return s;
          };
          const s1 = gain(0xc, 5, 0x00657ed2, 0x006165e0), s2 = gain(0x10, k, 0x00658028, 0x00616620), s3 = gain(8, k2, 0x0065817e, 0x00616660);
          w(0x14, s1); w(0x10, s2);
          told3(c, m, club, H, lg, [s1, s2, s3]);
          board(c, m, H, club, () => W() * ((W() + 2) * 0x1f4 > m.i16(u32(club + 0x48)) ? 0xfa : c.x(lg, 0x40) !== 0 ? 0x96 : 0x4b));
        }
        H.keep(t, () => c.A(SAME, H.base()), M);
        const j = c.A(0x00654f30, H.staff());
        if (j !== 0) {
          m.w16(u32(j + 0x9a), m.u16(u32(j + 0x9a)) + 1);
          for (const o of [0xcc, 0xd0, 0xe0]) m.w32(u32(j + o), m.i32(u32(j + o)) + W() * 0x1388);
        }
      }
      if (H.top() === 0) return;
      if (m.u32(fans(0xb4)) !== 0) {
        const his = () => c.A(SAME, vb(m, m.u32(fans(0xb4)), 4));
        if (his() !== 0) H.keep(t, his, M);
      }
      let last = 0;                                                         // (kept from one player to the next)
      m.w8(at0(0x10), 0);
      for (let q = 0; q < m.i8(u32(H.top() + 0x60)); m.w8(at0(0x10), ++q)) {
        const T = c.A(0x004027d0, H.top(), m.u32(at0(0x10)));
        w(0x24, T);
        if (T === 0) continue;
        for (let i = 0; i < m.i16(u32(T + 0x64)); w(0x20, ++i)) {
          w(0x20, i);
          const e = r.esi = c.X(u32(T + 0x5c), 0x24, i);
          if (e === 0 || c.x(vb(m, e, 4), 0x144) !== 0 || !H.other(e, club)) continue;
          const g = r.ebx = c.X(lg, 0x110, T), b = vb(m, e, 4), his = () => c.A(0x007c50a0, g, c.under([0], () => c.A(SAME, b)), 0);
          if (g !== 0 && his() !== 0) { last = his(); w(0x14, last); }
          if (last === 0) continue;
          if (m.i8(u32(last + 8)) <= i16(most)) {
            step8(c, e, 0x190, 0xa);
            const con = c.X(b, 0xe4, club);
            if (con !== 0) c.A(0x0052c560, con, 0x32);
            continue;
          }
          h('850b');
          H.keep(t, () => c.A(SAME, b), M);
          step8(c, e, 0x190, 0x14);
          const con = r.ebx = c.X(b, 0xe4, club);
          if (con === 0) continue;
          c.A(0x0052c560, con, 0x64);
          let is = false;
          if (H.top() !== 0 && c.a(0x0074ecf0, club, 1) === 0) { is = H.since(con, at0(0x2c), 1, st) > 0x12c; w(0x2c, DATE_VT); }
          w(0x74, 0);
          if (!is) continue;
          const kind = () => c.x(con, 0x20);
          if (kind() === 1 || ([3, 2, 5].some(v => kind() === v) && H.free(b, club, true))) { h('85db'); H.offer(b, club); }
        }
      }
    } finally { done(); }
  });

  // 006593b0 (thiscall on the people's news; a club, the league it goes down
  // from; ret 8)
  def(0x006593b0, 2, 'none', (R, t, club, lg) => {                           // untested
    const m = R.m, E = R.sp, A = u32((E - 4) & ~7), S = u32(A - 0x68), at0 = o => u32(S + o), w = (o, v) => m.w32(at0(o), v);
    t = u32(t); club = u32(club); lg = u32(lg);
    save(R, E, 'ebp');
    const done = seh(R, A, 0x00a69ed0);
    try {
      save(R, u32(A - 0x5c), 'ebx', 'esi', 'edi');
      const r = regs(R, { ebp: u32(E - 4), esi: club, edi: lg }), c = caller(R, S, r), H = clubs(c, m, club), M = at0(0x24), st = v => m.w8(at0(0x64), v);
      w(0x10, t);
      if (club === 0 || lg === 0) no(0x00659bdb);
      const W = () => m.i16(u32(lg + 0x60));
      c.A(0x00654280, M);
      m.w16(at0(0x2c), m.u16(u32(DATE + 4))); w(0x64, 0); m.w16(at0(0x2e), m.u16(YEAR)); m.w8(at0(0x30), m.u8(u32(DATE + 8)));
      m.w8(at0(0x34), 9); w(0x38, club); w(0x44, lg);
      if (H.top() !== 0 && m.u32(u32(club + 0x20)) === 0) {
        const own = m.u32(u32(club + 0x30)), mark = own !== 0 ? Math.min(i16(m.i16(u32(own + 0x60)) * 0x1f4), 0x2134) : 0;
        let v = i16(m.u16(u32(lg + 0x60)) * 0x41);
        if (v < 0xfa) v = 0xfa;
        if (m.i16(u32(club + 0x48)) < mark) v = c.ftol(0x00659497, v * f64(m, 0x00ab5ec8));
        const rep = () => i16(c.A(0x00754570, H.top())), set = x => c.A(0x007545a0, c.under([x], () => H.top()), x);
        c.A(0x007545e0, c.under([u32(-v)], () => H.top()), u32(-v));
        if (rep() < 0x2ee) set(0x2ee);
        else if (rep() > W() * 0x1f4) set(m.u16(u32(lg + 0x60)) * 0x1f4);
      }
      if (H.man() !== 0) {
        if (c.X(H.man(), 0x1c) !== 0) {
          h('9529');
          const k = c.a(0x00723610, H.base(), club, 1, 1) !== 0 ? -8 : -16;
          w(0x14, k);
          const s = [[-W() * 16, 0x006165e0], [W() * k, 0x00616620], [-W() * 8, 0x00616660]].map(([v, f]) => { const x = H.less(v); c.A(f, H.staff(), u32(x)); return x; });
          told3(c, m, club, H, lg, s);
        }
        H.keep(t, () => c.A(SAME, H.base()), M);
      }
      if (H.top() !== 0 && m.u32(u32(H.top() + 0xb4)) !== 0) {
        const p = m.u32(u32(H.top() + 0xb4));
        c.A(NEWS, t, p === 0 ? 0 : vb(m, p, 4), M);
      }
      if (H.top() === 0) return;
      m.w8(at0(0x10), 0);
      for (let q = 0; q < m.i8(u32(H.top() + 0x60)); m.w8(at0(0x10), ++q)) {
        const T = r.edi = c.X(u32(H.top() + 0x58), 0x24, m.u32(at0(0x10)));
        w(0xc, T);
        if (T === 0) continue;
        for (let i = 0; i < m.i16(u32(T + 0x64)); w(0x14, ++i)) {
          w(0x14, i);
          const e = r.esi = c.X(u32(T + 0x5c), 0x24, i);
          if (e === 0 || c.x(vb(m, e, 4), 0x144) !== 0 || !H.other(e, T)) continue;
          const b = vb(m, e, 4), con = r.ebx = c.X(b, 0xe4, T), of = o => i8(c.x(b, o));
          if (con === 0) continue;
          step8(c, e, 0x190, of(0x174) >= 0xa && of(0x170) >= 0xa ? -5 : -0xf);
          const kind = () => i8(c.x(con, 0x20));
          if (kind() === 1 || kind() === 2 || m.i8(u32(con + 0x24)) > 0x32) {
            h('98e0');
            if (of(0x16c) === 1 && of(0x164) > 0xe) m.w8(u32(con + 0x30), 0x9c);
            else if (of(0x16c) < 6) c.A(0x0052c560, con, u32(-0x32));
            if (of(0x164) > 0xe && of(0x174) < 0xa) c.A(0x0052c560, con, u32(-0x19));
          }
          const n = kind(), first = n === 1 || n === 2;
          if (n < 1 || n > 5) continue;
          const by = f64(m, first ? 0x00afbe08 : 0x00bee8d0);
          [[0x10, 0x184], [0x14, 0x18c], [0xc, 0x188]].forEach(([from, to]) => {
            const v = i16(c.X(e, from));
            w(0x18, v);
            c.X(e, to, u32(c.ftol(0x006599a8, v * by)));
          });
          if (!first) continue;
          h('9a60');
          const old = H.since(con, at0(0x1c), 1, st) > 0x12c;
          st(0);
          w(0x1c, DATE_VT);
          if (old && H.free(b, T)) { h('9ae3'); H.offer(b, T); }
        }
      }
    } finally { done(); }
  });

  // ---- the goal of the month ------------------------------------------------

  // 00401980 (thiscall on that message): its destructor
  def(0x00401980, 0, 'none', (R, t) => {                                     // untested
    const w = (o, v) => R.m.w32(u32(u32(t) + o), v);
    for (const o of [0x108, 0xe0, 0xb4, 0x8c, 0x60, 0x38, 0xc]) w(o, DATE_VT);
    for (const o of [0x100, 0xd0, 0xac, 0x7c, 0x58, 0x28, 0]) w(o, 0x00ab534c);
    w(4, 0x00ab5e84);
  });
  // 00402720 (thiscall on a goal kept): empty
  def(0x00402720, 0, 'u32', (R, t) => {                                      // untested
    const m = R.m;
    t = u32(t);
    for (const o of [0, 8, 0xc, 0x10, 0x14, 0x18]) m.w32(u32(t + o), 0);
    m.w8(u32(t + 4), 0); m.w32(u32(t + 0x1c), DATE_VT); m.w16(u32(t + 0x20), 0); m.w16(u32(t + 0x22), 0x76c);
    return t;
  });
  // 0074aec0 (thiscall on a goal told): its first figures copied
  def(0x0074aec0, 0, 'none', (R, t) => {                                     // untested
    const m = R.m, d = (to, from) => m.w32(u32(u32(t) + to), m.u32(u32(u32(t) + from)));
    d(0x40, 0x18); d(0x38, 0xc); d(0x48, 0x24); d(0x44, 0x1c);
  });
  // 0074b3e0 (thiscall on it): the places its scorer plays in
  def(0x0074b3e0, 0, 'none', (R, t) => {                                     // untested
    const m = R.m, E = R.sp, T = u32(E - 8);
    t = u32(t);
    save(R, u32(E - 8), 'esi');
    const c = caller(R, u32(E - 0xc), regs(R, { esi: t })), who = () => m.u32(u32(t + 8)), his = () => c.A(0x007220f0, who());
    if (who() === 0 || his() === 0 || c.X(his(), 0x80) === 0) return;
    const s = his();
    m.w16(u32(t + 0x50), m.u16(u32(c.A(0x0071e9d0, c.under([T], () => c.X(s, 0x80)), T) + 4)));
  });
  // 00547c20 (thiscall on the message; a list of goals, an award; ret 8): the
  // first three put in: scorer, clubs, day, how it was made
  def(0x00547c20, 2, 'none', (R, t, list, a) => {                            // untested
    const m = R.m, E = R.sp, D = u32(E - 8);
    t = u32(t); list = u32(list);
    save(R, u32(E - 8), 'esi');
    if (u32(a) === 0) return;
    save(R, u32(E - 0xc), 'edi');
    if (m.i16(u32(list + 8)) <= 0) return;
    m.w32(u32(t + 0x20), a);
    if (m.i16(u32(list + 8)) < 3) return;
    save(R, u32(E - 0x10), 'ebx', 'ebp');
    const r = regs(R, { esi: t, edi: list }), c = caller(R, u32(E - 0x18), r);
    const g = [0, 1, 2].map(i => c.X(list, 0x24, i));
    [r.ebp, r.ebx, r.edi] = g;
    g.forEach((e, i) => {
      if (e === 0) return;
      const T = u32(t + 0x24 + 0x54 * i), w = (o, v) => m.w32(u32(T + o), v), wb = (o, v) => m.w8(u32(T + o), v), d = o => m.u32(u32(e + o));
      const bits = d(0x18), first = l => { for (const [b, v] of l) if ((bits & b) !== 0) return v; return 0; };
      w(8, d(8)); w(0xc, d(0xc)); w(0x10, d(0x10));
      c.A(0x00547b90, e, D);
      m.w16(u32(T + 0x1a), m.u16(u32(D + 6))); m.w16(u32(T + 0x18), m.u16(u32(D + 4)));
      w(0x24, bits); w(0x28, d(0x14)); w(0x1c, d(0));
      wb(0x20, m.u8(u32(e + 4)));
      wb(0x2c, (bits >>> 21) & 1);
      c.A(0x0074aec0, T);
      wb(0x2d, (bits >>> 22) & 1);
      const how = first([[0x800000, 3], [0x2000000, 2], [0x4000000, 4]]), by = first([[0x8000000, 1], [0x10000000, 2], [0x20000000, 3], [0x40000000, 4]]);
      if (how !== 0) wb(0x2e, how);
      if (by !== 0) wb(0x2f, by);
      c.A(0x0074b3e0, T);
    });
  });
  // 00403af0 (thiscall on such an award, vf +0x14; a date, a word; ret 8):
  // with three goals or more: told, kept among the past ones; the list emptied
  def(0x00403af0, 2, 'none', (R, t) => {                                     // untested
    const m = R.m, E = R.sp, S = u32(E - 0x140), M = u32(S + 0x14), st = v => m.w8(u32(E - 4), v);
    t = u32(t);
    const done = seh(R, E, 0x00a408f4);
    try {
      save(R, u32(E - 0x138), 'ebx', 'esi');
      const r = regs(R, { ebx: t }), c = caller(R, S, r), few = () => m.i16(u32(t + 0x28)) < 3, list = u32(t + 0x20), award = () => m.u32(u32(t + 4));
      c.A(0x0074b770, M);
      m.w32(M, 0x00ab61b4); m.w32(u32(M + 4), 0x00ab61a8);
      for (const o of [0x24, 0x78, 0xcc]) c.A(0x00402940, u32(M + o));
      r.esi = 0;
      m.w32(u32(M + 0x20), 0);
      m.w32(u32(E - 4), 0);
      if (few()) { c.A(0x00401980, M); return; }
      save(R, S, 'edi');
      c.esp = u32(S - 4);
      r.edi = list;
      c.A(0x00547c20, M, list, award());
      c.A(0x006501d0, c.A(PART, null, m.u8(0x00d0d30e)), M, m.u32(u32(award() + 0x38)), NONE);
      if (!few()) {
        h('3baf');
        save(R, u32(S - 4), 'ebp');
        c.esp = u32(S - 8);
        const p = c.A(NEW, null, 0x14);
        m.w32(u32(S + 0x10), p);
        st(1);
        const o = r.ebp = p !== 0 ? c.A(0x0041b020, p) : 0;
        st(0);
        for (let i = 0; i < 3; i++) {
          const q = c.A(NEW, null, 0x24), x = r.esi = q !== 0 ? c.A(0x00402720, q) : 0, e = c.X(list, 0x24, i);
          for (const k of [0x22, 0x20]) m.w16(u32(x + k), m.u16(u32(e + k)));
          m.w8(u32(x + 4), m.u8(u32(e + 4)));
          for (const k of [0x18, 0x14, 0, 0x10, 8, 0xc]) m.w32(u32(x + k), m.u32(u32(e + k)));
          m.w32(u32(o + 4 + 4 * i), x);
        }
        const D = u32(S + 8);
        m.w32(D, DATE_VT); m.w16(u32(D + 4), m.u16(u32(DATE + 4))); m.w16(u32(D + 6), m.u16(YEAR));
        st(2);
        const y = c.A(0x009762d0, D, 1);
        m.w16(u32(D + 6), m.u16(u32(y + 6))); m.w16(u32(D + 4), m.u16(u32(y + 4)));
        m.w8(u32(o + 0x10), c.A(0x00976160, D));
        m.w16(u32(o + 0x12), m.u16(u32(D + 6)));
        c.X(u32(t + 0x30), 4, o);
        st(0);
        c.esp = u32(S - 4);
      }
      c.X(list, 0x18, 1, 1);
      c.A(0x00401980, M);
    } finally { done(); }
  });

  // ---- odds told of a league's clubs --------------------------------------

  // 007bcfc0 (thiscall, its object not used; a club, its place, how many; ret
  // 0xc): the bit of the sixth it is in
  def(0x007bcfc0, 3, 'u16', (R, t, p, i, n) => {                             // untested
    if (u32(p) === 0) return 0;
    const k = i8(div(i8(n), 6)), at = i8(i);
    return at < k ? 1 : at < i8(k << 1) ? 2 : at < i8(k * 3) ? 4 : at < i8(k << 2) ? 8 : at < i8(k * 5) ? 0x10 : 0x20;
  });
  // 00551d60 (thiscall on the news; the competition, the list, the club, its
  // place, its odds; ret 0x14): as 00551c60, by 007bcfc0
  def(0x00551d60, 5, 'none', (R, t, comp, list, p, i, odds) => {             // untested
    const m = R.m, E = R.sp, S = u32(E - 0x1c), K = u32(S + 0x10);
    t = u32(t); comp = u32(comp); list = u32(list); p = u32(p);
    save(R, u32(E - 0xc), 'ebx', 'ebp', 'esi', 'edi');
    const own = u32(t + 0x24), r = regs(R, { esi: t, edi: own });
    const c = caller(R, S, r);
    c.X(own, 0x18, 1, 1);
    r.ebp = list; r.ebx = lo(r.ebx || 0, 0);
    m.w8(K, 0);
    for (let k = 0; k < m.i8(u32(list + 8)); m.w8(K, ++k), r.ebx = lo(r.ebx, k)) {
      const e = c.X(list, 0x1c, m.u32(K));
      c.X(own, 4, m.u32(e), m.u32(u32(e + 4)));
    }
    r.edi = comp; r.ebp = 0;
    if (comp !== 0) m.w32(u32(t + 0x20), comp);
    r.ebx = p;
    m.w32(u32(t + 0x34), odds);
    m.w8(u32(t + 0x38), i);
    if (comp !== 0 && c.X(comp, 0x114) !== 0 && p !== 0) {
      const n = m.u8(u32(t + 0x2c));
      if (i8(n) > 0) {
        h('1df4');
        m.w8(u32(E + 0x10), n);
        const a = [p, m.u8(u32(t + 0x38)), m.u32(u32(E + 0x10))];
        m.w16(u32(t + 0x30), c.A(0x007bcfc0, c.under(a, () => c.X(comp, 0x114)), ...a));
      }
    }
    const g = c.A(PART, null, m.u8(0x00d0d315));
    m.w32(u32(S + 0x18), 0); m.w32(u32(S + 0x14), 0);
    m.w8(u32(t + 0x39), c.A(0x006285f0, g, 0x100, p, u32(S + 0x18), u32(S + 0x14), u32(t + 0x3c)));
  });
  // 007c27e0 (thiscall on a league's odds; al): each club's worth its repute
  // now (+4), the clubs still in listed by it, and each club played by a
  // person told
  def(0x007c27e0, 0, 'u8', (R, t) => {                                       // untested
    const m = R.m, E = R.sp, S = u32(E - 0x88), LIST = 0x00bfa8bc, FREE = 0x00a3ff52;
    t = u32(t);
    const done = seh(R, E, 0x00a7a200);
    const w = (k, v) => m.w32(u32(S + k), v), d = k => m.u32(u32(S + k)), wb = (k, v) => m.w8(u32(S + k), v), at_ = k => u32(S + k);
    try {
      save(R, u32(E - 0x78), 'ebx', 'edi');
      w(0x24, t); w(0x14, 0); w(0x30, LIST); w(0x34, 0); wb(0x38, 0);
      m.w32(u32(E - 4), 0);
      w(0x10, 0);
      const N = () => m.i16(u32(t + 0x20));
      if (N() === 0) return 0;
      save(R, u32(E - 0x80), 'ebp', 'esi');
      const r = regs(R, { ebx: 0, edi: t, ebp: 0 }), c = caller(R, S, r);
      const rec = i => c.X(u32(t + 0x18), 0x24, i);
      const free = () => { w(0x30, LIST); if (d(0x34) !== 0) c.A(FREE, null, d(0x34)); };
      for (let i = 0; i16(i) < N(); r.ebp = ++i) {
        const e = r.esi = rec(i);
        if (m.i8(u32(e + 7)) > 0 || m.u32(e) === 0) continue;
        w(0x18, m.i16(u32(m.u32(e) + 0x48)));
        m.w16(u32(e + 4), d(0x18));
      }
      r.esi = 0;
      if (N() > 0) r.ebp = u32(t + 0x18);
      for (let i = 0; i16(i) < N(); r.esi = ++i) {
        const e = rec(i);
        if (m.i8(u32(e + 7)) > 0) continue;
        w(0x14, d(0x14) + m.i16(u32(e + 4)));
        w(0x10, d(0x10) + 1);
      }
      if ((d(0x10) & 0xffff) === 0) { h('29d1'); free(); return 0; }
      w(0x18, div(i32(d(0x14)), i16(d(0x10))));
      w(0x14, r.esi = 0);
      if (N() > 0) r.ebp = m.u32(0x00ab51d8);
      for (let i = 0; i16(i) < N(); w(0x14, r.esi = ++i)) {
        const e = rec(i), club = m.u32(e);
        w(0x20, club);
        if (club === 0 || m.i8(u32(e + 7)) > 0) continue;
        const n = m.i8(at_(0x38)), old = d(0x34), size = i8(n + 1) << 3;
        w(0x10, m.i16(u32(e + 4)));
        wf32(m, at_(0x2c), i16(d(0x18)) / m.i16(u32(e + 4)) - f32(m, 0x00c24ae0));
        r.esi = u32(size); r.edi = old;
        const a = r.eax = c.under([old, size], () => u32(R.realloc(old, size)));
        if (a === 0) no(0x007c2946);
        r.edi = t;
        w(0x34, a);
        m.w32(u32(a + 8 * n), club);
        m.w32(u32(a + 8 * n + 4), d(0x2c));
        wb(0x38, n + 1);
      }
      if (d(0x34) !== 0 && m.i8(at_(0x38)) >= 2) c.A(0x00a4010e, null, d(0x34), m.i8(at_(0x38)), 8, 0x007bd170);
      const news = c.A(PART, null, m.u8(0x00d0d30e));
      w(0x20, news);
      if (news === 0) { free(); return 0; }
      const MSG = at_(0x3c);
      const kind = () => { w(0x3c, 0x00bfb074); w(0x40, 0x00bfb068); w(0x60, LIST); };
      r.ebp = 0;
      for (let i = 0; i < m.i8(at_(0x38)); r.ebp = ++i) {
        c.X(at_(0x30), 0x24, at_(0x18), i);
        const club = d(0x18);
        if (club === 0) continue;
        r.esi = club;
        w(0x24, d(0x1c));
        if (c.a(0x0074ecf0, club, 1) === 0) continue;
        h('2a46');
        c.A(0x0074b770, MSG);
        kind();
        w(0x64, 0); wb(0x68, 0); w(0x5c, 0); m.w16(at_(0x6c), 0); w(0x70, 0x3f800000); wb(0x74, 0xa); wb(0x75, 0); w(0x78, 0);
        m.w8(u32(E - 4), 1);
        c.A(0x00551d60, MSG, m.u32(u32(t + 4)), at_(0x30), club, i, d(0x24));
        c.A(0x0064fd50, d(0x20), MSG, club, 0);
        m.w8(u32(E - 4), 0);
        kind();
        if (d(0x64) !== 0) { c.A(FREE, null, d(0x64)); w(0x64, 0); }
        wb(0x68, 0);
        w(0x48, DATE_VT); w(0x40, 0x00ab5e84); w(0x3c, 0x00ab534c);
      }
      free();
      return 1;
    } finally { done(); }
  });

  // 00576c30 (thiscall on a piece of news; a man, his club, his country's
  // figures, another club; ret 0x10): its fields filled
  def(0x00576c30, 4, 'none', (R, t, who, club, land, other) => {             // untested
    const m = R.m, E = R.sp, S = u32(E - 0x10), w = (o, v) => m.w32(u32(t + o), v), b = (o, v) => m.w8(u32(t + o), v);
    t = u32(t); who = u32(who); club = u32(club); land = u32(land);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: 0, ebp: land, esi: t, edi: club }), c = caller(R, S, r);
    w(0x20, who); w(0x2c, land); w(0x28, club); w(0x30, other);
    if (club !== 0) {
      const p = c.A(0x0074f5b0, club, 1);
      w(0x24, p === 0 ? 0 : vb(m, p, 4));
    }
    let near = 0;
    if (club !== 0 && land !== 0) {
      const v = m.i16(u32(land + 0xbc)), k = m.i16(u32(club + 0x48));
      r.edi = lo16(club, k);
      b(0x3c, v > 0x1964 ? 1 : 0);
      if (k < 0x1d4c && k + 0x4e2 < v) near = 1;
    } else b(0x3c, 0);
    b(0x3a, near);
    if (who === 0) { b(0x38, 0); w(0x34, 7); return; }
    b(0x38, i32(c.X(who, 0x1cc, 0)) > 0x3e8 ? 1 : 0);
    const low = i8(c.X(who, 0x16c)) < 6;
    if (!low) c.X(who, 0x16c);
    b(0x39, low ? 1 : 0); b(0x3b, low ? 0 : 1);
    r.edi = m.u32(0x00d54f9c);
    w(0x34, u32(c.X(who, 8) + i16(r.edi)));
  });

  // ---- bans -------------------------------------------------------------------

  // 007fccf0 (thiscall on a rule; two places; ret 8): its bytes +0x1a, +0x1b
  def(0x007fccf0, 2, 'none', (R, t, a, b) => {
    R.m.w8(a, R.m.u8(u32(t + 0x1a)));
    R.m.w8(b, R.m.u8(u32(t + 0x1b)));
  });
  // 007f7f00 (thiscall, its object not used; a kind, a date; ret 8): the day a
  // ban of that kind is settled, from today on
  def(0x007f7f00, 2, 'none', (R, t, kind, d) => {
    const m = R.m, E = R.sp;
    d = u32(d);
    const done = seh(R, E, 0x00a7d2c9);
    try {
      m.w32(u32(E - 0x20), 0);
      save(R, u32(E - 0x20), 'esi');
      const r = regs(R, { esi: d }), c = caller(R, u32(E - 0x24), r);
      const put = e => { m.w16(u32(d + 6), m.u16(u32(e + 6))); m.w16(u32(d + 4), m.u16(u32(e + 4))); };
      const add = n => put(c.A(ADD, d, n));
      put(u32(DATE));
      const until = (f, v) => { do add(1); while ((c.A(f, d) & 0xffff) !== v); };
      switch (i8(kind)) {
        case 0: h('7f4e'); add(7); break;                                   // untested
        case 1: h('7f6c'); until(0x00976110, 0xf); break;                   // untested
        case 2: h('7fc1'); until(0x00976090, 5); break;                     // untested
        case 3: h('801b'); until(0x00976110, 0x18); break;                  // untested
        case 4: h('8069'); until(0x00976090, 3); break;                     // untested
        default: h('80b6');                                                 // untested
      }
      // after 23 December or before 3 January of that year: a fortnight later
      const year = m.u16(u32(d + 6)), A = u32(E - 0x14), Z = u32(E - 0x1c);
      save(R, u32(E - 0x24), 'edi');
      r.edi = DATE_VT;
      c.esp = u32(E - 0x28);
      m.w32(A, DATE_VT);
      const e1 = c.A(SETDATE, A, 0x17, 0xb, year, 0);
      m.w32(u32(E - 4), 0);
      m.w32(u32(E - 0x20), 1);
      let late = false;
      const y1 = m.u16(u32(A + 6));
      if (year > y1 || (year === y1 && m.i16(u32(d + 4)) > m.i16(u32(A + 4)))) {
        h('8107');
        m.w32(Z, DATE_VT);
        c.A(SETDATE, Z, 3, 0, lo16(e1, year), 0);
        const y2 = m.u16(u32(Z + 6));
        late = year < y2 || (year === y2 && m.i16(u32(d + 4)) < m.i16(u32(Z + 4)));
        m.w32(Z, DATE_VT);
      }
      m.w32(u32(E - 4), NONE);
      m.w32(A, DATE_VT);
      r.edi = R.regs && R.regs.edi;
      c.esp = u32(E - 0x24);
      if (late) { h('8168'); add(0xe); }                                    // untested
    } finally { done(); }
  });
  // 007faa90 (thiscall on a new note; a person's number, a ban, his club, a
  // day; ret 0x10): a ban to be told on that day
  def(0x007faa90, 4, 'u32', (R, t, id, ban, club, d) => {
    const m = R.m;
    t = u32(t);
    m.w32(u32(t + 0xc), DATE_VT);
    m.w32(t, id); m.w32(u32(t + 8), club); m.w32(u32(t + 4), ban);
    m.w16(u32(t + 0x12), m.u16(u32(d + 6)));
    m.w16(u32(t + 0x10), m.u16(u32(d + 4)));
    return t;
  });
  // 007faad0 (thiscall on a list; a note, the order; ret 8): put in its place
  def(0x007faad0, 2, 'u16', (R, t, n, order) => {
    const E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: u32(n), esi: t }), c = caller(R, u32(E - 0xc), r);
    const k = r.edi = c.A(0x007db300, t, n, order);
    c.X(t, 8, n, k);
    return k & 0xffff;
  });
  // 007f8620 (cdecl; two notes): the later one last
  def(0x007f8620, 2, 'u32', (R, _, a, b) => {
    const m = R.m;
    a = m.u32(u32(a)); b = m.u32(u32(b));
    save(R, R.sp, 'esi');
    const d = m.u16(u32(a + 0x12)) - m.u16(u32(b + 0x12)) || m.i16(u32(a + 0x10)) - m.i16(u32(b + 0x10));
    return d > 0 ? 1 : d < 0 ? NONE : 0;
  });
  // 007f7db0 (thiscall on a ban; matches; ret 4): so many fewer, down to none
  def(0x007f7db0, 1, 'none', (R, t, n) => {
    const m = R.m, v = i8(m.u8(u32(t + 5)) - (n & 0xff));
    m.w8(u32(t + 5), v < 0 ? 0 : v);                                        // untested
  });
  // 007a5d60 (thiscall on a count of kind 2): the bits set in its word +8
  def(0x007a5d60, 0, 'u8', (R, t) => {
    save(R, R.sp, 'esi');
    let v = R.m.u16(u32(t + 8)), n = 0;
    for (; v !== 0; v >>= 1) n += v & 1;
    return n;                                                               // untested
  });
  // 007f81b0 (thiscall, its object not used; a line of a match, a rule's
  // kind; ret 8): the points of his cards under the kinds 5, 4 and 6
  // (two switches: a byte by what he did, a jump by that to an add of so many;
  // the first way of kind 5 looks at the mark)
  const points = (bytes, jumps, k, marked) => {
    const to = imm(jumps + 4 * imm(bytes + k - 1), 4);
    return imm((to !== 0x007f8254 ? to : marked ? 0x007f8259 : 0x007f8298) + 2);
  };
  def(0x007f81b0, 2, 'u16', (R, t, q, kind) => {
    const m = R.m, E = R.sp;
    q = u32(q); kind &= 0xff;
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebp', 'esi', 'edi');
    const a = Math.abs(m.i8(u32(q + 0x1b))), b = Math.abs(m.i8(u32(q + 0x1c))), how = m.u8(u32(q + 0x19)), n = m.u8(u32(q + 0x1a));
    const with_ = [how === 0 && n !== 0 ? 1 : 0, how === 1 && n !== 0 ? 1 : 0];
    const what = [a === 0 && b === 0 && how !== 0 ? 4 : a, b];
    m.w8(u32(E - 4), with_[0]); m.w8(u32(E - 3), with_[1]);
    m.w16(u32(E + 4), what[0]); m.w16(u32(E + 6), what[1]);
    let v = 0;
    for (let i = 0; i < 2; i++) {
      const k = what[i];
      if (k === 0) continue;
      h('8238:' + kind);                                                    // untested
      if (kind === 5) { if (k <= 0xf) v += points(0x007f82b8, 0x007f82ac, k, with_[i] !== 0); }
      else if (kind === 4) v += with_[i] !== 0 ? 0xc : 4;
      else if (kind === 6 && k <= 0xf) v += points(0x007f82d4, 0x007f82c8, k, false);
    }
    return v;
  });
  // 007829a0 (thiscall on a new ban; another; ret 4): a copy without what it
  // was for
  def(0x007829a0, 1, 'u32', (R, t, o) => {
    const m = R.m;
    t = u32(t); o = u32(o);
    m.w32(t, 0x00c1766c);
    m.w32(u32(t + 0x10), DATE_VT);
    for (const k of [4, 5, 6, 0xa, 0x24]) m.w8(u32(t + k), m.u8(u32(o + k)));
    for (const k of [8, 0xc, 0x14, 0x16]) m.w16(u32(t + k), m.u16(u32(o + k)));
    for (const k of [0x18, 0x1c]) m.w32(u32(t + k), m.u32(u32(o + k)));
    m.w32(u32(t + 0x20), 0);
    return t;                                                               // untested
  });
  // 0046d250 (thiscall on a list with byte counts; an item, its place, is the
  // old one given back; ret 0xc): put there, the list made longer if need be
  def(0x0046d250, 3, 'none', (R, t, x, i, old) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi');
    const r = regs(R, { ebx: u32(i), esi: t }), c = caller(R, u32(E - 8), r);
    let k = i8(i);
    if (k < m.i8(u32(t + 8))) { h('d25d'); c.A(0x00822390, t, x, i, old); return; }   // untested
    let cap = m.i8(u32(t + 0xc));
    if (k >= cap) {
      h('d27b');                                                            // untested
      do cap = i8(cap + 0xa); while (k >= cap);
      save(R, u32(E - 8), 'ebp', 'edi');
      m.w8(u32(t + 0xc), cap);
      c.esp = u32(E - 0x10);
      r.edi = u32(cap);
      const p = c.A(0x00401050, 0x00eecc70, m.u32(u32(t + 4)), u32(cap * 4));
      const n = m.i8(u32(t + 8));
      m.w32(u32(t + 4), p);
      for (let j = n; j < cap; j++) m.w32(u32(p + 4 * j), 0);
    }
    m.w32(u32(m.u32(u32(t + 4)) + 4 * k), x);
    m.w8(u32(t + 8), k + 1);
  });
  // 007fc7b0, 007fc5e0, 004cb720 (thiscall on such a list of bans): all given
  // back, by one class after the other
  for (const [a, vt, handler, then] of [[0x007fc7b0, 0x00c27d84, 0x00a7d548, 0x007fc5e0], [0x007fc5e0, 0x00c27d54, 0x00a7d528, 0x004cb720],
    [0x004cb720, 0x00af3150, 0x00a50098, 0]]) {
    def(a, 0, 'none', (R, t) => {
      const m = R.m, E = R.sp;
      t = u32(t);
      const done = seh(R, E, handler);
      try {
        save(R, u32(E - 0x10), 'ebx', 'esi');
        m.w32(u32(E - 0x10), t);
        const r = regs(R, { ebx: 0, esi: t }), c = caller(R, u32(E - 0x18), r);
        m.w32(t, vt);
        m.w32(u32(E - 4), 0);
        if (m.u32(u32(t + 4)) !== 0) {
          h((a & 0xffff).toString(16) + ':list');                           // untested
          save(R, u32(E - 0x18), 'edi');
          c.esp = u32(E - 0x1c);
          for (let i = 0; i < m.i8(u32(t + 8)); i++) {
            if (i === 0) save(R, u32(E - 0x1c), 'ebp');
            c.esp = u32(E - 0x20);
            r.edi = i; r.ebp = 4 * i;
            c.X(t, 0x28, u32(m.u32(u32(t + 4)) + 4 * i));
            m.w32(u32(m.u32(u32(t + 4)) + 4 * i), 0);
          }
          c.esp = u32(E - 0x18);
          if (m.u32(u32(t + 4)) !== 0) { c.A(0x00a3ff52, null, m.u32(u32(t + 4))); m.w32(u32(t + 4), 0); }
        }
        m.w8(u32(t + 8), 0);
        if (then === 0) { m.w32(t, 0x00af2d78); return; }
        m.w8(u32(t + 0xc), 0);
        m.w32(u32(E - 4), NONE);
        c.A(then, t);
      } finally { done(); }
    });
  }
  // 005578d0 (thiscall on a message; a team, a person, a kind and three
  // numbers; ret 0x18): the manager's word on a ban
  def(0x005578d0, 6, 'none', (R, t, team, who, kind, a, b, d) => {
    const m = R.m, E = R.sp;
    t = u32(t); team = u32(team); who = u32(who);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: team }));
    if (team === 0 || m.u32(u32(team + 0x9c)) === 0 || c.A(0x00753030, team) === 0) return;
    save(R, u32(E - 8), 'ebx');
    if (who === 0) return;
    h('78fa');                                                              // untested
    c.esp = u32(E - 0xc);
    c.r.ebx = who;
    m.w32(u32(t + 0x28), team);
    const man = c.A(0x00753030, team);
    m.w32(u32(t + 0x24), man === 0 ? 0 : vb(m, man, 4));
    m.w32(u32(t + 0x2c), m.u32(u32(team + 0x9c)));
    m.w8(u32(t + 0x30), kind);
    m.w32(u32(t + 0x20), who);
    m.w8(u32(t + 0x31), a);
    m.w16(u32(t + 0x32), b);
    m.w8(u32(t + 0x34), d);
  });
  // 00649220 (thiscall on a new message): a ban made shorter
  def(0x00649220, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    caller(R, u32(E - 4), regs(R, { esi: t })).A(0x0074b770, t);
    m.w32(t, 0x00bfa464); m.w32(u32(t + 4), 0x00bfa458);
    m.w32(u32(t + 0x2c), NONE);
    m.w32(u32(t + 0x20), 0);
    return t;                                                               // untested
  });
  // 00557520 (thiscall on it; the person, the ban, the change, a byte; ret 0x10)
  def(0x00557520, 4, 'none', (R, t, who, ban, e, b) => {
    const m = R.m, E = R.sp;
    t = u32(t); ban = u32(ban); e = u32(e);
    save(R, E, 'edi', 'esi');
    if (u32(who) === 0 || ban === 0 || e === 0) no(0x00557531);
    m.w32(u32(t + 0x20), who); m.w8(u32(t + 0x35), b);
    m.w8(u32(t + 0x24), m.u8(u32(ban + 5)));
    m.w16(u32(t + 0x26), m.u16(u32(ban + 8)));
    m.w16(u32(t + 0x28), m.u16(u32(e + 0x16)));
    m.w8(u32(t + 0x2a), m.u8(u32(ban + 0xa)));
    m.w8(u32(t + 0x34), m.u8(u32(ban + 0x24)));
    m.w8(u32(t + 0x2b), m.u8(u32(e + 0x14)));
    m.w32(u32(t + 0x2c), m.u32(u32(ban + 0x18)));
    m.w32(u32(t + 0x30), m.u32(u32(ban + 0x1c)));                           // untested
  });
  // 007fa920 (thiscall on the rules; a player, a ban; ret 8): one like it that
  // waits to be told is dropped
  def(0x007fa920, 2, 'none', (R, t, p, ban) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p); ban = u32(ban);
    save(R, u32(E - 8), 'edi');
    m.w32(u32(E - 4), t);
    if (p === 0 || ban === 0) return;
    save(R, u32(E - 0xc), 'ebp');
    m.w32(u32(E - 8), 0);
    if (m.i16(u32(t + 0x28)) <= 0) return;
    h('a951');                                                              // untested
    save(R, u32(E - 0x10), 'ebx', 'esi');
    const L = u32(t + 0x20), r = regs(R, { ebx: L, edi: p }), c = caller(R, u32(E - 0x18), r);
    for (let i = 0; i < m.i16(u32(t + 0x28)); m.w32(u32(E - 8), ++i)) {
      r.ebp = i; r.edi = p;
      const n = r.esi = c.X(L, 0x24, i), b = m.u32(u32(n + 4));
      if (m.u32(n) !== m.u32(u32(vb(m, p, 4) + 8)) || m.u8(u32(b + 0x1c)) !== m.u8(u32(ban + 0x1c))) continue;
      r.edi = u32(ban + 0x18);
      const like = f => { const v = c.A(f, u32(b + 0x18)); r.ebp = v; return v === c.A(f, u32(ban + 0x18)); };
      if (!like(0x00782c60) || !like(0x00782cd0) || !like(0x00782c90)) continue;
      c.X(L, 0x10, i, 1, 1);
      return;
    }
  });
  // 007fb130 (thiscall on the rules; a player, his ban, a change; ret 0xc):
  // the ban made shorter (2) or taken away (1)
  def(0x007fb130, 3, 'none', (R, t, p, ban, e) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p); ban = u32(ban); e = u32(e);
    save(R, u32(E - 4), 'ebp');
    m.w32(u32(E - 4), t);
    if (p === 0) no(0x007fb13e);
    save(R, u32(E - 8), 'esi');
    if (ban === 0) no(0x007fb15c);
    save(R, u32(E - 0xc), 'ebx');
    if (e === 0) no(0x007fb17b);
    save(R, u32(E - 0x10), 'edi');
    const r = regs(R, { ebx: e, ebp: p, esi: ban }), c = caller(R, u32(E - 0x14), r);
    const k = m.u8(u32(ban + 4));
    m.w8(u32(E + 4), k);
    const rule = i8(k) >= 0 && i8(k) < m.i8(u32(t + 8)) ? (r.edi = c.X(t, 0x24, m.u32(u32(E + 4)))) : 0;
    if (rule === 0) no(0x007fb1b3);
    m.w8(u32(E + 4), m.u8(rule));
    const his = c.A(0x0076be10, p, m.u32(u32(E + 4)));
    if (his !== 0 && m.u8(u32(his + 4)) !== m.u8(rule)) no(0x007fb1e9);
    r.ebx = lo(e, m.u8(u32(e + 8)));
    if (c.a(0x0076c920, p, ban) !== m.u8(u32(e + 8))) no(0x007fb211);
    c.A(0x007fa920, t, p, ban);
    h('b235');                                                              // untested
    const how = m.u8(u32(e + 0x14));
    if (m.i8(u32(ban + 5)) >= 0) {
      if (how === 2) { c.A(0x007f7db0, ban, m.u8(u32(e + 0x16))); return; }
    } else {
      if (m.i16(u32(ban + 8)) < 0) return;
      if (how === 2) { m.w16(u32(ban + 8), m.u16(u32(ban + 8)) - m.u16(u32(e + 0x16))); return; }
    }
    if (how === 1) c.A(0x0076be70, p, ban);
  });

  // 00555bc0 (thiscall on a message; a player, a club, a byte, a number; ret
  // 0x10): gone there on loan
  def(0x00555bc0, 4, 'none', (R, t, p, club, b, n) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p); club = u32(club);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: p }));
    m.w32(u32(t + 0x20), c.A(SAME, vb(m, p, 4)));
    m.w32(u32(t + 0x24), m.i8(u32(club + 0x60)) > 0 ? c.X(u32(club + 0x58), 0x24, 0) : 0);
    const from = c.A(0x00723c90, vb(m, p, 4));
    m.w8(u32(t + 0x1e), m.u8(u32(t + 0x1e)) | 8);
    m.w32(u32(t + 0x28), from);
    m.w8(u32(t + 0x2c), b);
    m.w32(u32(t + 0x30), n);
    m.w8(u32(t + 0x1c), 0xff); m.w8(u32(t + 0x1d), 2);                      // untested
  });

  // 006c49a0 (thiscall on the transfer manager; a player's contracts, the loan,
  // is it told, its days, is it kept; ret 0x14): he goes to the club of the loan
  def(0x006c49a0, 5, 'none', (R, t, own, loan, tell, days, keep) => {
    const m = R.m, E = R.sp, S = u32(E - 0x5c), MSG = u32(S + 0x1c), NAT = 0x007220f0;
    own = u32(own); loan = u32(loan);
    const done = seh(R, E, 0x00a6dd18);
    try {
      save(R, u32(E - 0x4c), 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, {}), c = caller(R, S, r), part = a => c.A(PART, null, m.u8(a)), he = () => vb(m, own, 4);
      const to = () => m.u32(u32(loan + 8)), first = x => (m.i8(u32(x + 0x60)) > 0 ? c.X(u32(x + 0x58), 0x24, 0) : 0);
      const counts = c.A(0x007ce5f0, m.u32(u32(part(0x00d0d30c) + 8)));
      r.esi = own;
      m.w32(u32(S + 0x10), counts);
      const from = c.A(0x00722d10, he());
      m.w32(u32(E + 4), from);
      const news = part(0x00d0d30e);
      m.w32(u32(S + 0x14), news);
      const man = c.A(STAFF, he());
      m.w32(u32(S + 0x18), man);
      const lists = r.ebp = part(0x00d0d317);
      r.edi = loan;
      h('49a0');                                                            // untested
      if ((tell & 0xff) !== 0) {
        h('4a38');                                                          // untested
        c.A(0x0074b770, MSG);
        m.w32(MSG, 0x00bf9eb4); m.w32(u32(MSG + 4), 0x00bf9ea4);
        const club = r.ebx = to();
        m.w32(u32(E - 4), 0);
        c.A(0x00555bc0, MSG, own, club, c.under([days], () => c.X(loan, 0x1c)), days);
        const side = first(to());
        r.ebx = news;
        c.A(0x0064fd50, news, MSG, side, 0);
        if (from !== 0) c.A(0x0064fd50, news, MSG, first(from), 0);
        m.w32(u32(E - 4), NONE);
        m.w32(u32(MSG + 0xc), DATE_VT); m.w32(u32(MSG + 4), 0x00ab5e84); m.w32(MSG, 0x00ab534c);
      }
      if ((keep & 0xff) !== 0) {
        h('4af7');                                                          // untested
        const team = c.A(0x00723c90, he()) !== 0 ? c.A(0x0074d2e0, c.A(0x00723c90, he())) : 0;
        const rest = [team, NONE, 0, 0, 0, 1, 0, 1];
        c.A(0x007cda50, counts, c.under(rest, () => c.A(SAME, he())), ...rest);
      }
      r.ebx = to();
      c.A(0x006a6e90, lists, r.ebx, c.under([0xfffffff6], () => c.A(NAT, he())), 0xfffffff6);
      r.ebx = to();
      c.A(0x006a6a40, lists, r.ebx, c.A(NAT, he()));
      const club = r.ebx = to();
      r.ebp = m.u32(club);
      c.X(club, 0x30, c.under([1, 0, 1, 1], () => c.A(SAME, he())), 1, 0, 1, 1);
      r.ebx = man; r.ebp = from;
      const who = c.under([from, to()], () => c.A(SAME, vb(m, man, 4))), next = to();
      c.A(0x007dafe0, c.under([who, from, next], () => c.A(0x007db090, null)), who, from, next);
      c.X(he(), 0xec, loan);
      if (from !== 0) {
        r.edi = m.u32(he());
        c.X(he(), 0x1e4, c.under([1], () => c.A(0x00752ef0, from, c.A(NAT, he()))), 1);
      }
      if (c.A(0x007cb1f0, man) !== 0) {
        c.A(0x007cce40, counts, c.A(SAME, vb(m, man, 4)));
        c.A(0x007cad40, c.A(0x007cb1f0, man));
      }
    } finally { done(); }
  });

  // 006ce480 (thiscall on the transfer manager; an offer; ret 4): of the
  // contracts waiting for him the one with this club's team starts, those with
  // teams he is no longer at are dropped
  def(0x006ce480, 1, 'none', (R, t, o) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18);
    t = u32(t); o = u32(o);
    save(R, u32(E - 8), 'ebp', 'edi');
    const r = regs(R, { ebp: o }), c = caller(R, u32(E - 0x10), r), who = () => m.u32(u32(o + 4));
    m.w32(u32(E - 4), t);
    m.w8(u32(E - 5), 0);
    const L = r.edi = u32(c.A(0x00722030, who()) + 0x54);
    save(R, u32(E - 0x10), 'ebx', 'esi');
    c.esp = S;
    h('e480');                                                              // untested
    m.w32(u32(L + 0xc), m.u32(u32(L + 4)));
    for (;;) {
      const n = m.u32(u32(L + 0xc));
      if (n === 0) break;
      const x = r.esi = m.u32(n);
      m.w32(u32(L + 0xc), m.u32(u32(n + 4)));
      if (x === 0) break;
      const deal = m.u32(u32(x + 4)), of = r.ebx = m.u32(u32(deal + 8));
      if (of === m.u32(u32(m.u32(u32(o + 8)) + 0x1c))) {
        h('e4c8');                                                          // untested
        if (c.X(who(), 0xe8, 0) === 0) {
          h('e4d9');                                                        // untested
          const d = m.u32(u32(x + 4));
          c.A(0x0075ef70, c.under([d], () => c.A(0x00722030, who())), d);
          m.w32(u32(x + 4), 0);
          m.w8(u32(E - 5), 1);
        }
      } else {
        if (of === 0) continue;                                             // untested
        if (of === c.A(0x00722d10, who())) continue;                        // untested
        h('e512');                                                          // untested
      }
      c.A(0x005db860, L, x);
    }
    c.esp = u32(E - 0x10);
    if (m.u8(u32(E - 5)) !== 0) c.A(0x006cdb60, t, o);
  });
  // 007556e0 (thiscall on a team; al): its promises of the kinds 0xd and 0x15
  const PROMISE = k => k === 0xd || k === 0x15;
  def(0x007556e0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, u32(E - 8), 'ebx', 'edi', 'esi');
    const L = u32(t + 0x64), r = regs(R, { edi: t, esi: L, eax: 0 }), c = caller(R, u32(E - 0x14), r);
    let n = 0;
    m.w8(u32(E - 5), 0); m.w8(u32(E - 4), 0);
    h('56e0');                                                              // untested
    for (let i = 0; i8(i) < m.i8(u32(t + 0x6c)); m.w8(u32(E - 4), ++i)) {
      r.ebx = lo(r.ebx, i);
      if (PROMISE(m.u8(c.X(L, 0x1c, m.u32(u32(E - 4)))))) m.w8(u32(E - 5), ++n);
    }
    return lo(r.eax, n);
  });
  // 00755740 (thiscall on a team; a number, a place or 0; ret 8): that one of
  // them, its place in the list
  def(0x00755740, 2, 'u32', (R, t, n, at) => {
    const m = R.m, E = R.sp;
    t = u32(t); at = u32(at);
    save(R, u32(E - 4), 'ebx', 'esi', 'edi');
    const L = u32(t + 0x64), r = regs(R, { edi: t, esi: L }), c = caller(R, u32(E - 0x10), r);
    m.w8(u32(E - 4), 0);
    h('5740');                                                              // untested
    for (let i = 0; i8(i) < m.i8(u32(t + 0x6c)); m.w8(u32(E - 4), ++i)) {
      r.ebx = lo(r.ebx, i);
      const x = c.X(L, 0x1c, m.u32(u32(E - 4)));
      if (!PROMISE(m.u8(x))) continue;
      const k = m.u8(u32(E + 4));
      if (k === 0) { if (at !== 0) m.w8(at, i); return x; }
      m.w8(u32(E + 4), k - 1);
    }
    if (at !== 0) m.w8(at, 0xff);
    return 0;
  });
  // 00787b40 (thiscall on a promise; four places; ret 0x10): the club's
  // competition, is it of the second kind, its bytes +2 and +3
  def(0x00787b40, 4, 'none', (R, t, comp, second, a, b) => {
    const m = R.m, cl = m.u32(u32(t + 4)), k = m.u8(u32(t));
    m.w32(comp, cl === 0 ? 0 : m.u32(u32(cl + 0x30)));
    h('7b40');                                                              // untested
    if (PROMISE(k)) m.w8(second, k === 0x15 ? 1 : 0);
    m.w8(a, m.u8(u32(t + 2)));
    m.w8(b, m.u8(u32(t + 3)));
  });
  // 006c46a0 (thiscall on the transfer manager; an offer; ret 4): the buyer's
  // promises that are part of the offer go over to his old club's team
  def(0x006c46a0, 1, 'none', (R, t, o) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28), I = u32(S + 0x18), K = u32(S + 0x14);
    o = u32(o);
    save(R, u32(E - 0x18), 'ebp', 'edi');
    const r = regs(R, { edi: o }), c = caller(R, u32(E - 0x20), r);
    const team = r.ebp = c.A(0x0074d2e0, m.u32(u32(o + 8)));
    if (team === 0) return;                                                 // untested
    const club = c.A(0x00723c90, m.u32(u32(o + 4)));
    m.w32(u32(E - 0xc), club);
    if (club === 0 || m.u8(u32(club + 0x24)) !== 0) return;                 // untested
    let n = i8(c.a(0x007556e0, team) - 1);
    m.w8(K, n);
    if (n <= -1) return;
    save(R, u32(E - 0x20), 'ebx', 'esi');
    c.esp = S;
    h('46f1');                                                              // untested
    do {
      const x = r.esi = c.A(0x00755740, team, m.u32(K), u32(S + 0x20));
      c.A(0x00787b40, x, u32(S + 0x24), u32(S + 0x11), u32(S + 0x12), u32(S + 0x13));
      const L = u32(o + 0x60);
      m.w8(I, 0);
      r.ebx = lo(r.ebx, 0);
      r.edi = L;
      for (let i = 0; i8(i) < m.i8(u32(o + 0x68)); m.w8(I, ++i), r.ebx = lo(r.ebx, i)) {
        const e = c.X(L, 0x24, m.u32(I));
        if (m.u32(u32(e + 8)) !== m.u32(u32(x + 4)) || m.u8(u32(e + 4)) !== m.u8(u32(S + 0x11)) || m.u8(u32(e + 5)) !== m.u8(u32(S + 0x12))) continue;
        h('4756');                                                          // untested
        c.A(0x00752700, c.under([x], () => c.A(0x0074d2e0, club)), x);
        c.A(0x007530d0, team, m.u32(u32(S + 0x20)));
      }
      r.edi = o;
      n = i8(m.u8(K) - 1);
      m.w8(K, n);
    } while (n > -1);
  });

  // 005a6910 (thiscall on a list of dwords, its room at +0xc; one, a place;
  // ret 8): put in there, the ones after it a place on
  def(0x005a6910, 2, 'none', (R, t, x, at) => {
    const m = R.m, n = () => m.i16(u32(t + 8));
    t = u32(t);
    save(R, R.sp, 'esi');
    if (m.u16(u32(t + 8)) === m.u16(u32(t + 0xc))) {
      h('691f');                                                            // untested
      const room = m.u16(u32(t + 0xc)) + 0xa;
      m.w16(u32(t + 0xc), room);
      const c = caller(R, u32(R.sp - 4), regs(R, { esi: t }));
      m.w32(u32(t + 4), c.A(0x00401050, 0x00eecc70, m.u32(u32(t + 4)), u32(i16(room) * 4)));
    }
    const L = m.u32(u32(t + 4)), k = i16(at);
    for (let i = n(); i > k; i--) m.w32(u32(L + 4 * i), m.u32(u32(L + 4 * i - 4)));
    m.w16(u32(t + 8), n() + 1);
    m.w32(u32(L + 4 * k), x);
  });

  // ---- a club's staff: who works for whom ---------------------------------------
  // (none of this has been run by a confirmed pass yet)

  const FIRST_MAN = 0x0074f5b0;
  // 006b6fa0 (thiscall on a comparer; a place; ret 4): the job there is his
  def(0x006b6fa0, 1, 'u8', (R, t, q) => (R.m.u32(R.m.u32(R.m.u32(q))) === R.m.u32(u32(t + 4)) ? 1 : 0));
  // the place in a list of dwords for which the comparer at B answers yes, -1
  function findIn(c, m, r, L, B) {
    if (m.u32(u32(L + 4)) === 0) return -1;
    const n = r.ebx = u32(m.i16(u32(L + 8)) - 1);
    for (let i = r.esi = 0; i <= i32(n); r.esi = ++i) if (c.a(m.u32(m.u32(B)), B, u32(m.u32(u32(L + 4)) + 4 * i)) !== 0) return i;
    return -1;
  }
  // 00672f80 (thiscall on a list; one of it; ret 4; al): taken out of it
  def(0x00672f80, 1, 'u8', (R, t, x) => {
    const m = R.m, E = R.sp, B = u32(E - 8);
    t = u32(t);
    save(R, u32(E - 8), 'ebx', 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 0x14), r);
    m.w32(u32(B + 4), u32(E + 4)); m.w32(B, 0x00bfd244);
    h('2f80');
    const i = findIn(c, m, r, t, B);
    if (i < 0) return 0;
    c.X(t, 0x10, i, 0, 1);
    return 1;
  });
  // 00675b70 (thiscall on one of the staff or 0): the scouts' part knows him
  def(0x00675b70, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t })), part = c.A(PART, null, m.u8(0x00d0d31e));
    if (part === 0) return 0;
    return c.A(0x006757f0, part, t === 0 ? 0 : vb(m, t, 4), 1);
  });
  // 00789c10 (thiscall on a scout's order; the one it is for; ret 4; al): his,
  // unless the one it was for is still known
  def(0x00789c10, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t })), now = () => c.A(0x00722010, vb(m, m.u32(u32(t + 0x44)), 4));
    h('9c10');
    if (m.u32(u32(t + 0x44)) !== 0 && now() !== 0 && c.A(0x00675b70, now()) === 0) return 0;
    m.w32(u32(t + 0x44), x);
    for (const k of [0x30, 0x38, 0x3c]) m.w32(u32(t + k), 0);
    return lo(x, 1);
  });
  // an order made for a boss (kind 3) and given to one of his men
  function order(R, c, m, E, boss, man) {
    const p = c.A(NEW, null, 0x208);
    return [p, () => (p === 0 ? 0 : c.A(0x0078b9c0, p, 3, boss)), q => { if (q !== 0) { const x = man(); if (x !== null) { c.A(0x00789c10, q, x); c.X(u32(boss + 0x70), 4, q); } } }];
  }
  // 006759b0 (thiscall on the scouts' part; a manager's staff object, a man;
  // ret 8): he leaves: from the ones at work to the ones without
  def(0x006759b0, 2, 'none', (R, t, boss, who) => {
    const m = R.m, E = R.sp;
    t = u32(t); boss = u32(boss); who = u32(who);
    save(R, E, 'ebp', 'esi');
    if (boss === 0) return;                                                 // untested
    save(R, u32(E - 8), 'ebx');
    if (who === 0) return;                                                  // untested
    save(R, u32(E - 0xc), 'edi');
    const r = regs(R, { ebp: boss, esi: t, ebx: who }), c = caller(R, u32(E - 0x10), r);
    h('59b0');
    const x = r.edi = c.A(0x006757f0, t, c.under([1], () => c.A(SAME, vb(m, who, 4))), 1);
    if (x !== 0) {
      h('59e5');
      c.X(u32(t + 0x1c), 4, x);
      c.A(0x00672f80, u32(t + 0xc), x);
    }
    c.A(0x0066efe0, t, boss, who);
  });
  // 006758a0 (thiscall on the scouts' part; a manager's staff object, a man;
  // ret 8): he comes: at work again, and an order for him
  def(0x006758a0, 2, 'none', (R, t, boss, who) => {
    const m = R.m, E = R.sp;
    t = u32(t); boss = u32(boss); who = u32(who);
    const done = seh(R, E, 0x00a6afeb);
    try {
      save(R, u32(E - 0xc), 'ebx', 'ebp', 'esi', 'edi');
      if (boss === 0 || who === 0) return;                                  // untested
      const r = regs(R, { ebp: boss, esi: who, edi: t }), c = caller(R, u32(E - 0x1c), r), id = () => vb(m, who, 4);
      h('58a0');
      if (c.A(0x006757f0, t, id(), 1) === 0) {
        let y = r.ebx = c.A(0x0066edd0, t, id());
        if (y !== 0) {
          h('5903');
          c.X(u32(t + 0xc), 4, y);
          c.A(0x00672f80, u32(t + 0x1c), y);
        } else {
          h('5918');
          c.A(0x00675400, t, who);
          y = r.ebx = c.A(0x006757f0, t, id(), 1);
        }
        if (y === 0) return;                                                // untested
      }
      const [p, make, give] = order(R, c, m, E, boss, () => c.A(0x007220b0, id()));
      m.w32(u32(E + 4), p);
      m.w32(u32(E - 4), 0);
      const q = r.edi = make();
      m.w32(u32(E - 4), NONE);
      give(q);
    } finally { done(); }
  });
  // 0066ee50 (thiscall on the scouts' part; a manager's staff object; ret 4):
  // a new manager: what was kept for him goes, an order for each of his scouts
  def(0x0066ee50, 1, 'none', (R, t, man) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28), I = u32(E - 0x18), N = u32(E + 4);
    t = u32(t); man = u32(man);
    const done = seh(R, E, 0x00a6abcb);
    try {
      save(R, I, 'ebx');
      if (man === 0) return;                                                // untested
      save(R, u32(E - 0x1c), 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: man }), c = caller(R, S, r);
      h('ee75');
      const L = u32(t + 0x2c);
      for (let i = m.i32(u32(t + 0x34)) - 1; i >= 0; i--) {
        r.ebp = i; r.edi = L;
        const x = r.esi = c.X(L, 0x24, i);
        if (x === 0 || m.u32(u32(x + 4)) === 0 || m.u32(u32(x + 8)) === 0) continue;
        if (m.u32(u32(x + 4)) === c.A(SAME, vb(m, man, 4))) { h('eeb5'); c.X(L, 0x10, i, 1, 1); }
      }
      r.ebp = NONE;
      const M = u32(man + 0x70);
      m.w8(N, m.u8(u32(man + 0x78)) - 1);
      for (; i8(m.u8(N)) >= 0; m.w8(N, m.u8(N) - 1)) {
        r.esi = M;
        const i = r.edi = m.u32(N), x = c.X(M, 0x24, i);
        if (x !== 0 && m.u8(u32(x + 5)) === 3) { h('eee8'); c.X(M, 0x10, i, 1, 1); }
      }
      const team = r.esi = c.X(vb(m, man, 4), 0x98);
      m.w32(u32(E - 0x14), team);
      if (team === 0) return;                                               // untested
      const n = i8(c.A(0x007563e0, team)), T = u32(team + 0xc4);
      m.w8(N, n);
      m.w8(I, 0);
      for (let i = 0; i < n; m.w8(I, ++i)) {
        r.esi = team;
        const [p, make, give] = order(R, c, m, E, man, () => {
          const k = r.ebp = m.u32(I);
          r.esi = T;
          return c.X(T, 0x24, k) !== 0 ? c.X(T, 0x24, k) : null;
        });
        m.w32(u32(E - 0x10), p);
        m.w32(u32(E - 4), 0);
        const q = r.edi = make();
        m.w32(u32(E - 4), NONE);
        h('ef77');
        give(q);
      }
    } finally { done(); }
  });
  // 0071b1f0 (thiscall; a man, may he not be let go; ret 8): one of a club's jobs
  def(0x0071b1f0, 2, 'u32', (R, t, who, not) => {
    const m = R.m;
    t = u32(t);
    m.w32(t, who);
    m.w8(u32(t + 4), (not & 0xff) === 0 ? 1 : 0);
    m.w32(u32(t + 0xc), 0); m.w16(u32(t + 0x10), 0); m.w16(u32(t + 0x14), 0);
    m.w32(u32(t + 8), 0x00c0a5dc);
    m.w8(u32(t + 0x18), 0);
    return t;
  });
  // 00756da0 (thiscall on a team; al): how many of its clubs have a manager
  def(0x00756da0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, L = u32(u32(t) + 0x58);
    save(R, u32(E - 8), 'ebx');
    const n = i8(m.u8(u32(u32(t) + 0x60)));
    m.w8(u32(E - 5), 0); m.w8(u32(E - 4), 0);
    if (n <= 0) return 0;                                                   // untested
    save(R, u32(E - 0xc), 'esi');
    const c = caller(R, u32(E - 0x10), regs(R, { ebx: lo((R.regs || {}).ebx || 0, n), esi: L }));
    let k = 0;
    for (let i = 0; i < n; m.w8(u32(E - 4), ++i)) {
      const x = c.X(L, 0x24, m.u32(u32(E - 4)));
      if (x !== 0 && c.A(0x0074f6c0, x) !== 0) m.w8(u32(E - 5), ++k);
    }
    return k;
  });
  // 0071b6f0 (thiscall on a manager's staff list; a man; ret 4; al): he works
  // for him now, the first in the list when he is the only one of his kind
  def(0x0071b6f0, 1, 'u32', (R, t, who) => {
    const m = R.m, E = R.sp, KEEP = u32(E - 0x28), B = u32(E - 0x20), G = u32(E - 0x18), F = u32(E + 4);
    t = u32(t); who = u32(who);
    const done = seh(R, E, 0x00a72d23);
    try {
      save(R, KEEP, 'ebp', 'esi');
      const r = regs(R, { ebp: who, esi: t }), c = caller(R, u32(E - 0x30), r);
      m.w32(u32(E - 0x24), t);
      if (c.A(0x007220b0, who) === 0) return lo(r.eax, 0);                  // untested
      save(R, u32(E - 0x30), 'edi');
      c.esp = u32(E - 0x34);
      const team = r.esi = c.X(m.u32(u32(t + 4)), 0x98);
      r.edi = 0;
      if (team === 0) return lo(r.eax, 0);                                  // untested
      save(R, u32(E - 0x34), 'ebx');
      c.esp = u32(E - 0x38);
      h('b75e');
      m.w8(F, 0);
      const kind = f => c.a(f, null, c.X(who, 0x9c)) !== 0, one = kind(0x00722600);
      r.ebx = lo((R.regs || {}).ebx || 0, one ? 1 : 0);
      if (!one && !kind(0x00722620)) m.w8(KEEP, 0);
      else {
        h('b79c');
        m.w8(KEEP, 1);
        if (one && c.a(0x00756da0, team) !== 0) {
          h('b7b0');
          m.w32(G, 0x00adb57c); m.w32(u32(G + 4), 0); m.w8(u32(G + 8), 0);
          m.w32(u32(E - 4), 0);
          c.A(0x00756cb0, team, G);
          const x = c.X(G, 0x24, 0);
          m.w8(F, (x === 0 ? 0 : vb(m, x, 4)) === who ? 1 : 0);
          m.w32(u32(E - 4), NONE);
          c.A(0x00425230, G);
        }
      }
      const L = r.edi = u32(t + 0xc);
      m.w32(B, 0x00bffb78); m.w32(u32(B + 4), who);
      const i = findIn(c, m, r, L, B);
      if (i >= 0) { h('b850'); c.X(L, 0x10, i, 1, 1); }
      let p = r.esi = c.A(NEW, null, 0x1c);
      m.w32(u32(E - 0x24), p);
      m.w32(u32(E - 4), 1);
      r.ebx = (R.regs || {}).ebx;
      c.esp = u32(E - 0x34);
      if (p !== 0) {
        const x = c.A(0x007220b0, who);
        p = r.esi = c.A(0x0071b1f0, p, x === 0 ? 0 : vb(m, x, 4), m.u32(KEEP));
      }
      m.w32(u32(E - 4), NONE);
      if (p === 0) return lo(r.eax, 0);                                     // untested
      c.X(u32(p + 8), 4, 1);
      if (m.u8(F) !== 0) { h('b8d7'); c.X(L, 8, p, 0); } else c.X(L, 4, p);
      return lo(r.eax, 1);
    } finally { done(); }
  });
  // 006b7830 (thiscall on the jobs' part; a manager's staff object, a man;
  // ret 8; al): the man put in his list
  def(0x006b7830, 2, 'u32', (R, t, boss, who) => {
    const m = R.m, E = R.sp, c = caller(R, E, regs(R, {}));
    who = u32(who);
    const L = c.A(0x006b7270, t, boss);
    h('7830');
    if (L === 0) return lo(L, 0);                                           // untested
    const x = c.a(0x0071b6f0, L, who === 0 ? 0 : vb(m, who, 4));
    return lo(c.r.eax, x !== 0 ? 1 : 0);
  });
  // 006d3600 (thiscall on the transfer manager; a club; ret 4): with a new
  // manager the offers under way for its players are called off (kind 0xb)
  def(0x006d3600, 1, 'none', (R, t, club) => {
    const m = R.m, E = R.sp, L = u32(E - 0x18), I = u32(E + 4), K = u32(E - 0x1c);
    t = u32(t); club = u32(club);
    const done = seh(R, E, 0x00a6d818);
    try {
      save(R, u32(E - 0x1c), 'ebx', 'ebp', 'edi');
      const r = regs(R, { ebx: 0, ebp: t, edi: club }), c = caller(R, u32(E - 0x28), r);
      m.w32(L, 0x00af2b94); m.w32(u32(L + 4), 0); m.w16(u32(L + 8), 0);
      m.w32(u32(E - 4), 0);
      c.A(0x006c3370, t, club, L);
      m.w32(I, 0);
      if (m.i16(u32(L + 8)) > 0) {
        save(R, u32(E - 0x28), 'esi');
        c.esp = u32(E - 0x2c);
        h('3650');
        do {
          const o = r.esi = c.X(L, 0x24, m.u32(I));
          const of = o === 0 ? 0 : m.u32(u32(o + 8));
          if (o !== 0 && (m.u8(u32(o + 0x3c)) === 0 || of === 0 || of === club)) {
            m.w8(K, m.u8(u32(o + 0x18)));
            if (c.a(0x007225c0, null, m.u32(K)) === 0 && c.a(0x00719d10, o) === 0 && m.u8(u32(o + 0x24)) !== 0x13) { h('369f'); c.A(0x006d13f0, t, o, club, 0xb, 0, 1); }
          }
          m.w32(I, m.u32(I) + 1);
        } while (i16(m.u16(I)) < m.i16(u32(L + 8)));
        c.esp = u32(E - 0x28);
      }
      m.w32(L, 0x00af2b94);
      if (m.u32(u32(L + 4)) !== 0) c.A(0x00a3ff52, null, m.u32(u32(L + 4)));
    } finally { done(); }
  });

  // ---- small ones by the way ------------------------------------------------------

  // 0079a6d0 (thiscall on a list of a man's events; a dword, a byte, is it of
  // the first kind; ret 0xc): one more, kind 0xb or 0xc
  def(0x0079a6d0, 3, 'none', (R, t, a, b, d) => {
    const m = R.m, S = u32(R.sp - 8);
    m.w8(S, ((d & 0xff) !== 1 ? 1 : 0) + 0xb); m.w8(u32(S + 2), b);
    m.w8(u32(S + 3), 0); m.w8(u32(S + 1), 4);
    h('a6d0');                                                              // untested
    caller(R, S, regs(R, {})).X(t, 4, m.u32(S), a);
  });
  // 00761e50 (thiscall on a player's part; the same three; ret 0xc)
  def(0x00761e50, 3, 'none', (R, t, a, b, d) => {
    const E = R.sp;
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: u32(t) }));
    if (c.A(0x00761720, t, 1) === 0) return;                                // untested
    h('1e5e');                                                              // untested
    c.A(0x0079a6d0, c.under([a, b, d], () => c.A(0x00761720, t, 0)), a, b, d);
  });
  // 006d6df0 (thiscall on the transfer manager; an offer; ret 4): it is done
  def(0x006d6df0, 1, 'none', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 0xc), r), part = c.A(PART, null, m.u8(0x00d0d30f));
    r.esi = o; r.ebx = part;
    const d = c.X(o, 8);
    m.w8(u32(d + 8), 2);
    m.w8(u32(o + 0x18), 1);
    h('6df0');                                                              // untested
    c.A(0x005dba10, part, c.under([d, 1, 0], () => c.A(0x00722030, m.u32(u32(o + 4)))), d, 1, 0);
    c.A(0x006d4ab0, t, o);
  });
  // 00754f80 (thiscall on a team; a nation; ret 4; al): a small and poor team
  // is of another part of the world
  def(0x00754f80, 1, 'u8', (R, t, nat) => {
    const m = R.m, E = R.sp;
    t = u32(t); nat = u32(nat);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: nat })), own = m.u32(u32(t + 0x9c)), f = m.u32(u32(t + 0xd0));
    h('4f80');
    if (nat === 0 || nat === own || f === 0) return 1;
    if (i32(c.X(f, 0x44)) >= 0xf4240 || i16(c.A(0x00754570, t)) >= 0x1388) return 1;
    return own === 0 || m.u32(u32(own + 0x8c)) === m.u32(u32(nat + 0x8c)) ? 1 : 0;
  });
  // 0041b7c0 (thiscall on a club's squad list; a team; ret 4; ax): the place of
  // the one of the same number
  def(0x0041b7c0, 1, 'u32', (R, t, team) => {
    const m = R.m, E = R.sp;
    t = u32(t); team = u32(team);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebp');
    if (team === 0 || m.u32(u32(team + 0x1c)) === 0) return 0;              // untested
    save(R, u32(E - 8), 'ebx', 'esi', 'edi');
    const r = regs(R, { ebp: t, esi: u32(t + 0x18), edi: u32(t + 4) }), c = caller(R, u32(E - 0x14), r);
    h('b7c0');                                                              // untested
    for (let i = 0; i16(i) < m.i16(u32(t + 0x20)); i++) {
      r.ebx = i; r.ebp = t;
      const e = c.X(r.edi, 0x24, m.i16(c.X(r.esi, 0x20, i))), q = e === 0 ? 0 : m.u32(u32(e + 0x4ac));
      if (q === 0) continue;
      const a = r.ebp = c.X(q, 8);
      if (a === c.X(team, 8)) return lo16(r.eax, i);
    }
    return lo16(r.eax, 0);
  });
  // 0041baa0 (thiscall on the same; a team; ret 4; ax): its number there
  def(0x0041baa0, 1, 'u32', (R, t, team) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    if (u32(team) === 0) return 0;                                          // untested
    const c = caller(R, u32(E - 4), regs(R, { esi: t })), i = c.A(0x0041b7c0, t, team), q = c.X(u32(t + 0x18), 0x20, i);
    return lo16(q, m.u16(q));
  });
  // 006a6880 (thiscall on the squad lists' part; a club, a number or -1; ret
  // 8): what its manager keeps for that team, +0xd4
  def(0x006a6880, 2, 'u32', (R, t, club, n) => {
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: t, edi: club }), c = caller(R, u32(E - 0xc), r);
    let x = club;
    h('6880');                                                              // untested
    if (m.u32(u32(club + 0x20)) !== 0) {
      x = r.esi = c.A(0x00752b10, m.u32(u32(club + 0x1c)), 0);
      if (x === 0 || c.a(0x0074ecf0, x, 1) === 0) return 0;
    }
    if (c.A(FIRST_MAN, x, 1) === 0) return 0;
    const z = c.A(0x00722090, vb(m, c.A(FIRST_MAN, x, 1), 4));
    if (z === 0) return 0;
    const q = r.esi = c.A(0x006a6370, t, z, 0);
    if (q === 0) return 0;
    if ((n & 0xffff) === 0xffff) n = c.A(0x0041baa0, q, club);
    const w = c.A(0x0041bc30, q, n);
    return w !== 0 ? u32(w + 0xd4) : 0;
  });
  // 008bd070 (thiscall; a number; ret 4; ax): the word +0x64 of that row of 0x52
  def(0x008bd070, 1, 'u32', (R, t, i) => { const x = Math.imul(i8(i), 0x52); return lo16(u32(x), R.m.u16(u32(t + x + 0x64))); });
  // 006a72a0 (thiscall on a player; a team, a place or 0; ret 8; ax): his row
  // in what the manager keeps for the team
  def(0x006a72a0, 2, 'u32', (R, t, team, out) => {
    const m = R.m, E = R.sp, K = u32(E + 4);
    t = u32(t); team = u32(team); out = u32(out);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0xc), r), part = r.edi = c.A(PART, null, m.u8(0x00d0d317));
    r.ebx = team;
    h('72a0');                                                              // untested
    let k = 0;
    if (team !== 0 && t !== 0) {
      const x = c.A(0x006a6b20, part, team, NONE);
      if (x === 0) return 0;
      const id = r.esi = m.u32(u32(vb(m, t, 4) + 8));
      k = i8(c.a(0x008c4fc0, x, id));
      m.w8(K, k);
      if (k === -1 || k >= 0xb) return lo16(r.eax, 0);
    } else m.w8(K, 0);
    if (out !== 0) m.w32(out, k);
    const y = c.A(0x006a6880, part, team, NONE);
    return y === 0 ? 0 : c.A(0x008bd070, y, m.u32(K));
  });
  // 00762230 (thiscall on a player's part; a nation; ret 4): he plays for it
  // from now on
  def(0x00762230, 1, 'none', (R, t, nat) => {
    const m = R.m, E = R.sp, B = u32(E - 8);
    t = u32(t); nat = u32(nat);
    save(R, u32(E - 8), 'ebx', 'esi');
    const old = m.u32(u32(t + 0x20));
    if (old === nat) return;                                                // untested
    save(R, u32(E - 0x10), 'edi');
    const r = regs(R, { ebx: nat, esi: t }), c = caller(R, u32(E - 0x14), r);
    h('2246');                                                              // untested
    if (nat !== 0 && old !== 0) {
      const first = n => (m.u8(u32(n + 0x9c)) > 0 ? c.X(u32(n + 0x94), 0x24, 0) : 0), a = r.edi = first(nat);
      if (a !== first(old)) {
        const p = r.edi = m.u32(0x00d54fb4);
        const y = c.under([0xa], () => c.A(0x0053e400, old)), x = c.under([y, 0xa], () => c.A(SAME, vb(m, t, 4)));
        c.A(0x007858a0, p, x, y, 0xa);
      }
    }
    r.edi = old;
    m.w32(u32(t + 0x20), nat);
    if (c.x(vb(m, t, 4), 0xb4, old) !== 0) return;
    m.w8(u32(B + 3), 0); m.w8(B, 8); m.w32(u32(B + 4), old);
    m.w8(u32(B + 1), 2); m.w8(u32(B + 2), 0x64);
    c.A(0x00761e90, t, B);
  });
  // 007a5e20 (thiscall; al): how many bits of the byte +8 are set
  def(0x007a5e20, 0, 'u32', (R, t) => {
    let n = 0;
    for (let x = R.m.u8(u32(t + 8)); x !== 0; x >>= 1) n += x & 1;
    return n;
  });
  // 007f05c0: a row of the table of averages
  def(0x007f05c0, 0, 'u32', (R, t) => { t = u32(t); R.m.w32(t, 0x00c2710c); R.m.w16(u32(t + 4), 0); R.m.w8(u32(t + 6), 0); return t; });
  // 007f0640 (thiscall; a club, its rows; ret 8): a club's averages, empty
  def(0x007f0640, 2, 'u32', (R, t, club, n) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a7cb23);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebx', 'esi', 'edi');
      n = i8(n);
      const r = regs(R, { ebx: 0, esi: t, edi: u32(n) }), c = caller(R, u32(E - 0x1c), r);
      m.w32(u32(E - 4), 0);
      m.w32(t, 0x00c2711c); m.w32(u32(t + 4), club); m.w32(u32(t + 8), 0); m.w16(u32(t + 0xc), 0);
      h('0640');                                                            // untested
      const p = c.A(NEW, null, u32(8 * n + 4));
      m.w32(u32(E + 8), p);
      m.w8(u32(E - 4), 1);
      if (p !== 0) {
        r.ebx = u32(p + 4);
        m.w32(p, n);
        c.A(0x00a400ac, null, u32(p + 4), 8, n, 0x007f05c0, 0x0081afc0);
      }
      m.w32(u32(t + 0x10), p === 0 ? 0 : u32(p + 4));
      return t;
    } finally { done(); }
  });
  // 007f0ce0 (thiscall on the table; a club; ret 4): its averages, made when new
  def(0x007f0ce0, 1, 'u32', (R, t, club) => {
    const m = R.m, E = R.sp, I = u32(E + 4);
    t = u32(t); club = u32(club);
    const done = seh(R, E, 0x00a7cb7b);
    try {
      save(R, u32(E - 0xc), 'ebx', 'ebp', 'esi', 'edi');
      if (club === 0) return 0;                                             // untested
      const L = u32(t + 8), r = regs(R, { ebp: club, esi: t, edi: L }), c = caller(R, u32(E - 0x1c), r);
      m.w8(I, 0);
      h('0ce0');                                                            // untested
      r.ebx = lo(r.ebx, 0);
      for (let i = 0; i8(i) < m.i8(u32(t + 0x10)); m.w8(I, ++i), r.ebx = lo(r.ebx, i)) {
        const e = c.X(L, 0x24, m.u32(I));
        if (m.u32(u32(e + 4)) === club) return e;
      }
      let p = c.A(NEW, null, 0x14);
      m.w32(I, p);
      r.edi = 0;
      m.w32(u32(E - 4), 0);
      if (p !== 0) p = c.A(0x007f0640, p, club, m.u8(u32(t + 4)));
      r.edi = p;
      m.w32(u32(E - 4), NONE);
      c.X(L, 4, p);
      return p;
    } finally { done(); }
  });
  // 007f07d0 (thiscall on a club's averages; the rows; ret 4): over them all, +8
  def(0x007f07d0, 1, 'none', (R, t, n) => {
    const m = R.m, E = R.sp, P = m.u32(u32(u32(t) + 0x10));
    t = u32(t);
    save(R, u32(E - 4), 'esi');
    m.w32(u32(E - 4), 0);
    let sum = 0, k = 0;
    h('07d0');                                                              // untested
    if (i8(n) > 0) {
      save(R, u32(E - 8), 'ebp', 'edi');
      for (let i = 0; i < i8(n); i++) { k += m.i8(u32(P + 8 * i + 6)); sum += m.u16(u32(P + 8 * i + 4)); }
    }
    if ((k & 0xffff) === 0) { m.w32(u32(t + 8), 0); return; }
    m.w32(u32(E + 4), i16(k));
    wf32(m, u32(t + 8), i16(sum) / i16(k));
  });
  // 007f0da0 (thiscall on the table; a fixture, the two clubs' points; ret
  // 0xc): a match of its two stages counted
  def(0x007f0da0, 3, 'none', (R, t, fx, a, b) => {
    const m = R.m, E = R.sp;
    t = u32(t); fx = u32(fx);
    save(R, E, 'ebx', 'esi');
    const st = m.u8(u32(fx + 0x4c));
    if (st !== m.u8(u32(t + 5)) && st !== m.u8(u32(t + 6))) return;         // untested
    save(R, u32(E - 8), 'edi');
    const r = regs(R, { ebx: fx, esi: t }), c = caller(R, u32(E - 0xc), r);
    h('0db5');                                                              // untested
    const x = c.A(0x007f0ce0, t, m.u32(u32(fx + 0x14)));
    r.ebx = m.u32(u32(fx + 0x1c)); r.edi = x;
    const y = r.ebx = c.A(0x007f0ce0, t, r.ebx);
    for (const [q, v] of [[x, a], [y, b]]) {
      const T = m.u32(u32(q + 0x10));
      m.w8(u32(T + 6), m.u8(u32(T + 6)) + 1);
      m.w16(u32(T + 4), m.u16(u32(T + 4)) + i8(v));
      c.A(0x007f07d0, q, m.u8(u32(t + 4)));
    }
  });

  // ---- the men named for a competition --------------------------------------

  // 007fd9c0 (thiscall on the list of sides): given back
  def(0x007fd9c0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi', 'edi');
    const c = caller(R, u32(E - 0xc), regs(R, { ebx: m.u32(0x00ab51dc), esi: t, edi: 0 }));
    m.w32(t, 0x00c27e98);
    if (m.u32(u32(t + 4)) !== 0) { c.A(0x00a3ff52, null, m.u32(u32(t + 4))); m.w32(u32(t + 4), 0); }
    m.w16(u32(t + 8), 0); m.w16(u32(t + 0xc), 0);
    m.w32(t, 0x00c27db4);                                                   // untested
  });
  // 007dd310 (thiscall, its object not used; a club, a kind, marks; ret 0xc):
  // all its men who are free for that kind of competition leave: offers and
  // lists cleared, and with the mark 8 they go to the club's other side
  def(0x007dd310, 3, 'none', (R, t, club, kind, marks) => {
    const m = R.m, E = R.sp, ONCE = 0x00d554c4, OFFERS = 0x00d554c0, TO = u32(E - 0x18), AS = u32(E - 0x1c), OUT = u32(E - 0x10), I = u32(E + 0xc);
    club = u32(club);
    const done = seh(R, E, 0x00a7b93e);
    try {
      save(R, u32(E - 0x1c), 'esi', 'edi');
      const r = regs(R, { esi: 0 }), c = caller(R, u32(E - 0x24), r);
      m.w32(TO, 0); m.w32(AS, 0);
      if ((m.u8(ONCE) & 1) === 0) {
        m.w32(ONCE, m.u32(ONCE) | 1);
        m.w32(u32(E - 4), 0);
        m.w32(OFFERS, c.A(PART, null, m.u8(0x00d0d312)));
        m.w32(u32(E - 4), NONE);
      }
      c.A(PART, null, m.u8(0x00d0d317));
      r.edi = club;
      h('d37e');                                                            // untested
      if ((marks & 8) !== 0) {
        let x = 0;
        if (c.X(club, 0x34) !== 0) { x = m.u32(u32(c.X(club, 0x34) + 0x50)); m.w32(TO, x); }
        m.w32(AS, x !== 0 ? c.A(0x00752b10, x, 8) : 0);
      }
      const teams = () => m.i8(u32(club + 0x60)), MEN = u32(E + 4);
      m.w8(I, 0);
      if (teams() <= 0) return;
      save(R, u32(E - 0x24), 'ebx', 'ebp');
      c.esp = u32(E - 0x2c);
      for (let k = 0; k < teams(); m.w8(I, ++k)) {
        const team = c.X(u32(club + 0x58), 0x24, m.u32(I));
        let j = i16(m.u16(u32(team + 0x64)) - 1);
        r.ebx = lo16(r.ebx === undefined ? 0 : r.ebx, j);
        if (j <= -1) continue;
        m.w32(MEN, u32(team + 0x5c));
        for (; j > -1; r.ebx = u32(r.ebx - 1), j--) {
          const p = r.esi = c.X(m.u32(MEN), 0x24, r.ebx), he = () => vb(m, p, 4);
          const man = r.ebp = c.A(STAFF, he());
          if (man === 0) continue;
          if (c.x(p, 0x54, club, m.u32(u32(E + 8)), OUT) !== 0) { c.A(0x0076a410, man, club, m.u32(u32(E + 8)), NONE); continue; }
          c.A(0x006c5e70, m.u32(OFFERS), c.under([club, 0], () => c.A(SAME, he())), club, 0);
          c.A(0x006d3580, m.u32(OFFERS), c.A(SAME, he()));
          c.A(0x006a6a40, c.under([club, p], () => c.A(0x006a6000, null)), club, p);
          c.A(0x006a6e90, c.under([club, p, 0xfffffff6], () => c.A(0x006a6000, null)), club, p, 0xfffffff6);
          if (c.A(0x00722030, he()) !== 0) c.A(0x006cceb0, u32(c.A(0x00722030, he()) + 0x54));
          const as = m.u32(AS);
          if (as === 0) continue;
          const to = r.ebp = m.u32(TO), rest = [1, as, 0, 2, 0];
          m.w32(u32(E - 0x14), m.u32(to));
          c.X(to, 0x2c, c.under(rest, () => c.A(SAME, he())), ...rest);
        }
        r.esi = 0;
      }
    } finally { done(); }
  });

  // ---- news written to a file (vf +0x58) --------------------------------------

  // (thiscall on a piece of news; the file; ret 4): its fields one after the
  // other, 0 at the first that cannot be written. In a row: a letter, then
  // the field: P a person, C a club, K a club by its number, N a nation by
  // its number, L a competition, E a match, J a person's other record;
  // b w d f: a number of 1, 2, 4, 8 bytes; v V: an object of its own that
  // writes itself (vf +4, +0xc); @addr>x: so by a function (x '-': on the
  // news itself); #p#n, #c#n: a list of persons or clubs at p, their number
  // (byte) at n
  const BY = { P: [0x0072c4d0, 0], C: [0x007388a0, 0, 0], L: [0x00738360], E: [0x00548270], J: [0x0073bc20] };
  const NUM = { b: 0x00974400, w: 0x00974410, d: 0x00974440, f: 0x00974520 };
  const REG8 = 0x00d54ec8;
  function put(R, c, t, s, E, step) {
    const m = R.m, k = step[0], a = () => u32(t + parseInt(step.slice(1), 16)), I = u32(E + 4);
    if (BY[k]) return c.a(BY[k][0], REG8, m.u32(a()), s, ...BY[k].slice(1));
    if (k === 'K' || k === 'N') {
      const x = m.u32(a());
      if (m.u8(u32(s + 8)) === 0) return c.a(k === 'K' ? 0x0040e1a0 : 0x00414530, REG8, x, s);
      h('byid');
      return c.a(k === 'K' ? NUM.d : NUM.w, s, x !== 0 ? m.u32(u32(x + 8)) : NONE);
    }
    if (k === 'f') return c.a(NUM.f, s, m.u32(a()), m.u32(u32(a() + 4)));
    if (NUM[k]) return c.a(NUM[k], s, k === 'b' ? m.u8(a()) : k === 'w' ? m.u16(a()) : m.u32(a()));
    if (k === 'v') return c.x(a(), 4, s);
    if (k === 'V') return c.x(a(), 0xc, s);
    if (k === '@') { const [f, x] = step.slice(1).split('>'); return c.a(parseInt(f, 16), x === '-' ? t : u32(t + parseInt(x, 16)), s); }
    const [, kind, l] = step.split('#'), L = u32(t + parseInt(l, 16)), n = () => m.i8(u32(L + 8));
    h('list');
    m.w8(I, n());
    if (c.a(NUM.b, s, m.u32(I)) === 0) return 0;
    m.w8(I, 0);
    for (let i = 0; i < n(); m.w8(I, ++i)) {
      const args = [s, ...BY[kind].slice(1)];
      if (c.a(BY[kind][0], REG8, c.under(args, () => c.X(L, 0x24, m.u32(I))), ...args) === 0) return 0;
    }
    return 1;
  }
  const WRITES = {
    547900: 'P20 L24 C30 V28', '547a70': 'J20 v28 v7c vd0', '549fc0': 'K58 K60 P5c E64 b68 w6a d6c @411d90>74 E7c @576590>-',
    '54a0d0': 'K64 P5c P58 P60 d68 @576590>-', '54c9c0': 'd20', '54cad0': 'b20 b21', '54cff0': 'K20 P24 d2c d30 d3c d34 d38 L28',
    '54d160': 'K20 d24 d28 b2c b2d b2e w30', '54d210': 'K20 N24 b28 d2c d30', '54d310': 'K20 N24 b28 d2c d30 E34 d38 ?3c',
    '54d3f0': 'K20 N24 b28 d2c', '54d490': 'K20 b24', '54d4f0': 'd28 K20 b24', '54ec40': 'C20 L24 b28 b29 b2a L2c',
    '54fd50': 'v24 b38 b39', '5518e0': 'v24 N38 b3c C40 C44 V48 b54', '553d40': 'P20 C24 C28 b2c C30', '553f30': 'P20 C24 C28 d2c',
    '5568f0': 'C20 L24 b28 d3c d40 #P#2c', '556c60': 'P20 K24 b2c d28', 557070: '@576590>- P58 b5c V60 b68 w6a @782d00>6c',
    '5575b0': 'P20 b24 w26 w28 b2a b2b @782d00>2c b34 b35', '5586b0': 'P20 P24 K28 E2c b30 b31 w32 b34', 558980: 'K20 P24 b28 b29 b2a',
    '5590c0': 'd58 @576590>-', '5591e0': 'P58 P5c d60 @576590>-', '5592a0': 'K5c P58 b60 b61 b62 b63 b64 b65 b66 b67 b68 @576590>-',
    '55c700': 'P20 P24 P2c C28 w30', '55d4f0': 'P20 K24 N28 w2c w2e', '55df10': 'P0 C4 b8 b9 ba',
    '55e8a0': '@41f3e0>20 w10a b108 b10d b10c b10e', '55eef0': '@41f3e0>20 b108', '5608c0': 'K20 P24 w28 b2a', 560940: 'K20 P24 b28 d2c',
    '5609c0': 'K20 P24 b28 E2c', '560e50': 'K24 P28 P2c L20 b30 b31 b32', '560f10': 'K20 P24 P28 b2c b2d', '560fb0': 'P20 K24 b28 b29',
    561030: 'C20 L24 L28 d2c E30 w34', 561410: 'C20 P24 P28 C2c P34 P30 w38 N3c N40 N48 b44 b4c', '56c510': 'K24 P2c P30 P34 N28 w38 d3c w44 N4c',
    '56d950': 'K24 P28 P30 P2c w34 f50 b36 w38 w3a w3c C40 w48',
    '56dc90': 'C24 C2c P30 P34 P38 C3c N28 N40 b44 b45 b46 w4c w68 d84 b7a b7b b7c b7d b7e b7f b80 L6c N70 N74 b78 b79',
    '56dea0': 'C24 C28 P2c P30 b34 b35 b36 w38 d44 b40 N3c', '56e9c0': 'P24 C28 b2c @42f090>30 E48 @411d90>4c P54 L58 b5c b5d',
    '56f090': 'P2c K28 K24 P30', '574b60': 'C20 L24 b36 b37 w34 #C#28', 575060: 'C20 C24 P28 L30 b2c b34 #C#38', '575d80': 'P20 C24 N28 b2c',
    '576b20': 'P20 P24 J2c C28 d30 b34', '74ad60': 'd10 C4 V8 d14', '576e70': 'P20 P24 N2c C28 d34 b38 b39 b3a b3c b3b E30', '5771f0': 'P20 d24', '5781e0': 'P20 K24',
    '5835c0': 'P20 C24 C28 C2c b30 w32 @4b3220>34 b3c', '5851a0': 'L20 C24 b28 b2c w2a', '5859e0': 'P20 C24 C28 b2c d30 d34 w38',
    586110: 'P20 C24 C28 d2c b30 d34', '5864d0': 'P20 C24 C28 C2c b30',
  };
  // those the walk has written: 00576e70; the others                      untested
  for (const [a, row] of Object.entries(WRITES)) {
    const steps = row.split(' ');
    def(parseInt(a, 16), 1, 'u8', (R, t, s) => {
      const m = R.m, E = R.sp;
      t = u32(t); s = u32(s);
      save(R, E, 'esi', 'edi');
      const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: s }));
      if (a === '547a70' && m.u32(u32(t + 0x20)) === 0) return 0;
      h('w' + a);
      for (const x of steps) {
        if ((x[0] === '?' ? c.a(0x0040f610, REG8, m.u32(u32(t + 0x3c)), s) : put(R, c, t, s, E, x)) === 0) return 0;
      }
      return 1;
    });
  }
  // 0074b170 (thiscall on the account of a goal; the file; ret 4): so too; its
  // byte +0x1c is made negative first and a byte 3 stands before the last three
  def(0x0074b170, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: s })), k = i8(m.u8(u32(t + 0x1c)));
    if (k > 0) m.w8(u32(t + 0x1c), -k);
    for (const x of ['d18', 'b1c', 'C8', 'Cc', 'P4', 'V10', 'd20', 'd24', 'b28', 'v30', 3, 'b29', 'b2a', 'b2b', '@411d90>48']) {
      if ((x === 3 ? c.a(NUM.b, s, 3) : put(R, c, t, s, E, x)) === 0) return 0;
    }
    return 1;
  });
  // 005482b0: an award's news: who won it (none: 0), a list of a kind of its
  // own (+0x20, its length +0x28), the marks and the numbers
  def(0x005482b0, 1, 'u8', (R, t, s) => {                                    // untested
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'edi');
    if (m.u32(u32(t + 0x30)) === 0) return 0;
    save(R, u32(E - 4), 'esi');
    const r = regs(R, { edi: t, esi: s }), c = caller(R, u32(E - 8), r), go = row => row.split(' ').every(x => put(R, c, t, s, E, x) !== 0);
    if (!go('J30 b40')) return 0;
    save(R, u32(E - 8), 'ebp');
    c.esp = u32(E - 0xc);
    const n = r.ebp = m.u16(u32(t + 0x28));
    m.w32(u32(E + 4), n);
    if (c.a(NUM.w, s, n) === 0) return 0;
    save(R, u32(E - 0xc), 'ebx');
    c.esp = u32(E - 0x10);
    for (let i = r.ebx = 0; i < i16(n); r.ebx = ++i) if (c.x(c.X(u32(t + 0x20), 0x24, i), 4, s) === 0) return 0;
    return go('b41 b42 @55df10>34 b43 b44 @411d90>48 @42f090>58 E50') ? 1 : 0;
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node) module.exports = api;
  else root.CMGameDaySe2 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
