"""W2C-REC: the original's new game (command 5, 0043e360(0)) cut into steps.

Starts from w2c_new.py's saved states of sample A (copy/game-oracle/w2c/A) and
records the machine before and after calls, in the format of w2a_steps.py
(gstate.py records, index.json), so that w2s_steps.js runs our ports from a
step's `pre` record and compares with its `post` record. All records are
"lean" (W2b-REC3) deltas.

Samples (copy/game-oracle/w2c/steps/<name>/):

  setup   from `chosen`: every call made at the top level of 0043e360 up to
          the state `setup` (level 1; import thunks and the calls that
          change nothing outside the stack are left out), and inside large
          steps the calls of the EXPANDED functions (level 2 and up: the
          depth of the step in the open steps).
  days    from `setup`: the first --days days of 0043e360's own day loop
          (0043eb10). Level 0: its two slot-3 calls, GAME 0043f9d0 and
          MATCHDAY 0061bbc0; level 1: the message deliveries; level 2: the
          calls of the handlers (both as w2a_steps.py, at most --cap per
          call site); level 3: calls of expanded functions.
  later   from `setup`: the whole day loop, but only the calls in which a
          block of code runs for the first time since `setup` (see plan).
          Not usable with w2s_steps.js --splice, which takes a delivery
          without a record for a call that changed nothing.
  end     from `simulated` to `final`: what 0043e360 does after the day loop
          (level 1), and the first three calls at every call site of the
          expanded functions.
  whole   from `chosen`: 0043e360(0) itself as one step.
  cmd4    from `booted`: command 4, the calls of 0043f750(0) (level 1) and
          the first call at every call site of the functions in CMD4.

The choice of inner steps comes from two unrecorded runs:

  tree    chosen -> final; for every function the caller of its first
          entry, and every block that runs. Expanded are the functions under
          which at least --expand bytes of reached code were first entered
          that no port covers (--ports: a file of ported addresses).
  plan    chosen -> simulated with hooks on the calls of the expanded
          functions; for every call (call address, how often it has been
          reached) the functions with blocks that ran for the first time
          inside it. setup records a site's first call and those calls;
          later records those calls.

Checks:
  verify  replays the files; every state's digest must be the one taken from
          the machine, and the end must equal the saved state (setup,
          simulated) byte for byte: memory, allocator, counters, files.
  again   runs the original a second time (days and later: from `chosen`,
          not from `setup`) and compares the digest at every --every'th
          record and at the end with the first recording's.
  check   verify with one wrong byte planted (heap, .data, an open file's
          position): each must be reported.

  P=copy/venv-oracle/bin/python; T=tools/game-oracle/w2c_steps.py
  heavy.sh $P -I $T tree --ports FILE
  heavy.sh $P -I $T plan
  heavy.sh $P -I $T record --name setup        (days, later, whole, cmd4, end)
  heavy.sh $P -I $T verify --name setup
  heavy.sh $P -I $T again  --name setup --every 10
  heavy.sh node tools/game-oracle/w2s_steps.js --steps-dir copy/game-oracle/w2c/steps --out copy/game-oracle/w2c/run

Output is derived from the exe and the data: under copy/ only.
"""
import argparse
import collections
import hashlib
import json
import os
import struct
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import gstate                                    # noqa: E402
import heapdiff                                  # noqa: E402
import w0                                        # noqa: E402
import w1a_steps                                 # noqa: E402
import w2a_steps as W2A                          # noqa: E402
import w2c_new as N                              # noqa: E402
import where                                     # noqa: E402
from gamevm import machine, OracleError          # noqa: E402
from unicorn import UC_HOOK_CODE                 # noqa: E402

SRC = os.path.join(N.OUT, 'A')                   # the survey's sample
ROOT = os.path.join(N.OUT, 'steps')              # --out-root
BUILD = N.BUILD
DAY_CALLS = (0x0043eba0, 0x0043eba9)             # slot 3 of GAME and of MATCHDAY, once per round
CMD4 = (0x0074a2f0, 0x007356d0, 0x007aff50)      # server_db, the library's set-up, the rule groups
GAME_SLOT3 = 0x0043f9d0                          # calls 0043e360(0)
DAY_CODE = (N.DAY_LOOP, N.AFTER_LOOP)
SMALL = 200                                      # bytes: a callee that is no step by itself
TOP = machine.STACK + machine.STACK_SIZE


