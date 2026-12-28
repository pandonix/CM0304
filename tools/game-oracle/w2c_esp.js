// w2c_esp.js: finds calls that our port enters at another esp than the
// original (or with other values in the callee-saved registers). What a
// call leaves on the dead stack depends on both, and messages copy such
// dead bytes into the heap.
//
// Three steps; each file holds records of 7 u32 (function, esp, ebx, esi,
// edi, ebp, last word):
//   1. ours: preload this file into a run of w2b_chain.js:
//        ESP_SRC=<src> ESP_OUT=<ours.bin> node -r <this file> w2b_chain.js ...
//      logs every call of a port the runtime makes; the last word
//      says which registers the port knows (bits 0-3: ebx, esi, edi, ebp)
//      and bit 4 whether it knows esp; for the functions of FREES the bits
//      from 8 on are the return address our memory holds. Also writes
//      <ours.bin>.addrs, the addresses that have a port.
//   2. the original: w2c_esp.py orig STATE orig.bin ours.bin.addrs PASSES
//      over the same passes; the last word is the return address.
//   3. node w2c_esp.js cmp orig.bin ours.bin <src> [> report]
//      pairs the calls and lists the sites that differ:
//        callee, original's return address, ours minus the original's esp,
//        times, and the function the return address lies in (file:line);
//      `== frees`: calls of FREES whose return address ours does not write
//        (`not called`: ours gives the block back without that call).
//   node w2c_esp.js cut orig.bin OUT.gz FN,...   the entries of these
//      functions alone (what src/test/game-day-esp.test.js reads)
// Pairing: the n-th call of a function with the n-th of ours where both
// sides call it equally often; those pairs that keep the order are anchors.
// Between two anchors the other calls are aligned by function, equal esp
// first (one side often has a call in line that the other makes).
// w2c_esp.sh runs all three steps. The logs are large: delete them.
'use strict';
const fs = require('fs'), path = require('path');
const W = 7;
// functions that give memory back: whether our port writes the return address
// of the call is looked at too (it stays below a deleting destructor's frame,
// and a message's unset byte takes it along)
const FREES = new Set([0x0071d2d0, 0x009740b0]);

if (process.env.ESP_OUT && process.env.ESP_SRC) preload(process.env.ESP_SRC, process.env.ESP_OUT);
else if (require.main === module) {
  const [cmd, a, b, src] = process.argv.slice(2);
  if (cmd === 'cut' && src) fs.writeFileSync(b, require('zlib').gzipSync(Buffer.from(only(load(a), new Set(src.split(',').map(x => parseInt(x, 16)))).buffer), { level: 9 }));
  else if (cmd === 'cmp' && b) report(compare(load(a), load(b)), src);
  else { console.error('usage: node w2c_esp.js cmp orig.bin ours.bin [<src>] | cut orig.bin OUT.gz FN,...'); process.exit(2); }
}

// every port the runtime looks up for a call (Runtime.port: R.call, R.vcall
// and what is built on them) writes a record where next() says:
// [Uint32Array, index]. Returns the set of the addresses that have a port,
// filled when the first call is made.
function hookRuntime(src, next) {
  const proto = require(path.join(src, 'game', 'game-rt.js')).Runtime.prototype, port = proto.port;
  const addrs = new Set(), known = new WeakSet();
  proto.port = function (fn) {
    if (!known.has(this)) { known.add(this); for (const a of this.ports.keys()) addrs.add(a); }
    const f = port.call(this, fn), [buf, k] = next(), r = this.regs, sp = this.sp;
    let mask = 0;
    buf[k] = fn;
    if (sp === undefined || sp === null) buf[k + 1] = 0; else { buf[k + 1] = sp; mask = 16; }
    const put = (v, i) => { if (v === undefined || v === null) buf[k + 2 + i] = 0; else { buf[k + 2 + i] = v; mask |= 1 << i; } };
    put(r ? r.ebx : null, 0); put(r ? r.esi : null, 1); put(r ? r.edi : null, 2); put(r ? r.ebp : null, 3);
    if (FREES.has(fn) && mask & 16) try { mask |= this.m.u32(sp) << 8; } catch (e) { /* not mapped */ }
    buf[k + 6] = mask;
    return f;
  };
  return addrs;
}

