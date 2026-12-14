// P6-SW: look through new matches of the play page's pool for one where the
// human side's goalkeeper is injured (a stop with the side's +0x5a0 byte
// set and the man holding the keeper slot injured, MATCH_STATS +0x20), the
// input of the "keeper injured, no substitutions left, an outfield man goes
// in goal" check. Port only (nothing is written); the match found is then
// made with play_verify.js and driven with subs_make.js.
//
//   node tools/match-oracle/swap_scan.js --group <key> --pairs A-B --seeds S1,S2[;S1,S2...] --human home|away|both [--minutes N]
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const ROOT = path.resolve(__dirname, '../..');
const W = require(path.join(ROOT, 'src/io/match-world.js'));
const NM = require(path.join(ROOT, 'src/io/new-match.js'));
const MC = require(path.join(ROOT, 'src/io/match-commands.js'));
const PP = require('./play_pool.js');

function args(argv) {
  const a = { group: null, pairs: [0, 0], seeds: [[1, 1]], human: ['away'], minutes: 50 };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = argv[++i];
    if (k === '--group') a.group = v;
    else if (k === '--pairs') a.pairs = v.split('-').map(Number);
    else if (k === '--seeds') a.seeds = v.split(';').map(s => s.split(',').map(Number));
    else if (k === '--human') a.human = v === 'both' ? ['home', 'away'] : [v];
    else if (k === '--minutes') a.minutes = Number(v);
    else throw new Error('unexpected ' + k);
  }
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
  const any = fs.readdirSync(path.join(ROOT, 'copy/wholejs')).find(d => /^new-\d+-9\d+-on$/.test(d));
  const base = W.readDoc(path.join(ROOT, 'copy/wholejs', any, 'pre.json.gz'));
  const t0 = Date.now();
  for (let k = a.pairs[0]; k <= a.pairs[1] && k < g.pairs.length; k++) {
    for (const seeds of a.seeds) for (const human of a.human) {
      if ((Date.now() - t0) / 60000 > a.minutes) return;
      const spec = PP.specOf(P, g, g.pairs[k], human, seeds);
      spec.archive = 1;
      const built = NM.buildDoc(spec, s => new Uint8Array(zlib.gunzipSync(Buffer.from(s, 'base64'))));
      const pre = Object.assign({}, base, { save: 'scan', id: 1, restore: 'off', restore_is_away: false, club_kits: P.kits[g.save],
        new_match: { i1: true, group: g.key, pair: k } });
      const B = W.buildFromPkm(pre, built.pkm);
      const m = B.m, mt = B.match, side = human === 'home' ? 0 : 1;
      const hits = [];
      let v = 1;
      while (v === 1) {
        v = W.playTick(m, mt);
        const s = MC.stopAfterStep(m, mt);
        if (!s || !s.haltsWaiting || !s.down[side]) continue;
        const st = MC.teamState(m, mt, side);
        const r = st.roles.findIndex(x => (x.position & 1) !== 0);
        const gk = st.players.find(p => p.role === r && r >= 0);
        hits.push({ tick: s.tick, keeper: gk ? gk.index : -1, gkInjured: !!(gk && gk.injuredMin), injured: st.players.filter(p => p.injuredMin && !p.offMin).map(p => p.index),
          subsLeft: st.subsLeft });
      }
      const res = W.result(m, mt);
      const gkHit = hits.find(h => h.gkInjured);
      console.log(JSON.stringify({ pair: k, seeds, human, score: res.score, downStops: hits.length, gk: gkHit || null }));
    }
  }
}

if (require.main === module) main();