def capstone():
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    cs = Cs(CS_ARCH_X86, CS_MODE_32)
    cs.detail = True
    return cs


def code_end(b):
    """0043e360's end from the export (its size)."""
    return b + where.where(b)[2]


def digest(st):
    """heapdiff.digest plus one hash over the rest of what gstate.same
    compares: allocator, counters, open files, finds, overlay."""
    h = hashlib.sha256()
    for x in (sorted(st['sizes'].items()), sorted((k, list(v)) for k, v in st['free'].items() if v),
              [st[k] for k in ('brk', 'live', 'tick', 'rand', 'tm', 'next_find')],
              sorted((k, [tuple(e) for e in v]) for k, v in st['finds'].items()),
              sorted(st['vfs'][1]), sorted(st['vfs'][2])):
        h.update(repr(x).encode())
    for f, o in sorted(st['files'].items()):
        h.update(repr((f, o['path'], o['mode'], o['pos'], bool(o['writing']), bool(o['dirty']))).encode())
        h.update(hashlib.sha256(o['data']).digest())
    for k, v in sorted(st['vfs'][0].items()):
        h.update(k.encode() + hashlib.sha256(v).digest())
    out = {k: hashlib.sha256(v).hexdigest()[:16] for k, v in st['mem'].items()}
    out['rest'] = h.hexdigest()[:16]
    return out


def path(name):
    return os.path.join(ROOT, name)


def read_json(name):
    with open(path(name), encoding='utf-8') as f:
        return json.load(f)


def write_json(name, x):
    os.makedirs(ROOT, exist_ok=True)
    with open(path(name), 'w', encoding='utf-8') as f:
        json.dump(x, f)


class Run(N.Runner):
    """w2c_new.Runner without its output files: from a state of sample A."""

    def __init__(self, name):
        self.t0 = time.time()
        self.deadline = self.t0 + 86400
        self.log = {'days': [], 'steps': [], 'states': {}}
        self.funcs, self.blocks, self.block_phase = {}, set(), {}
        self.phase = 'build'
        self.stop_at = self.last_day = self.pass_at = None
        self.entries = set(where.table()[0])
        self.start_name = name
        self.state = N.load(SRC, name)
        self.game, self.todo = self.state['game'], self.state.get('todo', [])
        self.ref = json.load(open(os.path.join(SRC, 'run.json')))['states']
        self.same = {}
        self.stop_days = None                    # stop after this many days of the day loop
        self.stop_name = None                    # stop at this state
        self.end_name = 'server_db' if name == 'booted' else 'final'
        self.rounds = 0
        mc = N.machine_from(self.state)
        # listing the processes calls the original at the top of the stack, over
        # the live frames of a state taken inside 0043e360: put the state back
        self.handlers = W2A.handlers(mc, w0.processes(mc))
        mc.restore(self.state)
        mc.uc.ctl_flush_tb()
        if gstate.same(mc.snapshot(), self.state):
            raise OracleError('the start state is not restored')
        self.attach(mc)

    def save_log(self):
        pass

    def _progress(self, uc, addr, size, _):
        if self.phase.startswith('build'):
            ret = self.mc.u32(uc.reg_read(N.REG['ESP']))
            self.log['steps'].append([hex(ret), round(time.time() - self.t0, 1)])
            if BUILD <= ret < code_end(BUILD):
                self.phase = f'build@{ret:x}'
            print(f'  step at {ret:#x} {time.time() - self.t0:.1f}s', flush=True)

    def _day(self, uc, addr, size, _):
        if self.pass_at == addr:
            self.pass_at = None
            return
        self.rounds += 1
        d = w0.date(self.mc)
        if d[:2] != self.last_day:
            first = self.last_day is None
            self.last_day = d[:2]
            self.phase = f'day{d[0]}'
            self.log['days'].append([d[0], round(time.time() - self.t0, 1)])
            print(f'  day {d[0]} {time.time() - self.t0:.1f}s', flush=True)
            if first and self.start_name != 'setup':
                self.want('setup')
            elif self.stop_days is not None and d[0] >= self.stop_days:
                self.want('days')

    def snapshot(self, name, cpu=None):
        """drive() calls this at the stops: here only the comparison with sample A."""
        if name in self.ref:
            self.same[name] = heapdiff.digest(self.mc.snapshot()) == self.ref[name]['digest']
            print(f'  state {name}: same as sample A: {self.same[name]}', flush=True)
        if name == self.stop_name:
            raise N.Paused(name)

    def go(self):
        """Run on from the state until stop_name (or the end of command 5)."""
        st, self.state = self.state, None
        try:
            if 'cpu' in st:
                self.last_day = tuple(w0.date(self.mc)[:2])
                self.phase = f'day{self.last_day[0]}'
                self.set_cpu(st['cpu'])
                self.pass_at = st['cpu']['EIP']
                pc = st['cpu']['EIP']
                del st
                self.drive(pc)
                while self.todo:
                    f, ecx = self.todo.pop(0)
                    self.call(f, [], ecx=ecx)
            else:
                del st
            self.loop_until(lambda: self.mc.u8(self.game + 0x128) == 0)
            self.phase = 'done'
            self.snapshot(self.end_name)
        except N.Paused:
            pass


