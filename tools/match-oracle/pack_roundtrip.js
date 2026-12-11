// P7-W: the JS pack against the original's bytes on real archives.
//
//   node tools/match-oracle/pack_roundtrip.js [--every K] [--flip] <dir|file.pkm> ...
//
// Each archive (.pkm; a directory: every match_*.pkm in it) is unpacked by
// the port (src/core/unpack.js, default input) and packed again by the port
// (src/io/pack.js). The original's MATCH::pack gives every real archive back
// byte for byte after its MATCH::unpack (compose_check.py roundtrip, P6-N1),
// so the archive itself is the original's pack of that MATCH: the port's
// file must equal it. Printed per directory: archives equal / tried, and the
// first differences. --flip changes one byte of the MATCH between unpack and
// pack (MATCH +0x40): a negative control, every archive must then differ.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '../..');
const U = require(path.join(ROOT, 'src/core/unpack.js'));
const { Mem } = require(path.join(ROOT, 'src/core/mem.js'));
const PK = require(path.join(ROOT, 'src/io/pack.js'));
const B = require(path.join(ROOT, 'src/core/build.js'));

const EMPTY_STRING = 0x00eedc64;
const MATCH_SIZE = 0xa0f90;

function scratch() {
  const m = new Mem(0x01000000, 0x01000000);
  // the exe's globals, zero (only the interned empty string node is used)
  m.addSegment(0x00ab5000, new Uint8Array(0x00f00000 - 0x00ab5000));
  m.w32(EMPTY_STRING, 0x00eed800);
  return m;
}

// poke: [[offset in MATCH, byte]...] set before the pack; warns counts the
// warning calls (008dabe4: byte +4 nonzero)
function roundtrip(bytes, flip, poke) {
  const m = scratch();
  const match = m.malloc(MATCH_SIZE);
  m.fill(match, MATCH_SIZE, 0);
  B.matchCtor(m, match, 0);
  const input = U.defaultInput();
  U.unpackArchive(m, match, bytes, { input });
  if (flip) m.w8(match + 0x40, m.u8(match + 0x40) ^ 1);
  for (const [o, v] of poke || []) m.w8(match + o, v);
  let warns = 0;
  const out = PK.pack(m, match, { input, version: bytes[9] | (bytes[10] << 8), onWarn: () => { warns++; } });
  let first = -1;
  const n = Math.max(out.length, bytes.length);
  for (let i = 0; i < n; i++) if (out[i] !== bytes[i]) { first = i; break; }
  return { ok: first < 0, first, got: out.length, want: bytes.length, warns };
}

function main(argv) {
  let every = 1, flip = false;
  const items = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--every') every = Number(argv[++i]);
    else if (argv[i] === '--flip') flip = true;
    else items.push(argv[i]);
  }
  let total = 0, bad = 0;
  for (const it of items) {
    const files = fs.statSync(it).isDirectory()
      ? fs.readdirSync(it).filter(f => /^match_\d+\.pkm$/.test(f)).sort((a, b) => parseInt(a.slice(6)) - parseInt(b.slice(6)))
        .filter((_, k) => k % every === 0).map(f => path.join(it, f))
      : [it];
    let ok = 0, err = 0;
    const firsts = [];
    for (const f of files) {
      const bytes = new Uint8Array(fs.readFileSync(f));
      if (bytes[0] !== 0) continue;
      let r;
      try { r = roundtrip(bytes, flip); } catch (e) { r = { ok: false, error: String(e && e.message || e) }; err++; }
      if (r.ok) ok++;
      else if (firsts.length < 5) firsts.push(`${path.basename(f)}: ` + (r.error || `differs at ${r.first} (${r.got} of ${r.want} bytes)`));
      total++;
      bad += !r.ok;
    }
    console.log(`${it}: ${ok}/${files.length} packed byte for byte` + (err ? `, ${err} errors` : '') +
      (firsts.length ? '\n  ' + firsts.join('\n  ') : ''));
  }
  console.log(`total: ${total - bad}/${total}`);
  return bad ? 1 : 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { roundtrip };
