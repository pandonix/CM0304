// P3-Q: the position comparators the team selection hands to qsort and
// their +0x882 tests -> JS port. Keys are 4.1.5 addresses; the 4.1.0
// partner follows in the comment. (qsort itself, with every comparator,
// is '7c36695f' in ports-p1m.js.)
'use strict';
const SK = require('../core/sort-keys.js');

const PORTS = {
  '0096c1e0': (m, ecx, [a, b]) => SK.byC08Wide(m, a, b),  // 4.1.0 0095fa80
  '0096c300': (m, ecx, [a, b]) => SK.byC08Centre(m, a, b),  // 4.1.0 0095fba0
  '0096c420': (m, ecx, [a, b]) => SK.byBb0Centre(m, a, b),  // 4.1.0 0095fcc0
  '0096c5d0': (m, ecx, [a, b]) => SK.byBb0Wide(m, a, b),  // 4.1.0 0095fe70
  '0095cee0': (m, ecx, [mask]) => SK.flag8(m, ecx, mask),  // 4.1.0 00950bb0
  '008f3ee0': (m, ecx, [mask]) => SK.flag30(m, ecx, mask),  // 4.1.0 008e9820
  '008f3e60': (m, ecx, [mask]) => SK.flag38Line(m, ecx, mask),  // 4.1.0 008e97a0
};

module.exports = { PORTS };
