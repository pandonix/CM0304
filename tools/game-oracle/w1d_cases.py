"""W1-D: targeted calls of the original's stream and folder functions, for
the branches the real load does not take (writing, the open modes,
byte order, text files, the folder edge cases, long paths). They run in
the state before the .cm4 step of save 222 (its temporary folder), on
objects this script lays out in the stack area above the calls; names and
contents are made up here. Every call goes into one trace,
copy/game-oracle/w1d/cases.trace (+ .json), checked by
src/test/game-w1d.test.js like the real ones.

    copy/venv-oracle/bin/python -I tools/game-oracle/w1d_cases.py
"""
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import w1d_trace as wt  # noqa: E402

VT_FILE_TYPE, VT_FILE_NAME = 0x00ab60ac, 0x00add63c


class Cases:
    def __init__(self, save='222', step=5, name='cases'):
        pre = wt.load_pre(save, step)
        self.meta = pre['meta']
        self.mc = wt.to_vm(pre)
        top = self.meta['esp'] - 0x100              # the step's own frame is above
        self.A = top - 0x30000                      # case objects: A .. top
        self.esp = self.A - 0x200                   # calls start here
        self.next = self.A
        os.makedirs(wt.OUTD, exist_ok=True)
        self.tr = wt.Tracer(self.mc, os.path.join(wt.OUTD, name + '.trace'), self.esp)
        self.hk = wt.Hooks(self.mc, self.tr)
        self.log = []
        self.to = self.meta['args'][0]              # the temporary folder (FOLDER*)
        self.tname = name

    def area(self, n, data=b''):
        """n bytes for a case: `data`, then 0xcd (not zeros, so that a
        write the original does not make, or a missing one, shows)"""
        p = self.next
        self.next += (n + 15) & ~15
        assert self.next < self.meta['esp'] - 0x100
        data = bytes(data)
        self.mc.write(p, data + b'\xcd' * (((n + 15) & ~15) - len(data)))
        return p

    def narrow(self, s):
        return self.area(len(s) + 1, s.encode('ascii') + b'\0')

    def wide(self, s, n=None):
        b = s.encode('utf-16-le') + b'\0\0'
        return self.area(max(len(b), n or 0), b)

    def zeros(self, n):
        return self.area(n, bytes(n))

    def call(self, f, ecx=0, *args, note=''):
        """args: ints (stack words) or bytes (a structure by value)."""
        blob = b''.join(struct.pack('<I', a & 0xffffffff) if isinstance(a, int) else a for a in args)
        self.mc.write(self.esp + 4, blob)
        eax = wt.invoke(self.mc, f, ecx, self.esp)
        self.log.append([f'{f:08x}', note, eax])
        return eax

    def name(self, s):
        fn = self.area(0x3c)
        self.call(0x00981770, fn, self.narrow(s), note='name')
        return fn

    def ftype(self, s):
        ft = self.area(0x10, struct.pack('<I', VT_FILE_TYPE))
        self.call(0x00401090, ft, self.narrow(s), note='type')
        return ft

    def byval(self, p, n):
        return self.mc.read(p, n)

    def folder(self, path=None):
        f = self.area(0xc)
        self.call(0x00980170, f, self.to, note='folder')
        if path is not None:
            self.mc.write(self.u32(f + 4), path.encode('utf-16-le') + b'\0\0')
        return f

    def u32(self, p):
        return struct.unpack('<I', self.mc.read(p, 4))[0]

    def w(self, p, fmt, *v):
        self.mc.write(p, struct.pack(fmt, *v))

    def finish(self):
        self.tr.close()
        res = self.hk.result({'save': '222', 'cases': self.log})
        wt.save_result(self.tname, res)
        return res


