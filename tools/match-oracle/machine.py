"""Unicorn harness: run single functions of the original cm0304.exe.

The oracle for function-level comparison (plan section 5.2). It maps the
unpacked 4.1.0 image at its preferred base, gives it a heap and a stack,
and calls one function at a time with a sentinel return address. Nothing
else of the game runs.

Imports are trapped. A few CRT functions have stand-ins (CRT below) that the
JS port mirrors exactly in src/core/crt.js: a bump allocator (so both sides
hand out the same addresses), memmove, strcoll and wcscoll; _vsnprintf and
sprintf for the integer, char and string conversions (msvcr71's results,
checked against the DLL's code; 0097cf80 formats "%ld" with it, the src/core
ports do the same in place); __dllonexit, which registers nothing. Any other
import stops the call with an error instead of being faked.
"""
import os
import struct

from unicorn import Uc, UcError, UC_ARCH_X86, UC_MODE_32, UC_HOOK_CODE, UC_HOOK_INTR, UC_HOOK_MEM_INVALID
from unicorn.x86_const import (UC_X86_REG_FPCW, UC_X86_REG_GDTR, UC_X86_REG_FS, UC_X86_REG_CS,
                               UC_X86_REG_SS, UC_X86_REG_DS, UC_X86_REG_ES, UC_X86_REG_GS, UC_X86_REG_EAX, UC_X86_REG_ECX, UC_X86_REG_EDX, UC_X86_REG_EBX,
                               UC_X86_REG_ESI, UC_X86_REG_EDI, UC_X86_REG_EBP, UC_X86_REG_ESP,
                               UC_X86_REG_EIP)

from pe import PE

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
EXE = os.path.join(ROOT, 'copy', 'cm0304-4.1.0-from-iso', 'install', 'cm0304.exe')

STUBS = 0x0f000000      # one 16-byte slot per import
HEAP = 0x10000000
HEAP_SIZE = 0x04000000
STACK = 0x30000000
STACK_SIZE = 0x00100000
SENTINEL = 0x0eff0000   # return address that ends a call
TEB = 0x0efe0000        # a thread block for fs: (SEH frames use fs:[0])
GDT = 0x0efd0000


def align(n, a=0x1000):
    return (n + a - 1) & ~(a - 1)


class OracleError(Exception):
    pass


