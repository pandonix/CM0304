// P6-N1: write the ten new matches (src/io/compose.js) as kick-off archives.
//
//   node tools/match-oracle/compose_new.js [--only N] [--human home|away] [--pool copy/new-matches/pool.json]
//
// --human: the same match with that side managed by a human (compose.js
// `human`), written as new-<n>-human-<side> with archive id 900100+n (home)
// or 900200+n (away). The ten plain matches stay AI v AI.
//
// Each entry of NEW names a save, a competition and two clubs by name (as the
// archives spell them). The home club's source is its latest archive in that
// competition where it was at home and no human club played; the away club's
// is its latest archive in that competition (either side). Seeds are new:
// two numbers in 1..999 (the range the saves' archives use) from a fixed
// generator, so a rerun writes the same files.
//
// Output (derived from the saves, under copy/):
//   copy/new-matches/new-<n>/members/match_<900000+n>.pkm   the archive, beside
//       links to the source save's other files (linkSave)
//   copy/new-matches/new-<n>/meta.json               sources, plan, squads
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '../..');
const C = require(path.join(ROOT, 'src/io/compose.js'));

// The pairings: copy/new-matches/spec.json, { matches: [{ save, competition,
// home, away, note }] } with the clubs named as the archives spell them (the
// names are the game's text, so the list stays under copy/). P6-N1's ten:
// Champions League group stage (chelsea-20221231, competition 441) five
// cross-league pairs, one with a freezing night and one small v big; FA Cup
// (466) small v big and the Merseyside derby; Serie A (Juventus save, 22)
// the Milan and Rome derbies at shared grounds; La Liga (Real Madrid-20221230,
// 50) the Barcelona derby.
const SPEC = path.join(ROOT, 'copy/new-matches/spec.json');
const NEW = fs.existsSync(SPEC)
  ? JSON.parse(fs.readFileSync(SPEC, 'utf8')).matches.map(e => [e.save, e.competition, e.home, e.away, e.note]) : [];

function seedsFor(n) {
  let x = (0x9e3779b9 * (n + 1)) >>> 0;
  const next = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return 1 + (x % 999); };
  return [next(), next()];
}

function args(argv) {
  const a = { only: null, human: null, pool: path.join(ROOT, 'copy/new-matches/pool.json') };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--only') a.only = Number(argv[++i]);
    else if (argv[i] === '--human') a.human = argv[++i];
    else if (argv[i] === '--pool') a.pool = argv[++i];
    else throw new Error('unexpected ' + argv[i]);
  }
  return a;
}

// The new match's own save directory: every file of the source save's
// members directory except its archives, as symbolic links, and the save's
// comp_values.json beside it, so the tools that find a save's database next
// to an archive (replay_pkm.Replay, record_frames.py, match-world.js
// saveDatabase, js_worlds.js teamNames) read the source save's.
function linkSave(members, own) {
  for (const f of fs.readdirSync(members)) {
    if (/^match_\d+\.pkm$/.test(f)) continue;
    const to = path.join(own, f);
    if (!fs.existsSync(to)) fs.symlinkSync(path.join(members, f), to);
  }
  const cv = path.join(path.dirname(members), 'comp_values.json');
  const cvTo = path.join(path.dirname(own), 'comp_values.json');
  if (fs.existsSync(cv) && !fs.existsSync(cvTo)) fs.symlinkSync(cv, cvTo);
}

function clubByName(S, name) {
  const cs = Object.values(S.clubs).filter(c => c.name === name);
  if (cs.length !== 1) throw new Error(`${name}: ${cs.length} clubs of that name in ${S.save}`);
  return cs[0];
}

