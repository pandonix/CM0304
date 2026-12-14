// P6-S: a match with a human manager's substitutions made through the
// original's screen rules, for the Unicorn check (command_inject.py runs the
// original on what this writes).
//
//   node tools/match-oracle/subs_make.js <dir with pre.json.gz> <out dir> '<json>'
//     json: { side, stops: [ { from: tick | 'down', drags: [[a, b], ...], expect: {...} } ] }
//       from    the first stop at or after this tick where the session halts
//               a waiting screen; 'down' the first such stop where the side's
//               +0x5a0 byte is set (the screen opens by itself)
//       drags   squad-index pairs, each one drag of a onto b on the list
//               (tactics-model.js subRules: 008f33e0)
//       expect  optional checks: { refused: [k...] } drags the rules refuse,
//               { block: 'injured' | 'no_keeper' } the confirm stays on the
//               screen (then nothing goes in), { takenOff: [i...] }
//     auto: true  a stop that opens the side's screen by itself and is not
//               listed is handled as a user would: each injured man still on
//               is replaced by the first bench man the rules take, while they
//               take one; then the confirm (which takes off the rest)
//
// At each stop the held team state is read (match-commands.js teamState),
// the drags go through the rules, the confirm checks run (005bdc60: a man
// still injured is taken off when no substitution is left), the sub list
// becomes commands in 005c02b0's order, then records stamped with the stop
// tick (buildRecords) and the live list (appendLive). Written:
//   match.pkm   the archive with its change log replaced by the list's records
//   live.json   per stop: the state, the rule results, the records; the live
//               match played to the end: result, per-tick rows
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const ROOT = path.resolve(__dirname, '../..');
const W = require(path.join(ROOT, 'src/io/match-world.js'));
const MC = require(path.join(ROOT, 'src/io/match-commands.js'));
const TM = require(path.join(ROOT, 'src/ui/tactics-model.js'));

function main(argv) {
  const [dir, out, spec] = argv;
  const want = JSON.parse(spec);
  const side = want.side;
  const pre = W.readDoc(path.join(dir, 'pre.json.gz'));
  const pkm = new Uint8Array(fs.readFileSync(path.join(ROOT, pre.pkm)));
  const B = W.buildFromPkm(pre, pkm);
  const m = B.m, mt = B.match;
  const logLen = MC.packRecords(MC.listRecords(m, mt)).length;
  const rows = [];
  const done = [];
  let v = 1, at = 0;
  while (v === 1) {
    rows.push(W.row(m, mt).slice(0, 5));
    v = W.playTick(m, mt);
    const s = MC.stopAfterStep(m, mt);
    if (!s || !s.haltsWaiting) continue;
    let st = want.stops[at];
    const listed = !!st && (st.from === 'down' ? !!s.down[side] : s.tick >= st.from);
    if (listed) at++;
    else if (want.auto && s.down[side]) st = { auto: true };
    else continue;
    const state = MC.teamState(m, mt, side);
    const R = TM.subRules(state);
    const drags = (st.drags || []).map(([a, b]) => Object.assign({ a, b }, R.substitute(a, b)));
    if (st.auto) {
      for (const p of state.players) {
        if (!p.injuredMin || p.offMin || p.role < 0 || !R.allowed()) continue;
        const b = state.players.find(q => q.role < 0 && q.status === 8 && R.substitute(q.index, p.index).ok);
        if (b) drags.push({ a: b.index, b: p.index, ok: true, kind: 'sub' });
      }
    }
    const conf = R.confirm();
    const cmds = conf.block ? [] : R.commands();
    const recs = cmds.length ? MC.buildRecords(m, mt, side, s.tick, cmds) : [];
    if (recs.length) MC.appendLive(m, mt, recs);
    const rec = { stop: s, auto: !!st.auto, subsLeft: state.subsLeft, gkSubs: state.gkSubs, squadSize: state.squadSize, linesOff: state.linesOff,
      statsLinesOwn: state.players.every(p => p.statsLine),
      players: state.players.map(p => ({ i: p.index, st: p.status, role: p.role, off: p.offMin, on: p.onMin, inj: p.injuredMin, red: p.redMin })),
      drags: drags.map(d => ({ a: d.a, b: d.b, ok: d.ok, kind: d.kind || null, why: d.why || null, message: d.message || null })),
      confirm: conf.block ? { block: conf.block.why } : { takenOff: conf.takenOff }, commands: cmds,
      records: recs.map(r => `${r.kind}@${r.tick}/${r.side}`) };
    const e = st.expect || {};
    const bad = [];
    if (e.refused) drags.forEach((d, k) => { if (e.refused.includes(k) === d.ok) bad.push(`drag ${k} ${d.ok ? 'made' : 'refused'}`); });
    if (e.block !== undefined && (conf.block ? conf.block.why : null) !== e.block) bad.push(`confirm ${JSON.stringify(rec.confirm)}`);
    if (e.takenOff && JSON.stringify(conf.takenOff || []) !== JSON.stringify(e.takenOff)) bad.push(`takenOff ${JSON.stringify(conf.takenOff)}`);
    rec.expectFailed = bad;
    done.push(rec);
    console.log(JSON.stringify({ auto: !!st.auto, tick: s.tick, type: s.type, down: s.down, subsLeft: state.subsLeft, drags: rec.drags.map(d => d.ok ? d.kind : 'x:' + d.why + (d.message ? '/' + d.message : '')),
      confirm: rec.confirm, records: rec.records, expectFailed: bad }));
  }
  if (at < want.stops.length) throw new Error(`only ${at} of ${want.stops.length} stops reached`);
  const log = MC.packRecords(MC.listRecords(m, mt));
  const outPkm = new Uint8Array(pkm.length - logLen + log.length);
  outPkm.set(pkm.subarray(0, pkm.length - logLen), 0);
  outPkm.set(log, pkm.length - logLen);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'match.pkm'), outPkm);
  const B2 = W.buildFromPkm(pre, outPkm);
  if (Buffer.compare(Buffer.from(MC.packRecords(MC.listRecords(B2.m, B2.match))), Buffer.from(log)) !== 0) throw new Error('written log does not read back');
  const after = MC.teamState(m, mt, side);
  const doc = {
    format: 'p6-s-live-1', note: 'derived from the saves: do not commit', save: pre.save, id: pre.id, side, spec: want, stops: done,
    final: { subsLeft: after.subsLeft, players: after.players.map(p => ({ i: p.index, st: p.status, off: p.offMin, on: p.onMin, inj: p.injuredMin, red: p.redMin })) },
    result: W.result(m, mt), ticks: rows.length, rows_crc: zlib.crc32(Buffer.from(JSON.stringify(rows))) >>> 0,
    pack_full_time: Buffer.from(W.packStats(m, mt)).toString('hex'),
  };
  fs.writeFileSync(path.join(out, 'live.json'), JSON.stringify(doc));
  console.log(JSON.stringify({ result: doc.result.score, ticks: doc.ticks, log_bytes: log.length,
    expectFailed: done.reduce((n, d) => n + d.expectFailed.length, 0) }));
  return doc;
}

if (require.main === module) {
  const d = main(process.argv.slice(2));
  if (d.stops.some(s => s.expectFailed.length)) process.exitCode = 2;
}
module.exports = { main };
