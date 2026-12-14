"""P7-L (tools/match-oracle/crt_msvcr71.py): msvcr71.dll's own wcstol and swscanf run in Unicorn (the game's
DLL, copy/CM0304-MC/msvcr71.dll), for the 0097a0f0 check. Imports the DLL
calls are trapped: a call into one stops the run with its name (and a few
are answered, listed in ANSWER)."""
import os, struct, sys
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, 'tools/match-oracle'))
from unicorn import Uc, UC_ARCH_X86, UC_MODE_32, UC_HOOK_CODE, UC_HOOK_MEM_UNMAPPED
from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_EAX, UC_X86_REG_EIP
from pe import PE

DLL = os.path.join(ROOT, 'copy/CM0304-MC/msvcr71.dll')


def exports(pe):
    img = pe.image()
    e_lfanew = struct.unpack_from('<I', pe.data, 0x3c)[0]
    opt = e_lfanew + 24
    rva, size = struct.unpack_from('<II', pe.data, opt + 96)
    nfun, nnames, afun, aname, aord = struct.unpack_from('<IIIII', img, rva + 20)
    base_ord = struct.unpack_from('<I', img, rva + 16)[0]
    out = {}
    for i in range(nnames):
        nr = struct.unpack_from('<I', img, aname + 4 * i)[0]
        name = img[nr:img.index(b'\0', nr)].decode()
        o = struct.unpack_from('<H', img, aord + 2 * i)[0]
        out[name] = pe.image_base + struct.unpack_from('<I', img, afun + 4 * o)[0]
    return out


