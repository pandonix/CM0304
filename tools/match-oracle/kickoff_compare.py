"""Compare the kick-off state the JS port builds from a .pkm with the original's.

Plan phase P1, stream B (exit criterion). For one archive:

  original  Replay (replay_pkm.py, 4.1.5 exe): MATCH::MATCH(0), MATCH::unpack,
            MATCH::start(0, 0), the way the matchday code starts a match.
  port      src/core/build.js run by node from the same starting memory
            (the image's globals and the heap as they are just before the
            MATCH is allocated) and the same .pkm bytes.

What is compared: every engine allocation (the MATCH and everything the
engine allocates while building it, in allocation order, by contents) and the
image's globals. Allocations made by database code (records the archive
embeds: people, clubs, strings) are not engine state; the port does not make
them (see src/core/unpack.js: references become input-interface handles).

Pointers: an aligned dword that points into an engine allocation is compared
as (allocation index, offset), so the database allocations the port skips do
not shift anything. A dword that points to a database object (heap outside
the engine allocations, or the stand-in region) is compared only as "a
database pointer" on both sides. Excluded ranges are listed in EXCLUDE with
the reason for each.

  copy/venv-oracle/bin/python -I tools/match-oracle/kickoff_compare.py \\
      copy/replay/222/members [ids...] [--stage ctor|unpack|start] [--jobs N]

Writes copy/kickoff/<save>/<id>-<stage>.json (the differences) and prints
one line per match.
"""
import argparse
import bisect
import csv
import json
import os
import struct
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import machine                                    # noqa: E402
import replay_pkm as rp                           # noqa: E402

ROOT = machine.ROOT
EXPORT = os.path.join(ROOT, 'copy', 're', 'cm0304-4.1.5-chs', 'export', 'functions.tsv')
CLOSURE = os.path.join(HERE, 'closure-4.1.5.tsv')
OUT = os.path.join(ROOT, 'copy', 'kickoff')
IMAGE_LO, IMAGE_HI = 0x00ab5000, 0x00f95000
STAGES = ('ctor', 'head', 'unpack', 'start')
# 'head': MATCH::unpack up to the first MATCH_TEAM unpack (008e8cbf), so the
# match-level fields, officials, stadium, seed and RESULT/FIXTURE can be
# checked before the teams are ported.
HEAD_STOP = 0x008e8cbf
# 'start@<label>': MATCH::start(0, 0) stopped at a call site (the port's
# start() returns at the same label), to check it piece by piece.
START_STOPS = {'stats': 0x008e0379, 'draws': 0x008e0755, 'persons': 0x008e0af3, 'home': 0x008e0b8f,
               'away': 0x008e0bcb, 'officials': 0x008e0c07, 'referee': 0x008e0c69,
               # inside the home team's setup (009640e0; the first hit is the home team)
               'home-manager': 0x009641f3, 'home-bench': 0x00964211, 'home-players': 0x00964269,
               'home-positions': 0x0096435e}
PKM_HEADER = 12                # bytes before the stream (see src/core/unpack.js)
LIMIT = 20000
# Allocation helpers: the caller that matters is the first frame above them.
ALLOCATORS = {0x009740c0, 0x00429550, 0x00401050, 0x0097acb0, 0x00a40030}
# (grower, its caller) pairs whose allocations are engine memory although
# the grower is shared helper code outside the engine closure.
# The callers are named by the export's function starts that hold the return
# addresses: 005ea230 holds the list add 005ea270, 008e23c0 holds 008e2610.
ENGINE_VIA = {(0x005d2e40, 0x005ea230), (0x005cdab0, 0x008e23c0)}
# Shared growers whose allocations are engine memory when an engine function
# called them: 0052b900 appends to a T_STEP_ARRAY, the MATCH's random logger
# (MATCH+0x427a8) among them.
ENGINE_IF_CALLER = {0x0052b900}

