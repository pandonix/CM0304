// qsort as the game's own msvcr71.dll (7.10.3052) runs it, and the
// comparators the match engine hands it. The order qsort leaves equal
// elements in depends on its exact steps, and the engine sorts players
// with comparators that can tie, so the port follows the DLL step by step
// (read from its machine code; compared with it in the emulator,
// groups_p1m.py).
//
// The DLL's qsort: ranges of up to 8 elements get a selection sort that
// repeatedly moves the largest to the end. Larger ranges take the median
// of the first, middle and last element as the pivot and partition around
// it, following the pivot when it is swapped; elements equal to the pivot
// next to it are left out of both halves. The smaller half is sorted
// first, the larger one waits on a stack of 30 ranges. Swaps go byte by
// byte and are skipped when both addresses are the same.
(function (root) {
  'use strict';
  const Q = typeof require === 'function' ? require('./cached.js') : root.CMCached;
  const SK = typeof require === 'function' ? require('./sort-keys.js') : root.CMSortKeys;

  function swap(m, a, b, width) {
    if (a === b) return;
    for (let k = 0; k < width; k++) {
      const x = m.u8(a + k), y = m.u8(b + k);
      m.w8(b + k, x);
      m.w8(a + k, y);
    }
  }

  // Selection sort of [lo, hi] (both inclusive element addresses).
  function shortSort(m, lo, hi, width, cmp) {
    while (hi > lo) {
      let max = lo;
      for (let p = lo + width; p <= hi; p += width) {
        if (cmp(m, p, max) > 0) max = p;
      }
      if (max !== hi && width !== 0) swap(m, max, hi, width);
      hi -= width;
    }
  }

  // qsort(base, num, width, cmp): cmp(m, a, b) returns an int like the C
  // comparator (only its sign is used). Addresses are unsigned 32-bit.
  function qsort(m, base, num, width, cmp) {
    base >>>= 0; num >>>= 0; width >>>= 0;
    if (num < 2 || width === 0) return;
    const lostk = [], histk = [];
    let lo = base, hi = (base + (num - 1) * width) >>> 0;
    for (;;) {
      const size = Math.floor((hi - lo) / width) + 1;
      let next = false;
      if (size <= 8) {
        shortSort(m, lo, hi, width, cmp);
      } else {
        let mid = lo + Math.floor(size / 2) * width;
        if (cmp(m, lo, mid) > 0) swap(m, lo, mid, width);
        if (cmp(m, lo, hi) > 0) swap(m, lo, hi, width);
        if (cmp(m, mid, hi) > 0) swap(m, mid, hi, width);
        let loguy = lo, higuy = hi;
        for (;;) {
          let skipLow = false;
          if (mid > loguy) {
            do {
              loguy += width;
            } while (loguy < mid && cmp(m, loguy, mid) <= 0);
            if (loguy < mid) skipLow = true;
          }
          if (!skipLow) {
            do {
              loguy += width;
            } while (loguy <= hi && cmp(m, loguy, mid) <= 0);
          }
          do {
            higuy -= width;
          } while (higuy > mid && cmp(m, higuy, mid) > 0);
          if (higuy < loguy) break;
          swap(m, loguy, higuy, width);
          if (mid === higuy) mid = loguy;
        }
        higuy += width;
        let found = false;
        if (mid < higuy) {
          do {
            higuy -= width;
          } while (higuy > mid && cmp(m, higuy, mid) === 0);
          if (mid < higuy) found = true;
        }
        if (!found) {
          do {
            higuy -= width;
          } while (higuy > lo && cmp(m, higuy, mid) === 0);
        }
        if ((higuy - lo) >= (hi - loguy)) {
          if (lo < higuy) { lostk.push(lo); histk.push(higuy); }
          if (loguy < hi) { lo = loguy; next = true; }
        } else {
          if (loguy < hi) { lostk.push(loguy); histk.push(hi); }
          if (lo < higuy) { hi = higuy; next = true; }
        }
      }
      if (next) continue;
      if (!lostk.length) return;
      lo = lostk.pop();
      hi = histk.pop();
    }
  }

  // ---- the engine's comparators (cdecl, two pointers to player pointers) ----
  // Each comparator reads the player pointer at the start of its element.
  // A null player sorts after any other. Equal keys fall back to the
  // person id (+0xc): b's id less a's.
  const N = (m, a) => m.u32(a);
  // Generic shape: nulls first checked, then key(a), key(b), and
  // `order(ka, kb)` for unequal keys.
  function keyed(key, ascending) {
    return (m, a, b) => {
      const pa = N(m, a), pb = N(m, b);
      if (pa === 0) return 1;
      if (pb === 0) return -1;
      const ka = key(m, pa), kb = key(m, pb);
      if (ka === kb) return (m.i32(pb + 0xc) - m.i32(pa + 0xc)) | 0;
      return ascending ? (ka - kb) | 0 : (kb - ka) | 0;
    };
  }
  const sq = v => Math.imul(v, v);
  const flags = (m, p) => m.u16(p + 0x882);
  // 008cd600 (4.1.0 008c3380, cached.js): bit 0x20 or 0x40 of +0x882 or +0x884.
  const lowFitness = (m, p) => Q.hasFlag60(m, p);
  // 1000 for bits 2|4 of +0x882 without any of 0x700, else 0 for low
  // fitness, else 600.
  function availability(m, p) {
    const f = flags(m, p);
    if ((f & 6) !== 0 && (f & 0x700) === 0) return 1000;
    return lowFitness(m, p) ? 0 : 600;
  }
  // A player out of the match (+0x8a6 == 4 with +0x8a7 not 0, 3 or 4).
  const gone = (m, p) => {
    if (m.u8(p + 0x8a6) !== 4) return false;
    const r = m.u8(p + 0x8a7);
    return r !== 3 && r !== 4 && r !== 0;
  };
  // Bit 0 of +0x882 with the signed byte +0x7bc below 20.
  const marked = (m, p) => (m.u8(p + 0x882) & 1) !== 0 && m.i8(p + 0x7bc) < 20;
  // Players out of the match first... last: a gone first player sorts
  // first (-1), a gone second one after; then the marked ones.
  function goneThenMarked(m, pa, pb) {
    if (gone(m, pa)) return -1;
    if (gone(m, pb)) return 1;
    if (marked(m, pa)) return -1;
    if (marked(m, pb)) return 1;
    return null;
  }

  // 0096a1e0: out-of-match, marked, then by +0xa90 (+10000 for bits 2|4 of
  // +0x882, else -10000 for low fitness), smaller first.
  function bySlotFitness(m, a, b) {
    const pa = N(m, a), pb = N(m, b);
    if (pa === 0) return 1;
    if (pb === 0) return -1;
    const g = goneThenMarked(m, pa, pb);
    if (g !== null) return g;
    const key = p => {
      let k = m.i32(p + 0xa90);
      if ((m.u8(p + 0x882) & 6) !== 0) k = (k + 10000) | 0;
      else if (lowFitness(m, p)) k = (k - 10000) | 0;
      return k;
    };
    const ka = key(pa), kb = key(pb);
    if (ka === kb) return (m.i32(pb + 0xc) - m.i32(pa + 0xc)) | 0;
    return (ka - kb) | 0;
  }
  // 0096a2f0: out-of-match, marked, then by +0xa90, smaller first.
  function bySlot(m, a, b) {
    const pa = N(m, a), pb = N(m, b);
    if (pa === 0) return 1;
    if (pb === 0) return -1;
    const g = goneThenMarked(m, pa, pb);
    if (g !== null) return g;
    const ka = m.i32(pa + 0xa90), kb = m.i32(pb + 0xa90);
    if (ka === kb) return (m.i32(pb + 0xc) - m.i32(pa + 0xc)) | 0;
    return (ka - kb) | 0;
  }
  // 0096a390: +0xbe8 + 2 * +0xbb0, larger first.
  const byForm = keyed((m, p) => (m.i32(p + 0xbe8) + m.i32(p + 0xbb0) * 2) | 0, false);
  // 0096a3f0: +0xbe8 - +0xbb0^2 + +0xbd0 + +0x348, less 500 unless low
  // fitness; smaller first.
  const byFitness = keyed((m, p) => {
    let k = (m.i32(p + 0xbe8) - sq(m.i32(p + 0xbb0)) + m.i32(p + 0xbd0) + m.i32(p + 0x348)) | 0;
    if (!lowFitness(m, p)) k = (k - 500) | 0;
    return k;
  }, true);
  // 0096a4a0: +0xbe8 + 2 * +0xbb0, plus 100 when +0xbdc - +0xba8 - +0xba0
  // + +0xba4 is negative; larger first.
  const byFormNeed = keyed((m, p) => {
    let k = (m.i32(p + 0xbe8) + m.i32(p + 0xbb0) * 2) | 0;
    if (((m.i32(p + 0xbdc) - m.i32(p + 0xba8) - m.i32(p + 0xba0) + m.i32(p + 0xba4)) | 0) < 0) k = (k + 100) | 0;
    return k;
  }, false);
  // 0096a530: 2 * +0xbb0 - +0x348 + +0xbe8, larger first.
  const byFormLessTired = keyed((m, p) => ((m.i32(p + 0xbb0) << 1) - m.i32(p + 0x348) + m.i32(p + 0xbe8)) | 0, false);
  // 0096a590: +0xbf0 - +0xbb0 - +0x348 + +0xb8c, less 100 (bits 2|4 with
  // any of 0x700) or 30 (bits 2|4 alone); larger first.
  const byWorkRate = keyed((m, p) => {
    let k = (m.i32(p + 0xbf0) - m.i32(p + 0xbb0) - m.i32(p + 0x348) + m.i32(p + 0xb8c)) | 0;
    const f = flags(m, p);
    if ((f & 6) !== 0) k = (k - ((f & 0x700) !== 0 ? 100 : 30)) | 0;
    return k;
  }, false);
  // 0096a660: +0xc0c, doubled plus 10 for bits 0x38 of +0x882; larger
  // first. The original doubles the first player's key again (not the
  // second's) when the second has those bits; kept.
  function byC0c(m, a, b) {
    const pa = N(m, a), pb = N(m, b);
    if (pa === 0) return 1;
    if (pb === 0) return -1;
    let ka = m.i32(pa + 0xc0c);
    if ((m.u8(pa + 0x882) & 0x38) !== 0) ka = (ka + ka + 10) | 0;
    const kb = m.i32(pb + 0xc0c);
    if ((m.u8(pb + 0x882) & 0x38) !== 0) ka = (ka + ka + 10) | 0;
    if (ka === kb) return (m.i32(pb + 0xc) - m.i32(pa + 0xc)) | 0;
    return (kb - ka) | 0;
  }
  // 0096beb0: +0xba4 + +0x348 + availability less the squares of +0xba8,
  // +0xbb0, +0xbec, +0xc04 and +0xbe8, +0xbd0, +0xbc4, +0xba0; less 2000
  // for bit 0x40 with any of 0x700; larger first.
  const bySubstitution = keyed((m, p) => {
    let k = (m.i32(p + 0xba4) - sq(m.i32(p + 0xba8)) - sq(m.i32(p + 0xbb0)) - sq(m.i32(p + 0xbec)) -
      sq(m.i32(p + 0xc04)) - m.i32(p + 0xbe8) - m.i32(p + 0xbd0) - m.i32(p + 0xbc4) - m.i32(p + 0xba0) +
      m.i32(p + 0x348) + availability(m, p)) | 0;
    const f = flags(m, p);
    if ((f & 0x40) !== 0 && (f & 0x700) !== 0) k = (k - 2000) | 0;
    return k;
  }, false);
  // 0096c070: +0xbb0^2 - +0xba8^2 - +0xbec^2 - +0xbd0 - +0xbc4 - +0xba0
  // + +0xbe8 + +0xba4 + +0x348 + availability; larger first.
  const byTiredness = keyed((m, p) => (sq(m.i32(p + 0xbb0)) - sq(m.i32(p + 0xba8)) - sq(m.i32(p + 0xbec)) -
    m.i32(p + 0xbd0) - m.i32(p + 0xbc4) - m.i32(p + 0xba0) + m.i32(p + 0xbe8) + m.i32(p + 0xba4) +
    m.i32(p + 0x348) + availability(m, p)) | 0, false);

  // 4.1.5 address -> comparator. The four position comparators 0096c1e0,
  // 0096c300, 0096c420 and 0096c5d0 live in sort-keys.js.
  const COMPARATORS = {
    0x0096a1e0: bySlotFitness, 0x0096a2f0: bySlot, 0x0096a390: byForm, 0x0096a3f0: byFitness,
    0x0096a4a0: byFormNeed, 0x0096a530: byFormLessTired, 0x0096a590: byWorkRate, 0x0096a660: byC0c,
    0x0096beb0: bySubstitution, 0x0096c070: byTiredness,
  };
  Object.assign(COMPARATORS, SK.COMPARATORS);
  function comparator(addr) {
    const f = COMPARATORS[addr >>> 0];
    if (!f) throw new Error('qsort: comparator 0x' + (addr >>> 0).toString(16) + ' not ported');
    return f;
  }

  const api = { qsort, shortSort, swap, lowFitness, COMPARATORS, comparator };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMQsort = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
