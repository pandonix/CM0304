"""The player's match recorded with a stand-in for the client (W2c).

The original waits for a client in two places on the day of a player's match
(docs/game-w2c.md): the line-up is read from the manager's own tactics list
(TACTICS_MANAGER, 0096f380 -> 00428240), and the clock stands until the
session was watched to its end. This run gives both without a client, with
the original's own functions:
  --fill   an empty active tactic of the first human manager gets 11 + 5 of
           the club's own squad, a goalkeeper first, by 008c5180 (before the
           recording starts)
  a session of the match day whose play state is not 5 is stepped after the
  pass by 005b0d00(1, 0), again and again, as its callers do when every client
  is ready (with none in the session none is waited for).
Each main-loop pass is one step and each such call is one more (its record has
`outside`: called from outside the loop, with ecx and args). w2b_chain.js
replays both kinds.

  copy/venv-oracle/bin/python -I tools/game-oracle/w2c_watch.py --from STATE --out DIR
      [--fill] [--passes N] [--until DAY-YEAR] [--steps N] [--change STEP:sub,STEP:team]
--steps N: only the first N calls of a session are recorded one by one, the
rest as they are made, 25 to a record group (one step whose `count` is above 1).
"""
import argparse
import json
import os
import pickle
import sys
import time
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm                                    # noqa: E402
import machine                                   # noqa: E402
import w0                                        # noqa: E402
import w0b                                       # noqa: E402
import w2a_steps as W                            # noqa: E402

STEP, ENDED = 0x005b0d00, 5
HOLD, TAKE, NEW, CHANGES = 0x005b1590, 0x005b11e0, 0x009740c0, 0x00beb9ec
SET_PLAYER, ACTIVE, TACTIC = 0x008c5180, 0x0041baa0, 0x0041bc30
GROUP = 25


def items(mc, arr):
    a, n = mc.u32(arr + 4), mc.u16(arr + 8)
    return [mc.u32(a + 4 * i) for i in range(n)]


def fill(mc, procs):
    """-> how many players were put in (0: the list had some)"""
    def base(o):                                 # the object's virtual base
        return mc.u32(mc.u32(o + 4) + 4) + 4 + o
    human = items(mc, procs[mc.u8(0x00d0d317)] + 0x18)[0]
    b = base(mc.u32(human + 0x14))
    club = mc.call(mc.u32(mc.u32(b) + 0x90), [], ecx=b)[0]
    n = mc.call(ACTIVE, [club], ecx=human)[0] & 0xffff
    info = mc.call(TACTIC, [n], ecx=human)[0]
    if any(mc.u32(info + 4 + 4 * i) != 0xffffffff for i in range(23)):
        return 0
    keepers, others = [], []
    for q in items(mc, club + 0x5c):
        keeper = mc.call(mc.u32(mc.u32(q) + 0x84), [], ecx=q)[0] & 0xff in range(16, 21)
        (keepers if keeper else others).append(mc.u32(base(q) + 8))
    pick = keepers[:1] + others[:10] + keepers[1:2] + others[10:14]
    for i, x in enumerate(pick):
        mc.call(SET_PLAYER, [i, x], ecx=info)
    return len(pick)


def outside(rec, mc, f, ecx, args, count=1, until=None, pokes=()):
    """count calls of f as one recorded step, after the words `pokes`
    ([address, value]) were written; -> calls made"""
    rec.passno += 1
    esp = machine.STACK + machine.STACK_SIZE - 0x100 - 4 * len(args)
    regs = {r: 0 for r in W.REGS}
    regs.update(ecx=ecx, esp=esp)
    meta = rec.pre_meta(0, W.LOOP_FUNC, W.LOOP_CALL, f, regs, esp, list(args))
    fr = rec.open(meta)
    for at, v in pokes:
        mc.w32(at, v)
    n = r = 0
    while n < count and not (until and until()):
        r, _ = mc.call(f, list(args), ecx=ecx, limit=200_000_000_000)
        rec.last = r
        n += 1
    meta.update(outside=1, count=n)
    if pokes:
        meta['pokes'] = [list(x) for x in pokes]
    rec.close(fr, r)
    # a call that changed nothing leaves no record: kept in the index's result
    if not any(q['pass'] == rec.passno and q['kind'] == 'pre' for q in rec.index[-4:]):
        quiet = {k: meta[k] for k in ('pass', 'callee', 'ecx', 'esp', 'args', 'count')}
        rec.quiet = getattr(rec, 'quiet', []) + [dict(quiet, pokes=meta.get('pokes', []))]
    return n


