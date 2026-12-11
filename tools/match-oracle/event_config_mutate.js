// P7-T2: whole-file mutation of src/io/event-config.js (008ef950
// MATCH_EVENT_HANDLER::load_config and its helpers), each kill with its case.
//
//   node tools/match-oracle/event_config_mutate.js [--only N] [--lines a-b]
//
// The source is read once (a frozen copy in memory; the file on disk is
// never changed) and each mutant is compiled in its place. Cases, in this
// order, stopping at the first that fails: every copy/p7t/events-oracle*.json
// written by events_config_oracle.py (the shipped events.cfg and the
// hand-made files under copy/p7t/cases/): all 728 records field by field,
// the error lines (00981390 calls), and eventTable's answers (variant count,
// total, weights, the sound-name lengths followA/B, bytes). Printed: one
// line per mutant, "killed <case>#<record|errors|table>", "alive",
// "timeout" or "error <message>". --only N runs mutant N alone (re-run a
// kill in a fresh process).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ROOT = path.resolve(__dirname, '../..');
const TARGET = path.join(ROOT, 'src/io/event-config.js');
const DIR = path.join(ROOT, 'copy/p7t');
const CFG = path.join(ROOT, 'copy/CM0304-MC/data/match events/events.cfg');

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const only = opt('--only', null);
const [L0, L1] = (opt('--lines', '1-100000')).split('-').map(Number);

const original = fs.readFileSync(TARGET, 'utf8');
const lines = original.split('\n');
let override = null;
const comp = Module.prototype._compile;
Module.prototype._compile = function (content, filename) {
  return comp.call(this, override !== null && filename === TARGET ? override : content, filename);
};

