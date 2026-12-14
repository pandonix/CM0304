// P3-UI1: the match screen's frames read from the JS engine's memory.
//
// tools/match-oracle/record_frames.py records a match the original engine
// plays in Unicorn: at the driver's per-tick loop head it reads, from the
// engine's memory, what the pitch controller would draw (people, ball,
// holder, officials, people beside the pitch), the score, clock and state
// bits, and (V7) the commentary list, MATCH_STATS records, incidents and
// action zones. The JS port keeps the original's memory layout (src/core/
// mem.js), so the same reads at the same offsets work on its memory: this
// module is that reader, and its output is the recording format the screen
// plays (src/ui/frame-driver.js), field for field.
//
// Use: rec = recorder(m, match, opts) right after the kick-off is built
// (before the first tick); rec.loopHead() before every tick the engine
// plays; rec.finish(extra) once the engine's loop has ended. rec.doc is the
// recording, filled as the match goes (the live driver plays it while it
// grows).
//
// What does not come from engine memory, here as in record_frames.py: the
// people's and clubs' names and the referee's name (the archive and the
// save's database; opts.meta), and the end-of-match checks against
// copy/replay/<save>/replay-4.1.5.json and the save's own record (extra).
//
// CommonJS only (no globals): the browser gets it through the engine module
// bundle that src/build.py writes (CMEngineModules), so it can require the
// core modules the same way under node and in a page.
'use strict';

const FRAME_FIELDS = ['tick', 'clock', 'state', 'scoreHome', 'scoreAway', 'upSide', 'holder', 'ballX', 'ballY', 'ballZ'];
const PERSON_FIELDS = ['x', 'y', 'heading', 'height', 'label'];
const EVENT_FIELDS = ['id', 'variant', 'tick', 'time', 'slot1', 'side1', 'slot2', 'side2', 'value', 'byte', 'person1', 'person2'];
const HIST = 0x1c;                 // position-history entry size
const BALL_PATH = 0x58, BALL_ENTRY = 16;
const FEET = 0x00dbf120;           // ball-at-feet offsets (4.1.5 globals)
const HANDLER = 0x5eec, EV_COUNT = 0x3a980, EV_SIZE = 0x18;
const TEAM_STATS = 0x5a0, TEAM_STATS_SIZE = 0x688, PLAYER_STATS = 0xc8, PLAYER_STATS_SIZE = 0x40;
const EVENT_TABLE_LABEL = 'events.cfg (CHINESE_SIMPLIFIED weights)';

const tdiv = (a, b) => Math.trunc(a / b);
function sameList(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (Array.isArray(x)) { if (!sameList(x, y)) return false; } else if (x !== y) return false;
  }
  return true;
}

// Position of a person at a tick as 008c5980 gives it (no side outputs):
// the history entry before the last planned tick, else the current target.
function position(m, p, tick) {
  const last = m.i32(p + 0x34);
  const hist = m.u32(p + 0x14);
  if (tick < last && hist) {
    const e = hist + Math.max(0, tick - m.i32(p + 0x24)) * HIST;
    return [m.i32(e), m.i32(e + 4), m.u16(e + 0x10), m.u8(e + 8)];
  }
  return [m.i32(p + 0x38), m.i32(p + 0x3c), m.u16(p + 0x42), m.u8(p + 0x40)];
}

// Name label flag of an icon (0059ceb0): the person's +0xb20, which the
// controller would clear once +0x34 is before the tick and the status
// +0x8a6 is not 1, 4 or 7. Read without writing.
function label(m, p, tick) {
  if (!m.u8(p + 0xb20)) return 0;
  const s = m.u8(p + 0x8a6);
  if (m.i32(p + 0x34) < tick && s !== 1 && s !== 4 && s !== 7) return 0;
  return 1;
}

// 00595770's keeper colours for one team's icon list (MATCH_TEAM +0x44c
// order; null for an entry it skips): see recorder's iconKits.
function keeperIcons(list) {
  let keepers = 0;
  return list.map((q, k) => {
    if (!q) return false;
    const on = q.status === 1;
    const gk = !!((q.keeperFlag && (on || q.b68 !== 0)) || (k > 10 && !on && keepers < 2 && q.attr0 === 0x14));
    if (gk) keepers = (keepers + 1) & 0xff;
    return gk;
  });
}

