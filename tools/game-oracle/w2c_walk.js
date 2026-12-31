#!/usr/bin/env node
// W2c: the walk through a season under the rule "new code is compared before
// the walk goes on". Day by day:
//   1. our port walks the day (w2c_forward.js --new); the state before every
//      pass that is the first to run a branch not yet confirmed is kept;
//   2. the original records each of those passes from that state (w2c_seed.py,
//      w2a_steps.py --l0-only --max-ticks 1), and our pass is compared with it
//      (w2b_chain.js);
//   3. all of them at 0 differences (`ok`, or `ok-pad`: the histories' padding
//      only): the day's branches go into the list of confirmed ones, and the
//      start of the next day goes to the day folder (complete, by a rename).
// It ends at the first day that stops or differs; that day's end is then NOT
// published, and the states are kept in WORK/bad.
//
// What it does not see: a new path without a label (a module's HIT), and what
// a wrong branch taken for a confirmed one does. The original's run of the
// whole day (check_days.sh) stays necessary; "published" is not "confirmed".
//
// usage (heavy: heavy.sh, one walk at a time; a day takes 2 to 6 minutes):
//   node tools/game-oracle/w2c_walk.js --from DAY-YEAR --to DAY-YEAR --known FILE --days DIR --work DIR
//        [--tree DIR] [--minutes N] [--wait MIN] [--autosave-off DAY-YEAR] [--run-on DAY-YEAR:DAY-YEAR] [--save NAME] [--steps-dir DIR]
//   --from    the day to walk first; DIR(--days)/day-DDD-YYYY.cmgs, the state at its start, must stand
//   --to      the day to end at (its start is the last file written)
//   --known   hits file (JSON {module: {label: pass}}) of the confirmed branches; it is ADDED TO: give a copy.
//             w2c_forward.js --hits writes one; those of days the original confirmed may be merged by hand
//   --days    folder of the day files; a file already there that gets other bytes is reported as `changed`
//   --work    folder for the recordings (deleted when a day is clean) and logs; about 15 MB for each new pass
//   --tree    the tree whose src/ and tools/ are used (default: the one this file is in)
//   --minutes no new day is begun after that long (default 55)
//   --wait    after a stop or a difference wait that long for the file WORK/go, then walk the day again with
//             the repaired code (default 0: end)
//   --run-on        passed on: at the start of the first day the main loop is told to run to the second
//   --autosave-off  passed on: the option is switched off at the start of that day (docs/game-w2c.md)
// exit code: 0 at --to, 4 out of time (go on with the day printed last), 2 stopped, 3 differs, 1 wrong use
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const a = process.argv.slice(2), opt = { minutes: 55, wait: 0, save: 'new-s1', tree: path.join(__dirname, '..', '..') };
for (let i = 0; i < a.length; i++) {
  const k = { '--from': 'from', '--to': 'to', '--known': 'known', '--days': 'days', '--work': 'work', '--tree': 'tree', '--minutes': 'minutes',
    '--wait': 'wait', '--autosave-off': 'autosaveOff', '--run-on': 'runOn', '--save': 'save', '--steps-dir': 'steps' }[a[i]];
  if (!k || a[i + 1] === undefined) { console.error(`wrong option ${a[i]} (usage: the head of this file)`); process.exit(1); }
  opt[k] = a[++i];
}
for (const k of ['from', 'to', 'known', 'days', 'work']) if (!opt[k]) { console.error(`--${k} is missing (usage: the head of this file)`); process.exit(1); }
for (const k of ['known', 'days', 'work', 'tree']) opt[k] = path.resolve(opt[k]);
const TOOLS = path.join(opt.tree, 'tools', 'game-oracle'), SRC = path.join(opt.tree, 'src');
const STEPS = opt.steps ? path.resolve(opt.steps) : path.join(opt.tree, 'copy', 'game-oracle', 'w2c', 'season');
const PY = path.join(opt.tree, 'copy', 'venv-oracle', 'bin', 'python');
const REC = path.join(opt.work, 'rec'), BAD = path.join(opt.work, 'bad'), CP = path.join(opt.work, 'cp'), GO = path.join(opt.work, 'go');
const t0 = Date.now(), minutes = () => (Date.now() - t0) / 60000;
const date = s => s.split('-').map(Number);
const file = ([d, y]) => `day-${String(d).padStart(3, '0')}-${y}.cmgs`;
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const empty = d => { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); };
const passFiles = () => fs.readdirSync(CP).filter(f => /^p\d+\.cmgs$/.test(f)).sort((x, y) => parseInt(x.slice(1), 10) - parseInt(y.slice(1), 10));
// a program's whole output to WORK/<name>.log
const run = (name, cmd, args) => {
  const fd = fs.openSync(path.join(opt.work, name + '.log'), 'w');
  try { return spawnSync(cmd, args, { stdio: ['ignore', fd, fd], cwd: opt.tree }).status; } finally { fs.closeSync(fd); }
};
const NODE = [process.execPath, '--max-old-space-size=3000'];

