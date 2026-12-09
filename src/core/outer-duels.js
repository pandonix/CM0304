// Phase P3, stream M5: functions of the match's outer layer (batch M5),
// ported from cm0304.exe 4.1.5 and compared with it function by function
// (tools/match-oracle/groups_p3m3.py). Addresses are 4.1.5 entry points; the
// 4.1.0 partner follows in brackets.
//
// Fields used here:
//   MATCH +6 the engine version (u16); +0x42768 the count byte of the
//     contest list +0x426a0 (person pointers); +0x423e4 the latest winner.
//   PERSON +0x6c team; +0x8cc action state; +0x8c8 contest strength;
//     +0x8a1 a byte that turns a beaten player's state into 0x25d (when the
//     winner's state is 0x386) or picks 0x25a/0x25c; +0x830 his shirt
//     byte; +0x8df / +0x8e0 the shirt bytes of the first two opponents he
//     beat (0xff = none yet).
(function (root) {
  'use strict';

  // The action states that take part in a contest, by family.
  //   LOW   0x64..0xd6 minus the gaps of the original's case table, and
  //         0x12c..0x13c;
  //   P5    0x1f4..0x1ff; P7 0x2bc..0x2c4; Q 0x321..0x323;
  //   KEEP  0x326 and 0x384..0x386; 0x3e8 and the 0x320/0x324/0x325
  //         family are handled one by one below.
  function isLow(s) {
    if (s >= 0x12c && s <= 0x13c) return true;
    if (s < 0x64 || s > 0xd6) return false;
    return s === 0x64 || (s >= 0x66 && s <= 0x72) || (s >= 0x74 && s <= 0x7d) ||
      (s >= 0xc8 && s <= 0xcb) || s === 0xcd || s === 0xce || s >= 0xd4;
  }
  const isP5 = s => s >= 0x1f4 && s <= 0x1ff;
  const isP7 = s => s >= 0x2bc && s <= 0x2c4;
  const isQ = s => s >= 0x321 && s <= 0x323;
  const isKeep = s => s === 0x326 || (s >= 0x384 && s <= 0x386);
  // The opponents most families contest with.
  const isWide = s => isLow(s) || isP5(s) || isQ(s) || isKeep(s) || s === 0x3e8;
  const isMid = s => s === 0x320 || s === 0x324 || s === 0x325;

  const BEATEN = 0x25a, BEATEN_C = 0x25c, BEATEN_K = 0x25d;
  const FLAG = -1;    // 0x25c when the loser's +0x8a1 is 0, else 0x25a

  // The state a beaten player gets: 0x25d when the winner's state is 0x386
  // and the loser's +0x8a1 is set, otherwise `kind` (FLAG: by +0x8a1).
  function beatenState(m, loser, winnerState, kind) {
    if (winnerState === 0x386 && m.u8(loser + 0x8a1) !== 0) return BEATEN_K;
    if (kind === FLAG) return m.u8(loser + 0x8a1) === 0 ? BEATEN_C : BEATEN;
    return kind;
  }

  // One contest of list entries i (state aState) and j (state bState); the
  // higher +0x8c8 wins, a tie goes to i. The loser gets its beaten state;
  // against the other team the winner loses the loser's strength (when it
  // is positive) and, with `marks`, notes the loser's shirt in its first
  // free +0x8df / +0x8e0. The winner becomes MATCH +0x423e4.
  function contest(m, mt, i, j, aState, bState, kind, marks) {
    const at = k => m.u32(mt + 0x426a0 + 4 * k);
    const a = at(i), b = at(j);
    const iWins = m.i32(b + 0x8c8) <= m.i32(a + 0x8c8);
    const [wi, li, loser, winState] = iWins ? [i, j, b, aState] : [j, i, a, bState];
    m.w32(loser + 0x8cc, beatenState(m, loser, winState, kind));
    {
      const lp = at(li), wp = at(wi);
      if (m.u32(wp + 0x6c) !== m.u32(lp + 0x6c)) {
        const d = m.i32(lp + 0x8c8);
        const w = at(wi);
        m.w32(w + 0x8c8, (m.i32(w + 0x8c8) - (d > 0 ? d : 0)) | 0);
      }
    }
    if (marks) {
      const wp = at(wi), lp = at(li);
      if (m.u32(wp + 0x6c) !== m.u32(lp + 0x6c)) {
        if (m.u8(wp + 0x8df) === 0xff) m.w8(wp + 0x8df, m.u8(lp + 0x830));
        else if (m.u8(wp + 0x8e0) === 0xff) m.w8(wp + 0x8e0, m.u8(lp + 0x830));
      }
    }
    m.w32(mt + 0x423e4, at(wi));
  }

  // How a player in state a contests one in state b: [kind, marks], or null
  // when the two do not contest. ver is read only where the original reads
  // it (the 0x320 family against the wide set).
  function pairing(m, mt, a, b) {
    if (isQ(a)) return isWide(b) ? [BEATEN, true] : null;
    if (isP7(a)) {
      if (isP5(b) || isP7(b)) return [BEATEN, true];
      if (b >= 0x320 && b <= 0x325) return [BEATEN, false];
      return null;
    }
    if (isMid(a)) {
      if (isP7(b)) return [BEATEN, false];
      if (!isWide(b) || m.u16(mt + 6) < 0xcc) return null;
      return [BEATEN, true];
    }
    if (isLow(a) || a === 0x3e8) {
      if (b === 0x1f4 || isQ(b)) return [BEATEN, true];
      if (isP5(b) || isKeep(b)) return [BEATEN_C, true];
      return null;
    }
    if (isP5(a) || isKeep(a)) {
      if (isP7(b)) return [BEATEN, false];
      return isWide(b) ? [FLAG, true] : null;
    }
    return null;
  }

  // 008cec10 (008c46c0): settles the contests among the players listed at
  // MATCH +0x426a0 (count +0x42768, a signed byte; nothing happens below
  // 2). Each listed player in a contesting state meets every other listed
  // one in turn, until he is beaten; the pairs and outcomes are in
  // pairing / contest. MATCH +0x423e4 starts at 0 and ends with the latest
  // winner.
  function settleContests(m, mt) {
    m.w32(mt + 0x423e4, 0);
    for (let i = 0; m.i8(mt + 0x42768) > 1 && i < m.i8(mt + 0x42768); i++) {
      const a0 = m.u32(mt + 0x426a0 + 4 * i);
      if (a0 === 0) continue;
      if (!contestsAnyone(m.i32(a0 + 0x8cc))) continue;
      for (let j = 0; j < m.i8(mt + 0x42768); j++) {
        const a = m.u32(mt + 0x426a0 + 4 * i);
        const s = m.i32(a + 0x8cc);
        if (s === BEATEN_C || s === BEATEN_K || s === BEATEN) break;
        const b = m.u32(mt + 0x426a0 + 4 * j);
        if (b === 0 || j === i) continue;
        const bs = m.i32(b + 0x8cc);
        const how = pairing(m, mt, s, bs);
        if (how) contest(m, mt, i, j, s, bs, how[0], how[1]);
      }
    }
  }

  function contestsAnyone(s) {
    return isQ(s) || isP7(s) || isMid(s) || isLow(s) || s === 0x3e8 || isP5(s) || isKeep(s);
  }

  const api = { settleContests };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMOuterDuels = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