def streams(c):
    F = c.folder()
    dat, txt = c.ftype('dat'), c.ftype('txt')
    buf = c.area(0x1000, bytes((i * 7 + 3) & 0xff for i in range(0x1000)))
    got = c.zeros(16)
    S = c.area(0x43c)
    T = lambda ft: c.byval(ft, 0x10)  # noqa: E731
    c.call(0x00401110, S, note='construct')
    # header file: write (mode 4), bytes in the buffer, past it, direct
    one = c.name('w1done')
    c.call(0x009750a0, S, F, one, T(dat), 4, 7, 23, note='open write')
    c.call(0x00974400, S, 0x41, note='write u8')
    c.call(0x00974700, S, buf, 5, note='write 5')
    c.call(0x00974700, S, buf, 0x3fe, note='write over the buffer')
    c.call(0x00974700, S, buf, 0x900, note='write direct')
    c.call(0x00974bf0, S, buf, 0x400, got, note='raw write 0x400')
    c.call(0x00974bf0, S, buf, 0, got, note='raw write 0')
    # packed byte pending at close: three kinds
    for b11, b10 in ((2, 5), (1, 0xc1), (1, 5), (0, 0)):
        c.w(S + 0x10, '<BB', b10, b11)
        c.call(0x00975390, S, note=f'close pending {b11},{b10:x}')
        c.call(0x009750a0, S, F, one, T(dat), 5, 0, 0, note='open r+b')
    c.call(0x00974bf0, S, buf, 0x10, got, note='raw write r+b')
    c.call(0x00974a30, S, buf + 0x800, 0x10, got, note='raw read r+b at end')
    c.call(0x00975390, S, note='close')
    # read back (mode 3): versions, reads across the buffer, to the end
    for ver in (7, 8, 6, 0):
        c.call(0x009750a0, S, F, one, T(dat), 3, ver, 0, note=f'open read ver {ver}')
    c.call(0x009741a0, S, got, note='read u8')
    c.call(0x00974210, S, got, note='read u32')
    c.call(0x009745f0, S, got, 3, note='read units')
    c.call(0x00974a30, S, buf + 0x800, 0x3f0, got, note='raw read across')
    c.call(0x00974a30, S, buf + 0x800, 0x7f0, got, note='raw read big')
    c.call(0x00975020, S, note='flush read')
    c.call(0x00974a30, S, buf + 0x800, 0x10, got, note='raw read')
    c.call(0x00975020, S, note='flush read ahead')
    c.call(0x00974a30, S, buf + 0x800, 0x400, got, note='raw read to end')
    c.call(0x00974a30, S, buf + 0x800, 0x400, got, note='raw read at end')
    c.call(0x00974a30, S, buf + 0x800, 0x800, got, note='raw read big at end')
    c.call(0x00974730, S, note='eof')
    c.call(0x00974bf0, S, buf, 4, got, note='raw write in read mode')
    c.call(0x00975390, S, note='close')
    c.call(0x00974a30, S, buf + 0x800, 4, got, note='raw read closed')
    # other modes: create on r+b, bad mode, missing, signature mismatch
    c.call(0x009750a0, S, F, c.name('w1dnew5'), T(dat), 5, 0, 0, note='r+b creates')
    c.call(0x00975390, S, note='close')
    c.call(0x009750a0, S, F, c.name('w1dnew2'), T(dat), 2, 0, 0, note='append')
    c.call(0x00975390, S, note='close')
    c.call(0x009750a0, S, F, one, T(dat), 6, 0, 0, note='mode 6')
    c.call(0x009750a0, S, F, c.name('w1dnone'), T(dat), 3, 0, 0, note='missing')
    c.call(0x009750a0, S, F, one, T(txt), 3, 0, 0, note='other signature')
    # text files (mode 1 writes a BOM; mode 0 reads one)
    tx = c.name('w1dtext')
    c.call(0x009750a0, S, F, tx, T(txt), 1, 0, 0, note='text write')
    c.call(0x00975390, S, note='close')
    c.call(0x009750a0, S, F, tx, T(txt), 0, 0, 0, note='text read')
    c.call(0x00975390, S, note='close')
    path = c.mc.read(c.u32(F + 4), 1000).decode('utf-16-le').split('\0')[0]
    for nm, data in (('w1dbe', b'\xfe\xff\x41\x00'), ('w1dno', b'\x41\x42\x43\x44')):
        c.mc.vfs.write(path + '\\' + nm + 'txt', data)     # the type is appended as is (no dot)
        c.call(0x009750a0, S, F, c.name(nm), T(txt), 0, 0, 0, note='text read ' + nm)
        c.call(0x00975390, S, note='close')
    # without a header: byte orders, bad modes
    raw = c.name('w1draw')
    c.mc.vfs.write(path + '\\w1drawdat', bytes(range(64)))
    for order, mode in ((0, 3), (1, 3), (1, 5), (0, 5), (2, 3), (0, 7), (0, 1), (0, 0), (0, 2)):
        ok = c.call(0x009748e0, S, F, raw, T(dat), order, mode, note=f'plain order {order} mode {mode}')
        if ok & 0xff and mode == 3:
            c.call(0x00974210, S, got, note='read u32')
            c.call(0x009745f0, S, got, 3, note='read units')
            c.call(0x009741a0, S, got, note='read u8')
        c.call(0x00975390, S, note='close')
    c.call(0x009748e0, S, F, c.name('w1dnone'), T(dat), 0, 3, note='plain missing')
    c.call(0x00401170, S, note='destruct')


