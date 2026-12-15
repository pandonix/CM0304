"""Unicorn machine for the whole game (plan phase one, W0).

The match oracle (tools/match-oracle/) runs single engine functions. This
machine runs the original 4.1.5 exe's static initializers, its own
load-game function over a real save and its own day loop, so it needs more
of the process around the code:

  * a large heap (0x31000000-0x7c000000) with a deterministic allocator
    that reuses freed blocks (size classes, last freed first);
  * an 8 MB stack;
  * the C runtime: pure msvcr71 functions run as the DLL's own code
    (REAL); allocation, stdio, directory and time functions are Python
    stand-ins (CDECL); a few Win32 calls get fixed answers (STDCALL).
    Anything else stops the run with the import's name, so every new
    stand-in is a decision, not a silent zero;
  * a virtual file system: reads go to copy/CM0304-MC (the 4.1.5 game
    folder, mounted read-only as C:\\CM0304), writes and deletes go to an
    in-memory overlay. Nothing on disk is changed.

Time sources are fixed: time() and localtime() give one date, GetTickCount
counts up by a fixed step per call, so two runs see the same values.

Nothing of the game runs outside Unicorn. Derived data stays under
copy/game-oracle/.
"""
import collections
import fnmatch
import os
import struct
import sys
import time as _time

HERE = os.path.dirname(os.path.abspath(__file__))
MO = os.path.join(os.path.dirname(HERE), 'match-oracle')
sys.path.insert(0, MO)

import machine                                   # noqa: E402
machine.HEAP = 0x31000000
machine.HEAP_SIZE = 0x4b000000                   # up to 0x7c000000, below msvcr71 (0x7c340000)
machine.STACK_SIZE = 0x00800000

from machine import OracleError                  # noqa: E402
import wholematch_probe as wp                    # noqa: E402
import crtfmt                                    # noqa: E402
from unicorn import UC_HOOK_CODE                 # noqa: E402
from unicorn.x86_const import (UC_X86_REG_EAX, UC_X86_REG_EIP, UC_X86_REG_ESP)  # noqa: E402

ROOT = machine.ROOT
EXE = os.path.join(ROOT, 'copy', 'CM0304-MC', 'cm0304.exe')
GAME_DIR = os.path.join(ROOT, 'copy', 'CM0304-MC')
OUT = os.path.join(ROOT, 'copy', 'game-oracle')
WIN_ROOT = 'c:\\cm0304\\'

INIT_LO, INIT_HI = 0x00d09000, 0x00d0b560        # C++ static initializers (_initterm in 00a4026e)
DATA_LO, DATA_HI = 0x00d09000, 0x00d09000 + 0x28beac   # .data with .bss
FIXED_TIME = 1070236800                          # 2003-12-01 00:00:00 UTC (any fixed value)

# msvcr71 functions run as the DLL's own code: no OS state, no allocation.
REAL = {'qsort', 'bsearch', '_CIpow', '_CIasin', 'modf', '__RTDynamicCast',
        'wcscat', 'wcscmp', 'wcscpy', 'wcslen', 'wcsncmp', 'wcsncpy', 'strncmp', 'strstr',
        }


# Original functions not run: address -> (eax, bytes the callee pops, why).
# Each is network or presentation, never game state.
SKIP = {
    0x00996260: (0, 4, 'KERNEL: announces the game on the LAN (the kernel object is not built here)'),
}


def align(n, a=16):
    return (n + a - 1) & ~(a - 1)