# MATCH-relative ranges left out of the comparison, with the reason.
EXCLUDE = [
    # None needed so far: the commentary handler (MATCH+0x5eec, 0x3bebc bytes)
    # is built exactly, its RANDOM included (the oracle's CRT rand() returns
    # 0; the game seeds it from time(), so between two real runs that RANDOM
    # (MATCH+0x413d4) differs; it only picks commentary variants).
]


# Image globals that belong to the database side, not the engine, with the reason.
IMAGE_EXCLUDE = [
    (0x00d54da4, 0x00d54dac, 'database list of people (pointer, count): grows when an archive embeds a person the game does not know (00741360 -> 00775af0)'),
    (0x00d54e84, 0x00d54eac, 'the person-reference reader\'s three static name strings and their first-use flags (00741360)'),
]


def image_excluded(addr):
    for lo, hi, why in IMAGE_EXCLUDE:
        if lo <= addr < hi:
            return why
    return None


def load_functions():
    fns = []
    for r in csv.reader(open(EXPORT), delimiter='\t'):
        try:
            fns.append((int(r[0], 16), int(r[2])))
        except (ValueError, IndexError):
            pass
    fns.sort()
    cls = {}
    for r in csv.reader(open(CLOSURE), delimiter='\t'):
        if r and not r[0].startswith('#') and r[0] != 'address':
            cls[int(r[0], 16)] = r[3]
    return [f[0] for f in fns], cls


class Original:
    """The original side: a Replay machine that records every allocation from
    the MATCH on, classified as engine or database by its caller."""

    def __init__(self, save_dir):
        from unicorn.x86_const import UC_X86_REG_ESP
        self.starts, self.cls = load_functions()
        self.rp = rp.Replay(save_dir, '4.1.5')
        self.mc = mc = self.rp.mc
        self.allocs = None
        plain = mc.alloc

        def alloc(size, fill=0):
            a = plain(size, fill)
            if self.allocs is not None:
                esp = mc.uc.reg_read(UC_X86_REG_ESP)
                words = struct.unpack('<32I', mc.read(esp, 128))
                self.allocs.append((a, size, self.classify(words)))
            return a
        mc.alloc = alloc

    def fn_of(self, a):
        i = bisect.bisect_right(self.starts, a) - 1
        return self.starts[i] if i >= 0 else None

    def classify(self, words):
        fns = [self.fn_of(w) for w in words if 0x401000 <= w < 0xab0000]
        for i, f in enumerate(fns):
            if f in ALLOCATORS:
                continue
            # The pointer-list grower (005d2e40) called from the list add
            # (005ea270) that TACTIC_ROLES::unpack uses: the role lists'
            # storage belongs to the MATCH_MANAGER, so it is engine memory.
            # Likewise the MATCH's tactic-change list grown by 005cdab0 from
            # the change-log reader (008e2610). See ENGINE_VIA.
            nxt = fns[i + 1] if i + 1 < len(fns) else None
            if (f, nxt) in ENGINE_VIA:
                return 'engine'
            if f in ENGINE_IF_CALLER and self.cls.get(nxt) == 'engine':
                return 'engine'
            return 'engine' if self.cls.get(f) == 'engine' else 'db:%08x' % (f or 0)
        return 'engine'                       # the MATCH itself (allocated from Python)

    def snapshot_pre(self):
        mc = self.mc
        return {'heap_base': machine.HEAP, 'brk': mc.brk,
                'heap': mc.read(machine.HEAP, mc.brk - machine.HEAP),
                'image': mc.read(IMAGE_LO, IMAGE_HI - IMAGE_LO),
                'sizes': sorted(mc.sizes.items())}

    def build(self, pkm, stage, restore_is_away=False):
        mc, A = self.mc, self.rp.A
        data, version = rp.read_pkm_file(pkm)
        st = rp.Stream(mc, data, version, A(rp.FILE_STREAM_VT))
        self.rp.db.stream = st
        self.allocs = []
        m = mc.alloc(self.rp.match_size)
        mc.call(A(rp.MATCH_CTOR), [0], ecx=m)
        if stage == 'head':
            from unicorn import UC_HOOK_CODE
            hit = []

            def stop(uc, addr, size, _):
                hit.append(st.pos)
                uc.emu_stop()
            h = mc.uc.hook_add(UC_HOOK_CODE, stop, begin=HEAD_STOP, end=HEAD_STOP)
            try:
                mc.call(A(rp.MATCH_UNPACK), [st.obj], ecx=m)
            except machine.OracleError:
                if not hit:
                    raise
            mc.uc.hook_del(h)
            if not hit:
                raise machine.OracleError(f'{pkm}: MATCH::unpack ended before the teams')
            self.head_pos = hit[0]
        elif stage != 'ctor':
            ok, _ = mc.call(A(rp.MATCH_UNPACK), [st.obj], ecx=m)
            if not ok & 0xff or st.pos != len(data):
                raise machine.OracleError(f'{pkm}: MATCH::unpack failed at {st.pos}')
        if stage == 'start' or stage.startswith('start@'):
            # The competition's +0x60 from the archive (MATCH +0x3e), as
            # replay_pkm builds it; the port's runner does the same.
            self.rp.set_competition_from_archive(m)
        if restore_is_away and (stage == 'start' or stage.startswith('start@')):
            rp.set_is_away(mc, m)             # MATCH_TEAM +0x27, replay_pkm's input step
        if stage == 'start':
            mc.call(A(rp.MATCH_START), [0, 0], ecx=m)
        elif stage.startswith('start@'):
            from unicorn import UC_HOOK_CODE
            at = START_STOPS[stage[6:]]
            hit = []

            def stop_at(uc, addr, size, _):
                hit.append(addr)
                uc.emu_stop()
            h = mc.uc.hook_add(UC_HOOK_CODE, stop_at, begin=at, end=at)
            try:
                mc.call(A(rp.MATCH_START), [0, 0], ecx=m)
            except machine.OracleError:
                if not hit:
                    raise
            mc.uc.hook_del(h)
            if not hit:
                raise machine.OracleError(f'{pkm}: MATCH::start never reached {stage}')
        allocs, self.allocs = self.allocs, None
        return m, allocs


