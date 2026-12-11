// P6-I1: the play page's pool of new matches (src/play.html builds each
// match in the browser: src/io/new-match.js).
//
//   node tools/match-oracle/play_pool.js [--out copy/ui-build/play-pool.js] [--check]
//
// What the page gets (window.CM_PLAY_POOL), all derived from the saves:
//   base      the pre-match world (whole_js.py pre, the replay machine before
//             the MATCH exists: heap, the exe image with the replay's
//             changes, the stand-in area, the tactic library map, the
//             database list map) as a world document. It is the same for
//             every save: the pre.json.gz of every new match differs only
//             in club_kits (checked here); the save's kits travel apart.
//   groups    per save and competition: the clubs that can play and, for
//             each, the opponents compose() accepts (below)
//   archives  the source archives (.pkm, gzip + base64) the pairs use
//   kits      per save: club kits by uid (whole_js.py pre club_kits)
//   database  per save: the competitions' nation uids (comp_values.json)
//   eventWeights  the commentary weights the world files carry
//
// The groups (GROUPS below) are competitions whose pairs compose() can
// decide: cup and European competitions (no league table is read: plan()'s
// rivalry or no-relations branch), and league derbies (the derby branch;
// a non-derby league pair needs the league table, refused by plan()).
// For each group every ordered pair (A at home, B away) of clubs is tried
// as tools/match-oracle/compose_new.js would build it: A's latest home
// archive in the competition (no human club in it), B's latest archive in
// the competition (either side), neither club human, not the same archive.
// A pair is kept when compose() accepts it with the away side human and
// with the home side human, and no person uid is on both sides. Only kept
// pairs are offered: the page lists, for the home club chosen, exactly the
// opponents it can play.
//
// --check: for a few kept pairs, the page's path (new-match.js buildDoc on
// the serialised base) against the node path (compose + match-world.js
// buildFromPkm on the pre.json.gz), memory byte for byte.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const ROOT = path.resolve(__dirname, '../..');
const C = require(path.join(ROOT, 'src/io/compose.js'));
const W = require(path.join(ROOT, 'src/io/match-world.js'));
const J = require('./js_frames.js');

// save, competition, the label shown (our words), derbies only (a league),
// and the whole_js pre document whose club_kits are the save's
const GROUPS = [
  { save: 'chelsea-20221231', competition: 441, label: '欧洲冠军联赛', derbiesOnly: false, pre: 'new-1-900001-on' },
  { save: 'chelsea-20221231', competition: 466, label: '足总杯', derbiesOnly: false, pre: 'new-1-900001-on' },
  { save: 'chelsea-20221231', competition: null, label: '联赛德比', derbiesOnly: true, pre: 'new-1-900001-on' },
  { save: 'Juventus', competition: null, label: '联赛德比', derbiesOnly: true, pre: 'new-8-900008-on' },
  { save: 'Real Madrid-20221230', competition: null, label: '联赛德比', derbiesOnly: true, pre: 'new-10-900010-on' },
];

const gz64 = b => zlib.gzipSync(Buffer.from(b.buffer, b.byteOffset, b.byteLength), { level: 9 }).toString('base64');

function args(argv) {
  const a = { out: path.join(ROOT, 'copy/ui-build/play-pool.js'), check: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out') a.out = argv[++i];
    else if (argv[i] === '--check') a.check = true;
    else throw new Error('unexpected ' + argv[i]);
  }
  return a;
}

// the pre-match world as a world document (engine-world.js fromDoc)
function baseDoc(pre) {
  const { m } = W.loadWorld(pre);
  const used = b => { let n = b.length; while (n > 0 && b[n - 1] === 0) n--; return n; };
  const names = new Map([[m.heap, null], [m.image, 'image'], [m.standin, 'standin']]);
  const segments = m.segments.map(s => {
    const n = s === m.heap ? m.brk - m.heap.base : used(s.bytes);
    return { name: names.get(s), base: s.base, size: s.bytes.length, data: gz64(s.bytes.subarray(0, n)) };
  });
  return { format: 'cm-engine-world-1', note: 'the pre-match world (whole_js.py pre): derived from the original program, do not publish',
    match: 0, brk: m.brk, sizes: [...m.sizes.entries()], segments, standinLen: m.standinLen,
    tacticLibrary: pre.tactic_library || null, databaseLists: (pre.database_lists && pre.database_lists.lists) || null };
}

// the parts of a pre document that must be the same for every save
function preKey(pre) {
  const o = Object.assign({}, pre);
  for (const k of ['save', 'id', 'restore', 'restore_is_away', 'club_kits', 'pkm', 'new_match']) delete o[k];
  return JSON.stringify(o);
}

const latest = list => list.filter(Boolean).sort((x, y) => y.dateKey - x.dateKey || y.archive - x.archive)[0] || null;

