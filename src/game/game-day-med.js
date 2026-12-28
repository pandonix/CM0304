// W2-MED: the daily parts of the MEDIA_MANAGER's time message and a club's
// financial standing, ported from cm0304.exe 4.1.5 by their disassembly
// (docs/game-day.md, W2-MED).
//
//   00628080  (thiscall on the manager) one day's part of the clubs: the
//             relationships of each club's team that run out (00620a00,
//             00620a80), then the next part (00624bd0)
//   005e73e0  (thiscall on a finance object) the club's financial standing,
//             al = 2 .. -2, from the balance less the loans to repay
//             (005e4200), the wages, the ground and the competition
//   0062bd30  (thiscall on the manager) one day's part of the persons: the
//             events each of them remembers
//
// Conventions as in game-day-ctr.js: a port is fn(R, ecx, ...stack
// arguments); E is its entry esp; callees are entered at the original's
// esp for the call (`at` / `vat`) with the callee-saved registers the
// original holds then (R.regs). Branches the recorded calls do not take
// are marked untested and listed in the docs section (h(...) labels: the
// block's address).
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

  // the branches taken (labels; read by src/test/game-day-med.test.js)
  const HIT = new Set();
  const h = k => { HIT.add(k); };

  const eaxIn = R => (R.regs && R.regs.eax !== undefined && R.regs.eax !== null ? u32(R.regs.eax) : 0);
  const regIn = (R, k) => (R.regs && R.regs[k] !== undefined && R.regs[k] !== null ? u32(R.regs[k]) : 0);

  // One port's calls: o.esp is where the original's stack pointer is before
  // the pushes; r the registers it holds; r.eax is kept up to date. A / X:
  // a call by address / by vtable slot.
  function caller(R, esp, r) {
    const o = { r, esp };
    o.A = (addr, ecx, ...a) => (r.eax = u32(C(R, o.esp - 4 - 4 * a.length, r, addr, ecx, ...a)));
    o.X = (obj, slot, ...a) => (r.eax = u32(V(R, o.esp - 4 - 4 * a.length, r, obj, slot, ...a)));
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

  const FREE = 0x00a3ff52, DATE = 0x00d54f98, RNG = 0x00eee510;
  const CLUBS = 0x00d54edc;                              // the database's club list

  // ---- 00628080: the clubs' relationships that run out ----------------------

  // 007530d0 (thiscall on a club record; an index, only its low byte
  // compared): the entry taken off the list +0x64 (vf 0x10(i, 1, 1)) when
  // it is not above the count byte +0x6c. (untested: no recorded entry runs out)
  def(0x007530d0, 1, 'u32', (R, t, i) => {
    const m = R.m;
    if (i8(i) > i8(m.u8(u32(t + 0x6c)))) { h('30e7'); return u32(i); }  // untested
    return u32(V(R, R.sp - 0x10, { eax: u32(i) }, u32(t + 0x64), 0x10, u32(i), 1, 1));
  });

  // 00620a00 / 00620a80 (thiscall on the manager; a team; ret 4): each
  // entry of the team's club record (+0x1c) of the kinds 0x5a .. 0x5d /
  // 0x60 a day older (its byte +2), taken off when that is 0. The entry
  // after one taken off is passed over until the next time. The index:
  // the low byte of the slot E-4, which holds the manager.
  function age(addr, is) {
    const id = (addr & 0xffff).toString(16);
    def(addr, 1, 'u32', (R, s, team) => {
      const m = R.m, E = R.sp;
      team = u32(team);
      m.w32(u32(E - 4), u32(s));
      saveReg(R, u32(E - 8), 'ebx');
      saveReg(R, u32(E - 0xc), 'esi');
      const rec = () => m.u32(u32(team + 0x1c));
      const r = regs(R, { esi: team, ebx: lo(regIn(R, 'ebx'), 0) });
      const c = caller(R, E - 0xc, r);
      let i = 0;
      m.w8(u32(E - 4), 0);
      if (i8(c.A(0x00535bd0, rec())) <= 0) { h(id + ':none'); return r.eax; }
      saveReg(R, u32(E - 0x10), 'edi');
      c.esp = E - 0x10;
      do {
        const k = r.edi = m.u32(u32(E - 4));
        const e = c.A(0x007530c0, rec(), k);
        if (is(m.u8(e))) {
          const n = m.u8(u32(e + 2));
          if (n !== 0) m.w8(u32(e + 2), n - 1);
          if (n <= 1) { h(id + (n ? ':out' : ':zero')); c.A(0x007530d0, rec(), k); } else h(id + ':older');
        }
        i = (i + 1) & 0xff;
        r.ebx = lo(r.ebx, i);
        m.w8(u32(E - 4), i);
        m.w32(u32(E - 0x14), addr + 0x57);                // its return address: a later story has a byte of it
        c.A(0x00535bd0, rec());
      } while (i8(i) < i8(r.eax));
      return r.eax;
    });
  }
  age(0x00620a00, k => k >= 0x5a && k <= 0x5d);
  age(0x00620a80, k => k === 0x60);

  // 00624bd0 / 00626e20 (thiscall on the manager; the list's length; ret
  // 4): the next part [lo, hi) of the list, a 73rd of it (a static, kept
  // on first use from the list's length) or what is left; from the start
  // again after the end. eax: the end before the length limits it.
  function nextPart(addr, guard, size, list, loAt, hiAt) {
    const id = (addr & 0xffff).toString(16);
    def(addr, 1, 'u32', (R, s, n) => {
      const m = R.m;
      saveReg(R, u32(R.sp - 4), 'esi');
      if ((m.u8(guard) & 1) === 0) {
        h(id + ':first');
        m.w32(guard, m.u32(guard) | 1);
        m.w32(size, div(m.i32(u32(m.u32(m.u32(list)) + 8)), 73));
      }
      const hi = m.i32(u32(s + hiAt));
      let eax = m.i32(size);
      if (hi === i32(n)) {
        h(id + ':again');
        m.w32(u32(s + loAt), 0);
        m.w32(u32(s + hiAt), eax);
        return u32(eax);
      }
      eax = i32(eax + hi);
      m.w32(u32(s + loAt), hi);
      if (eax > i32(n)) h(id + ':last');
      m.w32(u32(s + hiAt), eax <= i32(n) ? eax : n);
      return u32(eax);
    });
  }
  nextPart(0x00624bd0, 0x00d51a0c, 0x00d51a08, CLUBS, 0x10, 0x14);

  // 00628080 (thiscall on the manager): the clubs [+0x10, +0x14) of the
  // list; E-8 the list, E-4 its length on entry.
  def(0x00628080, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const list = m.u32(CLUBS);
    const n = m.u32(u32(m.u32(list) + 8));
    let i = m.i32(u32(s + 0x10));
    saveReg(R, u32(E - 0xc), 'ebx');
    saveReg(R, u32(E - 0x10), 'ebp');
    m.w32(u32(E - 8), list);
    m.w32(u32(E - 4), n);
    const r = regs(R, { ebx: s, ebp: u32(i), eax: list });
    const c = caller(R, E - 0x18, r);
    if (i < m.i32(u32(s + 0x14))) {
      saveReg(R, u32(E - 0x14), 'esi');
      saveReg(R, u32(E - 0x18), 'edi');
      const r0 = { esi: r.esi, edi: r.edi };
      do {
        const x = m.u32(list);
        r.ebp = u32(i);
        r.eax = list;
        if (i < m.i32(u32(x + 8))) {
          const club = r.edi = c.X(x, 0x24, i);
          const some = () => i8(m.u8(u32(club + 0x60))) > 0;
          if (club !== 0 && some()) {
            r.esi = u32(club + 0x58);
            // the first team, looked up again each time (0 when the count
            // is not above 0)
            const team = () => (some() ? c.X(u32(club + 0x58), 0x24, 0) : (r.eax = 0));
            if (c.X(r.esi, 0x24, 0) !== 0 && m.u32(u32(team() + 0x1c)) !== 0) {
              h('80fc');
              c.A(0x00620a00, s, team());
              c.A(0x00620a80, s, team());
            } else h('8138');
          } else h('80cc');
        } else h('80b5');                                               // untested
        i = i32(i + 1);
      } while (i < m.i32(u32(s + 0x14)));
      Object.assign(r, r0);
      r.ebp = u32(i);
    } else h('80a1');                                                   // untested
    c.esp = E - 0x10;
    m.w32(u32(E - 0x18), 0x00628152);                                   // the return address, left in the frame
    return c.A(0x00624bd0, s, n);
  });

  // ---- 005e73e0: a club's financial standing ---------------------------------

  // 005c9ec0 (thiscall on a local pointer list): its data freed, all cleared
  def(0x005c9ec0, 0, 'u32', (R, o) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    m.w32(o, 0x00bec2b0);
    const p = m.u32(u32(o + 4));
    if (p !== 0) {
      h('9ed3');
      C(R, E - 0x10, { esi: o, edi: 0 }, FREE, null, p);
      m.w32(u32(o + 4), 0);
    }
    m.w32(u32(o + 8), 0);
    m.w32(u32(o + 0xc), 0);
    m.w32(o, 0x00bec284);
    return 0;
  });

  // 005e4200 (thiscall on the finance registry object; a club, a list; ret
  // 8): the club's loans (records of the list +0x1c with the club at +0;
  // an end date at +0xc) put into the list; those that ended taken off
  def(0x005e4200, 2, 'u32', (R, t, club, out) => {
    const m = R.m, E = R.sp;
    t = u32(t); club = u32(club); out = u32(out);
    saveReg(R, u32(E - 4), 'ebp');
    saveReg(R, u32(E - 8), 'edi');
    const r = regs(R, { ebp: club, edi: t, esi: 0, ebx: out });
    if (club === 0) { h('4274'); return r.eax; }                        // untested
    const list = () => m.u32(u32(t + 0x1c));
    saveReg(R, u32(E - 0xc), 'esi');
    r.eax = m.u32(u32(list() + 8));
    if (i32(r.eax) <= 0) { h('4273'); return r.eax; }                   // untested
    saveReg(R, u32(E - 0x10), 'ebx');
    const c = caller(R, E - 0x10, r);
    for (let i = 0; i < m.i32(u32(list() + 8));) {
      r.esi = i;
      const e = c.X(list(), 0x24, i);
      if (e !== 0 && m.u32(e) === club) {
        const y = m.u16(u32(e + 0x12)), y0 = m.u16(DATE + 6);
        if (y < y0 || (y === y0 && m.i16(u32(e + 0x10)) < m.i16(DATE + 4))) {
          h('4252');
          c.X(list(), 0x10, i, 1, 1);
          continue;
        }
        h('4261');
        c.X(out, 4, e);
      }
      i++;
    }
    return r.eax;
  });

  // the high dword of a signed product with a constant (imul)
  const mulhi = (a, k) => Number(BigInt.asIntN(32, (BigInt(a | 0) * BigInt(k | 0)) >> 32n));
  const sgn = v => i32(v + (v >>> 31));

  // 005e73e0 (vf, thiscall on a finance object): the frame has the
  // exception record, the object at E-0x28, the balance less what is to
  // repay at E-0x2c, two squares at E-0x24 and E-0x20 and the loans' list
  // at E-0x1c .. E-0x10
  def(0x005e73e0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    const done = seh(R, E, 0x00a62b38);
    try {
      saveReg(R, u32(E - 0x30), 'ebx');
      saveReg(R, u32(E - 0x34), 'esi');
      m.w32(u32(E - 0x28), t);
      const club = () => m.u32(u32(t + 8));
      const bal = () => m.i32(u32(t + 4));
      if (club() === 0) {                                               // untested
        h('7409');
        const b = bal();
        return lo(b, b > 0x010b0760 ? 2 : b > 0x00a037a0 ? 1 : b > i32(0xffd9da60) ? 0 : b > i32(0xffb3b4c0) ? 0xff : 0xfe);
      }
      saveReg(R, u32(E - 0x38), 'ebp');
      saveReg(R, u32(E - 0x3c), 'edi');
      const r = regs(R, { ebx: t, esi: 0 });
      const c = caller(R, E - 0x3c, r);
      const reg = r.ebp = c.A(0x009824d0, null, m.u8(0x00d0d313));
      const NET = u32(E - 0x2c), LIST = u32(E - 0x1c);
      m.w32(NET, bal());
      m.w32(u32(LIST + 4), 0);
      m.w32(u32(LIST + 8), 0);
      m.w32(LIST, 0x00bec2b0);
      m.w32(u32(LIST + 0xc), 0);
      m.w32(u32(E - 4), 0);

      // the club's word 00754570 (1000 at least), and the competition's
      // part of it (a 20th without one)
      let x = 1000;
      if (i16(c.A(0x00754570, club())) > 1000) { h('74b6'); x = i16(c.A(0x00754570, club())); }
      r.edi = u32(x);
      let part = div(x, 20), comp = 0;
      r.esi = u32(part);
      const has = () => i8(m.u8(u32(club() + 0x60))) > 0;
      const first = () => (has() ? c.X(u32(club() + 0x58), 0x24, 0) : (r.eax = 0));
      if (has() && first() !== 0) {
        const team = first();
        comp = m.u32(u32(team + 0x34));
        if (comp === 0) { h('75dc'); comp = m.u32(u32(team + 0x30)); }
        if (comp !== 0) part = div(Math.imul(m.i16(u32(comp + 0x60)), x), 18);
        else h('753d');                                                 // untested
      } else h('75e4');                                                 // untested
      const sq = Math.imul(x, x), sq2 = Math.imul(part, part);
      m.w32(u32(E - 0x24), sq);
      m.w32(u32(E - 0x20), sq2);
      r.ebx = comp;
      r.esi = u32(part);

      if (reg !== 0) {
        c.A(0x005e4200, reg, club(), LIST);
        r.ebp = 0;
        // each loan: what its months left cost, at most half of it
        for (let k = 0; k < m.i32(u32(LIST + 8)); k++) {
          r.ebp = k;
          const o = r.edi = c.X(LIST, 0x24, k);
          const months = div(c.A(0x00975ee0, u32(o + 0xc), DATE), 30);
          const y = div(months, 12);
          const top = y > 0x3c ? y : 0x3c;
          h(top < months ? '75d0' : '75eb');
          let cost = r.esi = Math.imul(m.i32(u32(o + 8)), top < months ? top : months);
          if (comp !== 0 && i8(c.X(comp, 0x60)) > 0) {
            const q = 6 - i8(c.X(comp, 0x60));
            h('7602:' + (q < 2 ? 'low' : q > 5 ? 'high' : q));
            cost = i32(cost + div(m.i32(u32(o + 4)), q < 2 ? 2 : q > 5 ? 5 : q));
          } else h('7631');
          const half = div(m.i32(u32(o + 4)), 2);
          if (half < cost) { h('763d'); cost = half; }
          r.esi = u32(cost);
          m.w32(NET, m.i32(NET) - cost);
          r.ebp = k + 1;
        }
        r.ebx = t;
        const cap = m.i32(u32(t + 0x6c)), wages = m.i32(u32(t + 0x74));
        x = m.i32(NET);
        if (cap !== 0 && wages > cap) { h('766e'); x = i32(x + Math.imul(cap - wages, 0x68)); }
      } else {                                                          // untested
        h('7677');
        r.ebx = t;
        x = m.i32(NET);
      }
      let net = x;
      r.edi = u32(net);

      // the crowd, or the ground when that is smaller, over 20000
      const crowd = m.i32(u32(club() + 0xa8));
      r.esi = u32(crowd);
      if (c.A(0x00755a80, club()) !== 0) {
        let v = crowd;
        if (!(crowd < m.i32(u32(c.A(0x00755a80, club()) + 0x28)))) {
          h('76a2');
          v = m.i32(u32(c.A(0x00755a80, club()) + 0x28));
        }
        if (v > 20000) {
          h('76b4');
          const big = m.u8(u32(club() + 0xa3)) === 1;
          if (big) h('76c7');
          net = i32(net + Math.imul(v - 20000, big ? 0x96 : 0x4b));
          r.edi = u32(net);
        }
      } else h('76d4');                                                 // untested

      // one competition: by the team's place in it
      const compOf = tm => m.u32(u32(tm + 0x88));
      if (has() && first() !== 0 && compOf(first()) !== 0 && (c.X(compOf(first()), 0x1c, 1) & 0xff) !== 0
          && c.X(compOf(first()), 8) === 0x0013db92) {
        h('7774');
        const team = r.esi = first();
        const place = i8(c.A(0x007b5390, compOf(first()), team));
        net = i32(net + div(sq, div(place, 2) + 0xa));                  // (a divisor of 0: not possible below 20 places)
        r.edi = u32(net);
      }
      r.esi = u32(sq);

      const out = v => {
        c.A(0x005c9ec0, LIST);
        return u32(v & 0xff);
      };
      if (net > 0x017d7840 || (net > 0x004c4b40 && net > div(sq, 2))) {
        h('7904');
        // the list's destructor in line: the same writes, the free first
        const p = m.u32(u32(LIST + 4));
        m.w32(LIST, 0x00bec2b0);
        if (p !== 0) { c.r.esi = 0; c.A(FREE, null, p); m.w32(u32(LIST + 4), 0); }
        m.w32(u32(LIST + 8), 0);
        m.w32(u32(LIST + 0xc), 0);
        m.w32(LIST, 0x00bec284);
        return 2;
      }
      if (net > 0x00bebc20 || (net > 0x0003d090 && net > div(sq, 6))) { h('78e6'); return out(1); }
      const b = bal();
      if (net > i32(0xfff85ee0) || net > sgn(mulhi(sq, 0xc71c71c7) >> 2) || b > sgn(mulhi(sq2, 0x99999999) >> 2)) {
        h('78c8');
        return out(0);
      }
      if (net > i32(0xffd9da60) || net > sgn(mulhi(sq, 0xc71c71c7) >> 1) || b > -div(sq, 4)) { h('78aa'); return out(-1); }
      h('7890');
      return out(-2);
    } finally {
      done();
    }
  });

  // ---- 0062bd30: the events the persons remember --------------------------------

  // 00760a90 (thiscall on an event list): its data freed, all cleared
  // (untested)
  def(0x00760a90, 0, 'u32', (R, o) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    saveReg(R, u32(E - 4), 'esi');
    const p = m.u32(u32(o + 4));
    m.w32(o, 0x00c124e4);
    let eax = p;
    if (p !== 0) {
      eax = u32(C(R, E - 0xc, { esi: o, eax: p }, FREE, null, p));
      m.w32(u32(o + 4), 0);
    } else h('0ab1');                                                   // untested
    m.w8(u32(o + 8), 0);
    return eax;
  });

  // 007616d0 (thiscall on a player; an index, its low byte compared; ret
  // 4): the event taken off his list +0x80; the list itself deleted with
  // its last one
  def(0x007616d0, 1, 'u32', (R, t, i) => {
    const m = R.m, E = R.sp;
    t = u32(t); i = u32(i);
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const x = m.u32(u32(t + 0x80));
    const r = regs(R, { edi: t, esi: x });
    if (x === 0) { h('16dc'); return r.eax; }                           // untested
    const n = m.u8(u32(x + 8));
    r.eax = lo(r.eax, n);
    if (i8(i) > i8(n)) { h('16e7'); return r.eax; }                     // untested
    const c = caller(R, E - 8, r);
    if (n === 1) {
      h('16ed');
      c.A(0x00760a90, x);
      c.A(0x009740b0, null, x);
      m.w32(u32(t + 0x80), 0);
      return r.eax;
    }
    h('170c');
    return c.X(x, 0x10, i, 1, 1);
  });

  // the virtual base of a player (+4 the table; its second entry)
  const base = (m, p) => u32(p + 4 + m.u32(u32(m.u32(u32(p + 4)) + 4)));

  // 006204c0 .. 00620af0 (thiscall on the manager; a player; ret 4): each
  // of his events (vf 0xa8 the count, 0xa4 one) of a kind some days older
  // (its byte +2); taken off (007616d0) when none are left. The one after
  // an event taken off is passed over. The index: the low byte of the
  // slot E-4, which holds the manager.
  function fade(addr, is, step, opt) {
    const id = (addr & 0xffff).toString(16);
    const { signed, plain } = opt || {};
    def(addr, 1, 'u32', (R, s, p) => {
      const m = R.m, E = R.sp;
      p = u32(p);
      m.w32(u32(E - 4), u32(s));
      saveReg(R, u32(E - 8), 'ebx');
      saveReg(R, u32(E - 0xc), 'esi');
      const r = regs(R, { esi: p, ebx: lo(regIn(R, 'ebx'), 0) });
      const c = caller(R, E - 0xc, r);
      let i = 0;
      m.w8(u32(E - 4), 0);
      if (i8(c.X(base(m, p), 0xa8)) <= 0) { h(id + ':none'); return r.eax; }
      saveReg(R, u32(E - 0x10), 'ebp');
      saveReg(R, u32(E - 0x14), 'edi');
      c.esp = E - 0x14;
      do {
        const k = r.ebp = m.u32(u32(E - 4));
        const e = c.X(base(m, p), 0xa4, k);
        if (is(m.u8(e))) {
          const n = i8(m.u8(u32(e + 2)));
          let gone = signed ? n <= 0 : n === 0;
          if (gone) h(id + ':zero');
          else {
            const v = i8(n - step);
            m.w8(u32(e + 2), v);
            gone = step === 1 ? v === 0 : v <= 0;
            h(id + (gone ? ':out' : ':older'));
          }
          if (gone) {
            r.edi = base(m, p);
            if (!plain) r.edi = c.A(0x007ce5c0, r.edi);
            c.A(0x00722030, r.edi);
            c.esp = E - 0x18;                                           // the index pushed first
            c.A(0x00722030, r.edi);
            c.esp = E - 0x14;
            c.A(0x007616d0, r.eax, k);
          }
        }
        i = (i + 1) & 0xff;
        r.ebx = lo(r.ebx, i);
        m.w8(u32(E - 4), i);
        c.X(base(m, p), 0xa8);
      } while (i8(i) < i8(r.eax));
      return r.eax;
    });
  }
  fade(0x006204c0, k => k === 0x55, 1, { signed: true });
  fade(0x00620940, k => k === 0x56, 1);
  fade(0x00620af0, k => k >= 0x40 && k <= 0x42, 1, { plain: true });
  fade(0x00620580, k => k === 0x57, 1);
  fade(0x00620640, k => k === 0x58, 1);
  fade(0x00620880, k => k === 0x50, 4);
  fade(0x00620700, k => k === 0x51, 5);
  fade(0x006207c0, k => k === 0x52, 4);

  // 006203e0 (thiscall on the manager; a player, the address of an event's
  // index; ret 8): al = 1 while he has an event 0x24 with days left (one
  // fewer now). One without is taken off, and the index moved down when
  // that event was before it; al = 0.
  def(0x006203e0, 2, 'u32', (R, s, p, at0) => {
    const m = R.m, E = R.sp;
    p = u32(p); at0 = u32(at0);
    m.w32(u32(E - 4), u32(s));
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    const r = regs(R, { esi: p, ebx: lo(regIn(R, 'ebx'), 0) });
    const c = caller(R, E - 0x10, r);
    let i = 0;
    m.w8(u32(E - 4), 0);
    if (i8(c.X(base(m, p), 0xa8)) <= 0) return lo(r.eax, 0);
    for (;;) {
      const k = r.edi = m.u32(u32(E - 4));
      const e = c.X(base(m, p), 0xa4, k);
      if (m.u8(e) === 0x24) {
        const n = m.u8(u32(e + 2));
        if (n !== 0) m.w8(u32(e + 2), n - 1);
        if (n > 1) { h('046f'); return lo(r.eax, 1); }
        h(n ? '0463' : '0478');
        r.esi = c.A(0x007ce5c0, base(m, p));
        c.A(0x00722030, r.esi);
        c.esp = E - 0x14;                                               // the index pushed first
        c.A(0x00722030, r.esi);
        c.esp = E - 0x10;
        c.A(0x007616d0, r.eax, k);
        const v = m.u8(at0);
        if (i8(i) < i8(v)) { h('04a9'); m.w8(at0, v - 1); }
        return lo(r.eax, 0);
      }
      i = (i + 1) & 0xff;
      r.ebx = lo(r.ebx, i);
      m.w8(u32(E - 4), i);
      if (!(i8(i) < i8(c.X(base(m, p), 0xa8)))) return lo(r.eax, 0);
    }
  });

  const PEOPLE = 0x00d54efc;                             // the database's list of persons
  nextPart(0x00626e20, 0x00d51a14, 0x00d51a10, PEOPLE, 8, 0xc);

  // the handler of each kind of event (thiscall on the manager; the
  // person's record, the event's two dwords, its index; ret 0x10). `near`:
  // 006203e0 decides first, and may move the index.
  const KINDS = new Map([
    [0x21, [0x00625150]], [0x1f, [0x0062a230]], [0x1e, [0x00625370]], [0x26, [0x0062a520]],
    [0x27, [0x00629650]], [0x28, [0x00629cf0]], [0x29, [0x0061fd50, 1]], [0x2d, [0x0061fe00]],
    [0x2e, [0x0061fe80, 1]], [0x2c, [0x00622070, 1]], [0x2a, [0x0061ffc0]], [0x2b, [0x00620040]],
  ]);

  // 0062bd30 (thiscall on the manager): the persons [+8, +0xc) of the
  // list. E-4 the event's second dword, E-0xc the list's length, E-0x10
  // the list, E-0x14 the person's index, E-0x18 the player, E-0x1c the
  // event's index (a byte; the rest is left as it was).
  def(0x0062bd30, 0, 'u32', (R, s) => {
    const m = R.m, E = R.sp;
    s = u32(s);
    const list = m.u32(PEOPLE);
    const n = m.u32(u32(m.u32(list) + 8));
    saveReg(R, u32(E - 0x20), 'ebp');
    saveReg(R, u32(E - 0x24), 'esi');
    m.w32(u32(E - 0x10), list);
    m.w32(u32(E - 0xc), n);
    const r = regs(R, { ebp: list, esi: s });
    const c = caller(R, E - 0x24, r);
    const o = c.A(0x009824d0, null, m.u8(0x00d0d309));
    if (o === 0) { h('bd60'); return c.A(0x00981500, null, 0, 0x00bf66d0, 0); }   // untested
    if ((c.A(0x006e02b0, o) & 0xff) === 0) { h('c066'); return r.eax; }           // untested
    saveReg(R, u32(E - 0x28), 'ebx');
    let i = m.i32(u32(s + 8));
    r.ebx = u32(i);
    m.w32(u32(E - 0x14), i);
    const edi0 = r.edi;
    if (i < m.i32(u32(s + 0xc))) {
      saveReg(R, u32(E - 0x2c), 'edi');
      c.esp = E - 0x2c;
      const IX = u32(E - 0x1c);
      do {
        const x = m.u32(list);
        const who = r.edi = i < m.i32(u32(x + 8)) ? c.X(x, 0x24, i) : 0;
        if (c.A(0x00722030, who) !== 0) {
          const p = r.ebp = c.A(0x00722030, who);
          m.w32(u32(E - 0x18), p);
          if (c.A(0x00982790, RNG, 0xc350) === 0) {
            h('bddb');
            if (c.X(who, 0x90) !== 0) c.X(who, 0x90);
          }
          let k = (c.X(base(m, p), 0xa8) - 1) & 0xff;
          r.ebx = lo(r.ebx, k);
          m.w8(IX, k);
          c.X(base(m, p), 0xa8);
          while ((r.eax & 0xff) !== 0) {
            k = m.u8(IX);
            r.ebx = lo(r.ebx, k);
            if (i8(k) <= -1) break;
            const ix = r.ebx = m.u32(IX);
            const e = c.X(base(m, p), 0xa4, ix);
            const e0 = r.ebp = m.u32(e), e1 = m.u32(u32(e + 4));
            m.w32(u32(E - 4), e1);
            const to = KINDS.get(e0 & 0xff);
            if (to) {
              h('kind' + (e0 & 0xff).toString(16));
              if (!to[1]) c.A(to[0], s, who, e0, e1, ix);
              else if ((c.A(0x006203e0, s, p, IX) & 0xff) === 0) {
                h('near' + (e0 & 0xff).toString(16));
                c.A(to[0], s, who, e0, m.u32(u32(E - 4)), m.u32(IX));
              }
            }
            m.w8(IX, m.u8(IX) - 1);
            c.X(base(m, p), 0xa8);
            r.ebp = p;
          }
          r.ebp = p;
          for (const f of [0x006204c0, 0x00620940, 0x00620af0, 0x00620580, 0x00620640, 0x00620880, 0x00620700, 0x006207c0]) c.A(f, s, p);
          r.ebp = list;
        } else h('c048');
        i = i32(i + 1);
        r.ebx = u32(i);
        m.w32(u32(E - 0x14), i);
      } while (i < m.i32(u32(s + 0xc)));
      r.edi = edi0;
    } else h('c059');                                                   // untested
    c.esp = E - 0x28;
    return c.A(0x00626e20, s, n);
  });

  // ---- the event 0x29: a transfer to be told ------------------------------------

  // the player of a person (00722030) taken twice, then the event at
  // index i off his list (007616d0; the index pushed before the second)
  function drop(c, who, i) {
    c.A(0x00722030, who);
    c.esp -= 4;
    c.A(0x00722030, who);
    c.esp += 4;
    return c.A(0x007616d0, c.r.eax, i);
  }

  // 0061fd50 (thiscall on the manager; a person, the event's two dwords,
  // its index; ret 0x10): the event taken off; its byte 1 is 4: a contract
  // of another club than his own goes on to 006a1f90 (byte 2: 1) or
  // 006955f0 (2, with byte 3)
  def(0x0061fd50, 4, 'u32', (R, s, who, e0, con, ix) => {
    const m = R.m, E = R.sp;
    who = u32(who); con = u32(con);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    const r = regs(R, {});
    const c = caller(R, E - 8, r);
    const reg = r.ebx = c.A(0x009824d0, null, m.u8(0x00d0d310));
    r.esi = who;
    if (m.u8(u32(E + 9)) !== 4) { h('fd72'); return drop(c, who, ix); }   // untested
    saveReg(R, u32(E - 0xc), 'edi');
    c.esp = E - 0xc;
    drop(c, who, ix);
    r.edi = con;
    if (con === 0 || reg === 0) { h('fdac'); return r.eax; }            // untested
    const own = c.A(0x00723c90, who);
    if (own !== 0 && m.u32(u32(own + 0x1c)) === m.u32(u32(con + 0x1c))) { h('fdc5'); return r.eax; }  // untested
    const k = m.u8(u32(E + 0xa));
    if (k === 1) { h('fdcf'); return c.A(0x006a1f90, reg, who, con, 0, 0); }
    if (k === 2) { h('fde6'); return c.A(0x006955f0, reg, who, con, m.u32(u32(E + 0xb))); }
    h('fdf4');                                                          // untested
    return lo(r.eax, k);
  });

  // 004ee2f0 (thiscall on a local list with a word count): its data freed,
  // all cleared
  def(0x004ee2f0, 0, 'u32', (R, o) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    m.w32(o, 0x00af5db4);
    const p = m.u32(u32(o + 4));
    if (p !== 0) {
      h('e303');
      C(R, E - 0x10, { esi: o, edi: 0 }, FREE, null, p);
      m.w32(u32(o + 4), 0);
    } else h('e30f');
    m.w16(u32(o + 8), 0);
    m.w16(u32(o + 0xc), 0);
    m.w32(o, 0x00ab5f78);
    return 0;
  });

  // 0068ecb0 (thiscall on a local byte list): the same
  def(0x0068ecb0, 0, 'u32', (R, o) => {
    const m = R.m, E = R.sp;
    o = u32(o);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'esi');
    m.w32(o, 0x00bfde4c);
    const p = m.u32(u32(o + 4));
    if (p !== 0) {                                                      // untested
      h('ecc3');
      C(R, E - 0x10, { esi: o, ebx: 0 }, FREE, null, p);
      m.w32(u32(o + 4), 0);
    }
    m.w8(u32(o + 8), 0);
    m.w8(u32(o + 0xc), 0);
    m.w32(o, 0x00af2ab8);
    return 0;
  });

  // 0068f150 (thiscall on the shortlist object; a person, a contract, a
  // team, a flag byte; ret 0x10): of the first teams of the clubs that want
  // the player (0067b6f0) the one with the most at +0x48, neither the
  // contract nor the team given; with the flag only of the contract's own
  // nation or club (0074d2f0). 0 when his 0075fcc0(0) is 1 or less. S = E-0x48.
  def(0x0068f150, 4, 'u32', (R, s, who, con, team, flag) => {
    const m = R.m, E = R.sp, S = u32(E - 0x48);
    s = u32(s); who = u32(who); con = u32(con); team = u32(team);
    const done = seh(R, E, 0x00a6b370);
    try {
      saveReg(R, u32(E - 0x3c), 'ebx');
      saveReg(R, u32(E - 0x40), 'ebp');
      saveReg(R, u32(E - 0x44), 'edi');
      const r = regs(R, { ebx: 0, edi: who, ebp: s });
      m.w32(u32(S + 0x14), s);
      if (who === 0 || team === 0) { h('f306'); return 0; }             // untested
      const c = caller(R, E - 0x44, r);
      m.w32(u32(S + 0x10), 0);
      m.w32(u32(S + 0x18), 0);
      if (c.A(0x00722030, who) === 0) { h('f306:cast'); return 0; }     // untested
      saveReg(R, S, 'esi');
      c.esp = S;
      const p = r.esi = c.A(0x00722030, who);
      if (i16(c.A(0x0075fcc0, p, 0)) <= 1) { h('f2ef'); return 0; }
      const L = u32(S + 0x1c), B2 = u32(S + 0x2c), K = u32(S + 0x4c);
      m.w32(u32(L + 4), 0);
      m.w16(u32(L + 8), 0);
      m.w32(L, 0x00af5db4);
      m.w16(u32(L + 0xc), 0);
      m.w32(u32(S + 0x44), 0);
      m.w32(u32(B2 + 4), 0);
      m.w8(u32(B2 + 8), 0);
      m.w32(B2, 0x00bfde4c);
      m.w8(u32(B2 + 0xc), 0);
      m.w8(u32(S + 0x44), 1);
      c.A(0x0067b6f0, s, p, L, 1);
      m.w32(K, 0);
      if (m.i16(u32(L + 8)) > 0) {
        do {
          const club = r.esi = c.X(L, 0x24, m.u32(K));
          if (club === 0) h('f224');                                    // untested
          else if (c.A(0x0067b570, s, club, who, 0) === 0) { h('f238'); c.A(0x0067b830, s, who, club); }  // untested
          else if (i8(m.u8(u32(club + 0x60))) > 0) {
            const t = r.esi = c.X(u32(club + 0x58), 0x24, 0);
            if (t !== 0 && t !== con && t !== team) {
              let take = true;
              if ((flag & 0xff) !== 0 && con !== 0 && c.A(0x0074d2f0, con) !== 0 && c.A(0x0074d2f0, t) !== 0) {
                r.ebp = c.A(0x0074d2f0, t);
                take = c.A(0x0074d2f0, con) === r.ebp;
                r.ebp = s;
                h('f284');
              }
              const v = m.i16(u32(t + 0x48));
              if (!take) h('f29c');
              else if (v > m.i32(u32(S + 0x10))) {
                h('f2a8');
                m.w32(u32(S + 0x18), t);
                m.w32(u32(S + 0x10), v);
              }
            } else h('f2b0');
          } else h('f246');                                             // untested
          m.w32(K, m.u32(K) + 1);
        } while (m.i16(K) < m.i16(u32(L + 8)));
      } else h('f207');                                                 // untested
      c.A(0x0068ecb0, B2);
      c.A(0x004ee2f0, L);
      return m.u32(u32(S + 0x18));
    } finally {
      done();
    }
  });

  // 00761e90 (thiscall on a player; an event of two dwords; ret 4): put
  // into his list (00761720(0), made on first use), unless it needs a
  // subject (byte 1) and has none (+4)
  def(0x00761e90, 1, 'u32', (R, t, e) => {
    const m = R.m, E = R.sp;
    t = u32(t); e = u32(e);
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const r = regs(R, { esi: t, edi: e });
    const c = caller(R, E - 8, r);
    if (m.u8(u32(e + 1)) !== 0 && m.u32(u32(e + 4)) === 0) { h('1ea4'); return 0; }   // untested
    if (c.A(0x00761720, t, 1) !== 0) c.A(0x00761720, t, 0);
    if (c.A(0x00761720, t, 1) === 0) { h('1ec7'); return 0; }           // untested
    const x = c.A(0x00761720, t, 0);
    h('1ed2');
    return c.X(x, 4, m.u32(e), m.u32(u32(e + 4)));
  });

  // 00621f90 (thiscall on the news manager's memory; a person, a contract,
  // a kind, two bytes; ret 0x14): the event { kind, 4, byte, byte, contract }
  // remembered (00761e90). A 0x28 for a contract with bit 3 of its +0x26
  // is not; a 0x27 of most sorts brings a 0x55 for 0x1e days.
  def(0x00621f90, 5, 'u32', (R, s, who, con, kind, b2, b3) => {
    const m = R.m, E = R.sp;
    s = u32(s); who = u32(who); con = u32(con); kind &= 0xff;
    saveReg(R, u32(E - 0x14), 'ebx');
    saveReg(R, u32(E - 0x18), 'ebp');
    saveReg(R, u32(E - 0x1c), 'esi');
    saveReg(R, u32(E - 0x20), 'edi');
    const r = regs(R, { ebp: s, esi: who, edi: con, ebx: lo(regIn(R, 'ebx'), kind) });
    const c = caller(R, E - 0x20, r);
    const put = (at0, k, a, x, y, z) => {
      m.w8(u32(at0 + 3), y);
      m.w8(at0, k);
      m.w8(u32(at0 + 2), x);
      m.w32(u32(at0 + 4), z);
      m.w8(u32(at0 + 1), a);
    };
    const add = at0 => {
      c.esp = E - 0x24;                                                 // its address pushed first
      c.A(0x00722030, who);
      c.esp = E - 0x20;
      return c.A(0x00761e90, r.eax, at0);
    };
    put(u32(E - 0x10), kind, 4, b2, b3, con);
    c.A(0x00722030, who);
    if (kind === 0x28) {                                                // untested
      h('1fce');
      const x = c.X(who, 0xe4, con);
      if (x !== 0 && (m.u8(u32(x + 0x26)) & 8) !== 0) { h('205a:28'); return r.eax; }
    }
    add(u32(E - 0x10));
    if (kind === 0x27) {                                                // untested
      h('2000');
      const y = b2 & 0xff;
      if (y !== 0x1a && y !== 0x1b && y !== 0x1d && y !== 0x1f && y !== 0x24) {
        c.esp = E - 0x24;
        const p = c.A(0x00722030, who);
        c.esp = E - 0x20;
        if ((c.A(0x00620bb0, s, p, 0x27) & 0xff) === 0) {
          h('202d');
          put(u32(E - 8), 0x55, 0, 0x1e, 0, 0);
          add(u32(E - 8));
        }
      }
    }
    return r.eax;
  });

  // 0075f4e0 (thiscall on the clubs-interested part of a player's
  // contract object): each entry of the list +0x68 told (0075a350) from
  // the last to the first, then the list emptied (vf 0x18(1, 1))
  def(0x0075f4e0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    let i = (m.u16(u32(t + 0x70)) - 1) & 0xffff;
    const r = regs(R, { esi: i, edi: t, ebx: regIn(R, 'ebx') });
    const L = u32(t + 0x68);
    const c = caller(R, E - 8, r);
    if (i16(i) > -1) {
      h('f4f2');
      saveReg(R, u32(E - 0xc), 'ebx');
      const b0 = r.ebx;
      r.ebx = L;
      c.esp = E - 0xc;
      do {
        r.esi = u32(i);
        const x = c.X(L, 0x24, r.esi);
        c.A(0x0075a350, x, base(m, t));
        i = i32(i - 1);
      } while (i16(i) > -1);
      r.esi = u32(i);
      r.ebx = b0;
      c.esp = E - 8;
    } else h('f518');
    return c.X(L, 0x18, 1, 1);
  });

  // 006a1f30 (thiscall on the shortlist object; a player; ret 4): the
  // clubs interested in him told and forgotten (0075f4e0); his shortlist
  // entry (006a1840) when he has a club (vf 0x98)
  def(0x006a1f30, 1, 'u32', (R, s, p) => {
    const m = R.m, E = R.sp;
    p = u32(p);
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const r = regs(R, { esi: p, edi: u32(s) });
    const c = caller(R, E - 8, r);
    c.A(0x0075f4e0, u32(p + 4 + m.u32(u32(m.u32(u32(p + 4)) + 8))));
    if (c.X(base(m, p), 0x98) === 0) { h('1f84'); return 0; }           // untested
    const x = c.X(base(m, p), 0x98);
    return c.A(0x006a1840, u32(s), m.u32(u32(x + 8)), -1, 0x12, -1);
  });

  // 006a1f90 (thiscall on the shortlist object; a person, the contract of
  // the club after him, two bytes; ret 0x10): how far the interest has gone
  // (a status byte, B+0x11), the news of it (0056df90 with what follows)
  // and the events 0x24 and 0x29 the player remembers. al: 0, or the
  // status when only asked (the first byte). B = E-0x130 is esp in the
  // body; the message object at B+0x4c.
  def(0x006a1f90, 4, 'u32', (R, s, who, con) => {
    const m = R.m, E = R.sp, S = u32(E - 0x130);
    s = u32(s); who = u32(who); con = u32(con);
    const done = seh(R, E, 0x00a6b696);
    const b = n => u32(S + n);
    try {
      saveReg(R, u32(E - 0x124), 'esi');
      saveReg(R, u32(E - 0x128), 'edi');
      m.w32(b(0x20), s);
      if (who === 0 && con === 0) { h('1fc7'); return 0; }              // untested
      saveReg(R, u32(E - 0x12c), 'ebx');
      saveReg(R, S, 'ebp');
      const r = regs(R, { esi: who, edi: con });
      const c = caller(R, S, r);
      const MSG = b(0x4c);
      const news = r.ebx = c.A(0x009824d0, null, m.u8(0x00d0d30e));
      m.w32(b(0x18), news);
      c.esp = S - 4;                                                    // (the first key still pushed)
      const reg = r.ebp = c.A(0x009824d0, null, m.u8(0x00d0d314));
      c.esp = S;
      c.A(0x00621780, MSG);
      m.w32(b(0x12c), 0);
      for (const n of [0x34, 0x38, 0x30, 0x2c, 0x28]) m.w32(b(n), 0);
      m.w8(b(0x17), 0);
      const out = l => { h(l); return lo(r.eax, 0); };
      if (news === 0 || reg === 0) return out('2022');                  // untested

      const club = x => c.A(0x0074d2e0, x);
      const top = o => c.A(0x007ce5c0, base(m, o));
      // the person at the club's +0xb4, and its manager (00753030); each
      // looked up again before it is used
      const holder = x => {
        if (club(x) === 0) return 0;
        if (m.u32(u32(club(x) + 0xb4)) === 0) return 0;
        const y = () => m.u32(u32(club(x) + 0xb4));
        return top(y()) === 0 ? 0 : top(y());
      };
      const boss = x => {
        if (club(x) === 0) return 0;
        const y = () => c.A(0x00753030, club(x));
        if (y() === 0) return 0;
        return top(y()) === 0 ? 0 : top(y());
      };
      let v = holder(con);
      if (v !== 0) m.w32(b(0x38), v);
      v = boss(con);
      if (v !== 0) { h('20e7'); m.w32(b(0x34), v); }
      if (who === 0) return out('20ed');                                // untested
      if (c.X(who, 0x90) === 0) return out('20ff');                     // untested
      const own = r.ebp = c.A(0x00723c90, who);
      if (own === 0) return out('2110');                                // untested
      v = holder(own);
      if (v !== 0) { h('216e'); m.w32(b(0x30), v); }
      v = boss(own);
      if (v === 0) return out('2191');
      const mgr = r.ebx = v;
      m.w32(b(0x1c), mgr);
      if (i32(c.X(who, 0x1cc, 0)) < 0xa) return out('21f6');            // untested
      m.w8(b(0x10), 0);
      let star = 0;
      if (i8(c.X(base(m, c.A(0x007220b0, mgr)), 0x164)) >= 0xf) {
        if (i16(c.X(c.A(0x007220b0, mgr), 0xc)) >= 0x1f40) { h('2232'); star = 1; m.w8(b(0x10), 1); } else h('2230');
      } else h('221c');                                                 // untested
      if (con !== 0 && m.u32(u32(own + 0x1c)) === m.u32(u32(con + 0x1c))) return out('2241');  // untested
      // looked up and not used
      if (c.X(who, 0x60) !== 0) c.X(who, 0x60);
      if (c.A(0x0074d2f0, con) !== 0) c.A(0x0074d2f0, con);
      if (c.A(0x0074d2f0, own) !== 0) c.A(0x0074d2f0, own);
      if (club(own) !== 0 && club(con) !== 0 && m.u32(u32(club(own) + 0xd0)) !== 0 && m.u32(u32(club(con) + 0xd0)) !== 0) {
        club(own);
        club(con);
      }

      r.ebx = s;
      const near = c.A(0x0068ef20, s, who, con, 1);
      m.w32(b(0x24), near);
      if (near !== 0) { h('22da'); m.w32(b(0x2c), c.A(0x0068f150, s, who, con, near, 1)); }
      const player = () => c.A(0x00722050, who);
      if (player() !== 0) {
        c.esp = S - 4;                                                  // the 1 pushed first
        const p = player();
        c.esp = S;
        m.w32(b(0x28), c.A(0x0076aa90, p, 1));
        if (c.X(base(m, player()), 0xe4, own) !== 0) {
          h('2327');
          const x = c.X(base(m, player()), 0xe4, own);
          m.w8(b(0x17), c.X(x, 0x20));
        }
      }
      if (m.u32(u32(own + 0x20)) !== 0) return out('2351');             // untested
      const ask = m.u8(u32(E + 0xc)), given = m.u8(u32(E + 0x10));
      if ((c.A(0x0074ecf0, own, 1) & 0xff) !== 0 && ask === 0 && given === 0) return out('2378');  // untested

      let st;
      if (con !== 0 && player() !== 0 && club(con) !== 0 && given === 0) {
        m.w8(b(0x16), 0);
        m.w8(b(0x15), 0);
        c.esp = S - 8;                                                  // the person and the 0 pushed first
        const t = club(own);
        c.esp = S;
        const x = c.A(0x0067b570, s, t, who, 0);
        let none = 0, still = 0;
        if (x === 0) { none = 1; m.w8(b(0x16), 1); } else {
          const y = m.i32(u32(x + 0x1c));
          if (y === m.i32(u32(x + 0x14)) && y > -1) { still = 1; m.w8(b(0x15), 1); }
        }
        const k = m.u8(b(0x17));
        // vf 0x28(0) 0x17 or more: 0x40 / 0x41, else 0x60 / 0x61
        const age = n => (i8(c.X(who, 0x28, 0)) >= 0x17 ? n : n + 0x20);
        if (none) {
          if (k === 0) { r.eax = lo(r.eax, 1); return out('23fc'); }    // untested
          st = k === 5 ? 0x62 : k === 2 || k === 3 ? 0x40 : age(star ? 0x40 : 0x41);
        } else if (k === 0) st = age(star ? 0x40 : 0x41);
        else if (still) st = k === 5 ? 0x62 : k >= 1 && k <= 3 ? 0x11 : age(0x40);
        else st = k === 5 ? 0x60 : k === 2 || k === 3 ? 0x40 : age(0x41);
        h((none ? '23f8:' : still ? '245f:' : '2493:') + k + (k === 0 || none ? '/' + star : ''));
      } else {                                                          // untested
        if (given === 0) return out('24ff');
        h('2505');
        st = given;
      }
      m.w8(b(0x11), st);
      r.ebx = lo(s, st);
      if (ask !== 0) { h('251e'); return lo(r.eax, st); }               // untested

      const at0 = n => m.u32(b(n));
      c.A(0x0056df90, MSG, con, at0(0x34), at0(0x38), own, at0(0x1c), at0(0x30), who, 0, at0(0x11), at0(0x24), at0(0x2c), at0(0x28),
        0, 0, 0, 0, 0, 0);
      c.A(0x0064fd50, news, MSG, con, 0);
      c.A(0x0064fd50, news, MSG, own, 0);
      c.A(0x0064fed0, news, MSG, who, -1);
      for (const x of [con, own]) {
        if (x === 0 || m.u32(u32(x + 0x30)) === 0) { h('25a6'); continue; }   // untested
        c.A(0x006501d0, news, MSG, m.u32(u32(x + 0x30)), -1);
        const y = m.u32(u32(x + 0x34));
        if (y !== 0) h('25be');                                         // untested
        c.A(0x006501d0, news, MSG, y !== 0 ? y : m.u32(u32(x + 0x30)), -1);
      }
      const media = r.ebp = c.A(0x009824d0, null, m.u8(0x00d0d315));
      c.esp = S - 4;
      m.w32(b(0x24), c.A(0x009824d0, null, m.u8(0x00d0d319)));
      c.esp = S;
      if (media !== 0 && con !== 0) {
        c.esp = S - 4;                                                  // the 0 pushed first
        m.w32(u32(S - 4), 0);
        const d = c.A(0x00982790, RNG, 3);
        c.esp = S;
        c.A(0x00621f90, media, who, con, 0x24, lo(d, d + 1), 0);
        c.A(0x00621f90, media, who, con, 0x29, 2, at0(0x11));
      }
      if (player() === 0) return out('266a');                           // untested
      if (c.A(0x00723c90, base(m, player())) === 0) return out('2688'); // untested
      const p1 = r.ebp = player();
      const p2 = r.edi = player();
      m.w32(b(0x1c), m.u32(base(m, p2)));
      const at1 = c.A(0x00723c90, base(m, p1));
      const deal = r.edi = c.X(base(m, p2), 0xe4, at1);
      r.ebp = 0;
      if (deal === 0) return out('26d8');                               // untested
      if (st === 0x41 || st === 0x61) {                                 // untested
        h('2715');
        // f() with these pushed first (the last argument first)
        const under = (args, f) => {
          args.forEach((v, i) => m.w32(u32(S - 4 * (args.length - i)), v));
          c.esp = u32(S - 4 * args.length);
          const v = f();
          c.esp = S;
          return v;
        };
        c.A(0x00644050, m.u32(b(0x24)), under([deal], player), deal);
        c.A(0x00763e70, deal, 5);
        const v = c.X(player(), 0x1c);
        c.A(0x007852e0, under([v], player), v);
        c.A(0x00691f00, s, under([0, 0xffffffff, 0xffffffff, 0], player), 0, 0xffffffff, 0xffffffff, 0);
        // the clubs that had asked for the player ask again soon
        const L = b(0x3c);
        m.w32(b(0x40), 0); m.w16(b(0x44), 0); m.w32(L, 0x00af5db4); m.w16(b(0x48), 0);
        r.ebx = s;
        const him = under([L, 1], () => { m.w8(u32(E - 4), 1); return c.A(0x00722030, who); });
        c.A(0x0067b6f0, s, him, L, 1);
        for (let i = 0; i < m.i16(b(0x44)); r.ebp = u32(++i)) {
          const x = c.X(L, 0x24, i);
          if (x === 0 || m.u32(u32(x + 0xd0)) === 0) continue;
          const y = r.edi = c.A(0x0067b570, s, x, who, 0);
          if (y !== 0 && m.i16(u32(y + 0x10)) >= 5) { h('27d4'); m.w16(u32(y + 0x10), c.A(0x00982790, RNG, 3) + 1); }
        }
        c.A(0x004ee2f0, L);
        return lo(r.eax, 0);
      }
      if (st === 0x11 || st === 0x62) {
        h('26f6');
        c.A(0x00763e70, deal, 0x10);
        c.A(0x006a1f30, s, player());
      } else h('26f0');
      return lo(r.eax, 0);
    } finally {
      done();
    }
  });

  // ---- 0056df90 and what it needs: the news of a transfer ------------------------

  const DB = 0x00d54ec8, PAPERS = 0x00d54eec;
  // a place the recorded steps do not reach: a stop at its address
  function no(a) {
    throw new Error('0x' + (a >>> 0).toString(16).padStart(8, '0') + ' not ported (not reached by the recorded steps)');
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
  function w32f(m, a, x) {
    dv.setFloat32(0, x, true);
    m.w32(u32(a), dv.getUint32(0, true));
  }
  // _ftol (00a40030): toward zero, the low dword of the 64-bit integer
  function ftol(x) {
    if (!Number.isFinite(x) || Math.abs(x) >= 9223372036854775808) return 0;
    const t = Math.trunc(x);
    if (Math.abs(t) < 2147483648) return t | 0;
    return Number(BigInt.asIntN(32, BigInt(t)));
  }

  // 0076d490 / 0076d4d0 / 0076d660 (vf 0xe8 .. on a player's part): its vf
  // 0x18 of a number
  for (const [a, n] of [[0x0076d490, 0x38], [0x0076d4d0, 0x1e], [0x0076d660, 0x15]]) {
    def(a, 0, 'u32', (R, t) => u32(V(R, R.sp - 8, {}, u32(t), 0x18, n)));
  }
  // 0076dc70 (a virtual base's thunk): the same, 0x40, of the object
  // 0xa4 before
  def(0x0076dc70, 0, 'u32', (R, t) => u32(V(R, R.sp - 8, {}, u32(t - R.m.i32(u32(t - 4)) - 0xa4), 0x18, 0x40)));

  // 00974520 (thiscall on a stream; a 64-bit number; ret 8): its eight
  // bytes (vf 0x20); the other byte order unless +4 is 1
  def(0x00974520, 2, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    m.w32(u32(E - 4), u32(t));
    if (m.u32(u32(t + 4)) !== 1) no(0x0097452e);
    return u32(V(R, E - 0x10, {}, u32(t), 0x20, u32(E + 4), 8));
  });

  // 0042f090 (thiscall on a set of 64 marks; a stream; ret 4): written
  def(0x0042f090, 1, 'u32', (R, t, st) => {
    const r = u32(C(R, R.sp - 0xc, {}, 0x00974520, u32(st), R.m.u32(u32(t + 8)), R.m.u32(u32(t + 0xc))));
    return lo(r, (r & 0xff) !== 0 ? 1 : 0);
  });

  // 0040e1a0 / 00414530 (thiscall on the database, not read; a record, a
  // stream; ret 8): its index +8 (a dword / a word) and its vf 8; -1
  // without one. al: written.
  for (const [addr, w] of [[0x0040e1a0, 0x00974440], [0x00414530, 0x00974410]]) {
    const id = (addr & 0xffff).toString(16);
    def(addr, 2, 'u32', (R, _, o, st) => {
      const m = R.m, E = R.sp;
      o = u32(o); st = u32(st);
      saveReg(R, u32(E - 4), 'esi');
      saveReg(R, u32(E - 8), 'edi');
      const r = regs(R, { esi: o });
      const c = caller(R, E - 8, r);
      if (o === 0) {
        h(id + ':none');
        c.A(w, st, -1);
        return lo(r.eax, (r.eax & 0xff) !== 0 ? 1 : 0);
      }
      r.edi = st;
      if ((c.A(w, st, m.u32(u32(o + 8))) & 0xff) === 0) { h(id + ':full'); return lo(r.eax, 0); }   // untested
      const k = c.X(o, 8);
      if ((c.A(0x00974440, st, k) & 0xff) === 0) { h(id + ':full2'); return r.eax; }   // untested
      return lo(r.eax, 1);
    });
  }

  // 00732030 (thiscall on the record list; a record, a stream; ret 8): its
  // index +8 (-1: none), its state byte +0x63 (-1 for 0), the list's byte
  // +0xac and its number +4
  def(0x00732030, 2, 'u32', (R, t, o, st) => {
    const m = R.m, E = R.sp;
    t = u32(t); o = u32(o); st = u32(st);
    saveReg(R, u32(E - 4), 'ebp');
    saveReg(R, u32(E - 8), 'esi');
    saveReg(R, u32(E - 0xc), 'edi');
    const r = regs(R, { ebp: t, esi: o, edi: st });
    const c = caller(R, E - 0xc, r);
    const ok = () => (r.eax & 0xff) !== 0;
    c.A(0x00974410, st, o !== 0 ? m.u32(u32(o + 8)) : -1);
    if (!ok()) { h('2055'); return r.eax; }                             // untested
    if (o === 0) { h('205f'); return lo(r.eax, 1); }
    let b = m.u8(u32(o + 0x63));
    saveReg(R, u32(E - 0x10), 'ebx');
    c.esp = E - 0x10;
    if (b === 0) b = 0xff; else h('2074');                              // untested
    r.ebx = lo(regIn(R, 'ebx'), b);
    m.w8(u32(E + 4), b);
    c.A(0x00974400, st, m.u32(u32(E + 4)));
    if (!ok()) { h('2102'); return lo(r.eax, 0); }                      // untested
    c.A(0x00974400, st, m.u8(u32(t + 0xac)));
    if (!ok()) { h('2102'); return lo(r.eax, 0); }                      // untested
    if (m.u8(u32(t + 0xac)) === 0) { h('2126'); return lo(r.eax, 1); }
    if (i8(b) > 0) {
      h('20ac');
      c.A(0x00974440, st, m.u32(u32(o + 4)));
      if (ok()) c.A(0x00548270, 0x00d54ec8, m.u32(u32(o + 0x4c)), st);
      if (ok()) c.A(0x00457390, 0x00d54ec8, m.u32(u32(o + 0x48)), st);
      if (!ok()) return lo(r.eax, 0);                                   // untested
    }
    if (b === 4) {                                                      // untested
      c.X(u32(o + 0x18), 4, st);
      if (ok()) c.X(u32(o + 0x28), 4, st);
      return lo(r.eax, ok() ? 1 : 0);
    }
    if (b === 0xff) {
      c.A(0x00974440, st, m.u32(u32(o + 4)));
      if (!ok()) { h('211f'); return r.eax; }                           // untested
    }
    return lo(r.eax, 1);
  });

  // 00732130 (thiscall; a contract, a stream, a flag byte; ret 0xc): its
  // index +8, vf 8, byte +0x20, -1, 0x32 and its club (+0x1c, 0040e1a0)
  def(0x00732130, 3, 'u32', (R, _, o, st) => {
    const m = R.m, E = R.sp;
    o = u32(o); st = u32(st);
    saveReg(R, u32(E - 4), 'edi');
    const r = regs(R, { edi: o });
    const c = caller(R, E - 4, r);
    if (o === 0) {
      h('221f');
      return (c.A(0x00974440, st, -1) & 0xff) !== 0 ? lo(r.eax, 1) : r.eax;
    }
    saveReg(R, u32(E - 8), 'esi');
    r.esi = st;
    c.esp = E - 8;
    c.A(0x00974440, st, m.u32(u32(o + 8)));
    c.A(0x00974440, st, c.X(o, 8));
    c.A(0x00974400, st, m.u8(u32(o + 0x20)));
    if (m.u8(u32(E + 0xc)) !== 0) no(0x00732171);
    c.A(0x00974400, st, -1);
    if (m.u8(u32(o + 0x24)) !== 0) {
      h('21d4');
      c.A(0x00974400, st, m.u8(u32(o + 0x24)));
      r.edi = m.u32(u32(o + 0x1c));
      if (m.u8(u32(st + 8)) !== 0) {
        if (r.edi === 0) no(0x0073220d);
        h('21fb');
        r.edi = m.u32(u32(r.edi + 8));
        c.A(0x00974410, st, r.edi);
        return lo(r.eax, 1);
      }
      c.A(0x00414530, DB, r.edi, st);
      return lo(r.eax, 1);
    }
    c.A(0x00974400, st, 0x32);
    c.A(0x0040e1a0, DB, m.u32(u32(o + 0x1c)), st);
    return lo(r.eax, 1);
  });

  // 0079c580 (thiscall on a list with a count byte; a stream; ret 4): the
  // count, then each entry (vf 4, its dword +0xc)
  def(0x0079c580, 1, 'u32', (R, t, st) => {
    const m = R.m, E = R.sp;
    t = u32(t); st = u32(st);
    m.w32(u32(E - 4), t);
    saveReg(R, u32(E - 8), 'ebp');
    saveReg(R, u32(E - 0xc), 'edi');
    const r = regs(R, { ebp: st, edi: t });
    const c = caller(R, E - 0xc, r);
    m.w8(u32(E - 4), m.u8(u32(t + 8)));
    if ((c.A(0x00974400, st, m.u32(u32(E - 4))) & 0xff) === 0) { h('c5a0'); return r.eax; }   // untested
    saveReg(R, u32(E - 0x10), 'ebx');
    saveReg(R, u32(E - 0x14), 'esi');
    c.esp = E - 0x14;
    r.eax = lo(r.eax, m.u8(u32(t + 8)));
    m.w8(u32(E + 4), 0);
    for (let i = 0; i < i8(m.u8(u32(t + 8)));) {                        // untested
      h('c5b5');
      r.ebx = lo(regIn(R, 'ebx'), i);
      const x = r.esi = c.X(t, 0x24, m.u32(u32(E + 4)));
      if ((c.X(x, 4, st) & 0xff) === 0) return lo(r.eax, 0);
      if ((c.A(0x00974440, st, m.u32(u32(x + 0xc))) & 0xff) === 0) return lo(r.eax, 0);
      i = i8(i + 1);
      m.w8(u32(E + 4), i);
    }
    return lo(r.eax, 1);
  });

  // 0042f0d0 (thiscall on a set of 64 marks, +8 and +0xc; a person; ret
  // 4): what can be said of a player, whose marks are all in game-day-sm1.js
  def(0x0042f0d0, 1, 'u32', (R, t, who) => (node ? require('./game-day-sm1.js') : root.CMGameDaySm1).PORTS[0x0042f0d0](R, t, who));

  // 00754fe0 (thiscall on a club): the size of its place in its nation, al
  // = 1 (9000 or more) to 6, from its word (00752b10) against four limits
  // (by the nation's byte +0xa7 and the float +0x58 of its +0x88)
  def(0x00754fe0, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 8), 'ebx');
    saveReg(R, u32(E - 0xc), 'ebp');
    saveReg(R, u32(E - 0x10), 'esi');
    saveReg(R, u32(E - 0x14), 'edi');
    const F = u32(E - 4);
    let f = f32(m, 0x00beea68);
    const nat = m.u32(u32(t + 0x9c));
    m.w32(F, 0x3f800000);
    if (nat !== 0) {
      const q0 = i8(m.u8(u32(nat + 0xa7)));
      if (q0 !== 0) { h('5009'); w32f(m, F, q0 * f32(m, 0x00bfddf8)); }
      const q = m.u32(u32(nat + 0x88));
      if (q !== 0 && f32(m, q + 0x58) !== f32(m, 0x00adb660)) {
        h('503e');
        const x = f32(m, q + 0x58);
        f = x - (f64(m, 0x00ab62b8) - x);
      }
    }
    const top = ftol(f32(m, 0x00adb6dc) * f);
    f *= f32(m, F);
    const l3 = ftol(f32(m, 0x00c12398) * f), l4 = ftol(f32(m, 0x00c12394) * f), l5 = ftol(f * f32(m, 0x00c12390));
    const r = regs(R, { edi: u32(top), ebx: u32(l3), ebp: u32(l4), esi: t });
    const c = caller(R, E - 0x14, r);
    m.w32(F, l5);
    // the word of its first team or, without one, of its third (1500 else)
    const word = () => {
      let o = c.A(0x00752b10, t, 0);
      if (o === 0) { h('55a:none'); o = c.A(0x00752b10, t, 2); }        // untested
      if (o === 0) return (r.eax = 0x5dc);
      r.eax = u32((o & 0xffff0000) | m.u16(u32(o + 0x48)));
      return i16(r.eax);
    };
    const end = n => { h('5fe0:' + n); return lo(r.eax, n); };
    if (word() >= 0x2328) return end(1);                                // untested
    if (word() >= i16(top)) return end(2);
    if (word() >= i16(l3)) return end(3);                               // untested
    if (word() >= i16(l4)) return end(4);                               // untested
    return end(i16(c.A(0x00754570, t)) < m.i16(F) ? 6 : 5);             // untested
  });

  // 00628160 (thiscall on the news manager's memory; a contract, the kinds
  // wanted; ret 8): one of the papers and stations (the list 00d54eec) that
  // tell of the contract's club, at random; 0: none. S = E-0x40; the
  // chosen ones' list at S+0x28.
  def(0x00628160, 2, 'u32', (R, _, con, want) => {
    const m = R.m, E = R.sp, S = u32(E - 0x40);
    con = u32(con); want = u32(want);
    const done = seh(R, E, 0x00a687a8);
    try {
      saveReg(R, u32(E - 0x34), 'ebx');
      saveReg(R, u32(E - 0x38), 'ebp');
      saveReg(R, u32(E - 0x3c), 'esi');
      saveReg(R, S, 'edi');
      const list = m.u32(PAPERS);
      const n = m.i32(u32(m.u32(list) + 8));
      const s = k => u32(S + k);
      m.w32(s(0x20), list);
      m.w32(s(0x24), n);
      if (con === 0) { h('8263'); return 0; }                           // untested
      const r = regs(R, { ebx: 0, ebp: con, esi: list, edi: u32(n) });
      const c = caller(R, S, r);
      const L = s(0x28), PICK = s(0x1c);
      for (const k of [0x44, 0x10, 0x14, 0x1c]) m.w32(s(k), 0);
      m.w32(L, 0x00bf5e30);
      m.w32(u32(L + 4), 0);
      m.w32(u32(L + 8), 0);
      m.w32(s(0x3c), 0);
      const nat = c.A(0x0074d2f0, con) === 0 ? 0 : c.A(0x0074d2f0, con);
      m.w32(s(0x44), nat);
      const whole = m.u8(u32(con + 0x24)) === 1;                        // (a nation's team)
      let town = 0, area = 0;
      if (c.A(0x0074f9c0, con) !== 0 && !whole) { town = m.u32(u32(c.A(0x0074f9c0, con) + 0x20)); m.w32(s(0x10), town); }
      if (!whole && c.A(0x0074d2f0, con) !== 0) { area = m.u32(u32(c.A(0x0074d2f0, con) + 0x88)); m.w32(s(0x14), area); }
      if (nat === 0) no(0x0062821e);
      // his club's word against part of the nation's
      const big = k => {
        const a = m.i16(u32(con + 0x48)), y = m.i16(u32(nat + 0xbc));
        m.w32(s(0x48), y);
        return y * f64(m, k) < a;
      };
      r.ebx = want;
      for (let i = 0; i < n; i++) {
        m.w32(s(0x18), i);
        const x = m.u32(list);
        const it = r.esi = i < m.i32(u32(x + 8)) ? c.X(x, 0x24, i) : 0;
        if (it === 0) continue;
        const k = m.u8(u32(it + 0x2f)), id = m.u32(u32(it + 0x30));
        const same = o => { r.edi = id; return c.X(o, 8) === id; };
        let yes = false;
        if (k === 1) yes = !whole && same(con);
        else if (k === 2) yes = !whole && town !== 0 && same(town);
        else if (k === 4) yes = same(nat) && (big(0x00ae87d8) || whole);
        else if (k === 5) yes = !whole && area !== 0 && same(area) && big(0x00beda10);
        else if (k === 6) yes = !whole && big(0x00afbe08);
        if (!yes) continue;
        h('83ec:' + k);
        const kind = m.u8(u32(it + 0x2d));
        if ((kind === 6 && (want & 0x40) !== 0) || (kind === 1 && (want & 0x80) !== 0) || (kind === 7 && (want & 0x100) !== 0)) {
          h('8409:' + kind);
          c.A(0x00453180, L, it);
        }
      }
      if (n > 0) m.w32(s(0x18), n);
      r.ebx = 0;
      const found = m.u32(u32(L + 8));
      if (found !== 0) {
        h('8432');
        const v = c.A(0x00982790, RNG, found);
        m.w32(PICK, c.X(L, 0x24, v));
      } else h('844d');
      m.w32(L, 0x00bf5e30);
      const p = m.u32(u32(L + 4));
      if (p !== 0) c.A(FREE, null, p);
      return m.u32(PICK);
    } finally {
      done();
    }
  });

  // 006285f0 (thiscall on the news manager's memory; the ways wanted, a
  // contract, three addresses for what is found; ret 0x14): who tells the
  // news: al 5 for a paper or station (00628160, the last address), 8 or 9
  // without one (by the club's 00754fe0), 0: nobody
  def(0x006285f0, 5, 'u32', (R, s, way, con, at1, at2, at3) => {
    const m = R.m, E = R.sp;
    s = u32(s); way = u32(way); con = u32(con); at3 = u32(at3);
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const r = regs(R, { esi: s, edi: con });
    if (con === 0) { h('85fc'); return lo(r.eax, 0); }                  // untested
    saveReg(R, u32(E - 0xc), 'ebx');
    if (way === 0) { h('860c'); return lo(r.eax, 0); }                  // untested
    saveReg(R, u32(E - 0x10), 'ebp');
    r.ebx = way;
    const c = caller(R, E - 0x10, r);
    m.w8(u32(E + 8), 0);
    r.ebp = c.A(0x0074d2f0, con);
    if (r.ebp === 0) { h('87bb'); return 0; }                           // untested
    r.ebx = u32(at1);
    if ((way & 1) !== 0) no(0x00628634);
    if ((way & 2) !== 0) no(0x00628662);
    if ((way & 4) !== 0) no(0x0062868e);
    r.ebp = at3;
    const paper = w => {
      const x = c.A(0x00628160, s, con, w);
      m.w32(at3, x);
      return x !== 0;
    };
    if ((way & 8) !== 0 && paper(0)) { h('86b0'); return lo(r.eax, 5); }   // untested
    m.w32(u32(E + 8), way & 0x40);
    if ((way & 0x40) !== 0 && paper(0x40)) { h('86c1'); return lo(r.eax, 5); }
    m.w32(u32(E + 0xc), way & 0x80);
    if ((way & 0x80) !== 0 && paper(0x80)) { h('86f7'); return lo(r.eax, 5); }   // untested
    if ((way & 0x100) !== 0 && paper(0x100)) { h('8714'); return lo(r.eax, 5); }   // untested
    if ((way & 0x10) !== 0) no(0x0062872f);
    if ((way & 0x20) !== 0) no(0x0062875d);
    if ((way & 0xc0) !== 0 && c.A(0x0074d2e0, con) !== 0) {
      h('879f');
      const v = c.A(0x00754fe0, c.A(0x0074d2e0, con));
      return lo(v, i8(v) > 3 ? 9 : 8);
    }
    h('87bb');                                                          // untested
    return lo(r.eax, 0);
  });

  // 0056df90 (thiscall on the news of a transfer; the contract after him,
  // its boss and holder, his own contract, its boss and holder, the person,
  // one more person, a byte, two teams, a number, more of them; ret 0x48):
  // fills it in: the teams, nations, grounds, the person's position and
  // age, who tells it (006285f0) and what is said of him (0042f0d0)
  def(0x0056df90, 18, 'u32', (R, t, ...a) => {
    const m = R.m, E = R.sp, S = u32(E - 0x14);
    t = u32(t);
    a = a.map(u32);
    const con = a[0], own = a[3], who = a[6];
    const g = n => m.u32(u32(t + n)), put = (n, v) => m.w32(u32(t + n), v);
    saveReg(R, u32(E - 0x10), 'ebp');
    saveReg(R, S, 'esi');
    const r = regs(R, { ebp: con, esi: t });
    const c = caller(R, S, r);
    // the ground (0074f9c0) of a contract's club's first team
    const ground = x => {
      const club = m.u32(u32(x + 0x1c));
      return c.A(0x0074f9c0, i8(m.u8(u32(club + 0x60))) > 0 ? c.X(u32(club + 0x58), 0x24, 0) : 0);
    };
    const place = () => c.A(0x00547fb0, m.u32(0x00d54f20), 0x23e56);    // untested
    let v = 0;
    if (con !== 0) {
      put(0x24, con);
      if (c.A(0x0074d2f0, con) !== 0) put(0x5c, c.A(0x0074d2f0, g(0x24)));
      if (m.u32(u32(con + 0x30)) !== 0) put(0x9c, m.u32(u32(con + 0x30)));
      const x = m.u32(u32(con + 0x88));
      put(0x90, x !== 0 ? x : m.u32(u32(con + 0x90)));
      v = ground(g(0x24));
      put(0x50, v);
    }
    if (v === 0) { h('e005'); put(0x50, place()); }                     // untested
    if (a[1] !== 0) put(0x28, a[1]);
    if (a[2] !== 0) { h('e02b'); put(0x2c, a[2]); }                     // untested
    v = 0;
    if (own !== 0) {
      put(0x30, own);
      v = ground(own);
      put(0x54, v);
    }
    if (v === 0) { h('e05f'); put(0x54, place()); }                     // untested
    if (a[4] !== 0) put(0x34, a[4]);
    if (a[5] !== 0) put(0x38, a[5]);
    if (a[13] !== 0) { h('e090'); put(0xa0, a[13]); }                   // untested
    if (who !== 0) {
      put(0x3c, who);
      if (c.X(who, 0x60) !== 0) put(0x58, c.X(g(0x3c), 0x60));
      if (c.A(0x007220f0, g(0x3c)) !== 0 && c.X(c.A(0x007220f0, g(0x3c)), 0x80) !== 0) {
        const p = c.A(0x007220f0, g(0x3c));
        c.esp = S - 4;                                                  // the set's address pushed first
        m.w32(u32(S - 4), u32(S + 0xc));
        const abil = c.X(p, 0x80);
        c.esp = S;
        m.w16(u32(t + 0x64), m.u16(u32(c.A(0x0071e9d0, abil, u32(S + 0xc)) + 4)));
      } else h('e0fd');                                                 // untested
      m.w8(u32(t + 0x98), c.X(g(0x3c), 0x28, 0));
    }
    if (a[7] !== 0) { h('e115'); put(0x40, a[7]); }                     // untested
    if ((a[8] & 0xff) !== 0) m.w16(u32(t + 0x44), i8(a[8]));
    if (a[9] !== 0) { h('e130'); put(0x48, a[9]); }
    if (a[10] !== 0) { h('e13b'); put(0x4c, a[10]); }
    if (a[12] !== 0) { h('e146'); put(0x94, a[12]); }                   // untested
    put(0x68, a[11]);
    const fame = g(0x3c) !== 0 && i8(c.X(g(0x3c), 0x168)) > 0xe;
    h('e166:' + fame);
    m.w8(u32(t + 0xa9), fame ? 1 : 0);
    const media = c.A(0x009824d0, null, m.u8(0x00d0d315));
    m.w32(u32(S + 8), 0);
    m.w32(u32(S + 0x18), 0);
    m.w32(u32(E - 0x2c), 0x0056e1b1);                                   // the call's return address: 0042f0d0 has a local there
    m.w8(u32(t + 0x6c), c.A(0x006285f0, media, 0x40, g(0x30), u32(S + 8), u32(S + 0x18), u32(t + 0x70)));
    if (g(0x3c) !== 0 && g(0x30) !== 0 && c.A(0x0074d2e0, g(0x30)) !== 0) c.A(0x0042f0d0, u32(t + 0x78), g(0x3c));
    if (con !== 0 && m.u32(u32(con + 0x90)) !== 0) { h('e1e5'); put(0x90, m.u32(u32(con + 0x90))); }   // untested
    if (g(0x40) !== 0) {                                                // untested
      h('e1f2');
      m.w8(u32(t + 0x1e), m.u8(u32(t + 0x1e)) | 8);
      m.w8(u32(t + 0x1c), 0xff);
      m.w8(u32(t + 0x1d), 2);
    }
    if (g(0x3c) !== 0 && g(0x30) !== 0 && c.A(0x0074d2e0, g(0x30)) !== 0 && g(0x24) !== 0 && c.A(0x0074d2e0, g(0x24)) !== 0
        && (c.X(g(0x24), 8) === 0x28a || c.X(g(0x24), 8) === 0x2a4)) {
      h('e243');                                                        // untested
      m.w8(u32(t + 0xaa), 1);
    }
    put(0xb0, a[16]);
    put(0xb4, a[14]);
    put(0xb8, a[15]);
    put(0xac, a[17]);
    r.eax = a[17];
    if (a[17] !== 0 && g(0x30) !== 0) {                                 // untested
      h('e276');
      if (c.A(0x0074d2e0, g(0x30)) !== 0) c.A(0x0042f0d0, u32(t + 0xc0), g(0xac));
    }
    return r.eax;
  });

  // 0056e2a0 (vf 4, thiscall on the news of a transfer; a stream; ret 4):
  // all its fields written
  def(0x0056e2a0, 1, 'u32', (R, t, st) => {
    const m = R.m, E = R.sp;
    t = u32(t); st = u32(st);
    saveReg(R, u32(E - 4), 'esi');
    saveReg(R, u32(E - 8), 'edi');
    const r = regs(R, { esi: st, edi: t });
    const c = caller(R, E - 8, r);
    const g = n => m.u32(u32(t + n)), b = n => m.u8(u32(t + n)), w = n => m.u16(u32(t + n));
    const team = n => c.A(0x007388a0, DB, g(n), st, 0, 0);
    const person = n => c.A(0x0072c4d0, DB, g(n), st, 0);
    const part = n => {
      if (m.u8(u32(st + 8)) === 0) return c.A(0x00414530, DB, g(n), st);
      h('e380');                                                        // untested
      return c.A(0x00974410, st, g(n) !== 0 ? m.u32(u32(g(n) + 8)) : -1);
    };
    const comp = n => c.A(0x00738360, DB, g(n), st);
    const byte = n => c.A(0x00974400, st, b(n));
    const word = n => c.A(0x00974410, st, w(n));
    const long = n => c.A(0x00974440, st, g(n));
    team(0x24); person(0x28); person(0x2c); team(0x30); person(0x34); person(0x38); person(0x3c); person(0x40);
    word(0x44); team(0x48); team(0x4c);
    part(0x58); part(0x5c); part(0x50); part(0x54);
    word(0x64); long(0x68); part(0x70); byte(0x6c);
    c.A(0x0042f090, u32(t + 0x78), st);
    comp(0x90); person(0x94); byte(0x98); comp(0x9c); person(0xa0);
    long(0xa4); byte(0xa8); byte(0xa9); byte(0xaa); long(0xb4); long(0xb8); long(0xb0);
    person(0xac);
    c.A(0x0042f090, u32(t + 0xc0), st);
    return lo(r.eax, 1);
  });

  // 0064fed0 (thiscall on the news; a message, a person, a number; ret
  // 0xc): the managers (the list at +0xc) that follow the person get it.
  // al: sent.
  def(0x0064fed0, 3, 'u32', (R, t, msg, who) => {
    const m = R.m, E = R.sp, S = u32(E - 0x20);
    t = u32(t); who = u32(who);
    saveReg(R, u32(E - 0x14), 'ebx');
    saveReg(R, u32(E - 0x18), 'edi');
    m.w32(u32(E - 0xc), t);
    m.w8(u32(E - 0x10), 0);
    m.w32(u32(E - 4), 0);
    if (who === 0) { h('ffc3'); return 0; }                             // untested
    saveReg(R, u32(E - 0x1c), 'ebp');
    saveReg(R, S, 'esi');
    const r = regs(R, { ebx: lo(regIn(R, 'ebx'), 0), edi: 0 });
    const c = caller(R, S, r);
    let sent = 0;
    for (let i = 0; ; i++, m.w32(u32(S + 0x1c), i)) {
      const M = r.eax = m.u32(u32(t + 0xc));
      r.edi = u32(i);
      if (i16(i) >= m.i16(u32(M + 0x10))) return lo(r.eax, sent);
      const x = r.esi = c.X(u32(M + 8), 0x24, i);
      if (x === 0) { h('ffb7'); continue; }                             // untested
      const y = r.ebp = c.A(0x0076f250, x, 0, 0);
      if (y === 0) { h('ffb7:y'); continue; }                           // untested
      m.w32(u32(S + 0x18), 0);
      const L = u32(y + 0x1f4);
      if (m.i32(u32(y + 0x1fc)) <= 0) { h('ffb7:0'); continue; }        // untested
      r.edi = L;
      let j = 0;
      do {
        const e = c.X(L, 0x24, i16(j));
        if (e !== 0 && m.u32(e) !== 0 && m.u32(e) === who) {
          h('ff5f');
          msg = r.ebx = u32(msg);
          if (i16(c.X(msg, 0x1c)) === 0xc8 && m.u8(u32(x + 0xa2)) === 0 && m.i16(u32(x + 0xa0)) !== -2) { h('ff84'); m.w8(u32(S + 0x10), 1); }
          c.A(0x0064f8d0, t, msg, x, 0, m.u32(u32(S + 0x10)));
          sent = 1;
          r.ebx = lo(msg, 1);
        }
        j = i32(m.u32(u32(S + 0x18)) + 1);
        m.w32(u32(S + 0x18), j);
      } while (i16(j) < m.i32(u32(y + 0x1fc)));
    }
  });

  // 006501d0 (thiscall on the news; a message, a competition, a number;
  // ret 0xc): the managers whose club (vf 0x98) plays in the competition
  // (its vf 0x34) get it (0064f8d0). al: sent.
  def(0x006501d0, 3, 'u32', (R, t, msg, comp) => {
    const m = R.m, E = R.sp;
    t = u32(t); msg = u32(msg); comp = u32(comp);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'ebp');
    saveReg(R, u32(E - 0xc), 'edi');
    if (comp === 0) { h('027e'); return 0; }                            // untested
    saveReg(R, u32(E - 0x10), 'esi');
    const b0 = regIn(R, 'ebx');
    const r = regs(R, { ebx: lo(b0, 0), ebp: 0, edi: t });
    const c = caller(R, E - 0x10, r);
    let sent = 0;
    for (let i = 0; ; i++) {
      const M = r.eax = m.u32(u32(t + 0xc));
      r.ebp = u32(i);
      if (i16(i) >= m.i16(u32(M + 0x10))) return lo(r.eax, sent);
      const x = r.esi = c.X(u32(M + 8), 0x24, i);
      if (x === 0) { h('0277:0'); continue; }                           // untested
      const club = () => c.X(base(m, x), 0x98);
      if (club() === 0) { h('0277:club'); continue; }                   // untested
      if (c.X(club(), 0x34) === 0) { h('0277:comp'); continue; }        // untested
      if (c.X(club(), 0x34) !== comp) { h('0277'); continue; }
      h('0264');
      c.A(0x0064f8d0, t, msg, x, 0xa, 0);
      sent = 1;
      r.ebx = lo(b0, 1);
    }
  });

  // 00754f20 (thiscall on a club record; jumps on): vf 0xd4 of its +0xd0
  def(0x00754f20, 0, 'u32', (R, t) => u32(V(R, R.sp, {}, R.m.u32(u32(t + 0xd0)), 0xd4)));

  // 0077c320 (thiscall on a club's finance object, vf 0xd4): al = its
  // balance +0xc is below what its word (00754570) squared and the
  // competition's word +0x60 make; so too for a level -2 (00754400) and
  // without money
  def(0x0077c320, 0, 'u32', (R, t) => {
    const m = R.m, E = R.sp;
    t = u32(t);
    saveReg(R, u32(E - 8), 'esi');
    const r = regs(R, { esi: t });
    const c = caller(R, E - 8, r);
    const club = m.u32(u32(t + 8));
    if (club === 0) { h('c32b'); return lo(r.eax, 0); }                 // untested
    r.eax = m.u32(u32(t + 0xc));
    if (i32(r.eax) <= 0) { h('c337'); return lo(r.eax, 1); }
    if ((c.A(0x00754400, club) & 0xff) === 0xfe) { h('c337:-2'); return lo(r.eax, 1); }   // untested
    saveReg(R, u32(E - 0xc), 'edi');
    c.esp = E - 0xc;
    const a = i16(c.A(0x00754570, club));
    r.edi = u32(a);
    let v = Math.imul(a, i16(c.A(0x00754570, club)));
    m.w32(u32(E - 4), v);
    v = ftol(v * f64(m, 0x00b054f0));
    r.edi = u32(v);
    const comp = c.X(club, 0x34);
    if (comp !== 0) {
      const n = i16(m.u16(u32(comp + 0x60)));
      r.eax = u32((comp & 0xffff0000) | (n & 0xffff));
      if (n !== 0) { h('c389'); v = r.eax = div(Math.imul(n, v), 18); }
    }
    return lo(r.eax, m.i32(u32(t + 0xc)) < v ? 1 : 0);
  });

  // 007608c0 (thiscall on a player's base; a team or contract, a flag byte;
  // ret 8): the first of his interests (the list -0x5c, the cursor -0x54)
  // with this club: the same one, or a kind 5 (vf 0x1c) whose team is of it
  // (00781d60); with the flag only an entry whose byte +8 is 1
  def(0x007608c0, 2, 'u32', (R, t, a, only) => {
    const m = R.m, E = R.sp;
    t = u32(t); a = u32(a);
    saveReg(R, u32(E - 4), 'ebx');
    saveReg(R, u32(E - 8), 'ebp');
    if (a === 0) { h('08cc'); return 0; }                               // untested
    saveReg(R, u32(E - 0xc), 'esi');
    saveReg(R, u32(E - 0x10), 'edi');
    const r = regs(R, { ebx: a, ebp: t });
    const c = caller(R, E - 0x10, r);
    const cur = u32(t - 0x54);
    m.w32(cur, m.u32(u32(t - 0x5c)));
    for (;;) {
      const n = m.u32(cur);
      if (n === 0) return 0;
      const x = r.esi = m.u32(n);
      m.w32(cur, m.u32(u32(n + 4)));
      if (x === 0) return 0;
      const o = m.u32(u32(x + 4));
      if (o === 0) continue;
      const ok = () => (only & 0xff) === 0 || m.u8(u32(x + 8)) === 1;
      const club = m.u32(u32(a + 0x1c));
      if (m.u32(u32(o + 8)) === club && ok()) { h('093a'); return x; }
      if ((c.X(o, 0x1c) & 0xff) !== 5) continue;
      h('091d');
      r.edi = club;
      if (c.A(0x00781d60, o) === club && ok()) { h('093a:5'); return x; }   // untested
    }
  });
  // 0076da90 (a virtual base's thunk of it)
  def(0x0076da90, 2, 'u32', (R, t, a, only) => u32(C(R, R.sp, {}, 0x007608c0, u32(t - R.m.i32(u32(t - 4)) + 0xcc), a, only)));

  // 007c87b0 (thiscall): the mean of the five bytes +0x24 .., 6 for one
  // below 1
  def(0x007c87b0, 0, 'f64', (R, t) => {
    const m = R.m, E = R.sp;
    saveReg(R, u32(E - 8), 'esi');
    let n = 0;
    for (let k = 0; k < 5; k++) {
      const x = i8(m.u8(u32(t + 0x24 + k)));
      n = i8(n + (x < 1 ? 6 : x));
    }
    m.w32(u32(E - 4), n);
    return n * f64(m, 0x00ab6eb0);
  });

  // 006955f0 (thiscall on the scouting; a person, a contract, a word not
  // read; ret 0xc): the news that the contract's club is after the person,
  // if he may want to go (the shortlist's club score 0068b4b0 and what
  // there is between him and his team): 0056df90 and who gets it. B =
  // E-0x130; the message at B+0x4c; a byte at B+0x10: why.
  def(0x006955f0, 3, 'u32', (R, s, who, con) => {
    const m = R.m, E = R.sp, S = u32(E - 0x130);
    s = u32(s); who = u32(who); con = u32(con);
    const done = seh(R, E, 0x00a6b45b);
    const b = n => u32(S + n);
    try {
      saveReg(R, u32(E - 0x124), 'ebp');
      saveReg(R, u32(E - 0x128), 'esi');
      m.w32(b(0x14), s);
      if (who === 0) no(0x00695623);
      saveReg(R, u32(E - 0x12c), 'ebx');
      saveReg(R, S, 'edi');
      const r = regs(R, { ebp: con, esi: who });
      const c = caller(R, S, r);
      const MSG = b(0x4c);
      const news = c.A(0x009824d0, null, m.u8(0x00d0d30e));
      m.w32(b(0x3c), news);
      c.esp = S - 4;                                                    // (the keys before stay pushed)
      const reg = r.ebx = c.A(0x009824d0, null, m.u8(0x00d0d314));
      c.esp = S - 8;
      m.w32(b(0x2c), c.A(0x009824d0, null, m.u8(0x00d0d319)));
      c.esp = S - 0xc;
      c.A(0x009824d0, null, m.u8(0x00d0d315));
      c.esp = S;
      c.A(0x00621780, MSG);
      r.edi = 0;
      m.w32(b(0x12c), 0);
      for (const n of [0x28, 0x34, 0x40, 0x48, 0x20, 0x44, 0x38, 0x30]) m.w32(b(n), 0);
      if (news === 0 || reg === 0) { h('6380:reg'); return 0; }         // untested

      const club = x => c.A(0x0074d2e0, x);
      const top = o => c.A(0x007ce5c0, base(m, o));
      const part = () => c.A(0x00722050, who);
      // the manager of a contract's club (00753030), into a slot
      const boss = (x, slot, label, slot2) => {
        if (club(x) !== 0 && m.u32(u32(club(x) + 0xb4)) !== 0) {
          h(label);
          const second = () => c.A(0x007ce5c0, base(m, m.u32(u32(club(x) + 0xb4))));
          if (second() !== 0) m.w32(slot2, second());
        }
        if (club(x) === 0) return;
        const y = () => c.A(0x00753030, club(x));
        if (y() === 0 || top(y()) === 0) return;
        m.w32(slot, top(y()));
      };
      boss(con, b(0x28), '56d4', b(0x34));
      let own = 0;
      if (c.X(who, 0x90) !== 0 && (own = r.edi = c.A(0x00723c90, who)) !== 0) {
        boss(own, b(0x40), '57ba', b(0x48));
        if (con !== 0) {
          r.eax = m.u32(u32(own + 0x1c));
          if (r.eax === m.u32(u32(con + 0x1c))) { h('5863'); return r.eax; }   // untested
        }
      }
      if (i32(c.X(who, 0x1cc, 1)) < 0x32) { h('5878'); return r.eax; }
      if (part() !== 0 && c.X(base(m, part()), 0xc8, con, 0) !== 0) { h('58a7'); return r.eax; }   // untested
      if (c.X(who, 0x60) !== 0) m.w32(b(0x20), c.X(who, 0x60));
      if (c.A(0x0074d2f0, con) !== 0) m.w32(b(0x44), c.A(0x0074d2f0, con));
      if (own !== 0 && c.A(0x0074d2f0, own) !== 0) c.A(0x0074d2f0, own);
      r.ebx = s;
      const t1 = c.A(0x0068ef20, s, who, con, 1);
      m.w32(b(0x1c), t1);
      if (t1 !== 0) { h('5906'); m.w32(b(0x38), c.A(0x0068f150, s, who, con, t1, 1)); }
      if (part() !== 0) {
        c.esp = S - 4;                                                  // the 1 pushed first
        const p = part();
        c.esp = S;
        m.w32(b(0x30), c.A(0x0076aa90, p, 1));
      }
      if (own !== 0) {
        r.eax = m.u32(u32(own + 0x20));
        if (r.eax !== 0) { h('5940'); return r.eax; }                   // untested
      }
      if (con === 0 || own === 0) { h('6380:own'); return r.eax; }      // untested
      if (part() === 0 || club(con) === 0) { h('6380:club'); return 0; }   // untested
      c.esp = S - 8;
      let x = club(con);
      c.esp = S;
      x = c.A(0x0067b570, s, x, who, 0);
      if (x === 0) {
        h(part() !== 0 ? '5995' : '59b1');                              // (59b1 untested)
        let v = 2;
        if (part() !== 0) {
          const y = club(con);
          c.esp = S - 4;
          const p = part();
          c.esp = S;
          v = c.A(0x00769960, p, y);
        }
        m.w8(b(0x18), v);
      } else m.w8(b(0x18), m.u8(u32(x + 0x26)));
      const state = m.u32(b(0x18));
      m.w32(b(0x10), 0xfffffff5);
      m.w32(b(0x14), 0xfffffff5);
      c.esp = S - 0x10;
      x = club(con);
      c.esp = S - 0x14;
      const p1 = part();
      c.esp = S;
      const score = i32(c.A(0x0068b4b0, p1, x, 0, state, b(0x14), b(0x10)));
      m.w32(b(0x18), score);
      const rel = () => c.X(who, 0xe4, own);
      const near = n => i8(m.u8(u32(rel() + 0x30))) > n;                // how he stands with his team
      const byte = (o, k) => i8(c.X(o, k));

      if (score > 0x1388) {
        x = club(own);
        c.esp = S - 4;
        const y = club(con);
        c.esp = S;
        const why = c.A(0x00640790, m.u32(b(0x28)), who, y, x) & 0xff;
        m.w8(b(0x10), why);
        if (why === 0) {
          const fl = r.ebx = m.u32(b(0x14));
          m.w32(b(0x14), fl & 0x40);
          let say = 0;
          if ((fl & 0x1c1) !== 0) {
            // he is not for sale: his mouth, or his temper, may speak
            h('5a45');
            const him = byte(who, 0x174);
            r.ebp = u32(him);
            if (him < i32(c.A(0x00982790, RNG, 6)) + 9) say = 9;
            else {
              h('5b93');
              const lim = 0xf - c.A(0x00982790, RNG, 5);
              r.ebp = u32(lim);
              if (byte(who, 0x16c) > lim) { h('5bb7'); say = 0x13; }        // untested
            }
            r.ebp = con;
          }
          let quiet = false;
          if (say === 0) say = (() => {
            // the reasons he may give for going, or for staying
            if (rel() !== 0 && near(0x28) && fl === 0 && score < f64(m, 0x00bfe078)) {
              h('5bf6');
              const p = part();
              r.ebp = u32((con & 0xffff0000) | m.u16(u32(con + 0x48)));
              if (i16(c.X(p, 0x10)) > i16(r.ebp)) {
                h('5c14');
                const y = byte(who, 0x174);
                r.ebp = u32(y);
                if (y < i32(c.A(0x00982790, RNG, 6)) + 0xa) { quiet = true; return 0x2c; }
              }
            }
            const over = n => {
              const lim = 0xf - c.A(0x00982790, RNG, n);
              r.ebp = u32(lim);
              return byte(who, 0x164) > lim;
            };
            if ((fl & 0x1c1) !== 0) { h('5c50'); if (over(6)) return 0x2d; }
            m.w32(b(0x2c), fl & 0x20);
            if ((fl & 0x220) !== 0) { h('5c8e'); if (over(5)) return 0x2e; }
            if ((fl & 0x2000) !== 0) { h('5cc5'); return 0x2f; }
            if ((fl & 0x220) !== 0) {
              h('5cd8');
              const y = byte(who, 0x16c);
              r.ebx = u32(y);
              if (y < i32(c.A(0x00982790, RNG, 6)) + 0xa) return 0x30;
            }
            if (club(own) !== 0) {
              const p = r.ebp = part();
              const at0 = base(m, p);
              r.ebx = m.u32(at0);
              if ((c.X(at0, 0x1b0, club(own)) & 0xff) !== 0) { h('5d44'); quiet = true; return 0x31; }
            }
            return 0;
          })();
          if (quiet) { m.w8(b(0x10), say); r.ebp = con; } else if (say !== 0) {
            h('5a6e');
            const X = b(0x20);
            m.w8(b(0x10), say);
            m.w8(b(0x23), 0); m.w8(b(0x20), 0x55); m.w8(b(0x22), 0x3c); m.w32(b(0x24), 0); m.w8(b(0x21), 0);
            m.w32(b(-4), X);
            c.esp = u32(S - 4);
            const him2 = c.A(0x00722030, who);
            c.esp = S;
            c.A(0x00761e90, him2, X);
          } else {
          h('5aa3');
          return lo(r.eax, m.u8(b(0x10)));
          }
        }
        h('5ab0:morale');                                               // untested
      } else reason: if (score > -5000) {
        if (part() !== 0 && c.A(0x007cb1f0, part()) !== 0) {
          h('5d76');
          const g = c.A(0x007cb1f0, part());
          if (C(R, S - 4, r, 0x007c87b0, g) > f64(m, 0x00bfe070)) {
            h('5d98');
            if (c.A(0x00982790, RNG, 2) === 0 && rel() !== 0 && near(0x14)) {
              h('5dc8');                                                    // untested
              m.w8(b(0x10), m.u32(b(0x1c)) !== 0 ? 0x1e : 0xc);
              break reason;
            }
          }
        }
        if (rel() !== 0 && near(0x14) && byte(who, 0x17c) < 0xa && byte(who, 0x16c) > 0xe && c.A(0x00982790, RNG, 2) === 0) {
          h('5e2e');                                                        // untested
          m.w8(b(0x10), 0x12);
          break reason;
        }
        if ((rel() !== 0 && !near(-1)) || (m.u8(u32(rel() + 0x26)) & 9) !== 0) { h('5e6b'); m.w8(b(0x10), 0x15); break reason; }   // untested
        if (byte(base(m, part()), 0x20) >= 2) {
          h('5e8f');
          if (rel() !== 0 && near(0x14) && c.A(0x00982790, RNG, 2) === 0) {
            h('5ebf');
            m.w8(b(0x10), 0x39);
            break reason;
          }
        }
        const big = () => club(own) !== 0 && (c.A(0x00754f20, club(own)) & 0xff) !== 0;
        if (big() && rel() !== 0 && near(0x14)) {
          h('5f06');
          if (c.A(0x00982790, RNG, 2) === 0 && ![0x62, 0x11].includes(m.u8(u32(E + 0xc)))) { h('5f25'); m.w8(b(0x10), 0x3a); break reason; }   // untested
        }
        if (i8(c.X(who, 0x28, 0)) > 0x18) {
          h('5f40');
          const x = r.ebx = m.u32(b(0x44));
          if (x !== 0 && m.u32(b(0x20)) !== 0 && x === m.u32(b(0x20))) {
            h('5f54');
            const w = a => m.i16(u32(a + 0x48)), land = () => c.A(0x0074d2f0, own);
            if (land() !== 0 && land() === x && m.u32(b(0x28)) !== 0 && m.u32(b(0x1c)) !== 0 && w(m.u32(b(0x1c))) > w(own)
              && part() !== 0 && i16(c.X(part(), 0x10)) > 0x128e && i8(c.X(base(m, part()), 0x20)) > 1) {
              h('5fbd');                                                    // untested
              m.w8(b(0x10), 0x3b);
              break reason;
            }
          }
        }
        if ((rel() !== 0 && (m.u32(u32(rel() + 0x28)) & 0x10) !== 0)
          || ((m.u32(u32(rel() + 0x28)) & 4) !== 0 && m.i16(u32(con + 0x48)) < m.i16(u32(own + 0x48)))) {
          h('600e');                                                        // untested
          m.w8(b(0x10), 0x3c);
          break reason;
        }
        if (big() && rel() !== 0 && (m.u8(u32(rel() + 0x26)) & 9) !== 0 && near(0x14)) {
          h('6066');                                                        // untested
          m.w8(b(0x10), 0x3d);
          break reason;
        }
        const least = k => {
          const y = r.ebx = u32(byte(who, k));
          return i32(y) > i32(c.A(0x00982790, RNG, 3) + 0xd);
        };
        if (least(0x174) && least(0x16c)) {
          h('60b0');
          if (rel() !== 0 && near(0x14)) { h('60d0'); m.w8(b(0x10), 0x3e); break reason; }
        }
        if (rel() === 0) { h('60e7'); return 0; }                       // untested
        if (!near(0x28)) { h('60fc'); return r.eax; }                   // untested
        h('6102');
        m.w8(b(0x10), 0x3f);
      } else {
        const says = v => { h('6142:' + v.toString(16)); m.w8(b(0x10), v); };
        // so much more than a figure drawn (up to n) and a bit
        const over = (k, n, more) => {
          const y = r.ebx = u32(byte(who, k));
          return i32(y) - (i32(c.A(0x00982790, RNG, n)) + more);
        };
        const why = () => m.u32(b(0x10));
        if (byte(who, 0x16c) > 0x10 && rel() !== 0 && near(0x28)) {
          h('6138');
          m.w8(b(0x10), 0x1a);
          break reason;
        }
        h('6142');
        if ((why() & 0x8000) !== 0 && over(0x16c, 6, 0xc) > 0) { says(0x32); break reason; }
        if ((why() & 0x10000) !== 0 && over(0x164, 6, 0xc) > 0 && c.A(0x0074f5b0, own, 1) !== 0) { says(0x33); break reason; }
        if (rel() !== 0 && near(0x28) && m.u32(b(0x14)) === 0 && m.i32(b(0x18)) > f64(m, 0x00ab5ee8)) {
          h('61f4');                                                        // untested
          if (i16(c.X(part(), 0x10)) + 0x2ee < m.i16(u32(con + 0x48)) && over(0x174, 6, 8) < 0) { says(0x34); break reason; }
        }
        if ((why() & 0x701) !== 0) {
          h('624d');                                                        // untested
          if (over(0x17c, 3, 6) < 0 && rel() !== 0 && (r.eax = rel(), (m.u32(u32(r.eax + 0x28)) | m.u32(u32(r.eax + 0x2c))) === 0) && !(i8(m.u8(u32(rel() + 0x30))) < 0x3c)) {
            says(0x35);
            break reason;
          }
        }
        if (club(own) !== 0) {
          const q = part();
          if ((c.X(base(m, q), 0x1b0, club(own)) & 0xff) !== 0) { says(0x36); break reason; }   // untested
        }
        if ((why() & 0x1802) !== 0) { says(0x38); break reason; }           // untested
        if ((why() & 0x2000) === 0) return r.eax;
        if (rel() !== 0 && !near(0xe) && byte(who, 0x17c) > 0xf) { says(0x38); break reason; }   // untested
        if (rel() === 0 || near(0x22)) return r.eax;                        // untested
        says(0x37);
      }

      const g = n => m.u32(b(n));
      c.A(0x0056df90, MSG, con, g(0x28), g(0x34), own, g(0x40), g(0x48), who, 0, g(0x10), g(0x1c), g(0x38), g(0x30), 0, 0, 0, 0, 0, 0);
      r.ebx = news;
      c.A(0x0064fd50, news, MSG, con, 0);
      c.A(0x0064fd50, news, MSG, own, 0);
      c.A(0x0064fed0, news, MSG, who, -1);
      const comp = o => m.u32(u32(o + 0x30));
      if (comp(con) !== 0) {
        h('5b2d');
        c.A(0x006501d0, news, MSG, comp(con), -1);
        const y = m.u32(u32(con + 0x34));
        c.A(0x006501d0, news, MSG, y !== 0 ? y : comp(con), -1);
      }
      r.eax = comp(own);
      if (r.eax === 0) { h('5b5a'); return 0; }                         // untested
      c.A(0x006501d0, news, MSG, comp(own), -1);
      if (m.u32(u32(own + 0x34)) !== 0) no(0x00695b7a);
      r.edi = comp(own);
      return c.A(0x006501d0, news, MSG, comp(own), -1);
    } finally {
      done();
    }
  });

  const api = { PORTS: P, SPEC, HIT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMGameDayMed = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
