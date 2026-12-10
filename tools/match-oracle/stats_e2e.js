// End-to-end: the port packs MATCH_STATS of a replayed end state (snapshot by
// groups_p3m13.py snap) and is compared with the original's pack and the save.
'use strict';
const fs = require('fs'), zlib = require('zlib'), path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const { Mem } = require(ROOT + '/src/core/mem.js');
const SW = require(ROOT + '/src/io/stats-world.js');
for (const f of process.argv.slice(2)) {
  const doc = JSON.parse(zlib.gunzipSync(fs.readFileSync(f)));
  const heap = zlib.gunzipSync(Buffer.from(doc.heap, 'base64'));
  const m = Mem.from(0x10000000, heap, 0x100000);
  const img = new Uint8Array(fs.readFileSync(ROOT + '/copy/fixtures/match/image-4.1.5.bin'));
  for (const [a, hx] of doc.image_changes) img.set(Buffer.from(hx, 'hex'), a - 0x00ab5000);
  m.addSegment(0x00ab5000, img);
  const sb = zlib.gunzipSync(Buffer.from(doc.standin[1], 'base64'));
  m.addSegment(doc.standin[0], new Uint8Array(sb));
  const got = Buffer.from(SW.packStatsRecord(m, doc.match));
  const orig = Buffer.from(doc.packed, 'hex'), saved = Buffer.from(doc.saved, 'hex');
  const diff = (a, b) => { const out = []; for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) out.push(i); return out; };
  const dOrig = diff(got, orig), dSave = diff(got, saved.subarray(0, 3806));
  console.log(`${doc.save} ${doc.id}: port ${got.length} bytes; vs original pack: ${dOrig.length} bytes differ${dOrig.length ? ' first ' + dOrig.slice(0, 8) : ''}; ` +
    `vs save record (first 3806 of ${saved.length}): ${dSave.length} bytes differ${dSave.length ? ' first ' + dSave.slice(0, 8) : ''}; ` +
    `original vs save: ${diff(orig, saved.subarray(0, 3806)).length} bytes differ; save tail ${saved.subarray(3806).toString('hex')}`);
}
