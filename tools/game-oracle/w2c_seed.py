"""W2C-S1: the original started from a state our port made.

w2c_forward.js --cp writes the state between two main-loop passes of our own
run (CMGS, a full record). This tool gives such a state to the original:

  seed CP.cmgs OUT.state [--plant ADDR]
      a .state file w2a_steps.py --from accepts (the game is running, so it is
      resumed without `continue`); --plant flips one heap byte (reverse control)
  seed-rec STEPS_DIR PASS OUT.state
      the same from the original's own recording: its state after PASS
  check A.cmgs B.cmgs [C.cmgs ...] [--plant ADDR] [--keep DIR]
      the original runs from A, with no snapshots on the way, as many passes as
      our port made to B, then its whole machine is compared with B (memory,
      allocator, counters, files; not the stack: dead bytes below the loop's
      frame); goes on from its OWN state to C, and so on; after a difference
      from ours. Position histories (0x10680 bytes) of matches played in full:
      the padding our core does not have (w2b_chain.js, `ok-pad`) is counted
apart. --keep: the original's state at the end of each leg as a .state file.
  day DIR DAY-YEAR OUT.tsv [--plant ADDR] [--until EPOCH]
      the original from DIR/day-DAY-YEAR.cmgs to the next day's start, against
      our next checkpoint; one line more in OUT.tsv (check_days.sh). Exit 0: a
      line was written (or stood there for these two files), 3: a file is
      missing, 4: --until passed, no line
  same-rec DIR_A DIR_B OFFSET
      two recordings of the original: A's state after pass n against B's after
      pass n + OFFSET, for all passes both have

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2c_seed.py check A.cmgs B.cmgs

A day whose end is the same as ours after passes the original made by itself
is confirmed as a whole; its passes one by one only by w2b_chain.js on a
recording (w2a_steps.py --l0-only) made from the seed.
"""
import bisect
import hashlib
import json
import os
import pickle
import sys
import time
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm                     # noqa: E402
import gstate                     # noqa: E402
import w0                         # noqa: E402

HISTORY, RECORD, PAD = 0x10680, 0x1c, {9, 0xa, 0xb, 0x12, 0x13}


def snapshot(st):
    """apply() state -> gamevm snapshot (OpenFile objects, bytes regions)."""
    s = gstate.as_snapshot(st)
    files = {}
    for f, o in st['files'].items():
        of = gamevm.OpenFile(o['path'], o['data'], o['mode'])
        of.pos, of.writing, of.dirty = o['pos'], o['writing'], o['dirty']
        files[f] = of
    s['files'] = files
    for k in ('bases', 'meta'):
        s.pop(k, None)
    return s


def read(path):
    h, pay = gstate.read(path)
    if h['kind'] != 'full':
        raise SystemExit(f'{path}: not a full record')
    st = gstate.apply(gstate.empty(), h, pay)
    s = snapshot(st)
    s['game'] = st['meta'].get('game', st.get('game'))
    return s, h['meta']


def plant(s, a):
    lo = gstate.BASES['heap']
    b = bytearray(s['mem']['heap'])
    b[a - lo] ^= 0x20
    s['mem']['heap'] = bytes(b)


def save(s, path):
    with open(path, 'wb') as f:
        f.write(zlib.compress(pickle.dumps(s, protocol=5), 1))
    print(json.dumps({'state': path, 'mb': round(os.path.getsize(path) / 2**20, 1), 'game': f"{s['game']:08x}"}))


def differs(a, b, limit=12):
    """(what differs but the stack and the thread block, padding bytes)"""
    bad, pad = [x for x in gstate.same(a, b) if x not in ('mem.stack', 'mem.teb')], 0
    out = []
    keys = sorted(a['sizes'])
    n = 0
    for r in ('data', 'heap'):
        if f'mem.{r}' not in bad:
            continue
        x, y, lo = a['mem'][r], b['mem'][r], gstate.BASES[r]
        real = len(x) != len(y)
        for off, k in gstate.diff_ranges(x, y, 1):
            for o in range(off, off + k):
                p = lo + o
                j = bisect.bisect_right(keys, p) - 1
                blk, z = (keys[j], a['sizes'][keys[j]]) if r == 'heap' and j >= 0 else (0, 0)
                live = p < blk + z
                if live and HISTORY <= z < HISTORY + 8 and p - blk < HISTORY and (p - blk) % RECORD in PAD:
                    pad += 1
                    continue
                real = True
                n += 1
                if len(out) < limit:
                    out.append(f"{p:08x} {'live' if live else 'free' if r == 'heap' else 'data'} "
                               f"{f'{blk:x}+{p - blk:x}/{z:x}' if live else ''} {x[o] if o < len(x) else 0:x}!={y[o] if o < len(y) else 0:x}")
        if not real:
            bad.remove(f'mem.{r}')
    return bad, pad, n, out


