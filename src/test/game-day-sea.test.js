// W2C-S1: the first season of a new game (src/game/game-day-sea.js and the
// branches it added to older files; docs/game-w2c.md section 22) against the
// original:
//  - whole passes of the main loop, each from the original's state before it
//    (copy/game-oracle/w2c/season: new-s1, and pass-N: one pass recorded by
//    w2a_steps.py from a state w2c_forward.js --at wrote): 0 differences
//    (position histories' padding counted apart);
//  - the table of one-instruction methods, read again from the user's exe;
//  - faults planted in the code those passes run are reported.
// Heavy (a day's state is loaded for each pass): run it alone through heavy.sh.
// Skipped without the save-derived records (copy/, not in git).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const DIR = path.join(ROOT, 'copy', 'game-oracle', 'w2c', 'season');
const CHAIN = require(path.join(ROOT, 'tools', 'game-oracle', 'w2b_chain.js'));
const W1S = require(path.join(ROOT, 'tools', 'game-oracle', 'w1s_steps.js'));
const GM = require('../game/game-mem.js');
const SEA = require('../game/game-day-sea.js');

test('game-day-sea.js: every port has a SPEC entry', () => {
  assert.deepStrictEqual(Object.keys(SEA.PORTS).filter(a => !SEA.SPEC[a]), []);
});

// ---- the one-instruction methods ------------------------------------------------

test('the table SMALL says what the code at each address does', { skip: !fs.existsSync(GM.exePath()) && 'no ' + GM.exePath() }, () => {
  const secs = GM.peSections(new Uint8Array(fs.readFileSync(GM.exePath())));
  const code = a => { const s = secs.find(x => a >= x.va && a < x.va + x.bytes.length); return new DataView(s.bytes.buffer, s.bytes.byteOffset + a - s.va, 24); };
  // the operand after a mod/rm byte (disp8 or disp32), and the bytes it takes
  const disp = (d, i, rm) => (d.getUint8(i) === (0x40 | rm) ? [d.getInt8(i + 1), i + 2] : d.getUint8(i) === (0x80 | rm) ? [d.getInt32(i + 1, true), i + 5] : null);
  const what = a => {
    const d = code(a), b = i => d.getUint8(i), ret = i => b(i) === 0xc3 || b(i) === 0xc2;
    const field = (i, name) => { const x = disp(d, i, 1); return x && ret(x[1]) ? [name, x[0], 0, 0] : null; };
    let i = 0, p = 0, q = 0;
    if (b(0) === 0x2b) { const x = disp(d, 1, 0x09); if (x) { p = -x[0]; i = x[1]; } }
    for (;;) {
      const s = b(i + 1) === 0xc1 ? 1 : b(i + 1) === 0xe9 ? -1 : 0;
      if (s && b(i) === 0x83) { q += s * d.getInt8(i + 2); i += 3; } else if (s && b(i) === 0x81) { q += s * d.getInt32(i + 2, true); i += 6; } else break;
    }
    if (b(i) === 0xe9) return ['jump', p, q, a + i + 5 + d.getInt32(i + 1, true)];
    if (b(i) === 0xeb) return ['jump', p, q, a + i + 2 + d.getInt8(i + 1)];
    if (b(0) === 0xa1 && ret(5)) return ['abs', d.getUint32(1, true), 0, 0];
    if (b(0) === 0x8d) return field(1, 'lea');
    if (b(0) === 0x8a) return field(1, 'u8');
    if (b(0) === 0x66 && b(1) === 0x8b) return field(2, 'u16');
    if (b(0) === 0x66 && b(1) === 0xb8 && ret(4)) return ['ax', d.getUint16(2, true), 0, 0];
    if (b(0) === 0xb0 && ret(2)) return ['al', b(1), 0, 0];
    if (b(0) === 0xb8 && ret(5)) return ['eax', d.getUint32(1, true), 0, 0];
    if ((b(0) & 0xfd) === 0x30 && b(1) === 0xc0 && ret(2)) return ['al', 0, 0, 0];
    if ((b(0) & 0xfd) === 0x31 && b(1) === 0xc0 && ret(2)) return ['eax', 0, 0, 0];
    if (b(0) === 0x8b) {
      const x = disp(d, 1, 0x09);
      if (x && b(x[1]) === 0x8b && b(x[1] + 1) === 1 && b(x[1] + 2) === 0xff) {
        const y = b(x[1] + 3) === 0x20 ? [0] : disp(d, x[1] + 3, 0x20);
        return y && ['held', x[0], y[0], 0];
      }
      return field(1, 'u32');
    }
    return null;
  };
  let n = 0;
  const bad = [];
  for (const row of SEA.SMALL) {
    const [kind, p, q, ...list] = row.split(' ');
    for (const x of list) {
      const [a, to] = x.split('>').map(v => parseInt(v, 16));
      const w = what(a);
      n++;
      if (!w || w[0] !== kind || w[1] !== parseInt(p, 16) || w[2] !== parseInt(q, 16) || w[3] !== (to || 0)) bad.push(x + ' ' + w);
    }
  }
  assert.ok(n > 1000);
  assert.deepStrictEqual(bad, []);
});

