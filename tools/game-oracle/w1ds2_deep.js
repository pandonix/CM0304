#!/usr/bin/env node
// W1-DS2: the dead stack below each load step's entry esp in the whole load
// (src/test/game-load-whole.js). At every step's pre and post check it
// compares our stack below R.sp with the record's and prints how many
// bytes differ (and the first ranges), so the first place where our
// residue departs from the original's is named.
//
//   node --max-old-space-size=3000 tools/game-oracle/w1ds2_deep.js [--save 222]
//        [--depth 0x3000] [--at KEY] [--restore lo:hi] [--track a,b,..] [--splice KEY]
// --at KEY: print the differing ranges in full at that step's pre;
// --restore lo:hi (with --at): before the step runs, copy the record's
//   bytes [lo, hi) into ours (an experiment: does the step then match?);
// --track: at every check, the original's and our byte at these addresses.
// --watch FN --off lo:hi (with --at): from that step on, at each entry of
//   the port FN, our bytes at entry esp + [lo, hi) (as w1ds_origin.py
//   prints the original's for the same step).
// --seq FNS (with --at): from that step on, every entry of these ports in
//   order (number, port, entry esp, return address), as w1ds2_seq.py.
// --who-from KEY: start --who's tracking at that step's pre (default --at).
// --who (with --watch or --fwrite): with each byte, the port that last wrote it since
//   the step began and that port's callers (w1ds_js.js --chain).
// --files: at every post check, the offsets where a file in the overlay
//   differs from the record's (offset, original byte, ours).
// --fwrite (with --at): from that step on, every fwrite: buffer address,
//   size, file position, its offset from R.sp and the port chain (who
//   writes a file from a stack buffer).
// Prints addresses and counts only; no save data is written to files.
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const W = require(path.join(ROOT, 'src', 'test', 'game-load-whole.js'));
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const hx = v => (v >>> 0).toString(16).padStart(8, '0');
const depth = parseInt(opt('--depth', '0x3000'), 16);
const at = opt('--at', null);
const restore = opt('--restore', null);
const seq = (opt('--seq', '') || '').split(',').filter(Boolean).map(x => parseInt(x, 16));
const watch = opt('--watch', null) && parseInt(opt('--watch'), 16);
const [wlo, whi] = opt('--off', '-0x18:-0x14').split(':').map(x => (x[0] === '-' ? -parseInt(x.slice(1), 16) : parseInt(x, 16)));
const whoFrom = opt('--who-from', at);
const who = new Map(), cur = [];
let whoOn = false;
const track = (opt('--track', '') || '').split(',').filter(Boolean).map(x => parseInt(x, 16));

