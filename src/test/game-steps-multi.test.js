// W1-S: every ported load step on every save with step snapshots
// (tools/game-oracle/w1s_steps.js), not only on save 222 (decision G5).
//
// Fixtures (copy/, save-derived, not in git; skipped without them):
//   copy/game-oracle/steps/<save>/  step snapshots of each save
//       (tools/game-oracle/w1a_steps.py, w1s_steps.py).
//
// Save 222 sets the bar: on 222 every step a leg test owns must give 0
// differences, and so must every step listed in the committed baseline
// tools/game-oracle/w1s-base222.tsv (W1-S3: the 222 steps that gave 0 when
// it was written, steps no leg test owns included, e.g. the whole DATABASE
// step before W1-E4 was registered); a step that gives 0 on 222 but is not
// in the baseline is reported as a note ("add to the baseline": rewrite it
// with w1s_steps.js --write-baseline), not as a failure, so that another
// stream's new port does not fail this test. Every step that gives 0
// differences on 222 must give 0 on every other save too, except the ones
// in KNOWN (save -> step key -> why), which are left visible here. A
// KNOWN step that starts passing fails the test, so that the entry is
// removed. A step key is the call address and callee, with the pass
// through that call site (loops) as a third part. Saves are named in KNOWN
// by their game date (year-day, from copy/game-oracle/save-dates.txt), so
// that no save name is in git.
//
// Each save runs in a child process (w1s_steps.js --save, ports from this
// copy of src/), which keeps one save's states in memory at a time.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const os = require('os');
const { spawnSync } = require('child_process');

