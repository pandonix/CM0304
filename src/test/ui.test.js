// Tests for the match screen's layout parser and engine, the commentary
// formatter and the mock driver (plan M8, T5 groundwork). The checks against
// the original XML need copy/ and are skipped with a notice without it.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../ui/layout.js');
const C = require('../ui/commentary.js');
const M = require('../ui/mock-driver.js');

const DATA = process.env.CM0304_DATA || path.join(__dirname, '..', '..', 'copy', 'CM0304-MC', 'data');
const haveData = fs.existsSync(path.join(DATA, 'screens', 'match.xml'));
const read = rel => fs.readFileSync(path.join(DATA, rel), 'latin1');
const box = n => [n.abs.x, n.abs.y, n.abs.w, n.abs.h];

// ------------------------------------------------------------------ XML ---

test('XML parser: comments, entities, self-closing tags, several roots', () => {
  const doc = L.parseXml('<?xml version="1.0"?><!DOCTYPE x SYSTEM "y"><!-- a <b> --><a k="1 &amp; 2"><b/>t&lt;x</a><c/>');
  assert.strictEqual(doc.children.length, 2);
  assert.strictEqual(doc.children[0].attrs.k, '1 & 2');
  assert.strictEqual(doc.children[0].children[0].tag, 'b');
  assert.strictEqual(doc.children[0].text, 't<x');
});

test('widget tree: props from attributes and property elements', () => {
  const t = L.parse(`<container title="T"><integer id="heig" value="40"/>
    <widget kind="labl" id="cmnt" text="hi">
      <layout kind="stks"><flags id="algn" value="vertical"/><integer id="inse" value="17"/><true id="laye"/></layout>
      <integer id="size" value="13"/><colour name="white"/><colour id="goac" red="50" green="208" blue="255"/>
      <string id="id" value="over"/>
    </widget>
    <widget kind="pbtn" height="40">Game
      Options<true id="fixe"/></widget></container>`);
  assert.strictEqual(t.kind, 'container');
  assert.strictEqual(t.props.heig, 40);
  const w = t.children[0];
  assert.strictEqual(w.kind, 'labl');
  assert.strictEqual(w.id, 'over', '<string id="id"> overrides the attribute id');
  assert.deepStrictEqual(w.colours, { colr: [255, 255, 255], goac: [50, 208, 255] });
  assert.strictEqual(w.layouts[0].kind, 'stks');
  assert.strictEqual(w.layouts[0].algn, 0x0c);
  assert.strictEqual(w.layouts[0].inse, 17);
  assert.strictEqual(w.layouts[0].laye, true);
  assert.strictEqual(t.children[1].props.text, 'Game Options');
  assert.strictEqual(t.children[1].props.fixe, true);
});

test('layout flag words use the exe table (00c39528)', () => {
  assert.strictEqual(L.flagBits('all'), 0x0f);
  assert.strictEqual(L.flagBits('horizontal,bottom'), 0x0b);
  assert.strictEqual(L.flagBits('right, extend'), 0x42);
  assert.strictEqual(L.flagBits('top,left,right'), 0x07);
  assert.strictEqual(L.flagBits('fill'), 0x20);
  assert.strictEqual(L.flagBits('middle'), 0x10);
  assert.strictEqual(L.flagBits('centre'), null, 'text alignment words are not layout flags');
});

// ---------------------------------------------------------- attachments ---

const lay = (xml, frame) => L.layout(L.parse(xml), frame || { x: 0, y: 0, w: 200, h: 100 });

