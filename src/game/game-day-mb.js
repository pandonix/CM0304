// W2-MB: building a MATCH from the database (008e97c0 and the match-side
// functions under it), ported from cm0304.exe 4.1.5 by its disassembly
// (docs/game-day.md, W2-MB).
//
// 008e97c0 (thiscall on the MATCH; fixture, seed pair, flag8, flag9;
// ret 0x10) is the set-up step of play_fixture 0061a7e0: it builds the
// match's objects (two balls, the stadium, the referee, two linesmen, two
// manager slots, two MATCH_TEAMs), copies the fixture, fills the
// competition and team fields, seeds the match RANDOM, sets up the
// stadium, the officials and the squads, and chooses the kits.
//
// The object constructors are the verified ones of src/core (match ledger,
// tools/match-oracle/port-ledger.tsv): they are registered here by address
// as thin adapters on the game memory (R.m is a core Mem in the original's
// layout, see game-day-ma.js). The allocations go through the game's own
// operator new (009740c0) and its zeroing variant (00429550), in the
// original's order. The kit choice 008d4a40 is core's chooseKit, with the
// clubs' kits asked by address as game-day-ma.js does.
//
// The world-side getters these functions call (clubs, people, squads,
// competitions; docs/game-day.md, W2-MB) are not ported here: a call to
// one that nobody ported stops the step by itself (Unported).
//
// Conventions as in game-day-md2.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call (`at` / `vat`); argument values come from the JS
// parameters (docs/game-heap.md 40). Branches the save-222 day does not
// take are ported from the disassembly and marked "untested". Registered
// through game-load.js's PORTS.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, withRegs, saveReg } = B;
  // the core modules are looked up at use (a page loads them separately)
  const core = (file, name) => (node ? require('../core/' + file + '.js') : root[name]);
  const Unpack = () => core('unpack', 'CMUnpack');
  const Ball = () => core('ball', 'CMBall');
  const Kit = () => core('outer-setup', 'CMOuterSetup');
  const Start = () => core('start', 'CMStart');

  const u32 = v => v >>> 0;
  const i8 = v => (v << 24) >> 24;
  const i16 = v => (v << 16) >> 16;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const TEB = 0x0efe0000;
  const NEW = 0x009740c0;
  const NEW0 = 0x00429550;
  const RANDOM_LOG = 0x427a8;           // MATCH: the RANDOM logger, 0 when off
  // an SEH record at E-0xc .. E-4 (state -1), linked into fs:[0] when the
  // thread block is mapped; the returned function unlinks it
  function seh(R, E, handler) {
    const m = R.m;
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }
  // the caller's eax at a port's entry, where a port leaves it (part of)
  // unchanged: R.regs.eax when the caller knows it, else 0
  const entryEax = R => (R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? u32(R.regs.eax) : 0);
  // n zero bytes from p (rep stosd / stosb)
  function zero(m, p, n) { for (let k = 0; k < n; k++) m.w8(u32(p + k), 0); }

  // ---- allocation -----------------------------------------------------------
  // 00429550 (cdecl; size): operator new (009740c0), then the block zeroed
  // (size / 4 dwords, size % 4 bytes). A failed new zeroes address 0 (a
  // fault in the original too; untested).
  def(0x00429550, 1, 4, (R, _, size) => {
    const E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const p = u32(at(R, u32(E - 0x10), NEW, null, size));
    if (p === 0) throw new Error('00429550: new failed (the original zeroes address 0)');
    zero(R.m, p, u32(size));
    return p;
  });

  // ---- the core constructors by address ---------------------------------
  // (thiscall on a zeroed block; return the block)
  // 00958a60 MATCH_BALL::MATCH_BALL: ball.js construct
  def(0x00958a60, 0, 4, (R, b) => { Ball().construct(R.m, u32(b)); return u32(b); });
  // 008c55d0 MATCH_PERSON::MATCH_PERSON: unpack.js personCtor
  def(0x008c55d0, 0, 4, (R, p) => { Unpack().personCtor(R.m, u32(p)); return u32(p); });
  // 008cd530 / 008cd900: a MATCH_PERSON with the linesman's / the manager
  // slot's vftable
  def(0x008cd530, 0, 4, (R, p) => {
    saveReg(R, u32(R.sp - 4), 'esi');
    at(R, u32(R.sp - 8), 0x008c55d0, p);
    R.m.w32(u32(p), Unpack().VT.LINESMAN);
    return u32(p);
  });
  def(0x008cd900, 0, 4, (R, p) => {
    saveReg(R, u32(R.sp - 4), 'esi');
    at(R, u32(R.sp - 8), 0x008c55d0, p);
    R.m.w32(u32(p), Unpack().VT.MANAGER_SLOT);
    return u32(p);
  });
  // 00965370 MATCH_TEAM::MATCH_TEAM: unpack.js teamCtor
  def(0x00965370, 0, 4, (R, t) => { Unpack().teamCtor(R.m, u32(t)); return u32(t); });
  // 008f44b0 MATCH_PLAYER::MATCH_PLAYER: unpack.js playerCtor
  def(0x008f44b0, 0, 4, (R, p) => { Unpack().playerCtor(R.m, u32(p)); return u32(p); });

  // 008c5550 MATCH::random_below_logged (thiscall; n; ret 4): the match
  // RANDOM (+0x427b8, 00982790), the draw appended to the logger
  // (+0x427a8, its vf +4) when there is one (untested: no logger today)
  def(0x008c5550, 1, 4, (R, mt, n) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const v = u32(at(R, u32(E - 0x10), 0x00982790, u32(mt + 0x427b8), n));
    const log = m.u32(u32(mt + RANDOM_LOG));
    if (log !== 0) vat(R, u32(E - 0x10), log, 4, v);                       // untested
    return v;
  });

  // ---- MATCH destruction of the parts (008cdbf0) ---------------------------
  // 008cdbf0 (thiscall on the MATCH): each part's vf0(1) (the deleting
  // destructor) when it is there, the pointer cleared: +0x7c the stadium,
  // +0x68 / +0x6c the balls, +0x88 / +0x8c the teams, +0x80 / +0x84 the
  // manager slots, +0x70 / +0x74 the linesmen, +0x78 the referee.
  // eax: the last destructor's; with no part (the day's calls) the
  // caller's eax at entry, untouched (R.regs.eax when the caller knows it,
  // else 0)
  def(0x008cdbf0, 0, 0, (R, mt) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    let eax = entryEax(R);
    for (const k of [0x7c, 0x68, 0x6c, 0x88, 0x8c, 0x80, 0x84, 0x70, 0x74, 0x78]) {
      const p = m.u32(u32(mt + k));
      if (p === 0) continue;
      eax = u32(vat(R, u32(E - 0x10), p, 0, 1));                             // untested
      m.w32(u32(mt + k), 0);
    }
    return eax;
  });

  // ---- small helpers on the path -------------------------------------------
  // 007b19f0 (thiscall on a FIXTURE; src; ret 4): 007b16d0(src) copies the
  // fixture; then the result fields reset (+0x64 -1, the bytes +0x68..+0x73
  // -1 but +0x6d and +0x73 0); +0x6c / +0x72 the bytes +0x14 / +0x1c when
  // +0x14 is not negative and the kind +0x4e is neither 1 nor 2, else -1.
  // Returns -1 (eax as the original leaves it).
  def(0x007b19f0, 1, 4, (R, f, src) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'ebx');
    at(R, u32(E - 0xc), 0x007b16d0, f, src);
    const d = m.i8(u32(f + 0x14));
    m.w32(u32(f + 0x64), 0xffffffff);
    for (const k of [0x68, 0x69, 0x6a, 0x6b, 0x6e, 0x6f, 0x70, 0x71]) m.w8(u32(f + k), 0xff);
    m.w8(u32(f + 0x6d), 0);
    m.w8(u32(f + 0x73), 0);
    const kind = m.u8(u32(f + 0x4e));
    if (d >= 0 && kind !== 1 && kind !== 2) {                               // untested (save 222's calls all take the -1 path; coordinator plants 12-19)
      m.w8(u32(f + 0x6c), d);
      m.w8(u32(f + 0x72), m.u8(u32(f + 0x1c)));
      return 0xffffffff;
    }
    m.w8(u32(f + 0x6c), 0xff);
    m.w8(u32(f + 0x72), 0xff);
    return 0xffffffff;
  });

  // 007b2180 (cdecl; kind (signed byte), flag): the squad size of a
  // fixture kind, by the exe's jump table (007b21c4, index bytes at
  // 007b21ec) for kinds 0..0x17, written out here; kind 0x16: 9 when flag
  // is 0, else 5; other kinds 5
  const SQUAD = [7, 5, 3, 5, 7, 4, 4, 6, 0xc, 7, 9, 5, 5, 5, 5, 6, 8, 9, 0xc, 0, 7, 7, -1, 5];
  def(0x007b2180, 2, 1, (R, _, kind, flag) => {
    const k = i8(kind);
    if (u32(k) > 0x17) return 5;
    if (SQUAD[k] < 0) return (flag & 0xff) === 0 ? 9 : 5;
    return SQUAD[k];
  });

  // 004027d0 (thiscall on a TEAM_BASE-like record; i (byte); ret 4): entry
  // i of the list at +0x58 (its vf +0x24) when i is below the count byte
  // +0x60 (signed), else 0
  def(0x004027d0, 1, 4, (R, t, i) => {
    const m = R.m;
    if (i8(i) >= m.i8(u32(t + 0x60))) return 0;
    return u32(vat(R, R.sp, u32(t + 0x58), 0x24, i));
  });

  // 00755a00 (thiscall on a club): the nation of its first ground (list
  // +0x58, count +0x60; 0074f9c0 of entry 0, then its +0x20), 0 if none
  def(0x00755a00, 0, 4, (R, c) => {
    const m = R.m, E = R.sp;
    const n = m.i8(u32(c + 0x60));
    if (n === 0) return 0;
    const e = n > 0 ? u32(vat(R, u32(E - 8), u32(c + 0x58), 0x24, 0)) : 0;     // n < 0: untested
    const g = u32(at(R, u32(E - 4), 0x0074f9c0, e));
    return g !== 0 ? m.u32(u32(g + 0x20)) : 0;
  });

  // 0074ecc0 (thiscall on a TEAM_BASE; other; ret 4): al 0 when either has
  // +0x20 set (the rest of eax: this's +0x20, or the other's address);
  // else 00752d10 of their records (+0x1c) (tail call, its eax)
  def(0x0074ecc0, 1, 1, (R, t, o) => {
    const m = R.m;
    const a = m.u32(u32(t + 0x20));
    if (a !== 0) return u32(a & ~0xff);
    if (m.u32(u32(o + 0x20)) !== 0) return u32(o & ~0xff);
    const r = u32(m.u32(u32(o + 0x1c)));
    R.m.w32(u32(R.sp + 4), r);
    // entered with eax = r (the last load), for a callee that keeps it
    return withRegs(R, { eax: r }, () => at(R, R.sp, 0x00752d10, m.u32(u32(t + 0x1c)), r));
  });

  // 0075b9e0 (thiscall on a record): 1 when its id (vf +8) is 0x304 or
  // 0x671
  def(0x0075b9e0, 0, 1, (R, c) => {
    const id = u32(vat(R, u32(R.sp - 4), c, 8));
    return id === 0x304 || id === 0x671 ? 1 : 0;
  });

  // 007935a0 (thiscall): +0x20's +0x20, 0 when +0x20 is 0
  def(0x007935a0, 0, 4, (R, c) => {
    const a = R.m.u32(u32(c + 0x20));
    return a !== 0 ? R.m.u32(u32(a + 0x20)) : 0;
  });

  // ---- MATCH helpers called by the set-up (0042xxxx) ------------------------
  const Rt = node ? require('./game-rt.js') : root.CMGameRt;
  const stop = (a, what) => new Rt.Unported('0x' + a.toString(16).padStart(8, '0') + ' not ported (' + what + ')');
  function f64(m, a) {
    const dv = new DataView(new ArrayBuffer(8));
    dv.setUint32(0, m.u32(a), true);
    dv.setUint32(4, m.u32(u32(a + 4)), true);
    return dv.getFloat64(0, true);
  }
  // _ftol (00a40030): towards zero, the low 32 bits
  const ftol = x => Number(BigInt.asIntN(32, BigInt(Math.trunc(x))));

  // 00428b40 (thiscall on the MATCH): 006df410 of the object at the key
  // 00d0d316 (009824d0) with the MATCH's +0x58 and the stats' FIXTURE
  // (+0x90 +4)
  def(0x00428b40, 0, 0, (R, mt) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    const o = u32(at(R, u32(E - 0xc), 0x009824d0, null, m.u8(0x00d0d316)));
    return at(R, u32(E - 0x10), 0x006df410, o, u32(mt + 0x58), u32(m.u32(u32(mt + 0x90)) + 4));
  });

  // 004293e0 (thiscall on the MATCH): al = 1 when 007d71c0 of the fixture
  // list (the object at the key 00d0d30c, its +8, 007ce5c0) finds a
  // fixture of the two sides (the stats' +0x14 and +0x1c) in the match's
  // competition from the game date plus 1 to that plus 60 days (two short
  // dates, 009761a0). Frame: the SEH record (handler 00a421e8, state E-4),
  // the three short dates A (E-0x24), B (E-0x1c), C (E-0x14), ebx, esi,
  // edi saved (body esp S = E-0x30).
  const VT_SHORT_DATE = 0x00ab53bc;
  def(0x004293e0, 0, 1, (R, mt) => {
    const m = R.m, E = R.sp, S = u32(E - 0x30);
    const done = seh(R, E, 0x00a421e8);
    for (const [k, r] of [[0x28, 'ebx'], [0x2c, 'esi'], [0x30, 'edi']]) saveReg(R, u32(E - k), r);
    const A = u32(E - 0x24), Bd = u32(E - 0x1c), C = u32(E - 0x14);
    m.w32(A, VT_SHORT_DATE); m.w16(u32(A + 6), 0x76c); m.w16(u32(A + 4), 0);
    m.w32(u32(E - 4), 0);
    m.w32(Bd, VT_SHORT_DATE); m.w16(u32(Bd + 6), 0x76c); m.w16(u32(Bd + 4), 0);
    m.w32(C, VT_SHORT_DATE);
    m.w16(u32(C + 4), m.u16(0x00d54f9c));
    m.w16(u32(C + 6), m.u16(0x00d54f9e));
    m.w8(u32(E - 4), 2);
    let d = u32(at(R, u32(S - 8), 0x009761a0, C, 1));
    m.w16(u32(A + 6), m.u16(u32(d + 6)));
    m.w16(u32(A + 4), m.u16(u32(d + 4)));
    m.w8(u32(E - 4), 1);
    d = u32(at(R, u32(S - 8), 0x009761a0, A, 0x3c));
    m.w16(u32(Bd + 6), m.u16(u32(d + 6)));
    m.w16(u32(Bd + 4), m.u16(u32(d + 4)));
    const st = m.u32(u32(mt + 0x90));
    const a1 = m.u32(u32(st + 0x1c)), a2 = m.u32(u32(st + 0x14));
    const reg = u32(at(R, u32(S - 8), 0x009824d0, null, m.u8(0x00d0d30c)));
    const list = u32(at(R, u32(S - 4), 0x007ce5c0, m.u32(u32(reg + 8))));
    const r = u32(at(R, u32(S - 0x1c), 0x007d71c0, list, A, Bd, a2, a1, m.u32(u32(mt + 0x18)), 0));
    done();
    return r !== 0 ? 1 : 0;
  });

  // 00428b70 MATCH::compute_home_edge (thiscall): +0xa0f50 = 1; the rest
  // (x87, from the competition's stage and its ground) only for a match
  // that is played (+8 clear) in a competition (+0x18): not ported, the
  // day's matches are all quick results
  // eax: the competition (+0x18) on the quick way out (0 without one)
  def(0x00428b70, 0, 0, (R, mt) => {
    const m = R.m;
    saveReg(R, u32(R.sp - 0x14), 'esi');
    m.w32(u32(mt + 0xa0f50), 1);
    const comp = m.u32(u32(mt + 0x18));
    if (comp === 0 || m.u8(u32(mt + 8)) !== 0) return comp;
    throw stop(0x00428b96, 'the home edge of a played match');            // untested
  });

  // 00428530 (thiscall on the MATCH): the competition's class: 0 without
  // one; 2 for id 0x13db92; 1 for 0x13db89, 0x13db8d, 0x13db8e, 0x13db8c; 3
  // for 0x19867 or one whose vf +0x1c(1) and vf +0x58 hold; 4 when it is
  // the stats' home side's (+0x14) +0x30; else 5 when its +0x4c is that
  // side's club group (0074d2f0), 0 when not
  def(0x00428530, 0, 4, (R, mt) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    const C0 = u32(E - 8), C1 = u32(E - 0xc);
    const c = () => m.u32(u32(mt + 0x18));
    if (c() === 0) return 0;                                                  // untested
    const id = () => u32(vat(R, C0, c(), 8));
    if (id() === 0x13db92) return 2;                                          // untested
    if (id() === 0x13db89 || id() === 0x13db8d || id() === 0x13db8e || id() === 0x13db8c) return 1;
    if (id() === 0x19867) return 3;
    if ((vat(R, C1, c(), 0x1c, 1) & 0xff) !== 0 && (vat(R, C0, c(), 0x58) & 0xff) !== 0) return 3;
    const home = m.u32(u32(m.u32(u32(mt + 0x90)) + 0x14));
    const comp = c();
    if (comp === m.u32(u32(home + 0x30))) return 4;
    const x = m.u32(u32(comp + 0x4c));
    return x === u32(at(R, C0, 0x0074d2f0, home)) ? 5 : 0;
  });

  // 004284f0 (thiscall on the MATCH): ftol(100 x the ratio of the object at
  // the key 00d0d30c (009824d0; its +8, then 007ce5f0's +0x5d8) for the
  // match flag +8 (007cb100)). 007ce5f0 and 007cb100 are written out here:
  // 007cb100(flag): with the flag, +0x10 / +0x14 when +0x14 > 500, else
  // +8 / +0xc when +0xc > 500, else 6.8; without it the other order
  def(0x004284f0, 0, 4, (R, mt) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    const reg = u32(at(R, u32(E - 0xc), 0x009824d0, null, m.u8(0x00d0d30c)));
    const o = m.u32(u32(m.u32(u32(reg + 8)) + 0x5d8));
    const flag = m.u8(u32(mt + 8));
    const a = (n, d) => m.i32(u32(o + n)) / m.i32(u32(o + d));
    let r;
    if (flag !== 0) {
      if (m.i32(u32(o + 0x14)) > 0x1f4) r = a(0x10, 0x14);
      else if (m.i32(u32(o + 0xc)) > 0x1f4) r = a(8, 0xc);
      else r = f64(m, 0x00ab6ea0);
    } else if (m.i32(u32(o + 0xc)) > 0x1f4) r = a(8, 0xc);
    else if (m.i32(u32(o + 0x14)) > 0x1f4) r = a(0x10, 0x14);
    else r = f64(m, 0x00ab6ea0);
    return u32(ftol(r * f64(m, 0x00adb7d0)));
  });

  // ---- the kits (008d4a40): outer-setup.js chooseKit ----------------------
  // the clubs' kits through the world code by address, as game-day-ma.js
  function kitInput(R) {
    const m = R.m;
    const fn = [0x0074d390, 0x0074d370, 0x0074d3b0];   // which 0 shirt, 1 number, 2 trim
    return {
      kitColour(club, which, k) {
        const out = u32(R.sp - 0x40);
        const p = u32(at(R, u32(R.sp - 0x50), fn[which], club, out, k & 0xff));
        return m.u32(p);
      },
      kitCount(club) { return R.call(0x0074d330, club); },
    };
  }
  // 008d4a40 MATCH: choose a kit (thiscall; kind, pFg, pBg, pTrim, home,
  // away, flag; ret 0x1c): al 0 or 1. A draw on the logged RANDOM goes to
  // the logger (untested: no logger today).
  def(0x008d4a40, 7, 1, (R, mt, kind, pFg, pBg, pTrim, home, away, flag) => {
    const m = R.m;
    const hooks = m.hooks;
    m.hooks = Object.assign({}, hooks, {
      randLog: v => Start().stepArrayAppend(m, m.u32(u32(mt + RANDOM_LOG)), v),
    });
    try {
      return Kit().chooseKit(m, u32(mt), kind & 0xff, u32(pFg), u32(pBg), u32(pTrim), u32(home), u32(away),
        flag & 0xff, kitInput(R)) & 0xff;
    } finally { m.hooks = hooks; }
  });

  // ---- MATCH_STADIUM::setup (00965520) -------------------------------------
  // (thiscall on the MATCH_STADIUM; match, fixture; ret 8): the ground of
  // the fixture (+8): its flags (+0x38 bits 0, 1), capacity (+0x28), id
  // (vf +8) modulo 17 plus 10, pitch size from its +0x42 / +0x44 (x10,
  // clamped to 1000..1300 by 600..900; 1100 by 750 when either is not
  // positive). Returns the MATCH_TEAM whose ground it is (the home or away
  // side's, by 007935a0 against the side's 0074d2f0 when the home TEAM_BASE
  // +0x24 is 1, else 0074f9c0 of the sides), 0 for neither. No ground: 1100
  // by 750, 15, no flags, the capacity at least 10000 from the fixture's
  // +0x58 + +0x5c (untested). Then the halves, +0x18 1100, the fixture's
  // +0x58, +0x5c and their sum. Frame: ebx, ebp, esi, edi saved (body esp
  // E-0x10); the result is kept in the fixture's argument slot (E+8).
  def(0x00965520, 2, 4, (R, st, mt, fx) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10);
    st = u32(st); mt = u32(mt); fx = u32(fx);
    for (const [k, r] of [[4, 'ebx'], [8, 'ebp'], [0xc, 'esi'], [0x10, 'edi']]) saveReg(R, u32(E - k), r);
    const g = m.u32(u32(fx + 8));
    const RES = u32(E + 8);
    m.w32(RES, 0);
    m.w32(u32(st + 0x34), mt);
    if (g === 0) {
      m.w32(u32(st + 8), 0x44c);                                              // untested
      m.w32(u32(st + 0xc), 0x2ee);
      m.w32(u32(st + 0x20), 0xf);
      m.w8(u32(st + 0x1d), 0);
      m.w8(u32(st + 0x1c), 0);
      const c = (m.i32(u32(fx + 0x5c)) + m.i32(u32(fx + 0x58))) | 0;
      m.w32(u32(st + 0x30), c > 0x2710 ? c : 0x2710);
    } else {
      const fl = m.u8(u32(g + 0x38));
      m.w8(u32(st + 0x1c), fl & 1);
      m.w8(u32(st + 0x1d), (fl >>> 1) & 1);
      m.w32(u32(st + 0x30), m.u32(u32(g + 0x28)));
      const id = u32(vat(R, u32(S - 4), g, 8)) | 0;
      m.w32(u32(st + 0x20), ((id % 0x11) | 0) + 0xa);
      const w = m.i16(u32(g + 0x42)), h = m.i16(u32(g + 0x44));
      if (w > 0 && h > 0) {
        m.w32(u32(st + 8), w);
        m.w32(u32(st + 0xc), h);
        const x = w * 10;
        m.w32(u32(st + 8), x < 0x3e8 ? 0x3e8 : (x > 0x514 ? 0x514 : x));
        const y = (m.i32(u32(st + 0xc)) * 10) | 0;
        m.w32(u32(st + 0xc), y < 0x258 ? 0x258 : (y > 0x384 ? 0x384 : y));
      } else {
        m.w32(u32(st + 8), 0x44c);                                            // untested
        m.w32(u32(st + 0xc), 0x2ee);
      }
      const side = k => m.u32(u32(m.u32(u32(st + 0x34)) + k));
      const home = m.u32(u32(fx + 0x10));
      if (m.u8(u32(home + 0x24)) === 1) {
        const a = u32(at(R, u32(S - 4), 0x007935a0, g));
        m.w32(u32(E + 4), a);
        if (a === u32(at(R, u32(S - 4), 0x0074d2f0, home))) m.w32(RES, side(0x88));
        else {
          const away = m.u32(u32(fx + 0x18));
          const b = u32(at(R, u32(S - 4), 0x007935a0, g));
          if (b === u32(at(R, u32(S - 4), 0x0074d2f0, away))) m.w32(RES, side(0x8c));
        }
      } else if (g === u32(at(R, u32(S - 4), 0x0074f9c0, home))) {
        m.w32(RES, side(0x88));
      } else if (g === u32(at(R, u32(S - 4), 0x0074f9c0, m.u32(u32(fx + 0x18))))) {
        m.w32(RES, side(0x8c));
      }
    }
    const half = a => { const v = m.i32(u32(st + a)); return (v - (v < 0 ? -1 : 0)) >> 1; };
    m.w32(u32(st + 0x10), half(0xc));
    m.w32(u32(st + 0x14), half(8));
    m.w32(u32(st + 0x18), 0x44c);
    m.w32(u32(st + 0x24), (m.i32(u32(fx + 0x5c)) + m.i32(u32(fx + 0x58))) | 0);
    m.w32(u32(st + 0x28), m.u32(u32(fx + 0x58)));
    m.w32(u32(st + 0x2c), m.u32(u32(fx + 0x5c)));
    return m.u32(RES);
  });

  // ---- MATCH_PERSON::init_from_person (008c9f50) and its thunks --------------
  // (thiscall on a MATCH_PERSON; match, person; ret 8). +0x788 the person.
  // With a person: the three names through the person's +0xc name object
  // (its vf0 (dst, key)), the id (vf +8), six attributes (vf +0x178,
  // +0x174, +0x17c, +0x170, +0x16c, +0x164, signed bytes), +0x36c from vf
  // +0x1c (the team's club group's first entry (its +0x94 list vf +0x24
  // (0), 0 when the count byte +0x9c is 0), 1) or 10 without a team (+0x6c),
  // +0x370 vf +0x68 (byte), +0x37c the id of vf +0x60, +0x380 that of vf
  // +0x64 (-1 when none), +0x374 the short +0xbc of vf +0x60, +0x378 the id
  // of its +0x8c (-1 when none), +0x384 vf +0x28(0). Without a person
  // (linesmen): empty names (0097cef0 of the empty text into +0x7a4, copied
  // to +0x798 and +0x78c by 0097ab00), the attributes 10, id -1, +0x370 0,
  // +0x374 / +0x378 from the team's group (0074d2f0 of +0x4a8) or 0 / -1,
  // +0x380 / +0x37c -1, +0x384 0x10. Then +8 a draw below 100000 of the
  // match RANDOM (logged when the logger is on: untested), and the person's
  // relationships (vf +0xa8 the count, vf +0xa4 (i) the record: four bytes
  // and the id of its +4, when +1 and +4 are set; at most 50) at +0x390,
  // 0x14 apart; +0x388 the count walked. Frame: ebx, esi, edi saved (body
  // esp E-0xc).
  def(0x008c9f50, 2, 0, (R, p, mt, person) => {
    const m = R.m, E = R.sp, S = u32(E - 0xc);
    p = u32(p); mt = u32(mt); person = u32(person);
    for (const [k, r] of [[4, 'ebx'], [8, 'esi'], [0xc, 'edi']]) saveReg(R, u32(E - k), r);
    const C0 = u32(S - 4), C1 = u32(S - 8), C2 = u32(S - 0xc);
    m.w32(u32(p + 0x788), person);
    const who = () => m.u32(u32(p + 0x788));
    const vf = (slot, ...a) => u32(vat(R, [C0, C1, C2][a.length], who(), slot, ...a));
    const group = () => u32(at(R, C0, 0x0074d2f0, m.u32(u32(m.u32(u32(p + 0x6c)) + 0x4a8))));
    if (person !== 0) {
      for (const [o, key] of [[0x78c, 0x00c427a0], [0x798, 0x00c42798], [0x7a4, 0x00afb410]]) {
        vat(R, C2, u32(who() + 0xc), 0, u32(p + o), key);
      }
      m.w32(u32(p + 0xc), vf(8));
      for (const [slot, o] of [[0x178, 0x35c], [0x174, 0x354], [0x17c, 0x360], [0x170, 0x364], [0x16c, 0x358],
        [0x164, 0x368]]) m.w32(u32(p + o), i8(vf(slot)));
      let v = 10;
      if (m.u32(u32(p + 0x6c)) !== 0) {
        const g = group();
        const e = m.u8(u32(g + 0x9c)) !== 0 ? u32(vat(R, C1, u32(g + 0x94), 0x24, 0)) : 0;
        v = i8(vf(0x1c, e, 1));
      }
      m.w32(u32(p + 0x36c), v);
      m.w32(u32(p + 0x370), vf(0x68) & 0xff);
      m.w32(u32(p + 0x37c), u32(vat(R, C0, vf(0x60), 8)));
      if (vf(0x64) !== 0) m.w32(u32(p + 0x380), u32(vat(R, C0, vf(0x64), 8)));
      else m.w32(u32(p + 0x380), 0xffffffff);
      m.w32(u32(p + 0x374), m.i16(u32(vf(0x60) + 0xbc)));
      if (m.u32(u32(vf(0x60) + 0x8c)) !== 0) {
        m.w32(u32(p + 0x378), u32(vat(R, C0, m.u32(u32(vf(0x60) + 0x8c)), 8)));
      } else m.w32(u32(p + 0x378), 0xffffffff);
      m.w32(u32(p + 0x384), i8(vf(0x28, 0)));
    } else {
      const t = u32(at(R, C1, 0x0097cef0, u32(p + 0x7a4), 0x00ab6849));
      at(R, C1, 0x0097ab00, u32(p + 0x798), t);
      at(R, C1, 0x0097ab00, u32(p + 0x78c), u32(p + 0x798));
      for (const o of [0x368, 0x364, 0x360, 0x358, 0x354, 0x35c, 0x36c]) m.w32(u32(p + o), 10);
      m.w32(u32(p + 0xc), 0xffffffff);
      m.w32(u32(p + 0x370), 0);
      m.w32(u32(p + 0x374), m.u32(u32(p + 0x6c)) !== 0 ? m.i16(u32(group() + 0xbc)) : 0);
      let id = 0xffffffff;
      if (m.u32(u32(p + 0x6c)) !== 0 && m.u32(u32(group() + 0x8c)) !== 0) {
        id = u32(vat(R, C0, m.u32(u32(group() + 0x8c)), 8));
      }
      m.w32(u32(p + 0x378), id);
      m.w32(u32(p + 0x380), 0xffffffff);
      m.w32(u32(p + 0x37c), 0xffffffff);
      m.w32(u32(p + 0x384), 0x10);
    }
    const r = u32(at(R, C1, 0x00982790, u32(mt + 0x427b8), 0x186a0));
    const log = m.u32(u32(mt + RANDOM_LOG));
    if (log !== 0) vat(R, C1, log, 4, r);                                    // untested
    m.w32(u32(p + 8), r);
    m.w8(u32(p + 0x388), 0);
    while (who() !== 0) {
      const i = m.i8(u32(p + 0x388));
      if (i >= i8(vf(0xa8)) || i >= 0x32) break;
      const e = vf(0xa4, i & 0xff);
      if (m.u8(u32(e + 1)) !== 0 && m.u32(u32(e + 4)) !== 0) {
        const at5 = o => u32(p + 0x14 * m.i8(u32(p + 0x388)) + o);
        m.w8(at5(0x393), m.u8(u32(e + 3)));
        m.w8(at5(0x392), m.u8(u32(e + 2)));
        m.w8(at5(0x391), m.u8(u32(e + 1)));
        m.w8(at5(0x390), m.u8(e));
        const id = u32(vat(R, C0, m.u32(u32(e + 4)), 8));
        m.w32(at5(0x394), id);
      }
      m.w8(u32(p + 0x388), (m.u8(u32(p + 0x388)) + 1) & 0xff);
    }
  });
  // 00973fd0 (thiscall; match, person): +0x6c cleared, then
  // init_from_person (a jump: same frame)
  def(0x00973fd0, 2, 0, (R, p, mt, person) => {
    R.m.w32(u32(p + 0x6c), 0);
    return R.call(0x008c9f50, p, mt, person);
  });
  // 00972ac0 / 00973f50: jumps to 00973fd0 / init_from_person
  def(0x00972ac0, 2, 0, (R, p, mt, person) => R.call(0x00973fd0, p, mt, person));
  def(0x00973f50, 2, 0, (R, p, mt, person) => R.call(0x008c9f50, p, mt, person));
  // 00972840 (thiscall; match; ret 4): 00973fd0(match, 0) (no person)
  def(0x00972840, 1, 0, (R, p, mt) => at(R, u32(R.sp - 0xc), 0x00973fd0, p, mt, 0));

  // ---- MATCH_TEAM::create_squad (00964720) and the parts it builds -----------
  // 00964600 MATCH_MANAGER::MATCH_MANAGER (thiscall on a zeroed 0xd70
  // block): MATCH_PERSON (008c55d0), the manager's vftables, TACTICS
  // (008beab0, +0x8f0) and TACTIC_ROLES (008c06e0, +0xcb8), as unpack.js
  // managerCtor does, but with the game's own TACTICS constructor (it
  // interns its names in the game's text pool). Frame: the SEH record
  // (handler 00a87cc4, state E-4), the this local (E-0x10), esi saved.
  def(0x00964600, 0, 4, (R, g) => {
    const m = R.m, E = R.sp;
    g = u32(g);
    const done = seh(R, E, 0x00a87cc4);
    saveReg(R, u32(E - 0x14), 'esi');
    m.w32(u32(E - 0x10), g);
    at(R, u32(E - 0x18), 0x008c55d0, g);
    m.w32(g, Unpack().VT.MANAGER);
    m.w32(u32(E - 4), 0);
    m.w32(u32(g + 0x7b0), Unpack().VT.ATTRIBUTES_MANAGER);
    m.w8(u32(E - 4), 1);
    at(R, u32(E - 0x18), 0x008beab0, u32(g + 0x8f0));
    m.w8(u32(E - 4), 2);
    at(R, u32(E - 0x18), 0x008c06e0, u32(g + 0xcb8));
    done();
    return g;
  });

  // 0095cf40 (thiscall on a MATCH_TEAM): the manager (+0x444), the physio
  // (+0x448) and the 23 players (+0x44c) deleted (vf0(1)) and cleared
  // (untested: a new MATCH_TEAM has none)
  def(0x0095cf40, 0, 0, (R, t) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const slots = [0x444, 0x448];
    for (let i = 0; i < 0x17; i++) slots.push(0x44c + 4 * i);
    for (const k of slots) {
      const p = m.u32(u32(t + k));
      if (p === 0) continue;
      vat(R, u32(E - 0x10), p, 0, 1);                                        // untested
      m.w32(u32(t + k), 0);
    }
  });

  // 008d15c0 / 008d1750 (thiscall on the MATCH; colour; ret 4): the blue
  // and red family tests of outer-setup.js (they write the scratch word
  // 00ea5a8c)
  def(0x008d15c0, 1, 1, (R, _, c) => (Kit().blueFamily(R.m, u32(c)) ? 1 : 0));
  def(0x008d1750, 1, 1, (R, _, c) => (Kit().redFamily(R.m, u32(c)) ? 1 : 0));

  const VT_PHYSIO = 0x00c45028;
  const BLACK = 0x00d454f8, WHITE = 0x00d454fc;
  // (thiscall on a MATCH_TEAM; match, club (TEAM_BASE), ground team; ret
  // 0xc). Frame: the SEH record (handler 00a87cf1, state E-4), a local
  // (E-0x10), ebx, ebp, esi, edi saved (body esp S = E-0x20). The kits'
  // outputs go to the match's and the ground's argument slots (E+4,
  // E+0xc); the colour tests take the colour by value at S-4 and leave its
  // address in E+4.
  def(0x00964720, 3, 0, (R, t, mt, club, ground) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20);
    t = u32(t); mt = u32(mt); club = u32(club); ground = u32(ground);
    const done = seh(R, E, 0x00a87cf1);
    for (const [k, r] of [[0x14, 'ebx'], [0x18, 'ebp'], [0x1c, 'esi'], [0x20, 'edi']]) saveReg(R, u32(E - k), r);
    const state = v => m.w32(u32(E - 4), v);
    at(R, u32(S - 4), 0x0095cf40, t);
    // the manager, the physio, the 23 players: new (zeroed), constructor;
    // a failed new ends the call (untested)
    const make = (size, ctor, st, vt) => {
      const p = u32(at(R, u32(S - 8), NEW, null, size));
      if (p !== 0) zero(m, p, size);
      m.w32(u32(E - 0x10), p);
      state(st);
      if (p === 0) return 0;                                                  // untested
      at(R, u32(S - 4), ctor, p);
      if (vt) m.w32(p, vt);
      return p;
    };
    const fail = () => { done(); return 0; };
    let p = make(0xd70, 0x00964600, 0, 0);
    state(0xffffffff);
    m.w32(u32(t + 0x444), p);
    if (p === 0) return fail();                                               // untested
    p = make(0x7b0, 0x008c55d0, 1, VT_PHYSIO);
    state(0xffffffff);
    m.w32(u32(t + 0x448), p);
    if (p === 0) return fail();                                               // untested
    for (let i = 0; i < 0x17; i++) {
      p = make(0xcc0, 0x008f44b0, 2, 0);
      state(0xffffffff);
      m.w32(u32(t + 0x44c + 4 * i), p);
      if (p === 0) return fail();                                             // untested
    }
    m.w32(u32(t + 0x62c), mt);
    m.w8(u32(t + 0x26), ground === t ? 1 : 0);
    m.w8(u32(t + 0x27), t !== m.u32(u32(mt + 0x88)) ? 1 : 0);
    m.w32(u32(t + 0x4a8), club);
    const C0 = u32(S - 4), C1 = u32(S - 8), C2 = u32(S - 0xc), C3 = u32(S - 0x10);
    m.w32(u32(t + 0x440), u32(vat(R, C0, club, 8)));
    const grp = () => u32(at(R, C0, 0x0074d2f0, m.u32(u32(t + 0x4a8))));
    m.w32(u32(t + 0x634), u32(vat(R, C0, grp(), 8)));
    if (m.u32(u32(grp() + 0x8c)) !== 0) m.w32(u32(t + 0x638), u32(vat(R, C0, m.u32(u32(grp() + 0x8c)), 8)));
    else m.w32(u32(t + 0x638), 0xffffffff);
    // the names: +0xc the long one; +0x18 the short one ("short" when the
    // club is the competition's home / away entry, else "short-notype"
    // (keys 00ab657c / 00c450d8)
    const cl = () => m.u32(u32(t + 0x4a8));
    vat(R, C2, u32(cl() + 0xc), 0, u32(t + 0xc), 0x00ab6844);
    const M = m.u32(u32(t + 0x62c));
    const st = m.u32(u32(M + 0x90));
    let key;
    if (t === m.u32(u32(M + 0x88)) && m.u32(u32(m.u32(u32(st + 0x1c)) + 0x1c)) === m.u32(u32(cl() + 0x1c))) key = 0x00ab657c;
    else if (t === m.u32(u32(M + 0x8c)) && m.u32(u32(m.u32(u32(st + 0x14)) + 0x1c)) === m.u32(u32(cl() + 0x1c))) key = 0x00ab657c;
    else key = 0x00c450d8;
    vat(R, C2, u32(cl() + 0xc), 0, u32(t + 0x18), key);
    // the side the squad is chosen for: the club, or its record's 00752b10(0)
    let side;
    if ((at(R, C0, 0x007526a0, m.u32(u32(cl() + 0x1c))) & 0xff) !== 0) {
      side = u32(at(R, C1, 0x00752b10, m.u32(u32(cl() + 0x1c)), 0));
    } else side = cl();
    const st2 = m.u32(u32(m.u32(u32(t + 0x62c)) + 0x90));
    if (m.u32(u32(st2 + 8)) !== 0) {
      m.w8(u32(t + 0x418), at(R, C3, 0x007b95b0, m.u32(u32(st2 + 8)), cl(), u32(t + 0x438), u32(st2 + 4)));
    } else m.w8(u32(t + 0x418), 1);
    const st3 = m.u32(u32(m.u32(u32(t + 0x62c)) + 0x90));
    at(R, C3, 0x004290d0, t, side, m.u32(u32(st3 + 8)), ground === 0 ? 1 : 0);
    // the kit: number, shirt, trim of the club's first kit
    const O1 = u32(E + 4), O3 = u32(E + 0xc);
    m.w32(u32(t + 0x4b8), m.u32(u32(at(R, C2, 0x0074d370, cl(), O1, 0))));
    m.w32(u32(t + 0x4b4), m.u32(u32(at(R, C2, 0x0074d390, cl(), O1, 0))));
    m.w32(u32(t + 0x4bc), m.u32(u32(at(R, C2, 0x0074d3b0, cl(), O3, 0))));
    // the colour tests (008d15c0 blue, 008d1750 red): the colour by value
    const test = (fn, c) => {
      m.w32(C0, c);
      m.w32(O1, C0);
      return (at(R, C1, fn, m.u32(u32(t + 0x62c)), c) & 0xff) !== 0;
    };
    const blue = 0x008d15c0, red = 0x008d1750;
    const fg = () => m.u32(u32(t + 0x4b8)), bg = () => m.u32(u32(t + 0x4b4)), tr = () => m.u32(u32(t + 0x4bc));
    // 00964b26: the number turned white, the trim to the old number when it
    // was the shirt's or the number's colour
    const whiten = sh => {
      if (tr() === sh || tr() === fg()) m.w32(u32(t + 0x4bc), fg());
      m.w32(u32(t + 0x4b8), m.u32(WHITE));
    };
    m.w32(u32(C0), tr());
    if (test(blue, fg()) && bg() === m.u32(BLACK)) {
      whiten(bg());                                                           // untested
    } else if (test(blue, bg()) && fg() === m.u32(BLACK)) {
      const a = fg();                                                         // untested
      if (tr() === bg() || tr() === a) m.w32(u32(t + 0x4bc), a);
      m.w32(u32(t + 0x4b8), m.u32(WHITE));
    } else if ((test(blue, bg()) && test(red, fg())) || (test(red, bg()) && test(blue, fg()))) {
      whiten(bg());                                                           // untested
    }
    // the manager and the physio: their team, the other team
    const other = () => {
      const M2 = m.u32(u32(t + 0x62c));
      const h = m.u32(u32(M2 + 0x88));
      return t === h ? m.u32(u32(M2 + 0x8c)) : h;
    };
    const mg = m.u32(u32(t + 0x444));
    m.w32(u32(mg + 0x6c), t);
    m.w32(u32(m.u32(u32(t + 0x444)) + 0x70), other());
    m.w32(u32(m.u32(u32(m.u32(u32(t + 0x444)) + 0x70)) + 0x62c), m.u32(u32(t + 0x62c)));
    // the person for the match manager: the record's 00753030, else (a
    // club, not a nation, with no +0x20) 00756af0(1) of the club's record
    // (0074d2e0); seen through its virtual base
    let tac = u32(at(R, C0, 0x00753030, m.u32(u32(cl() + 0x1c))));
    if (tac === 0) {
      const c = cl();
      if (m.u8(u32(c + 0x24)) === 0 && m.u32(u32(c + 0x20)) === 0) {
        m.w32(C0, 1);                       // the argument of 00756af0, pushed first
        const d = u32(at(R, C1, 0x0074d2e0, c));
        tac = u32(at(R, C1, 0x00756af0, d, 1));
      }
    }
    if (tac !== 0) tac = u32(m.u32(u32(m.u32(u32(tac + 4)) + 4)) + tac + 4);
    at(R, C2, 0x00972580, m.u32(u32(t + 0x444)), mt, tac);
    m.w32(u32(m.u32(u32(t + 0x448)) + 0x6c), t);
    m.w32(u32(m.u32(u32(t + 0x448)) + 0x70), other());
    at(R, C2, 0x00973f50, m.u32(u32(t + 0x448)), mt, 0);
    // the club's relationships (as init_from_person's, at +0x34, 0x14 apart;
    // count +0x2d; 00535bd0 the count, 007530c0 (i) the record)
    m.w8(u32(t + 0x2d), 0);
    const rec = () => m.u32(u32(cl() + 0x1c));
    while (m.i8(u32(t + 0x2d)) < i8(at(R, C0, 0x00535bd0, rec()))) {
      const i = m.u8(u32(t + 0x2d));
      if (i8(i) >= 0x32) break;
      const e = u32(at(R, C1, 0x007530c0, rec(), i));
      if (m.u8(u32(e + 1)) !== 0) {
        const f = o => u32(t + 0x14 * m.i8(u32(t + 0x2d)) + o);
        m.w8(f(0x37), m.u8(u32(e + 3)));
        m.w8(f(0x36), m.u8(u32(e + 2)));
        m.w8(f(0x35), m.u8(u32(e + 1)));
        m.w8(f(0x34), m.u8(e));
        m.w32(f(0x38), u32(vat(R, C0, m.u32(u32(e + 4)), 8)));
      }
      m.w8(u32(t + 0x2d), (m.u8(u32(t + 0x2d)) + 1) & 0xff);
    }
    m.w8(u32(t + 0x43f), 0xa);
    // the team's ratings (+0x42c, +0x430): x11 plus the players' +0x858 /
    // +0x85c (halved from the twelfth on), over (n - 11) / 2 + 22
    if (m.u8(u32(m.u32(u32(t + 0x62c)) + 8)) === 0) {
      const div = (a, b) => { const q = a / b; return (q < 0 ? Math.ceil(q) : Math.floor(q)) | 0; };
      const half = v => (v - (v < 0 ? -1 : 0)) >> 1;
      m.w32(u32(t + 0x42c), Math.imul(m.i32(u32(t + 0x42c)), 0xb));
      const n = m.i8(u32(t + 0x564));
      m.w32(u32(t + 0x430), Math.imul(m.i32(u32(t + 0x430)), 0xb));
      for (let i = 0; i < m.i8(u32(t + 0x564)) && n > 0; i = i8(i + 1)) {
        const pl = m.u32(u32(t + 0x44c + 4 * i));
        const a = m.i32(u32(pl + 0x858)), b = m.i32(u32(pl + 0x85c));
        if (i < 0xb) {
          m.w32(u32(t + 0x42c), (m.i32(u32(t + 0x42c)) + a) | 0);
          m.w32(u32(t + 0x430), (m.i32(u32(t + 0x430)) + b) | 0);
        } else {
          m.w32(u32(t + 0x42c), (m.i32(u32(t + 0x42c)) + half(a)) | 0);
          m.w32(u32(t + 0x430), (m.i32(u32(t + 0x430)) + half(m.i32(u32(m.u32(u32(t + 0x44c + 4 * i)) + 0x85c)))) | 0);
        }
      }
      const d = (half((n - 0xb) | 0) + 0x16) | 0;
      m.w32(u32(t + 0x42c), div(m.i32(u32(t + 0x42c)), d));
      m.w32(u32(t + 0x430), div(m.i32(u32(t + 0x430)), d));
    }
    // the human manager's person is not the match manager's
    const hm = m.u32(0x00d54f94);
    if (hm !== 0) {
      const g = m.u32(u32(t + 0x444));
      const me = u32(at(R, C0, 0x007ce5c0, u32(m.u32(u32(m.u32(u32(hm + 4)) + 4)) + hm + 4)));
      if (m.u32(u32(g + 0x788)) === me) m.w32(u32(g + 0x788), 0);
      done();
      return me;                                 // eax: the person
    }
    return fail();
  });

  // ---- small match-manager helpers -------------------------------------------
  // 0096a6c0 (thiscall on an attribute block; src; ret 4): +4, +8 and the
  // 0x1c bytes from +0xc copied from src
  def(0x0096a6c0, 1, 4, (R, a, src) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    m.w32(u32(a + 4), m.u32(u32(src + 4)));
    saveReg(R, u32(E - 8), 'edi');
    m.w32(u32(a + 8), m.u32(u32(src + 8)));
    for (let k = 0; k < 0x1c; k++) m.w8(u32(a + 0xc + k), m.u8(u32(src + 0xc + k)));
    return u32(a);
  });
  // 009664c0 (thiscall on the MATCH_MANAGER): the two words +0x894 / +0x898
  // from the team's group ids (+0x634, +0x638) and the match's short +6
  // against 0xd1; the switch on +0x638 (1..14) by the exe's jump table
  // (009665b4 / 00966598), written out here
  const MGR_CASE = [null, 'a', 'b', 'b', 'a', null, 'b', 'a', 'c', null, 'd', 'd', 'a', 'e', 'f'];
  def(0x009664c0, 0, 0, (R, g) => {
    const m = R.m;
    const t = m.u32(u32(g + 0x6c));
    const both = v => { m.w32(u32(g + 0x894), v); m.w32(u32(g + 0x898), v); };
    const early = () => m.u16(u32(m.u32(u32(g + 0x68)) + 6)) < 0xd1;
    both(0);
    const id = m.u32(u32(t + 0x634));
    if (id === 0x673) { both(early() ? 0xa : 5); return; }               // untested
    if (id === 0x308 && early()) { both(5); return; }                      // untested
    const v = m.u32(u32(t + 0x638));
    switch (v <= 14 ? MGR_CASE[v] : null) {
      case 'a': m.w32(u32(g + 0x894), 0xa); m.w32(u32(g + 0x898), 5); return;
      case 'b': both(3); return;
      case 'c': both(5); return;
      case 'd': m.w32(u32(g + 0x898), 0xfffffffe); return;
      case 'e': if (early()) m.w32(u32(g + 0x894), 5); m.w32(u32(g + 0x898), 5); return;
      case 'f': m.w32(u32(g + 0x898), 0xfffffffb); return;
      default: return;
    }
  });
  // 008c68e0 MATCH_PERSON::rand_logged (thiscall; n; ret 4): a draw below
  // n of its match's RANDOM (+0x68), logged when the logger is on
  // (untested)
  def(0x008c68e0, 1, 4, (R, p, n) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const mt = m.u32(u32(p + 0x68));
    const v = u32(at(R, u32(E - 0x10), 0x00982790, u32(mt + 0x427b8), n));
    const log = m.u32(u32(mt + RANDOM_LOG));
    if (log !== 0) vat(R, u32(E - 0x10), log, 4, v);                       // untested
    return v;
  });
  // 004281b0 (thiscall on the MATCH_MANAGER; out1, out2; ret 8): with the
  // club's default club (0074d2e0 of the team's +0x4a8) and the match's
  // +0x3d clear, 00612b90 / 00612bd0 of the object at the key 00d0d314
  // (009824d0) on it into the two shorts; else both 5000
  def(0x004281b0, 2, 0, (R, g, o1, o2) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const C0 = u32(E - 0xc), C1 = u32(E - 0x10);
    const obj = u32(at(R, C1, 0x009824d0, null, m.u8(0x00d0d314)));
    const club = () => u32(at(R, C0, 0x0074d2e0, m.u32(u32(m.u32(u32(g + 0x6c)) + 0x4a8))));
    if (club() !== 0 && m.u8(u32(m.u32(u32(g + 0x68)) + 0x3d)) === 0) {
      m.w16(u32(o1), at(R, C1, 0x00612b90, obj, club()) & 0xffff);
      m.w16(u32(o2), at(R, C1, 0x00612bd0, obj, club()) & 0xffff);
      return;
    }
    m.w16(u32(o2), 0x1388);                                                  // untested
    m.w16(u32(o1), 0x1388);
  });

  // ---- the match manager (00972580) ------------------------------------------
  // (thiscall on the MATCH_MANAGER; match, person; ret 8). +0x68 the
  // match; +0x873 1; +0x878 the results object's (009824d0 on the key
  // 00d0d321) vf +0x60 (club, stats +4, &local, &person) (it may replace
  // the person in its argument slot), 0 for a friendly-like match (+8
  // set); init_from_person (match, person); +0x788 the person, +0x884 0,
  // 009664c0, +0x874 0. With a person that has a record (007220b0): the
  // attribute block from it (its vf +0x1c to 0096a6c0 at +0x7b0; its vf
  // +0x10, +0xc, +8, +0, +4 into the shorts +0x7d8 .. +0x7e0), +0x875 the
  // vf +0x9c of 00722010 (-1 when none), 004281b0(+0x7e4, +0x7e6).
  // Otherwise a default block: +0x7bc .. +0x7d7 cleared, the attributes of
  // a random record of the list at 00d54ef8 (008c68e0 (count) picks it; 0
  // past the end), the shorts 0, 0, 0, the team's +0x24 / 50 twice,
  // +0x875 -1, +0x7e4 / +0x7e6 5000. Then 0096f380 (the squad), +0x7e2
  // -1. Frame: a local (E-4), ebx, esi, edi saved (body esp S = E-0x10).
  def(0x00972580, 2, 0, (R, g, mt, person) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10);
    g = u32(g); mt = u32(mt);
    for (const [k, r] of [[8, 'ebx'], [0xc, 'esi'], [0x10, 'edi']]) saveReg(R, u32(E - k), r);
    const C0 = u32(S - 4), C1 = u32(S - 8), C2 = u32(S - 0xc);
    const LOC = u32(E - 4), PER = u32(E + 8);
    m.w32(LOC, 0);
    m.w32(PER, u32(person));
    const res = u32(at(R, C1, 0x009824d0, null, m.u8(0x00d0d321)));
    m.w32(u32(g + 0x68), mt);
    m.w8(u32(g + 0x873), 1);
    m.w32(u32(g + 0x878), 0);
    const club = m.u32(u32(m.u32(u32(g + 0x6c)) + 0x4a8));
    m.w32(u32(g + 0x878), u32(vat(R, u32(S - 0x14), res, 0x60, club, u32(m.u32(u32(mt + 0x90)) + 4), LOC, PER)));
    if (m.u8(u32(m.u32(u32(g + 0x68)) + 8)) !== 0) m.w32(u32(g + 0x878), 0);
    at(R, C2, 0x008c9f50, g, mt, m.u32(PER));
    m.w32(u32(g + 0x788), m.u32(PER));
    m.w32(u32(g + 0x884), 0);
    at(R, C0, 0x009664c0, g);
    m.w8(u32(g + 0x874), 0);
    const rec = () => u32(at(R, C0, 0x007220b0, m.u32(u32(g + 0x788))));
    if (m.u32(u32(g + 0x788)) !== 0 && rec() !== 0) {
      at(R, C1, 0x0096a6c0, u32(g + 0x7b0), u32(vat(R, C0, rec(), 0x1c)));
      for (const [slot, o] of [[0x10, 0x7d8], [0xc, 0x7da], [8, 0x7dc], [0, 0x7de], [4, 0x7e0]]) {
        m.w16(u32(g + o), vat(R, C0, rec(), slot) & 0xffff);
      }
      let b = 0xff;
      if (u32(at(R, C0, 0x00722010, m.u32(u32(g + 0x788)))) !== 0) {
        b = vat(R, C0, u32(at(R, C0, 0x00722010, m.u32(u32(g + 0x788)))), 0x9c) & 0xff;
      }
      m.w8(u32(g + 0x875), b);
      at(R, C2, 0x004281b0, g, u32(g + 0x7e4), u32(g + 0x7e6));
    } else {
      for (let k = 0; k < 0x1c; k += 4) m.w32(u32(g + 0x7bc + k), 0);         // untested
      const L = m.u32(0x00d54ef8);
      const n = m.i32(u32(m.u32(L) + 8));
      const i = at(R, C1, 0x008c68e0, g, n) | 0;
      let e = 0;
      if (i < m.i32(u32(m.u32(L) + 8))) e = u32(vat(R, C1, m.u32(L), 0x24, i));
      const a = u32(g + 0x7b0);
      m.w32(u32(a + 4), m.u32(u32(e + 4)));
      m.w32(u32(a + 8), m.u32(u32(e + 8)));
      for (let k = 0; k < 0x1c; k++) m.w8(u32(a + 0xc + k), m.u8(u32(e + 0xc + k)));
      m.w16(u32(g + 0x7d8), 0);
      m.w16(u32(g + 0x7da), 0);
      m.w16(u32(g + 0x7dc), 0);
      const t = m.u32(u32(g + 0x6c));
      const q = v => { const x = (v / 50); return (x < 0 ? Math.ceil(x) : Math.floor(x)) & 0xffff; };
      m.w16(u32(g + 0x7de), q(m.i16(u32(t + 0x24))));
      m.w16(u32(g + 0x7e0), q(m.i16(u32(t + 0x24))));
      m.w8(u32(g + 0x875), 0xff);
      m.w16(u32(g + 0x7e4), 0x1388);
      m.w16(u32(g + 0x7e6), 0x1388);
    }
    const eax = at(R, C0, 0x0096f380, g);
    m.w16(u32(g + 0x7e2), 0xffff);
    return eax;
  });

  // ---- 008e97c0: build the MATCH from the database ---------------------------
  const VT_STADIUM = 0x00c427ec, VT_REFEREE = 0x00c427d8;
  const VT_SEED0 = 0x00ab534c, VT_SEED = 0x00add728;
  // Frame: the SEH record (handler 00a87083, state E-4), two locals
  // (E-0x14, E-0x10), ebx, ebp, esi, edi saved; body esp S = E-0x24. The
  // fourth argument's slot (E+0x10) is reused: the away club's record, then
  // the address of the RANDOM_SEED passed by value. E-0x14 (0 at entry)
  // takes the unused trims of the keepers' and officials' kits.
  def(0x008e97c0, 4, 1, (R, mt, fx, seeds, f8, f9) => {
    const m = R.m, E = R.sp, S = u32(E - 0x24);
    mt = u32(mt); fx = u32(fx); seeds = u32(seeds);
    const done = seh(R, E, 0x00a87083);
    for (const [k, r] of [[0x18, 'ebx'], [0x1c, 'ebp'], [0x20, 'esi'], [0x24, 'edi']]) saveReg(R, u32(E - k), r);
    const state = v => m.w32(u32(E - 4), v);
    const out = al => { done(); return al & 0xff; };
    m.w32(u32(E - 0x14), 0);
    // eax at this call: the old fs:[0] (the SEH link, E-0xc), when the
    // thread block is mapped
    const teb = m.segments.some(g => g.base === TEB);
    withRegs(R, { eax: teb ? m.u32(u32(E - 0xc)) : undefined }, () => at(R, u32(S - 4), 0x008cdbf0, mt));
    // a part: new(size) (zeroed here or by 00429550), its constructor;
    // a failed new gives 0 and the set-up ends (untested)
    const part = (alloc, size, ctor, st, vt) => {
      let p;
      if (alloc === NEW) {
        p = u32(at(R, u32(S - 8), NEW, null, size));
        if (p !== 0) zero(m, p, size);
      } else {
        p = u32(at(R, u32(S - 8), NEW0, null, size));
      }
      if (st !== null) { m.w32(u32(E - 0x10), p); state(st); }
      if (p === 0) return 0;                                                  // untested
      if (ctor !== null) at(R, u32(S - 4), ctor, p);
      if (vt) m.w32(p, vt);
      return p;
    };
    const parts = [
      [0x68, NEW, 0x3f24, 0x00958a60, 0, 0], [0x6c, NEW, 0x3f24, 0x00958a60, 1, 0],
      [0x7c, NEW, 0x38, null, null, VT_STADIUM],
      [0x78, NEW, 0x7b0, 0x008c55d0, 2, VT_REFEREE],
      [0x70, NEW0, 0x7b0, 0x008cd530, 3, 0], [0x74, NEW0, 0x7b0, 0x008cd530, 4, 0],
      [0x80, NEW0, 0x7b0, 0x008cd900, 5, 0], [0x84, NEW0, 0x7b0, 0x008cd900, 6, 0],
      [0x88, NEW0, 0x63c, 0x00965370, 7, 0], [0x8c, NEW0, 0x63c, 0x00965370, 8, 0],
    ];
    for (const [k, alloc, size, ctor, st, vt] of parts) {
      const p = part(alloc, size, ctor, st, vt);
      if (st !== null) state(0xffffffff);
      m.w32(u32(mt + k), p);
      if (p === 0) return out(0);                                             // untested
    }
    const team = k => m.u32(u32(mt + k));
    const stats = () => m.u32(u32(mt + 0x90));
    m.w8(u32(mt + 8), f8 & 0xff);
    m.w8(u32(mt + 4), 0);
    m.w8(u32(mt + 0x5ee9), 0);
    m.w8(u32(mt + 9), f9 & 0xff);
    m.w32(u32(mt + 0xb0), 0);
    at(R, u32(S - 8), 0x00435240, u32(mt + 0xc), u32(fx + 0x24));
    const comp = m.u32(u32(fx + 4));
    m.w32(u32(mt + 0x18), comp);
    m.w32(u32(m.u32(u32(mt + 0x7c)) + 4), m.u32(u32(fx + 8)));
    at(R, u32(S - 8), 0x007b19f0, u32(stats() + 4), fx);
    m.w32(u32(mt + 0x24), m.u32(u32(fx + 0x3c)));
    m.w32(u32(mt + 0x28), m.u32(u32(fx + 0x40)));
    m.w32(u32(mt + 0x2c), m.u32(u32(fx + 0x44)));
    m.w32(u32(mt + 0x34), m.i8(u32(fx + 0x48)));
    m.w8(u32(mt + 0x3c), 0);
    at(R, u32(S - 4), 0x00428b40, mt);
    at(R, u32(S - 4), 0x00428b70, mt);
    const kind = m.u8(u32(fx + 0x50));
    m.w8(u32(mt + 0x30), kind);
    m.w8(u32(team(0x88) + 0x564), (at(R, u32(S - 0xc), 0x007b2180, null, kind, 0) + 0xb) & 0xff);
    m.w8(u32(team(0x8c) + 0x564), (at(R, u32(S - 0x14), 0x007b2180, null, m.u8(u32(mt + 0x30)), 1) + 0xb) & 0xff);
    at(R, u32(S - 8), 0x007b19f0, u32(stats() + 4), fx);
    m.w32(u32(mt + 0x38), m.u16(u32(stats() + 0x50)));
    if (m.u32(u32(fx + 4)) !== 0) {
      const c = m.u32(u32(mt + 0x18));
      m.w16(u32(mt + 0x3e), m.u16(u32(c + 0x60)));
      m.w32(u32(mt + 0x44), at(R, u32(S - 4), 0x00428530, mt));
      m.w32(u32(mt + 0x1c), u32(vat(R, u32(S - 4), m.u32(u32(mt + 0x18)), 8)));
      const st = m.u32(u32(m.u32(u32(mt + 0x18)) + 0x4c));
      m.w32(u32(mt + 0x20), st !== 0 ? u32(vat(R, u32(S - 4), st, 8)) : 0xffffffff);
    } else {
      m.w16(u32(mt + 0x3e), 0);                                               // untested
      m.w32(u32(mt + 0x44), 0);
      m.w32(u32(mt + 0x1c), 0xffffffff);
      m.w32(u32(mt + 0x20), 0xffffffff);
    }
    m.w32(u32(mt + 0x40), at(R, u32(S - 4), 0x004284f0, mt));
    // the home side: the fixture's +0x15, the stats' +0x18 when set (then
    // +0x3c = 2), else +0x3c = 1 when 004293e0 says so
    m.w32(u32(team(0x88) + 8), m.i8(u32(fx + 0x15)));
    m.w8(u32(team(0x88) + 4), 0);
    let b = m.i8(u32(stats() + 0x18));
    if (b > -1) {
      m.w8(u32(team(0x88) + 4), b);
      m.w8(u32(mt + 0x3c), 2);
    } else if ((at(R, u32(S - 4), 0x004293e0, mt) & 0xff) !== 0) {
      m.w8(u32(mt + 0x3c), 1);
    }
    const tb = k => m.u32(u32(fx + k));
    m.w16(u32(team(0x88) + 0x24), m.u16(u32(u32(at(R, u32(S - 8), 0x004027d0, m.u32(u32(tb(0x10) + 0x1c)), 0)) + 0x48)));
    m.w32(u32(team(0x8c) + 8), m.i8(u32(fx + 0x1d)));
    m.w8(u32(team(0x8c) + 4), 0);
    if (u32(m.i16(u32(tb(0x10) + 0x64)) + m.i16(u32(tb(0x18) + 0x64))) === 0) {
      m.w8(u32(mt + 8), m.u8(u32(mt + 9)) === 0 ? 1 : 0);
    }
    b = m.i8(u32(stats() + 0x20));
    if (b > -1) m.w8(u32(team(0x8c) + 4), b);
    m.w16(u32(team(0x8c) + 0x24), m.u16(u32(u32(at(R, u32(S - 8), 0x004027d0, m.u32(u32(tb(0x18) + 0x1c)), 0)) + 0x48)));
    // the clubs' records (+0x1c) that answer vf +0x18
    const club = k => {
      const c = m.u32(u32(tb(k) + 0x1c));
      if (c === 0) return 0;
      return (vat(R, u32(S - 4), c, 0x18) & 0xff) !== 0 ? m.u32(u32(tb(k) + 0x1c)) : 0;
    };
    const hc = club(0x10);
    const ac = club(0x18);
    m.w32(u32(E + 0x10), ac);
    const derby = (v, a, x) => {
      m.w8(u32(mt + 0x3d), a);
      m.w8(u32(mt + 0x94), x);
      m.w8(u32(team(0x8c) + 0x2c), v);
      m.w8(u32(team(0x88) + 0x2c), v);
    };
    // the crowd shares (+0x2c of each team)
    const shares = () => {
      if (m.u32(u32(mt + 0x44)) !== 3 && m.u8(u32(fx + 0x4f)) === 1) { derby(0, 1, 0); return; }   // untested
      if (hc !== 0 && ac !== 0) {
        const na = u32(at(R, u32(S - 4), 0x00755a00, ac));
        if (u32(at(R, u32(S - 4), 0x00755a00, hc)) === na
          && (at(R, u32(S - 8), 0x0074ecc0, tb(0x10), tb(0x18)) & 0xff) !== 0) { derby(100, 0, 1); return; }
      }
      m.w8(u32(mt + 0x3d), 0);
      m.w8(u32(mt + 0x94), 0);
      m.w8(u32(team(0x88) + 0x2c), at(R, u32(S - 8), 0x0074ecc0, tb(0x10), tb(0x18)));
      m.w8(u32(team(0x8c) + 0x2c), at(R, u32(S - 8), 0x0074ecc0, tb(0x18), tb(0x10)));
      if (hc === 0 || ac === 0) return;
      if (u32(vat(R, u32(S - 4), hc, 0x34)) !== m.u32(u32(mt + 0x18))) return;
      const floor = k => {
        const t = team(k);
        const v = m.i8(u32(t + 0x2c));
        m.w8(u32(t + 0x2c), v < 0x32 ? 0x32 : v);
      };
      if ((at(R, u32(S - 8), 0x007558c0, hc, ac) & 0xff) !== 0) floor(0x88);
      if ((at(R, u32(S - 8), 0x007558c0, ac, hc) & 0xff) !== 0) floor(0x8c);
    };
    shares();
    // the match RANDOM seeded from the seed pair (RANDOM_SEED by value)
    m.w32(u32(mt + 0x427b4), m.u32(u32(seeds + 8)));
    m.w32(u32(mt + 0x427b0), m.u32(u32(seeds + 4)));
    const V = u32(S - 0xc);
    m.w32(V, VT_SEED0);
    m.w32(V, VT_SEED);
    m.w32(u32(V + 4), m.u32(u32(mt + 0x427b0)));
    m.w32(u32(E + 0x10), V);
    m.w32(u32(V + 8), m.u32(u32(mt + 0x427b4)));
    at(R, u32(S - 0x10), 0x00982980, u32(mt + 0x427b8), VT_SEED, m.u32(u32(V + 4)), m.u32(u32(V + 8)));
    // the stadium, the officials, the squads
    const ground = u32(at(R, u32(S - 0xc), 0x00965520, m.u32(u32(mt + 0x7c)), mt, fx));
    at(R, u32(S - 8), 0x00972840, m.u32(u32(mt + 0x70)), mt);
    at(R, u32(S - 8), 0x00972840, m.u32(u32(mt + 0x74)), mt);
    at(R, u32(S - 0xc), 0x00972ac0, m.u32(u32(mt + 0x78)), mt, m.u32(u32(fx + 0x20)));
    at(R, u32(S - 0x10), 0x00964720, team(0x88), mt, tb(0x10), ground);
    at(R, u32(S - 0x10), 0x00964720, team(0x8c), mt, tb(0x18), ground);
    if (m.u8(u32(mt + 8)) === 0 && m.u8(u32(mt + 9)) === 0) {
      const g = k => m.i8(u32(m.u32(u32(team(k) + 0x444)) + 0x874));
      if (u32(g(0x8c) + g(0x88)) === 0) m.w8(u32(mt + 8), 1);              // untested
    }
    // bl: the home club's group (0074d2f0 of +0x4a8) is one of two ids
    let bl = 0;
    if (u32(at(R, u32(S - 4), 0x0074d2f0, m.u32(u32(team(0x88) + 0x4a8)))) !== 0) {
      const g = u32(at(R, u32(S - 4), 0x0074d2f0, m.u32(u32(team(0x88) + 0x4a8))));
      if ((at(R, u32(S - 4), 0x0075b9e0, g) & 0xff) !== 0) bl = 1;
    }
    const K = u32(S - 0x20);
    const kit = (kind, t, flag) => at(R, K, 0x008d4a40, mt, kind, u32(t + 0x4b8), u32(t + 0x4b4), u32(t + 0x4bc),
      tb(0x10), tb(0x18), flag) & 0xff;
    const same = () => (m.u32(u32(team(0x88) + 0x634)) === m.u32(u32(team(0x8c) + 0x634)) ? 1 : 0);
    let awayFirst;
    if (m.u8(u32(team(0x88) + 0x26)) !== 0 && bl === 0 && m.u32(u32(mt + 0x44)) !== 1) awayFirst = true;
    else awayFirst = u32(at(R, u32(S - 8), 0x008c5550, mt, 2)) !== 0 && bl === 0;
    if (awayFirst) {
      if (kit(1, team(0x8c), same()) === 0) kit(0, team(0x88), 1);
    } else if (kit(0, team(0x88), same()) === 0) {
      kit(1, team(0x8c), 1);
    }
    // the keepers and the officials (the trim to the local E-0x14)
    const L = u32(E - 0x14);
    at(R, K, 0x008d4a40, mt, 2, u32(team(0x88) + 0x4c4), u32(team(0x88) + 0x4c0), L, tb(0x10), tb(0x18), 1);
    at(R, K, 0x008d4a40, mt, 3, u32(team(0x8c) + 0x4c4), u32(team(0x8c) + 0x4c0), L, tb(0x10), tb(0x18), 1);
    at(R, K, 0x008d4a40, mt, 4, u32(mt + 0x6c0), u32(mt + 0x6c4), L, tb(0x10), tb(0x18), 1);
    const a = m.u8(u32(mt + 0xa));
    if (a === 0) return out(0);
    const b8 = m.u8(u32(mt + 8));
    if (b8 !== 0) return out(b8);
    return out(at(R, u32(S - 4), 0x008e9440, mt));                           // untested
  });

  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayMb = api;
})(this);
