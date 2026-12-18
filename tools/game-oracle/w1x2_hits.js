// W1-X2: a preload (node --require) that counts the calls of the ports
// W1-X2 changed (they used to re-read their stack arguments from their own
// argument slots) while a test runs, and whether each call's argument
// slots held the arguments passed (a pushing caller) or not. Prints one
// line per address at exit (stderr); nothing is written to disk.
//   NODE_OPTIONS="--max-old-space-size=3000 --require <this>" node --test <file>
'use strict';
const path = require('path');
const G = path.join(__dirname, '../../src/game');
const FIXED = {
  'game-db-managers.js': [0x004f00a0, 0x0040cb30, 0x006b1410],
  'game-db-mgrs2.js': [0x0078a000, 0x00652c30],
  'game-db-small-mgrs.js': [0x0076f1f0, 0x0078b9c0, 0x00787710, 0x0079b900, 0x0071baa0, 0x0071a800, 0x0071b990],
  'game-rules-comps.js': [0x007f4310, 0x007f6490, 0x008ba260, 0x008b9bb0],
  'game-rules-groups.js': [0x006c8ee0, 0x0088cf20],
};
const hits = new Map();
for (const [f, addrs] of Object.entries(FIXED)) {
  const P = require(path.join(G, f)).PORTS;
  for (const a of addrs) {
    const fn = P[a];
    if (!fn) throw new Error('w1x2_hits: no port ' + a.toString(16) + ' in ' + f);
    const h = { calls: 0, pushed: 0, other: 0 };
    hits.set(a, h);
    P[a] = function (R, ecx, ...args) {
      h.calls++;
      let same = true;
      for (let i = 0; i < args.length && same; i++) {
        if (args[i] === undefined || args[i] === null) continue;
        same = R.m.u32((R.sp + 4 + 4 * i) >>> 0) === (args[i] >>> 0);
      }
      if (same) h.pushed++; else h.other++;
      return fn(R, ecx, ...args);
    };
  }
}
process.on('exit', () => {
  for (const [a, h] of hits) {
    process.stderr.write('w1x2-hit ' + a.toString(16).padStart(8, '0') + ' calls ' + h.calls +
      ' pushed ' + h.pushed + ' not-pushed ' + h.other + '\n');
  }
});
