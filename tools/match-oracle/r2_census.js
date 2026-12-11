// R2 (stream P5-R2): how close does a real match come to the controller's
// +0xb20 write (r2_hook.js)? Plays a snapshot screenless and, at every loop
// head, counts the squad's MATCH_PLAYERs by status +0x8a6 and whether
// +0xb20 is set and +0x34 is before the tick. Prints one JSON line:
//   status_end      players per status at the end (1 pitch, 2 sent off,
//                   3 replaced, 5 hurt off, 8 bench)
//   b20_by_status   loop heads x players with +0xb20 set, per status
//   b20_off_walking same for statuses other than 1/4/7 with +0x34 >= tick
//                   (still walking: the controller leaves them)
//   b20_off_still   ... with +0x34 < tick (the controller's write fires)
//   bench_marked    loop heads where a bench player (8) has +0xb20 set
//   came_on         players who went from 8 to 1, with their +0xb20 then
//   node tools/match-oracle/r2_census.js <wholejs dir>
'use strict';
const path = require('node:path');
const ROOT = path.resolve(__dirname, '../..');
const W = require(ROOT + '/src/io/match-world.js');

const dir = process.argv[2];
const snap = W.readDoc(path.join(dir, 'snap.json.gz'));
const { m, match: mt } = W.loadWorld(snap);
const rep = { save: snap.save, id: snap.id, status_end: {}, b20_by_status: {}, b20_off_walking: 0, b20_off_still: 0,
  bench_marked: 0, came_on: [], left: [] };
const prev = new Map();
let v = 1;
for (;;) {
  const t = m.i32(mt + 0xb0);
  for (const q of W.persons(m, mt)) {
    if (m.u8(q + 0x10) !== 4) continue;
    const s = m.u8(q + 0x8a6), b = m.u8(q + 0xb20);
    const was = prev.get(q);
    if (was === 8 && s === 1) rep.came_on.push([t, b]);
    if (was !== undefined && was !== s && s !== 1 && s !== 4) rep.left.push([t, s, b]);
    prev.set(q, s);
    if (!b) continue;
    rep.b20_by_status[s] = (rep.b20_by_status[s] || 0) + 1;
    if (s === 8) rep.bench_marked++;
    if (s !== 1 && s !== 4 && s !== 7) {
      if (m.i32(q + 0x34) < t) rep.b20_off_still++; else rep.b20_off_walking++;
    }
  }
  if (v !== 1) break;
  v = W.playTick(m, mt);
}
for (const s of prev.values()) rep.status_end[s] = (rep.status_end[s] || 0) + 1;
console.log(JSON.stringify(rep));
