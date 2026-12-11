// P7-T3: the JS side of text_cases.py. Loads the match's first loop head
// (copy/wholejs-text/<save>-<id>-<restore>/snap.json.gz, the state the
// Unicorn run used) and runs src/ui/text-builder.js on everything the
// original was run on there: the match's records with each flag set, every
// variant of every event (--all-events), the hand-made cases of
// groups_text.py (same texts written into the event, same record, flags,
// colour arrays, kit source and memory patches) and 00969b70 under its
// patches. Compared per run: returned, line count, lines, both colour
// arrays, the flag byte and the record after the call.
//
// Team and competition names are inputs of the builder (the original asks
// the clubs' and the competition's database records, which the snapshot
// does not hold): they are taken from the original's own runs of the cases
// "name team 0", "name team 1" and "name comp".
//
//   node tools/match-oracle/text_cases.js [copy/p7t3/cases/<save>-<id>.json.gz ...] [--json]
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..', '..');
const W = require(path.join(ROOT, 'src/io/match-world.js'));
const DIR = path.join(ROOT, 'copy/p7t3/cases');
const FILL = 0x5a5a5a5a;

let TB = require(path.join(ROOT, 'src/ui/text-builder.js'));
let cfgCache = null;
function readCfg() {
  if (!cfgCache) cfgCache = require(path.join(ROOT, 'tools/match-oracle/text_whole.js')).readCfg();
  return cfgCache;
}

function resolve(m, mt, where) {
  const p = where.split(':');
  if (p[0] === 'match') return mt;
  const team = m.u32(mt + 0x88 + 4 * Number(p[1]));
  if (p[0] === 'team') return team;
  if (p[0] === 'club') return m.u32(team + 0x4a8);
  if (p[0] === 'tac') return m.u32(team + 0x444);
  const per = m.u32(team + 0x4cc + 4 * Number(p[2]));
  if (p[0] === 'p') return per;
  if (p[0] === 'name') return m.u32(per + 0x788);
  throw new Error(where);
}
function apply(m, mt, patches) {
  const undo = [];
  for (const [where, off, size, value] of patches || []) {
    const a = (resolve(m, mt, where) + off) >>> 0;
    const old = [];
    for (let k = 0; k < size; k++) old.push(m.u8(a + k));
    undo.push([a, old]);
    let v = BigInt.asUintN(8 * size, BigInt(value));
    for (let k = 0; k < size; k++) { m.w8(a + k, Number(v & 0xffn)); v >>= 8n; }
  }
  return undo;
}
function undoAll(m, undo) {
  for (const [a, old] of undo.reverse()) old.forEach((b, k) => m.w8(a + k, b));
}

function world(doc) {
  const dir = path.join(ROOT, 'copy/wholejs-text', `${doc.save}-${doc.id}-${doc.restore}`);
  return W.loadWorld(W.readDoc(path.join(dir, 'snap.json.gz')));
}

