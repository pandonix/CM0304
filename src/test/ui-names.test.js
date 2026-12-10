// P3-UI3: team names. tools/match-oracle/js_worlds.js teamNames (the page's
// worlds) and record_frames.py club_names (the recordings of the original,
// and the meta js_frames.js caches from it in copy/engine-worlds/meta/)
// follow the same rules; here they are held to each other over every world
// of the index, and every world names both its teams with clean text. The
// four matches between other teams (reserves, under-20s) get the names the
// game gives such teams. Skipped when copy/ is missing.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const INDEX = path.join(ROOT, 'copy/engine-worlds/index.json');
const META = path.join(ROOT, 'copy/engine-worlds/meta');
const EXPECT = path.join(ROOT, 'copy/engine-worlds/expected-names.json');
const skip = fs.existsSync(INDEX) && fs.existsSync(META) && fs.existsSync(EXPECT) ? false : 'copy/engine-worlds/index.json, meta/ or expected-names.json missing';
// the expected display names are the game's own text, so they live under
// copy/ (expected-names.json), not in this file
const expected = () => JSON.parse(fs.readFileSync(EXPECT, 'utf8'));
const clean = t => typeof t === 'string' && t.length >= 2 && !/[\u0000-\u001f\ufffd\ue000-\uf8ff]/.test(t);

test('the phrase for another team of a club', () => {
  const JW = require('../../tools/match-oracle/js_worlds.js');
  const leeds = { name: 'Leeds United', short: 'Leeds' };
  // the language file's phrase when it is there, else the English one;
  // notes in the phrase are not shown
  const exp = expected();
  const longR = JW.teamPhrase('club', 1, 'long', leeds), shortR = JW.teamPhrase('club', 1, 'short', leeds);
  // the club's name, a space, then the reserves phrase (translated when the
  // language file has it, else the game's English key)
  assert.ok(/^Leeds United \S/.test(longR), longR);
  assert.ok(longR.endsWith(exp.reservePhrase) || /^Leeds United [A-Za-z]/.test(longR), longR);
  assert.ok(shortR.startsWith('Leeds ') && !shortR.startsWith('Leeds United') && shortR.length > 'Leeds '.length, shortR);
  assert.strictEqual(JW.teamPhrase('club', 16, 'short', leeds), 'Leeds 2');
  assert.strictEqual(JW.teamPhrase('club', 15, 'long', leeds), 'Leeds II', 'kind 15 uses the short name in its long form');
});

test('worlds and the Python meta name the teams alike; every world names both teams', { skip, timeout: 300000 }, () => {
  const JW = require('../../tools/match-oracle/js_worlds.js');
  const idx = JSON.parse(fs.readFileSync(INDEX, 'utf8'));
  const bad = [], unnamed = [], kinds = {};
  for (const e of idx.matches) {
    const uids = [e.home.id, e.away.id];
    for (const side of [e.home, e.away]) if (!clean(side.name) || !clean(side.short)) unnamed.push(`${e.name} ${side.id}`);
    const metaFile = path.join(META, `${e.save}-${e.archive}.json`);
    if (!fs.existsSync(metaFile)) { bad.push(`${e.name}: no meta`); continue; }
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    const pkm = path.join('copy/replay', e.save, 'members', `match_${e.archive}.pkm`);
    const tn = JW.teamNames(fs.existsSync(path.join(ROOT, pkm)) ? pkm : path.join('copy/replay', e.save, `match_${e.archive}.pkm`), uids);
    kinds[tn.kind] = (kinds[tn.kind] || 0) + 1;
    for (const u of uids) {
      const js = tn.names[u] ? [tn.names[u].name, tn.names[u].short] : null;
      const py = meta.clubs[String(u)] ? [meta.clubs[String(u)].name, meta.clubs[String(u)].short] : null;
      const shown = u === e.home.id ? [e.home.name, e.home.short] : [e.away.name, e.away.short];
      if (JSON.stringify(js) !== JSON.stringify(py)) bad.push(`${e.name} ${u}: js ${JSON.stringify(js)}, python ${JSON.stringify(py)}`);
      if (JSON.stringify(js) !== JSON.stringify(shown)) bad.push(`${e.name} ${u}: js ${JSON.stringify(js)}, index ${JSON.stringify(shown)}`);
    }
  }
  assert.deepStrictEqual(bad, []);
  assert.deepStrictEqual(unnamed, []);
  assert.strictEqual(kinds.teams, 4, JSON.stringify(kinds));
  const byName = Object.fromEntries(idx.matches.map(e => [e.name, [e.home.name, e.away.name]]));
  for (const [name, teams] of Object.entries(expected().teams)) assert.deepStrictEqual(byName[name], teams, name);
});
