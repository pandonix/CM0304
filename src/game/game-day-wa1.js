// W2C: the player's match, the session that plays it: built when the match
// day reaches it (0061a250), its line-up read from the manager's own tactics
// (00428240), its latest scores, its lists of incidents. Ported from
// cm0304.exe 4.1.5 by the disassembly (docs/game-w2c.md, section 29).
//
// Conventions as in game-day-yr1.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; S the esp after its pushes. Labels
// h(...): the block's address. Blocks no recorded pass has run are marked
// untested.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const S08 = node ? require('./game-day-s08.js') : root.CMGameDayS08;
  const { u32, i32, i16, i8, lo, lo16, div, caller, regs, seh, f64, w64, save, NONE } = S08.HELP;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }
  const HIT = new Set();
  const h = k => { HIT.add(k); };
  const no = a => { throw new Error('0x' + (a >>> 0).toString(16).padStart(8, '0') + ' not ported'); };

  const PART = 0x009824d0, NEW = 0x009740c0, FREE = 0x00a3ff52, REALLOC = 0x00a3ff4c, GROW = 0x00401050, DELETE = 0x009740b0;
  const DAY = 0x00d54f9c, YEAR = 0x00d54f9e, DATE_VT = 0x00ab53bc, PEOPLE = 0x00d54efc, HEAP = 0x00eecc70, POOL = 0x00d4bd14;
  const PERSON = 0x00722090, MATCH_BYTES = 0xa0f90, MATCH_NEW = 0x008e9170, MATCH_START = 0x008e01d0, COPY = 0x0047a710;
  const SEED_BASE = 0x00ab534c, SEED = 0x00adb880, SEED_DAY = 0x00add728, WSTR = 0x00ab53f8, SERVER = 0x00d0d321, HUMANS = 0x00d0d309;

  // one of the game's people by its number (-1 or past the end: 0)
  function person(m, c, i) {
    if (i === NONE) return 0;
    const L = m.u32(PEOPLE);
    if (i32(i) < m.i32(u32(L + 0x14))) return c.X(u32(L + 0xc), 0x24, i);
    return i32(i) < m.i32(u32(m.u32(L) + 8)) ? c.X(m.u32(L), 0x24, i) : 0;
  }
  // a new MATCH, all 0 before its constructor
  function newMatch(R, c, slot, state) {
    const m = R.m;
    const p = c.A(NEW, null, MATCH_BYTES);
    if (p !== 0) m.fill(p, MATCH_BYTES, 0);
    m.w32(slot, p); m.w32(state, 0);
    return p;
  }

  // ---- the session of the day's match ----------------------------------------------

  // 0061a250 (the match day): a session for each of its groups
  def(0x0061a250, 0, null, (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, u32(E - 8), r);
    const s = c.A(PART, null, m.u8(SERVER));
    c.X(s, 0x2c);
    r.esi = 0;
    if (m.i16(u32(t + 0x68)) <= 0) return;
    save(R, u32(E - 8), 'ebx');
    c.esp = u32(E - 0xc);
    r.ebx = u32(t + 0x60);
    for (let i = 0; i16(i) < m.i16(u32(t + 0x68)); r.esi = ++i) {
      h('1a277');
      c.A(0x006193b0, t, c.X(r.ebx, 0x24, i));
    }
  });

  // 006193b0 (a group; ret 4): its seed drawn from the clock, its session
  // made, the managers in it joined to it; the speed and the settings it
  // starts with are the least of theirs
  def(0x006193b0, 1, null, (R, t, g) => {
    const m = R.m, E = R.sp, S = u32(E - 0x50);
    t = u32(t); g = u32(g);
    const done = seh(R, E, 0x00a67c60);
    save(R, u32(E - 0x40), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: t }), c = caller(R, S, r);
    const server = r.esi = c.A(PART, null, m.u8(SERVER));
    m.w32(u32(S + 0x2c), SEED); m.w32(u32(S + 0x30), NONE); m.w32(u32(S + 0x34), NONE);
    m.w32(u32(E - 4), 0);
    c.esp = u32(S - 4);                     // the argument above stays pushed
    const b = r.edi = c.A(0x00994c90, null) % 0x239;
    const a = c.A(0x00994c90, null) % 0x10e;
    m.w32(u32(S + 0x38), SEED_DAY); m.w32(u32(S + 0x40), b); m.w32(u32(S + 0x3c), a);
    r.ebp = a;
    m.w8(u32(E - 4), 1);
    const humans = c.A(PART, null, m.u8(HUMANS));
    c.esp = S;
    m.w32(u32(S + 0x1c), humans);
    let speed = f64(m, 0x00d23210);
    w64(m, u32(S + 0x24), speed);
    m.w32(u32(S + 0x14), 0); m.w32(u32(S + 0x18), 0);
    m.w32(u32(g + 0x24), a); m.w32(u32(g + 0x28), b);
    let least = 2;
    m.w8(u32(S + 0x13), least);
    c.A(0x00616980, t, m.u32(g));
    c.A(0x007b1d10, m.u32(g), u32(S + 0x2c));
    m.w32(u32(S + 0x20), u32(S - 0x10));
    const s = r.edi = c.X(server, 0x28, SEED, m.u32(u32(S + 0x30)), m.u32(u32(S + 0x34)), 1);
    if (s === 0) { h('197ee'); done(); return; }                            // untested
    let own = 0, others = 0;
    r.ebp = 0;
    r.ebx = 0;
    for (let i = 0; i16(i) < m.i16(u32(g + 0xc)); r.ebp = ++i) {
      const v = r.esi = c.X(u32(g + 4), 0x24, i);
      const club = () => c.A(PERSON, person(m, c, m.u32(v)));
      const now = () => c.A(0x00618570, v);
      if (club() === 0) continue;                                           // untested
      const kind = m.u8(u32(v + 4));
      if (kind === 1) {
        const x = c.A(0x00439210, humans, club());
        if (x === 0) { h('19571'); continue; }
        h('19573');
        c.A(0x005ae0d0, s, x, 1);
        if (own === 0 || f64(m, u32(now() + 0x130)) < f64(m, u32(s + 0x78))) w64(m, u32(s + 0x78), f64(m, u32(club() + 0x130)));
        if (own === 0 || m.i8(u32(now() + 0x128)) < m.i8(u32(s + 0x80))) m.w8(u32(s + 0x80), m.u8(u32(club() + 0x128)));
        if (own === 0 || m.i8(u32(now() + 0x138)) < m.i8(u32(s + 0x81))) m.w8(u32(s + 0x81), m.u8(u32(club() + 0x138)));
        r.ebx = ++own;
      } else if (kind === 2) {                                              // untested
        h('1969c');
        const first = others === 0;
        if (first || f64(m, u32(now() + 0x130)) < speed) { speed = f64(m, u32(club() + 0x130)); w64(m, u32(S + 0x24), speed); }
        if (first || m.i8(u32(now() + 0x128)) < i8(least)) { least = m.u8(u32(club() + 0x128)); m.w8(u32(S + 0x13), least); }
        if (first || m.i8(u32(now() + 0x138)) < m.i8(u32(s + 0x81))) m.w8(u32(s + 0x81), m.u8(u32(club() + 0x138)));
        m.w32(u32(S + 0x14), ++others);
      }
    }
    if (own === 0 && others !== 0) { h('197d5'); w64(m, u32(s + 0x78), speed); m.w8(u32(s + 0x80), least); }  // untested
    m.w8(u32(g + 0x14), 1);
    done();
  });

  // 00616890 (a club, a person, a fixture; ret 0xc; no this): al 1: his
  // first team is that club and he does not watch this fixture's competition
  // from outside
  def(0x00616890, 3, 'u8', (R, _t, club, x, f) => {
    const m = R.m, E = R.sp;
    club = u32(club); x = u32(x); f = u32(f);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: x }), c = caller(R, u32(E - 8), r);
    if (c.A(0x0074f5b0, x, 1) !== club || club === 0) { h('168e1'); return 0; }
    r.esi = club;
    if (f === 0 || m.u32(u32(f + 4)) === 0) return 1;
    if (c.x(m.u32(u32(f + 4)), 0x58) === 0) return 1;
    h('168c3');                                                             // untested
    const e = c.A(0x007703c0, u32(club + 0xd8), x);
    return e === 0 || m.u8(u32(e + 1)) === 0 ? 1 : 0;
  });

  // 006176d0 (thiscall on a group; a manager; ret 4): his entry in it, or 0
  def(0x006176d0, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    save(R, E, 'ebx', 'ebp');
    if (x === 0) return 0;                                                  // untested
    save(R, u32(E - 8), 'esi', 'edi');
    const r = regs(R, { ebx: x, ebp: t, esi: 0, edi: u32(t + 4) }), c = caller(R, u32(E - 0x10), r);
    for (let i = 0; i16(i) < m.i16(u32(t + 0xc)); r.esi = ++i) {
      const e = c.X(u32(t + 4), 0x24, i);
      if (m.u32(e) === m.u32(u32(m.u32(u32(m.u32(u32(x + 4)) + 4)) + x + 0xc))) { h('1770f'); return e; }
    }
    return 0;
  });

  // 00618320 (thiscall on the match day; a fixture's date and number; ret
  // 4): the MATCH of the group that plays it: read from the archive when
  // nobody there plays himself, else built (008e97c0)
  def(0x00618320, 1, 'u32', (R, t, f) => {
    const m = R.m, E = R.sp, S = u32(E - 0x12e4);
    t = u32(t); f = u32(f);
    const done = seh(R, E, 0x00a67bf9);
    save(R, u32(E - 0x12d4), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: f, edi: t }), c = caller(R, S, r);
    m.w32(u32(S + 0x10), t);
    const d = c.A(0x0042a750, f, u32(S + 0x14));
    let g = 0;
    if (m.u16(u32(d + 6)) === m.u16(YEAR) && m.u16(u32(d + 4)) === m.u16(DAY)) {
      r.edi = u32(t + 0x60);
      for (let i = r.ebx = 0; i16(i) < m.i16(u32(t + 0x68)); r.ebx = ++i) {
        const x = r.esi = c.X(u32(t + 0x60), 0x24, i);
        if (m.u32(u32(f + 8)) === m.u32(u32(m.u32(u32(m.u32(x) + 0x10)) + 8))) { g = x; break; }
      }
    }
    if (g === 0) { h('183a3'); done(); return 0; }                          // untested
    let plays = false;
    r.ebx = 0; r.edi = 0;
    if (m.i16(u32(g + 0xc)) > 0) r.ebp = u32(g + 4);
    for (let i = 0; i16(i) < m.i16(u32(g + 0xc)); r.edi = ++i) {
      if (m.u8(u32(c.X(u32(g + 4), 0x24, i) + 4)) === 1) { plays = true; break; }
    }
    if (!plays) {                                                           // untested
      h('183ea');
      const w = r.edi = c.A(0x00616c40, t, m.u32(g));
      if (w !== 0) {
        const REC = u32(S + 0x1c);
        c.A(0x008c4360, REC);
        m.w32(u32(E - 4), 0);
        const stats = r.ebp = c.A(0x007dd8d0, null);
        let old = 0;
        if (c.a(0x007a6680, w, REC) !== 0 && m.u32(u32(w + 0x10)) === m.u32(u32(S + 0x30))) {
          old = r.ebx = c.A(0x007de030, stats, m.u32(u32(w + 0x64)), REC);
          if (old !== 0 && m.u32(u32(m.u32(u32(old + 0x88)) + 0x4a8)) !== m.u32(u32(w + 0x10))) { c.X(old, 0, 1); old = r.ebx = 0; }
        }
        m.w32(u32(E - 4), NONE);
        c.A(0x008c3660, REC);
        if (old !== 0) { m.w32(u32(g + 0x18), old); done(); return old; }
      }
    }
    h('18487');
    r.ebx = t;
    c.A(0x00616980, t, m.u32(g));
    let p = newMatch(R, c, u32(S + 0x10), u32(E - 4));
    r.edi = p !== 0 ? u32(p + MATCH_BYTES) : 0;
    m.w32(u32(E - 4), 1);
    if (p !== 0) p = c.A(MATCH_NEW, p, 0);
    m.w32(u32(E - 4), NONE);
    m.w32(u32(g + 0x18), p);
    c.A(0x008e97c0, p, m.u32(g), u32(g + 0x20), 0, 1);
    p = m.u32(u32(g + 0x18));
    c.under([p], () => c.A(0x006a6000, null));
    c.A(0x006a7f40, r.eax, p);
    c.A(0x00617380, t, m.u32(u32(g + 0x18)), 1);
    done();
    return m.u32(u32(g + 0x18));
  });

  // 00618520 (thiscall on a group; a manager, what he watches, a kind; ret
  // 0xc): he is put in, when not there for the same
  def(0x00618520, 3, null, (R, t, x, w, kind) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x); w = u32(w);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t, edi: x }), c = caller(R, u32(E - 0xc), r);
    const e = c.A(0x006176d0, t, x);
    r.ebx = w;
    if (e !== 0 && m.u32(u32(e + 8)) === w) { h('18569'); return; }
    const p = c.A(NEW, null, 0xc);
    if (p === 0) return;
    m.w32(p, m.u32(u32(m.u32(u32(m.u32(u32(x + 4)) + 4)) + x + 0xc)));
    m.w8(u32(p + 4), kind);
    m.w32(u32(p + 8), w);
    c.X(u32(t + 4), 4, p);
  });

  // 0061b850 (constructor of a group; its fixture; ret 4)
  def(0x0061b850, 1, 'u32', (R, t, f) => {
    const m = R.m;
    t = u32(t);
    m.w32(u32(t + 8), 0); m.w16(u32(t + 0xc), 0); m.w16(u32(t + 0x10), 0);
    m.w32(u32(t + 4), 0x00bf4b4c);
    m.w32(u32(t + 0x20), SEED_DAY); m.w32(u32(t + 0x28), 0); m.w32(u32(t + 0x24), 0);
    m.w32(t, f);
    m.w8(u32(t + 0x14), 0); m.w32(u32(t + 0x18), 0); m.w8(u32(t + 0x1c), 0);
    return t;
  });

  // 0061bff0 (thiscall on the match day; a fixture, a manager, what he
  // watches, a kind: 1 his own match, 2 another's; ret 0x10): he watches it
  def(0x0061bff0, 4, null, (R, t, f, x, w, kind) => {
    const m = R.m, E = R.sp, GAME = 0x00d518ec;
    t = u32(t); f = u32(f); x = u32(x); w = u32(w); kind = u32(kind);
    const done = seh(R, E, 0x00a681ae);
    save(R, u32(E - 0xc), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: t }), c = caller(R, u32(E - 0x1c), r);
    if (!(m.u8(0x00d518f0) & 1)) {
      m.w32(0x00d518f0, m.u32(0x00d518f0) | 1);
      m.w32(u32(E - 4), 0);
      m.w32(GAME, c.A(PART, null, m.u8(HUMANS)));
      m.w32(u32(E - 4), NONE);
    }
    r.ebx = x; r.edi = u32(x + 0xd8);
    const server = r.esi = c.A(PART, null, m.u8(SERVER));
    if (c.a(0x004359d0, m.u32(GAME)) === 0) { h('1c06a'); done(); return; }  // untested
    if ((c.A(0x005abda0, server) & 0xffff) !== 0) { h('1c07a'); done(); return; }   // untested
    if (m.u8(u32(x + 0xa2)) !== 0 || m.i16(u32(x + 0xa0)) === -2) {
      h('1c094');                                                           // untested
      if (!(m.u8(u32(x + 0xb5)) & 4)) { done(); return; }
      const g = c.A(0x00439210, m.u32(GAME), x);
      if (g === 0) { done(); return; }
      c.A(0x0043b220, m.u32(GAME), g, 0, x, 0xffff8000, 0, 0, 0);
    }
    r.ebx = w; r.esi = f;
    if (w !== 0 && c.A(0x007703c0, r.edi, w) !== 0 && m.u8(u32(c.A(0x007703c0, r.edi, w) + 1)) !== 0
      && c.x(m.u32(u32(f + 4)), 0x58) !== 0) { h('1c100'); done(); return; }   // untested
    let g = r.edi = c.A(0x00616bd0, t, f);
    if (g === 0) {
      h('1c110');
      const p = c.A(NEW, null, 0x2c);
      g = r.edi = p !== 0 ? c.A(0x0061b850, p, f) : 0;
      if (g === 0) { done(); return; }
      c.X(u32(t + 0x60), 4, g);
    } else {
      const s = c.A(0x005abcd0, c.A(PART, null, m.u8(SERVER)), f);
      const mt = s !== 0 ? m.u32(u32(s + 8)) : 0;
      if (mt !== 0) {                                                       // untested
        h('1c192');
        let side = m.u32(u32(mt + 0x88));
        if (m.u32(u32(side + 0x4a8)) !== w) side = m.u32(u32(mt + 0x8c));
        if ((kind & 0xff) === 1 && m.u32(u32(m.u32(u32(side + 0x444)) + 0x878)) !== 1) { m.w8(u32(E + 0x10), 2); kind = lo(kind, 2); }
      }
    }
    if ((kind & 0xff) === 1 || (kind & 0xff) === 2) { h('1c148'); c.A(0x00618520, g, x, w, kind); }
    done();
  });

  // 005b1ce0 (constructor of a session; its seed, whether its incidents are
  // worked out now; ret 8)
  def(0x005b1ce0, 2, 'u32', (R, t, seed, now) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20);
    t = u32(t); seed = u32(seed);
    const done = seh(R, E, 0x00a5eced);
    save(R, u32(E - 0x14), 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: 0, esi: t }), c = caller(R, S, r);
    const w = (o, v) => m.w32(u32(t + o), v), b = (o, v) => m.w8(u32(t + o), v);
    m.w32(u32(S + 0x10), t);
    w(0, 0x00bea784); w(8, 0);
    c.A(0x00981f20, u32(t + 0xc));
    w(0x30, 0); w(0x34, 0); w(0x38, NONE);
    for (const o of [0x40, 0x44, 0x48, 0x4c]) w(o, 0);
    const own = r.edi = u32(t + 0x50);
    m.w32(own, SEED); m.w32(u32(own + 4), m.u32(u32(seed + 4)));
    m.w32(u32(E - 4), 0);
    m.w32(u32(own + 8), m.u32(u32(seed + 8)));
    w(0x5c, 3); w(0x60, 0); w(0x64, 0); w(0x68, 0); m.w16(u32(t + 0x6c), 0); w(0x70, 0); b(0x74, 0);
    w64(m, u32(t + 0x78), f64(m, 0x00d23210));
    b(0x80, 1); b(0x81, 1); b(0x82, 0); b(0x83, 0); b(0x84, 1);
    w(0x88, 0); b(0x8c, 0); w(0x94, 0); m.w16(u32(t + 0x98), 0); m.w16(u32(t + 0x9c), 0);
    w(0x90, 0x00bea6ec); b(0xa0, 4); b(0xa1, 0);
    w(0xa8, 0); w(0xac, 0); w(0xa4, 0x00be8d68); w(0xb0, 0);
    m.w8(u32(E - 4), 3);
    w(0xb4, NONE); b(0xb8, 0);
    const list = vt => {
      const p = c.A(NEW, null, 0x10);
      if (p === 0) return 0;
      m.w32(u32(p + 4), 0); m.w16(u32(p + 8), 0); m.w16(u32(p + 0xc), 0); m.w32(p, vt);
      return p;
    };
    w(0x3c, list(0x00bea74c));
    let p = c.A(NEW, null, 0x10);
    m.w32(u32(S + 0x24), p); m.w8(u32(E - 4), 4);
    if (p !== 0) p = c.A(0x005a6f60, p);
    m.w8(u32(E - 4), 3);
    w(0x40, p);
    w(0x44, list(0x00be8fa4));
    p = c.A(NEW, null, 0x10);
    if (p !== 0) { m.w32(u32(p + 4), 0); m.w32(u32(p + 8), 0); m.w32(p, 0x00bea5ac); m.w32(u32(p + 0xc), 0); }
    w(0x48, p);
    const mt = c.X(m.u32(0x00d51238), 0x34, own);
    m.w32(u32(S + 0x24), mt);
    if (mt !== 0) {
      h('b1ea3');
      c.A(0x005ac650, t, u32(S + 0x24));
      if ((u32(now) & 0xff) !== 0) c.A(0x005b0ac0, t, NONE);
    }
    // three settings of the program, when they are there
    const V = u32(S + 0xc);
    if ((c.A(0x009955c0, null, 0x00d51284, 0x00d51268, V) & 0xff) !== 0) { h('b1ed9'); b(0x81, m.u8(V)); }
    if ((c.A(0x009955c0, null, 0x00d51284, 0x00d51278, V) & 0xff) !== 0) { h('b1efe'); b(0x80, m.u8(V)); }
    if ((c.A(0x009955c0, null, 0x00d51284, 0x00d51258, V) & 0xff) !== 0) { h('b1f25'); w64(m, u32(t + 0x78), m.i32(V) * f64(m, 0x00bea778)); }
    done();
    return t;
  });

  // 004297b0 (vf 0x34 of the server's game): 00618320 of the match day
  def(0x004297b0, 1, 'u32', (R, _t, f) => {
    const day = caller(R, R.sp, regs(R, {})).A(PART, null, R.m.u8(0x00d0d311));
    return caller(R, u32(R.sp + 8), regs(R, {})).A(0x00618320, day, f);
  });

  // 0042ce10 (thiscall on the days' scores; ret 4): a match's result, laid over the entry of its key
  def(0x0042ce10, 1, 'void', (R, t, rec) => {
    const E = R.sp;
    rec = u32(rec);
    save(R, E, 'esi');
    const c = caller(R, u32(E - 4), regs(R, { esi: rec }));
    const day = c.A(0x0042a190, t, R.m.u32(u32(rec + 8)));
    if (day === 0) return;                                                    // untested
    const s = c.A(0x0042a2f0, day, u32(rec + 4));
    if (s !== 0) c.A(0x0042c8a0, s, rec, 1);
  });

  // 0042a2f0 (thiscall on a day's scores; a match's key; ret 4): its entry
  def(0x0042a2f0, 1, 'u32', (R, t, k) => {
    const m = R.m, E = R.sp;
    t = u32(t); k = u32(k);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    m.w32(u32(E - 4), t);
    const l = u32(t + 8);
    const r = regs(R, { edi: 0 }), c = caller(R, u32(E - 0x14), r);
    for (let i = 0; i16(i) < m.i16(u32(t + 0x10)); r.edi = ++i) {
      r.ebp = k; r.esi = l; r.ebx = m.u32(u32(k + 0x10));
      if (m.u32(c.X(l, 0x24, i)) === r.ebx) { h('2a32c'); return c.X(l, 0x24, i); }
    }
    return 0;
  });

  // 0042a340 (vf 0x28 of the server's game; a seed by value, a flag; ret
  // 0x10): a session for the match (005aba10), its score marked as on
  def(0x0042a340, 4, 'u32', (R, t, _vt, a, b, flag) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t);
    const done = seh(R, E, 0x00a42358);
    save(R, u32(E - 0xc), 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, S, r);
    m.w32(u32(E - 4), 0);
    m.w32(u32(S + 0x24), u32(S - 0x10));
    const s = r.esi = c.A(0x005aba10, t, SEED, a, b, flag);
    if (s === 0) { h('2a396'); done(); return 0; }                          // untested
    const key = () => m.u32(u32(m.u32(u32(s + 8)) + 0x90));
    const d = c.A(0x0042a190, t, m.u32(u32(key() + 8)));
    if (d !== 0) {
      const e = c.A(0x0042a2f0, d, u32(key() + 4));
      if (e !== 0) { h('2a3d9'); m.w8(u32(e + 0x30), 2); }
    }
    done();
    return s;
  });

  // 0042a750 (thiscall; a date to write; ret 4): the day of a packed date
  def(0x0042a750, 1, 'u32', (R, t, out) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    out = u32(out);
    const done = seh(R, E, 0x00a42378);
    m.w32(S, DATE_VT); m.w16(u32(S + 6), 0x76c); m.w16(u32(S + 4), 0);
    m.w32(u32(E - 4), 0);
    caller(R, S, regs(R, {})).A(0x00975c40, S, m.u32(u32(u32(t) + 4)));
    m.w16(u32(out + 4), m.u16(u32(S + 4)));
    m.w32(out, DATE_VT);
    m.w16(u32(out + 6), m.u16(u32(S + 6)));
    done();
    return out;
  });

  // 0042c720 (constructor; an incident, the match's record; ret 8): what the
  // latest scores tell of a scorer: himself and each of his goals
  def(0x0042c720, 2, 'u32', (R, t, ev, rec) => {
    const m = R.m, E = R.sp;
    t = u32(t); ev = u32(ev); rec = u32(rec);
    const done = seh(R, E, 0x00a425fb);
    m.w32(u32(E - 0x10), t);
    save(R, u32(E - 0x10), 'ebx', 'ebp', 'esi', 'edi');
    const l = u32(t + 4);
    const r = regs(R, { ebx: 0, ebp: l, esi: t, edi: ev }), c = caller(R, u32(E - 0x20), r);
    m.w32(u32(l + 4), 0); m.w8(u32(l + 8), 0); m.w8(u32(l + 0xc), 0); m.w32(l, 0x00adbb64);
    m.w8(u32(t + 0x14), m.u8(u32(ev + 5)));
    m.w32(u32(E - 4), 0);
    m.w32(t, person(m, c, m.u32(u32(rec + 0x688 * m.i8(u32(ev + 4)) + 0x40 * m.i8(u32(ev + 5)) + 0x66c))));
    const add = e => {
      const p = c.A(NEW, null, 0xc);
      if (p !== 0) { m.w8(p, m.u8(u32(e + 0xc))); m.w32(u32(p + 4), m.u32(u32(e + 8))); m.w8(u32(p + 8), m.u8(u32(e + 6))); }
      c.X(l, 4, p);
    };
    add(ev);
    r.ebx = lo(0, 0);
    const goal = e => m.u8(u32(e + 6)) === 1 || m.u8(u32(e + 6)) === 3;
    for (let k = 0; i8(k) < m.i8(u32(rec + 0x59c)); r.ebx = lo(0, ++k)) {
      const e = r.esi = u32(rec + 0xec + 24 * i8(k));
      if (m.u8(u32(e + 4)) !== m.u8(u32(ev + 4)) || m.u8(u32(e + 5)) !== m.u8(u32(ev + 5))) continue;
      if (!goal(e) || !goal(ev) || m.u32(u32(e + 8)) === m.u32(u32(ev + 8))) continue;
      h('2c833');                                                           // untested
      add(e);
    }
    done();
    return t;
  });

  // 0042c8a0 (thiscall on a match's latest score; its record, whether it is
  // over; ret 8): who scored and who was sent off, for each side
  def(0x0042c8a0, 2, null, (R, t, rec, over) => {
    const m = R.m, E = R.sp, S = u32(E - 0x24);
    t = u32(t); rec = u32(rec); over = u32(over) & 0xff;
    const done = seh(R, E, 0x00a42626);
    save(R, u32(E - 0x14), 'ebx');
    const r = regs(R, { ebx: t }), c = caller(R, u32(E - 0x18), r);
    if (over) { h('2c8c3'); m.w8(u32(t + 0x30), 0); }
    c.X(u32(t + 8), 0x18, 1, 1);
    c.X(u32(t + 0x20), 0x18, 1, 1);
    save(R, u32(E - 0x18), 'ebp', 'esi', 'edi');
    c.esp = S;
    const goal = e => m.u8(u32(e + 6)) === 1 || m.u8(u32(e + 6)) === 3;
    for (let turn = 0; turn < 2; turn++) {
      m.w8(u32(S + 0x12), turn);
      r.edi = rec;
      for (let k = 0; i8(k) < m.i8(u32(rec + 0x59c)); k++) {
        m.w8(u32(S + 0x13), k);
        const e = r.esi = u32(rec + 0xec + 24 * i8(k));
        if (m.i8(u32(e + 6)) >= 7) continue;
        const first = c.a(0x008c1b70, e) !== 0 || m.u8(u32(e + 6)) === 2;
        if (first !== (turn === 0)) continue;
        const L = u32(t + 24 * m.i8(u32(e + 4)) + 8);
        let there = false;
        r.ebp = 0;
        for (let i = 0; i16(i) < m.i16(u32(L + 8)); r.ebp = ++i) {
          const x = c.X(L, 0x24, i);
          if (m.u8(u32(x + 0x14)) !== m.u8(u32(e + 5))) continue;
          const q = r.edi = u32(x + 4);
          if (m.u8(u32(c.X(q, 0x24, 0) + 8)) === 1 || m.u8(u32(c.X(q, 0x24, 0) + 8)) === 3) {
            if (goal(e)) { there = true; break; }
          }
          r.edi = rec;
        }
        r.edi = rec;
        if (there) { h('2ca5d'); continue; }                                // untested
        const other = m.u8(u32(e + 6)) === 2;                               // for the other side
        h(other ? '2ca15' : '2c9d5');
        let p = c.A(NEW, null, 0x18);
        m.w32(u32(S + 0x14), p); m.w32(u32(E - 4), other ? 1 : 0);
        if (p !== 0) p = c.A(0x0042c720, p, e, rec);
        m.w32(u32(E - 4), NONE);
        c.X(other ? u32(t + (m.u8(u32(e + 4)) === 0 ? 24 : 0) + 8) : L, 4, p);
      }
    }
    m.w8(u32(S + 0x12), 2);
    if (m.u8(u32(rec + 0x6e)) !== 0xff) { h('2ca91'); m.w8(u32(t + 0x3f), 1); }
    if (m.u8(u32(rec + 0x6f)) !== 0xff) { h('2ca9e'); m.w8(u32(t + 0x40), 1); }
    if (over) m.w32(u32(t + 0x34), 0x00989680);
    done();
  });

  // 0042ce40 (vf 0x64 of the server's game; a match; ret 4): its latest score
  def(0x0042ce40, 1, null, (R, t, mt) => {
    const m = R.m, E = R.sp;
    t = u32(t); mt = u32(mt);
    save(R, E, 'esi');
    const r = regs(R, { esi: mt }), c = caller(R, u32(E - 4), r);
    const rec = () => m.u32(u32(mt + 0x90));
    const d = c.A(0x0042a190, t, m.u32(u32(rec() + 8)));
    if (d === 0) return;                                                    // untested
    const e = c.A(0x0042a2f0, d, u32(rec() + 4));
    if (e !== 0) c.A(0x0042c8a0, e, rec(), 0);
  });

  // 004359d0 (thiscall on the game's managers): whether matches are watched
  def(0x004359d0, 0, 'u8', (R, t) => R.m.u8(u32(u32(t) + 0x10f)));

  // 00439210 (thiscall on the managers; a person; ret 4): the window in which
  // he plays: found by its key, then by who is in it
  def(0x00439210, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp, S = u32(E - 0x58), KEY = u32(E - 0x3c);
    t = u32(t); x = u32(x);
    const done = seh(R, E, 0x00a43028);
    save(R, u32(E - 0x48), 'ebx', 'esi');
    m.w32(u32(E - 0x20), 0x00add64c); m.w32(u32(E - 0x1c), 0); m.w8(u32(E - 0x18), 0);
    m.w32(u32(E - 4), 0);
    m.w32(u32(E - 0x48), KEY);
    if (x === 0 || m.u16(u32(x + 0xa0)) === 0xfffe) { h('3925e'); done(); return 0; }   // untested
    save(R, u32(E - 0x50), 'ebp', 'edi');
    const L = u32(t + 0xcc);
    const r = regs(R, { ebx: x, esi: 0, edi: L }), c = caller(R, S, r);
    m.w16(u32(KEY + 4), m.u16(u32(x + 0xa0))); m.w32(u32(KEY + 8), 0);
    m.w32(u32(S + 0x18), L);
    let at = r.ebp = c.A(0x00436850, L, u32(S + 0x10), 0x0098bb70), found = 0;
    while (at !== 0) {
      const e = r.esi = m.u32(at);
      if (m.u32(u32(e + 0x28)) === x) { found = e; break; }
      m.w8(u32(S + 0x14), 0);
      if (m.i8(u32(e + 0x24)) > 0) r.edi = u32(e + 0x1c);
      for (let k = 0; i8(k) < m.i8(u32(e + 0x24)); m.w8(u32(S + 0x14), ++k)) {
        r.ebx = lo(0, k);
        if (c.X(u32(e + 0x1c), 0x24, m.u32(u32(S + 0x14))) === x) { found = e; break; }
      }
      if (found) break;
      h('392e7');
      r.edi = L;
      at = r.ebp = u32(at + 4);
      if (at > u32(m.u32(u32(L + 4)) + 4 * m.u32(u32(L + 8)) - 4)) break;
      const n = m.u32(at);
      let d = m.i16(u32(KEY + 4)) - m.i16(u32(n + 4));
      if (d === 0 && m.u32(u32(KEY + 8)) !== 0 && m.u32(u32(n + 8)) !== 0) d = i32(m.u32(u32(KEY + 8)) - m.u32(u32(n + 8)));
      if (d !== 0) break;
      r.ebx = x;
    }
    m.w32(u32(E - 0x20), 0x00add64c);
    if (m.u32(u32(E - 0x1c)) !== 0) c.A(FREE, null, m.u32(u32(E - 0x1c)));  // untested
    done();
    return found;
  });

  // ---- the line-up -------------------------------------------------------------------

  // 00428240 (thiscall on a side's manager; his club, how many, the players,
  // two lists of positions; ret 0x14): the eleven and the substitutes a human
  // manager chose, his tactic and his instructions; the substitutes'
  // positions drawn: one goalkeeper, then by what is missing. ax: how many
  def(0x00428240, 5, 'u32', (R, t, club, count, players, from, to) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c);
    t = u32(t); club = u32(club); players = u32(players); from = u32(from); to = u32(to);
    save(R, u32(E - 0xc), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: t, ebp: 0 }), c = caller(R, S, r);
    m.w32(u32(S + 0x18), t); m.w32(u32(S + 0x14), 0);
    const B = u32(S + 0x10);
    m.w32(B, 0);
    const T = r.esi = c.A(PART, null, m.u8(0x00d0d317));
    r.edi = club;
    c.A(0x008c5370, c.A(0x006a6b20, T, club, NONE));
    c.A(0x008bd120, u32(t + 0x8f0), c.A(0x006a6880, T, club, NONE));
    c.A(0x008bfe80, u32(t + 0xcb8), u32(c.A(0x006a6b20, T, club, NONE) + 0x60));
    const n = i8(count), I = u32(S + 0x20);
    let have = 0;
    m.w8(I, 0);
    if (n > 0) {
      m.w32(u32(S + 0x2c), u32(from - to));
      for (let i = 0; i < n; i++) {
        const at = u32(players + 4 * i), y = u32(t + 0x83a + 2 * i);
        m.w32(u32(S + 0x28), at); m.w32(u32(S + 0x30), y);
        r.ebp = u32(to + 2 * i);
        const k = r.ebx = m.u32(I);
        const p = c.A(0x006a7490, T, club, k, NONE);
        m.w32(at, p);
        if (i < 0xb) {
          const where = f => {
            c.esp = u32(S - 4); m.w32(c.esp, k);
            const x = c.A(0x006a6880, T, club, NONE);
            c.esp = S;
            return c.A(f, x, k);
          };
          m.w16(u32(from + 2 * i), where(0x008bd070));
          m.w16(u32(to + 2 * i), where(0x008bd080));
          m.w16(u32(y - 0x2e), m.u16(u32(from + 2 * i)));
          m.w16(y, m.u16(u32(to + 2 * i)));
        }
        if (p !== 0) {
          m.w32(u32(S + 0x14), ++have);
          if (i >= 0xb) {
            r.ebx = at;
            if (i8(c.X(p, 0x84)) > 0xf) m.w8(B, 1);
            else if (c.x(p, 0x8c) === 0x14) m.w8(u32(B + 1), 1);
            else if (c.x(p, 0x94) === 0x14) m.w8(u32(B + 2), 1);
            else if (c.x(p, 0x9c) === 0x14) m.w8(u32(B + 3), 1);
          }
        }
        m.w8(I, i + 1);
      }
      m.w32(u32(S + 0x28), u32(players + 4 * n)); m.w32(u32(S + 0x30), u32(t + 0x83a + 2 * n));
      r.ebx = t; r.ebp = have;
    }
    if (n > 0xb) {
      const need = u32(t + 0x884);
      let at = r.esi = u32(t + 0x822);
      for (let left = (n - 0xb) & 0xff; left !== 0; left--) {
        m.w32(u32(S + 0x24), left);
        const d = r.edi = c.A(0x008c68e0, t, 0xa);
        m.w16(at, d);
        m.w16(u32(at + 0x2e), 0);
        const lack = m.i32(need);
        if (m.u8(B) === 0) { h('2842d'); m.w16(at, 1); m.w8(B, 1); }
        else if (m.u8(u32(B + 1)) === 0 && lack < 0x12) { h('2844d'); m.w16(at, 4); m.w8(u32(B + 1), 1); }
        else if (m.u8(u32(B + 2)) === 0) { h('28461'); m.w16(at, 0x10); m.w8(u32(B + 2), 1); }
        else if (m.u8(u32(B + 3)) === 0 && lack > 3) { h('2847e'); m.w16(at, 0x40); m.w8(u32(B + 3), 1); }
        else {
          h('2848a');
          const v = div(-lack, 5);
          m.w16(at, i16(d) < v + 5 ? 4 : i16(d) >= v + 8 ? 0x40 : 0x10);
        }
        at = r.esi = u32(at + 2);
      }
      m.w32(u32(S + 0x24), 0);
    }
    return lo16(r.eax, have);
  }, { mask: 0xffff });

  // ---- small arrays ------------------------------------------------------------------

  // 0041b630 (vf 0x24 of an array of words; a place; ret 4): its address
  def(0x0041b630, 1, 'u32', (R, t, i) => {
    const m = R.m;
    t = u32(t);
    if (i16(i) >= 0 && i16(i) < m.i16(u32(t + 8))) return u32(m.u32(u32(t + 4)) + 2 * i16(i));
    h('1b64c');                                                             // untested
    caller(R, R.sp, regs(R, {})).A(0x00981500, null, 1, 0x00ab6298, 0);
    return 0x00d4a2b4;
  });

  // 00482f40 (thiscall on an array; a value; ret 4): put at its end (it
  // grows by one); eax: its place
  def(0x00482f40, 1, 'u32', (R, t, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const n = m.u16(u32(t + 0xc));
    if (m.u16(u32(t + 8)) === n) {
      m.w16(u32(t + 0xc), n + 1);
      m.w32(u32(t + 4), caller(R, u32(E - 4), regs(R, { esi: t })).A(GROW, HEAP, m.u32(u32(t + 4)), u32(4 * i16(n + 1))));
    }
    m.w32(u32(m.u32(u32(t + 4)) + 4 * m.i16(u32(t + 8))), v);
    m.w16(u32(t + 8), m.u16(u32(t + 8)) + 1);
    return u32(m.i16(u32(t + 8)) - 1);
  });

  // an array's room made larger: realloc, which never fails here
  function room(c, a, bytes, retry) {
    const p = c.A(REALLOC, null, a, bytes);
    if (p === 0 && bytes !== 0) no(retry);
    return p;
  }

  // 0059cbb0 (thiscall on an array that grows by 100; a value; ret 4)
  def(0x0059cbb0, 1, 'u32', (R, t, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'edi');
    const n = m.u16(u32(t + 0xc));
    if (m.u16(u32(t + 8)) === n) {
      save(R, u32(E - 4), 'ebx', 'esi');
      const size = u32(4 * i16(n + 0x64)), a = m.u32(u32(t + 4));
      m.w16(u32(t + 0xc), n + 0x64);
      m.w32(u32(t + 4), room(caller(R, u32(E - 0xc), regs(R, { ebx: a, esi: size, edi: t })), a, size, 0x0059cbe0));
    }
    m.w32(u32(m.u32(u32(t + 4)) + 4 * m.i16(u32(t + 8))), v);
    m.w16(u32(t + 8), m.u16(u32(t + 8)) + 1);
    return u32(m.i16(u32(t + 8)) - 1);
  });

  // 005b0880 (thiscall on an array of pairs that grows by 50; a pair; ret 8)
  def(0x005b0880, 2, 'u32', (R, t, a, b) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'edi');
    if (m.u32(u32(t + 8)) === m.u32(u32(t + 0xc))) {
      save(R, u32(E - 4), 'ebx', 'esi');
      const n = u32(m.u32(u32(t + 0xc)) + 0x32), old = m.u32(u32(t + 4)), size = u32(8 * n);
      m.w32(u32(t + 0xc), n);
      m.w32(u32(t + 4), room(caller(R, u32(E - 0xc), regs(R, { ebx: old, esi: size, edi: t })), old, size, 0x005b08b0));
    }
    const n = m.u32(u32(t + 8)), at = u32(m.u32(u32(t + 4)) + 8 * n);
    m.w32(at, a); m.w32(u32(at + 4), b);
    m.w32(u32(t + 8), u32(n + 1));
    return n;
  });

  // 0059a230 (vf 0xc of an array that grows by 1000; a value, a place, -; ret
  // 0xc): put there, the array made as long as that
  def(0x0059a230, 3, null, (R, t, v, i) => {
    const m = R.m, E = R.sp;
    t = u32(t); i = i32(i);
    if (i < m.i32(u32(t + 8))) { h('9a23f'); m.w32(u32(m.u32(u32(t + 4)) + 4 * i), v); return; }
    save(R, E, 'esi', 'edi');
    let n = m.i32(u32(t + 0xc));
    if (i >= n) {
      do n = i32(n + 0x3e8); while (i >= n);
      m.w32(u32(t + 0xc), n);
      caller(R, u32(E - 8), regs(R, { esi: t, edi: u32(i) })).A(0x007f2260, t, u32(n), 1);
    }
    m.w32(u32(m.u32(u32(t + 4)) + 4 * i), v);
    m.w32(u32(t + 8), i + 1);
  });

  // 0059a290: that array taken down
  def(0x0059a290, 0, null, (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: 0 }));
    m.w32(t, 0x00be8d68);
    if (m.u32(u32(t + 4)) !== 0) { c.A(FREE, null, m.u32(u32(t + 4))); m.w32(u32(t + 4), 0); }
    m.w32(u32(t + 8), 0); m.w32(u32(t + 0xc), 0);
    m.w32(t, 0x00ab5f20);
  });

  // a class's vf 0: taken down by `gone`, its memory given back when asked
  function deleting(addr, gone) {
    def(addr, 1, 'u32', (R, t, flag) => {
      const E = R.sp;
      t = u32(t);
      save(R, E, 'esi');
      const c = caller(R, u32(E - 4), regs(R, { esi: t }));
      c.A(gone, t);
      if (u32(flag) & 1) c.A(DELETE, null, t);
      return t;
    });
  }
  deleting(0x0059a350, 0x0059a290);
  deleting(0x005a6f00, 0x005a6d60);

  // ---- the incidents of a match --------------------------------------------------------

  // 005a6290 (thiscall on the five lists of incidents): each emptied
  def(0x005a6290, 0, null, (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0xc), r);
    m.w8(u32(E - 4), 0);
    for (let k = 0; i8(k) < m.i8(u32(t + 8)); m.w8(u32(E - 4), ++k)) {
      r.ebx = lo(r.ebx, k);
      c.X(c.X(t, 0x24, m.u32(u32(E - 4))), 0x18, 1, 1);
    }
  });

  // an array of its own things taken down: each through its vf 0x28
  function emptied(R, c, t, back) {
    const m = R.m, r = c.r, esp = c.esp;
    if (m.u32(u32(t + 4)) === 0) return;
    r.edi = 0;
    save(R, esp, 'edi');
    c.esp = u32(esp - 4);
    if (m.i32(u32(t + 8)) > 0) {
      save(R, u32(esp - 4), 'ebx');
      c.esp = u32(esp - 8);
      for (let i = 0; i < m.i32(u32(t + 8)); r.edi = ++i) {
        r.ebx = u32(4 * i);
        c.X(t, 0x28, u32(m.u32(u32(t + 4)) + 4 * i));
        m.w32(u32(m.u32(u32(t + 4)) + 4 * i), 0);
      }
    }
    c.esp = esp;
    r.edi = back.edi; r.ebx = back.ebx;
    if (m.u32(u32(t + 4)) !== 0) { c.A(FREE, null, m.u32(u32(t + 4))); m.w32(u32(t + 4), 0); }
  }

  // 005a67e0, 005a6ad0: the array of an incident's events, base and class
  def(0x005a67e0, 0, null, (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a5ddd8);
    save(R, u32(E - 0x10), 'ebp', 'esi');
    m.w32(u32(E - 0x10), t);
    const r = regs(R, { ebp: 0, esi: t }), c = caller(R, u32(E - 0x18), r);
    m.w32(t, 0x00be99c8);
    m.w32(u32(E - 4), 0);
    emptied(R, c, t, { edi: r.edi, ebx: r.ebx });
    m.w32(u32(t + 8), 0);
    m.w32(t, 0x00be98d8);
    if (m.u32(u32(t + 4)) !== 0) { c.A(FREE, null, m.u32(u32(t + 4))); m.w32(u32(t + 4), 0); }
    m.w32(u32(t + 8), 0);
    done();
  });
  def(0x005a6ad0, 0, null, (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a5de38);
    save(R, u32(E - 0x10), 'esi');
    m.w32(u32(E - 0x10), t);
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x14), r);
    m.w32(t, 0x00be99f8);
    m.w32(u32(E - 4), 0);
    emptied(R, c, t, { edi: r.edi, ebx: r.ebx });
    m.w32(u32(t + 8), 0);
    m.w32(u32(E - 4), NONE);
    c.A(0x005a67e0, t);
    done();
  });

  // 005a68f0 (vf 0x28 of that array; a place in it; ret 4)
  def(0x005a68f0, 1, null, (R, _t, at) => {
    const E = R.sp, x = R.m.u32(at);
    save(R, E, 'esi');
    if (x === 0) return;                                                    // untested
    const c = caller(R, u32(E - 4), regs(R, { esi: x }));
    c.A(0x008c4b60, x);
    c.A(DELETE, null, x);
  });

  // 005a6c50 (constructor of an incident; 23 words; ret 0x5c): its text, its
  // kind, the ticks it lasts, ...
  def(0x005a6c50, 23, 'u32', (R, t, ...a) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18);
    t = u32(t);
    const done = seh(R, E, 0x00a5de58);
    save(R, u32(E - 0x10), 'esi', 'edi');
    m.w32(u32(S + 8), t);
    m.w32(u32(E - 4), 0);
    m.w32(t, 0x00be9a88);
    caller(R, S, regs(R, { esi: t, edi: u32(t + 4) })).A(0x0097ac50, u32(t + 4), a[0]);
    m.w32(u32(t + 4), WSTR);
    const w = (o, v) => m.w32(u32(t + o), v);
    w(0x10, a[1]); m.w16(u32(t + 0x14), a[2]); m.w16(u32(t + 0x16), a[9]);
    for (let i = 0; i < 6; i++) { w(0x18 + 4 * i, a[3 + i]); w(0x30 + 4 * i, a[10 + i]); }
    w(0x48, a[16]);
    m.w8(u32(t + 0x4c), a[17]); m.w8(u32(t + 0x4d), a[18]); m.w8(u32(t + 0x4e), a[19]);
    w(0x50, a[20]); w(0x54, a[21]); w(0x58, a[22]);
    w(0x60, 0); w(0x64, 0); w(0x5c, 0x00be99f8);
    done();
    return t;
  });

  // 005a6d60: an incident taken down
  def(0x005a6d60, 0, null, (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a5de83);
    m.w32(u32(E - 0x10), t);
    save(R, u32(E - 0x10), 'esi');
    const c = caller(R, u32(E - 0x14), regs(R, { esi: t }));
    m.w32(t, 0x00be9a88);
    m.w32(u32(E - 4), 1);
    c.A(0x005a6ad0, u32(t + 0x5c));
    m.w8(u32(E - 4), 0);
    c.A(0x00401290, u32(t + 4));
    m.w32(t, SEED_BASE);
    done();
  });

  // 005a6f60 (constructor of the lists of incidents): five, all empty
  def(0x005a6f60, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28);
    t = u32(t);
    const done = seh(R, E, 0x00a5ded8);
    save(R, u32(E - 0x18), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: 0, edi: t }), c = caller(R, S, r);
    m.w32(u32(S + 0x18), t);
    m.w32(u32(t + 4), 0); m.w8(u32(t + 8), 0); m.w8(u32(t + 0xc), 0);
    m.w32(u32(E - 4), 0);
    m.w32(t, 0x00be9b28);
    for (let left = 5; left > 0; left--) {
      m.w32(u32(S + 0x14), left);
      const p = c.A(NEW, null, 0x10);
      if (p !== 0) { m.w32(u32(p + 4), 0); m.w16(u32(p + 8), 0); m.w16(u32(p + 0xc), 0); m.w32(p, 0x00be9af8); }
      m.w32(u32(S + 0x10), p);
      if (m.u8(u32(t + 8)) === m.u8(u32(t + 0xc))) {
        r.ebp = m.u32(u32(t + 4));
        r.esi = u32(4 * i8(m.u8(u32(t + 0xc)) + 5));
        m.w8(u32(t + 0xc), m.u8(u32(t + 0xc)) + 5);
        m.w32(u32(t + 4), room(c, r.ebp, r.esi, 0x005a6ff0));
      }
      m.w32(u32(m.u32(u32(t + 4)) + 4 * m.i8(u32(t + 8))), p);
      m.w8(u32(t + 8), m.u8(u32(t + 8)) + 1);
    }
    m.w32(u32(S + 0x14), 0);
    done();
    return t;
  });

  // 005aba10 (vf 0x28 of a server, base; a seed by value, a flag; ret 0x10):
  // a new session in its list, or 0 when it has no match
  def(0x005aba10, 4, 'u32', (R, t, _vt, _a, _b, flag) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18);
    t = u32(t);
    const done = seh(R, E, 0x00a5e683);
    save(R, u32(E - 0x10), 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, S, r);
    m.w32(u32(E - 4), 0);
    const p = c.A(NEW, null, 0xc0);
    m.w32(u32(S + 8), p); m.w8(u32(E - 4), 1);
    const s = r.esi = p !== 0 ? c.A(0x005b1ce0, p, u32(E + 4), flag) : 0;
    m.w8(u32(E - 4), 0);
    if (m.u32(u32(s + 8)) !== 0) { c.X(m.u32(u32(t + 8)), 4, s); done(); return s; }
    h('aba8d');                                                             // untested
    c.X(s, 0, 1);
    done();
    return 0;
  });

  // 005ac650 (thiscall on a session; where its new match is; ret 4): the
  // match kept as it is before the kick-off (in the session's stream), then
  // started; a match already played is made anew from the stream
  def(0x005ac650, 1, null, (R, t, pp) => {
    const m = R.m, E = R.sp;
    t = u32(t); pp = u32(pp);
    const done = seh(R, E, 0x00a5e75b);
    save(R, u32(E - 0x10), 'ebp');
    const r = regs(R, { ebp: t }), c = caller(R, u32(E - 0x14), r);
    const mt = () => m.u32(u32(t + 8));
    if (mt() !== 0) { h('ac670'); c.X(mt(), 0, 1); }                        // untested
    m.w32(u32(t + 8), m.u32(pp));
    if (mt() === 0) { done(); return; }                                     // untested
    save(R, u32(E - 0x14), 'esi');
    c.esp = u32(E - 0x18);
    const F = r.esi = u32(t + 0xc);
    m.w32(u32(F + 0x20), 0); m.w32(u32(F + 0x1c), 0);
    m.w32(u32(F + 4), c.A(0x00983b80, F));
    c.X(mt(), 4, F);
    m.w32(u32(t + 0x30), c.X(F, 0xc));
    if (m.u8(u32(mt() + 0x5ee9)) === 0) {
      h('ac6c3');
      if (mt() !== 0) c.X(mt(), 0, 1);
      save(R, u32(E - 0x18), 'edi');
      c.esp = u32(E - 0x1c);
      let p = newMatch(R, c, u32(E - 0x10), u32(E - 4));
      c.esp = u32(E - 0x18);
      if (p !== 0) p = c.A(MATCH_NEW, p, 0);
      m.w32(u32(t + 8), p);
      m.w32(u32(E - 4), NONE);
      m.w32(pp, p);
      if (p === 0) { done(); return; }
      c.X(F, 8, 0);
      c.X(mt(), 8, F);
    }
    c.A(MATCH_START, mt(), 0, 1);
    done();
  });

  // 005ac750 (thiscall on a session): a new match read from its stream, or 0
  def(0x005ac750, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c);
    t = u32(t);
    const done = seh(R, E, 0x00a5e75b);
    save(R, u32(E - 0x10), 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: t }), c = caller(R, S, r);
    let p = newMatch(R, c, u32(S + 0xc), u32(E - 4));
    if (p !== 0) { r.edi = u32(p + MATCH_BYTES); p = c.A(MATCH_NEW, p, 0); }
    r.esi = p;
    m.w32(u32(E - 4), NONE);
    if (p === 0) { done(); return 0; }
    const F = r.edi = u32(t + 0xc);
    c.X(F, 8, 0);
    if (c.x(p, 8, F) === 0) { h('ac7c4'); c.X(p, 0, 1); done(); return 0; }  // untested
    done();
    return p;
  });

  // 005ac800: whether each match is played twice to compare the two; asked
  // once, of the program's command line
  def(0x005ac800, 0, 'u8', (R) => {
    const m = R.m, E = R.sp, S = u32(E - 0xc), ON = 0x00d51244;
    if (m.u8(0x00d17bb5) !== 0) {
      h('ac810');
      const c = caller(R, S, regs(R, {}));
      m.w8(0x00d17bb5, 0);
      c.A(0x009b0610, null, u32(S + 3), u32(S + 2), u32(S + 4));
      if (m.u8(u32(S + 2)) === 1) m.w8(ON, 1);
      const asked = text => {
        const V = u32(S - 0x10);
        m.w32(u32(S - 4), 0);
        m.w32(u32(S + 8), V);
        c.esp = V;
        c.A(0x0097cd70, V, text);
        c.esp = S;
        return c.A(0x00988db0, null, m.u32(V), m.u32(u32(V + 4)), m.u32(u32(V + 8)), 0) & 0xff;
      };
      if (asked(0x00bea22c) !== 0) m.w8(ON, 1);                             // untested
      if (asked(0x00bea21c) !== 0) m.w8(ON, 0);                             // untested
    }
    return m.u8(ON);
  });

  // 005b0ac0 (thiscall on a session; the time from which, -1 all; ret 4): its
  // match played to the end for its incidents (005aec90), its result given to
  // the server, then the match put back to where it was
  def(0x005b0ac0, 1, null, (R, t, from) => {
    const m = R.m, E = R.sp, S = u32(E - 0x2c);
    t = u32(t); from = u32(from);
    const done = seh(R, E, 0x00a5e928);
    save(R, u32(E - 0x1c), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, S, r);
    const w = o => m.u32(u32(t + o));
    const server = r.ebp = c.A(PART, null, m.u8(SERVER));
    const time = m.u32(u32(w(8) + 0xb0));
    m.w32(u32(S + 0x10), time);
    c.X(w(0x44), 0x18, 1, 1);
    c.A(0x005a6290, w(0x40));
    c.X(w(0x48), 0x18, 1, 1);
    r.edi = from;
    if (i32(from) < 0) { h('b0b25'); c.X(u32(t + 0xa4), 0x18, 1, 1); }
    r.ebx = u32(t + 0xa4);
    c.A(0x005aec90, null, w(8), w(0x48), w(0x40), w(0x44), 2, 1, r.ebx, 0, from, t);
    m.w32(u32(t + 0xb4), m.u32(u32(w(8) + 0x4317c)));
    if (c.a(0x005ac800, t) !== 0) no(0x005b0b7b);                           // the comparison: never asked for
    c.X(server, 0x64, w(8));
    if (w(8) !== 0) c.X(w(8), 0, 1);
    const mt = c.A(0x005ac750, t);
    m.w32(u32(t + 8), mt);
    c.A(MATCH_START, mt, 0, 1);
    if (i32(time) > 0) { h('b0ce3'); c.A(0x005adf60, t, time); }            // untested
    done();
  });

  // ---- texts -----------------------------------------------------------------------------

  // 00411db0, 0058c670 (constructors of a text of another class): empty; from
  // a text (ret 4)
  def(0x00411db0, 0, 'u32', (R, t) => {
    const E = R.sp;
    save(R, E, 'esi');
    caller(R, u32(E - 4), regs(R, { esi: u32(t) })).A(0x0097ac30, u32(t));
    R.m.w32(t, WSTR);
    return u32(t);
  });
  def(0x0058c670, 1, 'u32', (R, t, x) => {
    const E = R.sp;
    save(R, E, 'esi');
    caller(R, u32(E - 4), regs(R, { esi: u32(t) })).A(0x0097ef40, u32(t), x);
    R.m.w32(t, WSTR);
    return u32(t);
  });

  // 004b19f0 (thiscall on a text's node; a place, a text, its length; ret
  // 0xc): the text put in there; eax: the node that holds it now
  def(0x004b19f0, 3, 'u32', (R, t, at, src, n) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1c);
    t = u32(t); at = u32(at); src = u32(src); n = u32(n);
    const done = seh(R, E, 0x00a4e49b);
    save(R, u32(E - 0xc), 'ebx', 'ebp', 'esi', 'edi');
    const off = i32(src - m.u32(u32(t + 8))) >> 1;
    const r = regs(R, { ebp: u32(off), esi: t }), c = caller(R, S, r);
    let x, from = src;
    const inside = u32(off) < m.u16(u32(t + 6));
    if (inside) {                                                           // untested
      h('b1a20');
      const p = c.A(0x00480da0, null, 0x14);
      m.w32(u32(S + 0x24), p); m.w32(u32(E - 4), 0);
      r.ebx = n; r.edi = 0;
      const len = m.u16(u32(t + 4));
      x = r.edi = p !== 0 ? c.A(0x0047aff0, p, m.u32(u32(t + 8)), len, u32(len + n)) : 0;
      from = u32(m.u32(u32(t + 8)) + 2 * off);
      m.w32(u32(S + 0x28), from);
      r.ebp = u32(2 * at);
      m.w32(u32(E - 4), NONE);
    } else {
      r.edi = n;
      x = r.esi = c.A(0x004b1710, t, u32(m.u16(u32(t + 4)) + n));
      r.ebx = u32(2 * at);
    }
    const buf = () => m.u32(u32(x + 8));
    const a = [u32(buf() + 2 * (at + n)), u32(buf() + 2 * at), u32(m.u16(u32(x + 4)) - at + 1)];
    c.A(COPY, null, ...a);
    c.under(a, () => c.A(COPY, null, u32(buf() + 2 * at), from, n));
    m.w16(u32(x + 4), m.u16(u32(x + 4)) + n);
    if (inside) {
      const uses = m.u16(t);
      if (uses < 0xffff) { m.w16(t, uses - 1); if (uses === 1) c.A(0x0047f480, t, 1); }
    }
    c.X(m.u32(POOL), 8);
    done();
    return x;
  });

  // ---- taken down ------------------------------------------------------------------------

  // a list of its own things: each taken down through its vf 0x28, its array
  // given back, then its base class's own turn (the list itself: no base to
  // call, its array looked at once more)
  function listGone(addr, handler, vt, wide, base) {
    def(addr, 0, null, (R, t) => {
      const m = R.m, E = R.sp;
      t = u32(t);
      const N = u32(t + 8), A = u32(t + 4), size = () => (wide ? m.i16(N) : m.i8(N));
      const clear = a => (wide ? m.w16(a, 0) : m.w8(a, 0));
      const done = seh(R, E, handler);
      m.w32(u32(E - 0x10), t);
      save(R, u32(E - 0x10), wide ? 'ebp' : 'ebx', 'esi');
      const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x18), r), was = Object.assign({}, r);
      const k = wide ? 'ebp' : 'ebx', other = wide ? 'ebx' : 'ebp';
      m.w32(t, vt);
      r[k] = 0;
      m.w32(u32(E - 4), 0);
      const free = () => { c.A(FREE, null, m.u32(A)); m.w32(A, 0); };
      if (m.u32(A) !== 0) {
        save(R, u32(E - 0x18), 'edi');
        c.esp = u32(E - 0x1c);
        r.edi = 0;
        if (size() > 0) {
          save(R, u32(E - 0x1c), other);
          c.esp = u32(E - 0x20);
          for (let i = 0; i < size(); r.edi = ++i) {
            r[other] = u32(4 * i);
            c.X(t, 0x28, u32(m.u32(A) + 4 * i));
            m.w32(u32(m.u32(A) + 4 * i), 0);
          }
        }
        c.esp = u32(E - 0x18);
        r.edi = was.edi; r[other] = was[other];
        if (m.u32(A) !== 0) free();
      }
      clear(N);
      if (Array.isArray(base)) {
        m.w32(t, base[0]);
        if (m.u32(A) !== 0) free();
        clear(N);
      } else {
        clear(u32(t + 0xc));
        m.w32(u32(E - 4), NONE);
        c.A(base, t);
      }
      done();
    });
  }
  // the latest scores: who scored, their goals
  listGone(0x0042bb40, 0x00a42458, 0x00adb9e4, false, [0x00adb8f0]);
  listGone(0x0042bfb0, 0x00a424d8, 0x00adbaa4, false, 0x0042bb40);
  listGone(0x0042c340, 0x00a42558, 0x00adbb64, false, 0x0042bfb0);
  // a session's: the match's records, the incidents, the five lists of them
  listGone(0x0059bad0, 0x00a5cd48, 0x00be8d94, true, [0x00be8bc8]);
  listGone(0x0059cd30, 0x00a5ce58, 0x00be8ea4, true, 0x0059bad0);
  listGone(0x0059dfa0, 0x00a5cee8, 0x00be8f34, true, 0x0059cd30);
  listGone(0x005a6680, 0x00a5dd98, 0x00be9968, true, [0x00be9904]);
  listGone(0x005a6990, 0x00a5ddf8, 0x00be9a28, true, 0x005a6680);
  listGone(0x005a6dc0, 0x00a5de98, 0x00be9ac8, true, 0x005a6990);
  listGone(0x005a6730, 0x00a5ddb8, 0x00be9998, false, [0x00be9930]);
  listGone(0x005a6a30, 0x00a5de18, 0x00be9a58, false, 0x005a6730);
  listGone(0x005a6e60, 0x00a5deb8, 0x00be9a98, false, 0x005a6a30);
  // who asked for something, who watches
  listGone(0x005b0720, 0x00a5eae8, 0x00bea50c, true, [0x00bea268]);
  listGone(0x005b12f0, 0x00a5eb68, 0x00bea68c, true, 0x005b0720);
  listGone(0x005b1700, 0x00a5eba8, 0x00bea6ec, true, 0x005b12f0);
  listGone(0x005b07d0, 0x00a5eb08, 0x00bea53c, true, [0x00bea294]);
  listGone(0x005b1390, 0x00a5eb88, 0x00bea6bc, true, 0x005b07d0);
  listGone(0x005b1860, 0x00a5ec08, 0x00bea71c, true, 0x005b1390);
  // the managers of a group of the match day
  listGone(0x00619be0, 0x00a67c98, 0x00bf48e0, true, [0x00bf47f4]);
  listGone(0x0061a330, 0x00a67d78, 0x00bf4a5c, true, 0x00619be0);
  listGone(0x0061b5d0, 0x00a68008, 0x00bf4b4c, true, 0x0061a330);

  // the same by another address
  const jump = (addr, to, off) => def(addr, 0, null, (R, t) => { caller(R, u32(R.sp + 4), regs(R, {})).A(to, u32(t + off)); });
  jump(0x0042cb00, 0x0042c340, 4);
  jump(0x0059e6c0, 0x0059dfa0, 0);
  jump(0x005a7070, 0x005a6e60, 0);
  jump(0x005a70a0, 0x005a6dc0, 0);
  jump(0x005b1f90, 0x005b1860, 0);
  deleting(0x0059e6a0, 0x0059e6c0);
  deleting(0x005a7050, 0x005a7070);
  deleting(0x005a7080, 0x005a70a0);
  deleting(0x005b0a50, 0x005b0a70);
  deleting(0x005b1f50, 0x005b1b80);
  deleting(0x005b1f70, 0x005b1f90);

  // 0061c960: a group of the match day taken down
  def(0x0061c960, 0, null, (R, t) => {
    R.m.w32(u32(t + 0x20), SEED_BASE);
    caller(R, u32(R.sp + 4), regs(R, {})).A(0x0061b5d0, u32(t + 4));
  });

  // the vf 0x28 of such a list (a place in it; ret 4): its thing taken down
  function thingGone(addr, gone) {
    def(addr, 1, null, (R, _t, at) => {
      const m = R.m, E = R.sp;
      at = u32(at);
      save(R, E, 'esi', 'edi');
      const x = m.u32(at);
      if (x === 0) return;                                                  // untested
      const c = caller(R, u32(E - 8), regs(R, { esi: x, edi: at }));
      c.A(gone, x);
      c.A(DELETE, null, x);
      m.w32(at, 0);
    });
  }
  thingGone(0x0042cad0, 0x0042cb00);
  thingGone(0x0061c930, 0x0061c960);

  // 005b0a70: a session's stops
  def(0x005b0a70, 0, null, (R, t) => {
    const m = R.m, E = R.sp, A = u32(u32(t) + 4);
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: 0 }));
    const free = () => { if (m.u32(A) !== 0) { c.A(FREE, null, m.u32(A)); m.w32(A, 0); } };
    m.w32(t, 0x00bea5ac);
    free();
    m.w32(u32(t + 8), 0); m.w32(u32(t + 0xc), 0);
    m.w32(t, 0x00bea23c);
    free();
    m.w32(u32(t + 8), 0);
  });

  // 005b1b80: a session taken down
  def(0x005b1b80, 0, null, (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a5eca2);
    m.w32(u32(E - 0x10), t);
    save(R, u32(E - 0x10), 'esi', 'edi');
    const c = caller(R, u32(E - 0x18), regs(R, { esi: t, edi: 0 }));
    m.w32(t, 0x00bea784);
    m.w32(u32(E - 4), 3);
    for (const o of [0x3c, 8, 0x40, 0x44, 0x34, 0x48]) { const x = m.u32(u32(t + o)); if (x !== 0) c.X(x, 0, 1); }
    const A = u32(t + 0xa8), free = () => { if (m.u32(A) !== 0) { c.A(FREE, null, m.u32(A)); m.w32(A, 0); } };
    m.w32(u32(t + 0xa4), 0x00be8d68);
    free();
    m.w32(u32(t + 0xac), 0); m.w32(u32(t + 0xb0), 0); m.w32(u32(t + 0xa4), 0x00ab5f20);
    free();
    m.w32(u32(t + 0xac), 0);
    m.w8(u32(E - 4), 1);
    c.A(0x005b1700, u32(t + 0x90));
    m.w32(u32(t + 0x50), SEED_BASE);
    m.w32(u32(E - 4), NONE);
    c.A(0x0097f180, u32(t + 0xc));
    done();
  });

  // the list of a session's stops (eight bytes each): 005aded0 (vf 0x1c) one's
  // address, 00651d40 (vf 0x24) one copied out, 005ade70 (vf 0x14) places
  // from..to taken out, 00651dc0 (vf 0x18) all
  def(0x005aded0, 1, 'u32', (R, t, i) => {
    const n = i32(i);
    return n < 0 || n >= R.m.i32(u32(t + 8)) ? 0 : u32(R.m.u32(u32(t + 4)) + 8 * n);
  });
  def(0x00651d40, 2, 'u32', (R, t, out, i) => {
    const m = R.m, n = i32(i);
    if (n < 0 || n >= m.i32(u32(t + 8))) no(0x00651d65);
    save(R, R.sp, 'esi');
    const p = u32(m.u32(u32(t + 4)) + 8 * n);
    m.w32(u32(out), m.u32(p)); m.w32(u32(out + 4), m.u32(u32(p + 4)));
    return u32(out);
  });
  def(0x005ade70, 3, null, (R, t, from, to) => {
    const m = R.m, E = R.sp, N = u32(u32(t) + 8), k = i32(to - from), end = i32(m.i32(N) - k);
    save(R, E, 'edi');
    if (i32(from) < end) {
      save(R, u32(E - 4), 'ebx', 'esi');
      const p = m.u32(u32(t + 4));
      for (let i = i32(from); i < end; i++) {
        m.w32(u32(p + 8 * i), m.u32(u32(p + 8 * (i + k) + 8)));
        m.w32(u32(p + 8 * i + 4), m.u32(u32(p + 8 * (i + k) + 12)));
      }
    }
    m.w32(N, m.i32(N) - k - 1);
  });
  def(0x00651dc0, 2, null, (R, t, _a, free) => {
    const m = R.m, A = u32(u32(t) + 4);
    save(R, R.sp, 'ebx', 'esi');
    if ((u32(free) & 0xff) !== 0 && m.u32(A) !== 0) {
      caller(R, u32(R.sp - 8), regs(R, { ebx: 0, esi: t })).A(FREE, null, m.u32(A));
      m.w32(A, 0);
    }
    m.w32(u32(t + 8), 0);
  });

  // 006c5c40 (a list of numbers, vf 0x14; from, to, -; ret 0xc): those places
  // taken out
  def(0x006c5c40, 3, null, (R, t, from, to) => {
    const m = R.m, E = R.sp, N = u32(u32(t) + 8), k = i32(to - from), end = i32(m.i32(N) - k);
    save(R, E, 'edi');
    if (i32(from) < end) {
      save(R, u32(E - 4), 'ebx', 'esi');
      const p = m.u32(u32(t + 4));
      for (let i = i32(from); i < end; i++) m.w32(u32(p + 4 * i), m.u32(u32(p + 4 * (i + k) + 4)));
    }
    m.w32(N, m.i32(N) - k - 1);
  });

  // 005abc80 (a server; a fixture's date and number; ret 4): its session of
  // that fixture, 0 for none
  def(0x005abc80, 1, 'u32', (R, t, key) => {
    const m = R.m, E = R.sp, l = m.u32(u32(u32(t) + 8));
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: key, esi: 0, edi: t }), c = caller(R, u32(E - 0xc), r);
    for (let i = 0; i16(i) < m.i16(u32(l + 8)); r.esi = ++i) {
      if (c.a(0x0042a7c0, u32(c.X(l, 0x24, i) + 0x50), key) !== 0) return c.X(l, 0x24, i);
    }
    return 0;
  });

  // 00616a40 (cdecl; two places of a list of results): by their level, then
  // the higher standing first, then by number
  def(0x00616a40, 2, 'u32', (R, _t, a, b) => {
    const m = R.m, E = R.sp, x = m.u32(u32(a)), y = m.u32(u32(b));
    save(R, E, 'esi');
    let d = i32(m.u32(x) - m.u32(y));
    if (d !== 0) return u32(d);
    const p = m.u32(u32(x + 4)), q = m.u32(u32(y + 4));
    if (p === 0 || q === 0) return 0;
    d = m.i16(u32(q + 0x60)) - m.i16(u32(p + 0x60));
    if (d !== 0) return u32(d);
    save(R, u32(E - 4), 'edi');
    const r = regs(R, { esi: p }), c = caller(R, u32(E - 8), r), k = r.edi = c.X(q, 8);
    return u32(c.X(p, 8) - k);
  });

  // 005abbf0 (a server; one of its sessions; ret 4): out of the first of its
  // two lists that has it
  def(0x005abbf0, 1, null, (R, t, s) => {
    const m = R.m, E = R.sp;
    t = u32(t); s = u32(s);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: s, esi: t }), c = caller(R, u32(E - 0x10), r);
    for (const o of [8, 0xc]) {
      const l = m.u32(u32(t + o)), n = r.ebx = m.i16(u32(l + 8));
      r.edi = 0;
      for (let i = 0; i16(i) < n; r.edi = ++i) if (c.X(l, 0x24, i) === s) { h('abbf0:' + o); c.X(l, 0x10, i, 1, 1); return; }
    }
  });

  // ---- after the match -----------------------------------------------------------------

  // 0042a7c0 (a fixture's date and number; another; ret 4): the same fixture
  def(0x0042a7c0, 1, 'u8', (R, t, x) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28);
    t = u32(t); x = u32(x);
    const done = seh(R, E, 0x00a423a9);
    save(R, u32(E - 0x20), 'esi', 'edi');
    const r = regs(R, { esi: t, edi: x }), c = caller(R, S, r);
    m.w32(u32(S + 8), 0);
    let same = m.u32(u32(t + 4)) === m.u32(u32(x + 4)) && m.u32(u32(t + 8)) === m.u32(u32(x + 8));
    if (!same) {
      save(R, S, 'ebp');
      c.esp = u32(S - 4);
      const a = r.ebp = c.A(0x007725b0, x), b = c.A(0x007725b0, t);
      c.esp = S;
      if (a === b) {
        h('2a80e');
        const d = r.edi = c.A(0x0042a750, x, u32(S + 0xc));
        m.w32(u32(E - 4), 0); m.w32(u32(S + 8), 1);
        const f = c.A(0x0042a750, t, u32(S + 0x14));
        same = m.u16(u32(f + 6)) === m.u16(u32(d + 6)) && m.u16(u32(f + 4)) === m.u16(u32(d + 4));
      }
    }
    done();
    return same ? 1 : 0;
  });

  // 007725b0 (a fixture's date and number): the one with that number
  def(0x007725b0, 0, 'u32', (R, t) => {
    const n = R.m.i32(u32(t + 8));
    return n > -1 ? caller(R, R.sp, regs(R, {})).A(0x00732240, 0x00d54ec8, u32(n)) : 0;
  });

  // 00616b00 (constructor of a fixture watched; a fixture; ret 4): a copy of
  // it, nothing known of its players yet
  def(0x00616b00, 1, 'u32', (R, t, f) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a67ad8);
    m.w32(u32(E - 0x10), t);
    save(R, u32(E - 0x10), 'ebx', 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0x18), r);
    c.A(0x007b24f0, t);
    m.w32(t, 0x00beeff8);
    r.ebx = NONE;
    for (let k = 0; k < 2; k++) for (let i = 0; i < 6; i++) m.w8(u32(t + 0x68 + 6 * k + i), i === 5 ? 0 : 0xff);
    m.w32(u32(E - 4), 0);
    c.A(0x007b19f0, t, f);
    m.w32(u32(t + 0x64), NONE);
    done();
    return t;
  });

  // 00762950, 00762c60 (no object; a set of flags in two words; ret 8): how
  // many of the known ones it has; the first of them alone (edx: its second
  // word). The second word's flag 19 comes before its eighth
  const HIGH = [0, 1, 2, 3, 4, 5, 6, 7, 19, 8, 9, 10, 11, 12, 13, 14, 15, 16];
  def(0x00762950, 2, 'u8', (R, _t, a, b) => {
    save(R, R.sp, 'esi');
    let n = 0;
    for (let i = 0; i < 32; i++) n += (a >>> i) & 1;
    for (const i of HIGH) n += (b >>> i) & 1;
    return n;
  });
  def(0x00762c60, 2, 'u32', (R, _t, a, b) => {
    a = u32(a);
    R.edx = 0;
    if (a !== 0) return u32(a & -a);
    for (const i of HIGH) if ((b >>> i) & 1) { R.edx = 1 << i; return 0; }
    return 0;
  });

  // 005950c0, 005950d0: a player of a match: the first bit of his position (a
  // goalkeeper); a match: whether its clock stands
  def(0x005950c0, 0, 'u32', (R, t) => R.m.u8(u32(u32(t) + 0x882)) & 1);
  def(0x005950d0, 0, 'u32', (R, t) => (~(R.m.u32(u32(u32(t) + 0x6c8)) >>> 17) & 1));

  const HELP = { person, newMatch, deleting, listGone, room, emptied, no };
  const api = { PORTS: P, SPEC, HIT, HELP };
  if (node) module.exports = api;
  else root.CMGameDayWa1 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
