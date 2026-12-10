// P3-UI2: browser worlds for the acceptance sample, each checked against
// the original, and the index the page's match picker lists.
//
//   node tools/match-oracle/js_worlds.js [--sample copy/acceptance/sample.tsv] [--shard K/N]
//        [--only NAME] [--force] [--no-verify] [--index-only]
//
// For every sample row (save, archive id, restore) with its wholejs data
// (copy/wholejs/<save>-<id>-<restore>/, P3-A2):
//   1. the world: the stage-B kick-off the port builds from the .pkm
//      (match-world.js buildFromPkm) serialized as js_frames.js --world does
//      (js_frames.js worldDoc: memory, names from record_frames.py
//      --meta-only, the events.cfg weights, the post-match inputs, the
//      save's record), written to copy/engine-worlds/<name>.js;
//   2. the checks, on the file as written:
//      - round trip: the memory the page rebuilds from the file
//        (engine-world.js fromDoc) equals the kick-off buildFromPkm made, byte
//        for byte in every segment, with the same heap end, allocation
//        sizes, database lists and nation handle uids;
//      - the page's path (engine-world.js liveMatch: frames.js recorder and
//        playTick with the events.cfg table) from the file: at every loop
//        head tick, clock, state bits and both scores equal the original's
//        (orig.json.gz, whole_js.py) and so does the heap growth since
//        kick-off; the same number of loop heads; the result equal;
//      - MATCH_STATS packed at full time equal to the original's pack at
//        full time, and after the post-match step equal to the target the
//        world carries (the save's record, or the original's own record
//        after its step for an R1 match), plus comparePostMatch against
//        orig.json.gz and frames.js's save check;
//      - where a recording of the original exists (copy/match-frames/
//        <name>.js, record_frames.py), the page's recording equals it field
//        by field.
//      The result goes to copy/engine-worlds/verify/<name>.json; a row whose
//      result is newer than its world file is skipped (resumable) unless
//      --force.
//   3. the index (copy/engine-worlds/index.js, window.CM_ENGINE_INDEX, and
//      index.json): one entry per world with the clubs, the original's
//      score and the match date, read by src/ui/picker.js.
// --shard K/N takes every N-th row from K (0-based), for two jobs at once.
// Everything written is derived from the original program and the saves:
// it stays under copy/.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const W = require(path.join(ROOT, 'src/io/match-world.js'));
const EW = require(path.join(ROOT, 'src/io/engine-world.js'));
const J = require('./js_frames.js');

const OUT = path.join(ROOT, 'copy', 'engine-worlds');
const VERIFY = path.join(OUT, 'verify');

function args(argv) {
  const a = { sample: path.join(ROOT, 'copy/acceptance/sample.tsv'), shard: [0, 1], only: null, force: false, verify: true, indexOnly: false };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === '--sample') a.sample = argv[++i];
    else if (v === '--shard') a.shard = argv[++i].split('/').map(Number);
    else if (v === '--only') a.only = argv[++i];
    else if (v === '--force') a.force = true;
    else if (v === '--no-verify') a.verify = false;
    else if (v === '--index-only') a.indexOnly = true;
    else throw new Error('unexpected argument ' + v);
  }
  return a;
}

function sampleRows(file) {
  const lines = fs.readFileSync(file, 'utf8').replace(/\r/g, '').split('\n').filter(Boolean);
  const head = lines.shift().split('\t');
  return lines.map(l => {
    const c = l.split('\t');
    const r = Object.fromEntries(head.map((h, i) => [h, c[i]]));
    return { save: r.save, id: Number(r.id), restore: r.restore || 'auto' };
  });
}

// File name of a world: <save>-<id>, '-<restore>' unless 'auto'; the page
// takes names of [A-Za-z0-9_.-] only (?engine=), so a space becomes '_' and
// any other character u<hex>. 222-1051 and Brescia-20230101-203 keep the
// names UI1 gave them.
function worldName(save, id, restore) {
  const base = `${save}-${id}` + (restore && restore !== 'auto' ? `-${restore}` : '');
  return Array.from(base, ch => (/[A-Za-z0-9_.-]/.test(ch) ? ch : ch === ' ' ? '_' : 'u' + ch.codePointAt(0).toString(16))).join('');
}

