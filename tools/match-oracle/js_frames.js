// P3-UI1: record a match's frames from the JS engine port, in the format
// tools/match-oracle/record_frames.py records from the original
// (window.CM_MATCH_FRAMES, played by src/ui/frame-driver.js).
//
//   node tools/match-oracle/js_frames.js copy/wholejs/<save>-<id>-<restore> [--pkm] [--out FILE]
//        [--ticks N] [--world FILE] [--from-world FILE] [--compare RECORDING]
//
// Stage A (default): the world is the original's state at the first loop
//   head (snap.json.gz). Stage B (--pkm): the port builds the kick-off from
//   the .pkm in the pre-match world (pre.json.gz, match-world.js
//   buildFromPkm). Then the port plays tick after tick (src/io/engine-world.js
//   playTick, the commentary event table from events.cfg as record_frames.py
//   installs it) and src/io/frames.js reads the frames at each loop head.
// --ticks N: stop after N loop heads (no end-of-match checks).
// --world FILE (with --pkm): also write the stage-B kick-off world for the
//   browser (src/ui/engine-driver.js, page option ?engine=<name>):
//   window.CM_ENGINE_WORLD = { segments, sizes, maps, nation handle uids,
//   event weights, names, the post-match inputs and the save's record }.
//   Derived from the original program and the save: keep it under copy/.
// --from-world FILE: play from such a world file instead (the page's path,
//   src/io/engine-world.js liveMatch, checked under node); at full time the
//   post-match step runs when the world carries its inputs (P3-UI2) and its
//   MATCH_STATS is compared with the world's target record.
// --compare RECORDING: compare the result with a recording (field by field,
//   every tick); exit code 1 when anything but source/seconds differs
//   (a world file without the save's record makes no save check, so
//   saveCheck is then not compared).
// tools/match-oracle/js_worlds.js writes and checks the worlds of the whole
// acceptance sample (and names international teams, see teamNames there).
//
// Names, club names, the referee and the save's record of the match do not
// come from engine memory; they are taken from record_frames.py --meta-only
// (Python, no Unicorn run), cached in copy/engine-worlds/meta/.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '../..');
const W = require(path.join(ROOT, 'src/io/match-world.js'));
const F = require(path.join(ROOT, 'src/io/frames.js'));
const EW = require(path.join(ROOT, 'src/io/engine-world.js'));
const EVENTS_CFG = path.join(ROOT, 'copy', 'CM0304-MC', 'data', 'match events', 'events.cfg');
const META_DIR = path.join(ROOT, 'copy', 'engine-worlds', 'meta');
const PYTHON = path.join(ROOT, 'copy', 'venv-oracle', 'bin', 'python');

function args(argv) {
  const a = { dir: null, pkm: false, out: null, ticks: -1, world: null, fromWorld: null, compare: null, quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === '--pkm') a.pkm = true;
    else if (v === '--out') a.out = argv[++i];
    else if (v === '--ticks') a.ticks = Number(argv[++i]);
    else if (v === '--world') a.world = argv[++i];
    else if (v === '--from-world') a.fromWorld = argv[++i];
    else if (v === '--compare') a.compare = argv[++i];
    else if (v === '--quiet') a.quiet = true;
    else if (!a.dir) a.dir = v;
    else throw new Error('unexpected argument ' + v);
  }
  if (!a.dir && !a.fromWorld) throw new Error('usage: js_frames.js <copy/wholejs/dir> [--pkm] [--out f] [--ticks N] [--world f] [--from-world f] [--compare rec]');
  if (a.world && !a.pkm) throw new Error('--world needs --pkm (the browser world is the stage-B kick-off)');
  return a;
}

function eventWeights() {
  if (!fs.existsSync(EVENTS_CFG)) throw new Error('missing ' + EVENTS_CFG + ' (the original game data)');
  return EW.parseEventWeights(new TextDecoder('utf-16le').decode(fs.readFileSync(EVENTS_CFG)));
}

// record_frames.py --meta-only for this archive, cached per save and id.
function loadMeta(pkmRel, save, id, clubs) {
  const file = path.join(META_DIR, `${save}-${id}.json`);
  if (fs.existsSync(file)) {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (clubs.every(c => String(c) in doc.clubs || doc.clubsAsked && doc.clubsAsked.includes(c))) return doc;
  }
  fs.mkdirSync(META_DIR, { recursive: true });
  execFileSync(PYTHON, ['-I', path.join(__dirname, 'record_frames.py'), path.join(ROOT, pkmRel), '--meta-only',
    '--clubs', clubs.join(','), '--out', file], { stdio: ['ignore', 'ignore', 'inherit'] });
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  doc.clubsAsked = clubs;
  fs.writeFileSync(file, JSON.stringify(doc));
  return doc;
}