test('stks: default inset 4 on all sides; one side moves unless extend', () => {
  let t = lay('<container><widget kind="gbox" id="a"><layout kind="stks"/></widget></container>');
  assert.deepStrictEqual(box(L.find(t, 'a')), [4, 4, 192, 92]);
  t = lay('<container><widget kind="gbox" id="a" width="50" height="10"><layout kind="stks" algn="right"/></widget></container>');
  assert.deepStrictEqual(box(L.find(t, 'a')), [146, 0, 50, 10], 'moved against the right side');
  t = lay('<container><widget kind="gbox" id="a" width="50" height="10"><layout kind="stks" algn="right,extend" inse="0"/></widget></container>');
  assert.deepStrictEqual(box(L.find(t, 'a')), [0, 0, 200, 10], 'right edge stretched');
  t = lay('<container><widget kind="gbox" id="a" width="50" height="10"><layout kind="stks" algn="bottom" inse="-1"/></widget></container>');
  assert.deepStrictEqual(box(L.find(t, 'a')), [0, 91, 50, 10]);
});

test('stko: last pixel of the target side plus offs; resize or move', () => {
  const t = lay(`<container>
    <widget kind="gbox" id="m" width="90"><layout kind="stks" algn="left,top,bottom" inse="-1"/></widget>
    <widget kind="gbox" id="b" height="24">
      <layout kind="stks" algn="right,extend"/>
      <layout kind="stko" targ="m" gets="right" sets="left" offs="4"/>
    </widget>
    <widget kind="gbox" id="c" height="10"><layout kind="stko" targ="b" gets="bottom" sets="top" offs="3" move="1"/></widget>
  </container>`);
  assert.deepStrictEqual(box(L.find(t, 'm')), [-1, -1, 90, 102]);
  assert.deepStrictEqual(box(L.find(t, 'b')), [92, 0, 104, 24], 'left edge 88 + 4, right edge 200 - 4');
  assert.deepStrictEqual(box(L.find(t, 'c')).slice(1, 2), [26], 'moved under b: 23 + 3');
});

test('arve: gap 4 / offs 4 defaults; extend gives the space to the last (top) or first (bottom) child', () => {
  const kids = '<widget kind="gbox" id="a" height="10"/><widget kind="gbox" id="b" height="20"/><widget kind="gbox" id="c" height="30"/>';
  let t = lay(`<container><layout kind="arve" algn="top, extend"/>${kids}</container>`);
  assert.deepStrictEqual(['a', 'b', 'c'].map(i => [L.find(t, i).abs.y, L.find(t, i).abs.h]), [[4, 10], [18, 20], [42, 54]]);
  t = lay(`<container><layout kind="arve" algn="bottom, extend"/>${kids}</container>`);
  assert.deepStrictEqual(['a', 'b', 'c'].map(i => [L.find(t, i).abs.y, L.find(t, i).abs.h]), [[4, 34], [42, 20], [66, 30]]);
  t = lay(`<container><layout kind="arve" algn="bottom" gap="0" offs="0"/>${kids}</container>`);
  assert.deepStrictEqual(['a', 'b', 'c'].map(i => L.find(t, i).abs.y), [40, 50, 70]);
  t = lay(`<container><layout kind="arve" algn="top"/><widget kind="gbox" id="a" height="10"/><widget kind="gbox" id="h" height="10" hidn="1"/><widget kind="gbox" id="b" height="10"/></container>`);
  assert.strictEqual(L.find(t, 'b').abs.y, 18, 'hidden children are skipped');
});

test('arhz with layo -1,-1 splits the width; inse is not read by arrange', () => {
  const t = lay(`<container><layout kind="arhz" algn="left" inse="0" layo="-1,-1"/>
    <widget kind="gbox" id="a"/><widget kind="gbox" id="b"/></container>`, { x: 0, y: 0, w: 920, h: 72 });
  assert.deepStrictEqual([L.find(t, 'a').abs.x, L.find(t, 'a').abs.w, L.find(t, 'b').abs.x], [4, 454, 462]);
});

test('attachments run in reverse XML order (head-inserted list, 009a8ed0)', () => {
  const order = L._internal.ordered([{ kind: 'a', prio: 0 }, { kind: 'b', prio: 1 }, { kind: 'c', prio: 0 }]);
  assert.deepStrictEqual(order.map(o => o.kind), ['c', 'a', 'b']);
});

// ------------------------------------------- against the original files ---

const skip = haveData ? false : 'original data not found under copy/ (needs the 4.1.5 Chinese edition in copy/CM0304-MC); not counted as passed';

