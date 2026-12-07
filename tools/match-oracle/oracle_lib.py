"""Shared pieces of the fixture generators: worlds, recording, writing.

A fixture group is a list of cases. Every case starts from the same memory:
the group's world (heap objects built by a generator) and the exe's pristine
globals (.rdata and .data). The case applies randomized writes, runs one or
more original functions, and records their return values and every byte
they changed, on the heap (including memory they allocate) and in the
globals. The JS test replays the case and requires the same.
"""
import base64
import gzip
import hashlib
import json
import os
import struct

from unicorn import UC_HOOK_MEM_WRITE

from machine import Machine, HEAP, HEAP_SIZE, ROOT, EXE, OracleError, s32

OUT = os.path.join(ROOT, 'copy', 'fixtures', 'match')
HEAP_SLACK = 0x00800000        # room for allocations made while a case runs
PAGE = 0x1000

# The exe the fixtures are taken from (plan D3, 2026-12-05: the 4.1.5 Chinese
# edition, gen_fixtures' default; 4.1.0 is kept for reference runs and is
# what this module selects on import, for the 4.1.0-only tools such as
# wholematch_probe.py and trace_match.py). Groups name
# original addresses as 4.1.0 addresses; A() maps them to the target exe
# (identity on 4.1.0), and TargetMachine.call maps every entry it is given.
# The globals below are set by set_target().
EXES = {
    '4.1.5': {'exe': os.path.join(ROOT, 'copy', 'CM0304-MC', 'cm0304.exe'),
              'image': (0x00ab5000, 0x00f95000),          # .rdata start to .rsrc start
              'tables': os.path.join(ROOT, 'copy', 'CM0304-MC', 'data', 'tables')},
    '4.1.0': {'exe': EXE,
              'image': (0x00aa5000, 0x00f80000),          # .rdata start to end of .data
              'tables': os.path.join(ROOT, 'copy', 'cm0304-4.1.0-from-iso', 'install', 'data', 'tables')},
}
TARGET = None
TARGET_EXE = None
IMAGE_LO = IMAGE_HI = None
IMAGE_FILE = None
TABLES_DIR = None
_MAP = {}

# 4.1.0 -> 4.1.5 pairs neither machine_415's map nor pair_415 has, each
# checked by hand (2026-12-05).
EXTRA_415 = {
    0x00bd7de0: 0x00be8b00,    # the double 1/480 (.rdata); the only copy of those 8 bytes in 4.1.5
}


def _map_415():
    """4.1.0 -> 4.1.5: functions from pair_415's cached pairing
    (copy/replay/funcmap-4.1.0-4.1.5.json), every other address from
    machine_415's map (globals, vtables, tables)."""
    import machine_415
    amap, _ = machine_415.address_map()
    out = dict(amap)
    path = os.path.join(ROOT, 'copy', 'replay', 'funcmap-4.1.0-4.1.5.json')
    fm = json.load(open(path))
    for k, v in fm['pairs'].items():
        out[int(k, 16)] = int(v[0] if isinstance(v, list) else v, 16)
    for k, v in fm.get('code', {}).items():
        out.setdefault(int(k, 16), int(v, 16))
    out.update(EXTRA_415)
    return out


def set_target(name):
    """Select the exe fixtures are taken from: '4.1.5' (default) or '4.1.0'."""
    global TARGET, TARGET_EXE, IMAGE_LO, IMAGE_HI, IMAGE_FILE, TABLES_DIR, _MAP
    t = EXES[name]
    TARGET, TARGET_EXE = name, t['exe']
    IMAGE_LO, IMAGE_HI = t['image']
    IMAGE_FILE = f'image-{name}.bin'
    TABLES_DIR = t['tables']
    _MAP = _map_415() if name == '4.1.5' else {}


def A(addr):
    """A 4.1.0 address of the original, at the target exe. Addresses outside
    the exe image (heap, stack, small numbers) pass through."""
    if TARGET == '4.1.0' or not (0x00400000 <= addr < 0x01000000):
        return addr
    if addr in _MAP:
        return _MAP[addr]
    raise OracleError(f'{addr:#010x} has no {TARGET} partner')


class TargetMachine(Machine):
    """Machine on the target exe; call() takes 4.1.0 entry points."""
    maps_calls = True

    def __init__(self):
        super().__init__(TARGET_EXE)

    def call(self, addr, *a, **k):
        return super().call(A(addr), *a, **k)


set_target('4.1.0')

