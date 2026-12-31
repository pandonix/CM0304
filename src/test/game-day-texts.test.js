// W2D, the words of the player's news (docs/game-w2c.md section 32) against
// the original: heading and words of every message of a month's inbox, the
// marks of the links taken out; faults planted in that code are reported.
// Heavy: run it alone through heavy.sh. Skipped without the recording
// (copy/game-oracle/w2c/texts; not in git: w2c_texts.py).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const REC = path.join(ROOT, 'copy', 'game-oracle', 'w2c', 'texts');
const CHAIN = require(path.join(ROOT, 'tools', 'game-oracle', 'w2b_chain.js'));
const W1S = require(path.join(ROOT, 'tools', 'game-oracle', 'w1s_steps.js'));
const SAVES = ['d269', 'd291'];
const skip = !SAVES.every(s => fs.existsSync(path.join(REC, s, 'index.json'))) && 'no recording';

const asked = save => JSON.parse(fs.readFileSync(path.join(REC, save, 'index.json'), 'utf8')).result.asked;
// Each call starts on the original's stack: a record of a date (0048e880) keeps
// a word that was never set, so what an earlier call left there shows in it
const chain = (save, opt) => CHAIN.run(save, Object.assign({ stepsDir: REC, src: SRC, origStack: true }, opt)).rows;
const bad = (save, rows) => rows.filter(r => r.status !== 'ok');
const say = r => `${r.pass}: ${r.status} ${r.error || r.diffs || ''} ${(r.first || []).slice(0, 2).join(' | ')}`;

for (const save of SAVES) {
  test(`the words of an inbox (${save}): as the original`, { skip }, () => {
    const rows = chain(save);
    assert.strictEqual(rows.length, JSON.parse(fs.readFileSync(path.join(REC, save, 'index.json'), 'utf8')).result.run.passes);
    assert.deepStrictEqual(bad(save, rows).map(say), []);
  });
}

// how a goal was scored (00564a60): the sentences said, over many flags and
// numbers (goal_check.py runs the original's function for them)
{
  const f = path.join(REC, 'goal.jsonl'), none = !fs.existsSync(f) && 'no recording';
  const wrong = said => fs.readFileSync(f, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(([g, n, a]) => String(said(g >>> 0, n)) !== String(a)).length;
  test('how a goal was scored: the original\'s sentences', { skip: none }, () => {
    const { said } = require('../game/game-day-tx2.js');
    assert.strictEqual(wrong(said), 0);
    assert.ok(wrong((g, n) => said(g ^ 0x40000, n)) > 1000);              // (another flag is seen)
    assert.ok(wrong((g, n) => said(g, n).slice(0, 1)) > 0);               // (and the second sentence)
  });
}

// ---- planted faults -------------------------------------------------------------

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
  [408, 'game-day-tx2.js', 'if (part) x.bind(9, t + 0xc0, NONE);', ''],
  [412, 'game-day-tx2.js', 'x.num(1, a);\n    x.num(2, b);', 'x.num(1, a + 1);\n    x.num(2, b);'],
  [416, 'game-day-tx2.js', 'x.str(1, B, A);\n        x.bind(1, x.name(E(0)), 0, A);', 'x.bind(1, x.name(E(0)), 0, A);'],
  [419, 'game-day-tx2.js', 'x.tell(PICK.matchFirst(x), C);', ''],
  [901, 'game-day-tx2.js', "if (way === 4) c.A(0x0097bf70, x.out, NONE);", ''],
];
for (const [k, [kind, name, from, to]] of PLANTS.entries()) {
  test(`planted fault ${k + 1} (${name}, kind ${kind}) is reported`, { skip }, () => {
    const save = SAVES[0], of = asked(save).filter(a => a[1] === kind).map(a => a[0]), some = { first: Math.min(...of), passes: Math.max(...of) + 3 };
    // (game-day-tx2.js puts its functions into game-day-txt.js's table: what
    // stood there is kept, and put back after)
    const table = require('../game/' + name).PORTS, own = Object.assign({}, table);
    const real = W1S.legSetups, ports = Object.assign({}, planted(name, from, to));
    Object.assign(table, own);
    let put = 0;
    W1S.legSetups = src => {
      const l = real(src);
      return Object.assign({}, l, { regAll: R => {
        l.regAll(R);
        for (const [a, f] of Object.entries(ports)) {
          const was = R.ports.get(Number(a));
          if (f !== own[a] && was === own[a]) { R.ports.set(Number(a), f); put++; }
        }
      } });
    };
    let r;
    try { r = bad(save, chain(save, some)); } finally { W1S.legSetups = real; }
    assert.ok(put > 0);
    assert.ok(r.length > 0, `${from} -> ${to}: not reported`);
  });
}