// -- team names ----------------------------------------------------------------------
// The names a world shows for its two teams (MATCH_TEAM +0x440 is the uid
// of the team's database record), from the save's game_db.dat. The same
// rules as record_frames.py club_names (P3-UI3: both scan alike, so the
// recordings of the original and the worlds carry the same names; the test
// src/test/ui-names.test.js holds them to each other over the sample):
//   * club and nation records found by their name header (tools/cm0304_db.py
//     Reader and containers: a type byte, 0 a club and 1 a nation, two
//     bytes, the name and the short name as counted UTF-16 strings, three
//     byte arrays, the row id, the uid); a candidate counts when both names
//     are text (no control or private-use characters, the name at least 2
//     long) and its row id is in range; the shortest name wins (the first
//     found on a tie). Both teams are clubs when both uids have a club
//     candidate, else nations when both have a nation candidate, else each
//     uid takes what it has;
//   * a uid with neither is a club's or nation's other team (reserves, an
//     age group, a B team), a TEAM_BASE record: its writer (0074d270) puts
//     the team kind (+0x20), a nation flag (+0x24), a byte (+0x25), the
//     row id of the parent club or nation, then the record's own row id
//     and uid (DATABASE_RECORD 0071d0f0). The game names such a team in
//     0074de80 from a per-kind phrase, "<%club#1-long> Reserves" and the
//     like (the short form "<%club#1-short> Reserves"), translated through
//     the language file (copy/CM0304-MC/data/languages/Chinese
//     (Simplified).ltf, which holds the translated phrase), with the parent's name
//     and short name put in; <COMMENT ...> and <e.g. ...> notes are not
//     shown. teamKinds() gives the phrases' suffixes by kind and form.
// Only the names in the world change, nothing the engine reads.
const cleanText = t => !!t && !/[\u0000-\u001f\ufffd\ue000-\uf8ff]/.test(t);
const LTF = path.join(ROOT, 'copy', 'CM0304-MC', 'data', 'languages', 'Chinese (Simplified).ltf');
// kind -> [long-form suffix, short-form suffix] (0074de80), clubs and nations.
// The suffixes are the game's own phrase keys (looked up in the .ltf), so
// they are kept with the other original-derived data under copy/, not here.
const TEAM_KINDS_FILE = path.join(ROOT, 'copy', 'engine-worlds', 'team-kinds.json');
let teamKindsCache = null;
const teamKinds = () => teamKindsCache || (teamKindsCache = JSON.parse(fs.readFileSync(TEAM_KINDS_FILE, 'utf8')));
// 0074de80 uses the short club name in the long form of kinds 15..17
const LONG_USES_SHORT = new Set([15, 16, 17]);
let ltfCache;
function ltfText() {
  if (ltfCache === undefined) {
    ltfCache = {};
    if (fs.existsSync(LTF)) {
      let key = null;
      for (const raw of fs.readFileSync(LTF).toString('utf16le').replace(/^\ufeff/, '').split(/\r?\n/)) {
        if (raw.startsWith('KEY: ')) { key = raw.slice(5); continue; }
        const m = /^STR-\d+: ?(.*)$/.exec(raw);
        if (m && key != null) { if (m[1] !== '') ltfCache[key] = m[1]; key = null; }
      }
    }
  }
  return ltfCache;
}
function teamPhrase(kindName, kind, form, parent) {
  const sfx = teamKinds()[kindName][kind][form === 'long' ? 0 : 1];
  const whose = form === 'long' && !(kindName === 'club' && LONG_USES_SHORT.has(kind)) ? 'long' : 'short';
  const key = `<%${kindName}#1-${whose}> ${sfx}`;
  const text = ltfText()[key] || key;
  return text.replace(/<COMMENT[^>]*>|<e\.g\.[^>]*>/g, '')
    .replace(new RegExp(`<%${kindName}#1-long>`, 'g'), parent.name).replace(new RegExp(`<%${kindName}#1-short>`, 'g'), parent.short).trim();
}
function teamNames(pkmRel, uids) {
  const file = path.join(ROOT, path.dirname(pkmRel), 'game_db.dat');
  const out = {};
  if (!fs.existsSync(file)) return { names: out, kind: null };
  const d = fs.readFileSync(file);
  const want = new Set(uids);
  // other teams: every place a uid sits after a team record's fields
  const teamRec = {};
  for (const u of uids) {
    const pat = Buffer.alloc(4);
    pat.writeInt32LE(u);
    const hits = new Map();
    for (let q = d.indexOf(pat); q >= 0; q = d.indexOf(pat, q + 1)) {
      if (q < 11) continue;
      const kind = d[q - 11], nation = d[q - 10], b25 = d[q - 9], parent = d.readInt32LE(q - 8), row = d.readInt32LE(q - 4);
      if (nation > 1 || b25 > 1 || parent < 0 || parent >= 200000 || row < 0 || row >= 200000) continue;
      if (!teamKinds()[nation ? 'nation' : 'club'][kind]) continue;
      hits.set(`${kind}/${nation}/${parent}`, { kind, nation, parent });
    }
    if (hits.size === 1) teamRec[u] = [...hits.values()][0];
  }
  const parents = { 0: new Set(), 1: new Set() };
  for (const r of Object.values(teamRec)) parents[r.nation].add(r.parent);
  const cand = { 0: {}, 1: {} }, byIdent = { 0: {}, 1: {} };
  const str = p => {
    if (p + 4 > d.length) return null;
    const n = d.readInt32LE(p);
    if (n < 0 || n > 100000 || p + 4 + 2 * n + 2 > d.length) return null;
    const text = d.toString('utf16le', p + 4, p + 4 + 2 * n);
    if (n && d.readUInt16LE(p + 4 + 2 * n) !== 0) return null;
    return [text, p + 4 + 2 * n + (n ? 2 : 0)];
  };
  for (let p = 0; p + 7 < d.length; p++) {
    if (d[p] > 1 || d[p + 3] < 1 || d[p + 3] > 0x60 || d[p + 4] || d[p + 5] || d[p + 6]) continue;
    const a = str(p + 3);
    if (!a || !a[0]) continue;
    const b = str(a[1]);
    if (!b || !b[0]) continue;
    let q = b[1];
    for (const w of [6, 4, 8]) { if (q >= d.length) { q = -1; break; } q += 1 + d[q] * w; }
    if (q < 0 || q + 8 > d.length) continue;
    const ident = d.readInt32LE(q), uid = d.readInt32LE(q + 4);
    if (ident < 0 || ident >= 200000) continue;
    const forUid = want.has(uid), forParent = parents[d[p]].has(ident);
    if (!forUid && !forParent) continue;
    if (!cleanText(a[0]) || !cleanText(b[0]) || a[0].length < 2) continue;
    const c = { name: a[0], short: b[0] };
    if (forUid) { const prev = cand[d[p]][uid]; if (!prev || c.name.length < prev.name.length) cand[d[p]][uid] = c; }
    if (forParent) { const prev = byIdent[d[p]][ident]; if (!prev || c.name.length < prev.name.length) byIdent[d[p]][ident] = c; }
  }
  const all = k => uids.every(u => cand[k][u]);
  const kind = all(0) ? 0 : all(1) ? 1 : null;
  const from = [];
  for (const u of uids) {
    const k = kind !== null ? kind : cand[0][u] ? 0 : cand[1][u] ? 1 : null;
    if (k !== null) { out[u] = Object.assign({}, cand[k][u], { from: (k ? 'nation' : 'club') + ' record (js_worlds.js)' }); from.push(k ? 'nation' : 'club'); continue; }
    const r = teamRec[u], parent = r && byIdent[r.nation][r.parent];
    if (!parent) { from.push(null); continue; }
    const kn = r.nation ? 'nation' : 'club';
    out[u] = { name: teamPhrase(kn, r.kind, 'long', parent), short: teamPhrase(kn, r.kind, 'short', parent),
      from: `team record kind ${r.kind} of ${kn} row ${r.parent} (js_worlds.js)` };
    from.push('team');
  }
  const same = from.every(f => f === from[0]);
  return { names: out, kind: same && from[0] ? { club: 'clubs', nation: 'nations', team: 'teams' }[from[0]] : from.some(Boolean) ? 'mixed' : null };
}