def outside(s, meta):
    """what w2c_forward.js set from outside just before it wrote this file
    (meta outside: [address, before, after]) set in s too, where s has the
    value from before; the addresses. Any other value stays, and is reported."""
    lo, done = gstate.BASES['data'], []
    if meta.get('outside'):
        b = bytearray(s['mem']['data'])
        for a, was, now in meta['outside']:
            if b[a - lo] == was:
                b[a - lo] = now
                done.append(f'{a:08x}')
        s['mem']['data'] = bytes(b)
    return done


def check(paths, planted=None, keep=None):
    mc = gamevm.GameVM()
    rows, own = [], False
    for a, b in zip(paths, paths[1:]):
        s, ma = read(a)
        if not own:                       # from our state (else: from where the original stands)
            if planted:
                plant(s, planted)
                planted = None
            mc.restore(s)
            mc.uc.ctl_flush_tb()
        game = s['game']
        del s
        procs = w0.processes(mc)
        vt = w0.vtable_names()
        names = {i: vt.get(mc.u32(p), '?') for i, p in procs.items()}
        names[0] = 'KERNEL'
        want, mb = read(b)
        t = time.time()
        for n in range(ma['pass'] + 1, mb['pass'] + 1):
            t1 = time.time()
            if not mc.u8(game + 0xe0) or w0.main_loop_step(mc, procs, names=names):
                break
            if time.time() - t1 > 20:
                print(f"pass {n} {w0.date(mc)} {time.time() - t1:.0f} s, {time.time() - t:.0f} s so far", file=sys.stderr, flush=True)
        row = {'from': ma['date'], 'to': mb['date'], 'got': list(w0.date(mc)), 'passes': mb['pass'] - ma['pass'],
               'first_pass': ma['pass'] + 1, 'from_state_of': 'original' if own else 'ours', 'seconds': round(time.time() - t, 1)}
        got = mc.snapshot()
        row['set_from_outside'] = outside(got, mb)
        for x in row['set_from_outside']:
            mc.uc.mem_write(int(x, 16), got['mem']['data'][int(x, 16) - gstate.BASES['data']:][:1])
        if keep:
            got['game'] = game
            os.makedirs(keep, exist_ok=True)
            save(got, os.path.join(keep, f"{mb['date'][1]}-{mb['date'][0]:03d}-{mb['pass']}.state"))
        bad, row['pad'], row['bytes'], row['at'] = differs(got, want)
        del got
        row['same'] = not bad
        row['differs'] = bad
        own = not bad and not row['pad']
        rows.append(row)
        print(json.dumps(row), flush=True)
    return all(r['same'] for r in rows)


def watch_out(mc, server):
    """a player's match open after a pass, stepped to its end as w2c_watch.py
    does (no client is there, and the clock stands till then); -> calls"""
    arr, n = server + 8, 0
    arr = mc.u32(arr)
    for x in [mc.u32(mc.u32(arr + 4) + 4 * i) for i in range(mc.u16(arr + 8))]:
        k = 0
        while mc.u32(x + 0x5c) != 5:
            if k > 5000:
                raise gamevm.OracleError('the session does not end')
            mc.call(0x005b0d00, [1, 0], ecx=x, limit=200_000_000_000)
            k += 1
        n += k
    return n


