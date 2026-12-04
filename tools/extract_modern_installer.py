"""Extract the payload files of a CM 03/04 Modern installer without running it.

The installer is a .NET program. Its payloads are manifest resources compressed
with raw Deflate, padded to 8-byte boundaries, and its own manifest lists the
SHA-256 of every file it installs. Each extracted file is named by matching its
hash against that manifest, so a correct name also proves a correct extraction.

Usage: python3 -I tools/extract_modern_installer.py <Setup.exe> <output dir>
Keep the output outside the repository: the files are game data.
"""
import hashlib
import os
import re
import struct
import sys
import zlib


def sections(d):
    pe = struct.unpack_from('<I', d, 0x3C)[0]
    nsec = struct.unpack_from('<H', d, pe + 6)[0]
    optsz = struct.unpack_from('<H', d, pe + 20)[0]
    opt = pe + 24
    secs = []
    for i in range(nsec):
        o = opt + optsz + i * 40
        vsize, vaddr, rawsize, rawptr = struct.unpack_from('<IIII', d, o + 8)
        secs.append((vaddr, max(vsize, rawsize), rawptr))
    magic = struct.unpack_from('<H', d, opt)[0]
    datadir = opt + (96 if magic == 0x10B else 112)
    return secs, datadir


def main(path, outdir):
    d = open(path, 'rb').read()
    secs, datadir = sections(d)

    def off(rva):
        for va, size, rawptr in secs:
            if va <= rva < va + size:
                return rva - va + rawptr
        raise ValueError(hex(rva))

    cli_rva = struct.unpack_from('<I', d, datadir + 14 * 8)[0]
    cli = off(cli_rva)
    res_rva, res_size = struct.unpack_from('<II', d, cli + 24)
    start = off(res_rva)
    end = start + res_size

    by_hash, entries = {}, 0
    for line in sorted(set(re.findall(rb'[ -~]{8,}', d))):
        parts = line.decode().split('|')
        if len(parts) == 5 and parts[4].startswith('p'):
            by_hash[parts[3].lower()] = parts[0]
            entries += 1

    os.makedirs(outdir, exist_ok=True)
    pos, i, matched = start, 0, 0
    while pos < end:
        n = struct.unpack_from('<I', d, pos)[0]
        blob = d[pos + 4:pos + 4 + n]
        pos += 4 + n
        pos = start + ((pos - start + 7) & ~7)
        try:
            data = zlib.decompress(blob, -15)
        except zlib.error:
            data = blob
        name = by_hash.get(hashlib.sha256(data).hexdigest())
        matched += name is not None
        rel = (name or f'unmatched/res{i:02d}.bin').replace('\\', '/')
        dest = os.path.join(outdir, rel)
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        with open(dest, 'wb') as f:
            f.write(data)
        print(f'res{i:02d} {len(data):>10} {name or "(no manifest match)"}')
        i += 1
    print(f'{matched} resources matched the manifest ({entries} manifest entries, '
          f'{len(by_hash)} distinct hashes)')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
