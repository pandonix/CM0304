// W1-A: the whole-game memory's allocator (src/game/game-mem.js) against
// the Unicorn oracle's stand-in allocator (tools/game-oracle/gamevm.py).
//
// The replay test reads copy/game-oracle/w1a/alloc-<save>.cmgs (every
// allocation, free and realloc of the start-up and the load of the save,
// written by tools/game-oracle/w1a_export.py from heapmap/sites-base.pkl)
// and copy/game-oracle/w1a/loaded-<save>.cmgs; skipped when absent.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { GameMem, capacity, peSections, exePath, HEAP_BASE, DATA_LO, DATA_HI } = require('../game/game-mem.js');
const GS = require('../game/game-state.js');
const { Mem } = require('../core/mem.js');

const SAVE = process.env.GAME_SAVE || '222';
const W1A = path.join(__dirname, '..', '..', 'copy', 'game-oracle', 'w1a');
const ALLOC = path.join(W1A, `alloc-${SAVE}.cmgs`);
const LOADED = path.join(W1A, `loaded-${SAVE}.cmgs`);

test('capacity: 16-byte steps up to 4 KB, powers of two above', () => {
  const cases = [[0, 16], [1, 16], [16, 16], [17, 32], [4095, 4096], [4096, 4096], [4097, 8192], [8192, 8192],
    [8193, 16384], [32772, 65536], [0x100000, 0x100000], [0x100001, 0x200000]];
  for (const [n, c] of cases) assert.strictEqual(capacity(n), c, `capacity(${n})`);
});

test('alloc reuses the last freed block of its capacity and clears it', () => {
  const m = new GameMem({ heapBytes: 1 << 16 });
  const a = m.alloc(20), b = m.alloc(30), c = m.alloc(5000);
  assert.deepStrictEqual([a, b, c], [HEAP_BASE, HEAP_BASE + 32, HEAP_BASE + 64]);
  m.fill(a, 32, 0xaa);
  m.fill(b, 32, 0xbb);
  m.free(a);
  m.free(b);
  assert.strictEqual(m.alloc(17), b, 'last freed first');
  assert.strictEqual(m.u8(b + 31), 0, 'whole capacity cleared');
  assert.strictEqual(m.alloc(32), a);
  assert.strictEqual(m.alloc(1), HEAP_BASE + 64 + 8192, 'fresh memory at brk');
  assert.strictEqual(m.arena.live, 32 + 32 + 8192 + 16);
  assert.throws(() => m.free(HEAP_BASE + 8), /not allocated/);
});

test('realloc: same capacity in place, last block grows in place, else move', () => {
  const m = new GameMem({ heapBytes: 1 << 16 });
  const a = m.alloc(20);
  m.fill(a, 20, 7);
  assert.strictEqual(m.realloc(a, 30), a, 'same capacity');
  assert.strictEqual(m.sizes.get(a), 30);
  assert.strictEqual(m.realloc(a, 100), a, 'last block grows in place');
  assert.strictEqual(m.brk, a + 112);
  const b = m.alloc(10);
  const c = m.realloc(a, 300);
  assert.strictEqual(c, b + 16, 'moved to fresh memory');
  assert.strictEqual(m.u8(c + 19), 7, 'contents copied');
  assert.deepStrictEqual(m.arena.free.get(112), [a], 'old block freed');
  assert.strictEqual(m.realloc(0, 8), c + 304, 'realloc(0, n) allocates (no free block of capacity 16)');
  assert.strictEqual(m.realloc(c, 0), 0, 'realloc(p, 0) frees');
  assert.deepStrictEqual(m.arena.free.get(304), [c]);
});

test('the heap grows past its first buffer without moving addresses', () => {
  const m = new GameMem({ heapBytes: 1 << 16 });
  const a = m.alloc(16);
  m.w32(a, 0x12345678);
  const big = m.alloc(1 << 20);
  assert.strictEqual(big, a + 16);
  m.w32(big + (1 << 20) - 4, 0xdeadbeef);
  assert.strictEqual(m.u32(a), 0x12345678);
  assert.strictEqual(m.u32(big + (1 << 20) - 4), 0xdeadbeef);
  const v = Object.create(m);
  assert.strictEqual(v.alloc(4), big + (1 << 20), 'a view allocates from the same heap');
  assert.strictEqual(m.brk, big + (1 << 20) + 16);
});

test('the match engine\'s Mem keeps its bump allocator', () => {
  const m = new Mem(0x10000000, 4096);
  const a = m.malloc(20);
  m.free(a);
  assert.strictEqual(m.malloc(20), a + 32);
});

const haveExe = fs.existsSync(exePath());
test('.data is mapped from the user\'s exe', { skip: !haveExe && 'no copy/CM0304-MC/cm0304.exe' }, () => {
  const m = new GameMem({ heapBytes: 1 << 16 });
  m.mapData();
  assert.strictEqual(m.data.length, DATA_HI - DATA_LO);
  const exe = new Uint8Array(fs.readFileSync(exePath()));
  const sec = peSections(exe).find(s => s.name === '.data');
  assert.strictEqual(sec.va, DATA_LO);
  assert.deepStrictEqual(m.read(DATA_LO, 64), sec.bytes.slice(0, 64));
  // .bss beyond the raw bytes is zero
  assert.strictEqual(m.u32(DATA_HI - 4), 0);
  const r = m.mapRdata(exe);
  assert.strictEqual(r.base, 0x00ab5000);
});