def restore_rule(save_dir, pkm, mode):
    """Whether MATCH_TEAM +0x27 is restored before start: replay_pkm's rule
    (not for a match the game played in a session, archive_session) unless forced."""
    if mode != 'auto':
        return mode == 'on'
    try:
        aid = int(os.path.basename(pkm)[6:-4])
    except ValueError:
        return True
    return not rp.archive_session(save_dir, aid)


def dump_original(save_dir, pkm, stage, pre_path=None, restore_is_away=False):
    o = Original(save_dir)
    pre = o.snapshot_pre()
    pre['restore_is_away'] = restore_is_away
    m, allocs = o.build(pkm, stage, restore_is_away)
    # The save's kits of the club stand-ins (by uid; replay_pkm gives them
    # to the CLUB records the archive's clubs point at); the port's runner
    # answers its kit-colour input from the same records.
    pre['club_kits'] = o.rp.kits_served()
    mc = o.mc
    eng = [(a, n) for a, n, k in allocs if k == 'engine']
    return {
        'pre': pre, 'match': m, 'head_pos': getattr(o, 'head_pos', None),
        'engine': [(a, n, mc.read(a, n)) for a, n in eng],
        'db': [(a, n, k) for a, n, k in allocs if k != 'engine'],
        'image': mc.read(IMAGE_LO, IMAGE_HI - IMAGE_LO),
    }


