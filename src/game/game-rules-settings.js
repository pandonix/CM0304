// W1-J1: the rule-group settings: looking up each rule group's settings
// functions by name and running them, the minimum division sizes, and
// the step itself (007aff50, called by RULE_GROUP_MANAGER::load 007b0e80).
// Ported from cm0304.exe 4.1.5; see game-rules-base.js for the conventions.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat, pat, u32, i16 } = B;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, thiscall, fn, extra) {
    P[addr] = fn;
    SPEC[addr] = Object.assign({ fn, args, ret, thiscall }, extra || {});
  }

  // 007a6020: the function named (rule group's code) + suffix (a C
  // string), from 009dcdc0 on the module handle at +0x18; 0 when absent
  def(0x007a6020, 1, 'u32', true, (R, ecx, suffix) => {
    const m = R.m, E = R.sp;
    const S1 = E - 0x24, S2 = E - 0x18;
    at(R, E - 0x2c, 0x0097ac30, S1);
    m.w32(E - 4, 0);
    at(R, E - 0x30, 0x0097cd70, S2, suffix);
    m.w8(E - 4, 1);
    at(R, E - 0x30, 0x0097ab00, S1, ecx + 0x1c);
    at(R, E - 0x30, 0x0097bb70, S1, S2 + 4);
    const f = at(R, E - 0x30, 0x009dcdc0, ecx + 0x18, S1);
    m.w8(E - 4, 0);
    at(R, E - 0x2c, 0x0097acb0, S2);
    m.w32(E - 4, 0xffffffff);
    at(R, E - 0x2c, 0x0097acb0, S1);
    return f ? u32(f) : 0;
  });

  // 007a67b0: set up one rule group: its code (the nation's, the comp's
  // with a suffix, or one of three fixed names by type), then its
  // settings, transfer rules (with 00808d50 for 2003) and continental
  // seeding from the functions of that name
  def(0x007a67b0, 0, 'u8', true, (R, ecx) => {
    const m = R.m, E = R.sp, s = ecx;
    const S = E - 0x30;
    at(R, E - 0x3c, 0x0097ac30, S);
    m.w32(E - 4, 0);
    const nat = m.u32(s + 0xc);
    // +0x10 is read only when there is no nation (the read check)
    let comp;
    if (nat) {
      at(R, E - 0x40, 0x0097ab00, s + 0x1c, nat + 0x70);
    } else if ((comp = m.u32(s + 0x10))) {
      const name = s + 0x1c;
      at(R, E - 0x40, 0x0097ab00, name, comp + 0x20);
      const t = at(R, E - 0x40, 0x0097cd70, E - 0x18, 0x00c1ee58);
      m.w8(E - 4, 1);
      const r = at(R, E - 0x44, 0x0097bba0, name, E - 0x24, t);
      m.w8(E - 4, 2);
      at(R, E - 0x40, 0x0097ab00, name, r);
      m.w8(E - 4, 1);
      at(R, E - 0x3c, 0x0097acb0, E - 0x24);
      m.w8(E - 4, 0);
      at(R, E - 0x3c, 0x0097acb0, E - 0x18);
    } else {
      const type = m.u8(s + 0x2d);
      const name = type === 2 ? 0x00c1ee50 : type === 1 ? 0x00c1ee48 : type === 0 ? 0x00c1ee44 : 0;
      if (name) at(R, E - 0x40, 0x0097cef0, s + 0x1c, name);
    }
    const code = s + 0x1c;
    let ok = false;
    if (at(R, E - 0x40, 0x009dcf40, s + 0x18, code) & 0xff) {
      at(R, E - 0x40, 0x0097bf70, code, 0xffffffff);
      let f = at(R, E - 0x40, 0x007a6020, s, 0x00c1ee34);
      if (f) {
        m.w32(s + 0x28, pat(R, E - 0x3c, f));
        f = at(R, E - 0x40, 0x007a6020, s, 0x00c1ee1c);
        if (f) {
          const tr = pat(R, E - 0x3c, f);
          m.w32(m.u32(s + 0x28) + 0x4c, tr);
          const t = m.u32(m.u32(s + 0x28) + 0x4c);
          if (t) {
            m.w32(t + 0x34, s);
            at(R, E - 0x40, 0x00808d50, m.u32(m.u32(s + 0x28) + 0x4c), 0x7d3);
          }
          f = at(R, E - 0x40, 0x007a6020, s, 0x00c1edfc);
          if (f) m.w32(m.u32(s + 0x28) + 0x50, pat(R, E - 0x3c, f));
          if (m.u32(s + 0xc)) m.w32(m.u32(s + 0xc) + 0x108, s);
          else if (m.u32(s + 0x10)) m.w32(m.u32(s + 0x10) + 0x70, s);
          ok = true;
        }
      }
    }
    m.w32(E - 4, 0xffffffff);
    at(R, E - 0x3c, 0x0097acb0, S);
    return ok ? 1 : 0;
  });

  // 007a6960: run the function named (code) + the suffix at 00c1ee5c with
  // two arguments; 0 when there is none
  def(0x007a6960, 2, 'u8', true, (R, ecx, a, b) => {
    const E = R.sp;
    const f = at(R, E - 8, 0x007a6020, ecx, 0x00c1ee5c);
    if (!f) return 0;
    pat(R, E - 0xc, f, a, b);
    return 1;
  });

  // 007a1ee0: the minimum size of division `id` (a comp, or with id
  // 0x13dbb8 the nation `nat`): entry {min, max, ...} found through the
  // owner's look-up (vftable +0x1c) on the comp or nation container; the
  // flag at +0x18 set when the entry's current size is out of range
  def(0x007a1ee0, 4, null, true, (R, ecx, id, nat, lo, hi) => {
    const m = R.m, E = R.sp;
    lo = i16(lo);
    let h = i16(hi);
    if (h === -2) h = lo; else if (h === -1) h = -1;
    let rec, obj;
    if (u32(id) === 0x13dbb8) {
      rec = at(R, E - 0x14, 0x00418180, m.u32(0x00d54ef4), nat);
      if (!rec) return;
      obj = ecx + 0xc;
    } else {
      rec = at(R, E - 0x14, 0x00404230, m.u32(0x00d54ee0), id);
      if (!rec) return;
      obj = ecx;
    }
    const p = vat(R, E - 0x14, obj, 0x1c, m.u32(rec + 8));
    const cur = m.i16(p + 4);
    m.w16(p, lo);
    m.w16(p + 2, h);
    if (!(cur >= lo)) m.w8(ecx + 0x18, 1);
    const mx = m.i16(p + 2);
    if (mx > -1 && m.i16(p + 4) > mx) m.w8(ecx + 0x18, 1);
  });

  // 007412c0: the division-size table at +0xfc freed and made anew
  // (0x1c bytes: two arrays), then filled by 007a1dc0
  def(0x007412c0, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    const t = m.u32(ecx + 0xfc);
    if (t) {
      const a = m.u32(t + 0x10);
      m.w32(t + 0xc, 0x00c0c6ec);
      if (a) { R.free(a); m.w32(t + 0x10, 0); }
      m.w16(t + 0x14, 0);
      const b = m.u32(t + 4);
      m.w32(t, 0x00c0c6ec);
      if (b) { R.free(b); m.w32(t + 4, 0); }
      m.w16(t + 8, 0);
      R.free(t);
    }
    m.w32(ecx + 0xfc, 0);
    const p = at(R, E - 0x14, 0x009740c0, null, 0x1c);
    if (p) {
      m.w32(p, 0x00c0c6ec);
      m.w32(p + 4, 0);
      m.w16(p + 8, 0);
      m.w32(p + 0xc, 0x00c0c6ec);
      m.w32(p + 0x10, 0);
      m.w16(p + 0x14, 0);
    }
    m.w32(ecx + 0xfc, p);
    if (!p) return 0;
    return at(R, E, 0x007a1dc0, p);
  });

  // 007a1dc0: the division-size table (this) rebuilt: both of its
  // arrays (comps at +0, nations at +0xc) resized to the container counts
  // (vftable slot 3), then for each rule group with a comp, the entry of
  // that comp (or of its nation, for one fixed comp id) and of its second
  // comp (+0x40) counted up (+4). The second resize argument's low half
  // is a stack word the original never writes (kept as is).
  def(0x007a1dc0, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp, t = ecx;
    const nat = u32(t + 0xc);
    m.w16(E - 2, 0);
    m.w16(E - 8, 0xffff); m.w16(E - 6, 0xffff);
    let n = (m.u16(m.u32(m.u32(0x00d54ee0)) + 8) - 1) & 0xffff;
    vat(R, E - 0x2c, t, 0xc, m.u32(E - 8), m.u32(E - 4), n, 1);
    n = (m.u16(m.u32(m.u32(0x00d54ef4)) + 8) - 1) & 0xffff;
    m.w16(E - 2, 0);
    m.w16(E - 8, 0xffff); m.w16(E - 6, 0xffff);
    vat(R, E - 0x2c, nat, 0xc, m.u32(E - 8), m.u32(E - 4), n, 1);
    const cnt = m.u32(m.u32(m.u32(0x00d54f2c)) + 8);
    m.w32(E - 8, cnt);
    const bump = r => { if (r) m.w16(r + 4, m.u16(r + 4) + 1); };
    for (let k = 0; k < (cnt | 0); k++) {
      const g = at(R, E - 0x20, 0x00732240, 0x00d54ec8, k);
      if (m.u32(g + 0x30) && at(R, E - 0x1c, 0x0074d2f0, g)) {
        let x, tgt;
        if (vat(R, E - 0x1c, m.u32(g + 0x30), 8) === 0x13dbb8) {
          x = at(R, E - 0x1c, 0x0074d2f0, g); tgt = nat;
        } else { x = m.u32(g + 0x30); tgt = t; }
        bump(vat(R, E - 0x20, tgt, 0x1c, m.u32(x + 8)));
      }
      const h = m.u32(g + 0x40);
      if (h) bump(vat(R, E - 0x20, t, 0x1c, m.u32(h + 8)));
    }
    m.w8(t + 0x18, 0);
    return cnt;            // eax: the group count, left from the loop
  }, { rawStack: true });

  // 007306d0: the language entry (+0x28 container, entries' name at
  // +0x10) whose name equals `name`, or failing that two fixed names
  // (0097cd70 makes them in the frame; equal to the first, and `name`
  // equal to the second), is handed to 0072e070 with `b`. Otherwise
  // al = (the container was empty), the high bytes those of +0x28.
  def(0x007306d0, 2, 'u32', true, (R, ecx, name, b) => {
    const m = R.m, E = R.sp, self = ecx;
    let fl = 0;
    m.w32(E - 0x30, 0);
    m.w32(E - 0x2c, self);
    const cnt = m.u32(m.u32(m.u32(self + 0x28)) + 8);
    m.w32(E - 0x28, cnt);
    const more = k => k < (m.u32(m.u32(m.u32(self + 0x28)) + 8) | 0);
    for (let k = 0; k === 0 ? (cnt | 0) > 0 : more(k); k++) {
      const c = m.u32(m.u32(self + 0x28));
      const e = k < (m.u32(c + 8) | 0) ? vat(R, E - 0x4c, c, 0x24, k) : 0;
      const nm = u32(e + 0x10);
      if (!at(R, E - 0x4c, 0x0097a3d0, nm, name)) return at(R, E - 0x50, 0x0072e070, self, e, b);
      at(R, E - 0x4c, 0x0097cd70, E - 0x18, 0x00c0cc7c);
      fl |= 1;
      m.w32(E - 4, 0);
      m.w32(E - 0x30, fl);
      let hit;
      if (at(R, E - 0x4c, 0x0097a3d0, nm, E - 0x18)) hit = 0;
      else {
        at(R, E - 0x4c, 0x0097cd70, E - 0x24, 0x00c0cc64);
        fl |= 2;
        m.w32(E - 4, 1);
        m.w32(E - 0x30, fl);
        hit = at(R, E - 0x4c, 0x0097a3d0, name, E - 0x24) ? 0 : 1;
      }
      m.w8(E - 0x31, hit);
      m.w32(E - 4, 0);
      if (fl & 2) {
        fl &= ~2;
        m.w32(E - 0x30, fl);
        at(R, E - 0x48, 0x0097acb0, E - 0x24);
      }
      m.w32(E - 4, 0xffffffff);
      if (fl & 1) {
        fl &= ~1;
        at(R, E - 0x48, 0x0097acb0, E - 0x18);
      }
      if (hit) return at(R, E - 0x50, 0x0072e070, self, e, b);
    }
    return u32((m.u32(self + 0x28) & 0xffffff00) | (cnt === 0 ? 1 : 0));
  });

  // 007aff50: the rule-group settings step. The rule-group array at
  // this+0xc is cleared and given the nine fixed groups (types 0-8; six of
  // them bound to a comp from 004570d0), the division-size table is made
  // anew (007412c0), each group is set up (007a67b0) and numbered (+0x3e),
  // then every nation with settings functions of its own (009dd060 on its
  // code) gets a group of type 9; `again` limits that to nations already
  // marked (+0x10c). Finally the language text look-up 007306d0.
  const FIXED = [[0, 0], [1, 0], [2, 0], [6, 1], [3, 2], [5, 3], [7, 5], [8, 6], [4, 4]];
  def(0x007aff50, 1, 'u8', true, (R, ecx, again) => {
    const m = R.m, E = R.sp;
    const H = E - 0x24, S = E - 0x18;
    m.w32(E - 0x28, ecx);
    at(R, E - 0x3c, 0x0098cc90, H);
    const arr = u32(ecx + 0xc);
    m.w32(E - 4, 0);
    vat(R, E - 0x44, arr, 0x18, 1, 1);
    const lang = at(R, E - 0x3c, 0x006c2d60, null);
    at(R, E - 0x3c, 0x006cbac0, lang);
    FIXED.forEach(([type, comp], k) => {
      const p = at(R, E - 0x40, 0x009740c0, null, 0x5c);
      m.w32(E - 0x20, p);
      m.w8(E - 4, k + 1);
      let g = 0;
      if (p) {
        const c = comp ? at(R, E - 0x40, 0x004570d0, m.u32(0x00d54ee4), comp) : 0;
        g = at(R, E - 0x48, 0x007a8dc0, p, type, 0, c);
      }
      m.w8(E - 4, 0);
      vat(R, E - 0x40, arr, 4, g);
    });
    at(R, E - 0x3c, 0x007412c0, 0x00d54ec8);
    const self = m.u32(E - 0x28);
    for (let k = 0; k < m.i8(self + 0x14); k++) {
      let g = vat(R, E - 0x40, arr, 0x24, k);
      at(R, E - 0x3c, 0x007a67b0, g);
      g = vat(R, E - 0x40, arr, 0x24, k);
      m.w8(g + 0x3e, k);
    }
    const nc = m.u32(0x00d54ef4);
    m.w32(E - 0x20, nc);
    for (let k = 0; k < m.i32(m.u32(nc) + 8); k++) {
      const n = vat(R, E - 0x40, m.u32(nc), 0x24, k);
      if ((again & 0xff) && !m.u8(n + 0x10c)) continue;
      if (!(at(R, E - 0x40, 0x009dd060, H, n + 0x70) & 0xff)) continue;
      const p = at(R, E - 0x40, 0x009740c0, null, 0x5c);
      m.w32(E - 0x1c, p);
      m.w8(E - 4, 0xa);
      const g = p ? at(R, E - 0x48, 0x007a8dc0, p, 9, n, m.u32(n + 0x88)) : 0;
      m.w8(E - 4, 0);
      if (!(at(R, E - 0x3c, 0x007a67b0, g) & 0xff)) {
        if (g) {
          at(R, E - 0x3c, 0x007a8e80, g);
          R.free(g);
        }
        continue;
      }
      m.w8(n + 0x10c, 1);
      m.w8(g + 0x3e, m.u8(m.u32(E - 0x28) + 0x14));
      vat(R, E - 0x40, arr, 4, g);
      m.w8(m.u32(0x00d54fc4) + 0x18, 0);
      const v = u32(i16(m.u16(m.u32(g + 0x28) + 0x2c)));
      const a = u32((v & 0xffffff00) | ((v - 1) & 0xff));
      if (!(at(R, E - 0x44, 0x007a6960, g, a, m.u32(0x00d54fc4)) & 0xff)) m.w8(g + 0x58, 1);
      if (m.u8(m.u32(0x00d54fc4) + 0x18)) m.w8(g + 0x58, 1);
    }
    at(R, E - 0x40, 0x0097b010, null, S);
    m.w8(E - 4, 0xb);
    at(R, E - 0x44, 0x007306d0, 0x00d54ec8, S, 0);
    m.w8(E - 4, 0);
    at(R, E - 0x3c, 0x0097acb0, S);
    m.w32(E - 4, 0xffffffff);
    at(R, E - 0x3c, 0x009dcda0, H);
    return 1;
  });

  B.withSeh(P, SPEC);
  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameRulesSettings = api;
})(this);