const haveReplay = fs.existsSync(ALLOC) && fs.existsSync(LOADED);
test('the allocator replays the oracle\'s start-up and load at the same addresses',
  { skip: !haveReplay && 'no copy/game-oracle/w1a (tools/game-oracle/w1a_export.py)' }, () => {
    const rec = GS.decode(new Uint8Array(fs.readFileSync(ALLOC)));
    const [off, n] = rec.header.events;
    const v = new DataView(rec.payload.buffer, rec.payload.byteOffset + off, n * 16);
    const m = new GameMem({ heapBytes: 64 << 20 });
    let allocs = 0, frees = 0, reallocs = 0;
    for (let i = 0; i < n; i++) {
      const k = v.getUint32(16 * i, true), x = v.getUint32(16 * i + 4, true);
      const y = v.getUint32(16 * i + 8, true), z = v.getUint32(16 * i + 12, true);
      if (k === 0) {
        const a = m.alloc(y);
        if (a !== x) assert.fail(`event ${i}: alloc(${y}) gave 0x${a.toString(16)}, the oracle 0x${x.toString(16)}`);
        allocs++;
      } else if (k === 1) {
        m.free(x);
        frees++;
      } else {
        const q = m.realloc(x, z);
        if (q !== y) assert.fail(`event ${i}: realloc(0x${x.toString(16)}, ${z}) gave 0x${q.toString(16)}, the oracle 0x${y.toString(16)}`);
        reallocs++;
      }
    }
    assert.ok(n > 200000, `${n} events`);
    const st = GS.readState(LOADED);
    assert.strictEqual(m.brk, st.brk, 'heap end');
    assert.strictEqual(m.sizes.size, st.sizes.size, 'live blocks');
    for (const [a, s] of st.sizes) if (m.sizes.get(a) !== s) assert.fail(`block 0x${a.toString(16)}`);
    const fl = mp => JSON.stringify([...mp].filter(([, l]) => l.length).sort((p, q) => p[0] - q[0]));
    assert.strictEqual(fl(m.arena.free), fl(st.free), 'free lists, in order');
    assert.strictEqual(m.arena.live, st.live, 'live capacity bytes');
    console.log(`# replayed ${allocs} allocs, ${frees} frees, ${reallocs} reallocs; brk 0x${m.brk.toString(16)}`);
  });

test('reverse check: an allocator that reuses first-freed-first is caught by the replay',
  { skip: !haveReplay && 'no copy/game-oracle/w1a' }, () => {
    const rec = GS.decode(new Uint8Array(fs.readFileSync(ALLOC)));
    const [off, n] = rec.header.events;
    const v = new DataView(rec.payload.buffer, rec.payload.byteOffset + off, n * 16);
    const m = new GameMem({ heapBytes: 64 << 20 });
    const orig = m.alloc.bind(m);
    m.alloc = function (size) {          // FIFO instead of LIFO
      const fl = this.arena.free.get(capacity(size));
      if (fl && fl.length > 1) fl.unshift(fl.pop());
      return orig(size);
    };
    let first = -1;
    for (let i = 0; i < n && first < 0; i++) {
      const k = v.getUint32(16 * i, true), x = v.getUint32(16 * i + 4, true);
      const y = v.getUint32(16 * i + 8, true), z = v.getUint32(16 * i + 12, true);
      if (k === 0) { if (m.alloc(y) !== x) first = i; } else if (k === 1) m.free(x);
      else if (m.realloc(x, z) !== y) first = i;
    }
    assert.ok(first >= 0, 'the planted allocator change is reported');
  });

test('browser globals: the game modules load without require (CMMem, CMGameMem, CMGameState, CMGameCmp, CMGameEnv)', () => {
  const vm = require('vm');
  const ctx = vm.createContext({ TextDecoder, TextEncoder, Uint8Array, DataView, Map, Set, Math, JSON, Date, RegExp });
  for (const f of ['core/mem.js', 'game/game-mem.js', 'game/game-state.js', 'game/game-cmp.js', 'game/game-env.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx, { filename: f });
  }
  const r = vm.runInContext(`(() => {
    const m = new CMGameMem.GameMem({ heapBytes: 1 << 16 });
    const env = new CMGameEnv.GameEnv(m, new CMGameEnv.VFS({ read: () => null, isDir: () => false, list: () => [] }));
    const t = env.localtime((() => { const p = m.alloc(4); env.time(p); return p; })());
    const st = CMGameState.stateOf(m, env);
    return [m.sizes.get(t), CMGameCmp.compare(st, m).equal];
  })()`, ctx);
  assert.strictEqual(JSON.stringify(r), JSON.stringify([0x24, true]));
});
