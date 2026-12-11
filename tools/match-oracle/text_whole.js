// P7-T: the JS side of text_whole.py. From the original's first loop head
// (snap.json.gz) the port plays the match with the commentary table built
// by the JS loader (src/io/event-config.js from data/match events/
// events.cfg, Chinese), never the table in the snapshot's memory, and is
// compared with the original that played with the table its own loader
// built (008ef950 in Unicorn):
//   * every loop head: tick, clock, state bits, goals, heap end and the crc
//     of the match objects (the MATCH holds the commentary records and the
//     commentary RANDOM, so variants and the sound queue are in it);
//   * the original's whole-memory fingerprints at its chosen ticks;
//   * at full time: every commentary record (24 bytes each) and the
//     commentary RANDOM, and the lines the records give (INGAME text of the
//     variant, the original table's against ours, for the counts).
//
//   node tools/match-oracle/text_whole.js copy/wholejs-text/<dir> [--json]
//        [--flip-variant K]   negative control: variant of record K + 1
//        [--page-table]       the table the page's engine worker uses today
//                             (src/io/engine-world.js eventTable) instead
//
// --flip-variant changes the JS table's answer for the code of record K so
// a second variant is drawn: the check must then fail.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..', '..');
const W = require(path.join(ROOT, 'src/io/match-world.js'));
const EC = require(path.join(ROOT, 'src/io/event-config.js'));
const S = require(path.join(ROOT, 'src/core/simulate.js'));
const { withLog } = require(path.join(ROOT, 'src/test/ports-p3m3.js'));

const CFG = path.join(ROOT, 'copy/CM0304-MC/data/match events/events.cfg');
const FIELDS = ['tick', 'clock', 'flags', 'home', 'away', 'brk', 'objects_crc'];

function readCfg() {
  let t = fs.readFileSync(CFG).toString('utf16le');
  if (t.charCodeAt(0) === 0xfeff) t = t.slice(1);
  return EC.loadConfig(t, 'CHINESE_SIMPLIFIED');
}

function fullDiff(got, want) {
  const out = [];
  for (const k of ['brk', 'heap', 'image', 'standin']) if (got[k] !== want[k]) out.push(k);
  return out;
}

// P7-T2: the original's 008ecb60 output (text.records: per record
// [returned, lines, [text...], ...]) against src/ui/text-builder.js on the
// same records and the port's memory m (the same state: full time for
// orig.text, the first loop head for text-kick.json.gz).
function compareText(m, mt, events, text, cfg, nameOpts) {
  const TB = (nameOpts && nameOpts.TB) || require(path.join(ROOT, 'src/ui/text-builder.js'));
  // P7-T3: the teams' and the competition's names as the original's
  // formatter wrote them (text_whole.py builder_names)
  const nm = text.names || {};
  const teams = new Map([[m.u32(mt + 0x88), nm.team0], [m.u32(mt + 0x8c), nm.team1]]);
  const comp = m.u32(mt + 0x18);
  const names = TB.memoryNames(m, Object.assign({
    teamName: t => (typeof teams.get(t) === 'string' ? teams.get(t) : null),
    compName: c => (c === comp && typeof nm.comp === 'string' ? nm.comp : null),
  }, nameOpts || {}));
  const t = { records: 0, original_lines: 0, lines_equal: 0, records_equal: 0, returned_differs: 0, errors: 0, examples: [] };
  text.records.forEach((o, k) => {
    if (!Array.isArray(o)) { t.errors++; return; }
    t.records++;
    const b = Buffer.from(events[k], 'hex');
    const state = {};
    const got = TB.build(m, mt, b, cfg, text.flags || 1, names, { state });
    if (state.unclosed) { t.unclosed = (t.unclosed || 0) + 1; t.records--; return; }   // not compared: see text_cases.js
    const want = o[0] ? o[2].slice(0, o[1]) : null;
    const have = got ? got.lines : null;
    if ((want === null) !== (have === null)) { t.returned_differs++; if (t.examples.length < 12) t.examples.push({ k, want, have }); return; }
    if (want === null) { t.records_equal++; return; }
    t.original_lines += want.length;
    let eq = want.length === have.length;
    for (let j = 0; j < want.length; j++) { if (have[j] === want[j]) t.lines_equal++; else eq = false; }
    if (eq) t.records_equal++;
    else if (t.examples.length < 12) t.examples.push({ k, code: b.readInt16LE(0) - 8000, want, have });
  });
  return t;
}