class Machine:
    def __init__(self, exe=EXE):
        if not os.path.exists(exe):
            raise OracleError(f'original exe not found: {exe}')
        self.pe = pe = PE(exe)
        self.base = pe.image_base
        self.uc = uc = Uc(UC_ARCH_X86, UC_MODE_32)
        img = pe.image()
        uc.mem_map(self.base, align(len(img)))
        uc.mem_write(self.base, bytes(img))
        self.pristine = bytes(img)
        uc.mem_map(HEAP, HEAP_SIZE)
        uc.mem_map(STACK, STACK_SIZE)
        uc.mem_map(SENTINEL, 0x1000)
        self._setup_fs()
        self.imports = {}
        n = 0
        for dll, name, iat in pe.imports():
            slot = STUBS + n * 16
            self.imports[slot] = f'{dll}!{name}'
            uc.mem_write(iat, struct.pack('<I', slot))
            n += 1
        # Reset restores this state, including the patched import table.
        self.pristine = bytes(uc.mem_read(self.base, len(self.pristine)))
        uc.mem_map(STUBS, align(n * 16 + 16))
        uc.mem_write(STUBS, b'\xcc' * (n * 16))
        self.stubs_end = STUBS + n * 16
        uc.hook_add(UC_HOOK_CODE, self._trap_import, begin=STUBS, end=self.stubs_end)
        uc.hook_add(UC_HOOK_MEM_INVALID, self._bad_mem)
        # A CPU exception (e.g. #DE on idiv by zero) must stop the run: without
        # this hook the emulator can retry the faulting instruction until the
        # instruction limit, which reads like an endless loop.
        uc.hook_add(UC_HOOK_INTR, self._cpu_exception)
        self.brk = HEAP
        self.sizes = {}
        self.fault = None
        self.cpu_clean = uc.context_save()
        self.cpu_dirty = False

    def _setup_fs(self):
        """Point fs at a zeroed TEB through a small GDT, so functions with an
        exception frame (push fs:[0] / mov fs:[0], esp) run. Loading a GDT
        means every segment register needs a flat 32-bit descriptor too.
        Page 0 stays unmapped, so null-pointer reads still fault."""
        uc = self.uc
        uc.mem_map(TEB, 0x1000)
        uc.mem_map(GDT, 0x1000)

        def entry(base, limit, access, flags):
            return (limit & 0xffff) | ((base & 0xffffff) << 16) | (access << 40) | \
                (((limit >> 16) & 0xf) << 48) | (flags << 52) | (((base >> 24) & 0xff) << 56)
        gdt = [0,
               entry(0, 0xfffff, 0x9a, 0xc),      # 1: flat code, 4K pages, 32-bit
               entry(0, 0xfffff, 0x92, 0xc),      # 2: flat data
               entry(TEB, 0xfff, 0x92, 0x4)]      # 3: fs -> TEB
        uc.mem_write(GDT, b''.join(struct.pack('<Q', e) for e in gdt))
        uc.reg_write(UC_X86_REG_GDTR, (0, GDT, len(gdt) * 8 - 1, 0x0))
        uc.reg_write(UC_X86_REG_CS, 1 << 3)
        for reg in (UC_X86_REG_SS, UC_X86_REG_DS, UC_X86_REG_ES, UC_X86_REG_GS):
            uc.reg_write(reg, 2 << 3)
        uc.reg_write(UC_X86_REG_FS, 3 << 3)

    # -- faults -------------------------------------------------------------
    def _trap_import(self, uc, addr, size, _):
        name = self.imports.get(addr, hex(addr)).split('!')[-1]
        handler = CRT.get(name)
        if handler is None:
            self.fault = f'import called: {self.imports.get(addr, hex(addr))}'
            uc.emu_stop()
            return
        esp = uc.reg_read(UC_X86_REG_ESP)
        ret, = struct.unpack('<I', self.read(esp, 4))
        args = struct.unpack('<6I', self.read(esp + 4, 24))
        eax = handler(self, *args)
        if eax is not None:
            uc.reg_write(UC_X86_REG_EAX, eax & 0xffffffff)
        uc.reg_write(UC_X86_REG_ESP, esp + 4)   # cdecl: the caller pops the arguments
        uc.reg_write(UC_X86_REG_EIP, ret)

    def _cpu_exception(self, uc, intno, _):
        eip = uc.reg_read(UC_X86_REG_EIP)
        name = {0: 'divide error', 3: 'breakpoint', 4: 'overflow', 6: 'invalid opcode', 13: 'general protection'}.get(intno, 'exception')
        self.fault = f'CPU {name} (int {intno}) at eip {eip:#x}'
        self.cpu_dirty = True
        uc.emu_stop()

    def _bad_mem(self, uc, access, addr, size, value, _):
        eip = uc.reg_read(UC_X86_REG_EIP)
        self.fault = f'invalid memory access at {addr:#x} (size {size}) from eip {eip:#x}'
        return False

    # -- memory -------------------------------------------------------------
    def reset_data(self):
        """Restore the image's writable globals and empty the heap."""
        self.uc.mem_write(self.base, self.pristine)
        self.brk = HEAP

    def alloc(self, size, fill=0):
        """Bump allocation, 16-byte aligned; the same rule as Mem.malloc in JS."""
        addr = self.brk
        self.brk = align(self.brk + max(size, 1), 16)
        if self.brk > HEAP + HEAP_SIZE:
            raise OracleError('oracle heap exhausted')
        self.sizes[addr] = size
        if fill:
            self.uc.mem_write(addr, bytes([fill]) * size)
        return addr

    def read(self, addr, n):
        return bytes(self.uc.mem_read(addr, n))

    def write(self, addr, data):
        self.uc.mem_write(addr, bytes(data))

    def u8(self, a): return self.read(a, 1)[0]
    def i8(self, a): return struct.unpack('<b', self.read(a, 1))[0]
    def u16(self, a): return struct.unpack('<H', self.read(a, 2))[0]
    def i16(self, a): return struct.unpack('<h', self.read(a, 2))[0]
    def u32(self, a): return struct.unpack('<I', self.read(a, 4))[0]
    def i32(self, a): return struct.unpack('<i', self.read(a, 4))[0]
    def w8(self, a, v): self.write(a, struct.pack('<B', v & 0xff))
    def w16(self, a, v): self.write(a, struct.pack('<H', v & 0xffff))
    def w32(self, a, v): self.write(a, struct.pack('<I', v & 0xffffffff))

    # -- calls --------------------------------------------------------------
    def call(self, addr, args=(), ecx=0, edx=0, limit=50_000_000, sp=None, regs=None, align=True):
        """Call addr with stack args (cdecl/stdcall/thiscall). Returns (eax, edx).
        sp: the stack pointer before the arguments are pushed (default near
        the top of the stack; lower when the caller's frame holds objects the
        call points at, as in a replayed real-match sample). regs: entry
        values of eax/ebx/esi/edi/ebp (default 0): a function that returns a
        byte leaves the rest of eax as the caller had it."""
        uc = self.uc
        if self.cpu_dirty:
            # Clear the emulator's pending-exception state left by the last
            # CPU exception; otherwise the next one becomes a double fault.
            uc.context_restore(self.cpu_clean)
            self.cpu_dirty = False
        # align=False keeps sp exactly (a traced sample whose stack leftovers
        # below esp were recorded must see them at the same offsets).
        sp = STACK + STACK_SIZE - 0x100 if sp is None else (sp & ~0xf if align else sp)
        for a in reversed(args):
            sp -= 4
            uc.mem_write(sp, struct.pack('<I', a & 0xffffffff))
        sp -= 4
        uc.mem_write(sp, struct.pack('<I', SENTINEL))
        regs = regs or {}
        for name, reg in (('eax', UC_X86_REG_EAX), ('ebx', UC_X86_REG_EBX), ('esi', UC_X86_REG_ESI),
                          ('edi', UC_X86_REG_EDI), ('ebp', UC_X86_REG_EBP)):
            uc.reg_write(reg, regs.get(name, 0) & 0xffffffff)
        uc.reg_write(UC_X86_REG_ECX, ecx & 0xffffffff)
        uc.reg_write(UC_X86_REG_EDX, edx & 0xffffffff)
        # x87 as a Windows process has it: 53-bit precision, round to
        # nearest, exceptions masked (the emulator starts at 64-bit).
        uc.reg_write(UC_X86_REG_FPCW, 0x027f)
        uc.reg_write(UC_X86_REG_ESP, sp)
        self.fault = None
        try:
            uc.emu_start(addr, SENTINEL, count=limit)
        except UcError as e:
            raise OracleError(f'{addr:#x}: {self.fault or e}') from None
        if self.fault:
            raise OracleError(f'{addr:#x}: {self.fault}')
        if uc.reg_read(UC_X86_REG_EIP) != SENTINEL:
            raise OracleError(f'{addr:#x}: did not return within {limit} instructions')
        return uc.reg_read(UC_X86_REG_EAX), uc.reg_read(UC_X86_REG_EDX)


