// P3-M13: the packers of the after-match statistics record -> JS port. Keys
// are 4.1.5 addresses; the 4.1.0 partner follows in the comment.
'use strict';
const SP = require('../core/stats-pack.js');
const SW = require('../io/stats-world.js');

// The fixtures' memory-buffer stream and people lists
// (tools/match-oracle/groups_p3m13.py), mirrored by SW.memoryStream.
const bool = v => (v ? 1 : 0);
const io = SW.memoryStream();

const PORTS = {
  '008c20e0': (m, ecx, [st]) => bool(SP.packMatchStats(m, ecx, st, io)),  // 4.1.0 008b83b0
  '008c27b0': (m, ecx, [st]) => bool(SP.packTeamStats(m, ecx, st, io)),  // 4.1.0 008b8a80
  '008c3f30': (m, ecx, [st]) => bool(SP.packPlayerStats(m, ecx, st, io)),  // 4.1.0 008ba220
  '008c3290': (m, ecx, [st]) => bool(SP.packIncident(m, ecx, st, io)),  // 4.1.0 008b9560
};

module.exports = { PORTS };
