#!/usr/bin/env python3
"""Collect the image, audio and font assets of an installed CM 03/04 tree.

Usage:
    python3 -I tools/extract_assets.py <install dir> <out dir>

The install dir is the output of extract_retail_iso.py (".../install").
Writes, under <out dir>:
    images/   every .png .jpg .gif .pcx, original bytes, original relative path
    png/      .pcx files converted to PNG (needs ffmpeg on PATH)
    audio/    every .wav, original bytes
    fonts/    every .ttf
    exe/      icons (.ico) and cursors (.cur) rebuilt from the PE resources
              of every .exe in the tree
    manifest.csv  one row per output file: kind, path, source, bytes, sha256,
                  format, width, height, audio details

Only reads the install tree. The output is game data: keep it under copy/.
"""
import csv, hashlib, os, shutil, struct, subprocess, sys

IMAGE = {'.png', '.jpg', '.jpeg', '.gif', '.pcx', '.bmp'}
AUDIO = {'.wav'}
FONT = {'.ttf'}


def image_info(b):
    """(format, width, height) from the file's own header."""
    if b[:8] == b'\x89PNG\r\n\x1a\n':
        return ('png',) + struct.unpack('>II', b[16:24])
    if b[:6] in (b'GIF87a', b'GIF89a'):
        return ('gif',) + struct.unpack('<HH', b[6:10])
    if b[:2] == b'BM':
        w, h = struct.unpack('<ii', b[18:26])
        return 'bmp', w, abs(h)
    if b[:1] == b'\x0a' and len(b) > 128:
        x0, y0, x1, y1 = struct.unpack('<HHHH', b[4:12])
        return 'pcx', x1 - x0 + 1, y1 - y0 + 1
    if b[:2] == b'\xff\xd8':
        i = 2
        while i + 9 < len(b):
            if b[i] != 0xFF:
                i += 1
                continue
            m = b[i + 1]
            if m in (0xD8, 0x01) or 0xD0 <= m <= 0xD7:
                i += 2
                continue
            n = struct.unpack('>H', b[i + 2:i + 4])[0]
            if m in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                h, w = struct.unpack('>HH', b[i + 5:i + 9])
                return 'jpeg', w, h
            i += 2 + n
        return 'jpeg', '', ''
    return 'unknown', '', ''


def wav_info(b):
    """'codec ch rate bits seconds' from the RIFF fmt and data chunks."""
    if b[:4] != b'RIFF' or b[8:12] != b'WAVE':
        return 'not-riff'
    i, fmt, data = 12, None, None
    while i + 8 <= len(b):
        cid, n = b[i:i + 4], struct.unpack('<I', b[i + 4:i + 8])[0]
        if cid == b'fmt ':
            fmt = struct.unpack('<HHIIHH', b[i + 8:i + 24])
        elif cid == b'data':
            data = n
        i += 8 + n + (n & 1)
    if not fmt:
        return 'no-fmt'
    tag, ch, rate, bps, _, bits = fmt
    codec = {1: 'pcm', 2: 'msadpcm', 0x11: 'imaadpcm', 0x55: 'mp3'}.get(tag, hex(tag))
    secs = round(data / bps, 2) if data and bps else ''
    return f'{codec} {ch}ch {rate}Hz {bits}bit {secs}s'


def pe_resources(d):
    """[(type, name, lang, bytes)] from a PE file's resource directory."""
    pe = struct.unpack_from('<I', d, 0x3C)[0]
    nsec, opt = struct.unpack_from('<H', d, pe + 6)[0], struct.unpack_from('<H', d, pe + 20)[0]
    o = pe + 24
    dd = o + (96 if struct.unpack_from('<H', d, o)[0] == 0x10B else 112)
    rva = struct.unpack_from('<I', d, dd + 16)[0]
    secs = []
    for i in range(nsec):
        s = pe + 24 + opt + 40 * i
        vs, va, rs, rp = struct.unpack_from('<IIII', d, s + 8)
        secs.append((va, max(vs, rs), rp))

    def off(r):
        for va, size, rp in secs:
            if va <= r < va + size:
                return r - va + rp
        raise ValueError(hex(r))

    if not rva:
        return []
    base, out = off(rva), []

    def name(v):
        if v & 0x80000000:
            p = base + (v & 0x7FFFFFFF)
            n = struct.unpack_from('<H', d, p)[0]
            return d[p + 2:p + 2 + 2 * n].decode('utf-16le')
        return v

    def walk(p, path):
        nn, ni = struct.unpack_from('<HH', d, p + 12)
        for i in range(nn + ni):
            nm, v = struct.unpack_from('<II', d, p + 16 + 8 * i)
            if v & 0x80000000:
                walk(base + (v & 0x7FFFFFFF), path + [name(nm)])
            else:
                r, size = struct.unpack_from('<II', d, base + v)
                q = off(r)
                out.append((*path, name(nm), d[q:q + size]))

    walk(base, [])
    return out


