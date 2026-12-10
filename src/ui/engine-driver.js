// Live engine driver (P3-UI1): the JS port of the match engine plays the
// match in the page, and the frames the screen shows are read from its
// memory as it goes (src/io/frames.js, the format record_frames.py records
// from the original). It speaks the interface of frame-driver.js, which it
// wraps: the recording it plays is the one the engine is writing, and the
// frame driver asks for frames ahead of the one it shows (opts.ensure), so
// the engine runs only as far as the screen has got, at the live rate of
// 64 ticks a second.
//
// The world is the stage-B kick-off (src/io/match-world.js buildFromPkm)
// serialized by `node tools/match-oracle/js_frames.js <wholejs dir> --pkm
// --world copy/engine-worlds/<name>.js`; the page loads it as
// window.CM_ENGINE_WORLD (?engine=<name>). It is derived from the original
// program and a save, so it stays under copy/.
//
// The engine modules come from the bundle src/build.py writes
// (window.CMEngineModules, CommonJS modules by path) in a page, and from
// require under node.
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports && typeof require === 'function';
  const mod = p => (node ? require('../' + p) : root.CMEngineModules.require(p));
  const FD = () => (node ? require('./frame-driver.js') : root.CMFrameDriver);

  // base64 gzip -> bytes for every segment of a world. Node: zlib, at once.
  // Page: DecompressionStream (async).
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

  // world: a CM_ENGINE_WORLD document; bytes: decode()'s map.
  function create(world, bytes, opts) {
    opts = opts || {};
    const F = mod('io/frames.js'), EW = mod('io/engine-world.js');
    const { m, match } = EW.fromDoc(world, s => bytes.get(s));
    const table = EW.eventTable(world.eventWeights);
    const rec = F.recorder(m, match, { meta: world.meta, save: world.save, archive: world.archive,
      source: `${world.save} match_${world.archive}.pkm, JS engine port live in the page (src/ui/engine-driver.js)` });
    const now = () => (root.performance ? root.performance.now() : Date.now());
    // engine cost: playTick plus the frame read, per tick
    const cost = { ticks: 0, ms: 0, max: 0, over: 0, error: null };
    let ended = false;
    function playOne() {
      const t0 = now();
      rec.loopHead();
      let v;
      try { v = EW.playTick(m, match, table); } catch (e) { cost.error = String(e && e.message || e); v = 0; }
      const dt = now() - t0;
      cost.ticks++; cost.ms += dt; if (dt > cost.max) cost.max = dt;
      if (dt > 1000 / 64) cost.over++;
      if (v !== 1) {
        ended = true;
        const res = F.result(m, match);
        rec.finish({ status: cost.error ? 'engine stopped: ' + cost.error : 'ok', result: res,
          check: F.checkAgainst(world.replayReference, res) });
      }
    }
    // At least n frames, or the end of the match.
    function ensure(n) {
      while (!ended && rec.doc.frames.length < n) playOne();
    }
    ensure(2);
    const driver = FD().create(rec.doc, Object.assign({}, opts, { ensure }));
    driver.engine = {
      world: world.name, cost,
      get ended() { return ended; },
      // ms per tick so far (engine and frame read)
      stats: () => ({ ticks: cost.ticks, msPerTick: cost.ticks ? cost.ms / cost.ticks : 0, maxMs: cost.max,
        over16ms: cost.over, ended, error: cost.error }),
      memory: m, match,
    };
    return driver;
  }

  // Page: decode, then create. Resolves to the driver.
  async function load(world, opts) {
    return create(world, await decode(world), opts);
  }
  function createSync(world, opts) {
    return create(world, decodeSync(world), opts);
  }

  const api = { create, load, createSync, decode, decodeSync };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMEngineDriver = api;
})(this);
