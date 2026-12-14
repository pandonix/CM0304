// P7-Q2: read check, part 2, for the quick-result cases (part 1:
// tools/match-oracle/groups_p7q.py reads, the bytes the original read per
// sampled case). Replays the same cases on the port (src/io/quick-run.js
// compareCases's set-up) and reports every heap, global or stand-in byte the
// port reads that the original neither read nor changed and that the port
// did not write first, charged to the innermost src/core frames.
//
//   node tools/match-oracle/quick_readcheck.js [group-prefix]
//
// Exit code 1 when any case has an extra read.
'use strict';
Error.stackTraceLimit = 40;
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const { Mem } = require(path.join(ROOT, 'src/core/mem.js'));
const MW = require(path.join(ROOT, 'src/io/match-world.js'));
const QRun = require(path.join(ROOT, 'src/io/quick-run.js'));
const { PORTS } = require(path.join(ROOT, 'src/test/ports-p7q.js'));
const FX = path.join(ROOT, 'copy/quick-fx');

const st = { on: false, ok: null, written: null, extra: null };
// reads inside the C runtime calls the oracle machine serves as Python
// stand-ins (realloc's copy, memmove: machine.py CRT) are not seen there
const CRT_STUB = /at (?:Mem\.realloc \(|Object\.(?:realloc|memmove|strcoll|wcscoll) \(.*crt\.js:)/;
function where() {
  const lines = new Error().stack.split('\n').slice(3);
  if (lines.some(l => CRT_STUB.test(l))) return null;
  const out = [];
  for (const l of lines) {
    if (l.includes(path.join(ROOT, 'src', 'core')) && !l.includes('mem.js')) {
      const m = /at (?:([\w.$<> ]+) )?\(?(.*?):(\d+):\d+\)?$/.exec(l.trim());
      if (m && /^(?:Object\.)?\w+\.(u8|i8|u16|i16|u32|i32)$/.test(m[1] || '')) continue;
      if (m) out.push(`${m[1] || '?'} (${path.basename(m[2])}:${m[3]})`);
      if (out.length === 3) break;
    }
  }
  return out.length ? out.join(' <- ') : '? ' + (lines.find(x => !x.includes('mem.js') && !x.includes(__filename)) || '').trim().slice(0, 90);
}
function noteRead(a, n) {
  if (!st.on) return;
  a >>>= 0;
  let bad = null;
  for (let i = 0; i < n; i++) {
    const b = (a + i) >>> 0;
    if (st.ok.has(b) || st.written.has(b)) continue;
    (bad = bad || []).push(b);
  }
  if (!bad) return;
  const at = where();
  if (at !== null) st.extra.push({ at, addr: a, bytes: bad });
}
for (const [k, n] of [['u8', 1], ['i8', 1], ['u16', 2], ['i16', 2], ['u32', 4], ['i32', 4]]) {
  const f = Mem.prototype[k];
  Mem.prototype[k] = function (a) { noteRead(a, n); return f.call(this, a); };
}
for (const [k, n] of [['w8', 1], ['w16', 2], ['w32', 4]]) {
  const f = Mem.prototype[k];
  Mem.prototype[k] = function (a, v) {
    const r = f.call(this, a, v);
    if (st.on) for (let i = 0; i < n; i++) st.written.add((a + i) >>> 0);
    return r;
  };
}

const { baseWorld, restoreBase, withLog } = QRun._internal;
const QR = require(path.join(ROOT, 'src/core/quick-result.js'));
const TABLE_ENTRIES = [0x008fe8e0, 0x008fef20, 0x008ff3f0, 0x008ff6e0, 0x008ffc50, 0x008ffdf0, 0x00900010];
let tablesWarm = false;
const pre = process.argv[2] || '';
const dir = path.join(ROOT, 'copy/quick');
const byAt = new Map();
let total = 0, flagged = 0;
for (const f of fs.readdirSync(path.join(FX, 'reads')).filter(x => x.startsWith(pre)).sort()) {
  const doc = MW.readDoc(path.join(FX, f));
  const rd = MW.readDoc(path.join(FX, 'reads', f));
  let nflag = 0;
  for (const { case: ci, reads } of rd.cases) {
    const c = doc.cases[ci];
    const b = baseWorld(dir, c.base, c.stage);
    const { m, mt } = b;
    restoreBase(b);
    for (const [a, hx] of c.writes) {
      const bs = Buffer.from(hx, 'hex');
      for (let k = 0; k < bs.length; k++) m.w8((a + k) >>> 0, bs[k]);
    }
    st.ok = new Set();
    for (const [a, n] of reads) for (let k = 0; k < n; k++) st.ok.add(a + k);
    for (const sec of ['heap', 'image', 'standin']) {
      for (const [a, hx] of c.changes[sec]) for (let k = 0; k < hx.length / 2; k++) st.ok.add(a + k);
    }
    st.written = new Set(); st.extra = [];
    // P7-Q5: the rate tables are decoded from the code bytes once per process
    // (quick-result.js stackTable, cached); those reads are the original's
    // instruction fetches, not data reads. Decode them before the first
    // checked call, so that no case depends on running first.
    if (!tablesWarm) { QRun._internal.mapCode(m); for (const e of TABLE_ENTRIES) QR.stackTable(m, e, -0x24); tablesWarm = true; }
    st.on = true;
    try { withLog(m, mt, () => PORTS[c.fn](m, c.ecx >>> 0, c.args)); } finally { st.on = false; }
    b.dirtyTo = Math.max(b.dirtyTo, m.brk >>> 0);
    total++;
    if (st.extra.length) {
      flagged++; nflag++;
      for (const e of st.extra) {
        const k = `${c.fn} ${e.at}`;
        const x = byAt.get(k) || { n: 0, sample: `${f}#${ci} ${e.addr.toString(16)} (${e.bytes.length} bytes)` };
        x.n++; byAt.set(k, x);
      }
    }
  }
  console.log(`${f}: ${rd.cases.length} cases, ${nflag} with extra reads`);
}
for (const [k, x] of [...byAt].sort((p, q) => q[1].n - p[1].n)) console.log(`  ${x.n}x ${k}  e.g. ${x.sample}`);
console.log(`${total} cases checked, ${flagged} with extra reads`);
process.exit(flagged ? 1 : 0);