def run_port(pre, pkm, stage, workdir):
    """Run src/core/build.js under node from the original's starting memory."""
    hp = os.path.join(workdir, 'heap.bin')
    ip = os.path.join(workdir, 'image.bin')
    op = os.path.join(workdir, 'port.json')
    open(hp, 'wb').write(pre['heap'])
    open(ip, 'wb').write(pre['image'])
    meta = {'heap_base': pre['heap_base'], 'brk': pre['brk'], 'image_base': IMAGE_LO,
            'sizes': pre['sizes'], 'heap': hp, 'image': ip, 'pkm': os.path.abspath(pkm),
            'stage': stage, 'out': op, 'restore_is_away': bool(pre.get('restore_is_away')),
            'club_kits': pre.get('club_kits', {})}
    mp = os.path.join(workdir, 'meta.json')
    json.dump(meta, open(mp, 'w'))
    runner = os.path.join(ROOT, 'src', 'io', 'kickoff-run.js')
    r = subprocess.run(['node', runner, mp], capture_output=True, text=True)
    if r.returncode:
        raise machine.OracleError('port failed: ' + (r.stderr or r.stdout)[-2000:])
    doc = json.load(open(op))
    eng = [(a, n, open(os.path.join(workdir, f), 'rb').read()) for a, n, f in doc['engine']]
    return {'match': doc['match'], 'engine': eng,
            'image': open(os.path.join(workdir, doc['image']), 'rb').read(),
            'handles': doc.get('handles', []), 'pos': doc.get('pos')}


class Space:
    """Classifies a dword value of one side: engine (index, offset), db or plain."""

    def __init__(self, engine, db_ranges, handle_lo=None, handle_hi=None):
        self.starts = [a for a, n, _ in engine]
        self.ends = [a + max(n, 1) for a, n, _ in engine]
        self.db = sorted(db_ranges)
        self.hlo, self.hhi = handle_lo, handle_hi

    def what(self, v):
        i = bisect.bisect_right(self.starts, v) - 1
        if i >= 0 and v < self.ends[i]:
            return ('eng', i, v - self.starts[i])
        if rp.STANDIN <= v < rp.STANDIN + rp.STANDIN_SIZE:
            return ('db',)
        if self.hlo is not None and self.hlo <= v < self.hhi:
            return ('db',)
        for a, e in self.db:
            if a <= v < e:
                return ('db',)
        return None


def excluded(off_in_match):
    for lo, hi, why in EXCLUDE:
        if lo <= off_in_match < hi:
            return why
    return None


def compare(orig, port, limit=200):
    diffs = []
    oe, pe = orig['engine'], port['engine']
    if [n for _, n, _ in oe] != [n for _, n, _ in pe]:
        diffs.append({'what': 'allocation sizes differ',
                      'original': [n for _, n, _ in oe], 'port': [n for _, n, _ in pe]})
        return diffs
    # The heap as it was before the MATCH (stand-in lists, the interned
    # string heap, the tactic library) is database memory on both sides.
    pre = (orig['pre']['heap_base'], orig['pre']['brk'])
    o_db = [(a, a + n) for a, n, _ in orig['db']] + [pre]
    so = Space(oe, o_db)
    sp = Space(pe, [pre], *(port['handles'] or (None, None)))
    for idx, ((oa, n, ob), (pa, _, pb)) in enumerate(zip(oe, pe)):
        if ob == pb:
            continue
        # Database pointers the original keeps at unaligned offsets (the
        # string objects inside TACTICS sit at +6, +0x12, +0x1e): bytes
        # covered by an unaligned dword that is a database pointer on both
        # sides count as equal.
        explained = set()
        for j in range(n - 3):
            if (oa + j) % 4 and ob[j:j + 4] != pb[j:j + 4]:
                ov, pv = struct.unpack_from('<I', ob, j)[0], struct.unpack_from('<I', pb, j)[0]
                if so.what(ov) == ('db',) and sp.what(pv) == ('db',):
                    explained.update(range(j, j + 4))
        k = 0
        while k < n:
            if k + 4 <= n and (oa + k) % 4 == 0:
                ow, pw = ob[k:k + 4], pb[k:k + 4]
                if ow != pw:
                    ov, pv = struct.unpack('<I', ow)[0], struct.unpack('<I', pw)[0]
                    a, b = so.what(ov), sp.what(pv)
                    if not (a and a == b) and not all(
                            k + i in explained for i in range(4) if ow[i] != pw[i]):
                        why = excluded(k) if idx == 0 else None
                        if not why:
                            diffs.append({'alloc': idx, 'size': n, 'offset': hex(k),
                                          'original': hex(ov), 'port': hex(pv),
                                          'original_kind': a, 'port_kind': b})
                k += 4
            else:
                if ob[k] != pb[k] and k not in explained and not (idx == 0 and excluded(k)):
                    diffs.append({'alloc': idx, 'size': n, 'offset': hex(k),
                                  'original': ob[k], 'port': pb[k]})
                k += 1
            if len(diffs) >= limit:
                return diffs
    oi, pi = orig['image'], port['image']
    if oi != pi:
        for k in range(0, len(oi), 4):
            if oi[k:k + 4] != pi[k:k + 4]:
                ov, pv = struct.unpack_from('<I', oi, k)[0], struct.unpack_from('<I', pi, k)[0]
                a, b = so.what(ov), sp.what(pv)
                if not (a and a == b) and not image_excluded(IMAGE_LO + k):
                    diffs.append({'image': hex(IMAGE_LO + k), 'original': hex(ov), 'port': hex(pv)})
                    if len(diffs) >= limit:
                        break
    return diffs