// MATCH_BALL::point_at(tick) as the pitch controller asks it: with a holder
// his position (the ball at his feet unless +0x8ad is set), else the path.
function ballAt(m, mt, tick) {
  const b = m.u32(mt + 0x68);
  const h = m.u32(mt + 0x423f8);
  if (h) {
    const act = m.i32(h + 0x8f4);
    if (act === 0x1c2 || act === 0x1c3) return [m.i32(mt + 0x6e0), m.i32(mt + 0x6e4), 0];
    const [x, y, hd] = position(m, h, tick);
    if (m.u8(h + 0x8ad)) return [x, y, 0];
    let k = 5 - tdiv(m.i32(h + 0x9bc), 50);
    k = k < 0 ? 0 : k > 4 ? 4 : k;
    const scale = Math.max(0, 20 - m.i32(mt + 0x6d8));
    const hs = hd >= 0x8000 ? hd - 0x10000 : hd;
    const o = FEET + (k + hs * 5) * 12;
    return [x + tdiv(m.i32(o) * scale, 20), y + tdiv(m.i32(o + 4) * scale, 20), 0];
  }
  const first = m.i32(b + 4), last = m.i32(b + 8);
  const lo = tick <= first ? first : tick;
  let at = last;
  if (lo < last) at = tick <= first ? first : tick;
  const e = b + BALL_PATH + (at - first) * BALL_ENTRY;
  return [m.i32(e), m.i32(e + 4), m.i32(e + 8)];
}

