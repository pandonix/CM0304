// P6-I1: a new match of the play page's pool written where the Unicorn
// tools find a save, for the check against the original.
//
//   node tools/match-oracle/play_verify.js --group <save/competition> --pair K --human home|away
//        --seeds A,B --name <save name> --id <archive id> [--team-word <hex>]
//
// The match is built as the page builds it (copy/ui-build/play-pool.js,
// src/io/new-match.js: compose with the human side and, with --team-word,
// the pre-match team instructions of that side). Written:
//   copy/replay/<name>/members/match_<id>.pkm   the composed archive, beside
//       links to the source save's other files (as compose_new.js linkSave)
//       and to its comp_values.json etc. one level up;
//   copy/i1/<name>-<id>/pre.json.gz   the port's pre-match world for it
//       (the pool's base, the save's kits, +0x27 not restored), the input of
//       command_make.js and of match-run.js;
//   copy/i1/<name>-<id>/meta.json     the pair, the plan, the squads.
// Then, for in-match commands:
//   node tools/match-oracle/command_make.js copy/i1/<name>-<id> copy/i1/<name>-<id>-cmd '<json>'
//   copy/venv-oracle/bin/python -I tools/match-oracle/command_inject.py --save <name> --id <id> --tag cmd \
//        --pkm copy/i1/<name>-<id>-cmd/match.pkm --restore off
// and without (the pre-match change alone): command_inject.py with --pkm the
// composed archive itself. Everything written is derived from the saves.
//
// With --world <copy/wholejs run dir> (after that Unicorn run; nothing in
// copy/replay is written): the match is built again as the page builds it,
// played against the original's run (js_worlds.js playAgainstOriginal:
// every loop head, the result, the full-time pack and the pack after the
// post-match step) and, when all equal, written as a world file
// copy/i1/worlds/<name>-<id>.js with the report beside it (.verify.json):
// the pinned world of src/test/new-match.test.js.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const ROOT = path.resolve(__dirname, '../..');
const W = require(path.join(ROOT, 'src/io/match-world.js'));
const NM = require(path.join(ROOT, 'src/io/new-match.js'));
const PP = require('./play_pool.js');

function args(argv) {
  const a = { group: null, pair: 0, human: 'away', seeds: [1, 1], name: null, id: 910001, teamWord: null, world: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = argv[++i];
    if (k === '--group') a.group = v;
    else if (k === '--pair') a.pair = Number(v);
    else if (k === '--human') a.human = v;
    else if (k === '--seeds') a.seeds = v.split(',').map(Number);
    else if (k === '--name') a.name = v;
    else if (k === '--id') a.id = Number(v);
    else if (k === '--team-word') a.teamWord = parseInt(v, 16) >>> 0;
    else if (k === '--world') a.world = v;
    else throw new Error('unexpected ' + k);
  }
  if (!a.group || !a.name) throw new Error('--group and --name are needed');
  return a;
}

function readPool() {
  const text = fs.readFileSync(path.join(ROOT, 'copy/ui-build/play-pool.js'), 'utf8');
  const i = text.indexOf('window.CM_PLAY_POOL = ');
  return JSON.parse(text.slice(i + 'window.CM_PLAY_POOL = '.length).replace(/;\s*$/, ''));
}

