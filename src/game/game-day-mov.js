// W2-MOV: a player's move to his new club once a deal is done (006d7270)
// and the functions under it, ported from cm0304.exe 4.1.5 by their
// disassembly (docs/game-day.md, W2-MOV).
//
//   006d7270  (thiscall on the TRANSFER_MANAGER; an offer, a club or 0;
//             ret 8) one side of a done offer; the move when both are
//   006d4ab0  (thiscall; an offer; ret 4) the move
//   006d1dc0  (thiscall; a person, a club, the offer; ret 0xc) his
//             contract, his history and the clubs' lists
//   006cde40  (thiscall; an offer; ret 4) a free transfer agreed before
//
// Conventions as in game-day-trn.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call with the callee-saved registers the original holds then
// (R.regs). x87 runs at 53-bit precision (JS doubles); _ftol (00a40030) is
// inline; constants are read from .rdata by address. Branches the recorded
// calls do not take are marked untested (h(...) labels: the block's
// address) or stop with "not ported".
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { imm } = node ? require('./game-mem.js') : root.CMGameMem;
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

  const C = (R, sp, regs, addr, ecx, ...args) => withRegs(R, regs, () => at(R, u32(sp), addr, ecx, ...args));
  const V = (R, sp, regs, obj, slot, ...args) => withRegs(R, regs, () => vat(R, u32(sp), u32(obj), slot, ...args));
  // the virtual base of x at the k-th entry of its table: x + 4 + [[x+4] + k]
  const vb = (m, x, k) => u32(x + 4 + m.u32(u32(m.u32(u32(x + 4)) + k)));

  // the branches taken (labels; read by src/test/game-day-mov.test.js)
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
    // the return address of the next call (n stack arguments) kept in its
    // slot, where later code copies it with a field of its own it never set
    o.ra = (ra, n) => m.w32(u32(o.esp - 4 - 4 * n), ra);
    // a call that returns a double
    o.D = (addr, ecx, ...a) => C(R, o.esp - 4 - 4 * a.length, r, addr, ecx, ...a);
    // _ftol called here, returning to ra
    o.ftol = (ra, x) => withRegs(R, r, () => ftolAt(R, o.esp, ra, x));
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
  const TEB = 0x0efe0000;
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

  const FREE = 0x00a3ff52, DATE = 0x00d54f98, DATE_VT = 0x00ab53bc, NOW = 0x00d54f9c, YEAR = 0x00d54f9e;
  const NEW = 0x009740c0, DELETE = 0x009740b0, PART = 0x009824d0;
  // an offer: +4 the person, +8 the club, +0x14 the fee, +0x18 the kind,
  // +0x1c its index, +0x20 its number, +0x24 its state
  const KIND = 0x2c, COUNT = 0x38, ITEM = 0x3c;           // its vtable slots

  // the locals at S: dwords (w, r, i signed), words (h, rh), bytes (b, g)
  const frame = (m, S) => ({
    w: (k, v) => m.w32(u32(S + k), v), r: k => m.u32(u32(S + k)), i: k => m.i32(u32(S + k)),
    h: (k, v) => m.w16(u32(S + k), v), rh: k => m.u16(u32(S + k)),
    b: (k, v) => m.w8(u32(S + k), v), g: k => m.u8(u32(S + k)),
  });
  const save = (R, a, ...names) => names.forEach((n, i) => saveReg(R, u32(a - 4 - 4 * i), n));

  // ---- the move ------------------------------------------------------------------

  // 006d7270 (thiscall on the manager; an offer, the club whose side is done
  // or 0; ret 8): the offer's state goes on (0xb -> 0xc / 0xd -> 0xe); once
  // both sides are done and the day has come the player moves (006d4ab0)
  def(0x006d7270, 2, 'u32', (R, t, o, club) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o); club = u32(club);
    const done = seh(R, E, 0x00a6db8e);
    try {
      save(R, E - 0x104, 'ebx', 'ebp', 'esi', 'edi');
      const S = u32(E - 0x114), F = frame(m, S), MSG = u32(S + 0x34);
      const r = regs(R, { edi: t, ebx: 0 }), c = caller(R, S, r);
      F.w(0x24, t);
      F.w(0x2c, 0);
      c.A(0x0074b770, MSG);
      F.w(0x34, 0x00bfb334); F.w(0x38, 0x00bfb324);
      F.w(0x70, 0x00ab6028); F.w(0x74, 0); F.b(0x78, 0);
      F.w(0x84, 0x00ab5e9c); F.w(0x8c, 0); F.w(0x90, 0); F.w(0x94, 0);
      F.w(0x9c, 0x00ab5410); F.h(0xa0, 0);
      F.w(0x54, 0); F.w(0x5c, 0); F.w(0x58, 0);
      F.w(0x110, 0);
      F.w(0x10, DATE_VT); F.h(0x16, 0x76c); F.h(0x14, 0);
      let pair = r.ebp = 0;
      r.esi = o;
      F.b(0x110, 1);
      F.w(0x18, 0); F.b(0x1c, 0); F.b(0x1d, 0); F.w(0x20, 0);
      const state = x => m.u8(u32(x + 0x24));
      const set = (x, v) => c.A(0x00719d40, x, v);
      const end = () => { F.w(0x10, DATE_VT); return c.A(0x0064c2e0, MSG); };
      if (club !== 0 && c.a(0x006c63a0, t, o, club, u32(S + 0x28), u32(S + 0x1c)) !== 0) {
        h('7361');                                                      // untested
        c.A(0x006d13f0, t, o, club, F.r(0x28), u32(S + 0x1c), 1);
        return end();
      }
      if (c.a(0x00719a80, o) !== 0) {
        h('738d');                                                      // untested
        pair = r.ebp = c.A(0x006c6f70, t, o);
        F.w(0x18, pair);
      }
      if (club === m.u32(u32(o + 8))) {
        const one = x => { if (state(x) === 0xb) set(x, 0xd); else if (state(x) === 0xc) { h('73b2'); set(x, 0xe); } };   // 73b2 untested
        one(o);
        if (pair !== 0) { h('73c3'); one(pair); }                       // untested
      } else if (state(o) === 0xb) { h('73dc'); set(o, 0xc); /* untested */ } else if (state(o) === 0xd) set(o, 0xe);
      if (state(o) !== 0xe) return end();
      if (pair !== 0) {
        // the two halves of an exchange: both done, the one whose player is
        // still at the other's club goes first
        h('73fd');
        if (state(pair) !== 0xe) return end();                          // untested
        const him = m.u32(u32(o + 4));
        F.w(0x2c, him);
        const tm = r.ebp = c.A(0x0074d2e0, c.A(0x00719ff0, pair));
        if (c.X(him, 0x98) === tm) { h('742e'); [o, pair] = [pair, o]; }
        r.esi = o; r.ebp = pair;
      }
      const d = c.A(0x006c4d60, t, u32(S + 0x2c), o);
      const y = m.u16(u32(d + 6)), n = m.u16(u32(d + 4));
      F.h(0x16, y); F.h(0x14, n);
      if ((y > m.u16(YEAR) || (y === m.u16(YEAR) && i16(n) > i16(m.u16(NOW)))) && !(y === 0x76c && n === 0)) {
        // he moves on a later day: the message of it, the day kept
        h('7481');
        const M2 = u32(S + 0xb4), DAY = u32(S + 0x10);
        c.A(0x0064c330, M2);
        F.b(0x110, 2);
        c.A(0x00584510, M2, o, DAY);
        c.A(0x006c1d20, t, o, M2, 0);
        c.A(0x006c7c90, t, o, DAY);
        c.A(0x0064c3d0, M2);
        return end();
      }
      if ((c.A(0x007225c0, null, m.u8(u32(o + 0x18))) & 0xff) === 0) {
        h('74e8');
        c.A(0x00587cd0, MSG, o);
        c.A(0x006c1d20, t, o, MSG, 0);
      }
      c.A(0x006cabb0, t, o, 0xa, 0);
      if (pair !== 0) c.A(0x006cabb0, t, pair, 0xa, 0);
      const to = m.u32(u32(o + 8));
      if (to !== 0) {
        if (m.u8(u32(to + 0x24)) === 0) c.A(0x006d4ab0, t, o);
        else if (m.u8(u32(to + 0x24)) === 1) {
          // to a nation's team: its manager gives him the job
          const land = r.edi = c.A(0x0074d2f0, to), who = () => m.u32(u32(o + 4));
          if (land !== 0 && c.A(0x004027d0, land, 0) !== 0) {
            h('7568');
            r.ebp = m.u32(land);
            const rest = [DATE, 0xffffffff, 0], man = c.under(rest, () => c.A(0x004027d0, land, 0));
            c.X(land, 0x2c, who(), 0x10, man, ...rest);
            const at = () => m.u32(u32(m.u32(u32(o + 8)) + 0x1c));
            if (c.x(who(), 0x140) !== 0) {
              h('7595');
              const id = at(), p = c.under([0, id], () => c.A(0x00722090, who()));
              c.A(0x006a6450, c.under([p, 0, id], () => c.A(0x006a6000, null)), p, 0, id);
            }
            c.A(0x0067b060, at());
            c.A(0x0067b0a0, at());
            const a = [who(), m.u32(u32(o + 8)), 1];
            c.A(0x00659030, c.under(a, () => c.A(0x00653fe0, null)), ...a);
            set(o, 0x14);
            c.A(0x006cabb0, F.r(0x24), o, 2, 0);
          }
        }
      }
      return end();
    } finally { done(); }
  });

  // 006d4ab0 (thiscall; an offer; ret 4): the player's move of a done offer:
  // how he takes leaving and arriving, both clubs' records and lists, the
  // contract (006d1dc0), the news of it, the offer's state 0x14
  def(0x006d4ab0, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    const done = seh(R, E, 0x00a6d8d6);
    try {
      save(R, E - 0x40, 'ebx', 'ebp', 'esi', 'edi');
      const S = u32(E - 0x50), F = frame(m, S);
      const r = regs(R, { edi: t }), c = caller(R, S, r);
      const ONCE = 0x00d53e90, NEWS = 0x00d53e8c, RND = 0x00eee510;
      F.w(0x14, t);
      if ((m.u8(ONCE) & 1) === 0) {
        h('4adb');
        m.w32(ONCE, m.u32(ONCE) | 1);
        F.w(0x4c, 0);
        m.w32(NEWS, c.A(PART, null, m.u8(0x00d0d310)));
        F.w(0x4c, 0xffffffff);
      }
      r.esi = o;
      const from = c.A(0x00719ff0, o), club = m.u32(u32(o + 8));
      F.w(0x10, from);
      F.w(0x54, club);
      F.w(0x24, c.A(PART, null, m.u8(0x00d0d318)));
      c.under([undefined], () => {
        F.w(0x2c, c.A(PART, null, m.u8(0x00d0d326)));
        c.under([undefined], () => F.w(0x28, c.A(PART, null, m.u8(0x00d0d31f))));
      });
      const who = m.u32(u32(o + 4));
      const pl = r.ebp = c.A(0x00722050, who);
      const pair = r.ebx = c.A(0x006c6f70, t, o);
      F.w(0x1c, pair);
      const kind = () => c.x(o, KIND);
      const team = cl => c.A(0x0074d2e0, cl);
      if (kind() === 9 && m.u8(u32(t + 0x46c)) !== 0) {
        h('4b82');                                                      // untested
        const d = c.A(0x00995c20, 0x00d54f98, u32(S + 0x38), 1);
        F.w(0x30, 0x00ab53bc); m.w16(u32(S + 0x34), m.u16(u32(d + 4))); m.w16(u32(S + 0x36), m.u16(u32(d + 6)));
        F.w(0x38, 0x00ab53bc);
        F.w(0x4c, 1);
        c.A(0x006c7c90, t, o, u32(S + 0x30));
        return r.eax;
      }
      let joins = kind() === 3 || kind() === 4;
      if (joins) {
        h('52df');
        c.A(0x006cdb60, t, o);
        c.A(0x006ce120, t, who, m.u32(u32(o + 8)), o);
      } else if (kind() === 5) { h('4c05'); joins = true; c.A(0x006ce480, t, o); }   // untested
      if (joins); else if (kind() === 6) {
        h('4c1d');
        c.A(0x006cde40, t, o);
      } else {
        let mood = r.ebx = 0;
        F.w(0x18, 0);
        if (pl !== 0) {
          if (from !== 0) {
            r.edi = from;
            let near = c.a(0x0074ecc0, from, club);
            r.ebx = near;
            if (near === 0 && team(from) !== 0 && team(club) !== 0) {
              h('4c70');
              const b = team(club);
              near = c.a(0x007558c0, c.under([b], () => team(from)), b);
              r.ebx = lo(r.ebx, near);
            }
            near = i8(near);
            r.ebx = from;
            F.w(0x18, near);
            const k = (near + f64(m, 0x00ab62b8)) * f64(m, 0x00be8af8);
            w64(m, u32(S + 0x30), k);
            let a = i8(c.a(0x00752d70, c.under([who], () => team(from)), who));
            F.w(0x20, a);
            let x = r.edi = c.ftol(0x006d4ccf, a * k) + near | 0;
            a = i8(c.a(0x00752dd0, c.under([who], () => team(from)), who));
            F.w(0x20, a);
            x = r.edi = x + c.ftol(0x006d4cfd, a * k) | 0;
            const s = i8(c.x(vb(m, pl, 4), 0x158, from));
            const by = { 1: [0x00bfdc38, 0x006d4d31], 2: [0x00adc678, 0x006d4d44], 3: [0x00c02ac0, 0x006d4d57], 4: [0x00adb7d8, 0x006d4d6a],
              5: [0x00beda48, 0x006d4d7d] }[s];
            h('4d1b:' + s);                                             // 0 and 6: untested
            if (by) x = x + c.ftol(by[1], k * f64(m, by[0])) | 0;
            else if (s === 7) x = x - 0x32 | 0;
            r.edi = u32(x);
            x = i32(c.A(0x00982790, RND, x));
            x = x < 0 ? 0 : x > 0x64 ? 0x64 : x;
            mood = r.ebx = x;
            F.w(0x18, x);
            if (x === 0x64) { h('4dad'); c.A(0x00753760, c.under([vb(m, pl, 4), 0x64, 0], () => c.A(0x0074d2e0, F.r(0x10))), vb(m, pl, 4), 0x64, 0); }
          }
          if (club !== 0) {
            const hum = r.edi = m.u32(0x00d54f94);
            if (hum !== 0) {
              h('4de5');
              r.ebx = m.u32(vb(m, hum, 4));
              const nat = c.A(0x0074d2f0, club);
              c.X(vb(m, hum, 4), 0x124, nat);
              r.ebx = club;
              c.X(vb(m, hum, 4), 0x1e4, club);
              const v = r.edi = vb(m, hum, 4);
              const a = i16(c.A(0x007237a0, vb(m, pl, 4), v, 1)), b = m.i16(u32(club + 0x48));
              if (a > b) {
                h('4e47');
                mood = mood + div(c.A(0x00982790, RND, a - b), 10) | 0;
              }
              r.ebx = u32(mood);
            }
            if (i32(c.A(0x00982790, RND, mood)) >= 0x64) { h('4e91'); c.A(0x007535d0, c.under([vb(m, pl, 4), 0x64, 0], () => c.A(0x0074d2e0, club)), vb(m, pl, 4), 0x64, 0); }
          }
        }
        const deals = r.ebx = F.r(0x24);
        c.A(0x006ab6e0, deals, o);
        r.edi = pair;
        if (pair !== 0) { h('4ec4'); c.A(0x006ab6e0, deals, pair); }    // untested
        r.ebx = t;
        c.A(0x006cdb60, t, o);
        if (pair !== 0) { h('4edc'); c.A(0x006cdb60, t, pair); }        // untested
        r.ebp = from;
        // the club's finances told, a computer's club only
        const tell = (get, side) => {
          const cl = get();
          if (cl === 0 || team(cl) === 0) return;
          if (m.u32(u32(team(get()) + 0xd0)) === 0) return;
          if (c.x(m.u32(u32(team(get()) + 0xd0)), 0x14) !== 1) return;
          h('4f1e:' + side);
          const f = m.u32(u32(team(get()) + 0xd0));
          c.A(0x005e32e0, f, side, who);
        };
        tell(() => from, 0);
        r.ebx = club;
        tell(() => club, 1);
        if (pair !== 0) { h('4f8c'); tell(() => c.A(0x00719ff0, pair), 0); }     // untested
        const nine = kind() === 9;
        r.edi = t;
        if (nine) { h('500c'); c.A(0x006c46a0, t, o); }                 // untested
        c.A(0x006c1ac0, t, o);
        c.A(0x006c1b90, t, o);
        c.A(0x006d1dc0, t, who, m.u32(u32(o + 8)), o);
        if (from !== 0 && team(from) !== 0 && who !== 0 && c.A(0x00722050, who) !== 0) {
          h('5053');
          const p = c.A(0x00722050, who);
          r.edi = p;
          const x = team(from);
          c.A(0x00760b60, vb(m, p, 8), x);
        }
        const tc = m.u32(u32(o + 8)) !== 0 ? team(m.u32(u32(o + 8))) : 0;
        r.edi = tc;
        r.ebx = c.A(0x0066ddd0, null);
        if (c.A(0x00722050, who) !== 0 && tc !== 0) {
          if (c.A(0x00722030, who) !== 0) {
            h('50a9');
            c.A(0x00760b60, c.under([tc], () => c.A(0x00722030, who)), tc);
            c.A(0x0075a350, tc, who);
          }
          if (c.a(0x00755950, tc, 1) !== 0 && c.A(0x00753030, tc) !== 0) {
            h('50dc');
            const b = c.A(0x00722090, vb(m, c.A(0x00753030, tc), 4));
            c.A(0x0066dec0, r.ebx, who, b);
            c.A(0x0066f1a0, r.ebx, who, tc);
          }
        }
        if (c.A(0x00722010, who) !== 0 && tc !== 0) {
          // one of the staff: the scouts' and coaches' lists, the jobs
          h('511a');
          const lists = r.ebx, boss = () => (c.A(0x00753030, tc) !== 0 ? c.A(0x00722090, vb(m, c.A(0x00753030, tc), 4)) : 0);
          r.ebp = from;
          const to = m.u32(u32(o + 8)), x = c.under([from, to], () => c.A(0x00722010, who));
          c.A(0x00676f30, lists, x, from, to);
          if (c.A(0x00722090, who) !== 0) { h('5147'); c.A(0x0066ee50, lists, boss()); }   // untested
          const kind = f => c.a(f, null, c.X(who, 0x9c)) !== 0;
          if ((kind(0x00722650) || kind(0x00722620) || kind(0x00722600)) && m.u32(u32(o + 8)) !== 0) {
            h('51c3');                                                  // untested
            c.A(0x00755950, tc, 0);
            const b = boss();
            if (b !== 0) { r.ebx = b; c.A(0x006b7830, F.r(0x28), b, c.A(0x007220b0, who)); }
          }
          const id = r.ebx = from !== 0 ? m.u32(u32(from + 0x1c)) : 0, b = boss();
          c.A(0x006a6450, c.under([b, id, 0], () => c.A(0x006a6000, null)), b, id, 0);
          if (c.A(0x00722090, who) !== 0) { h('5252'); c.A(0x006d3600, F.r(0x14), F.r(0x54)); }   // untested
        }
        let i = 0;
        r.ebx = lo(r.ebx, 0);
        F.b(0x54, 0);
        if (i8(c.x(o, COUNT)) > 0) {
          h('5271');                                                    // untested
          r.edi = from; r.ebp = t;
          do {
            const e = c.X(o, ITEM, F.r(0x54));
            c.A(0x006d1dc0, t, m.u32(e), from, o);
            r.ebx = lo(r.ebx, ++i);
            F.b(0x54, i);
          } while (i8(i) < i8(c.x(o, COUNT)));
        }
        const tv = r.edi = F.r(0x2c);
        c.A(0x0065c480, tv, o);
        if (pair !== 0) { h('52bd'); c.A(0x0065c480, tv, pair); }       // untested
        c.A(0x005d1810, c.under([who], () => c.A(0x005d1740, null)), who);
        r.edi = t;
        r.ebx = pair;
      }
      c.A(0x00719d40, o, 0x14);
      if (pair !== 0) { h('5304'); c.A(0x00719d40, pair, 0x14); }       // untested
      r.ebp = from;
      c.A(0x006a3270, m.u32(NEWS), o, from);
      c.A(0x006cabb0, t, o, 0xa, 0);
      if (pair !== 0) {
        h('532e');                                                      // untested
        const f = c.A(0x00719ff0, pair);
        c.A(0x006a3270, m.u32(NEWS), pair, f);
        c.A(0x006cabb0, t, o, 0xa, 0);
      }
      if (c.x(who, 0x140) !== 0) {
        h('535d');                                                      // untested
        const lists = r.ebx = c.A(PART, null, m.u8(0x00d0d309));
        c.A(0x004374c0, lists, c.A(0x00722090, who));
      }
      if (kind() === 1 || kind() === 2) {
        h('5395');
        return c.A(0x006c7140, t, who, m.u32(u32(o + 8)), from, o);
      }
      return r.eax;
    } finally { done(); }
  });

  // 006d1dc0 (thiscall; a person, the club he goes to, the offer; ret 0xc):
  // his old contract ended, the new one made and told to the lists, the
  // history, the records and the squads of both clubs
  def(0x006d1dc0, 3, 'u32', (R, t, who, club, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); club = u32(club); o = u32(o);
    save(R, E - 0x4c, 'ebx', 'ebp', 'esi', 'edi');
    const S = u32(E - 0x5c), F = frame(m, S);
    const r = regs(R, {}), c = caller(R, S, r);
    F.w(0x18, t);
    F.w(0x44, c.A(PART, null, m.u8(0x00d0d31f)));
    c.esp = u32(S - 4);
    F.w(0x50, c.A(PART, null, m.u8(0x00d0d315)));
    c.esp = u32(S - 8);
    F.w(0x40, c.A(PART, null, m.u8(0x00d0d319)));
    c.esp = u32(S - 0xc);
    const con = r.esi = c.A(PART, null, m.u8(0x00d0d30c));
    c.esp = S;
    F.w(0x28, c.A(0x007caf70, con));
    F.w(0x4c, c.A(0x007ce600, m.u32(u32(con + 8))));
    F.w(0x24, c.A(0x006a6000, null));
    const told = c.A(PART, null, m.u8(0x00d0d31f));
    r.esi = who;
    F.w(0x54, told);
    F.b(0x30, 0);
    const pl = c.A(0x00722050, who);
    r.ebx = o;
    F.w(0x58, pl);
    const own = m.u32(u32(o + 4)) === who;
    if (own) F.w(0x20, c.X(o, 0x30, 0, 0)); else { h('1e73'); F.w(0x20, 0); }     // untested
    r.edi = 0; r.ebp = 0;
    F.b(0x3c, 0xff); F.w(0x38, 0); F.b(0x14, 1);
    F.b(0x60, 0);                            // (the argument's own low byte)
    F.w(0x1c, 0); F.w(0x2c, 0); F.b(0x34, 1);
    let from, other = 0;
    if (own) {
      const pair = c.A(0x006c6f70, t, o);
      r.edi = pair;
      from = c.A(0x00719ff0, o);
      F.w(0x10, from);
      if (pair !== 0) { h('1ec1'); other = r.ebp = c.A(0x00719ff0, pair); }       // untested
      F.w(0x2c, other);
    } else { h('1ed8'); from = m.u32(u32(o + 8)); F.w(0x10, from); }     // untested
    const team = cl => c.A(0x0074d2e0, cl);
    if (from !== 0 && team(from) !== 0) c.A(0x00756570, c.under([who], () => team(from)), who);
    if (other !== 0) {
      h('1f07');
      c.A(0x00756570, c.under([who], () => team(other)), who);
      c.X(m.u32(u32(other + 0x1c)), 0x30, who, 1, 0, 1, 1);
      const w = c.A(0x006c47b0, t, who);
      F.w(0x1c, w);
      if (w !== 0) { h('1f39'); c.A(0x006c96e0, u32(t + 0x490), u32(S + 0x1c), 1, 1); }
      F.w(0x1c, c.X(r.edi, 0x30, 0, 0));
      c.A(0x006c47f0, t, who, club, other, r.edi);
    }
    r.ebp = from;
    const loan = r.edi = c.X(who, 0xe4, from);
    F.w(0x48, loan);
    if (loan !== 0) {
      const s = () => c.x(loan, 0x20);
      if (s() === 2 || s() === 1 || s() === 3) { h('1fab'); F.b(0x30, 1); }
      if ((m.u32(u32(loan + 0x28)) | m.u32(u32(loan + 0x2c))) !== 0) {
        h('1fb8');
        if (m.i8(u32(loan + 0x30)) < 0) F.b(0x60, 1);
      }
    }
    if (c.A(0x00722090, who) !== 0 && from !== 0) {
      h('1fd3');                                                        // untested
      const g = r.edi = c.A(PART, null, m.u8(0x00d0d30e));
      c.A(0x0064acd0, g, c.under([from], () => c.A(0x00722090, who)), from);
    }
    r.edi = club;
    c.A(0x006c47f0, t, who, club, from, o);
    const nat = () => c.A(0x007220f0, who);
    const joined = () => {
      c.esp = u32(S - 0x14);                 // (five arguments of 007cda50 are pushed first)
      [0, 0, 1, 0, 0].forEach((v, i) => m.w32(u32(c.esp + 4 * i), v));
      const more = i8(c.x(o, COUNT)) > 0 ? 1 : 0;
      const sum = F.i(0x1c) + F.i(0x20) | 0;
      const tc = c.under([sum, more], () => team(club));
      c.esp = S;                             // (the call below counts all nine)
      c.A(0x007cda50, F.r(0x28), who, tc, sum, more, 0, 0, 1, 0, 0);
      c.esp = S;
    };
    const at90 = () => c.X(who, 0x90);
    let only = false;                        // nothing for the club he left
    if (nat() !== 0 && (c.x(nat(), 0x68) !== 0 || c.x(nat(), 0x6c) !== 0) && at90() !== 0) {
      // he plays for another one than his own (vf 0x90)
      h('2050');                                                        // untested
      const there = at90(), l3 = r.ebp = c.X(who, 0xe4, there);
      if (m.u32(u32(at90() + 0x1c)) === m.u32(u32(club + 0x1c))) {
        h('207f');
        F.b(0x34, 0);
        const n = r.edi = nat();
        r.ebx = m.u32(n);
        F.b(0x3c, c.x(n, 0x78, c.under([0], at90), 0));
        F.w(0x38, at90());
        if (l3 !== 0) c.X(who, 0xec, l3);
        r.edi = club;
        const some = team(club) !== 0;
        r.ebx = o;
        if (some) joined();
        const cl = r.edi = m.u32(u32(at90() + 0x1c));
        r.ebp = m.u32(cl);
        c.X(cl, 0x30, who, 1, c.under([0, 0], at90), 0, 0);
        if (from === 0) only = true;
        else {
          const f = r.edi = m.u32(u32(from + 0x1c));
          r.ebp = m.u32(who);
          c.X(who, 0x1e4, c.under([1], () => c.A(0x00752ef0, f, c.under([1], nat))), 1);
        }
      } else {
        h('2163');
        r.edi = club;
        if (team(club) !== 0) joined();
        c.A(0x006c49a0, t, c.under([l3, 0, 0, 0], () => c.A(0x00722030, who)), l3, 0, 0, 0);
      }
      r.ebp = from;
    } else if (team(club) !== 0) joined();
    // no other club's side is told as well
    const plain = () => m.u8(u32(o + 0x3c)) === 0 && c.x(o, KIND) !== 0x13 && c.x(o, COUNT) === 0 && F.g(0x60) === 0;
    if (!only && from !== 0 && m.u8(u32(from + 0x24)) === 0) {
      const tf = team(from);
      r.edi = tf;
      if (nat() !== 0) {
        if (tf !== 0 && plain()) { h('2253'); c.A(0x006477e0, F.r(0x40), who, tf, F.r(0x30)); }
        const lists = F.r(0x24);
        const n = c.under([0xfffffff6], nat);
        r.ebx = lists;
        c.A(0x006a6e90, lists, tf, n, 0xfffffff6);
        c.A(0x006a6a40, lists, tf, nat());
      }
      if (c.A(0x007220b0, who) !== 0) {
        h('2298');
        const is = a => c.a(a, null, c.X(who, 0x9c)) !== 0;
        if ((is(0x00722650) || is(0x00722620) || is(0x00722600)) && c.a(0x00755950, tf, 0) !== 0 && c.A(0x00753030, tf) !== 0) {
          h('22f5');                                                    // untested
          const boss = r.ebp = c.A(0x00722090, vb(m, c.A(0x00753030, tf), 4));
          if (boss !== 0) c.A(0x006b77a0, F.r(0x44), boss, c.A(0x007220b0, who));
        }
      }
      r.ebx = m.u32(tf);
      const last = F.r(0x34);
      const v90 = c.under([0, last], () => c.X(who, 0x90));
      const v9c = c.under([v90, 0, last], () => c.X(who, 0x9c));
      c.X(tf, 0x30, who, v9c, v90, 0, last);
    }
    const loans = c.x(who, 0xc0) - 1;
    r.ebx = lo(r.ebx, loans);
    F.b(0x34, loans);
    for (let i = i8(loans); i > -1; F.b(0x34, --i), r.ebx = lo(r.ebx, i)) {
      h('2360');                                                        // untested
      const x = r.edi = c.X(who, 0xbc, F.r(0x34), 0), at = () => m.u32(u32(x + 0x1c));
      if (c.x(at(), 0x1c) === 0) continue;
      if (nat() !== 0) {
        r.ebp = at();
        c.A(0x006a6e90, F.r(0x24), at(), c.under([0xfffffff6], nat), 0xfffffff6);
        r.ebp = at();
        c.A(0x006a6a40, F.r(0x24), at(), nat());
      }
      c.X(at(), 0x30, who, 1, x, 1, 1);
    }
    r.ebx = from;
    if (from !== 0 && m.u8(u32(from + 0x24)) === 1) {
      // he leaves a nation's team
      h('23df');                                                        // untested
      if (nat() !== 0) {
        const n = c.under([0xfffffff6], nat), land = c.under([n, 0xfffffff6], () => c.A(0x0074d2f0, from));
        const lists = r.edi = F.r(0x24);
        c.A(0x006a6e90, lists, land, n, 0xfffffff6);
        const k = nat();
        c.A(0x006a6a40, lists, c.under([k], () => c.A(0x0074d2f0, from)), k);
      }
      const cl = r.edi = m.u32(u32(from + 0x1c));
      r.ebp = m.u32(cl);
      const v84 = c.under([0, 1], () => c.X(who, 0x84));
      c.X(cl, 0x30, who, c.under([v84, 0, 1], () => c.X(who, 0x88)), v84, 0, 1);
    }
    r.edi = loan;
    if (loan !== 0) c.X(vb(m, c.A(0x00722030, who), 4), 0xec, loan);
    if (F.r(0x2c) !== 0) {
      h('246d');
      const l2 = r.edi = c.X(who, 0xe4, F.r(0x2c));
      if (l2 !== 0) { h('247e'); c.X(vb(m, c.A(0x00722030, who), 4), 0xec, l2); }   // 247e untested
    }
    r.ebp = club;
    const deal = c.X(who, 0xc8, club, 0);
    r.edi = deal;
    if (deal !== 0) F.b(0x14, c.x(m.u32(u32(deal + 4)), 0x18));
    if (c.A(0x00722050, who) !== 0 && c.a(0x00722520, null, F.r(0x14)) === 0) {
      const is = a => c.a(a, null, F.r(0x14)) !== 0;
      if (is(0x007225c0) || is(0x00722620) || is(0x00722600)) {
        // a player who has a job on the staff: both
        h('250a');
        c.A(0x00722670, null, u32(S + 0x14), 1);
        if (deal !== 0) c.X(m.u32(u32(deal + 4)), 0x64, F.r(0x14));
      }
    }
    c.A(0x00722530, null, F.r(0x14));
    const at_ = F.r(0x38) || club;
    c.X(m.u32(u32(club + 0x1c)), 0x2c, who, F.r(0x14), at_, 0, 0xffffffff, 0);
    if (c.A(0x00722050, who) !== 0) c.X(c.A(0x00722050, who), 0x1b0);
    const today = p => { m.w16(u32(p + 6), m.u16(YEAR)); m.w16(u32(p + 4), m.u16(NOW)); };
    if (deal !== 0) {
      h('2576');
      r.ebx = t;
      c.A(0x006c19c0, t, deal);
      today(m.u32(u32(deal + 4)) + 0x14);
      c.A(0x00763e70, m.u32(u32(deal + 4)), 4);
      const k = m.u32(u32(deal + 4));
      c.A(0x0075ef70, c.under([k], () => c.A(0x00722030, who)), k);
      m.w32(u32(deal + 4), 0);
      c.A(0x006c1a30, t, who, club);
      r.ebx = from;
    }
    if (c.A(0x00722030, who) !== 0) {
      const first = m.u8(u32(club + 0x24)) === 0;
      if (!first) h('25ec');                                            // untested
      today(c.A(0x00722030, who) + (first ? 0x40 : 0x30));
    }
    const tc = team(club);
    r.edi = tc;
    const tf = from !== 0 ? team(from) : 0;
    r.ebp = tf;
    if (tc !== 0) {
      c.A(0x007dafe0, F.r(0x4c), who, tc, tf);
      if (nat() !== 0) {
        const n = nat();
        r.ebx = club;
        c.X(n, 0x7c, club, F.r(0x3c));
      } else { h('265f'); r.ebx = club; }                               // untested
      if (plain()) { h('268e'); c.A(0x00646480, F.r(0x40), who, tc); }
      if (tf !== 0) { h('269d'); c.A(0x006255a0, F.r(0x50), who, tc, tf, 1); }
      if (nat() !== 0) {
        const n = c.under([club], nat);
        c.A(0x006b8db0, F.r(0x54), n, club);
      }
      const list = c.A(0x006c02f0, t, club);
      if (list !== 0) c.A(0x00807eb0, list, tc, o, tf);
    } else { h('26e6'); r.ebx = club; }                                 // untested
    c.A(0x006cefe0, t, who, club);
    r.esi = pl;
    if (pl !== 0) {
      if (c.A(0x007cb1f0, pl) !== 0) c.A(0x007cad40, c.A(0x007cb1f0, pl));
      const x = u32(pl + m.u32(u32(m.u32(u32(pl + 4)) + 8)));
      const L = u32(x + 0x4c);
      if (m.i8(u32(x + 0x54)) > 2 && c.x(c.X(L, 0x24, 0), 0x1c) === 0 && c.x(c.X(L, 0x24, 1), 0x1c) === 0
        && c.x(pl, 0x50, 0, 0) === 0) no(0x006d2768);
    }
    return r.eax;
  });

  // ---- the parts of it -------------------------------------------------------------

  // 0066ddd0, no arguments: the part 00d0d31e
  def(0x0066ddd0, 0, 'u32', R => at(R, u32(R.sp - 8), PART, null, R.m.u8(0x00d0d31e)));

  // 006cdb60 (thiscall on the manager; an offer; ret 4): the clauses of a
  // done offer go to where they are kept: the fee to the finances of both
  // clubs, appearances and the like to the new club's list (+0xdc),
  // instalments to the manager's (+0x5c)
  def(0x006cdb60, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    const done = seh(R, E, 0x00a6d157);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, E - 0x10, 'ebp', 'esi', 'edi');
      const r = regs(R, { esi: o, edi: t }), c = caller(R, E - 0x1c, r);
      const from = c.A(0x00719ff0, o);
      r.ebp = from;
      if (from === 0) return r.eax;
      save(R, E - 0x1c, 'ebx');
      c.esp = E - 0x20;
      const club = () => m.u32(u32(o + 8)), who = () => m.u32(u32(o + 4));
      const team = cl => c.A(0x0074d2e0, cl);
      const tail = [who(), 1, o, 1, 0];
      const tf = c.under(tail, () => team(from));
      const tc = c.under([tf, ...tail], () => team(club()));
      c.A(0x006ca200, t, m.u32(u32(o + 0x14)), tc, tf, ...tail);
      r.ebx = lo(r.ebx, 0);
      m.w8(u32(E + 4), 0);
      // the players given in exchange: each one's own sum, the other way
      let last = t;
      for (let i = 0; i < i8(c.x(o, COUNT)); r.ebx = lo(r.ebx, ++i), m.w8(u32(E + 4), i)) {
        h('dbd0');
        const e = last = r.edi = c.X(o, ITEM, m.u32(u32(E + 4)));
        const rest = [m.u32(e), 1, o, 1, 1];
        const t1 = c.under(rest, () => team(club()));
        const t2 = c.under([t1, ...rest], () => team(from));
        c.A(0x006ca200, t, m.u32(u32(e + 4)), t2, t1, ...rest);
      }
      // a clause (its kind k, how many, how much): slots n and v of the offer
      const clause = (n, v, k) => {
        const many = i8(c.x(o, n));
        r.edi = 0xffffffff;
        if (many <= 0) return;
        h('clause:' + k);                                               // 1, 2: untested
        let x = r.ebx = c.A(NEW, null, 0x14);
        m.w32(u32(E + 4), x);
        m.w32(u32(E - 4), k);
        if (x !== 0) {
          const b = c.X(o, v), a = c.under([b], () => c.X(o, n));
          const tm = c.under([k, a, b], () => team(from));
          x = c.A(0x007963b0, x, who(), tm, k, a, b);
        }
        r.ebx = x;
        m.w32(u32(E - 4), 0xffffffff);
        if (x === 0) return;
        const to = u32(team(club()) + 0xdc);
        // the return address stays: the next message (005e32e0) copies a byte of it
        c.ra([0x006cdc8c, 0x006cdcfe, 0x006cdd70, 0x006cdde2][k], 1);
        c.X(to, 4, x);
      };
      r.edi = last;
      clause(0x4c, 0x48, 0);
      clause(0x54, 0x50, 1);
      clause(0x5c, 0x58, 2);
      clause(0x64, 0x60, 3);
      const more = i8(c.x(o, 0x68));
      r.ebx = (R.regs || {}).ebx;
      c.esp = E - 0x1c;
      if (more > 0) {
        h('cdee');
        let x = c.A(NEW, null, 0x14);
        m.w32(u32(E + 4), x);
        m.w32(u32(E - 4), 4);
        if (x !== 0) x = c.A(0x006c2ce0, x, o);
        m.w32(u32(E - 4), 0xffffffff);
        c.ra(0x006cde2b, 2);              // (copied later by a message's byte +0x1d)
        if (x !== 0) c.A(0x006c5a80, u32(t + 0x5c), x, 0);
      }
      return r.eax;
    } finally { done(); }
  });

  // 006c1ac0, 006c1b90 (thiscall; an offer; ret 4): the offer's shares of a
  // next sale, of the profit (slot 0x74) or of the price (0x70), put into the
  // new club's list (+0xdc)
  const share = (slot, make) => (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    const done = seh(R, E, 0x00a6dd5b);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, E - 0x10, 'esi');
      const r = regs(R, { esi: o }), c = caller(R, E - 0x14, r);
      const n = c.X(o, slot);
      if (slot === 0x74 ? i32(n) <= 0 : i8(n) <= 0) return r.eax;
      if (make === 0) no(0x006c1aea);
      h('1bb6');
      save(R, E - 0x14, 'ebx', 'edi');
      c.esp = E - 0x1c;
      const from = c.A(0x00719ff0, o), club = m.u32(u32(o + 8));
      r.ebx = club; r.edi = from;
      m.w32(u32(E + 4), club);
      if (from === 0 || m.u8(u32(from + 0x24)) !== 0 || club === 0 || m.u8(u32(club + 0x24)) !== 0) return r.eax;
      save(R, E - 0x1c, 'ebp');
      c.esp = E - 0x20;
      let x = r.ebp = c.A(NEW, null, 0x10);
      m.w32(u32(E - 0x10), x);
      m.w32(u32(E - 4), 0);
      if (x !== 0) {
        const who = r.ebx = m.u32(u32(o + 4));
        const v = c.X(o, slot);
        const tm = c.under([v], () => c.A(0x0074d2e0, from));
        x = c.A(make, x, who, tm, v);
        r.ebx = club;
      }
      r.esi = x;
      m.w32(u32(E - 4), 0xffffffff);
      r.ebp = (R.regs || {}).ebp;
      c.esp = E - 0x1c;
      if (x !== 0) c.X(u32(c.A(0x0074d2e0, club) + 0xdc), 4, x);
      return r.eax;
    } finally { done(); }
  };
  def(0x006c1ac0, 1, 'u32', share(0x74, 0));
  def(0x006c1b90, 1, 'u32', share(0x70, 0x00796260));

  // 00796260 (thiscall; a person, a club's team, a share; ret 0xc) and
  // 007963b0 (thiscall; the same, a kind, a number, an amount; ret 0x14):
  // the objects kept
  const kept = (vt, more) => (R, t, who, team, ...a) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a77948);
    try {
      m.w32(u32(E - 0x10), t);
      save(R, E - 0x10, 'esi');
      const c = caller(R, E - 0x14, regs(R, { esi: t }));
      m.w32(t, vt);
      m.w32(u32(E - 4), 0);
      const id = c.X(u32(who), 8);
      m.w32(u32(t + 8), team);
      m.w32(u32(t + 4), id);
      more(m, t, ...a);
      return t;
    } finally { done(); }
  };
  def(0x00796260, 3, 'u32', kept(0x00c1cc80, (m, t, n) => {
    m.w8(u32(t + 0xc), n);
    m.w8(u32(t + 0xd), 0x2f);
  }));
  def(0x007963b0, 5, 'u32', kept(0x00c1ccac, (m, t, k, n, v) => {
    m.w8(u32(t + 0x12), k);
    m.w8(u32(t + 0x10), n);
    m.w32(u32(t + 0xc), v);
    m.w8(u32(t + 0x11), 0);
  }));

  // 006c2ce0 (thiscall; an offer; ret 4): the instalments of an offer: the
  // amount of one, who gets it, who pays, how many, the person's id
  def(0x006c2ce0, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: o, edi: t }), c = caller(R, E - 8, r);
    if (c.x(o, 0x68) !== 0) {
      save(R, E - 8, 'ebx');
      c.esp = E - 0xc;
      const b0 = r.ebx, n = i8(c.x(o, 0x68));
      r.ebx = u32(n);
      m.w32(t, div(c.X(o, 0x6c), n));
      r.ebx = b0;
      c.esp = E - 8;
    } else { h('2d0d'); m.w32(t, 0); }                                  // untested
    const from = c.A(0x00719ff0, o);
    m.w32(u32(t + 8), from !== 0 ? c.A(0x0074d2e0, c.A(0x00719ff0, o)) : 0);
    m.w32(u32(t + 4), c.A(0x0074d2e0, m.u32(u32(o + 8))));
    m.w8(u32(t + 0xc), c.x(o, 0x68));
    m.w32(u32(t + 0x10), m.u32(u32(m.u32(u32(o + 4)) + 8)));
    return t;
  });

  // 006ca200 (thiscall; a fee, the new club's team, the old one's, a person,
  // four more; ret 0x20): the fee paid and got in the two clubs' finances
  // (+0xd0), and into the transfer records (006ab9e0)
  def(0x006ca200, 8, 'u32', (R, t, fee, tc, tf, who, a5, o, a7, a8) => {
    const m = R.m, E = R.sp;
    t = u32(t); tc = u32(tc); tf = u32(tf); fee = i32(fee);
    const done = seh(R, E, 0x00a6cdc0);
    try {
      save(R, E - 0x50, 'ebx', 'esi', 'edi');
      const S = u32(E - 0x5c), r = regs(R, {}), c = caller(R, S, r);
      m.w32(u32(S + 0xc), t);
      const deals = c.A(PART, null, m.u8(0x00d0d318));
      m.w32(u32(S + 0x14), deals);
      r.esi = u32(fee);
      if (fee < 0) {
        h('a23f');                                                      // untested
        fee = 0;
        r.esi = 0;
        m.w32(u32(E + 4), 0);
        r.ebx = tf;
      } else if (fee === 0 || (a8 & 0xff) !== 0) r.ebx = tf;
      else {
        const pay = tc !== 0 ? m.u32(u32(tc + 0xd0)) : 0;
        const get = tf !== 0 ? m.u32(u32(tf + 0xd0)) : 0;
        r.ebx = tf; r.edi = get;
        if (pay !== 0) { h('a324'); c.X(pay, 0x48, fee); }
        if (get !== 0) { h('a32e'); c.X(get, 0x70, fee); }
      }
      r.edi = c.A(0x00756510, tf, who);
      if (r.edi !== 0 && m.u32(u32(r.edi + 8)) !== tf) {
        // a club of before keeps a share of the fee
        h('ca271');
        const x = r.edi, to = m.u32(u32(x + 8)), OUT = u32(S + 0xc), MSG = u32(S + 0x18);
        save(R, S, 'ebp');
        c.esp = S - 4;
        r.ebp = to;
        const part = r.esi = u32(div(Math.imul(m.i8(u32(x + 0xc)), fee), 100));
        c.A(0x006ca200, t, part, tf, to, who, 0, 0, 1, 0);
        let b = a5 & 0xff;
        r.ebx = lo(tf, b);
        if (b === 1 || b === 4 || b === 8 || b === 0x10) {
          const y = c.A(0x00989610, OUT, part);
          c.under([4], () => m.w32(u32(E - 4), 0));
          const l = c.A(0x0098af30, y, 4), some = (R.edx | 0) > 0 || (R.edx === 0 && l !== 0);
          m.w32(u32(E - 4), 0xffffffff);
          if (some) {
            h('ca34d');
            const news = r.ebp = c.A(PART, null, m.u8(0x00d0d30e));
            r.esi = tf;
            c.A(0x00585b20, MSG, to, tf, tc, x, part, who, a5);
            m.w32(u32(E - 4), 1);
            c.A(0x0064fe90, news, MSG, tf, 0);
            c.A(0x0064fe90, news, MSG, m.u32(u32(x + 8)), 0);
            m.w32(u32(E - 4), 0xffffffff);
            m.w32(u32(MSG + 0xc), DATE_VT); m.w32(u32(MSG + 4), 0x00ab5e84); m.w32(MSG, 0x00ab534c);
          } else h('ca3cb');                                            // untested
        }
        // which of the ways to be paid are over (bits of its byte +0xd)
        if (b === 2) { h('ca3d0'); if ((a7 & 0xff) !== 0) b = 0; }      // untested
        else if (b === 1 && u32(o) !== 0) {
          h('ca3e9');
          r.esi = o = u32(o);
          if (i8(c.x(o, 0x68)) < 1 || i32(c.X(o, 0x6c)) < 1) b = 3;
          r.ebx = lo(tf, b);
          for (const [k, bit] of [[0x4c, 4], [0x54, 8], [0x5c, 0x20], [0x64, 0x10]]) if (i8(c.x(o, k)) < 1) { b |= bit; r.ebx = lo(tf, b); }
        }
        const left = m.u8(u32(x + 0xd)) & ~b & 0xff;
        r.ebx = lo(tf, ~b);
        m.w8(u32(x + 0xd), left);
        if (left === 0) { h('ca446'); c.A(0x006ac3a0, tf, x); }
        r.ebx = tf; r.esi = u32(fee);
        c.esp = S;
      }
      c.A(0x006ab9e0, deals, fee, tc, tf);
      return r.eax;
    } finally { done(); }
  });
  // 00756510 (thiscall on a team; a person; ret 4): its kept object of kind 5
  // for him, 0 without one
  def(0x00756510, 1, 'u32', (R, t, who) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: t, edi: 0 }), c = caller(R, E - 0x10, r), l = u32(t + 0xdc);
    for (let i = 0; i < m.i16(u32(t + 0xe4)); i++) {
      r.ebx = l; r.edi = i;
      const x = r.esi = c.X(l, 0x24, i);
      if (c.x(x, 0x10) === 5 && c.A(0x00796b40, x) === u32(who)) { h('655c'); return x; }       // untested
    }
    return 0;
  });
  // 00756570 (thiscall on a team; a person; ret 4): the kept objects of
  // the kinds 4 to 7 for a person taken out
  def(0x00756570, 1, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx');
    const r = regs(R, {}), l = u32(t + 0xdc);
    let i = i16(m.u16(u32(t + 0xe4)) - 1);
    r.ebx = lo16(r.ebx || 0, i);
    if (i < 0) return r.eax;
    save(R, E - 4, 'ebp', 'esi', 'edi');
    const c = caller(R, E - 0x10, r);
    r.ebp = m.u32(u32(E + 4)); r.edi = l;
    for (; i >= 0; i--) {
      const x = r.esi = c.X(l, 0x24, r.ebx);
      if (c.x(x, 0x10) === 7) no(0x007565a7);
      if (c.x(x, 0x10) === 4) no(0x007565b9);
      if (c.x(x, 0x10) === 5 || c.x(x, 0x10) === 6) {
        h('65cb');
        if (c.A(0x00796b40, x) === r.ebp) { h('65e6'); c.X(l, 0x10, r.ebx, 1, 1); }
      }
      r.ebx = u32(r.ebx - 1);
    }
    return r.eax;
  });

  // the money that a club's finances (00753e80, 0077a2f0) lose and gain
  // (00753e70, 0077a1e0): thiscall, an amount, ret 4
  def(0x00753e70, 1, 'u32', (R, t, v) => { const m = R.m, p = u32(u32(t) + 4); m.w32(p, m.u32(p) + i32(v)); return u32(v); });
  def(0x00753e80, 1, 'u32', (R, t, v) => { const m = R.m, p = u32(u32(t) + 4); m.w32(p, m.u32(p) - i32(v)); return u32(v); });
  const book = (R, t, v, minus, plus) => {
    const m = R.m;
    v = i32(v);
    if (v < 0) { h('a1e8'); v = -v | 0; }                               // untested
    for (const k of minus) m.w32(u32(t + k), m.u32(u32(t + k)) - v);
    for (const k of plus) m.w32(u32(t + k), m.u32(u32(t + k)) + v);
    return u32(v);
  };
  def(0x0077a1e0, 1, 'u32', (R, t, v) => book(R, u32(t), v, [4, 0xc], [0x38, 0xb8, 0x160]));
  def(0x0077a2f0, 1, 'u32', (R, t, v) => book(R, u32(t), v, [4], [0x34, 0xb4, 0x15c]));

  // ---- the transfer records ------------------------------------------------------------

  // 006aae80, 006aaed0 (stdcall; a team, a byte; ret 8): the team's records
  // of the season (+0x50) and of all time (+0x4c), made when the byte says so
  def(0x006aae80, 2, 'u32', (R, _, tm, make) => {
    save(R, R.sp, 'esi', 'edi');
    const x = R.m.u32(u32(u32(tm) + 0x50));
    if (x === 0 && (make & 0xff) !== 0) no(0x006aae95);
    return x;
  });
  def(0x006aaed0, 2, 'u32', (R, _, tm, make) => {
    save(R, R.sp, 'esi');
    const x = R.m.u32(u32(u32(tm) + 0x4c));
    if (x === 0 && (make & 0xff) !== 0) {
      h('aee4');
      const c = caller(R, u32(R.sp - 4), regs(R, { esi: tm })), p = c.A(NEW, null, 0x3d8);
      if (p === 0) no(0x006aaf03);
      const y = c.A(0x006aa9b0, p);
      R.m.w32(u32(u32(tm) + 0x4c), y);
      return y;
    }
    return x;
  });
  // 006a9910 (thiscall; another; ret 4): a record's copy
  def(0x006a9910, 1, 'u32', (R, t, x) => {
    const m = R.m;
    t = u32(t); x = u32(x);
    for (const k of [0, 4, 8]) m.w32(u32(t + k), m.u32(u32(x + k)));
    for (const k of [0x12, 0x10]) m.w16(u32(t + k), m.u16(u32(x + k)));
    m.w8(u32(t + 0x14), m.u8(u32(x + 0x14)));
    return t;
  });

  // 006ab6e0 (thiscall; an offer; ret 4): its fee against the dearest bought
  // (the new club's records +0x390) and sold (the old one's, +0x3a8)
  def(0x006ab6e0, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E - 0x10, 'esi');
    const r = regs(R, { esi: o, edi: t }), c = caller(R, E - 0x18, r), I = u32(E + 4);
    save(R, E - 0x14, 'edi');
    m.w8(I, m.u8(u32(o + 0x18)));
    m.w32(u32(E - 0x10), t);
    const al = c.a(0x007225c0, null, m.u32(I));
    if (al !== 0) { h('b9d6'); return lo(r.eax, 1); }                   // untested
    m.w8(I, 0);
    if (i32(c.A(0x00975770, DATE, 0x00d54fa4)) <= 0x190) { h('b725'); m.w8(I, 1); }
    save(R, E - 0x18, 'ebx', 'ebp');
    c.esp = E - 0x20;
    const S = u32(E - 0x20), who = m.u32(u32(o + 4)), club = r.ebp = m.u32(u32(o + 8));
    m.w32(u32(S + 0x14), who);
    const from = r.ebx = c.A(0x00719ff0, o);
    const team = cl => c.A(0x0074d2e0, cl);
    // one side: the club whose records they are, the other one
    const side = (cl, other, at_) => {
      const own = c.A(0x006aae80, t, m.u32(u32(cl + 0x1c)), 1);
      r.edi = own;
      const all = c.A(0x006aaed0, t, m.u32(u32(cl + 0x1c)), 1);
      m.w32(u32(S + 0x18), all);
      return () => {
        const fee = m.i32(u32(o + 0x14)), p = u32(own + at_);
        if (fee === 0) return;
        m.w32(u32(S + 0x1c), p);
        if (fee <= m.i32(p)) return;
        h('b797:' + at_.toString(16));
        m.w32(p, fee);
        m.w32(u32(p + 4), m.u32(u32(who + 8)));
        m.w32(u32(p + 8), m.u32(u32(team(other) + 8)));
        m.w16(u32(p + 0x12), m.u16(YEAR));
        m.w16(u32(p + 0x10), m.u16(NOW));
        m.w8(u32(p + 0x14), c.x(o, COUNT) !== 0 ? 1 : 0);
        const q = r.edi = u32(all + at_);
        if (m.i32(u32(o + 0x14)) <= m.i32(q)) return;
        h('b7fe:' + at_.toString(16));
        c.A(0x006a9910, q, p);
        if (m.i32(q) >= Math.imul(m.i16(u32(cl + 0x48)) + 0x12c, 0x3e8) && m.u8(u32(S + 0x24)) === 0) {
          // a record for good: noted once a kind; the buyer's nation hears of it
          const kind = at_ === 0x390 ? 0x1c : 0x1d;
          h('b833:' + kind.toString(16));
          if (kind === 0x1c) r.edi = t; else r.esi = t;
          if (c.a(0x006aa090, t, m.u32(u32(cl + 8)), kind) === 0) c.A(0x006a98d0, t, m.u32(u32(cl + 8)), kind);
          if (kind === 0x1d || team(cl) === 0 || m.u32(u32(team(cl) + 0xb4)) === 0) return;
          const sub = x => u32(x + 4 + m.u32(u32(m.u32(u32(x + 4)) + 4))), boss = () => c.A(0x00722030, sub(m.u32(u32(team(cl) + 0xb4))));
          if (boss() === 0) return;
          h('b891');
          c.X(sub(boss()), 0x1bc, m.u32(u32(S + 0x14)), 0x32, 0);
        }
      };
    };
    const bought = side(club, from, 0x390);
    if (from !== 0) {
      if (team(from) !== 0) bought();
      r.edi = t;
      if (team(club) !== 0) side(from, club, 0x3a8)();
    }
    return lo(r.eax, 1);
  });

  // 006ab9e0 (thiscall; a fee, the new club's team, the old one's; ret 0xc):
  // the season's sum got (+0x3c8) and spent (+0x3c0) of the two, and the
  // highest of all time
  def(0x006ab9e0, 3, 'u32', (R, t, fee, tc, tf) => {
    const m = R.m, E = R.sp, FEW = u32(E + 0xc), W = u32(E - 4);
    t = u32(t); tc = u32(tc); tf = u32(tf);
    m.w32(W, t);
    save(R, E - 4, 'ebp', 'esi');
    const r = regs(R, { ebp: t }), c = caller(R, E - 0xc, r);
    if (tc === 0) { h('bc1f'); return lo(tc, 1); }                      // untested
    r.esi = tf;
    if (tf === 0) { h('bc1f'); return lo(tc, 1); }                      // untested
    m.w8(FEW, 0);
    if (i32(c.A(0x00975770, DATE, 0x00d54fa4)) <= 0x190) { h('ba18'); m.w8(FEW, 1); }
    save(R, E - 0xc, 'ebx', 'edi');
    c.esp = E - 0x14;
    const side = (tm, at_, own_, all_, kind) => {
      const own = c.A(0x006aae80, t, tm, 1);
      r[own_] = own;
      const all = c.A(0x006aaed0, t, tm, 1);
      r[all_] = all;
      const p = u32(own + at_), q = u32(all + at_);
      m.w32(p, m.i32(p) === -1 ? i32(fee) : m.i32(p) + i32(fee));
      m.w16(u32(p + 4), 0);
      const man = () => (m.i8(u32(tm + 0x60)) > 0 ? c.X(u32(tm + 0x58), 0x24, 0) : 0);
      const n = c.X(c.A(0x0074d2f0, man()), 0x20, 1);
      m.w16(W, m.u16(u32(n + 0x3c)));
      if (m.i32(p) <= m.i32(q)) return;
      h('ba99:' + at_.toString(16));
      const e = man();
      // (for the buyer it is the old record that must be so high: 006abbb8)
      if (m.i32(kind === 0x1f ? p : q) >= Math.imul(m.i16(u32(e + 0x48)) + 0x1f4, 0x3e8)) {
        // a club's record: told of once a season and side
        if (kind === 0x1f ? m.u16(W) !== m.u16(u32(q + 4)) : m.u8(FEW) === 0) {
          h('bad6:' + kind.toString(16));
          const id = () => m.u32(u32(c.A(0x004027d0, tm, 0) + 8));
          if (c.a(0x006aa090, t, id(), kind) === 0) c.A(0x006a98d0, t, id(), kind); else h('bb06');   // untested
        } else h('bad4');
      }
      m.w32(q, m.u32(p));
      m.w16(u32(q + 4), m.u16(W));
    };
    side(tf, 0x3c8, 'edi', 'ebx', 0x1f);
    r.ebx = tc;
    side(tc, 0x3c0, 'esi', 'edi', 0x1e);
    return lo(r.eax, 1);
  });

  // ---- a club's finances, the shortlists, the lists of players ---------------------------

  // 005e32e0 (thiscall on a computer club's finances; 1 for the club he goes
  // to, a person; ret 8): what the club has to say of a player with a name;
  // here: how much more it may spend (+0x6c) for a club that sells, and
  // nothing for the others
  def(0x005e32e0, 2, 'u32', (R, t, buys, who) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a62968);
    try {
      save(R, E - 0x5c, 'ebx', 'edi');
      const S = u32(E - 0x64), F = frame(m, S);
      const r = regs(R, { edi: t }), c = caller(R, S, r);
      F.b(0xb, 0xa);
      c.A(0x0074b770, u32(S + 0x24));
      r.ebx = 0;
      F.w(0x24, 0x00bee2ec); F.w(0x28, 0x00bee2e0);
      for (const k of [0x44, 0x48, 0x4c, 0x50]) F.w(k, 0);
      F.w(0x60, 0);
      F.w(0x18, c.A(PART, null, m.u8(0x00d0d30e)));
      const tm = m.u32(u32(t + 8));
      if (tm === 0) { h('378e'); return r.eax; }                        // untested
      const man = m.u32(u32(tm + 0xb4));
      if (man !== 0) {
        const x = c.A(0x00722010, vb(m, man, 4));
        if (x !== 0) { h('336c'); F.b(0xb, c.x(x, 0x24)); }
      }
      c.X(t, 0xa4);
      if (m.u8(u32(E + 4)) === 0) {
        h('3389');
        const v = c.X(t, 0xb0);
        if (i32(v) > m.i32(u32(t + 0x6c))) m.w32(u32(t + 0x6c), v);
      }
      save(R, S, 'esi');
      c.esp = u32(S - 4);
      const p = c.A(0x00722050, who);
      r.esi = p;
      if (p === 0 || i16(c.X(p, 0x10)) <= 0xcb2 || i16(c.X(p, 0xc)) <= 0x6d6) return r.eax;
      h('33d1');
      const K = a => f64(m, a), pc = () => { const v = i16(c.X(p, 0xc)); F.w(0x14, v); return v; };
      who = u32(who);
      save(R, S - 4, 'ebp');
      c.esp = u32(S - 8);
      let w = i16(c.A(0x00754570, tm)) + i16(i8(F.g(0xb)) * 0x19) | 0;
      const nat = r.ebp = m.u32(u32(m.u32(u32(t + 8)) + 0x9c));
      r.ebx = u32(w);
      F.w(0xc, w);
      if (nat !== 0) {
        h('33fc');
        if (m.u8(u32(nat + 0xa6)) === 0) {
          h('3443');                                                    // untested
          w = c.ftol(0x005e3452, w * K(0x00bee848));
        } else {
          const g = m.i8(u32(nat + 0xa7));
          F.w(0x14, g);
          let x = g * K(0x00adb640);
          if (x < K(0x00adb628)) { h('342c'); x = K(0x00adb628); }
          w = c.ftol(0x005e343f, w * x);
        }
        r.ebx = u32(w);
        F.w(0xc, w);
        const k = m.i8(u32(nat + 0xa4)) - 1;
        if (k !== 0) {
          h('347c:' + k);                                               // but 1: untested
          w = c.ftol(0x005e3487, w * K(k === 1 ? 0x00adb628 : k === 2 ? 0x00ab6c28 : 0x00ab6d28));
          r.ebx = u32(w);
        }
      }
      let v = pc();
      w64(m, u32(S + 0xc), v);
      v = c.ftol(0x005e34c0, pc() * v * K(0x00bee898));
      F.w(0xc, v);
      let y;
      if (i16(c.A(0x00754570, tm)) > 0x1c52) { h('34d2'); y = pc() * K(0x00bee890); } else {
        if (i16(c.A(0x00754570, tm)) <= 0xea6) { h('3529'); y = pc() * K(0x00bee888); } else {   // untested
          h('34fe');
          y = pc();
          w64(m, u32(S + 0x1c), y);
          const n = i16(c.A(0x00754570, tm));
          F.w(0x14, n);
          y = y / n;
        }
      }
      if (y > K(0x00becc58)) { h('354a'); y = K(0x00becc58); }           // untested
      else if (y < K(0x00ab6c28)) { h('3561'); y = K(0x00ab6c28); }
      v = c.ftol(0x005e3574, v * y);
      r.ebp = who;
      F.w(0xc, v);
      if (c.X(who, 0x60) !== 0) {
        const own = m.u32(u32(m.u32(u32(t + 8)) + 0x9c));
        if (own !== 0 && m.i8(u32(own + 0xa7)) > 0xa) {
          if ([0x74, 0x6e, 0x87].some(id => c.X(c.X(who, 0x60), 8) === id)) {
            // to three of the nations: by how well he is known, then by his caps
            let k = i16(c.X(p, 0xc)) > 0x1676 ? 0x00adb650 : i16(c.X(p, 0xc)) > 0x109a ? 0x00ab6d30 : i16(c.X(p, 0x14)) > 0x109a ? 0x00adb5c8 : 0x00adb5f8;
            h('35ee:' + k.toString(16));
            v = c.ftol(0x005e3644, v * K(k));
            F.w(0xc, v);
            if (i8(c.x(p, 0x1a0)) > 0 || i8(c.X(vb(m, p, 4), 0x28, 0)) < 0x17) {
              const caps = () => c.X(vb(m, p, 4), 0x68) & 0xff;
              k = caps() > 0x14 ? 2 : caps() > 0xa ? K(0x00ab6d30) : caps() !== 0 ? K(0x00adb5c8) : 0;
              h('366d:' + k);
              if (k !== 0) { v = c.ftol(0x005e36cf, v * k); F.w(0xc, v); }
            }
          } else h('35e8');
        }
      }
      h('36d3:' + (w > 0x222e ? 0 : w > 0x186a ? 1 : w > 0x128e ? 2 : 3));
      const s = r.esi = u32(c.ftol(0x005e3712, v * K(w > 0x222e ? 0x00adb5c8 : w > 0x186a ? 0x00adb5f8 : w > 0x128e ? 0x00afbe08 : 0x00ab6d28)));
      const put_ = u32(t + 0x80);
      if (m.u8(u32(E + 4)) === 0) { h('3786'); m.w32(put_, m.u32(put_) - s); return r.eax; }
      const news = r.ebx = F.r(0x18);
      m.w32(put_, m.u32(put_) + s);
      if (news === 0 || i32(s) <= 0xc80) return r.eax;
      // (news only above the club's own standing when it is no big sum)
      if (i32(s) <= 0x1d4c) { h('3742'); if (i32(s) <= i16(c.A(0x00754570, m.u32(u32(t + 8))))) return r.eax; }
      h('3751');
      const MSG = u32(S + 0x24);
      c.A(0x0054b810, MSG, m.u32(u32(t + 8)), who);
      return c.A(0x0064fe90, news, MSG, m.u32(u32(t + 8)), 0);
    } finally { done(); }
  });

  // 006a3270 (thiscall on the shortlists; an offer, the old club; ret 8): the
  // player's entry at the new club begun again, both teams marked (+0xa5)
  def(0x006a3270, 2, 'u32', (R, t, o, from) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o); from = u32(from);
    save(R, E - 0x14, 'ebx', 'edi');
    const S = u32(E - 0x1c), F = frame(m, S);
    const r = regs(R, { ebx: o, edi: t }), c = caller(R, S, r);
    if (o === 0 || m.u32(u32(o + 8)) === 0) { h('3446'); return r.eax; }          // untested
    const tc = c.A(0x0074d2e0, m.u32(u32(o + 8)));
    F.w(8, tc);
    if (tc === 0) { h('3446'); return r.eax; }                          // untested
    save(R, S, 'esi');
    const who = r.esi = m.u32(u32(o + 4));
    F.w(0xc, who);
    if (who === 0) { h('3445'); return r.eax; }                         // untested
    save(R, S - 4, 'ebp');
    c.esp = u32(S - 8);
    let was = 0;
    if (c.A(0x00723c90, who) !== 0) was = c.A(0x0074d2e0, c.A(0x00723c90, who));
    r.ebp = was;
    const again = (tm, p) => {
      const e = c.A(0x0067b570, t, tm, p, 0);
      if (e === 0) return false;
      m.w32(u32(e + 0x20), 0xffffffff);
      m.w32(u32(e + 0x14), 0xffffffff);
      m.w8(u32(e + 0x27), 0);
      m.w8(u32(e + 0x24), 0);
      c.A(0x0067b830, t, p, tm);
      return true;
    };
    if (again(tc, who)) h('32e2');
    const p = c.A(0x00722050, who);
    if (p !== 0) c.A(0x006a1f30, t, c.A(0x00722050, who));
    F.b(0x20, 0);
    for (let i = 0; i < i8(c.x(o, COUNT)); F.b(0x20, ++i), r.esi = F.r(0xc)) {
      // the players given in exchange: begun again at the club that gets them
      if (was === 0) break;                                             // untested
      h('3334');
      c.X(c.X(o, 0x40), 0x24, u32(S + 0x10), F.r(0x20));
      const g = r.esi = F.r(0x10);
      if (g !== 0 && again(was, g)) {
        h('3363');                                                      // untested
        if (c.A(0x00722050, g) !== 0) c.A(0x006a1f30, t, c.A(0x00722050, g));
      }
    }
    r.ebp = tc;
    r.edi = from;
    m.w8(u32(tc + 0xa5), m.u8(u32(tc + 0xa5)) | 4);
    if (from !== 0 && c.A(0x0074d2e0, from) !== 0) {
      const x = c.A(0x0074d2e0, from);
      m.w8(u32(x + 0xa5), m.u8(u32(x + 0xa5)) | 4);
    }
    F.b(0x20, m.u8(u32(o + 0x18)));
    if (c.a(0x007225c0, null, F.r(0x20)) !== 0 && c.x(who, 0x140) === 0) {
      h('3406');                                                        // the club's new manager
      c.A(0x00614220, c.A(PART, null, m.u8(0x00d0d314)), tc, 0);
    }
    if (c.A(0x00722090, who) !== 0) {
      h('342c');
      c.esp = u32(S - 4);
      c.A(0x00650d70, c.A(PART, null, m.u8(0x00d0d323)), who);
    }
    return r.eax;
  });

  // 005d1810 (thiscall on the squads' lists; a person; ret 4): the player told
  // to each (slot 0x1c), and to the two lists of its own
  def(0x005d1810, 1, 'u32', (R, t, who) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who);
    save(R, E, 'ebx', 'ebp');
    const r = regs(R, { ebx: t, ebp: who }), c = caller(R, E - 0xc, r), l = u32(t + 8);
    if (who === 0) { h('181c'); return lo(r.eax, 0); }                  // untested
    save(R, E - 8, 'esi');
    r.esi = 0;
    if (m.i16(u32(t + 0x10)) > 0) {
      save(R, E - 0xc, 'edi');
      c.esp = E - 0x10;
      const d0 = r.edi;
      r.edi = l;
      for (let i = 0; i < m.i16(u32(t + 0x10)); r.esi = ++i) {
        const x = c.X(l, 0x24, i);
        if (x !== 0) c.X(x, 0x1c, who);
      }
      r.edi = d0;
      c.esp = E - 0xc;
    }
    c.A(0x004035f0, u32(t + 0x18), who, 0);
    c.A(0x004035f0, u32(t + 0x2c), who, 0);
    return lo(r.eax, 1);
  });
  // 00404c20, 00404d20 (thiscall; a person; ret 4): that slot of the two kinds
  const squad = at_ => (R, t, who) => {
    const m = R.m, E = R.sp;
    if (u32(who) === 0) { h('4c28'); return 0; }                        // untested
    const c = caller(R, E, regs(R, {}));
    return c.A(0x004035f0, u32(t + at_), who, m.u32(u32(t + 4)));
  };
  def(0x00404c20, 1, 'u32', squad(0x480));
  def(0x00404d20, 1, 'u32', squad(0x20));
  // 004035f0 (thiscall on a list; a person, a competition or 0; ret 8): his
  // entries in it (the same id, slot 8) begun again
  def(0x004035f0, 2, 'u32', (R, t, who, comp) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who);
    save(R, E - 8, 'ebp', 'edi');
    const r = regs(R, { ebp: who, edi: t }), c = caller(R, E - 0x18, r);
    if (who === 0) { h('35ff'); return lo(r.eax, 0); }                  // untested
    save(R, E - 0x10, 'ebx');
    r.ebx = 0;
    const n = m.u16(u32(t + 8));
    m.w32(u32(E - 4), n);
    if (i16(n) > 0) {
      save(R, E - 0x14, 'esi');
      for (let i = 0; i < i16(n); r.ebx = ++i) {
        const x = r.esi = c.X(t, 0x24, i);
        if (x === 0 || m.u32(u32(x + 4)) === 0) continue;
        const id = c.X(m.u32(u32(x + 4)), 8);
        m.w32(u32(E - 8), id);
        if (c.X(who, 8) === id) { h('3652'); c.A(0x00401b60, x, who, comp); }
      }
    }
    return lo(r.eax, 1);
  });
  // 00401b60 (thiscall on an entry; a person, a competition or 0; ret 8): his
  // contract's club, his condition, his age; the counts at 0
  def(0x00401b60, 2, 'u32', (R, t, who, comp) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who);
    save(R, E, 'ebx', 'esi');
    const r = regs(R, { ebx: 0, esi: t }), c = caller(R, E - 0xc, r);
    if (who === 0) { h('1c34'); return r.eax; }                         // untested
    m.w32(u32(t + 4), who);
    save(R, E - 8, 'edi');
    const d0 = r.edi;
    m.w32(u32(t + 8), c.X(who, 0x90));
    r.edi = u32(comp);
    if (u32(comp) !== 0) {
      const x = m.u32(u32(u32(comp) + 0x38));
      if (x !== 0 && c.x(x, 0x1c, 1) !== 0) {
        h('1b9b');
        const y = r.edi = m.u32(u32(u32(comp) + 0x38));
        if (c.x(y, 0x4c) !== 0 || c.x(y, 0x44) !== 0 || c.x(y, 0x48) !== 0) {
          h('1bbf');
          m.w32(u32(t + 8), c.X(m.u32(u32(t + 4)), 0x84));
        }
      }
    }
    const p = c.A(0x00722050, m.u32(u32(t + 4)));
    r.edi = d0;
    c.esp = E - 8;
    if (p !== 0 && m.u32(u32(t + 8)) !== 0) {
      h('1bdf');
      const x = c.A(0x00722050, m.u32(u32(t + 4)));
      m.w8(u32(t + 0x10), c.x(x, 0x78, m.u32(u32(t + 8)), 0));
    } else { h('1bf8'); m.w8(u32(t + 0x10), 0); }                       // untested
    const age = c.X(m.u32(u32(t + 4)), 0x28, 0);
    m.w32(u32(t + 0x28), m.u32(0x00ab5ee0));
    m.w32(u32(t + 0x2c), m.u32(0x00ab5ee4));
    m.w8(u32(t + 0x11), age);
    for (const k of [0x12, 0x14, 0x16, 0x18, 0x1a, 0x1c, 0x1e, 0x20, 0x22]) m.w16(u32(t + k), 0);
    return r.eax;
  });
  // 007ce600 (thiscall): the dword +0x5e8
  def(0x007ce600, 0, 'u32', (R, t) => R.m.u32(u32(u32(t) + 0x5e8)));

  // ---- under 006d1dc0 --------------------------------------------------------------------

  // 006c47f0 (thiscall; a person, the new club, the old one, the offer or 0;
  // ret 0x10): the deal of the day put into the manager's list (+0x28):
  // what it was (+0x10: 1 a sale, 2 with players given, 4 for nothing, 0xa
  // of the kind 9)
  def(0x006c47f0, 4, 'u32', (R, t, who, club, from, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); o = u32(o);
    save(R, E - 8, 'esi');
    const r = regs(R, {}), c = caller(R, E - 0xc, r);
    m.w32(u32(E - 4), t);
    const x = r.esi = c.A(NEW, null, 0x20);
    if (x === 0) return r.eax;
    m.w32(u32(x + 0x14), DATE_VT); m.w16(u32(x + 0x1a), 0x76c); m.w16(u32(x + 0x18), 0);
    save(R, E - 0xc, 'ebp', 'edi');
    r.ebp = who;
    m.w32(x, m.u32(u32(who + 8)));
    m.w32(u32(x + 4), club);
    m.w32(u32(x + 8), from);
    m.w16(u32(x + 0x1a), m.u16(YEAR)); m.w16(u32(x + 0x18), m.u16(NOW));
    r.edi = o;
    c.esp = E - 0x14;
    if (o === 0) {
      // no offer behind it: by his kind alone
      h('485a');
      m.w8(u32(x + 0x1c), c.X(who, 0x9c));
      m.w8(u32(x + 0x10), c.a(0x00722520, null, c.X(who, 0x9c)) !== 0 ? 4 : 9);
      m.w32(u32(x + 0xc), 0);
      return c.X(u32(t + 0x28), 4, x);
    }
    m.w8(u32(x + 0x1c), m.u8(u32(o + 0x18)));
    const B = u32(E - 5);
    if (c.a(0x00722530, null, m.u8(u32(o + 0x18))) !== 0 && c.a(0x00722520, null, m.u8(u32(o + 0x18))) === 0) {
      h('4890');
      m.w8(u32(x + 0x10), 6);
    } else if (c.X(o, 0x30, B, 0) === 0 && m.u8(B) === 0) { h('48f0'); m.w8(u32(x + 0x10), 4); } else {
      if (m.u8(u32(o + 0x3c)) !== 0 && m.u32(u32(o + 0x14)) === 0) { h('4904'); m.w8(u32(x + 0x10), 5); }       // untested
      else if (c.x(o, COUNT) !== 0 && c.x(o, KIND) === 9) { h('4920'); m.w8(u32(x + 0x10), 0xb); }       // untested
      else if (c.x(o, COUNT) !== 0) { h('4931'); m.w8(u32(x + 0x10), 2); } else {
        if (c.x(o, KIND) === 8) { h('4942'); m.w8(u32(x + 0x10), 8); } else m.w8(u32(x + 0x10), c.x(o, KIND) === 9 ? 0xa : 1);
      }
    }
    if (who !== m.u32(u32(o + 4))) {
      // a player given in exchange
      h('48b8');
      m.w32(u32(x + 0xc), 0);
      return c.X(u32(t + 0x28), 4, x);
    }
    if (c.x(o, KIND) === 9) { h('4973'); m.w32(u32(x + 0xc), i8(c.x(o, 0x90))); }      // untested
    else m.w32(u32(x + 0xc), c.X(o, 0x30, 0, 0));
    return c.X(u32(t + 0x28), 4, x);
  });

  // 006c19c0 (thiscall; a contract offer; ret 4): the signing fee paid by the
  // club's finances
  def(0x006c19c0, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp;
    x = u32(x);
    save(R, E, 'edi');
    const r = regs(R, { edi: x }), c = caller(R, E - 8, r);
    const k = x !== 0 ? m.u32(u32(x + 4)) : 0;
    if (k === 0) { h('1a1e'); return r.eax; }                           // untested
    save(R, E - 4, 'esi');
    const tm = r.esi = c.A(0x00a40114, null, m.u32(u32(k + 8)), 0, 0x00d19a8c, 0x00d0bfcc, 0);
    if (tm === 0 || m.u32(u32(tm + 0xd0)) === 0) return r.eax;
    if (i32(c.X(k, 0x3c)) <= 0) return r.eax;
    h('1a07');
    const f = r.esi = m.u32(u32(tm + 0xd0));
    r.edi = m.u32(f);
    return c.X(f, 0x64, c.X(k, 0x3c));
  });
  // 006c1a30 (stdcall; a person, a club; ret 8): his value for the new team
  def(0x006c1a30, 2, 'u32', (R, _, who, club) => {
    const E = R.sp;
    club = u32(club);
    save(R, E, 'esi');
    const r = regs(R, {}), c = caller(R, E - 4, r);
    const p = c.A(0x00722050, who);
    r.esi = p;
    if (p === 0) { h('1ab2'); return r.eax; }                           // untested
    save(R, E - 4, 'edi');
    r.edi = club;
    c.esp = E - 8;
    const team = () => c.A(0x0074d2e0, club);
    if (club === 0 || team() === 0) { h('1ab1'); return r.eax; }        // untested
    const v = c.under([0], () => c.X(p, 8));
    const tm = c.under([1, v, 0], team);
    c.A(0x00769f00, p, c.A(0x0067e930, p, tm, 1, v, 0));
    if (c.a(0x0074ecf0, club, 1) !== 0) { h('1a84'); return c.A(0x007852e0, p, 0xffffffff); }
    const a = team(), b = c.under([p, a], team);
    return c.A(0x007852e0, p, c.A(0x00685e10, b, p, a));
  });

  // 007dafe0 (thiscall; a person, the new team, the old one; ret 0xc): the
  // competitions (entries of kind 0x1d) he may not play in for the new one
  def(0x007dafe0, 3, 'u32', (R, t, who, tc, tf) => {
    const m = R.m, E = R.sp, OUT = u32(E - 4), I = u32(E + 4);
    tc = u32(tc);
    m.w32(OUT, t);
    save(R, E - 4, 'edi');
    const r = regs(R, {}), c = caller(R, E - 8, r);
    const p = c.A(0x00722050, who);
    r.edi = p;
    if (p === 0) return r.eax;
    save(R, E - 8, 'ebp');
    r.ebp = tc;
    if (tc === 0) { h('b08a'); return r.eax; }                          // untested
    save(R, E - 0xc, 'ebx');
    c.esp = E - 0x10;
    let i = i8(c.a(0x00535bd0, tc) - 1);
    r.ebx = lo(r.ebx || 0, i);
    m.w8(I, i);
    if (i <= -1) return r.eax;
    save(R, E - 0x10, 'esi');
    c.esp = E - 0x14;
    for (; i > -1; m.w8(I, --i), r.ebx = lo(r.ebx, i)) {
      const x = r.esi = c.A(0x007530c0, tc, m.u32(I));
      if (m.u8(x) !== 0x1d) continue;
      const d = c.A(0x007fd120, null, m.u8(u32(x + 2)));
      if (d === 0 || (m.u8(u32(d + 2)) & 1) === 0) continue;
      h('b043');
      const y = c.x(p, 0x54, tf, m.u8(u32(x + 2)), OUT), z = m.u32(OUT);
      if (y === 0 && z === 0) continue;
      if (m.i8(u32(z + 3)) > 0) { h('b06d'); c.A(0x0076cdd0, p, tc, m.u8(u32(x + 2)), 0x1c); }
    }
    return r.eax;
  });

  // 0076bc30 (thiscall on a national player; a club, a byte; ret 8): his
  // entry of the last call-up marked (+0x31)
  def(0x0076bc30, 2, 'u32', (R, t, club, v) => {
    const m = R.m, E = R.sp, I = u32(E - 4);
    t = u32(t); club = u32(club);
    m.w32(I, t);
    save(R, E - 4, 'ebx', 'esi');
    const r = regs(R, { esi: t }), c = caller(R, E - 0x10, r);
    const x = u32(t + m.u32(u32(m.u32(u32(t + 4)) + 8)));
    r.ebx = lo(r.ebx || 0, 0);
    m.w8(I, 0);
    if (m.i8(u32(x + 0x54)) <= 0) return x;
    h('bc4b');
    save(R, E - 0xc, 'edi');
    r.edi = club;
    for (let i = 0; i < m.i8(u32(x + 0x54));) {
      const e = c.X(u32(x + 0x4c), 0x24, m.u32(I));
      if (m.u32(u32(e + 8)) === m.u32(u32(club + 0x1c))) { m.w8(u32(e + 0x31), v); return e; }
      h('bc66');
      r.ebx = lo(r.ebx, ++i);
      m.w8(I, i);
    }
    return x;
  });

  // 006a6e90 (thiscall on the lists of names; a team, a national player, a
  // place; ret 0xc) and 006a6a40 (a team, the player; ret 8): he is taken out
  // of the old club's; al = 1 when he was in one
  def(0x006a6e90, 3, 'u32', (R, t, team, nat, place) => {
    const m = R.m, E = R.sp, I = u32(E + 8);
    t = u32(t); team = u32(team); nat = u32(nat);
    m.w32(u32(E - 4), t);
    save(R, E - 4, 'ebp', 'edi');
    m.w8(u32(E - 1), 0);
    if (nat === 0) { h('6ea2'); return lo(eaxIn(R), 0); }               // untested
    save(R, E - 0xc, 'ebx', 'esi');
    const r = regs(R, { ebp: nat, edi: t, esi: team }), c = caller(R, E - 0x14, r);
    m.w8(I, 0);
    r.ebx = lo(r.ebx || 0, 0);
    for (let i = 0; i < m.i8(u32(team + 0x60)); m.w8(I, ++i), r.ebx = lo(r.ebx, i)) {
      const x = c.X(u32(team + 0x58), 0x24, m.u32(I));
      if (c.a(0x006a6d60, t, x, nat, place) !== 0) { h('6ee5'); m.w8(u32(E - 1), 1); }
    }
    return lo(r.eax, m.u8(u32(E - 1)));
  });
  def(0x006a6a40, 2, 'u32', (R, t, team, nat) => {
    const m = R.m, E = R.sp;
    t = u32(t); team = u32(team);
    save(R, E - 8, 'esi', 'edi');
    const r = regs(R, { esi: team, edi: t }), c = caller(R, E - 0x10, r);
    if (team === 0 || c.A(0x00753030, team) === 0 || c.A(0x00722090, vb(m, c.A(0x00753030, team), 4)) === 0) return lo(r.eax, 0);
    // the club has a manager who plays: the man off each of his team sheets
    h('6a74');
    const sheets = c.A(0x006a6370, t, c.under([0], () => c.A(0x00722090, vb(m, c.A(0x00753030, team), 4))), 0);
    r.esi = sheets;
    m.w32(u32(E - 8), sheets);
    if (sheets === 0) { h('6a9e'); return lo(r.eax, 0); }                // untested
    save(R, E - 0x10, 'ebx', 'ebp');
    c.esp = u32(E - 0x18);
    const n = r.ebx = u32(sheets & 0xffff0000) | c.A(0x00985730, sheets) & 0xffff, K = u32(E + 4);   // (ax set, eax kept)
    r.ebp = 0;
    m.w32(u32(E - 4), n);
    if (i16(n) > 0) r.edi = nat;
    for (let i = 0; i16(i) < i16(n); r.ebp = ++i) {
      const x = c.A(0x0041bc30, sheets, i);
      if (x === 0) continue;                                            // untested
      r.ebx = lo(r.ebx, 0);
      m.w8(K, 0);
      r.esi = u32(x + 0x60);
      for (let j = 0; j < 8; r.ebx = lo(r.ebx, ++j), m.w8(K, j)) {
        const id = m.u32(u32(vb(m, nat, 4) + 8));
        c.A(0x008bfba0, r.esi, m.u32(K), id);
      }
      r.esi = sheets; r.ebx = n;
    }
    return lo(r.eax, 1);
  });
  def(0x006a6d60, 3, 'u32', (R, t, cl, nat, place) => {
    const m = R.m, E = R.sp;
    cl = u32(cl); nat = u32(nat);
    if (cl === 0) { h('6d68'); return 0; }                              // untested
    if (nat === 0) no(0x006a6d76);
    save(R, E, 'ebx', 'ebp', 'esi');
    const r = regs(R, { ebx: nat }), c = caller(R, E - 0xc, r);
    r.eax = cl;
    if (i16(place) !== -0xa) {                                         // (one of his tactics only)
      const x = c.A(0x006a6b20, t, cl, place);
      if (x === 0) return 0;                                            // untested
      r.esi = x;
      const k = i8(c.a(0x008c4fc0, x, m.u32(u32(vb(m, nat, 4) + 8))));
      if (k === -1) return 0;
      const cap = c.A(0x008c5370, x), slot = u32(x + 4 + 4 * k);
      if (cap !== 0 && m.u32(u32(cap + 8)) === m.u32(slot)) m.w32(u32(x + 0xc4), 0xffffffff);
      m.w32(slot, 0xffffffff);
      return 1;
    }
    const team = r.eax = m.u32(u32(cl + 0x1c));
    if (team !== 0 && c.A(0x00753030, team) !== 0 && c.A(0x00722090, vb(m, c.A(0x00753030, team), 4)) !== 0) {
      // the club has a manager who plays: the man off his tactics
      const L = r.ebp = c.A(0x006a65b0, r.eax);
      if (L === 0) { h('6e14'); return lo(r.eax, 0); }                  // untested
      h('6e1c');
      save(R, E - 0xc, 'edi');
      c.esp = E - 0x10;
      r.edi = 0;
      m.w32(u32(E + 8), u32(L & 0xffff0000) | c.A(0x00985730, L) & 0xffff);   // (ax set, eax stored)
      for (let i = 0; i16(i) < m.i16(u32(E + 8)); r.edi = ++i) {
        const x = r.esi = c.A(0x0041bc30, L, i);
        if (x === 0) continue;                                          // untested
        m.w32(u32(x + 0xc4), 0xffffffff);
        const k = c.a(0x008c4fc0, x, m.u32(u32(vb(m, nat, 4) + 8)));
        m.w8(u32(E + 4), k);
        if (k !== 0xff) { h('6e62'); c.A(0x008c5180, x, m.u32(u32(E + 4)), 0xffffffff); }      // untested
      }
      return lo(r.eax, 1);
    }
    return lo(r.eax, 0);
  });

  // 006b8db0 (thiscall; a national player, his new club; ret 8): his place in
  // the national squad (slot 0x1d4) worth something else now
  def(0x006b8db0, 2, 'u32', (R, t, nat, club) => {
    const m = R.m, E = R.sp;
    t = u32(t); nat = u32(nat); club = u32(club);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { edi: nat, ebx: t }), c = caller(R, E - 0x10, r);
    if (nat === 0) no(0x006b8dbe);
    r.ebp = club;
    if (club === 0) no(0x006b8dd6);
    const x = r.esi = c.X(vb(m, nat, 4), 0x1d4);
    if (x !== 0) {
      h('8e00');
      m.w32(u32(x + 4), m.u32(u32(t + 8)));
      m.w32(x, c.A(0x006b7b10, t, nat, club, 0));
    }
    return r.eax;
  });
  // 0076de70 (thiscall on the virtual base): the object's +0x18
  def(0x0076de70, 0, 'u32', (R, t) => u32(u32(t) - R.m.u32(u32(u32(t) - 4)) - 0x5c));

  // 00807eb0 (thiscall on the shortlist of the new club; its team, the offer,
  // the old team; ret 0xc): the lists' entries he answers taken out
  def(0x00807eb0, 3, 'u32', (R, t, team, o, old) => {
    const m = R.m, E = R.sp;
    t = u32(t); team = u32(team); o = u32(o); old = u32(old);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: team, edi: t }), c = caller(R, E - 0xc, r);
    const a = c.A(0x00807910, t, c.X(team, 0x34));
    r.ebx = o;
    if (a !== 0) no(0x00807ed0);
    if (c.x(o, KIND) === 4) return r.eax;
    if (c.A(0x00807970, t, c.X(team, 0x34)) === 0 || old === 0) return r.eax;
    h('7f29');
    const e = m.i8(u32(old + 0x60)) > 0 ? c.X(u32(old + 0x58), 0x24, 0) : 0;
    if (c.a(0x008067b0, t, m.u32(u32(o + 4)), m.u32(u32(o + 8)), e) !== 0) {
      h('7f52');
      m.w8(u32(E + 4), m.u8(u32(o + 0x18)));
      if (c.a(0x00722520, null, m.u32(u32(E + 4))) !== 0) {
        const y = c.A(0x00755f60, team, 8, 1, 0xffffffff);
        if (y !== 0) { h('7f7b'); m.w8(u32(y + 4), m.u8(u32(y + 4)) + 1); }
      }
    }
    return r.eax;
  });
  // 006cefe0 (thiscall; a person, a club; ret 8): a place on the club's list
  // that he was to fill
  def(0x006cefe0, 2, 'u32', (R, t, who, club) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who);
    save(R, E, 'ebx', 'ebp', 'edi');
    const r = regs(R, { ebp: who, edi: t }), c = caller(R, E - 0xc, r);
    if (c.A(0x007220f0, who) !== 0) {
      const l = c.A(0x006c02f0, t, club);
      r.ebx = 0;
      if (l !== 0 && c.a(0x00807590, l, who) !== 0) {
        saveReg(R, u32(E - 0x10), 'esi');
        c.esp = u32(E - 0x10);
        const YEAR = 0x00d54f9e, i = i32(c.A(0x006c7c00, t, who));
        const x = i > -1 ? c.X(u32(t + 0x470), 0x24, i) : 0;
        if (x !== 0) {
          // he has an entry (+0x470): this club's country and year from now
          h('f042');                                                    // untested
          r.esi = x; r.edi = u32(club);
          if (c.a(0x006c2bd0, x, c.A(0x0074d2f0, club)) === 0) {
            m.w32(u32(x + 0xc), c.A(0x0074d2f0, club));
            r.eax = u32((r.eax & ~0xffff) | m.u16(YEAR));
            m.w16(u32(x + 8), m.u16(YEAR));
          }
          m.w16(u32(x + 6), 0); m.w16(u32(x + 4), 0);
          return r.eax;
        }
        h('f07c');
        const n = r.esi = c.A(0x009740c0, null, 0x10);
        if (n === 0) return 0;
        m.w32(u32(n + 0xc), 0); m.w32(n, 0xffffffff);
        m.w16(u32(n + 6), 0); m.w16(u32(n + 4), 0); m.w16(u32(n + 8), 0);
        m.w32(u32(n + 0xc), c.A(0x0074d2f0, club));
        m.w16(u32(n + 8), m.u16(YEAR)); m.w16(u32(n + 6), 0); m.w16(u32(n + 4), 0);
        m.w32(n, m.u32(u32(who + 8)));
        return c.A(0x006c7b90, t, who, n, 1);
      }
    }
    const f = m.u8(u32(who + 0x10)) >>> 2;
    if ((f & 1) !== 0) {
      h('f0e3');                                                        // untested
      const i = c.A(0x006c7c00, t, who);
      if (i !== 0xffffffff) c.X(u32(t + 0x470), 0x10, i, 1, 1);
      const b = m.u8(u32(who + 0x10)) & 0xfb;
      m.w8(u32(who + 0x10), b);
      return u32((r.eax & ~0xff) | b);
    }
    return f;
  });

  // ---- the media's messages: only for a player people know ------------------------------

  // 00406050, 00636a80 (thiscall): the end of a list of text pieces
  const dropList = vt => (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const a = m.u32(u32(t + 4));
    m.w32(t, vt);
    if (a !== 0) {
      h('6060');                                                        // untested
      caller(R, E - 4, regs(R, { esi: t })).A(FREE, null, a);
      m.w32(u32(t + 4), 0);
    }
    m.w8(u32(t + 8), 0);
    return a;
  };
  def(0x00406050, 0, 'u32', dropList(0x00ab6028));
  def(0x00636a80, 0, 'u32', dropList(0x00bf8b7c));
  // 006477e0 (thiscall; a person, the old team, a byte; ret 0xc), 00646480
  // (a person, the new team; ret 8), 006255a0 (a person, the new team, the
  // old one, a byte; ret 0x10): the messages for a known player (0x109a up)
  def(0x006477e0, 3, 'u32', (R, t, who, team) => {
    const m = R.m, E = R.sp;
    who = u32(who); team = u32(team);
    const done = seh(R, E, 0x00a68e2a);
    try {
      save(R, E - 0x254, 'ebp', 'edi');
      const S = u32(E - 0x264), F = frame(m, S), r = regs(R, { ebp: who, edi: 0 }), c = caller(R, S, r);
      m.w32(u32(E - 0x25c + 0x34), t);
      if (who === 0) { h('891f'); return r.eax; }                       // untested
      save(R, E - 0x25c, 'ebx');
      r.ebx = team;
      if (team === 0) { h('891e'); return r.eax; }                      // untested
      save(R, E - 0x260, 'esi');
      r.esi = 0x00ab6028;
      for (const k of [0x22, 0x23, 0x1b, 0x12]) F.b(k, 0);
      F.w(0x260, 0);
      const lists = [0x30, 0x24, 0x64, 0x58, 0x4c, 0x40];
      for (const k of lists) { F.w(k, 0x00ab6028); F.w(k + 4, 0); F.b(k + 8, 0); }
      F.w(0x70, 0x00bf8b7c); F.w(0x74, 0); F.b(0x78, 0);
      F.b(0x260, 6);
      if (c.A(0x00722050, who) === 0) { h('78b9'); return 0; }           // untested
      const p = c.A(0x00722050, who);
      r.ebp = p;
      if (p !== 0) {
        const cl = c.A(0x004027d0, team, 0);
        r.esi = cl;
        F.w(0x14, cl);
        if (cl !== 0 && i16(c.X(p, 0x10)) >= 0x109a && i8(c.x(vb(m, p, 4), 0x28, 0)) >= 0x13) {
          h('79e2');
          const at_ = [u32(S + 0x22), u32(S + 0x23), u32(S + 0x1b)];
          c.A(0x00752630, team, i16(c.under(at_, () => c.A(0x00754570, team))), ...at_);
          const lg = m.u32(u32(cl + 0x30));
          if (lg === 0 || c.x(lg, 0x1c, 1) === 0) { h('7a24'); F.b(0x13, F.g(0x22)); F.b(0x12, 2); } else F.b(0x13, c.a(0x007560b0, team, p, u32(S + 0x12)));
          const n = i8(F.g(0x13)), few = i8(F.g(0x1b));
          F.w(0x1c, 0);
          for (let i = 0; i16(i) < m.i16(u32(cl + 0x64)); F.w(0x1c, ++i)) {
            r.esi = cl;
            const e = c.X(u32(cl + 0x5c), 0x24, i);
            if (e === 0) continue;
            const q = r.edi = c.A(0x00722050, vb(m, e, 4));
            if (q === 0 || q === p) continue;
            const deal = r.esi = c.X(vb(m, q, 4), 0xe4, cl);
            if (deal === 0) continue;
            const x = u32(q + 0x58 + m.u32(u32(m.u32(u32(q + 4)) + 8)));
            if (x !== 0 && m.i8(x) > 0) continue;
            const foe = r.ebx = c.A(0x00643390, vb(m, q, 4));
            c.A(0x00635f60, vb(m, q, 4));
            const plain = () => F.g(0x38) === 0 && F.g(0x2c) === 0, put = k => c.A(0x0074ff40, u32(S + k), c.A(0x007ce5c0, vb(m, q, 4)));
            if (i16(c.X(p, 0x10)) > 0x109a && c.A(0x007ce5c0, vb(m, p, 4)) !== foe) {
              r.ebx = lo(foe, n);
              if (n < i8(F.g(0x23))) {
                h('7b11');                                              // untested
                if (c.a(0x0063dde0, t, q, deal, cl, 1, 0) !== 0) { h('7b29'); put(0x64); }   // untested
              }
            } else r.ebx = lo(foe, n);
            if (n >= few && i8(F.g(0x12)) >= 2) continue;
            h('7b59');
            F.w(0x7c, m.u32(u32(deal + 0x28)));
            const hi = m.u32(u32(deal + 0x2c));
            if ((hi & 4) !== 0) {
              h('7b70');
              if (c.a(0x0076a7f0, q, p) !== 0) {
                h('7b7c');
                const part = c.A(PART, null, m.u8(0x00d0d315));
                F.w(0x7c, m.u32(u32(deal + 0x28)));
                if ((m.u32(u32(deal + 0x2c)) & 4) !== 0) {
                  c.A(0x007630c0, deal, 0, 4);
                  c.A(0x0052c560, deal, 5);
                  c.A(0x00634aa0, part, q, F.r(0x14), 0, 4, 0);
                  if (F.g(0x38) === 0 && F.g(0x2c) === 0) { h('7bdb'); c.A(0x0074ff40, u32(S + 0x4c), c.A(0x007ce5c0, vb(m, q, 4))); }
                }
              }
            }
            if (n >= few) continue;
            const near = () => c.a(0x0076a7f0, q, p) !== 0 || i8(F.g(0x12)) < 2;
            F.w(0x7c, m.u32(u32(deal + 0x28)));
            if ((m.u32(u32(deal + 0x2c)) & 2) !== 0) {
              h('7c11');
              if (near()) {
                h('7c24');                                              // untested
                if (c.a(0x0063e140, t, q, deal, cl, p, 0) !== 0 && plain()) { h('7c4b'); put(0x58); }   // untested
              }
            }
            F.w(0x7c, m.u32(u32(deal + 0x28)));
            if ((m.u32(u32(deal + 0x2c)) & 1) !== 0) {
              h('7c89');                                                // untested
              if (near()) {
                c.A(PART, null, m.u8(0x00d0d315));
                F.w(0x7c, m.u32(u32(deal + 0x28)));
                if ((m.u32(u32(deal + 0x2c)) & 1) !== 0) {
                  c.A(0x007630c0, deal, 0, 1);
                  c.A(0x0052c560, deal, 5);
                  c.A(0x00634aa0, t, q, F.r(0x14), 0, 1, 0);
                  if (plain()) { h('7cfc'); put(0x40); }                // untested
                }
              }
            }
          }
          r.esi = cl;
          c.A(0x00724ee0, vb(m, p, 4), u32(S + 0x70));
          for (let i = 0; i < i8(F.g(0x78)); F.b(0x1c, ++i)) {
            // each friend of his at the club he leaves
            if (i === 0) { h('7d4c'); F.b(0x1c, 0); }
            r.ebx = 0x00bf6760;
            c.A(0x006315f0, u32(S + 0x70), u32(S + 0x7c), F.r(0x1c));
            const g = r.esi = F.r(0x80);
            F.b(0x260, 7);
            if (g !== 0 && c.A(0x00722050, g) !== 0) {
              const d2 = r.edi = c.X(vb(m, c.A(0x00722050, g), 4), 0xe4, cl);
              if (d2 !== 0) {
                const y = c.A(0x00722050, g), a = u32(y + 0x58 + m.u32(u32(m.u32(u32(y + 4)) + 8)));
                if (a === 0 || m.i8(a) <= 0) {
                  h('7de2');                                            // untested
                  const age = () => i8(c.x(vb(m, p, 4), 0x28, 0)), him = () => c.A(0x00722050, g);
                  const like = () => c.a(0x0076a7f0, c.under([p], him), p) !== 0;
                  // well known, or not much less than the club
                  const known = () => {
                    if (i16(c.X(p, 0x10)) > 0x1e46) return true;
                    const x = i16(c.X(p, 0x10));
                    r.ebx = u32(x);
                    return x > i16(c.A(0x00754570, team)) - 0x2ee;
                  };
                  const tells = (f, mode, k) => {
                    const it = c.under([d2, cl, p, mode], him);
                    if (c.a(f, t, it, d2, cl, p, mode) !== 0) { h('7ed6:' + k); c.A(0x0074ff40, u32(S + k), g); }   // untested
                  };
                  if (m.u8(u32(E + 0xc)) !== 0 && age() <= 0x1e && (n < 0x28 || i8(F.g(0x12)) < 4) && (!like() || i8(F.g(0x12)) < 2) && known()) {
                    h('7e6b');                                          // untested
                    if (age() < 0x18 && i16(c.X(p, 0xc)) < 0x128e) tells(0x0063d490, 1, 0x24); else tells(0x0063d840, 1, 0x30);
                  }
                  if (age() > 0x17 && age() <= 0x1e && (!like() || i32(c.A(0x00982790, 0x00eee510, i8(c.x(vb(m, him(), 4), 0x174)))) < 5) && known()) {
                    h('7f83');                                          // untested
                    tells(0x0063d840, 2, 0x30);
                  }
                } else h('7ddc');
              }
            }
            F.b(0x260, 6);
            F.w(0x7c, 0x00bf6760);
          }
          // the lists: the words' kind, its number, the state, one of the long
          // messages (told to the club too)
          // (where the kind and the number stand)
          for (const [l, kindAt, numAt, st, long] of [[0x30, 0x006480a7, 0x006480a3, 8, 1], [0x24, 0x00648256, 0x00648252, 9, 1], [0x64, 0x00648406, 0x00648402, 0xa, 1],
            [0x58, 0x006485b6, 0x006485b2, 0xb, 0], [0x4c, 0x0064870b, 0x00648707, 0xc, 0], [0x40, 0x00648866, 0x00648862, 0xd, 0]]) {
            const kind = imm(kindAt), num = imm(numAt);
            if (F.g(l + 8) === 0) continue;
            // the first of them, by name, speaks for all
            h('8642:' + l.toString(16));                                 // but 4c: untested
            const L = u32(S + l), at_ = F.r(l + 4), n = i8(F.g(l + 8)), MSG = u32(S + (long ? 0x88 : 0x1d8));
            if (at_ !== 0 && n >= 2) c.A(0x00a4010e, null, at_, n, 4, 0x00722d90);
            const g = c.X(L, 0x24, 0);
            r[long ? 'edi' : 'esi'] = g;
            if (g === 0) continue;                                      // untested
            for (let i = 0; i < n - 1; i++) m.w32(u32(at_ + 4 * i), m.u32(u32(at_ + 4 * i + 4)));
            r.ebx = lo(r.ebx, n - 1);
            F.b(l + 8, n - 1);
            const k1 = m.u8(0x00d0d30e), news = c.A(PART, null, k1);
            r[long ? 'esi' : 'edi'] = news;
            const says = c.under([k1], () => c.A(PART, null, m.u8(0x00d0d310)));
            F.w(0x1c, says);
            c.A(long ? 0x00627a90 : 0x00627c20, MSG);
            F.b(0x260, st);
            const v = c.A(0x00753030, team), boss = r.ebx = v === 0 ? 0 : vb(m, v, 4);
            const his = c.under([0, 0, 0, kind, 0, num, L], () => c.A(0x007ce5c0, vb(m, p, 4)));
            if (long) r.ebx = team;
            c.A(long ? 0x00570a50 : 0x005737d0, MSG, team, boss, g, 0, his, 0, 0, 0, kind, 0, num, L);
            if (long) {
              const as = (a, b) => { F.b(0xa6, F.g(0xa6) | 8); F.b(0xa8, a); F.b(0xa4, b); F.b(0xa5, 2); };
              as(1, 0xfd);
              c.A(0x0064fe90, news, MSG, team, 0);
              as(0, 0xff);
            }
            c.A(0x0064fed0, news, MSG, g, 0xffffffff);
            if (m.u32(u32(cl + 0x30)) !== 0) {
              r.ebx = cl;
              if (c.a(0x00679590, says, g, cl) !== 0) { h('8762'); c.A(0x006501d0, news, MSG, m.u32(u32(cl + 0x30)), 0xffffffff); }
            }
            if (l !== 0x40) F.b(0x260, 6);
            c.A(long ? 0x00627ba0 : 0x00627cb0, MSG);
          }
        }
      }
      c.A(0x00636a80, u32(S + 0x70));
      for (const k of [...lists].reverse()) c.A(0x00406050, u32(S + k));
      return r.eax;
    } finally { done(); }
  });
  def(0x00646480, 2, 'u32', (R, t, who, team) => {
    const m = R.m, E = R.sp;
    who = u32(who); team = u32(team);
    const done = seh(R, E, 0x00a68d85);
    try {
      save(R, E - 0x264, 'ebp', 'edi');
      const S = u32(E - 0x274), F = frame(m, S), r = regs(R, { ebp: who, edi: 0 }), c = caller(R, S, r);
      m.w32(u32(E - 0x26c + 0x24), t);
      if (who === 0) { h('77c7'); return r.eax; }                       // untested
      save(R, E - 0x26c, 'esi');
      r.esi = team;
      if (team === 0) { h('77c6'); return r.eax; }                      // untested
      save(R, E - 0x270, 'ebx');
      r.ebx = 0x00ab6028;
      for (const k of [0x1f, 0x2b, 0x4f, 0x17]) F.b(k, 0);
      F.w(0x270, 0);
      const lists = [0x80, 0x74, 0x34, 0x68, 0x40, 0x50, 0x5c];
      for (const k of lists) { F.w(k, 0x00ab6028); F.w(k + 4, 0); F.b(k + 8, 0); }
      F.w(0x8c, 0x00bf8b7c); F.w(0x90, 0); F.b(0x94, 0);
      F.b(0x270, 7);
      if (c.A(0x00722050, who) === 0) no(0x00646578);
      const p = c.A(0x00722050, who);
      r.ebx = p;
      F.w(0x30, p);
      if (p !== 0 && m.i8(u32(team + 0x60)) > 0) {
        const cl = c.X(u32(team + 0x58), 0x24, 0);
        r.ebp = cl;
        if (cl !== 0 && i16(c.X(p, 0x10)) >= 0x109a && i8(c.x(vb(m, p, 4), 0x28, 0)) >= 0x13) {
          h('66af');
          const at_ = [u32(S + 0x1f), u32(S + 0x2b), u32(S + 0x4f)], rep = () => i16(c.X(p, 0x10));
          c.A(0x00752630, team, i16(c.under(at_, () => c.A(0x00754570, team))), ...at_);
          const lg = m.u32(u32(cl + 0x30));
          if (lg === 0) no(0x006466d7);
          if (c.x(lg, 0x1c, 1) === 0) {
            h('66f1');
            F.b(0x17, 2);
            F.b(0x1e, F.g(0x1f));
          } else F.b(0x1e, c.a(0x007560b0, team, p, u32(S + 0x17)));
          const n = i8(F.g(0x1e)), same = i8(F.g(0x17));
          F.w(0x18, 0);
          for (let i = 0; i16(i) < m.i16(u32(cl + 0x64)); F.w(0x18, ++i)) {
            r.esi = team;
            const e = c.X(u32(cl + 0x5c), 0x24, i);
            if (e === 0) continue;
            const q = r.edi = c.A(0x00722050, vb(m, e, 4));
            if (q === 0 || q === p) continue;
            const deal = r.esi = c.X(vb(m, q, 4), 0xe4, cl);
            if (deal === 0) continue;
            const x = u32(q + 0x58 + m.u32(u32(m.u32(u32(q + 4)) + 8)));
            if (x !== 0 && m.i8(x) > 0) continue;
            c.A(0x00643390, vb(m, q, 4));
            const pal = c.A(0x00635f60, vb(m, q, 4)), most = i8(F.g(0x2b));
            F.w(0x10, pal);
            const lo_ = m.u32(u32(deal + 0x28)), hi = m.u32(u32(deal + 0x2c));
            // the deal's bits (+0x28, +0x2c) read again after the pool's call
            const bit = k => { c.A(PART, null, m.u8(0x00d0d315)); F.w(0x20, m.u32(u32(deal + 0x28))); return (m.u32(u32(deal + 0x2c)) & k) !== 0; };
            const his = () => c.A(0x007ce5c0, vb(m, q, 4)), put = k => { const y = his(); c.A(0x0074ff40, u32(S + k), y); };
            const T = F.r(0x2c);
            const ten = () => {
              if (!bit(0x10)) return;
              c.A(0x007630c0, deal, 0, 0x10);
              c.A(0x0052c560, deal, 5);
              c.A(0x00634aa0, T, q, cl, 0, 0x10, 0);
              put(0x34);
            };
            if (n > most) { h('67b6'); F.w(0x20, lo_); }
            if (n > most && (hi & 0x10) !== 0) { h('67c9'); ten(); }        // untested
            else if (n + 2 > most) {
              h('6838');
              F.w(0x20, lo_);
              if ((hi & 0x10) !== 0) {
                h('684f');                                                  // untested
                m.w16(u32(S + 0x20), m.u16(u32(cl + 0x48)));
                if (rep() + 0x2ee >= i16(F.r(0x20))) { h('6870'); ten(); }      // untested
              }
            }
            if (same > 2 && c.A(0x007ce5c0, vb(m, p, 4)) !== pal && c.a(0x0076a7f0, q, p) !== 0) {
              h('6906');
              // known enough, or well above the team's own standing
              const known = () => {
                if (rep() > 0x1676) return true;
                h('6913');
                if (rep() <= 0xcb2) return false;                       // untested
                const g = r.ebx = u32(rep() - 0x5dc), y = i32(g) > i16(c.A(0x00754570, team));
                r.ebx = p;
                return y;
              };
              const x4 = same > 4;
              if (known() && c.a(x4 ? 0x0063df80 : 0x0063e720, F.r(0x2c), q, deal, cl, p, 1) !== 0) {
                h('6961:' + (x4 ? 40 : 50));
                c.A(0x0074ff40, u32(S + (x4 ? 0x40 : 0x50)), c.A(0x007ce5c0, vb(m, q, 4)));
              }
            }
            const above = () => {
              if (rep() > 0x1e46) return true;
              const g = r.ebx = u32(rep() + 0x2ee), y = i32(g) > i16(c.A(0x00754570, team));
              r.ebx = p;
              return y;
            };
            if (above()) { h('69d0'); F.w(0x20, lo_); if ((m.u32(u32(deal + 0x2c)) & 0x20) !== 0) {
                h('69e7');                                                  // untested
                if (bit(0x20)) {
                  const nw = r.ebx = r.eax;
                  c.A(0x00621f90, nw, c.under([cl, 0x28, 0x56, 0], his), cl, 0x28, 0x56, 0);
                  c.A(0x007630c0, deal, 0, 0x20);
                  c.A(0x0052c560, deal, 0xf);
                  r.ebx = T;
                  c.A(0x0062c8a0, T, q, 0x13);
                  c.A(0x00634aa0, T, q, cl, 0, 0x20, 0);
                  put(0x80);
                }
                r.ebx = p;
              }
            }
            const now = k => { F.w(0x20, m.u32(u32(deal + 0x28))); return (m.u32(u32(deal + 0x2c)) & k) !== 0; };
            if (above() && now(0x40)) { h('6ac2'); c.A(PART, null, m.u8(0x00d0d315)); }   // untested
            if (now(2)) {
              h('6aea');
              if (c.a(0x0076a7f0, q, p) !== 0) {
                h('6afa');                                                  // untested
                if (c.A(0x007ce5c0, vb(m, p, 4)) !== pal) {
                  h('6b13');                                                // untested
                  c.A(0x0063e140, T, q, deal, cl, p, 0);
                  if (!bit(1)) { h('6b45'); c.A(0x00764ef0, deal, 0, 1); c.A(0x00634aa0, T, q, cl, 0, 1, 1); put(0x50); }   // untested
                  if (c.A(0x00982790, 0x00eee510, i8(c.x(vb(m, q, 4), 0x170))) === 0) {
                    h('6ba0');                                              // untested
                    if (!bit(4)) { h('6bc4'); c.A(0x00764ef0, deal, 0, 4); c.A(0x00634aa0, T, q, cl, 0, 4, 1); put(0x40); }   // untested
                  }
                  if (c.A(0x00982790, 0x00eee510, i8(c.x(vb(m, q, 4), 0x174))) === 0 && c.a(0x0063e9c0, T, q, deal, cl, 1) !== 0) {
                    h('6c31');                                              // untested
                    put(0x5c);
                  }
                }
              }
            }
          }
          r.esi = team;
          // the first of each list (sorted) named in a message: [its count, the
          // state, where the kind and the bit stand], the last three with the longer message
          for (const [k, st, kindAt, bitAt] of [[0x88, 8, 0x00646d66, 0x00646d62], [0x7c, 9, 0x00646ed7, 0x00646ed3], [0x3c, 0xa, 0x00647047, 0x00647043],
            [0x70, 0xb, 0x006471b7, 0x006471b3], [0x48, 0xc, 0x0064732c, 0x00647328], [0x58, 0xd, 0x006474de, 0x006474da], [0x64, 0xe, 0x0064769e, 0x0064769a]]) {
            const kind = imm(kindAt), bit = imm(bitAt);
            const L = u32(S + k - 8), n = () => i8(F.g(k));
            if (n() === 0) continue;
            h('list:' + st);                                                // untested
            if (F.r(k - 4) !== 0 && n() >= 2) c.A(0x00a4010e, null, F.r(k - 4), n(), 4, 0x00722d90);
            const g = c.X(L, 0x24, 0), long = st >= 0xc, last = st === 0xe;
            if (!long || last) F.w(0x18, g); else r.edi = g;
            if (g === 0) continue;                                          // untested
            for (let i = 0; i < n() - 1; i++) { const y = u32(F.r(k - 4) + 4 * i); m.w32(y, m.u32(u32(y + 4))); }
            F.b(k, F.g(k) - 1);
            const k1 = m.u8(0x00d0d30e), news = c.A(PART, null, k1), MSG = u32(S + (long ? 0x118 : 0x98));
            if (long) r.esi = news; else r.edi = news;
            const says = c.under([k1], () => c.A(PART, null, m.u8(0x00d0d310)));
            F.w(0x20, says);
            c.A(long ? 0x00627a90 : 0x00627c20, MSG);
            if (last) r.edi = team;
            F.b(0x270, st);
            const v = c.A(0x00753030, team), boss = v === 0 ? 0 : vb(m, v, 4);
            F.w(0x10, boss);
            const him = c.under([0, 0, 0, kind, 0, bit, L], () => c.A(0x007ce5c0, vb(m, p, 4)));
            if (last) r.ebx = g;
            c.A(long ? 0x00570a50 : 0x005737d0, MSG, team, boss, g, 0, him, 0, 0, 0, kind, 0, bit, L);
            const as = (y, z) => { F.b(0x136, F.g(0x136) | 8); F.b(0x138, y); F.b(0x134, z); F.b(0x135, 2); };
            if (long) as(1, last ? 0xff : 0xfd);
            c.A(0x0064fe90, news, MSG, team, 0);
            if (long) as(0, 0xff);
            if (last) c.A(0x0064fe90, news, MSG, team, 0);
            c.A(0x0064fed0, news, MSG, g, 0xffffffff);
            if (m.u32(u32(cl + 0x30)) !== 0 && c.a(0x00679590, says, g, cl) !== 0) c.A(0x006501d0, news, MSG, m.u32(u32(cl + 0x30)), 0xffffffff);
            if (!last) F.b(0x270, 7);
            c.A(long ? 0x00627ba0 : 0x00627cb0, MSG);
          }
        }
      }
      c.A(0x00636a80, u32(S + 0x8c));
      for (const k of [...lists].reverse()) c.A(0x00406050, u32(S + k));
      return r.eax;
    } finally { done(); }
  });
  def(0x006255a0, 4, 'u32', (R, t, who, team, old) => {
    const m = R.m, E = R.sp;
    old = u32(old);
    who = u32(who); team = u32(team);
    save(R, E, 'ebp', 'edi');
    const r = regs(R, { edi: team, ebp: u32(t) }), c = caller(R, E - 0x10, r);
    if (team === 0) { h('56c4'); return r.eax; }                        // untested
    save(R, E - 8, 'esi');
    r.esi = who;
    if (who === 0) { h('56c3'); return r.eax; }                         // untested
    save(R, E - 0xc, 'ebx');
    const nat = () => c.A(0x007220f0, who);
    let f;
    if (nat() !== 0) {
      c.X(nat(), 0xc);
      f = i16(c.X(nat(), 0x10));
    } else {
      // not a player: the same of a member of staff
      const staff = () => c.A(0x007220b0, who);
      if (staff() !== 0) {
        h('55f3');
        c.X(staff(), 8);
        f = i16(c.X(staff(), 0xc));
      } else f = m.i32(u32(E + 8));                                      // untested: neither: the team's address, as it is there
    }
    r.ebx = u32(f);
    if (i8(c.x(who, 0x28, 0)) >= 0x13 && f >= 0x109a && m.i8(u32(team + 0x60)) > 0 && c.X(u32(team + 0x58), 0x24, 0) !== 0) {
      const tell = (tm, ...f_) => {
        if (c.A(0x00753030, tm) !== 0 && c.X(who, 0x90) !== 0) f_.some(a => c.a(a, t, tm, who) !== 0);
      };
      tell(team, 0x00622640, 0x00625020, 0x006223e0);
      r.edi = old;
      if (old !== 0) tell(old, 0x006227c0, 0x006228e0);
    }
    return r.eax;
  });

  // ---- the players' values ----------------------------------------------------------

  // 006c7140 (thiscall; a person, the new club, the old one, the offer; ret
  // 0x10): his values (slots 0x184, 0x18c, 0x188) and both teams' standing
  // moved by the fee, and how glad he is (0076a980)
  def(0x006c7140, 4, 'u32', (R, t, who, club, from, o) => {
    const m = R.m, E = R.sp;
    who = u32(who); club = u32(club); from = u32(from); o = u32(o);
    save(R, E - 0xc, 'esi');
    const S = u32(E - 0x18), F = frame(m, S);
    const r = regs(R, { esi: who }), c = caller(R, S, r);
    if (who === 0) { h('7688'); return r.eax; }                         // untested
    save(R, E - 0x10, 'ebx');
    r.ebx = club;
    if (club === 0) { h('7687'); return r.eax; }                        // untested
    save(R, E - 0x14, 'edi');
    r.edi = o;
    const team = cl => c.A(0x0074d2e0, cl);
    const pl = () => c.A(0x00722050, who);
    if (o === 0 || team(club) === 0 || pl() === 0) { h('7686'); return r.eax; }   // untested
    F.w(0x1c, 0);
    if (c.a(0x00722520, null, c.X(who, 0x9c)) === 0) return r.eax;
    if (who === m.u32(u32(o + 4))) F.w(0x1c, c.X(o, 0x30, 0, 0));
    const part = () => div(i16(c.X(pl(), 0xc)), 0x64);
    let up = r.edi = c.A(0x00754570, team(club));
    up = u32(part() + up);
    F.w(0xc, 0x2710);
    if (i16(up) <= 0x2710) F.w(0xc, up);
    r.ebx = from;
    r.edi = 0;
    if (from !== 0 && team(from) !== 0) r.edi = c.A(0x00754570, team(from));
    const down = r.edi = u32(r.edi - part());
    F.w(0x10, 1);
    if (i16(down) >= 1) F.w(0x10, down);
    save(R, S, 'ebp');
    c.esp = u32(S - 4);
    let a = r.ebp = c.X(pl(), 0x10);
    r.edi = c.X(pl(), 0x10);
    F.w(0x28, c.X(pl(), 0xc));
    c.X(pl(), 0xc);
    let b = r.ebx = c.X(pl(), 0x14);
    c.X(pl(), 0x14);
    const d = i16(F.r(0xc) - r.edi);
    // the share of the difference he takes on
    const by = [[0x006c72c7, 0x00adb658], [0x006c72d1, 0x00c02130], [0x006c72e2, 0x00beea74], [0x006c72f3, 0x00c0212c], [0x006c7304, 0x00c02128], [0x006c7315, 0x00adb630],
      [0x006c7323, 0x00bfe05c], [0x006c7331, 0x00c02124], [0x006c733f, 0x00bfe05c], [0x006c734d, 0x00adb630], [0x006c735b, 0x00c02128], [0x006c7369, 0x00c0212c],
      [0x006c7377, 0x00beea74], [0x006c7385, 0x00c02130]].map(([a, f]) => [i16(imm(a, 2)), f]).find(x => d >= x[0]) || [-0x8000, 0x00adb658];
    h('72bf:' + by[0]);                                                 // 0x1f40, 0xfa0, 0xbb8, below -0x7d0: untested
    F.w(0x14, d);
    let n = r.edi = u32(c.ftol(0x006c73a9, d * f32(m, by[1])));
    const fee = F.i(0x1c);
    if (fee !== 0) {
      h('73b5');
      const q = div(fee, 10000000);
      F.w(0x1c, i16(n));
      n = r.edi = u32(n + c.ftol(0x006c73e0, q * i16(n)));
    }
    const g = i16(n);
    F.w(0x1c, g);
    a = r.ebp = u32(a + n);
    b = r.ebx = u32(b + c.ftol(0x006c73fc, g * f32(m, 0x00adb630)));
    const man = m.u32(u32(club + 0x30));
    if (man !== 0) {
      const w = m.i16(u32(man + 0x60));
      F.w(0x1c, w);
      F.w(0x28, F.r(0x28) + c.ftol(0x006c7422, w * f32(m, 0x00bfddf8) * g));
    }
    c.X(pl(), 0x184, a);
    c.X(pl(), 0x18c, b);
    c.X(pl(), 0x188, F.r(0x28));
    let v = r.edi = F.r(0xc);
    c.A(0x007545a0, c.under([v], () => team(club)), v);
    r.ebx = from;
    let w = F.r(0x10);
    if (from !== 0 && team(from) !== 0) {
      r.ebp = w;
      c.A(0x007545a0, c.under([w], () => team(from)), w);
    }
    r.ebp = w;
    if (i16(v) > 0x2710) { h('74aa'); v = 0x2710; } else if (i16(v) < 1) { h('74b7'); v = 1; }    // untested
    if (i16(w) > 0x2710) { h('74c3'); w = 0x2710; } else if (i16(w) < 1) { h('74d2'); w = 1; }    // untested
    r.edi = v;
    const mv = () => vb(m, pl(), 4);
    let more, glad = null;
    if (from !== 0) {
      more = Math.max(0, i16(v) - i16(w));
      r.edi = club;
      r.ebp = more;
      const nat = cl => c.A(0x0074d2f0, cl);
      if (nat(club) !== 0 && nat(from) !== 0) {
        const x = nat(club);
        if (c.a(0x0075bb10, c.under([x], () => nat(from)), x) !== 0 && c.X(who, 0x60) !== 0 && c.a(0x00723610, who, club, 1, 1) !== 0) {
          h('7557');
          const p = r.edi = pl();
          r.ebx = m.u32(vb(m, p, 4));
          const y = c.under([1], () => c.A(0x0053e400, nat(club)));
          const z = c.x(vb(m, p, 4), 0x1c, y, 1);
          r.ebx = lo(r.ebx, z);
          const u = c.x(mv(), 0x160);
          glad = i8(((z - 0xa) << 1) - u);
          r.ebx = lo(r.ebx, glad);
        }
      }
    } else {
      more = r.ebp = i16(v);
      if (more - i16(c.X(pl(), 0x10)) < 0) { h('75ec'); more = 0; }     // untested
      else more = more - c.X(pl(), 0x10) | 0;
      r.ebp = u32(more);
    }
    if (glad === null) {
      h('75ee');
      glad = i8(c.x(mv(), 0x160) + 0xa);
      r.ebx = lo(r.ebx, glad);
    }
    let x = c.x(mv(), 0x170);
    more = i16(more);
    const step = [[0x1b58, 1], [0x1388, 2], [0xbb8, 3], [0x7d0, 4], [0x3e8, 5]].find(k => more >= k[0]);
    h('75c7:' + (step ? step[1] : 6));                                  // 1, 2, 4: untested
    x = i8(x + (step ? step[1] : 6));
    if (x > 0x14) { h('7652'); x = 0x14; }                              // untested
    glad = i8(glad + x - 0x14);
    r.ebx = lo(r.ebx, glad);
    r.ebp = (R.regs || {}).ebp;
    c.esp = S;
    if (glad < -0x50) { h('765e'); F.b(0x20, 0xb0); }                   // untested
    else F.b(0x20, glad > 0x50 ? 0x50 : glad);
    const e = F.r(0x20);
    return c.A(0x0076a980, c.under([e], pl), e);
  });
  // 007545a0 (thiscall on a team; a word; ret 4): the standing (0074f210) of
  // its clubs 0 and 2
  def(0x007545a0, 1, 'u32', (R, t, v) => {
    const E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, E - 8, r);
    const a = c.A(0x00752b10, t, 0);
    r.edi = u32(v);
    if (a !== 0) c.A(0x0074f210, a, v);
    const b = c.A(0x00752b10, t, 2);
    if (b !== 0) { h('45c8'); c.A(0x0074f210, b, v); }                  // untested
    return r.eax;
  });
  def(0x0074f210, 1, 'u32', (R, t, v) => {
    R.m.w16(u32(u32(t) + 0x48), v);
    return lo16(eaxIn(R), v);
  });

  // 006abc30 (thiscall on the transfer records; a person, a team, two
  // figures; ret 0x10): the most in a season (+0x2e8, +0x2f0)
  def(0x006abc30, 4, 'u32', (R, t, who, team, a, b) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); team = u32(team);
    save(R, E, 'ebx');
    const r = regs(R, { ebx: t }), c = caller(R, E - 4, r);
    if (c.A(PART, null, m.u8(0x00d0d309)) === 0) no(0x006abc47);
    save(R, E - 4, 'ebp', 'edi');
    r.ebp = who; r.edi = team;
    if (who === 0 || team === 0) no(0x006abd18);
    save(R, E - 0xc, 'esi');
    c.esp = E - 0x10;
    const x = r.esi = c.A(0x006aaed0, t, team, 1);
    if (x === 0) no(0x006abc88);
    const most = (k, at_, v, stop) => {
      if (c.a(0x006aa440, t, k, team, 1) === 0) return;
      const n = m.i16(u32(x + at_));
      r.eax = lo16(r.eax, n);
      if (n === -1 || i16(v) > n) {
        // a record: the figure and whose it is
        h(stop.toString(16));
        m.w16(u32(x + at_), v);
        m.w32(u32(x + at_ + 4), m.u32(u32(who + 8)));
      }
    };
    most(0x17, 0x2e8, a, 0x006abcc8);
    most(0x18, 0x2f0, b, 0x006abcff);
    return lo(r.eax, 1);
  });
  // 006aa440 (stdcall; a record's number, a team, a byte; ret 0xc): al = 1
  // when the team's club may hold it
  def(0x006aa440, 3, 'u32', (R, _, k, team, f) => {
    const m = R.m, E = R.sp;
    team = u32(team);
    const c = caller(R, E, regs(R, {}));
    const man = m.i8(u32(team + 0x60)) > 0 ? c.X(u32(team + 0x58), 0x24, 0) : 0;
    k = i8(k);
    let ok = 1;
    if (k >= 1 && k <= 0x20) {
      const way = [0x1, 0x2, 0x6, 0x8, 0xb, 0x11, 0x17, 0x18].includes(k) ? 0 : [0x1c, 0x1d, 0x1e, 0x1f].includes(k) ? 2 : k === 0x1b ? 1 : k === 0x20 ? 3 : 4, first = m.u8(u32(man + 0x24)) === 1;
      h('a46f:' + way);                                                 // 1, 2, 3: untested; 0 for a first club too
      if (way === 0) ok = first ? 0 : 1;
      else if (way === 1) ok = first ? 1 : 0;
      else if (way === 2) ok = first ? 0 : 1;
      else if (way === 3) ok = (f & 0xff) === 1 || first ? 0 : 1;
    }
    return lo(man, ok);
  });

  // 006b7b10 (stdcall; a national player, his club, a byte; ret 0xc): what
  // the national squad's place is worth to him, 1 .. 3
  def(0x006b7b10, 3, 'u32', (R, _, nat, club, f) => {
    const m = R.m, E = R.sp;
    nat = u32(nat);
    const done = seh(R, E, 0x00a6c668);
    try {
      save(R, E - 0x18, 'esi');
      if (u32(f) !== 0) no(0x006b7b35);
      save(R, E - 0x1c, 'edi');
      const r = regs(R, { edi: nat }), c = caller(R, E - 0x20, r);
      if (i8(c.x(nat, 0x84)) >= 0xf) { h('7c0b'); return 3; }
      const own = vb(m, nat, 4), tm = c.X(own, 0x98);
      if (tm === 0) { h('7c71'); return 2; }                            // untested
      const man = r.esi = m.i8(u32(tm + 0x60)) > 0 ? c.X(u32(tm + 0x58), 0x24, 0) : 0;
      if (man === c.X(own, 0x90)) return 1;
      h('7c71');                                                        // untested
      return 2;
    } finally { done(); }
  });

  // 006c7790 (thiscall; a person, a contract offer; ret 8): a trial or a
  // first contract kept in the list +0x490 with the day it ends
  // (weeks: +0x5c times 0x34, the low byte)
  const NONE32 = 0xffffffff;
  def(0x006c7790, 2, 'u32', (R, t, who, o) => {
    const m = R.m, E = R.sp, DAY = 0x00d54f98;
    t = u32(t); who = u32(who); o = u32(o);
    const done = seh(R, E, 0x00a6d8a8);
    try {
      save(R, E - 0x18, 'ebx', 'edi');
      const S = u32(E - 0x20), r = regs(R, {}), c = caller(R, S, r);
      m.w32(u32(S + 8), t);
      const x = r.edi = c.A(NEW, null, 0x20);
      r.ebx = 0;
      if (x === 0) no(0x006c77f4);
      const d = u32(x + 8);
      m.w32(d, DATE_VT); m.w16(u32(x + 0xe), 0x76c); m.w16(u32(x + 0xc), 0);
      save(R, S, 'esi');
      c.esp = u32(S - 4);
      r.esi = d;
      m.w32(u32(x + 0x1c), 0); m.w32(u32(x + 0x18), 0); m.w8(u32(x + 0x14), 0);
      m.w32(x, m.u32(u32(who + 8)));
      m.w32(u32(x + 0x10), o === 0 ? NONE32 : m.u32(u32(o + 0x58)));
      const n = o === 0 ? 2 : m.u8(u32(o + 0x5c));
      m.w8(u32(x + 4), n);
      const put = p => { m.w16(u32(d + 6), m.u16(u32(p + 6))); m.w16(u32(d + 4), m.u16(u32(p + 4))); };
      if (o === 0) {
        // without an offer: two years' trial from a day of the first season
        h('7849');
        const D = u32(S + 0xc), at = u32(E - 4);
        m.w32(D, DATE_VT);
        c.A(0x009773e0, D, 0x14, 5, 0x7d3, 0);
        m.w32(at, 0);
        const q = c.A(0x009761a0, D, ((n * 0x34) & 0xff) * 7);
        m.w16(u32(d + 6), m.u16(u32(q + 6)));
        const v = m.u16(u32(q + 4));
        m.w32(at, NONE32); m.w32(D, DATE_VT);
        m.w16(u32(d + 4), v);
      } else put(c.A(0x009761a0, DAY, ((n * 0x34) & 0xff) * 7));
      if (n === 1) { h('78a6'); put(c.A(0x009762d0, d, 2)); }
      const l = u32(t + 0x490);
      r.esi = l;
      c.X(l, 4, x);
      const a = m.u32(u32(l + 4)), k = m.i32(u32(l + 8));
      if (a !== 0) {
        r.esi = k;
        if (k >= 2) { h('78e4'); c.A(0x00a4010e, null, a, k, 4, 0x006c3130); }
      }
      return x;
    } finally { done(); }
  });

  // 006cde40 (thiscall; an offer; ret 4): a contract agreed before he comes
  // (kind 6): the fees, his history, his squad place, a trial's end
  def(0x006cde40, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14), F = frame(m, S);
    t = u32(t); o = u32(o);
    save(R, E - 4, 'ebx', 'ebp', 'esi', 'edi');
    const who = m.u32(u32(o + 4)), club = m.u32(u32(o + 8));
    const r = regs(R, { edi: o, esi: who, ebp: club }), c = caller(R, S, r);
    F.w(0x10, t);
    const deal = r.ebx = c.X(who, 0xc8, club, 0);
    if (deal === 0) { h('dfb9'); return r.eax; }                        // untested
    c.A(0x006c19c0, t, deal);
    c.A(0x006cdb60, t, o);
    const k = () => m.u32(u32(deal + 4));
    m.w16(u32(k() + 0x1a), m.u16(YEAR)); m.w16(u32(k() + 0x18), m.u16(NOW));
    c.A(0x00763e70, k(), 4);
    const x = k();
    c.A(0x0075ef70, c.under([x], () => c.A(0x00722030, who)), x);
    m.w32(u32(deal + 4), 0);
    const loan = r.ebx = c.X(who, 0xdc);
    if (loan !== 0 && c.x(loan, 0x1c) === 0) { h('ded8'); m.w8(u32(loan + 0x3c), m.u8(u32(loan + 0x3c)) | 1); }
    const type = () => m.u8(u32(o + 0x18));
    if (m.u8(u32(o + 0x54)) !== 0) {
      h('dee7');
      const hist = r.ebx = c.A(0x007caf90, null);
      const sq = c.A(PART, null, m.u8(0x00d0d31f));
      F.w(0x18, sq);                         // (the argument's slot)
      const is4 = lo(c.under([0], () => c.X(o, KIND)), (r.eax & 0xff) === 4 ? 1 : 0);
      const is3 = lo(c.under([0, 1, is4, 0], () => c.X(o, KIND)), (r.eax & 0xff) === 3 ? 1 : 0);
      const tm = c.under([0xffffffff, 0, is3, 0, 1, is4, 0], () => c.A(0x0074d2e0, club));
      c.A(0x007cda50, hist, who, tm, 0xffffffff, 0, is3, 0, 1, is4, 0);
      c.X(m.u32(u32(club + 0x1c)), 0x2c, who, type(), club, 0, 0xffffffff, 1);
      if (c.A(0x007220f0, who) !== 0) {
        h('df58');
        const n = c.under([club], () => c.A(0x007220f0, who));
        c.A(0x006b8db0, F.r(0x18), n, club);
      }
    } else {
      h('df7d');
      const cl = c.X(who, 0x90);
      r.ebx = cl;
      const tm = r.ebp = m.u32(u32(club + 0x1c));
      c.X(tm, 0x2c, who, type(), 0, 0, 0xffffffff, 0);
      c.X(who, 0x1e4, cl);
    }
    return c.A(0x006c7790, t, who, o);
  });

  // ---- a team and its players -------------------------------------------------------

  // 00758cc0 (thiscall on a team; a person, his kind of contract, the club
  // or 0: found, the contract itself ends, one more; ret 0x14; al): he is
  // taken out of the club's lists (+0x4c the manager, +0x50, +0x5c, +0x6c)
  // and the team's (+0xb8, +0xc4), and his contract with it ends
  def(0x00758cc0, 5, 'u32', (R, t, who, kind, club, a4) => {
    const m = R.m, E = R.sp, S = u32(E - 0x18), F = frame(m, S);
    t = u32(t); who = u32(who); kind = u32(kind); club = u32(club);
    save(R, E - 8, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { esi: who, ebp: t }), c = caller(R, S, r);
    F.w(0x10, t);
    const fail = () => lo(r.eax, 0), one = u32(t + 0x58);
    const first = x => c.A(0x0074f5b0, x, 1);
    if (club === 0) {
      if (c.X(who, 0x90) !== 0 && m.u32(u32(c.X(who, 0x90) + 0x1c)) === t) { h('8cfe'); club = c.X(who, 0x90); F.w(0x24, club); } else {
        h('8d9c');                                                      // untested
        club = c.A(0x00752ef0, t, c.under([1], () => c.A(0x007220f0, who)), 1);
        F.w(0x24, club);
        if (club === 0) {
          const e = r.edi = c.X(one, 0x24, 0);
          if (first(e) !== 0) {
            const x = r.ebx = first(e);
            if (x === c.A(0x007220b0, who)) m.w32(u32(e + 0x4c), 0);
          }
          return fail();
        }
      }
    }
    r.ebx = kind;
    // one of the lists whose count is a byte: he is looked for by number
    // (the count is in the slot of the first argument) and taken out
    const I = u32(S + 0x1c);
    const out = (own, l, flip) => {
      const N = u32(own + l + 8);
      l = u32(own + l);
      m.w8(I, 0);
      if (m.i8(N) <= 0) return;
      if (flip) r.edi = l; else r.ebp = l;
      for (;;) {
        const k = m.u32(I);
        r[flip ? 'ebp' : 'ebx'] = k;
        const x = vb(m, c.X(l, 0x24, k), 4);
        let same;
        if (flip) { const a = r.ebx = c.X(x, 8); same = a === c.X(who, 8); } else {
          r.edi = x;
          const a = c.X(who, 8);
          F.w(0x14, a);
          same = c.X(x, 8) === a;
        }
        if (same) { c.X(l, 0x10, k, 1, 0); break; }
        const n = i8((flip ? m.u8(I) : k) + 1);
        m.w8(I, n);
        h('8d8e');
        if (n >= m.i8(N)) break;
      }
      r.ebp = t; r.ebx = kind;
    };
    if (c.a(0x00722550, null, kind) !== 0) { h('8d1d'); m.w32(u32(t + 0xb4), 0); }   // untested
    if (c.a(0x00722560, null, kind, 1) !== 0) { h('8d3a'); out(t, 0xb8); }           // untested
    if (c.a(0x007225c0, null, kind) !== 0) {
      h('8e1d');                                                        // untested
      let x = m.u32(u32(club + 0x4c));
      if (x !== 0) x = vb(m, x, 4);
      if (x === who) m.w32(u32(club + 0x4c), 0);
      else if (m.i8(u32(t + 0x60)) > 0) {
        r.edi = one;
        if (c.X(one, 0x24, 0) !== 0) m.w32(u32(c.X(one, 0x24, 0) + 0x4c), 0);
      }
      if (c.x(who, 0x140) !== 0) no(0x00758e82);
    }
    if (c.a(0x00722620, null, kind) !== 0 || c.a(0x00722600, null, kind) !== 0) { h('8ea3'); out(club, 0x6c); }
    if (c.a(0x00722640, null, kind) !== 0) { h('8f1e'); out(t, 0xc4, true); }        // untested
    if (c.a(0x00722650, null, kind) !== 0) { h('8f96'); out(club, 0x50); }
    if (c.a(0x00722520, null, kind) !== 0) {
      let i = m.u16(u32(club + 0x64)) - 1;
      r.edi = u32(i) & 0xffff;
      if (i16(i) > -1) {
        const l = r.ebx = u32(club + 0x5c);
        for (; i16(i) > -1; i--) {
          r.edi = u32(i);
          const x = r.ebp = vb(m, c.X(l, 0x24, i), 4);
          const id = c.X(who, 8);
          F.w(0x1c, id);
          if (c.X(x, 8) === id) { h('9066'); c.X(l, 0x10, i, 1, 0); break; }
        }
        r.ebp = t; r.ebx = kind;
      }
    }
    if (c.X(who, 0x90) === club) {
      if (c.x(who, 0x9c) !== (kind & 0xff)) {
        h('909e');                                                      // untested
        const K = u32(S + 0x20);
        m.w8(K, c.x(who, 0x9c));
        if (c.a(0x007226d0, null, K, kind) !== 0) { c.X(who, 0x1e8, m.u32(K)); F.b(0x28, 0); } else c.X(who, 0x1e4, 0);
      } else c.X(who, 0x1e4, 0);
      if (c.A(0x00753030, t) !== 0 && c.x(vb(m, c.A(0x00753030, t), 4), 0x140) !== 0) {
        h('910e');                                                      // untested
        if (F.g(0x2c) !== 0 && c.A(0x00722050, who) !== 0) c.A(0x0076e430, c.A(0x00722050, who));
      }
    }
    const loan = r.edi = c.X(who, 0xe4, club);
    if (loan !== 0 && c.x(loan, 0x18) !== (kind & 0xff)) {
      h('914f');                                                        // untested
      const K = u32(S + 0x2c);
      m.w8(K, c.x(loan, 0x18));
      if (c.a(0x007226d0, null, K, kind) !== 0) return lo(c.X(loan, 0x64, m.u32(K)), 1);
    }
    if (F.g(0x28) === 0) return lo(r.eax, 1);
    const pl = () => c.A(0x00722030, who);
    if (loan === 0) {
      h('92c9');                                                        // untested
      if (pl() === 0) return fail();
      F.b(0x28, c.x(vb(m, pl(), 4), 0xc4, club));
      if (F.g(0x28) === 0xff) return fail();
      const k = F.r(0x28);
      return lo(c.A(0x007616d0, c.under([k], pl), k), 1);
    }
    if (c.x(loan, 0x1c) !== 1 && c.x(loan, 0x1c) !== 2) { h('91ae'); c.X(who, 0x12c, DATE); }
    if (m.u32(u32(t + 0xd8)) !== 0) {
      const x = r.ebx = vb(m, m.u32(u32(t + 0xd8)), 4);
      const id = c.X(who, 8);
      F.w(0x28, id);
      if (c.X(x, 8) === id) { h('91eb'); m.w32(u32(t + 0xd8), 0); }     // untested
    }
    c.X(who, 0xec, loan);
    if (pl() !== 0 && c.A(0x00761720, c.under([0], pl), 0) !== 0) {
      h('921f');
      c.A(0x0079a830, c.A(0x00761720, c.under([0], pl), 0));
    }
    c.A(0x00756570, t, who);
    let i = u32(m.u16(u32(club + 0x64)) - 1) & 0xffff;
    r.edi = i;
    const l = r.ebx = u32(club + 0x5c);
    for (; i16(i) > -1; i = (i - 1) & 0xffff) {
      r.edi = i;
      const x = r.ebp = vb(m, c.X(l, 0x24, i), 4);
      const id = c.X(who, 8);
      F.w(0x28, id);
      if (c.X(x, 8) === id) no(0x007592a0);                             // (still there: an error told)
      h('928d');
    }
    return lo(r.eax, 1);
  });
  // 0075ef70 (thiscall on a contract holder; a contract; ret 4): slot 4 of its
  // list +0x48 (jumped to)
  def(0x0075ef70, 1, 'u32', (R, t, x) => V(R, R.sp, regs(R, {}), u32(u32(t) + 0x48), 4, x));
  // 0075f790 (thiscall on the virtual base; a loan; ret 4): taken out of the
  // list at -0x6c
  def(0x0075f790, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp, I = u32(E - 4), l = u32(u32(t) - 0x6c);
    m.w32(I, t);
    save(R, E - 4, 'ebx', 'ebp');
    m.w8(I, 0);
    const r = regs(R, { ebp: u32(t), esi: l }), c = caller(R, E - 0x14, r);
    r.ebx = lo(r.ebx || 0, 0);
    if (m.i8(u32(l + 8)) <= 0) return lo(r.eax, 0);
    save(R, E - 0xc, 'esi', 'edi');
    for (let i = 0; i < m.i8(u32(l + 8)); m.w8(I, ++i), r.ebx = lo(r.ebx, i)) {
      const k = r.edi = m.u32(I);
      if (c.X(l, 0x24, k) === u32(x)) return c.X(l, 0x10, k, 1, 1);
      h('f7b9');                                                        // untested
    }
    return r.eax;
  });
  // 007602c0 (thiscall on the virtual base): a squad number of his new club's
  // nation (slot 0x1c) kept at -0x3c
  def(0x007602c0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, E - 4, r);
    const p = u32(t - 0xb0), x = u32(p + m.u32(u32(m.u32(p) + 4)));
    const nat = () => c.A(0x0074d2f0, c.X(x, 0x90));
    if (c.X(x, 0x90) !== 0 && nat() !== 0) {
      const n = nat();
      if (m.u8(u32(n + 0x9c)) > 0) {
        const e = c.X(u32(n + 0x94), 0x24, 0);
        if (e !== 0) { h('034f'); m.w8(u32(t - 0x3c), c.X(x, 0x1c, e, 0)); return r.eax; }
      }
    }
    h('036c');                                                          // untested
    m.w8(u32(t - 0x3c), 0);
    return r.eax;
  });
  // 0075f330 (thiscall on a player; a team; ret 4): what the loans in and out
  // (slots 0xe0, 0xdc) add to the team's wages
  def(0x0075f330, 1, 'u32', (R, t, team) => {
    const m = R.m, E = R.sp;
    t = u32(t); team = u32(team);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t, edi: 0 }), c = caller(R, E - 0xc, r), p = vb(m, t, 4);
    const a = c.X(p, 0xe0);
    r.ebx = team;
    let n = 0;
    if (a !== 0) { n = m.i32(u32(a + 0x10)); if (m.u32(u32(a + 8)) !== team) n = -n | 0; h('f353'); }
    r.edi = u32(n);
    const b = c.X(p, 0xdc);
    if (b !== 0 && m.u32(u32(b + 8)) === team) { h('f37a'); n = n + m.i32(u32(b + 0x10)) | 0; }
    return u32(n);
  });
  // 0077d850 (thiscall on a club's finances): the sum of that (+0x74) over the
  // players of its clubs
  def(0x0077d850, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, I = u32(E - 4);
    t = u32(t);
    m.w32(I, t);
    save(R, E - 4, 'ebp');
    const r = regs(R, { ebp: t }), c = caller(R, E - 8, r);
    const team = () => m.u32(u32(t + 8));
    const T = u32(t + 0x74);
    if (i16(c.A(0x00752b60, team(), 1)) === 0) {
      h('d863');                                                        // untested
      m.w32(T, 0); m.w32(u32(t + 0x78), 0);
      return 0x3e8;
    }
    save(R, E - 8, 'ebx');
    m.w32(T, 0);
    let i = i8(m.u8(u32(team() + 0x60)) - 1);
    r.ebx = lo(r.ebx || 0, i);
    m.w8(I, i);
    if (i > -1) {
      save(R, E - 0xc, 'esi', 'edi');
      c.esp = E - 0x14;
      for (; i > -1; m.w8(I, --i), r.ebx = lo(r.ebx, i)) {
        const cl = i < m.i8(u32(team() + 0x60)) ? c.X(u32(team() + 0x58), 0x24, m.u32(I)) : 0;
        const l = u32(cl + 0x5c);
        for (let k = m.u16(u32(cl + 0x64)) - 1; i16(k) > -1; k--) {
          r.esi = u32(k); r.edi = l;
          const e = c.X(l, 0x24, k);
          if (e === 0) continue;
          const p = c.A(0x00722050, vb(m, e, 4));
          if (p === 0) continue;
          const v = c.A(0x0075f330, u32(p + 4 + m.u32(u32(m.u32(u32(p + 4)) + 8))), team());
          m.w32(T, m.u32(T) + v);
        }
      }
    }
    return m.u32(T);
  });
  // 00679590 (stdcall; a person, a club; ret 8): al = 1 when he is too good
  // for the club, no player, or it has nobody at +0x20
  def(0x00679590, 2, 'u32', (R, _, who, club) => {
    const m = R.m, E = R.sp, V0 = u32(E + 4);
    who = u32(who); club = u32(club);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: who }), c = caller(R, E - 8, r);
    if (who === 0) { h('95f2'); return lo(r.eax, 0); }                  // untested
    r.esi = club;
    if (club === 0 || m.u32(u32(club + 0x20)) !== 0) { h('95f2'); return lo(r.eax, 0); }          // untested
    if (c.A(0x00722050, who) === 0) { h('95eb'); return lo(r.eax, 1); }      // untested
    const p = c.A(0x00722050, who), w = m.i16(u32(club + 0x48));
    r.esi = lo16(club, w);
    const v = i16(c.X(p, 0x10));
    m.w32(V0, v);
    m.w32(V0, w);
    const less = w * f64(m, 0x00beda10) < v;
    if (!less) h('95f2:enough');
    return lo(r.eax, less ? 1 : 0);
  });

  // ---- small ones -------------------------------------------------------------------

  // 0076bbc0 (thiscall on a national player; a club, a byte; ret 8): the mark
  // 0076bc30 leaves, read (007627f0: at most -1 becomes positive)
  def(0x0076bbc0, 2, 'u32', (R, t, club, f) => {
    const m = R.m, E = R.sp, I = u32(E - 4);
    t = u32(t); club = u32(club);
    m.w32(I, t);
    save(R, E - 4, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, E - 0x10, r);
    r.ebx = lo(r.ebx || 0, 0);
    const x = u32(t + m.u32(u32(m.u32(u32(t + 4)) + 8)));
    m.w8(I, 0);
    for (let i = 0; i < m.i8(u32(x + 0x54)); m.w8(I, ++i), r.ebx = lo(r.ebx, i)) {
      r.edi = club;
      const e = c.X(u32(x + 0x4c), 0x24, m.u32(I));
      if (e !== 0 && club !== 0 && m.u32(u32(e + 8)) === m.u32(u32(club + 0x1c))) return c.A(0x007627f0, e, f);
      h('bbfe');
    }
    return no(0x0076bc14);
  });
  def(0x007627f0, 1, 'u32', (R, t, f) => {
    const v = R.m.i8(u32(u32(t) + 0x31));
    if ((f & 0xff) !== 0) { h('27f8'); return lo(f, v); }               // untested
    if (v < -1) { h('2807'); return u32(-2 - v); }                      // untested
    return lo(f, v);
  });
  // 007680e0 (thiscall on a player; a byte; ret 4): his totals (+0x40), made
  // when the byte says so
  def(0x007680e0, 1, 'u32', (R, t, make) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a76a1b);
    try {
      save(R, E - 0xc, 'esi');
      const x = m.u32(u32(t + 0x40));
      if (x === 0 && (make & 0xff) !== 0) {
        h('8107');
        const c = caller(R, u32(E - 0x10), regs(R, { esi: t })), p = c.A(NEW, null, 0x10);
        m.w32(u32(E + 4), p);
        m.w32(u32(E - 4), 0);
        m.w32(u32(t + 0x40), p === 0 ? 0 : c.A(0x007a5a00, p));
        return m.u32(u32(t + 0x40));
      }
      return x;
    } finally { done(); }
  });
  // 0076a3e0 (thiscall on a player; two, a place or 0; ret 0xc): 0079ac50 of
  // what he has at +0x84 (jumped to)
  def(0x0076a3e0, 3, 'u32', (R, t, a, b, out) => {
    const m = R.m;
    t = u32(t); out = u32(out);
    if (out !== 0) m.w32(out, 0);
    const x = m.u32(u32(t + m.u32(u32(m.u32(u32(t + 4)) + 8)) + 0x84));
    if (x === 0) { h('a3ff'); return lo(out, 0); }
    return C(R, R.sp, regs(R, { eax: out }), 0x0079ac50, x, a, b, out);
  });
  // 0076d4c0, 0076d530, 0076d5d0, 0076d620 (thiscall): one of his figures
  // (slot 0x18)
  for (const [a, k] of [[0x0076d4c0, 0xc], [0x0076d530, 0x17], [0x0076d5d0, 0x1f], [0x0076d620, 0x21]]) {
    def(a, 0, 'u32', (R, t) => V(R, u32(R.sp - 8), regs(R, {}), t, 0x18, k));
  }
  // 0076d790 (thiscall): the byte +0x44 at 0
  def(0x0076d790, 0, 'u32', (R, t) => { R.m.w8(u32(u32(t) + 0x44), 0); return eaxIn(R); });
  // 00787ae0 (thiscall): 1 for the kinds 0x19 to 0x1d
  def(0x00787ae0, 0, 'u32', (R, t) => { const k = R.m.u8(t); if (k >= 0x19 && k <= 0x1d) { h('7af9'); return 1; } return 0; });
  // 007fd120 (cdecl; a competition's number): its rules, 0 without any
  def(0x007fd120, 1, 'u32', (R, _, k) => {
    if (i8(k) >= R.m.i8(0x00d55710)) { h('d13b'); return 0; }           // untested
    return caller(R, R.sp, regs(R, {})).X(0x00d55708, 0x24, k);
  });
  // 00713d60 (thiscall on an offer): what the clauses add: +0x60, +0x68, +0x70
  // times +0x74, +0x78, each when its count is more than 0
  def(0x00713d60, 0, 'u32', (R, t) => {
    const m = R.m;
    let n = 0;
    t = u32(t);
    for (const [k, v] of [[0x64, 0x60], [0x6c, 0x68], [0x74, 0x70], [0x7c, 0x78]]) {
      const a = m.i8(u32(t + k)), b = m.i32(u32(t + v));
      if (a > 0 && b > 0) { h('3d:' + v.toString(16)); n = n + (v === 0x70 ? Math.imul(a, b) : b) | 0; }       // only 78 tested
    }
    return u32(n);
  });

  // ---- the message of a done deal ---------------------------------------------------

  // 0064c2e0 (thiscall): its end; 0064c1f0: that of the clubs' message
  const endMsg = (R, t, vt, vt4, list, dates) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    m.w32(t, vt);
    m.w32(u32(t + 4), vt4);
    const a = m.u32(u32(t + list + 4));
    m.w32(u32(t + list), 0x00ab6028);
    if (a !== 0) {
      h('c305');                                                        // untested
      caller(R, E - 4, regs(R, { esi: t })).A(FREE, null, a);
      m.w32(u32(t + list + 4), 0);
    }
    m.w8(u32(t + list + 8), 0);
    if (dates) m.w32(u32(t + dates), DATE_VT);
    m.w32(u32(t + 4), 0x00ab5e90);
    m.w32(u32(t + 0xc), DATE_VT);
    m.w32(u32(t + 4), 0x00ab5e84);
    m.w32(t, 0x00ab534c);
    return dates ? DATE_VT : a;
  };
  def(0x0064c2e0, 0, 'u32', (R, t) => endMsg(R, t, 0x00bfb334, 0x00bfb324, 0x3c, 0));
  def(0x0064c1f0, 0, 'u32', (R, t) => endMsg(R, t, 0x00bfb2bc, 0x00bfb2ac, 0x5c, 0x54));

  // the players in exchange put into a message's list; each written to a
  // stream (0072c4d0): none in the recorded steps
  const swaps = (R, c, r, o, l, I) => {
    r.ebx = lo(r.ebx, 0);
    R.m.w8(I, 0);
    if (i8(c.x(o, COUNT)) <= 0) return;
    h('7de6');                                                          // untested
    const b0 = r.ebp, e0 = c.esp;
    save(R, e0, 'ebp');
    c.esp = u32(e0 - 4);
    r.ebp = l;
    let i = 0;
    do {
      c.X(l, 4, R.m.u32(c.X(o, ITEM, R.m.u32(I))));
      r.ebx = lo(r.ebx, ++i);
      R.m.w8(I, i);
    } while (i8(i) < i8(c.x(o, COUNT)));
    r.ebp = b0;
    c.esp = e0;
  };

  // 00587cd0 (thiscall on the message; an offer; ret 4): the message of the
  // deal filled in
  def(0x00587cd0, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E - 8, 'ebx', 'esi', 'edi');
    const r = regs(R, { edi: o, esi: t, ebx: 0 }), c = caller(R, E - 0x14, r);
    const w = (k, v) => m.w32(u32(t + k), v), b = (k, v) => m.w8(u32(t + k), v);
    const who = m.u32(u32(o + 4));
    w(0x20, who);
    w(0x24, m.u32(u32(o + 8)));
    w(0x2c, c.X(o, 0x30, 0, 0));
    const kind = c.x(o, KIND);
    b(0x30, kind);
    b(0x70, m.u8(u32(o + 0x18)));
    b(0x71, m.u8(u32(o + 0x3c)) !== 0 ? 1 : 0);
    w(0x74, c.X(o, 0x94));
    const from = c.A(0x00719ff0, o);
    w(0x28, from);
    b(0x78, 0);
    if (kind === 1 && from !== 0 && i8(c.X(who, 0x28, 0)) > 0x11) {
      const his = c.X(who, 0xe4, from);
      if (his !== 0) {
        // how long his contract still runs
        const left = i16(c.A(0x00762880, his, 0x00d54f98, 0));
        h('7d53:' + (left < 0x16d ? 1 : left < 0x1f4 ? 2 : 0));
        if (left < 0x16d) b(0x78, 1); else if (left < 0x1f4) b(0x78, 2);
      }
    }
    b(0x79, kind === 6 ? (m.u8(u32(o + 0x54)) !== 0 ? 2 : 1) : 0);
    if (kind === 3 || kind === 4) h('7d8f');                            // untested
    m.w16(u32(t + 0x32), kind === 3 ? m.u16(u32(o + 0x54)) : kind === 4 ? m.i8(u32(o + 0x54)) : 0);
    w(0x34, 0);
    if (kind === 5) { h('7db0'); w(0x34, c.A(0x00522d20, o)); }         // untested
    w(0x38, 0);
    if (kind === 8) { h('7dc5'); w(0x38, m.u32(u32(o + 0x54))); w(0x34, m.i8(u32(o + 0x58))); }   // untested
    swaps(R, c, r, o, u32(t + 0x3c), u32(E + 4));
    b(0x48, c.x(o, 0x90));
    if (c.A(0x007220f0, who) !== 0) {
      h('7e32');
      c.A(0x0042f0d0, u32(t + 0x50), who);
      const nat = c.A(0x007220f0, who), D = u32(E - 8);
      const d = c.A(0x0071edd0, c.under([D], () => c.X(nat, 0x80)), D);
      m.w16(u32(t + 0x6c), m.u16(u32(d + 4)));
    }
    return r.eax;
  });

  // 005885d0, 00584040 (thiscall on the messages; a stream; ret 4): written;
  // al = 1 when all went well
  const DB = 0x00d54ec8;
  const writer = (R, t, st, body) => {
    const m = R.m, E = R.sp;
    t = u32(t); st = u32(st);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: st }), c = caller(R, E - 8, r);
    const at_ = k => u32(t + k);
    const w = {
      who: k => c.a(0x0072c4d0, DB, m.u32(at_(k)), st, 0) !== 0,
      club: k => c.a(0x007388a0, DB, m.u32(at_(k)), st, 0, 0) !== 0,
      u32: k => c.a(0x00974440, st, m.u32(at_(k))) !== 0,
      u16: k => c.a(0x00974410, st, m.u16(at_(k))) !== 0,
      u8: k => c.a(0x00974400, st, m.u8(at_(k))) !== 0,
    };
    const ok = body(w, c, r, at_);
    if (!ok) h('writer:fails');                                         // untested
    return lo(r.eax, ok ? 1 : 0);
  };
  def(0x005885d0, 1, 'u32', (R, t, st) => writer(R, t, st, (w, c, r, k) => {
    const m = R.m, E = R.sp, I = u32(E + 4);
    if (!(w.who(0x20) && w.club(0x24) && w.club(0x28) && w.u32(0x2c) && w.u8(0x30) && w.u16(0x32) && w.u32(0x34))) return false;
    if (c.a(0x00738360, DB, m.u32(k(0x38)), st) === 0) return false;
    m.w8(I, m.u8(k(0x44)));
    if (c.a(0x00974400, st, m.u32(I)) === 0) return false;
    save(R, E - 8, 'ebx', 'ebp');
    c.esp = E - 0x10;
    r.ebx = lo(r.ebx || 0, 0);
    m.w8(I, 0);
    for (let i = 0; i < m.i8(k(0x44)); m.w8(I, ++i), r.ebx = lo(r.ebx, i)) {
      // the players given in exchange
      h('86a4');
      const l = r.ebp = k(0x3c);
      const e = c.under([st, 0], () => c.X(l, 0x24, m.u32(I)));
      if (c.a(0x0072c4d0, DB, e, st, 0) === 0) return false;
    }
    return c.a(0x0042f090, k(0x50), st) !== 0 && c.a(0x00411d90, k(0x68), st) !== 0
      && w.u8(0x70) && w.u8(0x71) && w.u32(0x74) && w.u8(0x48) && w.u8(0x78) && w.u8(0x79);
  }));
  def(0x00584040, 1, 'u32', (R, t, st) => writer(R, t, st, (w, c, r, k) => w.who(0x20) && w.club(0x24) && w.club(0x28) && w.club(0x2c)
    && w.u32(0x30) && w.u32(0x34) && w.u32(0x38) && w.u8(0x3c) && w.u16(0x3e) && c.a(0x004b3220, k(0x40), st) !== 0
    && w.u8(0x48) && w.u32(0x4c) && w.u8(0x50) && w.u8(0x51) && c.x(k(0x54), 0xc, st) !== 0 && w.u8(0x3d)));
  // 00411d90 (thiscall; a stream; ret 4): the word +4
  def(0x00411d90, 1, 'u32', (R, t, st) => {
    const c = caller(R, R.sp, regs(R, {}));
    c.A(0x00974410, st, R.m.u16(u32(u32(t) + 4)));
    return lo(c.r.eax, 1);
  });
  // 004b3220 (thiscall; a stream; ret 4): two bytes and a dword
  def(0x004b3220, 1, 'u32', (R, t, st) => {
    const m = R.m, E = R.sp;
    t = u32(t); st = u32(st);
    save(R, E, 'esi', 'edi');
    const c = caller(R, E - 8, regs(R, { esi: t, edi: st }));
    if (c.a(0x00974400, st, m.u8(t)) !== 0 && c.a(0x00974400, st, m.u8(u32(t + 1))) !== 0
      && c.a(0x00974440, st, m.u32(u32(t + 4))) !== 0) return 1;
    no(0x004b3262);
  });
  // 00583b70 (thiscall on the clubs' message; an offer; ret 4): filled in
  def(0x00583b70, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o);
    save(R, E - 8, 'ebx', 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, E - 0x14, r);
    const w = (k, v) => m.w32(u32(t + k), v), b = (k, v) => m.w8(u32(t + k), v);
    const mgr = c.A(PART, null, m.u8(0x00d0d312)), B = u32(t + 0x51);
    r.esi = o; r.ebx = B;
    b(0x51, 0);
    w(0x20, m.u32(u32(o + 4)));
    m.w32(u32(E - 8), mgr);
    w(0x24, m.u32(u32(o + 8)));
    w(0x28, c.A(0x00719ff0, o));
    w(0x30, c.X(o, 0x30, 0, 0));
    w(0x34, m.u32(u32(o + 0x1c)));
    w(0x38, m.u32(u32(o + 0x20)));
    b(0x3c, c.x(o, KIND));
    const n = c.x(o, COUNT);
    b(0x48, n);
    w(0x4c, c.X(o, 0x30, B, 1));
    b(0x50, m.u8(u32(o + 0x3c)));
    b(0x3d, 0);
    m.w16(u32(t + 0x3e), 0);
    swaps(R, c, r, o, u32(t + 0x5c), u32(E + 4));
    const d = c.A(0x006c4d60, mgr, u32(E - 8), o);
    const y = m.u16(u32(d + 6)), a = m.u16(u32(d + 4));
    m.w16(u32(t + 0x5a), y);
    m.w16(u32(t + 0x58), a);
    if (y === m.u16(YEAR) && a === m.u16(NOW)) {
      h('3c70');
      m.w16(u32(t + 0x5a), 0x76c);
      m.w16(u32(t + 0x58), 0);
    }
    b(0x1e, m.u8(u32(t + 0x1e)) | 8);
    b(0x1c, 0xfe);
    b(0x1d, 2);
    return lo16(r.eax, y);
  });

  // ---- the history files -------------------------------------------------------------

  // Three histories (the persons' by season, the news, the contracts) are kept
  // in two files each: an index of 8-byte entries (the first and the last
  // place) and the data, chained. The same code is there once for each:
  // (their chains read, 007cc550 and 00761ef0: game-day-cdy.js)
  //   007cd0b0, 00656f80  (thiscall; the entry's place, a record, the two
  //                       places or 0; ret 0xc) a record put at its end
  //   007cc8a0, 00656bd0  (thiscall; a stream; ret 4) a new entry's place
  // 007d36c0 and 007d1d70 (game-day-szn2.js) are the same for a fourth.
  // A FILE_STREAM is 0x43c bytes; 00401110 / 00401170 make and end one,
  // 009750a0 opens (a folder, a name, the type by value, a mode, 1, 0),
  // 00975390 closes, 00975440 seeks, 00975490 tells, 00974760 the length,
  // 00974210 / 00974440 read / write a dword.
  const NONE = 0xffffffff, PLACES = 0x00becc2c, EMPTY = 0x00ab534c;
  // the type's object by value at V, below the mode, 1 and 0 pushed at S
  const openAt = (R, c, S, V, t, name, mode, st) => {
    const m = R.m;
    m.w32(u32(S - 4), 0); m.w32(u32(S - 8), 1); m.w32(u32(S - 0xc), mode);
    m.w32(u32(S + 0x20), V);
    m.w32(V, 0x00ab60ac);
    m.w32(u32(V + 4), m.u32(u32(t + 0x88)));
    m.w32(u32(V + 8), m.u32(u32(t + 0x8c)));
    m.w16(u32(V + 0xc), m.u16(u32(t + 0x90)));
    m.w32(u32(S - 0x20), u32(t + name));
    m.w32(u32(S - 0x24), t);
    const sp = R.sp;
    R.sp = u32(S - 0x28);
    try { return (withRegs(R, c.r, () => R.call(0x009750a0, st, t, u32(t + name), V, mode, 1, 0)) & 0xff) !== 0; } finally { R.sp = sp; }
  };

  const put = (handler, place) => (R, t, pos, rec, both) => {
    const m = R.m, E = R.sp, S = u32(E - 0x8ac), F = frame(m, S);
    t = u32(t); pos = u32(pos); rec = u32(rec); both = u32(both);
    const done = seh(R, E, handler);
    try {
      save(R, E - 0x89c, 'ebx', 'ebp', 'esi', 'edi');
      const S1 = u32(S + 0x464), S2 = u32(S + 0x28), V = u32(S - 0x1c), L = u32(S + 0x10), G = 0x8a8;
      const r = regs(R, { esi: t }), c = caller(R, S, r);
      c.A(0x00401110, S1);
      r.ebx = 0;
      F.w(G, 0);
      c.A(0x00401110, S2);
      r.edi = NONE;
      F.w(0x10, PLACES); F.w(0x14, NONE); F.w(0x18, NONE);
      let at_ = r.ebp = both;
      F.b(G, 2);
      F.w(0x1c, NONE);
      const seek = (st, n) => c.a(0x00975440, st, n) !== 0;
      const tell = st => c.A(0x00975490, st), size = st => c.A(0x00974760, st);
      const write = () => c.x(rec, 4, S2) !== 0;
      const link = v => c.a(0x00974440, S2, v) !== 0;
      // the entry: read, or a new one
      const entry = () => {
        at_ = r.ebp = L;
        if (!openAt(R, c, S, V, t, 0xc, 5, S1)) return false;    // untested: it fails
        if (m.u32(pos) === NONE) {
          h('704c');
          c.A(place, t, S1);
          m.w32(pos, div(tell(S1), 8));
          F.w(0x14, NONE); F.w(0x18, NONE);
          if (c.x(L, 4, S1) === 0) return false;                        // untested: it fails
        } else {
          h('709b');
          if (!seek(S1, u32(m.u32(pos) << 3)) || c.x(L, 8, S1) === 0) return false;             // untested: they fail
          if (F.r(0x18) === NONE) {
            h('70d4');                                                  // untested
            F.w(0x24, u32(m.u32(pos) << 3));
            c.A(0x006c96e0, u32(t + 0x98), u32(S + 0x24), 1, 1);
          }
        }
        return seek(S1, u32(tell(S1) - 8));
      };
      // the record at the end of the data
      const atEnd = () => {
        if (!seek(S2, size(S2))) return false;
        const p = tell(S2);
        m.w32(u32(at_ + 8), p);
        m.w32(u32(at_ + 4), p);
        if (!write()) return false;
        tell(S2);
        return link(NONE);
      };
      const data = () => {
        const first = m.u32(u32(at_ + 4)), last = m.u32(u32(at_ + 8));
        if (first === NONE && last === NONE) { h('7177'); return atEnd(); }
        if (first !== NONE && last === NONE) {
          h('71e3');                                                    // untested
          if (!seek(S2, first) || !write()) return false;
          m.w32(u32(at_ + 8), m.u32(u32(at_ + 4)));
          return true;
        }
        if (i32(last) > -1) {
          F.w(0x20, last);
          if (i32(last) < i32(size(S2)) && i32(last) >= i32(first)) {
            const next = u32(t + 0x94), N = u32(S + 0x1c);
            if (!seek(S2, last) || !seek(S2, u32(tell(S2) + m.u32(next))) || c.a(0x00974210, S2, N) === 0) return false;
            if (m.u32(N) !== NONE) {
              h('729d');                                                // untested
              if (!seek(S2, m.u32(N)) || !write()) return false;
            } else {
              h('72d0');
              if (!seek(S2, size(S2))) return false;
              m.w32(N, tell(S2));
              if (!write() || !link(NONE) || !seek(S2, u32(m.u32(next) + m.u32(u32(at_ + 8)))) || !link(m.u32(N))) return false;
            }
            m.w32(u32(at_ + 8), m.u32(N));
            return true;
          }
        }
        h('7359');                                                      // untested
        return atEnd();
      };
      if (both !== 0) h('7120:both');                                   // untested
      if (both !== 0 || entry()) {
        if (!openAt(R, c, S, V, t, 0x48, 5, S2)) { h('73d4'); c.A(0x00975390, S1); }      // untested
        else if (data()) {
          c.A(0x00975390, S2);
          if (both === 0 && c.x(L, 4, S1) !== 0) c.A(0x00975390, S1);
        }
      }
      F.b(G, 0);
      F.w(0x10, EMPTY);
      c.A(0x00401170, S2);
      F.w(G, NONE);
      return c.A(0x00401170, S1);
    } finally { done(); }
  };
  def(0x007cd0b0, 3, 'u32', put(0x00a7a8c1, 0x007cc8a0));
  def(0x00656f80, 3, 'u32', put(0x00a69d21, 0x00656bd0));

  // the frame is aligned to 8 (A); the free entries' places are the list
  // +0x98, filled once (+0xa8)
  const freeEntry = handler => (R, t, st) => {
    const m = R.m, E = R.sp, A = u32((E - 4) & ~7), S = u32(A - 0x38), F = frame(m, S);
    t = u32(t); st = u32(st);
    save(R, E, 'ebp');
    const done = seh(R, A, handler);
    try {
      save(R, A - 0x2c, 'ebx', 'esi', 'edi');
      const r = regs(R, { ebx: st, esi: t, edi: NONE, ebp: u32(E - 4) }), c = caller(R, S, r), l = u32(t + 0x98);
      F.w(0x10, t);
      F.w(0x1c, PLACES); F.w(0x20, NONE); F.w(0x24, NONE);
      F.w(0x34, 0);
      if (m.u8(u32(t + 0xa8)) === 0) {
        h('6c21');
        F.w(0xc, 0);
        c.X(st, 8, 0);
        while (c.x(u32(S + 0x1c), 8, st) !== 0) {
          if (F.r(0x24) === NONE) {                                      // a free entry: its place kept once
            h('6c4c');
            const C1 = u32(S + 0x14);
            F.w(0x14, 0x00ae2b30); F.w(0x18, u32(S + 0xc));
            r.edi = l;
            let known = false;
            if (m.u32(u32(t + 0x9c)) !== 0) {
              const n = m.i32(u32(l + 8)) - 1;
              r.ebx = u32(n);
              for (let i = 0; i <= n && !known; i++) {
                r.esi = i;
                known = c.x(C1, 0, u32(m.u32(u32(l + 4)) + 4 * i)) !== 0;
              }
              r.ebx = st;
            }
            if (known) h('6cab'); else c.X(l, 4, F.r(0xc));
          }
          F.w(0xc, c.X(st, 0xc));
          r.esi = t; r.edi = NONE;
        }
        m.w8(u32(t + 0xa8), 1);
      }
      if (m.u32(u32(t + 0xa0)) !== 0) {
        h('6cf8');
        r.esi = l; r.edi = m.u32(st);
        const p = c.under([0], () => c.X(l, 0x24, 0));
        c.X(st, 8, p);
        return c.X(l, 0x10, 0, 1, 0);
      }
      r.esi = m.u32(st);
      return c.X(st, 8, c.A(0x00974760, st));
    } finally { done(); }
  };
  def(0x00656bd0, 1, 'u32', freeEntry(0x00a69c98));
  def(0x007cc8a0, 1, 'u32', freeEntry(0x00a7a848));

  // 007c7cc0 (thiscall on a line of figures; a stream; ret 4): its 28 words
  def(0x007c7cc0, 1, 'u32', (R, t, st) => {
    const m = R.m, E = R.sp;
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: u32(st), esi: 0 }), c = caller(R, E - 0xc, r);
    for (let i = 0; i < 0x1c; r.esi = ++i) {
      r.edi = u32(t + 4 + 2 * i);
      if (c.a(0x00974410, st, m.u16(r.edi)) === 0) { h('7cf2'); return lo(r.eax, 0); }           // untested
    }
    return lo(r.eax, 1);
  });
  // 007c8a80 (thiscall on a season's record; a stream; ret 4): written
  def(0x007c8a80, 1, 'u32', (R, t, st) => {
    const m = R.m, E = R.sp, DB = 0x00d54ec8;
    t = u32(t); st = u32(st);
    save(R, E, 'ebx', 'esi');
    const r = regs(R, { ebx: st, esi: t }), c = caller(R, E - 8, r);
    const fail = () => { h('8af9'); return lo(r.eax, 0); };             // untested
    if (c.a(0x00974410, st, m.u16(u32(t + 0x180))) === 0 || c.a(0x00974410, st, m.u16(u32(t + 4))) === 0) return fail();
    if (c.a(0x007388a0, DB, m.u32(u32(t + 8)), st, 0, 0) === 0 || c.a(0x00738360, DB, m.u32(u32(t + 0xc)), st) === 0) return fail();
    if (c.a(0x00974440, st, m.u32(u32(t + 0x10))) === 0 || c.a(0x00974400, st, m.u8(u32(t + 0x14))) === 0) return fail();
    save(R, E - 8, 'edi');
    c.esp = E - 0xc;
    for (let i = 0; i < 6; i++) {
      r.edi = i;
      const l = r.esi = u32(t + 0x18 + 0x3c * i);
      if (c.x(l, 4, st) === 0) return fail();
    }
    return lo(r.eax, 1);
  });

  // 007caf90, no arguments: the seasons' history (007ce5f0 of what the part
  // 00d0d30c has), the part looked up once
  def(0x007caf90, 0, 'u32', R => {
    const m = R.m, E = R.sp, ONCE = 0x00d553f8, IT = 0x00d553f4;
    const done = seh(R, E, 0x00a7a62e);
    try {
      const c = caller(R, E - 0xc, regs(R, {}));
      if ((m.u8(ONCE) & 1) === 0) {
        h('afb4');
        m.w32(ONCE, m.u32(ONCE) | 1);
        m.w32(u32(E - 4), 0);
        m.w32(IT, c.A(PART, null, m.u8(0x00d0d30c)));
        m.w32(u32(E - 4), NONE);
      }
      return c.A(0x007ce5f0, m.u32(u32(m.u32(IT) + 8)));
    } finally { done(); }
  });

  // 007cda50 (thiscall on the seasons' history; a person, his new team, a
  // sum, six bytes; ret 0x24): his season so far closed: what he did for the
  // club he leaves written to the files, his figures begun again
  def(0x007cda50, 9, 'u32', (R, t, who, team, sum, a4, a5, a6, a7, a8, a9) => {
    const m = R.m, E = R.sp, S = u32(E - 0x34), F = frame(m, S);
    t = u32(t); who = u32(who); team = u32(team);
    const b = x => (x & 0xff) !== 0;
    const done = seh(R, E, 0x00a7a98b);
    try {
      m.w32(u32(E - 0x18), t);
      save(R, E - 0x24, 'esi');
      const r = regs(R, {}), c = caller(R, E - 0x28, r);
      m.w8(u32(E - 0x21), 0);
      const p = r.esi = c.A(0x00722050, who);
      if (p === 0) { h('da81'); return lo(p, 0); }                      // untested
      save(R, E - 0x28, 'ebx', 'ebp', 'edi');
      c.esp = S;
      const own = () => vb(m, p, 4);
      const club = r.ebp = c.X(own(), 0x90);
      F.w(0x18, club);
      const nat = () => c.A(0x0074d2f0, club);
      if (club !== 0 && nat() !== 0 && c.X(nat(), 0x20, 1) !== 0) F.w(0x14, m.u16(u32(c.X(nat(), 0x20, 1) + 0x3c)));
      else { h('daef'); F.h(0x14, m.u16(YEAR)); }
      const deal = r.edi = club !== 0 ? c.X(own(), 0xe4, club) : 0;
      if (b(a4)) { h('db22'); F.b(0x44, 2); } else if (b(a5)) { h('db7e'); F.b(0x44, 1); } else {
      r.ebx = lo(r.ebx || 0, a9);
      const is = k => deal !== 0 && c.x(deal, 0x1c) === k && !b(a9);
      if (is(1)) { h('db44'); F.b(0x44, 1); }                           // untested
      else if (b(a8) || is(2)) { h('db77'); F.b(0x44, 4); }             // untested
      else {
        F.b(0x44, b(a6) ? 3 : 0);
        if (b(a6)) h('db6f');                                           // untested
        r.ebx = lo(r.ebx || 0, a6);
      }
      }
      let x = c.A(NEW, null, 0x184);
      F.w(0x48, x);
      r.ebx = 0;
      F.w(0x30, 0);
      if (x !== 0) x = r.ebx = c.A(0x007ca6c0, x);
      F.w(0x30, 0xffffffff);
      if (m.u32(u32(p + 0x3c)) === 0) {
        h('dbb6');                                                      // untested
        const cs = c.A(0x007ce5f0, m.u32(u32(c.A(PART, null, m.u8(0x00d0d30c)) + 8)));
        const him = c.under([], () => c.A(0x00722050, own()));
        r.edi = cs;
        c.A(0x007cb160, cs, him);
      }
      const fig = m.u32(u32(p + 0x3c));
      F.w(0x48, fig);
      if (team !== 0 && who !== 0) {
        h('dbfe');
        r.esi = who;
        const recs = r.edi = c.A(PART, null, m.u8(0x00d0d318));
        const K = 0x00ab6e90, lo_ = m.u32(K), hi = m.u32(K + 4);
        const games = c.D(0x007c97a0, fig, 0, 1, lo_, hi);
        w64(m, u32(S + 0x20), games);
        const goals = c.ftol(0x007cdc47, c.D(0x007c97a0, fig, 2, 1, lo_, hi));
        const g = c.under([u32(goals)], () => c.ftol(0x007cdc51, f64(m, u32(S + 0x20))));
        c.A(0x006abc30, recs, who, team, g, goals);
      }
      m.w16(u32(x + 4), F.rh(0x14));
      m.w32(u32(x + 0x10), sum);
      let cl = club;
      if (club !== 0 && c.x(club, 0x18) === 0 && m.u8(u32(club + 0x24)) === 0) {
        h('dc86');
        const tm = c.A(0x0074d2e0, club);
        cl = m.i8(u32(tm + 0x60)) > 0 ? c.X(u32(tm + 0x58), 0x24, 0) : 0;
      }
      m.w32(u32(x + 8), cl);
      m.w32(u32(x + 0xc), cl !== 0 ? m.u32(u32(cl + 0x30)) : 0);
      m.w8(u32(x + 0x14), F.g(0x44));
      if (club === 0) m.w16(u32(x + 0x180), 1);
      let any = false;
      for (let i = 0; i < 6; i++) {
        r.ebp = u32(fig + 0xc + 4 * i); r.edi = u32(x + 0x18 + 0x3c * i); r.esi = 6 - i;
        const e = m.u32(r.ebp);
        if (e !== 0) { c.A(0x007c8890, r.edi, e); F.b(0x13, 1); any = true; }
      }
      r.ebp = u32(fig + 0x24); r.edi = u32(x + 0x180); r.esi = 0;
      let keep = b(a7);
      // (at a club with nothing to tell the last flag decides too: 007cdd25)
      if (club !== 0) keep = keep || any || F.g(0x44) !== 0 || team !== 0 || i32(sum) > -1;
      if (club !== 0 && !any && F.g(0x44) === 0 && team === 0) h('dd20');
      if (club === 0) h('dd27');
      if (keep) { h('dd2f'); c.A(0x007cd0b0, m.u32(u32(t + 4)), u32(fig + 8), x, 0); }
      c.A(0x007c8830, fig);
      return lo(c.X(x, 0, 1), 1);
    } finally { done(); }
  });

  // 007cad40 (thiscall on a person's figures; no arguments): his totals
  // (007680e0) counted from the seasons read back
  def(0x007cad40, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20), F = frame(m, S);
    t = u32(t);
    save(R, E - 0x18, 'ebp', 'esi');
    const r = regs(R, { esi: t }), c = caller(R, S, r);
    F.w(0xc, t);
    c.A(0x007a5a00, u32(S + 0x10));
    const i = m.i32(u32(t + 4));
    let p = 0;
    if (i !== -1) {
      const l = m.u32(0x00d54efc);
      const q = i < m.i32(u32(l + 0x14)) ? u32(l + 0xc) : m.u32(l);
      const x = q !== m.u32(l) || i < m.i32(u32(q + 8)) ? c.X(q, 0x24, i) : 0;
      if (x !== 0) p = c.A(0x00722050, x);
    }
    if (p === 0) h('ad93');                                             // untested
    r.ebp = p;
    const hist = r.esi = c.A(0x007caf90, null);
    if (p === 0) return hist;
    save(R, S, 'ebx');
    c.esp = u32(S - 4);
    const team = c.X(vb(m, p, 4), 0x98);
    F.w(8, team);
    const at_ = c.under([1, 0], () => c.A(0x007ce5c0, vb(m, p, 4)));
    const list = r.ebx = c.A(0x007cca30, hist, at_, 1, 0);
    if (list === 0) return r.eax;
    save(R, S - 4, 'edi');
    c.esp = u32(S - 8);
    m.w32(u32(list + 0xc), m.u32(u32(list + 4)));
    const add = (k, v) => F.h(k, F.rh(k) + v);
    const both = q => m.u16(u32(q + 6)) + m.u16(u32(q + 4)), one = q => m.u16(u32(q + 8));
    for (;;) {
      const n = m.u32(u32(list + 0xc));
      if (n === 0) break;
      const x = m.u32(n);
      m.w32(u32(list + 0xc), m.u32(u32(n + 4)));
      if (x === 0) break;
      const a = u32(x + 0x54), z = u32(x + 0x144);
      r.edi = x; r.esi = a;
      const cl = m.u32(u32(x + 8));
      if (team !== 0 && cl !== 0 && c.A(0x0074d2e0, cl) === team && m.u32(u32(m.u32(u32(x + 8)) + 0x20)) === 0) {
        h('ae36');
        add(0x10, one(a)); add(0x1c, both(a)); add(0x12, one(a)); add(0x14, both(a));
      }
      add(0x16, one(a)); add(0x1e, both(a));
      add(0x18, one(z)); add(0x1a, both(z));
    }
    c.A(0x004ca380, list);
    c.A(DELETE, null, list);
    r.edi = (R.regs || {}).edi;
    c.esp = u32(S - 4);
    // the season under way
    const now = m.u32(u32(t + 0x10)), nat = m.u32(u32(t + 0x20));
    if (now !== 0) { h('aebd'); add(0x10, one(now)); add(0x1c, both(now)); add(0x16, one(now)); add(0x1e, both(now)); }   // untested
    if (nat !== 0) { h('aef0'); add(0x12, one(nat)); add(0x14, both(nat)); add(0x18, one(nat)); add(0x1a, both(nat)); }   // untested
    if (F.rh(0x1a) === 0) return nat;
    const tot = c.A(0x007680e0, p, 1);
    if (tot === 0) return tot;
    h('af31');
    for (const k of [0, 4, 8, 0xc]) m.w32(u32(tot + k), F.r(0x10 + k));
    return tot;
  });

  // 0079b9d0 (thiscall; 1 to free it; ret 4): the end of a list
  const ending = (dtor, free) => (R, t, f) => {
    const E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, E - 4, regs(R, { esi: t }));
    c.A(dtor, t);
    if ((f & 1) !== 0) free(c, t); else h('freed:0');                   // untested
    return t;
  };
  def(0x0079b9d0, 1, 'u32', ending(0x0081afc0, (c, t) => c.A(DELETE, null, t)));

  // ---- the news of the nations and the persons ------------------------------------------

  // 00654810, 00654860 (thiscall on a piece; a person, his club, a fee, a
  // byte, the other club, his kind; ret 0x18), 006548b0 (both clubs, a fee, a
  // byte, the kind; ret 0x14): the kinds 0x3c (bought), 0x3d (sold), 0x3e
  const piece = (R, t, k) => {
    const m = R.m;
    t = u32(t);
    m.w16(u32(t + 0xa), m.u16(YEAR));
    m.w16(u32(t + 8), m.u16(NOW));
    m.w8(u32(t + 0xc), m.u8(0x00d54fa0));
    m.w8(u32(t + 0x10), k);
    return (at_, v) => m.w32(u32(t + at_), v);
  };
  const oneSide = k => (R, t, who, club, fee, f, other, kind) => {
    const w = piece(R, t, k);
    w(0x1c, who); w(0x14, club); w(0x18, other); w(0x28, fee); w(0x2c, f & 0xff); w(0x30, i8(kind));
    return u32(i8(kind));
  };
  def(0x00654810, 6, 'u32', oneSide(0x3c));
  def(0x00654860, 6, 'u32', oneSide(0x3d));
  def(0x006548b0, 5, 'u32', (R, t, from, club, fee, f, kind) => {
    const w = piece(R, t, 0x3e);
    w(0x14, from); w(0x18, club); w(0x28, fee); w(0x2c, f & 0xff); w(0x30, i8(kind));
    return f & 0xff;
  });
  // 00657b40 (thiscall on the news; a person, a piece; ret 8): put into his
  // file (his place at 00722030's +0x98)
  def(0x00657b40, 2, 'u32', (R, t, who, x) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); x = u32(x);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: who, ebx: t }), c = caller(R, E - 0xc, r);
    if (who === 0) no(0x00657b7e);
    r.edi = x;
    if (x === 0) no(0x00657b7e);
    if (c.A(0x00722030, who) === 0) { h('7b8f'); return 0; }            // untested
    const p = c.A(0x00722030, who);
    return c.A(0x00656f80, m.u32(u32(t + 8)), u32(p + 0x98), x, 0);
  });
  // 0065c480 (thiscall on the news; an offer; ret 4): the move in the files of
  // both managers and of the person, the nations' records of it (dearest,
  // how many, how much)
  def(0x0065c480, 1, 'u32', (R, t, o) => {
    const m = R.m, E = R.sp, S = u32(E - 0x5c), F = frame(m, S);
    t = u32(t); o = u32(o);
    const done = seh(R, E, 0x00a69f58);
    try {
      save(R, E - 0x50, 'ebx', 'ebp', 'esi');
      const who = m.u32(u32(o + 4)), club = m.u32(u32(o + 8)), X = u32(S + 0x1c);
      const r = regs(R, { esi: o, ebp: club }), c = caller(R, S, r);
      F.w(0x10, t);
      F.w(0xc, who);
      c.A(0x00654280, X);
      F.w(0x58, 0);
      const from = c.A(0x00719ff0, o);
      r.ebx = from;
      const n = i8(c.x(o, KIND)) - 1;
      const way = n === 0 || n === 1 ? 0 : n === 7 || n === 8 ? 1 : 2;
      if (way === 2) { h('cac9'); return r.eax; }                         // untested
      if (way === 0) F.w(0x60, c.X(o, 0x30, 0, 0));
      else { h('c4fa'); F.w(0x60, 0xffffffff); }                        // untested
      const type = m.u8(u32(o + 0x18));
      F.b(0x18, type);
      if (c.a(0x007225c0, null, F.r(0x18)) !== 0) { h('cac9'); return r.eax; }   // untested
      save(R, S, 'edi');
      c.esp = u32(S - 4);
      const swap = () => c.x(o, COUNT) !== 0;
      // f for each player given in exchange, the index a byte at S+k
      const each = (k, f) => {
        F.b(k, 0);
        for (let i = 0; i < i8(c.x(o, COUNT)); F.b(k, ++i)) f();
      };
      const given = k => c.X(o, ITEM, F.r(k));
      // a club's side: its man, the nation's record (at a: the dearest, at
      // cnt: how many, at sum: how much), the piece told to the man
      const side = (cl, kindOf, a, cnt, sum) => {
        const boss = () => vb(m, c.A(0x0074f5b0, cl, 1), 4);
        if (cl === 0 || c.A(0x0074f5b0, cl, 1) === 0) return 0;
        const man = r.edi = c.A(0x007ce5c0, boss());
        F.w(0x14, man);
        if (man === 0) return 0;
        if (c.a(0x00722520, null, kindOf()) !== 0 && c.A(0x00722010, boss()) !== 0) {
          const rec = r.edi = c.A(0x00654f30, c.A(0x00722010, boss()));
          if (rec !== 0) {
            const fee = F.i(0x60);
            if (fee > 0 && fee > m.i32(u32(rec + a + 0x10))) {
              h('c5d0:' + a);
              m.w32(u32(rec + a), who);
              c.A(0x00435240, u32(rec + a + 4), DATE);
              m.w32(u32(rec + a + 0x10), fee);
              m.w16(u32(rec + a + 0x14), swap() ? 1 : 0);
              m.w32(u32(rec + a + 0x18), from);
              m.w32(u32(rec + a + 0x1c), club);
            }
            m.w16(u32(rec + cnt), m.u16(u32(rec + cnt)) + 1);
            if (fee > 0) {
              h('c613:' + a);
              const q = u32(rec + sum), v = m.u32(q) + fee;
              m.w32(u32(q + 4), m.u32(u32(q + 4)) + (v > 0xffffffff ? 1 : 0));
              m.w32(q, v);
            }
            if (swap()) {
              // the players given count on the other side
              h('swap:' + a);
              const p = u32(rec + (cnt === 0xae ? 0xb0 : 0xae));
              m.w16(p, m.u16(p) + i8(c.x(o, COUNT)));
              each(0x18, () => { c.X(o, ITEM, F.r(0x18)); });
            }
          }
          r.edi = F.r(0x14);
        }
        return man;
      };
      const tell = (man, make, other) => {
        F.b(0x18, type);
        const k = F.r(0x18), fee = F.r(0x60);
        const f = lo(c.under([other, k], () => c.X(o, COUNT)), (r.eax & 0xff) !== 0 ? 1 : 0);
        const cl = c.under([fee, f, other, k], () => c.X(man, 0x90));
        c.A(make, X, who, cl, fee, f, other, k);
        c.A(0x00657b40, t, man, X);
      };
      const a = side(club, () => { F.b(0x18, type); return F.r(0x18); }, 0, 0xae, 0xb8);
      if (a) {
        if (c.x(o, KIND) === 8) no(0x0065c68c);
        if (c.x(o, KIND) === 9) no(0x0065c6b2);
        tell(a, 0x00654810, from);
        if (swap()) {
          each(0x18, () => {
            const e = given(0x18);
            if (e === 0) return;                                        // untested
            c.A(0x00654860, X, m.u32(e), club, 0, 1, from, m.u8(u32(o + 0x18)));
            c.A(0x00657b40, t, a, X);
          });
        }
      }
      const b = side(from, () => c.X(who, 0x9c), 0x20, 0xb0, 0xc0);
      if (b) {
        tell(b, 0x00654860, club);
        if (swap()) {
          each(0x18, () => {
            const e = given(0x18);
            if (e === 0) return;                                        // untested
            c.A(0x00654810, X, m.u32(e), from, 0, 1, club, 1);
            c.A(0x00657b40, t, b, X);
          });
        }
      }
      if (c.x(o, KIND) === 8) no(0x0065c995);
      if (c.x(o, KIND) === 9) no(0x0065c9d4);
      F.b(0x18, type);
      const k = F.r(0x18), fee = F.r(0x60);
      const f = lo(c.under([k], () => c.X(o, COUNT)), (r.eax & 0xff) !== 0 ? 1 : 0);
      c.A(0x006548b0, X, from, club, fee, f, k);
      c.A(0x00657b40, t, who, X);
      if (swap()) {
        each(0x60, () => {
          const e = r.edi = given(0x60);
          if (e === 0) return;                                          // untested
          const kind = i8(c.x(m.u32(e), 0x9c)), w = piece(R, X, 0x3e);
          w(0x14, club); w(0x18, from); w(0x28, 0); w(0x2c, 1); w(0x30, kind);
          c.A(0x00657b40, t, m.u32(e), X);
        });
      }
      return r.eax;
    } finally { done(); }
  });

  // ---- lists and thunks reached through vtables ---------------------------------------

  // 0051ecc0 (thiscall on a list of pointers with a room dword +0xc; a value;
  // ret 4): put at the end, 0x32 more places when it is full
  def(0x0051ecc0, 1, 'u32', (R, t, v) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'edi');
    if (m.u32(u32(t + 8)) === m.u32(u32(t + 0xc))) {
      h('eccb');                                                        // untested
      save(R, E - 4, 'ebx', 'esi');
      const old = m.u32(u32(t + 4)), room = u32(m.u32(u32(t + 0xc)) + 0x32), n = u32(room * 4);
      const c = caller(R, E - 0xc, regs(R, { edi: t, ebx: old, esi: n }));
      m.w32(u32(t + 0xc), room);
      let q = c.A(0x00a3ff4c, null, old, n);
      while (q === 0 && n !== 0) {
        c.A(0x00973fe0, 0x00eecc70);
        q = c.A(0x00a3ff4c, null, old, n);
      }
      m.w32(u32(t + 4), q);
    }
    const k = m.u32(u32(t + 8));
    m.w32(u32(m.u32(u32(t + 4)) + 4 * k), v);
    m.w32(u32(t + 8), k + 1);
    return k;
  });
  // 0076d7e0, 0076db30, 0079a570 (thiscall): 007602c0, 0075f790, 00768ec0 of
  // the object itself (jumped to)
  const jump = (addr, to, n, base) => def(addr, n, 'u32', (R, t, ...a) => C(R, R.sp, regs(R, {}), to, base(R.m, u32(t)), ...a.slice(0, n)));
  const back = (m, t) => u32(t - m.u32(u32(t - 4)) + 0xcc);
  jump(0x0076d7e0, 0x007602c0, 0, back);
  jump(0x0076db30, 0x0075f790, 1, back);
  jump(0x0079a570, 0x00768ec0, 1, (m, t) => u32(t - 0x38));
  // 0076dc80, 0076de80 (thiscall on the virtual base): his figure 0x40; the
  // whole object
  def(0x0076dc80, 0, 'u32', (R, t) => V(R, u32(R.sp - 8), regs(R, {}), u32(t - 0xa4), 0x18, 0x40));
  def(0x0076de80, 0, 'u32', (R, t) => u32(t - 0x5c));
  // 0079ac50 (thiscall on a list; a club or person, a byte, a place or 0; ret
  // 0xc): al = 1 when an entry (of the kinds of 00787ae0) is about them, the
  // entry put in the place
  def(0x0079ac50, 3, 'u32', (R, t, who, k, out) => {
    const m = R.m, E = R.sp, I = u32(E + 0xc);
    t = u32(t); who = u32(who); out = u32(out);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { edi: t, ebp: out }), c = caller(R, E - 0x10, r), kind = k & 0xff;
    if (out !== 0) m.w32(out, 0);
    let i = i8(m.u8(u32(t + 8)) - 1);
    m.w8(I, i);
    r.ebx = lo(r.ebx || 0, i);
    for (; i >= 0; m.w8(I, --i), r.ebx = lo(r.ebx, i)) {
      const x = r.esi = c.X(t, 0x1c, m.u32(I));
      if (c.a(0x00787ae0, x) === 0 || m.u8(u32(x + 2)) !== kind || m.u32(u32(x + 4)) !== who) continue;
      if (out !== 0) m.w32(out, x);
      const now = m.u8(x);
      if (now === 0x19 || now === 0x1a) return lo(r.eax, 1);
      h('acb9');
      return lo(now, 0);
    }
    return lo(r.eax, 0);
  });

  const RND = 0x00eee510;
  // ---- what a club may spend, and what it says of a known player ------------------------

  // 005e7960 (thiscall on a computer club's finances): how much money it is
  // to have, from its standing, its competition, its ground and its manager
  def(0x005e7960, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp, A = u32((E - 4) & ~7), S = u32(A - 0x48), F = frame(m, S);
    const K = a => f64(m, a);
    t = u32(t);
    save(R, E, 'ebp');
    const done = seh(R, A, 0x00a62b58);
    try {
      m.w32(u32(A - 0x38 - 4), u32(E - 4));
      save(R, A - 0x38, 'ebx');
      save(R, A - 0x40, 'esi', 'edi');
      const r = regs(R, { esi: t }), c = caller(R, S, r);
      const cl = m.u32(u32(t + 8));
      if (cl === 0) return 0;                             // untested
      const top = () => (m.i8(u32(cl + 0x60)) > 0 ? c.X(u32(cl + 0x58), 0x24, 0) : 0);
      const a = top();
      const b = a !== 0 ? top() : 0;
      if (a !== 0 && b === 0) no(0x005e79b9);
      if (a === 0) h('79cb');                             // untested
      else if (m.u32(u32(b + 0x34)) !== 0) h('79c2');                             // untested
      const comp = r.ebp = a === 0 ? 0 : m.u32(u32(b + 0x34)) || m.u32(u32(b + 0x30)), nat = m.u32(u32(cl + 0x9c));
      if (m.u8(u32(cl + 0xa3)) === 3 || nat === 0) { h('79e5'); return 0; }                             // untested
      if (comp !== 0 && c.X(comp, 8) === 0x28) { h('7a0b'); return 0x1e848; }                             // untested
      const rep = () => i16(c.A(0x00754570, cl));
      const D = 0x18, D2 = 0x20;                             // two doubles: the sum, the competition's part
      const n0 = rep();
      F.w(0x14, n0);
      let v = n0 * K(0x00beeb90);
      const keep = () => w64(m, u32(S + D), v);
      keep();
      if (comp !== 0) {
        const n = m.i16(u32(comp + 0x60));
        F.w(0x14, n);
        const u = n * n * K(0x00b054f0) + n * K(0x00ab5ec8);
        w64(m, u32(S + D2), u);
        if (u > v || i8(c.x(comp, 0x60)) > 0) {
          let part = false;
          if (c.x(comp, 0x1c, 1) !== 0) {
            const k = c.a(0x007b5390, comp, c.A(0x004027d0, cl, 0));
            r.ebx = lo(r.ebx || 0, k);
            if (u > v) {
              h('7abc');
              part = true;
              let q = i16(c.A(0x00402870, comp));
              F.w(0x14, q);
              if (!(q > K(0x00adb7d8))) { h('7adb'); q = K(0x00adb7d8); }   // untested
              let y = K(0x00adb5c8) * q;
              if (K(0x00adb7d8) > y) { h('7afa'); y = K(0x00adb7d8); }      // untested
              const kk = Math.imul(i8(k), i8(k));
              F.w(0x14, kk);
              const z = K(0x00beda10) - kk / q / y;
              v = (K(0x00ab62b8) - z) * v + z * u;
            }
          }
          if (!part) { h('7b34'); v = u * K(0x00ab6eb0) + v * K(0x00beda10); }
          keep();
        } else h('7b4e');
      }
      const crowd = () => i16(c.X(cl, 0x38));
      if (m.u8(u32(cl + 0xa3)) === 2) { h('7b5b'); v = v - K(0x00ab62b8); keep(); } else {
      // the seats it wants, no more than its ground has (half of them
      // without a ground)
      let seats = r.edi = m.u32(u32(cl + 0xa8));
      if (c.A(0x00755a80, cl) === 0) { h('7b90'); seats = r.edi = u32(div(seats, 2)); }   // untested
      else if (m.i32(u32(c.A(0x00755a80, cl) + 0x28)) < i32(seats)) { h('7b83'); seats = r.edi = m.u32(u32(c.A(0x00755a80, cl) + 0x28)); }
      if ((crowd() + seats | 0) > 0x9c40) {
        h('7bad');
        const n = crowd() + seats - 0x9c40 | 0;
        F.w(0x14, n);
        v = n * K(0x00beebc8) + v;
        keep();
      }
      }
      const mood = i8(c.x(t, 0x18)) + 2;
      h('7be7:' + mood);                                                // 1, 5 and more: untested
      if (mood === 0 || mood === 1) { v = v - K(mood === 0 ? 0x00adb608 : 0x00ab5ec0); keep(); }
      if (mood === 2) { v = v - K(0x00ab62b8); keep(); }
      if (mood === 4) { v = v + K(0x00ab62b8); keep(); }
      const debt = r.edi = u32(Math.imul(crowd(), -0xfa));
      if (i32(c.X(t, 0x28)) > i32(debt) && comp !== 0 && i8(c.x(comp, 0x60)) <= 0) {
        h('7c58');
        const id = u32(c.X(nat, 8) - 0x2fd);
        if (id === 0x1c) {
          const cash = m.i32(u32(m.u32(u32(t + 8)) + 0xa8));
          h('7da9');
          if (cash > 0x88b8) { v = v + K(cash > 0xc350 ? 0x00ab6d28 : 0x00ab5ec8); keep(); }
        }
        if (id === 0 || id === 0x1f) {
          h('7c82');
          if (crowd() > 0x1d4c) {
            const n = crowd() - 0x1d4c;
            F.w(0x14, n);
            v = n * K(0x00bea778) + v;
            keep();
          }
          const cash = m.i32(u32(m.u32(u32(t + 8)) + 0xa8));
          if (v < K(0x00beda48) && cash > 0x9c40) {
            h('7cd8');
            F.w(0x14, cash - 0x9c40);
            v = (cash - 0x9c40) * K(0x00beebc0) + v;
            if (!(v < K(0x00beda48))) { h('7d04'); v = K(0x00beda48); }
            keep();
          } else if (v > K(0x00ab5ed8) && cash < 0x7530) {                    // untested
            h('7d38');
            F.w(0x14, cash - 0x7530);
            v = (cash - 0x7530) * K(0x00beebc8) + v;
            if (!(v > K(0x00ab5ed8))) v = K(0x00ab5ed8);
            keep();
          }
        } else if (id === 0xb) {
          if (crowd() > 0x2134) {
            h('7d7d');
            const n = crowd() - 0x2134;
            F.w(0x14, n);
            v = n * K(0x00bea778) + v;
            keep();
          }
        } else {
          const lim = i8(m.u8(u32(nat + 0xa7)));
          r.ebx = lo(r.ebx || 0, lim);
          if (rep() > i16(lim * 0x1f4)) { h('7e20'); v = v * K(0x00beddb8); keep(); }
        }
      }
      // a club of no size: by its competition's kind, nation, repute and crowd
      function small() {
        const crowd = m.i32(u32(cl + 0xa8));
        h('7e84');
        if (comp !== 0 && i8(c.x(comp, 0x60)) <= 0) {
          const id = c.X(nat, 8);
          if (id === 0x308) return 0x00adb650;
          if (id !== 0x2fd && id !== 0x31c) return 0x00ab5ec0;               // untested
          return rep() > 0x1c52 && crowd > 0x7530 ? 0x00adb608 : 0x00adb650;
        }
        return rep() > 0x128e && crowd > 0x4e20 ? 0x00ab6d30 : crowd > 0x3a98 ? 0x00adb5c8 : 0x00ab62b8;
      }
      r.edi = 0;
      const size = i8(m.u8(u32(m.u32(u32(cl + 0x9c)) + 0x114)));
      if (size === 3) { h('7e74'); v = v + (v > K(0x00adb7d8) ? K(0x00ab6c28) : K(0x00ab5ec8)); }   // untested
      else if (size === 0) v = v + K(small());
      else {
        v = v + (v > K(0x00adb7d8) ? K(0x00ab5ec8) : K(0x00ab6d28));
        h(v > K(0x00adb7d8) ? '7e5e' : '7e69');
      }
      keep();
      if (rep() < 0x1676 && nat !== 0 && c.X(nat, 8) === 0x2fd) {
        // the notes of one part of the game that name this club
        h('7f71');
        const notes = c.A(PART, null, m.u8(0x00d0d313));
        F.w(0x2c, 0); F.w(0x30, 0); F.w(0x28, 0x00bec2b0); F.w(0x34, 0);
        m.w32(u32(A - 4), 0);
        c.A(0x005e4200, notes, cl, u32(S + 0x28));
        if (m.u32(u32(S + 0x30)) !== 0) { h('7faf'); v = v - (v > K(0x00beebb8) ? K(0x00ab6c28) : K(0x00be8f98)); keep(); }
        m.w32(u32(A - 4), 0xffffffff);
        c.A(0x005c9ec0, u32(S + 0x28));
      }
      if (c.A(0x00755b40, cl) !== 0) { h('7ff3'); v = v + K(0x00ab62b8); keep(); }
      if (c.x(t, 0xe8) !== 0) { h('8013'); v = v + K(0x00ab62b8); }                             // untested
      if (v < K(0x00ab5ee0)) { h('8026'); v = K(0x00ab5ee0); }                             // untested
      else if (v > K(0x00beebb0)) { h('803d'); v = K(0x00beebb0); }                             // untested
      // the table 00d196e8 by tens
      const n = c.ftol(0x005e8050, v * K(0x00adb7d8)), i = div(n, 10), k = n - 10 * i | 0;
      if (i + 1 > 0x1f) h('8062');                             // untested
      const T = j => m.u32(u32(0x00d196e8 + 4 * j));
      let val = r.edi = u32(div(Math.imul(10 - k, T(i)) + Math.imul(T(Math.min(i + 1, 0x1f)), k), 10));
      if (m.u8(u32(cl + 0xa3)) === 2) { h('80a0'); val = r.edi = u32(div(val, 2)); }
      let p = r.ebp = u32(div(c.X(t, 0x40), 2) + div(val, 2));
      F.w(0x14, p);
      const boss = m.u32(u32(cl + 0xb4));
      if (boss !== 0) {
        const x = r.edi = c.A(0x00722010, vb(m, boss, 4));
        if (x !== 0) {
          h('80ee');
          const y = r.ebp = vb(m, x, 4);
          const g = i8(c.x(x, 0x4c));
          r.ebx = u32(g);
          const g2 = Math.imul(g, i8(c.x(x, 0x4c)));
          r.ebx = u32(g2);
          F.w(0x18, g2);
          let z = g2 * K(0x00bee850);
          w64(m, u32(S + D2), z);
          const e = i8(c.x(y, 0x164));
          F.w(0x18, e);
          z = e * K(0x00ab5ec8) + z;
          w64(m, u32(S + D2), z);
          const f = i8(c.x(x, 0x24));
          F.w(0x18, f);
          p = r.ebp = u32(c.ftol(0x005e8176, ((z - f * K(0x00ab5ec8)) * K(0x00beeba8) + K(0x00afbe08)) * i32(p)));
          F.w(0x14, p);
        }
      }
      if (top() !== 0 && c.a(0x0074ecf0, c.under([1], () => c.A(0x004027f0, cl)), 1) === 0) {
        const big = rep() > 0x1c52;
        h('81bb:' + (big ? 1 : 0));
        if (i32(p) > 0x2710) {
          w64(m, u32(S + D2), i32(p));
          const now = i32(c.X(t, 0x40));
          F.w(0x18, now);
          if (now * K(big ? 0x00beeba0 : 0x00adb5c8) < i32(p)) {
            h(big ? '81f8' : '8253');
            const w = i32(c.X(t, 0x40));
            F.w(0x18, w);
            p = r.ebp = u32(c.ftol(big ? 0x005e8216 : 0x005e826d, w * K(big ? 0x00beeba0 : 0x00adb5c8)));
          }
        }
      } else {
        // 005e8272: no team, or one in such a competition: another limit, and
        // no less than a hundredth of the money +4
        const big = rep() > 0x1c52, f = K(big ? 0x00beeb98 : 0x00ab6d30);
        h('8272:' + (big ? 1 : 0));
        if (i32(p) > 0x2710) {
          w64(m, u32(S + D2), i32(p));
          const now = i32(c.X(t, 0x40));
          F.w(0x18, now);
          if (now * f < i32(p)) {
            h('82b4');
            const w = i32(c.X(t, 0x40));
            F.w(0x18, w);
            p = r.ebp = u32(c.ftol(0x005e8315, w * f));
          }
        }
        const money = m.i32(u32(t + 4));
        if (money >= 0x4c4b40 && div(money, 100) > i32(p)) { h('8337'); p = u32(div(money, 100)); }
      }
      if (i32(p) >= 0x1e8480) { h('8343'); return 0x1e8480; }                  // untested
      return p;
    } finally { done(); }
  });
  // 00402870 (thiscall on a competition): the word +0x20 of its slot 0x114
  def(0x00402870, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    save(R, E, 'esi');
    const c = caller(R, E - 4, regs(R, { esi: u32(t) }));
    if (c.X(t, 0x114) === 0) { h('288f'); return 0; }                   // untested
    return u32(m.i16(u32(c.X(t, 0x114) + 0x20)));
  });
  // 0077a080 (thiscall on finances; a sum, a number; ret 8): a fee put on
  // the accounts (+4, +0x60, +0xe0, +0x188); a part of it, by the reputation
  // +0x14, on +0xc
  def(0x0077a080, 2, 'u32', (R, t, n, k) => {
    const m = R.m, E = R.sp;
    t = u32(t); n = i32(n);
    if (n < 0) no(0x0077a08c);
    save(R, E - 4, 'esi');
    const add = (k_, v) => m.w32(u32(t + k_), m.u32(u32(t + k_)) + v);
    add(0x60, n); add(4, n); add(0x188, n); add(0xe0, n);
    const w = m.i32(u32(t + 0x14));
    m.w32(u32(E - 4), w);
    if (w <= 0) no(0x0077a0c9);
    let v = n;
    if (w < 0x64) {
      h('a0dd');
      const c = caller(R, E - 8, regs(R, { esi: t }));
      v = c.ftol(0x0077a0f0, w * i32(m.u32(u32(E + 4))) * f64(m, 0x00be8af8));
    }
    add(0xc, v);
    return u32(v);
  });

  // ---- the media's stories of a move ------------------------------------------------------

  // 0054b810 (thiscall on a message; a team, a person; ret 8): filled in;
  // 0054d0b0 (a stream; ret 4) written
  def(0x0054b810, 2, 'u32', (R, t, team, who) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, E - 4, regs(R, { esi: t }));
    m.w32(u32(t + 0x20), team);
    if (u32(who) === 0) no(0x0054b827);
    m.w32(u32(t + 0x24), who);
    const nat = c.X(m.u32(u32(t + 0x24)), 0x60);
    m.w32(u32(t + 0x28), nat);
    const big = [0x74, 0x6e, 0x87].some(k => c.X(m.u32(u32(t + 0x28)), 8) === k);
    if (big) h('b878');
    m.w8(u32(t + 0x30), big ? 1 : 0);
    const v = c.A(0x00982790, RND, 3);
    m.w32(u32(t + 0x2c), v);
    return v;
  });
  def(0x0054d0b0, 1, 'u32', (R, t, st) => {
    const m = R.m, E = R.sp, DB = 0x00d54ec8;
    t = u32(t); st = u32(st);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: st, edi: t }), c = caller(R, E - 8, r);
    if (m.u8(u32(st + 8)) !== 0) no(0x0054d0d0);
    if (c.a(0x0040e1a0, DB, m.u32(u32(t + 0x20)), st) === 0) no(0x0054d0e8);
    if (c.a(0x0072c4d0, DB, m.u32(u32(t + 0x24)), st, 0) === 0) no(0x0054d0e8);
    if (m.u8(u32(st + 8)) !== 0) no(0x0054d11c);
    if (c.a(0x00414530, DB, m.u32(u32(t + 0x28)), st) === 0) no(0x0054d0e8);
    if (c.a(0x00974440, st, m.u32(u32(t + 0x2c))) === 0) no(0x0054d0e8);
    return lo(r.eax, c.a(0x00974400, st, m.u8(u32(t + 0x30))) !== 0 ? 1 : 0);
  });

  // 006223e0, 00622640, 006227c0, 006228e0, 00625020 (thiscall; the team, a
  // person; ret 8): one kind of story each; al = 1 when it was told. What
  // the recorded moves tell: nothing, but once 00622640 (an old player too
  // good for the club: an event of the kind 0x1f in his history)
  const nat_ = (c, who) => c.A(0x007220f0, who);
  def(0x006223e0, 2, 'u32', (R, t, team, who) => {
    const E = R.sp;
    team = u32(team); who = u32(who);
    save(R, E - 8, 'esi', 'edi');
    const r = regs(R, { edi: who }), c = caller(R, E - 0x10, r);
    if (who === 0 || nat_(c, who) === 0) { h('24ab'); return lo(r.eax, 0); }                      // untested
    r.esi = team;
    if (team === 0) { h('24ab'); return lo(r.eax, 0); }                 // untested
    if (c.a(0x00757530, team, who) !== 0 && c.A(0x00982790, RND, 3) !== 0 && R.m.u32(u32(team + 0x9c)) !== 0 && c.A(0x004027d0, team, 0) !== 0) {
      h('2443');
      const m = R.m, X = u32(E - 8);
      c.A(0x006159d0, team, 0x1f4);
      if (m.u32(u32(team + 0x9c)) !== 0 && c.A(0x004027d0, team, 0) !== 0) {
        h('2466');
        m.w8(X, 0x1f); m.w8(u32(X + 2), 5);
        m.w32(u32(X + 4), c.A(0x004027d0, team, 0));
        m.w8(u32(X + 1), 4); m.w8(u32(X + 3), 0);
        c.A(0x00722030, who);
        c.A(0x00761e90, c.under([X], () => c.A(0x00722030, who)), X);
        return lo(r.eax, 1);
      }
    }
    return lo(r.eax, 0);
  });
  def(0x00757530, 1, 'u32', (R, t, who) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, E - 8, r);
    const a = c.A(0x00752b10, t, 0);
    if (a === 0) no(0x0075753f);
    r.esi = who;
    const known = () => who !== 0 && nat_(c, who) !== 0 && c.a(0x00755260, t, who) === 0;
    if (m.i16(u32(a + 0x48)) >= 0x2328) {
      h('7556');
      if (!known() || i16(c.X(nat_(c, who), 0xc)) < 0x2328 || i16(c.X(nat_(c, who), 0x10)) < 0x2328) return lo(r.eax, 0);
      h('75ad');
      return lo(r.eax, 1);
    }
    if (known() && i16(c.X(nat_(c, who), 0xc)) > 0x1c52) {
      h('75e7');
      save(R, E - 8, 'ebx');
      c.esp = E - 0xc;
      const n = i16(c.X(nat_(c, who), 0x10)) + 0x352;
      r.ebx = u32(n);
      return lo(r.eax, n > i16(c.A(0x00754570, t)) ? 1 : 0);
    }
    return lo(r.eax, 0);
  });
  def(0x00755260, 1, 'u32', (R, t, who) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: who, edi: t }), c = caller(R, E - 8, r);
    const team = () => c.X(vb(m, nat_(c, who), 4), 0x98);
    if (who !== 0 && nat_(c, who) !== 0 && team() !== 0 && c.a(0x00752d10, t, team()) === 0x64) { h('52b9'); return lo(r.eax, 1); }      // untested
    return lo(r.eax, 0);
  });
  def(0x00622640, 2, 'u32', (R, t, team, who) => {
    const m = R.m, E = R.sp, X = u32(E - 8);
    team = u32(team); who = u32(who);
    save(R, E - 8, 'esi');
    const r = regs(R, { esi: who }), c = caller(R, E - 0xc, r);
    if (nat_(c, who) === 0) { h('2653'); return lo(r.eax, 0); }
    save(R, E - 0xc, 'edi');
    c.esp = E - 0x10;
    const out = v => lo(r.eax, v);
    if (i16(c.X(nat_(c, who), 0xc)) <= 0x186a) return out(0);
    save(R, E - 0x10, 'ebx');
    c.esp = E - 0x14;
    const b0 = r.ebx, n = i16(c.X(nat_(c, who), 0x10)) + 0x4e2;
    r.edi = team;
    r.ebx = u32(n);
    const rep = i16(c.A(0x00754570, team));
    r.ebx = b0;
    c.esp = E - 0x10;
    if (n <= rep) { h('271e'); return out(0); }                         // untested
    if (i8(c.x(who, 0x174)) <= 0xa) {
      h('26ae');
      if (i8(c.x(who, 0x16c)) <= 6) return out(0);
    }
    if (i8(c.x(who, 0x28, 0)) < 0x20 || c.A(0x00982790, RND, 5) === 0) { h('271e'); return out(0); }   // untested
    h('26d9');
    m.w8(X, 0x1f);
    m.w8(u32(X + 2), 0x19);
    m.w32(u32(X + 4), c.A(0x004027d0, team, 0));
    m.w8(u32(X + 1), 4);
    m.w8(u32(X + 3), 0);
    c.A(0x00722030, who);
    c.A(0x00761e90, c.under([X], () => c.A(0x00722030, who)), X);
    return out(1);
  });
  // why he may be unhappy at the team he left: an older player of some name, by
  // a number of his season; `second`: the other reason, a team that is run by
  // somebody (00753030)
  const older = second => (R, t, team, who) => {
    const m = R.m, E = R.sp, X = u32(E - 8);
    who = u32(who); team = u32(team);
    save(R, E - 8, 'esi');
    const r = regs(R, { esi: who }), c = caller(R, E - 0xc, r), out = v => lo(r.eax, v);
    if (nat_(c, who) === 0) { h(second ? '28f3' : '27d3'); return out(0); }
    save(R, E - 0xc, 'edi');
    c.esp = E - 0x10;
    if (i16(c.X(nat_(c, who), 0xc)) <= 0x186a || i8(c.x(who, 0x28, 0)) <= 0x20 || i32(c.X(who, 0x1cc, 1)) <= 0x721) return out(0);
    h(second ? '293d' : '281d');
    if (i16(c.A(0x007ca920, c.A(0x007cb1f0, c.A(0x00722050, who)))) <= 0x96) return out(0);
    if (i8(c.x(who, 0x16c)) <= 0xc) return out(0);
    h(second ? '296e' : '284e');
    r.edi = team;
    const run = () => m.u32(u32(team + 0x9c)) !== 0 && c.A(0x004027d0, team, 0) !== 0;
    if (!run()) return out(0);
    if (!second && c.A(0x00982790, RND, 2) === 0) return out(0);
    if (!run()) return out(0);
    if (second && c.A(0x00753030, team) === 0) return out(0);
    h(second ? '29ab' : '2890');
    m.w8(X, 0x21); m.w8(u32(X + 2), second ? 0xa : 5);
    m.w32(u32(X + 4), c.A(0x004027d0, team, 0));
    m.w8(u32(X + 1), 4); m.w8(u32(X + 3), 0);
    c.A(0x00722030, who);
    c.A(0x00761e90, c.under([X], () => c.A(0x00722030, who)), X);
    return out(1);
  };
  def(0x006227c0, 2, 'u32', older(false));
  def(0x006228e0, 2, 'u32', older(true));
  def(0x00625020, 2, 'u32', (R, t, team, who) => {
    const E = R.sp;
    who = u32(who);
    save(R, E - 8, 'ebx', 'esi');
    const r = regs(R, { ebx: u32(t), esi: who }), c = caller(R, E - 0x10, r);
    if (nat_(c, who) === 0) { h('5036'); return lo(r.eax, 0); }
    save(R, E - 0x10, 'edi');
    c.esp = E - 0x14;
    if (i16(c.X(nat_(c, who), 0xc)) <= 0x186a) return lo(r.eax, 0);
    h('5059');
    const m = R.m, X = u32(E - 8);
    team = u32(team);
    save(R, E - 0x14, 'ebp');
    c.esp = E - 0x18;
    const bp = r.ebp, n = i16(c.X(nat_(c, who), 0x10)) + 0x352;
    r.edi = team; r.ebp = u32(n);
    const rep = i16(c.A(0x00754570, team));
    r.ebp = bp;
    c.esp = E - 0x14;
    if (n <= rep || i8(c.x(who, 0x174)) <= 0xa || i8(c.x(who, 0x16c)) <= 6 || c.A(0x00982790, RND, 2) === 0) return lo(r.eax, 0);
    h('50bc');
    const other = r.ebx = c.A(0x00624230, t, team, who, 0);
    if (other === 0 || m.u32(u32(team + 0x9c)) === 0 || c.A(0x004027d0, team, 0) === 0) return lo(r.eax, 0);
    h('50e4');
    c.A(0x006159d0, team, 0x1f4);
    if (c.A(0x00753030, team) === 0) return lo(r.eax, 0);                 // untested
    h('50fb');
    m.w8(u32(X + 3), 0); m.w8(X, 0x1f); m.w8(u32(X + 2), 0xa); m.w32(u32(X + 4), other); m.w8(u32(X + 1), 3);
    c.A(0x00722030, who);
    c.A(0x00761e90, c.under([X], () => c.A(0x00722030, who)), X);
    return lo(r.eax, 1);
  });

  // 00635f60, 00643390 (thiscall on a person): his closest friend and his
  // rival at the club (00632d20, 00636440), 0 without a contract
  const mate = (cast, f) => (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'esi');
    const r = regs(R, { esi: t }), c = caller(R, E - 8, r);
    const reg = r.ebx = c.A(PART, null, m.u8(0x00d0d319));
    if (cast && c.A(0x00722050, t) === 0) { h('5f8f'); return 0; }      // untested
    if (c.X(t, 0x98) === 0) { h('5f8f'); return 0; }                    // untested
    save(R, E - 8, 'edi');
    c.esp = E - 0xc;
    const tm = c.X(t, 0x98);
    const cl = r.edi = m.i8(u32(tm + 0x60)) > 0 ? c.X(u32(tm + 0x58), 0x24, 0) : 0;
    if (cl === 0) { h('5fb7'); return 0; }                              // untested
    if (!cast && c.A(0x00722050, t) === 0) { h('33da'); return 0; }     // untested
    const deal = c.X(t, 0xe4, cl);
    if (deal === 0) { h('5fca'); return 0; }                            // untested
    return c.A(f, reg, c.under([cl, deal], () => c.A(0x00722050, t)), cl, deal);
  };
  def(0x00635f60, 0, 'u32', mate(true, 0x00632d20));
  def(0x00643390, 0, 'u32', mate(false, 0x00636440));

  // 00636440 (thiscall; a player, his club, his contract there; ret 0xc):
  // whom of the club he may see as his rival: the best figure by their
  // reputation, characters and the matches of this season
  def(0x00636440, 3, 'u32', (R, t, p, cl, deal) => {
    const m = R.m, E = R.sp, S = u32(E - 0x38), F = frame(m, S);
    p = u32(p); cl = u32(cl); deal = u32(deal);
    F.w(0x28, 0); F.w(0x1c, 0xffffd8f0); F.b(0x13, 0);
    save(R, E - 0x28, 'esi');
    const r = regs(R, {}), c = caller(R, E - 0x2c, r);
    const part = r.esi = c.A(PART, null, m.u8(0x00d0d30c));
    if (part === 0 || m.u32(u32(part + 8)) === 0 || c.A(0x007ce5f0, m.u32(u32(part + 8))) === 0) no(0x00636a76);
    save(R, E - 0x2c, 'ebx', 'ebp', 'edi');
    c.esp = S;
    const hist = r.ebx = c.A(0x007ce5f0, m.u32(u32(part + 8)));
    r.edi = p;
    F.w(0x18, hist);
    if (p === 0 || cl === 0 || hist === 0) { h('64c3'); return 0; }     // untested
    r.ebp = cl;
    const own = vb(m, p, 4), known = v => ((m.u8(u32(v + 0x10)) >>> 3) & 1) !== 0;
    if (!known(own)) { h('64c3:0'); return 0; }
    const id = m.i32(u32(own + 8));
    r.esi = u32(id);
    const days = i32(c.A(0x00975770, DATE, c.X(own, 0xa0)));
    r.esi = 0x1c;
    if (days < id % 0x1c + 0xe) { h('64c3:1'); return 0; }
    if (m.u32(u32(cl + 0x20)) !== 0) { h('64c3:2'); return 0; }             // untested
    const pl = x => c.A(0x00722050, x);
    const fig = r.esi = c.A(0x007cb1f0, pl(own));
    if (fig === 0) { h('64c3:3'); return 0; }                         // untested
    const mine = c.A(0x00635f60, own);
    const K = 0x00ab6e90, dl = m.u32(K), dh = m.u32(K + 4);
    const figure = (x, k) => c.D(0x007c97a0, x, k, 5, dl, dh);
    F.w(0x2c, mine);
    wf32(m, u32(S + 0x3c), figure(fig, 0));
    const x1 = figure(fig, 0x1f);
    const few = f32(m, 0x00adb5d0), fifth = f64(m, 0x00ab6eb0);
    const mean = () => c.D(0x007cb100, hist, 1);
    let better = false;
    if (f32(m, u32(S + 0x3c)) > few) {
      h('657e');
      w64(m, u32(S + 0x20), x1);
      better = x1 > fifth + mean();
      if (better) { h('65a2'); F.b(0x13, 1); }
    }
    let best = -10000, rival = 0;
    for (let k = 0; ; k++) {
      F.w(0x20, k);
      if (i16(k) >= m.i16(u32(cl + 0x64))) break;
      r.ebx = lo(r.ebx, 0);
      let seen = false;
      const e = c.X(u32(cl + 0x5c), 0x24, k);
      if (e === 0) continue;
      const q = r.esi = vb(m, e, 4);
      if (q === 0 || pl(q) === 0 || c.X(pl(q), 0x80) === 0 || c.x(q, 0x144) !== 0) continue;
      if (q === c.A(0x007ce5c0, own) || c.x(own, 0x1a8, q) !== 0) continue;
      if (c.A(0x007ce5c0, q) !== 0 && c.A(0x007ce5c0, q) === mine) continue;
      if (!known(q) || deal === 0 || pl(q) === 0 || i16(c.X(pl(q), 0x10)) <= 0x109a) continue;
      const w = m.i16(u32(cl + 0x48)), x = pl(q);
      r.ebp = lo16(r.ebp, w);
      if (i16(c.X(x, 0x10)) <= w - 0x6d6) { r.ebp = cl; continue; }
      const f = c.x(q, 0x154) !== 0 || i16(c.X(pl(q), 4)) <= 0x64 ? 0 : c.A(0x007cb1f0, pl(q));
      if (f === 0) { r.ebp = cl; continue; }
      r.ebp = f;
      wf32(m, u32(S + 0x3c), figure(f, 0));
      wf32(m, u32(S + 0x14), figure(f, 0x1f));
      let v = i16(c.X(pl(q), 0x10));
      r.ebp = u32(v);
      const add = n => { v = v + n | 0; r.ebp = u32(v); };
      if (f32(m, u32(S + 0x3c)) > few && better) {
        h('677b');
        const y = f32(m, u32(S + 0x14));
        w64(m, u32(S + 0x30), y);
        if (y < mean() - fifth) { h('67a5'); add(0x3e8); seen = true; } else {
          w64(m, u32(S + 0x30), y);
          if (y < mean() - f64(m, 0x00adb5f0)) { h('67d7'); add(0x1f4); seen = true; }
        }
        r.ebx = lo(r.ebx, seen ? 1 : 0);
      }
      if (c.x(own, 0x1a4, q) !== 0) { h('67f8'); add(0x4e2); }              // untested
      const pb = k_ => i8(c.x(pl(q), k_)), qb = k_ => i8(c.x(q, k_)), ob = k_ => i8(c.x(own, k_)), op = k_ => i8(c.x(pl(own), k_));
      if (pb(0xd0) <= 3) { h('6813'); add(0x4b); } else if (pb(0xd0) <= 5) { h('682d'); add(0x32); }
      if (qb(0x174) <= 5) { h('683e'); add(0xfa); } else if (qb(0x174) >= 0x10) { h('6854'); add(-0x64); }
      if (ob(0x168) >= 0xe && op(0x15c) >= 0xe && op(0xec) <= 8 && op(0xe4) <= 8 && qb(0x168) <= 8 && pb(0x15c) <= 8
        && pb(0xec) >= 0xe && pb(0xe4) >= 0xe) { h('691b'); add(0xbb8); seen = true; r.ebx = lo(r.ebx, 1); }
      const odds = n => { h('odds:' + n); add(n); seen = true; r.ebx = lo(r.ebx, 1); };
      if (ob(0x174) >= 0xf && ob(0x17c) <= 8 && qb(0x174) <= 8 && qb(0x17c) <= 8 && c.x(own, 0x1a4, q) === 0) odds(0xed8);
      if (ob(0x174) <= 8 && ob(0x17c) <= 8 && qb(0x174) >= 0xf && qb(0x17c) <= 8 && c.x(own, 0x1a4, q) === 0) odds(0xdac);
      add((m.i32(u32(own + 8)) + m.i32(u32(q + 8)) | 0) % 0x1f4);
      const s = i8(c.x(deal, 0x20));
      h('6a21:' + s);
      if (s === 1) add(0x2ee); else if (s === 2) add(0x12c); else if (s === 3) add(0x96);
      if (seen && v > best) { h('6a49'); rival = q; best = v; F.w(0x28, q); F.w(0x1c, v); }
      r.ebp = cl;
    }
    return rival;
  });

  // 0063df80, 0063e720 (thiscall; a player, his contract, the club, the new
  // player, a byte; ret 0x14): he is afraid for his place, or does not want
  // the new one: a figure, never one in the recorded steps
  const worry = (E_, pushes, bit, kind, extra, more) => (R, t, q, deal, cl, p, f) => {
    const m = R.m, E = R.sp;
    t = u32(t); q = u32(q); deal = u32(deal); cl = u32(cl); p = u32(p);
    save(R, E - E_, 'ebx', 'ebp', 'esi', 'edi');
    m.w32(u32(E - 4), t);
    const r = regs(R, { ebx: t, ebp: t }), c = caller(R, E - E_ - 0x10, r);
    const part = c.A(PART, null, m.u8(0x00d0d315));
    if (pushes) m.w32(u32(E - 0xc), part);
    r.edi = deal;
    const out = () => lo(r.eax, 0);
    if (deal === 0 || cl === 0 || q === 0) { h('e12a'); return out(); } // untested
    r[pushes ? 'ebx' : 'ebp'] = cl;
    r.esi = q;
    const say = last => { c.A(0x00634aa0, t, q, cl, 0, bit, last); return lo(r.eax, 1); };
    if ((f & 0xff) === 2) {
      h(pushes ? 'e934' : 'e0b9');                                          // untested
      if ((m.u32(u32(deal + 0x2c)) & bit) !== 0) return out();
      c.A(0x00764ef0, deal, 0, bit);
      return say(1);
    }
    if ((f & 0xff) === 0) {
      h(pushes ? 'e96a' : 'e0ed');                                          // untested
      if ((m.u32(u32(deal + 0x2c)) & bit) === 0) return out();
      c.A(0x007630c0, deal, 0, bit);
      c.A(0x0052c560, deal, 5);
      return say(0);
    }
    if ((f & 0xff) !== 1) return out();                                     // untested
    if ((m.u32(u32(deal + 0x2c)) & bit) !== 0) { h('dfd5'); return out(); }                       // untested
    if (c.a(0x007630f0, deal, 0, bit) === 0 || c.a(0x00634ca0, t, q, deal, cl, kind, 0) !== 0) return out();
    const own = vb(m, q, 4);
    if (extra) {
      if (c.x(q, 0x44) !== 0) return out();
      r.ebx = own;
      const lim = (i8(c.x(own, 0x170)) + 6) * 5;
      r.ebp = u32(lim);
      if (i32(c.X(own, 0x1cc, 0)) < lim) return out();
      r.ebp = p;
    }
    const g = i16(c.X(p, 0x10)) + 0x2ee;
    r.ebx = u32(g);
    if (g < i16(c.X(q, 0x10))) return out();
    const n = r.ebx = c.A(0x00982790, RND, 4);
    if (i8(c.x(own, 0x170)) >= 0xa - i32(n)) return out();
    h(more === 0x0063e05f ? 'e05f' : 'e851');
    const n2 = r.ebx = c.A(0x00982790, RND, 4);
    if (more === 0x0063e05f) {
      if (i8(c.x(own, 0x17c)) >= 0xa - i32(n2)) return out();
      h('e093');                                                            // untested
      c.A(0x00764ef0, deal, 0, bit);
      return say(1);
    }
    r.ebx = u32(i32(n2) + 0xa);
    if (i8(c.x(own, 0x17c)) >= i32(n2) + 0xa) return out();
    h('e881');                                                              // untested
    r.ebx = 0;
    c.A(0x00764ef0, deal, 0, 1);
    const SAME = 0x007ce5c0, his = () => vb(m, p, 4), M = u32(E - 0x1c + 0x10);
    c.A(0x0061f5f0, part, ...(() => {
      const b = c.under([0x16, 0x64], () => c.A(SAME, his()));
      return [c.under([b, 0x16, 0x64], () => c.A(SAME, own)), b, 0x16, 0x64];
    })());
    if (c.A(SAME, his()) !== 0) {
      m.w8(u32(M + 3), 0); m.w32(u32(M + 4), 0); m.w8(u32(M + 1), 0); m.w8(M, 0x56); m.w8(u32(M + 2), 0xa);
      m.w32(u32(M + 4), c.A(SAME, his()));
      m.w8(u32(M + 1), 3); m.w8(u32(M + 3), 0x18);
      c.A(0x00761e90, vb(m, q, 8), M);
    }
    return say(1);
  };
  def(0x0063df80, 5, 'u32', worry(4, false, 4, 0x47f, false, 0x0063e05f));
  def(0x0063e720, 5, 'u32', worry(0xc, true, 1, 0x43f, true, 0x0063e851));

  // 0064c2a0: a message's number; 0064c2c0 (1 to free it; ret 4) its end
  def(0x0064c2a0, 0, 'u32', R => lo16(eaxIn(R), 0xcb));
  def(0x0064c2c0, 1, 'u32', ending(0x0064c2e0, (c, t) => c.A(DELETE, null, t)));

  // 0076a7f0 (thiscall on a player; another; ret 4): al = 1 when the other,
  // not below him in reputation, plays where he does (0071d670 of their
  // positions, 0071e9d0), both at three places at most (0071eb20)
  def(0x0076a7f0, 1, 'u32', (R, t, q) => {
    const E = R.sp;
    t = u32(t); q = u32(q);
    save(R, E - 0x10, 'esi', 'edi');
    const r = regs(R, { edi: q, esi: t }), c = caller(R, E - 0x18, r);
    const out = v => lo(r.eax, v), at_ = x => c.X(x, 0x80);
    if (q === 0 || t === q || at_(t) === 0 || at_(q) === 0) { h('a8b0'); return out(0); }
    if (i8(c.a(0x0071eb20, at_(t))) > 3 || i8(c.a(0x0071eb20, at_(q))) > 3) { h('a8b0:3'); return out(0); }
    save(R, E - 0x18, 'ebx');
    c.esp = E - 0x1c;
    const b0 = r.ebx, a = i16(c.X(q, 0x10));
    r.ebx = lo16(b0 || 0, a);
    const b = i16(c.X(t, 0x10));
    r.ebx = b0;
    c.esp = E - 0x18;
    if (a < b) { h('a8b0:rep'); return out(0); }
    h('a86f');
    const A1 = u32(E - 0x10), A2 = u32(E - 8);
    const x = c.A(0x0071e9d0, c.under([A1], () => at_(q)), A1);
    const y = c.under([x], () => c.A(0x0071e9d0, c.under([A2], () => at_(t)), A2));
    return out(c.a(0x0071d670, y, x) !== 0 ? 1 : 0);
  });
  // 0071eb20 (thiscall on his ratings): how many places are at 20
  def(0x0071eb20, 0, 'u32', (R, t) => {
    const m = R.m;
    t = u32(t);
    save(R, R.sp, 'ebx');
    let n = 0;
    for (const k of [0xc, 0x16, 0x15, 0x17, 0xd, 0xe, 0xf, 0x10, 0x11, 0x12]) if (m.u8(u32(t + k)) === 0x14) n++;
    return lo(eaxIn(R), n);
  });
  // 0071d670 (thiscall on positions; others; ret 4): al = 1 when the place
  // and the side of the others are among them
  def(0x0071d670, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp, mine = m.u16(u32(u32(t) + 4)), v = m.u16(u32(u32(x) + 4));
    m.w32(u32(E - 4), t);
    save(R, E - 4, 'ebx');
    m.w8(u32(E - 1), 0);
    let place = false;
    if ((v & 1) !== 0) { h('d684'); if ((mine & 1) !== 0) return lo(v, 1); }             // untested
    else if ((v & 2) !== 0) { h('d695'); place = (mine & 6) !== 0; }                     // untested
    else if ((v & 4) !== 0) { h('d69f'); place = (mine & 6) !== 0; }
    else if ((v & 8) !== 0) { h('d6a9'); place = (mine & 8) !== 0 || (mine & 0x30) === 0x10; }              // untested
    else if ((v & 0x10) !== 0) { h('d6c2'); place = (mine & 0x38) !== 0 && (mine & 0x60) !== 0x60; }        // untested
    else if ((v & 0x20) !== 0) { h('d6db'); place = (mine & 0x30) !== 0 && (mine & 0x40) === 0; }           // untested
    else if ((v & 0x40) !== 0) { h('d6ef'); place = (mine & 0x40) !== 0; }
    let side = false;
    if ((v & 0x80) !== 0) { h('d6fb'); side = (mine & 0x80) !== 0; }                     // untested
    else if ((v & 0x700) !== 0) side = (mine & 0x700) !== 0;
    else if ((v & 0x800) !== 0) { h('d733'); side = (mine & 0x800) !== 0; }              // untested
    if (side) m.w8(u32(E - 1), 1);
    return lo(v, place && side ? 1 : 0);
  });

  // 00724ee0 (thiscall on a person; an answer; ret 4): the other players of
  // his team whose friend (00635f60) he is
  def(0x00724ee0, 1, 'u32', (R, t, out) => {
    const m = R.m, E = R.sp, S = u32(E - 0x38), F = frame(m, S), LIST = u32(S + 0x14), VT = 0x00ab5f4c;
    t = u32(t);
    const done = seh(R, E, 0x00a73350);
    try {
      save(R, E - 0x28, 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: 0, esi: VT, edi: t }), c = caller(R, S, r);
      F.w(0x14, VT); F.w(0x18, 0); F.h(0x1c, 0);
      F.w(0x34, 0);
      F.w(0x20, 0x00bf6760); F.w(0x24, 0); F.w(0x28, 0);
      F.b(0x34, 1);
      const team = c.X(t, 0x98);
      if (team !== 0 && u32(out) !== 0) {
        r.ebx = u32(out);
        c.A(0x00756000, team, LIST);
        for (let k = 0; ; k++) {
          F.w(0x3c, k);
          if (i16(k) >= i16(F.rh(0x1c))) break;
          const e = r.esi = c.X(LIST, 0x24, k);
          if (e === 0 || e === c.A(0x00a40114, null, t, 0, 0x00d0b6d4, 0x00d0b704, 0)) continue;
          const g = r.esi = c.A(0x00635f60, vb(m, e, 4));
          if (g === t) {
            h('4fa6');
            F.w(0x24, g);
            const why = c.A(0x00635ff0, g, t);
            F.w(0x28, why);
            F.w(0x10, u32(S - 0xc));
            c.X(u32(out), 4, 0x00bf6760, g, why);
          }
        }
        r.esi = VT;
      } else h('4fed');                                                 // untested
      const a = F.r(0x18);
      F.w(0x14, VT);
      if (a !== 0) c.A(FREE, null, a);
      return r.eax;
    } finally { done(); }
  });
  // 00756000 (thiscall on a team; a list; ret 4): the players of its clubs
  // (not those of slot 0x144) put into the list
  def(0x00756000, 1, 'u32', (R, t, list) => {
    const m = R.m, E = R.sp, I = u32(E - 8);
    t = u32(t); list = u32(list);
    save(R, E - 8, 'esi');
    m.w32(u32(E - 4), t);
    m.w8(I, 0);
    if (m.i8(u32(t + 0x60)) <= 0) no(0x007560a0);
    save(R, E - 0xc, 'ebx', 'ebp', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, E - 0x18, r);
    for (let i = 0; i < m.i8(u32(t + 0x60)); m.w8(I, ++i)) {
      const cl = r.ebx = c.X(u32(t + 0x58), 0x24, m.u32(I));
      if (cl === 0 || m.i16(u32(cl + 0x64)) <= 0) continue;
      r.ebp = u32(cl + 0x5c);
      for (let k = 0; i16(k) < m.i16(u32(cl + 0x64)); k++) {
        r.edi = k;
        const e = r.esi = c.X(r.ebp, 0x24, k);
        if (e !== 0 && c.x(vb(m, e, 4), 0x144) === 0) c.X(list, 4, e);
      }
      r.esi = t;
    }
    return lo16(list, m.u16(u32(list + 8)));
  });
  // 007560b0 (thiscall on a team; a player, a place for a byte; ret 8): ax =
  // how many good players it has, the byte how many of them play where he
  // does
  def(0x007560b0, 2, 'u32', (R, t, p, out) => {
    const m = R.m, E = R.sp, N = u32(E - 0x14), I = u32(E - 0x10), L = u32(E - 0xc), CL = u32(E - 8);
    t = u32(t); p = u32(p); out = u32(out);
    save(R, E - 0x14, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t, edi: 0 }), c = caller(R, E - 0x20, r);
    m.w32(u32(E - 4), t);
    m.w32(N, 0);
    const a = c.A(0x00752b10, t, 0);
    if (a === 0) no(0x007560d2);
    const v = m.i16(u32(a + 0x48));
    m.w32(CL, v);
    const lim = c.ftol(0x00756100, v * f64(m, 0x00ae87d8));
    m.w8(out, 0);
    r.ebx = lo(r.ebx || 0, 0);
    m.w8(I, 0);
    m.w32(L, lim);
    if (m.i8(u32(t + 0x60)) <= 0) no(0x0075623b);
    save(R, E - 0x20, 'ebp');
    c.esp = E - 0x24;
    for (let i = 0; i < m.i8(u32(t + 0x60)); m.w8(I, ++i)) {
      r.esi = t;
      const cl = r.edi = c.X(u32(t + 0x58), 0x24, m.u32(I));
      m.w32(CL, cl);
      if (cl === 0) continue;
      r.ebx = u32(cl + 0x5c);
      for (let k = 0; i16(k) < m.i16(u32(cl + 0x64)); k++) {
        r.ebp = k; r.edi = cl;
        const e = r.esi = c.X(u32(cl + 0x5c), 0x24, k);
        if (e === 0) continue;
        const q = vb(m, e, 4);
        if (c.x(q, 0x144) !== 0 || c.X(e, 0x80) === 0 || c.x(e, 0x68) !== 0 || c.x(e, 0x6c) !== 0 || c.A(0x00722050, q) === 0) continue;
        const g = r.edi = c.A(0x00722050, q);
        if (i16(c.X(e, 0x10)) <= i16(lim) && i16(c.X(e, 4)) * 0x32 <= i16(lim)) continue;
        m.w32(N, m.u32(N) + 1);
        if (c.a(0x0076a7f0, g, p) !== 0) { h('61fe'); m.w8(out, m.u8(out) + 1); }
      }
    }
    return lo16(r.eax, m.u16(N));
  });
  // 00752630 (thiscall; a standing, three places; ret 0x10): how many good
  // players a team of it has (at most, wants, at least)
  def(0x00752630, 4, 'u32', (R, t, rep, a, b, x) => {
    const m = R.m;
    rep = i32(rep);
    const k = rep < 0x9c4 ? 0 : rep < 0x1482 ? 1 : rep < 0x1c52 ? 2 : 3;
    h('2677:' + k);                                                     // 0: untested
    m.w8(a, [0x19, 0x1a, 0x1c, 0x1e][k]);
    m.w8(x, [0x1e, 0x20, 0x23, 0x28][k]);
    m.w8(b, k === 0 ? 0x12 : 0x14);
    return u32(a);
  });

  // ---- the fans' favourites and whom they do not like (a team's list +0x64) -----------------

  // 007530f0 (thiscall on a team; an entry; ret 4): taken out; 007531b0 (a
  // kind, a person; ret 8) found
  def(0x007530f0, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp, I = u32(E - 4);
    t = u32(t);
    m.w32(I, t);
    save(R, E - 4, 'ebx', 'ebp');
    const r = regs(R, { ebp: t }), c = caller(R, E - 0x14, r);
    r.ebx = lo(r.ebx || 0, 0);
    m.w8(I, 0);
    if (m.i8(u32(t + 0x6c)) <= 0) { h('313c'); return r.eax; }          // untested
    save(R, E - 0xc, 'esi', 'edi');
    const l = r.esi = u32(t + 0x64);
    for (let i = 0; i < m.i8(u32(t + 0x6c)); m.w8(I, ++i), r.ebx = lo(r.ebx, i)) {
      r.edi = m.u32(I);
      if (c.X(l, 0x1c, m.u32(I)) === u32(x)) { h('312e'); return c.X(l, 0x10, r.edi, 1, 1); }
    }
    return lo(r.eax, m.u8(u32(t + 0x6c)));
  });
  def(0x007531b0, 2, 'u32', (R, t, k, who) => {
    const m = R.m, E = R.sp, I = u32(E - 4);
    t = u32(t); who = u32(who);
    m.w32(I, t);
    save(R, E - 4, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { edi: t, ebp: who, esi: u32(t + 0x64) }), c = caller(R, E - 0x14, r);
    r.ebx = lo(r.ebx || 0, 0);
    m.w8(I, 0);
    for (let i = 0; i < m.i8(u32(t + 0x6c)); m.w8(I, ++i), r.ebx = lo(r.ebx, i)) {
      const x = c.X(u32(t + 0x64), 0x1c, m.u32(I));
      if (m.u32(u32(x + 4)) === who && m.u8(x) === (k & 0xff)) { h('31e7'); return x; }
    }
    return 0;
  });
  // 007535d0, 00753760 (thiscall on a team; a person, how much, a byte; ret
  // 0xc): he is more or less liked: an entry of the kind 1 or 2 made, the
  // other's figure lowered
  const liked = (mine, other) => (R, t, who, n) => {
    const m = R.m, E = R.sp, X = u32(E - 8);
    t = u32(t); who = u32(who); n = u32(n);
    save(R, E - 0xc, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebx: who, esi: t }), c = caller(R, E - 0x1c, r);
    const a = r.ebp = c.A(0x007531b0, t, mine, who);
    const b = r.edi = c.A(0x007531b0, t, other, who);
    const put_ = v => {
      m.w8(u32(X + 2), v); m.w8(u32(X + 3), 0); m.w8(X, mine); m.w8(u32(X + 1), 3);
      return c.X(u32(t + 0x64), 4, m.u32(X), who);
    };
    if (a !== 0) {
      // an entry of the kind is there: more of it, up to 100, less what the
      // other kind says of him; the smaller of the two goes, or both
      h('37' + (mine === 1 ? '5f7' : '787'));
      const v = Math.min(m.i8(u32(a + 2)) + i8(n), 0x64);
      m.w8(u32(a + 2), v);
      if (b === 0) return r.eax;
      const x = i8(v), y = m.i8(u32(b + 2));
      r.ebx = u32(x - y);
      if (x === y) { h('37b7'); c.A(0x007530f0, t, a); return c.A(0x007530f0, t, b); }
      if (x > y) { h('37d5'); m.w8(u32(a + 2), x - y); return c.A(0x007530f0, t, b); }
      h('37ec');
      m.w8(u32(b + 2), y - x);
      return c.A(0x007530f0, t, a);
    }
    if (b === 0) {
      h('3855');
      const L = u32(t + 0x64), len = () => m.i8(u32(t + 0x6c));
      if (len() > 0x64) {
        // too many: ten of these kinds taken out                          // untested
        h('385c');
        m.w8(X, 0); m.w8(u32(E - 9), 0);
        r.ebx = 0;
        for (let i = 0; i < len() && m.i8(u32(E - 9)) < 0xa; m.w8(X, ++i), r.ebx = lo(r.ebx, i)) {
          const k = r.ebp = m.u32(X);
          r.edi = L;
          const x = c.X(L, 0x1c, k);
          if (x === 0 || (m.u8(x) !== 1 && m.u8(x) !== 2)) continue;
          c.X(L, 0x10, k, 1, 1);
          i--;
          m.w8(u32(E - 9), m.u8(u32(E - 9)) + 1);
        }
        r.ebx = who;
      }
      return put_(n);
    }
    const v = i8(m.u8(u32(b + 2)) - n);
    m.w8(u32(b + 2), v);
    if (v === 0) { h('37da'); return c.A(0x007530f0, t, b); }
    if (v > 0) { h('38e4'); return r.eax; }
    put_(-v);
    return c.A(0x007530f0, t, b);
  };
  def(0x007535d0, 3, 'u32', liked(1, 2));
  def(0x00753760, 3, 'u32', liked(2, 1));

  // ---- small ones, again ------------------------------------------------------------------

  // 0072edd0 (thiscall on a list; a place, two bytes; ret 0xc): an entry
  // taken out: the last one put in its place, then slot 0x10 again
  def(0x0072edd0, 3, 'u32', (R, t, i, a, keep) => {
    const m = R.m, E = R.sp;
    t = u32(t); i = i32(i);
    const n = m.i32(u32(t + 8)) - 1;
    save(R, E, 'esi');
    if ((keep & 0xff) === 0 && i !== n) {
      h('ede7');
      save(R, E - 4, 'ebx', 'edi');
      const l = m.u32(u32(t + 4)), x = m.u32(u32(l + 4 * n)), y = m.u32(u32(l + 4 * i));
      m.w32(u32(l + 4 * i), x);
      m.w32(u32(m.u32(u32(t + 4)) + 4 * n), y);
      m.w32(u32(E + 0xc), 1); m.w32(u32(E + 8), 1);
      const k = u32(m.u32(u32(t + 8)) - 1);
      m.w32(u32(E + 4), k);
      return V(R, E, regs(R, { eax: k }), t, 0x10, k, 1, 1);
    }
    if (i < n) no(0x0072ee25);
    m.w32(u32(t + 8), n);
    return u32(i);
  });
  // 0076cdd0 (thiscall on a player; a team, a byte, a byte; ret 0xc), 0079acd0
  // (on his list +0x84): the entry of the kinds of 00787ae0 for the
  // competition is the new team's
  def(0x0076cdd0, 3, 'u32', (R, t, a, b, x) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const slot = u32(t + m.u32(u32(m.u32(u32(t + 4)) + 8)) + 0x84), c = caller(R, E - 4, regs(R, { esi: t }));
    if (m.u32(slot) === 0) {
      h('cde4');
      const o = c.A(0x009740c0, null, 0xc);
      if (o !== 0) { m.w32(o, 0x00c124e4); m.w32(u32(o + 4), 0); m.w8(u32(o + 8), 0); }
      m.w32(slot, o);
      if (o === 0) no(0x0076ce23);
    }
    return c.A(0x0079acd0, m.u32(slot), a, b, x);
  });
  def(0x0079acd0, 3, 'u32', (R, t, a, b, x) => {
    const m = R.m, E = R.sp, I = u32(E - 0xc);
    t = u32(t);
    save(R, E - 0xc, 'ebx', 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, E - 0x18, r);
    const n = i8(m.u8(u32(t + 8)) - 1);
    r.ebx = lo(r.ebx || 0, n);
    m.w8(u32(E - 5), 0); m.w8(u32(E - 6), 0); m.w32(u32(E - 4), 0); m.w8(u32(E - 7), 0); m.w8(u32(E - 8), 0xff);
    m.w8(I, n);
    for (let i = n; i > -1; m.w8(I, --i), r.ebx = lo(r.ebx, i)) {
      const e = r.edi = c.X(t, 0x1c, m.u32(I));
      if (c.a(0x00787ae0, e) === 0 || m.u8(u32(e + 2)) !== (b & 0xff)) { h('ad24'); continue; }
      m.w8(e, x);
      m.w32(u32(e + 4), a);
      m.w8(u32(e + 3), 0);
      return lo(r.eax, x);
    }
    // none: one more
    h('ad2f');
    m.w8(u32(E - 6), b); m.w8(u32(E - 8), x); m.w8(u32(E - 7), 1); m.w8(u32(E - 5), 0);
    return c.X(t, 4, m.u32(u32(E - 8)), a);
  });
  // 0079a460 (0076a6f0 of the object itself, jumped to), 0079a520 (his
  // figure 0x40), 0099bda0, 007bb780
  jump(0x0079a460, 0x0076a6f0, 0, (m, t) => u32(t - m.u32(u32(t - 4)) - 0x38));
  def(0x0079a520, 0, 'u32', (R, t) => V(R, u32(R.sp - 8), regs(R, {}), u32(t - 0xdc), 0x18, 0x40));
  def(0x0099bda0, 0, 'u32', (R, t) => R.m.u32(u32(u32(t) + 0x10)));
  def(0x007bb780, 0, 'u32', (R, t) => { const k = R.m.u8(u32(u32(t) + 0x8d)); return k === 7 || k === 0xb ? 1 : 0; });

  const api = { PORTS: P, SPEC, HIT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMGameDayMov = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
