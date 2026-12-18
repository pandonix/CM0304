// W1-J1: the "frame residue" check. A port's dead stack bytes (its own
// frame, a callee's argument slots, an inline call's frame, the SEH chain
// head in the thread block) are not compared at its exit
// (src/game/game-rules-replay.js compares .data, the heap, the allocator
// and the caller's stack). They matter only if something later reads them
// without writing them first. In the original those reads are known:
// tools/game-oracle/w1j1_inputs.py records, for every call of the step
// trace, the bytes it (callees included) reads before writing:
//   * a replayed call (another leg's function): all such bytes, in every
//     region, except its return address;
//   * a J1 call: such bytes on the stack below its entry esp and in the
//     thread block (stack it never wrote: 00806a10, 007a1dc0, 006cb590,
//     ... and the fs:[0] the SEH frames link to).
// This tool runs the whole step (007aff50 from record 0, every J1 call a
// port, every other call replayed) and, at the entry of each call with
// recorded inputs, reads the port's memory at those bytes; at each J1
// port's return it reads fs:[0].
//
//   --ref <f>     clean source: write the values to <f> and report where
//                 they differ from the original's (the inputs of replayed
//                 calls the port did not set up as the original did: the
//                 replay applies the original's effect whatever its input)
//   --file <src/game/game-rules-x.js> --only <id> --ref <f>
//                 one mutant (w1j1_mutate.js numbering): "RESULT noreach"
//                 when every value equals the clean run's, else
//                 "RESULT reach <event>" (first differing read: record,
//                 function, address, region), "RESULT killed ..." when the
//                 run differs from the original (comparator) or throws
//   --plant k:addr[,k:addr]   add addr to the recorded inputs of record k
//                 (the reverse check: a read planted into a range the
//                 mutant changes must be reported)
//   --readcheck a,b   (with --file/--only) every call of the ports a, b
//                 with w1j1_all.js's read check: "RESULT killed ..." when
//                 the mutant reads a byte the original's call does not
//   --dump k      print the stack bytes (window around the entry esp) at
//                 the entry of record k as hex, to diff two runs
//
// Run mutants on a frozen copy, one process each (CLAUDE.md).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const MODS = ['game-rules-base', 'game-rules-settings', 'game-rules-transfer', 'game-rules-nations'];
const TEB = 0x0efe0000;
const STACK_LO = 0x30000000, STACK_HI = 0x30800000;   // gamevm.py: an 8 MB stack
const hex = v => (v >>> 0).toString(16).padStart(8, '0');
// the exe's import address table (PE directory 12): the oracle binds it to
// its stand-ins, the ports' .data image keeps the file's values; the ports
// never call through it
const IAT_LO = 0x00ab5000, IAT_HI = 0x00ab5344;
const region = a => (a >= IAT_LO && a < IAT_HI ? 'iat' : a >= STACK_LO && a < STACK_HI ? 'stack' : a >= TEB && a < TEB + 0x1000 ? 'teb' : a >= 0x10000000 && a < 0x30000000 ? 'heap' : 'data');

