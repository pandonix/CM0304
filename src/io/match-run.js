// P3-J1: play a whole match with the JS port alone and compare it with the
// original (tools/match-oracle/whole_js.py).
//
//   node src/io/match-run.js <dir | snap.json.gz> [--orig orig.json.gz] [--out json]
//        [--diff-state state-<tick>.json.gz | state-end.json.gz] [--limit N]
//
// <dir> is copy/wholejs/<save>-<id>-<restore>/ (snap.json.gz, orig.json.gz).
// From the snapshot (the first match-loop head after MATCH::start) the port
// plays tick after tick (src/io/match-world.js) until the match ends. At
// every loop head its fingerprint row (tick, clock, state bits, goals, heap
// end, crc of the match objects) is compared with the original's; at the
// original's chosen ticks and at the end the whole heap (history padding
// masked), the globals and the stand-in area are compared too. Printed:
// score and ticks against the original and the save, the first tick whose
// loop head differs, the MATCH_STATS pack (src/io/stats-world.js) against
// the original's pack at full time and the save's record, and wall time.
//
// --diff-state: also stop at that state's tick (or at the end) and list
// every differing byte run of the heap and the globals, named by object.
//
// P3-I1: a match that ends then goes through the game's post-match step
// (match-world.js postMatch), and the record packed after it is compared
// in full with the save's (the acceptance test) and with the original's own
// pack after its step (comparePostMatch; a match whose original replay does
// not give the save's record either is reported as R1 and held to the
// original's pack). --flip-post-match-byte K changes byte K of that record
// before the comparison: a negative control, the run must then fail.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const W = require('./match-world.js');

const hex = n => '0x' + (n >>> 0).toString(16).padStart(8, '0');
const STATS_RECORD = 3806;

function args(argv) {
  const a = { input: null, orig: null, out: 'text', diffState: null, limit: 40, flip: null };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === '--orig') a.orig = argv[++i];
    else if (v === '--out') a.out = argv[++i];
    else if (v === '--diff-state') a.diffState = argv[++i];
    else if (v === '--limit') a.limit = Number(argv[++i]);
    else if (v === '--flip-post-match-byte') a.flip = Number(argv[++i]);
    else if (!a.input) a.input = v;
    else throw new Error('unexpected argument ' + v);
  }
  if (!a.input) throw new Error('usage: match-run.js <dir | snap.json.gz> [--orig f] [--out json] [--diff-state f]');
  if (fs.statSync(a.input).isDirectory()) {
    a.snap = path.join(a.input, 'snap.json.gz');
    if (!a.orig && fs.existsSync(path.join(a.input, 'orig.json.gz'))) a.orig = path.join(a.input, 'orig.json.gz');
  } else a.snap = a.input;
  return a;
}

const FIELDS = ['tick', 'clock', 'flags', 'home', 'away', 'brk', 'objects_crc'];
function rowDiff(got, want) {
  const out = [];
  for (let k = 0; k < FIELDS.length; k++) if (got[k] !== want[k]) out.push(`${FIELDS[k]} port ${got[k]} original ${want[k]}`);
  return out;
}
function fullDiff(got, want) {
  const out = [];
  for (const k of ['brk', 'heap', 'image', 'standin']) if (got[k] !== want[k]) out.push(k);
  if (got.heap !== want.heap) {
    const n = Math.max(got.chunks.length, want.chunks.length);
    const bad = [];
    for (let i = 0; i < n; i++) if (got.chunks[i] !== want.chunks[i]) bad.push(hex(0x10000000 + i * W.CHUNK));
    out.push(`heap chunks differing: ${bad.length} (first ${bad.slice(0, 6).join(' ')})`);
  }
  return out;
}
const bytesDiff = (a, b, n) => { const out = []; for (let i = 0; i < n; i++) if (a[i] !== b[i]) out.push(i); return out; };
function runsOf(idx) {
  const out = [];
  for (const i of idx) {
    const l = out[out.length - 1];
    if (l && l[1] === i - 1) l[1] = i; else out.push([i, i]);
  }
  return out.map(([x, y]) => (x === y ? `${x}` : `${x}-${y}`));
}