def folders(c):
    nm = c.name
    for path in ('', 'c:\\', 'c:\\cm0304', 'c:\\cm0304\\', 'c:\\cm0304\\nowhere', 'c:\\cm0304\\nowhere\\x',
                 'c:\\cm0304\\user data\\games\\222.cm4', 'x', 'ab\\'):
        F = c.folder(path)
        c.call(0x0097f8c0, F, note='up ' + path)
        F = c.folder(path)
        for s, flag in (('w1dsub', 1), ('w1dsub2', 0)):
            c.call(0x0097f9e0, F, nm(s), flag, note='sub ' + path)
        c.call(0x0097fc00, F, nm('w1dfile'), c.ftype('dat'), note='path')
        c.call(0x0097f700, F, note='free')
    # a folder whose path buffer reuses a freed one full of garbage
    F = c.folder()
    c.mc.write(c.u32(F + 4), b'\xee' * 1000)
    c.call(0x0097f700, F, note='free')
    F = c.folder()
    c.call(0x0097f8c0, F, note='up after reuse')
    # a parent that is a file; a subfolder name that is a file
    F = c.folder('c:\\cm0304\\user data\\games\\222.cm4\\x')
    c.call(0x0097f8c0, F, note='up to a file')
    F = c.folder()
    tpath = c.mc.read(c.u32(F + 4), 1000).decode('utf-16-le').split('\0')[0]
    c.mc.vfs.write(tpath + '\\w1dplain', b'x')
    c.call(0x0097f9e0, F, nm('w1dplain'), 1, note='sub is a file')
    c.call(0x0097f9e0, F, nm('w1dplain'), 0, note='sub is a file')
    F = c.folder('c:\\nowhere')
    c.call(0x0097f9e0, F, nm('w1dsub'), 1, note='sub of missing')
    F = c.folder()
    c.call(0x0097f9e0, F, nm('w1d' + 'q' * 20), 1, note='sub long')
    for k in range(25):
        if not c.call(0x0097f9e0, F, nm('w1d' + 'q' * 20), 1, note='sub deep') & 0xff:
            break
    # no path buffer
    F = c.area(0xc)
    c.call(0x00981880, F, note='base folder')
    c.call(0x00980170, c.area(0xc), F, note='copy of no path')
    for f, a in ((0x0097f8c0, ()), (0x0097f9e0, (nm('x'), 1)), (0x0097fc00, (nm('x'), c.ftype('dat')))):
        c.call(f, F, *a, note='no path')
    # paths: cutting and appending
    for s in ('', '\\', 'a', 'ab\\', 'abc\\', 'c:\\a', 'c:\\a\\', 'c:\\ab\\cd', 'abcd\\e\\', 'a\\\\', 'abcd\\\\',
              'abc\\d', 'ab\\c', 'a\\b', '\\b', 'abcd\\e', '\\\\'):
        c.call(0x0097f610, c.wide(s, 1000), note='cut ' + s)
    for s, n in (('', 'a'), ('c:', 'a'), ('c:\\', 'a'), ('x' * 470, 'q' * 26), ('x' * 472, 'q' * 26), ('x' * 473, 'q' * 26)):
        c.call(0x0097f690, c.wide(s, 1000), nm(n), note=f'append {len(s)}')
    for s in ('', 'c:\\cm0304', 'c:\\nowhere', 'c:\\cm0304\\user data\\games\\222.cm4'):
        c.call(0x0097f5d0, c.wide(s), note='is folder ' + s)
    # names and types
    for s in ('', 'a', 'a b  ', '   ', 'q' * 26, 'q' * 27 + 'r'):
        nm(s)
    hi = c.area(8, b'\xe9ab  \0')
    c.call(0x00981560, c.area(0x3c, struct.pack('<I', VT_FILE_NAME)), hi, note='name high byte')
    c.call(0x00981560, c.area(0x3c, struct.pack('<I', VT_FILE_NAME)), 0, note='name null')
    for s in ('', 'a', 'a b', 'DAT', 'abcdef', ' x', '@AZ[', '`az{', 'Y Z'):
        c.ftype(s)
    # types with raw units (upper case and the letters' neighbours)
    for units, s in (('Z@[A', 'z@[a'), ('Z@[A', 'Z@[A'), ('@', '`'), ('[', '{'), ('Y', 'y'), ('da', 'da\x80'),
                     ('da', 'da\x40'), ('', '\x80')):
        ft = c.area(0x10, struct.pack('<I', VT_FILE_TYPE) + units.encode('utf-16-le') + b'\0\0')
        c.call(0x00981670, ft, c.area(len(s) + 1, s.encode('latin-1') + b'\0'), note='type is raw')
    c.call(0x00401090, c.area(0x10, struct.pack('<I', VT_FILE_TYPE)), hi, note='type high byte')
    for t in ('*', 'fold', 'FILE', 'fil', 'files', '', 'dat'):
        ft = c.ftype(t)
        for s in ('*', 'fold', 'file', '', 'da', 'datx'):
            c.call(0x00981670, ft, c.narrow(s), note=f'type is {t} {s}')
    # narrow paths: long ones go to the heap; overlapping copies
    L = c.area(0x810)
    for n in (0, 5, 0xfe, 0xff, 0x100, 0x7fe, 0x7ff, 0x900):
        c.call(0x009890e0, L, c.wide('p' * n), note=f'narrow {n}')
        hp = c.u32(L + 0x808)
        if hp:
            c.call(0x009776f0, L, 0x10, note='buf small')
            c.call(0x009776f0, L, 0x1000, note='buf grow')
    w = c.wide('abcdefgh')
    for d, s, n in ((w + 2, w, 3), (w, w + 2, 3), (w + 1, w, 0), (w, w, 4)):
        c.call(0x009777c0, 0, d, s, n, note='narrow copy')
    c.call(0x00986630, 0, c.wide('c:\\nowhere'), c.area(0x24), note='stat missing')
    c.call(0x009865c0, 0, c.wide('c:\\cm0304\\w1dmk'), note='mkdir')
    c.call(0x009865c0, 0, c.wide('c:\\cm0304\\w1dmk'), note='mkdir again')
    c.call(0x0097f5b0, c.wide('', 1000), c.wide('abc'), note='set path')


