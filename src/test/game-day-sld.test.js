// W2-SLD: SHORTLIST_MAN's handling of a scouted shortlist entry 00690ec0
// (src/game/game-day-sld.js; docs/game-day.md, W2-SLD) against the
// original, run with every port registered (tools/game-oracle/w2s_steps.js):
//  - the SHORTLIST L1 steps that reach it (222, 222-d226, 222-d231) give
//    0 or stop at a callee below it not ported yet (never at 00690ec0);
//  - faults planted on the paths those 0-difference steps take are
//    reported.
// Skipped without the save-derived snapshots (copy/, not in git).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const W2S = require(path.join(ROOT, 'tools', 'game-oracle', 'w2s_steps.js'));
const SLD = require('../game/game-day-sld.js');

const line = r => `${r.call}/${r.callee} @${r.n}: ${r.status} ${r.at || ''} ${r.error || r.diffs || ''}`;

test('game-day-sld.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(SLD.PORTS).filter(a => !SLD.SPEC[a]), []);
});

// the SHORTLIST steps that stopped at 00690ec0 before W2-SLD, per sample;
// none of save 222's got past it to 0 then, so the samples here are
// 222-d226 and 222-d231 (W2-VAL: the others stopped at 0067a890, W2-SHN: at 00680150; W2-CDE: 006d8760; W2-CWG: 006da2c0, 006d8e10)
const REACH = {
  '222': [476, 936, 960, 1062, 1252, 1296, 1388, 1496, 1724, 2242],
  '222-d226': [44, 60, 114, 132, 254, 734, 764, 1294, 1374, 1400, 1472, 1498, 1560, 1588, 1614, 1802, 1902, 1924, 1972,
    2204, 2282, 2300, 2402],
  '222-d231': [262, 342, 390],
};
// the ones that give 0 now (the entry dropped: 006911b9 -> 0067b830)
const OK = { '222-d226': [114], '222-d231': [342] };
const MINE = new Set(Object.keys(SLD.PORTS).map(a => (+a).toString(16).padStart(8, '0')));
const has = s => fs.existsSync(path.join(W2S.STEPS_DIR, s, 'index.json'));
const run = (save, put) => W2S.runSave(save, { only: new Set(['006a3450']),
  plant: put ? R => { for (const [a, f] of Object.entries(put)) R.ports.set(Number(a), f); } : undefined }).rows;

for (const save of Object.keys(REACH)) {
  test(`${save}: the SHORTLIST steps through 00690ec0 give 0 or stop below it at a callee not ported yet`,
    { skip: !has(save) && 'no ' + save }, () => {
      const rows = run(save).filter(r => REACH[save].includes(r.n));
      assert.strictEqual(rows.length, REACH[save].length);
      const ok = rows.filter(r => r.status === 'ok').map(r => r.n);
      assert.deepStrictEqual((OK[save] || []).filter(n => !ok.includes(n)), []);
      assert.deepStrictEqual(rows.filter(r => r.status !== 'ok'
        && !(r.status === 'stopped' && r.at !== '00690ec0' && !MINE.has(r.at))).map(line), []);
    });
}

// reverse check: the port's source with one change, loaded as a module
function variant(from, to) {
  const file = path.join(__dirname, '..', 'game', 'game-day-sld.js');
  const src = fs.readFileSync(file, 'utf8');
  assert.ok(src.includes(from), from);
  const mod = { exports: {} };
  new Function('module', 'require', src.replace(from, to)).call({}, mod, p => require(path.join(path.dirname(file), p)));
  return mod.exports.PORTS;
}

test('222-d231, 222-d226: faults planted on the path the 0-difference steps take are reported',
  { skip: !(has('222-d231') && has('222-d226')) && 'no samples' }, () => {
    const cases = [
      // 00547b90 (under 0067b830): the date's day word read from the year
      ['m.w16(u32(out + 4), m.u16(u32(x + 0x20)));', 'm.w16(u32(out + 4), m.u16(u32(x + 0x22)));'],
      // the dropped entry's person id not cleared
      ["        h('drop');\n        m.w32(u32(e + 0x14), 0xffffffff);", "        h('drop');\n        m.w32(u32(e + 0x14), 0);"],
      // the manager's flag bit (+0xa5) one too high
      ['m.w8(u32(p + 0xa5), m.u8(u32(p + 0xa5)) | 4);', 'm.w8(u32(p + 0xa5), m.u8(u32(p + 0xa5)) | 8);'],
      // (not reported, see docs/game-day.md, W2-SLD: the contract's vf 0x154
      // (0076dc20 -> 006c8910) answering 1 takes the other branch that drops
      // the entry the same way; the vf 0x1cc compare reversed makes both
      // steps stop at callees not ported yet)
    ];
    for (const [from, to] of cases) {
      const put = variant(from, to);
      const rows = [...run('222-d231', put).filter(r => OK['222-d231'].includes(r.n)),
        ...run('222-d226', put).filter(r => OK['222-d226'].includes(r.n))];
      assert.strictEqual(rows.length, 2);
      assert.ok(rows.some(r => r.status === 'diff' || r.status === 'error'), to + '\n' + rows.map(line).join('\n'));
    }
  });
