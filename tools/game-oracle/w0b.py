"""W0-B: wider samples of the original's day loop in Unicorn.

Builds on w0.py (load, the continue handler's effect, the main loop).
Every state and log is derived from a save and goes to
copy/game-oracle/<save>/.

  span   from a state (default loaded.state) press continue with the stop
         date --days ahead (the original's continue uses 7) and run the
         main loop; at every change of day the time is recorded and, with
         --snap, the state is written to <tag>-d<k>.state. --max-days stops
         the call early (the state written then still has the game running;
         a later span --from that state resumes the loop without pressing
         continue again). --trace counts the functions entered, per day.
  twice  the same span twice from one state in one process; the two end
         states compared with heapdiff (and the digests kept, to compare
         with a span run in another process).
  dates  the date each .cm4 in the game's user data is at (read from the
         save's game_db member header: quarter-hour slot, day of year,
         year), to choose samples near month and season ends.

  copy/venv-oracle/bin/python -I tools/game-oracle/w0b.py span  --save 222 --days 7 --tag week --snap
  copy/venv-oracle/bin/python -I tools/game-oracle/w0b.py twice --save 222 --days 7 --tag week
"""
import argparse
import collections
import json
import os
import pickle
import sys
import time
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import gamevm                                    # noqa: E402
from gamevm import machine                       # noqa: E402
import heapdiff                                  # noqa: E402
import w0                                        # noqa: E402
from w0 import DATE_ADD, DB, date, processes, vtable_names, main_loop_step, out_dir   # noqa: E402

STATE_EXT = '.state'


def state_path(save, name):
    return os.path.join(out_dir(save), name + STATE_EXT)


# Human manager online (see docs/game-oracle.md): the screen client is not
# run, so what the server sends it is dropped at the client's message slot.
CLIENT_RECEIVE = 0x009e46e0      # SCREEN_CLIENT_MANAGER, PROCESS slot 5 (ret 0xc)
CLIENT_SEEN = 0x0043f290         # GAME: first step of every client message (adds the client window)
HUMAN_READY = 0x0043a6f0         # GAME: a client's continue / not-ready (8 args)
CAN_CONTINUE = 0x0043a060        # GAME: why a human may not continue yet (query form with an out byte)
HNP_PROCESS_ID = 0x00d0d30d      # byte: HUMAN_NON_PLAYER_MANAGER's process id
GET_PROCESS = 0x009824d0         # process by id
KEEP = ('game', 'day_index', 'client_hdr', 'ui_skip')


def install_ui_skip(mc):
    """The screen client's receive slot returns at once (3 args, as its
    own ret 0xc): the client UI does not run in the oracle."""
    from unicorn import UC_HOOK_CODE
    gamevm.SKIP.setdefault(CLIENT_RECEIVE, (0, 12, 'screen client receives a server message (no UI here)'))
    mc.uc.hook_add(UC_HOOK_CODE, mc._skip_game, begin=CLIENT_RECEIVE, end=CLIENT_RECEIVE)
    mc.uc.ctl_flush_tb()


def read_state(save, name):
    st = pickle.loads(zlib.decompress(open(state_path(save, name), 'rb').read()))
    mc = gamevm.GameVM()
    mc.restore(st)
    mc.uc.ctl_flush_tb()
    if st.get('ui_skip'):
        install_ui_skip(mc)
    return mc, st


def write_state(mc, save, name, game, extra=None):
    st = mc.snapshot()
    st['game'] = game
    if extra:
        st.update(extra)
    blob = zlib.compress(pickle.dumps(st, protocol=5), 1)
    open(state_path(save, name), 'wb').write(blob)
    return round(len(blob) / 2**20, 1)


