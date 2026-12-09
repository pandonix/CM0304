// The pixels of the straight pitch markings (src/render/pitch.js
// drawMarkings). Rule from reference screenshots 04 and 05 (2026-12-09):
// a 2 px line straddles its rectangle edge outwards, so with the touchline
// rectangle [46..691] the lines cover x 45-46 and 691-692.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../render/pitch.js');

function recorder() {
  const rects = [];
  return {
    rects, globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1,
    save() {}, restore() {}, beginPath() {}, arc() {}, fill() {}, stroke() {}, rect() {}, clip() {},
    fillRect(x, y, w, h) { rects.push([x, y, w, h]); },
  };
}
const covered = (rects, axis, at, lo, hi) => rects.some(([x, y, w, h]) => axis === 'x'
  ? at >= x && at < x + w && lo >= y && hi < y + h
  : at >= y && at < y + h && lo >= x && hi < x + w);

test('touchline and box lines straddle the edge outwards', () => {
  const L = P.layout(768, 534);
  const ctx = recorder();
  const mk = P.drawMarkings(ctx, L);
  const by = id => mk.list.find(p => p.id === id);
  const t = by('touchlines');
  for (const x of [t.x0 - 1, t.x0, t.x1, t.x1 + 1]) assert.ok(covered(ctx.rects, 'x', x, 200, 300), 'touchline column ' + x);
  for (const x of [t.x0 + 1, t.x1 - 1, t.x0 - 2, t.x1 + 2]) assert.ok(!covered(ctx.rects, 'x', x, 200, 300), 'no line at ' + x);
  for (const y of [t.y0 - 1, t.y0, t.y1, t.y1 + 1]) assert.ok(covered(ctx.rects, 'y', y, 300, 400), 'touchline row ' + y);
  const box = by('left-box');
  assert.ok(covered(ctx.rects, 'x', box.x1, box.y0 + 5, box.y0 + 6) && covered(ctx.rects, 'x', box.x1 + 1, box.y0 + 5, box.y0 + 6));
  assert.ok(!covered(ctx.rects, 'x', box.x1 - 1, box.y0 + 5, box.y0 + 6));
  const rbox = by('right-box');
  assert.ok(covered(ctx.rects, 'x', rbox.x0 - 1, rbox.y0 + 5, rbox.y0 + 6) && covered(ctx.rects, 'x', rbox.x0, rbox.y0 + 5, rbox.y0 + 6));
  // halfway line (0099dc60) runs over the touchlines' inner rows, which are
  // therefore blended twice there (screenshot 05)
  const half = ctx.rects.find(([x, y, w, h]) => w === 2 && h > 300 && x > 300 && x < 400);
  assert.deepStrictEqual([half[1], half[1] + half[3] - 1], [t.y0, t.y1]);
});
