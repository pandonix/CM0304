// W2-TR2: the transfer and contract stops of the W2b samples: a new contract
// with his own club signed (006db410's other half), a contract or a transfer
// refused, a player moved between his club's lists by his new standing, a
// person's worth when he is on loan or past his best, and what is under them,
// ported from cm0304.exe 4.1.5 by the disassembly (docs/game-day.md, W2-TR2).
// The blocks that game-day-trn.js, game-day-mov.js and game-day-med.js had
// left out are in those files.
//
//   006c3fc0  is there room for him in the club's rules   006c4170  can the club pay (008084f0)
//   006d1640  he signs: the message 00554f10, the contract put in (00760e50, 0078ddf0, 007628e0)
//   007696a0  what he makes of the club's word            006bfb00  his spirits
//   006c2bd0, 006c2c80  his nation, the club's share of players of its own
//   00584510, 005889a0, 0064c380, 0064c390, 0064c3d0  the message of a move on a later day
//   006c7c90  that day kept                               00650100  who is told
//   006d13f0, 00583250  an offer that is off (written, not reached)
//   00585b20, 0058be00, 006ac3a0, 006a98d0, 006aa090  a share of the fee for a club of before; records
//   00468630, 007e37a0  a stage's last day                00676f30, 006a6450  the staff's lists
//   00648da0, 00648f80, 00554cc0, 00584890  the messages of a refusal (written, not reached)
//   00822390, 004efe90, 004c45b0, 007538f0, 0052ffb0  lists; the rest are one-liners
//
// Conventions as in game-day-sm1.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call (`at` / `vat`) with the callee-saved registers the
// original holds then (R.regs). Branches the recorded calls do not take are
// marked untested (h(...) labels: the block's address).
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

  // the branches taken (labels; read by src/test/game-day-tr2.test.js)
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
    R.m.w32(u32(esp - 4), ra);
    saveReg(R, u32(esp - 8), 'ebp');
    return ftol(x);
  }

  const NEW = 0x009740c0, FREE = 0x00a3ff52, ALLOC = 0x00a401f0, QSORT = 0x00a4010e, DATE = 0x00d54f98, DATE_VT = 0x00ab53bc;
  const STR_VT = 0x00adb57c, PART = 0x009824d0, RNG = 0x00eee510;
  const RAND = 0x00982790, DAYS = 0x00975770;
  // a call's arguments with zeros after them
  const zeros = n => new Array(n).fill(0);
  // the callee-saved registers pushed one after another below `a`
  const save = (R, a, ...names) => names.forEach((n, i) => saveReg(R, u32(a - 4 - 4 * i), n));
  const NONE = 0xffffffff;

  const DELETE = 0x009740b0, PEOPLE = 0x00d54efc, CLUBS = 0x00d54ec8;

  // the first club behind an entry's +0x58 list (its count at +0x60), or 0
  const first = (c, m, o) => (m.i8(u32(o + 0x60)) > 0 ? c.X(u32(o + 0x58), 0x24, 0) : (c.r.eax = 0));

  // ---- messages -----------------------------------------------------------------

  // 00648da0, 00648f80 (thiscall): the empty messages of a contract refused
  // (0x30 bytes) and of an offer below what he may be paid (0x34)
  def(0x00648da0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, E - 4, regs(R, { esi: t }));
    c.A(0x0074b770, t);
    for (const k of [0x20, 0x28, 0x24]) m.w32(u32(t + k), 0);
    m.w32(t, 0x00bf9be4); m.w32(u32(t + 4), 0x00bf9bd4);
    m.w8(u32(t + 0x2f), 1);
    return t;
  });
  def(0x00648f80, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, E - 4, regs(R, { esi: t }));
    c.A(0x0074b770, t);
    m.w32(t, 0x00bf9f94); m.w32(u32(t + 4), 0x00bf9f88);
    m.w8(u32(t + 0x2c), 0); m.w8(u32(t + 0x2d), 0);
    m.w32(u32(t + 0x30), 0);
    return t;
  });

  // 00554cc0 (thiscall on such a message; a person, a club, a word, two
  // bytes and a dword or 0; ret 0x10)
  def(0x00554cc0, 4, 'none', (R, t, who, club, w, p) => {
    const m = R.m;
    t = u32(t); p = u32(p);
    m.w32(u32(t + 0x20), who);
    m.w16(u32(t + 0x28), w);
    m.w32(u32(t + 0x24), club);
    if (p === 0) { h('4cf0'); return; }                                 // untested
    m.w8(u32(t + 0x2c), m.u8(p));
    m.w8(u32(t + 0x2d), m.u8(u32(p + 1)));
    m.w32(u32(t + 0x30), m.u32(u32(p + 4)));
  });

  // 00584890 (thiscall on a message of 00648da0; a person, a club, three
  // bytes; ret 0x14): filled; +0x2f: does he stand high enough (007237a0)
  // with the club's manager for half the club's standing
  def(0x00584890, 5, 'none', (R, t, who, club, a, b, d) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); club = u32(club);
    save(R, E, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, E - 4, r);
    m.w32(u32(t + 0x20), who);
    m.w32(u32(t + 0x24), club);
    m.w8(u32(t + 0x2c), a);
    m.w32(u32(t + 0x28), who !== 0 ? c.A(0x00723c90, who) : 0);
    m.w8(u32(t + 0x2d), b);
    m.w8(u32(t + 0x2e), d);
    const team = () => c.A(0x0074d2e0, m.u32(u32(t + 0x24)));
    let far = 1;
    if (c.x(m.u32(u32(t + 0x20)), 0x138) !== 0 && m.u32(u32(t + 0x24)) !== 0 && team() !== 0 && c.A(0x00753030, team()) !== 0) {
      h('4900');
      save(R, E - 4, 'ebx', 'ebp', 'edi');
      c.esp = E - 0x10;
      const keep = [r.ebx, r.ebp, r.edi];
      const x = c.A(0x00753030, team());
      const boss = r.ebx = x !== 0 ? vb(m, x, 4) : 0;
      const p = c.A(0x00722030, m.u32(u32(t + 0x20)));
      r.edi = p;
      const half = div(i16(c.A(0x00754570, team())), 2);
      r.ebp = u32(half);
      const s = i16(c.A(0x007237a0, vb(m, p, 4), boss, 1));
      [r.ebx, r.ebp, r.edi] = keep;
      c.esp = E - 4;
      if (s >= half) { h('4963'); far = 0; }
    }
    m.w8(u32(t + 0x2f), far);
    if (m.u8(u32(t + 0x2e)) === 0 && (m.u8(u32(t + 0x2c)) & 0x24) === 0x20) {
      h('4981');
      m.w8(u32(t + 0x1e), m.u8(u32(t + 0x1e)) | 8);
      m.w8(u32(t + 0x1c), 0xfd);
      m.w8(u32(t + 0x1d), 2);
    }
  });

  // 00554f10 (thiscall on a contract's message; a person, his item; ret 8):
  // filled: the clubs, his age, the contract's end, wage and kind, what the
  // offer is worth to him (0068b4b0), how close the old contract's end was,
  // is he past his best for the new one's length, his mood about it
  def(0x00554f10, 2, 'none', (R, t, who, item) => {
    const m = R.m, E = R.sp, S = u32(E - 0x2c), D = u32(S + 0x10);
    t = u32(t); who = u32(who); item = u32(item);
    const done = seh(R, E, 0x00a59e88);
    try {
      save(R, E - 0x1c, 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: who, esi: t, edi: item }), c = caller(R, S, r);
      const F = k => u32(t + k), P_ = () => m.u32(F(0x20)), con = () => m.u32(u32(item + 4));
      const part = () => c.A(0x00722050, P_());
      m.w32(D, 0);
      m.w32(F(0x20), who);
      m.w32(F(0x24), first(c, m, m.u32(u32(con() + 8))));
      m.w32(F(0x28), c.A(0x00723c90, who));
      m.w8(F(0x66), m.u8(u32(item + 8)));
      m.w8(F(0x67), c.x(who, 0x28, 0));
      const day = (from, to) => { m.w16(u32(to + 2), m.u16(u32(from + 6))); m.w16(to, m.u16(u32(from + 4))); };
      day(c.A(0x00547b90, con(), D), F(0x30));
      m.w8(F(0x68), c.x(con(), 0x1c));
      m.w32(F(0x48), m.u32(u32(item + 0x18)));
      m.w32(F(0x34), m.u32(u32(item + 0x14)));
      m.w32(F(0x38), m.u32(u32(item + 0x1c)));
      let v = f64(m, 0x00ab5ee0);
      if (part() !== 0) {
        const x = con(), cl = r.ebx = m.u32(u32(x + 8));
        // (0068b4b0's arguments pushed one after another)
        const [w, n] = c.under([0, 0], () => {
          const y = c.X(x, 0x20);
          return [y, c.under([cl, 0, y], part)];
        });
        v = i32(c.A(0x0068b4b0, n, cl, 0, w, 0, 0));
        m.w32(u32(E + 4), v);
      } else h('4ff1');                                                 // untested
      w64(m, F(0x40), v);
      const team = c.A(0x0074f5b0, m.u32(F(0x24)), 1);
      const boss = team !== 0 ? c.A(0x007ce5c0, vb(m, c.A(0x0074f5b0, m.u32(F(0x24)), 1), 4)) : 0;
      m.w32(F(0x4c), boss);
      m.w8(F(0x58), 0);
      m.w8(F(0x69), c.A(RAND, RNG, 3));
      m.w8(F(0x6a), 0);
      m.w8(F(0x59), c.x(con(), 0x18));
      m.w32(F(0x50), m.u32(u32(con() + 0x10)));
      m.w32(F(0x54), c.x(con(), 0x1c) === 0 ? c.X(con(), 0x3c) : 0);
      day(c.A(0x004c4610, con(), D), F(0x60));
      m.w8(F(0x64), 0); m.w8(F(0x65), 0);
      m.w8(F(0x6b), m.u8(u32(item + 8)) === 4 ? 1 : 0);
      if (m.u16(F(0x62)) < 0x7d3) { h('50a6'); m.w16(F(0x62), m.u16(0x00d54f9e)); m.w16(F(0x60), m.u16(0x00d54f9c)); }
      if (c.x(con(), 0x1c) === 5) { h('50c8'); m.w32(F(0x24), m.u32(u32(con() + 0x38))); }   // untested
      let old = r.ebp = c.X(P_(), 0xe4, m.u32(F(0x24)));
      if (old !== 0) {
        if (c.x(old, 0x1c) !== 0) { h('50f2'); old = r.ebp = 0; }       // untested
        else if (m.u8(F(0x66)) === 2) { h('50fc'); m.w8(F(0x6a), 1); }
      }
      if (c.X(P_(), 0x90) !== 0 && old !== 0 && m.i32(u32(item + 0xc)) === -1) {
        const cl = r.ebx = m.u32(u32(con() + 8));
        if (cl === m.u32(u32(c.X(P_(), 0x90) + 0x1c))) {
          h('513f');
          // is the old contract's end within n days
          const soon = (n, state) => {
            const e = c.A(0x00547b90, old, D);
            m.w32(u32(E - 4), state);
            const y = c.under([e], () => c.A(0x009761a0, DATE, n));
            const x = c.a(0x00461390, y, e) === 0 ? 1 : 0;
            m.w8(u32(E + 4), x);
            m.w32(u32(E - 4), NONE);
            r.ebx = NONE;
            return x !== 0;
          };
          if (soon(0x78, 0)) { h('517c'); m.w8(F(0x58), 1); } else if (soon(0x16d, 1)) { h('51bd'); m.w8(F(0x58), 2); }
        }
      }
      const pl = r.ebp = c.A(0x007220f0, P_());
      if (pl !== 0 && con() !== 0 && m.u16(u32(c.A(0x00547b90, con(), D) + 6)) !== 0x76c) {
        h('51f4');
        const e = c.A(0x00547b90, con(), D);
        m.w32(u32(E - 4), 2);
        const age = i8(c.X(P_(), 0x28, e));
        r.ebx = lo(r.ebx, age);
        const old_ = [[0x84, 0x25], [0x8c, 0x24], [0x94, 0x23], [0x9c, 0x22]].some(([k, n]) => i8(c.x(pl, k)) >= 0xf && age > n);
        if (old_) { h('5268'); m.w8(F(0x64), 1); }
        m.w32(u32(E - 4), NONE);
      }
      if (m.u8(F(0x6b)) !== 0) {
        h('527b');
        m.w8(F(0x1e), m.u8(F(0x1e)) | 8);
        m.w8(F(0x1c), 0xfe); m.w8(F(0x1d), 2);
      }
      if (P_() !== 0 && part() !== 0) {
        const x = c.x(vb(m, part(), 4), 0x24);
        m.w8(F(0x6c), x);
        if (x === 0) {
          if (i8(c.x(P_(), 0x17c)) <= 5) { h('52c4'); m.w8(F(0x6c), 5); }
          else { h('52ca'); m.w8(F(0x6c), i8(c.x(P_(), 0x174)) >= 0xf ? 4 : 3); }
        }
      }
      if (m.u8(F(0x6a)) !== 0 && c.X(P_(), 0x98) !== 0 && (m.u8(F(0x66)) === 4 || m.u8(F(0x66)) === 3)) {
        h('5301');                                                      // untested
        const s = c.A(PART, null, m.u8(0x00d0d319));
        m.w8(F(0x6d), s !== 0 ? c.A(0x0062fcb0, s, P_()) : 0);
      }
      if (P_() !== 0 && part() !== 0 && c.X(part(), 0x80) !== 0) {
        h('534f');
        const y = part(), x = c.under([u32(S + 0x18)], () => c.X(y, 0x80));
        m.w16(F(0x74), m.u16(u32(c.A(0x0071e9d0, x, u32(S + 0x18)) + 4)));
      }
    } finally { done(); }
  });

  // 008084f0 (thiscall on a club's rules; a person, his item, two places;
  // ret 0x10): may he sign it (008081e0, for a kind of contract that counts)
  def(0x008084f0, 4, 'u8', (R, t, who, item, p1, p2) => {
    const m = R.m, E = R.sp;
    t = u32(t); item = u32(item);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: item, edi: t }), c = caller(R, E - 0xc, r), con = () => m.u32(u32(item + 4));
    const cl = r.esi = first(c, m, m.u32(u32(con() + 8)));
    if (c.a(0x00722520, null, c.X(con(), 0x18)) === 0) { h('852c'); return r.eax; }   // untested
    return c.A(0x008081e0, t, 0, cl, p1, p2, who);
  });

  // ---- a new contract with his own club -------------------------------------------

  // a message of this file taken down: its vtables put back
  const gone = (m, MSG, d) => { m.w32(u32(MSG + d), DATE_VT); m.w32(u32(MSG + 4), 0x00ab5e84); m.w32(MSG, 0x00ab534c); };
  // an item he has said no to: its contract deleted, the item too (vf +0xf0)
  function refuse(c, m, who, item) {
    const k = m.u32(u32(item + 4));
    if (k !== 0) c.X(k, 0, 1);
    m.w32(u32(item + 4), 0);
    return lo(c.X(who, 0xf0, item), 0);
  }
  // is he a person with an agent's kind of news (0075ee80)
  const heard = (c, who) => c.A(0x00722030, who) !== 0 && c.a(0x0075ee80, c.A(0x00722030, who)) !== 0;

  // 006c3fc0 (thiscall on the manager; a person, his item; ret 8): is there
  // still room for him in the club's rules (00807590, 00807c20); without it
  // a message and the item is gone. al: goes on
  def(0x006c3fc0, 2, 'u8', (R, t, who, item) => {
    const m = R.m, E = R.sp, S = u32(E - 0x50), MSG = u32(S + 0x14);
    t = u32(t); who = u32(who); item = u32(item);
    const done = seh(R, E, 0x00a6df48);
    try {
      save(R, E - 0x40, 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: t }), c = caller(R, S, r);
      const news = c.A(PART, null, m.u8(0x00d0d30e));
      m.w32(u32(S + 0x10), news);
      r.edi = item;
      const club = () => first(c, m, m.u32(u32(m.u32(u32(item + 4)) + 8)));
      r.esi = club();
      r.ebx = who;
      const on = () => lo(r.eax, 1);
      if (c.A(0x007220f0, who) === 0) { h('4021'); return on(); }       // untested
      let l = c.A(0x006c02f0, t, r.esi);
      if (l === 0) { h('4031'); return on(); }                          // untested
      if (c.a(0x00807590, l, who) === 0) { h('4041'); return on(); }
      l = c.A(0x006c02f0, t, club());
      if (l === 0) { h('406c'); return on(); }                          // untested
      if (c.a(0x00807c20, l, who, item, 2) !== 0) { h('407f'); return on(); }
      h('4085');
      const cl = r.esi = club();
      r.ebp = 0;
      if (c.a(0x0074ecf0, cl, 0) !== 0 && heard(c, who)) {
        h('40ce');
        c.A(0x00648da0, MSG);
        c.under([who, cl, 0, 0, 1], () => m.w32(u32(E - 4), 0));
        c.A(0x00584890, MSG, who, cl, 0, 0, 1);
        c.A(0x0064fd50, news, MSG, cl, 0);
        m.w32(u32(E - 4), NONE);
        gone(m, MSG, 0xc);
      }
      return refuse(c, m, who, item);
    } finally { done(); }
  });

  // 006c4170 (thiscall on the manager; a person, his item; ret 8): may the
  // club pay it (008084f0); without it a message (what it may pay) and the
  // item is gone. al: goes on
  def(0x006c4170, 2, 'u8', (R, t, who, item) => {
    const m = R.m, E = R.sp, S = u32(E - 0x5c), MSG = u32(S + 0x1c), OUT = u32(S + 0x14);
    t = u32(t); who = u32(who); item = u32(item);
    const done = seh(R, E, 0x00a6dd18);
    try {
      save(R, E - 0x4c, 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebp: item, edi: t, ebx: 0 }), c = caller(R, S, r);
      const cl = r.esi = first(c, m, m.u32(u32(m.u32(u32(item + 4)) + 8)));
      m.w8(OUT, 0); m.w8(u32(OUT + 1), 0);
      m.w32(u32(OUT + 4), 0);
      const news = c.A(PART, null, m.u8(0x00d0d30e));
      m.w32(u32(S + 0x10), news);
      const l = c.A(0x006c02f0, t, cl);
      if (l === 0) { h('41db'); return lo(r.eax, 1); }                  // untested
      r.edi = who;
      if (c.a(0x008084f0, l, who, item, u32(E + 8), OUT) === 0) { h('41fa'); return lo(r.eax, 1); }
      h('4200');
      if (c.a(0x0074ecf0, cl, 0) !== 0 && heard(c, who)) {
        h('4229');
        c.A(0x00648f80, MSG);
        m.w32(u32(E - 4), 0);
        c.A(0x00554cc0, MSG, who, cl, m.u32(u32(E + 8)), OUT);
        c.A(0x0064fd50, news, MSG, cl, 0);
        m.w32(u32(E - 4), NONE);
        gone(m, MSG, 0xc);
      }
      return refuse(c, m, who, item);
    } finally { done(); }
  });

  // 006d1640 (thiscall on the manager; a person, his item; ret 8): he has
  // signed: the message (00554f10), the contract put in the place of the
  // old one (00760e50), the scouts' and coaches' lists (00676f30), the
  // money he gets for it, the jobs he was after (006b77a0, 006b7830)
  def(0x006d1640, 2, 'none', (R, t, who, item) => {
    const m = R.m, E = R.sp, S = u32(E - 0xa0), MSG = u32(S + 0x1c);
    t = u32(t); who = u32(who); item = u32(item);
    const done = seh(R, E, 0x00a6d59b);
    try {
      save(R, E - 0x90, 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, {}), c = caller(R, S, r);
      m.w32(u32(S + 0x18), t);
      const lists = c.A(0x0066ddd0, t);
      m.w32(u32(S + 0x14), lists);
      const news = c.A(PART, null, m.u8(0x00d0d30e));
      r.esi = who; r.ebx = news;
      m.w8(u32(S + 0x10), c.x(who, 0x9c));
      c.A(0x0074b770, MSG);
      r.edi = 0;
      m.w32(MSG, 0x00bfac24); m.w32(u32(MSG + 4), 0x00bfac14);
      m.w32(u32(MSG + 0x2c), DATE_VT); m.w16(u32(MSG + 0x32), 0x76c); m.w16(u32(MSG + 0x30), 0);
      m.w32(u32(MSG + 0x5c), DATE_VT); m.w16(u32(MSG + 0x62), 0x76c); m.w16(u32(MSG + 0x60), 0);
      m.w32(u32(MSG + 0x70), 0x00ab5410); m.w16(u32(MSG + 0x74), 0);
      r.ebp = item;
      const con = () => m.u32(u32(item + 4)), clubs = () => m.u32(u32(con() + 8));
      m.w32(u32(E - 4), 0);
      const cl = r.edi = first(c, m, clubs()) || 0;
      c.A(0x00554f10, MSG, who, item);
      if (c.a(0x0074ecf0, cl, 0) !== 0) { h('1726'); c.A(0x0064fd50, news, MSG, cl, 0); }
      c.A(0x0064fed0, news, MSG, who, 3);
      const plays = x => c.a(0x00722640, null, x) !== 0;
      if (plays(c.X(who, 0x9c)) && !plays(c.X(con(), 0x18))) {
        h('1770');                                                      // untested
        const x = c.under([cl, 0], () => c.A(0x00722010, who));
        c.A(0x00676f30, m.u32(u32(S + 0x14)), x, cl, 0);
      }
      const k = con(), p = c.under([k, 0], () => c.A(0x00722030, who));
      c.A(0x00760e50, p, k, 0);
      if (!plays(m.u32(u32(S + 0x10))) && plays(c.X(who, 0x9c))) {
        h('17c0');                                                      // untested
        const x = c.under([0, cl], () => c.A(0x00722010, who));
        c.A(0x00676f30, m.u32(u32(S + 0x14)), x, 0, cl);
      }
      if (c.x(clubs(), 0x18) !== 0 && m.u32(u32(clubs() + 0xd0)) !== 0 && i32(c.X(con(), 0x3c)) > 0) {
        h('17fc');
        const f = r.edi = m.u32(u32(clubs() + 0xd0));
        r.ebx = m.u32(f);
        c.X(f, 0x64, c.X(con(), 0x3c));
      }
      c.A(0x006cefe0, t, who, first(c, m, clubs()));
      const jobs = r.ebx = c.A(PART, null, m.u8(0x00d0d31f));
      if (jobs !== 0 && c.A(0x00722010, who) !== 0 && con() !== 0 && clubs() !== 0 && m.u8(u32(item + 8)) === 2) {
        h('1885');                                                      // untested
        const kind = c.x(con(), 0x18);
        const boss = kind === 2 || kind === 3 || kind === 0x15;
        if (boss || (kind === 1 && m.u8(u32(S + 0x10)) !== 1)) {
          const team = r.edi = c.A(0x004027d0, clubs(), 0);
          if (team !== 0 && c.a(0x0074ecf0, team, 0) !== 0 && c.A(0x0074f5b0, team, 1) !== 0) {
            h(boss ? '193f' : '18e6');
            const y = r.edi = c.A(0x0074f5b0, team, 1);
            const x = c.A(0x00722010, who);
            const z = c.under([x], () => c.A(0x00722090, vb(m, y, 4)));
            c.A(boss ? 0x006b7830 : 0x006b77a0, jobs, z, x);
          }
        }
      }
      m.w32(u32(item + 4), 0);
      return c.X(who, 0xf0, item);
    } finally { done(); }
  });

  // is a value in a list (its count's width: a word or a byte), as the
  // original's inline search: the comparer at B (its table, then the
  // value's place); its index, or -1
  function find(R, c, l, B, table, VAL, wide) {
    const m = R.m, r = c.r;
    const any = m.u32(u32(l + 4)) !== 0;
    m.w32(B, table);
    m.w32(u32(B + 4), VAL);
    if (!any) return -1;
    const last = (wide ? m.i16(u32(l + 8)) : m.i8(u32(l + 8))) - 1;
    r.ebx = u32(last);
    for (let i = r.esi = 0; i <= last; r.esi = ++i) if (c.x(B, 0, u32(m.u32(u32(l + 4)) + 4 * i)) !== 0) return i;
    return -1;
  }
  // 004efe90, 004c45b0 (thiscall on a list; a comparer, the first and the
  // last index or -1; ret 0xc): the same with the bounds given; the count is
  // a byte, a word
  for (const [addr, wide] of [[0x004efe90, false], [0x004c45b0, true]]) {
    def(addr, 3, 'u32', (R, l, cmp, from, to) => {
      const m = R.m, E = R.sp;
      l = u32(l); cmp = u32(cmp);
      save(R, E, 'ebp');
      if (m.u32(u32(l + 4)) === 0) { h('fe9a'); return NONE; }          // untested
      let i = i32(from), last = i32(to);
      save(R, E - 4, 'esi', 'edi', 'ebx');
      const r = regs(R, { ebp: l, ebx: cmp }), c = caller(R, E - 0x10, r);
      if (i === -1) i = 0;
      if (last === -1) last = (wide ? m.i16(u32(l + 8)) : m.i8(u32(l + 8))) - 1;
      r.edi = u32(last);
      for (; i <= last; i++) {
        r.esi = u32(i);
        if (c.x(cmp, 0, u32(m.u32(u32(l + 4)) + 4 * i)) !== 0) return u32(i);
      }
      return NONE;
    });
  }
  // 007538f0, 0052ffb0 (thiscall on a list; a value's place, two indexes;
  // ret 0xc): that with a comparer of its own
  for (const [addr, table, f] of [[0x007538f0, 0x00c11f48, 0x004efe90], [0x0052ffb0, 0x00afc6a4, 0x004c45b0]]) {
    def(addr, 3, 'u32', (R, l, val, from, to) => {
      const m = R.m, E = R.sp;
      m.w32(u32(E - 4), val);
      m.w32(u32(E - 8), table);
      return caller(R, E - 8, regs(R, {})).A(f, l, u32(E - 8), from, to);
    });
  }

  // 007696a0's three tables: by his place in the team (vf +0x24, a bit)
  // what is added (the address of the number), for 32 and more, below 24,
  // between
  const PLACE = [
    { 1: 0x00ab5ec0, 2: 0x00ab6d30, 4: 0x00adb650, 8: 0x00adb608, 0x10: 0x00bfc7a8, 0x20: 0x00becc58, 0x40: 0x00becc58 },
    { 1: 0x00ab6d30, 2: 0x00ab6d30, 4: 0x00ab5ec0, 8: 0x00adb608, 0x10: 0x00ab6d20, 0x20: 0x00bfc7a8, 0x40: 0x00c01940 },
    { 1: 0x00ab62b8, 2: 0x00ab62b8, 4: 0x00ab6d30, 8: 0x00ab5ec0, 0x10: 0x00ab5ec0, 0x20: 0x00ab5ec0, 0x40: 0x00ab5ec0 },
  ];
  // 007696a0 (thiscall on a person; the contract before, the new one; ret
  // 8): what he makes of a club's word (+0x30): more by how much the new wage
  // is, and by what his place in the team was and his age
  def(0x007696a0, 2, 'u8', (R, t, old, con) => {
    const m = R.m, E = R.sp;
    t = u32(t); old = u32(old); con = u32(con);
    save(R, E - 0x10, 'esi', 'edi');
    if (old === 0 || con === 0) { h('9846'); return lo(eaxIn(R), 0xff); }   // untested
    save(R, E - 0x18, 'ebx');
    const r = regs(R, { edi: t, esi: con }), c = caller(R, E - 0x1c, r);
    const one = f64(m, 0x00ab62b8);
    w64(m, u32(E - 0x10), one);
    let n = m.i8(u32(old + 0x30));
    r.ebx = lo16(r.ebx, n);
    w64(m, u32(E - 8), m.i32(u32(con + 0x10)) / m.i32(u32(old + 0x10)));
    // (the age asked for a second time below 32)
    const age = () => i8(c.x(vb(m, t, 4), 0x28, 0));
    const y = age(), young = y <= 0x1f && age() < 0x18;
    h(y > 0x1f ? '96f0' : young ? '974c' : '9790');
    const k = i8(c.x(con, 0x24)), place = PLACE[y > 0x1f ? 0 : young ? 1 : 2][k];
    let x = f64(m, place !== undefined ? place : u32(E - 0x10));
    x += f64(m, u32(E - 8));
    let d = 0;
    if (x > f64(m, 0x00adb7d8)) d = 0x28;
    else if (x > f64(m, 0x00beda50)) d = 0x1e;
    else if (x > f64(m, 0x00becc58)) d = 0x14;
    else if (x > f64(m, 0x00ab6d20)) d = 0xf;
    else if (x > f64(m, 0x00ab5ec0)) d = 0xa;
    else if (x > f64(m, 0x00ab62b8)) d = 5;
    else d = -1;
    h('d:' + d);
    n = i16(n + (d === -1 ? 0xa : d));
    if (n > 0x50) n = 0x50;
    return lo(r.eax, n);
  });

  // 00760e50 (thiscall on a person's club side; a contract, one in whose
  // place it is or 0; ret 8): the contract put into his list (+0x48) in the
  // place of the one with the same club (its word of a promise by 007696a0),
  // and, where his standing in the team changes, he goes from one of the
  // club's lists to another (+0x6c the squad's, +0x50, +0x5c the team's;
  // +0xc4 the club's own)
  def(0x00760e50, 2, 'none', (R, t, con, was) => {
    const m = R.m, E = R.sp, S = u32(E - 0x28);
    t = u32(t); con = u32(con); was = u32(was);
    save(R, E - 0x18, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { edi: t, esi: con }), c = caller(R, S, r);
    const T_ = u32(S + 0x10), N = u32(S + 0x1c), VAL = u32(S + 0x30), PL = u32(S + 0x14), B_ = u32(S + 0x20);
    const v = () => vb(m, t, 4);
    m.w32(T_, t);
    m.w8(N, 0);
    const n0 = m.i8(u32(t + 0x50));
    if (n0 > 0) {
      const l = r.edi = u32(t + 0x48);
      r.ebp = was;
      for (;;) {
        const i = r.ebx = m.u32(N), x = r.esi = c.X(l, 0x24, i);
        if (was === x || m.u32(u32(x + 8)) === m.u32(u32(con + 8))) {
          h(was === x ? '0eab:it' : '0eab');
          r.ebp = con;
          c.X(con, 0x68, x);
          if (c.A(0x00722050, v()) !== 0) {
            h('0ecf');
            const p = c.under([x, con], () => c.A(0x00722050, v()));
            m.w8(u32(con + 0x30), c.A(0x007696a0, p, x, con));
          }
          c.X(l, 0xc, con, i, 1);
          break;
        }
        const k = (i + 1) & 0xff;
        m.w8(N, k);
        if (i8(k) >= m.i8(u32(t + 0x50))) { h('0ea9'); break; }         // untested
      }
      r.esi = con; r.edi = t;
    } else h('0f01');                                                   // untested
    const now = c.x(v(), 0x9c);
    r.ebx = lo(r.ebx, now);
    if (now === c.x(con, 0x18)) { h('0f20'); return; }
    m.w32(PL, c.A(0x007220f0, v()));
    m.w32(VAL, c.A(0x007220b0, v()));
    const club = m.u32(u32(con + 8));
    if (m.i8(u32(club + 0x60)) <= 0) { h('0f54'); return; }             // untested
    const cl = r.ebx = c.X(u32(club + 0x58), 0x24, 0);
    m.w32(u32(S + 0x18), cl);
    if (cl === 0) { h('0f6d'); return; }                                // untested
    const pl = m.u32(PL);
    m.w32(N, pl !== 0 ? c.A(0x00752ef0, m.u32(u32(con + 8)), pl, 1) : 0);
    const nat = r.ebp = c.A(0x00a40114, null, m.u32(u32(con + 8)), 0, 0x00d19a8c, 0x00d0bfcc, 0);
    if (nat === 0) { h('0fb2'); return; }                               // untested
    const is = f => c.a(f, null, c.X(con, 0x18)) !== 0, was_ = f => c.a(f, null, c.X(v(), 0x9c)) !== 0;
    const SQ = 0x00722620, SQ0 = 0x00722600, B50 = 0x00722650, P40 = 0x00722640, T20 = 0x00722520;
    const LISTS = 0x00c11f48, WORDS = 0x00afc6a4;
    // put at the end, unless he is in it
    const add = (l, table, place, wide) => {
      r.edi = l;
      if (find(R, c, l, B_, table, place, wide) === -1) c.X(l, 4, m.u32(place));
      else h('add:in');                                                 // untested
    };
    // taken out; if he is not in it, out of the other club's (N) at the
    // same place
    const drop = (l, table, place, wide, f, o) => {
      r.edi = l;
      const i = find(R, c, l, B_, table, place, wide);
      if (i > -1) { c.X(l, 0x10, i, 1, 1); return; }
      const other = r.esi = m.u32(N);
      if (f === 0 || other === 0) { h('drop:none'); return; }           // untested
      const l2 = r.esi = u32(other + o);
      const k = c.A(f, l2, place, NONE, NONE);
      if (i32(k) > -1) { h('drop:other'); c.X(l2, 0x10, wide ? lo16(k, i8(k)) : k, 1, 1); } else h('drop:none2');   // untested
    };
    if ((is(SQ) || is(SQ0)) && !was_(SQ) && !was_(SQ0) && m.u32(VAL) !== 0) { h('1032'); add(u32(cl + 0x6c), LISTS, VAL, false); }
    else if (!is(SQ) && !is(SQ0) && (was_(SQ) || was_(SQ0))) { h('111d'); drop(u32(cl + 0x6c), LISTS, VAL, false, 0x007538f0, 0x6c); }
    if (is(B50) && !was_(B50) && m.u32(VAL) !== 0) { h('11e3'); add(u32(cl + 0x50), LISTS, VAL, false); }
    if (!is(B50) && was_(B50)) { h('1294'); drop(u32(cl + 0x50), LISTS, VAL, false, 0x007538f0, 0x50); }
    if (is(P40) && !was_(P40) && m.u32(VAL) !== 0) { h('1353'); add(u32(nat + 0xc4), LISTS, VAL, false); }
    if (!is(P40) && was_(P40)) { h('1404'); drop(u32(nat + 0xc4), LISTS, VAL, false, 0, 0); }
    r.ebp = WORDS;
    if (is(T20) && !was_(T20) && m.u32(PL) !== 0) { h('14a7'); add(u32(cl + 0x5c), WORDS, PL, true); }
    if (!is(T20) && was_(T20)) { h('153e'); drop(u32(cl + 0x5c), WORDS, PL, true, 0x0052ffb0, 0x5c); }
    r.esi = t;
    r.edi = m.u32(v());
    c.X(v(), 0x1e8, c.X(con, 0x18));
  });

  // ---- a transfer done: a share of the fee for a club of before ------------------------

  // 00585b20 (thiscall on a message's block; the club of before, who sold
  // him, who bought him, what was kept, an amount, the person, a byte; ret
  // 0x1c)
  def(0x00585b20, 7, 'u32', (R, t, before, seller, buyer, kept, sum, who, why) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    caller(R, E - 4, regs(R, { esi: t })).A(0x0074b770, t);
    m.w32(u32(t + 0x20), before);
    m.w32(u32(t + 0x24), seller);
    m.w32(u32(t + 0x28), buyer);
    m.w32(u32(t + 0x2c), sum);
    m.w32(u32(t + 0x30), who);
    m.w32(t, 0x00bdb804); m.w32(u32(t + 4), 0x00bdb7f8);
    m.w8(u32(t + 0x34), m.u8(u32(u32(kept) + 0xc)));
    m.w8(u32(t + 0x35), why);
    return t;
  });

  // 006ac3a0 (thiscall on a team; a kept object; ret 4): taken out of its
  // list (+0xdc)
  def(0x006ac3a0, 1, 'none', (R, t) => {
    const m = R.m, E = R.sp, l = u32(u32(t) + 0xdc), B_ = u32(E - 8);
    save(R, E - 8, 'esi');
    m.w32(u32(E - 4), u32(E + 4));
    m.w32(B_, 0x00bff044);
    if (m.u32(u32(l + 4)) === 0) { h('c40a'); return; }                 // untested
    save(R, E - 0xc, 'ebx', 'edi');
    const last = m.i16(u32(l + 8)) - 1;
    const r = regs(R, { esi: l, edi: u32(last) }), c = caller(R, E - 0x14, r);
    for (let i = r.ebx = 0; i <= last; r.ebx = ++i) {
      if (c.x(B_, 0, u32(m.u32(u32(l + 4)) + 4 * i)) === 0) continue;
      h('c3f3');
      c.X(l, 0x10, lo16(r.eax, i8(i)), 1, 1);
      return;
    }
  });

  // 00583250 (thiscall on a message's block; an offer, a club, a word why,
  // what came with it or 0, a byte; ret 0x14): an offer that is off
  def(0x00583250, 5, 'none', (R, t, o, club, why, p, b) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o); p = u32(p);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: o }), c = caller(R, E - 8, r);
    const k = c.x(o, 0x2c);
    m.w8(u32(t + 0x30), k === 2 ? 1 : k);
    m.w32(u32(t + 0x20), m.u32(u32(o + 4)));
    m.w32(u32(t + 0x24), m.u32(u32(o + 8)));
    m.w32(u32(t + 0x28), c.A(0x00719ff0, o));
    m.w16(u32(t + 0x32), why);
    m.w32(u32(t + 0x2c), club);
    m.w8(u32(t + 0x3c), b);
    if ((why & 0xffff) === 0x29 && p !== 0) {
      h('32a5');                                                        // untested
      m.w8(u32(t + 0x34), m.u8(p));
      m.w8(u32(t + 0x35), m.u8(u32(p + 1)));
      m.w32(u32(t + 0x38), m.u32(u32(p + 4)));
    }
  });
  // 006d13f0 (thiscall on the manager; an offer and the four above; ret
  // 0x14): the offer is off (state 0x10), its clubs told
  def(0x006d13f0, 5, 'none', (R, t, o, club, why, p, b) => {
    const m = R.m, E = R.sp, S = u32(E - 0x58), MSG = u32(S + 0xc);
    t = u32(t); o = u32(o);
    const done = seh(R, E, 0x00a6d558);
    try {
      save(R, E - 0x4c, 'ebx', 'esi', 'edi');
      const r = regs(R, { edi: t }), c = caller(R, S, r);
      c.A(0x0074b770, MSG);
      r.ebx = 0;
      m.w32(MSG, 0x00bf9a7c); m.w32(u32(MSG + 4), 0x00bf9a6c);
      m.w8(u32(MSG + 0x34), 0); m.w8(u32(MSG + 0x35), 0); m.w32(u32(MSG + 0x38), 0);
      m.w32(u32(E - 4), 0);
      c.A(PART, null, m.u8(0x00d0d30e));
      r.esi = o;
      c.A(0x00719d40, o, 0x10);
      c.A(0x006cabb0, t, o, 0xa, 0);
      c.A(0x006cd740, t, o);
      if (c.x(o, 0x2c) === 7) { h('149f'); return; }                    // untested
      c.A(0x00583250, MSG, o, club, why, p, b);
      c.A(0x006c1d20, t, o, MSG, 0);
    } finally { done(); }
  });
  // 006bfb00 (thiscall; a word; ret 4): his spirits up or down, 0 to 10,000
  def(0x006bfb00, 1, 'none', (R, t, v) => {
    const m = R.m, x = u32(u32(t) + 0x10), n = i16(m.u16(x) + i16(v));
    if (n < 0) h('fb0f'); else if (n > 0x2710) h('fb1e');
    m.w16(x, n < 0 ? 0 : n > 0x2710 ? 0x2710 : n);
  });

  // 006a98d0 (thiscall on the transfer records; a club's number, a kind;
  // ret 8): one more record told of (+8); 006aa090: is there one already
  def(0x006a98d0, 2, 'u8', (R, t, id, kind) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const c = caller(R, E - 4, regs(R, { esi: t }));
    const p = c.A(NEW, null, 8);
    if (p === 0) no(0x006a98ee);
    m.w8(u32(p + 5), 0xff);
    m.w32(p, id);
    m.w8(u32(p + 4), kind);
    return lo(c.X(u32(t + 8), 4, p), 1);
  });
  def(0x006aa090, 2, 'u8', (R, t, id, kind) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'ebx', 'ebp', 'esi', 'edi');
    const r = regs(R, { ebp: t }), c = caller(R, E - 0x10, r), l = u32(t + 8);
    if (m.i16(u32(t + 0x10)) > 0) { r.ebx = u32(id); r.edi = l; }
    for (let i = r.esi = 0; i < m.i16(u32(t + 0x10)); r.esi = ++i) {
      const e = c.X(l, 0x24, i);
      if (m.u32(e) === u32(id) && m.u8(u32(e + 4)) === (kind & 0xff)) { h('a0cc'); return lo(e, 1); }   // untested
    }
    return lo(r.eax, 0);
  });

  // 00404d00 (thiscall; a key or 0; ret 4): 004035f0 on its table (+0x260)
  // with its own number (+4)
  def(0x00404d00, 1, 'u8', (R, t, k) => {
    const m = R.m, E = R.sp;
    if (u32(k) === 0) { h('4d08'); return lo(eaxIn(R), 0); }            // untested
    return caller(R, E, regs(R, {})).A(0x004035f0, u32(u32(t) + 0x260), k, m.u32(u32(u32(t) + 4)));
  });

  // 006d13f0's neighbours in the news: 0058be00, 005889a0 (thiscall on a
  // message's block; a stream; ret 4): written; al: did it go well
  def(0x0058be00, 1, 'u8', (R, t, st) => {
    const m = R.m, E = R.sp;
    t = u32(t); st = u32(st);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: st, edi: t }), c = caller(R, E - 8, r);
    // (a club by its reference, or by its number)
    const club = k => {
      const x = m.u32(u32(t + k));
      if (m.u8(u32(st + 8)) === 0) return c.a(0x0040e1a0, CLUBS, x, st) !== 0;
      h('be20');                                                        // untested
      return c.a(0x00974440, st, x !== 0 ? m.u32(u32(x + 8)) : NONE) !== 0;
    };
    const ok = club(0x20) && club(0x24) && club(0x28) && c.a(0x00974440, st, m.u32(u32(t + 0x2c))) !== 0
      && c.a(0x00974400, st, m.u8(u32(t + 0x34))) !== 0 && c.a(0x0072c4d0, CLUBS, m.u32(u32(t + 0x30)), st, 0) !== 0
      && c.a(0x00974400, st, m.u8(u32(t + 0x35))) !== 0;
    return lo(r.eax, ok ? 1 : 0);
  });
  def(0x005889a0, 1, 'u8', (R, t, st) => {
    const m = R.m, E = R.sp, A1 = u32(E + 4);
    t = u32(t); st = u32(st);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t, edi: st }), c = caller(R, E - 8, r);
    const F = k => m.u32(u32(t + k)), B8 = k => m.u8(u32(t + k)), person = x => c.a(0x0072c4d0, CLUBS, x, st, 0) !== 0;
    const byte = v => c.a(0x00974400, st, v) !== 0, dword = v => c.a(0x00974440, st, v) !== 0;
    const fail = () => lo(r.eax, 0);
    if (!person(F(0x20)) || c.a(0x007388a0, CLUBS, F(0x24), st, 0, 0) === 0 || c.a(0x007388a0, CLUBS, F(0x28), st, 0, 0) === 0
      || !dword(F(0x2c)) || !byte(B8(0x30)) || !dword(F(0x34)) || !byte(B8(0x40)) || c.x(u32(t + 0x38), 0xc, st) === 0) { h('89bd'); return fail(); }   // untested
    m.w8(A1, B8(0x4c));
    if (!byte(m.u32(A1))) { h('89bd'); return fail(); }                 // untested
    save(R, E - 8, 'ebx', 'ebp');
    c.esp = E - 0x10;
    m.w8(A1, 0);
    r.ebx = lo(r.ebx, 0);
    for (let i = 0; i8(i) < m.i8(u32(t + 0x4c));) {
      h('8a71');                                                        // untested
      r.ebp = u32(t + 0x44);
      const x = c.under([st, 0], () => c.X(u32(t + 0x44), 0x24, m.u32(A1)));
      if (!person(x)) return fail();
      r.ebx = lo(r.ebx, ++i);
      m.w8(A1, i);
    }
    return lo(r.eax, byte(B8(0x50)) ? 1 : 0);
  });

  // ---- a transfer agreed for a later day ---------------------------------------------

  // 00584510 (thiscall on a message's block; an offer, a date; ret 8):
  // filled with the offer, when he moves, those in exchange
  def(0x00584510, 2, 'none', (R, t, o, date) => {
    const m = R.m, E = R.sp, A1 = u32(E + 4), P50 = u32(u32(t) + 0x50);
    t = u32(t); o = u32(o); date = u32(date);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: P50, esi: o, edi: t }), c = caller(R, E - 0xc, r);
    m.w8(P50, 0);
    m.w32(u32(t + 0x20), m.u32(u32(o + 4)));
    m.w32(u32(t + 0x24), m.u32(u32(o + 8)));
    m.w32(u32(t + 0x28), c.A(0x00719ff0, o));
    m.w32(u32(t + 0x2c), m.u32(u32(o + 0x14)));
    m.w8(u32(t + 0x30), m.u8(u32(o + 0x3c)) !== 0 ? 1 : 0);
    m.w32(u32(t + 0x34), c.X(o, 0x30, P50, 0));
    m.w16(u32(t + 0x3e), m.u16(u32(date + 6)));
    m.w16(u32(t + 0x3c), m.u16(u32(date + 4)));
    m.w8(u32(t + 0x40), m.u8(u32(o + 0x3e)));
    r.ebx = lo(P50, 0);
    m.w8(A1, 0);
    for (let i = 0; i8(i) < i8(c.x(o, 0x38));) {
      h('4581');                                                        // untested
      r.edi = u32(t + 0x44);
      c.X(u32(t + 0x44), 4, m.u32(c.X(o, 0x3c, m.u32(A1))));
      r.ebx = lo(P50, ++i);
      m.w8(A1, i);
    }
  });
  // that message's kind (vf +0x20), its number and the one of 0064c480's
  def(0x0064c380, 0, 'u8', R => lo(eaxIn(R), 0x67));
  def(0x0064c390, 0, 'u16', R => lo16(eaxIn(R), 0xcf));
  def(0x00648cd0, 0, 'u16', R => lo16(eaxIn(R), 0xcd));
  // 0064c3d0 (thiscall): it is taken down
  def(0x0064c3d0, 0, 'none', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi');
    const l = m.u32(u32(t + 0x48));
    m.w32(u32(t + 0x44), 0x00ab6028);
    if (l !== 0) {
      h('c3ee');                                                        // untested
      caller(R, E - 4, regs(R, { esi: t })).A(FREE, null, l);
      m.w32(u32(t + 0x48), 0);
    }
    m.w8(u32(t + 0x4c), 0);
    m.w32(u32(t + 0x38), DATE_VT);
    gone(m, t, 0xc);
  });
  // 00650100 (thiscall on the news; a message, a team, a dword; ret 0xc):
  // told to the players' news lists whose own team has that club (00752d10)
  // or its players (007558c0)
  def(0x00650100, 3, 'u8', (R, t, msg, team) => {
    const m = R.m, E = R.sp, I = u32(E - 4);
    t = u32(t); msg = u32(msg); team = u32(team);
    save(R, E - 4, 'ebx', 'edi');
    m.w32(I, 0);
    if (team === 0) { h('01b9'); return lo(eaxIn(R), 0); }              // untested
    save(R, E - 0xc, 'ebp', 'esi');
    const r = regs(R, { ebx: lo((R.regs && R.regs.ebx) || 0, 0), edi: t, ebp: msg }), c = caller(R, E - 0x14, r);
    let told = 0;
    for (let i = 0; i16(i) < m.i16(u32(m.u32(u32(t + 0xc)) + 0x10)); m.w32(I, ++i)) {
      const x = r.esi = c.X(u32(m.u32(u32(t + 0xc)) + 8), 0x24, i);
      if (x === 0) { h('01a7'); continue; }                             // untested
      const his = () => c.X(vb(m, x, 4), 0x98);
      if (his() === 0) { h('01a7:none'); continue; }
      if (c.a(0x00752d10, team, his()) === 0 && c.a(0x007558c0, team, his()) === 0) continue;
      h('0198');
      c.A(0x0064f8d0, t, msg, x, 0xa, 0);
      told = 1;
      r.ebx = lo(r.ebx, 1);
    }
    return lo(r.eax, told);
  });
  // 006c7c90 (thiscall on the manager; an offer, a date; ret 8): the day of
  // the move and the offer's index into its list (+0x38); the offer's state
  // is 0x13 till then
  def(0x006c7c90, 2, 'none', (R, t, o, date) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o); date = u32(date);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, E - 8, r);
    const p = r.esi = c.A(NEW, null, 0xc);
    if (p === 0) { h('7ce9'); return; }                                 // untested
    m.w32(p, DATE_VT);
    m.w16(u32(p + 6), m.u16(u32(date + 6)));
    m.w16(u32(p + 4), m.u16(u32(date + 4)));
    m.w32(u32(p + 8), m.u32(u32(o + 0x1c)));
    c.A(0x00719d40, o, 0x13);
    c.X(u32(t + 0x38), 4, p);
    m.w8(u32(t + 0x48), 1);
  });

  // ---- a player's rules, his staff ------------------------------------------------------

  // 006c2bd0 (thiscall on a player's record of a club's rules; a nation;
  // ret 4): is it his own (+0xc), or are both of the four of one kind
  def(0x006c2bd0, 1, 'u8', (R, t, nat) => {
    const m = R.m, E = R.sp, own = m.u32(u32(u32(t) + 0xc));
    nat = u32(nat);
    save(R, E, 'esi');
    if (own === nat) { h('2bdc'); return lo(own, 1); }
    const four = [0x2fd, 0x311, 0x319, 0x321], r = regs(R, { esi: nat }), c = caller(R, E - 4, r);
    const mine = c.X(own, 8);                                           // (from here on untested)
    h('2be2');
    return four.includes(mine) && nat !== 0 && four.some(n => c.X(nat, 8) === n) ? 1 : 0;
  });
  // 006c2c80 (thiscall on it): the first of its two counts in a hundred of
  // both; a hundred without any
  def(0x006c2c80, 0, 'u8', (R, t) => {
    const m = R.m, E = R.sp, a = m.u16(u32(u32(t) + 4)), all = a + m.u16(u32(u32(t) + 6));
    if (all === 0) { h('2c8d'); return 0x64; }                          // untested
    m.w32(u32(E - 4), all);
    save(R, E, 'ebp');                                                  // (_ftol's: a jump, no return address)
    return u32(ftol(a * 0x64 / all));
  });
  // 00761e40: 005db860 for a person's side at +0x60
  def(0x00761e40, 1, 'u32', (R, t, x) => R.port(0x005db860)(R, u32(u32(t) - 0x60), x));
  // 0076db40: that one's adjusting entry
  def(0x0076db40, 1, 'u32', (R, t, x) => {
    t = u32(t);
    return R.port(0x00761e40)(R, u32(t - R.m.u32(u32(t - 4)) + 0xcc), x);
  });

  // 00676f30 (thiscall on the scouts' and coaches' manager; one of them, the
  // club he leaves or 0, the one he comes to or 0; ret 0xc)
  def(0x00676f30, 3, 'none', (R, t, who, from, to) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who); from = u32(from); to = u32(to);
    save(R, E, 'ebx', 'edi');
    if (who === 0) { h('6fd9'); return; }                               // untested
    save(R, E - 8, 'ebp', 'esi');
    if (from === to) { h('6fd7'); return; }                             // untested
    const r = regs(R, { ebx: t, edi: who, ebp: to, esi: from }), c = caller(R, E - 0x10, r);
    // the manager's own staff object of a club
    const boss = cl => { const y = c.A(0x0074f5b0, cl, 1); return c.under([who], () => c.A(0x00722090, vb(m, y, 4))); };
    if (from !== 0 && c.a(0x0074ecf0, from, 1) !== 0) { h('6f63'); c.A(0x006759b0, t, boss(from), who); }   // untested
    if (to !== 0 && c.a(0x0074ecf0, to, 1) !== 0 && c.a(0x00722640, null, c.X(vb(m, who, 4), 0x9c)) !== 0) {
      h('6fb6');                                                        // untested
      c.A(0x006758a0, t, boss(to), who);
    }
  });
  // 006a6450 (thiscall; a manager's staff object or 0, a club's number, 0;
  // ret 0xc): nothing without one
  def(0x006a6450, 3, 'none', (R, t, x) => {
    save(R, R.sp, 'esi');
    if (u32(x) !== 0) no(0x006a645d);
  });

  // ---- lists and days ----------------------------------------------------------------

  // 00822390 (thiscall on a list; a value, an index, a byte; ret 0xc): the
  // value at that index, the one there let go first (vf +0x28) with the
  // byte; the list grows up to it
  def(0x00822390, 3, 'none', (R, l, val, i, free) => {
    const m = R.m, E = R.sp;
    l = u32(l); i = i8(i);
    save(R, E, 'ebx', 'esi');
    const r = regs(R, { ebx: lo((R.regs && R.regs.ebx) || 0, i), esi: l }), c = caller(R, E - 8, r);
    if (i < m.i8(u32(l + 8))) {
      if ((free & 0xff) !== 0) c.X(l, 0x28, u32(m.u32(u32(l + 4)) + 4 * i)); else h('23b6');   // untested
      m.w32(u32(m.u32(u32(l + 4)) + 4 * i), val);
      return;
    }
    h('23c8');                                                          // untested
    save(R, E - 8, 'ebp', 'edi');
    c.esp = E - 0x10;
    const n = i8(i + 1), had = m.i8(u32(l + 8));
    r.ebx = lo(r.ebx, n); r.edi = u32(n);
    const p = c.A(0x00401050, 0x00eecc70, m.u32(u32(l + 4)), u32(4 * n));
    m.w32(u32(l + 4), p);
    if (p !== 0) for (let k = had; k < n; k++) m.w32(u32(p + 4 * k), 0);
    m.w32(u32(p + 4 * i), val);
    m.w8(u32(l + 8), n);
  });

  // 0078ddf0 (thiscall on a contract; the one before; ret 4): what goes over
  // from it (007628e0; the bit 1 of its byte +0x3c)
  def(0x0078ddf0, 1, 'none', (R, t, old) => {
    const m = R.m, E = R.sp;
    t = u32(t); old = u32(old);
    save(R, E, 'esi', 'edi');
    const c = caller(R, E - 8, regs(R, { esi: t, edi: old }));
    const x = c.A(0x00a40114, null, old, 0, 0x00d15d18, 0x00d15dc0, 0);
    if (x !== 0 && (m.u8(u32(x + 0x3c)) & 1) !== 0) { h('de1c'); m.w8(u32(t + 0x3c), m.u8(u32(t + 0x3c)) | 1); }   // untested
    c.A(0x007628e0, t, old);
  });
  def(0x007628e0, 1, 'none', (R, t, old) => {
    const m = R.m;
    t = u32(t); old = u32(old);
    for (const k of [0x24, 0x26, 0x30, 0x31]) m.w8(u32(t + k), m.u8(u32(old + k)));
    m.w8(u32(t + 0x26), m.u8(u32(t + 0x26)) & 0xdf);
  });

  // 00796770, 00796790 (thiscall): an object of one vtable taken down; with
  // bit 1 of the byte its memory freed
  def(0x00796770, 1, 'u32', (R, t, free) => {
    save(R, R.sp, 'esi');
    const c = caller(R, R.sp - 4, regs(R, { esi: u32(t) }));
    c.A(0x00796790, t);
    if ((free & 1) !== 0) c.A(DELETE, null, t); else h('6788');         // untested
    return u32(t);
  });
  def(0x00796790, 0, 'none', (R, t) => { R.m.w32(u32(t), 0x00c1cbd0); });

  // 00468630 (thiscall on a stage; a date's place; ret 4): its last day, by
  // its rounds (vf +0x24, theirs +0x14)
  def(0x00468630, 1, 'u32', (R, t, out) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t); out = u32(out);
    m.w32(u32(S + 4), 0);
    save(R, E - 0x10, 'esi');
    const c = caller(R, S, regs(R, { esi: t }));
    let d;
    if (c.X(t, 0x24) !== 0) {
      const x = c.X(t, 0x24);
      d = c.X(x, 0x14, u32(S + 0xc));
    } else {
      h('865e');                                                        // untested
      d = u32(S + 4);
      m.w32(d, DATE_VT); m.w16(u32(d + 4), 0); m.w16(u32(d + 6), 0x76c);
    }
    m.w32(out, DATE_VT);
    m.w16(u32(out + 4), m.u16(u32(d + 4)));
    m.w16(u32(out + 6), m.u16(u32(d + 6)));
    return out;
  });
  // 007e37a0 (thiscall on a list of rounds; a date's place; ret 4): the day
  // of the last one, the last of its own matches' days (their day and hour
  // in 4-byte entries at +0xc) included
  def(0x007e37a0, 1, 'u32', (R, t, out) => {
    const m = R.m, E = R.sp, S = u32(E - 0x40);
    t = u32(t); out = u32(out);
    const done = seh(R, E, 0x00a7be80);
    try {
      save(R, E - 0x38, 'ebx', 'esi');
      const T_VT = 0x00add61c, D = u32(S + 0x10), D2 = u32(S + 0x1c), n = m.u8(u32(t + 0x50));
      m.w32(u32(S + 0xc), 0);
      for (const x of [D2, D]) { m.w16(u32(x + 6), 0x76c); m.w16(u32(x + 4), 0); m.w32(x, T_VT); m.w8(u32(x + 8), 0); }
      m.w32(u32(E - 4), 0);
      m.w8(u32(E - 4), 1);
      const answer = (day, year) => { m.w16(u32(out + 4), day); m.w16(u32(out + 6), year); m.w32(out, DATE_VT); return out; };
      if (n === 0) { h('3800'); return answer(0, 0x76c); }              // untested
      const r = regs(R, { ebx: 0x76c, esi: 0 }), c = caller(R, S - 4, r);
      save(R, S, 'edi');
      const x = r.edi = c.X(u32(t + 0x48), 0x24, lo(T_VT, n - 1));
      if (x === 0) { h('3824'); return answer(0, 0x76c); }              // untested
      save(R, S - 4, 'ebp');
      c.esp = S - 8;
      const put = (day, year, hour) => { m.w16(u32(D2 + 4), day); m.w16(u32(D2 + 6), year); m.w8(u32(D2 + 8), hour); };
      put(m.u16(u32(x + 4)), m.u16(u32(x + 6)), m.u8(u32(x + 8)));
      if (m.u32(u32(x + 0xc)) !== 0) {
        const I = u32(S + 0xb);
        m.w8(I, 0);
        for (let i = 0; i8(i) < m.i8(u32(x + 0x10)); m.w8(I, ++i)) {
          h('3870');                                                    // untested
          const e = r.esi = u32(m.u32(u32(x + 0xc)) + 4 * i8(i));
          const take = d => { m.w16(u32(D + 6), m.u16(u32(d + 6))); m.w16(u32(D + 4), m.u16(u32(d + 4))); m.w8(u32(D + 8), m.u8(u32(d + 8))); };
          take(D2);
          take(c.A(0x00995c20, D, u32(S + 0x28), lo16(i8(i), m.i8(u32(e + 1)))));
          const at_ = m.i16(u32(e + 2));
          m.w32(u32(S + 0x28), DATE_VT);
          // the hour as a quarter from 6:00 on
          const q = at_ < 0x258 ? 0 : (div(at_, 100) << 2) + div(at_ % 100, 15) - 0x17;
          m.w8(u32(D + 8), q);
          const y0 = m.u16(u32(D2 + 6)), y1 = m.u16(u32(D + 6)), d0 = m.i16(u32(D2 + 4)), d1 = m.i16(u32(D + 4));
          if (y0 < y1 || (y0 === y1 && (d0 < d1 || (d0 === d1 && m.i8(u32(D2 + 8)) < m.i8(u32(D + 8)))))) put(d1, y1, q);
        }
      }
      return answer(m.u16(u32(D2 + 4)), m.u16(u32(D2 + 6)));
    } finally { done(); }
  });

  const api = { PORTS: P, SPEC, HIT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMGameDayTr2 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
