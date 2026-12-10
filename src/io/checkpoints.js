// P3-UI3: engine checkpoints, so a match the JS engine is playing can go
// back to an earlier tick and play on from there (the page's backward seek,
// src/ui/engine-driver.js).
//
// The whole engine state is memory (src/core/mem.js: segments of bytes, the
// heap end and the allocation sizes); nothing else carries over from one
// tick to the next. A checkpoint therefore keeps, per segment, the 4 KB
// pages that differ from the world as loaded (the kick-off), plus the heap
// end and the sizes. Over a whole match that is under 1 MB a checkpoint
// (222/1051: about 90 pages at the start, 210 at full time, of 4400), and
// a page that has not changed since the previous checkpoint is shared with
// it, not copied again.
//
// pristine(i): the bytes segment i held when the world was loaded (a shorter
// array means zeros after it). The caller keeps them; they are the decoded
// world segments the Mem was filled from, so no extra copy is made.
//
// take() scans every segment once (about 4 ms for the 18 MB of a page
// world); restore(cp) scans again and writes back only the pages that
// differ from the checkpoint. Browser-safe: no node modules.
'use strict';

const PAGE = 4096;

function create(m, pristine) {
  // The segments the world was loaded with. A segment mapped later (the
  // MATCH_STATS pack's stream header, stats-world.js recordStream, made at
  // full time) is scratch for the pack, not engine state: going back drops
  // it, and the next pack maps it again.
  const segs = m.segments.slice();
  const pristineOf = segs.map((s, i) => pristine(i) || new Uint8Array(0));
  // the bytes worth looking at in segment i: the heap up to its end (memory
  // past it is never written), every other segment whole
  function extent(i, brk) {
    const s = segs[i];
    let n = i === 0 ? Math.max((brk >>> 0) - s.base, pristineOf[i].length) : s.bytes.length;
    n = Math.min(s.bytes.length, Math.ceil(n / PAGE) * PAGE);
    return n;
  }
  const w32 = a => (a.byteOffset % 4 === 0 ? new Int32Array(a.buffer, a.byteOffset, a.length >> 2) : null);
  const cur32 = segs.map(s => w32(s.bytes));
  const pri32 = pristineOf.map(w32);

  // Does page p of segment i equal `ref` (a page array, or the pristine
  // bytes when null)? Words where both sides are aligned, bytes elsewhere.
  function samePage(i, p, ref) {
    const s = segs[i].bytes, c32 = cur32[i];
    const lo = p * PAGE, hi = Math.min(lo + PAGE, s.length);
    if (ref) {
      const r32 = w32(ref);
      let k = lo;
      if (c32 && r32) {
        for (const top = lo + ((hi - lo) & ~3); k < top; k += 4) if (c32[k >> 2] !== r32[(k - lo) >> 2]) return false;
      }
      for (; k < hi; k++) if (s[k] !== ref[k - lo]) return false;
      return true;
    }
    const pr = pristineOf[i], p32 = pri32[i];
    const mid = Math.min(hi, Math.max(lo, pr.length));      // [lo, mid) against pristine, [mid, hi) against zero
    let k = lo;
    if (c32 && p32) for (const top = lo + ((mid - lo) & ~3); k < top; k += 4) if (c32[k >> 2] !== p32[k >> 2]) return false;
    for (; k < mid; k++) if (s[k] !== pr[k]) return false;
    for (; k < hi && (k & 3); k++) if (s[k] !== 0) return false;
    if (c32) for (const top = k + ((hi - k) & ~3); k < top; k += 4) if (c32[k >> 2] !== 0) return false;
    for (; k < hi; k++) if (s[k] !== 0) return false;
    return true;
  }
  function pristinePage(i, p) {
    const out = new Uint8Array(Math.min(PAGE, segs[i].bytes.length - p * PAGE));
    const pr = pristineOf[i], lo = p * PAGE;
    if (lo < pr.length) out.set(pr.subarray(lo, Math.min(lo + out.length, pr.length)));
    return out;
  }

  let last = null;
  const owned = new Set();      // every page array some checkpoint holds
  let live = [];                 // the checkpoints still kept (for the byte count)

  function take() {
    const pages = segs.map(() => new Map());
    let fresh = 0;
    for (let i = 0; i < segs.length; i++) {
      const n = extent(i, m.brk);
      for (let p = 0; p * PAGE < n; p++) {
        if (samePage(i, p, null)) continue;
        const prev = last && last.pages[i].get(p);
        if (prev && samePage(i, p, prev)) { pages[i].set(p, prev); continue; }
        const lo = p * PAGE;
        const copy = segs[i].bytes.slice(lo, Math.min(lo + PAGE, segs[i].bytes.length));
        pages[i].set(p, copy);
        owned.add(copy);
        fresh++;
      }
    }
    const cp = { pages, brk: m.brk >>> 0, sizes: Array.from(m.sizes), fresh };
    last = cp;
    live.push(cp);
    return cp;
  }

  // Memory back to checkpoint cp. Returns the pages written.
  function restore(cp) {
    let wrote = 0;
    for (let i = 0; i < segs.length; i++) {
      const n = Math.max(extent(i, m.brk), extent(i, cp.brk));
      for (let p = 0; p * PAGE < n; p++) {
        const want = cp.pages[i].get(p) || null;
        if (samePage(i, p, want)) continue;
        segs[i].bytes.set(want || pristinePage(i, p), p * PAGE);
        wrote++;
      }
    }
    if (m.segments.length > segs.length) m.segments.length = segs.length;
    m.brk = cp.brk;
    m.sizes = new Map(cp.sizes);
    last = cp;
    return wrote;
  }

  // Forget checkpoints (the caller's list after thinning): the pages only
  // they held are dropped.
  function keep(list) {
    live = list.slice();
    const used = new Set();
    for (const cp of live) for (const pm of cp.pages) for (const a of pm.values()) used.add(a);
    for (const a of [...owned]) if (!used.has(a)) owned.delete(a);
    if (last && !live.includes(last)) last = live[live.length - 1] || null;
  }

  // Bytes held by all kept checkpoints (shared pages counted once).
  function bytes() {
    let n = 0;
    for (const a of owned) n += a.length;
    return n;
  }

  return { take, restore, keep, bytes, PAGE };
}

module.exports = { create, PAGE };
