"""W2-DB: variants of the DATABASE slot-4 step (007313d0) of save 222's day,
for the branches the day does not take (docs/game-day.md, W2-DB).

The day has one step of 007313d0 (pre record 18 of copy/game-oracle/
w2steps/222): its first call, which makes the function-static date and
returns at the first date comparison. Here the original runs again from
that step's state with the input changed:

  plain        the step itself (its post must equal record 19)
  match        the database's date set to the static date: the nations get
               their byte (first call, static date made on the way)
  match2       the same after the first call (static date already made)
  day          period and year equal, the day one later
  year         period and day equal, the year one later
  flag0        byte +0xac of the database cleared
  arg1         the first argument 1

Each variant is two CMGS records (gstate.py) in copy/game-oracle/w2db/:
<name>-pre.cmgs, the change from record 18 to the variant's input (meta:
ecx, esp, args), and <name>-post.cmgs, the change from there to the
state after the call (meta: eax). src/test/game-day-db.test.js runs our
port from each pre and compares with its post.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2db_cases.py
"""
import json
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm  # noqa: E402
import gstate  # noqa: E402
import w1d_trace as wt  # noqa: E402

STEPS = os.path.join(gamevm.OUT, 'w2steps', '222')
OUTD = os.path.join(gamevm.OUT, 'w2db')
PRE = 18
FUNC = 0x007313d0
ONCE_DATE = 0x00d54e74


def load(k):
    st = gstate.empty()
    for x in sorted(x for x in os.listdir(STEPS) if x.endswith('.cmgs'))[:k + 1]:
        h, pay = gstate.read(os.path.join(STEPS, x))
        gstate.apply(st, h, pay)
    return st


def snap(mc):
    return gstate.freeze_files(mc.snapshot())


def main():
    os.makedirs(OUTD, exist_ok=True)
    st = load(PRE)
    meta = st['meta']
    assert meta.get('kind') == 'pre' and meta['callee'] == f'{FUNC:08x}', meta
    ecx, esp, args = meta['ecx'], meta['esp'] - 4, meta['args']
    vm0 = wt.to_vm(st)
    base, base_raw = snap(vm0), vm0.snapshot()
    del vm0
    post = load(PRE + 1)

    # the static date as the first call makes it
    mc = wt.to_vm(st)
    wt.invoke(mc, FUNC, ecx, esp)
    day, year, period = struct.unpack('<hHB', bytes(mc.uc.mem_read(ONCE_DATE + 4, 5)))
    after_first = mc.snapshot()          # restored below (raw: its files are OpenFile objects)

    def setdate(mc, d, y, p):
        mc.uc.mem_write(ecx + 0xd4, struct.pack('<hHB', d, y, p))

    variants = {
        'plain': (base_raw, lambda mc: None, 0),
        'match': (base_raw, lambda mc: setdate(mc, day, year, period), 0),
        'match2': (after_first, lambda mc: setdate(mc, day, year, period), 0),
        'day': (after_first, lambda mc: setdate(mc, day + 1, year, period), 0),
        'year': (after_first, lambda mc: setdate(mc, day, year + 1, period), 0),
        'flag0': (after_first, lambda mc: mc.uc.mem_write(ecx + 0xac, b'\0'), 0),
        'arg1': (after_first, lambda mc: None, 1),
    }
    out = {'pre': PRE, 'static': [day, year, period], 'variants': {}}
    for name, (start, change, a) in variants.items():
        mc.restore(start)
        mc.uc.ctl_flush_tb()
        change(mc)
        mc.uc.mem_write(esp + 4, struct.pack('<I', a))
        cur = snap(mc)
        vargs = [a] + list(args[1:])
        h, pay = gstate.record(base, cur, {'kind': 'pre', 'variant': name, 'ecx': ecx,
                                                               'esp': esp + 4, 'args': vargs})
        gstate.write(os.path.join(OUTD, f'{name}-pre.cmgs'), h, pay)
        eax = wt.invoke(mc, FUNC, ecx, esp)
        end = snap(mc)
        h, pay = gstate.record(cur, end, {'kind': 'post', 'variant': name, 'eax': eax})
        gstate.write(os.path.join(OUTD, f'{name}-post.cmgs'), h, pay)
        row = {'eax': eax}
        if name == 'plain':
            row['same_as_record'] = [x for x in gstate.same(end, post) if x not in ('mem.stack', 'mem.teb')]
            row['eax_record'] = post['meta'].get('eax')
        out['variants'][name] = row
        print(name, hex(eax), row.get('same_as_record', ''))
    json.dump(out, open(os.path.join(OUTD, 'index.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
