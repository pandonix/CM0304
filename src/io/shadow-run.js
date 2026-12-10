// Shadow comparison worker for tools/match-oracle/shadow.py (plan phase P2-T).
//
// While the original engine plays a real match in Unicorn, shadow.py stops
// at calls of functions that have a JS port, records the memory the
// original call touched (each 4 KB page as it was at the call's entry) and
// what the call changed, and streams that here. This worker runs the port
// on exactly that memory and compares the return value, every byte written
// and the heap end (allocations). Pages are cached between calls, so the
// stream carries only what changed since the page was last sent.
//
// Memory the original call did not touch is not available to the port: a
// port that reads such a page reports "untracked read" (it reads something
// the original did not), and a port that writes one is compared against
// nothing and reported as well.
//
//   node src/io/shadow-run.js <out dir>      (stdin: the stream; stdout: JSON lines)
//   node src/io/shadow-run.js --repro <file> (rerun one dumped mismatch)
//   node src/io/shadow-run.js --repro-dir <dir> (rerun captured samples whose function is ported)
//
// Stream: frames [u32 length][u8 type][payload], little-endian.
//   'I' JSON {max_dumps?, tactic_library?}                    set-up
//       tactic_library (P3-E4): the replay's tactic library lists (list
//       address -> index -> record), the ports' model of those stand-ins
//       (src/core/tactic-library.js replayWorld).
//   'P' u32 page, 4096 bytes                                  page content
//   'D' u32 page, then runs (u16 offset, u16 length, bytes)   page delta
//   'C' u32 header length, JSON header, then runs (u32 addr, u32 length, bytes)
//       the check: header {id, fn, ecx, args, kind, match, eax, brk,
//       brk_after, sizes, pages, excl, ...}; the runs are the original's
//       changes (post-call bytes). Every page in `pages` was sent before.
//   'E' end: print the summary and exit
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { PORTS } = require('../test/ports.js');
const START = require('../core/start.js');
const TL = require('../core/tactic-library.js');

const PAGE = 4096;
const hex = n => '0x' + (n >>> 0).toString(16).padStart(8, '0');

class Untracked extends Error {
  constructor(kind, addr) { super(`${kind} of untracked page at ${hex(addr)}`); this.kind = kind; this.addr = addr >>> 0; }
}

