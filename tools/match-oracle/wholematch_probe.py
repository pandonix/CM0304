"""Probe: does the original whole-match engine run in Unicorn?

Builds a MATCH from the original constructors (MATCH, balls, officials,
teams, managers, physios, 23 MATCH_PLAYERs a side), fills in what the
lineup and database code would have written (see WorldWM below), runs the
original match start (008d7b40, which runs setup_for_kickoff for every
player) and then the driver (008d88f0) for a number of ticks.

The MATCH constructor's event handler (commentary text config) is skipped;
see SKIP. Players get random attributes; each side plays a shipped .tac
tactic read with the original reader. Pitch, crowd and weather are the
defaults the original uses when a fixture names no stadium.

Imports: MSVCR71 functions not in machine.CRT return 0 (they are logged;
in a full run only time/srand/rand from the RANDOM constructor, which is
reseeded, and __dllonexit). qsort, bsearch, _CIpow, _CIasin, modf and
__RTDynamicCast run as the real msvcr71.dll code shipped with the game.
Any other import stops the run. It reports every import called, how far
the driver got, the score, and optionally writes frames (state.js FRAME).

  copy/venv-oracle/bin/python -I tools/match-oracle/wholematch_probe.py [ticks|-1] [seed] [--frames out.json]
"""
import argparse
import collections
import json
import os
import random
import struct
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from unicorn import UC_HOOK_CODE
from unicorn.x86_const import UC_X86_REG_EAX, UC_X86_REG_EIP, UC_X86_REG_ESP

import machine
from machine import Machine, OracleError
from pe import PE
from oracle_lib import World
from groups_m2 import POOL, NAMES, randomize_person

MATCH_SIZE = 0xa0f88
RANDOM_AT = 0x427b8
TABLES_LOADED = 0x00d16a63    # byte: nonzero makes match start load the .mdt files
ENGINE_ON = 0x00d16867        # byte: the driver returns at once while it is 0 (1 in the image)
DRIVER_LOOP = 0x008d8932      # head of the driver's per-tick loop

STADIUM_VT = 0x00c31660
PHYSIO_VT = 0x00c33e88
TACTICS = ('4-4-2.tac', '4-4-2.tac')

CALLED = collections.Counter()


def _module_name(mc, h, buf, n, *_):
    b = b'C:\\CM0304\\cm0304.exe\0'
    mc.write(buf, b[:n])
    return len(b) - 1


# Win32 APIs are stdcall: the callee pops its arguments. name -> (argument
# count, handler). Calling one not listed here stops the probe, so each new
# one is looked at before it gets a stand-in.
STDCALL = {
    'GetModuleFileNameA': (3, _module_name),
}


# Original functions the probe does not run: address -> (eax, bytes the
# callee pops, why). Each is presentation, not simulation.
SKIP = {
    0x008e50b0: (1, 0, 'MATCH_EVENT_HANDLER reads the match-events text config file'),
}
SKIPPED = collections.Counter()


MSVCR = os.path.join(machine.ROOT, 'copy', 'cm0304-4.1.0-from-iso', 'install', 'msvcr71.dll')
# CRT functions that run as the real msvcr71.dll code (the DLL that ships
# with the game), because their exact behaviour matters to the simulation:
# qsort is not stable, so the order of equal keys depends on its algorithm.
REAL_CRT = ('qsort', 'bsearch', '_CIpow', '_CIasin', 'modf', '__RTDynamicCast')
CRT_STUBS = 0x0ef80000        # msvcr71's own imports land here


def dll_exports(pe):
    img = pe.image()
    rva, = struct.unpack_from('<I', pe.data, struct.unpack_from('<I', pe.data, 0x3c)[0] + 4 + 20 + 96)
    (_, _, _, _, _, _, _, nnames, afun, anames, aords) = struct.unpack_from('<IIHHIIIIIII', img, rva)
    out = {}
    for i in range(nnames):
        nrva, = struct.unpack_from('<I', img, anames + 4 * i)
        name = img[nrva:img.index(b'\0', nrva)].decode()
        ordi, = struct.unpack_from('<H', img, aords + 2 * i)
        frva, = struct.unpack_from('<I', img, afun + 4 * ordi)
        out[name] = pe.image_base + frva
    return out


PYFUNCS = 0x0efc0000          # code addresses that run a Python handler


