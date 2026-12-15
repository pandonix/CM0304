// W1-A: the file system and the fixed outside inputs (src/game/game-env.js)
// against the Unicorn oracle's stand-ins (tools/game-oracle/gamevm.py):
// the constants are read from gamevm.py itself so the two cannot drift.
// The host-directory part reads the user's game folder in copy/CM0304-MC
// (not in git) and is skipped when absent.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const E = require('../game/game-env.js');
const { GameMem, HEAP_BASE } = require('../game/game-mem.js');

const ROOT = path.join(__dirname, '..', '..');
const GAMEVM = fs.readFileSync(path.join(ROOT, 'tools', 'game-oracle', 'gamevm.py'), 'utf8');
const GAME_DIR = path.join(ROOT, 'copy', 'CM0304-MC');

// a provider over a few in-memory files (no user data)
function memProvider(files) {
  const all = new Map(Object.entries(files));
  const dirs = new Set(['']);
  for (const k of all.keys()) { const p = k.split('\\'); for (let i = 1; i < p.length; i++) dirs.add(p.slice(0, i).join('\\')); }
  return {
    read: r => (all.has(r) ? all.get(r) : null),
    isDir: r => dirs.has(r),
    list: r => [...new Set([...all.keys(), ...dirs].filter(k => k !== r && (r === '' ? !k.includes('\\') : k.startsWith(r + '\\') && !k.slice(r.length + 1).includes('\\'))))]
      .sort().map(k => [k.slice(k.lastIndexOf('\\') + 1).toUpperCase(), dirs.has(k), all.has(k) ? all.get(k).length : 0]),
  };
}