class VFS:
    """Windows paths -> the game folder (read-only) plus an overlay."""

    def __init__(self, root=GAME_DIR, mounts=None):
        self.root = root
        self.overlay = {}          # normalized path -> bytes
        self.deleted = set()
        self.dirs = set()          # overlay directories
        self.mounts = dict(mounts or {})    # normalized win dir -> host dir (read-only)
        self.log = collections.Counter()

    @staticmethod
    def norm(p):
        p = p.replace('/', '\\').lower()
        while '\\\\' in p:
            p = p.replace('\\\\', '\\')
        if not p.startswith('c:'):
            p = WIN_ROOT + p.lstrip('\\')
        parts = []
        for x in p.split('\\'):
            if x == '..':
                if len(parts) > 1:
                    parts.pop()
            elif x not in ('.', ''):
                parts.append(x)
        return '\\'.join(parts)

    def host(self, n):
        """Host path of a normalized win path (case-insensitive), or None."""
        for mdir, hdir in self.mounts.items():
            if n == mdir or n.startswith(mdir + '\\'):
                rel = n[len(mdir):].strip('\\')
                return self._resolve(hdir, rel)
        base = WIN_ROOT.rstrip('\\')
        if n == base:
            return self.root
        if not n.startswith(base + '\\'):
            return None
        return self._resolve(self.root, n[len(base) + 1:])

    @staticmethod
    def _resolve(cur, rel):
        if not rel:
            return cur
        for part in rel.split('\\'):
            try:
                names = os.listdir(cur)
            except OSError:
                return None
            hit = next((x for x in names if x.lower() == part), None)
            if hit is None:
                return None
            cur = os.path.join(cur, hit)
        return cur

    def read(self, p):
        n = self.norm(p)
        if n in self.overlay:
            return self.overlay[n]
        if n in self.deleted:
            return None
        h = self.host(n)
        if h and os.path.isfile(h):
            return open(h, 'rb').read()
        return None

    def write(self, p, data):
        n = self.norm(p)
        self.overlay[n] = bytes(data)
        self.deleted.discard(n)

    def remove(self, p):
        n = self.norm(p)
        found = self.exists(p)
        self.overlay.pop(n, None)
        self.deleted.add(n)
        return found

    def is_dir(self, p):
        n = self.norm(p)
        if n in self.dirs:
            return True
        if n in self.deleted:
            return False
        h = self.host(n)
        return bool(h and os.path.isdir(h))

    def exists(self, p):
        return self.read(p) is not None or self.is_dir(p)

    def mkdir(self, p):
        if self.is_dir(p):
            return False
        n = self.norm(p)
        self.dirs.add(n)
        self.deleted.discard(n)
        return True

    def rmdir(self, p):
        n = self.norm(p)
        if not self.is_dir(p):
            return False
        self.dirs.discard(n)
        self.deleted.add(n)
        return True

    def listdir(self, d):
        """[(name, is_dir, size)] of a directory, overlay merged."""
        n = self.norm(d)
        out = {}
        h = self.host(n)
        if h and os.path.isdir(h) and n not in self.deleted:
            for x in sorted(os.listdir(h)):
                if self.norm(n + '\\' + x) in self.deleted:
                    continue
                full = os.path.join(h, x)
                out[x.lower()] = (x, os.path.isdir(full), os.path.getsize(full) if os.path.isfile(full) else 0)
        for k, v in self.overlay.items():
            if k.rsplit('\\', 1)[0] == n:
                nm = k.rsplit('\\', 1)[1]
                out[nm] = (nm, False, len(v))
        for k in self.dirs:
            if k.rsplit('\\', 1)[0] == n:
                nm = k.rsplit('\\', 1)[1]
                out[nm] = (nm, True, 0)
        return [out[k] for k in sorted(out)]


class OpenFile:
    def __init__(self, path, data, mode):
        self.path, self.mode = path, mode
        self.data = bytearray(data or b'')
        self.pos = len(self.data) if 'a' in mode else 0
        self.writing = any(c in mode for c in 'wa+')
        self.dirty = 'w' in mode


