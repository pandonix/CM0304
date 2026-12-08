// The path planner of MATCH_PERSON (P2-L2, batch 4a): moves a person from
// where he is (or will be at a tick) towards a point, turning at his turn
// rate, and writes the steps into his position history. Ported from
// cm0304.exe 4.1.5 (the target, plan D3) and compared with it function by
// function (tools/match-oracle/groups_p2l.py). Addresses are 4.1.5 entry
// points; the 4.1.0 partner follows in brackets.
//
// Position history records (MATCH_PERSON +0x14, one per tick from tick
// +0x24, 0x1c bytes): +0 x, +4 y, +8 byte, +0xc speed, +0x10 heading
// (short), +0x14 and +0x18 ints. Bytes +9..+0xb and +0x12..+0x13 are struct
// padding. The original builds a record in a stack local and copies it
// whole (rep movsd), so its padding is whatever the stack held before.
// No code of the 4.1.5 exe reads those bytes (P2-L2 report: static scan of
// every function that derives a pointer from +0x14, and read hooks on the
// history buffers over whole real matches; the only access is the
// record-to-record copy of 008c5f10, which moves them along). The port
// therefore writes the members only and leaves the padding as it was; the
// fixtures of this function mask the padding bytes (groups_p2l.py, `mask`).
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const B = node ? require('./ball.js') : root.CMBall;
  const P = node ? require('./person.js') : root.CMPerson;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const Q = node ? require('./query.js') : root.CMQuery;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const G = node ? require('./geometry.js') : root.CMGeometry;
  const { i16, div, mul } = C;

  const DEBUG = 0x00ea5a8c;     // the original's abs() scratch global (4.1.0 00e907e4)
  const TEMP_B = 0x00dbf11c;    // scratch global (4.1.0 00da9e74)
  const STEP_X = 0x00e74208;    // per heading: x step, y step (ints, 8 bytes a heading; 4.1.0 00e5ef60)
  const STEP_Y = 0x00e7420c;
  const HIST = 0x1c;
  const CELL = 0xfffffff0;      // stands for a short local the original passes by address

  // Run f(mm, CELL) on a view of m whose 16-bit writes to CELL are kept
  // aside; returns [result, the short written there or undefined].
  function withCell(m, f) {
    let cell;
    const mm = Object.create(m);
    mm.w16 = (a, v) => { if (a === CELL) cell = v & 0xffff; else m.w16(a, v); };
    const r = f(mm, CELL);
    return [r, cell];
  }

  const goalYFlipped = (m, p) => (m.u8(p + 0x5b) !== 0 ? m.i32(p + 0x78) : 0);
  const goalYPlain = (m, p) => (m.u8(p + 0x5b) === 0 ? m.i32(p + 0x78) : 0);
  const quarter = v => div(v, 4);

  // Wrap a heading difference into -180..180 the way the original does:
  // one correction, chosen by the short value.
  function wrap180(v) {
    if (i16(v) < -0xb4) return (v + 0x168) | 0;
    if (i16(v) > 0xb4) return (v - 0x168) | 0;
    return v;
  }
  // Add 360 to a negative heading, then take 360 off one past 359.
  function wrapHeading(v) {
    if (i16(v) < 0) v = (v + 0x168) | 0;
    if (i16(v) > 0x167) v = (v - 0x168) | 0;
    return v;
  }

  function writeRecord(m, at, r) {
    m.w32(at, r.x);
    m.w32(at + 4, r.y);
    m.w8(at + 8, r.b);
    m.w32(at + 0xc, r.c);
    m.w16(at + 0x10, r.h);
    m.w32(at + 0x14, r.e);
    m.w32(at + 0x18, r.f);
  }

  // 008c6ef0 (008bd030): plan the person's run to (x, y) at `speed` with
  // option bits `flags`, starting now (tick -1) or from his place at `tick`
  // in the history, and write one history record per tick (unless flags bit
  // 3: then nothing is written and only the tick of arrival comes back).
  // `b` is the byte kept with each record. Turning: towards the target
  // heading chosen by the flags (ball, goal, a mix of the two, the point
  // itself ...), at most the turn rate +0x60 a tick, the speed cut by the
  // turn; bits 0x80/0x100 curl the path by the spin-drift tables. Returns
  // the tick of the last record; sets the target +0x38..+0x44, +0x24, +0x34.
  function planPath(m, p, x, y, speed, flags, tick, b) {
    x |= 0; y |= 0; speed |= 0; flags >>>= 0; tick |= 0; b &= 0xff;
    const mt = m.u32(p + 0x68);
    const record = ((flags >>> 3) & 1) === 0;
    let base = 0;            // local_5c: index of the first record written
    let cost = 0;            // local_58
    let near = 0;            // local_50: second (nudged) heading
    let dist, head, x0, y0, startHead, v;
    let holder;              // local_76
    if (tick === -1) {
      dist = B.distanceBetween(m.i32(p + 0x48), m.i32(p + 0x4c), x, y);
      if (x === m.i32(p + 0x48) && y === m.i32(p + 0x4c)) {
        head = Mv.headingTo(m, p, m.i32(mt + 0x6d0), m.i32(mt + 0x6d4));
        near = head;
      } else {
        const [h, cell] = withCell(m, (mm, c) => Mv.headingToNudged(mm, p, x, y, c));
        head = h;
        if (cell !== undefined) near = cell;
        if (speed < 0x14) speed = 0x14;
      }
      v = m.i32(p + 0x54);
      x0 = m.i32(p + 0x48);
      y0 = m.i32(p + 0x4c);
      startHead = m.u16(p + 0x50);
      if (v !== 0) {
        const d = B.headingDifference(m, head, m.u16(p + 0x58));
        if (d !== 0) {
          v = (v - div(mul(d, 3), 2)) | 0;
          if (v < 0) v = 0;
        }
      }
    } else {
      const pv = Mv.positionValues(m, p, tick);
      x0 = pv.x;
      y0 = pv.y;
      dist = B.distanceBetween(x0, y0, x, y);
      if (x === x0 && y === y0) {
        head = P.angleTo(m, x0, y0, m.i32(mt + 0x6d0), m.i32(mt + 0x6d4));
        near = head;
      } else {
        const [h, cell] = withCell(m, (mm, c) => G.angleToNudged(mm, x0, y0, x, y, c));
        head = h;
        if (cell !== undefined) near = cell;
        if (speed < 0x14) speed = 0x14;
      }
      startHead = pv.h;
      base = (tick - m.i32(p + 0x24)) | 0;
      v = 0;
    }
    if (record) {
      const pace = Mv.paceA(m, p);
      const k = m.i32(mt + 0xa0f44);
      const tired = m.i32(p + 0xb0);
      const extra = m.i32(mt + 0x60);
      const d = i16(B.headingDifference(m, head, m.u16(mt + 0x5c)));
      m.w32(TEMP_B, d);
      const t = mul(div(mul(d, d), 0x708), (m.u8(mt + 0x58) << 24) >> 24);
      cost = (((div(mul(k, speed), pace) - div(mul(tired, 0x32), 100)) | 0) + extra + quarter(t)) | 0;
      if (cost < 2) cost = 1;
      const margin = (m.i32(p + 0xb4) - m.i32(p + 0xb8)) | 0;
      if (margin < 7000) {
        const half = div(m.i32(p + 0xb8), 2);
        m.w32(p + 0xb8, half);
        m.w32(p + 0xb4, (m.i32(p + 0xb4) - half) | 0);
      } else {
        m.w32(p + 0xb4, margin);
      }
      m.w16(p + 0x58, head);
    }
    const kind = m.u8(p + 0x10);
    holder = kind === 4 && m.u32(mt + 0x423f8) === (p >>> 0) &&
      m.i32(p + 0x8f4) !== 0x1c2 && m.i32(p + 0x8f4) !== 0x1c3;

    // the heading he should end up with
    let want;
    let turned = true;     // false: the plain case, no turn penalty
    const angle = (tx, ty) => P.angleTo(m, x0, y0, tx, ty);
    // read only on the branches that use it: the original never touches
    // these words otherwise (a referee's object may end before them)
    const spin = () => (m.u16(p + 0xc50) - m.u16(p + 0xc4c)) & 0xffff;
    if ((flags & 0x280180) === 0) {
      if (flags & 2) {
        want = angle(quarter((mul(m.i32(p + 0x80), 3) + m.i32(mt + 0x6d0)) | 0),
          quarter((mul(goalYFlipped(m, p), 3) + m.i32(mt + 0x6d4)) | 0));
      } else if (flags & 4) {
        want = angle(m.i32(mt + 0x6d0), m.i32(mt + 0x6d4));
      } else if (flags & 0x8000) {
        want = angle(m.i32(mt + 0x6e0), m.i32(mt + 0x6e4));
      } else if (flags & 0x20) {
        want = angle(quarter((mul(div((m.i32(p + 0x80) + x) | 0, 2), 3) + m.i32(mt + 0x6d0)) | 0),
          quarter((mul(div((goalYPlain(m, p) + y) | 0, 2), 3) + m.i32(mt + 0x6d4)) | 0));
      } else if (flags & 0x20000) {
        const a = angle(m.i32(p + 0x80), goalYFlipped(m, p));
        want = Q.bisect(m, angle(m.i32(mt + 0x6e0), m.i32(mt + 0x6e4)), a, 0);
      } else if (flags & 0x40) {
        const a = angle(m.i32(p + 0x80), goalYFlipped(m, p));
        want = Q.bisect(m, angle(m.i32(mt + 0x6d0), m.i32(mt + 0x6d4)), a, 0);
      } else if (flags & 0x800) {
        const a = angle(m.i32(p + 0x80), goalYPlain(m, p));
        want = Q.bisect(m, angle(m.i32(mt + 0x6d0), m.i32(mt + 0x6d4)), a, 0);
      } else if (flags & 0x1000) {
        const a = angle(x, y);
        want = Q.bisect(m, angle(m.i32(mt + 0x6d0), m.i32(mt + 0x6d4)), a, 0);
      } else if (flags & 0x2000) {
        const a = angle(m.i32(p + 0x80), m.i32(p + 0x4c));
        want = Q.bisect(m, angle(m.i32(mt + 0x6d0), m.i32(mt + 0x6d4)), a, 0);
      } else if (flags & 0x200) {
        want = m.u16(p + 0x50);
      } else {
        want = head;
        turned = false;
      }
    } else if (flags & 0x100) {
      want = angle(m.i32(p + 0x80), goalYPlain(m, p));
    } else if (kind === 4 && (flags & 0x200000)) {
      want = m.u8(p + 0x5b) !== 0 ? 0 : 0xb4;
    } else if ((flags & 0x80000) === 0) {
      if (kind !== 4) {
        want = angle(m.i32(p + 0x80), goalYFlipped(m, p));
      } else {
        const a = angle(m.i32(p + 0x80), goalYFlipped(m, p));
        want = wrapHeading((Q.bisect(m, a, m.u8(p + 0x5b) !== 0 ? 0 : 0xb4, 0) + mul(spin(), 2)) | 0);
      }
    } else if (kind !== 4) {
      want = angle(m.i32(p + 0x80), m.i32(p + 0x84));
    } else {
      want = wrapHeading((angle(m.i32(p + 0x80), m.i32(p + 0x84)) + mul(spin(), 2)) | 0);
    }
    if (turned) {
      let d = i16(wrap180((i16(want) - i16(head)) | 0));
      m.w32(DEBUG, d);
      if (d < 1) d = i16(-d);
      let k = (((m.i32(p + 0x34c) - div(d << 2, 9)) | 0) + 0x5a + m.i32(p + 0x344)) | 0;
      if (k > 99) k = 100;
      speed = div(mul(k, speed), 100);
    }
    if (speed < 0x1e) speed = 0x1e;

    // which way to turn and how far (left in `turn`, a short in effect)
    let turn;
    if ((flags & 0x280180) === 0 || kind !== 4) {
      turn = wrap180((want - startHead) | 0);
      m.w16(p + 0x62, 1);
      if (i16(turn) < 0) {
        m.w16(p + 0x62, 0xffff);
        turn = -turn | 0;
      }
    } else {
      const late = () => m.u16(mt + 6) >= 0xdf && A.nearOwnEnd(m, p, m.i32(p + 0x4c), 300);
      if (m.i32(p + 0xc4c) < m.i32(p + 0xc50)) {
        turn = (startHead - want) | 0;
        m.w16(p + 0x62, 0xffff);
        if (i16(turn) < 0) turn = (turn + 0x168) | 0;
        const lim = late() ? (200 - m.i32(p + 0xc54)) | 0 : (mul(m.i32(p + 0xc54), -3) + 0xfa) | 0;
        if (lim < i16(turn)) {
          turn = (0x168 - turn) | 0;
          m.w16(p + 0x62, 1);
        }
      } else {
        turn = (want - startHead) | 0;
        m.w16(p + 0x62, 1);
        if (i16(turn) < 0) turn = (turn + 0x168) | 0;
        const lim = late() ? (200 - m.i32(p + 0xc54)) | 0 : mul((0x38 - m.i32(p + 0xc54)) | 0, 5);
        if (lim < i16(turn)) {
          turn = (0x168 - turn) | 0;
          m.w16(p + 0x62, 0xffff);
        }
      }
      if (flags & 0x400000) {
        turn = (0x168 - turn) | 0;
        m.w16(p + 0x62, -m.i16(p + 0x62));
      }
    }
    const turnAll = i16(turn);   // sVar16
    let rate;                     // local_30, the turn a tick
    let stamina = 0;              // local_38
    let f18 = 0;                  // local_34
    if (turnAll === 0) {
      m.w16(p + 0x62, 0);
      rate = m.i16(p + 0x60);
    } else {
      if (kind === 4 && m.u32(mt + 0x423f8) === (p >>> 0)) {
        const r60 = m.i16(p + 0x60);
        rate = div(mul(m.i32(p + 0xbd0), r60), 0x2d);
        const half = div(r60, 2);
        if (i16(rate) < half) rate = half;
        else if (r60 < i16(rate)) rate = r60;
      } else {
        rate = m.i16(p + 0x60);
      }
      if (record) cost = (cost + div(turnAll, 10)) | 0;
    }
    if (record) {
      stamina = 0;
      f18 = div(mul(cost, 1000000), (div((m.i32(p + 0xb4) - m.i32(p + 0xb8)) | 0, 2) + 500000) | 0);
    }
    let drift = (0x14 - m.i32(p + 0x344)) | 0;
    if (drift >= 0x14) drift = 0x14;
    else if (drift < 0) drift = 0;
    const now = m.i32(mt + 0xb0);
    const rec = { x: x0, y: y0, b, c: 0, h: startHead, e: 0, f: f18 };
    const capT = i16(turnAll) > 0x59 ? 0x5a : turnAll;
    const agility = (m.i32(p + 0x350) + 8) | 0;
    const floor = div(mul(mul((0x5a - capT) | 0, agility), 5), 0xb4);
    let cur;                      // local_40
    {
      const top = v <= floor ? floor : v;
      cur = speed < top ? speed : (floor < v ? v : floor);
    }
    let idx = i16(head);          // local_2c
    let sx = m.i32(STEP_X + idx * 8), sy = m.i32(STEP_Y + idx * 8);
    if (i16(near) !== i16(head) && dist > 0x1e) {
      const n = i16(near);
      sx = (div(m.i32(STEP_X + n * 8), 2) + div(m.i32(STEP_X + idx * 8), 2)) | 0;
      sy = (div(m.i32(STEP_Y + n * 8), 2) + div(m.i32(STEP_Y + idx * 8), 2)) | 0;
    }
    let fx = x0 << 14, fy = y0 << 14;
    let steps = div(mul((div((speed - cur) | 0, 10) + 0xa0) | 0, dist), mul(speed, 10));
    {
      const s = steps;
      if (s > 0x28) steps = (s - 0x50) > 0x27 ? (s - 0x50) | 0 : 0x28;
    }
    // The ball (MATCH+0x68) is read only once the earlier tests pass, as the original does.
    let ball = 0;
    const fl = m.u32(mt + 0x6c8);
    const meet = (fl & 0x200) !== 0 && (fl & 1) === 0 && record && m.i32(mt + 0x1f8) === 0 &&
      (ball = m.u32(mt + 0x68), m.i32(ball + 0x3ef0) === 0) && m.i32(ball + 0x3ef8) === -1 && m.i32(ball + 0x10) >= 0 &&
      m.i32(ball + 0x10) > now;
    const near4 = (dist - 4) | 0;
    const close = mul(near4 < 1 ? 0 : near4, near4 < 1 ? 0 : near4);
    const curl = flags & 0x180;
    let v7c = cur;
    let n = 0;                    // local_70
    let hd = startHead;           // local_3c (low half)
    let at = mul(base, HIST);     // local_68
    let done = false;             // bVar1
    let px = x0, py = y0;         // local_14, local_6c
    const hist = () => m.u32(p + 0x14);
    const step = () => {
      let s = rate;
      if (i16(turn) < i16(rate)) s = turn;
      let d = i16(s);
      if (m.i16(p + 0x62) < 0) d = i16(-d);
      hd = i16(hd + d);
      turn = (turn - s) | 0;
      if (hd >= 0x168) hd = i16(hd - 0x168);
      else if (hd < 0) hd = i16(hd + 0x168);
    };
    const accel = () => {
      const lim = mul((0xf - m.i32(p + 0x344)) | 0, 6);
      const t = lim <= i16(turn) ? lim : i16(turn);
      return div(mul(mul(agility, (0x5a - t) | 0), 5), 0xb4);
    };
    const meets = () => meet && ((now + n) | 0) === ((m.i32(ball + 0x10) - 4 + C.rem(idx, 8)) | 0);
    let early = false;
    if (curl === 0) {
      do {
        if (record) {
          rec.c = cur; rec.h = hd; rec.e = stamina;
          writeRecord(m, hist() + at, rec);
          stamina = (stamina + cost) | 0;
          cur = v7c;
        }
        if (i16(turn) !== 0) step();
        fx = (fx + mul(sx, cur)) | 0;
        fy = (fy + mul(sy, cur)) | 0;
        py = fy >> 14;
        px = fx >> 14;
        if (!done) {
          v7c = (cur + accel()) | 0;
          cur = v7c;
          if (speed <= v7c) { v7c = speed; done = true; cur = speed; }
        }
        rec.y = py;
        n = (n + 1) | 0;
        at = (at + HIST) | 0;
        rec.x = px;
        if (meets() || ((flags & 0x100000) && n === 0x10)) { early = true; break; }
      } while (n < steps || ((mul((px - x0) | 0, (px - x0) | 0) + mul((py - y0) | 0, (py - y0) | 0)) | 0) < close);
      if (early) {
        m.w32(p + 0x3c, py);
        m.w32(p + 0x44, cur);
        m.w8(p + 0x40, b);
        m.w32(p + 0x38, px);
        m.w16(p + 0x42, hd);
        return finish(m, p, tick, now, base, n);
      }
    } else {
      let dx = 0, dy = 0;         // local_84, local_64 reused
      do {
        const hd0 = hd;
        cur = v7c;
        if (record) {
          rec.c = cur; rec.h = hd; rec.e = stamina;
          writeRecord(m, hist() + at, rec);
          stamina = (stamina + cost) | 0;
        }
        if (i16(turn) === 0) {
          dy = 0; dx = 0;
        } else {
          if (kind === 4 && m.u8(p + 0x8ad) !== 0) {
            dy = 0; dx = 0;
          } else {
            dx = B.spinDriftX(m, hd, drift) << 14;
            dy = B.spinDriftY(m, hd0, drift) << 14;
          }
          step();
        }
        fx = (fx + mul(sx, v7c) + dx) | 0;
        fy = (fy + mul(sy, v7c) + dy) | 0;
        px = fx >> 14;
        const qy = fy >> 14;
        if (!done) {
          v7c = (v7c + accel()) | 0;
          if (speed <= v7c) { v7c = speed; done = true; }
        }
        py = qy;
        if (dy !== 0 || dx !== 0) {
          let h;
          if (x === px && y === qy) {
            h = P.angleTo(m, px, qy, m.i32(mt + 0x6d0), m.i32(mt + 0x6d4));
          } else {
            h = withCell(m, (mm, c) => G.angleToNudged(mm, px, qy, x, y, c))[0];
          }
          idx = i16(h);
          sx = m.i32(STEP_X + idx * 8);
          sy = m.i32(STEP_Y + idx * 8);
        }
        n = (n + 1) | 0;
        at = (at + HIST) | 0;
        rec.x = px; rec.y = qy;
        if (meets() || ((flags & 0x100000) && n === 0x10)) { early = true; break; }
      } while (n < steps || ((mul((px - x0) | 0, (px - x0) | 0) + mul((py - y0) | 0, (py - y0) | 0)) | 0) < close);
      if (early) {
        m.w32(p + 0x38, px);
        m.w32(p + 0x3c, py);
        return tail(m, p, tick, now, base, n, hd, v7c, b);
      }
    }
    if (!record) return (now + n) | 0;
    cur = v7c;
    if (!holder) {
      rec.c = cur; rec.h = hd; rec.e = stamina;
      writeRecord(m, hist() + mul((base + n) | 0, HIST), rec);
      n = (n + 1) | 0;
    }
    let face = want;              // local_80
    let left = turn;              // what is still to turn
    let target = null;
    if (flags & 0x400) {
      target = [m.i32(mt + 0x6d0), m.i32(mt + 0x6d4)];
    } else if (flags & 0x4000) {
      const ty = (div(m.i32(mt + 0x6d4), 2) + div(goalYFlipped(m, p), 2)) | 0;
      target = [(div(m.i32(mt + 0x6d0), 2) + div(m.i32(p + 0x80), 2)) | 0, ty];
    } else if (flags & 0x10000) {
      const ty = (div(m.i32(mt + 0x6e4), 2) + div(goalYFlipped(m, p), 2)) | 0;
      target = [(div(m.i32(mt + 0x6e0), 2) + div(m.i32(p + 0x80), 2)) | 0, ty];
    } else if (flags & 0x40000) {
      target = [m.i32(mt + 0x6e0), m.i32(mt + 0x6e4)];
    }
    if (target) {
      const a = P.angleTo(m, x, y, target[0], target[1]);
      face = a;
      left = wrap180((a - hd) | 0);
      m.w16(p + 0x62, 1);
      if (i16(left) < 0) {
        m.w16(p + 0x62, 0xffff);
        left = -left | 0;
      }
    }
    let s3 = i16(left);
    if (s3 > 9) {
      const half = div(cost, 2);
      let o = mul((base + n) | 0, HIST);
      let hh = hd;
      do {
        let ddx = 0, ddy = 0;
        if (curl !== 0 && !(kind === 4 && m.u8(p + 0x8ad) !== 0)) {
          ddx = B.spinDriftX(m, hd, drift);
          ddy = B.spinDriftY(m, hd, drift);
        }
        let s = rate;
        if (i16(left) < i16(rate)) s = left;
        let d = i16(s);
        if (m.i16(p + 0x62) < 0) d = i16(-d);
        hh = i16(hh + d);
        left = (left - s) | 0;
        s3 = i16(left);
        if (hh >= 0x168) hh = i16(hh - 0x168);
        else if (hh < 0) hh = i16(hh + 0x168);
        hd = hh;
        stamina = (stamina + half) | 0;
        x = (x + ddx) | 0;
        y = (y + ddy) | 0;
        writeRecord(m, hist() + o, { x, y, b, c: v7c, h: hh, e: stamina, f: half });
        n = (n + 1) | 0;
        o = (o + HIST) | 0;
      } while (s3 > 9);
    }
    if (s3 !== 0) m.w16(hist() + mul((base + n) | 0, HIST) - 0xc, face);
    if (!holder) { py = y; px = x; }
    m.w32(p + 0x38, px);
    m.w32(p + 0x3c, py);
    m.w16(p + 0x42, face);
    return tail(m, p, tick, now, base, n, null, v7c, b);
  }

  // The common end: +0x44 speed, +0x40 byte, and the ticks.
  function tail(m, p, tick, now, base, n, hd, v7c, b) {
    if (hd !== null) m.w16(p + 0x42, hd);
    m.w32(p + 0x44, v7c);
    m.w8(p + 0x40, b);
    return finish(m, p, tick, now, base, n);
  }
  function finish(m, p, tick, now, base, n) {
    if (tick === -1) {
      const last = (now - 1 + n) | 0;
      m.w32(p + 0x24, now);
      m.w32(p + 0x34, last);
      return last;
    }
    const last = (m.i32(p + 0x24) + base - 1 + n) | 0;
    m.w32(p + 0x34, last);
    return last;
  }

  // 008f5b80 (008eb4c0): plan a run starting now, with no ball-meet option.
  const runTo = (m, p, x, y, speed, flags) => planPath(m, p, x, y, speed, flags, -1, 0);

  const api = { planPath, runTo, HIST };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPathing = api;
})(this);