function recorder(m, mt, opts) {
  opts = opts || {};
  const meta = opts.meta || {};
  const names = meta.names || {}, clubNames = meta.clubs || {};
  const TB = opts.textJs ? require('../ui/text-builder.js') : null;
  // P7-T2: event ids whose texts carry <fm> (from the loader's table): their
  // rows get the formation text (00969b70 on the side +0xd team's tactics
  // object at MATCH_TEAM +0x444, code = value +0x10) as field [12]
  const fmIds = opts.textJs && opts.fmIds ? new Set(opts.fmIds) : null;
  const home = m.u32(mt + 0x88), away = m.u32(mt + 0x8c);
  const teamsPtr = [home, away];
  const st = m.u32(mt + 0x7c);
  const stats = m.u32(mt + 0x90);

  const persons = [];                 // squad members, in squad order per side
  const indexOf = new Map();
  const teams = [];
  teamsPtr.forEach(t => {
    const size = m.i8(t + 0x564);
    const squad = [];
    for (let k = 0; k < 23; k++) {
      const p = m.u32(t + 0x44c + 4 * k);
      if (!p || (k >= Math.max(size, 0) && size > 0)) continue;
      const uid = m.i32(p + 0xc);
      let nm = names[String(uid)] || {};
      // P7-T2 ?text=js: the names the text builder's formatter writes (the
      // name object +0x788; a common name stands for both forms)
      const tn = opts.textJs ? TB.personNames(m, p) : null;
      if (tn) nm = tn;
      const idx = persons.length;
      indexOf.set(p, idx);
      persons.push(p);
      squad.push({ index: idx, squad: k, uid, name: nm.name || '', surname: nm.surname || '', shirt: m.i32(p + 0x82c),
        slot: m.i8(p + 0x830), keeper: !!(m.u16(p + 0x882) & 1),
        // 008ecb60 names a person in full when +0x784 is set or
        // (+8 - the event's tick) % 5 == 0, else by surname
        fullName: m.u8(p + 0x784), nameSeed: m.i32(p + 8) });
    }
    const cid = m.i32(t + 0x440);
    const club = clubNames[String(cid)] || {};
    teams.push({
      id: cid, name: club.name || '', short: club.short || '',
      // dot colours after create_squad and the kit choice (008d4a40)
      kit: { fill: m.u32(t + 0x4b4), text: m.u32(t + 0x4b8), outline: m.u32(t + 0x4bc) },
      gk: { fill: m.u32(t + 0x4c0), text: m.u32(t + 0x4c4), outline: m.u32(t + 0x4c8) },
      squad,
    });
  });
  const officials = [m.u32(mt + 0x78), m.u32(mt + 0x70), m.u32(mt + 0x74)];
  const doctors = [m.u32(mt + 0x80), m.u32(mt + 0x84)];
  const physios = teamsPtr.map(t => m.u32(t + 0x448));

  // P4-W5, for the 2D pitch (session-only fields):
  // pitchNames[person] = [surname, reversed initial]: the icon list
  // (00595770) names a person by 008c5730 ("surname", the string at +0x798)
  // when his +0x784 is clear and by 008c5800 ("reversed_initial", +0x7a4,
  // e.g. "Surname, I") when it is set (a team-mate has the same surname).
  // Both ask the name object at +0x788 when there is one; the save's copies
  // at +0x798 / +0x7a4 are read here.
  const wide = a => {
    const node = m.u32(a + 4), s = node ? m.u32(node + 8) : 0;
    let out = '';
    for (let i = 0; s && i < 64; i++) { const c = m.u16(s + 2 * i); if (!c) break; out += String.fromCharCode(c); }
    return out;
  };
  const pitchNames = persons.map(p => [wide(p + 0x798), wide(p + 0x7a4)]);
  // iconKits[person] = 1 when his icon takes the keeper's colours, as
  // 00595770 decides when it builds the icon list (when the 2D pitch is
  // first attached, 00598950 -> 00597940; read here at kick-off). Per team,
  // over MATCH_TEAM +0x44c (count +0x528), skipping +0xc == -1: keeper
  // flag +0x882 bit 0 and on the pitch (+0x8a6 == 1) or +0xb68 set; or,
  // from squad index 11 on and not on the pitch, while fewer than two of
  // the team's icons have keeper colours, attribute 0 (effective_attribute
  // 008f8800 with flags 0: indices below 12 are the raw byte +0x7bc) == 20.
  const iconKits = persons.map(() => 0);
  teamsPtr.forEach(t => {
    const list = [];
    for (let k = 0; k < m.u8(t + 0x528); k++) {
      const p = m.u32(t + 0x44c + 4 * k);
      if (!p || m.i32(p + 0xc) === -1) { list.push(null); continue; }
      list.push({ p, keeperFlag: m.u8(p + 0x882) & 1, status: m.u8(p + 0x8a6), b68: m.u32(p + 0xb68), attr0: m.i8(p + 0x7bc) });
    }
    keeperIcons(list).forEach((gk, k) => { if (gk && indexOf.has(list[k].p)) iconKits[indexOf.get(list[k].p)] = 1; });
  });
  // refCalls: [tick, call tick, kind] whenever the referee's (MATCH +0x78)
  // last call changes: +0x9c the tick it was noted (008c6d20), +0x90 its
  // kind (0x200 offside). The controller raises the offside flag from them
  // (0059d9f0).
  const refCalls = [];
  let lastCall = null;

  const frames = [], lineup = [], sideline = [];
  const events = [], teamRows = [], playerRows = [], incidentRows = [], zoneRows = [], gone = [];
  const handler = mt + HANDLER;
  const lastTeam = [null, null];
  const lastPlayers = [new Array(23).fill(null), new Array(23).fill(null)];
  let lastInc = null, lastGone = null, evSeen = 0, lastTick = null, sideKey = null;
  // P4-W2: the commentary bar's possession value and each side's captain
  // (rows on change; not in record_frames.py's recordings).
  const possRows = [], captainRows = [];
  let lastPoss = null;
  const lastCaptain = [null, null];
  const owners = new Array(22).fill(null);

  const doc = {
    source: opts.source || 'JS engine port (src/io/frames.js)',
    save: opts.save === undefined ? null : opts.save, archive: opts.archive === undefined ? null : opts.archive,
    result: null, check: null,
    // MATCH_STADIUM +8 length, +0xc width, +0x20 goal depth: what the
    // screen gives the pitch control (00595180 -> 009d7380)
    pitch: { length: m.i32(st + 8), width: m.i32(st + 0xc), goalDepth: m.i32(st + 0x20) },
    turf: { condition: m.u16(st + 0x1e), covered: !!(m.u8(st + 0x1c) & 1), capacity: m.i32(st + 0x30), temperature: m.i8(mt + 0x5a) },
    siDate: { day: m.i16(mt + 0xc + 4), year: m.i16(mt + 0xc + 6), flag: m.i8(mt + 0xc + 8) },
    crowd: m.i32(st + 0x24),
    // P10-SND: MATCH_STADIUM +0x28 / +0x2c, the home and away crowds (the
    // screen's crowd sound levels, 00597040..005971b0)
    crowdSides: [m.i32(st + 0x28), m.i32(st + 0x2c)],
    referee: meta.referee === undefined ? null : meta.referee,
    officialsKit: { fill: m.u32(mt + 0x6c4), outline: m.u32(mt + 0x6c0), text: m.u32(mt + 0x6c0) },
    teams,
    frameFields: FRAME_FIELDS, personFields: PERSON_FIELDS,
    personsPerFrame: ['slot 0..21', 'referee', 'linesman 1', 'linesman 2'],
    lineup, sideline, frames,
    eventTable: opts.eventTableLabel || EVENT_TABLE_LABEL,
    eventFields: EVENT_FIELDS, events, commentaryColours: commentaryColours(),
    teamStats: teamRows, playerStats: playerRows, playerStatsBase: 0x0c, statsSlots: statsSlots(),
    incidents: incidentRows, zones: zoneRows, gone, playerOfMatch: null,
    fixture: fixtureOf(), possession: possRows, captains: captainRows,
    pitchNames, iconKits, refCalls,
    saveCheck: null,
    seconds: 0,
  };
  // P7-L: the names of the fixture box's competition and stadium records
  // (frame-driver.js fixtureOf). The engine world holds only the records;
  // their names are the save database's (competition names unread: in the
  // Unicorn runs the original's formatter writes the competition's name as
  // an empty string, docs/commentary-text.md §7), so a page that knows the
  // competition passes it in the world's meta.
  if (meta.fixtureNames) doc.meta = { fixtureNames: meta.fixtureNames };

  // P4-W2: what the overview's fixture box (BOTH_MATCH_INCIDENTS_PANELS
  // update 005a4ff0) reads from MATCH_STATS: +8 the competition (the
  // fixture name, 005a45c0 / 007b17a0 with +0x40..+0x48 the round), +0xc the
  // stadium (its +0xc name, +0x20 the city; none: "Unknown Stadium"), +0x24
  // the referee, +0x28 the SI_DATE (+4 day of the year from 0, +6 year, +8
  // kick-off slot), +0x58 the attendance, +0x12b0 the weather (006ded50:
  // wind, precipitation, temperature in degrees C). +0x4c / +0x4d are the
  // competition stage and group the league table button asks about
  // (MATCH_SERVER_GAME vf18 0042ba60), +0x4e the round in a league stage.
  // A database reference is a handle in the port's world (match-world.js
  // buildFromPkm): its +8 is the record's index in the database list.
  function fixtureOf() {
    const ref = o => { const p = m.u32(stats + o); return p ? m.i32(p + 8) : null; };
    return {
      competition: ref(0x08), stadium: ref(0x0c), referee: m.u32(stats + 0x24) !== 0,
      date: { day: m.i16(stats + 0x2c), year: m.i16(stats + 0x2e), flag: m.i8(stats + 0x30) },
      attendance: m.i32(stats + 0x58),
      weather: { wind: m.u8(stats + 0x12b0), rain: m.u8(stats + 0x12b1), temperature: m.i8(stats + 0x12b2) },
      stage: m.i8(stats + 0x4c), group: m.i8(stats + 0x4d), round: m.i8(stats + 0x4e),
      roundRefs: [m.u32(stats + 0x40), m.u32(stats + 0x44), m.u32(stats + 0x48)].map(p => (p ? m.i32(p + 8) : null)),
    };
  }

  // The person a commentary record's (slot, side) names, as 008ecb60 finds
  // it: MATCH_TEAM +0x4cc[slot] (a slot below 1 read as 0); -1 off a team.
  function personAt(side, slot) {
    if (side !== 0 && side !== 1) return -1;
    const p = m.u32(teamsPtr[side] + 0x4cc + 4 * Math.max(0, slot));
    const i = indexOf.get(p);
    return i === undefined ? -1 : i;
  }

  function syncEvents() {
    const n = m.i16(handler + EV_COUNT);
    const start = Math.max(0, Math.min(evSeen, n) - 2);
    if (events.length > n) events.length = Math.max(0, n);
    for (let k = start; k < n; k++) {
      const r = handler + EV_SIZE * k;
      const s1 = m.i8(r + 0xc), d1 = m.i8(r + 0xd), s2 = m.i8(r + 0xe), d2 = m.i8(r + 0xf);
      const row = [m.u16(r) - 8000, m.i16(r + 2), m.i32(r + 4), m.i32(r + 8), s1, d1, s2, d2, m.i32(r + 0x10), m.u8(r + 0x14),
        personAt(d1, s1), personAt(d2, s2)];
      if (fmIds && fmIds.has(row[0])) row.push(d1 === 0 || d1 === 1 ? TB.formation(m, m.u32(teamsPtr[d1] + 0x444), m.i32(r + 0x10)) : '');
      if (k < events.length) {
        if (!sameList(events[k].slice(0, 10), row.slice(0, 10))) events[k] = row;
      } else events.push(row);
    }
    evSeen = n;
  }

  function syncStats(tick) {
    for (let side = 0; side < 2; side++) {
      const ts = stats + TEAM_STATS + TEAM_STATS_SIZE * side;
      const counts = [];
      for (let k = 0x08; k < 0x1a; k++) counts.push(m.u8(ts + k));
      for (let k = 0; k < 8; k++) counts.push(m.i16(ts + 0x1a + 2 * k));
      if (!sameList(counts, lastTeam[side])) { lastTeam[side] = counts; teamRows.push([tick, side, counts]); }
      // the captain's player-record slot (MATCH_TEAM_STATS +0x88): the
      // ratings rows put "(c)" after the player whose slot it is (005b4570)
      const cap = m.i8(ts + 0x88);
      if (cap !== lastCaptain[side]) { lastCaptain[side] = cap; captainRows.push([tick, side, cap]); }
      for (let slot = 0; slot < 23; slot++) {
        const o = ts + PLAYER_STATS + PLAYER_STATS_SIZE * slot;
        const pr = [];
        for (let k = 0x0c; k < 0x3c; k++) pr.push(m.u8(o + k));
        if (!sameList(pr, lastPlayers[side][slot])) { lastPlayers[side][slot] = pr; playerRows.push([tick, side, slot, pr]); }
      }
    }
    const n = m.u8(stats + 0x59c);
    const inc = [];
    for (let k = 0; k < Math.min(n, 50); k++) {
      const r = stats + 0xec + 0x18 * k;
      inc.push([m.i8(r + 4), m.i8(r + 5), m.u8(r + 6), m.i32(r + 8), m.u8(r + 0xc), m.i32(r + 0x10), m.i32(r + 0x14)]);
    }
    if (!sameList(inc, lastInc)) { lastInc = inc; incidentRows.push([tick, inc]); }
    if (tick % 32 === 0) {
      const ms = [];
      for (let k = 0; k < 20; k++) ms.push(m.i32(stats + 0x78 + 4 * k));
      const tz = [0, 1].map(side => {
        const out = [];
        for (let k = 0; k < 20; k++) out.push(m.i32(stats + TEAM_STATS + TEAM_STATS_SIZE * side + 0x2c + 4 * k));
        return out;
      });
      zoneRows.push([tick, ms, tz]);
    }
  }

  // Squad members off the pitch and not waiting on the bench (status +0x8a6
  // is 8 there): substituted or sent off; the icon list (00595770) holds
  // the whole squad, so they are drawn where their position says.
  function syncGone(tick, at, ptrs) {
    const on = new Set(ptrs);
    const row = [];
    for (let side = 0; side < 2; side++) {
      for (const q of teams[side].squad) {
        const p = persons[q.index];
        if (on.has(p) || m.u8(p + 0x8a6) === 8) continue;
        row.push([q.index, m.u8(p + 0x8a6)].concat(position(m, p, at)));
      }
    }
    if (!sameList(row, lastGone)) { lastGone = row; gone.push([tick, row]); }
  }

  // The 22 icon slots: per team the players on the pitch by tactic role
  // +0x831 (0 the keeper). Status +0x8a6: 1 on the pitch, 8 on the bench,
  // 3 once substituted.
  function slotPtrs() {
    const out = [];
    for (const t of teamsPtr) {
      const row = new Array(11).fill(0);
      const n = Math.min(m.u8(t + 0x528), 23);
      for (let k = 0; k < n; k++) {
        const p = m.u32(t + 0x4cc + 4 * k);
        if (!p) continue;
        const s = m.u8(p + 0x8a6);
        if (s === 3 || s === 8) continue;
        const role = m.i8(p + 0x831);
        if (role >= 0 && role < 11) row[role] = p;
      }
      out.push(...row);
    }
    return out;
  }

  function loopHead() {
    const tick = m.i32(mt + 0xb0);
    if (tick === lastTick) return false;
    lastTick = tick;
    const at = Math.max(0, tick - 1);
    const ptrs = slotPtrs();
    for (let i = 0; i < ptrs.length; i++) {
      const p = ptrs[i];
      const o = p ? (indexOf.has(p) ? indexOf.get(p) : -1) : -1;
      if (o !== owners[i]) { owners[i] = o; lineup.push([tick, i, o]); }
    }
    const h = m.u32(mt + 0x423f8);
    const holder = h ? ptrs.indexOf(h) : -1;
    const [bx, by, bz] = ballAt(m, mt, at);
    const up = m.u32(mt + 0x5ebc) === away ? 1 : 0;
    const row = [tick, m.i32(mt + 0xac), m.u32(mt + 0x6c8), m.i8(stats + 0x6c), m.i8(stats + 0x72), up, holder, bx, by, bz];
    const all = ptrs.concat(officials);
    for (let i = 0; i < all.length; i++) {
      const p = all[i];
      if (p) row.push(...position(m, p, at)); else row.push(0, 0, 0, 0xfe);
      row.push(p && i < 22 ? label(m, p, tick) : 0);
    }
    frames.push(row);
    // MATCH +0x427a4: the engine's running possession share (start 5000);
    // the commentary bar shows 100 - trunc(v / 100) for the home side
    // (0059a470, 0059a880, 00598b10)
    const poss = m.i32(mt + 0x427a4);
    if (poss !== lastPoss) { lastPoss = poss; possRows.push([tick, poss]); }
    const ref = officials[0];
    if (ref) {
      const call = [m.i32(ref + 0x9c), m.i32(ref + 0x90)];
      if (!lastCall || call[0] !== lastCall[0] || call[1] !== lastCall[1]) { lastCall = call; refCalls.push([tick, call[0], call[1]]); }
    }
    syncEvents();
    syncStats(tick);
    syncGone(tick, at, ptrs);
    if (tick % 8 === 0) {
      const people = [];
      teamsPtr.forEach((t, side) => {
        for (const q of teams[side].squad) {
          const p = persons[q.index];
          if (m.u8(p + 0x8a6) !== 8) continue;
          people.push(['sub', side, q.index].concat(position(m, p, at)));
        }
        people.push(['physio', side, -1].concat(position(m, physios[side], at)));
      });
      for (const d of doctors) people.push(['doctor', -1, -1].concat(position(m, d, at)));
      const key = JSON.stringify(people);
      if (key !== sideKey) { sideKey = key; sideline.push([tick, people]); }
    }
    return true;
  }

  // Who each player-stats slot is (+4 the person's uid).
  function statsSlots() {
    return [0, 1].map(side => {
      const out = [];
      for (let k = 0; k < 23; k++) out.push(m.i32(stats + TEAM_STATS + TEAM_STATS_SIZE * side + PLAYER_STATS + PLAYER_STATS_SIZE * k + 4));
      return out;
    });
  }
  // Each squad member's statistics slot: MATCH_PLAYER +0xc60 points at it.
  function squadStatsSlots() {
    for (let side = 0; side < 2; side++) {
      const base = stats + TEAM_STATS + TEAM_STATS_SIZE * side + PLAYER_STATS;
      for (const q of teams[side].squad) {
        const o = m.u32(persons[q.index] + 0xc60) - base;
        q.statsSlot = o >= 0 && o % PLAYER_STATS_SIZE === 0 && o < 23 * PLAYER_STATS_SIZE ? o / PLAYER_STATS_SIZE : -1;
      }
    }
  }
  // Commentary colours per side: the acting side's pair in MATCH_STATS
  // (+0x61c / +0x624 home, +0xca4 / +0xcac away) that 008ecb60 starts a
  // line in.
  function commentaryColours() {
    return [{ fg: m.u32(stats + 0x61c), bg: m.u32(stats + 0x624) }, { fg: m.u32(stats + 0xca4), bg: m.u32(stats + 0xcac) }];
  }
  // The screen needs the slots from the first frame on; they are read again
  // at the end (record_frames.py reads them only there).
  squadStatsSlots();

  // After the engine's loop: the last commentary and statistics, the
  // result, and what record_frames.py reads after the driver returns.
  // extra: { status, result (the engine's), check, saveCheck, seconds }.
  function finish(extra) {
    extra = extra || {};
    syncEvents();
    syncStats(m.i32(mt + 0xb0));
    doc.result = Object.assign({}, extra.result || {}, { status: extra.status || 'ok' });
    doc.statsSlots = statsSlots();
    squadStatsSlots();
    doc.commentaryColours = commentaryColours();
    doc.playerOfMatch = m.i32(stats + 0xd0);
    if (extra.check !== undefined) doc.check = extra.check;
    return doc;
  }

  // P3-UI3: the recorder's own state at a loop head, so the recording can be
  // cut back to it when the engine's memory goes back to that loop head
  // (src/io/checkpoints.js, engine-world.js liveMatch rewindTo). Rows are
  // only ever appended, except commentary rows, which syncEvents replaces;
  // so a mark keeps the row counts, the commentary list itself (shallow),
  // the last rows compared against and the fields finish() sets.
  const APPEND = { frames, lineup, sideline, teamRows, playerRows, incidentRows, zoneRows, gone, possRows, captainRows, refCalls };
  const HEAD = ['result', 'check', 'statsSlots', 'commentaryColours', 'playerOfMatch', 'saveCheck', 'seconds'];
  function mark() {
    const lens = {};
    for (const k in APPEND) lens[k] = APPEND[k].length;
    const head = {};
    for (const k of HEAD) head[k] = doc[k];
    return { lens, events: events.slice(), lastTeam: lastTeam.slice(), lastPlayers: lastPlayers.map(a => a.slice()),
      lastInc, lastGone, evSeen, lastTick, sideKey, owners: owners.slice(), head, lastPoss, lastCaptain: lastCaptain.slice(), lastCall,
      slots: teams.map(t => t.squad.map(q => q.statsSlot)) };
  }
  function rewind(mk) {
    for (const k in APPEND) APPEND[k].length = mk.lens[k];
    events.length = 0;
    for (const r of mk.events) events.push(r);
    for (let s = 0; s < 2; s++) { lastTeam[s] = mk.lastTeam[s]; lastPlayers[s] = mk.lastPlayers[s].slice(); }
    lastInc = mk.lastInc; lastGone = mk.lastGone; evSeen = mk.evSeen; lastTick = mk.lastTick; sideKey = mk.sideKey;
    lastPoss = mk.lastPoss; lastCaptain[0] = mk.lastCaptain[0]; lastCaptain[1] = mk.lastCaptain[1]; lastCall = mk.lastCall;
    for (let i = 0; i < owners.length; i++) owners[i] = mk.owners[i];
    for (const k of HEAD) doc[k] = mk.head[k];
    teams.forEach((t, s) => t.squad.forEach((q, j) => { q.statsSlot = mk.slots[s][j]; }));
  }

  return { doc, loopHead, finish, mark, rewind, persons, teamRows, playerRows, incidentRows, get tick() { return lastTick; } };
}

