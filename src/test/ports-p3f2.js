// P3-F2: 00912020, the batch 4f root (the player on the ball picks the kick
// to make) -> JS port. Keys are 4.1.5 addresses; the 4.1.0 partner follows
// in the comment.
'use strict';
const PC = require('../core/pass-choice.js');

// Block probes of 00912020: the fixture passes two extra arguments (the
// original ignores them): PROBE and the address of a dump area; the stop
// address is the dump's first dword (see groups_p3f2.py).
const PROBE = 0x50334632;

const PORTS = {
  // In progress: labels not ported yet throw "not ported" (shadow: uncovered).
  '00912020': (m, ecx, args) => (args.length >= 4 && args[2] === PROBE
    ? PC.choosePass(m, ecx, args[0], args[1], { at: m.u32(args[3]), dump: args[3] })
    : PC.choosePass(m, ecx, args[0], args[1])),  // 4.1.0 00906ed0
};

module.exports = { PORTS };
