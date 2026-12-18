// W1-N1: the whole load (GAME:load 0043bb30 and every step under it) as our
// port, from the first step record to the loaded game, 0 differences
// (src/test/game-load-whole.js; docs/game-heap.md 41).
//
// No step is spliced from its snapshots (SPLICE is empty since W1-DS2:
// the dead stack the rule-group load step 0043c385/007b0e80#1 reads is
// now our ports' own, docs/game-heap.md 42). The option stays for
// locating a new difference; the test prints what it splices.
//
// Heavy (about a minute, under 3 GB): runs in a child process with the node
// heap capped; skipped without the step snapshots (copy/, not in git).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const SAVE = '222';
const SPLICE = [];
const has = fs.existsSync(path.join(ROOT, 'copy', 'game-oracle', 'steps', SAVE, 'index.json'));

test('whole load: 0043bb30 as our port, 0 differences against the loaded game', { skip: !has && 'no step snapshots' }, () => {
  const json = path.join(ROOT, 'copy', 'game-oracle', 'w1n', `whole-${SAVE}.json`);
  const p = spawnSync(process.execPath, ['--max-old-space-size=3000', path.join(__dirname, 'game-load-whole.js'),
    '--save', SAVE].concat(SPLICE.length ? ['--splice', SPLICE.join(',')] : [], ['--json', json]), { encoding: 'utf8', maxBuffer: 64 << 20 });
  assert.strictEqual(p.status, 0, p.stderr.slice(-2000));
  const out = JSON.parse(fs.readFileSync(json, 'utf8'));
  console.log(`# spliced from snapshots: ${out.spliced.join(', ') || 'none'}`);
  console.log(`# ${out.status}: ${out.diffs} differences, ${out.steps_seen}/${out.steps_total} steps, `
    + `${out.passes.length} calls, ${out.ms} ms, rss ${out.rss_mb} MB`);
  assert.strictEqual(out.status, 'ok', JSON.stringify(out.error || out.end || out, null, 1).slice(0, 3000));
  assert.strictEqual(out.diffs, 0);
  assert.strictEqual(out.steps_seen, out.steps_total, 'every step of 0043bb30 recognised');
  assert.deepStrictEqual(out.passes.map(x => x.al !== 0), [true, false]);
  // the code between the steps reached every step's pre record unchanged
  const bad = out.steps.filter(s => s.pre.bad.length || (s.post && s.post.bad.length));
  assert.deepStrictEqual(bad.map(s => s.key), []);
});
