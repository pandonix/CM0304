// P7-T2: the page's ?text=js commentary path. gen-data.js puts the table
// the game's loader builds (src/io/event-config.js, 008ef950) in the build's
// data; commentary.js fromTable reads variant lists by '=' id from it and
// tableConfig gives the engine its table back. Game data under copy/: the
// tests skip when it is absent; no game text is written here.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const EC = require('../io/event-config.js');
const CM = require('../ui/commentary.js');

const ROOT = path.resolve(__dirname, '..', '..');
const CFG = path.join(ROOT, 'copy/CM0304-MC/data/match events/events.cfg');
const have = fs.existsSync(CFG);

function load() {
  let t = fs.readFileSync(CFG).toString('utf16le');
  if (t.charCodeAt(0) === 0xfeff) t = t.slice(1);
  const cfg = EC.loadConfig(t, 'CHINESE_SIMPLIFIED');
  const table = cfg.records.map(r => [r.bytes, r.total, r.sounds, r.variants.map(v => [v.weight, v.ms, ...v.text])]);
  return { t, cfg, table, commentary: { source: 'events.cfg', events: CM.parseEventsCfg(t), table } };
}

test('fromTable: every id with variants gives the loader\'s variant list (INGAME, REPORT, duration)', { skip: !have }, () => {
  const { cfg, commentary } = load();
  const db = CM.fromTable(commentary);
  let n = 0;
  cfg.records.forEach((r, id) => {
    const def = CM.byId(db, id);
    if (!r.variants.length) { assert.strictEqual(def, undefined, `id ${id}`); return; }
    n++;
    assert.deepStrictEqual(def.bytes, r.bytes);
    const list = def.langs.CHINESE_SIMPLIFIED;
    assert.strictEqual(list.length, r.variants.length, `id ${id}`);
    r.variants.forEach((v, k) => {
      assert.strictEqual(list[k].ingame, v.text[0]);
      assert.strictEqual(list[k].report, v.text[1]);
      assert.strictEqual(list[k].duration, v.ms);
    });
  });
  assert.ok(n > 700, `${n} ids`);
});

test('fromTable fixes the page parser\'s three ids (603 none, 604 merged, 727 extra variant)', { skip: !have }, () => {
  const { cfg, commentary } = load();
  const old = { events: commentary.events };
  const db = CM.fromTable(commentary);
  const differ = [];
  for (let id = 0; id < EC.COUNT; id++) {
    const a = CM.byId(old, id), b = CM.byId(db, id);
    const la = a ? (a.langs.CHINESE_SIMPLIFIED || []).map(v => v.ingame) : [];
    const lb = b ? b.langs.CHINESE_SIMPLIFIED.map(v => v.ingame) : [];
    if (JSON.stringify(la) !== JSON.stringify(lb)) differ.push(id);
  }
  // the page's own parser differs from the game's loader on exactly these
  assert.deepStrictEqual(differ, [603, 604, 727]);
  // and format() now gives the game's variant text for them
  for (const id of [603, 604]) {
    const r = cfg.records[id];
    r.variants.forEach((v, k) => {
      const f = CM.format({ code: id, variant: k, team: 0, args: {} }, db, null);
      if (r.bytes[1]) { assert.strictEqual(f, null); return; }
      assert.ok(f && f.lines.length === v.text[0].split('|').length, `id ${id} variant ${k}`);
    });
  }
});

test('tableConfig: the engine table from the page data equals event-config.js eventTable', { skip: !have }, () => {
  const { cfg, table } = load();
  const a = EC.eventTable(cfg), b = EC.eventTable(CM.tableConfig(table));
  for (let i = 0; i < EC.COUNT; i++) {
    const x = a.get(i), y = b.get(i);
    assert.deepStrictEqual([y.variants, y.total, y.followA, y.followB], [x.variants, x.total, x.followA, x.followB], `id ${i}`);
    for (let k = 0; k <= x.variants; k++) assert.strictEqual(y.weight(k), x.weight(k));
    assert.deepStrictEqual(b.bytes(i), a.bytes(i));
  }
});
