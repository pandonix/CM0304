// 批量模拟比赛，输出统计并对照参考区间，用于校准引擎
// 用法：node test/batch.js [场数=200] [主队=arsenal] [客队=chelsea] [--demo]
//   默认使用原版数据 src/teams.orig.js（由 tools/export_demo_teams.py 生成，不入库）；
//   没有该文件或加 --demo 时使用演示数据 src/teams.js。
const path = require('path');
const fs = require('fs');
const os = require('os');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith('--')));
const pos = argv.filter((a) => !a.startsWith('--'));
const N = +(pos[0] || 200);
const HOME = pos[1] || 'arsenal', AWAY = pos[2] || 'chelsea';
const origPath = path.join(__dirname, '../src/teams.orig.js');
const teamsPath = !flags.has('--demo') && fs.existsSync(origPath) ? origPath : path.join(__dirname, '../src/teams.js');

// 参考区间：2003/04 英超赛季的大致场均水平（双方合计，进球类型为占比）。
// 是近似目标，不是原版引擎的实测值；拿到原版比赛统计后应替换。
const TARGET = {
  'goals/match': [2.4, 3.0],
  'shots/match': [22, 30],
  'on target %': [40, 52],
  'conversion %': [9, 12.5],
  'corners/match': [9.5, 13],
  'fouls/match': [22, 30],
  'yellows/match': [2.6, 3.8],
  'reds/match': [0.08, 0.22],
  'offsides/match': [4.5, 8],
  'pens/match': [0.15, 0.35],
  'header goals %': [15, 25],
  'outside-box goals %': [10, 20],
  'direct FK goals %': [2, 6],
  'pen goals %': [5, 12],
  'pass acc %': [70, 82],
};

function runChunk({ seeds, teamsPath, home, away }) {
  const { simulateMatch } = require('../src/engine.js');
  const T = require(teamsPath);
  const acc = { n: 0, g: [0, 0], sh: [0, 0], sot: [0, 0], cor: [0, 0], fo: [0, 0], yc: 0, rc: 0, off: 0, pa: [0, 0], pc: [0, 0], cr: 0, xg: [0, 0], poss0: 0, subs: 0,
    w: 0, d: 0, l: 0, dist: {}, by: { open: [0, 0], out: [0, 0], head: [0, 0], pen: [0, 0], fk: [0, 0] }, scorers: {} };
  for (const seed of seeds) {
    const r = simulateMatch(T[home], T[away], seed);
    acc.n++;
    for (let t = 0; t < 2; t++) {
      const s = r.stats[t];
      acc.g[t] += r.score[t]; acc.sh[t] += s.sh; acc.sot[t] += s.sot; acc.cor[t] += s.cor; acc.fo[t] += s.fo; acc.xg[t] += s.xg;
      acc.yc += s.yc; acc.rc += s.rc; acc.off += s.off; acc.pa[t] += s.pa; acc.pc[t] += s.pc; acc.cr += s.cr;
      for (const k in s.by) { acc.by[k][0] += s.by[k][0]; acc.by[k][1] += s.by[k][1]; }
    }
    const [h, a] = r.score;
    if (h > a) acc.w++; else if (h === a) acc.d++; else acc.l++;
    const key = `${h}-${a}`; acc.dist[key] = (acc.dist[key] || 0) + 1;
    acc.poss0 += r.poss()[0]; acc.subs += r.subsUsed[0] + r.subsUsed[1];
    for (const e of r.events) if (e.type === 'goal' && e.pid >= 0) { const nm = r.nameOf(e.pid); acc.scorers[nm] = (acc.scorers[nm] || 0) + 1; }
  }
  return acc;
}

function merge(a, b) {
  if (!a) return b;
  for (const k of Object.keys(a)) {
    if (typeof a[k] === 'number') a[k] += b[k];
    else if (Array.isArray(a[k])) a[k] = a[k].map((v, i) => v + b[k][i]);
    else if (k === 'by') for (const t in a.by) a.by[t] = a.by[t].map((v, i) => v + b.by[t][i]);
    else for (const kk in b[k]) a[k][kk] = (a[k][kk] || 0) + b[k][kk];
  }
  return a;
}

