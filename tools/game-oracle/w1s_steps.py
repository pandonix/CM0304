"""W1-S: step snapshots for saves other than 222 (wrapper of w1a_steps.py).

Runs w1a_steps.main() unchanged for one save, with two changes around it:

1. Range hooks (default). w1a_steps installs one Unicorn code hook per hooked
   address (about 250). With that many hooks the whole run, start-up
   included, was about 6x slower than a plain load (222: 1,697 s against
   260 s). Here the same callback is registered once per step function,
   over the span of that function's hooked addresses, and it only acts on
   the hooked addresses themselves. The callback and its decisions are
   w1a_steps' own, so the records are the same; the self-checks below
   confirm it. --point-hooks keeps w1a_steps' own way.

2. Reference state. w1a_steps.verify compares the replay with
   copy/game-oracle/<save>/loaded.state, which exists only for saves W0
   loaded (222 and the 2003-240 save). For other saves the reference falls back to the
   loaded.state that the same run writes (steps/<save>/run/loaded.state);
   index.json then says so ('reference': 'same-run'). The per-record check
   (each record read back equals the machine at that point) is independent
   of this.

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w1s_steps.py --save <name>
  heavy.sh ... w1s_steps.py --save 222 --out copy/game-oracle/w1s/steps-222-range   (same records as steps/222?)
  copy/venv-oracle/bin/python -I tools/game-oracle/w1s_steps.py --boot-test   (start-up only, both hook ways, timed)
"""
import argparse
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import gamevm                     # noqa: E402
import heapmap                    # noqa: E402
import w1a_steps                  # noqa: E402

ORIG_INSTALL = w1a_steps.Stepper.install


def range_install(self, mc):
    """w1a_steps' install, with its per-address hooks folded into one
    range hook per step function."""
    from unicorn import UC_HOOK_CODE
    got = []
    real = mc.uc.hook_add

    def fake(kind, cb, user_data=None, begin=1, end=0, *a):
        assert kind == UC_HOOK_CODE and begin == end, (kind, begin, end)
        got.append((cb, begin))
    mc.uc.hook_add = fake
    try:
        ORIG_INSTALL(self, mc)
    finally:
        del mc.uc.hook_add
    cbs = {id(cb) for cb, _ in got}
    assert len(cbs) == 1, 'one callback expected'
    cb = got[0][0]
    addrs = {a for _, a in got}
    left = set(addrs)
    self.range_hooks = []
    for f, size in w1a_steps.STEP_FUNCS.items():
        mine = {a for a in left if f <= a <= f + size}
        if not mine:
            continue
        left -= mine
        lo, hi = min(mine), max(mine)

        def h(uc, addr, size, ud, mine=frozenset(mine)):
            if addr in mine:
                cb(uc, addr, size, ud)
        real(UC_HOOK_CODE, h, begin=lo, end=hi)
        self.range_hooks.append([f'{lo:08x}', f'{hi:08x}', len(mine)])
    for a in left:                       # outside every step function (none expected)
        real(UC_HOOK_CODE, cb, begin=a, end=a)
        self.range_hooks.append([f'{a:08x}', f'{a:08x}', 1])
    mc.uc.ctl_flush_tb()


def ref_fallback():
    """verify() reads <OUT>/<save>/loaded.state; when absent, use the run's."""
    real = heapmap.load_state

    def load_state(path):
        if not os.path.exists(path) and path.endswith('loaded.state'):
            save = os.path.basename(os.path.dirname(path))
            alt = os.path.join(w1a_steps.out_dir(save), 'run', 'loaded.state')
            REF['reference'] = 'same-run'
            return real(alt)
        REF.setdefault('reference', 'w0')
        return real(path)
    heapmap.load_state = load_state


REF = {}


def boot_test():
    import w0
    out = {}
    for name, inst in (('range', range_install), ('point', ORIG_INSTALL)):
        w1a_steps.Stepper.install = inst
        init = gamevm.GameVM.__init__
        sp = w1a_steps.Stepper('_boot_test')

        def patched(self, *x, **k):
            init(self, *x, **k)
            sp.install(self)
        gamevm.GameVM.__init__ = patched
        t = time.time()
        mc, _ = w0.boot({})
        out[name] = {'boot_s': round(time.time() - t, 1), 'sites': sp.n_sites,
                     'range_hooks': getattr(sp, 'range_hooks', None)}
        gamevm.GameVM.__init__ = init
        del mc
    os.rmdir(w1a_steps.out_dir('_boot_test'))
    print(json.dumps(out, indent=1))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save')
    ap.add_argument('--point-hooks', action='store_true')
    ap.add_argument('--boot-test', action='store_true')
    ap.add_argument('--out', help='write the records here instead of steps/<save> (to compare hook ways)')
    a = ap.parse_args()
    if a.boot_test:
        boot_test()
        return
    if not a.point_hooks:
        w1a_steps.Stepper.install = range_install
    ref_fallback()
    if a.out:
        w1a_steps.out_dir = lambda save: a.out
    sys.argv = [sys.argv[0], '--save', a.save]
    w1a_steps.main()
    p = os.path.join(w1a_steps.out_dir(a.save), 'index.json')
    d = json.load(open(p))
    d['result']['reference'] = REF.get('reference')
    d['result']['hooks'] = 'point' if a.point_hooks else 'range'
    json.dump(d, open(p, 'w'), indent=1)
    print('reference', REF.get('reference'), flush=True)


if __name__ == '__main__':
    main()
