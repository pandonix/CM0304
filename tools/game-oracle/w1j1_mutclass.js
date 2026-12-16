// W1-J1: conclusions for the whole-file mutants of a J1 port file, from
// w1j1_fastrun.py's results.
//
//   node tools/game-oracle/w1j1_mutclass.js --file src/game/game-rules-x.js --res results.tsv [--extra notes.tsv]
//
// Prints rows "file id line result by_or_reason" (w1j1-mutants.tsv) and a
// summary. A killed mutant names the record that caught it. A surviving
// mutant gets a reason only for these shapes, each checked on the line:
//   init   - `let r = 0, ...`: the register's first later mention in the
//            def body is an assignment at the let's own block level that
//            does not read it (or it is never mentioned): the initial
//            value is never read.
//   text   - the change is inside a string literal of `throw new Error`:
//            only the message of a failure differs.
//   zero   - `x + 0` became `x - 0` (or back): the same value.
//   const  - see constReason below.
// (A frame offset of at()/vat() moved is caught: game-rules-replay.js
// holds every call to the original's entry esp.)
// Others are "open" unless --extra (w1j1_mut_notes.tsv) gives
// "file<TAB>id<TAB>result<TAB>reason".
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const file = path.resolve(opt('--file'));
const lines = fs.readFileSync(file, 'utf8').split('\n');
const { mutantsOf } = require('./w1j1_mutate.js');
const { lineFns } = require('./w1j1_fast.js');
const mus = mutantsOf(lines);
const fnOf = lineFns(lines);
const res = new Map();
for (const l of fs.readFileSync(opt('--res'), 'utf8').split('\n')) {
  if (!l.trim()) continue;
  const [id, r] = l.split('\t');
  res.set(+id, r);
}
const extra = new Map();
if (opt('--extra', null)) {
  for (const l of fs.readFileSync(opt('--extra'), 'utf8').split('\n')) {
    if (!l.trim() || l.startsWith('#')) continue;
    const [f, id, r, why] = l.split('\t');
    if (f === path.basename(file)) extra.set(+id, [r, why]);
  }
}

// the def body around line li: [first, last]
function body(li) {
  let a = li, b = li;
  while (a > 0 && !/^ {2}def\(0x/.test(lines[a])) a--;
  while (b < lines.length - 1 && !/^ {2}\}(, \{.*\})?\);/.test(lines[b])) b++;
  return [a, b];
}
const strip = t => { const c = t.indexOf(' //'); return c >= 0 ? t.slice(0, c) : t; };
const indent = t => /^ */.exec(t)[0].length;

function initReason(mu) {
  const orig = strip(lines[mu.li]);
  const m = /^(\s*)let ((?:\w+ = [^,;]+, )*\w+ = [^,;]+);\s*$/.exec(orig);
  if (!m) return null;
  const mut = strip(mu.text);
  const a = m[2].split(', '), b = (/let (.*);/.exec(mut) || [])[1];
  if (!b) return null;
  const bb = b.split(', ');
  if (bb.length !== a.length) return null;
  const diff = a.map((x, i) => x !== bb[i] ? x.split(' = ')[0] : null).filter(Boolean);
  if (diff.length !== 1) return null;
  const reg = diff[0];
  const [, last] = body(mu.li);
  const re = new RegExp('\\b' + reg + '\\b');
  for (let i = mu.li + 1; i <= last; i++) {
    const t = strip(lines[i]);
    if (!re.test(t)) continue;
    const s = new RegExp('^(\\s*)' + reg + ' = (.*);\\s*$').exec(t);
    if (s && s[1].length === m[1].length && !re.test(s[2])) return `init: ${reg} is set at line ${i + 1} (same block) before any read`;
    return null;
  }
  return `init: ${reg} is never mentioned again in the body`;
}