const clubUids = (m, mt) => [m.i32(m.u32(mt + 0x88) + 0x440), m.i32(m.u32(mt + 0x8c) + 0x440)];
const gz64 = b => zlib.gzipSync(Buffer.from(b.buffer, b.byteOffset, b.byteLength), { level: 9 }).toString('base64');
const gunzip64 = s => new Uint8Array(zlib.gunzipSync(Buffer.from(s, 'base64')));
function usedLength(bytes) {
  let n = bytes.length;
  while (n > 0 && bytes[n - 1] === 0) n--;
  return n;
}

// The stage-B kick-off as the page loads it (engine-world.js fromDoc).
function serializeWorld(m, match, pre, extra) {
  const names = new Map([[m.heap, null], [m.image, 'image'], [m.standin, 'standin'], [m.handles, 'handles']]);
  const segments = m.segments.map(s => {
    const n = s === m.heap ? m.brk - m.heap.base : usedLength(s.bytes);
    return { name: names.get(s) || null, base: s.base, size: s.bytes.length, data: gz64(s.bytes.subarray(0, n)) };
  });
  let dbl = null;
  if (m.databaseLists) {
    dbl = {};
    for (const [a, recs] of m.databaseLists.lists) dbl[a] = Object.fromEntries(recs);
  }
  return Object.assign({
    format: 'cm-engine-world-1',
    note: 'derived from the original program and a save: do not commit or publish',
    match, brk: m.brk, sizes: [...m.sizes.entries()], segments, standinLen: m.standinLen,
    tacticLibrary: pre.tactic_library || null, databaseLists: dbl,
    // the competitions' nation handles and their uids (post-match step)
    handleUids: m.handleUids ? [...m.handleUids.entries()] : null,
  }, extra);
}

// The browser world of a stage-B kick-off (m, mt from buildFromPkm, before
// any tick) for the wholejs directory `dir`.
function worldDoc(m, mt, pre, dir, name, meta, weights) {
  return serializeWorld(m, mt, pre, {
    name, save: pre.save, archive: pre.id, restore: pre.restore, pkm: pre.pkm,
    meta: { names: meta.names, referee: meta.referee, clubs: meta.clubs,
      saved: meta.saved, saveRecord: meta.saveRecord, playerBytes: meta.playerBytes, playerTail: meta.playerTail },
    eventWeights: weights, replayReference: meta.replayReference || null,
    postMatch: postMatchInputs(dir, pre.save, pre.id, meta),
  });
}

// What the page needs to run the post-match step at full time (P3-UI2):
// the category the save filed the match under and the archive id, and the
// record the result must equal: the save's (its first 3806 bytes, the part
// MATCH_STATS packs), or, where the original's own replay does not give
// the save's record either (plan 9.1 R1, match-world.js comparePostMatch),
// the original's pack after its post-match step.
function postMatchInputs(dir, save, id, meta) {
  const c = W.archiveCategory(save, id);
  const out = { category: c.category, categoryKnown: c.known, compareBytes: W.STATS_RECORD, target: null, targetKind: null, r1: false };
  const op = dir ? path.join(dir, 'orig.json.gz') : null;
  const orig = op && fs.existsSync(op) ? W.readDoc(op) : null;
  const n = 2 * W.STATS_RECORD;
  if (orig && orig.saved) {
    const saved = orig.saved.slice(0, n), post = orig.pack_after_post_match.slice(0, n);
    out.r1 = saved !== post;
    out.target = out.r1 ? post : saved;
    out.targetKind = out.r1 ? 'original after post-match (R1)' : 'save';
  } else if (orig) {
    out.target = orig.pack_after_post_match.slice(0, n);
    out.targetKind = 'original after post-match (no saved record)';
  } else if (meta && meta.saved) {
    out.target = meta.saved.slice(0, n);
    out.targetKind = 'save';
  }
  return out;
}
function readWorldFile(file) {
  const text = fs.readFileSync(file, 'utf8');
  const i = text.indexOf('window.CM_ENGINE_WORLD = ');
  return JSON.parse(text.slice(i + 'window.CM_ENGINE_WORLD = '.length).replace(/;\s*$/, ''));
}
function writeJs(file, name, doc, who) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, `// Generated by ${who} from an original save and the\n// original program: do not commit or publish.\n` +
    `window.${name} = ${JSON.stringify(doc)};\n`);
  fs.renameSync(tmp, file);
}
function readRecording(file) {
  const text = fs.readFileSync(file, 'utf8');
  const i = text.indexOf('window.CM_MATCH_FRAMES = ');
  return JSON.parse(text.slice(i + 'window.CM_MATCH_FRAMES = '.length).replace(/;\s*$/, ''));
}