class ProbeMachine(Machine):
    def __init__(self, *a):
        super().__init__(*a)
        self.uc.mem_map(PYFUNCS, 0x1000)
        self.uc.mem_write(PYFUNCS, b'\xcc' * 0x1000)
        self.pyfuncs = {}
        self.uc.hook_add(UC_HOOK_CODE, self._pyfunc, begin=PYFUNCS, end=PYFUNCS + 0xfff)
        crt = PE(MSVCR)
        img = crt.image()
        self.uc.mem_map(crt.image_base, machine.align(len(img)))
        self.uc.mem_write(crt.image_base, bytes(img))
        self.crt_exports = dll_exports(crt)
        # msvcr71's own imports (kernel32): trapped like the exe's.
        n = 0
        for dll, name, iat in crt.imports():
            slot = CRT_STUBS + n * 16
            self.imports[slot] = f'{dll}!{name}'
            self.uc.mem_write(iat, struct.pack('<I', slot))
            n += 1
        self.uc.mem_map(CRT_STUBS, machine.align(n * 16 + 16))
        self.uc.mem_write(CRT_STUBS, b'\xcc' * (n * 16))
        self.uc.hook_add(UC_HOOK_CODE, self._trap_import, begin=CRT_STUBS, end=CRT_STUBS + n * 16)
        self.real_crt = {slot: self.crt_exports[n.split('!')[1]]
                         for slot, n in self.imports.items() if n.split('!')[1] in REAL_CRT}
        # User decision D4: _CIpow gives the result a real x87 gives, not
        # Unicorn's (whose fyl2x / f2xm1 run in host doubles): see groups_p3p.py.
        import groups_p3p
        groups_p3p.install(self.uc)
        for addr in SKIP:
            self.uc.hook_add(UC_HOOK_CODE, self._skip, begin=addr, end=addr)

    def pyfunc(self, handler, pops):
        """A guest-callable address that runs handler(mc, ecx, *stack args)."""
        addr = PYFUNCS + 16 * len(self.pyfuncs)
        self.pyfuncs[addr] = (handler, pops)
        return addr

    def _pyfunc(self, uc, addr, size, _):
        handler, pops = self.pyfuncs[addr]
        from unicorn.x86_const import UC_X86_REG_ECX
        esp = uc.reg_read(UC_X86_REG_ESP)
        ret, = struct.unpack('<I', self.read(esp, 4))
        args = struct.unpack(f'<{pops // 4}I', self.read(esp + 4, pops)) if pops else ()
        eax = handler(self, uc.reg_read(UC_X86_REG_ECX), *args)
        if eax is not None:
            uc.reg_write(UC_X86_REG_EAX, eax & 0xffffffff)
        uc.reg_write(UC_X86_REG_ESP, esp + 4 + pops)
        uc.reg_write(UC_X86_REG_EIP, ret)

    def _skip(self, uc, addr, size, _):
        eax, pops, _why = SKIP[addr]
        SKIPPED[addr] += 1
        esp = uc.reg_read(UC_X86_REG_ESP)
        ret, = struct.unpack('<I', self.read(esp, 4))
        uc.reg_write(UC_X86_REG_EAX, eax)
        uc.reg_write(UC_X86_REG_ESP, esp + 4 + pops)
        uc.reg_write(UC_X86_REG_EIP, ret)

    def _trap_import(self, uc, addr, size, _):
        full = self.imports.get(addr, hex(addr))
        if addr in self.real_crt:
            CALLED[full.split('!')[1]] += 1
            uc.reg_write(UC_X86_REG_EIP, self.real_crt[addr])
            return
        dll, name = full.split('!') if '!' in full else ('', full)
        if dll.upper().startswith('MSVCR') or name in machine.CRT:
            CALLED[name] += 1
            if name not in machine.CRT:          # cdecl: returning 0 keeps the stack right
                machine.CRT[name] = lambda mc, *a: 0
            return super()._trap_import(uc, addr, size, _)
        if name not in STDCALL:
            self.fault = f'import called: {full}'
            uc.emu_stop()
            return
        CALLED[name] += 1
        nargs, handler = STDCALL[name]
        esp = uc.reg_read(UC_X86_REG_ESP)
        ret, = struct.unpack('<I', self.read(esp, 4))
        args = struct.unpack(f'<{nargs}I', self.read(esp + 4, 4 * nargs)) if nargs else ()
        eax = handler(self, *args)
        if eax is not None:
            uc.reg_write(UC_X86_REG_EAX, eax & 0xffffffff)
        uc.reg_write(UC_X86_REG_ESP, esp + 4 + 4 * nargs)
        uc.reg_write(UC_X86_REG_EIP, ret)


class Shim:
    """randomize_person() writes through a recorder; write straight to memory."""
    def __init__(self, mc):
        self.mc = mc
    def i8(self, a, v): self.mc.w8(a, v)
    def i16(self, a, v): self.mc.w16(a, v)
    def i32(self, a, v): self.mc.w32(a, v)


def new(mc, size, ctor=None):
    p = mc.alloc(size)
    if ctor:
        mc.call(ctor, [], ecx=p)
    return p


