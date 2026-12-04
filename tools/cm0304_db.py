"""Read the original Championship Manager 03/04 database and export players.

Record layouts follow the MIT-licensed CM0304 Save Editor
(github.com/leandrolsouza/cm0304-save-editor, crates/cm0304-core), which reads
the same tables inside save files (internal version 147). The shipped database
is version 145 and differs in places found here: every person record ends
with one extra i32; the player block before the names is variable, so each
record is located by its name header instead of parsing that block; and the
65 playing attributes are plain 1-20 values, not relative to CA as in saves.
Name ids index the name tables by row; a row's id comes after its text.

Every table row is: u8 type, fields, then i32 id and i32 uid at the end.

Usage:
  python3 -I tools/cm0304_db.py <data/db dir> <out.csv> [--club-nation England|all]
"""
import argparse
import csv
import datetime
import os
import re
import struct

ATTRIBUTES = [
    'goalkeeper', 'sweeper', 'defender', 'defensiveMidfielder', 'midfielder',
    'attackingMidfielder', 'attacker', 'wingBack', 'freeRole', 'rightSide', 'leftSide',
    'central', 'crossing', 'dribbling', 'finishing', 'heading', 'longShots', 'marking',
    'offTheBall', 'passing', 'penalties', 'tackling', 'creativity', 'handling',
    'aerialAbility', 'commandOfArea', 'communication', 'kicking', 'throwing',
    'anticipation', 'decisions', 'oneOnOnes', 'positioning', 'reflexes', 'throwIns',
    'firstTouch', 'technique', 'leftFoot', 'rightFoot', 'flair', 'corners', 'teamwork',
    'workRate', 'longThrows', 'eccentricity', 'rushingOut', 'tendencyToPunch',
    'acceleration', 'setPieces', 'strength', 'stamina', 'pace', 'jumping', 'influence',
    'dirtiness', 'balance', 'bravery', 'consistency', 'aggression', 'agility',
    'importantMatches', 'injuryProneness', 'versatility', 'naturalFitness', 'determination',
]


class Reader:
    def __init__(self, data, pos=0):
        self.d, self.pos = data, pos

    def take(self, n):
        if self.pos + n > len(self.d):
            raise ValueError(f'truncated at {self.pos}')
        b = self.d[self.pos:self.pos + n]
        self.pos += n
        return b

    def skip(self, n):
        self.take(n)

    def u8(self):
        return self.take(1)[0]

    def u16(self):
        return struct.unpack('<H', self.take(2))[0]

    def i32(self):
        return struct.unpack('<i', self.take(4))[0]

    def boolean(self):
        v = self.u8()
        if v > 1:
            raise ValueError(f'bad boolean {v} at {self.pos - 1}')
        return v == 1

    def count(self):
        n = self.i32()
        if not 0 <= n <= 1_000_000:
            raise ValueError(f'bad count {n} at {self.pos - 4}')
        return n

    def array(self, width, count_bytes):
        n = self.u8() if count_bytes == 1 else self.u16() if count_bytes == 2 else self.count()
        self.skip(n * width)

    def string(self):
        n = self.count()
        if n > 100_000:
            raise ValueError('string too long')
        text = self.take(2 * n).decode('utf-16-le')
        if n and self.u16() != 0:
            raise ValueError(f'missing terminator at {self.pos}')
        return text


# ---------------------------------------------------------------- server_db

def name_tables(d):
    """Return [first names, surnames, common names], each indexed by row id."""
    # Locate row 1 of the first-name table: identity (0, uid) of row 0 directly
    # precedes it, and its own identity is (1, uid).
    def row_end(p):
        r = Reader(d, p)
        r.u8()
        r.string()
        r.skip(6)
        return r.i32(), r.pos + 4

    for m in re.finditer(rb'(?=\x00\x00\x00\x00...\x00\x00[\x01-\x60]\x00\x00\x00)', d, re.S):
        p = m.start() + 8
        try:
            ident, nxt = row_end(p)
            ident2, _ = row_end(nxt)
        except (ValueError, UnicodeDecodeError):
            continue
        if ident == 1 and ident2 == 2:
            break
    else:
        raise SystemExit('first-name table not found')
    # Walk back to row 0 and the table count.
    for n in range(1, 120):
        start = p - 8 - 6 - 2 - 2 * n - 4 - 1
        if d[start] == 0 and struct.unpack_from('<I', d, start + 1)[0] == n:
            break
    else:
        raise SystemExit('first-name table start not found')
    r = Reader(d, start - 4)
    tables = []
    for _ in range(3):
        rows = []
        for i in range(r.count()):
            if r.u8() != 0:
                raise ValueError(f'name row type at {r.pos - 1}')
            text = r.string()
            r.skip(6)
            ident, _uid = r.i32(), r.i32()
            if ident != i:
                raise ValueError(f'name id {ident} != {i} at {r.pos}')
            rows.append(text)
        tables.append(rows)
    return tables


