#!/usr/bin/env node
// W1-DS: the port side of w1ds_origin.py. Runs one step of save 222 with
// the ports (src/test/game-dbj4-link.js: J1 to J4) from its `pre` record
// and, at every entry of a watched function, prints the watched bytes
// (offsets from the entry esp, R.sp) with the port that last wrote each
// (0: not written since the step began), to set beside the original's.
//
//   node tools/game-oracle/w1ds_js.js --pre 124 --at 00806a10 --off -0x18:-0x14 [--keep] [--limit n]
// --keep: the stack below esp keeps the snapshot's bytes (keepDead).
// --chain: with each call, the ports it was called from (outermost first).
// No save data is written to files.
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const T = require(path.join(ROOT, 'src/test/game-trace.js'));
const GS = require(path.join(ROOT, 'src/game/game-state.js'));
const { register } = require(path.join(ROOT, 'src/test/game-dbj4-link.js'));

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const pre = +opt('--pre');
const fn = parseInt(opt('--at'), 16);
const [lo, hi] = opt('--off', '-0x18:-0x14').split(':').map(x => (x[0] === '-' ? -parseInt(x.slice(1), 16) : parseInt(x, 16)));
const limit = +opt('--limit', 0);
const STEPS = path.join(ROOT, 'copy', 'game-oracle', 'steps', '222');
const hx = v => (v >>> 0).toString(16).padStart(8, '0');

const st = GS.replaySteps(STEPS, pre);
const meta = st.meta;
const R = T.runtimeAt(st, meta.esp - 4, undefined, argv.includes('--keep'));
R.m.addSegment(0x0efe0000, st.regions.teb.len ? st.regions.teb.buf.slice(0, st.regions.teb.len) : new Uint8Array(0x1000));
register(R);

// the stack segment: last writer (port address) per byte
const seg = R.m.segments.find(s => s.base <= R.sp && R.sp < s.base + s.bytes.length);
const who = new Uint32Array(seg.bytes.length);
const cur = [0];
const mark = (a, n) => {
  a >>>= 0;
  if (a < seg.base || a >= seg.base + seg.bytes.length) return;
  who.fill(cur[cur.length - 1], a - seg.base, Math.min(a - seg.base + n, who.length));
};
const m = R.m;
for (const [k, n] of [['w8', 1], ['w16', 2], ['w32', 4]]) {
  const f = m[k].bind(m);
  m[k] = (a, v) => { mark(a, n); return f(a, v); };
}
for (const k of ['fill']) { const f = m[k].bind(m); m[k] = (a, n, v) => { mark(a, n); return f(a, n, v); }; }
{ const f = m.copy.bind(m); m.copy = (d, s, n) => { mark(d, n); return f(d, s, n); }; }
{ const f = m.write.bind(m); m.write = (a, b) => { mark(a, b.length); return f(a, b); }; }

let calls = 0;
for (const [a, f] of [...R.ports]) {
  R.ports.set(a, (R2, ...x) => {
    if (a === fn) {
      calls++;
      if (!limit || calls <= limit) {
        const e = R2.sp, cells = [];
        for (let i = lo; i < hi; i++) {
          const b = (e + i) >>> 0;
          cells.push(`-0x${(-i).toString(16)}=${m.u8(b).toString(16).padStart(2, '0')}@${hx(who[b - seg.base])}`);
        }
        console.log(calls, hx(e), cells.join(' '), argv.includes('--chain') ? 'chain ' + cur.slice(1).map(hx).join('>') : '');
      }
    }
    cur.push(a);
    try { return f(R2, ...x); } finally { cur.pop(); }
  });
}
const a = meta.args;
R.call(parseInt(meta.callee, 16), meta.ecx, a[0], a[1], a[2], a[3]);
console.log('calls', calls);
