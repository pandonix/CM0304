"""W2c survey: the original's new-game path in Unicorn.

What runs (docs/game-w2c.md):

  boot     w0.boot(): static initializers, class registrations, every
           non-UI process's slot 1.
  intro    00440300 on GAME, as the intro screen's slot 5 (0049fd20) calls
           it: looks for config\\auto_setup.cfg, finds none and clears
           GAME+0x108 (the constructor leaves 1).
  menu     0043f750(1) on GAME, as the main menu's handler 00493780 calls
           it: sets the pending command GAME+0x128 = 4.
  cmd4     passes of the main loop until the command has run: 0043f750(0)
           loads server_db (0074a2f0), builds the rule groups (007aff50)
           and opens the league screen (0048e180, UI: stepped over here).
  leagues  what the league screen writes before its last button's handler
           004f17a0 calls 0043e360(1): the selected rule groups
           (007a6d40), +0x15 (foreground), the lowest division (+6 of the
           group's settings) and GAME's start date and nation (00435380,
           the date from 004efef0). The widgets themselves do not run.
  cmd5     passes of the main loop until 0043e360(0) has run: seeds,
           people_db, every manager's setup, then its own day loop from
           the database date to the start date.

The defaults of every input the user would give are in CONFIG; what the
option screens write is not simulated (GAME keeps what its slot 1 set).

States: copy/game-oracle/w2c/<tag>/<name>.state, the format of w0.py's
loaded.state (zlib(pickle(GameVM.snapshot() + 'game'))). A state taken
inside 0043e360 has two more keys, 'cpu' (registers) and 'todo' (the calls
left of this main-loop pass), and can only be continued by this script.

Function coverage: Unicorn's edge hook fires when a new pair of blocks is
linked, so each block is seen the first time it runs, at almost no cost;
the functions entered are those whose first byte starts such a block.

  P=copy/venv-oracle/bin/python
  $P -I tools/game-oracle/w2c_new.py run   --tag A [--minutes 50]
  $P -I tools/game-oracle/w2c_new.py resume --tag A [--minutes 50]
  $P -I tools/game-oracle/w2c_new.py cmp   --tag A --other B --name final
  $P -I tools/game-oracle/w2c_new.py check --tag A
  $P -I tools/game-oracle/w2c_new.py save  --tag A      (save, then load in a fresh machine)
  $P -I tools/game-oracle/w2c_new.py day   --tag A      (advance one more day)
"""
import argparse
import collections
import json
import os
import pickle
import struct
import sys
import time
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import gamevm                                    # noqa: E402
from gamevm import machine, OracleError          # noqa: E402
import heapdiff                                  # noqa: E402
import w0                                        # noqa: E402
import where                                     # noqa: E402
from unicorn import UC_HOOK_CODE, UC_HOOK_EDGE_GENERATED, UcError   # noqa: E402
from unicorn import x86_const as X               # noqa: E402

OUT = os.path.join(gamevm.OUT, 'w2c')
AUTO_SETUP = 0x00440300                          # start-up: the unattended new game, if configured
NEW_GAME, BUILD = 0x0043f750, 0x0043e360         # commands 4 and 5
# 0043f750(0) ends by opening the league screen (0048e180) in client 0's window.
# Without a client the original reads address 0x14; the UI part is stepped over.
# 0043e360 does the same with client 0's window at its end (004966d0).
SCREEN_STEPS = {0x0043f99a: 0x0043f81f, 0x0043ed6f: 0x0043ed77}
GROUP_SELECT = 0x007a6d40                        # RULE_GROUP: selected on/off
START_DATE = 0x004efef0                          # start date of a group's season
GAME_START = 0x00435380                          # GAME: start date, index, nation
SAVE_GAME = 0x0043cda0
PROGRESS = 0x00437ba0                            # called after every step of 0043e360
DAY_LOOP = 0x0043eb10                            # head of 0043e360's own day loop
AFTER_LOOP = 0x0043ebba
STRING_VT, SHORT_DATE_VT = 0x00ab53f8, 0x00ab53bc
RGM_ID = 0x00d0d30c

# The plain new game: the leagues of the saves 222 and 2003-240, so that the
# result can be set beside real saves. index is the rule group's index.
CONFIG = {'groups': {30: {'lowest': 0, 'foreground': 0}}, 'start_group': 30}

