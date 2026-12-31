// W2C: the player's line-up checked against a match (00530a70): how many he
// has picked, whom he may not use and why (0052f530), his captain, his set
// pieces, the competition's own rules. Ported from cm0304.exe 4.1.5 by the
// disassembly (docs/game-w2c.md, section 29).
//
// The report: +0 players in the eleven, +1 on the bench, +2 outside the
// squad; +4 the captain's place, +8 the captain; +0x18 the bench's places,
// +0x19 how many keep to a rule of the club's division (0052f0b0), +0x1a a
// goalkeeper is there; a list every 0x10 from +0x1c: away with their
// nation, on loan elsewhere, ineligible, banned, injured, without a permit,
// set piece takers who do not start, in another match today, in the other
// side's squad, cup-tied, absent, the nations of the first, the injuries,
// doubtful, their injuries, debutants; +0x11c, +0x124 the competition's
// rules; +0x128 the club.
//
// Conventions as in game-day-yr1.js; blocks no call has run are marked
// untested.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const S08 = node ? require('./game-day-s08.js') : root.CMGameDayS08;
  const { u32, i32, i16, i8, lo, caller, regs, seh, save, NONE } = S08.HELP;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }
  const HIT = new Set();
  const h = k => { HIT.add(k); };

  const NEW = 0x009740c0, DELETE = 0x009740b0, FREE = 0x00a3ff52, TODAY = 0x00d54f98, PEOPLE_DB = 0x00d54ec8, PEOPLE = 0x00d54efc;
  const MATCH_DAY_LINEUPS = 0x006a6000, PICK = 0x006a7490, TACTIC = 0x006a6b20, PERSON = 0x00722050, PLAYER = 0x007220f0;
  // the person inside a player's or a staff member's record
  const inner = (m, p) => u32(p + m.u32(u32(m.u32(u32(p + 4)) + 4)) + 4);

  // 0052e590, 0052e690: the list the competition's rules are filled from
  // taken down (as in game-day-wa1.js)
  function listGone(addr, handler, vt, base) {
    def(addr, 0, null, (R, t) => {
      const m = R.m, E = R.sp, A = u32(u32(t) + 4), N = u32(u32(t) + 8);
      t = u32(t);
      const done = seh(R, E, handler);
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), 'ebp', 'esi');
      const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x18), r), edi = r.edi, ebx = r.ebx;
      m.w32(t, vt);
      r.ebp = 0;
      m.w32(u32(E - 4), 0);
      if (m.u32(A) !== 0) {
        save(R, u32(E - 0x18), 'edi');
        c.esp = u32(E - 0x1c);
        r.edi = 0;
        if (m.i16(N) > 0) {
          save(R, u32(E - 0x1c), 'ebx');
          c.esp = u32(E - 0x20);
          for (let i = 0; i < m.i16(N); r.edi = ++i) {
            r.ebx = u32(4 * i);
            c.X(t, 0x28, u32(m.u32(A) + 4 * i));
            m.w32(u32(m.u32(A) + 4 * i), 0);
          }
        }
        c.esp = u32(E - 0x18);
        r.edi = edi; r.ebx = ebx;
        if (m.u32(A) !== 0) { c.A(FREE, null, m.u32(A)); m.w32(A, 0); }
      }
      m.w16(N, 0); m.w16(u32(t + 0xc), 0);
      m.w32(u32(E - 4), NONE);
      c.A(base, t);
      done();
    });
  }
  listGone(0x0052e690, 0x00a57878, 0x00afc60c, 0x0052e590);
  listGone(0x0052e590, 0x00a57858, 0x00afc5dc, 0x0052e390);

  // 00500a50 (a report made)
  def(0x00500a50, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a546d9);
    m.w32(u32(E - 0x10), t);
    save(R, u32(E - 0x10), 'esi');
    m.w32(u32(E - 4), 0);
    for (let o = 0x1c; o <= 0x10c; o += 0x10) {
      m.w32(u32(t + o), o === 0xcc ? 0x00af7538 : o === 0xdc || o === 0xfc ? 0x00af783c : 0x00af1238);
      m.w32(u32(t + o + 4), 0); m.w8(u32(t + o + 8), 0); m.w8(u32(t + o + 0xc), 0);
    }
    m.w32(u32(t + 0x11c), 0); m.w8(u32(t + 0x120), 0); m.w32(u32(t + 0x124), 0);
    m.w8(u32(E - 4), 0x10);
    caller(R, u32(E - 0x14), regs(R, { esi: t })).A(0x00434ad0, t);
    done();
    return t;
  });

  // 0045bc30 (a list of pointers; an item, its place; ret 8): put in there;
  // the place
  def(0x0045bc30, 2, 'u32', (R, t, x, at) => {
    const m = R.m, E = R.sp, A = u32(u32(t) + 4), N = u32(u32(t) + 8);
    save(R, E, 'ebx', 'esi', 'edi');
    const old = m.u32(A), size = u32(4 * i16(m.i16(N) + 1));
    const p = caller(R, u32(E - 0xc), regs(R, { ebx: old, esi: size, edi: t })).A(0x00a3ff4c, null, old, size);
    if (p === 0 && size !== 0) throw new Error('0x00973fe0 not ported');     // out of memory
    m.w32(A, p);
    for (let i = m.i16(N); i > i16(at); i--) m.w32(u32(p + 4 * i), m.u32(u32(p + 4 * i - 4)));
    m.w32(u32(p + 4 * i16(at)), x);
    m.w16(N, m.i16(N) + 1);
    return u32(at);
  });

  // 0052e650 (the rules' list; a place of it; ret 4): what is there given back
  def(0x0052e650, 1, null, (R, _t, at) => {
    const m = R.m, E = R.sp, x = m.u32(u32(at));
    save(R, E, 'esi', 'edi');
    if (x === 0) return;
    const c = caller(R, u32(E - 8), regs(R, { esi: x, edi: at }));
    if (m.u32(x) !== 0) { c.A(FREE, null, m.u32(x)); m.w32(x, 0); }
    c.A(DELETE, null, x);
    m.w32(u32(at), 0);
  });

  // 0075f050 (a player, by the part at +0xb0; a club; ret 4): the last of his
  // entries of kind 0xb or 0xc for that club, 0xff for none
  def(0x0075f050, 1, 'u8', (R, t, club) => {
    const m = R.m, E = R.sp, x = u32(t - 0xb0);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x10), r), him = () => u32(x + m.u32(u32(m.u32(x) + 4)));
    let i = i8(c.X(him(), 0xa8) - 1);
    r.ebx = lo(r.ebx, i); m.w8(u32(E - 4), i);
    if (i >= 0) r.edi = club;
    for (; i >= 0; i--, r.ebx = lo(r.ebx, i), m.w8(u32(E - 4), i)) {
      const e = c.X(him(), 0xa4, m.u32(u32(E - 4))), kind = m.u8(e);
      if ((kind === 0xb || kind === 0xc) && m.u32(u32(e + 4)) === u32(club)) return i & 0xff;
    }
    return 0xff;
  });

  // 00434ac0: the same as 004349a0
  def(0x00434ac0, 0, null, (R, t) => { caller(R, u32(R.sp + 4), regs(R, {})).A(0x004349a0, t); });

  // 00434ad0 (a report): emptied
  def(0x00434ad0, 0, null, (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi', 'edi');
    const rules = m.u32(u32(t + 0x124));
    const c = caller(R, u32(E - 0xc), regs(R, { ebx: 0, esi: t, edi: rules }));
    for (const o of [2, 1, 0, 0x18, 0x19, 0x1a]) m.w8(u32(t + o), 0);
    m.w32(u32(t + 8), 0); m.w32(u32(t + 4), NONE); m.w32(u32(t + 0x10), 0); m.w32(u32(t + 0x14), 0);
    if (rules !== 0) { c.A(0x00434ac0, rules); c.A(DELETE, null, rules); }
    m.w32(u32(t + 0x124), 0);
    c.under([0], () => c.A(0x00774ca0, u32(t + 0x11c), 0));
    for (const o of [0x1c, 0x2c, 0x3c, 0x4c, 0x5c, 0x8c, 0x9c, 0xac, 0xbc, 0x6c, 0x7c, 0xcc, 0xdc, 0xec, 0xfc, 0x10c]) c.X(u32(t + o), 0x18, 1, 1);
  });

  // 0041ba30 (a manager's tactics; a club or 0: his own, his nation's; ret 4):
  // the one he uses
  def(0x0041ba30, 1, 'u32', (R, t, club) => {
    const m = R.m, E = R.sp, MAN = u32(u32(t) + 0x14);
    t = u32(t); club = u32(club);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: t }));
    if (m.u32(MAN) === 0) return 0;                                         // untested
    if (club === 0) club = c.X(inner(m, m.u32(MAN)), 0x90);
    if (club === 0) { h('1ba5b'); club = c.X(inner(m, m.u32(MAN)), 0x84); }  // untested
    if (club === 0) return 0;
    const l = u32(t + 0x18), i = c.A(0x0041b7c0, t, club);
    return c.A(0x0041bc30, t, c.X(l, 0x24, i));
  });

  // 006a7520 (the tactics of a match day; a club, a manager's number; ret 8):
  // the best of the eleven as a captain when none is named
  def(0x006a7520, 2, 'u32', (R, t, club, who) => {
    const m = R.m, E = R.sp, BEST = u32(E + 8), PLACE = u32(E + 4);
    save(R, u32(E - 4), 'ebx');
    club = u32(club);
    if (club === 0) return 0;                                               // untested
    const r = regs(R, { ebx: 0 }), c = caller(R, u32(E - 8), r);
    const y = c.A(TACTIC, t, club, who);
    m.w32(u32(E - 4), y);
    if (y === 0) return 0;                                                  // untested
    save(R, u32(E - 8), 'ebp', 'esi', 'edi');
    c.esp = u32(E - 0x14);
    m.w32(BEST, 0); m.w8(PLACE, 0);
    const half = x => (i32(x) / 2) | 0;
    let top = 0;
    for (let k = 0; k < 0x17; m.w8(PLACE, ++k)) {
      const id = c.A(0x008c5140, y, m.u32(PLACE));
      if (id === NONE) continue;
      const L = m.u32(PEOPLE);
      let p = 0;
      if (i32(id) < m.i32(u32(L + 0x14))) p = c.X(u32(L + 0xc), 0x24, id);
      else if (i32(id) < m.i32(u32(m.u32(L) + 8))) p = c.X(m.u32(L), 0x24, id);
      r.ebp = p;
      if (p === 0) continue;
      const x = r.esi = c.A(PERSON, p);
      if (x === 0) continue;
      let sum = half(i8(c.X(x, 0x108)));
      r.edi = u32(sum);
      sum += (i8(c.X(inner(m, x), 0x170)) / 4) | 0;
      r.edi = u32(sum);
      sum += half(i8(c.X(inner(m, x), 0x174)));
      r.edi = u32(sum);
      sum += half(i8(c.X(inner(m, x), 0x17c)));
      r.edi = u32(sum);
      if (sum > top && k < 0xb) { top = r.ebx = sum; m.w32(BEST, p); }
    }
    const best = m.u32(BEST);
    c.esp = u32(E - 8);
    return best === 0 ? 0 : c.A(PLAYER, best);
  });

  // 006a74e0 (the same; ret 8): the captain's place, -1 for none
  def(0x006a74e0, 2, 'u8', (R, t, club, who) => {
    const m = R.m, E = R.sp;
    club = u32(club);
    if (club === 0) return 0xff;                                            // untested
    save(R, E, 'esi');
    const r = regs(R, {}), c = caller(R, u32(E - 4), r);
    const y = r.esi = c.A(TACTIC, t, club, who);
    if (y === 0) return 0xff;                                               // untested
    c.A(0x008c5370, y);
    return c.A(0x008c4fc0, y, m.u32(u32(y + 0xc4))) & 0xff;
  });

  // 006a7660 (the same; a club, a role, a place in it, a manager's number;
  // ret 0x10): who has it
  def(0x006a7660, 4, 'u32', (R, t, club, role, k, who) => {
    const E = R.sp;
    club = u32(club);
    if (club === 0) return 0;                                               // untested
    save(R, E, 'ebx');
    if (i8(role) < 0 || i8(role) >= 8) return 0;                            // untested
    save(R, u32(E - 4), 'esi');
    if (i16(k) < 0) return 0;                                               // untested
    const c = caller(R, u32(E - 8), regs(R, { ebx: role, esi: k }));
    const y = c.A(TACTIC, t, club, who);
    if (y === 0) return 0;                                                  // untested
    const p = c.A(0x004047b0, PEOPLE_DB, c.A(0x008be720, u32(y + 0x60), role, k));
    return p === 0 ? 0 : c.A(PLAYER, p);
  });

  // 006a76d0 (the same without the place; ret 0xc): ax: how many have it
  def(0x006a76d0, 3, 'u32', (R, t, club, role, who) => {
    const E = R.sp;
    club = u32(club);
    if (club === 0) return 0xffff;                                          // untested
    save(R, E, 'ebx');
    if (i8(role) < 0 || i8(role) >= 8) return 0xffff;                       // untested
    const c = caller(R, u32(E - 4), regs(R, { ebx: role })), y = c.A(TACTIC, t, club, who);
    return y === 0 ? 0 : c.A(0x008be860, u32(y + 0x60), role);
  }, { mask: 0xffff });

  // 006a6c00 (the same; a club, a player or 0, a manager's number; ret 0xc):
  // made the captain, first of role 7
  def(0x006a6c00, 3, 'u8', (R, t, club, player, who) => {
    const m = R.m, c = caller(R, R.sp, regs(R, {}));
    club = u32(club); player = u32(player);
    const y = club === 0 ? 0 : c.A(TACTIC, t, club, who);
    if (y === 0) return 0;                                                  // untested
    if (player === 0) { m.w32(u32(y + 0xc4), NONE); return 1; }             // untested
    const id = m.u32(u32(inner(m, player) + 8));
    m.w32(u32(y + 0xc4), id);
    c.A(0x008be760, u32(y + 0x60), 7, NONE, id, 1);
    return 1;
  });

  // 008be760 (the roles of a line-up; a role, a place or -1: the end, a
  // player, whether once only; ret 0x10): the role given to him
  def(0x008be760, 4, 'u8', (R, t, role, k, id, once) => {
    const m = R.m, E = R.sp, n = i8(role);
    t = u32(t);
    if (n < 0 || n >= 8) return 0;                                          // untested
    const row = u32(t + 12 * n), l = u32(row + 4), N = u32(row + 0xc);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: k, ebp: id, esi: l, edi: row }), c = caller(R, u32(E - 0x10), r);
    let at;
    if (i16(k) >= 0 && i16(k) < m.i16(N)) { h('be792'); at = c.X(l, 8, id, k); } else at = c.X(l, 4, id);
    m.w32(u32(E + 4), at);
    if ((at & 0xffff) === 0xffff || (u32(once) & 0xff) === 0) return 1;     // untested
    r.ebx = 0;
    for (let i = 0; i16(i) < m.i16(N); r.ebx = ++i) {
      if (c.X(l, 0x24, i) === u32(id) && i16(i) !== i16(m.u16(u32(E + 4)))) { h('be7fb'); c.X(l, 0x10, i, 1, 1); break; }
    }
    return 1;
  });

  // 008bccb0 (cdecl; a position's bits, where its line and its side go)
  def(0x008bccb0, 3, null, (R, _t, bits, line, side) => {
    const m = R.m, b = u32(bits), first = [1, 2, 4, 8, 0x10, 0x20].find(x => b & x);
    if (first === undefined) save(R, R.sp, 'esi');
    m.w16(u32(line), first !== undefined ? first : b & 0x40);
    m.w16(u32(side), b & 0x80 ? 0x80 : b & 0x100 ? 0x100 : (b & 0x200) || (b & 1) ? 0x200 : b & 0x400 ? 0x400 : b & 0x800);
  });

  // 008bed90 (a tactic; a position's bits; ret 4): the first place of the
  // eleven that has it, -1 for none
  def(0x008bed90, 1, 'u8', (R, t, bits) => {
    const m = R.m, E = R.sp;
    t = u32(t); bits = u32(bits);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    const c = caller(R, u32(E - 0x14), regs(R, { esi: t }));
    // the line's word is written over the argument, the side's below the frame
    c.under([], () => c.A(0x008bccb0, null, bits, u32(E + 4), u32(E - 4)));
    const line = m.u16(u32(E + 4)), side = m.u16(u32(E - 4));
    for (let k = 0; k < 0xb; k++) {
      const w = m.u16(u32(t + 0x52 * k + 0x64));
      if ((line & 1) && (w & 1)) return k;
      if ((w & side) !== 0 && (w & line) !== 0) return k;
    }
    return 0xff;
  });

  // ---- one player -----------------------------------------------------------------------

  // 0052f530 (cdecl; a player, the club, the match, a report, whether the
  // match is only ahead (more is told), 0 or what his fitness is asked with,
  // his place): put in the list of the report that says why he cannot play
  def(0x0052f530, 7, null, (R, _t, p, club, match, report, ahead, asked, place) => {
    const m = R.m, E = R.sp;
    [p, club, match, report, asked] = [p, club, match, report, asked].map(u32);
    ahead = u32(ahead) & 0xff;
    save(R, E, 'esi');
    const r = regs(R, { esi: p }), c = caller(R, u32(E - 4), r), x = inner(m, p);
    if (c.x(x, 0x144) !== 0) return;
    save(R, u32(E - 4), 'ebp', 'edi');
    c.esp = u32(E - 0xc);
    r.ebp = asked; r.edi = club;
    const to = (o, y) => c.X(u32(report + o), 4, y);
    if (c.x(p, 0x74, club, u32(match + 0x24), match, u32(E + 4), asked) === 0) {
      const why = m.i8(u32(E + 4));
      h('why:' + why);
      if (why < 1 || why > 11) return;
      if (why === 4) {
        r.edi = report;
        to(0x1c, x);
        if (ahead) { r.edi = u32(report + 0xcc); r.esi = m.u32(u32(report + 0xcc)); to(0xcc, c.X(x, 0x60)); }
      } else if (why === 6 && ahead) {
        if (c.X(p, 0x2c) === 0) return;
        r.edi = report;
        to(0x5c, x);
        r.edi = report;
        to(0xdc, m.u32(u32(c.X(p, 0x2c) + 4)));
      } else to([0, 0x6c, 0xac, 0x3c, 0, 0x4c, 0x5c, 0xbc, 0x2c, 0x8c, 0x9c, 0x3c][why], x);
      return;
    }
    save(R, u32(E - 0xc), 'ebx');
    c.esp = u32(E - 0x10);
    r.ebx = lo(r.ebx, ahead);
    if (ahead && c.x(p, 0x170) === 1 && c.X(p, 0x2c) !== 0) {
      h('doubtful');
      r.edi = report;
      to(0xec, x);
      to(0xfc, m.u32(u32(c.X(p, 0x2c) + 4)));
      return;
    }
    // a debut: of a player of the eleven, his club's first team
    if (i8(place) <= -1 || i8(place) >= 0xb || !ahead || m.u32(u32(club + 0x20)) !== 0 || c.A(0x0074d2e0, club) === 0) return;
    if (asked !== 0 && m.u16(asked) !== 0) return;
    if ((c.A(0x007ca920, c.A(0x007cb1f0, c.A(PERSON, x))) & 0xffff) !== 0) return;
    if (c.x(m.u32(u32(match + 4)), 0x58) !== 0) return;
    if (i32(c.A(0x00975ee0, TODAY, c.X(x, 0xa0))) >= 0x3c) return;
    h('debut');
    to(0x10c, x);
  });

  // 0052f0b0 (the line-up's data): how many of the squad his division's rule
  // counts
  def(0x0052f0b0, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp, COUNT = u32(E - 6), RULE = u32(E - 5), AT = u32(E - 4);
    t = u32(t);
    save(R, u32(E - 8), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 0x18), r);
    const day = r.ebp = c.A(MATCH_DAY_LINEUPS, null), club = m.u32(u32(t + 8));
    m.w8(COUNT, 0);
    m.w8(RULE, club !== 0 ? c.a(0x007db240, club, m.u32(u32(t + 0x10))) : 0);
    r.ebx = lo(r.ebx, 0);
    m.w8(AT, 0);
    for (let k = 0; k < 0x17; r.ebx = lo(r.ebx, ++k), m.w8(AT, k)) {
      const p = r.esi = c.A(PICK, day, club, m.u32(AT), m.u16(u32(t + 0x16)));
      if (p === 0 || k >= m.i8(u32(t + 0x15)) || m.u8(RULE) === 0) continue;
      if (i8(c.X(p, 0x78, club, 0)) >= 0 || c.x(inner(m, p), 0x144) !== 0) continue;
      h('counted');
      m.w8(COUNT, m.u8(COUNT) + 1);
    }
    return m.u8(COUNT);
  });

  // ---- the whole line-up ------------------------------------------------------------------

  // 00530a70 (the line-up's data: +8 the club, +0x15 the squad's size, +0x16
  // the manager's number; a fixture, a report; ret 8)
  def(0x00530a70, 2, 'u8', (R, t, fix, report) => {
    const m = R.m, E = R.sp, S = u32(E - 0x44), L_ = o => u32(S + o), LIST = L_(0x28);
    [t, fix, report] = [t, fix, report].map(u32);
    const done = seh(R, E, 0x00a57a76);
    save(R, u32(E - 0x34), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, S, r);
    const club = m.u32(u32(t + 8)), who = m.u16(u32(t + 0x16)), rep = o => u32(report + o);
    const day = c.A(MATCH_DAY_LINEUPS, null);
    r.edi = fix; r.ebp = day;
    m.w8(L_(0x18), m.u32(u32(fix + 0x10)) !== club ? 1 : 0);
    m.w32(L_(0x1c), day);
    const bench = c.A(0x007b2180, null, m.u8(u32(fix + 0x50)), m.u32(L_(0x18))) & 0xff;
    r.ebx = 0;
    m.w8(L_(0x13), bench);
    m.w32(L_(0x2c), 0); m.w16(L_(0x30), 0); m.w16(L_(0x34), 0);
    m.w32(LIST, 0x00afc60c);
    m.w32(u32(E - 4), 0);
    const nation = club !== 0 ? m.u32(u32(club + 0x1c)) : 0;
    const boss = nation !== 0 ? c.A(0x00753030, nation) : 0;
    const man = boss !== 0 ? c.A(0x00722090, inner(m, boss)) : 0;
    m.w32(L_(0x14), man);
    const stage = c.A(0x007fd140, fix), comp = stage !== 0 ? m.u32(u32(stage + 0x1c)) : 0;
    m.w32(L_(0x18), comp);
    if (club !== 0) c.A(0x007db240, club, m.u32(u32(fix + 4)));
    r.ebx = report;
    c.A(0x00434ad0, report);
    const his = c.A(0x006a65b0, man);
    m.w8(rep(0x1a), 0);
    if (his !== 0) {
      const y = c.A(0x0041ba30, his, 0);
      if (y !== 0 && u32(y + 0xd4) !== 0) m.w8(rep(0x1a), c.a(0x008bed90, u32(y + 0xd4), 1) !== 0xff ? 1 : 0);
    }
    m.w32(rep(0x128), m.u32(u32(fix + 0x10)));
    m.w32(rep(4), i8(c.A(0x006a74e0, day, club, who)));
    const captain = c.A(0x006a7520, day, club, who);
    m.w32(rep(8), captain !== 0 ? inner(m, captain) : 0);
    m.w8(rep(0x18), bench);
    m.w8(rep(0x19), c.a(0x0052f0b0, t));
    m.w8(L_(0x14), 0);
    for (let k = 0; k < 0x17; m.w8(L_(0x14), ++k)) {
      const arg = r.edi = m.u32(L_(0x14));
      const p = r.ebp = c.A(PICK, day, club, arg, who);
      if (p === 0) continue;
      const n = rep(k < 0xb ? 0 : k < m.i8(u32(t + 0x15)) ? 1 : 2);
      m.w8(n, m.u8(n) + 1);
      if (k >= i8(bench + 0xb)) continue;
      c.A(0x0052f530, null, p, club, fix, report, 0, 0, arg);
      if (comp === 0) continue;
      const deal = c.X(inner(m, p), 0xe4, club);
      m.w32(L_(0x20), deal);
      const v = r.edi = c.A(NEW, null, 8);
      m.w32(L_(0x24), v);
      m.w8(u32(E - 4), 1);
      if (v !== 0) {
        m.w32(v, 0); m.w8(u32(v + 4), 0);
        c.A(0x00774f30, v, p, club, comp, deal !== 0 ? m.u32(u32(deal + 0x10)) : 0);
      }
      m.w8(u32(E - 4), 0);
      if (v !== 0) c.A(0x008d6df0, LIST, v);
    }
    if (comp !== 0) {
      const all = r.edi = rep(0x11c);
      c.A(0x00774ca0, all, comp);
      c.A(0x00774d00, all, LIST);
      const l = r.edi = c.A(NEW, null, 0x10);
      m.w32(u32(E + 4), l);
      if (l !== 0) {
        m.w32(u32(l + 4), 0); m.w8(u32(l + 8), 0); m.w32(l, 0x00add4f4);
        m.w8(u32(E - 4), 3);
        c.X(l, 0x18, 1, 1);
        m.w8(u32(l + 0xc), 0);
      }
      m.w8(u32(E - 4), 0);
      m.w32(rep(0x124), l);
      if (l !== 0) c.A(0x00774b20, l, comp);
    }
    r.edi = day;
    const mine = c.A(TACTIC, day, club, who), best = m.u32(rep(8));
    if (mine !== 0 && best !== 0 && c.A(0x008c5370, mine) === 0) {
      h('captain');
      c.A(0x006a6c00, day, club, c.under([who], () => c.A(PLAYER, best)), who);
    }
    // the set piece takers who do not start
    m.w8(L_(0x14), 0);
    for (let role = 0; role < 8; m.w8(L_(0x14), ++role)) {
      if (role === 7) continue;
      r.ebp = 0; r.edi = day;
      m.w32(L_(0x18), 0);
      for (let k = 0; i16(k) < i16(c.A(0x006a76d0, day, club, m.u32(L_(0x14)), who));) {
        const p = r.edi = c.A(0x006a7660, day, club, m.u32(L_(0x14)), k, who);
        if (p !== 0) {
          const at = i8(c.A(0x006a7060, day, club, p, who));
          if (at < 0 || at > 0xa) {
            const list = rep(0x7c), size = () => m.i8(rep(0x84)), x = inner(m, p);
            m.w8(u32(E + 4), 0);
            if (size() > 0) {
              r.ebx = list;
              for (let i = 0; i < size(); m.w8(u32(E + 4), ++i)) {
                const one = c.X(list, 0x24, m.u32(u32(E + 4)));
                r.ebp = x;
                const id = c.X(one, 8);
                m.w32(L_(0x20), id);
                if (id === c.X(x, 8)) break;
              }
              r.ebx = report; r.ebp = k;
            }
            if (m.u8(u32(E + 4)) === m.u8(rep(0x84))) { h('taker'); r.edi = x; c.X(list, 4, x); }
          }
        }
        r.ebp = ++k;
        m.w32(L_(0x18), k);
        r.edi = day;
      }
    }
    m.w32(u32(E - 4), NONE);
    c.A(0x0052e690, LIST);
    done();
    return 1;
  });

  // 00402500 (vf 0x138 seen from an inner part of a person): 007ed390 of the whole
  def(0x00402500, 0, 'u32', (R, t) => caller(R, u32(R.sp + 4), regs(R, {})).A(0x007ed390, u32(t - R.m.u32(u32(t - 4)) - 0x10)));

  // ---- a player moved in the line-up ---------------------------------------------------
  // All on the tactics of a club's manager (thiscall on TACTICS_MANAGER; the
  // last argument: which of his tactics, -1 for the active one). 23 places.
  const CLUB_TACTIC = 0x006a6b20, WHERE = 0x008c4fc0, CAPTAIN = 0x008c5370;
  const place = k => i8(k) >= 0 && i8(k) < 0x17;
  const number = (m, who) => m.u32(u32(inner(m, who) + 8));
  // a place emptied or given to somebody else: its man no captain any more
  function notCaptain(m, x, slot, cap) {
    const was = m.u32(slot);
    if (was !== NONE && cap !== 0 && m.u32(u32(cap + 8)) === was) m.w32(u32(x + 0xc4), NONE);
  }

  // 006a6cb0 (club, player, place, tactic; ret 0x10): put in a place
  def(0x006a6cb0, 4, 'u8', (R, t, club, who, to, n) => {
    const m = R.m, E = R.sp;
    club = u32(club); who = u32(who);
    if (club === 0) return 0;                                                 // untested
    save(R, E, 'edi');
    if (who === 0) return 0;                                                  // untested
    save(R, u32(E - 4), 'ebx');
    if (!place(to)) return 0;
    save(R, u32(E - 8), 'esi');
    const r = regs(R, { edi: who, ebx: undefined }), c = caller(R, u32(E - 0xc), r);
    const x = r.esi = c.A(CLUB_TACTIC, t, club, n);
    if (x === 0) return 0;                                                    // untested
    const from = i8(c.a(WHERE, x, number(m, who)));
    if (from >= 0) m.w32(u32(x + 4 + 4 * from), NONE);
    const slot = u32(x + 4 + 4 * i8(to));
    notCaptain(m, x, slot, c.A(CAPTAIN, x));
    m.w32(slot, number(m, who));
    return 1;
  });
  // 006a7000 (club, two places, tactic; ret 0x10): changed over
  def(0x006a7000, 4, 'u8', (R, t, club, a, b, n) => {
    const m = R.m, E = R.sp;
    if (u32(club) === 0 || !place(a)) return 0;
    save(R, E, 'ebx');
    if (!place(b)) return 0;
    const x = caller(R, u32(E - 4), regs(R, {})).A(CLUB_TACTIC, t, club, n);
    if (x === 0) return 0;                                                    // untested
    save(R, u32(E - 4), 'esi');
    const p = u32(x + 4 + 4 * i8(a)), q = u32(x + 4 + 4 * i8(b)), was = m.u32(p);
    m.w32(p, m.u32(q)); m.w32(q, was);
    return 1;
  });
  // 006a7840 (club, two players, tactic; ret 0x10): their places changed over
  def(0x006a7840, 4, 'u8', (R, t, club, a, b, n) => {
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club); a = u32(a); b = u32(b);
    save(R, E, 'esi', 'edi');
    if (club === 0 || a === 0) return 0;                                      // untested
    save(R, u32(E - 8), 'ebp');
    if (b === 0) return 0;                                                    // untested
    save(R, u32(E - 0xc), 'ebx');
    const r = regs(R, { esi: t, edi: club, ebp: b, ebx: u32(n) }), c = caller(R, u32(E - 0x10), r);
    m.w8(u32(E + 8), c.a(0x006a7060, t, club, a, n));
    m.w8(u32(E + 4), c.a(0x006a7060, t, club, b, n));
    c.A(0x006a7000, t, club, m.u32(u32(E + 8)), m.u32(u32(E + 4)), n);
    return 1;
  });
  // 006a6f10 (club, place, tactic; ret 0xc): a place emptied
  def(0x006a6f10, 3, 'u8', (R, t, club, at, n) => {
    const m = R.m, E = R.sp;
    if (u32(club) === 0) return 0;                                            // untested
    save(R, E, 'ebx');
    if (!place(at)) return 0;
    save(R, u32(E - 4), 'esi');
    const r = regs(R, {}), c = caller(R, u32(E - 8), r), x = r.esi = c.A(CLUB_TACTIC, t, club, n);
    if (x === 0) return 0;                                                    // untested
    const cap = c.A(CAPTAIN, x), slot = u32(x + 4 + 4 * i8(at));
    if (cap !== 0 && m.u32(u32(cap + 8)) === m.u32(slot)) m.w32(u32(x + 0xc4), NONE);
    m.w32(slot, NONE);
    return 1;
  });
  // 006a78b0 (club, two people's numbers, place, tactic; ret 0x14): the first
  // put in the place, or the second taken out, or the two changed over
  def(0x006a78b0, 5, 'void', (R, t, club, a, b, at, n) => {
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club); a = i32(a); b = i32(b);
    m.w32(u32(E - 4), t);
    if (club === 0) return;
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi');
    const r = regs(R, { ebx: 0, ebp: 0, esi: u32(a) }), c = caller(R, u32(E - 0x10), r);
    const plays = p => p !== 0 && c.x(p, 0x138) !== 0;
    if (a > -1) {
      const L = m.u32(PEOPLE), N = m.i32(u32(L + 0x14)), O = m.u32(L);
      const p = r.ebx = a < N ? c.X(u32(L + 0xc), 0x24, a) : a < m.i32(u32(O + 8)) ? c.X(O, 0x24, a) : 0;
      if (!plays(p)) return;
    }
    save(R, u32(E - 0x10), 'edi');
    c.esp = u32(E - 0x14);
    r.edi = u32(b);
    if (b > -1) {
      const p = r.ebp = c.A(0x004047b0, PEOPLE_DB, b);
      if (!plays(p)) return;
    }
    const player = (p, args) => c.under(args, () => c.A(PLAYER, p));
    if (a > -1 && b < 0) c.A(0x006a6cb0, t, club, player(r.ebx, [at, n]), at, n);
    else if (a < 0 && b > -1) c.A(0x006a6d60, t, club, player(r.ebp, [n]), n);
    else if (a > -1 && b > -1) {
      const q = player(r.ebp, [n]);
      c.A(0x006a7840, t, club, player(r.ebx, [q, n]), q, n);
    }
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node) module.exports = api;
  else root.CMGameDayLin = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