const W1S = require('../../tools/game-oracle/w1s_steps.js');
const SRC = path.join(__dirname, '..');
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'w1s-'));
function runSave(save) {
  const p = spawnSync(process.execPath, ['--max-old-space-size=1500', path.join(__dirname, '..', '..', 'tools', 'game-oracle', 'w1s_steps.js'),
    '--save', save, '--src', SRC, '--out', OUT], { stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8' });
  const f = path.join(OUT, save + '.json');
  if (p.status !== 0 || !fs.existsSync(f)) throw new Error(`runner on ${save}: status ${p.status} ${p.stderr.slice(-2000)}`);
  const res = JSON.parse(fs.readFileSync(f, 'utf8'));
  fs.unlinkSync(f);
  return res;
}
process.on('exit', () => { try { fs.rmSync(OUT, { recursive: true, force: true }); } catch (e) { /* */ } });

// save (game date) -> step key -> why it differs (docs/game-heap.md
// section 28). 'stopped': the step reaches a function nobody ported yet.
const J1_RESIDUE = 'J1: 89 bytes (+5, +0xb of 45 blocks) the J1 ports copy from dead stack; with the other legs\' ports '
  + 'as callees the stack holds other bytes there than the original\'s callees leave (w1j1_frame.js, next J1 relay)';
// W1-S3 (on HEAD dea0966): steps that stop at a function nobody has ported
// yet; '(not on 222)': the save reaches it, save 222 does not
const stop = (leg, what, at, note) => `stopped: ${leg}, ${what} reaches ${at}${note ? ' (' + note + ')' : ''}, not ported`;
const NOT222 = 'not on 222';
const ZRES = 'J2: 3 bytes (+0x35..+0x37 of the new fixture-group record) of dead stack: the caller\'s ebx '
  + '(007b0730\'s manager) pushed by 00401050 under 0074ff40 / 007e5dc0; those frames are written when the register '
  + 'shadow knows ebx, but a step from 007a6990 starts without it: the step snapshots record ecx, esp and the '
  + 'stack arguments only, not ebx (w1a_steps.py) (W1-Z1, W1-Z4, docs/game-heap.md 45, 48)';
const KNOWN = {
  '2003-221': {
    // W1-DS2: J2's load and body give 0 here (game-db-managers.js's
    // 005024d0, registered after J4's, now saves esi and edi too)
  },
  '2003-240': {
    // W1-Z1: J2's load and body and the competition files give 0 (007bff20, 007e4af0, 007e4b20 and
    // what they reach; game-rules-files.js)
    // W1-Z4: NEWS::load gives 0 (00552a10, 005525e0, 005761d0, 006211c0, 00774c10, 005240e0,
    // 00476670, 0064aed0; game-db-small-mgrs.js)
  },
  '2004-005': {
    // W1-Z3: F's CLUB read, E's link pass, H's people read and the whole DATABASE step give 0
    // (00796050, 007960a0, 0044ac30; game-db-club.js, game-db-main.js, game-db-people.js)
    // W1-Z1: J2's load and body and the competition files give 0 (007bff20, 007e4af0, 007e4b20 and
    // what they reach; game-rules-files.js)
  },
  '2007-205': {
    // W1-Z1: the competition files and J2's load and body run through on every save; on this
    // save the 5th group setup (00891240) appends a fixture-group record whose bytes +5..+7
    // are stack residue: the caller's ebx (007b0730's competition-manager pointer) pushed by
    // 00401050 under the group's vf +4 (0074ff40, 007e5dc0).
    // W1-Z4: those three keep their frames under a known ebx (game-db-small.js, game-db-pool.js;
    // 007b0730 passes it, game-rules-groups.js): J2's load and body give 0. A step from 007a6990
    // has no ebx to start from (the snapshots do not record it)
    '007b07f2/007a6990#5': ZRES,
    // W1-X1: the people read (0074a004/00742a00#1) and the whole DATABASE step (0043c34d/00749ae0#1)
    // differed past 0081b4c0 (the append stored its stack slot, not its argument); both 0 now
    // (game-db-mgrs2.js; src/test/game-dbx1.test.js).
    // W1-Z3: 007b2580 (FIXTURE vf3) ported; the step now reaches 0061c430's handling of today's fixtures
    // (about 147 functions of the match day not ported yet)
    // W1-Z5: blocks b1 (006dc9f0) and b2 (00732280) of tools/game-oracle/w1z5-blocks.tsv ported
    // (game-matchday.js, 0 on their traced calls); the step still stops in 0061c430 until b6
    '0043cb6e/0061c970#1': 'error: D2, the match day set-up reaches 0061c430 with fixtures to handle (not ported)',
  },
  '2023-017': {
    // W1-Z3: H's people read and the whole DATABASE step give 0 (0044ac30, 0044ab90, the nation
    // filter 004410f0 and its rule, the media decisions; game-db-people.js)
    // W1-Z1: J2's load and body and the competition files give 0 (007bff20, 007e4af0, 007e4b20 and
    // what they reach; game-rules-files.js)
  },
};

// a save's game date as 'year-day' (copy/game-oracle/save-dates.txt)
const DATES = (() => {
  const f = path.join(W1S.STEPS_DIR, '..', 'save-dates.txt');
  const out = {};
  if (!fs.existsSync(f)) return out;
  for (const line of fs.readFileSync(f, 'latin1').split('\n')) {
    const m = line.match(/^(.*)\.cm4\tslot \d+\tday (\d+)\tyear (\d+)/);
    if (m) out[m[1]] = `${m[3]}-${String(m[2]).padStart(3, '0')}`;
  }
  return out;
})();
const knownOf = save => KNOWN[DATES[save]] || {};

const keyed = W1S.keyed;

const saves = W1S.saves();
const have222 = saves.includes('222');
let base = null;
function baseRows() {
  if (!base) base = keyed(runSave('222').rows);
  return base;
}

test('save 222: every step a leg test owns gives 0 differences', { skip: !have222 && 'no ' + path.join(W1S.STEPS_DIR, '222') }, () => {
  const all = [...baseRows().values()];
  const rows = all.filter(r => r.leg !== 'other' && r.status !== 'skipped' && r.status !== 'no-post');
  // steps of a leg whose files are not in src/ yet (not committed) are not counted
  const absent = all.filter(r => r.status === 'skipped' && /^leg module absent/.test(r.error || '')).length;
  const known = knownOf('222');
  const bad = rows.filter(r => r.status !== 'ok' && !known[r.key]).map(r => `${r.call} ${r.callee} ${r.status} ${r.diffs} ${r.error || r.first.join(' | ')}`);
  assert.deepStrictEqual(bad, []);
  const fixed = rows.filter(r => r.status === 'ok' && known[r.key]).map(r => r.key);
  assert.deepStrictEqual(fixed, [], 'KNOWN entries that now pass: remove them');
  // the leg steps: D 1 + 5 stream opens, D2 5, E 23, F 5, G 3, H 2, I 2, J1 1, K 1 (48);
  // W1-S3 (HEAD dea0966): E4 15 (00749ae0 2, 007350f0, 0072fec0, 00437c70 11), J2 9,
  // J3 1, J4 52, L 3, M1 4 (84); W1-S4 (HEAD 5559f67): L tactics 1, M2 17 (102)
  assert.ok(rows.length + absent >= 150, `steps run: ${rows.length}, leg module absent: ${absent}`);
});

const BASE = W1S.readBaseline();
test('save 222: every step in the baseline (w1s-base222.tsv) still gives 0 differences', { skip: (!have222 && 'no 222 snapshots') || (!BASE && 'no ' + W1S.BASELINE) }, t => {
  const rows = baseRows();
  const known = knownOf('222');
  const bad = [], absent = [];
  for (const k of BASE.keys()) {
    const r = rows.get(k);
    if (!r) { bad.push(k + ' not reached'); continue; }
    // a leg whose files are not in this copy of src/ (a copy at an older
    // commit) is not counted, but noted
    if (r.status === 'skipped' && /^leg module absent/.test(r.error || '')) { absent.push(k); continue; }
    if (r.status !== 'ok') bad.push(`${k} ${r.leg} ${r.status} ${r.diffs} ${r.error || r.first.slice(0, 2).join(' | ')}`);
  }
  assert.deepStrictEqual(bad, [], 'baseline steps that no longer give 0 differences');
  assert.deepStrictEqual(Object.keys(known).filter(k => BASE.has(k)), [], 'KNOWN 222 entries that are in the baseline');
  if (absent.length) t.diagnostic(`baseline steps of a leg absent here: ${absent.length}`);
  // newly 0: a note, not a failure (see the head comment)
  const added = [...rows].filter(([k, r]) => r.status === 'ok' && !BASE.has(k)).map(([k, r]) => `${k} ${r.leg}`);
  if (added.length) {
    const msg = `${added.length} steps give 0 on 222 and are not in the baseline (add: w1s_steps.js --write-baseline): ${added.join(', ')}`;
    t.diagnostic(msg);
    console.log('# ' + msg);
  }
});

for (const save of saves.filter(s => s !== '222')) {
  test(`save ${save}: every step that is 0 on 222 is 0 here (or KNOWN)`, { skip: !have222 && 'no 222 snapshots' }, () => {
    const ok222 = new Set([...baseRows()].filter(([, r]) => r.status === 'ok').map(([k]) => k));
    const rows = keyed(runSave(save).rows);
    const known = knownOf(save);
    const bad = [], fixed = [], missing = [];
    for (const k of ok222) {
      const r = rows.get(k);
      if (!r) { missing.push(k); continue; }
      if (r.status === 'ok') { if (known[k]) fixed.push(k); } else if (!known[k]) {
        bad.push(`${k} ${r.status} ${r.diffs} ${r.error || r.first.slice(0, 2).join(' | ')}`);
      }
    }
    assert.deepStrictEqual(bad, [], 'new differences');
    assert.deepStrictEqual(fixed, [], 'KNOWN entries that now pass: remove them');
    // every step that passes on 222 is reached in this save too
    assert.deepStrictEqual(missing, [], 'steps not reached');
    for (const k of Object.keys(known)) assert.ok(ok222.has(k), 'KNOWN key not a 222 step: ' + k);
  });
}

if (!saves.length) test('W1-S step snapshots', { skip: 'no ' + W1S.STEPS_DIR }, () => {});
