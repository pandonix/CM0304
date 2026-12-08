// A player goes down hurt and the match stops for him (P2-L5f, batch 4a).
// Ported from cm0304.exe 4.1.5 (the target, plan D3) and compared with it
// function by function (tools/match-oracle/groups_p2l5f.py). Addresses are
// 4.1.5 entry points; the 4.1.0 partner follows in brackets.
//
// 4.1.0 -> 4.1.5: the manager flag the function sets is the byte +0x8a8 of
// the manager record (+0x8a4 in 4.1.0; the record grew by four bytes before
// it). Nothing else differs.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const R = node ? require('./random.js') : root.CMRandom;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const RT = node ? require('./run-target.js') : root.CMRunTarget;

  // the restart kinds (+0x8f4 / +0x8cc) of a set piece
  const SET_PIECE = new Set([0x1c4, 0x19e, 0x19f, 0x190, 0x191]);

  // 0093e250 (0092d8d0): player `p` in state 1 of +0x8a6 goes down (state
  // 4, +0x40 = 0xfe) unless the match already holds a player (+0x1f8) or a
  // restart is pending. +0x8a7 gets how bad it is (1 .. 4, 0 for a knock he
  // plays on), the match's +0x42798 gets `by`, an energy key is spent, and
  // the match adds stoppage time (+0xb4). With the match's +8 set the kind
  // is drawn directly; else a zone of the pitch at (zx, zy) is drawn until
  // 008f6760 allows it and the kind comes from rand(100) - rand(chance).
  // The zone code is kept in the low byte of the original's last argument
  // slot and handed to 008f6720 as that whole dword.
  function goDown(m, p, chance, by, zx, zy) {
    chance |= 0; by |= 0; zx |= 0; zy |= 0;
    if (m.u8(p + 0x8a6) !== 1) return;
    if (m.u32(m.u32(p + 0x68) + 0x1f8) !== 0) return;
    if (A.restartPending(m, m.u32(p + 0x68), 1)) return;
    const mt = () => m.u32(p + 0x68);
    const rand = n => R.randLogged(m, p, n | 0);
    let slot = zy;                                   // the last argument's slot
    const setCode = c => { slot = (slot & ~0xff) | (c & 0xff); };
    const note = c => P.noteAction(m, p, slot, c | 0);
    const down = () => { m.w8(p + 0x8a6, 4); m.w8(p + 0x40, 0xfe); };
    const stoppage = n => {
      const t = mt();
      const v = rand(n);
      m.w32(t + 0xb4, (m.i32(t + 0xb4) + v) | 0);
      // (then 009c58d0 on the MATCH: an empty function)
    };
    const hold = () => {
      m.w8(p + 0x8a8, 0);
      m.w8(m.u32(m.u32(p + 0x6c) + 0x444) + 0x8a8, 1);
      m.w32(mt() + 0x1f8, p);
    };
    const flagTeam = () => m.w8(m.u32(p + 0x6c) + 0x5a0, 1);
    const bad = () => ((m.u8(p + 0x882) & 1) !== 0 ? 4 : 3);

    if (m.u8(mt() + 8) !== 0) {
      const r = rand(4);
      setCode(r === 0 ? 1 : r === 1 ? 9 : 2);
      hold();
      const k = rand(5);
      if (k === 0) {
        m.w8(p + 0x8a7, 1);
        m.w32(mt() + 0x42798, by);
        down();
        note(rand(0x4b) + 0x19);
        stoppage(0x1e0);
      } else if (k >= 4) {
        m.w8(p + 0x8a7, 2);
        m.w32(mt() + 0x42798, by);
        down();
        if (rand(100) !== 0) note(rand(0x32) + 0xa);
        stoppage(0xf0);
      } else {
        m.w8(p + 0x8a7, bad());
        m.w32(mt() + 0x42798, by);
        down();
        Mv.spendEnergy(m, p, A.keyLower(m, mt()));
        if (rand(4) === 0) note(rand(0x28));
        stoppage(0xf0);
      }
      m.w8(p + 0xb20, 1);
      return;
    }

    // The original draws until a zone is allowed and never returns when none
    // is; the port stops with an error after a million draws instead.
    for (let n = 0; ; n++) {
      if (n === 1000000) throw new Error('0093e250: no allowed zone');
      setCode(rand(0xd));
      if (A.zoneAllowed(m, p, zx, zy, slot)) break;
    }
    let d = (rand(100) - rand(chance)) | 0;
    if (d <= 0) d = 0;
    const kind = (d >>> 0) > 10 ? -1 : d <= 0 ? 0 : d === 1 ? 1 : d <= 4 ? 2 : 3;
    // the match stops: +0x42798, and his next decision 0x3c0 ticks away
    const stop = () => {
      m.w32(mt() + 0x42798, by);
      RT.scheduleDecision(m, p, 0x3c0, 1);
    };
    if (kind === 0) {
      if (zx > -1) {
        m.w8(p + 0x8a7, 1);
        stop();
        down();
        note(rand(100) + 0x19);
        stoppage(0x1e0);
      } else {
        m.w8(p + 0x8a7, 2);
        stop();
        down();
        if (rand(100) !== 0) note(rand(100));
        stoppage(0xf0);
      }
      flagTeam();
      m.w8(p + 0xb20, 1);
      hold();
    } else if (kind === 1) {
      m.w8(p + 0x8a7, 2);
      stop();
      down();
      if (rand(100) !== 0) note(rand(0x46) + 0xa);
      flagTeam();
      stoppage(0xf0);
      m.w8(p + 0xb20, 1);
      hold();
    } else if (kind === 2 || kind === 3) {
      m.w8(p + 0x8a7, kind === 2 ? bad() : 4);
      stop();
      down();
      Mv.spendEnergy(m, p, A.keyLower(m, mt()));
      if (rand(kind === 2 ? 4 : 6) === 0) note(rand(0x23));
      stoppage(0xf0);
      m.w8(p + 0xb20, 1);
      hold();
    } else if (m.u8(p + 0x8a2) === 0 && !SET_PIECE.has(m.i32(p + 0x8f4)) && !SET_PIECE.has(m.i32(p + 0x8cc)) &&
               m.i32(p + 0xbac) <= ((m.i16(p + 0x808) % 10) | 0)) {
      // a knock he plays on: a short pause
      m.w8(p + 0x8a7, 0);
      RT.scheduleDecision(m, p, rand(0x28), 1);
      m.w32(p + 0xc0, 0x4e20);
      down();
      if (rand(10) === 0) note(rand(0x23));
      Mv.spendEnergy(m, p, A.keyLow(m, mt()));
      stoppage(0x10);
      hold();
    } else {
      m.w32(p + 0xc0, 0x4e20);
      if (rand(10) === 0) note(rand(0x23));
      Mv.spendEnergy(m, p, A.keyLow(m, mt()));
    }
  }
  const api = { goDown };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPlayerDown = api;
})(this);
