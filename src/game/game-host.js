// The whole game on one runtime, without the test and tool files: every
// module's ports registered as the replays register them (tools/game-oracle/
// w1s_steps.js regAll, checked by src/test/game-host.test.js), a saved state
// loaded, a state taken out again.
//
// Runs under Node and in a page or a worker whose modules are wrapped by
// src/build.py (CMEngineModules, `require` by path). There the exe's bytes
// must be given first: CMGameMem.useExe; open() takes them too.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  if (!node) throw new Error('game-host.js needs the modules by `require` (src/build.py)');
  const GM = require('./game-mem.js');
  const GE = require('./game-env.js');
  const GS = require('./game-state.js');
  const { Runtime } = require('./game-rt.js');
  const Link = require('./game-db-link.js');
  const Client = require('./game-client.js');

  const game = name => require('./game-' + name + '.js');
  // every module with ports, in the order of their files
  const MODULES = [
    'cm4', 'day-ai1', 'day-ask', 'day-cde', 'day-cdue', 'day-cdy', 'day-clb', 'day-con', 'day-cr', 'day-ctr', 'day-cwg', 'day-d22',
    'day-db', 'day-fin', 'day-fx', 'day-h1', 'day-hnp', 'day-hum', 'day-msg', 'day-use', 'day-txt', 'day-txp', 'day-tx2', 'day-item', 'day-lin', 'day-lp', 'day-m22', 'day-ma', 'day-mb', 'day-md1',
    'day-md2', 'day-md3', 'day-mdx', 'day-med', 'day-mor', 'day-mov', 'day-news', 'day-prw', 'day-qkm', 'day-r4', 'day-s07', 'day-s08',
    'day-s09', 'day-s10', 'day-s11', 'day-sco', 'day-se2', 'day-se3', 'day-sea', 'day-shl', 'day-shn', 'day-sld', 'day-slr', 'day-slt',
    'day-slv', 'day-sm1', 'day-sm2', 'day-src', 'day-szn', 'day-szn2', 'day-tof', 'day-tr2', 'day-tre', 'day-trn', 'day-val', 'day-wa1',
    'day-wa2', 'day-wa3', 'day-wa4', 'day-wag', 'day-wg', 'day-wg2', 'day-yr1', 'day-yr2', 'db-clear', 'db-club', 'db-crt', 'db-geo',
    'db-head', 'db-lang', 'db-main', 'db-managers', 'db-mgrs2', 'db-names', 'db-people', 'db-pool', 'db-small-mgrs', 'db-small',
    'db-table', 'db-team', 'events-cfg', 'files', 'folders', 'load-body', 'load', 'matchday-b3', 'matchday-b4a', 'matchday-b4b',
    'matchday-b5', 'matchday-b6', 'matchday-b7', 'matchday', 'new-br', 'new-n1', 'new-n10', 'new-n11', 'new-n12', 'new-n2', 'new-n3',
    'new-n4', 'new-n5', 'new-n6', 'new-n7', 'new-n8', 'new-n9', 'rules-base', 'rules-comps', 'rules-files', 'rules-groups',
    'rules-nations', 'rules-settings', 'rules-transfer', 'stream', 'text', 'util',
  ];
  const DELETE = 0x009740b0, READ_U32 = 0x009742a0, PAGE_INIT = 0x009be450, COPY_TEXT = 0x0097a3d0;
  const u32 = v => v >>> 0;
  // two short functions no module has: a u32 read from a stream (its bytes
  // turned round unless the order is 1); a pool's page, its slots linked in
  // front of the old list
  const SMALL = {
    [READ_U32]: (R, s, p) => {
      const m = R.m, ok = R.vcall(s, 0x18, p, 4) & 0xff;
      if (m.u32(u32(s + 4)) !== 1) {
        const v = m.u32(p);
        m.w32(p, u32(((v & 0xff) << 24) | ((v & 0xff00) << 8) | ((v >>> 8) & 0xff00) | (v >>> 24)));
      }
      return ok;
    },
    [PAGE_INIT]: (R, pool, page) => {
      const m = R.m, old = m.u32(u32(pool + 0x18));
      let link = u32(pool + 0x18);
      for (let i = 0; i < m.i32(u32(pool + 0x10)); i++) {
        const s = u32(Math.imul(m.u32(u32(pool + 0x14)), i) + page);
        m.w32(link, s);
        link = s;
      }
      m.w32(link, old);
      m.w32(u32(pool + 0x1c), u32(m.u32(u32(pool + 0x1c)) + m.u32(u32(pool + 0x10))));
    },
  };
  const done = M => Object.fromEntries(Object.entries(M.PORTS).filter(([a, f]) => typeof f === 'function' && !(M.SPEC && M.SPEC[a] && M.SPEC[a].pending)));

  // the later of two modules with the same function wins, in this order
  function register(R) {
    const put = M => R.register(done(M)), base = game('rules-base'), load = game('load');
    put(game('folders'));
    put(load);
    Link.register(R, Object.assign({}, done(base), done(game('rules-settings')), done(game('rules-transfer')), done(game('rules-nations')),
      game('db-names').PORTS, game('folders').PORTS, { [DELETE]: load.PORTS[DELETE] }, game('events-cfg').PORTS));
    for (const [a, f] of Object.entries(SMALL)) if (!R.ports.has(Number(a))) R.ports.set(Number(a), f);
    for (const n of ['rules-groups', 'rules-comps', 'rules-files', 'db-managers', 'db-small-mgrs', 'db-mgrs2']) put(game(n));
    R.register({ 0x00404230: base.PORTS[0x00404230] });
    for (const n of MODULES) for (const [a, f] of Object.entries(done(game(n)))) if (!R.ports.has(Number(a))) R.ports.set(Number(a), f);
    return R;
  }

  // .rdata of the exe with its import table filled: a slot of its own for
  // every imported function, as the recordings have it
  function rdataOf(exe) {
    const b = GM.peSections(exe).find(s => s.va === GM.RDATA_LO).bytes.slice();
    const d = new DataView(exe.buffer, exe.byteOffset, exe.byteLength), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const head = d.getUint32(0x3c, true) + 24, at = rva => rva + d.getUint32(head + 28, true) - GM.RDATA_LO;
    let slot = 0x0f000000;
    for (let q = at(d.getUint32(head + 104, true)); v.getUint32(q + 12, true) !== 0; q += 20) {
      const table = v.getUint32(q + 16, true), names = v.getUint32(q, true) || table;
      for (let i = 0; v.getUint32(at(names) + 4 * i, true) !== 0; i++, slot += 16) v.setUint32(at(table) + 4 * i, slot, true);
    }
    return b;
  }

  // a state (game-state.js) between two passes made to run. opt: top (the
  // main loop's stack slot), game (the GAME object), exe (its bytes), files (the game folder: the VFS's base)
  function open(st, opt) {
    const top = u32(opt.top), heap = st.regions.heap;
    const m = new GM.GameMem({ heapBytes: heap.len + (opt.room || 8 << 20) });
    m.heap.bytes.set(heap.buf.subarray(0, heap.len));
    m.arena.brk = st.brk;
    m.arena.sizes = new Map(st.sizes);
    m.arena.free = new Map([...st.free].map(([k, v]) => [k, v.slice()]));
    m.arena.live = st.live;
    m.arena.peak = st.brk - GM.HEAP_BASE;
    m.mapData(st.regions.data.buf.slice(0, st.regions.data.len));
    const g = st.regions.stack, lo = Math.max(g.lo, top - 0x40000) - g.lo;
    m.addSegment(g.lo + lo, g.buf.slice(lo, g.len));
    m.addSegment(GM.RDATA_LO, rdataOf(opt.exe));
    const teb = st.regions.teb;
    if (teb && teb.len) m.addSegment(teb.lo, teb.buf.slice(0, teb.len));
    const env = new GE.GameEnv(m, new GE.VFS(opt.files));
    env.tick = st.tick; env.rand = st.rand; env.tm = st.tm; env.nextFind = st.nextFind;
    env.files = new Map([...st.files].map(([k, o]) => [k, Object.assign({}, o, { data: o.data.slice() })]));
    env.finds = new Map([...st.finds].map(([k, v]) => [k, v.map(x => x.slice())]));
    env.vfs.overlay = new Map(st.vfs.overlay);
    env.vfs.deleted = new Set(st.vfs.deleted);
    env.vfs.dirs = new Set(st.vfs.dirs);
    const R = register(new Runtime(m, env, top));
    return Client.open(R, { game: opt.game });
  }
  const state = (g, base) => GS.stateOf(g.R.m, g.R.env, base);

  module.exports = { MODULES, register, open, state };
})(typeof globalThis !== 'undefined' ? globalThis : this);