# -- tree ----------------------------------------------------------------------
class Tree(Run):
    """The caller of every function's first entry. The caller was entered
    before, so these links form a tree."""

    def __init__(self, name):
        self.parent = {}
        super().__init__(name)

    def _edge(self, uc, cur, prev, _):
        a = cur.pc
        if a in self.blocks:
            return
        self.blocks.add(a)
        self.block_phase[a] = self.phase
        if a in self.entries:
            self.funcs[a] = self.phase
            w = where.where(self.mc.u32(uc.reg_read(N.REG['ESP'])))
            self.parent[a] = w[0] if w else 0


def reached_bytes(mc, blocks):
    """{function: bytes of its instructions in blocks that ran} (a block runs
    from its start to the next jump, call or return, or to the next block)."""
    cs = capstone()
    cs.detail = False
    out = collections.Counter()
    ends = {'ret', 'retn', 'call', 'int3', 'loop', 'jecxz', 'jcxz'}
    for b in sorted(blocks):
        w = where.where(b)
        if not w:
            continue
        a = b
        while True:
            i = next(cs.disasm(mc.read(a, 16), a), None)
            if i is None:
                break
            a += i.size
            if i.mnemonic in ends or i.mnemonic[0] == 'j' or a in blocks:
                break
        out[w[0]] += a - b
    return out


def tree():
    r = Tree('chosen')
    r.go()
    b = reached_bytes(r.mc, r.blocks)
    write_json('tree.json', {'same': r.same, 'seconds': round(time.time() - r.t0, 1), 'funcs': r.funcs, 'parent': r.parent,
                             'reached': b, 'blocks': r.block_phase, 'steps': r.log['steps'], 'days': r.log['days']})
    print(json.dumps({'same': r.same, 'functions': len(r.funcs), 'blocks': len(r.blocks), 'bytes': sum(b.values()),
                      'seconds': round(time.time() - r.t0, 1)}))


def inclusive(t, ported):
    """{function: reached bytes first entered below it (itself included) that no port covers}"""
    out = collections.Counter()
    for f, n in t['reached'].items():
        if int(f) in ported:
            continue
        seen = set()
        while f not in seen:                     # a function in no chain (entered at `chosen` already) ends the walk
            seen.add(f)
            out[int(f)] += n
            f = str(t['parent'].get(f, f))
    return out


def expand(ports, limit):
    t = read_json('tree.json')
    ported = {int(x, 16) for x in open(ports).read().split()} if ports else set()
    inc = inclusive(t, ported)
    entries = set(where.table()[0]) - {BUILD, GAME_SLOT3}
    ex = sorted(f for f, n in inc.items() if n >= limit and f in entries)
    x = {'limit': limit, 'expand': ex, 'inclusive': {str(f): n for f, n in inc.items()}}
    write_json('expand.json', x)
    for f in sorted(ex, key=lambda f: -inc[f]):
        print(f'{f:08x} {inc[f]:7d} own {t["reached"].get(str(f), 0):6d} {"ported" if f in ported else ""}')
    return x


