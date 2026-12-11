// P7-T: the JS commentary-table loader (src/io/event-config.js) against the
// original MATCH_EVENT_HANDLER::load_config (008ef950) run in Unicorn on the
// game's events.cfg (tools/match-oracle/events_config_oracle.py writes
// copy/p7t/events-oracle*.json). Both inputs are game data under copy/; the
// tests skip when they are absent.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const EC = require('../io/event-config.js');

const ROOT = path.resolve(__dirname, '..', '..');
const CFG = path.join(ROOT, 'copy/CM0304-MC/data/match events/events.cfg');
const ORACLE_DIR = path.join(ROOT, 'copy/p7t');

function cfgText() {
  let t = fs.readFileSync(CFG).toString('utf16le');
  if (t.charCodeAt(0) === 0xfeff) t = t.slice(1);
  return t;
}
const shape = r => ({ bytes: r.bytes, count: r.variants.length, total: r.total, sounds: r.sounds,
  variants: r.variants.map(v => [v.weight, v.ms, ...v.text]) });
const oracleShape = r => ({ bytes: r.bytes, count: r.count, total: r.total, sounds: r.sounds.map(s => s || ''),
  variants: r.variants.map(v => [v[0], v[1], v[2] || '', v[3] || '', v[4] || '']) });

// Every oracle file: { source: cfg | text file, lang, records }.
function oracleFiles() {
  if (!fs.existsSync(ORACLE_DIR)) return [];
  return fs.readdirSync(ORACLE_DIR).filter(f => /^events-oracle.*\.json$/.test(f)).map(f => path.join(ORACLE_DIR, f));
}
const LANG_NAMES = { 0xf4242: 'CHINESE_SIMPLIFIED' };

// What the JS loader is given for an oracle file: the text it loaded (none
// when the open failed or the language was already loaded: the game keeps
// what it has; the caller does not call the port) and the language name.
function inputOf(o) {
  const lang = o.lang === null ? null : o.lang;
  // already loaded for this language (-1 when there is no language object):
  // the game returns at once and keeps its list (the caller of the port
  // loads once per language)
  if (o.loaded === (lang === null ? -1 : lang)) return { keep: true };
  if (o.open_fails) return { text: '', lang: EC.langName(lang) };
  const file = o.then || o.source;
  if (!file) return null;
  const raw = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const text = o.raw && !o.then ? raw : raw.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n');
  // a second load (--then): the first load's table is the previous one
  let prev = null;
  if (o.then) {
    const r0 = fs.readFileSync(path.join(ROOT, o.source), 'utf8');
    prev = EC.loadConfig(o.raw ? r0 : r0.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n'), EC.langName(lang));
  }
  return { text, lang: EC.langName(o.then ? o.then_lang : lang), prev };
}

test('load_config: the game file, every record and variant as the original builds it', { skip: !fs.existsSync(CFG) || !fs.existsSync(path.join(ORACLE_DIR, 'events-oracle.json')) }, () => {
  const o = JSON.parse(fs.readFileSync(path.join(ORACLE_DIR, 'events-oracle.json'), 'utf8'));
  const cfg = EC.loadConfig(cfgText(), LANG_NAMES[o.lang]);
  assert.strictEqual(cfg.records.length, o.records.length);
  for (let i = 0; i < EC.COUNT; i++) {
    assert.deepStrictEqual(shape(cfg.records[i]), oracleShape(o.records[i]), `record ${i}`);
  }
  assert.strictEqual(cfg.errors.length, 0);
});

// Hand-made files for the branches the shipped file never takes (written by
// events_config_oracle.py --text; each oracle file names its source).
for (const f of oracleFiles()) {
  if (path.basename(f) === 'events-oracle.json') continue;
  const o = JSON.parse(fs.readFileSync(f, 'utf8'));
  const inp = inputOf(o);
  if (!inp) continue;
  test(`load_config: ${path.basename(f)}`, () => {
    if (inp.keep) {
      assert.strictEqual(o.units_read, 0);
      assert.strictEqual(o.opened, 0);
      assert.ok(o.records.every(r => r === null), 'list untouched');
      return;
    }
    const cfg = EC.loadConfig(inp.text, inp.lang, inp.prev);
    for (let i = 0; i < EC.COUNT; i++) assert.deepStrictEqual(shape(cfg.records[i]), oracleShape(o.records[i]), `record ${i}`);
    // the lines on which the original showed a message (00981390), in order
    assert.deepStrictEqual(cfg.errors.map(e => e.line), (o.errors || []).map(e => e.line), 'error lines');
  });
}

test('008ef950 language names', () => {
  assert.strictEqual(EC.langName(0xf4242), 'CHINESE_SIMPLIFIED');
  assert.strictEqual(EC.langName(null), 'ENGLISH');
  assert.strictEqual(EC.langName(0xf4243), 'ENGLISH');
  assert.strictEqual(EC.langName(8), 'ENGLISH');
});

test('load_config: the model events.js reads (followA/B are the sound-name lengths)', { skip: !fs.existsSync(CFG) }, () => {
  const cfg = EC.loadConfig(cfgText(), 'CHINESE_SIMPLIFIED');
  const t = EC.eventTable(cfg);
  for (let i = 0; i < EC.COUNT; i++) {
    const r = cfg.records[i], g = t.get(i);
    assert.strictEqual(g.variants, r.variants.length);
    assert.strictEqual(g.total, r.total);
    assert.strictEqual(g.followA, r.sounds[0].length);
    assert.strictEqual(g.followB, r.sounds[1].length);
    for (let k = 0; k < r.variants.length; k++) assert.strictEqual(g.weight(k), r.variants[k].weight);
  }
});

test('0097a0f0 numbers against the original run alone (copy/p7t/number-oracle.json)', { skip: !fs.existsSync(path.join(ROOT, 'copy/p7t/number-oracle.json')) }, () => {
  const o = JSON.parse(fs.readFileSync(path.join(ROOT, 'copy/p7t/number-oracle.json'), 'utf8'));
  for (const [u, want] of o.cases) assert.strictEqual(EC.number(u) >>> 0, want, JSON.stringify(u));
});

test('0097a0f0 numbers: digits, blanks, one minus; other text packs its first characters', () => {
  const u = s => Array.from(s, c => c.charCodeAt(0));
  assert.strictEqual(EC.number(u('42')), 42);
  assert.strictEqual(EC.number(u(' 7 ')), 7);
  assert.strictEqual(EC.number(u('-3')), -3);
  assert.strictEqual(EC.number(u('')), 0);
  assert.strictEqual(EC.number(u('0x1f')), 0x1f);
  assert.strictEqual(EC.number(u('A')) >>> 0, 0x41202020);
  assert.strictEqual(EC.number(u('AB')) >>> 0, 0x41422020);
  assert.strictEqual(EC.number(u('ABC')) >>> 0, 0x41424320);
  assert.strictEqual(EC.number(u('ABCD')) >>> 0, 0x41424344);
  assert.strictEqual(EC.number(u('--1')) >>> 0, 0x2d2d3120);
});
