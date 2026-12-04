"""Read the name tables of server_db.dat and scan people_db.dat for person headers.

What is known (CM 03/04, original 4.1.0 = 4.1.5 data):
  server_db.dat holds three name tables back to back: first names, surnames,
  common names. Entry: u32 id (sequential from 0), u32 uid of the first person
  who used the name, u8 0, u32 length, UTF-16LE text, u16 0, u16 usage count,
  u32 nation. Each table is grouped by nation, most used names first.
  people_db.dat person records contain, at some offset:
    u32 first-name id, u32 surname id, i32 common-name id (-1 = none),
    u16 birth day, u16 birth year (1900 = unknown), u32 nationality
  and the person's uid 134 bytes after the first-name field.

Known open problem: surnames decode correctly, but for well-known players the
first name and birth date come out wrong (for example the only "van Nistelrooy"
decodes as "Randy", born 1968). The game must transform these fields; the rule
is not known yet. Output is for research only.

Usage: python3 -I tools/probe_people.py <data/db dir> <out.csv>
"""
import csv
import os
import re
import struct
import sys


def name_entry(d, p):
    if p < 0 or p + 13 > len(d):
        return None
    ident, uid = struct.unpack_from('<II', d, p)
    for k in range(8, 20):
        if p + k + 4 > len(d):
            return None
        n = struct.unpack_from('<I', d, p + k)[0]
        if not 0 < n < 200:
            continue
        end = p + k + 4 + 2 * n
        if d[end:end + 2] != b'\0\0':
            continue
        try:
            text = d[p + k + 4:end].decode('utf-16-le')
        except UnicodeDecodeError:
            continue
        if '\0' in text:
            continue
        count, nation = struct.unpack_from('<HI', d, end + 2)
        return ident, uid, text, count, nation, end + 8
    return None


def name_tables(d):
    tables, floor = [], 0
    for m in re.finditer(rb'(?=\x00\x00\x00\x00...\x00\x00[\x01-\xc7]\x00\x00\x00)', d, re.S):
        p = m.start()
        if p < floor:
            continue
        e = name_entry(d, p)
        if not e or e[0] != 0:
            continue
        nxt = name_entry(d, e[5])
        if not nxt or nxt[0] != 1:
            continue
        entries, q = [], p
        while (e := name_entry(d, q)) and e[0] == len(entries):
            entries.append(e[:5])
            q = e[5]
        if len(entries) > 100:
            tables.append(entries)
            floor = q
    return tables


def main(dbdir, out):
    first, sur, common = name_tables(open(os.path.join(dbdir, 'server_db.dat'), 'rb').read())[:3]
    P = open(os.path.join(dbdir, 'people_db.dat'), 'rb').read()
    pat = rb'(?=..[\x40-\xd3]\x07[\x00-\xff][\x00\x01]\x00\x00)'
    rows = 0
    with open(out, 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        w.writerow(['offset', 'uid', 'first', 'surname', 'common', 'birth_day', 'birth_year', 'nation'])
        for m in re.finditer(pat, P, re.S):
            p = m.start() - 12
            if p < 0:
                continue
            fn, sn, cn, day, year, nation = struct.unpack_from('<IIiHHI', P, p)
            if fn >= len(first) or sn >= len(sur) or not (cn == -1 or 0 <= cn < len(common)) or day > 365:
                continue
            if year == 1900 and fn == 0:
                continue
            uid = struct.unpack_from('<I', P, p + 134)[0] if p + 138 <= len(P) else ''
            w.writerow([p, uid, first[fn][2], sur[sn][2], common[cn][2] if cn >= 0 else '', day, year, nation])
            rows += 1
    print(f'names: {len(first)} first, {len(sur)} surnames, {len(common)} common; {rows} person headers -> {out}')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