// The text check alone at the first loop head (text_whole.py --text-only).
function kick(dir, opts = {}) {
  const snap = W.readDoc(path.join(dir, 'snap.json.gz'));
  const orig = W.readDoc(path.join(dir, 'orig.json.gz'));
  const tk = W.readDoc(path.join(dir, 'text-kick.json.gz'));
  const { m, match: mt } = W.loadWorld(snap);
  const rep = { dir: path.basename(dir), text: compareText(m, mt, orig.events, tk.text, readCfg(), Object.assign({}, opts.names, opts.TB ? { TB: opts.TB } : {})) };
  if (tk.formation) rep.formation = compareFormation(m, mt, tk.formation, opts.TB);
  return rep;
}

// 00969b70 run alone (text_whole.py formation_runs): both tactics objects,
// each code, the flags byte as it is and with bit 0 set.
function compareFormation(m, mt, runs, TBo) {
  const TB = TBo || require(path.join(ROOT, 'src/ui/text-builder.js'));
  const f = { runs: 0, equal: 0, errors: 0, counted: 0, examples: [] };
  for (const [side, fl, code, want] of runs) {
    if (typeof want !== 'string') { f.errors++; continue; }
    f.runs++;
    const tac = m.u32(m.u32(mt + 0x88 + 4 * side) + 0x444);
    const keep = m.u8(tac + 0x878);
    m.w8(tac + 0x878, fl);
    const have = TB.formation(m, tac, code);
    m.w8(tac + 0x878, keep);
    if (have === want) f.equal++;
    else if (f.examples.length < 8) f.examples.push({ side, fl, code, want, have });
    if (/^\d-/.test(want) && (fl & 3)) f.counted++;
  }
  return f;
}

