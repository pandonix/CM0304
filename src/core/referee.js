// The referee's decisions on a foul (P2-L2, batch 4a). Ported from
// cm0304.exe 4.1.5 (the target, plan D3) and compared with it function by
// function (tools/match-oracle/groups_p2l.py). Addresses are 4.1.5 entry
// points; the 4.1.0 partner follows in brackets.
(function (root) {
  'use strict';
  const node = typeof require === 'function';
  const C = node ? require('./cint.js') : root.CInt;
  const R = node ? require('./random.js') : root.CMRandom;
  const B = node ? require('./ball.js') : root.CMBall;
  const Mv = node ? require('./movement.js') : root.CMMove;
  const A = node ? require('./act-common.js') : root.CMActCommon;
  const P = node ? require('./act-player.js') : root.CMActPlayer;
  const G = node ? require('./geometry.js') : root.CMGeometry;
  const JC = node ? require('./challenge.js') : root.CMChallenge;
  const PA = node ? require('./pathing.js') : root.CMPathing;
  const { div, mul } = C;

  const DEBUG = 0x00ea5a8c;   // the original's abs() scratch global (4.1.0 00e907e4)
  const TEMP_A = 0x00dbf118;  // scratch global the engine leaves draws in (4.1.0 00da9e70)

  // MATCH incident list: +0x42550 count, then per entry the player
  // (+0x42554), the foul code (+0x425ac), the card (+0x42604) and a text
  // byte (+0x4265c).
  const INC_N = 0x42550, INC_P = 0x42554, INC_CODE = 0x425ac, INC_CARD = 0x42604, INC_TEXT = 0x4265c;

  // 00972f70 (009665f0): the referee (this) judges foul `code` by player
  // `pl` on `op` (0: none). Works out a severity in points from the
  // player's discipline byte, the kind of foul and where it happened, may
  // change the code (advantage, a different foul), and decides a card:
  // *card 0 none, 1/2 booking kinds, 3 red, 4 sent off for a second
  // offence; *text a commentary class (signed byte). A severe foul (codes
  // 0x1fb..0x1ff) goes into MATCH's incident list, and a new entry sends
  // the referee running to the place. The player's +0x77c drops by the
  // points squared. Returns the (possibly new) code.
  function judgeFoul(m, p, pl, op, code, card, text, quiet) {
    code |= 0; quiet &= 0xff;
    const mt = m.u32(p + 0x68);
    const rand = n => R.randLogged(m, p, n | 0);
    const ver = () => m.u16(mt + 6);
    const disc = m.u32(pl + 0xc60);
    let pts = ver() < 0xdc || m.u8(disc + 0x19) !== 0 ? rand(m.u8(disc + 0x16)) : m.u8(disc + 0x16);
    m.w32(card, 0);
    m.w8(text, 0);
    let odds = 10;
    let flagA = 0;          // local_a
    let flagB = false;      // bVar11
    let caught = false;     // bVar2: op is mid-dive this tick (+0x8cc 0xd0 at +0x8d4)
    if (op !== 0) {
      if (m.i32(mt + 0x6d8) < 15) {
        if (m.u8(op + 0x9c0) === 0) {
          if (m.u8(op + 0x9c1) !== 0) {
            const n = m.i32(m.u32(pl + 0x6c) + 0x56c);
            let r;
            if (ver() < 0xdc) {
              r = rand((mul(n, n) + 2) | 0);
            } else {
              const far = A.nearFarEnd(m, op, m.i32(op + 0x4c), 300);
              if ((far === 0 || P.notInOwnEndBox(m, op) !== 0) &&
                  A.farBox(m, op, m.i32(op + 0x48), m.i32(op + 0x4c), 0xb4, 0xdc) === 0) {
                r = rand((mul(n, n) + 0x14) | 0);
              } else {
                r = rand((mul(n, n) + 5) | 0);
              }
            }
            flagA = r === 0 ? 1 : 0;
            flagB = flagA === 0;
          }
        } else {
          flagA = 1;
        }
      }
      caught = m.i32(op + 0x8cc) === 0xd0 && m.i32(op + 0x8d4) === m.i32(mt + 0xb0);
      if (flagA) odds = 0xa0;
      if (caught) odds = div(odds, 3);
    }
    if (JC.inAttackedBoxHere(m, pl) === 0) {
      if (A.nearOwnEnd(m, pl, m.i32(pl + 0x4c), 300)) odds = mul((rand(3) + 3) | 0, odds);
    } else if (caught) {
      odds = (odds + 5) | 0;
    } else {
      odds = (mul((0x28 - m.i32(pl + 0x64)) | 0, 5) + odds) | 0;
    }
    const big = () => m.i32(mt + 0x6d8) > 15;
    const mark = () => { if (m.i32(op + 0x8cc) !== 0xd0) m.w32(op + 0x8cc, 0xd1); };
    const cap5 = () => { if (pts > 4) pts = 5; };
    const giveDefault = () => {
      if (caught && rand(odds) === 0) code = rand(2) !== 0 ? 0x1f6 : 0x1f9;
      m.w8(text, 4);
      return code;
    };
    if (code < 0x25d) {
      if (code === 0x25c) {
        const r = rand(odds);
        m.w32(TEMP_A, r);
        const q = () => m.u32(mt + 0x423e4);   // read only past the first two tests
        if (r !== 0 || m.u8(pl + 0x8af) !== 0 || (q() !== 0 && m.u32(q() + 0x6c) === m.u32(pl + 0x6c)) || op === 0) {
          return 0x25c;
        }
        code = 0x1f8;
        mark();
        if (caught) pts = (pts + 2) | 0;
        cap5();
        m.w8(text, 4);
      } else {
        switch (code) {
          case 500: {
            if (rand(10) === 0) return big() ? 0x2be : 0x2bd;
            let nearLine = false;
            if (m.u32(m.u32(mt + 0x68) + 0x3ef0) === m.u32(pl + 0x70)) {
              const end = m.u8(pl + 0x5b) === 0 ? m.i32(pl + 0x78) : 0;
              const d = (m.i32(pl + 0x4c) - end) | 0;
              m.w32(DEBUG, d);
              nearLine = (d < 1 ? -d | 0 : d) <= 0x13;
            }
            if (!nearLine && (m.u8(pl + 0x882) & 1) === 0) {
              let q = 0;
              if (ver() < 0xdc || (q = m.u32(mt + 0x42408)) === 0 ||m.u32(q + 0x6c) === m.u32(pl + 0x6c) || m.u8(q + 0x9c0) === 0 ||
                  m.i32(mt + 0x1ec) < 0) {
                pts = (pts + (ver() < 0xdc ? 2 : 0) + 2) | 0;
              } else {
                pts = (pts + 6) | 0;
              }
              m.w8(text, 2);
              break;
            }
            pts = (pts + 0x14) | 0;
            m.w8(text, 2);
            break;
          }
          case 0x1f5:
            if (rand(0x32) === 0) return 0x387;
            pts = (pts + (caught ? 6 : 4)) | 0;
            m.w8(text, 4);
            break;
          case 0x1f6:
            if (rand(0x32) === 0) return 0x387;
            if (m.u8(op + 0x9c0) === 0) flagA = 0;
            pts = (pts + (caught ? 6 : 3)) | 0;
            m.w8(text, 4);
            break;
          case 0x1f7:
            if (rand(100) === 0) return 900;
            pts = (pts + (ver() < 0xdc ? -2 : 0) + 0xb) | 0;
            if (caught) pts = (pts + 2) | 0;
            m.w8(text, 10);
            break;
          case 0x1f8:
            if (rand(0x32) === 0) return 0x387;
            pts = (pts + (ver() < 0xd1 ? 1 : 0) + 4) | 0;
            if (caught) pts = (pts + 3) | 0;
            m.w8(text, 4);
            break;
          case 0x1f9:
            if (op === 0) return m.i32(mt + 0x6d8) <= 1 ? 0 : 0x2be;
            if (rand(0x1e) === 0) return big() ? 0x2be : 0x387;
            pts = (pts + (ver() < 0xd1 ? 2 : 0) + 1) | 0;
            if (caught) pts = (pts + 1) | 0;
            cap5();
            m.w8(text, 4);
            break;
          case 0x1fa: {
            if (op === 0) return m.i32(pl + 0x8cc);
            if (rand(0x4b) === 0) return big() ? 0x2be : 0x386;
            const v = ver();
            pts = (pts + (v < 0xd5 || v > 0xdb ? 7 : 10)) | 0;
            if (caught) pts = (pts + rand(5)) | 0;
            m.w8(text, 10);
            break;
          }
          case 0x1fb: case 0x1fc: case 0x1fd: case 0x1fe: case 0x1ff: {
            if (rand(100) === 0) return 0;
            const [add, extra, t] = {
              0x1fb: [0x14, 5, 11], 0x1fc: [0xf, 10, 14], 0x1fd: [0xf, 5, 11], 0x1fe: [9, 5, 15], 0x1ff: [5, 5, 5],
            }[code];
            pts = (pts + add) | 0;
            if (code === 0x1ff && pts > 5) pts = 6;
            if (caught) pts = (pts + rand(extra)) | 0;
            m.w8(text, t);
            break;
          }
          default:
            return giveDefault();
        }
      }
    } else {
      switch (code) {
        case 0x2bd: case 0x2bf: case 0x2c0:
          if (op !== 0 && rand(10) === 0 && m.i32(mt + 0x6d8) > 10 && m.i32(op + 0x64) < m.i32(pl + 0x64)) {
            m.w8(text, 4);
            return 0x201;
          }
          break;
        case 0x2be: {
          const r = rand(odds);
          m.w32(TEMP_A, r);
          if (op === 0 || r !== 0) return code;
          let k = (pts - 3) | 0;
          const r2 = rand(mul((0x14 - k) | 0, 10));
          m.w32(TEMP_A, r2);
          if (!caught || m.i32(pl + 0xbc8) <= r2) {
            code = 0x1f9;
          } else {
            code = 0x1fa;
            k = (k + (ver() < 0xdc ? 2 : 0) + 3) | 0;
          }
          pts = (k + (caught ? 2 : 1)) | 0;
          cap5();
          m.w8(text, 0xfc);
          break;
        }
        case 0x2c3: case 900: {
          if (op === 0) return code;
          if (rand(odds) !== 0) return code;
          let k = (pts - 3) | 0;
          if (rand(200) < m.i32(pl + 0xbc8)) {
            code = 0x1f7;
            k = (pts + 2) | 0;
          } else {
            code = 0x1f8;
          }
          mark();
          pts = (k + (caught ? 5 : 3)) | 0;
          cap5();
          m.w8(text, 0xfc);
          break;
        }
        case 800: case 0x321: case 0x322: case 0x323: case 0x324: case 0x325:
          if (G.inAttackedBox(m, pl, m.i32(mt + 0x6d0), m.i32(mt + 0x6d4)) !== 0) return code;
          pts = (pts + 8) | 0;
          m.w8(text, 0xfc);
          break;
        case 0x326:
          if (op === 0) return 0x326;
          if (rand(odds) !== 0) return code;
          code = 0x1f8;
          mark();
          if (caught) pts = (pts + 2) | 0;
          if (pts >= 5) pts = 5;
          m.w8(text, 0xfc);
          break;
        case 0x385: case 0x386:
          if (rand(odds) !== 0) return code;
          if (op !== 0) mark();
          if (code === 0x385) {
            code = 0x1f8;
            if (caught) pts = (pts + 2) | 0;
            if (pts >= 5) pts = 5;
          } else {
            code = 0x1f6;
            pts = (pts + (caught ? 1 : -1)) | 0;
            cap5();
          }
          m.w8(text, 0xfc);
          break;
        default:
          return giveDefault();
      }
    }

    // the card
    const v = ver();
    let base = 5, n;
    if (v < 0xdc) {
      n = (v < 0xd1 ? -2 : 0) + 0xe;
    } else {
      const r = rand(5);
      base = (r + 7) | 0;
      n = (0xf - (r + 2)) | 0;
    }
    const phase = m.i32(mt + 0x44);
    const may = () => m.u8(pl + 0x8a6) === 1 && quiet === 0;
    let listed = true;      // false: straight to the points (no card)
    if (((rand(n) + base) | 0) < pts) {
      if (!may()) listed = m.i32(card) !== 0;
      else if (code === 500) { m.w32(card, 4); m.w8(text, 9); } else m.w32(card, 3);
    } else {
      const r = rand(0x14);
      m.w32(TEMP_A, r);
      if (flagA === 0 || r === 0 || A.severeFoul(code) !== 0) {
        if (((!flagB || r === 0) && flagA === 0) || A.severeFoul(code) !== 0) {
          const k = rand((mul(m.u8(disc + 0x19), (v < 0xd5 ? 4 : 0) + 3) + (phase !== 3 ? 0 : 3) + 2) | 0);
          if (((k + 3) | 0) < pts) {
            if (may()) {
              m.w32(card, 2);
              const t = (m.u8(text) << 24) >> 24;
              if (t === 11 || t === 14 || t === 15) m.w8(text, 5);
              else if (t === -0xb) m.w8(text, -5);
              else if (t === 10) m.w8(text, 7);
              else if (t === -10) m.w8(text, -7);
            }
          } else {
            const r2 = rand(0xf);
            m.w32(TEMP_A, r2);
            if (((r2 + 2) | 0) < pts && may() && rand(10) !== 0) {
              m.w32(card, (m.u8(pl + 0xaa1) !== 0 ? 1 : 0) + 1);
            }
          }
        } else {
          m.w32(card, 2);
          m.w8(text, 5);
        }
      } else {
        m.w32(card, 4);
        m.w8(text, 9);
      }
      listed = m.i32(card) !== 0;
    }
    if (listed && A.severeFoul(code) !== 0) {
      let i = 0;
      for (; i < m.i32(mt + INC_N); i++) {
        if (m.u32(mt + INC_P + i * 4) !== (pl >>> 0)) continue;
        m.w8(mt + INC_TEXT + i, m.u8(text));
        const c = m.i32(card);
        // the incident's card only once *card is neither 2 nor 3
        const s = () => m.i32(mt + INC_CARD + i * 4);
        if (c !== 2 && c !== 3 && s() !== 3 && s() !== 2) {
          if (s() === 1) {
            m.w32(mt + INC_CARD + i * 4, c);
            m.w32(mt + INC_CODE + i * 4, code);
          }
        } else {
          m.w32(mt + INC_CARD + i * 4, 3);
          m.w32(mt + INC_CODE + i * 4, A.worseFoul(code, m.i32(mt + INC_CODE + i * 4)));
          const t = m.i32(mt + INC_CODE + i * 4) === code ? m.u8(text) : m.u8(mt + INC_TEXT + i);
          m.w8(mt + INC_TEXT + i, t);
        }
        m.w32(mt + INC_CARD + m.i32(mt + INC_N) * 4, m.i32(card));
        return code;
      }
      const at = m.i32(mt + INC_N);
      m.w32(mt + INC_P + at * 4, pl);
      m.w32(mt + INC_CODE + at * 4, code);
      m.w32(mt + INC_CARD + at * 4, m.i32(card));
      m.w8(mt + INC_TEXT + i, m.u8(text));
      const q = m.u32(mt + INC_P + m.i32(mt + INC_N) * 4);
      const h = Mv.headingTo(m, p, m.i32(q + 0x48), m.i32(q + 0x4c));
      const dx = B.spinDriftX(m, h, 0x3c);
      const x = m.i32(m.u32(mt + INC_P + m.i32(mt + INC_N) * 4) + 0x48);
      const dy = B.spinDriftY(m, h, 0x3c);
      const y = m.i32(m.u32(mt + INC_P + m.i32(mt + INC_N) * 4) + 0x4c);
      PA.planPath(m, p, (x - dx) | 0, (y - dy) | 0, Mv.paceC(m, p), 0x10, -1, 0);
      const last = m.i32(p + 0x34);
      const soon = (m.i32(mt + 0xb0) + 0x28) | 0;
      const hi = last <= soon ? soon : last;
      const cur = m.i32(mt + 0x108);
      m.w32(mt + 0x108, hi < cur ? cur : hi);
      m.w32(mt + INC_N, (m.i32(mt + INC_N) + 1) | 0);
    }
    if (pts !== 0) m.w32(pl + 0x77c, (m.i32(pl + 0x77c) - mul(pts, pts)) | 0);
    return code;
  }

  // 008c8370 MATCH_REFEREE::judge_challenge (008be440): the referee (this)
  // reacts to the challenge `pl` has just made (its code at +0x8cc) on
  // `other` (0: the ball holder, unless that is pl). With `biased`, a
  // draw on the referee's +0x35c gives a leaning b (towards his own side's
  // player: 5 - r/4, else r/4 - 5) that makes every decision easier or
  // harder. Each kind of challenge runs its own chain of draws, which ends
  // in no decision, a different code (advantage, a different foul, 0 for
  // nothing) or a card in *card (2 booking, 3 red, 4 second booking, 1/2 by
  // +0xaa1 for a caution). Returns the code that stands.
  function judgeChallenge(m, p, pl, card, other, biased) {
    biased &= 0xff;
    const mt_ = () => m.u32(p + 0x68);   // read only where the original uses it
    const rand = n => R.randLogged(m, p, n | 0);
    const code = () => m.i32(pl + 0x8cc);
    const yc = () => (m.u8(pl + 0xaa1) !== 0 ? 1 : 0) + 1;
    const disc = () => m.u8(m.u32(pl + 0xc60) + 0x19);
    const give = (c, ret) => { m.w32(card, c); return ret; };
    const giveYc = ret => give(yc(), ret);
    const ret8cc = c => give(c, code());          // labels that set *card and return +0x8cc
    const big = () => m.i32(mt_() + 0x6d8) > 15;
    let b = 0;
    if (biased !== 0) {
      const r = rand(m.i32(p + 0x35c));
      b = m.u32(pl + 0x6c) === m.u32(p + 0x6c) ? (5 - div(r, 4)) | 0 : (div(r, 4) - 5) | 0;
    }
    if (other === 0) {
      const h = m.u32(mt_() + 0x423f8);
      if ((pl >>> 0) !== h) other = h;
    }
    const inBox = () => JC.inAttackedBoxHere(m, pl);
    const flagged = () => JC.clearOrFlagged(m, pl, other);
    const diving = () => m.i32(other + 0x8cc) === 0xd0;
    // shared tails of the original (named after their addresses)
    const tail8a77 = n => (rand(n) !== 0 ? giveYc(code()) : code());
    const tail8ea1 = n => (rand(n) !== 0 ? giveYc(code()) : code());
    const tail8e79 = n => (rand(n) !== 0 ? ret8cc(2) : tail8ea1(10000));
    const tail8e77 = n => tail8e79(n << 1);
    const tailEnd = n => (rand(n) !== 0 ? giveYc(code()) : code());
    const tail8820 = n => (rand(n) !== 0 ? code() : giveYc(code()));
    const tail8b56 = () => {
      if (rand((10 - b) | 0) !== 0) return give(4, 0x1f8);
      if (rand(mul((10 - b) | 0, 10)) !== 0) return give(2, 0x1f8);
      if (rand(10000) === 0) return 0x1f8;
      return giveYc(0x1f8);
    };
    const tail8da7 = n => {
      if (rand(n) === 0) return give(3, 0x1f8);
      if (rand((b + 10 + mul(disc(), 0x14)) | 0) === 0) return give(2, 0x1f8);
      if (rand(mul((2 - disc()) | 0, 2)) !== 0) return 0x1f8;
      return giveYc(0x1f8);
    };
    const in1f8 = () => {
      const n7 = (10 - b) | 0;
      let n = mul(n7, 2);
      if (other === 0) return code();
      if (diving()) n = mul(n7, 0x14);
      if (rand(n) === 0) return 0x385;
      if (flagged()) {
        if (rand(n7) !== 0) return ret8cc(4);
        return tail8e77(mul(n7, 5));
      }
      if (rand((mul(b, 900) + 5000) | 0) === 0) return ret8cc(3);
      if (rand((b + 10 + mul(disc(), 0x14)) | 0) === 0) return ret8cc(2);
      return tailEnd((mul(disc(), 5) + 2) | 0);
    };
    // the weight of a penalty-box incident, shared by 0x2be / 900 / 0x385 / 0x386
    const boxWeight = (w) => (inBox() ? mul((rand(5) + 2 + div(b, 2)) | 0, w) : w);
    const c = code();
    if (c > 0x25c) {
      switch (c) {
        case 0x2bd: case 0x2bf: case 0x2c0:
          if (other !== 0 && rand(b + 10) === 0 && m.i32(mt_() + 0x6d8) > 10 && m.i32(other + 0x64) < m.i32(pl + 0x64)) {
            return 0x201;
          }
          return code();
        case 0x2be: case 0x386: {
          const k = (b + 10) | 0;
          let w = boxWeight(mul(k, 2));
          if (m.i32(pl + 0x8c8) > 100) w = (w - 0x32 + div(m.i32(pl + 0x8c8), 2)) | 0;
          if (other === 0) return code();
          let cf = 0;
          if (c === 0x386) {
            cf = flagged();
            if (cf) w = (w + 0x32 + mul(b, 8)) | 0;
          }
          if (diving()) w = div(w, 2);
          if (rand(w) !== 0) return code();
          const t = rand(c === 0x2be ? mul(k, 1000) : mul((b + mul((disc() + 1) | 0, 10)) | 0, 1000));
          m.w32(TEMP_A, t);
          if (A.stopFigure(m, pl, 0) <= t) {
            if (c === 0x2be) {
              if (rand(mul(k, 10000)) === 0) return give(3, 0x1f9);
              if (rand(mul((b + 10 + mul(disc(), 6)) | 0, 0x32)) === 0) return give(2, 0x1f9);
              if (rand(mul((4 - disc()) | 0, 5)) === 0) giveYc(0);
              return 0x1f9;
            }
            let n;
            if (!cf) {
              if (rand(mul(k, 10000)) === 0) return give(3, 0x1f6);
              if (rand(mul((b + mul((disc() + 1) | 0, 10)) | 0, 2)) === 0) return give(2, 0x1f6);
              n = (disc() + 2) | 0;
            } else {
              if (rand(k) === 0) return give(3, 0x1f6);
              if (rand((4 - div(b, 2)) | 0) !== 0) return give(2, 0x1f6);
              n = 100;
            }
            if (rand(n) !== 0) giveYc(0);
            return 0x1f6;
          }
          if (rand((div(b, 2) + 5) | 0) === 0) return give(3, 0x1fa);
          if (rand((5 - div(b, 2)) | 0) !== 0) return give(2, 0x1fa);
          if (rand(10) !== 0) giveYc(0);
          return 0x1fa;
        }
        case 800: case 0x321: case 0x322: case 0x323: case 0x324: case 0x325:
          if (G.inAttackedBox(m, pl, m.i32(mt_() + 0x6d0), m.i32(mt_() + 0x6d4)) === 0) {
            if (rand((10 - b) | 0) !== 0) return give(3, 500);
            if (rand(mul((10 - b) | 0, 10)) !== 0) return give(2, 500);
            if (rand(100) !== 0) giveYc(0);
            return 500;
          }
          return code();
        case 0x326: {
          let w = (mul(b, 5) + 0x14) | 0;
          if (m.i32(pl + 0x8c8) > 100) w = (mul(b, 8) - 0x50 + m.i32(pl + 0x8c8)) | 0;
          if (other === 0) return c;
          const cf = flagged();
          if (cf) w = (w + mul((mul(b, 5) + 0x19) | 0, 2)) | 0;
          if (diving()) w = div(w, 2);
          if (rand(w) !== 0) return in1f8();
          if (cf) return tail8b56();
          return tail8da7((mul(b, 0x2ee) + 5000) | 0);
        }
        case 900: case 0x385: {
          const k = (b + 10) | 0;
          let w = boxWeight(mul(k, 2));
          if (m.i32(pl + 0x8c8) > 100) w = (w + m.i32(pl + 0x8c8) - 100 + mul(b, 2)) | 0;
          if (other === 0) return code();
          const cf = flagged();
          if (cf) w = (w + 0x32 + mul(b, 8)) | 0;
          if (diving()) w = div(w, 2);
          if (rand(w) !== 0) return code();
          if (c === 0x385) {
            if (!cf) {
              if (rand(mul(k, 1000)) === 0) give(3, 0);
              else if (rand(mul((b + mul((disc() + 1) | 0, 10)) | 0, 2)) === 0) give(2, 0);
              else if (rand((3 - disc()) | 0) === 0) giveYc(0);
            } else if (rand((10 - b) | 0) === 0) {
              if (rand(mul((10 - b) | 0, 10)) === 0) {
                if (rand(10000) !== 0) giveYc(0);
              } else {
                give(2, 0);
              }
            } else {
              give(4, 0);
            }
            return rand(5) !== 0 ? 0x1f8 : 0x1f6;
          }
          if (rand(mul(k, 200)) === 0) {
            if (rand(2) !== 0) return give(3, 0x1f7);
            if (rand(0x1e) !== 0) return give(2, 0x1f7);
            if (rand(0x32) !== 0) giveYc(0);
            return 0x1f7;
          }
          if (cf) return tail8b56();
          return tail8da7(mul(k, 500));
        }
        default:
          return code();
      }
    }
    if (c === 0x25c) {
      let w = mul((b + 10) | 0, 5);
      if (inBox()) w = (w + 0x32 + mul(b, 8)) | 0;
      if (m.i32(pl + 0x8c8) > 0) w = (w + m.i32(pl + 0x8c8)) | 0;
      if (other === 0) return code();
      const cf = flagged();
      if (cf) w = (w + 0x32 + mul(b, 8)) | 0;
      const q = m.u32(mt_() + 0x423e4);
      if (q !== 0 && q !== (pl >>> 0) && m.u32(q + 0x6c) === m.u32(pl + 0x6c)) return code();
      if (diving()) w = div(w, 2);
      if (rand(w) !== 0) return code();
      if (cf) return tail8b56();
      if (rand(mul((b + 10) | 0, 500)) === 0) return give(3, 0x1f8);
      if (rand((b + 10 + mul(disc(), 0x14)) | 0) === 0) return give(2, 0x1f8);
      if (rand((mul(disc(), 2) + 2) | 0) === 0) return 0x1f8;
      return giveYc(0x1f8);
    }
    switch (c) {
      case 500: {
        const k = (10 - b) | 0;
        if (rand(k) === 0) return big() ? 0x2be : 0x2bd;
        if (m.u32(m.u32(mt_() + 0x68) + 0x3ef0) !== m.u32(pl + 0x70) && (m.u8(pl + 0x882) & 1) === 0) {
          if (rand(mul((b + 10) | 0, 1000)) === 0) return ret8cc(3);
          if (rand(mul((b + mul((disc() + 1) | 0, 10)) | 0, 2)) === 0) return ret8cc(2);
          return tail8820((mul(disc(), -3) + 5) | 0);
        }
        if (rand(k) !== 0) return ret8cc(3);
        const k2 = mul(k, 10);
        if (rand(k2) !== 0) return ret8cc(2);
        return tail8a77(k2);
      }
      case 0x1f5: {
        let n = (3 - div(b, 2)) | 0;
        if (other === 0) return c;
        if (diving()) n = (mul(b, -9) + 0x32) | 0;
        if (rand(n) === 0) return 0x387;
        if (!flagged()) {
          if (rand(mul((b + 10) | 0, 1000)) === 0) return ret8cc(3);
          if (rand((mul((disc() + b) | 0, 2) + 2) | 0) === 0) return ret8cc(2);
          return tail8a77(10);
        }
        if (rand((10 - b) | 0) !== 0) return ret8cc(4);
        if (rand(mul((10 - b) | 0, 10)) !== 0) return ret8cc(2);
        return tail8ea1(100);
      }
      case 0x1f6: {
        let n = mul((10 - b) | 0, 2);
        if (other === 0) return c;
        if (diving()) n = (mul(b, -0x23) + 200) | 0;
        if (rand(n) === 0) return 0x386;
        if (!flagged()) {
          if (rand(mul((b + 100) | 0, 1000)) === 0) return ret8cc(3);
          if (rand(mul((b + mul((disc() + 2) | 0, 5)) | 0, 4)) === 0) return ret8cc(2);
          if (rand(3) !== 0) return code();
          return giveYc(code());
        }
        if (rand((10 - b) | 0) === 0) return ret8cc(4);
        if (rand((4 - div(b, 2)) | 0) !== 0) return ret8cc(2);
        return tailEnd(100);
      }
      case 0x1f7: {
        let n = mul((10 - b) | 0, 0x14);
        if (other === 0) return c;
        if (diving()) n = (mul(b, -0x15e) + 2000) | 0;
        if (rand(n) === 0) return 900;
        if (rand((b + 2) | 0) !== 0) return ret8cc(3);
        if (rand((mul(b, 3) + 0x1e) | 0) !== 0) return ret8cc(2);
        return tailEnd(0x32);
      }
      case 0x1f8:
        return in1f8();
      case 0x1f9: {
        let n = (7 - div(b, 2)) | 0;
        if (other === 0) return m.i32(mt_() + 0x6d8) > 1 ? 0x2be : 0x2bd;
        if (diving()) n = mul((10 - b) | 0, 2);
        if (rand(n) === 0) return m.i32(mt_() + 0x6d8) <= 15 ? 0x387 : 0x2be;
        if (rand((mul(b, 0x5dc) + 10000) | 0) === 0) return ret8cc(3);
        if (rand(mul((b + mul((disc() + 1) | 0, 10)) | 0, 5)) === 0) return ret8cc(2);
        return tail8820(mul((2 - disc()) | 0, 5));
      }
      case 0x1fa: {
        let n = mul((10 - b) | 0, 5);
        if (other === 0) return c;
        if (diving()) n = mul((10 - b) | 0, 0x14);
        if (rand(n) === 0) return big() ? 0x2be : 0x386;
        if (rand((b + 5) | 0) === 0) return ret8cc(3);
        if (rand((5 - div(b, 2)) | 0) !== 0) return ret8cc(2);
        return tail8a77(10);
      }
      case 0x1fb:
        if (rand(mul((0x14 - b) | 0, 0x32)) === 0) return 0;
        if (rand(mul((10 - b) | 0, 5)) !== 0) return ret8cc(3);
        return tail8e79(mul((0x14 - b) | 0, 5));
      case 0x1fc: {
        const n = mul((0x14 - b) | 0, 0x19);
        if (rand(n) === 0) return 0;
        if (rand(n) !== 0) return ret8cc(3);
        if (rand(mul((0x14 - b) | 0, 0x32)) !== 0) return ret8cc(2);
        return tailEnd(100000);
      }
      case 0x1fd: {
        const n = (0x14 - b) | 0;
        if (rand(mul(n, 0x32)) === 0) return 0;
        if (rand(n) !== 0) return ret8cc(3);
        if (rand(mul(n, 5)) !== 0) return ret8cc(2);
        return tailEnd(10000);
      }
      case 0x1fe:
        if (rand(mul((10 - b) | 0, 100)) === 0) return 0;
        if (rand((2 - div(b, 3)) | 0) !== 0) return ret8cc(3);
        return tail8e77((0x19 - b) | 0);
      case 0x1ff:
        if (rand(mul((10 - b) | 0, 100)) === 0) return 0;
        if (rand((mul(b, 0xf) + 100) | 0) === 0) return ret8cc(3);
        if (rand((2 - div(b, 3)) | 0) !== 0) return ret8cc(2);
        return tail8a77(5);
      default:
        return code();
    }
  }

  const api = { judgeFoul, judgeChallenge };
  if (node && typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMReferee = api;
})(this);