function textReason(mu) {
  const o = lines[mu.li], t = mu.text;
  let i = 0;
  while (i < o.length && o[i] === t[i]) i++;
  const q = o.lastIndexOf("'", i - 1);
  if (q < 0) return null;
  const before = o.slice(0, q);
  if ((before.match(/'/g) || []).length % 2 !== 0) return null;
  const end = o.indexOf("'", q + 1);
  if (end < i) return null;
  if (!/throw new Error\($/.test(before.trimEnd())) return null;
  const cond = (/if \((.*)\) throw/.exec(o) || [])[1];
  return `text: only the message of the Error thrown at line ${mu.li + 1}${cond ? ` when ${cond}` : ''}`;
}

function zeroReason(mu) {
  const o = lines[mu.li], t = mu.text;
  let i = 0;
  while (i < o.length && o[i] === t[i]) i++;
  const a = o.slice(i), b = t.slice(i);
  if ((/^\+ 0\b/.test(a) && /^- 0\b/.test(b)) || (/^- 0\b/.test(a) && /^\+ 0\b/.test(b))) {
    if (a.slice(3) === b.slice(3)) return `zero: ${a.slice(0, 3)} became ${b.slice(0, 3)} at line ${mu.li + 1}, the same value`;
  }
  return null;
}

// const: straight-line code from the top of the def body holds the
// registers the mutated line uses at constants (from literals only, never
// from memory or a call), so the original and the mutant can be worked out
// here; they agree in every byte that is used (a store's width, or, for a
// register, each later use up to its next setting: `r & 0xff`, `r & 0xffff`
// or a byte insert into itself). Any branch or loop on the way gives up.
const REGS = ['eax', 'ebx', 'ecx', 'edx', 'esi', 'edi', 'ebp'];
const evalIn = (expr, env) => {
  const e = expr.trim();
  if (!/^[\s\w()&|^~<>+\-*]+$/.test(e)) return undefined;
  for (const w of e.replace(/\b0x[0-9a-f]+\b/gi, '0').match(/[A-Za-z_]\w*/g) || []) {
    if (!REGS.includes(w) || env[w] === undefined) return undefined;
  }
  try {
    return Function(...REGS, '"use strict"; return (' + e + ');')(...REGS.map(r => env[r]));
  } catch (_) { return undefined; }
};
const flow = t => /^\s*(if|for|while|else|do|switch|case|default|try|catch|finally)\b|^\s*\}|\?|=>|\bfunction\b|\breturn\b|\bbreak\b|\bcontinue\b/.test(t);
const guard = t => /^\s*if \([^()]*(\([^()]*\))?[^()]*\) throw new Error\('[^']*'\);\s*$/.test(t);
const assignOf = t => /^\s*(eax|ebx|ecx|edx|esi|edi|ebp) = (.*);\s*$/.exec(t);
const storeOf = t => /^\s*m\.w(8|16|32)\((.*), (\(?[^,]*\)?)\);\s*$/.exec(t);
const letOf = t => { const m = /^\s*let ((?:\w+ = [^,;]+, )*\w+ = [^,;]+);\s*$/.exec(t); return m && m[1].split(', ').map(x => x.split(' = ')); };
const MASK = { 8: 0xff, 16: 0xffff, 32: 0xffffffff };

function constReason(mu) {
  const [first, last] = body(mu.li);
  const env = {};
  for (let i = first + 1; i < mu.li; i++) {
    const t = strip(lines[i]);
    if (!t.trim() || guard(t)) continue;
    if (flow(t)) return null;
    const lt = letOf(t);
    if (lt) { for (const [r, v] of lt) if (REGS.includes(r)) env[r] = evalIn(v, env); continue; }
    const a = assignOf(t);
    if (a) { env[a[1]] = evalIn(a[2], env); continue; }
    for (const r of REGS) if (new RegExp('\\b' + r + '\\s*=[^=]').test(t)) env[r] = undefined;
  }
  const o = strip(lines[mu.li]), t = strip(mu.text);
  // a store: same address text, same stored bytes
  const so = storeOf(o), st = storeOf(t);
  if (so && st && so[1] === st[1] && so[2] === st[2]) {
    const x = evalIn(so[3], env), y = evalIn(st[3], env);
    if (x === undefined || y === undefined) return null;
    const k = MASK[so[1]];
    if (((x & k) >>> 0) !== ((y & k) >>> 0)) return null;
    return `const: line ${mu.li + 1} stores ${((x & k) >>> 0).toString(16)} either way (registers constant on the straight path from the body's top)`;
  }
  // a register: two worlds, followed to the register's next setting
  let reg, vo, vm;
  const ao = assignOf(o), at_ = assignOf(t);
  const lo = letOf(o), lm = letOf(t);
  if (ao && at_ && ao[1] === at_[1]) { reg = ao[1]; vo = evalIn(ao[2], env); vm = evalIn(at_[2], env); }
  else if (lo && lm && lo.length === lm.length) {
    const d = lo.map((x, i) => x[1] !== lm[i][1] ? i : -1).filter(i => i >= 0);
    if (d.length !== 1 || lo[d[0]][0] !== lm[d[0]][0] || !REGS.includes(lo[d[0]][0])) return null;
    reg = lo[d[0]][0]; vo = evalIn(lo[d[0]][1], env); vm = evalIn(lm[d[0]][1], env);
  } else return null;
  let byteOnly = false;
  if (vo === undefined || vm === undefined) {
    // a byte insert into a register of unknown value (a pointer): bitwise
    // operators and shifts by 0 only, so the low byte of the result
    // depends on the low byte of the register alone; try all 256, with and
    // without high bits
    const eo = ao ? ao[2] : null, em = at_ ? at_[2] : null;
    const bitwise = e => e && /^[\s\w()&|~^]+(>>>? 0)?[\s)]*$/.test(e.replace(/>>>? 0\b/g, '')) &&
      !/>>>? [1-9]|<</.test(e);
    if (!bitwise(eo) || !bitwise(em)) return null;
    for (const hi of [0, 0x12345600, 0xffffff00]) {
      for (let lo = 0; lo < 256; lo++) {
        const e2 = Object.assign({}, env, { [reg]: (hi | lo) >>> 0 });
        const x = evalIn(eo, e2), y = evalIn(em, e2);
        if (x === undefined || y === undefined || ((x ^ y) & 0xff)) return null;
      }
    }
    byteOnly = true; vo = 0; vm = 0x100;     // stand-ins: low bytes agree, the rest may not
  }
  if (!byteOnly && vo === vm) return `const: ${reg} gets ${vo >>> 0} either way at line ${mu.li + 1}`;
  const re = new RegExp('\\b' + reg + '\\b', 'g');
  // after a branch or loop a later setting may not happen on every path:
  // from there on the two values are kept to the end of the body
  let bent = false;
  for (let i = mu.li + 1; i <= last; i++) {
    const u = strip(lines[i]);
    if (flow(u) && !guard(u)) bent = true;
    if (!re.test(u)) { re.lastIndex = 0; continue; }
    re.lastIndex = 0;
    if (/\breturn\b|=>|\bfunction\b/.test(u)) return null;
    const a = assignOf(u);
    if (a && a[1] === reg && bent) return null;
    // the uses on the line, with the line's own setting (if any) taken out
    let rest = a && a[1] === reg ? a[2] : u;
    const ok8 = new RegExp('\\(' + reg + ' & 0xff\\)', 'g'), ok16 = new RegExp('\\(' + reg + ' & 0xffff\\)', 'g');
    if (a && a[1] === reg) {
      // a byte insert into itself: (reg & ~0xff) | (lit & 0xff)
      const bi = new RegExp('^\\(\\(' + reg + ' & ~0xff\\) \\| \\((0x[0-9a-f]+|\\d+) & 0xff\\)\\) >>> 0$').exec(rest.trim());
      if (bi) { const lit = Number(bi[1]); vo = ((vo & ~0xff) | (lit & 0xff)) >>> 0; vm = ((vm & ~0xff) | (lit & 0xff)) >>> 0; continue; }
      if (!re.test(rest)) { re.lastIndex = 0; return `const: ${reg} differs only until line ${i + 1}, where it is set again, and every use before is a masked byte or word that agrees`; }
      return null;
    }
    if (rest.match(re).length !== (rest.match(ok8) || []).length + (rest.match(ok16) || []).length) return null;
    if ((rest.match(ok8) || []).length && ((vo ^ vm) & 0xff)) return null;
    if ((rest.match(ok16) || []).length && ((vo ^ vm) & 0xffff)) return null;
  }
  if (byteOnly) return `const: ${reg} gets the same low byte either way at line ${mu.li + 1} (bitwise, checked for every low byte), and is used only as that byte`;
  return `const: ${reg} (${vo >>> 0} vs ${vm >>> 0}) is used only as a byte or word that agrees, up to the end of the body`;
}

const rows = [];
const tally = {};
mus.forEach((mu, id) => {
  const r = res.get(id);
  let result, why;
  if (r === undefined) { result = 'notrun'; why = ''; }
  else if (r.startsWith('killed')) {
    result = 'killed';
    why = r.replace(/^killed /, '');
  } else if (extra.has(id)) [result, why] = extra.get(id);
  else if (r === 'alive') {
    const w = initReason(mu) || textReason(mu) || zeroReason(mu) || constReason(mu);
    if (w) { result = 'equivalent'; why = w; } else { result = 'open'; why = 'alive: needs a case or a reason'; }
  } else if (r === 'nocall') { result = 'open'; why = 'no call of this function in the step trace (no case)'; }
  else { result = 'open'; why = r; }
  tally[result] = (tally[result] || 0) + 1;
  const kind = result === 'equivalent' ? why.split(':')[0] : '';
  if (kind) tally['eq.' + kind] = (tally['eq.' + kind] || 0) + 1;
  rows.push([path.basename(file), id, mu.li + 1, result, why.replace(/\t/g, ' ')].join('\t'));
});
if (argv.includes('--rows')) console.log(rows.join('\n'));
else if (argv.includes('--open')) console.log(rows.filter(r => r.split('\t')[3] === 'open').join('\n'));
console.error('summary ' + JSON.stringify(tally));
void fnOf;
