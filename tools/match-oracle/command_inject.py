#!/usr/bin/env python3
"""P6-O1: the original plays a match with a human manager's touchline
commands injected, for the bit-for-bit comparison with the port.

The original takes a confirmed tactics screen as change records stamped
with the stop tick (005c02b0), appends them to the MATCH's change list
(008df590), packs the MATCH into its session archive and replays that
archive from kick-off (005b11e0: rebuild_match = MATCH::unpack, start,
calculate_incidents). So the injection point is the archive itself: the
.pkm written by tools/match-oracle/command_make.js carries the new records
at the end of its change log, and the original replays it as it replays
any archive (whole_js.py: unpack, start, the driver).

  copy/venv-oracle/bin/python -I tools/match-oracle/command_inject.py \\
      --save Roma20241012 --id 250 --tag sub1 --pkm copy/commands/sub1/match.pkm

A save directory copy/replay/<save>@<tag>/ is made of links to the save's
files with match_<id>.pkm replaced (copy/save-matches/<save>@<tag> links to
the save's decoded records); then whole_js.py run and pre write
copy/wholejs/<save>@<tag>-<id>-auto/, which src/io/match-run.js --pkm
compares with the port. Everything stays under copy/.
"""
import argparse
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)


def link_save(save, tag, aid, pkm):
    src = os.path.join(ROOT, 'copy', 'replay', save)
    dst = os.path.join(ROOT, 'copy', 'replay', f'{save}@{tag}')
    if os.path.exists(dst):
        shutil.rmtree(dst)
    os.makedirs(os.path.join(dst, 'members'))
    for f in os.listdir(src):
        if f != 'members':
            os.symlink(os.path.join(src, f), os.path.join(dst, f))
    name = f'match_{aid}.pkm'
    for f in os.listdir(os.path.join(src, 'members')):
        if f != name:
            os.symlink(os.path.join(src, 'members', f), os.path.join(dst, 'members', f))
    shutil.copyfile(pkm, os.path.join(dst, 'members', name))
    sm = os.path.join(ROOT, 'copy', 'save-matches', save)
    smd = os.path.join(ROOT, 'copy', 'save-matches', f'{save}@{tag}')
    if os.path.exists(sm) and not os.path.lexists(smd):
        os.symlink(sm, smd)
    return f'{save}@{tag}'


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', required=True)
    ap.add_argument('--id', type=int, required=True)
    ap.add_argument('--tag', required=True)
    ap.add_argument('--pkm', required=True)
    ap.add_argument('--restore', default='auto', choices=('auto', 'on', 'off'))
    a = ap.parse_args(argv)
    save = link_save(a.save, a.tag, a.id, os.path.abspath(a.pkm))
    py = sys.executable
    for sub in ('pre', 'run'):
        subprocess.run([py, '-I', os.path.join(HERE, 'whole_js.py'), sub, '--save', save, '--id', str(a.id),
                        '--restore', a.restore], check=True)
    out = os.path.join(ROOT, 'copy', 'wholejs', f'{save}-{a.id}-{a.restore}')
    r = subprocess.run(['node', os.path.join(ROOT, 'src', 'io', 'match-run.js'), out, '--pkm'])
    print(f'match-run.js --pkm exit {r.returncode} ({out})')
    return r.returncode


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