def press_continue(mc, game, days, hdr=None):
    """What 0043a6f0 does once every human manager is ready (all of them
    marked ready, GAME+0xd8 = their count), with the stop date `days`
    ahead (the original uses 7), then the running flag GAME+0xe0.
    With hdr (a client attached by `attach`): the original 0043a6f0 itself
    (header, ready = 1, human 0 = the window's current one, p5 0, p6 1 =
    skip the can-continue check, see below); then only the stop date is
    moved to `days` ahead."""
    if hdr:
        # The save's human has a news item waiting for his decision
        # (0043a060 reason 2: a NEWS item of his whose vf +0x34 is -2), so
        # the plain continue (0043a6f0 with p6 = 0) only tells the client
        # why not (probe). Without a client to decide, the continue is
        # made with p6 = 1, which skips that check: the original passes it
        # so from 0043b5b0 and 0043b220. The item stays undecided.
        mc.call(HUMAN_READY, [hdr, 1, 0, 0, 1, 0, 0, 0], ecx=game, limit=2_000_000_000)
        if not mc.u8(game + 0xe0):
            raise gamevm.OracleError('continue did not start the game (GAME+0xe0 still 0)')
        if days != 7:
            tmp = mc.alloc(0x10)
            r, _ = mc.call(DATE_ADD, [tmp, days], ecx=DB + 0xd0)
            mc.w16(game + 0xea, mc.u16(r + 6))
            mc.w16(game + 0xe8, mc.u16(r + 4))
            mc.w8(game + 0xec, mc.u8(r + 8))
            mc.free(tmp)
        return
    n = mc.u32(game + 0xd4)
    lst = game + 0xcc                    # the array object itself (w0.py reads a pointer here; n is 0 there)
    if n:
        get = mc.u32(mc.u32(lst) + 0x24)
        for i in range(n):
            h, _ = mc.call(get, [i], ecx=lst)
            if not mc.u8(h + 0x18):
                mc.w8(h + 0x18, 1)
    mc.w32(game + 0xd8, n)
    tmp = mc.alloc(0x10)
    r, _ = mc.call(DATE_ADD, [tmp, days], ecx=DB + 0xd0)
    mc.w16(game + 0xea, mc.u16(r + 6))
    mc.w16(game + 0xe8, mc.u16(r + 4))
    mc.w8(game + 0xec, mc.u8(r + 8))
    mc.free(tmp)
    mc.w8(game + 0xe0, 1)


def run_loop(mc, game, max_days=None, max_ticks=5000, on_day=None, max_seconds=None):
    """The main loop while GAME's running flag is set. on_day(k, info) is
    called after the pass in which the date changed (k = 1, 2, ...).
    Stops early after max_days changes of day. Returns per-day info."""
    procs = processes(mc)
    vt = vtable_names()
    names = {i: vt.get(mc.u32(p), '?') for i, p in procs.items()}
    names[0] = 'KERNEL'
    days = []
    t_start = t_day = time.time()
    ticks_day = 0
    ticks = 0
    cur = date(mc)[:2]
    status = 0
    while mc.u8(game + 0xe0) and ticks < max_ticks:
        status = main_loop_step(mc, procs, names=names)
        ticks += 1
        ticks_day += 1
        now = date(mc)[:2]
        if now != cur:
            info = {'day': list(now), 'seconds': round(time.time() - t_day, 1), 'ticks': ticks_day,
                    'running': mc.u8(game + 0xe0)}
            days.append(info)
            if on_day:
                on_day(len(days), info)
            cur = now
            t_day, ticks_day = time.time(), 0
            if max_days and len(days) >= max_days:
                break
        if status:
            break
        if max_seconds and time.time() - t_start > max_seconds:
            break
    return {'days': days, 'ticks': ticks, 'status': status, 'running': mc.u8(game + 0xe0),
            'to': date(mc), 'tail_ticks': ticks_day, 'tail_seconds': round(time.time() - t_day, 1)}