// -- round trip ----------------------------------------------------------------------
function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
function roundTrip(B, wd) {
  const { m } = EW.fromDoc(wd, J.gunzip64);
  const out = { segments: [B.m.segments.length, m.segments.length], differ: [] };
  const n = Math.max(B.m.segments.length, m.segments.length);
  for (let k = 0; k < n; k++) {
    const x = B.m.segments[k], y = m.segments[k];
    if (!x || !y || x.base !== y.base || !sameBytes(x.bytes, y.bytes)) out.differ.push(k);
  }
  if (B.m.brk !== m.brk) out.differ.push('brk');
  const sz = mp => JSON.stringify([...mp.entries()].sort((p, q) => p[0] - q[0]));
  if (sz(B.m.sizes) !== sz(m.sizes)) out.differ.push('sizes');
  if (B.m.standinLen !== m.standinLen) out.differ.push('standinLen');
  // as sets: a world file's lists come back in object key order
  const byKey = (p, q) => p[0] - q[0];
  const lists = d => (d ? JSON.stringify([...d.lists.entries()].sort(byKey).map(([k, v]) => [k, [...v.entries()].sort(byKey)])) : null);
  if (lists(B.m.databaseLists) !== lists(m.databaseLists)) out.differ.push('databaseLists');
  const hu = h => (h ? JSON.stringify([...h.entries()]) : null);
  if (hu(B.m.handleUids) !== hu(m.handleUids)) out.differ.push('handleUids');
  for (const name of ['image', 'standin', 'handles']) {
    if (!!B.m[name] !== !!m[name] || (B.m[name] && B.m[name].base !== m[name].base)) out.differ.push('segment ' + name);
  }
  out.ok = out.differ.length === 0;
  return out;
}

