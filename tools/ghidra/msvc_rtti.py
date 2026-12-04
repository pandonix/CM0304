#!/usr/bin/env python3
"""Recover class names for virtual methods from MSVC RTTI in a 32-bit PE.

Usage:
    python3 -I tools/ghidra/msvc_rtti.py <exe> <out dir>

Ghidra 12's RTTI analyzer found only type_info in cm0304.exe (MSVC 7.1), so
this walks the structures directly:
    TypeDescriptor           {vftable of type_info, spare, ".?AV<name>@@"}
    CompleteObjectLocator    {0, offset, cdOffset, pTypeDescriptor, pClassHierarchy}
    ClassHierarchyDescriptor {0, attributes, numBaseClasses, pBaseClassArray}
    vftable                  preceded by a pointer to its COL; slots point into code

Writes:
    rtti_classes.tsv   class, type descriptor, base count, bases (most-derived first)
    rtti_vtables.tsv   class, offset, vftable, slot, target
    names.tsv          entry, namespace, name, kind -- input for CmApplyNames.java;
                       kind "function" for methods, "label" for each vftable
                       (CLASS::vftable, or vftable_off<N> for secondary bases)
A function that appears in several classes' vftables (an inherited method)
is named after the class with the fewest bases that uses it, i.e. the class
that most plausibly defines it.
"""
import os, re, struct, sys
from collections import defaultdict


def demangle(m):
    """'.?AVCLASS_INFO@PLAYER_PANEL@@' -> 'PLAYER_PANEL::CLASS_INFO'.
    Templates are kept readable but not fully decoded."""
    s = m[4:]
    if s.endswith('@@'):
        s = s[:-2]
    if s.startswith('?$'):
        return 'T_' + re.sub(r'[^A-Za-z0-9_]+', '_', s[2:]).strip('_')
    return '::'.join(reversed(s.split('@')))


class PE:
    def __init__(self, b):
        self.b = b
        pe = struct.unpack_from('<I', b, 0x3C)[0]
        nsec, opt = struct.unpack_from('<HH', b, pe + 6)[0], struct.unpack_from('<H', b, pe + 20)[0]
        self.base = struct.unpack_from('<I', b, pe + 24 + 28)[0]
        self.secs = []
        for i in range(nsec):
            s = pe + 24 + opt + 40 * i
            name = b[s:s + 8].rstrip(b'\0').decode()
            vs, va, rs, rp, = struct.unpack_from('<IIII', b, s + 8)
            ch = struct.unpack_from('<I', b, s + 36)[0]
            self.secs.append((name, self.base + va, max(vs, rs), rp, rs, bool(ch & 0x20000000)))

    def off(self, va):
        for _, v, size, rp, rs, _ in self.secs:
            if v <= va < v + rs:
                return va - v + rp
        return None

    def u32(self, va):
        o = self.off(va)
        return None if o is None or o + 4 > len(self.b) else struct.unpack_from('<I', self.b, o)[0]

    def is_code(self, va):
        return any(x and v <= va < v + size for _, v, size, _, _, x in self.secs)

    def data_sections(self):
        return [(v, rp, rs) for n, v, size, rp, rs, x in self.secs if not x]