class GameVM(wp.ProbeMachine):
    def __init__(self, vfs=None, trace_imports=False):
        super().__init__(EXE)
        self.vfs = vfs or VFS()
        self.files = {}                    # FILE* -> OpenFile
        self.finds = {}                    # handle -> [entries]
        self.next_find = 1
        self.tick = 100000
        self.rand_state = 1
        self.called = collections.Counter()
        self.trace_imports = trace_imports
        self.free_lists = collections.defaultdict(list)
        self.brk = machine.HEAP
        self.live = 0
        self.peak = 0
        self.tm_buf = None
        self.exe_exports = None
        self.real = {}
        for slot, full in self.imports.items():
            nm = full.split('!')[-1]
            if nm in REAL and slot < wp.CRT_STUBS + 0x100000 and full.upper().startswith('MSVCR'):
                self.real[slot] = self.crt_exports[nm]
        # strtod/sscanf need the DLL's locale data: msvcr71 initializes its
        # "C" locale statically, so the image as mapped serves them.
        self.cdecl = {
            'malloc': lambda mc, n, *_: mc.alloc(n),
            'calloc': lambda mc, k, n, *_: mc.alloc(k * n, zero=True),
            'realloc': GameVM._realloc,
            'free': lambda mc, p, *_: mc.free(p),
            'memmove': machine._memmove,
            'strcoll': machine._strcoll,
            'wcscoll': machine._wcscoll,
            '__dllonexit': lambda mc, *_: 0,
            '_onexit': lambda mc, f, *_: f,
            'fopen': GameVM._fopen,
            'fclose': GameVM._fclose,
            'fread': GameVM._fread,
            'fwrite': GameVM._fwrite,
            'fseek': GameVM._fseek,
            'ftell': lambda mc, f, *_: mc.files[f].pos if f in mc.files else -1,
            'fflush': lambda mc, *_: 0,
            'setvbuf': lambda mc, *_: 0,
            'fgetc': GameVM._fgetc,
            'fgetwc': GameVM._fgetwc,
            'fputwc': GameVM._fputwc,
            'fputws': GameVM._fputws,
            'fprintf': lambda mc, *_: 0,
            '_findfirst': GameVM._findfirst,
            '_findnext': GameVM._findnext,
            '_findclose': lambda mc, h, *_: 0 if mc.finds.pop(h, None) is not None else -1,
            '_mkdir': lambda mc, p, *_: 0 if mc.vfs.mkdir(machine._cstr(mc, p).decode('latin-1')) else -1,
            '_wrmdir': lambda mc, p, *_: 0 if mc.vfs.rmdir(mc.wstr(p)) else -1,
            'remove': lambda mc, p, *_: 0 if mc.vfs.remove(machine._cstr(mc, p).decode('latin-1')) else -1,
            'rename': GameVM._rename,
            '_stat': GameVM._stat,
            'time': GameVM._time,
            'localtime': GameVM._localtime,
            'srand': GameVM._srand,
            'rand': GameVM._rand,
            'getenv': lambda mc, *_: 0,
            '_controlfp': lambda mc, *_: 0x0009001f,
            'sprintf': crtfmt.sprintf, 'swprintf': crtfmt.swprintf, '_snprintf': crtfmt.snprintf,
            '_vsnprintf': crtfmt.vsnprintf, 'sscanf': crtfmt.sscanf, 'swscanf': crtfmt.swscanf,
            'wcstol': crtfmt.wcstol, 'strtod': crtfmt.strtod,
            '_strcmpi': GameVM._strcmpi,
            # "C" locale character classes (the DLL's versions reach for its
            # per-thread data, which is not set up here)
            'tolower': lambda mc, c, *_: c + 32 if 0x41 <= (c & 0xffffffff) <= 0x5a else c,
            'isupper': lambda mc, c, *_: 1 if 0x41 <= (c & 0xffffffff) <= 0x5a else 0,
            'isdigit': lambda mc, c, *_: 4 if 0x30 <= (c & 0xffffffff) <= 0x39 else 0,
            'towlower': lambda mc, c, *_: (c & 0xffff) + 32 if 0x41 <= (c & 0xffff) <= 0x5a else c & 0xffff,
            'towupper': lambda mc, c, *_: (c & 0xffff) - 32 if 0x61 <= (c & 0xffff) <= 0x7a else c & 0xffff,
        }
        self.stdcall = {
            'GetModuleFileNameA': (3, wp._module_name),
            'GetTickCount': (0, GameVM._tickcount),
            'GetLastError': (0, lambda mc: 0),
            'MultiByteToWideChar': (6, GameVM._mb2wc),
            # input language of a Chinese (PRC) Windows: GAME's init reads it
            'GetKeyboardLayout': (1, lambda mc, t: 0x08040804),
            'LoadLibraryA': (1, GameVM._loadlibrary),
            'GetProcAddress': (2, GameVM._getprocaddress),
            'FreeLibrary': (1, lambda mc, h: 1),
            # MEMORYSTATUS of a fixed 1 GB machine with 768 MB free
            'GlobalMemoryStatus': (1, lambda mc, p: mc.write(p, struct.pack(
                '<8I', 32, 25, 1 << 30, 768 << 20, 2 << 30, 1536 << 20, 0x7ffe0000, 0x7f000000))),
            # SYSTEM_INFO of a fixed one-processor x86 (Pentium 4 family 15)
            'GetSystemInfo': (1, lambda mc, p: mc.write(p, struct.pack(
                '<HHIIIIIIIHH', 0, 0, 4096, 0x10000, 0x7ffeffff, 1, 1, 586, 0x10000, 15, 0x0209))),
            # registry: no keys (the callers keep their defaults)
            'RegOpenKeyExA': (5, lambda mc, *a: 2),
            'RegQueryValueExA': (6, lambda mc, *a: 2),
            'RegCloseKey': (1, lambda mc, h: 0),
        }
        self.skipped = collections.Counter()
        for addr in SKIP:
            self.uc.hook_add(UC_HOOK_CODE, self._skip_game, begin=addr, end=addr)
        self.uc.ctl_flush_tb()

    def _skip_game(self, uc, addr, size, _):
        eax, pops, _why = SKIP[addr]
        self.skipped[addr] += 1
        esp = uc.reg_read(UC_X86_REG_ESP)
        ret, = struct.unpack('<I', self.read(esp, 4))
        uc.reg_write(UC_X86_REG_EAX, eax)
        uc.reg_write(UC_X86_REG_ESP, esp + 4 + pops)
        uc.reg_write(UC_X86_REG_EIP, ret)

    # -- strings -----------------------------------------------------------
    def wstr(self, a):
        return ''.join(chr(c) for c in machine._wstr(self, a))

    # -- heap ----------------------------------------------------------------
    @staticmethod
    def capacity(size):
        """Block size for a request: 16-byte steps up to 4 KB, then powers
        of two, so a growing array reallocates in place most of the time
        (as msvcr71's heap grows a block in place)."""
        n = align(max(size, 1))
        if n <= 4096:
            return n
        return 1 << (n - 1).bit_length()

    def alloc(self, size, fill=0, zero=False):
        n = self.capacity(size)
        fl = self.free_lists.get(n)
        if fl:
            addr = fl.pop()
            # Reused memory is cleared so a run never depends on what an
            # earlier owner left.
            self.uc.mem_write(addr, b'\0' * n)
        else:
            addr = self.brk
            self.brk += n
            if self.brk > machine.HEAP + machine.HEAP_SIZE:
                raise OracleError(f'game heap exhausted (request {size:#x})')
        self.sizes[addr] = size
        self.live += n
        self.peak = max(self.peak, self.brk - machine.HEAP)
        if fill:
            self.uc.mem_write(addr, bytes([fill]) * size)
        return addr

    def free(self, p):
        if not p:
            return 0
        size = self.sizes.pop(p, None)
        if size is None:
            self.fault = f'free of a pointer not allocated: {p:#x}'
            self.uc.emu_stop()
            return 0
        n = self.capacity(size)
        self.live -= n
        self.free_lists[n].append(p)
        return 0

    @staticmethod
    def _realloc(mc, p, n, *_):
        if p == 0:
            return mc.alloc(n)
        if n == 0:
            mc.free(p)
            return 0
        old = mc.sizes.get(p)
        if old is None:
            raise OracleError(f'realloc of a pointer not allocated: {p:#x}')
        cap, new = mc.capacity(old), mc.capacity(n)
        if new == cap:
            mc.sizes[p] = n
            return p
        if p + cap == mc.brk and new > cap:
            # the last block grows in place
            mc.brk = p + new
            if mc.brk > machine.HEAP + machine.HEAP_SIZE:
                raise OracleError(f'game heap exhausted (realloc {n:#x})')
            mc.sizes[p] = n
            mc.live += new - cap
            mc.peak = max(mc.peak, mc.brk - machine.HEAP)
            return p
        q = mc.alloc(n)
        k = min(old, n)
        if k:
            mc.write(q, mc.read(p, k))
        mc.free(p)
        return q

    # -- stdio -----------------------------------------------------------------
    def set_eof(self, f):
        # FILE._flag (+0xc) bit _IOEOF: msvcr71's feof() is a macro the
        # game inlines, so the end of a file must show in the FILE itself.
        self.w32(f + 0xc, self.u32(f + 0xc) | 0x10)

    @staticmethod
    def _fopen(mc, path, mode, *_):
        p = machine._cstr(mc, path).decode('latin-1')
        m = machine._cstr(mc, mode).decode('latin-1')
        mc.vfs.log[('fopen', m, mc.vfs.norm(p))] += 1
        if 'r' in m:
            data = mc.vfs.read(p)
            if data is None:
                return 0
        elif 'a' in m:
            data = mc.vfs.read(p) or b''
        else:
            data = b''
        f = mc.alloc(0x20)
        mc.files[f] = OpenFile(p, data, m)
        if 'w' in m:
            mc.vfs.write(p, b'')
        return f

    @staticmethod
    def _fclose(mc, f, *_):
        of = mc.files.pop(f, None)
        if of is None:
            return -1
        if of.writing:
            mc.vfs.write(of.path, of.data)
        mc.free(f)
        return 0

    @staticmethod
    def _fread(mc, buf, size, count, f, *_):
        of = mc.files[f]
        want = size * count
        chunk = bytes(of.data[of.pos:of.pos + want])
        if chunk:
            mc.write(buf, chunk)
        of.pos += len(chunk)
        if len(chunk) < want:
            mc.set_eof(f)
        return len(chunk) // size if size else 0

    @staticmethod
    def _fwrite(mc, buf, size, count, f, *_):
        of = mc.files[f]
        n = size * count
        data = mc.read(buf, n) if n else b''
        of.data[of.pos:of.pos + n] = data
        of.pos += n
        return count

    @staticmethod
    def _fseek(mc, f, off, whence, *_):
        of = mc.files[f]
        off = machine.s32(off)
        base = {0: 0, 1: of.pos, 2: len(of.data)}[whence]
        if base + off < 0:
            return -1
        of.pos = base + off
        mc.w32(f + 0xc, mc.u32(f + 0xc) & ~0x10)
        return 0

    @staticmethod
    def _fgetc(mc, f, *_):
        of = mc.files[f]
        if of.pos >= len(of.data):
            mc.set_eof(f)
            return 0xffffffff
        c = of.data[of.pos]
        of.pos += 1
        return c

    @staticmethod
    def _fgetwc(mc, f, *_):
        # text-mode wide read of a file opened "rb"/"r": msvcr71 reads two
        # bytes in binary mode; the game opens its files in binary.
        of = mc.files[f]
        if 'b' not in of.mode:
            raise OracleError(f'fgetwc on a text-mode file {of.path}')
        if of.pos + 2 > len(of.data):
            of.pos = len(of.data)
            mc.set_eof(f)
            return 0xffff
        c, = struct.unpack_from('<H', of.data, of.pos)
        of.pos += 2
        return c

    @staticmethod
    def _fputwc(mc, c, f, *_):
        of = mc.files[f]
        if 'b' not in of.mode:
            raise OracleError(f'fputwc on a text-mode file {of.path}')
        of.data[of.pos:of.pos + 2] = struct.pack('<H', c & 0xffff)
        of.pos += 2
        return c & 0xffff

    @staticmethod
    def _fputws(mc, s, f, *_):
        for ch in machine._wstr(mc, s):
            GameVM._fputwc(mc, ch, f)
        return 0

    @staticmethod
    def _rename(mc, a, b, *_):
        pa = machine._cstr(mc, a).decode('latin-1')
        pb = machine._cstr(mc, b).decode('latin-1')
        d = mc.vfs.read(pa)
        if d is None or mc.vfs.exists(pb):
            return 0xffffffff
        mc.vfs.write(pb, d)
        mc.vfs.remove(pa)
        return 0

    @staticmethod
    def _stat(mc, path, buf, *_):
        p = machine._cstr(mc, path).decode('latin-1')
        d = mc.vfs.read(p)
        isdir = d is None and mc.vfs.is_dir(p)
        if d is None and not isdir:
            return 0xffffffff
        # struct _stat (msvcr71, 32-bit time_t): dev, ino, mode, nlink, uid,
        # gid, rdev, size, atime, mtime, ctime
        mode = 0x41ff if isdir else 0x81b6
        mc.write(buf, struct.pack('<IHHhhhxxIiiii', 2, 0, mode, 1, 0, 0, 2,
                                  0 if isdir else len(d), FIXED_TIME, FIXED_TIME, FIXED_TIME))
        return 0

    def _find_entry(self, buf, e):
        name, isdir, size = e
        # struct _finddata_t: attrib, time_create, time_access, time_write, size, name[260]
        nb = name.encode('latin-1', 'replace')[:259]
        self.write(buf, struct.pack('<IiiiI', 0x10 if isdir else 0x20, FIXED_TIME, FIXED_TIME, FIXED_TIME, size)
                   + nb + b'\0' * (260 - len(nb)))

    @staticmethod
    def _findfirst(mc, spec, buf, *_):
        s = machine._cstr(mc, spec).decode('latin-1')
        n = mc.vfs.norm(s)
        d, pat = (n.rsplit('\\', 1) + [''])[:2]
        mc.vfs.log[('find', n)] += 1
        hits = [e for e in mc.vfs.listdir(d) if fnmatch.fnmatchcase(e[0].lower(), pat.lower())]
        if pat in ('*', '*.*'):
            hits = [('.', True, 0), ('..', True, 0)] + hits
        if not hits:
            return 0xffffffff
        h = mc.next_find
        mc.next_find += 1
        mc._find_entry(buf, hits[0])
        mc.finds[h] = hits[1:]
        return h

    @staticmethod
    def _findnext(mc, h, buf, *_):
        rest = mc.finds.get(h)
        if not rest:
            return 0xffffffff
        mc._find_entry(buf, rest.pop(0))
        return 0

    # -- time and randomness ---------------------------------------------------
    @staticmethod
    def _time(mc, p, *_):
        if p:
            mc.w32(p, FIXED_TIME)
        return FIXED_TIME

    @staticmethod
    def _localtime(mc, p, *_):
        t = _time.gmtime(machine.s32(mc.u32(p)))
        if mc.tm_buf is None:
            mc.tm_buf = mc.alloc(0x24)
        mc.write(mc.tm_buf, struct.pack('<9i', t.tm_sec, t.tm_min, t.tm_hour, t.tm_mday, t.tm_mon - 1,
                                        t.tm_year - 1900, (t.tm_wday + 1) % 7, t.tm_yday - 1, 0))
        return mc.tm_buf

    @staticmethod
    def _srand(mc, s, *_):
        mc.rand_state = s
        return 0

    @staticmethod
    def _rand(mc, *_):
        # msvcr71's rand: the MS LCG, 15 bits
        mc.rand_state = (mc.rand_state * 214013 + 2531011) & 0xffffffff
        return (mc.rand_state >> 16) & 0x7fff

    @staticmethod
    def _tickcount(mc):
        mc.tick += 16
        return mc.tick

    @staticmethod
    def _mb2wc(mc, cp, flags, src, n, dst, dn):
        b = machine._cstr(mc, src) if machine.s32(n) == -1 else mc.read(src, n)
        text = b.decode('gbk' if cp in (0, 936) else 'latin-1', 'replace')
        units = text.encode('utf-16-le')
        if machine.s32(n) == -1:
            units += b'\0\0'
        if dn == 0:
            return len(units) // 2
        k = min(len(units) // 2, dn)
        mc.write(dst, units[:2 * k])
        return k

    @staticmethod
    def _loadlibrary(mc, name):
        n = machine._cstr(mc, name).decode('latin-1')
        mc.vfs.log[('LoadLibraryA', n)] += 1
        if n.replace('/', '\\').split('\\')[-1].lower() == 'cm0304.exe':
            return mc.base
        return 0

    @staticmethod
    def _getprocaddress(mc, h, name):
        if h != mc.base:
            return 0
        if mc.exe_exports is None:
            mc.exe_exports = wp.dll_exports(mc.pe)
        n = machine._cstr(mc, name).decode('latin-1')
        a = mc.exe_exports.get(n, 0)
        mc.vfs.log[('GetProcAddress', n, bool(a))] += 1
        return a

    @staticmethod
    def _strcmpi(mc, a, b, *_):
        x = machine._cstr(mc, a).lower()
        y = machine._cstr(mc, b).lower()
        return 0 if x == y else (0xffffffff if x < y else 1)

    def backtrace(self, depth=24):
        """Return addresses found on the stack (EBP chain is not kept by
        every function, so this scans the stack for code addresses)."""
        from unicorn.x86_const import UC_X86_REG_EIP
        esp = self.uc.reg_read(UC_X86_REG_ESP)
        top = machine.STACK + machine.STACK_SIZE
        out = [self.uc.reg_read(UC_X86_REG_EIP)]
        a = esp
        while a < top - 4 and len(out) < depth:
            v = self.u32(a)
            if 0x401000 <= v < 0xab5000 and self.read(v - 5, 1) == b'\xe8' or \
                    0x401000 <= v < 0xab5000 and self.read(v - 2, 1) == b'\xff' or \
                    0x401000 <= v < 0xab5000 and self.read(v - 3, 1) == b'\xff' or \
                    0x401000 <= v < 0xab5000 and self.read(v - 6, 1) == b'\xff':
                out.append(v)
            a += 4
        return out

    # -- imports ---------------------------------------------------------------
    def _skip(self, uc, addr, size, _):
        return            # wholematch_probe's skip list names 4.1.0 addresses

    def _trap_import(self, uc, addr, size, _):
        full = self.imports.get(addr, hex(addr))
        dll, name = full.split('!') if '!' in full else ('', full)
        self.called[name] += 1
        if addr in self.real:
            uc.reg_write(UC_X86_REG_EIP, self.real[addr])
            return
        esp = uc.reg_read(UC_X86_REG_ESP)
        ret, = struct.unpack('<I', self.read(esp, 4))
        if name in self.cdecl and dll.upper().startswith('MSVCR'):
            args = struct.unpack('<6I', self.read(esp + 4, 24))
            try:
                eax = self.cdecl[name](self, *args)
            except OracleError as e:
                self.fault = str(e)
                uc.emu_stop()
                return
            if eax is not None:
                uc.reg_write(UC_X86_REG_EAX, eax & 0xffffffff)
            uc.reg_write(UC_X86_REG_ESP, esp + 4)
            uc.reg_write(UC_X86_REG_EIP, ret)
            return
        if name in self.stdcall:
            nargs, handler = self.stdcall[name]
            args = struct.unpack(f'<{nargs}I', self.read(esp + 4, 4 * nargs)) if nargs else ()
            eax = handler(self, *args)
            if eax is not None:
                uc.reg_write(UC_X86_REG_EAX, eax & 0xffffffff)
            uc.reg_write(UC_X86_REG_ESP, esp + 4 + 4 * nargs)
            uc.reg_write(UC_X86_REG_EIP, ret)
            return
        self.last_import = (full, ret)
        self.fault = f'import called: {full} (from {ret:#x})'
        uc.emu_stop()

    def call_long(self, addr, args=(), ecx=0, chunk=1_000_000_000, max_chunks=200, report=None):
        """Machine.call in chunks of `chunk` instructions; between chunks
        report(chunk number, eip) is called (progress of a long run).
        Returns (eax, edx)."""
        from unicorn import UcError
        from unicorn.x86_const import (UC_X86_REG_ECX, UC_X86_REG_EDX, UC_X86_REG_FPCW, UC_X86_REG_EBX,
                                       UC_X86_REG_ESI, UC_X86_REG_EDI, UC_X86_REG_EBP)
        uc = self.uc
        if self.cpu_dirty:
            uc.context_restore(self.cpu_clean)
            self.cpu_dirty = False
        sp = machine.STACK + machine.STACK_SIZE - 0x100
        for a in reversed(args):
            sp -= 4
            uc.mem_write(sp, struct.pack('<I', a & 0xffffffff))
        sp -= 4
        uc.mem_write(sp, struct.pack('<I', machine.SENTINEL))
        for reg in (UC_X86_REG_EAX, UC_X86_REG_EBX, UC_X86_REG_ESI, UC_X86_REG_EDI, UC_X86_REG_EBP):
            uc.reg_write(reg, 0)
        uc.reg_write(UC_X86_REG_ECX, ecx & 0xffffffff)
        uc.reg_write(UC_X86_REG_EDX, 0)
        uc.reg_write(UC_X86_REG_FPCW, 0x027f)
        uc.reg_write(UC_X86_REG_ESP, sp)
        pc = addr
        for k in range(max_chunks):
            self.fault = None
            try:
                uc.emu_start(pc, machine.SENTINEL, count=chunk)
            except UcError as e:
                raise OracleError(f'{addr:#x}: {self.fault or e}') from None
            if self.fault:
                raise OracleError(f'{addr:#x}: {self.fault}')
            pc = uc.reg_read(UC_X86_REG_EIP)
            if pc == machine.SENTINEL:
                return uc.reg_read(UC_X86_REG_EAX), uc.reg_read(UC_X86_REG_EDX)
            if report:
                report(k, pc)
        raise OracleError(f'{addr:#x}: did not return within {max_chunks} x {chunk} instructions (at {pc:#x})')

    # -- start-up --------------------------------------------------------------
    def run_initializers(self, limit=200_000_000):
        """The exe's C++ static initializers in table order, as _initterm
        runs them before WinMain. Returns [(entry, error)] of those that
        stopped."""
        bad = []
        n = (INIT_HI - INIT_LO) // 4
        for k in range(n):
            f = self.u32(INIT_LO + 4 * k)
            if not f:
                continue
            try:
                self.call(f, [], limit=limit)
            except OracleError as e:
                bad.append((f, str(e)))
        return bad

    # -- state -----------------------------------------------------------------
    def regions(self):
        """Writable memory a game state lives in: (name, lo, hi)."""
        # The stack and the thread block are kept too: the original reads
        # stack it never wrote in places (see CLAUDE.md), so what earlier
        # calls left there is part of the state.
        return [('data', DATA_LO, DATA_HI), ('heap', machine.HEAP, self.brk),
                ('stack', machine.STACK, machine.STACK + machine.STACK_SIZE),
                ('teb', machine.TEB, machine.TEB + 0x1000)]

    def snapshot(self):
        mem = {name: self.read(lo, hi - lo) for name, lo, hi in self.regions()}
        return {'mem': mem, 'brk': self.brk, 'sizes': dict(self.sizes),
                'free': {k: list(v) for k, v in self.free_lists.items()}, 'live': self.live,
                'tick': self.tick, 'rand': self.rand_state, 'files': dict(self.files),
                'vfs': (dict(self.vfs.overlay), set(self.vfs.deleted), set(self.vfs.dirs)),
                'tm': self.tm_buf, 'finds': {k: list(v) for k, v in self.finds.items()},
                'next_find': self.next_find}

    def restore(self, s):
        hi_now = self.brk
        self.brk = s['brk']
        for name, lo, hi in self.regions():
            self.write(lo, s['mem'][name])
        if hi_now > self.brk:
            # memory the later run took beyond the snapshot's end: cleared
            self.uc.mem_write(self.brk, b'\0' * (hi_now - self.brk))
        self.sizes = dict(s['sizes'])
        self.free_lists = collections.defaultdict(list, {k: list(v) for k, v in s['free'].items()})
        self.live, self.tick, self.rand_state = s['live'], s['tick'], s['rand']
        self.files = dict(s['files'])
        ov, de, di = s['vfs']
        self.vfs.overlay, self.vfs.deleted, self.vfs.dirs = dict(ov), set(de), set(di)
        self.tm_buf = s['tm']
        self.finds = {k: list(v) for k, v in s['finds'].items()}
        self.next_find = s['next_find']
