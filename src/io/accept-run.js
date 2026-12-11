// P5-A3: full acceptance, the JS port alone. One match: the kick-off built
// by the port from the .pkm in the save's pre-match world (match-world.js
// buildFromPkm, the "stage B" of match-run.js --pkm), the match played to
// its end tick by tick, the game's post-match step run, and the record it
// packs compared byte for byte with the save's record. No reference world,
// no original and no per-tick check: nothing but the port runs, so its
// verdict rests only on the save.
//
// The pre-match world (whole_js.py pre) is the replay machine before the
// MATCH is allocated. It does not depend on the match: two pre documents of
// one save differ only in id, pkm and restore_is_away (the driver checks
// this, tools/match-oracle/accept_all.py --selftest). So one document per
// save serves every match of it; the task names the match.
//
//   node src/io/accept-run.js --worker          JSON lines: one task per line on
//                                                stdin, one result per line on stdout
//   node src/io/accept-run.js <task.json>       one task, the result printed
//
// A task: { save, id, pre: path of a pre.json.gz of the save, pkm: the
// archive path relative to the repo, restore_is_away: bool, saved: the
// save's record (hex, all its bytes), max_ticks (default 400000),
// keep_pack: bool }. A result: { save, id, restore_is_away, ok, ticks,
// ended, score_port, score_save, bytes (differing bytes of the first 3806),
// runs (first differing runs), first_offset, tail_ok (the save's record
// ends in the 4 bytes ffffffff the manager appends, A1), category,
// category_known, seconds: {build, play, post}, error, pack (hex, only when
// asked or when the record differs) }.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const W = require('./match-world.js');

const ROOT = path.resolve(__dirname, '../..');
const STATS_RECORD = 3806;
const MAX_TICKS = 400000;

const preCache = new Map();
function preDoc(file) {
  let d = preCache.get(file);
  if (!d) {
    d = W.readDoc(file);
    preCache.clear();                 // one save at a time is enough
    preCache.set(file, d);
  }
  return d;
}

const hexOf = b => Buffer.from(b).toString('hex');

function acceptOne(task) {
  const out = { save: task.save, id: task.id, restore_is_away: !!task.restore_is_away, ok: false, ticks: 0,
    ended: false, error: '' };
  const t0 = Date.now();
  let t1 = t0, t2 = t0;
  try {
    const base = preDoc(path.resolve(ROOT, task.pre));
    const pre = Object.assign({}, base, { id: task.id, pkm: task.pkm, restore_is_away: !!task.restore_is_away });
    const pkm = new Uint8Array(fs.readFileSync(path.join(ROOT, task.pkm)));
    const B = W.buildFromPkm(pre, pkm);
    const m = B.m, mt = B.match;
    t1 = Date.now();
    const max = task.max_ticks || MAX_TICKS;
    for (;;) {
      let v;
      try {
        v = W.playTick(m, mt);
      } catch (e) {
        out.error = `tick ${m.i32(mt + 0xb0)}: ${String(e && e.message || e)}`;
        out.at = String(e && e.stack || '').split('\n').slice(1, 5).map(s => s.trim());
        break;
      }
      out.ticks++;
      if (v !== 1) { out.ended = true; break; }
      if (out.ticks >= max) { out.error = `no end after ${max} ticks`; break; }
    }
    t2 = Date.now();
    out.result = W.result(m, mt);
    out.score_port = out.result.score.join('-');
    if (out.ended) {
      const pm = W.postMatch(m, mt, task.save, task.id);
      out.category = pm.category;
      out.category_known = pm.category_known;
      const got = pm.pack;
      if (task.flip_pack_byte !== undefined && task.flip_pack_byte !== null) got[task.flip_pack_byte] ^= 0x01;
      if (task.saved) {
        const sv = Buffer.from(task.saved, 'hex');
        out.score_save = `${sv[5]}-${sv[11]}`;
        out.tail_ok = sv.length === STATS_RECORD + 4 && sv.readUInt32LE(STATS_RECORD) === 0xffffffff;
        const d = W.byteDiff(got, sv.subarray(0, STATS_RECORD), STATS_RECORD, 8);
        out.bytes = d.bytes;
        out.runs = d.runs;
        out.first_offset = d.bytes ? Number(d.runs[0].split('-')[0]) : -1;
        if (got.length < STATS_RECORD) out.error = `the port packed ${got.length} bytes`;
        out.ok = !out.error && d.bytes === 0;
        if (task.keep_pack || !out.ok) out.pack = hexOf(got);
      } else out.error = 'no saved record';
    }
  } catch (e) {
    out.error = (out.error ? out.error + ' | ' : '') + String(e && e.message || e);
    out.at = out.at || String(e && e.stack || '').split('\n').slice(1, 5).map(s => s.trim());
  }
  const t3 = Date.now();
  out.seconds = { build: (t1 - t0) / 1000, play: (t2 - t1) / 1000, post: (t3 - t2) / 1000, total: (t3 - t0) / 1000 };
  return out;
}

function worker() {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', line => {
    if (!line.trim()) return;
    let task;
    try { task = JSON.parse(line); } catch (e) { process.stdout.write(JSON.stringify({ error: 'bad task line' }) + '\n'); return; }
    process.stdout.write(JSON.stringify(acceptOne(task)) + '\n');
  });
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.includes('--worker')) worker();
  else {
    const r = acceptOne(JSON.parse(fs.readFileSync(argv[0], 'utf8')));
    console.log(JSON.stringify(r, null, 1));
    process.exitCode = r.ok ? 0 : 1;
  }
}

module.exports = { acceptOne };