def watch(save, frm, days, minutes):
    """Diagnosis of a slow or stuck day: the main loop as run_loop makes
    it, but every process call through call_long, which prints the place
    (function and backtrace) every 1e9 instructions; gives up after
    `minutes`. Ends of the calls are as in run_loop, but registers are set
    by call_long: use for finding where the time goes, not for states."""
    mc, st = read_state(save, frm)
    game = st['game']
    if not mc.u8(game + 0xe0):
        press_continue(mc, game, days, st.get('client_hdr'))
    procs = processes(mc)
    vt = vtable_names()
    names = {i: vt.get(mc.u32(p), '?') for i, p in procs.items()}
    t0 = time.time()
    cur = date(mc)
    ticks = 0
    while mc.u8(game + 0xe0) and time.time() - t0 < minutes * 60:
        for i in sorted(procs):
            p = procs[i]
            if i == 0:
                mc.call(w0.KERNEL_DELIVER, [], ecx=p - 0x1c, limit=200_000_000_000)
                continue
            if names.get(i) in w0.UI_PROCESSES:
                continue
            t1 = time.time()
            mc.call_long(mc.u32(mc.u32(p) + 0xc), [], ecx=p, chunk=1_000_000_000, max_chunks=10**6,
                         report=w0.progress(mc, t0))
            if time.time() - t1 > 20:
                print(f'tick {ticks} process {i} {names.get(i)} {time.time() - t1:.0f}s', flush=True)
        ticks += 1
        if date(mc)[:2] != cur[:2]:
            print(f'tick {ticks} date {date(mc)} at {time.time() - t0:.0f}s', flush=True)
        cur = date(mc)


def carry(st, day_index):
    out = {k: st[k] for k in KEEP if k in st and k != 'game'}
    out['day_index'] = day_index
    return out


def humans(mc, game):
    """GAME's client windows and the human managers (HUMAN_NON_PLAYER) of
    the HUMAN_NON_PLAYER_MANAGER: what attaching a client changes."""
    hnp, _ = mc.call(GET_PROCESS, [mc.u8(HNP_PROCESS_ID)])
    n = machine.s32(mc.u16(hnp + 0x10) | (0xffff0000 if mc.u16(hnp + 0x10) & 0x8000 else 0))
    lst = hnp + 8
    get = mc.u32(mc.u32(lst) + 0x24)
    hs = []
    for i in range(max(n, 0)):
        h, _ = mc.call(get, [i], ecx=lst)
        sub = mc.u32(h + 0xcc)
        hs.append({'a6': mc.u8(h + 0xa6), 'b0': mc.u32(h + 0xb0), 'x4c': mc.u8(h + 0x4c), 'at': hex(h), 'client': machine.s32(mc.u16(h + 0xa0) | (0xffff0000 if mc.u16(h + 0xa0) & 0x8000 else 0)),
                   'a2': mc.u8(h + 0xa2), 'a3': mc.u8(h + 0xa3), 'a7': mc.u8(h + 0xa7), 'a8': mc.u8(h + 0xa8),
                   'cc_count': mc.u16(sub + 4) if sub else None})
    cw = []
    wl = game + 0xcc                     # T_ARRAY of client windows (vftable here, data +0xd0, count +0xd4)
    wget = mc.u32(mc.u32(wl) + 0x24)
    for i in range(mc.u32(game + 0xd4)):
        w, _ = mc.call(wget, [i], ecx=wl)
        cw.append({'at': hex(w), 'client': mc.u16(w + 4), 'ready': mc.u8(w + 0x18), 'humans': mc.u8(w + 0x24),
                   'current': hex(mc.u32(w + 0x28)), 'x2d': mc.u8(w + 0x2d)})
    return {'hnp': hex(hnp), 'humans': hs, 'client_windows': cw, 'xd8': mc.u32(game + 0xd8),
            'running': mc.u8(game + 0xe0), 'x108': mc.u8(game + 0x108), 'x10a': mc.u8(game + 0x10a),
            'd4be14': mc.u8(0x00d4be14)}


