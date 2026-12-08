// A player takes the ball (P2-L5d, batch 4a). Ported from cm0304.exe 4.1.5
// (the target, plan D3) and compared with it function by function
// (tools/match-oracle/groups_p2l5d.py). Addresses are 4.1.5 entry points;
// the 4.1.0 partner follows in brackets.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const B = node ? require('./ball.js') : root.CMBall;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const Q = node ? require('./query.js') : root.CMQuery;
  const G = node ? require('./geometry.js') : root.CMGeometry;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const JC = node ? require('./challenge.js') : root.CMChallenge;
  const EV = node ? require('./events.js') : root.CMEvents;
  const OC = node ? require('./open-cell.js') : root.CMOpenCell;
  const { div, i8 } = C;

  const SCRATCH_B = 0x00dbf11c;      // scratch global the engine leaves a distance in (4.1.0 00da9e74)

  // The original passes the addresses of three stack locals (x, y, score)
  // to the cell chooser. The port maps them at LOCAL in a view of memory,
  // so none of their bytes reach the heap.
  const LOCAL = 0xfffff100;
  function withLocals(m) {
    const cells = new Int32Array(3);
    const at = a => {
      const o = ((a >>> 0) - LOCAL) >>> 0;
      return o < 12 && (o & 3) === 0 ? o >> 2 : -1;
    };
    const mm = Object.create(m);
    mm.w32 = (a, v) => { const k = at(a); if (k < 0) m.w32(a, v); else cells[k] = v | 0; };
    mm.i32 = a => { const k = at(a); return k < 0 ? m.i32(a) : cells[k]; };
    mm.u32 = a => { const k = at(a); return k < 0 ? m.u32(a) : cells[k] >>> 0; };
    return { mm, cells };
  }

  const b = v => (v ? 1 : 0);
  const mtOf = (m, p) => m.u32(p + 0x68);
  const holder = (m, p) => m.u32(mtOf(m, p) + 0x42410);     // the passer (or last player on the ball)
  const own = (m, p) => m.u32(p + 0x6c);
  const opp = (m, p) => m.u32(p + 0x70);
  const goalY = (m, p) => (m.u8(p + 0x5b) !== 0 ? m.i32(p + 0x78) : 0);    // the end the person attacks
  const ownGoalY = (m, p) => (m.u8(p + 0x5b) !== 0 ? 0 : m.i32(p + 0x78));
  const facing = (m, p, y, w) => A.facing(m, p, m.i32(p + 0x80), y, w, 0);
  const farBox = (m, p) => A.farBox(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), 0xb4, 0xdc);
  const toGoal = (m, p, far) => A.toGoal(m, p, far);
  const pressure = (m, p) => A.pressureField(m, p, 0x8b0, false);
  const notInOwnEndBox = (m, p) => P.notInOwnEndBox(m, p);
  const addI32 = (m, a, v) => m.w32(a, (m.i32(a) + v) | 0);
  const incU8 = (m, a) => m.w8(a, (m.u8(a) + 1) & 0xff);
  const addI16 = (m, a, v) => m.w16(a, (m.u16(a) + v) & 0xffff);
  const statsA = (m, q) => m.u32(q + 0xc60);    // the passer's byte counters
  const statsB = (m, q) => m.u32(q + 0xc64);    // the passer's short counters
  const notRestart = (m, mt) => {
    const k = m.i32(mt + 0x118);
    return k !== 0x6e && k !== 0x6f && k !== 0x70 && k !== 0x71;
  };
  // The morale change of a completed pass: the plain MATCH value, or from
  // state 0xc9 on, the smaller of a tenth of +0x148 and half of it.
  function passMorale(m, mt) {
    if (m.u16(mt + 6) < 0xc9) return m.i32(mt + 0xa0de4);
    const t = div(m.i32(mt + 0x148), 10), h = div(m.i32(mt + 0xa0de4), 2);
    return t < h ? t : h;
  }
  // A pass reached its man: count it for the passer, with a morale bonus
  // when the receiver got into a promising spot (`good`).
  function passCompleted(m, p, good) {
    m.w8(holder(m, p) + 0x9a7, good);
    if (good) {
      incU8(m, statsA(m, holder(m, p)) + 0x34);
      const mt = mtOf(m, p);
      A.moraleChange(m, m.u32(mt + 0x42410), passMorale(m, mt));
    }
    addI16(m, statsB(m, holder(m, p)) + 0x20, 1);
    incU8(m, statsA(m, holder(m, p)) + 0x33);
    const mt = mtOf(m, p);
    A.moraleChange(m, m.u32(mt + 0x42410), m.i32(mt + 0xa0de0));
  }
  // The passer's team got the ball on (or by) a receiver who must be the
  // one the pass was meant for: the receiver's side, the receiver (or the
  // MATCH's last toucher) is the passer, and the receiver is in the far box.
  function meant(m, p, q, mt) {
    return farBox(m, p) && own(m, p) === m.u32(q + 0x6c) && m.u32(mt + 0x42420) === q;
  }
  // The pass also counts as a cross on target (+0x1c, +0x31) with the
  // passer's morale value +0xa0de8.
  function crossed(m, p) {
    addI16(m, statsB(m, holder(m, p)) + 0x1c, 1);
    incU8(m, statsA(m, holder(m, p)) + 0x31);
    const mt = mtOf(m, p);
    A.moraleChange(m, m.u32(mt + 0x42410), m.i32(mt + 0xa0de8));
  }

  // The bonus (+0x580 of the receiver's team, +0x938 of the passer) of a
  // pass found by the MATCH's playmaker (+0x14c), with its event.
  function playmakerBonus(m, p, local) {
    const mt = mtOf(m, p);
    const v = m.i32(mt + 0x128);
    const pp = m.u32(mt + 0x42410);
    const half = m.u8(mt + 0x144) !== 0;
    A.moraleChange(m, pp, half ? div(v, 2) : div(v, 4));
    if (m.u8(p + 0x8af) !== 0) return;
    const event = code => {
      const t = mtOf(m, p);
      if (notRestart(m, t)) {
        EV.pairEvent(m, m.u32(t + 0x42410), code, p, Math.imul(div((m.i32(t + 0x128) + 0x19) | 0, 0x32), 5), 0);
      }
    };
    const late = () => m.u16(mtOf(m, p) + 6) >= 0xd9;
    const clamp0 = v => (v < 0 ? 0 : v);
    const give = v => {
      addI32(m, own(m, p) + 0x580, v);
      addI32(m, holder(m, p) + 0x938, v);
    };
    const long = m.u8(p + 0x9c1) !== 0 && m.i32(mt + 0x128) >= 400;
    if (half) {
      if (long) {
        event(0x2118);
        if (!late()) give(3000);
        else if (m.u8(p + 0x9c0) !== 0) {
          const v = (3000 - local) | 0;
          give(v < 1000 ? 1000 : v);
        } else give(clamp0((2000 - local) | 0));
      } else {
        event(0x2117);
        if (!late()) give(2000);
        else if (m.u8(p + 0x9c0) !== 0) give(clamp0((2000 - local) | 0));
        else give(clamp0((1000 - local) | 0));
      }
    } else if (long) {
      event(0x2117);
      if (!late()) give(2000);
      else if (m.u8(p + 0x9c0) !== 0) give(clamp0((2000 - local) | 0));
      else give(clamp0((1000 - local) | 0));
    } else {
      event(0x2116);
      if (!late()) give(1000);
      else give(clamp0(((m.u8(p + 0x9c0) !== 0 ? 1000 : 500) - local) | 0));
    }
  }

  // The passer's statistics and morale when the pass state +0x9a4 of the
  // passer q says what kind of pass reached p (MATCH+0x154 set).
  function passState(m, p, q, good, local) {
    const mt = mtOf(m, p);
    const kind = m.i8(q + 0x9a4);
    const ok = () => m.u8(p + 0x8a2) !== 0 || meant(m, p, q, mt);
    if (kind === 0x1a) {
      if (!ok()) return;
      m.w8(q + 0x9a4, 0x1b);
      crossed(m, p);
      A.addTeam598(m, own(m, p), m.i32(mtOf(m, p) + 0xa0f7c));   // 4.1.0: MATCH+0xa0f74
    } else if (kind === 0x13) {
      if (!ok()) return;
      m.w8(q + 0x9a4, 0x14);
      incU8(m, statsA(m, holder(m, p)) + 0x31);
      addI16(m, statsB(m, holder(m, p)) + 0x1c, 1);
      const t = mtOf(m, p);
      A.moraleChange(m, m.u32(t + 0x42410), m.i32(t + 0xa0de8));
    } else if (kind === 0x11) {
      if (m.u8(p + 0x8a2) !== 0) m.w8(q + 0x9a4, 0x12);
    } else if (kind === 0xe) {
      if (!ok()) return;
      m.w8(q + 0x9a4, 0xf);
      const h = holder(m, p);
      if (P.xNotInOwnEndBox(m, p, m.u8(h + 0x9a8) * 10) && toGoal(m, p, false) < 100) {
        // a through ball that put the receiver clear: a chance created
        addI16(m, statsB(m, holder(m, p)) + 0x1e, -1);
        addI16(m, statsB(m, holder(m, p)) + 0x1a, 1);
        addI16(m, statsB(m, holder(m, p)) + 0x1c, 1);
        incU8(m, statsA(m, holder(m, p)) + 0x31);
        const t = mtOf(m, p);
        A.moraleChange(m, m.u32(t + 0x42410), m.i32(t + 0xa0de8));
        return;
      }
      passCompleted(m, p, good);
    } else if (m.u8(p + 0x8a2) === 0) {
      if (!meant(m, p, q, mt)) return;
      m.w8(q + 0x9a4, 1);
      m.w8(holder(m, p) + 0x9a7, good);
      if (good) {
        incU8(m, statsA(m, holder(m, p)) + 0x34);
        const t = mtOf(m, p);
        A.moraleChange(m, m.u32(t + 0x42410), passMorale(m, t));
      }
      if (m.u8(mtOf(m, p) + 0x154) === 0) {
        incU8(m, statsA(m, holder(m, p)) + 0x32);
        addI16(m, statsB(m, holder(m, p)) + 0x1e, 1);
      }
      const t = mtOf(m, p);
      A.moraleChange(m, m.u32(t + 0x42410), m.i32(t + 0xa0de0));
      incU8(m, statsA(m, holder(m, p)) + 0x33);
      addI16(m, statsB(m, holder(m, p)) + 0x20, 1);
    } else {
      m.w8(q + 0x9a4, 1);
      m.w8(holder(m, p) + 0x9a7, good);
      if (good) {
        const t = mtOf(m, p);
        if (m.u32(t + 0x14c) === p) playmakerBonus(m, p, local);
        incU8(m, statsA(m, holder(m, p)) + 0x34);
        const u = mtOf(m, p);
        let v = m.i32(u + 0xa0de4);
        if (m.u16(u + 6) >= 0xc9) {
          const tenth = div(m.i32(u + 0x148), 10);
          if (tenth < v) v = tenth;
        }
        A.moraleChange(m, m.u32(u + 0x42410), v);
      } else {
        const a = toGoal(m, holder(m, p), false);
        if (toGoal(m, p, false) > ((a + 100) | 0)) {
          // the pass went backwards: the receiving team's figure grows
          const t = own(m, p);
          const pp = holder(m, p);
          const s = toGoal(m, p, false);
          const v = Math.imul(((100 - s) + toGoal(m, pp, false)) | 0, 0x32);
          addI32(m, t + 0x580, v);
        } else if (m.u8(p + 0x8af) === 0 && m.u32(mtOf(m, p) + 0x14c) === p && pressure(m, p) === 0 &&
                   A.nearFarEnd(m, p, m.i32(p + 0x4c), 0x1c2)) {
          const c = toGoal(m, holder(m, p), false);
          if (toGoal(m, p, false) < c) {
            const t = mtOf(m, p);
            const v = m.i32(t + 0x128);
            if ((v > 200 && m.u8(t + 0x144) !== 0) || v > 0x15e) {
              EV.pairEvent(m, m.u32(t + 0x42410), 0x2116, p, Math.imul(div((v + 0x19) | 0, 0x32), 5), 0);
              addI32(m, own(m, p) + 0x580, 1000);
              addI32(m, holder(m, p) + 0x938, 1000);
            }
          }
        }
      }
      if (m.u8(mtOf(m, p) + 0x154) === 0) {
        incU8(m, statsA(m, holder(m, p)) + 0x32);
        addI16(m, statsB(m, holder(m, p)) + 0x1e, 1);
      }
      incU8(m, statsA(m, holder(m, p)) + 0x33);
      addI16(m, statsB(m, holder(m, p)) + 0x20, 1);
      const t = mtOf(m, p);
      A.moraleChange(m, m.u32(t + 0x42410), m.i32(t + 0xa0de0));
    }
  }

  // Whether the receiver of a pass is in a good spot (the passer's +0x9a7).
  function goodSpot(m, p) {
    if (m.u8(p + 0x8af) !== 0) {
      const d = toGoal(m, p, false);
      m.w32(SCRATCH_B, d);
      if (d >= 0xb4) return 0;
      if (m.u8(p + 0x9bb) === 0) Mv.pressure(m, p);
      return b(m.i32(p + 0x8b0) < ((0xb4 - m.i32(SCRATCH_B)) | 0));
    }
    if (A.nearFarEnd(m, p, m.i32(p + 0x4c), 300)) {
      if (m.u8(p + 0x9bb) === 0) Mv.pressure(m, p);
      if (m.i32(p + 0x8b0) === 0) return 1;
    }
    if (A.nearFarEnd(m, p, m.i32(p + 0x4c), 0x1c2)) {
      const keeperY = () => m.i32(m.u32(opp(m, p) + 0x52c) + 0x4c);
      if (m.u8(p + 0x5b) !== 0) {
        if (m.i32(p + 0x4c) > ((keeperY() - 0x14) | 0)) return 1;
      } else if (m.i32(p + 0x4c) < ((keeperY() + 0x14) | 0)) return 1;
    }
    if (A.pastOf84(m, p, m.i32(p + 0x4c)) && facing(m, p, goalY(m, p), 0x3c)) {
      const k = toGoal(m, m.u32(opp(m, p) + 0x52c), true);
      if (toGoal(m, p, false) < k) return 1;
    }
    return b(m.u8(p + 0x9c1) !== 0);
  }

  // A first-time run: pick an open cell and set off for it (+0x8bc..+0x8cc).
  // Returns the new action flags (0x4000 when the landing cannot be reached).
  function firstRun(m, p, flags) {
    if (facing(m, p, ownGoalY(m, p), 0xb4) && toGoal(m, p, true) < 100) return flags;
    const d = toGoal(m, p, false);
    const pf = pressure(m, p);
    if (d < Math.imul((0x12 - div(pf, 2)) | 0, 10)) return flags;
    if (d <= 0x78 && facing(m, p, goalY(m, p), 0xb4)) return flags;
    const roll = A.rollBa0(m, p);
    if (d >= 200 && d <= 0x15e && !notInOwnEndBox(m, p)) {
      if (facing(m, p, goalY(m, p), 0x4b) && ((m.u32(p + 0xc68) & 0x40) !== 0 || roll > 5)) return flags;
    }
    const r1 = R.randLogged(m, p, (m.i32(p + 0xba8) + 2) | 0);
    const r2 = R.randLogged(m, p, (m.i32(p + 0xbd4) + 2) | 0);
    if (((r1 + r2) | 0) === 0) return flags;
    let fl = 0;
    if (A.farBox(m, p, m.i32(p + 0x80), m.i32(p + 0x4c), 0xb4, 0xdc) ||
        (pressure(m, p) === 0 && (m.u16(mtOf(m, p) + 6) >= 0xd1 || m.u8(p + 0xb28) === 0))) fl = 0x400;
    const lim = R.randLogged(m, p, 0x14);
    const r = R.randLogged(m, p, i8(m.u8(p + 0x818)));
    if (i8(r) < lim) fl |= 1;
    const { mm, cells } = withLocals(m);
    if (!OC.bestCell(mm, p, LOCAL, LOCAL + 4, LOCAL + 8, fl, -1, -1)) return flags;
    const x = cells[0], y = cells[1];
    const h = Mv.headingTo(m, p, x, y);
    const dist = Mv.distanceTo(m, p, x, y, 1);
    const n = dist < 0x3c ? dist : 0x3c;
    m.w32(p + 0x8bc, (B.spinDriftX(m, h, n) + m.i32(mtOf(m, p) + 0x6d0)) | 0);
    m.w32(p + 0x8c0, (B.spinDriftY(m, h, n) + m.i32(mtOf(m, p) + 0x6d4)) | 0);
    m.w32(p + 0x8cc, 0xd6);
    m.w32(p + 0x8c4, Mv.paceA(m, p));
    const k = R.randLogged(m, p, (m.i32(p + 0xbec) + 2) | 0);
    m.w32(p + 0x8c8, (Math.imul((k - 0x14) | 0, 0xf) + m.i32(p + 0x9bc)) | 0);
    if (!P.reachLanding(m, p, h, 0, 0, 0x3c)) return 0x4000;
    return flags;
  }

  // 009274e0 (00918740): player p gets the ball. `tag` goes to +0x9bc,
  // `flags` (the action flags, 0x20 a first touch on the run, 0x800 a
  // reset of MATCH+0x5ec0, 0x1001 may run on) to +0x9c4. Counts the
  // previous holder's pass (its state +0x9a4, statistics and morale, the
  // playmaker bonus), hands the ball over (MATCH+0x423f8, +0x42420), may
  // start a run into an open cell and raises the box commentary events.
  function takeBall(m, p, tag, flags) {
    p >>>= 0; tag |= 0; flags |= 0;
    let mt = mtOf(m, p);
    let mayRun = true;
    let local = 0;
    const prev = m.u32(mt + 0x42420);
    if (prev !== 0 && m.u32(prev + 0x6c) === opp(m, p) && A.winningBall(m, prev)) {
      // a tackle won from an opponent who had won the ball
      if (m.u8(prev + 0x882) & 1) {
        A.moraleChange(m, prev, m.i32(mt + 0xa0eec));
        EV.pairEvent(m, p, 0x220f, m.u32(mtOf(m, p) + 0x42420), 0, 0);
      } else if (farBox(m, p)) {
        A.moraleChange(m, prev, m.i32(mt + 0xa0ee8));
        EV.pairEvent(m, p, 0x2210, m.u32(mtOf(m, p) + 0x42420), 0, 0);
      }
    }
    mt = mtOf(m, p);
    if (m.u16(mt + 6) >= 0xcc) {
      const o = m.u32(mt + 0x78);
      if (m.i32(o + 0x88) !== 0 && m.i32(o + 0x90) === 0x200 && m.u32(mt + 0x42420) === p &&
          !A.winningBall(m, p) && m.i32(m.u32(mt + 0x68) + 4) === m.i32(o + 0x9c)) m.w32(o + 0x88, 0);
    }
    mt = mtOf(m, p);
    const box = P.mayAttackBox(m, p, m.i32(mt + 0x6d0), m.i32(mt + 0x6d4)) & 0xff;
    m.w8(p + 0x8ad, box);
    if (box) m.w8(p + 0x8ae, 0);
    EV.pressingComment(m, opp(m, p), 0);
    m.w32(own(m, p) + 0x588, m.i32(mtOf(m, p) + 0xb0));
    A.clearTeamSum(m, opp(m, p));
    if ((m.u8(p + 0x882) & 1) || m.u32(mtOf(m, p) + 0x42424) === p) {
      m.w32(opp(m, p) + 0x584, 0);
      m.w32(own(m, p) + 0x584, 0);
    }
    mt = mtOf(m, p);
    if (m.u8(mt + 0x1f5) !== 0) m.w32(p + 0x948, m.i32(mt + 0xb0));
    m.w8(p + 0x8af, (flags & 0x20) !== 0 && m.u8(p + 0x8ad) === 0 ? 1 : 0);
    m.w8(mt + 0x1fd, 0);
    m.w32(p + 0x99c, 0);
    m.w8(mtOf(m, p) + 0x6ce, 0);
    mt = mtOf(m, p);
    const team = own(m, p);
    if (m.u32(mt + 0x5ed4) !== team) m.w32(mt + 0xe8, m.i32(mt + 0xb0));
    {
      // ticks of possession, one cell per tick
      const t = m.i32(mt + 0xb0);
      const a = (mt + 0x43194 + 4 * t) >>> 0;
      m.w32(a, (m.i32(a) + 1) | 0);
    }
    m.w32(mt + 0x5ed4, team);
    m.w8(opp(m, p) + 0x570, 0);
    if (m.u32(mtOf(m, p) + 0x42424) === p) {
      m.w8(own(m, p) + 0x570, 0);
    } else {
      const t = own(m, p);
      if (facing(m, p, goalY(m, p), 0x78) && (m.u8(t + 0x570) === 0 || (m.u8(p + 0x882) & 1))) {
        const o = opp(m, p);
        const v = m.i32(o + 0x574);
        const d = A.manDifference(m, m.u32(t + 0x444));
        if (v > d) m.w8(own(m, p) + 0x570, b(((m.i32(own(m, p) + 0x574) + v) | 0) > m.i32(o + 0x56c)));
        else m.w8(own(m, p) + 0x570, 0);
      } else if (m.u8(t + 0x570) !== 0) {
        const o = opp(m, p);
        if (((m.i32(t + 0x574) + m.i32(o + 0x574)) | 0) < m.i32(o + 0x56c)) m.w8(t + 0x570, 0);
      }
      m.w8(mtOf(m, p) + 0x1fc, 0);
    }
    mt = mtOf(m, p);
    if ((m.u32(mt + 0x42424) !== p && m.i32(mt + 0x5ec0) !== 0) || (flags & 0x800) !== 0) {
      m.w32(mt + 0x5ec0, 0);
      m.w32(mtOf(m, p) + 0x5ec4, 0);
    }
    mt = mtOf(m, p);
    const q = m.u32(mt + 0x42410);
    if (q !== 0 && q !== p) {
      m.w32(p + 0x99c, q);
      if (own(m, p) === m.u32(m.u32(mt + 0x42410) + 0x6c)) {
        m.w32(mt + 0x42674, m.u32(mt + 0x42410));
        m.w16(mtOf(m, p) + 0x42678, 0xffff);
        const v = m.i32(mtOf(m, p) + 0x148);
        local = v < 1000 ? div((v - 1000) | 0, 2) : div((v - 1000) | 0, 10);
        addI32(m, own(m, p) + 0x580, local);
      } else {
        m.w32(mt + 0x42674, 0);
        m.w16(mtOf(m, p) + 0x42678, 0xffff);
      }
      const good = goodSpot(m, p);
      const t = mtOf(m, p);
      if (m.u8(t + 0x154) !== 0) passState(m, p, m.u32(t + 0x42410), good, local);
    }
    // the ball changes hands
    mt = mtOf(m, p);
    const ballOwnerSet = m.i32(m.u32(mt + 0x68) + 0x3ef0) !== 0;
    B.clearPath(m, m.u32(mt + 0x68));
    mt = mtOf(m, p);
    const was = m.u32(mt + 0x423f8);
    if (was !== 0) m.w8(was + 0x8a1, 0);
    m.w8(p + 0x8a1, 1);
    m.w32(mt + 0x423f8, p);
    m.w32(mtOf(m, p) + 0x423d8, m.i32(mtOf(m, p) + 0xb0));
    mt = mtOf(m, p);
    const recv = m.u32(mt + 0x42408);
    if (recv !== 0) {
      m.w8(recv + 0x8a2, 0);
      m.w32(mt + 0x42408, 0);
    }
    m.w32(mt + 0x1ec, -1);
    m.w32(mtOf(m, p) + 0x42410, 0);
    if (!ballOwnerSet) {
      m.w32(mtOf(m, p) + 0x42414, 0);
      m.w32(mtOf(m, p) + 0x42418, 0);
    }
    m.w32(mtOf(m, p) + 0x423e0, -1);
    m.w32(mtOf(m, p) + 0x423dc, 0);
    if (ballOwnerSet && m.u8(p + 0x8ad) !== 0) {
      m.w32(mtOf(m, p) + 0x42414, 0);
      m.w32(mtOf(m, p) + 0x42418, 0);
    }
    if ((m.u8(p + 0x882) & 1) && R.randLogged(m, p, (m.i32(p + 0xb90) + 5) | 0) !== 0) {
      if (m.u8(p + 0x9bb) === 0) Mv.pressure(m, p);
      if (m.i32(p + 0x8b0) !== 0) mayRun = false;
    }
    if (!A.winningBall(m, p) && m.u8(p + 0x8af) === 0 && m.u32(mtOf(m, p) + 0x42424) !== p &&
        m.u8(p + 0x8ad) === 0 && mayRun && (flags & 0x1001) !== 0 && (flags & 0x8000) === 0 &&
        m.i32(mtOf(m, p) + 0x118) !== 0x79) {
      flags = firstRun(m, p, flags);
    }
    m.w32(p + 0x9bc, tag);
    if (!A.winningBall(m, p)) {
      mt = mtOf(m, p);
      const now = m.i32(mt + 0xb0);
      m.w32(p + 0x988, now);
      m.w32(p + 0x98c, m.i32(p + 0x48));
      m.w32(p + 0x990, m.i32(p + 0x4c));
      m.w32(p + 0x93c, 0);
      const last = m.i32(p + 0x944);
      const v = m.i32(p + 0x938);
      let nv;
      if (last < ((m.i32(mt + 0xb0) - 8) | 0)) nv = div(v, 2);
      else if (last < ((m.i32(mt + 0xb0) - 0x18) | 0)) nv = div(v, 3);
      else nv = div(v, 10);
      m.w32(p + 0x938, nv);
      if (m.u8(p + 0x8af) === 0 && !A.restartPending(m, mt, 1) && m.i32(p + 0x77c) < -100) {
        A.queueEvent(m, mtOf(m, p), 0x20f4, 0, p);
      }
    }
    P.keeperClears(m, p);
    let near;
    if (m.u8(p + 0x9c1) !== 0) {
      mt = mtOf(m, p);
      if (m.u32(mt + 0x5ebc) === own(m, p)) near = m.i32(p + 0x4c) > ((m.i32(p + 0x78) - 0x1c2) | 0);
      else near = m.i32(p + 0x4c) < 0x1c2;
    } else near = false;
    if (near || m.u8(p + 0x9c0) !== 0) {
      mt = mtOf(m, p);
      if (m.i32(p + 0x94c) < ((m.i32(mt + 0xb0) - 0x50) | 0) && !Q.queryDF0(m, mt)) {
        const t = own(m, p);
        m.w32(p + 0x94c, m.i32(mtOf(m, p) + 0xb0));
        A.queueEvent(m, mtOf(m, p), 0x2166, t, 0);
      }
    }
    m.w32(p + 0x9c4, flags);
    m.w8(mtOf(m, p) + 0x1f5, 0);
    boxEvent(m, p);
    mt = mtOf(m, p);
    m.w32(mt + 0x42420, p);
    m.w32(mtOf(m, p) + 0x42688, -1);
    m.w32(mtOf(m, p) + 0x42684, 0);
    m.w32(mtOf(m, p) + 0x42424, 0);
    A.setFlag200(m, mtOf(m, p));
    m.w32(mtOf(m, p) + 0x1f0, -1);
    m.w32(mtOf(m, p) + 0x42684, 0);
  }

  // The commentary of a player with the ball in the attacked box.
  function boxEvent(m, p) {
    if (Q.queryDF0(m, mtOf(m, p)) || m.u8(p + 0x9c1) === 0) return;
    if (!G.inAttackedBox(m, p, m.i32(p + 0x48), ownGoalY(m, p))) return;
    let code;
    if (m.u32(mtOf(m, p) + 0x42420) !== p && farBox(m, p)) code = 0x1f43;
    else {
      if (m.u8(p + 0x9c0) === 0 && pressure(m, p) !== 0) return;
      let mt = mtOf(m, p);
      if (m.i32(mt + 0xe4) >= ((m.i32(mt + 0xb0) - 0x38) | 0)) return;
      if (JC.clearThrough(m, p, (2 * m.i32(p + 0x348) - 0x1e) | 0, 0, 0, 0)) {
        mt = mtOf(m, p);
        m.w32(mt + 0xe4, m.i32(mt + 0xb0));
        const alt = (m.u32(m.u32(opp(m, p) + 0x444) + 0xcaa) & 0x10000) !== 0;   // 4.1.0: +0xca6
        if (m.i32(m.u32(mtOf(m, p) + 0x78) + 0x88) !== 0) code = alt ? 0x20df : 0x1f46;
        else code = alt ? 0x20de : 0x1f45;
      } else {
        if (!A.nearFarEnd(m, p, m.i32(p + 0x4c), 300) || notInOwnEndBox(m, p)) return;
        code = 0x212c;
      }
    }
    EV.playerEvent(m, p, code, 0, 0);
  }

  const api = { takeBall };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPossession = api;
})(this);
