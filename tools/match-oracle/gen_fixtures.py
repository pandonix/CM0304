#!/usr/bin/env python3
"""Generate function-level fixtures by running original cm0304.exe functions.

Each group builds a world (heap objects), then runs randomized cases through
original functions in Unicorn and records what they return and change.
src/test/oracle.test.js replays the cases on the JS port.

Usage:
    copy/venv-oracle/bin/python -I tools/match-oracle/gen_fixtures.py [--n 10000] [--seed 1] [--only m2-]
        [--exe 4.1.5|4.1.0] [--out DIR]

--exe picks the original the fixtures come from: 4.1.5 (the Chinese edition,
copy/CM0304-MC/cm0304.exe, the port's target since plan D3 2026-12-05) or
4.1.0 (the CD build, kept for reference). Groups name 4.1.0 addresses;
oracle_lib.A() maps them to the chosen exe.

Output: copy/fixtures/match/<group>.json (or --out) and the exe globals
image image-<exe>.bin (copyrighted-derived data, never committed).
"""
import argparse
import os
import random
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from machine import ROOT  # noqa: E402
import oracle_lib  # noqa: E402
from oracle_lib import Recorder, TargetMachine, write_fixture, write_image  # noqa: E402
import glob  # noqa: E402
import importlib  # noqa: E402


def modules():
    """Every groups_*.py next to this file (one per milestone or work
    stream), imported after the target is set (some read its globals).
    Case files that share the prefix but have no fixture groups (for
    example groups_text.py, read by text_cases.py) are left out."""
    mods = [importlib.import_module(os.path.basename(f)[:-3])
            for f in sorted(glob.glob(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'groups_*.py')))]
    return [m for m in mods if hasattr(m, 'GROUPS')]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--n', type=int, default=2000, help='cases for a weight-1 group')
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--only', help='only groups whose name starts with this')
    ap.add_argument('--exe', choices=sorted(oracle_lib.EXES), default='4.1.5')
    ap.add_argument('--out', help='fixture directory (default copy/fixtures/match)')
    a = ap.parse_args()
    oracle_lib.set_target(a.exe)
    if a.out:
        oracle_lib.OUT = os.path.abspath(a.out)
    write_image(TargetMachine())
    for mod in modules():
        for name, (world_cls, gen, weight) in mod.GROUPS.items():
            if a.only and not name.startswith(a.only):
                continue
            t0 = time.time()
            mc = TargetMachine()  # fresh hooks and memory per group
            r = random.Random(f'{a.seed}:{name}')
            world = world_cls(mc, r)
            rec = Recorder(world, mod.RETURNS)
            cases, faults, first_fault = [], 0, None
            target = max(1, int(a.n * weight))
            while len(cases) < target:
                case, err = rec.run(gen(rec, r))
                if case is None:
                    # The original faulted on this input (for example a
                    # division by zero). Such inputs are counted and left out.
                    faults += 1
                    first_fault = first_fault or err
                    if faults > 10 * target:
                        sys.exit(f'{name}: too many faults, first: {first_fault}')
                    continue
                cases.append(case)
            path = write_fixture(name, world, cases)
            note = f', first fault: {first_fault}' if first_fault else ''
            print(f'{name}: {len(cases)} cases, {faults} faults{note}, {time.time() - t0:.1f}s '
                  f'-> {os.path.relpath(path, ROOT)}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