def ranges(diffs):
    """Differences grouped into runs: (where, first offset, last offset, count)."""
    out = []
    for d in diffs:
        where = ('image', 0) if 'image' in d else ('alloc', d.get('alloc', -1))
        off = int(d['image'] if 'image' in d else d.get('offset', '0x0'), 16)
        if out and out[-1][0] == where[0] and out[-1][1] == where[1] and off - out[-1][3] <= 16:
            out[-1][3] = off
            out[-1][4] += 1
        else:
            out.append([where[0], where[1], off, off, 1])
    return [f'{w} {i} {lo:#x}..{hi:#x} ({n})' for w, i, lo, hi, n in out]


def perturbed(pkm, seed, wd):
    """A copy of the archive with a few bytes changed (seeded): inputs the
    saves never hold, for the readers' branches and fix-ups. Kept only when
    the original still accepts it."""
    import random
    r = random.Random(f'{os.path.abspath(pkm)}:{seed}')
    b = bytearray(open(pkm, 'rb').read())
    for _ in range(r.randint(1, 8)):
        k = r.randrange(PKM_HEADER, len(b))
        b[k] = r.choice([0, 0xff, 1, 2, 0x80, r.randrange(256), b[k] ^ (1 << r.randrange(8))])
    out = os.path.join(wd, f'p{seed}-' + os.path.basename(pkm))
    open(out, 'wb').write(b)
    return out


