"""Read archived matches (match_<id>.pkm) from CM 03/04 save games.

The layout follows MATCH::pack in the 4.1.5 exe (see the cm0304-exe-re skill,
findings.md, "Match recording and replay"). Archived matches are packed in
reference-by-id mode: plain references are u16 ids, people are embedded with
their names, and the file is a kick-off snapshot (no result yet).

  python3 -I tools/cm0304_pkm.py extract <save.cm4> <out dir>
  python3 -I tools/cm0304_pkm.py show <match_<id>.pkm>

Only the parts needed to reach the seed and the squads are decoded field by
field; the embedded fixture and club records between them are skipped by
searching for the first squad.
"""
import argparse
import os
import re
import struct

SAVE_MAGIC = struct.pack('<I', 123456789)


def extract(save, out):
    """Write each member of a .cm4 container to out; return the count."""
    d = open(save, 'rb').read()
    os.makedirs(out, exist_ok=True)
    n = 0
    for m in re.finditer(re.escape(SAVE_MAGIC), d):
        o = m.start()
        if o + 0x49 > len(d):
            continue
        name = d[o + 5:o + 0x45].decode('utf-16le', 'ignore').split('\0')[0]
        size = struct.unpack_from('<I', d, o + 0x45)[0]
        if not re.fullmatch(r'[A-Za-z0-9_.]+', name) or o + 0x49 + size > len(d):
            continue
        body = d[o + 0x49:o + 0x49 + size]
        ext = body[1:9].decode('utf-16le', 'ignore')
        with open(os.path.join(out, name + ext), 'wb') as f:
            f.write(body)
        n += 1
    return n


class Reader:
    def __init__(self, d, p=0):
        self.d, self.p = d, p

    def _take(self, fmt):
        v = struct.unpack_from(fmt, self.d, self.p)[0]
        self.p += struct.calcsize(fmt)
        return v

    def u8(self): return self._take('<B')
    def i8(self): return self._take('<b')
    def u16(self): return self._take('<H')
    def i16(self): return self._take('<h')
    def i32(self): return self._take('<i')

    def raw(self, n):
        v = self.d[self.p:self.p + n]
        self.p += n
        return v

    def string(self):
        n = self.i32()
        if not 0 <= n <= 200:
            raise ValueError(f'bad string length {n} at {self.p - 4:#x}')
        t = self.raw(2 * n).decode('utf-16le')
        if n and self.u16() != 0:
            raise ValueError(f'unterminated string at {self.p:#x}')
        return t


def header(r):
    """File header and the scalar MATCH fields up to the officials."""
    h = {'compressed': r.u8(), 'ext': r.raw(8).decode('utf-16le'),
         'file_version': r.u16(), 'sub_version': r.u8()}
    h['competition'] = r.i16()
    h['refs'] = [r.i16() for _ in range(3)]
    h['engine_version'] = r.u16()
    h['flags4'] = list(r.raw(4))
    h['date'] = {'byte': r.u8(), 'day': r.u16(), 'year': r.u16()}
    h['scalars'] = [r.u8(), r.i32(), r.u8(), r.i32(), r.u8(), r.u8(), r.u16(),
                    r.i32(), r.i32()]
    return h


def person_ref(r):
    """0072c4d0 in mode 2: id, mode, then uid and names when not null."""
    pid, mode = r.i32(), r.u8()
    if pid == -1:
        return {'id': -1, 'mode': mode}
    return {'id': pid, 'mode': mode, 'uid': r.i32(),
            'names': [r.string(), r.string(), r.string()]}


def match_person(r):
    """MATCH_PERSON::pack (008c5b30 in 4.1.5)."""
    o = {'ref': person_ref(r), 'c': r.i32(), 'full': r.string(),
         'short': r.string(), 'ints': [r.i32() for _ in range(13)]}
    n = r.i8()
    o['objs'] = [(r.u8(), r.u16(), r.u8(), r.i32(), r.i32(), r.u8())
                 for _ in range(max(n, 0))]
    o['x368'] = r.i32()
    o['list_name'] = r.string()
    return o


def stadium(r):
    """MATCH_STADIUM::pack (009657c0): u16 id, 5 i32, u8, 5 i32, u8."""
    return {'id': r.i16(), 'a': [r.i32() for _ in range(5)], 'b': r.u8(),
            'c': [r.i32() for _ in range(5)], 'e': r.u8()}


