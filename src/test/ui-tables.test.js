// TABLE geometry (row pitch rowh + rwsp, column gap and insets) and the
// overview's incident rows (src/ui/panels.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../ui/panels.js');

test('team table columns: heading insets 6 / 6 (fcin / lcin from table/heading), 1 px apart', () => {
  assert.deepStrictEqual(P.HEAD_INSET, { left: 6, right: 6 });
  const c = P.resolveColumns(P.teamColumns(false).layo, 449, { gap: 1, left: 6, right: 6 });
  // video 04 (4.1.1): Name text at 160, Rat column from about 495
  assert.deepStrictEqual(c.map(x => 107 + x.x), [113, 144, 160, 436, 497, 524]);
  assert.deepStrictEqual(c.map(x => x.w), [30, 15, 275, 60, 26, 26]);
  // heading cells tile the row: inset and half gaps go to the edge cells
  const h = P.headingCells(c, 449, 1);
  assert.strictEqual(h[0].x, 0);
  for (let i = 1; i < h.length; i++) assert.strictEqual(h[i].x, h[i - 1].x + h[i - 1].w);
  assert.strictEqual(h[h.length - 1].x + h[h.length - 1].w, 449);
  assert.deepStrictEqual(h.map(x => x.w), [36, 16, 276, 61, 27, 33]);
});

function fakeDoc() {
  const mk = tag => ({ tagName: tag, children: [], style: {}, classList: { list: [], add(c) { this.list.push(c); } },
    attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, appendChild(ch) { this.children.push(ch); return ch; },
    set textContent(v) { this._t = v; }, get textContent() { return this._t; } });
  return { createElement: mk };
}

test('table rows: rowh + rwsp apart (rwsp 1 by default), header row height separate from its bar', () => {
  const doc = fakeDoc();
  const root = doc.createElement('div');
  const rows = [[{ text: 'a' }], [{ text: 'b' }], [{ text: 'c' }]];
  const tb = P.table(doc, root, { x: 0, y: 0, w: 100, h: 400 }, { layo: '-1', rowh: 20, rows, header: [{ text: 'h' }], headerHeight: 20 }, null);
  const tops = tb.children.filter(r => !String(r.className || '').includes('head')).map(r => r.style.top);
  assert.deepStrictEqual(tops.slice(-3), ['20px', '41px', '62px']);
  assert.strictEqual(tb.children[0].style.height, '17px');
  assert.strictEqual(tb.style.height, (20 + 3 * 21 - 1) + 'px');
  const t0 = P.table(doc, root, { x: 0, y: 0, w: 100, h: 400 }, { layo: '-1', rowh: 25, rwsp: 0, rows }, null);
  assert.deepStrictEqual(t0.children.map(r => r.style.top), ['0px', '25px', '50px']);
});

test('incident rows: one per player and kind, minutes joined, kind text and colour of 005a4710', () => {
  const t = (k, v) => k.replace(/<%string#1[^>]*>/, v && v.s1 != null ? v.s1 : '').replace(/<%number#1>/, v && v.n1 != null ? v.n1 : '');
  const rows = P.incidentRows({ t }, [
    { type: 'goal', player: 'Silva', minute: 2 }, { type: 'goal', player: 'Silva', minute: 40 },
    { type: 'penalty', player: 'Silva', minute: 70 }, { type: 'own_goal', player: 'Ruiz', minute: 12 },
    { type: 'red', player: 'Ruiz', minute: 80 }, { type: 'injury', player: 'Bo', minute: 5 }]);
  assert.deepStrictEqual(rows.map(r => [r.text, r.colour, r.minutes.join(', ')]), [
    ['Silva', 'incc', '2, 40, pen 70'], ['Ruiz own goal', 'ownc', '12'], ['Ruiz sent off', 'redc', '80'], ['Bo injured', 'injc', '5']]);
});

test('incident list: kinds below 9 only (no bookings, no substitutions); own goals under the other team', () => {
  const t = (k, v) => k.replace(/<%string#1[^>]*>/, v && v.s1 != null ? v.s1 : '');
  const rows = P.incidentRows({ t }, [{ type: 'yellow', player: 'A', minute: 3 }, { type: 'substitution', player: 'B', player2: 'C', minute: 60 },
    { type: 'goal', player: 'D', minute: 9 }, { type: 'shootout_scored', player: 'E', minute: 120 }, { type: 'shootout_missed', player: 'F', minute: 120 }]);
  assert.deepStrictEqual(rows.map(r => [r.text, r.colour]), [['D', 'incc'], ['E scored', 'penc'], ['F missed', 'misc']]);
  assert.strictEqual(P.incidentSide({ type: 'own_goal', team: 0 }), 1);
  assert.strictEqual(P.incidentSide({ type: 'goal', team: 0 }), 0);
});

test('league table rows: position moves, G.D. sign, zone tints from the stage counts', () => {
  const table = [{ team: 'A', p: 2, w: 2, d: 0, l: 0, gf: 5, ga: 1, pts: 6, prev: 2 }, { team: 'B', p: 2, w: 1, d: 0, l: 1, gf: 2, ga: 2, pts: 3, prev: 1 },
    { team: 'C', p: 2, w: 0, d: 1, l: 1, gf: 1, ga: 3, pts: 1 }, { team: 'D', p: 2, w: 0, d: 1, l: 1, gf: 0, ga: 2, pts: 1, prev: 4 }];
  const r = P.leagueRows(table, { promoted: 1, playoff: 1, relegated: 1, relegationPlayoff: 0 });
  assert.deepStrictEqual(r.map(x => x.move), ['up', 'down', null, null]);
  assert.deepStrictEqual(r.map(x => x.zone), ['prom', 'tppo', null, 'rleg']);
  assert.deepStrictEqual(r.map(x => x.stats[6]), ['+4', '0', '-2', '-2']);
  assert.strictEqual(P.leagueZone(2, 4, { relegated: 1, relegationPlayoff: 1 }), 'btpo');
});