if (isMainThread) {
  const T = require(teamsPath);
  for (const k of [HOME, AWAY]) if (!T[k]) { console.error(`unknown team "${k}"; available: ${Object.keys(T).join(', ')}`); process.exit(1); }
}
if (!isMainThread) {
  parentPort.postMessage(runChunk(workerData));
} else {
  const t0 = Date.now();
  const nW = Math.max(1, Math.min(os.cpus().length - 1, 8, N));
  const seeds = Array.from({ length: N }, (_, i) => 1000 + i);
  const chunks = Array.from({ length: nW }, (_, w) => seeds.filter((_, i) => i % nW === w));
  Promise.all(chunks.map((c) => new Promise((res, rej) => {
    const wk = new Worker(__filename, { workerData: { seeds: c, teamsPath, home: HOME, away: AWAY } });
    wk.on('message', res); wk.on('error', rej);
  }))).then((parts) => {
    const A = parts.reduce(merge, null);
    const n = A.n, G = A.g[0] + A.g[1], SH = A.sh[0] + A.sh[1];
    const f = (x) => (x / n).toFixed(2);
    const pct = (x, y) => (y ? (x / y) * 100 : 0);
    console.log(`data ${path.basename(teamsPath)}  ${HOME} vs ${AWAY}  ${n} matches in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    console.log(`result  home ${pct(A.w, n).toFixed(0)}%  draw ${pct(A.d, n).toFixed(0)}%  away ${pct(A.l, n).toFixed(0)}%   goals ${f(A.g[0])} - ${f(A.g[1])}   xG ${f(A.xg[0])} - ${f(A.xg[1])}`);
    console.log(`shots ${f(A.sh[0])} / ${f(A.sh[1])}   on target ${f(A.sot[0])} / ${f(A.sot[1])}   corners ${f(A.cor[0])} / ${f(A.cor[1])}   fouls ${f(A.fo[0])} / ${f(A.fo[1])}`);
    console.log(`poss home ${pct(A.poss0, n).toFixed(1)}%  pass acc ${pct(A.pc[0], A.pa[0]).toFixed(1)}% / ${pct(A.pc[1], A.pa[1]).toFixed(1)}%  passes/match ${((A.pa[0] + A.pa[1]) / n).toFixed(0)}  crosses/match ${(A.cr / n).toFixed(1)}  subs/match ${(A.subs / n).toFixed(1)}`);
    const by = A.by, bt = (k) => `${k} ${(by[k][0] / n).toFixed(2)} shots → ${(by[k][1] / n).toFixed(2)} goals (${pct(by[k][1], by[k][0]).toFixed(0)}%)`;
    console.log('by type  ' + ['open', 'out', 'head', 'fk', 'pen'].map(bt).join(' | '));
    const top = Object.entries(A.dist).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k}:${pct(v, n).toFixed(0)}%`);
    console.log('scorelines ' + top.join(' '));
    console.log('top scorers ' + Object.entries(A.scorers).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${v}`).join(', '));
    const val = {
      'goals/match': G / n, 'shots/match': SH / n, 'on target %': pct(A.sot[0] + A.sot[1], SH), 'conversion %': pct(G, SH),
      'corners/match': (A.cor[0] + A.cor[1]) / n, 'fouls/match': (A.fo[0] + A.fo[1]) / n, 'yellows/match': A.yc / n, 'reds/match': A.rc / n,
      'offsides/match': A.off / n, 'pens/match': by.pen[0] / n, 'header goals %': pct(by.head[1], G), 'outside-box goals %': pct(by.out[1], G),
      'direct FK goals %': pct(by.fk[1], G), 'pen goals %': pct(by.pen[1], G), 'pass acc %': pct(A.pc[0] + A.pc[1], A.pa[0] + A.pa[1]),
    };
    let bad = 0;
    console.log('\nmetric                 value   target');
    for (const [k, [lo, hi]] of Object.entries(TARGET)) {
      const v = val[k], ok = v >= lo && v <= hi;
      if (!ok) bad++;
      console.log(`${ok ? ' ok ' : 'MISS'}  ${k.padEnd(20)} ${v.toFixed(2).padStart(6)}   ${lo}–${hi}`);
    }
    console.log(`${Object.keys(TARGET).length - bad}/${Object.keys(TARGET).length} metrics in range`);
  });
}
