'use strict';
// P7-T2 / P7-T3: the text builder (008ecb60, with the STRING markup pass
// 0097c730 it runs on each line) and the formation text (00969b70) against
// the original run in Unicorn, the oracle output and the game's text kept
// under copy/:
//  - at kick-off memory on every recorded event of real matches
//    (tools/match-oracle/text_whole.py --text-only);
//  - on the hand-made cases, the match's records with each report flag,
//    and every variant of every event (tools/match-oracle/text_cases.py,
//    our texts in groups_text.py; team names from the save's database).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const DIR = path.join(ROOT, 'copy/wholejs-text');
const runs = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter(d => fs.existsSync(path.join(DIR, d, 'text-kick.json.gz'))) : [];

for (const d of runs) {
  test(`008ecb60 / 00969b70 at kick-off: ${d}`, () => {
    const TW = require(path.join(ROOT, 'tools/match-oracle/text_whole.js'));
    const r = TW.kick(path.join(DIR, d));
    const t = r.text;
    assert.ok(t.records > 0, 'no record compared');
    assert.strictEqual(t.returned_differs, 0);
    assert.strictEqual(t.records_equal, t.records, JSON.stringify(t.examples.slice(0, 2)));
    assert.strictEqual(t.lines_equal, t.original_lines);
    if (r.formation && r.formation.runs) assert.strictEqual(r.formation.equal, r.formation.runs, JSON.stringify(r.formation.examples));
  });
}

const TC_DIR = path.join(ROOT, 'copy/p7t3/cases');
const caseRuns = fs.existsSync(TC_DIR) ? fs.readdirSync(TC_DIR).filter(f => f.endsWith('.json.gz')) : [];
let tcSpecs = null;
for (const f of caseRuns) {
  test(`008ecb60 / 00969b70 cases: ${f}`, () => {
    const TC = require(path.join(ROOT, 'tools/match-oracle/text_cases.js'));
    const W = require(path.join(ROOT, 'src/io/match-world.js'));
    tcSpecs = tcSpecs || TC.specs();
    const r = TC.check(W.readDoc(path.join(TC_DIR, f)), tcSpecs);
    assert.ok(r.runs > 0, 'nothing compared');
    assert.strictEqual(r.equal, r.runs, JSON.stringify(r.first).slice(0, 600));
  });
}

test('text-builder: no oracle runs under copy/ (skipped)', { skip: runs.length + caseRuns.length > 0 }, () => {});

// A page world (new-match.js buildDoc: two archives composed, unpack.js
// handles at +0x788) names every person as the original's own kick-off of
// the same match does (P6-N1 new-8, a Serie A derby: copy/wholejs).
const NEW8 = path.join(ROOT, 'copy/new-matches/new-8/meta.json');
const POOL = path.join(ROOT, 'copy/ui-build/play-pool.js');
test('personNames: a composed page world (database handles at +0x788) gives the original\'s names (new-8)',
  { skip: fs.existsSync(NEW8) && fs.existsSync(POOL) ? false : 'copy/new-matches/new-8 or the play pool missing' }, () => {
    const zlib = require('node:zlib');
    const W = require(path.join(ROOT, 'src/io/match-world.js'));
    const NM = require(path.join(ROOT, 'src/io/new-match.js'));
    const EW = require(path.join(ROOT, 'src/io/engine-world.js'));
    const TB = require(path.join(ROOT, 'src/ui/text-builder.js'));
    const text = fs.readFileSync(POOL, 'utf8');
    const P = JSON.parse(text.slice(text.indexOf('window.CM_PLAY_POOL = ') + 22).replace(/;\s*$/, ''));
    const gunzip = s => new Uint8Array(zlib.gunzipSync(Buffer.from(s, 'base64')));
    const mt = JSON.parse(fs.readFileSync(NEW8, 'utf8'));
    const run = path.join(ROOT, 'copy/wholejs', `new-8-${mt.id}-on`);
    const pre = W.readDoc(path.join(run, 'pre.json.gz'));
    const arc = a => new Uint8Array(fs.readFileSync(path.join(ROOT, mt.sourceMembers, `match_${a}.pkm`)));
    const doc = NM.buildDoc({ base: P.base, v: arc(mt.sources.home.archive), w: arc(mt.sources.away.archive),
      bSide: mt.sources.away.side, ctx: mt.ctx, seeds: mt.seeds, human: null,
      kits: pre.club_kits, database: W.saveDatabase(pre) }, gunzip).doc;
    const { m, match } = EW.fromDoc(doc, x => x);
    const A = W.loadWorld(W.readDoc(path.join(run, 'snap.json.gz')));
    assert.ok(m.handles, 'the page world has its handle segment');
    let n = 0;
    for (const s of [0, 1]) {
      const ta = A.m.u32(A.match + 0x88 + 4 * s), tp = m.u32(match + 0x88 + 4 * s);
      for (let k = 0; k < 23; k++) {
        const pa = A.m.u32(ta + 0x44c + 4 * k);
        if (!pa) continue;
        const pp = m.u32(tp + 0x44c + 4 * k);
        const h = m.u32(pp + 0x788);
        assert.ok(h === 0 || (h >= m.handles.base && h < m.handles.base + m.handles.bytes.length), 'a handle (or 0) at +0x788');
        assert.deepStrictEqual(TB.personNames(m, pp), TB.personNames(A.m, pa), `side ${s} squad ${k}`);
        n++;
      }
    }
    assert.ok(n >= 30, `${n} persons`);
  });