test('original match screen at 1024x768 matches the reference screenshot geometry', { skip }, () => {
  // Expected boxes measured on docs/2d-match-reference/screenshots/05 (4.1.4
  // at 1024x768): commentary bar y 682..721, panel tabs y 92..113 and
  // 656..677, panels x 96..1015.
  const m = L.parse(read('screens/match.xml'));
  L.layout(m, { x: 96, y: 8, w: 920, h: 718 }, { intrinsic: n => (n.kind === 'mttp' ? { h: 80 } : null) });
  assert.deepStrictEqual(box(L.find(m, 'mttl')), [96, 8, 920, 80]);
  assert.deepStrictEqual(box(L.find(m, 'pnls')), [96, 92, 920, 586]);
  assert.deepStrictEqual(box(L.find(m, 'cmif')), [96, 682, 920, 40]);
  assert.ok(L.isHidden(L.find(m, 'cmpc')) && L.isHidden(L.find(m, 'mtct')) && L.isHidden(L.find(m, 'mpdb')));
  assert.deepStrictEqual(m.colours.goac, [50, 208, 255]);
  assert.deepStrictEqual(m.colours.redc, [200, 0, 0]);
  const panels = L.find(m, 'pnls');
  assert.strictEqual(panels.props.tprp.tabs, 5);
  assert.deepStrictEqual([panels.props.bprp.tabs, panels.props.bprp.offs], [6, 5]);
});

test('original skin title bar and menu bar match the screenshot', { skip }, () => {
  const tb = L.parse(read('skins/ter/panels/match title bar.xml'));
  L.layout(tb, { x: 96, y: 8, w: 920, h: 80 }, { intrinsic: n => (n.kind === 'pict' ? { h: n.id === 'hgpc' ? 57 : 69 } : null) });
  const scores = L.findAll(tb, n => n.id === 'hgpc').map(box);
  assert.deepStrictEqual(scores, [[491, 14, 57, 57], [564, 14, 57, 57]], 'score boxes at x 491 and 564 as in the screenshot');
  assert.deepStrictEqual(box(L.find(tb, 'hpic')), [96, 8, 460, 69]);
  const mb = L.parse(read('skins/ter/panels/cm4 menu bar.xml'));
  for (const [id, h] of [['gamd', '1'], ['mttm', '0'], ['cont', '1'], ['mtpl', '0']]) L.find(mb, id).props.hidn = h;
  const k = { meno: { h: 42 }, mnp3: { h: 42 }, reci: { h: 42 } };
  L.layout(mb, { x: -1, y: -1, w: 90, h: 770 }, { intrinsic: n => k[n.kind] || null });
  // Screenshot: Pause button from y 121, Manager 171, Competitions 215,
  // Nations & Clubs 259, Screen History 303, Game Options 347.
  assert.deepStrictEqual(['mtpl', 'mang', 'cmps', 'clbs', 'rcit', 'gmop'].map(i => L.find(mb, i).abs.y), [121, 171, 215, 259, 303, 347]);
  assert.deepStrictEqual(box(L.find(mb, 'prev')), [3, 75, 40, 42]);
});

test('global panels: info bar at the bottom, right of the menu bar', { skip }, () => {
  const g = L.parse(read('skins/ter/panels/global panels.xml'));
  const k = { cmmp: { w: 90 }, infp: { h: 30 }, cmtp: { h: 84 }, cm3t: { h: 24 } };
  L.layout(g, { x: 0, y: 0, w: 1024, h: 768 }, { intrinsic: n => k[n.kind] || null });
  assert.deepStrictEqual(box(L.find(g, 'menu')), [-1, -1, 90, 770]);
  assert.deepStrictEqual(box(L.find(g, 'info')), [92, 734, 928, 30]);
  assert.deepStrictEqual(box(L.find(g, 'titl')), [92, -9, 928, 84]);
});

// ------------------------------------------------------------ commentary ---