# -- sites ---------------------------------------------------------------------
class Sites:
    """The hooks on the calls that can be steps. on_call(level, function,
    call, callee, nth, esp) returns a token for the call or None; on_ret
    (token) is called when it returns."""

    def __init__(self, run, funcs, on_call, on_ret, build=True, days=True, top=BUILD, part=(0, DAY_CODE[0])):
        self.mc, self.run = run.mc, run
        self.on_call, self.on_ret = on_call, on_ret
        self.cs = capstone()
        self.count = collections.Counter()
        self.open = []                           # [(return address, esp, token)]
        mc = self.mc
        self.sizes = W2A.func_sizes()
        inc = read_json('expand.json')
        self.big = {int(f) for f, n in inc['inclusive'].items() if n > SMALL} | set(inc['expand'])
        self.handlers = run.handlers
        at = {}
        for i in self.calls(top, code_end(top)):
            day = DAY_CODE[0] <= i.address < DAY_CODE[1]
            if day and days and i.address in DAY_CALLS:
                at[i.address] = (0, top, i)
            elif not day and build and i.address not in N.SCREEN_STEPS and part[0] <= i.address < part[1]:
                at[i.address] = (1, top, i)
        if days:
            for f, a in ((W2A.BCAST_FUNC, W2A.BCAST_CALL), (W2A.DELIV_FUNC, W2A.DELIV_CALL)):
                at[a] = (1, f, next(self.cs.disasm(mc.read(a, 8), a)))
        for f in sorted(funcs | (set(self.handlers) | {W2A.PLAY_FIXTURE} if days else set())):
            lev = 2 if f in self.handlers or f == W2A.PLAY_FIXTURE else 3
            for i in self.calls(f, f + self.sizes[f]):
                at.setdefault(i.address, (lev, f, i))
        self.at = {}
        for a, (lev, f, i) in at.items():
            t = None
            if i.op_str.startswith('0x'):
                t = int(i.op_str, 16)
                if not self.step(lev, f, t):
                    continue
            self.at[a] = (lev, f, i.address + i.size, t, i.operands[0])
        self.rets = {x[2] for x in self.at.values()}
        for a in sorted(set(self.at) | self.rets):
            mc.uc.hook_add(UC_HOOK_CODE, self.hook, begin=a, end=a)
        mc.uc.ctl_flush_tb()

    def calls(self, a, end):
        return [i for i in self.cs.disasm(self.mc.read(a, end - a), a) if i.mnemonic == 'call']

    def step(self, lev, f, t):
        """Is a call of t from f a step? At the top level of 0043e360 and for
        the slot handlers every callee that is game code; elsewhere the size decides."""
        if t in W2A.STUBS or t in w1a_steps.THUNKS or t not in self.run.entries:
            return False
        if self.mc.read(t, 2) == b'\xff\x25':    # an import's jump
            return False
        if lev <= 1:
            return True
        return t in self.big or self.sizes.get(t, 0) > SMALL

    def hook(self, uc, addr, size, _):
        esp = uc.reg_read(N.REG['ESP'])
        if addr in self.rets:
            while self.open and self.open[-1][1] + 0x200 < esp:      # left by a jump out: must not happen
                raise OracleError(f'a step never returned to {self.open[-1][0]:#x}')
            if self.open and self.open[-1][0] == addr and self.open[-1][1] <= esp:
                self.on_ret(self.open.pop()[2])
        s = self.at.get(addr)
        if s is None:
            return
        lev, f, nxt, t, op = s
        if t is None:
            t = w1a_steps.indirect_target(self.mc, op, self.cs.reg_name)
            if t is None or not self.step(lev, f, t):
                return
        self.count[addr] += 1
        tok = self.on_call(lev, f, addr, t, self.count[addr], esp)
        if tok is not None:
            self.open.append((nxt, esp, tok))


# -- plan ----------------------------------------------------------------------
class Plan(Run):
    def __init__(self, name):
        self.frames = []
        super().__init__(name)

    def _edge(self, uc, cur, prev, _):
        a = cur.pc
        if a in self.blocks:
            return
        self.blocks.add(a)
        if self.frames:
            w = where.where(a)
            f = w[0] if w else 0
            for fr in self.frames:
                fr['new'][f] += 1