def attach(save, frm='loaded', name='human'):
    """A local client's first message reaches GAME: 00494f40 starts every
    client message with 0043f290(header), which adds a client window
    (0043ef30) for an unknown sender. Sender -1 is the local machine; the
    human managers whose client field (+0xa0) is -1 are attached to it.
    The header is the message's first 0x18 bytes as the client window
    copies them (00438e00): +0 the server process that received it (the
    sends to the client, 00437560, use it as `this` of 00982330, whose
    process id becomes the source; client messages are received by the
    screen server, process 1), +4 sender (s16), +8, +0xc, +0x10 (the
    client's own addressing, left 0), +0x14 type."""
    mc, st = read_state(save, frm)
    game = st['game']
    install_ui_skip(mc)
    before = humans(mc, game)
    hdr = mc.alloc(0x18, zero=True)
    mc.w32(hdr, processes(mc)[1])
    mc.w16(hdr + 4, 0xffff)
    mc.w32(hdr + 0x14, 0xfffffc2b)        # -0x3d5: the continue message
    mc.call(CLIENT_SEEN, [hdr], ecx=game, limit=2_000_000_000)
    after = humans(mc, game)
    log = {'before': before, 'after': after, 'client_hdr': hex(hdr), 'date': date(mc),
           'ui_skipped': mc.skipped.get(CLIENT_RECEIVE, 0)}
    if after['client_windows']:
        log['state_mb'] = write_state(mc, save, name, game, {'client_hdr': hdr, 'ui_skip': True})
    json.dump(log, open(os.path.join(out_dir(save), f'attach-{name}.json'), 'w'), indent=1, default=str)
    return log


def seasons(mc):
    """Season-update day of every rule group. RULE_GROUP_MANAGER's daily
    message handler (007afe50) calls 007a8f30 for each rule group (list at
    +0xc, count s8 at +0x14); 007a8f30 runs the season change when today's
    day of year (DATABASE+0xd4) equals the s16 at +10 of the group's
    settings (group +0x28). The group's season year is the u16 at +0x3c."""
    rgm = None
    for i, p in processes(mc).items():
        if vtable_names().get(mc.u32(p)) == 'RULE_GROUP_MANAGER':
            rgm = p
    lst = rgm + 0xc
    n = mc.u8(rgm + 0x14)
    get = mc.u32(mc.u32(lst) + 0x24)
    out = []
    for i in range(n):
        rg, _ = mc.call(get, [i], ecx=lst)
        st = mc.u32(rg + 0x28)
        d = mc.u16(st + 10)
        out.append({'index': i, 'update_day': d - 0x10000 if d & 0x8000 else d, 'season_year': mc.u16(rg + 0x3c),
                    'kind': mc.u8(rg + 0x2d)})
    return {'today': date(mc), 'rule_groups': out}


def probe_ready(save, frm='human'):
    """The continue message's handler on the attached client: does the
    original start the game, and if not, which reason 0043a060 left in the
    human's +0xa8 (the code the client would show a dialog for)."""
    mc, st = read_state(save, frm)
    game = st['game']
    hdr = st['client_hdr']
    h = mc.u32(mc.u32(mc.u32(game + 0xd0)) + 0x28)       # the client window's current human
    box = mc.alloc(4, zero=True)
    out = {'presses': []}
    for k in range(3):
        mc.call(CAN_CONTINUE, [h, 1, box], ecx=game, limit=2_000_000_000)   # query form: reason to *box
        reason = mc.u8(box)
        r, _ = mc.call(HUMAN_READY, [hdr, 1, 0, 0, 0, 0, 0, 0], ecx=game, limit=2_000_000_000)
        out['presses'].append({'reason_before': reason, 'returned': r & 0xff, 'running': mc.u8(game + 0xe0),
                               'state': humans(mc, game)})
        if mc.u8(game + 0xe0):
            break
    json.dump(out, open(os.path.join(out_dir(save), f'probe-ready-{frm}.json'), 'w'), indent=1, default=str)
    return out


def compare(save, a, b):
    """Two state files of one save, byte for byte (heapdiff)."""
    sa = pickle.loads(zlib.decompress(open(state_path(save, a), 'rb').read()))
    sb = pickle.loads(zlib.decompress(open(state_path(save, b), 'rb').read()))
    d = heapdiff.diff(sa, sb)
    bases = {'data': gamevm.DATA_LO, 'heap': machine.HEAP, 'stack': machine.STACK, 'teb': machine.TEB}
    return {'a': a, 'b': b, 'equal': d['equal'], 'diff': heapdiff.describe(d, sa, bases)[:30]}


def trace_roots(mc):
    vt = vtable_names()
    roots = {}
    for i, p in processes(mc).items():
        cls = vt.get(mc.u32(p), '?')
        for slot in range(2, 8):
            f = mc.u32(mc.u32(p) + 4 * slot)
            if f not in (0x0045fb70, 0x004518a0, 0x00874dc0, 0x009c58d0, 0x00401870):
                roots.setdefault(f, cls)
    roots[w0.GAME_TICK] = 'GAME'
    return roots