GP = ('EAX', 'EBX', 'ECX', 'EDX', 'ESI', 'EDI', 'EBP', 'ESP', 'EIP', 'EFLAGS', 'FPCW', 'FPSW', 'FPTAG')
FP = tuple(f'FP{i}' for i in range(8))
REG = {n: getattr(X, 'UC_X86_REG_' + n) for n in GP + FP}


class Paused(Exception):
    pass


class Runner:
    def __init__(self, tag, minutes):
        self.dir = os.path.join(OUT, tag)
        os.makedirs(self.dir, exist_ok=True)
        self.t0 = time.time()
        self.deadline = self.t0 + 60 * minutes
        self.log = {'tag': tag, 'config': CONFIG, 'days': [], 'steps': [], 'states': {}}
        self.funcs = {}                 # entry -> phase of the first entry
        self.blocks = set()
        self.phase = 'boot'
        self.step = 0
        self.todo = []
        self.game = 0
        self.stop_at = None
        self.last_day = None
        self.pass_at = None
        self.entries = set(where.table()[0])

    # -- machine ----------------------------------------------------------
    def attach(self, mc):
        self.mc = mc
        uc = mc.uc
        uc.hook_add(UC_HOOK_EDGE_GENERATED, self._edge, begin=0x401000, end=0xab5000)
        for a in SCREEN_STEPS:
            uc.hook_add(UC_HOOK_CODE, self._ui, begin=a, end=a)
        uc.hook_add(UC_HOOK_CODE, self._progress, begin=PROGRESS, end=PROGRESS)
        uc.hook_add(UC_HOOK_CODE, self._day, begin=DAY_LOOP, end=DAY_LOOP)
        uc.hook_add(UC_HOOK_CODE, self._after, begin=AFTER_LOOP, end=AFTER_LOOP)
        uc.ctl_flush_tb()

    def _edge(self, uc, cur, prev, _):
        a = cur.pc
        if a not in self.blocks:
            self.blocks.add(a)
            if a in self.entries:
                self.funcs[a] = self.phase

    def _ui(self, uc, addr, size, _):
        self.log.setdefault('ui_skipped', []).append(hex(addr))
        uc.reg_write(REG['EIP'], SCREEN_STEPS[addr])

    def _progress(self, uc, addr, size, _):
        if self.phase.startswith('build'):
            ret = self.mc.u32(uc.reg_read(REG['ESP']))
            tag = uc.reg_read(REG['FPTAG'])
            self.log['steps'].append([hex(ret), round(time.time() - self.t0, 1), self.mc.brk - machine.HEAP, hex(tag)])
            print(f'  step at {ret:#x} x87 tag {tag:#x} {time.time() - self.t0:.1f}s heap {(self.mc.brk - machine.HEAP) >> 20} MB', flush=True)
            self.phase = f'build@{ret:x}'

    def _day(self, uc, addr, size, _):
        if self.pass_at == addr:
            self.pass_at = None
            return
        d = w0.date(self.mc)
        if d[:2] != self.last_day:
            first = self.last_day is None
            self.last_day = d[:2]
            self.phase = f'day{d[0]}'
            self.log['days'].append([d[0], d[1], round(time.time() - self.t0, 1), self.mc.brk - machine.HEAP,
                                     len(self.funcs)])
            print(f'  day {d[0]} {time.time() - self.t0:.1f}s functions {len(self.funcs)}', flush=True)
            if first:
                self.want('setup')
            elif time.time() > self.deadline:
                self.want('pause')

    def _after(self, uc, addr, size, _):
        if self.pass_at == addr:
            self.pass_at = None
            return
        self.phase = 'build-end'
        self.want('simulated')

    def want(self, name):
        self.stop_at = name
        self.mc.uc.emu_stop()

    def snapshot(self, name, cpu=None):
        st = self.mc.snapshot()
        st['game'] = self.game
        if cpu:
            st['cpu'], st['todo'] = cpu, list(self.todo)
        blob = zlib.compress(pickle.dumps(st, protocol=5), 1)
        with open(os.path.join(self.dir, name + '.state'), 'wb') as f:
            f.write(blob)
        self.log['states'][name] = {'mb': round(len(blob) / 2**20, 1), 'date': w0.date(self.mc),
                                    'digest': heapdiff.digest(st), 'mid': bool(cpu),
                                    'at': round(time.time() - self.t0, 1)}
        print('state', name, self.log['states'][name]['mb'], 'MB', flush=True)
        self.save_log()

    def save_log(self):
        rows = where.table()[1]
        info = {r[0]: r for r in rows}
        with open(os.path.join(self.dir, 'run.pickle'), 'wb') as f:
            pickle.dump({'funcs': self.funcs, 'blocks': self.blocks, 'phase': self.phase, 'last_day': self.last_day,
                         'log': self.log, 'elapsed': time.time() - self.t0}, f)
        with open(os.path.join(self.dir, 'functions.tsv'), 'w') as f:
            f.write('entry\tname\tbytes\tfirst\n')
            for a, ph in sorted(self.funcs.items()):
                f.write(f'{a:08x}\t{info[a][1]}\t{info[a][2]}\t{ph}\n')
        self.log['imports'] = dict(self.mc.called.most_common())
        self.log['files'] = sorted({f'{k[0]} {k[1] if k[0] == "fopen" else ""} {k[-1] if k[0] == "fopen" else k[1]}'
                                    for k in self.mc.vfs.log})
        with open(os.path.join(self.dir, 'run.json'), 'w') as f:
            json.dump(self.log, f, indent=1, default=str)

    # -- calls that can be paused ----------------------------------------
    def cpu(self):
        return {n: self.mc.uc.reg_read(REG[n]) for n in GP + FP}

    def set_cpu(self, r):
        """Registers of a paused state, read back to be sure. (The
        emulator starts with every x87 tag "valid, zero", 0x5555, so the
        tags are never all empty; that is no leak of the original.)"""
        uc = self.mc.uc
        for n in GP + FP:
            if n != 'EIP':
                uc.reg_write(REG[n], r[n])
        for n in GP + FP:
            if n != 'EIP' and uc.reg_read(REG[n]) != r[n]:
                raise OracleError(f'register {n} not restored: {uc.reg_read(REG[n])} for {r[n]}')

    def drive(self, pc):
        """Run from pc to the sentinel, taking the states the hooks ask for."""
        uc, mc = self.mc.uc, self.mc
        while True:
            mc.fault = None
            self.stop_at = None
            try:
                uc.emu_start(pc, machine.SENTINEL, count=0)
            except UcError as e:
                raise OracleError(f'{uc.reg_read(REG["EIP"]):#x}: {mc.fault or e}') from None
            if mc.fault:
                raise OracleError(f'{uc.reg_read(REG["EIP"]):#x}: {mc.fault}')
            pc = uc.reg_read(REG['EIP'])
            if pc == machine.SENTINEL:
                return uc.reg_read(REG['EAX'])
            if not self.stop_at:
                raise OracleError(f'stopped at {pc:#x} for no known reason')
            name = self.stop_at
            self.snapshot(name, self.cpu())
            if name == 'pause':
                raise Paused(pc)
            self.pass_at = pc

    def call(self, addr, args=(), ecx=0):
        """Machine.call's entry conditions, then drive()."""
        mc, uc = self.mc, self.mc.uc
        if addr in self.entries:
            self.funcs.setdefault(addr, self.phase)
        if mc.cpu_dirty:
            uc.context_restore(mc.cpu_clean)
            mc.cpu_dirty = False
        sp = machine.STACK + machine.STACK_SIZE - 0x100
        for a in reversed(args):
            sp -= 4
            mc.w32(sp, a & 0xffffffff)
        sp -= 4
        mc.w32(sp, machine.SENTINEL)
        for n in ('EAX', 'EBX', 'ESI', 'EDI', 'EBP', 'EDX'):
            uc.reg_write(REG[n], 0)
        uc.reg_write(REG['ECX'], ecx)
        uc.reg_write(REG['FPCW'], 0x027f)
        uc.reg_write(REG['ESP'], sp)
        return self.drive(addr)

    def loop_until(self, done, max_passes=50):
        """Passes of the main loop (w0.main_loop_step's order and rules)."""
        for n in range(max_passes):
            if not self.todo:
                if done():
                    return n
                self.todo = self.pass_calls()
            while self.todo:
                f, ecx = self.todo.pop(0)
                r = machine.s32(self.call(f, [], ecx=ecx))
                if 0 < r < 3 and f != w0.KERNEL_DELIVER:
                    self.todo = []
        raise OracleError('main loop: command did not run')

    def pass_calls(self):
        mc = self.mc
        procs, vt = w0.processes(mc), w0.vtable_names()
        out = []
        for i in sorted(procs):
            p = procs[i]
            if i == 0:
                out.append((w0.KERNEL_DELIVER, p - 0x1c))
            elif vt.get(mc.u32(p), '?') not in w0.UI_PROCESSES:
                out.append((mc.u32(mc.u32(p) + 0xc), p))
        return out

    # -- the new game ------------------------------------------------------
    def groups(self):
        mc = self.mc
        g = w0.processes(mc)[mc.u8(RGM_ID)]
        get = mc.u32(mc.u32(g + 0xc) + 0x24)
        return [mc.call(get, [i], ecx=g + 0xc)[0] for i in range(mc.u8(g + 0x14))]

    def choose(self):
        """The league screen's writes (004f2160, 004f16a0, 004f17a0)."""
        mc, game = self.mc, self.game
        gs = self.groups()
        listed = [i for i, g in enumerate(gs) if mc.u32(g + 0xc) and not mc.u8(g + 0x58)]
        self.log['groups_total'], self.log['groups_listed'] = len(gs), listed
        if CONFIG['groups'] == 'all':                       # every league, with the screen's default depth
            CONFIG['groups'] = {i: {'lowest': mc.u8(mc.u32(gs[i] + 0x28) + 5), 'foreground': 1} for i in listed}
        for i in listed:
            c = CONFIG['groups'].get(i)
            self.call(GROUP_SELECT, [1 if c else 0], ecx=gs[i])
            mc.w8(gs[i] + 0x15, c['foreground'] if c else 0)
            s = mc.u32(gs[i] + 0x28)
            mc.w8(s + 6, c['lowest'] if c else mc.u8(s + 5))
        for i in CONFIG['groups']:
            if i not in listed:
                raise OracleError(f'group {i} cannot be selected')
        g = gs[CONFIG['start_group']]
        d, s = mc.alloc(0x10), mc.alloc(0x10)
        self.call(0x0097ac30, [], ecx=s)                    # an empty STRING for the date's text
        mc.w32(s, STRING_VT)
        mc.write(d, struct.pack('<IHH', SHORT_DATE_VT, 0, 0x76c))
        self.call(START_DATE, [g, d, s])
        self.log['start_date'] = [mc.u16(d + 4), mc.u16(d + 6)]
        self.call(GAME_START, [listed.index(CONFIG['start_group']), d, mc.u32(g + 0xc)], ecx=game)
        self.call(0x0097acb0, [], ecx=s)
        mc.free(s)
        mc.free(d)

    def run(self):
        mc, procs = w0.boot(self.log)
        self.game = procs[mc.u8(w0.GAME_ID)]
        self.attach(mc)
        self.log['options'] = mc.read(self.game + 0x100, 0x80).hex(' ', 4)
        self.log['boot_s'] = round(time.time() - self.t0, 1)
        self.phase = 'intro'
        self.call(AUTO_SETUP, [], ecx=self.game)
        if mc.u8(self.game + 0x108):
            raise OracleError('auto setup is configured')
        self.phase = 'menu'
        self.call(NEW_GAME, [1], ecx=self.game)
        self.snapshot('booted')
        self.phase = 'cmd4'
        self.loop_until(lambda: mc.u8(self.game + 0x128) == 0)
        self.snapshot('server_db')
        self.phase = 'leagues'
        self.choose()
        self.call(BUILD, [1], ecx=self.game)
        self.snapshot('chosen')
        self.phase = 'build'
        self.finish()

    def finish(self):
        self.loop_until(lambda: self.mc.u8(self.game + 0x128) == 0)
        self.phase = 'done'
        self.snapshot('final')
        self.log['done'] = True

    def resume(self, name='pause'):
        old = pickle.load(open(os.path.join(self.dir, 'run.pickle'), 'rb'))
        st = load(self.dir, name)
        mc = gamevm.GameVM()
        mc.restore(st)
        mc.uc.ctl_flush_tb()
        self.game, self.todo = st['game'], st['todo']
        self.funcs, self.blocks, self.last_day, self.log = old['funcs'], old['blocks'], old['last_day'], old['log']
        self.phase = old['phase']
        self.t0 -= old['elapsed']
        self.log.setdefault('resumed', []).append([name, round(old['elapsed'], 1)])
        mc.called.update(self.log.get('imports') or {})
        self.attach(mc)
        self.set_cpu(st['cpu'])
        self.pass_at = st['cpu']['EIP']
        self.drive(st['cpu']['EIP'])
        while self.todo:
            f, ecx = self.todo.pop(0)
            self.call(f, [], ecx=ecx)
        self.finish()


