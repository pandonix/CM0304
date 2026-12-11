#!/usr/bin/env python3
"""P6-O1: the original's own change records for a confirmed tactics screen.

The original replays an archive in Unicorn up to the stop tick (the driver
with a tick limit), then calls the function that turns the tactics screen
into change records, 005c02b0 (args: edit object, substitution list, its
count, session, club). Its inputs are built in memory:
  edit object  +0xd4 a copy of the side's MATCH_MANAGER TACTICS (+0x8f0,
               0x3c7 bytes), +0x60 a copy of its TACTIC_ROLES (+0xcb8, 0x74
               bytes; the lists' storage is shared, read only); then the
               edits: two role slots swapped (PLAYER_TACTICS bytes 4..0x51),
               the mentality run of the 32-bit team word set, the captain
               id (+0x64 of the roles) set
  substitutions one 8-byte entry: +4 the man coming on, +5 the man going off
  session      +8 the MATCH, +0x64 the stop tick
  club         the away team's club (MATCH team +0x4a8) for side 1
005c02b0 compares the edit object with the manager (008bc700 per slot,
008bc820 the team part, 008bea90 the roles) and returns its record list.
The records are written to copy/commands/<tag>/orig-records.json:
kind, tick, side and the payload as the port's match-commands.js
listRecords gives it, in the list's order.

  copy/venv-oracle/bin/python -I tools/match-oracle/command_order.py --save Roma20241012 --id 250 \\
      --tick 25237 --side 1 --swap 5,8 --mentality 0x800000 --sub 9,15 --captain 2 --tag r250-all
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
import oracle_lib                   # noqa: E402
import replay_pkm                   # noqa: E402

TACTICS, ROLES, SLOTS, SLOT = 0x8f0, 0xcb8, 0x30, 0x52
MENTALITY = 0x200000 | 0x400000 | 0x800000 | 0x1000000 | 0x2000000


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', required=True)
    ap.add_argument('--id', type=int, required=True)
    ap.add_argument('--tick', type=int, required=True)
    ap.add_argument('--side', type=int, required=True)
    ap.add_argument('--swap', default='')
    ap.add_argument('--mentality', default='')
    ap.add_argument('--sub', default='')
    ap.add_argument('--captain', type=int, default=-1)
    ap.add_argument('--tag', required=True)
    a = ap.parse_args(argv)
    oracle_lib.set_target('4.1.5')
    members = os.path.join(ROOT, 'copy', 'replay', a.save, 'members')
    rp = replay_pkm.Replay(members, '4.1.5', restore_is_away='auto')
    mc = rp.mc
    m = rp.build(os.path.join(members, f'match_{a.id}.pkm'))
    rp.run(m, a.tick)
    assert mc.i32(m + 0xb0) == a.tick, ('driver stopped at', mc.i32(m + 0xb0))
    team = mc.u32(m + 0x88 + 4 * a.side)
    g = mc.u32(team + 0x444)
    E = mc.alloc(0x600)
    mc.write(E + 0xd4, mc.read(g + TACTICS, 0x3c7))
    mc.write(E + 0x60, mc.read(g + ROLES, 0x74))
    t = E + 0xd4
    if a.swap:
        x, y = (int(v) for v in a.swap.split(','))
        ax, ay = t + SLOTS + SLOT * x, t + SLOTS + SLOT * y
        bx, by = mc.read(ax + 4, SLOT - 4), mc.read(ay + 4, SLOT - 4)
        mc.write(ax + 4, by)
        mc.write(ay + 4, bx)
    if a.mentality:
        w = mc.u32(t + 0x3ba)
        mc.w32(t + 0x3ba, (w & ~MENTALITY) | int(a.mentality, 0))
    if a.captain >= 0:
        p = mc.u32(team + 0x4cc + 4 * a.captain)
        mc.w32(E + 0x60 + 0x64, mc.i32(mc.u32(p + 0x788) + 4))
    subs, n = mc.alloc(16), 0
    if a.sub:
        off, on = (int(v) for v in a.sub.split(','))
        mc.w8(subs + 4, on)
        mc.w8(subs + 5, off)
        n = 1
    S = mc.alloc(0x100)
    mc.w32(S + 8, m)
    mc.w32(S + 0x64, a.tick)
    club = mc.u32(team + 0x4a8)
    lst, _ = mc.call(0x005c02b0, [E, subs, n, S, club])
    out = []
    for i in range(mc.i16(lst + 8)):
        c = mc.u32(mc.u32(lst + 4) + 4 * i)
        kind = mc.u8(c + 4)
        r = {'kind': kind, 'tick': mc.i32(c + 8), 'side': mc.i8(c + 0xc)}
        if kind == 2:
            r['slot'] = mc.u8(c + 0x10)
            r['tactics'] = mc.read(c + 0x12, SLOT).hex()
        elif kind == 3:
            r['w32'], r['w64lo'], r['w64hi'] = mc.u32(c + 0x14), mc.u32(c + 0x18), mc.u32(c + 0x1c)
        elif kind == 4:
            r['out'], r['on'] = mc.u8(c + 0x10), mc.u8(c + 0x11)
        elif kind == 5:
            R = c + 0x10
            lists = []
            for k in range(8):
                ll = R + 4 + 0xc * k
                lists.append([mc.i32(mc.u32(ll + 4) + 4 * j) for j in range(mc.i16(ll + 8))])
            r['roles'] = {'lists': lists, 'd64': mc.i32(R + 0x64), 'b68': list(mc.read(R + 0x68, 11))}
        else:
            r['out'] = mc.u8(c + 0x10)
        out.append(r)
    path = os.path.join(ROOT, 'copy', 'commands', a.tag, 'orig-records.json')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    json.dump({'save': a.save, 'id': a.id, 'tick': a.tick, 'side': a.side, 'records': out}, open(path, 'w'))
    print(' '.join(f"{r['kind']}@{r['tick']}/{r['side']}" for r in out), '->', path)


if __name__ == '__main__':
    main(sys.argv[1:])
