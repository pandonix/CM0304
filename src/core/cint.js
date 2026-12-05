// C integer semantics of the original MSVC 7.1 x86 build.
//
// Every ported function does its arithmetic through these helpers so that
// 32-bit wraparound, truncating division and the two kinds of right shift
// behave exactly as in cm0304.exe. JS numbers are doubles: a sum or product
// of two int32 values must be wrapped explicitly.
(function (root) {
  'use strict';

  const i32 = x => x | 0;
  const u32 = x => x >>> 0;
  const i16 = x => (x << 16) >> 16;
  const u16 = x => x & 0xffff;
  const i8 = x => (x << 24) >> 24;
  const u8 = x => x & 0xff;

  const add = (a, b) => (a + b) | 0;
  const sub = (a, b) => (a - b) | 0;
  const mul = Math.imul;

  // idiv: quotient truncated towards zero. Division by zero is a hardware
  // fault in the original, so it throws here as well.
  function div(a, b) {
    a |= 0; b |= 0;
    if (b === 0) throw new RangeError('integer division by zero');
    if (a === -0x80000000 && b === -1) throw new RangeError('integer division overflow');
    return (a / b) | 0;
  }
  function rem(a, b) {
    a |= 0; b |= 0;
    if (b === 0) throw new RangeError('integer division by zero');
    if (b === -1) return 0;
    return (a % b) | 0;
  }
  // Unsigned 32-bit division and remainder (div / mod on uint operands).
  function udiv(a, b) {
    a >>>= 0; b >>>= 0;
    if (b === 0) throw new RangeError('integer division by zero');
    return Math.floor(a / b) >>> 0;
  }
  function urem(a, b) {
    a >>>= 0; b >>>= 0;
    if (b === 0) throw new RangeError('integer division by zero');
    return (a % b) >>> 0;
  }

  const sar = (a, n) => (a | 0) >> (n & 31);   // arithmetic right shift
  const shr = (a, n) => (a >>> (n & 31)) | 0;  // logical right shift, result as int32
  const shl = (a, n) => (a << (n & 31)) | 0;

  // Unsigned comparison a < b on 32-bit values.
  const ult = (a, b) => (a >>> 0) < (b >>> 0);

  // High 32 bits (signed) of the 64-bit product a * b, a and b int32 or uint32
  // given as exact integers below 2^32 in magnitude. Exact without BigInt:
  // split a into 16-bit halves so every partial product stays below 2^53.
  function mulHigh(a, b) {
    const neg = (a < 0) !== (b < 0) && a !== 0 && b !== 0;
    const x = Math.abs(a), y = Math.abs(b);
    const xh = Math.floor(x / 65536), xl = x - xh * 65536;
    const ph = xh * y;                     // < 2^49
    const pl = xl * y;                     // < 2^48
    // x*y = ph*2^16 + pl ; want floor or ceil of (x*y)/2^32 depending on sign
    const qh = Math.floor(ph / 65536), rh = ph - qh * 65536;
    const low = rh * 65536 + pl;           // < 2^49, exact
    const ql = Math.floor(low / 4294967296), rl = low - ql * 4294967296;
    let hi = qh + ql;                      // floor(|a*b| / 2^32)
    if (neg) hi = rl === 0 ? -hi : -hi - 1;  // floor of the negative quotient
    return hi | 0;
  }

  // 64-bit signed division of a (int32, sign-extended) by b, truncated.
  // Used where the original divides through __alldiv / a longlong cast.
  const div64 = (a, b) => div(a, b);

  const api = { i32, u32, i16, u16, i8, u8, add, sub, mul, div, rem, udiv, urem, sar, shr, shl, ult, mulHigh, div64 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CInt = api;
})(this);