// The post-match step on a world that has ended (P3-I1), its record
// compared with the original's side when there is one. flip: the negative
// control's byte (see the head of this file).
function postMatchReport(m, mt, save, id, orig, flip) {
  try {
    const pm = W.postMatch(m, mt, save, id);
    if (flip !== null && flip !== undefined) pm.pack[flip] ^= 0x01;
    const out = { category: pm.category, category_known: pm.category_known, flipped_byte: flip ?? undefined };
    if (orig) return Object.assign(out, W.comparePostMatch(pm.pack, orig));
    return Object.assign(out, { bytes: pm.pack.length, ok: true });
  } catch (e) {
    return { error: String(e && e.message || e), at: String(e && e.stack || '').split('\n').slice(1, 7).map(s => s.trim()), ok: false };
  }
}
function postMatchLine(p) {
  if (p.error) return `post-match step: ERROR ${p.error}`;
  const cat = `category ${p.category}${p.category_known ? '' : ' (not in the save)'}`;
  if (!p.vs_original_after_post_match) return `post-match step: ${cat}; record ${p.bytes} bytes (no original to compare)`;
  return `after the post-match step (${cat}): vs save (${STATS_RECORD} bytes) ` +
    (p.vs_save ? `${p.vs_save.bytes} differ` + (p.vs_save.bytes ? ` (${p.vs_save.runs.join(' ')})` : '') : 'no saved record') +
    `; vs original after its post-match ${p.vs_original_after_post_match.bytes}` +
    (p.vs_original_after_post_match.bytes ? ` (${p.vs_original_after_post_match.runs.join(' ')})` : '') +
    (p.r1 ? `; R1: the original's own record differs from the save in ${p.original_after_post_match_vs_save} bytes, target the original's` : '') +
    `; ${p.ok ? 'EQUAL' : 'DIFFERENT'}` + (p.flipped_byte !== undefined ? ` (negative control: byte ${p.flipped_byte} flipped)` : '');
}

// Name an address by the match object it falls in.
function namer(m, mt) {
  const objs = [[mt, m.sizes.get(mt) || 0xa0f90, 'MATCH']];
  const add = (a, nm) => { if (a && !objs.some(o => o[0] === a)) objs.push([a, m.sizes.get(a) || 0x800, nm]); };
  add(m.u32(mt + 0x68), 'ball');
  add(m.u32(mt + 0x90), 'MATCH_STATS');
  for (const [o, side] of [[0x88, 'home'], [0x8c, 'away']]) {
    const t = m.u32(mt + o);
    add(t, `team ${side}`);
    if (!t) continue;
    add(m.u32(t + 0x444), `${side} manager`);
    for (let i = 0; i < Math.min(m.u8(t + 0x528), 0x40); i++) {
      const q = m.u32(t + 0x4cc + 4 * i);
      add(q, `${side} list ${i}`);
      if (q) add(m.u32(q + 0x14), `${side} list ${i} history`);
    }
  }
  for (const o of [0x70, 0x74, 0x78, 0x7c, 0x80, 0x84]) add(m.u32(mt + o), `MATCH+${o.toString(16)} object`);
  return a => {
    for (const [b, n, nm] of objs) if (a >= b && a < b + n) return `${nm}+0x${(a - b).toString(16)}`;
    // otherwise: the allocation it falls in
    let best = 0;
    for (const k of m.sizes.keys()) if (k <= a && k > best) best = k;
    return best && a < best + m.sizes.get(best) ? `alloc ${hex(best)}(${m.sizes.get(best)})+0x${(a - best).toString(16)}` : '';
  };
}

