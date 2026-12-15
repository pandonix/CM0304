// P6-O1: a human manager's touchline changes during a live match, the way
// the original hands them to its engine (decoded in docs/match-commands.md).
//
// The original never pokes the running match. When the tactics screen is
// confirmed at a stoppage, 005c02b0 turns what was edited into change
// records, all stamped with the tick the session stopped at (MATCH_SESSION
// +0x64) and the side byte (1 when the edited club is the away team):
//   kind 2 PLAYER_TACTICS_CHANGE (0x64 bytes) per role slot touched, slots 0..10 in order
//   kind 3 TEAM_TACTICS_CHANGE   (0x20) when the team instructions were touched
//   kind 4 SUBSTITUTION          (0x14) / kind 6 PLAYER_INJURED (0x14), in the order made
//   kind 5 TACTIC_ROLES_CHANGE   (0x84) when the captain or set-piece takers were touched
// 005b11e0 then drops that side's records at or after the tick (008d6930),
// appends the new ones to the MATCH's change list +0x4276c (008df590), packs
// the match into the session's archive and replays it from kick-off
// (rebuild_match, MATCH::start, calculate_incidents). In the replay the
// records are ordinary archive input: 008e2840 plays the ones whose tick is
// MATCH +0xb0 for a side whose manager has +0x878 bit 0, on a step with the
// clock stopped and MATCH +0x6c8 bit 0x40000 (simulate.js clockStopped).
//
// So a command here is a change record. Two ways in, with the same records:
//   appendLive(m, mt, recs): the records built in memory the way the
//     archive reader (unpack.js changeLogRead) builds them and put on the
//     live list; the engine plays on. The replay up to the tick does not
//     look at them, so the match is the one the original's rebuild plays.
//   packRecords(recs): the archive bytes (header u8 kind, i32 tick, u8 side,
//     then the payload as 008e2610's readers take it), appended to a .pkm
//     whose log they extend (the Unicorn check, tools/match-oracle/command_inject.py).
//
// The original's own structures are read here (team, manager, TACTICS); no
// engine function is changed. Offsets are 4.1.5.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const U = node ? require('../core/unpack.js') : root.CMUnpack;

  const LIST = 0x4276c;              // MATCH: the change list (vt, storage +4, i16 count +8, i16 capacity +0xc)
  const VT_CHANGE_ARRAY = 0x00c42fcc;
  const SIZE = { 2: 0x64, 3: 0x20, 4: 0x14, 5: 0x84, 6: 0x14 };
  const VTABLE = { 2: 0x00beb524, 3: 0x00beb534, 4: 0x00beb544, 5: 0x00beb820, 6: 0x00beb554 };
  const TACTICS = 0x8f0, ROLES = 0xcb8;          // MATCH_MANAGER
  const SLOT = 0x52, SLOTS = 0x30;               // PLAYER_TACTICS stride and first slot in TACTICS
  const TEAM32 = 0x3ba, TEAM64 = 0x3be;          // TACTICS: the team instruction words

  // The team instructions panel (TEAM_INSTRUCTIONS_PANEL 005c1950 /
  // 005c1c90) edits these runs of the 32-bit word; each run keeps one bit.
  // Names are ours; the value names follow the game's (008bdde0).
  const TEAM_INSTRUCTIONS = [
    { id: 'passing', values: { mixed: 0x1, short: 0x2, direct: 0x4, long: 0x8 } },
    { id: 'focus', values: { mixed: 0x10, both: 0x20, left: 0x40, right: 0x80, middle: 0x100 } },
    { id: 'tackling', values: { normal: 0x200, easy: 0x400, hard: 0x800 } },
    { id: 'closingDown', values: { standOff: 0x1000, ownHalf: 0x2000, always: 0x4000 } },
    { id: 'offsideTrap', values: { no: 0x8000, yes: 0x10000 } },
    { id: 'counterAttack', values: { no: 0x20000, yes: 0x40000 } },
    { id: 'menBehindBall', values: { no: 0x80000, yes: 0x100000 } },
    { id: 'mentality', values: { normal: 0x200000, ultraDefensive: 0x400000, defensive: 0x800000, attacking: 0x1000000, gungHo: 0x2000000 } },
    { id: 'marking', values: { zonal: 0x4000000, man: 0x8000000 } },
  ];
  const groupMask = g => Object.values(g.values).reduce((a, v) => a | v, 0) >>> 0;

  // The individual instructions (player_instructions panel) live in the
  // two 64-bit words of PLAYER_TACTICS, +0x3c and +0x44, in runs that the
  // reader keeps to one bit each (unpack.js FIX_3C / FIX_44). They are
  // offered as raw runs: { word: 0x3c | 0x44, run: index, bit: index }.
  const PLAYER_RUNS = { 0x3c: 'FIX_3C', 0x44: 'FIX_44' };

  const i8 = v => (v << 24) >> 24;
  const team = (m, mt, side) => m.u32((mt + 0x88 + 4 * side) >>> 0);
  const manager = (m, mt, side) => m.u32(team(m, mt, side) + 0x444);

  // ---- reading the state the tactics screen shows ------------------------------------
  // P6-S: the tactics screen's substitution rules (008f33e0, 008f1a80,
  // 005bdc60; docs/substitutions.md) read the side's MATCH_STATS lines
  // (MATCH +0x90, team record +0x5a0 + 0x688 * side, lines +0xc8 + 0x40 * i,
  // as many as the byte +8) and, per line, the minutes +0x1d (replaced),
  // +0x1f (came on), +0x20 (injured and unable to go on), +0x21 (sent off).
  function statsLines(m, mt, side) {
    const ts = (m.u32(mt + 0x90) + 0x5a0 + 0x688 * side) >>> 0;
    const out = [];
    for (let k = 0; k < m.u8(ts + 8); k++) {
      const L = (ts + 0xc8 + 0x40 * k) >>> 0;
      out.push({ line: L, off: m.u8(L + 0x1d), on: m.u8(L + 0x1f), injured: m.u8(L + 0x20), red: m.u8(L + 0x21) });
    }
    return out;
  }

  // 008c1bc0: a stats line's condition, the signed byte +0x0d x 3 / 5 + 40
  // as a byte, kept to 1..100
  function conditionOf(b) {
    const v = ((Math.trunc(b * 3 / 5) + 40) << 24) >> 24;
    return v > 100 ? 100 : v < 1 ? 1 : v;
  }
  // a STRING (+4 the node, its +8 the UTF-16 text), as frames.js reads names
  function wideString(m, a) {
    const n = m.u32(a + 4), s = n ? m.u32(n + 8) : 0;
    let out = '';
    for (let i = 0; s && i < 64; i++) { const c = m.u16(s + 2 * i); if (!c) break; out += String.fromCharCode(c); }
    return out;
  }
  // list k of the manager's TACTIC_ROLES (+4 + 0xc k: storage +4, i16 count +8)
  function roleList(m, g, k) {
    const l = g + ROLES + 4 + 0xc * k, n = m.i16(l + 8), st = m.u32(l + 4), out = [];
    for (let i = 0; i < n && i < 64; i++) out.push(m.i32(st + 4 * i));
    return out;
  }

  function teamState(m, mt, side) {
    const t = team(m, mt, side), g = manager(m, mt, side);
    const n = m.u8(t + 0x528);
    const players = [];
    const lines = statsLines(m, mt, side);
    for (let i = 0; i < n; i++) {
      const p = m.u32(t + 0x4cc + 4 * i);
      if (!p) continue;
      const status = m.u8(p + 0x8a6);
      const L = m.u32(p + 0xc60), ln = lines[i];
      players.push({
        // P6-S: the stats line of squad index i (the screen reads line i;
        // statsLine says whether that is the player's own +0xc60) and its minutes
        statsLine: !!ln && ln.line === L,
        offMin: L ? m.u8(L + 0x1d) : 0, onMin: L ? m.u8(L + 0x1f) : 0, injuredMin: L ? m.u8(L + 0x20) : 0, redMin: L ? m.u8(L + 0x21) : 0,
        keeper: (m.u16(p + 0x882) & 1) !== 0,
        index: i,                               // the record's squad index (team +0x4cc)
        uid: m.i32(p + 0xc), shirt: m.i32(p + 0x82c),
        slot: i8(m.u8(p + 0x830)), role: i8(m.u8(p + 0x831)), status,
        onPitch: status === 1 || status === 4 || status === 7,
        canComeOn: status === 8,
        injured: status === 4,
        replaced: m.i32(p + 0xc58), replacedBy: m.i32(p + 0xc5c),
        // P6-LOOK: what the list of the screen shows (005c4e30 fill, its
        // icon column and 005c2850's columns), from the same stats line:
        // +0x19 bookings (008f25e0), +0x0c > 0 a knock (008f2540, with
        // +0x20 clear), +0x22 the rating (008f1820), the condition of +0x0d
        // as 008c1bc0 gives it; the person id (+0x788 -> +8) the screen
        // keeps per squad member (005c0ad0) and its captain list holds
        booked: L ? m.u8(L + 0x19) : 0, knock: L ? m.i8(L + 0xc) : 0, rating: L ? m.u8(L + 0x22) : 0,
        condition: L ? conditionOf(m.i8(L + 0xd)) : null,
        pid: m.u32(p + 0x788) ? m.i32(m.u32(p + 0x788) + 8) : -1,
      });
    }
    const w32 = m.u32(g + TACTICS + TEAM32);
    const instructions = {};
    for (const grp of TEAM_INSTRUCTIONS) {
      const v = w32 & groupMask(grp);
      instructions[grp.id] = Object.keys(grp.values).find(k => grp.values[k] === v) || null;
    }
    const roles = [];
    for (let s = 0; s < 11; s++) {
      const e = g + TACTICS + SLOTS + SLOT * s;
      roles.push({ slot: s, position: m.u16(e + 0x34), position2: m.u16(e + 0x36),
        word3c: [m.u32(e + 0x3c), m.u32(e + 0x40)], word44: [m.u32(e + 0x44), m.u32(e + 0x48)] });
    }
    return {
      side, human: (m.u8(g + 0x878) & 1) !== 0,
      subsLeft: m.u8(g + 0xd48),
      // P6-S: the screen takes +0xd48 and +0xd49 as signed bytes (005c0ad0
      // writes them, 005bedb0 reads them into TACTICS_DETAILS +0x1f / +0x20)
      gkSubs: m.u8(g + 0xd49), squadSize: m.i8(t + 0x564),
      linesOff: lines.filter(x => x.off !== 0).length,
      rule: m.i8(mt + 0x30),
      // P6-SW: the screen's "no substitutions" byte (TACTICS_DETAILS +0x1e,
      // from TACTIC_SCREEN +0x238d): 00596ea0 sets it when the MATCH's
      // +0x6c8 bit 17 is clear (and no highlights are being watched); the
      // session's own flag for it is the same bit at the stop (005aec90 /
      // 005ad190 -> 00594d90 message 0x16). Clear in every match the page plays.
      noSubs: ((m.u32(mt + 0x6c8) >>> 17) & 1) === 0,
      captainId: m.i32(g + ROLES + 0x64),
      // P6-LOOK: the screen's captain (008f3070): its roles copy's list 7
      // (the captains in order) and the captain id 005c0ad0 writes into the
      // copy, the person of squad index +0x8e4
      captainIndex: m.i8(g + 0x8e4), captainList: roleList(m, g, 7),
      // the tactic's name (TACTICS +6), the screen's subtitle (005be8b0)
      tacticName: wideString(m, g + TACTICS + 6),
      // P6-FLOW: both managers' tactic names (home, away): the opponent's
      // tactics screen (a view) shows its side's name as the subtitle (§16 041)
      tacticNames: [0, 1].map(k => wideString(m, manager(m, mt, k) + TACTICS + 6)),
      players, instructions, teamWord: w32, teamWord64: [m.u32(g + TACTICS + TEAM64), m.u32(g + TACTICS + TEAM64 + 4)], roles,
    };
  }

  // ---- commands -> record specs ----------------------------------------------------------
  // A record spec: { kind, side, tick, ...payload } with
  //   2: slot, tactics (the 0x52 bytes of a PLAYER_TACTICS, the vtable dword included)
  //   3: w32, w64lo, w64hi
  //   4: out, on (squad indexes)       6: out
  //   5: roles (the 0x74 bytes of a TACTIC_ROLES as lists: {lists: [[ids]x8], d64, b68: [11]})
  class CommandError extends Error {}

  function readSlot(m, g, s) {
    const e = g + TACTICS + SLOTS + SLOT * s;
    const b = new Uint8Array(SLOT);
    for (let k = 0; k < SLOT; k++) b[k] = m.u8(e + k);
    return b;
  }
  const dv = b => new DataView(b.buffer, b.byteOffset, b.byteLength);

  function readRoles(m, g) {
    const r = g + ROLES;
    const lists = [];
    for (let i = 0; i < 8; i++) {
      const l = r + 4 + 0xc * i, n = m.i16(l + 8), st = m.u32(l + 4);
      const a = [];
      for (let k = 0; k < n; k++) a.push(m.i32(st + 4 * k));
      lists.push(a);
    }
    const b68 = [];
    for (let k = 0; k < 11; k++) b68.push(m.u8(r + 0x68 + k));
    return { lists, d64: m.i32(r + 0x64), b68 };
  }

  // Build the records one confirmed tactics screen makes, in 005c02b0's
  // order. `cmds` is a list of commands (src/ui/commands.js documents them);
  // edits of the same slot, of the team word or of the roles are merged
  // into one record each, as the screen keeps one edited copy.
  function buildRecords(m, mt, side, tick, cmds) {
    const g = manager(m, mt, side), t = team(m, mt, side);
    const st = teamState(m, mt, side);
    const slots = new Map();            // slot -> edited PLAYER_TACTICS bytes
    const slotBytes = s => { if (!slots.has(s)) slots.set(s, readSlot(m, g, s)); return slots.get(s); };
    let w32 = null, w64 = null;
    let roles = null;
    const moves = [];                   // kinds 4 and 6, in order
    let subs = st.subsLeft;
    const off = new Set(), on = new Set();
    const byIndex = i => st.players.find(p => p.index === i);
    for (const c of cmds) {
      switch (c.kind) {
        case 'sub': {
          const a = byIndex(c.off), b = byIndex(c.on);
          if (!a || !b) throw new CommandError('sub: no such player');
          if (!a.onPitch || off.has(a.index)) throw new CommandError('sub: the player going off is not on the pitch');
          if (!b.canComeOn || on.has(b.index)) throw new CommandError('sub: the player coming on is not an available substitute');
          // P6-SW: no check of the count here. 005c02b0 makes a kind 4 of
          // every entry of the screen's list, and the screen lets one more
          // through when it has no ordinary one left but a keeper one
          // (R11, 008f36cf); 008df600 then takes +0xd48 below 0. The limit
          // is the screen's (tactics-model.js subRules).
          subs--; off.add(a.index); on.add(b.index);
          moves.push({ kind: 4, out: a.index, on: b.index });
          break;
        }
        case 'takeOff': {
          const a = byIndex(c.player);
          if (!a || !a.onPitch || off.has(a.index)) throw new CommandError('takeOff: the player is not on the pitch');
          off.add(a.index);
          moves.push({ kind: 6, out: a.index });
          break;
        }
        case 'instruction': {
          const grp = TEAM_INSTRUCTIONS.find(x => x.id === c.group);
          if (!grp || !(c.value in grp.values)) throw new CommandError(`instruction: unknown ${c.group} ${c.value}`);
          if (w32 === null) { w32 = st.teamWord; w64 = st.teamWord64.slice(); }
          w32 = ((w32 & ~groupMask(grp)) | grp.values[c.value]) >>> 0;
          break;
        }
        case 'mentality':
          return buildRecords(m, mt, side, tick, cmds.map(x => (x === c ? { kind: 'instruction', group: 'mentality', value: c.value } : x)));
        case 'swapRoles': {        // two players exchange their positions and instructions
          // 008c14d0 (TACTICS::swap the two slots; every byte but the
          // vtable, 008bc720) on the screen's copy. 005c02b0 then redoes the
          // copy's grid (008c0990), which for a swap gives each slot the
          // grid bytes the other had: the grid of a slot follows from its
          // own position words and the count per line, and a swap keeps both.
          if (!(c.slotA >= 0 && c.slotA < 11 && c.slotB >= 0 && c.slotB < 11)) throw new CommandError('swapRoles: slots are 0..10');
          const a = slotBytes(c.slotA), b = slotBytes(c.slotB);
          const tmp = a.slice(4); a.set(b.slice(4), 4); b.set(tmp, 4);
          break;
        }
        case 'role': {             // a slot's PLAYER_TACTICS from a template (0x52 bytes, e.g. a library tactic's slot)
          const a = slotBytes(c.slot);
          if (!c.tactics || c.tactics.length !== SLOT) throw new CommandError('role: tactics must be 0x52 bytes');
          a.set(c.tactics.subarray(4), 4);
          break;
        }
        case 'playerInstruction': {  // set a word of a slot: { slot, word: 0x3c|0x44, lo, hi, mask: [lo, hi] }
          const a = slotBytes(c.slot), d = dv(a);
          if (c.word !== 0x3c && c.word !== 0x44) throw new CommandError('playerInstruction: word is 0x3c or 0x44');
          const [ml, mh] = c.mask || [0xffffffff, 0xffffffff];
          d.setUint32(c.word, ((d.getUint32(c.word, true) & ~ml) | (c.lo & ml)) >>> 0, true);
          d.setUint32(c.word + 4, ((d.getUint32(c.word + 4, true) & ~mh) | (c.hi & mh)) >>> 0, true);
          break;
        }
        case 'captain': {
          if (!roles) roles = readRoles(m, g);
          const p = st.players.find(x => x.uid === c.uid || x.index === c.player);
          if (!p) throw new CommandError('captain: no such player');
          roles.d64 = personIdOf(m, t, p.index);
          break;
        }
        case 'shout':
          throw new CommandError('shout: Championship Manager 03/04 has no touchline shouts');
        default:
          throw new CommandError(`unknown command ${c.kind}`);
      }
    }
    const recs = [];
    // 005c02b0: a kind 2 for each slot 008bc700 finds changed against the
    // manager's TACTICS (a swap back, or of two equal slots, makes none)
    for (let s = 0; s < 11; s++) if (slots.has(s) && !sameSlot(slots.get(s), readSlot(m, g, s))) recs.push({ kind: 2, side, tick, slot: s, tactics: slots.get(s) });
    if (w32 !== null) recs.push({ kind: 3, side, tick, w32, w64lo: w64[0], w64hi: w64[1] });
    for (const x of moves) recs.push(Object.assign({ side, tick }, x));
    if (roles) recs.push({ kind: 5, side, tick, roles });
    return recs;
  }

  // 008bc5f0: two PLAYER_TACTICS are equal when each of the 24 grid
  // points (+4, two bytes each) has its first byte or its second byte equal
  // (the original's test: either one is enough), and +0x34..+0x50 are equal
  // (u16 +0x34, +0x36, +0x38, bytes +0x3a, +0x3b, dwords +0x3c..+0x48,
  // bytes +0x4c..+0x50; +0x51 is not looked at).
  function sameSlot(a, b) {
    for (let k = 4; k < 0x34; k += 2) if (a[k] !== b[k] && a[k + 1] !== b[k + 1]) return false;
    for (let k = 0x34; k <= 0x50; k++) if (a[k] !== b[k]) return false;
    return true;
  }

  // 007b2180: the number of substitutes named for a match by the
  // competition rule byte (MATCH +0x30); 008e97c0 writes 11 + this into each
  // MATCH_TEAM +0x564 before create_squad (00964720) fills the squad, with
  // `away` 0 for the home team and 1 for the away team (only rule 0x16 tells
  // them apart). Rules above 0x17 give 5.
  const BENCH = [7, 5, 3, 5, 7, 4, 4, 6, 12, 7, 9, 5, 5, 5, 5, 6, 8, 9, 12, 0, 7, 7, -1, 5];
  function benchSize(rule, away) {
    rule = (rule << 24) >> 24;
    if (rule < 0 || rule > 0x17) return 5;
    if (rule === 0x16) return away ? 5 : 9;
    return BENCH[rule];
  }

  // the database id of squad member i's person (+0x788 -> +4), the value
  // 008df600 compares with the roles' +0x64
  function personIdOf(m, t, i) {
    const p = m.u32(t + 0x4cc + 4 * i);
    const o = p ? m.u32(p + 0x788) : 0;
    return o ? m.i32(o + 4) : -1;
  }

  // ---- records in memory (as unpack.js changeLogRead makes them) ------------------------
  function writeRecord(m, r) {
    const c = m.malloc(SIZE[r.kind]); m.fill(c, SIZE[r.kind], 0);
    m.w8(c + 4, r.kind); m.w32(c + 8, -1); m.w8(c + 0xc, 0xff);
    m.w32(c, VTABLE[r.kind]);
    if (r.kind === 2) {
      U.playerTacticsCtor(m, c + 0x12);
      m.w8(c + 0x10, r.slot);
      // the fields PLAYER_TACTICS::read fills (unpack.js playerTacticsRead)
      const d = dv(r.tactics), e = c + 0x12;
      for (let k = 4; k < 0x34; k++) m.w8(e + k, r.tactics[k]);
      m.w16(e + 0x34, d.getUint16(0x34, true)); m.w16(e + 0x36, d.getUint16(0x36, true));
      m.w8(e + 0x3b, r.tactics[0x3b]);
      m.w32(e + 0x3c, d.getUint32(0x3c, true)); m.w32(e + 0x40, d.getUint32(0x40, true));
      m.w8(e + 0x4d, r.tactics[0x4d]); m.w8(e + 0x4c, r.tactics[0x4c]);
      m.w32(e + 0x44, d.getUint32(0x44, true)); m.w32(e + 0x48, d.getUint32(0x48, true));
      m.w8(e + 0x4e, r.tactics[0x4e]); m.w8(e + 0x4f, r.tactics[0x4f]); m.w8(e + 0x50, r.tactics[0x50]);
    } else if (r.kind === 3) {
      m.w32(c + 0x10, U.VT.TEAM_TACTICS); m.w32(c + 0x14, r.w32);
      m.w32(c + 0x18, r.w64lo); m.w32(c + 0x1c, r.w64hi);
    } else if (r.kind === 4) {
      m.w8(c + 0x10, r.out); m.w8(c + 0x11, r.on);
    } else if (r.kind === 5) {
      const R = c + 0x10;
      U.rolesCtor(m, R);
      // TACTIC_ROLES::unpack with the eight counted lists (unpack.js rolesRead)
      const bytes = packRolesBytes(r.roles);
      const s = new U.Stream(bytes, 0);
      U.rolesRead(m, s, R);
    } else {
      m.w8(c + 0x10, r.out);
    }
    m.w8(c + 4, r.kind); m.w32(c + 8, r.tick); m.w8(c + 0xc, r.side);
    return c;
  }

  // 008d6930: the side's records at or after `tick` leave the list (from the
  // end back to the first record before the tick). Returns how many.
  function dropFrom(m, mt, side, tick) {
    const l = (mt + LIST) >>> 0;
    let n = 0;
    for (let i = m.i16(l + 8) - 1; i >= 0; i--) {
      const c = m.u32(m.u32(l + 4) + 4 * i);
      if (!c) continue;
      if (m.i32(c + 8) < tick) break;
      if (i8(m.u8(c + 0xc)) === side) {
        const st = m.u32(l + 4);
        for (let k = i; k < m.i16(l + 8) - 1; k++) m.w32(st + 4 * k, m.u32(st + 4 * k + 4));
        m.w16(l + 8, m.i16(l + 8) - 1);
        n++;
      }
    }
    return n;
  }

  // 008df590: the records go on the MATCH's list in order (storage grown by
  // 10 at a time, as 005cdab0 grows it)
  function appendLive(m, mt, recs) {
    const l = (mt + LIST) >>> 0;
    if (m.u32(l) !== VT_CHANGE_ARRAY) throw new CommandError('the MATCH has no change list');
    if (recs.length) dropFrom(m, mt, recs[0].side, recs[0].tick);
    for (const r of recs) {
      const c = writeRecord(m, r);
      const n = m.i16(l + 8), cap = m.i16(l + 0xc);
      if (n === cap) {
        m.w16(l + 0xc, cap + 10);
        m.w32(l + 4, m.realloc(m.u32(l + 4), (((cap + 10) << 16) >> 16) * 4));
      }
      m.w32(m.u32(l + 4) + 4 * n, c);
      m.w16(l + 8, n + 1);
    }
    return recs.length;
  }

  // ---- records as archive bytes ------------------------------------------------------------
  class Out {
    constructor() { this.b = []; }
    u8(v) { this.b.push(v & 0xff); }
    u16(v) { this.u8(v); this.u8(v >> 8); }
    u32(v) { this.u16(v); this.u16(v >>> 16); }
    bytes() { return Uint8Array.from(this.b); }
  }
  function packRolesBytes(roles) {
    const o = new Out();
    o.u16(-1);
    for (const l of roles.lists) { o.u16(l.length); for (const v of l) o.u32(v); }
    o.u32(roles.d64);
    for (const v of roles.b68) o.u8(v);
    return o.bytes();
  }
  function packRecords(recs) {
    const o = new Out();
    for (const r of recs) {
      o.u8(r.kind); o.u32(r.tick); o.u8(r.side);
      if (r.kind === 2) {
        const t = r.tactics, d = dv(t);
        o.u8(r.slot);
        for (let k = 4; k < 0x34; k++) o.u8(t[k]);
        o.u16(d.getUint16(0x34, true)); o.u16(d.getUint16(0x36, true));
        o.u8(t[0x3b]);
        o.u32(d.getUint32(0x3c, true)); o.u32(d.getUint32(0x40, true));
        o.u8(t[0x4d]); o.u8(t[0x4c]);
        o.u32(d.getUint32(0x44, true)); o.u32(d.getUint32(0x48, true));
        o.u8(t[0x4e]); o.u8(t[0x4f]); o.u8(t[0x50]);
      } else if (r.kind === 3) {
        o.u32(r.w32); o.u32(r.w64lo); o.u32(r.w64hi);
      } else if (r.kind === 4) {
        o.u8(r.out); o.u8(r.on);
      } else if (r.kind === 5) {
        for (const v of packRolesBytes(r.roles)) o.u8(v);
      } else o.u8(r.out);
    }
    return o.bytes();
  }

  // The records already on the list, read back as specs (for packing a
  // live match's log, and for the round-trip check against an archive).
  function listRecords(m, mt) {
    const l = (mt + LIST) >>> 0, out = [];
    for (let i = 0; i < m.i16(l + 8); i++) {
      const c = m.u32(m.u32(l + 4) + 4 * i);
      const kind = m.u8(c + 4), r = { kind, tick: m.i32(c + 8), side: i8(m.u8(c + 0xc)) };
      if (kind === 2) {
        r.slot = m.u8(c + 0x10);
        r.tactics = new Uint8Array(SLOT);
        for (let k = 0; k < SLOT; k++) r.tactics[k] = m.u8(c + 0x12 + k);
      } else if (kind === 3) { r.w32 = m.u32(c + 0x14); r.w64lo = m.u32(c + 0x18); r.w64hi = m.u32(c + 0x1c); }
      else if (kind === 4) { r.out = m.u8(c + 0x10); r.on = m.u8(c + 0x11); }
      else if (kind === 5) {
        const R = c + 0x10, lists = [];
        for (let k = 0; k < 8; k++) {
          const ll = R + 4 + 0xc * k, a = [];
          for (let j = 0; j < m.i16(ll + 8); j++) a.push(m.i32(m.u32(ll + 4) + 4 * j));
          lists.push(a);
        }
        const b68 = [];
        for (let k = 0; k < 11; k++) b68.push(m.u8(R + 0x68 + k));
        r.roles = { lists, d64: m.i32(R + 0x64), b68 };
      } else r.out = m.u8(c + 0x10);
      out.push(r);
    }
    return out;
  }

  // ---- stoppages -----------------------------------------------------------------------------
  // After a step, MATCH +0x5ee8 non-zero is a stop the session lists
  // (005aec90): type 5 when it is 1 with +0x6c8 bit 3, 1 when it is 1
  // otherwise, else its value; with each the two teams' +0x5a0 bytes (a
  // man of that team down or sent off) and, for type 1, bit 17 of +0x6c8
  // inverted. The session halts a waiting tactics screen at a type 1, 5 or
  // 2 stop (005ae370); it opens the screen of a team whose byte is set by
  // itself (005ad190). The records then carry this loop head's tick.
  function stopAfterStep(m, mt) {
    const s = m.u8(mt + 0x5ee8);
    if (!s) return null;
    const f = m.u32(mt + 0x6c8);
    const type = s === 1 ? ((f & 8) ? 5 : 1) : s;
    return { tick: m.i32(mt + 0xb0), type, down: [m.u8(team(m, mt, 0) + 0x5a0), m.u8(team(m, mt, 1) + 0x5a0)],
      flag: type === 1 ? ((~f >>> 17) & 1) : 0, haltsWaiting: type === 1 || type === 5 || type === 2 };
  }

  const api = { TEAM_INSTRUCTIONS, PLAYER_RUNS, SIZE, CommandError, teamState, statsLines, buildRecords, writeRecord, appendLive,
    dropFrom, packRecords, listRecords, stopAfterStep, personIdOf, sameSlot, benchSize, readSlot };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMMatchCommands = api;
})(this);
