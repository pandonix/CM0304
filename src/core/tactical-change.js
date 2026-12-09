// 009712b0 (4.1.0 009647b0) MATCH_MANAGER: the tactical change (P3-D5).
// Ported from cm0304.exe 4.1.5 and compared with it in Unicorn
// (tools/match-oracle/groups_p3d5.py). One byte argument: bit 0 a man
// has just been sent off or hurt and must go, bit 1 a red card, bit 2 a
// forced change of tactics.
//
// In order: gates (replay flag +0x878, no MATCH+0x18, before the change
// tick +0x10c unless bit 0, the 0x1000000 / +0x6cc hold); the mentality
// update (0096af40) and the squad reset with the team's man count one
// lower for the duration when a man is going; then, from minute 31 on,
// a change of tactics when the score gap or the minute or the keeper or
// formation bytes +0x890 / +0x880 moved (with 4.1.5's version gate 0xdb
// on the last two), else a repick after a red card. Then the number of
// substitutions (+0xd48, capped by the minutes left and a MATCH draw in
// friendlies), the injured men to take off, and the substitutions
// themselves: the candidates (status 1, 4, 7) rated and sorted by qsort
// with 0096a2f0 (more than ten) or 0096a1e0, the bench (status 8 with
// +0x832) after them, 00968300 to place them; each bench man put on takes
// a minute stamp, fitness +0xa8c and his place, each man taken off goes
// through leave_pitch; then the events, the runs on and the instructions
// of both managers.
//
// The original keeps its locals on the stack and hands some of their
// addresses on (the debug STRINGs, the five pool arrays' pointers stay in
// registers). The port keeps the frame as a byte image at FBASE so the
// STRING code and 008c5980 write where the original's do; offsets below
// are from esp with the four registers pushed (S), the debug STRINGs the
// original passes by value at S - 0xc. The bytes of the taken-off list at
// S + 0x70 are read up to the put-on count, so past the taken-off count
// they are what the debug STRING at S + 0x70 left there.
//
// D5: the clock adjustment divides doubles from the image by MATCH
// +0xa0f48 and truncates through _ftol (00a40030); plain doubles here.
// 4.1.0 -> 4.1.5: the manager flag +0xd44 moved to +0xd48, the change
// tick +0x8e8 to +0x8ec, and the 0xdb gate is new.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const req = (p, g) => (node ? require(p) : root[g]);
  const A = req('./act-common.js', 'CMActCommon');
  const P = req('./act-player.js', 'CMActPlayer');
  const R = req('./random.js', 'CMRandom');
  const Mv = req('./movement.js', 'CMMovement');
  const O = req('./positions.js', 'CMPositions');
  const SH = req('./squad-helpers.js', 'CMSquadHelpers');
  const EV = req('./events.js', 'CMEvents');
  const DM = req('./dismiss.js', 'CMDismiss');
  const RK = req('./restart-kickoff.js', 'CMRestartKickoff');
  const TI = req('./team-instructions.js', 'CMTeamInstructions');
  const MN = req('./mentality.js', 'CMMentality');
  const LT = req('./load-tactics.js', 'CMLoadTactics');
  const SA = req('./string-alloc.js', 'CMStringAlloc');
  const SP = req('./string-pool.js', 'CMStringPool');
  const SR = req('./selection-rating.js', 'CMSelectionRating');
  const QS = req('./qsort.js', 'CMQsort');
  const PA = req('./place-assign.js', 'CMPlaceAssign');
  const PH = req('./player-hub.js', 'CMPlayerHub');
  const TR = req('./team-reselect.js', 'CMTeamReselect');

  const S = 0xfffff510;            // esp with the registers pushed
  const FBASE = S - 0x10, SIZE = 0x90;
  const VT = 0x00ab53f8;           // the vtable the caller puts in its STRING copies
  const GAP = 0x00ea5a8c;          // the score gap, kept in a global
  const DRAW = 0x00dbf11c;         // the draws, kept in a global
  const C_FRIENDLY = 0x00bea5a0, C_RAND = 0x00bea590, C_BASE = 0x00bea568;
  const b8 = v => (v << 24) >> 24;
  const s16 = v => (v << 16) >> 16;

  function frameMem(m) {
    const F = new DataView(new ArrayBuffer(SIZE));
    const fm = Object.create(m);
    const at = (a, n) => {
      const o = ((a >>> 0) - FBASE) >>> 0;
      if (o + n <= SIZE) return o;
      if (o < 0x100) throw new Error('009712b0: access past the frame');
      return -1;
    };
    fm.u8 = a => { const o = at(a, 1); return o < 0 ? m.u8(a) : F.getUint8(o); };
    fm.i8 = a => { const o = at(a, 1); return o < 0 ? m.i8(a) : F.getInt8(o); };
    fm.u16 = a => { const o = at(a, 2); return o < 0 ? m.u16(a) : F.getUint16(o, true); };
    fm.i16 = a => { const o = at(a, 2); return o < 0 ? m.i16(a) : F.getInt16(o, true); };
    fm.u32 = a => { const o = at(a, 4); return o < 0 ? m.u32(a) : F.getUint32(o, true); };
    fm.i32 = a => { const o = at(a, 4); return o < 0 ? m.i32(a) : F.getInt32(o, true); };
    fm.w8 = (a, v) => { const o = at(a, 1); if (o < 0) m.w8(a, v); else F.setUint8(o, v & 0xff); };
    fm.w16 = (a, v) => { const o = at(a, 2); if (o < 0) m.w16(a, v); else F.setUint16(o, v & 0xffff, true); };
    fm.w32 = (a, v) => { const o = at(a, 4); if (o < 0) m.w32(a, v); else F.setUint32(o, v >>> 0, true); };
    fm.malloc = n => m.malloc(n);
    fm.alloc = n => m.malloc(n);
    fm.realloc = (p, n) => m.realloc(p, n);
    fm.free = p => m.free(p);
    return fm;
  }

  // 005df5a0 on the pool 0xeecc70 with the zero flag.
  const calloc = (m, n) => { const p = m.malloc(n); m.fill(p, n, 0); return p; };

  // A debug STRING built below the frame and passed by value to 00966470.
  function note(m, text) {
    const s = S - 0xc;
    SA.construct(m, s, text);
    m.w32(s, VT);
    SP.dropByValue(m, m.u32(s), m.u32(s + 4), m.u32(s + 8));
  }
  // A debug STRING local at S + off: built, handed to a no-op, destroyed.
  function local(m, off, text) {
    SA.construct(m, S + off, text);
    m.w32(S + off, VT);
    SP.destroy(m, S + off);
  }

  // The event code for a substitution: 0x2208 when the man going off is
  // fit (+0xa8c 9000 up) in a match where that is news, else 0x2207 for a
  // tired one (below 4500; in the multiple case only when MATCH+0x6c8 has
  // 0x20 or lacks 0x40), else 0x1f5b.
  function subCode(m, M, off, multi) {
    const a8c = m.i32(off + 0xa8c);
    if (a8c >= 9000 && m.u8(M + 0x3d) === 0) {
      const t = m.u32(off + 0x6c);
      if (m.u8(t + 0x26) !== 0) return 0x2208;
      const k = m.u8(t + 0x27);
      if (k === 0 && m.i32(m.u32(M + 0x7c) + 0x28) > 10000) return 0x2208;
      if (k === 1 && m.i32(m.u32(M + 0x7c) + 0x2c) > 10000) return 0x2208;
    }
    if (a8c < 0x1194) {
      if (!multi) return 0x2207;
      const f = m.u32(M + 0x6c8);
      if ((f & 0x20) || !(f & 0x40)) return 0x2207;
    }
    return 0x1f5b;
  }

  // The man put on (`on`) runs to where the man taken off (`off`) is.
  function runOn(m, g, M, on, off) {
    P.placeRunner(m, on, m.i32(on + 0x48), m.i32(on + 0x4c), 0xffffffff);
    Mv.positionAt(m, off, { x: S + 0x48, y: S + 0x50, b: S + 0x17, h: S + 0x68, a: S + 0x58, c: S + 0x6c },
      (m.i32(off + 0x34) - 0x18) | 0);
    SH.planPathAt(m, on, m.i32(S + 0x48), m.i32(S + 0x50), 0x32, 0x10, 0);
    let n = (m.i32(off + 0x34) - m.i32(M + 0xb0) - 0x18) | 0;
    if (n <= 1) n = 1;
    Mv.extendHistory(m, on, n, 0);
    if (m.u16(M + 6) < 0xce || !(m.u8(on + 0x882) & 1)) {
      m.w32(on + 0xc70, m.u32(off + 0xc70));
      m.w32(on + 0xc74, m.u32(off + 0xc74));
      m.w32(on + 0xafc, m.u32(off + 0xafc));
      m.w32(on + 0xaf8, m.u32(off + 0xaf8));
    }
    PH.hub(m, on);
    SH.planPathAt(m, on, m.u32(on + 0x8bc), m.u32(on + 0x8c0), m.u32(on + 0x8c4), m.u32(on + 0x8d8), 0);
    m.w32(on + 0x9c8, m.u32(on + 0x34));
    m.w8(on + 0x9cc, 0);
  }

  function stamp(m, M, on) {
    const cur = m.i32(M + 0x5ee4), t = m.i32(on + 0x34);
    m.w32(M + 0x5ee4, t > cur ? t : cur);
  }

  // Fixture stub cases only: `loadStub` stands in for load_tactics, `rateStub` for the reserve rating.
  function change(m0, g, arg, loadStub = null, rateStub = null) {
    arg &= 0xff;
    if (m0.u8(g + 0x878) & 1) return;
    let M = m0.u32(g + 0x68);
    if (m0.i32(M + 0x18) === 0) return;
    if (m0.i32(M + 0x10c) > m0.i32(M + 0xb0) && !(arg & 1)) return;
    if ((m0.u32(M + 0x6c8) & 0x1000000) && m0.u8(M + 0x6cc) !== 0) return;
    const m = frameMem(m0);
    for (const o of [0x3c, 0x48, 0x50, 0x68, 0x58, 0x6c]) m.w32(S + o, 0);
    m.w8(S + 0x17, 0);                       // a man taken off hurt (also 008c5980's byte)
    note(m, 0x00c45428);
    const going = arg & 1;
    const team = () => m.u32(g + 0x6c);
    let saved = -1;
    const lower = () => { const t = team(); saved = m.i32(t + 0x568); m.w32(t + 0x568, saved - 1); };
    if (going) lower();
    else if (arg & 2) lower();
    else {
      const q = m.u32(m.u32(g + 0x68) + 0x1f8);
      if (q !== 0 && m.u32(q + 0x6c) === team()) {
        const c = m.u8(q + 0x8a7);
        if ((c === 2 || c === 1) && m.u8(g + 0xd48) === 0) lower();
      }
    }
    const was880 = m.u8(g + 0x880), was890 = m.u8(g + 0x890);
    MN.update(m, g);
    SH.resetSquad(m, team());
    if (saved > -1) m.w32(team() + 0x568, saved);
    note(m, 0x00c45414);
    const repick = (t1, t2, v2) => {
      SH.countStrong(m, g);
      if (loadStub) loadStub(m, g); else LT.load(m, g, 0);
      note(m, t1);
      TR.reselect(m, g);
      note(m, t2);
      void v2;
    };
    const red = () => {
      if ((arg & 3) || m.i32(team() + 0x568) < 11) {
        TR.reselect(m, g);
        note(m, 0x00c453b0);
      }
    };
    if (A.minuteByte(m, m.u32(g + 0x68)) <= 0x1e) {
      if (arg & 7) repick(0x00c453d0, 0x00c453e4);
      else red();
    } else {
      const gap = (m.i32(g + 0x884) - m.i32(g + 0x888)) | 0;
      m.w32(GAP, gap);
      const abs = gap > 0 ? gap : -gap;
      const M1 = m.u32(g + 0x68);
      let go = abs > 5;
      if (!go && (m.i32(m.u32(g + 0x70) + 0x568) + m.i32(team() + 0x568)) < 0x16 &&
          m.i32(g + 0x8ec) < ((m.i32(M1 + 0xac) - 0x960) | 0)) go = true;
      const k890 = m.u8(g + 0x890);
      if (!go && k890 !== 0 && was890 === 0) go = true;
      if (!go && m.u16(M1 + 6) >= 0xdb && (k890 !== was890 || m.u8(g + 0x880) !== was880)) go = true;
      if (!go && m.u8(g + 0x880) !== 0 && was880 === 0) go = true;
      if (!go && (arg & 7)) go = true;
      if (go) repick(0x00c45404, 0x00c453e4);
      else red();
    }

    // the number of men to bring on
    let subs = m.u8(g + 0xd48);
    if ((A.minutesLeft(m, m.u32(g + 0x68), 0) & 0xff) > 5 && m.u8(g + 0x890) === 0) {
      if (m.i32(m.u32(g + 0x68) + 0x44) === 3) {
        const d = R.randRangeLogged(m, g, 2, 5);
        m.w32(DRAW, d);
        if (!(b8(subs) < b8(d))) subs = d & 0xff;
      } else if (b8(subs) >= 2) subs = 2;
    }
    let want = subs;                         // the byte at S + 0x14
    if (m.u8(g + 0xd49) !== 0) {
      if (going) { subs = 1; want = 1; }
      if (m.u8(g + 0x8a8) !== 0) {
        const t = team(), n = m.u8(t + 0x564);
        if (b8(n) > 0) {
          for (let i = 0; i < n; i++) {
            const q = m.u32(t + 0x44c + 4 * i);
            if (m.u8(q + 0x8a6) !== 4) continue;
            const c = m.u8(q + 0x8a7);
            if (c !== 3 && c !== 4 && c !== 0 && (m.u8(q + 0x882) & 1)) subs = 1;
          }
          want = subs;
        }
        note(m, 0x00c45394);
      }
    }
    if ((subs & 0xff) === 0) {
      if (m.u8(g + 0x8a8) !== 0) {
        if (b8(m.u8(team() + 0x564)) > 0) {
          let k = 0;
          do {
            const q = m.u32(team() + 0x44c + 4 * b8(k));
            if (m.u8(q + 0x8a6) === 4) {
              const c = m.u8(q + 0x8a7);
              if (c !== 3 && c !== 4 && c !== 0) {
                DM.leavePitch(m, q, 5, -1, 0);
                TR.reselect(m, g);
              }
            }
            k = (k + 1) & 0xff;
          } while (b8(k) < b8(m.u8(team() + 0x564)));
        }
        note(m, 0x00c45394);
      }
      TI.instruct(m, g);
      note(m, 0x00c45380);
      m.w8(g + 0x8a8, 0);
      return;
    }
    if (arg === 0 && m.u8(g + 0x8a8) === 0 && m.u8(m.u32(g + 0x68) + 8) === 0) {
      const d = R.randRangeLogged(m, g, -500, 500);
      m.w32(DRAW, d);
      const mb = A.minuteByte(m, m.u32(g + 0x68)) & 0xff;
      const M2 = m.u32(g + 0x68);
      if (((m.i32(M2 + 0xac) - m.i32(g + 0x8ec) + m.i32(DRAW)) | 0) < Math.imul(100 - mb, 0x78)) {
        TI.instruct(m, g);
        m.w8(g + 0x8a8, 0);
        note(m, 0x00c4536c);
        return;
      }
    }

    // the candidates, the bench and the places
    const cnt = () => b8(m.u8(team() + 0x564));
    const base = calloc(m, (cnt() << 2) >>> 0);
    const out = calloc(m, (cnt() << 2) >>> 0);
    const pos = calloc(m, (cnt() << 1) >>> 0);
    const pos2 = calloc(m, (cnt() << 1) >>> 0);
    const place = calloc(m, cnt() >>> 0);
    let n = 0;
    let more = false;
    if (cnt() > 0) {
      let i = 0;
      do {
        const q = m.u32(team() + 0x44c + 4 * b8(i));
        const c = m.u8(q + 0x8a6);
        if (c === 1 || c === 4 || c === 7) {
          m.w32(base + 4 * b8(n), q);
          n = (n + 1) & 0xff;
          const r = SR.rating(m, q, m.u16(q + 0x882), (m.u32(g + 0x808) ^ 0x4000000) >>> 0, 0, 0, 0, 0, 0,
            m.u16(q + 0x884));
          m.w32(q + 0xa90, r);
        }
        i = (i + 1) & 0xff;
      } while (b8(i) < cnt());
      more = b8(n) >= 11;
    }
    QS.qsort(m, base, b8(n), 4, QS.COMPARATORS[more ? 0x0096a2f0 : 0x0096a1e0]);
    let cap = b8(n) >= b8(want) + 4 ? (b8(want) + 4) & 0xff : n;
    for (let k = 0; b8(k) < b8(cap); k = (k + 1) & 0xff) {
      const q = m.u32(base + 4 * b8(k));
      m.w16(pos + 2 * b8(k), m.u16(q + 0x882));
      m.w16(pos2 + 2 * b8(k), m.u16(q + 0x884));
      if (k === 0 && going) m.w8(place, 0);
      else m.w8(place + b8(k), m.u8(q + 0x831));
    }
    let total = cap;
    if (cnt() > 11) {
      let k = 11;
      do {
        const q = m.u32(team() + 0x44c + 4 * b8(k));
        if (m.u8(q + 0x8a6) === 8 && m.u8(q + 0x832) !== 0) {
          m.w32(base + 4 * b8(total), q);
          total = (total + 1) & 0xff;
        }
        k = (k + 1) & 0xff;
      } while (b8(k) < cnt());
    }
    PA.assignAt(m, g, base, s16(b8(total)) & 0xffff, pos, cap, (total - cap) & 0xff, out, pos2, 0, 0, 0);
    local(m, 0x70, 0x00c4534c);

    let on = 0, off = 0, onIdx = 0;          // S + 0x15, S + 0x1f, S + 0x1e
    for (let i = 0; b8(i) < b8(total); i = (i + 1) & 0xff) {
      const slot = out + 4 * b8(i);
      let q = m.u32(slot);
      if (b8(i) < b8(cap)) {
        const c = m.u8(q + 0x8a6);
        const c2 = c === 4 ? m.u8(q + 0x8a7) : 0;   // read only for a hurt man
        if (c === 4 && c2 !== 3 && c2 !== 4 && c2 !== 0) {
          DM.leavePitch(m, q, 5, -1, 0);
          m.w8(S + 0x17, 1);
        } else if (b8(on) < b8(want)) {
          if (c === 8) {
            const M3 = m.u32(g + 0x68);
            const mn = P.periodMinute(m, M3, m.i32(M3 + 0xac));
            m.w8(m.u32(q + 0xc60) + 0x1f, mn);
            m.w8(q + 0x8a6, 1);
            m.w8(q + 0x831, m.u8(place + b8(i)));
            const mb = A.minuteByte(m, m.u32(g + 0x68)) & 0xff;
            const M4 = m.u32(g + 0x68);
            let v;
            if (mb < 0x5a) {
              v = Math.trunc((Math.imul(0x5a - mb, m.i32(M4 + 0xa0dac)) +
                Math.imul(Math.imul(m.i32(M4 + 0x40), mb), 10) | 0) / 0x5a);
            } else v = Math.imul(m.i32(m.u32(g + 0x68) + 0x40), 10);
            m.w32(q + 0xa8c, v);
            v = m.i32(q + 0xa8c);
            m.w32(q + 0xa8c, v >= 6000 ? 6000 : v);
            SH.setDirection(m, q);
            O.applyTacticRole(m, q);
            m.w8(S + 0x5c + b8(onIdx), m.u8(q + 0x830));
            onIdx = (onIdx + 1) & 0xff;
            on = (on + 1) & 0xff;
            if (m.u8(q + 0x882) & 1) m.w32(m.u32(g + 0x68) + 0x423e8 + 4 * m.i8(g + 0x74), q);
          } else {
            m.w8(q + 0x831, m.u8(place + b8(i)));
            O.applyTacticRole(m, q);
          }
        } else {
          if (c === 8) {
            let best = -1, top = m.i32(S + 0x3c);
            for (let j = cap; b8(j) < b8(total); j = (j + 1) & 0xff) {
              const p = m.u32(out + 4 * b8(j));
              if (m.u8(p + 0x8a6) === 8) continue;
              const r = (rateStub ? rateStub(m, p) : SR.rating(m, p, s16(m.u16(pos + 2 * b8(i))), m.u32(g + 0x808), 0, 0, 0, 0, 0, 0)) | 0;
              if (best === -1 || r > top) { best = j; top = r; }
            }
            m.w32(S + 0x3c, top);
            if (best > -1) {
              const p = m.u32(out + 4 * b8(best));
              m.w32(out + 4 * b8(best), m.u32(slot));
              m.w32(slot, p);
              q = p;
            }
          }
          m.w8(q + 0x831, m.u8(place + b8(i)));
          O.applyTacticRole(m, q);
        }
      } else {
        const c = m.u8(q + 0x8a6);
        if (c !== 8) {
          DM.leavePitch(m, q, c === 4 || c === 7 ? 6 : 3, -1, 0);
          m.w8(S + 0x70 + b8(off), m.u8(q + 0x830));
          off = (off + 1) & 0xff;
        }
      }
    }
    local(m, 0x28, 0x00c4533c);
    if (on === 0) {
      if (m.u8(S + 0x17) !== 0) TR.reselect(m, g);
    } else {
      if (m.u8(g + 0xd49) !== 0) {
        m.w8(g + 0xd48, m.u8(g + 0xd48) + 1 - on);
        m.w8(g + 0xd49, 0);
      } else m.w8(g + 0xd48, m.u8(g + 0xd48) - on);
      TR.reselect(m, g);
      local(m, 0x28, 0x00c45320);
      const M5 = m.u32(g + 0x68);
      const x = A.f64(m, M5 + 0xa0f48);
      if (m.i32(M5 + 0x44) === 3) {
        const v = Mv.ftol(A.f64(m, C_FRIENDLY) / x);
        m.w32(M5 + 0xb4, (m.i32(M5 + 0xb4) + v) | 0);
      } else {
        const r = R.randLogged(m, g, Mv.ftol(A.f64(m, C_RAND) / x)) | 0;
        const v = (r - Mv.ftol(A.f64(m, C_BASE) / x)) | 0;
        m.w32(M5 + 0xb4, (m.i32(M5 + 0xb4) + v) | 0);
      }
    }
    M = m.u32(g + 0x68);
    m.w32(g + 0x8ec, m.u32(M + 0xac));
    if (m.u8(M + 8) === 0) {
      const sOn = k => b8(m.u8(S + 0x5c + k)), sOff = k => b8(m.u8(S + 0x70 + k));
      const man = k => m.u32(team() + 0x4cc + 4 * k);
      for (let k = 0; k < on; k++) {
        m.w32(man(sOn(k)) + 0xc58, sOff(k));
        m.w32(man(sOff(k)) + 0xc5c, sOn(k));
      }
      if (b8(on) > 1) {
        EV.teamEvent(m, team(), on === 2 ? 0x1f5c : 0x1f59, 0, 0);
        for (let k = 0; k < on; k++) {
          const pOn = man(sOn(k));
          const pOff = () => man(sOff(k));
          if (m.u8(pOff() + 0x8a6) === 5) {
            SH.pairEvent(m, m.u32(g + 0x68), 0x20d7, pOn, pOff(), 0, 0);
          } else {
            for (let j = 0; j < on; j++) SH.playOnHurt(m, pOff(), man(sOn(j)));
            SH.pairEvent(m, m.u32(g + 0x68), subCode(m, m.u32(g + 0x68), pOff(), true), pOn, pOff(), 0, 0);
            if (m.u8(m.u32(pOff() + 0xc60) + 0x2c) & 8) SH.playerSideEvent(m, m.u32(g + 0x68), 0x21f5, pOff(), 0, 0);
          }
          const f = m.u32(m.u32(g + 0x68) + 0x6c8);
          if (!(f & 1)) {
            if (f & 0x400) {
              if (k === b8(on) - 1) RK.restartPositions(m, team());
            } else runOn(m, g, m.u32(g + 0x68), pOn, pOff());
          }
          local(m, 0x28, 0x00c45308);
          stamp(m, m.u32(g + 0x68), pOn);
        }
        const f = m.u32(m.u32(g + 0x68) + 0x6c8);
        if (!(f & 1) && (f & 0x400)) RK.restartPositions(m, team());
      } else if (on !== 0) {
        const pOn = man(sOn(0));
        EV.teamEvent(m, team(), 0x1f5a, 0, 0);
        const pOff = () => man(sOff(0));
        if (m.u8(pOff() + 0x8a6) === 5) {
          SH.pairEvent(m, m.u32(g + 0x68), 0x20d7, pOn, pOff(), 0, 0);
        } else {
          SH.playOnHurt(m, pOff(), pOn);
          SH.pairEvent(m, m.u32(g + 0x68), subCode(m, m.u32(g + 0x68), pOff(), false), pOn, pOff(), 0, 0);
          if (m.u8(m.u32(pOff() + 0xc60) + 0x2c) & 8) SH.playerSideEvent(m, m.u32(g + 0x68), 0x21f5, pOff(), 0, 0);
        }
        const f = m.u32(m.u32(g + 0x68) + 0x6c8);
        if (!(f & 1)) {
          if (f & 0x400) RK.restartPositions(m, team());
          else runOn(m, g, m.u32(g + 0x68), pOn, pOff());
        }
        local(m, 0x28, 0x00c452ec);
        stamp(m, m.u32(g + 0x68), pOn);
      }
    }
    TI.instruct(m, g);
    local(m, 0x28, 0x00c452c4);
    TI.instruct(m, m.u32(m.u32(g + 0x70) + 0x444));
    local(m, 0x5c, 0x00c452ac);
    m.w8(g + 0x8a8, 0);
    m.free(base);
    m.free(out);
    m.free(pos);
    m.free(pos2);
    m.free(place);
  }

  const api = { change };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMTacticalChange = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
