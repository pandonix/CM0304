// P3-UI1: the frames the JS engine makes (src/io/frames.js, through
// tools/match-oracle/js_frames.js) equal the recording of the original
// engine (tools/match-oracle/record_frames.py) for a whole match: 222/1051,
// the kick-off built by the port from the .pkm (stage B, the path the
// page's engine driver plays), every field of every tick, the end-of-match
// checks included. About 25 s. Skipped when copy/ is missing.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const DIR = path.join(ROOT, 'copy/wholejs/222-1051-auto');
const REC = path.join(ROOT, 'copy/match-frames/222-1051.js');
const need = [path.join(DIR, 'pre.json.gz'), REC, path.join(ROOT, 'copy/fixtures/match/image-4.1.5.bin'),
  path.join(ROOT, 'copy/CM0304-MC/data/match events/events.cfg')];
const missing = need.filter(f => !fs.existsSync(f));
const meta = path.join(ROOT, 'copy/engine-worlds/meta/222-1051.json');
const python = path.join(ROOT, 'copy/venv-oracle/bin/python');
const skip = missing.length ? `missing ${missing.map(f => path.relative(ROOT, f)).join(', ')}`
  : !fs.existsSync(meta) && !fs.existsSync(python) ? 'no names cache and no copy/venv-oracle' : false;

test('the JS engine\'s frames of 222/1051 equal the original\'s recording, every field and tick', { skip, timeout: 300000 }, () => {
  const J = require('../../tools/match-oracle/js_frames.js');
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cm-frames-')), '222-1051.js');
  try {
    const { doc, status } = J.main([DIR, '--pkm', '--out', out, '--quiet']);
    assert.strictEqual(status, 'ok');
    const want = J.readRecording(REC);
    const cmp = J.compareRecordings(doc, want);
    const bad = Object.entries(cmp).filter(([, v]) => v.equal !== true).map(([k, v]) => `${k}: ${JSON.stringify(v)}`);
    assert.deepStrictEqual(bad, []);
    assert.strictEqual(doc.frames.length, 35821);
    assert.strictEqual(doc.saveCheck.summary, 'pack runs 0, field diffs 0');
  } finally {
    fs.rmSync(path.dirname(out), { recursive: true, force: true });
  }
});