function main() {
  const a = args(process.argv.slice(2));
  const P = readPool();
  const g = P.groups.find(x => x.key === a.group);
  if (!g) throw new Error('no group ' + a.group);
  const p = g.pairs[a.pair];
  const spec = PP.specOf(P, g, p, a.human, a.seeds);
  if (a.teamWord !== null) spec.teamWord = { [a.human]: a.teamWord };
  spec.archive = a.id;
  const built = NM.buildDoc(spec, s => new Uint8Array(zlib.gunzipSync(Buffer.from(s, 'base64'))));
  if (a.world) return world(a, built);
  const pool = JSON.parse(fs.readFileSync(path.join(ROOT, 'copy/new-matches/pool.json'), 'utf8'));
  const srcMembers = path.join(ROOT, pool.saves[g.save].members);
  const saveDir = path.join(ROOT, 'copy/replay', a.name);
  const members = path.join(saveDir, 'members');
  fs.rmSync(saveDir, { recursive: true, force: true });
  fs.mkdirSync(members, { recursive: true });
  for (const f of fs.readdirSync(srcMembers)) if (!/^match_\d+\.pkm$/.test(f)) fs.symlinkSync(path.join(srcMembers, f), path.join(members, f));
  const up = path.dirname(srcMembers);
  for (const f of fs.readdirSync(up)) if (f !== 'members' && f !== 'runs') fs.symlinkSync(path.join(up, f), path.join(saveDir, f));
  const pkmPath = path.join(members, `match_${a.id}.pkm`);
  fs.writeFileSync(pkmPath, built.pkm);
  // the port's pre-match world for this archive (the base is every save's)
  const any = fs.readdirSync(path.join(ROOT, 'copy/wholejs')).find(d => /^new-\d+-9\d+-on$/.test(d));
  const pre = W.readDoc(path.join(ROOT, 'copy/wholejs', any, 'pre.json.gz'));
  Object.assign(pre, { save: a.name, id: a.id, restore: a.human ? 'off' : 'on', restore_is_away: !a.human,
    club_kits: P.kits[g.save], pkm: path.relative(ROOT, pkmPath), new_match: { i1: true, group: g.key, pair: a.pair } });
  delete pre.new_match.n;
  const out = path.join(ROOT, 'copy/i1', `${a.name}-${a.id}`);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'pre.json.gz'), zlib.gzipSync(JSON.stringify(pre)));
  // the node path gives the page's kick-off (play_pool.js --check, again here)
  const B = W.buildFromPkm(pre, built.pkm);
  const diff = PP.compareDoc(built.doc, B.m, B.match);
  const club = id => g.clubs.find(c => c.id === id);
  const meta = { format: 'p6-i1-verify-1', note: 'derived from the saves: do not commit or publish', group: g.key, pair: a.pair,
    home: club(p[0]).name, away: club(p[1]).name, human: a.human, seeds: a.seeds, teamWord: a.teamWord,
    plan: built.plan, pkm: path.relative(ROOT, pkmPath), pageEqualsNode: diff.length === 0, diff };
  fs.writeFileSync(path.join(out, 'meta.json'), JSON.stringify(meta, null, 1));
  console.log(JSON.stringify({ out: path.relative(ROOT, out), home: meta.home, away: meta.away, human: a.human,
    teamWord: a.teamWord === null ? null : a.teamWord.toString(16), pageEqualsNode: meta.pageEqualsNode, bytes: built.pkm.length }));
  return diff.length ? 1 : 0;
}

function world(a, built) {
  const J = require('./js_frames.js');
  const JW = require('./js_worlds.js');
  const orig = W.readDoc(path.resolve(ROOT, a.world, 'orig.json.gz'));
  const wd = Object.assign({}, built.doc, {
    segments: built.doc.segments.map(s => Object.assign({}, s, { data: zlib.gzipSync(Buffer.from(s.data)).toString('base64') })),
    name: `${a.name}-${a.id}`, save: a.name, archive: a.id });
  wd.postMatch = Object.assign({}, wd.postMatch, { target: orig.pack_after_post_match.slice(0, 2 * W.STATS_RECORD),
    targetKind: 'original after post-match (no saved record)' });
  const { rep } = JW.playAgainstOriginal(wd, orig, null);
  const file = path.join(ROOT, 'copy/i1/worlds', `${a.name}-${a.id}.js`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file.replace(/\.js$/, '.verify.json'), JSON.stringify(rep, null, 1));
  console.log(JSON.stringify({ ok: rep.ok, loopHeads: rep.loopHeads, original: rep.originalLoopHeads, firstDiff: rep.firstDiff,
    result: rep.result, fullTimePack: rep.fullTimePack && rep.fullTimePack.bytes, postMatch: rep.postMatch }));
  if (!rep.ok) return 1;
  J.writeJs(file, 'CM_ENGINE_WORLD', wd, 'tools/match-oracle/play_verify.js --world');
  console.log('written ' + path.relative(ROOT, file));
  return 0;
}

if (require.main === module) process.exitCode = main();
