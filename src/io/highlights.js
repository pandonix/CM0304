// P3-UI5: the session's highlight lists, built as the original's session
// builds them (005aec90, 4.1.5), from the engine's memory after each tick.
//
// Where it runs: before a human watches a match the original's session plays
// it to the end once (MATCH_SESSION::calculate_incidents 005b0ac0 calls
// 005aec90, which runs MATCH::simulate a tick at a time) and, after every
// tick, turns the new commentary records into highlight stretches, one list
// per watch mode (0 Full Match, 1 Extended, 2 Key, 3 Only Commentary, 4 the
// goals). The watched match is then played again and the controller picks
// each stretch's view from these lists (005ae9c0). Here the engine worker
// (src/io/engine-world.js liveMatch) plays the match once, so the builder
// runs alongside it: after each tick, on the same memory, the same rules.
// The lists only depend on what has been played, except that a stretch's
// last tick is set when play next stops; the screen stays far enough behind
// the engine for that (src/ui/frame-driver.js).
//
// It reads the engine (the commentary list at MATCH +0x5eec, the clock and
// state fields) and asks the engine's own rules in src/core/incidents.js;
// it writes nothing but the abs() scratch global those rules write. The
// incident text (008ecb60) is the screen's business and is not built.
//
// A highlight (MATCH_KEY_INCIDENT, 005a6c50; field offsets in brackets):
//   start [+0x10]      first tick shown
//   startIdx, endIdx [+0x14, +0x16]  first and last commentary record
//   first, key [+0x18, +0x30]  copies of the first record and the record it
//                      was made for ({ code, tick, people: 4 bytes })
//   end [+0x48]        last tick (-1 until play stops)
//   level [+0x4c]      importance (008eadd0), 2..7
//   kind [+0x4d]       1 commentary only, 2 card-like, 3 play
//   minute [+0x4e]     the clock's minute when it was made
//   replay [+0x50..]   the replay window of a goal (three ticks) or -1s
//
// Floating point: the original's x87 runs at double precision (control
// word 0x27f), so JS doubles give the same results.
'use strict';
const I = require('../core/incidents.js');
const P = require('../core/act-player.js');
const A = require('../core/act-common.js');
const Q = require('../core/query.js');

const HANDLER = 0x5eec, COUNT = 0x4086c, REC = 0x18;
const LISTS = 5;
const MIN_LEVEL = 2;          // calculate_incidents and the controller both pass 2

function evCopy(m, p) {
  return { code: m.i16(p), tick: m.i32(p + 4), people: [m.i8(p + 0xc), m.i8(p + 0xd), m.i8(p + 0xe), m.i8(p + 0xf)] };
}
const NO_REPLAY = [-1, -1, -1];

