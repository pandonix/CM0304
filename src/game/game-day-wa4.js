// W2C: the player's match, fourth part: held and let go (005b1590), and a
// change of tactics while it is watched (005b1040): the match read again from
// the session's stream with what was asked so far, played to its end anew,
// the cursors set back to where the watching is. Ported from cm0304.exe
// 4.1.5 by the disassembly (docs/game-w2c.md, section 29).
//
// Nobody watches from another computer here: what the original sends to its
// clients is not ported and stops the port when somebody is in the session.
//
// Conventions as in game-day-yr1.js; blocks no recorded pass has run are
// marked untested.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const S08 = node ? require('./game-day-s08.js') : root.CMGameDayS08;
  const { u32, i32, i16, i8, lo, lo16, caller, regs, seh, f64, w64, save, NONE } = S08.HELP;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }
  const HIT = new Set();
  const h = k => { HIT.add(k); };
  const no = a => { throw new Error('0x' + (a >>> 0).toString(16).padStart(8, '0') + ' not ported'); };


  const PART = 0x009824d0, FREE = 0x00a3ff52, SERVER = 0x00d0d321, REPLAY = 0x005ac750, START = 0x008e01d0, INCIDENTS = 0x005b0ac0;

  // 008d69a0, 008d6930 (a match; a side, a tick; ret 8): ax: how many changes
  // that side asked for from that tick on; the same, and they are taken out
  def(0x008d69a0, 2, 'u32', (R, t, side, from) => {
    const m = R.m, E = R.sp, L = u32(u32(t) + 0x4276c);
    save(R, E, 'ebx');
    if (i8(side) < 0 || i8(side) > 1) return 0;                             // untested
    save(R, u32(E - 4), 'ebp', 'esi');
    let n = 0, i = i16(m.u16(u32(L + 8)) - 1);
    if (i < 0) return 0;
    save(R, u32(E - 0xc), 'edi');
    const r = regs(R, { ebx: lo(R.regs ? R.regs.ebx : 0, side), ebp: 0, edi: L }), c = caller(R, u32(E - 0x10), r);
    for (; i >= 0; i--) {
      r.esi = i;
      const x = c.X(L, 0x24, i);
      if (x === 0) continue;                                                // untested
      if (m.i32(u32(x + 8)) < i32(from)) break;
      if (m.i8(u32(x + 0xc)) === i8(side)) r.ebp = ++n;
    }
    return n;
  }, { mask: 0xffff });
  def(0x008d6930, 2, 'u32', (R, t, side, from) => {
    const m = R.m, E = R.sp, L = u32(u32(t) + 0x4276c);
    save(R, E, 'ebp', 'esi');
    let n = 0, i = i16(m.u16(u32(L + 8)) - 1);
    if (i <= -1) return 0;
    save(R, u32(E - 8), 'ebx', 'edi');
    const r = regs(R, { ebx: from, ebp: 0, edi: L }), c = caller(R, u32(E - 0x10), r);
    for (; i > -1; i--) {
      r.esi = i;
      const x = c.X(L, 0x24, i);
      if (x === 0) continue;                                                // untested
      if (m.i32(u32(x + 8)) < i32(from)) break;
      if (m.i8(u32(x + 0xc)) !== i8(side)) continue;
      c.X(L, 0x10, i, 1, 1);
      r.ebp = ++n;
    }
    return n;
  }, { mask: 0xffff });

  // 005ad140 (a session): its next stop after the tick it is at
  def(0x005ad140, 0, null, (R, t) => {
    const m = R.m, E = R.sp, AT = u32(u32(t) + 0x70);
    t = u32(t);
    save(R, u32(E - 8), 'esi');
    const c = caller(R, u32(E - 0xc), regs(R, { esi: t })), l = m.u32(u32(t + 0x48));
    for (m.w32(AT, 0); m.i32(AT) < m.i32(u32(l + 8)); m.w32(AT, m.u32(AT) + 1)) {
      c.X(l, 0x24, u32(E - 8), m.u32(AT));
      if (m.i32(u32(E - 8)) > m.i32(u32(t + 0x64))) return;
    }
  });

  // 005ace20 (a session): the match as it is now told to each who watches
  def(0x005ace20, 0, null, (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi', 'edi');
    caller(R, u32(E - 0xc), regs(R, { esi: t })).A(PART, null, m.u8(SERVER));
    if (m.i16(u32(m.u32(u32(t + 0x3c)) + 8)) > 0) no(0x005ace45);
  });

  // 00594ea0 (who watches; whether he is ready, their count; ret 8)
  def(0x00594ea0, 2, null, (R, t, ready, count) => {                        // untested
    const m = R.m, at = u32(u32(t) + 0x1e), v = u32(ready) & 0xff;
    if (m.u8(at) === v) return;
    m.w8(at, v);
    m.w32(u32(count), m.u32(u32(count)) + (v !== 0 ? 1 : -1));
  });

  // 005b1590 (a session; one of those who watch or 0, 1: go on, 2: hold; ret
  // 8)
  def(0x005b1590, 2, null, (R, t, who, what) => {
    const m = R.m, E = R.sp, STATE = u32(u32(t) + 0x5c);
    t = u32(t); who = u32(who);
    save(R, E, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 4), r);
    const l = m.u32(u32(t + 0x3c)), size = () => m.i16(u32(l + 8));
    if (m.u32(STATE) === 5) return;
    if (who === 0) { if (m.u32(STATE) === 4) return; } else m.w32(u32(who + 0x20), what);
    if (u32(what) === 2) { h('hold'); m.w32(STATE, 3); } else {
      save(R, u32(E - 4), 'ebp', 'edi');
      c.esp = u32(E - 0xc);
      let n = r.ebp = 0;
      for (let i = r.edi = 0; i16(i) < size(); r.edi = ++i) {               // untested
        if (m.u32(u32(c.X(l, 0x24, i) + 0x20)) === 1 && m.u8(u32(c.X(l, 0x24, i) + 0x1d)) !== 0) r.ebp = ++n;
      }
      const all = m.u32(u32(t + 0x68));
      if (all !== 0 ? n === all : u32(what) === 1) { h('go'); m.w32(STATE, 4); m.w8(u32(t + 0x84), 0); }
      c.esp = u32(E - 4);
      r.ebp = R.regs ? R.regs.ebp : 0; r.edi = R.regs ? R.regs.edi : 0;
    }
    c.A(0x005acd40, t, m.u8(u32(t + 0xa0)));
    if (m.u32(STATE) === 4) m.w8(u32(t + 0xa0), 0);
    if (m.i32(u32(t + 0x60)) === size()) c.A(0x005b0d00, t, 1, 0);
  });

  // ---- the records of a change -----------------------------------------------------
  // +4 the kind (2 a player's instructions, 3 the team's, 4 a substitution, 5
  // the roles, 6 a man off), +8 the tick, +0xc the side, then what it is

  // 005be4f0 (one of the roles made)
  def(0x005be4f0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a5fca8);
    m.w32(u32(E - 0x10), t);
    save(R, u32(E - 0x10), 'esi');
    m.w8(u32(t + 4), 5); m.w32(u32(t + 8), NONE); m.w8(u32(t + 0xc), 0xff);
    m.w32(u32(E - 4), 0);
    m.w32(t, 0x00beb820);
    caller(R, u32(E - 0x14), regs(R, { esi: t })).A(0x008c06e0, u32(t + 0x10));
    done();
    return t;
  });
  def(0x005be570, 0, null, (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a5fca8);
    m.w32(u32(E - 0x10), t);
    save(R, u32(E - 0x10), 'esi');
    m.w32(t, 0x00beb820);
    m.w32(u32(E - 4), 0);
    caller(R, u32(E - 0x14), regs(R, { esi: t })).A(0x0041b9e0, u32(t + 0x10));
    m.w32(t, 0x00beb514);
    done();
  });
  // 005be570 (that one), 005bc880, 005bc8b0, 005bc8e0: taken down; 005be550,
  // 005bc7e0, 005bc860, 005bc890, 005bc8c0 (vf 0): and its memory given back
  // when asked
  for (const [addr, o] of [[0x005bc880, 0x12], [0x005bc8b0, 0x10], [0x005bc8e0, 0]]) {
    def(addr, 0, null, (R, t) => { if (o) R.m.w32(u32(t + o), 0x00ab534c); R.m.w32(t, 0x00beb514); });
  }
  for (const [addr, gone] of [[0x005bc7e0, 0], [0x005bc860, 0x005bc880], [0x005bc890, 0x005bc8b0], [0x005bc8c0, 0x005bc8e0], [0x005be550, 0x005be570]]) {
    def(addr, 1, 'u32', (R, t, flag) => {
      t = u32(t);
      save(R, R.sp, 'esi');
      const c = caller(R, u32(R.sp - 4), regs(R, { esi: t }));
      if (gone) c.A(gone, t); else R.m.w32(t, 0x00beb514);
      if (u32(flag) & 1) c.A(0x009740b0, null, t);
      return t;
    });
  }
  // 0095cb40 (the head of a record; another's or 0; ret 4): taken from it
  def(0x0095cb40, 1, null, (R, t, from) => {
    const m = R.m;
    if (from === 0) return;                                                 // untested
    m.w8(u32(t + 4), m.u8(u32(from + 4))); m.w32(u32(t + 8), m.u32(u32(from + 8))); m.w8(u32(t + 0xc), m.u8(u32(from + 0xc)));
  });
  // vf 8 (a stream; ret 4): the rest of one read, its head is
  def(0x0095cbd0, 1, 'u8', (R, t, s) => {                                    // a player's instructions
    save(R, R.sp, 'esi', 'edi');
    const c = caller(R, u32(R.sp - 8), regs(R, { esi: t, edi: s }));
    return c.a(0x009741a0, s, u32(t + 0x10)) !== 0 && c.x(u32(t + 0x12), 8, s) !== 0 ? 1 : 0;
  });
  def(0x0095cc10, 1, 'u8', (R, t, s) => caller(R, u32(R.sp + 8), regs(R, {})).x(u32(t + 0x10), 8, s));    // the team's, the roles
  def(0x0095cc90, 1, 'u8', (R, t, s) => {                                    // a substitution
    save(R, R.sp, 'esi', 'edi');
    const c = caller(R, u32(R.sp - 8), regs(R, { esi: t, edi: s }));
    return c.a(0x009741a0, s, u32(t + 0x10)) !== 0 && c.a(0x009741a0, s, u32(t + 0x11)) !== 0 ? 1 : 0;
  });
  def(0x0095cd30, 1, 'u8', (R, t, s) => caller(R, R.sp, regs(R, {})).a(0x009741a0, s, u32(t + 0x10)));    // a man off

  // 008df590 (a match; a list of change records, the tick they are for; ret
  // 8): that side's records from there on out, these in. The list is left
  // empty, the records are the match's
  def(0x008df590, 2, null, (R, t, list, from) => {
    const m = R.m, E = R.sp, L = u32(u32(t) + 0x4276c);
    t = u32(t); list = u32(list);
    save(R, E, 'ebx', 'esi');
    if (list === 0 || m.i16(u32(list + 8)) === 0) return;                   // untested
    save(R, u32(E - 8), 'edi');
    const r = regs(R, { ebx: t, esi: list }), c = caller(R, u32(E - 0xc), r);
    const side = m.u8(u32(c.X(list, 0x24, 0) + 0xc));
    c.A(0x008d6930, t, side, from);
    r.edi = 0;
    if (m.i16(u32(list + 8)) > 0) {
      r.ebx = L;
      save(R, u32(E - 0xc), 'ebp');
      const vt = m.u32(L);
      c.esp = u32(E - 0x10);
      r.ebp = vt;
      for (let i = 0; i < m.i16(u32(list + 8)); r.edi = ++i) c.X(L, 4, c.X(list, 0x24, i));
      c.esp = u32(E - 0xc);
      r.ebp = R.regs ? R.regs.ebp : 0;
    }
    c.X(list, 0x18, 0, 1);
  });

  // a match's session with its match read again from its stream: the match put
  // back into the stream, started, played to its end; the stops and the
  // cursors from the tick watched
  function again(c, m, t) {
    const F = u32(t + 0xc), MT = u32(t + 8), NOW = u32(t + 0x64);
    m.w32(u32(F + 0x20), 0); m.w32(u32(F + 0x1c), 0);
    m.w32(u32(F + 4), c.A(0x00983b80, F));
    c.X(m.u32(MT), 4, F);
    c.A(START, m.u32(MT), 0, 1);
    c.A(INCIDENTS, t, m.u32(NOW));
    c.A(0x005ad010, t, 2);
    c.A(0x005ad140, t);
    c.A(0x005ace20, t);
  }

  // 005b11e0 (a session; a list of change records; ret 4): one side's changes
  // taken into the match from the tick watched
  def(0x005b11e0, 1, null, (R, t, list) => {
    const m = R.m, E = R.sp, MT = u32(u32(t) + 8);
    t = u32(t); list = u32(list);
    save(R, E, 'esi');
    if (m.u32(MT) === 0 || m.u32(u32(t + 0x5c)) === 5) return;              // untested
    save(R, u32(E - 4), 'edi');
    if (list === 0 || m.i16(u32(list + 8)) === 0) return;                   // untested
    const r = regs(R, { esi: t, edi: list }), c = caller(R, u32(E - 8), r);
    c.X(m.u32(MT), 0, 1);
    m.w32(MT, c.A(REPLAY, t));
    c.A(0x008df590, m.u32(MT), list, m.u32(u32(t + 0x64)));
    r.edi = u32(t + 0xc);
    again(c, m, t);
  });

  // 005b1040 (a session; a club, who asks; ret 8): his changes to its
  // tactics taken into the match from the tick watched
  def(0x005b1040, 2, null, (R, t, club, who) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20), SRV = 0x00d512bc, ONCE = 0x00d512c0;
    t = u32(t); club = u32(club); who = u32(who);
    const done = seh(R, E, 0x00a5eb4e);
    save(R, u32(E - 0x10), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: 0, ebp: 1, esi: t }), c = caller(R, S, r);
    if (!(m.u8(ONCE) & 1)) {
      m.w32(ONCE, m.u32(ONCE) | 1);
      m.w32(u32(E - 4), 0);
      m.w32(SRV, c.A(PART, null, m.u8(SERVER)));
      m.w32(u32(E - 4), NONE);
    }
    r.edi = club;
    m.w32(u32(S + 0x10), 0);
    if (c.x(m.u32(SRV), 0x40, who, club, u32(S + 0x10)) === 0) { done(); return; }
    let mt = m.u32(u32(t + 8));
    if (mt !== 0) {
      const side = m.u32(u32(m.u32(u32(mt + 0x88)) + 0x4a8)) === club ? 0 : 1;
      const team = m.u32(u32(mt + 0x88 + 4 * side));
      if (m.u32(u32(m.u32(u32(team + 0x444)) + 0x878)) !== 1) { h('not his'); done(); return; }
      m.w8(u32(E + 8), side);
      const arg = r.edi = m.u32(u32(E + 8)), NOW = u32(t + 0x64);
      if (i16(c.A(0x008d69a0, mt, arg, m.u32(NOW))) > 0) {
        h('changed');
        c.X(mt, 0, 1);
        mt = c.A(REPLAY, t);
        m.w32(u32(t + 8), mt);
        c.A(0x008d6930, mt, arg, m.u32(NOW));
        r.edi = u32(t + 0xc);
        again(c, m, t);
      }
    }
    // his request is out of those waited for
    const l = u32(t + 0x90), size = () => m.i16(u32(t + 0x98));
    r.ebp = 0;
    if (size() > 0) {
      r.edi = l;
      let i = 0;
      while (m.u32(c.X(l, 0x24, i)) !== who) { r.ebp = ++i; if (i16(i) >= size()) break; }
      h('answered');
      c.X(l, 0x10, i, 1, 1);
    }
    done();
  });

  // 0098bb70 (cdecl; two places of a list of addresses): by the short at +4,
  // then the number at +8
  def(0x0098bb70, 2, 'u32', (R, _t, a, b) => {
    const m = R.m, x = m.u32(u32(a)), y = m.u32(u32(b)), d = m.i16(u32(x + 4)) - m.i16(u32(y + 4));
    save(R, R.sp, 'esi');
    if (d !== 0) return u32(d);
    const p = m.u32(u32(x + 8)), q = m.u32(u32(y + 8));
    return p === 0 || q === 0 ? 0 : u32(p - q);
  });

  // 00439cb0 (the world's message list; an address's number; ret 4): the
  // one who is there, 0 for none. 00439f60 (the same; and a club; ret 8): his
  // manager's record when he has that club and is not away. 00429910 (the
  // server's vf 0x40; the address, a club, where to; ret 0xc)
  def(0x00439cb0, 1, 'u32', (R, t, who) => {
    const m = R.m, E = R.sp, KEY = u32(E - 0x34), x = u32(E - 0x30), F = u32(E - 0x10);
    t = u32(t);
    m.w32(KEY, x);
    save(R, u32(E - 0x34), 'esi');
    m.w32(u32(x + 8), m.u32(u32(who + 8)));
    m.w32(u32(x + 0x1c), 0x00add64c); m.w32(F, 0); m.w8(u32(E - 0xc), 0);
    m.w16(u32(x + 4), m.u16(u32(who + 4)));
    const c = caller(R, u32(E - 0x38), regs(R, { esi: m.u16(u32(who + 4)) })), list = m.u32(u32(t + 0xd0));
    const p = list === 0 ? 0 : c.A(0x00a400a6, null, KEY, list, m.u32(u32(t + 0xd4)), 4, 0x0098bb70);
    const got = p !== 0 ? m.u32(p) : 0;
    m.w32(u32(x + 0x1c), 0x00add64c);
    if (m.u32(F) !== 0) c.A(FREE, null, m.u32(F));                          // untested
    return got;
  });
  def(0x00439f60, 2, 'u32', (R, t, who, club) => {
    const m = R.m, E = R.sp;
    save(R, E, 'ebp');
    const r = regs(R, {}), c = caller(R, u32(E - 4), r), man = r.ebp = c.A(0x00439cb0, t, who);
    if (man === 0) return 0;
    save(R, u32(E - 4), 'ebx', 'esi', 'edi');
    c.esp = u32(E - 0x10);
    m.w8(u32(E + 4), 0);
    if (m.i8(u32(man + 0x24)) <= 0) return 0;                               // untested
    r.ebx = club; r.edi = u32(man + 0x1c);
    for (let i = 0; i < m.i8(u32(man + 0x24)); m.w8(u32(E + 4), ++i)) {
      const x = r.esi = c.X(u32(man + 0x1c), 0x24, m.u32(u32(E + 4)));
      if (c.A(0x0074f5b0, club, 1) === x && m.u8(u32(x + 0xa2)) === 0 && m.i16(u32(x + 0xa0)) === -2) return x;
    }
    return 0;
  });
  def(0x00429910, 3, 'u8', (R, _t, who, club, out) => {
    const m = R.m, E = R.sp, ONCE = 0x00d4a368, KEPT = 0x00d4a364;
    const done = seh(R, E, 0x00a4227e), c = caller(R, u32(E - 0xc), regs(R, {}));
    if ((m.u8(ONCE) & 1) === 0) {
      m.w32(ONCE, m.u32(ONCE) | 1);
      m.w32(u32(E - 4), 0);
      m.w32(KEPT, c.A(PART, null, m.u8(0x00d0d309)));
      m.w32(u32(E - 4), NONE);
    }
    const x = c.A(0x00439f60, m.u32(KEPT), who, club);
    m.w32(u32(out), x);
    done();
    return x !== 0 ? 1 : 0;
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node) module.exports = api;
  else root.CMGameDayWa4 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