// -- the page's path against the original ---------------------------------------------
function playAgainstOriginal(wd, orig, recording) {
  const live = EW.liveMatch(wd, J.gunzip64, { fullTimePack: true,
    source: `${wd.save} match_${wd.archive}.pkm, JS engine port, stage B (from the browser world file) (tools/match-oracle/js_worlds.js)` });
  const { m, match: mt } = live;
  const brk0 = m.brk, oBrk0 = orig.ticks[0][5];
  const rep = { loopHeads: 0, originalLoopHeads: orig.ticks.length, firstDiff: null };
  const t0 = Date.now();
  for (let i = 0; ; i++) {
    const got = [m.i32(mt + 0xb0), m.i32(mt + 0xac), m.u32(mt + 0x6c8), m.u8(m.u32(mt + 0x88) + 0x4ac), m.u8(m.u32(mt + 0x8c) + 0x4ac), m.brk - brk0];
    const o = orig.ticks[i];
    const want = o ? o.slice(0, 5).concat([o[5] - oBrk0]) : null;
    rep.loopHeads++;
    if (!rep.firstDiff && (!want || got.join() !== want.join())) rep.firstDiff = { loopHead: i, got, want };
    if (!live.playOne()) break;
  }
  rep.playSeconds = (Date.now() - t0) / 1000;
  rep.msPerTick = live.cost.ms / Math.max(1, live.cost.ticks);
  rep.error = live.cost.error;
  const res = live.doc.result;
  const keys = ['score', 'half_time', 'tick', 'clock', 'state', 'random_index', 'seed'];
  rep.result = { got: res, differs: keys.filter(k => JSON.stringify(res[k]) !== JSON.stringify(orig.result[k])) };
  const ft = Buffer.from(orig.pack_full_time, 'hex');
  rep.fullTimePack = live.fullTimePack ? W.byteDiff(Buffer.from(live.fullTimePack, 'hex'), ft, Math.max(ft.length, live.fullTimePack.length / 2)) : null;
  const pm = live.postMatch || {};
  rep.postMatch = { ran: !!pm.ran, error: pm.error || null, category: pm.category, categoryKnown: pm.categoryKnown,
    target: pm.target, vsTarget: pm.vsTarget || null };
  if (pm.ran) {
    const c = W.comparePostMatch(Buffer.from(pm.packFull, 'hex'), orig);
    rep.postMatch.vsSave = c.vs_save ? c.vs_save.bytes : null;
    rep.postMatch.vsOriginalAfterPostMatch = c.vs_original_after_post_match.bytes;
    rep.postMatch.r1 = c.r1;
    rep.postMatch.ok = c.ok && pm.vsTarget && pm.vsTarget.bytes === 0;
  }
  rep.saveCheck = live.doc.saveCheck ? live.doc.saveCheck.summary : null;
  if (recording) {
    const cmp = J.compareRecordings(live.doc, recording);
    rep.recording = Object.entries(cmp).filter(([, v]) => v.equal !== true).map(([k]) => k);
  }
  rep.ok = !rep.firstDiff && !rep.error && rep.loopHeads === rep.originalLoopHeads && rep.result.differs.length === 0 &&
    rep.fullTimePack && rep.fullTimePack.bytes === 0 && rep.postMatch.ok === true && (!rep.recording || rep.recording.length === 0);
  return { rep, live };
}

