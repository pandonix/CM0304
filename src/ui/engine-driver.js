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
  const ROW_KEYS = ['frames', 'lineup', 'sideline', 'events', 'teamStats', 'playerStats', 'incidents', 'zones', 'gone',
    'highlights', 'quiet', 'possession', 'captains', 'refCalls', 'sound'];
  // P10-SND: the lengths of each event's two sound names (the build's
  // commentary table, gen-data.js) for the engine's event table, so the
  // match's sound queue fills as the original's (engine-world.js
  // eventTable); none outside a page with the data.
  function eventSoundsOf(opts) {
    if (opts.eventSounds !== undefined) return opts.eventSounds;
    const D = root.CM_MATCH_DATA, T = D && D.commentary && D.commentary.table;
    if (!Array.isArray(T)) return null;
    const out = {};
    T.forEach((r, id) => { const s = r && r[2]; if (s && (s[0] || s[1])) out[id] = [(s[0] || '').length, (s[1] || '').length]; });
    return out;
  }
  const LEAD = 640;          // frames the worker plays ahead of the screen (10 s)
  // Engine checkpoints (src/io/checkpoints.js) every this many frames, for
  // the backward seek. 1024 frames is 16 s of play: going back replays at
  // most that many ticks (about 0.3 s of engine time); a whole match keeps
  // about 35 checkpoints, 12 MB with unchanged pages shared (P3-UI3
  // measurements, copy/ui-qa/ui3-report.json).
  const CHECKPOINT_EVERY = 1024;
  const SLICE_MS = 12;       // worker: engine time between two deltas
  const CATCH_UP_MS = 8;     // page: screen stepping per task during a seek

  // base64 gzip -> bytes for every segment of a world. Node: zlib, at once.
  // Page and worker: DecompressionStream (async). Runs in the worker too
  // (workerSource), so it uses nothing but globals. P6-H1: a segment may
  // carry patch = [offset, byte, offset, byte, ...] written over its bytes
  // (src/build_pages.py: the worlds of a standalone page share one image).
  function decodeSync(world) {
    const zlib = require('node:zlib');
    const out = new Map();
    for (const s of world.segments) {
      const b = new Uint8Array(zlib.gunzipSync(Buffer.from(s.data, 'base64')));
      for (let i = 0; s.patch && i < s.patch.length; i += 2) b[s.patch[i]] = s.patch[i + 1];
      out.set(s.data, b);
    }
    return out;
  }
  async function decode(world) {
    const out = new Map();
    for (const s of world.segments) {
      const bin = atob(s.data);
      const gz = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) gz[i] = bin.charCodeAt(i);
      const stream = new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'));
      const b = new Uint8Array(await new Response(stream).arrayBuffer());
      for (let i = 0; s.patch && i < s.patch.length; i += 2) b[s.patch[i]] = s.patch[i + 1];
      out.set(s.data, b);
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
  function statsOf(cost, ended, postMatch, checkpoints, replay) {
    return { ticks: cost.ticks, msPerTick: cost.ticks ? cost.ms / cost.ticks : 0, maxMs: cost.max,
      over16ms: cost.over, ended, error: cost.error, postMatch: postMatch || null,
      checkpoints: checkpoints || null, replay: replay || null };
  }
  // Frames made again after going back, against the ones they replace (the
  // engine must make the same ones): rows compared so far, how many
  // differed and the first that did. Runs in the worker (workerSource).
  function makeReplayCheck() {
    const out = { compared: 0, differing: 0, firstDiff: null, rewinds: 0 };
    let base = 0, old = null, next = 0;
    function same(a, b) {
      if (!a || !b || a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
      return true;
    }
    return {
      stats: out,
      start(from, rows) { base = from; old = rows; next = from; out.rewinds++; },
      scan(F) {
        if (!old) return;
        const end = Math.min(F.length, base + old.length);
        for (; next < end; next++) {
          out.compared++;
          if (!same(F[next], old[next - base])) { out.differing++; if (!out.firstDiff) out.firstDiff = next; }
        }
        if (next >= base + old.length) old = null;
      },
    };
  }

  // The worker's side. self: the worker scope (or a stand-in under node);
  // req: the engine's module loader. Messages in: { type: 'init', world,
  // want, lead, source, checkpointEvery }, { type: 'want', frames, clock },
  // { type: 'rewind', id, clock, frames } (P3-UI3: back to the latest
  // checkpoint before the first frame reaching `clock`, then play on to it);
  // out: { type: 'ready', doc } once the world is built, then { type:
  // 'delta', rows, stats, ended, fields, rewound } after each slice and
  // straight after a rewind (rewound: { id, frames (the frame count it went
  // back to, -1 when it could not), ms }), { type: 'error', message }.
  function workerMain(self, req) {
    const EW = req('io/engine-world.js');
    const clockNow = () => (self.performance || performance).now();
    let live = null, track = null, busy = false, want = 0, wantClock = -1, lead = 640, slice = 12;
    const replay = makeReplayCheck();
    const stats = () => statsOf(live.cost, live.ended, live.postMatch, live.checkpointStats(), replay.stats);
    // P6-O1: the stop rows (live.stops), sent whole when they changed
    let stopsSent = -1;
    const post = msg => {
      if (live && live.stops && live.stops.length !== stopsSent) { msg.stops = live.stops.slice(); stopsSent = live.stops.length; }
      self.postMessage(msg);
    };
    // a seek: the frame reaching the clock, and one after it (the screen
    // shows up to the last frame but one while the match goes on)
    function seekPending() {
      const F = live.doc.frames;
      return wantClock >= 0 && (F.length < 2 || F[F.length - 2][1] < wantClock);
    }
    let stopped = false;
    // P3-UI6: frames the screen may take decisions at, by the highlights'
    // settled tick (settledFrames below); the worker plays on until they
    // are half its lead ahead of the screen as well
    let settledAt = 0;
    function settledFrames() {
      const F = live.doc.frames, S = live.settled();
      if (S === Infinity) return F.length;
      if (settledAt > F.length) settledAt = 0;
      while (settledAt < F.length && F[settledAt][0] + 1 <= S) settledAt++;
      while (settledAt > 0 && F[settledAt - 1][0] + 1 > S) settledAt--;
      return settledAt;
    }
    function need() {
      if (!live || live.ended || stopped || live.held) return false;
      return live.doc.frames.length < want + lead || seekPending() || settledFrames() < want + (lead >> 1);
    }
    // Yield between slices through a MessageChannel: nested timers are
    // clamped to 4 ms, a quarter of the engine's time at 12 ms slices.
    // The channel is closed at full time (an open port keeps a node process
    // alive) and made again when a rewind needs the engine once more.
    let chan = null;
    function channel() {
      if (!chan && typeof MessageChannel === 'function') { chan = new MessageChannel(); chan.port1.onmessage = () => run(); }
      return chan;
    }
    function schedule() {
      if (busy || !need()) return;
      busy = true;
      const c = channel();
      if (c) c.port2.postMessage(0); else setTimeout(run, 0);
    }
    function run() {
      let err = null;
      try {
        const t0 = clockNow();
        // a seek waits for the engine alone: longer slices, fewer deltas
        const budget = seekPending() ? 4 * slice : slice;
        while (need() && clockNow() - t0 < budget) live.playOne();
        replay.scan(live.doc.frames);
      } catch (e) { err = String(e && e.stack || e); }
      const msg = { type: 'delta', rows: track(), stats: stats(), settled: live.settled() };
      if (live.ended) {
        msg.ended = true;
        msg.fields = headOf(live.doc);
        for (const k of ROW_KEYS) delete msg.fields[k];
      }
      if (err) msg.error = err;
      if (live.ended && chan) { chan.port1.close(); chan.port2.close(); chan = null; }
      post(msg);
      busy = false;
      if (!err) schedule();
    }
    self.onmessage = ev => {
      const msg = ev.data;
      if (msg.type === 'init') {
        lead = msg.lead || lead; slice = msg.slice || slice; want = msg.want || 2;
        // P6-I1: world.compose is a new match to build here first (src/io/
        // new-match.js buildDoc: two archives composed, the kick-off built
        // on the pre-match world); its segments are bytes already
        const C = msg.world && msg.world.compose;
        const built = C ? decode(C.base).then(bb => ({ world: req('io/new-match.js').buildDoc(C, s => bb.get(s)).doc, get: s => s }))
          // W2C: a world whose segments are bytes already (the game's own match)
          : typeof msg.world.segments[0].data !== 'string' ? Promise.resolve({ world: msg.world, get: s => s })
          : decode(msg.world).then(bytes => ({ world: msg.world, get: s => bytes.get(s) }));
        built.then(({ world, get }) => {
          live = EW.liveMatch(world, get, { now: clockNow, source: msg.source, eventBytes: msg.eventBytes || null, eventConfig: msg.eventConfig || null,
            eventSounds: msg.eventSounds || null,
            checkpointEvery: msg.checkpointEvery == null ? 1024 : msg.checkpointEvery });
          track = makeTracker(live.doc);
          self.postMessage({ type: 'ready', doc: headOf(live.doc), humans: live.humans });
          schedule();
        }).catch(e => self.postMessage({ type: 'error', message: String(e && e.stack || e) }));
      } else if (msg.type === 'want') {
        if (msg.frames > want) want = msg.frames;
        if (msg.clock != null && msg.clock > wantClock) wantClock = msg.clock;
        schedule();
      } else if (msg.type === 'hold' || msg.type === 'commit' || msg.type === 'release') {
        // P6-O1 (src/ui/commands.js): hold at a stop, then a batch of
        // commands (or none); the rows after the stop are made again
        let res;
        stopsSent = -1;
        if (msg.type === 'hold') {
          res = live.holdAt(msg.side, msg.frame);
          if (!res.error) want = Math.max(want, msg.frame);
        } else if (msg.type === 'commit') res = live.commitAt(msg.side, msg.commands);
        else { live.releaseHold(); res = { ok: true }; }
        const fields = headOf(live.doc);
        for (const k of ROW_KEYS) delete fields[k];
        post({ type: 'delta', rows: track(), stats: stats(), fields, settled: live.settled(),
          command: { id: msg.id, type: msg.type, result: res } });
        schedule();
      } else if (msg.type === 'stop') {
        // the page is done with the engine (engine.terminate): no more work
        stopped = true;
        if (chan) { chan.port1.close(); chan.port2.close(); chan = null; }
      } else if (msg.type === 'rewind') {
        const t0 = clockNow();
        const F = live.doc.frames;
        // the first frame reaching the clock (clocks never go down), and the
        // checkpoint before it: that frame is made again from there
        let lo = 0, hi = F.length;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (F[mid][1] < msg.clock) lo = mid + 1; else hi = mid; }
        const old = F.slice();
        const back = live.rewindTo(Math.max(0, lo - 1));
        stopsSent = -1;
        if (back >= 0) replay.start(back, old.slice(back));
        want = msg.frames; wantClock = msg.clock;
        const fields = headOf(live.doc);
        for (const k of ROW_KEYS) delete fields[k];
        post({ type: 'delta', rows: track(), stats: stats(), fields, settled: live.settled(),
          rewound: { id: msg.id, frames: back, ms: clockNow() - t0 } });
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
      [decode, makeTracker, headOf, statsOf, makeReplayCheck].map(f => f.toString()).join('\n') + '\n' +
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
    // rewinding: the rewind the worker has not answered yet ({ id, clock })
    let seeking = null, scan = 0, onFirst = null, rewindId = 0, rewinding = null;
    const finishWaiters = [];
    const post = m => w.postMessage(m);
    // P6-O1: commands (src/ui/commands.js), answered in the deltas
    const cmdWait = new Map();
    let stopRows = [], humans = [false, false];
    let cmdId = 0;
    const command = (type, extra) => new Promise(ok => { const id = ++cmdId; cmdWait.set(id, ok); post(Object.assign({ type, id }, extra)); });
    function ask(frames, clock) {
      if (clock == null && frames <= asked) return;
      if (frames > asked) asked = frames;
      post({ type: 'want', frames, clock });
    }
    // P3-UI6: the last frame whose decisions the session's lists settle
    // (the worker's settled tick; every frame once the match has ended):
    // the original builds its lists over the whole match before it is
    // watched, so the screen never steps past what is final.
    let settled = -1, settledAt = 0;
    function settledLimit() {
      const F = doc.frames;
      if (ended || settled === Infinity) return F.length - 1;
      if (settledAt > F.length) settledAt = 0;
      while (settledAt < F.length && F[settledAt][0] + 1 <= settled) settledAt++;
      while (settledAt > 0 && F[settledAt - 1][0] + 1 > settled) settledAt--;
      return settledAt - 1;
    }
    const limit = () => (!doc || !doc.frames.length ? 0 : ended ? doc.frames.length - 1 : Math.max(0, doc.frames.length - 2));
    // paced play steps no further (seek and catch-up, which take no
    // decisions, go by limit alone)
    const settledTo = () => Math.min(limit(), settledLimit());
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
      if (s.waitRewind) return;      // the worker has not gone back yet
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
        page.seeks.push({ seconds: s.seconds, frame: fd.cursor(), ms: s.ms, chunks: s.chunks, maxTaskMs: s.maxTask,
          back: s.back || null });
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
          humans = msg.humans || [false, false];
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
        if (msg.settled != null) settled = msg.settled;
        if (msg.rewound) {
          // the worker went back (rows past its checkpoint were dropped
          // above) and plays on from there; without checkpoints it stayed
          // where it was, and the screen steps through the rows it has
          if (msg.rewound.frames >= 0) { ended = false; Object.assign(doc, msg.fields); }
          asked = Math.max(0, msg.rewound.frames);
          if (rewinding && rewinding.id === msg.rewound.id) rewinding = null;
          if (seeking && seeking.waitRewind === msg.rewound.id) {
            seeking.waitRewind = 0;
            seeking.back = { checkpoint: msg.rewound.frames, workerMs: msg.rewound.ms };
            scan = 0;
            ask(asked, seeking.want);
          }
        }
        if (msg.stops) stopRows = msg.stops;
        if (msg.command) {
          if (msg.fields) { ended = false; Object.assign(doc, msg.fields); }
          const k = cmdWait.get(msg.command.id);
          if (k) { cmdWait.delete(msg.command.id); k(msg.command.result); }
        }
        if (msg.ended) { ended = true; Object.assign(doc, msg.fields); }
        const dt = now() - t0;
        page.deltas++;
        if (dt > page.maxApplyMs) page.maxApplyMs = dt;
        if (!fd && (doc.frames.length >= 2 || ended)) {
          fd = FD().create(doc, Object.assign({}, opts, { ensure, limit, settled: settledTo }));
          wrap(fd);
          if (onFirst) { onFirst.resolve(fd); onFirst = null; }
        }
        if (seeking) kick();
        if (ended && finishWaiters.length) finishWaiters.splice(0).forEach(f => f());
      };
      post({ type: 'init', world, want: 2 + lead, lead, slice: opts.slice || SLICE_MS, eventBytes: opts.eventBytes || null,
        eventConfig: opts.eventConfig || null, eventSounds: eventSoundsOf(opts),
        checkpointEvery: opts.checkpointEvery == null ? CHECKPOINT_EVERY : opts.checkpointEvery,
        source: `${world.save} match_${world.archive}.pkm, JS engine port live in the page (src/ui/engine-driver.js)` });
      asked = 2 + lead;
    });

    function wrap(d) {
      // Seek: the worker plays up to the wanted clock; the screen follows in
      // chunks. Resolves to the frame index reached.
      // An earlier time than the frame shown (P3-UI3): the worker goes back
      // to its latest checkpoint before that time and plays on from there
      // (the rows after it are made again), and the screen starts again
      // from the first frame (frame-driver.js reset) and steps to it.
      d.seek = seconds => new Promise(resolve => {
        const was = seeking;
        if (was) { seeking = null; was.resolve(fd.cursor()); }
        const wasRunning = (was && was.wasRunning) || d.state.running;
        if (d.state.running) d.pause();
        const want = seconds * CLOCK_PER_MINUTE / 60;
        seeking = { seconds, want, wasRunning, resolve, t0: now(), chunks: 0, maxTask: 0 };
        const F = doc.frames;
        // While a rewind is on its way the screen is at the first frame and
        // waits for it; a seek earlier than that rewind's time asks again.
        if (rewinding || (F.length && want < F[d.cursor()][1])) {
          if (!rewinding || want < rewinding.clock) {
            rewinding = { id: ++rewindId, clock: want };
            fd.reset({ clock: want });
            post({ type: 'rewind', id: rewinding.id, clock: want, frames: lead });
          }
          seeking.waitRewind = rewinding.id;
          scan = 0;
          return;
        }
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
        terminate() { post({ type: 'stop' }); w.terminate(); },
      };
      // P6-O1: the human manager's commands (API at the head of src/ui/commands.js)
      const cmds = d.commands = {
        held: null, pending: [],
        stops: () => stopRows,
        humanSides: () => humans.slice(),
        get heldFrame() { return cmds.held ? cmds.held.frame : -1; },
        hold(side, frame) {
          return command('hold', { side, frame }).then(r => {
            if (r.error) throw new Error(r.error);
            cmds.held = { side, frame, state: r.state };
            cmds.pending = [];
            return r.state;
          });
        },
        commit(commands) {
          if (!cmds.held) return Promise.resolve({ ok: false, error: 'not holding' });
          return command('commit', { side: cmds.held.side, commands: commands || cmds.pending }).then(r => {
            if (r.ok) { cmds.held = null; cmds.pending = []; asked = Math.max(asked, 0); ensure(fd.cursor()); }
            return r;
          });
        },
        release() { return command('release', {}).then(() => { cmds.held = null; cmds.pending = []; ensure(fd.cursor()); }); },
        // P6-I1: have the engine play up to `frames` (the stop rows come as
        // it plays; a paused screen asks no more frames itself)
        prefetch(frames) { if (!ended) ask(frames); },
      };
    }
  }

  // UI1: the engine on the calling thread. world: a CM_ENGINE_WORLD
  // document; bytes: decode()'s map.
  function create(world, bytes, opts) {
    opts = opts || {};
    const EW = mod('io/engine-world.js');
    const live = EW.liveMatch(world, s => bytes.get(s), { now, eventBytes: opts.eventBytes || null, eventConfig: opts.eventConfig || null,
      eventSounds: eventSoundsOf(opts),
      checkpointEvery: opts.checkpointEvery == null ? CHECKPOINT_EVERY : opts.checkpointEvery,
      source: `${world.save} match_${world.archive}.pkm, JS engine port live in the page (src/ui/engine-driver.js)` });
    // At least n frames, or the end of the match; for paced play the
    // highlights settled up to frame n - 1 as well (P3-UI6, see
    // startWorker's settledLimit).
    const F = live.doc.frames;
    let settledAt = 0;
    function settledLimit() {
      const S = live.settled();
      if (S === Infinity) return F.length - 1;
      if (settledAt > F.length) settledAt = 0;
      while (settledAt < F.length && F[settledAt][0] + 1 <= S) settledAt++;
      while (settledAt > 0 && F[settledAt - 1][0] + 1 > S) settledAt--;
      return settledAt - 1;
    }
    function ensure(n) {
      while (!live.ended && F.length < n) live.playOne();
    }
    // paced play only: the lists settled up to frame n - 1 as well
    function ensureSettled(n) {
      while (!live.ended && settledLimit() < n - 1) live.playOne();
    }
    const settled = () => (!F.length ? 0 : Math.max(0, Math.min(F.length - 1, settledLimit())));
    ensure(2);
    const driver = FD().create(live.doc, Object.assign({}, opts, { ensure, ensureSettled, settled }));
    // An earlier time (P3-UI3): the engine goes back to its latest
    // checkpoint before the first frame reaching it, then the frame driver
    // starts again from the first frame and steps there (making the frames
    // after the checkpoint again on the way).
    const fdSeek = driver.seek;
    driver.seek = seconds => {
      const want = seconds * CLOCK_PER_MINUTE / 60, F = live.doc.frames;
      if (F.length && want < F[driver.cursor()][1]) {
        let i = 0;
        while (i < F.length - 1 && F[i][1] < want) i++;
        driver.reset({ clock: want });
        live.rewindTo(Math.max(0, i - 1));
      }
      return fdSeek(seconds);
    };
    driver.engine = {
      world: world.name, worker: false, cost: live.cost,
      get ended() { return live.ended; },
      // ms per tick so far (engine and frame read), and the post-match step
      stats: () => Object.assign(statsOf(live.cost, live.ended, live.postMatch, live.checkpointStats()), { worker: false }),
      finish() { ensure(Infinity); return Promise.resolve(); },
      memory: live.m, match: live.match,
    };
    // P6-O1: the human manager's commands (src/ui/commands.js)
    const CC = node ? require('./commands.js') : root.CMCommands;
    if (CC) driver.commands = CC.sameThread(live);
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