def load(d, name):
    with open(os.path.join(d, name + '.state'), 'rb') as f:
        return pickle.loads(zlib.decompress(f.read()))


def machine_from(st):
    mc = gamevm.GameVM()
    mc.restore(st)
    mc.uc.ctl_flush_tb()
    return mc


def disk_free(mc, path, avail, total, free):
    """GetDiskFreeSpaceExW: a fixed 40 GB disk with 1 GB free. The save path
    (0097fec0) is the only caller here."""
    for p, n in ((avail, 1 << 30), (total, 40 << 30), (free, 1 << 30)):
        if p:
            mc.write(p, struct.pack('<Q', n))
    return 1


def copy_file(mc, src, dst, fail_if_exists):
    """CopyFileA inside the virtual file system. A source still open for
    writing would depend on stdio's buffering: refused, not guessed."""
    a, b = (machine._cstr(mc, p).decode('latin-1') for p in (src, dst))
    if any(f.writing and mc.vfs.norm(f.path) == mc.vfs.norm(a) for f in mc.files.values()):
        raise OracleError(f'CopyFileA of a file open for writing: {a}')
    data = mc.vfs.read(a)
    if data is None or (fail_if_exists and mc.vfs.exists(b)):
        return 0
    mc.vfs.write(b, data)
    return 1


