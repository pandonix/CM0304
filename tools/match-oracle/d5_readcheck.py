#!/usr/bin/env python3
"""P9-D5: readcheck.py with msvcr71's _CIpow on the plain machine.

The post-match fixture worlds call _CIpow through the exe's import thunk;
the plain 4.1.5 machine of readcheck.py traps every import, so a case that
reaches 008fd10a would not reproduce. This runs readcheck.py unchanged
except that each machine it hands out first gets groups_p3c2.real_pow (the
DLL mapped next to the exe, with the D4/D5 real-x87 hook), as the fixture
generator has it.

    copy/venv-oracle/bin/python -I tools/match-oracle/d5_readcheck.py OUT_DIR PREFIX... [--per-file N]
    node tools/match-oracle/readcheck.js OUT_DIR
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import readcheck                                      # noqa: E402
import groups_p3c2 as C2                              # noqa: E402

_machine = readcheck.Reader.machine


def machine(self, w, ref):
    mc = _machine(self, w, ref)
    if not getattr(mc, 'c2_pow', False):
        C2.real_pow(mc)
        mc.uc.ctl_flush_tb()
    return mc


readcheck.Reader.machine = machine

if __name__ == '__main__':
    readcheck.main()