function run(dir, opts = {}) {
  const snap = W.readDoc(path.join(dir, 'snap.json.gz'));
  const orig = W.readDoc(path.join(dir, 'orig.json.gz'));
  const { m, match: mt } = W.loadWorld(snap);
  const cfg = readCfg();
  let table = EC.eventTable(cfg);
  if (opts.pageTable) {
    // the table the page's engine worker uses today (engine-world.js: the
    // Chinese weights, no sound names)
    const EW = require(path.join(ROOT, 'src/io/engine-world.js'));
    let t = fs.readFileSync(CFG).toString('utf16le');
    if (t.charCodeAt(0) === 0xfeff) t = t.slice(1);
    table = EW.eventTable(EW.parseEventWeights(t));
  }
  let flipCode = null;
  if (opts.flipVariant !== undefined && opts.flipVariant !== null) {
    flipCode = (Buffer.from(orig.events[opts.flipVariant], 'hex').readInt16LE(0) - 0x1f40) | 0;
  }
  const tbl = flipCode === null ? table : {
    get: i => (i === flipCode ? { ...table.get(i), variants: 2, total: 2, weight: () => 1 } : table.get(i)),
    bytes: table.bytes,
  };
  const rep = { dir: path.basename(dir), ticks: 0, loop_heads: orig.ticks.length, first_divergence: null,
    full_checks: 0, full_mismatches: 0, gap: null };
  let i = 0, ended = false;
  const t0 = Date.now();
  for (;;) {
    const r = W.row(m, mt);
    const w = orig.ticks[i];
    if (!w) { if (!rep.first_divergence) rep.first_divergence = { loop_head: i, why: ['original had ended'] }; }
    else {
      const d = [];
      for (let k = 0; k < FIELDS.length; k++) if (r[k] !== w[k]) d.push(`${FIELDS[k]} ${r[k]} vs ${w[k]}`);
      if (d.length && !rep.first_divergence) rep.first_divergence = { loop_head: i, tick: w[0], why: d };
      const f = orig.full[String(w[0])];
      if (f && r[0] === w[0]) {
        rep.full_checks++;
        if (fullDiff(W.fullFp(m, mt), f).length) rep.full_mismatches++;
      }
    }
    if (rep.first_divergence && opts.stopEarly) break;
    let v;
    try {
      const t = m.i32(mt + 0xb0);
      m.eventTable = tbl;
      v = withLog(m, mt, () => S.simulate(m, mt >>> 0, 5, -1, -1, -1, (t + 1) | 0));
    } catch (e) {
      rep.gap = { tick: r[0], error: String(e && e.message || e) };
      break;
    }
    i++;
    rep.ticks++;
    if (v !== 1) { ended = true; break; }
  }
  rep.ended = ended;
  if (ended) {
    const er = W.row(m, mt);
    const d = [];
    for (let k = 0; k < FIELDS.length; k++) if (er[k] !== orig.end.row[k]) d.push(FIELDS[k]);
    rep.end_row = d.length ? d : 'equal';
    rep.end_full = fullDiff(W.fullFp(m, mt), orig.end.full);
    if (i !== orig.ticks.length && !rep.first_divergence) rep.first_divergence = { loop_head: i, why: ['length'] };
  }
  // the commentary records and the commentary RANDOM at full time
  const h = (mt + 0x5eec) >>> 0;
  const n = m.i16(h + 0x3a980);
  const mine = [];
  for (let k = 0; k < n; k++) mine.push(Buffer.from(Array.from({ length: 0x18 }, (_, j) => m.u8((h + 0x18 * k + j) >>> 0))).toString('hex'));
  let same = 0, firstDiff = null;
  for (let k = 0; k < Math.max(n, orig.events.length); k++) {
    if (mine[k] === orig.events[k]) same++;
    else if (firstDiff === null) firstDiff = k;
  }
  const rnd = Buffer.from(Array.from({ length: 0x9d4 }, (_, j) => m.u8((h + 0x3b4e8 + j) >>> 0))).toString('hex');
  // lines shown (skipping silent events, events.cfg byte +1) and the
  // variants that had a choice
  let lines = 0, chosen = 0, multi = 0, silent = 0;
  for (const hx of orig.events) {
    const b = Buffer.from(hx, 'hex');
    const id = (b.readInt16LE(0) - 0x1f40) | 0;
    const rec = cfg.records[id];
    if (!rec) continue;
    if (rec.bytes[1]) { silent++; continue; }
    lines++;
    if (rec.variants.length > 1) { multi++; if (b.readInt16LE(2) !== 0) chosen++; }
  }
  rep.events = { original: orig.events.length, port: n, equal: same, first_difference: firstDiff,
    shown: lines, silent, with_choice: multi, variant_not_first: chosen };
  rep.commentary_random = rnd === orig.commentary_random ? 'equal' : 'differs';
  // P7-T2: the text: the original's 008ecb60 on every record at full time
  // (orig.text, flags 1) against src/ui/text-builder.js on the same record
  // and the port's own memory at full time
  if (orig.text && orig.text.records) rep.text = compareText(m, mt, orig.events, orig.text, cfg, opts.names);
  rep.result = W.result(m, mt);
  rep.original_result = orig.result;
  rep.seconds = (Date.now() - t0) / 1000;
  rep.ok = !rep.first_divergence && rep.full_mismatches === 0 && !rep.gap && ended &&
    rep.end_row === 'equal' && rep.end_full.length === 0 && same === n && n === orig.events.length &&
    rep.commentary_random === 'equal' && (!rep.text || (rep.text.records_equal === rep.text.records && !rep.text.errors));
  return rep;
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const dir = argv.find(a => !a.startsWith('--') && !/^\d+$/.test(a));
  if (argv.includes('--kick')) {
    const r = kick(dir);
    console.log(JSON.stringify(r));
    process.exit(r.text.records_equal === r.text.records && !r.text.errors ? 0 : 1);
  }
  const k = argv.indexOf('--flip-variant');
  const rep = run(dir, { flipVariant: k >= 0 ? Number(argv[k + 1]) : null, stopEarly: argv.includes('--stop-early'), pageTable: argv.includes('--page-table') });
  if (argv.includes('--json')) console.log(JSON.stringify(rep));
  else {
    console.log(`${rep.dir}: ${rep.ok ? 'OK' : 'DIFFERS'}; loop heads ${rep.ticks}/${rep.loop_heads}` +
      (rep.first_divergence ? ` first divergence ${JSON.stringify(rep.first_divergence)}` : ' all equal') +
      `; full checks ${rep.full_checks} mismatches ${rep.full_mismatches}; end ${JSON.stringify(rep.end_row)} ${JSON.stringify(rep.end_full)}` +
      `; events ${JSON.stringify(rep.events)}; commentary RANDOM ${rep.commentary_random}; score ${rep.result.score} (orig ${rep.original_result.score})` +
      (rep.gap ? `; GAP ${JSON.stringify(rep.gap)}` : '') + `; ${rep.seconds} s`);
  }
  process.exitCode = rep.ok ? 0 : 1;
}
module.exports = { run, readCfg, kick, compareText };