def day(folder, name, tsv, planted=None, until=None):
    d, y = map(int, name.split('-'))
    leap = y % 4 == 0 and (y % 100 != 0 or y % 400 == 0)
    d2, y2 = (d + 1, y) if d + 1 < 365 + leap else (0, y + 1)       # days from 0
    a, b = (os.path.join(folder, f'day-{p:03d}-{q}.cmgs') for p, q in ((d, y), (d2, y2)))
    if not (os.path.exists(a) and os.path.exists(b)):
        print(f'{name}: no checkpoint of it or of the next day')
        return 3
    key = '/'.join(hashlib.sha256(open(p, 'rb').read()).hexdigest()[:12] for p in (a, b))
    if planted:
        key += f'/plant {planted:08x}'
    if os.path.exists(tsv) and any(ln.rstrip('\n').split('\t')[-1] == key for ln in open(tsv)):
        return 0
    s, ma = read(a)
    if planted:
        plant(s, planted)
    want, mb = read(b)
    mc = gamevm.GameVM()
    mc.restore(s)
    mc.uc.ctl_flush_tb()
    game = s['game']
    del s
    procs = w0.processes(mc)
    vt = w0.vtable_names()
    names = {i: vt.get(mc.u32(p), '?') for i, p in procs.items()}
    names[0] = 'KERNEL'
    server, stepped = procs[mc.u8(0x00d0d321)], 0
    t, n, start = time.time(), 0, w0.date(mc)[:2]
    # to the next day's start by the original's own calendar, not by our count
    while list(w0.date(mc))[:2] == list(start):
        if until and time.time() > until:
            print(f'{name}: out of time after {n} passes')
            return 4
        if not mc.u8(game + 0xe0) or w0.main_loop_step(mc, procs, names=names):
            break
        n += 1
        stepped += watch_out(mc, server)
    sec = time.time() - t
    got = mc.snapshot()
    left = outside(got, mb)
    bad, pad, k, at = differs(got, want, 200)
    other = [x for x in bad if x not in ('mem.heap', 'mem.data')]
    if n != mb['pass'] - ma['pass']:
        other.append(f"passes: ours {mb['pass'] - ma['pass']}")
    if list(w0.date(mc))[:2] != list(mb['date'])[:2]:
        other.append(f'ends at {w0.date(mc)}')
    same = not bad and not other
    if not os.path.exists(tsv):
        with open(tsv, 'w') as f:
            f.write('day\tpasses\tdiffering bytes\tpadding bytes\tseconds\tresult\tother differences\tfiles\n')
    with open(tsv, 'a') as f:
        f.write('\t'.join(map(str, (name, n, k, pad, round(sec), 'same' if same else 'DIFFERS', ', '.join(other + ([f"left out, set from outside after the day: {' '.join(left)}"] if left else [])) or '-', key))) + '\n')
    if not same:
        with open(f'{tsv}.{name}.txt', 'w') as f:
            f.write('\n'.join([f'differs: {bad} {other}'] + at) + '\n')
    print(f"{name}: {n} passes, {k} bytes differ, {pad} padding bytes, {sec:.0f} s, {f'{stepped} calls of a watched match, ' if stepped else ''}{'same' if same else 'DIFFERS ' + ', '.join(bad + other)}", flush=True)
    return 0


def after_passes(d, first=0):
    """(pass, state) after every pass from `first` on of a recording"""
    idx = json.load(open(os.path.join(d, 'index.json')))['records']
    st = gstate.empty()
    for i, r in enumerate(idx):
        gstate.apply(st, *gstate.read(os.path.join(d, r['file'])))
        if r['pass'] >= first and (i + 1 == len(idx) or idx[i + 1]['pass'] > r['pass']):
            yield r['pass'], st


def same_rec(da, db, offset):
    b = after_passes(db, offset)
    bad = n = 0
    pb, sb = next(b)
    for pa, sa in after_passes(da):
        while pb < pa + offset:
            try:
                pb, sb = next(b)
            except StopIteration:
                pb = 1 << 30
        if pb != pa + offset:
            continue
        n += 1
        x, pad, k, at = differs(sa, sb)
        if x or pad:
            bad += 1
            print(json.dumps({'pass': pa, 'differs': x, 'bytes': k, 'pad': pad, 'at': at[:4]}), flush=True)
    print(json.dumps({'passes_compared': n, 'differ': bad}))
    return n > 0 and not bad


def main():
    a = sys.argv[1:]
    p = keep = until = None
    if '--until' in a:
        i = a.index('--until')
        until = float(a[i + 1])
        del a[i:i + 2]
    if '--keep' in a:
        i = a.index('--keep')
        keep = a[i + 1]
        del a[i:i + 2]
    if '--plant' in a:
        i = a.index('--plant')
        p = int(a[i + 1], 16)
        del a[i:i + 2]
    if a[0] == 'seed':
        s, meta = read(a[1])
        if p:
            plant(s, p)
        save(s, a[2])
    elif a[0] == 'seed-rec':
        idx = json.load(open(os.path.join(a[1], 'index.json')))['records']
        st, game = gstate.empty(), None
        for r in idx:
            if r['pass'] > int(a[2]):
                break
            game = r.get('game', game)
            gstate.apply(st, *gstate.read(os.path.join(a[1], r['file'])))
        s = snapshot(st)
        s['game'] = game
        save(s, a[3])
    elif a[0] == 'day':
        sys.exit(day(a[1], a[2], a[3], p, until))
    elif a[0] == 'same-rec':
        sys.exit(0 if same_rec(a[1], a[2], int(a[3])) else 1)
    elif a[0] == 'check':
        sys.exit(0 if check(a[1:], p, keep) else 1)
    else:
        raise SystemExit(__doc__)


if __name__ == '__main__':
    main()