def main(exe, out):
    os.makedirs(out, exist_ok=True)
    pe = PE(open(exe, 'rb').read())
    b = pe.b

    # 1. Type descriptors: the mangled name sits 8 bytes after the descriptor start.
    tds = {}
    for m in re.finditer(rb'\.\?A[VU][^\0]{1,400}?@@\0', b):
        o = m.start() - 8
        for n, v, size, rp, rs, x in pe.secs:
            if rp <= o < rp + rs:
                tds[v + o - rp] = m.group()[:-1].decode('latin-1')
    tiv = defaultdict(int)
    for td in tds:
        tiv[pe.u32(td)] += 1
    type_info_vft = max(tiv, key=tiv.get)
    tds = {k: v for k, v in tds.items() if pe.u32(k) == type_info_vft}

    # 2. Scan data sections once for dword values of interest.
    cols, chds = {}, {}
    words = []
    for v, rp, rs in pe.data_sections():
        for i in range(0, rs - 3, 4):
            words.append((v + i, struct.unpack_from('<I', b, rp + i)[0]))
    word_at = dict(words)
    for va, w in words:
        if w in tds:
            col = va - 12
            if word_at.get(col) == 0:
                chd = word_at.get(col + 16)
                if chd is not None and word_at.get(chd) == 0:
                    cols[col] = (tds[w], word_at.get(col + 4), chd)
    for col, (_, _, chd) in cols.items():
        nb, arr = word_at.get(chd + 8), word_at.get(chd + 12)
        bases = []
        for i in range(nb or 0):
            bcd = word_at.get(arr + 4 * i)
            td = word_at.get(bcd) if bcd else None
            bases.append(demangle(tds[td]) if td in tds else '?')
        chds[chd] = bases

    # 3. vftables: a dword pointing at a COL, followed by code pointers.
    vt_rows = []
    for va, w in words:
        if w not in cols:
            continue
        cls_m, offset, chd = cols[w]
        cls = demangle(cls_m)
        slot, p = 0, va + 4
        while True:
            t = word_at.get(p)
            if t is None or not pe.is_code(t) or (slot and word_at.get(p) in cols):
                break
            vt_rows.append((cls, offset, p - 4 * slot, slot, t))
            slot += 1
            p += 4
            if word_at.get(p) in cols:
                break

    nbases = {demangle(m): len(chds.get(chd, [])) for _, (m, _, chd) in cols.items()}
    with open(os.path.join(out, 'rtti_classes.tsv'), 'w') as f:
        f.write('class\ttype_descriptor\tbase_count\tbases\n')
        seen = set()
        for col, (m, _, chd) in sorted(cols.items()):
            c = demangle(m)
            if c in seen:
                continue
            seen.add(c)
            td = [k for k, v in tds.items() if v == m][0]
            f.write(f'{c}\t{td:08x}\t{len(chds[chd])}\t{" < ".join(chds[chd])}\n')
    with open(os.path.join(out, 'rtti_vtables.tsv'), 'w') as f:
        f.write('class\toffset\tvftable\tslot\ttarget\n')
        for c, o, vt, s, t in vt_rows:
            f.write(f'{c}\t{o}\t{vt:08x}\t{s}\t{t:08x}\n')

    ancestors = {demangle(m): set(chds.get(chd, [])) for _, (m, _, chd) in cols.items()}
    users = defaultdict(list)
    for c, o, vt, s, t in vt_rows:
        users[t].append((nbases.get(c, 99), o, s, c))
    # A shared function is named after the user class with the fewest bases
    # only if that class is an ancestor of every other user; otherwise it is a
    # generic stub (_purecall, "return 0", an empty destructor) and stays unnamed.
    shared_stub = set()
    for t, us in users.items():
        best = min(us)[3]
        if any(best != c and best not in ancestors.get(c, ()) for _, _, _, c in us):
            shared_stub.add(t)
    for t in shared_stub:
        del users[t]
    with open(os.path.join(out, 'names.tsv'), 'w') as f:
        f.write('entry\tnamespace\tname\tkind\n')
        for t, us in sorted(users.items()):
            nb, o, s, c = min(us)
            name = f'vf{s}' if o == 0 else f'vf{s}_off{o}'
            f.write(f'{t:08x}\t{c}\t{name}_{t:08x}\tfunction\n')
        for vt, (c, o) in sorted({r[2]: (r[0], r[1]) for r in vt_rows}.items()):
            f.write(f'{vt:08x}\t{c}\t{"vftable" if o == 0 else f"vftable_off{o}"}\tlabel\n')
    print(f'type descriptors {len(tds)}, object locators {len(cols)}, '
          f'vftables {len({r[2] for r in vt_rows})}, slots {len(vt_rows)}, functions {len(users)}, '
          f'shared stubs left unnamed {len(shared_stub)}')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(*sys.argv[1:])