function preload(src, file) {
  const out = fs.openSync(file, 'w'), N = 65536 * W, buf = new Uint32Array(N);
  let k = 0;
  const flush = () => { if (k) fs.writeSync(out, Buffer.from(buf.buffer, 0, 4 * k)); k = 0; };
  const at = [buf, 0];
  const addrs = hookRuntime(src, () => { if (k === N) flush(); at[1] = k; k += W; return at; });
  process.on('exit', () => {
    flush();
    fs.writeFileSync(file + '.addrs', [...addrs].map(a => a.toString(16)).join('\n') + '\n');
  });
}

function load(file) {
  const n = fs.statSync(file).size, b = new Uint8Array(n), fd = fs.openSync(file, 'r');
  for (let p = 0; p < n;) p += fs.readSync(fd, b, p, Math.min(n - p, 1 << 28), p);
  fs.closeSync(fd);
  return new Uint32Array(b.buffer, 0, n >>> 2);
}

// the records of the functions in `fns`
function only(log, fns) {
  let n = 0;
  for (let i = 0; i < log.length; i += W) if (fns.has(log[i])) n++;
  const out = new Uint32Array(n * W);
  for (let i = 0, k = 0; i < log.length; i += W) if (fns.has(log[i])) { out.set(log.subarray(i, i + W), k); k += W; }
  return out;
}

// o, u: the logs of the original and of ours. Calls visit() for each pair.
function pairs(o, u, visit) {
  const no = o.length / W, nu = u.length / W;
  const count = x => { const c = new Map(); for (let i = 0; i < x.length; i += W) c.set(x[i], (c.get(x[i]) || 0) + 1); return c; };
  const co = count(o), cu = count(u);
  const both = [...co.keys()].filter(f => cu.has(f)), equal = new Set(both.filter(f => co.get(f) === cu.get(f)));
  // the positions of our calls, function by function
  const start = new Map(), pos = new Int32Array(nu);
  let t = 0;
  for (const [f, n] of cu) { start.set(f, t); t += n; }
  const fill = new Map(start);
  for (let i = 0; i < nu; i++) { const f = u[i * W], p = fill.get(f); pos[p] = i; fill.set(f, p + 1); }
  // anchors: the longest rising run of paired positions
  const next = new Map(start), mate = new Int32Array(no).fill(-1), tails = new Int32Array(no + 1), prev = new Int32Array(no).fill(-1);
  let len = 0;
  for (let i = 0; i < no; i++) {
    const f = o[i * W];
    if (!equal.has(f)) continue;
    const p = next.get(f); next.set(f, p + 1);
    const v = pos[p]; mate[i] = v;
    let lo = 0, hi = len;
    while (lo < hi) { const q = (lo + hi) >> 1; if (mate[tails[q]] < v) lo = q + 1; else hi = q; }
    prev[i] = lo ? tails[lo - 1] : -1;
    tails[lo] = i;
    if (lo === len) len++;
  }
  const anchor = new Uint8Array(no);
  for (let i = len ? tails[len - 1] : -1; i >= 0; i = prev[i]) anchor[i] = 1;
  const st = { orig: no, ours: nu, anchors: len, equal: equal.size, functions: both.length, aligned: 0, onlyOrig: 0, onlyOurs: 0, tooLong: 0 };
  // the calls between two anchors
  const segment = (a0, a1, b0, b1) => {
    const A = [], B = [];
    for (let i = a0; i < a1; i++) if (cu.has(o[i * W])) A.push(i);
    for (let i = b0; i < b1; i++) if (co.has(u[i * W])) B.push(i);
    const n = A.length, k = B.length;
    if (!n || !k) { st.onlyOrig += n; st.onlyOurs += k; return; }
    if (n * k > 4e6) { st.tooLong++; st.onlyOrig += n; st.onlyOurs += k; return; }
    const D = new Int32Array((n + 1) * (k + 1)), w = k + 1;
    const gain = (i, j) => (o[A[i] * W] !== u[B[j] * W] ? -1 : o[A[i] * W + 1] === u[B[j] * W + 1] ? 4 : 3);
    for (let i = n - 1; i >= 0; i--) for (let j = k - 1; j >= 0; j--) {
      const g = gain(i, j);
      let v = Math.max(D[(i + 1) * w + j], D[i * w + j + 1]);
      if (g > 0) v = Math.max(v, g + D[(i + 1) * w + j + 1]);
      D[i * w + j] = v;
    }
    let i = 0, j = 0;
    while (i < n && j < k) {
      const g = gain(i, j), v = D[i * w + j];
      if (g > 0 && v === g + D[(i + 1) * w + j + 1]) { visit(A[i++], B[j++]); st.aligned++; } else if (v === D[(i + 1) * w + j]) { i++; st.onlyOrig++; } else { j++; st.onlyOurs++; }
    }
    st.onlyOrig += n - i; st.onlyOurs += k - j;
  };
  let pa = 0, pb = 0;
  for (let i = 0; i < no; i++) if (anchor[i]) { segment(pa, i, pb, mate[i]); visit(i, mate[i]); pa = i + 1; pb = mate[i] + 1; }
  segment(pa, no, pb, nu);
  return st;
}