// The JS loader's input for an oracle file (as src/test/event-config.test.js
// inputOf): the text and language, or keep (already loaded: not called).
function inputOf(o) {
  const lang = o.lang === null ? null : o.lang;
  if (o.loaded === (lang === null ? -1 : lang)) return { keep: true };
  if (o.open_fails) return { text: '', lang };
  const file = o.then || o.source;
  if (!file) {
    let t = fs.readFileSync(CFG).toString('utf16le');
    if (t.charCodeAt(0) === 0xfeff) t = t.slice(1);
    return { text: t, lang };
  }
  const raw = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const first = o.then ? fs.readFileSync(path.join(ROOT, o.source), 'utf8') : null;
  return { text: o.raw && !o.then ? raw : raw.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n'), lang: o.then ? o.then_lang : lang,
    first: first === null ? null : { text: o.raw ? first : first.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n'), lang } };
}
const cases = fs.readdirSync(DIR).filter(f => /^events-oracle.*\.json$/.test(f)).sort().map(f => {
  const o = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
  return { name: f.replace(/^events-oracle-?|\.json$/g, '') || 'cfg', o, inp: inputOf(o) };
}).filter(c => !c.inp.keep);
const shape = r => JSON.stringify([r.bytes, r.variants.length, r.total, r.sounds, r.variants.map(v => [v.weight, v.ms, ...v.text])]);
const oshape = r => JSON.stringify([r.bytes, r.count, r.total, r.sounds.map(s => s || ''), r.variants.map(v => [v[0], v[1], v[2] || '', v[3] || '', v[4] || ''])]);

// 0097a0f0 run alone on hand-made fields (copy/p7t/number_oracle.py)
const NUMF = path.join(DIR, 'number-oracle.json');
const numberCases = fs.existsSync(NUMF) ? JSON.parse(fs.readFileSync(NUMF, 'utf8')).cases : [];

function check(EC) {
  for (let k = 0; k < numberCases.length; k++) {
    const [u, want] = numberCases[k];
    if ((EC.number(u) >>> 0) !== want) return `number#${k}`;
  }
  for (const c of cases) {
    const prev = c.inp.first ? EC.loadConfig(c.inp.first.text, EC.langName(c.inp.first.lang)) : null;
    const cfg = EC.loadConfig(c.inp.text, EC.langName(c.inp.lang), prev);
    if (cfg.records.length !== c.o.records.length) return `${c.name}#count`;
    for (let i = 0; i < c.o.records.length; i++) if (shape(cfg.records[i]) !== oshape(c.o.records[i])) return `${c.name}#record${i}`;
    if (JSON.stringify(cfg.errors.map(e => e.line)) !== JSON.stringify((c.o.errors || []).map(e => e.line))) return `${c.name}#errors`;
    const t = EC.eventTable(cfg);
    for (let i = 0; i < c.o.records.length; i++) {
      const r = c.o.records[i], g = t.get(i);
      const s = r.sounds.map(x => (x || '').length);
      if (g.variants !== r.count || g.total !== r.total || g.followA !== s[0] || g.followB !== s[1]) return `${c.name}#table${i}`;
      for (let k = 0; k < r.count; k++) if (g.weight(k) !== r.variants[k][0]) return `${c.name}#table${i}`;
      if (g.weight(r.count) !== 0) return `${c.name}#table${i}`;
      if (JSON.stringify(t.bytes(i)) !== JSON.stringify(r.bytes)) return `${c.name}#table${i}`;
    }
  }
  return null;
}

function run(src) {
  override = src;
  try {
    delete require.cache[TARGET];
    const EC = require(TARGET);
    const k = check(EC);
    return k ? 'killed ' + k : 'alive';
  } catch (e) {
    return 'killed (throws) ' + String(e && e.message || e).slice(0, 80);
  } finally { override = null; delete require.cache[TARGET]; }
}

const OPS = [
  [/ < /g, ' <= '], [/ <= /g, ' < '], [/ > /g, ' >= '], [/ >= /g, ' > '],
  [/ === /g, ' !== '], [/ !== /g, ' === '], [/ && /g, ' || '], [/ \|\| /g, ' && '],
  [/ \+ /g, ' - '], [/ - /g, ' + '], [/ \* /g, ' / '], [/ \/ /g, ' * '],
  [/ & /g, ' | '], [/ \| /g, ' & '], [/ << /g, ' >> '], [/ >> /g, ' << '],
  [/\b(0x[0-9a-f]+|\d+)\b/g, n => String(Number(n) + 1)],
  [/\b(0x[0-9a-f]+|\d+)\b/g, n => String(Number(n) - 1)],
  [/!/g, ''], [/\+\+/g, '--'], [/Math\.trunc/g, 'Math.floor'], [/\bcontinue;/g, ';'],
];
const mutants = [];
for (let li = L0 - 1; li < Math.min(L1, lines.length); li++) {
  const full = lines[li];
  if (/^\s*(\/\/|$)/.test(full)) continue;
  const cut = full.indexOf(' //');
  const line = cut >= 0 ? full.slice(0, cut) : full;
  const tail = cut >= 0 ? full.slice(cut) : '';
  OPS.forEach(([re, rep]) => {
    for (const mt of line.matchAll(new RegExp(re.source, 'g'))) {
      if (re.source === '!' && line[mt.index + 1] === '=') continue;
      const repl = typeof rep === 'function' ? rep(mt[0]) : rep;
      const mutated = line.slice(0, mt.index) + repl + line.slice(mt.index + mt[0].length);
      if (mutated !== line) mutants.push({ li, text: mutated + tail, show: `${li + 1}: ${mutated.trim().slice(0, 140)}` });
    }
  });
}

const base = run(original);
if (base !== 'alive') { console.log('UNMUTATED SOURCE FAILS: ' + base); process.exit(1); }
if (!argv.includes('--child')) console.log(`cases ${cases.map(c => c.name).join(' ')}; mutants ${mutants.length}`);
// Each mutant runs in its own node process (no cascade between mutants; a
// hang is a timeout, recorded as unresolved).
const pick = only !== null ? [Number(only)] : mutants.map((_, i) => i);
const tally = {};
const { spawnSync } = require('node:child_process');
for (const i of pick) {
  const mu = mutants[i];
  let res;
  if (only !== null) {
    const src = lines.slice(); src[mu.li] = mu.text;
    res = run(src.join('\n'));
    if (argv.includes('--child')) { process.stdout.write('RESULT ' + res + '\n'); process.exit(0); }
  } else {
    const r = spawnSync(process.execPath, [__filename, '--only', String(i), '--child', '--lines', `${L0}-${L1}`], { encoding: 'utf8', timeout: 30000 });
    const m = /RESULT (.*)/.exec(r.stdout || '');
    res = m ? m[1] : r.error && r.error.code === 'ETIMEDOUT' ? 'timeout' : 'error ' + String(r.stderr || '').split('\n').filter(Boolean).pop();
  }
  const kind = res.split(' ')[0];
  tally[kind] = (tally[kind] || 0) + 1;
  console.log(`#${i} ${mu.show} => ${res}`);
}
console.log('summary ' + JSON.stringify(tally));
