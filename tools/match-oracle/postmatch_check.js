// P3-PM1 end to end: the JS post-match step (src/core/post-match.js) on a
// whole match's full-time state, then the MATCH_STATS pack
// (src/io/stats-world.js), compared byte for byte with the save's record.
//
//   node tools/match-oracle/postmatch_check.js [--from end|js|both] [--json] <copy/wholejs/<dir>> ...
//   node tools/match-oracle/postmatch_check.js --fixtures copy/pm1/end   (see checkFixture)
//
// --from end: the original's full-time state (whole_js.py --dump-end,
//   state-end.json.gz: Unicorn played the match to the driver's return).
// --from js:  the JS port plays the match from the snapshot at the first
//   loop head (snap.json.gz, src/io/match-world.js playTick) to full time.
// both (default): each in turn.
// Every state then runs the port's post-match step (afterMatch, then the
// archive id: the directory's archive id with the category the save gives
// it, copy/save-matches/<save>/matches.json, 0 if not decoded) and is
// packed; printed per match: bytes differing from the save's record (first
// 3806 bytes, the part MATCH_STATS packs), from the original's own pack
// after its post-match step (orig.json.gz pack_after_post_match), and
// before the step (how many bytes the step had to change).
//
// The world's one database call: 009675a0 asks the competition's nation
// record for its uid (vtable slot 2). In a replay those records are the
// database stand-ins of tools/match-oracle/replay_pkm.py (Database): the
// slot-2 handler answers the uid the stand-in was given, kept at +4. The
// port is served the same, and only for a record in the stand-in area whose
// vtable slot 2 is a stand-in trap.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '../..');
const W = require(path.join(ROOT, 'src/io/match-world.js'));
const PM = require(path.join(ROOT, 'src/core/post-match.js'));
const { withLog } = require(path.join(ROOT, 'src/test/ports-p3m3.js'));

const STATS_RECORD = 3806;
const STANDIN = 0x0d000000, TRAPS_END = 0x0d010000, STANDIN_END = 0x0d800000;

function serveUids(m) {
  m.recordUid = rec => {
    rec >>>= 0;
    if (rec < TRAPS_END || rec >= STANDIN_END) throw new Error(`uid of a record outside the stand-ins (${rec.toString(16)})`);
    const slot2 = m.u32(m.u32(rec) + 8);
    if (slot2 < STANDIN || slot2 >= TRAPS_END) throw new Error(`record ${rec.toString(16)}: vtable slot 2 is not a stand-in trap`);
    return m.i32(rec + 4);
  };
}

function category(save, id) {
  const p = path.join(ROOT, 'copy', 'save-matches', save, 'matches.json');
  if (!fs.existsSync(p)) return { cat: 0, known: false };
  const rec = JSON.parse(fs.readFileSync(p, 'utf8')).matches.find(x => x.archive_id === id);
  return rec ? { cat: rec.category, known: true } : { cat: 0, known: false };
}

const diffCount = (a, b, n) => { let k = 0; for (let i = 0; i < n; i++) if (a[i] !== b[i]) k++; return k; };
function runs(a, b, n, cap = 12) {
  const out = [];
  for (let i = 0; i < n; i++) {
    if (a[i] === b[i]) continue;
    const l = out[out.length - 1];
    if (l && l[1] === i - 1) l[1] = i; else out.push([i, i]);
  }
  return out.slice(0, cap).map(([x, y]) => (x === y ? `${x}` : `${x}-${y}`));
}

// The post-match step on a world at full time; the packed record.
function postMatch(m, mt, save, id) {
  serveUids(m);
  const { cat } = category(save, id);
  withLog(m, mt, () => PM.postMatchStep(m, mt, cat, id));
  return Buffer.from(W.packStats(m, mt));
}

function check(dir, from) {
  const orig = W.readDoc(path.join(dir, 'orig.json.gz'));
  const saved = Buffer.from(orig.saved, 'hex').subarray(0, STATS_RECORD);
  const post = Buffer.from(orig.pack_after_post_match, 'hex');
  const ft = Buffer.from(orig.pack_full_time, 'hex');
  const t0 = Date.now();
  let m, mt, ticks = 0;
  if (from === 'end') {
    ({ m, match: mt } = W.loadWorld(W.readDoc(path.join(dir, 'state-end.json.gz'))));
  } else {
    ({ m, match: mt } = W.loadWorld(W.readDoc(path.join(dir, 'snap.json.gz'))));
    for (;;) { ticks++; if (W.playTick(m, mt) !== 1) break; }
  }
  const before = Buffer.from(W.packStats(m, mt));
  let got, error = null;
  try { got = postMatch(m, mt, orig.save, orig.id); } catch (e) { error = String(e && e.stack || e); }
  const rep = { dir: path.basename(dir), from, ticks: from === 'js' ? ticks : undefined, seconds: (Date.now() - t0) / 1000,
    category: category(orig.save, orig.id), score: W.result(m, mt).score,
    full_time_pack_vs_original: diffCount(before, ft, Math.max(before.length, ft.length)),
    step_changes_in_original: diffCount(ft, post, STATS_RECORD) };
  if (error) { rep.error = error; return rep; }
  rep.bytes = got.length;
  rep.vs_save = diffCount(got, saved, STATS_RECORD);
  rep.vs_save_runs = runs(got, saved, STATS_RECORD);
  rep.vs_original_after_post_match = diffCount(got, post, Math.max(got.length, post.length));
  rep.original_after_post_match_vs_save = diffCount(post, saved, STATS_RECORD);
  return rep;
}