def _cstr(mc, a):
    out = bytearray()
    while True:
        b = mc.read(a + len(out), 64)
        z = b.find(0)
        if z >= 0:
            return bytes(out + b[:z])
        out += b


def _realloc(mc, p, n, *_):
    if p == 0:
        return mc.alloc(n)
    q = mc.alloc(n)
    k = min(mc.sizes.get(p, 0), n)
    if k:
        mc.write(q, mc.read(p, k))
    return q


def _memmove(mc, d, s, n, *_):
    if n:
        mc.write(d, mc.read(s, n))
    return d


def _strcoll(mc, a, b, *_):
    x, y = _cstr(mc, a), _cstr(mc, b)
    return 0 if x == y else (-1 if x < y else 1)


def _wstr(mc, a):
    out = []
    while True:
        c = mc.u16(a + 2 * len(out))
        if c == 0:
            return out
        out.append(c)


def _wcscoll(mc, a, b, *_):
    # "C" locale: by UTF-16 code unit (the 4.1.5 Chinese exe's wide names).
    x, y = _wstr(mc, a), _wstr(mc, b)
    return 0 if x == y else (-1 if x < y else 1)


def _format(mc, fmt, va):
    """The text msvcr71's printf family makes of the char format at fmt
    with its arguments from va (a va_list: 4-byte slots). Only the integer,
    char and string conversions; anything else stops the call (an oracle
    error), so an unmodelled format is never silently wrong."""
    f = _cstr(mc, fmt)
    out = bytearray()
    i = 0

    def arg():
        nonlocal va
        v = mc.u32(va)
        va += 4
        return v
    while i < len(f):
        c = f[i]
        i += 1
        if c != 0x25:
            out.append(c)
            continue
        flags = set()
        while i < len(f) and chr(f[i]) in '-+ #0':
            flags.add(chr(f[i]))
            i += 1
        width = 0
        if i < len(f) and f[i] == 0x2a:
            width = s32(arg())
            if width < 0:
                flags.add('-')
                width = -width
            i += 1
        while i < len(f) and 0x30 <= f[i] <= 0x39:
            width = width * 10 + f[i] - 0x30
            i += 1
        prec = None
        if i < len(f) and f[i] == 0x2e:
            i += 1
            prec = 0
            if i < len(f) and f[i] == 0x2a:
                prec = s32(arg())
                prec = None if prec < 0 else prec
                i += 1
            while i < len(f) and 0x30 <= f[i] <= 0x39:
                prec = prec * 10 + f[i] - 0x30
                i += 1
        while i < len(f) and chr(f[i]) in 'lh':
            i += 1
        if i >= len(f):
            break
        conv = chr(f[i])
        i += 1
        if conv == '%':
            out.append(0x25)
            continue
        if conv in 'diuxXo':
            v = arg()
            if conv in 'di':
                v = s32(v)
            neg = v < 0
            digits = {'o': '%o', 'x': '%x', 'X': '%X'}.get(conv, '%d') % abs(v)
            if prec is not None:
                digits = '' if prec == 0 and v == 0 else digits.rjust(prec, '0')
            pre = ''
            if conv in 'di':
                pre = '-' if neg else '+' if '+' in flags else ' ' if ' ' in flags else ''
            elif '#' in flags and v:
                pre = {'x': '0x', 'X': '0X', 'o': '0'}.get(conv, '')
            body = digits
            if '0' in flags and '-' not in flags and prec is None:
                body = digits.rjust(width - len(pre), '0')
            text = (pre + body).encode()
        elif conv == 'c':
            text = bytes([arg() & 0xff])
        elif conv == 's':
            p = arg()
            text = _cstr(mc, p) if p else b'(null)'
            if prec is not None:
                text = text[:prec]
        else:
            raise OracleError(f'printf conversion %{conv} not modelled (format {f!r})')
        pad = b' ' * max(0, width - len(text))
        out += text + pad if '-' in flags else pad + text
    return bytes(out)


