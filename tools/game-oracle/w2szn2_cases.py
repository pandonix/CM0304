"""W2-SZN2: the calls of the competition's new season 007a8490 and the
functions under it inside save 222's day-231 season change of group 1
(record 449 of copy/game-oracle/w2steps/222-d231, callee 007a8f30), for the
per-call checks of src/game/game-day-szn2.js (docs/game-day.md, W2-SZN2).

The recorder is W2-MB's (tools/game-oracle/w2mb_cases.py); only the steps
directory, the step's callee, the targets and the output directory differ.
Each case is two CMGS records in copy/game-oracle/w2szn2/:

  s449-<function>-<i>-pre.cmgs / -post.cmgs   (index.json lists them)

src/test/game-day-szn2.test.js runs our port from each pre and compares
with its post (the whole of eax too).

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2szn2_cases.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm  # noqa: E402
import w2ma_cases as W  # noqa: E402
import w2mb_cases as M  # noqa: E402

W.STEPS = os.path.join(gamevm.OUT, 'w2steps', '222-d231')
M.OUTD = os.path.join(gamevm.OUT, 'w2szn2')
M.SETUP = 0x007a8f30
M.SETUP_PRES = [449]
M.TARGETS = {
    0x007a8490: 'new-season',       # a competition's new season
    0x005d17b0: 'reg-entries',      # the registry list's entries of a competition
    0x007b51e0: 'comp-vf78',        # ACTUAL_COMP vf78: the rule-set entry
    0x007ee640: 'ruleset-find',     # the rule-set table's entry for a competition
    0x007b6a90: 'comp-vf80',        # ACTUAL_COMP vf80: the season's year
    0x007c3bb0: 'history',          # the history written out, the tables reset
    0x007c1a40: 'table-copy',       # the history table's copy assignment
    0x007c1e50: 'rows',             # the table rows rebuilt and sorted
    0x0074fa20: 'club-comp',        # a club's competition entry removed
    0x007ce2b0: 'hist-files',       # the history files object (static)
    0x007d36c0: 'hist-write',       # a record written to the history files
    0x007d1d70: 'hist-index',       # the index file read
    0x00974760: 'file-len',         # a FILE_STREAM's length
    0x007c3620: 'records-write',    # COMP_RECORDS_HISTORY vf1
    0x008b5e60: 'pair-write',       # two u32 written
    0x00815d40: 'cup-stage',        # the stage destructors
    0x008175a0: 'cup-settings',
    0x0081dd50: 'group-stage',
    0x0081eb10: 'group-settings',
    0x007ed150: 'league-stage',
    0x007ed280: 'league-settings',
    0x00804210: 'cup-round',
    0x007e14c0: 'league-item',
}
M.MAX_PER = 4

if __name__ == '__main__':
    M.main()
