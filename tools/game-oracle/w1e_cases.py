"""W1-E: targeted calls of the original, for the branches the real load
does not take (version gates, the a6 flag, read failures, odd counts).

Each case starts from the state at the entry to one recorded call of a
function in a W1-E trace (w1e_trace.py), changes the input, and runs the
original from there in Unicorn:

  ver    the database version (u16 0x00d54f76, DATABASE +0xae; the read
         methods' database argument is that DATABASE) set to K-1, K, K+1
         for each version gate K of the function;
  sver   the stream's version (FILE_STREAM +0x42a, what DATA_STREAM vf4
         answers) likewise;
  a6     the sixth argument (the template's a3: 1 in the load) set to 0;
  fail   reads fail after k more bytes, for every k below what the call
         reads: the stream's buffer is cut at POS + k and its file put at
         its end, so the next refill gets nothing;
  buf    bytes of the stream's buffer at POS + offset replaced (counts,
         type bytes, values that pick a branch).

A case file (copy/game-oracle/w1e/cases/<function>.cases) is a sequence of
u32 length + CMGS blob, one per case: header meta {f, base, rec, mods, esp,
ecx, eax}; the record is the change the original made, relative to the
base state with the mods applied. The JS test (src/test/game-db.test.js)
rebuilds the base from the trace, applies the same mods, runs the port and
compares with base + change (game-trace.js diffState). Each case's run
also notes the branch directions it took (<function>.json: union over the
cases, per function).

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1e_cases.py [function ...]
"""
import collections
import json
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1e_trace as et                       # noqa: E402
import w1d_trace as wt                       # noqa: E402
import gstate                                # noqa: E402
from unicorn.x86_const import UC_X86_REG_EAX  # noqa: E402

VERSION = 0x00d54f76
DATABASE = 0x00d54ec8
BUF, POS, LEN, SVER = 0x12, 0x414, 0x418, 0x42a
OUT = os.path.join(et.OUTD, 'cases')

# function -> (trace, {kind: params}); argument 1 is the stream throughout
CASES = {
    0x0074c280: ('award', {'ver': [0x3c, 0x50, 0x5a, 0x83], 'sver': [0x2d], 'a6': 1, 'fail': 1, 'fail_ver': [0x59]}),
    0x0079cb90: ('award', {'ver': [0x5a], 'fail': 1, 'fail_ver': [0x59]}),
    0x009ad9f0: ('award', {'fail': 1}),
    0x00775b20: ('continent', {'ver': [0x4e, 0x5c], 'a6': 1, 'fail': 1, 'buf5c': 1}),
    0x00772b50: ('injury', {'ver': [0x2f], 'a6': 1}),
    0x00793890: ('media_source', {'ver': [0x56], 'a6': 1, 'fail': 1, 'sweep': (0x30, (0, 0x80))}),
    0x00721a20: ('language', {'ver': [0x3c], 'a6': 1}),
    0x0078bfa0: ('region', {'a6': 1}),
    0x0079d5b0: ('sponsor', {'ver': [0x4e], 'a6': 1, 'fail': 1}),
    0x007a1ad0: ('stadium_change', {'a6': 1}),
    0x007762a0: ('stage_name', {'a6': 1}),
    0x0079c1e0: ('weather', {'a6': 1, 'fail': 1, 'weather': 1}),
    0x00772dd0: ('player_type', {'a6': 1, 'fail': 1}),
    0x00798c20: ('person_data', {'sver': [0x3c], 'a6': 1}),
    0x0071ec90: ('playing_data', {'ver': [0x3c, 0x66, 0x7e], 'a6': 1, 'fail': 1}),
    0x00788a70: ('non_playing_data', {'ver': [0x3c], 'a6': 1}),
    0x0079d040: ('comp_history', {'a6': 1}),
    0x007a16a0: ('starting_injury', {'a6': 1, 'fail': 1}),
    0x0079d6e0: ('starting_confidence', {'a6': 1, 'fail': 1}),
    0x009741b0: ('award', {'order': 1}),
    0x009741e0: ('award', {'order': 1}),
    0x009742a0: ('continent', {'order': 1}),
}


