"""Unicorn harness: run single functions of the original cm0304.exe.

The oracle for function-level comparison (plan section 5.2). It maps the
unpacked 4.1.0 image at its preferred base, gives it a heap and a stack,
and calls one function at a time with a sentinel return address. Nothing
else of the game runs: imports are trapped and fail loudly, so a function
that reaches into Windows or the CRT is reported instead of faked.
"""
import os
import struct

from unicorn import Uc, UcError, UC_ARCH_X86, UC_MODE_32, UC_HOOK_CODE, UC_HOOK_MEM_INVALID
from unicorn.x86_const import (UC_X86_REG_EAX, UC_X86_REG_ECX, UC_X86_REG_EDX, UC_X86_REG_EBX,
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
        self.imports = {}
        n = 0
        for dll, name, iat in pe.imports():
            slot = STUBS + n * 16
            self.imports[slot] = f'{dll}!{name}'
            uc.mem_write(iat, struct.pack('<I', slot))
            n += 1
        uc.mem_map(STUBS, align(n * 16 + 16))
        uc.mem_write(STUBS, b'\xcc' * (n * 16))
        self.stubs_end = STUBS + n * 16
        uc.hook_add(UC_HOOK_CODE, self._trap_import, begin=STUBS, end=self.stubs_end)
        uc.hook_add(UC_HOOK_MEM_INVALID, self._bad_mem)
        self.brk = HEAP
        self.fault = None

    # -- faults -------------------------------------------------------------
    def _trap_import(self, uc, addr, size, _):
        self.fault = f'import called: {self.imports.get(addr, hex(addr))}'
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
        addr = self.brk
        self.brk = align(self.brk + size, 16)
        if self.brk > HEAP + HEAP_SIZE:
            raise OracleError('oracle heap exhausted')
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
    def call(self, addr, args=(), ecx=0, edx=0, limit=50_000_000):
        """Call addr with stack args (cdecl/stdcall/thiscall). Returns (eax, edx)."""
        uc = self.uc
        sp = STACK + STACK_SIZE - 0x100
        for a in reversed(args):
            sp -= 4
            uc.mem_write(sp, struct.pack('<I', a & 0xffffffff))
        sp -= 4
        uc.mem_write(sp, struct.pack('<I', SENTINEL))
        for reg in (UC_X86_REG_EAX, UC_X86_REG_EBX, UC_X86_REG_ESI, UC_X86_REG_EDI, UC_X86_REG_EBP):
            uc.reg_write(reg, 0)
        uc.reg_write(UC_X86_REG_ECX, ecx & 0xffffffff)
        uc.reg_write(UC_X86_REG_EDX, edx & 0xffffffff)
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


def s32(v):
    v &= 0xffffffff
    return v - 0x100000000 if v & 0x80000000 else v
