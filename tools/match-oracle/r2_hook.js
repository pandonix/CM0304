// Review item R2 (stream P5-R2): does the 2D pitch controller's write to
// MATCH_PLAYER +0xb20 change the engine? Experiment only; nothing here is
// used by the page or the worker.
//
// The write (0059ceb0, the icon loop 0059d878..0059d983, the store at
// 0059d92e): in an update whose view (+0x2cc8) is 1 and with the pitch
// widget present (+0x12fc), for each icon whose object is a MATCH_PLAYER
// (type byte +0x10 == 4): when +0xb20 is set, his last planned tick +0x34
// is before the shown tick (MATCH +0xb0) and his status +0x8a6 is not 1, 4
// or 7, +0xb20 = 0.
//
// Two worlds play the same snapshot (tools/match-oracle/whole_js.py run)
// in lockstep: A as the worker plays it (no screen), B with the write
// applied at the chosen cadence. After every tick the two are compared:
// the random index (+0x4317c) and a crc of the match objects with every
// person's +0xb20 masked (so the write itself is not counted). At the end:
// the result, MATCH_STATS packed at full time, and the whole heap with the
// +0xb20 bytes masked.
//
//   node tools/match-oracle/r2_hook.js <wholejs dir> [--mode every|full|ticks|none|neg]
//        [--out file.json] [--clears-out file.tsv] [--ticks file] [--solo]
//        [--rows-out file.tsv]   B's loop heads: tick, random index, masked crc
//                                (compared with r2_unicorn.py's rows)
//
// Modes (which loop heads get the controller's icon loop):
//   every  every tick (an upper bound for any viewing mode);
//   full   Full Match: view 1 throughout; the same as every here (see the
//          report: the quiet-tick loop only skips loop heads, and the
//          write is idempotent and monotone for a player standing still);
//          Extended and the other watch modes show view 1 on a subset of
//          the ticks, so `every` bounds them too; use --ticks for an exact
//          list;
//   ticks  --ticks FILE: an explicit list of ticks (one per line);
//   none   no write (A against A: must be equal; a positive control);
//   neg    negative control: clear +0xb20 of every player ON the pitch
//          (status 1) instead; the engine's own reader (0093f504) then sees
//          a different value, and the tool must report a divergence.
// --solo: play B only and log the clears (no comparison; half the time).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const ROOT = path.resolve(__dirname, '../..');
const W = require(ROOT + '/src/io/match-world.js');

function args(argv) {
  const a = { dir: null, mode: 'every', out: null, clearsOut: null, ticks: null, solo: false, rowsOut: null };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === '--mode') a.mode = argv[++i];
    else if (v === '--out') a.out = argv[++i];
    else if (v === '--clears-out') a.clearsOut = argv[++i];
    else if (v === '--ticks') a.ticks = argv[++i];
    else if (v === '--solo') a.solo = true;
    else if (v === '--rows-out') a.rowsOut = argv[++i];
    else if (!a.dir) a.dir = v;
    else throw new Error('unexpected ' + v);
  }
  if (!a.dir) throw new Error('usage: r2_hook.js <wholejs dir> [--mode ...]');
  return a;
}

// The icon list's people: both teams' squads (W.persons, a superset of the
// MATCH_TEAM +0x44c list 00595770 builds the icons from), MATCH_PLAYERs only.
function players(m, mt) {
  return W.persons(m, mt).filter(q => m.u8(q + 0x10) === 4);
}

// The controller's write. Returns the players it cleared.
function controllerWrite(m, mt, neg) {
  const tick = m.i32(mt + 0xb0);
  const out = [];
  for (const q of players(m, mt)) {
    if (m.u8(q + 0xb20) === 0) continue;
    const s = m.u8(q + 0x8a6);
    const hit = neg ? s === 1 : (m.i32(q + 0x34) < tick && s !== 1 && s !== 4 && s !== 7);
    if (hit) { m.w8(q + 0xb20, 0); out.push({ q, status: s, last: m.i32(q + 0x34) }); }
  }
  return out;
}