// A sample in the events.cfg format, with our own text.
const SAMPLE = [
  '# EVENT_ONE', '= 5, 1, 0, 0, 0, 0, 0, 0, 0, SOUND_X',
  '> 10, 900', 'INGAME ENGLISH: <p1> runs', 'REPORT ENGLISH: <p1> ran', 'REPLAY ENGLISH: ',
  '> 10, 900', 'INGAME ENGLISH: <Y><p1> is booked|<p2> is next', 'REPORT ENGLISH: x', 'REPLAY ENGLISH: ',
  '> 10, 900', 'INGAME CHINESE_SIMPLIFIED: <p1> 跑动', 'REPORT CHINESE_SIMPLIFIED: <p1> 跑动了', 'REPLAY CHINESE_SIMPLIFIED: ',
  '# EVENT_TWO', '= 6, 2, 0, 0, 0, 0, 0, 0, 0',
  '> 10, 3000, 6', 'INGAME CHINESE_SIMPLIFIED: <tc> 进球!|<O>对 <t2> 不利|<R>完了', 'REPORT CHINESE_SIMPLIFIED: ', 'REPLAY CHINESE_SIMPLIFIED: ',
].join('\r\n');

test('events.cfg parser keeps variants per language', () => {
  const ev = C.parseEventsCfg(SAMPLE);
  assert.strictEqual(ev.EVENT_ONE.id, 5);
  assert.strictEqual(ev.EVENT_ONE.importance, 1);
  assert.deepStrictEqual(ev.EVENT_ONE.sounds, ['SOUND_X']);
  assert.strictEqual(ev.EVENT_ONE.langs.ENGLISH.length, 2);
  assert.strictEqual(ev.EVENT_ONE.langs.CHINESE_SIMPLIFIED.length, 1);
  assert.strictEqual(ev.EVENT_ONE.langs.ENGLISH[0].report, '<p1> ran');
  assert.strictEqual(ev.EVENT_TWO.langs.CHINESE_SIMPLIFIED[0].duration, 3000);
});

test('commentary colours: acting team, <Y>, <R>, <O>; out-of-range variant uses 0', () => {
  const db = { events: C.parseEventsCfg(SAMPLE) };
  const teams = [{ name: 'Home FC', short: 'Home', fg: [255, 255, 255], bg: [200, 0, 0] }, { name: 'Away FC', short: 'Away', fg: [0, 0, 128], bg: [240, 240, 0] }];
  const a = C.format({ key: 'EVENT_ONE', variant: 1, team: 0, args: { p1: 'Smith', p2: 'Jones' } }, db, teams, { lang: 'ENGLISH' });
  assert.deepStrictEqual(a.lines, [
    { text: 'Smith is booked', fg: [0, 0, 0], bg: [255, 240, 0], card: 'yellow' },   // the pitch's card icon (P4-W5)
    { text: 'Jones is next', fg: [255, 255, 255], bg: [200, 0, 0] },
  ]);
  const b = C.format({ key: 'EVENT_ONE', variant: 1, team: 1, args: { p1: 'Smith' } }, db, teams);
  assert.strictEqual(b.lines[0].text, 'Smith 跑动', 'Chinese has one variant: index 1 falls back to 0');
  assert.deepStrictEqual(b.lines[0].bg, [240, 240, 0]);
  const c = C.format({ key: 'EVENT_TWO', variant: 0, team: 0, args: {} }, db, teams);
  assert.deepStrictEqual(c.lines.map(l => [l.text, l.bg]), [['HOME 进球!', [200, 0, 0]], ['对 Away 不利', [240, 240, 0]], ['完了', [224, 0, 0]]]);
  assert.strictEqual(c.importance, 2);
  assert.strictEqual(C.format({ key: 'EVENT_NONE', variant: 0, team: 0 }, db, teams), null);
});

test('placeholder table is marked as placeholder', () => {
  const db = C.placeholderDb();
  assert.strictEqual(db.placeholder, true);
  const f = C.format({ key: 'EVENT_YELLOW_CARD', variant: 0, team: 0, args: { p1: 'X' } }, db, null);
  assert.strictEqual(f.placeholder, true);
  assert.deepStrictEqual(f.lines[0].bg, [255, 240, 0]);
});