def containers(d):
    """Clubs and nations: index -> (name, end offset of the record)."""
    found = {0: {}, 1: {}}
    for m in re.finditer(rb'(?=[\x00\x01]..[\x01-\x60]\x00\x00\x00)', d, re.S):
        p = m.start()
        r = Reader(d, p + 3)
        try:
            name, short = r.string(), r.string()
            if not name or not short:
                continue
            r.array(6, 1)
            r.array(4, 1)
            r.array(8, 1)
            ident, _uid = r.i32(), r.i32()
        except (ValueError, UnicodeDecodeError):
            continue
        if 0 <= ident < 200_000:
            found[d[p]].setdefault(ident, []).append((name, r.pos))
    # A table is contiguous, so when an index matches more than once (a stray
    # match elsewhere), keep the candidate that follows the previous index.
    out = []
    for cands in (found[0], found[1]):
        table = {}
        for k in sorted(cands):
            prev = table.get(k - 1)
            options = cands[k]
            if prev and len(options) > 1:
                after = [c for c in options if c[1] > prev[1]]
                options = sorted(after, key=lambda c: c[1]) or options
            table[k] = options[0]
        out.append(table)
    return out[0], out[1]


def club_nations(d, clubs):
    """A club row starts right after the previous club's container."""
    out = {}
    for k in clubs:
        prev = clubs.get(k - 1)
        if not prev:
            continue
        s = prev[1]
        t = d[s]
        if t in (0, 12):
            out[k] = struct.unpack_from('<i', d, s + 1 + (9 if t == 12 else 0))[0]
    return out


# ---------------------------------------------------------------- people_db

HEADER = re.compile(rb'(?=..[\x40-\xd3]\x07(?:[\x00-\xff][\x00\x01]\x00\x00|\xff\xff\xff\xff))', re.S)


def contract(r, t):
    if t not in (0, 1, 2, 5):
        raise ValueError(f'contract type {t} at {r.pos - 1}')
    if t == 0:
        r.skip(20)
        n = r.u8()
        r.skip(6 + 5 * n)
    if t == 1:
        r.skip(6)
    if t == 5:
        r.skip(7)
    if t != 2:
        r.skip(1)
    entity_type, entity = r.u8(), r.i32()
    wage = r.i32()
    expires = (r.u16(), r.u16())
    r.skip(2 + 8 + 4 + 3)
    number = r.u8()
    r.skip(3)
    return {'entity_type': entity_type, 'entity': entity, 'wage': wage,
            'expires': expires, 'number': number}


def person_tail(r, names):
    p = {'first': r.i32(), 'surname': r.i32(), 'common': r.i32(),
         'birth': (r.u16(), r.u16()), 'nation': r.i32()}
    r.skip(13)
    p['team'] = r.i32()
    r.skip(6)
    p['personality'] = r.i32()
    r.skip(4)
    r.array(4, 1)
    r.skip(8)
    p['contracts'] = [contract(r, r.u8()) for _ in range(r.u8())]
    for _ in range(r.u8()):
        ct = r.u8()
        r.skip(6)
        if ct != 255:
            contract(r, ct)
    if r.boolean():
        r.skip(r.u8() * 8)
    r.array(4, 2)
    if r.boolean():
        r.string()
        r.skip(4)
    r.skip(1)
    p['id'], p['uid'] = r.i32(), r.i32()
    r.i32()  # version-145 extra field
    return p


def valid_header(d, a, names):
    fn, sn, cn, day = struct.unpack_from('<iiiH', d, a)
    return (-1 <= fn < len(names[0]) and -1 <= sn < len(names[1])
            and -1 <= cn < len(names[2]) and day < 366)


