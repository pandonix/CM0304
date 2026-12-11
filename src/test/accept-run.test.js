// P5-A3: the full-acceptance worker (src/io/accept-run.js) on 222/1051: the
// port alone from the .pkm in the save's prepared pre-match world
// (tools/match-oracle/accept_all.py prepare), to the end and through the
// post-match step. The save's record is handed over with byte 777 flipped:
// the worker must report exactly that one byte, and its own record must
// equal the true save record in all 3806 bytes. Skipped when the
// exe-derived inputs are not on this machine (about 10 s when they are).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const PRE = path.join(ROOT, 'copy/acceptance/pre/222.json.gz');
const MEMBERS = path.join(ROOT, 'copy/replay/222/members');
const STATS = path.join(MEMBERS, 'match_stats_dt.cmt');
const have = [PRE, STATS, path.join(MEMBERS, 'match_1051.pkm'), path.join(ROOT, 'copy/fixtures/match/image-4.1.5.bin')]
  .every(f => fs.existsSync(f));

// The save's record of an archive id (replay_pkm.stats_records: a 12-byte
// file header, 3810-byte records, the id an i32 16 bytes before a record's end).
function savedRecord(id) {
  const d = fs.readFileSync(STATS).subarray(12);
  for (let k = 0; k + 3810 <= d.length; k += 3810) if (d.readInt32LE(k + 3810 - 16) === id) return d.subarray(k, k + 3810);
  return null;
}

test('acceptance worker: 222/1051 from the .pkm equals the save; a corrupted save byte is reported at its offset', { skip: have ? false : 'exe-derived inputs missing', timeout: 300000 }, () => {
  process.env.CM_SIM_TICK = process.env.CM_SIM_TICK || '0';
  const { acceptOne } = require('../io/accept-run.js');
  const rec = savedRecord(1051);
  assert.ok(rec, 'no saved record for 1051');
  const bad = Buffer.from(rec);
  bad[777] ^= 0x01;
  const r = acceptOne({ save: '222', id: 1051, pre: path.relative(ROOT, PRE), pkm: 'copy/replay/222/members/match_1051.pkm',
    restore_is_away: true, saved: bad.toString('hex'), keep_pack: true });
  assert.strictEqual(r.error, '', r.error);
  assert.ok(r.ended);
  assert.strictEqual(r.ticks, 35821);
  assert.strictEqual(r.score_port, '2-2');
  assert.strictEqual(r.tail_ok, true);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.bytes, 1);
  assert.strictEqual(r.first_offset, 777);
  assert.deepStrictEqual(r.runs, ['777']);
  const pack = Buffer.from(r.pack, 'hex');
  assert.strictEqual(Buffer.compare(pack.subarray(0, 3806), rec.subarray(0, 3806)), 0);
});