def in_records(name):
    """[(record index, meta)] of the 'in' records of a trace."""
    out = []
    with open(os.path.join(et.OUTD, f'{name}.trace'), 'rb') as f:
        k = 0
        while True:
            hd = f.read(4)
            if not hd:
                break
            blob = f.read(struct.unpack('<I', hd)[0])
            h, _ = gstate.decode(blob)
            if h['meta'].get('ev') == 'in':
                out.append((k, h['meta']))
            k += 1
    return out


def u32(mc, a):
    return struct.unpack('<I', mc.read(a, 4))[0]


THISCALL_STREAM = {0x009741b0, 0x009741e0, 0x009742a0}   # the stream in ecx


def stream_of(f, meta):
    return meta['ecx'] if f in THISCALL_STREAM else meta['w'][1]


def file_of(mc, stream):
    return u32(mc, stream + 0xc)


class Case:
    def __init__(self, base_name, rec, meta):
        self.base, self.rec, self.meta = base_name, rec, meta
        self.st = wt.trace_state(base_name, rec)

    def vm(self):
        return wt.to_vm(self.st)

    def run(self, mods, out, cover):
        """Apply mods, run the call, write the case record to `out`; the
        result (eax, changed?)."""
        mc = self.vm()
        e = self.meta
        stream = stream_of(int(e['f'], 16), e)
        for kind, *a in mods:
            if kind == 'mem':
                mc.uc.mem_write(a[0], bytes.fromhex(a[1]))
            elif kind == 'eof':          # the stream's file at its end
                fo = mc.files[file_of(mc, stream)]
                fo.pos = len(fo.data)
        tr = wt.Tracer(mc, os.devnull, e['esp'])
        tr.f.close()
        tr.f = out
        tr.prev = tr.snap()
        tr.prev_sizes = dict(mc.sizes)
        tr.prev_ov = dict(mc.vfs.overlay)
        tr.files_prev = {fa: (o, (id(o.data), len(o.data))) for fa, o in mc.files.items()}
        sel = et.Sampler(mc, set(et.e_functions()), select=True)
        eax = wt.invoke(mc, int(e['f'], 16), e['ecx'], e['esp'], e.get('edx', 0))
        for key, v in sel.cover.items():
            cover.setdefault(key, v)
        tr.record({'ev': 'case', 'f': e['f'], 'base': self.base, 'rec': self.rec, 'mods': mods, 'esp': e['esp'],
                   'ecx': e['ecx'], 'w': e['w'], 'eax': uc_eax(mc)})
        return eax, mc


def uc_eax(mc):
    return mc.uc.reg_read(UC_X86_REG_EAX)


def stream_room(st, stream):
    """Bytes left in the stream's buffer, and its POS (the stream is a
    local of the DATABASE load, on the stack)."""
    mc = wt.to_vm(st)
    pos, ln = struct.unpack('<ii', mc.read(stream + POS, 8))
    return ln - pos, pos


