// Phase P3, stream M4: more of the match's outer layer (batch M5), ported
// from cm0304.exe 4.1.5 and compared with it function by function
// (tools/match-oracle/groups_p3m4.py). Addresses are 4.1.5 entry points;
// the 4.1.0 partner follows in brackets.
//
// The touchline changes: MATCH::unpack (unpack.js changeLogRead) puts the
// archived changes on the MATCH's change list (+0x4276c: vtable, storage +4,
// i16 count +8). Each step 008e2840 plays the ones stamped with the
// current tick through MATCH::process_tactical_change (008df600).
//
// Fields used here:
//   change record: u8 kind +4, i32 tick +8, i8 side +0xc, payload from +0x10
//     (2 player tactics: u8 slot +0x10, PLAYER_TACTICS +0x12; 3 team
//     tactics: TEAM_TACTICS +0x10; 4 substitution: i8 out +0x10, i8 in
//     +0x11 (squad indexes); 5 roles: TACTIC_ROLES +0x10, captain id +0x74;
//     6 injured: i8 +0x10).
//   MATCH +0x5ee4 the latest last-history tick of the players brought on;
//     +0x423e8 per side the substitute who took over a set-piece duty.
//   MATCH_MANAGER +0x878 bit 0: its changes are played; +0x8ec the clock of
//     the last change; +0xd48 substitutions left; +0xd1c the captain id;
//     +0x8e4 the captain's squad index; +0xcb8 its TACTIC_ROLES.
//   MATCH_PLAYER +0xc58 / +0xc5c the squad index of the player he replaced /
//     was replaced by.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const SH = node ? require('./squad-helpers.js') : root.CMSquadHelpers;
  const TS = node ? require('./tactic-slots.js') : root.CMTacticSlots;
  const ST = node ? require('./start.js') : root.CMStart;
  const O = node ? require('./positions.js') : root.CMPositions;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const DM = node ? require('./dismiss.js') : root.CMDismiss;
  const EV = node ? require('./events.js') : root.CMEvents;
  const RK = node ? require('./restart-kickoff.js') : root.CMRestartKickoff;
  const MN = node ? require('./mentality.js') : root.CMMentality;
  const TI = node ? require('./team-instructions.js') : root.CMTeamInstructions;
  const R = node ? require('./random.js') : root.CMRandom;
  const GT = node ? require('./fourc-gates.js') : root.CMFourCGates;
  const PA = node ? require('./pathing.js') : root.CMPathing;
  const Q = node ? require('./cached.js') : root.CMCached;
  const B = node ? require('./ball.js') : root.CMBall;

  class Unported extends Error {}

  const i8 = v => (v << 24) >> 24;
  const i16 = v => (v << 16) >> 16;

  // vtables of the 4.1.5 image the code below dispatches through
  const VT_LIST = 0x00acee28;            // pointer list: +4 add 005ea270, +0x10 remove 0052dd20,
  //                                        +0x18 clear 006dcc10, +0x24 get 004a30b0
  const VT_CHANGE_ARRAY = 0x00c42fcc;    // MATCH +0x4276c: +0x24 get 004a30b0
  const VT_PERSON = 0x00c1e984;          // +8 is 00401230 (the id at +4)
  const PEOPLE = 0x00d54ec8;             // the database's people table holder

  function list(m, l) {
    if (m.u32(l) !== VT_LIST) throw new Unported(`list ${(l >>> 0).toString(16)}: vtable ${m.u32(l).toString(16)}`);
    return l;
  }

  // 004a30b0 on a list whose vtable is known: entry i (i16), or the error
  // log (00981500, not ported) when out of range.
  function listGet(m, l, i) {
    i = i16(i);
    if (i < 0 || i >= m.i16(l + 8)) throw new Unported('004a30b0: index out of range (error log 00981500)');
    return m.u32((m.u32(l + 4) + 4 * i) >>> 0);
  }

  // 005ea270: append v (storage grown by 005d2e40), the new index
  function listAdd(m, l, v) {
    const n = m.i16(l + 8);
    m.w32(l + 4, m.realloc(m.u32(l + 4), i16(n + 1) * 4));
    m.w32((m.u32(l + 4) + 4 * n) >>> 0, v);
    m.w16(l + 8, n + 1);
    return i16(m.i16(l + 8) - 1);
  }

  // 0052dd20 (i, 1, 1): remove entry i keeping the order
  function listRemove(m, l, i) {
    const st = m.u32(l + 4);
    for (let k = i; k < m.i16(l + 8) - 1; k++) m.w32((st + 4 * k) >>> 0, m.u32((st + 4 * k + 4) >>> 0));
    m.w16(l + 8, m.i16(l + 8) - 1);
  }

  // 006dcc10 (1, 1): free the storage, count 0
  function listClear(m, l) {
    if (m.u32(l + 4) !== 0) m.w32(l + 4, 0);
    m.w16(l + 8, 0);
  }

  // 008bc7e0 (008b2c70): empty the eight role lists of a TACTIC_ROLES
  function rolesClear(m, r) {
    for (let i = 0; i < 8; i++) listClear(m, list(m, r + 4 + 0xc * i));
    m.w32(r + 0x64, -1); m.w32(r + 0x68, -1); m.w32(r + 0x6c, -1);
    m.w16(r + 0x70, 0xffff); m.w8(r + 0x72, 0xff);
  }

  // 008bc960 (008b2df0) TEAM_TACTICS-part copy: TACTICS +0x3ba.. from the
  // three dwords at src +4.
  function teamTacticsCopy(m, t, src) {
    m.w32(t + 0x3ba, m.u32(src + 4));
    m.w32(t + 0x3be, m.u32(src + 8));
    m.w32(t + 0x3c2, m.u32(src + 0xc));
  }

  // 008c1350 (008b7650) TACTICS: role slot `slot` (0 when past 10) from
  // src, then the formation grid again.
  function setSlot(m, t, slot, src) {
    const k = (slot & 0xff) < 0xb ? slot & 0xff : 0;
    TS.assignRole(m, (t + 0x30 + 0x52 * k) >>> 0, src);
    ST.formationGrid(m, t);
  }

  // 0095e4f0 (009521c0) MATCH_TEAM: the squad member whose slot byte
  // +0x831 is `slot`, or 0.
  function bySlot(m, team, slot) {
    const n = m.u8(team + 0x528);
    for (let k = 0; k < n; k++) {
      const p = m.u32(team + 0x4cc + 4 * k);
      if (m.u8(p + 0x831) === (slot & 0xff)) return p;
    }
    return 0;
  }

  // 008bfe80 (008b6230) TACTIC_ROLES copy: emptied, the +0x64 dword and
  // the eleven bytes from +0x68 taken over, then every value of each of
  // src's lists appended; a value the list already holds at another index
  // is removed there (the first such one).
  function rolesCopy(m, r, src) {
    rolesClear(m, r);
    m.w32(r + 0x64, m.u32(src + 0x64));
    for (let k = 0; k < 0xb; k++) m.w8(r + 0x68 + k, m.u8(src + 0x68 + k));
    for (let i = 0; i < 8; i++) {
      const l = list(m, r + 4 + 0xc * i);
      listClear(m, l);
      // the source list is only reached through its vtable (get) when it
      // holds something
      const s = (src + 4 + 0xc * i) >>> 0;
      for (let j = 0; i16(j) < m.i16(s + 8); j++) {
        const v = listGet(m, list(m, s), j);
        const at = listAdd(m, l, v);
        if (at === -1) continue;
        for (let k = 0; i16(k) < m.i16(l + 8); k++) {
          if (m.u32((m.u32(l + 4) + 4 * k) >>> 0) === v && i16(k) !== at) { listRemove(m, l, k); break; }
        }
      }
    }
    return r;
  }

  // 004047b0 on the people table: the record with id `id`, or 0. Ids below
  // the added count (+0x14) are in the added list (+0xc), the rest in the
  // main list (*+0).
  function personById(m, id) {
    const t = m.u32(PEOPLE + 0x34);
    if ((id | 0) === -1) return 0;
    if ((id | 0) < m.i32(t + 0x14)) return vget(m, t + 0xc, id);
    const l = m.u32(t);
    if ((id | 0) >= m.i32(l + 8)) return 0;
    return vget(m, l, id);
  }

  // 004047b0 calls the list's get through its vtable (+0x24). The game's
  // lists are pointer lists (VT_LIST, read here directly); any other list
  // is answered by m.databaseLists when the world provides one (the archive
  // replays stand in for the people table, src/io/match-world.js).
  function vget(m, l, i) {
    if (m.u32(l) === VT_LIST || !m.databaseLists) return listGet(m, list(m, l), i);
    return m.databaseLists.get(m, l >>> 0, i) >>> 0;
  }

  // vf2 (+8) of a person record: its id
  function personId(m, o) {
    if (m.u32(o) !== VT_PERSON) throw new Unported(`person vtable ${m.u32(o).toString(16)}`);
    return m.i32(o + 4);
  }

  // 008df600 (008d4df0) MATCH::process_tactical_change. A substitution
  // reports the two slot bytes through put(in, out) (the caller's arrays)
  // and counts itself through count() (the caller's i16).
  function processChange(m, mt, c, put, count) {
    const side = m.i8(c + 0xc);
    const team = () => m.u32((mt + 0x88 + 4 * side) >>> 0);
    const mgr = () => m.u32(team() + 0x444);
    const stamp = () => m.w32(mgr() + 0x8ec, m.u32(mt + 0xac));
    const kind = i8(m.u8(c + 4));
    switch (kind) {
      case 2: {
        setSlot(m, (mgr() + 0x8f0) >>> 0, m.u8(c + 0x10), c + 0x12);
        const p = bySlot(m, team(), m.u8(c + 0x10));
        if (p !== 0) O.applyTacticRole(m, p);
        stamp();
        return;
      }
      case 3:
        teamTacticsCopy(m, (mgr() + 0x8f0) >>> 0, c + 0x10);
        stamp();
        return;
      case 4: {
        const t = team();
        const out = m.u32((t + 0x4cc + 4 * m.i8(c + 0x10)) >>> 0);
        const was = m.u8(out + 0x8a6);
        if (was !== 1 && was !== 4 && was !== 7) throw new Unported('008df600: sub of a player already off (error log 00981500)');
        const p = m.u32((t + 0x4cc + 4 * m.i8(c + 0x11)) >>> 0);
        SH.listAdd(m, p);
        m.w8(m.u32(p + 0xc60) + 0x1f, P.periodMinute(m, mt, m.i32(mt + 0xac)));
        m.w8(p + 0x8a6, 1);
        m.w8(p + 0x831, m.u8(out + 0x831));
        O.applyTacticRole(m, p);
        m.w8(p + 0x5b, m.u8(out + 0x5b));
        m.w32(p + 0xc70, m.u32(out + 0xc70));
        m.w32(p + 0xc74, m.u32(out + 0xc74));
        m.w32(p + 0xafc, m.u32(out + 0xafc));
        m.w32(p + 0xaf8, m.u32(out + 0xaf8));
        m.w32(p + 0x8cc, 0x192);
        m.w32(p + 0x8bc, m.u32(out + 0x48));
        m.w32(p + 0x8c0, m.u32(out + 0x4c));
        const g = m.u32(team() + 0x444);
        m.w8(g + 0xd48, m.u8(g + 0xd48) - 1);
        if (m.u8(p + 0x882) & 1) m.w32((mt + 0x423e8 + 4 * side) >>> 0, p);
        DM.leavePitch(m, out, m.u8(out + 0x8a6) === 4 ? 6 : 3, -1, 0);
        P.placeRunner(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), -1);
        const at = Mv.positionValues(m, out, (m.i32(out + 0x34) - 0x18) | 0);
        SH.planPathAt(m, p, at.x, at.y, 0x32, 0x10, 0);
        let n = (m.i32(out + 0x34) - m.i32(mt + 0xb0) - 0x18) | 0;
        if (n <= 1) n = 1;
        Mv.extendHistory(m, p, n, 0);
        SH.planPathAt(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), m.i32(p + 0x8c4), m.i32(p + 0x8d8), 0);
        m.w32(p + 0x9c8, m.u32(p + 0x34));
        m.w8(p + 0x9cc, 0);
        put(m.u8(p + 0x830), m.u8(out + 0x830));
        count();
        const last = m.i32(mt + 0x5ee4);
        m.w32(mt + 0x5ee4, last > m.i32(p + 0x34) ? last : m.i32(p + 0x34));
        const mb = A.minuteByte(m, mt) & 0xff;
        let cond;
        if (mb < 0x5a) {
          const sum = (Math.imul(0x5a - mb, m.i32(mt + 0xa0dac)) + 2 * Math.imul(Math.imul(m.i32(mt + 0x40), mb), 5)) | 0;
          cond = C.div(sum, 0x5a);
        } else {
          cond = 2 * Math.imul(m.i32(mt + 0x40), 5) | 0;
        }
        m.w32(p + 0xa8c, cond >= 0x1770 ? 0x1770 : cond);
        const q = m.u32(mt + 0x423f8);
        if (q !== 0) {
          m.w32(q + 0x9c8, m.u32(mt + 0x5ee4));
          m.w8(q + 0x9cc, 0);
        }
        stamp();
        return;
      }
      case 5: {
        const g = mgr();
        let found = 0;
        if (g !== 0 && m.i32(g + 0xd1c) !== m.i32(c + 0x74)) found = personById(m, m.i32(c + 0x74));
        if (found !== 0) {
          m.w8(mgr() + 0x8e4, 0xff);
          for (let k = 0; i8(k) < m.i8(team() + 0x564); k++) {
            const p = m.u32((team() + 0x4cc + 4 * i8(k)) >>> 0);
            if (p === 0 || m.u32(p + 0x788) === 0) continue;
            const a = personId(m, m.u32(m.u32((team() + 0x4cc + 4 * i8(k)) >>> 0) + 0x788));
            if (a === personId(m, found)) { m.w8(mgr() + 0x8e4, k); break; }
          }
          const t = team();
          m.w8(m.u32(t + 0x628) + 0x88, m.u8(m.u32(t + 0x444) + 0x8e4));
        }
        rolesCopy(m, (mgr() + 0xcb8) >>> 0, c + 0x10);
        stamp();
        return;
      }
      case 6:
        DM.leavePitch(m, m.u32((team() + 0x4cc + 4 * m.i8(c + 0x10)) >>> 0), 5, -1, 0);
        stamp();
        return;
      default:
        throw new Unported(`008df600: change kind ${kind} (error log 00981500)`);
    }
  }

  // The four event codes 008e2840 raises for a player brought on: sent-off
  // replacement 0x20d7, tired 0x2208, fresh 0x1f5b or 0x2207, and 0x21f5
  // for a replaced player whose record has bit 8 at +0x2c.
  // `sentOff`: the replaced player's +0x8a6 was 5 (read before 008fd920).
  function subEvents(m, mt, out, p, multi, sentOff) {
    const ev = (mt + 0x5eec) >>> 0;
    const add = code => {
      if (m.u8(mt + 0x41da8) !== 0) EV.addEvent(m, ev, code, m.u8(p + 0x830), m.u8(p + 0x74), m.u8(out + 0x830), m.u8(out + 0x74), 0, 0, 0, -1, -1);
    };
    if (sentOff) {
      add(0x20d7);
      return;
    }
    const a8c = m.i32(out + 0xa8c);
    let tired = false;
    if (a8c >= 0x2328 && m.u8(mt + 0x3d) === 0) {
      const t = m.u32(out + 0x6c);
      if (m.u8(t + 0x26) !== 0) tired = true;
      else {
        const b = m.u8(t + 0x27);
        if (b === 0 && m.i32(m.u32(mt + 0x7c) + 0x28) > 0x2710) tired = true;
        else if (b === 1 && m.i32(m.u32(mt + 0x7c) + 0x2c) > 0x2710) tired = true;
      }
    }
    if (tired) {
      add(0x2208);
    } else {
      const fl = multi && a8c < 0x1194 ? m.u32(mt + 0x6c8) : 0;
      add(a8c < 0x1194 && (!multi || (fl & 0x20) !== 0 || (fl & 0x40) === 0) ? 0x2207 : 0x1f5b);
    }
    if ((m.u8(m.u32(out + 0xc60) + 0x2c) & 8) && m.u8(mt + 0x41da8) !== 0) {
      const side = m.u8(out + 0x74);
      EV.addEvent(m, ev, 0x21f5, m.u8(out + 0x830), side, -1, (1 - side) & 0xff, 0, 0, 0, -1, -1);
    }
  }

  // 008e2840 (008d7280): play this tick's touchline changes. Changes of a
  // side whose manager has +0x878 bit 0 go through 008df600; after any,
  // both managers' mentality (0096af40), formation grids (008c0990) and
  // instructions (0096cb00) are redone. Then per side the substitutions
  // made: the slot links +0xc58 / +0xc5c, a team event (0x1f5a for one,
  // 0x1f5c for two, 0x1f59 for more), the player events, the replaced
  // player told (008fd920; with several, each replaced player of the side
  // about every one brought on), MATCH +0x5ee4 raised to the newcomer's
  // last history tick, and the restart positions redone (00961ea0) when
  // MATCH +0x6c8 has bit 0x400 or 1.
  function playChanges(m, mt) {
    // the two signed-byte arrays of slots (brought on, replaced), 11 per
    // side, next to each other in the original's frame
    const inA = new Int8Array(24), outB = new Int8Array(24);
    const cnt = [0, 0];
    let played = 0;
    const lst = (mt + 0x4276c) >>> 0;
    for (let i = 0; i16(i) < m.i16(mt + 0x42774); i++) {
      if (m.u32(lst) !== VT_CHANGE_ARRAY) throw new Unported('change list vtable');
      const c = listGet(m, lst, i);
      if (c === 0 || m.i32(c + 8) !== m.i32(mt + 0xb0)) continue;
      const side = m.i8(c + 0xc);
      if (side < 0 || side > 1) continue;
      if ((m.u8(m.u32(m.u32((mt + 0x88 + 4 * side) >>> 0) + 0x444) + 0x878) & 1) === 0) continue;
      const k = (side * 11 + cnt[side]) | 0;
      played++;
      processChange(m, mt, c, (a, b) => {
        if (k < 0 || k >= 24) throw new Unported('008e2840: more than the frame holds');
        inA[k] = a; outB[k] = b;
      }, () => { cnt[side] = i16(cnt[side] + 1); });
    }
    if (i16(played) !== 0) {
      const g0 = m.u32(m.u32(mt + 0x88) + 0x444), g1 = () => m.u32(m.u32(mt + 0x8c) + 0x444);
      MN.update(m, g0);
      MN.update(m, g1());
      ST.formationGrid(m, (m.u32(m.u32(mt + 0x88) + 0x444) + 0x8f0) >>> 0);
      ST.formationGrid(m, (g1() + 0x8f0) >>> 0);
      TI.instruct(m, m.u32(m.u32(mt + 0x88) + 0x444));
      TI.instruct(m, g1());
    }
    for (let side = 0; side < 2; side++) {
      const t = m.u32(mt + 0x88 + 4 * side);
      const n = cnt[side];
      const base = side * 11;
      const sq = k => m.u32((t + 0x4cc + 4 * k) >>> 0);
      for (let j = 0; j < n; j++) {
        const a = inA[base + j], b = outB[base + j];
        m.w32(sq(a) + 0xc58, b);
        m.w32(sq(b) + 0xc5c, a);
      }
      if (n <= 1) {
        if (n === 0) continue;
        EV.teamEvent(m, t, 0x1f5a, 0, 0);
        const p = sq(inA[base]), out = sq(outB[base]);
        const off = m.u8(out + 0x8a6) === 5;
        if (!off) SH.playOnHurt(m, out, p);
        subEvents(m, mt, out, p, false, off);
        const last = m.i32(mt + 0x5ee4), h = m.i32(p + 0x34);
        m.w32(mt + 0x5ee4, h > last ? h : last);
      } else {
        EV.teamEvent(m, t, n === 2 ? 0x1f5c : 0x1f59, 0, 0);
        for (let j = 0; j < n; j++) {
          const out = sq(outB[base + j]), p = sq(inA[base + j]);
          const off = m.u8(out + 0x8a6) === 5;
          if (!off) {
            for (let k = 0; k < n; k++) SH.playOnHurt(m, out, sq(inA[base + k]));
          }
          subEvents(m, mt, out, p, true, off);
          const last = m.i32(mt + 0x5ee4), h = m.i32(p + 0x34);
          m.w32(mt + 0x5ee4, h > last ? h : last);
        }
      }
      const fl = m.u32(mt + 0x6c8);
      if ((fl & 0x400) || (fl & 1)) RK.restartPositions(m, t);
    }
  }

  // 0095e630 (00952300) MATCH_TEAM: a 12-byte note (byte: the period
  // minute of tick t (008d3da0), dword v at +4, byte b at +8) appended to
  // the team's list +0x61c (vtable 00c450ac, add 0099bee0: storage grown
  // to count+1). operator new (009740c0) returning 0 would append 0; the
  // port's allocator does not fail.
  const VT_TEAM_TAIL = 0x00c450ac;
  function teamNote(m, team, t, v, b) {
    const n = m.malloc(0xc);
    m.w8(n, P.periodMinute(m, m.u32(team + 0x62c), t | 0));
    m.w32(n + 4, v);
    m.w8(n + 8, b);
    const l = (team + 0x61c) >>> 0;
    if (m.u32(l) !== VT_TEAM_TAIL) throw new Unported(`team +0x61c vtable ${m.u32(l).toString(16)}`);
    listAdd(m, l, n);
  }

  // A run to (+0x8bc, +0x8c0) at a speed drawn between half pace and pace
  // (008c6280, 008c9990, 008c69b0), path flags 0x10 (008f5b80).
  function runToMark(m, p) {
    m.w32(p + 0x8cc, 0x1db);
    m.w32(p + 0x8d8, 0x10);
    const pace = Mv.paceA(m, p);
    const sp = Mv.randRangeHundredths(m, p, GT.halfPaces(m, p), pace);
    m.w32(p + 0x8c4, sp);
    PA.runTo(m, p, m.i32(p + 0x8bc), m.i32(p + 0x8c0), sp, 0x10);
  }

  // q's mark near one of four corner-ish spots (a draw below 5: 0, 1, 2,
  // other), 50 in from the lines (+0x7c, +0x78 the far lines, +0x80 the
  // halfway x), the y side by +0x5b. Shared by 0095d900 and 00962920.
  function cornerMark(m, q) {
    const k = R.randLogged(m, q, 5);
    const r200 = () => R.randLogged(m, q, 200);
    if (k === 0) {
      m.w32(q + 0x8bc, (r200() - 0x32) | 0);
      m.w32(q + 0x8c0, m.u8(q + 0x5b) !== 0 ? (m.i32(q + 0x78) - r200() + 0x32) | 0 : (r200() - 0x32) | 0);
    } else if (k === 1) {
      m.w32(q + 0x8bc, (m.i32(q + 0x7c) - r200() + 0x32) | 0);
      m.w32(q + 0x8c0, m.u8(q + 0x5b) !== 0 ? (m.i32(q + 0x78) - r200() + 0x32) | 0 : (r200() - 0x32) | 0);
    } else if (k === 2) {
      m.w32(q + 0x8bc, (m.i32(q + 0x80) - r200() - 0x32) | 0);
      m.w32(q + 0x8c0, m.u8(q + 0x5b) !== 0 ? (m.i32(q + 0x78) + 0x14) | 0 : -0x14);
    } else {
      m.w32(q + 0x8bc, (r200() + m.i32(q + 0x80) + 0x32) | 0);
      m.w32(q + 0x8c0, m.u8(q + 0x5b) !== 0 ? (m.i32(q + 0x78) + 0x14) | 0 : -0x14);
    }
  }

  // 0095d900 (009515d0) MATCH_TEAM: the squad gathers. With player q, q
  // runs to one of four corner-ish marks (a draw below 5: 0, 1, 2, other)
  // and the others to random points within 200 of his target (+0x38/+0x3c);
  // without one the others go near the MATCH point (+0x6d0, +0x6d4) when
  // MATCH +0x6cd is set, and otherwise MATCH +0x5edc is just the next
  // tick. Members off the pitch (+0x8a6 not 1) whose history has ended
  // are first put on their target. Targets are clamped to the pitch less
  // 20 (+0x7c, +0x78). MATCH +0x5edc ends as the latest history end plus 8
  // times a draw below 5. Nothing during a replay (MATCH +8).
  function gather(m, team, q) {
    const mt0 = m.u32(team + 0x62c);
    if (m.u8(mt0 + 8) !== 0) return;
    let last;
    if (q === 0) {
      if (m.u8(mt0 + 0x6cd) === 0) {
        const mt = m.u32(team + 0x62c);
        m.w32(mt + 0x5edc, (m.i32(mt + 0xb0) + 1) | 0);
        return;
      }
      last = m.i32(mt0 + 0xb0);
    } else {
      cornerMark(m, q);
      runToMark(m, q);
      last = m.i32(q + 0x34);
    }
    const n = m.u8(team + 0x528);
    const end = (team + 0x4cc + 4 * n) >>> 0;
    for (let a = (team + 0x4cc) >>> 0; a < end; a += 4) {
      const p = m.u32(a);
      if (p === q) continue;
      if (m.u8(p + 0x8a6) !== 1 && m.i32(p + 0x34) < m.i32(m.u32(team + 0x62c) + 0xb0)) {
        m.w32(p + 0x48, m.u32(p + 0x38));
        m.w32(p + 0x4c, m.u32(p + 0x3c));
      }
      const dx = R.randRangeLogged(m, p, -200, 200);
      if (q !== 0) {
        m.w32(p + 0x8bc, (dx + m.i32(q + 0x38)) | 0);
        m.w32(p + 0x8c0, (R.randRangeLogged(m, p, -200, 200) + m.i32(q + 0x3c)) | 0);
      } else {
        m.w32(p + 0x8bc, (dx + m.i32(m.u32(team + 0x62c) + 0x6d0)) | 0);
        const dy = R.randRangeLogged(m, p, -200, 200);
        const half = v => C.div(v, 2);
        m.w32(p + 0x8c0, (dy + half(m.i32(m.u32(team + 0x62c) + 0x6d4)) + half(m.i32(p + 0x84))) | 0);
      }
      const x = m.i32(p + 0x8bc);
      m.w32(p + 0x8bc, x < -0x14 ? -0x14 : Math.min(x, (m.i32(p + 0x7c) + 0x14) | 0));
      const y = m.i32(p + 0x8c0);
      m.w32(p + 0x8c0, y < -0x14 ? -0x14 : Math.min(y, (m.i32(p + 0x78) + 0x14) | 0));
      runToMark(m, p);
      if (m.i32(p + 0x34) > last) last = m.i32(p + 0x34);
    }
    const mt = m.u32(team + 0x62c);
    const d = R.randomBelow(m, mt + R.MATCH_RANDOM, 5);
    if (m.u32(mt + R.MATCH_RANDOM_LOG) !== 0) {
      if (!m.hooks.randLog) throw new Error('random logger set but no hook installed');
      m.hooks.randLog(d);
    }
    m.w32(m.u32(team + 0x62c) + 0x5edc, (last + 8 * d) | 0);
  }

  // 00962920 (009565c0) MATCH_TEAM: the scorers' celebration after a goal.
  // Nothing during a replay (MATCH +8); with MATCH +0x6cd set the squad
  // gathers round the scorer (+0x4241c, 0095d900). Otherwise the
  // celebrating player q is the scorer, else MATCH +0x42674, +0x42414 or
  // the team's +0x534; with none MATCH +0x5edc is just the next tick.
  // q's run: a team not behind (and ahead, or its manager's +0x8cc at most
  // 2) cheers near the centre spot (pitch +0x10/+0x14) when a final
  // (+0x44 3, team +0x630 and MATCH +0x94 clear), ahead by 2, or ahead by
  // 4 unless q's record +0xe is 3; else it runs to a corner mark (as
  // 0095d900). A team behind, or level-ish with the manager's +0x8cc above
  // 2: with under 20 minutes left (008d0420), +0x8cc not negative, not
  // more than one goal down and not a final without +0x94, q fetches the
  // ball: runs to it, kicks it to the centre spot (0095ac70), MATCH +0xbc
  // set to the ball's end plus 16 (not below +0xbc, at most 8 ticks ahead),
  // +0x6ce 1, +0x4269c q, q's +0x8f4 0x1de, restart positions (00961ea0),
  // MATCH +0x5edc q's last history tick. Else q runs near the centre spot.
  // Then each other member on the pitch whose +0x64 is below a reach
  // (2 +0xb40 + 500; 1000 for a relation of type 1 with q, 50 of type 2;
  // a third in a final without +0x630, plus 500 with +0x94, plus ten per
  // minute under 40 left when not behind but less than two goals up, at
  // most 750; the value kept in the global at 00dbf11c) joins q: random
  // points within +0x64 + 30 of q's target until one is 20 to 100 from it
  // and inside the pitch plus 50; from version 0xcc not a member whose
  // +0x8f4 is 0x1df. MATCH +0x5edc ends as the latest history end plus 8
  // times a draw below 5.
  const REACH = 0x00dbf11c;
  function celebrate(m, team) {
    const mt0 = m.u32(team + 0x62c);
    if (m.u8(mt0 + 8) !== 0) return;
    if (m.u8(mt0 + 0x6cd) !== 0) {
      gather(m, team, m.u32(mt0 + 0x4241c));
      return;
    }
    const mtA = m.u32(team + 0x62c);
    const pitch = m.u32(mtA + 0x7c);
    const cx = m.i32(pitch + 0x10), cy = m.i32(pitch + 0x14);
    let q = m.u32(mtA + 0x4241c);
    if (q === 0) q = m.u32(mt0 + 0x42674);
    if (q === 0) q = m.u32(mt0 + 0x42414);
    if (q === 0) q = m.u32(team + 0x534);
    if (q === 0) {
      const mt = m.u32(team + 0x62c);
      m.w32(mt + 0x5edc, (m.i32(mt + 0xb0) + 1) | 0);
      return;
    }
    const mgr8cc = () => m.i32(m.u32(team + 0x444) + 0x8cc);
    const total = t => (m.i8(t + 0x4ac) + m.i8(t + 4)) | 0;
    let way;      // 'cheer', 'corner' or 'kick'
    if (Q.teamCompare(m, team, 0, false) || (!Q.teamCompare(m, team, 0, true) && mgr8cc() > 2)) {
      way = 'kick';
    } else if ((m.i32(mt0 + 0x44) === 3 && m.u8(team + 0x630) === 0 && m.u8(mt0 + 0x94) === 0) ||
        (mgr8cc() > 2 && Q.teamCompare(m, team, -1, true)) ||
        (Q.teamCompare(m, team, -3, true) && m.u8(m.u32(q + 0xc60) + 0xe) !== 3)) {
      way = 'cheer';
    } else {
      way = 'corner';
    }
    if (way === 'cheer') {
      m.w32(q + 0x8bc, (R.randRangeLogged(m, q, -200, 200) + cx) | 0);
      const w = m.u8(q + 0x5b) !== 0 ? m.i32(q + 0x78) : 0;
      m.w32(q + 0x8c0, (R.randRangeLogged(m, q, -200, 200) + C.div(w, 2) + C.div(cy, 2)) | 0);
    } else if (way === 'corner') {
      cornerMark(m, q);
    } else {
      const left = A.minutesLeft(m, mt0, 0) & 0xff;
      let fetch = false;
      if (left < 0x14 && mgr8cc() > -1) {
        const opp = m.u32(team + 0x28);
        const theirs = (total(opp) - 2) | 0;
        if (total(team) > theirs) {
          const mt = m.u32(team + 0x62c);
          fetch = m.i32(mt + 0x44) !== 3 || m.u8(mt + 0x94) !== 0;
        }
      }
      if (fetch) {
        const sp = GT.halfPaces(m, q);
        const ball = m.u32(m.u32(team + 0x62c) + 0x68);
        PA.runTo(m, q, m.i32(ball + 0x3c), m.i32(ball + 0x40), sp, 0x10);
        const keep = m.i32(q + 0x34);
        B.plotPath(m, m.u32(m.u32(team + 0x62c) + 0x68), cx, cy, 0, sp, 2, 0, 0x97, 1, keep, 1, 0);
        SH.planPathAt(m, q, cx, cy, sp, 0x10, 0);
        const mt = m.u32(team + 0x62c);
        const end = (m.i32(m.u32(mt + 0x68) + 8) + 0x10) | 0;
        const atLeast = end > m.i32(mt + 0xbc) ? end : m.i32(mt + 0xbc);
        const soon = (m.i32(mt + 0xb0) + 8) | 0;
        m.w32(m.u32(team + 0x62c) + 0xbc, atLeast < soon ? atLeast : soon);
        m.w8(m.u32(team + 0x62c) + 0x6ce, 1);
        m.w32(m.u32(team + 0x62c) + 0x4269c, q);
        m.w32(q + 0x8f4, 0x1de);
        RK.restartPositions(m, team);
        m.w32(m.u32(team + 0x62c) + 0x5edc, m.u32(q + 0x34));
        return;
      }
      m.w32(q + 0x8bc, (R.randRangeLogged(m, q, -200, 200) + cx) | 0);
      m.w32(q + 0x8c0, (R.randRangeLogged(m, q, -100, 100) + cy) | 0);
    }
    runToMark(m, q);
    let last = m.i32(q + 0x34);
    const n = m.u8(team + 0x528);
    const stop = (team + 0x4cc + 4 * n) >>> 0;
    for (let a = (team + 0x4cc) >>> 0; a < stop; a += 4) {
      const p = m.u32(a);
      let v = (2 * m.i32(p + 0xb40) + 500) | 0;
      m.w32(REACH, v);
      if (Q.personRelation(m, p, q, 1) & 0xff) { v = 1000; m.w32(REACH, v); }
      else if (Q.personRelation(m, p, q, 2) & 0xff) { v = 0x32; m.w32(REACH, v); }
      if (m.i32(m.u32(team + 0x62c) + 0x44) === 3 && m.u8(team + 0x630) === 0) { v = C.div(v, 3); m.w32(REACH, v); }
      if (m.u8(m.u32(team + 0x62c) + 0x94) !== 0) { v = (v + 500) | 0; m.w32(REACH, v); }
      if (!Q.teamCompare(m, team, 0, false)) {
        const opp = m.u32(team + 0x28);
        const theirs = (total(opp) + 2) | 0;
        if (total(team) < theirs) {
          const mt = m.u32(team + 0x62c);
          let add = 0;
          if (Math.imul(0x28 - (A.minutesLeft(m, mt, 0) & 0xff), 10) > 0) add = Math.imul(0x28 - (A.minutesLeft(m, mt, 0) & 0xff), 10);
          v = (v + add) | 0;
          m.w32(REACH, v);
        }
      }
      if (v >= 0x2ee) { v = 0x2ee; m.w32(REACH, v); }
      if (m.u8(p + 0x8a6) !== 1 || p === q || m.i32(p + 0x64) >= v) continue;
      if (m.u16(m.u32(team + 0x62c) + 6) >= 0xcc && m.i32(p + 0x8f4) === 0x1df) continue;
      let tries = 0;
      for (;;) {
        let x, y;
        do {
          if (++tries > 1000000) throw new Unported('00962920: no point found (the original loops)');
          const r1 = m.i32(p + 0x64);
          x = (R.randRangeLogged(m, p, (-0x1e - r1) | 0, (r1 + 0x1e) | 0) + m.i32(q + 0x38)) | 0;
          m.w32(p + 0x8bc, x);
          const r2 = m.i32(p + 0x64);
          y = (R.randRangeLogged(m, p, (-0x1e - r2) | 0, (r2 + 0x1e) | 0) + m.i32(q + 0x3c)) | 0;
          m.w32(p + 0x8c0, y);
        } while (B.distanceBetween(x, y, m.i32(q + 0x8bc), m.i32(q + 0x8c0)) < 0x14);
        if (B.distanceBetween(x, y, m.i32(q + 0x8bc), m.i32(q + 0x8c0)) > 100) continue;
        if (x < -0x32 || x > ((m.i32(p + 0x7c) + 0x32) | 0)) continue;
        if (y < -0x32 || y > ((m.i32(p + 0x78) + 0x32) | 0)) continue;
        break;
      }
      runToMark(m, p);
      if (m.i32(p + 0x34) > last) last = m.i32(p + 0x34);
    }
    const mt = m.u32(team + 0x62c);
    const d = R.randomBelow(m, mt + R.MATCH_RANDOM, 5);
    if (m.u32(mt + R.MATCH_RANDOM_LOG) !== 0) {
      if (!m.hooks.randLog) throw new Error('random logger set but no hook installed');
      m.hooks.randLog(d);
    }
    m.w32(m.u32(team + 0x62c) + 0x5edc, (last + 8 * d) | 0);
  }

  const api = { Unported, teamNote, gather, celebrate, rolesClear, teamTacticsCopy, setSlot, bySlot, rolesCopy, personById, processChange, playChanges };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMOuterLate = api;
})(this);
