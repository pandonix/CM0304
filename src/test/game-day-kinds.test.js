// W2C, the news a player gets (docs/game-w2c.md section 30) against the
// original: every kind made, filled, written, read, asked what it has to do
// with him and taken down; the readers with every version of a save they tell
// apart; faults planted in that code are reported.
// Heavy: run it alone through heavy.sh. Skipped without the recordings
// (copy/game-oracle/w2c/kinds; not in git: w2c_kinds.py --use, --gates).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const REC = path.join(ROOT, 'copy', 'game-oracle', 'w2c', 'kinds');
const CHAIN = require(path.join(ROOT, 'tools', 'game-oracle', 'w2b_chain.js'));
const W1S = require(path.join(ROOT, 'tools', 'game-oracle', 'w1s_steps.js'));

const file = save => path.join(REC, save, 'index.json');
const chain = (save, opt) => CHAIN.run(save, Object.assign({ stepsDir: REC, src: SRC }, opt)).rows;
const bad = rows => rows.filter(r => r.status !== 'ok' && r.status !== 'ok-pad');
const say = r => `${r.pass}: ${r.status} ${r.error || r.diffs || ''} ${(r.first || []).slice(0, 2).join(' | ')}`;

// saves far older than 4.1.5 writes (version 63 and before): readers not
// ported, and two of version 22 and 25 that differ (docs 30)
const OLD = new Set([37, 2197, 2207, 2217, 2227, 2447, 2487, 2497, 2507, 2527, 2557, 2587, 2617, 2647]);
for (const [what, save, least, known] of [['every kind of news', 'm240-4', 1800, new Set()], ['the readers at each version', 'm240-gates', 2000, OLD]]) {
  test(`${what}: 0 differences`, { skip: !fs.existsSync(file(save)) && 'no recording' }, () => {
    const rows = chain(save);
    assert.ok(rows.length >= least);
    assert.deepStrictEqual(bad(rows).filter(r => !known.has(r.pass)).map(say), []);
    assert.strictEqual(bad(rows).length, known.size);
  });
}

// a step of a career in which the draw of a cup is told and dropped again: the
// condition of 0054fc00 the other recordings never decide (docs 30.5)
{
  const DRAW = 'new-p427', skip = !fs.existsSync(file(DRAW)) && 'no recording';
  const ASK = '0x1c, 1) === 0) return old();';
  test('the draw of a cup, told and dropped: 0 differences', { skip }, () => {
    const rows = chain(DRAW);
    assert.strictEqual(rows.length, 1);
    assert.deepStrictEqual(bad(rows).map(say), []);
  });
  test('its condition turned round is reported', { skip }, () => {
    const real = W1S.legSetups, ports = planted('game-day-hum.js', ASK, ASK.replace('===', '!=='));
    W1S.legSetups = src => {
      const l = real(src);
      return Object.assign({}, l, { regAll: R => { l.regAll(R); R.ports.set(0x0054fc00, ports[0x0054fc00]); } });
    };
    let r;
    try { r = bad(chain(DRAW)); } finally { W1S.legSetups = real; }
    assert.strictEqual(r.length, 1);
    assert.strictEqual(r[0].status, 'diff');
  });
}

// the end of a month in a career (day 272 into 273): the news of its goals
// written and read back (0074b170, 0074ad60, 0073bc60, 00406460)
{
  const save = 'new-f272';
  test('the news of the goals of a month: 0 differences', { skip: !fs.existsSync(file(save)) && 'no recording' }, () => {
    const rows = chain(save, { first: 100, passes: 116 });
    assert.strictEqual(rows.length, 17);
    assert.deepStrictEqual(bad(rows).map(say), []);
  });
  const PLANTED = [
    ['game-day-se2.js', "if (k > 0) m.w8(u32(t + 0x1c), -k);", '', 0x0074b170],
    ['game-day-se2.js', "'74ad60': 'd10 C4 V8 d14'", "'74ad60': 'd14 C4 V8 d10'", 0x0074ad60],
    ['game-day-use.js', 'c.a(0x0073bbe0, DB, u32(E - 0x20), s) === 0 || ', '', 0x0073bc60],
    ['game-day-use.js', 'u32(l + 0xc) : m.u32(l);', 'm.u32(l) : u32(l + 0xc);', 0x00406460],
  ];
  for (const [name, from, to, addr] of PLANTED) {
    test(`a fault in ${addr.toString(16)} is reported`, { skip: !fs.existsSync(file(save)) && 'no recording' }, () => {
      const real = W1S.legSetups, ports = planted(name, from, to);
      W1S.legSetups = src => {
        const l = real(src);
        return Object.assign({}, l, { regAll: R => { l.regAll(R); R.ports.set(addr, ports[addr]); } });
      };
      let r;
      try { r = bad(chain(save, { first: 98, passes: 103 })); } finally { W1S.legSetups = real; }
      assert.ok(r.length > 0);
    });
  }
}