function create(m, mt, opts) {
  opts = opts || {};
  const minLevel = opts.minLevel == null ? MIN_LEVEL : opts.minLevel;
  const st = {
    next: 0,                  // first record not looked at (local_1a0)
    lastTick: 1000000,        // tick of the last record that made a highlight (local_154)
    lastIdx: [-1, -1, -1, -1, -1],   // per list, the last record used (local_104)
    lists: [[], [], [], [], []],
    version: 0,               // bumped on every change (the worker resends)
    stopped: 0,               // 008d6a00 after the last tick (frameFlags)
  };
  const rec = i => (mt + HANDLER + REC * i) >>> 0;
  const tickNow = () => m.i32(mt + 0xb0);
  const s = () => A.f64(m, mt + 0xa0f48);
  const clockRuns = () => ((m.u32(mt + 0x6c8) >>> 17) & 1) === 1;
  const s16 = v => (v << 16) >> 16;

  // The view-kind test used throughout: commentary-style for this list.
  const talky = (L, kind) => L === 3 || kind === 1 || (kind === 2 && L !== 1);

  // The tick the stretch starts at, and the first record (005af1c9 ..).
  function startOf(L, i, ev, level, kind, d, startIdx) {
    const T = m.i32(ev + 4);
    let first = rec(startIdx);
    let F = m.i32(first + 4);
    const sc = s();
    const code = m.i16(ev);
    let start;
    if (code >= 0x1ff5 && code <= 0x1ff9) {
      const ref = m.u32(mt + 0x78);
      const r9c = m.i32(ref + 0x9c), f8 = m.i32(mt + 0xf8);
      if (talky(L, kind)) start = f8 > r9c ? m.i32(ref + 0xa0) : r9c;
      else {
        const c = Math.max(F, T - 0x50);
        const x = (f8 > r9c ? m.i32(ref + 0xa0) : r9c) - 80 / sc;
        start = Math.trunc(x < c ? x : c);
      }
    } else if (talky(L, kind)) {
      const cube = Math.imul(Math.imul(d, d), d);
      start = Math.max(T - 0x50, Math.min(F, T - cube));
      // back to the record just before the start
      let k = startIdx;
      while (k > 0 && F > start) {
        F = m.i32(rec(k - 1) + 4);
        k--;
        if (start > F) { start = F; break; }
      }
      startIdx = k;
      first = rec(k);
    } else {
      const c = Math.max(F, T - (level === 7 ? 0xa0 : 0x50));
      const x = T - 80 / sc;
      start = Math.trunc(x < c ? x : c);
    }
    return { start, startIdx, first };
  }

  // Keep the start clear of the kick-off / restart ticks (005af423 ..).
  function adjustStart(L, level, kind, d, start) {
    const inv = 1 / s();
    let len = Math.trunc(inv * 80);
    if (talky(L, kind)) return start;
    if (level >= 6) {
      const cap = L === 1 ? 45 : L === 2 ? 30 : -1;
      if (cap >= 0) {
        const y = Math.min(d * d, cap) * 8;
        if (!(len > y * inv)) len = Math.trunc(y * inv);
      }
    }
    const f8 = m.i32(mt + 0xf8);
    if (f8 >= start - len && f8 <= start) {
      const x = f8 - inv * 16;
      start = Math.trunc(start < x ? start : x);
    } else if (m.i32(mt + 0x114) + inv * 240 > start) start = m.i32(mt + 0x114);
    if (f8 > start) {
      if (start <= f8 - 16) start = f8 - 16;
    } else {
      const e8 = m.i32(mt + 0xe8);
      if (e8 >= start - len && e8 <= start) {
        const x = e8 - inv * 16;
        start = Math.trunc(start < x ? start : x);
      }
    }
    return start;
  }

  // The gap within which a new stretch joins the list's last one.
  function gap(L, kind, d, last, inc, second) {
    if (L === 3 || kind === 1) {
      if (L === 1) return d ? 160 : 8;
      if (L === 2 || (second && L === 4)) return d ? 80 : 8;
      return d ? 120 : 8;
    }
    if (kind === 2) {
      if (L === 1) return 240;
      if (L === 2 || (second && L === 4)) return d ? 80 : 8;
      return d ? 120 : 8;
    }
    if (L === 1) return 240;
    const k1 = x => x === 1 || x === 2;
    return k1(last.kind) || k1(inc.kind) ? 80 : 160;
  }

  // One new record that made the level: the stretch for list L, merged
  // into the list's last one when close enough (005af154 .. 005b02d0).
  function addTo(L, i, ev, r, d, replayOk) {
    const tick = tickNow();
    let startIdx = s16(i - d > 0 ? i - d : 0);
    if (startIdx <= st.lastIdx[L] + 1) startIdx = s16((st.lastIdx[L] + 1) & 0xffff);
    st.lastIdx[L] = s16(i);
    const so = startOf(L, i, ev, r.level, r.kind, d, startIdx);
    let start = adjustStart(L, r.level, r.kind, d, so.start);
    startIdx = so.startIdx;
    const base = {
      start: start > 0 ? start : 0, startIdx, endIdx: s16(i), first: evCopy(m, so.first), key: evCopy(m, ev),
      end: -1, level: r.level, kind: r.kind, minute: P.periodMinute(m, mt, m.i32(mt + 0xac)) & 0xff, replay: NO_REPLAY,
    };
    let inc;
    if (replayOk) {
      const end = L === 3 ? Math.max(tick, start) + 1 : -1;
      inc = Object.assign(base, { end, replay: [Math.max(start, tick - 0x30), Math.max(start, tick - 0x10), tick + 4] });
    } else if (r.kind === 1 || r.kind === 2 || L === 3) {
      inc = Object.assign(base, { end: Math.max(start, tick) + 1 });
    } else if (clockRuns() || r.level !== 7) {
      inc = base;
    } else {
      inc = Object.assign(base, { end: Math.max(start, tick) + 1, level: 7 });
    }
    const list = st.lists[L];
    if (!list.length) { list.push(inc); return; }
    let last = list[list.length - 1];
    let g = gap(L, r.kind, d, last, inc, false);
    if (!clockRuns() && r.level !== 7 && last.level === 7 && L !== 3) {
      // (replaced, not changed: the rows are cached by object)
      last = list[list.length - 1] = Object.assign({}, last, { end: tick + 1 });
    }
    let merged = 0;
    for (;;) {
      const lo = start - g;
      if (last.start < lo && last.end < lo && last.end !== -1) break;
      if (clockRuns() && last.level === 7 && last.end > -1 && last.end < start) break;
      if (!clockRuns() && last.level === 7) {
        if (!I.mergeStop(m.i16(ev))) break;
        if (merged) break;
      }
      if (I.mergeStop(last.key.code)) break;
      merged++;
      let check = false;
      if (L === 2) check = !(inc.kind > 2 || last.kind > 2);
      else if (L === 1) check = inc.kind === 1 && last.kind === 1;
      if (check && last.key.tick !== inc.key.tick && last.end > -1 && last.end < inc.start) break;
      if (inc.start > last.start || inc.startIdx > last.startIdx) {
        inc.start = last.start; inc.startIdx = last.startIdx;
        start = last.start;
        inc.first = last.first;
        if (last.replay[0] > -1 && inc.replay[0] === -1) inc.replay = last.replay;
        if (last.end === -1 && clockRuns()) inc.end = -1;
      }
      if (last.level > inc.level) {
        // the new one folds into the last
        list[list.length - 1] = Object.assign({}, last, { end: inc.end, endIdx: s16(i), key: evCopy(m, ev), replay: inc.replay,
          kind: Math.max(last.kind, r.kind) });
        inc = null;
      } else {
        inc.kind = Math.max(last.kind, r.kind);
        list.pop();
      }
      if (!list.length) break;
      last = list[list.length - 1];
      if (!inc) return;
      g = gap(L, r.kind, d, last, inc, true);
    }
    if (inc) list.push(inc);
  }

  // After a tick: the new records, then the close of open stretches.
  function afterTick() {
    const count = m.i16(mt + COUNT);
    let changed = false;
    if (st.next < count) {
      let seen2000 = false;
      for (let i = st.next; i < count; i++) {
        const ev = rec(i), prev = i ? rec(i - 1) : 0;
        if (seen2000 || m.u16(ev) === 0x2000) seen2000 = true;
        const r = I.importance(m, mt, ev, st.lastTick, prev);
        if (r.level < minLevel) continue;
        let d = r.delta << 24 >> 24;
        const noLead = d === -1;
        if (d < 1) d = 0;
        st.lastTick = tickNow();
        let replayOk = false;
        if (r.level === 7 && I.goalEvent(m.i16(ev))) {
          if (d <= 9) d = 9;
          replayOk = !seen2000;
        }
        for (let L = 0; L < LISTS; L++) {
          if (noLead && (L === 3 || (L !== 1 && r.level <= 3))) continue;
          if ((L === 4 || L === 0) && !replayOk) continue;
          if (L === 2 && r.level < 5 && r.kind === 3) continue;
          if (L === 3 && r.level < 5) continue;
          addTo(L, i, ev, r, d, replayOk);
          changed = true;
        }
      }
      st.next = count;
    }
    st.stopped = I.stoppageKind(m, mt) | 0;
    if (st.stopped) changed = close() || changed;
    if (changed) st.version++;
    return changed;
  }

  // Play has stopped (008d6a00): every stretch at a list's end still open
  // gets its last tick (005b0322 ..).
  function close() {
    let changed = false;
    const tick = tickNow(), sc = s(), f = m.u32(mt + 0x6c8);
    for (let L = 0; L < LISTS; L++) {
      const list = st.lists[L];
      let later = null;
      for (let j = list.length - 1; j >= 0; j--) {
        const inc = list[j];
        if (inc.end !== -1) break;
        let end;
        const h = m.u32(mt + 0x423f8);
        if (talky(L, inc.kind)) end = tick + 8;
        else if (h && m.u8(h + 0x8ad)) end = tick - Math.trunc(-24 / sc);
        else if (f & 0x400) {
          const a = 1 / sc, R5 = m.i32(mt + 0x5edc);
          const U = a * 160 + tick, mn = R5 < U ? R5 : U, V = a * 24 + tick;
          end = Math.trunc(V > mn ? V : mn);
        } else if (!(Q.queryC40(m, mt) & 0xff) && !(Q.queryDA0(m, mt) & 0xff)) {
          end = tick + 1;
        } else {
          const M = Math.max(m.i32(m.u32(mt + 0x68) + 8), tick), W = 48 / sc + tick;
          end = Math.trunc(M < W ? M : W);
        }
        const a8 = m.i32(mt + 0xa8);
        if (a8 > 0 && inc.start <= a8) {
          const c = a8 - Math.trunc(-80 / sc);
          if (end > c) end = c;
        }
        let drop = false;
        if (later) {
          if (inc.start < later.start) {
            const t = Math.max(inc.start + 1, later.start - 8);
            if (end >= t) end = t;
          } else drop = true;
        }
        if (drop) {
          list.splice(j, 1);
        } else {
          list[j] = Object.assign({}, inc, { end });
        }
        changed = true;
        later = list[j];
      }
    }
    return changed;
  }

  // P3-UI6: the last tick whose highlights can no longer change. The
  // original's session builds the lists over the whole match before it is
  // watched; here they grow with the engine, so the screen must not take a
  // decision for a tick a later record or stoppage could still change.
  // From the rules above, for a record made at tick T or later:
  //   * a commentary-style stretch starts at T - 80 or at the latest record
  //     before that (the walk back in startOf); the referee codes at the
  //     referee's whistle ticks;
  //   * a play stretch at T - max(160, 80 / s) at the earliest, moved back
  //     by adjustStart at most 240 / s, then len + 16 / s (len up to 360 / s);
  //   * it joins earlier stretches whose end is within 240 ticks (the widest
  //     gap), one after the other from the list's end;
  //   * close() sets only open ends; a level-7 stretch at the end of list
  //     1 or 2 has its end moved by a later record of another level while
  //     the clock stands (lists 0 and 4 take goals only).
  // So the stretches a later change can reach are the trailing ones that
  // are open, end within 240 ticks of the earliest start, or are such a
  // level-7 stretch; everything before the first of them is final. Lists
  // 0..3 (the watch modes). Returns -1 before anything is known.
  function settled() {
    const T = tickNow() - 2;
    const inv = 1 / s();
    let from = Math.min(T - Math.max(160, 80 * inv) - (240 + 360 + 16) * inv, T - 80);
    // the walk back: the latest record before T - 80
    const count = m.i16(mt + COUNT);
    let k = count - 1;
    while (k >= 0 && m.i32(rec(k) + 4) >= T - 80) k--;
    if (k >= 0) from = Math.min(from, m.i32(rec(k) + 4));
    else from = Math.min(from, 0);
    // the referee codes start at the referee's whistle ticks: +0xa0 once
    // +0xf8 is past +0x9c, else +0x9c (both only move on, to the tick then)
    const ref = m.u32(mt + 0x78), r9c = m.i32(ref + 0x9c), ra0 = m.i32(ref + 0xa0);
    const whistle = m.i32(mt + 0xf8) > r9c ? Math.min(ra0, T) : Math.min(r9c, ra0, T);
    from = Math.min(from, whistle - 80 * inv);
    from = Math.floor(from) - 1;
    const B = from - 240;
    let lo = B;
    for (let L = 0; L < 4; L++) {
      const list = st.lists[L];
      for (let j = list.length - 1; j >= 0; j--) {
        const inc = list[j];
        const reach = inc.end === -1 || inc.end >= B || (j === list.length - 1 && inc.level === 7 && (L === 1 || L === 2));
        if (!reach) break;
        if (inc.start < lo) lo = inc.start;
      }
    }
    return Math.max(-1, lo - 1);
  }

  // State for the engine's checkpoints (stretches are replaced, never
  // changed in place, so a shallow copy of each list is enough).
  function mark() {
    return { next: st.next, lastTick: st.lastTick, lastIdx: st.lastIdx.slice(), lists: st.lists.map(l => l.slice()), version: st.version,
      stopped: st.stopped };
  }
  function rewind(k) {
    st.next = k.next; st.lastTick = k.lastTick; st.lastIdx = k.lastIdx.slice();
    st.lists = k.lists.map(l => l.slice()); st.version = k.version + 1; st.stopped = k.stopped | 0;
  }
  return { afterTick, mark, rewind, settled, get lists() { return st.lists; }, get version() { return st.version; }, state: st };
}