// The port's memory against a state of the original (heap with the padding
// masked on both sides, globals, heap end).
function diffState(m, mt, file, limit) {
  const doc = W.readDoc(file);
  const o = W.loadWorld(doc);
  const name = namer(o.m, mt);
  const out = { tick: doc.tick, port_tick: m.i32(mt + 0xb0), heap_end: { port: hex(m.brk), original: hex(o.m.brk) }, runs: [] };
  const regions = [['heap', W.maskedHeap(m, mt), W.maskedHeap(o.m, mt), m.heap.base],
    ['globals', m.image.bytes, o.m.image.bytes, m.image.base]];
  for (const [what, g, w, base] of regions) {
    const n = Math.max(g.length, w.length);
    let run = null, count = 0;
    for (let i = 0; i < n; i++) {
      if (g[i] === w[i]) { run = null; continue; }
      count++;
      if (run && run.end === i) { run.end++; run.port += (g[i] ?? 0).toString(16).padStart(2, '0'); run.orig += (w[i] ?? 0).toString(16).padStart(2, '0'); continue; }
      run = { region: what, addr: base + i, end: i + 1, port: (g[i] ?? 0).toString(16).padStart(2, '0'), orig: (w[i] ?? 0).toString(16).padStart(2, '0') };
      out.runs.push(run);
    }
    out[what + '_bytes'] = count;
  }
  out.run_count = out.runs.length;
  out.runs = out.runs.slice(0, limit).map(r => ({ addr: hex(r.addr), at: name(r.addr), port: r.port.slice(0, 64), orig: r.orig.slice(0, 64), len: r.end - (r.addr - (r.region === 'heap' ? m.heap.base : m.image.base)) }));
  return out;
}

