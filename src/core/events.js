// Batch 4a (P2-L4): the match commentary's event list. Ported from
// cm0304.exe 4.1.5 and compared with it function by function
// (tools/match-oracle/groups_p2l4.py). Addresses are 4.1.5 entry points;
// the 4.1.0 partner follows in brackets.
//
// The commentary object (MATCH+0x5eec) keeps 24-byte event records from
// offset 0 (count: the short at +0x3a980): +0 code (0x1f40..), +2 variant,
// +4 tick, +8 a second time field, +0xc player slot, +0xd side, +0xe/+0xf
// a second player slot and side, +0x10 a value, +0x14 a byte. +0x32c84 is
// the last tick per code, +0x3b4e4 the MATCH, +0x3b4e8 its own RANDOM.
//
// The match-event table (data/match events/events.cfg; in the game a list
// object at 0x00eecb9c with one record per code - 0x1f40) is game data, not
// match memory, so the port reads it through a model the caller provides
// as m.eventTable: get(index) -> { variants (the short at +0x10), total
// (the int at +0x14), weight(k) (the short the record's variant list
// gives for k), followA, followB (the shorts at +4 of the two follow-up
// lists, +0x1c and +0x28) }. replayEventTable() is the table the archive
// replays use (tools/match-oracle/replay_pkm.py install_events).
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const G = node ? require('./geometry.js') : root.CMGeometry;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const T = node ? require('./act-text.js') : root.CMActText;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const CM = node ? require('./commentary.js') : root.CMCommentary;
  const B = node ? require('./ball.js') : root.CMBall;
  const Pe = node ? require('./person.js') : root.CMPerson;
  const CH = node ? require('./chance.js') : root.CMChance;
  const { i16, i8, div } = C;
  const TEMP_A = 0x00dbf118;      // scratch globals the engine leaves values in (4.1.0 00da9e70)
  const TEMP_B = 0x00dbf11c;      // (4.1.0 00da9e74)

  const COUNT = 0x3a980, LAST_TICK = 0x32c84, SRC = 0x3b4e4, RND = 0x3b4e8;
  const NO_EVENT = 0x6bb1;          // "already covered": the event is dropped

  function table(m) {
    if (!m.eventTable) throw new Error('match-event table not set (m.eventTable)');
    return m.eventTable;
  }
  // Every event: one variant, total 10, no follow-ups (the replay stand-in's fill).
  function replayEventTable() {
    const rec = { variants: 1, total: 10, weight: () => 0, followA: 0, followB: 0 };
    return { get: () => rec };
  }

  // The original builds a record in a 24-byte stack local and passes its
  // address on. The port maps such a local at FRAME + 0x20 * depth in a
  // view of m: its bytes never reach the heap or the globals.
  const FRAME = 0xffffe000;
  function withLocal(m, f) {
    const depth = m.__depth === undefined ? 0 : m.__depth + 1;
    const lo = FRAME + 0x20 * depth;
    const bytes = new Uint8Array(0x20);
    const dv = new DataView(bytes.buffer);
    const mine = (a, n) => (a >>> 0) >= lo && (a >>> 0) + n <= lo + 0x20;
    const mm = Object.create(m);
    mm.__depth = depth;
    mm.u8 = a => (mine(a, 1) ? bytes[(a >>> 0) - lo] : m.u8(a));
    mm.i8 = a => (mine(a, 1) ? dv.getInt8((a >>> 0) - lo) : m.i8(a));
    mm.u16 = a => (mine(a, 2) ? dv.getUint16((a >>> 0) - lo, true) : m.u16(a));
    mm.i16 = a => (mine(a, 2) ? dv.getInt16((a >>> 0) - lo, true) : m.i16(a));
    mm.u32 = a => (mine(a, 4) ? dv.getUint32((a >>> 0) - lo, true) : m.u32(a));
    mm.i32 = a => (mine(a, 4) ? dv.getInt32((a >>> 0) - lo, true) : m.i32(a));
    mm.w8 = (a, v) => (mine(a, 1) ? dv.setUint8((a >>> 0) - lo, v & 0xff) : m.w8(a, v));
    mm.w16 = (a, v) => (mine(a, 2) ? dv.setUint16((a >>> 0) - lo, v & 0xffff, true) : m.w16(a, v));
    mm.w32 = (a, v) => (mine(a, 4) ? dv.setUint32((a >>> 0) - lo, v >>> 0, true) : m.w32(a, v));
    return f(mm, lo);
  }

  const lastRecord = (m, t) => (t + Math.imul(m.i16(t + COUNT), 0x18) - 0x18) >>> 0;
  const playerOf = (m, mt, side, slot) => m.u32((m.u32((mt + 0x88 + side * 4) >>> 0) + 0x4cc + slot * 4) >>> 0);

  // Take over the last record's people (+0xc..+0xf) and value (+0x10).
  function takePeople(m, p, q) {
    m.w8(p + 0xc, m.u8(q + 0xc));
    m.w8(p + 0xd, m.u8(q + 0xd));
    m.w8(p + 0xe, m.u8(q + 0xe));
    m.w8(p + 0xf, m.u8(q + 0xf));
    m.w32(p + 0x10, m.u32(q + 0x10));
  }
  // The new record's people become the second pair, the last record's the first.
  function pushPeople(m, p, q, value) {
    const c = m.u8(p + 0xc), d = m.u8(p + 0xd);
    m.w8(p + 0xe, c);
    m.w8(p + 0xf, d);
    m.w8(p + 0xc, m.u8(q + 0xc));
    m.w8(p + 0xd, m.u8(q + 0xd));
    if (value) m.w32(p + 0x10, m.u32(q + 0x10));
  }

  const inRange = (v, lo, hi) => v >= lo && v <= hi;
  const any = (v, ...xs) => xs.includes(v);

  // 008eb510 (008e0c70): how the new event record p combines with the last
  // one in the list: 0 (add p as it is), a code > 0 (the last record is
  // replaced by an event with that code, see replaceLast), NO_EVENT (drop
  // p), or a negative code (add p with the code negated). A pair of main
  // events of the same player within 8 ticks merges (008eb3f0); `again`
  // (a replacement being added) allows nothing else. Some pairs rewrite
  // the last record's code and draw its variant from the event table.
  function combine(m, t, p, again) {
    const mt = m.u32(t + SRC);
    const code = m.i16(p);
    const spot = m.i32(mt + 0x6d4);
    const nearEnd = spot < 200 || spot > ((m.i32(m.u32(mt + 0x7c) + 8) - 200) | 0);
    const q = lastRecord(m, t);
    const prev = m.i16(q);
    const slot = m.i8(p + 0xc);
    const sameSide = () => m.u8(p + 0xd) === m.u8(q + 0xd);
    if (slot > -1 && slot === m.i8(q + 0xc) && sameSide() && ((m.i32(p + 4) - m.i32(q + 4)) | 0) < 8 &&
        T.mainCode(m, q) && T.mainCode(m, p)) {
      const v = Math.max(m.i32(p + 0x10), m.i32(q + 0x10));
      m.w32(q + 0x10, v);
      m.w32(p + 0x10, v);
      return P.mergeEvents(m, q, p);
    }
    if ((again & 0xff) !== 0) return 0;
    const restart = code === 0x2000 || code === 0x1fff;
    if (restart && prev === 0x1f42) return code;
    const redraw = (to, index) => {
      m.w16(q, to);
      const n = table(m).get(index).variants;
      m.w16(q + 2, i8(R.randomBelow(m, t + RND, i16(n))));
      return 0;
    };
    if (restart && any(prev, 0x1f70, 0x210e, 0x1ffd) && !sameSide()) return redraw(0x220d, 0x2cd);
    if (restart && any(prev, 0x1f62, 0x1f63) && !sameSide()) return code;
    if (prev === 0x1f62 && slot === m.i8(q + 0xe) && slot > -1 &&
        m.u8(playerOf(m, mt, m.i8(p + 0xd), slot) + 0xaa7) !== 0) return code;
    if (any(code, 0x1fdd, 0x1fde, 0x1fdf) && any(prev, 0x1fc6, 0x1fc7, 0x1fc8, 0x1fc9, 0x1fcc)) return code;
    if (any(code, 0x220f, 0x2210) && any(prev, 0x21ea, 0x1f43, 0x1f44)) return code;
    if (code === 0x1f82) {
      if (prev === 0x1f84) return NO_EVENT;
    } else {
      if (any(code, 0x201e, 0x201f, 0x2020) && any(prev, 0x1fbf, 0x218c, 0x1fc0, 0x1fc1, 0x1fc2)) return NO_EVENT;
      if (code === 0x1f83 && prev === 0x1f85) return NO_EVENT;
    }
    if (prev === 0x1f5e && code === 0x21ea) return 0x220e;
    if (any(code, 0x1fce, 0x20f9) && prev === 0x1f81) return code;
    if (any(code, 0x2212, 0x1fd5, 0x2011, 0x201a, 0x201b, 0x21ef) && any(prev, 0x1fce, 0x20f9)) return code;
    if (code === 0x1f92 && any(prev, 0x1f6c, 0x1f6e)) return -0x1f9c;
    if (any(prev, 0x211d, 0x211e) && (inRange(code, 0x2021, 0x20d0) || any(code, 0x1f60, 0x1f5e, 0x1f5f)) &&
        T.sameKind(m, p, q) && ((m.i32(p + 4) - 0x10) | 0) < m.i32(q + 4)) return code;
    if (prev === 0x20d8) {
      if (code === 0x20d8) {
        if (m.u8(p + 0xd) !== m.u8(q + 0xf)) return 0;
        return T.sameKind(m, p, q) ? 0 : 0x20d9;
      }
    } else if (prev === 0x1f7d && sameSide() && code === 0x21ea) {
      return 0x219d;
    }
    // A long shot (0x1f4a) one tick in three: by the shooter's two figures,
    // the record becomes 0x21ff or 0x2173 and is added as that.
    if (code === 0x1f4a) {
      if (m.i8(p + 0xc) > -1 && m.i8(p + 0xd) > -1) {
        const now = m.i32(mt + 0xb0);
        if (m.i8(p + 0xc) % 3 === now % 3) {
          const s = playerOf(m, m.u32(t + SRC), m.i8(p + 0xd), m.i8(p + 0xc));
          const a = m.i32(s + 0xbb8), b = m.i32(s + 0x348);
          if (a >= 0x16) {
            if (b < 0x16 || b < (((now % 6) + a - 3) | 0)) { m.w16(p, 0x21ff); return 0; }
            m.w16(p, 0x2173);
            return 0;
          }
          if (b >= 0x16) { m.w16(p, 0x2173); return 0; }
        }
      }
    } else {
      const play = code > 0x1f86 && code < 0x1fbe;
      if (play || (code === 0x1f5f && nearEnd)) {
        if (prev === 0x1f7e) return redraw(0x219c, 0x25c);
      }
      if (play && prev === 0x1f40) return redraw(0x219b, 0x25b);
    }
    return tail(m, t, p, q, code, prev, nearEnd);
  }

  // combine, from 008eba07 on.
  function tail(m, t, p, q, code, prev, nearEnd) {
    const mt = m.u32(t + SRC);
    const draw = n => R.randomBelow(m, t + RND, n);
    const sameSide = () => m.u8(p + 0xd) === m.u8(q + 0xd);
    const kind = () => T.sameKind(m, q, p);
    const play = v => v > 0x2020 && v < 0x20d1;
    if ((prev === 0x1f44 && code === 0x1f43) || (code === 0x1f44 && prev === 0x1f43)) {
      takePeople(m, p, q);
      return 0x213f;
    }
    if (prev === 0x1f69) {
      if (code === 0x1f9d) return draw(3) === 0 ? 0x2198 : 0;
    } else if (play(prev) && any(code, 0x2116, 0x2117, 0x2118) && T.sameEvent(m, p, q)) {
      m.w32(p + 4, (C.div(m.i32(q + 4), 2) + C.div(m.i32(p + 4), 2)) | 0);
      m.w32(p + 8, (C.div(m.i32(q + 8), 2) + C.div(m.i32(p + 8), 2)) | 0);
      return code;
    }
    if (any(code, 0x2116, 0x2117, 0x2118)) return NO_EVENT;
    if (play(prev) && any(code, 0x21ea, 0x213e, 0x1f60, 0x1f5f) && !sameSide()) {
      const s = playerOf(m, m.u32(t + SRC), m.i8(q + 0xd), m.i8(q + 0xc));
      const ball = m.u32(m.u32(t + SRC) + 0x68);
      if (G.inAttackedBox(m, s, C.div(m.i32(ball + 0x24), 2), m.i32(m.u32(t + SRC) + 0x130)) &&
          A.farBox(m, playerOf(m, m.u32(t + SRC), m.i8(p + 0xd), m.i8(p + 0xc)),
            m.i32(playerOf(m, m.u32(t + SRC), m.i8(p + 0xd), m.i8(p + 0xc)) + 0x48),
            m.i32(playerOf(m, m.u32(t + SRC), m.i8(p + 0xd), m.i8(p + 0xc)) + 0x4c), 0xb4, 0xdc)) {
        pushPeople(m, p, q, false);
        return -0x2178;
      }
    }
    let k = 'shots';     // where the chain goes on: 'shots' (008ec5ad), 'last' (008ec7f2), 'kicks' (008ec63e)
    const take = v => { takePeople(m, p, q); return v; };
    const viaShots = () => {
      if (code > 0x2075 && code < 0x20d1 && prev === 0x2113) {
        if (kind() && m.i8(q + 0xe) > -1) return -0x2159;
        return null;     // -> 'last'
      }
      return undefined;  // -> 'kicks'
    };
    run: {
      if (prev === 0x1f6f) {
        if (code === 0x21ea) {
          if (sameSide()) return 0;
          if (nearEnd) { pushPeople(m, p, q, false); return 0x2177; }
          return 0;
        }
        break run;
      }
      if (prev === 0x2111 || prev === 0x210f || prev === 0x1fe6 || prev === 0x1fe7) {
        if (code === 0x21ea) {
          if (!kind()) return 0;
          return take(prev === 0x2111 ? 0x2140 : prev === 0x210f ? 0x2141 : 0x2142);
        }
        break run;
      }
      if ((prev === 0x213e || prev === 0x1f71) && code === 0x21ea && kind()) return take(0x21ea);
      if (prev === 0x213e) {
        if (code === 0x1f41) return take(0x213e);
        k = 'hold';
      } else {
        if (prev === 0x1f41) {
          if (code === 0x21ea) return take(0x21ea);
          break run;
        }
        if (prev === 0x2113) {
          if (code > 0x1f85 && code < 0x1fbf && draw(3) === 0 && kind()) return code;
          k = 'after2113';
        } else if (prev === 0x1f47) {
          if (code === 0x1f44) return kind() ? 0x1f44 : 0;
          if (code === 0x212c) return kind() ? 0x212c : 0;
          if (code === 0x1f43) return kind() ? 0x1f43 : 0;
          if ((code === 0x1f45 || code === 0x20de) && kind()) return take(code);
          break run;
        } else if (prev === 0x1f4d) {
          if (code === 0x1f4a) {
            if (draw(2) === 0) return 0;
            if (!T.sameEvent(m, q, p)) return 0;
            return take(0x1f4a);
          }
          break run;
        } else {
          if ((prev === 0x1f43 || prev === 0x212c) && code === 0x1f9d && draw(2) !== 0) return take(prev);
          if (any(prev, 0x1f62, 0x1f63, 0x2150) && code === 0x21ea && kind()) return take(prev);
          if (prev === 0x1f5d) {
            if (code === 0x1f6f) return take(0x2143);
            break run;
          }
          if (play(prev) && code === 0x21ea && m.u8(q + 0xe) === m.u8(p + 0xc) && m.u8(q + 0xf) === m.u8(p + 0xd)) return take(prev);
          if (prev === 0x1f60) {
            if (code === 0x1f6f) return take(0x1f6f);
            break run;
          }
          if (prev === 0x21ea) {
            if (code === 0x1f70) return take(0x1f70);
            break run;
          }
          if (prev === 0x1f84 || prev === 0x1f85) {
            if (code === 0x1f75) {
              if (draw(3) === 0) return 0;
              return take(prev === 0x1f84 ? 0x2144 : 0x2145);
            }
            break run;
          }
          if (prev === 0x1f80) {
            if (code === 0x21ea) {
              if (draw(2) !== 0 && !sameSide()) { pushPeople(m, p, q, true); return 0x2146; }
              return take(prev);
            }
            break run;
          }
          k = prev === 0x1f5e ? 'hold' : 'kicks';
        }
      }
      if (k === 'hold') {
        // 008ec248
        if (code === 0x21ea && draw(5) !== 0 && sameSide() && !kind()) {
          pushPeople(m, p, q, true);
          return 0x2147;
        }
        k = 'kicks';
      }
      if (k === 'kicks') {
        // 008ec2a7
        if (prev === 0x2148 || prev === 0x214a || prev === 0x214c) {
          if (code === 0x1f60 || code === 0x1f5f) return take(prev + 1);
          break run;
        }
        if (play(prev)) {
          if (play(code) && m.i32(p + 0x10) > 0 && m.i32(p + 0x10) < 0x15 &&
              m.i32(q + 0x10) > 0 && m.i32(q + 0x10) < 0x15 &&
              m.u8(p + 0xc) === m.u8(q + 0xe) && m.u8(p + 0xe) === m.u8(q + 0xc)) return take(0x214e);
          if (code === 0x1f47) {
            const v = m.i32(q + 0x10);
            if (v > 0 && v < 0x15 && draw((0x16 - v) | 0) !== 0 &&
                m.u8(q + 0xe) === m.u8(p + 0xc) && m.u8(q + 0xf) === m.u8(p + 0xd)) return take(prev);
          }
        }
        if (prev === 0x214f) {
          if (code === 0x1f92) return take(0x214f);
          break run;
        }
        if (any(prev, 0x213e, 0x1f71, 0x1f72) && code === 0x1f75) return take(0x2151);
        if (prev === 8000) {
          if (code === 0x1f9d) return take(0x1f9d);
          break run;
        }
        if (prev !== 0x2021) {
          if (prev === 0x1f55) {
            if (code === 8000) return -0x2152;
            break run;
          }
          if (prev === 0x2113) { k = 'after2113'; }
          else if (play(prev)) { k = 'own'; }
          else break run;
        } else {
          if (any(code, 0x1f62, 0x1f63, 0x2150)) return -0x2153;
          k = 'own';
        }
      }
      if (k === 'after2113') {
        // 008ec566
        if (code === 0x1f62 || code === 0x2150) return -0x2153;
        break run;
      }
      if (k === 'own') {
        // 008ec590
        if (code !== 0x1f70) break run;
        if (sameSide()) return -0x2157;
        k = 'last-checks';
      }
    }
    if (k !== 'last-checks') {
      // 008ec5ad
      const r = viaShots();
      if (r === null) return lastCheck(code, prev);
      if (r !== undefined) return r;
    }
    // 008ec5d7
    if (any(prev, 0x215b, 0x215c, 0x215a, 0x215e, 0x215f, 0x215d) && code === 0x1f70) return -0x2157;
    if (prev === 0x1f70) {
      if (code === 0x1f76) {
        if (sameSide()) return 0;
        return take(0x2165);
      }
    } else if (prev === 0x2150) {
      if (code === 0x1f75) return take(0x2151);
    } else {
      const fk = v => any(v, 0x1f4b, 0x1f4c, 0x1f4e, 0x1f4f, 0x1f50, 0x1f51, 0x1f52, 0x1f53);
      if (fk(prev) && fk(code) && draw(2) !== 0) return -0x2169;
      if (prev === 0x216e) {
        if (code === 0x1f44) return kind() ? 0x216e : 0;
      } else {
        if (any(prev, 0x1f80, 0x2131, 0x2130) && code === 0x21ea) return take(prev);
        if ((prev === 0x1f73 || (prev > 0x20b8 && prev < 0x20c5) || prev === 0x20d0 || prev === 0x1f80) &&
            (code === 0x21ea || code === 0x1f47)) return take(prev);
      }
    }
    return lastCheck(code, prev);
  }
  // 008ec7f2
  const lastCheck = (code, prev) => (code === 0x21f6 && (prev === 0x21e5 || prev === 0x21e6) ? 0x21f6 : 0);

  const special = c => (c >= 0x2002 && c <= 0x2004) || c === 0x1fd4 || (c >= 0x20f1 && c <= 0x20f3);

  // 008eecc0 (008e4420): add an event to the list (code, the people bytes
  // a..d, value v, byte e, `again`, tick and time; tick -1 for "now").
  // Returns 1 when added (or replaced), 0 when dropped. During play with
  // the replay flag set (MATCH+0x6c8 bits 0 and 0x20000), the times come
  // from the replay clock; codes 0x1fd4, 0x2002..4 and 0x20f1..3 keep the
  // last record's times when later. The event may be varied (008ea330),
  // combined with the last one (combine), marks the code as used for the
  // side, and draws its variant by weight from the event table. A goal
  // (0x2153) or the end of a half (0x21f6/7) adds 0x219f or 0x21a0 when
  // 008fdcb0 allows it.
  function addEvent(m, t, code, a, b, c, d, v, e, again, tick, time) {
    const mt = m.u32(t + SRC);
    const flags = m.u32(mt + 0x6c8);
    code = i16(code);
    tick |= 0; time |= 0;
    let set = false;
    if ((flags & 1) && (flags & 0x20000) && !special(code)) {
      tick = Math.max(m.i32(mt + 0xbc), m.i32(mt + 0xa4));
      time = m.i32(mt + 0xac);
      set = true;
    }
    if (!set) {
      const n = m.i16(t + COUNT);
      if (n > 0 && special(code)) {
        const r = (t + Math.imul(n, 0x18)) >>> 0;
        tick = Math.max((m.i32(mt + 0xb0) - 1) | 0, m.i32(r - 0x14));
        time = Math.max((m.i32(mt + 0xac) - 1) | 0, m.i32(r - 0x10));
      } else if (tick === -1) {
        tick = m.i32(mt + 0xb0);
        time = m.i32(mt + 0xac);
      }
    }
    return withLocal(m, (mm, L) => {
      mm.w16(L, code);
      mm.w16(L + 2, 0);
      mm.w32(L + 4, tick);
      mm.w32(L + 8, time);
      mm.w8(L + 0xc, a);
      mm.w8(L + 0xd, b);
      mm.w8(L + 0xe, c);
      mm.w8(L + 0xf, d);
      mm.w32(L + 0x10, v);
      mm.w8(L + 0x14, e);
      if (mm.u8(mm.u32(mt + 0x7c) + 0x1c) === 0) code = i16(T.varyCode(mm, t, L));
      if (mm.i16(t + COUNT) !== 0 && (mm.u32(mm.u32(t + SRC) + 0x6c8) & 0x20000)) {
        const r = i16(combine(mm, t, L, again));
        if (r > 0) {
          if (r === NO_EVENT) return 0;
          return replaceLast(mm, t, r, L);
        }
        if (r < 0) code = i16(-r);
      }
      const n = mm.i16(t + COUNT);
      if (n !== 0) {
        const q = lastRecord(mm, t);
        if (mm.i16(q) === code && mm.u8(L + 0xc) === mm.u8(q + 0xc) && mm.u8(L + 0xd) === mm.u8(q + 0xd)) return 0;
      }
      mm.w8((mm.u32(t + SRC) + 0x41e25 + i16(code - 0x1f40) + Math.imul(i8(b), 0x2d8)) >>> 0, 1);
      const ev = (code - 0x1f40) | 0;
      const rec = table(mm).get(ev);
      let variant = 0;
      if (i16(rec.variants) > 1) {
        const pick = R.randomBelow(mm, t + RND, rec.total | 0);
        let acc = 0;
        for (let k = 0; i16(k) < i16(rec.variants); k++) {
          acc = (acc + i16(rec.weight(k))) | 0;
          if (pick < acc) { variant = k; break; }
        }
      }
      const r = (t + Math.imul(mm.i16(t + COUNT), 0x18)) >>> 0;
      mm.w16(r, code);
      mm.w8(r + 0xc, a);
      mm.w8(r + 0xd, b);
      mm.w8(r + 0xe, c);
      mm.w8(r + 0xf, d);
      mm.w32(r + 0x10, v);
      mm.w16(r + 2, variant);
      mm.w32(r + 4, tick);
      mm.w32(r + 8, time);
      mm.w8(r + 0x14, e);
      mm.w32((t + LAST_TICK + code * 4) >>> 0, tick);
      mm.w16(t + COUNT, mm.i16(t + COUNT) + 1);
      if (code === 0x2153 || code === 0x21f6 || code === 0x21f7) {
        const side = mm.i8(L + 0xd);
        // the commentator is looked up with the side byte as the slot too
        const who = () => playerOf(mm, mm.u32(t + SRC), side, side);
        const pc = mm.u8(L + 0xc), pd = mm.u8(L + 0xd);
        for (const line of [0x219f, 0x21a0]) {
          if (CM.lineAllowed(mm, who(), line)) {
            return addEvent(mm, t, line, pc, pd, -1, (1 - pd) & 0xff, 0, 0, 0, -1, -1);
          }
        }
      }
      return 1;
    });
  }

  // 008ef170 (008e48d0): drop the last record (queueing its event when the
  // table gives it follow-ups) and add `code` with the people, value and
  // times of the record p.
  function replaceLast(m, t, code, p) {
    const n = i16(m.i16(t + COUNT) - 1);
    m.w16(t + COUNT, n);
    const q = (t + Math.imul(n, 0x18)) >>> 0;
    const rec = table(m).get((m.i16(q) - 0x1f40) | 0);
    if (i16(rec.followA) !== 0 || i16(rec.followB) !== 0) {
      const mt = m.u32(t + SRC);
      const pl = m.i8(q + 0xc) > -1 ? playerOf(m, mt, m.i8(q + 0xd), m.i8(q + 0xc)) : 0;
      const side = m.i8(q + 0xd) > -1 ? m.u32((mt + 0x88 + m.i8(q + 0xd) * 4) >>> 0) : 0;
      A.queueEvent(m, m.u32(t + SRC), m.u16(q), side, pl);
    }
    return addEvent(m, t, code, m.u8(p + 0xc), m.u8(p + 0xd), m.u8(p + 0xe), m.u8(p + 0xf), m.u32(p + 0x10),
      0, 1, m.i32(p + 4), m.i32(p + 8));
  }

  // 0095e260 (00951f30) MATCH_TEAM: with the commentary on, add a team event
  // (no player; the side is 0 for the home team).
  function teamEvent(m, team, code, v, e) {
    const mt = m.u32(team + 0x62c);
    if (m.u8(mt + 0x41da8) === 0) return 0;
    const side = (team >>> 0) !== m.u32(mt + 0x88) ? 1 : 0;
    return addEvent(m, (mt + 0x5eec) >>> 0, code, -1, side, -1, 1 - side, v, e, 0, -1, -1);
  }
  // 008fe7c0 (008f4010) MATCH_PLAYER: the same for a player (slot +0x830, side +0x74).
  function playerEvent(m, p, code, v, e) {
    const mt = m.u32(p + 0x68);
    if (m.u8(mt + 0x41da8) === 0) return 0;
    const side = m.u8(p + 0x74);
    return addEvent(m, (mt + 0x5eec) >>> 0, code, m.u8(p + 0x830), side, -1, (1 - side) & 0xff, v, e, 0, -1, -1);
  }
  // 008fe830 (008f4080): a player event with a second player `o` (or none).
  function pairEvent(m, p, code, o, v, e) {
    const mt = m.u32(p + 0x68);
    if (m.u8(mt + 0x41da8) === 0) return 0;
    if (o >>> 0) {
      return addEvent(m, (mt + 0x5eec) >>> 0, code, m.u8(p + 0x830), m.u8(p + 0x74), m.u8(o + 0x830), m.u8(o + 0x74),
        v, e, 0, -1, -1);
    }
    return playerEvent(m, p, code, v, e);
  }

  // 00961390 (00955030) MATCH_TEAM: now and then, while the team keeps the
  // ball near the opponents' line (MATCH_BALL::near_own_line at the ball
  // spot), the commentary says it is pressing (0x21eb): at most once in
  // 0x3c0 ticks (MATCH+0xfc), on a commentary draw against the team's
  // possession figures (+0x584 every 7..11, or +0x580 above 700 plus a
  // draw growing with the minute).
  function pressingComment(m, team, check) {
    const mt = m.u32(team + 0x62c);
    if (m.u8(mt + 0x41da8) === 0) return;
    if (!(m.i32(mt + 0xfc) < ((m.i32(mt + 0xb0) - 0x3c0) | 0))) return;
    const k = (R.randomBelow(m, mt + 0x413d4, 5) + 7) | 0;
    m.w32(TEMP_A, k);
    const near = () => {
      const mm = m.u32(team + 0x62c);
      return B.nearOwnLine(m, m.u32(mm + 0x68), team | 0, m.i32(mm + 0x6d4));
    };
    const said = v => {
      teamEvent(m, team, 0x21eb, v, 0);
      const mm = m.u32(team + 0x62c);
      m.w32(mm + 0xfc, m.i32(mm + 0xb0));
    };
    if ((check & 0xff) !== 0 && m.i32(team + 0x584) % k === 0 && near()) {
      said((m.i32(team + 0x584) + 10) | 0);
      return;
    }
    const mm = m.u32(team + 0x62c);
    const r = R.randomBelow(m, mm + 0x413d4, (div(m.i32(mm + 0xb0), 20) + 0x9c4) | 0);
    if (!(m.i32(team + 0x580) > ((r + 0x2bc) | 0))) return;
    if (!near()) return;
    let v = div((m.i32(m.u32(team + 0x62c) + 0xb0) - m.i32(m.u32(team + 0x28) + 0x588)) | 0, 8);
    if (v < 10) v = 10;
    said(v);
  }

  // 009058d0 (008faef0) MATCH_PLAYER: the commentary on a shot by the
  // player (this): the chance's value (008d2980 with `onTarget` == 0 as
  // its kind) picks a "great chance" line for the team or the player
  // (0x201d..0x2020, 0x21fd), or, for a plain shot, by the shot kind
  // (MATCH+0x1a0), its angle off the goal line (+0x1cc/+0x1d0 to the goal
  // centre), the distance (+0x1b0) and +0x1b8 a "should have done better"
  // line (0x1fdd..0x1fdf); each adds to the team's +0x598 figure. Last, a
  // line for the player at MATCH+0x42674 when the third value is big.
  function shotComment(m, p, onTarget) {
    const mt = () => m.u32(p + 0x68);
    const goalY = m.u8(p + 0x5b) !== 0 ? m.i32(p + 0x78) : 0;
    const angle = Pe.angleTo(m, m.i32(mt() + 0x1cc), m.i32(mt() + 0x1d0), m.i32(p + 0x80), goalY);
    const off = i16(B.headingDifference(m, angle, m.u8(p + 0x5b) !== 0 ? 0 : 0xb4));
    let e7 = (div(Math.imul(off, off), 0x78) + div(off, 2)) | 0;
    let d = m.i32(mt() + 0x1b0);
    if (d < 100) {
      if (e7 > 0x32) {
        d = (d + e7 - 0x32) | 0;
        if (d > 100) d = 100;
      }
      e7 = div(Math.imul(d, e7), 100);
    }
    e7 = (e7 - i16(B.headingDifference(m, angle, m.u16(mt() + 0x1c6)))) | 0;
    const kind = m.i32(mt() + 0x1a0);
    if (kind >= 0x138 && kind <= 0x13b) return;
    const team = m.u32(p + 0x6c);
    const say = code => playerEvent(m, p, code, 0, 0);
    const sayAgain = (who) => { if (CM.lineAllowed(m, who, 0x21fd)) playerEvent(m, who, 0x21fd, 0, 0); };
    const great = () => A.addTeam598(m, m.u32(p + 0x6c), m.i32(mt() + 0xa0f80));
    const good = () => A.addTeam598(m, m.u32(p + 0x6c), m.i32(mt() + 0xa0f74));
    const pick = () => (m.u8(m.u32(p + 0xc60) + 0xe) === 2 ? 0x1fdf : 0x1fde);
    // the three ints and the flag byte are locals of the original (zeroed)
    const [a, b, c, big] = withLocal(m, (mm, L) => {
      CH.chanceValue(mm, mt(), team, L, L + 4, L + 8, L + 0xc, (onTarget & 0xff) === 0 ? 1 : 0);
      return [mm.i32(L), mm.i32(L + 4), mm.i32(L + 8), mm.u8(L + 0xc)];
    });
    if (big !== 0) {
      great();
      say(0x201e);
      sayAgain(p);
    } else if (a > 5000) {
      great();
      if (b <= 3000) teamEvent(m, m.u32(p + 0x6c), 0x201d, 0, 0);
      else if ((onTarget & 0xff) !== 0) { say(0x2020); sayAgain(p); }
      else say(0x201f);
    } else if (b > 5000) {
      great();
      say(0x2020);
      sayAgain(p);
    } else if (a > 3000) {
      great();
      teamEvent(m, m.u32(p + 0x6c), 0x201d, 0, 0);
    } else {
      const k = m.i32(mt() + 0x1a0);
      if (k === 0x136 && off < 0x2d) {
        good();
        say(m.u8(m.u32(p + 0xc60) + 0xe) === 2 ? 0x1fdf : m.i32(mt() + 0x1b0) >= 0xb4 ? 0x1fde : 0x1fdd);
      } else if (k === 0x131 || k === 0x130) {
        // nothing
      } else if (k === 0x132 || k === 0x133 || k === 0x134 || k === 0x135 || k === 0x137) {
        const lim = ((Math.imul((0x4b - m.i32(mt() + 0x1b0)) | 0, 2) - e7) | 0);
        if (m.i32(mt() + 0x1b8) < lim) { good(); say(pick()); }
      } else {
        let need = Math.imul((0x4b - e7) | 0, 2);
        m.w32(TEMP_B, need);
        const dist = m.i32(mt() + 0x1b0);
        if (dist < 100) {
          need = (need + 100 - dist) | 0;
          m.w32(TEMP_B, need);
        } else if (dist > 0xb4) {
          let f = m.i32(mt() + 0x1b8);
          if (f < 1) f = 1;
          need = (need - Math.imul((dist - 0xb4) | 0, f)) | 0;
          m.w32(TEMP_B, need);
        }
        const sq = v => Math.imul(v, v);
        const near = () => { const v = div(sq(m.i32(mt() + 0x1b0)), 0xb4); return v > 0x96 ? 0x96 : v; };
        const late = () => { const v = m.i32(mt() + 0x1b8), w = div(sq(v), 0x19); return v > w ? v : w; };
        const x = near() < late() ? near() : late();
        let room = (0x168 - div(sq(off), 0x14)) | 0;
        if (room < 100) room = 100;
        const got = (div(sq(m.i32(mt() + 0x1b0)), room) + x) | 0;
        if (got < need) { good(); say(pick()); }
      }
    }
    const pl = () => m.u32(mt() + 0x42674);
    if (m.i32(mt() + 0x1a0) !== 0x130 && pl() !== 0 && c > 3000) {
      playerEvent(m, pl(), 0x201c, 0, 0);
      sayAgain(pl());
    }
  }

  const api = { combine, addEvent, replaceLast, teamEvent, playerEvent, pairEvent, pressingComment, shotComment,
    replayEventTable, NO_EVENT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMEvents = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
