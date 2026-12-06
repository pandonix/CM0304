// Field tables for the match objects, with accessors over Mem.
//
// The engine keeps the original byte layout (see mem.js), so this file is
// the map of what is known about that layout. Each table lists only offsets
// with evidence in the original code or in a run of it:
//   high:   read from a constructor, a pack/unpack routine, or a verified
//           port, and seen to behave so in the Unicorn whole-match run;
//   medium: read from the code that uses it; meaning inferred from use;
//   low:    the offset and type are sure, the meaning is a guess.
// Offsets not listed are unknown, not unused. Ported functions keep reading
// raw offsets; these tables are for the session, the input boundary and the
// frame extraction, and as documentation.
//
// Units (from MATCH_STADIUM setup 00959310 and the whole-match run):
// positions are in tenths of a yard (goal 80 wide, bar at 27). The pitch is `length` (default 1100) along y
// and `width` (default 750) across x; a stadium's own size (yards) is x 10,
// clamped to 1000..1300 by 600..900. One simulation tick is 1/8 s of play
// clock before scaling: the match minute is clock * 1.5 / 480 + 1, so a
// match minute is 320 ticks, a half 14400 (MATCH+0xa0f48 holds the 1.5; it
// was +0xa0f40 in 4.1.0). Offsets are those of 4.1.5 (Chinese edition).
(function (root) {
  'use strict';

  // [name, offset, type, meaning, confidence]
  const MATCH = [
    ['vtable', 0x00, 'ptr', 'MATCH::vftable', 'high'],
    ['flag4', 0x04, 'u8', 'cleared by constructor and unpack', 'low'],
    ['version', 0x06, 'u16', 'engine version, 0xe0 in 4.1.5 (0xda in 4.1.0); old recordings set up by their version', 'high'],
    ['incidentsOnly', 0x08, 'u8', 'nonzero: no 2D simulation, the driver resolves incidents only (008d3520)', 'high'],
    ['fixture', 0x18, 'ptr', 'fixture/competition context; +0x60 (short) read at setup', 'medium'],
    ['rules', 0x38, 'u32', 'from stats +0x50; bits 0x81 allow extra time (minute limits 105/120)', 'medium'],
    ['weather', 0x59, 'i8', 'weather type; MATCH_STADIUM+0x1e flags derive from it (009594e0)', 'medium'],
    ['temperature', 0x5a, 'i8', 'weather strength/temperature; >25 sets heat flags', 'medium'],
    ['ball', 0x68, 'ptr', 'MATCH_BALL (constructor 0094c800), the live ball', 'high'],
    ['ball2', 0x6c, 'ptr', 'second MATCH_BALL', 'high'],
    ['linesman1', 0x70, 'ptr', 'MATCH_LINESMAN', 'high'],
    ['linesman2', 0x74, 'ptr', 'MATCH_LINESMAN', 'high'],
    ['referee', 0x78, 'ptr', 'MATCH_REFEREE', 'high'],
    ['stadium', 0x7c, 'ptr', 'MATCH_STADIUM (0x38 bytes): pitch size, crowd, weather flags', 'high'],
    ['stretcher1', 0x80, 'ptr', 'MATCH_STRETCHER_BEARER', 'high'],
    ['stretcher2', 0x84, 'ptr', 'MATCH_STRETCHER_BEARER', 'high'],
    ['home', 0x88, 'ptr', 'home MATCH_TEAM', 'high'],
    ['away', 0x8c, 'ptr', 'away MATCH_TEAM', 'high'],
    ['stats', 0x90, 'ptr', 'MATCH_STATS (0x12bc bytes, 008ba650); see STATS', 'high'],
    ['clock', 0xac, 'i32', 'match clock in ticks; advances only while state bit 0x20000 is set', 'high'],
    ['tick', 0xb0, 'i32', 'simulation tick, +1 per driver step; the driver stops past 96000', 'high'],
    ['nextEvent', 0xbc, 'i32', 'tick of the next scheduled step for the step scheduler', 'medium'],
    ['lastBooked', 0xc0, 'i32', 'tick up to which possession time was booked into stats +0xb4', 'medium'],
    ['state', 0x6c8, 'u32', 'state bits: 0x40 first half, 0x80 second half, 0x20 extra time, ' +
      '0x20000 clock running, 0x10000000 half-time done, 0x8000000 finished, 8 abandoned at 96000', 'medium'],
    ['restartX', 0x6e0, 'i32', 'restart spot x (compared with width/3 when picking a taker)', 'medium'],
    ['restartY', 0x6e4, 'i32', 'restart spot y', 'medium'],
    ['kickoffTeam', 0x5ebc, 'ptr', 'team that kicked off; MATCH_PLAYER+0x5b caches player.team == this', 'medium'],
    ['restartTeam', 0x5ec0, 'ptr', 'team taking the current restart', 'medium'],
    ['restartType', 0x5ec4, 'i32', 'restart kind 1..15 (selects the taker rule in 00956d30)', 'medium'],
    ['events', 0x5eec, 'struct', 'MATCH_EVENT_HANDLER (commentary text; own RANDOM at +0x3b4e8)', 'high'],
    ['keeperHome', 0x423e8, 'ptr', 'goalkeeper of side 0 (+ side*4)', 'high'],
    ['keeperAway', 0x423ec, 'ptr', 'goalkeeper of side 1', 'high'],
    ['restartTaker', 0x42424, 'ptr', 'player taking the current restart (00956d30)', 'medium'],
    ['actors', 0x426a0, 'ptr[]', 'persons acting this step; count at +0x42768', 'medium'],
    ['actorCount', 0x42768, 'i8', 'number of entries in actors', 'medium'],
    ['randomLog', 0x427a8, 'ptr', 'optional RANDOM draw logger (vtable +4 per draw)', 'high'],
    ['seed', 0x427ac, 'struct', 'RANDOM_SEED: vftable, then two ints (+0x427b0, +0x427b4)', 'high'],
    ['random', 0x427b8, 'struct', 'RANDOM (MT19937): state +4, index +0x9c4', 'high'],
    ['finalRandomIndex', 0x4317c, 'i32', 'RNG draw checkpoint compared on replay (play_match_to_time)', 'high'],
    ['tickLog', 0x43190, 'i32[]', '96000 ints, one per tick, cleared at match start', 'medium'],
    ['constants', 0xa0d90, 'struct', 'engine constants (init_engine_constants, ported)', 'high'],
    ['timeScale', 0xa0f48, 'f64', '1.5: clock ticks to minutes is clock * 1.5 / 480 (4.1.0: +0xa0f40)', 'high'],
    ['homeEdge', 0xa0f50, 'i32', 'home advantage -10..10 from the fixture context (00428b70; 4.1.0 00428d80, +0xa0f48)', 'medium'],
  ];

  const STADIUM = [
    ['source', 0x04, 'ptr', 'database stadium, or 0', 'high'],
    ['length', 0x08, 'i32', 'pitch length, 0.1 yd (default 1100; stadium size*10 in 1000..1300)', 'high'],
    ['width', 0x0c, 'i32', 'pitch width, 0.1 yd (default 750; stadium size*10 in 600..900)', 'high'],
    ['halfWidth', 0x10, 'i32', 'width / 2', 'high'],
    ['halfLength', 0x14, 'i32', 'length / 2', 'high'],
    ['refLength', 0x18, 'i32', 'always 1100', 'high'],
    ['flagA', 0x1c, 'u8', 'stadium flag bit 0; nonzero skips weather flags', 'medium'],
    ['flagB', 0x1d, 'u8', 'stadium flag bit 1', 'medium'],
    ['weatherFlags', 0x1e, 'u16', 'weather/ground bits from MATCH+0x59/+0x5a', 'medium'],
    ['surface', 0x20, 'i32', '10..26 from the stadium id (default 15)', 'low'],
    ['crowd', 0x24, 'i32', 'home + away crowd', 'high'],
    ['crowdHome', 0x28, 'i32', 'home crowd (read by setup_for_kickoff for +0xb38)', 'high'],
    ['crowdAway', 0x2c, 'i32', 'away crowd', 'high'],
    ['capacity', 0x30, 'i32', 'capacity (at least 10000 when no stadium)', 'medium'],
    ['match', 0x34, 'ptr', 'owning MATCH', 'high'],
  ];

  const TEAM = [
    ['vtable', 0x00, 'ptr', 'MATCH_TEAM::vftable', 'high'],
    ['form', 0x04, 'i8', 'team mood/form value added to the score difference (0095e8e0)', 'low'],
    ['reputation', 0x24, 'i16', 'from the club record +0x48 at setup', 'medium'],
    ['atOwnGround', 0x26, 'u8', 'this team plays at its own ground: create_squad (00958510) compares with the team MATCH_STADIUM::setup (00959310) returns; neither side at a neutral venue', 'high'],
    ['isAway', 0x27, 'u8', 'this != MATCH.home', 'high'],
    ['opponent', 0x28, 'ptr', 'the other MATCH_TEAM', 'high'],
    ['relationBase', 0x2c, 'i8', 'value added to player relation bytes at kick-off', 'high'],
    ['relationCount', 0x2d, 'i8', 'entries in relations', 'high'],
    ['relations', 0x34, 'struct', '50 entries of 0x14: type, value +2, person id +4', 'high'],
    ['id', 0x440, 'i32', 'team id', 'high'],
    ['manager', 0x444, 'ptr', 'MATCH_MANAGER (0xd6c bytes): tactics, captain index', 'high'],
    ['physio', 0x448, 'ptr', 'MATCH_PHYSIO', 'high'],
    ['squad', 0x44c, 'ptr[23]', 'MATCH_PLAYERs of the matchday squad', 'high'],
    ['source', 0x4a8, 'ptr', 'database team', 'medium'],
    ['goals', 0x4ac, 'i8', 'current goals', 'high'],
    ['goalsHalfTime', 0x4ad, 'i8', 'goals at half time (copied by 008d0820)', 'high'],
    ['goalsNormalTime', 0x4b0, 'i8', 'goals at the end of normal time (008d1510)', 'high'],
    ['shootoutGoals', 0x4b1, 'i8', 'penalty shoot-out goals, -1 until one starts', 'medium'],
    ['shootoutLeft', 0x4b2, 'i8', 'shoot-out kicks left, 5 at start', 'medium'],
    ['onPitch', 0x4cc, 'ptr[23]', 'players set up for the match (squad copied at kick-off)', 'high'],
    ['setUpCount', 0x528, 'u8', 'entries in onPitch', 'high'],
    ['squadSize', 0x564, 'i8', 'matchday squad size: 11 + substitutes', 'high'],
    ['match', 0x62c, 'ptr', 'owning MATCH', 'high'],
  ];

  const MANAGER = [
    ['flags878', 0x878, 'u32', 'bit 0: set-piece takers come from the tactic', 'medium'],
    ['captainIndex', 0x8e4, 'i8', 'squad index of the captain (-1 none); 4.1.0: +0x8e0', 'high'],
    ['tactics', 0x8f0, 'struct', 'TACTICS as read from a .tac file (008b6af0); 4.1.0: +0x8ec', 'high'],
    ['roles', 0x920, 'struct', '11 PLAYER_TACTICS of 0x52 bytes (tactics +0x30)', 'high'],
  ];

  // One PLAYER_TACTICS record (0x52 bytes); the .tac reader 008b2760 gives
  // the field order.
  const ROLE = [
    ['spots', 0x04, 'u8[48]', '24 (x, y) byte pairs: 2 phases x 3 x 4 ball zones', 'high'],
    ['position', 0x34, 'u16', 'main position word', 'high'],
    ['position2', 0x36, 'u16', 'second position word', 'high'],
    ['instructions', 0x3c, 'u32[2]', 'copied to MATCH_PLAYER +0xc68/+0xc6c', 'high'],
    ['flags', 0x44, 'u32', 'copied to +0xc70 (bit 0x10 by +0xafc)', 'high'],
    ['flags2', 0x48, 'u32', 'copied to +0xc74', 'high'],
    ['b4d', 0x4d, 'u8', 'copied to +0x8a0', 'high'],
  ];

  // MATCH_PERSON (players, officials, managers) and MATCH_PLAYER (0xcc0).
  const PLAYER = [
    ['vtable', 0x00, 'ptr', 'MATCH_PLAYER::vftable (or another person class)', 'high'],
    ['uid', 0x08, 'i32', 'random_below(100000) drawn when set up from the database', 'high'],
    ['id', 0x0c, 'i32', 'database person id, -1 for none', 'high'],
    ['history', 0x14, 'ptr', 'position-history buffer from the pool (00ed7834)', 'high'],
    ['busyUntil', 0x34, 'i32', 'tick until which the person is committed to an action', 'medium'],
    ['x', 0x38, 'i32', 'x, 0.1 yd across the pitch (0..width)', 'high'],
    ['y', 0x3c, 'i32', 'y, 0.1 yd along the pitch (0..length)', 'high'],
    ['heading', 0x42, 'u16', 'facing, degrees 0..359 (0xffff: keep)', 'high'],
    ['match', 0x68, 'ptr', 'MATCH', 'high'],
    ['team', 0x6c, 'ptr', 'own MATCH_TEAM', 'high'],
    ['opponents', 0x70, 'ptr', 'opposing MATCH_TEAM', 'high'],
    ['side', 0x74, 'i8', '0 home, 1 away', 'high'],
    ['mental', 0x354, 'i32[7]', 'person attributes copied from the database (+0x354..+0x36c)', 'high'],
    ['relationCount', 0x388, 'u8', 'relationship entries', 'high'],
    ['relations', 0x390, 'struct', 'entries of 0x14: type, value +2, id +4', 'high'],
    ['sharesName', 0x784, 'u8', 'another player shares the surname (4.1.0: +0x7a8)', 'high'],
    ['source', 0x788, 'ptr', 'database PERSON (vtable calls); +8 its id. A set-piece taker needs one', 'high'],
    ['name', 0x78c, 'struct', 'STRING full name (4.1.0: +0x784; wide in 4.1.5)', 'high'],
    ['surname', 0x798, 'struct', 'STRING surname, data pointer at +0x79c (4.1.0: +0x790)', 'high'],
    ['initial', 0x7a4, 'struct', 'STRING reversed initial (init_from_person 008c9f50)', 'medium'],
    ['attributes', 0x7bc, 'i8[65]', 'player attributes (attribute block, pack_attribute_block)', 'high'],
    ['shirt', 0x82c, 'i32', 'squad number', 'medium'],
    ['slot', 0x830, 'i8', 'squad slot; < 11 starts', 'high'],
    ['role', 0x831, 'i8', 'tactic role index (slot for starters, -1 otherwise)', 'high'],
    ['position', 0x882, 'u16', 'main position word (bit 1 goalkeeper)', 'high'],
    ['position2', 0x884, 'u16', 'second position word', 'high'],
    ['status', 0x8a6, 'u8', '1 when on the pitch and available', 'medium'],
    ['positionPenalty', 0xb5c, 'i32', 'out-of-position penalty', 'high'],
    ['statsLine', 0xc60, 'ptr', 'player line in MATCH_STATS (side*0x688 + slot*0x40 + 0x668)', 'high'],
    ['instructions', 0xc68, 'u32[4]', 'from the tactic role', 'high'],
  ];

  const BALL = [
    ['vtable', 0x00, 'ptr', 'MATCH_BALL::vftable', 'high'],
    ['times', 0x04, 'i32[4]', 'ticks of recent ball events, -1 when none', 'low'],
    ['x', 0x14, 'i32', 'x, 0.1 yd', 'high'],
    ['y', 0x18, 'i32', 'y, 0.1 yd', 'high'],
    ['z', 0x1c, 'i32', 'height, 0.1 yd', 'medium'],
    ['extent', 0x20, 'i32[4]', 'length-1, width-1, width/2, length/2', 'medium'],
    ['target', 0x30, 'i32[3]', 'x, y, z of where the ball is heading', 'low'],
  ];

  // MATCH_STATS: the result bytes per side (side * 6).
  const STATS = [
    ['goalsHome', 0x6c, 'i8', 'home goals', 'high'],
    ['goalsHomeHalfTime', 0x6d, 'i8', 'home goals at half time', 'high'],
    ['goalsAway', 0x72, 'i8', 'away goals', 'high'],
    ['goalsAwayHalfTime', 0x73, 'i8', 'away goals at half time', 'high'],
    ['possession', 0xb4, 'i32[3]', 'ticks booked: total, then per side', 'medium'],
  ];

  const TABLES = { MATCH, STADIUM, TEAM, MANAGER, ROLE, PLAYER, BALL, STATS };
  const INDEX = {};
  for (const [kind, rows] of Object.entries(TABLES)) {
    INDEX[kind] = new Map(rows.map(r => [r[0], { name: r[0], off: r[1], type: r[2], meaning: r[3], confidence: r[4] }]));
  }

  function def(kind, name) {
    const d = INDEX[kind] && INDEX[kind].get(name);
    if (!d) throw new Error(`state: no field ${kind}.${name}`);
    return d;
  }

  const READ = { i8: 'i8', u8: 'u8', i16: 'i16', u16: 'u16', i32: 'i32', u32: 'u32', ptr: 'u32' };
  const WRITE = { i8: 'w8', u8: 'w8', i16: 'w16', u16: 'w16', i32: 'w32', u32: 'w32', ptr: 'w32' };

  // Scalar fields only; arrays and structs are addressed with addr().
  function get(m, kind, base, name) {
    const d = def(kind, name);
    if (d.type === 'f64') {
      const a = (base + d.off) >>> 0, sg = m.seg(a, 8);
      return sg.view.getFloat64(a - sg.base, true);
    }
    const fn = READ[d.type];
    if (!fn) throw new Error(`state: ${kind}.${name} is ${d.type}; use addr()`);
    return m[fn](base + d.off);
  }

  function set(m, kind, base, name, v) {
    const d = def(kind, name);
    const fn = WRITE[d.type];
    if (!fn) throw new Error(`state: ${kind}.${name} is ${d.type}; not writable here`);
    m[fn](base + d.off, v);
  }

  function addr(kind, base, name) {
    return (base + def(kind, name).off) >>> 0;
  }

  // The 22 starters as [team][slot] pointers, from MATCH_TEAM.onPitch.
  function starters(m, match) {
    const out = [];
    for (const t of ['home', 'away']) {
      const team = get(m, 'MATCH', match, t);
      const row = [];
      for (let k = 0; k < 11; k++) row.push(m.u32(team + def('TEAM', 'onPitch').off + 4 * k));
      out.push(row);
    }
    return out;
  }

  // The frame proposal (FRAME below): one snapshot, integers only.
  function frame(m, match) {
    const ball = get(m, 'MATCH', match, 'ball');
    const stats = get(m, 'MATCH', match, 'stats');
    const players = [];
    for (const row of starters(m, match)) {
      for (const p of row) {
        players.push(p ? [get(m, 'PLAYER', p, 'x'), get(m, 'PLAYER', p, 'y'), get(m, 'PLAYER', p, 'heading')] : null);
      }
    }
    return {
      tick: get(m, 'MATCH', match, 'tick'),
      clock: get(m, 'MATCH', match, 'clock'),
      state: get(m, 'MATCH', match, 'state') >>> 0,
      score: [get(m, 'STATS', stats, 'goalsHome'), get(m, 'STATS', stats, 'goalsAway')],
      ball: [get(m, 'BALL', ball, 'x'), get(m, 'BALL', ball, 'y'), get(m, 'BALL', ball, 'z')],
      players,
    };
  }

  // Match minute shown to the user in normal time, as 008c96e0 computes it
  // when no stoppage cap applies: floor(clock * 1.5 / 480 + 1).
  const TICKS_PER_MINUTE = 320;
  function minute(clock) {
    return Math.floor(clock / TICKS_PER_MINUTE) + 1;
  }

  const FRAME = {
    version: 1,
    units: 'positions in tenths of a yard; time in ticks (320 clock ticks per match minute)',
    pitch: '[length, width] from MATCH_STADIUM +0x08/+0x0c; default [1100, 750]',
    axes: 'x across the pitch 0..width, y along it 0..length; side 0 defends y = 0 at kick-off',
    fields: {
      tick: 'MATCH+0xb0', clock: 'MATCH+0xac', state: 'MATCH+0x6c8 bits',
      score: '[stats+0x6c, stats+0x72]', ball: '[x, y, z] MATCH_BALL +0x14/+0x18/+0x1c',
      players: '22 entries, home slots 0..10 then away; [x, y, heading] or null',
    },
  };

  const api = { TABLES, FRAME, TICKS_PER_MINUTE, def, get, set, addr, starters, frame, minute };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMState = api;
})(this);