test('real events.cfg: 727 events, Chinese present', { skip }, () => {
  const buf = fs.readFileSync(path.join(DATA, 'match events', 'events.cfg'));
  const ev = C.parseEventsCfg(buf.toString('utf16le').replace(/^﻿/, ''));
  assert.strictEqual(Object.keys(ev).length, 727);
  assert.strictEqual(ev.EVENT_GOAL_SCORED.importance, 2);
  assert.ok(ev.EVENT_GOAL_SCORED.langs.CHINESE_SIMPLIFIED[0].ingame.includes('<tc>'));
  assert.ok(ev.EVENT_YELLOW_CARD.langs.ENGLISH.some(v => v.ingame.startsWith('<Y>')));
  // 4.1.5 Chinese edition: every event with text has Chinese lines. In the
  // 4.1.0 file 24 events (EVENT_GOOD_BALL among them) were still English; the
  // only Latin-only ones left are 11 silent/sound events: ten written "***"
  // and EVENT_SILENT_MISSED_IN_35_YARD_SHOOTOUT, which is just "<p1>".
  const hanzi = /[\u4e00-\u9fff]/;
  const latinOnly = Object.keys(ev).filter(k => {
    const zh = ev[k].langs.CHINESE_SIMPLIFIED || [];
    return zh.length && zh.every(v => !hanzi.test(v.ingame || ''));
  });
  assert.strictEqual(latinOnly.length, 11, latinOnly.join(' '));
  assert.ok(latinOnly.every(k => ev[k].langs.CHINESE_SIMPLIFIED.every(v => v.ingame === '***' || v.ingame === '<p1>')));
  assert.ok(hanzi.test(ev.EVENT_GOOD_BALL.langs.CHINESE_SIMPLIFIED[0].ingame));
});

// ------------------------------------------------------------- driver ---

test('mock driver is deterministic and covers every incident colour', () => {
  const run = () => {
    const d = M.create({ seed: 7 });
    const keys = [];
    d.on('commentary', e => keys.push(e.key + ':' + e.variant));
    d.advance(90 * 60);
    return { keys, st: d.state, d };
  };
  const a = run(), b = run();
  assert.deepStrictEqual(a.keys, b.keys);
  assert.ok(a.st.finished);
  const types = new Set(a.st.incidents.map(i => i.type));
  for (const t of ['goal', 'own_goal', 'penalty', 'missed_penalty', 'yellow', 'red', 'injury', 'substitution']) assert.ok(types.has(t), t);
});

test('mock driver applies a substitution change', () => {
  const d = M.create({ seed: 3 });
  d.advance(600);
  const off = d.active(0)[5], on = d.teams[0].bench[2];
  assert.ok(d.applyChange({ type: 'substitution', team: 0, off: off.id, on: on.id }));
  assert.strictEqual(d.active(0)[5], on);
  const f = d.frame();
  assert.strictEqual(f.players.length, 22);
  assert.ok(f.players[0].x >= 0 && f.players[0].x <= 750 && f.players[0].y >= 0 && f.players[0].y <= 1100);
});

// ------------------------------------------------- screen fill space ---

test('FILL_SPACE: screen area beside the menu bar and above the info bar', () => {
  // A menu bar 89 wide down the left and an info bar from y 734, inset 8:
  // the 1024 x 768 screen area of the original (95, 8, 921 x 718).
  const r = L.fillSpace({ x: 0, y: 0, w: 1024, h: 768 }, [{ x: 0, y: 0, w: 89, h: 768 }, { x: 89, y: 734, w: 935, h: 34 }], 8);
  // Right of the menu bar starts 2 px inside it (x = 89 - 2), and the info
  // bar cuts the height at its top.
  assert.deepStrictEqual(r, { x: 95, y: 8, w: 921, h: 718 });
  // A sibling that does not overlap changes nothing.
  assert.deepStrictEqual(L.fillSpace({ x: 0, y: 0, w: 100, h: 50 }, [{ x: 200, y: 0, w: 10, h: 10 }], 0), { x: 0, y: 0, w: 100, h: 50 });
  // Left-of keeps 2 px of the sibling too, and wins when strictly larger.
  assert.deepStrictEqual(L.fillSpace({ x: 0, y: 0, w: 100, h: 50 }, [{ x: 49, y: 0, w: 4, h: 50 }], 0), { x: 0, y: 0, w: 51, h: 50 });
  // Equal areas keep the right-of candidate.
  assert.deepStrictEqual(L.fillSpace({ x: 0, y: 0, w: 100, h: 50 }, [{ x: 48, y: 0, w: 4, h: 50 }], 0), { x: 50, y: 0, w: 50, h: 50 });
});