// Field-by-field comparison of two recordings. Arrays of per-tick rows are
// compared row by row; the first differing row of each field is reported.
const SESSION_ONLY = new Set(['highlights', 'highlightFields', 'quiet', 'fixture', 'possession', 'captains', 'pitchNames', 'iconKits', 'refCalls', 'sound', 'crowdSides']);
function compareRecordings(got, want, opts = {}) {
  const skip = new Set(['source', 'seconds'].concat(opts.skip || []));
  const out = {};
  const keys = new Set(Object.keys(want).concat(Object.keys(got)));
  for (const k of keys) {
    if (skip.has(k)) continue;
    // the session's highlight lists and quiet-tick flags (P3-UI5) are not
    // in record_frames.py's recordings; compared only where both have them
    if (SESSION_ONLY.has(k) && !(k in want)) continue;
    let a = got[k];
    const b = want[k];
    // P7-L: the stadium's goal depth (+0x20) joined the pitch; recordings
    // made before it compare without it
    if (k === 'pitch' && a && b && !('goalDepth' in b)) { a = Object.assign({}, a); delete a.goalDepth; }
    if (Array.isArray(a) && Array.isArray(b) && a.length && Array.isArray(b[0])) {
      let first = -1, count = 0;
      const n = Math.max(a.length, b.length);
      for (let i = 0; i < n; i++) {
        if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) { count++; if (first < 0) first = i; }
      }
      out[k] = count ? { rows: [a.length, b.length], differing: count, first, got: JSON.stringify(a[first]).slice(0, 300), want: JSON.stringify(b[first]).slice(0, 300) }
        : { rows: a.length, equal: true };
    } else {
      const sa = JSON.stringify(a), sb = JSON.stringify(b);
      out[k] = sa === sb ? { equal: true } : { equal: false, got: String(sa).slice(0, 300), want: String(sb).slice(0, 300) };
    }
  }
  return out;
}

function main(argv) {
  const a = args(argv);
  const t0 = Date.now();
  let m, mt, pre = null, save, id, restore, pkmRel, stage, meta, weights, reference = null;
  if (a.fromWorld && a.ticks < 0) return fromWorldMain(a, t0);
  if (a.fromWorld) {
    const wd = readWorldFile(a.fromWorld);
    ({ m, match: mt } = EW.fromDoc(wd, gunzip64));
    ({ save, archive: id, restore } = wd);
    stage = 'B (from the browser world file)';
    meta = wd.meta; weights = wd.eventWeights; reference = wd.replayReference || null;
  } else {
    pre = W.readDoc(path.join(a.dir, 'pre.json.gz'));
    ({ save, id, restore } = pre);
    pkmRel = pre.pkm;
    if (a.pkm) {
      const pkm = new Uint8Array(fs.readFileSync(path.join(ROOT, pre.pkm)));
      ({ m, match: mt } = W.buildFromPkm(pre, pkm));
      stage = 'B (kick-off built from the .pkm)';
    } else {
      ({ m, match: mt } = W.loadWorld(W.readDoc(path.join(a.dir, 'snap.json.gz'))));
      stage = 'A (the original\'s kick-off state)';
    }
    meta = loadMeta(pkmRel, save, id, clubUids(m, mt));
    weights = eventWeights();
    reference = meta.replayReference || null;
  }
  const table = EW.eventTable(weights);
  if (a.world) {
    const name = path.basename(a.world).replace(/\.js$/, '');
    writeJs(a.world, 'CM_ENGINE_WORLD', worldDoc(m, mt, pre, a.dir, name, meta, weights), 'tools/match-oracle/js_frames.js --world');
  }
  const tBuild = Date.now() - t0;
  const rec = F.recorder(m, mt, { meta, save, archive: id,
    source: `${save} match_${id}.pkm, JS engine port, stage ${stage} (tools/match-oracle/js_frames.js)` });
  let status = 'ok', heads = 0;
  const t1 = Date.now();
  for (;;) {
    if (a.ticks >= 0 && heads >= a.ticks) { status = `stopped after ${heads} loop heads (--ticks)`; break; }
    rec.loopHead();
    heads++;
    let v;
    try { v = EW.playTick(m, mt, table); } catch (e) { status = `engine stopped: ${e && e.message || e}`; break; }
    if (v !== 1) break;
  }
  const tPlay = Date.now() - t1;
  const res = F.result(m, mt);
  const doc = rec.finish({ status, result: res, check: F.checkAgainst(reference, Object.assign({}, res, { status })) });
  if (status === 'ok' && a.ticks < 0 && !a.fromWorld) {
    // the save's own record after the post-match step, as record_frames.py
    // compare_with_save does it (the step is the port's, PM1)
    const { postMatch } = require('./postmatch_check.js');
    try {
      const packed = postMatch(m, mt, save, id);
      doc.saveCheck = F.saveCheck(doc, packed, meta);
    } catch (e) { doc.saveCheck = { summary: `post-match step failed: ${e && e.message || e}` }; }
  }
  return report(a, doc, status, heads, t0, tBuild, tPlay, null);
}