function groupPairs(S, g, readPkm) {
  const humanClubs = new Set(Object.values(S.clubs).filter(c => c.human).map(c => c.id));
  const derby = (a, b) => S.derbies.some(([h, x]) => (h === a && x === b) || (h === b && x === a));
  // competitions: the group's, or for derbies every league competition with a derby archive
  let comps = g.competition !== null ? [g.competition] : [];
  if (g.derbiesOnly) {
    const set = new Set();
    for (const c of Object.values(S.clubs)) for (const [k, v] of Object.entries(c.byComp)) {
      const a = v.home || v.away;
      if (a && a.compType === 4 && Object.values(S.clubs).some(o => o.id !== c.id && derby(c.id, o.id) && o.byComp[k])) set.add(Number(k));
    }
    comps = [...set];
  }
  const out = [];
  for (const comp of comps) {
    const clubs = Object.values(S.clubs).filter(c => !c.human && c.byComp[comp]);
    const pairs = [];
    const errors = {};
    for (const A of clubs) {
      const v = A.byComp[comp].home;
      if (!v || humanClubs.has(v.opponent)) continue;
      for (const B of clubs) {
        if (B.id === A.id) continue;
        if (g.derbiesOnly && !derby(A.id, B.id)) continue;
        const bc = B.byComp[comp];
        const w = latest([bc.home, bc.away]);
        if (!w || w.archive === v.archive) continue;
        const bSide = w === bc.home ? 'home' : 'away';
        const ctx = { derbyPair: derby(A.id, B.id), bOwnGroundHere: Boolean(B.grounds[v.stadium]) && !v.team.ownGround,
          league: v.compType === 4 };
        try {
          const vb = readPkm(v.archive), wb = readPkm(w.archive);
          for (const human of ['home', 'away']) {
            const r = C.compose(vb, wb, bSide, ctx, [1, 1], human);
            if (C.uidClashes(r.N).length) throw new Error('person uids on both sides');
          }
          pairs.push({ home: A.id, away: B.id, v: v.archive, w: w.archive, bSide, ctx });
        } catch (e) {
          const k = String(e.message).replace(/\d+/g, 'N');
          errors[k] = (errors[k] || 0) + 1;
        }
      }
    }
    out.push({ competition: comp, clubs, pairs, errors });
  }
  return out;
}

function main() {
  const a = args(process.argv.slice(2));
  const pool = JSON.parse(fs.readFileSync(path.join(ROOT, 'copy/new-matches/pool.json'), 'utf8'));
  const pres = {};
  for (const g of GROUPS) if (!pres[g.pre]) pres[g.pre] = W.readDoc(path.join(ROOT, 'copy/wholejs', g.pre, 'pre.json.gz'));
  const keys = new Set(Object.values(pres).map(preKey));
  if (keys.size !== 1) throw new Error('the pre-match worlds differ beyond the kits: one base cannot serve them all');
  const first = Object.values(pres)[0];
  const out = { format: 'cm-play-pool-1', note: 'derived from the original program and saves (tools/match-oracle/play_pool.js): do not commit or publish',
    base: baseDoc(first), groups: [], archives: {}, kits: {}, database: {}, eventWeights: J.eventWeights() };
  const report = [];
  for (const g of GROUPS) {
    const S = pool.saves[g.save];
    const members = path.join(ROOT, S.members);
    const cache = new Map();
    const readPkm = id => {
      if (!cache.has(id)) cache.set(id, new Uint8Array(fs.readFileSync(path.join(members, `match_${id}.pkm`))));
      return cache.get(id);
    };
    const pre = pres[g.pre];
    if (pre.new_match.save !== g.save) throw new Error(`${g.pre} is not of ${g.save}`);
    for (const r of groupPairs(S, g, readPkm)) {
      if (!r.pairs.length) { report.push(`${g.save} ${r.competition} ${g.label}: no pair (${JSON.stringify(r.errors)})`); continue; }
      const used = new Set(r.pairs.flatMap(p => [p.home, p.away]));
      const clubs = r.clubs.filter(c => used.has(c.id)).map(c => {
        const own = latest([c.byComp[r.competition].home, c.byComp[r.competition].away]);
        return { id: c.id, name: c.name, short: c.short, date: own.date,
          squad: own.team.squad.map(p => [p.shirt, p.names[0], p.names[2] || p.names[1]]) };
      });
      const arch = out.archives[g.save] || (out.archives[g.save] = {});
      for (const p of r.pairs) for (const id of [p.v, p.w]) if (!arch[id]) arch[id] = gz64(readPkm(id));
      out.groups.push({ key: `${g.save}/${r.competition}`, save: g.save, competition: r.competition, label: g.label,
        clubs, pairs: r.pairs.map(p => [p.home, p.away, p.v, p.w, p.bSide === 'home' ? 1 : 0, p.ctx.derbyPair ? 1 : 0, p.ctx.bOwnGroundHere ? 1 : 0, p.ctx.league ? 1 : 0]) });
      report.push(`${g.save} ${r.competition} ${g.label}: ${clubs.length} clubs, ${r.pairs.length} pairs` +
        (Object.keys(r.errors).length ? `, refused ${JSON.stringify(r.errors)}` : ''));
    }
    if (!out.kits[g.save]) out.kits[g.save] = pre.club_kits;
  }
  // per save: the records of the competitions its groups play (the archive's
  // head names its competition; the post-match step asks its nation's uid)
  for (const save of Object.keys(out.kits)) {
    const db = W.saveDatabase({ pkm: path.relative(ROOT, path.join(ROOT, pool.saves[save].members, 'x.pkm')) });
    const comps = new Set(out.groups.filter(x => x.save === save).map(x => x.competition));
    out.database[save] = db ? { competitions: Object.fromEntries(Object.entries(db.competitions).filter(([k]) => comps.has(Number(k)))),
      refs: { '0x2c': db.refs['0x2c'] } } : null;
  }
  fs.mkdirSync(path.dirname(a.out), { recursive: true });
  J.writeJs(a.out, 'CM_PLAY_POOL', out, 'tools/match-oracle/play_pool.js');
  for (const l of report) console.log(l);
  console.log(`wrote ${path.relative(ROOT, a.out)} (${(fs.statSync(a.out).size / 1048576).toFixed(1)} MB, ` +
    `${Object.values(out.archives).reduce((n, x) => n + Object.keys(x).length, 0)} archives)`);
  if (a.check) return check(out);
  return 0;
}