// One call of the port, in the original's output shape.
function runOne(m, mt, cfg, names, recHex, flags, kits, cols) {
  const rec = Buffer.from(recHex, 'hex');
  const colA = cols ? cols.slice(0, 10) : new Array(10).fill(FILL);
  const colB = cols ? cols.slice(10, 20) : new Array(10).fill(FILL);
  const state = {};
  const r = TB.build(m, mt, rec, cfg, flags, names, { kits, colA, colB, state });
  // a line with a '<' or '[' never closed: the original cuts past the
  // line's end, so its text depends on the memory there (not compared)
  if (state.unclosed) return 'unclosed';
  return [r ? 1 : 0, r ? r.lines.length : 0, r ? r.lines.slice(0, 10) : [], colA.map(x => x >>> 0), colB.map(x => x >>> 0),
    r ? r.flag : FILL & 0xff, rec.toString('hex')];
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function check(doc, opts = {}) {
  if (opts.TB) TB = opts.TB;
  const { m, match: mt } = world(doc);
  const cfg0 = readCfg();
  const byName = new Map(doc.cases.map(c => [c.name, c]));
  const nameOf = n => { const c = byName.get(n); return c && Array.isArray(c.result) && c.result[0] ? c.result[2][0] : null; };
  const teamNames = new Map([0, 1].map(s => [m.u32(mt + 0x88 + 4 * s), nameOf(`name team ${s}`)]));
  const comp = m.u32(mt + 0x18), compName = nameOf('name comp');
  const names = TB.memoryNames(m, { teamName: t => teamNames.get(t) ?? null, compName: c => (c === comp ? compName : null) });
  const rep = { file: `${doc.save}-${doc.id}`, runs: 0, equal: 0, errors: 0, first: null, parts: {} };
  const note = (part, ok, ex) => {
    if (ex && ex.have === 'unclosed') { rep.unclosed = (rep.unclosed || 0) + 1; return true; }
    const p = rep.parts[part] || (rep.parts[part] = { runs: 0, equal: 0 });
    p.runs++; rep.runs++;
    if (ok) { p.equal++; rep.equal++; } else {
      if (!rep.first) rep.first = { part, ...ex };
      if (opts.all) (rep.diffs || (rep.diffs = [])).push({ part, ...ex });
    }
    return ok;
  };
  const stop = () => opts.stopEarly && rep.first;
  // hand-made cases
  for (const c of doc.cases) {
    if (!Array.isArray(c.result)) { rep.errors++; continue; }
    const spec = opts.cases ? opts.cases.get(c.name) : null;
    const s = spec || {};
    const r0 = cfg0.records[c.event];
    const nv = c.variants;
    const texts = k => (k === 0 ? s.texts : s[`texts${k}`] || [`variant ${k}`, `variant ${k} r`, `variant ${k} x`]);
    const rec = { ...r0, bytes: r0.bytes.slice(), variants: r0.variants.map((v, k) => (k < Math.min(nv, 3) ? { ...v, text: texts(k).slice() } : v)) };
    rec.bytes[1] = s.silent || 0;
    rec.bytes[3] = s.flag3 || 0;
    const cfg = { ...cfg0, records: cfg0.records.slice() };
    cfg.records[c.event] = rec;
    const undo = apply(m, mt, s.patches);
    let have;
    try {
      const kits = s.kits ? resolve(m, mt, s.kits) : 0;
      const go = () => runOne(m, mt, cfg, names, c.record, s.flags === undefined ? 1 : s.flags, kits, s.cols || null);
      have = opts.wrap ? opts.wrap('cases', c.name, go) : go();
    } catch (e) { have = 'throws ' + e.message; }
    undoAll(m, undo);
    if (!note('cases', same(have, c.result), { name: c.name, want: c.result, have })) if (stop()) return rep;
  }
  // 00969b70
  const fcases = opts.formationCases ? opts.formationCases : new Map();
  doc.formation.forEach(([name, side, code, want], fi) => {
    if (rep.stopped) return;
    if (typeof want !== 'string') { rep.errors++; return; }
    const undo = apply(m, mt, (fcases.get(name) || {}).patches);
    let have;
    const tac = m.u32(m.u32(mt + 0x88 + 4 * side) + 0x444);   // the caller's part, not the port's
    const go = () => TB.formation(m, tac, code);
    try { have = opts.wrap ? opts.wrap('formation', fi, go) : go(); } catch (e) { have = 'throws ' + e.message; }
    undoAll(m, undo);
    if (!note('formation', have === want, { name, side, code, want, have })) if (stop()) rep.stopped = true;
  });
  if (rep.stopped) return rep;
  // the match's records and every event's variants, each flag set
  const sets = [];
  if (doc.runs && Object.keys(doc.runs).length) {
    const orig = W.readDoc(path.join(ROOT, 'copy/wholejs-text', `${doc.save}-${doc.id}-${doc.restore}`, 'orig.json.gz'));
    for (const [fl, out] of Object.entries(doc.runs)) sets.push(['records ' + fl, Number(fl), orig.events, out]);
  }
  for (const [fl, out] of Object.entries(doc.all_runs || {})) sets.push(['all events ' + fl, Number(fl), doc.all_events, out]);
  for (const [part, fl, recs, out] of sets) {
    for (let k = 0; k < out.length; k++) {
      const want = out[k];
      if (!Array.isArray(want)) { rep.errors++; continue; }
      let have;
      const go = () => runOne(m, mt, cfg0, names, recs[k], fl, 0, null);
      try { have = opts.wrap ? opts.wrap(part, k, go) : go(); } catch (e) { have = 'throws ' + e.message; }
      if (!note(part, same(have, want), { k, want, have })) if (stop()) return rep;
    }
  }
  return rep;
}

// the case specs (groups_text.py) as JSON, through Python
function specs() {
  const { execFileSync } = require('node:child_process');
  const py = path.join(ROOT, 'copy/venv-oracle/bin/python');
  const out = execFileSync(py, ['-I', '-c', 'import sys,json;sys.path.insert(0,sys.argv[1]);import groups_text as G;' +
    'print(json.dumps({"cases":G.CASES,"formation":G.FORMATION_CASES}))', path.join(ROOT, 'tools/match-oracle')], { encoding: 'utf8', maxBuffer: 1 << 26 });
  const j = JSON.parse(out);
  return { cases: new Map(j.cases.map(c => [c.name, c])), formationCases: new Map(j.formation.map(c => [c.name, c])) };
}

function files(argv) {
  const given = argv.filter(a => !a.startsWith('--'));
  if (given.length) return given;
  return fs.existsSync(DIR) ? fs.readdirSync(DIR).filter(f => f.endsWith('.json.gz')).sort().map(f => path.join(DIR, f)) : [];
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const sp = specs();
  let bad = 0;
  for (const f of files(argv)) {
    const rep = check(W.readDoc(f), sp);
    if (rep.equal !== rep.runs) bad++;
    console.log(argv.includes('--json') ? JSON.stringify(rep) :
      `${rep.file}: ${rep.equal}/${rep.runs} equal (oracle errors ${rep.errors}) ${JSON.stringify(rep.parts)}` +
      (rep.first ? '\n  first difference ' + JSON.stringify(rep.first).slice(0, 1500) : ''));
  }
  process.exitCode = bad ? 1 : 0;
}
module.exports = { check, specs, files, resolve };