# Imports gamevm.py does not know, found by this survey: name -> (args, handler)
EXTRA_STDCALL = {'GetDiskFreeSpaceExW': (4, disk_free), 'CopyFileA': (3, copy_file)}


def folder_and_name(mc, game, name):
    """The FOLDER user data\\games and a FILE_NAME, as w0.load() makes them."""
    folder = mc.alloc(0x10)
    mc.call(w0.FOLDER_COPY, [game + 0x11c], ecx=folder)
    mc.write(mc.u32(folder + 4), 'C:\\CM0304\\user data\\games'.encode('utf-16-le') + b'\0\0')
    s = mc.alloc(len(name) + 1)
    mc.write(s, name.encode('latin-1') + b'\0')
    fn = mc.alloc(0x40)
    mc.call(w0.FILE_NAME_FROM, [s], ecx=fn)
    return folder, fn


def facts(mc, game):
    """Counts that must survive a save and a load."""
    out = {'date': w0.date(mc), 'start': mc.read(w0.DB + 0xe0, 5).hex(), 'humans': mc.u32(game + 0xd4)}
    for off in range(0x10, 0x90, 4):                 # DATABASE's tables: a pointer to a pointer to the array
        t = mc.u32(w0.DB + off)
        try:
            a = mc.u32(t)
            n = mc.u32(a + 8)
            if mc.u32(a) >> 16 in range(0xab, 0xd0) and n < 1 << 20:
                out[f'table+{off:#x}'] = n
        except UcError:
            pass
    return out