// ------------------------------------------------- thin_border band ---

const SK = require('../ui/skin.js');

test('border shade table: dark half scales the colour, light half raises HSL lightness', () => {
  const t = SK.shadeTable([224, 0, 0]);
  assert.deepStrictEqual(t[0], [0, 0, 0]);
  assert.deepStrictEqual(t[64], [112, 0, 0]);
  assert.deepStrictEqual(t[127], [222, 0, 0]);
  // 128: the colour itself back through HSL.
  assert.deepStrictEqual(t[128], [224, 0, 0]);
  assert.deepStrictEqual(t[255], [255, 222, 222]);
  // Grey stays grey; white saturates.
  assert.deepStrictEqual(SK.shadeTable([128, 128, 128])[160], [159, 159, 159]);
  assert.deepStrictEqual(SK.shadeTable([255, 255, 255])[200], [255, 255, 255]);
});

test('border band: 2 px inside the box, picture halves mapped like a 9-slice', () => {
  // A 6 x 6 picture with grey value = 10 * row + column (weight 255: G - B - 1).
  const px = [];
  for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) { const g = 10 * y + x; px.push(0, g, (g - 0xff - 1 + 0x100) & 0xff); }
  const pic = { w: 6, h: 6, px };
  const band = SK.borderBand(10, 8, pic, 2, [0, 128, 0]);
  const g = (x, y) => band[y][x] && band[y][x][1];          // green channel = (128 * i) >> 7 = i below 128
  assert.strictEqual(band[3][4], null);                     // inside: not painted
  assert.strictEqual(g(0, 0), 0);
  assert.strictEqual(g(1, 1), 11);
  assert.strictEqual(g(4, 0), 3);                           // middle columns read the half column (3)
  assert.strictEqual(g(9, 0), 5);                           // last column reads the picture's last
  assert.strictEqual(g(8, 7), 54);                          // last row, column w - 2 -> picture 4
  assert.strictEqual(g(0, 4), 30);                          // middle rows read the half row (3)
});

// ------------------------------------------------ recorded frames ---

const FD = require('../ui/frame-driver.js');

