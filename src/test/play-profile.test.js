// P6-PROF: the pure parts of the player profile (profile-screen.js): which
// database attribute each row of the Profile tab shows (0076b7f0), the
// conversion of the attributes stored relative to the ability (00768ec0,
// 00768f70), the goalkeeper / outfield rating and the preferred foot
// (007063f0), the boxes and their order (00706760), and the record read
// from a kick-off archive. The original's numbers (copy/web-ref/prof/
// values.json, read off prof/010 and 022) and the database export stay
// under copy/; the checks that need them skip without them.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const PS = require('../ui/profile-screen.js');

const ROOT = path.join(__dirname, '..', '..');
const VALUES = path.join(ROOT, 'copy', 'web-ref', 'prof', 'values.json');
const DB = path.join(ROOT, 'copy', 'exports', 'england-club-players-0304.csv');
const POOL = path.join(ROOT, 'copy', 'ui-build', 'play-pool.js');

// The 65 database attributes in file order (cm0304-data skill, format.md).
const FIELDS = ['goalkeeper', 'sweeper', 'defender', 'defensiveMidfielder', 'midfielder', 'attackingMidfielder', 'attacker',
  'wingBack', 'freeRole', 'rightSide', 'leftSide', 'central', 'crossing', 'dribbling', 'finishing', 'heading', 'longShots',
  'marking', 'offTheBall', 'passing', 'penalties', 'tackling', 'creativity', 'handling', 'aerialAbility', 'commandOfArea',
  'communication', 'kicking', 'throwing', 'anticipation', 'decisions', 'oneOnOnes', 'positioning', 'reflexes', 'throwIns',
  'firstTouch', 'technique', 'leftFoot', 'rightFoot', 'flair', 'corners', 'teamwork', 'workRate', 'longThrows', 'eccentricity',
  'rushingOut', 'tendencyToPunch', 'acceleration', 'setPieces', 'strength', 'stamina', 'pace', 'jumping', 'influence',
  'dirtiness', 'balance', 'bravery', 'consistency', 'aggression', 'agility', 'importantMatches', 'injuryProneness',
  'versatility', 'naturalFitness', 'determination'];
