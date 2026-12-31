// W2D: which sentence a message of the news says, for the functions of the
// original that choose among many (docs/game-w2c.md, section 32). Written by
// tools/game-oracle/text_choice.py from the user's exe, not by hand: the
// tests of the original in its order, and the address of the sentence said (0
// none; negative: the string is set to it, 0097cef0). x is the scribe of
// game-day-txt.js: b, s, w, d a field of the message; id(o) the number of the
// record at o; sort(o) the kind of match at o (004143b0).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const u32 = v => v >>> 0, i8 = v => v << 24 >> 24, i16 = v => v << 16 >> 16;

  // 00572dcf .. 00573135, 00570ce0 (409): before a match, the heading
  function beforeHead(x) {
    const { w, sort } = x;
    switch (i16(w(0x40))) {
      case 1: return 0x00b7db4c;
      case 2: return 0x00b7db18;
      case 3: return 0x00b7dae4;
      case 4: return 0x00b7da84;
      case 5: return 0x00b7da20;
      case 6: return 0x00b7d9b8;
      case 7: return 0x00b7d980;
      case 8: return 0x00b4c250;
      case 9: return 0x00b7d868;
      case 0xa: return 0x00b7d844;
      case 0xb: return 0x00b7d800;
      case 0xc:
        switch (i16(sort(0x78))) {
          case 1: return 0x00b7d7a0;
          case 2: case 3: case 4: case 5: return 0x00b7d778;
          case 6: case 0xc: return 0x00b7d758;
          case 7: return 0x00b7d734;
          case 8: return 0x00b7d710;
          case 9: return 0x00b7d6dc;
          case 0xa: return 0x00b7d6a4;
          case 0xb: default: return 0x00b7d658;
          case 0xd: case 0xe: case 0xf: return 0x00b7d67c;
        }
      case 0xd: return 0x00b7d5c8;
      case 0xe: return 0x00b7d59c;
      case 0xf: return 0x00b7d570;
      case 0x10: return 0x00b7d53c;
      case 0x11: return 0x00b7d4e0;
      case 0x12: return 0x00b7d4b0;
      case 0x13: return 0x00b7d47c;
      case 0x14: return 0x00b7d3ec;
      case 0x15: return 0x00b7d3b0;
      case 0x16: return 0x00b7d344;
      case 0x17: return 0x00b7d2d0;
      case 0x18: return 0x00b7d264;
      case 0x19: return 0x00b7d238;
      case 0x1a: return 0x00b7d204;
      case 0x1b: return 0x00b7d1d0;
      case 0x1c: return 0x00b7d1a0;
      case 0x1d: return 0x00b7d138;
      case 0x1e: return 0x00b7d178;
      case 0x1f: return 0x00b7d094;
      case 0x20: return 0x00b7d108;
      case 0x21: return 0x00b7d0cc;
      case 0x22: return 0x00b7d050;
      case 0x23: return 0x00b7d000;
      case 0x24: return 0x00b7cfc0;
      case 0x25: return 0x00b7cedc;
      case 0x26: return 0x00b7ceac;
      case 0x27: return 0x00b7ce68;
      case 0x28: return 0x00b7d894;
      case 0x29: return 0x00b7dab4;
      case 0x2a: return 0x00b7d8c0;
      case 0x2b: return 0x00b7d7c8;
      case 0x2c: return 0x00b7d514;
      case 0x2d: return 0x00b7d384;
      case 0x2e: return 0x00b7cf90;
      case 0x2f: return 0x00b7cf48;
      case 0x30: return 0x00b7cf10;
      case 0x31: return 0x00b7ce38;
      case 0x32: return 0x00b7ce00;
      case 0x33: return 0x00b7da54;
      case 0x34: return 0x00b7d824;
      case 0x38: return 0x00b7d9e4;
      case 0x3d: return 0x00b7d5fc;
      case 0x42: return 0x00b7d2a0;
      case 0x47: return 0x00b7d8e8;
      case 0x51: return 0x00b7d940;
      case 0x52: return 0x00b7d918;
      case 0x53: return 0x00b7d628;
      case 0x54: return 0x00b7d450;
      case 0x55: return 0x00b7d428;
      case 0x56: case 0x57: return 0x00b7d308;
    }
  }

  // 00568bc2 .. 005691c6, 00567a60 (408): after a match, the heading
  function afterHead(x) {
    const { w, id } = x;
    switch (i16(w(0x44))) {
      case 1: case 2: case 3: case 4: case 5: case 6: return 0x00b53020;
      case 7: case 8: return 0x00b52fc8;
      case 9: return 0x00b52f90;
      case 0xa: return 0x00b52f64;
      case 0xc: case 0x1e: return 0x00b52ed8;
      case 0xd: return 0x00b52eb4;
      case 0xf: return 0x00b52e34;
      case 0x10: case 0x20: return 0x00b528b4;
      case 0x11: return [0x00b52dd8, 0x00b52da4, 0x00b52d6c, 0x00b52d2c, 0x00b52cf4, 0x00b52cb0][id(0x3c) % 6];
      case 0x12: return 0x00b529e8;
      case 0x13: return 0x00b529ac;
      case 0x14: return 0x00b52988;
      case 0x15: return 0x00b52948;
      case 0x16: return 0x00b52880;
      case 0x17: return 0x00b52828;
      case 0x18: return 0x00b527f4;
      case 0x19: return 0x00b527d0;
      case 0x1a: return 0x00b52798;
      case 0x1b: return 0x00b52768;
      case 0x1c: return 0x00b52f24;
      case 0x1d: return 0x00b52f04;
      case 0x1f: return 0x00b52e0c;
      case 0x21: return 0x00b528e0;
      case 0x22: return 0x00b52910;
      case 0x23: return 0x00b52e70;
      case 0x24: return 0x00b5284c;
      case 0x25: return 0x00b52710;
      case 0x26: return 0x00b526c0;
      case 0x27: return 0x00b52688;
      case 0x28: return 0x00b5264c;
      case 0x29: return 0x00b5261c;
      case 0x2a: return 0x00b525dc;
      case 0x2b: return 0x00b525ac;
      case 0x2c: return 0x00b52584;
      case 0x2d: return 0x00b52564;
      case 0x2e: return 0x00b52538;
      case 0x2f: return 0x00b52510;
      case 0x30: return 0x00b524e8;
      case 0x31: return 0x00b524c8;
      case 0x32: return 0x00b52490;
      case 0x33: return 0x00b52474;
      case 0x34: return 0x00b52430;
      case 0x35: return 0x00b52400;
      case 0x36: return 0x00b523e0;
      case 0x37: return 0x00b523c0;
      case 0x38: return 0x00b52388;
      case 0x39: return 0x00b52360;
      case 0x3a: return 0x00b52338;
      case 0x3b: return 0x00b52308;
      case 0x3c: return 0x00b522d8;
      case 0x3d: return 0x00b522ac;
      case 0x3e: return 0x00b52280;
      case 0x3f: return 0x00b5225c;
      case 0x40: return [0x00b52be4, 0x00b52bb4, 0x00b52a64, 0x00b52b80, 0x00b52adc][id(0x3c) % 5];
      case 0x41: return [0x00b52adc, 0x00b52abc, 0x00b52a94, 0x00b52a64, 0x00b52a44][id(0x3c) % 5];
      case 0x45: return 0x00b52210;
      case 0x46: return 0x00b521ec;
      case 0x47: return 0x00b521bc;
      case 0x48: return 0x00b52180;
      case 0x49: return 0x00b52154;
      case 0x4a: return 0x00b5211c;
      case 0x4b: return 0x00b52090;
      case 0x4c: return 0x00b51ff8;
      case 0x4d: return 0x00b51f98;
      case 0x4e: return 0x00b51f20;
      case 0x4f: return 0x00b51ea8;
      case 0x50: case 0x51: return 0x00b51e6c;
      case 0x52: return 0x00b51e3c;
      case 0x53: return 0x00b51e08;
      case 0x54: return 0x00b51dd0;
      case 0x55: return 0x00b51da0;
      case 0x56: return 0x00b51d70;
      case 0x57: return 0x00b51cd0;
      case 0x58: return 0x00b51c28;
      case 0x59: return 0x00b51b80;
      case 0x5a:
        return id(0x3c) % 2 !== 0 ? 0x00b51b40 : 0x00b51b08;
      case 0x5b:
        return id(0x3c) % 2 !== 0 ? 0x00b51ad8 : 0x00b51aac;
      case 0x5c:
        return id(0x3c) % 2 !== 0 ? 0x00b51a6c : 0x00b51a18;
      case 0x5d:
        return id(0x3c) % 2 !== 0 ? 0x00b519d0 : 0x00b5198c;
      case 0x5e:
        return id(0x3c) % 2 !== 0 ? 0x00b51948 : 0x00b51900;
      case 0x5f:
        return id(0x3c) % 2 !== 0 ? 0x00b518c8 : 0x00b51880;
      case 0x60:
        return id(0x3c) % 2 !== 0 ? 0x00b52b44 : 0x00b52b10;
      case 0x61:
        return id(0x3c) % 2 === 0 ? 0x00b52b44 : 0x00b52a1c;
      case 0x62:
        return id(0x3c) % 2 !== 0 ? 0x00b52c44 : 0x00b52c14;
    }
  }

  // 00570d4d .. 00572b32, 00570ce0
  function before(x) {
    const { b, w, d, id, sort } = x;
    switch (i16(w(0x40))) {
      case 1:
        if (b(0xff)) return 0x00b91038;
        if (b(0x90)) {
          if ((d(0x78) | d(0x7c)) !== 0) return 0x00b90fb8;
          if (b(0x9e)) return 0x00b90eb0;
          return b(0x9d) ? 0x00b90d78 : 0x00b90c90;
        }
        if (b(0x98) && d(0x28)) return 0x00b90b78;
        if (b(0x9a)) {
          if (!b(0xad) && b(0xa1)) {
            if (b(0x98)) return 0x00b90a58;
            return b(0x97) ? 0x00b90940 : 0x00b90838;
          }
          if (b(0x97)) return 0x00b90730;
          return b(0x9e) ? 0x00b90610 : 0x00b90538;
        }
        if (b(0x97)) return 0x00b90450;
        if (b(0x93) && b(0xa0)) return 0x00b90330;
        if (id(0x2c) % 3 !== 0) {
          return id(0x2c) % 3 !== 1 ? 0x00b90208 : 0x00b900e8;
        }
        return 0x00b8ffc0;
      case 2:
        if (b(0x97)) {
          if (b(0x9a) && d(0x28)) {
            return id(0x2c) % 3 !== 0 ? 0x00b8fe20 : 0x00b8fd40;
          }
          return id(0x2c) % 3 !== 0 ? 0x00b8fc00 : 0x00b8fad0;
        }
        if (b(0x98)) return 0x00b8f998;
        return b(0x9a) && d(0x28) ? 0x00b8f850 : 0x00b8f738;
      case 3:
        if (b(0x98)) return 0x00b8f628;
        if (b(0x9a) && d(0x28)) return 0x00b8f560;
        if (b(0x9d) && d(0x28)) return 0x00b8f3f0;
        if (b(0xc8) && d(0x28)) return 0x00b8f250;
        return b(0xab) ? 0x00b8f0c8 : 0x00b8f050;
      case 4:
        if (b(0x97) && b(0x9a) && b(0xa0) && d(0x28)) return 0x00b8ed50;
        if (b(0x98)) {
          if (b(0x9a) && d(0x28)) return 0x00b8ec78;
          if (b(0x9b) && d(0x28)) return 0x00b8ebb0;
        }
        if (b(0x9d) && b(0x9b) && b(0x42) && d(0x28)) return 0x00b8ea80;
        if ((b(0x9a) & b(0x9e)) !== 0 && b(0x42) && d(0x28)) return 0x00b8e940;
        return (b(0x9d) & b(0x98)) !== 0 && d(0x28) ? 0x00b8e888 : 0x00b8e7e0;
      case 5:
        if (b(0x9d) && b(0x9a) && d(0x28)) return 0x00b8e0e8;
        return b(0x9b) && b(0x42) ? 0x00b8dfa0 : 0x00b8de78;
      case 6:
        if (b(0x9a) && b(0x42) && d(0x28)) return 0x00b8d6c0;
        if (b(0x9b)) {
          if (b(0x9e) && b(0x42)) return 0x00b8d570;
          if (b(0x42)) return 0x00b8d498;
        }
        return b(0x97) && d(0x28) ? 0x00b8d3a0 : 0x00b8d2f0;
      case 7:
        if (b(0x9a) && d(0x28)) return 0x00b8d1e8;
        if (b(0x9b)) {
          if (b(0x9d) && b(0x42) && d(0x28)) return 0x00b8d080;
          if (b(0x98) && d(0x28)) return 0x00b8cfa8;
        }
        return b(0x97) && d(0x28) ? 0x00b8cec0 : 0x00b8cdf8;
      case 8:
        return b(0x54) ? 0x00b8b9c8 : 0x00b8b930;
      case 9:
        if (b(0x9b)) {
          if (b(0x98) && b(0x42) && d(0x28)) return 0x00b8b280;
          if (b(0x97) && d(0x28)) return 0x00b8b110;
        }
        if (b(0x9d) && b(0x42) && b(0xa1) && d(0x28)) return 0x00b8af90;
        if (b(0x9a)) {
          return b(0x98) && d(0x28) ? 0x00b8ae70 : 0x00b8ad70;
        }
        return 0x00b8ace0;
      case 0xa:
        if (b(0x9a)) {
          if (b(0xa0) && d(0x28)) return 0x00b8abc8;
          if (b(0xa1) && d(0x28)) return 0x00b8aab0;
          if (b(0x93) && d(0x28)) return 0x00b8a9a8;
          if (b(0x9d) && d(0x28)) return 0x00b8a850;
        }
        if (b(0x9b) && b(0x97) && d(0x28)) return 0x00b8a6d0;
        if (b(0x9e) && b(0x9b) && d(0x28)) return 0x00b8a5a8;
        return b(0x9a) && d(0x28) ? 0x00b8a498 : 0x00b8a3f0;
      case 0xb:
        if (b(0x9d) && b(0x9a) && d(0x28)) return 0x00b89e60;
        if (b(0x97) && b(0x9b)) return 0x00b89d48;
        if (b(0x9b)) {
          if (b(0xa0)) return 0x00b89c30;
          if (b(0xa1)) return 0x00b89b20;
        }
        if (b(0x9a) && d(0x28)) return 0x00b89a10;
        return b(0x9b) ? 0x00b89900 : 0x00b89878;
      case 0xc:
        switch (i16(sort(0x78))) {
          case 1: return 0x00b890d0;
          case 2: case 3: return 0x00b89028;
          case 4: case 5: return 0x00b88f68;
          case 6: case 0xc:
            if (i8(b(0xb5)) < 0) {
              if (!b(0xa8) && !b(0xa9)) {
                if (i8(b(0xae)) > 0) return 0x00b88d68;
                return b(0xad) ? 0x00b88ca8 : 0x00b88bf0;
              }
              return 0x00b88e20;
            }
            if (i8(b(0xae)) > 0) return 0x00b88d68;
            return b(0xad) ? 0x00b88ca8 : 0x00b88bf0;
          case 7:
            return b(0x93) ? 0x00b88ab8 : 0x00b88a10;
          case 8: return 0x00b88928;
          case 9: return 0x00b887f8;
          case 0xa: return 0x00b88730;
          case 0xb: return 0x00b88660;
          default:
            if (b(0x98)) {
              if (b(0x9b) && b(0xa0) && d(0x28)) return 0x00b88528;
              if (b(0x9b) && b(0xa1) && d(0x28)) return 0x00b883f0;
            }
            if (b(0x9a)) {
              if (b(0xa0) && d(0x28)) return 0x00b88300;
              if (b(0x9d)) return 0x00b881c8;
            }
            if (b(0x98)) {
              if (b(0x9a) && d(0x28)) return 0x00b880e0;
              if (b(0x9b)) return 0x00b87fb8;
            }
            if (b(0x9a) && d(0x28)) return 0x00b87ed0;
            return b(0x9b) ? 0x00b87e20 : 0x00b87db0;
        }
      case 0xd:
        if (b(0x9b)) {
          return b(0x98) ? 0x00b87270 : 0x00b87168;
        }
        if (b(0x9a)) return 0x00b87070;
        if (b(0x97) && d(0x28)) return 0x00b86f60;
        return b(0x9d) ? 0x00b86e78 : 0x00b86df8;
      case 0xe:
        if (b(0x9b)) {
          if (b(0x97) && d(0x28)) return 0x00b86cd8;
          if (b(0x98) && d(0x28)) return 0x00b86be8;
          if (b(0x9e) && d(0x28)) return 0x00b86ac8;
        }
        if (b(0x9a)) {
          if (b(0x97) && d(0x28)) return 0x00b86940;
          if (b(0x9d) && d(0x28)) return 0x00b86790;
          if (d(0x28)) return 0x00b866d0;
        }
        return 0x00b86640;
      case 0xf:
        if (b(0x9a) && d(0x28)) return 0x00b86550;
        if (b(0x9b)) {
          return b(0x9e) ? 0x00b863e0 : 0x00b862a8;
        }
        return 0x00b861e8;
      case 0x10:
        if (b(0x97) && b(0x9b) && d(0x28)) return 0x00b860c8;
        if (b(0x9d) && b(0x9a) && d(0x28)) return 0x00b86018;
        if (b(0x9a)) return 0x00b85f50;
        if (b(0x9b)) {
          if (b(0x98)) return 0x00b85e60;
          if (b(0x9e) && d(0x28)) return 0x00b85d28;
        }
        return b(0x97) ? 0x00b85c20 : 0x00b85ba0;
      case 0x11:
        if (b(0x9a)) {
          if (b(0x93) && d(0x28)) return 0x00b85158;
          if (b(0x98)) return 0x00b85030;
        }
        if (b(0x9b)) {
          if (b(0x98)) return 0x00b84ef8;
          return b(0x9e) ? 0x00b84db8 : 0x00b84c78;
        }
        return b(0x9a) ? 0x00b84b68 : 0x00b84b00;
      case 0x12:
        if (b(0x9b) && i16(w(0x88)) < -0x23) return 0x00b849d8;
        if (b(0x98) && b(0xa0)) return 0x00b848b8;
        if (b(0x9a)) {
          if (b(0xa0)) return 0x00b847c8;
          if (b(0x93)) return 0x00b846d8;
          if (d(0x28)) return 0x00b845a0;
        }
        if (i16(w(0x88)) < -0xf && b(0x9e) && d(0x28)) return 0x00b84468;
        if (b(0xa1) && b(0x9b)) return 0x00b84340;
        return i16(w(0x88)) < -0xf ? 0x00b84208 : 0x00b841a0;
      case 0x13:
        if (b(0x9b)) {
          if (b(0x97)) return 0x00b84080;
          if (b(0x9d)) return 0x00b83f30;
          if (b(0x98)) return 0x00b83e48;
        }
        if (b(0x97) && b(0xa0)) return 0x00b83d58;
        if (b(0x9a)) {
          if (b(0x97)) return 0x00b83c08;
          if (d(0x28)) return 0x00b83b48;
        }
        if (b(0xa3) && b(0x9e) && d(0x28)) return 0x00b83a18;
        return b(0xa1) ? 0x00b838f8 : 0x00b83f30;
      case 0x14:
        if (!d(0x34)) return 0x00b82a78;
        if (b(0x9b) && b(0x9d) && d(0x28)) return 0x00b828a8;
        if (b(0x91) && b(0x96) && d(0x28)) return 0x00b82710;
        if (b(0x9e) && b(0xa0) && d(0x28)) return 0x00b824c0;
        if (b(0x9a) && d(0x28)) {
          if (id(0x2c) % 4 !== 0) {
            return id(0x2c) % 4 !== 1 ? 0x00b82338 : 0x00b821e0;
          }
          return 0x00b82040;
        }
        if (b(0xc9) && d(0x28)) return 0x00b81eb8;
        if (b(0x9e) && d(0x28)) return 0x00b81d28;
        return b(0x91) && d(0x28) ? 0x00b81bb8 : [0x00b81af8, 0x00b819b0, 0x00b818a8, 0x00b81780, 0x00b816a8][id(0x2c) % 5];
      case 0x15:
        if (b(0xc8)) return 0x00b81590;
        if (b(0x9b) && i16(w(0x88)) < -0xf) return 0x00b81460;
        if (b(0x9d) && b(0x97)) return 0x00b812e0;
        if (b(0xa0) && b(0x97)) return 0x00b81158;
        if (b(0x9d) && b(0x9b)) return 0x00b81000;
        if (b(0x9a) && d(0x28)) return 0x00b80ec0;
        if (b(0x98) && d(0x28)) return 0x00b80d88;
        return d(0x34) ? 0x00b80ce0 : 0x00b80c58;
      case 0x16:
        if (b(0xa1)) return 0x00b80758;
        if (b(0xa0)) return 0x00b80600;
        if (b(0x9a)) return 0x00b80548;
        if (b(0x9b)) {
          return b(0x93) ? 0x00b803f0 : 0x00b802a0;
        }
        return 0x00b80228;
      case 0x17:
        if (b(0xa1)) return 0x00b7f550;
        if (b(0xa0)) return 0x00b7f480;
        if (b(0x9a) && d(0x28)) return 0x00b7f388;
        if (b(0x9b)) return 0x00b7f298;
        if (b(0x9d)) return 0x00b7f170;
        return b(0x9e) ? 0x00b7f050 : 0x00b7ef90;
      case 0x18: return 0x00b7e9f8;
      case 0x19: return 0x00b7e960;
      case 0x1a: return 0x00b7e8f8;
      case 0x1b: return 0x00b7e848;
      case 0x1c: return 0x00b7e7b0;
      case 0x1d: return 0x00b7e638;
      case 0x1e: return 0x00b7e6f8;
      case 0x1f: return 0x00b7e488;
      case 0x20: return 0x00b7e5a0;
      case 0x21: return 0x00b7e500;
      case 0x22: return 0x00b7e3e0;
      case 0x23: return 0x00b7e300;
      case 0x24: return 0x00b7e278;
      case 0x25: return 0x00b7df68;
      case 0x26: return 0x00b7dec8;
      case 0x27: return 0x00b7ddb0;
      case 0x28:
        if (b(0x97)) {
          if (b(0x9b) && b(0xa1) && b(0x42) && d(0x28)) return 0x00b8b7d0;
          if (b(0x9a) && d(0x28)) return 0x00b8b6a0;
        }
        if (b(0x98) && b(0x42) && d(0x28)) return 0x00b8b560;
        return b(0x9d) ? 0x00b8b448 : 0x00b8b3a8;
      case 0x29:
        return b(0x98) && b(0x42) && d(0x28) ? 0x00b8ef30 : 0x00b8ee80;
      case 0x2a:
        if (b(0x9a) && b(0x9d) && d(0x28)) return 0x00b8bf08;
        if (b(0x98) && b(0x9b) && b(0x42) && d(0x28)) return 0x00b8bdc8;
        if (b(0x9b)) {
          if (b(0x9d) && b(0x42) && d(0x28)) return 0x00b8bcc0;
          if (b(0x42) && d(0x28)) return 0x00b8bb90;
        }
        return 0x00b8ba98;
      case 0x2b:
        if (b(0x9b)) {
          if (b(0x9e) && d(0x28)) return 0x00b89738;
          if (b(0x98) && d(0x28)) return 0x00b89600;
        }
        if (b(0x9a)) {
          if (b(0x97) && d(0x28)) return 0x00b894e0;
          if (d(0x28)) return 0x00b893c8;
        }
        return b(0x9b) && d(0x28) ? 0x00b89298 : 0x00b891d8;
      case 0x2c:
        if (b(0x94) && b(0x97) && d(0x28)) return 0x00b85a60;
        if (b(0x9c) && b(0x97) && d(0x28)) return 0x00b85940;
        if (b(0x9b)) {
          if (b(0x9e) && d(0x28)) return 0x00b85830;
          if (b(0x98) && d(0x28)) return 0x00b856c0;
        }
        if (b(0x9a) && b(0x97) && d(0x28)) return 0x00b855f8;
        if (b(0x9b) && b(0x97) && d(0x28)) return 0x00b85508;
        if (b(0x9a)) return 0x00b85400;
        return b(0x97) ? 0x00b852d8 : 0x00b85230;
      case 0x2d:
        if (b(0x9b) && d(0x28)) return 0x00b80b70;
        if (b(0x9a)) {
          if (b(0x98) && d(0x28)) return 0x00b80a60;
          if (d(0x28)) return 0x00b80948;
        }
        return 0x00b80898;
      case 0x2e: return 0x00b7e178;
      case 0x2f: return 0x00b7e088;
      case 0x30: return 0x00b7dff8;
      case 0x31: return 0x00b7dd10;
      case 0x32: return 0x00b7dc90;
      case 0x33:
        if (b(0x9b) && b(0x97) && b(0x42)) return 0x00b8e6f0;
        if (b(0x9d) && b(0x9a) && b(0x42)) return 0x00b8e5c8;
        if (b(0x98) && b(0x9a) && d(0x28)) return 0x00b8e4d8;
        if (b(0x9a) && d(0x28)) return 0x00b8e3e0;
        return b(0x9d) ? 0x00b8e2d8 : 0x00b8e208;
      case 0x34:
        if (b(0x9d) && b(0x9a)) return 0x00b8a298;
        if (b(0x9b)) return 0x00b8a1a8;
        return b(0x9d) ? 0x00b8a068 : 0x00b89fa0;
      case 0x38:
        if (b(0x9b)) {
          if (b(0x9e) && d(0x28)) return 0x00b8dd68;
          if (b(0x97) && d(0x28)) return 0x00b8dc48;
          if (b(0x42) && d(0x28)) return 0x00b8da98;
        }
        if (b(0x9a) && d(0x28)) return 0x00b8d958;
        return b(0x42) ? 0x00b8d898 : 0x00b8d808;
      case 0x3d:
        if (b(0x97) && d(0x28) && b(0x94)) return 0x00b877b0;
        if (b(0x9a) && b(0x98) && d(0x28)) return 0x00b876b0;
        if (b(0x9b)) {
          if (b(0x98) && d(0x28)) return 0x00b87538;
          if (d(0x28)) return 0x00b87418;
        }
        return 0x00b87390;
      case 0x42:
        if (b(0x9d)) return 0x00b7ee70;
        if (b(0x9e)) return 0x00b7ed80;
        if (b(0x9b) && d(0x28)) return 0x00b7ec58;
        return b(0x9a) && d(0x28) ? 0x00b7eb30 : 0x00b7eaa0;
      case 0x47:
        if (b(0x9d) && b(0x9a) && b(0x42)) return 0x00b8c500;
        if (b(0x9a) && b(0x42)) return 0x00b8c3e0;
        if (b(0x98) && b(0x9b) && b(0x42) && d(0x28)) return 0x00b8c298;
        return b(0x9d) && b(0x9b) && b(0x42) ? 0x00b8c118 : 0x00b8c030;
      case 0x51:
        if (b(0x9a) && b(0x9d) && d(0x28)) return 0x00b8cd60;
        if (b(0x9b) && b(0x42) && d(0x28)) return 0x00b8cc00;
        if (b(0x98) && b(0x9a) && b(0x42) && d(0x28)) return 0x00b8cac8;
        return b(0x9a) && b(0x42) && d(0x28) ? 0x00b8c970 : 0x00b8c8d0;
      case 0x52:
        if (b(0x9a) && b(0x42)) return 0x00b8c7d8;
        return b(0x9b) && b(0x42) ? 0x00b8c6d0 : 0x00b8c650;
      case 0x53:
        if (b(0x9a) && d(0x28)) return 0x00b87d18;
        if (b(0xa0)) return 0x00b87c60;
        if (b(0x9b)) {
          return b(0x98) ? 0x00b87bb0 : 0x00b87a90;
        }
        return b(0x98) ? 0x00b879c8 : 0x00b87910;
      case 0x54:
        if (b(0x9a)) return 0x00b83810;
        if (b(0xa1)) return 0x00b83770;
        if (b(0xa0)) return 0x00b83638;
        return b(0x9b) ? 0x00b83558 : 0x00b834c8;
      case 0x55:
        if (b(0x99)) {
          if (b(0x9d) && b(0xa1) && d(0x28)) return 0x00b83370;
          if (b(0x9d) && b(0xa0) && d(0x28)) return 0x00b83210;
          if (b(0x9d) && d(0x28)) return 0x00b830a0;
        }
        if (b(0x9b) && d(0x28)) return 0x00b82f50;
        if (b(0x9a) && d(0x28)) return 0x00b82e10;
        if (b(0x9d) && d(0x28)) return 0x00b82d08;
        return b(0x9e) ? 0x00b82bf8 : 0x00b82b30;
      case 0x56:
        if (i16(w(0x88)) < -0xf) {
          if (b(0x9b) && d(0x28)) return 0x00b800c8;
          if (b(0x9a) && d(0x28)) return 0x00b7ffc0;
        }
        if (b(0xa1) && b(0x97)) return 0x00b7fe68;
        if (b(0x97) && b(0x9b) && d(0x28)) return 0x00b7fd40;
        if (b(0x9e) && b(0x97)) return 0x00b7fc38;
        return b(0x97) && d(0x28) ? 0x00b7fb20 : 0x00b7fa78;
      case 0x57:
        if (b(0x97)) {
          if (b(0x9b)) return 0x00b7f960;
          if (d(0x28)) return 0x00b7f818;
        }
        if (b(0x9a)) return 0x00b7f760;
        return b(0x9b) ? 0x00b7f6d0 : 0x00b7f620;
    }
  }

  // 00567acf .. 0056889e, 00567a60
  function after(x) {
    const { b, w, d, id } = x;
    switch (i16(w(0x44))) {
      case 1: return 0x00b5eb10;
      case 2: return 0x00b5ea10;
      case 3: return 0x00b5e968;
      case 4: return 0x00b5e8a8;
      case 5: return 0x00b5e7f0;
      case 6: return 0x00b5e790;
      case 7: return 0x00b5e700;
      case 8: return 0x00b5e678;
      case 9:
        if (id(0x3c) % 3 !== 0) {
          return id(0x3c) % 3 !== 1 ? 0x00b59710 : 0x00b59598;
        }
        return 0x00b59490;
      case 0xa: return 0x00b5e570;
      case 0xc:
        return id(0x3c) % 2 !== 0 ? 0x00b56798 : 0x00b56680;
      case 0xd: return 0x00b5e1e8;
      case 0xe: return -0x00b53068;
      case 0xf: return 0x00b5dfc8;
      case 0x10: return 0x00b5dd20;
      case 0x11: return [0x00b557f0, 0x00b55640, 0x00b55490, 0x00b552b0, 0x00b550e0, 0x00b54f08, 0x00b54dc0][id(0x3c) % 7];
      case 0x12:
        if (id(0x3c) % 3 !== 0) {
          return id(0x3c) % 3 !== 1 ? 0x00b56580 : 0x00b56470;
        }
        return 0x00b563d0;
      case 0x13:
        return id(0x3c) % 2 !== 0 ? 0x00b59310 : 0x00b59198;
      case 0x14: return -0x00b53388;
      case 0x15:
        if (id(0x3c) % 4 !== 0) {
          if (id(0x3c) % 4 !== 1) {
            return id(0x3c) % 4 !== 2 ? 0x00b56280 : 0x00b56128;
          }
          return 0x00b55ff0;
        }
        return 0x00b55f20;
      case 0x16: return 0x00b5dc90;
      case 0x17: return -0x00b53288;
      case 0x18: return 0x00b5d280;
      case 0x19: return -0x00b531b0;
      case 0x1a: return 0x00b577a0;
      case 0x1b:
        return i32(d(0x68)) > 0x1e8480 ? 0x00b5d408 : 0x00b5d398;
      case 0x1c: return 0x00b5e430;
      case 0x1d: return 0x00b5e300;
      case 0x1e: return 0x00b568b0;
      case 0x1f: return 0x00b5de50;
      case 0x20: return 0x00b5d628;
      case 0x21:
        if (id(0x3c) % 2 !== 0) {
          return id(0x3c) % 2 !== 1 ? 0x00b5da18 : 0x00b5d890;
        }
        return 0x00b5d760;
      case 0x22: return 0x00b5db98;
      case 0x23: return 0x00b5e0c0;
      case 0x24: return 0x00b5d528;
      case 0x25: return 0x00b5d118;
      case 0x26: return 0x00b5cfd8;
      case 0x27: return 0x00b5ce58;
      case 0x28: return 0x00b5cc70;
      case 0x29: return 0x00b5cb08;
      case 0x2a: return 0x00b5c9b0;
      case 0x2b:
        return id(0x3c) % 2 !== 0 ? 0x00b5c858 : 0x00b5c730;
      case 0x2c:
        return id(0x3c) % 2 !== 0 ? 0x00b59020 : 0x00b58ec0;
      case 0x2d:
        if (id(0x3c) % 3 !== 0) {
          return id(0x3c) % 3 !== 1 ? 0x00b58d58 : 0x00b58c38;
        }
        return 0x00b58b08;
      case 0x2e:
        if (id(0x3c) % 3 !== 0) {
          return id(0x3c) % 3 !== 1 ? 0x00b589b0 : 0x00b58900;
        }
        return 0x00b58798;
      case 0x2f: return 0x00b58680;
      case 0x30: return 0x00b585c0;
      case 0x31: return 0x00b58470;
      case 0x32: return 0x00b576a8;
      case 0x33: return 0x00b575f8;
      case 0x34: return [0x00b57460, 0x00b57308, 0x00b571a8, 0x00b570c0, 0x00b56f98][id(0x3c) % 5];
      case 0x35: return 0x00b56e40;
      case 0x36:
        return id(0x3c) % 2 !== 0 ? 0x00b56d18 : 0x00b56be8;
      case 0x37: return 0x00b56b00;
      case 0x38: return 0x00b569c8;
      case 0x39: return 0x00b55e48;
      case 0x3a: return 0x00b55d18;
      case 0x3b: return 0x00b55c08;
      case 0x3c: return 0x00b55b38;
      case 0x3d: return 0x00b55a60;
      case 0x3e: return 0x00b559b0;
      case 0x3f: return 0x00b558e0;
      case 0x40: return [0x00b54958, 0x00b54750, 0x00b54580, 0x00b543c0, 0x00b541e0][id(0x3c) % 5];
      case 0x41: return [0x00b53d60, 0x00b53bd0, 0x00b53ab8, 0x00b53930, 0x00b53d60][id(0x3c) % 5];
      case 0x45: return 0x00b5c610;
      case 0x46: return 0x00b5c4f8;
      case 0x47: return 0x00b5c3f8;
      case 0x48: return 0x00b53648;
      case 0x49: return 0x00b53550;
      case 0x4a: return 0x00b53448;
      case 0x4b: return 0x00b5c2a8;
      case 0x4c: return 0x00b5c180;
      case 0x4d: return 0x00b5c008;
      case 0x4e: return 0x00b5be98;
      case 0x4f:
        return id(0x3c) % 4 !== 0 ? 0x00b5bd40 : 0x00b5bb40;
      case 0x50:
        if (id(0x3c) % 4 !== 0) {
          if (id(0x3c) % 4 !== 1) {
            return id(0x3c) % 4 !== 2 ? 0x00b5abc0 : 0x00b5aab8;
          }
          return 0x00b5a9a0;
        }
        return 0x00b5a878;
      case 0x51:
        return id(0x3c) % 2 !== 0 ? 0x00b598f8 : 0x00b59870;
      case 0x52: return 0x00b58330;
      case 0x53: return 0x00b581d8;
      case 0x54: return 0x00b58088;
      case 0x55: return 0x00b57f20;
      case 0x56:
        if (id(0x3c) % 4 !== 0) {
          if (id(0x3c) % 4 !== 1) {
            return id(0x3c) % 4 !== 2 ? 0x00b57d78 : 0x00b57bd0;
          }
          return 0x00b57a60;
        }
        return 0x00b578a0;
      case 0x57:
        if (b(0xaa) && id(0x3c) % 100 === 0) return 0x00b5b9f8;
        return id(0x3c) % 2 !== 0 ? 0x00b5b8a8 : 0x00b5b730;
      case 0x58: return [0x00b5b608, 0x00b5b460, 0x00b5b2f0, 0x00b5b1a0, 0x00b5afd8][id(0x3c) % 5];
      case 0x59:
        return id(0x3c) % 2 !== 0 ? 0x00b5ae18 : 0x00b5acb0;
      case 0x5a:
        return id(0x3c) % 2 !== 0 ? 0x00b5a730 : 0x00b5a5e8;
      case 0x5b:
        return id(0x3c) % 2 !== 0 ? 0x00b5a480 : 0x00b5a338;
      case 0x5c:
        return id(0x3c) % 2 !== 0 ? 0x00b5a220 : 0x00b5a0d0;
      case 0x5d:
        return id(0x3c) % 2 !== 0 ? 0x00b59fa8 : 0x00b59e40;
      case 0x5e:
        return id(0x3c) % 2 !== 0 ? 0x00b59d50 : 0x00b59be8;
      case 0x5f:
        return id(0x3c) % 2 !== 0 ? 0x00b59ad8 : 0x00b599b8;
      case 0x60:
        return id(0x3c) % 2 !== 0 ? 0x00b54010 : 0x00b53e20;
      case 0x61:
        return id(0x3c) % 4 !== 0 ? 0x00b53870 : 0x00b53750;
      case 0x62:
        return id(0x3c) % 2 !== 0 ? 0x00b54c80 : 0x00b54af8;
    }
  }

  // 00561d71 .. 00562aa6, 00561b50 (412): the result of a match
  function result(x) {
    const { s } = x;
    switch (s(0x2f)) {
      case 1:
        switch (s(0x30)) {
          case 1: return [0x00b465f8, 0x00b46520, 0x00b46458, 0x00b46360, 0x00b46258][s(0x31) - 1] || 0;
          case 2: return [0x00b46158, 0x00b46018, 0x00b45f00, 0x00b45de8, 0x00b45d00][s(0x31) - 1] || 0;
          case 3: return [0x00b45bf8, 0x00b45ac8, 0x00b45a00, 0x00b458e8, 0x00b457a0][s(0x31) - 1] || 0;
          case 4: return [0x00b45668, 0x00b45570, 0x00b45420, 0x00b45328, 0x00b45220][s(0x31) - 1] || 0;
          case 5: return [0x00b45100, 0x00b44fa0, 0x00b44e80, 0x00b44d40, 0x00b44c20][s(0x31) - 1] || 0;
          default: return 0;
        }
      case 2:
        switch (s(0x30)) {
          case 1: return [0x00b44b00, 0x00b449e0, 0x00b448b8, 0x00b447a0, 0x00b44680][s(0x31) - 1] || 0;
          case 2: return [0x00b44558, 0x00b44458, 0x00b44328, 0x00b44208, 0x00b440e0][s(0x31) - 1] || 0;
          case 3: return [0x00b43ff8, 0x00b43e98, 0x00b43d88, 0x00b43c80, 0x00b43b68][s(0x31) - 1] || 0;
          case 4: return [0x00b43a18, 0x00b43938, 0x00b43828, 0x00b43718, 0x00b435a8][s(0x31) - 1] || 0;
          case 5: return [0x00b43490, 0x00b43398, 0x00b432c8, 0x00b43198, 0x00b43018][s(0x31) - 1] || 0;
          default: return 0;
        }
      case 3:
        switch (s(0x30)) {
          case 1: return [0x00b42ee0, 0x00b42de0, 0x00b42ca0, 0x00b42b70, 0x00b42a48][s(0x31) - 1] || 0;
          case 2: return [0x00b42938, 0x00b427f0, 0x00b42748, 0x00b42608, 0x00b424f0][s(0x31) - 1] || 0;
          case 3: return [0x00b41fa8, 0x00b423e8, 0x00b422c0, 0x00b421c8, 0x00b420b8][s(0x31) - 1] || 0;
          case 4: return [0x00b41fa8, 0x00b41e70, 0x00b41d60, 0x00b41c78, 0x00b41b48][s(0x31) - 1] || 0;
          case 5: return [0x00b41a18, 0x00b418d8, 0x00b417a8, 0x00b41688, 0x00b41548][s(0x31) - 1] || 0;
          default: return 0;
        }
      case 4:
        switch (s(0x30)) {
          case 1: return [0x00b41340, 0x00b411c8, 0x00b410b0, 0x00b40f38, 0x00b40dd0][s(0x31) - 1] || 0;
          case 2: return [0x00b40c60, 0x00b40ac0, 0x00b40960, 0x00b407f8, 0x00b40680][s(0x31) - 1] || 0;
          case 3: return [0x00b40558, 0x00b403a8, 0x00b40298, 0x00b40148, 0x00b3ffa8][s(0x31) - 1] || 0;
          case 4: return [0x00b3fe78, 0x00b3fd40, 0x00b3fc28, 0x00b3fab8, 0x00b3f950][s(0x31) - 1] || 0;
          case 5: return [0x00b3f7d0, 0x00b3f698, 0x00b3f5a0, 0x00b3f410, 0x00b3f2b0][s(0x31) - 1] || 0;
          default: return 0;
        }
      case 5:
        switch (s(0x30)) {
          case 1: return [0x00b3f108, 0x00b3f000, 0x00b3eea0, 0x00b3ed50, 0x00b3ec30][s(0x31) - 1] || 0;
          case 2: return [0x00b3eb08, 0x00b3ea08, 0x00b3e8e0, 0x00b3e7a8, 0x00b3e668][s(0x31) - 1] || 0;
          case 3: return [0x00b3e578, 0x00b3e408, 0x00b3e350, 0x00b3e238, 0x00b3e0b0][s(0x31) - 1] || 0;
          case 4: return [0x00b3df70, 0x00b3de18, 0x00b3dd50, 0x00b3dc00, 0x00b3dad0][s(0x31) - 1] || 0;
          case 5: return [0x00b3d988, 0x00b3d828, 0x00b3d6c0, 0x00b3d568, 0x00b3d420][s(0x31) - 1] || 0;
          default: return 0;
        }
      case 6:
        switch (s(0x30)) {
          case 1: return [0x00b3d2e8, 0x00b3d1f8, 0x00b3d0d0, 0x00b3cf98, 0x00b3ce58][s(0x31) - 1] || 0;
          case 2: return [0x00b3cd28, 0x00b3cbc0, 0x00b3ca40, 0x00b3c8f8, 0x00b3c7a0][s(0x31) - 1] || 0;
          case 3: return [0x00b3c670, 0x00b3c520, 0x00b3c400, 0x00b3c2b8, 0x00b3c150][s(0x31) - 1] || 0;
          case 4: return [0x00b3c020, 0x00b3bec8, 0x00b3bdc0, 0x00b3bc50, 0x00b3bac0][s(0x31) - 1] || 0;
          case 5: return [0x00b3b930, 0x00b3b808, 0x00b3b6c8, 0x00b3b5a0, 0x00b3b450][s(0x31) - 1] || 0;
          default: return 0;
        }
      case 7:
        switch (s(0x30)) {
          case 1: return [0x00b3b318, 0x00b3b1e0, 0x00b3b038, 0x00b3aec0, 0x00b3adb0][s(0x31) - 1] || 0;
          case 2: return [0x00b3ac28, 0x00b3ab08, 0x00b3a9f0, 0x00b3a930, 0x00b3a808][s(0x31) - 1] || 0;
          case 3: return [0x00b3a6c8, 0x00b3a570, 0x00b3a448, 0x00b3a2d8, 0x00b3a148][s(0x31) - 1] || 0;
          case 4: return [0x00b3a028, 0x00b39f10, 0x00b39dd0, 0x00b39c70, 0x00b39ac0][s(0x31) - 1] || 0;
          case 5: return [0x00b39980, 0x00b39838, 0x00b39660, 0x00b394e8, 0x00b39358][s(0x31) - 1] || 0;
          default: return 0;
        }
      case 8:
        switch (s(0x30)) {
          case 1: return [0x00b39188, 0x00b39018, 0x00b38e90, 0x00b38cf8, 0x00b38b90][s(0x31) - 1] || 0;
          case 2: return [0x00b38a48, 0x00b388e8, 0x00b38798, 0x00b38630, 0x00b384c8][s(0x31) - 1] || 0;
          case 3: return [0x00b38328, 0x00b38188, 0x00b38040, 0x00b37ed0, 0x00b37d20][s(0x31) - 1] || 0;
          case 4: return [0x00b37b88, 0x00b37a00, 0x00b37890, 0x00b37730, 0x00b375b8][s(0x31) - 1] || 0;
          case 5: return [0x00b37430, 0x00b372d0, 0x00b37140, 0x00b36fc0, 0x00b36e60][s(0x31) - 1] || 0;
          default: return 0;
        }
      default: return 0;
    }
  }

  // 00562c07 .. 00563130: the same with a man in it
  function resultMan(x) {
    const { b, s } = x;
    if (b(0x96) === 8) {
      if (s(0x94) !== 8) {
        if (s(0x94) !== 9) return 0;
        return b(0x97) === 1 ? 0x00b36d80 : b(0x97) === 2 ? 0x00b36c88 : b(0x97) === 4 ? 0x00b36b88 : b(0x97) === 5 ? 0x00b36a78 : 0x00b369a0;
      }
      return b(0x97) === 1 ? 0x00b368c8 : b(0x97) === 2 ? 0x00b367e8 : b(0x97) === 4 ? 0x00b366f8 : b(0x97) === 5 ? 0x00b365c0 : 0x00b364d0;
    }
    if (b(0x96) === 7) {
      if (s(0x94) !== 8) {
        if (s(0x94) !== 9) return 0;
        return b(0x97) === 1 ? 0x00b363c0 : b(0x97) === 2 ? 0x00b362a8 : b(0x97) === 4 ? 0x00b36180 : b(0x97) === 5 ? 0x00b36048 : 0x00b35f40;
      }
      return b(0x97) === 1 ? 0x00b35e40 : b(0x97) === 2 ? 0x00b35d48 : b(0x97) === 4 ? 0x00b35c40 : b(0x97) === 5 ? 0x00b35ae8 : 0x00b359e0;
    }
    if (b(0x96) === 6) {
      if (s(0x94) !== 8) {
        if (s(0x94) !== 9) return 0;
        return b(0x97) === 1 ? 0x00b358e0 : b(0x97) === 2 ? 0x00b357d0 : b(0x97) === 4 ? 0x00b356a8 : b(0x97) === 5 ? 0x00b35580 : 0x00b35478;
      }
      return b(0x97) === 1 ? 0x00b35380 : b(0x97) === 2 ? 0x00b35288 : b(0x97) === 4 ? 0x00b351a8 : b(0x97) === 5 ? 0x00b35050 : 0x00b34f40;
    }
    if (b(0x96) === 5) {
      if (s(0x94) !== 8) {
        if (s(0x94) !== 9) return 0;
        return b(0x97) === 1 ? 0x00b34e60 : b(0x97) === 2 ? 0x00b34d70 : b(0x97) === 4 ? 0x00b34c68 : b(0x97) === 5 ? 0x00b34b30 : 0x00b34a48;
      }
      return b(0x97) === 1 ? 0x00b34970 : b(0x97) === 2 ? 0x00b34898 : b(0x97) === 4 ? 0x00b347b0 : b(0x97) === 5 ? 0x00b34678 : 0x00b34588;
    }
    if (b(0x96) === 9) {
      if (b(0x94) !== 5) return 0;
      return b(0x97) === 1 ? 0x00b344a0 : b(0x97) === 2 ? 0x00b343a8 : b(0x97) === 4 ? 0x00b342c0 : b(0x97) === 5 ? 0x00b34190 : 0x00b34078;
    }
    if (b(0x96) === 0xa) {
      if (b(0x94) !== 5) return 0;
      return b(0x97) === 1 ? 0x00b33f88 : b(0x97) === 2 ? 0x00b33e88 : b(0x97) === 4 ? 0x00b33da0 : b(0x97) === 5 ? 0x00b33c78 : 0x00b33b60;
    }
    switch (s(0x94)) {
      case 5:
        return b(0x97) === 1 ? 0x00b332f8 : b(0x97) === 2 ? 0x00b332a8 : b(0x97) === 4 ? 0x00b33218 : b(0x97) === 5 ? 0x00b331a0 : 0x00b33138;
      case 6:
        return b(0x97) === 1 ? 0x00b334e8 : b(0x97) === 2 ? 0x00b33498 : b(0x97) === 4 ? 0x00b33448 : b(0x97) === 5 ? 0x00b333b8 : 0x00b33358;
      case 7:
        return b(0x97) === 1 ? 0x00b336f0 : b(0x97) === 2 ? 0x00b33698 : b(0x97) === 4 ? 0x00b33638 : b(0x97) === 5 ? 0x00b33598 : 0x00b33558;
      case 8:
        return b(0x97) === 1 ? 0x00b33908 : b(0x97) === 2 ? 0x00b338b0 : b(0x97) === 4 ? 0x00b33850 : b(0x97) === 5 ? 0x00b337a8 : 0x00b33748;
      case 9:
        return b(0x97) === 1 ? 0x00b33b00 : b(0x97) === 2 ? 0x00b33a90 : b(0x97) === 4 ? 0x00b33a30 : b(0x97) === 5 ? 0x00b339a8 : 0x00b33960;
      default: return 0;
    }
  }

  // 005631f7 .. 005632f2: why he is out
  function resultWhy(x) {
    const { s, d } = x;
    switch (s(0x96)) {
      case 3: return 0x00b330f0;
      case 4:
        if (d(0x64) === 1) return 0x00b33098;
        if (d(0x64) === 2) return 0x00b33030;
        if (d(0x64) === 3) return 0x00b32fc8;
        if (d(0x64) === 4) return 0x00b32f40;
        if (d(0x64) === 5) return 0x00b32ee8;
        if (d(0x64) === 6) return 0x00b32ea0;
        if (d(0x64) === 7) return 0x00b32e50;
        if (d(0x64) === 8) return 0x00b32dc8;
        if (d(0x64) === 9) return 0x00b32d68;
        if (d(0x64) === 0xa) return 0x00b32d18;
        if (d(0x64) !== 0xb && d(0x64) !== 0xe && d(0x64) !== 0xf) {
          return d(0x64) === 0xc ? 0x00b32cb0 : 0x00b32c70;
        }
        return 0x00b32c00;
    }
  }

  // 00563483 .. 0056417c: the heading
  function resultHead(x) {
    const { s } = x;
    switch (s(0x2f)) {
      case 1:
        switch (s(0x30)) {
          case 1: return [0x00b32ae4, 0x00b32ab8, 0x00b32a88, 0x00b32a64, 0x00b32a34][s(0x31) - 1] || 0;
          case 2: return [0x00b32a10, 0x00b329ec, 0x00b329c8, 0x00b329a4, 0x00b3297c][s(0x31) - 1] || 0;
          case 3: return [0x00b32954, 0x00b32924, 0x00b328f8, 0x00b328d4, 0x00b328a4][s(0x31) - 1] || 0;
          case 4: return [0x00b32878, 0x00b32850, 0x00b3281c, 0x00b327e8, 0x00b327b0][s(0x31) - 1] || 0;
          case 5: return [0x00b32790, 0x00b3276c, 0x00b3273c, 0x00b32710, 0x00b326e0][s(0x31) - 1] || 0;
          default: return 0;
        }
      case 2:
        switch (s(0x30)) {
          case 1: return [0x00b32698, 0x00b3266c, 0x00b3262c, 0x00b325e8, 0x00b325a8][s(0x31) - 1] || 0;
          case 2: return [0x00b32580, 0x00b32550, 0x00b32500, 0x00b32418, 0x00b324d0][s(0x31) - 1] || 0;
          case 3: return [0x00b32490, 0x00b32458, 0x00b32438, 0x00b32418, 0x00b323d8][s(0x31) - 1] || 0;
          case 4: return [0x00b323a4, 0x00b3236c, 0x00b3232c, 0x00b322f8, 0x00b322cc][s(0x31) - 1] || 0;
          case 5: return [0x00b32294, 0x00b3225c, 0x00b32220, 0x00b321e4, 0x00b321b8][s(0x31) - 1] || 0;
          default: return 0;
        }
      case 3:
        switch (s(0x30)) {
          case 1: return [0x00b3218c, 0x00b32164, 0x00b32134, 0x00b32110, 0x00b320e0][s(0x31) - 1] || 0;
          case 2: return [0x00b320b8, 0x00b32090, 0x00b32054, 0x00b32038, 0x00b32018][s(0x31) - 1] || 0;
          case 3: return [0x00b31ff0, 0x00b31fc0, 0x00b31f90, 0x00b31f6c, 0x00b31f28][s(0x31) - 1] || 0;
          case 4: return [0x00b31ee8, 0x00b31ec0, 0x00b31e98, 0x00b31e7c, 0x00b31e4c][s(0x31) - 1] || 0;
          case 5: return [0x00b31e2c, 0x00b31e00, 0x00b31dd4, 0x00b31d90, 0x00b31d5c][s(0x31) - 1] || 0;
          default: return 0;
        }
      case 4:
        switch (s(0x30)) {
          case 1: return [0x00b31d18, 0x00b31cec, 0x00b31b8c, 0x00b31cc0, 0x00b31c88][s(0x31) - 1] || 0;
          case 2: return [0x00b31c5c, 0x00b31c38, 0x00b31c14, 0x00b31bf4, 0x00b31bd0][s(0x31) - 1] || 0;
          case 3: return [0x00b31bac, 0x00b31ae8, 0x00b31b8c, 0x00b31b5c, 0x00b31b38][s(0x31) - 1] || 0;
          case 4: return [0x00b31b0c, 0x00b31ae8, 0x00b31acc, 0x00b31aa8, 0x00b31a84][s(0x31) - 1] || 0;
          case 5: return [0x00b31a50, 0x00b31a28, 0x00b31a00, 0x00b319d8, 0x00b319b0][s(0x31) - 1] || 0;
          default: return 0;
        }
      case 5:
        switch (s(0x30)) {
          case 1: return [0x00b31978, 0x00b31930, 0x00b318e8, 0x00b318b0, 0x00b31874][s(0x31) - 1] || 0;
          case 2: return [0x00b31838, 0x00b31804, 0x00b317cc, 0x00b31798, 0x00b31764][s(0x31) - 1] || 0;
          case 3: return [0x00b31734, 0x00b316f0, 0x00b316b8, 0x00b31684, 0x00b31650][s(0x31) - 1] || 0;
          case 4: return [0x00b315f0, 0x00b315a8, 0x00b31560, 0x00b31508, 0x00b314b8][s(0x31) - 1] || 0;
          case 5: return [0x00b3147c, 0x00b31430, 0x00b31400, 0x00b313c0, 0x00b31398][s(0x31) - 1] || 0;
          default: return 0;
        }
      case 6:
        switch (s(0x30)) {
          case 1: return [0x00b31364, 0x00b31334, 0x00b31300, 0x00b312c8, 0x00b31280][s(0x31) - 1] || 0;
          case 2: return [0x00b31248, 0x00b311e0, 0x00b31190, 0x00b31158, 0x00b31108][s(0x31) - 1] || 0;
          case 3: return [0x00b310b0, 0x00b31088, 0x00b31054, 0x00b31014, 0x00b30fd0][s(0x31) - 1] || 0;
          case 4: return [0x00b30fb4, 0x00b30f84, 0x00b30f50, 0x00b30f10, 0x00b30ec0][s(0x31) - 1] || 0;
          case 5: return [0x00b30e70, 0x00b30e20, 0x00b30dc8, 0x00b30d90, 0x00b30d30][s(0x31) - 1] || 0;
          default: return 0;
        }
      case 7:
        switch (s(0x30)) {
          case 1: return [0x00b30ce8, 0x00b30cb0, 0x00b30c88, 0x00b30718, 0x00b30c38][s(0x31) - 1] || 0;
          case 2: return [0x00b30bf4, 0x00b30bb0, 0x00b30b80, 0x00b30b40, 0x00b30b20][s(0x31) - 1] || 0;
          case 3: return [0x00b30afc, 0x00b30ad0, 0x00b30a80, 0x00b30a5c, 0x00b30a10][s(0x31) - 1] || 0;
          case 4: return [0x00b309c0, 0x00b30978, 0x00b30930, 0x00b308d0, 0x00b30894][s(0x31) - 1] || 0;
          case 5: return [0x00b30870, 0x00b30840, 0x00b302a0, 0x00b30274, 0x00b30800][s(0x31) - 1] || 0;
          default: return 0;
        }
      case 8:
        switch (s(0x30)) {
          case 1: return [0x00b307c4, 0x00b3078c, 0x00b3075c, 0x00b30718, 0x00b306d0][s(0x31) - 1] || 0;
          case 2: return [0x00b306a0, 0x00b30664, 0x00b30628, 0x00b305f0, 0x00b305cc][s(0x31) - 1] || 0;
          case 3: return [0x00b30598, 0x00b3055c, 0x00b30508, 0x00b304e4, 0x00b304b8][s(0x31) - 1] || 0;
          case 4: return [0x00b30460, 0x00b30418, 0x00b303d0, 0x00b3039c, 0x00b3035c][s(0x31) - 1] || 0;
          case 5: return [0x00b3032c, 0x00b302e0, 0x00b302a0, 0x00b30274, 0x00b30238][s(0x31) - 1] || 0;
          default: return 0;
        }
      default: return 0;
    }
  }

  // 0055a83c .. 0055ac18, 0055a7b0 (901): a manager gone, the heading
  function goneHead(x, long) {
    const { b, w, d, m, id } = x;
    if (d(0x80) && b(0xbe) && long !== 0) {
      if (m.u8(u32(d(0x60) + 0x2d)) === 0xc) return 0x00b25150;
      if (b(0x73)) return 0x00b250e8;
      if (b(0x72) && d(0x78)) return 0x00b250bc;
      if (b(0xbd)) {
        return b(0xbd) === 1 ? 0x00b25068 : b(0xbd) === 2 ? 0x00b25010 : b(0xbd) === 3 ? 0x00b24fb0 : 0x00b24f50;
      }
      if (d(0xa0)) {
        if (b(0xa4) === 1) {
          return b(0xb0) !== 1 ? 0x00b24ab8 : 0x00b24ef8;
        }
        if (b(0xa4) === 2) {
          return b(0xb0) === 1 ? 0x00b24ea0 : 0x00b24e40;
        }
        if (b(0xa4) === 3) {
          return b(0xb0) === 1 ? 0x00b24de8 : 0x00b24d88;
        }
        if (b(0xa4) === 4) {
          return b(0xb0) === 1 ? 0x00b24d30 : 0x00b24cd8;
        }
        if (b(0xa4) === 5) {
          return b(0xb0) === 1 ? 0x00b24c78 : 0x00b24c18;
        }
        if (b(0xa4) === 6) {
          return b(0xb0) === 1 ? 0x00b24bc0 : 0x00b24b68;
        }
        if (b(0xa4) === 7) {
          return b(0xb0) === 1 ? 0x00b24b10 : 0x00b24ab8;
        }
        return b(0xb0) === 1 ? 0x00b24a60 : 0x00b24a08;
      }
      if (b(0x71)) {
        if (b(0x74) === 1) {
          if (i16(w(0x64)) > 0xb4) return 0x00b24990;
          return i16(w(0x64)) > 0x3c ? 0x00b24920 : 0x00b248a8;
        }
        if (b(0x74) === 2) {
          if (i16(w(0x64)) > 0xb4) return 0x00b24828;
          return i16(w(0x64)) > 0x3c ? 0x00b247b0 : 0x00b24738;
        }
        if (i16(w(0x64)) > 0xb4) {
          if (id(0x58) % 3 !== 0) {
            return id(0x58) % 3 !== 1 ? 0x00b246e8 : 0x00b24690;
          }
          return 0x00b24628;
        }
        if (i16(w(0x64)) > 0x3c) {
          if (id(0x58) % 3 !== 0) {
            return id(0x58) % 3 !== 1 ? 0x00b245c0 : 0x00b24548;
          }
          return 0x00b244e0;
        }
        if (id(0x58) % 3 !== 0) {
          return id(0x58) % 3 !== 1 ? 0x00b24490 : 0x00b24430;
        }
        return 0x00b243d0;
      }
      return b(0x74) === 1 ? 0x00b24378 : b(0x74) === 2 ? 0x00b24318 : 0x00b242b8;
    }
    if (m.u8(u32(d(0x60) + 0x2d)) === 0xc) return 0x00b25150;
    if (b(0x70)) return [0x00b24260, 0x00b24200, 0x00b241a8, 0x00b24150, 0x00b240f0][id(0x58) % 5];
    return [0x00b240a0, 0x00b24050, 0x00b23fe8, 0x00b23f90, 0x00b23f40][id(0x58) % 5];
  }

  // 0055ae97 .. 0055b64b
  function goneWords(x, long) {
    const { b, w, d, id } = x;
    if (d(0x80) && b(0xbe) && long !== 0) {
      if (b(0x73)) return 0x00b23b38;
      if (b(0x72) && d(0x78)) {
        if ((id(0x58) + id(0x78)) % 300 !== 0) {
          if (id(0x58) % 5 !== 0) {
            if (id(0x58) % 5 !== 1) {
              return id(0x58) % 5 !== 2 ? 0x00b23948 : 0x00b23768;
            }
            return 0x00b235b8;
          }
          return 0x00b233b8;
        }
        return 0x00b23138;
      }
      if (b(0xbd)) {
        if (b(0xbd) === 1) return [0x00b22f90, 0x00b22de0, 0x00b22bf8, 0x00b22a68, 0x00b228d8][id(0x58) % 5];
        if (b(0xbd) === 2) {
          return id(0x58) % 200 !== 0 ? [0x00b22728, 0x00b225a8, 0x00b223d8, 0x00b22258, 0x00b220c8][id(0x58) % 5] : 0x00b21ed0;
        }
        if (b(0xbd) === 3) return [0x00b21d48, 0x00b21bc8, 0x00b21a00, 0x00b21870, 0x00b21728][id(0x58) % 5];
        if (id(0x58) % 5 !== 0) {
          if (id(0x58) % 5 !== 1) {
            return id(0x58) % 5 !== 2 ? 0x00b21588 : 0x00b21400;
          }
          return 0x00b21258;
        }
        return 0x00b210d8;
      }
      if (d(0xa0)) {
        if (b(0xa4) === 1) {
          if (b(0xb1) !== 1 && b(0xb1) !== 2) {
            return b(0xb0) === 1 ? 0x00b20e60 : 0x00b20be8;
          }
          return b(0xb0) === 1 ? 0x00b20970 : 0x00b20710;
        }
        if (b(0xa4) === 2) {
          if (b(0xb1) !== 1 && b(0xb1) !== 2) {
            return b(0xb0) === 1 ? 0x00b20498 : 0x00b20268;
          }
          return b(0xb0) === 1 ? 0x00b1ffe8 : 0x00b1fd88;
        }
        if (b(0xa4) === 3) {
          if (b(0xb1) !== 1 && b(0xb1) !== 2) {
            return b(0xb0) === 1 ? 0x00b1fb30 : 0x00b1f988;
          }
          return b(0xb0) === 1 ? 0x00b1f728 : 0x00b1f4f8;
        }
        if (b(0xa4) === 4) {
          if (b(0xb1) !== 1 && b(0xb1) !== 2) {
            return b(0xb0) === 1 ? 0x00b1f288 : 0x00b1efe0;
          }
          return b(0xb0) === 1 ? 0x00b1ed70 : 0x00b1eb08;
        }
        if (b(0xa4) === 5) {
          if (b(0xb1) !== 1 && b(0xb1) !== 2) {
            return b(0xb0) === 1 ? 0x00b1e880 : 0x00b1e630;
          }
          return b(0xb0) === 1 ? 0x00b1e3c0 : 0x00b1e190;
        }
        if (b(0xa4) === 6) {
          if (b(0xb1) !== 1 && b(0xb1) !== 2) {
            return b(0xb0) === 1 ? 0x00b1df40 : 0x00b1dd10;
          }
          return b(0xb0) === 1 ? 0x00b1daa0 : 0x00b1d870;
        }
        if (b(0xa4) === 7) {
          if (b(0xb1) !== 1 && b(0xb1) !== 2) {
            return b(0xb0) === 1 ? 0x00b1d6e8 : 0x00b1d538;
          }
          return b(0xb0) === 1 ? 0x00b1d398 : 0x00b1d1e8;
        }
        if (b(0xb1) !== 1 && b(0xb1) !== 2) {
          return b(0xb0) === 1 ? 0x00b1cfc8 : 0x00b1cde0;
        }
        return b(0xb0) === 1 ? 0x00b1cbe0 : 0x00b1c9c0;
      }
      if (b(0x71)) {
        if (b(0x74) === 1) {
          if (i16(w(0x64)) > 0xb4) {
            return b(0x70) ? 0x00b1c7d0 : 0x00b1c5e0;
          }
          if (i16(w(0x64)) > 0x3c) {
            return b(0x70) ? 0x00b1c410 : 0x00b1c218;
          }
          return b(0x70) ? 0x00b1c058 : 0x00b1bec8;
        }
        if (b(0x74) === 2) {
          if (i16(w(0x64)) > 0xb4) {
            return b(0x70) ? 0x00b1bcd8 : 0x00b1bae8;
          }
          if (i16(w(0x64)) > 0x3c) {
            return b(0x70) ? 0x00b1b950 : 0x00b1b738;
          }
          return b(0x70) ? 0x00b1b5a8 : 0x00b1b410;
        }
        if (i16(w(0x64)) > 0xb4) {
          return b(0x70) ? 0x00b1b228 : 0x00b1b060;
        }
        if (i16(w(0x64)) > 0x3c) {
          return b(0x70) ? 0x00b1aea0 : 0x00b1ace0;
        }
        return b(0x70) ? 0x00b1ab58 : 0x00b1a9b0;
      }
      if (b(0x70)) {
        if (b(0x74) === 1) {
          if (i16(w(0x64)) > 0xb4) return 0x00b1a7d8;
          return i16(w(0x64)) > 0x3c ? 0x00b1a690 : 0x00b1a4c0;
        }
        if (b(0x74) === 2) {
          if (i16(w(0x64)) > 0xb4) return 0x00b1a348;
          return i16(w(0x64)) > 0x3c ? 0x00b1a1a0 : 0x00b19ff8;
        }
        if (i16(w(0x64)) > 0xb4) return 0x00b19e68;
        return i16(w(0x64)) > 0x3c ? 0x00b19cf8 : 0x00b19b70;
      }
      return [0x00b19590, 0x00b194a8, 0x00b193a8, 0x00b19260, 0x00b19148][id(0x58) % 5];
    }
    if (b(0x70)) return [0x00b19a98, 0x00b19958, 0x00b19850, 0x00b19770, 0x00b19688][id(0x58) % 5];
    return [0x00b19590, 0x00b194a8, 0x00b193a8, 0x00b19260, 0x00b19148][id(0x58) % 5];
  }

  // 0057ae8c .. 0057b144, 0057ae10 (419): a match played, the first sentence
  function matchFirst(x) {
    const { s, w, d } = x;
    if (w(0x76)) {
      if ((w(0x76) & 0x8) !== 0) {
        if ((w(0x76) & 0x40) !== 0) {
          return d(0x88) ? 0x00bce080 : 0x00bcdfc8;
        }
        if (i8((w(0x76) & 0xff)) < 0) {
          return d(0x88) ? 0x00bcdf40 : 0x00bcde90;
        }
        return d(0x88) ? 0x00bcde08 : 0x00bcdd60;
      }
      if ((w(0x76) & 0x20) !== 0) {
        if ((w(0x76) & 0x40) !== 0) {
          return d(0x88) ? 0x00bcdcb8 : 0x00bcdc18;
        }
        if (i8((w(0x76) & 0xff)) < 0) {
          return d(0x88) ? 0x00bcdb70 : 0x00bcdad8;
        }
        return d(0x88) ? 0x00bcda38 : 0x00bcd9a0;
      }
      if ((w(0x76) & 0x1) !== 0) {
        if ((w(0x76) & 0x40) !== 0) {
          return d(0x88) ? 0x00bcd898 : 0x00bcd818;
        }
        return i8((w(0x76) & 0xff)) < 0 ? 0x00bcd7a0 : 0x00bcd728;
      }
      if ((w(0x76) & 0x2) === 0) return 0;
      if ((w(0x76) & 0x40) !== 0) return 0x00bcd6b0;
      return i8((w(0x76) & 0xff)) < 0 ? 0x00bcd640 : 0x00bcd5d8;
    }
    switch (s(0x2f)) {
      case 1:
        if (s(0x30) !== 1) {
          if (s(0x30) !== 2) {
            return s(0x30) !== 5 ? -0x00bcd590 : 0x00bcd508;
          }
          return 0x00bcd480;
        }
        return 0x00bcd3d8;
      case 2:
        if (s(0x30) !== 1) {
          if (s(0x30) !== 2) {
            return s(0x30) !== 5 ? -0x00bcd394 : 0x00bcd320;
          }
          return 0x00bcd2b0;
        }
        return 0x00bcd208;
      case 3:
        if (s(0x30) !== 1) {
          return s(0x30) !== 3 ? -0x00bcd1c8 : 0x00bcd140;
        }
        return 0x00bcd0c0;
      case 4:
        if (s(0x30) !== 3) {
          if (s(0x30) !== 4) {
            return s(0x30) !== 6 ? -0x00bcd084 : 0x00bcd008;
          }
          return 0x00bccf90;
        }
        return 0x00bccf08;
      case 5:
        if (s(0x30) !== 3) {
          if (s(0x30) !== 4) {
            return s(0x30) !== 6 ? -0x00bccec0 : 0x00bcce38;
          }
          return 0x00bccd90;
        }
        return 0x00bcccf0;
      default: return 0;
    }
  }

  // 0057b1f2 .. 0057e526: and how it went
  function matchThen(x) {
    const { b, s } = x;
    switch (s(0x38)) {
      case 0:
        switch (s(0x39)) {
          case 0:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bccc10 : b(0x75) === 2 ? 0x00bccad8 : 0x00bcc9e0;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bcc8e0 : b(0x75) === 2 ? 0x00bcc7c0 : 0x00bcc6a0;
              case 5:
                return b(0x75) === 1 ? 0x00bcc570 : b(0x75) === 2 ? 0x00bcc468 : 0x00bcc350;
              case 6:
                return b(0x75) === 1 ? 0x00bcc1f8 : b(0x75) === 2 ? 0x00bcc100 : 0x00bcbfa8;
              default: return 0;
            }
          case 3:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bcbe68 : b(0x75) === 2 ? 0x00bcbd48 : 0x00bcbbf0;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bcba28 : b(0x75) === 2 ? 0x00bcb8d0 : 0x00bcb710;
              case 5:
                return b(0x75) === 1 ? 0x00bcb538 : b(0x75) === 2 ? 0x00bcb3d8 : 0x00bcb240;
              case 6:
                return b(0x75) === 1 ? 0x00bcb0e8 : b(0x75) === 2 ? 0x00bcaf70 : 0x00bcae40;
              default: return 0;
            }
          case 4:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bcad20 : b(0x75) === 2 ? 0x00bcac00 : 0x00bcaa48;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bca940 : b(0x75) === 2 ? 0x00bca810 : 0x00bca688;
              case 5:
                return b(0x75) === 1 ? 0x00bca580 : b(0x75) === 2 ? 0x00bca480 : 0x00bca318;
              case 6:
                return b(0x75) === 1 ? 0x00bca1e8 : b(0x75) === 2 ? 0x00bca070 : 0x00bc9f50;
              default: return 0;
            }
          case 5:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bc9de8 : b(0x75) === 2 ? 0x00bc9c78 : 0x00bc9a90;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bc9928 : b(0x75) === 2 ? 0x00bc97d0 : 0x00bc95e8;
              case 5:
                return b(0x75) === 1 ? 0x00bc9480 : b(0x75) === 2 ? 0x00bc9358 : 0x00bc9150;
              case 6:
                return b(0x75) === 1 ? 0x00bc9010 : b(0x75) === 2 ? 0x00bc8ed8 : 0x00bc8d00;
              default: return 0;
            }
          case 6:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bc8bf0 : b(0x75) === 2 ? 0x00bc8aa8 : 0x00bc8930;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bc87c8 : b(0x75) === 2 ? 0x00bc8628 : 0x00bc8478;
              case 5:
                return b(0x75) === 1 ? 0x00bc8368 : b(0x75) === 2 ? 0x00bc8250 : 0x00bc80b0;
              case 6:
                return b(0x75) === 1 ? 0x00bc7f98 : b(0x75) === 2 ? 0x00bc7e28 : 0x00bc7d00;
              default: return 0;
            }
          case 7:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bc7b90 : b(0x75) === 2 ? 0x00bc7a30 : 0x00bc78c8;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bc7730 : b(0x75) === 2 ? 0x00bc75b0 : 0x00bc7438;
              case 5:
                return b(0x75) === 1 ? 0x00bc7300 : b(0x75) === 2 ? 0x00bc7168 : 0x00bc7048;
              case 6:
                return b(0x75) === 1 ? 0x00bc6f30 : b(0x75) === 2 ? 0x00bc6d18 : 0x00bc6bd0;
              default: return 0;
            }
          case 0xa:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bc6aa0 : b(0x75) === 2 ? 0x00bc6960 : 0x00bc67e8;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bc66c0 : b(0x75) === 2 ? 0x00bc6560 : 0x00bc63d8;
              case 5:
                return b(0x75) === 1 ? 0x00bc62a8 : b(0x75) === 2 ? 0x00bc6178 : 0x00bc6038;
              case 6:
                return b(0x75) === 1 ? 0x00bc5ef8 : b(0x75) === 2 ? 0x00bc5dc8 : 0x00bc5c60;
              default: return 0;
            }
          case 0xb:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bc5af0 : b(0x75) === 2 ? 0x00bc5970 : 0x00bc5840;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bc56e0 : b(0x75) === 2 ? 0x00bc5560 : 0x00bc53f0;
              case 5:
                return b(0x75) === 1 ? 0x00bc5270 : b(0x75) === 2 ? 0x00bc5138 : 0x00bc4fb8;
              case 6:
                return b(0x75) === 1 ? 0x00bc4e28 : b(0x75) === 2 ? 0x00bc4d10 : 0x00bc4bb0;
              default: return 0;
            }
        }
      case 3:
        switch (s(0x39)) {
          case 0:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bc4ae0 : b(0x75) === 2 ? 0x00bc49a0 : 0x00bc48b0;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bc4770 : b(0x75) === 2 ? 0x00bc4600 : 0x00bc44a8;
              case 5:
                return b(0x75) === 1 ? 0x00bc4330 : b(0x75) === 2 ? 0x00bc4200 : 0x00bc40d0;
              case 6:
                return b(0x75) === 1 ? 0x00bc3fd0 : b(0x75) === 2 ? 0x00bc3ec0 : 0x00bc3dc0;
              default: return 0;
            }
          case 3:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bc3cc0 : b(0x75) === 2 ? 0x00bc3ba0 : 0x00bc3ad0;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bc3998 : b(0x75) === 2 ? 0x00bc3848 : 0x00bc36f0;
              case 5:
                return b(0x75) === 1 ? 0x00bc3600 : b(0x75) === 2 ? 0x00bc34f8 : 0x00bc3440;
              case 6:
                return b(0x75) === 1 ? 0x00bc3338 : b(0x75) === 2 ? 0x00bc3228 : 0x00bc3118;
              default: return 0;
            }
          case 4:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bc2fd0 : b(0x75) === 2 ? 0x00bc2ec8 : 0x00bc2d90;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bc2c98 : b(0x75) === 2 ? 0x00bc2b88 : 0x00bc2aa0;
              case 5:
                return b(0x75) === 1 ? 0x00bc2998 : b(0x75) === 2 ? 0x00bc2870 : 0x00bc2780;
              case 6:
                return b(0x75) === 1 ? 0x00bc26e8 : b(0x75) === 2 ? 0x00bc25c8 : 0x00bc24f8;
              default: return 0;
            }
          case 5:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bc2388 : b(0x75) === 2 ? 0x00bc2248 : 0x00bc2108;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bc1fd0 : b(0x75) === 2 ? 0x00bc1e88 : 0x00bc1d50;
              case 5:
                return b(0x75) === 1 ? 0x00bc1c20 : b(0x75) === 2 ? 0x00bc1b28 : 0x00bc19f0;
              case 6:
                return b(0x75) === 1 ? 0x00bc18e8 : b(0x75) === 2 ? 0x00bc1748 : 0x00bc1600;
              default: return 0;
            }
          case 6:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bc1538 : b(0x75) === 2 ? 0x00bc1400 : 0x00bc12a8;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bc1160 : b(0x75) === 2 ? 0x00bc1000 : 0x00bc0ec0;
              case 5:
                return b(0x75) === 1 ? 0x00bc0de8 : b(0x75) === 2 ? 0x00bc0cf8 : 0x00bc0bd0;
              case 6:
                return b(0x75) === 1 ? 0x00bc0ad0 : b(0x75) === 2 ? 0x00bc09f0 : 0x00bc08c0;
              default: return 0;
            }
          case 7:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bc07d8 : b(0x75) === 2 ? 0x00bc0700 : 0x00bc0648;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bc0528 : b(0x75) === 2 ? 0x00bc0488 : 0x00bc03a8;
              case 5:
                return b(0x75) === 1 ? 0x00bc0300 : b(0x75) === 2 ? 0x00bc01e8 : 0x00bc0128;
              case 6:
                return b(0x75) === 1 ? 0x00bbfff8 : b(0x75) === 2 ? 0x00bbfef8 : 0x00bbfdc0;
              default: return 0;
            }
          case 0xb:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bbfd48 : b(0x75) === 2 ? 0x00bbfca0 : 0x00bbfbb0;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bbfa90 : b(0x75) === 2 ? 0x00bbf9c0 : 0x00bbf8d0;
              case 5:
                return b(0x75) === 1 ? 0x00bbf7f0 : b(0x75) === 2 ? 0x00bbf718 : 0x00bbf620;
              case 6:
                return b(0x75) === 1 ? 0x00bbf560 : b(0x75) === 2 ? 0x00bbf440 : 0x00bbf370;
              default: return 0;
            }
        }
      case 4:
        switch (s(0x39)) {
          case 0:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bbf238 : b(0x75) === 2 ? 0x00bbf118 : 0x00bbefc8;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bbee80 : b(0x75) === 2 ? 0x00bbed28 : 0x00bbeb70;
              case 5:
                return b(0x75) === 1 ? 0x00bbea38 : b(0x75) === 2 ? 0x00bbe910 : 0x00bbe7d0;
              case 6:
                return b(0x75) === 1 ? 0x00bbe648 : b(0x75) === 2 ? 0x00bbe4b0 : 0x00bbe340;
              default: return 0;
            }
          case 3:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bbe280 : b(0x75) === 2 ? 0x00bbe118 : 0x00bbdfb0;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bbde20 : b(0x75) === 2 ? 0x00bbdcb0 : 0x00bbdb20;
              case 5:
                return b(0x75) === 1 ? 0x00bbd9f0 : b(0x75) === 2 ? 0x00bbd850 : 0x00bbd710;
              case 6:
                return b(0x75) === 1 ? 0x00bbd5a8 : b(0x75) === 2 ? 0x00bbd4b0 : 0x00bbd398;
              default: return 0;
            }
          case 4:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bbd258 : b(0x75) === 2 ? 0x00bbd108 : 0x00bbcff0;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bbcf18 : b(0x75) === 2 ? 0x00bbcde0 : 0x00bbccd8;
              case 5:
                return b(0x75) === 1 ? 0x00bbcbb8 : b(0x75) === 2 ? 0x00bbcaa0 : 0x00bbc9a0;
              case 6:
                return b(0x75) === 1 ? 0x00bbc8c0 : b(0x75) === 2 ? 0x00bbc7e0 : 0x00bbc700;
              default: return 0;
            }
          case 5:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bbc5f8 : b(0x75) === 2 ? 0x00bbc4d0 : 0x00bbc3d8;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bbc2c8 : b(0x75) === 2 ? 0x00bbc198 : 0x00bbc078;
              case 5:
                return b(0x75) === 1 ? 0x00bbbf48 : b(0x75) === 2 ? 0x00bbbe20 : 0x00bbbce8;
              case 6:
                return b(0x75) === 1 ? 0x00bbbb80 : b(0x75) === 2 ? 0x00bbba00 : 0x00bbb890;
              default: return 0;
            }
          case 6:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bbb760 : b(0x75) === 2 ? 0x00bbb620 : 0x00bbb4e0;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bbb378 : b(0x75) === 2 ? 0x00bbb218 : 0x00bbb100;
              case 5:
                return b(0x75) === 1 ? 0x00bbafb0 : b(0x75) === 2 ? 0x00bbae68 : 0x00bbad48;
              case 6:
                return b(0x75) === 1 ? 0x00bbac20 : b(0x75) === 2 ? 0x00bbaac0 : 0x00bba998;
              default: return 0;
            }
          case 7:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bba8d0 : b(0x75) === 2 ? 0x00bba7e0 : 0x00bba730;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bba648 : b(0x75) === 2 ? 0x00bba4f8 : 0x00bba3f8;
              case 5:
                return b(0x75) === 1 ? 0x00bba330 : b(0x75) === 2 ? 0x00bba240 : 0x00bba0d8;
              case 6:
                return b(0x75) === 1 ? 0x00bb9fb8 : b(0x75) === 2 ? 0x00bb9ed0 : 0x00bb9db8;
              default: return 0;
            }
          case 0xa:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bb9c68 : b(0x75) === 2 ? 0x00bb9ad0 : 0x00bb99f0;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bb9850 : b(0x75) === 2 ? 0x00bb9740 : 0x00bb95d0;
              case 5:
                return b(0x75) === 1 ? 0x00bb9480 : b(0x75) === 2 ? 0x00bb9368 : 0x00bb9270;
              case 6:
                return b(0x75) === 1 ? 0x00bb9118 : b(0x75) === 2 ? 0x00bb8fd8 : 0x00bb8eb8;
              default: return 0;
            }
          case 0xb:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bb8dd0 : b(0x75) === 2 ? 0x00bb8c50 : 0x00bb8b18;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bb89e0 : b(0x75) === 2 ? 0x00bb88a0 : 0x00bb86f0;
              case 5:
                return b(0x75) === 1 ? 0x00bb85c8 : b(0x75) === 2 ? 0x00bb84a0 : 0x00bb8388;
              case 6:
                return b(0x75) === 1 ? 0x00bb8290 : b(0x75) === 2 ? 0x00bb8148 : 0x00bb7fe8;
              default: return 0;
            }
        }
      case 5:
        switch (s(0x39)) {
          case 0:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bb7ef8 : b(0x75) === 2 ? 0x00bb7e20 : 0x00bb7d18;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bb7c10 : b(0x75) === 2 ? 0x00bb7b00 : 0x00bb79c0;
              case 5:
                return b(0x75) === 1 ? 0x00bb7888 : b(0x75) === 2 ? 0x00bb7798 : 0x00bb7638;
              case 6:
                return b(0x75) === 1 ? 0x00bb7528 : b(0x75) === 2 ? 0x00bb73f8 : 0x00bb72a8;
              default: return 0;
            }
          case 3:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bb7170 : b(0x75) === 2 ? 0x00bb7020 : 0x00bb6eb0;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bb6d70 : b(0x75) === 2 ? 0x00bb6c20 : 0x00bb6ac0;
              case 5:
                return b(0x75) === 1 ? 0x00bb6958 : b(0x75) === 2 ? 0x00bb67b0 : 0x00bb6630;
              case 6:
                return b(0x75) === 1 ? 0x00bb64e0 : b(0x75) === 2 ? 0x00bb6398 : 0x00bb6220;
              default: return 0;
            }
          case 4:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bb60b0 : b(0x75) === 2 ? 0x00bb5f60 : 0x00bb5e20;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bb5c98 : b(0x75) === 2 ? 0x00bb5ac8 : 0x00bb5978;
              case 5:
                return b(0x75) === 1 ? 0x00bb57f0 : b(0x75) === 2 ? 0x00bb56a8 : 0x00bb54e8;
              case 6:
                return b(0x75) === 1 ? 0x00bb53a8 : b(0x75) === 2 ? 0x00bb5250 : 0x00bb5108;
              default: return 0;
            }
          case 5:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bb4ff8 : b(0x75) === 2 ? 0x00bb4ed0 : 0x00bb4db0;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bb4c58 : b(0x75) === 2 ? 0x00bb4af8 : 0x00bb4948;
              case 5:
                return b(0x75) === 1 ? 0x00bb4800 : b(0x75) === 2 ? 0x00bb46d8 : 0x00bb45d8;
              case 6:
                return b(0x75) === 1 ? 0x00bb4490 : b(0x75) === 2 ? 0x00bb4360 : 0x00bb4210;
              default: return 0;
            }
          case 6:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bb40e8 : b(0x75) === 2 ? 0x00bb3fc0 : 0x00bb3e90;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bb3d18 : b(0x75) === 2 ? 0x00bb3bf8 : 0x00bb3ad0;
              case 5:
                return b(0x75) === 1 ? 0x00bb39b8 : b(0x75) === 2 ? 0x00bb3858 : 0x00bb3718;
              case 6:
                return b(0x75) === 1 ? 0x00bb35e8 : b(0x75) === 2 ? 0x00bb3478 : 0x00bb3350;
              default: return 0;
            }
          case 7:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bb3220 : b(0x75) === 2 ? 0x00bb30f0 : 0x00bb2fd0;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bb2e90 : b(0x75) === 2 ? 0x00bb2d38 : 0x00bb2be0;
              case 5:
                return b(0x75) === 1 ? 0x00bb2a60 : b(0x75) === 2 ? 0x00bb2938 : 0x00bb2798;
              case 6:
                return b(0x75) === 1 ? 0x00bb2648 : b(0x75) === 2 ? 0x00bb2518 : 0x00bb23c0;
              default: return 0;
            }
          case 0xa:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bb2288 : b(0x75) === 2 ? 0x00bb2118 : 0x00bb1f98;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bb1e68 : b(0x75) === 2 ? 0x00bb1d28 : 0x00bb1bf8;
              case 5:
                return b(0x75) === 1 ? 0x00bb1aa8 : b(0x75) === 2 ? 0x00bb1928 : 0x00bb17c8;
              case 6:
                return b(0x75) === 1 ? 0x00bb1640 : b(0x75) === 2 ? 0x00bb1498 : 0x00bb1370;
              default: return 0;
            }
          case 0xb:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bb1250 : b(0x75) === 2 ? 0x00bb10a8 : 0x00bb0f38;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bb0de8 : b(0x75) === 2 ? 0x00bb0c80 : 0x00bb0b18;
              case 5:
                return b(0x75) === 1 ? 0x00bb09c8 : b(0x75) === 2 ? 0x00bb0880 : 0x00bb0730;
              case 6:
                return b(0x75) === 1 ? 0x00bb05d0 : b(0x75) === 2 ? 0x00bb0420 : 0x00bb02e8;
              default: return 0;
            }
        }
      case 6:
        switch (s(0x39)) {
          case 0:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bb01b0 : b(0x75) === 2 ? 0x00bb00f8 : 0x00baffe8;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00baff10 : b(0x75) === 2 ? 0x00bafe18 : 0x00bafcf8;
              case 5:
                return b(0x75) === 1 ? 0x00bafbe8 : b(0x75) === 2 ? 0x00bafaa0 : 0x00baf970;
              case 6:
                return b(0x75) === 1 ? 0x00baf868 : b(0x75) === 2 ? 0x00baf738 : 0x00baf620;
              default: return 0;
            }
          case 3:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00baf530 : b(0x75) === 2 ? 0x00baf440 : 0x00baf310;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00baf1f0 : b(0x75) === 2 ? 0x00baf0e8 : 0x00baefe0;
              case 5:
                return b(0x75) === 1 ? 0x00baee78 : b(0x75) === 2 ? 0x00baed30 : 0x00baec88;
              case 6:
                return b(0x75) === 1 ? 0x00baeb80 : b(0x75) === 2 ? 0x00baeac0 : 0x00bae978;
              default: return 0;
            }
          case 4:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bae8e8 : b(0x75) === 2 ? 0x00bae7d0 : 0x00bae6d8;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bae608 : b(0x75) === 2 ? 0x00bae558 : 0x00bae470;
              case 5:
                return b(0x75) === 1 ? 0x00bae3b0 : b(0x75) === 2 ? 0x00bae320 : 0x00bae238;
              case 6:
                return b(0x75) === 1 ? 0x00bae138 : b(0x75) === 2 ? 0x00bae048 : 0x00badf90;
              default: return 0;
            }
          case 5:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bade88 : b(0x75) === 2 ? 0x00badda8 : 0x00badc98;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00badba0 : b(0x75) === 2 ? 0x00badb30 : 0x00bada80;
              case 5:
                return b(0x75) === 1 ? 0x00bad9e0 : b(0x75) === 2 ? 0x00bad8d8 : 0x00bad850;
              case 6:
                return b(0x75) === 1 ? 0x00bad7a0 : b(0x75) === 2 ? 0x00bad700 : 0x00bad630;
              default: return 0;
            }
          case 6:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bad568 : b(0x75) === 2 ? 0x00bad4a0 : 0x00bad3d8;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bad2b8 : b(0x75) === 2 ? 0x00bad230 : 0x00bad158;
              case 5:
                return b(0x75) === 1 ? 0x00bad098 : b(0x75) === 2 ? 0x00bacfc8 : 0x00bacef0;
              case 6:
                return b(0x75) === 1 ? 0x00bace40 : b(0x75) === 2 ? 0x00bacd80 : 0x00baccd0;
              default: return 0;
            }
          case 7:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bacc20 : b(0x75) === 2 ? 0x00bacb60 : 0x00baca60;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bac980 : b(0x75) === 2 ? 0x00bac8f0 : 0x00bac838;
              case 5:
                return b(0x75) === 1 ? 0x00bac728 : b(0x75) === 2 ? 0x00bac670 : 0x00bac590;
              case 6:
                return b(0x75) === 1 ? 0x00bac4c8 : b(0x75) === 2 ? 0x00bac3b8 : 0x00bac2b0;
              default: return 0;
            }
          case 0xa:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bac1b0 : b(0x75) === 2 ? 0x00bac130 : 0x00bac020;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00babf40 : b(0x75) === 2 ? 0x00babe60 : 0x00babd78;
              case 5:
                return b(0x75) === 1 ? 0x00babc78 : b(0x75) === 2 ? 0x00babbf8 : 0x00babac0;
              case 6:
                return b(0x75) === 1 ? 0x00baba10 : b(0x75) === 2 ? 0x00bab920 : 0x00bab7f8;
              default: return 0;
            }
          case 0xb:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00bab748 : b(0x75) === 2 ? 0x00bab640 : 0x00bab598;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00bab4c8 : b(0x75) === 2 ? 0x00bab3b8 : 0x00bab2c0;
              case 5:
                return b(0x75) === 1 ? 0x00bab1c0 : b(0x75) === 2 ? 0x00bab108 : 0x00baaff8;
              case 6:
                return b(0x75) === 1 ? 0x00baaf20 : b(0x75) === 2 ? 0x00baadf0 : 0x00baad00;
              default: return 0;
            }
        }
      case 7:
        switch (s(0x39)) {
          case 0:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00baabd0 : b(0x75) === 2 ? 0x00baaac0 : 0x00baa950;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00baa838 : b(0x75) === 2 ? 0x00baa6d8 : 0x00baa5b8;
              case 5:
                return b(0x75) === 1 ? 0x00baa470 : b(0x75) === 2 ? 0x00baa338 : 0x00baa200;
              case 6:
                return b(0x75) === 1 ? 0x00baa110 : b(0x75) === 2 ? 0x00baa010 : 0x00ba9ec8;
              default: return 0;
            }
          case 3:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00ba9d98 : b(0x75) === 2 ? 0x00ba9c58 : 0x00ba9b10;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00ba99e0 : b(0x75) === 2 ? 0x00ba9870 : 0x00ba9708;
              case 5:
                return b(0x75) === 1 ? 0x00ba9598 : b(0x75) === 2 ? 0x00ba9468 : 0x00ba92b8;
              case 6:
                return b(0x75) === 1 ? 0x00ba9158 : b(0x75) === 2 ? 0x00ba8fd8 : 0x00ba8e58;
              default: return 0;
            }
          case 4:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00ba8d40 : b(0x75) === 2 ? 0x00ba8bf8 : 0x00ba8ae0;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00ba8990 : b(0x75) === 2 ? 0x00ba8828 : 0x00ba8710;
              case 5:
                return b(0x75) === 1 ? 0x00ba85c0 : b(0x75) === 2 ? 0x00ba8438 : 0x00ba82a0;
              case 6:
                return b(0x75) === 1 ? 0x00ba8158 : b(0x75) === 2 ? 0x00ba8010 : 0x00ba7ea8;
              default: return 0;
            }
          case 5:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00ba7d58 : b(0x75) === 2 ? 0x00ba7bf0 : 0x00ba7a50;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00ba7930 : b(0x75) === 2 ? 0x00ba77d8 : 0x00ba7630;
              case 5:
                return b(0x75) === 1 ? 0x00ba74f0 : b(0x75) === 2 ? 0x00ba73b0 : 0x00ba7258;
              case 6:
                return b(0x75) === 1 ? 0x00ba7160 : b(0x75) === 2 ? 0x00ba7060 : 0x00ba6e98;
              default: return 0;
            }
          case 6:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00ba6d88 : b(0x75) === 2 ? 0x00ba6c60 : 0x00ba6b08;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00ba6988 : b(0x75) === 2 ? 0x00ba6820 : 0x00ba66f0;
              case 5:
                return b(0x75) === 1 ? 0x00ba6590 : b(0x75) === 2 ? 0x00ba6470 : 0x00ba6338;
              case 6:
                return b(0x75) === 1 ? 0x00ba6218 : b(0x75) === 2 ? 0x00ba60c8 : 0x00ba5f48;
              default: return 0;
            }
          case 7:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00ba5dd8 : b(0x75) === 2 ? 0x00ba5c28 : 0x00ba5ae0;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00ba59a8 : b(0x75) === 2 ? 0x00ba5810 : 0x00ba5658;
              case 5:
                return b(0x75) === 1 ? 0x00ba5518 : b(0x75) === 2 ? 0x00ba53d8 : 0x00ba5228;
              case 6:
                return b(0x75) === 1 ? 0x00ba5088 : b(0x75) === 2 ? 0x00ba4f48 : 0x00ba4e08;
              default: return 0;
            }
          case 0xa:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00ba4cc0 : b(0x75) === 2 ? 0x00ba4b80 : 0x00ba49a0;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00ba4828 : b(0x75) === 2 ? 0x00ba4630 : 0x00ba4468;
              case 5:
                return b(0x75) === 1 ? 0x00ba4220 : b(0x75) === 2 ? 0x00ba4020 : 0x00ba3e50;
              case 6:
                return b(0x75) === 1 ? 0x00ba3cf8 : b(0x75) === 2 ? 0x00ba3b28 : 0x00ba39a0;
              default: return 0;
            }
          case 0xb:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00ba3868 : b(0x75) === 2 ? 0x00ba3728 : 0x00ba35e8;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00ba3490 : b(0x75) === 2 ? 0x00ba3348 : 0x00ba31f0;
              case 5:
                return b(0x75) === 1 ? 0x00ba3058 : b(0x75) === 2 ? 0x00ba2e58 : 0x00ba2c78;
              case 6:
                return b(0x75) === 1 ? 0x00ba2ac0 : b(0x75) === 2 ? 0x00ba28e0 : 0x00ba2750;
              default: return 0;
            }
        }
      case 0xa:
        switch (s(0x39)) {
          case 0:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00ba2610 : b(0x75) === 2 ? 0x00ba24a8 : 0x00ba2368;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00ba2238 : b(0x75) === 2 ? 0x00ba20c0 : 0x00ba1eb8;
              case 5:
                return b(0x75) === 1 ? 0x00ba1da8 : b(0x75) === 2 ? 0x00ba1c50 : 0x00ba1a90;
              case 6:
                return b(0x75) === 1 ? 0x00ba1928 : b(0x75) === 2 ? 0x00ba17d0 : 0x00ba16c0;
              default: return 0;
            }
          case 4:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00ba1588 : b(0x75) === 2 ? 0x00ba1440 : 0x00ba12f8;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00ba11a8 : b(0x75) === 2 ? 0x00ba1080 : 0x00ba0f00;
              case 5:
                return b(0x75) === 1 ? 0x00ba0d88 : b(0x75) === 2 ? 0x00ba0c20 : 0x00ba0ad8;
              case 6:
                return b(0x75) === 1 ? 0x00ba09c0 : b(0x75) === 2 ? 0x00ba08a0 : 0x00ba0770;
              default: return 0;
            }
          case 5:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00ba0630 : b(0x75) === 2 ? 0x00ba0518 : 0x00ba03a8;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00ba0258 : b(0x75) === 2 ? 0x00ba0170 : 0x00b9ffb0;
              case 5:
                return b(0x75) === 1 ? 0x00b9fec0 : b(0x75) === 2 ? 0x00b9fdc8 : 0x00b9fca8;
              case 6:
                return b(0x75) === 1 ? 0x00b9fb68 : b(0x75) === 2 ? 0x00b9f988 : 0x00b9f7f0;
              default: return 0;
            }
          case 6:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00b9f6c8 : b(0x75) === 2 ? 0x00b9f5c8 : 0x00b9f468;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00b9f308 : b(0x75) === 2 ? 0x00b9f148 : 0x00b9efe8;
              case 5:
                return b(0x75) === 1 ? 0x00b9eec0 : b(0x75) === 2 ? 0x00b9eda0 : 0x00b9ebe8;
              case 6:
                return b(0x75) === 1 ? 0x00b9ea70 : b(0x75) === 2 ? 0x00b9e918 : 0x00b9e7f8;
              default: return 0;
            }
          case 7:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00b9e6e8 : b(0x75) === 2 ? 0x00b9e580 : 0x00b9e3e8;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00b9e2c8 : b(0x75) === 2 ? 0x00b9e1b0 : 0x00b9e010;
              case 5:
                return b(0x75) === 1 ? 0x00b9ded0 : b(0x75) === 2 ? 0x00b9dd78 : 0x00b9dc20;
              case 6:
                return b(0x75) === 1 ? 0x00b9dac0 : b(0x75) === 2 ? 0x00b9d9b8 : 0x00b9d880;
              default: return 0;
            }
          case 0xa:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00b9d760 : b(0x75) === 2 ? 0x00b9d630 : 0x00b9d4b0;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00b9d390 : b(0x75) === 2 ? 0x00b9d248 : 0x00b9d0e8;
              case 5:
                return b(0x75) === 1 ? 0x00b9cfb8 : b(0x75) === 2 ? 0x00b9cea0 : 0x00b9cd58;
              case 6:
                return b(0x75) === 1 ? 0x00b9cc40 : b(0x75) === 2 ? 0x00b9cae8 : 0x00b9c958;
              default: return 0;
            }
          case 0xb:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00b9c7e0 : b(0x75) === 2 ? 0x00b9c640 : 0x00b9c508;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00b9c408 : b(0x75) === 2 ? 0x00b9c2e0 : 0x00b9c198;
              case 5:
                return b(0x75) === 1 ? 0x00b9c070 : b(0x75) === 2 ? 0x00b9bf18 : 0x00b9bd98;
              case 6:
                return b(0x75) === 1 ? 0x00b9bbf0 : b(0x75) === 2 ? 0x00b9ba28 : 0x00b9b838;
              default: return 0;
            }
        }
      case 0xb:
        switch (s(0x39)) {
          case 0:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00b9b780 : b(0x75) === 2 ? 0x00b9b6a8 : 0x00b9b5b8;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00b9b4c0 : b(0x75) === 2 ? 0x00b9b3b8 : 0x00b9b298;
              case 5:
                return b(0x75) === 1 ? 0x00b9b1c8 : b(0x75) === 2 ? 0x00b9b110 : 0x00b9b040;
              case 6:
                return b(0x75) === 1 ? 0x00b9af90 : b(0x75) === 2 ? 0x00b9aec8 : 0x00b9adf0;
              default: return 0;
            }
          case 3:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00b9ad18 : b(0x75) === 2 ? 0x00b9ac40 : 0x00b9ab58;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00b9aa50 : b(0x75) === 2 ? 0x00b9a940 : 0x00b9a800;
              case 5:
                return b(0x75) === 1 ? 0x00b9a728 : b(0x75) === 2 ? 0x00b9a650 : 0x00b9a558;
              case 6:
                return b(0x75) === 1 ? 0x00b9a458 : b(0x75) === 2 ? 0x00b9a3a0 : 0x00b9a298;
              default: return 0;
            }
          case 4:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00b9a1d8 : b(0x75) === 2 ? 0x00b9a0e8 : 0x00b99fd0;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00b99ee0 : b(0x75) === 2 ? 0x00b99e08 : 0x00b99d08;
              case 5:
                return b(0x75) === 1 ? 0x00b99c48 : b(0x75) === 2 ? 0x00b99b78 : 0x00b99ac8;
              case 6:
                return b(0x75) === 1 ? 0x00b999e8 : b(0x75) === 2 ? 0x00b998f0 : 0x00b99800;
              default: return 0;
            }
          case 5:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00b99728 : b(0x75) === 2 ? 0x00b99640 : 0x00b99570;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00b99488 : b(0x75) === 2 ? 0x00b99380 : 0x00b99278;
              case 5:
                return b(0x75) === 1 ? 0x00b99148 : b(0x75) === 2 ? 0x00b99028 : 0x00b98f18;
              case 6:
                return b(0x75) === 1 ? 0x00b98e00 : b(0x75) === 2 ? 0x00b98d00 : 0x00b98bb8;
              default: return 0;
            }
          case 6:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00b98aa8 : b(0x75) === 2 ? 0x00b989a8 : 0x00b988b8;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00b987b0 : b(0x75) === 2 ? 0x00b986e8 : 0x00b985e8;
              case 5:
                return b(0x75) === 1 ? 0x00b98520 : b(0x75) === 2 ? 0x00b98410 : 0x00b98330;
              case 6:
                return b(0x75) === 1 ? 0x00b98218 : b(0x75) === 2 ? 0x00b980f8 : 0x00b97ff8;
              default: return 0;
            }
          case 7:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00b97f38 : b(0x75) === 2 ? 0x00b97e50 : 0x00b97d38;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00b97c48 : b(0x75) === 2 ? 0x00b97b50 : 0x00b97a80;
              case 5:
                return b(0x75) === 1 ? 0x00b97938 : b(0x75) === 2 ? 0x00b97898 : 0x00b97788;
              case 6:
                return b(0x75) === 1 ? 0x00b97690 : b(0x75) === 2 ? 0x00b975d0 : 0x00b974e0;
              default: return 0;
            }
          case 0xa:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00b97430 : b(0x75) === 2 ? 0x00b97358 : 0x00b97248;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00b97158 : b(0x75) === 2 ? 0x00b97058 : 0x00b96f30;
              case 5:
                return b(0x75) === 1 ? 0x00b96e20 : b(0x75) === 2 ? 0x00b96d40 : 0x00b96c78;
              case 6:
                return b(0x75) === 1 ? 0x00b96ba8 : b(0x75) === 2 ? 0x00b96ab0 : 0x00b969b0;
              default: return 0;
            }
          case 0xb:
            switch (s(0x30)) {
              case 1: case 2:
                return b(0x75) === 1 ? 0x00b968e0 : b(0x75) === 2 ? 0x00b967f0 : 0x00b96700;
              case 3: case 4:
                return b(0x75) === 1 ? 0x00b965e0 : b(0x75) === 2 ? 0x00b964d8 : 0x00b963b0;
              case 5:
                return b(0x75) === 1 ? 0x00b962a8 : b(0x75) === 2 ? 0x00b961a8 : 0x00b960b0;
              case 6:
                return b(0x75) === 1 ? 0x00b95f98 : b(0x75) === 2 ? 0x00b95e78 : 0x00b95d68;
              default: return 0;
            }
        }
    }
  }

  // 0057e62d .. 0057e7d8: the heading
  function matchHead(x) {
    const { s, w } = x;
    if (w(0x76)) {
      if ((w(0x76) & 0x8) !== 0) {
        if ((w(0x76) & 0x40) !== 0) return 0x00b95cf8;
        return i8((w(0x76) & 0xff)) < 0 ? 0x00b95cc4 : 0x00b95c70;
      }
      if ((w(0x76) & 0x20) !== 0) {
        if ((w(0x76) & 0x40) !== 0) return 0x00b95c44;
        return i8((w(0x76) & 0xff)) < 0 ? 0x00b95bf8 : 0x00b95ba0;
      }
      if ((w(0x76) & 0x1) !== 0) {
        return (w(0x76) & 0x40) !== 0 ? 0x00b95b58 : 0x00b95b10;
      }
      if ((w(0x76) & 0x2) === 0) return 0;
      if ((w(0x76) & 0x40) !== 0) return 0x00b95ad0;
      return i8((w(0x76) & 0xff)) < 0 ? 0x00b95a80 : 0x00b95a28;
    }
    switch (s(0x2f)) {
      case 1:
        if (s(0x30) !== 1) {
          if (s(0x30) !== 2) {
            return s(0x30) !== 5 ? 0 : 0x00b959c8;
          }
          return 0x00b95978;
        }
        return 0x00b95918;
      case 2:
        if (s(0x30) !== 1) {
          if (s(0x30) !== 2) {
            return s(0x30) !== 5 ? 0 : 0x00b958f4;
          }
          return 0x00b958cc;
        }
        return 0x00b95878;
      case 3:
        if (s(0x30) !== 1) {
          return s(0x30) !== 3 ? 0 : 0x00b958a4;
        }
        return 0x00b95878;
      case 4:
        if (s(0x30) !== 3) {
          if (s(0x30) !== 4) {
            return s(0x30) !== 6 ? 0 : 0x00b95854;
          }
          return 0x00b9582c;
        }
        return 0x00b95804;
      case 5:
        if (s(0x30) !== 3) {
          if (s(0x30) !== 4) {
            return s(0x30) !== 6 ? 0 : 0x00b957d0;
          }
          return 0x00b957ac;
        }
        return 0x00b95788;
      default: return 0;
    }
  }

  // 0054fea9 .. 00550810, 0054fe80 (5): a team up or a cup won
  function promoted(x) {
    const { b, d } = x;
    if (b(0x5a) !== 0xa) {
      if ((b(0x60) & 0x4) !== 0) {
        if (d(0x5c)) {
          if (b(0x5a) === 1) return 0x00b10340;
          if (b(0x5a) === 2) return 0x00b10290;
          if (b(0x5a) === 3) return 0x00b101b8;
          if (b(0x5a) === 4) return 0x00b100e8;
          if (b(0x5a) === 5) return 0x00b10000;
          if (b(0x5a) === 6) return 0x00b0ff50;
          if (b(0x5a) === 0xb) return 0x00b0fea0;
          if (b(0x5a) === 7) return 0x00b0fdf8;
          if (b(0x5a) === 8) return 0x00b0fcf8;
        }
        if (b(0x5a) === 1) return 0x00b0fc70;
        if (b(0x5a) === 2) return 0x00b0fbd8;
        if (b(0x5a) === 3) return 0x00b0fb20;
        if (b(0x5a) === 4) return 0x00b0fa68;
        if (b(0x5a) === 5) return 0x00b0f998;
        if (b(0x5a) === 6) return 0x00b0f900;
        if (b(0x5a) === 0xb) return 0x00b0f868;
        if (b(0x5a) === 7) return 0x00b0f7d8;
        return b(0x5a) !== 8 ? 0 : 0x00b0f6f0;
      }
      if ((b(0x60) & 0x2) !== 0) {
        if (d(0x5c)) {
          if (b(0x5a) === 1) return 0x00b0f650;
          if (b(0x5a) === 2) return 0x00b0f598;
          if (b(0x5a) === 3) return 0x00b0f4d0;
          if (b(0x5a) === 4) return 0x00b0f408;
          if (b(0x5a) === 5) return 0x00b0f320;
          if (b(0x5a) === 6) return 0x00b0f280;
          if (b(0x5a) === 0xb) return 0x00b0f1e0;
          if (b(0x5a) === 7) return 0x00b0f130;
          if (b(0x5a) === 8) return 0x00b0f038;
        }
        if (b(0x5a) === 1) return 0x00b0efb0;
        if (b(0x5a) === 2) return 0x00b0ef10;
        if (b(0x5a) === 3) return 0x00b0ee58;
        if (b(0x5a) === 4) return 0x00b0eda8;
        if (b(0x5a) === 5) return 0x00b0ecd8;
        if (b(0x5a) === 6) return 0x00b0ec50;
        if (b(0x5a) === 0xb) return 0x00b0ebc8;
        if (b(0x5a) === 7) return 0x00b0eb30;
        return b(0x5a) !== 8 ? 0 : 0x00b0ea38;
      }
      if ((b(0x60) & 0x1) !== 0) {
        if (i8(b(0x61)) > 2) {
          if (d(0x5c)) {
            if (b(0x5a) === 1) return 0x00b0e998;
            if (b(0x5a) === 2) return 0x00b0e8e8;
            if (b(0x5a) === 3) return 0x00b0e840;
            if (b(0x5a) === 4) return 0x00b0e798;
            if (b(0x5a) === 5) return 0x00b0e6e0;
            if (b(0x5a) === 6) return 0x00b0e628;
            if (b(0x5a) === 0xb) return 0x00b0e570;
            if (b(0x5a) === 7) return 0x00b0e4c8;
            if (b(0x5a) === 8) return 0x00b0e428;
          }
          if (b(0x5a) === 1) return 0x00b0e3a0;
          if (b(0x5a) === 2) return 0x00b0e308;
          if (b(0x5a) === 3) return 0x00b0e270;
          if (b(0x5a) === 4) return 0x00b0e1d8;
          if (b(0x5a) === 5) return 0x00b0e138;
          if (b(0x5a) === 6) return 0x00b0e098;
          if (b(0x5a) === 0xb) return 0x00b0e098;
          if (b(0x5a) === 7) return 0x00b0e008;
          return b(0x5a) !== 8 ? 0 : 0x00b0df78;
        }
        if (b(0x61) === 2) {
          if (d(0x5c)) {
            if (b(0x5a) === 1) return 0x00b0def0;
            if (b(0x5a) === 2) return 0x00b0de58;
            if (b(0x5a) === 3) return 0x00b0ddc8;
            if (b(0x5a) === 4) return 0x00b0dd38;
            if (b(0x5a) === 5) return 0x00b0dc98;
            if (b(0x5a) === 6) return 0x00b0dbf8;
            if (b(0x5a) === 0xb) return 0x00b0dbf8;
            if (b(0x5a) === 7) return 0x00b0db68;
          }
          if (b(0x5a) === 1) return 0x00b0daf8;
          if (b(0x5a) === 2) return 0x00b0da78;
          if (b(0x5a) === 3) return 0x00b0d9f8;
          if (b(0x5a) === 4) return 0x00b0d978;
          if (b(0x5a) === 5) return 0x00b0d8f0;
          if (b(0x5a) === 6) return 0x00b0d868;
          if (b(0x5a) === 0xb) return 0x00b0d868;
          if (b(0x5a) === 7) return 0x00b0d7f0;
          return b(0x5a) !== 8 ? 0 : 0x00b0d778;
        }
        if (d(0x5c)) {
          if (b(0x5a) === 1) return 0x00b0d6f8;
          if (b(0x5a) === 2) return 0x00b0d668;
          if (b(0x5a) === 3) return 0x00b0d5d8;
          if (b(0x5a) === 4) return 0x00b0d548;
          if (b(0x5a) === 5) return 0x00b0d4b0;
          if (b(0x5a) === 6) return 0x00b0d418;
          if (b(0x5a) === 0xb) return 0x00b0d380;
          if (b(0x5a) === 7) return 0x00b0d2f8;
        }
        if (b(0x5a) === 1) return 0x00b0d290;
        if (b(0x5a) === 2) return 0x00b0d218;
        if (b(0x5a) === 3) return 0x00b0d1a0;
        if (b(0x5a) === 4) return 0x00b0d128;
        if (b(0x5a) === 5) return 0x00b0d0a8;
        if (b(0x5a) === 6) return 0x00b0d028;
        if (b(0x5a) === 0xb) return 0x00b0cfa8;
        if (b(0x5a) === 7) return 0x00b0cf38;
        return b(0x5a) !== 8 ? 0 : 0x00b0cec8;
      }
      if (b(0x62)) {
        if (d(0x5c)) {
          if (b(0x5a) === 1) return 0x00b0ce38;
          if (b(0x5a) === 2) return 0x00b0cd98;
          if (b(0x5a) === 3) return 0x00b0cd00;
          if (b(0x5a) === 4) return 0x00b0cc68;
          if (b(0x5a) === 5) return 0x00b0cbc0;
          if (b(0x5a) === 6) return 0x00b0cb18;
          if (b(0x5a) === 0xb) return 0x00b0ca70;
          if (b(0x5a) === 7) return 0x00b0c9d8;
        }
        if (b(0x5a) === 1) return 0x00b0c960;
        if (b(0x5a) === 2) return 0x00b0c8d8;
        if (b(0x5a) === 3) return 0x00b0c850;
        if (b(0x5a) === 4) return 0x00b0c7c8;
        if (b(0x5a) === 5) return 0x00b0c738;
        if (b(0x5a) === 6) return 0x00b0c6a8;
        if (b(0x5a) === 0xb) return 0x00b0c618;
        if (b(0x5a) === 7) return 0x00b0c598;
        return b(0x5a) !== 8 ? 0 : 0x00b0c518;
      }
      if (d(0x5c)) {
        if (b(0x5a) === 1) return 0x00b0c490;
        if (b(0x5a) === 2) return 0x00b0c3f8;
        if (b(0x5a) === 3) return 0x00b0c360;
        if (b(0x5a) === 4) return 0x00b0c2c8;
        if (b(0x5a) === 5) return 0x00b0c228;
        if (b(0x5a) === 6) return 0x00b0c180;
        if (b(0x5a) === 0xb) return 0x00b0c0d8;
        if (b(0x5a) === 7) return 0x00b0c040;
      }
      if (b(0x5a) === 1) return 0x00b0bfc8;
      if (b(0x5a) === 2) return 0x00b0bf40;
      if (b(0x5a) === 3) return 0x00b0bec0;
      if (b(0x5a) === 4) return 0x00b0be40;
      if (b(0x5a) === 5) return 0x00b0bdb0;
      if (b(0x5a) === 6) return 0x00b0bd20;
      if (b(0x5a) === 0xb) return 0x00b0bc90;
      if (b(0x5a) === 7) return 0x00b0bc10;
      return b(0x5a) !== 8 ? 0 : 0x00b0bb90;
    }
    if (d(0x5c)) {
      if (b(0x5b) === 1) return 0x00b0bb00;
      if (b(0x5b) === 2) return 0x00b0ba68;
      if (b(0x5b) === 3) return 0x00b0b9d0;
      if (b(0x5b) === 4) return 0x00b0b938;
      if (b(0x5b) === 5) return 0x00b0b890;
      if (b(0x5b) === 6) return 0x00b0b7e8;
      if (b(0x5b) === 0xb) return 0x00b0b740;
      if (b(0x5b) === 7) return 0x00b0b6a8;
    }
    if (b(0x5b) === 1) return 0x00b0b630;
    if (b(0x5b) === 2) return 0x00b0b5a8;
    if (b(0x5b) === 3) return 0x00b0b528;
    if (b(0x5b) === 4) return 0x00b0b4a8;
    if (b(0x5b) === 5) return 0x00b0b418;
    if (b(0x5b) === 6) return 0x00b0b388;
    if (b(0x5b) === 0xb) return 0x00b0b2f8;
    if (b(0x5b) === 7) return 0x00b0b278;
    return b(0x5b) !== 8 ? 0 : 0x00b0b1f8;
  }

  // 00550998 .. 005509ee: the heading
  function promotedHead(x) {
    const { b } = x;
    if ((b(0x60) & 0x4) !== 0) return 0x00b0b1a8;
    if ((b(0x60) & 0x2) !== 0) return 0x00b09d48;
    if ((b(0x60) & 0x1) !== 0) {
      return i8(b(0x61)) > 1 ? 0x00b0b178 : 0x00b09cb4;
    }
    return b(0x5a) !== 0xa ? 0x00b0b148 : 0x00b0b114;
  }

  // 00564a60 (by tools/game-oracle/flag_choice.py): how a goal was scored, by
  // its flags and a number
  function goal(f, n) {
    if ((f & 0x1) !== 0) {
      if ((f & 0x2000) !== 0) {
        if ((f & 0x40000) !== 0) {
          if (n % 4 === 0) return 0x00b49de8;
          if (n % 4 === 1) return 0x00b49e08;
          if (n % 4 === 2) return 0x00b49e48;
          return 0x00b49e78;
        }
        if ((f & 0x80000) !== 0) return 0x00b49dcc;
        if (n % 3 === 0) return 0x00b49d1c;
        if (n % 3 === 1) return 0x00b49d38;
        if (n % 3 === 2) return 0x00b49d88;
        return 0;
      }
      if ((f & 0x40000) !== 0) return 0x00b49d08;
      if ((f & 0x80000) !== 0) return 0x00b49cf8;
      return 0x00b49cec;
    }
    if ((f & 0x2) !== 0) {
      if ((f & 0x2000) !== 0) {
        if ((f & 0x40000) !== 0) {
          if ((f & 0x10000) !== 0) {
            if (n % 3 === 0) return 0x00b49bd8;
            if (n % 3 === 1) return 0x00b49c38;
            return 0x00b49c90;
          }
          if ((f & 0x20000) !== 0) {
            if (n % 3 === 0) return 0x00b49a88;
            if (n % 3 === 1) return 0x00b49b08;
            return 0x00b49b68;
          }
          return 0x00b49a68;
        }
        if ((f & 0x80000) !== 0) {
          if ((f & 0x10000) !== 0) return 0x00b49a2c;
          if ((f & 0x20000) !== 0) return 0x00b499d8;
          return 0x00b499b8;
        }
        if ((f & 0x10000) !== 0) return 0x00b49980;
        if ((f & 0x20000) !== 0) return 0x00b49930;
        if (n % 3 === 0) return 0x00b49878;
        if (n % 3 === 1) return 0x00b498b8;
        return 0x00b498fc;
      }
      if ((f & 0x4000) !== 0) {
        if ((f & 0x40000) !== 0) {
          if ((f & 0x10000) !== 0) return 0x00b49828;
          if ((f & 0x20000) !== 0) return 0x00b497a8;
          return 0x00b4977c;
        }
        if ((f & 0x80000) !== 0) {
          if ((f & 0x10000) !== 0) return 0x00b49730;
          if ((f & 0x20000) !== 0) return 0x00b496b8;
          return 0x00b49690;
        }
        if ((f & 0x10000) !== 0) return 0x00b49648;
        if ((f & 0x20000) !== 0) return 0x00b495e8;
        if (n % 3 === 0) return 0x00b49504;
        if (n % 3 === 1) return 0x00b49548;
        return 0x00b49598;
      }
      if ((f & 0x8000) !== 0) {
        if ((f & 0x40000) !== 0) {
          if ((f & 0x10000) !== 0) return 0x00b494c4;
          if ((f & 0x20000) !== 0) return 0x00b49458;
          if (n % 3 === 0) return 0x00b4938c;
          if (n % 3 === 1) return 0x00b493c8;
          return 0x00b49408;
        }
        if ((f & 0x10000) !== 0) {
          if (n % 3 === 0) return 0x00b49270;
          if (n % 3 === 1) return 0x00b492c8;
          return 0x00b49330;
        }
        if ((f & 0x20000) !== 0) return 0x00b49218;
        if (n % 3 === 0) return 0x00b49178;
        if (n % 3 === 1) return 0x00b491a8;
        return 0x00b491e4;
      }
      if ((f & 0x40000) !== 0) {
        if ((f & 0x10000) !== 0) return 0x00b49144;
        if ((f & 0x20000) !== 0) return 0x00b490e0;
        return [0x00b490b0, 0x00b49080, 0x00b49050, 0x00b49024][n % 5] || 0x00b48ff4;
      }
      if ((f & 0x80000) !== 0) {
        if ((f & 0x10000) !== 0) return 0x00b48fc4;
        if ((f & 0x20000) !== 0) return 0x00b48f68;
        return 0x00b48f58;
      }
      if ((f & 0x10000) !== 0) return 0x00b48f2c;
      if ((f & 0x20000) !== 0) return 0x00b48ee8;
      return 0x00b48ed8;
    }
    if ((f & 0x4) !== 0) {
      if ((f & 0x4000) !== 0) {
        if (n % 4 === 0) return 0x00b48db0;
        if (n % 4 === 1) return 0x00b48df8;
        if (n % 4 === 2) return 0x00b48e40;
        return 0x00b48e88;
      }
      if ((f & 0x8000) !== 0) {
        if (n % 4 === 0) return 0x00b48c70;
        if (n % 4 === 1) return 0x00b48cc0;
        if (n % 4 === 2) return 0x00b48d08;
        return 0x00b48d60;
      }
      return [0x00b48c3c, 0x00b48bfc, 0x00b48bc0, 0x00b48b80][n % 5] || 0x00b48b54;
    }
    if ((f & 0x8) !== 0) {
      if ((f & 0x4000) !== 0) {
        if (n % 4 === 0) return 0x00b48a10;
        if (n % 4 === 1) return 0x00b48a58;
        if (n % 4 === 2) return 0x00b48ab0;
        return 0x00b48b08;
      }
      if ((f & 0x8000) !== 0) {
        if (n % 3 === 0) return 0x00b48920;
        if (n % 3 === 1) return 0x00b48968;
        return 0x00b489c0;
      }
      return [0x00b488f0, 0x00b488c0, 0x00b48880, 0x00b48844][n % 5] || 0x00b48814;
    }
    if ((f & 0x10) !== 0) {
      if ((f & 0x4000) !== 0) {
        if ((f & 0x10000) !== 0) return 0x00b487dc;
        if ((f & 0x20000) !== 0) return 0x00b48790;
        return 0x00b48760;
      }
      if ((f & 0x8000) !== 0) {
        if ((f & 0x10000) !== 0) return 0x00b48728;
        if ((f & 0x20000) !== 0) return 0x00b486d8;
        return 0x00b486ac;
      }
      if ((f & 0x10000) !== 0) return 0x00b48694;
      if ((f & 0x20000) !== 0) return 0x00b48664;
      if (n % 3 === 0) return 0x00b485ec;
      if (n % 3 === 1) return 0x00b485f8;
      return 0x00b48634;
    }
    if ((f & 0x20) !== 0) {
      if ((f & 0x4000) !== 0) {
        if ((f & 0x10000) !== 0) return 0x00b485a8;
        if ((f & 0x20000) !== 0) return 0x00b48560;
        return 0x00b48534;
      }
      if ((f & 0x8000) !== 0) {
        if ((f & 0x10000) !== 0) return 0x00b484f0;
        if ((f & 0x20000) !== 0) return 0x00b484b8;
        return 0x00b48490;
      }
      if ((f & 0x10000) !== 0) return 0x00b48468;
      if ((f & 0x20000) !== 0) return 0x00b4844c;
      return 0x00b48440;
    }
    if ((f & 0x40) !== 0) {
      if ((f & 0x2000) !== 0) return 0x00b48424;
      return 0x00b48414;
    }
    if ((f & 0x80) !== 0) {
      if ((f & 0x2000) !== 0) {
        if ((f & 0x20000) !== 0) return 0x00b483dc;
        return 0x00b483b4;
      }
      if ((f & 0x4000) !== 0) {
        if ((f & 0x20000) !== 0) {
          if (n % 2 === 0) return 0x00b48320;
          return 0x00b48368;
        }
        return 0x00b482ec;
      }
      if ((f & 0x20000) !== 0) return 0x00b482c0;
      if (n % 3 === 0) return 0x00b48238;
      if (n % 3 === 1) return 0x00b48254;
      return 0x00b48288;
    }
    if ((f & 0x100) !== 0) {
      if ((f & 0x2000) !== 0) {
        if ((f & 0x10000) !== 0) return 0x00b481f8;
        if ((f & 0x20000) !== 0) return 0x00b481a0;
        return 0x00b48184;
      }
      if ((f & 0x4000) !== 0) {
        if ((f & 0x10000) !== 0) return 0x00b48138;
        if ((f & 0x20000) !== 0) return 0x00b480d0;
        return 0x00b480a4;
      }
      if ((f & 0x8000) !== 0) {
        if ((f & 0x10000) !== 0) return 0x00b48068;
        if ((f & 0x20000) !== 0) return 0x00b48008;
        return 0x00b47fe8;
      }
      if ((f & 0x10000) !== 0) return 0x00b47fb4;
      if ((f & 0x20000) !== 0) return 0x00b47f68;
      return 0x00b47f54;
    }
    if ((f & 0x200) !== 0) {
      if ((f & 0x2000) !== 0) {
        if ((f & 0x40000) !== 0) {
          if ((f & 0x20000) !== 0) return 0x00b47ee8;
          return [0x00b47e90, 0x00b47e40, 0x00b47df8, 0x00b47db0][n % 5] || 0x00b47d84;
        }
        if ((f & 0x80000) !== 0) {
          if ((f & 0x20000) !== 0) return 0x00b47d28;
          return 0x00b47d00;
        }
        if ((f & 0x20000) !== 0) return 0x00b47ca8;
        return [0x00b47c58, 0x00b47c10, 0x00b47bc0, 0x00b47b78][n % 5] || 0x00b47b5c;
      }
      if ((f & 0x40000) !== 0) {
        if ((f & 0x20000) !== 0) return 0x00b47af0;
        return 0x00b47ad4;
      }
      if ((f & 0x80000) !== 0) {
        if ((f & 0x20000) !== 0) return 0x00b47a70;
        return 0x00b47a54;
      }
      if ((f & 0x20000) !== 0) return 0x00b47a08;
      return [0x00b479f4, 0x00b479c0, 0x00b4798c, 0x00b47958][n % 5] || 0x00b47924;
    }
    if ((f & 0x400) !== 0) {
      if ((f & 0x4000) !== 0) {
        if ((f & 0x40000) !== 0) {
          if ((f & 0x10000) !== 0) return 0x00b478d0;
          if ((f & 0x20000) !== 0) return 0x00b47850;
          return 0x00b4781c;
        }
        if ((f & 0x80000) !== 0) {
          if ((f & 0x10000) !== 0) return 0x00b477d0;
          if ((f & 0x20000) !== 0) return 0x00b47758;
          return 0x00b47728;
        }
        if ((f & 0x10000) !== 0) return 0x00b476e0;
        if ((f & 0x20000) !== 0) return 0x00b47680;
        return 0x00b47654;
      }
      if ((f & 0x8000) !== 0) {
        if ((f & 0x40000) !== 0) {
          if ((f & 0x10000) !== 0) return 0x00b47610;
          if ((f & 0x20000) !== 0) return 0x00b475a0;
          return 0x00b4757c;
        }
        if ((f & 0x10000) !== 0) return 0x00b47544;
        if ((f & 0x20000) !== 0) return 0x00b474e8;
        return 0x00b474cc;
      }
      if ((f & 0x40000) !== 0) {
        if ((f & 0x10000) !== 0) return 0x00b47494;
        if ((f & 0x20000) !== 0) return 0x00b47430;
        return 0x00b4741c;
      }
      if ((f & 0x80000) !== 0) {
        if ((f & 0x10000) !== 0) return 0x00b473e8;
        if ((f & 0x20000) !== 0) return 0x00b47388;
        return 0x00b47378;
      }
      if ((f & 0x10000) !== 0) return 0x00b47348;
      if ((f & 0x20000) !== 0) return 0x00b47300;
      return 0x00b472f4;
    }
    if ((f & 0x800) !== 0) {
      if ((f & 0x2000) !== 0) {
        if ((f & 0x20000) !== 0) return 0x00b47298;
        return 0x00b47274;
      }
      if ((f & 0x4000) !== 0) {
        if ((f & 0x20000) !== 0) return 0x00b47210;
        return 0x00b471e4;
      }
      if ((f & 0x8000) !== 0) {
        if ((f & 0x20000) !== 0) return 0x00b47180;
        return 0x00b47160;
      }
      if ((f & 0x20000) !== 0) return 0x00b47118;
      return 0x00b47104;
    }
    if ((f & 0x1000) !== 0) {
      if ((f & 0x20000) !== 0) return 0x00b470e8;
      return 0x00b470dc;
    }
    if ((f & 0x100000) !== 0) {
      if ((f & 0x2000) !== 0) return 0x00b470bc;
      if ((f & 0x4000) !== 0) return 0x00b47094;
      if ((f & 0x8000) !== 0) return 0x00b47068;
      return 0x00b47058;
    }
    if ((f & 0x2000) !== 0) {
      if ((f & 0x40000) !== 0) {
        if ((f & 0x10000) !== 0) return 0x00b47018;
        if ((f & 0x20000) !== 0) return 0x00b46fb0;
        return 0x00b46f8c;
      }
      if ((f & 0x80000) !== 0) {
        if ((f & 0x10000) !== 0) return 0x00b46f4c;
        if ((f & 0x20000) !== 0) return 0x00b46ef8;
        return 0x00b46ed8;
      }
      if ((f & 0x10000) !== 0) return 0x00b46ea0;
      if ((f & 0x20000) !== 0) return 0x00b46e50;
      return 0x00b46e38;
    }
    if ((f & 0x4000) !== 0) {
      if ((f & 0x40000) !== 0) {
        if ((f & 0x10000) !== 0) return 0x00b46de8;
        if ((f & 0x20000) !== 0) return 0x00b46d68;
        return 0x00b46d3c;
      }
      if ((f & 0x80000) !== 0) {
        if ((f & 0x10000) !== 0) return 0x00b46cf0;
        if ((f & 0x20000) !== 0) return 0x00b46c78;
        return 0x00b46c50;
      }
      if ((f & 0x10000) !== 0) return 0x00b46c08;
      if ((f & 0x20000) !== 0) return 0x00b46ba8;
      return 0x00b46b84;
    }
    if ((f & 0x8000) !== 0) {
      if ((f & 0x40000) !== 0) {
        if ((f & 0x10000) !== 0) return 0x00b46b44;
        if ((f & 0x20000) !== 0) return 0x00b46ad8;
        return 0x00b46ac4;
      }
      if ((f & 0x10000) !== 0) return 0x00b46a98;
      if ((f & 0x20000) !== 0) return 0x00b46a40;
      return 0x00b46ac4;
    }
    if ((f & 0x40000) !== 0) {
      if ((f & 0x10000) !== 0) return 0x00b46a14;
      if ((f & 0x20000) !== 0) return 0x00b469b0;
      return 0x00b4699c;
    }
    if ((f & 0x80000) !== 0) {
      if ((f & 0x10000) !== 0) return 0x00b4696c;
      if ((f & 0x20000) !== 0) return 0x00b46910;
      return 0x00b46900;
    }
    if ((f & 0x10000) !== 0) return 0x00b468d4;
    if ((f & 0x20000) !== 0) return 0x00b46890;
    return 0x00b46884;
  }

  const api = { PORTS: {}, SPEC: {}, HIT: new Set(), beforeHead, afterHead, before, after, result, resultMan, resultWhy, resultHead, goneHead, goneWords, matchFirst, matchThen, matchHead, promoted, promotedHead, goal };
  if (node) module.exports = api;
  else root.CMGameDayTxp = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