def _vsnprintf(mc, buf, count, fmt, va, *_):
    """msvcr71 _vsnprintf: at most count chars; the 0 only when there is
    room for it; returns the length, or -1 when the text was cut (checked
    against the DLL's own code, which wholematch_probe can run)."""
    text = _format(mc, fmt, va)
    if len(text) < count:
        mc.write(buf, text + b'\0')
        return len(text)
    if count:
        mc.write(buf, text[:count])
    return len(text) if len(text) == count else 0xffffffff


def _sprintf(mc, buf, fmt, *_):
    # cdecl varargs: the arguments follow fmt on the stack
    esp = mc.uc.reg_read(UC_X86_REG_ESP)
    text = _format(mc, fmt, esp + 12)
    mc.write(buf, text + b'\0')
    return len(text)


CRT = {
    # A static object's destructor registration (from 00a40140, _atexit):
    # nothing runs exit handlers here. 0 as wholematch_probe has always
    # answered it; the callers drop the result.
    '__dllonexit': lambda mc, *_: 0,
    '_vsnprintf': _vsnprintf,
    'sprintf': _sprintf,
    'malloc': lambda mc, n, *_: mc.alloc(n),
    'calloc': lambda mc, k, n, *_: mc.alloc(k * n),
    'realloc': _realloc,
    'free': lambda mc, p, *_: 0,
    'memmove': _memmove,
    'strcoll': _strcoll,
    'wcscoll': _wcscoll,
}


def s32(v):
    v &= 0xffffffff
    return v - 0x100000000 if v & 0x80000000 else v