// ---- planted faults -------------------------------------------------------------

// the steps of one kind in the recording
function steps(save, kind) {
  const made = JSON.parse(fs.readFileSync(file(save), 'utf8')).records.filter(r => r.kind === 'pre' && r.callee === '0064ce90');
  const i = made.findIndex(r => r.args[0] === kind);
  const next = made.slice(i + 1).find(r => r.args[0] !== kind);
  return { first: made[i].pass, passes: next ? next.pass - 1 : undefined };
}
function planted(name, from, to) {
  const f = path.join(SRC, 'game', name), src = fs.readFileSync(f, 'utf8');
  assert.strictEqual(src.split(from).length, 2, `${name}: "${from}" is not there once`);
  const m = new Module(f, module);
  m.filename = f;
  m.paths = module.paths;
  m._compile(src.replace(from, () => to), f);
  return m.exports.PORTS;
}
// [kind, file, text, what it is changed to]
const PLANTS = [
  [401, 'game-day-se2.js', 'c.a(NUM.f, s, m.u32(a()), m.u32(u32(a() + 4)))', 'c.a(NUM.f, s, m.u32(a()))'],
  [206, 'game-day-msg.js', 'if (free & 1) c.A(0x009740b0, null, t);', ''],
  [3, 'game-day-msg.js', 'put(R.m, t, w);', ''],
  [10, 'game-day-use.js', 'if (f === 0) return x.gone(3);', 'if (f === 0) return x.gone(4);'],
  [206, 'game-day-use.js', '!== d(0x30)) return x.gone(2);', '!== d(0x30)) return x.gone(3);'],
  [221, 'game-day-use.js', 'c.x(man, 0x50, 0, 0) === 0) return x.gone();', 'c.x(man, 0x50, 0, 0) === 0) return x.gone(1);'],
  [300, 'game-day-use.js', 'if (it === 0) return x.gone(2);', 'if (it === 0) return x.gone(1);'],
  [301, 'game-day-use.js', 'if (man === 0) return x.gone();\n    if (m.u8(u32(d(0x24)', 'if (man === 0) return;\n    if (m.u8(u32(d(0x24)'],
  [302, 'game-day-use.js', 'if (his !== its) return x.gone();', 'if (his !== its) return;'],
  [1003, 'game-day-use.js', '&& b(0x24) ? 1 : 0;', '? 1 : 0;'],
  [1004, 'game-day-use.js', 'person(0x10) && b(0x14)', 'person(0x10) && b(0x15)'],
];
for (const [k, [kind, name, from, to]] of PLANTS.entries()) {
  test(`planted fault ${k + 1} (${name}, kind ${kind}) is reported`, { skip: !fs.existsSync(file('m240-4')) && 'no recording' }, () => {
    const real = W1S.legSetups, ports = planted(name, from, to), own = require('../game/' + name).PORTS, some = steps('m240-4', kind);
    assert.deepStrictEqual(bad(chain('m240-4', some)).map(say), []);
    let put = 0;
    W1S.legSetups = src => {
      const l = real(src);
      return Object.assign({}, l, { regAll: R => {
        l.regAll(R);
        for (const [a, f] of Object.entries(ports)) {
          const was = R.ports.get(Number(a));
          if (was === undefined || was === own[a]) { R.ports.set(Number(a), f); put++; }
        }
      } });
    };
    let r;
    try { r = bad(chain('m240-4', some))[0] || { status: 'ok' }; } finally { W1S.legSetups = real; }
    assert.ok(put > 0);
    assert.ok(['diff', 'stopped', 'error'].includes(r.status), `${from} -> ${to}: ${say(r)}`);
  });
}