function main(argv) {
  const a = args(argv);
  const t0 = Date.now();
  const snap = W.readDoc(a.snap);
  const orig = a.orig ? W.readDoc(a.orig) : null;
  const { m, match: mt } = W.loadWorld(snap);
  const tLoad = Date.now() - t0;
  const stopTick = a.diffState ? (() => { const d = W.readDoc(a.diffState); return d.tick === 'end' ? null : d.tick; })() : null;
  const rep = { save: snap.save, id: snap.id, restore: snap.restore, start_tick: snap.tick, ticks: 0,
    first_divergence: null, full_checks: 0, full_mismatches: 0, first_full_mismatch: null, gap: null };
  const want = orig ? orig.ticks : [];
  let i = 0, ended = false;
  const t1 = Date.now();
  for (;;) {
    const r = W.row(m, mt);
    if (orig) {
      const w = want[i];
      if (!w) {
        if (!rep.first_divergence) rep.first_divergence = { tick: r[0], loop_head: i, why: ['the original had ended its match here'] };
      } else {
        const d = rowDiff(r, w);
        if (d.length && !rep.first_divergence) rep.first_divergence = { tick: w[0], loop_head: i, why: d };
        const f = orig.full[String(w[0])];
        if (f && r[0] === w[0]) {
          rep.full_checks++;
          const fd = fullDiff(W.fullFp(m, mt), f);
          if (fd.length) { rep.full_mismatches++; if (!rep.first_full_mismatch) rep.first_full_mismatch = { tick: w[0], why: fd }; }
        }
      }
    }
    if (stopTick !== null && r[0] === stopTick) break;
    let v;
    try {
      v = W.playTick(m, mt);
    } catch (e) {
      rep.gap = { tick: r[0], error: String(e && e.message || e), at: String(e && e.stack || '').split('\n').slice(1, 7).map(s => s.trim()) };
      break;
    }
    i++;
    rep.ticks++;
    if (v !== 1) { ended = true; break; }
  }
  rep.js_seconds = { load: tLoad / 1000, play: (Date.now() - t1) / 1000 };
  rep.ended = ended;
  rep.result = W.result(m, mt);
  if (orig) {
    rep.original = { result: orig.result, loop_heads: orig.ticks.length, seconds: orig.seconds };
    if (ended) {
      const er = W.row(m, mt);
      rep.end_row = rowDiff(er, orig.end.row);
      const ef = fullDiff(W.fullFp(m, mt), orig.end.full);
      rep.end_full = ef.length ? ef : 'equal';
      if (i !== orig.ticks.length && !rep.first_divergence) rep.first_divergence = { tick: er[0], loop_head: i, why: [`port ended after ${i} loop heads, original after ${orig.ticks.length}`] };
    }
  }
  if (ended) {
    try {
      const got = Buffer.from(W.packStats(m, mt));
      rep.pack = { bytes: got.length };
      if (orig) {
        const ft = Buffer.from(orig.pack_full_time, 'hex'), post = Buffer.from(orig.pack_after_post_match, 'hex');
        const d = bytesDiff(got, ft, Math.max(got.length, ft.length));
        rep.pack.vs_original_full_time = { bytes: d.length, runs: runsOf(d).slice(0, 20) };
        if (orig.saved) {
          const sv = Buffer.from(orig.saved, 'hex').subarray(0, STATS_RECORD);
          const ds = bytesDiff(got, sv, STATS_RECORD);
          const post_changed = new Set(bytesDiff(ft, post, STATS_RECORD));
          rep.pack.vs_save = { bytes: ds.length, outside_post_match_bytes: ds.filter(k => !post_changed.has(k)).length,
            runs: runsOf(ds).slice(0, 20) };
          rep.pack.original_after_post_match_vs_save = bytesDiff(post, sv, STATS_RECORD).length;
          rep.pack.post_match_step_changes = post_changed.size;
          rep.save_score = [sv[5], sv[11]];
        }
      }
    } catch (e) {
      rep.pack = { error: String(e && e.message || e) };
    }
  }
  if (a.diffState) rep.diff_state = diffState(m, mt, a.diffState, a.limit);
  // after the state diff: the step changes the memory the diff compares
  if (ended) rep.post_match = postMatchReport(m, mt, rep.save, rep.id, orig, a.flip);
  if (a.out === 'json') { console.log(JSON.stringify(rep, null, 1)); return rep; }
  const r = rep.result;
  const lines = [];
  lines.push(`${rep.save}/${rep.id} restore ${rep.restore}: port ${r.score[0]}-${r.score[1]} after ${rep.ticks} ticks (tick ${r.tick})` +
    (orig ? `; original ${orig.result.score[0]}-${orig.result.score[1]} after ${orig.ticks.length}` : '') +
    (rep.save_score ? `; save ${rep.save_score[0]}-${rep.save_score[1]}` : ''));
  lines.push(rep.gap ? `GAP at tick ${rep.gap.tick}: ${rep.gap.error}\n  ${rep.gap.at.join('\n  ')}` : `match ended: ${ended}`);
  if (orig) {
    lines.push(rep.first_divergence ? `first divergence at loop head ${rep.first_divergence.loop_head} (tick ${rep.first_divergence.tick}): ${rep.first_divergence.why.join('; ')}`
      : `every loop head equal (${i}/${orig.ticks.length})`);
    lines.push(`whole-memory checks: ${rep.full_checks}, mismatches ${rep.full_mismatches}` +
      (rep.first_full_mismatch ? ` (first at tick ${rep.first_full_mismatch.tick}: ${rep.first_full_mismatch.why.join('; ')})` : ''));
    if (ended) lines.push(`end state: row ${rep.end_row.length ? rep.end_row.join('; ') : 'equal'}; memory ${Array.isArray(rep.end_full) ? rep.end_full.join('; ') : rep.end_full}`);
  }
  if (rep.pack) {
    if (rep.pack.error) lines.push('pack: ' + rep.pack.error);
    else if (rep.pack.vs_original_full_time) {
      const p = rep.pack;
      lines.push(`MATCH_STATS pack ${p.bytes} bytes: vs original at full time ${p.vs_original_full_time.bytes} bytes differ` +
        (p.vs_save ? `; vs save (first ${STATS_RECORD}) ${p.vs_save.bytes} bytes differ, ${p.vs_save.outside_post_match_bytes} outside the ${p.post_match_step_changes} bytes the post-match step changes` +
          `; original after post-match vs save ${p.original_after_post_match_vs_save}` : ''));
    }
  }
  if (rep.post_match) lines.push(postMatchLine(rep.post_match));
  lines.push(`wall time: JS load ${rep.js_seconds.load} s, play ${rep.js_seconds.play} s` +
    (orig ? `; original (Unicorn) ${JSON.stringify(orig.seconds)}` : ''));
  if (rep.diff_state) {
    const d = rep.diff_state;
    lines.push(`state diff at tick ${d.tick} (port at ${d.port_tick}): heap end port ${d.heap_end.port} original ${d.heap_end.original}; heap ${d.heap_bytes} bytes, globals ${d.globals_bytes} bytes in ${d.run_count} runs`);
    for (const x of d.runs) lines.push('  ' + JSON.stringify(x));
  }
  console.log(lines.join('\n'));
  return rep;
}