# MATCH_PLAYER::pack (008f5080) after the attribute block: (type, offset).
PLAYER_FIELDS = (
    [('u8', 0x830)]
    + [('u16', o) for o in (0x800, 0x802, 0x804, 0x806, 0x808, 0x80a, 0x80c, 0x810)]
    + [('u8', 0x818)]
    + [('i32', o) for o in (0x824, 0x828, 0x82c, 0x820, 0x81c)]
    + [('u16', 0x882), ('u16', 0x884), ('u8', 0x832), ('u8', 0x833),
       ('i32', 0xbfc), ('i32', 0x814), ('u16', 0x860), ('u16', 0x870),
       ('u16', 0x872), ('u8', 0x874), ('u8', 0x875), ('u8', 0x876),
       ('i32', 0x878), ('i32', 0x87c), ('u8', 0x880), ('u8', 0x881)]
    + [('i32', o) for o in (0x838, 0x83c, 0x840, 0x844, 0x848, 0x84c, 0x850, 0x854)]
    + [('u16', 0x834), ('raw8', 0x868), ('i32', 0x858), ('i32', 0x85c)])


def match_player(r):
    """Attribute block (u8 header + 65 bytes), 121 bytes of fields, person."""
    o = {'header': r.u8(), 'attributes': list(r.raw(65)), 'fields': {}}
    for kind, off in PLAYER_FIELDS:
        o['fields'][off] = r.raw(8).hex() if kind == 'raw8' else getattr(r, kind)()
    o['person'] = match_person(r)
    return o


def squads(d, start):
    """Runs of consecutive MATCH_PLAYER records after start, longest two."""
    runs, q = [], start
    while q < len(d) - 200:
        r = Reader(d, q)
        try:
            first = match_player(r)
            if first['person']['ref']['id'] < 0:
                raise ValueError
        except (ValueError, struct.error, UnicodeDecodeError, IndexError):
            q += 1
            continue
        run = [first]
        while True:
            s = r.p
            try:
                run.append(match_player(r))
            except (ValueError, struct.error, UnicodeDecodeError, IndexError):
                r.p = s
                break
        runs.append((q, r.p, run))
        q = r.p
    teams = [x for x in runs if len(x[2]) > 1]
    if len(teams) != 2:
        raise ValueError(f'expected two squads, found {[len(x[2]) for x in runs]}')
    return teams


def read_pkm(d):
    r = Reader(d)
    m = header(r)
    if m['ext'] != '.pkm':
        raise ValueError('not a .pkm file')
    m['officials'] = [match_person(r) for _ in range(3)]
    m['stadium'] = stadium(r)
    # RANDOM_SEED::pack: two i32. Kick-off setup passes them to
    # RANDOM::set_seeds; the second seeds MT19937.
    m['seed'] = (r.i32(), r.i32())
    teams = squads(d, r.p)
    m['squads'] = [run for _, _, run in teams]
    tail = Reader(d, teams[1][1])
    tail.raw(25)  # rest of the second MATCH_TEAM
    m['trailer'] = [tail.i32(), tail.i32(), tail.i32()]
    m['tactic_change_bytes'] = len(d) - tail.p
    return m


def show(path):
    m = read_pkm(open(path, 'rb').read())
    d = m['date']
    print(f"{os.path.basename(path)}: file v{m['file_version']}, engine v{m['engine_version']}, "
          f"competition {m['competition']}, day {d['day']} of {d['year']}")
    ref = m['officials'][2]
    print(f"referee {ref['full'] or '-'}, stadium {m['stadium']['id']}, seed {m['seed']}")
    for i, squad in enumerate(m['squads']):
        print(f'squad {i + 1}: {len(squad)} players')
        for p in squad:
            f, ref = p['fields'], p['person']['ref']
            print(f"  {p['person']['full']:30s} uid {ref.get('uid', -1):>10}  "
                  f"CA {f[0x80c]:3d} PA {f[0x810]:3d}  condition {f[0x802]}")
    print(f"trailer {m['trailer']}, tactic-change bytes {m['tactic_change_bytes']}")


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = ap.add_subparsers(dest='cmd', required=True)
    e = sub.add_parser('extract')
    e.add_argument('save')
    e.add_argument('out')
    s = sub.add_parser('show')
    s.add_argument('pkm')
    a = ap.parse_args()
    if a.cmd == 'extract':
        print(extract(a.save, a.out), 'members written to', a.out)
    else:
        show(a.pkm)


if __name__ == '__main__':
    main()
