// W2-SLT: the second half of the shortlist rebuild 0069de10 (0069f919 to
// 006a15b4; the first half is in game-day-slr.js, which goes on here
// through tail()) and what it runs, ported from cm0304.exe 4.1.5 by the
// disassembly (docs/game-day.md, W2-SLT).
//
//   0069de10  its second half: the person's own people judged (marks +0x25
//             and +0x26, moves between lists), his scale +0x28, the staff
//             put to the entries, people from outside for the entries
//   0067c630  (thiscall on one of the staff; a person, a kind, his
//             manager; ret 0xc) how much one of the staff is worth to him
//   00697b00  (thiscall on one of the staff; ret 0x18) how much he would
//             like to work at a club
//   0068f320  (thiscall; ret 0x18) the best player on the list for an entry
//   00690190  (thiscall; ret 0x14) one to borrow or to share for an entry
//   00690be0  (thiscall; ret 8) one without a club for an entry
//   00699fe0  (thiscall; ret 0xc) one of the staff for an entry
//   00699760  (thiscall; a team; ret 4) the player it can spare best
//             offered round
//   006d93d0  (thiscall; ret 0xc) an offer made to each club of a list
//   00756710  (thiscall on a club; ret 4) would one of the staff come
//   00790be0  (thiscall on a contract; ret 0xc) a sum lowered by what the
//             person has with the club's nation
//   007722a0, 007722e0  (thiscall on a contract; ret 4) a date and days on
//
// Conventions as in game-day-trn.js: a port is fn(R, ecx, ...stack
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

  const C = (R, sp, regs, addr, ecx, ...args) => withRegs(R, regs, () => at(R, u32(sp), addr, ecx, ...args));
  const V = (R, sp, regs, obj, slot, ...args) => withRegs(R, regs, () => vat(R, u32(sp), u32(obj), slot, ...args));
  // the virtual base of x at the k-th entry of its table: x + 4 + [[x+4] + k]
  const vb = (m, x, k) => u32(x + 4 + m.u32(u32(m.u32(u32(x + 4)) + k)));

  // the branches taken (labels; read by src/test/game-day-slt.test.js)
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

  // ---- 0069de10 from 0069f919 ------------------------------------------------

  const GIVE = 0x00763e60, GIVE2 = 0x00763e70;            // a contract's marks +0x25, +0x26
  const VALUE = 0x006861d0, LEVEL = 0x00678810, MOVE = 0x0067a890;
  const TOP = 0x00755c40, SECOND = 0x00755b70;            // the club's lists the people are moved to
  const SCORE = 0x0067c630;

  // The frame of 0069de10 is laid out in game-day-slr.js. f: its S, E, the
  // record, the person, the flags, the id and the registers; from: the
  // block to go on at ('own' 0069f919, 'sum' 006a033d, 'fill' 006a0a1d).
  // Returns eax; the caller takes the exception record off.
  function tail(R, f, from) {
    const m = R.m;
    const { S, E, rec, p, fl, a2 } = f;
    const b = o => m.u8(u32(S + o)), wb = (o, v) => m.w8(u32(S + o), v);
    const d = o => m.u32(u32(S + o)), wd = (o, v) => m.w32(u32(S + o), v);
    const s = d(0x18), K = d(0x1c);
    const r = regs(R, { ebx: f.ebx, ebp: u32(E - 4), esi: f.esi, edi: f.edi });
    const c = caller(R, S, r);
    const count = () => m.i8(u32(rec + 1));
    const ent = off => u32(m.u32(u32(rec + 4)) + off);
    // the first entry of the club's list +0x58
    const first = () => (m.i8(u32(K + 0x60)) > 0 ? c.X(u32(K + 0x58), 0x24, 0) : 0);
    const isKind = (addr, e) => c.a(addr, null, m.u8(e)) !== 0;
    if (from === 'own') ownPeople();
    if (from === 'fill' || (sumUp() && (fl & 0x20) === 0)) fill();
    return leave();

    // 0069f919: a mark (+0x25, +0x26) for each of the club's own people
    // left, and the list he is moved to while a window is open (+0x17)
    function ownPeople() {
      const n = i16(d(0x20));
      wd(0x10, 0);
      wd(0x44, u32(n));
      if (n <= 0) return;
      r.ebx = p;
      r.esi = K;
      do {
        ownOne(d(0xa70 + 4 * d(0x10)));
        r.esi = K;
        r.ebx = p;
        wd(0x10, d(0x10) + 1);
      } while (i32(d(0x10)) < i32(d(0x44)));
    }
    function ownOne(pl) {
      r.edi = pl;
      const X = vb(m, pl, 4);
      const mk = c.X(X, 0xe4, p);
      wd(0x20, mk);
      if (mk === 0) { h('f966'); return; }   // untested
      const give = v => c.A(GIVE, mk, v), give2 = v => c.A(GIVE2, mk, v);
      const open = b(0x17) !== 0;
      const move = to => c.A(MOVE, s, pl, K, to);
      const age = () => i8(c.X(X, 0x28, 0));
      // his age against 0074f120 of the second list's holder
      const secondAge = () => {
        r.ebx = X;
        wb(0x27, c.A(0x0074f120, c.A(SECOND, K)));
        return age() - i8(b(0x27));
      };
      const second = () => { if (open) { r.esi = K; move(c.A(SECOND, K)); } };
      const top = () => { if (open) move(c.A(TOP, K)); };
      const value = (flags, by) => c.A(VALUE, pl, 0, flags, p, by, ...zeros(9));
      const onLoan = () => c.x(pl, 0x50, 0, 0) !== 0;
      const listed = () => c.a(0x007225c0, null, c.X(X, 0x9c)) !== 0;

      if (c.x(mk, 0x1c) === 1) {
        h('f97b');
        give(4);
        if (open) move(first());
        return;
      }
      if ((m.u8(u32(mk + 0x26)) >>> 3) & 1) { h('f9d3'); give(7); return; }   // untested
      if (m.u8(u32(X + 0x10)) & 1) { h('f9f0'); give(4); return; }   // untested
      if (i32(c.X(X, 0x1cc, 1)) < 0x12c && age() > 0x14) { h('fa32'); return; }
      const kind = m.u8(u32(rec + 1));
      if (kind === 4 || kind === 0xb) byLevel();
      else plain();
      agent();

      // 0069fa4e
      function plain() {
        
        if (c.a(0x006785c0, s, pl) !== 0) { h('fa5c'); return notListed(); }
        if (c.a(0x00691b20, s, p, pl, d(0x7c)) !== 0) {
          h('fa8d');
          // 00756af0 takes the 1; the nine zeros stay for 006861d0
          const by = c.under(zeros(9), () => c.A(0x00756af0, K, 1));
          const v = value(d(0x34) | 0x180, by);
          wd(0x28, v);
          w64(m, S + 0x98, i32(v));
          const lim = c.A(LEVEL, p, 4, 0);
          wd(0x28, lim);
          const both = v2 => { give2(v2); give(5); };
          if (i32(lim) * f64(m, 0x00beda10) < f64(m, S + 0x98) && !onLoan()) { h('fb03'); top(); return both(6); }
          if (c.A(SECOND, K) !== 0) {
            if (secondAge() < 0) { h('fb5a'); second(); return both(4); }
            h('fb94');
          }
          top();
          if (age() <= 0x12 || onLoan()) { h('fb79'); return both(4); }   // untested
          h('fbd9');
          return both(6);
        }
        const g = c.A(0x00691bd0, s, pl);
        wb(0x30, g);
        if ((g & 0xff) !== 7) {
          h('fbef');
          r.ebx = mk;
          give(d(0x30));
          give2(4);
          if (!open) return;
          if (i8(b(0x30)) >= 4 && c.A(TOP, K) !== 0) { h('fc2e'); return move(c.A(TOP, K)); }   // untested
          h('fc19');
          return move(first());
        }
        const role = m.u32(u32(p + 0x30));
        if (role !== 0 && c.x(role, 0x1c, 1) !== 0 && c.A(SECOND, K) !== 0) {
          if (secondAge() <= 0) {
            h('fc90');
            r.esi = mk;
            give(6);
            if (age() > 0x12 && !onLoan()) { h('fcc3'); give2(2); }
            give2(4);
            return second();
          }
          h('fcda');
          r.ebx = p;
          r.esi = K;
        }
        if (i8(c.X(pl, 0x19c)) > 0) {
          if (age() < 0x23 && i8(c.X(pl, 0x19c)) > 0x41) {
            const v = value(d(0x34) | 0x180, d(0x7c));
            wd(0x28, v);
            if (i32(v) < i32(c.A(LEVEL, p, 4, 0))) { h('fe00'); return notListed(); }
            h('fd5f');
            r.ebx = mk;
            give(4);
            give2(4);
            return top();
          }
          if (i8(c.X(pl, 0x19c)) > 0x23) {
            const v = value(d(0x34) | 0x180, d(0x7c));
            wd(0x28, v);
            const enough = i32(v) >= i32(c.A(LEVEL, p, 4, 0));
            h(enough ? 'fdd0' : 'fdcc');
            give(enough ? 4 : 7);
            if (!listed()) { h('fdf8'); give2(5); }
            return top();
          }
          h('fd7f');   // untested
          return notListed();
        }
        if (age() > 0x16) {
          if (!listed()) { h('fe7b'); r.esi = mk; give(7); give2(5); }
          return;
        }
        if (c.A(SECOND, K) !== 0) {
          if (secondAge() <= 0) { h('fece'); give(6); return second(); }
          h('fef5');
          r.ebx = p;
          r.esi = K;
        }
        h('fefc');
        give(7);
        top();
        r.ebx = role;
        if (role !== 0 && c.x(role, 0x1c, 1) !== 0 && !onLoan() && !listed()) { h('ff76'); give2(7); }   // untested
        return;
      }
      // 0069fe00
      function notListed() {
        if (!listed()) { h('fe21'); r.ebx = mk; give(7); give2(5); }
        top();
      }

      // 0069ff86: the records of 4 or 11 entries: by the value in three ways
      function byLevel() {
        h('ff86');
        for (const [k, o] of [[1, 0x28], [2, 0x2c], [3, 0x78], [4, 0x70], [5, 0xc0], [6, 0x98]]) wd(o, c.A(LEVEL, p, k, 0));
        const by = () => (c.A(0x0074f5b0, p, 1) !== 0 ? c.A(0x0074f5b0, p, 1) : c.A(0x00756af0, K, 1));
        let v = value(0x1005c82, by());
        r.esi = v;
        const v2 = value(0x1005d02, by());
        wd(0x3c, i32(v2) > i32(v) ? v2 : v);
        value(0x1005d82, by());
        const plus = c.A(0x00752d70, K, X);
        r.ebx = lo(r.ebx, plus);
        const more = (plus - c.A(0x00752dd0, K, X)) & 0xff;
        r.ebx = lo(r.ebx, more);
        wd(0x3c, d(0x3c) + 20 * i8(more));
        v = r.esi = u32(v + 20 * i8(more));
        const max = () => i32(d(0x3c));
        if (i32(v) >= i32(d(0x28))) { h('10b'); give(2); }
        else if (i32(v) >= i32(d(0x2c))) { h('121'); give(3); }   // untested
        else if (i32(v) >= i32(d(0x78))) { h('137'); give(4); }
        else if (age() < 0x17 && c.x(X, 0x68) === 0 && max() >= Math.max(i32(d(0x70)), i32(d(0xc0)))) { h('18a'); give(5); }
        else if (age() < 0x17 && max() >= i32(d(0x98))) { h('1be'); give(6); }   // untested
        else {
          const rep = i16(c.X(pl, 0x10));
          r.esi = K;
          wd(0x98, rep);
          w64(m, S + 0xc0, rep);
          const club = i16(c.A(0x00754570, K));
          wd(0x98, club);
          if (club * f64(m, 0x00ab6d28) < f64(m, S + 0xc0)) {
            const big = i16(c.A(0x00754570, K)) >= 0x1770;
            h(big ? '22e' : '237');
            give(big ? 3 : 4);
          } else { h('240'); r.esi = mk; give(7); give2(5); }
        }
        if (!open) return;
        h('25e');
        r.esi = K;
        move(first());
      }

      // 006a0286: his agent and his club's
      function agent() {
        if (c.X(X, 0x90) === 0 || c.A(0x00723c90, X) === 0) return;
        r.esi = X;
        const a = r.ebx = c.A(0x0074d2e0, c.A(0x00723c90, X));
        if (c.A(0x0074d2e0, c.X(X, 0x90)) !== a) { h('321'); return; }
        h('2eb');
        const own = c.under([0], () => c.A(0x00722050, X));
        r.esi = K;
        const v = c.A(0x00685e10, K, own, 0);
        const own2 = c.under([v], () => c.A(0x00722050, X));
        c.A(0x007852e0, own2, v);
      }
    }

    // 006a033d: the person's scale +0x28 set from the mean distance; far
    // off, the whole is done again (once: flag 0x100). false: done again
    function sumUp() {
      const n = r.ebx = d(0x94);
      if (n !== 0 && (fl & 0x100) === 0) {
        r.esi = fl;
        r.edi = p;
        const v = c.A(LEVEL, p, 1, 0);
        const t = i32(div(d(0x8c), i32(n)) + v);
        wd(0x44, v);
        wd(0x30, t < 1 ? 1 : t);
        const LOW = f64(m, 0x00ab5ec8), HIGH = f64(m, 0x00ab5ec0);
        const clamp = q => (q < LOW ? LOW : q > HIGH ? HIGH : q);
        let x = clamp(i32(v) / i32(d(0x30)));
        const was = f64(m, u32(p + 0x28));
        let y = was / x;
        if (y < LOW) { h('3d2'); x = was + was; y = was / x; }
        else if (y > HIGH) { h('3ea'); x = was * LOW; y = was / x; }
        w64(m, u32(p + 0x28), clamp(y));
        const again = b(0xf) !== 0 && (x < f64(m, 0x00bfe2e0) || x > f64(m, 0x00bfe2d8));
        if (again || x < f64(m, 0x00beda10) || x > f64(m, 0x00adb570)) {
          h(again ? '450' : '4ef');
          r.esi = u32(fl | 0x100);
          c.A(0x0069de10, s, rec, p, r.esi, NONE);
          return false;
        }
        h('488');
      }
      c.A(0x00722010, vb(m, d(0x7c), 4));
      // the staff by what they do: each kind's list, the best first, onto
      // the entries of that kind; the best left over is kept for later
      staff({ list: u32(S + 0x80), from: 0x00756d20, kind: 0x10, is: k => k === 0x10 || k === 0x12, id: '4bf' });
      staff({ list: u32(S + 0x58), from: 0x00756cb0, kind: 0x14, n: 0x44, rest: 0xb0, id: '5e7' });
      staff({ list: u32(S + 0x4c), from: 0x00756c30, kind: 2, n: 0x30, rest: 0xb8, id: '6f8' });
      staff({ list: u32(S + 0x64), from: 0x00756e50, kind: 0xc, n: 0x28, rest: 0xbc, id: '808' });
      r.ebx = u32(K + 0xc4);
      staff({ list: r.ebx, kind: 0xe, n: 0x28, bytes: 0x44, rest: 0xb4, id: '916' });
      return true;
    }
    function staff(o) {
      const { list, kind } = o;
      const is = o.is || (k => k === kind);
      if (o.from) c.A(o.from, K, list);
      const n = m.i8(u32(list + 8));
      wb(0xf, n);
      if (n === 0) return;
      h(o.id);
      if (o.bytes === undefined) r.ebx = u32(n);
      if (o.n !== undefined) wd(o.n, n);
      if (o.bytes !== undefined) wd(o.bytes, 8 * n);
      r.esi = u32(8 * n);
      const t = r.edi = c.A(ALLOC, null, u32(8 * n));
      if (t === 0) no(0x006a04e3);                          // out of memory
      r.esi = 0;
      if (kind === 0xc && n > 0) r.ebx = p;
      for (let i = 0; i < n; i++) {
        r.esi = u32(i);
        const who = c.X(list, 0x24, i);
        m.w32(u32(t + 8 * i), who);
        m.w32(u32(t + 8 * i + 4), c.A(SCORE, who, p, kind, 0));
        r.esi = u32(i + 1);
      }
      c.A(QSORT, null, t, u32(n), 8, 0x00678f40);
      const idOf = i => m.u32(u32(vb(m, m.u32(u32(t + 8 * i)), 4) + 8));
      const running = kind === 0x10 || kind === 0xe;        // the offset kept at +0x28
      r.esi = running ? rec : 0;
      if (kind === 2) r.ebx = rec;
      let used = 0, i = 0;
      wd(0x10, 0);
      if (count() > 0 && running) wd(0x28, 0);
      while (i < count() && i8(used) < n) {
        const e = ent(0x28 * i);
        if (is(m.u8(e) & 0xfe)) {
          m.w32(u32(e + 0x1c), idOf(used));
          if (running) r.ebx = m.u32(u32(m.u32(u32(m.u32(u32(t + 8 * used)) + 4)) + 4));
          used++;
        }
        i++;
        wd(0x10, i);
        if (running) wd(0x28, 0x28 * i); else r.esi = u32(0x28 * i);
        if (kind === 0xc) r.ebx = u32(count());
      }
      if (o.rest !== undefined && i8(used) < n) {
        h(o.id + ':rest');
        if (kind === 0x14) r.ebx = m.u32(u32(t + 8 * n - 8));
        wd(o.rest, idOf(n - 1));
      }
      c.A(FREE, null, t);
    }

    // 006a0a1d: the entries given people from outside
    function fill() {
      r.ebx = p;
      const boss = () => c.A(0x0074f5b0, p, 1);
      if (boss() !== 0 && c.A(0x00722090, vb(m, boss(), 4)) !== 0) {
        const con = c.A(0x00722090, vb(m, boss(), 4));
        if (m.u8(u32(con + 0xb4)) & 8) { h('a61'); return; }   // untested
      }
      const any = c.under([0], boss);
      r.esi = rec;
      c.A(0x006859b0, s, rec, any !== 0 ? d(0x74) : 0, 0);
      wd(0x10, 0);
      if (count() > 0) {
        r.edi = 0;
        wd(0x34, 0);
        do {
          fillOne(r.edi);
          wd(0x10, d(0x10) + 1);
          r.edi = u32(r.edi + 0x28);
          wd(0x34, r.edi);
        } while (i32(d(0x10)) < count());
        if (b(0x4b) !== 0 && c.a(0x006e02b0, m.u32(u32(s + 0x70))) !== 0 && c.a(0x0074ecf0, p, 0) === 0) {
          h('e1b');
          c.A(0x00699760, s, p);
        }
      }
      c.A(0x0067e5c0, s, rec, d(0x74));
      r.edi = 0;
      wd(0x10, 0);
      if (count() > 0) {
        do {
          r.ebx = p;
          dates(r.edi);
          wd(0x10, d(0x10) + 1);
          r.edi = u32(r.edi + 0x28);
        } while (i32(d(0x10)) < count());
        r.edi = 0;
      }
      if (b(0x3a) === 0) return;
      wd(0x10, r.edi);
      if (count() <= 0) return;
      wd(0x90, 0);
      do {
        staffWanted(ent(d(0x90)));
        wd(0x90, d(0x90) + 0x28);
        wd(0x10, d(0x10) + 1);
      } while (i32(d(0x10)) < count());
    }

    // the money left (+0x74), an entry's price taken off (not below 0)
    function spend(e) {
      const left = i32(d(0x74) - m.u32(u32(e + 0xc)));
      wd(0x74, left < 0 ? 0 : left);
    }
    // the club may borrow: the division (the club's vf 0x34) has 10 clubs
    // or its vf 0x1c(1)
    function mayLoan() {
      const league = () => c.X(K, 0x34);
      if (league() === 0) return false;
      return m.i16(u32(league() + 0x60)) >= 0xa || c.x(league(), 0x1c, 1) !== 0;
    }
    function younger(e) { const k = m.u8(u32(e + 0x26)); return k === 2 || k === 3 || k === 4; }
    function playing(e) { return c.a(0x006797e0, null, e) === 2 || c.a(0x006797e0, null, e) === 1; }

    // 006a0ab0
    function fillOne(off) {
      if (m.i32(u32(ent(off) + 0x20)) > -1) return;
      if (!isKind(0x00722520, ent(off))) return;
      let e = ent(off);
      const COPY = u32(S + 0xe8);
      const after = () => c.A(0x006859b0, s, rec, d(0x74), d(0x10));
      if (m.i32(u32(e + 0xc)) > 0) {
        for (let k = 0; k < 0x28; k += 4) m.w32(u32(COPY + k), m.u32(u32(e + k)));
        r.esi = u32(e + 0x28);
        r.edi = a2;
        c.A(0x0068f320, s, p, e, a2, d(0x90), 0, u32(S + 0x98));
        r.ebx = rec;
        const id = m.i32(u32(ent(off) + 0x14));
        if (id > -1) {
          h('b33');
          r.esi = K;
          if (mayLoan() && c.a(0x00754f20, K) !== 0) {
            e = ent(off);
            if (playing(e) && younger(e)) {
              h('bae');   // untested
              c.A(0x00690190, s, p, u32(S + 0x3b), COPY, m.u32(u32(e + 0x14)), u32(S + 0x44));
              if (i32(d(0xfc)) > -1 && b(0x3b) !== 0 && i32(d(0x44)) > i32(d(0x98))) {
                h('bf0');   // untested
                e = ent(off);
                for (let k = 0; k < 0x28; k += 4) m.w32(u32(e + k), m.u32(u32(COPY + k)));
                r.esi = u32(COPY + 0x28);
                r.edi = u32(e + 0x28);
              }
            }
          }
          e = ent(off);
          if (m.u8(u32(e + 0x25)) === 4 || m.u8(u32(e + 0x24)) === 1) { h('c1e'); spend(e); }
        } else if (id === -1) {
          h('c38');
          r.esi = K;
          if (mayLoan() && younger(ent(off))) {
            h('c84');
            c.A(0x00690190, s, p, u32(S + 0x3b), ent(off), a2, 0);
            if (m.i32(u32(ent(off) + 0x14)) === -1) { h('ca8'); wb(0x4b, 1); }
          }
        }
        after();
        r.esi = rec;
        r.edi = off;
        r.ebx = p;
        return;
      }
      if (!playing(e)) {
        if (m.u32(u32(e + 0x14)) === NONE && m.u32(u32(e + 0x1c)) === NONE && m.u32(u32(e + 0xc)) === 0) {
          h('d09');   // untested
          c.A(0x00690be0, s, p, e);
          m.w32(u32(ent(off) + 0xc), 0x1f4);
        }
        return;
      }
      if (younger(e)) {
        h('d37');
        c.A(0x00690190, s, p, u32(S + 0x3b), e, a2, 0);
        e = ent(off);
        if (m.u32(u32(e + 0x14)) === NONE) {
          if (m.u32(u32(e + 0x1c)) === NONE) {
            h('d62');
            c.A(0x00690be0, s, p, e);
            m.w32(u32(ent(off) + 0xc), 0x1f4);
          } else { h('d7a'); c.A(0x0068f320, s, p, e, a2, d(0x90), 0, 0); }
          e = ent(off);
          if (m.i32(u32(e + 0x14)) > -1) {
            if (m.u8(u32(e + 0x25)) === 4) { h('da9'); spend(e); }
          } else { h('dc1'); wb(0x4b, 1); }
        }
      }
      after();
    }

    // three times as many days for a manager of a club whose byte +0xbf is 0
    function longer(off) {
      const at10 = () => u32(ent(off) + 0x10);
      if (c.A(0x0074d2f0, p) !== 0 && m.u8(u32(c.A(0x0074d2f0, p) + 0xbf)) === 0) {
        h('e98');
        m.w16(at10(), 3 * m.u16(at10()));
      }
    }
    // 006a0e4e: how long the entry stands, and the date an offer may be made
    function dates(off) {
      if (m.i32(u32(ent(off) + 0x20)) > -1) return;
      if (m.u32(u32(ent(off) + 0x1c)) === NONE) {
        h('e67');
        m.w16(u32(ent(off) + 0x10), c.A(RAND, RNG, 0xa) + 1);
        longer(off);
      }
      if (m.u8(ent(off)) !== 1) return;
      wd(0x44, c.A(PART, null, m.u8(0x00d0d312)));
      const l = c.A(0x006c02f0, d(0x44), first());
      wd(0x30, l);
      const id = m.i32(u32(ent(off) + 0x14));
      if (l === 0 || id <= -1) {
        if (id === -1) {
          h('109a');
          m.w16(u32(ent(off) + 0x10), i8(c.A(RAND, RNG, 0xa)));
          longer(off);
        }
        return;
      }
      if (c.a(0x00808b20, l) === 0) { h('1076'); c.A(0x0067b0e0, s, ent(off), K, NONE, NONE); return; }   // untested
      const all = m.u32(0x00d54efc);
      let x = 0;
      if (id < m.i32(u32(all + 0x14))) x = c.X(u32(all + 0xc), 0x24, id);
      else if (id < m.i32(u32(m.u32(all) + 8))) { h('f49'); x = c.X(m.u32(all), 0x24, id); }
      r.ebx = x;
      if (x === 0) { h('f57'); return; }   // untested
      const y = first();
      const flag = m.i8(u32(ent(off) + 0x24)) > 0 ? 1 : 0;
      c.A(0x00806b70, l, u32(S + 0x98), y, x, flag, 0, 0, 1);
      wb(0x1f94, 7);
      const days = c.A(DAYS, u32(S + 0x98), DATE);
      if (i16(days) < 2) {
        h('fc6');
        c.A(0x00807160, l, u32(S + 0xc0), first(), x, 0);
        wb(0x1f94, 8);
        const n = c.A(DAYS, u32(S + 0xc0), DATE);
        c.A(0x0067b0e0, s, ent(off), K, NONE, n);
        wd(0xc0, DATE_VT);
      } else {
        h('104a');
        c.A(0x0067b0e0, s, ent(off), K, days, NONE);
      }
      wb(0x1f94, 6);
      wd(0x98, DATE_VT);
    }

    // 006a1121: the entries for staff: the wanted numbers by kind
    // (+0x42, +0x3a, +0x49, +0x4a, +0x43) used up, somebody looked for
    // (00699fe0), the one there kept when he is the better
    function staffWanted(e) {
      r.esi = e;
      if (m.i32(u32(e + 0x20)) > -1 || isKind(0x00722520, e)) return;
      for (const [addr, o] of [[0x007225c0, 0x42], [0x00722600, 0x3a], [0x00722620, 0x49], [0x00722650, 0x4a], [0x00722640, 0x43]]) {
        if (!isKind(addr, e)) continue;
        wb(o, b(o) - 1);
        if (b(o) & 0x80) { h('11c3'); return; }
        break;
      }
      const seek = () => c.A(0x00699fe0, s, p, e, NONE);
      const boss = () => c.A(0x0074f5b0, p, 1);
      const people = () => m.u32(m.u32(u32(s + 0x60)));
      const person = id => { const L = people(); return id < m.i32(u32(L + 8)) ? c.X(L, 0x24, id) : 0; };
      if (m.u32(u32(e + 0x1c)) !== NONE) {
        if (isKind(0x007225c0, e)) {
          r.edi = p;
          if (boss() !== 0 && c.a(0x007225e0, null, c.X(vb(m, boss(), 4), 0x9c)) === 0) { h('121c'); return; }
          h('1222');   // untested
          seek();
          return;
        }
        if (boss() === 0) { h('123e'); return; }   // untested
        const who = person(m.i32(u32(e + 0x1c)));
        if (who === 0) { h('1261'); return; }   // untested
        const now = r.edi = c.A(0x00722010, who);
        if (now !== 0) { if (keep(now)) return; }
        else { h('1278'); m.w32(u32(e + 0x1c), NONE); seek(); }   // untested
      } else { h('127f'); seek(); }

      // 006a128f: one of the club's staff left over for this kind goes
      let id = -1;
      for (const [o, addr] of [[0xb0, 0x00722600], [0xb8, 0x00722620], [0xbc, 0x00722650], [0xb4, 0x00722640]]) {
        r.edi = d(o);
        if (i32(d(o)) > -1 && isKind(addr, e)) { id = i32(d(o)); break; }
      }
      if (id === -1) return;
      const out = person(id);
      r.esi = out;
      if (out === 0 || c.A(0x00722050, out) !== 0 || c.A(0x00722010, out) === 0) { h('12ce'); return; }   // untested
      if (i32(c.X(out, 0x1cc, 1)) <= 0x16d) { h('1305'); return; }   // untested
      h('130b');   // untested
      r.edi = K;
      const o = c.A(0x0067b570, s, K, out, 0);
      if (o !== 0) { h('1320'); m.w32(u32(o + 0x1c), NONE); m.w32(u32(o + 0x14), NONE); }   // untested
      r.ebx = m.u32(K);
      const k = c.under([0, 1, 1], () => c.X(out, 0x9c));
      c.X(K, 0x30, out, k, 0, 1, 1);

      // 006a1347: true when the entry is done
      function keep(q) {
        const Y = vb(m, boss(), 4), X = r.ebx = vb(m, q, 4);
        wd(0x44, c.X(Y, 0x1cc, 1));
        if (i32(c.X(X, 0x1cc, 1)) <= i32(d(0x44)) || i32(c.X(X, 0x1cc, 1)) <= 0x16d) {
          h('14da');
          m.w32(u32(e + 0x14), m.u32(u32(e + 0x1c)));
          return true;
        }
        r.ebx = p;
        const score = c.A(SCORE, q, p, m.u8(e), 0);
        r.edi = s;
        wd(0x98, score);
        seek();
        const nid = m.i32(u32(e + 0x14));
        if (nid <= -1 || nid === m.i32(u32(e + 0x1c))) { h('13da'); return true; }
        r.edi = m.u32(u32(s + 0x60));
        const z = person(nid);
        r.edi = z;
        if (z === 0) { h('1401'); return true; }   // untested
        const w = r.ebx = c.A(0x00722010, z);
        if (w === 0 || c.X(z, 0x98) === K) { h('1412'); return true; }   // untested
        const other = c.A(SCORE, w, p, m.u8(e), 0);
        wd(0x44, other);
        if (!(i32(score) * f64(m, 0x00adc648) > i32(other))) { h('145a'); return false; }   // untested
        h('1460');
        m.w32(u32(e + 0x14), m.u32(u32(e + 0x1c)));
        c.A(0x0067b830, s, z, K);
        return true;
      }
    }

    // 006a1509: the string objects released; al 1
    function leave() {
      r.edi = 0;
      wd(0xa8, DATE_VT);
      wd(0xa0, DATE_VT);
      r.esi = STR_VT;
      r.eax = DATE_VT;
      for (const o of [0x64, 0x4c, 0x58, 0x80]) {
        const x = r.eax = d(o + 4);
        wd(o, STR_VT);
        if (x !== 0) { c.A(FREE, null, x); if (o !== 0x80) wd(o + 4, 0); }
        if (o !== 0x80) wb(o + 8, 0);
      }
      return lo(r.eax, 1);
    }
  }

  // ---- small ones ------------------------------------------------------------

  // 006785c0 (thiscall; a player; ret 4): al 1 when two or three of: his
  // reputation (vf 0xe0) above 15, the bytes of vf 0x174, 0x178 and 0x17c
  // below 5
  def(0x006785c0, 1, 'u32', (R, s, pl) => {
    const m = R.m, E = R.sp;
    pl = u32(pl);
    if (pl === 0) return lo(0, 0);                                      // untested
    save(R, E, 'esi');
    const r = regs(R, { eax: pl }), c = caller(R, E - 4, r);
    const X = vb(m, pl, 4);
    c.A(0x007220f0, X);
    const q = r.esi = c.A(0x00722050, X);
    if (q === 0) { h('85f2'); return 0; }                               // untested
    save(R, E - 4, 'ebx');
    c.esp = E - 8;
    const Y = vb(m, q, 4);
    let n = 0;
    const one = yes => { if (yes) n++; r.ebx = lo(r.ebx, n); };
    one(i8(c.X(q, 0xe0)) > 0xf);
    for (const slot of [0x174, 0x178, 0x17c]) one(i8(c.X(Y, slot)) < 5);
    return lo(r.eax, n > 2 ? 1 : 0);
  });

  // 00691b20 (thiscall; the person, a player, the club's first person; ret
  // 0xc): al 1 for a player of 23 or less worth the level 5 of his manager
  def(0x00691b20, 3, 'u32', (R, s, p, pl, q) => {
    const m = R.m, E = R.sp;
    p = u32(p); pl = u32(pl); q = u32(q);
    save(R, E, 'esi');
    if (pl === 0) return lo(eaxIn(R), 0);                               // untested
    save(R, E - 4, 'ebx');
    if (p === 0) return lo(eaxIn(R), 0);                                // untested
    const r = regs(R, { ebx: p, esi: pl }), c = caller(R, E - 8, r);
    const X = vb(m, pl, 4);
    if (i8(c.X(X, 0x28, 0)) > 0x17) { h('1b38'); return lo(r.eax, 0); }
    save(R, E - 8, 'edi');
    if (q === 0) return lo(r.eax, 0);                                   // untested
    r.edi = q;
    c.esp = E - 0xc;
    const by = c.under(zeros(9), () => c.A(0x0074f5b0, p, 1));
    const v = r.ebx = c.A(0x006861d0, pl, 0, 0x5f02, p, by, ...zeros(9));
    const n = c.A(0x00722010, vb(m, q, 4));
    const boss = c.under([5, n], () => c.A(0x00723c90, X));
    const lim = c.A(0x00678810, boss, 5, n);
    return lo(lim, i32(v) >= i32(lim) ? 1 : 0);
  });

  // the club's people of one kind put into a list (its vf 4): over the
  // entries of the club's list +0x58. 00756d20 / 00756cb0: the one
  // 0074f5b0(1) / 0074f6c0 gives
  function gather1(addr, get) {
    const id = (addr & 0xffff).toString(16);
    def(addr, 1, 'u32', (R, K, list) => {
      const m = R.m, E = R.sp;
      K = u32(K); list = u32(list);
      const n = m.u8(u32(K + 0x60)), AT = u32(E + 4);
      save(R, E - 8, 'ebp');
      m.w8(u32(E - 5), n);
      const r = regs(R, { ebp: list }), c = caller(R, E - 0x18, r);
      if (list === 0) return r.eax;                                     // untested
      save(R, E - 0xc, 'ebx');
      m.w8(AT, 0);
      r.ebx = lo(r.ebx, 0);
      if (i8(n) <= 0) return r.eax;                                     // untested
      save(R, E - 0x10, 'esi', 'edi');
      r.edi = u32(K + 0x58);
      let i = 0;
      do {
        const e = r.esi = c.X(r.edi, 0x24, m.u32(AT));
        if (e !== 0 && get(c, e) !== 0) {
          h(id);
          const vt = m.u32(list);
          m.w32(u32(E - 4), vt);
          const o = get(c, e);
          c.A(m.u32(u32(vt + 4)), list, o);
        }
        i = (i + 1) & 0xff;
        r.ebx = lo(r.ebx, i);
        m.w8(AT, i);
      } while (i8(i) < i8(m.u8(u32(E - 5))));
      return lo(r.eax, n);
    });
  }
  gather1(0x00756d20, (c, e) => c.A(0x0074f5b0, e, 1));
  gather1(0x00756cb0, (c, e) => c.A(0x0074f6c0, e));
  // 00756c30 / 00756e50: all of the entry's own list at +0x6c / +0x50
  function gather2(addr, off) {
    const id = (addr & 0xffff).toString(16);
    def(addr, 1, 'u32', (R, K, list) => {
      const m = R.m, E = R.sp;
      K = u32(K);
      const n = m.u8(u32(K + 0x60)), I = u32(E - 4), J = u32(E + 4);
      m.w8(u32(E - 5), n);
      m.w8(I, 0);
      const r = regs(R, {});
      if (i8(n) <= 0) return r.eax;                                     // untested
      save(R, E - 8, 'ebx', 'ebp', 'esi', 'edi');
      list = r.edi = u32(list);
      r.ebp = u32(K + 0x58);
      const c = caller(R, E - 0x18, r);
      do {
        const e = c.X(r.ebp, 0x24, m.u32(I));
        if (e !== 0) {
          const l = r.esi = u32(e + off);
          let j = 0;
          r.ebx = lo(r.ebx, 0);
          m.w8(J, 0);
          if (m.i8(u32(l + 8)) > 0) {
            h(id);
            do {
              c.X(list, 4, c.X(l, 0x24, m.u32(J)));
              j = (j + 1) & 0xff;
              r.ebx = lo(r.ebx, j);
              m.w8(J, j);
            } while (i8(j) < m.i8(u32(l + 8)));
          }
        }
        m.w8(I, m.u8(I) + 1);
      } while (m.i8(I) < m.i8(u32(E - 5)));
      return lo(r.eax, n);
    });
  }
  gather2(0x00756c30, 0x6c);
  gather2(0x00756e50, 0x50);

  // 00678f40 (cdecl, two of the pairs (staff, score)): qsort's order, the
  // greater score first, then the greater vf 8 of the staff
  def(0x00678f40, 2, 'u32', (R, _, x, y) => {
    const m = R.m, E = R.sp;
    x = u32(x); y = u32(y);
    save(R, E, 'esi');
    const d = i32(m.u32(u32(x + 4)) - m.u32(u32(y + 4)));
    if (d !== 0) return u32(d);
    h('8f57');
    save(R, E - 4, 'edi');
    const r = regs(R, { esi: vb(m, m.u32(y), 4) }), c = caller(R, E - 8, r);
    const a = r.edi = c.X(vb(m, m.u32(x), 4), 8);
    return u32(a - c.X(r.esi, 8));
  });

  // 00691bd0 (thiscall; a player of the club; ret 4): how much he is
  // wanted at his club: 7 (sell), 3 or 4 (keep)
  def(0x00691bd0, 1, 'u32', (R, s, pl) => {
    const m = R.m, E = R.sp, T = u32(E - 0x1c);
    pl = u32(pl);
    save(R, E - 0xc, 'esi');
    m.w32(u32(E - 8), 0);
    if (pl === 0) return lo(eaxIn(R), 0);                               // untested
    const r = regs(R, { esi: pl }), c = caller(R, E - 0x10, r);
    let X = vb(m, pl, 4);
    const seven = () => lo(r.eax, 7);
    if (c.A(0x00723c90, X) === 0 || c.X(X, 0x98) === 0) { h('1e94'); return seven(); }   // untested
    const q = r.esi = c.A(0x00722050, X);
    X = vb(m, q, 4);
    if (i8(c.X(X, 0x28, 0)) < 0x1a || i8(c.X(X, 0x16c)) < 0xa) { h('1e94b'); return seven(); }
    save(R, E - 0x10, 'edi');
    c.esp = E - 0x14;
    const days = i32(c.X(X, 0x1cc, 1));
    r.edi = u32(days);
    if (days < 0x16d) { h('1c89'); return seven(); }   // untested
    if (c.A(0x007cb1f0, q) !== 0) {
      h('1c9e');
      const o = c.A(0x007ca920, c.A(0x007cb1f0, q));
      m.w32(u32(E - 8), o);
      if (i16(o) < 0x64) { h('1cb4'); return seven(); }
    }
    save(R, E - 0x14, 'ebx');
    c.esp = E - 0x18;
    save(R, E - 0x18, 'ebp');
    c.esp = T;
    const f = Math.imul(i8(c.X(X, 0x16c)), days);
    r.ebx = u32(f);
    r.ebp = X;
    const a1 = i8(c.X(q, 0x108));
    r.edi = u32(a1);
    const g = Math.imul(a1 + i8(c.X(X, 0x164)), f);
    r.edi = u32(g);
    r.ebx = X;
    m.w32(u32(T + 0x10), X);
    m.w32(u32(T + 0x18), X);
    r.ebp = m.u32(X);
    const w = i8(c.X(X, 0x1ac, c.X(X, 0x98)));
    r.ebp = u32(w);
    m.w32(u32(T + 0x18), m.u32(X));
    const w2 = i8(c.X(X, 0x1b0, c.X(X, 0x98)));
    let v = div(Math.imul(i16(m.u16(u32(T + 0x14))) + 2 * (w2 - w), g), 5000);
    v = v < 0 ? 0 : v > 0x2710 ? 0x2710 : v;
    r.edi = u32(v);
    const mine = () => c.A(0x00723c90, X);
    const by = c.under(zeros(9), () => c.A(0x0074f5b0, c.under([1], mine), 1));
    const who = c.under([by, ...zeros(9)], mine);
    v = i32(v + c.A(0x006861d0, q, 0, 0x5882, who, by, ...zeros(9)));
    r.edi = u32(v);
    if (i8(c.X(X, 0x28, 0)) > 0x20) {
      h('1dfd');
      const y1 = 0x20 - i8(c.X(X, 0x28, 0));
      r.ebp = u32(y1);
      const y2 = Math.imul(y1, i8(c.X(X, 0x28, 0)) - 0x20);
      r.ebp = u32(Math.imul(y2, 1000));
      v = i32(v + Math.imul(y2, 1000));
      r.edi = u32(v);
    }
    const level = k => i32(c.A(0x00678810, c.under([k, 0], mine), k, 0));
    if (v > level(2)) { h('1e5d'); return lo(r.eax, 3); }
    c.esp = E - 0x14;
    r.ebx = (R.regs || {}).ebx;
    r.ebp = (R.regs || {}).ebp;
    const yes = v > level(4);
    h(yes ? '1e83:4' : '1e83:7');
    return lo(r.eax, yes ? 4 : 7);
  });

  // 007ca920 (thiscall): the person of the id at +4 (in the players' table
  // or the staff's): his 007680c0(2) when he plays, else -1
  def(0x007ca920, 0, 'u32', (R, t) => {
    const m = R.m, id = m.i32(u32(t + 4));
    if (id === -1) return NONE;
    const c = caller(R, R.sp, regs(R, {}));
    const all = m.u32(0x00d54efc);
    let x = 0;
    if (id < m.i32(u32(all + 0x14))) x = c.X(u32(all + 0xc), 0x24, id);
    else if (id < m.i32(u32(m.u32(all) + 8))) x = c.X(m.u32(all), 0x24, id);
    if (x === 0) return NONE;                                           // untested
    const q = c.A(0x00722050, x);
    return q === 0 ? NONE : c.A(0x007680c0, q, 2);
  });

  // 00753250 (thiscall on a club's staff table; a person; ret 4): is he on
  // the list +0x64 with a note of kind 0x33? (from the last back)
  def(0x00753250, 1, 'u32', (R, t, who) => {
    const m = R.m, E = R.sp;
    t = u32(t); who = u32(who);
    m.w32(u32(E - 4), t);
    save(R, E - 4, 'ebx', 'esi', 'edi');
    let i = (m.u8(u32(t + 0x6c)) - 1) & 0xff;
    const r = regs(R, { ebx: lo(regs(R, {}).ebx || 0, i), esi: u32(t + 0x64), edi: who });
    const c = caller(R, E - 0x10, r);
    m.w8(u32(E - 4), i);
    while (i8(i) >= 0) {
      const e = c.X(r.esi, 0x1c, m.u32(u32(E - 4)));
      if (m.u8(e) === 0x33 && m.u32(u32(e + 4)) !== 0 && m.u32(u32(e + 4)) === who) { h('3293'); return lo(r.eax, 1); }   // untested
      i = (i - 1) & 0xff;
      r.ebx = lo(r.ebx, i);
      m.w8(u32(E - 4), i);
    }
    return lo(r.eax, 0);
  });

  // 00678000 (thiscall; a kind of staff, the club's reputation; ret 8): the
  // most paid for one of the kind; only ax is set, so the greater figures
  // lose their upper bits
  def(0x00678000, 2, 'u32', (R, s, kind, rep) => {
    kind = u32(kind);
    rep = i16(rep);
    save(R, R.sp, 'esi');
    const r = regs(R, { esi: kind }), c = caller(R, R.sp - 4, r);
    const pay = rep >= 8000 ? [220000, 110000, 60000, 35000] : rep >= 6000 ? [200000, 100000, 50000, 30000]
      : rep >= 4000 ? [30000, 20000, 20000, 5000] : rep >= 2000 ? [10000, 10000, 10000, 2000] : [5000, 5000, 5000, 1000];
    const i = [0x00722600, 0x00722620, 0x00722650, 0x00722640].findIndex(a => c.a(a, null, kind) !== 0);
    h('8000:' + (i < 0 ? 'none' : i));
    return lo16(r.eax, i < 0 ? 10001 : pay[i]);
  });

  // 006786f0 (thiscall; a mask of positions and sides; ret 4): its row in
  // the tables of candidates
  def(0x006786f0, 1, 'u32', (R, s, w) => {
    w = u32(w);
    if (w & 1) return lo(w, 0);
    if (w & 2) return lo(w, 1);
    for (const [mask, k] of [[0x84, 2], [0x804, 3], [0x2204, 4], [0x88, 5], [0x808, 7], [0x208, 6], [0x90, 8], [0x810, 0xa],
      [0x210, 9], [0xa0, 0xb], [0x820, 0xd], [0x220, 0xc], [0x40, 0xe], [0x20, 0xc], [8, 6], [0x10, 9]]) {
      if ((w & mask) === mask) return lo(w, k);
    }
    return w & 4;
  });

  // 006798f0 (thiscall; the club's reputation, five dwords; ret 0x18): the
  // yearly most for each kind of staff
  def(0x006798f0, 6, 'u32', (R, s, rep, ...to) => {
    rep = i32(rep);
    const v = rep >= 8000 ? [1000000, 400000, 200000, 100000, 100000] : rep >= 6000 ? [600000, 200000, 100000, 50000, 50000]
      : rep >= 4000 ? [400000, 100000, 50000, 30000, 30000] : rep >= 2000 ? [100000, 50000, 30000, 20000, 20000]
        : [35000, 15000, 5000, 5000, 5000];
    h('98f0:' + v[0]);
    to.forEach((a, i) => R.m.w32(u32(a), v[i]));
    // eax holds the address read last into it
    return u32(rep >= 8000 || rep < 4000 && rep >= 2000 ? to[3] : rep >= 4000 && rep < 6000 ? to[2] : to[4]);
  });

  // 0067e5c0 (thiscall; the record, the money; ret 8): what may be paid
  // (+0xc) for each entry for staff
  def(0x0067e5c0, 2, 'u32', (R, s, rec, money) => {
    const m = R.m, E = R.sp, T = u32(E - 0x24), N = u32(E + 8);
    rec = u32(rec);
    const r = regs(R, { ebp: u32(s) }), c = caller(R, E - 0x1c, r);
    save(R, E - 0x14, 'ebp');
    const id = m.i32(u32(rec + 8));
    r.eax = u32(id);
    if (id === -1) return r.eax;                                        // untested
    save(R, E - 0x18, 'edi');
    const all = m.u32(0x00d54edc);
    let K = 0;
    if (id < m.i32(u32(all + 0x14))) K = c.X(u32(all + 0xc), 0x24, id);
    else if (id < m.i32(u32(m.u32(all) + 8))) K = c.X(m.u32(all), 0x24, id);
    r.edi = K;
    if (K === 0) return 0;                                              // untested
    save(R, E - 0x1c, 'ebx', 'esi');
    c.esp = T;
    let bl = 0;
    r.ebx = lo(r.ebx, 0);
    const box = i => u32(T + 0x10 + 4 * i);
    for (let i = 0; i < 5; i++) m.w32(box(i), 0);
    let left = withRegs(R, r, () => ftolAt(R, T, 0x0067e636, i32(money) * f64(m, 0x00be8af8)));
    if (left < 0) left = 0;
    r.esi = u32(left);
    if (c.A(0x00753030, K) !== 0) {
      h('e649');
      const to = [0, 1, 2, 3, 4].map(box);
      const rep = i16(c.under(to, () => c.A(0x00754570, K)));
      c.A(0x006798f0, s, rep, ...to);
    } else {
      h('e676');
      left = i32(money);
      m.w32(box(0), left);
      bl = 1;
    }
    const n = m.i8(u32(rec + 1));
    m.w32(N, 0);
    for (let i = 0; i < n; i++) {
      const e = u32(m.u32(u32(rec + 4)) + 0x28 * i);
      const k = [0x10, 0x14, 2, 0xc, 0xe].indexOf(m.u8(e));
      if (k >= 0) {
        left = Math.min(left, m.i32(box(k)));
        const none = m.u32(u32(e + 0x1c)) === NONE;
        m.w32(u32(e + 0xc), none && (k === 0 || bl === 0) ? left : 0);
      }
      m.w32(N, i + 1);
      r.eax = u32(i + 1);
    }
    return r.eax;
  });

  // 0067a440 (thiscall; two kinds of person; ret 8; st0): how near the work
  // of the one is to the other's (0 .. 1)
  const NEAR = {
    1: { half: [2, 16, 20, 26, 28], most: [3, 17, 21] },
    2: { half: [16], most: [20, 26, 28] },
    3: { half: [16, 20], most: [1, 2, 17, 21, 26, 28] },
    14: { little: [2, 16, 20, 26, 28] },
    16: { half: [2, 20, 26, 28] },
    17: { all: [16], half: [2], most: [1, 3, 20, 21, 26, 28] },
    20: { all: [26, 28], most: [2, 16] },
    21: { half: [2, 16], most: [1, 3, 17, 20, 26, 28] },
    26: { all: [16, 20, 28], most: [2] },
    28: { all: [16, 20, 26], most: [2] },
  };
  def(0x0067a440, 2, 'f64', (R, s, a, b) => {
    const m = R.m, v = at => f32(m, at);
    a = i8(a); b = i8(b);
    if (a === b) return v(0x00beea68);
    const g = NEAR[a];
    if (g === undefined) return v(0x00adb660);
    const in_ = l => l !== undefined && l.includes(b);
    if (in_(g.all)) return v(0x00beea68);
    if (in_(g.half)) return v(0x00adb630);
    if (in_(g.most)) return v(0x00afcd50);
    if (a !== 14 ? b === 14 : in_(g.little)) return v(0x00aea7f4);
    return v(0x00adb660);
  });

  // 00790be0 (thiscall on a contract; a club, a dword, a number not read;
  // ret 0xc): the dword lowered by the grade (0 .. 9) the person has with
  // the club's nation (vf 0x1c), one step more for some divisions
  const LESS = [6, 7, 9, 12, 16, 21, 27, 34, 42, 51, 60];
  def(0x00790be0, 3, 'u32', (R, t, club, to) => {
    const m = R.m, E = R.sp;
    t = u32(t); to = u32(to);
    save(R, E, 'esi');
    const r = regs(R, { esi: t }), c = caller(R, E - 4, r);
    const nat = m.u32(u32(u32(club) + 0x9c));
    const y = m.u8(u32(nat + 0x9c)) !== 0 ? c.X(u32(nat + 0x94), 0x24, 0) : 0;
    const X = vb(m, t, 4);
    const g = i8(c.X(X, 0x1c, y, 1));
    if (g < 0 || g > 9) { h('0fca'); return u32(g); }                   // untested
    save(R, E - 4, 'edi');
    c.esp = E - 8;
    const div8c = () => m.u32(u32(c.X(X, 0x60) + 0x8c));
    let k = 9 - g;
    if (div8c() !== 0 && c.X(div8c(), 8) === 0xe) k++;
    h('0be0:' + k);
    const v = m.i32(to);
    const a = div(Math.imul(v, 100 - LESS[k]), 100), b = i32(v - LESS[k]);
    m.w32(to, a < b ? a : b);
    return u32(a < b ? a : b);
  });

  // 0067c630 (thiscall on a member of the staff; the person, the kind of
  // work, a club or 0; ret 0xc): how good he would be at it for the club
  def(0x0067c630, 3, 'u32', (R, t, p, kind, by) => {
    const m = R.m, E = R.sp;
    t = u32(t); p = u32(p); kind = u32(kind); by = u32(by);
    saveReg(R, u32(E - 4), 'ebp');
    const S = u32(((E - 4) & ~7) - 0x48);
    save(R, S + 0xc, 'ebx', 'esi', 'edi');
    if (p === 0) return 0xffffd8f0;                                     // untested
    const d = o => m.i32(u32(S + o)), wd = (o, v) => m.w32(u32(S + o), v);
    const D = o => f64(m, u32(S + o)), wD = (o, v) => w64(m, S + o, v), K = a => f64(m, a);
    const r = regs(R, { ebx: p, ebp: u32(E - 4), esi: t }), c = caller(R, S, r);
    const X = vb(m, t, 4);
    const x = (slot, ...a) => c.x(X, slot, ...a);
    const boss = a => c.A(0x0074d2f0, a);                               // a person's club
    const own = () => c.A(0x00723c90, X);
    wD(0x38, K(0x00ab5ee0));
    for (const o of [0x14, 0x20, 0x2c, 0x1c, 0x18]) wd(o, 0);
    m.w8(u32(S + 0x12), 0);
    m.w8(u32(S + 0x13), 0);
    wd(0x34, c.A(PART, null, m.u8(0x00d0d310)));
    if (boss(p) !== 0) wd(0x20, boss(p));
    if (c.A(0x007ce5c0, X) !== 0) wd(0x1c, c.A(0x007ce5c0, X));
    if (c.X(X, 0x90) !== 0) wd(0x18, c.X(X, 0x90));
    if (c.X(X, 0x90) !== 0 && boss(c.X(X, 0x90)) !== 0) wd(0x2c, boss(c.X(X, 0x90)));
    r.edi = by;
    if (by === 0) {
      let k = c.A(0x0074d2e0, p);
      if (k !== 0 && (kind & 0xff) !== 0x10) {
        h('c7a0');
        k = c.under([1], () => c.A(0x0074d2e0, p));
        r.edi = by = c.A(0x00756af0, k, 1);
      } else if (k !== 0) { h('c7e0'); r.edi = by = m.u32(u32(c.A(0x0074d2e0, p) + 0xb4)); }
      if (by === 0) {
        h('c7ef');
        r.edi = by = m.u32(0x00d54f94);                                 // nobody's place
        const Y = vb(m, by, 4);
        wd(0x30, m.u32(Y));
        c.X(Y, 0x124, boss(p));
      }
    }
    let v = i16(c.X(t, 0));
    wd(0x14, v);
    if (x(0x140) !== 0) {
      h('c84b');   // untested
      let n = m.u8(u32(c.A(0x00722090, X) + 0x14b));
      const add = b => { n = (n + b) & 0xff; r.ebx = lo(r.ebx, n); };
      add(0);
      for (const slot of [0x170, 0x17c, 0x16c, 0x164]) add(x(slot));
      n = (n + x(0x174)) & 0xff;
      r.ebx = p;
      v += div(i8(n), 2);
    }
    v = Math.imul(v, 50);
    wd(0x14, v);
    wD(0x40, v);
    v = i16(c.X(t, 0xc));
    wd(0x30, v);
    if (v * K(0x00beda10) > D(0x40)) { h('c91a'); wd(0x14, i16(c.X(t, 0xc))); }
    let g1 = 0, g2 = 0;                                                 // the clubs' levels +0xa4
    if (d(0x20) !== 0) { g1 = m.u8(u32(d(0x20) + 0xa4)); m.w8(u32(S + 0x13), g1); }
    if (d(0x2c) !== 0) { g2 = m.u8(u32(d(0x2c) + 0xa4)); m.w8(u32(S + 0x12), g2); }
    else if (c.X(X, 0x60) !== 0) { g2 = m.u8(u32(c.X(X, 0x60) + 0xa4)); m.w8(u32(S + 0x12), g2); }
    if (i8(g2) - i8(g1) === 1) { h('c9b0'); wd(0x14, d(0x14) - i16(ftol(d(0x14) * K(0x00bee850)))); }
    else if (i8(g2) - i8(g1) === 2) { h('c998'); wd(0x14, d(0x14) - i16(ftol(d(0x14) * K(0x00ae87d8)))); }
    if (d(0x1c) !== 0 && m.u32(u32(p + 0x1c)) !== 0 && c.a(0x007225c0, null, kind) !== 0
        && c.a(0x00753250, m.u32(u32(p + 0x1c)), d(0x1c)) !== 0) { h('c9fc'); return 0xffffd8ed; }   // untested
    if (x(0x140) === 0) {
      let far = false;
      const abroad = d(0x18);
      if (c.A(0x0074d2e0, p) !== 0 && boss(p) !== 0 && c.X(X, 0x60) !== 0 && (abroad === 0 || boss(abroad) !== 0)) {
        wd(0x30, c.X(X, 0x60));
        far = boss(p) !== u32(d(0x30));
        if (far && abroad !== 0) {
          r.ebx = boss(abroad);
          far = r.ebx !== boss(p);
        }
      }
      r.ebx = p;
      if (far) {
        h('cb1c');
        const at14 = u32(S + 0x14);
        const k = c.under([at14, 0x800], () => c.A(0x0074d2e0, p));
        c.A(0x00790be0, t, k, at14, 0x800);
      }
    }
    if (own() !== p) wage();
    if (x(0x9c) !== (kind & 0xff)) {
      const k = c.A(0x00722050, X) !== 0 ? i8(kind) | 1 : i8(kind);
      const q = c.under([k], () => c.X(X, 0x9c));
      const near = C(R, S - 0xc, r, 0x0067a440, d(0x34), q, k);
      if (near === f32(m, 0x00adb660)) { h('d1d3'); return 0; }   // untested
      let y = near + D(0x38) * K(0x00adb608);
      const low = K(0x00adb5f0), high = K(0x00ab62b8);
      if (y < low) { h('d1f9'); y = low; } else if (y > high) { h('d21f'); y = high; }   // d1f9 untested
      wd(0x14, ftol(y * d(0x14)));
    }
    let out = d(0x14);
    r.edi = u32(out);
    const club = m.u32(u32(p + 0x1c));
    wd(0x34, club);
    // the club's own judgement of him (00752dd0 bad, 00752d70 good)
    if (club !== 0) {
      const bad = i8(c.A(0x00752dd0, club, c.A(0x007ce5c0, X)));
      out = d(0x14);
      out = i32(out - Math.max(bad * 30, div(Math.imul(bad, out), 200)));
      wd(0x14, out);
      r.edi = u32(out);
      r.ebx = club;
      const good = i8(c.A(0x00752d70, club, c.A(0x007ce5c0, X)));
      out = d(0x14);
      out = i32(out + Math.max(good * 20, div(Math.imul(good, out), 400)));
    }
    return u32(out);

    // 0067cb4a: what he costs now against what the club's man may have
    function wage() {
      const Y = by === 0 ? 0 : vb(m, by, 4);
      const max100 = () => { wd(0x2c, Math.max(d(0x14), 100)); return d(0x2c); };
      let v0 = c.A(0x007237a0, X, Y, 0);
      r.ebx = v0;
      wd(0x18, v0);
      if (c.A(0x00722050, X) !== 0 || x(0x68) !== 0) {
        if (by !== 0) r.edi = Y;
        const v1 = c.A(0x007237a0, X, Y, 1);
        if (i16(v1) > i16(v0)) {
          h('cbc5');
          v0 = u32(v0 + div(i16(v1) - i16(v0), 2));
          r.ebx = v0;
          wd(0x18, v0);
        }
        if (x(0x68) !== 0 && c.X(X, 0x60) !== 0) caps();
        if (c.A(0x00722050, X) !== 0 && own() !== 0 && m.i16(u32(own() + 0x48)) > m.i16(u32(p + 0x48))) {
          const w = m.u16(u32(own() + 0x48)), pw = m.u16(u32(p + 0x48));
          r.ebx = lo16(r.ebx, w);
          r.edi = lo16(r.edi, pw);
          const o = own();
          r.ebx = u32(d(0x18));
          wd(0x30, i16(w) - i16(pw));
          let z = (d(0x30) * K(0x00be8af8)) * m.i16(u32(o + 0x48));
          wd(0x30, m.i16(u32(o + 0x48)));
          z *= K(0x00beda90);
          wD(0x20, z);
          wd(0x30, i16(d(0x18)));
          if (!(z < d(0x30))) { h('cfd8'); z = d(0x30); wD(0x20, z); }   // untested
          max100();
          wD(0x38, z / d(0x2c) + D(0x38));
          const cut = a => { wd(0x30, ftol(z * K(a))); z = d(0x30); };
          for (const slot of [0x170, 0x174]) {
            if (x(slot) === 1) { h('d01d'); cut(0x00ab6c28); wD(0x20, z); }   // untested
            else if (i8(x(slot)) < 6) { h('d04e'); cut(0x00ab5ec8); wD(0x20, z); }   // untested
          }
          if (i8(x(0x16c)) < 6) { h('d0e9'); cut(0x00ab5ec8); }   // untested
          wd(0x14, d(0x14) + ftol(z));
        }
      }
      r.ebx = u32(d(0x18));
      const pw = m.i16(u32(p + 0x48));
      let over = i16(d(0x18) - pw);
      if (over < 0) {
        h('d117');
        const k = div(pw, 500);
        over = div(Math.imul(i16(div(Math.imul(over, k), 20)), k), 20);
      }
      wd(0x14, d(0x14) + i16(over));
      r.ebx = p;
    }
    // 0067cc0a: his caps, by the standing of his country
    function caps() {
      h('cc0a');
      const nat = () => c.X(X, 0x60);
      const n1 = m.u16(u32(nat() + 0xbc));
      r.edi = lo16(r.edi, n1);
      const n2 = m.i16(u32(nat() + 0xbc));
      wd(0x30, n2);
      let z = ((i16(n1) * K(0x00bede48)) * n2) * K(0x00bede48);
      wD(0x20, z);
      const pw = m.u16(u32(p + 0x48));
      r.ebx = lo16(r.ebx, pw);
      r.edi = p;
      if (pw === 0) { h('cc6b'); z = K(0x00ab62b8); wD(0x20, z); }   // untested
      else if (i16(pw) > m.i16(u32(nat() + 0xbc))) {
        h('cc90');
        const a = m.u16(u32(nat() + 0xbc));
        r.ebx = lo16(r.ebx, a);
        m.w16(u32(S + 0x2c), pw);
        const b = m.i16(u32(nat() + 0xbc));
        wd(0x30, i16(pw));
        z = ((i16(a) / i16(pw)) * z) * (b / i16(pw));
        wD(0x20, z);
      }
      const land = r.ebx = nat();
      if (boss(p) === land) {
        h('cd1f');
        z *= K(0x00becc58);
        if (z < K(0x00ab6c28)) z = K(0x00ab6c28); else if (z > K(0x00adb5c8)) z = K(0x00adb5c8);
        wD(0x20, z);
      }
      const old = i8(x(0x28, 0) - 0x28);
      if (old > 0) {
        h('cd72');
        wd(0x30, old);
        z *= Math.max(K(0x00ab62b8) - old * K(0x00adb640), K(0x00ab6eb0));
        wD(0x20, z);
      }
      r.ebx = 100;
      const num = () => { wd(0x30, x(0x68)); return d(0x30) * z; };
      const by100 = () => { wd(0x2c, Math.max(d(0x14), 100)); return d(0x2c); };
      const plus = (o, a) => wd(o, d(o) + ftol(num() * K(a)));
      let w = by100();
      wD(0x38, (num() * K(0x00bf5ff8)) / w);
      plus(0x14, 0x00becc58);
      plus(0x18, 0x00beda50);
      if (own() !== 0 && own() === p) {
        h('ce77');                                                      // untested
        w = by100();
        wD(0x38, (num() * K(0x00ab5ed8)) / w + D(0x38));
        plus(0x18, 0x00adb650);
        plus(0x14, 0x00becc58);
      }
    }
  });

  // ---- the staff looked for ---------------------------------------------------

  // 00756710 (thiscall on a club; a person; ret 4): al 1 when he would work
  // for the club
  def(0x00756710, 1, 'u32', (R, K, who) => {
    const m = R.m, E = R.sp, T = u32(E - 0x20);
    K = u32(K); who = u32(who);
    const d = o => m.i32(u32(T + o)), wd = (o, v) => m.w32(u32(T + o), v);
    save(R, E - 0x10, 'ebp', 'esi', 'edi');
    wd(0x14, 0);
    m.w8(u32(T + 0x13), 0);
    const r = regs(R, { ebp: 0, esi: who, edi: K }), c = caller(R, T, r);
    if (who === 0) return lo(r.eax, 0);                                 // untested
    save(R, E - 0x1c, 'ebx');
    const X = vb(m, who, 4);
    const out = v => lo(r.eax, v);
    const K1 = a => f64(m, a);
    const con = r.ebx = c.X(X, 0x90);
    let here = false;
    if (con !== 0 && c.A(0x0074d2e0, con) !== 0) {
      here = true;
      m.w8(u32(T + 0x13), 1);
      if (c.A(0x0074d2e0, con) === K) { h('6adb'); return out(1); }
    }
    const near = () => c.a(0x00723690, X, K, 1, 1) !== 0;
    const isNear = near();
    // the club's staff at +0xc4, the sum of their vf 0
    const sum = (part, none) => {
      const l = u32(K + 0xc4);
      m.w8(u32(T + 0x18), 0);
      if (m.i8(u32(K + 0xcc)) > 0) {
        r.ebx = l;
        do {
          const o = c.X(l, 0x24, d(0x18));
          if (o !== 0) wd(0x14, d(0x14) + part(i16(c.X(o, 0))));
          m.w8(u32(T + 0x18), m.u8(u32(T + 0x18)) + 1);
        } while (m.i8(u32(T + 0x18)) < m.i8(u32(K + 0xcc)));
      }
      if (d(0x14) === 0) { h('6820'); wd(0x14, none); }
    };
    if (isNear && !here) {
      h('6798');
      wd(0x24, i16(c.A(0x00754570, K)));
      wd(0x24, ftol(d(0x24) * K1(0x00ab5ec8)));
      sum(v => { wd(0x1c, v); return ftol(v * K1(0x00ab5ec8)); }, 0x64);
    } else {
      h('682d');
      const q = c.A(0x00752b10, K, 0) || c.A(0x00752b10, K, 2);
      wd(0x24, q !== 0 ? m.i16(u32(q + 0x48)) : 0x5dc);
      wd(0x24, ftol(d(0x24) * K1(0x00ae5260)));
      sum(v => v, 0xc8);
    }
    let caps = 0;
    if (c.x(X, 0x68) !== 0) {
      let n = c.x(X, 0x68);
      r.ebx = u32(n);
      if (n > 0x14) { h('6900'); n = 9; }
      else if (n > 5) {
        h('690c');
        n -= 5;
        wd(0x1c, n);
        n = ftol(n * K1(0x00ab6c28) + K1(0x00becc58));
      }
      r.ebx = u32(n);
      let f = 0x1f4;
      if (c.X(X, 0x60) !== 0) {
        h('693f');
        const a = m.u16(u32(c.X(X, 0x60) + 0xbc));
        r.ebp = lo16(r.ebp, a);
        f = div(Math.imul(m.i16(u32(c.X(X, 0x60) + 0xbc)), i16(a)), 10000);
      }
      caps = Math.imul(div(f, 20), n);
      r.ebp = u32(caps);
    }
    const rep = i16(c.X(K, 0x38));
    r.ebx = u32(d(0x14));
    r.ebp = u32(-caps - div(rep, 20) - d(0x14));
    wd(0x24, d(0x24) + r.ebp);
    const league = () => m.u32(u32(K + 0x9c)) !== 0;
    const by = (get, s1, s2) => {
      const n = near();
      wd(0x14, i16(c.X(c.A(get, X), n ? s1 : s2)));
      return !(n && d(0x14) < 0x3e8);
    };
    if (c.A(0x00722050, X) !== 0 && league()) {
      h('69ef');
      if (!by(0x00722050, 0xc, 0x10)) { h('6a2f'); return out(0); }
    } else if (c.A(0x00722010, X) !== 0 && league()) {
      h('6a70');
      if (!by(0x00722010, 8, 0xc)) { h('6a2f'); return out(0); }
    }
    const yes = !(d(0x14) * K1(0x00ab6d30) < d(0x24));
    h(yes ? '6adb:1' : '6ad5');
    return out(yes ? 1 : 0);
  });

  // 00699fe0 (thiscall; the person, an entry for staff, an id left out; ret
  // 0xc): over the staff known to the manager (+0x4c's row 0xf), the best
  // (0067c630) that would come; his id into the entry's +0x14, or -1
  def(0x00699fe0, 3, 'u32', (R, s, p, e, not) => {
    const m = R.m, E = R.sp, T = u32(E - 0x58);
    s = u32(s); p = u32(p); e = u32(e); not = u32(not);
    const d = o => m.u32(u32(T + o)), wd = (o, v) => m.w32(u32(T + o), v);
    const b = o => m.u8(u32(T + o)), wb = (o, v) => m.w8(u32(T + o), v);
    save(R, E - 0x48, 'ebx', 'esi');
    wd(0x1c, s);
    wd(0x30, 0xfffc2f70);
    wd(0x3c, NONE);
    const r = regs(R, { ebx: NONE, esi: s }), c = caller(R, E - 0x50, r);
    const n0 = c.A(PART, null, m.u8(0x00d0d314));
    wd(0x28, n0);
    wb(0x13, 0);
    if (n0 === 0) return r.eax;                                         // untested
    save(R, E - 0x50, 'edi');
    c.esp = u32(T + 4);
    r.edi = e;
    m.w32(u32(e + 0x14), NONE);
    r.ebx = p;
    if (p === 0) return r.eax;                                          // untested
    const K = c.A(0x0074d2e0, p);
    wd(0x14, K);
    if (K === 0) return 0;                                              // untested
    const DB = m.u32(0x00d54efc);
    wd(0x40, DB);
    let first;
    if (m.u8(e) !== 0x10) first = c.A(0x00756af0, K, 1);
    else {
      h('a05c');   // untested
      wb(0x13, 1);
      first = m.u32(u32(K + 0xb4)) || m.u32(0x00d54f94);
    }
    if (first === 0) return 0;                                          // untested
    const head = r.edi = c.A(0x00722010, vb(m, first, 4));
    wd(0x18, head);
    if (head === 0) return 0;                                           // untested
    wd(0x2c, c.A(0x00678470, s, m.u32(u32(c.A(0x0074d2e0, p) + 8))));
    const row = m.u32(u32(m.u32(u32(s + 0x4c)) + 0x3c)), n = m.i32(u32(s + 0x48));
    wd(0x34, row);
    r.eax = u32(n);
    if (row === 0 || n <= 0) return r.eax;                              // untested
    wd(0x38, n);
    save(R, T + 4, 'ebp');
    c.esp = T;
    do {
      one();
      wd(0x34, d(0x34) + 0x14);
      wd(0x38, d(0x38) - 1);
    } while (d(0x38) !== 0);
    r.ebp = (R.regs || {}).ebp;
    c.esp = u32(T + 4);
    const best = r.edi = d(0x3c);
    if (best === NONE) { h('a4a9'); return r.eax; }
    const z = r.esi = c.A(0x00404730, d(0x40), best);
    if (z !== 0 && c.A(0x00722010, z) !== 0 && c.X(z, 0x90) !== p) {
      h('a4d8');
      m.w32(u32(e + 0x14), best);
      return c.A(0x00685620, s, z, c.A(0x0074d2e0, p));
    }
    h('a4f8');   // untested
    m.w32(u32(e + 0x14), NONE);
    return r.eax;

    function one() {
      const L = m.u32(d(0x40)), id = m.i32(d(0x34));
      const q = r.ebx = id < m.i32(u32(L + 8)) ? c.X(L, 0x24, id) : 0;
      const o = r.esi = c.A(0x00722010, q);
      if (o === 0) return;
      const X = vb(m, o, 4), kind = m.u8(e);
      if (b(0x13) === 0 && c.x(X, 0x140) !== 0) return;
      wd(0x4c, c.X(X, 0x98));
      const con = r.ebp = c.X(X, 0x90);
      wd(0x48, c.X(X, 0xe4, con));
      if ((c.a(0x00722650, null, c.X(X, 0x9c)) !== 0) !== (kind === 0xc)) return;
      if (m.u32(u32(q + 8)) === not) return;
      try { judge(q, o, X, kind, con); } finally { r.edi = head; }
    }
    // 0069a1af: r.edi is the head again after it
    function judge(q, o, X, kind, con) {
      let rate = r.edi = c.A(0x007237a0, q, vb(m, head, 4), 0);
      if (c.A(0x00722050, q) !== 0) {
        h('a1d0');
        const v = c.A(0x007237a0, q, vb(m, d(0x18), 4), 1);
        if (!(i16(rate) > i16(v))) rate = r.edi = v;
      }
      if (c.a(0x00723690, q, K, 1, 1) !== 0 && i16(rate) <= m.i16(u32(p + 0x48)) && con !== 0) {
        const c1 = r.ebp = c.A(0x0074d2f0, con);
        if (c1 !== c.A(0x0074d2f0, p)) {
          h('a227');
          const pw = m.u16(u32(p + 0x48));
          r.ebp = lo16(r.ebp, pw);
          const amb = i8(c.X(d(0x18), 0x5c));
          if (i16(rate) < 0x1194 - div(amb * 50 + i16(pw), 3)) { h('a25d'); return; }
        }
      }
      // his reputation (vf 0xc) or his ability (vf 0) too much for the club
      const above = get => {
        if (get() <= 0xfa0) return false;
        const v = get();
        wd(0x44, v);
        w64(m, T + 0x50, v);
        const k = i16(c.A(0x00754570, K));
        wd(0x44, k);
        return k * f64(m, 0x00beebd8) < f64(m, T + 0x50);
      };
      if (above(() => i16(c.X(o, 0xc)))) { h('a2a9'); return; }
      if (above(() => 50 * i16(c.X(o, 0)))) { h('a2fe'); return; }
      if (c.a(0x00756710, K, vb(m, o, 8)) === 0) { h('a31a'); return; }
      const mk = r.edi = d(0x48);
      if (mk !== 0) {
        h('a328');
        const lim = r.ebp = u32(i16(c.A(0x00678000, s, kind, c.A(0x00754570, K))));
        if (i32(c.A(0x00764e80, mk)) > i32(lim) && kind !== 0x10) { h('a359'); return; }
        if (i32(c.A(0x00764e80, mk)) > m.i32(u32(e + 0xc))) { h('a36d'); return; }
      }
      const club = r.edi = d(0x4c), list = r.ebp = d(0x28);
      // 1, 0 or 0xff: is his club in the one, in the other, in none
      const which = (at, one_, two) => {
        let v = 0xff;
        if (club !== 0) {
          if (c.a(one_, list, club) !== 0) v = 1;
          else { const y = c.a(two, list, club); wb(at, 0); if (y !== 0) v = 0; }
        }
        wb(at, v);
      };
      which(0x24, 0x00613be0, 0x00613c20);
      which(0x20, 0x00613b60, 0x00613ba0);
      if (i32(c.A(0x00697b00, o, K, kind, d(0x24), d(0x20), 0, 0)) < 0x3e8) { h('a3fd'); return; }
      r.ebp = p;
      let v = i32(c.A(SCORE, o, p, kind, d(0x18)));
      r.edi = u32(v);
      wd(0x4c, v);
      if (c.X(X, 0x90) === p) { h('a43b'); v = ftol(v * f64(m, 0x00adb570)); r.edi = u32(v); }   // untested
      if (i32(d(0x30)) >= v) { h('a450'); return; }
      if (c.A(0x00678670, s, d(0x2c), q) !== 0) { h('a463'); return; }   // untested
      if (c.A(0x006786b0, s, d(0x2c), q) !== 0) { h('a476'); return; }
      h('a478');
      wd(0x30, v);
      wd(0x3c, m.u32(u32(q + 8)));
    }
  });

  // 00690be0 (thiscall; the person, an entry; ret 8): a player without a
  // club for the entry: the most valuable (006861d0) of those the club
  // would take; his id into +0x14, or -1
  def(0x00690be0, 2, 'u32', (R, s, p, e) => {
    const m = R.m, E = R.sp, T = u32(E - 0x48);
    s = u32(s); p = u32(p); e = u32(e);
    const d = o => m.u32(u32(T + o)), wd = (o, v) => m.w32(u32(T + o), v);
    const done = seh(R, E, 0x00a6b3c8);
    try {
      save(R, E - 0x38, 'ebx', 'ebp', 'edi');
      wd(0x1c, m.u32(u32(e + 4)));
      wd(0x10, NONE);
      wd(0x34, DATE_VT);
      m.w16(u32(T + 0x3a), 0x76c);
      m.w16(u32(T + 0x38), 0);
      wd(0x44, 0);
      m.w16(u32(T + 0x18), m.u16(u32(e + 2)));
      m.w8(u32(T + 0x28), m.u8(u32(e + 0x26)));
      if (p === 0) return 0;                                            // untested
      save(R, E - 0x44, 'esi');
      const r = regs(R, { ebx: s, ebp: p, edi: e }), c = caller(R, T, r);
      const K = r.esi = c.A(0x0074d2e0, p);
      wd(0x2c, K);
      if (K === 0) return 0;                                            // untested
      wd(0x24, m.u32(0x00d54efc));
      if (d(0x24) === 0) no(0x00690c69);                                // an error report
      const room = m.i32(u32(s + 0x54)), k = m.i32(u32(K + 8));
      wd(0x14, room >= 0 && k < room ? m.u32(u32(s + 0x50)) + 20 * k : 0);
      const row = i8(c.A(0x006786f0, s, d(0x18)));                      // the entry's word +2 (00690c9d)
      const n = r.esi = m.u32(u32(s + 4 * row + 0xc));
      const AT = u32(E + 4);
      m.w32(AT, m.u32(u32(m.u32(u32(s + 0x4c)) + 4 * row)));
      if (m.u32(AT) === 0) return 0;                                    // untested
      const fl = c.A(0x00678210, s, p, e);
      wd(0x30, fl);
      if (i32(n) <= 0) return r.eax;                                    // untested
      wd(0x20, n);
      do {
        one();
        m.w32(AT, m.u32(AT) + 0x14);
        wd(0x20, d(0x20) - 1);
      } while (d(0x20) !== 0);
      const id = i32(d(0x10));
      if (id <= -1) { h('0e41'); return r.eax; }
      const L = m.u32(d(0x24));
      const z = id < m.i32(u32(L + 8)) ? c.X(L, 0x24, id) : 0;
      if (z !== 0) r.esi = z;
      if (z === 0 || c.A(0x00722050, z) === 0) { h('0e9c'); m.w32(u32(e + 0x14), NONE); return r.eax; }   // untested
      h('0e65');   // untested
      m.w32(u32(e + 0x14), id);
      m.w32(u32(e + 0xc), 0);
      m.w8(u32(e + 0x25), 0);
      return c.A(0x00685620, s, z, c.A(0x0074d2e0, p));

      function one() {
        const id = m.i32(m.u32(AT)), L = m.u32(d(0x24));
        if (id >= m.i32(u32(L + 8))) return;
        const q = r.edi = c.X(L, 0x24, id);
        if (q !== 0) look(q);
        r.edi = e;
      }
      function look(q) {
        if (c.x(q, 0x138) === 0) return;
        const o = r.esi = c.A(0x00722050, q);
        if (o === 0) return;
        const X = vb(m, o, 4);
        if (c.X(X, 0x98) !== 0) return;
        if (c.a(0x00722530, null, c.X(q, 0x9c)) !== 0) return;
        if (c.x(X, 0x154) !== 0) return;
        if (m.u8(u32(X + 0x10)) & 1) return;
        if (c.x(o, 0x20) !== 0) {
          const j = c.X(o, 0x2c);
          if (j !== 0 && i16(c.A(0x007723d0, j, 0)) > 0xa) { h('0daf'); return; }   // untested
        }
        if (c.A(0x006786b0, s, d(0x14), q) !== 0) { h('0dc0'); return; }   // untested
        if (i32(c.A(0x0068b4b0, o, K, 0, d(0x28), 0, 0)) < 0x1388) { h('0ddb'); return; }   // untested
        const rest = [0, NONE, ...zeros(7)];
        const by = c.under(rest, () => c.A(0x0074f5b0, p, 1));
        const v = c.A(0x006861d0, o, d(0x18), d(0x30), p, by, ...rest);
        if (i32(d(0x1c)) >= i32(v)) { h('0e0f'); return; }
        h('0e11');   // untested
        wd(0x1c, v);
        wd(0x10, m.u32(u32(q + 8)));
      }
    } finally { done(); }
  });

  // a club's row in the manager's table +0x50 (+0x54 rows of 20 bytes)
  function rowOf(m, s, K) {
    const n = m.i32(u32(s + 0x54)), k = m.i32(u32(K + 8));
    return n >= 0 && k < n ? u32(m.u32(u32(s + 0x50)) + 20 * k) : 0;
  }

  // 00690190 (thiscall; the person, a byte to fill, an entry, an id left
  // out, a dword to fill or 0; ret 0x14): a player of another club to
  // borrow (byte 1) or to share (byte 2) for the entry; his id into +0x14,
  // or -1
  def(0x00690190, 5, 'u32', (R, s, p, out, e, not, res) => {
    const m = R.m, E = R.sp, T = u32(E - 0x78);
    s = u32(s); p = u32(p); out = u32(out); e = u32(e); not = u32(not); res = u32(res);
    const d = o => m.u32(u32(T + o)), wd = (o, v) => m.w32(u32(T + o), v);
    const done = seh(R, E, 0x00a6b3a8);
    try {
      save(R, E - 0x68, 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { edi: e, esi: s }), c = caller(R, T, r);
      const i4 = (f, n) => div(f, n);
      wd(0x18, m.u32(u32(e + 4)));
      wd(0x24, d(0x18));
      wd(0x1c, s);
      wd(0x40, NONE);
      m.w8(out, 0);
      wd(0x5c, DATE_VT);
      m.w16(u32(T + 0x62), 0x76c);
      m.w16(u32(T + 0x60), 0);
      wd(0x74, 0);
      const pos = c.a(0x006797e0, null, e);
      r.ebp = p;
      r.ebx = lo(r.ebx, pos);
      m.w8(u32(T + 0x13), 0);
      m.w16(u32(T + 0x30), m.u16(u32(e + 2)));
      m.w8(u32(T + 0x4c), m.u8(u32(e + 0x26)));
      if (p === 0) return 0;                                            // untested
      const K = c.A(0x0074d2e0, p);
      wd(0x14, K);
      if (K === 0 || m.u32(u32(K + 0xd0)) === 0) { h('0bc7'); return 0; }                     // untested
      wd(0x44, m.u32(0x00d54efc));
      if (d(0x44) === 0) no(0x0069024d);                                // an error report
      wd(0x2c, rowOf(m, s, K));
      wd(0x48, c.A(0x006c02f0, m.u32(u32(s + 0x6c)), p));
      const row = i8(c.A(0x006786f0, s, d(0x30)));
      wd(0x3c, m.u32(u32(s + 4 * row + 0xc)));
      wd(0x28, m.u32(u32(m.u32(u32(s + 0x4c)) + 4 * row)));
      if (d(0x28) === 0) return 0;                                      // untested
      const league = () => m.u32(u32(p + 0x30));
      if (league() !== 0 && (c.x(league(), 0x1c, 1) !== 0 || m.i16(u32(p + 0x48)) > 0x1770) && c.x(league(), 0x60) === 0) {
        h('02e5');
        m.w8(out, 1);
        if (pos === 2) {
          const a = i32(d(0x18)), least = Math.min(a, i32(m.u32(u32(e + 8)) + a + 1000));
          wd(0x24, least);
          const v = ftol(Math.max(a * f64(m, 0x00beda10), least));
          wd(0x18, v);
          wd(0x24, v);
        }
      } else {
        h('034c');
        if (league() === 0 || c.x(league(), 0x1c, 1) === 0 || i8(c.x(league(), 0x60)) <= 0) { h('0bc7b'); return 0; }
        h('0376');   // untested
        m.w8(out, 2);
      }
      wd(0x50, c.A(0x00678210, s, p, e));
      wd(0x38, 0);
      if (i32(d(0x3c)) <= 0) return 0;                                  // untested
      do {
        const L = m.u32(d(0x44)), id = m.i32(d(0x28));
        if (id < m.i32(u32(L + 8))) {
          const q = r.edi = c.X(L, 0x24, id);
          wd(0x34, q);
          if (q !== 0) look(q);
        }
        wd(0x38, d(0x38) + 1);
        wd(0x28, d(0x28) + 0x14);
      } while (i32(d(0x38)) < i32(d(0x3c)));
      const best = r.edi = d(0x40);
      if (i32(best) <= -1) { h('0b33'); return 0; }
      const z = r.esi = c.A(0x00404730, d(0x44), best);
      if (z === 0 || c.A(0x00722050, z) === 0 || c.X(z, 0x90) === p) { h('0bb9'); m.w32(u32(e + 0x14), NONE); return 0; }   // untested
      h('0b69');
      m.w32(u32(e + 0x14), best);
      m.w8(u32(e + 0x24), m.u8(out));
      m.w8(u32(e + 0x25), 3);
      c.A(0x00685620, s, z, c.A(0x0074d2e0, p));
      if (res !== 0) { h('0b9e'); m.w32(res, d(0x18)); }   // untested
      return res;

      function look(q) {
        if (c.x(q, 0x138) === 0) return;
        const o = r.esi = c.A(0x00722050, q);
        if (o === 0) return;
        const X = vb(m, o, 4);
        const K2 = r.ebx = c.X(X, 0x98);
        if (K2 === 0) return;
        const boss = c.A(0x004027d0, K2, 0);
        wd(0x20, boss);
        if (boss === 0) return;
        const con = r.ebp = c.X(X, 0xdc);
        if (con === 0) return;
        if (c.a(0x00722530, null, c.X(q, 0x9c)) !== 0) return;
        if (c.x(o, 0x68) !== 0) return;
        if (m.u8(u32(con + 0x26)) & 0x40) return;
        if (c.x(X, 0x154) !== 0) return;
        if (m.u8(u32(X + 0x10)) & 1) return;
        const lend = m.u8(out) === 1;
        const D = u32(T + 0x5c);
        const x = c.A(0x00806b70, d(0x48), u32(T + 0x64), p, X, 1, 0, 0, 1);
        m.w16(u32(D + 6), m.u16(u32(x + 6)));
        m.w16(u32(D + 4), m.u16(u32(x + 4)));
        wd(0x64, DATE_VT);
        if (i16(c.A(DAYS, D, DATE)) > 0x5a) { h('04f0'); return; }   // untested
        if (i16(c.A(0x00762880, con, D, 0)) < (lend ? 0xb4 : 0x1e)) { h('0524'); return; }
        if (c.x(o, 0x20) !== 0) {
          const j = c.X(o, 0x2c);
          if (j !== 0 && i16(c.A(0x007723d0, j, 0)) > 0xa) { h('054d'); return; }   // untested
        }
        if (c.x(o, 0x60, league(), 0, 0) !== 0) { h('0568'); return; }
        const worth = n => r.edi = u32(i4(c.A(0x0076aa90, o, 1), n));
        const price = n => i4(c.A(0x00759420, K, o, e), n);
        const money = () => m.i32(u32(e + 0xc));
        // how the club uses him (vf 0x20), against each of the values
        const used = (...ks) => ks.some(k => c.x(con, 0x20) === k);
        const flags = () => { wd(0x58, m.u32(u32(con + 0x2c))); return m.u32(u32(con + 0x28)) & 0x14; };
        const free = () => m.i8(u32(con + 0x30)) <= -30 || (m.u8(u32(con + 0x26)) & 3) !== 0;
        const rep = () => i16(c.A(0x00754570, K2)) > 0x1770;
        if (lend) {
          const lev = i8(c.A(0x00754400, K2));
          if (flags() !== 0) { h('0769'); r.edi = 0; if (money() < i4(c.A(0x0076aa90, o, 1), 4)) return; }   // untested
          else {
            r.edi = 0;
            const fits = n => money() >= i32(worth(n)) && i32(r.edi) <= price(n);
            if (free()) { h('05b1'); if (!fits(4)) return; }
            else if (lev === -2) { h('0613'); if (!fits(5) || (rep() && used(1))) return; }   // untested
            else if (lev === -1) { h('0685'); if (!fits(4) || (rep() ? used(1, 2) : used(1))) return; }   // untested
            else {
              h('06df');
              if (money() < i4(c.A(0x0076aa90, o, 1), 4)) return;
              m.w8(u32(T + 0x13), 1);
              if (rep() ? used(1, 2, 3) : used(1, 2)) return;
            }
          }
          r.edi = boss;
          const y = m.u32(u32(boss + 0x30));
          if (y === 0 || (c.x(y, 0x60) !== 0 && c.x(m.u32(u32(boss + 0x30)), 0x60) !== 1)) { h('0833'); return; }
        } else {
          if (flags() === 0 && !free() && used(1, 2, 3, 4)) { h('07c5'); return; }   // untested
          const y1 = m.u32(u32(K2 + 0x9c)), y2 = m.u32(u32(K + 0x9c));
          if (y1 === 0 || y2 === 0 || c.a(0x0075bb10, y1, y2) !== 0) { h('0863'); return; }   // untested
          r.edi = boss;
          const y = m.u32(u32(boss + 0x30));
          if (y === 0 || c.x(y, 0x1c, 1) === 0) { h('0881'); return; }   // untested
          if (m.i16(u32(m.u32(u32(boss + 0x30)) + 0x60)) <= m.i16(u32(league() + 0x60))) { h('0899'); return; }   // untested
        }
        r.edi = q;
        if (not === m.u32(u32(q + 8))) { h('08ad'); return; }   // untested
        if (c.a(0x00754900, K, o) === 0) { h('08bf'); return; }
        if (c.a(0x006c1920, m.u32(u32(s + 0x6c)), X, p) === 0xff) { h('08e3'); return; }
        if (c.a(0x00756710, K, vb(m, o, 8)) === 0) { h('08ff'); return; }
        if (c.A(0x006786b0, s, d(0x2c), q) !== 0) { h('0916'); return; }
        if (m.u8(u32(T + 0x13)) !== 0) {
          h('0924');
          const v = i32(worth(4));
          if (v > i32(c.X(o, 0x1c)) || v > price(4)) return;
        }
        const his = c.X(X, 0x98);
        r.edi = K;
        if (his !== K && i32(c.A(0x0068b4b0, o, K, 1, d(0x4c), 0, 0)) < -2000) { h('099e'); return; }
        r.ebx = p;
        const rest = [0, NONE, ...zeros(7)];
        const by = c.under(rest, () => c.A(0x0074f5b0, p, 1));
        const v = i32(c.A(0x006861d0, o, d(0x30), d(0x50), p, by, ...rest));
        wd(0x54, v);
        if (i32(d(0x18)) >= v) {
          if (i32(d(0x24)) < v) { h('0b0b'); wd(0x24, v); }   // untested
          return;
        }
        h('09e4');
        const pay = m.i32(u32(con + 0x10));
        r.edi = e;
        r.ebp = u32(pay);
        r.ebx = m.u8(u32(e + 0x26));
        const w = i32(c.X(m.u32(u32(K + 0xd0)), 0x20, X, 1, r.ebx));
        let part = pay !== 0 ? Math.trunc(Math.imul(w, 100) / pay) | 0 : 100;
        part = 10 * div(part + 5, 10);
        if (part > 100) part = 100;
        r.ebp = u32(part);
        let ok;
        if (lend) {
          h('0a4e');
          const a = i4(c.A(0x0076aa90, o, 1), 4);
          r.ebx = e;
          r.edi = u32(a);
          const f = Math.min(a, i4(c.A(0x00759420, K, o, e), 2), money());
          ok = c.a(0x006c1460, m.u32(u32(s + 0x6c)), p, boss, o, e, part, f, Math.imul(f, 3));
        } else { h('0aab'); ok = c.a(0x006c0e30, m.u32(u32(s + 0x6c)), p, boss, o, e, part); }   // untested
        if (ok === 0 || c.a(0x006caf50, null, p, X, 3, 1) === 0) { h('0ac6'); return; }
        h('0ae8');
        wd(0x24, d(0x18));
        wd(0x18, d(0x54));
        wd(0x40, m.u32(u32(q + 8)));
      }
    } finally { done(); }
  });

  // 0075ef80 (thiscall on a person's third base; the club's person; ret 4):
  // 007563f0 of the club he is on loan at, 0 when there is none
  def(0x0075ef80, 1, 'u32', (R, t, by) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E, 'esi', 'edi');
    const r = regs(R, { esi: t }), c = caller(R, E - 8, r);
    const X = vb(m, t, 4);
    const j = r.edi = c.X(X, 0xdc);
    if (j === 0 || c.x(m.u32(u32(j + 8)), 0x18) === 0) { h('efce'); return 0; }   // untested
    h('efaa');
    const K = r.edi = m.u32(u32(j + 8));
    return c.A(0x007563f0, K, c.under([by], () => c.A(0x007ce5c0, X)), by);
  });

  // 0068f320 (thiscall; the person, an entry, an id left out, the least of
  // 0068b4b0, a byte, a dword to fill or 0; ret 0x18): the best player on
  // the list for the entry's place: his id into +0x14 (-1 for none), +0x25
  // how he is to be had (1 dear, 2 the byte, 4 / 5) and +0xc the money for him
  def(0x0068f320, 6, 'u32', (R, s, p, e, not, least, flag, out) => {
    const m = R.m, E = R.sp, T = u32(E - 0xbc);
    s = u32(s); p = u32(p); e = u32(e); not = u32(not); out = u32(out); flag &= 0xff;
    const d = o => m.u32(u32(T + o)), i = o => m.i32(u32(T + o)), b = o => m.u8(u32(T + o));
    const wd = (o, v) => m.w32(u32(T + o), v), wb = (o, v) => m.w8(u32(T + o), v);
    const date = (o, vt) => { wd(o, vt); m.w16(u32(T + o + 6), 0x76c); m.w16(u32(T + o + 4), 0); };
    const done = seh(R, E, 0x00a6b390);
    try {
      save(R, E - 0xac, 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: p, ebp: 0, esi: s, edi: e }), c = caller(R, T, r);
      wd(0x24, s);
      wd(0x18, 0);
      const from = m.u32(u32(e + 4));
      wd(0x78, from); wd(0x58, from); wd(0x48, from);
      wd(0x7c, NONE);
      wd(0x64, 0);
      wb(0x2e, 0);
      wd(0x60, c.A(0x00678210, s, p, e));
      wd(0x4c, 0);
      date(0x90, DATE_VT);
      wd(0xb8, 0);
      wd(0x6c, 0);
      wb(0x17, 0);
      wb(0x1e, 0);
      date(0x84, DATE_VT);
      wb(0xb8, 1);
      wd(0x38, c.A(0x0074f5b0, p, 1) !== 0 ? c.A(0x00722010, vb(m, c.A(0x0074f5b0, p, 1), 4)) : 0);
      const pos = c.a(0x006797e0, null, e);
      wb(0x15, pos);
      wd(0x44, m.u32(u32(e + 0xc)));
      m.w16(u32(T + 0x50), m.u16(u32(e + 2)));
      wb(0x68, m.u8(u32(e + 0x26)));
      if (p === 0) return r.eax;                                        // untested
      const K = r.edi = c.A(0x0074d2e0, p);
      wd(0x28, K);
      if (K === 0) return 0;                                            // untested
      const lev = m.u32(u32(K + 0xd0)) !== 0 ? c.a(0x00754400, K) : 0x63;
      wb(0x14, lev);
      const L = m.u32(0x00d54efc);
      wd(0x70, L);
      if (L === 0) no(0x0068f481);                                      // an error report
      wd(0x74, rowOf(m, s, K));
      const row = i8(c.A(0x006786f0, s, d(0x50)));
      const list = r.edi = m.u32(u32(m.u32(u32(s + 0x4c)) + 4 * row));
      wd(0x9c, m.u32(u32(s + 4 * row + 0xc)));
      wd(0x8c, list);
      if (list === 0) { h('f4d3'); return r.eax; }                      // untested
      wd(0x80, c.A(0x006c02f0, m.u32(u32(s + 0x6c)), p));
      wd(0x98, 0);
      const money = m.i32(u32(e + 0xc));
      if (i(0x9c) <= 0) { h('f4f7'); return r.eax; }                    // untested
      do {
        one(r.edi);
        wd(0x98, d(0x98) + 1);
        r.edi = u32(d(0x8c) + 0x14);
        wd(0x8c, r.edi);
      } while (i(0x98) < i(0x9c));

      const best = r.esi = d(0x7c);
      if (i32(best) > -1) {
        let x = 0;
        if (i32(best) < m.i32(u32(m.u32(L) + 8))) x = r.edi = c.X(m.u32(L), 0x24, best);
        if (x === 0 || c.A(0x00722050, x) === 0 || c.A(0x00723c90, x) === p) {
          h('0134'); m.w32(u32(e + 0x14), NONE); return r.eax;   // untested
        }
        m.w32(u32(e + 0x14), best);
        const how = u32(e + 0x25), sum = u32(e + 0xc);
        if (b(0x17) !== 0) { h('00ce'); m.w8(how, 1); m.w32(sum, d(0x64)); }
        else {
          m.w32(sum, Math.min(m.i32(sum), i(0x64)));
          if (flag !== 0) { h('00f6'); m.w8(how, 2); } else { h('00fc'); m.w8(how, b(0x1e) !== 0 ? 5 : 4); }   // 00f6 untested
        }
        m.w8(u32(e + 0x24), 0);
        c.A(0x00685620, s, x, c.A(0x0074d2e0, p));
        if (out !== 0) { h('012c'); m.w32(out, d(0x58)); }
        return r.eax;
      }
      const other = d(0x6c);
      if (other !== 0) { h('014c'); return c.A(0x006d8c00, m.u32(u32(s + 0x6c)), vb(m, other, 4), p, e); }   // untested
      return 0;

      // a player's worth to the club (006861d0)
      function value(o, a, k, ...rest) {
        const by = c.under(rest, () => c.A(0x0074f5b0, p, 1));
        return c.A(0x006861d0, o, a, k, p, by, ...rest);
      }

      // is he out of the club's reach: dear for what he is
      function dear(o, X) {
        if (m.i8(u32(e + 0x26)) > 2) return false;
        let look = false;
        if (lev === 2) {
          look = c.a(0x006797e0, null, e) === 2;
          if (!look) {
            r.edi = u32(div(i16(c.A(0x00754570, K)), 2) + 0x1388);
            look = i16(c.X(o, 0xc)) > i32(r.edi);
          }
        } else if (lev === 1) look = m.u32(u32(e + 0x14)) === NONE;
        if (!look) return false;
        h('fc95');
        r.edi = lo16(r.edi, c.X(o, 4));
        let top = i16(r.edi) > i16(c.A(0x00754570, K));
        if (!top && c.X(K, 0x34) !== 0) {
          r.edi = lo16(r.edi, m.u16(u32(c.X(K, 0x34) + 0x60)));
          const a = i16(c.A(0x00754570, K));
          top = Math.imul(div(a, 20), i16(r.edi)) > 0x1b58;
        }
        if (!top) top = i16(c.X(o, 0xc)) > 0x1b58;
        if (!top) return false;
        h('fcfc');
        const over = (k, more) => {
          const t = c.A(0x007595b0, K, X, 1);
          r.edi = u32(i16(c.A(0x00756600, K, o, k, t)));
          return i32(r.edi) > div(i16(c.A(0x00754570, K)), 100) + more;
        };
        if (!over(1, 0x32) && !over(2, 0x4b)) return false;
        h('fd86');
        r.edi = value(o, d(0x50), d(0x60), ...zeros(9));
        wd(0x18, r.edi);
        wb(0x1f, 1);
        const big = i32(r.edi) >= i32(c.A(0x00678810, p, 1, 0));
        wb(0x16, big ? 1 : 0);
        if (!big) return false;
        const third = () => {
          r.edi = u32(i16(c.A(0x00754570, K)));
          const v = Math.imul(i32(r.edi), i16(c.A(0x00754570, K)));
          r.edi = u32(v);
          return div(v, 3);
        };
        if (third() <= money) { h('fe09'); wd(0x3c, money); } else { h('fe0b'); wd(0x3c, third()); }   // fe09 untested
        return true;
      }

      // may another club's player be kept in mind (+0x6c) for a talk
      function mind(o, X, q) {
        if (lev !== 2 || d(0x6c) !== 0 || i(0x5c) <= 0x1e8480 || flag !== 0 || money <= div(i(0x5c), 2)) return;
        r.edi = K;
        if (c.X(K, 0x34) === 0) return;
        h('f98d');
        r.edi = lo16(K, m.u16(u32(c.X(K, 0x34) + 0x60)));
        r.ebp = u32(div(i16(c.X(o, 0x10)), 2));
        r.ebp = u32(r.ebp + div(i16(c.X(o, 0xc)), 2));
        const a = i16(c.A(0x00754570, K));
        if (i32(div(a, 2) + Math.imul(i16(r.edi), 0xfa)) <= i32(r.ebp)) return;
        if (i8(c.X(X, 0x28, 0)) >= 0x1c) return;
        if (c.A(0x0075ef80, vb(m, o, 8), p) !== 0) return;
        if (c.A(0x006c6060, m.u32(u32(s + 0x6c)), X, p, 0) !== 0) return;
        if (c.a(0x006c23d0, null, q, p, 0) !== 0) return;
        if (c.A(RAND, RNG, 3) !== 0) return;
        h('fa5e');
        const v = i32(value(o, 0, 0x5982, 0, d(0x78), ...zeros(7)));
        wd(0x18, v);
        const n = i32(c.A(0x00678810, p, 1, 0));
        const y = i32(n + 0x1388);
        w64(m, u32(T + 0x3c), y);
        if (!(v > Math.max(n * f64(m, 0x00ab6d30), y))) return;
        h('fad6');   // untested
        if (c.A(0x0075ef80, vb(m, c.A(0x00722050, X), 8), 0) !== 0) return;
        wd(0x6c, o);
      }

      // may he be had for nothing, or soon (006c6d40)
      function soon(X) { return c.a(0x006c6d40, m.u32(u32(s + 0x6c)), X, p, u32(T + 0x2f), u32(T + 0x90), u32(T + 0x4c)) !== 0; }

      function one(at0) {
        r.esi = L;
        const id = m.i32(at0);
        let q = 0;
        if (id < m.i32(u32(m.u32(L) + 8))) { q = r.ebp = c.X(m.u32(L), 0x24, id); wd(0x20, q); }
        if (q === 0) {
          if (m.i32(at0) >= m.i32(u32(m.u32(L) + 8))) { h('f527'); m.w32(at0, 0); }   // untested
          return;
        }
        const o = r.esi = c.A(0x00722050, q);
        wb(0x1f, 0); wb(0x13, 0); wb(0x16, 0);
        const own = r.edi = c.A(0x00723c90, q);
        wd(0x30, own);
        const hk = own !== 0 ? c.A(0x0074d2e0, own) : 0;
        wd(0x54, hk);
        if (own === p) return;
        if (c.a(0x00722530, null, c.X(q, 0x9c)) !== 0) return;
        if (o === 0 || c.a(0x0076b550, o) !== 0) return;
        const X = vb(m, o, 4);
        if (c.x(X, 0x154) !== 0 || (m.u8(u32(X + 0x10)) & 1)) return;
        if (own !== 0) {
          r.edi = u32(10 * (i8(c.X(X, 0x16c)) + 0xf));
          if (i32(c.X(X, 0x1cc, 1)) < i32(r.edi)) { h('f613'); return; }
        }
        const ag = d(0x38);
        r.edi = c.A(0x007237a0, q, ag !== 0 ? vb(m, ag, 4) : 0, 1);
        if (c.a(0x00723690, q, K, 1, 1) !== 0) {
          if (ag === 0) { h('f651'); return; }                          // untested
          if (i16(r.edi) <= m.i16(u32(p + 0x48)) && own !== 0) {
            r.ebp = c.A(0x0074d2f0, own);
            if (r.ebp !== c.A(0x0074d2f0, p)) {
              const f = m.i16(u32(p + 0x48));
              r.ebp = lo16(r.ebp, f);
              let v;
              if (d(0x60) & 0x100) { h('f68c'); v = f - 0x32 * i8(c.X(ag, 0x60)); }
              else { h('f69c'); v = f + 0x32 * i8(c.X(ag, 0x5c)); }
              if (i16(r.edi) < 0x1194 - div(v, 3)) { h('f6c4'); return; }
            }
          }
        }
        if (m.u8(u32(e + 0x25)) === 2) { h('f6d7'); wd(0x34, 0); }   // untested
        else {
          const x = c.A(0x00806b70, d(0x80), u32(T + 0xa0), p, X, 0, 0, 0, 1);
          m.w16(u32(T + 0x8a), m.u16(u32(x + 6)));
          m.w16(u32(T + 0x88), m.u16(u32(x + 4)));
          wd(0xa0, DATE_VT);
          wd(0x34, c.A(DAYS, u32(T + 0x84), DATE));
          if (i16(d(0x34)) > 0x5a) { h('f745'); return; }
        }
        if (c.x(o, 0x20) !== 0) {
          const j = c.X(o, 0x2c);
          if (j !== 0 && i16(c.A(0x007723d0, j, 0)) > 0x14) { h('f76e'); return; }   // untested
        }
        if (c.x(o, 0x60, m.u32(u32(p + 0x30)), 0, 0) !== 0 && pos === 2) { h('f787'); return; }   // untested
        if (not === m.u32(u32(q + 8))) { h('f7a0'); return; }   // untested
        if (b(0x68) === 5 && i8(c.X(X, 0x28, 0)) > 0x17) { h('f7c2'); return; }
        if (c.a(0x00754900, K, o) === 0) { h('f7d4'); return; }
        r.edi = hk;
        wd(0x5c, hk !== 0 ? c.A(0x0076aa90, o, 1) : 0);
        r.ebp = K;
        if (hk !== K && flag === 0) {
          if (!dear(o, X)) wd(0x3c, money);
          const x = i(0x5c) * f64(m, 0x00ae87d8);
          w64(m, u32(T + 0xa8), x);
          let low = x > i(0x3c);
          if (!low) {
            wd(0x3c, c.A(0x00679bd0, s, o, d(0x68), d(0x50)));
            low = i(0x3c) < x;
          }
          if (low) {
            h('f8b9');
            if (!soon(X) || i(0x4c) > money) return;
            h('f8f9');
            wb(0x13, 1);
          }
        }
        if (c.A(0x00678670, s, d(0x74), q) !== 0) { h('f913'); return; }
        if (c.A(0x006786b0, s, d(0x74), q) !== 0) { h('f92e'); return; }
        mind(o, X, q);
        if (hk !== K && i32(c.A(0x0068b4b0, o, K, 0, d(0x68), 0, 0)) < i32(least)) { h('fb22'); return; }
        if (b(0x1f) === 0) wd(0x18, value(o, d(0x50), d(0x60), ...zeros(9)));
        if (i(0x18) <= i(0x78)) { h('fb6d'); return; }
        if (i16(d(0x34)) !== 0) {
          h('fb7c');   // untested
          const v = i(0x18);
          r.edi = u32(v + div(Math.imul(div(i16(d(0x34)), -5), v), 100));
          wd(0x18, r.edi);
        }
        if (c.a(0x006c23d0, null, q, p, 0) !== 0) { h('fbc1'); return; }
        const need = pos === 2 || (pos === 1 && i8(lev) >= 0);
        let zero = true;
        if (b(0x13) !== 0) {
          if (need && d(0x80) !== 0) {
            h('fe60');
            if (c.a(0x008092f0, d(0x80), p, q, u32(T + 0x90)) === 0) return;
          }
        } else if (!need && soon(X) && i(0x4c) <= money) { h('fc2f'); wb(0x13, 1); }   // untested
        else if (d(0x30) !== 0 && flag === 0) {
          h('fe9b');
          r.ebp = c.A(0x00759420, K, o, e);
          wd(0x30, r.ebp);
          if (i(0x30) * f64(m, 0x00bfdf08) < i(0x5c)) { h('fec8'); return; }
          zero = false;
        }
        if (zero) { r.ebp = 0; wd(0x30, 0); }
        if (i(0x18) > i(0x48)) {
          if (flag === 0) {
            h('fc57');
            if (c.a(0x006cd820, m.u32(u32(s + 0x6c)), q, p, e, u32(T + 0x2e)) === 0xff) { h('fc78'); return; }
          } else if (c.X(X, 0xdc) !== 0) {
            h('feef');   // untested
            const cc = m.u32(u32(c.A(0x0074d2e0, p) + 0xd0));
            r.edi = e;
            wd(0x34, c.X(cc, 0x20, q, m.u8(e), m.u8(u32(e + 0x26))));
            if (m.u8(u32(p + 0x24)) === 0) {
              h('ff23');   // untested
              r.edi = c.A(0x00754ef0, c.A(0x0074d2e0, p));
              if (r.edi !== NONE && m.i32(u32(c.X(X, 0xdc) + 0x10)) > i32(r.edi)) { h('ff4f'); return; }   // untested
              if (i(0x34) < m.i32(u32(c.X(X, 0xdc) + 0x10)) * f64(m, 0x00ab6d10)) { h('ff7d'); return; }   // untested
            }
          }
        }
        r.edi = K;
        const y = m.u32(u32(K + 0x9c));
        if (y !== 0 && c.X(y, 8) === 0x186) { h('ff9d'); c.A(0x00723690, X, K, 1, 1); }   // untested
        if (i(0x58) >= i(0x18)) {
          if (i(0x48) < i(0x18)) { h('003f'); wd(0x48, d(0x18)); }
          return;
        }
        if (b(0x13) === 0 && hk !== 0 && flag === 0 && b(0x16) === 0) {
          h('ffde');
          wd(0x34, c.A(0x00680150, o, hk, K, 0, 1, 1));
          if (i(0x30) * f64(m, 0x00bfdf08) < i(0x34)) { h('0006'); return; }
        }
        h('0008');
        wb(0x1e, b(0x13));
        wb(0x17, b(0x16));
        wd(0x48, d(0x58));
        wd(0x7c, m.u32(u32(q + 8)));
        wd(0x58, d(0x18));
        wd(0x64, r.ebp);
      }
    } finally { done(); }
  });

  // 008092f0 (thiscall; the person, a player, a date; ret 0xc): is the date
  // not after the day 00807160 gives for him (from today, or from the one
  // 00806b70 gives when 00807060 says no)
  def(0x008092f0, 3, 'u8', (R, t, p, q, day) => {
    const m = R.m, E = R.sp, T = u32(E - 0x38);
    t = u32(t); p = u32(p); q = u32(q); day = u32(day);
    const done = seh(R, E, 0x00a7dcc0);
    try {
      save(R, E - 0x2c, 'ebx', 'esi', 'edi');
      m.w32(u32(T + 0xc), DATE_VT);
      m.w16(u32(T + 0x10), m.u16(u32(DATE + 4)));
      m.w16(u32(T + 0x12), m.u16(u32(DATE + 6)));
      const c = caller(R, T, regs(R, { ebx: p, esi: t, edi: q }));
      m.w32(u32(E - 4), 0);
      let o;
      if (c.a(0x00807060, t, p, q, u32(T + 0xc)) !== 0) {
        h('9352');
        o = u32(T + 0x14);
        c.A(0x00807160, t, o, p, q, 0);
      } else {
        h('937d');   // untested
        c.A(0x00806b70, t, u32(T + 0x14), p, q, 0, u32(T + 0xc), 0, 0);
        m.w8(u32(E - 4), 1);
        o = u32(T + 0x20);
        c.A(0x00807160, t, o, p, q, u32(T + 0x14));
      }
      const y = m.u16(u32(day + 6)), y2 = m.u16(u32(o + 6));
      return y > y2 || (y === y2 && m.i16(u32(day + 4)) > m.i16(u32(o + 4))) ? 0 : 1;
    } finally { done(); }
  });

  // 00699760 (thiscall; a team; ret 4): the player of the team most
  // dispensable, by worth and days (vf 0x20), offered round: to the clubs
  // of 0067b6f0's list and of the leagues' (0066df40) an average of
  // 0068b4b0 speaks for (006db2c0)
  def(0x00699760, 1, 'u32', (R, s, p) => {
    const m = R.m, E = R.sp, T = u32(E - 0x70);
    s = u32(s); p = u32(p);
    const d = o => m.u32(u32(T + o)), i = o => m.i32(u32(T + o)), wd = (o, v) => m.w32(u32(T + o), v);
    const w16 = (o, v) => m.w16(u32(T + o), v), wb = (o, v) => m.w8(u32(T + o), v);
    const done = seh(R, E, 0x00a6b4f8);
    try {
      save(R, E - 0x60, 'esi', 'edi');
      const r = regs(R, {}), c = caller(R, u32(T + 8), r);
      wd(0x20, s);
      wd(0x34, c.A(PART, null, m.u8(0x00d0d30d)));
      c.esp = u32(T + 4);
      wd(0x38, c.A(PART, null, m.u8(0x00d0d31e)));
      c.esp = u32(T + 8);
      r.esi = 0;
      wd(0x2c, 0); wd(0x24, 0); wd(0x28, 0);
      wd(0x3c, DATE_VT); w16(0x42, 0x76c); w16(0x40, 0);
      r.edi = p;
      m.w32(u32(E - 4), 0);
      const K = c.A(0x0074d2e0, p);
      wb(0x13, K !== 0 && c.a(0x00754400, c.A(0x0074d2e0, p)) === 0xfe ? 1 : 0);
      wd(0x1c, 0);
      if (m.i16(u32(p + 0x64)) <= 0) { h('97ff'); return r.eax; }        // untested
      save(R, E - 0x68, 'ebx', 'ebp');
      r.ebx = p;
      c.esp = T;
      do {
        one(d(0x1c));
        r.ebx = p;
        wd(0x1c, d(0x1c) + 1);
      } while (i(0x1c) < m.i16(u32(p + 0x64)));
      const best = r.ebp = d(0x24);
      r.edi = 0;
      if (best === 0 || c.A(0x00722050, best) === 0) { h('9ba7'); return 0; }
      h('9bbc');
      wd(0x58, 0); w16(0x5c, 0); wd(0x54, 0x00af5db4); w16(0x60, 0);
      wd(0x48, 0); wb(0x4c, 0); wd(0x44, 0x00bfde4c); wb(0x50, 0);
      r.ebx = 1;
      m.w8(u32(E - 4), 2);
      wd(0x1c, u32(-2000));
      wd(0x28, 1);
      const list = u32(T + 0x54), set = u32(T + 0x44);
      c.under([list, 1], () => c.A(0x00722030, best));
      c.A(0x0067b6f0, s, r.eax, list, 1);
      wd(0x14, 0);
      // 0068b4b0 of the player for a club
      const wish = K2 => {
        const a = c.under([0, 0], () => { c.under([K2], () => c.A(0x00722050, best)); return c.A(0x00769960, r.eax, K2); });
        c.under([K2, 0, a, 0, 0], () => c.A(0x00722050, best));
        return c.A(0x0068b4b0, r.eax, K2, 0, a, 0, 0);
      };
      const worth = () => { c.under([1], () => c.A(0x00722050, best)); return c.A(0x0076aa90, r.eax, 1); };
      const add = v => { c.A(0x006dd140, set, d(0x18)); wd(0x1c, i(0x1c) + v); };
      if (m.i16(u32(T + 0x5c)) > 0) {
        do { near(); r.edi = 0; wd(0x14, d(0x14) + 1); } while (i16(d(0x14)) < m.i16(u32(T + 0x5c)));
        wd(0x28, r.ebx);
      }
      wd(0x14, 0);
      if (m.i16(u32(d(0x34) + 0x10)) > 0) {
        m.w32(u32(E + 4), d(0x34) + 8);
        do { far(); r.ebp = best; wd(0x14, d(0x14) + 1); } while (i16(d(0x14)) < m.i16(u32(d(0x34) + 0x10)));
      }
      if (m.u8(u32(T + 0x4c)) !== 0) { h('9f0c'); c.A(0x006db2c0, m.u32(u32(s + 0x6c)), best, set); }
      r.esi = 0;
      if (d(0x48) !== 0) { h('9f30'); c.A(FREE, null, d(0x48)); wd(0x48, 0); }
      wb(0x4c, 0); wb(0x50, 0);
      wd(0x44, 0x00af2ab8);
      if (d(0x58) !== 0) { h('9f77'); c.A(FREE, null, d(0x58)); wd(0x58, 0); }
      w16(0x5c, 0); w16(0x60, 0);
      wd(0x54, 0x00ab5f78);
      return 0;

      function one(k) {
        const x = r.edi = c.X(u32(p + 0x5c), 0x24, k);
        if (x === 0) no(0x00699820);                                    // the original reads address 0
        const X = vb(m, x, 4);
        const o = r.esi = c.A(0x00722050, X);
        if (o === 0 || c.a(0x00722530, null, c.X(X, 0x9c)) !== 0) return;
        if (c.x(X, 0x158, p) === 1 && m.u8(u32(T + 0x13)) === 0) { h('988f'); return; }
        const his = () => i32(c.X(o, 0x1c));
        const limit = () => {
          r.ebp = u32(his() + 0x7a120);
          if (i32(r.ebp) > i32(his() << 1)) { h('98b3'); r.ebp = u32(his() + 0x7a120); }
          else { h('98c2'); r.ebp = u32(his() << 1); }
        };
        limit();
        if (i32(his() + 0x4c4b40) < i32(r.ebp)) { h('98dd'); r.ebp = u32(his() + 0x4c4b40); } else limit();
        if (i32(c.A(0x0076aa90, o, 1)) > i32(r.ebp)) { h('992b'); return; }
        r.ebp = s;
        const z = c.A(0x00806b70, c.A(0x006c02f0, m.u32(u32(s + 0x6c)), p), u32(T + 0x44), p, X, 0, 0, 0, 1);
        w16(0x42, m.u16(u32(z + 6)));
        w16(0x40, m.u16(u32(z + 4)));
        wd(0x44, DATE_VT);
        if (i16(c.A(DAYS, u32(T + 0x3c), DATE)) > 0x1e) { h('998a'); return; }
        if (i16(c.X(o, 0xc)) > 0x1388) { h('999d'); c.A(0x00691f00, s, o, 0, NONE, NONE, 0); }
        const Y = vb(m, o, 4);
        const n = c.x(Y, 0x20);
        r.ebx = lo(p, n);
        if (n === 0) return;
        const who = c.A(0x007ce5c0, X);
        wd(0x2c, who);
        if (who === 0) return;
        if (c.x(o, 0x68) !== 0 || c.x(Y, 0x154) !== 0) return;
        r.edi = p;
        if (c.X(Y, 0xe4, p) !== 0) {
          h('9a2b');
          c.under([DATE, 0], () => c.X(Y, 0xe4, p));
          if (i16(c.A(0x00762880, r.eax, DATE, 0)) < 0x64) { h('9a52'); return; }   // untested
        }
        const k2 = i8(n);
        r.ebp = u32(k2);
        let v = Math.max(Math.imul(i32(c.A(0x0076aa90, o, 1)), k2), Math.imul(k2, 0x186a0));
        wd(0x14, v);
        r.edi = u32(v);
        r.ebx = p;
        const kind = i8(c.X(Y, 0x158, p));
        const by = { 1: 0x00ab5ec8, 3: 0x00adb5c8, 4: 0x00adb650, 5: 0x00ae8850, 7: 0x00becc58 }[kind];
        const cut = (x2, ra) => { v = ftolAt(R, T, ra, x2); r.edi = u32(v); };
        if (kind === 6 || by !== undefined) {
          h('9aa8:' + kind);
          cut(kind === 6 ? 2 * v : v * f64(m, by), 0x00699aef);
          wd(0x14, v);
        }
        const e = r.ebp = (c.under([Y, 0], () => c.A(0x0074d2e0, p)), c.A(0x0067b570, s, r.eax, Y, 0));
        if (e === 0) { h('9b19'); cut(i(0x14) * f64(m, 0x00ab6d30), 0x00699b72); }   // untested
        else {
          r.esi = m.u32(u32(Y + 8));
          if (m.u32(u32(e + 0x14)) === r.esi) { h('9b34'); cut(i(0x14) * f64(m, 0x00ab5ec8), 0x00699b43); wd(0x14, v); }
          const q = i8(c.A(0x006797e0, null, e));
          if (q === 1) { h('9b63'); cut(i(0x14) * f64(m, 0x00adb570), 0x00699b72); }
          else if (q === 2) { h('9b5b'); cut(2 * i(0x14), 0x00699b72); }   // untested
        }
        if (v > i(0x28)) { h('9b7a'); wd(0x28, v); wd(0x24, d(0x2c)); }
      }

      function near() {
        const K2 = c.X(list, 0x24, d(0x14));
        wd(0x18, K2);
        if (K2 === 0) return;
        const cc = r.esi = m.u32(u32(K2 + 0xd0));
        if (cc === 0) return;
        const e = c.A(0x0067b570, s, K2, best, 0);
        if (e === 0) { h('9c5e'); c.A(0x0067b830, s, d(0x2c), c.A(0x0074d2e0, m.u32(u32(E + 4)))); return; }   // untested
        if (m.i32(u32(e + 0x20)) > -1 || m.u8(u32(e + 0x25)) !== 4) return;
        h('9c8f');
        const v = i32(worth());
        r.esi = cc;
        wd(0x28, v);
        if (v > i32(c.X(cc, 0x30)) || c.x(best, 0x154) !== 0 || (m.u8(u32(best + 0x10)) & 1)) return;
        c.under([0], () => c.A(0x004027f0, d(0x18)));
        if (c.a(0x006c23d0, null, best, r.eax, 0) !== 0) return;
        const y = i32(wish(d(0x18)));
        r.esi = u32(y);
        if (y < div(i(0x1c), i32(r.ebx))) { h('9d14'); return; }   // untested
        h('9d16');
        add(y);
        r.ebx = u32(r.ebx + 1);
      }

      function far() {
        const x = r.esi = c.X(m.u32(u32(E + 4)), 0x24, d(0x14));
        if (x === 0) return;
        const X = vb(m, x, 4);
        if (c.A(0x007ce5c0, X) === 0 || c.X(c.A(0x007ce5c0, X), 0x98) === 0) return;
        const K2 = c.X(c.A(0x007ce5c0, X), 0x98);
        wd(0x18, K2);
        if (c.a(0x0066df40, d(0x38), best, x) === 0) return;
        h('9de2');   // untested
        const t = m.i8(u32(K2 + 0x60)) > 0 ? c.X(u32(K2 + 0x58), 0x24, 0) : 0;
        if (c.a(0x006c23d0, null, best, t, 0) !== 0) return;
        const cc = r.esi = m.u32(u32(K2 + 0xd0));
        const v = r.edi = worth();
        if (i32(v) > i32(c.X(cc, 0x30))) return;
        const y = i32(wish(K2));
        r.ebx = u32(y);
        if (y < div(i(0x1c), i(0x28))) { h('9e77'); return; }   // untested
        wd(0x2c, 0x00afcc18);
        wd(0x30, u32(T + 0x18));
        if (d(0x48) !== 0) {
          r.edi = u32(m.i8(u32(T + 0x4c)) - 1);
          for (r.esi = 0; i32(r.esi) <= i32(r.edi); r.esi = u32(r.esi + 1)) {
            if (c.x(u32(T + 0x2c), 0, u32(d(0x48) + 4 * r.esi)) !== 0) { h('9ee9'); return; }   // untested
          }
        }
        h('9ec6');   // untested
        add(y);
        wd(0x28, d(0x28) + 1);
      }
    } finally { done(); }
  });

  // 006db2c0 (thiscall; a player, a list of clubs; ret 8): a new offer of
  // him to them, unless 006c6920 finds one
  def(0x006db2c0, 2, 'u32', (R, t, x, list) => {
    const m = R.m, E = R.sp;
    x = u32(x);
    const done = seh(R, E, 0x00a6decb);
    try {
      save(R, E - 0xc, 'ebx', 'esi', 'edi');
      const r = regs(R, { ebx: x, edi: t }), c = caller(R, E - 0x18, r);
      if (c.a(0x006c6920, t, x) !== 0) { h('b2e6'); return lo(r.eax, 1); }   // untested
      const n = c.A(NEW, null, 0x54);
      c.esp = E - 0x18;
      m.w32(u32(E + 4), n);
      m.w32(u32(E - 4), 0);
      const o = r.esi = n !== 0 ? c.A(0x00719e40, n) : 0;
      m.w32(u32(E - 4), 0xffffffff);
      c.X(o, 0, x, 0, NONE, 0);
      return c.A(0x006d93d0, t, o, 2, list);
    } finally { done(); }
  });

  // ---- 007fc850: is a player hurt or away in a way that shuts a nation out ----

  // 0079a4f0: 007ed390 (al 1) of the base 0xd0 before
  def(0x0079a4f0, 0, 'u32', (R, t) => u32(C(R, R.sp, {}, 0x007ed390, u32(u32(t) - R.m.u32(u32(t - 4)) - 0xd0))));
  // 0076bec0: how many entries at +0x2c; 00769350: one of them (00797130)
  def(0x0076bec0, 0, 'u32', (R, t) => {
    const l = R.m.u32(u32(t + 0x2c));
    return l !== 0 ? lo(l, R.m.u8(u32(l + 0x18))) : 0;
  });
  def(0x00769350, 1, 'u32', (R, t, i) => {
    const l = R.m.u32(u32(t + 0x2c));
    return l !== 0 ? u32(C(R, R.sp, Object.assign({}, R.regs), 0x00797130, l, i)) : 0;
  });

  // 007f8430 (cdecl; a player, an entry): is the entry over: its days (+8)
  // after its date (+0x10) before today, or its count (+6) up to +5
  def(0x007f8430, 2, 'u8', (R, _, pl, e) => {
    const m = R.m, E = R.sp;
    e = u32(e);
    if (m.i16(u32(e + 8)) > -1) {
      const x = C(R, E - 8, R.regs, 0x009761a0, u32(e + 0x10), m.u16(u32(e + 8)));
      const y = m.u16(u32(x + 6)), y2 = m.u16(u32(DATE + 6));
      return y < y2 || (y === y2 && m.i16(u32(x + 4)) < m.i16(u32(DATE + 4))) ? 1 : 0;
    }
    h('8470');                                                          // untested
    const n = m.i8(u32(e + 5));
    if (n < 0) return 0;
    m.w8(u32(e + 6), m.u8(u32(e + 6)) + 1);
    return n <= m.i8(u32(e + 6)) ? 1 : 0;
  });

  // 00782c60, 00782c90, 00782cd0 (thiscall on an id and its kind): the
  // competition (1), nation or continent (5, 6, 0xa), place (0xf) of it
  function ofKind(addr, kinds, at0) {
    def(addr, 0, 'u32', (R, t) => {
      const m = R.m, id = m.u32(u32(t));
      if (!kinds.includes(m.u8(u32(t + 4))) || id === NONE) return 0;
      const all = m.u32(at0);
      let l = u32(all + 0xc);
      if (i32(id) >= m.i32(u32(all + 0x14))) {
        l = m.u32(all);
        if (i32(id) >= m.i32(u32(l + 8))) return 0;
      }
      return u32(V(R, R.sp - 8, R.regs, l, 0x24, id));
    });
  }
  ofKind(0x00782c60, [1], 0x00d54ee0);
  ofKind(0x00782c90, [5, 6, 0xa], 0x00d54ef4);
  ofKind(0x00782cd0, [0xf], 0x00d54ee4);

  // 004018e0: is the byte +0x2d 0 or 1
  def(0x004018e0, 0, 'u32', (R, t) => (R.m.u8(u32(t + 0x2d)) <= 1 ? 1 : 0));

  // 007f9f70 (thiscall on 007ce650's list; an entry, a competition, a date;
  // ret 0xc): does the entry, in force on the date, hold for it
  def(0x007f9f70, 3, 'u32', (R, t, e, a, day) => {
    const m = R.m, E = R.sp;
    e = u32(e); a = u32(a); day = u32(day);
    save(R, E, 'ebx', 'esi', 'edi');
    const r = regs(R, { ebx: t, esi: day, edi: e }), c = caller(R, E - 0xc, r);
    const y = m.u16(u32(day + 6)), k = m.i16(u32(day + 4));
    const y0 = m.u16(u32(e + 0x16));
    if (y0 > y || (y0 === y && m.i16(u32(e + 0x14)) > k)) { h('9f8b'); return 0; }   // untested
    if (m.i16(u32(e + 8)) > -1) {
      const x = c.A(0x009761a0, u32(e + 0x10), m.u16(u32(e + 8)));
      const y1 = m.u16(u32(x + 6));
      if (y1 < y || (y1 === y && m.i16(u32(x + 4)) < k)) { h('9fc3'); return 0; }   // untested
    }
    if (m.i8(u32(e + 4)) >= m.i8(u32(t + 8))) { h('9fe4'); return 0; }   // untested
    m.w8(u32(E + 4), m.u8(u32(e + 4)));
    if (c.X(t, 0x24, m.u32(u32(E + 4))) === 0) { h('9ffc'); return 0; }   // untested
    const what = u32(e + 0x18), kind = m.u8(u32(e + 0x1c));
    const yes = () => { h('kind' + kind); return lo(r.eax, 1); };
    switch (kind) {
      case 1: {
        const x = c.A(0x00782c60, what);
        if (x === 0) return 0;
        r.esi = c.X(x, 8);
        return c.X(a, 8) === r.esi ? yes() : lo(r.eax, 0);
      }
      case 5: case 6: case 0xa:
        r.esi = m.u32(u32(a + 0x4c));
        if (kind !== 0xa) r.ebx = a;
        if (r.esi !== c.A(0x00782c90, what)) return lo(r.eax, 0);
        if (kind !== 0xa && c.x(a, kind === 5 ? 0x34 : 0x30) === 0) return lo(r.eax, 0);
        return yes();
      case 0xf:
        r.esi = a;
        if (m.u32(u32(a + 0x4c)) !== 0) return 0;
        r.ebx = m.u32(u32(a + 0x48));
        if (r.ebx !== c.A(0x00782cd0, what) || c.a(0x007a6120, c.X(a, 0x100)) === 0) return lo(r.eax, 0);
        return yes();
      case 0x14:
        r.esi = a;
        if (c.X(a, 0x100) === 0 || c.a(0x004018e0, c.X(a, 0x100)) === 0) return lo(r.eax, 0);
        return yes();
      case 0x19: return yes();
      default: return 0;
    }
  });

  // 007fc850 from 007fc8c2 (game-matchday-b4b.js has the start): is one of
  // his entries, on the date of a match b or today, in force for the
  // competition a; with a list of the matches till then (c) what they will
  // have cost of his entries by that day is taken off first, in a copy
  function shutOut(R, t, a, b, l) {
    const m = R.m, E = R.sp, T = u32(E - 0x34);
    a = u32(a); b = u32(b);
    const day = b !== 0 ? u32(b + 0x24) : DATE;
    save(R, E - 0x24, 'esi', 'edi');
    m.w32(u32(T + 0x14), day);
    if (a === 0) return 0;
    const r = regs(R, { esi: t }), c = caller(R, E - 0x2c, r);
    if (c.x(a, 0x1c, 1) === 0) { h('c8f0'); return 0; }
    if (u32(l) !== 0) {
      h('c904');                                                            // untested
      l = u32(l);
      save(R, E - 0x2c, 'ebx', 'ebp');
      c.esp = T;
      r.ebp = l; r.ebx = lo(r.ebx === undefined ? 0 : r.ebx, 0);
      const V = u32(T + 0x18), I = u32(E + 4), at = i => c.X(V, 0x24, i), many = () => m.i8(u32(V + 8));
      m.w32(u32(V + 4), 0); m.w8(u32(V + 8), 0); m.w8(u32(V + 0xc), 0);
      m.w32(V, 0x00c27d84);
      m.w32(u32(E - 4), 1);
      m.w8(I, 0);
      for (let i = 0; i < i8(c.A(0x0076bec0, t)); r.ebx = lo(r.ebx, ++i), m.w8(I, i)) {
        const raw = r.edi = c.A(0x009740c0, null, 0x28);
        m.w32(u32(E + 0xc), raw);
        m.w8(u32(E - 4), 2);
        const copy = raw !== 0 ? c.A(0x007829a0, raw, c.A(0x00769350, t, m.u32(I))) : 0;
        m.w8(u32(E - 4), 1);
        c.A(0x004cbf10, V, copy);
      }
      // is one of the copies in force for a competition on a day
      const which = (rules, comp, d) => {
        r.ebx = lo(r.ebx, 0);
        m.w8(I, 0);
        for (let i = 0; i < many(); r.ebx = lo(r.ebx, ++i), m.w8(I, i)) {
          const k = m.u32(I);
          if (at(k) !== 0 && c.a(0x007f9f70, m.u32(rules), c.under([comp, d], () => at(k)), comp, d) !== 0) return k;
        }
        return -1;
      };
      m.w32(u32(l + 0xc), m.u32(u32(l + 4)));
      for (;;) {
        const n = m.u32(u32(l + 0xc));
        if (n === 0) break;
        const x = r.esi = m.u32(n);
        m.w32(u32(l + 0xc), m.u32(u32(n + 4)));
        if (x === 0) break;
        const k = which(u32(T + 0x10), m.u32(u32(x + 4)), u32(x + 0x24));
        if (k < 0) continue;
        const e = at(k), left = m.u16(u32(e + 8));
        if (i16(left) > -1) {
          const d = c.A(0x009761a0, u32(e + 0x10), left), y = m.u16(u32(d + 6)), now = m.u16(u32(DATE + 6));
          if (y > now || (y === now && m.i16(u32(d + 4)) >= m.i16(u32(DATE + 4)))) continue;
        } else {
          if (m.i8(u32(e + 5)) < 0) continue;
          const v = i8(m.u8(u32(e + 6)) + 1);
          r.ebx = lo(r.ebx, v);
          m.w8(u32(e + 6), v);
          if (m.i8(u32(e + 5)) > v) continue;
        }
        c.A(0x0046d250, V, 0, k, 1);
      }
      const hit = many() > 0 ? which(u32(T + 0x10), m.u32(u32(b + 4)), u32(b + 0x24)) >= 0 : false;
      m.w32(u32(E - 4), NONE);
      c.A(0x007fc7b0, V);
      return hit ? 1 : 0;
    }
    save(R, E - 0x2c, 'ebx', 'ebp');
    c.esp = T;
    r.ebp = 0;
    let k = i8(c.A(0x0076bec0, t)) - 1;
    r.ebx = lo(r.ebx === undefined ? 0 : r.ebx, k);
    m.w8(u32(E + 8), k);
    for (; k > -1; k--, r.ebx = lo(r.ebx, k), m.w8(u32(E + 8), k)) {
      const n = r.ebp = m.u32(u32(E + 8));
      const e = r.edi = c.A(0x00769350, t, n);
      if (m.i16(u32(e + 8)) > -1 && c.a(0x007f8430, null, t, e) !== 0) { h('cb79'); c.A(0x0076be70, t, e); continue; }   // untested
      c.under([a, day], () => c.A(0x00769350, t, n));
      if (c.a(0x007f9f70, m.u32(u32(T + 0x10)), r.eax, a, day) !== 0) { h('cb2b'); return 1; }
    }
    h('cbae');
    return 0;
  }

  // 006c6920 (thiscall; a player; ret 4): is there an offer of the kind
  // 0x14 (+0x24) among those on his list (vf 0xfc)
  def(0x006c6920, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp;
    save(R, E, 'esi', 'edi');
    const r = regs(R, { edi: t }), c = caller(R, E - 8, r);
    const l = r.esi = c.X(u32(x), 0xfc);
    if (l === 0) { h('6934'); return 0; }   // untested
    const NEXT = u32(l + 0xc);
    m.w32(NEXT, m.u32(u32(l + 4)));
    for (;;) {
      const n = m.u32(NEXT);
      if (n === 0) return 0;
      const q = m.u32(n);
      m.w32(NEXT, m.u32(u32(n + 4)));
      if (q === 0) return 0;                                            // untested
      const id = m.i32(q);
      if (id < 0 || id >= m.i32(u32(t + 0x10))) continue;
      h('695e');   // untested
      const e = c.X(u32(t + 8), 0x24, id);
      if (e !== 0 && m.u8(u32(e + 0x24)) === 0x14) { h('6972'); return lo(r.eax, 1); }   // untested
    }
  });

  // 006d93d0 (thiscall; an offer, how many clubs (1: the first of the
  // list), the list; ret 0xc): the offer made to each club of the list
  // that may take the player; the offer given back; -1
  def(0x006d93d0, 3, 'u32', (R, t, o, how, list) => {
    const m = R.m, E = R.sp, T = u32(E - 0x5c);
    o = u32(o); list = u32(list);
    const d = q => m.u32(u32(T + q)), wd = (q, v) => m.w32(u32(T + q), v), b = q => m.u8(u32(T + q)), wb = (q, v) => m.w8(u32(T + q), v);
    const done = seh(R, E, 0x00a6ddc9);
    try {
      save(R, E - 0x4c, 'esi', 'edi');
      const r = regs(R, { esi: t, edi: o }), c = caller(R, u32(T + 8), r);
      const first = K => (m.i8(u32(K + 0x60)) > 0 ? c.X(u32(K + 0x58), 0x24, 0) : 0);
      wd(0x20, t);
      wd(0x1c, 0);
      if ((how & 0xff) === 1) {                                         // untested
        if (m.u8(u32(list + 8)) === 0) return NONE;
        h('9426');   // untested
        m.w32(u32(o + 8), first(c.X(list, 0x24, 0)));
        c.A(0x006d6df0, t, o);
      } else {
        wd(0x2c, c.A(PART, null, m.u8(0x00d0d310)));
        wb(0x24, 0);
        if (m.i8(u32(list + 8)) > 0) {
          save(R, E - 0x54, 'ebx', 'ebp');
          c.esp = T;
          do { one(); wb(0x24, b(0x24) + 1); } while (m.i8(u32(T + 0x24)) < m.i8(u32(list + 8)));
          c.esp = u32(T + 8);
        }
      }
      r.esi = o;
      if (o !== 0) { c.A(0x00719570, o); c.A(0x009740b0, null, o); }
      return NONE;

      function one() {
        const K = r.ebx = c.X(list, 0x24, d(0x24));
        wd(0x28, K);
        const team0 = r.esi = first(K);
        r.edi = o;
        const e0 = c.A(0x006c6060, t, m.u32(u32(o + 4)), team0, c.A(0x00719ff0, o));
        if (e0 !== 0 && c.a(0x00719d10, e0) === 0) { h('94e3'); return; }   // untested
        if (c.a(0x006c23d0, null, m.u32(u32(o + 4)), first(K), 0) !== 0) { h('9512'); return; }   // untested
        const team = r.ebx = first(K);
        r.esi = o;
        wd(0x14, team);
        const kind = c.x(o, 0x2c);
        const pl = r.esi = m.u32(u32(o + 4));
        wb(0x64, kind);
        const con = r.ebp = c.X(pl, 0xdc);
        wd(0x18, con);
        const q = r.edi = c.A(0x007220f0, pl);
        wd(0x34, q);
        if (c.A(0x00722030, pl) === 0 || c.x(pl, 0x140) !== 0 || c.x(pl, 0x138) === 0) { h('9592'); return; }   // untested
        const part = c.under([pl, team], () => c.A(PART, null, m.u8(0x00d0d312)));
        if (c.a(0x006c7fe0, part, pl, team) !== 0) { h('95b3'); return; }   // untested
        const held = q !== 0 && c.x(q, 0x50, 0, 0) !== 0;
        wb(0x13, held ? 1 : 0);
        if (con !== 0) {
          const z = c.A(0x00547b90, con, u32(T + 0x38));
          wd(0x1c, d(0x1c) | 1);
          const end = m.u16(u32(z + 6)) === 0x76c && kind === 3;
          wd(0x1c, d(0x1c) & ~1);
          wd(0x38, DATE_VT);
          if (end) { h('961c'); return; }   // untested
        }
        const sort = team !== 0 ? m.u8(u32(team + 0x24)) : 0;
        if (sort === 1) { h('9635'); return; }   // untested
        if (sort === 0 && !may()) return;
        make();

        // 006d963a: may the player go there
        function may() {
          const club = r.ebp = c.A(0x00722d10, pl);
          if (kind !== 4 && club === 0) { h('964c'); return false; }   // untested
          r.edi = team;
          const nat = r.ebx = team !== 0 ? c.X(c.A(0x0074d2e0, team), 0x34) : 0;
          const work = slot => {
            if (c.a(0x00722550, null, c.X(pl, slot)) !== 0) return false;
            return c.under([0], () => c.a(0x00722560, null, c.X(pl, slot), 0)) === 0;
          };
          if (c.X(pl, 0x90) !== 0) {
            if (team !== 0) {
              if (club === m.u32(u32(team + 0x1c)) && (!held || (kind !== 1 && kind !== 2))) { h('968f'); return false; }   // untested
              if (con !== 0 && c.x(con, 0x1c) === 5) {
                h('96b8');   // untested
                r.edi = m.u32(u32(team + 0x1c));
                if (c.A(0x00781d60, con) === r.edi) return false;
              }
            }
            if (!work(0x9c)) { h('96e5'); return false; }   // untested
          } else if (c.X(pl, 0x84) !== 0) { h('9717'); if (!work(0x88)) return false; }   // untested
          r.edi = q;
          if (q !== 0 && c.x(q, 0x68) !== 0) {
            h('9762');   // untested
            const cast = [0, 0x00d15d18, 0x00d1d740, 0];
            c.under(cast, () => c.X(pl, 0xe0));
            const e = c.A(0x00a40114, null, r.eax, ...cast);
            if (e !== 0 && m.i32(u32(e + 0x38)) > -1 && team !== 0 && m.u32(u32(team + 0x1c)) !== m.u32(u32(e + 8))) { h('979b'); return false; }   // untested
          }
          if (nat !== 0 && m.u32(u32(nat + 0x50)) !== 0) {
            const same = club !== 0 && c.x(club, 0x18) !== 0 && c.X(club, 0x34) !== 0
              && m.u32(u32(c.X(club, 0x34) + 0x50)) === m.u32(u32(nat + 0x50));
            if (!same && kind !== 5) { h('97dd'); return false; }   // untested
          }
          if (kind === 4 || kind === 3) {
            h('97ef');   // untested
            if (q === 0 || c.x(q, 0x68) !== 0 || c.x(q, 0x6c) !== 0) return false;
            if (c.a(0x00722520, null, c.X(pl, 0x9c)) === 0) return false;
            if (con !== 0 && c.x(con, 0x58) !== 0) return false;
          }
          if (kind === 5) {
            h('984d');   // untested
            if (club !== 0 && c.x(club, 0x18) !== 0 && c.A(0x007563f0, club, pl, team) !== 0) return false;
            return !held;
          }
          if ((kind === 1 || kind === 2 || kind === 7) && held && c.a(0x006c5250, null, team, pl) === 0) { h('9897'); return false; }   // untested
          if (kind === 6) no(0x006d98b9);                               // not reached by the recorded steps
          return true;
        }

        // 006d9a08: an offer of the same kind to this club, and its first move
        function make() {
          const SLOT = u32(E + 8), STATE = u32(E - 4);
          const made = (size, state, f) => {
            const x = c.A(NEW, null, size);
            m.w32(SLOT, x);
            m.w32(STATE, state);
            return x !== 0 ? f(x) : 0;
          };
          r.edi = o;
          const n = r.esi = c.x(o, 0x2c) === 3
            ? made(0x60, 1, x => { h('9a17'); r.esi = x; c.A(0x00719e40, x); m.w32(x, 0x00afc81c); return x; })   // untested
            : made(0x98, 2, x => c.A(0x00715560, x));
          m.w32(STATE, NONE);
          c.X(n, 0x14, o);
          m.w32(u32(n + 8), first(K));
          if (c.x(o, 0x2c) !== 3 && c.a(0x006c50e0, t, n) === 0) { h('9ab6'); return; }   // untested
          h('9abc');
          const mv = r.edi = made(0x58, 3, x => { r.edi = x; c.A(0x00719e40, x); m.w32(x, 0x00afcabc); m.w8(u32(x + 0x54), 0); return x; });
          m.w32(STATE, NONE);
          if (mv === 0) return;                                         // untested
          c.X(mv, 0x14, n);
          r.ebx = t;
          m.w8(u32(mv + 0x54), 1);
          const id = c.A(0x006d6700, t, mv, 1);
          r.ebp = id;
          c.A(0x006ccf10, t, mv, n);
          let e = c.A(0x0067b570, d(0x2c), K, m.u32(u32(o + 4)), 0);
          if (e !== 0) { h('9b3e'); m.w32(u32(e + 0x20), id); }
          let k = 0;
          r.ebx = lo(t, 0);
          wb(0x30, 0);
          if (i8(c.X(n, 0x38)) <= 0) return;
          h('9b52');   // untested
          r.edi = d(0x2c);
          do {
            const x = m.u32(c.X(n, 0x3c, d(0x30)));
            const g = c.under([x, 0], () => c.X(m.u32(u32(o + 4)), 0x98));
            e = c.A(0x0067b570, d(0x2c), g, x, 0);
            if (e !== 0) { h('9b82'); m.w32(u32(e + 0x20), id); }   // untested
            k = i8(k + 1);
            r.ebx = lo(r.ebx, k);
            wb(0x30, k);
          } while (k < i8(c.X(n, 0x38)));
        }
      }
    } finally { done(); }
  });

  // 0071a030 (vf 0 of an offer; a player, a team, a sum or -1, a date's
  // object or 0; ret 0x10): the offer filled in: the player's worth taken
  // for the sum -1
  def(0x0071a030, 4, 'u32', (R, t, x, team, sum, when) => {
    const m = R.m, E = R.sp;
    x = u32(x); team = u32(team); when = u32(when);
    save(R, E, 'esi');
    const r = regs(R, { esi: t, eax: when }), c = caller(R, E - 4, r);
    m.w32(u32(t + 8), team);
    m.w32(u32(t + 4), x);
    m.w32(u32(t + 0xc), when);
    if (m.u8(u32(t + 0x10)) === 0 && when === 0) {
      h('a053');
      const k = c.X(t, 0x2c);
      m.w32(u32(t + 0xc), c.A(0x00719ec0, null, m.u32(u32(t + 4)), m.u32(u32(t + 8)), k));
      m.w8(u32(t + 0x10), 1);
    }
    const P0 = () => m.u32(u32(t + 4));
    let v = 0;
    if (i32(sum) > -1) { h('a07b'); v = u32(sum); }   // untested
    else {
      const o = m.u32(u32(t + 8)), l = o !== 0 ? m.u32(u32(o + 0x30)) : 0;
      if (!(l !== 0 && (m.u8(u32(l + 0x62)) & 1)) && P0() !== 0 && c.A(0x007220f0, P0()) !== 0 && c.A(0x00722050, P0()) !== 0) {
        h('a0b0');
        c.under([1], () => c.A(0x00722050, P0()));
        v = c.A(0x0076aa90, r.eax, 1);
      }
    }
    m.w32(u32(t + 0x14), v);
    if (P0() === 0 || c.x(P0(), 0x24) === 0) return r.eax;
    if (c.A(0x00722050, P0()) !== 0 && c.a(0x0075f300, vb(m, c.A(0x00722050, P0()), 8)) !== 0) return r.eax;
    h('a104');
    m.w8(u32(t + 0x4d), 1);
    return r.eax;
  });

  // 0075f300 (thiscall on a person's third base): has his contract one of
  // the bits 0x4000002 at +0x28
  def(0x0075f300, 0, 'u32', (R, t) => {
    const m = R.m, r = regs(R, {}), c = caller(R, R.sp, r);
    const j = c.X(vb(m, u32(t), 4), 0xdc);
    if (j === 0) return 0;
    const v = u32(m.u32(u32(j + 0x28)) & 0x4000002);
    return v !== 0 ? lo(v, 1) : 0;
  });

  // 00713a50 (vf 0x14 of a move; another; ret 4): 00719a10, and its byte
  // +0x54 when that is of the kind 7
  def(0x00713a50, 1, 'u32', (R, t, x) => {
    const m = R.m, E = R.sp;
    t = u32(t); x = u32(x);
    save(R, E, 'esi', 'edi');
    const c = caller(R, E - 8, regs(R, { esi: t, edi: x }));
    c.A(0x00719a10, t, x);
    if (c.x(x, 0x2c) === 7) { h('3a6b'); m.w8(u32(t + 0x54), m.u8(u32(x + 0x54))); }   // untested
    return t;
  });

  // 0064f8d0 (thiscall on the news; a message, a manager, a number, a
  // byte; ret 0x10): the message numbered (+0x18), written (vf 4) and put
  // among the manager's (0064f3a0); al 0 when it is empty
  def(0x0064f8d0, 4, 'u32', (R, t, msg, who, n, quiet) => {
    const m = R.m, E = R.sp, T = u32(E - 0x38), BUF = u32(E - 0x30);
    t = u32(t); msg = u32(msg);
    const done = seh(R, E, 0x00a69648);
    try {
      save(R, E - 0x30, 'esi', 'edi');
      const r = regs(R, { edi: t }), c = caller(R, T, r);
      c.A(0x00981f20, BUF);
      r.esi = msg;
      m.w32(u32(E - 4), 0);
      if (m.u32(u32(msg + 0x18)) === 0) {
        h('f908');
        m.w32(u32(msg + 0x18), m.u32(u32(t + 8)));
        m.w32(u32(t + 8), m.u32(u32(t + 8)) + 1);
      }
      const ok = c.x(msg, 4, BUF) !== 0;
      if (ok) {
        const rest = [BUF, u32(who), u32(quiet)];
        r.eax = BUF;
        c.A(0x0064f3a0, t, c.under(rest, () => c.X(msg, 0x1c)), ...rest);
      } else h('f921');                                                 // untested
      m.w32(u32(E - 4), NONE);
      return lo(c.A(0x0097f180, BUF), ok ? 1 : 0);
    } finally { done(); }
  });

  // 0075f530 (thiscall, no arguments; through the thunk 0076dae0): al 1 and
  // one more for each entry of the list at -0x34 that 00787aa0 counts
  def(0x0075f530, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    save(R, E - 8, 'esi');
    const l = () => m.u32(u32(t - 0x34));
    m.w8(u32(E - 5), 1);
    if (l() === 0) return lo(eaxIn(R), 1);
    const r = regs(R, { esi: t }), c = caller(R, E - 0x10, r);
    let i = 0, n = m.u8(u32(l() + 8));
    save(R, E - 0xc, 'ebx');
    m.w8(u32(E - 4), 0);
    if (i8(n) > 0) {
      do {
        r.ebx = lo(r.ebx, i);
        if (c.a(0x00787aa0, c.X(l(), 0x1c, m.u32(u32(E - 4)))) !== 0) m.w8(u32(E - 5), m.u8(u32(E - 5)) + 1);
        n = m.u8(u32(l() + 8));
        i = (i + 1) & 0xff;
        m.w8(u32(E - 4), i);
      } while (i8(i) < i8(n));
    }
    return lo(r.eax, m.u8(u32(E - 5)));
  });
  def(0x0076dae0, 0, 'u32', (R, t) => u32(at(R, R.sp, 0x0075f530, u32(t - R.m.u32(u32(t - 4)) + 0xcc))));

  // 0067a040 (thiscall; two kinds of person; ret 8; al): how well the kind
  // b does for the work a: 5 .. -5, or -10 for one that has nothing in it
  const FIT = {
    1: { 2: [17], 0: [3], '-2': [16], '-5': [2, 20, 21, 26, 28] },
    2: { 5: [1, 16, 17], 2: [3, 20, 21, 26, 28] },
    3: { 2: [16, 17, 21], '-2': [1, 20, 26, 28], '-5': [2] },
    14: { 5: [1, 3, 16, 17, 20, 21, 26, 28], 2: [2] },
    16: { 2: [1, 17], '-2': [3, 20, 21, 26, 28], '-5': [2] },
    17: { '-2': [1, 16, 26, 28], '-5': [2, 3, 20, 21] },
    20: { 5: [1, 16, 17], 2: [3, 21, 26, 28], '-2': [2], '-5': [14] },
    21: { 2: [17], '-2': [1, 3, 16, 20, 26, 28], '-5': [2] },
    26: { 5: [17], 2: [1, 3, 16], 0: [21, 28], '-2': [2, 20] },
    28: { 5: [17], 2: [1, 3, 16], 0: [21, 26], '-2': [2, 20] },
  };
  def(0x0067a040, 2, 'u32', (R, s, a, b) => {
    const e = eaxIn(R);
    a = i8(a); b = i8(b);
    if (a === 0) return lo(e, 5);
    if (a === b) return lo(e, 0);
    for (const [v, l] of Object.entries(FIT[a] || {})) if (l.includes(b)) return lo(e, Number(v));
    return lo(e, -10);
  });

  // 00697b00 (thiscall on one of the staff; a club, a kind of work, two
  // bytes (contract offers of another club: 1 made, 0 refused), two dwords
  // for the reasons for and against, or 0; ret 0x18): how much he would
  // like to work there; -10001 .. -10007 when he cannot
  def(0x00697b00, 6, 'u32', (R, o, K, kind, a1, a2, G, B) => {
    const m = R.m, E = R.sp, T = u32(E - 0x8c);
    o = u32(o); K = u32(K); G = u32(G); B = u32(B); kind = u32(kind); a1 &= 0xff; a2 &= 0xff;
    const d = q => m.u32(u32(T + q)), i = q => m.i32(u32(T + q)), wd = (q, v) => m.w32(u32(T + q), v);
    const b = q => m.u8(u32(T + q));
    const good = v => { if (G !== 0) m.w32(G, m.u32(G) | v); };
    const bad = v => { if (B !== 0) m.w32(B, m.u32(B) | v); };
    const k64 = a => f64(m, a);
    const done = seh(R, E, 0x00a6b4d0);
    try {
      save(R, E - 0x7c, 'ebx', 'ebp', 'esi', 'edi');
      const r = regs(R, { ebx: 0, ebp: 0, esi: o }), c = caller(R, T, r);
      for (const q of [0x14, 0x34, 0x44, 0x1c, 0x20, 0x24, 0x40, 0x48]) wd(q, 0);
      // the 16 bits of a double truncated; the return address stays below esp
      const cut = (x, ra) => i16(ftolAt(R, T, ra, x));
      const add = v => wd(0x14, i(0x14) + v);
      r.ebp = K !== 0 ? c.A(0x00754570, K) : 0;
      wd(0x3c, 0); wd(0x38, 0);
      m.w8(u32(T + 0x13), 0); m.w8(u32(T + 0x12), 0);
      if (B !== 0) m.w32(B, 0);
      if (G !== 0) m.w32(G, 0);
      wd(0x5c, c.A(PART, null, m.u8(0x00d0d310)));
      wd(0x58, 0);
      const land = m.u32(u32(K + 0x9c));
      if (land !== 0) wd(0x34, land);
      const teams = u32(K + 0x58);
      if (m.i8(u32(K + 0x60)) > 0) {
        r.edi = teams;
        if (c.X(teams, 0x24, 0) !== 0) wd(0x20, c.X(teams, 0x24, 0));
      }
      const team = d(0x20);
      const X = vb(m, o, 4);
      r.edi = 0;
      let who = 0;
      if (c.A(0x007ce5c0, X) !== 0) {
        who = r.edi = c.A(0x007ce5c0, X);
        wd(0x44, who);
        if (who !== 0 && c.X(who, 0x90) !== 0 && c.A(0x0074d2e0, c.X(who, 0x90)) !== 0) {
          h('7c46');
          wd(0x24, c.A(0x0074d2e0, c.X(who, 0x90)));
        }
        r.edi = 0;
      }
      const his = d(0x24);
      let mine = 0, l;
      if (c.X(X, 0x90) !== 0) { mine = r.edi = c.X(X, 0x90); wd(0x1c, mine); }
      if (mine !== 0 && c.A(0x0074d2f0, mine) !== 0) l = c.A(0x0074d2f0, mine);
      else l = c.X(X, 0x60);
      wd(0x2c, l);
      const con = mine !== 0 && c.X(X, 0xe4, mine) !== 0 ? c.X(X, 0xe4, mine) : 0;
      r.ebx = con;
      wd(0x30, 0);
      wd(0x50, c.X(X, 0x1cc, 1));
      if (con !== 0) {
        h('7d18');
        c.under([DATE], () => c.A(0x00547b90, con, u32(T + 0x78)));
        m.w32(u32(E - 4), 0);
        c.A(DAYS, r.eax, DATE);
        c.A(0x004c4610, con, u32(T + 0x70));
        m.w32(u32(E - 4), 1);
        const n = i32(c.A(DAYS, DATE, r.eax));
        m.w32(u32(E - 4), NONE);
        wd(0x70, DATE_VT);
        if (n > 0x5dc) h('7d7b');
        if (n < 0) h('7d89');   // untested
        wd(0x30, Math.max(0, Math.min(n, 0x5dc)));
      }
      r.ebx = K;
      if (c.A(0x00753030, K) !== 0) wd(0x40, c.A(0x00753030, K));
      if (m.u32(u32(K + 0xb4)) !== 0) wd(0x48, m.u32(u32(K + 0xb4)));
      const place = t => (m.u32(u32(t + 0x34)) !== 0 ? m.u32(u32(t + 0x34)) : m.u32(u32(t + 0x30)));
      if (team !== 0 && place(team) !== 0) wd(0x3c, place(team));
      if (mine !== 0 && place(mine) !== 0) wd(0x38, place(mine));
      if (d(0x34) !== 0) m.w8(u32(T + 0x13), m.u8(u32(d(0x34) + 0xa4)));
      let g1;
      if (l !== 0) { r.eax = l; g1 = m.u8(u32(l + 0xa4)); }   // (vf 0xc sets ax only)
      else {
        h('7e28');                                                      // untested
        if (c.X(X, 0x60) !== 0) m.w8(u32(T + 0x12), m.u8(u32(c.X(X, 0x60) + 0xa4)));
        g1 = b(0x12);
      }
      r.ebx = lo(r.ebx, g1);
      wd(0x28, c.X(o, 0xc));
      if ((m.u8(u32(X + 0x10)) & 1) && c.A(0x00722050, X) === 0) { h('7e82'); return u32(-10001); }
      if (c.x(X, 0x154) !== 0) { h('7eb4'); return u32(-10002); }   // untested
      if (c.a(0x007225c0, null, c.X(X, 0x88)) !== 0 && c.X(X, 0x84) !== 0 && his !== K) { h('7f14'); return u32(-10003); }
      if (mine !== 0 && i32(c.X(X, 0x1cc, 1)) < 0x96 && his !== K) { h('7f5c'); return u32(-10004); }

      // a factor of one of his bytes: from 1 up above 14, down below 6
      const factor = (slot, at0) => {
        let x = k64(0x00ab62b8);
        if (i8(c.X(X, slot)) > 0xe) {
          h(hx(slot) + ':high');
          wd(0x18, i8(c.X(X, slot)) - 0xe);
          x = i(0x18) * k64(0x00adb5f0) + x;
        } else if (i8(c.X(X, slot)) < 6) {
          h(hx(slot) + ':low');
          wd(0x18, 6 - i8(c.X(X, slot)));
          x = x - i(0x18) * k64(0x00adb640);
        }
        w64(m, u32(T + at0), x);
        return x;
      };
      const x60 = factor(0x16c, 0x60), x68 = factor(0x164, 0x68);

      const base = i16(r.ebp) + 0x1388;
      r.edi = u32(base);
      wd(0x18, base);
      wd(0x14, base);
      const g2 = b(0x13);
      if (g1 !== g2) {
        const n = i8(g1) - i8(g2);
        h('grade:' + n);
        if (n === 2) { add(i16(base)); good(1); }
        else if (n === 1) add(cut(base * k64(0x00ab6d28), 0x0069811b));
        else if (n === -1) add(-cut(base * k64(0x00adb570), 0x00698138));
        else if (n === -2) { add(-cut(base * k64(0x00ab6d30), 0x00698157)); bad(2); }
      } else if (!(i8(g1) > 1 && his === 0)) {
        if (i8(g1) > 1 && m.u32(u32(m.u32(u32(K + 0x9c)) + 0x88)) !== m.u32(u32(m.u32(u32(his + 0x9c)) + 0x88))) {
          h('81ab');   // untested
          add(-cut(base * k64(0x00beda10), 0x006981ba));
        }
        if (his !== 0) {
          h('81d1');
          r.ebp = K;
          const a = i8(c.A(0x00754400, K) + 2);
          r.edi = his;
          r.ebx = lo(r.ebx, a);
          const z = i8(c.A(0x00754400, his) + 2);
          add(Math.imul(i8(a - z), 0x3e8));
          const one = k => { const v = i16(c.A(0x00754570, k)); return v; };
          // is the club within the two shares of his club's standing
          const near = () => {
            let v = one(K);
            wd(0x4c, v);
            w64(m, u32(T + 0x78), v);
            wd(0x4c, one(his));
            if (!(i(0x4c) * k64(0x00ae87d8) < v)) return false;
            v = one(K);
            wd(0x4c, v);
            w64(m, u32(T + 0x78), v);
            wd(0x4c, one(his));
            return i(0x4c) * k64(0x00ae8850) > v;
          };
          if (a === 0 && z > 2) {
            r.ebx = B;
            if (B !== 0) { h('8234'); if (near()) { h('82ae'); bad(4); } }   // untested
          } else if (z === 0 && a > 2) {
            r.ebx = G;
            if (G !== 0) { h('82da'); if (near()) { h('834c'); good(2); } }   // untested
          }
        }
      }

      r.ebx = team;
      r.ebp = mine;
      r.edi = d(0x14);
      wd(0x4c, r.edi);
      // the club's place in another nation than his (00790be0)
      const club = c.A(0x0074d2e0, team);
      if (club !== 0 && c.A(0x0074d2f0, team) !== 0 && c.X(X, 0x60) !== 0 && (mine === 0 || c.A(0x0074d2f0, mine) !== 0)) {
        r.ebp = c.X(X, 0x60);
        let other = c.A(0x0074d2f0, team) !== r.ebp;
        if (other && mine !== 0) {
          r.ebp = c.A(0x0074d2f0, team);
          other = c.A(0x0074d2f0, mine) !== r.ebp;
        }
        if (other) {
          h(mine !== 0 ? '83ef' : '848c');
          c.under([u32(T + 0x14), 0x800], () => c.A(0x0074d2e0, team));
          c.A(0x00790be0, o, r.eax, u32(T + 0x14), 0x800);
          const v = i(0x4c);
          r.edi = u32(v - i(0x14));
          wd(0x4c, r.edi);
          if (v * k64(0x00ae5260) < i32(r.edi)) {
            h('842d');
            wd(0x4c, m.i16(u32(team + 0x48)));
            if (v > i(0x4c) * k64(0x00af0f60)) bad(0x4000);
          }
        }
      }

      r.edi = who;
      r.ebp = K;
      const share = (n, k, ra) => { wd(0x4c, n); return cut(n * k64(k) * i(0x18), ra); };
      const LIKE = 0x00bfde30, LESS_ = 0x00bfe290;
      let n = i8(c.A(0x00752d70, K, who));
      if (n !== 0) { h('850f'); add(share(n, LIKE, 0x00698529)); }   // untested
      n = i8(c.A(0x00752dd0, K, who));
      if (n !== 0) { h('8542'); add(-share(n, LESS_, 0x0069855c)); }   // untested
      const byte = (slot, k) => { const v = i8(c.X(X, slot, k)); r.ebx = lo(r.ebx, v); return v; };
      n = byte(0x1b0, K);
      if (n !== 0) { h('857e'); add(share(n, LIKE, 0x00698598)); if (n === 0x64) good(4); }
      n = byte(0x1ac, K);
      if (n !== 0) { h('85d3'); add(-share(n, LESS_, 0x006985ed)); if (n === 0x64) bad(0x200); }
      r.ebp = his;
      n = byte(0x1b0, his);
      if (n !== 0 && K !== his) { h('8638'); add(-share(n, LESS_, 0x00698652)); if (n === 0x64) bad(0x400); }
      n = byte(0x1ac, his);
      if (n !== 0 && K !== his) { h('8699'); add(share(n, LIKE, 0x006986b3)); if (n === 0x64) good(8); }   // untested
      r.edi = G;

      if (c.x(X, 0x138) !== 0 && c.A(0x00722050, X) !== 0 && !(m.u8(u32(X + 0x10)) & 1)) {
        h('8724');
        const ct = r.edi = c.X(vb(m, c.A(0x00722050, X), 4), 0xe4, mine);
        if (ct !== 0 && c.a(0x00722520, null, c.X(ct, 0x18)) !== 0 && c.a(0x00722520, null, kind) === 0) {
          h('877d');
          r.ebx = X;
          const a = c.under([0, 0], () => c.X(ct, 0x20));
          const k = c.under([0, a, 0, 0], () => c.X(X, 0x98));
          c.under([k, 0, a, 0, 0], () => c.A(0x00722050, X));
          const now = c.A(0x0068b4b0, r.eax, k, 0, a, 0, 0);
          r.edi = now;
          r.ebx = K;
          const e = c.under([0, 0], () => { c.under([K], () => c.A(0x00722050, X)); return c.A(0x00769960, r.eax, K); });
          c.under([K, 0, e, 0, 0], () => c.A(0x00722050, X));
          add(i32(c.A(0x0068b4b0, r.eax, K, 0, e, 0, 0) - now));
        }
        r.edi = lo16(r.edi, c.X(c.A(0x00722050, X), 0x10));
        r.edi = u32(r.edi - c.X(o, 0xc));
        const v = c.X(o, 0xc);
        if (i16(r.edi) > 0) { h('8829'); wd(0x28, (v & 0xffff) + div(i16(r.edi), 2)); } else { h('8843'); wd(0x28, v); }   // 8843 untested
        r.edi = G;
      }

      const by164 = v => (i16(v) > 0 ? (wd(0x58, i16(v)), i(0x58) * x68) : null);
      // his byte 0x60 parts of a day's change, by the factor when it is more
      const more = (v, ra) => { const x = by164(v); return x === null ? i16(v) : cut(x, ra); };
      // the grade of a nation's or division's place
      const flat = (a, u, w) => {                                       // 006989cc / 00698da1: two bytes of offers
        const part = (byt, up, yes, no_, ras) => {
          if (byt > 1) return;
          wd(u, cut(i(0x18) * k64(0x00bee850), ras[0]));
          const x = i(u);
          add(up ? cut(x * x60, ras[1]) : -cut(x / x60, ras[1]));
          if (byt === 1) bad(yes); else good(no_);
        };
        part(a1, (a1 === 1) === w, 1, 0x200, a1 === 1 ? a[0] : a[1]);
        part(a2, (a2 === 1) === w, 0x2000, 0x400, a2 === 1 ? a[2] : a[3]);
      };
      const boss = () => c.a(0x007225c0, null, c.X(vb(m, c.A(0x00722010, X), 4), 0x9c)) !== 0;
      let rest = true;
      if (mine === 0) {
        h('885f');
        rest = false;
        r.edi = c.A(DAYS, DATE, c.X(X, 0xa0));
        if (i16(r.edi) < 0x96) {
          if (m.i16(u32(team + 0x48)) < 0xcb2) {
            h('8893');   // untested
            if (i16(r.edi) >= 0x32 && c.x(X, 0x68) > 0xf) { h('88ae'); r.edi = 0x32; }   // untested
            else if (i16(r.edi) >= 0x4b && c.x(X, 0x68) !== 0) { h('88d0'); r.edi = 0x4b; }   // untested
          }
          if (i16(r.edi) > 0x64) { h('88e2'); good(0x10); }   // untested
          add(i16(4 * r.edi));
        }
        if (c.A(0x00722050, X) !== 0 && i16(c.X(c.A(0x00722050, X), 0xc)) < 0xea6 && c.x(vb(m, c.A(0x00722050, X), 4), 0x68) === 0) {
          h('8950');
          add(0xbb8);
        } else { h('8965'); add(m.i16(u32(team + 0x48)) < 0x1482 ? 0x2ee : 0x5dc); }
        r.ebx = B;
      } else if (mine === team) {
        h('899a');
        rest = false;
        if (boss()) {
          flat([[0x006989e6, 0x006989fa], [0x00698a2b, 0x00698a3f], [0x00698a80, 0x00698a94], [0x00698ad6, 0x00698aea]], 0x4c, true);
          r.ebp = B;
        }
        r.ebx = B;
        add(0x7d0);
      } else {
        const y = i(0x50), z = i(0x30);
        if (y < 0x190) { h('8b21'); r.edi = u32(0x2710 - div(Math.imul(y, y), 16)); }
        else if (z < 0x190) { h('8b41'); r.edi = u32(0x9c4 - div(Math.imul(z, z), 64)); }
        else { h('8b56'); r.edi = d(0x58); }
        const e = i32(r.edi);
        add(-div(Math.imul(div(i8(c.X(X, 0x16c)), 2) + 0xa, e), 0x14));
        r.edi = d(0x14);
        // 0074ecc0 of the two teams, each way: rivals?
        const rival = (t, u, who2, ra) => {
          if (c.a(0x0074ecc0, t, u) === 0) return;
          h('rival:' + hx(ra));
          r.edi = u32(ftolAt(R, T, ra, i(0x18) * k64(0x00ae87d8)));
          if ((i8(c.X(X, 0x16c)) < 6 || i8(c.X(X, 0x164)) > 0xe) && c.x(X, 0x1b0, who2) === 0) {
            h('quarter:' + hx(ra));
            r.edi = u32(div(i16(r.edi), 4));
          }
          r.edi = u32(i16(r.edi));
          wd(0x58, r.edi);
          against(i(0x58), 0x58, 0x800);
          add(-i32(r.edi));
        };
        rival(mine, team, K, 0x00698bbe);
        r.ebx = B;
        rival(team, mine, his, 0x00698cba);
        if (boss()) {
          flat([[0x00698dbb, 0x00698dcf], [0x00698dff, 0x00698e13], [0x00698e54, 0x00698e68], [0x00698e94, 0x00698ea8]], 0x58, false);
        }
        r.edi = G;
        if (c.x(X, 0x9c) === (kind & 0xff)) {
          h('8ee9');
          const u = m.i16(u32(mine + 0x48)), v = m.i16(u32(team + 0x48));
          const diff = i16(v - u);
          if (diff > 0) { r.ebp = u32(u + 0x4e2); if (v > u + 0x4e2 && u < 0x1f40) { h('8f1b'); good(0x100); } }
          else { r.ebp = u32(v + 0x4e2); if (u > v + 0x4e2 && v < 0x1f40) { h('8f3e'); bad(0x10); } }   // untested
          add(diff);
        } else if (c.a(0x007225c0, null, c.X(X, 0x9c)) !== 0
          && (c.a(0x00722620, null, kind) !== 0 || c.a(0x00722650, null, kind) !== 0 || c.a(0x00722640, null, kind) !== 0)) {
          h('9037');   // untested
          return u32(-10005);
        }
        const p1 = d(0x38), p2 = d(0x3c);
        if (p1 !== 0 && p2 !== 0 && p1 !== p2) {
          h('8f72');
          const q = i8(m.u8(u32(p2 + 0x60)) - m.u8(u32(p1 + 0x60)));
          r.ebx = lo(r.ebx, q);
          const v = more(Math.imul(q, 0x1f4), 0x00698f9d);
          const same = d(0x2c) === d(0x34);
          if (q > 5) { h('8fa6'); good(same ? 0x80 : 0x40); }
          else if (q < -5) { h('9056'); bad(same ? 0x40 : 0x20); }   // untested
          r.ebx = B;
          add(v);
        }
        if (c.a(0x007225c0, null, kind) !== 0) {
          const e1 = m.u32(u32(team + 0x88)), e2 = m.u32(u32(mine + 0x88));
          const top = e0 => m.i8(u32(e0 + 0x60));
          if (e1 !== 0 && e2 !== 0) { h('90c6'); add(more(Math.imul(i8(top(e1) - top(e2)), 0x64), 0x006990ed)); }   // untested
          else if (e1 !== 0) { h('90fc'); const v = more(Math.imul(top(e1), 0x64), 0x0069911d); good(0x20); add(v); }   // untested
          else if (e2 !== 0) { h('913d'); const v = more(Math.imul(top(e2), 0x64), 0x0069915e); bad(0x80); add(-v); }   // untested
        }
      }
      if (!rest) h('9171');

      // 00699175: the work itself (0067a040), his age
      let work = i8(kind);
      if (c.A(0x00722050, X) !== 0) work |= 1;
      c.under([work], () => c.X(X, 0x9c));
      const fit = i8(c.A(0x0067a040, d(0x5c), r.eax, work));
      if (fit === -10) { h('91ba'); return u32(-10007); }
      add(i16(Math.imul(mine === 0 ? fit + 1 : fit, 0x7d0)));
      r.ebp = d(0x14);
      const age = () => i8(c.X(X, 0x28, 0));
      if (age() > 0x3c) { h('9209'); add(-i16(Math.imul(i8(age() - 0x3c), 0x12c))); }
      else if (age() < 0x28) { h('924a'); add(i16(Math.imul(i8(0x28 - age()), 0x64))); }

      // somebody there he likes (vf 0x1a8) or not (0x1a4)
      const people = (z, k, ras) => {
        const Z = vb(m, z, 4);
        if (c.x(X, 0x1a8, Z) !== 0) { h('likes:' + hx(ras[0])); add(cut(i(0x18) * k64(k), ras[0])); }
        if (c.x(X, 0x1a4, vb(m, z, 4)) !== 0) { h('not:' + hx(ras[1])); add(-cut(i(0x18) * k64(k), ras[1])); }
      };
      // is `v` much of the score, the score being above the club's standing
      function against(v, at0, bit) {
        w64(m, u32(T + 0x50), i(0x14));
        wd(at0, v);
        const x = i(0x14);
        if (!(x * k64(0x00ae5260) < v)) return;
        wd(at0, i16(c.A(0x00754570, K)));
        if (i(at0) * k64(0x00af0f60) < x) { h('against:' + hx(bit)); bad(bit); }
      }
      const rep = i16(d(0x28));
      if (c.a(0x007225c0, null, kind) !== 0) {
        h('9287');   // untested
        const z = r.edi = d(0x48);
        if (z !== 0) people(z, 0x00ab6eb0, [0x006992bf, 0x006992fc]);
        const st = m.i16(u32(team + 0x48));
        wd(0x5c, st);
        r.esi = u32(ftolAt(R, T, 0x00699333, rep - st * k64(0x00adc648)));
        const v = i16(r.esi);
        r.edi = u32(v);
        against(v, 0x5c, 0x1000);
        if (v > 0) { h('9396'); add(-v); }   // untested
      } else {
        let z = 0, k = 0;
        if (c.a(0x00722600, null, kind) !== 0) {
          h('93b9');
          z = r.ebx = d(0x40);
          k = 0x00bee850;
          if (z !== 0) {
            r.edi = lo16(r.edi, c.X(z, 0xc));
            r.edi = u32(r.edi - c.X(o, 0xc));
            r.ebp = u32(i(0x14) - i16(r.edi));
            wd(0x14, r.ebp);
            people(z, k, [0x00699415, 0x00699452]);
          }
        } else if (c.a(0x00722620, null, kind) !== 0 || c.a(0x00722650, null, kind) !== 0 || c.a(0x00722640, null, kind) !== 0) {
          h('951c');
          z = r.edi = d(0x40);
          k = 0x00ab6eb0;
          if (z !== 0) people(z, k, [0x00699556, 0x00699593]);
        }
        if (k !== 0) {
          const v = i16(rep - m.u16(u32(team + 0x48)));
          r.esi = u32(v);
          against(v, 0x5c, 0x1000);
          add(-v);
        }
      }
      return u32(i(0x14) - 0x1388 - rep);
    } finally { done(); }
  });

  // 007722a0 / 007722e0 (thiscall on a contract's entry; a date to fill; ret
  // 4): the entry's date +0x44 and the days +0x4e / +0x4c after it
  function dateAfter(addr, off) {
    def(addr, 1, 'u32', (R, t, to) => {
      const m = R.m, E = R.sp;
      t = u32(t); to = u32(to);
      m.w32(u32(E - 4), 0);
      const x = C(R, E - 0xc, null, 0x009761a0, u32(t + 0x44), m.u16(u32(t + off)));
      m.w32(to, DATE_VT);
      m.w16(u32(to + 4), m.u16(u32(x + 4)));
      m.w16(u32(to + 6), m.u16(u32(x + 6)));
      return to;
    });
  }
  dateAfter(0x007722a0, 0x4e);
  dateAfter(0x007722e0, 0x4c);

  const api = { PORTS: P, SPEC, HIT, tail, shutOut };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMGameDaySlt = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
