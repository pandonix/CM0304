// W1-C: the game's text and strings on the whole-game memory (GameMem):
// the functions of leg C (tools/game-oracle/w1cd-claims.tsv) that the
// match module had not ported, ported from cm0304.exe 4.1.5 and compared
// with it on the real start-up and load (tools/game-oracle/w1c_trace.py,
// src/test/game-text.test.js). The rest of leg C is the match module's
// STRING ports (src/core/string-alloc.js, string-pool.js, outer-strings.js),
// re-exported here under their addresses; they work on a GameMem as they
// are (their memory comes from m.malloc / m.free, the game's allocator).
//
// STRING (RAW_STRING) is three words: vtable, text node, scratch buffer.
// Node and pool layouts: string-pool.js and string-alloc.js. The pools are
// made on first use by 009c6b20 (here `setup`; in the game that is a static
// initializer at start-up).
//
// The stream functions RAW_STRING read and write call are W1-D's
// (00974210 read i32, 009741b0 read u16, 00974440 and 00974410 write);
// they come in as `io`, an object with those four addresses as keys:
//   io[0x00974210](m, stream, dst) -> 0/1   (writes the i32 at dst)
//   io[0x009741b0](m, stream, dst) -> 0/1   (writes the u16 at dst)
//   io[0x00974440](m, stream, v)   -> 0/1
//   io[0x00974410](m, stream, v)   -> 0/1   (v: one text unit)
// operator new (009740c0, W1-D's) is malloc here, as in string-alloc.js:
// its new-handler loop only runs when malloc fails, which the game's
// allocator never does.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const SA = node ? require('../core/string-alloc.js') : root.CMStringAlloc;
  const SP = node ? require('../core/string-pool.js') : root.CMStringPool;
  const OS = node ? require('../core/outer-strings.js') : root.CMOuterStrings;

  const u32 = v => v >>> 0;
  const s16 = v => (v << 16) >> 16;
  const SMALL = 0x00d4bd14, LARGE = 0x00d4bd18, POOLS = 0x00d4bd1c;
  const EMPTY = 0x00eedc64, DASH = 0x00eedc54;
  const INTERN = 0x00eedc68;              // the interned-text pool (pool 1)
  const INTERN2 = 0x00eedc6c;             // the second interned-text pool (pool 5)
  const GC_A = 0x00f8e6c4, GC_B = 0x00f8e6c0;   // the two block managers (pools 2, 3)
  const EMPTY_WIDE = 0x00c45514;          // an empty wide text in .rdata
  const VT_STRING = 0x00c45cd4;
  const VT_HEAP = 0x00c4c9bc, VT_INTERN = 0x00c4c8b4, VT_MANAGER = 0x00c4c9e8;
  const VT_SMALL = 0x00c4ca40, VT_INTERN2 = 0x00c4ca6c;
  const READ_I32 = 0x00974210, READ_U16 = 0x009741b0, WRITE_LEN = 0x00974440, WRITE_UNIT = 0x00974410;

  const newOp = (m, n) => m.malloc(n);    // 009740c0 (W1-D): see above
  const freeOp = (m, p) => m.free(p);     // the msvcr71 free import [00ab51dc]

  function vcall(table, m, obj, slot, name) {
    const f = m.u32(u32(m.u32(obj) + slot));
    const g = table[f];
    if (!g) throw new SP.Unported(`${name}: method ${f.toString(16)} not ported`);
    return g;
  }
  // the small-text pool's vf8 (tidy), called after most changes
  function tidySmall(m) {
    const p = m.u32(SMALL);
    vcall(SA.TIDY, m, p, 8, 'vf8')(m, p);
  }

  // -- the CRT functions 0048c9c0 calls (import thunks 00a401be/c4/ca) ------
  // towlower in the "C" locale (the oracle's stand-in, gamevm.py): A-Z only.
  function towlower(c) {
    c &= 0xffff;
    return c >= 0x41 && c <= 0x5a ? c + 32 : c;
  }
  // msvcr71 wcslen / wcsncpy (the DLL's own code in the oracle)
  function wcslen(m, s) {
    let n = 0;
    while (m.u16(u32(s + 2 * n)) !== 0) n++;
    return n;
  }
  function wcsncpy(m, dst, src, n) {
    let i = 0;
    for (; i < n; i++) {
      const c = m.u16(u32(src + 2 * i));
      m.w16(u32(dst + 2 * i), c);
      if (c === 0) { i++; break; }
    }
    for (; i < n; i++) m.w16(u32(dst + 2 * i), 0);
    return dst;
  }

  // 0048c9c0: the object's 5-unit code at +4 set from the wide text src
  // (4 units kept, +0xc cleared), lower-cased; a space ends it. Returns
  // the code's address. wcslen is taken again after each unit (a space
  // shortens the text), and both counts are compared as 16-bit signed.
  function lowerCode(m, obj, src) {
    const dst = u32(obj + 4);
    wcsncpy(m, dst, src, 5);
    let i = 0;
    m.w16(obj + 0xc, 0);
    if (s16(wcslen(m, dst)) > 0) {
      do {
        const at = u32(dst + 2 * s16(i));
        const c = m.u16(at);
        m.w16(at, c === 0x20 ? 0 : towlower(c));
        i = (i + 1) & 0xffff;
      } while (s16(i) < s16(wcslen(m, dst)));
    }
    return dst;
  }

  // -- the pools, made on first use ----------------------------------------
  // 009c54b0: the interned pool's arena blocks (list at +0x14, linked at
  // their +0) freed, the arena fields +0x14 .. +0x2c cleared.
  function internReset(m, p) {
    let b = m.u32(p + 0x14);
    while (b !== 0) {
      const next = m.u32(b);
      freeOp(m, b);
      b = next;
    }
    for (let o = 0x14; o <= 0x2c; o += 4) m.w32(p + o, 0);
  }
  // 009c5fc0: an interned-text pool: locked (+0xc), a table of 0x2000
  // chains (+0x10), no arena yet.
  function internPoolNew(m, p) {
    SA.poolBase(m, p);
    m.w32(p, VT_INTERN);
    m.w32(p + 0x10, newOp(m, 0x8000));
    m.w32(p + 0x14, 0);
    m.w8(p + 0xc, 1);
    internReset(m, p);
    for (let i = 0; i < 0x8000; i += 4) m.w32(u32(m.u32(p + 0x10) + i), 0);
    return p;
  }
  // 009c64c0: the small-text pool (5 free slots of 0x800 units) that
  // overflows into `next`.
  function smallPoolNew(m, p, next) {
    SA.poolBase(m, p);
    m.w32(p, VT_SMALL);
    m.w32(p + 0x501c, 5);
    for (let k = 0, at = p + 0x12; k < 5; k++, at += 0x1002) {
      m.w8(at - 2, 0);
      m.w16(at, 0);
    }
    m.w32(p + 0x5028, next);
    m.w32(p + 0x5020, 0);
    m.w32(p + 0x5024, 0);
    return p;
  }
  // a block manager (the part of 009c6b20 that makes one): blocks of
  // `units`, compaction tried past `before` blocks, at most `most`
  // blocks, emptying into `into`.
  function managerNew(m, p, into, units, before, most) {
    SA.poolBase(m, p);
    m.w32(p + 0x24, into);
    m.w32(p, VT_MANAGER);
    m.w32(p + 0x10, 0);
    m.w32(p + 0x20, units);
    m.w32(p + 0x18, before);
    m.w32(p + 0x1c, most);
    m.w32(p + 0x14, 0);
    return p;
  }
  // 00979f40: node n gets fresh text holding `count` units of src (room
  // for count + 1); one reference. (string-alloc's initNode with size
  // count + 1.)
  function nodeInit(m, n, src, count) {
    return SA.initNode(m, n, src, count, (count + 1) | 0);
  }
  // 009c6b20: the text pools and the shared empty node, made once (when
  // [0xeedc64] is still 0): pool 0 the heap pool, 1 the interned pool, 2
  // and 3 the two block managers (2 empties into 1, 3 into 2), 4 the
  // small-text pool (overflowing into 3), 5 the second interned pool.
  function setup(m) {
    if (m.u32(EMPTY) !== 0) return;
    const p0 = newOp(m, 0x1c);
    SA.poolBase(m, p0);
    m.w32(p0, VT_HEAP);
    m.w32(p0 + 0x10, 0); m.w32(p0 + 0x14, 0); m.w32(p0 + 0x18, 0);
    m.w32(LARGE, p0);
    m.w32(INTERN, internPoolNew(m, newOp(m, 0x30)));
    m.w32(GC_A, managerNew(m, newOp(m, 0x28), m.u32(INTERN), 0x8000, 1, 0xf423f));
    m.w32(GC_B, managerNew(m, newOp(m, 0x28), m.u32(GC_A), 0x10000, 2, 2));
    m.w32(SMALL, smallPoolNew(m, newOp(m, 0x502c), m.u32(GC_B)));
    const p5 = internPoolNew(m, newOp(m, 0x34));
    m.w32(p5 + 0x30, m.u32(GC_B));
    m.w32(p5, VT_INTERN2);
    m.w32(INTERN2, p5);
    const n = SA.newNode(m);
    m.w32(EMPTY, n !== 0 ? nodeInit(m, n, 0, 0) : 0);
  }
  // string-alloc.js's initEmpty (0097abc0) calls this when the pools are
  // not made yet (the match engine never needs it).
  SA.stringSetup = setup;

  // 0097abc0: the node slot at `at` takes the shared empty node (the pools
  // made first if need be).
  function initEmpty(m, at) {
    setup(m);
    return SA.initEmpty(m, at);
  }

  // -- STRING / RAW_STRING ---------------------------------------------------
  // 0097ac30: RAW_STRING s, empty.
  function rawNew(m, s) {
    initEmpty(m, s + 4);
    m.w32(s, VT_STRING);
    m.w32(s + 8, 0);
    return s;
  }
  // 0097a690: 1 when STRING s has no text.
  function isEmpty(m, s) {
    return m.u16(m.u32(s + 4) + 4) === 0 ? 1 : 0;
  }
  // 0097aa40: node n, whose text is an interned entry (0x10 before the
  // text): the entry's owner gains a reference and n loses one (released
  // at none) and the owner is returned; an entry with no owner takes n.
  function share(m, n) {
    const e = u32(m.u32(n + 8) - 0x10);
    const owner = m.u32(e + 8);
    if (owner === 0) {
      m.w32(e + 8, n);
      return n;
    }
    const rc = m.u16(owner);
    if (rc < 0xffff) m.w16(owner, rc + 1);
    SP.dropRef(m, n);
    return owner;
  }
  // 0047bd50: node n (the caller's only reference) about to hold n units:
  // moved to fresh text when its pool is locked (the small pool up to
  // 0x800 units, else the heap pool), else kept where it is (vf1c).
  function makeRoom(m, n, units) {
    const p = m.u32(u32(m.u32(POOLS) + 4 * m.u16(n + 2)));
    if (m.u8(p + 0xc) !== 0) {
      const want = (units + 1) | 0;
      SA.moveNode(m, n, want > 0x800 ? m.u32(LARGE) : m.u32(SMALL), want);
      return n;
    }
    vcall(SA.KEEP, m, p, 0x1c, 'vf1c')(m, p, n);
    return n;
  }
  // 0097b030: node n cut (or extended) to `len` units: in place when only
  // the caller holds it, else a new node with n's first len units (n loses
  // a reference). The same length: n, untouched.
  function resize(m, n, len) {
    len |= 0;
    if (m.u16(n + 4) === len) return n;
    if (m.u16(n) === 1) {
      makeRoom(m, n, len);
      m.w16(n + 4, len);
      m.w16(u32(m.u32(n + 8) + 2 * (len & 0xffff)), 0);
      tidySmall(m);
      return n;
    }
    let nn = SA.newNode(m);
    if (nn !== 0) nn = nodeInit(m, nn, m.u32(n + 8), len);
    SP.dropRef(m, n);
    tidySmall(m);
    return nn;
  }
  // 0097b290: node n with `count` units at src appended. A source inside
  // n's own text is read from n's text (where writable may have moved it).
  function append(m, n, src, count) {
    count |= 0;
    const d = (u32(src - m.u32(n + 8)) | 0) >> 1;
    const inside = u32(d) < m.u16(n + 6);
    const nn = SA.writable(m, n, (m.u16(n + 4) + count) | 0);
    const from = inside ? u32(m.u32(n + 8) + 2 * d) : src;
    const dst = u32(m.u32(nn + 8) + 2 * m.u16(nn + 4));
    SA.copyUnits(m, dst, from, count);
    m.w16(u32(dst + 2 * count), 0);
    m.w16(nn + 4, m.u16(nn + 4) + count);
    tidySmall(m);
    return nn;
  }
  // 0097cc10: STRING s set from the wide text at `text`. "-" alone shares
  // the text of the STRING at 0xeedc54 (unless s is that STRING).
  function setWide(m, s, text) {
    const c0 = m.u16(text);
    if (c0 === 0x2d && m.u16(text + 2) === 0 && s !== DASH) {
      SA.assign(m, s, DASH);
      return;
    }
    let len = 0;
    if (c0 !== 0) do len++; while (m.u16(u32(text + 2 * len)) !== 0);
    const nn = OS.setUnits(m, m.u32(s + 4), text, len);
    tidySmall(m);
    m.w32(s + 4, nn);
  }
  // 0097cf10: setWide, returning s.
  function assignWide(m, s, text) {
    setWide(m, s, text);
    return s;
  }
  // 0097cdd0: construct STRING s from the wide text at `text`.
  function fromWide(m, s, text) {
    initEmpty(m, s + 4);
    m.w32(s, VT_STRING);
    m.w32(s + 8, 0);
    setWide(m, s, text);
    return s;
  }
  // 0097ce90: construct STRING s from the wide text at obj + 4 (e.g. the
  // code 0048c9c0 makes).
  function fromWideAt4(m, s, obj) {
    return fromWide(m, s, u32(obj + 4));
  }
  // 0097efa0: RAW_STRING s emptied: its scratch buffer freed, the empty
  // wide text set.
  function rawReset(m, s) {
    const buf = m.u32(s + 8);
    if (buf !== 0) {
      freeOp(m, buf);
      m.w32(s + 8, 0);
    }
    setWide(m, s, EMPTY_WIDE);
  }

  // A scratch frame for rawRead when the caller gives none (the original
  // uses 0x80c bytes of its stack). Outside every region a state has.
  const SCRATCH = 0x2fff0000, SCRATCH_SIZE = 0x1000;
  const scratch = new WeakSet();
  function scratchFrame(m) {
    if (!scratch.has(m)) {
      m.addSegment(SCRATCH, new Uint8Array(SCRATCH_SIZE));
      scratch.add(m);
    }
    return SCRATCH + SCRATCH_SIZE;
  }

  // 0097f010: RAW_STRING s read from `stream`: an i32 length; 0 empties s;
  // n > 0 reads n units (0x400 at a time into the frame, appended), then
  // one more unit; n < 0 reads that one unit only. The text then goes to
  // the interned pool (unless its pool is locked: kept where it is) and s
  // takes the interned owner (0097aa40). 0 when a read fails.
  // `frame` is the original's esp at entry: its locals are the length at
  // frame - 0x808, the extra unit at frame - 0x804 and the units at
  // frame - 0x800 (given in the tests, so the stream stand-in writes where
  // the original's stream did).
  function rawRead(m, s, stream, io, frame) {
    const E = frame === undefined ? scratchFrame(m) : u32(frame);
    const LEN = u32(E - 0x808), ONE = u32(E - 0x804), BUF = u32(E - 0x800);
    if (!io[READ_I32](m, stream, LEN)) return 0;
    m.w32(s + 4, resize(m, m.u32(s + 4), 0));
    const total = m.i32(LEN);
    if (total === 0) {
      const buf = m.u32(s + 8);
      if (buf !== 0) {
        freeOp(m, buf);
        m.w32(s + 8, 0);
      }
      setWide(m, s, EMPTY_WIDE);
      return 1;
    }
    let left = total;
    while (left > 0) {
      const k = left > 0x400 ? 0x400 : left;
      for (let i = 0; i < k; i++) if (!io[READ_U16](m, stream, u32(BUF + 2 * i))) return 0;
      m.w32(s + 4, append(m, m.u32(s + 4), BUF, k));
      left = (left - k) | 0;
    }
    if (!io[READ_U16](m, stream, ONE)) return 0;
    const n = m.u32(s + 4);
    const p = m.u32(u32(m.u32(POOLS) + 4 * m.u16(n + 2)));
    if (m.u8(p + 0xc) !== 0) {
      m.w32(s + 4, n);
      return 1;
    }
    SA.moveNode(m, n, m.u32(INTERN), (m.u16(n + 4) + 1) | 0);
    m.w32(s + 4, share(m, n));
    return 1;
  }

  // 0097a030: RAW_STRING s written to `stream`: its length, then (when not
  // empty) its units and the terminator (units past the length, were the
  // text to shrink meanwhile, as 0). 0 when a write fails.
  function rawWrite(m, s, stream, io) {
    const len = m.u16(m.u32(s + 4) + 4);
    if (!io[WRITE_LEN](m, stream, len)) return 0;
    for (let i = 0; i <= len && len !== 0; i++) {
      const n = m.u32(s + 4);
      const c = i > m.u16(n + 4) ? 0 : m.u16(u32(m.u32(n + 8) + 2 * i));
      if (!io[WRITE_UNIT](m, stream, c)) return 0;
    }
    return 1;
  }

  // W2-WG: eax of 0097acb0 (and of 00401290, which returns it): the node's
  // reference count (the u16 at the node +4 points to) when it is 0xffff or
  // more, else that count minus 1 when not 0, else the node (0047f480
  // returns it). Read before the release.
  function dropRet(m, c) {
    const node = m.u32(u32(c + 4)), r = m.u16(node);
    if (r >= 0xffff) return 0xffff;
    return r - 1 !== 0 ? r - 1 : node;
  }

  // -- the leg-C functions by address ----------------------------------------
  // (m, ecx, args, ctx) -> return value; ctx.io / ctx.frame for the stream
  // functions. Functions with no meaningful return value give undefined.
  const PORTS = {
    0x00401290: (m, c) => { const r = dropRet(m, c); OS.destroyCopy(m, c); return r; },
    0x0047a710: (m, c, [dst, src, n]) => { SA.copyUnits(m, dst, src, n); },
    0x0047aff0: (m, c, [src, count, size]) => SA.initNode(m, c, src, count, size),
    0x0047b040: (m, c, [to, size]) => { SA.moveNode(m, c, to, size); },
    0x0047f480: (m, c, [flags]) => SP.releaseNode(m, c, flags),
    0x00480da0: (m) => SA.newNode(m),
    0x0048c9c0: (m, c, [src]) => lowerCode(m, c, src),
    0x004b1710: (m, c, [n]) => SA.writable(m, c, n),
    0x00979f90: (m, c, [n]) => SA.arena(m, c, n),
    0x0097a030: (m, c, [stream], x) => rawWrite(m, c, stream, x.io),
    0x0097a690: (m, c) => isEmpty(m, c),
    0x0097a6f0: (m, c, [src, len]) => SA.intern(m, c, src, len),
    0x0097aa40: (m, c, [n]) => share(m, n),
    0x0097ab00: (m, c, [src]) => SA.assign(m, c, src),
    0x0097abc0: (m, c) => initEmpty(m, c),
    0x0097ac30: (m, c) => rawNew(m, c),
    0x0097ac50: (m, c, [src]) => OS.copy(m, c, src),
    0x0097acb0: (m, c) => { const r = dropRet(m, c); SP.destroy(m, c); return r; },
    0x0097b030: (m, c, [len]) => resize(m, c, len),
    0x0097b290: (m, c, [src, count]) => append(m, c, src, count),
    0x0097b4b0: (m, c, [src, len]) => SA.setChars(m, c, src, len),
    0x0097b580: (m, c, [src, len]) => OS.setUnits(m, c, src, len | 0),
    0x0097c910: (m, c, [src, len]) => OS.fromUnits(m, c, src, len | 0),
    0x0097cb50: (m, c, [out, from, to]) => OS.substring(m, c, out, from | 0, to | 0),
    0x0097cbb0: (m, c, [text]) => { SA.setText(m, c, text); },
    0x0097cc10: (m, c, [text]) => { setWide(m, c, text); },
    0x0097cd70: (m, c, [text]) => SA.construct(m, c, text),
    0x0097cdd0: (m, c, [text]) => fromWide(m, c, text),
    0x0097ce90: (m, c, [obj]) => fromWideAt4(m, c, obj),
    0x0097cf10: (m, c, [text]) => assignWide(m, c, text),
    0x0097d810: (m, c, [out, n]) => OS.left(m, c, out, n | 0),
    0x0097efa0: (m, c) => { rawReset(m, c); },
    0x0097f010: (m, c, [stream], x) => rawRead(m, c, stream, x.io, x.frame),
    0x009be490: (m, c) => SA.takeNode(m, c),
    0x009be530: (m, c, [n]) => { SP.freeNode(m, c, n); },
    0x009c58d0: () => {},
    0x009c60e0: (m, c) => { SA.TIDY[0x009c60e0](m, c); },
    0x009c63a0: (m, c, a) => SA.ALLOC[0x009c63a0](m, c, ...a.slice(0, 5)),
    0x009c6410: (m, c, a) => SA.ALLOC[0x009c6410](m, c, ...a.slice(0, 5)),
    0x009c6560: (m, c, a) => SA.ALLOC[0x009c6560](m, c, ...a.slice(0, 5)),
    0x009c65f0: (m, c, [buf, size]) => { SA.GIVE_BACK[0x009c65f0](m, c, buf, size); },
    0x009c68a0: (m, c, a) => SA.ALLOC[0x009c68a0](m, c, ...a.slice(0, 5)),
    0x009c68d0: (m, c) => { SA.TIDY[0x009c68d0](m, c); },
    0x009c6b20: (m) => { setup(m); },
    // callees no leg claims
    0x0047bd50: (m, c, [len]) => makeRoom(m, c, len),
    0x00979f40: (m, c, [src, count]) => nodeInit(m, c, src, count),
    0x009c5fc0: (m, c) => internPoolNew(m, c),
    0x009c64c0: (m, c, [next]) => smallPoolNew(m, c, next),
    0x009c54b0: (m, c) => { internReset(m, c); },
  };
  // what each port's return value is compared as (the rest return nothing
  // the callers use): 'u32', 'u8' (al only)
  const RET = {
    0x0047aff0: 'u32', 0x0047f480: 'u32', 0x00480da0: 'u32', 0x0048c9c0: 'u32', 0x004b1710: 'u32',
    0x00979f90: 'u32', 0x0097a030: 'u8', 0x0097a690: 'u8', 0x0097a6f0: 'u32', 0x0097aa40: 'u32',
    0x0097ab00: 'u32', 0x0097abc0: 'u32', 0x0097ac30: 'u32', 0x0097ac50: 'u32', 0x0097b030: 'u32',
    0x0097b290: 'u32', 0x0097b4b0: 'u32', 0x0097b580: 'u32', 0x0097c910: 'u32', 0x0097cb50: 'u32',
    0x0097cd70: 'u32', 0x0097cdd0: 'u32', 0x0097ce90: 'u32', 0x0097cf10: 'u32', 0x0097d810: 'u32',
    0x0097f010: 'u8', 0x009be490: 'u32', 0x009c63a0: 'u32', 0x009c6410: 'u32', 0x009c6560: 'u32',
    0x009c68a0: 'u32', 0x0047bd50: 'u32', 0x00979f40: 'u32', 0x009c5fc0: 'u32', 0x009c64c0: 'u32',
  };

  const api = {
    PORTS, RET, setup, initEmpty, internPoolNew, internReset, smallPoolNew, managerNew, nodeInit,
    rawNew, isEmpty, share, makeRoom, resize, append, setWide, assignWide, fromWide, fromWideAt4,
    rawReset, rawRead, rawWrite, lowerCode, towlower, wcslen, wcsncpy,
    READ_I32, READ_U16, WRITE_LEN, WRITE_UNIT,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMGameText = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