def sanity_save(d, name):
    """Save the state with the original's save (0043cda0), then load the file
    with the original's load (0043bb30) in a fresh machine."""
    st = load(d, name)
    mc, game, res = machine_from(st), st['game'], {}
    mc.stdcall.update(EXTRA_STDCALL)
    res['before'] = facts(mc, game)
    folder, fn = folder_and_name(mc, game, 'w2cnew')
    t = time.time()
    ok = mc.call_long(SAVE_GAME, [folder, fn, 1, 0, 0], ecx=game)[0] & 0xff
    calls = 1
    while ok and mc.u8(game + 0x128) == 2 and calls < 200:
        ok = mc.call_long(SAVE_GAME, [0, 0, 0, 0, 0], ecx=game)[0] & 0xff
        calls += 1
    files = {k: len(v) for k, v in mc.vfs.overlay.items() if 'w2cnew' in k}
    res['save'] = {'ok': ok, 'calls': calls, 'seconds': round(time.time() - t, 1), 'files': files}
    key = next((k for k in files if k.endswith('.cm4')), None)
    print(json.dumps(res['save']), flush=True)
    if not key:
        return res
    data = mc.vfs.overlay[key]
    with open(os.path.join(d, name + '.cm4'), 'wb') as f:
        f.write(data)
    del mc
    mc, procs = w0.boot({})
    mc.vfs.overlay[key] = data
    game = procs[mc.u8(w0.GAME_ID)]
    folder, fn = folder_and_name(mc, game, 'w2cnew')
    t, first, calls = time.time(), 1, 0
    while calls < 10:
        r = mc.call_long(w0.LOAD_GAME, [folder, fn, first, 0], ecx=game)[0] & 0xff
        calls, first = calls + 1, 0
        if not r:
            break
    res['load'] = {'calls': calls, 'seconds': round(time.time() - t, 1), 'pending': mc.u8(game + 0x128)}
    res['after'] = facts(mc, game)
    res['same'] = res['after'] == res['before']
    return res


