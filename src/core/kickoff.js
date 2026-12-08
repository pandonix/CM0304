// MATCH_PLAYER::setup_for_kickoff, ported from cm0304.exe 4.1.5 (Chinese
// edition, 00907710; first ported from 4.1.0, 008fcd10). 4.1.5 changes the
// kick-off condition, the +0xb34 roll, +0xb38 and +0xbcc from engine
// versions 0xdb / 0xdd on (real 4.1.5 matches are 0xe0); see the comments.
//
// Runs once per player in the squad before the first step of a match:
// attaches the player to the MATCH, picks its team and side, sets the
// condition/sharpness figures for the match, the relationship bonuses, the
// stats slot, the "importance" value at +0xb38, rolls the per-match values
// and fills the cached attributes.
//
// Arguments: `slot` is the shirt slot (0..10 starting, 11+ substitutes),
// `home` is non-zero for the team at MATCH+0x88.
//
// The relation calls run on teams, not on the player: the opposing team
// for +0x77c, the player's own team for +0x780 and for the +0xbfc
// adjustment (the decompiled C shows no `this` for them).
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const A = node ? require('./attributes.js') : root.CMAttributes;
  const P = node ? require('./person.js') : root.CMPerson;
  const Q = node ? require('./cached.js') : root.CMCached;
  const O = node ? require('./positions.js') : root.CMPositions;
  const { div, i16 } = C;

  const STATS_STRIDE = 0x688;
  const KEEPER_SLOT = 0x423e8;   // MATCH+0x423e8 + side*4: the side's goalkeeper

  function setupForKickoff(m, p, match, slot, home) {
    slot = C.i8(slot);
    home = C.u8(home) !== 0;
    P.initForMatch(m, p, match);
    let mt = m.u32(p + 0x68);
    m.w32(p + 0xbd8, 0);
    if (!home) {
      m.w32(p + 0x6c, m.u32(mt + 0x8c));
      m.w8(p + 0x74, 1);
      m.w32(p + 0x70, m.u32(mt + 0x88));
    } else {
      m.w32(p + 0x6c, m.u32(mt + 0x88));
      m.w8(p + 0x74, 0);
      m.w32(p + 0x70, m.u32(mt + 0x8c));
    }
    m.w8(p + 0x784, P.sharesName(m, p));   // 4.1.5 (4.1.0: +0x7a8)
    m.w8(p + 0x830, slot);
    m.w8(p + 0x831, slot < 11 ? slot : -1);
    const team = m.u32(p + 0x6c);
    const manager = m.u32(team + 0x444);
    m.w16(p + 0x898, m.u16(p + 0x882));
    m.w8(p + 0x819, m.u8(p + 0x818));
    for (const o of [0x894, 0x890, 0x89c]) m.w32(p + o, 0);
    m.w8(p + 0x8a0, 0xff);
    m.w16(p + 0x888, 0);
    m.w16(p + 0x886, 0);
    m.w32(p + 0x938, 0);
    m.w32(p + 0x93c, 0);
    m.w8(p + 0xb28, 0);
    m.w32(p + 0xb2c, 0);
    m.w32(p + 0xb30, 0);
    m.w8(p + 0xaa2, 0);
    m.w8(p + 0xaa3, 0);
    m.w32(p + 0xb1c, 0);
    m.w32(p + 0xb18, 0);
    m.w8(p + 0xaa4, 0);
    m.w8(p + 0xaa5, 0);
    m.w8(p + 0xaa6, 0);
    m.w32(p + 0x978, -1000);
    m.w32(p + 0x97c, -1000);
    m.w32(p + 0x980, 0);
    m.w32(p + 0x984, 0);
    // Which of the manager's three named people (+0x7ec) is this player.
    m.w8(p + 0xb29, 0xff);
    for (let i = 0; i < 3; i++) {
      if (m.i32(manager + 0x7ec + i * 4) === m.i32(p + 0xc)) { m.w8(p + 0xb29, i); break; }
    }
    if (m.i32(p + 0x82c) < -1) m.w32(p + 0x82c, -2 - m.i32(p + 0x82c));

    // Condition (+0x80c) and its derived figures.
    let s = m.i16(p + 0x80c);
    mt = m.u32(p + 0x68);
    m.w8(p + 0xb20, 0);
    m.w32(p + 0xb24, -1000);
    m.w16(p + 0x80e, s);
    m.w16(p + 0x812, m.u16(p + 0x810));
    const blend = () => {
      if ((m.u8(manager + 0x878) & 1) === 0) m.w16(p + 0x80c, div(m.i16(manager + 0x7de) + s * 4, 5));
    };
    const fitness = () => i16(div(10000 - m.i16(p + 0x802), 200));
    // The per-match roll at +0xb34: rand(c) < rand(27 - c) with c the
    // attribute at +0x7f5, then rand(80).
    const rollB34 = () => {
      const c = m.i8(p + 0x7f5);
      const ra = R.randLogged(m, p, c);
      return ra < R.randLogged(m, p, 27 - c) ? R.randLogged(m, p, 80) : null;
    };
    if (m.u8(mt + 8) === 0) {
      blend();
      if (m.u16(mt + 6) < 0xdb) {
        const k = m.i16(mt + 0xa0da4);
        m.w16(p + 0x80c, m.i16(p + 0x80c) + k);
        m.w16(p + 0x810, k + m.i16(p + 0x810));
        s = m.i16(p + 0x80c);
        m.w16(p + 0x8a4, i16(div(s, 4)) - fitness() + 150);
      } else {
        // 4.1.5, version >= 0xdb: the roll comes first (no cap) and is taken
        // off the condition with a fitness term over 150 instead of 200;
        // the rating at +0x8a4 then has no separate fitness term.
        const v = rollB34();
        m.w32(p + 0xb34, v === null ? 0 : v);
        m.w16(p + 0x80c, m.i16(p + 0x80c) - i16(div(10000 - m.i16(p + 0x802), 150)) - m.u16(p + 0xb34));
        const k = m.i16(m.u32(p + 0x68) + 0xa0da4);
        m.w16(p + 0x80c, k + m.i16(p + 0x80c));
        m.w16(p + 0x810, m.i16(p + 0x810) + k);
        s = m.i16(p + 0x80c);
        m.w16(p + 0x8a4, i16(div(s, 4)) + 150);
      }
      m.w16(p + 0x80c, div(s, 2) + 100);
    } else {
      blend();
      s = i16(div(m.i16(p + 0x80c) * 3, 4) + 25);
      m.w16(p + 0x80c, s);
      m.w16(p + 0x8a4, i16(div(s * 40, 100)) - fitness() + 120);
    }

    // Under the old rules (4.1.5: version < 0xdb or MATCH+8 set) the roll
    // comes here, capped by the condition.
    if (!A.newRules(m, p)) {
      const v = rollB34();
      if (v !== null) {
        const cond = m.i16(p + 0x80c);
        m.w32(p + 0xb34, v);
        if (div(cond, 2) < v) m.w32(p + 0xb34, div(cond, 2));
        else if (v * 10 < cond) m.w32(p + 0xb34, div(cond, 10));
      } else {
        m.w32(p + 0xb34, 0);
      }
    }

    // Relationship entries (+0x390, stride 0x14) towards the two teams and
    // their managers: types 3/4 name a team (+0x440), 1/2 the team's
    // MATCH_MANAGER (team+0x444), by its person id at +0xc.
    const opp = m.u32(p + 0x70);
    const n = m.i8(p + 0x388);
    for (let i = 0; i < n; i++) {
      const e = p + 0x390 + i * 0x14;
      // the type first; the id (+4) only for types 1..4, the value (+2) only on a match
      const t = m.i8(e);
      if (t < 1 || t > 4) continue;
      const id = m.i32(e + 4), v = () => m.u8(e + 2);
      if (t === 3 || t === 4) {
        if (m.i32(m.u32(p + 0x6c) + 0x440) === id) m.w8(p + (t === 3 ? 0x774 : 0x775), v());
        else if (m.i32(m.u32(p + 0x70) + 0x440) === id) m.w8(p + (t === 3 ? 0x776 : 0x777), v());
      } else if (t === 1 || t === 2) {
        if (m.i32(m.u32(m.u32(p + 0x6c) + 0x444) + 0xc) === id) m.w8(p + (t === 1 ? 0x778 : 0x779), v());
        else if (m.i32(m.u32(m.u32(p + 0x70) + 0x444) + 0xc) === id) m.w8(p + (t === 1 ? 0x77a : 0x77b), v());
      }
    }
    const big = m.u8(m.u32(p + 0x68) + 0x94) !== 0;
    m.w32(p + 0x77c, (big ? -50 : 0) - m.i8(opp + 0x2c));
    m.w32(p + 0x77c, m.i32(p + 0x77c) + P.teamRelation(m, opp, p, 1) + P.teamRelation(m, opp, p, 2));
    m.w32(p + 0x780, m.i8(team + 0x2c) + (big ? 50 : 0));
    m.w32(p + 0x780, m.i32(p + 0x780) + P.teamRelation(m, team, p, 1) + P.teamRelation(m, team, p, 2));

    P.setBytes8(m, p + 0x9a0, [-1, -1, -1, 0, 0xff, 0xff, 0xff, 0xff]);
    m.w32(p + 0xc5c, -1);
    m.w32(p + 0xc58, -1);
    m.w32(p + 0x8bc, -1);
    m.w32(p + 0x8c0, -1);
    m.w32(p + 0x8cc, 0);
    m.w16(p + 0x8dc, 0);
    m.w8(p + 0x8de, 0xff);
    m.w8(p + 0x8df, 0xff);
    m.w8(p + 0x8e0, 0xff);
    for (const o of [0x8d8, 0x8c4, 0x8d4, 0x8d0, 0x8c8]) m.w32(p + o, 0);
    // Three copies of the ten-word block at +0x8bc.
    for (const dst of [0x90c, 0x8e4]) for (let i = 0; i < 40; i += 4) m.w32(p + dst + i, m.u32(p + 0x8bc + i));
    for (const o of [0x944, 0x948, 0x94c, 0xabc]) m.w32(p + o, -1000);
    const s800 = m.i16(p + 0x800);
    for (let i = 0; i < 40; i += 4) m.w32(p + 0x950 + i, m.u32(p + 0x8bc + i));
    m.w32(p + 0xb4, s800 * 100);
    m.w32(p + 0x940, -1);
    m.w32(p + 0xa9c, -1);
    m.w32(p + 0xa98, -1);
    m.w8(p + 0x934, 0);
    m.w8(p + 0xa95, 0);
    m.w8(p + 0xaa0, 0);
    m.w8(p + 0xaa1, 0);
    m.w8(p + 0x8a6, slot > 10 ? 8 : 1);
    m.w8(p + 0x8a7, 0);
    m.w8(p + 0x8a9, 0);
    m.w8(p + 0x8a8, 0);
    m.w32(p + 0xa8c, m.u32(m.u32(p + 0x68) + (slot < 11 ? 0xa0dac : 0xa0db0)));
    m.w32(p + 0x9c8, 0);
    m.w8(p + 0x9cc, 1);
    m.w32(p + 0x9c4, 1);
    m.w8(p + 0x9cd, 0);
    m.w8(p + 0x8aa, 0xff);
    m.w8(p + 0x8ab, 0xff);
    m.w8(p + 0x8ac, 0xff);
    m.w32(p + 0x988, -1);
    for (const o of [0x994, 0x990, 0x98c]) m.w32(p + o, 0);
    m.w8(p + 0x8ae, 0);
    m.w8(p + 0x8af, 0);
    m.w8(p + 0x8ad, 0);
    m.w8(p + 0x10, 4);
    m.w32(p + 0x8b0, 0);
    m.w8(p + 0x8ba, 0);
    m.w8(p + 0x8b9, 0);
    m.w8(p + 0x8b8, 0);
    for (let i = 0; i < 11 * 4; i += 4) m.w32(p + 0xac8 + i, 0);
    for (const o of [0x30, 0x8b4, 0x998, 0xac4, 0x99c, 0x91c, 0x8f4, 0x8cc]) m.w32(p + o, 0);
    m.w8(p + 0x9b9, 0xff);
    m.w8(p + 0x9b8, 0xff);
    m.w8(p + 0x9ba, 0);
    m.w8(p + 0x9bb, 0);
    m.w32(p + 0x9bc, 0);
    m.w8(p + 0x9c1, 0);
    m.w8(p + 0x9c0, 0);
    for (const o of [0xac0, 0xab4, 0xaf4, 0xaf8, 0xab0, 0xaac, 0xaa8]) m.w32(p + o, 0);
    m.w32(p + 0xab8, -1000);
    m.w8(p + 0xa94, 0);
    for (const o of [0xb14, 0xb10, 0xb0c, 0xb08, 0xb00, 0xb04, 0xafc, 0x88c]) m.w32(p + o, -1);
    m.w32(p + 0xa90, 0);
    m.w8(p + 0xaa7, 0);
    m.w8(p + 0x8a1, 0);
    m.w8(p + 0x8a2, 0);
    m.w32(p + 0x9d0, 0);
    for (let i = 0; i < 0x17 * 4; i += 4) m.w32(p + 0x9d4 + i, 0);
    m.w32(p + 0xa30, 0);

    // The player's line in the match stats (per side 0x688 bytes).
    const stats = m.u32(m.u32(p + 0x68) + 0x90);
    const side = m.i8(p + 0x74);
    m.w32(p + 0xc60, (side * STATS_STRIDE + m.i8(p + 0x830) * 0x40 + 0x668 + stats) | 0);
    m.w32(p + 0xc64, (side * STATS_STRIDE + 0x5a0 + stats) | 0);
    const line = m.u32(p + 0xc60);
    const a7ac = m.u32(p + 0x788);   // the database person: +0x788 in 4.1.5 (4.1.0 +0x7ac)
    m.w32(line + 4, a7ac === 0 ? -1 : m.u32(a7ac + 8));
    m.w8(line + 8, m.u8(p + 0x82c));
    m.w8(line + 0x22, div(m.i32(p + 0xa8c) + 500, 1000));
    m.w8(line + 0xd, div(m.i16(p + 0x800), 100));

    // +0xbfc, 1..30.
    const addBfc = d => m.w32(p + 0xbfc, (m.i32(p + 0xbfc) + d) | 0);
    addBfc(div(m.i16(p + 0x860), 25));
    if (m.i8(p + 0x779) !== 0) addBfc(-div(m.i8(p + 0x779), m.i32(p + 0x354)));
    else if (m.i8(p + 0x778) !== 0) addBfc(div(m.i8(p + 0x778), 25) + 1);
    if (m.i8(p + 0x775) !== 0) addBfc(-div(m.i8(p + 0x775), m.i32(p + 0x354)));
    else if (m.i8(p + 0x774) !== 0) addBfc(div(m.i8(p + 0x774), 25) + 1);
    let rel = P.teamRelation(m, m.u32(p + 0x6c), p, 2);
    if (rel !== 0) addBfc(-div(div(rel, m.i32(p + 0x354)), 2));
    else if ((rel = P.teamRelation(m, m.u32(p + 0x6c), p, 1)) !== 0) addBfc(div(rel, 15) + 2);
    const bfc = m.i32(p + 0xbfc);
    m.w32(p + 0xbfc, bfc < 1 ? 1 : (bfc > 30 ? 30 : bfc));

    // +0xb38.
    setB38(m, p);

    for (const o of [0xb70, 0xb6c, 0xb68, 0xb80, 0xb7c, 0xb78, 0xb74]) m.w32(p + o, 0);
    m.w16(p + 0xb84, 0);
    for (const o of [0xb5c, 0xb60, 0xb64]) m.w32(p + o, 0);
    const b3c = (10 - m.i8(p + 0x818)) * 5;
    m.w32(p + 0xb3c, b3c);
    m.w32(p + 0xb3c, P.spreadByExperience(m, p, b3c));
    m.w32(p + 0xb58, 0);
    m.w32(p + 0xb88, 0);
    m.w32(p + 0xbac, A.attributeWithModifiers(m, p, 0x2a, 0));
    for (const o of [0xb54, 0xb50, 0xb4c, 0xb48]) m.w32(p + o, 0);
    if (slot < 11) O.applyTacticRole(m, p);
    Q.refreshCachedAttributes(m, p, 0);
    // 4.1.5: from version 0xdd on +0xbcc follows another scale.
    const c48 = m.i32(p + 0xc48);
    if (m.u16(m.u32(p + 0x68) + 6) < 0xdd) m.w32(p + 0xbcc, (25 - c48) * 2);
    else m.w32(p + 0xbcc, c48 > 4 ? 65 - c48 * 3 : (10 - c48) * 5 * 2);
    m.w8(p + 0x5b, m.u32(m.u32(p + 0x68) + 0x5ebc) === m.u32(p + 0x6c) ? 1 : 0);
    for (let o = 0xc88; o <= 0xcbc; o += 4) m.w32(p + o, 0);
    mt = m.u32(p + 0x68);
    if (m.u8(mt + 8) !== 0 && (m.u8(p + 0x882) & 1) && m.i8(p + 0x830) < 11) {
      m.w32(mt + KEEPER_SLOT + m.i8(p + 0x74) * 4, p);
    }
  }

  // +0xb38 from the match info block (MATCH+0x7c) in a full match, or from
  // the two teams' +0x24 when only incidents are simulated (MATCH+8 set).
  function setB38(m, p) {
    const mt = m.u32(p + 0x68), team = m.u32(p + 0x6c), opp = m.u32(p + 0x70);
    if (m.u8(mt + 8) === 0) {
      const info = m.u32(mt + 0x7c);
      const mine = m.i32(info + (m.u8(p + 0x74) === 0 ? 0x28 : 0x2c));
      const i24 = m.i32(info + 0x24);
      const pos24 = i24 > 0 ? i24 : 1;
      if (m.u8(team + 0x26) === 0) {
        if (m.u8(opp + 0x26) !== 0) {
          const c818 = m.i8(p + 0x818);
          const v = (40 - m.i32(p + 0x364)) * 3 - div(Math.imul(mine, 100), pos24) - div(c818 * c818, 10);
          m.w32(p + 0xb38, v < 0 ? 0 : v);
        } else {
          m.w32(p + 0xb38, 100 - div(Math.imul(mine, 200), i24 < 1 ? 1 : i24));
        }
      } else {
        const i30 = m.i32(info + 0x30);
        const v = div(Math.imul(div(Math.imul(div(mine, 1000) + 50, mine), pos24), m.i32(info + 0x28)),
          i30 < 1 ? 1 : i30);
        m.w32(p + 0xb38, -40 - v);
      }
      // 4.1.5: one and a half times as much from version 0xdb on.
      if (m.u16(mt + 6) > 0xda) m.w32(p + 0xb38, div(Math.imul(m.i32(p + 0xb38), 3), 2));
      return;
    }
    const a = m.i16(team + 0x24), b = m.i16(opp + 0x24);
    let v;
    if (m.u8(team + 0x26) === 0) {
      if (b + 1250 < a) v = 0;
      else if (b + 750 < a) v = 5;
      else v = a + 1500 <= b ? 20 : 10;
    } else if (b + 2750 < a) v = -30;
    else if (b - 750 < a) v = -20;
    else if (b - 1250 < a) v = -15;
    else if (b - 1750 < a) v = -10;
    else v = a <= b - 2750 ? -3 : -5;
    m.w32(p + 0xb38, v);
  }

  const api = { setupForKickoff, setB38, KEEPER_SLOT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMKickoff = api;
})(this);
