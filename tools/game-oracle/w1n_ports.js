#!/usr/bin/env node
// W1-N0: which ports each load step really runs (save 222 by default).
//
// Runs w1s_steps.js's runSave unchanged (the same leg setups as the
// baseline w1s-base222.tsv), with one change: Runtime.prototype.register
// wraps every port it registers, and the wrapper notes the address in the
// step being run. A port counts as "ours" when the registered function is
// one of the PORTS values of a src/game/*.js module (or a textPorts
// product of game-load.js), or its source text is in src/game/ only (the
// adapters the game modules build when they register); anything else
// that is registered (test-side stand-ins, splices, frame wrappers) is
// noted as "test". A test-side wrapper that reaches the real port through
// the runtime notes both. The runner's retry (a leg step
// run again with every port) starts the step's record afresh.
//
// usage (from the repository root; heavy: heavy.sh):
//   node tools/game-oracle/w1n_ports.js [--src DIR] [--save 222] [--out FILE]
//   --src: the copy of src/ to load the ports from (use a clean export of
//          the committed tree: git archive HEAD src)
//   --splice ADDR (reverse check): in every step, the port at ADDR is
//          replaced by a test-side function that does the same work but
//          off the record, as a splice from the snapshots would: ADDR is
//          noted "test" and nothing it reaches counts as ours.
// Output (no save data, but kept with the run): copy/game-oracle/w1n/ports-<save>.json
//   { save, rows: [{ n, key, leg, status, diffs, ours: [addr], test: [addr] }] }
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

function main() {
  const argv = process.argv.slice(2);
  let src = path.join(ROOT, 'src'), save = '222', out = null, splice = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--src') src = path.resolve(argv[++i]);
    else if (argv[i] === '--save') save = argv[++i];
    else if (argv[i] === '--out') out = path.resolve(argv[++i]);
    else if (argv[i] === '--splice') splice = parseInt(argv[++i], 16);
    else throw new Error('unknown argument ' + argv[i]);
  }
  out = out || path.join(ROOT, 'copy', 'game-oracle', 'w1n', `ports-${save}.json`);

  // the real ports: every PORTS value of src/game/*.js (required before any
  // test link, so the links pick up the same function objects)
  const real = new WeakSet();
  const gdir = path.join(src, 'game');
  for (const f of fs.readdirSync(gdir).filter(x => x.endsWith('.js')).sort()) {
    const M = require(path.join(gdir, f));
    if (M && M.PORTS) for (const fn of Object.values(M.PORTS)) if (typeof fn === 'function') real.add(fn);
  }
  const Load = require(path.join(gdir, 'game-load.js'));
  const tp = Load.textPorts;
  Load.textPorts = GT => {
    const o = tp(GT);
    for (const fn of Object.values(o)) real.add(fn);
    return o;
  };

  // Ports the game modules build at registration time (adapters, closures
  // over a module's PORTS) are not PORTS values themselves: a registered
  // function also counts as ours when its source text is found in a
  // src/game/*.js file and in no test or tool file (src/test/*.js,
  // tools/game-oracle/*.js); native or bound functions, and text found on
  // both sides, count as test-side.
  const read = d => fs.readdirSync(d).filter(x => x.endsWith('.js')).map(x => fs.readFileSync(path.join(d, x), 'utf8'));
  const GTXT = read(gdir).join('\n');
  const TTXT = read(path.join(src, 'test')).concat(read(__dirname)).join('\n');
  const cls = new WeakMap();
  const isOurs = f => {
    if (real.has(f)) return true;
    if (!cls.has(f)) {
      const t = Function.prototype.toString.call(f);
      cls.set(f, !t.includes('[native code]') && GTXT.includes(t) && !TTXT.includes(t));
    }
    return cls.get(f);
  };

  // the step being run, and what it calls
  const cur = { row: null };
  const rec = new Map();          // row n -> { ours: Set, test: Set }
  const { Runtime } = require(path.join(gdir, 'game-rt.js'));
  const reg = Runtime.prototype.register;
  const WRAPPED = new WeakSet();
  Runtime.prototype.register = function (table) {
    const t = {};
    for (const [a, f] of Object.entries(table)) {
      if (typeof f !== 'function' || WRAPPED.has(f)) { t[a] = f; continue; }
      const addr = Number(a), ours = isOurs(f);
      const w = function (...args) {
        if (cur.row) (ours ? cur.row.ours : cur.row.test).add(addr);
        return f.apply(this, args);
      };
      WRAPPED.add(w);
      t[a] = w;
    }
    return reg.call(this, t);
  };

  const W = require(path.join(__dirname, 'w1s_steps.js'));
  const plant = (R, row) => {
    const r = { ours: new Set(), test: new Set() };
    rec.set(row.n, r);
    cur.row = r;
    if (splice !== null && R.ports.has(splice)) {
      const g = R.ports.get(splice);
      const sink = { ours: new Set(), test: new Set() };
      R.ports.set(splice, function (...args) {
        r.test.add(splice);
        const was = cur.row;
        cur.row = sink;
        try { return g.apply(this, args); } finally { cur.row = was; }
      });
    }
  };
  const res = W.runSave(save, { src, plant });
  cur.row = null;
  W.keyed(res.rows);
  const hx = v => v.toString(16).padStart(8, '0');
  const rows = res.rows.map(r => {
    const x = rec.get(r.n) || { ours: new Set(), test: new Set() };
    return { n: r.n, post: r.post, key: r.key, leg: r.leg, status: r.status, diffs: r.diffs, via: r.via || null,
      ours: [...x.ours].sort((p, q) => p - q).map(hx), test: [...x.test].sort((p, q) => p - q).map(hx) };
  });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ save, src, seconds: res.seconds, rows }, null, 1));
  const by = {};
  for (const r of rows) by[r.status] = (by[r.status] || 0) + 1;
  console.log(`${save}: ${rows.length} steps in ${res.seconds}s ${JSON.stringify(by)} -> ${out}`);
}

main();