// Paged memory with the Mem API the ports use (src/core/mem.js). `base`
// maps page number -> the page as the original saw it at the call's entry;
// writes go to copies (`dirty`).
//
// Views: as with Mem (P3-FX1), a port may overlay locals with
// `Object.create(m)` and allocate through that view or a view of it. The
// allocator state (heap end `brk`, block sizes) therefore lives in one
// `arena` object owned by this PagedMem; `brk` and `sizes` are accessors
// over it, so no view can keep a stale heap end of its own (P3-FX2). Byte
// access does not touch the arena.
class PagedMem {
  constructor(base, brk, sizes) {
    this.base = base;
    this.dirty = new Map();
    this.untrackedWrites = new Set();
    this.arena = { brk: brk >>> 0, sizes: new Map(sizes) };
    this.hooks = {};
  }
  get brk() { return this.arena.brk; }
  set brk(v) { this.arena.brk = v >>> 0; }
  get sizes() { return this.arena.sizes; }
  set sizes(v) { this.arena.sizes = v; }
  rpage(p) {
    const d = this.dirty.get(p);
    if (d) return d;
    const b = this.base.get(p);
    if (b) return b;
    throw new Untracked('read', p * PAGE);
  }
  wpage(p) {
    let d = this.dirty.get(p);
    if (d) return d;
    const b = this.base.get(p);
    if (b) d = Uint8Array.from(b);
    else { d = new Uint8Array(PAGE); this.untrackedWrites.add(p); }
    this.dirty.set(p, d);
    return d;
  }
  u8(a) { a >>>= 0; return this.rpage(a >>> 12)[a & 0xfff]; }
  i8(a) { return (this.u8(a) << 24) >> 24; }
  u16(a) { a >>>= 0; return this.u8(a) | (this.u8(a + 1) << 8); }
  i16(a) { return (this.u16(a) << 16) >> 16; }
  u32(a) {
    a >>>= 0;
    const o = a & 0xfff;
    if (o <= PAGE - 4) {
      const pg = this.rpage(a >>> 12);
      return (pg[o] | (pg[o + 1] << 8) | (pg[o + 2] << 16) | (pg[o + 3] << 24)) >>> 0;
    }
    return (this.u8(a) | (this.u8(a + 1) << 8) | (this.u8(a + 2) << 16) | (this.u8(a + 3) << 24)) >>> 0;
  }
  i32(a) { return this.u32(a) | 0; }
  w8(a, v) { a >>>= 0; this.wpage(a >>> 12)[a & 0xfff] = v & 0xff; }
  w16(a, v) { this.w8(a, v); this.w8(a + 1, v >>> 8); }
  w32(a, v) {
    a >>>= 0;
    const o = a & 0xfff;
    if (o <= PAGE - 4) {
      const pg = this.wpage(a >>> 12);
      pg[o] = v & 0xff; pg[o + 1] = (v >>> 8) & 0xff; pg[o + 2] = (v >>> 16) & 0xff; pg[o + 3] = (v >>> 24) & 0xff;
      return;
    }
    this.w8(a, v); this.w8(a + 1, v >>> 8); this.w8(a + 2, v >>> 16); this.w8(a + 3, v >>> 24);
  }
  malloc(size) {
    const a = this.arena;
    const addr = a.brk;
    a.brk = (addr + ((Math.max(size, 1) + 15) & ~15)) >>> 0;
    a.sizes.set(addr, size);
    return addr;
  }
  alloc(size) { return this.malloc(size); }
  realloc(p, size) {
    if (p === 0) return this.malloc(size);
    const q = this.malloc(size);
    const k = Math.min(this.arena.sizes.get(p >>> 0) || 0, size);
    if (k) this.copy(q, p, k);
    return q;
  }
  free() {}
  copy(dst, src, n) {
    const tmp = new Uint8Array(n);
    for (let i = 0; i < n; i++) tmp[i] = this.u8(src + i);
    for (let i = 0; i < n; i++) this.w8(dst + i, tmp[i]);
  }
  fill(a, n, v = 0) { for (let i = 0; i < n; i++) this.w8(a + i, v); }
  seg() { throw new Error('seg() is not available in a shadow check'); }
}

// Return value as the original's callers see it (oracle_lib.ret_value).
function retValue(kind, v) {
  switch (kind) {
    case 'i32': return v | 0;
    case 'u32': return v >>> 0;
    case 'i16': return (v << 16) >> 16;
    case 'u16': return v & 0xffff;
    case 'i8': return (v << 24) >> 24;
    case 'u8': return v & 0xff;
    default: return null;
  }
}

function sameReturn(kind, got, eax) {
  if (kind === null) return true;                   // void
  if (kind !== undefined) {
    if (typeof got !== 'number') return false;
    return retValue(kind, got) === retValue(kind, eax);
  }
  // No return kind recorded by a fixture group: the port's value must equal
  // eax, or its low 16 or 8 bits for a port that returns a short or a byte.
  if (got === undefined || got === null) return true;
  if (typeof got === 'boolean') got = got ? 1 : 0;
  if (typeof got !== 'number') return false;
  const g = got | 0;
  if ((got >>> 0) === (eax >>> 0)) return true;
  if (g >= -0x8000 && g < 0x10000 && (g & 0xffff) === (eax & 0xffff)) return true;
  return g >= -0x80 && g < 0x100 && (g & 0xff) === (eax & 0xff);
}