// --fixtures DIR: the one-case fixture files of groups_pm1.py end (008ddb30
// on each full-time state, as the game runs it, every changed byte of the
// whole memory recorded): the port must change exactly the same bytes.
// Same comparison as src/test/oracle.test.js runGroup.
function checkFixture(file) {
  const zlib = require('node:zlib');
  const { Mem } = require(path.join(ROOT, 'src/core/mem.js'));
  const { PORTS } = require(path.join(ROOT, 'src/test/ports.js'));
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  const world = zlib.gunzipSync(Buffer.from(doc.world, 'base64'));
  const m = new Mem(doc.heap_base, doc.heap_size);
  m.bytes.set(world);
  m.brk = doc.heap_base + world.length;
  m.sizes = new Map(doc.sizes);
  const img = fs.readFileSync(path.join(ROOT, 'copy/fixtures/match', doc.image_file));
  const pristine = new Uint8Array(img);
  for (const [a, hx] of doc.image_changes || []) pristine.set(Buffer.from(hx, 'hex'), a - doc.image_base);
  const before = pristine.slice();
  m.addSegment(doc.image_base, pristine);
  const view = a => { const sg = m.seg(a, 1); return [sg.bytes, a - sg.base]; };
  const c = doc.cases[0];
  const want = new Map();
  for (const [a, hx] of c.writes) { const b = Buffer.from(hx, 'hex'); for (let k = 0; k < b.length; k++) { const [u, o] = view(a + k); u[o] = b[k]; } }
  for (const [a, hx] of c.changes) { const b = Buffer.from(hx, 'hex'); for (let k = 0; k < b.length; k++) want.set(a + k, b[k]); }
  for (const call of c.calls) PORTS[call.fn](m, call.ecx, call.args);
  // every byte: the heap against the world plus the changes, the image
  // against its state before plus the changes
  let diff = 0, first = null;
  const cmp = (a, got, base) => {
    const w = want.has(a) ? want.get(a) : base;
    if (got !== w) { diff++; if (first === null) first = a; }
  };
  const heapEnd = Math.max(m.brk, doc.heap_base + world.length);
  for (let a = doc.heap_base; a < heapEnd; a++) cmp(a, m.bytes[a - doc.heap_base], a - doc.heap_base < world.length ? world[a - doc.heap_base] : 0);
  for (let i = 0; i < before.length; i++) cmp(doc.image_base + i, pristine[i], before[i]);
  for (const a of want.keys()) if (!(a >= doc.heap_base && a < heapEnd) && !(a >= doc.image_base && a < doc.image_base + before.length)) { diff++; first = first ?? a; }
  return { file: path.basename(file), changed: want.size, diff, first: first === null ? null : first.toString(16) };
}

function main(argv) {
  if (argv[0] === '--fixtures') {
    const dir = argv[1];
    const out = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => checkFixture(path.join(dir, f)));
    for (const r of out) console.log(`${r.file}: ${r.changed} bytes changed by the original, ${r.diff} differ` + (r.first ? ` (first at ${r.first})` : ''));
    console.log(`${out.length} states, ${out.filter(r => r.diff).length} with differences`);
    return out.every(r => r.diff === 0) ? 0 : 1;
  }
  let from = 'both', json = false;
  const dirs = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--from') from = argv[++i];
    else if (argv[i] === '--json') json = true;
    else dirs.push(argv[i]);
  }
  const out = [];
  for (const d of dirs) {
    for (const f of from === 'both' ? ['end', 'js'] : [from]) {
      const r = check(d, f);
      out.push(r);
      if (!json) {
        console.log(r.error ? `${r.dir} [${f}]: ERROR ${r.error.split('\n').slice(0, 4).join(' | ')}` :
          `${r.dir} [${f}${r.ticks ? ', ' + r.ticks + ' ticks' : ''}]: ${r.score.join('-')}, vs save ${r.vs_save} bytes` +
          (r.vs_save ? ` (${r.vs_save_runs.join(' ')})` : '') +
          `; vs original after its post-match ${r.vs_original_after_post_match}; full-time pack vs original ${r.full_time_pack_vs_original}` +
          `; the step changes ${r.step_changes_in_original} bytes; original vs save ${r.original_after_post_match_vs_save}` +
          `; category ${r.category.cat}${r.category.known ? '' : ' (not decoded)'}; ${r.seconds} s`);
      }
    }
  }
  if (json) console.log(JSON.stringify(out, null, 1));
  return out.every(r => !r.error && r.vs_save === 0) ? 0 : 1;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { check, checkFixture, postMatch, serveUids };
