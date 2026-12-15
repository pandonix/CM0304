"""W1-MAP: the machine state after start-up only (no load-game), to tell
what the load adds to the heap and to the exe's .data.

Runs w0.boot (static initializers, class registrations, the stand-in
kernel, every non-UI process's init slot 1) and the few allocations w0.load
makes before calling the load function, then saves the state to
copy/game-oracle/heapmap/boot.state (derived, gitignored).

  heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/heapmap_boot.py
"""
import os
import pickle
import sys
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm   # noqa: E402
import w0       # noqa: E402

OUT = os.path.join(gamevm.OUT, 'heapmap')


def main():
    os.makedirs(OUT, exist_ok=True)
    log = {}
    mc, procs = w0.boot(log)
    st = mc.snapshot()
    st['processes'] = {i: p for i, p in procs.items()}
    blob = zlib.compress(pickle.dumps(st, protocol=5), 1)
    open(os.path.join(OUT, 'boot.state'), 'wb').write(blob)
    print('boot heap', hex(mc.brk), len(mc.sizes), 'blocks', log.get('init_failed'))


if __name__ == '__main__':
    main()
