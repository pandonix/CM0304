// W2C, the player's match without a client (docs/game-w2c.md section 29)
// against the original:
//  - the match watched to its end by the stand-in, every step and pass (two
//    saves, one with its line-up filled in and changed while watched);
//  - the check of a line-up (00530a70) for 60 drawn line-ups;
//  - 150 moves in the line-up (006a78b0, 006a6f10);
//  - faults planted in that code are reported.
// Heavy: run it alone through heavy.sh. Skipped without the recordings
// (copy/game-oracle/w2c/watch, lineup, moves, change; not in git: w2c_watch.py,
// w2c_lineup.py).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const REC = path.join(ROOT, 'copy', 'game-oracle', 'w2c');
const CHAIN = require(path.join(ROOT, 'tools', 'game-oracle', 'w2b_chain.js'));
const W1S = require(path.join(ROOT, 'tools', 'game-oracle', 'w1s_steps.js'));

const has = ([d, save]) => fs.existsSync(path.join(REC, d, save, 'index.json'));
const chain = ([d, save, first, passes]) => CHAIN.run(save, Object.assign({ stepsDir: path.join(REC, d), src: SRC }, first ? { first } : {}, passes ? { passes } : {}));
const bad = rows => rows.filter(r => r.status !== 'ok' && r.status !== 'ok-pad');
const say = r => `${r.pass}: ${r.status} ${r.error || r.diffs || ''} ${(r.first || []).slice(0, 2).join(' | ')}`;

// [recording, first pass, last pass], file, text, what it is changed to
const LINE = ['lineup', 'm240', 1, 60], PLAY = ['watch', 'm240', 2, 24], MATCH = ['watch', 'm240', 1, 1], TAKE = ['change', 'm240'], MOVES = ['moves', 'm240'], CAPTAIN = ['moves', 'cap'];
for (const [what, rec] of [['a match watched to its end', ['watch', 'm240']], ['60 line-ups checked', ['lineup', 'm240']], ['150 players moved in the line-up', ['moves', 'm240']], ['60 more, the captain among them', CAPTAIN],
  ['a match with a substitution and new instructions', ['change', 'm240']], ['a match of another save', ['watch', '222']]]) {
  test(`${what}: 0 differences`, { skip: !has(rec) && 'no recording' }, () => {
    const { rows } = chain(rec);
    assert.ok(rows.length > 10);
    assert.deepStrictEqual(bad(rows).map(say), []);
  });
}

// ---- planted faults -------------------------------------------------------------

// a planted fault can make a loop endless: a limit for each planted run
function limited(f, ms = 240000) {
  globalThis.__planted = f;
  try { return require('vm').runInThisContext('__planted()', { timeout: ms }); }
  catch (e) { if (e.code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw e; return { status: 'NO END: confirm in a new process' }; }
}
// a module of src/game with one place of its text changed: its ports
function planted(file, from, to) {
  const f = path.join(SRC, 'game', file), src = fs.readFileSync(f, 'utf8');
  assert.strictEqual(src.split(from).length, 2, `${file}: "${from}" is not there once`);
  const m = new Module(f, module);
  m.filename = f;
  m.paths = module.paths;
  m._compile(src.replace(from, () => to), f);
  return m.exports.PORTS;
}
// Not reported by these recordings, so not planted: 005ae370's `now` given back at a
// stop of kind 3, an incident's end 8 ticks on (005b04e0), and the records
// 008d6930 drops before new ones of the same or an earlier tick are taken (a client gives
// one batch at a stop); docs/game-w2c.md 29.7.
const PLANTS = [
  [CAPTAIN, 'game-day-lin.js', 'if (was !== NONE && cap !== 0 && m.u32(u32(cap + 8)) === was)', 'if (false)'],
  [MOVES, 'game-day-lin.js', 'if (from >= 0) m.w32(u32(x + 4 + 4 * from), NONE);', ''],
  [MOVES, 'game-day-lin.js', 'm.w32(p, m.u32(q)); m.w32(q, was);', 'm.w32(p, m.u32(q));'],
  [LINE, 'game-day-lin.js', 'if ((line & 1) && (w & 1)) return k;', 'if ((side & 1) && (w & 1)) return k;'],
  [LINE, 'game-day-lin.js', 'const his = c.A(0x006a65b0, man);', 'const his = 0;'],
  [LINE, 'game-day-lin.js', 'const n = rep(k < 0xb ? 0', 'const n = rep(k < 0xa ? 0'],
  [LINE, 'game-day-lin.js', '    return u32(at);\n', '    return 0;\n'],
  [PLAY, 'game-day-wa2.js', "m.w8(u32(t + 0x74), 1); m.w8(u32(t + 0xa0), 5);", 'm.w8(u32(t + 0x74), 1);'],
  [PLAY, 'game-day-wa2.js', 'full ? f(0x48) : Math.min(', 'full ? f(0x10) : Math.min('],
  [PLAY, 'game-day-wa2.js', 'm.w32(s, at - 1);', 'm.w32(s, at);'],
  [MATCH, 'game-day-wa2.js', "h('af5b0'); start = i32(kick - 0x10);", "h('af5b0'); start = i32(kick - 0xf);"],
  [MATCH, 'game-day-wa2.js', 'const due = Mi(0x5edc)', 'const due = Mi(0x5edc) + 1'],
  [TAKE, 'game-day-wa4.js', 'for (let i = 0; i < m.i16(u32(list + 8)); r.edi = ++i) c.X(L, 4', 'for (let i = 1; i < m.i16(u32(list + 8)); r.edi = ++i) c.X(L, 4'],
  [TAKE, 'game-day-wa4.js', "h('go'); m.w32(STATE, 4);", "h('go');"],
];
for (const [k, [p, file, from, to]] of PLANTS.entries()) {
  test(`planted fault ${k + 1} (${file}, ${p[0]}) is reported`, { skip: !has(p) && 'no recording' }, () => {
    const real = W1S.legSetups, ports = planted(file, from, to), own = require('../game/' + file).PORTS;
    let put = 0;
    // in place of the module's own functions, where those are the ones in use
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
    try { r = limited(() => bad(chain(p).rows)[0] || { status: 'ok' }); } finally { W1S.legSetups = real; }
    assert.ok(put > 0);
    assert.ok(['diff', 'stopped', 'error'].includes(r.status), `${from} -> ${to}: ${say(r)}`);
  });
}