// the page's path against the node path on a few pairs
function check(pool) {
  const NM = require(path.join(ROOT, 'src/io/new-match.js'));
  const bytes = s => new Uint8Array(zlib.gunzipSync(Buffer.from(s, 'base64')));
  let bad = 0;
  for (const g of pool.groups.slice(0, 3)) {
    for (const [k, human] of [[0, 'away'], [Math.floor(g.pairs.length / 2), 'home']]) {
      const p = g.pairs[k];
      const spec = specOf(pool, g, p, human, [17, 29]);
      const page = NM.buildDoc(spec, bytes);
      const pre = Object.assign({}, W.readDoc(path.join(ROOT, 'copy/wholejs', GROUPS.find(x => x.save === g.save).pre, 'pre.json.gz')),
        { restore_is_away: !human });
      // the node path: compose then match-world.js buildFromPkm, as compose_worlds.js
      const r = C.compose(spec.v, spec.w, spec.bSide, spec.ctx, spec.seeds, human);
      const membersRel = path.relative(ROOT, path.join(ROOT, pool_members(g.save), 'x.pkm'));
      const B = W.buildFromPkm(Object.assign(pre, { pkm: membersRel }), r.bytes);
      const d = compareDoc(page.doc, B.m, B.match);
      console.log(`check ${g.key} ${p[0]} v ${p[1]} human ${human}: ${d.length ? 'DIFFERS ' + d.join('; ') : 'memory equal byte for byte'}`);
      if (d.length) bad++;
    }
  }
  return bad ? 1 : 0;
}
let POOL_JSON = null;
function pool_members(save) {
  if (!POOL_JSON) POOL_JSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'copy/new-matches/pool.json'), 'utf8'));
  return POOL_JSON.saves[save].members;
}
function specOf(pool, g, p, human, seeds) {
  const raw = s => new Uint8Array(zlib.gunzipSync(Buffer.from(s, 'base64')));
  return { base: pool.base, v: raw(pool.archives[g.save][p[2]]), w: raw(pool.archives[g.save][p[3]]), bSide: p[4] ? 'home' : 'away',
    ctx: { derbyPair: !!p[5], bOwnGroundHere: !!p[6], league: !!p[7] }, seeds, human,
    kits: pool.kits[g.save], database: pool.database[g.save], eventWeights: pool.eventWeights, name: 'check', save: g.save, archive: 0 };
}
// segments, sizes, brk, handle uids of a page document against a node world
function compareDoc(doc, m, match) {
  const out = [];
  if (doc.match !== match) out.push('match address');
  if (doc.brk !== m.brk) out.push('brk');
  if (JSON.stringify(doc.sizes) !== JSON.stringify([...m.sizes.entries()])) out.push('allocation sizes');
  if (JSON.stringify(doc.handleUids) !== JSON.stringify([...m.handleUids.entries()])) out.push('handle uids');
  if (doc.segments.length !== m.segments.length) out.push('segment count');
  doc.segments.forEach((s, i) => {
    const g = m.segments[i];
    if (!g || g.base !== s.base || g.bytes.length !== s.size) { out.push(`segment ${i} placement`); return; }
    let n = 0;
    for (let k = 0; k < g.bytes.length; k++) if ((k < s.data.length ? s.data[k] : 0) !== g.bytes[k]) n++;
    if (n) out.push(`segment ${s.name || 'heap'}: ${n} bytes`);
  });
  const dbl = {};
  if (m.databaseLists) for (const [a, recs] of m.databaseLists.lists) dbl[a] = Object.fromEntries(recs);
  if (JSON.stringify(dbl) !== JSON.stringify(doc.databaseLists || {})) out.push('database lists');
  return out;
}

if (require.main === module) process.exitCode = main();
module.exports = { GROUPS, baseDoc, specOf, compareDoc };