test('fixed inputs equal the oracle\'s (read from gamevm.py)', () => {
  assert.strictEqual(E.FIXED_TIME, Number(/^FIXED_TIME = (\d+)/m.exec(GAMEVM)[1]));
  assert.strictEqual(E.TICK_START, Number(/self\.tick = (\d+)/.exec(GAMEVM)[1]));
  assert.strictEqual(E.TICK_STEP, Number(/mc\.tick \+= (\d+)/.exec(GAMEVM)[1]));
  assert.strictEqual(E.KEYBOARD_LAYOUT, Number(/'GetKeyboardLayout': \(1, lambda mc, t: (0x[0-9a-f]+)\)/.exec(GAMEVM)[1]));
  const ms = /'GlobalMemoryStatus': \(1, lambda mc, p: mc\.write\(p, struct\.pack\(\s*'<8I', ([^)]*)\)/.exec(GAMEVM)[1];
  const ev = s => s.split(',').map(x => x.trim()).map(x => (/<</.test(x) ? x.split('<<').map(Number).reduce((a, b) => a * 2 ** b) : Number(x)));
  assert.deepStrictEqual(E.MEMORY_STATUS, ev(ms));
  const si = /'GetSystemInfo': \(1, lambda mc, p: mc\.write\(p, struct\.pack\(\s*'<HHIIIIIIIHH', ([^)]*)\)/.exec(GAMEVM)[1];
  assert.deepStrictEqual(E.SYSTEM_INFO.map(x => x[1]), ev(si));
  assert.strictEqual(E.FILE_SIZE, Number(/f = mc\.alloc\((0x[0-9a-f]+)\)/.exec(GAMEVM)[1]));
  assert.strictEqual(E.TM_SIZE, Number(/mc\.tm_buf = mc\.alloc\((0x[0-9a-f]+)\)/.exec(GAMEVM)[1]));
});

test('time, localtime, ticks, rand, memory status, system info', () => {
  const m = new GameMem({ heapBytes: 1 << 16 });
  const env = new E.GameEnv(m, new E.VFS(memProvider({})));
  const p = m.alloc(4);
  assert.strictEqual(env.time(p), E.FIXED_TIME);
  assert.strictEqual(m.u32(p), E.FIXED_TIME);
  const tm = env.localtime(p);
  assert.strictEqual(m.sizes.get(tm), 0x24, 'first localtime allocates its buffer');
  assert.deepStrictEqual([0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => m.i32(tm + 4 * i)), [0, 0, 0, 1, 11, 103, 1, 334, 0]);
  assert.strictEqual(env.localtime(p), tm, 'and reuses it');
  assert.deepStrictEqual([env.getTickCount(), env.getTickCount()], [100016, 100032]);
  env.srand(1);
  assert.deepStrictEqual([env.rnd(), env.rnd(), env.rnd()], [41, 18467, 6334]);
  const ms = m.alloc(32);
  env.globalMemoryStatus(ms);
  assert.strictEqual(m.u32(ms + 12), 768 << 20);
  const si = m.alloc(36);
  env.getSystemInfo(si);
  assert.deepStrictEqual([m.u32(si + 4), m.u32(si + 20), m.u32(si + 24), m.u16(si + 32), m.u16(si + 34)], [4096, 1, 586, 15, 0x0209]);
});

test('files: FILE blocks from the heap, EOF flag, overlay writes, find', () => {
  const m = new GameMem({ heapBytes: 1 << 16 });
  const vfs = new E.VFS(memProvider({ 'data\\a.cfg': Uint8Array.of(1, 2, 3), 'data\\b.txt': Uint8Array.of(9) }));
  const env = new E.GameEnv(m, vfs);
  assert.strictEqual(env.fopen('C:\\CM0304\\data\\missing.cfg', 'rb'), 0);
  assert.strictEqual(m.brk, HEAP_BASE, 'no FILE for a missing file');
  const f = env.fopen('data/A.CFG', 'rb');
  assert.strictEqual(f, HEAP_BASE);
  assert.strictEqual(m.sizes.get(f), 0x20);
  const buf = m.alloc(8);
  assert.strictEqual(env.fread(buf, 1, 2, f), 2);
  assert.strictEqual(m.u32(f + 0xc) & 0x10, 0);
  assert.strictEqual(env.fread(buf + 2, 1, 4, f), 1);
  assert.strictEqual(m.u32(f + 0xc) & 0x10, 0x10, 'EOF in FILE._flag');
  assert.deepStrictEqual([...m.read(buf, 3)], [1, 2, 3]);
  env.fseek(f, 0, 0);
  assert.strictEqual(m.u32(f + 0xc) & 0x10, 0);
  assert.strictEqual(env.fgetc(f), 1);
  assert.strictEqual(env.fclose(f), 0);
  assert.deepStrictEqual(m.arena.free.get(0x20), [f], 'fclose frees the FILE');
  const w = env.fopen('c:\\cm0304\\temp\\out.dat', 'wb');
  assert.strictEqual(w, f, 'the freed FILE block is reused');
  assert.strictEqual(env.fputwc(0x4e2d, w), 0x4e2d);
  env.fclose(w);
  assert.deepStrictEqual([...vfs.read('temp\\out.dat')], [0x2d, 0x4e]);
  assert.strictEqual(env.stat('data\\a.cfg', buf + 0), 0);
  const fd = m.alloc(280);
  const h = env.findfirst('c:\\cm0304\\data\\*.cfg', fd);
  assert.strictEqual(h, 1);
  assert.strictEqual(String.fromCharCode(m.u8(fd + 20), m.u8(fd + 21), m.u8(fd + 22)), 'A.C');
  assert.strictEqual(env.findnext(h, fd), 0xffffffff);
  assert.strictEqual(env.findfirst('data\\*', fd), 2);
  assert.strictEqual(m.u8(fd + 20), 0x2e, '"." first for *');
  assert.strictEqual(E.norm('data\\..\\x/./Y'), 'c:\\cm0304\\x\\y');
  assert.strictEqual(E.norm('data\\..\\..\\x'), 'c:\\x', '.. stops at the drive (gamevm.VFS.norm)');
  assert.ok(E.fnmatch('comp_1.dat', 'comp_*.dat') && !E.fnmatch('comp_1.dat', 'comp_?.da'));
});

test('the user\'s game folder as the base (case-insensitive)', { skip: !fs.existsSync(GAME_DIR) && 'no copy/CM0304-MC' }, () => {
  const vfs = new E.VFS();
  const real = fs.readdirSync(path.join(GAME_DIR, 'data')).find(x => /\.cfg$/i.test(x));
  const want = fs.readFileSync(path.join(GAME_DIR, 'data', real));
  assert.deepStrictEqual(Buffer.from(vfs.read('C:\\CM0304\\DATA\\' + real.toUpperCase())), want);
  assert.ok(vfs.isDir('data\\db'));
  assert.ok(vfs.listdir('data').some(e => e[0].toLowerCase() === real.toLowerCase()));
  assert.strictEqual(vfs.read('c:\\elsewhere\\x'), null);
});
