// MATCH::start and what it calls: the state a MATCH reaches before its first
// step. Ported from cm0304.exe 4.1.5 (Chinese edition, the target); 4.1.0
// partners follow in brackets where known. Plan phase P1, stream B; checked
// as a whole by tools/match-oracle/kickoff_compare.py (stage start).
//
// Scope: everything MATCH::start(0, 0) runs on a MATCH built from a kick-off
// archive. At that point the match tick (MATCH+0xb0) is 0 and MATCH+4 is 0
// until start's last write, so a few branches of the shared helpers cannot
// run yet (marked "not reached at kick-off"); they throw instead of guessing.
// Calls into the game database (kit colours) go through `input`.
(function (root) {
  'use strict';
  const req = typeof require === 'function' ? require : null;
  const C = req ? req('./cint.js') : root.CInt;
  const R = req ? req('./random.js') : root.CMRandom;
  const E = req ? req('./constants.js') : root.CMConstants;
  const B = req ? req('./build.js') : root.CMBuild;
  const P = req ? req('./person.js') : root.CMPerson;
  const K = req ? req('./kickoff.js') : root.CMKickoff;
  const BALL = req ? req('./ball.js') : root.CMBall;
  const MV = req ? req('./movement.js') : root.CMMove;
  const U = req ? req('./unpack.js') : root.CMUnpack;
  // outer-match.js depends (through outer-late.js and others) on this file,
  // so it is looked up when first needed rather than at load time.
  const outerMatch = () => (req ? req('./outer-match.js') : root.CMOuterMatch);

  const div = (a, b) => C.div(a, b);
  const abs = v => (v < 1 ? -v : v) | 0;
  const F64 = new DataView(new ArrayBuffer(8));
  function f64(m, a) {
    F64.setUint32(0, m.u32(a), true);
    F64.setUint32(4, m.u32(a + 4), true);
    return F64.getFloat64(0, true);
  }

  class NotReached extends Error {}
  class Stop extends Error {}       // a checkpoint label reached (tests only)
  let stopAt = null;
  const checkpoint = label => { if (stopAt === label) throw new Stop(label); };
  const notReached = what => { throw new NotReached(`${what}: not reached at kick-off (not ported)`); };

  // ---- STRINGs on start's stack (pool bytes only) ---------------------------
  //
  // MATCH::start builds eight debug STRINGs on its stack from fixed texts and
  // destroys each at once (0097cd70, the empty hook 009c58d0 taking a copy
  // that holds no node, 0097acb0), with +8 set or not; MATCH_TEAM's
  // setup_for_kickoff keeps a TACTICS on its stack (constructor 008beab0,
  // destructor 004014b0) whose three name STRINGs start on the empty text
  // and are set by 00977690 (it trims spaces; the fixed text has none, so it
  // ends as 0097cbb0, setText, does) and 0097cef0 twice. None of this
  // reaches the engine state; it moves the STRING pools (world memory: the
  // small pool's slot text, in-use bytes and tidy order), so a whole-state
  // comparison from a kick-off world (src/io/quick-run.js) sees it. The
  // kick-off comparisons (kickoff_compare.py, match-world.js Linker) count
  // that memory as the database's and do not.
  // The STRING objects live in a frame of this module (the stack is not
  // engine memory); every other access goes to m itself, so allocations
  // share m's heap. A world without pools (EMPTY not made: the original
  // makes them on first use, 009c6b20, not ported) is left as it is.
  const SA = () => (req ? req('./string-alloc.js') : root.CMStringAlloc);
  const SP = () => (req ? req('./string-pool.js') : root.CMStringPool);
  const EMPTY_TEXT = 0x00eedc64;
  const FRAME = 0xfffff000, FRAME_SIZE = 0x40;
  const T_NAMES = 0x00c41aa4, T_NAME2 = 0x00c41aa0, T_NAME3 = 0x00ab6849;   // 008beb4b, 008beb5c, 008beb68
  function stackView(m) {
    const b = new DataView(new ArrayBuffer(FRAME_SIZE));
    const at = a => { const o = ((a >>> 0) - FRAME) >>> 0; return o < FRAME_SIZE ? o : -1; };
    const own = {
      u8: a => { const o = at(a); return o < 0 ? m.u8(a) : b.getUint8(o); },
      u16: a => { const o = at(a); return o < 0 ? m.u16(a) : b.getUint16(o, true); },
      u32: a => { const o = at(a); return o < 0 ? m.u32(a) : b.getUint32(o, true); },
      i8: a => { const o = at(a); return o < 0 ? m.i8(a) : b.getInt8(o); },
      i16: a => { const o = at(a); return o < 0 ? m.i16(a) : b.getInt16(o, true); },
      i32: a => { const o = at(a); return o < 0 ? m.i32(a) : b.getInt32(o, true); },
      w8: (a, v) => { const o = at(a); if (o < 0) m.w8(a, v); else b.setUint8(o, v & 0xff); },
      w16: (a, v) => { const o = at(a); if (o < 0) m.w16(a, v); else b.setUint16(o, v & 0xffff, true); },
      w32: (a, v) => { const o = at(a); if (o < 0) m.w32(a, v); else b.setUint32(o, v >>> 0, true); },
    };
    return new Proxy(m, {
      get: (t, k) => (k in own ? own[k] : (typeof t[k] === 'function' ? t[k].bind(t) : t[k])),
      set: (t, k, v) => { t[k] = v; return true; },
    });
  }
  // one debug STRING of 008e01d0 (text at `text`): built and destroyed
  function debugNote(m, text) {
    if (m.u32(EMPTY_TEXT) === 0) return;
    const f = stackView(m);
    SA().construct(f, FRAME, text);
    SP().destroy(f, FRAME);
  }
  // the stack TACTICS of 009640e0: its three names, made (008beab0) ...
  function tacticsNames(m) {
    if (m.u32(EMPTY_TEXT) === 0) return null;
    const f = stackView(m), T = FRAME + 0x10;
    for (const o of [6, 0x12, 0x1e]) { SA().initEmpty(f, T + o + 4); f.w32(T + o, 0x00ab53f8); f.w32(T + o + 8, 0); }
    SA().setText(f, T + 6, T_NAMES);
    SA().setText(f, T + 0x12, T_NAME2);
    SA().setText(f, T + 0x1e, T_NAME3);
    return () => { for (const o of [0x1e, 0x12, 6]) SP().destroy(f, T + o); };   // ... and dropped (004014b0)
  }

  // Image globals written here
  const G = {
    TABLES_PENDING: 0x00d2ab1e,   // byte: the .mdt tables still to load (start loads them once)
    ROLE_SCRATCH: 0x00eecbd0,     // static PLAYER_TACTICS of 00910860 (role record copy)
    ROLE_SCRATCH_INIT: 0x00eecc24,  // its first-use flag (bit 0)
    ROLE_SCRATCH_ATEXIT: 0x00ab2600,
    T_A: 0x00ea5a88, T_B: 0x00dc4580,   // cleared by start
    TMP_D: 0x00ea5a8c,            // scratch differences (written, never read across calls)
    TMP_W: 0x00dbf11c,            // scratch weight
    STEP_ARRAY_VT: 0x00be8d68,    // T_STEP_ARRAY_JJ_0DOI (the random logger, +0x427a8)
  };

  // ---- the match RANDOM and its logger --------------------------------------

  // random_below on MATCH+0x427b8, then the logger (+0x427a8, if any) gets
  // `logged` (the value or a value derived from it, as each call site does).
  function draw(m, match, n, logged = v => v) {
    const v = R.randomBelow(m, match + R.MATCH_RANDOM, n);
    logPush(m, match, logged(v));
    return v;
  }
  // T_STEP_ARRAY_JJ_0DOI vf1 (0052b900, append): +4 storage, +8 count, +0xc
  // capacity, grown by 1000 entries through realloc when full. The logger
  // keeps every logged random value (for a network peer).
  function stepArrayAppend(m, a, v) {
    if (m.i32(a + 8) === m.i32(a + 0xc)) {
      const cap = (m.i32(a + 0xc) + 1000) | 0;
      m.w32(a + 0xc, cap);
      m.w32(a + 4, m.realloc(m.u32(a + 4), Math.imul(cap, 4)));
    }
    m.w32(m.u32(a + 4) + 4 * m.i32(a + 8), v);
    m.w32(a + 8, (m.i32(a + 8) + 1) | 0);
  }
  function logPush(m, match, v) {
    const log = m.u32(match + R.MATCH_RANDOM_LOG);
    if (log !== 0) stepArrayAppend(m, log, v);
  }

  // ---- small helpers ----------------------------------------------------------

  // 0095cf10: a player's position flag (+0x882) has a wing bit (0x700) and `bit`.
  const posFlag = (m, p, bit) => ((m.u16(p + 0x882) & 0x700) !== 0 && (m.u16(p + 0x882) & bit) !== 0 ? 1 : 0);
  // 008f3e90: +0x882 has 0x40, a wing bit (0x700) and `bit`.
  const posFlag40 = (m, p, bit) => {
    const u = m.u16(p + 0x882);
    return (u & 0x40) !== 0 && (u & 0x700) !== 0 && (u & bit) !== 0 ? 1 : 0;
  };
  // 0095e5a0: MATCH_TEAM random value in [lo, hi) (bounds ordered), logged.
  function teamRange(m, team, lo, hi) {
    if (hi < lo) { const t = hi; hi = lo; lo = t; }
    const match = m.u32(team + 0x62c);
    const v = R.randomBelow(m, match + R.MATCH_RANDOM, (hi - lo) | 0);
    logPush(m, match, (v + lo) | 0);
    return (v + lo) | 0;
  }

  // ---- the stadium -----------------------------------------------------------

  // 009657b0 / 009656f0 MATCH_STADIUM::set_weather_flags (stadium = MATCH+0x7c)
  function stadiumSetup(m, st, match) {
    m.w32(st + 0x34, match);
    m.w16(st + 0x1e, 0);
    if (m.u8(st + 0x1c) !== 0) return;
    const w = m.i8(match + 0x59), t = () => m.i8(match + 0x5a);
    let f = 0;
    if (w === 5) f = 8;
    else if (w >= 3 && w <= 6 && t() >= 1) f = 1;
    else if (w >= 1 && w <= 6) f = 2;
    else if (w > 7 && w < 10) f = m.u8(st + 0x1d) !== 0 ? 2 : 0x20;
    m.w16(st + 0x1e, f);
    const c = t();
    if (c > 0 || m.u8(st + 0x1d) !== 0) {
      if (m.i8(match + 0x59) === 0 && c > 0x18) {
        m.w8(st + 0x1e, m.u8(st + 0x1e) | (c < 0x1f ? 4 : 0x40));
        return;
      }
      if (c !== 1) {
        if (m.i8(match + 0x59) !== 0 || c < 5) return;
        m.w16(st + 0x1e, m.u16(st + 0x1e) | (c !== 6 ? 4 : 0x40));
        return;
      }
    }
    m.w8(st + 0x1e, m.u8(st + 0x1e) | 0x10);
  }

  // ---- people placed by start -----------------------------------------------

  // 00972800: a linesman (MATCH+0x80/+0x84) at (x, y), heading 90.
  function officialSetup(m, p, match, x, y) {
    P.initForMatch(m, p, match);
    m.w32(p + 0x48, x); m.w32(p + 0x1c, x);
    m.w8(p + 0x10, 5);
    m.w32(p + 0x4c, y); m.w32(p + 0x20, y);
    P.placeAt(m, p, x, y, 0x5a);
  }

  // 00973f60: the team's MATCH_PERSON (team+0x448) at the side of the pitch.
  function benchSetup(m, p, match, home) {
    P.initForMatch(m, p, match);
    const mt = m.u32(p + 0x68);
    m.w8(p + 0x10, 0);
    if (!home) { m.w32(p + 0x6c, m.u32(mt + 0x8c)); m.w32(p + 0x70, m.u32(mt + 0x88)); m.w8(p + 0x74, 1); }
    else { m.w32(p + 0x6c, m.u32(mt + 0x88)); m.w32(p + 0x70, m.u32(mt + 0x8c)); m.w8(p + 0x74, 0); }
    const y = m.u32(m.u32(mt + 0x7c) + 0x14);
    m.w32(p + 0x20, y); m.w32(p + 0x4c, y);
    m.w32(p + 0x48, -20); m.w32(p + 0x1c, -20);
    P.placeAt(m, p, -20, y, 0x5a);
  }

  // ---- the manager ------------------------------------------------------------

  // 008bce00: a grid row for position flags `u` in a line of `n` players.
  function lineSlot(u, n) {
    if (u & 1) return 2;
    if ((u << 24 >> 24) < 0) return 0;
    if (u & 0x100) return 1;
    if (u & 0x200) return n === 7 ? 3 : 2;
    if ((u & 0x400) === 0) return n === 7 ? 6 : (n === 5 ? 4 : 3);
    return n === 7 ? 5 : (n === 5 ? 3 : 2);
  }
  // the line index of position flags (0 keeper .. 6)
  function lineOf(u) {
    if (u & 1) return 0;
    if (u & 2) return 1;
    if (u & 4) return 2;
    if (u & 8) return 3;
    if (u & 0x10) return 4;
    return 6 - ((u & 0x20) !== 0 ? 1 : 0);
  }

  // 008c0990: the TACTICS' formation grid (manager+0x8f0). Tactics older
  // than version 10 first get default role flags (008c0880 not ported:
  // every archive seen so far carries version 10).
  function formationGrid(m, t) {
    if (m.i8(t + 0x2f) < 10) notReached('TACTICS +0x2f < 10 (old tactics, 008c0880)');
    const ver = m.u16(t + 4);
    for (let phase = 0; phase < 2; phase++) {
      const count = [0, 0, 0, 0, 0, 0, 0, 0], wide = [0, 0, 0, 0, 0, 0, 0, 0];
      const flags = [];
      for (let i = 0; i < 11; i++) {
        const e = t + 0x30 + 0x52 * i;
        const a = m.u16(e + 0x38), b = m.u16(e + 0x36);   // +0x66/+0x68 of the grid base: entry +0x36/+0x38
        let u;
        const choose = () => {
          if (b === 0 || b === m.u16(e + 0x34)) return m.u16(e + 0x34);
          const lb = lineOf(b), lm = lineOf(m.u16(e + 0x34));
          // phase 0 takes the second position when it is no higher up the
          // pitch, phase 1 when it is higher
          return phase === 0 ? (lb <= lm ? b : m.u16(e + 0x34)) : (lm < lb ? b : m.u16(e + 0x34));
        };
        if (a === 0) u = choose();
        else if (phase === 0 ? m.u8(e + 0x3a) !== 0 : m.u8(e + 0x3a) === 0) u = choose();
        else u = a;
        flags.push(u);
        count[lineOf(u)]++;
        if (u & 0x200) { wide[lineOf(u)] = 1; if (u & 2) wide[2] = 1; }
      }
      for (let k = 0; k < 7; k++) count[k] = (k === 0 || wide[k]) ? (count[k] === 3 ? 7 : 5) : 4;
      for (let i = 0; i < 11; i++) {
        const u = flags[i];
        if (u & 1) {
          for (let row = 0x34; row < 0x4c; row += 8) {
            for (let c = 0; c < 0x18; c += 6) {
              const a = t + 0x30 + 0x52 * i + 4 + 0x18 * phase + ((row - 0x34) >> 3) * 8 + (c / 6) * 2;
              const keep = phase === 0 || c === 0;
              m.w8(a, keep ? 0x3c : row); m.w8(a + 1, keep ? 0 : c);
            }
          }
          continue;
        }
        const n = count[lineOf(u)];
        let across, base = 0;
        const span = (u & 4) ? 0x46 : 0x3c;
        if (phase === 0) {
          across = div(Math.imul(lineSlot(u, n), span), n - 1);
          base = div(0x78 - span, 2) + across;
        } else {
          across = div(Math.imul(lineSlot(u, n), 0x5a), n - 1);
        }
        const depth = div(Math.imul(lineOf(u), 0x4b), 7);
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 4; c++) {
            let x, y;
            if (phase === 0) {
              if (c === 0 && r === 1 && (u & 6) !== 0) {
                x = div(div(div(base, 2) + div(div(0x78 - span, 2) + across, 2), 2) + 0x1e, 2) + 0x1e;
                y = depth - 0x1e;
              } else {
                x = div(div(Math.imul(0x78 - span, r), 2) + across, 2) + div(base, 2);
                y = div(Math.imul(c, 0x2d), 2) - 0x1e + depth;
              }
            } else if (ver < 0xd2 || c !== 3 || (u & 0x70) === 0) {
              x = div(Math.imul(r, 0x1e), 2) + across;
              y = div(Math.imul(c, 0x2d), 2) + depth;
            } else {
              let v = div(Math.imul(r, 0x1e), 2) + across;
              if (ver < 0xd4) v = div(v, 2) + 0x1e;
              x = div(v, 2) + 0x1e;
              y = depth + 0x43;
            }
            x = x < 10 ? 10 : x > 0x6e ? 0x6e : x;
            y = y < 3 ? 3 : y > 0x75 ? 0x75 : y;
            if ((u & 6) !== 0 && phase === 0 && y > 0x38) y = 0x39;
            if ((u & 0x40) !== 0 && y < 0x3c) y = 0x3b;
            const a = t + 0x34 + 2 * (i * 0x29 + phase * 0xc + r * 4 + c);
            m.w8(a, x); m.w8(a + 1, y);
          }
        }
      }
    }
  }

  // 009664c0: the manager's two adjustments by nation (own team +0x634)
  // and competition kind (+0x638).
  function managerNationAdjust(m, mg) {
    m.w32(mg + 0x894, 0); m.w32(mg + 0x898, 0);
    const team = m.u32(mg + 0x6c), ver = m.u16(m.u32(mg + 0x68) + 6);
    const nation = m.i32(team + 0x634);
    const both = v => { m.w32(mg + 0x894, v); m.w32(mg + 0x898, v); };
    if (nation === 0x673) {
      if (ver < 0xd1) { both(10); return; }
    } else if (nation !== 0x308 || ver > 0xd0) {
      switch (m.i32(team + 0x638)) {
        case 1: case 4: case 7: case 0xc: m.w32(mg + 0x894, 10); m.w32(mg + 0x898, 5); return;
        case 2: case 3: case 6: both(3); return;
        case 8: break;
        case 10: case 0xb: m.w32(mg + 0x898, -2); return;
        case 0xd: if (ver < 0xd1) m.w32(mg + 0x894, 5); m.w32(mg + 0x898, 5); return;
        case 0xe: m.w32(mg + 0x898, -5); return;
        default: return;
      }
    }
    both(5);
  }

  // 008bfb50: index of `value` in role list `k` (0..7) of a TACTIC_ROLES
  // (the manager's at +0xcb8); 0xffff when absent or for a bad k.
  function roleIndex(m, roles, k, value) {
    k = C.i8(k);
    if (k < 0 || k > 7) return 0xffff;
    const l = roles + k * 0xc;
    for (let i = 0; C.i16(i) < m.i16(l + 0xc); i++) {
      if (m.i32(m.u32(l + 8) + 4 * i) === value) return i & 0xffff;
    }
    return 0xffff;
  }

  // 00967290: the captain (manager+0x8e4, best +0x814 among the first 11,
  // or among the players on the pitch once the match runs) and +0x8e8.
  function chooseCaptain(m, mg) {
    const team = m.u32(mg + 0x6c), match = m.u32(mg + 0x68);
    m.w32(mg + 0x8e8, 0);
    m.w8(mg + 0x8e4, 0xff);
    let best = 0;
    for (let i = 0; i < m.i8(team + 0x564); i++) {
      const p = m.u32(team + 0x44c + 4 * i);
      const counts = m.u8(match + 4) === 0 ? i < 11 : m.u8(p + 0x8a6) === 1;
      if (!counts) continue;
      m.w32(mg + 0x8e8, (m.i32(mg + 0x8e8) + m.i32(p + 0xbfc)) | 0);
      let v = m.i32(p + 0x814);
      if (m.u16(match + 6) > 0xdb && m.u32(p + 0x788) !== 0 && (m.u8(mg + 0x878) & 3) !== 0) {
        const s = C.i16(roleIndex(m, mg + 0xcb8, 7, m.i32(m.u32(p + 0x788) + 8)));
        if (s > -1) v = (v + Math.imul(10 - s, 10000000)) | 0;
      }
      if (m.i8(mg + 0x8e4) === -1 || best < v) { m.w8(mg + 0x8e4, i); best = v; }
    }
    const cap = m.u32(team + 0x44c + 4 * m.i8(mg + 0x8e4));
    m.w32(mg + 0x8e8, div((m.i32(mg + 0x8e8) - m.i32(cap + 0xbfc)) | 0, 10));
  }

  // 0096a6f0: the manager (team+0x444) before kick-off.
  function managerSetup(m, mg, match, home, input) {
    let mood = m.i8(mg + 0x7bc);
    m.w16(mg + 0x8f4, m.u16(m.u32(mg + 0x68) + 6));
    formationGrid(m, mg + 0x8f0);
    for (const o of [0xd34, 0xd44, 0xd38, 0xd3c, 0xd40]) m.w32(mg + o, 0);
    m.w8(mg + 0x873, 1);
    P.initForMatch(m, mg, match);
    const mt = m.u32(mg + 0x68);
    if (!home) { m.w32(mg + 0x6c, m.u32(mt + 0x8c)); m.w32(mg + 0x70, m.u32(mt + 0x88)); m.w8(mg + 0x74, 1); }
    else { m.w32(mg + 0x6c, m.u32(mt + 0x88)); m.w32(mg + 0x70, m.u32(mt + 0x8c)); m.w8(mg + 0x74, 0); }
    const y = m.u32(m.u32(mt + 0x7c) + 0x14);
    m.w32(mg + 0x4c, y);
    m.w32(mg + 0x48, -20);
    P.placeAt(m, mg, -20, y, 0x5a);
    m.w8(mg + 0x10, 3);
    m.w8(mg + 0xd49, 0);
    m.w8(mg + 0xd48, competitionKind(m.u8(m.u32(mg + 0x68) + 0x30)));
    const own = m.u32(mg + 0x6c), opp = m.u32(mg + 0x70);
    let d = (m.i16(own + 0x24) - m.i16(opp + 0x24)) | 0;
    m.w32(G.TMP_W, d);
    if (m.u8(own + 0x26) !== 0) {
      let lo = d > 999 ? d : 1000;
      let add = div(m.i16(own + 0x24) + m.i16(opp + 0x24), 5);
      if (lo < add) add = d > 999 ? d : 1000;
      d = (d + add) | 0;
      m.w32(G.TMP_W, d);
    }
    let rank = div((d + (d < 1 ? -500 : 500)) | 0, 1000);
    m.w32(mg + 0x8d0, rank);
    if (rank < 0) {
      const a = m.i8(own + 0x43d);
      if (a !== -1 && a - rank <= m.i8(opp + 0x43d) + 3) {
        // two steps closer to level, but not past it
        const r2 = (rank + 2) | 0, c = r2 > 0 ? 0 : r2;
        if (rank <= c) rank = c;
        m.w32(mg + 0x8d0, rank);
      }
    }
    if (m.u8(own + 0x26) !== 0 && m.i32(opp + 0x634) !== m.i32(own + 0x634)) m.w32(mg + 0x8d0, m.i32(mg + 0x8d0) + 1);
    let v = m.i32(mg + 0x8d0);
    const hi = m.u16(m.u32(mg + 0x68) + 6) < 0xdb || m.u8(own + 0x26) !== 0 ? 3 : 1;
    v = v < -3 ? -3 : v > hi ? hi : v;
    m.w32(mg + 0x8d0, v); m.w32(mg + 0x8cc, v);
    m.w32(mg + 0x8d8, 0);
    managerNationAdjust(m, mg);
    m.w32(mg + 0x8a0, m.i8(mg + 0x7bf));
    m.w32(mg + 0x888, m.u32(mg + 0x884));
    m.w8(mg + 0x890, 0); m.w8(mg + 0x880, 0); m.w8(mg + 0x8a8, 0); m.w8(mg + 0x891, 0);
    m.w32(mg + 0x8ec, 0);
    m.w32(mg + 0x8c0, 2); m.w32(mg + 0x8bc, 2); m.w32(mg + 0x8b4, 2); m.w32(mg + 0x8ac, 2);
    m.w32(mg + 0x8b8, 1); m.w32(mg + 0x8b0, 1);
    m.w32(mg + 0x8c4, 0); m.w32(mg + 0x8c8, 0); m.w32(mg + 0xd68, 0);
    chooseCaptain(m, mg);
    for (const o of [0x804, 0x7fc, 0x800, 0x8e0, 0x8dc, 0xd64, 0xd60, 0xd5c, 0xd58, 0xd54, 0xd50]) m.w32(mg + o, 0);
    m.w32(mg + 0x808, m.u32(mg + 0x808) | 1);
    const ts = (m.u32(m.u32(mg + 0x68) + 0x90) + 0x5a0 + Math.imul(m.i8(mg + 0x74), 0x688)) >>> 0;
    m.w32(mg + 0xd6c, ts);
    m.w32(ts + 0xbc, m.u32(mg + 0x788) === 0 ? -1 : m.u32(m.u32(mg + 0x788) + 8));
    m.w8(m.u32(mg + 0xd6c) + 0x88, m.u8(mg + 0x8e4));
    m.w32(mg + 0x868, 0x1010101); m.w32(mg + 0x86c, 0x1010101); m.w16(mg + 0x870, 0x101); m.w8(mg + 0x872, 1);
    m.w32(mg + 0xd30, m.u32(mg + 0xd2c));
    m.w32(mg + 0x8d4, 0);
    if (m.u8(m.u32(mg + 0x68) + 8) === 0) managerBias(m, mg, mood);
    const mt2 = m.u32(mg + 0x68);
    let base = m.u8(mt2 + 0x94) !== 0 ? -50 : 0;
    base = (base - m.i8(m.u32(mg + 0x70) + 0x2c)) | 0;
    m.w32(mg + 0x77c, base);
    m.w32(mg + 0x77c, (m.i32(mg + 0x77c) + P.teamRelation(m, m.u32(mg + 0x70), mg, 2) + P.teamRelation(m, m.u32(mg + 0x70), mg, 1)) | 0);
    base = m.u8(mt2 + 0x94) !== 0 ? 50 : 0;
    m.w32(mg + 0x780, (m.i8(m.u32(mg + 0x6c) + 0x2c) + base) | 0);
    const rel = P.teamRelation(m, m.u32(mg + 0x6c), mg, 2) + P.teamRelation(m, m.u32(mg + 0x6c), mg, 1);
    m.w32(mg + 0x780, (m.i32(mg + 0x780) + rel - 0x14 + Math.imul(m.i32(mg + 0x884), 2)) | 0);
    m.w8(mg + 0x873, 0);
  }

  // 007b2120 (world code): the kind of competition for a type byte.
  function competitionKind(t) {
    switch (t) {
      case 0: case 1: case 2: case 3: case 4: case 5: case 6: case 7: case 8:
      case 10: case 0xb: case 0xc: case 0xd: case 0xe: case 0xf: case 0x16: return 3;
      case 9: return 7;
      case 0x12: return 0xc;
      case 0x13: return 0;
      case 0x15: return 4;
      default: return 5;
    }
  }

  // The attacking bias +0x8d4 (part of 0096a6f0), from the manager's mood
  // byte (+0x7bc) and the two teams' records (+0x41c..+0x434).
  function managerBias(m, mg, mood) {
    const own = m.u32(mg + 0x6c), opp = m.u32(mg + 0x70);
    if (m.u8(own + 0x26) === 0) {
      if (m.u8(opp + 0x26) !== 0) {
        const h = div(mood, 2);
        mood = mood - 5 <= h ? h : mood - 5;
      }
    } else if (m.u8(opp + 0x26) === 0) mood = mood + 5;
    const inv = (() => { const v = 0x15 - mood; return v < 1 ? 1 : v < 0x15 ? v : 0x14; })();
    const add = v => m.w32(mg + 0x8d4, (m.i32(mg + 0x8d4) + v) | 0);
    const cap10 = v => (v > 10 ? 10 : v);
    let a = m.i32(own + 0x424);
    if (a !== 0) {
      if (mood >= 0xf) m.w32(mg + 0x8d4, cap10(div(Math.imul(a + m.i32(own + 0x41c) * 2, mood - 0xe), 10)));
      else if (inv >= 0xf) m.w32(mg + 0x8d4, -cap10(div(Math.imul(a + m.i32(own + 0x41c) * 2, inv - 0xe), 10)));
    }
    a = m.i32(own + 0x428);
    if (a !== 0) {
      if (mood >= 0xf) add(cap10(div(Math.imul(a + m.i32(own + 0x420) * 2, mood - 0xe), 10)));
      else if (inv >= 0xf) {
        const q = m.i32(own + 0x420), dvs = q < 2 ? 1 : q;
        const t = Math.imul(inv - 0xe, a);
        add(-(div(t, dvs) < 0xb ? div(t, dvs) : 10));
      }
    }
    if (m.i32(own + 0x42c) < 0x96 && mood > 5) add(div(Math.imul(0x96 - m.i32(own + 0x42c), mood - 5), 100));
    a = m.i32(own + 0x430);
    if (a > 0x96) {
      if (inv >= 6) add(div(Math.imul(a - 0x96, inv - 5), -100));
      else if (mood > 0x13) add(div(a - 0x96, 0x32));
    }
    const ca = m.i8(own + 0x434), cb = m.i8(opp + 0x434);
    if (cb < ca) add(div(Math.imul(ca - cb, mood), 20));
    else add(div(Math.imul(cb - ca, inv), -20));
    if (m.i32(opp + 0x424) !== 0 && mood > 5) add(cap10(div(Math.imul(m.i32(opp + 0x424) + m.i32(opp + 0x41c) * 2, mood), 10)));
    if (m.i32(opp + 0x428) !== 0 && inv > 5) add(-cap10(div(Math.imul(m.i32(opp + 0x428) + m.i32(opp + 0x420) * 2, inv), 10)));
    if (m.i32(opp + 0x42c) < 0x96 && mood > 5) add(div(Math.imul(0x96 - m.i32(opp + 0x42c), mood - 5), 100));
    if (m.i32(opp + 0x42c) > 0x96 && inv > 5) add(div(Math.imul(m.i32(opp + 0x42c) - 0x96, inv - 5), -100));
    if (m.i32(opp + 0x430) < 0x96 && mood > 10) add(div(Math.imul(0x96 - m.i32(opp + 0x430), mood - 10), 100));
    if (m.i32(opp + 0x430) > 0x96 && mood > 0xe) add(div(Math.imul(m.i32(opp + 0x430) - 0x96, mood - 0xe), 100));
    const v = m.i32(mg + 0x8d4);
    m.w32(mg + 0x8d4, v < -0x14 ? -0x14 : v > 0x14 ? 0x14 : v);
  }

  // ---- placing the players --------------------------------------------------

  // 008f7170: face the player at (x, y) towards the goal centre line.
  // `turn` (a byte) adds three times the 16-bit difference +0xc50 - +0xc4c
  // to the heading, brought back into 0..359 once. `snap` (a byte) makes
  // the player stand there from this tick: +0x24 / +0x34 the tick, the
  // position moved back by the heading's ball-at-feet offset (+0x48 / +0x4c
  // and +0x38 / +0x3c), the heading in +0x42, and the first history record
  // rewritten to match (x, y, heading, +0xc set to 1).
  const FEET = 0x00dbf120;           // per heading: x, y offsets, 0x3c bytes a heading
  function faceGoal(m, p, x, y, snap, turn) {
    const side = m.u8(p + 0x5b) === 0 ? 0 : m.i32(p + 0x78);
    m.w16(p + 0x50, P.angleTo(m, x, y, m.i32(p + 0x80), side));
    if ((turn & 0xff) !== 0) {
      const d = (m.u16(p + 0xc50) - m.u16(p + 0xc4c)) & 0xffff;
      m.w16(p + 0x50, m.u16(p + 0x50) + Math.imul(d, 3));
      const h = m.i16(p + 0x50);
      if (h < 0) m.w16(p + 0x50, h + 0x168);
      else if (h > 0x167) m.w16(p + 0x50, h - 0x168);
    }
    if ((snap & 0xff) !== 0) {
      const row = Math.imul(m.i16(p + 0x50), 0x3c);
      const now = m.i32(m.u32(p + 0x68) + 0xb0);
      m.w32(p + 0x34, now);
      m.w32(p + 0x24, now);
      const dx = m.i32((FEET + row) >>> 0);
      const nx = (m.i32(p + 0x48) - dx) | 0;
      m.w32(p + 0x38, nx);
      m.w32(p + 0x48, nx);
      m.w32(m.u32(p + 0x14), nx);
      const row2 = Math.imul(m.i16(p + 0x50), 0x3c);
      const ny = (m.i32(p + 0x4c) - m.i32((FEET + 4 + row2) >>> 0)) | 0;
      m.w32(p + 0x3c, ny);
      m.w32(p + 0x4c, ny);
      m.w32(m.u32(p + 0x14) + 4, ny);
      const h = m.u16(p + 0x50);
      m.w16(p + 0x42, h);
      m.w16(m.u32(p + 0x14) + 0x10, h);
      m.w32(m.u32(p + 0x14) + 0xc, 1);
    }
  }

  // 00911410 / 0090f700: place, then read the position back from the history.
  function placeAndRead(m, p, x, y, heading) {
    P.placeAt(m, p, x, y, heading);
    if (m.u32(p + 0x14) === 0) return;
    const v = MV.positionValues(m, p, m.i32(m.u32(p + 0x68) + 0xb0));
    m.w32(p + 0x48, v.x); m.w32(p + 0x4c, v.y);
    m.w16(p + 0x50, v.h); m.w32(p + 0x54, v.a); m.w32(p + 0xb8, v.c);
    if (m.u8(m.u32(p + 0x68) + 4) !== 0) notReached('0090f700 while the match runs');
  }

  // 008f6b80: (x, y) in the box ahead of the player's own end.
  function inBox(m, p, x, y) {
    const match = m.u32(p + 0x68);
    let far;
    if ((((~(m.u32(match + 0x6c8) >>> 0x11)) >>> 0) & 1) === 0) far = m.u32(match + 0x5ebc) !== m.u32(p + 0x6c);
    else far = m.u8(match + 0x4268c) !== 0;
    if (far) { if (y <= m.i32(p + 0x78) - 0xb4) return 0; } else if (y > 0xb3) return 0;
    return m.i32(p + 0x80) - 0xdc < x && x < m.i32(p + 0x80) + 0xdc ? 1 : 0;
  }
  const notInOwnBox = (m, p) => (inBox(m, p, m.i32(p + 0x48), m.u8(p + 0x5b) === 0 ? m.i32(p + 0x78) : 0) ? 0 : 1);
  // 009050f0 / 00905130: on the left (right) of the goal line and outside the box.
  function sideOutside(m, p, left) {
    const s = m.u8(p + 0x5b), x = m.i32(p + 0x48), c = m.i32(p + 0x80);
    const onSide = s === 0 ? (left ? x > c : x < c) : (left ? x < c : x > c);
    if (!onSide) return 0;
    return inBox(m, p, x, s === 0 ? m.i32(p + 0x78) : 0) ? 0 : 1;
  }

  // 00910860: where a player stands in the formation for the ball at
  // (bx, by): from the role record of the manager's tactics, interpolated
  // on the 3 x 4 grid. `kickoff` (param 6) picks the kick-off grid.
  function formationPoint(m, p, bx, by, kickoff, own) {
    const out = { x: 0, y: 0 };
    const setx = v => { out.x = v | 0; }, sety = v => { out.y = v | 0; };
    if ((m.u8(G.ROLE_SCRATCH_INIT) & 1) === 0) {
      m.w32(G.ROLE_SCRATCH_INIT, m.u32(G.ROLE_SCRATCH_INIT) | 1);
      U.playerTacticsCtor(m, G.ROLE_SCRATCH);
      atexit(m, G.ROLE_SCRATCH_ATEXIT);
    }
    const match = m.u32(p + 0x68);
    let ax, ay;
    if (m.u8(p + 0x5b) === 0) { ax = (m.i32(p + 0x7c) - bx + 1) | 0; ay = (m.i32(p + 0x78) - by + 1) | 0; }
    else { ax = bx; ay = by; }
    let gx = div(Math.imul(div(m.i32(p + 0x7c), 100) + ax, 0x1e), m.i32(p + 0x7c) + 1);
    const gy0 = div(Math.imul(div(m.i32(p + 0x78), 100) + ay, 0x28), m.i32(p + 0x78) + 1);
    let gy = gy0;
    if (m.i32(match + 0xb0) !== 0) notReached('00910860 while the match runs');
    gx = gx < 0 ? 0 : gx > 0x14 ? 0x14 : gx;
    if (m.u8(match + 0x1fc) === 0 || kickoff) gy = gy < 0 ? 0 : gy > 0x1e ? 0x1e : gy;
    else gy = gy < 10 ? 10 : gy > 0x14 ? 0x14 : gy;
    if (gy < gy0 - 10) gy = gy0 - 10; else if (gy0 + 10 < gy) gy = gy0 + 10;
    let role;
    const mark = m.u32(p + 0x890);
    if (mark === 0 || own) role = m.u8(p + 0x831);
    else {
      const s = m.i8(mark + 0x8a6);
      if (s === 1 || s === 4 || s === 7) role = m.u8(mark + 0x831);
      else notReached('00910860 with a marking target off the pitch (008f66f0 / 0090f140)');
    }
    roleRecord(m, p, role, G.ROLE_SCRATCH);
    const S = G.ROLE_SCRATCH;
    const kx = gx - 5 > 0 ? gx - 5 : 0, fx = 10 - kx % 10, ix = div(kx, 10);
    const cx = ix + 1 < 0 ? 0 : ix + 1 < 3 ? ix + 1 : 2;
    const ky = gy - 5 > 0 ? gy - 5 : 0, fy = 10 - ky % 10, iy = div(ky, 10);
    const cy = iy + 1 < 0 ? 0 : iy + 1 < 4 ? iy + 1 : 3;
    const hi = (cy + cx * 4) * 2, lo = (iy + ix * 4) * 2;
    const A = k => m.u8(S + 4 + k), Bk = k => m.u8(S + 0x1c + k);
    const L = m.i32(p + 0x7c) + 1, W = m.i32(p + 0x78) + 1;
    let both = false;
    if (m.u32(match + 0x5ed4) === 0) both = !kickoff;
    else {
      const side = m.u8(p + 0x5b) === 0 ? 0 : m.i32(p + 0x78);
      if (BALL.distanceBetween(bx, by, m.i32(p + 0x80), side) < 200) both = !kickoff;
    }
    if (both) {
      setx(div(Math.imul(div(Math.imul(Bk(hi) + A(hi), 10 - fx) + Math.imul(Bk(lo) + A(lo), fx), 0x14), L), 0x78));
      sety(div(Math.imul(div(Math.imul(Bk(hi + 1) + A(hi + 1), 10 - fy) + Math.imul(Bk(lo + 1) + A(lo + 1), fy), 0x14), W), 0x78));
    } else {
      let t;
      if (m.u8(p + 0x88a) === 0) {
        const T = kickoff ? Bk : A;
        t = div(Math.imul(T(hi), 10 - fx) + Math.imul(T(lo), fx), 10);
      } else t = div(Math.imul(Bk(hi) + A(hi), 10 - fx) + Math.imul(Bk(lo) + A(lo), fx), 0x14);
      setx(div(Math.imul(L, t), 0x78));
      const T = kickoff ? Bk : A;
      sety(div(Math.imul(W, div(Math.imul(T(hi + 1), 10 - fy) + Math.imul(T(lo + 1), fy), 10)), 0x78));
    }
    if (!kickoff) notReached('00910860 outside kick-off (manager +0x880 / 008d1cb0 adjustments)');
    if (m.u8(p + 0x5b) === 0) {
      setx((m.i32(p + 0x7c) - out.x + 1) | 0);
      sety((m.i32(p + 0x78) - out.y + 1) | 0);
    }
    if (gy < 2) return out;
    const f = m.u16(p + 0x886);
    // The box and position tests are on the player at +0xac4 (q).
    const q = m.u32(p + 0xac4);
    if ((f & 0x60) === 0 || (m.u8(p + 0x883) & 7) === 0 || q === 0) return out;
    if (!notInOwnBox(m, q)) return out;
    const c = m.i32(p + 0x80), s = m.u8(p + 0x5b) === 0;
    const toward = s ? 1 : -1;
    setx((f & 0x100) ? c + 0x28 * toward : (f & 0x200) ? c : c - 0x28 * toward);
    let x0;
    if (s) {
      if (sideOutside(m, q, true)) {
        x0 = out.x; setx(x0 + 0x28);
        if (!posFlag40(m, q, 0x100)) return out;
        setx(x0 + 0x50); return out;
      }
      if (!sideOutside(m, q, false)) return out;
      x0 = out.x; setx(x0 - 0x28);
      if (!posFlag40(m, q, 0x400)) return out;
      setx(x0 - 0x50);
    } else {
      if (!sideOutside(m, q, true)) {
        if (!sideOutside(m, q, false)) return out;
        x0 = out.x; setx(x0 + 0x28);
        if (!posFlag40(m, q, 0x400)) return out;
        setx(x0 + 0x50); return out;
      }
      x0 = out.x; setx(x0 - 0x28);
      if (!posFlag40(m, q, 0x100)) return out;
      setx(x0 - 0x50);
    }
    return out;
  }

  // 008bc900 / 008bc720: copy role record `i` (0 when past 10) of the
  // player's manager's tactics into `dst` (a PLAYER_TACTICS; all but the
  // vtable).
  function roleRecord(m, p, i, dst) {
    const t = m.u32(m.u32(p + 0x6c) + 0x444) + 0x8f0;
    const src = t + 0x30 + 0x52 * ((i & 0xff) > 10 ? 0 : i & 0xff);
    for (let k = 4; k <= 0x50; k++) m.w8(dst + k, m.u8(src + k));
  }

  // _atexit (00a40140): registers the static's destructor with the C
  // runtime's exit table (msvcr71 __dllonexit, outside the match state; the
  // oracle's stand-in keeps no table). Nothing to do here.
  function atexit(m, fn) {}

  // 009614f0: the players' kick-off positions (one team). The kicking-off
  // team (MATCH+0x5eb4) stands round the centre; the side that plays up the
  // pitch (MATCH+0x5ebc) keeps behind the centre line, the other ahead of
  // it. Substitutes (+0x8a6 != 1) line up beside the pitch. The two
  // kicking-off players with the highest weight take the centre spot.
  function kickoffPositions(m, team) {
    const match = m.u32(team + 0x62c);
    if (m.u8(match + 8) !== 0) return;
    const st = m.u32(match + 0x7c);
    const cy = m.i32(st + 0x14), cx = m.i32(st + 0x10);
    m.w32(team + 0x52c, 0);
    const kicking = team === m.u32(match + 0x5eb4), up = () => team === m.u32(match + 0x5ebc);
    let best = 0, bestW = 0, second = 0, secondW = 0;
    const tmpD = v => m.w32(G.TMP_D, v);
    const far = (x, y) => {
      const dx = abs(cx - x);
      tmpD(cy - y);
      const dy = abs(cy - y);
      return Math.imul(dy, dy) + Math.imul(dx, dx) >= 10000;
    };
    const n = m.u8(team + 0x528);
    for (let k = 0; k < n; k++) {
      const p = m.u32(team + 0x4cc + 4 * k);
      if (m.u8(p + 0x8a6) !== 1) {
        const row = m.i8(p + 0x830);
        placeAndRead(m, p, -0x32, (cy + Math.imul(up() ? 10 - row : row - 10, 0x14)) | 0, 0x5a);
        continue;
      }
      let x, y;
      const u = () => m.u16(p + 0x882);
      m.w32(p + 0x8f4, 0x192);
      if (kicking) {
        ({ x, y } = formationPoint(m, p, cx, m.u8(p + 0x5b) === 0 ? m.i32(p + 0x78) : 0, 1, 0));
        y = (u() & 1) === 0 ? div((cy + Math.imul(y, 2)) | 0, 3) : div((cy + Math.imul(y, 5)) | 0, 6);
        tmpD((x - cx) | 0);
        const sgn = up() ? -1 : 1;     // towards the side's own half
        const d = abs((x - cx) | 0);
        if (up()) { const lim = d < 200 ? cy - 100 : cy; if (lim < y) y = lim; }
        else { const lim = d < 200 ? cy + 100 : cy; if (y < lim) y = lim; }
        x = (x + teamRange(m, team, -0x1e, 0x1e)) | 0;
        y = (y + teamRange(m, team, -0x1e, 0x1e)) | 0;
        let clamp = true;
        if (!far(x, y)) {
          const f = u();
          if ((f & 0x40) !== 0 && (f & 0x700) !== 0) {
            x = cx < x ? cx + 100 : cx - 100;
            y = cy;
            clamp = false;
          } else {
            const dy = (f & 0x20) !== 0 ? 0x32 : (f & 8) !== 0 ? 0x96 : 100;
            y = cy + sgn * dy;
            if (posFlag(m, p, 0x400)) x = cx - sgn * 100;
            else x = posFlag(m, p, 0x100) ? cx + sgn * 100 : cx;
          }
        }
        if (clamp) { if (up() ? cy < y : y < cy) y = cy; }
        const w = kickoffWeight(m.i16(p + 0x882));
        m.w32(G.TMP_W, w);
        if ((m.u8(p + 0x882) & 1) === 0) {
          if (best === 0 || bestW < w) { second = best; secondW = bestW; bestW = w; best = p; }
          else if (second === 0 || secondW < w) { second = p; secondW = w; }
        }
      } else {
        ({ x, y } = formationPoint(m, p, cx, m.u8(p + 0x5b) === 0 ? m.i32(p + 0x78) : 0, 1, 0));
        y = (u() & 1) === 0 ? div((cy + Math.imul(y, 2)) | 0, 3) : div((cy + Math.imul(y, 5)) | 0, 6);
        x = div((cx + Math.imul(x, 4)) | 0, 5);
        x = (x + draw(m, match, 0x3c, v => v - 0x1e) - 0x1e) | 0;
        y = (y + draw(m, match, 0x3c, v => v - 0x1e) - 0x1e) | 0;
        const sgn = up() ? -1 : 1;
        if (up()) { if (cy - 0x14 < y) y = cy - 0x14; } else if (y < cy + 0x14) y = cy + 0x14;
        if (!far(x, y)) {
          const f = u();
          if ((f & 0x40) !== 0 && (f & 0x700) !== 0) {
            y = cy;
            x = (up() ? cx < x : cx < x) ? cx + 100 : cx - 100;
          } else {
            const dy = (f & 0x20) !== 0 ? 0x32 : (f & 8) !== 0 ? 0x96 : 100;
            y = cy + sgn * dy;
            if (posFlag(m, p, 0x400)) x = cx - sgn * 100;
            else x = posFlag(m, p, 0x100) ? cx + sgn * 100 : cx;
          }
        }
      }
      const f = m.u16(p + 0x882);
      if ((f & 0x30) !== 0 && (f & 0x880) !== 0 && !kicking) x = div((cx + Math.imul(x, 9)) | 0, 10);
      P.placeAt(m, p, x, y, -1);
      faceGoal(m, p, x, y, 0, 0);
      if ((m.u8(p + 0x882) & 1) === 0) {
        const a = m.u32(team + 0x52c), b = m.u32(team + 0x530);
        if (up()) {
          if (a === 0 || m.i32(p + 0x4c) < m.i32(a + 0x4c)) m.w32(team + 0x52c, p);
          if (b === 0 || m.i32(b + 0x4c) < m.i32(p + 0x4c)) m.w32(team + 0x530, p);
        } else {
          if (a === 0 || m.i32(a + 0x4c) < m.i32(p + 0x4c)) m.w32(team + 0x52c, p);
          if (b === 0 || m.i32(p + 0x4c) < m.i32(b + 0x4c)) m.w32(team + 0x530, p);
        }
      } else {
        m.w32(match + 0x423e8 + 4 * m.i8(p + 0x74), p);
      }
    }
    if (kicking) {
      placeAndRead(m, best, cx, cy, 0x10e);
      m.w32(match + 0x42424, best);
      placeAndRead(m, second, (cx - 0x14) | 0, cy, 0x5a);
    }
  }
  // The kick-off weight of a position (009614f0, into the scratch global).
  function kickoffWeight(f) {
    switch (f) {
      case 0x220: return 0x32; case 0x140: return 0x5a; case 0x110: return 0x1e; case 0x120: return 0x3c;
      case 0x210: return 0x14; case 0x420: return 0x46; case 0x240: return 0x50; case 0x410: return 0x28;
      case 0x440: return 100; default: return 10;
    }
  }

  // ---- the team --------------------------------------------------------------

  // 009640e0 MATCH_TEAM::setup_for_kickoff
  function teamSetup(m, team, match, input) {
    // A stack TACTICS is built here (008beab0) and dropped at the end
    // (004014b0): only its three name STRINGs touch memory (the pools).
    const dropTactics = tacticsNames(m);
    const home0 = team === m.u32(match + 0x88);
    m.w32(team + 0x62c, match);
    const away = team !== m.u32(match + 0x88);
    m.w8(team + 0x27, away ? 1 : 0);
    m.w32(team + 0x28, away ? m.u32(match + 0x88) : m.u32(match + 0x8c));
    m.w32(team + 0x568, 0xb);
    for (let k = 0; k < 11; k++) m.w32(team + 0x5a4 + 4 * k, 0);
    for (const o of [0x5d0, 0x5d4, 0x5d8, 0x5dc, 0x5e0]) m.w32(team + o, 0);
    m.w8(team + 0x570, 0); m.w8(team + 0x5a0, 0);
    for (let k = 0x4ad; k <= 0x4b1; k++) m.w8(team + k, 0xff);
    m.w8(team + 0x4b2, 5);
    m.w32(team + 0x58c, -1000);
    m.w8(team + 0x594, 0); m.w8(team + 0x595, 0); m.w32(team + 0x598, 0);
    m.w32(team + 0x590, -1000);
    relationsClear(m, team + 0x61c);
    if (home0) checkpoint('home-manager');
    const home = team === m.u32(m.u32(team + 0x62c) + 0x88);
    managerSetup(m, m.u32(team + 0x444), match, home, input);
    if (home0) checkpoint('home-bench');
    benchSetup(m, m.u32(team + 0x448), match, team === m.u32(m.u32(team + 0x62c) + 0x88));
    m.w8(team + 0x528, 0);
    const mg = m.u32(team + 0x444);
    if (m.i8(mg + 0x8e4) > -1) {
      m.w8(team + 0x528, 1);
      const c = m.i8(mg + 0x8e4);
      m.w32(team + 0x4cc + 4 * c, m.u32(team + 0x44c + 4 * c));
      const mt = m.u32(team + 0x62c);
      if (home0) checkpoint('home-players');
      K.setupForKickoff(m, m.u32(team + 0x44c + 4 * c), mt, m.u8(mg + 0x8e4), team === m.u32(mt + 0x88) ? 1 : 0);
    }
    for (let i = 0; C.i8(i) < m.i8(team + 0x564); i = (i + 1) & 0xff) {
      if (C.i8(i) === m.i8(m.u32(team + 0x444) + 0x8e4)) continue;
      const k = C.i8(i);
      m.w32(team + 0x4cc + 4 * k, m.u32(team + 0x44c + 4 * k));
      const mt = m.u32(team + 0x62c);
      K.setupForKickoff(m, m.u32(team + 0x44c + 4 * k), mt, i, team === m.u32(mt + 0x88) ? 1 : 0);
      m.w8(team + 0x528, m.u8(team + 0x528) + 1);
    }
    for (const o of [0x530, 0x52c, 0x574, 0x56c]) m.w32(team + o, 0);
    m.w32(team + 0x578, -1); m.w32(team + 0x57c, 0);
    for (let k = 0; k < 11; k++) m.w32(team + 0x534 + 4 * k, 0);
    const mt = m.u32(team + 0x62c);
    m.w32(team + 0x560, 0);
    m.w32(team + 0x59c, 0); m.w32(team + 0x580, 0); m.w32(team + 0x584, 0); m.w32(team + 0x588, -1);
    m.w32(team + 0x628, (m.u32(mt + 0x90) + 0x5a0 + (team !== m.u32(mt + 0x88) ? 0x688 : 0)) >>> 0);
    if (home0) checkpoint('home-positions');
    if (m.u8(mt + 8) === 0) kickoffPositions(m, team);
    for (let o = 0x5e4; o <= 0x618; o += 4) m.w32(team + o, 0);
    if (dropTactics) dropTactics();
  }

  // team+0x61c vf6 (1, 1): empty the relationship list.
  function relationsClear(m, l) {
    if (m.i16(l + 8) !== 0) notReached('team +0x61c list not empty');
    m.w16(l + 8, 0);
  }

  // ---- MATCH::start ------------------------------------------------------------

  // 008e01d0 MATCH::start(a, b) (4.1.0 008d7b40). The archive replay and the
  // matchday code call start(0, 0).
  function start(m, match, a, b, input, stop = null) {
    stopAt = stop;
    try { startBody(m, match, a, b, input, stop); } catch (e) { if (!(e instanceof Stop)) throw e; } finally { stopAt = null; }
  }
  function startBody(m, match, a, b, input, stop) {
    const at = label => stop === label;
    m.w8(match + 0x41da8, (C.u8(b) !== 0 && m.u8(match + 8) === 0) ? 1 : 0);
    m.w8(match + 0x41e24, 0);
    for (let k = 0; k < 0x1e; k++) m.w32(match + 0x41dac + 4 * k, 0);
    E.initEngineConstants(m, match);
    const hm = m.u32(m.u32(match + 0x88) + 0x444), am = m.u32(m.u32(match + 0x8c) + 0x444);
    if ((hm !== 0 && (m.u8(hm + 0x878) & 1) !== 0) || (am !== 0 && (m.u8(am + 0x878) & 1) !== 0)) {
      const log = m.malloc(0x10);
      m.w32(log + 4, 0); m.w32(log + 8, 0); m.w32(log, G.STEP_ARRAY_VT); m.w32(log + 0xc, 0);
      m.w32(match + R.MATCH_RANDOM_LOG, log);
      // The other ported modules report logged values through this hook.
      m.hooks.randLog = v => stepArrayAppend(m, log, v);
    }
    B.setSeeds(m, match + R.MATCH_RANDOM, m.u32(match + 0x427b0), m.u32(match + 0x427b4));
    m.w32(G.T_A, 0); m.w32(G.T_B, 0);
    const st = m.u32(match + 0x7c);
    m.w32(match + 0x42784, 1); m.w32(match + 0x42788, 0);
    m.w32(match + 0x4278c, -1); m.w32(match + 0x42790, -1); m.w32(match + 0x42794, 0);
    m.w32(match + 0x4279c, m.u32(st + 0x10));
    m.w32(match + 0x4318c, a);
    m.w32(match + 0x427a0, m.u32(st + 0x14));
    m.w32(match + 0x42780, 0); m.w8(match + 0x4277c, 0);
    m.w32(match + 0xa8, 0); m.w32(match + 0xac, 0); m.w32(match + 0xb0, 0);
    m.w32(match + 0xd4, -1); m.w32(match + 0xd0, 0); m.w32(match + 0xd8, -1);
    m.w8(match + 0x6ce, 0);
    for (const o of [0xc0, 0xbc, 0xc4, 0xc8, 0x42680]) m.w32(match + o, 0);
    m.w32(match + 0x98, -1); m.w32(match + 0x48, 0); m.w32(match + 0x5eb0, -1); m.w8(match + 0xb8, 0);
    if (at('stats')) return;
    B.statsReset(m, m.u32(match + 0x90), 0, m.u8(match + 0xa));
    const s = m.u32(match + 0x90);
    m.w8(match + 0x1f4, 1); m.w32(match + 0xdc, 0);
    m.w8(s + 0x72, 0); m.w8(s + 0x6c, 0);
    if (m.u8(match + 0x3c) === 2) {
      m.w8(m.u32(match + 0x88) + 4, m.u8(s + 0x70));
      m.w8(m.u32(match + 0x8c) + 4, m.u8(s + 0x76));
    }
    m.w32(match + 0x200, 0);
    for (let k = 0; k < 0x12c; k++) m.w32(match + 0x204 + 4 * k, 0);
    if (m.u8(G.TABLES_PENDING) !== 0) notReached('loading the .mdt tables (install them with tables.js)');
    if (m.u8(match + 8) === 0) {
      const z = (o, n) => { for (let k = 0; k < n; k++) m.w32(match + o + 4 * k, 0); };
      z(0x1a0, 0x13); z(0x118, 0x11); z(0x15c, 0x11);
      for (let k = 0; k < 0x16c * 4; k++) m.w8(match + 0x41e25 + k, 0);
      z(0x426a0, 0x32);
      m.w8(match + 0x42768, 0); m.w32(match + 0x4242c, 0);
      z(0x42430, 0x16); z(0x42488, 0x16); z(0x424e0, 0x16);
      z(0x42538, 5); m.w16(match + 0x4254c, 0);
      m.w32(match + 0x42550, 0);
      z(0x42554, 0x16); z(0x425ac, 0x16); z(0x42604, 0x16);
      z(0x4265c, 5); m.w16(match + 0x42670, 0);
      const cw = div((m.i32(st + 0xc) + 6) | 0, 12), ch = div((m.i32(st + 8) + 9) | 0, 18);
      m.w32(match + 0x6e8, cw); m.w32(match + 0x6ec, ch);
      z(0x6f0, 0x15f0);
      for (let col = 0; col < 12; col++) {
        for (let row = 0; row < 18; row++) {
          const cell = match + 0x750 + 0x68 * (18 * col + row);
          m.w32(cell, (Math.imul(cw, col) + div(cw, 2)) | 0);
          m.w32(cell + 4, (Math.imul(ch, row) + div(ch, 2)) | 0);
        }
      }
      z(0x43190, 0x17700);
    }
    // the commentary byte set above (b != 0): attach the event handler that
    // sits at MATCH +0x5eec to this MATCH (008ead70)
    if (m.u8(match + 0x41da8) !== 0) outerMatch().attach(m, (match + 0x5eec) >>> 0, match);
    m.w32(match + 0x6c8, 0x220251);
    m.w8(match + 0x6cd, 0); m.w8(match + 0x6cc, 0);
    for (const o of [0x4269c, 0x42408, 0x423f8, 0x4267c, 0x4240c]) m.w32(match + o, 0);
    for (const o of [0xe0, 0xe4, 0xe8, 0xf8]) m.w32(match + o, -1);
    m.w8(match + 0xcc, 0);
    m.w32(match + 0x6e0, m.u32(st + 0x10));
    m.w32(match + 0x6e4, m.u32(st + 0x14));
    m.w32(match + 0x42798, 0); m.w32(match + 0x1f8, 0); m.w8(match + 0x1fc, 0);
    for (const o of [0x1ec, 0x5edc, 0x5ee4, 0x5ee0, 0xf4, 0xf0]) m.w32(match + o, -1);
    if (at('draws')) return;
    let side = draw(m, match, 2) !== 0 ? m.u32(match + 0x88) : m.u32(match + 0x8c);
    for (const o of [0x5ed4, 0x5ec0, 0x5eb8, 0x5eb4]) m.w32(match + o, side);
    side = draw(m, match, 2) !== 0 ? m.u32(match + 0x88) : m.u32(match + 0x8c);
    m.w32(match + 0x5ebc, side);
    const q = f64(m, 0x00ab62b8) / f64(m, match + 0xa0f48);
    m.w32(match + 0x5ec0, m.u32(match + 0x5eb4));
    m.w32(match + 0x5ec4, 0x400); m.w32(match + 0x5ec8, 0); m.w32(match + 0x5ecc, -1); m.w32(match + 0x5ed0, 0);
    m.w32(match + 0x42428, 0); m.w8(match + 0x1fd, 0);
    m.w32(match + 0xfc, -1); m.w32(match + 0x114, -1);
    m.w32(match + 0xa0, MV.ftol(f64(m, 0x00c42c10) * q));
    m.w32(match + 0xa4, 0);
    m.w32(match + 0xb4, draw(m, match, MV.ftol(q * f64(m, 0x00c42878))));
    m.w32(match + 0x110, -1);
    m.w8(match + 0x42694, 0); m.w8(match + 0x4268c, 0); m.w32(match + 0x42698, 0);
    m.w32(match + 0x42690, draw(m, match, 2));
    m.w32(match + 0x1f0, -1); m.w32(match + 0x42684, 0); m.w32(match + 0x42688, -1);
    m.w8(match + 0x5ed8, 0);
    for (const o of [0x423ec, 0x423e8, 0x423f4, 0x423f0, 0x423f8, 0x42408, 0x42410, 0x42414,
      0x42418, 0x4241c, 0x42420, 0x42424, 0x423e4]) m.w32(match + o, 0);
    m.w32(match + 0x423d8, -1); m.w32(match + 0x42674, 0); m.w16(match + 0x42678, -1);
    m.w32(match + 0x423dc, 0); m.w32(match + 0x423e0, -1);
    m.w8(match + 0x1f5, 0);
    for (const o of [0x100, 0x108, 0x104, 0x10c]) m.w32(match + o, -1);
    m.w8(match + 0xec, 0);
    m.w32(match + 0x423fc, 0); m.w32(match + 0x42400, 0); m.w32(match + 0x42404, 0);
    m.w32(match + 0x427a4, 0x1388);
    debugNote(m, 0x00c42e7c);                            // 008e095d
    if (m.u8(match + 8) === 0) {
      stadiumSetup(m, st, match);
      BALL.initForMatch(m, m.u32(match + 0x68), match);
      BALL.initForMatch(m, m.u32(match + 0x6c), match);
      m.w32(match + 0x6d0, m.u32(m.u32(match + 0x7c) + 0x10));
      m.w32(match + 0x6d4, m.u32(m.u32(match + 0x7c) + 0x14));
      m.w32(match + 0x6d8, 0); m.w32(match + 0x6dc, 0);
    }
    m.w32(s + 0xc8, m.u32(m.u32(match + 0x7c) + 0x24));
    m.w8(s + 0x5a8, m.u8(m.u32(match + 0x88) + 0x564));
    m.w8(s + 0xc30, m.u8(m.u32(match + 0x8c) + 0x564));
    m.w32(s + 0x12b0, m.u32(match + 0x58));
    m.w16(s + 0x12b4, m.u16(m.u32(match + 0x7c) + 0x1e));
    m.w16(s + 0x12b6, m.u16(match + 0x5c));
    m.w32(match + 0x60, 0);
    if (m.i8(match + 0x5a) > 0x19) m.w32(match + 0x60, m.i8(match + 0x5a) - 0x19);
    const wf = m.i16(m.u32(match + 0x7c) + 0x1e);
    if (wf === 1 || wf === 8) m.w32(match + 0x60, m.i32(match + 0x60) + 4);
    else if (wf === 2 || wf === 0x20) m.w32(match + 0x60, m.i32(match + 0x60) + 2);
    m.w32(match + 0x64, 0);
    const wf2 = m.i16(m.u32(match + 0x7c) + 0x1e);
    if (wf2 === 1 || wf2 === 8) m.w32(match + 0x64, 5);
    else if (wf2 === 0x10) m.w32(match + 0x64, 7);
    else if (wf2 === 4) m.w32(match + 0x64, 2);
    else if (wf2 === 2 || wf2 === 0x40) m.w32(match + 0x60, m.i32(match + 0x60) + 3);
    m.w8(m.u32(match + 0x8c) + 0x4ac, 0);
    m.w8(m.u32(match + 0x88) + 0x4ac, 0);
    debugNote(m, 0x00c42e70);                            // 008e0ae4
    if (at('persons')) return;
    let o = m.u32(match + 0x78);
    P.initForMatch(m, o, match);
    debugNote(m, 0x00c42e60);                            // 008e0b25
    m.w8(o + 0x10, 1);
    if (m.u8(match + 8) === 0) {
      o = m.u32(match + 0x70); P.initForMatch(m, o, match); m.w8(o + 0x10, 2);
      o = m.u32(match + 0x74); P.initForMatch(m, o, match); m.w8(o + 0x10, 2);
    }
    debugNote(m, 0x00c42e50);                            // 008e0b86
    if (at('home')) return;
    teamSetup(m, m.u32(match + 0x88), match, input);
    debugNote(m, 0x00c42e40);                            // 008e0bc2
    if (at('away')) return;
    teamSetup(m, m.u32(match + 0x8c), match, input);
    debugNote(m, 0x00c42e30);                            // 008e0bfe
    if (at('officials')) return;
    if (m.u8(match + 8) === 0) {
      officialSetup(m, m.u32(match + 0x80), match, -0x28, (m.i32(m.u32(match + 0x7c) + 8) - 0x28) | 0);
      officialSetup(m, m.u32(match + 0x84), match, -0x28, m.i32(m.u32(match + 0x7c) + 8));
    }
    debugNote(m, 0x00c42e18);                            // 008e0c60
    if (at('referee')) return;
    if (m.u8(match + 8) === 0) {
      const st2 = m.u32(match + 0x7c);
      P.placeAt(m, m.u32(match + 0x78), (m.i32(st2 + 0x10) - 0x78) | 0, m.i32(st2 + 0x14), 0x5a);
      const ko = m.u32(match + 0x5ebc);
      P.placeAt(m, m.u32(match + 0x70), -0x14, m.i32(m.u32(ko + 0x52c) + 0x4c), 0x5a);
      const other = ko === m.u32(match + 0x88) ? m.u32(match + 0x8c) : m.u32(match + 0x88);
      P.placeAt(m, m.u32(match + 0x74), (m.i32(m.u32(match + 0x7c) + 0xc) + 10) | 0, m.i32(m.u32(other + 0x52c) + 0x4c), 0x10e);
    }
    m.w8(match + 4, 1);
    const ht = m.u32(match + 0x88), aw = m.u32(match + 0x8c);
    m.w32(s + 0x624, m.u32(ht + 0x4b4)); m.w32(s + 0x620, m.u32(ht + 0x4bc));
    m.w32(s + 0xcac, m.u32(aw + 0x4b4)); m.w32(s + 0xca8, m.u32(aw + 0x4bc));
    if (m.u32(s + 0x14) !== 0 && m.u32(s + 0x1c) !== 0) {
      // 0074d390 / 0074d370 (world code): the club's first and second
      // colour of kit 0 (defaults when the club has no kits).
      const pick = (club, team) => (m.u32(team + 0x4b4) === input.kitColour(club, 0, 0) >>> 0
        ? input.kitColour(club, 1, 0) : m.u32(team + 0x4b8));
      m.w32(s + 0x61c, pick(m.u32(s + 0x14), ht));
      m.w32(s + 0xca4, pick(m.u32(s + 0x1c), aw));
    }
    m.w32(match + 0x6b8, 0x2d); m.w32(match + 0x6b4, 0); m.w16(match + 0x6bc, 0);
    m.w16(match + 0x5c, draw(m, match, 0x168));
    m.w16(match + 0x5e, draw(m, match, 0x168));
    m.w8(s + 0xe0, m.u8(match + 8) === 0 ? 1 : 0);
    debugNote(m, 0x00c42e08);                            // 008e0eb1
  }

  // Input step, not a function of the original: MATCH_TEAM +0x27 (is the
  // away side) as the game's own match build leaves it before start
  // (MATCH_TEAM::create_squad 00964720, from the build 008e97c0). An archive
  // does not carry the byte, so after unpack both teams hold 0 until start
  // reaches each team's setup_for_kickoff, and the home side's kick-off code
  // reads the opponent's byte (away goals in the aggregate tests 008cd730 /
  // 008cd830) before the away team's setup has set it. The caller decides:
  // a match the game itself played rebuilt from the archive (a human club's
  // fixture, played through a MATCH_SESSION) keeps the zeros, as there;
  // tools/match-oracle/replay_pkm.py set_is_away is the same step.
  function restoreIsAway(m, match) {
    const home = m.u32(match + 0x88);
    for (const slot of [0x88, 0x8c]) {
      const team = m.u32(match + slot);
      if (team !== 0) m.w8(team + 0x27, team !== home ? 1 : 0);
    }
  }

  const api = { faceGoal, chooseCaptain, start, restoreIsAway, stepArrayAppend, teamSetup, kickoffPositions, managerSetup, formationGrid, formationPoint, stadiumSetup, competitionKind,
    lineSlot, lineOf, NotReached, posFlag, kickoffWeight, roleIndex };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMStart = api;
})(this);
