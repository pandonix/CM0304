// Match engine tuning constants, ported from cm0304.exe 4.1.5 (Chinese
// edition; first ported from 4.1.0).
//
// init_engine_constants (4.1.5 00965ae0, 4.1.0 009598d0) fills a block of
// the MATCH object at +0xa0d90 .. +0xa0f88. Several values depend on the
// engine version at MATCH+6 (the MATCH constructor sets 0xe0 = 224 in
// 4.1.5, 0xda in 4.1.0; lower values replay matches recorded by older
// builds). All branches are kept so a recorded match of any version sets up
// the same way. 4.1.5 adds the 0xdb and >= 0xdc branches and three fields
// at +0xa0f2c..+0xa0f34, which moves the block from +0xa0f2c on by 8 bytes
// against 4.1.0 (the half-length double at +0xa0f48 was at +0xa0f40).
(function (root) {
  'use strict';

  const BASE = 0xa0000;

  function initEngineConstants(m, match) {
    const v = m.u16(match + 6);
    const w = (off, val) => m.w32(match + BASE + off, val);

    // +0xa0f48: the double 1.5 (4.1.0: +0xa0f40)
    m.w32(match + 0xa0f48, 0);
    m.w32(match + 0xa0f4c, 0x3ff80000);
    w(0xd9c, v < 0xd1 ? 10 : 11);
    w(0xda4, 100);   // added to CA at kick-off (match rating offset)
    w(0xda8, 133);
    w(0xd94, 50);
    w(0xd98, 15);
    if (v < 0xd2) w(0xf50, 0);
    w(0xf40, 6750);
    w(0xf44, 11);
    if (v >= 0xdd) w(0xf38, 52);
    else if (v >= 0xdb) w(0xf38, 50);
    else w(0xf38, v < 0xd1 ? (v < 0xca ? 62 : 67) : 55);
    w(0xda0, v < 0xdb ? 18 : 10);
    w(0xd90, 500);

    // Per-shirt-group values (+0xdac/+0xdb0 copied to players at kick-off)
    // and a set of small modifiers, by version.
    let dcc = 0;
    if (v >= 0xdc) {
      w(0xdac, 5000); w(0xdb0, 5000);
      w(0xdb4, 4); w(0xdb8, -1); w(0xdc0, -1); w(0xdbc, -1);
      w(0xdc8, 7); w(0xdcc, 8); w(0xdc4, 8); w(0xdd0, 9); w(0xdd4, 11);
    } else if (v === 0xdb) {
      w(0xdac, 5000); w(0xdb0, 5000);
      w(0xdb4, 1); w(0xdb8, 1); w(0xdbc, 1); w(0xdc0, 2); w(0xdc8, 4); w(0xdcc, 5);
      w(0xdc4, 6); w(0xdd0, 6); w(0xdd4, 8);
    } else if (v === 0xda) {
      w(0xdb8, -6); w(0xdbc, -6);
      dcc = 4;
      w(0xdac, 5000); w(0xdb0, 5000);
      w(0xdb4, 12); w(0xdc0, -5); w(0xdc8, -1);
      w(0xdc4, 4); w(0xdd0, 4); w(0xdd4, 9);
      w(0xdcc, dcc);
    } else if (v > 0xd3) {
      w(0xdac, 5000); w(0xdb0, 5000);
      w(0xdcc, 0);
      w(0xdb4, 12); w(0xdb8, -3); w(0xdc0, -2); w(0xdbc, -3); w(0xdc8, -1);
      w(0xdc4, 2); w(0xdd0, 2); w(0xdd4, 5);
    } else {
      w(0xdb0, 5500); w(0xdac, 5500);
      let tail = true;   // the shared stores at the end of the < 0xd4 branches
      if (v < 0xd2) {
        if (v < 0xd1) {
          if (v > 0xcd) {
            w(0xdb8, 0); w(0xdc0, 0); w(0xdbc, 0); w(0xdc8, 0); w(0xdcc, 0);
            w(0xdb4, -3); w(0xdc4, 5); w(0xdd0, 5); w(0xdd4, 10);
            tail = false;
          } else {
            if (v < 0xca) {
              w(0xdb4, 3); w(0xdc0, 1); w(0xdc4, 3); w(0xdd0, 3); w(0xdd4, 3);
            } else {
              w(0xdb4, 0); w(0xdc0, 0); w(0xdc4, 0); w(0xdd0, 0); w(0xdd4, 0);
            }
            w(0xdbc, 0);
          }
        } else {
          w(0xdb4, 6); w(0xdc0, 1); w(0xdbc, 1); w(0xdc4, 4); w(0xdd0, 3); w(0xdd4, 5);
        }
      } else {
        w(0xdb4, 9); w(0xdc0, 0); w(0xdc4, 0); w(0xdd0, 1); w(0xdd4, 5);
        w(0xdbc, 0);
      }
      if (tail) {
        w(0xdb8, 0); w(0xdc8, 0);
        w(0xdcc, 0);
      }
    }

    w(0xdd8, -75); w(0xddc, -75);
    w(0xdf0, v < 0xca ? 125 : 250);
    w(0xde4, v < 0xc9 ? 500 : 400);
    w(0xdfc, v < 0xd1 ? 25 : 40);
    w(0xde0, 125); w(0xde8, 175); w(0xdec, -100); w(0xdf4, 50); w(0xdf8, 10);
    w(0xe1c, 500); w(0xe00, -100);
    if (v < 0xd2) {
      w(0xe04, 200); w(0xe08, 225); w(0xe0c, 250); w(0xe10, 125); w(0xe14, 150); w(0xe18, 175);
    } else {
      w(0xe04, 300); w(0xe08, 350); w(0xe0c, 400); w(0xe10, 175); w(0xe14, 225); w(0xe18, 275);
    }
    w(0xe4c, 250);
    w(0xe54, v < 0xc9 ? 500 : 100);
    w(0xe24, 100); w(0xe3c, 100); w(0xe48, 100); w(0xe30, 4); w(0xe34, 4);
    w(0xe5c, v < 0xc9 ? 750 : 1000);
    w(0xe20, 35); w(0xe28, 200); w(0xe2c, 350); w(0xe38, 50); w(0xe40, -200); w(0xe44, -50);
    w(0xe50, -1000); w(0xe58, 700); w(0xe60, -750); w(0xe64, 300); w(0xe68, 200); w(0xe6c, -200);
    w(0xe70, 1000); w(0xe74, 750); w(0xe78, 500); w(0xe7c, 2000); w(0xe80, -250); w(0xe84, 1000);
    w(0xe88, 1000); w(0xe90, 30); w(0xe98, 250); w(0xe9c, -1000); w(0xea0, -750);
    if (v < 0xd4) {
      w(0xe94, 200); w(0xeb0, 100); w(0xeac, 100);
      if (v < 0xc9) { w(0xea8, 500); w(0xea4, 350); } else { w(0xea8, 450); w(0xea4, 300); }
    } else {
      w(0xea8, 750); w(0xea4, 450); w(0xe94, 300); w(0xeac, 100); w(0xeb0, 200);
    }
    w(0xeb4, -500); w(0xee8, -500); w(0xe8c, 200); w(0xeb8, -25); w(0xebc, -100); w(0xec0, -250);
    w(0xec4, -150); w(0xec8, -50); w(0xee0, -5); w(0xee4, -20); w(0xecc, -750); w(0xed0, -375);
    w(0xed4, -1000); w(0xed8, -225); w(0xedc, -750); w(0xeec, -1000); w(0xef0, -10); w(0xf00, -10);
    w(0xef8, -10); w(0xef4, -10); w(0xefc, -100); w(0xf08, -100); w(0xf10, -300);
    if (v < 0xca) { w(0xf0c, -100); w(0xf04, -100); } else { w(0xf0c, -50); w(0xf04, -50); }
    // 4.1.5: fixed (4.1.0: 300 / 100 below version 0xc9, else 750 / 300).
    w(0xf14, 500); w(0xf18, 200);
    if (v < 0xdb) {
      w(0xf1c, -500); w(0xf20, -200); w(0xf24, 200); w(0xf28, 500);
      w(0xf2c, 0); w(0xf30, 0); w(0xf34, 0);
    } else {
      w(0xf1c, -300); w(0xf20, -150); w(0xf24, 100); w(0xf28, 200);
      w(0xf2c, -300); w(0xf30, -150); w(0xf34, 200);
    }
    w(0xf54, 1000); w(0xf58, 750); w(0xf5c, 750); w(0xf60, 500); w(0xf64, 1500); w(0xf68, 1000);
    w(0xf6c, 750); w(0xf70, 500); w(0xf74, 1000); w(0xf78, 250); w(0xf7c, 200); w(0xf80, 1000);
    w(0xf84, 1000); w(0xf88, -10);
  }

  const api = { initEngineConstants };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMConstants = api;
})(this);