def icon_files(res):
    """Rebuild .ico/.cur files from RT_GROUP_ICON(14)/RT_GROUP_CURSOR(12)."""
    single = {(t, n): b for t, n, _, b in res if t in (1, 3)}
    for t, n, _, g in res:
        if t not in (12, 14):
            continue
        cursor = t == 12
        _, kind, count = struct.unpack_from('<HHH', g, 0)
        entries, blobs = [], []
        for i in range(count):
            e = g[6 + 14 * i:20 + 14 * i]
            rid = struct.unpack_from('<H', e, 12)[0]
            blob = single.get((1 if cursor else 3, rid))
            if blob is None:
                continue
            if cursor:  # group: w, h*2 (u16 each), planes, bits; data starts with hotspot
                w, h2 = struct.unpack_from('<HH', e, 0)
                hx, hy = struct.unpack_from('<HH', blob, 0)
                blob = blob[4:]
                entries.append(struct.pack('<BBBBHHI', w & 0xFF, (h2 // 2) & 0xFF, 0, 0, hx, hy, len(blob)))
            else:
                entries.append(e[:8] + struct.pack('<I', len(blob)))
            blobs.append(blob)
        offset = 6 + 16 * len(entries)
        head = struct.pack('<HHH', 0, 2 if cursor else 1, len(entries))
        table = b''
        for e, blob in zip(entries, blobs):
            table += e + struct.pack('<I', offset)
            offset += len(blob)
        yield ('cursor' if cursor else 'icon', n, head + table + b''.join(blobs))


def main(src, out):
    rows = []

    def record(kind, rel, source, b, fmt='', w='', h='', audio=''):
        rows.append(dict(kind=kind, path=rel, source=source, bytes=len(b),
                         sha256=hashlib.sha256(b).hexdigest(), format=fmt,
                         width=w, height=h, audio=audio))

    for root, _, files in os.walk(src):
        for f in sorted(files):
            p = os.path.join(root, f)
            rel = os.path.relpath(p, src)
            ext = os.path.splitext(f)[1].lower()
            if ext in IMAGE | AUDIO | FONT:
                kind = 'image' if ext in IMAGE else 'audio' if ext in AUDIO else 'font'
                dest = os.path.join(out, {'image': 'images', 'audio': 'audio', 'font': 'fonts'}[kind], rel)
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                shutil.copy2(p, dest)
                b = open(p, 'rb').read()
                if kind == 'image':
                    record(kind, os.path.relpath(dest, out), rel, b, *image_info(b))
                elif kind == 'audio':
                    record(kind, os.path.relpath(dest, out), rel, b, 'wav', audio=wav_info(b))
                else:
                    record(kind, os.path.relpath(dest, out), rel, b, 'ttf')
                if ext == '.pcx':
                    png = os.path.join(out, 'png', os.path.splitext(rel)[0] + '.png')
                    os.makedirs(os.path.dirname(png), exist_ok=True)
                    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', p, png], check=True)
                    pb = open(png, 'rb').read()
                    record('image-converted', os.path.relpath(png, out), rel, pb, *image_info(pb))
            elif ext == '.exe':
                d = open(p, 'rb').read()
                stem = os.path.splitext(f)[0]
                for kind, n, b in icon_files(pe_resources(d)):
                    dest = os.path.join(out, 'exe', stem, f'{kind}_{n}.{"cur" if kind == "cursor" else "ico"}')
                    os.makedirs(os.path.dirname(dest), exist_ok=True)
                    open(dest, 'wb').write(b)
                    record(kind, os.path.relpath(dest, out), f'{rel}#{kind}/{n}', b, dest[-3:])

    rows.sort(key=lambda r: r['path'])
    with open(os.path.join(out, 'manifest.csv'), 'w', newline='', encoding='utf-8') as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    from collections import Counter
    print(Counter(r['kind'] for r in rows), sum(r['bytes'] for r in rows), 'bytes')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(*sys.argv[1:])