def build(f, out_path):
    name, kinds = CASES[f]
    ins = [(k, m) for k, m in in_records(name) if int(m['f'], 16) == f]
    if not ins:
        raise SystemExit(f'{f:08x}: no recorded call in {name}')
    cover = {}
    n = 0
    log = []
    with open(out_path, 'wb') as out:
        base = Case(name, *ins[0])
        stream = stream_of(f, base.meta)

        def go(mods, why, case=None):
            nonlocal n
            eax, mc = (case or base).run(mods, out, cover)
            n += 1
            log.append([why, eax & 0xff])
            return mc
        go([], 'as recorded')
        for K in kinds.get('ver', []):
            for v in (K - 1, K, K + 1):
                go([['mem', VERSION, struct.pack('<H', v).hex()]], f'version {v:#x}')
        for K in kinds.get('sver', []):
            for v in (K - 1, K, K + 1):
                go([['mem', stream + SVER, struct.pack('<H', v).hex()]], f'stream version {v:#x}')
        if kinds.get('a6'):
            go([['mem', base.meta['esp'] + 0x18, '00000000']], 'a6 = 0')
        if kinds.get('order'):
            cur = u32(base.vm(), stream + 4)
            go([['mem', stream + 4, struct.pack('<I', 0 if cur == 1 else 1).hex()]], 'byte order the other way')
        def fail_cases(extra, tag):
            # the recorded call with the most bytes left in its stream's
            # buffer; the bytes it reads there (POS before and after, no
            # refill); then each cut-off point below that
            best = None
            for k, m in ins:
                c = Case(name, k, m)
                room, pos = stream_room(c.st, stream_of(f, m))
                if best is None or room > best[0]:
                    best = (room, pos, c)
            room, pos, pick = best
            s2 = stream_of(f, pick.meta)
            _, mc1 = pick.run(extra, open(os.devnull, 'wb'), {})
            used = u32(mc1, s2 + POS) - pos
            if not 0 < used <= room:
                log.append([f'fail{tag}: no call reads inside its buffer', used, room])
                return
            for k in range(used):
                go(extra + [['mem', s2 + LEN, struct.pack('<i', pos + k).hex()], ['eof']], f'fail after {k} bytes{tag}', pick)
        if kinds.get('fail'):
            fail_cases([], '')
        for v in kinds.get('fail_ver', []):
            fail_cases([['mem', VERSION, struct.pack('<H', v).hex()]], f', version {v:#x}')
        if kinds.get('sweep'):
            # each of the record's first n bytes set to each value
            n, values = kinds['sweep']
            room, pos = stream_room(base.st, stream)
            for off in range(min(n, room)):
                for v in values:
                    go([['mem', stream + BUF + pos + off, f'{v:02x}']], f'buffer +{off} = {v:#x}')
        if kinds.get('weather2'):
            # the fix-up's other side: the third block's first word 0 and the
            # fourth's 1 (either byte order), the blocks 19..23 bytes apart
            room, pos = stream_room(base.st, stream)
            for o1 in range(30, 60):
                for d in range(19, 24):
                    for one in ('0001', '0100'):
                        go([['mem', stream + BUF + pos + o1, '0000'], ['mem', stream + BUF + pos + o1 + d, one]],
                           f'buffer +{o1} = 0, +{o1 + d} = {one}')
        if kinds.get('buf5c'):
            # the byte read into +0x5c is the fourth u8 after... found by
            # trying values at each of the first offsets of the record
            room, pos = stream_room(base.st, stream)
            for off in range(0, 8):
                for v in (0, 1, 2):
                    for ver in (0x5b, 0x5c):
                        go([['mem', stream + BUF + pos + off, f'{v:02x}'], ['mem', VERSION, struct.pack('<H', ver).hex()]],
                           f'buffer +{off} = {v}, version {ver:#x}')
        if kinds.get('weather'):
            # the fix-up of the four first words: try equal / different values
            room, pos = stream_room(base.st, stream)
            for off in range(0, 0x60, 2):
                go([['mem', stream + BUF + pos + off, '0000']], f'buffer +{off} = 0000')
    res = {'function': f'{f:08x}', 'trace': name, 'cases': n, 'log': log,
           'directions_taken': {f'{j:08x}:{d}': [f'{g:08x}', k] for (j, d), (g, k) in cover.items()}}
    json.dump(res, open(out_path.replace('.cases', '.json'), 'w'), indent=1)
    return res


def main():
    os.makedirs(OUT, exist_ok=True)
    wt.OUTD = et.OUTD
    want = [int(a, 16) for a in sys.argv[1:]] or sorted(CASES)
    for f in want:
        try:
            r = build(f, os.path.join(OUT, f'{f:08x}.cases'))
        except Exception as x:          # noqa: BLE001 - report and go on
            print(f'{f:08x} FAILED {type(x).__name__}: {x}')
            sys.stdout.flush()
            continue
        print(f'{f:08x}', r['cases'], 'cases', json.dumps(r['log'])[:300])
        sys.stdout.flush()


if __name__ == '__main__':
    main()