// ---- whole passes ---------------------------------------------------------------

// [recording, pass]: what it runs of the new code is in section 22
const PASSES = [['new-s1', 86], ['new-s1', 88], ['new-s1', 232], ['new-p468', 1], ['new-p600', 1], ['new-p888', 1],
  ['new-d220', 12], ['new-p979', 1], ['new-p2000', 1], ['new-p2136', 1], ['new-p2620', 1], ['new-p2988', 1]];
const has = d => fs.existsSync(path.join(DIR, d, 'index.json'));
const skip = !has('new-s1') && 'no ' + path.join(DIR, 'new-s1');
const run = ([d, n]) => CHAIN.run(d, { stepsDir: DIR, src: SRC, first: n, passes: n }).rows[0];
const say = r => `${r.pass}: ${r.status} ${r.error || r.diffs || ''} ${(r.first || []).slice(0, 2).join(' | ')}`;

for (const p of PASSES) {
  test(`pass ${p[1]} of ${p[0]}: 0 differences`, { skip: skip || (!has(p[0]) && 'no ' + p[0]) }, () => {
    const r = run(p);
    assert.ok(r.status === 'ok' || r.status === 'ok-pad', say(r));
  });
}

// ---- planted faults -------------------------------------------------------------

// a planted fault can make a loop endless: a limit for each planted run
function limited(f, ms = 240000) {
  globalThis.__planted = f;
  try { return require('vm').runInThisContext('__planted()', { timeout: ms }); }
  catch (e) { if (e.code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw e; return { status: 'NO END: confirm in a new process' }; }
}
// a module of src/game with one place of its text changed: its ports
function planted(file, from, to) {
  const f = path.join(SRC, 'game', file), src = fs.readFileSync(f, 'utf8');
  assert.strictEqual(src.split(from).length, 2, `${file}: "${from}" is not there once`);
  const m = new Module(f, module);
  m.filename = f;
  m.paths = module.paths;
  m._compile(src.replace(from, () => to), f);
  return m.exports.PORTS;
}
// [pass, file, text, what it is changed to]
const S88 = ['new-s1', 88], S232 = ['new-s1', 232], P468 = ['new-p468', 1], P600 = ['new-p600', 1], P888 = ['new-p888', 1];
const D220 = ['new-d220', 12], P2988 = ['new-p2988', 1];
const PLANTS = [
  [D220, 'game-day-trn.js', 'i32(v) * f64(m, 0x00ae87d8) > i32(w)', 'f64(m, 0x00bfe1b0) * f64(m, 0x00ae87d8) > i32(w)'],
  [P2988, 'game-day-s09.js', '{ clash = true; F.b(0x41, 1); }', '{ F.b(0x41, 1); }'],
  [S88, 'game-day-sea.js', "{ h('fe51'); q += 0x16d; }", "{ h('fe51'); q += 0x16e; }"],
  [S88, 'game-day-sea.js', "i32(c.A(RAND, RNG, 0xa)) + 0x14 ? 1 : 0", "i32(c.A(RAND, RNG, 0xb)) + 0x14 ? 1 : 0"],
  [S88, 'game-day-sea.js', "h('5030'); m.w8(F, m.u8(F) | 1);", "h('5030');"],
  [P468, 'game-day-qkm.js', '< 6 && rnd(i8(c.X(who, 0x174))) === 0', '< 6 && rnd(1) === 0'],
  [P888, 'game-day-sea.js', 'w(0x24, club); w(0x20, u32(who));', 'w(0x20, club); w(0x24, u32(who));'],
  [P888, 'game-day-s07.js', "h('9380'); m.w8(u32(n + 0xc9), m.u8(u32(n + 0xc9)) + 1);", "h('9380'); m.w8(u32(n + 0xc8), m.u8(u32(n + 0xc8)) + 1);"],
  [P888, 'game-day-sm1.js', "m.w32(u32(c.X(p, 0x84) + 0x4c), 0);", ''],
  [P888, 'game-day-sm1.js', 'm.w16(u32(e + 0x36), m.u16(u32(r.ebp + 6)));', 'm.w16(u32(e + 0x36), m.u16(u32(r.ebp + 4)));'],
  [P888, 'game-day-mov.js', 'const rest = [DATE, 0xffffffff, 0], man', 'const rest = [DATE, 5, 0], man'],
  [P888, 'game-day-mov.js', 'const a = [who(), m.u32(u32(o + 8)), 1];', 'const a = [who(), m.u32(u32(o + 8)), 0];'],
  [S232, 'game-day-wg2.js', 'v === lo4 ? 0x007909c8 : 0x007909d9', '5'],
  [S88, 'game-day-sea.js', "{ h('1ded'); move(-1); }", "{ h('1ded'); move(9); }"],
  [S88, 'game-day-sea.js', "return b >= i32(c.A(RAND, RNG, 0xa)) + 0x14 ? 1 : 0;", "return b >= i32(c.A(RAND, RNG, 0xa)) + 4 ? 1 : 0;"],
  [P888, 'game-day-mov.js', 'c.X(land, 0x2c, who(), 0x10, man, ...rest);', 'c.X(land, 0x2c, who(), 0x11, man, ...rest);'],
  [['new-s1', 86], 'game-day-s08.js', "nation(m, c, who, u32(E - 0x48), 1, u32(E - 0x4c), 3);", "nation(m, c, who, u32(E - 0x48), 2, u32(E - 0x4c), 4);"],
];
for (const [k, [p, file, from, to]] of PLANTS.entries()) {
  test(`planted fault ${k + 1} (${file}, pass ${p[1]}) is reported`, { skip: skip || (!has(p[0]) && 'no ' + p[0]) }, () => {
    const real = W1S.legSetups, ports = planted(file, from, to), own = require('../game/' + file).PORTS;
    let put = 0;
    // in place of the module's own functions, where those are the ones in use
    W1S.legSetups = src => {
      const l = real(src);
      return Object.assign({}, l, { regAll: R => {
        l.regAll(R);
        for (const [a, f] of Object.entries(ports)) {
          const was = R.ports.get(Number(a));
          if (was === undefined || was === own[a]) { R.ports.set(Number(a), f); put++; }
        }
      } });
    };
    let r;
    try { r = limited(() => run(p)); } finally { W1S.legSetups = real; }
    assert.ok(put > 0);
    assert.ok(['diff', 'stopped', 'error'].includes(r.status), `${from} -> ${to}: ${say(r)}`);
  });
}
