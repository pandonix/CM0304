// W2-MA: the match engine on the game heap (docs/game-day.md, W2-MA).
//
// The match engine is ported and verified in src/core (match ledger
// tools/match-oracle/port-ledger.tsv), on a Mem in the original's layout
// (G3, src/core/mem.js). GameMem (game-mem.js) is a Mem with the game's
// allocator, the exe's .data and .rdata at their own addresses, so the
// engine runs on the game heap as it is: these ports call the core
// functions with R.m and the MATCH's address, and nothing is copied.
//
// What the adapter adds around a core call:
//   - the quick result's rate tables are decoded from the code
//     (quick-result.js stackTable): the code range 008fe8e0 .. 00900270 is
//     mapped into the game memory once, read-only by use (as
//     src/io/quick-run.js mapCode); it is not part of the compared state.
//   - the RANDOM logger (MATCH +0x427a8): the core reports logged draws
//     through m.hooks.randLog; set for the call to append to that MATCH's
//     log (start.js stepArrayAppend), as quick-run.js withLog.
//   - the commentary event table: the core reads it through m.eventTable
//     (events.js); here that model reads the game's own table at 00eecb9c
//     (loaded by W1-K, game-events-cfg.js) through its vftables, as the
//     original does (008eecc0: table vf +0x24, then the record's variant
//     list vf +0x24).
//   - world code the core reaches through `input` (start.js: the clubs'
//     kit colours 0074d390 / 0074d370) is called by address.
//   - the CRT rand the RANDOM constructor draws (build.js setCrtRand) is
//     the game's (GameEnv rnd, msvcr71's LCG).
//
// Ports: fn(R, ecx, ...stack arguments), registered through game-load.js
// PORTS. The core keeps its own stack locals in JS (they are not engine
// memory); the stack is not compared.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat } = B;
  // the core modules are looked up at use (a page loads them separately)
  const core = (file, name) => (node ? require('../core/' + file + '.js') : root[name]);
  const Build = () => core('build', 'CMBuild');
  const Start = () => core('start', 'CMStart');
  const Quick = () => core('quick-result', 'CMQuickResult');
  const Post = () => core('post-match', 'CMPostMatch');

  const u32 = v => v >>> 0;
  const i8 = v => (v << 24) >> 24;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  const RANDOM_LOG = 0x427a8;           // MATCH: the RANDOM logger (STEP_ARRAY), 0 when off
  const EVENTS = 0x00eecb9c;            // the commentary event table (pointer array)
  const RAND_FIRST_USE = 0x00d44420;    // byte: the CRT srand(time()) still to do

  // ---- the code range the quick result reads -------------------------------
  const CODE_LO = 0x008fe8e0, CODE_HI = 0x00900270;
  let codeBytes = null;
  function setCode(bytes) { codeBytes = bytes; }
  function code() {
    if (codeBytes) return codeBytes;
    if (!node) throw new Error('W2-MA: the code range 008fe8e0..00900270 is not set (setCode)');
    const GM = require('./game-mem.js');
    const s = GM.peSections(GM.readExe()).find(x => x.va <= CODE_LO && x.va + x.bytes.length >= CODE_HI);
    if (!s) throw new Error('cm0304.exe: code range not in a section');
    codeBytes = s.bytes.slice(CODE_LO - s.va, CODE_HI - s.va);
    return codeBytes;
  }
  function mapCode(m) {
    if (!m.segments.some(s => s.base === CODE_LO)) m.addSegment(CODE_LO, code());
  }

  // ---- the event table model (events.js m.eventTable) ----------------------
  // record i: table vf +0x24 (i); its variant list at +8 (count: the short
  // at +0x10), variant k: list vf +0x24 (k), weight the short at +0; the
  // total the int at +0x14; follow-ups: the shorts at +4 of the two sound
  // STRINGs' buffers (+0x1c, +0x28); bytes(i): the record's first 8 bytes.
  function eventTable(R) {
    const m = R.m;
    const sp = () => u32(R.sp - 0x40);
    const rec = i => u32(vat(R, sp(), EVENTS, 0x24, i));
    const strLen = p => (p !== 0 ? m.i16(u32(p + 4)) : 0);
    return {
      get(i) {
        const r = rec(i);
        return {
          get variants() { return m.i16(u32(r + 0x10)); },
          get total() { return m.i32(u32(r + 0x14)); },
          weight(k) { return m.i16(u32(vat(R, sp(), u32(r + 8), 0x24, k))); },
          get followA() { return strLen(m.u32(u32(r + 0x1c))); },
          get followB() { return strLen(m.u32(u32(r + 0x28))); },
        };
      },
      bytes(i) {
        const r = rec(i);
        const out = [];
        for (let k = 0; k < 8; k++) out.push(m.u8(u32(r + k)));
        return out;
      },
    };
  }

  // a core call on the game memory: hooks and the event table for its
  // duration
  function engine(R, mt, f) {
    const m = R.m;
    mapCode(m);
    const hooks = m.hooks, table = m.eventTable;
    const St = Start();
    m.hooks = {
      randLog: v => St.stepArrayAppend(m, m.u32(u32(mt + RANDOM_LOG)), v),
    };
    m.eventTable = eventTable(R);
    const uid = m.recordUid;
    m.recordUid = rec => R.vcall(u32(rec), 8);   // a record's number (its slot 8)
    try { return f(m); } finally { m.hooks = hooks; m.eventTable = table; m.recordUid = uid; }
  }

  // ---- world code the core asks for --------------------------------------
  // 0074d390 / 0074d370 / 0074d3b0 (thiscall on a club handle; out, k; ret
  // 8): colour word of the club's kit k (+0x1c the club record), through
  // 00752a60 / 00752a00 / 00752ac0. Returns out.
  function kitWord(R, rec, out, k, field, below, none) {
    const m = R.m;
    const c = i8(k);
    if (c < 0) { m.w32(out, m.u32(none)); return out; }
    if (c < m.i8(u32(rec + 0x48))) {
      const E = R.sp;
      const loc = u32(E - 0xc);
      vat(R, u32(E - 0x18), u32(rec + 0x40), 0x24, loc, k);
      m.w32(out, m.u32(u32(loc + field)));
      return out;
    }
    m.w32(out, m.u32(c === 0 ? below : none));
    return out;
  }
  const BLACK = 0x00d454f8, WHITE = 0x00d454fc, BLUE = 0x00d4554c;
  // 00752a60: shirt (+4); k = 0 beyond the list: blue; k < 0 or other: white
  def(0x00752a60, 2, 4, (R, ecx, out, k) => kitWord(R, ecx, out, k, 4, BLUE, WHITE));
  // 00752a00: number (+0); k = 0 beyond: white; else blue
  def(0x00752a00, 2, 4, (R, ecx, out, k) => kitWord(R, ecx, out, k, 0, WHITE, BLUE));
  // 00752ac0: trim (+8); anything outside the list: black
  def(0x00752ac0, 2, 4, (R, ecx, out, k) => kitWord(R, ecx, out, k, 8, BLACK, BLACK));
  for (const [a, b] of [[0x0074d390, 0x00752a60], [0x0074d370, 0x00752a00], [0x0074d3b0, 0x00752ac0]]) {
    def(a, 2, 4, (R, ecx, out, k) => {
      at(R, u32(R.sp - 8), b, R.m.u32(u32(ecx + 0x1c)), out, k);
      return out;
    });
  }
  // 00757e00 T_ARRAY of VDB_COLOUR_PAIR vf9 (thiscall; out, k; ret 8): the
  // 0xc-byte element k (signed byte) copied to out; out of range: an error
  // through 00981500 and zeros (untested)
  def(0x00757e00, 2, 4, (R, ecx, out, k) => {
    const m = R.m;
    const c = i8(k);
    if (c >= 0 && c < m.i8(u32(ecx + 8))) {
      const e = u32(m.u32(u32(ecx + 4)) + 0xc * c);
      m.w32(out, m.u32(e));
      m.w32(u32(out + 4), m.u32(u32(e + 4)));
      m.w32(u32(out + 8), m.u32(u32(e + 8)));
      return u32(out);
    }
    at(R, u32(R.sp - 0xc), 0x00981500, null, 1, 0x00ab6298, 0);            // untested
    m.w32(out, 0); m.w32(u32(out + 4), 0); m.w32(u32(out + 8), 0);
    return u32(out);
  });
  // 0074d330 -> 007529e0: the club's kit count, at least 2 (signed byte)
  def(0x007529e0, 0, 4, (R, ecx) => { const n = R.m.i8(u32(ecx + 0x48)); return n < 2 ? 2 : n; });
  def(0x0074d330, 0, 4, (R, ecx) => R.call(0x007529e0, R.m.u32(u32(ecx + 0x1c))));

  // the `input` of start.js / outer-setup.js: kit colours by address
  function input(R) {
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

  // ---- call-site hooks ------------------------------------------------------
  // Two original calls sit inside core functions that leave them out
  // (build.js matchCtor: load_config; start.js: the .mdt tables). Rather
  // than move them before or after the core call (which would change the
  // order of their allocations against the core's), the adapter runs them
  // at their place: the core's access that comes right before the call in
  // the original (a write of `addr`, or the read of `addr` that tests for
  // the call) runs `f` once. The override is an own method of the root
  // memory for the core call only (views the core makes inherit it); it is
  // removed when it fires and in any case when the call returns.
  function hooked(m, kind, addr, f, body) {
    const own = Object.prototype.hasOwnProperty.call(m, kind);
    const prev = m[kind];
    let armed = true;
    const off = () => { if (!armed) return; armed = false; if (own) m[kind] = prev; else delete m[kind]; };
    if (kind === 'w8') {
      m.w8 = function (a, v) { prev.call(this, a, v); if (armed && u32(a) === addr) { off(); f(); } };
    } else {
      m.u8 = function (a) { if (armed && u32(a) === addr) { off(); return f(); } return prev.call(this, a); };
    }
    try { return body(); } finally { off(); }
  }

  // ---- the .mdt tables (MATCH::start, 008e03dc) ------------------------------
  // The first MATCH::start of a session reads the engine's tables from
  // data/tables (00d2ab1e set) with six loaders (thiscall on the MATCH),
  // then clears the byte. Each opens one file through the game's streams
  // (00401110 FILE_STREAM, 008d19f0 the folder, 00981770 the name, 009750a0
  // open, FILE_TYPE 00c4298c mode 3), reads values into the exe's globals
  // (009741b0 u16, 00974210 u32) and closes (00975390). A file that does
  // not open: an error line (00981500) and nothing read (untested).
  const TABLES_PENDING = 0x00d2ab1e;
  const VT_FILE_TYPE0 = 0x00ab534c, VT_FILE_TYPE = 0x00ab60ac, VT_FILE_STREAM = 0x00ab5384;
  const VT_DATA_STREAM = 0x00ab535c, TYPE_TABLE = 0x00c4298c;

  // 008d19f0 (thiscall on the MATCH; folder; ret 4): the tables' folder:
  // 00981d00 (folder, 00eee4f8) first; then a STRING of 00c42838 (left
  // undestroyed, as the original leaves it) given to the folder's vf +0x10.
  def(0x008d19f0, 1, 1, (R, mt, folder) => {
    const E = R.sp, S = u32(E - 0x4c);
    if ((at(R, u32(S - 8), 0x00981d00, folder, 0x00eee4f8) & 0xff) === 0) return 0;   // untested
    const T = u32(S + 4);
    at(R, u32(S - 8), 0x00981770, T, 0x00c42838);
    R.m.w32(u32(E - 4), 0);
    return (vat(R, u32(S - 8), folder, 0x10, T) & 0xff) !== 0 ? 1 : 0;
  });

  // the open of a table file into FS (S: esp after the prologue, the frame
  // of 008d5e10; FOLDER S+0xc, NAME S+0x1c, FS S+0x58, SEH state E-4)
  function openTable(R, S, FOLDER, NAME, FS, name, st) {
    const m = R.m;
    at(R, u32(S - 4), 0x00981770, NAME, name);
    const ft = u32(S - 0x1c);
    m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 0); m.w32(u32(S - 0xc), 3);
    m.w32(u32(S + 0x18), ft);
    m.w32(ft, VT_FILE_TYPE0);
    m.w32(ft, VT_FILE_TYPE);
    at(R, u32(S - 0x24), 0x00401090, ft, TYPE_TABLE);
    return openAt(R, S, FS, FOLDER, NAME, ft);
  }
  // 009750a0 (thiscall on the stream; folder, name, FILE_TYPE by value
  // (0x10 bytes), mode, 0, 0): entered at S - 0x28; only the two pointer
  // arguments are stored by the call, the rest already sit in the frame
  function openAt(R, S, FS, FOLDER, NAME, ft) {
    const m = R.m, s = R.sp;
    m.w32(u32(S - 0x24), FOLDER);
    m.w32(u32(S - 0x20), NAME);
    R.sp = u32(S - 0x28);
    try { return R.call(0x009750a0, FS, FOLDER, NAME, ft, 3, 0, 0) & 0xff; } finally { R.sp = s; }
  }
  // a table loader: `read(FS, sp)` reads the values; `closeTwice`: the
  // success path closes the stream, sets the FILE_STREAM vftable and state
  // 4, and the common tail closes again (all but 008d5f70, which only sets
  // them before the common close)
  function tableLoader(R, mt, name, err, closeTwice, read) {
    const m = R.m, E = R.sp, S = u32(E - 0x4a0);
    const FOLDER = u32(S + 0xc), NAME = u32(S + 0x1c), FS = u32(S + 0x58);
    const state = v => m.w32(u32(E - 4), v);
    at(R, u32(S - 4), 0x00980d00, FOLDER);
    state(0);
    at(R, u32(S - 4), 0x00401110, FS);
    m.w8(u32(E - 4), 1);
    at(R, u32(S - 8), 0x008d19f0, mt, FOLDER);
    m.w8(u32(E - 4), 2);
    const ok = openTable(R, S, FOLDER, NAME, FS, name);
    m.w8(u32(E - 4), 1);
    m.w32(NAME, VT_FILE_TYPE0);
    if (ok === 0) {
      at(R, u32(S - 0x10), 0x00981500, null, 0, err, 0);                            // untested
      m.w32(FS, VT_FILE_STREAM);
      m.w8(u32(E - 4), 3);
    } else {
      read(FS, u32(S - 8));
      if (closeTwice) at(R, u32(S - 4), 0x00975390, FS);
      m.w32(FS, VT_FILE_STREAM);
      m.w8(u32(E - 4), 4);
    }
    at(R, u32(S - 4), 0x00975390, FS);
    m.w32(FS, VT_DATA_STREAM);
    state(0xffffffff);
    at(R, u32(S - 4), 0x0097f700, FOLDER);
  }
  // reads of `n` values of `size` bytes (2: 009741b0, 4: 00974210), one
  // every `stride` bytes from `lo`
  function reads(R, FS, sp, lo, n, size, stride) {
    const fn = size === 2 ? 0x009741b0 : 0x00974210;
    for (let i = 0, a = lo; i < n; i++, a = u32(a + stride)) at(R, sp, fn, FS, a);
  }
  // pairs: for each of `n` records of 0xc bytes from lo, the dwords at +0
  // and +4 (the loops push esi - 4 then esi, with esi = record + 4)
  function pairs(R, FS, sp, lo, n) {
    for (let i = 0, a = lo; i < n; i++, a = u32(a + 0xc)) {
      at(R, sp, 0x00974210, FS, a);
      at(R, sp, 0x00974210, FS, u32(a + 4));
    }
  }
  // 008d5e10 setup_angle_table: 300 x 400 u16 at 00dc4588
  def(0x008d5e10, 0, 0, (R, mt) => tableLoader(R, mt, 0x00c42994, 0x00c4295c, true,
    (FS, sp) => reads(R, FS, sp, 0x00dc4588, 300 * 400, 2, 2)));
  // 008d5f70 distance_lookup_table: 300 x 400 u32 at 00dfef08
  def(0x008d5f70, 0, 0, (R, mt) => tableLoader(R, mt, 0x00c429dc, 0x00c429a8, false,
    (FS, sp) => reads(R, FS, sp, 0x00dfef08, 300 * 400, 4, 4)));
  // 008d6490 ball_at_feet_offsets: 360 x 5 records of 0xc from 00dbf120
  def(0x008d6490, 0, 0, (R, mt) => tableLoader(R, mt, 0x00c42af4, 0x00c42ac0, true,
    (FS, sp) => pairs(R, FS, sp, 0x00dbf120, 360 * 5)));
  // 008d6600 distance_angle_table: 360 x 100 records of 0xc from 00d55998
  def(0x008d6600, 0, 0, (R, mt) => tableLoader(R, mt, 0x00c42b40, 0x00c42b0c, true,
    (FS, sp) => pairs(R, FS, sp, 0x00d55998, 360 * 100)));
  // 008d6770 si_sqrt_table: u32 from 00e74d48 up to 00ea5a88 (one pushed
  // register less: the same absolute frame)
  def(0x008d6770, 0, 0, (R, mt) => tableLoader(R, mt, 0x00c42b84, 0x00c42b58, true,
    (FS, sp) => reads(R, FS, sp, 0x00e74d48, (0x00ea5a88 - 0x00e74d48) / 4, 4, 4)));

  // 008d60c0 load_direction_speed_tables: three files at once (three
  // FILE_STREAMs: A at S+0x5c, B at S+0x8d4, C at S+0x498; S = E - 0xd1c).
  // Per angle (360, k = 8 x angle): two u32 of B into 00eebf90 + k and
  // +4, two of C into 00e74208 + k and +4, then 40 records of five u32 of
  // A (+0x10, +0, +4, +8, +0xc) from 00ea5a90 on.
  def(0x008d60c0, 0, 0, (R, mt) => {
    const m = R.m, E = R.sp, S = u32(E - 0xd1c);
    const FOLDER = u32(S + 0x14), NAME = u32(S + 0x20);
    const A = u32(S + 0x5c), Bs = u32(S + 0x8d4), C = u32(S + 0x498);
    const st = v => m.w8(u32(E - 4), v);
    at(R, u32(S - 4), 0x00980d00, FOLDER);
    m.w32(u32(E - 4), 0);
    at(R, u32(S - 4), 0x00401110, A); st(1);
    at(R, u32(S - 4), 0x00401110, Bs); st(2);
    at(R, u32(S - 4), 0x00401110, C); st(3);
    at(R, u32(S - 8), 0x008d19f0, mt, FOLDER);
    // the opens (FILE_TYPE at S - 0x1c, built as openTable does, with the
    // frame 8 bytes higher: FOLDER S+0x14, NAME S+0x20)
    const open = (fs, name, state) => {
      at(R, u32(S - 4), 0x00981770, NAME, name);
      const ft = u32(S - 0x1c);
      m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 0); m.w32(u32(S - 0xc), 3);
      m.w32(u32(S + 0x10), ft);
      m.w32(ft, VT_FILE_TYPE0);
      m.w32(ft, VT_FILE_TYPE);
      st(state);
      at(R, u32(S - 0x24), 0x00401090, ft, TYPE_TABLE);
      const ok = openAt(R, S, fs, FOLDER, NAME, ft);
      st(3);
      return ok;
    };
    const tail = () => {
      at(R, u32(S - 4), 0x00975390, A);
      m.w32(A, VT_DATA_STREAM);
      m.w32(u32(E - 4), 0xffffffff);
      at(R, u32(S - 4), 0x0097f700, FOLDER);
    };
    const closeBC = (s1, s2, s3) => {
      m.w32(C, VT_FILE_STREAM); st(s1);
      at(R, u32(S - 4), 0x00975390, C);
      m.w32(C, VT_DATA_STREAM);
      m.w32(Bs, VT_FILE_STREAM); st(s2);
      at(R, u32(S - 4), 0x00975390, Bs);
      m.w32(Bs, VT_DATA_STREAM);
      m.w32(A, VT_FILE_STREAM); st(s3);
    };
    if (open(A, 0x00c42aac, 4) === 0) {
      at(R, u32(S - 0x10), 0x00981500, null, 0, 0x00c42a7c, 0);                   // untested
      closeBC(5, 6, 7);
      tail();
      return;
    }
    const failBC = msg => {
      at(R, u32(S - 0x10), 0x00981500, null, 0, msg, 0);                           // untested
      st(2); at(R, u32(S - 4), 0x00401170, C);
      st(1); at(R, u32(S - 4), 0x00401170, Bs);
      st(0); at(R, u32(S - 4), 0x00401170, A);
      m.w32(u32(E - 4), 0xffffffff);
      at(R, u32(S - 4), 0x0097f700, FOLDER);
    };
    if (open(Bs, 0x00c42a6c, 8) === 0) { failBC(0x00c42a40); return; }
    const okC = open(C, 0x00c42a28, 9);
    m.w32(NAME, VT_FILE_TYPE0);
    if (okC === 0) { failBC(0x00c429f4); return; }
    const sp = u32(S - 8);
    for (let k = 0, a = 0x00ea5a90; k < 360 * 8; k += 8) {
      at(R, sp, 0x00974210, Bs, u32(0x00eebf90 + k));
      at(R, sp, 0x00974210, Bs, u32(0x00eebf94 + k));
      at(R, sp, 0x00974210, C, u32(0x00e74208 + k));
      at(R, sp, 0x00974210, C, u32(0x00e7420c + k));
      for (let j = 0; j < 40; j++, a = u32(a + 0x14)) {
        for (const o of [0x10, 0, 4, 8, 0xc]) at(R, sp, 0x00974210, A, u32(a + o));
      }
    }
    at(R, u32(S - 4), 0x00975390, A);
    at(R, u32(S - 4), 0x00975390, C);
    at(R, u32(S - 4), 0x00975390, Bs);
    closeBC(0xa, 0xb, 0xc);
    tail();
  });

  // the six loaders in 008e01d0's order, then the byte cleared
  function loadTables(R, mt) {
    for (const a of [0x008d5e10, 0x008d5f70, 0x008d6490, 0x008d60c0, 0x008d6600, 0x008d6770]) {
      at(R, u32(R.sp - 0x38), a, mt);       // 008e01d0 entry esp - 0x38
    }
    R.m.w8(TABLES_PENDING, 0);
  }

  // ---- the engine entry points ------------------------------------------
  // 008e9170 MATCH::MATCH(flag) (thiscall; ret 4): build.js matchCtor. Its
  // RANDOMs draw the game's CRT rand.
  def(0x008e9170, 1, 4, (R, mt, flag) => {
    const m = R.m;
    if (m.u8(RAND_FIRST_USE) !== 0) throw new Error('W2-MA: RANDOM constructor would srand(time()) (not ported)');
    const Bd = Build();
    Bd.setCrtRand(() => R.env.rnd());
    const E = R.sp;
    // MATCH_EVENT_HANDLER::MATCH_EVENT_HANDLER (008f1380, at 008e9205) calls
    // load_config (008ef950) right after its byte +0x3a982 = 1, which
    // build.js leaves out: run there (hooked), entered where the original
    // enters it (E - 0x40); a failed load logs (00981500).
    const config = () => {
      const ok = u32(at(R, u32(E - 0x40), 0x008ef950, null)) & 0xff;
      if (ok === 0) at(R, u32(E - 0x4c), 0x00981500, null, 0, 0x00c435d0, 0);   // untested
    };
    try {
      hooked(m, 'w8', u32(mt + 0x5eec + 0x3a982), config, () => Bd.matchCtor(m, u32(mt), flag & 0xff));
    } finally { Bd.setCrtRand(() => 0); }
    return u32(mt);
  });

  // eax as 0097acb0 (the STRING destructor) leaves it, from the text
  // node's count before the call: 0xffff (never released) as read; else
  // the count less one (32 bits) unless that is 0 in its low word, when
  // 0047f480 releases the node and returns it
  function stringDtorEax(rc, n) {
    if (rc >= 0xffff) return rc;
    const v = u32(rc - 1);
    return (v & 0xffff) !== 0 ? v : u32(n);
  }
  // the eax MATCH::start returns: that of its last call, the destructor of
  // its last debug STRING (008e0ee6). start.js keeps the STRING in a frame
  // of its own and returns nothing, so the adapter watches the destroys
  // (string-pool.js destroy, looked up by start.js at each use) for the
  // call and keeps the last one's node and count.
  function lastStringDtor(f) {
    const SP = core('string-pool', 'CMStringPool');
    const destroy = SP.destroy;
    let eax = 0;
    SP.destroy = (mm, s) => {
      const n = mm.u32(u32(s + 4));
      const rc = mm.u16(n);
      destroy(mm, s);
      eax = stringDtorEax(rc, n);
    };
    try { f(); } finally { SP.destroy = destroy; }
    return eax;
  }

  // What MATCH::start leaves on the dead stack that is read later: the two
  // kick-off set-ups (009640e0; the home team, then the away team) are
  // entered at S - 0x3c and keep the caller's registers below a frame of
  // 0x3e4 bytes: ebx (0 since 008e01ef), ebp (-1 since 008e0693), esi (the
  // MATCH); their last call (004014b0) returns to 009643c7. A frame of the
  // same depth reads the ebp slot unset (0088f710's cup record, copied to the
  // heap by 008176b0: day 253 of 2003).
  function kickoffFrame(R, S, mt) {
    const m = R.m, E = u32(S - 0x3c);
    m.w32(u32(E - 0x3f4), 0);
    m.w32(u32(E - 0x3f8), 0xffffffff);
    m.w32(u32(E - 0x3fc), mt);
    m.w32(u32(E - 0x400), 0x009643c7);
  }

  // 008e01d0 MATCH::start(a, b) (thiscall; ret 8): start.js start
  def(0x008e01d0, 2, 4, (R, mt, a, b) => { const eax = startMatch(R, mt, a, b); kickoffFrame(R, R.sp, u32(mt)); return eax; });
  const startMatch = (R, mt, a, b) => engine(R, u32(mt), m => lastStringDtor(() => {
    const run = () => Start().start(m, u32(mt), a, b, input(R));
    if (m.u8(TABLES_PENDING) === 0) return run();
    // the first start of a session: the loaders at the test (008e03dc)
    return hooked(m, 'u8', TABLES_PENDING, () => { loadTables(R, u32(mt)); return 0; }, run);
  }));

  // 008ddcf0 the quick driver (thiscall; no arguments): quick-result.js
  def(0x008ddcf0, 0, 0, (R, mt) => {
    engine(R, u32(mt), m => Quick().quickDriver(m, u32(mt)));
  });

  // 008ddb30 MATCH::after_match (thiscall): post-match.js afterMatch
  def(0x008ddb30, 0, 0, (R, mt) => {
    engine(R, u32(mt), m => Post().afterMatch(m, u32(mt)));
  });

  const api = { PORTS: P, SPEC, setCode, eventTable, stringDtorEax, engine };
  if (node && module.exports) module.exports = api;
  else root.CMGameDayMa = api;
})(this);