test('frame driver: plays a recording through the driver interface', () => {
  const person = (x, y) => [x, y, 90, 0];
  const row = (tick, clock, state, h, a, holder) => [tick, clock, state, h, a, 0, holder, 375, 550, 0]
    .concat(...Array.from({ length: 22 }, (_, k) => person(10 * k, 20 * k)), person(1, 2), person(-20, 3), [770, 4, 270, 1]);
  const squad = side => Array.from({ length: 13 }, (_, k) => ({ index: side * 13 + k, squad: k, uid: k, name: 'P ' + k, surname: 'S' + k, shirt: k + 1, slot: k, keeper: k === 0 }));
  const doc = {
    frameFields: ['tick', 'clock', 'state', 'scoreHome', 'scoreAway', 'upSide', 'holder', 'ballX', 'ballY', 'ballZ'],
    personFields: ['x', 'y', 'heading', 'height'],
    teams: [0, 1].map(s => ({ name: 'T' + s, short: 'T' + s, kit: { fill: 0xffe00000, text: 0xffffffff, outline: 0xff000000 }, gk: { fill: 0xff808080, text: 0xffffffff, outline: 0xff000000 }, squad: squad(s) })),
    lineup: Array.from({ length: 22 }, (_, k) => [0, k, (k < 11 ? 0 : 13) + (k % 11)]).concat([[2, 1, 2], [2, 2, 1], [3, 5, 11]]),
    sideline: [[0, [['sub', 0, 12, -50, 570, 90, 0], ['doctor', -1, -1, -40, 1060, 90, 0]]]],
    frames: [row(0, 0, 0x40, 0, 0, -1), row(1, 1, 0x40, 0, 0, 3), row(2, 2, 0x40, 1, 0, -1), row(3, 2, 0x40, 1, 0, -1), row(4, 3, 0x8000080, 1, 0, -1)],
    turf: { condition: 4, covered: false, capacity: 27000, temperature: 26 }, siDate: { day: 214, year: 2003, flag: 37 },
  };
  const d = FD.create(doc);
  const seen = [];
  d.on('incident', i => seen.push(i.type));
  d.play(); d.pause();
  const f0 = d.frame();
  assert.strictEqual(f0.players.length, 22);
  assert.deepStrictEqual(f0.players[1], { x: 10, y: 20, heading: 90, lift: 0.5 });
  assert.strictEqual(f0.officials[2].kind, 'assistant');
  assert.strictEqual(f0.officials[2].lift, 1);
  assert.strictEqual(f0.sideline[0].slot, 12);
  assert.strictEqual(d.teams[0].players[0].pos, 'GK');
  d.advance(3 * 60 / 320);                                 // three ticks
  assert.deepStrictEqual(d.state.score, [1, 0]);
  assert.strictEqual(d.active(0)[5].surname, 'S11');
  assert.deepStrictEqual(seen, ['goal', 'substitution']);
  assert.strictEqual(d.frame().t, 3);
  d.advance(1);
  assert.strictEqual(d.state.finished, true);
  assert.strictEqual(d.state.half, 2);
  assert.strictEqual(FD.liftOf(7, 1), 1);
});

test('real thin_border_normal.pcx: 50 x 50 grey shade map', { skip }, () => {
  const G = require('../ui/gen-data.js');
  const pic = G.readPcx(fs.readFileSync(path.join(DATA, 'graphics', 'borders', 'thin_border_normal.pcx')));
  assert.strictEqual(pic.w, 50);
  assert.strictEqual(pic.h, 50);
  const grey = (x, y) => pic.px[3 * (y * 50 + x) + 1];
  // Neutral middle, lighter top, darker bottom and right.
  assert.strictEqual(grey(25, 25), 0x80);
  assert.ok(grey(25, 0) > 0x80 && grey(25, 49) < 0x80 && grey(49, 25) < 0x80);
  for (let i = 0; i < pic.px.length; i += 3) assert.strictEqual((pic.px[i + 1] - pic.px[i + 2] - 1) & 0xff, 0xff);
});

// Copyright guard: the placeholder lines are our own words. None may equal
// (tags and punctuation aside) a line of the original
// events.cfg, which is read from copy/ and never written here.
test('placeholder lines are not original lines', { skip }, () => {
  const buf = fs.readFileSync(path.join(DATA, 'match events', 'events.cfg'));
  const ev = C.parseEventsCfg(buf.toString('utf16le').replace(/^﻿/, ''));
  const bare = t => String(t || '').replace(/<[^>]*>/g, '').replace(/[\s!！.。,，:：|]/g, '');
  const orig = new Set();
  for (const k of Object.keys(ev)) for (const lang of Object.values(ev[k].langs || {})) for (const v of lang)
    for (const t of [v.ingame, v.report]) for (const part of String(t || '').split('|')) { const b = bare(part); if (b) orig.add(b); }
  const hits = [];
  for (const [k, lines] of Object.entries(C.PLACEHOLDER)) for (const t of lines) {
    const b = bare(t);
    if (orig.has(b)) hits.push(k + ': ' + t);
  }
  assert.ok(orig.size > 1000);
  assert.deepStrictEqual(hits, []);
});
