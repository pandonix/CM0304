// Small helpers of the 4d subtrees on MATCH, MATCH_TEAM, the manager and
// MATCH_PLAYER (P3-E). Ported from cm0304.exe 4.1.5 (the target, plan D3)
// and compared with it function by function (tools/match-oracle/groups_p3e.py).
// Addresses are 4.1.5 entry points; the 4.1.0 partner follows in brackets.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const Q = node ? require('./cached.js') : root.CMCached;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const AT = node ? require('./attributes.js') : root.CMAttributes;
  const PA = node ? require('./pathing.js') : root.CMPathing;
  const EV = node ? require('./events.js') : root.CMEvents;
  const R = node ? require('./random.js') : root.CMRandom;
  const AP = node ? require('./act-player.js') : root.CMActPlayer;
  const B = node ? require('./ball.js') : root.CMBall;
  const Mv = node ? require('./movement.js') : root.CMMove;

  const LIST = 0x426a0, LIST_N = 0x42768;   // MATCH: people in the list (i8 count)

  // 008f7490 (008ecdd0): the person plays up the pitch (+0x5b) when his
  // team is the one at MATCH +0x5ebc.
  function setDirection(m, p) {
    const mt = m.u32(p + 0x68);
    m.w8(p + 0x5b, m.u32(mt + 0x5ebc) === m.u32(p + 0x6c) ? 1 : 0);
  }

  // 008d22c0 (008c7d70): a number by the MATCH flags +0x6c8: 5 without
  // 0x20000; else 1 or 2 with 0x10, 3 or 4 without (the smaller with 0x40).
  function flagStage(m, mt) {
    const f = m.u32(mt + 0x6c8);
    if (!(f & 0x20000)) return 5;
    const low = (f & 0x40) ? 1 : 2;
    return (f & 0x10) ? low : low + 2;
  }

  // 008f8530 (008edde0): take the person out of the MATCH list (the slot
  // is cleared, not closed up).
  function listRemove(m, p) {
    const mt = m.u32(p + 0x68);
    const n = m.i8(mt + LIST_N);
    for (let i = 0; i < n; i++) {
      const a = (mt + LIST + 4 * i) >>> 0;
      if (m.u32(a) === p) { m.w32(a, 0); return; }
    }
  }

  // 008f8570 (008ede20): outside a replay (MATCH +8 clear) the person goes
  // on the end of the list, with +0x934 cleared and the tick in +0x940.
  function listAdd(m, p) {
    const mt = m.u32(p + 0x68);
    if (m.u8(mt + 8) !== 0) return;
    m.w8(p + 0x934, 0);
    m.w32((mt + LIST + 4 * m.i8(mt + LIST_N)) >>> 0, p);
    m.w8(mt + LIST_N, m.u8(mt + LIST_N) + 1);
    m.w32(p + 0x940, m.i32(mt + 0xb0));
  }

  // 009682b0 (0095bde0): attribute i (+0x7bc); for 20..27 it is
  // (+0x7de + 2 * attribute) / 10.
  function attributeBlend(m, p, i) {
    i = C.i8(i);
    const v = m.i8((p + 0x7bc + i) >>> 0);
    if (i < 20 || i > 27) return v;
    return C.div((m.i16(p + 0x7de) + 2 * v) | 0, 10);
  }

  // 008f4360 (008e9ca0) MATCH_TEAM: with the team's match flag, level on
  // +4 + +0x4ac (`extra` added to this side) and behind on the tie score.
  function behindOnTie(m, t, extra) {
    if (!Q.teamMatchFlag(m, t)) return 0;
    const o = m.u32(t + 0x28);
    const mine = m.i8(t + 4) + m.i8(t + 0x4ac) + C.i8(extra);
    if (mine !== m.i8(o + 0x4ac) + m.i8(o + 4)) return 0;
    return Q.teamTieScore(m, t, extra) < Q.teamTieScore(m, o, 0) ? 1 : 0;
  }

  // 009674d0 (0095b090) MATCH_PLAYER: +0x8d8 from the goal difference d
  // (own +0x4ac less the opponent's) and +0x8cc: 0 when level before
  // minute 20; else (+0x8cc - d) * 1000, scaled by minute / 30 before
  // minute 30, then at most -1000 when ahead, at least 1000 when behind,
  // halved when level. (4.1.0 used +0x8d4 and +0x8c8.)
  function goalNeed(m, p) {
    const mt = m.u32(p + 0x68);
    const d = (m.i8(m.u32(p + 0x6c) + 0x4ac) - m.i8(m.u32(p + 0x70) + 0x4ac)) | 0;
    if (d === 0 && A.minuteByte(m, mt) < 20) { m.w32(p + 0x8d8, 0); return; }
    let v = Math.imul((m.i32(p + 0x8cc) - d) | 0, 1000);
    m.w32(p + 0x8d8, v);
    if (A.minuteByte(m, mt) < 30) {
      v = C.div(Math.imul(A.minuteByte(m, mt), v), 30);
      m.w32(p + 0x8d8, v);
    }
    if (d > 0) v = v < -1000 ? v : -1000;
    else if (d < 0) v = v > 1000 ? v : 1000;
    else v = C.div(v, 2);
    m.w32(p + 0x8d8, v);
  }

  // 00966a40 (0095a660) manager: counts of the team's players (+0x4cc,
  // +0x564 of them) above 17 in attribute 11 and 2 (+0x800), 4 (+0x7fc),
  // 6 (+0x804). Players with state 1 all count; with state 8 only while
  // +0xd48 is set, and at most +0xd48 of them for each count. (4.1.0 read
  // +0xd44.)
  function countStrong(m, mg) {
    m.w32(mg + 0x804, 0); m.w32(mg + 0x7fc, 0); m.w32(mg + 0x800, 0);
    const c = [0, 0, 0];
    const team = () => m.u32(mg + 0x6c);
    const good = (p, i) => AT.effectiveAttribute(m, p, i, 0) > 17;
    const inc = off => m.w32(mg + off, m.i32(mg + off) + 1);
    for (let i = 0; i < m.i8(team() + 0x564); i++) {
      const p = m.u32(team() + 0x4cc + 4 * i);
      const st = m.u8(p + 0x8a6);
      if (st === 1) {
        if (!good(p, 0xb)) continue;
        if (good(p, 2)) inc(0x800);
        if (good(p, 4)) inc(0x7fc);
        if (good(p, 6)) inc(0x804);
      } else if (st === 8 && m.u8(mg + 0xd48) !== 0) {
        if (!good(p, 0xb)) continue;
        const lim = m.i8(mg + 0xd48);
        if (good(p, 2) && c[0] < lim) { c[0]++; inc(0x800); }
        if (good(p, 4) && c[1] < lim) { c[1]++; inc(0x7fc); }
        if (good(p, 6) && c[2] < lim) { c[2]++; inc(0x804); }
      }
    }
  }

  // 008c8340 (008be410): plan a path (008c6ef0) with the tick +0x34 of `p`.
  const planPathAt = (m, p, x, y, sp, fl, b) => PA.planPath(m, p, x, y, sp, fl, m.u32(p + 0x34), b);

  // 008d2120 (008c7bd0) MATCH: with commentary on (+0x41da8),
  // an event `code` about players a (+0x830 slot, +0x74 side) and b, value
  // v and byte e. Returns the event code's result, 0 with commentary off.
  function pairEvent(m, mt, code, a, b, v, e) {
    if (m.u8(mt + 0x41da8) === 0) return 0;
    return EV.addEvent(m, mt + 0x5eec, code, m.i8(a + 0x830), m.u8(a + 0x74), m.i8(b + 0x830), m.u8(b + 0x74),
      v, e, 0, -1, -1);
  }
  // 008d20c0 (008c7b70) MATCH: the same about one player a; the side
  // byte after his is the other side (1 - side), the other slot -1.
  function playerSideEvent(m, mt, code, a, v, e) {
    if (m.u8(mt + 0x41da8) === 0) return 0;
    const side = m.u8(a + 0x74);
    return EV.addEvent(m, mt + 0x5eec, code, m.i8(a + 0x830), side, -1, (1 - side) & 0xff, v, e, 0, -1, -1);
  }

  // 00909040 (008fe4e0) MATCH_PLAYER: may the player go for the ball now?
  // Kept in +0xaa7 and returned. Yes at once for the side at MATCH +0x5ec0
  // while play may go on; no unless his team is the one at +0x5ed4. A
  // keeper (+0x882 bit 1) says no while an opponent holds one of the MATCH
  // ball slots (+0x42410, +0x42408, +0x423dc); yes when a team-mate in
  // +0x42408 is winning the ball. With no one at +0x423f8 and a restart
  // under way (+0x423e0 still ahead of the tick), the opponent at +0x423dc
  // having started it, the player draws lots on his +0xb8c (and a keeper on
  // +0xb90) to hold back. Otherwise a draw on +0xb8c decides whether he
  // holds back: when the opponent is far ahead on +0x64 of their lists
  // early on, or when the player at +0x423f8 closes down under pressure.
  const LAST_RAND = 0x00dbf118;   // the original keeps the draws here
  function mayChase(m, p) {
    const say = v => { m.w8(p + 0xaa7, v); return v; };
    let mt = m.u32(p + 0x68);
    if (m.u32(mt + 0x5ec0) === m.u32(p + 0x6c) && (A.restartPending(m, mt, 1) & 0xff)) return say(1);
    mt = m.u32(p + 0x68);
    const team = m.u32(p + 0x6c);
    if (m.u32(mt + 0x5ed4) !== team) return say(0);
    const theirs = a => a !== 0 && m.u32(a + 0x6c) === m.u32(p + 0x70);
    if (m.u8(p + 0x882) & 1) {
      if (theirs(m.u32(mt + 0x42410)) || theirs(m.u32(mt + 0x42408)) || theirs(m.u32(mt + 0x423dc))) return say(0);
    }
    const w = m.u32(mt + 0x42408);
    if (w !== 0 && m.u32(w + 0x6c) === team && (A.winningBall(m, w) & 0xff)) return say(1);
    const draw = n => R.randLogged(m, p, n | 0);
    const restart = () => {
      if (m.u32(mt + 0x423f8) !== 0) return false;
      const until = m.i32(mt + 0x423e0);
      if (until <= -1 || until <= m.i32(mt + 0xb0)) return false;
      const opp = m.u32(p + 0x70);
      const x = m.i32(m.u32(mt + 0x68) + 0x34), y = m.i32(opp + 0x578);
      if (m.u8(p + 0x5b) !== 0 ? x > y : x < y) return false;
      const from = m.i32(mt + 0x1ec);
      if (from !== -1 && until >= from && m.u32(mt + 0x42410) !== m.u32(mt + 0x423e8 + 4 * m.i8(p + 0x74))) return false;
      const q = m.u32(mt + 0x423dc);
      return q !== 0 && m.i32(q + 0x34) <= until && m.u32(q + 0x6c) === opp;
    };
    if (restart()) {
      m.w32(LAST_RAND, draw(5));
      const sum = (m.i32(LAST_RAND) + draw(m.i32(p + 0xb8c) + 2)) | 0;
      m.w32(LAST_RAND, sum);
      if (sum !== 0 && (A.nearOwnEnd(m, p, m.i32(mt + 0x6d4), 0x1c2) & 0xff)) return say(0);
      if (draw(m.i32(p + 0xb8c) + 2) !== 0) return say(0);
      if ((m.u8(p + 0x882) & 1) && draw(m.i32(p + 0xb90) + 5) !== 0) return say(0);
    }
    if (draw(m.i32(p + 0xb8c) + 2) === 0) return say(1);
    mt = m.u32(p + 0x68);
    if (m.i32(mt + 0x6dc) < 300 && m.i32(mt + 0x6d8) <= 10) {
      const opp = m.u32(p + 0x70);
      if (A.teamList(m, opp, 0) !== 0 && m.i32(A.teamList(m, opp, 0) + 0x64) < 30) {
        const lim = (m.i32(A.teamList(m, opp, 0) + 0x64) + 20) | 0;
        if (m.i32(A.teamList(m, team, 0) + 0x64) > lim) return say(0);
      }
    }
    const c = m.u32(m.u32(p + 0x68) + 0x423f8);
    if (c !== 0 && (AP.closesDown(m, c, 0) & 0xff) && A.pressureField(m, m.u32(m.u32(p + 0x68) + 0x423f8), 0x8b0, false) > 50) {
      return say(0);
    }
    return say(1);
  }

  // 008fd920 (008f3170) MATCH_PLAYER: after a knock (the injury record at
  // +0xc60: +0x1d how bad, +0x20 over, +0x2c flags), does the player play
  // on hurt? Not when the knock is over or already settled (flag 8), when
  // his +0xc40 / +0xc48 are above a limit by type (+0x833) and age (+0x384),
  // or a bad knock (over 75, or over 30 for a team in the `teamCompare`
  // case) with them above 5. Else a figure from the knock, his manner
  // (+0x868), the competition, his relations with his manager and with
  // `other`, +0x860, draws on +0xc48 / +0xc40, his fitness (+0xb4) and
  // +0xa8c; a draw under it against a draw of 1000 sets flag 8.
  function playOnHurt(m, p, other) {
    const k = m.u32(p + 0xc60);
    const bad = m.i8(k + 0x1d);
    if (bad === 0 || m.u8(k + 0x20) !== 0 || (m.u8(k + 0x2c) & 8)) return;
    const type = m.u8(p + 0x833);
    let al = 0;
    if (type === 1) {
      const age = m.i32(p + 0x384);
      al = age < 25 ? 5 : (age < 31 ? 3 : 1);
    } else if (type === 4) {
      al = m.i32(p + 0x384) >= 24 ? -1 : -3;
    } else if (type === 5 || type === 6) {
      al = -5;
    }
    const lim = al + 10;
    const c40 = () => m.i32(p + 0xc40), c48 = () => m.i32(p + 0xc48);
    if (c40() > lim || c48() > lim) return;
    if (bad > 75 && (c48() > 5 || c40() > 5)) return;
    if ((Q.teamCompare(m, m.u32(p + 0x6c), 0, true) & 0xff) && m.i8(m.u32(p + 0xc60) + 0x1d) > 30 &&
        c48() > 5 && c40() > 5) return;
    const LAST = 0x00dbf11c;
    let v = (90 - m.i8(m.u32(p + 0xc60) + 0x1d)) | 0;
    if (m.u32(p + 0x868) & 0x400000) v = (v + 100) | 0;
    const mt = m.u32(p + 0x68);
    if (m.i32(mt + 0x44) === 3) v = (v - (m.u8(m.u32(p + 0x6c) + 0x630) ? 100 : 200)) | 0;
    const mg = () => m.u32(m.u32(p + 0x6c) + 0x444);
    v = (v + C.div(C.i8(Q.personRelation(m, p, mg(), 2)), 2)) | 0;
    v = (v - C.div(C.i8(Q.personRelation(m, p, mg(), 1)), 2)) | 0;
    v = (v + C.div(C.i8(Q.personRelation(m, p, other, 2)), 2)) | 0;
    v = (v - C.div(m.i16(p + 0x860), 2)) | 0;
    const d48 = (c48() - 10) | 0;
    v = (v - R.randLogged(m, p, Math.imul(d48, d48))) | 0;
    const d40 = (c40() - 10) | 0;
    v = (v - R.randLogged(m, p, Math.imul(Math.imul(c40() >= 10 ? 1 : -1, d40), d40))) | 0;
    const fit = () => C.i16(C.div(m.i32(p + 0xb4), 10000));
    if (fit() < 75) {
      const g = 75 - fit();
      v = (v - g * g) | 0;
    } else {
      v = (v + C.div((m.i32(p + 0xa8c) - 6500) | 0, 50)) | 0;
      v = (v + 4 * fit() - 300) | 0;
    }
    m.w32(LAST, v);
    const a = R.randLogged(m, p, v);
    m.w32(LAST, a);
    if (a > R.randLogged(m, p, 1000)) m.w32(k + 0x2c, m.u32(k + 0x2c) | 8);
  }

  // 008f74d0 (008ece10) MATCH_PLAYER: the opponent this outfield player
  // should mark (0 for a keeper, who also skips the clearing of +0xaa8).
  // Two passes over the opponent's squad (+0x4cc, u8 +0x528) look for a
  // fit by position flags (+0x882; keepers left out, state +0x8a6 1, 4 or
  // 7): fixed pairs for some positions (wing backs, wide players,
  // full backs; the second pass allows more), else a line in front of his
  // own and a matching side. With `nearest` set and no fit, the opponent
  // on the pitch (+0x534, +0x568) with the smallest distance between two
  // made-up points: the player's own line and side, and the line and side
  // of the opponents seen so far (both kept from one opponent to the next,
  // as the original does). The own manager's +0x8c4 == 3 and +0x8c8 == 2
  // (4.1.0: +0x8c0, +0x8c4) turn some fits into "none".
  function pickMarker(m, p, nearest) {
    const team = m.u32(p + 0x6c);
    const mg = m.u32(team + 0x444);
    const flag = m.i32(mg + 0x8c4) === 3 && m.i32(mg + 0x8c8) === 2;
    const me = m.u16(p + 0x882);
    if (me & 1) return 0;
    m.w32(p + 0xaa8, 0);
    const opp = m.u32(p + 0x70);
    const NONE = -1;
    const has = (v, ...xs) => xs.includes(v);
    // the fixed pairs: q (a match), NONE (give up: no marker) or null (go on to the general rule)
    function fixed(c, pass) {
      const two = pass === 2;
      if (has(me, 0x84, 0x88)) {
        if (flag) return NONE;
        return has(c, 0x810, 0x820, 0x840) || (two && c === 0x808) ? true : null;
      }
      if (has(me, 0x804, 0x808)) {
        if (flag) return NONE;
        return has(c, 0x90, 0xa0, 0xc0) || (two && c === 0x88) ? true : null;
      }
      if (me === 0x204) return two && c === 0x220 ? true : null;
      if (flag && (me & 4)) return NONE;
      // +0x880 is read only for these four lines (0x8f7621 / 0x8f76bd)
      const plainOf = () => m.u8(m.u32(team + 0x444) + 0x880) === 0 && !flag;
      const tail = (first, second, last) => {
        if (has(c, ...first)) return true;
        if (!two) return null;
        if (has(c, ...second)) return true;
        return (me & 0x10) && c === last ? true : null;
      };
      if (has(me, 0x90, 0xa0)) return plainOf() ? tail([0x804, 0x808], [0x810, 0x410], 0x840) : tail([0x810, 0x820], [0x410], 0x840);
      if (has(me, 0x810, 0x820)) return plainOf() ? tail([0x84, 0x88], [0x90, 0x110], 0xc0) : tail([0x90, 0xa0], [0x110], 0xc0);
      return null;
    }
    // the general rule: his line in front of mine, then a side opposite mine
    function general(c) {
      if ((me & 6) && !(c & 0x40)) return false;
      if ((me & 8) && !(c & 0x20)) return false;
      if ((me & 0x10) && !(c & 0x10)) return false;
      if ((me & 0x20) && !(c & 8)) return false;
      if ((me & 0x40) && !(c & 6)) return false;
      return !!(((me & 0x80) && (c & 0x800)) || ((me & 0x100) && (c & 0x400)) || ((me & 0x200) && (c & 0x200)) ||
        ((me & 0x400) && (c & 0x100)) || ((me & 0x800) && (c & 0x80)));
    }
    const n = m.u8(opp + 0x528);
    for (let pass = 1; pass <= 2; pass++) {
      for (let i = 0; i < n; i++) {
        const q = m.u32(opp + 0x4cc + 4 * i);
        const c = m.u16(q + 0x882);
        if (c & 1) continue;
        const st = m.u8(q + 0x8a6);
        if (st !== 1 && st !== 4 && st !== 7) continue;
        const f = fixed(c, pass);
        if (f === NONE) return 0;
        if (f === true || (f === null && general(c))) return q;
      }
    }
    if ((nearest & 0xff) === 0) return 0;
    const lineOf = (v, vals) => { for (const [bit, x] of vals) if (v & bit) return x; return null; };
    const mine = [lineOf(me, [[2, 0], [4, 100], [8, 200], [0x10, 300], [0x20, 400], [0x40, 500], [0x1000, 300]]) ?? 0,
      lineOf(me, [[0x80, 100], [0x100, 300], [0x200, 400], [0x400, 500], [0x800, 700]]) ?? 0];
    let line = 0, side = 0, best = 0, bestD = 10000;
    const cnt = m.i32(opp + 0x568);
    for (let i = 0; i < cnt; i++) {
      const q = m.u32(opp + 0x534 + 4 * i);
      const c = m.u16(q + 0x882);
      if (c & 1) continue;
      line = lineOf(c, [[2, 500], [4, 400], [8, 300], [0x10, 200], [0x20, 100], [0x40, 0]]) ?? line;
      side = lineOf(c, [[0x80, 700], [0x100, 500], [0x200, 400], [0x400, 300], [0x800, 100]]) ?? side;
      const d = B.distanceBetween(mine[1], mine[0], side, line);
      if (best === 0 || d < bestD) { best = q; bestD = d; }
    }
    return best;
  }

  // 0095d880 (00951550) MATCH_TEAM: a fresh start for every squad player
  // (+0x4cc, u8 +0x528): may he chase (00909040), +0x894 / +0xac0 /
  // +0xaac cleared, and a pending switch (+0x890) undone: the position
  // flags back from +0x898 and the marker back from +0x89c. +0x59c cleared.
  function resetSquad(m, t) {
    const n = m.u8(t + 0x528);
    m.w32(t + 0x59c, 0);
    for (let i = 0; i < n; i++) {
      const q = m.u32(t + 0x4cc + 4 * i);
      mayChase(m, q);
      m.w32(q + 0x894, 0);
      m.w32(q + 0xac0, 0);
      if (m.i32(q + 0x890) !== 0) {
        m.w32(q + 0x890, 0);
        m.w16(q + 0x882, m.u16(q + 0x898));
        m.w32(q + 0xaa8, m.u32(q + 0x89c));
      }
      m.w32(q + 0xaac, 0);
    }
  }

  // 00903be0 (008f9350) MATCH_PLAYER: start a run (+0x8cc the run code)
  // on a draw that grows with +0xbcc and the MATCH's +0xa0d98. With a
  // team-mate at +0x998 more than 30 away: run (0x1e1) to where he will be
  // 8 ticks on, less the drift of heading 20, and take his slot number.
  // Else, within 30 of the player at +0x8b4 (his pressure target): one of
  // three runs off him (0x1fb .. 0x1fe), which also moves him to the end of
  // the MATCH list with +0x8cc 2000 and +0x934 set. Returns 1 for a run.
  function startRun(m, p) {
    const ensure = () => { if (m.u8(p + 0x9bb) === 0) Mv.pressure(m, p); };
    const P = () => A.pressureField(m, p, 0x8b4, false) >>> 0;
    const s = () => m.i32(p + 0xbcc);
    const draw = k => R.randLogged(m, p, C.div(Math.imul(m.i32(m.u32(p + 0x68) + 0xa0d98), k), Math.imul(s(), s())));
    const t = m.u32(p + 0x998);
    if (t !== 0) {
      if (Mv.distanceTo(m, p, m.i32(t + 0x48), m.i32(t + 0x4c), 1) < 30) return 0;
      if (s() <= 45) return 0;
      if (draw(2000000) >= 8) return 0;
      const v = Mv.positionValues(m, t, (m.i32(m.u32(p + 0x68) + 0xb0) + 8) | 0);
      const hdg = Mv.headingTo(m, p, v.x, v.y);
      const x = (v.x - B.spinDriftX(m, hdg, 20)) | 0;
      const y = (v.y - B.spinDriftY(m, hdg, 20)) | 0;
      m.w32(p + 0x8c0, y);
      m.w32(p + 0x8cc, 0x1e1);
      m.w32(p + 0x8bc, x);
      m.w32(p + 0x8c4, Mv.paceB(m, p));
      m.w8(p + 0x8de, m.u8(m.u32(p + 0x998) + 0x830));
      return 1;
    }
    const o0 = P();
    if (Mv.distanceTo(m, p, m.i32(o0 + 0x48), m.i32(o0 + 0x4c), 0) >= 30) return 0;
    const chance = () => { const o = P(); return o !== 0 && o === m.u32(p + 0x998) ? 8 : 1; };
    // the target's move to the end of the list
    const move = () => {
      listRemove(m, P());
      m.w32(P() + 0x8cc, 2000);
      listAdd(m, P());
      m.w8(P() + 0x934, 1);
      return 1;
    };
    let e = chance();
    if (s() > 75 && draw(20000000) < e) {
      if (R.randLogged(m, p, (110 - s()) | 0) < 1) {
        m.w32(p + 0x8cc, 0x1fc);
      } else if (R.randLogged(m, p, 2) !== 0) {
        m.w32(p + 0x8cc, 0x1fb);
      } else {
        m.w32(p + 0x8cc, 0x1fd);
      }
      m.w8(p + 0x8de, m.u8(P() + 0x830));
      m.w32(p + 0x8c8, 10000);
      ensure();
      return move();
    }
    e = chance();
    if (s() > 60 && draw(10000000) < e) {
      m.w32(p + 0x8cc, 0x1fd);
      m.w8(p + 0x8de, m.u8(P() + 0x830));
      m.w32(p + 0x8c8, 10000);
      ensure();
      return move();
    }
    e = chance();
    if (s() > 45 && draw(2000000) < e) {
      m.w32(p + 0x8cc, 0x1fe);
      m.w8(p + 0x8de, m.u8(P() + 0x830));
      m.w32(p + 0x8c8, 10000);
      return move();
    }
    return 0;
  }

  const api = {
    startRun,
    mayChase, playOnHurt, pickMarker, resetSquad,
    setDirection, flagStage, listRemove, listAdd, attributeBlend, behindOnTie, goalNeed, countStrong,
    planPathAt, pairEvent, playerSideEvent,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMSquadHelpers = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