TACTICS_DIR = os.path.join(machine.ROOT, 'copy', 'cm0304-4.1.0-from-iso', 'install', 'data', 'tactics')


def file_stream(mc, data):
    """A DATA_STREAM over bytes: the original readers call vtable slot +0x18,
    read(buf, n), and byte-swap unless +4 is 1."""
    state = {'pos': 0}
    def read(mc, this, buf, n):
        chunk = data[state['pos']:state['pos'] + n]
        state['pos'] += n
        if len(chunk) < n:
            return 0
        mc.write(buf, chunk)
        return 1
    vt = mc.alloc(0x40)
    bad = mc.pyfunc(lambda mc, this, *a: (_ for _ in ()).throw(OracleError('stream slot')), 0)
    for i in range(16):
        mc.w32(vt + 4 * i, bad)
    mc.w32(vt + 0x18, mc.pyfunc(read, 8))
    st = mc.alloc(0x10)
    mc.w32(st, vt)
    mc.w32(st + 4, 0)
    return st, state


def load_tactic(mc, tactics, name):
    """Read a shipped .tac file into a TACTICS object with the original reader."""
    # A 12-byte file header (".tac" in UTF-16BE and a version word), then
    # the TACTICS record in little-endian order (stream +4 = 1).
    data = open(os.path.join(TACTICS_DIR, name), 'rb').read()[12:]
    st, state = file_stream(mc, data)
    mc.w32(st + 4, 1)
    ok, _ = mc.call(0x008b6af0, [st], ecx=tactics)
    if not ok & 0xff or state['pos'] != len(data):
        raise OracleError(f'TACTICS read failed on {name} at byte {state["pos"]}')
    return state['pos'], len(data)


class WorldWM(World):
    def build(self):
        mc, r = self.mc, self.rng
        mc.w8(TABLES_LOADED, 0)
        mc.call(0x008de690, [], ecx=POOL)          # position-history pool
        m = self.match = mc.alloc(MATCH_SIZE)
        mc.call(0x008de850, [0], ecx=m)            # MATCH::MATCH(false)
        mc.call(0x009748f0, [r.getrandbits(32)], ecx=m + RANDOM_AT + 4)
        mc.w32(m + 0x68, new(mc, 0x3f24, 0x0094c800))   # MATCH_BALL
        mc.w32(m + 0x6c, new(mc, 0x3f24, 0x0094c800))   # MATCH_BALL (second)
        st = new(mc, 0x38)
        mc.w32(st, STADIUM_VT)
        # What 00959310 writes when the fixture names no stadium.
        for off, v in ((8, 1100), (0xc, 750), (0x10, 375), (0x14, 550), (0x18, 1100),
                       (0x20, 15), (0x24, 20000), (0x28, 15000), (0x2c, 5000), (0x30, 20000)):
            mc.w32(st + off, v)
        mc.w32(st + 0x34, m)
        mc.w32(m + 0x7c, st)
        mc.w32(m + 0x78, new(mc, 0x7b0, 0x008c3640))    # referee
        mc.w32(m + 0x70, new(mc, 0x7b0, 0x008c32c0))    # linesmen
        mc.w32(m + 0x74, new(mc, 0x7b0, 0x008c32c0))
        mc.w32(m + 0x80, new(mc, 0x7b0, 0x008c3670))    # stretcher bearers
        mc.w32(m + 0x84, new(mc, 0x7b0, 0x008c3670))
        for off in (0x70, 0x74, 0x78):
            mc.w32(mc.u32(m + off) + 0x68, m)
        sh = Shim(mc)
        self.teams, self.players = [], []
        for t in range(2):
            team = new(mc, 0x63c, 0x00959160)
            mc.w32(m + 0x88 + 4 * t, team)
            self.teams.append(team)
        for t, team in enumerate(self.teams):
            mgr = new(mc, 0xd6c, 0x00958410)
            mc.w32(team + 0x444, mgr)
            phys = new(mc, 0x7b0, 0x008bb8b0)
            mc.w32(phys, PHYSIO_VT)
            mc.w32(team + 0x448, phys)
            for person in (mgr, phys):
                mc.w32(person + 0x68, m)
                mc.w32(person + 0x6c, team)
                mc.w32(person + 0x70, self.teams[1 - t])
                mc.w8(person + 0x74, t)
            mc.w32(team + 0x62c, m)
            mc.w32(team + 0x28, self.teams[1 - t])
            mc.w8(team + 0x27, t)
            mc.w8(team + 0x26, 1 - t)
            mc.w32(team + 0x440, 1000 + t)
            mc.w8(team + 0x564, 11)
            mc.w32(mgr + 0xc, 2000 + t)
            mc.w8(mgr + 0x8e0, 0)                   # captain index
            for i in range(0x30):
                mc.w8(mgr + 0x7bc + i, r.randint(5, 18))
            mc.w32(mgr + 0x8e4, 10)
            self.tactic_read = load_tactic(mc, mgr + 0x8ec, TACTICS[t])
            for j in range(23):
                p = new(mc, 0xcc0, 0x008e9df0)
                mc.w32(team + 0x44c + j * 4, p)
                mc.w32(p + 0xc, 50000 + t * 100 + j)
                mc.w32(p + 0x68, m)
                mc.w32(p + 0x6c, team)
                mc.w32(p + 0x70, self.teams[1 - t])
                mc.w8(p + 0x74, t)
                rep = mc.alloc(0x10)
                name = mc.alloc(16)
                mc.write(name, r.choice(NAMES) + b'\0')
                mc.w32(rep + 8, name)
                mc.w32(p + 0x794, rep)
                mc.w32(p + 0xc60, mc.alloc(0x20))
                src = mc.alloc(0x10)               # the database person (+8: its id)
                mc.w32(src + 8, 50000 + t * 100 + j)
                mc.w32(p + 0x7ac, src)
                randomize_person(sh, r, p)
                mc.w8(p + 0x388, 0)
                self.players.append(p)