function ranges(st, m, lo, hi) {
  const sg = st.regions.stack, out = [];
  let cur = null, n = 0;
  for (let a = lo; a < hi; a++) {
    if (a < sg.lo) continue;
    if (m.u8(a) !== sg.buf[a - sg.lo]) {
      n++;
      if (cur && cur[1] === a) cur[1] = a + 1; else { cur = [a, a + 1]; out.push(cur); }
    }
  }
  return { n, out };
}
const res = W.run({
  save: opt('--save', '222'), splice: (opt('--splice', '') || '').split(',').filter(Boolean),
  src: path.join(ROOT, 'src'), json: null,
  onCheck(when, s, R, st) {
    const sp = R.sp >>> 0;
    const r = ranges(st, R.m, sp - depth, sp);
    const sg = st.regions.stack;
    const tr = track.map(a => `${hx(a)}=${sg.buf[a - sg.lo].toString(16).padStart(2, '0')}/${R.m.u8(a).toString(16).padStart(2, '0')}`);
    console.log(`${s.key}\t${when}\tsp ${hx(sp)}\tdead-differ ${r.n} in ${r.out.length} ranges`
      + (r.out.length ? ` lowest ${hx(r.out[0][0])} highest ${hx(r.out[r.out.length - 1][1])}` : '') + (tr.length ? '\t' + tr.join(' ') : ''));
    if (when === 'post' && argv.includes('--files')) {
      for (const [k, a] of st.vfs.overlay) {
        const b = R.env.vfs.overlay.get(k);
        if (!b) { console.log(`  file only in the original: ${k}`); continue; }
        const offs = [];
        for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) offs.push(`+${i.toString(16)}:${(a[i] ?? -1).toString(16)}/${(b[i] ?? -1).toString(16)}`);
        if (offs.length) console.log(`  file ${k} differs at ${offs.length}: ${offs.slice(0, 16).join(' ')}`);
      }
    }
    if (argv.includes('--who') && !whoOn && when === 'pre' && s.key === whoFrom) {
        whoOn = true;
        const m = R.m;
        // the stack only (0x30000000 up, as the snapshots' stack region)
        const mark = (a, n) => {
          a >>>= 0;
          if (a < 0x30000000 || a >= 0x30800000) return;
          const c = cur.map(hx).join('>');
          for (let i = 0; i < n; i++) who.set((a + i) >>> 0, c);
        };
        for (const [k, n] of [['w8', 1], ['w16', 2], ['w32', 4]]) { const f = m[k].bind(m); m[k] = (a, v) => { mark(a, n); return f(a, v); }; }
        { const f = m.fill.bind(m); m.fill = (a, n, v) => { if (n < 0x10000) mark(a, n); return f(a, n, v); }; }
        { const f = m.copy.bind(m); m.copy = (d, s2, n) => { if (n < 0x10000) mark(d, n); return f(d, s2, n); }; }
        { const f = m.write.bind(m); m.write = (a, b) => { if (b.length < 0x10000) mark(a, b.length); return f(a, b); }; }
        for (const [a, f] of [...R.ports]) {
          R.ports.set(a, function (R2, ...x) { cur.push(a); try { return f.call(this, R2, ...x); } finally { cur.pop(); } });
        }
      }
    if (when === 'pre' && s.key === at) {
      for (const [a, b] of r.out) console.log(`  ${hx(a)}..${hx(b)} (${b - a}) off ${(a - sp) | 0}`);
      if (argv.includes('--fwrite')) {
        const env = R.env, fw = env.fwrite.bind(env), chain = [];
        for (const [a, f] of [...R.ports]) {
          R.ports.set(a, function (R2, ...x) { chain.push(a); try { return f.call(this, R2, ...x); } finally { chain.pop(); } });
        }
        env.fwrite = (buf, size, count, f) => {
          const o = env.files.get(f);
          console.log(`  fwrite ${hx(buf)} ${size}x${count} pos ${o ? o.pos : '-'} sp ${hx(R.sp)} off ${(buf - R.sp) | 0} chain ${chain.map(hx).join('>')}`);
          if (who.size) {
            const cd = [];
            for (let i = 0; i < size * count && cd.length < 12; i++) if (R.m.u8(buf + i) === 0xcd) cd.push(`+${i.toString(16)}@${who.get((buf + i) >>> 0) || 0}`);
            if (cd.length) console.log(`    cd bytes: ${cd.join(' ')}`);
          }
          return fw(buf, size, count, f);
        };
      }
      let sn = 0;
      for (const fa of seq) {
        const f = R.ports.get(fa);
        R.ports.set(fa, function (R2, ...x) {
          sn++;
          console.log(`  seq ${sn} ${hx(fa)} ${hx(R2.sp)} ret ${hx(R2.m.u32(R2.sp))}`);
          return f.call(this, R2, ...x);
        });
      }
      if (watch) {
        const f = R.ports.get(watch);
        let n = 0;
        R.ports.set(watch, function (R2, ...x) {
          n++;
          const e = R2.sp >>> 0, cells = [];
          if (argv.includes('--cd-only')) {
            // only the 0xcd bytes, grouped by their last writer
            const g = new Map();
            for (let i = wlo; i < whi; i++) {
              if (R2.m.u8(e + i) !== 0xcd) continue;
              const w = who.get((e + i) >>> 0) || '0';
              if (!g.has(w)) g.set(w, []);
              g.get(w).push(i);
            }
            for (const [w, l] of g) console.log(`  watch ${n} ${hx(e)} cd x${l.length} from ${l[0]} to ${l[l.length - 1]} by ${w}`);
            return f.call(this, R2, ...x);
          }
          for (let i = wlo; i < whi; i++) cells.push(`${i < 0 ? '-0x' + (-i).toString(16) : '0x' + i.toString(16)}=${R2.m.u8(e + i).toString(16).padStart(2, '0')}`
            + (who.size ? '@' + (who.get((e + i) >>> 0) || 0) : ''));
          const rg = R2.regs ? Object.entries(R2.regs).map(([k, v]) => `${k}=${v === undefined || v === null ? '-' : hx(v)}`).join(' ') : '';
          console.log(`  watch ${n} ${hx(e)} ${cells.join(' ')} regs ${rg}`);
          const r = f.call(this, R2, ...x);
          if (argv.includes('--after')) {
            const c2 = [];
            for (let i = wlo; i < whi; i++) c2.push(R2.m.u8(e + i).toString(16).padStart(2, '0'));
            console.log(`  after ${n} ${hx(e)} ${c2.join(' ')}`);
          }
          return r;
        });
      }
      if (restore) {
        const [lo, hi] = restore.split(':').map(x => parseInt(x, 16));
        for (let a = lo; a < hi; a++) R.m.w8(a, sg.buf[a - sg.lo]);
        console.log(`  restored ${hx(lo)}..${hx(hi)} from the record`);
      }
    }
  },
});
const brief = { status: res.status, diffs: res.diffs, ms: res.ms, error: res.error,
  bad: res.steps.filter(x => x.pre.bad.length || (x.post && x.post.bad.length)).map(x => x.key).slice(0, 3) };
console.log(JSON.stringify(brief));
