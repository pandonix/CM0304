// Phase P3, stream M3: more functions of the match's outer layer (batch M5),
// ported from cm0304.exe 4.1.5 and compared with it function by function
// (tools/match-oracle/groups_p3m3.py). Addresses are 4.1.5 entry points; the
// 4.1.0 partner follows in brackets.
//
// Fields used here beyond those named in outer-leaves.js / outer-mid.js:
//   MATCH +8 a byte set for matches played without the pitch view (the
//     walk-off is skipped there); +0xbc the latest arrival tick of anyone
//     walking off.
//   MATCH_PLAYER +0xb20 a byte cleared when the squad leaves the pitch.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const PA = node ? require('./pathing.js') : root.CMPathing;
  const SH = node ? require('./squad-helpers.js') : root.CMSquadHelpers;
  const R = node ? require('./random.js') : root.CMRandom;
  const EV = node ? require('./events.js') : root.CMEvents;
  const AP = node ? require('./act-player.js') : root.CMActPlayer;
  const FM = node ? require('./fourd-more.js') : root.CMFourDMore;

  const { div } = C;
  const TEMP_D = 0x00ea5a8c;

  // 0095dc60 (00951930): the squad walks off at the end of a half. Every
  // member of the +0x4cc list (count byte +0x528) has +0xb20 cleared; those
  // on the pitch run to the near touchline at half length, then on to 100
  // beyond it, at their pace plus a draw of -20..20, and the MATCH keeps
  // the latest arrival tick (+0x34) at +0xbc. Nothing happens when the
  // MATCH's byte +8 is set.
  function walkOff(m, t) {
    if (m.u8(m.u32(t + 0x62c) + 8) !== 0) return;
    const n = m.u8(t + 0x528);
    for (let k = 0; k < n; k++) {
      const slot = (t + 0x4cc + 4 * k) >>> 0;
      m.w8(m.u32(slot) + 0xb20, 0);
      if (m.u8(m.u32(slot) + 0x8a6) !== 1) continue;
      const r = A.randBetween(m, m.u32(t + 0x62c), -0x14, 0x14);
      const sp = (r + Mv.paceC(m, m.u32(slot))) | 0;
      const half = div(m.i32(m.u32(m.u32(t + 0x62c) + 0x7c) + 8), 2);
      PA.runTo(m, m.u32(slot), 0, half, sp, 0x10);
      const half2 = div(m.i32(m.u32(m.u32(t + 0x62c) + 0x7c) + 8), 2);
      SH.planPathAt(m, m.u32(slot), -0x64, half2, sp, 0x10, 0);
      const at = m.i32(m.u32(slot) + 0x34), mt = m.u32(t + 0x62c);
      if (at > m.i32(mt + 0xbc)) m.w32(mt + 0xbc, at);
    }
  }

  // A draw of the MATCH's RANDOM below n, handed to the random logger when
  // one is set (the original inlines both).
  function drawLogged(m, mt, n) {
    const v = R.randomBelow(m, mt + R.MATCH_RANDOM, n);
    if (m.u32(mt + R.MATCH_RANDOM_LOG) !== 0) {
      if (!m.hooks.randLog) throw new Error('random logger set but no hook installed');
      m.hooks.randLog(v);
    }
    return v;
  }

  // x moved out of the band of 140 either side of the centre x `cx` (the
  // right half first), as the treatment's exits do.
  function offCentreBand(x, cx) {
    if (x >= cx && x <= ((cx + 0x8c) | 0)) return (cx + 0x8c) | 0;
    if (x >= ((cx - 0x8c) | 0) && x <= cx) return (cx - 0x8c) | 0;
    return x;
  }

  const PHYSIO_DX = 0x00d8a648, PHYSIO_DY = 0x00d8a64c;

  // 008da2f0 (008cfbe0): the treatment of injured players. For each player
  // of either squad marked down (+0x8a6 == 4) and not yet handled (+0x8a8,
  // set now), by the kind +0x8a7:
  //   0  he is back on (+0x8a6 = 1), with the event 0x20f0 about MATCH
  //      +0x42798 when it is set;
  //   1  the two stretcher bearers (MATCH +0x80 / +0x84) come for him and
  //      carry him off behind the touchline (+0x84 his touchline y), events
  //      0x1f56 (and 0x20f6), his record's byte +0x20 gets the minute;
  //   2  the physio (team +0x448) treats him and walks him off (0x1f56);
  //   3  the physio treats him on the pitch and both leave by the nearer
  //      end or touchline, clear of the centre band; he is back on (0x20ef);
  //   4  the physio treats him where he lies; he is back on (0x20ee).
  // The kinds that end with him back on clear the manager's +0x8a8 and
  // MATCH +0x1f8. MATCH +0x10c gets the tick play waits for; +0x42798 is
  // cleared at the end.
  function treatInjured(m, mt) {
    const physio = p => m.u32(m.u32(p + 0x6c) + 0x448);
    const back = (p, code) => {
      const o = m.u32(mt + 0x42798);
      if (o !== 0) EV.pairEvent(m, p, code, o, 0, 0);
    };
    const backOn = p => {
      m.w8(p + 0x8a6, 1);
      m.w8(m.u32(m.u32(p + 0x6c) + 0x444) + 0x8a8, 0);
    };
    const minute = p => {
      const v = AP.periodMinute(m, mt, m.i32(mt + 0xac));
      m.w8(m.u32(p + 0xc60) + 0x20, v);
    };
    const toward = (p, who, sp) => {
      const y = m.i32(p + 0x4c), x = (m.i32(p + 0x48) - 0x14) | 0;
      PA.planPath(m, who(), x, y, sp, 0x10, -1, 0);
    };
    for (let side = 0; side < 2; side++) {
      const t = m.u32(mt + 0x88 + 4 * side);
      const n = m.u8(t + 0x528);
      for (let k = 0; k < n; k++) {
        const p = m.u32((t + 0x4cc + 4 * k) >>> 0);
        if (m.u8(p + 0x8a6) !== 4 || m.u8(p + 0x8a8) !== 0) continue;
        const kind = m.i8(p + 0x8a7);
        m.w8(p + 0x8a8, 1);
        if (kind === 0) {
          back(p, 0x20f0);
          backOn(p);
          m.w32(mt + 0x1f8, 0);
        } else if (kind === 1) {
          {
            const y = m.i32(p + 0x4c), x = (m.i32(p + 0x48) - 0x14) | 0;
            PA.planPath(m, m.u32(mt + 0x80), x, y, 0x50, 0x10, -1, 0);
          }
          {
            const y = m.i32(p + 0x4c), x = (m.i32(p + 0x48) + 0x14) | 0;
            PA.planPath(m, m.u32(mt + 0x84), x, y, 0x50, 0x10, -1, 0);
          }
          const a = m.i32(m.u32(mt + 0x80) + 0x34), b = m.i32(m.u32(mt + 0x84) + 0x34);
          const late = a > b ? a : b;
          const due = (late + Math.imul(drawLogged(m, mt, 0xf), 8) + 0x38) | 0;
          Mv.extendHistory(m, m.u32(mt + 0x80), (due - m.i32(m.u32(mt + 0x80) + 0x34)) | 0, 0);
          Mv.extendHistory(m, m.u32(mt + 0x84), (due - m.i32(m.u32(mt + 0x84) + 0x34)) | 0, 0);
          SH.planPathAt(m, m.u32(mt + 0x80), -0x50, m.i32(p + 0x84), 0x1e, 0x10, 0);
          SH.planPathAt(m, m.u32(mt + 0x84), -0x28, m.i32(p + 0x84), 0x1e, 0x10, 0);
          AP.placeRunner(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), -1);
          Mv.extendHistory(m, p, (due - m.i32(p + 0x34)) | 0, 0xfe);
          SH.planPathAt(m, p, -0x3c, m.i32(p + 0x84), 0x1e, 0x10, 0xfffffffe);
          m.w32(p + 0x9c8, m.i32(p + 0x34));
          m.w8(p + 0x9cc, 0);
          for (const o of [0x80, 0x84]) {
            const q = m.u32(mt + o);
            SH.planPathAt(m, q, m.i32(q + 0x1c), m.i32(q + 0x20), 0x1e, 0x10, 0);
          }
          m.w32(mt + 0x10c, m.i32(p + 0x34));
          EV.playerEvent(m, p, 0x1f56, 0, 0);
          back(p, 0x20f6);
          minute(p);
        } else if (kind === 2) {
          toward(p, () => physio(p), 0x50);
          const r = drawLogged(m, mt, 0x19);
          Mv.extendHistory(m, physio(p), (Math.imul(r, 8) + 0x28) | 0, 0);
          {
            const dy = m.i32(PHYSIO_DY), y = (m.i32(p + 0x4c) + dy) | 0;
            const ph = physio(p);
            const x = (m.i32(p + 0x48) + m.i32(PHYSIO_DX)) | 0;
            SH.planPathAt(m, ph, x, y, 0x1e, 0x10, 0);
          }
          AP.placeRunner(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), -1);
          Mv.extendHistory(m, p, (m.i32(physio(p) + 0x34) - m.i32(p + 0x34)) | 0, 0);
          {
            const ph = physio(p);
            SH.planPathAt(m, ph, m.i32(ph + 0x1c), m.i32(ph + 0x20), 0x1e, 0x10, 0);
          }
          SH.planPathAt(m, p, -0x3c, (m.i32(p + 0x84) - 0x14) | 0, 0x1e, 0x10, 0);
          const at = m.i32(p + 0x34);
          m.w32(p + 0x9c8, at);
          m.w8(p + 0x9cc, 0);
          m.w32(mt + 0x10c, at);
          EV.playerEvent(m, p, 0x1f56, 0, 0);
          back(p, 0x20f6);
          minute(p);
        } else if (kind === 3) {
          toward(p, () => physio(p), 0x50);
          const r = drawLogged(m, mt, 10);
          Mv.extendHistory(m, physio(p), (Math.imul(r, 8) + 0x28) | 0, 0);
          let d = (m.i32(p + 0x4c) - m.i32(p + 0x84)) | 0;
          m.w32(TEMP_D, d);
          if (d <= 0) d = -d | 0;
          let x, y;
          if (d < 0x1e) {
            const r2 = Mv.matchRandRange(m, mt, -0x64, 0x64);
            const phx = m.i32(physio(p) + 0x1c);
            y = (r2 + m.i32(p + 0x4c)) | 0;
            let dx = (m.i32(p + 0x48) - phx) | 0;
            m.w32(TEMP_D, dx);
            if (dx <= 0) dx = -dx | 0;
            if (dx < ((m.i32(p + 0x80) + 0x64) | 0)) x = m.i32(physio(p) + 0x1c);
            else { const ph = physio(p); x = (m.i32(p + 0x7c) - m.i32(ph + 0x1c)) | 0; }
            x = offCentreBand(x, m.i32(m.u32(mt + 0x7c) + 0x10));
            {
              const py = m.i32(p + 0x4c), px = m.i32(p + 0x48);
              AP.placeRunner(m, p, px, py, -1);
            }
            Mv.extendHistory(m, p, (m.i32(physio(p) + 0x34) - m.i32(p + 0x34)) | 0, 0);
            SH.planPathAt(m, physio(p), x, y, 0x1e, 0x10, 0);
            SH.planPathAt(m, p, x, (y + 0x14) | 0, 0x1e, 0x10, 0);
          } else {
            const below = m.i32(p + 0x4c) > m.i32(p + 0x84);
            const cx0 = m.u32(mt + 0x7c);
            const px = m.i32(p + 0x48);
            const cx = m.i32(cx0 + 0x10);
            if (below) {
              y = (m.i32(p + 0x78) + 0x14) | 0;
              x = offCentreBand(px, cx);
            } else {
              y = -0x14;
              x = offCentreBand(px, cx);
            }
            AP.placeRunner(m, p, px, m.i32(p + 0x4c), -1);
            Mv.extendHistory(m, p, (m.i32(physio(p) + 0x34) - m.i32(p + 0x34)) | 0, 0);
            SH.planPathAt(m, physio(p), x, y, 0x1e, 0x10, 0);
            SH.planPathAt(m, p, (x + 0x14) | 0, y, 0x1e, 0x10, 0);
          }
          m.w32(mt + 0x10c, m.i32(physio(p) + 0x34));
          const v = (Math.imul(drawLogged(m, mt, 0x1e), 8) + 0xf0) | 0;
          Mv.extendHistory(m, p, v, 0xfe);
          Mv.extendHistory(m, physio(p), v, 0);
          m.w32(p + 0x9c8, m.i32(p + 0x34));
          m.w8(p + 0x9cc, 0);
          FM.dropMark(m, p);
          m.w32(p + 0x8f4, 0x1df);
          let outside = false;
          if (x < 0 && m.i32(physio(p) + 0x1c) < 0) outside = true;
          else if (x > m.i32(p + 0x7c)) {
            const w = m.i32(p + 0x7c);
            if (m.i32(physio(p) + 0x1c) > w) outside = true;
          }
          if (!outside) {
            const len = m.i32(p + 0x78);
            if (y > len || y < 0) {
              const ph = physio(p);
              SH.planPathAt(m, ph, m.i32(ph + 0x1c), y, 0x32, 0x10, 0);
            } else if (y <= m.i32(physio(p) + 0x20)) {
              SH.planPathAt(m, physio(p), x, -0x32, 0x32, 0x10, 0);
              const ph = physio(p);
              SH.planPathAt(m, ph, m.i32(ph + 0x1c), -0x32, 0x32, 0x10, 0);
            } else {
              SH.planPathAt(m, physio(p), x, (len + 0x32) | 0, 0x32, 0x10, 0);
              const y2 = (m.i32(p + 0x78) + 0x32) | 0;
              const ph = physio(p);
              SH.planPathAt(m, ph, m.i32(ph + 0x1c), y2, 0x32, 0x10, 0);
            }
          }
          {
            const ph = physio(p);
            SH.planPathAt(m, ph, m.i32(ph + 0x1c), m.i32(ph + 0x20), 0x32, 0x10, 0);
          }
          EV.playerEvent(m, p, 0x20ef, 0, 0);
          back(p, 0x20f6);
          backOn(p);
          m.w32(mt + 0x1f8, 0);
        } else if (kind === 4) {
          toward(p, () => physio(p), 0x50);
          const r = drawLogged(m, mt, 0x19);
          Mv.extendHistory(m, physio(p), (Math.imul(r, 8) + 0x28) | 0, 0);
          m.w32(p + 0x9c8, m.i32(physio(p) + 0x34));
          m.w8(p + 0x9cc, 0);
          AP.placeRunner(m, p, m.i32(p + 0x48), m.i32(p + 0x4c), -1);
          Mv.extendHistory(m, p, (m.i32(physio(p) + 0x34) - m.i32(p + 0x34)) | 0, 0xfe);
          SH.planPathAt(m, physio(p), -0x3c, m.i32(p + 0x84), 0x64, 0x10, 0);
          m.w32(mt + 0x10c, m.i32(physio(p) + 0x34));
          EV.playerEvent(m, p, 0x20ee, 0, 0);
          back(p, 0x20f6);
          backOn(p);
          m.w32(mt + 0x1f8, 0);
        }
      }
    }
    m.w32(mt + 0x42798, 0);
  }

  const api = { walkOff, treatInjured };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMOuterFlow = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
