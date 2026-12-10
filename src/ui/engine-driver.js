// Live engine driver (P3-UI1, P3-UI2): the JS port of the match engine plays
// the match in the page, and the frames the screen shows are read from its
// memory as it goes (src/io/frames.js, the format record_frames.py records
// from the original). It speaks the interface of frame-driver.js, which it
// wraps: the recording it plays is the one the engine is writing.
//
// The world is the stage-B kick-off (src/io/match-world.js buildFromPkm)
// serialized by tools/match-oracle/js_worlds.js (or js_frames.js --world)
// to copy/engine-worlds/<name>.js; the page loads it as
// window.CM_ENGINE_WORLD (?engine=<name>, or the match picker). It is
// derived from the original program and a save, so it stays under copy/.
// The match itself is src/io/engine-world.js liveMatch: one tick of the
// engine and one frame read per loop head, and at full time the game's
// post-match step (its MATCH_STATS result is reported in engine.stats()).
//
// Two ways to run it:
//   * startWorker (the page's default, P3-UI2): the engine runs in a Web
//     Worker made from the engine bundle's own source text (src/build.py
//     CMEngineBundle; a Blob URL, so it works from file:// and from the
//     single-file dist page). The worker plays ahead of what the screen
//     shows (LEAD frames) and sends the new recording rows in deltas
//     (makeTracker / applyDelta); the screen plays the copy at 64 ticks a
//     second. A seek asks the worker to play up to the wanted clock and
//     steps the screen there in chunks of a few ms (frame-driver.js
//     catchUp), so the page never blocks while the engine plays ahead.
//   * create / load / createSync (UI1, ?worker=0, and node): the engine
//     runs on the calling thread, on demand (opts.ensure), and a seek runs
//     every tick at once.
// Both make the same recording, row for row (src/test/ui-engine-driver.test.js).
//
// The engine modules come from the bundle src/build.py writes
// (window.CMEngineModules, CommonJS modules by path) in a page, and from
// require under node.
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports && typeof require === 'function';
  const mod = p => (node ? require('../' + p) : root.CMEngineModules.require(p));
  const FD = () => (node ? require('./frame-driver.js') : root.CMFrameDriver);
  const now = () => (root.performance ? root.performance.now() : Date.now());

  const CLOCK_PER_MINUTE = 320;
  // Recording fields that grow row by row while the match is played; every
  // other field is set when the recorder starts or at full time.
  const ROW_KEYS = ['frames', 'lineup', 'sideline', 'events', 'teamStats', 'playerStats', 'incidents', 'zones', 'gone'];
  const LEAD = 640;          // frames the worker plays ahead of the screen (10 s)
  const SLICE_MS = 12;       // worker: engine time between two deltas
  const CATCH_UP_MS = 8;     // page: screen stepping per task during a seek

  // base64 gzip -> bytes for every segment of a world. Node: zlib, at once.
  // Page and worker: DecompressionStream (async). Runs in the worker too
  // (workerSource), so it uses nothing but globals.
  function decodeSync(world) {
    const zlib = require('node:zlib');
    const out = new Map();
    for (const s of world.segments) out.set(s.data, new Uint8Array(zlib.gunzipSync(Buffer.from(s.data, 'base64'))));
    return out;
  }
  async function decode(world) {
    const out = new Map();
    for (const s of world.segments) {
      const bin = atob(s.data);
      const gz = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) gz[i] = bin.charCodeAt(i);
      const stream = new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'));
      out.set(s.data, new Uint8Array(await new Response(stream).arrayBuffer()));
    }
    return out;
  }

  // The rows of a growing recording not yet sent: for each row field,
  // [from, rows] = drop the copy's rows from `from` on and append `rows`.
  // Rows are compared by identity: frames.js replaces a row it rewrites
  // (the last commentary records), so a rewritten row is sent again. Runs
  // in the worker (workerSource): no closure variables but ROW_KEYS.
  function makeTracker(doc) {
    const sent = {};
    ROW_KEYS.forEach(k => { sent[k] = []; });
    return function delta() {
      let out = null;
      for (const k of ROW_KEYS) {
        const a = doc[k] || [], s = sent[k];
        const n = Math.min(a.length, s.length);
        let from = 0;
        while (from < n && a[from] === s[from]) from++;
        if (from === a.length && a.length === s.length) continue;
        const rows = a.slice(from);
        s.length = from;
        for (const r of rows) s.push(r);
        (out = out || {})[k] = [from, rows];
      }
      return out;
    };
  }
  function applyDelta(doc, rows) {
    if (!rows) return;
    for (const k of Object.keys(rows)) {
      const [from, list] = rows[k];
      const a = doc[k];
      a.length = from;
      for (const r of list) a.push(r);
    }
  }
  // The recording without its rows (the worker's first message), and the
  // fields full time sets (its last).
  function headOf(doc) {
    const out = {};
    for (const k of Object.keys(doc)) out[k] = ROW_KEYS.includes(k) ? [] : doc[k];
    return out;
  }
  function statsOf(cost, ended, postMatch) {
    return { ticks: cost.ticks, msPerTick: cost.ticks ? cost.ms / cost.ticks : 0, maxMs: cost.max,
      over16ms: cost.over, ended, error: cost.error, postMatch: postMatch || null };
  }

  // The worker's side. self: the worker scope (or a stand-in under node);
  // req: the engine's module loader. Messages in: { type: 'init', world,
  // want, lead, source }, { type: 'want', frames, clock }; out: { type:
  // 'ready', doc } once the world is built, then { type: 'delta', rows,
  // stats, ended, fields } after each slice, { type: 'error', message }.
  function workerMain(self, req) {
    const EW = req('io/engine-world.js');
    const clockNow = () => (self.performance || performance).now();
    let live = null, track = null, busy = false, want = 0, wantClock = -1, lead = 640, slice = 12;
    // a seek: the frame reaching the clock, and one after it (the screen
    // shows up to the last frame but one while the match goes on)
    function seekPending() {
      const F = live.doc.frames;
      return wantClock >= 0 && (F.length < 2 || F[F.length - 2][1] < wantClock);
    }
    function need() {
      if (!live || live.ended) return false;
      return live.doc.frames.length < want + lead || seekPending();
    }
    // Yield between slices through a MessageChannel: nested timers are
    // clamped to 4 ms, a quarter of the engine's time at 12 ms slices.
    const chan = typeof MessageChannel === 'function' ? new MessageChannel() : null;
    if (chan) chan.port1.onmessage = () => run();
    function schedule() {
      if (busy || !need()) return;
      busy = true;
      if (chan) chan.port2.postMessage(0); else setTimeout(run, 0);
    }
    function run() {
      let err = null;
      try {
        const t0 = clockNow();
        // a seek waits for the engine alone: longer slices, fewer deltas
        const budget = seekPending() ? 4 * slice : slice;
        while (need() && clockNow() - t0 < budget) live.playOne();
      } catch (e) { err = String(e && e.stack || e); }
      const msg = { type: 'delta', rows: track(), stats: statsOf(live.cost, live.ended, live.postMatch) };
      if (live.ended) {
        msg.ended = true;
        msg.fields = headOf(live.doc);
        for (const k of ROW_KEYS) delete msg.fields[k];
      }
      if (err) msg.error = err;
      if (live.ended && chan) { chan.port1.close(); chan.port2.close(); }
      self.postMessage(msg);
      busy = false;
      if (!err) schedule();
    }
    self.onmessage = ev => {
      const msg = ev.data;
      if (msg.type === 'init') {
        lead = msg.lead || lead; slice = msg.slice || slice; want = msg.want || 2;
        decode(msg.world).then(bytes => {
          live = EW.liveMatch(msg.world, s => bytes.get(s), { now: clockNow, source: msg.source });
          track = makeTracker(live.doc);
          self.postMessage({ type: 'ready', doc: headOf(live.doc) });
          schedule();
        }).catch(e => self.postMessage({ type: 'error', message: String(e && e.stack || e) }));
      } else if (msg.type === 'want') {
        if (msg.frames > want) want = msg.frames;
        if (msg.clock != null && msg.clock > wantClock) wantClock = msg.clock;
        schedule();
      }
    };
  }

  // The worker's script: the engine bundle (its own function's text), the
  // helpers above and workerMain.
  function workerSource() {
    if (!root.CMEngineBundle) throw new Error('the engine bundle (CMEngineBundle) is not loaded: run src/build.py');
    return 'var CMEngineModules = (' + root.CMEngineBundle.toString() + ')(self);\n' +
      'var ROW_KEYS = ' + JSON.stringify(ROW_KEYS) + ';\n' +
      [decode, makeTracker, headOf, statsOf].map(f => f.toString()).join('\n') + '\n' +
      '(' + workerMain.toString() + ')(self, CMEngineModules.require);\n';
  }
  function spawnWorker() {
    const url = URL.createObjectURL(new Blob([workerSource()], { type: 'text/javascript' }));
    const w = new Worker(url);
    w.addEventListener('error', () => URL.revokeObjectURL(url), { once: true });
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return w;
  }

  // Page (P3-UI2): the engine in a Web Worker. Resolves to the driver once
  // the first frames have come. opts.spawn() may give a Worker-like object
  // (postMessage, onmessage, terminate) instead of a real Worker (tests).
  function startWorker(world, opts) {
    opts = opts || {};
    const lead = opts.lead || LEAD;
    const w = (opts.spawn || spawnWorker)();
    let doc = null, fd = null, ended = false, asked = 0, failed = null;
    let wstats = { ticks: 0, msPerTick: 0, maxMs: 0, over16ms: 0, ended: false, error: null, postMatch: null };
    // main-thread cost: applying deltas and stepping the screen in a seek
    const page = { deltas: 0, maxApplyMs: 0, maxCatchUpMs: 0, seeks: [] };
    let seeking = null, scan = 0, onFirst = null;
    const finishWaiters = [];
    const post = m => w.postMessage(m);
    function ask(frames, clock) {
      if (clock == null && frames <= asked) return;
      if (frames > asked) asked = frames;
      post({ type: 'want', frames, clock });
    }
    const limit = () => (!doc || !doc.frames.length ? 0 : ended ? doc.frames.length - 1 : Math.max(0, doc.frames.length - 2));
    // the screen's demand: keep the worker LEAD frames ahead (asked in halves)
    const ensure = n => { if (!ended && n + lead / 2 > asked) ask(n + lead / 2); };

    // First frame index from the cursor whose clock reaches `want`; -1 while
    // it has not been played yet.
    function seekIndex(want) {
      const F = doc.frames;
      if (scan < fd.cursor()) scan = fd.cursor();
      while (scan < F.length && F[scan][1] < want) scan++;
      if (scan < F.length) return scan;
      return ended ? F.length - 1 : -1;
    }
    function pump() {
      if (!seeking || !fd) return;
      const s = seeking;
      const i = seekIndex(s.want);
      const target = i >= 0 ? i : limit();
      const t0 = now();
      const done = fd.catchUp(i >= 0 ? i : target, CATCH_UP_MS, true) && i >= 0 && fd.cursor() >= i;
      const dt = now() - t0;
      if (dt > page.maxCatchUpMs) page.maxCatchUpMs = dt;
      if (dt > s.maxTask) s.maxTask = dt;
      s.chunks++;
      if (done) {
        seeking = null;
        s.ms = now() - s.t0;
        page.seeks.push({ seconds: s.seconds, frame: fd.cursor(), ms: s.ms, chunks: s.chunks, maxTaskMs: s.maxTask });
        if (s.wasRunning) fd.play();
        s.resolve(fd.cursor());
      } else if (fd.cursor() < limit()) kick();
      // else: wait for the worker's next delta (onmessage kicks)
    }
    // one chain of catch-up tasks at a time, each a task of its own
    let queued = false;
    function kick() {
      if (queued) return;
      queued = true;
      setTimeout(() => { queued = false; pump(); }, 0);
    }

    return new Promise((resolve, reject) => {
      onFirst = { resolve, reject };
      w.onerror = ev => {
        failed = (ev && ev.message) || 'the engine worker failed';
        if (ev && ev.preventDefault) ev.preventDefault();
        if (onFirst) { onFirst.reject(new Error(failed)); onFirst = null; }
        else if (root.console) root.console.error('engine worker: ' + failed);
      };
      w.onmessage = ev => {
        const msg = ev.data;
        if (msg.type === 'ready') {
          doc = msg.doc;
          return;
        }
        if (msg.type === 'error' || msg.error) {
          failed = msg.message || msg.error;
          if (onFirst) { onFirst.reject(new Error(failed)); onFirst = null; }
          if (root.console) root.console.error('engine worker: ' + failed);
          if (msg.type === 'error') return;
        }
        if (msg.type !== 'delta') return;
        const t0 = now();
        applyDelta(doc, msg.rows);
        wstats = msg.stats;
        if (msg.ended) { ended = true; Object.assign(doc, msg.fields); }
        const dt = now() - t0;
        page.deltas++;
        if (dt > page.maxApplyMs) page.maxApplyMs = dt;
        if (!fd && (doc.frames.length >= 2 || ended)) {
          fd = FD().create(doc, Object.assign({}, opts, { ensure, limit }));
          wrap(fd);
          if (onFirst) { onFirst.resolve(fd); onFirst = null; }
        }
        if (seeking) kick();
        if (ended && finishWaiters.length) finishWaiters.splice(0).forEach(f => f());
      };
      post({ type: 'init', world, want: 2 + lead, lead, slice: opts.slice || SLICE_MS,
        source: `${world.save} match_${world.archive}.pkm, JS engine port live in the page (src/ui/engine-driver.js)` });
      asked = 2 + lead;
    });

    function wrap(d) {
      // Seek: the worker plays up to the wanted clock; the screen follows in
      // chunks. Resolves to the frame index reached.
      d.seek = seconds => new Promise(resolve => {
        const was = seeking;
        if (was) { seeking = null; was.resolve(fd.cursor()); }
        const wasRunning = (was && was.wasRunning) || d.state.running;
        if (d.state.running) d.pause();
        const want = seconds * CLOCK_PER_MINUTE / 60;
        seeking = { seconds, want, wasRunning, resolve, t0: now(), chunks: 0, maxTask: 0 };
        scan = d.cursor();
        ask(asked, want);
        pump();
      });
      d.engine = {
        world: world.name, worker: true,
        get ended() { return ended; },
        get failed() { return failed; },
        // the worker's engine cost per tick (engine and frame read) and the
        // post-match step's result; page: the main thread's own costs
        stats: () => Object.assign({}, wstats, { worker: true, framesMade: doc.frames.length, page }),
        // resolves once the worker has played the whole match
        finish() {
          if (ended) return Promise.resolve();
          ask(1 << 30);
          return new Promise(ok => finishWaiters.push(ok));
        },
        terminate() { w.terminate(); },
      };
    }
  }

  // UI1: the engine on the calling thread. world: a CM_ENGINE_WORLD
  // document; bytes: decode()'s map.
  function create(world, bytes, opts) {
    opts = opts || {};
    const EW = mod('io/engine-world.js');
    const live = EW.liveMatch(world, s => bytes.get(s), { now,
      source: `${world.save} match_${world.archive}.pkm, JS engine port live in the page (src/ui/engine-driver.js)` });
    // At least n frames, or the end of the match.
    function ensure(n) {
      while (!live.ended && live.doc.frames.length < n) live.playOne();
    }
    ensure(2);
    const driver = FD().create(live.doc, Object.assign({}, opts, { ensure }));
    driver.engine = {
      world: world.name, worker: false, cost: live.cost,
      get ended() { return live.ended; },
      // ms per tick so far (engine and frame read), and the post-match step
      stats: () => Object.assign(statsOf(live.cost, live.ended, live.postMatch), { worker: false }),
      finish() { ensure(Infinity); return Promise.resolve(); },
      memory: live.m, match: live.match,
    };
    return driver;
  }

  // Page without a worker (?worker=0): decode, then create.
  async function load(world, opts) {
    return create(world, await decode(world), opts);
  }
  function createSync(world, opts) {
    return create(world, decodeSync(world), opts);
  }

  const api = { create, load, createSync, startWorker, decode, decodeSync, makeTracker, applyDelta, headOf, workerMain,
    workerSource, ROW_KEYS, LEAD };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMEngineDriver = api;
})(this);
