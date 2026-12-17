// W1-G: replaying the targeted cases of tools/game-oracle/w1g_cases.py (a
// copy of src/test/game-dbf-check.js for leg G: its fixtures directory and
// spec; game-dbk-check.js reuses it for leg K through `forLeg`) against the
// ports (used by src/test/game-dbg.test.js and tools/game-oracle/w1g_mutate.js). A case: the state at a recorded call's
// entry in a W1-F trace, with changes (mods); the original's change from
// there. The port runs from the changed state and must leave the same
// state (src/test/game-trace.js diffState) and return value.
'use strict';
const path = require('path');
const T = require('./game-trace.js');
const GS = require('../game/game-state.js');
const G = require('./game-dbg-spec.js');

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
// (W1-K: 009747d0 and 009754e0, the text stream's character and line reads)
const THISCALL_STREAM = new Set([0x009741b0, 0x009741e0, 0x009742a0, 0x00974250, 0x009742f0, 0x009747d0, 0x009754e0]);
const streamOf = (f, e) => (THISCALL_STREAM.has(f) ? e.ecx : e.w[1]);
function poke(st, addr, bytes) {
  for (const g of Object.values(st.regions)) {
    if (addr >= g.lo && addr + bytes.length <= g.lo + g.len) { g.buf.set(bytes, addr - g.lo); return; }
  }
  throw new Error('address outside the state: 0x' + addr.toString(16));
}
// run every case of a .cases file; {ok, calls, bad}
function checkCasesIn(dir, spec, file, register, opts = {}) {
  const bases = new Map();
  const out = { calls: 0, ok: 0, bad: [] };
  let n = 0;
  for (const rec of T.records(file)) {
    const e = rec.header.meta;
    const key = e.base + '#' + e.rec;
    if (!bases.has(key)) bases.set(key, stateAt(path.join(dir, e.base + '.trace'), e.rec));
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
      } else if (kind === 'fput') {               // W1-K: bytes written into the file a bytes after its position
        const fa = peek32(st, streamOf(parseInt(e.f, 16), e) + 0xc);
        const fo = st.files.get(fa);
        const b = Buffer.from(hex, 'hex'), at = fo.pos + a;
        const d = Buffer.alloc(Math.max(fo.data.length, at + b.length));
        d.set(fo.data); d.set(b, at);
        fo.data = new Uint8Array(d);
      } else if (kind === 'vfile') {              // W1-K: a file's contents (a: its normalized path)
        st.vfs.overlay.set(a, new Uint8Array(Buffer.from(hex, 'hex')));
        st.vfs.deleted.delete(a);
      } else if (kind === 'vdel') {               // W1-K: a file deleted
        st.vfs.overlay.delete(a);
        st.vfs.deleted.add(a);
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
    if (why.length) { if (out.bad.length < 4) out.bad.push({ case: n, mods: JSON.stringify(e.mods).slice(0, 120), why }); } else out.ok++;
    n++;
    if (why.length && opts.stop) break;
  }
  return out;
}

const W1G = path.join(__dirname, '..', '..', 'copy', 'game-oracle', 'w1g');
const checkCases = (file, register, opts) => checkCasesIn(W1G, G.spec, file, register, opts);
// the same for another leg's fixtures directory and spec
const forLeg = (dir, spec) => (file, register, opts) => checkCasesIn(dir, spec, file, register, opts);

module.exports = { checkCases, forLeg, stateAt, cloneState, poke };
