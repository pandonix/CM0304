// P7-W: the port's MATCH::pack (src/io/pack.js) gives real and composed
// archives back byte for byte after the port's unpack. The original does
// the same in Unicorn (compose_check.py roundtrip), so each archive is the
// original's own pack of the MATCH it describes. Archives come from copy/
// (save-derived, never in git); without them the test is skipped.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '../..');
const RT = require(path.join(ROOT, 'tools/match-oracle/pack_roundtrip.js'));

const dirs = ['copy/replay/222/members', 'copy/replay/111/members'].map(d => path.join(ROOT, d)).filter(d => fs.existsSync(d));
const composed = fs.existsSync(path.join(ROOT, 'copy/new-matches'))
  ? fs.readdirSync(path.join(ROOT, 'copy/new-matches')).filter(d => /^new-\d+$/.test(d))
    .map(d => path.join(ROOT, 'copy/new-matches', d, 'members')).filter(d => fs.existsSync(d)) : [];

function archives(d, every = 1) {
  return fs.readdirSync(d).filter(f => /^match_\d+\.pkm$/.test(f)).sort().filter((_, k) => k % every === 0)
    .map(f => path.join(d, f));
}

test('pack: real archives back byte for byte', { skip: dirs.length ? false : 'no archives under copy/replay' }, () => {
  let n = 0;
  for (const d of dirs) for (const f of archives(d, 3)) {
    const r = RT.roundtrip(new Uint8Array(fs.readFileSync(f)));
    assert.ok(r.ok, `${f}: differs at ${r.first}`);
    n++;
  }
  assert.ok(n > 20);
});

test('pack: composed archives back byte for byte', { skip: composed.length ? false : 'no composed archives' }, () => {
  for (const d of composed) for (const f of archives(d)) {
    const r = RT.roundtrip(new Uint8Array(fs.readFileSync(f)));
    assert.ok(r.ok, `${f}: differs at ${r.first}`);
  }
});

test('pack: a changed MATCH field shows in the file (negative control)', { skip: dirs.length ? false : 'no archives' }, () => {
  const f = archives(dirs[0])[0];
  const r = RT.roundtrip(new Uint8Array(fs.readFileSync(f)), true);
  assert.ok(!r.ok);
});
