"""P3-L1 fixture groups: the random-draw logger path.

MATCH::start puts a random logger on the MATCH (+0x427a8) whenever a manager
is human (+0x878 bit 0): a T_STEP_ARRAY of ints (vtable 00be8d68; +4
storage, +8 count, +0xc capacity, grown by 1000 entries through realloc when
full) that every logged draw (008c68e0 and the inline copies of it) appends
the drawn value to. Most groups of the earlier streams run without one, so
the logged-value path went unchecked. Each group here reuses another
stream's world and generator unchanged and only adds the logger: a spare
header and storage block allocated with the world, and per case a count and
capacity (sometimes full, so the first logged draw reallocates).

The JS side needs nothing per group: src/test/ports.js installs the logger
hook for every entry and finds the MATCH from the call's `this`.

  groups_p3l1.py             lists the groups
"""
import importlib
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

LOG_VT = 0x00be8d68
STORE = 0x400            # storage bytes allocated with the world (0x100 entries)

# function (4.1.5) -> source groups (another stream's), picked per function
# (whole-function groups where the owner has them, else its probe groups).
SOURCES = {
    '00933990': ['m4-p3b2-plan-03', 'm4-p3b2-plan-09', 'm4-p3b2-plan-21'],   # kick_plan
    '00920200': ['m4-p3b2-clear-02', 'm4-p3b2-clear-07', 'm4-p3s1-face-04'],  # pass_or_clear
    '00912020': ['m4-p3f2-pass-s0', 'm4-p3f2-wide-s5', 'm4-p3f2-routine-s10'],  # choose_pass
    '0094a690': ['m4-p3c3-wfuzz-00', 'm4-p3c3-wfuzz-12', 'm4-p3c3-root-00'],
    '00921510': ['m4-p3c4-giant-00', 'm4-p3c4-giant-06'],
    '00928d20': ['m4-p3g2-00928d20-tail-0', 'm4-p3g2-00928d20-b0-5'],
    '0091cd80': ['m4-p3d-root-s0', 'm4-p3d-root-s5'],
    '0093e8a0': ['m4-p3a-whole-02', 'm4-p3a-whole-12', 'm4-p3a-whole-22'],   # action
    # further random-drawing functions of batch 4a and its shared leaves,
    # in the order of their real-run call counts (batch-p3.tsv calls)
    '00909040': ['m4-p3e-chase'],
    '00957580': ['m4-p3d5-hubfull-s0'],
    '0093dff0': ['m4-p3g2-0093dff0-0'],
    '008f4060': ['m4-p3f-008f4060'],
    '008ccfc0': ['m4-p3g2-008ccfc0-0'],
    '008f4000': ['m4-p3f-008f4000'],
    '00926620': ['m4-p3g2-00926620-0'],
    '008ca8c0': ['m4-p3f-008ca8c0'],
    '00903be0': ['m4-p3e-run'],
    '0090f900': ['m4-p3c1-0090f900-0'],
    '008dca40': ['m4-p3f-008dca40-s0', 'm4-p3f-008dca40-s11'],
    '00932250': ['m4-p3c2-00932250-0'],
    '008f85b0': ['m4-p3b-rating'],
    '00909910': ['m4-p3b-drive'],
    '008ca380': ['m4-p3f-008ca380'],
    '009015d0': ['m4-p3d-009015d0'],
}
WEIGHT = 0.1             # 200 cases at gen_fixtures' default --n 2000

_mods = {}


def _module_of(group):
    """The groups module (by the name's stream part) that defines group."""
    stream = group.split('-')[1]
    name = 'groups_' + stream
    if name not in _mods:
        _mods[name] = importlib.import_module(name)
    mod = _mods[name]
    if group not in mod.GROUPS:
        raise KeyError(f'{group} is not a group of {name}')
    return mod


def with_logger_blocks(base):
    class W(base):
        def build(self):
            super().build()
            self.log_hdr = self.mc.alloc(0x10)
            self.log_store = self.mc.alloc(STORE)
    W.__name__ = base.__name__ + 'Log'
    return W


def _match_of(rec, calls):
    """The MATCH the case's draws use: the world's, else the one the first
    call's `this` points at through +0x68 (a match person)."""
    m = getattr(rec.w, 'match', None)
    if m:
        return m
    ecx = calls[0][1]
    if not ecx:
        raise RuntimeError('no MATCH for the logger')
    return rec.mc.u32(ecx + 0x68)


def logged(gen):
    def g(rec, r):
        calls = gen(rec, r)
        m = _match_of(rec, calls)
        hdr, store = rec.w.log_hdr, rec.w.log_store
        count = r.choice([0, 1, 5, r.randint(0, 0x40)])
        cap = r.choice([count, count + 1, count + 3, STORE // 4, STORE // 4])
        if cap > STORE // 4:
            cap = STORE // 4
        count = min(count, cap)
        if r.random() < 0.2:
            # as MATCH::start makes it: no storage yet, the first logged
            # draw allocates through realloc(NULL, ...)
            store = count = cap = 0
        rec.i32(hdr, LOG_VT)
        rec.i32(hdr + 4, store)
        rec.i32(hdr + 8, count)
        rec.i32(hdr + 0xc, cap)
        rec.i32(m + 0x427a8, hdr)
        return calls
    return g


RETURNS = {}
GROUPS = {}


def _build():
    for fn, srcs in SOURCES.items():
        for src in srcs:
            try:
                mod = _module_of(src)
            except (KeyError, ImportError) as e:
                print(f'groups_p3l1: skipped {src}: {e}', file=sys.stderr)
                continue
            world_cls, gen, _ = mod.GROUPS[src]
            RETURNS.update(mod.RETURNS)
            GROUPS['m4-p3l1-' + src[3:]] = (with_logger_blocks(world_cls), logged(gen), WEIGHT)


_build()


def main(argv):
    for name in sorted(GROUPS):
        print(name)


if __name__ == '__main__':
    main(sys.argv[1:])
