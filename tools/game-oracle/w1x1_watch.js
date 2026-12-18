#!/usr/bin/env node
// W1-X1: run one step of one save with every port registered and report
// (1) the heap blocks that differ from the original's post record and
// (2) every write into the given watch ranges, with the port call stack at
// that moment. Debug aid; heavy for big saves (heavy.sh).
// usage: node tools/game-oracle/w1x1_watch.js SAVE PRE_RECORD [ADDR:LEN ...]
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const { legSetups, STEPS_DIR } = require('./w1s_steps.js');
const T = require(path.join(SRC, 'test', 'game-trace.js'));
const GS = require(path.join(SRC, 'game', 'game-state.js'));
const { compare } = require(path.join(SRC, 'game', 'game-cmp.js'));
const hx = v => (v >>> 0).toString(16).padStart(8, '0');

const [save, preS, ...ws] = process.argv.slice(2);
const pre = +preS;
const watch = ws.map(s => { const [a, n] = s.split(':'); return [parseInt(a, 16), parseInt(n || '4', 16)]; });
const dir = path.join(STEPS_DIR, save);
const idx = GS.stepIndex(dir).records;
let post = -1;
idx.forEach((r, i) => { if (r.kind === 'post' && r.pre === pre) post = i; });
const { S, regAll } = legSetups(SRC);
let got = null, R = null;
const stack = [];
const log = [];
GS.replaySteps(dir, post, (i, st) => {
  const rec = idx[i];
  if (i === pre) {
    const esp = st.meta.esp - 4;
    const before = Object.assign({}, st, { files: new Map([...st.files].map(([k, o]) => [k, Object.assign({}, o, { data: o.data.slice() })])) });
    R = T.runtimeAt(before, esp, undefined, false);
    const teb = before.regions.teb;
    if (teb && teb.len) R.m.addSegment(teb.lo, teb.buf.slice(0, teb.len));
    const setup = S[rec.callee];
    if (setup) setup.reg(R);
    const T2 = new (R.constructor)(R.m, R.env, R.sp); regAll(T2);
    for (const [a, f] of T2.ports) if (!R.ports.has(a)) R.ports.set(a, f);
    for (const [a, f] of [...R.ports]) {
      R.ports.set(a, function (R2, ...args) {
        stack.push(hx(a) + '(' + args.slice(0, 3).map(hx).join(',') + ')');
        try { return f.call(this, R2, ...args); } finally { stack.pop(); }
      });
    }
    const m = R.m;
    for (const [nm, w] of [['w8', 1], ['w16', 2], ['w32', 4]]) {
      const o = m[nm].bind(m);
      m[nm] = (a, v) => {
        a >>>= 0;
        for (const [lo, n] of watch) if (a + w > lo && a < lo + n) log.push(`${nm} ${hx(a)}=${hx(v)} sp=${hx(R.sp)} :: ${stack.slice(-6).join(' > ')}`);
        return o(a, v);
      };
    }
    const a = setup ? setup.args(st.meta, esp, R) : st.meta.args.slice(0, 6);
    const eax = R.call(parseInt(rec.callee, 16), st.meta.ecx, ...a);
    got = GS.stateOf(R.m, R.env, before);
    console.log('eax', hx(eax), 'orig', hx(st.meta.eax || 0));
  } else if (i === post && got) {
    const r = compare(st, got, { limit: 60 });
    console.log('orig eax', hx(st.meta.eax));
    console.log(r.first.join('\n'));
    for (const l of log) console.log(l);
  }
});