def plan():
    r = Plan('chosen')
    out = {'build': [], 'days': []}

    def on_call(lev, f, a, t, n, esp):
        fr = {'k': [lev, a, t, n], 'day': r.phase.startswith('day'), 'new': collections.Counter(), 'at': len(r.frames),
              't': time.time()}
        r.frames.append(fr)
        return fr

    def on_ret(fr):
        assert r.frames.pop() is fr, 'calls out of order'
        if fr['new']:
            out['days' if fr['day'] else 'build'].append(
                fr['k'] + [fr['at'], round(time.time() - fr['t'], 2), {f'{f:08x}': n for f, n in fr['new'].items()}])
    s = Sites(r, set(read_json('expand.json')['expand']), on_call, on_ret)
    # days are counted from `setup`, where the recordings of the day loop start
    base = {}
    old = r.snapshot

    def snapshot(name, cpu=None):
        old(name, cpu)
        if name == 'setup':
            base.update(s.count)
            s.count.clear()
            r.blocks.clear()
            r.mc.uc.ctl_flush_tb()
    r.snapshot = snapshot
    r.stop_name = 'simulated'
    r.go()
    write_json('plan.json', dict(out, same=r.same, counts={'build': {str(k): v for k, v in base.items()},
                                                           'days': {str(k): v for k, v in s.count.items()}},
                                 seconds=round(time.time() - r.t0, 1), open_left=len(s.open)))
    print(json.dumps({'same': r.same, 'build': len(out['build']), 'days': len(out['days']), 'open_left': len(s.open),
                      'seconds': round(time.time() - r.t0, 1)}))


# -- record --------------------------------------------------------------------
def diff_ranges(a, b, exact=gstate.diff_ranges):
    """gstate's change list; where a step fills megabytes of new blocks, at
    128-byte grain (else a million ranges in the header)."""
    out = exact(a, b)
    return out if len(out) < 20000 else exact(a, b, 128)


gstate.diff_ranges = diff_ranges


class Recorder(W2A.Recorder):
    """w2a_steps' recorder with the digest of every recorded state in the index."""

    def snap(self):
        """Regions and file buffers equal to a kept snapshot's share its
        object: the open steps and the last record hold one copy."""
        s = super().snap()
        for o in [f['snap'] for f in reversed(self.frames) if f['snap']] + ([self.prev] if self.prev else []):
            for r, b in s['mem'].items():
                if b is not o['mem'][r] and b == o['mem'][r]:
                    s['mem'][r] = o['mem'][r]
            for f, x in s['files'].items():
                if f in o['files'] and x['data'] == o['files'][f]['data']:
                    x['data'] = o['files'][f]['data']
        return s

    def write(self, cur, meta):
        k = super().write(cur, meta)
        self.index[-1]['digest'] = digest(cur)
        return k


def wanted(name, cap):
    """The calls to record: f(level, call, nth) -> bool."""
    if name == 'cmd4':
        return lambda lev, a, n: lev == 1 or n == 1
    if name == 'end':
        return lambda lev, a, n: lev == 1 or n <= 3
    p = read_json('plan.json')
    new = {(k[1], k[3]) for k in p['days' if name == 'later' else 'build']}
    if name == 'setup':
        return lambda lev, a, n: lev == 1 or n == 1 or (a, n) in new
    if name == 'later':
        return lambda lev, a, n: (a, n) in new
    return lambda lev, a, n: lev < 2 or n <= cap


def begin(name, days, early=False):
    r = Run('chosen' if early else {'setup': 'chosen', 'whole': 'chosen', 'cmd4': 'booted', 'end': 'simulated'}.get(name, 'setup'))
    r.stop_name = {'end': 'final', 'cmd4': 'server_db', 'setup': 'setup', 'days': 'days', 'later': 'simulated', 'whole': 'final'}[name]
    r.stop_days = days if name == 'days' else None
    return r


def sites(name, r, on_call, on_ret):
    if name == 'cmd4':
        return Sites(r, set(CMD4), on_call, on_ret, days=False, top=N.NEW_GAME, part=(0, code_end(N.NEW_GAME)))
    ex = set(read_json('expand.json')['expand'])
    if name == 'end':
        return Sites(r, ex, on_call, on_ret, days=False, part=(N.AFTER_LOOP, code_end(BUILD)))
    return Sites(r, ex, on_call, on_ret, build=name == 'setup', days=name != 'setup')


