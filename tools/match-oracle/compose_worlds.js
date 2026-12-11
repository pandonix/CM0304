// P6-N1: browser worlds and the index for the ten new matches
// (tools/match-oracle/compose_new.js, compose_check.py run).
//
//   node tools/match-oracle/compose_worlds.js [--only N] [--no-verify] [--index-only]
//
// For each new match n with its original run (copy/wholejs/new-<n>-<id>-on/,
// compose_check.py run), as js_worlds.js does for a real match:
//   1. the world: the stage-B kick-off the port builds from the composed
//      .pkm (match-world.js buildFromPkm), names from record_frames.py
//      --meta-only and the save's game_db.dat (js_worlds.js teamNames),
//      written to copy/engine-worlds/new-<n>.js;
//   2. the checks on the file as written (js_worlds.js roundTrip and
//      playAgainstOriginal): the page's memory equals the kick-off byte for
//      byte; at every loop head the page's path equals the original's; the
//      result, the full-time MATCH_STATS pack and the pack after the
//      post-match step equal the original's (no saved record: the target is
//      the original's own pack after its step). The result goes to
//      copy/engine-worlds/verify/new-<n>.json.
//   3. the index copy/engine-worlds/new-index.js (window.CM_ENGINE_INDEX, the
//      shape of index.js, so src/ui/picker.js lists it) and new-index.json,
//      with the pairing, competition, date, weather and the final score.
// Everything written is derived from the original program and the saves:
// it stays under copy/.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const W = require(path.join(ROOT, 'src/io/match-world.js'));
const EW = require(path.join(ROOT, 'src/io/engine-world.js'));
const J = require('./js_frames.js');
const JW = require('./js_worlds.js');
const { NEW } = require('./compose_new.js');

const OUT = path.join(ROOT, 'copy', 'engine-worlds');
const VERIFY = path.join(OUT, 'verify');

function args(argv) {
  const a = { only: null, verify: true, indexOnly: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--only') a.only = Number(argv[++i]);
    else if (argv[i] === '--no-verify') a.verify = false;
    else if (argv[i] === '--index-only') a.indexOnly = true;
    else throw new Error('unexpected ' + argv[i]);
  }
  return a;
}

const metaOf = n => JSON.parse(fs.readFileSync(path.join(ROOT, 'copy/new-matches', `new-${n}`, 'meta.json'), 'utf8'));
const runDir = mt => path.join(ROOT, 'copy/wholejs', `new-${mt.n}-${mt.id}-on`);

function one(n, a) {
  const mt = metaOf(n);
  const dir = runDir(mt);
  const name = `new-${n}`;
  const file = path.join(OUT, name + '.js');
  const t0 = Date.now();
  const pre = W.readDoc(path.join(dir, 'pre.json.gz'));
  if (pre.pkm !== mt.pkm) throw new Error(`${name}: pre.json.gz names ${pre.pkm}, meta ${mt.pkm}`);
  const pkm = new Uint8Array(fs.readFileSync(path.join(ROOT, pre.pkm)));
  const B = W.buildFromPkm(pre, pkm);
  const uids = J.clubUids(B.m, B.match);
  const meta = J.loadMeta(pre.pkm, pre.save, pre.id, uids);
  meta.clubs = JW.teamNames(pre.pkm, uids).names;
  const doc = J.worldDoc(B.m, B.match, pre, dir, name, meta, J.eventWeights());
  doc.newMatch = { n, description: mt.description, save: mt.save, competition: mt.competition,
    sources: mt.sources, seeds: mt.seeds, plan: mt.plan };
  J.writeJs(file, 'CM_ENGINE_WORLD', doc, 'tools/match-oracle/compose_worlds.js');
  const rep = { name, file: path.relative(ROOT, file), worldBytes: fs.statSync(file).size, buildSeconds: (Date.now() - t0) / 1000 };
  if (!a.verify) { rep.ok = null; return rep; }
  const wd = J.readWorldFile(file);
  rep.roundTrip = JW.roundTrip(B, wd);
  const orig = W.readDoc(path.join(dir, 'orig.json.gz'));
  const { rep: play } = JW.playAgainstOriginal(wd, orig, null);
  Object.assign(rep, play);
  rep.ok = rep.roundTrip.ok && play.ok;
  rep.seconds = (Date.now() - t0) / 1000;
  fs.mkdirSync(VERIFY, { recursive: true });
  fs.writeFileSync(path.join(VERIFY, name + '.json'), JSON.stringify(rep, null, 1));
  return rep;
}