// The engine's half of the quiet-tick rule of the 2D view (0059ceb0, view
// 1): after stepping a tick the controller steps on through the same update
// while a restart is being set up and nothing is due. Read at a loop head
// (the state after tick +0xb0); true when the engine side lets it go on:
//   * a restart pending (008d68c0 with 1) or state bit 0, and
//   * a taker named (+0x42424), or +0x6ce set, or +0x5ee4 still ahead,
// and none of: the referee's +0xa0 less than 40 ticks back, the restart
// tick (+0x5edc) not passed, a queued decision (+0x100 / +0x104 / +0x108)
// less than 40 ticks back, the ball's +0x3f06 set with its +0x10 less than
// 16 ticks back. The controller's own conditions (the stretch's end, the
// bar, the highlight's first and last ticks) are the screen's (pacing.js).
function quietTick(m, mt) {
  const t = m.i32(mt + 0xb0), f = m.u32(mt + 0x6c8);
  if (!(A.restartPending(m, mt, 1) & 0xff) && !(f & 1)) return 0;
  if (m.u32(mt + 0x42424) === 0 && m.u8(mt + 0x6ce) === 0 && m.i32(mt + 0x5ee4) <= t) return 0;
  if (t < ((m.i32(m.u32(mt + 0x78) + 0xa0) + 0x28) | 0)) return 0;
  if (t <= m.i32(mt + 0x5edc)) return 0;
  if (t <= ((m.i32(mt + 0x100) + 0x28) | 0) || t <= ((m.i32(mt + 0x104) + 0x28) | 0) || t <= ((m.i32(mt + 0x108) + 0x28) | 0)) return 0;
  const ball = m.u32(mt + 0x68);
  if (m.u8(ball + 0x3f06) && t < ((m.i32(ball + 0x10) + 0x10) | 0)) return 0;
  return 1;
}