// plan_path (008c6ef0) stores a 28-byte stack record into the person's
// position history (array at [ecx+0x14], 0x10680 bytes) and never sets bytes
// +9..+0xb and +0x12..+0x13 of it, so the original copies stack leftovers
// there. Disassembly (only +8 byte and +0x10 word are written in that span)
// and read hooks over whole matches show nothing ever reads those bytes, so
// they are left out of the comparison for plan_path and judge_foul (which
// calls it on the referee), and nowhere else.
// leave_pitch (0090c0f0), book (0090f7e0, which calls it) and knock
// (00911440) move the player through the same path code; so does action
// (0093e8a0: runTo in most cases, plan_path in 0x1b1). The linesman and
// referee runs (00972850, 00972ad0) move their official the same way.
const PADDED_FNS = new Set(['009498b0', '00972850', '00972ad0', '008c6ef0', '00972f70', '008f5b80', '008c8340', '0090c0f0', '0090f7e0', '00911440', '0093e8a0']);
const PAD_OFFSETS = new Set([9, 10, 11, 0x12, 0x13]);
// restart_positions (00961ea0) runs on a MATCH_TEAM and moves every player
// of both squads through 008f5b80, so the padding of each of their
// histories is left out too (team list +0x534, count +0x568; the opponents
// through the first player's +0x70).
// team_knocks (0095dff0) knocks each squad member through the path code too.
const SQUAD_PADDED_FNS = new Set(['00961ea0', '0095dff0']);
// walk_off (0095dc60) runs on a MATCH_TEAM and moves every member of its own
// list +0x4cc (count byte +0x528) through 008f5b80 and 008c8340.
const OWN_SQUAD_PADDED_FNS = new Set(['0095dc60']);
// team reselect (0096c760) and the tactical change (009712b0) run on a
// MATCH_MANAGER and move members of both squads, the bench (+0x44c, count
// byte +0x564) included, through the path code.
const MGR_SQUAD_PADDED_FNS = new Set(['0096c760', '009712b0']);
// apply_referee_decision (008d9950) runs on the MATCH and reaches the
// tactical change for either side: both squads and benches.
const LEAVE_FNS = new Set(['0090c0f0', '0090f7e0']);
const MATCH_BENCH_PADDED_FNS = new Set(['008d9950', '008db2a0']);
// play_changes (008e2840) and one change record (008df600) run on the MATCH,
// gather (0095d900) on a MATCH_TEAM (MATCH at +0x62c): both teams' own lists
// (+0x4cc, count byte +0x528) and the officials (MATCH +0x70/+0x74/+0x78).
const MATCH_FULL_PADDED_FNS = new Set(['008e2840', '008df600', '0095d900', '00962920']);
// Extra time and the shoot-out on the MATCH, and the penalty-taker line-up
// (009643f0) on a MATCH_TEAM (MATCH at +0x62c): every person the match moves
// (groups_p3m7.padded_persons): per team the own list, squad, bench and
// physio (+0x448), then MATCH +0x70/+0x74/+0x78/+0x80/+0x84.
// Also the referee decision queues (008d9bf0 / 008d9ff0), physio arrival
// (008e23c0), half time (008daf30) and the match loop itself (008e3100).
// For the first four the team lists are often not on the pages the call
// touched, so they also take every object on a touched page whose match
// pointer (+0x68) is this match (SCAN_PADDED_FNS).
const MATCH_ALL_PADDED_FNS = new Set(['008d2690', '008dbc20', '008dc170', '008dc7f0', '009643f0',
  '008d9bf0', '008d9ff0', '008e23c0', '008daf30', '008e3100']);