// The result fields record_frames.py takes from the replay (Replay.result).
function result(m, mt) {
  const st = m.u32(mt + 0x90);
  return { score: [m.i8(st + 0x6c), m.i8(st + 0x72)], half_time: [m.i8(st + 0x6d), m.i8(st + 0x73)],
    tick: m.i32(mt + 0xb0), clock: m.i32(mt + 0xac), state: m.u32(mt + 0x6c8),
    random_index: m.i32(mt + 0x4317c), seed: [m.i32(mt + 0x427b0), m.i32(mt + 0x427b4)] };
}

// record_frames.py's check against the save's replay list entry.
function checkAgainst(ref, res) {
  if (!ref) return null;
  const out = {};
  for (const k of ['score', 'tick', 'clock', 'random_index']) out[k] = [ref[k] === undefined ? null : ref[k], res[k] === undefined ? null : res[k]];
  return out;
}

// Byte runs where a packed MATCH_STATS differs from the saved record
// (replay_pkm.compare_stats): bytes 1..4 (the archive id) skipped, runs
// joined across gaps of up to 4 bytes.
function compareStats(got, saved) {
  const runs = [];
  for (let i = 0; i < Math.min(got.length, saved.length); i++) {
    if (got[i] !== saved[i] && !(i >= 1 && i <= 4)) {
      const l = runs[runs.length - 1];
      if (l && i - l[1] <= 4) l[1] = i; else runs.push([i, i]);
    }
  }
  return runs;
}