class Crt:
    STUB, DATA, STACK, THUNKS = 0x10000, 0x20000, 0x80000, 0x30000

    def __init__(self):
        pe = PE(DLL)
        self.pe = pe
        self.exp = exports(pe)
        img = bytes(pe.image())
        uc = self.uc = Uc(UC_ARCH_X86, UC_MODE_32)
        uc.mem_map(pe.image_base, (len(img) + 0xfff) & ~0xfff)
        uc.mem_write(pe.image_base, img)
        uc.mem_map(self.STUB, 0x1000); uc.mem_map(self.DATA, 0x10000); uc.mem_map(self.STACK - 0x10000, 0x10000)
        uc.mem_map(self.THUNKS, 0x10000)
        # every import slot points at its own int3 in THUNKS
        self.thunk = {}
        self.answered = set()
        for k, (dll, name, iat) in enumerate(pe.imports()):
            a = self.THUNKS + 4 * k
            uc.mem_write(a, b'\xcc')
            uc.mem_write(iat, struct.pack('<I', a))
            self.thunk[a] = f'{dll}!{name}'
        self.hit = []
        self.fault = None
        # page 0: fs is 0 here, so the SEH chain head fs:[0] lives at 0
        uc.mem_map(0, 0x1000)
        uc.mem_map(self.PTD, 0x1000)       # the thread's data block TlsGetValue gives
        # _getptd (7c349636) calls the FLS getter through the pointer at
        # 7c38b428 (set by the DLL's thread init, not run here): point it at
        # a trap answered like TlsGetValue. The block's locale pointer +0x64
        # is the global one (7c38ef44), so wcstol's locale update is skipped.
        fls = self.THUNKS + 0xff00
        uc.mem_write(fls, b'\xcc')
        uc.mem_write(0x7c38b428, struct.pack('<I', fls))
        self.thunk[fls] = 'FlsGetValue (pointer 7c38b428)'
        uc.mem_write(self.PTD + 0x64, bytes(uc.mem_read(0x7c38ef44, 4)))
        uc.hook_add(UC_HOOK_CODE, self._trap, begin=self.THUNKS, end=self.THUNKS + 0xffff)
        uc.hook_add(UC_HOOK_MEM_UNMAPPED, self._unmapped)

    PTD = 0x50000
    # imports answered: name -> (eax or None, stdcall argument count)
    ANSWER = {'KERNEL32.dll!GetLastError': (0, 0), 'KERNEL32.dll!SetLastError': (None, 1),
              'KERNEL32.dll!TlsGetValue': (PTD, 1), 'FlsGetValue (pointer 7c38b428)': (PTD, 1)}

    def _unmapped(self, uc, access, addr, size, value, _):
        self.fault = (hex(addr), hex(uc.reg_read(UC_X86_REG_EIP)))
        return False

    def _trap(self, uc, addr, size, _):
        name = self.thunk.get(addr, hex(addr))
        if name in self.ANSWER:
            eax, n = self.ANSWER[name]
            self.answered.add(name)
            esp = uc.reg_read(UC_X86_REG_ESP)
            ret = struct.unpack('<I', bytes(uc.mem_read(esp, 4)))[0]
            if eax is not None:
                uc.reg_write(UC_X86_REG_EAX, eax)
            uc.reg_write(UC_X86_REG_ESP, esp + 4 + 4 * n)
            uc.reg_write(UC_X86_REG_EIP, ret)
            return
        self.hit.append(name)
        uc.emu_stop()

    def wstr(self, at, s):
        self.uc.mem_write(at, b''.join(struct.pack('<H', c) for c in s) + b'\0\0')

    def call(self, fn, args):
        """cdecl call of an export; returns eax, or raises with the import hit."""
        uc = self.uc
        code = b''.join(b'\x68' + struct.pack('<I', a & 0xffffffff) for a in reversed(args))
        at = self.STUB + len(code)
        code += b'\xe8' + struct.pack('<i', self.exp[fn] - (at + 5)) + b'\x90'
        uc.mem_write(self.STUB, code)
        uc.reg_write(UC_X86_REG_ESP, self.STACK - 0x100)
        self.hit = []
        self.fault = None
        try:
            uc.emu_start(self.STUB, self.STUB + len(code) - 1, count=2_000_000)
        except Exception as e:
            raise RuntimeError(f'{e} fault {self.fault}')
        if self.hit:
            raise RuntimeError('import called: ' + self.hit[0])
        if uc.reg_read(UC_X86_REG_EIP) != self.STUB + len(code) - 1:
            raise RuntimeError('did not return')
        return uc.reg_read(UC_X86_REG_EAX)

    def wcstol(self, s, base=10):
        self.wstr(self.DATA + 0x100, s)
        r = self.call('wcstol', [self.DATA + 0x100, 0, base])
        return r - (1 << 32) if r & 0x80000000 else r

    def swscanf_x(self, s, prior=0x5a5a5a5a):
        """swscanf(s, L"%x", &v) with v holding `prior` before: (return, v)."""
        self.wstr(self.DATA + 0x100, s)
        self.wstr(self.DATA + 0x40, [0x25, 0x78])
        self.uc.mem_write(self.DATA + 0x80, struct.pack('<I', prior))
        r = self.call('swscanf', [self.DATA + 0x100, self.DATA + 0x40, self.DATA + 0x80])
        v = struct.unpack('<I', bytes(self.uc.mem_read(self.DATA + 0x80, 4)))[0]
        return (r - (1 << 32) if r & 0x80000000 else r), v


if __name__ == '__main__':
    c = Crt()
    print('wcstol', hex(c.exp['wcstol']), 'swscanf', hex(c.exp['swscanf']))
    for s in ['42', ' 7 ', '-3', '2147483648', '-2147483649', '']:
        try:
            print(repr(s), c.wcstol([ord(x) for x in s]))
        except Exception as e:
            print(repr(s), 'ERR', e)
    print('answered imports', sorted(c.answered))
    for s in ['0x1f', '0x', '0xG', '0xfffffffff', '0x-5', '0x 5']:
        try:
            print(repr(s), c.swscanf_x([ord(x) for x in s]))
        except Exception as e:
            print(repr(s), 'ERR', e)
