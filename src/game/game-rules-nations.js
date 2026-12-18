// W1-J1: the per-rule-group settings functions of the rule-group step
// (the game looks them up by name: settings, minimum division sizes,
// transfer rules and their constructors, continental seeding). Each is a
// straight sequence of constructor calls, container additions and field
// writes. Drafted from the code of the user's exe by
// tools/game-oracle/w1j1_xlate.py (one statement per instruction; the
// callee's entry esp kept for `at`), the few with branches by hand, and
// all checked against the original call by call
// (src/test/game-rules.test.js). Conventions: game-rules-base.js.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const B = node ? require('./game-rules-base.js') : root.CMGameRulesBase;
  const { at, vat } = B;

  const P = {};
  const SPEC = {};
  function def(addr, args, ret, thiscall, fn) {
    P[addr] = fn;
    SPEC[addr] = { fn, args, ret, thiscall };
  }

  // 007fe740: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x007fe740, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0xc, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x10, 0x007fe700, ecx, 7, 5);
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a6520, ecx, 2);
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a7110, ecx, 1);
    eax = esi;
    return eax;
  });
  // 00803f50: TRANSFER_RULES constructor of its kind
  def(0x00803f50, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc287bc);
    eax = esi;
    return eax;
  });
  // 00804670: a new TRANSFER_RULES of its kind
  def(0x00804670, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00803f50, ecx);
  });
  // 008055b0: a new continental seeding object
  def(0x008055b0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x5c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00804fa0, ecx);
  });
  // 00821330: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x00821330, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x10, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0xc, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x14, 0x007fe700, ecx, 0x14, 5);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a6550, ecx, 0x72c087, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a6550, ecx, 0x72c089, 1, 0);
    ecx = esi;
    m.w8(esi + 6, 1);
    m.w8(esi + 5, 1);
    m.w16(esi + 0xe, 0x7d0);
    m.w16(esi + 0x10, 0x5dc);
    eax = at(R, E - 0x10, 0x007a6520, ecx, 2);
    ecx = esi;
    eax = at(R, E - 0x10, 0x007a7110, ecx, 2);
    edi = m.u32(esi + 0x30);
    ecx = edi;
    m.w8(edi + 0, 9);
    eax = at(R, E - 0x24, 0x008209a0, ecx, 0, 0, 0x26, 0x14, 0, 1);
    ecx = edi;
    m.w8(eax + 0x15, 0x1d);
    m.w8(eax + 0x16, 6);
    m.w8(eax + 0x17, 2);
    m.w8(eax + 0x18, 5);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x4b0);
    eax = at(R, E - 0x24, 0x008209a0, ecx, 1, 0, 0x26, 0x14, 0, 1);
    m.w8(eax + 0x15, 0x1d);
    m.w8(eax + 0x16, 6);
    m.w8(eax + 0x17, 2);
    m.w8(eax + 0x18, 5);
    m.w8(eax + 0x10, 6);
    m.w16(eax + 0x12, 0x78a);
    eax = esi;
    return eax;
  });
  // 00821410: minimum division sizes
  def(0x00821410, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x72c087, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x72c089, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x72c9ec, 0x305, 0x1e, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x72c08a, 0x305, 0x46, 0xffffffff);
    return eax;
  });
  // 00821780: transfer rules (virtual setup, the year as argument)
  def(0x00821780, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 1, 3, 5, 0x7d0, 6, 0x15, 6, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0x14, 5, 0x7d0, 0, 0x14, 6, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0x10, 0, 0x7d1, 0, 0xf, 1, 0x7d1, 1, 0xffffffff, 0xffffffff);
    return eax;
  });
  // 008228d0: TRANSFER_RULES constructor of its kind
  def(0x008228d0, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc29894);
    eax = esi;
    return eax;
  });
  // 00823040: a new TRANSFER_RULES of its kind
  def(0x00823040, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x008228d0, ecx);
  });
  // 00823540: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x00823540, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0xc, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x10, 0x007fe700, ecx, 0x1d, 5);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6550, ecx, 0x5116fd, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6550, ecx, 0x5116fe, 1, 0);
    ecx = esi;
    m.w8(esi + 6, 1);
    m.w8(esi + 5, 1);
    m.w16(esi + 0xe, 0x7d0);
    m.w16(esi + 0x10, 0x5dc);
    eax = at(R, E - 0xc, 0x007a6520, ecx, 2);
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a7110, ecx, 2);
    eax = esi;
    return eax;
  });
  // 008235c0: minimum division sizes
  def(0x008235c0, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x5116fd, 0, 0x10, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x5116fe, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x5116ff, 0, 0xb, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x511700, 0, 0xb, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x511701, 0, 0xb, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x511702, 0x320, 0x1e, 0xffffffff);
    return eax;
  });
  // 008238d0: transfer rules (virtual setup, the year as argument)
  def(0x008238d0, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 3, 6, 5, 0x7d0, 6, 7, 6, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0x19, 5, 0x7d0, 0, 3, 7, 0x7d0, 1, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0x19, 5, 0x7d0, 0, 9, 7, 0x7d0, 1, 1, 1);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0x19, 5, 0x7d0, 0, 0x11, 7, 0x7d0, 1, 2, 2);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 1, 0x7d1, 0, 0x1e, 2, 0x7d1, 1, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 1, 0x7d1, 0, 4, 3, 0x7d1, 1, 1, 1);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 1, 0x7d1, 0, 0x1a, 3, 0x7d1, 1, 1, 1);
    return eax;
  });
  // 00823ed0: TRANSFER_RULES constructor of its kind
  def(0x00823ed0, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc29fb8);
    eax = esi;
    return eax;
  });
  // 00824360: a new TRANSFER_RULES of its kind
  def(0x00824360, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00823ed0, ecx);
  });
  // 008246b0: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x008246b0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0xc, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x10, 0x007fe700, ecx, 0x14, 0xa);
    ecx = esi;
    m.w8(esi + 0x14, 0x14);
    eax = at(R, E - 0x14, 0x007a6550, ecx, 0x522d29, 0, 0);
    ecx = m.u32(esi + 0x30);
    m.w8(esi + 6, 0);
    m.w8(esi + 5, 0);
    m.w16(esi + 0xe, 0x78a);
    m.w16(esi + 0x10, 0x5dc);
    m.w8(ecx + 0, 8);
    eax = at(R, E - 0x18, 0x00820ae0, ecx, 1, 0x522d29, 0, 0xffffffff);
    ecx = esi;
    m.w8(eax + 0x10, 3);
    m.w16(eax + 0x12, 0x4b0);
    eax = at(R, E - 0xc, 0x007a6520, ecx, 1);
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a7110, ecx, 1);
    eax = esi;
    return eax;
  });
  // 00824780: minimum division sizes
  def(0x00824780, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x522d29, 0, 0x14, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x522de7, 0, 0xa, 0xffffffff);
    return eax;
  });
  // 00824830: transfer rules (virtual setup, the year as argument)
  def(0x00824830, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 9, 0x7d0, 0, 0x1f, 0, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0x15, 3, 0x7d1, 0, 0xf, 4, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x10, 0x00806190, ecx, 0xfe0, 1);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 2, 0x12, 8, 0x7d0, 7, 0xf, 0, 0x7d1);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 4, 4, 0xffffffff);
    return eax;
  });
  // 00824ab0: TRANSFER_RULES constructor of its kind
  def(0x00824ab0, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc2a134);
    eax = esi;
    return eax;
  });
  // 00824d60: a new TRANSFER_RULES of its kind
  def(0x00824d60, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00824ab0, ecx);
  });
  // 00824d80: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x00824d80, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0xc, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x10, 0x007fe700, ecx, 0x1d, 5);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6550, ecx, 0x735c54, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6550, ecx, 0x735c55, 1, 0);
    ecx = m.u32(esi + 0x30);
    eax = 0x5dc;
    m.w8(esi + 6, 0);
    m.w8(esi + 5, 0);
    m.w16(esi + 0xe, (eax & 0xffff));
    m.w16(esi + 0x10, (eax & 0xffff));
    m.w8(ecx + 0, 8);
    eax = at(R, E - 0x20, 0x00820a40, ecx, 1, 0x18, 0xd, 0, 0, 4);
    ecx = esi;
    m.w8(eax + 0x15, 0xf);
    m.w8(eax + 0x16, 6);
    m.w8(eax + 0x17, 0x11);
    m.w8(eax + 0x18, 5);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x4b0);
    eax = at(R, E - 0xc, 0x007a6520, ecx, 1);
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a7110, ecx, 1);
    eax = esi;
    return eax;
  });
  // 00824e70: minimum division sizes
  def(0x00824e70, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x735c54, 0, 0xa, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x735c55, 0, 0x10, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x735c56, 0x31a, 8, 0xffffffff);
    return eax;
  });
  // 00825020: transfer rules (virtual setup, the year as argument)
  def(0x00825020, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0xa, 0, 0x7d1, 0, 6, 1, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 6, 0x7d0, 0, 0xd, 7, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x10, 0x00806190, ecx, 0xfe0, 1);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 2, 0xc, 5, 0x7d0, 6, 0x15, 6, 0x7d0);
    return eax;
  });
  // 00825740: TRANSFER_RULES constructor of its kind
  def(0x00825740, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc2a6e4);
    eax = esi;
    return eax;
  });
  // 00825cc0: a new TRANSFER_RULES of its kind
  def(0x00825cc0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00825740, ecx);
  });
  // 00826150: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x00826150, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x14, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0x10, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007fe700, ecx, 0xa, 0);
    ecx = esi;
    m.w8(esi + 0x14, 0x15);
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x504694, 0, 0);
    ebx = 1;
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x504696, ebx, 0);
    edi = m.u32(esi + 0x30);
    m.w8(esi + 6, (ebx & 0xff));
    m.w8(esi + 5, (ebx & 0xff));
    m.w16(esi + 0xe, 0x76c);
    m.w16(esi + 0x10, 0x5dc);
    ecx = edi;
    m.w8(edi + 0, 0x41);
    eax = at(R, E - 0x28, 0x008209a0, ecx, 0, 0, 0x22, 0x12, 0, ebx);
    ecx = edi;
    m.w8(eax + 0x15, 5);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 9);
    m.w8(eax + 0x18, 0xb);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x44c);
    eax = at(R, E - 0x28, 0x008209a0, ecx, 0, ebx, 0x22, 0x12, 0, ebx);
    ecx = edi;
    m.w8(eax + 0x15, 5);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 9);
    m.w8(eax + 0x18, 0xb);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x44c);
    eax = at(R, E - 0x28, 0x008209a0, ecx, 4, 0, 0x22, 0x12, 0, ebx);
    ecx = edi;
    m.w8(eax + 0x15, 5);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 9);
    m.w8(eax + 0x18, 0xb);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x514);
    eax = at(R, E - 0x28, 0x008209a0, ecx, 4, 0, 0x22, 0x12, 0, ebx);
    ecx = esi;
    m.w8(eax + 0x15, 5);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 9);
    m.w8(eax + 0x18, 0xb);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x514);
    eax = at(R, E - 0x14, 0x007a6520, ecx, ebx);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a7110, ecx, ebx);
    eax = esi;
    return eax;
  });
  // 00826280: minimum division sizes
  def(0x00826280, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x504694, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x504696, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x504695, 0, 0x15, 0xfffffffe);
    return eax;
  });
  // 00826560: transfer rules (virtual setup, the year as argument)
  def(0x00826560, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 6, 0x7d0, 0, 0x1f, 6, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 0, 0x7d0, 0, 0x1f, 2, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x10, 0x00806190, ecx, 0x1fe0, 1);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 7, 0x1e, 0xb, 0x7d0, 4, 7, 1, 0x7d1);
    return eax;
  });
  // 00827590: TRANSFER_RULES constructor of its kind
  def(0x00827590, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc2a9c4);
    eax = esi;
    return eax;
  });
  // 008275f0: a new TRANSFER_RULES of its kind
  def(0x008275f0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00827590, ecx);
  });
  // 00829260: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x00829260, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0xc, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x10, 0x007fe700, ecx, 0xf, 7);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6550, ecx, 0x55d281, 0, 0);
    ecx = esi;
    m.w8(esi + 6, 0);
    m.w8(esi + 5, 0);
    eax = at(R, E - 0x14, 0x007a61e0, ecx, 0xffffffff, 0xffffffff, 4);
    ecx = m.u32(esi + 0x30);
    m.w16(esi + 0xe, 0x708);
    m.w16(esi + 0x10, 0x532);
    m.w8(ecx + 0, 1);
    eax = at(R, E - 0x20, 0x008209a0, ecx, 0, 0, 0xc, 7, 0, 0x11);
    ecx = esi;
    m.w8(eax + 0x15, 0x1e);
    m.w8(eax + 0x16, 9);
    m.w8(eax + 0x17, 0x1a);
    m.w8(eax + 0x18, 2);
    m.w8(eax + 0x10, 3);
    m.w16(eax + 0x12, 0x44c);
    eax = at(R, E - 0xc, 0x007a6520, ecx, 3);
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a7110, ecx, 2);
    eax = esi;
    return eax;
  });
  // 00829330: minimum division sizes
  def(0x00829330, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x55d281, 0, 0xa, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x55d282, 0, 5, 0xffffffff);
    return eax;
  });
  // 00829840: transfer rules (virtual setup, the year as argument)
  def(0x00829840, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 1, 1, 6, 0x7d0, 1, 0x1b, 7, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 4, 6, 0xffffffff);
    m.w8(esi + 0x38, 4);
    return eax;
  });
  // 0082ab40: TRANSFER_RULES constructor of its kind
  def(0x0082ab40, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc2b108);
    eax = esi;
    return eax;
  });
  // 0082af20: a new TRANSFER_RULES of its kind
  def(0x0082af20, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x0082ab40, ecx);
  });
  // 0082bd50: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x0082bd50, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x10, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0xc, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x14, 0x007fe700, ecx, 0x1b, 0xb);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a6550, ecx, 0x52558a, 0, 0);
    edi = m.u32(esi + 0x30);
    m.w8(esi + 6, 0);
    m.w8(esi + 5, 0);
    ecx = edi;
    m.w8(edi + 0, 0x21);
    eax = at(R, E - 0x24, 0x008209a0, ecx, 0, 0, 0x16, 0xc, 0, 1);
    ecx = edi;
    m.w8(eax + 0x15, 0x12);
    m.w8(eax + 0x16, 2);
    m.w8(eax + 0x17, 0x1c);
    m.w8(eax + 0x18, 9);
    m.w8(eax + 0x10, 1);
    m.w16(eax + 0x12, 0x4b0);
    eax = at(R, E - 0x24, 0x008209a0, ecx, 3, 0, 0x16, 0xc, 0, 1);
    m.w8(eax + 0x15, 0x12);
    m.w8(eax + 0x16, 2);
    m.w8(eax + 0x17, 0x1c);
    m.w8(eax + 0x18, 9);
    m.w8(eax + 0x10, 1);
    m.w16(eax + 0x12, 0x4b0);
    eax = 0x78a;
    ecx = esi;
    m.w16(esi + 0xe, (eax & 0xffff));
    m.w16(esi + 0x10, (eax & 0xffff));
    eax = at(R, E - 0x10, 0x007a6520, ecx, 4);
    ecx = esi;
    eax = at(R, E - 0x10, 0x007a7110, ecx, 2);
    eax = esi;
    return eax;
  });
  // 0082be50: minimum division sizes
  def(0x0082be50, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x52558a, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x52558c, 0, 5, 0xffffffff);
    return eax;
  });
  // 0082bf90: transfer rules (virtual setup, the year as argument)
  def(0x0082bf90, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 1, 0x1d, 9, 0x7d0, 4, 0x1f, 0, 0x7d1);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 0xa, 0x7d0, 0, 0xf, 1, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0x10, 5, 0x7d1, 0, 0xf, 6, 0x7d1, 1, 0xffffffff, 0xffffffff);
    return eax;
  });
  // 0082c700: TRANSFER_RULES constructor of its kind
  def(0x0082c700, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc2b3ec);
    eax = esi;
    return eax;
  });
  // 0082ca60: a new TRANSFER_RULES of its kind
  def(0x0082ca60, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x0082c700, ecx);
  });
  // 0082d0e0: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x0082d0e0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0xc, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x10, 0x007fe700, ecx, 0x14, 4);
    ecx = esi;
    m.w8(esi + 0x14, 0x32);
    eax = at(R, E - 0x14, 0x007a6550, ecx, 0x55d2cd, 0, 0);
    ecx = m.u32(esi + 0x30);
    eax = 0x5dc;
    m.w8(esi + 6, 0);
    m.w8(esi + 5, 0);
    m.w16(esi + 0xe, (eax & 0xffff));
    m.w16(esi + 0x10, (eax & 0xffff));
    m.w8(ecx + 0, 0x20);
    eax = at(R, E - 0x20, 0x00820a40, ecx, 3, 0x16, 0xc, 0, 0, 4);
    ecx = esi;
    m.w8(eax + 0x15, 0xd);
    m.w8(eax + 0x16, 0xb);
    m.w8(eax + 0x17, 0xf);
    m.w8(eax + 0x18, 3);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x4b0);
    eax = at(R, E - 0xc, 0x007a6520, ecx, 2);
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a7110, ecx, 2);
    eax = esi;
    return eax;
  });
  // 0082d1c0: minimum division sizes
  def(0x0082d1c0, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x55d2cd, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x7495b9, 0, 5, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x13dbb8, 0x70, 0xa, 0xffffffff);
    return eax;
  });
  // 0082d5d0: transfer rules (virtual setup, the year as argument)
  def(0x0082d5d0, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0xf, 4, 0x7d1, 0, 0x1f, 4, 0x7d1, 6, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 9, 0x7d0, 0, 0xf, 9, 0x7d0, 6, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 4, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 3, 1, 4, 0x7d0, 3, 0x16, 7, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 1, 3, 8, 0x7d0, 3, 0xc, 0xb, 0x7d0);
    return eax;
  });
  // 0082dbc0: TRANSFER_RULES constructor of its kind
  def(0x0082dbc0, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc2b834);
    eax = esi;
    return eax;
  });
  // 0082de70: a new TRANSFER_RULES of its kind
  def(0x0082de70, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x0082dbc0, ecx);
  });
  // 0082e5b0: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x0082e5b0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x10, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0xc, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x14, 0x007fe700, ecx, 0x14, 5);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a6550, ecx, 0x1fe70, 0xffffffff, 0);
    edi = m.u32(esi + 0x30);
    m.w8(esi + 6, 0);
    m.w8(esi + 5, 0);
    m.w16(esi + 0xe, 0x78a);
    m.w16(esi + 0x10, 0x596);
    ecx = edi;
    m.w8(edi + 0, 9);
    eax = at(R, E - 0x24, 0x008209a0, ecx, 0, 0, 0x18, 0xd, 0, 1);
    ecx = edi;
    m.w8(eax + 0x15, 0x14);
    m.w8(eax + 0x16, 7);
    m.w8(eax + 0x17, 0xa);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, 3);
    m.w16(eax + 0x12, 0x76c);
    eax = at(R, E - 0x24, 0x00820a40, ecx, 1, 0x18, 0xd, 0, 0, 4);
    ecx = esi;
    m.w8(eax + 0x15, 0x14);
    m.w8(eax + 0x16, 7);
    m.w8(eax + 0x17, 0xa);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x4b0);
    eax = at(R, E - 0x10, 0x007a6520, ecx, 2);
    ecx = esi;
    eax = at(R, E - 0x10, 0x007a7110, ecx, 4);
    eax = esi;
    return eax;
  });
  // 0082e700: minimum division sizes
  def(0x0082e700, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fe70, 0, 0x11, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fe71, 0x321, 0xa, 0xffffffff);
    return eax;
  });
  // 0082eb40: transfer rules (virtual setup, the year as argument)
  def(0x0082eb40, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 5, 0x7d0, 0, 0x1f, 7, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 0, 0x7d1, 0, 0x1f, 0, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 3, 6, 5, 0x7d1, 5, 0x11, 7, 0x7d1);
    ecx = esi;
    eax = at(R, E - 0x18, 0x00808bb0, ecx, 1, 5, 0xffffffff, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x008061d0, ecx, 3, 0, 0, 0x46, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x008061d0, ecx, 1, 0, 2, 0xaa, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x008061d0, ecx, 2, 2, 3, 0x46, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x008061d0, ecx, 0, 2, 3, 0x46, 1);
    return eax;
  });
  // 0082fdd0: TRANSFER_RULES constructor of its kind
  def(0x0082fdd0, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc2bde4);
    eax = esi;
    return eax;
  });
  // 00830160: a new TRANSFER_RULES of its kind
  def(0x00830160, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x0082fdd0, ecx);
  });
  // 00830d30: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x00830d30, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0xc, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x10, 0x007fe700, ecx, 1, 6);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6550, ecx, 0x77ef20, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6550, ecx, 0x77ef21, 1, 0);
    ecx = esi;
    m.w8(esi + 6, 1);
    m.w8(esi + 5, 1);
    eax = at(R, E - 0x14, 0x007a61e0, ecx, 0xffffffff, 0xffffffff, 4);
    ecx = esi;
    m.w16(esi + 0xe, 0x78a);
    m.w16(esi + 0x10, 0x5dc);
    eax = at(R, E - 0xc, 0x007a6520, ecx, 3);
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a7110, ecx, 2);
    ecx = m.u32(esi + 0x30);
    m.w8(ecx + 0, 8);
    eax = at(R, E - 0x20, 0x00820a40, ecx, 1, 0x21, 0xc, 0, 0, 0);
    m.w8(eax + 0x15, 0xe);
    m.w8(eax + 0x16, 8);
    m.w8(eax + 0x17, 2);
    m.w8(eax + 0x18, 5);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x4b0);
    eax = esi;
    return eax;
  });
  // 00830e20: minimum division sizes
  def(0x00830e20, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x77ef20, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x77ef21, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x77f6c9, 0, 8, 0xffffffff);
    return eax;
  });
  // 00831270: transfer rules (virtual setup, the year as argument)
  def(0x00831270, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 1, 3, 5, 0x7d0, 6, 0x1b, 6, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 5, 0x7d0, 0, 7, 0xb, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 4, 5, 0x77ef20);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 4, 3, 0x77ef21);
    return eax;
  });
  // 00831cb0: TRANSFER_RULES constructor of its kind
  def(0x00831cb0, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc2c394);
    eax = esi;
    return eax;
  });
  // 008321a0: a new TRANSFER_RULES of its kind
  def(0x008321a0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00831cb0, ecx);
  });
  // 00832ac0: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x00832ac0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x14, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0x10, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007fe700, ecx, 0x14, 6);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x21325, 0, 0);
    ebx = 1;
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x21326, ebx, 0);
    edi = m.u32(esi + 0x30);
    m.w8(esi + 6, (ebx & 0xff));
    m.w8(esi + 5, (ebx & 0xff));
    ecx = edi;
    m.w8(edi + 0, 9);
    eax = at(R, E - 0x28, 0x00820a40, ecx, 0, 0x1e, 0x10, 0, 0xffffffff, 0xffffffff);
    ecx = edi;
    m.w8(eax + 0x15, 0x1e);
    m.w8(eax + 0x16, 6);
    m.w8(eax + 0x17, (ebx & 0xff));
    m.w8(eax + 0x18, 5);
    m.w8(eax + 0x10, 6);
    m.w16(eax + 0x12, 0x4b0);
    eax = at(R, E - 0x28, 0x008209a0, ecx, ebx, 0, 0x1e, 0x10, 0, ebx);
    ecx = edi;
    m.w8(eax + 0x15, 0x1e);
    m.w8(eax + 0x16, 6);
    m.w8(eax + 0x17, (ebx & 0xff));
    m.w8(eax + 0x18, 5);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x4b0);
    eax = at(R, E - 0x28, 0x008209a0, ecx, ebx, ebx, 0x1e, 0x10, 0, ebx);
    m.w8(eax + 0x15, 0x1e);
    m.w8(eax + 0x16, 6);
    m.w8(eax + 0x17, (ebx & 0xff));
    m.w8(eax + 0x18, 5);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x4b0);
    ecx = esi;
    m.w16(esi + 0x10, 0x76c);
    eax = at(R, E - 0x14, 0x007a6520, ecx, 3);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a7110, ecx, ebx);
    eax = esi;
    return eax;
  });
  // 00832bc0: minimum division sizes
  def(0x00832bc0, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x21325, 0, 0x14, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x21326, 0, 0x14, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x21327, 0, 8, 0xffffffff);
    return eax;
  });
  // 00833250: transfer rules (virtual setup, the year as argument)
  def(0x00833250, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0x14, 6, 0x7d0, 6, 4, 7, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0x14, 0xb, 0x7d0, 6, 0xc, 0, 0x7d1, 1, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0x14, 0xb, 0x7d0, 6, 9, 1, 0x7d1, 1, 1, 0x64);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 1, 0x11, 5, 0x7d1, 6, 4, 7, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x10, 0x00806190, ecx, 0x1000, 1);
    return eax;
  });
  // 00834980: TRANSFER_RULES constructor of its kind
  def(0x00834980, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc2c7e4);
    eax = esi;
    return eax;
  });
  // 00834bc0: a new TRANSFER_RULES of its kind
  def(0x00834bc0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00834980, ecx);
  });
  // 008363d0: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x008363d0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0xc, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x10, 0x007fe700, ecx, 0x14, 5);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6550, ecx, 0x21aa1, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6550, ecx, 0x21aa2, 1, 0);
    eax = 0x78a;
    ecx = esi;
    m.w8(esi + 6, 1);
    m.w8(esi + 5, 1);
    m.w16(esi + 0xe, (eax & 0xffff));
    m.w16(esi + 0x10, (eax & 0xffff));
    m.w16(esi + 0x12, 0x64f);
    eax = at(R, E - 0xc, 0x007a6520, ecx, 2);
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a7110, ecx, 1);
    ecx = m.u32(esi + 0x30);
    m.w8(ecx + 0, 8);
    eax = at(R, E - 0x20, 0x00820a40, ecx, 1, 0x1e, 0x10, 0, 0, 2);
    ecx = ((ecx & ~0xff) | (7 & 0xff)) >>> 0;
    m.w8(eax + 0x15, 5);
    m.w8(eax + 0x16, (ecx & 0xff));
    m.w8(eax + 0x17, 0xf);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, (ecx & 0xff));
    m.w16(eax + 0x12, 0x4b0);
    eax = esi;
    return eax;
  });
  // 00836480: minimum division sizes
  def(0x00836480, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x21aa1, 0, 0xa, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x21aa2, 0, 0x10, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x21aa3, 0x31e, 0x1e, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x575b24, 0x31e, 8, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x575b25, 0x31e, 8, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x575b26, 0x31e, 8, 0xffffffff);
    return eax;
  });
  // 00836870: transfer rules (virtual setup, the year as argument)
  def(0x00836870, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 5, 1, 5, 0x7d0, 6, 6, 6, 0x7d1);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0xa, 5, 0x7d0, 0, 0x1f, 7, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0xf, 0xb, 0x7d0, 0, 0xf, 1, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 3, 0xa, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x10, 0x00806190, ecx, 0x1ffc, 1);
    return eax;
  });
  // 008370e0: TRANSFER_RULES constructor of its kind
  def(0x008370e0, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc2cf08);
    eax = esi;
    return eax;
  });
  // 008373f0: a new TRANSFER_RULES of its kind
  def(0x008373f0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x008370e0, ecx);
  });
  // 00837d10: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x00837d10, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x14, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0x10, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007fe700, ecx, 0x19, 5);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x2155f, 0, 0);
    ebx = 1;
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x21560, ebx, 0);
    ecx = esi;
    m.w8(esi + 6, (ebx & 0xff));
    m.w8(esi + 5, (ebx & 0xff));
    m.w16(esi + 0xe, 0x78a);
    m.w16(esi + 0x10, 0x5fa);
    eax = at(R, E - 0x14, 0x007a7110, ecx, 2);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6520, ecx, 4);
    edi = m.u32(esi + 0x30);
    ecx = edi;
    m.w8(edi + 0, 0x21);
    eax = at(R, E - 0x28, 0x008209a0, ecx, 0, 0, 0x12, 0xa, 0, ebx);
    ebx = ((ebx & ~0xff) | (7 & 0xff)) >>> 0;
    ecx = edi;
    m.w8(eax + 0x15, 0x14);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 0xa);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, 0x4b0);
    eax = at(R, E - 0x28, 0x00820a40, ecx, 3, 0x16, 0xc, 0, 0xffffffff, 0xffffffff);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w8(eax + 0x15, 0x14);
    m.w8(eax + 0x17, 0xa);
    m.w8(eax + 0x18, 4);
    m.w16(eax + 0x12, 0x4b0);
    eax = esi;
    return eax;
  });
  // 00837df0: minimum division sizes
  def(0x00837df0, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x2155f, 0, 0xa, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x21560, 0, 0xa, 0xfffffffe);
    return eax;
  });
  // 00838260: transfer rules (virtual setup, the year as argument)
  def(0x00838260, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 1, 0xb, 5, 0x7d0, 6, 7, 6, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x10, 0x00806190, ecx, 0x1000, 1);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0xb, 5, 0x7d0, 0, 0x1f, 7, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 0, 0x7d1, 0, 0x1f, 0, 0x7d1, 1, 0xffffffff, 0xffffffff);
    return eax;
  });
  // 008389d0: TRANSFER_RULES constructor of its kind
  def(0x008389d0, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc2d4bc);
    eax = esi;
    return eax;
  });
  // 00838d30: a new TRANSFER_RULES of its kind
  def(0x00838d30, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x008389d0, ecx);
  });
  // 00839770: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x00839770, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x18, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0x14, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007fe700, ecx, 1, 6);
    ecx = esi;
    eax = at(R, E - 0x20, 0x007a6550, ecx, 0x204e1, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x20, 0x007a6550, ecx, 0x204e2, 1, 4);
    eax = 0x5dc;
    ecx = esi;
    m.w8(esi + 6, 1);
    m.w8(esi + 5, 1);
    m.w16(esi + 0xe, (eax & 0xffff));
    m.w16(esi + 0x10, (eax & 0xffff));
    eax = at(R, E - 0x18, 0x007a7110, ecx, 2);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a6520, ecx, 2);
    edi = m.u32(esi + 0x30);
    ecx = edi;
    m.w8(edi + 0, 0x21);
    eax = at(R, E - 0x24, 0x00820ae0, ecx, 0, 0x204e1, 0, 1);
    ebx = ((ebx & ~0xff) | (7 & 0xff)) >>> 0;
    ebp = 0x44c;
    ecx = edi;
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, (ebp & 0xffff));
    eax = at(R, E - 0x24, 0x00820ae0, ecx, 0, 0x57a973, 0, 1);
    ecx = edi;
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, (ebp & 0xffff));
    eax = at(R, E - 0x24, 0x00820ae0, ecx, 0, 0x57a979, 0, 1);
    ecx = edi;
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, (ebp & 0xffff));
    eax = at(R, E - 0x24, 0x00820ae0, ecx, 0, 0x57a976, 0, 1);
    ecx = edi;
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, (ebp & 0xffff));
    eax = at(R, E - 0x24, 0x00820ae0, ecx, 0, 0x57a97c, 0, 1);
    ecx = edi;
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, (ebp & 0xffff));
    eax = at(R, E - 0x2c, 0x00820a40, ecx, 3, 0x22, 0x12, 0, 0, 4);
    m.w8(eax + 0x15, 0x14);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 0xa);
    m.w8(eax + 0x18, 5);
    ebp = 0x4b0;
    ecx = edi;
    m.w8(eax + 0x10, 1);
    m.w16(eax + 0x12, (ebp & 0xffff));
    eax = at(R, E - 0x2c, 0x00820a40, ecx, 3, 0x12, 0xa, 0, 0, 4);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w16(eax + 0x12, (ebp & 0xffff));
    m.w8(eax + 0x15, 0x14);
    m.w8(eax + 0x17, 0xa);
    m.w8(eax + 0x18, 5);
    m.w8(eax + 0x10, 1);
    eax = esi;
    return eax;
  });
  // 008398d0: minimum division sizes
  def(0x008398d0, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x204e1, 0, 0x10, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x57a973, 0, 0xa, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x57a976, 0, 0xa, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x57a979, 0, 0xa, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x57a97c, 0, 0xa, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x580b9e, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x580b9f, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x57d008, 0, 0x10, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x57d004, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x57d005, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x204e3, 0, 0x50, 0xffffffff);
    return eax;
  });
  // 00839e90: transfer rules (virtual setup, the year as argument)
  def(0x00839e90, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0xa, 5, 0x7d0, 0, 0xa, 7, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0xf, 0xb, 0x7d0, 0, 0xf, 0, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x10, 0x00806190, ecx, 0xffc, 1);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 1, 0xa, 5, 0x7d1, 2, 0x1e, 6, 0x7d1);
    return eax;
  });
  // 0083bc80: TRANSFER_RULES constructor of its kind
  def(0x0083bc80, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc2e190);
    eax = esi;
    return eax;
  });
  // 0083c4c0: a new TRANSFER_RULES of its kind
  def(0x0083c4c0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x0083bc80, ecx);
  });
  // 0083cdd0: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x0083cdd0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x14, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0x10, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007fe700, ecx, 0x1e, 5);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x200d7, 0xffffffff, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x200d8, 0xffffffff, 0);
    edi = m.u32(esi + 0x30);
    m.w8(esi + 6, 1);
    m.w8(esi + 5, 1);
    m.w16(esi + 0xe, 0x65e);
    m.w16(esi + 0x10, 0x6b3);
    ecx = edi;
    m.w8(edi + 0, 0x20);
    eax = at(R, E - 0x28, 0x008209a0, ecx, 3, 0, 0x18, 0xd, 0, 1);
    ebx = ((ebx & ~0xff) | (7 & 0xff)) >>> 0;
    ecx = eax;
    m.w8(eax + 0x15, 0x14);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 0xa);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, 0x4b0);
    eax = at(R, E - 0x20, 0x00986c70, ecx, 5, 0xb, 0xf, 1);
    ecx = edi;
    eax = at(R, E - 0x28, 0x008209a0, ecx, 3, 1, 0x18, 0xd, 0, 1);
    ecx = eax;
    m.w8(eax + 0x15, 0x14);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 0xa);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, 0x4b0);
    eax = at(R, E - 0x20, 0x00986c70, ecx, 5, 0xb, 0xf, 1);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6520, ecx, 2);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a7110, ecx, 1);
    eax = esi;
    return eax;
  });
  // 0083ced0: minimum division sizes
  def(0x0083ced0, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x200d7, 0, 0x10, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x200d8, 0, 0x10, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x21369, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x2136a, 0, 0x10, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x2136b, 0, 0xf, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x2136c, 0, 0xf, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x2136d, 0, 0xf, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x2136e, 0, 0xf, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x2136f, 0, 0xf, 0xffffffff);
    return eax;
  });
  // 0083d370: transfer rules (virtual setup, the year as argument)
  def(0x0083d370, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 6, 0x7d0, 0, 0x1f, 7, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 0, 0x7d1, 0, 0x1f, 0, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x10, 0x00806190, ecx, 0x1fe0, 1);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 1, 0xa, 5, 0x7d1, 6, 0x15, 6, 0x7d1);
    m.w8(esi + 0x4a, 0);
    return eax;
  });
  // 0083db00: TRANSFER_RULES constructor of its kind
  def(0x0083db00, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc2eb98);
    eax = esi;
    return eax;
  });
  // 0083e0a0: a new TRANSFER_RULES of its kind
  def(0x0083e0a0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x0083db00, ecx);
  });
  // 0083e450: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x0083e450, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x10, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0xc, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x14, 0x007fe700, ecx, 0x1b, 0xb);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a6550, ecx, 0x1fdb6, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a6550, ecx, 0x1fdb7, 1, 0);
    edi = m.u32(esi + 0x30);
    m.w8(esi + 6, 1);
    m.w8(esi + 5, 1);
    m.w16(esi + 0xe, 0x6a4);
    m.w16(esi + 0x10, 0x76c);
    ecx = edi;
    m.w8(edi + 0, 0x21);
    eax = at(R, E - 0x24, 0x008209a0, ecx, 0, 0, 0x1c, 0xf, 0, 1);
    ecx = edi;
    m.w8(eax + 0x15, 0xb);
    m.w8(eax + 0x16, 2);
    m.w8(eax + 0x17, 4);
    m.w8(eax + 0x18, 0xa);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x4b0);
    eax = at(R, E - 0x24, 0x00820a40, ecx, 0, 0x1e, 0x10, 1, 0xffffffff, 0xffffffff);
    ecx = edi;
    m.w8(eax + 0x15, 0xb);
    m.w8(eax + 0x16, 2);
    m.w8(eax + 0x17, 4);
    m.w8(eax + 0x18, 0xa);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x4b0);
    eax = at(R, E - 0x24, 0x00820a40, ecx, 3, 0x1e, 0x10, 0, 0xffffffff, 0xffffffff);
    ecx = esi;
    m.w8(eax + 0x15, 0xb);
    m.w8(eax + 0x16, 2);
    m.w8(eax + 0x17, 4);
    m.w8(eax + 0x18, 0xa);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x4b0);
    eax = at(R, E - 0x10, 0x007a6520, ecx, 5);
    ecx = esi;
    eax = at(R, E - 0x10, 0x007a7110, ecx, 2);
    eax = esi;
    return eax;
  });
  // 0083e550: minimum division sizes
  def(0x0083e550, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fdb6, 0, 0x10, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fdb7, 0, 0x16, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fdb9, 0, 0x13, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fdbb, 0, 0xd, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fdba, 0, 0x14, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fdb8, 0, 0x13, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x7aebcf, 0, 0x14, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fdbe, 0, 0x14, 0xffffffff);
    return eax;
  });
  // 0083ed50: transfer rules (virtual setup, the year as argument)
  def(0x0083ed50, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0xf, 0xb, 0x7d0, 0, 7, 2, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 6, 0x7d0, 0, 0x1f, 7, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x10, 0x00806190, ecx, 0x1ffc, 1);
    ecx = esi;
    eax = at(R, E - 0x18, 0x00808bb0, ecx, 2, 5, 0x1fdb7, 0);
    ecx = esi;
    eax = at(R, E - 0x18, 0x00808bb0, ecx, 2, 5, 0x1fdb8, 0);
    ecx = esi;
    eax = at(R, E - 0x18, 0x00808bb0, ecx, 2, 5, 0x1fdbd, 0);
    ecx = esi;
    eax = at(R, E - 0x18, 0x00808bb0, ecx, 2, 5, 0x1fdbc, 0);
    ecx = esi;
    eax = at(R, E - 0x18, 0x00808bb0, ecx, 2, 5, 0x1fdbb, 0);
    ecx = esi;
    eax = at(R, E - 0x18, 0x00808bb0, ecx, 2, 5, 0x1fdba, 0);
    ecx = esi;
    eax = at(R, E - 0x18, 0x00808bb0, ecx, 2, 5, 0x1fdb9, 0);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 4, 0, 0x1fdb8);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 4, 0, 0x1fdbd);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 4, 0, 0x1fdbc);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 4, 0, 0x1fdbb);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 4, 0, 0x1fdba);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 4, 0, 0x1fdb9);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 1, 0x11, 0xb, 0x7d0, 6, 0x11, 2, 0x7d1);
    return eax;
  });
  // 0083f7a0: TRANSFER_RULES constructor of its kind
  def(0x0083f7a0, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc2f590);
    eax = esi;
    return eax;
  });
  // 0083fdb0: a new TRANSFER_RULES of its kind
  def(0x0083fdb0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x0083f7a0, ecx);
  });
  // 008404c0: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x008404c0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x14, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0x10, 0x007aa020, ecx);
    esi = eax;
    ebx = 1;
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a7110, ecx, ebx);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6520, ecx, 3);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007fe700, ecx, 0x1e, 5);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x1fa16, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x1fa17, ebx, 0);
    edi = m.u32(esi + 0x30);
    m.w8(esi + 6, (ebx & 0xff));
    m.w8(esi + 5, (ebx & 0xff));
    m.w16(esi + 0xe, 0x7d0);
    m.w16(esi + 0x10, 0x5dc);
    ecx = edi;
    m.w8(edi + 0, 0x21);
    eax = at(R, E - 0x28, 0x00820a40, ecx, 0, 0x12, 0xa, 0, 0xffffffff, 0xffffffff);
    ebx = ((ebx & ~0xff) | (7 & 0xff)) >>> 0;
    ecx = edi;
    m.w8(eax + 0x15, 5);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 0x1a);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, 0x4b0);
    eax = at(R, E - 0x28, 0x00820a40, ecx, 3, 0x16, 0xc, 0, 0xffffffff, 0xffffffff);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w8(eax + 0x15, 5);
    m.w8(eax + 0x17, 0x1a);
    m.w8(eax + 0x18, 4);
    m.w16(eax + 0x12, 0x4b0);
    eax = esi;
    return eax;
  });
  // 008405e0: minimum division sizes
  def(0x008405e0, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fa16, 0, 0xe, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fa17, 0, 0x12, 0xfffffffe);
    return eax;
  });
  // 00841380: TRANSFER_RULES constructor of its kind
  def(0x00841380, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc2f9dc);
    eax = esi;
    return eax;
  });
  // 008413a0: a new TRANSFER_RULES of its kind
  def(0x008413a0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00841380, ecx);
  });
  // 008420c0: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x008420c0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x14, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0x10, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007fe700, ecx, 5, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x1f95c, 0, 0);
    ebx = 1;
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x1f95d, ebx, 0);
    ecx = esi;
    m.w8(esi + 6, (ebx & 0xff));
    m.w8(esi + 5, (ebx & 0xff));
    m.w16(esi + 0xe, 0x78a);
    m.w16(esi + 0x10, 0x5dc);
    eax = at(R, E - 0x14, 0x007a6520, ecx, 4);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a7110, ecx, ebx);
    edi = m.u32(esi + 0x30);
    ecx = edi;
    m.w8(edi + 0, 0x30);
    eax = at(R, E - 0x28, 0x00820a40, ecx, 2, 0x16, 8, 2, 0, ebx);
    ecx = edi;
    m.w8(eax + 0x15, 0xf);
    m.w8(eax + 0x16, 3);
    m.w8(eax + 0x17, 0xc);
    m.w8(eax + 0x18, 0xa);
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, 0x5dc);
    eax = at(R, E - 0x28, 0x00820a40, ecx, 3, 0x18, 0xd, 0, 0, ebx);
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w8(eax + 0x15, 0xf);
    m.w8(eax + 0x16, 3);
    m.w8(eax + 0x17, 0xc);
    m.w8(eax + 0x18, 0xa);
    m.w16(eax + 0x12, 0x4b0);
    eax = esi;
    return eax;
  });
  // 008421a0: minimum division sizes
  def(0x008421a0, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1f95c, 0, 0xa, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1f95d, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1f961, 0, 0xa, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1f96b, 0, 0xa, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1f96a, 0, 6, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1f96c, 0, 0xa, 0xffffffff);
    return eax;
  });
  // 00842620: transfer rules (virtual setup, the year as argument)
  def(0x00842620, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 2, 4, 0xb, 0x7d0, 7, 0xc, 3, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 6, 0x7d0, 0, 0x1f, 6, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0xf, 0xb, 0x7d0, 0, 0xf, 0, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x008061d0, ecx, 3, 1, 0, 0x46, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x008061d0, ecx, 1, 0, 2, 0xaa, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x008061d0, ecx, 2, 2, 3, 0x46, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x008061d0, ecx, 0, 2, 3, 0x46, 0);
    ecx = esi;
    eax = at(R, E - 0x18, 0x00808bb0, ecx, 1, 5, 0xffffffff, 0);
    return eax;
  });
  // 00843f70: TRANSFER_RULES constructor of its kind
  def(0x00843f70, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc303c4);
    eax = esi;
    return eax;
  });
  // 008441e0: a new TRANSFER_RULES of its kind
  def(0x008441e0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00843f70, ecx);
  });
  // 00845720: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x00845720, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x10, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0xc, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x14, 0x007fe700, ecx, 1, 0);
    ecx = esi;
    m.w8(esi + 0x14, 6);
    eax = at(R, E - 0x18, 0x007a6550, ecx, 0x19017, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a6550, ecx, 0x1a2b7, 1, 0);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a6550, ecx, 0x1a2b8, 2, 0);
    ecx = esi;
    m.w8(esi + 6, 1);
    m.w8(esi + 5, 1);
    eax = at(R, E - 0x10, 0x007a7110, ecx, 3);
    ecx = esi;
    eax = at(R, E - 0x10, 0x007a6520, ecx, 2);
    edi = m.u32(esi + 0x30);
    ecx = edi;
    m.w8(edi + 0, 0x41);
    eax = at(R, E - 0x24, 0x00820a40, ecx, 0, 0x1e, 0x10, 0, 0, 2);
    ecx = edi;
    m.w8(eax + 0x15, 9);
    m.w8(eax + 0x16, 3);
    m.w8(eax + 0x17, 0x18);
    m.w8(eax + 0x18, 0xb);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x4b0);
    eax = at(R, E - 0x24, 0x00820a40, ecx, 4, 0x1e, 0x10, 0, 0, 2);
    m.w8(eax + 0x15, 9);
    m.w8(eax + 0x16, 3);
    m.w8(eax + 0x17, 0x18);
    m.w8(eax + 0x18, 0xb);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x4b0);
    m.w16(esi + 0xe, 0x7ee);
    m.w16(esi + 0x10, 0x640);
    eax = esi;
    return eax;
  });
  // 00845850: minimum division sizes
  def(0x00845850, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x19017, 0, 0x18, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1a2b7, 0, 0x18, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1a2b8, 0, 0x80, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1a2b2, 0, 6, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1a2b1, 0, 8, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c768, 0, 8, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x49c7f, 0, 6, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4b9ae, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c76a, 0, 0xa, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c76c, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c76e, 0, 0xa, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x49c7d, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4b9b0, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c770, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c774, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c772, 0, 0x10, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4b9b2, 0, 0xe, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c784, 0, 0xe, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c776, 0, 0xa, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4b9b6, 0, 0x10, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4b9b4, 0, 0xa, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c778, 0, 8, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c77a, 0, 0xa, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x19018, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c77c, 0, 8, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c77e, 0, 6, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4b9b8, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1901a, 0, 0x15, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c780, 0, 0xa, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c782, 0, 0xa, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1a2b4, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1a2b3, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c769, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x49c80, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4b9af, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c76b, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c76d, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c76f, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x49c7e, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4b9b1, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c771, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c775, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c773, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4b9b3, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c785, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c777, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4b9b7, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4b9b5, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c779, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c77b, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4cd6b, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c77d, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c77f, 0, 3, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4b9b9, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4cd6c, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c781, 0, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x4c783, 0, 4, 0xffffffff);
    return eax;
  });
  // 00846210: transfer rules (virtual setup, the year as argument)
  def(0x00846210, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 2, 0x19, 0xb, 0x7d0, 7, 6, 0, 0x7d1);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 0, 0x7d0, 0, 0xe, 8, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 4, 3, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x10, 0x00806190, ecx, 0x1ffc, 1);
    return eax;
  });
  // 0084ca40: TRANSFER_RULES constructor of its kind
  def(0x0084ca40, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc31790);
    eax = esi;
    return eax;
  });
  // 0084d6e0: a new TRANSFER_RULES of its kind
  def(0x0084d6e0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x0084ca40, ecx);
  });
  // 00852ab0: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x00852ab0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x10, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0xc, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x14, 0x007fe700, ecx, 5, 6);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a6550, ecx, 0x1fa6d, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a6550, ecx, 0x1fa6e, 1, 2);
    ecx = esi;
    m.w8(esi + 6, 1);
    m.w8(esi + 5, 1);
    m.w16(esi + 0xe, 0x78a);
    m.w16(esi + 0x10, 0x5dc);
    eax = at(R, E - 0x10, 0x007a6520, ecx, 2);
    ecx = esi;
    eax = at(R, E - 0x10, 0x007a7110, ecx, 1);
    edi = m.u32(esi + 0x30);
    ecx = edi;
    m.w8(edi + 0, 8);
    eax = at(R, E - 0x24, 0x008209a0, ecx, 1, 0, 0x16, 0xc, 0, 1);
    ecx = edi;
    m.w8(eax + 0x15, 0x1d);
    m.w8(eax + 0x16, 6);
    m.w8(eax + 0x17, 0x18);
    m.w8(eax + 0x18, 2);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x514);
    eax = at(R, E - 0x24, 0x008209a0, ecx, 1, 1, 0x16, 0xc, 0, 1);
    m.w8(eax + 0x15, 0x1d);
    m.w8(eax + 0x16, 6);
    m.w8(eax + 0x17, 0x18);
    m.w8(eax + 0x18, 2);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x514);
    eax = esi;
    return eax;
  });
  // 00852b90: minimum division sizes
  def(0x00852b90, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fa6d, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fbc3, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fbc4, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fadb, 0, 0xa, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fadd, 0, 0xa, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fade, 0, 0xa, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fadc, 0, 0xa, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fadf, 0, 0xa, 0xffffffff);
    return eax;
  });
  // 00852ea0: transfer rules (virtual setup, the year as argument)
  def(0x00852ea0, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 1, 0x11, 5, 0x7d0, 0, 0x1f, 7, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 0, 0x7d1, 0, 0x1f, 0, 0x7d1, 1, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 1, 0x11, 5, 0x7d0, 7, 0x16, 6, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x18, 0x00808bb0, ecx, 1, 6, 0xffffffff, 0);
    return eax;
  });
  // 00853df0: TRANSFER_RULES constructor of its kind
  def(0x00853df0, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc32310);
    eax = esi;
    return eax;
  });
  // 00854360: a new TRANSFER_RULES of its kind
  def(0x00854360, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00853df0, ecx);
  });
  // 00854f70: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x00854f70, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x14, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0x10, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007fe700, ecx, 0x14, 5);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x1fcee, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x71277, 1, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x71279, 2, 3);
    ecx = esi;
    m.w8(esi + 6, 1);
    m.w8(esi + 5, 1);
    m.w16(esi + 0xe, 0x7d0);
    m.w16(esi + 0x10, 0x5dc);
    eax = at(R, E - 0x14, 0x007a6520, ecx, 4);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a7110, ecx, 1);
    edi = m.u32(esi + 0x30);
    ecx = edi;
    m.w8(edi + 0, 0x60);
    eax = at(R, E - 0x28, 0x008209a0, ecx, 0x40, 0, 0x22, 0x12, 3, 1);
    ebx = ((ebx & ~0xff) | (0xa & 0xff)) >>> 0;
    ecx = edi;
    m.w8(eax + 0x15, (ebx & 0xff));
    m.w8(eax + 0x16, 7);
    m.w8(eax + 0x17, (ebx & 0xff));
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, 1);
    m.w16(eax + 0x12, 0x4b0);
    eax = at(R, E - 0x28, 0x00820a40, ecx, 3, 0x18, 0xd, 2, 0xffffffff, 0xffffffff);
    m.w8(eax + 0x15, (ebx & 0xff));
    m.w8(eax + 0x17, (ebx & 0xff));
    m.w8(eax + 0x16, 7);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, 1);
    m.w16(eax + 0x12, 0x4b0);
    eax = esi;
    return eax;
  });
  // 00855060: minimum division sizes
  def(0x00855060, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fcee, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x71277, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x71d97, 0, 0x11, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x71d98, 0, 0x11, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x71d99, 0, 0x11, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fce5, 0xffffffff, 0xa, 0xffffffff);
    return eax;
  });
  // 00855b70: TRANSFER_RULES constructor of its kind
  def(0x00855b70, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc32a40);
    eax = esi;
    return eax;
  });
  // 00856310: a new TRANSFER_RULES of its kind
  def(0x00856310, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00855b70, ecx);
  });
  // 00856640: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x00856640, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x14, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0x10, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007fe700, ecx, 0x1b, 0xb);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x1901c, 0, 0);
    ebx = 1;
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x1c2e0, ebx, 0);
    ecx = esi;
    m.w8(esi + 6, (ebx & 0xff));
    m.w8(esi + 5, (ebx & 0xff));
    m.w16(esi + 0xe, 0x7d0);
    m.w16(esi + 0x10, 0x5dc);
    eax = at(R, E - 0x14, 0x007a6520, ecx, ebx);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a7110, ecx, 2);
    edi = m.u32(esi + 0x30);
    ecx = edi;
    m.w8(edi + 0, 0x21);
    eax = at(R, E - 0x28, 0x008209a0, ecx, 0, 0, 0x18, 0xd, 0, ebx);
    ebx = ((ebx & ~0xff) | (0xf & 0xff)) >>> 0;
    ecx = edi;
    m.w8(eax + 0x15, 0x17);
    m.w8(eax + 0x16, 2);
    m.w8(eax + 0x17, (ebx & 0xff));
    m.w8(eax + 0x18, 0xb);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x4b0);
    eax = at(R, E - 0x28, 0x00820a40, ecx, 0, 0x18, 0xd, 0, 0, 4);
    ecx = edi;
    m.w8(eax + 0x15, 0x17);
    m.w8(eax + 0x16, 2);
    m.w8(eax + 0x17, (ebx & 0xff));
    m.w8(eax + 0x18, 0xb);
    m.w8(eax + 0x10, 3);
    m.w16(eax + 0x12, 0x76c);
    eax = at(R, E - 0x28, 0x00820a40, ecx, 3, 0x18, 0xd, 0, 0, 4);
    m.w8(eax + 0x17, (ebx & 0xff));
    m.w8(eax + 0x15, 8);
    m.w8(eax + 0x16, 2);
    m.w8(eax + 0x18, 0xb);
    m.w8(eax + 0x10, 3);
    m.w16(eax + 0x12, 0x76c);
    eax = esi;
    return eax;
  });
  // 00856750: minimum division sizes
  def(0x00856750, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1901c, 0, 0x10, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1c2e0, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1a336, 0x74, 0x2f, 0xffffffff);
    return eax;
  });
  // 00856ea0: transfer rules (virtual setup, the year as argument)
  def(0x00856ea0, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 1, 0x15, 0xb, 0x7d0, 7, 0xb, 2, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 4, 5, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0x16, 2, 0x7d0, 0, 0x1a, 5, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0x16, 7, 0x7d0, 0, 0x19, 9, 0x7d0, 1, 0xffffffff, 0xffffffff);
    return eax;
  });
  // 00857b50: TRANSFER_RULES constructor of its kind
  def(0x00857b50, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc3315c);
    eax = esi;
    return eax;
  });
  // 00857dd0: a new TRANSFER_RULES of its kind
  def(0x00857dd0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00857b50, ecx);
  });
  // 00859220: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x00859220, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0xc, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x10, 0x007fe700, ecx, 0x1e, 5);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6550, ecx, 0x1fbc1, 0, 0);
    ecx = esi;
    m.w8(esi + 6, 0);
    m.w8(esi + 5, 0);
    m.w16(esi + 0xe, 0x7d0);
    m.w16(esi + 0x10, 0x5dc);
    eax = at(R, E - 0xc, 0x007a6520, ecx, 1);
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a7110, ecx, 2);
    ecx = m.u32(esi + 0x30);
    m.w8(esi + 0x14, 0x28);
    m.w8(ecx + 0, 0x40);
    eax = at(R, E - 0x20, 0x008209a0, ecx, 4, 0, 0x18, 0xd, 0, 1);
    m.w8(eax + 0x15, 0x17);
    m.w8(eax + 0x16, 8);
    m.w8(eax + 0x17, 0x12);
    m.w8(eax + 0x18, 2);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x4b0);
    eax = esi;
    return eax;
  });
  // 00859310: minimum division sizes
  def(0x00859310, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    ecx = a2;
    eax = at(R, E - 0x14, 0x007a1ee0, ecx, 0x1fbc1, 0, 0xd, 0xfffffffe);
    return eax;
  });
  // 00859450: transfer rules (virtual setup, the year as argument)
  def(0x00859450, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 2, 4, 5, 0x7d0, 6, 9, 2, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 2, 4, 5, 0x7d0, 6, 0x1d, 8, 0x7d1);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 4, 4, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x00808bb0, ecx, 2, 3, 0x1fbc1, 0);
    ecx = esi;
    eax = at(R, E - 0x18, 0x00808bb0, ecx, 2, 5, 0xffffffff, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x008061d0, ecx, 3, 0, 4, 0xa, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x008061d0, ecx, 2, 2, 4, 0xa, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x008061d0, ecx, 0, 2, 4, 0xa, 0);
    return eax;
  });
  // 00859c70: TRANSFER_RULES constructor of its kind
  def(0x00859c70, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc3343c);
    eax = esi;
    return eax;
  });
  // 00859cd0: a new TRANSFER_RULES of its kind
  def(0x00859cd0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00859c70, ecx);
  });
  // 0085a920: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x0085a920, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x18, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0x14, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007fe700, ecx, 0x14, 5);
    ecx = esi;
    eax = at(R, E - 0x20, 0x007a6550, ecx, 0x1fbe7, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x20, 0x007a6550, ecx, 0x1fbe8, 1, 0);
    ecx = esi;
    eax = at(R, E - 0x20, 0x007a6550, ecx, 0x23e4f, 2, 0);
    ebp = 0x78a;
    ecx = esi;
    m.w8(esi + 6, 2);
    m.w8(esi + 5, 2);
    m.w16(esi + 0xe, (ebp & 0xffff));
    m.w16(esi + 0x10, 0x5dc);
    eax = at(R, E - 0x20, 0x007a61e0, ecx, 0xffffffff, 0xffffffff, 1);
    edi = m.u32(esi + 0x30);
    ecx = edi;
    m.w8(edi + 0, 0x21);
    eax = at(R, E - 0x2c, 0x008209a0, ecx, 0, 0, 0x1e, 0x10, 0, 1);
    ebx = ((ebx & ~0xff) | (7 & 0xff)) >>> 0;
    ecx = edi;
    m.w8(eax + 0x15, 0x14);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 0xa);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, 6);
    m.w16(eax + 0x12, (ebp & 0xffff));
    m.w8(eax + 0x23, 2);
    eax = at(R, E - 0x2c, 0x008209a0, ecx, 0, 1, 0x16, 0xc, 0, 1);
    ecx = edi;
    m.w8(eax + 0x15, 0x14);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 0xa);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, 6);
    m.w16(eax + 0x12, (ebp & 0xffff));
    m.w8(eax + 0x23, 2);
    eax = at(R, E - 0x2c, 0x008209a0, ecx, 0, 2, 0x16, 0xc, 0, 1);
    m.w8(eax + 0x15, 0x14);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 0xa);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, 6);
    m.w16(eax + 0x12, (ebp & 0xffff));
    m.w8(eax + 0x23, 2);
    ecx = edi;
    eax = at(R, E - 0x2c, 0x008209a0, ecx, 3, 0, 0x1e, 0x10, 0, 1);
    ebp = 0x4b0;
    ecx = edi;
    m.w8(eax + 0x15, 0x14);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 0xa);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, (ebp & 0xffff));
    m.w8(eax + 0x23, 2);
    eax = at(R, E - 0x2c, 0x008209a0, ecx, 3, 1, 0x16, 0xc, 0, 1);
    ecx = edi;
    m.w8(eax + 0x15, 0x14);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 0xa);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, (ebp & 0xffff));
    m.w8(eax + 0x23, 2);
    eax = at(R, E - 0x2c, 0x008209a0, ecx, 3, 2, 0x16, 0xc, 0, 1);
    ecx = esi;
    m.w8(eax + 0x15, 0x14);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 0xa);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, (ebp & 0xffff));
    m.w8(eax + 0x23, 2);
    eax = at(R, E - 0x18, 0x007a6520, ecx, 2);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a7110, ecx, 1);
    eax = esi;
    return eax;
  });
  // 0085aae0: minimum division sizes
  def(0x0085aae0, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fbe7, 0, 0x10, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fbe8, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x23e4f, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fbe9, 0, 0x20, 0xfffffffe);
    return eax;
  });
  // 0085b570: transfer rules (virtual setup, the year as argument)
  def(0x0085b570, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 6, 0x7d0, 0, 0x1f, 7, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 0, 0x7d1, 0, 0x1f, 0, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x10, 0x00806190, ecx, 0x1ffc, 1);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x008061d0, ecx, 3, 1, 0, 0x46, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x008061d0, ecx, 1, 0, 2, 0xaa, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x008061d0, ecx, 2, 2, 3, 0x46, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x008061d0, ecx, 0, 2, 3, 0x46, 1);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 1, 6, 4, 0x7d1, 6, 0x12, 7, 0x7d1);
    return eax;
  });
  // 0085cbe0: TRANSFER_RULES constructor of its kind
  def(0x0085cbe0, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc33f8c);
    eax = esi;
    return eax;
  });
  // 0085cea0: a new TRANSFER_RULES of its kind
  def(0x0085cea0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x0085cbe0, ecx);
  });
  // 0085ec50: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x0085ec50, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x14, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0x10, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007fe700, ecx, 0x14, 5);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x1fa72, 0, 0);
    ebx = 1;
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x1fa73, ebx, 0);
    ecx = esi;
    m.w8(esi + 6, (ebx & 0xff));
    m.w8(esi + 5, (ebx & 0xff));
    m.w16(esi + 0xe, 0x7d0);
    m.w16(esi + 0x10, 0x5dc);
    eax = at(R, E - 0x14, 0x007a6520, ecx, 2);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a7110, ecx, 2);
    edi = m.u32(esi + 0x30);
    ecx = edi;
    m.w8(edi + 0, 0x40);
    eax = B.withRegs(R, { esi, edi }, () => at(R, E - 0x20, 0x00820ae0, ecx, 4, 0x1fa72, 0, 0xffffffff));
    ecx = edi;
    m.w8(eax + 0x14, (ebx & 0xff));
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, 0xffff);
    // W1-DS2: the second call too (esi, edi unchanged): 007a61e0 below
    // copies the high byte of this saved esi (the whole load showed it)
    eax = B.withRegs(R, { esi, edi }, () => at(R, E - 0x20, 0x00820ae0, ecx, 4, 0x1fa73, 0, 0xffffffff));
    ecx = esi;
    m.w8(eax + 0x14, (ebx & 0xff));
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, 0xffff);
    eax = at(R, E - 0x1c, 0x007a61e0, ecx, 0xf, ebx, 0);
    eax = esi;
    return eax;
  });
  // 0085ed20: minimum division sizes
  def(0x0085ed20, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fa72, 0, 0x10, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fa73, 0, 0x10, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0xa87ae, 0, 0x12, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1fa74, 0, 0x46, 0xffffffff);
    return eax;
  });
  // 0085f240: transfer rules (virtual setup, the year as argument)
  def(0x0085f240, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 6, 0x7d0, 0, 0x1f, 6, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 0, 0x7d1, 0, 0x1f, 0, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 3, 5, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x00808bb0, ecx, 2, 5, 0xffffffff, 0);
    ecx = esi;
    eax = at(R, E - 0x10, 0x00806190, ecx, 0x1fe0, 1);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 6, 1, 5, 0x7d1, 5, 0x1a, 6, 0x7d1);
    return eax;
  });
  // 0085fc80: TRANSFER_RULES constructor of its kind
  def(0x0085fc80, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc3453c);
    eax = esi;
    return eax;
  });
  // 0085fd00: a new TRANSFER_RULES of its kind
  def(0x0085fd00, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x0085fc80, ecx);
  });
  // 00860aa0: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x00860aa0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x14, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0x10, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007fe700, ecx, 0x14, 5);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x10, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x11, 1, 0);
    ebx = 2;
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x12, ebx, 0);
    eax = 0x7d0;
    ecx = esi;
    m.w8(esi + 6, (ebx & 0xff));
    m.w8(esi + 5, (ebx & 0xff));
    m.w16(esi + 0xe, (eax & 0xffff));
    m.w16(esi + 0x10, (eax & 0xffff));
    m.w16(esi + 0x12, 0x5dc);
    eax = at(R, E - 0x14, 0x007a7110, ecx, 1);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6520, ecx, 4);
    edi = m.u32(esi + 0x30);
    ecx = edi;
    m.w8(edi + 0, 0x21);
    eax = at(R, E - 0x28, 0x00820a40, ecx, 3, 0x1a, 0xe, 3, 0, ebx);
    ecx = edi;
    m.w8(eax + 0x15, 0xa);
    m.w8(eax + 0x16, 8);
    m.w8(eax + 0x17, 0x1c);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, 1);
    m.w16(eax + 0x12, 0x514);
    m.w8(eax + 0x20, 4);
    m.w8(eax + 0x21, (ebx & 0xff));
    m.w8(eax + 0x22, 1);
    m.w8(eax + 0x23, (ebx & 0xff));
    eax = at(R, E - 0x28, 0x00820a40, ecx, 0, 0x26, 0x14, 3, 0xffffffff, 0xffffffff);
    m.w8(eax + 0x21, (ebx & 0xff));
    m.w8(eax + 0x23, (ebx & 0xff));
    m.w8(eax + 0x15, 0xa);
    m.w8(eax + 0x16, 8);
    m.w8(eax + 0x17, 0x1c);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x5dc);
    m.w8(eax + 0x20, 4);
    m.w8(eax + 0x22, 1);
    eax = esi;
    return eax;
  });
  // 00860ba0: minimum division sizes
  def(0x00860ba0, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x10, 0, 0x14, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x11, 0, 0x14, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x12, 0, 0x14, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x14, 0, 0x7d, 0xffffffff);
    return eax;
  });
  // 008612f0: transfer rules (virtual setup, the year as argument)
  def(0x008612f0, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 3, 6, 5, 0x7d0, 0, 0x1f, 7, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 0, 0x7d1, 0, 0x1f, 0, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 6, 1, 5, 0x7d1, 6, 0xe, 6, 0x7d1);
    ecx = esi;
    eax = at(R, E - 0x10, 0x00806190, ecx, 0x1000, 1);
    return eax;
  });
  // 008622b0: TRANSFER_RULES constructor of its kind
  def(0x008622b0, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc35098);
    eax = esi;
    return eax;
  });
  // 00862ac0: a new TRANSFER_RULES of its kind
  def(0x00862ac0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x008622b0, ecx);
  });
  // 00863a00: transfer rules (virtual setup, the year as argument)
  def(0x00863a00, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 2, 0x1c, 4, 0x7d1, 7, 0x16, 6, 0x7d1);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 5, 0xa, 0x7d0, 0, 0x1f, 2, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 6, 0x7d0, 0, 0x1f, 7, 0x7d0, 1, 0xffffffff, 0xffffffff);
    return eax;
  });
  // 00864000: TRANSFER_RULES constructor of its kind
  def(0x00864000, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc357b4);
    eax = esi;
    return eax;
  });
  // 00864740: a new TRANSFER_RULES of its kind
  def(0x00864740, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00864000, ecx);
  });
  // 00864c50: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x00864c50, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x10, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0xc, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x14, 0x007fe700, ecx, 0x1b, 0xb);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a6550, ecx, 0x32, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a6550, ecx, 0x34, 1, 0);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a6550, ecx, 0x1eff6, 2, 6);
    ecx = esi;
    m.w8(esi + 6, 1);
    m.w8(esi + 5, 1);
    m.w16(esi + 0xe, 0x78a);
    m.w16(esi + 0x10, 0x5dc);
    eax = at(R, E - 0x10, 0x007a6520, ecx, 1);
    ecx = esi;
    eax = at(R, E - 0x10, 0x007a7110, ecx, 2);
    edi = m.u32(esi + 0x30);
    ecx = edi;
    m.w8(edi + 0, 0x21);
    eax = at(R, E - 0x24, 0x00820a40, ecx, 0, 0x16, 0xc, 0, 0xffffffff, 0xffffffff);
    ecx = edi;
    m.w8(eax + 0x15, 8);
    m.w8(eax + 0x16, 3);
    m.w8(eax + 0x17, 5);
    m.w8(eax + 0x18, 0xa);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x4b0);
    eax = at(R, E - 0x24, 0x00820a40, ecx, 3, 0x16, 0xc, 0, 0xffffffff, 0xffffffff);
    m.w8(eax + 0x15, 8);
    m.w8(eax + 0x16, 3);
    m.w8(eax + 0x17, 5);
    m.w8(eax + 0x18, 0xa);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x4b0);
    eax = esi;
    return eax;
  });
  // 00864d30: minimum division sizes
  def(0x00864d30, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x32, 0, 0xe, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x34, 0, 0x10, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x35, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x36, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x37, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x38, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x39, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x3a, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x61a859, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x61a85a, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x61a85b, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x61a85c, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x61a85d, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x61a85e, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x61a85f, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x61a860, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x61a861, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x61a862, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x61a863, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x61a864, 0, 0xc, 0xfffffffe);
    return eax;
  });
  // 00865140: transfer rules (virtual setup, the year as argument)
  def(0x00865140, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 5, 0xa, 0x7d0, 0, 0x1f, 2, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 6, 0x7d0, 0, 0x1f, 7, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x10, 0x00806190, ecx, 0x1fe0, 1);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 2, 0xc, 0xa, 0x7d0, 7, 1, 3, 0x7d1);
    return eax;
  });
  // 008665e0: TRANSFER_RULES constructor of its kind
  def(0x008665e0, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc361bc);
    eax = esi;
    return eax;
  });
  // 00866e20: a new TRANSFER_RULES of its kind
  def(0x00866e20, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x008665e0, ecx);
  });
  // 00867e60: minimum division sizes
  def(0x00867e60, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1d, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1e, 0, 0x13, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x13dbb8, 0x310, 0x8c, 0xffffffff);
    return eax;
  });
  // 00868290: transfer rules (virtual setup, the year as argument)
  def(0x00868290, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 2, 0x19, 5, 0x7d0, 6, 0x12, 7, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x10, 0x00806190, ecx, 0x1ffc, 1);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 7, 0x19, 5, 0x7d0, 0, 0x1f, 7, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 0, 0x7d0, 0, 0x1f, 0, 0x7d0, 1, 0xffffffff, 0xffffffff);
    return eax;
  });
  // 00868e20: TRANSFER_RULES constructor of its kind
  def(0x00868e20, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc3676c);
    eax = esi;
    return eax;
  });
  // 00869900: a new TRANSFER_RULES of its kind
  def(0x00869900, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00868e20, ecx);
  });
  // 00869e60: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x00869e60, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0xc, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x10, 0x007fe700, ecx, 0xa, 6);
    ecx = esi;
    m.w8(esi + 0x14, 0x23);
    eax = at(R, E - 0x14, 0x007a6550, ecx, 0x43, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6550, ecx, 0x44, 1, 0);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6550, ecx, 0x1d903, 2, 4);
    eax = 0x76c;
    ecx = esi;
    m.w8(esi + 6, 1);
    m.w8(esi + 5, 1);
    m.w16(esi + 0xe, (eax & 0xffff));
    m.w16(esi + 0x10, (eax & 0xffff));
    m.w16(esi + 0x12, (eax & 0xffff));
    eax = at(R, E - 0xc, 0x007a7110, ecx, 2);
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a6520, ecx, 3);
    ecx = m.u32(esi + 0x30);
    m.w8(ecx + 0, 8);
    eax = at(R, E - 0x20, 0x00820a40, ecx, 1, 0x18, 0xd, 0, 0xffffffff, 0xffffffff);
    ecx = ((ecx & ~0xff) | (7 & 0xff)) >>> 0;
    m.w8(eax + 0x15, 0x14);
    m.w8(eax + 0x16, (ecx & 0xff));
    m.w8(eax + 0x17, 0xa);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, (ecx & 0xff));
    m.w16(eax + 0x12, 0x4b0);
    eax = esi;
    return eax;
  });
  // 00869f80: minimum division sizes
  def(0x00869f80, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x43, 0, 0x14, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x44, 0, 0x16, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x45, 0, 0x14, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x46, 0, 0x14, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x47, 0, 0x14, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x48, 0, 0x14, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1c178, 0, 0x32, 0xffffffff);
    return eax;
  });
  // 0086a280: transfer rules (virtual setup, the year as argument)
  def(0x0086a280, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 1, 1, 6, 0x7d1, 7, 0x19, 7, 0x7d1);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0x1e, 5, 0x7d0, 0, 0x1f, 7, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 0xb, 0x7d0, 0, 1, 0, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 3, 0, 0x1d903);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 3, 4, 0x43);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 3, 2, 0x44);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 3, 2, 0x45);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 3, 2, 0x46);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 3, 2, 0x47);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 3, 2, 0x48);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 5, 0, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x10, 0x00806190, ecx, 0x1000, 1);
    return eax;
  });
  // 0086c180: TRANSFER_RULES constructor of its kind
  def(0x0086c180, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc37024);
    eax = esi;
    return eax;
  });
  // 0086cae0: a new TRANSFER_RULES of its kind
  def(0x0086cae0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x0086c180, ecx);
  });
  // 0086d540: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x0086d540, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x10, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0xc, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x14, 0x007fe700, ecx, 0x1b, 0xb);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a6550, ecx, 0x1ff73, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a6550, ecx, 0x20036, 1, 0);
    edi = m.u32(esi + 0x30);
    m.w8(esi + 6, 1);
    m.w8(esi + 5, 1);
    ecx = edi;
    m.w8(edi + 0, 9);
    eax = at(R, E - 0x24, 0x00820a40, ecx, 0, 0x1e, 0x1e, 1, 0, 1);
    ecx = edi;
    m.w8(eax + 0x15, 0x12);
    m.w8(eax + 0x16, 4);
    m.w8(eax + 0x17, 0xc);
    m.w8(eax + 0x18, 9);
    m.w8(eax + 0x10, 1);
    m.w16(eax + 0x12, 0x4b0);
    m.w8(eax + 0x23, 0);
    eax = at(R, E - 0x24, 0x00820a40, ecx, 1, 0x1e, 0x1e, 1, 0, 1);
    m.w8(eax + 0x15, 0x1a);
    m.w8(eax + 0x16, 3);
    m.w8(eax + 0x17, 0x19);
    m.w8(eax + 0x18, 9);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x4b0);
    m.w8(eax + 0x23, 0);
    ecx = esi;
    m.w16(esi + 0x10, 0x5fa);
    m.w16(esi + 0xe, 0x78a);
    eax = at(R, E - 0x10, 0x007a7110, ecx, 2);
    ecx = esi;
    eax = at(R, E - 0x10, 0x007a6520, ecx, 3);
    eax = esi;
    return eax;
  });
  // 0086d690: minimum division sizes
  def(0x0086d690, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1ff73, 0, 0xc, 0xf);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x20036, 0, 0xe, 0x12);
    return eax;
  });
  // 0086da40: transfer rules (virtual setup, the year as argument)
  def(0x0086da40, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0x1f, 0xb, 0x7d0, 0, 0x16, 1, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 0x1a, 6, 0x7d0, 0, 0x1f, 7, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 2, 3, 0xb, 0x7d0, 7, 0xb, 2, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 4, 4, 0xffffffff);
    m.w8(esi + 0x4a, 0);
    return eax;
  });
  // 0086e930: TRANSFER_RULES constructor of its kind
  def(0x0086e930, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc3773c);
    eax = esi;
    return eax;
  });
  // 0086f1a0: a new TRANSFER_RULES of its kind
  def(0x0086f1a0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x0086e930, ecx);
  });
  // 0086fba0: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x0086fba0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x14, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0x10, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007fe700, ecx, 0x14, 5);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x3c, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x3d, 1, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x1eff4, 2, 3);
    ecx = esi;
    m.w8(esi + 6, 1);
    m.w8(esi + 5, 1);
    eax = at(R, E - 0x1c, 0x007a61e0, ecx, 1, 0, 0);
    ecx = esi;
    m.w16(esi + 0xe, 0x76c);
    m.w16(esi + 0x10, 0x640);
    eax = at(R, E - 0x14, 0x007a6520, ecx, 5);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a7110, ecx, 2);
    edi = m.u32(esi + 0x30);
    ecx = edi;
    m.w8(edi + 0, 8);
    eax = at(R, E - 0x28, 0x008209a0, ecx, 1, 0, 0x18, 0xd, 4, 1);
    ebx = ((ebx & ~0xff) | (7 & 0xff)) >>> 0;
    ecx = edi;
    m.w8(eax + 0x23, 0);
    m.w8(eax + 0x15, 0x14);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 0xa);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, 0x4b0);
    eax = at(R, E - 0x28, 0x00820a40, ecx, 1, 0x18, 0xd, 4, 0, 4);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w8(eax + 0x23, 0);
    m.w8(eax + 0x15, 0x14);
    m.w8(eax + 0x17, 0xa);
    m.w8(eax + 0x18, 4);
    m.w16(eax + 0x12, 0x4b0);
    eax = esi;
    return eax;
  });
  // 0086fcf0: minimum division sizes
  def(0x0086fcf0, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x3c, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x3d, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x3e, 0, 0x13, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x3f, 0, 0x14, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x40, 0, 0x13, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x41, 0, 0x50, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x13dbb8, 0x314, 0x50, 0xffffffff);
    return eax;
  });
  // 008700d0: transfer rules (virtual setup, the year as argument)
  def(0x008700d0, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 1, 0x1c, 4, 0x7d1, 6, 0x13, 7, 0x7d1);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 6, 0x7d0, 0, 0x1f, 7, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 0, 0x7d1, 0, 0x1f, 0, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 3, 6, 0x3c);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 3, 5, 0x3d);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 3, 2, 0x1eff4);
    return eax;
  });
  // 00870c70: TRANSFER_RULES constructor of its kind
  def(0x00870c70, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc37fc8);
    eax = esi;
    return eax;
  });
  // 008717f0: a new TRANSFER_RULES of its kind
  def(0x008717f0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00870c70, ecx);
  });
  // 00871e40: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x00871e40, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x14, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0x10, 0x007aa020, ecx);
    esi = eax;
    ebx = 1;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007fe700, ecx, ebx, 7);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x19015, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x19016, ebx, 0);
    edi = m.u32(esi + 0x30);
    m.w8(esi + 6, (ebx & 0xff));
    m.w8(esi + 5, (ebx & 0xff));
    ecx = edi;
    m.w8(edi + 0, (ebx & 0xff));
    eax = at(R, E - 0x28, 0x008209a0, ecx, 0, 0, 0x26, 0x14, 0, ebx);
    ecx = eax;
    m.w8(eax + 0x15, 0x1e);
    m.w8(eax + 0x16, 6);
    m.w8(eax + 0x17, 0x18);
    m.w8(eax + 0x18, 5);
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, 0x4b0);
    eax = at(R, E - 0x20, 0x00986c70, ecx, 4, 0xb, 0x11, ebx);
    ecx = edi;
    eax = at(R, E - 0x28, 0x008209a0, ecx, 0, ebx, 0x26, 0x14, 0, ebx);
    ecx = eax;
    m.w8(eax + 0x15, 5);
    m.w8(eax + 0x16, 7);
    m.w8(eax + 0x17, 0x18);
    m.w8(eax + 0x18, 5);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x4b0);
    eax = at(R, E - 0x20, 0x00986c70, ecx, 0x16, 0xb, 0x1e, 0);
    ecx = esi;
    m.w16(esi + 0x10, 0x76c);
    eax = at(R, E - 0x14, 0x007a6520, ecx, 2);
    m.w8(esi + 6, (ebx & 0xff));
    m.w8(esi + 5, (ebx & 0xff));
    eax = esi;
    return eax;
  });
  // 00871f70: minimum division sizes
  def(0x00871f70, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x19015, 0, 0x14, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x19016, 0, 0x14, 0xfffffffe);
    return eax;
  });
  // 00872460: transfer rules (virtual setup, the year as argument)
  def(0x00872460, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 2, 8, 6, 0x7d0, 7, 0x1d, 6, 0x7d0, 1, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 1, 3, 0xb, 0x7d0, 7, 0x11, 1, 0x7d1, 2, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 2, 8, 6, 0x7d0, 6, 4, 7, 0x7d0, 1, 1, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 1, 3, 0xb, 0x7d0, 7, 0x11, 1, 0x7d1, 2, 1, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 1, 0x17, 6, 0x7d1, 7, 6, 7, 0x7d0);
    return eax;
  });
  // 00873350: TRANSFER_RULES constructor of its kind
  def(0x00873350, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc382ac);
    eax = esi;
    return eax;
  });
  // 008733f0: a new TRANSFER_RULES of its kind
  def(0x008733f0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00873350, ecx);
  });
  // 008747b0: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x008747b0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0xc, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x10, 0x007fe700, ecx, 0x14, 5);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6550, ecx, 0x16, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6550, ecx, 0x17, 1, 0);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6550, ecx, 0x23e0d, 2, 2);
    eax = 0x708;
    ecx = esi;
    m.w8(esi + 6, 1);
    m.w8(esi + 5, 1);
    m.w16(esi + 0xe, (eax & 0xffff));
    m.w16(esi + 0x10, (eax & 0xffff));
    eax = at(R, E - 0xc, 0x007a7110, ecx, 1);
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a6520, ecx, 6);
    ecx = m.u32(esi + 0x30);
    m.w8(ecx + 0, 8);
    eax = at(R, E - 0x20, 0x00820a40, ecx, 1, 0x16, 0xe, 0, 0, 4);
    ecx = ((ecx & ~0xff) | (7 & 0xff)) >>> 0;
    m.w8(eax + 0x15, 0xc);
    m.w8(eax + 0x16, (ecx & 0xff));
    m.w8(eax + 0x17, 0x13);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, (ecx & 0xff));
    m.w16(eax + 0x12, 0x4b0);
    m.w8(esi + 0x14, 0x2a);
    eax = esi;
    return eax;
  });
  // 00874870: minimum division sizes
  def(0x00874870, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x16, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x17, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1a, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1b, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x84c062, 0, 0xa, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x84c061, 0, 0xa, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x84c063, 0, 0xa, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x84c069, 0, 0xa, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x84c06a, 0, 0xa, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x84c068, 0, 0xa, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x84c067, 0, 0xa, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x84c066, 0, 0xa, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x84c065, 0, 0xa, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x84c064, 0, 0xa, 0xffffffff);
    return eax;
  });
  // 00874ca0: transfer rules (virtual setup, the year as argument)
  def(0x00874ca0, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 1, 0xb, 5, 0x7d0, 7, 0xc, 7, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 3, 8, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 6, 0x7d0, 0, 0x1f, 7, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 0, 0x7d1, 0, 0x1f, 0, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x10, 0x00806190, ecx, 0x1000, 1);
    return eax;
  });
  // 00875e20: TRANSFER_RULES constructor of its kind
  def(0x00875e20, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc38e18);
    eax = esi;
    return eax;
  });
  // 00876620: a new TRANSFER_RULES of its kind
  def(0x00876620, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00875e20, ecx);
  });
  // 00876be0: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x00876be0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0xc, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x10, 0x007fe700, ecx, 0xa, 5);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6550, ecx, 0x200a2, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6550, ecx, 0x200a3, 1, 2);
    ecx = esi;
    m.w8(esi + 6, 1);
    m.w8(esi + 5, 1);
    m.w16(esi + 0xe, 0x7d0);
    m.w16(esi + 0x10, 0x5dc);
    eax = at(R, E - 0xc, 0x007a7110, ecx, 1);
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a6520, ecx, 1);
    ecx = m.u32(esi + 0x30);
    m.w8(ecx + 0, 8);
    eax = at(R, E - 0x20, 0x00820a40, ecx, 1, 0x18, 0xd, 0, 0, 4);
    ecx = ((ecx & ~0xff) | (7 & 0xff)) >>> 0;
    m.w8(eax + 0x15, 0x14);
    m.w8(eax + 0x16, (ecx & 0xff));
    m.w8(eax + 0x17, 0xa);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, (ecx & 0xff));
    m.w16(eax + 0x12, 0x4b0);
    eax = esi;
    return eax;
  });
  // 00876cd0: minimum division sizes
  def(0x00876cd0, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x200a2, 0, 0x10, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x21541, 0, 0xf, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x21542, 0, 0xe, 0xfffffffe);
    return eax;
  });
  // 00877330: transfer rules (virtual setup, the year as argument)
  def(0x00877330, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 1, 0xd, 4, 0x7d0, 4, 1, 7, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 6, 0x7d0, 0, 0x1f, 7, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 1, 0x7d1, 0, 1, 2, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 4, 7, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x008061d0, ecx, 3, 1, 0, 0x3f, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x008061d0, ecx, 1, 0, 2, 0xaa, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x008061d0, ecx, 2, 2, 3, 0x4b, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x008061d0, ecx, 0, 2, 3, 0x46, 0);
    return eax;
  });
  // 00878450: TRANSFER_RULES constructor of its kind
  def(0x00878450, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc39978);
    eax = esi;
    return eax;
  });
  // 00878900: a new TRANSFER_RULES of its kind
  def(0x00878900, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00878450, ecx);
  });
  // 00879880: minimum division sizes
  def(0x00879880, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x214d7, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x57179e, 0, 0xa, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x214dc, 0, 0x3a, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x214dd, 0, 5, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x214de, 0, 0xf, 0xffffffff);
    return eax;
  });
  // 00879c30: transfer rules (virtual setup, the year as argument)
  def(0x00879c30, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 6, 1, 0xb, 0x7d0, 6, 2, 2, 0x7d1);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 0, 0x7d0, 0, 1, 7, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 4, 5, 0xffffffff);
    return eax;
  });
  // 0087ae50: TRANSFER_RULES constructor of its kind
  def(0x0087ae50, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc3a0c0);
    eax = esi;
    return eax;
  });
  // 0087b370: a new TRANSFER_RULES of its kind
  def(0x0087b370, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x0087ae50, ecx);
  });
  // 0087bc50: minimum division sizes
  def(0x0087bc50, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x2d, 0, 0xc, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x2e, 0, 0xa, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x2f, 0, 0xa, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x30, 0, 0xa, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x13dbb8, 0x319, 0x10, 0xffffffff);
    return eax;
  });
  // 0087c350: transfer rules (virtual setup, the year as argument)
  def(0x0087c350, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 1, 3, 5, 0x7d1, 6, 4, 7, 0x7d1);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 1, 3, 5, 0x7d0, 0, 0x1f, 7, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 0, 0x7d1, 0, 0x1d, 0, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x008061d0, ecx, 3, 1, 0, 0x46, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x008061d0, ecx, 1, 0, 2, 0xaa, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x008061d0, ecx, 2, 2, 3, 0x46, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x008061d0, ecx, 0, 2, 3, 0x46, 1);
    ecx = esi;
    eax = at(R, E - 0x18, 0x00808bb0, ecx, 1, 5, 0xffffffff, 0);
    ecx = esi;
    eax = at(R, E - 0x18, 0x00808bb0, ecx, 2, 4, 0xffffffff, 0);
    return eax;
  });
  // 0087ce40: TRANSFER_RULES constructor of its kind
  def(0x0087ce40, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc3aaac);
    eax = esi;
    return eax;
  });
  // 0087dab0: a new TRANSFER_RULES of its kind
  def(0x0087dab0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x0087ce40, ecx);
  });
  // 0087e590: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x0087e590, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0xc, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x10, 0x007fe700, ecx, 0x1d, 0xb);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6550, ecx, 0x1f860, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6550, ecx, 0x1f86b, 1, 0);
    eax = 0x726;
    ecx = esi;
    m.w8(esi + 6, 1);
    m.w8(esi + 5, 1);
    m.w16(esi + 0xe, (eax & 0xffff));
    m.w16(esi + 0x10, (eax & 0xffff));
    eax = at(R, E - 0xc, 0x007a7110, ecx, 1);
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a6520, ecx, 1);
    ecx = m.u32(esi + 0x30);
    m.w8(ecx + 0, 8);
    eax = at(R, E - 0x20, 0x00820a40, ecx, 1, 0x1a, 0xe, 0, 0, 1);
    m.w8(eax + 0x15, 0x17);
    m.w8(eax + 0x16, 3);
    m.w8(eax + 0x17, 0x1d);
    m.w8(eax + 0x18, 9);
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x4b0);
    eax = esi;
    return eax;
  });
  // 0087e690: minimum division sizes
  def(0x0087e690, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1f860, 0, 0xe, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1f86b, 0, 0xe, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1f863, 0, 0x64, 0xffffffff);
    return eax;
  });
  // 0087e930: transfer rules (virtual setup, the year as argument)
  def(0x0087e930, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 2, 0x1e, 9, 0x7d0, 6, 0x1b, 3, 0x7d1);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 7, 0x12, 0xa, 0x7d0, 0, 0x1f, 7, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x10, 0x00806190, ecx, 0x1fff, 1);
    return eax;
  });
  // 0087f1e0: TRANSFER_RULES constructor of its kind
  def(0x0087f1e0, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc3b1d0);
    eax = esi;
    return eax;
  });
  // 0087f240: a new TRANSFER_RULES of its kind
  def(0x0087f240, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x0087f1e0, ecx);
  });
  // 0087ff40: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x0087ff40, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x14, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0x10, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007fe700, ecx, 0x1e, 5);
    ecx = esi;
    m.w8(esi + 0x14, 0x27);
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 1, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 2, 1, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x7c6ec8, 2, 2);
    ebx = 0x7d0;
    ecx = esi;
    m.w8(esi + 6, 2);
    m.w8(esi + 5, 2);
    m.w16(esi + 0xe, (ebx & 0xffff));
    m.w16(esi + 0x10, (ebx & 0xffff));
    m.w16(esi + 0x12, 0x5dc);
    eax = at(R, E - 0x14, 0x007a7110, ecx, 1);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a6520, ecx, 2);
    edi = m.u32(esi + 0x30);
    ecx = edi;
    m.w8(edi + 0, 9);
    eax = at(R, E - 0x20, 0x00820ae0, ecx, 0, 1, 1, 0xffffffff);
    m.w16(eax + 0x12, (ebx & 0xffff));
    ebx = ((ebx & ~0xff) | (6 & 0xff)) >>> 0;
    ecx = edi;
    m.w8(eax + 0x14, 0);
    m.w8(eax + 0x10, 2);
    m.w8(eax + 0x23, (ebx & 0xff));
    eax = at(R, E - 0x20, 0x00820ae0, ecx, 0, 2, 1, 0xffffffff);
    ecx = edi;
    m.w8(eax + 0x14, 0);
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, 0x78a);
    m.w8(eax + 0x23, (ebx & 0xff));
    eax = at(R, E - 0x20, 0x00820ae0, ecx, 0, 3, 1, 0xffffffff);
    ecx = edi;
    m.w8(eax + 0x14, 0);
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, 0x78a);
    m.w8(eax + 0x23, (ebx & 0xff));
    eax = at(R, E - 0x20, 0x00820ae0, ecx, 0, 4, 1, 0xffffffff);
    ecx = edi;
    m.w8(eax + 0x14, 0);
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, 0x78a);
    m.w8(eax + 0x23, (ebx & 0xff));
    eax = at(R, E - 0x20, 0x00820ae0, ecx, 1, 1, 1, 0xffffffff);
    m.w8(eax + 0x23, (ebx & 0xff));
    m.w8(eax + 0x10, 7);
    m.w16(eax + 0x12, 0x5dc);
    m.w8(eax + 0x14, 0);
    eax = esi;
    return eax;
  });
  // 008800b0: minimum division sizes
  def(0x008800b0, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 1, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 2, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 3, 0, 0x10, 0x10);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 4, 0, 0x10, 0x10);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x64b598, 0, 0x11, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x64b599, 0, 0xe, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x64b59a, 0, 0xf, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x64b59b, 0, 0xf, 0xffffffff);
    return eax;
  });
  // 008805f0: transfer rules (virtual setup, the year as argument)
  def(0x008805f0, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 6, 0x7d0, 0, 0x1f, 7, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 0, 0x7d1, 0, 0x1f, 0, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x10, 0x00806190, ecx, 0x1000, 1);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 1, 0xa, 5, 0x7d1, 6, 0xa, 7, 0x7d0);
    return eax;
  });
  // 00881890: TRANSFER_RULES constructor of its kind
  def(0x00881890, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc3bd40);
    eax = esi;
    return eax;
  });
  // 00882140: a new TRANSFER_RULES of its kind
  def(0x00882140, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00881890, ecx);
  });
  // 00883660: minimum division sizes
  def(0x00883660, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x13d7ad, 0, 0xe, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x13d7ae, 0, 0x10, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x13d87b, 0, 0xe, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x13d87c, 0, 0xe, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x13d87d, 0, 0xe, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x13d87e, 0, 0xe, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x13dbac, 0, 0x50, 0xffffffff);
    return eax;
  });
  // 008838d0: transfer rules (virtual setup, the year as argument)
  def(0x008838d0, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 2, 6, 0xa, 0x7d0, 6, 1, 9, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 7, 1, 0, 0x7d0, 7, 1, 3, 0x7d0);
    return eax;
  });
  // 008843b0: TRANSFER_RULES constructor of its kind
  def(0x008843b0, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc3c468);
    eax = esi;
    return eax;
  });
  // 00884900: a new TRANSFER_RULES of its kind
  def(0x00884900, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x008843b0, ecx);
  });
  // 008851c0: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x008851c0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0xc, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x10, 0x007fe700, ecx, 0x13, 8);
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a7110, ecx, 1);
    eax = esi;
    return eax;
  });
  // 00885970: TRANSFER_RULES constructor of its kind
  def(0x00885970, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc3c5e4);
    eax = esi;
    return eax;
  });
  // 00885aa0: a new TRANSFER_RULES of its kind
  def(0x00885aa0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00885970, ecx);
  });
  // 00885dd0: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x00885dd0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0xc, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x10, 0x007fe700, ecx, 0x13, 8);
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a7110, ecx, 1);
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a6520, ecx, 3);
    eax = esi;
    return eax;
  });
  // 00888b70: TRANSFER_RULES constructor of its kind
  def(0x00888b70, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc3ca2c);
    eax = esi;
    return eax;
  });
  // 00888d20: a new TRANSFER_RULES of its kind
  def(0x00888d20, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00888b70, ecx);
  });
  // 00889e00: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x00889e00, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x18, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0x14, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007fe700, ecx, 0x1e, 5);
    ecx = esi;
    eax = at(R, E - 0x20, 0x007a6550, ecx, 0x20, 0, 0);
    ebx = 1;
    ecx = esi;
    eax = at(R, E - 0x20, 0x007a6550, ecx, 0x21, ebx, 0);
    ecx = esi;
    eax = at(R, E - 0x20, 0x007a6550, ecx, 0x23815, 2, 2);
    ecx = esi;
    eax = at(R, E - 0x20, 0x007a6550, ecx, 0x23816, 3, 3);
    ecx = esi;
    m.w8(esi + 6, (ebx & 0xff));
    m.w8(esi + 5, (ebx & 0xff));
    eax = at(R, E - 0x18, 0x007a7110, ecx, 2);
    ecx = esi;
    eax = at(R, E - 0x20, 0x007a61e0, ecx, 0x19, 0xb, 0);
    ecx = esi;
    eax = at(R, E - 0x20, 0x007a61e0, ecx, ebx, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x20, 0x007a61e0, ecx, 0x1a, 0xb, 0);
    edi = m.u32(esi + 0x30);
    ecx = edi;
    m.w8(edi + 0, 0x41);
    eax = at(R, E - 0x24, 0x00820ae0, ecx, 4, 0x20, 4, 0xffffffff);
    ebx = ((ebx & ~0xff) | (7 & 0xff)) >>> 0;
    ebp = 0x4b0;
    ecx = edi;
    m.w8(eax + 0x15, 0x1e);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 0x14);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, (ebp & 0xffff));
    m.w8(eax + 0x23, 0);
    eax = at(R, E - 0x24, 0x00820ae0, ecx, 4, 0x21, 4, 0xffffffff);
    ecx = edi;
    m.w8(eax + 0x15, 0x1e);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 0x14);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, (ebp & 0xffff));
    m.w8(eax + 0x23, 0);
    eax = at(R, E - 0x24, 0x00820ae0, ecx, 4, 0x22, 4, 0xffffffff);
    ecx = edi;
    m.w8(eax + 0x15, 0x1e);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 0x14);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, (ebp & 0xffff));
    m.w8(eax + 0x23, 0);
    eax = at(R, E - 0x24, 0x00820ae0, ecx, 4, 0x23, 4, 0xffffffff);
    ecx = edi;
    m.w8(eax + 0x15, 0x1e);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 0x14);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, (ebp & 0xffff));
    m.w8(eax + 0x23, 0);
    eax = at(R, E - 0x24, 0x00820ae0, ecx, 4, 0x24, 4, 0xffffffff);
    ecx = edi;
    m.w8(eax + 0x15, 0x1e);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 0x14);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, (ebp & 0xffff));
    m.w8(eax + 0x23, 0);
    eax = at(R, E - 0x24, 0x00820ae0, ecx, 4, 0x25, 4, 0xffffffff);
    ecx = edi;
    m.w8(eax + 0x15, 0x1e);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 0x14);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, (ebp & 0xffff));
    m.w8(eax + 0x23, 0);
    eax = at(R, E - 0x24, 0x00820ae0, ecx, 4, 0x26, 4, 0xffffffff);
    ecx = esi;
    m.w8(eax + 0x15, 0x1e);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 0x14);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, (ebp & 0xffff));
    m.w8(eax + 0x23, 0);
    eax = at(R, E - 0x18, 0x007a6520, ecx, 5);
    eax = esi;
    return eax;
  });
  // 0088a040: minimum division sizes
  def(0x0088a040, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x20, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x21, 0, 0x18, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x22, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x23, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x24, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x25, 0, 0x12, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x26, 0, 0x12, 0xfffffffe);
    return eax;
  });
  // 0088a660: transfer rules (virtual setup, the year as argument)
  def(0x0088a660, 1, null, true, (R, ecx, a1) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 0xc, 0x00806120, ecx, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 0, 0x7d1, 0, 0x1f, 0, 0x7d1, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x34, 0x008098e0, ecx, 0, 1, 6, 0x7d0, 0, 0x1f, 7, 0x7d0, 1, 0xffffffff, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x28, 0x00809940, ecx, 3, 0x15, 5, 0x7d0, 7, 2, 8, 0x7d0);
    ecx = esi;
    eax = at(R, E - 0x10, 0x00806190, ecx, 0x1000, 1);
    ecx = esi;
    eax = at(R, E - 0x10, 0x00808b70, ecx, 2, 0xffffffff);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 6, 1, 0x20);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 6, 1, 0x21);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 6, 1, 0x22);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 6, 1, 0x23);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 6, 1, 0x24);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 6, 1, 0x25);
    ecx = esi;
    eax = at(R, E - 0x14, 0x00808c00, ecx, 6, 1, 0x26);
    return eax;
  });
  // 0088d480: TRANSFER_RULES constructor of its kind
  def(0x0088d480, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc3d86c);
    eax = esi;
    return eax;
  });
  // 0088d7c0: a new TRANSFER_RULES of its kind
  def(0x0088d7c0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x0088d480, ecx);
  });
  // 00890560: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x00890560, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0x14, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 0x10, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007fe700, ecx, 0x14, 5);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0xb, 0, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0xc, 1, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0xd, 2, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0xe, 3, 0);
    ecx = esi;
    eax = at(R, E - 0x1c, 0x007a6550, ecx, 0x1aa91, 4, 0);
    edi = m.u32(esi + 0x30);
    m.w8(esi + 6, 3);
    m.w8(esi + 5, 3);
    m.w16(esi + 0xe, 0x78a);
    m.w16(esi + 0x10, 0x5dc);
    ecx = edi;
    m.w8(edi + 0, 9);
    eax = at(R, E - 0x28, 0x008209a0, ecx, 0, 0, 0x18, 0xd, 0, 1);
    ebx = ((ebx & ~0xff) | (7 & 0xff)) >>> 0;
    ecx = edi;
    m.w8(eax + 0x15, 0x14);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 0xa);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, 3);
    m.w16(eax + 0x12, 0x76c);
    eax = at(R, E - 0x28, 0x00820a40, ecx, 0, 0x18, 0xd, 0, 0, 4);
    ecx = edi;
    m.w8(eax + 0x15, 0x14);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 0xa);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, 3);
    m.w16(eax + 0x12, 0x76c);
    eax = at(R, E - 0x28, 0x00820a40, ecx, 1, 0x18, 0xd, 0, 0, 4);
    ecx = esi;
    m.w8(eax + 0x15, 0x14);
    m.w8(eax + 0x16, (ebx & 0xff));
    m.w8(eax + 0x17, 0xa);
    m.w8(eax + 0x18, 4);
    m.w8(eax + 0x10, (ebx & 0xff));
    m.w16(eax + 0x12, 0x4b0);
    eax = at(R, E - 0x14, 0x007a6520, ecx, 3);
    ecx = esi;
    eax = at(R, E - 0x14, 0x007a7110, ecx, 1);
    eax = esi;
    return eax;
  });
  // 008906d0: minimum division sizes
  def(0x008906d0, 2, null, false, (R, ecx, a1, a2) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = a2;
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0xb, 0, 0x14, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0xc, 0, 0x18, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0xd, 0, 0x18, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0xe, 0, 0x18, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x1aa91, 0, 0x16, 0xfffffffe);
    ecx = esi;
    eax = at(R, E - 0x18, 0x007a1ee0, ecx, 0x13dbb8, 0x2fd, 0x5a, 0xffffffff);
    return eax;
  });
  // 00892670: TRANSFER_RULES constructor of its kind
  def(0x00892670, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc3e68c);
    eax = esi;
    return eax;
  });
  // 00892980: a new TRANSFER_RULES of its kind
  def(0x00892980, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00892670, ecx);
  });
  // 00895060: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x00895060, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0xc, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x10, 0x007fe700, ecx, 0x14, 6);
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a7110, ecx, 1);
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a6520, ecx, 3);
    eax = esi;
    return eax;
  });
  // 00898210: TRANSFER_RULES constructor of its kind
  def(0x00898210, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc3ead4);
    eax = esi;
    return eax;
  });
  // 00898430: a new TRANSFER_RULES of its kind
  def(0x00898430, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x00898210, ecx);
  });
  // 008990d0: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x008990d0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0xc, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x10, 0x007fe700, ecx, 0xf, 0);
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a7110, ecx, 1);
    eax = esi;
    return eax;
  });
  // 0089ade0: a new continental seeding object
  def(0x0089ade0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x40);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x0089acb0, ecx);
  });
  // 0089ae00: TRANSFER_RULES constructor of its kind
  def(0x0089ae00, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc3f0e4);
    eax = esi;
    return eax;
  });
  // 0089ae40: a new TRANSFER_RULES of its kind
  def(0x0089ae40, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x0089ae00, ecx);
  });
  // 0089bc20: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x0089bc20, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0xc, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x10, 0x007fe700, ecx, 7, 5);
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a7110, ecx, 1);
    eax = esi;
    return eax;
  });
  // 0089c730: TRANSFER_RULES constructor of its kind
  def(0x0089c730, 0, 'u32', true, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    esi = ecx;
    eax = at(R, E - 8, 0x00809db0, ecx);
    m.w32(esi + 0, 0xc3f25c);
    eax = esi;
    return eax;
  });
  // 0089c7d0: a new TRANSFER_RULES of its kind
  def(0x0089c7d0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 8, 0x009740c0, ecx, 0x4c);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    return at(R, E - 0, 0x0089c730, ecx);
  });
  // 0089ccd0: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x0089ccd0, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0xc, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0x10, 0x007fe700, ecx, 0x14, 6);
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a7110, ecx, 1);
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a6520, ecx, 1);
    eax = esi;
    return eax;
  });
  // 0089d320: settings of one rule group (a new RULE_GROUP_SETTINGS)
  def(0x0089d320, 0, 'u32', false, (R, ecx) => {
    const m = R.m, E = R.sp;
    let eax = 0, ebx = 0, edx = 0, esi = 0, edi = 0, ebp = 0;
    eax = at(R, E - 0xc, 0x009740c0, ecx, 0x54);
    if (!eax) throw new Error('operator new returned 0');
    ecx = eax;
    eax = at(R, E - 8, 0x007aa020, ecx);
    esi = eax;
    ecx = esi;
    eax = at(R, E - 0xc, 0x007a7110, ecx, 1);
    ecx = esi;
    eax = at(R, E - 0x10, 0x007fe700, ecx, 0x14, 7);
    eax = esi;
    return eax;
  });

  // -- by hand: the nine with branches ----------------------------------
  const NEG = 0xffffffff;
  // new RULE_GROUP_SETTINGS (0x54 bytes) at the callee esp `sp`
  function newSettings(R, sp) {
    const p = at(R, sp - 4, 0x009740c0, null, 0x54);
    return p ? at(R, sp, 0x007aa020, p) : 0;
  }
  // the four bytes +0x15..+0x18 of a child entry
  function days(m, e, a, b, c, d) {
    m.w8(e + 0x15, a); m.w8(e + 0x16, b); m.w8(e + 0x17, c); m.w8(e + 0x18, d);
  }

  // 008409b0: transfer rules; one period ends a day later in a leap year
  // (00975bd0 on the year at 00d54f9e)
  def(0x008409b0, 1, null, true, (R, ecx) => {
    const m = R.m, E = R.sp, s = ecx;
    at(R, E - 0xc, 0x00806120, null, 0x7d0);
    at(R, E - 0x28, 0x00809940, s, 1, 0x1c, 4, 0x7d1, 4, 1, 7, 0x7d1);
    at(R, E - 0x34, 0x008098e0, s, 7, 1, 6, 0x7d0, 0, 0x1f, 7, 0x7d0, 1, NEG, NEG);
    const lp = at(R, E - 0xc, 0x00975bd0, null, m.u16(0x00d54f9e)) & 0xff;
    at(R, E - 0x34, 0x008098e0, s, 0, 1, 1, 0x7d1, 0, lp ? 0x1d : 0x1c, 1, 0x7d1, 1, NEG, NEG);
    at(R, E - 0x14, 0x00808c00, s, 4, 5, 0x1fa17);
  });
  // 00855410: transfer rules; one limit depends on the year (8 up to
  // 2003, 6 in 2004, 5 after)
  def(0x00855410, 1, null, true, (R, ecx, year) => {
    const E = R.sp, s = ecx;
    at(R, E - 0xc, 0x00806120, null, 0x7d0);
    at(R, E - 0x28, 0x00809940, s, 6, 1, 5, 0x7d1, 2, 0x1f, 6, 0x7d1);
    const y = year & 0xffff;
    at(R, E - 0x14, 0x00808c00, s, 4, y <= 0x7d3 ? 8 : y === 0x7d4 ? 6 : 5, 0x1fcee);
    at(R, E - 0x14, 0x00808c00, s, 4, 0, NEG);
    at(R, E - 0x34, 0x008098e0, s, 0, 1, 6, 0x7d0, 0, 0x1f, 7, 0x7d0, 1, NEG, NEG);
    at(R, E - 0x34, 0x008098e0, s, 0, 1, 0, 0x7d1, 0, 0x1f, 0, 0x7d1, 1, NEG, NEG);
    at(R, E - 0x10, 0x00806190, s, 0x800, 1);
  });
  // 008910e0: transfer rules; one entry only before 2003
  def(0x008910e0, 1, null, true, (R, ecx, year) => {
    const E = R.sp, s = ecx;
    at(R, E - 0xc, 0x00806120, null, 0x7d0);
    at(R, E - 0x34, 0x008098e0, s, 3, 6, 5, 0x7d0, 0, 0x1f, 7, 0x7d0, 1, 0, 0);
    at(R, E - 0x34, 0x008098e0, s, 0, 1, 0, 0x7d1, 0, 0x1f, 0, 0x7d1, 1, 0, 0);
    at(R, E - 0x34, 0x008098e0, s, 3, 6, 5, 0x7d0, 5, 0x1d, 2, 0x7d1, 1, 1, 0xa);
    at(R, E - 0x10, 0x00806190, s, 0x1007, 1);
    if ((year & 0xffff) < 0x7d3) at(R, E - 0x10, 0x00808b70, s, 1, 0xb);
    for (const a of [[1, 5, 0xb, 1], [2, 2, 0xb, 1], [1, NEG, 0xb, 2], [2, NEG, 0xb, 2], [1, 8, NEG, 0], [2, 4, NEG, 0]]) {
      at(R, E - 0x18, 0x00808bb0, s, ...a);
    }
    for (const a of [[3, 0, 0, 0x46, 0], [1, 0, 2, 0xaa, 0], [2, 2, 3, 0x46, 0], [0, 2, 3, 0x46, 1]]) {
      at(R, E - 0x1c, 0x008061d0, s, ...a);
    }
    at(R, E - 0x28, 0x00809940, s, 4, 6, 5, 0x7d1, 7, 9, 7, 0x7d1);
  });

  // 00863b40: minimum division sizes; also points every rule group whose
  // comp (+0x30, vftable slot 2 its id) is one of three at another comp
  def(0x00863b40, 2, null, false, (R, _, a1, set) => {
    const m = R.m, E = R.sp;
    at(R, E - 0x20, 0x007a1ee0, set, 6, 0, 0xc, 0xfffffffe);
    at(R, E - 0x20, 0x007a1ee0, set, 7, 0, 0x10, 0xfffffffe);
    at(R, E - 0x20, 0x007a1ee0, set, 8, 0, 0x10, 0xfffffffe);
    const to = at(R, E - 0x14, 0x00404230, m.u32(0x00d54ee0), 0xe3a5c);
    for (let k = 0; k < m.i32(m.u32(m.u32(0x00d54f2c)) + 8); k++) {
      const g = at(R, E - 0x18, 0x00732240, 0x00d54ec8, k);
      if (!g || !m.u32(g + 0x30)) continue;
      let hit = false;
      for (const id of [0xe38c9, 0xe38cb, 0xe38cc]) {
        if (vat(R, E - 0x14, m.u32(g + 0x30), 8) === id) { hit = true; break; }
      }
      if (hit) m.w32(g + 0x30, to);
    }
    at(R, E - 0x20, 0x007a1ee0, set, 0xe3a5c, 0, 8, NEG);
  });

  // 008636c0: settings; a second child entry from year index 8 on
  // (the u16 at 00d24744)
  def(0x008636c0, 0, 'u32', false, (R) => {
    const m = R.m, E = R.sp;
    const s = newSettings(R, E - 0xc);
    at(R, E - 0x14, 0x007fe700, s, 0x14, 5);
    at(R, E - 0x18, 0x007a6550, s, 6, 0, 0);
    at(R, E - 0x18, 0x007a6550, s, 7, 1, 0);
    at(R, E - 0x18, 0x007a6550, s, 8, 2, 0);
    const c = m.u32(s + 0x30);
    m.w8(s + 6, 2); m.w8(s + 5, 2);
    m.w16(s + 0xe, 0x78a); m.w16(s + 0x10, 0x5dc);
    let e;
    if (m.u16(0x00d24744) < 8) {
      m.w8(c, 0x20);
      e = at(R, E - 0x24, 0x00820a40, c, 3, 0x16, 0xc, 0, NEG, NEG);
      m.w8(e + 0x10, 7); m.w16(e + 0x12, 0x4b0);
    } else {
      m.w8(c, 0x21);
      e = at(R, E - 0x24, 0x00820a40, c, 0, 0x16, 0xc, 0, NEG, NEG);
      days(m, e, 0x1d, 6, 4, 5);
      m.w8(e + 0x10, 7); m.w16(e + 0x12, 0x4b0);
      e = at(R, E - 0x24, 0x00820a40, c, 3, 0x16, 0xc, 0, NEG, NEG);
      m.w8(e + 0x10, 2); m.w16(e + 0x12, 0x640);
    }
    days(m, e, 0x1d, 6, 4, 5);
    at(R, E - 0x10, 0x007a6520, s, 1);
    at(R, E - 0x10, 0x007a7110, s, 1);
    return s;
  });
  // 00867d30: settings; a second child entry from year index 6 on
  def(0x00867d30, 0, 'u32', false, (R) => {
    const m = R.m, E = R.sp;
    const s = newSettings(R, E - 0x10);
    at(R, E - 0x18, 0x007fe700, s, 7, 6);
    at(R, E - 0x1c, 0x007a6550, s, 0x1d, 0, 0);
    at(R, E - 0x1c, 0x007a6550, s, 0x1e, 1, 0);
    m.w8(s + 6, 1); m.w8(s + 5, 1); m.w16(s + 0x12, 0x596);
    at(R, E - 0x14, 0x007a7110, s, 1);
    at(R, E - 0x14, 0x007a6520, s, 1);
    const c = m.u32(s + 0x30);
    let e;
    if (m.u16(0x00d24744) < 6) {
      m.w8(c, 0x20);
      e = at(R, E - 0x28, 0x00820a40, c, 3, 0x16, 0xc, 0, 0, 4);
      m.w8(e + 0x10, 7); m.w16(e + 0x12, 0x4b0);
    } else {
      m.w8(c, 0x21);
      e = at(R, E - 0x28, 0x00820a40, c, 0, 0x16, 0xc, 0, 0, 4);
      days(m, e, 0x13, 7, 0x18, 5);
      m.w8(e + 0x10, 7); m.w16(e + 0x12, 0x4b0);
      e = at(R, E - 0x28, 0x00820a40, c, 3, 0x16, 0xc, 0, 0, 4);
      m.w8(e + 0x10, 2); m.w16(e + 0x12, 0x76c);
    }
    days(m, e, 0x13, 7, 0x18, 5);
    return s;
  });
  // 00879750: settings; a second child entry up to year index 10 (the u16
  // at 00d24740); 009824d0 called for nothing
  def(0x00879750, 0, 'u32', false, (R) => {
    const m = R.m, E = R.sp;
    const s = newSettings(R, E - 0xc);
    at(R, E - 0x14, 0x007fe700, s, 0x1b, 0xb);
    at(R, E - 0x18, 0x007a6550, s, 0x214d7, 0, 0);
    at(R, E - 0x18, 0x007a6550, s, 0x57179e, 1, 0);
    const c = m.u32(s + 0x30);
    m.w8(s + 6, 1); m.w8(s + 5, 1);
    m.w16(s + 0xe, 0x76c); m.w16(s + 0x10, 0x5dc);
    at(R, E - 0x10, 0x009824d0, null, m.u8(0x00d0d30c));
    m.w8(c, 1);
    const fill = e => {
      days(m, e, 0x19, 3, 0x17, 9);
      m.w8(e + 0x10, 5); m.w16(e + 0x12, 0x5dc); m.w8(e + 0x23, 7);
    };
    fill(at(R, E - 0x24, 0x008209a0, c, 0, 0, 0x16, 0xc, 0, 1));
    if (m.u16(0x00d24740) <= 0xa) fill(at(R, E - 0x24, 0x008209a0, c, 0, 1, 0x16, 0xc, 0, 1));
    at(R, E - 0x10, 0x007a6520, s, 4);
    at(R, E - 0x10, 0x007a7110, s, 2);
    return s;
  });
  // 0087ba90: settings; the child kind and two entry kinds depend on year
  // index 10 (the u16 at 00d24740)
  def(0x0087ba90, 0, 'u32', false, (R) => {
    const m = R.m, E = R.sp;
    const s = newSettings(R, E - 0x10);
    at(R, E - 0x18, 0x007fe700, s, 0x14, 5);
    for (let k = 0; k < 4; k++) at(R, E - 0x1c, 0x007a6550, s, 0x2d + k, k, 0);
    const c = m.u32(s + 0x30);
    m.w8(s + 6, 3); m.w8(s + 5, 3);
    m.w16(s + 0xe, 0x78a); m.w16(s + 0x10, 0x5dc);
    at(R, E - 0x14, 0x009824d0, null, m.u8(0x00d0d30c));
    const late = m.u16(0x00d24740) > 0xa;
    m.w8(c, late ? 0x09 : 0x21);
    const fill = e => days(m, e, 0x14, 7, 3, 4);
    fill(at(R, E - 0x28, 0x008209a0, c, 0, 0, 0x16, 0xc, 2, 1));
    fill(at(R, E - 0x28, 0x008209a0, c, late ? 1 : 3, 0, 0x16, 0xc, 0, 1));
    fill(at(R, E - 0x28, 0x00820a40, c, 0, 0x16, 0xc, 0, 1, 3));
    fill(at(R, E - 0x28, 0x00820a40, c, late ? 1 : 3, 0x16, 0xc, 0, 1, 3));
    at(R, E - 0x14, 0x007a6520, s, 3);
    at(R, E - 0x14, 0x007a7110, s, 2);
    return s;
  });
  // 00883520: settings (its year comparison at 008835c4 decides nothing)
  def(0x00883520, 0, 'u32', false, (R) => {
    const m = R.m, E = R.sp;
    const s = newSettings(R, E - 0xc);
    at(R, E - 0x14, 0x007fe700, s, 0x14, 0);
    m.w8(s + 0x14, 0x35);
    at(R, E - 0x18, 0x007a6550, s, 0x13d7ad, 0, 0);
    at(R, E - 0x18, 0x007a6550, s, 0x13d7ae, 1, 0);
    at(R, E - 0x18, 0x007a6550, s, 0x23814, 2, 4);
    m.w8(s + 6, 1); m.w8(s + 5, 1);
    m.w16(s + 0xe, 0x708); m.w16(s + 0x10, 0x708);
    at(R, E - 0x18, 0x007a61e0, s, 0x11, 4, 0);
    at(R, E - 0x10, 0x007a7110, s, 2);
    at(R, E - 0x10, 0x007a6520, s, 3);
    const c = m.u32(s + 0x30);
    m.w8(c, 0x20);
    const e = at(R, E - 0x24, 0x00820a40, c, 3, 0x18, 0xd, 0, NEG, NEG);
    m.w16(e + 0x12, 0x4b0); m.w8(e + 0x10, 7);
    days(m, e, 9, 3, 0x16, 9);
    return s;
  });

  // two transfer-rule setups (vftable slot 0) outside the ledger (Ghidra
  // did not cut them): inline in the checks
  def(0x00899930, 1, null, true, (R, ecx) => {
    const E = R.sp;
    at(R, E - 0xc, 0x00806120, null, 0x7d0);
    at(R, E - 0x28, 0x00809940, ecx, 1, 1, 7, 0x7d0, 4, 0x12, 9, 0x7d0);
  });
  def(0x007fed90, 1, null, true, (R, ecx) => {
    const E = R.sp;
    at(R, E - 0xc, 0x00806120, null, 0x7d0);
    at(R, E - 0x28, 0x00809940, ecx, 1, 7, 5, 0x7d1, 6, 0x1e, 7, 0x7d1);
  });
  SPEC[0x00899930].inline = SPEC[0x007fed90].inline = true;

  B.withSeh(P, SPEC);
  const api = { PORTS: P, SPEC };
  if (node && module.exports) module.exports = api;
  else root.CMGameRulesNations = api;
})(this);
