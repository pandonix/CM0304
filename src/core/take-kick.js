// A player takes the kick he has planned (P2-L5e, batch 4a). Ported from
// cm0304.exe 4.1.5 (the target, plan D3) and compared with it function by
// function (tools/match-oracle/groups_p2l5e.py). Addresses are 4.1.5 entry
// points; the 4.1.0 partner follows in brackets. 4.1.0 and 4.1.5 run the
// same code here (only addresses moved).
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const B = node ? require('./ball.js') : root.CMBall;
  const Mv = node ? require('./movement.js') : root.CMMovement;
  const G = node ? require('./geometry.js') : root.CMGeometry;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const EV = node ? require('./events.js') : root.CMEvents;
  const OF = node ? require('./offside.js') : root.CMOffside;
  const KE = node ? require('./kick-event.js') : root.CMKickEvent;
  const { div } = C;

  const DEBUG = 0x00ea5a8c;      // the original's abs() scratch global (4.1.0 00e907e4)
  const LAST_DRAW = 0x00dbf118;  // the offside draw is left in this global (4.1.0 00da9e70)

  // Halving as the original does it (cdq / sub / sar: towards zero).
  const half = v => div(v | 0, 2);

  // The linesman (MATCH_REFEREE) whistles an offside on q.
  const flag = (m, ref, q) => P.noteFoul(m, ref, q, m.i32(q + 0x48), m.i32(q + 0x4c), 0x200, 0x200, 0, 0, 0, 0);

  // 0090e7c0 (00903840) MATCH_PLAYER: kick now. The planned kick (MATCH
  // +0x15c, 17 dwords) becomes the current one (+0x118); its commentary
  // code goes out with the receiver; the team's possession counters move;
  // the referee forgets a pending advantage the kick undoes; the player
  // steps to the restart spot (+0x6d0 / +0x6d4) where the ball is placed and
  // kicked; the receiver is marked (+0x42408); an offside receiver may be
  // flagged; then the real ball (+0x68) takes the copy's (+0x6c) path.
  function takeKick(m, p) {
    const mt = m.u32(p + 0x68);
    for (let i = 0; i < 0x44; i += 4) m.w32(mt + 0x118 + i, m.i32(mt + 0x15c + i));
    // A 16-bit code; only its low half is used below and by the event code.
    const code = KE.kickEventCode(m, p);
    const other = m.i32(p + 0x8cc) === 0x7b ? m.u32(mt + 0x1f8) : m.u32(mt + 0x14c);
    EV.pairEvent(m, p, code, other, Math.imul(div((m.i32(mt + 0x128) + 0x19) | 0, 0x32), 5), 0);
    m.w32(mt + 0x42424, 0);
    if (m.u8(p + 0x882) & 1) m.w8(p + 0x8ae, 0);
    const team = m.u32(p + 0x6c);
    m.w32(team + 0x588, m.i32(mt + 0xb0));
    m.w32(team + 0x584, (m.i32(team + 0x584) + 1) | 0);
    EV.pressingComment(m, team, 1);
    m.w32(m.u32(p + 0x70) + 0x584, 0);

    // The referee's pending advantage (+0x88, kind 0x200) for the other
    // side ends when the kick goes to a receiver deep in their end.
    const ref = Mv.match78(m, p);
    if (m.u32(ref + 0x88) !== 0 && m.i32(ref + 0x90) === 0x200 &&
        m.u32(m.u32(ref + 0x88) + 0x6c) === m.u32(p + 0x70) &&
        m.u32(mt + 0x14c) !== 0 && A.nearFarEnd(m, p, m.i32(mt + 0x120), 0x1c2)) {
      m.w32(ref + 0x88, 0);
    }

    // No receiver, the target deep in the far end, within 200 of the
    // kicker's line: a possession note.
    if (m.u32(mt + 0x14c) === 0) {
      const ty = m.i32(mt + 0x120);
      const deep = m.u32(mt + 0x5ebc) === team ? ty < 0x1c2 : ty > ((m.i32(p + 0x78) - 0x1c2) | 0);
      if (deep) {
        const d = (ty - m.i32(p + 0x4c)) | 0;
        m.w32(DEBUG, d);
        if ((d > 0 ? d : -d | 0) < 200) A.notePossession(m, mt, 0);
      }
    }

    // Kicked backwards by more than 200, or to a receiver with flag 1 of
    // +0x882: the team byte +0x570 is cleared.
    const up = m.u8(p + 0x5b) !== 0;
    const back = up ? m.i32(p + 0x4c) > ((m.i32(mt + 0x120) + 200) | 0)
      : m.i32(p + 0x4c) < ((m.i32(mt + 0x120) - 200) | 0);
    const q0 = m.u32(mt + 0x14c);
    if (back || (q0 !== 0 && (m.u8(q0 + 0x882) & 1))) m.w8(team + 0x570, 0);

    // The set-piece record (+0x5ec0 team, +0x5ec4 kind).
    const clear = () => { m.w32(mt + 0x5ec4, 0); m.w32(mt + 0x5ec0, 0); };
    if (!A.restartPending(m, mt, 1)) {
      const owner = m.u32(mt + 0x5ec0);
      if (owner !== team) {
        let keep = true;
        if (owner !== 0) {
          const tx = m.i32(mt + 0x11c), ty = m.i32(mt + 0x120);
          if (!A.nearFarEnd(m, p, ty, 300)) {
            keep = false;
          } else if (A.farBox(m, p, tx, ty, 0xb4, 0xdc) &&
                     B.distanceBetween(tx, ty, m.i32(p + 0x80), up ? m.i32(p + 0x78) : 0) > 0x78 &&
                     m.u8(mt + 0x144) !== 0 && m.i32(mt + 0x124) < 10) {
            keep = false;
          }
        }
        if (!keep) {
          m.w32(mt + 0x5ec0, 0);
          m.w32(mt + 0x5ec4, 0);
        } else {
          const k = m.i32(mt + 0x5ec4);
          if (k !== 1 && k !== 4 && k !== 9) clear();
        }
      }
    } else {
      m.w32(mt + 0xf8, m.i32(mt + 0xb0));
      if (m.u16(mt + 6) >= 0xd9) m.w32(p + 0x988, m.i32(mt + 0xb0));
      const k = m.i32(mt + 0x5ec4);
      // kinds 2..15 except 4 and 10 end the record
      if (k >= 2 && k <= 0xf && k !== 4 && k !== 0xa) clear();
    }

    // The player stands at (or halfway to) the spot; the ball copy is put
    // there and kicked.
    m.w32(mt + 0x12c, m.i32(mt + 0x6d0));
    m.w32(mt + 0x130, m.i32(mt + 0x6d4));
    m.w32(mt + 0x134, m.i32(mt + 0x6d8));
    const now = m.i32(mt + 0xb0);
    m.w32(p + 0x24, now);
    m.w32(p + 0x34, now);
    const exact = m.u8(p + 0x8af) !== 0;
    const x = exact ? m.i32(mt + 0x6d0) : (half(m.i32(p + 0x48)) + half(m.i32(mt + 0x6d0))) | 0;
    let o = m.u32(p + 0x14);
    m.w32(p + 0x38, x);
    m.w32(p + 0x48, x);
    m.w32(o, x);
    const y = exact ? m.i32(mt + 0x6d4) : (half(m.i32(p + 0x4c)) + half(m.i32(mt + 0x6d4))) | 0;
    o = m.u32(p + 0x14);
    m.w32(p + 0x3c, y);
    m.w32(p + 0x4c, y);
    m.w32(o + 4, y);
    const hd = m.u16(p + 0x50);
    o = m.u32(p + 0x14);
    m.w16(p + 0x42, hd);
    m.w16(o + 0x10, hd);
    o = m.u32(p + 0x14);
    m.w32(o + 0xc, m.i32(p + 0x54));
    const copy = m.u32(mt + 0x6c);
    B.placeAt(m, copy, m.i32(mt + 0x6d0), m.i32(mt + 0x6d4), m.i32(mt + 0x6d8));
    B.plotPath(m, m.u32(mt + 0x6c), m.i32(mt + 0x11c), m.i32(mt + 0x120), m.i32(mt + 0x124), m.i32(mt + 0x13c),
      m.i32(mt + 0x138), m.i32(mt + 0x140), m.i32(mt + 0x118), 0, -1, 0, -1);

    // A ball that goes off or to the other side: the long-ball codes of a
    // clearance are recoded.
    const c = m.u32(mt + 0x6c);
    const last = m.u32(c + 0x3ef0);
    if (last !== 0 || m.i32(c + 0x10) === -1 || m.i32(c + 0x3ef8) > -1) {
      if (last === m.u32(p + 0x70)) m.w32(mt + 0x42418, p);
      const c16 = code & 0xffff;
      if (c16 === 0x210d) P.recodeEvent(m, mt, 0x210d, 0x2119);
      else if (c16 === 0x210e) P.recodeEvent(m, mt, 0x210e, 0x211a);
    }

    if (m.u32(mt + 0x14c) !== 0) {
      A.rankContacts(m, p, m.u32(mt + 0x14c));
      const old = m.u32(mt + 0x42408), q = m.u32(mt + 0x14c);
      if (old !== 0) m.w8(old + 0x8a2, 0);
      if (q !== 0) m.w8(q + 0x8a2, 1);
      m.w32(mt + 0x42408, q);
      m.w32(mt + 0x1ec, -1);
    }
    m.w32(mt + 0x42410, p);
    const mk = m.u32(mt + 0x423f8);
    if (mk !== 0) {
      m.w8(mk + 0x8a1, 0);
      m.w32(mt + 0x423f8, 0);
    }
    m.w32(mt + 0x42680, 0);

    // Offside. A throw-in kind (0x75 .. 0x77) and 0x7b are exempt.
    const kind = m.i32(p + 0x8cc);
    if (kind !== 0x75 && kind !== 0x76 && kind !== 0x77 && kind !== 0x7b) {
      const args = strict => [team, p, m.u32(mt + 0x14c), 0, m.u32(mt + 0x6c), strict];
      const off = OF.offsidePlayer(m, A.teamPerson(m, team), ...args(0));
      if (off !== 0) {
        const line = m.i32(mt + 0x120), oy = m.i32(off + 0x4c);
        const caught = up ? m.i32(p + 0x4c) < line && line > ((oy - 300) | 0)
          : m.i32(p + 0x4c) > line && line < ((oy + 300) | 0);
        if (caught) {
          const seen = OF.offsidePlayer(m, off, ...args(1));
          const r = R.randLogged(m, p, 3);
          m.w32(LAST_DRAW, r);
          if (seen === 0 || r === 0) {
            // the referee looks again, then each linesman
            OF.offsidePlayer(m, Mv.match78(m, p), ...args(0));
            const a = OF.offsidePlayer(m, m.u32(team + 0x444), ...args(1));
            if (a !== 0) flag(m, m.u32(team + 0x444), a);
            const opp = m.u32(p + 0x70);
            const b = OF.offsidePlayer(m, m.u32(opp + 0x444), ...args(1));
            if (b !== 0) flag(m, m.u32(m.u32(p + 0x70) + 0x444), b);
          }
          flag(m, Mv.match78(m, p), off);
        }
      }
    }

    A.copyBall(m, m.u32(mt + 0x68), m.u32(mt + 0x6c));
    B.stampTick(m, m.u32(mt + 0x68));
    const ball = m.u32(mt + 0x68);
    if (m.i32(ball + 0x3efc) !== 0 || m.i32(ball + 0x3f00) !== 0) {
      m.w32(mt + 0xf4, m.i32(ball + 0x3ef8));
      m.w32(mt + 0xf0, m.i32(mt + 0xb0));
    } else if (m.u32(ball + 0x3ef0) !== 0) {
      m.w32(mt + 0xf0, m.i32(mt + 0xb0));
    }
    m.w32(mt + 0xd0, B.nextBounceTick(m, m.u32(mt + 0x68)));

    // No receiver and a target within 300 of the far end: if it is in the
    // attacked box, note it (+0x1f5).
    if (m.u32(mt + 0x14c) === 0) {
      const ty = m.i32(mt + 0x120);
      if (m.u32(mt + 0x5ebc) === team ? ty >= 300 : ty <= ((m.i32(p + 0x78) - 300) | 0)) return;
      if (G.inAttackedBox(m, p, m.i32(mt + 0x11c), up ? 0 : m.i32(p + 0x78))) m.w8(mt + 0x1f5, 1);
    }
  }

  const api = { takeKick };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMTakeKick = api;
})(this);
