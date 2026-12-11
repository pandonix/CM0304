// P6-O1: make a match with human touchline commands for the Unicorn check
// (tools/match-oracle/command_inject.py runs the original on what this writes).
//
//   node tools/match-oracle/command_make.js <wholejs dir with pre.json.gz> <out dir> '<json>'
//     json: { side, from: tick, commands: [...] }   (src/ui/commands.js lists the commands)
//
// The port builds the kick-off from the archive (match-world.js buildFromPkm),
// plays to the first stop at or after `from` where the session would halt a
// waiting tactics screen (match-commands.js stopAfterStep), builds the
// records of the commands, puts them on the live list (appendLive, the
// original's 008df590 path) and writes:
//   match.pkm   the archive with its change log replaced by the list's
//               records packed (the original's session packs the MATCH the
//               same way before it replays it: 005b11e0)
//   live.json   the live match played on to the end: result, tick, the
//               MATCH_STATS pack at full time, per-tick rows
// The written archive's log is checked to read back to the same records.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const ROOT = path.resolve(__dirname, '../..');
const W = require(path.join(ROOT, 'src/io/match-world.js'));
const MC = require(path.join(ROOT, 'src/io/match-commands.js'));

function main(argv) {
  const [dir, out, spec] = argv;
  const want = JSON.parse(spec);
  const pre = W.readDoc(path.join(dir, 'pre.json.gz'));
  const pkm = new Uint8Array(fs.readFileSync(path.join(ROOT, pre.pkm)));
  const B = W.buildFromPkm(pre, pkm);
  const m = B.m, mt = B.match;
  const before = MC.listRecords(m, mt);
  const logLen = MC.packRecords(before).length;
  if (Buffer.compare(Buffer.from(MC.packRecords(before)), Buffer.from(pkm.subarray(pkm.length - logLen))) !== 0) {
    throw new Error('the archive log does not pack back to its own bytes');
  }
  const rows = [];
  let v = 1, stop = null;
  while (v === 1) {
    rows.push(W.row(m, mt).slice(0, 5));
    v = W.playTick(m, mt);
    const s = MC.stopAfterStep(m, mt);
    if (s && s.haltsWaiting && s.tick >= want.from) { stop = s; break; }
  }
  if (!stop) throw new Error('no stop after ' + want.from);
  const state = MC.teamState(m, mt, want.side);
  const recs = MC.buildRecords(m, mt, want.side, stop.tick, want.commands);
  MC.appendLive(m, mt, recs);
  const after = MC.listRecords(m, mt);
  const log = MC.packRecords(after);
  const outPkm = new Uint8Array(pkm.length - logLen + log.length);
  outPkm.set(pkm.subarray(0, pkm.length - logLen), 0);
  outPkm.set(log, pkm.length - logLen);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'match.pkm'), outPkm);
  // read back: the new archive's log gives the same records
  const B2 = W.buildFromPkm(pre, outPkm);
  const back = MC.packRecords(MC.listRecords(B2.m, B2.match));
  if (Buffer.compare(Buffer.from(back), Buffer.from(log)) !== 0) throw new Error('written log does not read back');
  // play the live match on
  const stamps = () => [0, 1].map(s => m.i32(m.u32(m.u32(mt + 0x88 + 4 * s) + 0x444) + 0x8ec));
  const stampAt = stamps();
  let applied = null;
  while (v === 1) {
    rows.push(W.row(m, mt).slice(0, 5));
    v = W.playTick(m, mt);
    if (applied === null && m.i32(mt + 0xb0) > stop.tick) applied = stamps()[want.side] !== stampAt[want.side];
  }
  const doc = {
    format: 'p6-o1-live-1', save: pre.save, id: pre.id, side: want.side, stop, commands: want.commands,
    records: recs.map(r => Object.assign({}, r, r.tactics ? { tactics: Buffer.from(r.tactics).toString('hex') } : {})),
    state_before: state, applied, result: W.result(m, mt), ticks: rows.length,
    pack_full_time: Buffer.from(W.packStats(m, mt)).toString('hex'),
    rows_crc: zlib.crc32(Buffer.from(JSON.stringify(rows))) >>> 0,
    rows,
  };
  fs.writeFileSync(path.join(out, 'live.json'), JSON.stringify(doc));
  console.log(JSON.stringify({ stop, records: recs.map(r => `${r.kind}@${r.tick}/${r.side}`), applied, result: doc.result, ticks: doc.ticks,
    log_bytes: log.length }));
  return doc;
}

if (require.main === module) main(process.argv.slice(2));
module.exports = { main };