def cm4(c):
    # the buffer when it is already there, and a copy with no buffer
    b = c.zeros(8)
    c.call(0x0099b350, b, note='buffer')
    c.call(0x0099b350, b, note='buffer again')
    c.call(0x0099b450, c.zeros(8), 0, 0, note='copy without buffer')


def streams2(c, F, S):
    """more stream edges: the pending packed byte at close in write mode,
    flushes with data waiting, reads and writes at the buffer's edges,
    byte order with bytes that show every lane, bad modes and counts"""
    dat = c.ftype('dat')
    T = c.byval(dat, 0x10)
    buf = c.area(0x1000, bytes((i * 37 + 0x91) & 0xff for i in range(0x1000)))
    got = c.zeros(16)
    for k, (b11, b10) in enumerate(((2, 5), (1, 0xc1), (1, 5), (1, 0x40), (0, 9))):
        c.call(0x009750a0, S, F, c.name(f'w1dpk{k}'), T, 4, 1, 0, note='open write')
        c.call(0x00974700, S, buf, 3, note='write 3')
        c.w(S + 0x10, '<BB', b10, b11)
        c.call(0x00975390, S, note=f'close pending {b11},{b10:x}')
    edge = c.name('w1dedge')
    c.call(0x009750a0, S, F, edge, T, 4, 1, 0, note='open write')
    c.call(0x00974bf0, S, buf, 0x3ff, got, note='raw write 0x3ff')
    c.call(0x00974bf0, S, buf, 1, got, note='raw write 1 (buffer full)')
    c.call(0x00974bf0, S, buf, 0x3fe, got, note='raw write 0x3fe')
    c.call(0x00975020, S, note='flush write')
    c.call(0x00975020, S, note='flush empty')
    c.call(0x00974bf0, S, buf, 0x401, got, note='raw write 0x401')
    c.call(0x00974bf0, S, buf, 0x1000, got, note='raw write 0x1000')
    c.call(0x00974a30, S, buf, 4, got, note='raw read in write mode')
    c.call(0x009746d0, S, got, 4, note='read in write mode')
    c.call(0x00975390, S, note='close')
    c.call(0x009746d0, S, got, 4, note='read closed')
    c.call(0x00974730, S, note='eof closed')
    c.call(0x009750a0, S, F, edge, T, 3, 1, 0, note='open read')
    c.call(0x00974730, S, note='eof at start')
    c.call(0x00974a30, S, buf, 0, got, note='raw read 0')
    c.call(0x00974a30, S, buf, -1, got, note='raw read -1')
    c.call(0x00974a30, S, buf + 0x800, 0x3f3, got, note='raw read to 1 left')
    c.call(0x00975020, S, note='flush 1 ahead')
    c.call(0x00974a30, S, buf + 0x800, 0x3f0, got, note='raw read')
    c.call(0x00974a30, S, buf + 0x800, 0x10, got, note='raw read to the buffer end')
    c.call(0x00974a30, S, buf + 0x800, 0x800, got, note='raw read big, buffer used up')
    c.call(0x00974a30, S, buf + 0x800, 0x401, got, note='raw read 0x401')
    c.call(0x00975390, S, note='close')
    # byte order: lanes with distinct bytes
    path = c.mc.read(c.u32(F + 4), 1000).decode('utf-16-le').split('\0')[0]
    c.mc.vfs.write(path + '\\w1dlanedat', bytes([1, 0x10, 0, 0x20, 0, 1, 0x22, 0, 0x91, 0x12, 0x13, 0x94, 0x41, 2]) +
                     bytes((i * 37 + 0x40) & 0xff for i in range(0x32)) + b'\x5a')
    lane = c.name('w1dlane')
    for order in (0, 1):
        c.call(0x009748e0, S, F, lane, T, order, 3, note=f'plain order {order}')
        for _ in range(3):
            c.call(0x00974210, S, got, note='read u32')
        dst = c.area(16, b'\x12\x34' * 8)
        c.call(0x009745f0, S, dst, 4, note='read units')
        c.call(0x00974a30, S, buf + 0x800, 0x800, got, note='raw read big, 1 byte left at the end')
        c.call(0x00975390, S, note='close')
    # a pending byte flushed ahead of a big write
    c.call(0x009750a0, S, F, c.name('w1dbig'), T, 4, 1, 0, note='open write')
    c.call(0x00974bf0, S, buf, 1, got, note='raw write 1')
    c.call(0x00974bf0, S, buf, 0x401, got, note='raw write 0x401 after 1')
    c.call(0x00975390, S, note='close')
    # headers cut short, and one in the other byte order (from a header
    # the original wrote above)
    head = c.mc.vfs.read(path + '\\w1dedgedat')[:12]
    for n in (0, 1, 5, 9, 10, 11):
        c.mc.vfs.write(path + f'\\w1dhd{n}dat', head[:n])
        for mode in (3, 5):
            c.call(0x009750a0, S, F, c.name(f'w1dhd{n}'), T, mode, 0, 0, note=f'open header cut at {n}')
            c.call(0x00975390, S, note='close')
    sw = bytes([1]) + bytes(head[1 + (i ^ 1)] for i in range(10)) + head[11:12]
    c.mc.vfs.write(path + '\\w1dhdswdat', sw)
    c.call(0x009750a0, S, F, c.name('w1dhdsw'), T, 3, 0, 0, note='open header other order')
    c.call(0x00975390, S, note='close')
    # signatures equal in 3 units only
    c.call(0x009750a0, S, F, c.name('w1dsig4'), c.byval(c.ftype('data'), 0x10), 4, 1, 0, note='open write')
    c.call(0x00975390, S, note='close')
    c.call(0x009750a0, S, F, c.name('w1dsig4'), c.byval(c.ftype('datb'), 0x10), 3, 0, 0, note='open read datb')
    c.call(0x00975390, S, note='close')
    # one byte left in the buffer: flush seeks back 1; a small read that
    # gets only that byte
    c.call(0x009750a0, S, F, edge, T, 3, 1, 0, note='open read')
    c.call(0x00974a30, S, buf + 0x800, 0x3ff, got, note='raw read to 1 left')
    c.call(0x00975020, S, note='flush 1 ahead')
    c.call(0x00975390, S, note='close')
    c.call(0x009748e0, S, F, lane, T, 0, 3, note='plain')
    c.call(0x00974a30, S, buf + 0x800, 0x40, got, note='raw read 0x40')
    c.call(0x00974a30, S, buf + 0x800, 4, got, note='raw read 4: the last byte')
    c.call(0x00975390, S, note='close')
    # raw read on a text-write stream (mode 1)
    c.call(0x009750a0, S, F, c.name('w1dtx1'), c.byval(c.ftype('txt'), 0x10), 1, 0, 0, note='text write')
    c.call(0x00974a30, S, buf + 0x800, 4, got, note='raw read in mode 1')
    c.call(0x00975390, S, note='close')
    # a header whose signature differs from the type in the 4th unit only
    c.mc.vfs.write(path + '\\w1dsig4datb', c.mc.vfs.read(path + '\\w1dsig4data'))
    c.call(0x009750a0, S, F, c.name('w1dsig4'), c.byval(c.ftype('datb'), 0x10), 3, 0, 0, note='open read, 4th unit differs')
    c.call(0x00975390, S, note='close')
    # no header: mode 6; a stream whose +0x42c is set before
    c.call(0x009748e0, S, F, lane, T, 0, 6, note='plain mode 6')
    c.w(S + 0x42a, '<HB', 0xabcd, 0x77)
    c.call(0x009748e0, S, F, lane, T, 0, 3, note='plain over set fields')
    c.call(0x00975390, S, note='close')
    # a big read that gets exactly one byte
    c.call(0x009748e0, S, F, lane, T, 0, 3, note='plain')
    c.call(0x00974a30, S, buf + 0x800, 0x40, got, note='raw read 0x40')
    c.call(0x00974a30, S, buf + 0x800, 0x800, got, note='raw read big: the last byte')
    c.call(0x00975390, S, note='close')