// Stage B: the kick-off built by the port from the .pkm (match-world.js
// buildFromPkm) in the pre-match world, then the match, in lockstep with
// the Stage A world (the original's kick-off state, whose every loop head
// equals the original's). The heaps are laid out differently (database
// allocations, handles), so the comparison pairs allocations (Linker): at
// kick-off and every --every ticks, at each change of the row and at the
// end the whole of both heaps and the globals; at every loop head the row
// without the heap end and crc, the match RANDOM (MATCH +0x427b8, 0x9d4
// bytes, no pointers but its two vtables) and the heap growth since
// kick-off.
// After the end both worlds run the post-match step (P3-I1): the port's
// record against the reference world's, the save's and the original's,
// and both worlds compared once more.
//   node src/io/match-run.js <dir> --pkm [--every 500] [--out json] [--flip-post-match-byte K]
function mainPkm(argv) {
  const zlib = require('node:zlib');
  const a = { dir: null, out: 'text', every: 500, limit: 12, flip: null };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === '--pkm') continue;
    if (v === '--out') a.out = argv[++i];
    else if (v === '--every') a.every = Number(argv[++i]);
    else if (v === '--limit') a.limit = Number(argv[++i]);
    else if (v === '--flip-post-match-byte') a.flip = Number(argv[++i]);
    else a.dir = v;
  }
  const ROOT = path.resolve(__dirname, '../..');
  const t0 = Date.now();
  const pre = W.readDoc(path.join(a.dir, 'pre.json.gz'));
  const pkm = new Uint8Array(fs.readFileSync(path.join(ROOT, pre.pkm)));
  const B = W.buildFromPkm(pre, pkm);
  const tBuild = (Date.now() - t0) / 1000;
  const snap = W.readDoc(path.join(a.dir, 'snap.json.gz'));
  const origPath = path.join(a.dir, 'orig.json.gz');
  const orig = fs.existsSync(origPath) ? W.readDoc(origPath) : null;
  const A = W.loadWorld(snap);
  const L = new W.Linker(A.m, B.m, pre.brk);
  const mA = A.m, mB = B.m, ta = A.match, tb = B.match;
  const rep = { save: pre.save, id: pre.id, restore: pre.restore, stage: 'B', restore_is_away: pre.restore_is_away,
    match: { port: hex(tb), original: hex(ta) } };
  rep.kickoff = W.compareWorlds(L, ta, tb, a.limit);
  const RNG = 0x427b8, RNG_N = 0x9d4;
  const rng = (m, mt) => zlib.crc32(m.heap.bytes.subarray(mt + RNG - m.heap.base, mt + RNG + RNG_N - m.heap.base)) >>> 0;
  const short = (m, mt) => W.row(m, mt).slice(0, 5);
  const brkA0 = mA.brk, brkB0 = mB.brk;
  rep.ticks = 0; rep.first_divergence = null; rep.full_checks = 0; rep.full_mismatches = 0; rep.first_full_mismatch = null;
  rep.gap = null;
  let prev = null, ended = false, i = 0;
  const t1 = Date.now();
  const full = why => {
    rep.full_checks++;
    const c = W.compareWorlds(L, ta, tb, a.limit);
    if (c.pairs_differing || c.globals_bytes || c.unmatched_port_allocations) {
      rep.full_mismatches++;
      if (!rep.first_full_mismatch) rep.first_full_mismatch = Object.assign({ tick: mB.i32(tb + 0xb0), why }, c);
    }
  };
  for (;;) {
    const ra = short(mA, ta), rb = short(mB, tb);
    if (!rep.first_divergence) {
      const why = [];
      for (let k = 0; k < 5; k++) if (ra[k] !== rb[k]) why.push(`${FIELDS[k]} port ${rb[k]} original ${ra[k]}`);
      if (rng(mA, ta) !== rng(mB, tb)) why.push('match RANDOM');
      if (mA.brk - brkA0 !== mB.brk - brkB0) why.push(`heap growth port ${mB.brk - brkB0} original ${mA.brk - brkA0}`);
      if (orig && orig.ticks[i] && orig.ticks[i].slice(0, 5).join() !== ra.join()) why.push('reference world left the original');
      if (why.length) rep.first_divergence = { tick: rb[0], loop_head: i, why };
    }
    const key = rb.slice(2).join();
    if (i > 0 && (key !== prev || (a.every && rb[0] % a.every === 0))) full('row');
    prev = key;
    let va, vb;
    try { vb = W.playTick(mB, tb); } catch (e) {
      rep.gap = { tick: rb[0], error: String(e && e.message || e), at: String(e && e.stack || '').split('\n').slice(1, 7).map(s => s.trim()) };
      break;
    }
    va = W.playTick(mA, ta);
    i++; rep.ticks++;
    if (va !== vb) { if (!rep.first_divergence) rep.first_divergence = { tick: rb[0], loop_head: i, why: [`return port ${vb} original ${va}`] }; }
    if (vb !== 1) { ended = true; break; }
  }
  rep.ended = ended;
  if (ended) { full('end'); rep.end = W.compareWorlds(L, ta, tb, a.limit); }
  rep.js_seconds = { build: tBuild, play_both: (Date.now() - t1) / 1000 };
  rep.result = W.result(mB, tb);
  rep.reference_result = W.result(mA, ta);
  if (ended) {
    try {
      const got = Buffer.from(W.packStats(mB, tb));
      const ref = Buffer.from(W.packStats(mA, ta));
      rep.pack = { bytes: got.length, vs_reference: runsOf(bytesDiff(got, ref, Math.max(got.length, ref.length))).slice(0, 20),
        vs_reference_bytes: bytesDiff(got, ref, Math.max(got.length, ref.length)).length };
      if (orig) {
        const ft = Buffer.from(orig.pack_full_time, 'hex');
        rep.pack.vs_original_full_time = bytesDiff(got, ft, Math.max(got.length, ft.length)).length;
        if (orig.saved) {
          const sv = Buffer.from(orig.saved, 'hex').subarray(0, STATS_RECORD);
          const post = Buffer.from(orig.pack_after_post_match, 'hex');
          const changed = new Set(bytesDiff(ft, post, STATS_RECORD));
          const ds = bytesDiff(got, sv, STATS_RECORD);
          rep.pack.vs_save = ds.length;
          rep.pack.vs_save_outside_post_match = ds.filter(k => !changed.has(k)).length;
          rep.save_score = [sv[5], sv[11]];
        }
      }
    } catch (e) { rep.pack = { error: String(e && e.message || e) }; }
    rep.post_match = postMatchReport(mB, tb, pre.save, pre.id, orig, a.flip);
    let ref = null;
    try { ref = W.postMatch(mA, ta, pre.save, pre.id).pack; } catch (e) { rep.post_match.reference_error = String(e && e.message || e); rep.post_match.ok = false; }
    if (ref && !rep.post_match.error) {
      const got = Buffer.from(W.packStats(mB, tb));
      if (a.flip !== null) got[a.flip] ^= 0x01;
      rep.post_match.vs_reference = W.byteDiff(got, ref, Math.max(got.length, ref.length));
      const c = W.compareWorlds(L, ta, tb, a.limit);
      rep.post_match.worlds = { pairs_differing: c.pairs_differing, bytes: c.bytes, globals_bytes: c.globals_bytes,
        unmatched_port_allocations: c.unmatched_port_allocations, runs: c.runs.slice(0, 6) };
      if (rep.post_match.vs_reference.bytes || c.pairs_differing || c.globals_bytes || c.unmatched_port_allocations) rep.post_match.ok = false;
    }
  }
  if (a.out === 'json') { console.log(JSON.stringify(rep, null, 1)); return rep; }
  const k = rep.kickoff;
  const lines = [`${rep.save}/${rep.id} restore ${rep.restore} (stage B, from the .pkm; +0x27 restored: ${rep.restore_is_away})`,
    `kick-off: ${k.pairs} allocations paired, ${k.unmatched_port_allocations} of the port's unpaired, ${k.pairs_differing} differing (${k.bytes} bytes), globals ${k.globals_bytes} bytes`];
  for (const r of k.runs) lines.push('  ' + JSON.stringify({ port: hex(r.port), original: hex(r.original), size: r.size, offsets: r.offsets.map(x => '0x' + x.toString(16)), count: r.count }));
  const r = rep.result;
  lines.push(`port ${r.score[0]}-${r.score[1]} after ${rep.ticks} ticks; original ${rep.reference_result.score[0]}-${rep.reference_result.score[1]}` +
    (rep.save_score ? `; save ${rep.save_score[0]}-${rep.save_score[1]}` : ''));
  lines.push(rep.gap ? `GAP at tick ${rep.gap.tick}: ${rep.gap.error}\n  ${rep.gap.at.join('\n  ')}` : `match ended: ${ended}`);
  lines.push(rep.first_divergence ? `first divergence at loop head ${rep.first_divergence.loop_head} (tick ${rep.first_divergence.tick}): ${rep.first_divergence.why.join('; ')}` : `every loop head equal (${i})`);
  lines.push(`whole-memory checks (paired): ${rep.full_checks}, mismatches ${rep.full_mismatches}` +
    (rep.first_full_mismatch ? ` (first at tick ${rep.first_full_mismatch.tick}: ${rep.first_full_mismatch.pairs_differing} allocations, ${rep.first_full_mismatch.bytes} bytes, globals ${rep.first_full_mismatch.globals_bytes})` : ''));
  if (rep.first_full_mismatch) for (const x of rep.first_full_mismatch.runs.slice(0, 6)) lines.push('  ' + JSON.stringify({ port: hex(x.port), original: hex(x.original), size: x.size, offsets: x.offsets.map(y => '0x' + y.toString(16)), count: x.count }));
  if (rep.pack) lines.push(rep.pack.error ? 'pack: ' + rep.pack.error :
    `MATCH_STATS pack: vs the reference world ${rep.pack.vs_reference_bytes} bytes differ` +
    (rep.pack.vs_original_full_time !== undefined ? `; vs original at full time ${rep.pack.vs_original_full_time}` : '') +
    (rep.pack.vs_save !== undefined ? `; vs save ${rep.pack.vs_save} (${rep.pack.vs_save_outside_post_match} outside the post-match step's bytes)` : ''));
  if (rep.post_match) {
    const p = rep.post_match;
    lines.push(postMatchLine(p));
    if (p.reference_error) lines.push(`post-match step in the reference world: ERROR ${p.reference_error}`);
    if (p.vs_reference) lines.push(`after the post-match step: vs the reference world's record ${p.vs_reference.bytes} bytes; worlds (paired) ` +
      `${p.worlds.pairs_differing} allocations differ (${p.worlds.bytes} bytes), globals ${p.worlds.globals_bytes}, port's unpaired ${p.worlds.unmatched_port_allocations}`);
  }
  lines.push(`wall time: JS build ${rep.js_seconds.build} s, both worlds played ${rep.js_seconds.play_both} s`);
  console.log(lines.join('\n'));
  return rep;
}

