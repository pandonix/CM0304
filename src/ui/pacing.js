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
//         through quiet ticks (the loop in 0059ceb0); not reproduced (needs
//         engine fields the frames do not carry).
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
// Which commentary events make a highlight, and its first and last tick,
// come from the session's incident list (005aec90 with the importance rule
// 008eadd0), not ported. incidents() below stands in for it with the
// events.cfg importance and a fixed window; confidence low.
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

  // The stepper. io (from the frame driver):
  //   tick()      the tick of the frame shown;
  //   step()      show the next frame; false if there is none yet;
  //   viewAt(t)   the view for tick t;
  //   busy()      the bar has an event waiting or lines left (optional; no
  //               hold without it).
  function create(opts) {
    opts = opts || {};
    const st = { speed: opts.speed || 1, pitchSpeed: LIVE_PITCH_SPEED, due: null, view: VIEW.PITCH,
      holds: 0, heldMs: 0, lastHold: null };
    // Run the match up to real time `now` (ms); returns the ticks stepped.
    function run(now, io) {
      if (st.due == null || now - st.due > MAX_LAG_MS) st.due = now;
      let n = 0;
      while (st.due <= now) {
        const view = io.viewAt(io.tick() + 1);
        st.view = view;
        if (view === VIEW.PITCH) {
          if (!io.step()) break;
          n++;
          st.due += pitchTickMs(st.pitchSpeed);
        } else if (view === VIEW.FAST) {
          let k = 0;
          while (k < FAST_CHUNK && io.viewAt(io.tick() + 1) === VIEW.FAST && io.step()) k++;
          if (!k) break;
          n += k;
          st.due += fastMs(k, st.speed);
        } else {
          // the bar holds the match: try again on the next frame
          if (io.busy && io.busy()) { st.due = now; break; }
          if (!io.step()) break;
          n++;
          // a line taken by this step has set st.due (lineShown)
          if (st.due <= now) st.due += TICK_COUNT_MS;
        }
      }
      return n;
    }
    // The bar shows a line of d ms (key: the incident's key event).
    function lineShown(now, d, key) {
      if (st.view !== VIEW.COMMENTARY) return 0;
      const h = holdMs(d, st.speed, key);
      st.due = now + h;
      st.holds++; st.heldMs += h; st.lastHold = h;
      return h;
    }
    return {
      run, lineShown,
      setSpeed(x) { st.speed = speedOf(x); },
      setPitchSpeed(id) { st.pitchSpeed = id | 0 || LIVE_PITCH_SPEED; },
      restart() { st.due = null; },
      setView(v) { st.view = v; },
      get view() { return st.view; },
      get state() { return st; },
    };
  }

  const api = { create, VIEW, MODE, viewFor, incidents, pitchTickMs, fastMs, holdMs, lineMs, pitchClearMs, ticksPerSecond,
    PITCH_T, LIVE_PITCH_SPEED, TICK_COUNT_MS, FAST_CHUNK, LEAD, TAIL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPacing = api;
})(this);
