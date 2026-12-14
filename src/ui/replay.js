// Viewing control for the 2D pitch (plan M7): watch modes, highlight replays
// and the highlights bar's state. No DOM here; the screen draws the bar.
//
// The original replays a highlight by re-simulating it from a saved state
// (MATCH_HIGHLIGHTS_PANEL, 005a1e70 builds its bar). Until the JS engine can
// re-simulate, replays are played back from the frames recorded while the
// match ran: every frame the pitch draws is kept (one per engine step) and a
// highlight is the slice of steps around an incident. Swapping in
// re-simulation later only changes where clip frames come from.
// Since P4-W6 the engine and recording drivers replay through their own
// re-run (frame-driver.js replay); the clip path below is what the mock
// driver (?mock=1) uses: match-screen.js plays clips only for a driver
// without replays and without pacing. Clips are drawn between steps as
// 0059d9f0 draws (P7-L, step below).
//
// Watch modes are match controls.xml 'sthl' items (inf1): 0 Full Match,
// 1 Extended, 2 Key, 3 Only Commentary. Which commentary events count as
// key or extended moments is not decoded; this uses the event's importance
// from events.cfg (2 = key, 1 or 2 = extended). Confidence low.
(function (root) {
  'use strict';

  const MODE = { FULL: 0, EXTENDED: 1, KEY: 2, COMMENTARY: 3 };
  // The highlights bar's speed popup 'rpsd' (005a1e70) stores its choice
  // 1..5 at MATCH_CONTROLLER +0x2e10 (command 'speh', 005a2700). 00595d50
  // turns it into 4000, 2000, 1000, 600 or 300 (anything else 1000), and the
  // playback timer waits trunc(that x steps x 0.125) ms per update
  // (0059d190), so one engine step lasts 500, 250, 125, 75 or 37 ms; 125 ms
  // is real time at 8 steps a second. `ms` is that wait, `f` the speed
  // relative to real time. Names: Very Slow .. Very Fast in menu order.
  const SPEEDS = [4000, 2000, 1000, 600, 300].map((d, i) => ({
    name: ['Very Slow', 'Slow', 'Real Time', 'Fast', 'Very Fast'][i], id: i + 1,
    ms: Math.trunc(d * 0.125), f: 125 / Math.trunc(d * 0.125) }));
  const STEPS_PER_SECOND = 8;        // engine steps per match second (render notes §6)

  function qualifies(mode, importance) {
    if (mode === MODE.KEY) return importance >= 2;
    if (mode === MODE.EXTENDED) return importance >= 1;
    return false;
  }

  // Frame b with each person and the ball moved back towards frame a: the
  // point a fraction k of the way from a to b (lift too, as 0059ceb0's
  // height). Someone missing at either end is drawn where b has him.
  const lerp = (x, y, k) => x + (y - x) * k;
  const placed = p => !!p && typeof p.x === 'number' && typeof p.y === 'number';
  function between(a, b, k) {
    if (!a || !b || a === b || !(k > 0)) return Object.assign({}, b);
    const move = (pa, pb) => {
      if (!placed(pa) || !placed(pb)) return pb;
      const o = Object.assign({}, pb, { x: lerp(pa.x, pb.x, k), y: lerp(pa.y, pb.y, k) });
      if (typeof pa.lift === 'number' && typeof pb.lift === 'number') o.lift = lerp(pa.lift, pb.lift, k);
      return o;
    };
    const out = Object.assign({}, b);
    for (const key of ['players', 'officials']) {
      if (Array.isArray(b[key])) out[key] = b[key].map((p, j) => move(a[key] && a[key][j], p));
    }
    if (placed(a.ball) && placed(b.ball)) {
      out.ball = Object.assign({}, b.ball, { x: lerp(a.ball.x, b.ball.x, k), y: lerp(a.ball.y, b.ball.y, k) });
      if (typeof a.ball.z === 'number' && typeof b.ball.z === 'number') out.ball.z = lerp(a.ball.z, b.ball.z, k);
    }
    out.between = k;
    return out;
  }

  function create(opts) {
    opts = opts || {};
    const lead = (opts.leadSeconds || 12) * STEPS_PER_SECOND;     // steps before the moment
    const tail = (opts.tailSeconds || 3) * STEPS_PER_SECOND;      // steps after it
    const cap = opts.capacity || 90 * 60 * STEPS_PER_SECOND + 4000;
    const frames = [];          // recorded frames, ascending step
    const moments = [];         // { t (step), label, kind }
    const st = { playing: null, index: -1, speedIdx: 2, pos: 0, acc: 0 };

    const stepOf = f => (f && (f.t != null ? f.t : f.tick != null ? f.tick : null));

    function record(f) {
      const s = stepOf(f);
      if (s == null) return;
      const last = frames.length ? stepOf(frames[frames.length - 1]) : -1;
      if (s <= last) return;    // one frame per step; ignore repeats
      frames.push(f);
      if (frames.length > cap) frames.splice(0, frames.length - cap);
    }
    function mark(step, label, kind) {
      if (step == null) return -1;
      moments.push({ t: step, label: label || '', kind: kind || null });
      return moments.length - 1;
    }
    // Frames with lo <= step <= hi, by binary search on the recorded list.
    function slice(lo, hi) {
      let a = 0, b = frames.length;
      while (a < b) { const m = (a + b) >> 1; if (stepOf(frames[m]) < lo) a = m + 1; else b = m; }
      const out = [];
      for (let i = a; i < frames.length && stepOf(frames[i]) <= hi; i++) out.push(frames[i]);
      return out;
    }
    function play(i) {
      if (i < 0 || i >= moments.length) return false;
      const m = moments[i];
      const clip = slice(m.t - lead, m.t + tail);
      if (!clip.length) return false;
      st.playing = clip; st.index = i; st.pos = 0; st.acc = 0;
      return true;
    }
    function stop() { st.playing = null; st.pos = 0; }
    // Advance by real milliseconds; returns the frame to draw (marked as a
    // replay so the renderer shows the 'replay' icon) or null when done.
    // The original's controller update (0059d9f0) draws every icon between
    // the step shown before and the current one by the share of the step
    // period gone (the step timer's fraction, 00998f10), replays included;
    // so does this clip player (P7-L; frame-driver.js smoothFrame does the
    // same for the engine drivers' replays). Headings are not smoothed.
    function step(ms) {
      if (!st.playing) return null;
      st.acc += ms / SPEEDS[st.speedIdx].ms;
      const n = Math.floor(st.acc);
      st.acc -= n;
      st.pos += n;
      if (st.pos >= st.playing.length) { stop(); return null; }
      const b = st.playing[st.pos], a = st.playing[st.pos > 0 ? st.pos - 1 : 0];
      return Object.assign(between(a, b, st.acc), { event: 'replay' });
    }
    // The newest recorded step at or below the moment can be replayed once
    // the tail has been recorded.
    function ready(i) {
      const m = moments[i];
      const last = frames.length ? stepOf(frames[frames.length - 1]) : -1;
      return !!m && last >= m.t + tail;
    }

    // Going back in the match (a backward seek, P3-UI3): frames and moments
    // from `from` (a step) on have not happened yet; any replay stops.
    function truncate(from) {
      stop();
      while (frames.length && stepOf(frames[frames.length - 1]) >= from) frames.pop();
      while (moments.length && moments[moments.length - 1].t >= from) moments.pop();
      if (st.index >= moments.length) st.index = -1;
    }

    return {
      record, mark, play, stop, step, ready, slice, truncate,
      replay: () => play(st.index >= 0 ? st.index : moments.length - 1),
      previous: () => play(Math.max(0, (st.index >= 0 ? st.index : moments.length) - 1)),
      next: () => play(Math.min(moments.length - 1, st.index + 1)),
      setSpeed(i) { st.speedIdx = Math.max(0, Math.min(SPEEDS.length - 1, i)); },
      get speedIdx() { return st.speedIdx; },
      get playing() { return !!st.playing; },
      get index() { return st.index; },
      get moments() { return moments; },
      get frames() { return frames; },
    };
  }

  // ------------------------------------------------ P4-W6 viewing rules ---
  // Read from the 4.1.5 disassembly; docs/render-notes.md §14.
  //
  // The Options menu (0059ef80, built by 005a0660 from the controller's
  // +0x2cc0 speed, +0x2d84 watch mode and +0x2d85 replays): Replays No / Yes
  // ('norp' / 'glrp'), Speed Very Fast .. Very Slow ('vfst' 'fast' 'medm'
  // 'slow' 'vslo', the doubles at 00d23220 .. 00d23200), Highlights Full
  // Match .. Only Commentary (0..3), Save. Listed in menu order. The speed
  // multiplies the FAST and COMMENTARY views only (pacing.js); the 2D view
  // runs at the highlights bar's speed.
  const OPTION_SPEEDS = [
    { id: 'vslo', name: 'Very Slow', x: 0.6 }, { id: 'slow', name: 'Slow', x: 0.72 },
    { id: 'medm', name: 'Medium', x: 1.0 }, { id: 'fast', name: 'Fast', x: 3.0 }, { id: 'vfst', name: 'Very Fast', x: 8.0 },
  ];
  const WATCH_MODES = ['Full Match', 'Extended', 'Key', 'Only Commentary'];
  // Without a stored choice: Extended, Medium, Replays Yes (MATCH_SESSION
  // constructor 005b1ce0: +0x80 = 1, +0x78 = 1.0, +0x81 = 1; the controller
  // 0059e310 the same at +0x2d84, +0x2cc0, +0x2d85). The session then reads
  // the stored ones (009955c0, HKCU registry; speed stored as ms, x 0.001)
  // and writes each change back (005acb70 speed, 005acc60 replays,
  // 005ae160 watch mode), so a choice holds for later matches. The page
  // keeps them in localStorage under STORE_KEY.
  const DEFAULTS = Object.freeze({ mode: 1, speed: 1.0, replays: true });
  const STORE_KEY = 'cm0304.match.options';
  function validSettings(o) {
    const s = Object.assign({}, DEFAULTS);
    if (!o || typeof o !== 'object') return s;
    if (Number.isInteger(o.mode) && o.mode >= 0 && o.mode <= 3) s.mode = o.mode;
    if (OPTION_SPEEDS.some(v => v.x === o.speed)) s.speed = o.speed;
    if (typeof o.replays === 'boolean') s.replays = o.replays;
    return s;
  }
  function loadSettings(storage) {
    try { return validSettings(storage ? JSON.parse(storage.getItem(STORE_KEY) || 'null') : null); } catch (e) { return validSettings(null); }
  }
  function saveSettings(storage, s) {
    try { if (storage) storage.setItem(STORE_KEY, JSON.stringify(validSettings(s))); } catch (e) { /* private mode */ }
  }
  // The next speed up (+1) or down (-1) from x, staying at the ends.
  function stepSpeed(x, dir) {
    let i = OPTION_SPEEDS.findIndex(v => v.x === x);
    if (i < 0) i = 2;
    return OPTION_SPEEDS[Math.max(0, Math.min(OPTION_SPEEDS.length - 1, i + dir))].x;
  }

  // 00596370: at the end of a stretch (0059dce0, live controller state 4,
  // 0059b290 true) a goal is replayed at once when the controller's copy
  // of the session's highlight (+0x2d1c) has a replay window (+0x50 and
  // +0x58 not -1), its last tick (+0x48) is not after the tick shown, the
  // replay match (+0x2c1c) does not exist or has not got past the
  // highlight's start (so each highlight is replayed once), Replays is Yes
  // (+0x2d85) and the level (+0x4c) is 7 or more.
  // The original compares the last tick as it is (jg), so an open
  // highlight (-1) would pass; but its lists are built over the whole
  // match before it is watched, so a highlight is only open at the very
  // end. The page's lists grow as the match is played and a highlight is
  // open until play next stops, so an open one does not pass here (else
  // the next highlight, which the session sends between highlights, would
  // be replayed before it is played).
  // o: { tick, replays, replayedTo (the replay match's tick or null) }
  function replayWanted(inc, o) {
    if (!inc || !inc.replay || inc.replay[0] === -1 || inc.replay[2] === -1) return false;
    if (inc.end < 0 || inc.end > o.tick) return false;
    if (o.replayedTo != null && o.replayedTo > inc.start) return false;
    if (!o.replays) return false;
    return inc.level >= 7;
  }
  // 0059a610 (start, end, slow): a replay re-simulates from a saved state
  // to `from` and shows the 2D view (+0x2cc8 = 1) up to `to` (+0x2e04,
  // +0x2c94, +0x2c98). The in-match goal replay passes the replay window
  // (+0x50 from, +0x58 to, +0x54 slow), src/io/highlights.js: from =
  // max(start, goal tick - 0x30), slow = max(start, tick - 0x10), to =
  // tick + 4.
  function goalWindow(inc) { return { from: inc.replay[0], to: inc.replay[2], slow: inc.replay[1] }; }
  // 0059bc90 (index, list, goal window, run): a highlight in the viewer.
  // With the goal-window flag and a replay window: from max(start, +0x50 -
  // 0x20) to +0x58, slow at +0x54; otherwise the highlight's start to its
  // last tick, no slow-down (+0x2e08 = -1). The report's 'View Highlights'
  // (005a9b40 'vwah') and the bar's buttons (005a2700) pass no flag.
  function viewerWindow(inc, useGoalWindow) {
    if (useGoalWindow && inc.replay && inc.replay[0] > -1 && inc.replay[2] > -1) {
      return { from: Math.max(inc.start, inc.replay[0] - 0x20), to: inc.replay[2], slow: inc.replay[1] };
    }
    return { from: inc.start, to: inc.end, slow: -1 };
  }
  // 0059dce0, while an in-match replay (005963d0) has not reached its end:
  // the highlights bar speed +0x2e10 drops to 2 at the slow tick (+0x2e08)
  // and to 1 eight ticks later. 0059b3b0 sets it back to 3 when the replay
  // ends. Viewer replays keep the speed the user chose.
  function replaySpeedAt(tick, slow, speedId) {
    if (slow < 0) return speedId;
    if (tick === slow) return 2;
    if (tick === slow + 8) return 1;
    return speedId;
  }
  // 00597aa0 (index, forward): the viewer's highlights are those of the
  // list that rate top for it (005a5fa0: list 1 all, 2 level 5 or more,
  // 4 level 7) and are play (+0x4d == 3). From i on (forward) or back,
  // the first such index, else -1.
  function topOf(inc, list) {
    if (list === 4) return inc.level >= 7;
    if (list === 2) return inc.level >= 5;
    if (list === 3) return false;
    return true;
  }
  function viewerIndex(highlights, list, i, forward) {
    for (let k = i; k >= 0 && k < highlights.length; k += forward ? 1 : -1) {
      const inc = highlights[k];
      if (topOf(inc, list) && inc.kind === 3) return k;
    }
    return -1;
  }
  // The report's 'View Highlights' popup (005a95d0): Goals, Key, Extended,
  // with the list each plays.
  const VIEW_LISTS = [{ name: 'Goals', list: 4 }, { name: 'Key', list: 2 }, { name: 'Extended', list: 1 }];
  // The highlights bar's speed popup (005a1e70): ids 1..5 for Very Slow,
  // Slow, Real Time, Fast, Very Fast (+0x2e10, 'speh'); the controller
  // starts at 3 (0059e310).
  const BAR_SPEED_START = 3;

  const api = { create, between, qualifies, MODE, SPEEDS, STEPS_PER_SECOND,
    OPTION_SPEEDS, WATCH_MODES, DEFAULTS, STORE_KEY, validSettings, loadSettings, saveSettings, stepSpeed,
    replayWanted, goalWindow, viewerWindow, replaySpeedAt, viewerIndex, VIEW_LISTS, BAR_SPEED_START };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMReplay = api;
})(this);