// P3-UI6: the frame's flags for the screen's controller (the `quiet` row of
// each frame): bit 0 quietTick; bit 1 MATCH +0x6cc (a goal in the tick
// just played: the bar goes back to the kick-off record, 0059a880); bit 2
// a restart pending (008d68c0 with 1); bit 3 that and no kick under way
// (not 008d1df0, not 008d1ce0, +0x42414 clear), when a 2D-view line holds
// for its own time (0059a880); bit 4 play stopped (008d6a00, as the
// builder found it after the tick before: 00596160).
function frameFlags(m, mt, hl) {
  let f = quietTick(m, mt);
  if (hl && hl.state.stopped) f |= 16;
  if (m.u8(mt + 0x6cc)) f |= 2;
  if (A.restartPending(m, mt, 1) & 0xff) {
    f |= 4;
    if (!(Q.queryDF0(m, mt) & 0xff) && !(Q.queryCE0(m, mt) & 0xff) && m.u32(mt + 0x42414) === 0) f |= 8;
  }
  return f;
}

// The lists as recording rows: [list, start, startIdx, endIdx, firstId,
// firstTick, keyId, keyTick, end, level, kind, minute, replay0..2], ids
// as commentary ids (code - 8000); the screen reads them back with
// src/ui/pacing.js listsOf. rowsOf reuses the row of a stretch
// object it has seen (the worker resends only from the first new row).
const ROW_FIELDS = ['list', 'start', 'startIdx', 'endIdx', 'firstId', 'firstTick', 'keyId', 'keyTick', 'end', 'level', 'kind',
  'minute', 'replay0', 'replay1', 'replay2'];
function rowMaker() {
  const cache = new WeakMap();
  return function rowsOf(lists) {
    const out = [];
    lists.forEach((list, L) => {
      for (const inc of list) {
        let row = cache.get(inc);
        if (!row || row[0] !== L) {
          row = [L, inc.start, inc.startIdx, inc.endIdx, inc.first.code - 8000, inc.first.tick, inc.key.code - 8000, inc.key.tick,
            inc.end, inc.level, inc.kind, inc.minute, inc.replay[0], inc.replay[1], inc.replay[2]];
          cache.set(inc, row);
        }
        out.push(row);
      }
    });
    return out;
  };
}
module.exports = { create, rowMaker, quietTick, frameFlags, ROW_FIELDS, MIN_LEVEL };