def record(name, days, cap):
    t0 = time.time()
    r = begin(name, days)
    mc = r.mc
    rec = Recorder(path(name), cap, lean=True)
    rec.mc = mc
    want = (lambda *_: True) if name == 'whole' else wanted(name, cap)

    def on_call(lev, f, a, t, n, esp):
        if not want(lev, a, n):
            return None
        if name in ('setup', 'cmd4', 'end') and lev > 1:
            lev = len(rec.frames) + 1
        rec.passno = r.rounds if r.phase.startswith('day') else len(r.log['steps'])
        args = list(struct.unpack('<6I', mc.read(esp, 24)))
        regs = {x: mc.uc.reg_read(N.REG[x.upper()]) for x in W2A.REGS}
        meta = rec.pre_meta(lev, f, a, t, regs, esp, args)
        meta['nth'], meta['phase'] = n, r.phase
        return rec.open(meta)

    def on_ret(fr):
        rec.close(fr, mc.uc.reg_read(N.REG['EAX']))
    first = {'kind': 'start', 'pass': 0, 'date': list(w0.date(mc)), 'game': r.game}
    if name == 'whole':
        whole_step(r, rec, first)
        s = None
    else:
        started = [False]
        if name in ('setup', 'cmd4'):
            def on_first(lev, f, a, t, n, esp):
                if not started[0]:
                    started[0] = True
                    rec.write(rec.snap(), first)
                return on_call(lev, f, a, t, n, esp)
            s = sites(name, r, on_first, on_ret)
        else:
            rec.write(rec.snap(), first)
            s = sites(name, r, on_call, on_ret)
    r.go()
    end = rec.snap()
    rec.write(end, {'kind': 'end', 'pass': r.rounds, 'date': list(w0.date(mc))})
    res = {'save': name, 'from': r.start_name, 'to': r.stop_name, 'same_as_A': r.same, 'cap': cap, 'days': days,
           'handlers': {f'{f:08x}': list(v) for f, v in sorted(s.handlers.items())} if s and name in ('days', 'later') else {},
           'sites': len(s.at) if s else 1, 'digest': digest(end), 'records': len(rec.index),
           'steps': sum(1 for x in rec.index if x['kind'] == 'post'),
           'mb': round(sum(x['file_bytes'] for x in rec.index) / 2**20, 1),
           'replay_mismatch': rec.mismatch, 'open_frames': len(rec.frames), 'snapshots': rec.n_snap,
           'seconds': round(time.time() - t0, 1), 'peak_mb': W2A.peak_mb(),
           'noops': [[c, e, n] for (c, e), n in sorted(rec.noops.items())]}
    with open(os.path.join(path(name), 'index.json'), 'w') as f:
        json.dump({'result': res, 'records': rec.index}, f, indent=1)
    print(json.dumps({k: v for k, v in res.items() if k not in ('noops', 'handlers')}, default=str))


def whole_step(r, rec, first):
    """0043e360(0), called by GAME's slot 3, as one step."""
    uc, mc, tok = r.mc.uc, r.mc, []
    game = GAME_SLOT3
    call = next(i for i in capstone().disasm(mc.read(game, where.where(game)[2]), game)
                if i.mnemonic == 'call' and i.op_str == hex(BUILD))

    def hook(uc_, addr, size, _):
        esp = uc.reg_read(N.REG['ESP'])
        if addr != call.address:
            if tok:
                rec.close(tok.pop(), uc.reg_read(N.REG['EAX']))
            return
        rec.write(rec.snap(), first)
        args = list(struct.unpack('<6I', mc.read(esp, 24)))
        regs = {x: uc.reg_read(N.REG[x.upper()]) for x in W2A.REGS}
        tok.append(rec.open(rec.pre_meta(0, game, call.address, BUILD, regs, esp, args)))
    for a in (call.address, call.address + call.size):
        uc.hook_add(UC_HOOK_CODE, hook, begin=a, end=a)
    uc.ctl_flush_tb()


def again(name, every, days):
    """Run the original again and compare the digest at every `every`th record.
    The first recording's index says which calls have records (a call without
    effect has none): they are found by call address and count. For the day
    loop this run starts from `chosen`, not `setup`: a different way there."""
    r = begin(name, days, name in ('days', 'later'))
    mc = r.mc
    recs = read_json(os.path.join(name, 'index.json'))['records']
    pre = {(x['call'], x['nth']): x['n'] for x in recs if x['kind'] == 'pre'}
    post = {x['pre']: x['n'] for x in recs if x['kind'] == 'post'}
    seen, checked, bad = [], [], []

    def check(n):
        seen.append(n)
        if n % every == 0:
            checked.append(n)
            if digest(gstate.freeze_files(mc.snapshot())) != recs[n]['digest']:
                bad.append(n)

    def on_call(lev, f, a, t, n, esp):
        k = pre.get((f'{a:08x}', n)) if name not in ('days', 'later') or r.phase.startswith('day') else None
        if k is None:
            return None
        check(k)
        return k
    s = sites(name, r, on_call, lambda k: check(post[k]))
    old = r.snapshot

    def snapshot(state, cpu=None):
        old(state, cpu)
        if state == 'setup':                     # the recording counts the calls from here
            s.count.clear()
    r.snapshot = snapshot
    r.go()
    end = digest(gstate.freeze_files(mc.snapshot())) == recs[-1]['digest']
    n = sum(1 for x in recs if x['kind'] in ('pre', 'post'))
    print(json.dumps({'name': name, 'points': n, 'points_seen': len(seen), 'in_order': seen == sorted(seen),
                      'digests_compared': len(checked), 'differ': bad, 'end_same': end, 'sites': len(s.at)}))
    return not bad and end and len(seen) == n