# Where the original's table loaders put each .mdt payload in the globals
# (read from the loader loops; see src/core/tables.js PLACEMENT, which must
# agree): name -> (address, bytes per value, record stride, offsets).
PLACEMENT = {
    'angle_lookup_table': (0x00daf2e0, 2, 2, (0,)),
    'distance_lookup_table': (0x00de9c60, 4, 4, (0,)),
    'ball_at_feet_offsets': (0x00da9e78, 4, 12, (0, 4)),
    'distance_angle_table': (0x00d406f0, 4, 12, (0, 4)),
    'si_sqrt_table': (0x00e5faa0, 4, 4, (0,)),
    'direction_table': (0x00ed6ce8, 4, 4, (0,)),
    'speed_direction_table': (0x00e5ef60, 4, 4, (0,)),
    'speed_angle_table': (0x00e907e8, 4, 20, (0x10, 0, 4, 8, 0xc)),
}


def install_tables(mc):
    """The tables at the PLACEMENT addresses as they stand (machine_415 and
    replay_pkm call this with PLACEMENT already moved)."""
    for name, (addr, size, stride, offsets) in PLACEMENT.items():
        raw = open(os.path.join(TABLES_DIR, name + '.mdt'), 'rb').read()[12:]
        n = len(raw) // size
        span = (n // len(offsets)) * stride
        buf = bytearray(mc.read(addr, span))
        for i in range(n):
            rec, k = divmod(i, len(offsets))
            o = rec * stride + offsets[k]
            buf[o:o + size] = raw[i * size:(i + 1) * size]
        mc.write(addr, buf)


def install_target_tables(mc):
    """install_tables at the target exe's addresses."""
    saved = dict(PLACEMENT)
    try:
        for k, (addr, *rest) in saved.items():
            PLACEMENT[k] = (A(addr), *rest)
        install_tables(mc)
    finally:
        PLACEMENT.clear()
        PLACEMENT.update(saved)


class World:
    """A heap built once per group. Subclasses add objects in build().

    Every world starts from the exe's globals with the .mdt tables installed,
    as they are once the original has started."""

    def __init__(self, mc, rng):
        self.mc = mc
        self.rng = rng
        mc.reset_data()
        install_target_tables(mc)
        startup = mc.read(IMAGE_LO, IMAGE_HI - IMAGE_LO)
        mc.sizes = {}
        self.build()
        # Globals the world's construction changed (on top of the image file).
        self.image_changes = diff(startup, mc.read(IMAGE_LO, IMAGE_HI - IMAGE_LO), IMAGE_LO)
        self.end = mc.brk
        self.sizes = dict(mc.sizes)
        self.bytes = mc.read(HEAP, self.end - HEAP)

    def build(self):
        raise NotImplementedError


class Recorder:
    def __init__(self, world, returns):
        self.w = world
        self.mc = mc = world.mc
        self.returns = returns
        self.writes = []
        self.dirty = set()
        self.pristine_image = mc.read(IMAGE_LO, IMAGE_HI - IMAGE_LO)
        mc.uc.hook_add(UC_HOOK_MEM_WRITE, self._hook, begin=HEAP, end=HEAP + HEAP_SIZE - 1)
        mc.uc.hook_add(UC_HOOK_MEM_WRITE, self._hook, begin=IMAGE_LO, end=IMAGE_HI - 1)

    def _hook(self, uc, access, addr, size, value, _):
        self.dirty.add(addr >> 12)
        self.dirty.add((addr + size - 1) >> 12)

    # -- reference memory (what a page holds before the case) ---------------
    def reference(self, page):
        a = page << 12
        if HEAP <= a < HEAP + HEAP_SIZE:
            o = a - HEAP
            chunk = self.w.bytes[o:o + PAGE]
            return bytearray(chunk + bytes(PAGE - len(chunk)))
        if IMAGE_LO <= a < IMAGE_HI:
            o = a - IMAGE_LO
            return bytearray(self.pristine_image[o:o + PAGE])
        raise OracleError(f'write outside tracked memory at {a:#x}')

    # -- case writes ---------------------------------------------------------
    def put(self, addr, data):
        self.writes.append([addr, data.hex()])
        self.mc.write(addr, data)
        self.dirty.add(addr >> 12)
        self.dirty.add((addr + len(data) - 1) >> 12)

    def i8(self, a, v): self.put(a, (v & 0xff).to_bytes(1, 'little'))
    def i16(self, a, v): self.put(a, (v & 0xffff).to_bytes(2, 'little'))
    def i32(self, a, v): self.put(a, (v & 0xffffffff).to_bytes(4, 'little'))

    def run(self, calls):
        """calls: list of (fn, ecx, args). Returns (case, error)."""
        out = []
        try:
            for fn, ecx, args in calls:
                # A TargetMachine maps fn itself; other machines (the replay
                # machines of groups_m10_real) get the target address.
                eax, _ = self.mc.call(fn if getattr(self.mc, 'maps_calls', False) else A(fn), args, ecx=ecx)
                val = ret_value(self.returns[fn], eax)
                out.append({'fn': f'{A(fn):08x}', 'ecx': ecx, 'args': [a & 0xffffffff for a in args], 'ret': val})
        except OracleError as e:
            self.reset()
            return None, str(e)
        changes = []
        for page in sorted(self.dirty):
            ref = self.reference(page)
            base = page << 12
            for addr, hx in self.writes:
                b = bytes.fromhex(hx)
                for k, v in enumerate(b):
                    if base <= addr + k < base + PAGE:
                        ref[addr + k - base] = v
            changes += diff(bytes(ref), self.mc.read(base, PAGE), base)
        case = {'writes': self.writes, 'calls': out, 'changes': merge(changes)}
        self.reset()
        return case, None

    def reset(self):
        for page in self.dirty:
            self.mc.write(page << 12, bytes(self.reference(page)))
        self.dirty = set()
        self.writes = []
        self.mc.brk = self.w.end
        self.mc.sizes = dict(self.w.sizes)


def ret_value(kind, eax):
    """The part of eax a function's callers use: None (void), i32, u32,
    i16/u16 (ax) or i8/u8 (al, e.g. a bool or a char)."""
    if kind is None:
        return None
    if kind == 'i32':
        return s32(eax)
    if kind == 'u32':
        return eax & 0xffffffff
    if kind == 'i16':
        v = eax & 0xffff
        return v - 0x10000 if v & 0x8000 else v
    if kind == 'u16':
        return eax & 0xffff
    if kind == 'i8':
        v = eax & 0xff
        return v - 0x100 if v & 0x80 else v
    if kind == 'u8':
        return eax & 0xff
    raise ValueError(kind)


def merge(runs):
    """Join runs that continue across a page boundary."""
    out = []
    for addr, hx in runs:
        if out and out[-1][0] + len(out[-1][1]) // 2 == addr:
            out[-1][1] += hx
        else:
            out.append([addr, hx])
    return out


def diff(a, b, base):
    """Runs [address, hex of b] where a and b differ; a run goes on over a
    single equal byte (two equal bytes end it). Equal 64-byte chunks are
    skipped without a byte loop."""
    a, b = bytes(a), bytes(b)
    n = len(a)
    idx = []
    for c in range(0, n, 64):
        if a[c:c + 64] != b[c:c + 64]:
            idx += [k for k in range(c, min(c + 64, n)) if a[k] != b[k]]
    out = []
    k = 0
    while k < len(idx):
        i = last = idx[k]
        k += 1
        while k < len(idx) and idx[k] - last <= 2:
            last = idx[k]
            k += 1
        out.append([base + i, b[i:last + 1].hex()])
    return out


def b64gz(data):
    return base64.b64encode(gzip.compress(bytes(data), 6)).decode()


def write_image(mc):
    """The globals every world starts from: pristine exe data plus tables."""
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, IMAGE_FILE)
    mc.reset_data()
    install_target_tables(mc)
    data = mc.read(IMAGE_LO, IMAGE_HI - IMAGE_LO)
    if not os.path.exists(path) or open(path, 'rb').read() != data:
        # Atomic: several generators may run at once.
        tmp = f'{path}.{os.getpid()}.tmp'
        with open(tmp, 'wb') as f:
            f.write(data)
        os.replace(tmp, path)


def write_fixture(name, world, cases):
    doc = {
        'format': 2, 'exe': TARGET,
        'exe_sha256': hashlib.sha256(open(TARGET_EXE, 'rb').read()).hexdigest(),
        'group': name,
        'heap_base': HEAP, 'heap_size': len(world.bytes) + HEAP_SLACK,
        'world': b64gz(world.bytes),
        'sizes': sorted([a, n] for a, n in world.sizes.items()),
        'image_base': IMAGE_LO, 'image_file': IMAGE_FILE,
        'image_changes': world.image_changes,
        'cases': cases,
    }
    path = os.path.join(OUT, f'{name}.json')
    tmp = f'{path}.{os.getpid()}.tmp'
    with open(tmp, 'w') as f:
        json.dump(doc, f, separators=(',', ':'))
    os.replace(tmp, path)
    return path


def rand_i32(r):
    return r.choice([r.randint(-2**31, 2**31 - 1), r.randint(-1000, 1000), r.randint(-100000, 100000), 0])