function main() {
  const a = args(process.argv.slice(2));
  const pool = JSON.parse(fs.readFileSync(a.pool, 'utf8'));
  for (let n = 1; n <= NEW.length; n++) {
    if (a.only && a.only !== n) continue;
    const [save, comp, homeName, awayName, note] = NEW[n - 1];
    const S = pool.saves[save];
    const A = clubByName(S, homeName), B = clubByName(S, awayName);
    if (A.human || B.human) throw new Error(`new-${n}: a human club`);
    const humanClubs = new Set(Object.values(S.clubs).filter(c => c.human).map(c => c.id));
    const v = A.byComp[comp] && A.byComp[comp].home;
    if (!v) throw new Error(`new-${n}: ${homeName} has no home archive in ${comp}`);
    if (humanClubs.has(v.opponent)) throw new Error(`new-${n}: ${homeName}'s home archive ${v.archive} involves a human club`);
    const bc = B.byComp[comp] || {};
    const w = [bc.home, bc.away].filter(Boolean).sort((x, y) => y.dateKey - x.dateKey || y.archive - x.archive)[0];
    if (!w) throw new Error(`new-${n}: ${awayName} has no archive in ${comp}`);
    const bSide = w === bc.home ? 'home' : 'away';
    if (w.archive === v.archive) throw new Error(`new-${n}: the two clubs met in ${v.archive}`);
    const members = path.join(ROOT, S.members);
    const vBytes = new Uint8Array(fs.readFileSync(path.join(members, `match_${v.archive}.pkm`)));
    const wBytes = new Uint8Array(fs.readFileSync(path.join(members, `match_${w.archive}.pkm`)));
    const derbyPair = S.derbies.some(([h, x]) => (h === A.id && x === B.id) || (h === B.id && x === A.id));
    const ctx = { derbyPair, bOwnGroundHere: Boolean(B.grounds[v.stadium]) && !v.team.ownGround, league: v.compType === 4 };
    const seeds = seedsFor(n);
    const r = C.compose(vBytes, wBytes, bSide, ctx, seeds, a.human);
    const clashes = C.uidClashes(r.N);
    if (clashes.length) throw new Error(`new-${n}: person uids on both sides: ${clashes}`);
    // a human side: its own name and archive id (900100+n home, 900200+n away)
    const id = 900000 + n + (a.human === 'home' ? 100 : a.human === 'away' ? 200 : 0);
    const key = `new-${n}` + (a.human ? `-human-${a.human}` : '');
    const dir = path.join(ROOT, 'copy/new-matches', key);
    const own = path.join(dir, 'members');
    fs.mkdirSync(own, { recursive: true });
    linkSave(members, own);
    fs.writeFileSync(path.join(own, `match_${id}.pkm`), r.bytes);
    const team = t => ({ id: t.club.id, uid: t.teamId, name: t.names[0], short: t.names[1], reputation: t.reputation,
      manager: t.manager.names, squad: t.players.map(p => ({ shirt: p.shirt, names: p.names })) });
    const meta = {
      format: 'cm-new-match-1', note: 'derived from the original saves: do not commit or publish', n, key, id, human: a.human,
      description: note, save, competition: comp,
      sources: { home: { archive: v.archive, date: v.date, opponent: v.opponentName },
        away: { archive: w.archive, date: w.date, side: bSide, opponent: w.opponentName } },
      date: v.date, weather: v.weather, stadium: v.stadium, seeds, ctx,
      plan: Object.assign({}, r.plan), home: team(r.N.home), away: team(r.N.away),
      sourceMembers: S.members, members: path.relative(ROOT, own),
      pkm: path.relative(ROOT, path.join(own, `match_${id}.pkm`)), bytes: r.bytes.length,
    };
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 1));
    console.log(`${key}: ${homeName} v ${awayName} (${save}, comp ${comp}) from ${v.archive} + ${w.archive} (${bSide}), ` +
      `branch ${r.plan.branch} +0x2c ${r.plan.x2c} rivalry ${r.plan.rivalry}, seeds ${seeds}, ${r.bytes.length} bytes`);
  }
}

if (require.main === module) main();
module.exports = { NEW, seedsFor };
