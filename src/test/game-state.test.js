// W1-A: game state files (src/game/game-state.js, CMGS from
// tools/game-oracle/gstate.py): the oracle's loaded state goes into a
// GameMem and a GameEnv and back out unchanged; the load's step records
// (tools/game-oracle/w1a_steps.py) replay to the loaded state.
//
// Reads copy/game-oracle/w1a/loaded-<save>.cmgs and
// copy/game-oracle/steps/<save>/ (save-derived, not in git); skipped when
// absent.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const GS = require('../game/game-state.js');
const { GameMem, HEAP_BASE } = require('../game/game-mem.js');
const { GameEnv } = require('../game/game-env.js');
const { compare } = require('../game/game-cmp.js');

const SAVE = process.env.GAME_SAVE || '222';
const GO = path.join(__dirname, '..', '..', 'copy', 'game-oracle');
const LOADED = path.join(GO, 'w1a', `loaded-${SAVE}.cmgs`);
const STEPS = path.join(GO, 'steps', SAVE);
const haveLoaded = fs.existsSync(LOADED);
const haveSteps = fs.existsSync(path.join(STEPS, 'index.json'));

let ref = null;
const loaded = () => (ref = ref || GS.readState(LOADED));

test('a state round-trips through GameMem, GameEnv and a CMGS file', { skip: !haveLoaded && 'no ' + LOADED }, () => {
  const st = loaded();
  assert.strictEqual(st.brk, HEAP_BASE + st.regions.heap.len);
  const m = GameMem.fromState(st);
  const env = GameEnv.fromState(m, st);
  const back = GS.stateOf(m, env, st);
  assert.deepStrictEqual(GS.sameState(back, st), []);
  const again = GS.applyRecord(GS.emptyState(), GS.decode(GS.encodeFull(back)));
  assert.deepStrictEqual(GS.sameState(again, st), []);
  assert.strictEqual(again.game, st.game);
  // reverse check: one heap byte, the tick counter, an overlay file
  m.w8(HEAP_BASE + 0x100, m.u8(HEAP_BASE + 0x100) ^ 1);
  env.tick += 16;
  env.vfs.write('c:\\cm0304\\x.dat', [1]);
  assert.deepStrictEqual(GS.sameState(GS.stateOf(m, env, st), st), ['mem.heap', 'tick', 'vfs']);
});

test('the stand-ins\' own blocks are in the oracle\'s heap: open FILEs (0x20) and the tm buffer (0x24)',
  { skip: !haveLoaded && 'no ' + LOADED }, () => {
    const st = loaded();
    assert.ok(st.files.size >= 1, 'a file is open at the end of the load (the lock file)');
    for (const f of st.files.keys()) assert.strictEqual(st.sizes.get(f), 0x20);
    assert.strictEqual(st.sizes.get(st.tm), 0x24);
  });

test('the load\'s step records replay to the loaded state', { skip: !haveSteps && 'no ' + STEPS }, () => {
  const idx = GS.stepIndex(STEPS);
  assert.strictEqual(idx.records[0].kind, 'start');
  assert.strictEqual(idx.records[idx.records.length - 1].kind, 'end');
  assert.ok(idx.records.every(r => r.replay_ok), 'every record matched the machine when written');
  const kinds = new Set();
  const st = GS.replaySteps(STEPS, Infinity, (i, s) => { kinds.add(s.meta.kind); });
  assert.deepStrictEqual([...kinds].sort(), ['end', 'post', 'pre', 'start']);
  if (haveLoaded) {
    assert.deepStrictEqual(GS.sameState(st, loaded()), []);
    assert.strictEqual(compare(loaded(), st).equal, true);
  }
});