// --from-world without --ticks: the page's own path (engine-world.js
// liveMatch, as src/ui/engine-driver.js runs it in a Web Worker), with the
// post-match step and the save check when the world carries their inputs.
function fromWorldMain(a, t0) {
  const wd = readWorldFile(a.fromWorld);
  const live = EW.liveMatch(wd, gunzip64, {
    source: `${wd.save} match_${wd.archive}.pkm, JS engine port, stage B (from the browser world file) (tools/match-oracle/js_frames.js)` });
  const t1 = Date.now();
  while (live.playOne()) { /* to the end */ }
  const tPlay = Date.now() - t1;
  const tBuild = t1 - t0;
  const status = live.doc.result.status;
  return report(a, live.doc, status, live.cost.ticks, t0, tBuild, tPlay, live.postMatch);
}

function report(a, doc, status, heads, t0, tBuild, tPlay, postMatch) {
  const save = doc.save, id = doc.archive;
  doc.seconds = Math.round((Date.now() - t0) / 100) / 10;
  const out = a.out || path.join(ROOT, 'copy', 'match-frames', `${save}-${id}-js${a.pkm || a.fromWorld ? 'b' : 'a'}.js`);
  writeJs(out, 'CM_MATCH_FRAMES', doc, 'tools/match-oracle/js_frames.js');
  const r = doc.result;
  const lines = [`${out}: ${doc.frames.length} frames, ${doc.events.length} events, ${r.score.join('-')}, ${status}, check ${JSON.stringify(doc.check)}, ` +
    `save ${doc.saveCheck && doc.saveCheck.summary}; build ${tBuild / 1000} s, play+frames ${tPlay / 1000} s ` +
    `(${(tPlay / Math.max(heads, 1)).toFixed(3)} ms per tick)`];
  if (postMatch) {
    const p = postMatch;
    lines.push(p.ran ? `post-match step (category ${p.category}${p.categoryKnown ? '' : ', not in the save'}): MATCH_STATS ` +
      (p.vsTarget ? `vs ${p.target} ${p.vsTarget.bytes} bytes differ${p.vsTarget.bytes ? ' (' + p.vsTarget.runs.join(' ') + ')' : ''}` : 'packed, no target record')
      : `post-match step not run: ${p.error || p.why}`);
  }
  let bad = 0;
  if (a.compare) {
    const want = readRecording(a.compare);
    let cmpGot = doc;
    if (a.ticks >= 0) {
      // only what both have seen: rows up to the last loop head's tick
      const last = doc.frames.length ? doc.frames[doc.frames.length - 1][0] : -1;
      const cut = d => {
        const o = Object.assign({}, d);
        for (const k of Object.keys(o)) {
          if (k === 'events') o[k] = o[k].filter(e => e[2] < last);
          else if (Array.isArray(o[k]) && Array.isArray(o[k][0]) && typeof o[k][0][0] === 'number') o[k] = o[k].filter(r => r[0] <= last);
        }
        return o;
      };
      cmpGot = cut(doc);
      Object.assign(want, cut(want));
    }
    // a world file without the save's record cannot make the save check
    const noSave = a.fromWorld && !(doc.saveCheck && doc.saveCheck.packRuns);
    const cmp = compareRecordings(cmpGot, want, { skip: a.ticks >= 0 ? ['result', 'check', 'saveCheck', 'statsSlots', 'playerOfMatch', 'commentaryColours']
      : noSave ? ['saveCheck'] : [] });
    for (const [k, v] of Object.entries(cmp)) {
      const ok = v.equal === true;
      if (!ok) bad++;
      lines.push(`  ${ok ? 'equal  ' : 'DIFFERS'} ${k}${v.rows !== undefined ? ` (${Array.isArray(v.rows) ? v.rows.join(' vs ') : v.rows} rows${v.differing ? `, ${v.differing} differ, first at ${v.first}` : ''})` : ''}` +
        (ok ? '' : `\n      got  ${v.got}\n      want ${v.want}`));
    }
    lines.push(bad ? `${bad} fields differ` : 'every field equal (source and seconds aside)');
  }
  if (postMatch && postMatch.ran === false && postMatch.error) bad++;
  if (postMatch && postMatch.vsTarget && postMatch.vsTarget.bytes) bad++;
  if (!a.quiet) console.log(lines.join('\n'));
  return { doc, bad, status, postMatch };
}

if (require.main === module) {
  const r = main(process.argv.slice(2));
  process.exitCode = r.bad || !/^ok$|^stopped/.test(r.status) ? 1 : 0;
}

module.exports = { main, compareRecordings, readRecording, readWorldFile, serializeWorld, worldDoc, postMatchInputs, eventWeights, loadMeta, writeJs, clubUids, gunzip64 };