function one(row, a) {
  const name = worldName(row.save, row.id, row.restore);
  const dir = path.join(ROOT, 'copy/wholejs', `${row.save}-${row.id}-${row.restore}`);
  const file = path.join(OUT, name + '.js');
  const vfile = path.join(VERIFY, name + '.json');
  if (!a.force && fs.existsSync(vfile) && fs.existsSync(file) && fs.statSync(vfile).mtimeMs >= fs.statSync(file).mtimeMs) {
    const v = JSON.parse(fs.readFileSync(vfile, 'utf8'));
    if (v.ok || !a.verify) return Object.assign(v, { skipped: true });
  }
  const t0 = Date.now();
  const pre = W.readDoc(path.join(dir, 'pre.json.gz'));
  const pkm = new Uint8Array(fs.readFileSync(path.join(ROOT, pre.pkm)));
  const B = W.buildFromPkm(pre, pkm);
  const meta = J.loadMeta(pre.pkm, pre.save, pre.id, J.clubUids(B.m, B.match));
  const tn = teamNames(pre.pkm, J.clubUids(B.m, B.match));
  meta.clubs = tn.names;
  const doc = J.worldDoc(B.m, B.match, pre, dir, name, meta, J.eventWeights());
  J.writeJs(file, 'CM_ENGINE_WORLD', doc, 'tools/match-oracle/js_worlds.js');
  const rep = { name, save: row.save, id: row.id, restore: row.restore, file: path.relative(ROOT, file), worldBytes: fs.statSync(file).size,
    buildSeconds: (Date.now() - t0) / 1000 };
  if (!a.verify) { rep.ok = null; return rep; }
  const wd = J.readWorldFile(file);
  rep.roundTrip = roundTrip(B, wd);
  const orig = W.readDoc(path.join(dir, 'orig.json.gz'));
  const recFile = path.join(ROOT, 'copy/match-frames', name + '.js');
  const recording = fs.existsSync(recFile) ? J.readRecording(recFile) : null;
  const { rep: play } = playAgainstOriginal(wd, orig, recording);
  Object.assign(rep, play);
  rep.recordingCompared = recording ? path.relative(ROOT, recFile) : null;
  rep.ok = rep.roundTrip.ok && play.ok;
  rep.seconds = (Date.now() - t0) / 1000;
  fs.mkdirSync(VERIFY, { recursive: true });
  fs.writeFileSync(vfile, JSON.stringify(rep, null, 1));
  return rep;
}

