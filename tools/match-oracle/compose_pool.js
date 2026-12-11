// P6-N1: the team pool for new matches (src/io/compose.js).
//
//   node tools/match-oracle/compose_pool.js [--saves a,b,...] [--out copy/new-matches/pool.json]
//
// For every save in copy/replay/<save>/members with archives, every kick-off
// archive (match_<id>.pkm) is scanned (compose.scan). Per club it keeps, per
// competition, the latest archive (by match date, then archive id) where the
// club was at home and the latest where it was away, with the squad (names,
// shirt numbers), the manager and the team fields compose sets. Also:
//   humans   person indexes of the save's human managers (humans.dat,
//            HUMAN_NON_PLAYER_MANAGER::save 00607340); a club whose archive
//            names one of them as manager is marked human;
//   derbies  club pairs whose archive has MATCH +0x94 = 1 (008e97c0's derby
//            branch: both teams' +0x2c = 100);
//   ground   the stadium index of a club's home archives where its +0x26
//            (own ground) is 1, to see which clubs share a ground.
// Output is derived from the saves: it stays under copy/.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '../..');
const C = require(path.join(ROOT, 'src/io/compose.js'));

function args(argv) {
  const a = { saves: null, out: path.join(ROOT, 'copy/new-matches/pool.json') };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--saves') a.saves = argv[++i].split(',');
    else if (argv[i] === '--out') a.out = argv[++i];
    else throw new Error('unexpected ' + argv[i]);
  }
  return a;
}

function humans(members) {
  const p = path.join(members, 'humans.dat');
  if (!fs.existsSync(p)) return [];
  const d = fs.readFileSync(p).subarray(C.PKM_HEADER);
  const n = d.readUInt16LE(0);
  return Array.from({ length: n }, (_, k) => d.readInt32LE(2 + 5 * k));
}

const dateKey = d => d[2] * 400 + d[1];
const dateStr = d => { const t = new Date(Date.UTC(d[2], 0, 1 + d[1])); return t.toISOString().slice(0, 10); };

function teamSummary(t) {
  return {
    name: t.names[0], short: t.names[1], club: t.club, teamId: t.teamId, reputation: t.reputation,
    ownGround: t.ownGround, relationBase: t.relationBase, form: t.form, x08: t.x08, squadSize: t.squad,
    manager: { person: t.manager.person, names: t.manager.names, x874: t.manager.x874 },
    squad: t.players.map(p => ({ id: p.id, shirt: p.shirt, names: p.names })),
  };
}

function scanSave(save) {
  const members = path.join(ROOT, 'copy/replay', save, 'members');
  const files = fs.readdirSync(members).filter(f => /^match_\d+\.pkm$/.test(f));
  const hum = new Set(humans(members));
  const clubs = {};
  const derbies = [];
  const errors = [];
  for (const f of files) {
    const id = Number(f.slice(6, -4));
    let s;
    try { s = C.scan(new Uint8Array(fs.readFileSync(path.join(members, f)))); }
    catch (e) { errors.push([id, e.message]); continue; }
    const h = s.head;
    const ctx = { archive: id, date: dateStr(h.date), dateKey: dateKey(h.date), competition: h.competition,
      compType: h.x44, stadium: h.stadiumIndex, weather: h.weather, incidentsOnly: h.incidentsOnly,
      changes: s.changes, x94: h.x94, fx: [h.fx14, h.fx15, h.fx1c, h.fx1d] };
    if (h.x94) derbies.push([s.home.club.id, s.away.club.id, id]);
    for (const [side, t, opp] of [['home', s.home, s.away], ['away', s.away, s.home]]) {
      const c = clubs[t.club.id] || (clubs[t.club.id] = { id: t.club.id, name: t.names[0], short: t.names[1],
        human: false, grounds: {}, archives: 0, byComp: {} });
      c.archives++;
      if (hum.has(t.manager.person)) c.human = true;
      if (side === 'home' && t.ownGround) c.grounds[h.stadiumIndex] = (c.grounds[h.stadiumIndex] || 0) + 1;
      const slot = (c.byComp[h.competition] || (c.byComp[h.competition] = {}));
      const prev = slot[side];
      if (!prev || ctx.dateKey > prev.dateKey || (ctx.dateKey === prev.dateKey && id > prev.archive)) {
        slot[side] = Object.assign({}, ctx, { opponent: opp.club.id, opponentName: opp.names[0],
          humanManager: hum.has(t.manager.person), team: teamSummary(t) });
      }
    }
  }
  return { save, members: path.relative(ROOT, members), archives: files.length, humans: [...hum], derbies, errors, clubs };
}

function main() {
  const a = args(process.argv.slice(2));
  const saves = a.saves || fs.readdirSync(path.join(ROOT, 'copy/replay')).filter(s => {
    const d = path.join(ROOT, 'copy/replay', s, 'members');
    return fs.existsSync(d) && fs.readdirSync(d).some(f => /^match_\d+\.pkm$/.test(f));
  });
  const out = { format: 'cm-new-match-pool-1', note: 'derived from the original saves: do not commit or publish', saves: {} };
  for (const s of saves) {
    const t0 = Date.now();
    const r = out.saves[s] = scanSave(s);
    console.log(`${s}: ${r.archives} archives, ${Object.keys(r.clubs).length} clubs, ${r.derbies.length} derby archives, ` +
      `${r.errors.length} errors, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
  fs.mkdirSync(path.dirname(a.out), { recursive: true });
  fs.writeFileSync(a.out, JSON.stringify(out));
  console.log('wrote', path.relative(ROOT, a.out));
}

if (require.main === module) main();
module.exports = { scanSave, humans };
