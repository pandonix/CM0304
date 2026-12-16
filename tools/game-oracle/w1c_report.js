// W1-C: replay every recorded text call (src/game/game-text-fixtures.js)
// and write the result per function and per context (boot, GAME:load,
// step) to copy/game-oracle/w1c/<save>/report.json.
//
//   node tools/game-oracle/w1c_report.js [save]
'use strict';
const fs = require('fs');
const path = require('path');
const F = require('../../src/game/game-text-fixtures.js');

const save = process.argv[2] || '222';
const t = Date.now();
const byCtx = {};
const r = F.replay(save, {}, (res) => {
  const c = (byCtx[res.ctx] = byCtx[res.ctx] || { calls: 0, ok: 0, funcs: {} });
  c.calls++;
  if (res.ok) c.ok++;
  c.funcs[res.func] = (c.funcs[res.func] || 0) + 1;
});
const out = {
  save, seconds: Math.round((Date.now() - t) / 1000), calls: r.calls, ok: r.ok,
  byFunc: r.byFunc, byCtx,
  failed: r.failed.map(x => ({ func: x.func, ord: x.ord, ctx: x.ctx, problems: x.problems })),
};
fs.writeFileSync(path.join(F.dirOf(save), 'report.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ calls: out.calls, ok: out.ok, failed: out.failed.length, byCtx: Object.fromEntries(
  Object.entries(byCtx).map(([k, v]) => [k, `${v.ok}/${v.calls}`])), seconds: out.seconds }));
for (const x of out.failed.slice(0, 30)) console.log(`FAIL ${x.func}#${x.ord} ${x.ctx}: ${x.problems.join('; ')}`);