def people(d, names):
    n = struct.unpack_from('<I', d, 12)[0]
    pos, rows = 32, []
    for i in range(n):
        start, t = pos, d[pos]
        r = Reader(d, pos + 1)
        if t in (6, 7):
            r.skip(1 if t == 6 else 6)
            p = {'id': r.i32(), 'uid': r.i32()}
            r.i32()
        elif t == 5:
            r.string()
            r.string()
            r.skip(2)
            p = {'id': r.i32(), 'uid': r.i32()}
            r.i32()
        elif t in (1, 2, 3, 4, 8, 9):
            m = HEADER.search(d, pos + 1)
            while m and not valid_header(d, m.start() - 12, names):
                m = HEADER.search(d, m.start() + 1)
            if not m or m.start() - 12 < pos + 1:
                raise ValueError(f'no name header for person {i} at {start}')
            r = Reader(d, m.start() - 12)
            p = person_tail(r, names)
            if t in (2, 3):
                p['rep'] = struct.unpack_from('<HHH', d, start + 1)
                p['ca'], p['pa'] = struct.unpack_from('<hh', d, start + 7)
                p['playing'] = struct.unpack_from('<i', d, start + 11)[0]
            if t == 3:
                r.skip(2)
        else:
            raise ValueError(f'unknown person type {t} at {start}')
        p['kind'] = t
        rows.append(p)
        pos = r.pos
    # personData: no count prefix (count is in the file header)
    n_pers = struct.unpack_from('<I', d, 16)[0]
    pos += n_pers * 17
    n_play = struct.unpack_from('<I', d, pos)[0]
    pos += 4
    playing = [d[pos + i * 75 + 1:pos + i * 75 + 66] for i in range(n_play)]
    return rows, playing


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('dbdir')
    ap.add_argument('out')
    ap.add_argument('--club-nation', default='England')
    a = ap.parse_args()
    server = open(os.path.join(a.dbdir, 'server_db.dat'), 'rb').read()
    names = name_tables(server)
    clubs, nations = containers(server)
    cnat = club_nations(server, clubs)
    P = open(os.path.join(a.dbdir, 'people_db.dat'), 'rb').read()
    rows, playing = people(P, names)
    nation_name = {k: v[0] for k, v in nations.items()}
    want = None if a.club_nation == 'all' else next(
        k for k, v in nation_name.items() if v == a.club_nation)

    def nm(table, i):
        return names[table][i] if 0 <= i < len(names[table]) else ''

    out_rows = 0
    with open(a.out, 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        w.writerow(['uid', 'name', 'first', 'surname', 'common', 'born', 'nationality',
                    'club', 'squad_number', 'wage_weekly', 'contract_until', 'ca', 'pa',
                    'rep_current', 'rep_home', 'rep_world'] + ATTRIBUTES)
        for p in rows:
            if p['kind'] not in (2, 3):
                continue
            club = next((c['entity'] for c in p['contracts'] if c['entity_type'] == 0), -1)
            if want is not None and cnat.get(club) != want:
                continue
            day, year = p['birth']
            born = '' if year <= 1900 else str(datetime.date(year, 1, 1) + datetime.timedelta(days=day))
            first, sur, com = nm(0, p['first']), nm(1, p['surname']), nm(2, p['common'])
            c = next((c for c in p['contracts'] if c['entity_type'] == 0), None)
            raw = playing[p['playing']] if 0 <= p.get('playing', -1) < len(playing) else None
            # The shipped database stores plain 1-20 values (0 = not applicable);
            # only save games store them relative to CA.
            attrs = list(raw) if raw else []
            w.writerow([p['uid'], com or f'{first} {sur}'.strip(), first, sur, com, born,
                        nation_name.get(p['nation'], ''), clubs.get(club, ('',))[0],
                        c['number'] if c else '', c['wage'] if c else '',
                        c['expires'][1] if c else '', p['ca'], p['pa'], *p['rep']] + attrs)
            out_rows += 1
    print(f'{len(rows)} people, {len(playing)} attribute rows, {len(clubs)} clubs; '
          f'{out_rows} players written to {a.out}')


if __name__ == '__main__':
    main()