function compare(o, u) {
  const bad = new Map(), regs = new Map(), names = ['ebx', 'esi', 'edi', 'ebp'];
  const frees = new Map();
  let same = 0;
  const add = (map, k) => map.set(k, (map.get(k) || 0) + 1);
  const st = pairs(o, u, (i, j) => {
    const p = i * W, q = j * W, known = u[q + 6];
    if (FREES.has(o[p]) && known >>> 8 === (o[p + 6] & 0xffffff)) add(frees, `${o[p]} ${o[p + 6]}`);
    if (!(known & 16)) return;
    const d = (u[q + 1] - o[p + 1]) | 0;
    if (d !== 0) { add(bad, `${o[p]} ${o[p + 6]} ${d}`); return; }
    same++;
    let l = '';
    for (let r = 0; r < 4; r++) if (known & (1 << r) && u[q + 2 + r] !== o[p + 2 + r]) l += (l ? ',' : '') + names[r];
    if (l) add(regs, `${o[p]} ${o[p + 6]} ${l}`);
  });
  // the calls of FREES that did not have it
  const all = new Map(), ours = new Set();
  for (let p = 0; p < o.length; p += W) if (FREES.has(o[p])) add(all, `${o[p]} ${o[p + 6]}`);
  for (let q = 0; q < u.length; q += W) if (FREES.has(u[q])) ours.add(u[q]);
  for (const [k, n] of [...all]) {
    const left = n - (frees.get(k) || 0);
    all.delete(k);
    if (left) all.set(k + (ours.has(+k.split(' ')[0]) ? ' -' : ' not_called'), left);
  }
  return { st, same, bad, regs, frees: all };
}

// which source line defines the function an address lies in
function definitions(src) {
  const defs = new Map();
  if (src) for (const f of fs.readdirSync(path.join(src, 'game'))) if (f.endsWith('.js')) {
    fs.readFileSync(path.join(src, 'game', f), 'utf8').split('\n').forEach((l, i) => {
      for (const x of l.matchAll(/(?:def\(|\[|^\s+)0x(00[0-9a-f]{6})[,:\]]/g)) { const a = parseInt(x[1], 16); if (!defs.has(a)) defs.set(a, `${f}:${i + 1}`); }
    });
  }
  const keys = [...defs.keys()].sort((a, b) => a - b);
  return ra => {
    let lo = 0, hi = keys.length;
    while (lo < hi) { const q = (lo + hi) >> 1; if (keys[q] <= ra) lo = q + 1; else hi = q; }
    return lo && ra < 0x00aa0000 ? `${keys[lo - 1].toString(16)} ${defs.get(keys[lo - 1])}` : '-';
  };
}
function report({ st, same, bad, regs, frees }, src) {
  const where = definitions(src), hex = x => (+x).toString(16);
  const sum = x => [...x.values()].reduce((a, b) => a + b, 0);
  console.log(`calls: original ${st.orig}, ours ${st.ours}; functions on both sides ${st.functions}, called equally often ${st.equal}`);
  console.log(`paired: ${st.anchors} anchors, ${st.aligned} aligned; not paired: ${st.onlyOrig} of the original, ${st.onlyOurs} of ours; stretches too long to align ${st.tooLong}`);
  console.log(`equal esp ${same}; esp differs ${sum(bad)} at ${bad.size} sites; registers differ ${sum(regs)} at ${regs.size} sites`);
  for (const [title, x] of [['esp', bad], ['regs', regs], ['frees', frees]]) {
    console.log('== ' + title);
    for (const [k, n] of [...x].sort((a, b) => b[1] - a[1])) { const [f, ra, d] = k.split(' '); console.log([hex(f), hex(ra), d, n, where(+ra)].join(' ')); }
  }
}

module.exports = { W, hookRuntime, load, only, pairs, compare };
