// Per-match cached player values set at kick-off, ported from cm0304.exe
// 4.1.5 (Chinese edition; first ported from 4.1.0, addresses of both at each
// function): refresh_cached_attributes (00902b40; 4.1.0 008f8390) and the two random "form"
// rolls it runs, plus the small team and relation helpers they use.
//
// Where the decompiler lost the `this` of a call, the port follows the
// disassembly (noted at each place). Meanings of the +0xb40/+0xb44/+0xb88
// values are not confirmed yet; names here are descriptive only.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const A = node ? require('./attributes.js') : root.CMAttributes;
  const { div } = C;

  const rnd = (m, p, n) => R.randLogged(m, p, n | 0);
  const attr = (m, p, i, f) => A.attributeWithModifiers(m, p, i, f);

  // 008bc280 / 008bc2d0: the person's relationship value towards `other`
  // (entries at +0x390, stride 0x14: type byte, value at +2, person id at
  // +4; count at +0x388). Type 1 and type 2; 0 when there is none.
  function personRelation(m, p, other, type) {
    const n = m.i8(p + 0x388);
    for (let i = 0; i < n; i++) {
      const e = p + 0x390 + i * 0x14;
      if (m.i8(e) === type && m.i32(other + 0xc) === m.i32(e + 4)) return m.i8(e + 2);
    }
    return 0;
  }

  // 008c3380: either of two flag words has a bit of 0x60 set.
  const hasFlag60 = (m, p) => ((m.u8(p + 0x882) & 0x60) || (m.u8(p + 0x884) & 0x60)) ? 1 : 0;

  // 00952250: the match flags at +0x38 of the team's MATCH have 0xc set.
  const teamMatchFlag = (m, team) => (m.u32(m.u32(team + 0x62c) + 0x38) & 0xc) !== 0 ? 1 : 0;

  // 00952200: a team score used to break ties (version dependent).
  function teamTieScore(m, team, extra) {
    const match = m.u32(team + 0x62c);
    const use = m.u16(match + 6) < 0xd1 ? m.u8(team + 0x26) === 0 : m.u8(team + 0x27) !== 0;
    return use ? m.i8(team + 0x4ac) + C.i8(extra) : m.i8(team + 4);
  }

  // 008c34b0 / 008c35b0: is the team ahead of / behind its opponent (+0x28)?
  // Totals are +4 plus +0x4ac; on a tie, when the match flag is set, the
  // tie score decides. (The second tie score is the opponent's: the
  // decompiled C shows the wrong `this`.)
  function teamCompare(m, team, extra, ahead) {
    extra = C.i8(extra);
    const opp = m.u32(team + 0x28);
    const mine = m.i8(team + 4) + m.i8(team + 0x4ac) + extra;
    const theirs = m.i8(opp + 0x4ac) + m.i8(opp + 4);
    if (ahead ? theirs < mine : mine < theirs) return 1;
    if (teamMatchFlag(m, team) && mine === theirs) {
      const a = teamTieScore(m, team, extra), b = teamTieScore(m, opp, 0);
      if (ahead ? b < a : a < b) return 1;
    }
    return 0;
  }

  // 0095bd90: a MATCH_MANAGER (team+0x444) value by index; indices 20..27 blend in
  // the short at +0x7de.
  function managerValue(m, manager, idx) {
    idx = C.i8(idx);
    const v = m.i8(manager + 0x7bc + idx);
    if (idx < 20 || idx > 27) return v;
    return div(m.i16(manager + 0x7de) + v * 2, 10);
  }

  // The team's captain: manager+0x8e4 (4.1.5; 4.1.0 +0x8e0) indexes the
  // eleven at team+0x4cc.
  function captain(m, team) {
    const i = m.i8(m.u32(team + 0x444) + 0x8e4);
    return i < 0 ? 0 : m.u32(team + 0x4cc + i * 4);
  }

  // A match counts as "competitive" unless MATCH+0x44 is 3 or MATCH+0x3d set.
  function competitive(m, match) {
    return !(m.i32(match + 0x44) === 3 || m.u8(match + 0x3d) !== 0);
  }

  // 008ea020: roll +0xb88 (0..100).
  function rollB88(m, p) {
    const match = m.u32(p + 0x68), team = m.u32(p + 0x6c);
    const comp = competitive(m, match);
    let v = 0;
    m.w32(p + 0xb88, 0);
    if (m.u8(team + 0x630) !== 0 || comp) {
      if (m.i32(p + 0x848) < rnd(m, p, 20)) {
        const r = rnd(m, p, m.i32(p + 0xc3c));
        v += rnd(m, p, 40 - m.i32(p + 0x848) - r);
      }
      const k = m.i8(team + 0x43f);
      if (rnd(m, p, m.i32(p + 0xc3c)) < k) v += rnd(m, p, k * 2);
      const opp24 = m.i16(m.u32(p + 0x70) + 0x24);
      if (m.i16(p + 0x808) < rnd(m, p, opp24)) {
        const r = rnd(m, p, m.i32(p + 0xc3c));
        const q = div(opp24 + (m.i32(p + 0x84c) + 500 + m.i32(p + 0x848)) * -2 - m.i16(p + 0x808),
          div(m.i32(p + 0x84c), 10) + 1 + m.i8(p + 0x818) + r);
        m.w32(0x00dbf11c, q);  // 4.1.0 00da9e74
        v += rnd(m, p, q > 99 ? 100 : q);
      }
      const c = m.u8(team + 0x630) === 0 ? m.i8(p + 0x833) : -1;   // +0x833 read only then
      if (c >= 0) {
        let n = null;
        if (c === 5) n = 10 - div(rnd(m, p, m.i32(p + 0xc3c)), 2);
        else if (c === 6) n = 20 - rnd(m, p, m.i32(p + 0xc3c));
        else if (c === 8) n = (20 - rnd(m, p, m.i32(p + 0xc3c))) * 2;
        if (n !== null) v += rnd(m, p, n);
      }
      if (m.i32(p + 0x878) >= 0 && m.i32(p + 0x370) < 5) {
        const r = rnd(m, p, m.i32(p + 0xc3c));
        v += rnd(m, p, 20 - r);
      }
      if (m.u8(p + 0x881) !== 0) {
        v += rnd(m, p, 10 - div(rnd(m, p, m.i32(p + 0xc3c)), 2));
        if (m.u8(p + 0x880) !== 0) v += rnd(m, p, 10 - div(rnd(m, p, m.i32(p + 0xc3c)), 2));
      }
    }
    m.w32(p + 0xb88, v < 0 ? 0 : (v > 100 ? 100 : v));
  }

  // 008f7410: roll +0xb44 (only when `full`) and from it +0xb40 (-100..100).
  function rollB40(m, p, full) {
    // team and opponent read where used: the original reads +0x70 only on some paths.
    const match = m.u32(p + 0x68), team = () => m.u32(p + 0x6c), opp = () => m.u32(p + 0x70);
    const comp = competitive(m, match);
    const add = d => m.w32(p + 0xb44, (m.i32(p + 0xb44) + d) | 0);
    const r3c = rnd(m, p, m.i32(p + 0xc3c));
    const ra = rnd(m, p, m.i32(p + 0xc40));
    const rb = rnd(m, p, m.i32(p + 0xc40));
    let k = div(Math.imul(rb + 1, ra + 1), 5);
    k = k < 1 ? 1 : (k > 20 ? 20 : k);
    if (full) m.w32(p + 0xb98, attr(m, p, 0x40, 0x100001));
    const r98 = rnd(m, p, m.i32(p + 0xb98) + 2);
    if (full) {
      const base = rnd(m, p, (managerValue(m, m.u32(team() + 0x444), 0x19) - 10) * 10);   // this = manager
      m.w32(p + 0xb44, base - div(m.i8(p + 0x775), k + 1));
      add(rnd(m, p, m.i8(p + 0x774)) - div(m.i8(p + 0x779), k + 1));
      add(rnd(m, p, m.i8(p + 0x778)));
      add(rnd(m, p, m.i8(p + 0x777)) - div(m.i8(p + 0x776), k + 5));
      add(rnd(m, p, m.i8(p + 0x77b)) - div(m.i8(p + 0x77a), k + 5));
      const t2c = m.i8(team() + 0x2c);
      if (t2c !== 0 && r98 !== 0) add(rnd(m, p, t2c));
      let skipToSpread = false;
      if (!comp) {
        m.w32(p + 0xb44, div(m.i32(p + 0xb44), 3));
      } else if (m.u8(team() + 0x630) !== 0) {
        if (m.i32(p + 0x848) === 0) add(rnd(m, p, 20));
      } else {
        const s870 = m.i16(p + 0x870), s872 = m.i16(p + 0x872);
        if (s870 >= 0 && s870 < 101) {
          // lands on either "+0x848 == 0 ? +20" or "+20"
          if (rnd(m, p, 100) + 10 <= s872) { if (m.i32(p + 0x848) === 0) add(rnd(m, p, 20)); }
          else add(rnd(m, p, 20));
          skipToSpread = true;
        } else if (s872 < 0 || s872 > 100) {
          if (m.i32(p + 0x848) === 0) add(rnd(m, p, 20));
          skipToSpread = true;
        }
        if (!skipToSpread) {
          if (rnd(m, p, m.i32(p + 0x368)) === 0) {
            if (s872 < rnd(m, p, 100)) add(-rnd(m, p, 20));
          } else if (s872 < rnd(m, p, 100) + 10) {
            add(rnd(m, p, 20));
          }
          if (m.u8(p + 0x876) !== 0) {
            const c3c = m.i32(p + 0xc3c);
            if (c3c >= 16) add(m.i32(p + 0x368) < 11 ? rnd(m, p, 10) : rnd(m, p, 20));
            else if (c3c <= 4) add(-rnd(m, p, 20));
          }
          if (m.u8(p + 0x875) !== 0 && m.i32(p + 0xc40) < 10 && m.i32(p + 0xc44) < 15) {
            let n;
            if (m.i32(p + 0x368) < 16) n = 10;
            else n = m.i32(p + 0xc48) < 6 ? 20 : 15;
            add(-rnd(m, p, n));
          }
          if (m.i32(p + 0x878) >= 0 && r3c < 5 && m.i16(p + 0x80a) < 0x1a5e) add(-rnd(m, p, 20));
          if (match !== 0) {
            const x = m.u32(match + 0x18);
            if (x !== 0 && m.i16(p + 0x808) < 0x2134) {
              const g = m.i16(x + 0x60);
              if (m.i16(p + 0x808) < g * 500 && m.i8(p + 0x818) + m.i32(p + 0xc3c) < m.i8(team() + 0x43f) + g) {
                add(-rnd(m, p, 30));
              }
            }
          }
          const a854 = m.i32(p + 0x854);
          if (a854 > 5 && hasFlag60(m, p)) {
            const a850 = m.i32(p + 0x850);
            let n = 0;
            if (a854 < a850 && r3c + k < a850 + 10) n = 50;
            else if (a854 * 5 < a850 * 8 && r3c + k < a850 + 10) n = 35;
            else if (a854 < a850 * 2) n = 20;
            if (n) add(-rnd(m, p, n));
          }
        }
      }

      // Spread the team-level differences by k.
      const spread = (r, up) => up ? div(Math.imul(r, r98), 8) : div(r << 3, k + 1);
      const t43f = m.i8(team() + 0x43f);
      add(spread(rnd(m, p, t43f * 4 - 40), t43f >= 11));
      const so = m.i16(opp() + 0x24), st = m.i16(team() + 0x24);
      add(spread(rnd(m, p, div(so - st, 100)), st < so));
      const a81c = m.i32(p + 0x81c), m40 = m.i32(match + 0x40);
      add(spread(rnd(m, p, m40 - Math.imul(a81c, 10)), Math.imul(a81c, 10) < m40));   // 32-bit products
      if (comp) add(-rnd(m, p, m.i8(p + 0x874)));

      if (m.u8(team() + 0x630) !== 0) {
        add(rnd(m, p, 40));
      } else {
        const c = m.i8(p + 0x833);
        if (c >= 0) {
          const kr = Math.imul(r98, k);
          switch (c) {
            case 1: if (!comp) add(div(-100, k + 1)); break;
            case 2: if (!comp) add(div(-75, k + 1)); break;
            case 3: add(comp ? r98 * 2 : div(-50, k + 1)); break;
            case 4: add(comp ? r98 * 4 : div(-20, k + 1)); break;
            case 5: add(comp ? r98 * 4 : div(kr, 10)); break;
            case 6: add(comp ? r98 * 4 : div(kr, 10)); break;
            case 8: add(comp ? r98 * 5 : div(kr, 5)); break;
            default:
              if (comp) add(div(kr, 20));
              else if (rnd(m, p, 20) < k) add(div(kr, 10));
          }
        }
        const f868 = m.u32(p + 0x868);
        if (((f868 & 3) !== 0 || (m.u32(p + 0x86c) & 2) !== 0) && rnd(m, p, comp ? 20 : 100) < r98) {
          let n = div(m.i16(opp() + 0x24), 500);
          if (n < k) n = k;
          add(rnd(m, p, n * 5));
        }
        if (comp && (f868 & 0x40000000) !== 0) {
          const c44 = m.i32(p + 0xc44);
          const r6 = rnd(m, p, 6), r20 = rnd(m, p, 20);
          if (c44 - r6 < 11 || r98 <= r20) {
            if (m.i32(p + 0xc44) <= 4 && k === 0) {
              const r = rnd(m, p, m.i32(p + 0x368));
              add(-rnd(m, p, Math.imul(r, r98)));
            }
          } else {
            let r = rnd(m, p, m.i32(p + 0x368));
            if (r < k) r = k;
            add(rnd(m, p, Math.imul(r, r98)));
          }
        }
        add(rnd(m, p, m.i16(p + 0x860)));
        if (!comp && (f868 & 0x14) !== 0 && r98 < rnd(m, p, 20)) add(-rnd(m, p, (20 - k) * 5));
        const r10 = rnd(m, p, m.i32(p + 0xc3c));
        const r11 = rnd(m, p, m.i8(p + 0x7f6));
        const r12 = rnd(m, p, m.i8(p + 0x7da));
        let big = Math.imul(m.i32(team() + 0x420), 2);
        if (big <= m.i32(team() + 0x428)) big = m.i32(team() + 0x428);
        if (rnd(m, p, 4) + 2 < big && k < rnd(m, p, 15)) {
          const c40 = m.i32(p + 0xc40);
          if (((c40 - m.i32(team() + 0x428)) | 0) < rnd(m, p, 12)) add(-rnd(m, p, (20 - k) * 5));
        }
        if ((f868 & 0x40000) !== 0 && r10 === 0) {
          for (const o of [0xb48, 0xb4c, 0xb50]) m.w32(p + o, m.i32(p + o) + rnd(m, p, 5));
          if (k < r11) m.w32(p + 0xb54, m.i32(p + 0xb54) + rnd(m, p, 5));
        }
        if (m.i32(p + 0xc40) < rnd(m, p, 6) + 15 && (f868 & 0x200c0) !== 0) {
          add(-rnd(m, p, (20 - k) * 5));
          if (r12 < r11) m.w32(p + 0xb54, m.i32(p + 0xb54) + rnd(m, p, 5));
        }
      }
      // (0x630 != 0 joins here)
      const twice = m.u8(match + 0x3d) === 0 ? 2 : 1;
      if (m.i32(p + 0x878) >= 0 && m.i32(p + 0x370) < 10) {
        add(Math.imul(twice, m.i32(p + 0xc3c) - 15));
        add(Math.imul(rnd(m, p, m.i32(p + 0x368)), twice));
      }
      const scale = b => {
        if (m.u8(match + 0x3d) !== 0) return 1;
        const h = div(b, 2);
        return h < 1 ? 1 : (h < 5 ? h : 4);
      };
      if (m.u8(p + 0x881) !== 0) {
        add(Math.imul(twice, m.i32(p + 0xc3c) - 15));
        const s1 = scale(m.i8(p + 0x881));
        add(Math.imul(rnd(m, p, m.i32(p + 0x368)), s1));
        if (m.u8(p + 0x880) !== 0) {
          const s2 = scale(m.i8(p + 0x880));
          add(Math.imul(rnd(m, p, m.i32(p + 0x368)), s2));
        }
      }
      if (m.i8(p + 0x830) < 11) {
        if (r98 === 0) add(-rnd(m, p, 20));
      } else if (rnd(m, p, 10) < r98) {
        add(rnd(m, p, 20));
      }
    }

    // +0xb40 starts from +0xb44.
    const add40 = d => m.w32(p + 0xb40, (m.i32(p + 0xb40) + d) | 0);
    m.w32(p + 0xb40, m.i32(p + 0xb44));
    const c60 = m.u32(p + 0xc60);
    if (m.u8(c60 + 0xe) === 2) add40(rnd(m, p, m.i32(p + 0x368)));
    if (captain(m, team()) === p) add40(div(rnd(m, p, m.i32(p + 0x368)), 2));
    if (m.u8(match + 0x3d) === 0 && m.i32(match + 0x44) !== 3) {
      const f = m.u16(p + 0x882);
      const e = m.u8(c60 + 0xe);
      const hit = v => C.rem((v + 1 + e) | 0, 100) === 0;
      if (((f & 0x40) && (f & 0x700) && m.i32(p + 0x838) === 0) ||
          ((f & 0x40) && (f & 0x700) && m.i32(p + 0x850) === 0) ||
          hit(m.i32(p + 0x838)) || hit(m.i32(p + 0x844)) || hit(m.i32(p + 0x840)) || hit(m.i32(p + 0x83c))) {
        add40(rnd(m, p, m.i32(p + 0x368)));
      }
    }
    if (teamCompare(m, team(), 0, true)) {
      let skip;
      const f = m.u16(p + 0x882);
      if ((f & 0x40) === 0 || (f & 0x700) === 0) {
        skip = (m.i16(team() + 0x24) <= m.i16(opp() + 0x24) + 750 && m.i32(p + 0xc40) > 5) || k !== 0;
      } else {
        const c40 = m.i32(p + 0xc40);
        const pass = (c40 > 9 || m.i32(p + 0xbac) > 5) &&
          rnd(m, p, 21) <= c40 && rnd(m, p, 21) <= m.i32(p + 0xbac);
        skip = pass && k !== 0;
      }
      if (!skip) add40(-rnd(m, p, 50));
    } else if (!teamCompare(m, team(), 0, false)) {
      if (k !== 0) {
        if (r98 > rnd(m, p, 100)) add40(rnd(m, p, 25));
      } else {
        add40(-rnd(m, p, 25));
      }
    } else if ((m.u8(p + 0x882) & 1) === 0) {
      if (r98 > rnd(m, p, 50)) add40(rnd(m, p, 50));
    } else {
      const g = m.u8(c60 + 0xf);
      add40(rnd(m, p, 25) + (g < 4 ? g * 15 : 45));
    }
    let v = rnd(m, p, div(m.i32(p + 0xb40), 2));
    m.w32(p + 0xb40, v);
    const s810 = m.i16(p + 0x810), s80c = m.i16(p + 0x80c);
    if (s810 + 20 < v + s80c) m.w32(p + 0xb40, s810 - s80c + 20);
    v = m.i32(p + 0xb40);
    if (v > 100) m.w32(p + 0xb40, 100);
    else if (v < -100) m.w32(p + 0xb40, -100);
  }

  // Version-dependent reductions of +0x348/+0x350 by pitch type
  // (MATCH+0x7c info +0x1e).
  function pitchAdjust(m, p, a, b, gate) {
    const s = m.i16(m.u32(m.u32(p + 0x68) + 0x7c) + 0x1e);
    if (s === 8 || s === 0x20) {
      if (gate < 15) { m.w32(p + 0x348, div(a << 3, 10)); m.w32(p + 0x350, div(b << 3, 10)); }
      else { m.w32(p + 0x348, div(a * 9, 10)); m.w32(p + 0x350, div(b * 9, 10)); }
    } else if (s === 2 || s === 1) {
      if (gate > 14) { m.w32(p + 0x348, div(a * 95, 100)); m.w32(p + 0x350, div(b * 9, 10)); }
      else { m.w32(p + 0x348, div(a * 9, 10)); m.w32(p + 0x350, div(b * 85, 100)); }
    }
  }

  // +0x34c by pitch type.
  function pitchAdjust34c(m, p, v) {
    const s = m.i16(m.u32(m.u32(p + 0x68) + 0x7c) + 0x1e);
    if (s === 0x20) m.w32(p + 0x34c, div(v * 80, 100));
    else if (s === 8) m.w32(p + 0x34c, div(v * 90, 100));
    else if (s === 2 || s === 1) m.w32(p + 0x34c, div(v * 95, 100));
  }

  // Weather/surface types 4..9 at MATCH+0x59 reduce +0xb94.
  function weatherAdjustB94(m, p, b94, bac) {
    const c = m.i8(m.u32(p + 0x68) + 0x59);
    if (c < 4 || c > 9) return;
    const a358 = m.i32(p + 0x358);
    let pct;
    if (a358 >= 16 && bac >= 16) pct = 95;
    else if (a358 > 10 && bac > 10) pct = 90;
    else pct = 85;
    m.w32(p + 0xb94, div(b94 * pct, 100));
  }

  // The values both later branches set the same way.
  function setTail(m, p) {
    const set = (o, i, f) => { const v = attr(m, p, i, f); m.w32(p + o, v); return v; };
    set(0xbf0, 0x38, 0x100000);
    set(0xbf4, 0x29, 0x100000);
    const b0 = set(0xb0, 0x32, 0);
    return b0;
  }

  // refresh_cached_attributes, 4.1.5 00902b40 (4.1.0 008f8390): blend the
  // five mental attributes towards the captain's, compute +0xb58, run the two
  // rolls and fill the cached attribute block +0xb8c.. with
  // attribute_with_modifiers. `again` is set when refreshing during a match
  // rather than at kick-off. 4.1.5 picks other flag sets for several values
  // from engine versions 0xdb, 0xdc, 0xdd and 0xe0 on (real 4.1.5 matches
  // are 0xe0), and from 0xe0 on bases +0xc00 on fatigue instead of +0x800.
  function refreshCachedAttributes(m, p, again) {
    again = C.u8(again) !== 0;
    const team = m.u32(p + 0x6c);
    const manager = m.u32(team + 0x444);
    const cap = captain(m, team);
    const pairs = [[0xc40, 0x354], [0xc3c, 0x364], [0xc48, 0x360], [0xc44, 0x358], [0xc38, 0x35c]];
    if (!again) {
      for (const [dst, src] of pairs) {
        if (cap === 0) m.w32(p + dst, m.i32(p + src));
        else {
          const w = m.i32(cap + 0xbfc);
          m.w32(p + dst, div((Math.imul(50 - w, m.i32(p + src)) + Math.imul(m.i32(cap + src), w)) | 0, 50));
        }
      }
    }
    // manager+0x8e8 in 4.1.5 (4.1.0 +0x8e4)
    if (cap === p) m.w32(p + 0xb58, (m.i32(manager + 0x8e8) - 10) * 3);
    else if (cap === 0) m.w32(p + 0xb58, -70);
    else m.w32(p + 0xb58, (m.i32(manager + 0x8e8) - 20) * 3 + m.i32(cap + 0xbfc) * 2 + m.i8(cap + 0x818));
    // this = the player, argument the captain (then the other way round).
    let r = personRelation(m, p, cap, 2);
    if (r !== 0) m.w32(p + 0xb58, m.i32(p + 0xb58) + Math.imul(m.i32(p + 0xc40) + 1, div(r, -3)));
    else if ((r = personRelation(m, p, cap, 1)) !== 0) m.w32(p + 0xb58, m.i32(p + 0xb58) + div(r, 3));
    r = personRelation(m, cap, p, 2);
    if (r !== 0) {
      m.w32(p + 0xb58, m.i32(p + 0xb58) - Math.imul(div(r, div(m.i8(p + 0x818), 5) + 2), m.i32(cap + 0xc40) + 1));
    } else if ((r = personRelation(m, cap, p, 1)) !== 0) {
      m.w32(p + 0xb58, m.i32(p + 0xb58) + div(r, 5));
    }
    const match = m.u32(p + 0x68);
    rollB40(m, p, m.u8(match + 4) === 0);
    if (m.u8(match + 4) === 0) rollB88(m, p);

    const set = (o, i, f) => { const v = attr(m, p, i, f); m.w32(p + o, v); return v; };
    const ver = () => m.u16(m.u32(p + 0x68) + 6);
    set(0xb8c, 0x1d, 0x504029);
    const finish = () => {
      const t = Math.imul(div(Math.imul(m.i32(p + 0x344) - 10, 3), 2) + 30, 15);
      let h = C.i16(div(t, 16));
      if (h < 11) h = 10;
      m.w16(p + 0x60, h);
    };
    const lastBlock = b0 => {
      for (const [o, i] of [[0xc18, 0x2d], [0xc1c, 0x18], [0xc20, 0x19], [0xc24, 0x1a], [0xc28, 0x1b],
        [0xc2c, 0x1c], [0xc30, 0x2c], [0xc34, 0x2e]]) set(o, i, 0);
      const s802 = m.i16(p + 0x802);
      m.w32(p + 0xb0, s802 < 0x2134 ? Math.imul(b0, 0x2134) : Math.imul(s802, b0));
      m.w32(p + 0xb0, div(m.i32(p + 0xb0), 10000));
      if (ver() < 0xe0) m.w32(p + 0xc00, attr(m, p, 0x3d, 0) + div(10000 - m.i16(p + 0x800), 500));
      else m.w32(p + 0xc00, attr(m, p, 0x3d, 0) + div((m.i32(p + 0xb8) - m.i32(p + 0xb4) + 1000000) | 0, 40000));
      const a = set(0xc4c, 0x25, 0);
      const b = set(0xc50, 0x26, 0);
      m.w32(p + 0xc54, a < b ? a : b);
    };

    if (ver() < 0xd1) {
      if (again) {
        set(0xb90, 0x1e, 0x51c029); set(0xb9c, 0x11, 0x504029); set(0xba4, 0x20, 0x50c029);
        set(0xbdc, 0x15, 0x404029); set(0xbb0, 0x34, 0x200008); set(0x344, 0x3b, 10);
        set(0xbb4, 0x3a, 0x20a); set(0xbb8, 0x31, 10); set(0x34c, 0x37, 10);
        set(0x348, 0x33, 0x5000000); set(0x350, 0x2f, 0x5000000); set(0xbac, 0x2a, 0x100200);
        set(0xbc8, 0x36, 0x180200);
        finish();
        return;
      }
      set(0xb90, 0x1e, 0x91c029);
      const b94 = set(0xb94, 0x12, 0x404021);
      set(0xb9c, 0x11, 0x404029); set(0xba0, 0x27, 0x20501); set(0xba4, 0x20, 0x210c028);
      set(0xba8, 0x16, 0x2444020); set(0xbd4, 0x23, 0x1004020); set(0xbbc, 0x13, 0x2804020);
      set(0xbc0, 0xc, 0x2804020);
      set(0xc14, 0x14, ver() < 0xce ? 0x4001 : 0x404001);
      set(0xbd0, 0x24, 0x1004020); set(0xbdc, 0x15, 0x804029); set(0xbe8, 0xf, 0x404021);
      set(0xbec, 0xd, 0xa04020); set(0xc10, 0x30, 0x404060); set(0xc04, 0x28, 0x2004020);
      set(0xc08, 0x22, ver() < 0xcc ? 0x4021 : 0x1004000);
      set(0xbc4, 0xe, 0x2404020); set(0xc0c, 0x10, 0x2404000); set(0xbb0, 0x34, 0x200008);
      set(0xbe4, 0x21, 0x804002); set(0xbe0, 0x17, 0x804002); set(0x344, 0x3b, 10);
      set(0xbb4, 0x3a, 0x20a);
      const bb8 = set(0xbb8, 0x31, 10);
      const v34c = set(0x34c, 0x37, 10);
      set(0xbf8, 0x31, 0);
      const v348 = set(0x348, 0x33, 0x5000000);
      const v350 = set(0x350, 0x2f, 0x5000000);
      if (m.u32(m.u32(p + 0x68) + 0x7c) !== 0) pitchAdjust(m, p, v348, v350, bb8);
      const bac = set(0xbac, 0x2a, 0x100200);
      if (m.i8(m.u32(p + 0x68) + 0x5a) > 30) m.w32(p + 0xbac, div(bac * 9, 10));
      weatherAdjustB94(m, p, b94, m.i32(p + 0xbac));
      pitchAdjust34c(m, p, v34c);
      set(0xbc8, 0x36, 0x180200);
      setTail(m, p);
      lastBlock(m.i32(p + 0xb0));
      finish();
      return;
    }

    const v = ver();
    set(0xb90, 0x1e, v < 0xdc ? 0x291c028 : 0x11c00a); set(0xb9c, 0x11, 0x504068);
    set(0xba4, 0x20, v < 0xdb ? 0x50c068 : 0x70c028);
    set(0xbdc, 0x15, v < 0xdb ? 0x2804028 : 0x804029);
    set(0xbb0, 0x34, v < 0xdb ? 0x200008 : 0x2000008); set(0x344, 0x3b, 10);
    set(0xbb4, 0x3a, 0x20a);
    const bb8 = set(0xbb8, 0x31, 0x1000008);
    const v34c = set(0x34c, 0x37, 10);
    const v348 = set(0x348, 0x33, 0x5000000);
    const v350 = set(0x350, 0x2f, 0x5000000);
    const bac = set(0xbac, 0x2a, 0x100200);
    set(0xbc8, 0x36, 0x180200);
    if (!again) {
      const b94 = set(0xb94, 0x12, 0x404021);
      set(0xba0, 0x27, 0x20501); set(0xba8, 0x16, ver() < 0xdb ? 0x444021 : 0x2044020);
      set(0xbd4, 0x23, 0x1004020);
      set(0xbbc, 0x13, 0x2804020); set(0xbc0, 0xc, 0x2804020); set(0xc14, 0x14, 0x404021);
      set(0xbd0, 0x24, 0x1004020); set(0xbe8, 0xf, 0x404021);
      set(0xbec, 0xd, ver() < 0xd2 ? 0x2004020 : 0x4060);
      set(0xc10, 0x30, 0x404060); set(0xc04, 0x28, 0x2004020);
      set(0xc08, 0x22, ver() < 0xe0 ? 0x1004000 : 0x4004);
      set(0xbc4, 0xe, 0x2404020); set(0xc0c, 0x10, 0x2404000);
      setTail(m, p);
      const w = ver();
      const save = w < 0xdb ? 0x804020 : (w < 0xdd ? 0x4022 : 0x4024);
      set(0xbe4, 0x21, save); set(0xbe0, 0x17, save); set(0xbf8, 0x31, 0);
      lastBlock(m.i32(p + 0xb0));
      // Same rule as weatherAdjustB94, but on the +0xbac read before.
      weatherAdjustB94(m, p, b94, bac);
    }
    if (m.u32(m.u32(p + 0x68) + 0x7c) !== 0) pitchAdjust(m, p, v348, v350, bb8);
    if (m.i8(m.u32(p + 0x68) + 0x5a) > 30) m.w32(p + 0xbac, div(bac * 9, 10));
    pitchAdjust34c(m, p, v34c);
    finish();
  }

  const api = {
    personRelation, hasFlag60, teamMatchFlag, teamTieScore, teamCompare, managerValue, captain,
    rollB88, rollB40, refreshCachedAttributes,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMCached = api;
})(this);