def change(rec, mc, x, own, kind):
    """one side's change made while its match is watched, as its tactics screen
    makes it (docs/match-commands.md): held (005b1590), a list of records
    (kind 'sub': the 12th man for the 11th; 'team': its instructions as they
    are, one run of bits moved), the match played anew (005b11e0), let go"""
    mt = mc.u32(x + 8)
    club = [mc.u32(mc.u32(mt + 0x88 + 4 * i) + 0x4a8) for i in (0, 1)]
    side = club.index(own)
    team = mc.u32(mt + 0x88 + 4 * side)
    outside(rec, mc, HOLD, x, [0, 2])
    outside(rec, mc, NEW, 0, [0x10])
    lst = rec.last
    outside(rec, mc, NEW, 0, [0x20])
    r = rec.last
    pokes = [[lst, CHANGES], [lst + 4, 0], [lst + 8, 0], [lst + 12, 0], [r + 8, mc.u32(x + 0x64)], [r + 0xc, side]]
    if kind == 'sub':
        pokes += [[r, 0xbeb544], [r + 4, 4], [r + 0x10, 10 | 11 << 8]]
    else:
        w = mc.u32(mc.u32(team + 0x444) + 0xcaa)
        pokes += [[r, 0xbeb534], [r + 4, 3], [r + 0x10, 0xbeaf7c], [r + 0x14, (w & ~0x3e00000) | 0x1000000]]
        pokes += [[r + 0x18 + i, mc.u32(mc.u32(team + 0x444) + 0xcae + i)] for i in (0, 4)]
    outside(rec, mc, mc.u32(CHANGES + 4), lst, [r], pokes=pokes)
    outside(rec, mc, TAKE, x, [lst])
    outside(rec, mc, HOLD, x, [0, 1])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--from', dest='src', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--fill', action='store_true')
    ap.add_argument('--passes', type=int, default=40)
    ap.add_argument('--until', help='end with the pass that reaches this date')
    ap.add_argument('--steps', type=int, default=40)
    ap.add_argument('--change', default='', help='STEP:sub or STEP:team, by commas: after that many calls')
    a = ap.parse_args()
    t0 = time.time()
    st = pickle.loads(zlib.decompress(open(a.src, 'rb').read()))
    mc = gamevm.GameVM()
    mc.restore(st)
    mc.uc.ctl_flush_tb()
    game = st['game']
    del st
    if not mc.u8(game + 0xe0):
        w0b.press_continue(mc, game, 7)
    procs = w0.processes(mc)
    vt = w0.vtable_names()
    names = {i: vt.get(mc.u32(p), '?') for i, p in procs.items()}
    names[0] = 'KERNEL'
    server = procs[mc.u8(0x00d0d321)]
    changes = {int(k): v for k, v in (q.split(':') for q in a.change.split(',') if q)}
    rec = W.Recorder(a.out, 64, lean=True)
    rec.mc = mc
    res = {'from': a.src, 'start_date': list(w0.date(mc)), 'filled': fill(mc, procs) if a.fill else None, 'sessions': []}
    rec.write(rec.snap(), {'kind': 'start', 'pass': 0, 'date': list(w0.date(mc)), 'game': game})
    until = W.parse_date(a.until, mc.u16(w0.YEAR)) if a.until else None
    stop = 'passes'
    for _ in range(a.passes):
        if not mc.u8(game + 0xe0):
            stop = 'running flag cleared'
            break
        status = rec.main_loop_step(mc, procs, names=names)
        if status:
            stop = f'status {status}'
            break
        for x in items(mc, mc.u32(server + 8)):
            def ended(x=x):
                return mc.u32(x + 0x5c) == ENDED
            n = 0
            while not ended():
                if n > 5000:
                    raise gamevm.OracleError('the session does not end')
                near = min([k - n for k in changes if k > n] + [GROUP])
                n += outside(rec, mc, STEP, x, [1, 0], 1 if n < a.steps else near, ended)
                if n in changes and not ended():
                    human = items(mc, procs[mc.u8(0x00d0d317)] + 0x18)[0]
                    b = mc.u32(human + 0x14)
                    b += mc.u32(mc.u32(b + 4) + 4) + 4
                    change(rec, mc, x, mc.call(mc.u32(mc.u32(b) + 0x90), [], ecx=b)[0], changes.pop(n))
            if n:
                res['sessions'].append({'pass': rec.passno, 'calls': n, 'date': list(w0.date(mc))})
        if until and W.date_key(mc) >= until:
            stop = 'until'
            break
    rec.write(rec.snap(), {'kind': 'end', 'pass': rec.passno, 'date': list(w0.date(mc))})
    res.update(run={'passes': rec.passno, 'stop': stop, 'to': list(w0.date(mc))}, records=len(rec.index),
               quiet=getattr(rec, 'quiet', []), replay_mismatch=rec.mismatch, seconds=round(time.time() - t0, 1))
    with open(os.path.join(a.out, 'index.json'), 'w') as f:
        json.dump({'result': res, 'records': rec.index}, f, indent=1, default=str)
    print(json.dumps(res, default=str))


if __name__ == '__main__':
    main()
