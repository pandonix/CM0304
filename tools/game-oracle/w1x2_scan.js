// W1-X2 (docs/game-heap.md 40): list every place a port in src/game/*.js
// refers to its own argument slots (entry esp + 4 and up) through stack
// memory, with how each reference is used (read / write / address).
// Text scan, no execution: bindings of R.sp (E = R.sp, S = u32(R.sp - 8),
// ...) are followed in text order and each `name +- k` whose offset from
// the entry esp is >= 4 is reported with the enclosing port label.
//
//   node tools/game-oracle/w1x2_scan.js [file ...]      (default: all)
//   --reads   only functions with a slot that is read but never written
//             nor passed by address (the candidates for a re-read)
'use strict';
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '../../src/game');
const argv = process.argv.slice(2);
const onlyReads = argv.includes('--reads');
let files = argv.filter(a => !a.startsWith('--'));
if (!files.length) files = fs.readdirSync(DIR).filter(f => f.endsWith('.js')).map(f => path.join(DIR, f));

const num = s => (/^0x/i.test(s) ? parseInt(s, 16) : parseInt(s, 10));
const READ = /^m\.(u8|u16|u32|s8|s16|s32|i8|i16|i32|f32|f64|f80|bytes)$|^R\.m\.(u8|u16|u32|s8|s16|s32|i32|f32|f64)$/;
const WRITE = /^(m|R\.m)\.(w8|w16|w32|wf32|wf64|wf80|fill|copy|wbytes|set)$/;

// innermost call around position i of line: [callee, argIndex]
function context(line, i) {
  let depth = 0, arg = 0;
  for (let j = i - 1; j >= 0; j--) {
    const c = line[j];
    if (c === ')' || c === ']') depth++;
    else if (c === '(' || c === '[') {
      if (depth) { depth--; continue; }
      if (c === '[') return ['[', arg];
      const mm = /([A-Za-z_$][\w$.]*)\s*$/.exec(line.slice(0, j));
      const callee = mm ? mm[1] : '';
      if (callee === 'u32' || callee === 's32' || callee === '') {
        // a wrapper: the use is that of the wrapper itself
        const [c2, a2] = context(line, mm ? j - mm[1].length : j);
        return [c2, a2, true];
      }
      return [callee, arg];
    } else if (c === ',' && !depth) arg++;
  }
  return ['', 0];
}

