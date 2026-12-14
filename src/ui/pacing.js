// Playback pacing (P3-UI4): how fast the match moves on the screen, and how
// it waits for the commentary bar, as the original's match controller
// paces it. Pure rules and a small stepper; no DOM, no engine. The frame
// driver (frame-driver.js) asks it how many ticks to step on each animation
// frame; the screen (match-screen.js) tells it when the bar shows a line.
// Pacing never changes a frame: it only decides when the next one is shown.
//
// What the original does (4.1.5 exe; rules in our words):
//   * The session decides, for each stretch of the match, one of three
//     client views (005ae9c0, sent to the controller in the update message
//     read by 0059c550, stored at controller +0x2cc8 by 00596cb0):
//       1 PITCH       the 2D pitch, one tick per update;
//       2 FAST        fast-forward, no pitch and no new commentary;
//       3 COMMENTARY  commentary pace, the match waits for the bar.
//     Watch mode Full Match (session +0x80 = 0, the lowest choice of the
//     clients, 005ae160) is PITCH throughout. The other watch modes go
//     FAST between highlights; inside a highlight Extended shows the pitch,
//     Key shows the pitch for the most important ones, commentary for the
//     others (and fast-forwards Key-level incidents that score low),
//     Only Commentary uses COMMENTARY (005ae9c0 with 005a5fa0).
//   * The step timer (+0x2c20) is checked by 0059d9f0, which then runs the
//     view's step (0059ceb0) and the bar (0059a880):
//       PITCH: one tick, timer T x 0.125 ms where T is 4000/2000/1000/600/300
//         by the highlights bar speed (00595d50; 1000 when live, 0059b3b0),
//         i.e. 125 ms a tick = 8 ticks a second. The Options speed has no
//         part in it. Within the same update the controller also steps
//         through quiet ticks (the loop in 0059ceb0, P3-UI5): while a
//         restart is being set up and nothing is due (the engine's half,
//         frame row `quiet`, src/io/highlights.js quietTick), the view's
//         stretch has not ended, the bar is on its last line and has no
//         event under 16 ticks old waiting, and, outside Full Match, the
//         highlight began more than 48 ticks ago and ends more than 40
//         ticks on (quietOk below).
//         Drawing (0059d9f0, P3-UI5): every update moves each icon's
//         previous position to the current one, and a PITCH update sets the
//         current one from the tick reached; between updates the icons are
//         drawn at prev + (cur - prev) x f, f = (now + period - deadline) /
//         period of the step timer, not clamped (fraction below). The
//         heading is not smoothed.
//       FAST: up to 40 ticks, timer trunc(n x 10 / (speed x 8)) ms, i.e.
//         800 ticks a second at Normal, 1600 at Fast, 400 at Slow.
//       COMMENTARY: one tick, timer 1 ms (a GetTickCount deadline, so in
//         practice one tick per tick-count step, 64 a second). No step while
//         the next commentary event has been reached and the bar has not
//         taken it, or while the newest event still has lines to show.
//   * When the bar takes a line in COMMENTARY (0059a880) it sets both the
//     line timer (+0x2c50, when the next line may come) and the step timer
//     to trunc(d / speed), d the variant's milliseconds; for the
//     incident's key event (008ea2a0) to d unscaled. So each line holds the
//     match for its own time, and the speed setting scales the hold.
//     In PITCH the line timer is d, or 700 ms while play goes on around it,
//     and the step timer is left alone: the match never waits.
//   * The bar's clear timer (+0x2c80; how long the last line stays when
//     nothing follows) is commentary.js lineTimes in COMMENTARY; in PITCH it
//     is d, or 2000 for a key event, or max(d, 3000) for the last line, none
//     scaled by speed.
//   * The highlights (P3-UI5): the session's lists (005aec90, src/io/
//     highlights.js; the engine worker sends them as `highlights` rows,
//     listsOf below), one per watch mode. The view at a tick (005ae9c0,
//     sessionView): inside a highlight [start, end) PITCH when the mode is
//     Full Match, the highlight is play (kind 3) and important enough for
//     the mode (005a5fa0: Key level 5+, the goals list level 7, Only
//     Commentary never, Extended always), or card-like (kind 2) in
//     Extended; FAST for a less important play highlight in Key; else
//     COMMENTARY. Outside: PITCH in Full Match, else FAST.
//   * The bar (0059a880, P3-UI5): in COMMENTARY (and in PITCH outside Full
//     Match while the ball is out of play) it skips to the highlight's
//     first event; the line of the highlight's key event (008ea2a0) holds
//     the match unscaled, as do all lines of a highlight whose key event's
//     record has byte +3 set (the flag 008ecb60 returns, controller
//     +0x2cdc); after the key event's last line, or once the bar is more
//     than 5 events past it, a COMMENTARY highlight runs on FAST to its end
//     (+0x2cc9, 00596cb0 with 2).
// Recordings without `highlights` rows (record_frames.py, the mock) use
// incidents() below, a stand-in from the events.cfg importance and a fixed
// window.
(function (root) {
  'use strict';

  const VIEW = { PITCH: 1, FAST: 2, COMMENTARY: 3 };
  const MODE = { FULL: 0, EXTENDED: 1, KEY: 2, COMMENTARY: 3 };
  // Highlights bar speeds 1..5 (00595d50; anything else 1000).
  const PITCH_T = [4000, 2000, 1000, 600, 300];
  const LIVE_PITCH_SPEED = 3;
  const TICK_COUNT_MS = 1000 / 64;   // the 1 ms deadline as GetTickCount sees it
  const FAST_CHUNK = 40;             // 0x28 ticks per FAST update
  const PITCH_LINE_MS = 700;         // 0x2bc, a PITCH line while play goes on
  // Stand-in highlight window (ticks): before the event, longer for the
  // most important; after it, the controller's 8-tick extension (00596160).
  const LEAD = [0, 80, 160], TAIL = 8;
  // A late animation frame does not run the match in a burst: the stepper
  // drops time it is behind by more than this.
  const MAX_LAG_MS = 250;

  const ftol = x => Math.trunc(x);   // MSVC _ftol (00a40030) truncates
  const speedOf = s => (s > 0 ? s : 1);

  // Milliseconds of one PITCH update for highlights bar speed id (1..5).
  function pitchTickMs(speedId) {
    const T = PITCH_T[(speedId | 0) - 1] || 1000;
    return ftol(T * 0.125);
  }
  // Milliseconds of a FAST update that stepped n ticks (at least 1 counted).
  function fastMs(n, speed) { return ftol(Math.max(1, n) * 10 / (speedOf(speed) * 8)); }
  // How long a line shown in COMMENTARY holds the match (and when the next
  // line may come): d / speed, d unscaled for the incident's key event.
  function holdMs(d, speed, key) { return key ? d : ftol(d / speedOf(speed)); }
  // When the next line may come after a line in a view.
  function lineMs(view, d, speed, o) {
    o = o || {};
    if (view === VIEW.COMMENTARY) return holdMs(d, speed, o.key);
    return o.playOn ? PITCH_LINE_MS : d;
  }
  // How long the last line stays when nothing follows, PITCH view
  // (COMMENTARY: commentary.js lineTimes).
  function pitchClearMs(d, o) {
    o = o || {};
    if (!o.last) return d;
    if (o.key || o.behind) return 2000;
    return Math.max(d, 3000);
  }
  // Rate a view runs at between holds, in ticks a real second.
  function ticksPerSecond(view, speed, pitchSpeedId) {
    if (view === VIEW.PITCH) return 1000 / pitchTickMs(pitchSpeedId || LIVE_PITCH_SPEED);
    if (view === VIEW.FAST) return FAST_CHUNK * 1000 / fastMs(FAST_CHUNK, speed);
    return 1000 / TICK_COUNT_MS;
  }

  // The view for a watch mode at a tick: inc is the highlight covering the
  // tick ({ level: 1 or 2 }) or null (005ae9c0's choice).
  function viewFor(mode, inc) {
    if (!mode) return VIEW.PITCH;
    if (!inc) return VIEW.FAST;
    if (mode === MODE.EXTENDED) return VIEW.PITCH;
    if (mode === MODE.KEY) return inc.level >= 2 ? VIEW.PITCH : VIEW.COMMENTARY;
    return VIEW.COMMENTARY;
  }

  // Stand-in highlight list: one window per commentary event of level 1 or
  // 2 (level(ev) from the screen, the events.cfg importance), [tick - lead,
  // tick + TAIL], overlapping windows merged at the higher level. events
  // are recording rows ([id, variant, tick, ...]), ascending tick.
  function incidents(events, level, from) {
    const out = [];
    for (let i = from || 0; i < events.length; i++) {
      const ev = events[i], lv = Math.min(2, level(ev) | 0);
      if (lv < 1) continue;
      const tick = ev[2], a = Math.max(0, tick - LEAD[lv]), b = tick + TAIL;
      const last = out[out.length - 1];
      if (last && a <= last.end + 1) { last.end = Math.max(last.end, b); last.level = Math.max(last.level, lv); }
      else out.push({ start: a, end: b, level: lv, tick });
    }
    return out;
  }

  // ------------------------------------------- the session's lists ---
  // Rows ([list, start, startIdx, endIdx, firstId, firstTick, keyId,
  // keyTick, end, level, kind, minute, replay0..2], src/io/highlights.js)
  // to five lists of highlights.
  function listsOf(rows) {
    const lists = [[], [], [], [], []];
    for (const r of rows || []) {
      lists[r[0]].push({ start: r[1], startIdx: r[2], endIdx: r[3], firstId: r[4], firstTick: r[5], keyId: r[6], keyTick: r[7],
        end: r[8], level: r[9], kind: r[10], minute: r[11], replay: [r[12], r[13], r[14]] });
    }
    return lists;
  }
  // 005a5fa0: the highlight is important enough for the watch mode
  function topLevel(inc, mode) {
    if (mode === 4) return inc.level >= 7;
    if (mode === MODE.KEY) return inc.level >= 5;
    if (mode === MODE.COMMENTARY) return false;
    return true;
  }
  // An open highlight (end -1: play has not stopped yet) runs on.
  const endOf = inc => (inc.end < 0 ? Infinity : inc.end);
  // The highlight of `list` for tick t (005ad010 with 2, as 005ae9c0 calls
  // it): the first not ended at t (may start later), or null; but when the
  // one after it has already started (start <= t) and starts before the
  // first ends, that one. 005ad010's argument is a set of two bits: 2 is
  // this step on to an overlapping later highlight; 1 (step back to the
  // previous one while the found one has not started) is passed by no
  // caller (005ae9c0, 005ae160, 005b1040, 005b11e0 pass 2, 005ae240 0).
  function current(list, t) {
    for (let i = 0; i < list.length; i++) {
      const inc = list[i];
      if (endOf(inc) <= t) continue;
      const next = list[i + 1];
      if (next && next.start < endOf(inc) && next.start <= t) return next;
      return inc;
    }
    return null;
  }
  // 005ae9c0: the view at tick t and until when (+0x2c94); inc as current().
  function sessionView(mode, inc, t) {
    if (inc && t >= inc.start) {
      const until = endOf(inc);
      if (!mode || (inc.kind === 3 && topLevel(inc, mode)) || (inc.kind === 2 && mode === MODE.EXTENDED)) return { view: VIEW.PITCH, until, inc };
      if (mode === MODE.KEY && inc.kind === 3) return { view: VIEW.FAST, until, inc };
      return { view: VIEW.COMMENTARY, until: Math.min(until, t + 40), inc };
    }
    const next = inc ? inc.start : Infinity;
    if (!mode) return { view: VIEW.PITCH, until: Math.min(next, t + 240), inc };
    return { view: VIEW.FAST, until: Math.min(next, t + 480), inc };
  }
  // 0059ceb0's conditions to step on through a quiet tick, after a PITCH
  // step to the frame of tick t: quiet the engine's half (frame row), until
  // the stretch's end, inc the highlight, mode the watch mode, barSettled
  // the bar's half.
  function quietOk(o) {
    if (!o.quiet) return false;
    if (o.t >= o.until) return false;
    if (!o.barSettled) return false;
    if (o.mode && o.inc && (o.t <= o.inc.start + 48 || o.inc.end - 40 <= o.t)) return false;
    return true;
  }
  // The bar's half of it: on the last line of its event, and either no
  // event waiting or the one on the bar at least 16 ticks old.
  function barSettled(o) {
    if (o.lines && o.line !== o.lines - 1) return false;
    if (!o.waiting) return true;
    if (o.barTick == null) return false;
    return !(o.t - 16 <= o.barTick);
  }
  // 0059d9f0 / 00998f10: how far the drawing is between two PITCH updates.
  function fraction(now, due, period) { return period > 0 ? (now + period - due) / period : 1; }
  const lerp = (a, b, f) => a + (b - a) * f;

  // The stepper. io (from the frame driver):
  //   tick()      the tick of the frame shown;
  //   step()      show the next frame; false if there is none yet;
  //   viewAt(t)   the view for tick t;
  //   busy()      the bar has an event waiting or lines left (optional; no
  //               hold without it);
  //   quiet()     after a PITCH step, step on through this tick (optional,
  //               0059ceb0's loop);
  //   update(v)   an update of view v begins (optional; the drawing's
  //               previous positions).
  function create(opts) {
    opts = opts || {};
    // the view before the first update: the controller's constructor sets
    // +0x2cc8 to 2 (0059e310), fast-forward, until the session answers
    const st = { speed: opts.speed || 1, pitchSpeed: LIVE_PITCH_SPEED, due: null, view: VIEW.FAST,
      holds: 0, heldMs: 0, lastHold: null, period: 0, heldUpdates: 0, pitchUpdates: 0, quietTicks: 0, lastUpdateTicks: 0, perUpdate: [] };
    // Run the match up to real time `now` (ms); returns the ticks stepped.
    // One pass of the loop is one update of the controller (0059d9f0): the
    // view's step (0059ceb0), then, with io.bar (P3-UI6), the bar
    // (0059a880), which may set the step timer (hold below).
    function run(now, io) {
      if (st.due == null || now - st.due > MAX_LAG_MS) st.due = now;
      let n = 0;
      while (st.due <= now) {
        // with stretches (P3-UI6) the view is the stretch's (0059b290
        // first); else the session's view of the next tick
        const view = io.stretch ? io.stretch(now) : io.viewAt(io.tick() + 1);
        st.view = view;
        if (io.update) io.update(view);
        // at a stretch's last tick the controller does not step, and the
        // timer and the bar run on (0059ceb0, 0059d9f0)
        const waiting = !!io.waiting && io.waiting();
        if (waiting && view !== VIEW.COMMENTARY) {
          st.heldUpdates++;
          st.due += st.period > 0 ? st.period : TICK_COUNT_MS;
        } else if (view === VIEW.PITCH) {
          if (!io.step()) break;
          let k = 1;
          while (io.quiet && io.quiet() && io.step()) k++;
          n += k;
          st.pitchUpdates++; st.quietTicks += k - 1; st.lastUpdateTicks = k;
          if (st.perUpdate.length < 4096) st.perUpdate.push(k);
          st.period = pitchTickMs(st.pitchSpeed);
          st.due += st.period;
        } else if (view === VIEW.FAST) {
          let k = 0;
          while (k < FAST_CHUNK && (io.stretch || io.viewAt(io.tick() + 1) === VIEW.FAST) && io.step()) k++;
          if (!k) break;
          n += k;
          st.period = fastMs(k, st.speed);
          st.due += st.period;
        } else if (io.held) {
          // P3-UI6, 0059ceb0 with the bar's state: no step while the bar
          // has records to take or lines to show; the timer runs on by its
          // period and the bar is asked all the same
          if (io.held()) {
            st.heldUpdates++;
            st.due += st.period > 0 ? st.period : TICK_COUNT_MS;
          } else {
            if (!io.step()) break;
            n++;
            st.period = TICK_COUNT_MS;
            st.due += TICK_COUNT_MS;
          }
        } else {
          // the bar holds the match: try again on the next frame
          if (io.busy && io.busy()) { st.due = now; break; }
          if (!io.step()) break;
          n++;
          // a line taken by this step has set st.due (lineShown)
          if (st.due <= now) st.due += TICK_COUNT_MS;
        }
        // P10-SND: 0059ceb0's sounds, after its step (2D view; optional)
        if (io.sound) io.sound(view);
        if (io.bar) io.bar(view, now);
      }
      return n;
    }
    // P3-UI6: the bar set the step timer to ms from now (0059a880 in the
    // commentary view: the line's hold).
    function hold(now, ms) {
      st.due = now + ms; st.period = ms;
      st.holds++; st.heldMs += ms; st.lastHold = ms;
    }
    // The bar shows a line of d ms (key: the incident's key event).
    function lineShown(now, d, key) {
      if (st.view !== VIEW.COMMENTARY) return 0;
      const h = holdMs(d, st.speed, key);
      st.due = now + h;
      st.holds++; st.heldMs += h; st.lastHold = h;
      return h;
    }
    // How far the drawing is between the last PITCH update and the next.
    function between(now) { return st.due == null ? 1 : fraction(now, st.due, pitchTickMs(st.pitchSpeed)); }
    return {
      run, lineShown, hold, between,
      setSpeed(x) { st.speed = speedOf(x); },
      setPitchSpeed(id) { st.pitchSpeed = id | 0 || LIVE_PITCH_SPEED; },
      restart() { st.due = null; },
      setView(v) { st.view = v; },
      get view() { return st.view; },
      get state() { return st; },
    };
  }

  // ------------------------------------------------- the stretches ---
  // P3-UI6: the controller plays one stretch at a time: the session sends a
  // view, the tick it lasts to (+0x2c94) and the most it may be drawn out
  // to (+0x2c98), with the highlight it is for (005ae9c0); the controller
  // asks again once the stretch is done (0059b290). The view and the first
  // `until` are sessionView's; the most (005acfb0): outside Full Match, for
  // a stretch inside a highlight, `until` + 240 or the next highlight's
  // start if sooner; else `until` itself.
  function stretchMax(mode, list, inc, until) {
    let max = 0;
    if (mode && inc) {
      max = until + 240;
      const i = list.indexOf(inc), next = i >= 0 ? list[i + 1] : null;
      if (next && next.start < max) max = next.start;
    }
    return max < until ? until : max;
  }
  // 00596160: at a stretch's last tick (outside Full Match, below its
  // most), by how much it is drawn out (8 or 16 ticks; 0: it is not, and
  // the rest up to the most is fast-forward). c: { view, mode, tick, inc
  // ({ start, end, startIdx, keyTick }), shown, line, lines, keyDone,
  // first (the bar has taken the highlight's first record, +0x2cca),
  // outOfPlay, state (MATCH +0x6c8), stopped (008d6a00) }.
  function extendStretch(c) {
    const inc = c.inc;
    if (!inc) return 0;
    if (c.shown && c.view === VIEW.PITCH && c.mode && c.tick >= inc.end &&
      (c.outOfPlay || (c.state & 8) || (c.state & 0x18000000))) return 8;
    // with no highlight records, a sound the controller started and still
    // playing (+8, 00994060) lets the checks below run (P10-SND; c.sound
    // polls it and clears +8 once nothing plays)
    if (inc.startIdx === -1 && !(c.sound && c.sound())) return 0;
    if (c.line < c.lines - 1) return 8;
    if (!c.keyDone && c.tick <= inc.end + 16) return 16;
    if (c.view === VIEW.PITCH && c.mode && !c.keyDone && c.tick >= inc.end && !(inc.keyTick > -1 && inc.keyTick < c.tick - 16) &&
      (c.first || inc.start < c.tick - 16)) return 8;
    if (c.tick <= inc.end + 8) return 0;
    if (c.stopped) return 0;
    return 8;
  }

  // --------------------------------------------- the commentary bar ---
  // P3-UI6: the controller's bar, after 0059a880 (run at each update, after
  // the step), 00599010 (take the next line or record) and 005980e0 (how
  // many records the bar may see). Rules in our words:
  //   * The bar holds an index into the match's commentary records
  //     (+0x2c0e, -1 at first), the line shown of that record (+0x2c10)
  //     and its number of lines (+0x2c11), and three deadline timers: the
  //     line timer (+0x2c50, when the next line or record may come), the
  //     clear timer (+0x2c80, when the bar is emptied if nothing came) and,
  //     in the commentary view, the controller's step timer (+0x2c20).
  //   * Records the bar may see: those made before the tick shown, in
  //     order. In the 2D view the count stops at the first record past the
  //     index that has a prompt code (008ea990) and was made in the tick
  //     just played; the bar then takes it at once (forced).
  //   * Where the index goes before a take: commentary view: at least the
  //     highlight's first record - 1 (+0x2d30). 2D view: after a goal tick
  //     (MATCH +0x6cc) back from the newest record to the last kick-off
  //     record (codes 0x1fff, 0x2000) - 1, forced; else, once the bar is on
  //     its last line, to the highlight's first record - 1 when the ball
  //     is out of play outside Full Match, otherwise to the newest record
  //     - 1 (so the bar shows the newest, skipping the rest), never past
  //     the newest. Fast-forward: the index stays; the bar is emptied.
  //   * A take happens when the line timer is due, or forced, or the bar is
  //     empty: the next line of the record, or the next record that is not
  //     silent (events.cfg byte +1).
  //   * Times after a take, d the variant's milliseconds, s the speed:
  //       clear timer: a line before the last d (commentary view d / s);
  //         the last line of the highlight's key record (008ea2a0: same code
  //         and people bytes) 2000 (max(d, 2000) / s), and the key is done
  //         (+0x2cc9); the last line of a record more than 5 past the key
  //         record once the key's tick has passed 2000 (2000 / s), key done;
  //         any other last line max(d, 3000) (max(d / s, 3000)).
  //       commentary view: step and line timer d / s (s >= 3: min(d,
  //         1000 / s)), unscaled d for the key record's last line or a
  //         record whose events.cfg byte +3 is set (+0x2cdc); once the key
  //         is done and the index is at or past the key record, on the last
  //         line, the rest of the highlight runs fast-forward (00596cb0 with
  //         2).
  //       2D view: line timer d while a restart is being set up with no
  //         kick under way (008d68c0 with 1, not 008d1df0, 008d1ce0 or
  //         +0x42414); else d for the kick-off records (0x1fff..0x2001) and
  //         for level 6+ records (008eadd0) when no restart is pending;
  //         else 700.
  //   * The clear: when the bar shows a line and the line timer is not due:
  //     in fast-forward at once, else once the clear timer is due.
  //   * The commentary view does not step while the bar has records to take
  //     (unless the key is done) or lines left of its record (0059ceb0);
  //     the 2D view's quiet ticks need the bar on its last line and, unless
  //     it is at the newest record, its record at least 16 ticks old.
  // The screen gives the records' texts (format: lines and d, the byte +3
  // flag; silent) and draws what the bar takes; the bar never sees text.
  const KICK_OFF_CODES = [0x1fff, 0x2000];
  const LINE_D_CODES = [0x1fff, 0x2000, 0x2001];
  // 008ea990 (checked in Unicorn over every code)
  const PROMPT = [[0x1f49, 0x1f4a], [0x1fc6, 0x1fcb], [0x1fe2, 0x1ff4], [0x1ffd, 0x2001], [0x20fb, 0x2107], [0x210f, 0x2112],
    [0x2116, 0x2118], [0x211d, 0x211e], [0x2149, 0x2149], [0x214b, 0x214b], [0x214d, 0x214d], [0x2182, 0x2182], [0x2188, 0x2188],
    [0x2195, 0x2196], [0x21d0, 0x21d1], [0x220a, 0x220a]];
  function promptEvent(code) {
    for (const [a, b] of PROMPT) if (code >= a && code <= b) return true;
    return false;
  }
  // 00998fe0 / 00999010: a deadline timer. set(now, ms) arms it ms from
  // now (0 counts as 1); due(now) is true once now is past the deadline,
  // which then moves on by one period; a timer never set is always due.
  function timer() {
    let period = 0, at = 0;
    return {
      set(now, ms) { period = ms > 0 ? ms : 1; at = now + period; },
      due(now) {
        if (!period) return true;
        if (now > at) { at += period; return true; }
        return false;
      },
      get at() { return at; },
      get period() { return period; },
    };
  }
  // Records are recording rows ([id, variant, tick, time, slot1, side1,
  // slot2, side2, ...], id = code - 8000); 008ea2a0 compares the code and
  // the four people bytes.
  const sameRecord = (a, b) => !!a && !!b && a[0] === b[0] && a[4] === b[4] && a[5] === b[5] && a[6] === b[6] && a[7] === b[7];
  // The first record index whose tick is at least t (records in tick order).
  function firstAt(R, t) {
    let lo = 0, hi = R.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (R[mid][2] < t) lo = mid + 1; else hi = mid; }
    return lo;
  }
  // ctx (the controller at an update): view, tick (the tick shown), mode
  // (watch mode, +0x2d84), records, inc (the highlight being shown, or
  // null: { startIdx, endIdx, keyTick, first, key } with first and key the
  // records), outOfPlay, goalJump (+0x6cc), restartPending, restartLine
  // (the 2D line-timer test above), speed, silent(i), format(i) ->
  // { lines, d, flag3 } or null, level6(code).
  function createBar() {
    const st = { idx: -1, line: 0, lines: 0, shown: false, keyDone: false, first: false, flag3: false, incEnd: null,
      takes: 0, clears: 0 };
    let lineT = timer(), clearT = timer();
    // 005980e0
    function count(c, prompt) {
      const R = c.records;
      if (c.tick < 1 || !R) return { n: 0, forced: false };
      const n = firstAt(R, c.tick);
      if (prompt) {
        for (let i = Math.max(st.idx + 1, firstAt(R, c.tick - 1)); i < n; i++) {
          if (R[i][2] === c.tick - 1 && promptEvent(R[i][0] + 8000)) return { n: i + 1, forced: true };
        }
      }
      return { n, forced: false };
    }
    // 00599010: the next line, or the next record that is not silent
    function take(c) {
      const { n } = count(c, false);
      if (!n) return null;
      if (st.idx < 0 || st.line >= st.lines - 1) {
        do {
          if (st.idx >= n - 1) return null;
          st.idx++;
        } while (c.silent(st.idx));
        const f = c.format(st.idx);
        if (!f) { st.lines = 0; return null; }
        st.line = 0; st.lines = f.lines; st.flag3 = !!f.flag3;
        return f;
      }
      if (c.records[st.idx][0] + 8000 < 8000 || c.silent(st.idx)) return null;
      const f = c.format(st.idx);
      if (!f) { st.lines = 0; return null; }
      st.lines = f.lines; st.line++; st.flag3 = !!f.flag3;
      return f;
    }
    // 0059a880: one update; returns { line, clear, step, fast }
    function update(now, c) {
      const out = { line: null, clear: false, step: null, fast: false, busy: true };
      const inc = c.inc;
      const startIdx = inc ? inc.startIdx : -1, endIdx = inc ? inc.endIdx : -1, keyTick = inc ? inc.keyTick : -1;
      // a new highlight (0059c550: +0x2d32 changed) starts with the key not done
      if (endIdx !== st.incEnd) { st.incEnd = endIdx; st.keyDone = false; st.first = false; }
      const lineDue = lineT.due(now);
      // what 0059a880 returns (0059b290 waits on it): nothing to do now
      // only when the line timer was due and no line came
      out.busy = !lineDue;
      let forced = false;
      if (c.view === VIEW.COMMENTARY) st.idx = Math.max(st.idx, startIdx - 1);
      else if (c.view === VIEW.PITCH) {
        if (c.goalJump) {
          let i = count(c, false).n - 1;
          while (i > 0) {
            if (KICK_OFF_CODES.includes(c.records[i][0] + 8000)) break;
            i--;
          }
          st.lines = 0; st.idx = i - 1; forced = true;
        } else {
          const r = count(c, true);
          forced = r.forced;
          if (st.line >= st.lines - 1) {
            if (c.outOfPlay && startIdx > -1 && c.mode) st.idx = Math.max(st.idx, startIdx - 1);
            else if (st.idx < r.n - 2) st.idx = r.n - 2;
            else if (st.idx > r.n - 1) st.idx = r.n - 1;
          }
        }
      }
      const clearPath = () => {
        if (!st.shown || lineDue) return;
        if (c.view !== VIEW.FAST && !clearT.due(now)) return;
        st.shown = false; st.clears++;
        out.clear = true;
      };
      if (c.view === VIEW.FAST) out.busy = true;
      if (c.view === VIEW.FAST || (!lineDue && !forced && st.shown) || c.tick < 1) { clearPath(); return out; }
      const f = take(c);
      if (!f) { clearPath(); return out; }
      st.shown = true; st.takes++; out.busy = true;
      const rec = c.records[st.idx];
      if (inc && sameRecord(rec, inc.first)) st.first = true;
      const d = f.d, sp = speedOf(c.speed), v3 = c.view === VIEW.COMMENTARY;
      const last = st.line >= st.lines - 1;
      let keyLast = false, clear;
      if (!last) clear = v3 ? ftol(d / sp) : d;
      else if (inc && sameRecord(rec, inc.key)) {
        keyLast = true; st.keyDone = true;
        clear = v3 ? ftol(Math.max(d, 2000) / sp) : 2000;
      } else if (endIdx > -1 && st.idx > endIdx + 5 && keyTick < c.tick) {
        st.keyDone = true;
        clear = v3 ? ftol(2000 / sp) : 2000;
      } else clear = v3 ? ftol(Math.max(d / sp, 3000)) : Math.max(d, 3000);
      clearT.set(now, clear);
      let lineMs;
      if (v3) {
        lineMs = !st.flag3 && !keyLast ? (sp < 3 ? ftol(d / sp) : ftol(Math.min(d, 1000 / sp))) : d;
        out.step = lineMs;
        if (st.keyDone && st.idx >= endIdx && last) out.fast = true;
      } else {
        const code = rec[0] + 8000;
        if (c.restartLine || LINE_D_CODES.includes(code) || (c.level6(code) && !c.restartPending)) lineMs = d;
        else lineMs = PITCH_LINE_MS;
      }
      lineT.set(now, lineMs);
      out.line = { index: st.idx, line: st.line, lines: st.lines, d, last, key: keyLast, keyDone: st.keyDone, clearMs: clear, lineMs,
        forced, view: c.view };
      return out;
    }
    // 0059ceb0, commentary view: the step waits
    function held(c) {
      const { n } = count(c, false);
      if (st.idx < n - 1) return !st.keyDone;
      return st.line < st.lines - 1;
    }
    // 0059ceb0, 2D view: the bar's half of the quiet-tick rule
    function settled(c) {
      const { n } = count(c, false);
      if (st.idx !== n - 1) {
        if (st.idx < 0) return false;
        if (c.tick - 16 <= c.records[st.idx][2]) return false;
      }
      return st.line === st.lines - 1;
    }
    // After a jump in time (0059c550's reset of the bar): at the newest
    // record, nothing shown.
    function jump(c) {
      st.idx = count(c, false).n - 1; st.line = 0; st.lines = 1;
      const was = st.shown;
      st.shown = false;
      return was;
    }
    function reset() {
      Object.assign(st, { idx: -1, line: 0, lines: 0, shown: false, keyDone: false, first: false, flag3: false, incEnd: null });
      lineT = timer(); clearT = timer();
    }
    // the clear timer has run out (0059b290 in fast-forward; not consumed)
    const clearDue = now => !clearT.period || now > clearT.at;
    // 0059b290, commentary view: the bar has records or lines left
    function more(c) { return st.idx + 1 < count(c, false).n || st.line + 1 < st.lines; }
    return { update, held, settled, jump, reset, count, clearDue, more, get state() { return st; } };
  }

  const api = { create, VIEW, MODE, viewFor, incidents, listsOf, topLevel, current, sessionView, quietOk, barSettled, fraction, lerp,
    pitchTickMs, fastMs, holdMs, lineMs, pitchClearMs, ticksPerSecond, createBar, timer, promptEvent, sameRecord, stretchMax, extendStretch,
    PITCH_T, LIVE_PITCH_SPEED, TICK_COUNT_MS, FAST_CHUNK, LEAD, TAIL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPacing = api;
})(this);
