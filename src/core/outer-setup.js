// Phase P3, stream M12: the match build's kit choice, ported from cm0304.exe
// 4.1.5 and compared with it function by function
// (tools/match-oracle/groups_p3m12.py). Addresses are 4.1.5 entry points; the
// 4.1.0 partner follows in brackets.
//
// Where this runs: the game's match build from the database (008e97c0),
// before the archive is packed. A replayed archive already carries the
// chosen kits (MATCH_TEAM +0x4b4..+0x4c4, MATCH +0x6c0/+0x6c4), and
// MATCH::start reseeds the match RANDOM from +0x427b0/+0x427b4, so the draws
// made here never reach the match itself. It is needed to build a new match
// the way the game does.
//
// Input boundary: the candidate kits come from the fixture's two TEAM_BASE
// records (their club or nation, +0x1c). The original asks world code for
// them (0074d330 the kit count, 0074d370 / 0074d390 / 0074d3b0 a colour of
// kit k); here `input` answers:
//   input.kitCount(teamBase)            signed byte, as 0074d330 returns it
//   input.kitColour(teamBase, which, k) which 0: the shirt (0074d390,
//     word +4 of the kit), 1: the number (0074d370, word +0), 2: the trim
//     (0074d3b0, word +8); k a signed byte. src/io/kickoff-run.js uses the
//     same convention for 0 and 1.
// Colours are ARGB words; "distance" below is the sum of the absolute
// differences of the three low bytes.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const R = node ? require('./random.js') : root.CMRandom;

  const TEMP_D = 0x00ea5a8c;            // scratch difference, written by every family test
  const BLACK = 0x00d454f8, WHITE = 0x00d454fc, BLUE = 0x00d4554c, BROWN = 0x00d4556c;
  const YELLOW = 0x00d45528, ORANGE = 0x00d45520, SKY = 0x00d45554;
  const GREY = 0x00d45500, GREEN = 0x00d45534, MAROON = 0x00d45560;
  // the colour words each family test compares with, in its order
  const BLUES = [0x00d45544, 0x00d45548, 0x00d4554c, 0x00d45550, 0x00d45554, 0x00d45558, 0x00d4555c,
    0x00d45580, 0x00d45584];
  const MAROONS = [0x00d45560, 0x00d45564, 0x00d45568, 0x00d4551c];
  const REDS = [0x00d45514, 0x00d45518, 0x00d4551c];
  // officials' kit candidates: a static array of six words filled once
  // (first-use bit 0 of OFFICIALS_INIT): black, green, maroon, yellow, grey,
  // white. The keepers' five candidates are grey, yellow, orange, sky, green.
  const OFFICIALS = 0x00eecaf0, OFFICIALS_INIT = 0x00eecb08;
  const FG = 1, BG = 0, TRIM = 2;     // input.kitColour `which`

  // A colour is in a family when its 32-bit difference from one of the
  // family's words is below 100 in absolute value (the difference taken as a
  // signed int; its negation wraps for INT_MIN, which then counts as near).
  function family(m, c, list) {
    for (const a of list) {
      const d = ((c | 0) - m.i32(a)) | 0;
      m.w32(TEMP_D, d);
      if ((d > 0 ? d : (-d | 0)) < 100) return true;
    }
    return false;
  }
  // 008d15c0 (008c7070): blue family
  const blueFamily = (m, c) => family(m, c, BLUES);
  // 008d16d0 (008c7180): maroon / purple family
  const maroonFamily = (m, c) => family(m, c, MAROONS);
  // 008d1750 (008c7200): red family
  const redFamily = (m, c) => family(m, c, REDS);

  const b0 = c => c & 0xff, b1 = c => (c >>> 8) & 0xff, b2 = c => (c >>> 16) & 0xff;
  const ad = v => (v < 0 ? -v : v);
  const dist3 = (x0, x1, x2, y0, y1, y2) => ad(x0 - y0) + ad(x1 - y1) + ad(x2 - y2);
  const sb = v => (v << 24) >> 24;

  function drawLogged(m, match, n) {
    const v = R.randomBelow(m, match + R.MATCH_RANDOM, n);
    if (m.u32(match + R.MATCH_RANDOM_LOG) !== 0) {
      if (!m.hooks.randLog) throw new Error('random logger set but no hook installed');
      m.hooks.randLog(v);
    }
    return v;
  }

  // 008d4a40 (008ca380) MATCH: choose a kit. Returns 0 or 1 (byte).
  //   kind 0: the home side's kit (team +0x88, candidates from homeTb)
  //     against the away side's colours; kind 1: the away side's (+0x8c,
  //     from awayTb) against the home side's. Written: *pFg the number,
  //     *pBg the shirt, *pTrim the trim. `flag` (byte) set: each kit is
  //     tried a second time on a second pass.
  //   kind 2 / 3: the home / away keeper: the first of five keeper colours
  //     (from the team's +0x440 modulo 5 on) far from both shirts.
  //   kind 4: the officials: the first of six colours far from both shirts
  //     and both keeper shirts (+0x4c0), the bar halved once.
  //   any other kind: nothing, 1.
  function chooseKit(m, match, kind, pFg, pBg, pTrim, homeTb, awayTb, flag, input) {
    const orange = m.u32(ORANGE), grey = m.u32(GREY), sky = m.u32(SKY);
    const done = m.u8(OFFICIALS_INIT) & 1;
    const green = m.u32(GREEN), yellow = m.u32(YELLOW);
    if (done === 0) {
      m.w32(OFFICIALS_INIT, m.u32(OFFICIALS_INIT) | 1);
      m.w32(OFFICIALS, m.u32(BLACK));
      const maroon = m.u32(MAROON);
      m.w32(OFFICIALS + 0x10, grey);
      const white = m.u32(WHITE);
      m.w32(OFFICIALS + 4, green);
      m.w32(OFFICIALS + 8, maroon);
      m.w32(OFFICIALS + 0xc, yellow);
      m.w32(OFFICIALS + 0x14, white);
    }
    const keepers = [grey, yellow, orange, sky, green];
    switch (sb(kind)) {
      case 0: return outfield(m, match, 0, pFg, pBg, pTrim, homeTb, flag, input);
      case 1: return outfield(m, match, 1, pFg, pBg, pTrim, awayTb, flag, input);
      case 2: return keeper(m, match, 0x88, pFg, pBg, pTrim, keepers);
      case 3: return keeper(m, match, 0x8c, pFg, pBg, pTrim, keepers);
      case 4: return officials(m, match, pFg, pBg, pTrim);
      default: return 1;
    }
  }

  function outfield(m, match, kind, pFg, pBg, pTrim, club, flag, input) {
    const selfAt = kind === 0 ? 0x88 : 0x8c, otherAt = kind === 0 ? 0x8c : 0x88;
    const o = m.u32(match + otherAt);
    const rR = m.u8(o + 0x4b4), rG = m.u8(o + 0x4b5), rB = m.u8(o + 0x4b6);
    const oT1 = m.u8(o + 0x4bd), oT2 = m.u8(o + 0x4be), oF2 = m.u8(o + 0x4ba);
    const oT0 = m.u8(o + 0x4bc), oF0 = m.u8(o + 0x4b8), oF1 = m.u8(o + 0x4b9);
    const mult = (flag & 0xff) !== 0 ? 2 : 1;
    const count = () => sb(input.kitCount(club));
    const otherBg = () => m.u32(m.u32(match + otherAt) + 0x4b4);
    const single = k => kind === 1 && count() === 1 && k === 0;    // never with the game's kit counts (at least 2)
    if (count() * mult <= 0) return 1;
    let k = 0;
    for (;;) {
      let bg, trim, fg;
      if (k < count()) {
        bg = k === 0 ? m.u32(m.u32(match + selfAt) + 0x4b4) : input.kitColour(club, BG, k) >>> 0;
        trim = k === 0 ? m.u32(m.u32(match + selfAt) + 0x4bc) : input.kitColour(club, TRIM, k) >>> 0;
        fg = k === 0 ? m.u32(m.u32(match + selfAt) + 0x4b8) : input.kitColour(club, FG, k) >>> 0;
      } else {
        bg = input.kitColour(club, BG, sb(k - count())) >>> 0;
        trim = input.kitColour(club, TRIM, sb(k - count())) >>> 0;
        fg = input.kitColour(club, FG, sb(k - count())) >>> 0;
      }
      const dBg = dist3(rR, rG, rB, b0(bg), b1(bg), b2(bg));
      // outcome of this candidate: 'next', 0 or 1
      const step = () => {
        if (dBg < 0x9c) return 'reject';
        if (blueFamily(m, bg) && blueFamily(m, otherBg())) return 'reject';
        if (redFamily(m, bg) && maroonFamily(m, otherBg())) return 'reject';
        if (redFamily(m, otherBg()) && maroonFamily(m, bg)) return 'reject';
        if (redFamily(m, bg) && redFamily(m, otherBg())) return 'reject';
        if (maroonFamily(m, bg) && maroonFamily(m, otherBg())) return 'reject';
        m.w32(pFg, fg);
        m.w32(pBg, bg);
        if (m.u32(pFg) === bg) {               // number and shirt the same colour
          if (kind === 0) {
            m.w32(pFg, m.u32(m.u32(match + 0x8c) + 0x4b4));
            m.w32(pBg, m.u32(m.u32(match + 0x8c) + 0x4b8));
            m.w32(pTrim, m.u32(m.u32(match + 0x8c) + 0x4b4));
          } else if (k === 0) {
            m.w32(pFg, m.u32(BLACK));
            m.w32(pBg, m.u32(WHITE));
          } else {
            m.w32(pFg, input.kitColour(club, FG, 0) >>> 0);
            m.w32(pBg, input.kitColour(club, BG, 0) >>> 0);
          }
          return 0;
        }
        // the trim against the other side's shirt, the shirt against its trim
        if (dist3(rR, rG, rB, b0(trim), b1(trim), b2(trim)) >= 0x9c ||
            dist3(oT0, oT1, oT2, b0(bg), b1(bg), b2(bg)) >= 0x9c) {
          m.w32(pTrim, trim);
        } else {
          if (count() === 1 && k === 0) return 0;
          if (k < count() && drawLogged(m, match, 3) === 0) return 'next';
          m.w32(pTrim, m.u32(pBg));
        }
        let c2 = m.u8(pTrim + 2), c1 = m.u8(pTrim + 1);
        const c0 = m.u8(pTrim);
        if (dist3(rR, rG, rB, c0, c1, c2) < 0x9c) {
          if (single(k)) return 0;
          if (k === 1 && count() > 2 && drawLogged(m, match, 2) !== 0) return 'next';
          m.w32(pTrim, m.u32(pBg));
          c2 = m.u8(pTrim + 2); c1 = m.u8(pTrim + 1);
        } else if (dist3(oT0, oT1, oT2, c0, c1, c2) < 0x9c) {
          if (single(k)) return 0;
          if (k === 1 && count() > 2 && dBg <= 0xc4) return 'next';
          m.w32(pTrim, m.u32(pBg));
          c2 = m.u8(pTrim + 2); c1 = m.u8(pTrim + 1);
        }
        if ((k & 0xff) >= 2) return 1;
        if (dist3(oT0, oT1, oT2, m.u8(pTrim), c1, c2) >= 0x80) return 1;
        if (dist3(oF0, oF1, oF2, b0(fg), b1(fg), b2(fg)) >= 0x80) return 1;
        if (dBg >= 0x80) return 1;
        if (k === count() * mult - 1) return 0;
        if (single(k)) return 0;
        return 'next';
      };
      let r = step();
      if (r === 'reject') {
        if (k === count() * mult - 1) return 0;
        if (single(k)) return 0;
        r = 'next';
      }
      if (r !== 'next') return r;
      k = (k + 1) & 0xff;
      if (k >= count() * mult) return 1;
    }
  }

  function keeper(m, match, sideAt, pFg, pBg, pTrim, keepers) {
    const h = m.u32(match + 0x88);
    const hR = m.u8(h + 0x4b4), hB = m.u8(h + 0x4b6), hG = m.u8(h + 0x4b5);
    const a = m.u32(match + 0x8c);
    const aB = m.u8(a + 0x4b6), aG = m.u8(a + 0x4b5), aR = m.u8(a + 0x4b4);
    const start = (m.i32(m.u32(match + sideAt) + 0x440) % 5) & 0xff;
    for (let j = 0; j < 5; j++) {
      const c = keepers[(start + j) % 5];
      if (dist3(hR, hG, hB, b0(c), b1(c), b2(c)) < 0x9c) continue;
      if (dist3(aR, aG, aB, b0(c), b1(c), b2(c)) < 0x9c) continue;
      m.w32(pBg, c);
      const fg = (c === m.u32(YELLOW) || c === m.u32(ORANGE) || c === m.u32(SKY)) ? m.u32(BLACK) : m.u32(WHITE);
      m.w32(pFg, fg);
      m.w32(pTrim, fg);
      return 1;
    }
    m.w32(pTrim, m.u32(pFg));
    return 1;
  }

  function officials(m, match, pFg, pBg, pTrim) {
    const h = m.u32(match + 0x88);
    const hR = m.u8(h + 0x4b4), a = m.u32(match + 0x8c), hB = m.u8(h + 0x4b6), hG = m.u8(h + 0x4b5);
    const aB = m.u8(a + 0x4b6), aG = m.u8(a + 0x4b5), aR = m.u8(a + 0x4b4);
    const hkB = m.u8(h + 0x4c2), hkG = m.u8(h + 0x4c1), hkR = m.u8(h + 0x4c0);
    const akB = m.u8(a + 0x4c2), akG = m.u8(a + 0x4c1), akR = m.u8(a + 0x4c0);
    let bar = 0x9c, i = 0;
    for (;;) {
      const c2 = m.u8(OFFICIALS + 4 * i + 2), c1 = m.u8(OFFICIALS + 4 * i + 1), c0 = m.u8(OFFICIALS + 4 * i);
      if (dist3(hR, hG, hB, c0, c1, c2) >= bar && dist3(aR, aG, aB, c0, c1, c2) >= bar &&
          dist3(hkR, hkG, hkB, c0, c1, c2) >= bar && dist3(akR, akG, akB, c0, c1, c2) >= bar) {
        m.w32(pFg, m.u32(i < 3 ? WHITE : BLACK));
        m.w32(pBg, m.u32(OFFICIALS + 4 * i));
        break;
      }
      if (i === 5) {
        if (bar <= 0x64) {
          m.w32(pFg, m.u32(WHITE));
          m.w32(pBg, m.u32(BROWN));
          break;
        }
        bar >>= 1;
        i = 0;        // the loop's increment follows: the second pass starts at 1
      }
      i++;
    }
    m.w32(pTrim, m.u32(pFg));
    return 1;
  }

  // The world side of the kit questions, read from memory the way the
  // original's world code reads a TEAM_BASE: its club or nation at +0x1c,
  // the kit count byte at +0x48 (at least 2 is reported), the kits through
  // the list at +0x40. `kitAt(list, k)` gives the address of kit k's 12
  // bytes (the list's own layout). Used by the tests and by an app that
  // keeps the game's records in memory.
  function memoryKits(m, kitAt) {
    const rec = tb => m.u32(tb + 0x1c);
    return {
      kitCount: tb => { const n = m.i8(rec(tb) + 0x48); return n < 2 ? 2 : n; },
      kitColour: (tb, which, k) => {
        const c = rec(tb), i = sb(k);
        if (i >= 0 && i < m.i8(c + 0x48)) return m.u32(kitAt(c + 0x40, i) + [4, 0, 8][which]);
        if (which === TRIM) return m.u32(BLACK);
        const first = i === 0 ? which === BG : which === FG;
        return m.u32(first ? BLUE : WHITE);
      },
    };
  }

  const api = { chooseKit, blueFamily, maroonFamily, redFamily, memoryKits, KIT: { FG, BG, TRIM } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMOuterSetup = api;
})(this);