const out = [];
for (const f of files) {
  const lines = fs.readFileSync(f, 'utf8').split('\n');
  const bind = new Map();      // name -> offset from the entry esp
  let label = '';
  lines.forEach((line, k) => {
    const code = line.replace(/\/\/.*$/, '').replace(/\bframe\(R,[^)]*\)/g, 'R.sp');
    const lm = /(?:def|P\[|addr\s*===?|^\s*)(?:\(|\[)?\s*(0x00[0-9a-f]{6})\b/.exec(code)
      || /\bfunction\s+([A-Za-z_$][\w$]*)/.exec(code);
    if (lm) label = lm[1];
    // bindings: name = [u32(] R.sp|known [+- k] [)]
    const re = /(?:\b(?:const|let)\s+|,\s*|^\s*)([A-Za-z_$][\w$]*)\s*=\s*(?:u32\(\s*)?(R\.sp|[A-Za-z_$][\w$]*)\s*(?:>>>\s*0\s*)?(?:([+-])\s*(0x[0-9a-fA-F]+|\d+))?\s*\)?\s*(?=[,;)]|$)/g;
    let b;
    while ((b = re.exec(code))) {
      const [, name, base, sg, kk] = b;
      if (name === base) continue;
      let o;
      if (base === 'R.sp') o = 0;
      else if (bind.has(base)) o = bind.get(base);
      else { if (bind.has(name)) bind.delete(name); continue; }
      if (kk) o += (sg === '-' ? -1 : 1) * num(kk);
      bind.set(name, o);
      if (o >= 4) out.push({ f: path.basename(f), line: k + 1, label, name, off: o, use: 'bind', text: line.trim() });
    }
    // references
    const rr = /(?<![\w$.])(R\.sp|[A-Za-z_$][\w$]*)\s*([+-])\s*(0x[0-9a-fA-F]+|\d+)\b/g;
    let r;
    while ((r = rr.exec(code))) {
      const [, name, sg, kk] = r;
      const base = name === 'R.sp' ? 0 : bind.get(name);
      if (base === undefined) continue;
      const o = base + (sg === '-' ? -1 : 1) * num(kk);
      if (o < 4 || o > 0x40) continue;
      const [callee, ai] = context(code, r.index);
      let use = 'addr';
      if (READ.test(callee) && ai === 0) use = 'read';
      else if (WRITE.test(callee) && ai === 0) use = 'write';
      else if (/^(R\.)?(at|vat|pat|call|vcall)$|^R\.(call|vcall)$/.test(callee)) use = 'addr:' + callee;
      out.push({ f: path.basename(f), line: k + 1, label, name, off: o, use, text: line.trim() });
    }
    // bare uses of a name bound to an argument slot (A = u32(E + 8); m.u32(A))
    const rb = /(?<![\w$.])([A-Za-z_$][\w$]*)(?![\w$])(?!\s*[+-]\s*(?:0x[0-9a-fA-F]+|\d+)\b)(?!\s*=[^=])/g;
    let q;
    while ((q = rb.exec(code))) {
      const o = bind.get(q[1]);
      if (o === undefined || o < 4 || o > 0x40) continue;
      const [callee, ai] = context(code, q.index);
      let use = 'addr';
      if (READ.test(callee) && ai === 0) use = 'read';
      else if (WRITE.test(callee) && ai === 0) use = 'write';
      else if (callee) use = 'addr:' + callee;
      out.push({ f: path.basename(f), line: k + 1, label, name: q[1], off: o, use, text: line.trim() });
    }
  });
}

if (onlyReads) {
  const g = new Map();
  for (const x of out) {
    const key = x.f + ' ' + x.label;
    if (!g.has(key)) g.set(key, []);
    g.get(key).push(x);
  }
  for (const [key, xs] of g) {
    const offs = new Set(xs.filter(x => x.use === 'read').map(x => x.off));
    const bad = [...offs].filter(o => !xs.some(x => x.off === o && x.use !== 'read'));
    if (!bad.length) continue;
    console.log(key + '  read-only slots: ' + bad.map(o => '+' + o.toString(16)).join(' '));
    for (const x of xs) console.log('   ' + x.line + ' ' + x.use + ' +' + x.off.toString(16) + '  ' + x.text.slice(0, 110));
  }
} else {
  for (const x of out) console.log([x.f, x.line, x.label, x.use, '+' + x.off.toString(16), x.text.slice(0, 120)].join('\t'));
}

// --addr: functions passing the address of an argument slot on (or binding
// it) without ever writing that slot themselves: the callee reads what the
// caller pushed there, so such a port needs its caller to push
if (argv.includes('--addr')) {
  const g = new Map();
  for (const x of out) {
    const key = x.f + ' ' + x.label;
    if (!g.has(key)) g.set(key, []);
    g.get(key).push(x);
  }
  console.log('\n== slots passed by address, never written by the port ==');
  for (const [key, xs] of g) {
    const offs = new Set(xs.filter(x => x.use.startsWith('addr') || x.use === 'bind').map(x => x.off));
    const bad = [...offs].filter(o => !xs.some(x => x.off === o && x.use === 'write'));
    if (!bad.length) continue;
    console.log(key + '  slots: ' + bad.map(o => '+' + o.toString(16)).join(' '));
    for (const x of xs) if (bad.includes(x.off)) console.log('   ' + x.line + ' ' + x.use + ' +' + x.off.toString(16) + '  ' + x.text.slice(0, 110));
  }
}
