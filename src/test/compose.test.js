// P6-N1: new matches composed from real kick-off archives (src/io/compose.js).
// The archives are derived from the saves, so they are read from copy/ and
// the tests skip when it is absent.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../io/compose.js');

const ROOT = path.resolve(__dirname, '../..');
const SAVE = path.join(ROOT, 'copy/replay/222/members');
const NEW = path.join(ROOT, 'copy/new-matches');
const have = fs.existsSync(SAVE);
const archives = dir => fs.readdirSync(dir).filter(f => /^match_\d+\.pkm$/.test(f)).sort();
const read = f => new Uint8Array(fs.readFileSync(f));

test('scan: every archive of save 222 splits into head, two team blocks, tail and change log to its last byte', { skip: !have }, () => {
  for (const f of archives(SAVE)) {
    const b = read(path.join(SAVE, f));
    const s = C.scan(b);
    assert.strictEqual(s.home.at[0], s.headEnd, f);
    assert.strictEqual(s.away.at[0], s.home.at[1], f);
    assert.strictEqual(s.tailStart, s.away.at[1], f);
    assert.strictEqual(s.logStart, s.tailStart + 12, f);
    assert.strictEqual(s.length, b.length, f);
    for (const t of [s.home, s.away]) {
      assert.ok(t.squad >= 11 && t.squad <= 23, f);
      assert.strictEqual(t.players.length, t.squad, f);
    }
    // the fixture's clubs are packed as the team blocks pack theirs
    const eq = (x, y) => Buffer.from(b.subarray(x[0], x[1])).equals(Buffer.from(b.subarray(y[0], y[1])));
    assert.ok(eq(s.headAt.fxHomeClub, s.home.fields.club), f + ' home club');
    assert.ok(eq(s.headAt.fxAwayClub, s.away.fields.club), f + ' away club');
  }
});

// save 222 (friendlies) and every 7th archive of chelsea-20221231 (league,
// cups, derbies), when present
const RIVAL_SET = () => {
  const out = archives(SAVE).map(f => path.join(SAVE, f));
  const big = path.join(ROOT, 'copy/replay/chelsea-20221231/members');
  if (fs.existsSync(big)) out.push(...archives(big).filter((f, i) => i % 7 === 0).map(f => path.join(big, f)));
  return out;
};
test('team +0x2c follows 008e97c0 on real archives: derby 100, else the rivalry (raised to 50 only in a league)', { skip: !have }, () => {
  let n = 0;
  const kinds = new Set();
  for (const f of RIVAL_SET()) {
    const s = C.scan(read(f));
    kinds.add(s.head.x3d === 1 ? 'none' : s.head.x94 === 1 ? 'derby' : C.rivalry(s.home, s.away) ? 'rival' : 'zero');
    const h = s.head;
    const want = h.x3d === 1 ? [0, 0] : h.x94 === 1 ? [100, 100] : [C.rivalry(s.home, s.away), C.rivalry(s.away, s.home)];
    const got = [s.home.relationBase, s.away.relationBase];
    for (let k = 0; k < 2; k++) {
      const ok = got[k] === want[k] || (h.x44 === 4 && h.x94 === 0 && got[k] === Math.max(50, want[k]));
      assert.ok(ok, `${f} side ${k}: ${got[k]} want ${want[k]}`);
    }
    n++;
  }
  assert.ok(n > 40);
  if (n > 100) assert.deepStrictEqual([...kinds].sort(), ['derby', 'none', 'rival', 'zero']);
});

test('compose: a new pair from two real archives reads back with every patched field, and refuses what it cannot decide', { skip: !have }, () => {
  const v = read(path.join(SAVE, 'match_1051.pkm')), w = read(path.join(SAVE, 'match_1062.pkm'));
  const V = C.scan(v), W = C.scan(w);
  const ctx = { derbyPair: false, bOwnGroundHere: false, league: false };
  const r = C.compose(v, w, 'away', ctx, [123, 456]);
  assert.deepStrictEqual(r.N.head.seeds, [123, 456]);
  assert.strictEqual(r.N.home.club.id, V.home.club.id);
  assert.strictEqual(r.N.away.club.id, W.away.club.id);
  assert.strictEqual(r.N.head.awayClub.id, W.away.club.id);
  assert.strictEqual(r.N.away.ownGround, 0);
  assert.strictEqual(r.N.changes, 0);
  // the blocks are copied unchanged apart from the patched bytes
  const blk = (bytes, at) => Buffer.from(bytes.subarray(at[0], at[1]));
  const diff = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) d += a[i] !== b[i]; return d; };
  assert.strictEqual(diff(blk(r.bytes, r.N.home.at), blk(v, V.home.at)), r.N.home.relationBase === V.home.relationBase ? 0 : 1);
  assert.ok(diff(blk(r.bytes, r.N.away.at), blk(w, W.away.at)) <= 2);
  // a league pair that is not a derby: 007558c0 cannot be decided
  assert.throws(() => C.compose(v, w, 'away', Object.assign({}, ctx, { league: true }), [1, 2]), /league/);
  // the same club on both sides
  assert.throws(() => C.compose(v, v, 'home', ctx, [1, 2]), /same club/);
  // a derby pair: both 100 and MATCH +0x94 set
  const d = C.plan(V, W, 'away', Object.assign({}, ctx, { derbyPair: true }));
  assert.strictEqual(d.branch, C.rivalry(V.home, W.away) !== 0 ? 'derby' : 'rivalry');
});

test('the ten new matches: composing again gives the same archives', { skip: !fs.existsSync(path.join(NEW, 'new-1/meta.json')) }, () => {
  for (let n = 1; n <= 10; n++) {
    const meta = JSON.parse(fs.readFileSync(path.join(NEW, `new-${n}/meta.json`), 'utf8'));
    const src = path.join(ROOT, meta.sourceMembers);
    const v = read(path.join(src, `match_${meta.sources.home.archive}.pkm`));
    const w = read(path.join(src, `match_${meta.sources.away.archive}.pkm`));
    const r = C.compose(v, w, meta.sources.away.side, meta.ctx, meta.seeds);
    assert.ok(Buffer.from(r.bytes).equals(fs.readFileSync(path.join(ROOT, meta.pkm))), `new-${n}`);
    assert.deepStrictEqual(C.uidClashes(r.N), []);
  }
});

test('compose human: only MATCH_MANAGER +0x878 (1) and +0xd2c (0) of that side change, as in the saves\' human archives', { skip: !have }, () => {
  const v = read(path.join(SAVE, 'match_1051.pkm')), w = read(path.join(SAVE, 'match_1062.pkm'));
  const ctx = { derbyPair: false, bOwnGroundHere: false, league: false };
  const ai = C.compose(v, w, 'away', ctx, [123, 456]);
  for (const side of ['home', 'away']) {
    const h = C.compose(v, w, 'away', ctx, [123, 456], side);
    const at = h.N[side].fields.mgr878[0];
    const diff = [];
    for (let i = 0; i < h.bytes.length; i++) if (h.bytes[i] !== ai.bytes[i]) diff.push(i);
    assert.ok(diff.length >= 1 && diff.every(i => i >= at && i < at + 8), side);
    assert.strictEqual(h.N[side].manager.x878, 1);
    assert.strictEqual(h.N[side].manager.xd2c, 0);
    assert.strictEqual(h.N[side === 'home' ? 'away' : 'home'].manager.x878, 0);
  }
  assert.throws(() => C.compose(v, w, 'away', ctx, [1, 2], 'both'), /human/);
});
