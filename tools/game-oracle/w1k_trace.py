"""W1-K: call-level traces of the match-event config step (leg K), sampled.

tools/game-oracle/w1g_trace.py configured for leg K: the rows of
tools/game-oracle/w1k-claims.tsv (leg K and the '+' rows: other legs'
callees with no port yet, ported in src/game/game-events-cfg.js). The step
is 0043c3b1 in GAME:load 0043bb30, i.e. MATCH_EVENT_HANDLER::load_config
008ef950 (snapshot records 255 -> 256 of save 222).

Output (copy/, gitignored): copy/game-oracle/w1k/<name>.trace / .json

  copy/venv-oracle/bin/python -I tools/game-oracle/w1k_trace.py --table events
  copy/venv-oracle/bin/python -I tools/game-oracle/w1k_trace.py --reads --table events
  copy/venv-oracle/bin/python -I tools/game-oracle/w1k_trace.py --map
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import w1g_trace as gt                       # noqa: E402

# 004f93f0: the event-text array's append (vftable +4); the export has no
# function entry for it (no ledger row), it is ported and traced all the same
gt.configure(os.path.join(HERE, 'w1k-claims.tsv'), os.path.join(gt.wt.gamevm.OUT, 'w1k'), 'K',
             {'events': '0043c3b1'}, extra={0x004f93f0})

if __name__ == '__main__':
    gt.main()