def extra(c):
    """cases2: paths with a unit before them that is a backslash, paths and
    names with units above 0xff"""
    for s in ('abc', 'ab\\c', 'c:\\x'):
        p = c.area(1000, '\\'.encode('utf-16-le') + s.encode('utf-16-le') + b'\0\0') + 2
        c.call(0x0097f610, p, note='cut after a backslash unit')
    for s in ('a\\\u4e2d', 'ab\\\u4e2d\u4e00', 'c:\\\u4e00\\x\u4e2d'):
        c.call(0x0097f610, c.wide(s, 1000), note='cut wide')
    # signatures: a type shorter than 3 units (garbage after its 0), and
    # ones that differ from the file's in the first or the second unit
    F = c.folder()
    S = c.area(0x43c)
    c.call(0x00401110, S, note='construct')
    short = c.ftype('a')
    c.call(0x009750a0, S, F, c.name('w1dshort'), c.byval(short, 0x10), 4, 1, 0, note='open write, short type')
    c.call(0x00975390, S, note='close')
    c.call(0x009750a0, S, F, c.name('w1dsig'), c.byval(c.ftype('dat'), 0x10), 4, 1, 0, note='open write')
    c.call(0x00975390, S, note='close')
    # the same header under the names the other types look for (the type is
    # the file's extension), so the signature check itself decides
    path = c.mc.read(c.u32(F + 4), 1000).decode('utf-16-le').split('\0')[0]
    for t in ('bat', 'dzt'):
        c.mc.vfs.write(path + '\\w1dsig' + t, c.mc.vfs.read(path + '\\w1dsigdat'))
    for t in ('bat', 'dzt', 'dat'):
        c.call(0x009750a0, S, F, c.name('w1dsig'), c.byval(c.ftype(t), 0x10), 3, 0, 0, note='open read ' + t)
        c.call(0x00975390, S, note='close')
    streams2(c, F, S)
    for units in ('a\u4e00', '\u4e00', '\u4e00b\u0100', 'ab'):
        fn = c.area(0x3c, struct.pack('<I', VT_FILE_NAME) + units.encode('utf-16-le') + b'\0\0')
        c.call(0x0097f690, c.wide('c:\\x', 1000), fn, note='append wide name')
        for n in (496, 497):
            c.call(0x0097f690, c.wide('x' * n, 1000), fn, note='append wide name, long')


def main():
    if sys.argv[1:] == ['cases2']:
        c = Cases(name='cases2')
        extra(c)
        res = c.finish()
        print('events', res['events'], 'functions', len(res['calls']), 'open', res['open_at_end'])
        return
    c = Cases()
    streams(c)
    folders(c)
    cm4(c)
    res = c.finish()
    print('events', res['events'], 'functions', len(res['calls']), 'open', res['open_at_end'])


if __name__ == '__main__':
    main()
