// P3-H: the STRING allocation side (constructor, text nodes, text pools)
// -> JS port. Keys are 4.1.5 addresses; the 4.1.0 function in the same
// place of the 4.1.0 STRING (8-bit text) follows in the comment.
'use strict';
const SA = require('../core/string-alloc.js');

const PORTS = {
  '0097cd70': (m, ecx, [text]) => SA.construct(m, ecx, text),  // 4.1.0 0096f310
  '0097abc0': (m, ecx) => SA.initEmpty(m, ecx),  // 4.1.0 0096d8a0
  '0097cbb0': (m, ecx, [text]) => { SA.setText(m, ecx, text); },  // 4.1.0 0096f1d0
  '0097ab00': (m, ecx, [src]) => SA.assign(m, ecx, src),  // 4.1.0 0096d800
  '0097b4b0': (m, ecx, [src, len]) => SA.setChars(m, ecx, src, len),  // 4.1.0 0096df40
  '004b1710': (m, ecx, [n]) => SA.writable(m, ecx, n),  // 4.1.0 004b1230
  '00480da0': (m) => SA.newNode(m),  // 4.1.0 00480bc0
  '009be490': (m, ecx) => SA.takeNode(m, ecx),  // 4.1.0 009afbe0
  '009be450': (m, ecx, [blk]) => { SA.threadBlock(m, ecx, blk); },  // 4.1.0 009afba0
  '0071d320': (m, ecx, [blk]) => SA.addNodeBlock(m, ecx, blk),  // 4.1.0 00717cb0
  '00480ac0': (m, ecx) => SA.nodePoolNew(m, ecx),  // 4.1.0 004808e0
  '009be430': (m, ecx, [per, size]) => { SA.nodePoolInit(m, ecx, per, size); },  // 4.1.0 (in 004808e0's callee)
  '00401050': (m, ecx, [p, n]) => SA.reallocOr(m, p, n),  // 4.1.0 00401060
  '0047aff0': (m, ecx, [src, count, size]) => SA.initNode(m, ecx, src, count, size),  // 4.1.0 0047abf0
  '0047b040': (m, ecx, [to, size]) => { SA.moveNode(m, ecx, to, size); },  // 4.1.0 0047ac40
  '009797b0': (m, ecx, [dst, src, n]) => { SA.widen(m, dst, src, n); },  // new in 4.1.5
  '0047a710': (m, ecx, [dst, src, n]) => { SA.copyUnits(m, dst, src, n); },  // 4.1.0 0047ab00 (bytes)
  '009c5710': (m, ecx) => SA.poolBase(m, ecx),  // 4.1.0 009b6d50
  '009c6220': (m, ecx, [next, units]) => SA.newBlock(m, ecx, next, units),  // 4.1.0 009b7130
  // pool methods, called directly
  '009c6560': (m, ecx, a) => SA.ALLOC[0x009c6560](m, ecx, ...a),  // 4.1.0 009b74b0
  '009c5f40': (m, ecx, a) => SA.ALLOC[0x009c5f40](m, ecx, ...a),  // 4.1.0 009b6de0
  '009c6410': (m, ecx, a) => SA.ALLOC[0x009c6410](m, ecx, ...a),  // 4.1.0 009b7340
  '009c63a0': (m, ecx, a) => SA.ALLOC[0x009c63a0](m, ecx, ...a),  // 4.1.0 009b72b0
  '009c5440': (m, ecx, [n]) => { SA.link(m, ecx, n); },  // 4.1.0 009b6bc0
  '009c68a0': (m, ecx, a) => SA.ALLOC[0x009c68a0](m, ecx, ...a),  // 4.1.0 009b7600
  '009c5630': (m, ecx, [n]) => { SA.LINK[0x009c5630](m, ecx, n); },  // 4.1.0 009b6cf0
  '0097a6f0': (m, ecx, [src, len]) => SA.intern(m, ecx, src, len),  // 4.1.0 0096d400
  '00979f90': (m, ecx, [n]) => SA.arena(m, ecx, n),  // 4.1.0 0096cd30
  '009c6530': (m, ecx, [n]) => { SA.KEEP[0x009c6530](m, ecx, n); },  // 4.1.0 009b7480
  '00874dc0': () => {},  // 4.1.0 005ab410
  '009c58d0': () => {},  // 4.1.0 009b6ef0
  '009c68d0': (m, ecx) => { SA.TIDY[0x009c68d0](m, ecx); },  // 4.1.0 009b7630
  '009c60e0': (m, ecx) => { SA.TIDY[0x009c60e0](m, ecx); },  // 4.1.0 009b6ff0
  '009c6690': (m, ecx) => { SA.TIDY[0x009c6690](m, ecx); },  // 4.1.0 009b75c0
  '009c62b0': (m, ecx) => (SA.blockFull(m, ecx) ? 1 : 0),  // 4.1.0 009b71b0
  '009c6340': (m, ecx) => { SA.compact(m, ecx); },  // 4.1.0 009b7240
  '009c62c0': (m, ecx, [buf, size]) => { SA.blockGiveBack(m, ecx, buf, size); },  // 4.1.0 009b71c0
};

module.exports = { PORTS };
