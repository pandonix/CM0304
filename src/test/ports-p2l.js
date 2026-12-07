// P2-L: the large functions of batch 4a and MATCH_PLAYER::action -> JS port.
// Keys are 4.1.5 addresses; the 4.1.0 partner follows in the comment.
'use strict';
const CM = require('../core/commentary.js');
const KO = require('../core/kickout.js');
const G = require('../core/geometry.js');
const CH = require('../core/chance.js');
const JC = require('../core/challenge.js');
const PA = require('../core/pathing.js');
const RF = require('../core/referee.js');
const OF = require('../core/offside.js');
const PO = require('../core/positioning.js');

const s = v => v | 0;

const PORTS = {
  '008fb5a0': (m, ecx) => CM.shotLine(m, ecx),  // 4.1.0 008f0df0
  '008cdb20': (m, ecx, [h, st]) => KO.offsetX(m, h, s(st)),  // 4.1.0 008c3890
  '008cdb60': (m, ecx, [h, st]) => KO.offsetY(m, h, s(st)),  // 4.1.0 008c38d0
  '008f7b40': (m, ecx, [hands]) => KO.kickAway(m, ecx, hands),  // 4.1.0 008ed480
  '008d0750': (m, ecx, [x0, y0, x1, y1, out]) => G.angleToNudged(m, x0, y0, x1, y1, out),  // 4.1.0 008c6200
  '008f6b80': (m, ecx, [x, y]) => G.inAttackedBox(m, ecx, x, y),  // 4.1.0 008ec4b0
  '008fdcb0': (m, ecx, [line]) => CM.lineAllowed(m, ecx, line),  // 4.1.0 008f3500
  '008d2980': (m, ecx, [team, a, b, c, flag, kind]) => CH.chanceValue(m, ecx, team, a, b, c, flag, kind),  // 4.1.0 008c83e0
  '0090f190': (m, ecx, [mg, alone, np, any]) => JC.clearThrough(m, ecx, s(mg), alone, np, any),  // 4.1.0 00904210
  '0090f4f0': (m, ecx, [q]) => JC.clearOrFlagged(m, ecx, q),  // 4.1.0 00904430
  '00904de0': (m, ecx) => JC.inAttackedBoxHere(m, ecx),  // 4.1.0 008fa550
  // P2-L2
  '008c6ef0': (m, ecx, [x, y, sp, fl, t, b]) => PA.planPath(m, ecx, x, y, sp, fl, t, b),  // 4.1.0 008bd030
  '00972f70': (m, ecx, [pl, op, code, card, text, quiet]) => RF.judgeFoul(m, ecx, pl, op, code, card, text, quiet),  // 4.1.0 009665f0
  '008c8370': (m, ecx, [pl, card, other, biased]) => RF.judgeChallenge(m, ecx, pl, card, other, biased),  // 4.1.0 008be440
  // P2-L3
  '008cae40': (m, ecx, [team, passer, target, strict, ball, extra]) =>
    OF.offsidePlayer(m, ecx, team, passer, target, strict, ball, extra),  // 4.1.0 008c0f10
  '008f5b80': (m, ecx, [x, y, sp, fl]) => PA.runTo(m, ecx, x, y, sp, fl),  // 4.1.0 008eb4c0
  '00910860': (m, ecx, [bx, by, ox, oy, kick, own]) => PO.formationPoint(m, ecx, bx, by, ox, oy, kick, own),  // 4.1.0 00905710
};

module.exports = { PORTS };