// One tick from a state of the original (whole_js.py --dump-at T,T+1): the
// port plays tick T from the original's loop head T and is compared with
// the original's loop head T + 1 (heap with the padding masked, globals,
// heap end), each differing run named by object. The tactic library model
// comes from the snapshot in the same directory.
//   node src/io/match-run.js --one-tick <dir>/state-T.json.gz <dir>/state-T1.json.gz
function oneTick(argv) {
  const [from, to] = argv.filter(x => x !== '--one-tick');
  const doc = W.readDoc(from);
  const snap = W.readDoc(path.join(path.dirname(from), 'snap.json.gz'));
  doc.tactic_library = snap.tactic_library;
  const { m, match } = W.loadWorld(doc);
  const v = W.playTick(m, match);
  const d = diffState(m, match, to, 60);
  console.log(JSON.stringify({ tick: doc.tick, ret: v, heap_end: d.heap_end, heap_bytes: d.heap_bytes, globals_bytes: d.globals_bytes, runs: d.run_count }));
  for (const r of d.runs) console.log(JSON.stringify(r));
  return d;
}

if (require.main === module && process.argv.includes('--one-tick')) {
  const d = oneTick(process.argv.slice(2));
  process.exitCode = d.run_count || d.heap_end.port !== d.heap_end.original ? 1 : 0;
} else if (require.main === module && process.argv.includes('--pkm')) {
  const rep = mainPkm(process.argv.slice(2));
  process.exitCode = rep.gap || rep.first_divergence || !rep.ended || rep.full_mismatches || !rep.post_match.ok ? 1 : 0;
} else if (require.main === module) {
  const rep = main(process.argv.slice(2));
  process.exitCode = rep.gap || rep.first_divergence || !rep.ended || !(rep.post_match && rep.post_match.ok) ? 1 : 0;
}

module.exports = { main, mainPkm };
