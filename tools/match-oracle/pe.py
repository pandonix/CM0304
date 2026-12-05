"""Minimal PE32 reader for the oracle: image base, sections, imports.

Only what the Unicorn harness needs. Reads the unpacked 4.1.0 cm0304.exe.
"""
import struct


class PE:
    def __init__(self, path):
        self.data = data = open(path, 'rb').read()
        e_lfanew = struct.unpack_from('<I', data, 0x3c)[0]
        assert data[e_lfanew:e_lfanew + 4] == b'PE\0\0'
        coff = e_lfanew + 4
        nsec, = struct.unpack_from('<H', data, coff + 2)
        opt_size, = struct.unpack_from('<H', data, coff + 16)
        opt = coff + 20
        assert struct.unpack_from('<H', data, opt)[0] == 0x10b, 'not PE32'
        self.image_base, = struct.unpack_from('<I', data, opt + 28)
        self.image_size, = struct.unpack_from('<I', data, opt + 56)
        dirs = opt + 96
        self.import_rva, self.import_size = struct.unpack_from('<II', data, dirs + 8)
        self.sections = []
        sec = opt + opt_size
        for i in range(nsec):
            name = data[sec:sec + 8].rstrip(b'\0').decode('ascii', 'replace')
            vsize, va, rsize, rptr = struct.unpack_from('<IIII', data, sec + 8)
            self.sections.append((name, va, vsize, rptr, rsize))
            sec += 40

    def image(self):
        """The whole image as it is mapped in memory (headers + sections)."""
        img = bytearray(self.image_size)
        img[:0x1000] = self.data[:0x1000]
        for _, va, vsize, rptr, rsize in self.sections:
            n = min(vsize or rsize, rsize)
            img[va:va + n] = self.data[rptr:rptr + n]
        return img

    def imports(self):
        """Yield (dll, name, iat_va) for each imported function."""
        img = self.image()
        rva = self.import_rva
        while True:
            olt, _, _, name_rva, iat = struct.unpack_from('<IIIII', img, rva)
            if not name_rva:
                break
            dll = img[name_rva:img.index(b'\0', name_rva)].decode()
            i = 0
            thunk = olt or iat
            while True:
                v, = struct.unpack_from('<I', img, thunk + i * 4)
                if not v:
                    break
                if v & 0x80000000:
                    fname = f'#{v & 0xffff}'
                else:
                    fname = img[v + 2:img.index(b'\0', v + 2)].decode()
                yield dll, fname, self.image_base + iat + i * 4
                i += 1
            rva += 20
