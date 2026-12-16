"""W1-D: variant traces of the load step's .cm4 unpack (step 5 of save
222): the real input changed so that the original takes the branches the
real save does not (header version, byte order, a bad entry magic, an
unknown entry type, a cut-off file, a missing file, a small copy buffer).
Each variant is a trace like w1d_trace.py's, in copy/game-oracle/w1d/
(save-derived, not in git); its .json carries the change ('variant') so the
JS side can make the same one where it is outside the traced state (the
free memory).

    copy/venv-oracle/bin/python -I tools/game-oracle/w1d_variants.py [name ...]
"""
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import w1d_trace  # noqa: E402

CM4 = 'c:\\cm0304\\user data\\games\\222.cm4'
STEP = 5


def edit(fn):
    def prep(mc):
        data = bytearray(mc.vfs.read(CM4))
        out = fn(data)
        mc.vfs.write(CM4, bytes(out if out is not None else data))
    return prep


def mem(avail_mb, cut=None):
    def prep(mc):
        mc.stdcall['GlobalMemoryStatus'] = (1, lambda mc_, p: mc_.write(p, struct.pack(
            '<8I', 32, 25, 1 << 30, avail_mb << 20, 2 << 30, 1536 << 20, 0x7ffe0000, 0x7f000000)))
        if cut:
            edit(lambda d: d[:cut])(mc)
    return prep


def missing(mc):
    mc.vfs.remove(CM4)


def put(off, bs):
    def f(d):
        d[off:off + len(bs)] = bs
    return f


# name -> (change, description for the JS side)
VARIANTS = {
    # the version (u16 at 9, stored little-endian; the real one is 0x200)
    # at the entry-magic gate's edge: 1 (no magic, so the magic's first
    # byte is read as the entry type), 2 and 3 (cut off mid-file)
    'cm4-ver1': (edit(put(9, b'\x01\x00')), {}),
    'cm4-ver2': (edit(lambda d: put(9, b'\x02\x00')(d) or d[:300000]), {}),
    'cm4-ver3': (edit(lambda d: put(9, b'\x03\x00')(d) or d[:300000]), {}),
    'cm4-magic': (edit(put(0xc, b'\x16')), {}),
    'cm4-order1': (edit(put(0, b'\x01')), {}),
    'cm4-head': (edit(lambda d: d[:5]), {}),
    'cm4-empty': (edit(lambda d: d[:12]), {}),               # header only: no entries
    'cm4-missing': (missing, {}),
    'cm4-mem0': (mem(0, 600000), {'availPhysMb': 0}),        # 100 KB buffer: files copied in several runs
    'cm4-mem100': (mem(100, 200000), {'availPhysMb': 100}),
}


def entries(d):
    """(offset, type) of the entries of a version-2 .cm4 (magic, type,
    then a FILE_NAME for 0 and 2; a FILE_TYPE, u32 length, bytes for 2)."""
    out, o = [], 12
    while o + 5 <= len(d):
        t = d[o + 4]
        out.append((o, t))
        o += 5
        if t in (0, 2):
            o += 0x36
        if t == 2:
            n = struct.unpack_from('<I', d, o + 10)[0]
            o += 14 + n
    return out


def folder_is_file(mc):
    """a file in the target folder with the name of the first folder entry"""
    d = mc.vfs.read(CM4)
    o = next(o for o, t in entries(d) if t == 0)
    name = d[o + 5:o + 5 + 0x36].decode('utf-16-le').split('\0')[0]
    to = w1d_trace.load_pre('222', STEP)['meta']['args'][0]          # the unpack FOLDER
    p = struct.unpack('<I', mc.read(to + 4, 4))[0]
    target = mc.read(p, 1000).decode('utf-16-le').split('\0')[0]
    mc.vfs.write(target + '\\' + name, b'x')
    edit(lambda x: x[:300000])(mc)


def cut_in(kind, at):
    """cut the file `at` bytes into the first entry of type `kind`"""
    def f(d):
        o = next(o for o, t in entries(d) if t == kind)
        return d[:o + at]
    return f


# cut-offs inside the first entries: after the magic, in a folder name, in
# a file's name, type and length
VARIANTS.update({
    'cm4-cut-type': (edit(cut_in(0, 4)), {}),
    'cm4-cut-fold': (edit(cut_in(0, 20)), {}),
    'cm4-cut-name': (edit(cut_in(2, 30)), {}),
    'cm4-cut-ftype': (edit(cut_in(2, 5 + 0x36 + 4)), {}),
    'cm4-cut-len': (edit(cut_in(2, 5 + 0x36 + 10 + 2)), {}),
    'cm4-cut-len0': (edit(cut_in(2, 5 + 0x36 + 10)), {}),
    # the copy buffer's lower bound (200 MB free gives exactly 100 KB) and
    # free memory past 2 GB
    'cm4-mem199': (mem(199, 200000), {'availPhysMb': 199}),
    'cm4-mem200': (mem(200, 200000), {'availPhysMb': 200}),
    'cm4-mem201': (mem(201, 200000), {'availPhysMb': 201}),
    'cm4-mem4095': (mem(4095, 200000), {'availPhysMb': 4095}),
    'cm4-foldfile': (folder_is_file, {}),
})


# W1-D2: the temp folder clean-up (step 7, 0043ac70) with files to delete:
# the real save leaves none. Files of the cleared type (.cmt) and one of
# another type (kept); the folder is the one the step lists.
TEMP = 'c:\\cm0304\\temp\\3fca8480-00018700'


def temp_files(*names):
    def prep(mc):
        for n in names:
            mc.vfs.write(TEMP + '\\' + n, b'temp')
    return prep


# name -> step, when not the .cm4 step
STEP_OF = {}
for _n, _f in [('tmp-one', ('a.cmt',)), ('tmp-three', ('a.cmt', 'b.cmt', 'c.cmt')), ('tmp-other', ('a.cmt', 'k.dat'))]:
    VARIANTS[_n] = (temp_files(*_f), {})
    STEP_OF[_n] = 7


def main():
    names = sys.argv[1:] or list(VARIANTS)
    for n in names:
        prep, info = VARIANTS[n]
        r = w1d_trace.run('222', STEP_OF.get(n, STEP), n, prepare=prep)
        r['variant'] = info
        w1d_trace.save_result(n, r)
        print(n, 'eax', r['eax'], 'events', r['events'], 'functions', len(r['calls']), 'open', r['open_at_end'])


if __name__ == '__main__':
    main()