# -- verify --------------------------------------------------------------------
def replay(name, plant=None):
    """Replay a recording: digests of all states, the end against sample A."""
    d = path(name)
    with open(os.path.join(d, 'index.json')) as f:
        idx = json.load(f)
    st, bad = gstate.empty(), []
    for x in idx['records']:
        h, pay = gstate.read(os.path.join(d, x['file']))
        if plant and plant[0] == x['n']:
            pay = bytearray(pay)
            if plant[1] == 'file':
                h['files'][0][3] += 1
            else:
                q = next(q for q in h['ranges'] if q[0] == plant[1])
                pay[q[3] + q[2] // 2] ^= 0x20
            pay = memoryview(pay)
        gstate.apply(st, h, pay)
        got = digest(st)
        if got != x['digest']:
            bad.append([x['n'], sorted(k for k in x['digest'] if got.get(k) != x['digest'][k])])
    out = {'name': name, 'records': len(idx['records']), 'digests_differ': bad[:5], 'n_differ': len(bad)}
    ref = {'end': 'final', 'cmd4': 'server_db', 'setup': 'setup', 'later': 'simulated', 'whole': 'final'}.get(name)
    if ref:
        out['end_differs_from_' + ref] = gstate.same(gstate.freeze_files(N.load(SRC, ref)), st)
    return out


def plants(name):
    with open(os.path.join(path(name), 'index.json')) as f:
        n = len(json.load(f)['records'])
    out = []
    for reg in ('heap', 'data', 'file'):
        for k in range(n - 1, -1, -1):
            h, _ = gstate.read(os.path.join(path(name), f'{k:04d}.cmgs'))
            if h['files'] if reg == 'file' else any(q[0] == reg for q in h['ranges']):
                break
        r = replay(name, (k, reg))
        out.append(dict(r, planted=[reg, k]))
        print(json.dumps(out[-1]), flush=True)
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('mode', choices=('tree', 'expand', 'plan', 'record', 'verify', 'again', 'check'))
    ap.add_argument('--name', default='setup', choices=('setup', 'days', 'later', 'whole', 'cmd4', 'end'))
    ap.add_argument('--ports', help='expand: a file of ported addresses (w2s_steps.js --list-ports)')
    ap.add_argument('--expand', type=int, default=1500, help='expand: bytes')
    ap.add_argument('--days', type=int, default=3)
    ap.add_argument('--cap', type=int, default=16, help='days: calls recorded per call site (level 2 and up)')
    ap.add_argument('--every', type=int, default=10, help='again: compare every Nth record')
    ap.add_argument('--out-root', help='default copy/game-oracle/w2c/steps')
    a = ap.parse_args()
    # macOS keeps freed large blocks; the snapshots of a growing heap never fit
    # them again (2.3 GB after 160 snapshots, 0.5 GB with this). Read at start-up.
    if sys.platform == 'darwin' and 'MallocLargeCache' not in os.environ:
        os.execve(sys.executable, sys.orig_argv, dict(os.environ, MallocLargeCache='0'))
    global ROOT
    if a.out_root:
        ROOT = os.path.abspath(a.out_root)
    if a.mode == 'tree':
        tree()
    elif a.mode == 'expand':
        expand(a.ports, a.expand)
    elif a.mode == 'plan':
        plan()
    elif a.mode == 'record':
        record(a.name, a.days, a.cap)
    elif a.mode == 'again':
        if a.name == 'whole':
            ap.error('again: not for whole')
        sys.exit(0 if again(a.name, a.every, a.days) else 1)
    elif a.mode == 'verify':
        r = replay(a.name)
        print(json.dumps(r, indent=1))
        sys.exit(1 if r['n_differ'] or any(v for k, v in r.items() if k.startswith('end_')) else 0)
    else:
        plants(a.name)


if __name__ == '__main__':
    main()
