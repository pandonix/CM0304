// The input boundary: how a player from the game database becomes a
// MATCH_PLAYER, and the record this app passes across that boundary.
//
// In the original, a team's lineup code (00962a10) calls
// MATCH_PLAYER::init_from_player (008fc810) once per squad member with
// (match, slot, database PLAYER or 0, main position, second position).
// It first calls MATCH_PERSON::init_from_person (008c0020). Both read the
// database only through virtual calls on PERSON/PLAYER objects (and the
// game singleton 00745c00), so they cannot be ported as they are: this app
// has no PERSON objects. Instead the app supplies a plain record (INPUT
// below), and `applyPlayer` writes the same MATCH_PLAYER fields the
// original writes. The column "from" names the virtual-call slot or source
// the original reads, so a future loader can fill the record faithfully.
//
// Not verified against the original (no oracle group): the writes depend
// on the database objects. What is certain is the set of fields and their
// order of writing; the meanings marked "low" are guesses.
//
// Random draws: init_from_person draws random_below(100000) from the MATCH
// RANDOM for MATCH_PERSON+8 (one draw per person, in lineup order: home
// squad, then away). A port of the setup must keep that order, so
// `applyPlayer` takes the drawn value instead of drawing.
(function (root) {
  'use strict';

  // [record key, offset, type, from, meaning, confidence]
  const INPUT = [
    // MATCH_PERSON::init_from_person (008c0020)
    ['source', 0x788, 'ptr', 'the PERSON itself (4.1.5; 4.1.0 +0x7ac)', 'database person; 0 means none (defaults apply)', 'high'],
    ['id', 0x0c, 'i32', 'PERSON vf+0x08', 'person id', 'high'],
    ['mental0', 0x354, 'i32', 'PERSON vf+0x174', 'person attribute', 'medium'],
    ['mental1', 0x358, 'i32', 'PERSON vf+0x16c', 'person attribute', 'medium'],
    ['mental2', 0x35c, 'i32', 'PERSON vf+0x178', 'person attribute (the referee one is read here)', 'medium'],
    ['mental3', 0x360, 'i32', 'PERSON vf+0x17c', 'person attribute', 'medium'],
    ['mental4', 0x364, 'i32', 'PERSON vf+0x170', 'person attribute', 'medium'],
    ['mental5', 0x368, 'i32', 'PERSON vf+0x164', 'person attribute', 'medium'],
    ['mental6', 0x36c, 'i32', 'PERSON vf+0x1c(date, 1)', 'person value at the game date (10 when no team)', 'medium'],
    ['b370', 0x370, 'u32', 'PERSON vf+0x68 & 0xff', 'person byte', 'low'],
    ['nation', 0x37c, 'i32', 'PERSON vf+0x60 -> vf+0x08', 'id of the first nation (vf+0x60)', 'medium'],
    ['nation2', 0x380, 'i32', 'PERSON vf+0x64 -> vf+0x08', 'id of the second nation, -1 none', 'medium'],
    ['nationRank', 0x374, 'i32', 'nation +0xbc (short)', 'value of the nation record', 'low'],
    ['nationRegion', 0x378, 'i32', 'nation +0x8c -> vf+0x08', 'id of the nation\'s parent, -1 none', 'low'],
    ['age', 0x384, 'i32', 'PERSON vf+0x28(0)', 'age (16 when no person)', 'medium'],
    ['uid', 0x08, 'i32', 'random_below(100000)', 'drawn from the MATCH RANDOM, see above', 'high'],
    // relationships: up to 50 entries of 0x14 from PERSON vf+0xa4(i), count vf+0xa8
    ['relations', 0x390, 'list', 'PERSON vf+0xa4/vf+0xa8', '[type, b1, b2, b3, targetId]; kept when b1 and target are set', 'high'],
    // MATCH_PLAYER::init_from_player (008fc810)
    ['match', 0x68, 'ptr', 'argument', 'MATCH', 'high'],
    ['b860', 0x860, 'i16', 'contract +0x30 (signed byte)', 'player value from the contract with this team', 'low'],
    ['w868', 0x868, 'u32', 'contract +0x28', 'contract word (bits read by setup)', 'low'],
    ['w86c', 0x86c, 'u32', 'contract +0x2c', 'contract word', 'low'],
    ['h872', 0x872, 'i16', '0075be20(match date)', 'contract value at the match date, -1 none', 'low'],
    ['h870', 0x870, 'i16', 'contract vf+0x1c8(1)', '-1 none', 'low'],
    ['b874', 0x874, 'u8', 'contract +0x24, else 0xce or PLAYER vf+0x1a0', 'player byte', 'low'],
    ['b833', 0x833, 'i8', '00428810(PLAYER)', '-1 none', 'low'],
    ['h834', 0x834, 'i16', '006a2e10 when manager +0x808 bit 0x400000', '0 otherwise', 'low'],
    ['b881', 0x881, 'u8', 'PERSON vf+0x20', 'person byte', 'low'],
    ['shirt', 0x82c, 'i32', 'PLAYER vf+0x78(team, 0), else slot+1 (slot+2 past 12)', 'squad number', 'medium'],
    ['attributes', 0x7b0, 'block', 'PLAYER vf+0x80 -> 008f73d0', 'attribute block: +0x7b4, +0x7b8, 65 bytes at +0x7bc, +0x7fd, +0x7fe', 'high'],
    ['condition', 0x800, 'i16', 'PLAYER vf+0x160(0), 10000 without fitness data', 'condition', 'medium'],
    ['fitness', 0x802, 'i16', 'PLAYER vf+0x164(0), 10000 without fitness data', 'match fitness', 'medium'],
    ['h804', 0x804, 'i16', 'PLAYER vf+0x16c, 0 without fitness data', 'player value', 'low'],
    ['h806', 0x806, 'i16', 'PLAYER vf+0x14', 'player value', 'low'],
    ['ability', 0x808, 'i16', 'PLAYER vf+0x10', 'current ability (CA; /50 gives +0x824)', 'medium'],
    ['h80a', 0x80a, 'i16', 'PLAYER vf+0x0c', 'player value', 'low'],
    ['h80c', 0x80c, 'i16', 'PLAYER vf+0x04 (+ fitness data +0x85)', 'player value', 'low'],
    ['h810', 0x810, 'i16', 'PLAYER vf+0x08', 'player value', 'low'],
    ['w814', 0x814, 'u32', '008e9fc0(PLAYER, second position)', 'player value', 'low'],
    ['b818', 0x818, 'u8', 'PLAYER vf+0x174', 'player byte', 'low'],
    ['bfc', 0xbfc, 'i32', 'PERSON vf+0x108 (signed byte)', 'kept to 1..30 at kick-off', 'medium'],
    ['h824', 0x824, 'i32', 'CA/50, or 0071e240(PLAYER, 2, CA)', 'value from ability', 'low'],
    ['h828', 0x828, 'i32', 'CA/50, or 0071e240(PLAYER, 1, CA)', 'value from ability', 'low'],
    ['history', 0x838, 'i32[8]', '00428870(PLAYER)', 'recent ratings or form, -1000 none', 'low'],
    ['h858', 0x858, 'i32', '00428870(PLAYER)', '100 by default', 'low'],
    ['h85c', 0x85c, 'i32', '00428870(PLAYER)', '100 by default', 'low'],
    ['position', 0x882, 'u16', 'argument', 'main position word', 'high'],
    ['position2', 0x884, 'u16', 'argument', 'second position word', 'high'],
  ];

  // What init_from_player writes when it has no database player (008fc810,
  // param 4 == 0), after init_from_person's own defaults (mental values 10,
  // id -1, age 16). Read from the code, not yet run against it.
  function noSourceDefaults(m, p, match) {
    m.w32(p + 0x82c, -1);
    m.fill(p + 0x7bc, 0x41, 0);
    m.w16(p + 0x800, 10000);
    m.w16(p + 0x802, 10000);
    for (const o of [0x804, 0x806, 0x808, 0x80a, 0x80c, 0x810]) m.w16(p + o, 0);
    m.w8(p + 0x818, 0);
    m.w32(p + 0x814, 0);
    m.w32(p + 0xbfc, 0);
    m.w32(p + 0x824, 0);
    m.w32(p + 0x828, 0);
    const v = Math.trunc(m.i32(match + 0x40) / 10);
    m.w32(p + 0x81c, v);
    m.w32(p + 0x820, v);
    for (let o = 0x838; o <= 0x854; o += 4) m.w32(p + o, -1000);
    m.w8(p + 0x832, 0);
    m.w8(p + 0x833, 0xff);
    m.w32(p + 0x858, 100);
    m.w32(p + 0x85c, 100);
    m.w16(p + 0x860, 0);
    m.w16(p + 0x872, 0xffff);
    m.w16(p + 0x870, 0xffff);
    m.w8(p + 0x874, 0xce);
    m.w8(p + 0x875, 0);
    m.w8(p + 0x876, 0);
    m.w32(p + 0x878, -1);
    m.w32(p + 0x87c, -1);
    m.w8(p + 0x880, 0);
    m.w8(p + 0x881, 0);
  }

  const WRITE = { i8: 'w8', u8: 'w8', i16: 'w16', u16: 'w16', i32: 'w32', u32: 'w32', ptr: 'w32' };

  // Write a player record onto a constructed MATCH_PLAYER `p`. Keys missing
  // from `rec` are left as they are. `rec.attributes` is an array of 65
  // values; `rec.relations` a list of [type, b1, b2, b3, targetId];
  // `rec.history` 8 values.
  function applyPlayer(m, p, rec) {
    for (const [key, off, type] of INPUT) {
      if (!(key in rec)) continue;
      const v = rec[key];
      if (key === 'attributes') {
        if (v.length !== 65) throw new Error('input: 65 attribute values expected');
        v.forEach((a, i) => m.w8(p + 0x7bc + i, a));
      } else if (key === 'relations') {
        if (v.length > 50) throw new Error('input: at most 50 relations');
        m.w8(p + 0x388, v.length);
        v.forEach((r, i) => {
          const e = p + 0x390 + i * 0x14;
          for (let k = 0; k < 4; k++) m.w8(e + k, r[k]);
          m.w32(e + 4, r[4]);
        });
      } else if (key === 'history') {
        v.forEach((h, i) => m.w32(p + 0x838 + 4 * i, h));
      } else {
        m[WRITE[type]](p + off, v);
      }
    }
  }

  const api = { INPUT, applyPlayer, noSourceDefaults };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMInput = api;
})(this);