def span(save, frm, days, tag, max_days=None, snap=False, trace=False, max_minutes=None):
    mc, st = read_state(save, frm)
    game = st['game']
    log = {'save': save, 'from': frm, 'from_date': date(mc), 'resumed': bool(mc.u8(game + 0xe0))}
    if not log['resumed']:
        press_continue(mc, game, days, st.get('client_hdr'))
        log['stop_date'] = [mc.u16(game + 0xe8), mc.u16(game + 0xea), mc.u8(game + 0xec)]
    counter = None
    per_day = []
    base = st.get('day_index', 0)
    calls_path = os.path.join(out_dir(save), f'calls-{tag}-from-{frm}.tsv')

    def on_day(k, info):
        if counter is not None:
            seen = set(counter.calls)
            info['functions'] = len(seen)
            per_day.append(sorted(seen - set().union(*per_day) if per_day else seen))
            info['new_functions'] = len(per_day[-1])
            w0.write_calls(save, counter, calls_path)
        if snap:
            info['state_mb'] = write_state(mc, save, f'{tag}-d{base + k}', game, carry(st, base + k))

    if trace:
        import calltrace
        counter = calltrace.CallCounter(mc, trace_roots(mc))
        with counter:
            res = run_loop(mc, game, max_days=max_days, on_day=on_day,
                           max_seconds=max_minutes and max_minutes * 60)
    else:
        res = run_loop(mc, game, max_days=max_days, on_day=on_day, max_seconds=max_minutes and max_minutes * 60)
    log.update(res)
    log['digest'] = heapdiff.digest(mc.snapshot())
    log['heap_end_mb'] = round((mc.brk - machine.HEAP) / 2**20, 1)
    if mc.u8(game + 0xe0) and (not snap or res['tail_ticks']):
        # stopped inside a day (time limit) or without per-day states: the
        # state to resume from
        dd, yy, sl = date(mc)
        name = f'{tag}-d{base + len(res["days"])}' if not res['tail_ticks'] else f'{tag}-{yy}-{dd}-{sl}'
        log['resume_state'] = name
        log['state_mb'] = write_state(mc, save, name, game, carry(st, base + len(res['days'])))
    if not mc.u8(game + 0xe0):
        log['end_state'] = f'{tag}-end'
        write_state(mc, save, f'{tag}-end', game, carry(st, base + len(res['days'])))
    d = out_dir(save)
    if counter is not None:
        w0.write_calls(save, counter, calls_path)
        log['calls_tsv'] = calls_path
        log['functions'] = len(counter.calls)
        json.dump({f'd{base + i + 1}': [f'{a:08x}' for a in fs] for i, fs in enumerate(per_day)},
                  open(os.path.join(d, f'newfuncs-{tag}-from-{frm}.json'), 'w'))
    json.dump(log, open(os.path.join(d, f'span-{tag}-from-{frm}{"-trace" if trace else ""}.json'), 'w'),
              indent=1, default=str)
    return log


def twice(save, frm, days, tag, plant=False):
    mc, st = read_state(save, frm)
    game = st['game']
    start = mc.snapshot()
    out = {'save': save, 'from': frm, 'days': days}
    ends = []
    for k in (1, 2):
        if k == 2:
            mc.restore(start)
            mc.uc.ctl_flush_tb()
            if plant:
                # reverse check: one byte of the start state changed for the
                # second run must show in the comparison of the end states
                at = machine.HEAP + (mc.brk - machine.HEAP) // 2
                mc.w8(at, mc.u8(at) ^ 0x01)
                out['planted_at'] = hex(at)
        if not mc.u8(game + 0xe0):
            press_continue(mc, game, days, st.get('client_hdr'))
        res = run_loop(mc, game)
        out[f'run{k}'] = {'seconds_per_day': [x['seconds'] for x in res['days']], 'to': res['to'],
                          'ticks': res['ticks'], 'running': res['running'], 'status': res['status']}
        ends.append(mc.snapshot())
    dd = heapdiff.diff(ends[0], ends[1])
    out['equal'] = dd['equal']
    bases = {name: lo for name, lo, _ in mc.regions()}
    out['diff'] = heapdiff.describe(dd, ends[0], bases)
    out['digest1'] = heapdiff.digest(ends[0])
    out['digest2'] = heapdiff.digest(ends[1])
    json.dump(out, open(os.path.join(out_dir(save), f'twice-{tag}-from-{frm}{"-plant" if plant else ""}.json'), 'w'),
              indent=1, default=str)
    return out


