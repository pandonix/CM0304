// TABLE geometry (row pitch rowh + rwsp, column gap and insets) and the
// overview's incident rows (src/ui/panels.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../ui/panels.js');

test('team table columns: 1 px apart inside 5 / 6 px insets match video 04 (left table at x 107, 447 wide)', () => {
  const c = P.resolveColumns(P.teamColumns(false).layo, 447, { gap: 1, left: 5, right: 6 });
  assert.deepStrictEqual(c.map(x => 107 + x.x), [112, 143, 159, 434, 495, 522]);
  assert.deepStrictEqual(c.map(x => x.w), [30, 15, 274, 60, 26, 26]);
  // without options the old tiling is unchanged
  assert.deepStrictEqual(P.resolveColumns('120, -1, 30, 120, -1', 900).map(x => x.w), [120, 315, 30, 120, 315]);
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