// crc of the match objects with every person's +0xb20 read as 0.
function maskedCrc(m, mt) {
  const ps = W.persons(m, mt);
  const keep = ps.map(q => m.u8(q + 0xb20));
  for (const q of ps) m.w8(q + 0xb20, 0);
  const c = W.objectsCrc(m, mt);
  ps.forEach((q, k) => m.w8(q + 0xb20, keep[k]));
  return c;
}
function maskedHeapCrc(m, mt) {
  const ps = W.persons(m, mt);
  const keep = ps.map(q => m.u8(q + 0xb20));
  for (const q of ps) m.w8(q + 0xb20, 0);
  const c = zlib.crc32(W.maskedHeap(m, mt)) >>> 0;
  ps.forEach((q, k) => m.w8(q + 0xb20, keep[k]));
  return c;
}

function main() {
  const a = args(process.argv.slice(2));
  const snap = W.readDoc(path.join(a.dir, 'snap.json.gz'));
  const B = W.loadWorld(snap);
  const A = a.solo ? null : W.loadWorld(snap);
  const mt = B.match;
  let when = () => true;
  if (a.mode === 'none') when = () => false;
  else if (a.mode === 'ticks') { const s = new Set(fs.readFileSync(a.ticks, 'utf8').split(/\s+/).filter(Boolean).map(Number)); when = t => s.has(t); }
  else if (!['every', 'full', 'neg'].includes(a.mode)) throw new Error('mode ' + a.mode);
  const neg = a.mode === 'neg';
  const rep = { save: snap.save, id: snap.id, restore: snap.restore, mode: a.mode, ticks: 0, controller_updates: 0,
    clears: 0, cleared_players: [], first_clear_tick: null, first_divergence: null, ended: null };
  const clears = [], rows = [];
  const t0 = Date.now();
  let vA = 1, vB = 1;
  for (;;) {
    const t = B.m.i32(mt + 0xb0);
    if (when(t)) {
      rep.controller_updates++;
      for (const c of controllerWrite(B.m, mt, neg)) {
        rep.clears++;
        if (rep.first_clear_tick === null) rep.first_clear_tick = t;
        if (!rep.cleared_players.includes(c.q)) rep.cleared_players.push(c.q);
        clears.push([t, '0x' + c.q.toString(16), c.status, c.last]);
      }
    }
    if (a.rowsOut) rows.push([t, B.m.i32(mt + 0x4317c), maskedCrc(B.m, mt)]);
    if (A && !rep.first_divergence) {
      const ri = [A.m.i32(mt + 0x4317c), B.m.i32(mt + 0x4317c)];
      const why = [];
      if (ri[0] !== ri[1]) why.push(`random index ${ri[0]} / ${ri[1]}`);
      const ca = maskedCrc(A.m, mt), cb = maskedCrc(B.m, mt);
      if (ca !== cb) why.push('match objects (b20 masked) differ');
      if (vA !== vB) why.push(`ended ${vA} / ${vB}`);
      if (why.length) rep.first_divergence = { tick: t, why };
    }
    if (vB !== 1) break;
    vB = W.playTick(B.m, mt);
    if (A && vA === 1) vA = W.playTick(A.m, mt);
    rep.ticks++;
  }
  rep.ended = vB !== 1;
  rep.cleared_players = rep.cleared_players.map(q => '0x' + q.toString(16));
  rep.result_B = W.result(B.m, mt);
  if (rep.ended) rep.pack_B = Buffer.from(W.packStats(B.m, mt)).toString('hex');
  if (A) {
    rep.result_A = W.result(A.m, mt);
    const pa = Buffer.from(W.packStats(A.m, mt)), pb = Buffer.from(W.packStats(B.m, mt));
    rep.stats_bytes_differing = W.byteDiff(pa, pb, Math.min(pa.length, pb.length)).bytes;
    rep.end_heap_equal_b20_masked = maskedHeapCrc(A.m, mt) === maskedHeapCrc(B.m, mt) && A.m.brk === B.m.brk;
    rep.score_changed = JSON.stringify(rep.result_A.score) !== JSON.stringify(rep.result_B.score);
  }
  rep.wall_s = +((Date.now() - t0) / 1000).toFixed(1);
  if (a.clearsOut) fs.writeFileSync(a.clearsOut, clears.map(r => r.join('\t')).join('\n') + (clears.length ? '\n' : ''));
  if (a.rowsOut) {
    rows.push(['end', B.m.i32(mt + 0x4317c), maskedCrc(B.m, mt)]);
    fs.writeFileSync(a.rowsOut, rows.map(r => r.join('\t')).join('\n') + '\n');
  }
  const txt = JSON.stringify(rep);
  if (a.out) fs.writeFileSync(a.out, txt + '\n');
  console.log(txt);
}

if (require.main === module) main();
module.exports = { controllerWrite, players };
