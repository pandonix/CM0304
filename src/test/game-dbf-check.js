// W1-F: replaying the targeted cases of tools/game-oracle/w1f_cases.py (a
// copy of src/test/game-db-check.js for leg F: its fixtures directory and spec)
// against the ports (used by src/test/game-dbf.test.js and
// tools/game-oracle/w1f_mutate.js). A case: the state at a recorded call's
// entry in a W1-F trace, with changes (mods); the original's change from
// there. The port runs from the changed state and must leave the same
// state (src/test/game-trace.js diffState) and return value.
'use strict';
const path = require('path');
const T = require('./game-trace.js');
const GS = require('../game/game-state.js');
const { spec } = require('./game-dbf-spec.js');
const W1F = path.join(__dirname, '..', '..', 'copy', 'game-oracle', 'w1f');

function stateAt(file, upto) {
  const st = GS.emptyState();
  let k = 0;
  for (const rec of T.records(file)) {
    T.apply(st, rec);
    if (k++ === upto) return st;
  }
  throw new Error('no record ' + upto);
}
function cloneState(st) {
  const regions = {};
  for (const [r, g] of Object.entries(st.regions)) regions[r] = Object.assign({}, g, { buf: g.buf.slice() });
  return Object.assign({}, st, {
    regions, sizes: new Map(st.sizes), free: new Map([...st.free].map(([k, v]) => [k, v.slice()])),
    files: new Map([...st.files].map(([k, o]) => [k, Object.assign({}, o)])),
    finds: new Map([...st.finds].map(([k, v]) => [k, v.map(x => x.slice())])),
    vfs: { overlay: new Map(st.vfs.overlay), deleted: new Set(st.vfs.deleted), dirs: new Set(st.vfs.dirs) },
  });
}
function peek32(st, addr) {
  for (const g of Object.values(st.regions)) {
    if (addr >= g.lo && addr + 4 <= g.lo + g.len) {
      const o = addr - g.lo;
      return (g.buf[o] | g.buf[o + 1] << 8 | g.buf[o + 2] << 16 | g.buf[o + 3] << 24) >>> 0;
    }
  }
  throw new Error('address outside the state: 0x' + addr.toString(16));
}
// the stream a case's changes refer to (w1e_cases.py stream_of)
const THISCALL_STREAM = new Set([0x009741b0, 0x009741e0, 0x009742a0, 0x00974250, 0x009742f0]);
const streamOf = (f, e) => (THISCALL_STREAM.has(f) ? e.ecx : e.w[1]);
function poke(st, addr, bytes) {
  for (const g of Object.values(st.regions)) {
    if (addr >= g.lo && addr + bytes.length <= g.lo + g.len) { g.buf.set(bytes, addr - g.lo); return; }
  }
  throw new Error('address outside the state: 0x' + addr.toString(16));
}
// run every case of a .cases file; {ok, calls, bad}
function checkCases(file, register, opts = {}) {
  const bases = new Map();
  const out = { calls: 0, ok: 0, bad: [] };
  let n = 0;
  for (const rec of T.records(file)) {
    const e = rec.header.meta;
    const key = e.base + '#' + e.rec;
    if (!bases.has(key)) bases.set(key, stateAt(path.join(W1F, e.base + '.trace'), e.rec));
    const st = cloneState(bases.get(key));
    for (const [kind, a, hex] of e.mods) {
      if (kind === 'mem') poke(st, a, Buffer.from(hex, 'hex'));
      else if (kind === 'eof') {
        const fa = peek32(st, streamOf(parseInt(e.f, 16), e) + 0xc);
        const fo = st.files.get(fa);
        fo.pos = fo.data.length;
      } else if (kind === 'fcut') {               // W1-E2: the file ends a bytes after its position
        const fa = peek32(st, streamOf(parseInt(e.f, 16), e) + 0xc);
        const fo = st.files.get(fa);
        fo.data = fo.data.subarray(0, fo.pos + a);
      }
    }
    const f = parseInt(e.f, 16);
    const sg = st.regions.stack, so = e.esp - sg.lo;
    const w = Array.from({ length: 24 }, (_, i) => (sg.buf[so + 4 * i] | sg.buf[so + 4 * i + 1] << 8 |
      sg.buf[so + 4 * i + 2] << 16 | sg.buf[so + 4 * i + 3] << 24) >>> 0);
    const sp = spec[f];
    const R = T.runtimeAt(st, e.esp, undefined, sp.keepDead);
    register(R);
    let eax, why = [];
    try { eax = R.call(f, ...sp.args({ ecx: e.ecx, w, esp: e.esp })); } catch (x) { why.push(String(x.message || x)); }
    T.apply(st, rec);
    if (!why.length) {
      why = T.diffState(R, st, e.esp + 4 + sp.argBytes);
      if (sp.ret && ((eax ^ e.eax) & { u8: 0xff, u16: 0xffff, u32: 0xffffffff }[sp.ret])) why.push(`eax ${eax} != ${e.eax}`);
    }
    out.calls++;
    if (why.length && opts.ignore && opts.ignore(path.basename(file), n, why)) why = [];
    if (why.length) { if (out.bad.length < (opts.maxBad || 4)) out.bad.push({ case: n, mods: JSON.stringify(e.mods).slice(0, 120), why }); } else out.ok++;
    n++;
    if (why.length && opts.stop) break;
  }
  return out;
}

// Known gaps: the table load with its check flag set (argument 4 = 1,
// case 1 of each instance's set) deletes the old records through the
// record classes' deleting destructors, owned by other legs and not run in
// save 222 (not ported yet). Exactly these cases may stop there, and only
// with that error (the test and tools/game-oracle/w1f_mutate.js pass this
// as opts.ignore).
const GAPS = { '00743220.cases': [1, 0x004b44f0], '00743620.cases': [1, 0x00401890],
  '00744a20.cases': [1, 0x0075ea40], '00745e40.cases': [1, 0x00793600] };
const notPorted = a => '0x' + a.toString(16).padStart(8, '0') + ' not ported';
const knownGap = (f, n, why) => !!GAPS[f] && GAPS[f][0] === n && why.length === 1 && why[0] === notPorted(GAPS[f][1]);

module.exports = { checkCases, stateAt, cloneState, poke, GAPS, knownGap };