function writeIndex() {
  const out = [];
  for (let n = 1; n <= NEW.length; n++) {
    const name = `new-${n}`;
    const file = path.join(OUT, name + '.js');
    if (!fs.existsSync(file)) continue;
    const mt = metaOf(n);
    const wd = J.readWorldFile(file);
    const vfile = path.join(VERIFY, name + '.json');
    const v = fs.existsSync(vfile) ? JSON.parse(fs.readFileSync(vfile, 'utf8')) : null;
    const orig = W.readDoc(path.join(runDir(mt), 'orig.json.gz'));
    const { m, match: x } = EW.fromDoc(wd, J.gunzip64);
    const ids = J.clubUids(m, x);
    const club = (uid, t) => Object.assign({ id: uid }, (wd.meta.clubs || {})[String(uid)] || { name: t.name, short: t.short });
    const siDate = { day: m.i16(x + 0x10), year: m.i16(x + 0x12), flag: m.i8(x + 0x14) };
    out.push({ name, save: mt.save, archive: mt.id, restore: 'on',
      home: club(ids[0], mt.home), away: club(ids[1], mt.away), score: orig.result.score, halfTime: orig.result.half_time,
      date: JW.dateText(siDate), siDate, ticks: orig.ticks.length,
      verified: v ? v.ok === true : null, postMatchTarget: wd.postMatch ? wd.postMatch.targetKind : null,
      newMatch: { description: mt.description, competition: mt.competition, weather: mt.weather,
        sources: mt.sources, seeds: mt.seeds, branch: mt.plan.branch } });
  }
  const doc = { format: 'cm-engine-index-1', note: 'new matches composed from the original saves (P6-N1): do not commit or publish', matches: out };
  J.writeJs(path.join(OUT, 'new-index.js'), 'CM_ENGINE_INDEX', doc, 'tools/match-oracle/compose_worlds.js');
  fs.writeFileSync(path.join(OUT, 'new-index.json'), JSON.stringify(doc, null, 1));
  return out;
}

function line(r) {
  if (r.ok === null) return `${r.name}: world written (${r.worldBytes} bytes), not verified`;
  const pm = r.postMatch || {};
  return `${r.name}: ${r.ok ? 'OK' : 'FAIL'}; round trip ${r.roundTrip.ok ? 'equal' : 'DIFFERS ' + r.roundTrip.differ.join(',')}` +
    `; loop heads ${r.loopHeads}/${r.originalLoopHeads}${r.firstDiff ? ' first diff at ' + r.firstDiff.loopHead : ' all equal'}` +
    `; result ${r.result.differs.length ? 'DIFFERS ' + r.result.differs.join(',') : 'equal ' + r.result.got.score.join('-')}` +
    `; full-time pack ${r.fullTimePack ? r.fullTimePack.bytes + ' bytes differ' : '-'}` +
    `; post-match ${pm.ran ? `vs ${pm.target} ${pm.vsTarget.bytes}, vs original ${pm.vsOriginalAfterPostMatch}` : 'not run ' + (pm.error || '')}` +
    `; ${r.msPerTick ? r.msPerTick.toFixed(3) + ' ms/tick, ' : ''}${r.seconds} s`;
}

function main(argv) {
  const a = args(argv);
  let bad = 0;
  if (!a.indexOnly) {
    for (let n = 1; n <= NEW.length; n++) {
      if (a.only && a.only !== n) continue;
      let r;
      try { r = one(n, a); } catch (e) { console.log(`new-${n}: ERROR ${String(e && e.stack || e).split('\n').slice(0, 4).join(' | ')}`); bad++; continue; }
      if (r.ok === false) bad++;
      console.log(line(r));
    }
  }
  const idx = writeIndex();
  console.log(`new-index: ${idx.length} matches, ${idx.filter(e => e.verified).length} verified: ` +
    idx.map(e => `${e.name} ${e.home.name} ${e.score[0]}-${e.score[1]} ${e.away.name}`).join('; '));
  return bad ? 1 : 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { one, writeIndex };
