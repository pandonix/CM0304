"""Walk the name table of a CM 03/04 database file, starting from a known name.

Observed entry layout (little-endian):
  u32 id, u32 unknown, u8 unknown, u32 length, UTF-16LE chars[length],
  u16 terminator (0), then 6 bytes of trailing fields.

Usage: python3 -I tools/probe_name_table.py <server_db.dat> [known name]
"""
import struct
import sys


def entry(d, p):
    if p + 13 > len(d):
        return None
    ident, _x, _b, n = struct.unpack_from('<IIBI', d, p)
    if not 0 < n < 120:
        return None
    end = p + 13 + 2 * n
    if d[end:end + 2] != b'\0\0':
        return None
    try:
        text = d[p + 13:end].decode('utf-16-le')
    except UnicodeDecodeError:
        return None
    return ident, text, end + 2 + 6


def main(path, name):
    d = open(path, 'rb').read()
    hit = d.find(name.encode('utf-16-le'))
    if hit < 0:
        sys.exit(f'{name!r} not found')
    p = hit - 13
    count, first, last = 0, None, None
    while (e := entry(d, p)) is not None:
        first = first or e
        last = e
        count += 1
        p = e[2]
    print(f'{count} consecutive entries from {first[1]!r} (id {first[0]}) '
          f'to {last[1]!r} (id {last[0]}); chain ends at byte {p} of {len(d)}')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else 'Haaland')