def save_dates(games_dir=None):
    """(file, slot, day of year, year) of every .cm4: the header of the
    game_db member holds the database's date right after its counts."""
    import re
    import struct
    games_dir = games_dir or os.path.join(gamevm.GAME_DIR, 'user data', 'games')
    magic = struct.pack('<I', 123456789)
    out = []
    for f in sorted(os.listdir(games_dir)):
        if not f.endswith('.cm4'):
            continue
        d = open(os.path.join(games_dir, f), 'rb').read()
        for m in re.finditer(re.escape(magic), d):
            o = m.start()
            if o + 0x49 > len(d):
                continue
            if d[o + 5:o + 0x45].decode('utf-16le', 'ignore').split('\0')[0] != 'game_db':
                continue
            b = d[o + 0x49:o + 0x49 + 32]
            slot = b[16]
            day, year = struct.unpack_from('<HH', b, 17)
            out.append((f, slot, day, year))
            break
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('step', choices=('span', 'twice', 'dates', 'attach', 'humans', 'seasons', 'watch', 'probe', 'compare'))
    ap.add_argument('--save', default='222')
    ap.add_argument('--from', dest='frm', default='loaded')
    ap.add_argument('--days', type=int, default=7)
    ap.add_argument('--max-days', type=int)
    ap.add_argument('--tag', default='week')
    ap.add_argument('--snap', action='store_true')
    ap.add_argument('--trace', action='store_true')
    ap.add_argument('pairs', nargs='*', help='compare: A:B state names')
    ap.add_argument('--max-minutes', type=float, help='span: stop after this long (state kept to resume)')
    ap.add_argument('--minutes', type=float, default=30, help='watch: give up after this long')
    ap.add_argument('--plant', action='store_true', help='twice: change one heap byte before run 2 (reverse check)')
    a = ap.parse_args()
    if a.step == 'span':
        log = span(a.save, a.frm, a.days, a.tag, a.max_days, a.snap, a.trace, a.max_minutes)
        print(json.dumps({k: v for k, v in log.items() if k != 'digest'}, default=str))
    elif a.step == 'twice':
        out = twice(a.save, a.frm, a.days, a.tag, a.plant)
        print(json.dumps({k: out[k] for k in ('run1', 'run2', 'equal', 'diff')}, default=str))
    elif a.step == 'attach':
        print(json.dumps(attach(a.save, a.frm, a.tag), default=str, indent=1))
    elif a.step == 'humans':
        mc, st = read_state(a.save, a.frm)
        print(json.dumps(humans(mc, st['game']), default=str, indent=1))
    elif a.step == 'compare':
        res = [compare(a.save, x, y) for x, y in (p.split(':') for p in a.pairs)]
        for r in res:
            print(json.dumps(r))
        if a.pairs:
            json.dump(res, open(os.path.join(out_dir(a.save), f'compare-{a.tag}.json'), 'w'), indent=1)
    elif a.step == 'probe':
        print(json.dumps(probe_ready(a.save, a.frm), indent=1, default=str))
    elif a.step == 'watch':
        watch(a.save, a.frm, a.days, a.minutes)
    elif a.step == 'seasons':
        mc, st = read_state(a.save, a.frm)
        r = seasons(mc)
        json.dump(r, open(os.path.join(out_dir(a.save), 'seasons.json'), 'w'), indent=1)
        print(json.dumps(r))
    elif a.step == 'dates':
        for f, slot, day, year in save_dates():
            print(f'{f}\tslot {slot}\tday {day}\tyear {year}')


if __name__ == '__main__':
    main()
