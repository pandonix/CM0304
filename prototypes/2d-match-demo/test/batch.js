// 批量模拟比赛，输出统计，用于校准引擎
const { simulateMatch } = require('../src/engine.js');
const T = require('../src/teams.js');
const N = +(process.argv[2] || 200);
const t0 = Date.now();
let g = [0, 0], sh = [0, 0], sot = [0, 0], cor = [0, 0], fo = [0, 0], yc = 0, rc = 0, poss0 = 0, pa = 0, pc = 0, off = 0;
const dist = {};
const evTypes = {};
let goalsByType = { header: 0, pen: 0, fk: 0, long: 0, other: 0 }; let cr = 0, subs = 0; const wx = {};
for (let i = 0; i < N; i++) {
  const r = simulateMatch(T.arsenal, T.chelsea, 1000 + i);
  for (let t = 0; t < 2; t++) {
    g[t] += r.score[t]; sh[t] += r.stats[t].sh; sot[t] += r.stats[t].sot; cor[t] += r.stats[t].cor; fo[t] += r.stats[t].fo;
    cr += r.stats[t].cr; yc += r.stats[t].yc; rc += r.stats[t].rc; pa += r.stats[t].pa; pc += r.stats[t].pc; off += r.stats[t].off;
  }
  poss0 += r.poss()[0]; subs += r.subsUsed[0] + r.subsUsed[1]; wx[r.weatherName] = (wx[r.weatherName] || 0) + 1;
  const k = r.score.join('-');
  dist[k] = (dist[k] || 0) + 1;
  for (let j = 0; j < r.events.length; j++) {
    const e = r.events[j];
    evTypes[e.type] = (evTypes[e.type] || 0) + 1;
    if (e.type === 'goal') {
      // 找进球前最近的射门事件
      for (let k2 = j - 1; k2 >= 0; k2--) {
        const s = r.events[k2];
        if (s.type === 'shot' || s.type === 'pen') {
          if (s.type === 'pen') goalsByType.pen++;
          else if (s.text.includes('头球')) goalsByType.header++;
          else if (s.text.includes('任意球')) goalsByType.fk++;
          else if (s.text.includes('远射')) goalsByType.long++;
          else goalsByType.other++;
          break;
        }
      }
    }
  }
  if (i === 0) console.log('frames', r.frames.length, 'events', r.events.length, 'endClock', r.clocks[r.clocks.length - 1]);
}
const f = (x) => (x / N).toFixed(2);
console.log(`matches ${N} in ${(Date.now() - t0) / 1000}s (${((Date.now() - t0) / N).toFixed(0)} ms/match)`);
console.log(`goals/match ${((g[0] + g[1]) / N).toFixed(2)}  home ${f(g[0])} away ${f(g[1])}`);
console.log(`shots ${f(sh[0])} / ${f(sh[1])}   on target ${f(sot[0])} / ${f(sot[1])}   conv ${((g[0] + g[1]) / (sh[0] + sh[1]) * 100).toFixed(1)}%`);
console.log(`corners ${f(cor[0])} / ${f(cor[1])}  fouls ${f(fo[0])} / ${f(fo[1])}  yellows ${f(yc)} reds ${f(rc)} offsides ${f(off)}`);
console.log(`poss home ${(poss0 / N * 100).toFixed(1)}%  pass acc ${(pc / pa * 100).toFixed(1)}%  passes/match ${(pa / N).toFixed(0)}`);
const top = Object.entries(dist).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k}:${(v / N * 100).toFixed(0)}%`);
console.log('scorelines', top.join(' '));
console.log('goal types', JSON.stringify(goalsByType)); console.log(`crosses/match ${(cr / N).toFixed(1)}  subs/match ${(subs / N).toFixed(1)}  weather ${JSON.stringify(wx)}`);
console.log('events', JSON.stringify(evTypes));
