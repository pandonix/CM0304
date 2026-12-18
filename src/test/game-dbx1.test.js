// W1-X1: the people read step (0074a004 -> 00742a00) on the save dated
// 2007-205, the first save that reaches the list append 0081b4c0 from the
// people read (the texts read vf +4 in game-db-people.js). The append used
// to store the bytes of its stack slot E+4 instead of the argument passed
// to the port; the H port calls the list's vf +4 without pushing, so the
// slot held another frame's bytes (the first u32 of 5 pointer-array blocks
// differed). docs/game-heap.md section 39.
//
// Fixtures (copy/, save-derived, not in git; skipped without them):
//   copy/game-oracle/steps/<save>/  step snapshots (w1s_steps.py)
//   copy/game-oracle/save-dates.txt the saves' game dates
// The step runs as in tools/game-oracle/w1s_steps.js ("via all": the H
// leg's registration plus every other port), from the step's pre record,
// compared with its post record (game-cmp.js rules plus sameState without
// stack and TEB, plus al). Replays records 0..post only (about 0.6 GB).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const W1S = require('../../tools/game-oracle/w1s_steps.js');
const SRC = path.join(__dirname, '..');
const T = require('./game-trace.js');
const GS = require('../game/game-state.js');
const { compare } = require('../game/game-cmp.js');
const { at } = require('../game/game-rules-base.js');

const DATE = '2007-205';
const CALL = '0074a004', CALLEE = '00742a00';

function saveOf(date) {
  const f = path.join(W1S.STEPS_DIR, '..', 'save-dates.txt');
  if (!fs.existsSync(f)) return null;
  for (const line of fs.readFileSync(f, 'latin1').split('\n')) {
    const m = line.match(/^(.*)\.cm4\tslot \d+\tday (\d+)\tyear (\d+)/);
    if (m && `${m[3]}-${String(m[2]).padStart(3, '0')}` === date && W1S.saves().includes(m[1])) return m[1];
  }
  return null;
}
const SAVE = saveOf(DATE);

// The old 0081b4c0 (before W1-X1): the value taken from the slot E+4.
function oldAppend(R, a) {
  const m = R.m, E = R.sp, u32 = v => v >>> 0;
  a = u32(a);
  let c = m.u8(u32(a + 0xc));
  if (m.u8(u32(a + 8)) === c) {
    c = (c + 1) & 0xff;
    m.w8(u32(a + 0xc), c);
    const q = u32(at(R, u32(E - 0x10), 0x00401050, 0x00eecc70, m.u32(u32(a + 4)), u32(((c << 24) >> 24) * 4)));
    m.w32(u32(a + 4), q);
  }
  const n = m.u8(u32(a + 8));
  m.w32(u32(m.u32(u32(a + 4)) + 4 * ((n << 24) >> 24)), m.u32(u32(E + 4)));
  const d = (n + 1) & 0xff;
  m.w8(u32(a + 8), d);
  return u32(d - 1);
}

// Run the step once per variant (plant(R) or null) from one replay;
// returns [{ diffs, first, appends }] in the variants' order.
function runStep(variants) {
  const dir = path.join(W1S.STEPS_DIR, SAVE);
  const idx = GS.stepIndex(dir).records;
  const pre = idx.findIndex(r => r.kind === 'pre' && r.call === CALL && r.callee === CALLEE);
  assert.ok(pre >= 0, 'the people read step is in the snapshots');
  const post = idx.findIndex(r => r.kind === 'post' && r.pre === pre);
  assert.ok(post > pre, 'the step has a post record');
  const { S, fillAll } = W1S.legSetups(SRC);
  const setup = S[CALLEE];
  assert.ok(setup && setup.leg === 'H', 'the H leg owns the step');
  const got = [];
  const out = [];
  GS.replaySteps(dir, post, (i, st) => {
    if (i === pre) {
      for (const plant of variants) {
        const esp = st.meta.esp - 4;
        const before = Object.assign({}, st, {
          files: new Map([...st.files].map(([k, o]) => [k, Object.assign({}, o, { data: o.data.slice() })])) });
        const R = T.runtimeAt(before, esp, undefined, !!setup.keepDead);
        const teb = before.regions.teb;
        if (teb && teb.len) R.m.addSegment(teb.lo, teb.buf.slice(0, teb.len));
        setup.reg(R);
        fillAll(R);
        if (plant) plant(R);
        // count the appends reached through 0081b4c0 (the path 222 never takes)
        const g = R.ports.get(0x0081b4c0);
        let appends = 0;
        R.ports.set(0x0081b4c0, (R2, ...a) => { appends++; return g(R2, ...a); });
        const eax = R.call(parseInt(CALLEE, 16), st.meta.ecx, ...setup.args(st.meta, esp, R));
        got.push({ st: GS.stateOf(R.m, R.env, before), eax, appends });
      }
    } else if (i === post) {
      for (const g of got) {
        const r = compare(st, g.st, { limit: 8 });
        const same = GS.sameState(st, g.st).filter(x => x !== 'mem.stack' && x !== 'mem.teb');
        const eaxBad = ((g.eax ^ st.meta.eax) & 0xff) !== 0;
        const diffs = r.blocks_only_a + r.blocks_only_b + r.size_differs + r.live_bytes + r.slack_nonzero[0]
          + r.slack_nonzero[1] + r.dead_bytes_differ + r.data_bytes + same.length + (eaxBad ? 1 : 0);
        out.push({ diffs, first: r.first, same, appends: g.appends });
      }
    }
  });
  return out;
}

test(`save ${DATE}: the people read through 0081b4c0 gives 0 differences; the old append is caught`,
  { skip: !SAVE && `no step snapshots of the save dated ${DATE}` }, () => {
    const [now, old] = runStep([null, R => R.ports.set(0x0081b4c0, oldAppend)]);
    assert.ok(now.appends > 0, 'the step reaches 0081b4c0 on this save');
    assert.strictEqual(now.diffs, 0, 'differences: ' + now.first.concat(now.same).join(' | '));
    // reverse check inside the test: the pre-W1-X1 append must be reported
    assert.ok(old.appends > 0);
    assert.ok(old.diffs > 0, 'the old 0081b4c0 (value from the slot E+4) is not caught');
    assert.ok(old.first.some(x => / \+0x[0-3]: /.test(x)), 'the old append differs in the first u32: ' + old.first.join(' | '));
  });
