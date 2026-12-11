// Phase P7, stream Q: quick-result mode, the match the game resolves without
// showing it (MATCH +8). play_fixture (0061a7e0) calls MATCH::start(0, 1)
// and then the quick driver 008ddcf0 instead of the 2D loop. The path, its
// inputs and outputs are described in docs/quick-result.md; ported from
// cm0304.exe 4.1.5 (the disassembly where the decompiled C hides the x87
// work) and compared with it in Unicorn (tools/match-oracle/quick_oracle.py).
//
// Fields (MATCH_TEAM unless said otherwise):
//   +0x5e4 .. +0x618  the team's strength figures of the minute (0095e6c0):
//     +0x5e4 .. +0x5f8 the defensive ones, +0x5fc .. +0x614 the attacking
//     ones, +0x618 the overall figure the chances are drawn on.
//   MATCH_PLAYER +0xc88 .. +0xcbc the player's share of those figures.
//   MATCH_PLAYER +0xa8c the match rating (0095ff40 and its seven parts),
//     its record (+0xc60) the counts the rating comes from.
//   MATCH +0x6b4 the minute, +0x6b8 the period's last minute, +0x6bc the
//     momentum (a short, +5 per home chance, -5 per away chance).
//   The global 0x00dbf11c holds the last of several draws (the original
//   keeps it in a global; it is written here too).
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const B = node ? require('./ball.js') : root.CMBall;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const Q = node ? require('./cached.js') : root.CMCached;
  const OL = node ? require('./outer-leaves.js') : root.CMOuterLeaves;
  const OX = node ? require('./outer-match.js') : root.CMOuterMatch;
  const OS = node ? require('./outer-sim.js') : root.CMOuterSim;
  const OM = node ? require('./outer-mid.js') : root.CMOuterMid;
  const BK = node ? require('./booking.js') : root.CMBooking;
  const DS = node ? require('./dismiss.js') : root.CMDismiss;
  const PD = node ? require('./player-down.js') : root.CMPlayerDown;
  const TC = node ? require('./tactical-change.js') : root.CMTacticalChange;
  const RT = node ? require('./restart-taker.js') : root.CMRestartTaker;
  const { div, i8, u8, i16 } = C;
  const ftol = Mv.ftol;

  const F64 = new DataView(new ArrayBuffer(8));
  function f64(m, a) {
    F64.setUint32(0, m.u32(a), true);
    F64.setUint32(4, m.u32(a + 4), true);
    return F64.getFloat64(0, true);
  }
  // doubles of the 4.1.5 image (read from it, by address)
  const D_HALF = 0x00ab5ec8, D_1_1 = 0x00adc648, D_M_HALF = 0x00bf3388, D_QUARTER = 0x00ab6c28;
  const D_M_1_25 = 0x00beddc0, D_10 = 0x00adb7d8, D_085 = 0x00ab6d10, D_095 = 0x00bee8d0;
  const D_09 = 0x00afbe08, D_08 = 0x00beda10, D_0975 = 0x00c01948, D_075 = 0x00ab6d28;
  const D_0825 = 0x00c01950, D_1_15 = 0x00ac3710, D_1_05 = 0x00adb5f8, D_12 = 0x00bfdde0;
  const D_16 = 0x00bea598, D_15 = 0x00ab5ed8, D_14 = 0x00bf33a0, D_FF40 = 0x00adb638;
  const D_SHOTS = 0x00adc678, D_CH_K = 0x00ab6d30, D_CH_C = 0x00bfdcf0, TO_MIN = 0x00c42878;
  const LAST_DRAW = 0x00dbf11c;      // the global the driver and 008fe8e0 leave draws in

  // ---- the rating tables, read from the code ---------------------------------
  // The seven rate functions (008fe8e0 .. 00900010) each index a 35-byte
  // table that the original builds on its stack with byte stores in the
  // function's prologue; the values exist only as immediates in the code.
  // The port does not copy them: it decodes the prologue from the code bytes,
  // which the caller maps into the Mem (src/io/quick-run.js mapCode), and
  // keeps the bytes stored at esp offsets as the original's frame. Only the
  // instruction forms these prologues use are known; any other one throws.
  // The prologue ends at its first conditional jump. `base` is the table's
  // offset from esp at entry (the indexing instruction is noted at each use).
  const TABLE_LEN = 0x23;
  const tableCache = new Map();
  function stackTable(m, entry, base) {
    const hit = tableCache.get(entry);
    if (hit) return hit;
    const frame = new Map();
    const reg = [null, null, null, null];     // al, cl, dl, bl
    let esp = 0, a = entry;
    for (;;) {
      const op = m.u8(a);
      if ((op >= 0x70 && op <= 0x7f) || (op === 0x0f && (m.u8(a + 1) & 0xf0) === 0x80)) break;
      if (op === 0x83 && m.u8(a + 1) === 0xec) { esp -= m.u8(a + 2); a += 3; }            // sub esp, ib
      else if (op >= 0x50 && op <= 0x57) { esp -= 4; a += 1; }                             // push r32
      else if (op >= 0xb0 && op <= 0xb3) { reg[op - 0xb0] = m.u8(a + 1); a += 2; }        // mov r8, ib
      else if (op >= 0xb8 && op <= 0xbb) { reg[op - 0xb8] = m.u8(a + 1); a += 5; }        // mov r32, id
      else if (op === 0x88 && (m.u8(a + 1) & 0xc7) === 0x44 && m.u8(a + 2) === 0x24) {    // mov [esp+d8], r8
        const r = (m.u8(a + 1) >> 3) & 7;
        if (r > 3 || reg[r] === null) throw new Error(`stackTable ${a.toString(16)}: unknown register`);
        frame.set(esp + m.u8(a + 3), reg[r]); a += 4;
      } else if (op === 0xc6 && m.u8(a + 1) === 0x44 && m.u8(a + 2) === 0x24) {          // mov byte [esp+d8], ib
        frame.set(esp + m.u8(a + 3), m.u8(a + 4)); a += 5;
      } else if (op === 0x8b && m.u8(a + 1) === 0xf1) a += 2;                             // mov esi, ecx
      else if (op === 0x38 && (m.u8(a + 1) & 0xc7) === 0x86) a += 6;                       // cmp [esi+d32], r8
      else if (op === 0x80 && m.u8(a + 1) === 0xbe) a += 7;                                // cmp byte [esi+d32], ib
      else if (op === 0x8a && m.u8(a + 1) === 0x86) { reg[0] = null; a += 6; }            // mov al, [esi+d32]
      else throw new Error(`stackTable ${a.toString(16)}: instruction not known`);
    }
    const t = [];
    for (let i = 0; i < TABLE_LEN; i++) {
      const v = frame.get(base + i);
      if (v === undefined) throw new Error(`stackTable ${entry.toString(16)}: byte ${i} not stored`);
      t.push(v);
    }
    tableCache.set(entry, t);
    return t;
  }

  // ---- draws --------------------------------------------------------------

  // random_below on the MATCH's RANDOM, reported to its logger (+0x427a8).
  function drawM(m, mt, n) {
    const v = R.randomBelow(m, mt + R.MATCH_RANDOM, n | 0);
    if (m.u32(mt + R.MATCH_RANDOM_LOG) !== 0) {
      if (!m.hooks.randLog) throw new Error('random logger set but no hook installed');
      m.hooks.randLog(v);
    }
    return v;
  }
  // the same through a team's MATCH (+0x62c); 0095e5f0 is this as a method
  const drawT = (m, t, n) => drawM(m, m.u32(t + 0x62c), n);
  // 0095e5f0 (00952...): MATCH_TEAM: a logged draw below n on its MATCH.
  const teamDraw = drawT;
  // MATCH::rand_logged (008c68e0) on a person (MATCH at +0x68)
  const rl = (m, p, n) => R.randLogged(m, p, n | 0);

  const isKeeperLine = (m, p) => (m.u16(p + 0x882) & 0x40) !== 0 && (m.u16(p + 0x882) & 0x700) !== 0;
  const flag60 = (m, p) => (m.u8(p + 0x882) & 0x60) !== 0 || (m.u8(p + 0x884) & 0x60) !== 0;
  const add32 = (m, a, v) => m.w32(a, (m.i32(a) + v) | 0);
  const add8 = (m, a, v) => m.w8(a, (m.u8(a) + v) & 0xff);
  const add16 = (m, a, v) => m.w16(a, (m.u16(a) + v) & 0xffff);
  const list = (m, t) => {
    const out = [];
    const n = m.u8(t + 0x528);
    for (let k = 0; k < n; k++) out.push(m.u32(t + 0x4cc + 4 * k));
    return out;
  };

  // ---- 0095cfb0, 0095d000, 00960440, 00960340, 008d22f0 -----------------------

  // 0095cfb0: at most one player on the pitch (+0x8a6 == 1) has the
  // keeper-line flags (0x40 with any of 0x700); 1 when so, 0 when two do.
  function oneKeeperLine(m, t) {
    let seen = false;
    // slot by slot: the original stops at the second one, reading no further slots
    for (let k = 0; k < m.u8(t + 0x528); k++) {
      const p = m.u32(t + 0x4cc + 4 * k);
      if (m.u8(p + 0x8a6) === 1 && isKeeperLine(m, p)) {
        if (seen) return 0;
        seen = true;
      }
    }
    return 1;
  }

  // 0095d000: a minute's effort for everyone on the pitch: (+0xb0) * 200
  // (300 for a keeper, +0x882 bit 0) less 0x109a, spent through 008c5f90.
  function minuteEffort(m, t) {
    for (const p of list(m, t)) {
      if (m.u8(p + 0x8a6) !== 1) continue;
      const k = (m.u8(p + 0x882) & 1) === 0 ? 200 : 300;
      Mv.spendEnergy(m, p, (Math.imul(m.i32(p + 0xb0), k) - 0x109a) | 0);
    }
  }

  // 00960440: the team record's +0x15 = 25 + a draw below 25.
  function recordByte15(m, t) {
    const v = drawT(m, t, 0x19);
    m.w8(m.u32(t + 0x628) + 0x15, (v + 0x19) & 0xff);
  }

  // 00960340: the team record's +0x13: the goals (+0x4ac, one less when
  // the opponent scored), moved by our attacking figure (+0x5fc) against
  // the opponent's defending one (+0x5e4) scaled by 1.15 / 1.05 / 0.85 /
  // 0.75 (each ftol'd to a short), then a draw below that plus a draw
  // below 2.
  function recordByte13(m, t) {
    let b = (m.u8(t + 0x4ac) + 1) & 0xff;
    const opp = m.u32(t + 0x28);
    if (m.u8(opp + 0x4ac) !== 0) b = (b - 1) & 0xff;
    const x = m.i32(opp + 0x5e4);
    const mine = m.i32(t + 0x5fc);
    if (mine > i16(ftol(f64(m, D_1_15) * x))) b = (b + 2) & 0xff;
    else if (mine > i16(ftol(f64(m, D_1_05) * x))) b = (b + 1) & 0xff;
    else if (mine < i16(ftol(f64(m, D_085) * x))) b = (b - 2) & 0xff;
    else if (mine < i16(ftol(x * f64(m, D_075)))) b = (b - 4) & 0xff;
    if (i8(b) < 0) b = 0;
    const r1 = drawT(m, t, i8(b));
    const r2 = drawT(m, t, 2);
    m.w8(m.u32(t + 0x628) + 0x13, (r1 + r2) & 0xff);
  }

  // 008d22f0 (MATCH): the ticks of `minute` (minute * 480 / +0xa0f48),
  // plus those of 15 more past minute 45 and of 5 more past 90.
  function minuteTicks(m, mt, minute) {
    let v = ftol(minute * f64(m, TO_MIN) / f64(m, mt + 0xa0f48));
    if (minute > 0x2d) v = (v + minuteTicks(m, mt, 0xf)) | 0;
    if (minute > 0x5a) v = (v + minuteTicks(m, mt, 5)) | 0;
    return v;
  }

  // ---- 0095e6c0: the team's strength figures of the minute -----------------

  // Fields of a player's share, in the order the team sums them.
  const SHARE = [0xc88, 0xc8c, 0xc90, 0xc94, 0xc98, 0xc9c, 0xca0, 0xca4, 0xca8, 0xcac, 0xcb0, 0xcb4, 0xcb8];
  // player share field -> team field (0xc9c is summed into +0x5f8 on its own)
  const TO_TEAM = [[0xc88, 0x5e4], [0xc8c, 0x5e8], [0xc90, 0x5ec], [0xc94, 0x5f0], [0xc98, 0x5f4],
    [0xca0, 0x5fc], [0xca4, 0x600], [0xca8, 0x604], [0xcac, 0x608], [0xcb0, 0x60c], [0xcb4, 0x610], [0xcb8, 0x614]];

  // field = ftol(field * double at k)
  const scale = (m, a, k) => m.w32(a, ftol(m.i32(a) * f64(m, k)));

  function teamStrength(m, t) {
    for (const o of [0x5e4, 0x5e8, 0x5ec, 0x5f0, 0x5f4, 0x5f8, 0x5fc, 0x600, 0x604, 0x608, 0x60c, 0x610, 0x618]) m.w32(t + o, 0);
    // the manager's +0x7de in steps (20 a step below 120, 10 above)
    const s = m.i16(m.u32(t + 0x444) + 0x7de);
    const steps = s < 0x78 ? div(s, 0x14) : (div((s - 0x78) | 0, 10) + 6) | 0;
    let draws = 0;
    if (steps !== 0) {
      const a = ftol(f64(m, D_HALF) * steps);
      for (const o of [0x5e4, 0x5e8, 0x5ec, 0x5f0, 0x5f4, 0x5f8]) m.w32(t + o, a);
      const b = ftol(steps * f64(m, D_1_1));
      m.w32(t + 0x5fc, b); m.w32(t + 0x600, steps); m.w32(t + 0x604, steps);
      m.w32(t + 0x608, b); m.w32(t + 0x60c, steps); m.w32(t + 0x610, steps);
      m.w32(t + 0x618, Math.imul(steps, 5));
    }
    // the home side (+0x26): its reputation (+0x24) over the opponent's
    if (m.u8(t + 0x26) !== 0) {
      const rep = m.i16(t + 0x24);
      const d = (rep - m.i16(m.u32(t + 0x28) + 0x24)) | 0;
      let v;
      if (d > 0x9c4) v = (m.i32(t + 0x618) + 0x96) | 0;
      else if (d > 0) v = (m.i32(t + 0x618) + div(d, 0x19) + 0x32) | 0;
      else v = (m.i32(t + 0x618) + 0x32) | 0;
      m.w32(t + 0x618, v);
      if (rep > 0x222e) m.w32(t + 0x618, (v + 0x4b) | 0);
      if (rep > 0x1e46) add32(m, t + 0x618, 0x32);
      else if (rep > 0x1c52) add32(m, t + 0x618, 0x19);
    }
    for (const p of list(m, t)) {
      if (m.u8(p + 0x8a6) !== 1) continue;
      draws = (draws + playerShare(m, t, p)) | 0;
    }
    const opp = m.u32(t + 0x28);
    const rep = m.i16(t + 0x24), orep = m.i16(opp + 0x24);
    if (!((rep + 0xabe) > orep || (rep < orep && m.i8(t + 0x4ac) >= m.i8(opp + 0x4ac)))) return;
    const r = drawT(m, t, draws);
    const og = m.i8(opp + 0x4ac);
    if (r >= Math.imul(og + 1, 5)) return;
    if (og === 0) {
      scale(m, t + 0x5e4, D_095); scale(m, t + 0x5e8, D_09); scale(m, t + 0x5ec, D_0975);
      scale(m, t + 0x5f0, D_0975); scale(m, t + 0x5f4, D_095);
    }
    scale(m, t + 0x5fc, D_09); scale(m, t + 0x600, D_09); scale(m, t + 0x604, D_095);
    scale(m, t + 0x608, D_095); scale(m, t + 0x60c, D_09); scale(m, t + 0x610, D_09);
    scale(m, t + 0x614, D_095);
  }

  // One player's share of the figures (the loop body of 0095e6c0). Returns
  // the draw (008c68e0 below his +0xc3c) the team sums for its last draw.
  function playerShare(m, t, p) {
    Q.refreshCachedAttributes(m, p, 1);
    for (const o of SHARE) m.w32(p + o, 0);
    const v = o => m.i32(p + o);
    const a = ftol(v(0xbf4) * f64(m, D_M_HALF));
    const b = ftol(v(0xbd0) * f64(m, D_QUARTER));
    const c = ftol(v(0xbbc) * f64(m, D_M_1_25));
    let cbc = ((((b - a) | 0) - c) | 0) + v(0xbac) | 0;
    m.w32(p + 0xcbc, cbc);
    const s = m.i16(p + 0x80c);
    cbc = (s < 0x78 ? div(s, 10) + cbc : div((s - 0x78) | 0, 5) + cbc + 0xc) | 0;
    m.w32(p + 0xcbc, cbc);
    add32(m, t + 0x618, cbc);
    const drawn = rl(m, p, v(0xc3c));
    const f = m.u16(p + 0x882);
    const f60 = f & 0x60;
    let q, w;
    if (f60 === 0 && (m.u8(p + 0x884) & 0x60) === 0) { q = div(s, 0x14); w = div(s, 0x28); }
    else { q = div(s, 0x28); w = div(s, 0x14); }
    for (const o of [0xc88, 0xc8c, 0xc90, 0xc94, 0xc98]) add32(m, p + o, q);
    for (const o of [0xca0, 0xca4, 0xca8, 0xcac, 0xcb0, 0xcb4, 0xcb8]) add32(m, p + o, w);
    // the products each block uses, read when it uses them (as the original)
    const X = () => Math.imul(v(0xbe8), v(0xbb0));
    const AB = () => Math.imul(v(0xba8), v(0xbbc));
    const CD = () => Math.imul(v(0x350), v(0x348));
    const EE = () => Math.imul(v(0xbb8), v(0xbb8));
    const put = (o, d) => add32(m, p + o, d);
    if (f & 1) {
      const k = (m.i32(p + 0xc9c) + ftol(m.i16(p + 0x8a4) * f64(m, D_HALF) + f64(m, D_10))) | 0;
      m.w32(p + 0xc9c, k);
      add32(m, t + 0x5f8, k);
      put(0xc94, div(v(0xbb8), 2)); put(0xc90, div(CD(), 12)); put(0xc88, div(X(), 12));
    } else if ((f & 0x40) && (f & 0x700)) {
      put(0xca0, div(X(), 12)); put(0xca4, div(AB(), 0x1e)); put(0xca8, div(CD(), 12)); put(0xcac, div(EE(), 12));
      put(0xcb0, div(Math.imul(v(0xbec), v(0x348)), 12)); put(0xcb8, div(X(), 12));
      put(0xcb4, div(Math.imul(v(0xbc4), v(0xbc4)), 12));
    } else {
      let blk;
      const lineA = ((f & 8) || (f & 0x30)) && (f & 0x700) && !(f & 6);
      let toB;
      if (lineA) toB = (f & 8) !== 0;
      else toB = (f & 8) !== 0 || (f & 0x30) !== 0;
      if (lineA && !toB) blk = 'A';
      else if (toB && (f & 0x700) && f60 === 0 && (m.u8(p + 0x884) & 0x60) === 0) blk = 'B';
      else if ((f & 8) && (f & 0x880)) blk = 'C';
      else if (f & 6) blk = (f & 0x700) ? 'D' : 'E';
      else if (f60 !== 0 || (m.u8(p + 0x884) & 0x60) !== 0) blk = 'F';
      else blk = (OL.flagsWideForward(m, p) & 0xffff) ? 'G' : null;
      if (blk === 'A') {
        put(0xc8c, div(v(0xba4), 6)); put(0xc90, div(CD(), 0x28)); put(0xc94, div(EE(), 0x28)); put(0xc98, div(v(0xbdc), 4));
        put(0xca0, div(X(), 0x14)); put(0xca4, div(AB(), 0x14)); put(0xca8, div(CD(), 0x1e)); put(0xcac, div(EE(), 0x1e));
        put(0xcb0, div(Math.imul(v(0xbec), v(0x348)), 0x14)); put(0xcb4, div(v(0xbc4), 2)); put(0xcb8, div(X(), 0x19));
      } else if (blk === 'B') {
        put(0xc88, div(X(), 0x28)); put(0xc8c, div(v(0xba4), 2)); put(0xc90, div(CD(), 0x1e)); put(0xc94, div(EE(), 0x1e));
        put(0xc98, div(v(0xbdc), 2)); put(0xca0, div(X(), 0x28)); put(0xca4, div(AB(), 0x28)); put(0xca8, div(v(0x348), 3));
        put(0xcac, div(EE(), 0x28)); put(0xcb0, div(v(0xbec), 3)); put(0xcb4, div(v(0xbc4), 3)); put(0xcb8, div(X(), 0x23));
      } else if (blk === 'C') {
        put(0xc88, div(X(), 0x28)); put(0xc8c, div(v(0xba4), 2)); put(0xc90, div(CD(), 0x1e)); put(0xc94, div(v(0xbb8), 3));
        put(0xc98, div(v(0xbdc), 2)); put(0xca0, div(X(), 0x32)); put(0xca4, div(AB(), 0x3c)); put(0xca8, div(CD(), 0x3c));
        put(0xcac, div(EE(), 100)); put(0xcb0, div(v(0xbec), 2)); put(0xcb4, div(v(0xbc4), 4)); put(0xcb8, div(X(), 0x32));
      } else if (blk === 'D') {
        put(0xc88, div(X(), 8)); put(0xc8c, Math.imul(v(0xba4), 2)); put(0xc90, div(CD(), 12)); put(0xc94, div(EE(), 12));
        put(0xc98, v(0xbdc)); put(0xca0, div(X(), 100)); put(0xca4, div(AB(), 100)); put(0xcb4, div(v(0xbc4), 8));
        put(0xcb8, div(X(), 0x32));
      } else if (blk === 'E') {
        put(0xc88, div(X(), 0x12)); put(0xc8c, v(0xba4)); put(0xc94, v(0xbb8)); put(0xc90, v(0x348)); put(0xc98, v(0xbdc));
        put(0xca0, div(X(), 100)); put(0xca4, div(AB(), 100)); put(0xca8, div(v(0x348), 10)); put(0xcb4, div(v(0xbc4), 8));
        put(0xcb8, div(X(), 0x50));
      } else if (blk === 'F') {
        put(0xca0, div(X(), 0x14)); put(0xca4, div(AB(), 0x1e)); put(0xca8, div(CD(), 0x14)); put(0xcac, div(EE(), 0x1e));
        put(0xcb0, v(0xbec)); put(0xcb4, div(v(0xbc4), 2)); put(0xcb8, div(X(), 0x19));
      } else if (blk === 'G') {
        put(0xc88, div(X(), 0x32)); put(0xc8c, div(v(0xba4), 10)); put(0xc90, div(v(0x348), 4)); put(0xc94, div(v(0xbb8), 10));
        put(0xc98, div(v(0xbdc), 10)); put(0xca0, div(X(), 0x32)); put(0xca4, div(AB(), 0x1e)); put(0xca8, div(CD(), 12));
        put(0xcb0, v(0xbec)); put(0xcac, div(v(0xbb8), 2)); put(0xcb4, div(v(0xbc4), 4)); put(0xcb8, div(X(), 0x28));
      }
    }
    // the tail every player goes through (0095f5a8)
    const r804 = m.i16(p + 0x804);
    let big = r804 > ((drawT(m, t, 0x96) + 0x36b) | 0);
    if (!big) big = r804 < ((-0x36b - drawT(m, t, 0x96)) | 0);
    if (big) {
      scale(m, p + 0xcbc, D_085); scale(m, p + 0xc88, D_095); scale(m, p + 0xc8c, D_09); scale(m, p + 0xc90, D_095);
      scale(m, p + 0xc94, D_095); scale(m, p + 0xc98, D_095); scale(m, p + 0xca0, D_09); scale(m, p + 0xca4, D_08);
      scale(m, p + 0xca8, D_085); scale(m, p + 0xcac, D_09); scale(m, p + 0xcb0, D_085); scale(m, p + 0xcb4, D_085);
      scale(m, p + 0xcb8, D_085);
    }
    const r1 = drawT(m, t, m.i8(p + 0x7f5));
    const r2 = drawT(m, t, 5);
    if (r1 < r2) {
      scale(m, p + 0xcbc, D_095); scale(m, p + 0xc88, D_095); scale(m, p + 0xc8c, D_09); scale(m, p + 0xc90, D_0975);
      scale(m, p + 0xc94, D_0975); scale(m, p + 0xc98, D_095);
    }
    const s860 = m.i16(p + 0x860);
    if (s860 < 0 && s860 < ((0x19 - v(0xc40) - v(0xc44)) | 0)) {
      if (v(0xc40) < 6 || v(0xc44) < 6) {
        scale(m, p + 0xc88, D_08); scale(m, p + 0xc8c, D_075); scale(m, p + 0xc90, D_0825);
        scale(m, p + 0xc94, D_0825); scale(m, p + 0xc98, D_08);
      } else {
        scale(m, p + 0xc88, D_095); scale(m, p + 0xc8c, D_09); scale(m, p + 0xc90, D_0975);
        scale(m, p + 0xc94, D_0975); scale(m, p + 0xc98, D_095);
      }
    }
    const opp = m.u32(t + 0x28);
    if (m.i8(t + 0x4ac) > ((m.i8(opp + 0x4ac) + 1) | 0)) {
      const b9 = m.u8(m.u32(t + 0x628) + 9);
      if (m.i16(opp + 0x24) < ((m.i16(t + 0x24) + Math.imul(b9, 0x1f4) + 0x4e2) | 0)) {
        const ra = drawT(m, t, b9 + 5);
        const rb = drawT(m, t, (v(0xbac) + 1) | 0);
        if (ra > rb) {
          scale(m, p + 0xca0, D_09);
          m.w32(p + 0xca4, ftol(ftol(v(0xca4) * f64(m, D_08)) * f64(m, D_085)));
          scale(m, p + 0xca8, D_085); scale(m, p + 0xcac, D_09); scale(m, p + 0xcb0, D_085);
          scale(m, p + 0xcb4, D_085); scale(m, p + 0xcb8, D_085);
        }
      }
    }
    let k = m.i16(p + 0x800);
    if (k <= 0x2328) k = (8000 - ftol(((k - 0x1b58) | 0) * f64(m, D_M_HALF))) | 0;
    if (k < 5000) k = 5000;
    const sc = o => div(Math.imul(v(o), k), 10000);
    const cbc2 = sc(0xcbc);
    for (const o of [0xc88, 0xc8c, 0xc90, 0xc94, 0xc98, 0xca0, 0xca4, 0xca8, 0xcac, 0xcb0, 0xcb4, 0xcb8]) m.w32(p + o, sc(o));
    m.w32(p + 0xcbc, cbc2);
    add32(m, t + 0x618, cbc2);
    for (const [po, to] of TO_TEAM) add32(m, t + to, v(po));
    return drawn;
  }

  // ---- 00960480: pick the player for a chance ------------------------------

  // v over t: ftol((v - t) * 0.5 + c), the soft caps of 00960480
  const softCap = (m, v, t, c) => (v > t ? ftol(((v - t) | 0) * f64(m, D_HALF) + f64(m, c)) : v);
  // v over an attribute value a: ftol((v - a) * k + a)
  const capTo = (m, v, a, k) => (v > a ? ftol(((v - a) | 0) * f64(m, k) + a) : v);

  // 00960480 (MATCH_TEAM): pick a player for a chance of kind `kind`
  // (1 .. 5; other values draw a plain figure). mode 0: the one taking it
  // (the highest draw on a figure built from his attributes); mode 1: the
  // one setting it up, not `exclude` (no keepers; none for kinds 4 and 5);
  // mode 2: the defender to blame (one in five times; the lowest draw).
  function pickPlayer(m, t, kind, mode, exclude) {
    kind |= 0; mode |= 0;
    let best = 0, bestV = 0;
    if (mode === 2) {
      if (drawT(m, t, 5) !== 0) return 0;
      for (const p of list(m, t)) {
        if (m.u8(p + 0x8a6) !== 1) continue;
        if (!flag60(m, p)) {
          if ((m.u16(p + 0x882) & 0x38) !== 0 && teamDraw(m, t, 0x19) !== 0) continue;
        } else if (drawT(m, t, 0x32) !== 0) continue;
        const field = { 1: 0xc88, 2: 0xc8c, 3: 0xc90, 4: 0xc94, 5: 0xc98 }[kind];
        let v = rl(m, p, field ? m.i32(p + field) : 10);
        const c7 = m.i8(p + 0x7f5);
        const r1 = drawT(m, t, c7);
        const r2 = drawT(m, t, (0x16 - c7) | 0);
        if (r1 < r2) v = (v + (-1 - drawT(m, t, 8))) | 0;
        if (!flag60(m, p)) {
          if ((m.u16(p + 0x882) & 0x38) !== 0) v = (v + 1 + teamDraw(m, t, 3)) | 0;
        } else v = (v + 1 + drawT(m, t, 5)) | 0;
        if (best === 0 || v < bestV) { bestV = v; best = p; }
      }
      return best;
    }
    if (mode === 0) {
      let b4 = false, b5 = false, b6 = false;
      if (kind !== 1) {
        if (teamDraw(m, t, 4) === 0) {
          if (teamDraw(m, t, 0x14) === 0) b4 = true; else b5 = true;
        } else b6 = true;
      }
      for (const p of list(m, t)) {
        if (m.u8(p + 0x8a6) !== 1) continue;
        const f = m.u16(p + 0x882);
        if (f & 1) continue;
        const a = o => m.i32(p + o);
        let v;
        if (b4) {
          v = a(0xc10);
          if (!flag60(m, p) && v > 0xc) v = ftol(f64(m, D_12) - ((v - 0xc) | 0) * f64(m, D_HALF));
        } else if (kind === 1) {
          v = div(Math.imul(a(0xbe8), a(0xbb0)), 0x14);
          if (isKeeperLine(m, p) && !oneKeeperLine(m, t)) {
            if (a(0xbb8) === 0x14) v++;
            if (a(0x344) === 0x14) v++;
          } else {
            if (Q.hasFlag60(m, p)) v = softCap(m, v, 0x10, D_16);
            else if (A.flag882Any(m, p, 0xf)) v = softCap(m, v, 0xc, D_12);
            else v = softCap(m, v, 0xe, D_14);
            if (a(0xbb8) < 10) v--;
          }
          if (a(0xb94) < 10) v--;
          if ((f & 0x700) === 0) v--;
          v = capTo(m, v, a(0xb94), D_HALF);
        } else if (kind === 2) {
          v = a(0xb94);
          if (isKeeperLine(m, p) && !oneKeeperLine(m, t)) {
            if (a(0x348) === 0x14) v++;
            if (a(0x350) === 0x14) v++;
            if (((a(0x350) + a(0x348)) | 0) > 0x23) v++;
          }
          v = Q.hasFlag60(m, p) ? softCap(m, v, 0x10, D_16) : softCap(m, v, 0xc, D_12);
          if ((f & 0x700) === 0) v--;
          v = capTo(m, v, a(0xb8c), D_HALF);
        } else if (kind === 3) {
          v = a(0x348);
          if (isKeeperLine(m, p) && !oneKeeperLine(m, t)) {
            if (a(0x348) === 0x14) v++;
            if (a(0x350) === 0x14) v++;
            if (((a(0x350) + a(0x348)) | 0) > 0x23) v++;
          } else {
            v = Q.hasFlag60(m, p) ? softCap(m, v, 0x10, D_16) : softCap(m, v, 0xc, D_12);
          }
          if ((f & 0x700) === 0) v--;
          v = capTo(m, v, a(0xb8c), D_HALF);
        } else if (kind === 4) {
          v = div(Math.imul(a(0xbb8), a(0x34c)), 0x14);
          if (!Q.hasFlag60(m, p)) v = softCap(m, v, 0xf, D_15);
          else if (isKeeperLine(m, p) && !oneKeeperLine(m, t) && a(0xbac) > 0xf) v++;
          if ((f & 0x700) === 0) v--;
          v = capTo(m, v, a(0xb94), D_HALF);
        } else if (kind === 5) {
          v = a(0xbec);
          if (a(0x344) > 0xf) v++;
          else if (a(0x344) < 10) v--;
          if (isKeeperLine(m, p) && !oneKeeperLine(m, t)) {
            let u = (a(0x348) === 0x14 ? 1 : 0) + (a(0x350) === 0x14 ? 1 : 0) + (a(0xb8c) > 0xf ? 1 : 0) + (a(0xbe4) > 0xf ? 1 : 0);
            if (u > 3) u = 3;
            v = (v + u) | 0;
          } else {
            v = Q.hasFlag60(m, p) ? softCap(m, v, 0xf, D_15) : softCap(m, v, 0xe, D_14);
          }
          if ((f & 0x700) === 0) v--;
          v = capTo(m, v, a(0xb90), D_HALF);
        } else {
          v = rl(m, p, 10);
        }
        if (b5) {
          v = capTo(m, v, a(0xc0c), D_075);
          if (isKeeperLine(m, p) && a(0xbd0) > 0xf) v++;
        } else if (b6) {
          v = capTo(m, v, a(0xbc4), D_075);
        }
        const c7 = m.i8(p + 0x7f5);
        const r1 = drawT(m, t, c7);
        const r2 = drawT(m, t, (0x19 - c7) | 0);
        if (r1 < r2) {
          if (!isKeeperLine(m, p)) v = (v + (-3 - teamDraw(m, t, 8))) | 0;
          else v = (v + (-1 - teamDraw(m, t, 10))) | 0;
        }
        let g = m.u16(p + 0x882);
        if (!((g & 0x40) && (g & 0x700))) {
          if ((g & 0x60) === 0 && (m.u8(p + 0x884) & 0x60) === 0) {
            if ((g & 0xf) === 0) v = (v - teamDraw(m, t, 2)) | 0;
            else v = (v + (-1 - teamDraw(m, t, 3))) | 0;
          } else if (kind === 1) {
            if (teamDraw(m, t, 3) !== 0) v = (v + teamDraw(m, t, 2)) | 0;
          } else v = (v + teamDraw(m, t, 2)) | 0;
        } else if (kind === 1) v = (v + teamDraw(m, t, 2)) | 0;
        else v = (v + teamDraw(m, t, 3)) | 0;
        const c44 = a(0xc44), c40 = a(0xc40), s860 = m.i16(p + 0x860);
        if (s860 < ((0x19 - c40 - c44) | 0)) {
          if ((s860 < 0 && c40 < 6) || c44 < 6) v = (v - 5) | 0;
          else if (c44 < 0xb || c40 < 0xb) v = (v - 3) | 0;
          else v = (v - 1) | 0;
        }
        if (m.u32(p + 0x6c) !== 0) {
          const og = m.i8(m.u32(t + 0x28) + 0x4ac);
          if (teamDraw(m, t, a(0xc3c)) < ((og + 5) | 0)) v = (v - (og === 0 ? 3 : 5)) | 0;
        }
        if (isKeeperLine(m, p) && !oneKeeperLine(m, t) && a(0xba0) > 0xd) v = (v + teamDraw(m, t, 2)) | 0;
        g = m.u16(p + 0x882);
        if (!((g & 0x40) && (g & 0x700)) || oneKeeperLine(m, t)) {
          if ((g & 0x60) === 0 && (m.u8(p + 0x884) & 0x60) === 0) {
            if (a(0xbf4) > 0xd) v = (v + (-1 - teamDraw(m, t, (a(0xbf4) - 0xc) | 0))) | 0;
          } else if (a(0xbf4) > 0xf) v = (v + (-1 - teamDraw(m, t, (a(0xbf4) - 0xe) | 0))) | 0;
        } else if (a(0xbf4) > 0x10) v = (v + (-1 - teamDraw(m, t, (a(0xbf4) - 0xf) | 0))) | 0;
        const fit = (a(0xb4) - a(0xb8)) | 0;
        const kl = () => isKeeperLine(m, p), sum40 = () => ((a(0x350) + a(0x348)) | 0) === 0x28;
        let low = false;
        if (fit < 0x2423) low = true;
        else if (!kl() && sum40()) v++;
        else if (sum40() && kl()) v = (v + 3) | 0;
        else low = true;
        if (low) {
          if (fit < 8000) v = (v - 5) | 0;
          else if (fit < 0x222e) v = (v - 3) | 0;
          else if (fit < 9000) v = (v - 1) | 0;
        }
        if ((m.u8(p + 0x882) & 0x60) === 0 && (m.u8(p + 0x884) & 0x60) === 0) {
          if (m.i16(p + 0x80c) > ((teamDraw(m, t, 500) + 1) | 0)) v++;
        } else if (m.i16(p + 0x80c) > ((teamDraw(m, t, 500) + 1) | 0)) v = (v + 2) | 0;
        else if (m.i16(p + 0x80c) > ((teamDraw(m, t, 200) + 1) | 0)) v++;
        g = m.u16(p + 0x882);
        const x850 = a(0x850), x854 = () => a(0x854);   // +0x854 read where compared
        if (!((g & 0x40) && (g & 0x700))) {
          if ((g & 0x60) === 0 && (m.u8(p + 0x884) & 0x60) === 0) {
            if (x854() < Math.imul(x850, 2)) v = (v - 10) | 0;
            else if (x854() < Math.imul(x850, 3)) v = (v - 8) | 0;
            else if (x854() < Math.imul(x850, 4)) v = (v - 5) | 0;
          } else if (x854() < x850) v = (v - 0xf) | 0;
          else if (Math.imul(x854(), 4) < Math.imul(x850, 5)) v = (v - 0xc) | 0;
          else if (Math.imul(x854(), 3) < Math.imul(x850, 4)) v = (v - 8) | 0;
          else if (x854() < Math.imul(x850, 2)) v = (v - 5) | 0;
          else if (x854() < Math.imul(x850, 3)) v = (v - 3) | 0;
          else if (x854() < Math.imul(x850, 4)) v = (v - 1) | 0;
        } else if (x850 > 4) {
          if (x854() < x850) v = (v - 0xc) | 0;
          else if (Math.imul(x854(), 4) < Math.imul(x850, 5)) v = (v - 8) | 0;
          else if (Math.imul(x854(), 3) < Math.imul(x850, 4)) v = (v - 5) | 0;
          else if (x854() < Math.imul(x850, 2)) v = (v - 3) | 0;
          else if (Math.imul(x850, 4) < x854()) v++;
        }
        v = drawT(m, t, v);
        const u = m.u8(m.u32(p + 0xc60) + 0xe);
        if (u !== 0) v = (v - Math.imul(Math.imul((teamDraw(m, t, 5) + 2) | 0, u), u)) | 0;
        if (best !== 0 && v <= bestV) continue;
        best = p; bestV = v;
      }
      return best;
    }
    if (mode === 1) {
      if (kind === 4 || kind === 5) return 0;
      for (const p of list(m, t)) {
        if (m.u8(p + 0x8a6) !== 1 || (m.u8(p + 0x882) & 1) !== 0 || p === (exclude >>> 0)) continue;
        let v;
        if (kind === 1) {
          v = m.i32(p + 0xbc0);
          if (!(A.flag882Wide(m, p) & 0xffff) && !(OL.flagsWideForward(m, p) & 0xffff)) v = ftol(v * f64(m, D_075));
        } else if (kind < 2 || kind > 3) {
          v = rl(m, p, 10);
        } else {
          v = m.i32(p + 0xbbc);
          const x = m.i32(p + 0xba8);
          if (x < v) v = ftol((v - f64(m, D_075) * x) + x);
        }
        const c7 = m.i8(p + 0x7f5);
        const ra = teamDraw(m, t, (0x18 - c7) | 0);
        const rb = teamDraw(m, t, c7);
        if (rb < ra) v = (v + (-1 - teamDraw(m, t, 8))) | 0;
        if (m.i32(p + 0xba0) > 0xf) v = (v + teamDraw(m, t, 2)) | 0;
        const bbc = m.i32(p + 0xbbc);
        if (bbc >= 0x10) v = (v + teamDraw(m, t, 3)) | 0;
        else if (bbc > 10) v = (v + teamDraw(m, t, 2)) | 0;
        let n = 0;
        if (Q.hasFlag60(m, p)) n = 4;
        else {
          const f = m.u16(p + 0x882);
          if (f & 0x38) n = (f & 0x700) ? 6 : 7;
          else if (A.flag882Any(m, p, 6)) n = (f & 0x700) ? 2 : 3;
        }
        if (n) v = (v + teamDraw(m, t, n)) | 0;
        v = teamDraw(m, t, v);
        if (best !== 0 && v <= bestV) continue;
        best = p; bestV = v;
      }
      return best;
    }
    return best;
  }

  // ---- the rating parts (008fe8e0 .. 00900010), called per player by 0095ff40

  const s16 = v => i16(v);
  // played at all: on the pitch now (+0x8a6 == 1) or a minute in the record
  const played = (m, p) => {
    if (m.u8(p + 0x8a6) === 1) return true;
    const r = m.u32(p + 0xc60);
    return m.u8(r + 0x20) !== 0 || m.u8(r + 0x21) !== 0 || m.u8(r + 0x1d) !== 0;
  };
  // the minutes figure the counts are scaled by (record +0x20, +0x21,
  // +0x1f as 90 or 120 less it, +0x1d), or null when none is set
  function minutesOf(m, p) {
    const r = m.u32(p + 0xc60);
    if (m.u8(r + 0x20) !== 0) return m.i8(r + 0x20);
    if (m.u8(r + 0x21) !== 0) return m.i8(r + 0x21);
    const c = m.i8(r + 0x1f);
    if (c !== 0) return c < 0x5b ? 0x5a - c : 0x78 - c;
    if (m.u8(r + 0x1d) !== 0) return m.i8(r + 0x1d);
    return null;
  }
  const scaleByte = (b, s) => div(Math.imul(b, s), 0x5a) & 0xff;
  // the opponent's reputation is not 750 over his team's, and a draw below
  // +0xc3c is under the opponent's goals plus 10
  const pressed = (m, p) => m.u32(p + 0x6c) !== 0 &&
    m.i16(m.u32(p + 0x70) + 0x24) < ((m.i16(m.u32(p + 0x6c) + 0x24) + 0x2ee) | 0) &&
    rl(m, p, m.i32(p + 0xc3c)) < ((m.i8(m.u32(p + 0x70) + 0x4ac) + 10) | 0);
  // two draws below 11 and the third case of the 008fe8e0 family: 0 under
  // `lo`, else 1 one time in three. n is a byte sum taken unsigned
  // (movzx at 008fed19, 008ff1c8, 008ffa24): an attribute byte below 0
  // draws below 0x80 .. 0xff, not below a negative bound.
  function bonusCount(m, p, n, lo, k1) {
    if (rl(m, p, n) < 0xb) {
      if (rl(m, p, n) < lo) return 0;
      return rl(m, p, 3) !== 0 ? 0 : 1;
    }
    return rl(m, p, k1) & 0xff;
  }

  // the table at esp-0x24 on entry, indexed at 008feb67 [esp+edi+0x18]
  const tabPass = m => stackTable(m, 0x008fe8e0, -0x24);
  // 008fe8e0: passes (record +0x32 tried, +0x33 completed, +0x34 key ones)
  function ratePasses(m, p) {
    if (!played(m, p)) return;
    const a = o => m.i32(p + o);
    let s9 = s16(Math.imul(m.i16(p + 0x80c), 0x32));
    let v = (a(0xbbc) + 4) | 0;
    const g = rl(m, p, m.i8(p + 0x7f5));
    m.w32(LAST_DRAW, g);
    if (g < rl(m, p, 5)) v = (a(0xbbc) + 2) | 0;
    let f = m.u16(p + 0x882);
    if ((f & 1) === 0) {
      if ((f & 0x38) === 0) {
        if ((f & 6) === 0) { if (flag60(m, p)) v--; }
        else if ((f & 0x700) === 0) v = (v - 3) | 0;
        else { v = (v - 2) | 0; if (v < 0xd) v = 0xd; }
      } else if (f & 0x700) {
        v = a(0xbac) < 0x1d ? (a(0xbac) > 0x14 ? v + 2 : v + 1) : v + 3;
        if (v < 0xf) v = 0xf;
      }
    } else { v = (v - 4) | 0; if (v > 0xf) v = 0xf; }
    const ba0 = a(0xba0);
    if (ba0 >= 0x1d) v += 3; else if (ba0 >= 0x15) v += 2; else if (ba0 > 10) v += 1;
    if (m.i16(m.u32(p + 0x6c) + 0x24) < s9) v++;
    if (((rl(m, p, 0x4b) + 0x32) | 0) < s9) v++;
    v = (v + m.u8(m.u32(p + 0xc60) + 0x14)) | 0;
    const c40 = a(0xc40), c44 = a(0xc44), s860 = m.i16(p + 0x860);
    if (s860 < ((0x28 - c40 - c44) | 0)) {
      if (s860 < ((0x1e - c40 - c44) | 0)) v--;
      if (c40 < 6 || c44 < 6) v = (v - 2) | 0; else v--;
    }
    if (pressed(m, p)) {
      if (a(0xc3c) < 6) v = (v - (a(0xc40) < 6 ? 3 : 2)) | 0;
      else v--;
    }
    if (v < 0) v = 0; else if (v > 0x22) v = 0x22;
    let b7 = tabPass(m)[v];
    b7 = (b7 + rl(m, p, b7 >> 2)) & 0xff;
    f = m.u16(p + 0x882);
    s9 = (f & 1) ? 0x37 : ((f & 6) ? 0x5a : ((f & 0x38) ? 0x4b : 0x46));
    if ((f & 0x700) === 0) s9 = s16(s9 - 5);
    if (a(0xba0) > 0x14) s9 = s16(s9 + 0x14 - a(0xba0));
    if (a(0xb94) > 0x19) s9 = s16(s9 - 0x19 + a(0xb94));
    s9 = s16(s9 + ((a(0xbbc) - 0xf) >> 1));
    if (s860 < ((0x19 - c40 - c44) | 0)) {
      if ((s860 < 0 && c40 < 6) || c44 < 6) s9 = s16(s9 - 5 - rl(m, p, 6));
      else s9 = s16(s9 - rl(m, p, 6));
    }
    if (pressed(m, p)) s9 = s16(s9 - 1 - rl(m, p, 6));
    if (b7 >= 0x3d) s9 = s16(s9 - 2 - rl(m, p, 6));
    else if (b7 > 0x28) s9 = s16(s9 - rl(m, p, 6));
    if (s9 >= 0x60) s9 = 0x5f; else if (s9 < 0x19) s9 = 0x19;
    const s4 = rl(m, p, 10);
    const l28 = s16(s9 - s4 + rl(m, p, 5));
    const c3 = (f & 1) ? 0 : ((f & 6) ? ((f & 0x700) ? 1 : 2) : ((f & 0x38) ? 3 : 1));
    const b8 = (c3 + m.u8(m.u32(p + 0xc60) + 0x14)) & 0xff;
    let l2a = bonusCount(m, p, u8(m.u8(p + 0xba0) + b8), 6, b8 + 1);
    const s = minutesOf(m, p);
    if (s !== null && s !== -1 && s < 0x5a) {
      b7 = scaleByte(b7, s);
      if (s > 5) b7 = (b7 + rl(m, p, 5)) & 0xff;
      l2a = scaleByte(l2a, s);
    }
    const r = m.u32(p + 0xc60);
    m.w8(r + 0x32, b7);
    m.w8(r + 0x33, div(Math.imul(l28, b7), 100));
    m.w8(r + 0x34, m.u8(r + 0x14) + l2a);
    const tr = m.u32(m.u32(p + 0x6c) + 0x628);
    add16(m, tr + 0x1e, m.u8(r + 0x32));
    add16(m, tr + 0x20, m.u8(r + 0x33));
    let a8c = (m.i32(p + 0xa8c) + s16(m.u8(r + 0x34) * 500)) | 0;
    m.w32(p + 0xa8c, a8c);
    f = m.u16(p + 0x882);
    let k;
    if ((f & 6) === 0) {
      if (f & 1) {
        a8c = (s16(m.u8(r + 0x32) * -7) + a8c) | 0;
        m.w32(p + 0xa8c, (s16(m.u8(r + 0x33) * 10) + a8c) | 0);
        return;
      }
      k = s16(m.u8(r + 0x32) * -10);
    } else k = s16(m.u8(r + 0x32) * -0x11);
    m.w32(p + 0xa8c, (k + a8c) | 0);
    m.w32(p + 0xa8c, (s16(m.u8(r + 0x33) * 0x19) + k + a8c) | 0);
  }

  // the table at esp-0x24 on entry, indexed at 008ff0a6 [esp+eax+0x10]
  const tabTackle = m => stackTable(m, 0x008fef20, -0x24);
  // 008fef20: tackles (record +0x35 tried, +0x36 won, +0x37 key ones)
  function rateTackles(m, p) {
    if (!played(m, p)) return;
    const a = o => m.i32(p + o);
    let f = m.u16(p + 0x882);
    const bdc = m.u8(p + 0xbdc);
    const oppRec = () => m.u32(m.u32(p + 0x70) + 0x628);
    let c = bdc;
    if ((f & 1) === 0) {
      if ((f & 0x38) === 0) {
        if ((f & 6) === 0) {
          if (flag60(m, p)) { c = (bdc - 3) & 0xff; if (i8(c) > 10) c = 10; }
        } else {
          const b11 = m.u8(oppRec() + 0x11);
          if ((f & 0x700) === 0) c = (bdc + (b11 > 10 ? 2 : 1)) & 0xff;
          else c = (bdc + (b11 > 10 ? 5 : 4)) & 0xff;
        }
      } else c = (bdc + ((f & 0x700) === 0 ? -2 : -1)) & 0xff;
    } else if (i8(bdc) > 0xe) c = 0xe;
    const ba4 = a(0xba4);
    if (ba4 >= 0x1d) c = (c + 3) & 0xff; else if (ba4 >= 0x15) c = (c + 2) & 0xff; else if (ba4 > 10) c = (c + 1) & 0xff;
    if (a(0xbac) > 0x14) c = (c + 1) & 0xff;
    let ci = i8(c);
    if (ci < 0) ci = 0; else if (ci > 0x22) ci = 0x22;
    let b8 = tabTackle(m)[ci];
    b8 = (b8 + rl(m, p, b8 >> 2)) & 0xff;
    f = m.u16(p + 0x882);
    let c5 = (f & 1) ? 0x5a : ((f & 6) ? 0x4b : ((f & 0x38) ? 0x41 : 0x23));
    if ((f & 0x700) === 0) c5 = (c5 - 5) & 0xff;
    if (a(0xba4) > 0x14) c5 = (c5 + m.u8(p + 0xba4) - 0x14) & 0xff;
    let b9 = (c5 + m.u8(p + 0xbdc) - 10) & 0xff;
    const orr = oppRec();
    const b2 = m.u8(orr + 0x11);
    if (b2 >= 0xb) b9 = (b9 - 10) & 0xff; else if (b2 > 6) b9 = (b9 - 5) & 0xff;
    if (m.u8(orr + 0x12) < 3) b9 = (b9 + 5) & 0xff;
    const og = m.i8(m.u32(p + 0x70) + 0x4ac);
    if (og >= 3) b9 = (b9 - 5) & 0xff; else if (og === 0) b9 = (b9 + 5) & 0xff;
    if (b9 > 0x5f) b9 = 0x5f;
    const s6 = rl(m, p, 10);
    let l28 = s16(b9 - s6 + rl(m, p, 5));
    if (l28 < 0) l28 = 0;
    f = m.u16(p + 0x882);
    let k;
    if (f & 1) k = 0;
    else if ((f & 6) === 0) k = (f & 0x38) ? 1 : 0;
    else {
      k = 2;
      if (f & 0x700) {
        k = 3;
        if (m.u8(oppRec() + 0x11) > 10) {
          const g = m.i8(m.u32(p + 0x70) + 0x4ac);
          if (g === 0) k = 5; else if (g < 2) k = 4;
        }
      }
    }
    let l2a = bonusCount(m, p, u8(m.u8(p + 0xbdc) + k), 5, i8(k + 1));
    const s = minutesOf(m, p);
    if (s !== null && s !== -1 && s < 0x5a) {
      b8 = scaleByte(b8, s);
      if (s > 8) b8 = (b8 + rl(m, p, 4)) & 0xff;
      l2a = scaleByte(l2a, s);
    }
    const r = m.u32(p + 0xc60);
    m.w8(r + 0x35, b8);
    m.w8(r + 0x36, div(Math.imul(l28, b8), 100));
    m.w8(r + 0x37, l2a);
    const tr = m.u32(m.u32(p + 0x6c) + 0x628);
    add16(m, tr + 0x22, m.u8(r + 0x35));
    add16(m, tr + 0x24, m.u8(r + 0x36));
    let a8c = (m.i32(p + 0xa8c) + s16(m.u8(r + 0x37) * 0x113)) | 0;
    m.w32(p + 0xa8c, a8c);
    f = m.u16(p + 0x882);
    const [x, y] = (f & 6) ? [-0x32, 0x55] : ((f & 1) === 0 ? [-0x19, 0x28] : [-100, 0x7d]);
    a8c = (s16(m.u8(r + 0x35) * x) + a8c) | 0;
    m.w32(p + 0xa8c, a8c);
    m.w32(p + 0xa8c, (s16(m.u8(r + 0x36) * y) + a8c) | 0);
  }

  // the table at esp-0x24 on entry, indexed at 008ff579 [esp+edx+0x14]
  const tabShot = m => stackTable(m, 0x008ff3f0, -0x24);
  // 008ff3f0: shots (record +0x30 taken, +0x31 on target); outfield only.
  // The set-piece taker (008ff... through MATCH_TEAM::pick_restart_taker
  // with MATCH +0x5ec4 set to 1 around the call) gets one more.
  function rateShots(m, p) {
    if (!played(m, p)) return;
    const mt = m.u32(p + 0x68);
    m.w32(mt + 0x5ec4, 1);
    const taker = m.u32(p + 0x788) === 0 ? 0 : RT.pickRestartTaker(m, m.u32(p + 0x6c), 0);
    m.w32(mt + 0x5ec4, 0);
    const f = m.u16(p + 0x882);
    let c = m.u8(p + 0xbc0);
    if (f & 1) return;
    if ((f & 0x38) === 0) {
      if ((f & 6) === 0) { if (flag60(m, p)) c = (c - 4) & 0xff; }
      else c = (c + ((f & 0x700) === 0 ? -3 : -4)) & 0xff;
    } else if ((f & 0x700) === 0) {
      const ba4 = m.i32(p + 0xba4);
      if (ba4 >= 0x1d) c = (c + 1) & 0xff; else if (ba4 < 0x14) c = (c - 1) & 0xff;
    } else c = (c - 2) & 0xff;
    const isTaker = m.u32(p + 0x788) !== 0 && taker === p;
    if (isTaker) c = (c + 4) & 0xff;
    let ci = i8(c);
    if (ci < 0) ci = 0; else if (ci > 0x22) ci = 0x22;
    let b4 = rl(m, p, tabShot(m)[ci] + (isTaker ? 1 : 0)) & 0xff;
    const l25 = m.i32(p + 0xba4) > 0xf ? (m.u8(p + 0xba4) + 0x19) & 0xff : 0x28;
    const bc0 = m.u8(p + 0xbc0);
    const s5 = rl(m, p, 10);
    let s6 = s16(((bc0 + l25 - 10) & 0xff) - s5 + rl(m, p, 10));
    if (s6 < 0) s6 = 0;
    const s = minutesOf(m, p);
    if (s !== null && s !== -1 && s < 0x5a) {
      b4 = scaleByte(b4, s);
      if (s > 10) b4 = (b4 + rl(m, p, 2)) & 0xff;
    }
    const r = m.u32(p + 0xc60);
    add8(m, r + 0x30, b4);
    add8(m, r + 0x31, div(Math.imul(s6, b4), 100));
    const a8c = (m.i32(p + 0xa8c) + s16(m.u8(r + 0x30) * -0x19)) | 0;
    m.w32(p + 0xa8c, a8c);
    m.w32(p + 0xa8c, (s16(m.u8(r + 0x31) * 0x4b) + a8c) | 0);
  }

  // the table at esp-0x24 on entry, indexed at 008ff8f7 [esp+eax+0x14]
  const tabCross = m => stackTable(m, 0x008ff6e0, -0x24);
  // 008ff6e0: crosses (record +0x38 tried, +0x39 completed, +0x3a key ones)
  function rateCrosses(m, p) {
    if (!played(m, p)) return;
    const a = o => m.i32(p + o);
    let f = m.u16(p + 0x882);
    let c = m.u8(p + 0xbe8);
    const oppRec = () => m.u32(m.u32(p + 0x70) + 0x628);
    const ownRec = () => m.u32(m.u32(p + 0x6c) + 0x628);
    if ((f & 1) === 0) {
      let low = null;
      if ((f & 0x38) === 0) {
        if ((f & 6) === 0) {
          if (flag60(m, p)) {
            const bb0 = a(0xbb0);
            if (bb0 >= 0x1d) c = (c + 1) & 0xff;
            else if (bb0 >= 0x10) { /* keep */ } else if (bb0 < 10) c = (c - 4) & 0xff;
            else c = (c + (bb0 < 0xf ? -2 : -1)) & 0xff;
            if (a(0xba4) < 0x14) c = (c - 1) & 0xff;
            const or = ownRec();
            if (m.u8(or + 0x11) < 6) c = (c - 1) & 0xff;
            low = m.u8(or + 0x12) < 3;
          }
        } else {
          let more;
          if ((f & 0x700) === 0) { c = (c - 1) & 0xff; more = a(0xbb0) > 0xf; }
          else { c = (c + 2) & 0xff; more = true; }
          if (more && m.u8(oppRec() + 0x11) > 10) c = (c + 1) & 0xff;
          if (a(0xba4) > 0x19) c = (c + 1) & 0xff;
          const bb0 = a(0xbb0);
          if (bb0 >= 0x1d) c = (c + 3) & 0xff; else if (bb0 >= 0x15) c = (c + 1) & 0xff; else if (bb0 < 0xf) c = (c - 1) & 0xff;
          const or = oppRec();
          if (m.u8(or + 0x11) < 6) c = (c - 2) & 0xff;
          else if (m.u8(or + 0x11) < 10) c = (c - 1) & 0xff;
          low = m.u8(or + 0x12) < 3;
        }
        if (low) c = (c - 1) & 0xff;
      } else {
        c = (c + ((f & 0x700) === 0 ? -4 : 1)) & 0xff;
        if (a(0xbb0) < 0xf) c = (c - 2) & 0xff;
      }
    } else if (m.u8(oppRec() + 0x11) > 10) c = (c + 1) & 0xff;
    let ci = i8(c);
    if (ci < 0) ci = 0; else if (ci > 0x22) ci = 0x22;
    let b11 = tabCross(m)[ci];
    const add = rl(m, p, b11 >> 2);
    f = m.u16(p + 0x882);
    b11 = (b11 + add) & 0xff;
    let l2e = (f & 1) ? 0x55 : ((f & 6) ? 0x4b : ((f & 0x38) ? 0x41 : 0x23));
    if ((f & 0x700) === 0) l2e = (l2e - 5) & 0xff;
    const ba4 = m.u8(p + 0xba4), bb0 = m.u8(p + 0xbb0), bb8 = m.u8(p + 0xbb8);
    const s8 = rl(m, p, 10);
    const s9 = rl(m, p, 5);
    let l2c = s16(((bb8 + bb0 + ba4 + l2e - 0x32) & 0xff) - s8 + s9);
    if (l2c >= 0x65) l2c = 100; else if (l2c < 0) l2c = 0;
    f = m.u16(p + 0x882);
    let k;
    const byGoals = (hi, lo) => {
      if (m.u8(oppRec() + 0x11) > 10) {
        const g = m.i8(m.u32(p + 0x70) + 0x4ac);
        if (g === 0) return hi;
        if (g < 2) return lo;
      }
      return null;
    };
    if ((f & 1) === 0) {
      if ((f & 6) === 0) k = (f & 0x38) === 0 ? 1 : ((f & 0x700) !== 0 ? 1 : 0);
      else {
        k = 2;
        if (f & 0x700) { k = 3; const b = byGoals(5, 4); if (b !== null) k = b; }
      }
    } else { k = 2; const b = byGoals(4, 3); if (b !== null) k = b; }
    let l2e2 = bonusCount(m, p, u8(m.u8(p + 0xbe8) + k), 5, i8(k + 1));
    const s = minutesOf(m, p);
    if (s !== null && s !== -1 && s < 0x5a) {
      b11 = scaleByte(b11, s);
      if (s > 10) b11 = (b11 + rl(m, p, 2)) & 0xff;
      l2e2 = scaleByte(l2e2, s);
    }
    const r = m.u32(p + 0xc60);
    m.w8(r + 0x38, b11);
    m.w8(r + 0x39, div(Math.imul(l2c, b11), 100));
    m.w8(r + 0x3a, l2e2);
    const tr = ownRec();
    add16(m, tr + 0x26, m.u8(r + 0x38));
    add16(m, tr + 0x28, m.u8(r + 0x39));
    let a8c = (m.i32(p + 0xa8c) + s16(m.u8(r + 0x3a) * 0x113)) | 0;
    m.w32(p + 0xa8c, a8c);
    f = m.u16(p + 0x882);
    const [x, y] = (f & 6) ? [-0x32, 0x41] : ((f & 1) === 0 ? [-0x19, 0x28] : [-100, 0x7d]);
    a8c = (s16(m.u8(r + 0x38) * x) + a8c) | 0;
    m.w32(p + 0xa8c, a8c);
    m.w32(p + 0xa8c, (s16(m.u8(r + 0x39) * y) + a8c) | 0);
  }

  // the table at esp-0x24 on entry, indexed at 008ffd92 [esp+eax+8]
  const tabFoul = m => stackTable(m, 0x008ffc50, -0x24);
  // 008ffc50: fouls (record +0x16 = a draw plus the cards +0x19), counted
  // for his team (record +0x16) and against the opponent (+0x14)
  function rateFouls(m, p) {
    if (!played(m, p)) return;
    const f = m.u16(p + 0x882);
    let c = m.u8(p + 0xbc8);
    if (f & 1) c = (c - 4) & 0xff;
    else if ((f & 0x38) === 0) {
      if (f & 6) c = (c - 1) & 0xff;
      else if (flag60(m, p)) c = (c - 2) & 0xff;
    } else c = (c + ((f & 0x700) !== 0 ? -1 : -2)) & 0xff;
    const bb4 = m.i32(p + 0xbb4);
    if (bb4 > 0x19) c = (c + 2) & 0xff;
    if (bb4 >= 0x15) c = (c + 1) & 0xff;
    else if (bb4 < 10) c = (c - 2) & 0xff;
    else if (bb4 < 0xf) c = (c - 1) & 0xff;
    let ci = i8(c);
    if (ci < 0) ci = 0; else if (ci > 0x22) ci = 0x22;
    const r = m.u32(p + 0xc60);
    const v = (rl(m, p, tabFoul(m)[ci] + 1) + m.u8(r + 0x19)) & 0xff;
    m.w8(r + 0x16, v);
    add8(m, m.u32(m.u32(p + 0x6c) + 0x628) + 0x16, v);
    add8(m, m.u32(m.u32(p + 0x70) + 0x628) + 0x14, v);
    add32(m, p + 0xa8c, s16(m.u8(r + 0x16) * -0x23));
  }

  // the table at esp-0x24 on entry, indexed at 008fff70 [esp+edx+8]
  const tabOffside = m => stackTable(m, 0x008ffdf0, -0x24);
  // 008ffdf0: offsides (record +0x18; team record +0x17); outfield only
  function rateOffsides(m, p) {
    if (!played(m, p)) return;
    const neg = (-m.u8(p + 0xb94)) & 0xff;
    let c = (neg + 0x1e) & 0xff;
    const f = m.u16(p + 0x882);
    if (f & 1) return;
    let fit = null;
    if ((f & 0x38) === 0) {
      if ((f & 6) === 0) {
        if (flag60(m, p)) {
          c = (neg + (m.i32(p + 0xbac) > 0x14 ? 0x1e : 0x1d)) & 0xff;
          fit = (m.i32(p + 0xb4) - m.i32(p + 0xb8)) | 0;
        }
      } else {
        if (rl(m, p, 8) !== 0) return;
        c = (neg + 0x18) & 0xff;
      }
    } else if (!flag60(m, p)) c = (neg + 0x1a) & 0xff;
    else { fit = (m.i32(p + 0xb4) - m.i32(p + 0xb8)) | 0; c = (neg + 0x1c) & 0xff; }
    if (fit !== null && fit < 8000) c = (c + 1) & 0xff;
    let ci = i8(c);
    if (ci < 0) ci = 0; else if (ci > 0x22) ci = 0x22;
    let v = tabOffside(m)[ci];
    let dec;
    const g = m.u16(p + 0x882);
    if ((g & 0x78) === 0 && (m.u8(p + 0x884) & 0x60) === 0) {
      if ((g & 6) === 0) dec = false;
      else {
        v = rl(m, p, v) & 0xff;
        if (v === 0) dec = false;
        else {
          if (m.i32(p + 0x348) < 0xf) v = (v - 1) & 0xff;
          dec = v !== 0 && m.i32(p + 0xbac) <= 0xe;
        }
      }
    } else {
      v = rl(m, p, v) & 0xff;
      dec = v !== 0 && (m.i32(p + 0x348) <= 0xe || m.i32(p + 0xbac) <= 0xe);
    }
    if (dec) v = (v - 1) & 0xff;
    const r = m.u32(p + 0xc60);
    m.w8(r + 0x18, v);
    add8(m, m.u32(m.u32(p + 0x6c) + 0x628) + 0x17, v);
    add32(m, p + 0xa8c, s16(m.u8(r + 0x18) * -0x2d));
  }

  // the table at esp-0x24 on entry, indexed at 009001a0 [esp+edx+0xc]
  const tabChance = m => stackTable(m, 0x00900010, -0x24);
  // 00900010: chances made (record +0x15); outfield only
  function rateChances(m, p) {
    if (!played(m, p)) return;
    const neg = (-m.u8(p + 0xbec)) & 0xff;
    let c = (neg + 0x1e) & 0xff;
    const f = m.u16(p + 0x882);
    if (f & 1) return;
    let fit = null;
    if ((f & 0x38) === 0) {
      if ((f & 6) === 0) {
        if (flag60(m, p)) {
          const ba4 = m.i32(p + 0xba4);
          c = (neg + (ba4 >= 0x15 ? 0x1e : (ba4 < 10 ? 0x1c : 0x1d))) & 0xff;
          if (m.i32(p + 0xbac) < 10) c = (c - 1) & 0xff;
          fit = (m.i32(p + 0xb4) - m.i32(p + 0xb8)) | 0;
        }
      } else {
        if (rl(m, p, 8) !== 0) return;
        c = (neg + 0x18) & 0xff;
      }
    } else if (!flag60(m, p)) c = (neg + 0x1a) & 0xff;
    else { fit = (m.i32(p + 0xb4) - m.i32(p + 0xb8)) | 0; c = (neg + 0x1c) & 0xff; }
    if (fit !== null && fit < 8000) c = (c + 1) & 0xff;
    let ci = i8(c);
    if (ci < 0) ci = 0; else if (ci > 0x22) ci = 0x22;
    let v;
    let dec;
    if ((m.u8(p + 0x882) & 0x60) === 0 && (m.u8(p + 0x884) & 0x60) === 0) {
      v = rl(m, p, tabChance(m)[ci]) & 0xff;
      if (v === 0) dec = false;
      else {
        if (m.i32(p + 0x348) < 0xf) v = (v - 1) & 0xff;
        dec = v !== 0 && m.i32(p + 0xbac) < 0xf;
      }
    } else {
      v = rl(m, p, tabChance(m)[ci]) & 0xff;
      dec = v !== 0 && (m.i32(p + 0x348) <= 9 || m.i32(p + 0xbac) < 10);
    }
    if (dec) v = (v - 1) & 0xff;
    const r = m.u32(p + 0xc60);
    m.w8(r + 0x15, v);
    if (!isKeeperLine(m, p)) add32(m, p + 0xa8c, i16(ftol(Math.imul(m.u8(r + 0x15), 0x4b) * f64(m, D_HALF))));
    else add32(m, p + 0xa8c, s16(m.u8(r + 0x15) * 0x4b));
  }

  // ---- 0095ff40: the ratings of a team at the end ---------------------------

  function rateTeam(m, t) {
    const opp = m.u32(t + 0x28);
    for (const p of list(m, t)) {
      m.w32(p + 0xa8c, 0x1676);
      ratePasses(m, p); rateTackles(m, p); rateShots(m, p); rateCrosses(m, p);
      rateFouls(m, p); rateOffsides(m, p); rateChances(m, p);
      const rec = () => m.u32(p + 0xc60);
      const a8c = () => m.i32(p + 0xa8c);
      const mc = v => A.moraleChange(m, p, v | 0);
      const bf = m.u8(rec() + 0xf);
      if (bf === 0) {
        if (m.u8(p + 0x882) & 1) {
          if (a8c() > 0x1963) mc(0x2ee); else m.w32(p + 0xa8c, 0x1c52);
        }
      } else mc(bf * 0xfa);
      let f = m.u16(p + 0x882);
      if (f & 0xf) {
        if ((f & 6) === 0 || m.i8(opp + 0x4ac) !== 0) {
          if (m.i8(opp + 0x4ac) < 2) mc(0xfa);
        } else if (a8c() < 6000) m.w32(p + 0xa8c, 0x1a5e);
        else mc(0x2ee);
      }
      const b14 = m.u8(rec() + 0x14);
      if (b14 !== 0 && a8c() < i16((b14 + 10) * 0x28a)) mc(b14 * 0x1f9);
      const be = m.u8(rec() + 0xe);
      if (be === 0 || i16(be * 0x339 + 0x1a5e) <= a8c()) {
        f = m.u16(p + 0x882);
        if (((f & 0x60) || (m.u8(p + 0x884) & 0x60)) && m.u8(t + 0x4ac) !== 0) {
          const ahead = Q.teamCompare(m, t, 0, true) & 0xff;
          if (!((f & 0x40) && (f & 0x700))) mc(ahead ? 0xfa : 0x7d);
          else mc(ahead ? 500 : 0xfa);
        }
      } else {
        f = m.u16(p + 0x882);
        const x = be * 0x339;
        if ((f & 0x40) && (f & 0x700)) mc(x);
        else if (f & 6) mc(ftol(x * f64(m, D_HALF)));
        else mc(ftol(x * f64(m, D_FF40)));
      }
      const be2 = m.u8(rec() + 0xe);
      if (be2 !== 0 && a8c() < 0x1a5e) mc(be2 * 500);
      const s = m.i16(p + 0x8a4);
      if (s >= 0xa1) {
        const d = a8c() < 6000 ? drawT(m, t, 0x2ee) + 0xfa : drawT(m, t, 0xfa) + 0xfa;
        add32(m, p + 0xa8c, d);
      } else if (s > 0x78) {
        const d = a8c() < 6000 ? drawT(m, t, 500) + 0xfa : drawT(m, t, 0xfa) + 0x7d;
        add32(m, p + 0xa8c, d);
      }
      const c6 = m.i8(p + 0x7f5);
      if (m.u8(rec() + 0xe) === 0 && m.u8(rec() + 0x14) === 0) {
        const r1 = drawT(m, t, c6);
        const r2 = drawT(m, t, (0x18 - c6) | 0);
        if (r1 < r2) add32(m, p + 0xa8c, (-0x15e - drawT(m, t, 0x2ee)) | 0);
      }
    }
  }

  // ---- 008ddcf0: the quick driver -----------------------------------------

  // the shoot-out of the quick path (008ddcf0 from 008df16b): takers in
  // turn from each side's list (+0x5a4, next +0x5d4, count +0x5d0), a
  // draw on the taker against one on the keeper facing him (008f74b0),
  // a MATCH_STATS record (8 missed, 7 scored) at the minute's ticks.
  function shootout(m, mt) {
    const home = () => m.u32(mt + 0x88), away = () => m.u32(mt + 0x8c);
    const st = m.u32(mt + 0x90);
    m.w8(away() + 0x4b1, 0);
    m.w8(home() + 0x4b1, 0);
    OS.lineUpTakers(m, home());
    OS.lineUpTakers(m, away());
    for (;;) {
      let t = m.u32(mt + 0x88 + 4 * m.i32(mt + 0x42690));
      const i = m.i32(t + 0x5d4);
      const tk = m.u32(t + 0x5a4 + 4 * i);
      m.w32(t + 0x5d4, (i + 1) | 0);
      t = m.u32(mt + 0x88 + 4 * m.i32(mt + 0x42690));
      if (m.i32(t + 0x5d4) === m.i32(t + 0x5d0)) m.w32(t + 0x5d4, 0);
      m.w32(mt + 0x42690, (1 - m.i32(mt + 0x42690)) | 0);
      if (tk === 0) {
        add8(m, st + 0x6f, 1);
        if (m.u8(st + 0x6f) === m.u8(st + 0x75)) add8(m, st + 0x6f, 1);
        break;
      }
      const r1 = drawM(m, mt, (m.i32(tk + 0xc14) + 0x14) | 0);
      const kp = A.sidePlayer(m, tk);
      const r2 = drawM(m, mt, m.i32(kp + 0xbe4));
      const minute = m.i32(mt + 0x6b4);
      const ticks = minuteTicks(m, mt, minute);
      if (r1 > 5 && r1 > div(r2, 2)) {
        A.appendRecord18(m, m.u32(mt + 0x90), m.u8(tk + 0x74), m.u8(tk + 0x830), 7, minute & 0xff, ticks, -1, -1);
        add8(m, m.u32(tk + 0x6c) + 0x4b1, 1);
        add8(m, (m.u32(mt + 0x90) + 0x6f + Math.imul(m.i8(tk + 0x74), 6)) >>> 0, 1);
        add8(m, m.u32(m.u32(tk + 0x6c) + 0x628) + 10, 1);
      } else {
        A.appendRecord18(m, m.u32(mt + 0x90), m.u8(tk + 0x74), m.u8(tk + 0x830), 8, minute & 0xff, ticks, -1, -1);
      }
      add8(m, m.u32(tk + 0x6c) + 0x4b2, -1);
      const aw = away(), hm = home();
      const h1 = m.i8(hm + 0x4b1);
      if (((m.i8(aw + 0x4b2) + m.i8(aw + 0x4b1)) | 0) < h1) break;
      const c8 = m.i8(hm + 0x4b2);
      if (((c8 + h1) | 0) < m.i8(aw + 0x4b1)) break;
      if (c8 === 0 && m.i8(aw + 0x4b2) === 0) { m.w8(aw + 0x4b2, 1); m.w8(hm + 0x4b2, 1); }
    }
    OS.shootoutOver(m, mt);
  }

  // One chance of the minute (from 008ddfae). Returns true when it ended
  // in a goal (the minute loop then stops).
  function chance(m, mt) {
    const home = m.u32(mt + 0x88), away = m.u32(mt + 0x8c);
    const strength = t => ftol(m.i32(t + 0x618) * f64(m, D_QUARTER) + f64(m, D_SHOTS));
    const na = strength(away), nh = strength(home);
    const dA = drawM(m, mt, na), dH = drawM(m, mt, nh);
    const s10 = m.i16(mt + 0x6bc);
    let att, def;
    if (dH < ((s10 + dA) | 0)) { att = away; def = home; m.w16(mt + 0x6bc, s10 > 0 ? 0 : s10 - 5); }
    else { att = home; def = away; m.w16(mt + 0x6bc, s10 < 0 ? 0 : s10 + 5); }
    const ar = m.u32(att + 0x628), dr = m.u32(def + 0x628);
    add32(m, ar + 0x2c, 1);
    add32(m, (ar + 0x2c + 4 * m.i8(mt + 0x1f4)) >>> 0, 1);
    let k = ftol(f64(m, D_CH_C) - ((m.u8(ar + 9) + m.u8(dr + 9)) | 0) * f64(m, D_CH_K));
    const attG = () => m.i8(att + 0x4ac), defG = () => m.i8(def + 0x4ac);
    const rep = () => (m.i16(att + 0x24) - m.i16(def + 0x24)) | 0;
    const near = m.i16(def + 0x24) < ((m.i16(att + 0x24) - 0x2ee) | 0);
    if (((m.u8(att + 0x26) !== 0 && attG() < 3) || attG() === 0) && near) k++;
    if (attG() < defG()) { if (near) k++; }
    else if (defG() + 1 < attG() && m.u8(att + 0x26) === 0 && near) k--;
    if (k < 3) k = 3;
    if (drawM(m, mt, k) === 0) return false;
    // five draws below 3: each zero opens one kind of chance (none: the
    // fifth kind); att value s2c, def value s20, kind s1c (esp+0x18, +0x24,
    // +0x28), the defending kind dk (+0x2c)
    const z = [0, 0, 0, 0, 0].map(() => drawM(m, mt, 3) === 0);
    const [q1, q5, q2, q3, q4] = z;
    const five = q5 || !(q1 || q2 || q3 || q4);
    const s75 = x => div(Math.imul(x, 0x5a), 0x4b);
    let s20 = 0, s2c = 0, s1c = 1, dk = 1;
    if (q1) {
      s20 = s75(drawM(m, mt, m.i32(def + 0x5e4)));
      s2c = drawM(m, mt, m.i32(att + 0x5fc));
    }
    if (q2) {
      const a = drawM(m, mt, m.i32(att + 0x600)), b = s75(drawM(m, mt, m.i32(def + 0x5e8))), c = drawM(m, mt, 0x17);
      if (((c + a) | 0) > s2c) { s2c = a; s1c = 2; s20 = b; dk = 2; }
    }
    if (q3) {
      const a = drawM(m, mt, (m.i32(att + 0x604) + 10) | 0), c = drawM(m, mt, 0x17);
      if (((c + a) | 0) > s2c) { s2c = a; s1c = 3; }
      const bb = s75(drawM(m, mt, m.i32(def + 0x5ec)));
      if ((s1c === 3 || s1c === 2) && !(dk === 2 && s20 >= bb)) { s20 = bb; dk = 3; }
    }
    if (q4) {
      const a = drawM(m, mt, m.i32(att + 0x60c)), c = drawM(m, mt, 0x17);
      if (((c + a) | 0) > s2c) { s2c = a; s1c = 5; }
      const bb = s75(drawM(m, mt, m.i32(def + 0x5f4)));
      if ((s1c === 5 || s1c === 3) && !(dk === 3 && s20 >= bb)) s20 = bb;
    }
    if (five) {
      const a = drawM(m, mt, m.i32(att + 0x608)), b = s75(drawM(m, mt, m.i32(def + 0x5f0))), c = drawM(m, mt, 0x17);
      if (((c + a) | 0) > s2c) { s2c = a; s1c = 4; s20 = b; }
    }
    const b3 = m.u8(ar + 9);
    const u20 = (m.u8(dr + 9) + b3) >>> 0;
    if (u20 < 2 && ((m.u8(ar + 0x11) + m.u8(dr + 0x11)) >>> 0) < 8) {
      const mn = m.i32(mt + 0x6b4);
      if (mn >= 0x4c) s2c = (s2c + 10) | 0; else if (mn > 0x2d) s2c = (s2c + 5) | 0;
    }
    const d = rep();
    let u9 = b3;
    if (d < 0xabf) u9 = (u9 - 1) & 0xffff;
    if (i16(u9) > 3) u9 = 3;
    if (u20 > 4) u9 = (u9 + 1) & 0xffff;
    if (i16(u9) < 0) u9 = Math.imul(u9, 5) & 0xffff;
    else if (i16(u9) > 0) u9 = Math.imul(Math.imul(u9, u9), 3) & 0xffff;
    const su9 = i16(u9);
    s20 = (s20 + su9) | 0;
    if (attG() < 2 && attG() < defG() && ((Math.imul(defG(), -500) + 0x4e2) | 0) < d) s2c = (s2c + 5) | 0;
    if (s20 < s2c && s20 < 1) s20 = 1;
    if (Math.imul(s20, 5) < Math.imul(s2c, 2)) s2c = div(Math.imul(s20, 5), 2);
    if (drawM(m, mt, s2c) < s20) return false;
    const sc = pickPlayer(m, att, s1c, 0, 0);
    m.w32(mt + 0x42414, sc);
    if (sc === 0) return false;
    const sumG = (defG() + attG()) | 0;
    let k2;
    if (isKeeperLine(m, sc)) k2 = m.i32(mt + 0x44) !== 4 ? 10 : 9;
    else if (!flag60(m, sc)) k2 = sumG < 4 ? 5 : 4;
    else k2 = sumG < 4 ? 8 : 7;
    if (sumG < 3) k2++;
    if (m.u8(def + 0x26) === 0 ? b6Flag : b5Flag) k2 += rep() < 0x6d7 ? 1 : 2;
    const scr = () => m.u32(mt + 0x42414);
    const awayRep = () => m.u8(att + 0x26) !== 0 && rep() > -0xfa;
    if (drawM(m, mt, 0xfa) + 1 < m.i16(sc + 0x80c)) {
      if (isKeeperLine(m, scr())) { k2 += 5; if (awayRep()) k2++; }
      else if (!flag60(m, scr())) k2++;
      else k2 += 3;
    } else {
      const s80 = m.i16(scr() + 0x80c);
      if (drawM(m, mt, 200) + 1 < s80) {
        if (isKeeperLine(m, scr())) { k2 += 3; if (awayRep()) k2++; }
        else if (!flag60(m, scr())) k2++;
        else k2 += 2;
      } else {
        const s80b = m.i16(scr() + 0x80c);
        if (drawM(m, mt, 0x96) + 1 < s80b) {
          if (isKeeperLine(m, scr())) k2 += 2;
          else if (flag60(m, scr())) k2++;
        }
      }
    }
    const d2 = rep();
    if (d2 < 0x6d7) {
      if (d2 > 0x2ee && m.u8(att + 0x26) !== 0) {
        if (attG() === 0) k2 += 2;
        else if (attG() < defG()) k2++;
      }
    } else if (m.u8(att + 0x26) === 0 || attG() !== 0) k2 += attG() < defG() ? 2 : 1;
    else k2 += 3;
    let b22b = false;
    {
      const p = scr();
      const f = m.u16(p + 0x882), x850 = m.i32(p + 0x850), x854 = m.i32(p + 0x854);
      if (isKeeperLine(m, p)) {
        if (x854 < x850) { k2 -= 8; b22b = true; }
        else if (Math.imul(x854, 3) < Math.imul(x850, 4)) { k2 -= 5; b22b = true; }
        else if (Math.imul(x854, 3) < Math.imul(x850, 5)) { k2 -= 3; b22b = true; }
        else if (Math.imul(x850, 2) <= x854) {
          if (Math.imul(x850, 5) < x854) k2 += 3;
          else if (Math.imul(x850, 4) < x854) k2 += 2;
          else if (Math.imul(x850, 3) < x854) k2 += 1;
        } else { k2 -= 1; b22b = true; }
      } else if (flag60(m, p) && (!(f & 0x30) || !(f & 0x880))) {
        if (x854 < x850) { k2 -= 0xf; b22b = true; }
        else if (Math.imul(x854, 3) < Math.imul(x850, 5)) { k2 -= 10; b22b = true; }
        else if (x854 < Math.imul(x850, 2)) { k2 -= 8; b22b = true; }
        else if (Math.imul(x850, 3) <= x854) { if (Math.imul(x850, 5) < x854) k2++; }
        else { k2 -= 5; b22b = true; }
      } else if (Math.imul(x854, 3) < Math.imul(x850, 5)) k2 -= 0xf;
      else if (x854 < Math.imul(x850, 2)) { k2 -= 10; b22b = true; }
      else if (x854 < Math.imul(x850, 3)) { k2 -= 8; b22b = true; }
    }
    let s18b = drawM(m, mt, k2 | 0);
    const clampHi = () => { if (s18b > 0x12) s18b = 0x12; };
    if (b22b) { if (s18b < 1) s18b = 1; else clampHi(); }
    else {
      const p = scr();
      if (isKeeperLine(m, p)) { if (s18b < 5) s18b = 5; else clampHi(); }
      else if (flag60(m, p) && (m.u8(p + 0x883) & 7) !== 0) { if (s18b < 3) s18b = 3; else clampHi(); }
      else if (s18b < 1) s18b = 1; else clampHi();
    }
    add8(m, m.u32(scr() + 0xc60) + 0x12, 1);
    add8(m, m.u32(att + 0x628) + 0x11, 1);
    const ag = attG(), dg = defG(), d3 = rep();
    let k3;
    if (dg < ag) {
      if (m.u8(att + 0x26) === 0) k3 = (d3 < 0x6d7 || ag !== 0) ? (ag > 2 ? 1 : 0) + 0xd : 0xc;
      else k3 = (d3 < 0x6d7 || ag !== 0) ? (ag > 2 ? 1 : 0) + 0xc : 0xb;
    } else if (m.u8(att + 0x26) === 0) k3 = (d3 < 0x6d7 || ag !== 0) ? (ag > 1 ? 1 : 0) + 0xc : 0xb;
    else k3 = d3 < 0x6d7 ? (d3 < 0x2ef ? 1 : 0) + 0xb : 10;
    let sh;
    if (!isKeeperLine(m, scr())) sh = scr();
    else if (drawM(m, mt, 3) !== 0) sh = scr();
    else {
      sh = pickPlayer(m, att, s1c, 0, 0);
      if (sh === 0 || (isKeeperLine(m, sh) && B.randomLogged(m, mt, 3) !== 0)) sh = pickPlayer(m, att, s1c, 1, 0);
      if (sh === 0) sh = scr();
    }
    if (drawM(m, mt, k3) >= s18b) return false;
    const mn = m.i32(mt + 0x6b4);
    let x;
    if (mn < 0xf) x = drawM(m, mt, 10);
    else if (mn < 0x29 || mn > 0x31) x = mn < 0x4c ? drawM(m, mt, 5) : drawM(m, mt, 0x14);
    else x = B.randomLogged(m, mt, 0xc);
    let k4 = i16(x + s18b);
    {
      const p = scr();
      if (!isKeeperLine(m, p)) { if (flag60(m, p)) k4 = (k4 + B.randomLogged(m, mt, s2c < s20 ? 5 : 3)) | 0; }
      else if (s2c < s20) k4 = (k4 + drawM(m, mt, 10)) | 0;
      else k4 = (k4 + drawM(m, mt, 5)) | 0;
      if (isKeeperLine(m, p) && Math.imul(m.i32(p + 0x850), 5) < Math.imul(m.i32(p + 0x854), 2)) {
        let n = 0;
        if (m.i16(def + 0x24) < 0xabe && m.i16(att + 0x24) < 0xabe) n = 7;
        else if (m.i16(def + 0x24) < 0x1482 && m.i16(att + 0x24) < 0x1482) n = 5;
        else if (m.i16(att + 0x24) <= 0xabd) n = 3;
        if (n) k4 = (k4 + B.randomLogged(m, mt, n)) | 0;
      }
    }
    add8(m, m.u32(scr() + 0xc60) + 0x13, 1);
    add8(m, m.u32(att + 0x628) + 0x12, 1);
    const sv = drawM(m, mt, m.i32(def + 0x5f8));
    m.w32(mt + 0x42414, sh);
    const keeperOf = () => m.u32(mt + 0x423e8 + (def !== home ? 4 : 0));
    if (((su9 + sv) | 0) < ((k4 - s20 + s2c) | 0)) {
      const as = pickPlayer(m, att, s1c, 1, sh);
      m.w32(mt + 0x42674, as);
      if (as === 0) {
        const bl = pickPlayer(m, def, s1c, 2, m.u32(mt + 0x42414));
        if (bl !== 0) { add32(m, bl + 0xa8c, -0x4e2); add32(m, keeperOf() + 0xa8c, 0xfa); }
      }
      const s = m.u32(mt + 0x42414);
      if (flag60(m, s)) add32(m, s + 0xa8c, 0x339);
      OX.goal(m, mt, att, 0);
      return true;
    }
    add32(m, keeperOf() + 0xa8c, 0xaf);
    return false;
  }
  let b5Flag = false, b6Flag = false;

  // 008ddcf0: the quick driver on a started MATCH (start(0, 1) with +8 set)
  function quickDriver(m, mt) {
    const f0 = m.u32(mt + 0x6c8);
    b5Flag = false; b6Flag = false;
    m.w8(mt + 8, 1);
    m.w32(mt + 0x6c8, f0 & ~1);
    const home = () => m.u32(mt + 0x88), away = () => m.u32(mt + 0x8c);
    if ((f0 & 8) === 0) {
      do {
        let lc = drawM(m, mt, 10);
        const min0 = m.i32(mt + 0x6b4), end = m.i32(mt + 0x6b8);
        if (((min0 + lc) | 0) > end) lc = (end - min0) | 0;
        const sq = div(Math.imul(min0, min0), 0x2d);
        let b7 = false;
        if (lc > 0) {
          for (let iter = 0; ;) {
            m.w32(mt + 0x6b4, (m.i32(mt + 0x6b4) + 1) | 0);
            teamStrength(m, home()); teamStrength(m, away());
            minuteEffort(m, home()); minuteEffort(m, away());
            const pick = () => {
              const side = i8(drawM(m, mt, 2));
              const t = m.u32((mt + 0x88 + 4 * side) >>> 0);
              const idx = drawM(m, mt, m.i8(t + 0x564));
              return m.u32((t + 0x4cc + 4 * idx) >>> 0);
            };
            const p = pick();
            if (m.u8(p + 0x8a6) === 1) {
              const r = drawM(m, mt, 1000);
              m.w32(LAST_DRAW, r);
              if (drawM(m, mt, m.i32(p + 0xc00)) > r) {
                const x = drawM(m, mt, 0x14);
                m.w32(LAST_DRAW, x);
                const y = drawM(m, mt, x);
                m.w32(LAST_DRAW, y);
                PD.goDown(m, p, y, 0, -1, -1);
                DS.leavePitch(m, p, 5, -1, 0);
                b7 = true;
                break;
              }
            }
            const q = pick();
            if (m.u8(q + 0x8a6) === 1 && !(m.i32(mt + 0x44) === 3 && drawM(m, mt, 2) === 0)) {
              const r = drawM(m, mt, 1000);
              m.w32(LAST_DRAW, r);
              if (drawM(m, mt, m.i32(q + 0xbc8)) > ((r + 1) | 0)) {
                DS.leavePitch(m, q, 2, 0x1ff8, 9);
                b7 = true;
                if (m.u8(m.u32(q + 0x6c) + 0x26) !== 0) b5Flag = true; else b6Flag = true;
                break;
              }
              if (drawM(m, mt, (m.i32(q + 0xbc8) + 0x14) | 0) > div(m.i32(LAST_DRAW), 3)) BK.book(m, q, 0, 0);
            }
            if (chance(m, mt)) { b7 = true; break; }
            iter++;
            if (lc <= iter) break;
          }
        }
        const f = m.u32(mt + 0x6c8);
        const f20 = f & 0x20;
        if (f20 !== 0 && (m.u8(mt + 0x38) & 0x20) !== 0) {
          let hg = m.i8(home() + 0x4ac), ag;
          if (m.u8(mt + 0x3c) === 2) {
            hg = i8(hg + m.i8(home() + 4));
            ag = i8(m.i8(away() + 0x4ac) + m.i8(away() + 4));
          } else ag = m.i8(away() + 0x4ac);
          const st = m.u32(mt + 0x90);
          if (ag < hg || hg < ag) {
            m.w8(st + (ag < hg ? 0x71 : 0x77), 6);
            m.w8(st + (ag < hg ? 0x77 : 0x71), 10);
            m.w8(home() + 0x4b0, m.u8(home() + 0x4ac));
            m.w8(away() + 0x4b0, m.u8(away() + 0x4ac));
            return;
          }
        }
        if (m.i32(mt + 0x6b4) === m.i32(mt + 0x6b8)) {
          if ((f & 0x10) && (f & 0x40)) OX.halfTime(m, mt);
          else if ((f & 0x10) && (f & 0x80)) OX.fullTime(m, mt);
          else if (f20 !== 0) {
            if (f & 0x40) OS.extraTime(m, mt);
            else if (f & 0x80) OS.endExtraTime(m, mt);
          }
          if (m.u32(mt + 0x6c8) & 0x40000) shootout(m, mt);
        }
        if (m.u8(mt + 0x30) !== 0x13) {
          if (m.u32(mt + 0x6c8) & 8) break;
          if (b7) {
            TC.change(m, m.u32(home() + 0x444), 4);
            TC.change(m, m.u32(away() + 0x444), 4);
          } else {
            const r = drawM(m, mt, 1000);
            m.w32(LAST_DRAW, r);
            if (drawM(m, mt, sq) > r) {
              TC.change(m, m.u32(home() + 0x444), 0);
              TC.change(m, m.u32(away() + 0x444), 0);
            }
          }
        }
      } while ((m.u32(mt + 0x6c8) & 8) === 0);
    }
    rateTeam(m, home()); rateTeam(m, away());
    recordByte13(m, home()); recordByte13(m, away());
    recordByte15(m, home()); recordByte15(m, away());
    m.w16(m.u32(mt + 0x90) + 0xe2, 0x5a);
    if (m.u32(mt + 0x6c8) & 8) OM.shownCondition(m, mt);
  }

  const api = {
    drawM, drawT, teamDraw, oneKeeperLine, minuteEffort, recordByte15, recordByte13, minuteTicks,
    teamStrength, playerShare, pickPlayer, ratePasses, rateTackles, rateShots, rateCrosses, rateFouls,
    rateOffsides, rateChances, rateTeam, chance, shootout, quickDriver, stackTable,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMQuickResult = api;
})(this);