def frame(mc, w):
    """One sample in the proposed frame format (see src/core/state.js FRAME)."""
    m = w.match
    ball = mc.u32(m + 0x68)
    players = []
    for team in w.teams:
        for k in range(11):
            p = mc.u32(team + 0x4cc + 4 * k)
            players.append([mc.i32(p + 0x38), mc.i32(p + 0x3c), mc.u16(p + 0x42)] if p else None)
    return {
        'tick': mc.i32(m + 0xb0), 'clock': mc.i32(m + 0xac), 'state': mc.u32(m + 0x6c8),
        'score': [mc.i8(t + 0x4ac) for t in w.teams],
        'ball': [mc.i32(ball + 0x14), mc.i32(ball + 0x18), mc.i32(ball + 0x1c)],
        'players': players,
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('ticks', nargs='?', type=int, default=40, help='stop at this tick (-1: full time)')
    ap.add_argument('seed', nargs='?', type=int, default=1)
    ap.add_argument('--frames', help='write a frame every --every ticks to this JSON file')
    ap.add_argument('--every', type=int, default=8)
    a = ap.parse_args()
    mc = ProbeMachine()
    w = WorldWM(mc, random.Random(a.seed))
    m = w.match
    print(f'world built: MATCH at {m:#x}, heap used {w.end - machine.HEAP:#x}, tactics read {w.tactic_read}')
    try:
        mc.call(0x008d7b40, [0, 0], ecx=m)
        print('match start 008d7b40: returned')
    except OracleError as e:
        print('match start 008d7b40: FAILED', e)
        return 1
    print('imports so far:', dict(CALLED))
    assert mc.u8(ENGINE_ON) == 1
    frames = []
    if a.frames:
        def sample(uc, addr, size, _):
            if mc.i32(m + 0xb0) % a.every == 0:
                frames.append(frame(mc, w))
        mc.uc.hook_add(UC_HOOK_CODE, sample, begin=DRIVER_LOOP, end=DRIVER_LOOP)
    t0 = time.time()
    status = 0
    try:
        eax, _ = mc.call(0x008d88f0, [5, -1, -1, -1, a.ticks], ecx=m, limit=100_000_000_000)
        print(f'driver returned {eax}')
    except OracleError as e:
        print('driver FAILED:', e)
        status = 1
    print(f'tick {mc.i32(m + 0xb0)}, clock {mc.i32(m + 0xac)} '
          f'(minute {mc.i32(m + 0xac) * 3 // 960 + 1}), {time.time() - t0:.0f} s')
    print('imports:', dict(CALLED), 'skipped:', {hex(k): v for k, v in SKIPPED.items()})
    print('flags +0x6c8', hex(mc.u32(m + 0x6c8)), 'final random index +0x4317c', mc.i32(m + 0x4317c))
    st = mc.u32(m + 0x90)
    print('score', mc.i8(st + 0x6c), '-', mc.i8(st + 0x72), ' half time', mc.i8(st + 0x6d), '-', mc.i8(st + 0x73))
    if a.frames:
        with open(a.frames, 'w') as f:
            json.dump({'pitch': [mc.i32(mc.u32(m + 0x7c) + o) for o in (8, 0xc)], 'frames': frames}, f)
        print(f'{len(frames)} frames written to {a.frames}')
    return status


if __name__ == '__main__':
    sys.exit(main())
