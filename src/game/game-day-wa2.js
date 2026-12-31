// W2C: the player's match, second part: what happened in it, worked out before
// it is watched (005aec90), the watching itself (005b0d00, 005ae9c0), the
// manager's own tactics as the line-up reads them. Ported from cm0304.exe
// 4.1.5 by the disassembly (docs/game-w2c.md, section 29). The rules of the
// match engine it asks are the verified ones in src/core, on the same memory.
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

  const Ma = () => (node ? require('./game-day-ma.js') : root.CMGameDayMa);
  const Inc = () => (node ? require('../core/incidents.js') : root.CMIncidents);
  const Query = () => (node ? require('../core/query.js') : root.CMQuery);
  const Player = () => (node ? require('../core/act-player.js') : root.CMActPlayer);

  const PART = 0x009824d0, NEW = 0x009740c0, GROW = 0x00401050, DELETE = 0x009740b0;
  const PEOPLE = 0x00d54efc, HEAP = 0x00eecc70, WSTR = 0x00ab53f8;
  const SERVER = 0x00d0d321, HUMANS = 0x00d0d309, DAYPART = 0x00d0d311, TEXT0 = 0x00ab6849, SEP = 0x00ac9c9c;
  const MATCH_BYTES = 0xa0f90, MATCH_NEW = 0x008e9170, SIMULATE = 0x008e3100, LINES = 0x008ecb60, INCIDENT = 0x005a6c50;
  const STR = 0x0097ac30, STR_OF = 0x0097ac50, STR_LIT = 0x0097cd70, STR_CAT = 0x0097bba0, SET = 0x0097ab00, SET_LIT = 0x0097cef0;
  const ADD = 0x0097bb70, ADD_LIT = 0x0097bdb0, END = 0x0097acb0, END_W = 0x00401290, UNWRAP = 0x009c58d0;
  const FILE8 = 0x00974400, FILE16 = 0x00974410, FILE32 = 0x00974440, FILE64 = 0x00974520;
  const copy6 = (m, to, from) => { for (let i = 0; i < 6; i++) m.w32(u32(to + 4 * i), m.u32(u32(from + 4 * i))); };

  // ---- the engine's rules, asked from outside it ------------------------------------
  const rule = (R, mt, f) => Ma().engine(R, u32(mt), m => f(m, u32(mt)));
  def(0x008ea8f0, 1, 'u8', (_R, _t, code) => Inc().goalEvent(code));
  def(0x008ea810, 1, 'u8', (_R, _t, code) => Inc().mergeStop(code));
  def(0x008d6a00, 0, 'u8', (R, mt) => rule(R, mt, (m, t) => Inc().stoppageKind(m, t) & 0xff));
  def(0x008d1c40, 0, 'u8', (R, mt) => rule(R, mt, (m, t) => Query().queryC40(m, t) & 0xff));
  def(0x008d1da0, 0, 'u8', (R, mt) => rule(R, mt, (m, t) => Query().queryDA0(m, t) & 0xff));
  def(0x008d3da0, 1, 'u8', (R, mt, time) => rule(R, mt, (m, t) => Player().periodMinute(m, t, i32(time)) & 0xff));
  // 008eadd0 (cdecl; a match, a record, where the lead and the kind go, the
  // tick of the last one, the record before): its level
  def(0x008eadd0, 6, 'u8', (R, _t, mt, ev, lead, kind, last, prev) => {
    const r = rule(R, mt, (m, t) => Inc().importance(m, t, u32(ev), i32(last), u32(prev)));
    if (u32(kind) !== 0) R.m.w8(u32(kind), r.kind);
    if (r.delta !== null && u32(lead) !== 0) R.m.w8(u32(lead), r.delta & 0xff);
    return r.level & 0xff;
  });

  // ---- a match played for its incidents ------------------------------------------------

  // 005aec90 (cdecl; a match, the stops, the five lists, the records, the
  // least level, the texts' flags, the draws after each tick, a progress bar,
  // the tick from which to compare, a session): the match played to its end;
  // each stop, each stretch worth showing in each way of watching, each
  // record and the state of its dice after each tick kept
  def(0x005aec90, 10, null, (R, _t, mt, stops, lists, records, least, flags, draws, bar, from, session) => {
    const m = R.m, E = R.sp, A = u32((E - 4) & ~7), S = u32(A - 0x1c8);
    [mt, stops, lists, records, draws, bar, session] = [mt, stops, lists, records, draws, bar, session].map(u32);
    save(R, E, 'ebp');
    const done = seh(R, A, 0x00a5ead1);
    save(R, u32(A - 0x1bc), 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: mt, ebp: u32(E - 4), esi: 0 }), c = caller(R, S, r);
    const L_ = o => u32(S + o), w = (o, v) => m.w32(L_(o), v), b = (o, v) => m.w8(L_(o), v), st = v => m.w32(L_(0x1c4), v);
    const M = o => m.u32(u32(mt + o)), Mi = o => m.i32(u32(mt + o));
    const TEXT = L_(0x80), OUT = L_(0x158), COUNT = L_(0x1e), COL_A = L_(0xe4), COL_B = L_(0x10c), FLAG = L_(0x52);
    const HANDLER = u32(mt + 0x5eec), RECORDS = u32(mt + 0x4086c), rec = k => u32(HANDLER + 24 * k);
    const K80 = 0x00bea5a0, ONE = 0x00ab62b8;
    const scale = () => f64(m, u32(mt + 0xa0f48));
    const tick = () => Mi(0xb0);
    const running = () => ((M(0x6c8) >>> 17) & 1) === 1;
    w(0x28, 0); w(0x30, 0); w(0x7c, 0x000f4240);
    c.A(STR, TEXT);
    st(0);
    for (let o = 0xe4; o <= 0x130; o += 4) w(o, 0);
    c.A(0x00a400ac, null, OUT, 0xc, 5, 0x00411db0, END_W);
    const over = () => (M(0x6c8) & 0xc) !== 0;
    w(0xcc, NONE); w(0xd0, NONE); st(1); w(0x78, 0); b(0x57, 0); m.w16(L_(0xd4), 0xffff);

    // the lines of a record in OUT
    const lines = (ev, fl) => c.a(LINES, null, mt, ev, OUT, COUNT, fl, COL_A, COL_B, M(0x90), FLAG);
    // the texts of the records first..last added to an incident's events
    const events = (inc, first, last, state) => {
      for (let k = first; i16(k) <= i16(last); k++) {
        m.w16(L_(0x24), k);
        const ev = rec(i16(k));
        w(0x14, ev);
        r.edi = state === 0x17 ? ev : inc; r.esi = mt;
        lines(ev, flags);
        b(0x1f, 0);
        for (let j = 0; i8(j) < m.i8(COUNT); b(0x1f, ++j)) {
          r.ebx = u32(12 * j);
          if (m.u16(u32(m.u32(L_(0x15c + 12 * j)) + 4)) === 0) continue;
          const q = r.esi = c.A(NEW, null, 0x14);
          w(0x40, q); m.w8(L_(0x1c4), state);
          if (q === 0) no(0x005b06f4);
          r.edi = u32(q + 4);
          m.w32(q, 0x00be995c);
          c.A(STR, u32(q + 4));
          m.w32(u32(q + 4), WSTR);
          r.edi = state === 0x17 ? ev : inc;
          m.w8(L_(0x1c4), 1);
          c.A(SET, u32(q + 4), L_(0x158 + 12 * j));
          m.w32(u32(q + 0x10), m.i16(ev));
          c.X(u32(inc + 0x5c), 4, q);
          r.esi = mt;
        }
      }
    };

    // one record worth showing, in one list
    const show = (L, i, ev, level, kind, lead, replay) => {
      const list0 = 0xcc + 2 * L;
      let k0 = i16(i) - i8(lead) > 0 ? i16(i - i8(lead)) : 0;
      if (k0 <= m.i16(L_(list0)) + 1) k0 = i16(m.u16(L_(list0)) + 1);
      m.w16(L_(list0), i);
      w(0x24, k0);
      let first = r.esi = rec(k0);
      r.edi = ev;
      const list = c.X(lists, 0x24, L);
      w(0x64, list);
      const talk = L === 3 || kind === 1 || (kind === 2 && L !== 1);
      const code = m.i16(ev), T = m.i32(u32(ev + 4));
      let F = m.i32(u32(first + 4)), start;
      const referee = code >= 0x1ff5 && code <= 0x1ff9, ref = M(0x78);
      // the later of the first record's tick and `back` before this one, or
      // 80 / scale before `at` when that is sooner
      const lead80 = (at, back, ra) => {
        const from0 = Math.max(F, i32(T - back)), x = at - f64(m, K80) / scale();
        return c.ftol(ra, x < from0 ? x : from0);
      };
      if (referee) {
        const whistle = m.i32(u32(ref + 0x9c)), kick = Mi(0xf8), later = kick > whistle;
        if (talk) { h('af2ca'); start = later ? m.i32(u32(ref + 0xa0)) : whistle; }
        else { h(later ? 'af22a' : 'af27b'); start = lead80(later ? m.i32(u32(ref + 0xa0)) : whistle, 0x50, later ? 0x005af270 : 0x005af2bf); }
      } else if (!talk) {
        h(level === 7 ? 'af323' : 'af378');
        start = level === 7 ? lead80(T, 0xa0, 0x005af36d) : lead80(T, 0x50, 0x005af3bf);
      } else {
        h('af3c7');
        const d = i8(lead);
        start = Math.max(i32(T - 0x50), Math.min(F, i32(T - Math.imul(Math.imul(d, d), d))));
        while (k0 > 0 && F > start) {
          F = m.i32(u32(first - 0x14));
          first = u32(first - 0x18);
          k0--;
          if (start > F) { h('af418'); start = F; break; }
        }
        r.esi = first;
        w(0x24, k0);
      }
      w(0x2c, start); r.edi = u32(start);
      const inv = f64(m, ONE) / scale();
      w64(m, L_(0x40), inv);
      let len = c.ftol(0x005af43e, inv * f64(m, K80));
      if (!talk) {
        if (level >= 6 && (L === 1 || L === 2)) {
          const y = Math.min(i8(lead) * i8(lead), L === 1 ? 0x2d : 0x1e) * 8 * inv;
          h(L === 1 ? 'af47c' : 'af4cc');
          len = c.ftol(0x005af526, len > y ? len : y);
        }
        const kick = Mi(0xf8);
        const before = (t, ra) => { const x = t - inv * f64(m, 0x00bea598); return c.ftol(ra, start < x ? start : x); };
        if (kick >= i32(start - len) && kick <= start) { h('af544'); start = before(kick, 0x005af572); }
        else if (inv * f64(m, 0x00bea590) + Mi(0x114) > start) { h('af59f'); start = Mi(0x114); }
        if (kick > start) { if (start <= i32(kick - 0x10)) { h('af5b0'); start = i32(kick - 0x10); } }
        else if (Mi(0xe8) >= i32(start - len) && Mi(0xe8) <= start) { h('af5ce'); start = before(Mi(0xe8), 0x005af5fc); }
        w(0x2c, start); r.edi = u32(start);
      }

      // the new stretch: with a replay (a goal), ended already, or open
      const now = tick();
      const way = replay ? 0 : talk || kind === 2 ? 1 : !running() && level === 7 ? 2 : 3;
      const [at, bit, s0, s1, s2] = [[0xa4, 1, 4, 5, 7], [0xb0, 2, 8, 9, 0xb], [0xd8, 4, 0xc, 0xd, 0], [0xc0, 8, 0xf, 0x10, 0x12]][way];
      h('new:' + way);
      let inc = c.A(NEW, null, 0x68);
      w(0x40, inc); m.w8(L_(0x1c4), s0);
      if (inc !== 0) {
        let end = -1, r0 = -1, r1 = -1, r2 = -1;
        if (way === 0) {
          r1 = Math.max(start, i32(now - 0x10)); r0 = Math.max(start, i32(now - 0x30)); r2 = i32(now + 4);
          if (L === 3) end = i32(Math.max(start, now) + 1);
          w(0x14, r1); w(0x18, r0); w(0x30, end);
        } else if (way !== 3) { end = i32(Math.max(start, now) + 1); w(0x30, end - 1); }
        c.A(STR_OF, L_(at), TEXT);
        w(at, WSTR);
        w(0x28, m.u32(L_(0x28)) | bit);
        m.w8(L_(0x1c4), s1);
        const minute = () => c.A(0x008d3da0, mt, M(0xac));
        const mn = way === 0 ? minute() : c.under([-1, -1, -1], minute);
        if (way === 0) b(0xbc, mn);
        const words = p => [0, 4, 8, 12, 16, 20].map(o => m.u32(u32(p + o)));
        c.A(INCIDENT, inc, L_(at), start <= 0 ? 0 : start, m.u32(L_(0x24)), ...words(first), i, ...words(ev),
          end, way === 2 ? 7 : m.u32(L_(0x53)), m.u32(L_(0x4e)), way === 0 ? m.u32(L_(0xbc)) : mn, r0, r1, r2);
      }
      w(0x18, inc);
      st(1);
      if (m.u32(L_(0x28)) & bit) {
        w(0x28, m.u32(L_(0x28)) & ~bit);
        if (way === 2) c.A(END_W, L_(at));
        else {
          w(at, WSTR);
          m.w8(L_(0x1c4), s2);
          c.A(UNWRAP, L_(at));
          m.w8(L_(0x1c4), 1);
          c.A(END, L_(at));
        }
      }

      // joined to the last ones of the list that are close enough
      const count = () => m.u16(u32(list + 8));
      const f32 = (p, o) => m.i32(u32(p + o)), fb = (p, o) => m.i8(u32(p + o));
      const gap = (last, again) => {
        const some = n => (lead !== 0 ? n : 8);
        if (L === 3 || kind === 1) return L === 1 ? some(0xa0) : L === 2 || (again && L === 4) ? some(0x50) : some(0x78);
        if (kind === 2) return L === 1 ? 0xf0 : L === 2 || (again && L === 4) ? some(0x50) : some(0x78);
        if (L === 1) return 0xf0;
        const still = p => fb(p, 0x4d) === 1 || fb(p, 0x4d) === 2;
        return still(last) || still(inc) ? 0x50 : 0xa0;
      };
      if (count() !== 0) {
        let last = r.edi = c.X(list, 0x24, i32(m.i16(u32(list + 8)) - 1));
        w(0x30, last);
        let g = gap(last, false);
        r.esi = mt;
        if (!running() && level !== 7 && fb(last, 0x4c) === 7 && L !== 3) { h('afc7a'); m.w32(u32(last + 0x48), i32(tick() + 1)); }
        let joined = 0;
        for (;;) {
          r.ebx = lo(r.ebx, joined);
          const low = i32(start - g), lend = f32(last, 0x48);
          if (f32(last, 0x10) < low && lend < low && lend !== -1) break;
          const on = running(), goal = fb(last, 0x4c) === 7;
          if (on && goal && lend > -1 && lend < start) { h('afccb'); break; }
          if (!on && goal) {
            h('afcd5');
            if (c.a(0x008ea810, HANDLER, m.u16(ev)) === 0) break;
            if (joined !== 0) break;
          }
          if (c.a(0x008ea810, HANDLER, m.u16(u32(last + 0x30))) !== 0) { h('afd14'); break; }
          r.esi = inc;
          joined = (joined + 1) & 0xff;
          b(0x77, joined); r.ebx = lo(r.ebx, joined);
          const look = L === 2 ? fb(inc, 0x4d) <= 2 && fb(last, 0x4d) <= 2 : L === 1 && fb(inc, 0x4d) === 1 && fb(last, 0x4d) === 1;
          if (look && f32(last, 0x34) !== f32(inc, 0x34) && lend > -1 && lend < f32(inc, 0x10)) { h('afd5f'); break; }
          if (f32(inc, 0x10) > f32(last, 0x10) || m.i16(u32(inc + 0x14)) > m.i16(u32(last + 0x14))) {
            h('afd7b');
            start = f32(last, 0x10);
            m.w32(u32(inc + 0x10), start); w(0x2c, start);
            m.w16(u32(inc + 0x14), m.u16(u32(last + 0x14)));
            copy6(m, u32(inc + 0x18), u32(last + 0x18));
            if (f32(last, 0x50) > -1 && f32(inc, 0x50) === -1) {
              h('afdc1');
              for (const o of [0x50, 0x54, 0x58]) m.w32(u32(inc + o), m.u32(u32(last + o)));
            }
            if (f32(last, 0x48) === -1 && running()) m.w32(u32(inc + 0x48), NONE);
          }
          if (fb(last, 0x4c) > fb(inc, 0x4c)) {
            // the new one goes into the last
            h('afdf6');
            m.w32(u32(last + 0x48), m.u32(u32(inc + 0x48)));
            m.w16(u32(last + 0x16), i);
            copy6(m, u32(last + 0x30), ev);
            for (const o of [0x50, 0x54, 0x58]) m.w32(u32(last + o), m.u32(u32(inc + o)));
            r.ebx = u32(last + 4);
            c.A(ADD_LIT, u32(last + 4), SEP);
            c.A(ADD, u32(last + 4), u32(inc + 8));
            c.X(u32(inc + 0x5c), 0x18, 1, 1);
            c.X(u32(last + 0x5c), 0x18, 1, 1);
            w(0x24, m.u16(u32(last + 0x14)));
            events(last, m.u16(u32(last + 0x14)), i, 0x13);
            c.X(inc, 0, 1);
            inc = r.esi = 0;
            w(0x18, 0);
            r.ebx = lo(r.ebx, joined);
            m.w8(u32(last + 0x4d), Math.max(fb(last, 0x4d), i8(kind)));
          } else {
            h('affdd');
            c.X(u32(last + 0x5c), 0x18, 1, 1);
            m.w8(u32(inc + 0x4d), Math.max(fb(last, 0x4d), i8(kind)));
            const s = o => m.w8(L_(0x1c4), o);
            c.A(STR_LIT, L_(0x140), SEP);
            s(0x14);
            let x = c.A(STR_CAT, u32(last + 4), L_(0x194), L_(0x140));
            r.esi = u32(inc + 4);
            s(0x15);
            x = c.A(STR_CAT, x, L_(0x1ac), u32(inc + 4));
            s(0x16);
            c.A(SET, u32(inc + 4), x);
            s(0x15);
            c.A(END, L_(0x1ac));
            s(0x14);
            c.A(END, L_(0x194));
            s(1);
            c.A(END, L_(0x140));
            c.X(list, 0x10, u32(count() - 1), 1, 1);
            r.esi = inc;
          }
          if (count() === 0) break;
          last = r.edi = c.X(list, 0x24, u32(count() - 1));
          w(0x30, last);
          if (last === 0) break;
          if (inc === 0) return;
          g = gap(last, true);
        }
      }
      if (inc === 0) return;
      h('b0187');
      r.esi = inc;
      c.X(u32(inc + 0x5c), 0x18, 1, 1);
      w(0x24, m.u16(u32(inc + 0x14)));
      events(inc, m.u16(u32(inc + 0x14)), i, 0x17);
      r.esi = inc;
      c.X(list, 4, inc);
    };

    // play has stopped: each stretch still open at a list's end is ended
    const close = () => {
      for (let L = 0; L < 5; L++) {
        w(0x20, L);
        r.edi = L;
        const list = c.X(lists, 0x24, L);
        w(0x64, list); w(0x14, 0);
        let later = 0;
        for (let j = i16(m.u16(u32(list + 8)) - 1); j >= 0; j--) {
          w(0x24, j);
          const inc = r.esi = c.X(list, 0x24, j);
          const end_ = u32(inc + 0x48), kind = m.i8(u32(inc + 0x4d)), now = tick();
          if (m.i32(end_) !== -1) break;
          const ball = M(0x423f8), per = a => f64(m, a) / scale();
          let end;
          if (L === 3 || kind === 1 || (kind === 2 && L !== 1)) { h('b04e0'); end = i32(now + 8); }
          else if (ball !== 0 && m.u8(u32(ball + 0x8ad)) !== 0) { h('b03a9'); end = i32(now - c.ftol(0x005b03ba, per(0x00bea588))); }
          else if (M(0x6c8) & 0x400) {
            h('b03d6');
            const due = Mi(0x5edc), inv = per(ONE);
            w64(m, L_(0x40), inv); w64(m, L_(0x68), now);
            const late = inv * f64(m, 0x00bea580) + now;
            w64(m, L_(0x58), late);
            const soon = inv * f64(m, 0x00bea578) + now, x = due < late ? due : late;
            w64(m, L_(0x40), soon);
            end = soon > x ? c.ftol(0x005b0443, soon) : c.ftol(0x005b0461, x);
          } else if (c.a(0x008d1c40, mt) === 0 && c.a(0x008d1da0, mt) === 0) { h('b047f'); end = i32(now + 1); }
          else {
            h('b048b');
            const land = Math.max(m.i32(u32(M(0x68) + 8)), now), x = per(0x00bea570) + now;
            end = c.ftol(0x005b04db, land < x ? land : x);
          }
          m.w32(end_, end);
          const stop = Mi(0xa8);
          r.edi = u32(stop);
          if (stop > 0 && m.i32(u32(inc + 0x10)) <= stop) {
            const x = i32(stop - c.ftol(0x005b050c, per(0x00bea568)));
            if (m.i32(end_) > x) { h('b0515'); m.w32(end_, x); }
          }
          if (later !== 0) {
            const s0 = m.i32(u32(inc + 0x10)), s1 = m.i32(u32(later + 0x10));
            if (s0 < s1) { h('b0542'); m.w32(end_, Math.min(m.i32(end_), Math.max(i32(s0 + 1), i32(s1 - 8)))); }
            else { h('b052e'); c.X(list, 0x10, j, 1, 1); }
          }
          r.esi = j;
          later = c.X(list, 0x24, j);
          r.edi = L;
          w(0x14, later);
        }
      }
    };

    let next = 0;
    if (!over()) do {
      r.ebx = mt;
      c.A(SIMULATE, mt, 0, NONE, NONE, NONE, NONE);
      if (draws !== 0) {
        r.esi = draws;
        if (i32(from) > -1 && session !== 0 && tick() <= i32(from) && tick() < m.i32(u32(draws + 8))
          && M(0x4317c) !== c.X(draws, 0x24, tick())) no(0x005aee10);       // the dice differ from the first time
        c.X(draws, 0xc, M(0x4317c), tick(), 1);
      }
      if (stops !== 0 && m.u8(u32(mt + 0x5ee8)) !== 0) {
        r.esi = stops;
        const why = m.u8(u32(mt + 0x5ee8)), home = u32(M(0x88) + 0x5a0), away = u32(M(0x8c) + 0x5a0);
        const a = m.u8(home), z = m.u8(away);
        m.w8(away, 0); m.w8(home, 0);
        const put = (o, ...x) => { x.forEach((v, k) => b(o + k, v)); c.X(stops, 4, tick(), m.u32(L_(o))); };
        if (why !== 1) { h('aef04'); put(0xa0, why, a, z, 0); }
        else if (M(0x6c8) & 8) { h('aeea4'); put(0x98, 5, 0, 0, 0); }
        else { h('aeed5'); put(0x90, 1, a, z, running() ? 0 : 1); }
      }
      if (m.i16(RECORDS) > i16(next)) {
        let quiet = 0;
        for (let i = next; i16(i) < m.i16(RECORDS); i++) {
          const ev = rec(i16(i)), prev = i16(i) === 0 ? 0 : u32(ev - 24);
          w(0x68, i); w(0x58, ev); b(0x3e, 0);
          if (m.u16(ev) === 0x2000) quiet = 1;
          b(0x3f, quiet);
          r.ebx = mt; r.esi = prev; r.edi = lo16(r.edi, m.u16(RECORDS));
          const level = i8(c.a(0x008eadd0, null, mt, ev, L_(0x13), L_(0x4e), m.u32(L_(0x7c)), prev));
          b(0x53, level);
          if (level < i8(least)) continue;
          const alone = m.u8(L_(0x13)) === 0xff;
          b(0x76, alone ? 1 : 0);
          if (m.i8(L_(0x13)) <= 0) b(0x13, 0);
          w(0x7c, tick());
          r.esi = ev;
          lines(ev, (flags & 0xff) | 2);
          const s = o => m.w8(L_(0x1c4), o);
          c.A(STR_LIT, L_(0x134), SEP);
          s(2);
          const x = c.A(STR_CAT, OUT, L_(0x1a0), L_(0x134));
          s(3);
          c.A(SET, TEXT, x);
          s(2);
          c.A(END, L_(0x1a0));
          s(1);
          c.A(END, L_(0x134));
          let replay = false;
          if (level === 7 && c.a(0x008ea8f0, null, m.u16(ev)) !== 0) {
            if (m.i8(L_(0x13)) <= 9) b(0x13, 9);
            replay = quiet === 0;
            b(0x3e, replay ? 1 : 0);
          }
          const lead = m.u8(L_(0x13)), kind = m.u8(L_(0x4e));
          for (let L = 0; L < 5; L++) {
            w(0x20, L);
            if (alone && (L === 3 || (L !== 1 && level <= 3))) continue;
            if ((L === 4 || L === 0) && !replay) continue;
            if (L === 2 && level < 5 && kind === 3) continue;
            if (L === 3 && level < 5) continue;
            r.ebx = mt;
            show(L, i, ev, level, kind, lead, replay);
          }
        }
        next = m.i16(RECORDS);
      }
      r.ebx = mt;
      if (c.a(0x008d6a00, mt) !== 0) close();
      if (bar !== 0) no(0x005b059b);                                        // the progress bar
    } while (!over());
    r.ebx = mt; r.esi = 0; r.edi = 0;
    for (let k = 0; i16(k) < m.i16(RECORDS); r.edi = ++k) {
      const p = c.A(NEW, null, 0x18);
      w(0x40, p);
      copy6(m, p, rec(k));
      c.X(records, 4, p);
    }
    if (draws !== 0 && tick() < m.i32(u32(draws + 8)) - 1) { h('b069f'); c.X(draws, 0x14, tick() + 1, m.i32(u32(draws + 8)) - 1, 1); }
    m.w8(L_(0x1c4), 0);
    c.A(0x00a3ffce, null, OUT, 0xc, 5, END_W);
    st(NONE);
    c.A(END, TEXT);
    done();
  });

  // ---- watching -------------------------------------------------------------------------

  // 00429820 (vf 0x44 of the server's game): 006174b0 of the match day
  def(0x00429820, 1, null, (R, _t, s) => {
    const day = caller(R, R.sp, regs(R, {})).A(PART, null, R.m.u8(DAYPART));
    caller(R, u32(R.sp + 8), regs(R, {})).A(0x006174b0, day, s);
  });

  // 005a5ef0 (an incident; another; ret 4): made the same, its events aside
  def(0x005a5ef0, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    save(R, E, 'esi', 'edi');
    caller(R, u32(E - 8), regs(R, { esi: t, edi: x })).A(SET, u32(t + 4), u32(x + 4));
    for (let o = 0x10; o < 0x4c; o += 4) m.w32(u32(t + o), m.u32(u32(x + o)));
    for (const o of [0x4c, 0x4d, 0x4e]) m.w8(u32(t + o), m.u8(u32(x + o)));
    for (const o of [0x50, 0x54, 0x58]) m.w32(u32(t + o), m.u32(u32(x + o)));
    return t;
  });

  // 005a5fa0 (an incident; a way of watching; ret 4): whether it is shown
  def(0x005a5fa0, 1, 'u8', (R, t, way) => {
    const level = R.m.i8(u32(u32(t) + 0x4c)), k = u32(way) & 0xff;
    return k === 4 ? (level >= 7 ? 1 : 0) : k === 2 ? (level >= 5 ? 1 : 0) : k === 3 ? 0 : 1;
  });

  // 005a6bc0 (constructor of an incident): none
  def(0x005a6bc0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a5de58);
    m.w32(u32(E - 0x10), t);
    save(R, u32(E - 0x10), 'ebx', 'esi', 'edi');
    m.w32(u32(E - 4), 0);
    m.w32(t, 0x00be9a88);
    caller(R, u32(E - 0x1c), regs(R, { ebx: 0, esi: t, edi: u32(t + 4) })).A(STR, u32(t + 4));
    m.w32(u32(t + 4), WSTR);
    m.w8(u32(t + 0x4c), 0);
    m.w32(u32(t + 0x10), NONE); m.w32(u32(t + 0x48), NONE);
    m.w32(u32(t + 0x60), 0); m.w32(u32(t + 0x64), 0); m.w32(u32(t + 0x5c), 0x00be99f8);
    done();
    return t;
  });

  // 005acd40 (a session; what happened; ret 4): told to each who watches
  def(0x005acd40, 1, null, (R, t, what) => {
    const m = R.m, E = R.sp, S = u32(E - 0x40), F = u32(S + 0x10);
    t = u32(t);
    const done = seh(R, E, 0x00a5e7b8);
    save(R, u32(E - 0x30), 'ebx', 'esi');
    const l = m.u32(u32(t + 0x3c));
    const n = m.i16(u32(l + 8)) - 1;
    if (n > -1) {                                                           // untested
      h('acd6f');
      save(R, u32(E - 0x38), 'ebp', 'edi');
      const r = regs(R, { esi: t, ebp: u32(what) }), c = caller(R, S, r);
      for (let i = n; i > -1; i--) {
        r.ebx = i;
        c.A(0x00981f20, F);
        m.w32(u32(E - 4), 0);
        const e = r.edi = c.X(l, 0x24, i);
        c.A(0x00594cb0, e, F, 0x12);
        c.A(FILE32, F, m.u32(u32(t + 0x5c)));
        c.A(FILE32, F, m.u32(u32(e + 0x20)));
        c.A(FILE8, F, what);
        c.A(FILE32, F, m.u32(u32(t + 0x68)));
        c.A(FILE32, F, m.i16(u32(l + 8)));
        c.A(0x00594cd0, e, F);
        m.w32(u32(E - 4), NONE);
        c.A(0x0097f180, F);
      }
    }
    done();
  });

  // 005acfb0 (a session; a tick, a stretch, a way of watching; ret 0xc): 240
  // ticks on, or that stretch's start when sooner
  def(0x005acfb0, 3, 'u32', (R, t, from, k, way) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi', 'edi');
    if ((u32(way) & 0xff) === 0) return 0;
    save(R, u32(E - 0xc), 'ebp');
    const r = regs(R, { ebx: u32(way), esi: t, edi: 0 }), c = caller(R, u32(E - 0x10), r);
    const list = () => c.X(m.u32(u32(t + 0x40)), 0x24, way);
    let l = list();
    r.ebp = u32(k);
    const on = i32(from + 0xf0);
    if (i16(k) >= m.i16(u32(l + 8))) return u32(on);
    l = list();
    const e = c.X(l, 0x24, k);
    return u32(e !== 0 ? Math.min(on, m.i32(u32(e + 0x10))) : on);
  });

  // 005ad010 (a session; flags; ret 4): the stretch of its way of watching it
  // is at now: past the ended ones; 2: on to the next when that has begun, 1:
  // back when this one has not
  def(0x005ad010, 1, null, (R, t, flags) => {
    const m = R.m, E = R.sp, AT = u32(u32(t) + 0x6c);
    t = u32(t);
    save(R, u32(E - 8), 'esi');
    const r = regs(R, { esi: t }), c = caller(R, u32(E - 0xc), r);
    const list = slot => { m.w8(slot, m.u8(u32(t + 0x80))); return c.X(m.u32(u32(t + 0x40)), 0x24, m.u32(slot)); };
    const size = l => m.i16(u32(l + 8)), now = () => m.i32(u32(t + 0x64));
    m.w16(AT, 0);
    if (m.i16(AT) >= size(list(u32(E - 8)))) return;
    save(R, u32(E - 0xc), 'edi');
    c.esp = u32(E - 0x10);
    let e;
    for (;;) {
      e = r.edi = c.X(list(u32(E - 4)), 0x24, m.u16(AT));
      if (m.i32(u32(e + 0x48)) > now()) break;
      m.w16(AT, m.u16(AT) + 1);
      if (m.i16(AT) >= size(list(u32(E - 8)))) return;
    }
    save(R, u32(E - 0x10), 'ebx');
    c.esp = u32(E - 0x14);
    r.ebx = lo(r.ebx, flags);
    if ((u32(flags) & 2) && m.i16(AT) < size(list(u32(E + 4))) - 1) {
      const l = list(u32(E + 4));
      const s = m.i32(u32(c.X(l, 0x24, (m.u16(AT) + 1) & 0xffff) + 0x10));
      if (s < m.i32(u32(e + 0x48)) && s <= now()) { h('ad104'); m.w16(AT, m.u16(AT) + 1); return; }
    }
    if ((u32(flags) & 1) && m.u16(AT) !== 0 && m.i32(u32(e + 0x10)) > now()) { h('ad129'); m.w16(AT, m.u16(AT) - 1); }
  });

  // 005ad190 (a session; a stop; ret 4): who manages a side that stops there is
  // asked for his changes. al: someone was
  def(0x005ad190, 1, 'u8', (R, t, stop) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28), SRV = 0x00d51294, ONCE = 0x00d51298;
    t = u32(t); stop = u32(stop);
    const done = seh(R, E, 0x00a5e7fe);
    save(R, u32(E - 0x18), 'ebx', 'ebp', 'esi');
    const r = regs(R, { ebx: 1, ebp: t }), c = caller(R, u32(E - 0x24), r);
    if (!(m.u8(ONCE) & 1)) {
      m.w32(ONCE, m.u32(ONCE) | 1);
      m.w32(u32(E - 4), 0);
      m.w32(SRV, c.A(PART, null, m.u8(SERVER)));
      m.w32(u32(E - 4), NONE);
    }
    save(R, u32(E - 0x24), 'edi');
    c.esp = S;
    r.edi = stop;
    let any = 0;
    m.w8(u32(S + 0x13), 0); m.w32(u32(S + 0x14), 0);
    const l = m.u32(u32(t + 0x3c));
    for (let i = 0; i16(i) < m.i16(u32(l + 8)); m.w32(u32(S + 0x14), ++i)) {   // untested
      h('ad204');
      const e = r.esi = c.X(l, 0x24, i);
      const e_ = (o, v) => m.w8(u32(e + o), v), all = m.u8(u32(stop + 7));
      const his = side => c.X(m.u32(SRV), 0x40, e, m.u32(u32(m.u32(u32(m.u32(u32(t + 8)) + side)) + 0x4a8)), u32(S + 0x18)) & 0xff;
      if ((all !== 0 || m.u8(u32(stop + 5)) !== 0) && his(0x88) !== 0) {
        e_(0x30, 2); e_(0x32, 0); e_(0x31, all);
        m.w8(u32(stop + 5), 0); any = 1;
      }
      if ((all !== 0 || m.u8(u32(stop + 6)) !== 0) && his(0x8c) !== 0) {
        if (m.u8(u32(e + 0x30)) === 2 && m.u8(u32(e + 0x32)) === 0) e_(0x33, 1);
        else { e_(0x30, 2); e_(0x32, 1); e_(0x31, all); m.w8(u32(stop + 6), 0); any = 1; }
      }
      m.w8(u32(S + 0x13), any);
    }
    m.w8(u32(stop + 7), 0);
    if (any) m.w8(u32(t + 0x83), 1);
    done();
    return any;
  });

  // 005ad300 (a session): whether someone in it still makes his changes
  def(0x005ad300, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    if (m.u8(u32(t + 0x82)) === 0) return 0;
    save(R, u32(E - 4), 'edi');                                             // untested
    const r = regs(R, { esi: t, edi: 0 }), c = caller(R, u32(E - 8), r), l = m.u32(u32(t + 0x3c));
    for (let i = 0; i16(i) < m.i16(u32(l + 8)); r.edi = ++i) if (m.u8(u32(c.X(l, 0x24, i) + 0x30)) === 2) return 1;
    m.w8(u32(t + 0x82), 0);
    return 0;
  });

  // 005ae370 (a session; where the tick it is at, the tick to show, the tick
  // to know go; ret 0xc): held back to the next stop. al: the stop's kind
  def(0x005ae370, 3, 'u8', (R, t, now, show, know) => {
    const m = R.m, E = R.sp, AT = u32(u32(t) + 0x70);
    [t, now, show, know] = [t, now, show, know].map(u32);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: know, ebp: show, edi: t }), c = caller(R, u32(E - 0x10), r);
    const l = m.u32(u32(t + 0x48));
    for (; m.i32(AT) < m.i32(u32(l + 8)); m.w32(AT, m.i32(AT) + 1)) {
      const s = r.esi = c.X(l, 0x1c, m.u32(AT));
      const at = m.i32(s), kind = m.u8(u32(s + 4));
      if (at > m.i32(show)) {
        if (kind === 3) { h('ae409'); m.w32(know, at); m.w32(show, at); m.w32(now, at); }
        else if (m.i32(know) > at) { h('ae422'); m.w32(know, at); }
        return 0;
      }
      if (at < m.i32(now)) continue;
      if (kind === 5 || kind === 1) {
        h('ae44e');
        m.w32(know, at); m.w32(show, at);
        if (m.i32(now) !== at) return 0;
        r.ebx = u32(at - 1);
        m.w32(s, at - 1);
        c.A(0x005ad190, t, s);
        if (c.a(0x005ad300, t) !== 0) m.w8(u32(t + 0x83), 1);
        return m.u8(u32(s + 4));
      }
      if (kind === 2) {
        h('ae3c9');
        m.w32(know, at); m.w32(show, at);
        if (c.a(0x005ad190, t, s) !== 0) { h('ae42c'); m.w32(s, m.u32(s) - 1); return m.u8(u32(s + 4)); }   // untested
        if (c.a(0x005ad300, t) !== 0) { h('ae43b'); m.w32(s, m.u32(s) - 1); m.w8(u32(t + 0x83), 1); return m.u8(u32(s + 4)); }  // untested
      }
    }
    return 0;
  });

  // no incident: the fields 005ae9c0 and 005b0d00 give one that has none
  function noIncident(m, c, x) {
    c.A(SET_LIT, u32(x + 4), TEXT0);
    m.w32(u32(x + 0x10), NONE);
    for (const o of [0x14, 0x16, 0x18, 0x30]) m.w16(u32(x + o), 0xffff);
    for (const o of [0x48, 0x58, 0x54, 0x50]) m.w32(u32(x + o), NONE);
    m.w8(u32(x + 0x4c), 0); m.w8(u32(x + 0x4d), 3); m.w8(u32(x + 0x4e), 0);
  }

  // 005ae9c0 (a session; where the tick to show up to, the tick to know up to,
  // the view, the first record and the incident go; ret 0x14): what is shown
  // next: the match, or on to the next stretch
  def(0x005ae9c0, 5, null, (R, t, show, know, view, first, out) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    [t, show, know, view, first, out] = [t, show, know, view, first, out].map(u32);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: 2, esi: t }), c = caller(R, S, r);
    const now = () => m.i32(u32(t + 0x64)), way = () => m.u8(u32(t + 0x80)), at = u32(t + 0x6c);
    c.A(0x005ad010, t, 2);
    const list = () => { m.w8(u32(S + 0x10), way()); return c.X(m.u32(u32(t + 0x40)), 0x24, m.u32(u32(S + 0x10))); };
    let e = 0;
    if (m.i16(at) < m.i16(u32(list() + 8))) e = c.X(list(), 0x24, m.u16(at));
    r.ebp = e;
    const f = o => m.i32(u32(e + o));
    if (e !== 0 && now() >= f(0x10)) {
      const kind = m.u8(u32(e + 0x4d));
      if (way() !== 0 && !(kind === 3 && c.a(0x005a5fa0, e, way()) !== 0) && !(kind === 2 && way() === 1 && c.a(0x005a5fa0, e, 1) !== 0)
        && way() === 2 && kind === 3) {
        h('aea79');
        m.w8(view, 2); m.w32(show, f(0x48)); m.w16(first, m.u16(u32(e + 0x14)));
        r.edi = show;
      } else {
        const full = way() === 0 || (kind === 3 && way() !== 3 && (way() !== 2 || m.i8(u32(e + 0x4c)) >= 5) && (way() !== 4 || m.i8(u32(e + 0x4c)) >= 7))
          || (kind === 2 && way() === 1);
        h(full ? 'aeadc' : 'aeac4');
        m.w8(view, full ? 1 : 3);
        m.w32(show, full ? f(0x48) : Math.min(i32(now() + 0x28), f(0x48)));
        r.edi = show;
        m.w32(know, c.A(0x005acfb0, t, m.u32(show), (m.u16(at) + 1) & 0xffff, way()));
        m.w16(first, m.u16(u32(e + 0x14)));
      }
    } else {
      if (way() !== 0) { h('aeb33'); m.w32(show, i32(now() + 0x1e0)); m.w8(view, 2); }
      else { h(e !== 0 ? 'aeaaf' : 'aeb1c'); m.w32(show, e !== 0 ? f(0x10) : i32(now() + 0xf0)); m.w8(view, 1); }
      if (e !== 0 && m.i32(show) > f(0x10)) { h('aeb53'); m.w32(show, f(0x10)); }
      m.w16(first, 0xffff);
      r.edi = show;
    }
    r.ebx = NONE;
    if (m.i32(know) < m.i32(show)) m.w32(know, m.u32(show));
    const stop = c.a(0x005ae370, t, u32(t + 0x64), show, know);
    const l = m.u32(u32(t + 0x3c));
    const reset = () => { for (let i = 0; i16(i) < m.i16(u32(l + 8)); i++) { r.edi = i; m.w32(u32(c.X(l, 0x24, i) + 0x20), 0); } r.edi = Math.max(0, m.i16(u32(l + 8))); };
    if (stop === 5) {
      h('aeb7c');
      const server = c.A(PART, null, m.u8(SERVER));
      r.ebx = server;
      reset();
      m.w32(u32(t + 0x5c), 5);
      c.A(0x005acd40, t, 5);
      c.X(server, 0x44, t);
      m.w8(u32(t + 0x74), 1); m.w8(u32(t + 0xa0), 5);
      r.ebx = NONE;
      m.w8(u32(t + 0x84), 1);
    } else if (stop === 1) {
      h('aebe6');
      reset();
      m.w32(u32(t + 0x5c), 3);
      c.A(0x005acd40, t, 1);
      m.w8(u32(t + 0xa0), 1); m.w8(u32(t + 0x84), 1);
    }
    if (e !== 0) c.A(0x005a5ef0, out, e);
    else { r.esi = out; noIncident(m, c, out); }
  });

  // 005b0d00 (a session; whether it goes on, one of those who watch or 0 all;
  // ret 8): what is shown next, sent to those who watch
  def(0x005b0d00, 2, null, (R, t, on, who) => {
    const m = R.m, E = R.sp, S = u32(E - 0xc0), X = u32(S + 0x4c), F = u32(S + 0x28);
    t = u32(t); who = u32(who); on = u32(on) & 0xff;
    const done = seh(R, E, 0x00a5eb33);
    save(R, u32(E - 0xb4), 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t, edi: NONE }), c = caller(R, S, r);
    r.ebx = lo(r.ebx, on);
    const L_ = o => u32(S + o), b = (o, v) => m.w8(L_(o), v), flag = o => m.u8(u32(t + o));
    m.w32(L_(0x18), NONE);
    b(0x10, 2); b(0x1c, on ? 0 : 1); b(0x24, on ? 0 : 1); b(0xf, 0);
    c.A(0x005a6bc0, X);
    m.w32(u32(E - 4), 0);
    const end = () => { m.w32(u32(E - 4), NONE); c.A(0x005a6d60, X); done(); };
    if (flag(0x83) !== 0 && on) {                                           // untested
      h('b0d67');
      m.w8(u32(t + 0x83), 0); m.w8(u32(t + 0x84), 1);
      c.X(c.A(PART, null, m.u8(SERVER)), 0x5c, 0);
      if (c.a(0x005ae490, t, 2) !== 0) { end(); return; }
    } else if (!on && who !== 0 && m.u8(u32(who + 0x33)) !== 0) {           // untested
      h('b0db6');
      m.w8(u32(who + 0x33), 0); m.w8(u32(who + 0x30), 2); m.w8(u32(who + 0x32), 1);
      if (c.a(0x005ae490, t, 2) !== 0) { end(); return; }
    }
    if (on) c.A(0x005ae9c0, t, L_(0x14), L_(0x18), L_(0x10), L_(0x20), X);
    else { h('b0dfd'); noIncident(m, c, X); m.w32(L_(0x14), m.u32(u32(t + 0x64))); }   // untested
    const know = r.ebx = on ? m.u32(L_(0x18)) : m.u32(u32(t + 0x64));
    const l = m.u32(u32(t + 0x3c));
    const n = m.i16(u32(l + 8)) - 1;
    save(R, S, 'ebp');
    if (n > -1) {                                                           // untested
      h('b0e70');
      c.esp = u32(S - 4);
      for (let i = n; i > -1; i--) {
        r.ebp = i;
        c.A(0x00981f20, F);
        m.w8(u32(E - 4), 1);
        const e = r.edi = c.X(l, 0x24, i);
        if (who === 0 || who === e) {
          c.A(0x00594cb0, e, F, 0x13);
          c.A(0x005a5fd0, X, F);
          c.A(FILE32, F, m.u32(u32(t + 0x64)));
          c.A(FILE32, F, m.u32(L_(0x14)));
          c.A(FILE32, F, know);
          c.A(FILE8, F, flag(0x80));
          c.A(FILE8, F, m.u32(L_(0x10)));
          c.A(FILE8, F, flag(0x81));
          c.A(0x009744e0, F, m.u32(u32(t + 0x78)), m.u32(u32(t + 0x7c)));
          c.A(FILE8, F, m.u32(u32(t + 0x5c)) === 5 ? 1 : 0);
          c.A(FILE8, F, m.u32(L_(0x24)));
          c.A(FILE8, F, m.u32(L_(0x1c)));
          c.A(0x00594cd0, e, F);
          c.A(0x00594ea0, e, 0, u32(t + 0x60));
        }
        if (m.u16(u32(e + 4)) === 0xffff) b(0xf, 1);
        m.w8(u32(E - 4), 0);
        c.A(0x0097f180, F);
      }
      c.esp = S;
      r.edi = NONE;
    }
    if (on) { c.X(u32(t + 0x90), 0x18, 1, 1); m.w32(u32(t + 0x64), know); }
    if (m.u8(L_(0xf)) !== 0) {                                              // untested
      h('b0fbe');
      const server = c.A(PART, null, m.u8(SERVER)), view = m.u8(L_(0x10));
      c.X(server, 0x5c, view === 1 || view === 0 ? 1 : 0);
    }
    if (m.u32(u32(t + 0x64)) === m.u32(L_(0x14)) && flag(0x83) !== 0 && flag(0x84) !== 0) { h('b1008'); c.A(0x005ae490, t, 2); }  // untested
    end();
  });

  // 006174b0 (the match day; a session; ret 4): its match is over: its group
  // marked, the match read from the session's stream and its result taken
  def(0x006174b0, 1, null, (R, t, s) => {
    const m = R.m, E = R.sp, S = u32(E - 0x24);
    t = u32(t); s = u32(s);
    const done = seh(R, E, 0x00a67b8b);
    save(R, u32(E - 0x14), 'ebx', 'ebp', 'esi', 'edi');
    const key = m.u32(u32(m.u32(u32(m.u32(u32(s + 8)) + 0x90)) + 0x14));
    const r = regs(R, { ebx: t, ebp: key }), c = caller(R, S, r);
    const humans = c.A(PART, null, m.u8(HUMANS));
    m.w32(u32(S + 0x10), humans);
    r.esi = 0; r.edi = u32(t + 0x60);
    for (let i = 0; i16(i) < m.i16(u32(t + 0x68)); r.esi = ++i) {
      const g = c.X(u32(t + 0x60), 0x24, i);
      if (m.u32(u32(m.u32(g) + 0x10)) === key) { m.w8(u32(g + 0x1c), 1); break; }
    }
    let mt = c.A(NEW, null, MATCH_BYTES);
    if (mt !== 0) m.fill(mt, MATCH_BYTES, 0);
    r.edi = u32(mt + MATCH_BYTES);
    m.w32(u32(S + 0x14), mt); m.w32(u32(E - 4), 0);
    if (mt !== 0) mt = c.A(MATCH_NEW, mt, 0);
    r.esi = mt;
    const F = r.edi = u32(s + 0xc);
    m.w32(u32(E - 4), NONE);
    c.X(F, 8, 0);
    if (c.x(mt, 8, F) !== 0) {
      h('17576');
      c.A(0x00617380, t, mt, 0);
      c.X(mt, 0, 1);
      c.A(0x00439ef0, humans, 1);
    }
    done();
  });

  // ---- the manager's own tactics ------------------------------------------------------

  // one of the game's people by its number
  function person(m, c, i) {
    if (i === NONE) return 0;
    const L = m.u32(PEOPLE);
    if (i32(i) < m.i32(u32(L + 0x14))) return c.X(u32(L + 0xc), 0x24, i);
    return i32(i) < m.i32(u32(m.u32(L) + 8)) ? c.X(m.u32(L), 0x24, i) : 0;
  }

  // 006a6930 (cdecl; a place in a line-up, a club): its player, or 0, and the
  // place emptied, when he is not that club's any more
  def(0x006a6930, 2, 'u32', (R, _t, at, club) => {
    const m = R.m, E = R.sp;
    at = u32(at); club = u32(club);
    save(R, E, 'ebp');
    const r = regs(R, { ebp: at }), c = caller(R, u32(E - 4), r);
    const id = m.u32(at);
    if (i32(id) < 0) return 0;
    const q = person(m, c, id);
    save(R, u32(E - 4), 'esi');
    c.esp = u32(E - 8);
    const p = c.A(0x007220f0, q);
    r.esi = p;
    if (p === 0) { h('a697b'); return 0; }                                  // untested
    save(R, u32(E - 8), 'ebx');
    c.esp = u32(E - 0xc);
    r.ebx = club;
    const x = u32(p + m.u32(u32(m.u32(u32(p + 4)) + 4)) + 4);
    if (m.u8(u32(club + 0x24)) === 1) {                                     // a nation
      h('a6997');
      if (c.X(x, 0x84) === club || c.x(x, 0x144) !== 0) return p;
      m.w32(at, NONE);
      return 0;
    }
    save(R, u32(E - 0xc), 'edi');
    c.esp = u32(E - 0x10);
    const a = r.edi = c.X(x, 0x90), b = c.A(0x00723c90, x), key = m.u32(u32(club + 0x1c));
    if (a !== 0 && m.u32(u32(a + 0x1c)) === key) return p;
    if (b !== 0 && m.u32(u32(b + 0x1c)) === key) { h('a69fa'); return p; }
    h('a69fc');                                                             // untested
    if (i8(c.X(x, 0xc4, club)) > -1) return p;
    r.edi = m.u32(p);
    if (c.x(p, 0x4c, c.A(0x0074d2e0, club)) !== 0) return p;
    m.w32(at, NONE);
    return 0;
  });

  // 006a7490 (the tactics; a club, a place, which manager's; ret 0xc): the
  // player of that place
  def(0x006a7490, 3, 'u32', (R, t, club, k, who) => {
    const E = R.sp;
    club = u32(club);
    save(R, E, 'esi');
    if (club === 0) return 0;                                               // untested
    save(R, u32(E - 4), 'ebx');
    const r = regs(R, { esi: club }), c = caller(R, u32(E - 8), r);
    r.ebx = lo(r.ebx, k);
    if (i8(k) < 0 || i8(k) >= 0x17) return 0;                               // untested
    const y = c.A(0x006a6b20, t, club, who);
    if (y === 0) return 0;                                                  // untested
    return c.A(0x006a6930, null, u32(y + 4 * i8(k) + 4), club);
  });

  // 008bd080 (a tactic; a place; ret 4): ax: its second position
  def(0x008bd080, 1, 'u32', (R, t, k) => {
    const o = Math.imul(i8(k), 0x52);
    return lo16(o, R.m.u16(u32(u32(t) + o + 0x66)));
  }, { mask: 0xffff });

  // 008be720 (the roles of a line-up; a role, a place in it; ret 8): who
  def(0x008be720, 2, 'u32', (R, t, role, k) => {
    const m = R.m, n = i8(role);
    t = u32(t);
    if (n < 0 || n >= 8 || i16(k) < 0 || i16(k) >= m.i16(u32(t + 12 * n + 0xc))) return NONE;
    return caller(R, R.sp, regs(R, {})).X(u32(t + 12 * n + 4), 0x24, k);
  });

  // 008be860 (the same; a role; ret 4): ax: how many
  def(0x008be860, 1, 'u32', (R, t, role) => {
    const n = i8(role);
    if (n < 0 || n >= 8) return lo16(R.eax || 0, 0xffff);                   // untested
    return lo16(3 * (n + 1), R.m.u16(u32(u32(t) + 12 * (n + 1))));
  }, { mask: 0xffff });

  // 008c5370 (a line-up): its captain: the first of role 7 among the eleven
  def(0x008c5370, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, B = u32(u32(t) + 0x60), CAPTAIN = u32(u32(t) + 0xc4);
    t = u32(t);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: B, esi: t, edi: 0 }), c = caller(R, u32(E - 0xc), r);
    m.w32(CAPTAIN, NONE);
    const n = () => i16(c.A(0x008be860, B, 7));
    if (n() > 0) for (let i = 0; ;) {
      const id = c.A(0x008be720, B, 7, i);
      if (id !== NONE) {
        let k = 0;
        while (k < 0x17 && m.u32(u32(t + 4 * k + 4)) !== id) k++;
        if (k < 0xb) { m.w32(CAPTAIN, id); break; }
      }
      r.edi = ++i;
      if (i16(i) >= n()) break;
    }
    const id = m.i32(CAPTAIN);
    if (id < 0) return 0;
    const s = caller(R, E, regs(R, {}));
    return person(m, s, u32(id));
  });

  // ---- written to a stream ------------------------------------------------------------

  // 0071d5d0, 00787f70: the bytes of a player's match record, of a person's
  def(0x0071d5d0, 1, 'u8', (R, t, F) => {
    const m = R.m, E = R.sp;
    t = u32(t); F = u32(F);
    save(R, E, 'ebx', 'edi');
    const r = regs(R, { ebx: F, edi: t }), c = caller(R, u32(E - 8), r);
    if (c.a(FILE8, F, m.u8(u32(t + 0x4d))) === 0) return 0;                 // untested
    save(R, u32(E - 8), 'esi');
    c.esp = u32(E - 0xc);
    for (let i = r.esi = 0; i < 0x41; r.esi = ++i) if (c.a(FILE8, F, m.u8(u32(t + i + 0xc))) === 0) return 0;
    return 1;
  });
  def(0x00787f70, 1, 'u8', (R, t, F) => {
    const m = R.m, E = R.sp;
    t = u32(t); F = u32(F);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: F, edi: t }), c = caller(R, u32(E - 0xc), r);
    for (let i = r.esi = 0; i < 0x1c; r.esi = ++i) c.A(FILE8, F, m.u8(u32(t + i + 0xc)));
    return 1;
  });

  // 008bc170: a place of a tactic: its arrows, its positions, its orders
  def(0x008bc170, 1, 'u8', (R, t, F) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18);
    t = u32(t); F = u32(F);
    save(R, u32(E - 8), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: t }), c = caller(R, S, r);
    const b = o => c.a(FILE8, F, m.u8(u32(t + o))) !== 0, w = o => c.a(FILE16, F, m.u16(u32(t + o))) !== 0;
    const q = o => c.a(FILE64, F, m.u32(u32(t + o)), m.u32(u32(t + o + 4))) !== 0;
    m.w8(u32(S + 0x13), 0);
    for (let x = 0; x < 2; m.w8(u32(S + 0x13), ++x)) {
      m.w8(u32(S + 0x12), 0); m.w32(u32(S + 0x14), 3 * x);
      for (let y = 0; y < 3; m.w8(u32(S + 0x12), ++y)) {
        r.edi = u32((y + 3 * x) << 2);
        r.ebx = lo(r.ebx, 0);
        for (let z = 0; z < 4; r.ebx = lo(r.ebx, ++z)) {
          const i = r.esi = u32(z + r.edi);
          if (!b(2 * i + 4) || !b(2 * i + 5)) return 0;
        }
      }
    }
    r.esi = F;
    return w(0x34) && w(0x36) && b(0x3b) && q(0x3c) && b(0x4d) && b(0x4c) && q(0x44) && b(0x4e) && b(0x4f) && b(0x50) ? 1 : 0;
  });

  // 008bc880: a tactic's team orders
  def(0x008bc880, 1, 'u8', (R, t, F) => {
    const m = R.m, E = R.sp;
    t = u32(t); F = u32(F);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: t, edi: F }));
    return c.a(FILE32, F, m.u32(u32(t + 4))) !== 0 && c.a(FILE64, F, m.u32(u32(t + 8)), m.u32(u32(t + 0xc))) !== 0 ? 1 : 0;
  });

  // 008bcc10: a tactic: its three names, its number, the eleven places, its
  // orders
  def(0x008bcc10, 1, 'u8', (R, t, F) => {
    const m = R.m, E = R.sp;
    t = u32(t); F = u32(F);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: F }), c = caller(R, u32(E - 8), r);
    const part = o => c.x(u32(t + o), 4, F) !== 0;
    if (!part(6) || !part(0x12) || !part(0x1e) || c.a(FILE32, F, m.u32(u32(t + 0x2a))) === 0 || c.a(FILE8, F, m.u8(u32(t + 0x2e))) === 0) return 0;
    save(R, u32(E - 8), 'ebx');
    c.esp = u32(E - 0xc);
    r.ebx = lo(r.ebx, 0);
    for (let k = 0; k < 0xb; r.ebx = lo(r.ebx, ++k)) if (!part(0x52 * k + 0x30)) return 0;
    return part(0x3b6) ? 1 : 0;
  });

  // 008be890: a line-up's roles: each one's players, the captain, eleven bytes
  def(0x008be890, 1, 'u8', (R, t, F) => {
    const m = R.m, E = R.sp;
    t = u32(t); F = u32(F);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: F, edi: t }), c = caller(R, u32(E - 0x10), r);
    c.A(FILE16, F, NONE);
    r.ebx = lo(r.ebx, 0);
    for (let k = 0; k < 8; r.ebx = lo(r.ebx, ++k)) {
      const n = () => m.u16(u32(t + 12 * (k + 1)));
      c.A(FILE16, F, lo16(3 * (k + 1), n()));
      r.esi = 0;
      for (let i = 0; i16(i) < i16(n()); r.esi = ++i) if (c.a(FILE32, F, c.X(u32(t + 12 * k + 4), 0x24, i)) === 0) return 0;
    }
    if (c.a(FILE32, F, m.u32(u32(t + 0x64))) === 0) return 0;
    for (let k = 0; k < 0xb; k++) { r.ebx = lo(r.ebx, k); if (c.a(FILE8, F, m.u8(u32(t + k + 0x68))) === 0) return 0; }
    return 1;
  });

  // ---- small things --------------------------------------------------------------------

  // 007cf3b0 (an array; a value; ret 4): put at its end; eax: its place
  def(0x007cf3b0, 1, 'u32', (R, t, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const n = m.u32(u32(t + 8));
    caller(R, u32(E - 4), regs(R, { esi: t })).A(0x007f2260, t, u32(n + 1), 0);
    m.w32(u32(m.u32(u32(t + 4)) + 4 * n), v);
    m.w32(u32(t + 8), n + 1);
    return n;
  });

  // 007f2260 (an array; a size, whether the new places are emptied; ret 8)
  def(0x007f2260, 2, null, (R, t, n, clear) => {
    const m = R.m, E = R.sp;
    t = u32(t); n = u32(n);
    save(R, E, 'esi', 'edi');
    const c = caller(R, u32(E - 8), regs(R, { esi: n, edi: t }));
    const p = c.A(GROW, HEAP, m.u32(u32(t + 4)), u32(4 * n));
    m.w32(u32(t + 4), p);
    const was = m.u32(u32(t + 8));
    if ((u32(clear) & 0xff) !== 0 && n !== was) m.fill(u32(p + 4 * was), u32(4 * (n - was)), 0);
  });

  // 008c1b70 (a record of a match): eax 1: a goal of its own kind or a penalty
  def(0x008c1b70, 0, 'u32', (R, t) => { const k = R.m.u8(u32(u32(t) + 6)); return k === 1 || k === 3 ? 1 : 0; });

  // 008c4b60: a text at +4 taken down
  def(0x008c4b60, 0, null, (R, t) => { caller(R, u32(R.sp + 4), regs(R, {})).A(END_W, u32(t + 4)); });

  // 00975c40 (a date; a packed one; ret 4)
  def(0x00975c40, 1, null, (R, t, v) => {
    R.m.w16(u32(t + 6), (u32(v) >>> 17) & 0x7fff);
    R.m.w16(u32(t + 4), (u32(v) >>> 8) & 0x1ff);
  });

  // 00977ed0 (a text's node; a place, a character; ret 8): where it is next,
  // the text's length when nowhere
  def(0x00977ed0, 2, 'u32', (R, t, at, ch) => {
    const m = R.m, x = m.u32(t), n = m.u16(u32(x + 4)), p = m.u32(u32(x + 8));
    save(R, R.sp, 'esi');
    for (let i = i32(at); i < n; i++) if (m.u16(u32(p + 2 * i)) === (u32(ch) & 0xff)) return i;
    return n;
  });

  // 00988db0 (cdecl; an option by value, where its value goes): whether the
  // program's command line has it
  def(0x00988db0, 4, 'u8', (R, _t, _vt, node_) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18);
    const done = seh(R, E, 0x00a8aed0);
    const r = regs(R, {}), c = caller(R, S, r);
    m.w32(u32(E - 4), 0);
    c.A(STR_LIT, S, 0x00ae2d84);
    m.w8(u32(E - 4), 1);
    const x = u32(node_), text = m.u32(u32(x + 8));
    const none = () => {
      m.w8(u32(E - 4), 0);
      c.A(END, S);
      m.w32(u32(E - 4), NONE);
      c.A(END, u32(E + 4));
      done();
      return 0;
    };
    if (text === 0) return none();                                          // untested
    save(R, S, 'esi', 'edi');
    c.esp = u32(S - 8);
    const n = m.u16(u32(x + 4)), ch = p => m.u16(u32(p));
    let p = m.u32(0x00eef0f8);
    r.edi = m.u32(0x00ab515c);
    const out = () => { r.esi = u32(p); return none(); };
    for (;;) {
      if (R.wcsncmp(p, text, n) === 0 && (ch(p + 2 * n) === 0 || ch(p + 2 * n) === 0x20)) {
        if (ch(p) === 0) return out();
        no(0x00988f28);                                                     // the option is there
      }
      let q = false;
      if (ch(p) === 0) return out();
      // past the word, then past the blanks (quoted ones are part of a word)
      const past = stop => {
        for (;;) {
          const k = ch(p);
          if (stop(k)) return true;
          if (k === 0x5c) p += 2;
          else if (k === 0x22) q = !q;
          if (ch(p) === 0) return false;
          p += 2;
          if (ch(p) === 0) return false;
        }
      };
      if (!past(k => k === 0x20 && !q) || !past(k => k !== 0x20 && !q)) return out();
    }
  });

  // 00995330 (cdecl; a key, a name, where its text goes): a setting of the
  // program in the registry; there is none here (RegOpenKeyExA: 2)
  def(0x00995330, 3, 'u8', (R, _t, key, name) => {
    const m = R.m, E = R.sp, S = u32(E - 0x1054), T = u32(S + 0x1c), ERASE = 0x009740b0;
    key = u32(key); name = u32(name);
    const done = seh(R, E, 0x00a8b9a1);
    save(R, u32(E - 0x1048), 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: 0 }), c = caller(R, S, r);
    m.w8(u32(S + 0xf), 0); m.w32(u32(S + 0x18), 1);
    c.A(STR, T);
    m.w32(u32(E - 4), 0);
    r.esi = key;
    const empty = c.a(0x0097a690, key) !== 0;
    r.edi = name;
    if ((empty && c.a(0x0097a690, name) !== 0) || c.a(0x00994b90, null, key, T) === 0) {   // untested
      h('953a6');
      m.w32(u32(E - 4), NONE);
      c.A(END, T);
      done();
      return 0;
    }
    c.A(0x009784b0, u32(S + 0x838), u32(S + 0x20));
    m.w8(u32(E - 4), 1);
    c.A(0x009784b0, u32(S + 0x28), name !== 0 ? u32(name + 4) : 0);
    m.w8(u32(E - 4), 2);
    save(R, S, 'ebp');
    c.esp = u32(S - 4);
    const wide = m.u32(u32(S + 0x1040));
    m.w32(u32(S - 0x1c), 0x00995435);
    c.under([0x80000001, u32((wide !== 0 ? wide : u32(S + 0x83c)) + 1), 0, 0x000f003f, u32(S + 0x14)], () => 0);
    r.eax = 2;
    m.w8(u32(E - 4), 1);
    if (m.u32(u32(S + 0x830)) !== 0) c.A(ERASE, null, m.u32(u32(S + 0x830)));
    m.w8(u32(E - 4), 0);
    if (wide !== 0) c.A(ERASE, null, wide);
    m.w32(u32(E - 4), NONE);
    c.A(END, T);
    done();
    return 0;
  });

  // 009955c0 (cdecl; the same, a number)
  def(0x009955c0, 3, 'u8', (R, _t, key, name, out) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18);
    const done = seh(R, E, 0x00a8b9b8);
    const c = caller(R, S, regs(R, {}));
    c.A(STR, S);
    m.w32(u32(E - 4), 0);
    const there = c.a(0x00995330, null, key, name, S) !== 0;
    if (there) { h('95605'); m.w32(u32(out), c.A(0x0097a0f0, S)); }         // untested
    m.w32(u32(E - 4), NONE);
    c.A(END, S);
    done();
    return there ? 1 : 0;
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node) module.exports = api;
  else root.CMGameDayWa2 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
