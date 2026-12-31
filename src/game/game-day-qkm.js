// W2-QKM: the computer picks the line-up of a match nobody watches, and
// what the day's steps reach after it (docs/game-day.md, section 51):
//  - 0096f380 (the manager's squad, tactics and flags), 00907210 and
//    00428660 (a MATCH_PLAYER filled from a person and his season's
//    figures), and their small functions
//  - 0096af40 (the mentality) and 00968f30 (the tactics): the match
//    engine's own versions (src/core/mentality.js, load-tactics.js) on the
//    game memory, as game-day-ma.js runs the rest of the engine
//
// Conventions as in game-day-sm1.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call (`at` / `vat`) with the callee-saved registers the
// original holds then (R.regs). x87 runs at 53-bit precision (JS doubles);
// constants are read from .rdata by address. Branches the recorded calls
// do not take are marked untested (h(...) labels: the block's address).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, withRegs, saveReg } = B;

  const u32 = v => v >>> 0;
  const i32 = v => v | 0;
  const i16 = v => (v << 16) >> 16;
  const i8 = v => (v << 24) >> 24;
  const lo = (r, b) => u32((r & ~0xff) | (b & 0xff));
  const lo16 = (r, w) => u32((r & ~0xffff) | (w & 0xffff));
  // signed division toward zero (idiv, and the multiply-and-shift forms)
  const div = (a, n) => Math.trunc((a | 0) / n) | 0;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ args, ret }, extra || {});
  }

  // __RTDynamicCast (00a40114) and the functions that do nothing but cast:
  // what the cast leaves below its entry (7c35a28f and 7c34230b in
  // msvcr71.dll): its SEH record, its esp, what it found, the whole object.
  // Later frames copy some of it with bytes they never set (0060ae40: the
  // byte +0x1d of its message)
  const TEB = 0x0efe0000;
  const CASTS = new Set([0x00722010, 0x00722050, 0x00722090, 0x007220b0, 0x007220d0, 0x00722110, 0x00722130]);
  function cast(R, t, x, got) {
    const m = R.m;
    if (x === 0 || !m.segments.some(g => g.base === TEB)) return;
    m.w32(u32(t - 8), NONE);
    m.w32(u32(t - 0xc), 0x7c380f78);
    m.w32(u32(t - 0x10), 0x7c34240d);
    m.w32(u32(t - 0x14), m.u32(TEB));
    m.w32(u32(t - 0x1c), u32(t - 0x54));
    m.w32(u32(t - 0x24), got);
  }
  const C = (R, sp, regs, addr, ecx, ...args) => {
    const v = withRegs(R, regs, () => at(R, u32(sp), addr, ecx, ...args));
    if (CASTS.has(addr)) cast(R, u32(sp - 0x18), u32(ecx), u32(v));
    return v;
  };
  const V = (R, sp, regs, obj, slot, ...args) => withRegs(R, regs, () => vat(R, u32(sp), u32(obj), slot, ...args));
  // the virtual base of x at the k-th entry of its table: x + 4 + [[x+4] + k]
  const vb = (m, x, k) => u32(x + 4 + m.u32(u32(m.u32(u32(x + 4)) + k)));

  // the branches taken (labels; read by src/test/game-day-qkm.test.js)
  const HIT = new Set();
  const h = k => { HIT.add(k); };
  const hx = a => '0x' + (a >>> 0).toString(16).padStart(8, '0');
  // code nobody ported (a branch no recorded step takes)
  const no = a => { throw new Error(hx(a) + ' not ported'); };

  const eaxIn = R => (R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? u32(R.regs.eax) : 0);

  // One port's calls: o.esp is where the original's stack pointer is before
  // the pushes; r the registers it holds; r.eax is kept up to date. A / X:
  // a call by address / by vtable slot. push / pop: arguments pushed before
  // another call is made for a later one.
  function caller(R, esp, r) {
    const m = R.m;
    const o = { r, esp };
    o.A = (addr, ecx, ...a) => (r.eax = u32(C(R, o.esp - 4 - 4 * a.length, r, addr, ecx, ...a)));
    o.X = (obj, slot, ...a) => (r.eax = u32(V(R, o.esp - 4 - 4 * a.length, r, obj, slot, ...a)));
    o.a = (...x) => o.A(...x) & 0xff;
    o.x = (...x) => o.X(...x) & 0xff;
    // _ftol called from here, returning to ra
    o.ftol = (ra, x) => withRegs(R, r, () => ftolAt(R, o.esp, ra, x));
    // the return address of the next call (n stack arguments) kept in its
    // slot, where later code copies it with a field of its own it never set
    o.ra = (ra, n) => m.w32(u32(o.esp - 4 - 4 * n), ra);
    // f run with the arguments a (first argument first) already pushed
    o.under = (a, f) => {
      o.esp = u32(o.esp - 4 * a.length);
      a.forEach((v, i) => { if (v !== undefined) m.w32(u32(o.esp + 4 * i), v); });
      try { return f(); } finally { o.esp = u32(o.esp + 4 * a.length); }
    };
    return o;
  }
  const regs = (R, v) => {
    const r0 = R.regs || {};
    return Object.assign({ eax: eaxIn(R), ebx: r0.ebx, ebp: r0.ebp, esi: r0.esi, edi: r0.edi }, v);
  };

  // the exception record at E-4 .. E-0xc (fs:[0] while a TEB is there)
  function seh(R, E, handler) {
    const m = R.m;
    m.w32(u32(E - 4), 0xffffffff);
    m.w32(u32(E - 8), handler);
    if (!m.segments.some(g => g.base === TEB)) return () => {};
    m.w32(u32(E - 0xc), m.u32(TEB));
    m.w32(TEB, u32(E - 0xc));
    return () => m.w32(TEB, m.u32(u32(E - 0xc)));
  }

  const dv = new DataView(new ArrayBuffer(8));
  function f64(m, a) {
    dv.setUint32(0, m.u32(u32(a)), true);
    dv.setUint32(4, m.u32(u32(a + 4)), true);
    return dv.getFloat64(0, true);
  }
  function f32(m, a) {
    dv.setUint32(0, m.u32(u32(a)), true);
    return dv.getFloat32(0, true);
  }
  function wf32(m, a, x) {
    dv.setFloat32(0, x, true);
    m.w32(u32(a), dv.getUint32(0, true));
  }
  function w64(m, a, x) {
    dv.setFloat64(0, x, true);
    m.w32(u32(a), dv.getUint32(0, true));
    m.w32(u32(a + 4), dv.getUint32(4, true));
  }
  // _ftol (00a40030): toward zero, the low dword of the 64-bit integer
  function ftol(x) {
    if (!Number.isFinite(x) || Math.abs(x) >= 9223372036854775808) return 0;
    const t = Math.trunc(x);
    if (Math.abs(t) < 2147483648) return t | 0;
    return Number(BigInt.asIntN(32, BigInt(t)));
  }
  // the same called at esp, returning to ra: the return address and
  // _ftol's saved ebp stay below esp
  function ftolAt(R, esp, ra, x) {
    return B.ftolAt(R, u32(esp), ra, x);
  }

  // the core modules are looked up at use (a page loads them separately)
  const core = (file, name) => (node ? require('../core/' + file + '.js') : root[name]);
  const NEW = 0x009740c0, FREE = 0x00a3ff52, HEAP = 0x00eecc70, CALLOC = 0x00a401f6, PART = 0x009824d0;
  const DATE_VT = 0x00ab53bc, STR0 = 0x00ab53f8, NONE = 0xffffffff;
  const save = (R, a, ...names) => names.forEach((n, i) => saveReg(R, u32(a - 4 - 4 * i), n));

  // ---- the squad --------------------------------------------------------------

  const div100 = v => div(v, 100);
  // the dates of a match by its day (995c20) and the clubs' world functions
  const DAYS_TO = 0x00995c20, SAME = 0x00401200, FIX = 0x00428140, CLUB = 0x0074d2e0, NEXT = 0x0074f520;
  const PLAYER = 0x00722050, STAFF = 0x00722090, REC = 0x007220b0, HOLDER = 0x0074f5b0, HAS = 0x0074ecf0;

  // 0096f380 (thiscall on the MATCH_MANAGER): the squad of his side: who may
  // play (the team's list, then its second teams', then the players of the
  // club's other list), how much the match matters against the next one
  // (+0xd4c: 0 .. 2 leave some of the best out, 3 nobody), the flags
  // +0x808 for the choice, the tactics (00968f30), the choice itself
  // (00727600), the captain (+0xd34) and a MATCH_PLAYER for each place
  // (00907210).
  // Frame: ebp at E-4, then 8-byte aligned (A); SEH at A-4 .. A-0xc, ebx,
  // ebp, esi, edi, body esp S = A-0x1e8. Locals S+: 0x14 the team, 0x18 +3
  // a byte (a match to win), 0x1c how many can play, 0x20 a counter, 0x24
  // the fixture, 0x28 the list, 0x2c the opponents, 0x32 a flag of vf 0x74,
  // 0x33 a byte (one of the other list taken), 0x38 the fixtures, 0x3c what
  // the match is worth, 0x40 the next match, 0x44 those who can play, 0x48
  // .. dates, 0x64 the places to leave out, 0x68 the rating, 0x6c the ones
  // chosen, 0xa8 the places' positions, 0x110 the ones left out.
  def(0x0096f380, 0, 'u32', (R, g) => {
    const m = R.m, E = R.sp;
    g = u32(g);
    saveReg(R, u32(E - 4), 'ebp');
    const A = u32(E - 4) & ~7, S = u32(A - 0x1e8);
    const done = seh(R, u32(A), 0x00a87f73);
    save(R, S + 0x10, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: u32(E - 4), esi: g });
    const c = caller(R, S, r);
    const L = x => u32(S + x);
    const d = x => m.u32(L(x)), wd = (x, v) => m.w32(L(x), u32(v)), wb = (x, v) => m.w8(L(x), v), b = x => m.u8(L(x));
    const w = x => m.i16(L(x)), ww = (x, v) => m.w16(L(x), v & 0xffff);
    const G = o => m.u32(u32(g + o)), wG = (o, v) => m.w32(u32(g + o), u32(v));
    const mt = () => G(0x68), own = () => G(0x6c), opp = () => G(0x70);
    const D = (p, o) => m.u32(u32(p + o)), Y = (p, o) => m.u8(u32(p + o)), W = (p, o) => m.i16(u32(p + o)), I = (p, o) => m.i8(u32(p + o));
    const state = v => m.w8(u32(A - 4), v);
    const day = (k, out) => c.A(DAYS_TO, u32(mt() + 0xc), L(out), k);
    const pb = x => vb(m, x, 4);
    const flags = (or, xor) => wG(0x808, (G(0x808) | or) ^ (xor || 0));
    try {
      c.A(0x0097ac30, L(0x78));
      wd(0x78, STR0);
      wd(0x14, D(own(), 0x4a8));
      m.w32(u32(A - 4), 0);
      wd(0x24, D(mt(), 0x90) + 4);
      wd(0x2c, own() === D(mt(), 0x88) ? D(d(0x24), 0x18) : D(d(0x24), 0x10));
      r.edi = D(mt(), 0x88);
      r.ebx = 0;
      wd(0x38, c.A(0x00428120, mt()));
      const alloc = () => c.A(0x005df5a0, HEAP, u32(I(own(), 0x564) << 2), 1);
      wd(0x64, 0);
      wd(0x44, alloc());
      wd(0x6c, alloc());
      wd(0x98, alloc());
      wd(0x28, 0); wd(0x74, 0); wd(0x8c, 0);
      let x = day(1, 0x48);
      r.ebp = DATE_VT;
      wd(0x84, DATE_VT); ww(0x88, W(x, 4)); ww(0x8a, W(x, 6));
      state(1);
      wd(0x48, DATE_VT);
      x = day(7, 0x9c);
      wd(0x90, DATE_VT); ww(0x94, W(x, 4)); ww(0x96, W(x, 6));
      r.edi = 0x76c;
      wd(0x54, DATE_VT); ww(0x5a, 0x76c); ww(0x58, 0);
      state(3);
      x = day(2, 0x48);
      wd(0x9c, DATE_VT); ww(0xa0, W(x, 4)); ww(0xa2, W(x, 6));
      wd(0x5c, DATE_VT); ww(0x62, 0x76c); ww(0x60, 0);
      state(5);
      wd(0x40, 0);
      wb(0x32, 0);
      wd(0x3c, 0);
      wd(0x68, 0);
      wb(0x33, 0);
      const team = d(0x14), foe = d(0x2c), fix = d(0x24);
      const clubOf = t => (D(t, 0x1c) !== 0 && c.x(D(t, 0x1c), 0x18) !== 0 ? D(t, 0x1c) : 0);
      wd(0x70, clubOf(team));
      r.edi = team;
      r.ebp = foe;
      wd(0x34, clubOf(foe));
      m.w8(u32(own() + 0x630), Y(team, 0x24) === 1 ? 1 : 0);
      c.A(0x0096af40, g);
      // a human picks his own: what he has put in his tactics (0096f5cf)
      const picked = () => {
        h('human');
        wG(0x808, Y(team, 0x24) === 1 ? 0x8000208c : 0x8004208a);
        const luck = c.A(0x008c6910, g, 0xfffff060, 0x7d0) | 0;
        m.w32(0x00dbf11c, luck);
        const rd = Y(fix, 0x4f), others = () => { if (Y(team, 0x24) !== 1) flags(0x10000); };
        if (Y(mt(), 0x3d) !== 0 && D(team, 0x20) !== 0) { h('f610'); flags(0x20100); }   // untested
        else if ((rd === 1 || rd === 8) && ((W(team, 0x48) - W(foe, 0x48)) | 0) > luck) { h('f6c9'); flags(0x100); }   // untested
        else {
          const his = W(foe, 0x48), mine = r.ebp = W(team, 0x48);
          c.esp = u32(S - 4);
          ww(0x34, his);
          c.esp = S;
          const least = (c.A(0x008c68e0, g, 0xbb8) | 0) + 0xbb8;
          if (mine - his > least) { h('f676'); flags(0x100); others(); }    // untested
          else if (G(0xd4c) === 3 && (D(fix, 4) === 0 || Y(own(), 0x418) !== 0)) { h('f6b6'); others(); }   // untested
          else { h('f6c9b'); flags(0x100); }
        }
        if ((D(mt(), 0x44) === 3 && Y(own(), 0x630) === 0) || Y(mt(), 0x3d) !== 0 || Y(own(), 0x418) === 0) {
          h('f704');
          wG(0x808, ((G(0x808) | 0x8000000) ^ 0x10000) | 0x20000000);
        }
        const list = r.ebp = d(0x44);
        c.A(0x00428240, g, team, Y(own(), 0x564), list, u32(g + 0x80c), u32(g + 0x83a));
        c.A(0x00967fc0, g, list, fix, 0, d(0x6c), 0, 0, I(own(), 0x564), 0);
        // the captain he named
        const id = G(0xd1c) | 0, all = m.u32(m.u32(0x00d54efc));
        wG(0xd34, 0);
        const o = id > -1 && id < (D(all, 8) | 0) ? c.X(all, 0x24, id) : 0;
        if (o !== 0) wG(0xd34, c.A(PLAYER, o));
        wG(0x7e8, G(0xd34) !== 0 ? c.X(pb(G(0xd34)), 8) : NONE);
        const now = c.A(0x00401870, g);
        r.ebx = d(0x6c);
        wG(0x7f8, now);
        wG(0x7ec, NONE); wG(0x7f0, NONE); wG(0x7f4, NONE);
      };
      const chosen = () => {

        // -- who may play
        wd(0x28, c.A(0x005df5a0, HEAP, u32(W(team, 0x64) << 2), 1));
        wd(0x1c, 0);
        const HERE = () => D(team, 0x1c) === D(foe, 0x1c);         // the opponents are of the same club
        const OUT = u32(L(0x44)), LIST = () => d(0x28);
        // is he one of the other side's (23 places)?
        const taken = who => {
          for (let i = 0; i < 0x17; i++) {
            r.ebx = i;
            if (D(D(opp(), 0x44c + 4 * i), 0x788) === who()) return true;
          }
          return false;
        };
        const add = v => {
          m.w32(u32(LIST() + 4 * w(0x1c)), v);
          wd(0x1c, d(0x1c) + 1);
        };
        const vbOr0 = v => (v !== 0 ? pb(v) : 0);
        r.ebp = 0;
        for (let i = 0; i < W(team, 0x64); i++) {
          r.ebp = i;
          r.edi = u32(team + 0x5c);
          const get = () => c.X(u32(team + 0x5c), 0x24, i);
          if (HERE() && own() === D(mt(), 0x8c)) {
            h('f84e');                                             // untested
            if (taken(() => vbOr0(get()))) continue;
          }
          const v = get();
          r.ebx = LIST();
          add(v);
        }
        r.ebx = team;
        const club = () => c.A(CLUB, team);
        if (club() !== 0 && c.a(0x00754430, club()) === 0 && c.x(club(), 0x1c) === 0) {
          let t2 = c.A(NEXT, team);
          r.edi = t2;
          wd(0x20, t2);
          while (t2 !== 0) {
            h('f900');
            if (Y(team, 0x24) === 1 && w(0x1c) >= 0xe) { h('f90c'); break; }
            const day0 = u32(mt() + 0xc);
            const plays = c.A(FIX, null, d(0x38), day0, day0, t2);
            if (plays !== 0 && (!HERE() || (D(foe, 0x20) | 0) < (D(team, 0x20) | 0))) {
              h('f93d');
              t2 = c.A(NEXT, t2);
              wd(0x20, t2);
              r.edi = t2;
              continue;
            }
            h('f94f');
            wd(0x28, c.A(0x00401050, HEAP, LIST(), u32((W(t2, 0x64) + w(0x1c)) << 2)));
            for (let i = 0; i < W(d(0x20), 0x64); i++) {
              r.ebp = i;
              const list = u32(d(0x20) + 0x5c);
              const get = () => c.X(list, 0x24, i);
              if (HERE() && (D(foe, 0x20) | 0) <= (D(team, 0x20) | 0)) {
                h('f998');                                         // untested
                if (own() !== D(mt(), 0x8c)) continue;
                r.edi = list;
                if (taken(() => vbOr0(get()))) continue;
              }
              const v = get();
              r.edi = LIST();
              add(v);
            }
            t2 = c.A(NEXT, d(0x20));
            r.ebx = team;
            wd(0x20, t2);
            r.edi = t2;
          }
        }
        // the club's first list +0x58: who may be taken from there
        const other = () => { const t = club(); return I(t, 0x60) > 0 ? c.X(u32(t + 0x58), 0x24, 0) : 0; };
        const lists = () => {
          if (D(mt(), 0x18) === 0 || Y(team, 0x24) !== 0 || D(team, 0x20) === 0) return false;
          const t = club();
          if (I(t, 0x60) <= 0 || c.X(u32(t + 0x58), 0x24, 0) === 0) return false;
          const o = other();
          return c.a(HAS, o, 0) === 0 || HERE();
        };
        if (lists()) {
          h('fab9');
          wd(0x20, 0);
          const fits = v => c.x(v, 0x74, team, u32(fix + 0x24), fix, L(0x32), 0) !== 0;
          // has the club no match by the date at S+0x5c?
          const free = () => {
            r.edi = mt();
            const k = c.A(0x004027d0, c.under([0], club), 0);
            return c.A(FIX, null, d(0x38), u32(r.edi + 0xc), L(0x5c), k) === 0;
          };
          const one = i => u32(c.X(u32(other() + 0x5c), 0x24, i));
          const put = v => {
            r.edi = u32(w(0x1c) << 2);
            const p = c.A(0x00401050, HEAP, LIST(), u32(r.edi + 4));
            m.w32(u32(r.edi + p), v);
            wd(0x28, p);
            wd(0x1c, d(0x1c) + 1);
          };
          for (;;) {
            if (w(0x20) >= W(other(), 0x64)) break;
            const v = one(d(0x20));
            r.ebp = v;
            const next = () => wd(0x20, d(0x20) + 1);
            if (v === 0 || c.A(PLAYER, pb(v)) === 0) { next(); continue; }
            if (HERE() && own() === D(mt(), 0x8c) && i8(c.A(0x004fd760, null, team)) < 2) {
              h('fb68');                                           // untested
              const x4 = day(4, 0x48);
              ww(0x62, W(x4, 6));
              ww(0x60, W(x4, 4));
              wd(0x48, DATE_VT);
              wb(0x1b, 0);
              if (fits(v)) wb(0x1b, free() ? 1 : 0);
              if (b(0x1b) === 0 || taken(() => vbOr0(one(d(0x20))))) { r.ebx = team; next(); continue; }
              r.ebx = team;
              put(v);
            } else {
              h('fc74');
              if (i16(c.X(v, 0x164, 1)) >= 0x5f || i16(c.A(0x0076a4a0, c.A(PLAYER, pb(v)))) <= 3 || !fits(v)) { next(); continue; }
              const far = i16(c.X(v, 0x164, 1)) >= 0x55;
              h(far ? 'fcfb' : 'fcdf');
              ww(0x62, w(far ? 0x8a : 0xa2));
              ww(0x60, w(far ? 0x88 : 0xa0));
              if (!free()) { h('fd6d'); next(); continue; }
              h('fd42');
              r.edi = u32(w(0x1c) << 2);
              const p = c.A(0x00401050, HEAP, LIST(), u32(r.edi + 4));
              wb(0x33, 1);
              m.w32(u32(r.edi + p), v);
              wd(0x28, p);
              wd(0x1c, d(0x1c) + 1);
            }
            next();
          }
        }

        // -- what each is worth, and those who can play
        r.ebp = d(0x1c);
        wG(0xd4c, 3);
        for (let i = 0; i < w(0x1c); i++) {
          r.ebx = i;
          if (G(0x788) === 0) break;
          const at0 = u32(LIST() + 4 * i);
          r.edi = at0;
          const p = m.u32(at0);
          if (p === 0 || c.A(PLAYER, pb(p)) === 0) continue;
          const v = c.A(0x00729ab0, m.u32(at0), team, G(0x788));
          r.edi = m.u32(at0);
          r.ebp = v;
          const q = c.A(PLAYER, pb(m.u32(at0)));
          m.w32(u32(q + 0x24), v);
          r.ebp = d(0x1c);
        }
        const calloc = () => {
          const n = u32(w(0x1c) << 2);
          r.edi = n;
          const p = c.A(CALLOC, null, n, 1);
          if (p === 0 && n !== 0) no(0x00973fe0);                  // out of memory
          return p;
        };
        const can = calloc();
        r.ebx = can;
        m.w32(OUT, can);
        wd(0x74, can);
        const fit = c.A(0x00967fc0, g, LIST(), fix, 0, can, 0, 0, d(0x1c), L(0x68));
        const mark = d(0x68) | 0;
        r.edi = u32(mark);
        wd(0x1c, fit);
        const rep = t => W(t, 0x24);
        if (Y(mt(), 0x3d) === 0) {
          const n = i16(fit), gap = G(0x89c) | 0;
          let k = 3;
          if (D(mt(), 0x44) === 3) {
            h('fe67');
            if (n > 0x1e && gap >= 5) k = 1;                       // untested
            else if (n > 0x16) {
              const a = rep(own());
              r.ebp = u32(a - rep(opp()));
              k = (r.ebp | 0) > -0xbb8 || a > 0x1388 ? 2 : 3;
            }
          } else {
            h('fea9');
            if (n > 0x1e && gap > 0xa && mark > 0x78) k = 1;
            else if (n > 0x19 && gap > 5 && mark > 0x4b) k = 2;
          }
          wG(0xd4c, k);
        }
        wb(0x1b, 0);
        c.A(0x009670c0, g, can, d(0x1c));

        // -- this match against the next one
        if (d(0x38) !== 0 && Y(mt(), 0x3d) === 0 && !HERE() && W(team, 0x48) >= 0x1770 && D(fix, 4) !== 0 && Y(team, 0x24) !== 1 && mark > 0x64) {
          wd(0x40, c.A(FIX, null, d(0x38), L(0x84), L(0x90), team));
          if (d(0x40) !== 0) worth();
        }
        // the competition's standing (its reserve one's: that of the main one)
        function standing(f, other1) {
          let o;
          if (c.X(D(f, 4), 8) === 0x13db96) { h('ffa1'); o = c.A(0x00404230, m.u32(0x00d54ee0), 0x13db94); }   // untested
          else o = D(f, 4);
          const a = Math.imul(W(o, 0x60), 0x14d);
          if (other1) wd(0x34, a);
          return a;
        }
        // the club does badly in a league that counts: what that adds
        function trouble(f, t) {
          if (D(f, 4) === 0 || c.x(D(f, 4), 0x1c, 1) === 0 || c.x(D(f, 4), 0x30) === 0 || I(c.A(CLUB, t), 0x110) >= 0) return 0;
          h('0141');                                               // untested
          const x1 = I(c.A(CLUB, t), 0x110);
          r.ebx = lo(r.ebx, x1);
          const x2 = I(c.A(CLUB, t), 0x110);
          return Math.imul(Math.imul(x2, x1), 0x64);
        }
        function worth() {
          h('ff8e');
          r.ebx = fix;
          const usual = c.X(D(fix, 4), 8) !== 0x13db96;
          let v = standing2(fix, usual);
          const k = Y(own(), 0x26) !== 0 ? 0x64 : 0x78;
          v = div100(Math.imul(k, v));
          r.edi = u32(v);
          wd(0x3c, v);
          const derby = d(0x34);
          if (c.a(0x007558c0, derby, d(0x70)) !== 0) {
            h('0052');
            wb(0x1b, 1);
            v = div100(Math.imul(v, 0xaf));
            r.edi = u32(v);
            wd(0x3c, v);
          } else if (c.a(0x0074ecc0, foe, team) !== 0) {
            h('0071');
            v = div100(Math.imul(v, 0x96));
            r.edi = u32(v);
            wd(0x3c, v);
          }
          if (Y(own(), 0x418) === 0) {
            h('009d');                                             // untested
            wb(0x1b, 0);
            wd(0x3c, div(Math.imul(G(0x35c), v), 25));
          } else {
            m.w32(u32(own() + 0x28), opp());
            if (c.a(0x008cd830, own(), 0) !== 0) {
              const o = opp(), q = own();
              if (((I(q, 0x4ac) + I(q, 4)) | 0) > ((I(o, 0x4ac) + I(o, 4) - 2) | 0)) {
                h('00f3');                                         // untested
                wd(0x3c, div100(Math.imul(v, 0x96)));
              }
            }
          }
          {
            const t = trouble(fix, team);
            if (t !== 0) wd(0x3c, d(0x3c) + t);
          }
          // the next one
          const nx = d(0x40);
          ww(0x5a, W(nx, 0x2a));
          ww(0x58, W(nx, 0x28));
          let foe2;
          if (D(nx, 0x18) === D(own(), 0x4a8)) { h('0199'); foe2 = c.A(0x00752b10, D(D(nx, 0x10), 0x1c), 0); }
          else { h('01ac'); foe2 = c.A(0x00752b10, D(D(fix, 0x10), 0x1c), 0); }
          r.edi = nx;
          r.ebp = foe2;
          const club2 = clubOf(foe2);
          r.ebx = club2;
          let n = (standing(nx, true) + div(W(foe2, 0x48), 3)) | 0;
          r.edi = u32(n);
          if (c.a(0x007558c0, club2, d(0x70)) !== 0) { h('025d'); n = div100(Math.imul(n, 0xaf)); }
          else if (c.a(0x0074ecc0, foe2, team) !== 0) { h('0288'); n = div100(Math.imul(n, 0x96)); }
          r.edi = u32(n);
          r.ebx = D(nx, 8);
          if (r.ebx !== c.A(0x0074f9c0, team)) {
            h('02b5');
            const na = c.A(0x0074d2f0, foe2);
            r.ebp = team;
            r.ebx = na;
            const nb = c.A(0x0074d2f0, team);
            n = div100(Math.imul(n, nb === na ? 0x6e : 0x78));
            r.edi = u32(n);
          }
          r.ebp = team;
          r.ebx = nx;
          if (c.a(0x007b95b0, D(nx, 4), team, 0, nx) === 0) { h('0310'); n = div(n, 3); }
          else {
            const rd = Y(nx, 0x4f);
            if (Y(fix, 0x4f) < rd && (rd === 7 || rd === 6) && D(nx, 4) !== 0) {
              h('033d');                                           // untested
              const q = c.A(0x00428170, null, team, D(nx, 4)) | 0;
              n = q > 0 ? div(Math.imul(n, 6), q) : div(n, 2);
            }
          }
          r.edi = u32(n);
          {
            let k1 = 0;
            const x1 = day(1, 0x48);
            if (w(0x5a) === W(x1, 6) && w(0x58) === W(x1, 4)) k1 = 0x88;
            else {
              for (const [k2, f] of [[2, 0x7c], [3, 0x70], [4, 0], [5, 0x58], [6, 0x4c], [7, 0x40]]) {
                if (c.a(SAME, L(0x54), day(k2, 0x48)) !== 0) { h('days:' + k2); k1 = f; break; }
              }
            }
            if (k1 !== 0) n = div100(Math.imul(n, k1));
          }
          r.edi = u32(n);
          n = (n + trouble(nx, team)) | 0;
          const mine = d(0x3c) | 0, can1 = w(0x1c), mk = d(0x68) | 0;
          r.ebx = u32(mine);
          r.ebp = u32(mk);
          if (n > ((mine * 2) | 0) && mk > 0x96 && mine < 0x1388 && can1 > 0x23) { h('0507'); wG(0xd4c, 0); }   // untested
          else if (n > div100(Math.imul(mine, 0x8c)) && mk > 0x8c && mine < 0x1b58 && can1 > 0x1c) { h('0548'); wG(0xd4c, 1); }   // untested
          else if (n > div100(Math.imul(mine, 0x6e)) && mk > 0x78 && mine < 0x2328) { h('057b'); wG(0xd4c, 2); }
        }
        function standing2(f, usual) {
          let o;
          if (usual) o = D(f, 4);
          else { h('ffa1'); o = c.A(0x00404230, m.u32(0x00d54ee0), 0x13db94); }   // untested
          r.ebp = foe;
          const v = (Math.imul(W(o, 0x60), 0x14d) + div(W(foe, 0x48), 3)) | 0;
          if (usual && (Y(f, 0x4f) === 7 || Y(f, 0x4f) === 0xa)) { h('0013'); wb(0x1b, 1); }   // untested
          return v;
        }

        // -- some of the best are left out for the next match
        const rest = G(0xd4c);
        r.ebx = team;
        r.ebp = 0x40;
        const recOf = () => (G(0x788) !== 0 ? c.A(REC, G(0x788)) : 0);
        if (rest !== 3 && Y(team, 0x24) !== 1) {
          h('05a7:' + rest);
          const places = {
            0: [1, 0x804, 0x84, 0x204, 0x204, 0x204, 0x810, 0x90, 0x210, 0x210, 0x210, 0x40, 0x40, 0x40, 0x40],
            1: [4, 4, 0x204, 0x10, 0x10, 0x210, 0x40, 0x40],
            2: [4, 0x10, 0x40],
          }[rest];
          if (places) {
            places.forEach((v, i) => ww(0xa8 + 2 * i, v));
            wd(0x64, places.length);
          }
          const tmp = calloc();
          r.ebx = tmp;
          wd(0x8c, tmp);
          wd(0x38, c.A(0x00967fc0, g, d(0x44), d(0x40), 0, tmp, 0, 0, d(0x1c), 0));
          if ((d(0x3c) | 0) > 0x1f40 && w(0x38) > 0) {
            h('0750');
            wd(0x20, 0);
            do {
              const p = u32(tmp + 4 * w(0x20));
              r.edi = p;
              r.ebp = 0;
              const tired = () => i16(c.X(m.u32(p), 0x168, 1)) > 0x5f;
              let k = 0;
              if (tired()) {
                while (k < 3) {
                  const id = c.X(pb(m.u32(p)), 8);
                  if (id === G(0x7ec + 4 * k)) {
                    h('07a8');
                    m.w32(p, m.u32(u32(tmp + 4 * w(0x38) - 4)));
                    wd(0x38, d(0x38) - 1);
                    wd(0x20, d(0x20) - 1);
                    break;
                  }
                  k++;
                  r.ebp = k;
                  if (!tired()) break;
                }
              }
              wd(0x20, d(0x20) + 1);
            } while (w(0x20) < w(0x38));
          }
          wG(0x808, Y(mt(), 0x3d) === 0 ? 0xa50082 : 0x850082);
          if (D(mt(), 0x44) === 3 && Y(team, 0x24) !== 1) { h('0815'); wG(0x808, 0x8a50082); }
          if (recOf() === 0) { h('0832'); flags(0x40); }           // untested
          const rec = recOf();
          r.edi = d(0x64);
          c.A(0x00727600, null, tmp, d(0x38), L(0xa8), d(0x64), 0, L(0x110), G(0x808), team, u32(g + 0xd34), rec, 0, 0, 0, 0, 0, 0, 0, 0);
          c.A(0x00968200, null, L(0x110), d(0x64), d(0x44), L(0x1c));
          r.ebx = team;
          r.ebp = 0x40;
        }

        // -- the flags for the choice
        wG(0x808, Y(team, 0x24) === 1 ? 0x8008a09c : 0x800ca08a);
        r.edi = 0;
        {
          const o = D(own(), 0x4a8);
          if (o !== 0 && D(o, 0x1c) !== 0) r.edi = c.A(0x00752b10, D(o, 0x1c), 0);
        }
        const first = r.edi;
        const holder = t => c.A(HOLDER, t, 1);
        const boss = t => c.A(STAFF, pb(holder(t)));
        const away = () => { const u = boss(team); return Y(u, 0xa2) !== 0 || m.u16(u32(u + 0xa0)) === 0xfffe; };
        const human = () => c.a(HAS, team, 1) !== 0 && D(team, 0x20) === 0 && holder(team) !== 0 && boss(team) !== 0 && away();
        if (human() && I(boss(team), 0xb4) < 0) {
          h('098e');                                               // untested
          flags(0x400000);
          wG(0x878, G(0x878) | 4);
        } else if (c.a(HAS, team, 1) === 0 && D(team, 0x20) !== 0 && first !== 0 && c.a(HAS, first, 1) !== 0) {
          h('09d6');                                               // untested
          const u = boss(first);
          if (u !== 0) {
            const o = u32(u + 0xd8);
            r.edi = o;
            if (o !== 0 && c.A(0x007703c0, o, team) !== 0 && Y(c.A(0x007703c0, o, team), 9) !== 0) flags(0x400000);
          }
        }
        const luck = c.A(0x008c6910, g, 0xfffff060, 0x7d0) | 0;
        m.w32(0x00dbf11c, luck);
        const rd = Y(fix, 0x4f);
        const gapNow = (W(team, 0x48) - W(foe, 0x48)) | 0;
        if (Y(mt(), 0x3d) !== 0 && D(team, 0x20) !== 0) { h('0a48'); flags(0x20100, 0x80000); }
        else if ((rd === 1 || rd === 8) && gapNow > luck) { h('0a83'); flags(0x100); }
        else if (gapNow > 0x1194) {
          h('0aab');                                              // untested
          flags(0x100);
          if (Y(team, 0x24) !== 1) flags(0x10000);
        } else if ((G(0xd4c) === 3 || (d(0x3c) | 0) >= 0x1d4c) && !(D(fix, 4) !== 0 && Y(own(), 0x418) === 0)) {
          h('0b0c');
          if (Y(team, 0x24) !== 1) flags(0x10000);
        } else { h('0af2'); flags(0x100, 0x80000); }
        if (b(0x1b) !== 0) { h('0b2b'); flags(0x800000); }
        if ((D(mt(), 0x44) === 3 && Y(own(), 0x630) === 0) || Y(mt(), 0x3d) !== 0 || Y(own(), 0x418) === 0 || b(0x33) !== 0) {
          h('0b64');
          wG(0x808, ((G(0x808) | 0x8000000) ^ 0x10000) | 0x20000000);
        }
        flags(0x4000000);
        r.edi = 0;
        if (recOf() === 0 && Y(team, 0x24) !== 1) { h('0ba7'); flags(0x40); }
        const now = c.A(0x00401870, g);
        wG(0x7f8, now);
        wG(0xd44, now);
        wG(0x804, 0); wG(0x7fc, 0); wG(0x800, 0);
        // how many are at home on each side and up front
        for (let i = 0, n = w(0x1c), p = d(0x44); i < n; i++, p = u32(p + 4)) {
          r.edi = p;
          r.ebp = u32((n & 0xffff) - i);
          if (m.u32(p) === 0) continue;
          const good = slot => i8(c.X(m.u32(p), slot)) >= 0xf;
          for (const [slot, o] of [[0x8c, 0x800], [0x94, 0x7fc], [0x9c, 0x804]]) if (good(slot) && good(0xac)) wG(o, G(o) + 1);
        }

        // -- the tactics: his own choice, or left to him who is away
        const clubBoss = () => c.A(0x00753030, club());
        let theirs = human() && (Y(boss(team), 0xb4) & 0x40) !== 0;
        if (!theirs && club() !== 0 && c.a(0x00755950, c.under([1], club), 1) !== 0 && clubBoss() !== 0) {
          const u = () => c.A(STAFF, pb(clubBoss()));
          if (u() !== 0 && u32(u() + 0xd8) !== 0) {
            h('0d8a');
            const pact = () => c.A(0x007703c0, u32(u() + 0xd8), team);
            theirs = pact() !== 0 && Y(pact(), 9) !== 0;
          }
        }
        if (theirs && c.a(0x00428dd0, g, team) !== 0) { h('0cf8'); wG(0x878, G(0x878) | 2); }   // untested
        else c.A(0x00968f30, g, 1);

        // -- the captain
        const cap = u32(g + 0xd34);
        r.edi = cap;
        if ((G(0x878) & 3) !== 0) {
          h('0e03');                                               // untested
          const id = G(0xd1c) | 0;
          m.w32(cap, 0);
          if (id !== -1) {
            const all = m.u32(0x00d54efc);
            let o = 0;
            if (id < (D(all, 0x14) | 0)) o = c.X(u32(all + 0xc), 0x24, id);
            else if (id < (D(m.u32(all), 8) | 0)) o = c.X(m.u32(all), 0x24, id);
            if (o !== 0) m.w32(cap, c.A(PLAYER, o));
          }
        } else m.w32(cap, c.A(0x009671c0, g, d(0x44), team, d(0x1c)));
        wG(0x7e8, m.u32(cap) !== 0 ? c.X(pb(m.u32(cap)), 8) : NONE);
        const gr = c.A(0x007fd140, fix) !== 0 ? D(c.A(0x007fd140, fix), 0x1c) : 0;
        r.ebp = gr;

        // -- the choice
        const rec = recOf();
        const best = d(0x6c);
        r.ebx = best;
        c.A(0x00727600, null, d(0x44), d(0x1c), u32(g + 0x80c), 0xb, (Y(own(), 0x564) - 0xb) & 0xff, best, G(0x808), team, cap, rec,
          0, 0, 0, 0, u32(g + 0x83a), 0, gr, 0);
        const squad = () => I(own(), 0x564);
        if (squad() - 1 > 0) {
          let k = 1;
          for (;;) {
            for (let j = k; j < squad(); j++) {
              const p = m.u32(u32(best + 4 * (k - 1)));
              if (p === 0 || p !== m.u32(u32(best + 4 * j))) continue;
              r.ebp = j;
              r.edi = u32(k - 1);
              if (c.X(pb(p), 0x90) !== 0) no(0x00970f67);          // one chosen twice (an error line)
            }
            k++;
            if (!(k - 1 < squad() - 1)) { wd(0x34, k); break; }
          }
        }
      };
      if ((G(0x878) & 1) !== 0) picked(); else chosen();
      const best = d(0x6c), squad = () => I(own(), 0x564);
      if (D(mt(), 0x18) !== 0 && (G(0x878) & 1) === 0) {
        r.edi = mt();
        c.A(0x00428cf0, mt(), D(own(), 0x4a8), 1, 0, Y(own(), 0x564));
      }
      const text = (list, ...parts) => {
        c.A(0x0097cef0, L(0x78), list);
        for (const [fn, a, z] of parts) c.A(fn, L(0x78), 1, a(), z);
      };
      const NUM = 0x00979560, STR = 0x00979650, FMT = 0x00eeefe4;
      if (Y(mt(), 8) === 0) {
        h('10a4');                                               // untested
        text(0x00c45244, [STR, () => u32(team + 0xc), NONE], [NUM, () => G(0xd2c), FMT]);
      }
      for (let i = 0; i < squad(); i++) {
        r.ebp = i;
        r.edi = i;
        const pl = () => D(own(), 0x44c + 4 * i);
        m.w32(u32(pl() + 0x6c), own());
        c.A(0x00907210, pl(), mt(), i, m.u32(u32(best + 4 * i)), m.u16(u32(g + 0x80c + 2 * i)), m.u16(u32(g + 0x83a + 2 * i)), team);
        if (i < 0xb) m.w32(u32(own() + 0x4cc + 4 * i), pl());
        const who = m.u32(u32(best + 4 * i));
        if (Y(mt(), 8) === 0 && who !== 0) {
          h('1168');                                             // untested
          text(0x00c45224, [NUM, () => D(pl(), 0x82c), FMT], [STR, () => u32(pb(who) + 0xc), NONE]);
          if (c.A(PLAYER, pb(who)) !== 0) m.w8(u32(g + 0x874), Y(g, 0x874) + 1);
        }
      }
      r.esi = m.u32(0x00ab51dc);
      if (best !== 0) c.A(FREE, null, best);
      for (const o of [0x28, 0x74, 0x8c, 0x98]) if (d(o) !== 0) c.A(FREE, null, d(o));
      wd(0x5c, DATE_VT); wd(0x90, DATE_VT); wd(0x84, DATE_VT);
      wd(0x78, STR0);
      m.w32(u32(A - 4), 8);
      c.A(0x009c58d0, L(0x78));
      m.w32(u32(A - 4), NONE);
      return c.A(0x0097acb0, L(0x78));
    } finally { done(); }
  });

  // ---- a player of the match ----------------------------------------------------

  // 00428600 (thiscall on the MATCH_PLAYER; a person; ret 4; al): the shirt
  // number of his (vf 0xdc) when it is with the side's club, else -1
  def(0x00428600, 1, 'u8', (R, t, p) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: p, edi: t });
    const c = caller(R, E - 8, r);
    const pb = vb(m, p, 4);
    if (c.A(PLAYER, pb) === 0) return lo(0, 0xff);                // untested
    const e = c.X(pb, 0xdc);
    if (e === 0 || m.u32(u32(e + 8)) !== m.u32(u32(m.u32(u32(m.u32(u32(t + 0x6c)) + 0x4a8)) + 0x1c))) { h('8644'); return lo(e, 0xff); }
    h('864b');
    return c.X(e, 0x20);
  });

  // 008f4680 (thiscall on the MATCH_PLAYER; a person, the team; ret 8): what
  // the manager thinks of him (00729ab0); 10,000,000 more for the captain of
  // a side a human picked
  def(0x008f4680, 2, 'u32', (R, t, p, team) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p);
    save(R, E, 'esi', 'edi');
    const mg = () => m.u32(u32(m.u32(u32(t + 0x6c)) + 0x444));
    const c = caller(R, E - 8, regs(R, { esi: t, edi: p }));
    const v = c.A(0x00729ab0, p, team, m.u32(u32(mg() + 0x788)));
    if ((m.u8(u32(mg() + 0x878)) & 3) === 0 || m.u16(u32(m.u32(u32(t + 0x68)) + 6)) >= 0xdc) return v;
    h('46c1');                                                   // untested
    return m.u32(u32(mg() + 0xd1c)) === m.u32(u32(vb(m, p, 4) + 8)) ? u32(v + 0x989680) : v;
  });

  // 007db240 (thiscall on a team; a match's competition; ret 4; al): do its
  // players wear a number of their own there?
  def(0x007db240, 1, 'u8', (R, t, comp) => {
    const m = R.m, E = R.sp;
    t = u32(t); comp = u32(comp);
    saveReg(R, u32(E - 4), 'esi');
    const c = caller(R, E - 4, regs(R, { esi: t }));
    const a = m.u32(u32(t + 0x20));
    if (a !== 0) { h('b25d'); return lo(a, 0); }
    if (comp !== 0) {
      const k = m.u8(u32(comp + 0x63));
      if (k === 1 || k === 4) { h('b25d:kind'); return lo(comp, 0); }   // untested
    }
    const l = m.u32(u32(t + 0x30));
    if (l === 0 || c.x(l, 0x1c, 1) === 0 || c.a(0x007b7690, m.u32(u32(t + 0x30))) === 0) { h('b28a'); return 0; }
    h('b281');
    return 1;
  });
  // 007b7690 (thiscall on a division; al): the byte +1 of its rules' entry
  // of its own level (007a71a0), 0 without one
  def(0x007b7690, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    m.w32(u32(E - 4), t);
    const k = m.i8(u32(t + 0x69));
    const o = m.u32(u32(t + 0x80));
    if (k < 0) return lo(eaxIn(R), 0);                           // untested
    if (o === 0) { m.w8(u32(E - 4), k); return lo(eaxIn(R), 0); }   // untested
    m.w8(u32(E - 4), k);
    const l = m.u32(u32(o + 0x28));
    if (k >= m.i8(u32(l + 0x48))) return lo(eaxIn(R), 0);         // untested
    const e = caller(R, E - 4, regs(R, {})).A(0x007a71a0, l, m.u32(u32(E - 4)));
    return e === 0 ? 0 : lo(e, m.u8(u32(e + 1)));
  });

  // 00901b80 (thiscall on the MATCH_PLAYER's attributes; another; ret 4):
  // copied, all but its vftable
  def(0x00901b80, 1, 'u32', (R, t, q) => {
    const m = R.m;
    save(R, R.sp, 'ebp', 'esi', 'edi');
    t = u32(t); q = u32(q);
    m.w32(u32(t + 4), m.u32(u32(q + 4)));
    m.w32(u32(t + 8), m.u32(u32(q + 8)));
    for (let i = 0xc; i < 0x4f; i++) m.w8(u32(t + i), m.u8(u32(q + i)));
    return t;
  });

  // 0076a4a0 (thiscall on a player; ax): the short +0x26 of his contract
  // (00769100), 0 without one
  def(0x0076a4a0, 0, 'u16', (R, t) => {
    const E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    const c = caller(R, E - 4, regs(R, { esi: t }));
    c.A(0x00609ae0, t, 1);
    if (c.A(0x00769100, t) === 0) return 0;                      // untested
    const e = c.A(0x00769100, t);
    return lo16(e, R.m.u16(u32(e + 0x26)));
  });

  // 00428000 .. 00428100 (thiscall on a season's record): one of its figures
  // (007c97a0) for the matches of a kind, 5.. or as asked; 0 of its default
  const figure = (R, t, kind, which) => C(R, u32(R.sp - 0x14), {}, 0x007c97a0, t, kind, which, R.m.u32(0x00ab6e90), R.m.u32(0x00ab6e94));
  def(0x00428000, 1, 'f64', (R, t, which) => C(R, u32(R.sp - 0x14), { eax: u32(which) }, 0x007c97a0, t, 2, which, R.m.u32(0x00ab6e90), R.m.u32(0x00ab6e94)));
  for (const [a, kind, which] of [[0x00428040, 7, 5], [0x00428060, 8, 5], [0x00428080, 0x19, 5],
    [0x004280c0, 7, 4], [0x004280e0, 8, 4], [0x00428100, 0x19, 4]]) def(a, 0, 'f64', (R, t) => figure(R, u32(t), kind, which));

  // 007ca970, 007ca9c0, 007cab00, 007caa60, 007caab0 (thiscall): as 007ca920:
  // the person of the id at +4, his 007680c0(k) when he plays, else -1
  for (const [a, k] of [[0x007ca970, 1], [0x007ca9c0, 0], [0x007cab00, 3], [0x007caa60, 5], [0x007caab0, 4]]) {
    def(a, 0, 'u32', (R, t) => {
      const m = R.m, id = m.i32(u32(u32(t) + 4));
      if (id === -1) return NONE;                                // untested
      const c = caller(R, R.sp, regs(R, {}));
      const all = m.u32(0x00d54efc);
      let x = 0;
      if (id < m.i32(u32(all + 0x14))) x = c.X(u32(all + 0xc), 0x24, id);
      else if (id < m.i32(u32(m.u32(all) + 8))) x = c.X(m.u32(all), 0x24, id);
      if (x === 0) return NONE;                                  // untested
      const q = c.A(PLAYER, x);
      return q === 0 ? NONE : c.A(0x007680c0, q, k);
    });
  }

  // 00428660 (thiscall on the MATCH_PLAYER; the person; ret 4): his form:
  // the marks of his last matches (+0x838 .. +0x854, -1000 for none), his
  // average (+0x81c, +0x820; in tenths) and how often he scores and makes
  // goals (+0x858, +0x85c: matches a goal, more or less, in hundredths; 150
  // not known). Frame: ebp, 8-byte aligned, a double at A-8.
  def(0x00428660, 1, 'u32', (R, t, p) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p);
    saveReg(R, u32(E - 4), 'ebp');
    const A = u32(E - 4) & ~7, S = u32(A - 0x18), TMP = u32(A - 8);
    save(R, A - 0xc, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebp: u32(E - 4), esi: t });
    const c = caller(R, S, r);
    const K = a => f64(m, a);
    const W = (o, v) => m.w32(u32(t + o), u32(v));
    const F = (addr, ecx, ...a) => C(R, u32(S - 4 - 4 * a.length), r, addr, ecx, ...a);
    const team = () => m.u32(u32(m.u32(u32(t + 0x6c)) + 0x4a8));
    const mt = () => m.u32(u32(t + 0x68));
    const NIL = 0xfffffc18;
    const pb = vb(m, p, 4);
    const unknown = () => { h('8b24'); W(0x858, 0x96); W(0x85c, 0x96); return 0x96; };
    const average = v => { const q = div(v, 10); W(0x81c, q); W(0x820, q); return q; };
    // how often: figures `a` and `b` against the matches n; when he has few
    // of them, moved toward 150
    let fig = 0;
    const often = (n, a, b) => {
      const rate = o => {
        const x = F(o, fig) * K(0x00adb7f8);
        w64(m, TMP, x);
        return ftol(f64(m, TMP) / F(n, fig));
      };
      W(0x858, rate(a));
      let v = rate(b);
      W(0x85c, v);
      if (!(F(n, fig) < K(0x00adb7f0))) return v;
      h('few');
      for (const o of [0x858, 0x85c]) {
        w64(m, TMP, (K(0x00adb7f0) - F(n, fig)) * K(0x00adb7e8));
        v = ftol((F(n, fig) * m.i32(u32(t + o)) + f64(m, TMP)) * K(0x00adb7e0));
        W(o, v);
      }
      return v;
    };
    if (m.u32(u32(team() + 0x20)) === 0 && m.u32(u32(mt() + 0x44)) !== 3 && c.A(PLAYER, pb) !== 0) {
      r.ebx = p;
      const rec = () => c.A(0x007cb1f0, c.A(PLAYER, pb));
      if (m.u8(u32(team() + 0x24)) === 1) {
        h('86bc');
        const f = rec();
        m.w32(TMP, f);
        W(0x838, c.x(pb, 0x6c));
        r.edi = NIL;
        W(0x83c, NIL); W(0x840, NIL); W(0x844, NIL);
        W(0x848, c.x(pb, 0x68));
        W(0x84c, NIL); W(0x850, NIL); W(0x854, NIL);
        average(c.A(0x004284f0, mt()));
        r.edi = f;
        fig = f;
        if (f === 0) return unknown();                           // untested
        if (F(0x00428100, f) === K(0x00ab5ee0)) return unknown();
        h('8780');
        return u32(often(0x00428100, 0x004280c0, 0x004280e0));
      }
      const f = rec();
      r.ebx = f;
      if (f !== 0) {
        h('8881');
        fig = f;
        W(0x820, ftol(F(0x00428020, f, 5) * K(0x00adb7d8)));
        W(0x81c, ftol(F(0x007c87b0, f) * K(0x00adb7d8)));
        const last = a => i16(c.A(a, f));
        W(0x848, last(0x007ca920));
        W(0x838, last(0x007ca970));
        const four = m.u32(u32(mt() + 0x44)) === 4;
        r.edi = NIL;
        if (four) { h('88e1'); W(0x83c, last(0x007ca9c0)); W(0x840, last(0x007cab00)); }
        else { W(0x83c, NIL); W(0x840, NIL); }
        W(0x84c, last(0x007caa60));
        W(0x844, last(0x007caab0));
        W(0x850, ftol(F(0x00428000, f, 5)));
        const n = ftol(F(0x00413f30, f, 5));
        W(0x854, n);
        if (n < 3) { h('895c'); W(0x850, NIL); }
        // (0 matches: the two rates stay as they are)
        if (F(0x00428080, f) === K(0x00ab5ee0)) { h('8b35'); return u32(n); }
        return u32(often(0x00428080, 0x00428040, 0x00428060));
      }
      h('8a5d');                                                 // untested
      r.edi = NIL;
      for (const o of [0x848, 0x838, 0x83c, 0x84c, 0x844, 0x840, 0x854, 0x850]) W(o, NIL);
      average(c.A(0x004284f0, mt()));
      return unknown();
    }
    h('8a9c');
    for (let o = 0x838; o <= 0x854; o += 4) W(o, NIL);
    const mm = mt();
    r.edi = mm;
    const reg = c.A(PART, null, m.u8(0x00d0d30c));
    const all = c.A(0x007ce5f0, m.u32(u32(reg + 8)));
    average(ftol(F(0x007cb100, all, m.u8(u32(mm + 8))) * K(0x00adb7d0)));
    return unknown();
  });

  // 00907210 (thiscall on a MATCH_PLAYER; the match, his place, the person or
  // 0, the position and the other one, the team; ret 0x18): filled from the
  // person: his contract, his attributes, his condition, what the manager
  // sees in him (00723970), what he is worth to him (008f4680), his form
  // (00428660)
  def(0x00907210, 6, 'u32', (R, t, mt, place, p, pos, pos2, team) => {
    const m = R.m, E = R.sp, S = u32(E - 0x10);
    t = u32(t); mt = u32(mt); p = u32(p); team = u32(team);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: 0, ebp: mt, esi: t, edi: p });
    const c = caller(R, S, r);
    const W = (o, v) => m.w32(u32(t + o), u32(v)), H = (o, v) => m.w16(u32(t + o), v & 0xffff), Z = (o, v) => m.w8(u32(t + o), v & 0xff);
    const pb = p !== 0 ? vb(m, p, 4) : 0;
    c.A(0x008c9f50, t, mt, pb);
    W(0x68, mt);
    const own = () => m.u32(u32(t + 0x6c)), at0 = i8(place);
    let eax;
    if (p === 0) {
      h('75c7');
      W(0x82c, NONE);
      for (let i = 0; i < 0x41; i++) Z(0x7bc + i, 0);
      H(0x800, 0x2710); H(0x802, 0x2710);
      for (const o of [0x804, 0x806, 0x808, 0x80a, 0x80c, 0x810]) H(o, 0);
      Z(0x818, 0);
      W(0x814, 0); W(0xbfc, 0); W(0x824, 0); W(0x828, 0);
      const q = div(m.i32(u32(m.u32(u32(t + 0x68)) + 0x40)), 10);
      W(0x81c, q); W(0x820, q);
      for (let o = 0x838; o <= 0x854; o += 4) W(o, 0xfffffc18);
      Z(0x832, 0); Z(0x833, 0xff);
      W(0x858, 0x64); W(0x85c, 0x64);
      H(0x860, 0); H(0x872, 0xffff); H(0x870, 0xffff);
      Z(0x874, 0xce); Z(0x875, 0); Z(0x876, 0);
      W(0x878, NONE); W(0x87c, NONE);
      Z(0x880, 0); Z(0x881, 0);
      eax = 0x64;
    } else {
      const con = c.X(pb, 0xe4, m.u32(u32(own() + 0x4a8)));
      if (con !== 0) {
        h('726a');
        r.ebp = con;
        H(0x860, m.i8(u32(con + 0x30)));
        W(0x868, m.u32(u32(con + 0x28)));
        W(0x86c, m.u32(u32(con + 0x2c)));
        H(0x872, c.A(0x007628c0, con, u32(m.u32(u32(t + 0x68)) + 0xc)));
        H(0x870, c.X(pb, 0x1cc, 1));
        Z(0x874, m.u8(u32(con + 0x24)));
        Z(0x833, c.A(0x00428600, t, p));
        r.ebp = NONE;
      } else {
        h('72d6');
        r.ebp = NONE;
        H(0x860, 0);
        W(0x868, 0); W(0x86c, 0);
        H(0x872, 0xffff); H(0x870, 0xffff);
        Z(0x874, m.u8(u32(own() + 0x630)) !== 0 ? c.X(p, 0x1a0) : 0xce);
        Z(0x833, 0xff);
      }
      Z(0x875, 0); Z(0x876, 0);
      H(0x834, 0);
      if ((m.u32(u32(m.u32(u32(own() + 0x444)) + 0x808)) & 0x400000) !== 0) { h('734e'); H(0x834, c.A(0x006a72a0, p, team, 0)); }   // untested
      W(0x878, NONE); W(0x87c, NONE);
      Z(0x880, 0);
      const k = c.X(pb, 0x20);
      r.ebp = team;
      Z(0x881, k);
      let no1;
      if (c.a(0x007db240, team, m.u32(u32(m.u32(u32(t + 0x68)) + 0x18))) !== 0) {
        no1 = i8(c.X(p, 0x78, m.u32(u32(own() + 0x4a8)), 0));
        h(no1 < 1 ? '73c1' : '73a1');
        if (no1 < 1) no1 = at0 + 0x32;
      } else {
        h('73d1');
        no1 = at0 + 1;
        if (no1 > 0xc) no1++;
      }
      W(0x82c, no1);
      c.A(0x00901b80, u32(t + 0x7b0), c.X(p, 0x80));
      if (c.A(PLAYER, pb) !== 0) {
        H(0x800, c.X(p, 0x160, 0));
        H(0x802, c.X(p, 0x164, 0));
        H(0x804, c.X(p, 0x16c));
      } else { h('7449'); H(0x800, 0x2710); H(0x802, 0x2710); H(0x804, 0); }   // untested
      for (const [o, slot] of [[0x806, 0x14], [0x808, 0x10], [0x80a, 0xc], [0x80c, 4]]) H(o, c.X(p, slot));
      if (c.A(PLAYER, pb) !== 0 && m.u8(u32(c.A(PLAYER, pb) + 0x85)) !== 0) {
        h('74c5');
        const v = m.i8(u32(c.A(PLAYER, pb) + 0x85));
        H(0x80c, m.u16(u32(t + 0x80c)) + v);
      }
      H(0x810, c.X(p, 8));
      Z(0x818, c.X(p, 0x174));
      W(0x814, c.A(0x008f4680, t, p, team));
      W(0xbfc, i8(c.X(p, 0x108)));
      const boss = () => m.u32(u32(m.u32(u32(own() + 0x444)) + 0x788));
      if (boss() !== 0) {
        h('7536');
        W(0x824, i16(c.A(0x00723970, boss(), p, 2, m.u16(u32(t + 0x808)))));
        W(0x828, i16(c.A(0x00723970, boss(), p, 1, m.u16(u32(t + 0x808)))));
      } else {
        h('758f');                                               // untested
        const q = div(m.i16(u32(t + 0x808)), 50);
        W(0x824, q); W(0x828, q);
      }
      Z(0x832, 1);
      eax = c.A(0x00428660, t, p);
    }
    H(0x882, pos); H(0x884, pos2);
    return lo16(eax, pos);
  });

  // 00428cf0 (thiscall on the match; a team, a byte, a byte, how many; ret
  // 0x10): the team's shirts for the match, where its players wear a number
  // of their own (007db240)
  def(0x00428cf0, 4, 'void', (R, mt, team) => {
    const m = R.m, E = R.sp;
    mt = u32(mt); team = u32(team);
    save(R, E, 'esi', 'edi');
    let side = m.u32(u32(mt + 0x88));
    if (m.u32(u32(side + 0x4a8)) !== team) side = m.u32(u32(mt + 0x8c));
    const c = caller(R, E - 8, regs(R, { esi: side, edi: team }));
    if (c.a(0x007db240, team, m.u32(u32(mt + 0x18))) === 0) return;
    h('8d1d');
    // (ecx is what 007db240 leaves there: not read)
    const reg = c.A(0x007db090, 0);
    c.A(0x007dc310, reg, team, 1, 0, m.u8(u32(side + 0x564)));
  });

  // ---- the match engine's own functions, on the game memory -----------------------

  // the RANDOM's log (MATCH +0x427a8) and the tactics' library: the core
  // asks for the first through m.hooks.randLog and for the second through
  // m.tacticLibrary; here they are the match's log and the lists' own vf
  // 0x24, for the call only
  function engine(R, g, f) {
    const m = R.m, hooks = m.hooks, lib = m.tacticLibrary;
    const mt = m.u32(u32(g + 0x68));
    m.hooks = { randLog: v => core('start', 'CMStart').stepArrayAppend(m, m.u32(u32(mt + 0x427a8)), v) };
    m.tacticLibrary = { get: (mm, list, fn, i) => u32(vat(R, u32(R.sp - 0x100), u32(list), 0x24, i)) };
    try { return f(m); } finally { m.hooks = hooks; m.tacticLibrary = lib; }
  }
  // 0096af40 (thiscall on the MATCH_MANAGER): how far his side pushes on
  def(0x0096af40, 0, 'void', (R, g) => { engine(R, u32(g), m => core('mentality', 'CMMentality').update(m, u32(g))); });
  // 00968f30 (the same; a byte: the substitutes' positions too; ret 4): the
  // tactics
  def(0x00968f30, 1, 'void', (R, g, all) => { engine(R, u32(g), m => core('load-tactics', 'CMLoadTactics').load(m, u32(g), all & 0xff)); });
  // 008cd830 (thiscall on a MATCH_TEAM; goals to add (byte); ret 4): is it
  // behind over the tie?
  def(0x008cd830, 1, 'u32', (R, t, n) => (core('cached', 'CMCached').teamCompare(R.m, u32(t), i8(n), false) !== 0 ? 1 : 0));

  // ---- small ones ---------------------------------------------------------------

  // VIRTUAL_PLAYER's forwarding methods (0072a430 .. 0072a9e0; the others are
  // in game-day-wg2.js and game-day-ai1.js): the player behind it (006de350,
  // entered at E-4), then a jump to his method in the same slot, with the
  // same stack; eax at the jump is the player
  for (const [addr, slot] of [
    [0x0072a430, 0x4], [0x0072a470, 0x14], [0x0072a480, 0x18], [0x0072a490, 0x38], [0x0072a680, 0x80], [0x0072a690, 0x84],
    [0x0072a6a0, 0x88], [0x0072a6b0, 0x8c], [0x0072a6c0, 0x90], [0x0072a6d0, 0x94], [0x0072a6e0, 0x98], [0x0072a6f0, 0x9c],
    [0x0072a700, 0xa0], [0x0072a710, 0xa4], [0x0072a720, 0xa8], [0x0072a730, 0xac], [0x0072a740, 0xb0], [0x0072a750, 0xb4],
    [0x0072a760, 0xb8], [0x0072a770, 0xbc], [0x0072a780, 0xc0], [0x0072a790, 0xc4], [0x0072a7a0, 0xc8], [0x0072a7b0, 0xcc],
    [0x0072a7d0, 0xd4], [0x0072a7e0, 0xd8], [0x0072a7f0, 0xdc], [0x0072a800, 0xe0], [0x0072a810, 0xe4], [0x0072a820, 0xe8],
    [0x0072a830, 0xec], [0x0072a840, 0xf0], [0x0072a850, 0xf4], [0x0072a860, 0xf8], [0x0072a870, 0xfc], [0x0072a880, 0x100],
    [0x0072a890, 0x104], [0x0072a8b0, 0x10c], [0x0072a8c0, 0x110], [0x0072a8d0, 0x114], [0x0072a8e0, 0x118], [0x0072a8f0,
    0x11c], [0x0072a900, 0x120], [0x0072a910, 0x124], [0x0072a920, 0x128], [0x0072a930, 0x12c], [0x0072a940, 0x130],
    [0x0072a950, 0x134], [0x0072a960, 0x138], [0x0072a970, 0x13c], [0x0072a980, 0x140], [0x0072a990, 0x144], [0x0072a9b0,
    0x14c], [0x0072a9c0, 0x150], [0x0072a9d0, 0x154], [0x0072a9e0, 0x158]]) {
    // (from slot 0x84 on: al, the rest of eax is what the method left)
    def(addr, 0, slot >= 0x84 ? 'u8' : 'u32', (R, t, ...a) => {
      const E = R.sp;
      const o = u32(at(R, u32(E - 4), 0x006de350, u32(t)));
      return withRegs(R, Object.assign({}, R.regs, { eax: o }), () => vat(R, E, o, slot, ...a));
    });
  }

  // 007e4b70: 10 (al)
  def(0x007e4b70, 0, 'u8', R => lo(eaxIn(R), 0xa));
  // 00776aa0: 1000 (untested: the W2b steps stop at it)
  def(0x00776aa0, 0, 'u32', () => 0x3e8);
  // 00401640: 255 (al), its two arguments not read
  def(0x00401640, 2, 'u8', R => lo(eaxIn(R), 0xff));                         // untested
  // 00401650: 500 (ax)
  def(0x00401650, 0, 'u16', R => lo16(eaxIn(R), 0x1f4));

  // 007b30f0 (thiscall on a fixture): a copy of it (0x74 bytes; 007b24f0
  // makes it first)
  def(0x007b30f0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t });
    const c = caller(R, E - 8, r);
    const p = c.A(NEW, null, 0x74);
    r.edi = p;
    if (p === 0) no(0x007b314d);                                 // out of memory
    c.A(0x007b24f0, p);
    for (let i = 0; i < 0x74; i += 4) m.w32(u32(p + i), m.u32(u32(t + i)));
    return p;
  });

  // ---- the match put away -----------------------------------------------------------

  const DELETE = 0x009740b0, NAMES = 0x00401290, VEC_DTOR = 0x00a3ffce, NOTHING = 0x0081afc0, GONE = 0x00ab534c;
  // vf 0 of an object: its destructor (entered with esi saved), then freed
  // when bit 0 of the argument is set
  const deleting = dtor => (R, t, fl) => {
    const E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    const c = caller(R, E - 4, regs(R, { esi: t }));
    c.A(dtor, t);
    if ((fl & 1) !== 0) c.A(DELETE, null, t);
    return t;
  };
  // 007d9df0 a list of the day's results; 008e9420 MATCH; 008cd8e0, 008cd920 MATCH_PERSONs; 0095ceb0 an official;
  // 00964670 MATCH_MANAGER; 00965500 MATCH_TEAM; 00901b60 MATCH_PLAYER
  for (const [a, d] of [[0x008e9420, 0x008e9330], [0x008cd8e0, 0x008cd550], [0x008cd920, 0x008cd940], [0x0095ceb0, 0x0095ced0],
    [0x00964670, 0x00964690], [0x00965500, 0x00965470], [0x00901b60, 0x008f4540],
    [0x007d9df0, 0x007d9e10]]) def(a, 1, 'u32', deleting(d));

  // the MATCH_PERSONs' destructors: their vftable, then 008c5680 (a jump)
  for (const [a, v] of [[0x008cd550, 0x00c427b0], [0x008cd940, 0x00c427fc], [0x0095ced0, 0x00c45028]]) {
    def(a, 0, 'void', (R, t) => { R.m.w32(u32(t), v); return at(R, R.sp, 0x008c5680, t); });
  }
  def(0x008f4540, 0, 'void', (R, t) => {
    const m = R.m;
    t = u32(t);
    m.w32(t, 0x00c4376c);
    m.w32(u32(t + 0x9ac), GONE);
    m.w32(u32(t + 0x9a0), GONE);
    m.w32(u32(t + 0x7b0), 0x00ab53dc);
    return at(R, R.sp, 0x008c5680, t);
  });
  // a destructor's frame: SEH, this at E-0x10, esi; f(c, state) its body
  const ending = (R, t, handler, st, f) => {
    const m = R.m, E = R.sp;
    const done = seh(R, E, handler);
    try {
      m.w32(u32(E - 0x10), t);
      saveReg(R, u32(E - 0x14), 'esi');
      m.w32(u32(E - 4), st);
      return f(caller(R, E - 0x14, regs(R, { esi: t })), v => m.w8(u32(E - 4), v));
    } finally { done(); }
  };

  // 008c5680 (thiscall): a MATCH_PERSON's parts: its text (+0x14), its three
  // names, its relations (+0x38c, 50 of 0x14 bytes)
  def(0x008c5680, 0, 'void', (R, t) => {
    const m = R.m;
    t = u32(t);
    return ending(R, t, 0x00a86a2a, 4, (c, state) => {
      m.w32(t, 0x00c42788);
      const s = m.u32(u32(t + 0x14));
      if (s !== 0) {
        c.A(m.u8(u32(t + 0x18)) !== 0 ? DELETE : 0x008d2650, null, s);   // his own, or a shared buffer
      }
      [0x7a4, 0x798, 0x78c].forEach((o, i) => { state(3 - i); c.A(NAMES, u32(t + o)); });
      state(0);
      c.A(VEC_DTOR, null, u32(t + 0x38c), 0x14, 0x32, NOTHING);
      m.w32(t, GONE);
    });
  });

  // 00964690 (thiscall): MATCH_MANAGER: his instructions (+0xcb8), his
  // tactics (+0x8f0), then the person
  def(0x00964690, 0, 'void', (R, t) => {
    const m = R.m;
    t = u32(t);
    return ending(R, t, 0x00a87cc4, 2, (c, state) => {
      m.w32(t, 0x00c45098);
      c.A(0x0041b9e0, u32(t + 0xcb8));
      state(1);
      c.A(0x004014b0, u32(t + 0x8f0));
      m.w32(u32(t + 0x7b0), 0x00ab53dc);
      m.w32(u32(R.sp - 4), NONE);
      c.A(0x008c5680, t);
    });
  });

  // 00965470 (thiscall): MATCH_TEAM: its squad (0095cf40), its list +0x61c,
  // its relations (+0x30), its two names
  def(0x00965470, 0, 'void', (R, t) => {
    const m = R.m;
    t = u32(t);
    return ending(R, t, 0x00a87d92, 4, (c, state) => {
      m.w32(t, 0x00c450ec);
      c.A(0x0095cf40, t);
      state(3);
      c.A(0x009652c0, u32(t + 0x61c));
      state(2);
      c.A(VEC_DTOR, null, u32(t + 0x30), 0x14, 0x32, NOTHING);
      state(1);
      c.A(NAMES, u32(t + 0x18));
      state(0);
      c.A(NAMES, u32(t + 0xc));
      m.w32(t, GONE);
    });
  });

  // 009827a0 (thiscall): RANDOM's destructor
  def(0x009827a0, 0, 'void', (R, t) => { R.m.w32(u32(t + 0x9c8), GONE); R.m.w32(u32(t), GONE); });
  // 00982d70 (vf; one argument): 0
  def(0x00982d70, 1, 'u32', () => 0);

  // arrays of pointers (+4 the buffer, +8 the count, +0xc the room): each
  // class's destructor empties the array (vf 0x28 on each element's slot)
  // and goes on to its base's; [handler, vftable, the base's destructor or
  // 0, the last vftable, ebp saved, room cleared]
  for (const [addr, handler, vt, base, last, wide, room] of [
    [0x008e8ff0, 0x00a86e68, 0x00c42fcc, 0x008e8e10, 0, 1, 1], [0x008e8e10, 0x00a86e28, 0x00c42f3c, 0x008e2f40, 0, 1, 1],
    [0x008e8d60, 0x00a86e08, 0x00c42ebc, 0x008e2e90, 0, 0, 0], [0x009652c0, 0x00a87d08, 0x00c450ac, 0x00964530, 0, 0, 0],
    [0x008e2f40, 0x00a86d58, 0x00c42dac, 0, 0x00beb9b0, 1, 0], [0x008e2e90, 0x00a86d38, 0x00c42e8c, 0, 0x00c42908, 1, 0],
    [0x00964530, 0x00a87c88, 0x00c45068, 0, 0x00c4503c, 1, 0],
    [0x007d9e10, 0x00a7b708, 0x00c26518, 0x007d88b0, 0, 1, 1], [0x007d88b0, 0x00a7b6a8, 0x00c264e0, 0x00619c90, 0, 1, 1],
    [0x00619c90, 0x00a67cb8, 0x00bf4910, 0, 0x00bf479c, 1, 0]]) {
    def(addr, 0, 'void', (R, t) => {
      const m = R.m, E = R.sp;
      t = u32(t);
      const done = seh(R, E, handler);
      try {
        m.w32(u32(E - 0x10), t);
        const S = u32(E - (wide ? 0x18 : 0x14));
        if (wide) save(R, E - 0x10, 'ebp', 'esi'); else save(R, E - 0x10, 'esi');
        m.w32(t, vt);
        const r = regs(R, wide ? { ebp: 0, esi: t } : { esi: t });
        const c = caller(R, S, r);
        m.w32(u32(E - 4), 0);
        const buf = () => m.u32(u32(t + 4));
        if (buf() !== 0) {
          h('array:' + hx(addr).slice(4));
          save(R, S, 'edi');
          const n = () => m.i16(u32(t + 8));
          if (n() > 0) {
            save(R, S - 4, 'ebx');
            c.esp = u32(S - 8);
            for (let i = 0; i < n(); i++) {
              r.edi = i; r.ebx = 4 * i;
              c.X(t, 0x28, u32(buf() + 4 * i));
              m.w32(u32(buf() + 4 * i), 0);
            }
          }
          c.esp = S;
          if (buf() !== 0) {
            // (edi is back when the buffer goes)
            c.A(FREE, null, buf());
            m.w32(u32(t + 4), 0);
          }
        }
        if (base !== 0) {
          m.w16(u32(t + 8), 0);
          if (room) m.w16(u32(t + 0xc), 0);
          m.w32(u32(E - 4), NONE);
          c.A(base, t);
        } else {
          m.w16(u32(t + 8), 0);
          m.w32(t, last);
          m.w16(u32(t + 8), 0);
        }
      } finally { done(); }
    });
  }

  // 008e9330 (thiscall): MATCH: its parts (008cdbf0), its record (+0x90),
  // its draws' log (+0x427a8), its two RANDOMs, its arrays
  def(0x008e9330, 0, 'void', (R, t) => {
    const m = R.m;
    t = u32(t);
    return ending(R, t, 0x00a86f9e, 7, (c, state) => {
      m.w32(t, 0x00c42ffc);
      c.A(0x008cdbf0, t);
      for (const o of [0x90, 0x427a8]) {
        const p = m.u32(u32(t + o));
        if (p !== 0) { c.X(p, 0, 1); m.w32(u32(t + o), 0); }
      }
      state(6);
      c.A(0x009827a0, u32(t + 0x427b8));
      m.w32(u32(t + 0x427ac), GONE);
      state(4);
      c.A(0x008e8ff0, u32(t + 0x4276c));
      state(3);
      c.A(0x009827a0, u32(t + 0x413d4));
      state(2);
      c.A(VEC_DTOR, null, u32(t + 0x204), 0xc, 0x64, NOTHING);
      state(1);
      c.A(0x008e8d60, u32(t + 0x4c));
      m.w32(u32(t + 0xc), DATE_VT);
      m.w32(t, GONE);
    });
  });

  // 0072a180 (thiscall on a player nobody made yet; a byte; ret 4): his
  // condition, in hundredths (or 0 .. 100 with the byte): less by the days
  // until his club's players come back, 40 at the most
  def(0x0072a180, 1, 'u32', (R, t, small) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const flag = (small & 0xff) !== 0;
    const done = seh(R, E, 0x00a73668);
    try {
      saveReg(R, u32(E - 0x20), 'edi');
      const r = regs(R, { edi: t });
      const c = caller(R, E - 0x20, r);
      m.w32(u32(E - 0x1c), 0);
      const team = m.u32(u32(t + 0xc)), TODAY = 0x00d54f98;
      const club = () => c.A(0x0074d2e0, team);
      const back = out => c.A(0x007a7360, c.under([u32(out)], club), u32(out));
      if (team === 0 || club() === 0 || c.A(0x0074d2f0, team) === 0 || c.a(0x00420d80, back(E - 0x14), TODAY) === 0) {
        h('a2f6');
        return flag ? 100 : 10000;
      }
      h('a1f3');
      save(R, E - 0x20, 'ebp', 'esi');
      c.esp = u32(E - 0x28);
      const d0 = back(E - 0x1c);
      m.w32(u32(E - 4), 0);
      let days = c.A(0x00975770, d0, TODAY) | 0;
      r.ebp = u32(days);
      m.w32(u32(E - 4), NONE);
      m.w32(u32(E - 0x1c), DATE_VT);
      if (days >= 0x28) { h('a234'); days = 0x28; r.ebp = 0x28; }
      let v = (Math.imul(days, 100) - div(Math.imul(Math.imul(i8(c.X(t, 0x11c)), days), 5), 40)) | 0;
      r.esi = u32(v);
      v = (v + div(Math.imul(Math.imul(i8(c.X(vb(m, t, 4), 0x174)), days), -5), 40)) | 0;
      v = v < 0 ? 0 : v > 0xdac ? 0xdac : v;
      return u32(flag ? 100 - div(v, 100) : 10000 - v);
    } finally { done(); }
  });

  // 008d2650 (cdecl): the shared text buffer at p given back: its byte
  // +0x10680 in the list 00eecadc
  def(0x008d2650, 1, 'void', (R, _, p) => {
    const m = R.m, E = R.sp, LIST = 0x00eecadc;
    p = u32(p);
    save(R, E, 'ebx', 'esi');
    const n = m.i16(u32(LIST + 8)), r = regs(R, { ebx: m.u32(u32(LIST + 8)), edi: p });
    if (n <= 0) return;                                          // untested
    saveReg(R, u32(E - 0xc), 'edi');
    const c = caller(R, E - 0xc, r);
    for (let i = 0; i < n; i++) {
      r.esi = i;
      const e = c.X(LIST, 0x24, i);
      if (e === p) { h('2680'); m.w8(u32(e + 0x10680), 0); return; }
    }
  });

  // 007b60b0 (thiscall on a fixture; k; ret 4): entry k of its list
  // (007b7bc0), when it is of the class 00d248a0; else 0
  def(0x007b60b0, 1, 'u32', (R, t, k) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    if (i8(k & 0xff) >= m.i8(u32(t + 0x78))) return 0;
    h('60be');
    saveReg(R, u32(E - 4), 'esi');
    const r = regs(R, { esi: 0 }), c = caller(R, E - 4, r);
    const e = c.A(0x007b7bc0, t, k, NONE);
    r.esi = e;
    if (e === 0 || c.x(e, 0x44) === 0) { h('60f3'); return 0; }
    return c.A(0x00a40114, null, e, 0, 0x00d10c74, 0x00d248a0, 0);
  });

  // ---- the round's results given out (0061acc0) ----------------------------------------

  // reads at an object: dword, u16, i16, u8, i8
  const rd = m => ({ D: (o, k) => m.u32(u32(o + k)), U: (o, k) => m.u16(u32(o + k)), W: (o, k) => m.i16(u32(o + k)),
    Y: (o, k) => m.u8(u32(o + k)), I: (o, k) => m.i8(u32(o + k)) });
  // the person with an id: the staff's list, or the list of the others; else 0
  const personOf = (c, id) => {
    const { D } = rd(c.m), all = D(0x00d54efc, 0);
    if ((id | 0) < (D(all, 0x14) | 0)) return c.X(u32(all + 0xc), 0x24, id);
    return (id | 0) < (D(D(all, 0), 8) | 0) ? c.X(D(all, 0), 0x24, id) : 0;
  };
  const NAT = 0x0074d2f0, GROUND = 0x0074f9c0;
  // a port's start: its entry esp, reads, a caller at esp with registers
  const start = (R, down, v) => {
    const m = R.m, E = R.sp, r = regs(R, v), c = caller(R, u32(E - down), r);
    c.m = m;
    return Object.assign({ m, E, r, c }, rd(m));
  };
  const FIGURES = u => u32((u - 4) & ~7);          // esp after `and esp, -8`

  // 0061acc0 (thiscall on the day's fixtures): each match played goes to
  // everybody who keeps something about it: the fixture lists (007ce230),
  // the cups, the money (005e38e0), the players (00617cd0), the managers
  // (00615cf0) ..., then the competitions and the day's lists end the round
  def(0x0061acc0, 0, 'u32', (R, t) => {
    t = u32(t);
    const { m, E, r, c, D, W, Y } = start(R, 0x12e8, { ebx: t });
    const done = seh(R, E, 0x00a67fc8);
    try {
      save(R, E - 0x12dc, 'ebx', 'esi', 'edi');
      const HAVE = 0x00d518dc, state = v => m.w32(u32(E - 4), v);
      const part = k => () => c.A(PART, null, m.u8(k));
      const parts = [() => c.A(0x00435a80, 0), part(0x00d0d30c), () => c.A(0x007ce490, 0), () => c.A(0x006c2d60, 0),
        () => c.A(0x00609100, 0), () => c.A(0x0066ddd0, 0), () => c.A(0x005d1740, 0), part(0x00d0d31c), part(0x00d0d30f),
        part(0x00d0d313), part(0x00d0d315), part(0x00d0d319), part(0x00d0d318), part(0x00d0d314), part(0x00d0d321), part(0x00d0d326)];
      r.esi = NONE;
      parts.forEach((f, i) => {
        if (i === 8) { save(R, E - 0x12e8, 'ebp'); c.esp = u32(E - 0x12ec); }
        if ((m.u32(HAVE) & (1 << i)) !== 0) return;
        h('acc0:make');
        m.w32(HAVE, m.u32(HAVE) | (1 << i));
        state(i);
        m.w32(u32(0x00d518d8 - 4 * i), f());
        state(NONE);
      });
      const G = u32(E - 0x12ec), keep = i => m.u32(u32(0x00d518d8 - 4 * i)), REC2 = u32(G + 0x24);
      c.A(0x008c4360, REC2);
      state(0x10);
      m.w32(u32(G + 0x18), 0x00adb880); m.w32(u32(G + 0x1c), NONE); m.w32(u32(G + 0x20), NONE);
      m.w8(u32(E - 4), 0x11);
      m.w8(u32(G + 0x14), c.A(0x009b08c0, REC2));
      m.w8(u32(t + 0x5c), 1);
      for (let i = 0; i < W(t, 0x54); i++) { h('b0c0'); r.esi = i; m.w8(u32(c.X(u32(t + 0x4c), 0x24, i) + 8), 0); }   // untested
      for (let i = 0; m.w32(u32(G + 0x10), i), i < W(t, 0x2c); i++) {
        r.ebp = i;
        const x = c.X(u32(t + 0x24), 0x24, i);
        r.esi = x;
        c.A(0x007b1d10, x, u32(G + 0x18));
        r.edi = c.A(0x005abc80, keep(14), u32(G + 0x18));
        if (r.edi !== 0) {                                       // a match that was watched: played again to its end
          h('b111');
          const s = r.edi, seen = () => D(s, 8), mt = r.ebp = c.A(0x005ac750, s);
          c.A(0x008e3100, seen(), 5, NONE, NONE, NONE, NONE);
          c.A(0x0061a120, t, seen(), mt);
          if (mt !== 0) c.X(mt, 0, 1);
          c.A(0x007b1af0, x, u32(D(seen(), 0x90) + 4));
          c.A(0x008c4450, REC2, D(seen(), 0x90));
          c.A(0x005abbf0, keep(14), s);
          r.ebp = i;
        } else if (D(x, 0x64) === NONE) {
          h('b184');                                             // untested
          c.A(0x0061a7e0, t, x, D(G, 0x14), 0, 0);
          continue;
        } else {
          const got = c.A(0x00617680, t, x);
          if (got !== 0) c.A(0x008c4450, REC2, got);
          else { h('b1b2'); if (c.a(0x007a6680, x, REC2) === 0) continue; }   // untested
        }
        for (const o of [0x10, 0x18]) { m.w16(u32(D(x, o) + 0xbc), W(x, 0x28)); m.w16(u32(D(x, o) + 0xbe), W(x, 0x2a)); }
        c.A(0x007ce230, keep(2), REC2);
        c.A(0x006cf400, keep(3), REC2);
        c.A(0x005db120, keep(8), REC2);
        c.A(0x00674530, keep(5), REC2);
        c.A(0x005d1de0, keep(6), REC2);
        c.A(0x005e38e0, keep(9), x, REC2);
        c.A(0x0060fa40, keep(4), x);
        c.A(0x00617cd0, t, REC2);
        c.A(0x0062ade0, keep(10), REC2);
        c.A(0x0062a750, keep(10), REC2);
        c.A(0x00640ed0, keep(11), REC2);
        c.A(0x006ada80, keep(12), REC2);
        c.A(0x00615cf0, keep(13), REC2);
        c.A(0x00654fa0, keep(15), REC2);
        c.A(0x005ed6a0, keep(7), REC2);
      }
      c.esp = u32(E - 0x12e8);
      r.ebp = R.regs && R.regs.ebp;
      r.edi = u32(t + 0x38);
      for (let i = 0; i < W(t, 0x40); i++) { r.esi = i; c.X(c.X(u32(t + 0x38), 0x24, i), 0xdc); }
      c.X(u32(t + 0x60), 0x18, 1, 1);
      c.X(keep(14), 0x2c);
      c.A(0x00608210, keep(4));
      c.A(0x00608220, keep(4));
      m.w32(u32(G + 0x18), GONE);
      state(NONE);
      c.A(0x008c3660, REC2);
      return DATE_VT;                                            // (what its destructor leaves in eax)
    } finally { done(); }
  });

  def(0x007ce490, 0, 'u32', R => {
    const { m, c } = start(R, 0, {});
    const p = c.A(PART, null, m.u8(0x00d0d30c));
    return p !== 0 ? m.u32(u32(p + 8)) : 0;
  });
  def(0x00609100, 0, 'u32', R => { const { m, c } = start(R, 0, {}); return c.A(PART, null, m.u8(0x00d0d31d)); });
  // 00617680 (thiscall; fixture): the match played for it (its two clubs)
  def(0x00617680, 1, 'u32', (R, t, x) => {
    const { E, r, c, D, W } = start(R, 0x10, {});
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const n = W(D(t, 0x34), 8);
    r.edi = t; r.ebx = n; r.ebp = x;
    for (let i = 0; i < n; i++) {
      r.esi = i;
      const e = c.X(D(t, 0x34), 0x24, i);
      if (e !== 0 && D(e, 0x14) === D(x, 0x10) && D(e, 0x1c) === D(x, 0x18)) return e;
    }
    return 0;
  });

  // 007ce230 (thiscall on the season; the match's record): the fixture
  // moves to the results, the competition and the four books take it
  def(0x007ce230, 1, 'void', (R, t, rec) => {
    const { E, c, D } = start(R, 8, { edi: t, esi: rec });
    save(R, E, 'esi', 'edi');
    c.A(0x007da9c0, t, rec);
    c.X(D(rec, 8), 0x18, rec);
    c.A(0x007cba20, D(t, 0x5d8), rec);
    c.A(0x007fc6a0, D(t, 0x5f4), rec);
    c.A(0x007db830, D(t, 0x5e8), rec);
    c.A(0x0080c710, D(t, 0x5ec), rec);
    const n = c.X(D(rec, 8), 0x100);
    const o = n !== 0 ? D(n, 0x28) : 0, list = o !== 0 ? D(o, 0x50) : 0;
    if (list !== 0) { h('e294'); c.X(list, 0x10, u32(rec + 4)); }   // untested
  });

  // both clubs' competitions ready (vf 0x18): the fixture's own table
  // (007af630's byte +0x2c), else the byte 00d25c34
  const table = (c, x) => {
    const { D, Y } = rd(c.m);
    const has = k => (c.X(D(D(x, k), 0x1c), 0x18) & 0xff) !== 0;
    if (has(0x10) && has(0x18)) return Y(c.A(0x007af630, x), 0x2c);
    h('d25c34');                                                 // untested
    return c.m.u8(0x00d25c34);
  };
  const sameClubs = (D, e, x) => D(e, 0x10) === D(x, 0x10) && D(e, 0x18) === D(x, 0x18);
  def(0x007d5850, 1, 'u8', (R, t, x) => {
    const { E, c } = start(R, 4, { esi: x });
    save(R, E, 'esi');
    return table(c, x);
  });
  // 007d8160: a fixture among the day's of its table
  def(0x007d8160, 1, 'u32', (R, t, x) => {
    const { m, E, r, c, D, W } = start(R, 0xc, { esi: t, edi: x });
    save(R, E, 'ebx', 'esi', 'edi');
    m.w8(u32(E + 4), table(c, x));
    const list = c.A(0x007d7150, t, u32(x + 0x24), D(E, 4));
    r.esi = list;
    for (let i = 0; i < W(list, 8); i++) {
      r.ebx = i;
      const e = c.X(list, 0x24, i);
      if (sameClubs(D, e, x)) return e;
    }
    return 0;
  });
  // 007d6f10: a fixture taken out of its day's list
  def(0x007d6f10, 2, 'u8', (R, t, x) => {
    const { E, r, c, D, U, W } = start(R, 0x10, { ebx: t, esi: x });
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    while (U(x, 0x2a) !== U(t, 0x5ba)) {
      // another season's: the next of the tables (+0x5c0), begun if need be
      h('6f30');                                                   // untested
      const next = D(t, 0x5c0);
      if (U(next, 0x5ba) !== U(x, 0x2a)) c.A(0x007d6e50, next, U(x, 0x2a));
      t = r.ebx = D(t, 0x5c0);
    }
    r.edi = W(x, 0x28);
    const list = () => D(D(t, 4 * W(x, 0x28)), 4 * i8(table(c, x)));
    const l = list();
    r.edi = l;
    for (let i = 0; i < W(l, 8); i++) {
      r.ebp = i;
      const e = c.X(l, 0x24, i);
      if (!sameClubs(D, e, x) || D(e, 4) !== D(x, 4)) continue;
      r.edi = lo16(l, W(x, 0x28));                                 // 007d6fd8 (mov di)
      c.X(list(), 0x10, i, 1, 1);
      return 1;
    }
    return 0;
  });
  // 007da9c0 (thiscall; record): the fixture leaves its list and comes
  // back with its result, as a new object
  def(0x007da9c0, 1, 'u8', (R, t, rec) => {
    const { m, E, r, c, D, U, W } = start(R, 0x20, { ebp: t });
    const x = u32(rec + 4);
    const done = seh(R, E, 0x00a7b7fb);
    try {
      save(R, E - 0x10, 'ebx', 'ebp', 'esi', 'edi');
      r.edi = x;
      m.w32(u32(E + 4), x);
      const p = c.A(NEW, null, 0x74);
      m.w32(u32(E - 0x10), p);
      m.w32(u32(E - 4), 0);
      if (p === 0) no(0x007daa4a);
      r.esi = p; r.ebx = 0;
      c.A(0x007b24f0, p);
      for (let i = 0; i < 0x74; i += 4) m.w32(u32(p + i), D(x, i));
      r.ebx = p; r.esi = x;
      m.w32(u32(E - 4), NONE);
      const e = c.A(0x007d8160, t, x);
      if (c.a(0x007d6f10, t, e, 1) === 0) { h('aafc'); return 0; }   // untested
      if (U(p, 0x2a) !== U(t, 0x5ba)) no(0x007daac2);
      const k = i8(c.A(0x007d5850, t, p));
      c.X(D(D(t, 4 * W(x, 0x28)), 4 * k), 4, p);
      m.w8(u32(t + 0x5b8), 1);
      return 1;
    } finally { done(); }
  });
  // 007b63c0 (thiscall on a competition; record): the stage takes the result
  def(0x007b63c0, 1, 'void', (R, t, rec) => {
    const { m, E, c, D, Y, I } = start(R, 0x20, { esi: t, ebp: rec, edi: u32(rec + 4), ebx: 0 });
    save(R, E - 0x10, 'ebx', 'ebp', 'esi', 'edi');
    const G = u32(E - 0x20), at4 = u32(rec + 4);
    m.w8(u32(G + 0x14), 0); m.w8(u32(G + 0x10), 0);
    m.w32(u32(G + 0x1c), 0); m.w32(u32(G + 0x18), 0);
    if (Y(rec, 0x4c) === 0xff || I(rec, 0x4c) >= I(t, 0x78)) return;
    h('63ee');                                                   // untested
    m.w8(u32(t + 0x8c), 1);
    m.w8(u32(E + 4), Y(at4, 0x48));
    c.X(c.X(u32(t + 0x70), 0x24, D(E, 4)), 4, at4, u32(G + 0x14), u32(G + 0x10), u32(G + 0x1c), u32(G + 0x18));
    if (D(t, 0x90) !== 0) c.A(0x007f0da0, D(t, 0x90), rec, D(G, 0x14), D(G, 0x10));
    if (D(t, 0x84) !== 0) c.A(0x007c5470, D(t, 0x84), rec, D(G, 0x1c), D(G, 0x18));
  });
  // 007b6470: a competition's stages that wait are told the round is over
  def(0x007b6470, 0, 'void', (R, t) => {
    const { m, E, r, c, D, Y, I } = start(R, 0x14, { ebp: t, edi: u32(t + 0x70) });
    save(R, E - 4, 'ebx', 'ebp');
    m.w32(u32(E - 4), u32(t & ~0xff));
    if (I(t, 0x78) <= 0) return;
    h('6482');                                                   // untested
    save(R, E - 0xc, 'esi', 'edi');
    for (let i = 0; i < I(t, 0x78); i++) {
      r.ebx = lo(u32(r.ebx || 0), i);                            // (the caller's upper bytes go on)
      const e = c.X(u32(t + 0x70), 0x24, D(E, -4));
      r.esi = e;
      if (e !== 0 && c.x(e, 0x48) === 0 && Y(e, 0xa) !== 0) c.X(e, 0x68);
      m.w8(u32(E - 4), i + 1);
    }
  });

  // ---- bans (007fc6a0 and below)

  // 007fc6a0 (thiscall; record): each club's rules, then each of its
  // players who played or was booked
  def(0x007fc6a0, 1, 'void', (R, t, rec) => {
    const { m, E, r, c, D, Y, I } = start(R, 0x20, { ebx: u32(rec + 4), esi: t });
    save(R, E - 0x10, 'ebx', 'ebp', 'esi', 'edi');
    const G = u32(E - 0x20), x = u32(rec + 4), wd = (k, v) => m.w32(u32(G + k), v);
    wd(0x14, u32(rec + 0x66c)); wd(0x18, t); wd(0x10, u32(x + 0x10)); wd(0x1c, 2);
    for (let s = 0; s < 2; s++) {
      const club = D(D(G, 0x10), 0);
      r.edi = club;
      const rule = c.A(0x007f9ec0, t, x, club);
      r.ebp = rule;
      if (rule !== 0) {
        h('c6e9');
        c.A(0x007fbe80, t, x, rule, club);
        let q = D(G, 0x14);
        for (let n = 0; n < 0x17; n++, q = u32(q + 0x40)) {
          m.w8(u32(E + 4), n);
          r.esi = q;
          if ((n > 0xa && Y(q, 0x1b) === 0) || (D(q, 0) | 0) < 0) continue;
          const who = personOf(c, D(q, 0));
          const p = who !== 0 ? c.A(PLAYER, who) : 0;
          if (p !== 0) c.A(0x007fc490, D(G, 0x18), p, club, u32(q - 4), x, rule);
        }
        m.w8(u32(E + 4), 0x17);
        r.esi = t;
      }
      wd(0x10, D(G, 0x10) + 8); wd(0x14, D(G, 0x14) + 0x688); wd(0x1c, D(G, 0x1c) - 1);
    }
  });
  // 007f9ec0 (thiscall; fixture, club): the ban rule for the club in this
  // competition, 0 when there is none
  def(0x007f9ec0, 2, 'u32', (R, t, x, club) => {
    const { m, E, r, c, D, Y, I } = start(R, 8, {});
    save(R, E, 'ebx', 'edi');
    const season = c.A(PART, null, m.u8(0x00d0d30c));
    r.ebx = season; r.edi = x;
    if (I(D(x, 4), 0x68) < 0) return 0;
    h('9ee9');
    save(R, E - 8, 'esi');
    c.esp = u32(E - 0xc);
    r.esi = club;
    if (c.A(NAT, club) === 0) return 0;
    let o;
    if (c.x(D(x, 4), 0x58) !== 0 && club !== 0) {
      if (Y(club, 0x24) === 1) o = c.A(0x007af130, season, 1);   // untested
      else o = c.X(c.A(NAT, club), 0x20, 1);
    } else { h('9f2c'); o = c.X(D(x, 4), 0x100); }               // untested
    if (o === 0) return 0;
    const g = D(o, 0x28), k = I(D(x, 4), 0x68);
    if (k >= I(g, 0x3c)) return 0;
    m.w8(u32(E + 4), k);
    return c.X(u32(g + 0x34), 0x24, D(E, 4));
  });
  // 007fbe80: the bans served by the club's players (not for a friendly)
  def(0x007fbe80, 3, 'void', (R, t, x, rule, club) => {
    const { m, E, r, c, D, U, Y } = start(R, 0xc, { esi: club });
    save(R, E - 8, 'esi');
    m.w32(u32(E - 8), t);
    if (D(club, 0x20) !== 0) return;
    if (c.x(D(x, 4), 0x58) !== 0) return;
    save(R, E - 0xc, 'ebx', 'ebp', 'edi');
    c.esp = u32(E - 0x18);
    if (Y(club, 0x24) === 1) {
      // a national team: every player of its nation who was not picked
      // elsewhere (vf 0x68 of the person)
      const n = D(D(D(0x00d54efc, 0), 0), 8) | 0, land = D(club, 0x1c);   // (the list's own count: 007fbec0)
      m.w32(u32(E + 0xc), land);
      r.ebp = rule; r.ebx = n;
      for (let i = 0; i < n; i++) {
        r.edi = i;
        const w = personOf(c, i), p = w !== 0 ? c.A(PLAYER, w) : 0;
        r.esi = p;
        if (p === 0 || c.X(vb(m, p, 4), 0x60) !== land) continue;
        if (c.x(vb(m, p, 4), 0x68) !== 0) { h('bf44'); c.A(0x007faff0, D(E, -8), p, x, rule); }
      }
      return;
    }
    const cl = r.ebx = D(club, 0x1c);
    m.w8(u32(E + 0xc), 0);
    for (let k = 0; k < i8(Y(cl, 0x60)); m.w8(u32(E + 0xc), ++k)) {
      const team = c.X(u32(cl + 0x58), 0x24, m.u32(u32(E + 0xc))), n = U(team, 0x64);
      m.w32(u32(E - 4), n);
      r.ebp = u32(team + 0x5c);
      for (let i = 0; i < i16(n); i++) {
        r.edi = i;
        const e = c.X(u32(team + 0x5c), 0x24, i);
        if (e === 0) continue;
        const p = r.esi = c.A(PLAYER, vb(m, e, 4));
        if (p !== 0 && c.X(vb(m, p, 4), 0x98) === cl) c.A(0x007faff0, D(E, -8), p, x, m.u32(u32(E + 8)));
      }
    }
  });
  // 007fc490 (thiscall; player, club, his line of the record, fixture,
  // rule): a card counted against him, or by the rule's kind his count
  def(0x007fc490, 5, 'void', (R, t, p, club, q, x, rule) => {
    const { m, E, r, c, D, Y } = start(R, 8, {});
    m.w32(u32(E - 4), t);
    save(R, E - 4, 'esi');
    const COUNT = 0x0076be10;
    if (Y(q, 0x19) === 0 && Y(q, 0x1a) === 0) {
      const kind = Y(rule, 8);
      if (kind !== 3 && kind !== 2) return;
      h('c4bb');                                                 // untested
      m.w8(u32(E + 0xc), Y(rule, 0));
      const e = c.A(COUNT, p, D(E, 0xc));
      if (e === 0) return;
      if (kind === 2) { m.w16(u32(e + 8), rd(m).U(e, 8) << 1); return; }
      r.esi = e;
      m.w8(u32(e + 8), (Y(e, 8) << 1) | 1);
      if (i8(c.A(0x007a5e20, e)) < 5) return;
      if (Y(e, 5) !== 0) m.w8(u32(e + 5), Y(e, 5) - 1);
      m.w8(u32(e + 8), 0);
      return;
    }
    h('c536');
    r.esi = rule;
    save(R, E - 8, 'ebx', 'edi');
    r.ebx = p;
    c.esp = u32(E - 0x10);
    m.w8(u32(E + 0x14), Y(rule, 0));
    let e = c.A(COUNT, p, D(E, 0x14));
    r.edi = e;
    if (e === 0) {
      h('c558');
      e = c.A(0x007a5b40, null, c.A(0x007fccb0, rule));
      r.edi = e;
      m.w8(u32(e + 4), Y(rule, 0));
      c.A(0x007692a0, p, e);
    }
    save(R, E - 0x10, 'ebp');
    r.ebp = x;
    c.esp = u32(E - 0x14);
    if (c.a(0x007f8690, t, p, club, q, x, rule) !== 0) return;
    if (D(x, 4) !== 0 && c.x(D(x, 4), 0x58) === 0) { h('c5a6'); c.A(0x007fb3a0, t, p, club, e, q, x, rule); }   // untested
    c.A(0x007fb8a0, t, p, club, e, q, x, rule);
  });
  // 007fccb0: a rule's kind of count
  def(0x007fccb0, 0, 'u8', (R, t) => [0, 1, 2, 0, 1, 3, 1][R.m.u8(u32(t + 8))] || 0);
  def(0x007692a0, 1, 'u32', (R, t, e) => V(R, R.sp, regs(R, {}), u32(t + 0x94), 4, e));
  // 007f8690: sent off (0xc in the line's +0x1b or +0x1c): all he had is
  // struck out for one ban in days
  def(0x007f8690, 5, 'u8', (R, t, p, club, q, x, rule) => {
    const E = R.sp, done = seh(R, E, 0x00a7d344);
    R.m.w8(u32(E - 0xed), 0);
    try {
      if (R.m.u8(u32(q + 0x1b)) === 0xc || R.m.u8(u32(q + 0x1c)) === 0xc) return sentOff(R, E, u32(p), u32(club), u32(x), u32(rule));
    } finally { done(); }
    return 0;
  });
  function sentOff(R, E, p, club, x, rule) {
    const m = R.m, S = u32(E - 0x100), DATE_VT = 0x00ab53bc, STR_VT = 0x00ab534c, K = u32(E - 0xec), st = v => m.w32(u32(E - 4), v);
    h('86de');                                                   // untested
    save(R, E - 0xf0, 'ebx', 'edi');
    const r = regs(R, { edi: p }), c = caller(R, u32(E - 0xf8), r);
    let k = i8(c.A(0x0076bec0, p) - 1);
    r.ebx = lo(r.ebx === undefined ? 0 : r.ebx, k);
    m.w8(K, k);
    for (; k > -1; r.ebx = lo(r.ebx, --k), m.w8(K, k)) {
      const b = c.A(0x00769350, p, m.u32(K));
      if (b !== 0) c.A(0x0076be70, p, b);
    }
    save(R, E - 0xf8, 'ebp', 'esi');
    c.esp = S;
    const raw = c.A(NEW, null, 0x28);
    m.w32(K, raw);
    st(0);
    r.esi = 0;
    const ban = r.ebp = raw !== 0 ? c.A(0x00782a40, raw) : 0;
    st(NONE);
    if (ban === 0) return 0;
    m.w16(u32(ban + 8), 0x5a);
    m.w8(u32(ban + 0xa), 4);
    m.w16(u32(ban + 0xc), 0);
    m.w16(u32(ban + 0x16), m.u16(0x00d54f9e)); m.w16(u32(ban + 0x14), m.u16(0x00d54f9c));
    m.w8(u32(ban + 0x24), 3);
    const rec = r.esi = c.A(NEW, null, 0x3c);
    r.ebx = 0;
    if (rec === 0) return 0;
    const set = (k2, v) => m.w32(u32(rec + k2), v);
    set(0, 0x00af2e54); set(4, DATE_VT); m.w16(u32(rec + 0xa), 0x76c); m.w16(u32(rec + 8), 0);
    set(0x18, NONE); set(0x10, 0x00ae0f88); set(0x14, 0x00ae0f78);
    for (const k2 of [0x1c, 0x20, 0x24, 0x30, 0x2c]) set(k2, 0);
    set(0xc, NONE);
    c.A(0x007b2290, x, club, rec);
    const was = m.u32(u32(ban + 0x20));
    if (was !== 0) c.X(was, 0, 1);
    m.w32(u32(ban + 0x20), rec);
    // the season of his club's competition: longer when it ends soon
    const his = () => c.X(vb(m, p, 4), 0x90), D = u32(S + 0x14);
    if (his() !== 0 && m.u32(u32(his() + 0x30)) !== 0 && c.x(m.u32(u32(his() + 0x30)), 0x1c, 1) !== 0) {
      r.esi = DATE_VT;
      m.w32(D, DATE_VT); m.w16(u32(D + 6), 0x76c); m.w16(u32(D + 4), 0);
      st(1);
      if (c.x(m.u32(u32(his() + 0x30)), 0xec, D, NONE) !== 0 && (c.A(0x00975ee0, D, u32(ban + 0x10)) | 0) < 0x50) m.w16(u32(ban + 8), 0xb4);
      st(NONE);
      m.w32(D, DATE_VT);
    }
    m.w8(u32(ban + 4), m.u8(rule));
    c.A(0x00782910, u32(ban + 0x18), 0x19);
    c.A(0x007692b0, p, ban, u32(S + 0x13));
    const MSG = u32(S + 0x1c);
    c.A(0x0064a680, MSG);
    r.esi = club;
    st(2);
    const rest = [ban, 0, 0, 2, club, 0, 0];
    const who = c.under(rest, () => c.A(0x007ce5c0, vb(m, p, 4)));
    c.A(0x00558520, MSG, who, ...rest);
    if (club !== 0) c.A(0x0064fd50, c.under([MSG, club, 0], () => c.A(PART, null, m.u8(0x00d0d30e))), MSG, club, 0);
    if (m.u8(u32(S + 0x13)) !== 0) c.X(ban, 0, 1);
    m.w32(u32(S + 0xa4), STR_VT); m.w32(u32(S + 0x90), STR_VT);
    st(NONE);
    m.w32(MSG, 0x00bfad74); m.w32(u32(MSG + 4), 0x00bfad68);
    for (const k2 of [0xd0, 0x94, 0x80]) m.w32(u32(S + k2), DATE_VT);
    c.A(0x004b33e0, MSG);
    return 1;
  }
  // 007fb8a0: his yellow cards of the match (+0x1a)
  def(0x007fb8a0, 6, 'void', (R, t, p, club, e, q) => {
    const { m, E, c } = start(R, 0x140, { esi: R.regs && R.regs.esi });
    const done = seh(R, E, 0x00a7d4cf);
    try {
      save(R, E - 0x138, 'ebp', 'esi');
      m.w32(u32(E - 0x134), t);
      c.A(0x0074b770, u32(E - 0x11c));
      m.w32(u32(E - 0x11c), 0x00bfa4d4); m.w32(u32(E - 0x118), 0x00bfa4c8);
      for (const k of [0xfc, 0xf8, 0xf4, 0xf0, 4]) m.w32(u32(E - k), 0);
      if (m.u8(u32(q + 0x1a)) !== 0) (node ? require('./game-day-d22.js') : root.CMGameDayD22).cards(R, E, t, p, club, e, q, m.u32(u32(E + 0x14)), m.u32(u32(E + 0x18)));
    } finally { done(); }
  });
  // 007db830 (thiscall; record): a competition that counts who played: one
  // more in each player's own rule for the club
  def(0x007db830, 1, 'void', (R, t, rec) => {
    const { m, E, r, c, D, Y, I } = start(R, 0x14, { esi: u32(rec + 4), edi: rec });
    save(R, E - 0xc, 'esi', 'edi');
    const o = c.A(0x007fd140, u32(rec + 4));
    m.w32(u32(E - 8), o);
    if (o === 0 || (Y(o, 2) & 1) === 0) return;
    h('b859');                                                   // untested
    save(R, E - 0x14, 'ebx', 'ebp');
    c.esp = u32(E - 0x1c);
    m.w32(u32(E + 4), u32(rec + 0x14));
    for (let s = 0; s < 2; s++) {
      m.w32(u32(E - 0xc), 2 - s);
      const club = D(rec, 0x14 + 8 * s);
      r.ebp = u32(rec + 0x66c + 0x688 * s);
      if (Y(club, 0x24) === 0) {
        const cl = c.A(0x0074d2e0, club);
        r.edi = cl;
        for (let n = 0, q = r.ebp; n < 0x17; n++, q = u32(q + 0x40)) {
          r.esi = q; r.ebx = n;
          if (D(q, 0) === NONE || (n >= 0xb && I(q, 0x1b) <= 0)) continue;
          const who = personOf(c, D(q, 0));
          const p = who !== 0 ? c.A(PLAYER, who) : 0;
          if (p === 0) continue;
          c.X(p, 0x54, cl, u32(I(D(E, -8), 3)), u32(E - 4));
          const v = D(E, -4);
          if (v !== 0) m.w8(u32(v + 3), Y(v, 3) + 1);
        }
      }
      m.w32(u32(E + 4), D(E, 4) + 8);
    }
    m.w32(u32(E - 0xc), 0);
  });
  // 0080c710 (thiscall; record): national teams' matches only
  def(0x0080c710, 1, 'void', (R, t, rec) => {
    const { m, E, r, c, D, U, W, Y } = start(R, 0x2c, { esi: u32(rec + 4) });
    save(R, E - 0x1c, 'ebx', 'esi', 'edi', 'ebp');
    const x = u32(rec + 4), wd = (k, v) => m.w32(u32(E - k), v), wb = (k, v) => m.w8(u32(E - k), v), LAND = 0x0074d2f0, COUNTS = 0x007b1b30;
    wd(4, t);
    wb(0x1c, 0); wd(0x14, x); wb(0x1b, 0);
    let q0 = u32(rec + 0x68a);
    wd(8, q0); wd(0xc, u32(rec + 0x14));
    for (let s = 0; s < 2; s++) {
      const club = D(rec, 0x14 + 8 * s);
      r.ebp = club;
      if (Y(club, 0x24) === 1) {
        if (c.a(COUNTS, x) !== 0) { h('c75c'); const n = c.A(LAND, club); m.w16(u32(n + 0x148), U(n, 0x148) + 1); wb(0x1c, 1); }
        else if (c.a(0x007b1b60, x) !== 0) { h('c777'); wb(0x1c, 1); }   // untested
        wb(0x19, c.a(0x007b1b90, x, club));
        wb(0x1a, 0);
        let q = q0;
        wd(0x10, q);
        for (let i = 0; i < 0x17; i++, q = u32(q + 0x40), wb(0x1a, i), wd(0x10, q)) {
          r.ebx = q;
          if ((i > 0xa && Y(q, -3) === 0) || D(q, -0x1e) === NONE) continue;
          const who = r.edi = personOf(c, D(q, -0x1e));
          if (who === 0) continue;
          const p = r.esi = c.A(PLAYER, who);
          if (p === 0) continue;
          const land = r.ebx = c.X(vb(m, p, 4), 0x60);
          if (land !== c.A(LAND, club) && Y(E, -0x19) !== 0) { h('c80e'); c.A(0x00762230, vb(m, p, 8), c.A(LAND, club)); }   // untested
          if (Y(E, -0x1c) === 0) { r.ebx = q; continue; }        // untested
          const caps = c.x(vb(m, p, 4), 0x68);
          r.ebx = x;
          if (caps === 0 && c.a(COUNTS, x) !== 0) {
            // his first one
            h('c85d');                                           // untested
            const part = c.A(PART, null, m.u8(0x00d0d326));
            c.A(0x0065c0d0, part, who, D(x, 0x10 + (Y(E, -0x1b) === 0 ? 8 : 0)));
          }
          const y = vb(m, p, 8), of = c.a(COUNTS, x) !== 0 ? 0x24 : 0x25;
          if (of === 0x25) h('c8af');                            // untested
          m.w8(u32(y + of), Y(y, of) + 1);
          m.w8(u32(y + of + 2), Y(y, of + 2) + Y(q, -0x14));
          r.ebx = q;
          // against his reputations: only when one is 500 under the side's
          const rep = W(club, 0x48), of_ = k => i16(c.X(p, k)), under = k => of_(k) < rep - 0x1f4;
          if (c.a(COUNTS, x) !== 0 && (under(0x10) || under(0x14) || under(0xc))) {
            of_(0x10); of_(0x14); of_(0xc);
            let f = Y(q, -3) !== 0 ? 2 : 4;
            if (f === 2) h('c95c');                              // untested
            const mark = Y(q, 0), goals = Y(q, -0x14), more = Y(q, -0xe);
            f += mark <= 4 ? -4 : mark === 5 ? -2 : mark === 7 ? 1 : mark === 8 ? 2 : mark === 9 ? 3 : mark === 0xa ? 4 : 0;
            if (goals >= 1) { h('c9d3'); wd(0x10, goals); f += goals + goals; }   // untested
            if (more >= 1) { h('c9ef'); wd(0x10, more); f += more; }
            wf32(m, u32(E - 0x18), f);
            if (!(f < 1)) {
              for (const [k, g] of [[0x10, 0x0076adf0], [0x14, 0x0076ae50], [0xc, 0x0076ae90]]) {
                if (!under(k)) continue;
                const d = i16(rep - of_(k));
                if (d <= 0x1f4) continue;
                h('d' + k.toString(16));
                wd(0x10, d);
                const v = ftol(f * f32(m, 0x00bfd98c) * d);
                c.A(g, p, i16(v) > 0x64 ? v : 0x64);
              }
            }
          }
          c.A(0x0076bf70, p, U(c.A(LAND, club), 0x148));
        }
      }
      q0 = u32(q0 + 0x688);
      wb(0x1b, s + 1); wd(0xc, u32(rec + 0x1c + 8 * s)); wd(8, q0);
    }
    r.edi = u32(rec + 0x24); r.ebx = q0; r.esi = x;
    if (c.a(COUNTS, x) !== 0) { h('cb9d'); c.esp = u32(E - 0x28); c.A(0x008b8fb0, u32(t + 0x24), rec); }
    for (let s = 0; s < 2; s++) {
      // the day of the match is not before the side's own date: two bytes to 0
      const club = D(rec, 0x14 + 8 * s);
      if (Y(club, 0x24) !== 1) continue;
      const a = U(club, 0xde), b = U(x, 0x2a);
      if (a < b || (a === b && W(club, 0xdc) <= W(x, 0x28))) { h('cbe8'); m.w8(u32(club + 0xe2), 0); m.w8(u32(club + 0xe1), 0); }   // untested
    }
  });
  // 005db120 (thiscall; record): friendlies and national teams say nothing
  def(0x005db120, 1, 'void', (R, t, rec) => {
    const { m, E, r, c, D, U, W, Y, I } = start(R, 0x3c, { ebp: R.regs && R.regs.ebp });
    const S = u32(E - 0x3c), wd = (k, v) => m.w32(u32(S + k), v), wb = (k, v) => m.w8(u32(S + k), v);
    save(R, E - 0x2c, 'ebx', 'ebp', 'esi', 'edi');
    const x = u32(rec + 4), JOB = 0xe4;
    wd(0x34, t); wb(0x13, 0);
    for (let s = 0; s < 2; wb(0x13, ++s)) {
      const club = D(x, 0x10 + 8 * s);
      wd(0x30, s); wd(0x14, club);
      if (club === 0) continue;
      r.esi = club;
      let cl = 0, squad = 0;
      if (c.A(0x0074d2e0, club) !== 0) { cl = c.A(0x0074d2e0, club); wd(0x18, cl); squad = D(c.A(0x0074d2e0, club), 0xd0); } else wd(0x18, 0);
      wd(0x28, squad);
      if (D(club, 0x20) !== 0) { h('b189'); continue; }          // untested
      if (x !== 0 && D(x, 4) !== 0 && c.x(D(x, 4), 0x58) !== 0) continue;
      if (D(rec, 8) !== 0) c.X(D(rec, 8), 0x110, club);
      // the lists of the club's teams, or the side's own list
      const teams = (at_, f) => {
        if (cl === 0) { f(club); return; }
        wb(at_, 0);
        for (let k = 0; k < I(cl, 0x60); wb(at_, ++k)) { const l = c.X(u32(cl + 0x58), 0x24, m.u32(u32(S + at_))); if (l !== 0) f(l); }
      };
      const each = (l, f) => {
        for (let i = 0; i16(i) < W(l, 0x64); i++) {
          const e = r.esi = c.X(u32(l + 0x5c), 0x24, i);
          if (e === 0) no(0x005db21f);
          f(e, vb(m, e, 4));
        }
      };
      // nobody of them has played yet (bit 1 of his byte +0x10)
      teams(0x20, l => each(l, (e, p) => m.w8(u32(p + 0x10), Y(p, 0x10) & 0xfd)));
      wd(0x1c, 0);
      for (let i = 0; i < 0x17; wd(0x1c, ++i)) {
        const q = u32(rec + 0x688 * s + 0x685 + (i << 6));
        r.ebp = q;
        if (D(q, -0x19) === NONE) continue;
        const who = r.esi = personOf(c, D(q, -0x19)), HIRED = 0x007220f0;
        if (who === 0 || c.A(HIRED, who) === 0 || c.X(c.A(HIRED, who), 0x80) === 0 || c.x(who, 0x144) !== 0) continue;
        const job = r.edi = Y(club, 0x24) === 0 ? c.X(who, JOB, club) : 0;
        if (i >= 0xb && Y(q, 2) === 0) continue;
        if (job !== 0) {
          m.w8(u32(who + 0x10), Y(who, 0x10) | 2);
          c.A(0x005d9040, t, who, job, squad, u32(q - 0x1d));
        }
        // the minutes he played, of ninety, in tenths
        let mins;
        if (i < 0xb) mins = I(q, 0) === 0 ? 0x5a : I(q, 0); else { h('b3aa'); mins = i8(0x5a - Y(q, 2)); }
        if (mins <= 0) { h('b3b5'); mins = 1; }                   // untested
        r.ebx = lo(r.ebx, mins);
        const tenths = div(mins * 10, 90);
        if (Y(club, 0x24) === 1) {
          if (c.A(PLAYER, who) === 0) continue;
          const p = r.edi = c.A(PLAYER, who);
          m.w8(u32(p + 0x84), Y(p, 0x84) + tenths);
          if (i8(c.X(c.A(PLAYER, who), 0x1a0)) > 0x64) { h('b417'); m.w8(u32(c.A(PLAYER, who) + 0x84), 0x64); }   // untested
        } else if (job !== 0) {
          const have = I(job, 0x24);
          wb(0x38, tenths);
          if (have > 0x32) { h('b452'); c.A(0x00762820, job, m.u32(u32(S + 0x38))); }   // untested
          else {
            if (have + tenths > 0x32) h('b46d');                 // untested
            wb(0x2c, have + tenths > 0x32 ? 0x32 : have + tenths);
            c.A(0x00762860, job, m.u32(u32(S + 0x2c)));
          }
          m.w8(u32(job + 0x33), 0); m.w8(u32(job + 0x32), Y(job, 0x32) + 1);
        }
      }
      // those who did not play
      teams(0x24, l => {
        if (cl !== 0) wd(0x28, l);
        each(l, (e, p) => {
          const job = r.edi = c.X(p, JOB, club);
          if (job === 0 || (Y(p, 0x10) & 2) !== 0) return;
          const old = i8(c.X(p, 0x28, 0)) > 0x17 && i8(c.X(p, 0x16c)) < 0xf;
          if (old) h('b57f');                                    // untested
          c.A(0x00762820, job, old ? -4 : -3);
          if (c.x(e, 0x20) !== 0 || i16(c.X(e, 0x160, 0)) < 0x5a || c.x(e, 0x3c, 0x00d54f98) !== 0) return;
          if (D(x, 4) !== 0 && c.x(e, 0x60, D(x, 4), 0, 0) !== 0) return;
          h('b5d7');                                             // untested
          const n = Y(job, 0x33);
          m.w8(u32(job + 0x32), 0); m.w8(u32(job + 0x33), n + 1);
        });
      });
    }
  });

  // ---- a player's promise of a move, his form, the money -----------------------------------

  // a list's vf 0x10 (item, its vf 0x28 called, 0: the last one takes its
  // place): 009d0a50, counted in a dword
  def(0x009d0a50, 3, 'u32', (R, t, i, del, keep) => {
    const { m, E, r, c, D } = start(R, 0xc, { esi: t, edi: i, ebx: del });
    save(R, E, 'ebx', 'esi', 'edi');
    i = u32(i);
    if ((del & 0xff) !== 0) c.X(t, 0x28, u32(D(t, 4) + 4 * i));
    const last = u32(D(t, 8) - 1);
    if ((keep & 0xff) === 0 && i !== last) {
      h('0a77');                                                 // untested
      const b = D(t, 4), x = D(b, 4 * i);
      m.w32(u32(b + 4 * i), D(b, 4 * last));
      m.w32(u32(b + 4 * last), x);
      save(R, E - 0xc, 'ebp');
      c.esp = u32(E - 0x10);
      return c.X(t, 0x10, last, del, 0);
    }
    for (let k = i | 0; k < ((D(t, 8) - 1) | 0); k++) m.w32(u32(D(t, 4) + 4 * k), D(D(t, 4), 4 * k + 4));
    m.w32(u32(t + 8), D(t, 8) - 1);
    return D(t, 8);
  });
  // 0060fa40 (thiscall; fixture): what waited for one of its clubs' next
  // match: the talks (+0x3c), then the players' moods (+0x4c)
  def(0x0060fa40, 1, 'void', (R, t, x) => {
    const { m, E, r, c, D, W, U, Y } = start(R, 0x18, { ebp: t, edi: x });
    save(R, E - 8, 'ebp', 'edi');
    if (x === 0) return;
    const a = D(x, 0x10), b = D(x, 0x18);
    m.w32(u32(E - 8), a);
    m.w32(u32(E - 4), b);
    if (a === 0 || b === 0) return;
    save(R, E - 0x10, 'ebx', 'esi');
    const TALKS = u32(t + 0x3c), MOODS = u32(t + 0x4c);
    let i = (D(t, 0x44) - 1) | 0;
    m.w32(u32(E + 4), i);
    r.esi = TALKS;
    for (; i >= 0; i--) {
      r.ebx = u32(i);
      const e = c.X(TALKS, 0x24, i);
      if (e !== 0 && D(e, 0) !== 0) {
        const team = D(e, 8);
        if (team === a || team === b) {
          h('faa1');
          const comp = D(x, 4);
          r.ebx = comp;
          if (comp !== 0) c.A(0x0060d500, t, D(e, 0), D(e, 4), x, team, 0, 1, 0, 0, 1, 1);
          else { h('fab4'); c.A(0x0060d500, t, D(e, 0), D(e, 4), 0, 0, 0, 1, 0, 0, 1, 1); }   // untested
          r.ebx = u32(i);
          c.X(TALKS, 0x10, i, 1, 1);
        }
      }
      m.w32(u32(E + 4), i - 1);
    }
    r.esi = MOODS;
    for (let k = (D(t, 0x54) - 1) | 0; k >= 0; k--) {
      r.edi = u32(k);
      const e = c.X(MOODS, 0x24, k);
      if (e === 0 || D(e, 0) === 0 || (D(e, 0xc) !== a && D(e, 0xc) !== b)) continue;
      h('fb13');
      c.A(0x00608230, t, D(e, 0), W(e, 4), U(e, 6), Y(e, 8));
      c.X(MOODS, 0x10, k, 1, 1);
    }
  });
  for (const [a, o] of [[0x00608210, 0x3c], [0x00608220, 0x4c]]) {
    def(a, 0, 'u32', (R, t) => start(R, 0, {}).c.X(u32(t + o), 0x18, 1, 1));
  }
  // 007852a0: a contract's day (+0xc, +0xe)
  def(0x007852a0, 1, 'void', (R, t, d) => { R.m.w16(u32(t + 0xe), R.m.u16(u32(d + 6))); R.m.w16(u32(t + 0xc), R.m.u16(u32(d + 4))); });
  // 0076a430: his count +0xa, 0 .. 10000
  def(0x0076a430, 1, 'void', (R, t, v) => {
    const x = i16(R.m.u16(u32(t + 0xa)) + v);
    R.m.w16(u32(t + 0xa), x < 0 ? 0 : x > 0x2710 ? 0x2710 : x);
  });
  // 00608230 (stdcall in effect; player, morale, fitness, tiredness): what
  // the match left on him
  def(0x00608230, 4, 'void', (R, t, p, mor, fitness, tired) => {
    const { m, E, r, c, U, W } = start(R, 0x3c, { esi: p });
    const done = seh(R, E, 0x00a67068);
    try {
      save(R, E - 0x34, 'esi');
      if (p === 0) return;
      save(R, E - 0x38, 'edi');
      const base = vb(m, p, 4), TODAY = 0x00d54f98, CON = 0x00769100, DAY = 0x00785270;
      const age = i8(c.X(base, 0x28, 0));
      let k = Math.imul(i8(c.X(p, 0x11c)), age >= 0x14 && age <= 0x22 ? 5 : 3);
      r.edi = u32(k);
      k += 4 * i8(c.X(p, 0x13c));
      k += i8(c.X(p, 0x15c));
      k += i8(c.X(base, 0x174));
      r.edi = u32(k);
      c.A(0x0076aa30, p, mor);
      if (i16(c.X(p, 0x16c)) < -1000) {
        h('82ee');                                               // untested
        const w = i16(c.X(p, 0x16c)), f = i16(fitness);
        m.w32(u32(E + 4), w); m.w32(u32(E + 0xc), f);
        c.A(0x0076a460, p, ftol(f * (w * f64(m, 0x00bf3268) - f64(m, 0x00adb650))));
      } else if (i16(c.X(p, 0x16c)) < i16(0x41a - k)) c.A(0x0076a460, p, m.u32(u32(E + 0xc)));
      else if (i16(c.X(p, 0x16c)) < 0x4e2) { h('834c'); c.A(0x0076a460, p, c.A(0x00982790, 0x00eee510, i16(fitness))); }   // untested
      if (c.A(CON, p) === 0) return;
      save(R, E - 0x3c, 'ebx');
      const B0 = u32(E - 0x40), bl = tired & 0xff, tenth = div(bl, 10);
      c.esp = B0;
      const con = () => c.A(CON, p);
      const date = (at, e) => { m.w32(at, DATE_VT); m.w16(u32(at + 4), U(e, 4)); m.w16(u32(at + 6), U(e, 6)); };
      const state = v => m.w32(u32(E - 4), v);
      const d = c.A(DAY, con());
      const later = U(d, 6) > U(TODAY, 6) || (U(d, 6) === U(TODAY, 6) && W(d, 4) > W(TODAY, 4));
      const D1 = u32(B0 + 0x14), D0 = u32(B0 + 0xc);
      if (later) {
        h('83ae');
        r.ebx = m.u32(u32(E + 0x10));
        const e = c.under([tenth], () => c.A(0x009761a0, c.A(DAY, con()), tenth));
        r.edi = DATE_VT;
        date(D1, e);
        state(0);
        c.A(0x007852a0, c.under([D1], con), D1);
        state(NONE);
        const e2 = c.A(0x00995c20, TODAY, u32(B0 + 0x28), 0x15);
        date(D1, e2);
        state(2);
        const past = c.a(0x00420d80, c.under([D1], () => c.A(DAY, con())), D1) !== 0;
        state(NONE);
        if (past) {
          h('8478');
          date(D1, c.A(0x00995c20, TODAY, u32(B0 + 0x28), 0x15));
          state(4);
          c.A(0x007852a0, c.under([D1], con), D1);
          state(NONE);
        }
      } else {
        h('84c1');
        r.ebx = m.u32(u32(E + 0x10));
        const e = c.A(0x00995c20, TODAY, u32(B0 + 0x1c), tenth);
        r.edi = DATE_VT;
        date(D0, e);
        state(6);
        c.A(0x007852a0, c.under([D0], con), D0);
        m.w32(D0, DATE_VT);
        m.w32(u32(B0 + 0x1c), DATE_VT);
        state(NONE);
      }
      c.A(0x0076a430, p, 12 * bl);
      c.A(0x007852f0, c.under([r.ebx], con), r.ebx);
    } finally { done(); }
  });

  // 00754f50 (thiscall on a club; id): its nation has this id
  def(0x00754f50, 1, 'u8', (R, t, id) => {
    const { c, D } = start(R, 0, {});
    return D(t, 0x9c) !== 0 && c.X(D(t, 0x9c), 8) === u32(id) ? 1 : 0;
  });
  // 00776420 (cdecl; club): a club whose crowds are held low: not in the
  // top status, or of one of these nations, or of a nation of kind 1
  const POOR = [0x321, 0x186, 0x59b, 0x6e, 0x300, 0x304, 0x6f, 0x70, 0x317, 0x86, 0x87, 0x31e, 0x31f, 0x322, 0x315, 0x311, 0x312,
    0x2fc, 0x31d, 0x313, 0x2f9, 0x307, 0x17b, 0x23f];
  def(0x00776420, 1, 'u8', (R, _, k) => {
    const { E, c, D, Y } = start(R, 4, { esi: k });
    save(R, E, 'esi');
    if (Y(k, 0xa3) !== 1) return 1;
    if (D(k, 0x9c) === 0) return 0;
    for (const id of POOR) if (c.X(D(k, 0x9c), 8) === id) return 1;
    return Y(D(k, 0x9c), 0xa4) === 1 ? 0 : 1;
  });
  // the finances' four totals: money in (0077a100) and out (0077a290)
  def(0x0077a100, 1, 'u32', (R, t, v) => {
    v = u32(Math.abs(v | 0));
    for (const o of [4, 0x40, 0xc0, 0x168]) R.m.w32(u32(t + o), R.m.u32(u32(t + o)) + v);
    return v;
  });
  def(0x0077a290, 1, 'u32', (R, t, v) => {
    v = u32(Math.abs(v | 0));
    R.m.w32(u32(t + 4), R.m.u32(u32(t + 4)) - v);
    for (const o of [0x24, 0xa4, 0x14c]) R.m.w32(u32(t + o), R.m.u32(u32(t + o)) + v);
    return v;
  });
  def(0x00795ed0, 1, 'u32', (R, t, v) => (R.m.u32(u32(t + 4)) === u32(v) ? 1 : 0));

  // 005e38e0 (thiscall; fixture, record): the gate: a ticket's price by the
  // home club's reputation, competition and nation, times the crowd, and
  // 005e2380's costs; half to each club
  def(0x005e38e0, 2, 'void', (R, t, x, rec) => {
    const { m, E, r, c, D, W, Y, I } = start(R, 0x38, { edi: 0 });
    const G = u32(E - 0x38), wd = (k, v) => m.w32(u32(G + k), v), K = a => f64(m, a);
    save(R, E - 0x28, 'edi');
    for (let k = 0x18; k <= 0x34; k += 4) wd(k, 0);
    wd(0x34, t); m.w8(u32(G + 0x13), 0);
    if (m.u8(0x00d54fb0) === 0) return;
    save(R, E - 0x2c, 'ebp');
    if (x === 0) return;
    save(R, E - 0x30, 'ebx', 'esi');
    const home = D(x, 0x10), CLUB = 0x0074d2e0;
    r.ebp = x; r.esi = home; r.ebx = lo(r.ebx, 1);
    const club = () => c.A(CLUB, home);
    // a club's finances, when they are run by the computer's rules (vf 0x14)
    const purse = (cl, k) => {
      const f = D(cl, 0xd0);
      r.edi = f;
      const own = f !== 0 && (c.X(f, 0x14) & 0xff) === 1;
      wd(k, own ? f : 0);
    };
    if (home !== 0) {
      const cl = club();
      wd(0x20, cl);
      if (cl !== 0) purse(cl, 0x18);
      if (Y(home, 0x24) === 1) return;
    }
    if (D(x, 0x18) !== 0) {
      const cl = c.A(CLUB, D(x, 0x18));
      if (cl !== 0) purse(cl, 0x1c);
    }
    const comp = D(x, 4);
    r.edi = comp;
    let price;
    const put = v => { price = v | 0; r.edi = u32(v); wd(0x14, v); };
    const times = a => put(ftol((D(G, 0x14) | 0) * K(a)));
    if (comp !== 0 && home !== 0) {
      if (c.x(comp, 0x30) !== 0) { h('39ba'); m.w8(u32(G + 0x13), 1); }   // untested
      const level = W(comp, 0x60);
      r.ebp = lo16(r.ebp, level);
      const a = ftol(W(home, 0x48) * K(0x00bee8d8));
      put(ftol(level * K(0x00ab5ec8)) - a);
      if (Y(G, 0x13) === 0) {
        if (level > 0xf) { h('3a0d'); put(price + 4); }          // untested
        else if (level > 0xc) { h('3a18'); put(price + 2); }     // untested
      }
      const nation = () => D(club(), 0x9c);
      if (club() !== 0 && Y(club(), 0xa3) !== 1) { h('3a39'); times(0x00ab6d28); }
      if (club() !== 0 && nation() !== 0 && I(nation(), 0xa7) < 0xc) {
        h('3a80');                                               // untested
        if (i16(c.A(0x00754570, club())) < 0x186a && c.X(club(), 0x34) !== 0 && W(c.X(club(), 0x34), 0x60) < 0xe) times(0x00ab6d28);
      }
      if (club() !== 0) {
        const of = id => c.a(0x00754f50, c.under([id], club), id) !== 0;
        const least = () => { h('3bf9'); if (price < 4) put(4); };
        if (of(0x319) || of(0x2fd)) least();
        else if (of(0x86) || of(0x6f) || of(0x59b) || of(0x87)) { h('3be4'); times(0x00bee868); least(); }   // untested
        else if (of(0x317)) { h('3b91'); times(0x00ab6d30); least(); }    // untested
        else if (of(0x321) || of(0x315) || of(0x311)) least();
      }
      const NATION = () => c.A(NAT, home);
      if (NATION() !== 0) {
        const tier = I(NATION(), 0xa4);
        const last = a => { price = ftol((D(G, 0x14) | 0) * K(a)); r.edi = u32(price); };   // (in edi only)
        if (tier === 1) last(I(NATION(), 0xa7) > 0xc ? 0x00adb570 : 0x00bee8d0);
        else if (tier === 2) { h('3c6c'); last(0x00adb628); }   // untested
        else if (tier === 3) { h('3c29'); last(0x00ab6c28); }   // untested
      }
    } else {
      h('3c9c');                                                 // untested
      m.w8(u32(G + 0x13), 0);
      if (home !== 0) { m.w32(u32(E + 4), W(home, 0x48)); price = 2 - ftol(W(home, 0x48) * K(0x00bee8d8)); }
      else price = 4;
      r.edi = u32(price);
    }
    r.ebp = x;
    const shared = Y(G, 0x13) !== 0, mine = D(G, 0x18);
    let crowd = D(x, 0x58);
    if (shared) {
      h('3c56');                                                 // untested
      crowd = ftol(mine !== 0 ? (K(0x00ab62b8) - K(u32(mine + 0x88))) * (crowd | 0) : (crowd | 0) * K(0x00ab6d10));
    }
    r.esi = u32(D(x, 0x5c) + crowd);
    let sum = c.A(0x005e2380, t, x, u32(G + 0x30), u32(G + 0x2c), u32(G + 0x28), u32(G + 0x24));
    sum = (sum + Math.imul(r.esi, price)) | 0;
    m.w32(u32(E + 4), sum);
    r.ebp = u32(sum);
    const k0 = D(G, 0x20);
    if (k0 !== 0 && D(k0, 0x9c) !== 0 && c.X(D(k0, 0x9c), 8) === 0x23f) {
      h('3d35');                                                 // untested
      sum = ftol(sum * K(0x00ab5ec8)) | 0;
      m.w32(u32(E + 4), sum);
      r.ebp = u32(sum);
    }
    if (rec !== 0) m.w32(u32(rec + 0xcc), sum);
    if (shared) { h('3d5c'); if (D(G, 0x18) !== 0) c.X(D(G, 0x18), 0x74, sum); return; }   // untested
    for (const k of [0x18, 0x1c]) {
      const f = D(G, k);
      r.esi = f;
      if (f !== 0) c.X(f, 0x74, ftol(sum * K(0x00ab5ec8)));
    }
  });

  // 005e2380 (thiscall; fixture, &gate, &wages, &costs, &bar): the day's
  // other money: gate - wages - costs + bar; the ground's rent
  def(0x005e2380, 5, 'u32', (R, t, x, A2, A3, A4, A5) => {
    const { m, E, r, c, D, W, Y } = start(R, 0x20, { esi: x, edi: 0 });
    const G = u32(E - 0x28), wd = (k, v) => m.w32(u32(G + k), v), K = a => f64(m, a), RND = 0x00982790, RAND = 0x00eee510;
    const CLUB = 0x0074d2e0;
    save(R, E - 0x18, 'esi', 'edi');
    wd(0x1c, 0); wd(0x20, 0);
    const home = D(x, 0x10);
    wd(0x18, home);
    if (home !== 0) { const k = c.A(CLUB, home); wd(0x1c, k); if (k === 0) { h('23bf'); return 0; } }   // untested
    if (D(x, 0x18) !== 0) { const k = c.A(CLUB, D(x, 0x18)); wd(0x20, k); if (k === 0) { h('23bf'); return 0; } }
    const k1 = D(G, 0x1c), k2 = D(G, 0x20), ground = D(x, 8);
    wd(0x24, ground);
    if (ground === 0) h('23dd');                                 // untested
    wd(0x10, ground !== 0 ? D(ground, 0x28) : 0x5dc);
    save(R, E - 0x20, 'ebx', 'ebp');
    c.esp = G;
    r.esi = A5; r.edi = A3; r.ebx = A2; r.ebp = A4;
    for (const a of [A5, A4, A3, A2]) m.w32(u32(a), 0);
    const crowd = D(x, 0x54) | 0;
    wd(0x34, crowd);
    const f = div(1, c.A(RND, RAND, 0xa) + 2);
    wd(0x38, f);
    m.w32(u32(A2), ftol((f + K(0x00bee868)) * crowd));
    const top = k => k !== 0 && Y(k, 0xa3) === 1;
    const wages = v => m.w32(u32(A3), ftol(v));
    if (top(k1) || top(k2)) {
      if (ground !== 0) {
        const cap = D(G, 0x10) | 0;
        const big = cap > 0xc350 ? 0x00bee860 : cap > 0x88b8 ? 0x00ab6d10 : cap > 0x61a8 ? 0x00bee858 : 0;
        if (big !== 0) { h('24c0'); wages(cap * K(big)); }
        wages(cap * K(cap > 0x445c ? 0x00beaea8 : cap > 0x30d4 ? 0x00ab5ec8
          : cap > 0x1388 ? ((D(x, 0x54) | 0) >= 0x1388 ? 0x00bee848 : 0x00bee850) : 0x00adb638));
      } else {
        h('251e');                                               // untested
        wd(0x38, crowd);
        if (crowd > 0x9c40) wages(crowd * K(0x00afbe08));
        else if (crowd > 0x7530) wages(crowd * K(0x00beda10));
        wages(crowd * K(crowd > 0x4e20 ? 0x00bee858 : crowd > 0x2710 ? 0x00bee840 : crowd > 0x1388 ? 0x00af0f60 : 0x00ab5ec8));
      }
      if (home !== 0 && D(home, 0x20) === 2 && (D(A3, 0) | 0) < 0x1f4) { h('25b3'); m.w32(u32(A3), 0x1f4); }   // untested
      if ((c.A(0x00776420, null, D(G, 0x1c)) & 0xff) !== 0 && (D(A3, 0) | 0) > 0x15e) {
        h('25d3');
        wd(0x38, D(A3, 0) - 0x15e);
        m.w32(u32(A3), 0x15e - ftol((D(G, 0x38) | 0) * K(0x00adb6f8)));
      }
    } else { h('25f6'); wages((D(x, 0x54) | 0) * K(0x00ab6c28)); }   // untested
    const rand = n => { const v = c.A(RND, RAND, n); wd(0x38, v); return v | 0; };
    const costs = v => m.w32(u32(A4), ftol(v));
    if (top(k1)) {
      const rep = home !== 0 ? W(home, 0x48) : 0;
      r.esi = lo16(r.esi, rep);
      wd(0x34, crowd);
      if (rep !== 0) {
        h('263c');
        const y = rand(0xc8);
        wd(0x38, rep);
        costs(y + rep * K(0x00ab5ec8) + crowd * K(0x00adb5c8) + K(0x00bee838));
        wd(0x38, D(A4, 0));
        if (W(home, 0x48) > 0x128e) { h('269b'); costs((D(A4, 0) | 0) * K(0x00adb5c8)); }
      } else { h('26e4'); costs(rand(0x190) + crowd * K(0x00adb5c8) + K(0x00bee830)); }   // untested
    } else {
      const rep = W(home, 0x48);
      let y;
      if (rep !== 0) {
        h('272f');
        wd(0x38, rep); wd(0x34, crowd);
        y = rand(i16(ftol(rep * K(0x00ab6c28))));
      } else { h('2798'); wd(0x34, crowd); y = rand(0xfa); }     // untested
      w64(m, u32(G + 0x10), y);
      costs(rand(0xfa) + y + crowd);
    }
    r.esi = A5;
    const nation = () => c.A(NAT, home), has = () => home !== 0 && nation() !== 0;
    const less = (a, n) => m.w32(u32(a), div(D(a, 0), n));
    const tier = has() ? rd(m).I(nation(), 0xa4) : 3;
    if (tier === 2) { h('2855'); less(A5, 5); less(A2, 2); less(A3, 4); less(A4, 2); }   // untested
    else if (tier !== 1) { h('2802'); less(A5, 10); less(A2, 10); less(A3, 15); less(A4, 10); }   // untested
    if (has() && (c.X(nation(), 8) === 0x321 || c.X(nation(), 8) === 0x315 || c.X(nation(), 8) === 0x311)) {
      h('28df');                                                 // untested
      less(A5, 5); less(A2, 2); less(A3, 4); less(A4, 2);
    }
    const owner = ground !== 0 ? D(ground, 0x3c) : 0;
    const payee = owner === 0 ? 0 : owner === k1 ? k1 : owner === k2 ? k2 : 0;
    const purse = payee !== 0 ? D(payee, 0xd0) : 0;
    if (payee !== 0) wd(0x34, purse);
    if (purse !== 0) {
      let cost = D(ground, 0x28) | 0;
      wd(0x38, cost);
      if (cost > ((2 * D(x, 0x54)) | 0)) { h('297f'); cost = div(cost, 2); wd(0x38, cost); }
      const y = (c.A(RND, RAND, 0xf) + 1) | 0;
      m.w32(u32(E + 4), y);
      let v = ftol((y * K(0x00be8af8) + K(0x00ab6d10)) * cost) | 0;
      r.esi = u32(v);
      wd(0x38, v);
      const cut = (over, a) => { m.w32(u32(E + 4), v - over); v = (over - ftol(((v - over) | 0) * K(a))) | 0; r.esi = u32(v); };
      const rep = () => i16(c.A(0x00754570, k1));
      if (D(k1, 0x9c) !== 0 && c.X(D(k1, 0x9c), 8) === 0x87) {
        h('29d2');                                               // untested
        if (((D(k1, 0xa8) << 1) | 0) < (D(ground, 0x28) | 0) && v > 0xfa) cut(0xfa, 0x00bee828);
        else if (v > 0x15e) cut(0x15e, 0x00ab6e98);
      } else if ((c.A(0x00776420, null, k1) & 0xff) !== 0 && v > 0x1f4) { h('2a5c'); cut(0x1f4, 0x00ab6e98); }
      else if (v > 0x6d6 && rep() < 0xcb2) {
        h('2a93');                                               // untested
        v = (0x6d6 - ftol((v - K(0x00bee820)) * K(0x00adb6f8))) | 0;
      } else if (v > 0x1388 && rep() < 0x109a) {
        h('2ac6');                                               // untested
        v = (0x1388 - ftol((v - K(0x00beda28)) * K(0x00adb6f8))) | 0;
      }
      r.esi = u32(v);
      c.X(purse, 0x68, v);
      r.esi = A5;
    }
    return u32(D(A2, 0) - D(A3, 0) - D(A4, 0) + D(A5, 0));
  });

  // ---- the players' reputations and the squads' (00617cd0) -------------------------------------

  // 00616620, 006165e0, 00616660 (a person; v): his reputation +8 / +0xa /
  // +0xc, 1 .. 10000
  const REPUTE = [[0x00616620, 8], [0x006165e0, 0xa], [0x00616660, 0xc]];
  const repute = (m, t, o, v) => {
    const x = i16(m.u16(u32(t + o)) + v);
    m.w16(u32(t + o), x < 1 ? 1 : x > 0x2710 ? 0x2710 : x);
  };
  for (const [a, o] of REPUTE) def(a, 1, 'void', (R, t, v) => repute(R.m, t, o, v));
  // 0074f750 (thiscall on a team; changes of the three): the same for its
  // staff: half for a manager or his assistant, a third for the others
  def(0x0074f750, 3, 'void', (R, t, a, b, d) => {
    const { m, E, r, c, D, Y, I } = start(R, 0x18, { esi: t });
    save(R, E - 8, 'ebx', 'ebp', 'esi', 'edi');
    a = i16(a); b = i16(b); d = i16(d);
    const third = v => div(v, 3), half = v => div(v, 2), PERSON = 0x00722010;
    m.w32(u32(E - 8), t);
    m.w32(u32(E - 4), half(a));
    m.w32(u32(E + 8), third(b));
    m.w32(u32(E + 0xc), third(d));
    m.w8(u32(E + 4), 0);
    r.ebx = u32(third(a)); r.edi = u32(half(b)); r.ebp = u32(half(d));
    for (let i = 0; i < I(t, 0x74); i++) {
      m.w8(u32(E + 4), i);
      const e = c.X(u32(t + 0x6c), 0x24, D(E, 4));
      r.esi = e;
      if (e === 0) continue;
      const p = vb(m, e, 4), who = () => c.A(PERSON, p);
      if (who() === 0) continue;
      const job = () => c.X(p, Y(t, 0x24) === 0 ? 0x9c : 0x88);
      if (Y(t, 0x24) !== 0) h('f88a');                           // untested
      if ((c.A(0x00722600, null, job()) & 0xff) !== 0) {
        h('f8a1');
        repute(m, who(), 0xa, half(a));
        repute(m, who(), 8, half(b));
        repute(m, who(), 0xc, half(d));
      } else if ((c.A(0x00722620, null, job()) & 0xff) !== 0) {
        const put = (f, v) => c.A(f, c.under([v], who), v);
        put(0x006165e0, third(a));
        put(0x00616620, D(E, 8));
        put(0x00616660, D(E, 0xc));
      }
    }
    m.w8(u32(E + 4), Math.max(0, I(t, 0x74)));
  });
  // 00617cd0 (thiscall; record): the managers' and the players' new
  // reputations and moods as the match's lines give them
  def(0x00617cd0, 1, 'void', (R, t, rec) => {
    const { m, E, r, c, D, U, W, Y, I } = start(R, 0, {});
    save(R, E, 'ebp');
    const G = u32(FIGURES(E) - 0x30), wd = (k, v) => m.w32(u32(G + k), v), MOOD = 0x0052c560;
    save(R, G + 0xc, 'ebx', 'esi', 'edi');
    c.esp = G;
    r.ebp = u32(E - 4);
    for (const k of [0x1c, 0x18, 0x14]) wd(k, 0);
    if (rec === 0 || u32(rec + 4) === 0) return;
    wd(0x2c, 2);
    for (let s = 0; s < 2; s++) {
      let x = u32(rec + 0x666 + 0x688 * s);
      wd(0x28, x); wd(0x24, u32(rec + 0x14 + 8 * s));
      const club = D(rec, 0x14 + 8 * s);
      r.ebx = x; r.edi = club;
      if (club !== 0) {
        if (U(x, 0) !== 0) { h('7d34'); c.A(0x0074f210, club, U(x, 0)); }   // untested
        if ((D(x, -0xa) | 0) > -1) {
          const w = personOf(c, D(x, -0xa));
          const e = c.A(0x00722010, w);
          r.esi = e;
          if (e !== 0) {
            const one = (o, slot, k, f) => {
              if (U(x, o) === 0) return;
              const v = (U(x, o) - c.X(e, slot)) & 0xffff;
              wd(k, v);
              c.A(f, e, v);
            };
            one(-6, 0xc, 0x1c, 0x006165e0);
            one(-4, 0x10, 0x18, 0x00616620);
            one(-2, 8, 0x14, 0x00616660);
            c.A(0x0074f750, club, D(G, 0x1c), D(G, 0x18), D(G, 0x14));
          }
        }
        x = u32(x + 0x26);
        for (let i = 0; i < 0x17; i++, x = u32(x + 0x40)) {
          m.w8(u32(G + 0xf), i);
          wd(0x10, x);
          r.ebx = x;
          if ((i > 0xa && Y(x, -5) === 0) || (D(x, -0x20) | 0) <= -1) continue;
          const w = personOf(c, D(x, -0x20));
          const p = c.A(PLAYER, w);
          r.esi = p;
          if (p === 0) continue;
          const base = vb(m, p, 4), mood = c.X(base, 0xdc);
          r.edi = mood;
          if (mood !== 0) {
            const calm = () => (D(mood, 0x28) | D(mood, 0x2c)) === 0;
            const drive = () => { r.ebx = lo(r.ebx, Y(mood, 0x30)); return i8(c.X(base, 0x16c)) * 2; };
            if (i16(c.X(p, 0x10)) < W(x, 0)) {
              if (I(mood, 0x24) < 0x23 && calm()) { h('7e9d'); c.A(MOOD, mood, 3); }
              else { h('7ea4'); c.A(MOOD, mood, I(mood, 0x30) > drive() + 0x19 ? 1 : 3); }
            } else if (i16(c.X(p, 0x10)) > W(x, 0)) {
              if (I(mood, 0x24) > 0x32 && calm()) { h('7ef8'); c.A(MOOD, mood, -1); }
              if (I(mood, 0x30) > drive() - 0x19) { h('7f2b'); c.A(MOOD, mood, -3); }
              else if (I(mood, 0x30) > drive() - 0x4b) { h('7f59'); c.A(MOOD, mood, -1); }   // untested
            }
          }
          r.edi = x;
          [[0, 0x184], [2, 0x18c], [4, 0x188]].forEach(([o, slot]) => { if (U(x, o) !== 0) c.X(p, slot, U(x, o)); });
          const fig = c.A(0x007cb1f0, p);
          r.edi = fig;
          if (fig === 0) continue;
          const figure9 = k => C(R, u32(c.esp - 0x14), r, 0x007c97a0, fig, k, 5, D(0x00ab6e90, 0), D(0x00ab6e94, 0));
          const games = c.ftol(0x00617fd4, figure9(0x1d));
          wd(0x20, games);
          if (games <= 5) continue;
          const goals = r.ebx = c.ftol(0x00617ffd, figure9(2)), pick = () => c.A(0x00982790, 0x00eee510, u32(i8(c.X(vb(m, p, 4), 0x170))));
          const down = v => c.A(0x0076a8c0, p, u32((i16(i8(v)) & 0xff00) | (-v & 0xff)));
          if (figure9(0x1f) > f64(m, 0x00aff000) && pick() === 0) { h('8049'); down(0x19 - (c.x(p, 0xd0))); }   // untested
          if (i8(c.X(p, 0x9c)) < 0xf || Y(x, -0x16) === 0) continue;
          h('807e');                                             // untested
          if (games < goals) down(0x19 - c.x(p, 0xd0));
          else if (c.ftol(0x006180a1, games * f64(m, 0x00ab6d28)) < goals
            && (c.A(0x00982790, 0x00eee510, u32(i8(c.X(vb(m, p, 4), 0x170)) + 5)) | 0) < goals) down(0x15 - c.x(p, 0xd0));
        }
        m.w8(u32(G + 0xf), 0x17);
        wd(0x10, x);
      }
      wd(0x24, u32(rec + 0x1c + 8 * s)); wd(0x28, u32(rec + 0x666 + 0x688 * (s + 1)));
      wd(0x2c, 1 - s);
    }
  });

  // 004ca340 (thiscall on a ring of 20 pointers; k): the k-th from its
  // start (+0xc); 0 past its count (+8)
  def(0x004ca340, 1, 'u32', (R, t, k) => {
    const { D, Y, I } = start(R, 0, {});
    k = i8(k);
    if (k < 0 || k >= I(t, 8)) no(0x004ca362);                    // an error line
    let i = i8(k + Y(t, 0xc));
    if (i >= 0x14) { h('a354'); i = i8(i - 0x14); }              // untested
    return D(D(t, 4), 4 * i);
  });

  // ---- the cups' draws and the newspaper (00674530, 0062a750 ...): what
  // a match on no screen reaches of them

  def(0x00674530, 1, 'u8', (R, t, rec) => {
    if (rec === 0) return 0;
    const { m, E, r, c, D, W, Y, I } = start(R, 0x10, { ebp: 0 });
    save(R, E - 8, 'ebp', 'edi');
    const all = c.A(PART, null, m.u8(0x00d0d30d));
    r.edi = all;
    m.w32(u32(E - 4), all);
    if (W(all, 0x10) <= 0) return 1;
    save(R, E - 0x10, 'ebx', 'esi');
    c.esp = u32(E - 0x18);
    for (let i = 0; i < W(all, 0x10); i++) {
      r.ebp = i;
      const e = c.X(u32(all + 8), 0x24, i);
      r.esi = e;
      m.w8(u32(E - 8), 0);
      if (I(e, 0x78) <= 0) continue;
      r.edi = u32(e + 0x70);
      for (let k = 0; k < I(e, 0x78); k++) {
        m.w8(u32(E - 8), k);
        r.ebx = lo(r.ebx, k);
        const g = c.X(u32(e + 0x70), 0x24, D(E, -8));
        if (g !== 0 && Y(g, 5) === 3 && D(g, 0x44) !== 0) c.A(0x00673870, g, rec);
        r.ebx = lo(r.ebx, k + 1);
        m.w8(u32(E - 8), k + 1);
      }
      r.edi = all;
    }
    return 1;
  });
  // 0066f330 (thiscall; player, club): a pair in the list +0x3c
  def(0x0066f330, 2, 'u8', (R, t, p, k) => {
    const { E, r, c, D, W } = start(R, 0x10, { ebx: t, ebp: 0 });
    save(R, E, 'ebx');
    if (p === 0 || k === 0) return 0;
    save(R, E - 4, 'ebp', 'esi');
    if (W(t, 0x44) <= 0) return 0;
    h('f355');                                                   // untested
    save(R, E - 0xc, 'edi');
    r.edi = u32(t + 0x3c);
    for (let i = 0; i < W(t, 0x44); i++) {
      r.esi = i;
      const e = c.X(u32(t + 0x3c), 0x24, i);
      if (e !== 0 && D(e, 8) === u32(k) && D(e, 4) === u32(p)) return 1;
    }
    return 0;
  });
  // 00789c80 (thiscall on a scout's order; six out fields): its limits
  // into the fields that are not 0 yet
  def(0x00789c80, 6, 'u8', (R, t, ...out) => {
    const { m, D, Y } = start(R, 0, {});
    if (Y(t, 5) !== 3 || D(t, 0x44) === 0) return 0;
    if (![0x34, 0x30, 0x38, 0x3c].some(o => D(t, o) !== 0) && ![0x40, 0x41, 0x42].some(o => Y(t, o) !== 0)) return 0;
    h('9cc3');                                                   // untested
    [0x34, 0x30, 0x38, 0x3c].forEach((o, i) => { if (D(out[i], 0) !== 0) m.w32(u32(out[i]), D(t, o)); });
    [0x40, 0x41].forEach((o, i) => { if (Y(out[4 + i], 0) !== 0) m.w8(u32(out[4 + i]), Y(t, o)); });
    return 1;
  });
  // 0066df80 (thiscall; nation of the ground): the scout may go there
  def(0x0066df80, 1, 'u8', (R, t, n) => {
    const { m, E, r, c, D, Y } = start(R, 8, { esi: t });
    save(R, E - 4, 'esi');
    if (Y(t, 5) !== 3 || D(t, 0x44) === 0 || n === 0) return 0;
    const p = vb(m, D(t, 0x44), 4), team = c.X(p, 0x90), F = u32(t + 0x30);
    m.w32(u32(E - 4), team);
    if (team === 0) return 0;
    save(R, E - 8, 'ebx', 'ebp', 'edi');
    c.esp = u32(E - 0x14);
    r.edi = F; r.ebx = u32(t + 0x38); r.ebp = u32(t + 0x40);
    if (c.a(0x00789c80, t, u32(E - 4), F, u32(t + 0x38), u32(t + 0x3c), u32(t + 0x40), u32(t + 0x41)) !== 0) {
      h('dfed');                                                 // untested
      if (D(E, -4) !== 0 && c.A(NAT, D(E, -4)) === n) return 1;
      const land = D(F, 0), part = D(t, 0x38);
      if (land !== 0 && land === n) return 1;
      if (part !== 0 && land !== 0 && D(land, 0x8c) === part) return 1;
      return Y(t, 0x40) !== 0 && land !== 0 && D(land, 0x8c) === part ? 1 : 0;
    }
    if (D(F, 0) === 0) return 1;
    h('e04b');                                                   // untested
    const nat = () => c.A(NAT, D(E, -4));
    if (nat() !== 0 && Y(nat(), 0xa5) === 2 && Y(D(F, 0), 0xa5) === 2) return 1;
    if (nat() !== 0 && D(nat(), 0x8c) === D(D(F, 0), 0x8c)) return 1;
    if (c.a(0x00723440, p, D(F, 0), 1, 1) === 0) return 1;
    const club = () => c.A(0x0074d2e0, D(E, -4));
    if (club() === 0) return 0;
    const v = D(F, 0);
    return c.a(0x00754f80, c.under([v], club), v) !== 0 ? 1 : 0;
  });
  // 00673870 (thiscall on a scout's order; record): the match is one he
  // was to see: here only the checks (nobody of the line-ups was noted)
  def(0x00673870, 1, 'u8', (R, t, rec) => {
    const { m, E, r, c, D, U, Y } = start(R, 0x50, { edi: t });
    const done = seh(R, E, 0x00a6acc8);
    try {
      save(R, E - 0x40, 'edi');
      if (Y(t, 5) !== 3 || Y(t, 0x40) !== 0) { h('3898'); return 1; }   // untested
      save(R, E - 0x44, 'ebx', 'ebp');
      if (rec === 0 || D(t, 0x44) === 0) { h('38bf'); return 0; }   // untested
      save(R, E - 0x4c, 'esi');
      const G = u32(E - 0x50), x = u32(rec + 4), wd = (k, v) => m.w32(u32(G + k), v), TODAY = 0x00d54f98;
      r.ebx = rec; r.esi = x; r.ebp = 0;
      wd(0x14, x);
      if (Y(t, 0x41) !== 0) no(0x006738ff);
      const ground = D(x, 8), city = ground !== 0 ? D(ground, 0x20) : 0;
      wd(0x24, city !== 0 ? D(city, 0x20) : 0);
      const team = () => c.X(vb(m, D(t, 0x44), 4), 0x90);
      if (team() === 0) return 1;
      const club = c.A(0x0074d2e0, team());
      wd(0x28, club);
      if (club === 0) return 1;
      wd(0x20, u32(x + 0x10)); wd(0x34, D(x, 0x10)); wd(0x38, D(x, 0x18));
      m.w8(u32(G + 0x12), 1);
      wd(0x3c, DATE_VT);
      m.w16(u32(G + 0x40), U(TODAY, 4)); m.w16(u32(G + 0x42), U(TODAY, 6));
      wd(0x4c, 0);
      const seen = c.A(PART, null, m.u8(0x00d0d31e));
      wd(0x18, seen);
      if (D(t, 0x34) !== 0) no(0x00673a36);
      const day = u32(G + 0x3c), own = D(t, 0x3c);
      if (!(c.a(0x00650690, u32(t + 0xd4), day) !== 0 && c.a(0x00650690, u32(t + 0xdc), day) !== 0)) {
        h('3a98');                                               // untested
        if (own === 0 || D(x, 4) === 0 || c.X(D(x, 4), 8) !== c.X(own, 8)) return 1;
      }
      if (own !== 0 && D(x, 4) !== 0 && D(D(x, 4), 8) === D(own, 8)) no(0x00673bd9);
      if (c.a(0x0066df80, t, D(G, 0x24)) === 0) return 1;
      if (D(x, 0x10) === 0 || D(x, 0x18) === 0) return 1;
      h('3b12');
      for (let s = 0; s < 2; s++) {
        m.w8(u32(G + 0x13), s);
        r.ebx = lo(r.ebx, s);
        if (c.A(0x0074d2e0, D(x, 0x10 + 8 * s)) === club) continue;
        let q = u32(rec + 0x5a0 + 0x688 * s + 0xc8);
        for (let k = 0x17; k > 0; k--, q = u32(q + 0x40)) {
          r.ebx = k; r.ebp = q;
          const who = c.A(0x004047b0, 0x00d54ec8, D(q, 4));
          r.esi = who;
          if (who === 0) continue;
          const at_ = c.X(vb(m, c.A(0x00722030, vb(m, D(t, 0x44), 4)), 4), 0x98);
          if (c.a(0x0066f330, seen, who, at_) !== 0) no(0x00673baf);
        }
      }
      return 1;
    } finally { done(); }
  });

  // a function that keeps esp on 8 bytes: G its body's esp, sub below the
  // SEH record (or without one)
  const framed = (R, down) => {
    const s = start(R, 0, {});
    save(R, s.E, 'ebp');
    s.F = FIGURES(s.E);
    s.G = u32(s.F - down);
    s.c.esp = s.G;
    s.r.ebp = u32(s.E - 4);
    return s;
  };
  const league = (c, D, comp) => comp !== 0 && (c.X(comp, 0x58) & 0xff) !== 0;
  const drop = (c, f) => { c.esp = u32(c.esp - 4); return f(); };       // an argument left on the stack
  // 0062a750 (thiscall; record): the records: only for a match that counts
  def(0x0062a750, 1, 'void', (R, t, rec) => {
    const { m, G, r, c, D, U, W, Y, I } = framed(R, 0x70);
    const wd = (k, v) => m.w32(u32(G + k), v), HIRED = 0x007220f0, LIST = 0x00752b10;
    save(R, G + 0xc, 'ebx', 'esi', 'edi');
    wd(0x20, t);
    const part = k => { const v = c.A(PART, null, m.u8(k)); c.esp = u32(c.esp - 4); return v; };
    part(0x00d0d30e);
    const a = part(0x00d0d309);
    part(0x00d0d310);
    const b = part(0x00d0d30c);
    c.esp = G;
    r.esi = a; r.edi = b; r.ebx = rec;
    wd(0x44, b);
    if (a !== 0 && c.a(0x006e02b0, a) === 0) return;
    if (b === 0 || D(b, 8) === 0 || c.A(0x007ce5f0, D(b, 8)) === 0) return;
    if (league(c, D, D(rec, 8))) return;
    wd(0x64, u32(rec + 0x14)); wd(0x24, u32(rec + 0x14)); wd(0x28, u32(rec + 0x5a8)); wd(0x3c, u32(0xfffffa58 - rec)); wd(0x38, 2);
    for (let s = 0; s < 2; s++) {
      const club = D(rec, 0x14 + 8 * s), side = u32(rec + 0x5a8 + 0x688 * s);
      r.esi = club; r.edi = side;
      wd(0x14, club);
      if (club !== 0) {
        if (D(rec, 8) !== 0) wd(0x1c, c.X(D(rec, 8), 0x110, club)); else { h('a83b'); wd(0x1c, 0); }   // untested
        wd(0x34, 0);
        if (I(side, 0) > 0) wd(0x40, 0x688 * s);
        for (let i = 0; i16(i) < I(side, 0); wd(0x34, ++i)) {
          const id = D(rec, 0x66c + 0x688 * s + (i << 6));
          if (id === NONE) continue;
          const who = r.esi = personOf(c, id);
          if (who === 0 || c.A(HIRED, who) === 0 || c.X(c.A(HIRED, who), 0x80) === 0 || c.x(who, 0x144) !== 0) continue;
          r.ebx = club;
          const job = r.edi = c.X(who, 0xe4, club);
          if (job !== 0 && c.x(job, 0x1c) !== 1 && c.A(HOLDER, club, 1) !== 0) {
            // his figures in the competition against its average: only throws
            // of the dice come of it
            const sc = D(G, 0x1c), w8 = (k, v) => m.w8(u32(G + k), v), wf = (k, v) => wf32(m, u32(G + k), v), F4 = k => f32(m, u32(G + k));
            const wq = (k, v) => w64(m, u32(G + k), v), Q = k => f64(m, u32(G + k)), K = a => f64(m, a);
            const rand = n => i32(c.A(0x00982790, 0x00eee510, n));
            const looked = () => {
              h('a943');
              wd(0x18, 0x40d9999a);
              const pl = () => c.A(0x00722050, who);
              if (pl() !== 0 && c.A(0x007cb1f0, pl()) !== 0) { h('a968'); wf(0x18, C(R, G - 4, r, 0x007c87b0, c.A(0x007cb1f0, pl()))); }
              const all = c.under([1], () => c.A(0x007ce5f0, D(b, 8)));
              wq(0x68, C(R, G - 8, r, 0x007cb100, all, 1));
              const fig = k => C(R, G - 0xc, r, 0x007c5150, sc, who, k), num = (ra, k) => ftolAt(R, G, ra, fig(k));
              const n = i8(num(0x0062a9ab, 1));
              r.edi = sc; r.ebx = lo(r.ebx, n);
              wf(0x10, fig(0x11));
              wd(0x2c, n);
              const at1 = Math.max(n, K(0x00ab62b8));
              m.w32(u32(G - 4), 2);
              wq(0x58, at1);
              const goals = fig(2);
              wf(0x48, at1);
              m.w32(u32(G - 4), 2);
              wf(0x58, goals / at1);
              w8(0xf, num(0x0062aa0a, 2));
              w8(0xe, num(0x0062aa1d, 5));
              r.edi = club;
              wd(0x54, 0);
              const team = () => c.A(0x0074d2e0, club);
              if (team() === 0) no(0x0062aa56);
              const rank = m.i8(u32(team() + 0x110));
              wd(0x48, rank);
              let z = rank * K(0x00b054f0);
              if (z > K(0x00ab6eb0)) { h('aa67'); z = f32(m, 0x00aea7f4); } else if (z < K(0x00bf3398)) { h('aa7e'); z = f32(m, 0x00bf66c8); }
              wf(0x10, F4(0x10) + z);
              if (n <= 1) return;
              h('aa99');
              if (!(Q(0x68) - K(0x00adb638) > F4(0x18) + z)) return;
              if (!(F4(0x58) < K(0x00ab6c28))) return;
              const k5 = m.i8(u32(G + 0xe));
              if (k5 >= 0xa || k5 + m.i8(u32(G + 0xf)) >= 0xf) return;
              if (team() === 0 || m.i8(u32(team() + 0x110)) >= 1) return;
              h('ab13');
              m.w32(u32(G - 4), 5);
              wq(0x48, F4(0x10));
              const one = rand(5);
              wd(0x58, one);
              if (!(one * K(0x00adb5f0) + (Q(0x68) - K(0x00ae5260)) > Q(0x48))) return;
              h('ab50');
              const two = rand(0xa) + 5;
              r.edi = u32(n);
              if (n <= two && !(Q(0x68) + K(0x00adb5f0) > F4(0x10))) return;
              if (!(Q(0x68) - K(0x00ae87d8) > F4(0x18))) return;
              if (n <= rand(0xa) + 5) {
                h('abb0');
                wd(0x30, F4(0x18) < F4(0x10) ? D(G, 0x18) : D(G, 0x10));
                const p = c.A(HIRED, who);
                wq(0x48, F4(0x30));
                r.esi = lo16(who, W(club, 0x48));
                const over = i16(c.X(p, 0x10)) - W(club, 0x48);
                wd(0x58, over);
                if (!(over * K(0x00bf66c0) + Q(0x68) + K(0x00adb5f0) > Q(0x48))) return;
              }
              h('ac1a');
              if (Q(0x68) + K(0x00adb638) > F4(0x10)) { h('ac31'); rand(0xf); }
            };
            if (sc !== 0 && m.i8(u32(job + 0x24)) > 0x14 && m.i8(u32(job + 0x32)) > 2) looked();
          }
          r.ebx = rec; r.edi = side;
        }
        // (every contract of the side is looked at and nothing done with it)
        r.ebx = u32(club + 0x5c);
        for (let i = 0; i16(i) < W(club, 0x64); i++) {
          r.edi = i;
          const e = r.esi = c.X(u32(club + 0x5c), 0x24, i);
          if (e === 0) no(0x0062ac7e);
          c.A(0x007ce5c0, vb(m, e, 4));
        }
      }
      wd(0x24, u32(rec + 0x1c + 8 * s)); wd(0x28, u32(side + 0x688)); wd(0x38, 1 - s);
    }
    const x = u32(rec + 4);
    r.esi = x; r.ebx = rec; r.edi = u32(rec + 0x12b8);
    if (c.a(0x007b1b30, x) !== 0) { h('ace0'); c.A(0x006256d0, t, rec, 1); return; }
    // a friendly between two clubs: sometimes a line about it
    const one = D(rec, 0x14), two = D(rec, 0x1c);
    r.edi = u32(rec + 0x14);
    for (const p of [one, two]) {
      if (D(p, 0x20) === 0 || c.A(LIST, D(p, 0x1c), 0) === 0) continue;
      h('ad01');
      if (c.a(0x0074ecf0, c.under([1], () => c.A(LIST, D(p, 0x1c), 0)), 1) !== 0) { h('ad2a'); c.A(0x006256d0, D(G, 0x20), rec, 0); return; }
    }
    if (D(one, 0x20) !== 0 || D(two, 0x20) !== 0) return;
    if (c.A(LIST, D(one, 0x1c), 0) === 0 || c.A(LIST, D(two, 0x1c), 0) === 0) return;
    if (W(one, 0x48) <= 0x1388 && W(two, 0x48) <= 0x1388) return;
    if (c.A(0x00982790, 0x00eee510, 5) === 0) { h('adcc'); c.A(0x00626470, D(G, 0x20), rec); }
    h('add6');
  });
  // 004c7480 (a list of shorts; ret 4): one's address, 0 past them. 00627e50
  // (vf 0 of the message below; ret 4)
  def(0x004c7480, 1, 'u32', (R, t, i) => (i8(i) < 0 || i8(i) >= R.m.i8(u32(t + 8)) ? 0 : u32(R.m.u32(u32(t + 4)) + 2 * i8(i))));
  def(0x00627e50, 1, 'u32', (R, t, flag) => {
    save(R, R.sp, 'esi');
    const c = caller(R, u32(R.sp - 4), regs(R, { esi: u32(t) }));
    c.A(0x00627da0, t);
    if (u32(flag) & 1) c.A(0x009740b0, null, t);
    return u32(t);
  });
  // 0055d5a0 (vf 0x58 of the message below; a stream; ret 4): written, each
  // list after its length
  def(0x0055d5a0, 1, 'u8', (R, t, s) => {
    const m = R.m, E = R.sp, DB = 0x00d54ec8, W8 = 0x00974400, W16 = 0x00974410, W32 = 0x00974440, WHO = 0x0072c4d0;
    t = u32(t);
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebp', 'edi');
    const r = regs(R, { ebp: t, edi: s }), c = caller(R, u32(E - 0xc), r), N = u32(E - 4), I = u32(E + 4);
    const size = o => { m.w8(N, m.u8(u32(t + o + 8))); return c.a(W8, s, m.u32(N)) !== 0; };
    const each = (o, f) => {
      r.ebx = lo(r.ebx, 0); r.esi = u32(t + o);
      m.w8(I, 0);
      for (let i = 0; i < m.i8(u32(t + o + 8)); r.ebx = lo(r.ebx, ++i), m.w8(I, i)) if (!f(c.X(u32(t + o), 0x24, m.u32(I)))) return false;
      return true;
    };
    const who = x => c.a(WHO, DB, x, s, 0) !== 0;
    const club = x => (m.u8(u32(s + 8)) !== 0 || x === 0 ? c.a(W16, s, x !== 0 ? m.u32(u32(x + 8)) : NONE) !== 0
      : c.a(W16, s, m.u32(u32(x + 8))) !== 0 && c.a(W32, s, c.X(x, 8)) !== 0);
    if (!size(0x20)) return 0;                                               // untested
    save(R, u32(E - 0xc), 'ebx', 'esi');
    c.esp = u32(E - 0x14);
    if (!each(0x20, who) || !size(0x2c) || !each(0x2c, club) || !size(0x38) || !each(0x38, x => c.a(W16, s, x) !== 0)
      || !size(0x44) || !each(0x44, who) || !who(m.u32(u32(t + 0x50)))) return 0;    // untested
    return c.a(0x007388a0, DB, m.u32(u32(t + 0x54)), s, 0, 0) !== 0 ? 1 : 0;
  });
  // 0055d790 (a message about a club's players; four lists: players, clubs,
  // numbers, players; to whom, the club; ret 0x18): filled. 00627da0: given
  // back
  def(0x0055d790, 6, 'none', (R, t, _a, _b, _c, _d, who, club) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const from = [0, 1, 2, 3].map(k => m.u32(u32(E + 4 + 4 * k)));
    m.w32(u32(E - 4), t);
    save(R, u32(E - 4), 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: t }), c = caller(R, u32(E - 0x14), r);
    [0x20, 0x2c, 0x38, 0x44].forEach((o, k) => {
      const to = r.esi = u32(t + o), l = from[k], at = u32(k === 0 ? E - 4 : E + 4);
      c.X(to, 0x18, 1, 1);
      r.edi = l; r.ebx = lo(r.ebx, 0);
      m.w8(at, 0);
      for (let i = 0; i < m.i8(u32(l + 8)); m.w8(at, ++i)) {
        r.ebx = lo(r.ebx, i);
        const p = c.X(l, 0x1c, m.u32(at));
        c.X(to, 4, k === 2 ? u32(m.i16(p)) : m.u32(p));
      }
    });
    m.w32(u32(t + 0x50), who); m.w32(u32(t + 0x54), club);
  });
  def(0x00627da0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi');
    const c = caller(R, u32(E - 8), regs(R, { ebx: 0, esi: t }));
    m.w32(t, 0x00bf657c); m.w32(u32(t + 4), 0x00bf6570);
    for (const [o, vt] of [[0x44, 0x00ab6028], [0x38, 0x00ab5fa4], [0x2c, 0x00af6e68], [0x20, 0x00ab6028]]) {
      const p = m.u32(u32(t + o + 4));
      m.w32(u32(t + o), vt);
      if (p !== 0) { c.A(0x00a3ff52, null, p); m.w32(u32(t + o + 4), 0); }
      m.w8(u32(t + o + 8), 0);
    }
    m.w32(u32(t + 0xc), 0x00ab53bc); m.w32(u32(t + 4), 0x00ab5e84); m.w32(t, 0x00ab534c);
  });
  // 0062ade0 (thiscall; record): for a club run by a person: a message about
  // those of the match whose contract there has a clause for today, and about
  // young ones (vf +0x16c above 800)
  def(0x0062ade0, 1, 'void', (R, t, rec) => {
    const { m, F, G, r, c, D, Y } = framed(R, 0xf0);
    const done = seh(R, F, 0x00a6895f);
    try {
      save(R, G + 0xc, 'ebx', 'esi', 'edi');
      const wd = (k, v) => m.w32(u32(G + k), v), wb = (k, v) => m.w8(u32(G + k), v);
      wd(0x14, 0);
      if (rec === 0) return;
      const a = c.A(PART, null, m.u8(0x00d0d30e));
      c.esp = u32(G - 4);
      const b = c.A(PART, null, m.u8(0x00d0d31d));
      c.esp = G;
      wd(0x78, a); wd(0x6c, b);
      if (D(rec, 8) === 0) return;
      // four empty strings, the two reports' places
      for (const [k, vt] of [[0x48, 0x00ab6028], [0x30, 0x00af6e68], [0x3c, 0x00ab5fa4], [0x1c, 0x00ab6028]]) { wd(k, vt); wd(k + 4, 0); wb(k + 8, 0); }
      wd(0xec, 3);
      wd(0x70, u32(0xfffffa58 - rec));
      const CLUB_ = 0x0074d2e0, PLAYS = 0x007220f0, PERSON = 0x00722050, ADD = 0x0074ff40, WORLD = 0x00d54ec8;
      const empty = k => { if (D(G, k + 4) !== 0) { c.A(0x00a3ff52, null, D(G, k + 4)); wd(k + 4, 0); } };
      for (let s = 0; s < 2; s++) {
        const club = D(rec, 0x14 + 8 * s);
        wd(0x28, u32(rec + 0x14 + 8 * s)); wd(0x18, u32(rec + 0x5a8 + 0x688 * s)); wb(0x13, s);
        wd(0x58, club);
        r.esi = club; r.edi = 0;
        if (club === 0 || c.a(0x0074ecf0, club, 0) === 0) continue;
        h('aed9');
        for (const k of [0x48, 0x30, 0x3c, 0x1c]) { empty(k); wb(k + 8, 0); }
        if (c.A(CLUB_, club) === 0) continue;                                  // untested
        if (c.a(0x00756e00, c.A(CLUB_, club)) === 0) continue;
        // who runs it
        wd(0x5c, 0x00adb57c); wd(0x60, 0); wb(0x64, 0); wb(0xec, 4);
        const L = u32(G + 0x5c);
        c.A(0x00756e50, c.under([L], () => c.A(CLUB_, club)), L);
        const boss = c.A(0x007ce5c0, vb(m, c.X(L, 0x24, 0), 4));
        wd(0x7c, boss); wb(0xec, 3);
        c.A(0x00425230, L);
        if (boss === 0) { h('afc1'); continue; }                               // untested
        wd(0x54, 0);
        const own = D(G, 0x18), played = () => m.i8(own);
        if (played() > 0) wd(0x74, u32(D(G, 0x70) + own));
        for (let k = r.ebx = 0; k < played(); wd(0x54, r.ebx = ++k)) {
          const id = D(rec, 0x688 * s + 0x40 * k + 0x66c);
          if (id === NONE) continue;
          const who = r.esi = c.A(0x004047b0, WORLD, id);
          wd(0x68, who);
          if (who === 0 || c.A(PLAYS, who) === 0 || c.X(c.A(PLAYS, who), 0x80) === 0) continue;
          if (c.x(who, 0x144) !== 0 || c.A(PERSON, who) === 0) continue;
          const x = r.edi = c.A(PERSON, who);
          if (x === 0) continue;
          if (c.x(x, 0x20) === 0) {
            if (i16(c.X(x, 0x16c)) > 0x320) { h('b1a7'); c.A(ADD, u32(G + 0x1c), who); }
            r.edi = 0;
            continue;
          }
          wb(0x2c, 0);
          for (let q = 0; i8(q) < i8(c.a(0x00769020, x)); wb(0x2c, ++q)) {
            const one = r.esi = c.A(0x007690e0, x, D(G, 0x2c));
            let now = false;
            if (one !== 0) {
              const at = c.A(0x004c48c0, one, u32(G + 0x80));
              wd(0x14, r.ebx = u32(D(G, 0x14) | 1));
              now = c.a(0x00401200, at, 0x00d54f98) !== 0 && Y(one, 0x50) === 1;
            }
            if (D(G, 0x14) & 1) { wd(0x14, D(G, 0x14) & ~1); wd(0x80, 0x00ab53bc); }
            const other = now ? D(one, 4) : 0;
            if (other !== 0) {
              h('b10f');                                                       // untested
              r.ebx = other;
              c.A(ADD, u32(G + 0x48), who);
              c.A(ADD, u32(G + 0x30), other);
              c.A(0x004c72b0, u32(G + 0x3c), c.A(0x007723d0, one, 0));
              if (c.a(0x0067e030, x, D(G, 0x58)) !== 0 && i16(c.A(0x007723d0, one, 0)) >= 0x1e) {
                h('b159');                                                     // untested
                c.A(0x0060ae40, D(G, 0x6c), x, one, 0, D(rec, 8 * (Y(G, 0x13) === 0 ? 1 : 0) + 0x14));
              }
            }
            r.ebx = q + 1;
          }
          r.ebx = k; r.edi = 0;
        }
        r.esi = club;
        if (m.i8(u32(G + 0x24)) + m.i8(u32(G + 0x50)) <= 0) continue;
        h('b1dd');
        const M = u32(G + 0x88);
        c.A(0x00627d20, M);
        wb(0xec, 5);
        c.A(0x0055d790, M, u32(G + 0x48), u32(G + 0x30), u32(G + 0x3c), u32(G + 0x1c), boss, club);
        c.A(0x0064fd50, D(G, 0x78), M, club, 0);
        wb(0xec, 3);
        c.A(0x00627da0, M);
      }
      wd(0x28, u32(rec + 0x24)); wd(0x18, u32(rec + 0x5a8 + 0xd10)); wb(0x13, 2);
      r.esi = 0x00ab6028;
      wd(0x1c, 0x00ab6028);
      empty(0x1c); wb(0x24, 0); wd(0x3c, 0x00ab5fa4);
      empty(0x3c); wb(0x44, 0); wd(0x30, 0x00af6e68);
      empty(0x30); wb(0x38, 0); wd(0x48, 0x00ab6028);
      empty(0x48);
    } finally { done(); }
  });
  // 00640ed0 (thiscall; record): the season's best: only without a league match
  def(0x00640ed0, 1, 'void', (R, t, rec) => {
    const { m, F, G, r, c, D, U, W, Y } = framed(R, 0x450);
    const done = seh(R, F, 0x00a68bd1);
    const HIRED = 0x007220f0, LAND = 0x0074d2f0, CLUB_ = 0x0074d2e0, RANDOM = 0x00982790;
    try {
      const wd = (k, v) => m.w32(u32(G + k), v), wb = (k, v) => m.w8(u32(G + k), v), x = u32(rec + 4);
      save(R, G + 0xc, 'ebx', 'esi', 'edi');
      r.edi = x;
      wd(0x28, t);
      const part = k => { const v = c.A(PART, null, m.u8(k)); c.esp = u32(c.esp - 4); return v; };
      const rnd = n => c.A(RANDOM, 0x00eee510, n);
      // news of a player of the club: message M (its state n), what is kept
      // of the club's row at G + AT, of kind k with the flag fl
      const tell = (M, n, AT, who, club, news, foe, k, fl) => {
        c.A(0x00627a90, M);
        wd(0x44c, n);
        const q = c.A(0x00753030, c.A(CLUB_, club));
        wd(AT, q === 0 ? 0 : vb(m, q, 4));
        const rest = [0, foe, 0, 1, k, fl, 0, 0];
        const land = c.under(rest, () => c.A(LAND, club));
        const row = c.under([D(G, AT), who, land, ...rest], () => c.A(CLUB_, club));
        c.A(0x00570a50, M, row, D(G, AT), who, land, ...rest);
        c.A(0x0064ffd0, news(), M, who, 6, 0);
        wd(0x44c, NONE);
        c.A(0x00627ba0, M);
      };
      part(0x00d0d310);
      const a = part(0x00d0d30c);
      wd(0x3c, a);
      const b = part(0x00d0d315);
      wd(0x2c, b);
      c.esp = G;
      r.esi = a;
      if (a !== 0 && D(a, 8) !== 0 && c.A(0x007ce5f0, D(a, 8)) !== 0 && league(c, D, D(rec, 8))) return;
      wb(0x16, 0);
      for (let s = 0; s < 2; wb(0x16, ++s)) {
        const club = r.edi = D(rec, 0x14 + 8 * s);
        r.ebx = s; r.esi = x;
        if (club === 0 || D(club, 0x20) !== 0) continue;
        c.A(0x00636df0, t, club);
        if (D(x, 4) !== 0) c.X(D(x, 4), 0x110, club);
        wb(0x17, 0); wd(0x38, 0x688 * s);
        for (let i = 0; i < 0x17; wb(0x17, ++i)) {
          const q = u32(rec + 0x688 * s + (i << 6)), id = D(q, 0x66c);
          wd(0x20, q);
          if (id === NONE) continue;
          const who = r.esi = personOf(c, id);
          if (who === 0 || c.A(HIRED, who) === 0 || c.X(c.A(HIRED, who), 0x80) === 0 || c.x(who, 0x144) !== 0) continue;
          const st = r.ebx = c.A(0x00722030, who);
          wd(0x24, st);
          if (st === 0) continue;
          if (i > 0xa && Y(q, 0x687) === 0) {
            // on the bench all match: he may take it badly
            if (c.A(PLAYER, who) === 0) continue;                // untested
            if (i8(c.X(c.A(PLAYER, who), 0x174)) <= 5) continue;       // (not the virtual base's, as next)
            const n = i8(c.X(vb(m, c.A(PLAYER, who), 4), 0x174));
            if (c.A(RANDOM, 0x00eee510, n) !== 0) continue;
            h('10c1');
            c.under([NONE], () => c.A(PLAYER, who));
            c.A(0x0062c760, c.A(PLAYER, who), -1);
            continue;
          }
          const job = c.X(who, 0xe4, club);
          wd(0xc, job);
          if (c.A(PLAYER, who) !== 0 && job !== 0) {
            if ((Y(q, 0x694) & 3) !== 0) {
              // taken off or sent off: one well enough known minds it
              h('1111');
              const fame = () => i16(c.X(c.A(PLAYER, who), 0x10));
              let known = fame() > 0x1c52;
              if (!known) { m.w16(u32(G + 0x10), W(club, 0x48)); known = fame() > W(club, 0x48) - 0x2ee; }
              if (known) {
                h('1152');
                if ((c.x(job, 0x20) === 3 || c.x(job, 0x20) === 1 || c.x(job, 0x20) === 2) && i8(c.X(who, 0x174)) < 6 && rnd(i8(c.X(who, 0x174))) === 0) {
                  h('11af');
                  wd(0x30, D(job, 0x28));
                  if ((D(job, 0x2c) & 0x40000) !== 0) { h('11cc'); c.A(0x00764ef0, job, 0, 8); } else c.A(0x00764ef0, job, 0, 0x40000);
                }
              }
            } else {
              wd(0x30, D(job, 0x28));
              if ((D(job, 0x2c) & 8) !== 0) { h('11fe'); c.A(0x007630c0, job, 0, 8); wd(0x30, D(job, 0x28)); }
              if ((D(job, 0x2c) & 0x40000) !== 0) {
                h('1224');
                const pl = c.A(PLAYER, who);
                wd(0x10, pl);
                const n = i8(c.X(c.A(PLAYER, who), 0xbc));
                wd(0x18, n);
                wd(0x10, rnd(i8(c.X(vb(m, pl, 4), 0x174))));
                if ((rnd(n) | 0) < (D(G, 0x10) | 0)) { h('1284'); c.A(0x007630c0, job, 0, 8); }
              }
            }
          }
          if (c.A(PLAYER, who) !== 0 && i16(c.X(c.A(PLAYER, who), 0x16c)) >= 0x41a && job !== 0 && club !== 0 && c.A(CLUB_, club) !== 0
            && c.A(0x00753030, c.A(CLUB_, club)) !== 0 && c.A(LAND, club) !== 0) {
            h('1303');
            const pl = c.A(PLAYER, who);
            wd(0x18, pl);
            wd(0x10, rnd(0xbb8));
            if (i16(c.X(pl, 0x10)) > (D(G, 0x10) + 0x1770 | 0) && rnd(i8(c.X(who, 0x17c))) === 0
              && c.x(c.A(PLAYER, who), 0x20) === 0 && rnd(0xa) === 0) {
              h('1389');
              c.A(0x0052c560, job, -20);
              wd(0x18, c.A(PART, null, m.u8(0x00d0d30e)));
              tell(u32(G + 0x50), 0, 0x10, who, club, () => D(G, 0x18), 0, 0xc, 0x100000);
            }
          }
          if (c.A(PLAYER, who) !== 0 && job !== 0 && c.A(CLUB_, club) !== 0 && Y(club, 0x24) !== 1 && Y(q, 0x682) > 0 && (Y(q, 0x694) & 0x10) !== 0) {
            h('1499');
            c.A(0x0052c560, job, -20);
            c.A(0x00764ef0, job, 0x2000000, 0);
            wd(0x18, c.A(PART, null, m.u8(0x00d0d30e)));
            tell(u32(G + 0x1a0), 1, 0x10, who, club, () => D(G, 0x18), 0, 0xf, 0x2000000);
          }
          if (c.A(PLAYER, who) !== 0 && job !== 0 && c.A(CLUB_, club) !== 0 && Y(club, 0x24) !== 1 && (Y(q, 0x694) & 8) !== 0) {
            const foe = D(rec, 0x14 + 8 * (1 - s)), row = foe !== 0 ? c.A(CLUB_, foe) : 0;
            if (foe !== 0) wd(0x18, row);
            if (row !== 0) {
              h('15e3');
              const pl = r.ebx = c.A(PLAYER, who), lim = i16(c.A(0x00754570, c.A(CLUB_, club)));
              m.w16(u32(G + 0x10), lim);
              if (i16(c.X(pl, 0x10)) >= lim && rnd(i8(c.X(who, 0x17c))) === 0) {
                h('1634');
                r.ebx = job;
                c.A(0x0052c560, job, -20);
                c.A(0x00764ef0, job, 0x400000, 0);
                r.ebx = c.A(PART, null, m.u8(0x00d0d30e));
                tell(u32(G + 0x2f0), 2, 0xc, who, club, () => r.ebx, row, 0x3d, 0x400000);
              }
              r.ebx = D(G, 0x24);
            }
          }
          if (c.a(HAS, club, 0) !== 0 && Y(q, 0x68a) !== 0 && c.a(0x0062cc00, t, st) !== 0) {
            h('173b');
            const pl = c.A(PLAYER, vb(m, st, 4));
            wd(0xc, pl);
            if (pl === 0) continue;
            if (c.A(0x007cb1f0, pl) !== 0) {
              const stat = (k, f) => w64(m, u32(G + k), C(R, u32(c.esp - 4), r, f, c.A(0x007cb1f0, pl)));
              stat(0x18, 0x007c87b0); stat(0x30, 0x004280a0); stat(0x48, 0x00413f50);
              const all = c.under([1], () => c.A(0x007ce5f0, D(a, 8)));
              w64(m, u32(G + 0x40), C(R, u32(c.esp - 8), r, 0x007cb100, all, 1));
              const j = c.X(who, 0xe4, club);
              wd(0x10, j);
              if (j === 0) continue;
              const base = x => vb(m, x, 4), SELF = 0x007ce5c0;
              const lim = f64(m, u32(G + 0x48)) <= f64(m, 0x00becc58) ? f64(m, u32(G + 0x40)) + f64(m, 0x00adb638) : f64(m, u32(G + 0x30)) + f64(m, 0x00adb5d8);
              if (lim < f64(m, u32(G + 0x18))) {
                // far above what he does as a rule: the club's own man says so
                h('1807');
                c.A(0x00621f90, D(G, 0x2c), c.under([club, 0x27, 0x31, 0], () => c.A(SELF, base(st))), club, 0x27, 0x31, 0);
                c.A(0x00764ef0, j, 8, 0);
                const MAN = 0x0074f5b0;
                if (c.A(MAN, club, 1) !== 0 && c.A(SELF, base(c.A(MAN, club, 1))) !== 0) {
                  h('1865');
                  const man = c.A(MAN, club, 1);
                  wd(0x18, man);
                  r.ebx = m.u32(base(st));
                  const v = c.under([0], () => c.X(base(st), 0x17c));
                  const by = u32((v & 0xffff0000) | (i8(v) * 5 & 0xffff));
                  r.eax = by;
                  const boss = c.under([by, 0], () => c.A(SELF, base(man)));
                  c.X(base(st), 0x1c0, boss, by, 0);
                }
              } else {
                wd(0x34, D(j, 0x2c));
                if ((D(j, 0x28) & 4) !== 0) {
                  h('18d5');
                  r.ebx = pl;
                  c.A(0x00621f90, D(G, 0x2c), c.under([club, 0x28, 3, 0], () => c.A(SELF, base(pl))), club, 0x28, 3, 0);
                  c.A(0x007630c0, j, 4, 0);
                  c.A(0x00634aa0, t, pl, club, 4, 0, 0);
                } else if ((D(j, 0x28) & 0x10) !== 0) {
                  h('1918');
                  c.A(0x007630c0, j, 0x10, 0);
                  c.A(0x00634aa0, t, pl, club, 0x10, 0, 0);
                }
              }
            }
          }
          if (c.A(PLAYER, who) !== 0) c.X(c.A(PLAYER, who), 0x190, u32(i8(Y(q, 0x686))));
          r.ebx = rec;
          const one = D(rec, 0x14), two = D(rec, 0x1c);
          if (one === 0 || c.A(LAND, one) === 0 || two === 0 || c.A(LAND, two) === 0) continue;
          wd(0x18, one);
          const land = r.ebx = c.A(LAND, two);
          if (c.A(LAND, one) === land && Y(q, 0x682) !== 0) {
            h('19d3');
            const st = c.A(0x007cb1f0, c.A(PLAYER, who));
            if (st === 0) continue;
            if (C(R, u32(c.esp - 0x14), r, 0x007c97a0, c.A(0x007cb1f0, c.A(PLAYER, who)), 0xc, 5, m.u32(0x00ab6e90), m.u32(0x00ab6e94)) === 0) continue;
            if (c.X(who, 0x60) === 0 || c.A(LAND, club) === 0) continue;
            const land2 = r.ebx = D(c.X(who, 0x60), 0x8c);
            if (land2 === D(c.A(LAND, club), 0x8c) || c.A(0x007220f0, who) === 0) continue;
            if (i16(c.X(c.A(0x007220f0, who), 0x10)) > 0x1676) {
              h('1a86');
              if (i8(c.X(who, 0x164)) <= 0xa || i8(c.X(who, 0x16c)) >= 0xf) continue;
              if (i8(c.X(who, 0x178)) >= 0xa && i8(c.X(who, 0x17c)) >= 0xa) continue;
              if (c.X(c.X(who, 0x60), 8) === 0x301 && (rnd(3) === 0 || rnd(0xa) === 0)) {
                h('1af7');
                // (clears a flag only where it is not set)
                const j = c.X(who, 0xe4, club);
                if (j !== 0 && (D(j, 0x28) & 0x2000000) === 0) { h('1b15'); m.w32(u32(j + 0x28), D(j, 0x28) & 0xfdffffff); m.w32(u32(j + 0x2c), D(j, 0x2c)); }
              }
            }
          }
        }
      }
    } finally { done(); }
  });
  // 006ada80 (thiscall; record): the players' comments: not for this kind
  // of competition (vf 0x68)
  def(0x006ada80, 1, 'u8', (R, t, rec) => {
    const { m, F, G, r, c, D, U, W, Y, I } = framed(R, 0x108);
    const done = seh(R, F, 0x00a6bec7);
    const ASK = 0x006aa440, TOLD = 0x006aa090, TELL = 0x006a98d0, KEEP = 0x004c4830, RANDOM = 0x00982790, RNG = 0x00eee510;
    const CP = core('crt-pow', 'CMCrtPow'), DAYS = 0x00975ee0, TODAY = 0x00d54f98, STAT = 0x007c97a0, ADD = 0x0054e8c0;
    try {
      const wd = (k, v) => m.w32(u32(G + k), v), ww = (k, v) => m.w16(u32(G + k), v), wb = (k, v) => m.w8(u32(G + k), v);
      const K = a => f64(m, a), STATE = 0x104, NOTE = u32(G + 0x5c);
      save(R, G + 0xc, 'ebx', 'esi', 'edi');
      r.edi = 0;
      wd(0x24, 0); wd(0x20, t);
      // the note about the match (00af2e54), still empty
      wd(0x5c, 0x00af2e54); wd(0x60, DATE_VT); ww(0x66, 0x76c); ww(0x64, 0); wd(0x6c, 0x00ae0f88); wd(0x70, 0x00ae0f78);
      wd(0x74, NONE);
      for (const k of [0x78, 0x7c, 0x80, 0x8c, 0x88]) wd(k, 0);
      wd(0x68, NONE);
      wd(STATE, 0); wd(0x54, 0); wb(0x46, 0); wb(0x13, 0);
      const days = c.A(0x00975770, TODAY, 0x00d54fa4);
      const part = c.A(PART, null, m.u8(0x00d0d315));
      wd(0xa0, part);
      if ((days | 0) <= 0x190) { h('db47'); wb(0x13, 1); }
      const comp = D(rec, 8), x = u32(rec + 4);
      if (comp === 0 || c.x(comp, 0x68) !== 0 || c.x(comp, 0x58) !== 0 || c.x(comp, 0x5c) !== 0) return 0;
      let weight = W(comp, 0x60);
      wd(0x54, weight & 0xffff);
      if (D(rec, 0x44) !== 0 && c.X(D(rec, 0x44), 8) === 0x14) {
        h('dba9');                                               // untested
        wd(0x58, weight); weight = i16(ftol(weight * K(0x00ab6d30))); wd(0x54, weight);
      }
      if (weight < 1) { h('dbcb'); weight = 1; wd(0x54, 1); }    // untested
      wd(0x98, 0);
      for (let k = 0; k < 2; wd(0x98, ++k)) {
        const club = D(x, 0x10 + 8 * k), foe = D(x, 0x18 - 8 * k), nat = D(club, 0x1c);
        r.ebx = club; r.esi = foe; r.edi = nat;
        wd(0x40, x); wd(0x1c, club); wd(0x30, nat);
        wb(0x47, c.a(0x0074ecc0, club, foe) !== 0 ? 1 : 0);
        if (c.a(0x00628c60, D(G, 0xa0), club, foe) !== 0) { h('dc40'); wb(0x46, 1); }   // untested
        // his club's own notes A, the game's B, the runs T
        const A = D(nat, 0x50);
        wd(0x34, A);
        if (A === 0) no(0x006adc50);
        let B = D(nat, 0x4c);
        if (B === 0) {
          h('dc76');                                             // untested
          B = c.A(NEW, null, 0x3d8);
          if (B !== 0) B = c.A(0x006aa9b0, B);
          m.w32(u32(nat + 0x4c), B);
        }
        wd(0x14, B);
        const T = D(nat, 0x54);
        wd(0x2c, T);
        r.esi = x;
        if (c.x(D(x, 4), 0x58) !== 0 && Y(club, 0x24) !== 1) continue;   // untested
        if (D(club, 0x20) !== 0) continue;
        const season = U(c.A(0x007af630, x), 0x3c);
        ww(0x48, season);
        m.w8(u32(T + 0x10), Y(T, 0x10) + 1);
        r.edi = T;
        c.A(0x007b2290, x, club, NOTE);
        const home = Y(G, 0x84) === 1;
        if (home) {
          // the gate: their sum and average
          const n = (Y(T, 0x11) + 1) & 0xff;
          m.w16(u32(T + 0x12), U(T, 0x12) + 1);
          m.w8(u32(T + 0x11), n);
          const sum = u32(D(T, 0x14) + D(rec, 0xc8));
          m.w32(u32(T + 0x14), sum);
          m.w32(u32(A + 0xd8), n !== 0 ? div(sum | 0, i8(n)) : sum);
          m.w16(u32(A + 0xdc), 0);
        }
        r.edi = A; r.esi = t; r.ebx = club;
        const ask = n => c.a(ASK, t, n, nat, 1) !== 0, id = () => D(club, 8), told = n => c.a(TOLD, t, id(), n) !== 0;
        const quiet = () => Y(G, 0x13) !== 0;
        const tell = n => { if (!quiet() && !told(n)) { h('tell'); c.A(TELL, t, id(), n); } };
        const goals = () => I(G, 0x90), against = () => I(G, 0x91);
        // the largest gate, takings, the smallest gate
        for (const [n, o, from, less] of [[3, 0x18, 0xc8, false], [4, 0x58, 0xcc, false], [5, 0x98, 0xc8, true]]) {
          if (!ask(n) || !home) continue;
          const v = D(rec, from), beats = p => D(p, o) === NONE || (less ? (v | 0) < (D(p, o) | 0) : (v | 0) > (D(p, o) | 0));
          if ((v | 0) <= 0 || !beats(A)) continue;
          h('dd' + n);
          m.w32(u32(A + o), v);
          c.A(KEEP, u32(A + o + 4), NOTE);
          if (!beats(B)) continue;
          h('de' + n);
          if (W(T, 0x12) >= 0x32) tell(n);
          m.w32(u32(B + o), v);
          c.A(KEEP, u32(B + o + 4), NOTE);
        }
        // the results: the biggest win, defeat, number of goals (each with
        // one of its own for a competition with vf 0x30)
        const result = (n, o, better, enough, say) => {
          const beats = p => D(p, o + 0xc) === NONE || c.a(better, NOTE, u32(p + o)) !== 0;
          if (!beats(A)) return;
          h('df' + n);
          c.A(KEEP, u32(A + o), NOTE);
          if (!beats(B)) return;
          h('e0' + n);
          if (enough()) { h('e1' + n); say(); }                  // untested
          c.A(KEEP, u32(B + o), NOTE);
        };
        const special = () => c.x(D(x, 4), 0x30) !== 0;
        const both = () => goals() + against();
        if (ask(7) && goals() > against()) result(7, 0xe0, 0x00783670, () => goals() - against() >= 6, () => tell(7));
        if (ask(8) && special() && goals() > against()) result(8, 0x11c, 0x00783670, () => goals() - against() >= 6, () => { if (!told(7)) tell(8); });
        if (ask(9) && goals() < against()) result(9, 0x158, 0x007836c0, () => against() - goals() >= 6, () => tell(9));
        if (ask(0xa) && both() > 0) result(10, 0x194, 0x00783710, () => both() >= 8, () => tell(0xa));
        if (ask(0xb) && special() && both() > 0) result(11, 0x1d0, 0x00783710, () => both() >= 8, () => { if (!told(0xa)) tell(0xb); });
        // the runs: wins, defeats, without defeat, without a win
        const run = (n, o, note, long) => {
          const p = u32(T + o), day = U(0x00d54f9c, 0), year = U(0x00d54f9e, 0);
          m.w32(p, D(p, 0) + 1);
          if (D(p, 0) === 1) { m.w16(u32(p + 0xa), year); m.w16(u32(p + 8), day); }
          m.w16(u32(p + 0x12), year); m.w16(u32(p + 0x10), day);
          r.edi = p;
          if (!ask(n)) return;
          const beats = q => D(q, note) === NONE || (D(p, 0) | 0) > (D(q, note) | 0);
          if (!beats(A)) return;
          h('e4' + n);
          c.A(ADD, u32(A + note), p);
          if (!beats(B)) return;
          h('e5' + n);
          r.ebx = u32(B + note);
          if ((D(p, 0) | 0) >= long && c.a(0x00401200, u32(p + 4), u32(B + note + 4)) === 0) tell(n);
          c.A(ADD, u32(B + note), p);
        };
        const stop = o => m.w32(u32(T + o), 0);
        if (goals() > against()) { run(0xc, 0x18, 0x20c, 6); stop(0x2c); stop(0x54); }
        else if (goals() < against()) { run(0xd, 0x2c, 0x220, 6); stop(0x18); stop(0x40); }
        if (goals() >= against()) { run(0xe, 0x40, 0x234, 0xc); stop(0x2c); }
        if (goals() <= against()) { run(0xf, 0x54, 0x248, 0xc); stop(0x18); }
        // the players
        wd(0xa4, k); wd(0x9c, 0x688 * k);
        const kind = Y(club, 0x24) !== 1 ? 5 : 4;
        for (let i = 0; i < 0x17; i++) {
          wd(0x58, i);
          const q = u32(rec + 0x688 * k + (i << 6) + 0x668);
          wd(0x50, q);
          let much = 0;
          const set = v => { much = v | 0; wd(0x28, much); };
          set(0);
          if ((i > 0xa && Y(q, 0x1f) === 0) || D(q, 4) === NONE) continue;
          const who = r.esi = personOf(c, D(q, 4));
          if (c.x(who, 0x144) !== 0 || c.A(PLAYER, who) === 0) continue;
          const pid = () => D(who, 8), age = () => c.x(who, 0x68);
          if (Y(club, 0x24) === 1 && D(club, 0x20) !== 0xa && D(D(x, 0x10 + 8 * k), 0x20) !== 1 && ask(0x1b)) {
            // the oldest
            if (W(B, 0x388) === -1 || age() > W(B, 0x388)) {
              h('e92b');                                         // untested
              if (D(B, 0x38c) !== pid() && age() > 0x1e && !told(0x1b)) c.A(TELL, t, id(), 0x1b);
              m.w16(u32(B + 0x388), age());
              m.w32(u32(B + 0x38c), pid());
            }
          }
          wd(0x40, x);
          if (c.x(D(x, 4), 0x58) !== 0) continue;                // untested
          const st = c.A(0x007cb1f0, c.A(PLAYER, who));
          wd(0x4c, st);
          if (st === 0 || c.A(0x007c8870, st, kind) === 0) continue;
          const stat = (n, w) => ftol(C(R, u32(c.esp - 0x14), r, STAT, st, n, w, D(0x00ab6e90, 0), D(0x00ab6e94, 0)));
          const power = (n, y) => { w64(m, u32(G + 0x38), n); return ftol(CP.ciPow(n, y)); };
          if (Y(q, 0x22) > 7) { h('e9e1'); set(Y(q, 0x22) - 6); set(power(much, K(0x00bfc7a8))); }
          // a figure of his season (byte, who, season) in A and B
          const best = (v, o, n, line, more) => {
            const beats = p => Y(p, o) === 0xff || i8(v) > I(p, o);
            if (!beats(A)) return;
            h('ea' + n);
            m.w8(u32(A + o), v); m.w32(u32(A + o + 4), pid()); m.w16(u32(A + o + 8), 0);
            if (!beats(B)) return;
            h('eb' + n);
            if (W(T, 0x68) >= 3 && line(i8(v)) && !(D(B, o + 4) === pid() && U(B, o + 8) === U(G, 0x48)) && (n === 0x13 || !quiet())) {
              h('ec' + n);                                       // untested
              if (!told(n)) c.A(TELL, t, id(), n);
              set(much + more);
            }
            m.w8(u32(B + o), v); m.w32(u32(B + o + 4), pid()); m.w16(u32(B + o + 8), U(G, 0x48));
          };
          if (Y(q, 0xe) !== 0) {
            // goals
            const n = Y(q, 0xe);
            set(much + power(n + 1, K(0x00bfc7a8)));
            const v = stat(2, kind);
            if (ask(0x10)) best(v, 0x25c, 0x10, y => y > 3, 0x64);
            if (c.x(D(x, 4), 0x30) !== 0) {
              // of one competition: his goals there
              h('eb61');
              const w_ = stat(2, 1);
              if (ask(0x11)) best(w_, 0x268, 0x11, () => no(0x006aebe6), 0x64);
            }
            if (ask(0x12)) {
              const beats = p => Y(p, 0x274) === 0xff || n > I(p, 0x274);
              if (beats(A)) {
                h('ea12');
                m.w8(u32(A + 0x274), n); m.w32(u32(A + 0x278), pid());
                c.A(KEEP, u32(A + 0x27c), NOTE);
                if (beats(B)) {
                  h('eb12');
                  if (n >= 4 && !quiet()) { h('ece4'); if (!told(0x12)) c.A(TELL, t, id(), 0x12); set(much + 0x32); }   // untested
                  m.w8(u32(B + 0x274), n); m.w32(u32(B + 0x278), pid());
                  c.A(KEEP, u32(B + 0x27c), NOTE);
                }
              }
            }
          }
          if (Y(q, 0x14) !== 0) {
            // assists
            set(much + power(Y(q, 0x14) + 1, K(0x00adb608)));
            const v = stat(6, kind);
            wb(0x1b, v);
            if (ask(0x13)) best(v, 0x2b8, 0x13, () => true, 0x32);
          }
          if (D(q, 4) === D(rec, 0xd0)) {
            // the best of the match
            const v = stat(0xd, kind);
            set(much + 0x1e);
            wb(0x1b, v);
            if (ask(0x15)) best(v, 0x2d0, 0x15, () => true, 0x32);
          }
          if (Y(q, 0x19) !== 0 || Y(q, 0x1a) !== 0) {
            // cards: yellow ones and three times the red ones
            h('efb7');                                           // untested
            const y = i8(stat(0xb, kind)), z = i8(stat(0xc, kind)), sum = p => I(p, 0x2dd) * 3 + I(p, 0x2dc);
            wb(0x1b, z);
            if (ask(0x16) && (Y(A, 0x2dc) === 0xff || z * 3 + y > sum(A))) {
              const put = (p, s) => { m.w8(u32(p + 0x2dc), y); m.w8(u32(p + 0x2dd), z); m.w32(u32(p + 0x2e0), pid()); m.w16(u32(p + 0x2e4), s); };
              put(A, 0);
              if (Y(B, 0x2dc) === 0xff || z * 3 + y > sum(B)) {
                if (W(T, 0x68) >= 3 && y >= 2 && z >= 2 && !(D(B, 0x2e0) === pid() && U(B, 0x2e4) === U(G, 0x48))) tell(0x16);
                put(B, U(G, 0x48));
              }
            }
          }
          if (c.x(D(rec, 8), 0x30) !== 0) {
            // two totals of the season so far: the highest of the club, of
            // the game
            const total = (n, f, o, least) => {
              const v = c.A(f, st);
              wd(0x40, v);
              if (!ask(n)) return;
              const beats = p => U(p, o) === 0xffff || i16(v) > W(p, o);
              if (!beats(A)) return;
              m.w16(u32(A + o), v); m.w32(u32(A + o + 4), pid());
              if (!beats(B)) return;
              h('f1bb:' + n);
              if (W(T, 0x68) >= 3 && D(B, o + 4) !== pid() && !quiet() && W(B, o) > least) {
                h('f1df');                                                  // untested
                if (!told(n)) c.A(TELL, t, id(), n);
                set(much + 0x64);
              }
              m.w16(u32(B + o), v); m.w32(u32(B + o + 4), pid());
            };
            h('f14e');
            total(0x17, 0x007caa10, 0x2e8, 0x64);
            if (Y(q, 0xe) !== 0) { h('f23d'); total(0x18, 0x007ca9c0, 0x2f0, 0x32); }
          }
          // the youngest and the oldest one to play: days between his birth
          // and today against the noted ones
          const temp = (bit, k_, s, f) => {
            const born = c.X(who, 0x5c, u32(G + k_));
            wd(0x24, D(G, 0x24) | bit);
            if (s !== 0) wd(STATE, s);
            const v = f(born);
            wd(STATE, 0);
            wd(0x24, D(G, 0x24) & ~bit); wd(k_, DATE_VT);
            return v;
          };
          const older = (p, o) => born => {
            const noted = c.A(DAYS, u32(p + o + 0x10), u32(p + o));
            wd(0x38, noted);
            return (c.A(DAYS, TODAY, born) | 0) - (noted | 0);
          };
          const put = (p, o, k_) => {
            const born = c.X(who, 0x5c, u32(G + k_));
            m.w16(u32(p + o + 6), U(born, 6)); m.w16(u32(p + o + 4), U(born, 4));
            m.w32(u32(p + o + 8), pid());
            wd(k_, DATE_VT);
            c.A(KEEP, u32(p + o + 0xc), NOTE);
          };
          const extreme = (n, o, sign, bits, at_, line) => {
            const beats = (p, i) => D(p, o + 0x18) === NONE || temp(bits[i], at_[i], (n === 0x19 ? 1 : 3) + i, older(p, o)) * sign > 0;
            if (!ask(n) || !beats(A, 0)) return;
            h('f6' + n);
            put(A, o, at_[2]);
            if (!beats(B, 1)) return;
            h('f7' + n);
            if (W(T, 0x68) >= 3 && temp(bits[2], at_[3], 0, born => line(U(0x00d54f9e, 0) - U(born, 6)) && D(B, o + 8) !== pid() && !quiet())) {
              h('f8' + n);                                       // untested
              if (!told(n)) c.A(TELL, t, id(), n);
              if (n === 0x1a) set(ftol(i16(much) * K(0x00adb5c8)));
            }
            put(B, o, at_[4]);
          };
          extreme(0x19, 0x2f8, -1, [1, 2, 4], [0xb8, 0xa8, 0xf0, 0xd8, 0xc8], y => y < 0x14);
          extreme(0x1a, 0x340, 1, [8, 0x10, 0x20], [0xe8, 0xc0, 0xb0, 0xd0, 0xe0], y => y > 0x23);
          // what others make of him after such a match
          if (i16(much) < 0x28 || c.A(PLAYER, who) === 0 || weight < 5 || c.x(who, 0x154) !== 0) continue;
          h('f806');
          let v = i16(much);
          const by = () => { v = i16(ftol(v * (weight * K(0x00becc40) + K(0x00ab62b8)))); };
          if (Y(G, 0x47) !== 0) { h('f81a'); by(); }             // untested
          if (Y(G, 0x46) !== 0) { h('f851'); by(); }             // untested
          else if (Y(G, 0x47) === 0) {
            const rep = W(club, 0x48);
            if (weight < div(rep, 500)) {
              h('f911');
              const n = div(Math.imul(weight, 500), rep), lo_ = K(0x00ab6eb0), hi = K(0x00ab62b8);
              const y = n < lo_ ? lo_ : n > hi ? hi : n;
              wd(0x38, v);
              v = i16(ftol(v * y));
            }
          }
          if (Y(club, 0x24) !== 1) {
            h('f88c');                                           // untested
            const n = ftol(C(R, u32(c.esp - 8), r, 0x00413f30, st, 5));
            if ((c.A(RANDOM, RNG, u32(n + 1)) | 0) < 1) by();
          }
          wd(0x38, v);
          const over = n => v > ((c.A(RANDOM, RNG, n) + 0xfa) | 0);
          const views = man => { const y = c.A(0x00722030, man); c.X(vb(m, y, 4), 0x1bc, who, 0x32, 0); };
          if (over(0xfa0)) {
            h('f98e');                                           // untested
            const g = D(club, 0x1c);
            if (g !== 0) {
              const e = c.A(0x007531b0, g, 1, who);
              if (e !== 0) m.w8(u32(e + 2), 0x64); else c.A(0x007526c0, D(club, 0x1c), 1, 0x32, 3, who);
            }
          }
          if (over(0xfa0)) {
            h('f9ce');                                           // untested
            const man = () => vb(m, c.A(HOLDER, club, 1), 4);
            if (c.A(HOLDER, club, 1) !== 0 && c.A(0x00722030, man()) !== 0) views(man());
          }
          if (over(0xfa0)) {
            h('fa3e');                                           // untested
            const own = () => c.A(0x0074d2e0, club), man = () => vb(m, D(own(), 0xb4), 4);
            if (own() !== 0 && D(own(), 0xb4) !== 0 && c.A(0x00722030, man()) !== 0) views(man());
          }
          wd(0x40, 0);
          for (let j = 0; i16(j) < W(club, 0x64); wd(0x40, ++j)) {
            const e = r.edi = c.X(u32(club + 0x5c), 0x24, j);
            if (e === 0) continue;
            const y = vb(m, e, 4);
            if (c.A(PLAYER, y) === 0 || c.A(0x007ce5c0, y) === 0 || c.A(0x007ce5c0, y) === who) continue;
            if (v > ((c.A(RANDOM, RNG, 0x1b58) + 0xfa) | 0)) { h('fb29'); views(y); }   // untested
          }
        }
        wd(0x58, 0x17);
      }
      return 1;
    } finally { done(); }
  });
  // 00654fa0 (thiscall; record): nothing when the record's byte +0x53 is 1
  def(0x00654fa0, 1, 'void', (R, t, rec) => {
    const E = R.sp;
    save(R, E - 0x1c, 'ebx', 'ebp', 'esi');
    for (const k of [0x14, 0x18, 0x1c]) R.m.w32(u32(E - k), 0);
    if (rec === 0) return;
    save(R, E - 0x28, 'edi');
    if (R.m.u8(u32(rec + 0x53)) === 1) return;
    const x = u32(rec + 4), { m, r, c, D, U, W, Y, I } = start(R, 0x2c, { ebx: rec, edi: x, esi: 0, ebp: 0 });
    const YEAR = 0x00654f30, K = a => f64(m, a), M1 = u32(E - 0x10), M2 = u32(E - 8);
    const add16 = (p, o) => m.w16(u32(p + o), U(p, o) + 1), add32 = (p, o, v) => m.w32(u32(p + o), u32(D(p, o) + v));
    // the season's figures of the two managers
    const yearOf = club => {
      if (club === 0 || c.A(HOLDER, club, 1) === 0) return 0;
      const man = () => c.A(0x00722010, vb(m, c.A(HOLDER, club, 1), 4));
      if (man() === 0 || c.A(YEAR, man()) === 0) return 0;
      return c.A(YEAR, man());
    };
    const one = r.esi = yearOf(D(x, 0x10)), two = r.ebp = yearOf(D(x, 0x18));
    if (two !== 0) m.w32(u32(E - 0x14), two);
    for (const y of [one, two]) if (y !== 0) add16(y, 0x9c);
    w64(m, M1, 1); w64(m, M2, 1);
    c.A(0x007b25c0, x, D(x, 0x10), D(x, 0x18), M1, M2);
    const top = K(0x00beda48);
    for (const p of [M1, M2]) { const v = f64(m, p) * K(0x00ab5ed8); if (v > top) h('5131'); w64(m, p, v > top ? top : v); }
    let p1 = 0, p2 = 0;
    const comp = () => c.x(D(x, 4), 0x30) !== 0;
    const tally = (a, b, late) => {
      for (const [y, f, g] of [[one, a, b], [two, b, a]]) if (y !== 0) { add32(y, 0xa4, f); add32(y, 0xa8, g); }
      if (a === b) {
        p1 = p2 = 0x12c;
        for (const y of [one, two]) if (y !== 0) { h('52f6'); add16(y, 0xa0); }   // untested
        return;
      }
      const won = a > b ? one : two, lost = a > b ? two : one;
      if (a > b) p1 = 0x384; else p2 = 0x384;
      if (won !== 0) {
        add16(won, 0x9e);
        if (!late && comp()) { h('529a'); m.w8(u32(won + 0xe9), Y(won, 0xe9) + 1); }   // untested
      }
      if (lost !== 0) add16(lost, 0xa2);
    };
    if (Y(rec, 0x6e) !== 0xff || Y(rec, 0x74) !== 0xff) { h('5186'); tally(I(rec, 0x6e), I(rec, 0x74), true); }   // untested
    else tally(I(rec, 0x6c), I(rec, 0x72), false);
    m.w32(u32(E - 0x1c), p1); m.w32(u32(E - 0x18), p2);
    // the points: the side's figures of the match, by the other's and the
    // competition's reputation
    const points = (y, o, base, foe, mul) => {
      if (y === 0) return;
      const n = ((I(rec, o) + I(rec, o + 9)) * 5 + i8(Y(rec, o + 8) - Y(rec, o + 9))) * 2 + I(rec, o + 0xa);
      const v = Math.imul(Math.imul(Math.imul(base + 5 * n, div(W(foe, 0x48), 500)), W(D(x, 4), 0x60)), 0x32);
      m.w32(u32(E + 4), v);
      const got = div(ftol(v * f64(m, mul)), 100000);
      add32(y, 0xcc, got); add32(y, 0xe0, got);
      if (comp()) { h('53b9'); add32(y, 0xe4, got); m.w8(u32(y + 0xe8), Y(y, 0xe8) + 1); }   // untested
      add32(y, Y(D(x, 0x10), 0x24) === 1 ? 0xd4 : 0xd0, got);
    };
    points(one, 0x5a9, p1, D(x, 0x18), M1);
    points(two, 0xc31, p2, D(x, 0x10), M2);
  });
  // 005ed6a0 (thiscall; record): the diaries kept (byte +8) of the two
  // sides' managers: no recording has a side with one
  def(0x005ed6a0, 1, 'void', (R, t, rec) => {
    const m = R.m, E = R.sp;
    t = u32(t); rec = u32(rec);
    saveReg(R, u32(E - 4), 'ebp');
    if (rec === 0 || m.u8(u32(t + 8)) === 0) return;
    h('5ed6ba');
    saveReg(R, u32(E - 8), 'ebx');
    m.w32(u32(E + 4), u32(rec + 0xc28));
    save(R, u32(E - 8), 'esi', 'edi');
    const one = m.u32(u32(rec + 0x14)), two = m.u32(u32(rec + 0x1c));
    const c = caller(R, u32(E - 0x10), regs(R, { ebp: t, ebx: rec + 0x5a0, esi: one, edi: two }));
    if (one !== 0 && c.a(0x0074ecf0, one, 1) !== 0) no(0x005ed6fd);
    if (two !== 0 && c.a(0x0074ecf0, two, 1) !== 0) no(0x005ed739);
  });

  // ---- the board's and the fans' opinion of a result (00615cf0)

  // 00421710 (an opinion; v): the season's, 0 .. 10000, and the long one,
  // -10000 .. 10000
  def(0x00421710, 1, 'void', (R, t, v) => {
    const m = R.m;
    const a = i16(m.u16(u32(t)) + v), b = i16(m.u16(u32(t + 4)) + v);
    m.w16(u32(t), a > 0x2710 ? 0x2710 : a < 0 ? 0 : a);
    m.w16(u32(t + 4), b > 0x2710 ? 0x2710 : b < -0x2710 ? -0x2710 : b);
  });
  for (const [a, o] of [[0x004222b0, 8], [0x00422320, 0x18]]) {
    def(a, 2, 'void', (R, t, v, k) => {
      k = i8(k) - 1;
      if (k >>> 0 > 3) return;                                   // untested
      start(R, 0, {}).c.A([0x00421710, 0x00421760, 0x004217b0, 0x004216c0][k], u32(t + o), v);
    });
  }
  // 00421560: a second chance (byte +0x32) used up: the season's not below 0x10b3
  def(0x00421560, 0, 'void', (R, t) => {
    R.m.w8(u32(t + 0x32), 0);
    if (i16(R.m.u16(u32(t + 8))) < 0x10b3) R.m.w16(u32(t + 8), 0x10b3);
  });
  // 007b1c20 (thiscall on a fixture; &winner, &loser, &how, over two legs)
  def(0x007b1c20, 4, 'void', (R, t, a, b, how, legs) => {
    const { m, D, Y, I } = start(R, 0, {});
    const put = (w, l, k) => { m.w32(u32(a), w); m.w32(u32(b), l); m.w8(u32(how), k); };
    const H = D(t, 0x10), A = D(t, 0x18);
    if ((legs & 0xff) !== 0) {
      h('1c28');                                                 // untested
      const g = I(t, 0x68), o = I(t, 0x6e);
      if (g === o) put(0, 0, 9); else if (g > o) put(H, A, 1); else put(A, H, 1);
      return;
    }
    if (Y(t, 0x6d) === 9) put(0, 0, 9);
    else if (Y(t, 0x6d) === 0xa) put(A, H, Y(t, 0x73));
    else if (Y(t, 0x73) === 0xa) { h('1cd7'); put(H, A, Y(t, 0x6d)); }   // untested
    else { h('1cf1'); put(0, 0, 0); }                            // untested
  });
  def(0x00615cf0, 1, 'void', (R, t, rec) => {
    const { E, r, c, D } = start(R, 8, { ebp: t, esi: u32(rec + 4) });
    save(R, E, 'ebp', 'esi');
    if (D(rec, 8) === 0) return;
    save(R, E - 8, 'ebx', 'edi');
    c.esp = u32(E - 0x10);
    const a = D(rec, 0x14), b = D(rec, 0x1c), HOLD = 0x0074f5b0;
    r.edi = a; r.ebx = b;
    if (a === 0 || b === 0 || (D(a, 0x20) !== 2 && D(a, 0x20) !== 0)) return;
    if (c.A(HOLD, a, 1) !== 0) c.A(0x00614700, t, a, u32(rec + 4), rec, 1);
    if (c.A(HOLD, b, 1) !== 0) c.A(0x00614700, t, b, u32(rec + 4), rec, 0);
  });

  // 00614700 (thiscall; club, fixture, record, at home): points for the
  // result against what the two sides' strengths and the ground promised
  def(0x00614700, 4, 'void', (R, t, club, x, rec, atHome) => {
    const { m, E, r, c, D, U, W, Y, I } = start(R, 0x88, { edi: x, ebp: 0 });
    const done = seh(R, E, 0x00a679f8);
    try {
      const G = u32(E - 0x88), wd = (k, v) => m.w32(u32(G + k), v), K = a => f64(m, a);
      const HOLD = 0x0074f5b0, home = (atHome & 0xff) !== 0;
      w64(m, u32(G + 0x44), K(0x00ab5ec8));
      save(R, E - 0x78, 'ebx', 'ebp', 'esi', 'edi');
      wd(0x2c, t); wd(0x20, 0); wd(0x1c, 0);
      const foe = D(x, home ? 0x18 : 0x10), comp = D(x, 4);
      wd(0x18, foe); wd(0x34, comp);
      r.esi = comp;
      const side = home ? 0 : 1;                                 // the other side's line in the record
      m.w8(u32(G + 0x12), side);
      const goals = (a, b, d) => i8(c.A(0x007b1be0, x, a, b, d));
      const own = home ? goals(0, 1, 0) : goals(1, 1, 0);
      wd(0x24, own);
      const opp = home ? goals(1, 1, 0) : goals(0, 1, 0);
      wd(0x28, opp);
      if (home) { goals(0, 1, 1); goals(1, 1, 1); } else { goals(1, 1, 1); goals(0, 1, 1); }
      // the match's weight
      let weight;
      if (comp !== 0 && c.x(comp, 0x30) === 0) { weight = I(x, 0x4a) - I(comp, 0x78); wd(0x14, weight); }
      else { h('47ff'); weight = K(0x00ab5ee0); }                // untested
      w64(m, u32(G + 0x3c), weight);
      r.ebx = club;
      if (comp === 0) { h('4817'); weight = K(0x00be8af8); }     // untested
      else if (c.a(0x007b95b0, comp, club, 0, 0) === 0) weight = K(0x00ab6eb0);
      else {
        h('483b');                                               // untested
        const legs = weight;
        if (c.x(comp, 0x58) !== 0) weight = K(0x00adb640);
        else if (D(club, 0x20) !== 2 && D(club, 0x20) !== 0) weight = K(0x00adb5f0);
        else if (c.x(comp, 0x30) !== 0) {
          wd(0x14, W(comp, 0x60));
          w64(m, u32(G + 0x44), W(comp, 0x60) * K(0x00bf4700) + K(0x00bf46f8));
          weight = K(0x00ab62b8);
        } else {
          const gap = Math.imul(W(comp, 0x60), 0x1f4) - W(club, 0x48);
          wd(0x14, gap);
          weight = K(0x00ab62b8) - Math.abs(gap) * K(0x00bf46f0);
          if (Y(x, 0x4f) === 7) weight *= K(0x00adb5c8);
          if (legs === K(0x00ab5ec0)) weight *= K(0x00adb5c8);
          else if (legs === K(0x00ab62b8)) weight *= K(0x00ab6d30);
          else if (legs === K(0x00ab5ee0)) weight += weight;
        }
      }
      w64(m, u32(G + 0x3c), weight);
      let pts = 0;
      const set = v => { pts = v | 0; wd(0x14, pts); };
      set(0);
      // whose ground it was
      if (Y(club, 0x24) === 1) {
        // a national team: the ground's place, or one of the same nation
        const at_ = r.esi = D(x, 8), LAND_ = 0x007935a0;
        const near = k => at_ !== 0 && c.A(GROUND, k) === at_;
        const same = k => {
          if (at_ === 0 || c.A(GROUND, k) === 0) return false;
          const n = c.A(LAND_, c.A(GROUND, k));
          return c.A(LAND_, at_) === n;
        };
        if (near(club) || same(club)) { h('4a0b'); set(-20); }
        else if (near(foe) || same(foe)) { h('4992'); set(0x14); }   // untested
      } else if (c.A(GROUND, club) === D(x, 8)) { r.esi = D(x, 8); set(-20); }
      else if (c.A(GROUND, foe) === D(x, 8)) {
        const n = c.A(NAT, foe);
        r.ebp = n;
        set(c.A(NAT, club) === n ? 0x14 : 0x1e);
      }
      let diff;
      if (rec !== 0) {
        // how his own played by the record's lines, minutes as weights
        let mins = 0, sum = 0, bp = 0;
        const all = Y(rec, 0xe0) !== 0, end = Y(rec, 0xe2);
        const lines = s => u32(rec + 0x5a0 + 0x688 * s + 0xe9);
        for (let i = 0, q = lines(side); i < 0x17; i++, q = u32(q + 0x40)) {
          if ((D(q, -0x1d) | 0) < 0) continue;
          const on = Y(q, -2);
          let al, check = true;
          const until = () => {
            if (Y(q, 0) !== 0) { h('4aa9'); bp += (U(rec, 0xe2) - I(q, 0)) & 0xffff; return Y(q, 0); }   // untested
            return Y(q, -4) !== 0 ? Y(q, -4) : end;
          };
          if (i < 0xb) { if (all) { h('4a7a'); al = until(); } else { al = 0x5a; check = false; } }   // untested
          else if (on === 0) { al = 0; check = false; }
          else al = until() - on;
          if (check) { al = i8(al); if (al < -1 || al > 0x78) al = 0x5a; }
          if (Y(q, 1) > 0xa) { h('4aea'); m.w8(u32(q + 1), 7); }   // untested
          if (al !== 0) { mins = (mins + al) | 0; sum = (sum + Math.imul(Y(q, 1), al)) | 0; }
        }
        wd(0x1c, mins); wd(0x20, sum);
        let mark;
        if (mins !== 0) {
          const b = (s, o) => Y(rec, s * 0x688 + o), ONE = K(0x00bf46e8);
          const x1 = b(side, 0x5b1);
          mark = (((sum / mins + (x1 - 0xa) * ONE) + (b(side, 0x5b2) - 0xa) * ONE)
            + (x1 - b(1 - side, 0x5b1)) * K(0x00beda40)) + i16(bp) * K(0x00bf46e0);
        } else { h('4bae'); mark = K(0x00bf46d8); }              // untested
        set(pts + ftol(((mark + K(0x00adb5f0)) * K(0x00bf46d0) - K(0x00bf46c8)) * f64(m, u32(G + 0x44))));
        // the other side's players' reputations, the same way
        mins = 0; sum = 0;
        for (let i = 0, q = lines(1 - side); i < 0x17; i++, q = u32(q + 0x40)) {
          r.ebp = i; r.edi = q;
          if (D(q, -0x1d) === NONE) continue;
          const who = personOf(c, D(q, -0x1d));
          const p = who !== 0 ? c.A(PLAYER, who) : 0;
          r.esi = p;
          if (p === 0) continue;
          const n = c.A(NAT, foe);
          r.ebx = n;
          let v;
          if (c.A(NAT, club) === n) v = c.X(p, 0x10);
          else {
            const base = vb(m, p, 4), land = c.X(base, 0x60);
            r.ebx = land;
            if (c.A(NAT, club) === land) { h('4ca4'); v = c.X(p, 0x14); }   // untested
            else v = c.X(p, c.a(0x00723610, base, club, 1, 1) === 0 ? 0x14 : 0xc);
          }
          const on = Y(q, -2), until = () => Y(q, 0) || Y(q, -4) || end;
          let cl;
          if (i < 0xb) { if (all) { h('4cf4'); cl = i8(until()); if (cl < -1 || cl > 0x78) cl = 0x5a; } else cl = 0x5a; }   // untested
          else if (on === 0) continue;
          else { cl = i8(until() - on); if (cl < -1 || cl > 0x78) cl = 0x5a; }
          if (cl === 0) continue;
          mins = (mins + cl) | 0;
          sum = (sum + Math.imul(i16(v), cl)) | 0;
        }
        wd(0x1c, mins); wd(0x20, sum);
        const rep = mins !== 0 ? div(sum, mins) : W(foe, 0x48);
        diff = div((W(club, 0x48) - div(W(foe, 0x48) + rep, 2)) | 0, -40);
      } else { h('4dd9'); diff = div((W(club, 0x48) - W(foe, 0x48)) | 0, -35); }   // untested
      if (i16(diff) < -100) diff = -100;
      else if (i16(diff) > 100) { h('4dce'); diff = 100; }       // untested
      set(pts + diff);
      // the result
      const tenth = div(i16(diff), 10);
      let how;
      if (own > opp) { h('4e2e'); set(pts + Math.imul(tenth + 0x14, own - opp)); how = 0x800; }
      else if (own < opp) {
        h('4e6b');
        set(pts + Math.imul(0x14 - tenth, own - opp));
        how = 0x1000;
        if (D(x, 4) !== 0 && c.x(D(x, 4), 0x1c, 1) !== 0) {
          if (opp - own > 10) { h('4ecc'); set(Math.imul(pts, 5)); if (i16(pts) < 0x4e2) set(0x4e2); }   // untested
          else if (opp - own > 5) { h('4eec'); set(pts * 2); }   // untested
        }
      } else {
        how = 0x400;
        if (Y(x, 0x4f) === 7) { h('4f07'); set(pts + (home ? opp * -5 : own * 10)); }   // untested
      }
      r.ebx = how;
      c.A(0x007b1c20, x, u32(G + 0x30), u32(G + 0x38), u32(G + 0x13), 0);
      if (Y(G, 0x13) === 7) {                                    // (a shoot-out)
        h('4f5f');                                               // untested
        if (club === D(G, 0x30)) { how |= 0x200; set(pts + 0x14); } else { how |= 0x100; set(pts - 0x14); }
      }
      r.ebp = club; r.edi = foe;
      // neighbours: rivals of one town (0x40), or rivals (0x80) no further
      // apart than 00ab5ed0 (0x40)
      const RIVALS = 0x0074ecc0, town = k => D(c.A(GROUND, k), 0x20);
      if (c.A(GROUND, club) !== 0 && c.A(GROUND, foe) !== 0 && (r.esi = town(club)) === town(foe)) {
        h('4fb1');                                               // untested
        how |= c.a(RIVALS, club, foe) !== 0 ? 0x40 : 0x80;
      } else if (c.a(RIVALS, club, foe) !== 0) {
        h('4fdc');                                               // untested
        how |= 0x80;
        if (c.A(GROUND, club) !== 0 && town(club) !== 0 && c.A(GROUND, foe) !== 0 && town(foe) !== 0) {
          const f32 = a => new Float32Array(new Uint32Array([m.u32(u32(a))]).buffer)[0];
          wd(0x20, D(town(club), 0x28));
          const dx = f32(G + 0x20) - f32(town(foe) + 0x28);
          w64(m, u32(G + 0x44), dx);
          wd(0x20, D(town(club), 0x24));
          const dy = f32(G + 0x20) - f32(town(foe) + 0x24);
          if (Math.sqrt(dy * dy + dx * dx) * K(0x00bf46c0) <= K(0x00ab5ed0)) how |= 0x40;
        }
      }
      r.ebx = how;
      let much = f64(m, u32(G + 0x3c));
      wd(0x20, how & 0x40);
      const near = (a, n) => {
        much *= K(a);
        if ((how & 0x800) !== 0) set(pts + n); else if ((how & 0x1000) !== 0) set(pts - n);
      };
      if ((how & 0x40) !== 0) { h('50a1'); near(0x00adb808, 0xc); }   // untested
      else if ((how & 0x80) !== 0) { h('50c7'); near(0x00ab6d30, 5); }   // untested
      if (D(club, 0x20) === 0xa) { h('50f1'); much *= K(0x00ab5ec8); }   // untested
      else if (Y(club, 0x24) === 1) much += much;
      if (Y(x, 0x4f) === 7) { h('5110'); much *= K(0x00ab6d30); }   // untested
      wd(0x1c, i16(pts));
      let si = ftol(i16(pts) * much);
      if ((how & 0x800) !== 0) { if (i16(si) < 0) { h('513d'); si = div(i16(si), 3); } }
      else if ((how & 0x1000) !== 0 && i16(si) > 0) { h('515c'); si = div(i16(si), 3); }   // untested
      if ((how & 0x200) !== 0 ? i16(si) < 0 : (how & 0x100) !== 0 && i16(si) > 0) { h('5185'); si = div(i16(si), 2); }   // untested
      r.esi = u32(si); r.edi = how & 0x800;
      if (i16(si) < 0 && c.A(HOLD, club, 1) !== 0) {
        const e = c.A(HOLD, club, 1);
        if ((Y(D(D(e, 4), 4) + e, 0x14) & 1) !== 0) { h('51b7'); wd(0x1c, i16(si)); si = ftol(i16(si) * K(0x00ab5ec8)); r.esi = u32(si); }
      }
      // the club's opinion of its manager
      const cl = c.A(0x0074d2e0, club);
      if (cl === 0) return;
      const id = D(cl, 8) | 0;
      if (id < 0 || id > (D(D(D(t, 0x14), 0), 8) | 0)) return;
      if (D(t, 8) === 0) return;
      const mind = u32(Math.imul(id, 0x44) + D(t, 8));
      r.ebp = mind;
      if (mind === 0) return;
      if (c.x(D(G, 0x34), 0x58) === 0) {
        // a surprise, one way or the other: the papers write about it
        h('5224');                                               // untested
        const w = i16(si), long = W(mind, 8), won = (how & 0x800) !== 0, lost = (how & 0x1000) !== 0, town_ = (how & 0x40) !== 0;
        if (own + 5 < opp) how |= long < 0x10b3 ? 1 : 2;
        else if (own - 5 > opp) how |= 8;
        else if (w < -0x78 && long < 0x10b3) how |= 1;
        else if (w < -0x4b && long < 0x1964) how |= 2;
        else if (w < -0x1e) how |= 4;
        else if (w > 0x78 && long > 0x1964) how |= 8;
        else if (w > 0x4b) how |= 0x20;
        else if (w > 0x1e) how |= 0x10;
        else if (w >= 0x14 && (how & 0x80) !== 0 && won) how |= 0x10;
        else if (w >= 0xf && town_ && won) how |= 0x20;
        else if (w <= -0x14 && (how & 0x80) !== 0 && lost) how |= 4;
        else if (w <= -0xf && town_ && lost) how |= 2;
        if ((how & 0x28) !== 0 ? won : (how & 3) !== 0 && lost) {
          h('531f');
          const a = i => m.u32(u32(E + i));
          r.ebx = u32(how);
          c.A(0x00629340, c.A(PART, null, m.u8(0x00d0d315)), a(4), a(8), how, a(0x10), a(0xc));
        }
      }
      if (i16(si) > 0xfa) { h('535e'); wd(0x34, i16(si) - 0xfa); si = ftol((i16(si) - 0xfa) * K(0x00ab6c28) + K(0x00bf46b8)); }   // untested
      else if (i16(si) < -0xfa) { h('5383'); wd(0x34, i16(si) + 0xfa); si = ftol((i16(si) + 0xfa) * K(0x00ab6c28) - K(0x00bf46b8)); }   // untested
      r.esi = u32(si);
      c.A(0x004222b0, mind, si, 1);
      wd(0x34, i16(si));
      c.A(0x00422320, mind, c.under([1], () => ftol(i16(si) * K(0x00ac3710))), 1);
      if (i16(si) < -0x19) {
        // what the club does about it (00422390, game-day-d22.js)
        h('53db');
        const what = c.a(0x00422390, mind, 1);
        const boss = () => { const p = c.A(HOLD, club, 1); return p === 0 ? 0 : vb(m, p, 4); };
        r.edi = what >= 1 && what <= 4 ? club : r.edi;
        if (what === 1 || what === 4) {
          h('542d:' + what);
          const p = boss();
          const its = c.under([p], () => c.A(0x0074d2e0, club));
          c.A(what === 1 ? 0x006132d0 : 0x00614160, D(G, 0x2c), its, p);
        } else if (what === 3) {
          h('545f');
          const p = boss();
          const its = c.under([p, 0], () => c.A(0x0074d2e0, club));
          c.A(0x00612c10, D(G, 0x2c), its, p, 0);
        } else if (what === 2) {
          h('5493');
          const its = c.under([1, 0, 1], () => c.A(0x0074d2e0, club));
          c.A(0x00613c60, D(G, 0x2c), its, 1, 0, 1);
        }
      } else if (Y(mind, 0x32) !== 0 && (how & 0x1000) === 0) { h('54bf'); c.A(0x00421560, mind); }   // untested
      r.edi = club;
      if (c.A(HOLD, club, 1) === 0) return;
      if (c.A(0x00982790, 0x00eee510, 4) !== 0) return;
      if (i16(si) < -0x4b && W(mind, 8) < 0xdac && W(mind, 0x18) < 0xbb8) {
        // the press on a manager in danger (game-day-s07.js)
        h('5508');
        const MSG = u32(G + 0x4c);
        c.A(0x00611920, MSG);
        m.w32(u32(E - 4), 0);
        const news = r.esi = c.A(0x009824d0, null, m.u8(0x00d0d30e));
        if (news === 0) return;                                  // untested
        const p = c.A(HOLD, club, 1), who = p === 0 ? 0 : vb(m, p, 4);
        const its = c.under([who, 1, 0], () => c.A(0x0074d2e0, club));
        c.A(0x0055f2d0, MSG, its, who, 1, 0);
        const its2 = c.under([0xa], () => c.A(0x0074d2e0, club));
        c.A(0x006500c0, news, MSG, its2, 0xa);
      }
    } finally { done(); }
  });

  const api = { PORTS: P, SPEC, HIT };
  if (node) module.exports = api;
  else root.CMGameDayQkm = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