def sanity_day(d, name):
    """One day from the state with w0.py's day advance."""
    st = load(d, name)
    mc = machine_from(st)
    res = w0.continue_one_day(mc, st['game'])
    end = mc.snapshot()
    end['game'] = st['game']
    res['digest'] = heapdiff.digest(end)
    return res


def compare(a, b):
    d = heapdiff.diff(a, b)
    bases = {'data': gamevm.DATA_LO, 'heap': machine.HEAP, 'stack': machine.STACK, 'teb': machine.TEB}
    return d['equal'], heapdiff.describe(d, a, bases)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('step', choices=('run', 'resume', 'cmp', 'check', 'save', 'day'))
    ap.add_argument('--tag', default='A')
    ap.add_argument('--other')
    ap.add_argument('--name', default='final')
    ap.add_argument('--minutes', type=float, default=50)
    ap.add_argument('--all', action='store_true', help='every selectable league instead of CONFIG (coverage sample)')
    a = ap.parse_args()
    if a.all:
        CONFIG['groups'] = 'all'
    d = os.path.join(OUT, a.tag)
    if a.step in ('run', 'resume'):
        r = Runner(a.tag, a.minutes)
        try:
            (r.run if a.step == 'run' else lambda: r.resume(a.name if a.name != 'final' else 'pause'))()
        except Paused as e:
            print('paused at', e)
        except OracleError as e:
            r.log['stopped'] = str(e)
            r.log['backtrace'] = [f'{x:#x} {(where.where(x) or (0, "?"))[1]}' for x in r.mc.backtrace(30)]
            r.log['stop_date'] = w0.date(r.mc)
            r.save_log()
            print('STOPPED', e, r.phase, w0.date(r.mc), *r.log['backtrace'], sep='\n  ')
            sys.exit(2)
        r.save_log()
        print(json.dumps({'functions': len(r.funcs), 'seconds': round(time.time() - r.t0, 1),
                          'date': w0.date(r.mc), 'peak_heap_mb': r.mc.peak >> 20}))
    elif a.step in ('save', 'day'):
        res = (sanity_save if a.step == 'save' else sanity_day)(d, a.name)
        with open(os.path.join(d, f'sanity-{a.step}.json'), 'w') as f:
            json.dump(res, f, indent=1, default=str)
        print(json.dumps(res, default=str))
    elif a.step == 'cmp':
        eq, lines = compare(load(d, a.name), load(os.path.join(OUT, a.other), a.name))
        print('equal' if eq else 'DIFFERENT', *lines, sep='\n  ')
        sys.exit(0 if eq else 1)
    else:
        s, t = load(d, a.name), load(d, a.name)
        same, _ = compare(s, t)
        heap = bytearray(t['mem']['heap'])
        heap[len(heap) // 2] ^= 1
        t['mem']['heap'] = bytes(heap)
        found, lines = compare(s, t)
        print('unchanged equal:', same, '| planted byte reported:', not found, lines)
        sys.exit(0 if same and not found else 1)


if __name__ == '__main__':
    main()
