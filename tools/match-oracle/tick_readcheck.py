#!/usr/bin/env python3
"""Read check of the simulate tick fixtures (t4-p3sim2-*, P3-T1): readcheck.py
as it is, with two additions made here at run time (readcheck.py itself is
not changed):

  * simulate (008e3100) masks history padding the way MATCH_ALL_PADDED_FNS
    does (every person the match moves: each team's own list, squad,
    bench and physio, MATCH +0x70..+0x84), as groups_p3sim2 masks it;
  * the plain machine gets msvcr71's image and qsort, as the fixtures'
    world (groups_p3sim2.TickWorld, like groups_p3m7.FullWorld) has them:
    a tick that makes a tactical change sorts with qsort.

    copy/venv-oracle/bin/python -I tools/match-oracle/tick_readcheck.py OUT_DIR t4-p3sim2- [--per-file 40]
    CM_SIM_TICK=1 node tools/match-oracle/readcheck.js OUT_DIR
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import readcheck as RC                     # noqa: E402
import groups_p3e as E                     # noqa: E402

RC.MATCH_ALL_PADDED_FNS.add(0x008e3100)
_machine = RC.CS.Checker.machine


def machine(self, w, ref):
    mc = _machine(self, w, ref)
    if not getattr(mc, 'p3sim2_crt', False):
        crt = E.P1M.PE(E.P1M.MSVCR)
        img = crt.image()
        size = E.P1M.align(len(img))
        # the checker may have mapped (part of) msvcr71's range already
        mapped = any(b < crt.image_base + size and crt.image_base <= e for b, e, _ in mc.uc.mem_regions())
        if not mapped:
            mc.uc.mem_map(crt.image_base, size)
        mc.uc.mem_write(crt.image_base, bytes(img))
        mc.p3sim2_crt = True
    return mc


RC.CS.Checker.machine = machine

if __name__ == '__main__':
    RC.main()