const SCAN_PADDED_FNS = new Set(['008d9bf0', '008d9ff0', '008e23c0', '008daf30']);
function readU32(base, a) {
  a >>>= 0;
  const pg = base.get(a >>> 12);
  if (!pg || (a & 0xfff) > PAGE - 4) return null;
  const o = a & 0xfff;
  return (pg[o] | pg[o + 1] << 8 | pg[o + 2] << 16 | pg[o + 3] << 24) >>> 0;
}
function squadOf(base, team) {
  const out = [];
  const n = readU32(base, team + 0x568);
  if (n === null || n > 64) return out;
  for (let i = 0; i < n; i++) {
    const q = readU32(base, team + 0x534 + 4 * i);
    if (q) out.push(q);
  }
  return out;
}
function historyPadding(h, base) {
  const fn = String(h.fn).toLowerCase().padStart(8, '0');
  let persons;
  if (PADDED_FNS.has(fn)) {
    persons = [h.ecx >>> 0];
    // leave_pitch (and book, which reaches it) also plans a path for the new
    // restart taker when the leaving player was the taker (MATCH+0x42424);
    // the taker comes from his team's own list (+0x4cc, count byte +0x528).
    if (LEAVE_FNS.has(fn)) {
      const ecx = h.ecx >>> 0, mt = readU32(base, ecx + 0x68);
      if (mt && readU32(base, mt + 0x42424) === ecx) {
        const t = readU32(base, ecx + 0x6c);
        const pg = t ? base.get((t + 0x528) >>> 12) : null;
        const n = pg ? pg[(t + 0x528) & 0xfff] : 0;
        for (let i = 0; i < n; i++) { const q = readU32(base, t + 0x4cc + 4 * i); if (q) persons.push(q); }
      }
    }
  }
  else if (SQUAD_PADDED_FNS.has(fn)) {
    persons = squadOf(base, h.ecx >>> 0);
    const opp = persons.length ? readU32(base, persons[0] + 0x70) : null;
    if (opp) persons = persons.concat(squadOf(base, opp));
  } else if (MATCH_BENCH_PADDED_FNS.has(fn)) {
    const mt = h.ecx >>> 0;
    persons = [];
    for (const t of [readU32(base, mt + 0x88), readU32(base, mt + 0x8c)]) {
      if (!t) continue;
      persons.push(...squadOf(base, t));
      if (fn === '008db2a0') {  // full time also walks off the team's own list
        const pg4 = base.get((t + 0x528) >>> 12);
        const n4 = pg4 ? pg4[(t + 0x528) & 0xfff] : 0;
        for (let i = 0; i < n4; i++) { const q = readU32(base, t + 0x4cc + 4 * i); if (q && !persons.includes(q)) persons.push(q); }
      }
      const pg = base.get((t + 0x564) >>> 12);
      const n = pg ? pg[(t + 0x564) & 0xfff] : 0;
      for (let i = 0; i < (n < 0x80 ? n : 0); i++) {
        const q = readU32(base, t + 0x44c + 4 * i);
        if (q && !persons.includes(q)) persons.push(q);
      }
    }
  } else if (MATCH_ALL_PADDED_FNS.has(fn)) {
    const mt = fn === '009643f0' ? readU32(base, (h.ecx >>> 0) + 0x62c) : h.ecx >>> 0;
    persons = [];
    if (mt) {
      for (const t of [readU32(base, mt + 0x88), readU32(base, mt + 0x8c)]) {
        if (!t) continue;
        const byteAt = a => { const pg = base.get(a >>> 12); return pg ? pg[a & 0xfff] : 0; };
        const sq = readU32(base, t + 0x568);
        for (const [off, n] of [[0x4cc, byteAt(t + 0x528)], [0x534, Math.min(sq === null ? 0 : sq, 64)], [0x44c, byteAt(t + 0x564)]]) {
          if (n >= 0x80) continue;
          for (let j = 0; j < n; j++) persons.push(readU32(base, t + off + 4 * j));
        }
        persons.push(readU32(base, t + 0x448));
      }
      for (const o of [0x70, 0x74, 0x78, 0x80, 0x84]) persons.push(readU32(base, mt + o));
      if (SCAN_PADDED_FNS.has(fn)) {
        for (const [p, pg] of base) for (let o = 0; o + 4 <= PAGE; o += 4) {
          const obj = (p * PAGE + o - 0x14) >>> 0;
          const v = (pg[o] | pg[o + 1] << 8 | pg[o + 2] << 16 | pg[o + 3] << 24) >>> 0;
          if (v >= 0x10000000 && readU32(base, obj + 0x68) === mt) persons.push(obj);
        }
      }
    }
    persons = persons.filter((q, i) => q && persons.indexOf(q) === i);
  } else if (MATCH_FULL_PADDED_FNS.has(fn)) {
    const mt = (fn === '0095d900' || fn === '00962920') ? readU32(base, (h.ecx >>> 0) + 0x62c) : h.ecx >>> 0;
    persons = [];
    if (mt) {
      for (const t of [readU32(base, mt + 0x88), readU32(base, mt + 0x8c)]) {
        if (!t) continue;
        const pg = base.get((t + 0x528) >>> 12);
        const n = pg ? pg[(t + 0x528) & 0xfff] : 0;
        for (let i = 0; i < n; i++) persons.push(readU32(base, t + 0x4cc + 4 * i));
      }
      for (const o of [0x70, 0x74, 0x78]) persons.push(readU32(base, mt + o));
    }
    persons = persons.filter(q => q);
  } else if (MGR_SQUAD_PADDED_FNS.has(fn)) {
    const g = h.ecx >>> 0;
    persons = [];
    for (const t of [readU32(base, g + 0x6c), readU32(base, g + 0x70)]) {
      if (!t) continue;
      persons.push(...squadOf(base, t));
      const pg = base.get((t + 0x564) >>> 12);
      const n = pg ? pg[(t + 0x564) & 0xfff] : 0;
      for (let i = 0; i < (n < 0x80 ? n : 0); i++) {
        const q = readU32(base, t + 0x44c + 4 * i);
        if (q && !persons.includes(q)) persons.push(q);
      }
    }
  } else if (OWN_SQUAD_PADDED_FNS.has(fn)) {
    persons = [];
    const t = h.ecx >>> 0;
    const pg = base.get((t + 0x528) >>> 12);
    const n = pg ? pg[(t + 0x528) & 0xfff] : 0;
    for (let i = 0; i < n; i++) {
      const q = readU32(base, t + 0x4cc + 4 * i);
      if (q) persons.push(q);
    }
  } else if (fn === '008da2f0') {
    // treat_injured runs on the MATCH and moves the doctors (MATCH +0x80 /
    // +0x84), both physios (team +0x448) and players of either own list
    // (+0x4cc, count byte +0x528); it also copies whole history records.
    const mt = h.ecx >>> 0;
    persons = [readU32(base, mt + 0x80), readU32(base, mt + 0x84)];
    for (const o of [0x88, 0x8c]) {
      const t = readU32(base, mt + o);
      if (!t) continue;
      const pg = base.get((t + 0x528) >>> 12);
      const n = pg ? pg[(t + 0x528) & 0xfff] : 0;
      for (let i = 0; i < n; i++) persons.push(readU32(base, t + 0x4cc + 4 * i));
      persons.push(readU32(base, t + 0x448));
    }
    persons = persons.filter(q => q);
  } else if (fn === '008cff50') {
    // send_chaser runs on the MATCH and moves one player of either team
    // (teams at MATCH +0x88 / +0x8c).
    const a = readU32(base, (h.ecx >>> 0) + 0x88), b = readU32(base, (h.ecx >>> 0) + 0x8c);
    persons = (a ? squadOf(base, a) : []).concat(b ? squadOf(base, b) : []);
  } else return () => false;
  const hists = [];
  for (const q of persons) {
    const hist = readU32(base, q + 0x14);
    if (hist) hists.push(hist);
  }
  if (!hists.length) return () => false;
  return a => hists.some(hist => {
    const d = (a - hist) >>> 0;
    return d < 0x10680 && PAD_OFFSETS.has(d % 0x1c);
  });
}