def one(job):
    save_dir, aid, stage = job[:3]
    seed = job[3] if len(job) > 3 else None
    pkm = job[4] if len(job) > 4 else os.path.join(save_dir, f'match_{aid}.pkm')
    mode = job[5] if len(job) > 5 else 'auto'
    restore = restore_rule(save_dir, pkm, mode)
    if seed is not None:
        pwd = tempfile.mkdtemp()
        pkm = perturbed(pkm, seed, pwd)
        try:
            orig = dump_original(save_dir, pkm, stage, restore_is_away=restore)
        except Exception as e:                   # noqa: BLE001
            import shutil
            shutil.rmtree(pwd, ignore_errors=True)
            return {'save': 'perturbed', 'id': f'{aid}:{seed}', 'stage': stage, 'skipped': str(e)[-200:]}
        try:
            with tempfile.TemporaryDirectory() as wd:
                port = run_port(orig['pre'], pkm, stage, wd)
                diffs = compare(orig, port, limit=LIMIT)
        except Exception as e:                   # noqa: BLE001
            return {'save': 'perturbed', 'id': f'{aid}:{seed}', 'stage': stage, 'error': str(e)[-1500:]}
        finally:
            import shutil
            shutil.rmtree(pwd, ignore_errors=True)
        return {'save': 'perturbed', 'id': f'{aid}:{seed}', 'stage': stage,
                'engine_allocations': len(orig['engine']), 'engine_bytes': sum(n for _, n, _ in orig['engine']),
                'differences': len(diffs), 'ranges': ranges(diffs), 'first': diffs[:10]}
    save = os.path.basename(os.path.dirname(os.path.abspath(save_dir))) \
        if os.path.basename(save_dir) == 'members' else os.path.basename(save_dir)
    try:
        orig = dump_original(save_dir, pkm, stage, restore_is_away=restore)
        with tempfile.TemporaryDirectory() as wd:
            port = run_port(orig['pre'], pkm, stage, wd)
            diffs = compare(orig, port, limit=LIMIT)
    except Exception as e:                       # noqa: BLE001 (one line per match)
        return {'save': save, 'id': aid, 'stage': stage, 'error': str(e)[-1500:]}
    if stage == 'head' and port.get('pos') != orig['head_pos']:
        diffs.insert(0, {'what': 'stream position at the teams', 'original': orig['head_pos'], 'port': port.get('pos')})
    res = {'save': save, 'id': aid, 'stage': stage, 'restore_is_away': restore,
           'engine_allocations': len(orig['engine']),
           'ranges': ranges(diffs),
           'engine_bytes': sum(n for _, n, _ in orig['engine']),
           'db_allocations': len(orig['db']), 'differences': len(diffs), 'first': diffs[:40]}
    d = os.path.join(OUT, save)
    os.makedirs(d, exist_ok=True)
    json.dump(res, open(os.path.join(d, f'{aid}-{stage}.json'), 'w'), indent=1)
    return res


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('save_dir')
    ap.add_argument('ids', nargs='*', type=int)
    ap.add_argument('--stage', default='start', choices=STAGES + tuple('start@' + k for k in START_STOPS))
    ap.add_argument('--jobs', type=int, default=1)
    ap.add_argument('--perturb', type=int, default=0,
                    help='instead of the archives, N perturbed copies of each (see perturbed())')
    ap.add_argument('--archive', action='append', default=[],
                    help='compare this archive (built for tests) with the save_dir database')
    ap.add_argument('--restore-is-away', default='auto', choices=['auto', 'on', 'off'],
                    help='MATCH_TEAM +0x27 before start on both sides: auto = replay_pkm rule '
                         '(restored unless a human club plays), on, off')
    a = ap.parse_args()
    if a.archive:
        a.ids = [0]
    ids = a.ids or sorted(int(f[6:-4]) for f in os.listdir(a.save_dir)
                          if f.startswith('match_') and f.endswith('.pkm'))
    R = a.restore_is_away
    jobs = [(a.save_dir, os.path.basename(f), a.stage, None, f, R) for f in a.archive] if a.archive else \
        [(a.save_dir, i, a.stage, None, os.path.join(a.save_dir, f'match_{i}.pkm'), R) for i in ids] \
        if not a.perturb else \
        [(a.save_dir, i, a.stage, k, os.path.join(a.save_dir, f'match_{i}.pkm'), R)
         for i in ids for k in range(a.perturb)]
    if a.jobs > 1:
        from multiprocessing import Pool
        with Pool(a.jobs) as p:
            results = p.map(one, jobs)
    else:
        results = [one(j) for j in jobs]
    ok = 0
    skipped = [r for r in results if 'skipped' in r]
    results = [r for r in results if 'skipped' not in r]
    if skipped:
        print(f'{len(skipped)} perturbed archives the original rejects (left out)')
    for r in results:
        if 'error' in r:
            lines = (r['error'] or '').splitlines()
            print(r['id'], 'ERROR', next((l.strip() for l in lines if 'Error' in l and ':' in l), lines[-1] if lines else ''))
            if os.environ.get('KC_VERBOSE'):
                print('\n'.join(lines[-25:]))
        else:
            ok += r['differences'] == 0
            if a.perturb and r['differences'] == 0:
                continue
            print(r['id'], r['stage'], 'equal' if r['differences'] == 0 else f"{r['differences']}+ differences",
                  '+0x27 restored' if r.get('restore_is_away') else '+0x27 as archived',
                  f"({r['engine_allocations']} engine allocations, {r['engine_bytes']} bytes)")
            if r['differences'] and os.environ.get('KC_VERBOSE'):
                print('  ', r.get('ranges', [])[:8])
                for d in r.get('first', [])[:6]:
                    print('  ', d)
    print(f'{ok}/{len(results)} equal at stage {a.stage}')


if __name__ == '__main__':
    main()