function main() {
  const target = opt('--file', null) ? path.resolve(ROOT, opt('--file')) : null;
  const only = opt('--only', null);
  let override = null;
  if (target && only !== null) {
    const { mutantsOf } = require(path.join(__dirname, 'w1j1_mutate.js'));
    const lines = fs.readFileSync(target, 'utf8').split('\n');
    const mu = mutantsOf(lines)[Number(only)];
    lines[mu.li] = mu.text;
    // count the runs of the mutated line itself where a statement starts
    // there (the line before ends a statement or opens a block)
    let pv = mu.li - 1;
    while (pv >= 0 && /^\s*(\/\/.*)?$/.test(lines[pv])) pv--;
    const prevEnd = pv < 0 ? ';' : lines[pv].replace(/\s*\/\/.*$/, '').trimEnd().slice(-1);
    if (/[;{}]/.test(prevEnd) && /^\s*(?:[A-Za-z_$(]|\+\+|--)/.test(mu.text) && !/^\s*(else|case|default)\b/.test(mu.text)) {
      const ind = /^\s*/.exec(mu.text)[0];
      lines[mu.li] = ind + 'globalThis.__w1j1Hit = (globalThis.__w1j1Hit || 0) + 1; ' + mu.text.slice(ind.length);
      globalThis.__w1j1Hit = 0;
    }
    override = lines.join('\n');
    const comp = Module.prototype._compile;
    Module.prototype._compile = function (content, filename) {
      return comp.call(this, filename === target ? override : content, filename);
    };
  }
  const RP = require(path.join(ROOT, 'src/game/game-rules-replay.js'));
  let ports;
  try {
    ports = Object.assign({}, ...MODS.map(f => require(path.join(ROOT, 'src/game', f + '.js')).SPEC));
  } catch (e) { return done('killed load: ' + String(e.message).slice(0, 80)); }
  for (const a of Object.keys(ports)) if (ports[a].pending) delete ports[a];
  // mutant: how often the port(s) holding the mutated line run here (a
  // line no run reaches proves nothing: e.g. a port met only inside a
  // replayed call, whose effect is the original's)
  let fnRuns = null;
  if (override) {
    const { lineFns } = require(path.join(__dirname, 'w1j1_fast.js'));
    const { mutantsOf } = require(path.join(__dirname, 'w1j1_mutate.js'));
    const lines = fs.readFileSync(target, 'utf8').split('\n');
    const at = lineFns(lines)[mutantsOf(lines)[Number(only)].li];
    if (at) {
      fnRuns = 0;
      for (const a of at) {
        const sp = ports[a];
        if (!sp) continue;
        const f = sp.fn;
        sp.fn = (...x) => { fnRuns++; return f(...x); };
      }
    }
  }
  // --trace <case>: a case trace of w1j1_cases.py (copy/game-oracle/w1j1/cases/<case>.trace,
  // its inputs <case>.inputs.json from w1j1_inputs.py --case) instead of the step
  const tcase = opt('--trace', null);
  const tr = RP.load(path.join(ROOT, 'copy/game-oracle/w1j1', tcase ? `cases/${tcase}.trace` : 'step2.trace'));
  if (opt('--readcheck', null)) {
    // --readcheck a,b: every call of these ports with the read check of
    // w1j1_all.js (a port must not read a byte the original's call did not)
    const reads = JSON.parse(fs.readFileSync(path.join(ROOT, 'copy/game-oracle/w1j1/step2.cov.json'), 'utf8')).reads;
    const only = new Set(opt('--readcheck').split(',').map(x => parseInt(x, 16)));
    let res;
    try {
      res = RP.check(tr, ports, { all: true, only, stop: true, reads: new Proxy({}, { get: (_, k) => reads[k] || [] }) });
    } catch (e) { return done('killed (throws) ' + String(e && e.message || e).slice(0, 80)); }
    for (const [a, r] of Object.entries(res)) if (r.ok !== r.checked) return done(`killed step#${r.bad[0].rec}:${(+a).toString(16)} ${JSON.stringify(r.bad[0].why).slice(0, 120)}`);
    return done('alive readcheck ' + Object.entries(res).map(([a, r]) => (+a).toString(16) + ':' + r.checked).join(','));
  }
  const inp = JSON.parse(fs.readFileSync(opt('--inputs', path.join(ROOT, 'copy/game-oracle/w1j1', tcase ? `cases/${tcase}.inputs.json` : 'step2.inputs.json')), 'utf8')).inputs;
  // per record: [[addr, original bytes], ...]
  const ins = new Map();
  for (const [k, rs] of Object.entries(inp)) ins.set(+k, rs.map(([a, h]) => [a, Buffer.from(h, 'hex')]));
  for (const p of (opt('--plant', '') || '').split(',').filter(Boolean)) {
    const [k, a] = p.split(':');
    const l = ins.get(+k) || [];
    l.push([parseInt(a, 16), null]);
    ins.set(+k, l);
  }
  const dumpAt = opt('--dump', null) !== null ? Number(opt('--dump')) : -1;
  const refPath = opt('--ref', null);
  const vals = [];                 // clean: [k, kind, addr, values, original's]
  // mutant: each value compared with the clean run's as it is read
  let refAt = null, rn = 0, idx = 0, first = null, kill = null, diffs = 0, order = null;
  if (override) {
    const rb = fs.readFileSync(refPath);
    const ab = rb.buffer.slice(rb.byteOffset, rb.byteOffset + rb.byteLength);
    let rtot;
    [rn, rtot] = new Int32Array(ab, 0, 2);
    const rks = new Int32Array(ab, 8, 2 * rn);
    const rcv = new Int16Array(ab, 8 + 8 * rn, rtot), rov = new Int16Array(ab, 8 + 8 * rn + 2 * rtot, rtot);
    const roff = new Int32Array(rn + 1);
    for (let i = 0; i < rn; i++) roff[i + 1] = roff[i] + rks[2 * i + 1];
    refAt = i => [rks[2 * i], rcv.subarray(roff[i], roff[i + 1]), rov[roff[i]] === -2 ? null : rov.subarray(roff[i], roff[i + 1])];
  }
  // a byte the mutant changes at a read: "killed" when the clean port had
  // the original's value there (the mutant hands the reader, a replayed
  // original function or a port reading stack it never wrote, another
  // input than the original had); "reach" when the clean port already
  // differs from the original there (no verdict)
  function sink(k, kind, a, v, orig) {
    if (!override) { vals.push([k, kind, a, v, orig]); return; }
    const i = idx++;
    if (order) return;
    if (i >= rn) { order = `reach more events than the clean run (${i})`; return; }
    const [k2, w, o] = refAt(i);
    if (k !== k2 || v.length !== w.length) { order = `reach event order at ${i}: ${k} != ${k2}`; return; }
    for (let q = 0; q < v.length; q++) {
      if (v[q] === w[q]) continue;
      diffs++;
      const d = `${kind} ${k}:${hex(tr.ev[k].addr)} ${hex(a + q)} ${region(a + q)} esp${(a + q - tr.ev[k].esp) >= 0 ? '+' : '-'}${Math.abs(a + q - tr.ev[k].esp).toString(16)} mut ${v[q]} clean ${w[q]} orig ${o ? o[q] : '?'}`;
      if (!first) first = d;
      if (!kill && o && o[q] === w[q]) kill = d;
    }
  }
  let finalStack = null;
  const visited = new Set();
  const rd = (m, a) => { try { return m.u8(a); } catch (_) { return -1; } };
  const on = {
    call(k, addr, R) {
      visited.add(k);
      if (k === dumpAt) {
        const lo = (R.sp - 0x800) >>> 0, b = [];
        for (let a = lo; a < R.sp + 0x100; a++) b.push(rd(R.m, a));
        console.log('DUMP ' + hex(lo) + ' ' + b.map(x => (x < 0 ? 'xx' : x.toString(16).padStart(2, '0'))).join(''));
      }
      const l = ins.get(k);
      if (!l) return;
      for (const [a, orig] of l) {
        const n = orig ? orig.length : 1;
        const v = new Int16Array(n);
        for (let q = 0; q < n; q++) v[q] = rd(R.m, a + q);
        sink(k, 'in', a, v, orig);
      }
    },
    ret(k, addr, R, ported) {
      if (k === 0) {
        // the step's end: the whole stack window below its entry esp
        const lo = (R.sp - 0x40000) >>> 0, b = new Int16Array(0x40000 + 0x40);
        for (let q = 0; q < b.length; q++) b[q] = rd(R.m, lo + q);
        finalStack = { lo, b };
      }
      if (!ported) return;
      const v = new Int16Array(4);
      for (let q = 0; q < 4; q++) v[q] = rd(R.m, TEB + q);
      sink(k, 'teb-out', TEB, v, null);
    },
  };
  let res;
  try {
    res = RP.check(tr, ports, { sel: [0], stop: true, on });
  } catch (e) { return done('killed (throws) ' + String(e && e.message || e).slice(0, 80)); }
  for (const [a, r] of Object.entries(res)) if (r.ok !== r.checked) return done(`killed step#${r.bad[0].rec}:${(+a).toString(16)} ${JSON.stringify(r.bad[0].why).slice(0, 120)}`);
  if (!override) {
    // the original's fs:[0] at each J1 exit record (the trace's teb ranges)
    const want = new Set(vals.filter(x => x[1] === 'teb-out').map(x => tr.pair[x[0]]));
    const teb = new Uint8Array(4), tebAt = new Map();
    for (let k = 0; k < tr.blobs.length; k++) {
      const { header: h, payload: p } = RP.rec(tr, k);
      for (const [r, off, n, po] of h.ranges) {
        if (r !== 'teb') continue;
        for (let q = 0; q < n; q++) if (off + q < 4) teb[off + q] = p[po + q];
      }
      if (want.has(k)) tebAt.set(k, Buffer.from(teb));
    }
    for (const x of vals) if (x[1] === 'teb-out') x[4] = tebAt.get(tr.pair[x[0]]);
    // clean: write the reference and report against the original
    if (refPath) {
      // binary: per event its record and length (Int32), then the clean
      // values and the original's (-2: not known) as Int16
      const n = vals.length, tot = vals.reduce((t, x) => t + x[3].length, 0);
      const ks = new Int32Array(2 * n), cv = new Int16Array(tot), ov = new Int16Array(tot);
      let o = 0;
      vals.forEach(([k, , , v, orig], i) => {
        ks[2 * i] = k; ks[2 * i + 1] = v.length;
        for (let q = 0; q < v.length; q++) { cv[o + q] = v[q]; ov[o + q] = orig ? orig[q] : -2; }
        o += v.length;
      });
      fs.writeFileSync(refPath, Buffer.concat([Buffer.from(Int32Array.of(n, tot).buffer), Buffer.from(ks.buffer), Buffer.from(cv.buffer), Buffer.from(ov.buffer)]));
      fs.writeFileSync(refPath + '.stack', JSON.stringify({ lo: finalStack.lo, b: Array.from(finalStack.b) }));
    }
    const byFn = new Map();
    let n = 0, bytes = 0;
    for (const [k, kind, a, v, orig] of vals) {
      if (!orig || !orig.length) continue;
      n++; bytes += v.length;
      for (let q = 0; q < v.length; q++) {
        if (v[q] === orig[q]) continue;
        const f = hex(tr.ev[k].addr), x = a + q, key = f + ' ' + region(x);
        const e = byFn.get(key) || { calls: new Set(), bytes: 0, ex: [] };
        e.calls.add(k); e.bytes++;
        if (e.ex.length < 4) e.ex.push(`${k}:${hex(x)}(esp${x - tr.ev[k].esp >= 0 ? '+' : '-'}${Math.abs(x - tr.ev[k].esp).toString(16)}) port ${v[q]} orig ${orig[q]}`);
        byFn.set(key, e);
      }
    }
    console.log(`events ${vals.length} input reads ${n} bytes ${bytes}`);
    // every call with recorded inputs must have been met (else its reads went unchecked)
    const miss = new Map();
    for (const k of ins.keys()) {
      if (visited.has(k)) continue;
      const p = tr.parent[k], key = hex(tr.ev[k].addr) + ' in ' + (p >= 0 ? hex(tr.ev[p].addr) : '-');
      miss.set(key, (miss.get(key) || 0) + 1);
    }
    console.log(`calls with inputs not met: ${[...miss.values()].reduce((a, b) => a + b, 0)}`);
    for (const [key, c] of [...miss].sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log(`  not met ${key}: ${c}`);
    for (const [key, e] of [...byFn].sort()) console.log(`differs-from-original ${key} calls ${e.calls.size} bytes ${e.bytes} e.g. ${e.ex.join('; ')}`);
    return done('clean');
  }
  if (order) return done(order);
  if (idx !== rn) return done(`reach events ${idx} != ${rn}`);
  if (kill) return done(`killed input ${kill} (${diffs} bytes)`);
  if (first) return done(`reach ${first} (${diffs} bytes)`);
  // what the mutant left changed on the stack at the step's end (the dead
  // bytes nothing read): evidence that it changes frame bytes only
  const fsRef = JSON.parse(fs.readFileSync(refPath + '.stack', 'utf8'));
  const ch = [];
  if (fsRef.lo !== finalStack.lo) return done('reach final stack window moved');
  for (let q = 0; q < fsRef.b.length; q++) if (fsRef.b[q] !== finalStack.b[q]) ch.push(fsRef.lo + q);
  const runs = [];
  for (const a of ch) { const l = runs[runs.length - 1]; if (l && l[1] === a) l[1] = a + 1; else runs.push([a, a + 1]); }
  const lineRuns = globalThis.__w1j1Hit;
  if (fnRuns === 0 || lineRuns === 0) return done(`notrun-here: the mutated ${lineRuns === 0 ? 'line' : 'port'} never runs in this trace (events ${idx})`);
  return done(`noreach events ${idx} line-runs ${lineRuns === undefined ? '?' : lineRuns} port-runs ${fnRuns === null ? 'shared' : fnRuns} final-stack-changed ${ch.length} ${runs.slice(0, 6).map(([x, y]) => hex(x) + '-' + hex(y)).join(',')}${runs.length > 6 ? ',...' : ''}`);
}

function done(s) { process.stdout.write('RESULT ' + s + '\n'); process.exit(0); }
main();