class Worker {
  constructor(out) {
    this.out = out;
    this.cache = new Map();         // page -> Uint8Array: the page as last sent
    this.match = 0;
    this.stats = { checks: 0, ok: 0, mismatches: 0, uncovered: 0, byFn: {} };
    this.dumped = {};
    this.maxDumps = 3;
  }
  emit(o) { process.stdout.write(JSON.stringify(o) + '\n'); }
  fnStats(fn) {
    return this.stats.byFn[fn] || (this.stats.byFn[fn] = { checks: 0, ok: 0, mismatches: 0, uncovered: 0 });
  }

  page(p) {
    let pg = this.cache.get(p);
    if (!pg) { pg = new Uint8Array(PAGE); this.cache.set(p, pg); }
    return pg;
  }

  check(h, runs) {
    const st = this.fnStats(h.fn);
    st.checks++; this.stats.checks++;
    const port = PORTS[h.fn];
    const base = new Map();
    for (const p of h.pages) base.set(p, this.cache.get(p) || this.page(p));
    const m = new PagedMem(base, h.brk, h.sizes || []);
    if (this.tacticLibrary) m.tacticLibrary = this.tacticLibrary;
    const match = (h.match || this.match) >>> 0;
    if (match) m.hooks.randLog = v => START.stepArrayAppend(m, m.u32(match + 0x427a8), v);
    let got, err = null;
    try {
      if (!port) throw new Error(`no port registered for ${h.fn}`);
      got = port(m, h.ecx, h.args);
    } catch (e) {
      err = e;
    }
    // The original's post-call bytes, per page.
    const expected = new Map();
    const want = p => {
      let e = expected.get(p);
      if (!e) { e = Uint8Array.from(base.get(p) || new Uint8Array(PAGE)); expected.set(p, e); }
      return e;
    };
    for (const [addr, bytes] of runs) {
      for (let k = 0; k < bytes.length; k++) want((addr + k) >>> 12)[(addr + k) & 0xfff] = bytes[k];
    }
    const problems = [];
    // A port that says it does not cover this input (e.g. qsort with a
    // comparator not ported yet) is counted apart: neither a pass nor a
    // wrong result.
    if (err && !(err instanceof Untracked) && /not ported|unported/i.test(String(err.message))) {
      st.uncovered++; this.stats.uncovered++;
      const key = h.fn + ' ' + err.message;
      if (!this.uncoveredSeen) this.uncoveredSeen = new Set();
      if (!this.uncoveredSeen.has(key)) {
        this.uncoveredSeen.add(key);
        this.emit({ type: 'uncovered', id: h.id, fn: h.fn, name: h.name, detail: err.message, tick: h.tick, phase: h.phase });
      }
      for (const [p, e] of expected) this.cache.set(p, e);
      return;
    }
    if (err) problems.push({ what: err instanceof Untracked ? `untracked ${err.kind}` : 'port error',
      detail: String(err && err.message || err), addr: err instanceof Untracked ? hex(err.addr) : undefined,
      at: String(err && err.stack || '').split('\n').slice(1, 6).map(l => l.trim().replace(/^at /, '').replace(/\(.*\/src\//, '(')) });
    else {
      if (!sameReturn(h.kind, got, h.eax)) problems.push({ what: 'return', port: got, original: h.kind ? retValue(h.kind, h.eax) : h.eax >>> 0, kind: h.kind });
      const [xlo, xhi] = h.excl || [0, 0];
      const padded = historyPadding(h, base);
      const pages = new Set([...m.dirty.keys(), ...expected.keys()]);
      let first = null, nbytes = 0;
      for (const p of [...pages].sort((a, b) => a - b)) {
        const g = m.dirty.get(p) || base.get(p);
        const w = expected.get(p) || base.get(p);
        if (!g || !w) {
          const a = p * PAGE;
          if (a >= xlo && a + PAGE <= xhi) continue;
          problems.push({ what: 'write of untracked page', addr: hex(a) });
          continue;
        }
        for (let i = 0; i < PAGE; i++) {
          if (g[i] !== w[i]) {
            const a = p * PAGE + i;
            if (a >= xlo && a < xhi) continue;
            if (padded(a)) continue;
            nbytes++;
            if (!first) first = { addr: hex(a), port: g[i], original: w[i] };
          }
        }
      }
      if (first) problems.push({ what: 'memory', first, bytes: nbytes });
      if (m.brk !== (h.brk_after >>> 0)) problems.push({ what: 'heap end', port: hex(m.brk), original: hex(h.brk_after) });
    }
    if (problems.length) {
      st.mismatches++; this.stats.mismatches++;
      const rep = { type: 'mismatch', id: h.id, fn: h.fn, name: h.name, ecx: hex(h.ecx), args: h.args.map(hex),
        tick: h.tick, clock: h.clock, phase: h.phase, call: h.call, caller: h.caller, problems };
      const n = this.dumped[h.fn] = (this.dumped[h.fn] || 0) + 1;
      if (this.out && n <= this.maxDumps) {
        const file = path.join(this.out, `mismatch-${h.fn}-${h.id}.json`);
        const pages = {};
        for (const [p, b] of base) pages[p] = Buffer.from(b).toString('base64');
        fs.writeFileSync(file, JSON.stringify({ header: h, match: this.match, pages,
          runs: runs.map(([a, b]) => [a, Buffer.from(b).toString('hex')]) }));
        rep.repro = file;
      }
      this.emit(rep);
    } else {
      st.ok++; this.stats.ok++;
    }
    // The cache follows the original: post-call content.
    for (const [p, e] of expected) this.cache.set(p, e);
  }
}

function serve(outDir) {
  if (outDir) fs.mkdirSync(outDir, { recursive: true });
  const w = new Worker(outDir);
  let buf = Buffer.alloc(0);
  const fd = 0;
  const chunk = Buffer.alloc(1 << 20);
  for (;;) {
    let n;
    try { n = fs.readSync(fd, chunk, 0, chunk.length, null); } catch (e) {
      if (e.code === 'EAGAIN') continue;
      if (e.code === 'EOF') n = 0; else throw e;
    }
    if (n === 0) break;
    buf = buf.length ? Buffer.concat([buf, chunk.subarray(0, n)]) : Buffer.from(chunk.subarray(0, n));
    let off = 0;
    while (buf.length - off >= 5) {
      const len = buf.readUInt32LE(off);
      if (buf.length - off - 4 < len) break;
      const type = String.fromCharCode(buf[off + 4]);
      const body = buf.subarray(off + 5, off + 4 + len);
      off += 4 + len;
      if (type === 'P') {
        const p = body.readUInt32LE(0);
        w.cache.set(p, Uint8Array.from(body.subarray(4, 4 + PAGE)));
      } else if (type === 'D') {
        const pg = w.page(body.readUInt32LE(0));
        let o = 4;
        while (o < body.length) {
          const at = body.readUInt16LE(o), n2 = body.readUInt16LE(o + 2);
          pg.set(body.subarray(o + 4, o + 4 + n2), at);
          o += 4 + n2;
        }
      } else if (type === 'C') {
        const hl = body.readUInt32LE(0);
        const h = JSON.parse(body.subarray(4, 4 + hl).toString('utf8'));
        const runs = [];
        let o = 4 + hl;
        while (o < body.length) {
          const a = body.readUInt32LE(o), n2 = body.readUInt32LE(o + 4);
          runs.push([a, Uint8Array.from(body.subarray(o + 8, o + 8 + n2))]);
          o += 8 + n2;
        }
        w.check(h, runs);
      } else if (type === 'I') {
        const o = JSON.parse(body.toString('utf8'));
        w.match = (o.match || 0) >>> 0;
        if (o.max_dumps !== undefined) w.maxDumps = o.max_dumps;
        if (o.tactic_library) w.tacticLibrary = TL.replayWorld(o.tactic_library);
        w.emit({ type: 'ready', ports: Object.keys(PORTS).length });
      } else if (type === 'E') {
        w.emit({ type: 'summary', ...w.stats });
        return;
      } else {
        throw new Error('bad frame type ' + type);
      }
    }
    buf = buf.subarray(off);
  }
  w.emit({ type: 'summary', ...w.stats, eof: true });
}

// Rerun one dumped mismatch (written by the worker into the out dir).
function repro(file) {
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  const w = new Worker(null);
  w.match = d.match;
  for (const [p, b64] of Object.entries(d.pages)) w.cache.set(Number(p), new Uint8Array(Buffer.from(b64, 'base64')));
  w.emit = o => console.log(JSON.stringify(o, null, 1));
  w.check(d.header, d.runs.map(([a, hx]) => [a, new Uint8Array(Buffer.from(hx, 'hex'))]));
  const st = w.stats;
  console.log(st.mismatches ? 'MISMATCH' : 'OK');
  process.exitCode = st.mismatches ? 1 : 0;
}

// Rerun every sample under a directory (tools/match-oracle/shadow.py
// --capture writes copy/shadow/samples/<batch>/...) whose function has a
// port now; the others are counted as waiting.
function reproDir(dir) {
  const files = [];
  const walk = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(path.join(d, e.name));
      else if (e.name.endsWith('.json')) files.push(path.join(d, e.name));
    }
  };
  walk(dir);
  const w = new Worker(null);
  const bad = [];
  w.emit = o => { if (o.type === 'mismatch') bad.push(o); };
  let waiting = 0;
  const fns = new Set();
  for (const f of files.sort()) {
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (!d.header || !PORTS[d.header.fn]) { waiting++; continue; }
    fns.add(d.header.fn);
    w.cache = new Map(Object.entries(d.pages).map(([p, b]) => [Number(p), new Uint8Array(Buffer.from(b, 'base64'))]));
    w.match = d.match;
    w.check(d.header, d.runs.map(([a, hx]) => [a, new Uint8Array(Buffer.from(hx, 'hex'))]));
  }
  const st = w.stats;
  console.log(JSON.stringify({ samples: files.length, ported_functions: fns.size, checked: st.checks, ok: st.ok,
    mismatches: st.mismatches, uncovered: st.uncovered, waiting_for_a_port: waiting }));
  for (const b of bad.slice(0, 20)) console.log(JSON.stringify(b));
  process.exitCode = st.mismatches ? 1 : 0;
}

if (require.main === module) {
  if (process.argv[2] === '--repro-dir') reproDir(process.argv[3]);
  else if (process.argv[2] === '--repro') repro(process.argv[3]);
  else serve(process.argv[2] || null);
}

module.exports = { PagedMem, Worker, sameReturn, retValue };
