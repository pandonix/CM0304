// Viewing control for the 2D pitch (plan M7): watch modes, highlight replays
// and the highlights bar's state. No DOM here; the screen draws the bar.
//
// The original replays a highlight by re-simulating it from a saved state
// (MATCH_HIGHLIGHTS_PANEL, 005a1e70 builds its bar). Until the JS engine can
// re-simulate, replays are played back from the frames recorded while the
// match ran: every frame the pitch draws is kept (one per engine step) and a
// highlight is the slice of steps around an incident. Swapping in
// re-simulation later only changes where clip frames come from.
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
    function step(ms) {
      if (!st.playing) return null;
      st.acc += ms / SPEEDS[st.speedIdx].ms;
      const n = Math.floor(st.acc);
      st.acc -= n;
      st.pos += n;
      if (st.pos >= st.playing.length) { stop(); return null; }
      return Object.assign({}, st.playing[st.pos], { event: 'replay' });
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

  const api = { create, qualifies, MODE, SPEEDS, STEPS_PER_SECOND };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMReplay = api;
})(this);