// -- the index -------------------------------------------------------------------------
const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
function dateText(d) {
  if (!d || d.year == null) return '';
  const leap = (d.year % 4 === 0 && d.year % 100 !== 0) || d.year % 400 === 0;
  let day = d.day, mon = 0;
  for (; mon < 12; mon++) {
    const n = DAYS[mon] + (mon === 1 && leap ? 1 : 0);
    if (day < n) break;
    day -= n;
  }
  const p = v => String(v).padStart(2, '0');
  return `${d.year}-${p(mon + 1)}-${p(day + 1)}`;
}
function writeIndex(rows) {
  const out = [];
  for (const row of rows) {
    const name = worldName(row.save, row.id, row.restore);
    const file = path.join(OUT, name + '.js');
    if (!fs.existsSync(file)) continue;
    const wd = J.readWorldFile(file);
    const vfile = path.join(VERIFY, name + '.json');
    const v = fs.existsSync(vfile) ? JSON.parse(fs.readFileSync(vfile, 'utf8')) : null;
    const orig = W.readDoc(path.join(ROOT, 'copy/wholejs', `${row.save}-${row.id}-${row.restore}`, 'orig.json.gz'));
    const { m, match: mt } = EW.fromDoc(wd, J.gunzip64);
    const ids = J.clubUids(m, mt);
    const club = uid => Object.assign({ id: uid }, (wd.meta.clubs || {})[String(uid)] || {});
    const siDate = { day: m.i16(mt + 0x10), year: m.i16(mt + 0x12), flag: m.i8(mt + 0x14) };
    out.push({ name, save: row.save, archive: row.id, restore: row.restore,
      home: club(ids[0]), away: club(ids[1]), score: orig.result.score, halfTime: orig.result.half_time,
      date: dateText(siDate), siDate, ticks: orig.ticks.length,
      verified: v ? v.ok === true : null, postMatchTarget: wd.postMatch ? wd.postMatch.targetKind : null });
  }
  const doc = { format: 'cm-engine-index-1', note: 'derived from the original saves: do not commit or publish', matches: out };
  J.writeJs(path.join(OUT, 'index.js'), 'CM_ENGINE_INDEX', doc, 'tools/match-oracle/js_worlds.js');
  fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(doc, null, 1));
  return out;
}

function line(r) {
  if (r.ok === null) return `${r.name}: world written (${r.worldBytes} bytes), not verified`;
  const pm = r.postMatch || {};
  return `${r.name}${r.skipped ? ' (done before)' : ''}: ${r.ok ? 'OK' : 'FAIL'}; round trip ${r.roundTrip.ok ? 'equal' : 'DIFFERS ' + r.roundTrip.differ.join(',')}` +
    `; loop heads ${r.loopHeads}/${r.originalLoopHeads}${r.firstDiff ? ' first diff at ' + r.firstDiff.loopHead : ' all equal'}` +
    `; result ${r.result.differs.length ? 'DIFFERS ' + r.result.differs.join(',') : 'equal ' + r.result.got.score.join('-')}` +
    `; full-time pack ${r.fullTimePack ? r.fullTimePack.bytes + ' bytes differ' : '-'}` +
    `; post-match ${pm.ran ? `vs ${pm.target} ${pm.vsTarget.bytes}, vs save ${pm.vsSave}, vs original ${pm.vsOriginalAfterPostMatch}${pm.r1 ? ' (R1)' : ''}` : 'not run ' + (pm.error || '')}` +
    `; save check ${r.saveCheck}` + (r.recording ? `; recording ${r.recording.length ? 'DIFFERS ' + r.recording.join(',') : 'equal'}` : '') +
    `; ${r.msPerTick ? r.msPerTick.toFixed(3) + ' ms/tick, ' : ''}${r.seconds} s`;
}

function main(argv) {
  const a = args(argv);
  let rows = sampleRows(a.sample);
  const all = rows;
  if (a.only) rows = rows.filter(r => worldName(r.save, r.id, r.restore) === a.only);
  if (a.indexOnly) {
    const idx = writeIndex(all);
    console.log(`index: ${idx.length} matches, ${idx.filter(e => e.verified).length} verified`);
    return 0;
  }
  const [k, n] = a.shard;
  rows = rows.filter((r, i) => i % n === k);
  let bad = 0;
  for (const row of rows) {
    let r;
    try { r = one(row, a); } catch (e) {
      r = { name: worldName(row.save, row.id, row.restore), ok: false, error: String(e && e.stack || e) };
      console.log(`${r.name}: ERROR ${r.error.split('\n').slice(0, 4).join(' | ')}`);
      bad++;
      continue;
    }
    if (r.ok === false) bad++;
    console.log(line(r));
  }
  if (n === 1) {
    const idx = writeIndex(all);
    console.log(`index: ${idx.length} matches, ${idx.filter(e => e.verified).length} verified`);
  }
  console.log(`${rows.length} rows, ${bad} failing`);
  return bad ? 1 : 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { worldName, sampleRows, roundTrip, playAgainstOriginal, writeIndex, dateText, teamNames, teamPhrase, teamKinds };