// one kept pass: recorded, compared; true when it is the same
function compare(f) {
  const p = f.replace('.cmgs', ''), state = path.join(opt.work, 'pass.state'), res = path.join(REC, `new-${p}.json`);
  const step = [['seed', PY, ['-I', path.join(TOOLS, 'w2c_seed.py'), 'seed', path.join(CP, f), state]],
    ['record', PY, ['-I', path.join(TOOLS, 'w2a_steps.py'), '--save', 'new', '--tag', p, '--from', state, '--l0-only', '--max-ticks', '1',
      '--max-rss', '1900', '--out-root', REC]],
    ['chain', NODE[0], [NODE[1], path.join(TOOLS, 'w2b_chain.js'), '--save', `new-${p}`, '--steps-dir', REC, '--src', SRC, '--out', REC]]];
  for (const [name, cmd, args] of step) {
    if (run(name, cmd, args) !== 0 && name !== 'chain') { console.log(`  ${p} NO RECORDING (${path.join(opt.work, name + '.log')})`); return false; }
  }
  let j;
  try { j = read(res); } catch (e) { console.log(`  ${p} NO RESULT (${path.join(opt.work, 'chain.log')})`); return false; }
  const r = j.rows[0] || {}, ok = j.rows.length === 1 && (r.status === 'ok' || r.status === 'ok-pad');
  console.log(`  ${p} ${r.date} ${r.status} ${r.diffs || 0}${r.pad ? ` (padding ${r.pad})` : ''} ${r.error || ''} ${ok ? '' : (r.first || []).slice(0, 3).join(' | ')}`.trimEnd());
  fs.rmSync(path.join(REC, `new-${p}`), { recursive: true, force: true });
  return ok;
}

// one day; '' when clean, else what is wrong
function day(at) {
  const from = path.join(opt.days, file(at));
  empty(CP); empty(REC);
  const out = path.join(opt.work, 'day.json'), hits = path.join(opt.work, 'day.hits');
  fs.rmSync(out, { force: true });
  const to = `${at[0] + 1}-${at[1]}`;                 // (past the last day of a year: the first of the next)
  run('forward', NODE[0], [NODE[1], path.join(TOOLS, 'w2c_forward.js'), '--save', opt.save, '--steps-dir', STEPS, '--src', SRC, '--from', from,
    '--cp', CP, '--keep', '1', '--to', to, '--new', opt.known, '--hits', hits, '--out', out].concat(opt.autosaveOff ? ['--autosave-off', opt.autosaveOff] : [], opt.runOn ? ['--run-on', opt.runOn] : []));
  for (const l of fs.readFileSync(path.join(opt.work, 'forward.log'), 'utf8').split('\n')) if (l && l[0] !== '#') console.log(l.slice(0, 600));
  const j = fs.existsSync(out) ? read(out) : {};
  if (j.end !== 'reached') return 'STOPPED';
  const next = j.to.slice(0, 2), made = path.join(CP, file(next));
  if (!fs.existsSync(made)) return 'STOPPED';
  let bad = 0;
  for (const f of passFiles()) if (!compare(f)) bad++;
  if (bad) return 'DIFFERS';
  const known = read(opt.known), now = read(hits);
  for (const m in now) for (const k in now[m]) if (!((known[m] = known[m] || {})[k])) known[m][k] = now[m][k];
  fs.writeFileSync(opt.known + '.part', JSON.stringify(known));
  fs.renameSync(opt.known + '.part', opt.known);
  const pub = path.join(opt.days, file(next)), part = path.join(opt.days, '.' + file(next) + '.part');
  if (fs.existsSync(pub) && !fs.readFileSync(pub).equals(fs.readFileSync(made))) console.log(`changed ${file(next)}`);
  fs.copyFileSync(made, part);
  fs.renameSync(part, pub);
  console.log(`day ${at.join('-')} published (${passFiles().length} new passes compared)`);
  day.next = next;
  return '';
}

if (!fs.existsSync(path.join(opt.days, file(date(opt.from))))) { console.error(`no ${file(date(opt.from))} in ${opt.days}`); process.exit(1); }
fs.mkdirSync(opt.work, { recursive: true });
const to = date(opt.to);
let at = date(opt.from), code = 0;
const before = (x, y) => x[1] < y[1] || (x[1] === y[1] && x[0] < y[0]);
while (before(at, to)) {
  if (minutes() >= Number(opt.minutes)) { code = 4; break; }
  const wrong = day(at);
  if (!wrong) { at = day.next; continue; }
  empty(BAD);
  for (const f of fs.readdirSync(CP)) fs.copyFileSync(path.join(CP, f), path.join(BAD, f));
  console.log(`${wrong} in day ${at.join('-')} (states: ${BAD})`);
  fs.rmSync(GO, { force: true });
  const until = Date.now() + 60000 * Number(opt.wait);
  while (!fs.existsSync(GO) && Date.now() < until) spawnSync('sleep', ['2']);
  if (!fs.existsSync(GO)) { code = wrong === 'STOPPED' ? 2 : 3; break; }
  fs.rmSync(GO);
}
console.log(`next day ${at.join('-')}`);
process.exitCode = code;
