// P7-W: the port's MATCH::pack after a whole match, against the original's.
//
//   node tools/match-oracle/pack_end_check.js [--flip K] <copy/pack/end/<dir>.json> ...
//
// The original's side (groups_pack.py end): the full-time state of the
// original (copy/wholejs/<dir>/state-end.json.gz) packed by MATCH::pack,
// then its post-match step 008ddb30 and the pack again. The port's side is
// the port alone, as the play page would run it: the kick-off built from the
// .pkm (match-world.js buildFromPkm), the match played to its end, packed
// (src/io/pack.js with the kick-off's unpack input), the post-match step
// (post-match.js afterMatch, 008ddb30, as match-world.js postMatch runs it,
// without the archive id the game files afterwards) and packed again. Both packs must equal the
// original's byte for byte. --flip K changes byte K of the port's first pack:
// a negative control.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '../..');
const W = require(path.join(ROOT, 'src/io/match-world.js'));
const PK = require(path.join(ROOT, 'src/io/pack.js'));

function firstDiff(a, b) {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i;
  return -1;
}

function check(file, flip) {
  const orig = JSON.parse(fs.readFileSync(file, 'utf8'));
  const dir = path.join(ROOT, 'copy', 'wholejs', orig.dir);
  const pre = W.readDoc(path.join(dir, 'pre.json.gz'));
  const pkm = new Uint8Array(fs.readFileSync(path.join(ROOT, pre.pkm)));
  const t0 = Date.now();
  const B = W.buildFromPkm(pre, pkm);
  const m = B.m, mt = B.match;
  let ticks = 0;
  for (;;) { ticks++; if (W.playTick(m, mt) !== 1) break; }
  const warnings = [];
  const opts = { input: B.input, onWarn: t => warnings.push(t) };
  const ft = PK.packBody(m, mt, opts);
  if (flip !== null) ft[flip] ^= 1;
  // the original's side ran 008ddb30 alone: so does the port here (the
  // game's step then files the archive id into RESULT +0x64, 007e04a0,
  // which postMatch adds; the pack writes that field as it is)
  const PM = require(path.join(ROOT, 'src/core/post-match.js'));
  const { withLog } = require(path.join(ROOT, 'src/test/ports-p3m3.js'));
  W.serveRecordUids(m);
  withLog(m, mt, () => PM.afterMatch(m, mt));
  const pm = PK.packBody(m, mt, opts);
  const want = [Buffer.from(orig.full_time, 'hex'), Buffer.from(orig.after_post_match, 'hex')];
  const d = [firstDiff(ft, want[0]), firstDiff(pm, want[1])];
  return { dir: orig.dir, ticks, seconds: (Date.now() - t0) / 1000, bytes: [ft.length, pm.length],
    full_time: d[0], after_post_match: d[1], step_changed_pack: firstDiff(want[0], want[1]) >= 0,
    set_up_warning: warnings.length, ok: d[0] < 0 && d[1] < 0 };
}

function main(argv) {
  let flip = null;
  const files = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--flip') flip = Number(argv[++i]);
    else files.push(argv[i]);
  }
  let bad = 0;
  for (const f of files) {
    let r;
    try { r = check(f, flip); } catch (e) { r = { dir: path.basename(f), ok: false, error: String(e && e.stack || e).split('\n').slice(0, 4).join(' | ') }; }
    bad += !r.ok;
    console.log(JSON.stringify(r));
  }
  console.log(`total: ${files.length - bad}/${files.length} equal to the original's pack (full time and after the post-match step)`);
  return bad ? 1 : 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
