"""W1-D3: targeted calls for the D2 ports' branches the real load does not
take: dates (leap years, day and month out of range, the year wrap of
adding days, the season part, the static result's first use), the
fixture search of the match day step over other date ranges and filters
(007d9b40, 007d7150, 007d6480 through it), the list frees with nodes, the
period end kinds and a client list with entries (00436be0).

Not yet run (W1-D3 hand-back): the first version, with a reset of every
filled manager, wrote a trace of over 4 GB and was stopped.

They run in the state before the match day step (pre record 309 of save
222), on objects laid out in the stack area above the calls; the dates
and filters are made up here. One trace, copy/game-oracle/w1d/cases3.trace
(+ .json), checked by src/test/game-w1d.test.js like the others.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1d_cases3.py
"""
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import w1d_cases as wc  # noqa: E402
import w1d_trace as wt  # noqa: E402

VT_DATE, VT_SHORT = 0x00add61c, 0x00ab53bc
GAME_DATE = 0x00d54f98
SCRATCH = 0x00eecc88


def date(c, day, year, part=0):
    return c.area(0xc, struct.pack('<IhHB', VT_DATE, day, year, part))


def dates(c):
    for y in (1900, 2000, 2003, 2004, 2100, 0x1076c, 2001):
        c.call(0x00975bd0, 0, y, note=f'leap {y}')
        for mo in (0, 1, 10, 11):
            c.call(0x009770e0, 0, mo, y, note=f'month days {mo} {y}')
    d = date(c, 0, 0)
    for day, mo, y in ((0, 3, 2004), (-5, 3, 2004), (40, 1, 2004), (40, 1, 2003), (31, 11, 2003), (15, 12, 2004),
                       (15, -1, 2004), (15, 0x8b, 2004), (29, 1, 2000), (29, 1, 1900), (1, 11, 2004)):
        c.call(0x009773e0, d, day, mo, y, 0, note=f'set date {day} {mo} {y}')
    for code in (0, 599, 600, 614, 615, 745, 1230, -700):
        c.call(0x00995770, d, code, 10, 4, 2004, 0, note=f'season date {code}')
    # adding days: the static result's first use (its guard bit cleared
    # here, as before the first call of a run), year wraps
    old = c.u32(SCRATCH + 8)
    c.w(SCRATCH + 8, '<I', old & ~1)
    c.call(0x009761a0, date(c, 10, 2004), 5, note='add days, first use')
    out = c.area(0xc)
    for day, y, n in ((360, 2003, 10), (360, 2004, 10), (366, 2004, 0), (365, 2003, 1), (1, 2003, 800), (300, 1999, 0x7fff),
                      (200, 2000, 366)):
        c.call(0x009761a0, date(c, day, y), n, note=f'add days {day}/{y} + {n}')
        c.call(0x00995c20, date(c, day, y, 3), out, n, note=f'add days into {day}/{y} + {n}')


def fixtures(c, t):
    g = c.mc.read(GAME_DATE, 12)
    day, year = struct.unpack('<hH', g[4:8])
    # the day lists of other days (parts 0-3) and other years
    for dd, yy in ((day + 1, year), (day + 7, year), (day - 30 if day > 30 else 1, year), (5, year + 1), (5, year - 1),
                   (100, year + 2)):
        for k in (0, 1, 3):
            c.call(0x007d7150, t, date(c, dd, yy), k, note=f'day list {dd}/{yy} part {k}')
    # ranges with fixtures, through the filters (no list made: each case
    # has a filter that drops every fixture, or the list is the first leg's
    # unported list type)
    rng = [(day, day + 6), (day - 3 if day > 3 else 1, day + 20), (day + 20, day)]
    for a, b in rng:
        f, to = date(c, a, year), date(c, b, year)
        for inr, comp, club, unpl, b48, b49 in ((1, 0, 0, 1, 0xff, 0xff), (0, 0, 0, 1, 0xff, 0xff), (1, 0, 0, 0, 0x7e, 0xff),
                                                (1, 0, 0, 0, 0xff, 0x7e), (1, 0, 0x1234, 0, 0xff, 0xff),
                                                (1, 0x1234, 0, 0, 0xff, 0xff), (0, 0, 0, 0, 0, 0xff), (0, 0, 0, 0, 0xff, 0)):
            c.call(0x007d9b40, t, f, to, inr, comp, club, unpl, b48, b49,
                   note=f'fixtures {a}-{b} in{inr} comp{comp:x} club{club:x} unplayed{unpl} {b48:x} {b49:x}')
    # a range across the year end
    c.call(0x007d9b40, t, date(c, 360, year), date(c, 10, year + 1), 1, 0, 0, 1, 0xffffffff, 0xffffffff,
           note='fixtures across the year end')


def lists(c):
    # singly linked lists with nodes (the load's are empty): 007e9370 frees
    # each item; 007b0af0 runs the item's destructor first (items 0 here:
    # its destructor needs a real object)
    for fn in (0x007e9370, 0x007b0af0):
        lst = c.area(0x10, bytes(16))
        prev = 0
        for i in range(3):
            nd = c.call(0x009740c0, 0, 8, note='new node')
            it = c.call(0x009740c0, 0, 0x10, note='new item') if fn == 0x007e9370 else 0
            c.w(nd, '<II', it, prev)
            prev = nd
        c.w(lst + 4, '<I', prev)
        c.w(lst, '<H', 3)
        c.call(fn, lst, note=f'free list {fn:08x}')


GAME = 0x00d4a700


def game(c):
    # 00436750: the period end for each period kind (+0x167; 5 and up: none)
    old = c.mc.read(GAME + 0x167, 1)
    for k in (0, 1, 2, 3, 4, 5, 0xff):
        c.w(GAME + 0x167, '<B', k)
        c.call(0x00436750, GAME, note=f'period end kind {k}')
    c.mc.write(GAME + 0x167, old)
    # 00436be0: element i of a client list with entries (the load's has
    # none): the list object at +0x24 is an array (vftable 00adda04, buffer
    # +4, count +8 = the object's +0x2c)
    o = c.area(0x40)
    buf = c.area(0x10, struct.pack('<4I', 0x11111111, 0x22222222, 0x33333333, 0x44444444))
    c.w(o + 0x24, '<IIi', 0x00adda04, buf, 3)
    for i in (0, 1, 2, 3, 4, 0x7fffffff):
        c.call(0x00436be0, o, i, note=f'client {i}')
    # (every manager's reset 004364a0 on filled managers is left out: its
    # trace grew past 4 GB, each freed object being a traced call; it needs
    # a sampled tracer like w1d_load.py's)


def run(c):
    dates(c)
    lists(c)
    fixtures(c, 0x33328510)   # the fixture manager (007d9b40's this in step 309)
    game(c)


def main():
    c = wc.Cases(save='222', step=309, name='cases3')
    run(c)
    res = c.finish()
    print('events', res['events'], 'functions', len(res['calls']), 'open', res['open_at_end'])
    for f, note, eax in c.log[-5:]:
        print(f, note, hex(eax))


if __name__ == '__main__':
    main()
