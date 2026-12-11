// P7-Q: which blocks of src/core/quick-result.js the whole-run cases reach.
// Runs every copy/quick/<key> through src/io/quick-run.js compareQuick under
// V8's precise block coverage and prints the blocks never entered, by line,
// with the function they sit in. Also prints the cases that differ.
//
//   node tools/match-oracle/quick_cover.js [key-prefix]
'use strict';
const inspector = require('inspector');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const DIR = path.join(ROOT, 'copy', 'quick');
const FILE = path.join(ROOT, 'src', 'core', 'quick-result.js');

const session = new inspector.Session();
session.connect();
const post = (m, p) => new Promise((res, rej) => session.post(m, p || {}, (e, r) => (e ? rej(e) : res(r))));

(async () => {
  await post('Profiler.enable');
  await post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
  const MW = require(path.join(ROOT, 'src/io/match-world.js'));
  const QRun = require(path.join(ROOT, 'src/io/quick-run.js'));
  const pre = process.argv[2] || '';
  const keys = fs.readdirSync(DIR).filter(k => k.startsWith(pre) && fs.existsSync(path.join(DIR, k, 'orig.json.gz'))).sort();
  let bad = 0;
  for (const k of keys) {
    const r = QRun.compareQuick(MW.readDoc(path.join(DIR, k, 'kick.json.gz')), MW.readDoc(path.join(DIR, k, 'orig.json.gz')), { cap: 3 });
    if (!r.ok) { bad++; console.log('DIFF', k, (r.error || '').slice(0, 200), JSON.stringify(r.stages).slice(0, 300), r.resultDiff || ''); }
  }
  const { result } = await post('Profiler.takePreciseCoverage');
  const src = fs.readFileSync(FILE, 'utf8');
  const lineOf = off => src.slice(0, off).split('\n').length;
  const cov = result.find(s => s.url.endsWith('src/core/quick-result.js'));
  const out = [];
  for (const fn of cov.functions) {
    for (const r of fn.ranges) {
      if (r.count !== 0) continue;
      const a = lineOf(r.startOffset), b = lineOf(r.endOffset);
      out.push([a, b, fn.functionName || '(anon)', src.slice(r.startOffset, Math.min(r.endOffset, r.startOffset + 70)).replace(/\s+/g, ' ')]);
    }
  }
  out.sort((x, y) => x[0] - y[0]);
  for (const [a, b, f, s] of out) console.log(`${a}-${b}\t${f}\t${s}`);
  console.log(`${keys.length} cases, ${bad} differ, ${out.length} blocks never entered`);
})();
