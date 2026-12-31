// W2C: what a player does, asked of the running game without its client.
//
// The original's screens run in a client process and talk to the game over
// messages. Here the same functions of the game are called directly, between
// two passes of the main loop (docs/game-w2c.md, section 29): the line-up is
// the manager's own tactic, moved by 006a78b0 and 006a6f10 and checked by
// 00530a70; a watched match is stepped by 005b0d00, held and let go by
// 005b1590, changed by 005b11e0 with the records of docs/match-commands.md.
//
// open(R, { game }) -> a client on a runtime with every port registered,
// between two passes. R.sp is the main loop's stack position. Nothing here
// keeps a copy of the game's state: every answer is read when it is asked for.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const Commands = () => (node ? require('../io/match-commands.js') : root.CMMatchCommands);
  const Adapter = () => (node ? require('./game-day-ma.js') : root.CMGameDayMa);

  const u32 = v => v >>> 0;
  const NONE = 0xffffffff, PLACES = 23;
  const FIXTURE = 0x00ae4b00, PROCESSES = 0x00eee4fc, DELIVER = 0x009984b0, NOTHING = 0x00401870, SCREENS = [1, 2];
  const DAY = 0x00d54f9c, YEAR = 0x00d54f9e, PERIOD = 0x00d54fa0, TODAY = 0x00d54f98;
  const PART = 0x009824d0, NEW = 0x009740c0, DELETE = 0x009740b0, DATE_ADD = 0x00995c20;
  const TACTICS = 0x00d0d317, SERVER = 0x00d0d321, MATCH_DAY = 0x00d0d311;
  const ACTIVE = 0x0041baa0, TACTIC = 0x0041bc30, MOVE = 0x006a78b0, CLEAR = 0x006a6f10;
  const REPORT = 0x00500a50, CHECK = 0x00530a70, STEP = 0x005b0d00, REPLAY = 0x005ac750, KICK_OFF = 0x008e01d0, HOLD = 0x005b1590, TAKE = 0x005b11e0, CHANGES = 0x00beb9ec;
  const STRING = 0x0097ac30, STRING_GONE = 0x0097acb0, PERSON_NAME = 0x00723fa0, CLUB_NAME = 0x00753c40, EVENTS = 0x00eecb9c;
  const FULL = 0x00ab6849, SURNAME = 0x00d1f858, LONG = 0x00ab6844;     // the original's words for the forms of a name
  const ENDED = 5, MARKS_OUT = 0x00978a30, NODE_OF = 0x00979df0, ROOM_FOR = 0x00480da0;
  const LEAGUES = new Set([0x00ae5e6c, 0x00c40dac]), GROUPS = 0x00c2907c;     // the stages with a table, and with groups of them
  const OWN_STACK = 0x2e000000, OWN_SIZE = 0x40000;
  const ROOM = 160 << 20;                // for the match screen's engine, which does not use freed memory again
  // the report's lists of people, in its order (from +0x1c, 0x10 apart)
  const REASONS = ['international', 'loaned', 'ineligible', 'banned', 'injured', 'noPermit', 'setPieces', 'otherMatch',
    'opposition', 'cupTied', 'absent'];

  function open(R, opt) {
    const m = R.m, game = u32(opt.game), top = R.sp;
    // a call with its arguments on the stack: `call` from the main loop's
    // place, for what the game itself is to do; `ask`, for all that is only
    // looked up or set for him, on a stack of its own, so that the bytes left
    // on the game's stack stay as they are (the original reads some of them
    // before it has written them, and the season would go another way)
    m.addSegment(OWN_STACK, new Uint8Array(OWN_SIZE));
    let deep = u32(OWN_STACK + OWN_SIZE - 0x100);
    function enter(from, addr, ecx, args) {
      const sp = R.sp, regs = R.regs;
      R.sp = u32(from - 4 * args.length);
      args.forEach((v, k) => m.w32(u32(R.sp + 4 + 4 * k), v));
      R.regs = { ebx: 0, esi: 0, edi: 0, ebp: 0 };
      try { return R.call(addr, u32(ecx), ...args); } finally { R.sp = sp; R.regs = regs; }
    }
    const call = (addr, ecx, ...args) => enter(top, addr, ecx, args);
    function ask(addr, ecx, ...args) {
      const was = deep;
      if (R.sp > OWN_STACK && R.sp <= OWN_STACK + OWN_SIZE) deep = u32(R.sp - 0x100);     // asked while a question is answered (speak)
      try { return enter(deep, addr, ecx, args); } finally { deep = was; }
    }
    const vcall = (o, slot, ...args) => call(m.u32(u32(m.u32(o) + slot)), o, ...args);
    const vask = (o, slot, ...args) => ask(m.u32(u32(m.u32(o) + slot)), o, ...args);
    const items = a => Array.from({ length: m.u16(u32(a + 8)) }, (_, i) => m.u32(u32(m.u32(u32(a + 4)) + 4 * i)));
    const inner = o => u32(o + m.u32(u32(m.u32(u32(o + 4)) + 4)) + 4);        // the person in a record
    const part = id => u32(ask(PART, 0, m.u8(id)));

    // ---- the clock --------------------------------------------------------------------
    const running = () => m.u8(u32(game + 0xe0)) !== 0;
    const date = () => ({ day: m.u16(DAY), year: m.u16(YEAR), period: m.u8(PERIOD) });
    function processes() {
      const list = m.u32(PROCESSES), out = [];
      for (let k = 0; k < m.u32(u32(list + 8)); k++) {
        const p = m.u32(u32(m.u32(u32(list + 4)) + 4 * k));
        if (!p || SCREENS.includes(k)) continue;
        const f = k ? m.u32(u32(m.u32(p) + 0xc)) : DELIVER;
        if (f !== NOTHING) out.push([f, k ? p : u32(p - 0x1c)]);
      }
      return out;
    }
    // one pass of the main loop
    function pass() {
      for (const [f, p] of processes()) {
        R.regs = { ebx: 0, esi: 0, edi: 0, ebp: 0 };
        const s = R.call(f, p, 0, 0, 0, 0, 0, 0) | 0;
        if (f !== DELIVER && s > 0 && s < 3) return s;
      }
      return 0;
    }
    // the player's autosave option (+0x167) set to never, as its setter
    // 00436c20 does it (with 00436750: no date +0xac, 1900 at +0xae): the
    // writer of saves is not ported (decision G4). -> [address, before, after]
    function autosaveOff() {
      const out = [];
      for (const [o, v] of [[0x167, 0], [0xac, 0], [0xad, 0], [0xae, 0x6c], [0xaf, 0x07]]) {
        const a = u32(game + o), was = m.u8(a);
        if (was !== v) out.push([a, was, v]);
        m.w8(a, v);
      }
      return out;
    }
    // `continue` pressed: every manager ready, the game to run for some days
    // (0043a6f0 gives it seven)
    function go(days = 7) {
      const list = u32(game + 0xcc), n = m.u32(u32(game + 0xd4));
      for (let i = 0; i < n; i++) m.w8(u32(u32(vask(list, 0x24, i)) + 0x18), 1);
      m.w32(u32(game + 0xd8), n);
      const tmp = R.malloc(0x10), d = u32(ask(DATE_ADD, TODAY, tmp, days));
      m.w16(u32(game + 0xea), m.u16(u32(d + 6)));
      m.w16(u32(game + 0xe8), m.u16(u32(d + 4)));
      m.w8(u32(game + 0xec), m.u8(u32(d + 8)));
      R.free(tmp);
      m.w8(u32(game + 0xe0), 1);
    }

    // ---- the manager and his line-up --------------------------------------------------
    function human(k = 0) {
      const manager = part(TACTICS), own = items(u32(manager + 0x18))[k];
      if (own === undefined) return null;                    // nobody plays
      const club = u32(vask(inner(m.u32(u32(own + 0x14))), 0x90));
      const n = club ? ask(ACTIVE, own, club) & 0xffff : NONE;
      return { manager, own, club, active: n, tactic: club ? u32(ask(TACTIC, own, n)) : 0 };
    }
    const who = () => {
      const h = human();
      if (!h || !h.club) throw new Error('no manager with a club');
      return h;
    };
    const idOf = p => m.u32(u32(inner(p) + 8));
    // the club's players: their number in the database, and how well they keep goal
    const squad = () => items(u32(who().club + 0x5c)).map(p => ({ id: idOf(p), record: p, goalkeeper: vask(p, 0x84) & 0xff }));
    const places = h => Array.from({ length: PLACES }, (_, i) => m.u32(u32(h.tactic + 4 + 4 * i)));
    function lineup() {
      const h = who();
      return { players: places(h).map(x => (x === NONE ? null : x)), captain: m.u32(u32(h.tactic + 0xc4)) };
    }
    const move = (a, b, at) => { const h = who(); ask(MOVE, h.manager, h.club, a, b, at, h.active); return lineup(); };
    const put = (id, at) => move(id, NONE, at);
    const drop = id => move(NONE, id, 0);
    const swap = (a, b) => move(a, b, 0);
    const clear = at => { const h = who(); ask(CLEAR, h.manager, h.club, at, h.active); return lineup(); };

    // how well a player plays in each place (1..20): the record's own functions
    const PLACE_VF = ['GK', 'SW', 'D', 'DM', 'M', 'AM', 'ST', 'WB', 'R', 'L', 'C'];
    const ability = p => Object.fromEntries(PLACE_VF.map((k, i) => [k, vask(p, 0x84 + 4 * i) & 0xff]));
    // the places of his formation: a word of bits for each of the eleven (one bit
    // the line, 1 the goalkeeper .. 0x40 the front; one the side, 0x80 the left .. 0x800 the right)
    const formation = () => { const t = u32(who().tactic + 0xd4 + 0x30); return Array.from({ length: 11 }, (_, i) => m.u16(u32(t + 0x52 * i + 0x34))); };

    // the matches grouped for now, and the player's own among them
    const fixtures = () => items(u32(part(MATCH_DAY) + 0x60)).map(g => m.u32(g));
    const ownFixture = () => { const c = who().club; return fixtures().find(f => [0x10, 0x18].some(o => m.u32(u32(f + o)) === c)) || 0; };
    // his club's matches still to come, by date: read from the matches' own
    // records in the game's memory (the competitions hold them by their days);
    // the clock reaches one at its period, and the line-up is read then
    function schedule() {
      const c = who().club, now = date(), out = new Map();
      for (const a of m.arena.sizes.keys()) {
        if (m.arena.sizes.get(a) < 0x30 || m.u32(a) !== FIXTURE || (m.u32(u32(a + 0x10)) !== c && m.u32(u32(a + 0x18)) !== c)) continue;
        const f = { record: a, day: m.u16(u32(a + 0x28)), year: m.u16(u32(a + 0x2a)), period: m.u8(u32(a + 0x2c)), home: m.u32(u32(a + 0x10)), away: m.u32(u32(a + 0x18)) };
        if ((f.year - now.year || f.day - now.day || f.period - now.period) >= 0) out.set([f.year, f.day, f.period].join(), f);
      }
      return [...out.values()].sort((a, b) => a.year - b.year || a.day - b.day || a.period - b.period);
    }
    // the league tables his club stands in, each in the game's own order: the
    // stages (+0x74, how many +0x78) of the competitions of his matches, and
    // the groups (+0x2c, how many +0x30) of those that have some. A row is
    // 0x48 bytes: the club, then played, won, drawn, lost, goals for and
    // against, points
    function tables() {
      const c = who().club, out = [], comps = new Set(schedule().map(f => m.u32(u32(f.record + 4))));
      const table = (stage, comp, group) => {
        const at = m.u32(u32(stage + 0x1c)), rows = [];
        for (let i = 0; i < m.i8(u32(stage + 0x20)); i++) {
          const r = u32(at + 0x48 * i), b = o => m.i8(u32(r + o)), w = o => m.i16(u32(r + o));
          rows.push({ club: m.u32(r), played: b(0x14), won: b(0x16), drawn: b(0x17), lost: b(0x18), goals: w(0x1a), against: w(0x1c), points: w(0x1e) });
        }
        if (rows.some(r => r.club === c)) out.push({ competition: comp, group, rows });
      };
      for (const comp of comps) {
        for (let i = 0; i < m.i8(u32(comp + 0x78)); i++) {
          const s = m.u32(u32(m.u32(u32(comp + 0x74)) + 4 * i));
          if (!s) continue;
          if (LEAGUES.has(m.u32(s))) table(s, comp, -1);
          else if (m.u32(s) === GROUPS) {
            for (let k = 0; k < m.i8(u32(s + 0x30)); k++) { const t = m.u32(u32(m.u32(u32(s + 0x2c)) + 4 * k)); if (t && LEAGUES.has(m.u32(t))) table(t, comp, k); }
          }
        }
      }
      return out;
    }
    // the line-up checked for a match with so many men in the squad: why who
    // cannot play
    function check(fixture, size) {
      const h = who(), room = u32(ask(NEW, 0, 0x200)), report = u32(room + 0x40);
      m.fill(room, 0x200, 0);
      ask(REPORT, report);
      m.w32(u32(room + 8), h.club); m.w32(u32(room + 0x10), m.u32(u32(fixture + 4)));
      m.w8(u32(room + 0x15), size); m.w16(u32(room + 0x16), h.active);
      ask(CHECK, room, fixture, report);
      const out = { eleven: m.i8(report), bench: m.i8(u32(report + 1)), places: m.i8(u32(report + 0x18)), goalkeeper: m.u8(u32(report + 0x1a)) !== 0,
        captain: m.u32(u32(report + 8)) !== 0 ? m.u32(u32(m.u32(u32(report + 8)) + 8)) : null };
      REASONS.forEach((k, i) => { out[k] = items(u32(report + 0x1c + 0x10 * i)); });
      for (let i = 0; i < 16; i++) { const a = m.u32(u32(report + 0x20 + 0x10 * i)); if (a) R.free(a); }
      ask(DELETE, 0, room);
      return out;
    }

    // ---- his match watched ------------------------------------------------------------
    const sessions = () => items(m.u32(u32(part(SERVER) + 8)));
    const session = () => sessions()[0] || 0;
    function watched(x = session()) {
      if (!x) return null;
      const mt = m.u32(u32(x + 8)), club = who().club;
      const side = [0, 1].find(s => m.u32(u32(m.u32(u32(mt + 0x88 + 4 * s)) + 0x4a8)) === club);
      return { session: x, match: mt, side: side === undefined ? -1 : side, state: m.u32(u32(x + 0x5c)), tick: m.u32(u32(x + 0x64)), ended: m.u32(u32(x + 0x5c)) === ENDED };
    }
    const step = (x = session()) => { call(STEP, x, 1, 0); return watched(x); };
    const hold = (x = session()) => call(HOLD, x, 0, 2);
    const letGo = (x = session()) => call(HOLD, x, 0, 1);
    // the commands of src/ui/commands.js taken in, the match played on from here
    function change(cmds, x = session(), held = false) {
      const C = Commands();
      if (!x || watched(x).side < 0) throw new Error('no match of his to change');
      if (!held) hold(x);                                    // (it is held at the end of what is shown: a later tick; a second hold goes on to the next)
      try {
        const w = watched(x);
        const recs = Adapter().engine(R, w.match, mm => C.buildRecords(mm, w.match, w.side, w.tick, cmds));
        if (recs.length === 0) return watched(x);
        const list = u32(call(NEW, 0, 0x10));
        m.w32(list, CHANGES);
        for (const o of [4, 8, 0xc]) m.w32(u32(list + o), 0);
        for (const r of recs) vcall(list, 4, u32(Adapter().engine(R, w.match, mm => C.writeRecord(mm, r))));
        call(TAKE, x, list);
      } finally { letGo(x); }
      return watched(x);
    }

    // ---- names ------------------------------------------------------------------------
    // f(string, format) run on a string of ours; its text
    function text(f) {
      const s = u32(ask(NEW, 0, 0x10));
      ask(STRING, s);
      try {
        f(s);
        const q = m.u32(u32(s + 4));
        let out = '';
        for (let i = 0, n = q ? m.u16(u32(q + 4)) : 0; i < n; i++) out += String.fromCharCode(m.u16(u32(m.u32(u32(q + 8)) + 2 * i)));
        return out;
      } finally { ask(STRING_GONE, s); ask(DELETE, 0, s); }
    }
    // a person (the inner part of his record) in full, and as the pitch has him
    const personName = p => ({ name: text(s => ask(PERSON_NAME, u32(p + 0xc), s, FULL)), surname: text(s => ask(PERSON_NAME, u32(p + 0xc), s, SURNAME)) });
    const clubName = c => {
      const n = u32(m.u32(u32(c + 0x1c)) + 0xc);
      return { name: text(s => ask(CLUB_NAME, n, s, LONG)), short: text(s => ask(CLUB_NAME, n, s, FULL)) };
    };
    // any other record (+0xc its name), by the name's own function; 0: none
    const recordName = (o, form = LONG) => (o ? text(s => vask(u32(o + 0xc), 0, s, form)) : '');
    // what the match's facts (MATCH_STATS) say for the box over it (005a4ff0)
    function boxNames(facts) {
      const comp = m.u32(u32(facts + 8)), ground = m.u32(u32(facts + 0xc)), man = m.u32(u32(facts + 0x24));
      return { referee: man ? recordName(man, FULL) : null, fixtureNames: { competition: recordName(comp), competitionShort: recordName(comp, FULL),
        stadium: recordName(ground), city: ground ? recordName(m.u32(u32(ground + 0x20))) : '' } };
    }

    // ---- what he is told ------------------------------------------------------------------
    // his news, newest last: each message's number, kind and day (the list at
    // +0x38 of his own record's +0x14)
    const inbox = () => items(u32(m.u32(u32(human().own + 0x14)) + 0x38)).map(q => ({ record: q, id: m.u32(u32(q + 0x18)),
      kind: vask(q, 0x1c) & 0xffff, day: m.u16(u32(q + 0x10)), year: m.u16(u32(q + 0x12)), period: m.u8(u32(q + 0x14)) }));
    // a message's heading or its words, the marks of its links taken out. The
    // functions that write them leave a little behind in the game's memory:
    // ask a client opened on a copy
    const words = (q, whole) => text(s => { vask(q, 0x18, 0, s, whole ? 1 : 0); ask(MARKS_OUT, s); });

    // from now on every sentence of the exe that is in the dictionary is said as
    // it stands there ({ sentence: other words }, a language file's KEY and STR
    // lines). The original looks it up in the language it was started with
    // (0097b650), and the state may have been made in another. For a copy
    function speak(dictionary) {
      const LOOKED_UP = 0x0097b650, was = R.ports.get(LOOKED_UP), at = new Map();
      R.ports.set(LOOKED_UP, function (rt, pool, src, len, pick) {
        let s = '';
        for (let i = 0; i < (len | 0); i++) s += String.fromCharCode(m.u8(u32(src + i)));
        const other = Object.prototype.hasOwnProperty.call(dictionary, s) ? dictionary[s] : null;
        if (other === null) return was.call(this, rt, pool, src, len, pick);
        if (!at.has(s)) {
          const p = u32(ask(NEW, 0, 2 * other.length + 2));
          for (let i = 0; i <= other.length; i++) m.w16(u32(p + 2 * i), i < other.length ? other.charCodeAt(i) : 0);
          at.set(s, p);
        }
        return u32(ask(NODE_OF, ask(ROOM_FOR, 0, 0x14), pool, at.get(s), other.length));
      });
    }

    // ---- his match for the match screen -----------------------------------------------
    // the watched match again from its kick-off, in `copy` (a client opened on a
    // copy of the state): the session's own stream holds it, with his line-up
    // and the changes made so far (005ac750 as 005b11e0 calls it, 008e01d0).
    // -> a world document as src/io/engine-world.js liveMatch plays, its
    // memory as bytes
    function matchDoc(copy, x = session()) {
      const c = copy.R.m, mt = u32(copy.call(REPLAY, x));
      copy.call(KICK_OFF, mt, 0, 1);
      const names = {}, clubs = {};
      for (const s of [0, 1]) {
        const t = c.u32(u32(mt + 0x88 + 4 * s));
        for (let k = 0; k < c.u8(u32(t + 0x528)); k++) {
          const p = c.u32(u32(t + 0x4cc + 4 * k)), who = p ? c.u32(u32(p + 0x788)) : 0;
          if (who) names[String(c.i32(u32(p + 0xc)))] = copy.personName(who);
        }
        clubs[String(c.i32(u32(t + 0x440)))] = copy.clubName(c.u32(u32(t + 0x4a8)));
      }
      const T = Adapter().eventTable(copy.R), weights = {}, bytes = {}, sounds = {};
      for (let i = 0; i < c.u16(u32(EVENTS + 8)); i++) {
        const e = T.get(i);
        weights[i] = Array.from({ length: e.variants }, (_, k) => e.weight(k));
        bytes[i] = T.bytes(i);
        if (e.followA || e.followB) sounds[i] = [e.followA, e.followB];
      }
      return { format: 'cm-engine-world-1', name: 'the player\'s match', save: null, archive: 0, match: mt, brk: c.arena.brk, sizes: [...c.arena.sizes],
        segments: [{ name: null, base: c.heap.base, size: c.arena.brk - c.heap.base + ROOM, data: c.heap.bytes.slice(0, c.arena.brk - c.heap.base) },
          ...c.segments.filter(s => s !== c.heap).map(s => ({ name: null, base: s.base, size: s.bytes.length, data: s.bytes.slice() }))],
        eventWeights: weights, eventBytes: bytes, eventSounds: sounds, meta: Object.assign({ names, clubs }, copy.boxNames(c.u32(u32(mt + 0x90)))), replayReference: null };
    }
    // the match watched to its end with the changes made on the match screen:
    // [{ tick, from, commands }], tick the stop they were made at, from the stop
    // before it (0: none)
    function watchOut(changes = [], x = session()) {
      for (const c of changes) {
        for (;;) {
          const w = watched(x);
          if (w.ended || w.tick > c.tick) throw new Error('the match does not stop at ' + c.tick);
          if (w.tick >= c.from) {
            hold(x);
            if (watched(x).tick === c.tick) break;
            letGo(x);
          }
          step(x);
        }
        change(c.commands, x, true);
      }
      while (!watched(x).ended) step(x);
    }

    return { R, game, personName, clubName, recordName, boxNames, inbox, words, speak, matchDoc, watchOut, call, vcall, items, running, date, pass, go, autosaveOff, human, squad, ability, formation, inner, lineup, put, drop, swap, clear, fixtures, ownFixture, schedule, tables, check,
      sessions, session, watched, step, hold, letGo, change };
  }

  const api = { open, REASONS, PLACES };
  if (node) module.exports = api;
  else root.CMGameClient = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
