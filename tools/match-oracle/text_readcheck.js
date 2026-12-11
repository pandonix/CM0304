// P7-T3: read check, part 2, for 008ecb60 / 00969b70's builder part (part
// 1: tools/match-oracle/text_cases.py --reads, the bytes the original read
// per build). Replays every build of text_cases.js on the port
// (src/ui/text-builder.js) and reports each byte the port reads from the
// match memory that the original did not read, charged to the port's
// source line.
//
//   node tools/match-oracle/text_readcheck.js [--tb other-builder.js] [files...]
// (--tb: a changed copy of the builder, for the reverse control)
//
// Exit code 1 when any build has an extra read.
'use strict';
Error.stackTraceLimit = 30;
const path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const { Mem } = require(path.join(ROOT, 'src/core/mem.js'));
const W = require(path.join(ROOT, 'src/io/match-world.js'));
const TC = require('./text_cases.js');
const argv = process.argv.slice(2);
const tbAt = argv.indexOf('--tb');
const SRC = tbAt >= 0 ? path.resolve(argv.splice(tbAt, 2)[1]) : path.join(ROOT, 'src/ui/text-builder.js');
const TBM = require(SRC);

const st = { on: false, ok: null, extra: null };
function where() {
  for (const l of new Error().stack.split('\n').slice(3)) if (l.includes(SRC)) return l.trim().replace(ROOT + '/', '');
  return '?';
}
for (const [k, n] of [['u8', 1], ['i8', 1], ['u16', 2], ['i16', 2], ['u32', 4], ['i32', 4], ['f64', 8]]) {
  const f = Mem.prototype[k];
  if (!f) continue;
  Mem.prototype[k] = function (a) {
    if (st.on) {
      st.on = false;               // reads inside the views count once
      try {
        for (let i = 0; i < n; i++) if (!st.ok.has((a + i) >>> 0)) { st.extra.push({ at: where(), addr: a >>> 0 }); break; }
      } finally { st.on = true; }
    }
    return f.call(this, a);
  };
}

const files = TC.files(argv);
const sp = TC.specs();
let total = 0, flagged = 0, missing = 0;
const byAt = new Map();
for (const f of files) {
  const doc = W.readDoc(f);
  if (!doc.reads) { console.log(`${path.basename(f)}: no reads (run text_cases.py --reads)`); continue; }
  const R = doc.reads;
  const wrap = (part, id, go) => {
    let runs;
    if (part === 'cases') runs = R.cases[id] && R.cases[id][0];
    else if (part === 'formation') runs = R.formation && R.formation[id];
    else {
      const [kind, fl] = part.split(/ (?=\d+$)/);
      runs = (kind === 'records' ? R.runs : R.all_runs)[fl];
      runs = runs && runs[id];
    }
    if (!runs) { missing++; return go(); }
    st.ok = new Set();
    for (const [a, n] of runs) for (let k = 0; k < n; k++) st.ok.add(a + k);
    st.extra = [];
    st.on = true;
    try { return go(); } finally {
      st.on = false;
      total++;
      if (st.extra.length) {
        flagged++;
        for (const e of st.extra) {
          const x = byAt.get(e.at) || { n: 0, sample: `${path.basename(f)}#${part}:${id} ${e.addr.toString(16)}` };
          x.n++; byAt.set(e.at, x);
        }
      }
    }
  };
  const rep = TC.check(doc, { ...sp, wrap, TB: TBM });
  console.log(`${path.basename(f)}: compared ${rep.equal}/${rep.runs}`);
}
for (const [k, x] of [...byAt].sort((p, q) => q[1].n - p[1].n)) console.log(`  ${x.n}x ${k}  e.g. ${x.sample}`);
console.log(`${total} builds checked, ${flagged} with extra reads, ${missing} not sampled`);
process.exit(flagged || !total ? 1 : 0);
