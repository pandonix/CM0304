"""Rebuild the installed CM 03/04 directory from the retail CD image, without running anything.

The CD is ISO 9660 with Joliet names. Its installer is an InstallShield MSI whose
files sit in Data1.cab, a Microsoft cabinet (LZX) that names each file by its MSI
File key. The MSI's File, Component and Directory tables map those keys to the
paths the installer would create; this script applies that mapping.

Needs bsdtar (macOS ships it) to unpack the cabinet.
Usage: python3 -I tools/extract_retail_iso.py <CM0304.iso> <output dir>
Keep the output outside the repository: the files are game data.
"""
import os
import shutil
import struct
import subprocess
import sys

SECTOR = 2048


def iso_files(f):
    """Yield (path, lba, size) for every file in the Joliet tree."""
    f.seek(18 * SECTOR)
    vd = f.read(SECTOR)
    if vd[0] != 2 or vd[1:6] != b'CD001':
        raise SystemExit('no Joliet volume descriptor at sector 18')

    def walk(lba, size, prefix):
        f.seek(lba * SECTOR)
        data = f.read(size)
        p = 0
        while p < size:
            n = data[p]
            if n == 0:
                p = (p // SECTOR + 1) * SECTOR
                continue
            rec = data[p:p + n]
            ext, length = struct.unpack_from('<I', rec, 2)[0], struct.unpack_from('<I', rec, 10)[0]
            raw = rec[33:33 + rec[32]]
            if raw not in (b'\0', b'\1'):
                name = raw.decode('utf-16-be').split(';')[0]
                if rec[25] & 2:
                    yield from walk(ext, length, prefix + name + '/')
                else:
                    yield prefix + name, ext, length
            p += n

    root = vd[156:190]
    yield from walk(struct.unpack_from('<I', root, 2)[0], struct.unpack_from('<I', root, 10)[0], '')


class Msi:
    """Just enough of the compound-file format and MSI tables to read File/Component/Directory."""

    ALPHA = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz._'

    def __init__(self, data):
        self.d = d = data
        self.ss = 1 << struct.unpack_from('<H', d, 30)[0]
        self.mss = 1 << struct.unpack_from('<H', d, 32)[0]
        nfat, dir0, _, self.cutoff, mf0, _, df0, _ = struct.unpack_from('<8I', d, 44)
        difat = list(struct.unpack_from('<109I', d, 76))
        while df0 < 0xFFFFFFFA:
            b = self.sector(df0)
            difat += struct.unpack_from(f'<{self.ss // 4 - 1}I', b)
            df0 = struct.unpack_from('<I', b, self.ss - 4)[0]
        self.fat = []
        for s in difat[:nfat]:
            self.fat += struct.unpack(f'<{self.ss // 4}I', self.sector(s))
        self.minifat = []
        for s in self.chain(mf0):
            self.minifat += struct.unpack(f'<{self.ss // 4}I', self.sector(s))
        dirs = self.read(dir0)
        entries = []
        for i in range(len(dirs) // 128):
            e = dirs[i * 128:(i + 1) * 128]
            nl = struct.unpack_from('<H', e, 64)[0]
            start, size = struct.unpack_from('<II', e, 116)
            entries.append((e[:max(nl - 2, 0)].decode('utf-16-le'), e[66], start, size))
        self.ministream = self.read(entries[0][2])
        self.streams = {self.decode(n): self.stream(s, z) for n, t, s, z in entries if t == 2}
        self.load_strings()
        self.columns = {}
        for table, num, name, typ in self.table('_Columns', ['s', 'i2', 's', 'i2']):
            self.columns.setdefault(table, []).append((num, name, typ))

    def sector(self, i):
        return self.d[512 + i * self.ss:512 + (i + 1) * self.ss]

    def chain(self, s):
        while s < 0xFFFFFFFA:
            yield s
            s = self.fat[s]

    def read(self, s):
        return b''.join(self.sector(i) for i in self.chain(s))

    def stream(self, start, size):
        if size >= self.cutoff:
            return self.read(start)[:size]
        out = []
        while start < 0xFFFFFFFA:
            out.append(self.ministream[start * self.mss:(start + 1) * self.mss])
            start = self.minifat[start]
        return b''.join(out)[:size]

    @classmethod
    def decode(cls, name):
        out = ''
        for ch in name:
            c = ord(ch)
            if 0x3800 <= c < 0x4800:
                c -= 0x3800
                out += cls.ALPHA[c & 63] + cls.ALPHA[c >> 6]
            elif 0x4800 <= c < 0x4840:
                out += cls.ALPHA[c - 0x4800]
            elif c == 0x4840:
                out += '!'
            else:
                out += ch
        return out

    def load_strings(self):
        pool, data = self.streams['!_StringPool'], self.streams['!_StringData']
        self.wide = bool(struct.unpack_from('<H', pool, 2)[0] & 0x8000)
        self.strings, p, i = [None], 0, 4
        while i < len(pool):
            n, refs = struct.unpack_from('<HH', pool, i)
            i += 4
            if n == 0 and refs:
                n = struct.unpack_from('<I', pool, i)[0]
                i += 4
            self.strings.append(data[p:p + n].decode('cp1252', 'replace'))
            p += n

    def table(self, name, kinds=None):
        if kinds is None:
            kinds = ['s' if typ & 0x0800 else ('i2' if typ & 0xFF == 2 else 'i4')
                     for _, _, typ in sorted(self.columns[name])]
        raw = self.streams.get('!' + name, b'')
        widths = [(3 if self.wide else 2) if k == 's' else (2 if k == 'i2' else 4) for k in kinds]
        rows = len(raw) // sum(widths)
        out = [[None] * len(kinds) for _ in range(rows)]
        off = 0
        for c, (k, w) in enumerate(zip(kinds, widths)):
            for r in range(rows):
                v = int.from_bytes(raw[off + r * w:off + (r + 1) * w], 'little')
                out[r][c] = self.strings[v] if k == 's' else (v - (1 << (8 * w - 1)) if v else None)
            off += rows * w
        return out


def long_name(field):
    return field.split('|')[-1]


def main(iso, outdir):
    with open(iso, 'rb') as f:
        files = {p: (lba, size) for p, lba, size in iso_files(f)}

        def grab(path):
            lba, size = files[path]
            f.seek(lba * SECTOR)
            return f.read(size)

        msi_name = next(p for p in files if p.lower().endswith('.msi') and 'isscript' not in p.lower())
        msi = Msi(grab(msi_name))
        work = os.path.join(outdir, '_cab')
        os.makedirs(work, exist_ok=True)
        cab = os.path.join(work, 'Data1.cab')
        with open(cab, 'wb') as out:
            out.write(grab('Data1.cab'))
    subprocess.run(['bsdtar', '-xf', cab, '-C', work], check=True)

    props = dict((r[0], r[1]) for r in msi.table('Property'))
    dirs = {r[0]: (r[1], long_name(r[2].split(':')[-1])) for r in msi.table('Directory')}

    def dir_path(key):
        parent, name = dirs[key]
        if parent is None or key == 'TARGETDIR':
            return []
        return dir_path(parent) + ([] if name == '.' else [name])

    comp_dir = {r[0]: r[2] for r in msi.table('Component')}
    paths = [dir_path(comp_dir[r[1]]) + [long_name(r[2])] for r in msi.table('File')]
    install_root = os.path.commonpath(['/'.join(p[:-1]) for p in paths])
    dest_root = os.path.join(outdir, 'install')
    placed = 0
    for row, parts in zip(msi.table('File'), paths):
        rel = '/'.join(parts)[len(install_root):].lstrip('/')
        dst = os.path.join(dest_root, rel)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.move(os.path.join(work, row[0]), dst)
        if os.path.getsize(dst) != row[3]:
            print('size mismatch:', rel)
        placed += 1
    shutil.rmtree(work)
    print(f'{props.get("ProductName")} {props.get("ProductVersion")}: '
          f'{placed} files placed under {dest_root} (installer root "{install_root}")')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
