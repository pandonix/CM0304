// P7-T4: which tactic-change kinds the archives on disk carry. Every .pkm
// under the given folders is unpacked by the port (src/core/unpack.js,
// default input, the same scratch memory as pack_roundtrip.js) and the
// change list the MATCH ends with (+0x4276c: storage +4, i16 count +8; each
// record's kind at +4, 008e2610) is counted by kind. Read-only.
//
//   node tools/match-oracle/unpack_kinds.js [--json] <dir> ...
//
// Archives with identical bytes are counted once more as "unique".
// Reverse control: --self-test builds an archive with a kind 6 record
// appended (0095caf0 header + one byte, 0095cd30) and checks it is counted.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ROOT = path.resolve(__dirname, '../..');
const U = require(path.join(ROOT, 'src/core/unpack.js'));
const { Mem } = require(path.join(ROOT, 'src/core/mem.js'));
const B = require(path.join(ROOT, 'src/core/build.js'));

const EMPTY_STRING = 0x00eedc64;
const MATCH_SIZE = 0xa0f90;

function kinds(bytes) {
  const m = new Mem(0x01000000, 0x01000000);
  m.addSegment(0x00ab5000, new Uint8Array(0x00f00000 - 0x00ab5000));
  m.w32(EMPTY_STRING, 0x00eed800);
  const match = m.malloc(MATCH_SIZE);
  m.fill(match, MATCH_SIZE, 0);
  B.matchCtor(m, match, 0);
  U.unpackArchive(m, match, bytes, { input: U.defaultInput() });
  const list = match + 0x4276c;
  const n = m.i16(list + 8), st = m.u32(list + 4);
  const out = [];
  for (let i = 0; i < n; i++) out.push(m.u8(m.u32(st + 4 * i) + 4));
  return out;
}

function walk(dir, acc) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc);
    else if (e.isFile() && e.name.endsWith('.pkm')) acc.push(p);
  }
  return acc;
}

function selfTest() {
  const f = path.join(ROOT, 'copy/replay/222/members/match_1051.pkm');
  const b = fs.readFileSync(f);
  const before = kinds(new Uint8Array(b)).filter(k => k === 6).length;
  const extra = Buffer.from([6, 0, 0, 0, 0, 0, 0]);      // kind 6, id 0, side 0, payload u8
  const after = kinds(new Uint8Array(Buffer.concat([b, extra]))).filter(k => k === 6).length;
  console.log(`self-test: kind 6 records ${before} -> ${after} after appending one: ${after === before + 1 ? 'caught' : 'MISSED'}`);
  return after === before + 1;
}

function main(argv) {
  if (argv.includes('--self-test')) return selfTest() ? 0 : 1;
  const dirs = argv.filter(a => !a.startsWith('--'));
  const files = [];
  for (const d of dirs) walk(d, files);
  const total = {}, unique = {}, seen = new Set(), rare = [], errors = [];
  let archives = 0, uniq = 0;
  for (const f of files) {
    const bytes = fs.readFileSync(f);
    archives++;
    const h = crypto.createHash('sha1').update(bytes).digest('hex');
    const fresh = !seen.has(h);
    if (fresh) { seen.add(h); uniq++; }
    let ks;
    try { ks = kinds(new Uint8Array(bytes)); } catch (e) { errors.push(`${f}: ${e && e.message || e}`); continue; }
    for (const k of ks) {
      total[k] = (total[k] || 0) + 1;
      if (fresh) unique[k] = (unique[k] || 0) + 1;
    }
    if (ks.some(k => k === 3 || k === 5 || k === 6)) rare.push({ file: path.relative(ROOT, f), kinds: ks.filter(k => k === 3 || k === 5 || k === 6) });
  }
  const rep = { archives, unique: uniq, records_by_kind: total, unique_records_by_kind: unique, rare, errors: errors.length, error_examples: errors.slice(0, 5) };
  if (argv.includes('--json')) console.log(JSON.stringify(rep));
  else console.log(JSON.stringify(rep, null, 1));
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { kinds };