// record_frames.py compare_with_save, given the packed record after the
// post-match step (`packed`) and the save's record decoded by
// tools/cm0304_matchstats.py (meta.saveRecord, see record_frames.py
// --meta-only).
const TEAM_NAMES = ['x08', 'goals', 'x0a', 'goals_conceded', 'penalties', 'penalties_scored', 'x0e', 'x0f', 'x10',
  'shots', 'shots_on_target', 'corners', 'free_kicks', 'throw_ins', 'fouls', 'offsides', 'yellow_cards', 'red_cards'];
const TEAM_WORDS = { pass_attempts: 20, passes_completed: 21, tackles_attempted: 22, tackles_won: 23, headers_attempted: 24, headers_won: 25 };
function saveCheck(doc, packed, meta) {
  if (!meta || !meta.saved) return { summary: 'no saved record' };
  const saved = Uint8Array.from(meta.saved.match(/../g).map(h => parseInt(h, 16)));
  const runs = compareStats(packed, saved);
  const rec = meta.saveRecord;
  const diffs = [];
  for (let side = 0; side < 2; side++) {
    const tr = doc.teamStats.filter(r => r[1] === side);
    const last = tr[tr.length - 1][2];
    const team = rec.teams[side];
    TEAM_NAMES.forEach((name, k) => {
      if (name in team && team[name] !== last[k]) diffs.push(`team ${side} ${name}: recorded ${last[k]}, save ${team[name]}`);
    });
    for (const [name, k] of Object.entries(TEAM_WORDS)) {
      if (team[name] !== last[k]) diffs.push(`team ${side} ${name}: recorded ${last[k]}, save ${team[name]}`);
    }
    const finals = new Map();
    for (const r of doc.playerStats) if (r[1] === side) finals.set(r[2], r[3]);
    for (const [slot, pr] of finals) {
      const sp = team.players[slot];
      for (const [off, name] of meta.playerBytes) {
        if (off === 0x1e) continue;      // written by the post-match step
        if (sp[name] !== pr[off - 0x0c]) diffs.push(`player ${side}/${slot} ${name}: recorded ${pr[off - 0x0c]}, save ${sp[name]}`);
      }
      for (const [off, name] of meta.playerTail) {
        if (sp[name] !== pr[off - 0x0c]) diffs.push(`player ${side}/${slot} ${name}: recorded ${pr[off - 0x0c]}, save ${sp[name]}`);
      }
      if (sp.person_id !== doc.statsSlots[side][slot]) diffs.push(`player ${side}/${slot} person: recorded ${doc.statsSlots[side][slot]}, save ${sp.person_id}`);
    }
  }
  const inc = doc.incidents.length ? doc.incidents[doc.incidents.length - 1][1] : [];
  const got = inc.map(i => [i[0], i[1], i[2], i[4]]);
  const want = rec.incidents.map(i => [i.team, i.slot, i.type, i.minute]);
  if (!sameList(got, want)) diffs.push(`incidents: recorded ${JSON.stringify(got)}, save ${JSON.stringify(want)}`);
  return { summary: `pack runs ${runs.length}, field diffs ${diffs.length}`, packRuns: runs, diffs: diffs.slice(0, 200),
    saveScore: rec.score.ft, playerOfMatch: rec.player_of_match };
}

module.exports = { recorder, result, checkAgainst, compareStats, saveCheck, position, label, ballAt, keeperIcons,
  FRAME_FIELDS, PERSON_FIELDS, EVENT_FIELDS, EVENT_TABLE_LABEL };
