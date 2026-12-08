// A manager's mentality during a match (P3-E3): 0096af40 sets MATCH_MANAGER
// +0x884 (how far the side pushes on, 1 .. 20), +0x88c (the same before the
// score adjustments), +0x89c (the reputation gap's discount) and the flags
// +0x880 (go for it), +0x890 (hold on to the result) and +0x891 (cleared
// here), from the score, the clock, the two teams' reputations (+0x24),
// the players on the pitch (+0x568) and, for a human manager, the touchline
// instruction in +0xcaa. Ported from cm0304.exe 4.1.5 (the target, plan D3)
// and compared with it (tools/match-oracle/groups_p3e3.py).
//
// 4.1.0 -> 4.1.5: the manager's fields from 0x8c8 moved by 4 (0x8c8 ->
// 0x8cc and so on); 4.1.5 adds the store of the reputation discount to
// +0x89c and keeps +0x884 / +0x88c in step where 4.1.0 wrote them apart.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const AC = node ? require('./act-common.js') : root.CMActCommon;
  const AP = node ? require('./act-player.js') : root.CMActPlayer;
  const Q = node ? require('./cached.js') : root.CMCached;
  const SH = node ? require('./squad-helpers.js') : root.CMSquadHelpers;

  const { div } = C;
  const ABS_SCRATCH = 0x00ea5a8c;            // a global the original keeps |score difference| in

  // 0096af40 (0095e8e0)
  function update(m, g) {
    const mt = () => m.u32(g + 0x68);
    const team = m.u32(g + 0x6c);
    const opp = m.u32(g + 0x70);
    const first = m.i8(g + 0x873) === 0;      // the first leg's goals count too
    const mine = first ? (m.i8(team + 0x4ac) + m.i8(team + 4)) | 0 : m.i8(team + 4);
    let theirs = first ? (m.i8(opp + 0x4ac) + m.i8(opp + 4)) | 0 : m.i8(opp + 4);
    let kc = m.i32(g + 0x8cc);
    m.w32(g + 0x89c, 0);
    m.w32(g + 0x888, m.i32(g + 0x884));
    m.w8(g + 0x890, 0);
    m.w8(g + 0x880, 0);
    m.w8(g + 0x891, 0);
    let adj = 0;
    const rA = m.i16(team + 0x24) < 2 ? 1 : m.i16(team + 0x24);
    const rB = m.i16(opp + 0x24) < 2 ? 1 : m.i16(opp + 0x24);
    if (first) SH.goalNeed(m, g);
    const r884 = () => m.i32(g + 0x884);
    const set884 = v => m.w32(g + 0x884, v);
    const both = v => { set884(v); m.w32(g + 0x88c, v); };
    const behind = () => (Q.teamCompare(m, team, 0, false) & 0xff) !== 0;
    const ahead = () => (Q.teamCompare(m, team, 0, true) & 0xff) !== 0;
    const left = () => AC.minutesLeft(m, mt(), 0) & 0xff;
    const minute = () => AC.minuteByte(m, mt()) & 0xff;
    const v115 = () => m.u16(mt() + 6);
    const computer = () => (m.u8(g + 0x878) & 1) === 0;
    const cnt = t => m.i32(t + 0x568);

    if ((m.u8(g + 0x878) & 3) === 0) {
      if (m.i8(g + 0x873) === 0 && m.i8(mt() + 8) === 0) {
        if (m.i32(g + 0x8cc) > 0 && m.i32(g + 0x8cc) === m.i32(g + 0x8d0) &&
            m.i32(team + 0x438) <= ((mine - theirs) | 0) && !behind()) {
          let k;
          if (m.i8(team + 0x26) !== 0) k = 10;
          else k = v115() < 0xdb || !ahead() ? 0 : -0x14;
          const c = m.i8(g + 0x7bc), d = m.i8(g + 0x7cd);
          if (((left() + k) | 0) < ((d - c + 0x15) | 0)) {
            const n = (m.i32(g + 0x8cc) - 1) | 0;
            m.w32(g + 0x8cc, n);
            if (n <= ((mine - theirs) | 0)) adj = (div((m.i8(g + 0x7bc) + 1) | 0, 3) - 10) | 0;
          }
        }
        if (minute() > 0x1e) {
          const x = m.u32(opp + 0x628);
          const lo = m.u8(x + 0x12), hi = m.u8(x + 0x11);
          const mb = minute();
          const k = m.i32(g + 0x8cc);
          adj = (adj - div((Math.imul(k, k) - 9 + div(Math.imul((div((hi - lo) | 0, 2) + lo) | 0, 0x5a), mb)) | 0, 2)) | 0;
        }
        adj = (adj + m.i32(g + 0x8d4)) | 0;
        const a = cnt(team), b = cnt(opp);
        kc = a === b ? m.i32(g + 0x8cc) : ((a - b) + m.i32(g + 0x8cc)) | 0;
      }
      let base = m.i32(mt() + 0xa0f50);
      base = v115() < 0xdb ? (base + m.i8(g + 0x7bc)) | 0 : (base + div(m.i8(g + 0x7bc), 2) + 5) | 0;
      both((base + adj) | 0);
      const q = div(Math.imul(rA, 0x14), rB);
      const cap = q < 0x14 ? 0x14 : q;
      let v = m.i32(g + 0x88c);
      if (cap <= v) v = cap;
      both(v);
    } else {
      const f = m.u32(g + 0xcaa);
      if ((f & 0x400000) !== 0) both(0);
      else if ((f & 0x800000) !== 0) both(5);
      else if ((f & 0x1000000) !== 0) both(0xf);
      else if ((f & 0x2000000) !== 0) both(0x14);
      else both(10);
    }

    if (m.i8(g + 0x873) === 0 && (AP.periodMinute(m, mt(), m.i32(mt() + 0xac)) & 0xff) < 0x2e) {
      theirs = ((theirs - 1) | 0) < 1 ? 0 : (theirs - 1) | 0;
    }
    if (((rA + rB) | 0) < 12000) set884(div(Math.imul((0x14 - div((rA + rB) | 0, 0x4b0)) | 0, r884()), 10));
    const d = (rA - rB) | 0;
    const t = (r884() + div(d, 0x2ee)) | 0;
    set884(t);
    const visitors = () => m.i8(team + 0x26) === 0 && m.i8(opp + 0x26) !== 0;
    if (d < 0xfa1) {
      if (visitors()) {
        if (computer()) {
          const low = () => (m.i8(g + 0x7bc) - 0x15) | 0;
          const high = () => (div(m.i8(g + 0x7bc), 2) - 0xf) | 0;
          let e;
          if (v115() < 0xdb) e = low();
          else if (m.i8(g + 0x873) === 0) e = behind() ? low() : high();
          else e = mine < theirs ? low() : high();
          set884((r884() + e) | 0);
        } else {
          set884((t - 0x15 + m.i32(g + 0x88c)) | 0);
        }
      }
    } else {
      const q = div(Math.imul(d, rA), 6400000);
      m.w32(g + 0x89c, q);
      if (m.i8(team + 0x630) !== 0) {
        if (mine < theirs) m.w32(g + 0x89c, div(q, 5));
        else m.w32(g + 0x89c, mine === theirs ? div(q, 3) : div(q, 2));
      }
      const u = (r884() - m.i32(g + 0x89c)) | 0;
      set884(u);
      if (visitors()) set884((u - div(m.i32(g + 0x89c), 3)) | 0);
    }

    const late = () => {
      if (rB > 5000 && (m.i8(team + 0x26) === 0 || rA < div((rB * 2) | 0, 3))) {
        const e = (((theirs - mine) * 2 + 0x1e) - div(rB, 500)) | 0;
        if (e <= r884()) set884(e);
      }
    };
    const strong = () => {
      if (rB > 0x1d4b && ((theirs + 2) | 0) <= mine) {
        const e = (6 - div((rB - 0x1d4c) | 0, 500)) | 0;
        set884(r884() < e ? r884() : e);
      }
    };
    if (m.i8(g + 0x873) === 0) {
      if (theirs <= mine || minute() < 0x3c) {
        const x = m.u32(opp + 0x628);
        if (m.u8(x + 0x11) > 2) {
          let s = (m.u8(x + 0x11) + m.u8(x + 0x12) * 2) >>> 1;
          if (s === 0) s = 1;
          else {
            const y = m.u32(opp + 0x628);
            s = (m.u8(y + 0x11) + m.u8(y + 0x12) * 2) >>> 1;
          }
          const r = div(m.i32(mt() + 0xac), s);
          if (r < 2000) {
            const h = div(r884(), 2), l = (r884() - 5) | 0;
            set884(h <= l ? l : h);
            if (r < ((2000 - div(rA, 10)) | 0)) {
              m.w8(g + 0x880, computer() && (v115() < 0xdd || !behind() || m.i32(g + 0x8cc) < 1) ? 1 : 0);
            }
          }
        }
      }
      if (rB > 7000 && rA <= ((rB - 4000) | 0) && minute() < 0x14) m.w8(g + 0x880, computer() ? 1 : 0);
      const level = mine === theirs;
      const cond = (level && mine < 3 && (m.i8(team + 0x26) !== 0 || r884() > 0xf)) ||
        (mine === ((theirs - 1) | 0) && mine < 4) ||
        (level && r884() > 1 && left() < 10);
      let quiet = !cond;
      if (cond) {
        let lim;
        if (!behind() || rA <= rB) lim = 0x3c;
        else {
          lim = (0x3c - div(d, 0x32)) | 0;
          if (lim < 0) lim = 0;
          else if (lim > 0x3c) lim = 0x3c;
        }
        if (minute() <= lim) quiet = true;
        else {
          if (computer() && ((cnt(team) - cnt(opp) + kc) | 0) <= ((mine - theirs) | 0) &&
              left() < ((0x1e - r884()) | 0)) {
            if (left() < ((0x14 - r884()) | 0) && (v115() < 0xdb || !behind())) m.w8(g + 0x880, 1);
          } else if (level && ((div(rA, 2) + 2000) | 0) <= rB && (d < 0x5dd || rB > 6999)) {
            if (left() < 10) {
              const a = cnt(team), b = cnt(opp);
              if (((a - b) | 0) > 0 && ((Math.imul((b - a) | 0, 0x9c4) + rB) | 0) < rA) m.w8(g + 0x890, computer() ? 1 : 0);
            }
          } else {
            m.w8(g + 0x890, computer() ? 1 : 0);
          }
          if (mine === ((theirs - 1) | 0)) {
            set884(div(Math.imul(((((minute() / 3) >>> 0) - 10) | 0), r884()), 10));
          }
        }
      }
      if (quiet) {
        m.w8(g + 0x890, 0);
        late();
        if (minute() < 0x3c) {
          const dd = (mine - theirs) | 0;
          m.w32(ABS_SCRATCH, dd);
          const a = dd < 1 ? -dd | 0 : dd;
          if (a < 2 && (m.i32(g + 0x88c) < 0x14 || ((rB - rA) | 0) > 1000 || rB > 0x1d4c)) {
            const step = Math.imul(((((minute() / 0xc) >>> 0) - 5) | 0), 10);
            set884((r884() + div(step, m.i8(team + 0x26) !== 0 ? 0x28 : 0x14)) | 0);
          }
        }
        strong();
      }
      let k = ((cnt(opp) - div(d, 0x2ee)) - cnt(team) - 3) | 0;
      if (k < -4) k = -4;
      else if (k > -2) k = -2;
      if (k < ((mine - theirs) | 0)) {
        if (theirs < mine || (mine < theirs && m.u8(g + 0x880) === 0)) set884((r884() + (theirs - mine) * 5) | 0);
      } else {
        const a = rA < 0x3e9 ? 1000 : rA;
        const b = ((rB * 2) | 0) < 0x3e9 ? 1000 : (rB * 2) | 0;
        set884(div(Math.imul(r884(), a), b));
      }
      set884((r884() + (cnt(team) - cnt(opp)) * 10) | 0);
      if ((v115() < 0xdb || !behind() ||
           (m.i32(g + 0x8cc) < -2 && (((mine - theirs) | 0) < -1 || left() > 9))) &&
          m.u8(g + 0x890) === 0 &&
          ((r884() < 1 && rA < 7000) ||
           (left() < ((0xf - r884()) | 0) && (mine === ((theirs + 1) | 0) || (SH.behindOnTie(m, team, 0) & 0xff) !== 0)))) {
        m.w8(g + 0x880, computer() ? 1 : 0);
      }
    } else {
      late();
      strong();
      if (((mine + 3) | 0) < theirs && rA < rB) set884(div(r884(), 2));
      else {
        set884((r884() + (theirs - mine) * 5) | 0);
        m.w32(g + 0x89c, (m.i32(g + 0x89c) + (mine - theirs) * 3) | 0);
      }
    }

    const human = (m.u32(g + 0x878) & 1) !== 0;
    if (human) {
      const f = m.u32(g + 0xcaa);
      let v = r884();
      const clamp = (lo, hi) => { if (v < lo) v = lo; else if (v > hi) v = hi; };
      if ((f & 0x400000) !== 0) clamp(-5, 5);
      else if ((f & 0x800000) !== 0) clamp(0, 10);
      else if ((f & 0x1000000) !== 0) clamp(10, 20);
      else if ((f & 0x2000000) !== 0) clamp(15, 25);
      else clamp(5, 15);
      set884(v);
      if ((f & 0x2000000) !== 0) m.w8(g + 0x890, 1);
      else if ((f & 0x100000) !== 0) m.w8(g + 0x880, 1);
    }
    if (!human && m.i8(g + 0x873) === 0) {
      const diff = (mine - theirs) | 0;
      if ((ahead() && ((kc + 1) | 0) < diff) || (!behind() && kc < diff)) {
        const x = ((mine - div(kc, 2)) - theirs) | 0;
        if (((r884() + 5) | 0) < ((Math.imul(x, x) - 10 + m.i8(g + 0x7cd)) | 0)) m.w8(g + 0x880, 1);
      }
    }
    const v = r884();
    if (v < 1) { set884(1); return; }
    set884(v > 0x14 ? 0x14 : v);
  }

  const api = { update };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMMentality = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