// the profile's names that differ from the database field's
const ALIAS = { 'Penalty Taking': 'penalties', 'Balance<COMMENT - playing attribute>': 'balance' };
const camel = s => ALIAS[s] || s.replace(/<[^>]*>/g, '').split(' ').map((w, i) => (i ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join('');

test('index map: each display attribute names its database field (0076b7f0 against 0071ddc0)', () => {
  assert.strictEqual(PS.DISPLAY_DB.length, 42);
  assert.strictEqual(PS.NAMES.length, 42);
  assert.strictEqual(new Set(PS.DISPLAY_DB).size, 42, 'no field twice');
  PS.DISPLAY_DB.forEach((db, d) => assert.strictEqual(FIELDS[db], camel(PS.NAMES[d]), `display ${d} ${PS.NAMES[d]} -> ${db}`));
  // what the profile leaves out: position ratings, first touch, corners,
  // throw ins, left/right foot (the foot row), and the hidden ones
  const out = FIELDS.map((f, i) => i).filter(i => !PS.DISPLAY_DB.includes(i)).map(i => FIELDS[i]);
  assert.deepStrictEqual(out.slice(12), ['throwIns', 'firstTouch', 'leftFoot', 'rightFoot', 'corners', 'dirtiness', 'consistency',
    'importantMatches', 'injuryProneness', 'versatility', 'naturalFitness']);
});

test('stored relative to the ability (00768ec0): the curve, its ends and the keeper variant (00768f70)', () => {
  assert.strictEqual(PS.shown(-120, 0), 1);                 // x < 1
  assert.strictEqual(PS.shown(127, 200), 20);               // y >= 20
  assert.strictEqual(PS.shown(-50, 180), 11);               // x 13.0 -> 11.47
  assert.strictEqual(PS.shown(-11, 180), 17);
  // the boundary the doubles hit exactly (2a + ca = -100: x 5, y 3)
  assert.strictEqual(PS.shown(-128, 156), 3);
  // monotone in both
  for (let a = -128; a < 127; a++) assert.ok(PS.shown(a + 1, 150) >= PS.shown(a, 150));
  for (let c = 0; c < 200; c++) assert.ok(PS.shown(-20, c + 1) >= PS.shown(-20, c));
  // the keeper's: the ability taken a tenth
  assert.strictEqual(PS.shownKeeper(-20, 150), PS.shown(-20, 15));
  // vf6: indexes 12..36 converted, the rest raw; keepers' Creativity / Off The Ball
  const attrs = new Array(65).fill(10);
  attrs[0] = 1; attrs[22] = -20; attrs[18] = -20; attrs[47] = 13;
  let v = PS.displayValues(attrs, 150);
  assert.strictEqual(v[35], 13, 'Acceleration raw');
  assert.strictEqual(v[26], PS.shown(-20, 150), 'Creativity converted');
  attrs[0] = 15;
  v = PS.displayValues(attrs, 150);
  assert.ok(PS.isKeeper(attrs));
  assert.strictEqual(v[26], PS.shownKeeper(-20, 150), 'a keeper\'s Creativity');
  assert.strictEqual(v[31], PS.shownKeeper(-20, 150), 'a keeper\'s Off The Ball');
  assert.strictEqual(v[12], PS.shown(10, 150), 'other converted ones as before');
});

test('special rows (007063f0): goalkeeper / outfield rating, preferred foot', () => {
  const v = new Array(42).fill(10);
  for (let i = 0; i < 11; i++) v[i] = 4;
  assert.strictEqual(PS.rating(v, false), 2);                // 44 / 11 = 4, halved
  for (let i = 0; i < 11; i++) v[i] = 1;
  assert.strictEqual(PS.rating(v, false), 1, 'at least 1');
  for (let i = 11; i < 23; i++) v[i] = 15;
  assert.strictEqual(PS.rating(v, true), 7, 'a keeper: Technical 11..22, 12 of them');
  const u = v.slice(); for (let i = 0; i < 7; i++) u[30 + i] = -1;
  assert.strictEqual(PS.rating(u, false), null, 'seven unknown values: "-"');
  assert.strictEqual(PS.footWord(5, 20), 'Right Only');
  assert.strictEqual(PS.footWord(12, 20), 'Right<prefers right foot>');
  assert.strictEqual(PS.footWord(20, 3), 'Left Only');
  assert.strictEqual(PS.footWord(20, 10), 'Left<prefers left foot>');
  assert.strictEqual(PS.footWord(16, 14), 'Either');
});

test('boxes (00706760): Technical / Goalkeeping, Mental, Physical with the special rows; sorted by name', () => {
  const attrs = new Array(65).fill(12);
  attrs[0] = 1;
  const name = d => PS.NAMES[d];
  let tb = PS.tables({ attrs, ca: 150, condition: 93 }, name);
  assert.deepStrictEqual(tb.boxes.map(b => [b.group, b.rows.length]), [['technical', 12], ['mental', 12], ['physical', 10]]);
  assert.deepStrictEqual(tb.boxes[0].rows.map(r => r.key).slice(0, 3), ['Crossing', 'Dribbling', 'Finishing']);
  assert.deepStrictEqual(tb.boxes[2].rows.slice(-3).map(r => r.key), ['Goalkeeper Rating', 'Condition', 'Preferred Foot']);
  assert.strictEqual(tb.boxes[2].rows[8].value, 93);
  // sorted by the translated name (code units), not by id
  const rev = d => String.fromCharCode(200 - d);
  tb = PS.tables({ attrs, ca: 150, condition: null }, rev);
  assert.deepStrictEqual(tb.boxes[0].rows.map(r => r.id), [22, 21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11]);
  assert.strictEqual(tb.boxes[2].rows[8].value, null, 'no condition: "-"');
  attrs[0] = 18;
  tb = PS.tables({ attrs, ca: 150 }, name);
  assert.deepStrictEqual(tb.boxes.map(b => [b.group, b.rows.length]), [['goalkeeping', 11], ['mental', 12], ['physical', 10]]);
  assert.strictEqual(tb.boxes[2].rows[7].key, 'Outfield Rating');
});

const values = fs.existsSync(VALUES) ? JSON.parse(fs.readFileSync(VALUES, 'utf8')) : null;
const RAW = d => PS.DISPLAY_DB[d] < 12 || PS.DISPLAY_DB[d] > 36;

test('the original\'s numbers: rows stored as they are equal the database (the two players of shots 010 and 022, start of 2003/04)', { skip: (!values || !fs.existsSync(DB)) && 'copy/ fixtures missing' }, () => {
  const lines = fs.readFileSync(DB, 'utf8').trim().split('\n');
  const head = lines[0].split(','), a0 = head.indexOf('goalkeeper');
  for (const pl of values.players) {
    const row = lines.find(l => l.startsWith(pl.uid + ',')).split(',');
    const attrs = FIELDS.map((f, i) => Number(row[a0 + i]));
    const v = PS.displayValues(attrs, 0);
    let n = 0;
    for (const [d, want] of Object.entries(pl.values)) if (RAW(+d)) { assert.strictEqual(v[d], want, `${pl.uid} ${PS.NAMES[d]}`); n++; }
    assert.strictEqual(n, 16);
    assert.strictEqual(PS.footWord(attrs[37], attrs[38]), pl.foot);
  }
});

test('the original\'s numbers: rows stored relative to the ability (the player of shot 010, an archive of the same weeks)', { skip: (!values || !fs.existsSync(path.join(ROOT, values ? values.players[0].archive : 'x'))) && 'copy/ fixtures missing' }, () => {
  const C = require('../io/compose.js');
  const pl = values.players[0];
  const bytes = new Uint8Array(fs.readFileSync(path.join(ROOT, pl.archive)));
  const sc = C.scan(bytes);
  const rec = sc.home.players.concat(sc.away.players).find(p => p.id === pl.uid);
  const r = PS.fromArchive(bytes, rec.at[0]);
  const v = PS.displayValues(r.attrs, pl.archiveCa);
  let n = 0;
  for (const [d, want] of Object.entries(pl.values)) if (!RAW(+d)) { assert.strictEqual(v[d], want, PS.NAMES[d]); n++; }
  assert.strictEqual(n, 15);
  // the archive's own ability (+0x80c before kick-off) carries the
  // player's temporary modifier (ACTUAL_PLAYER +0x85, 00907210): the page
  // shows that (docs/match-profile.md)
  assert.ok(r.ca >= pl.archiveCa);
});

test('archive records (MATCH_PLAYER::pack): the pool\'s players against the database export', { skip: (!fs.existsSync(POOL) || !fs.existsSync(DB)) && 'copy/ data missing' }, () => {
  const zlib = require('node:zlib');
  const C = require('../io/compose.js');
  const src = fs.readFileSync(POOL, 'utf8');
  const P = JSON.parse(src.slice(src.indexOf('{'), src.lastIndexOf('}') + 1));
  const lines = fs.readFileSync(DB, 'utf8').trim().split('\n');
  const head = lines[0].split(','), a0 = head.indexOf('goalkeeper');
  const db = new Map(lines.slice(1).map(l => l.split(',')).map(c => [Number(c[0]), c]));
  let eq = 0, all = 0, k = 0;
  for (const g of P.groups) {
    for (const id of Object.keys(P.archives[g.save]).slice(0, 3)) {
      const v = new Uint8Array(zlib.gunzipSync(Buffer.from(P.archives[g.save][id], 'base64')));
      const sc = C.scan(v);
      for (const pl of sc.home.players.concat(sc.away.players)) {
        const row = db.get(pl.id);
        if (!row) continue;
        const r = PS.fromArchive(v, pl.at[0]);
        assert.ok(r.ca > 0 && r.ca <= 200, 'an ability');
        for (let d = 0; d < 42; d++) {
          const i = PS.DISPLAY_DB[d], want = Number(row[a0 + i]);
          if (!RAW(d) || !want) continue;
          all++; if (PS.displayValues(r.attrs, r.ca)[d] === want) eq++;
        }
      }
    }
    if (++k >= 8) break;
  }
  // the saves have moved on from the database (training, ageing); a wrong
  // index would match about one value in ten
  assert.ok(all > 1000, 'enough values: ' + all);
  assert.ok(eq / all > 0.8, `equal ${eq} / ${all}`);
});
