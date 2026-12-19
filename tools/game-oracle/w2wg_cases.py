"""W2-WG: the calls of the world-side getters inside save 222's four MATCH
set-ups (008e97c0), for the per-call checks of src/game/game-day-wg.js
(docs/game-day.md, W2-WG).

The recorder is W2-MB's (tools/game-oracle/w2mb_cases.py: the original
runs again from each set-up step's pre record, and every call of the
functions in TARGETS is recorded, nested ones too, at most MAX_PER per
function and step); only the targets, the output directory and the cap
differ. Each case is two CMGS records in copy/game-oracle/w2wg/:

  s<k>-<function>-<i>-pre.cmgs / -post.cmgs   (index.json lists them)

src/test/game-day-wg.test.js runs our port from each pre and compares
with its post.

    heavy.sh copy/venv-oracle/bin/python -I tools/game-oracle/w2wg_cases.py [STEP...]
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm  # noqa: E402
import w2mb_cases as M  # noqa: E402

M.OUTD = os.path.join(gamevm.OUT, 'w2wg')
M.TARGETS = {
    0x006df410: 'grades',           # the competition's grade bytes (00428b40)
    0x006de940: 'kind-value',       # a value by kind from the fixture's day
    0x007d71c0: 'fixture-find',     # FIXTURES: the next fixture of two clubs (004293e0)
    0x007af630: 'rules',            # FIXTURE: its rules object
    0x007559a0: 'club-first',       # a club's first list element's +0x30
    0x00723fa0: 'person-name',      # PERSON vf 0: the name by format
    0x00796c70: 'initial',          # a name's first unit
    0x00979600: 'key3',             # a text key of category 3
    0x0075bfa0: 'group-kind',       # an object's vf +8 in four values
    0x0075f0d0: 'keyed-8',          # the element with key 8's +4
    0x0079aa40: 'keyed',            # a list's element by key byte
    0x0074de80: 'team-name',        # TEAM_BASE vf 0: the name by format
    0x0074d810: 'team-suffix',      # the club group's suffix check
    0x00753c40: 'club-name',        # TEAM_CONTAINER vf 0: the club's name text
    0x007526a0: 'club-flag',        # a club's vf +0x1c / +0x18
    0x007b95b0: 'rounds-left',      # a competition: rounds the club has left
    0x004290d0: 'team-form',        # a MATCH_TEAM's form from the table
    0x00429b50: 'results-manager',  # MATCH_SERVER_GAME vf +0x60
    0x00756af0: 'club-person',      # a club's person by its teams' staff
    0x0074f6c0: 'staff-first',      # a staff group's first entry passing 00722600
}
M.MAX_PER = 2                       # calls recorded per function and set-up (memory: under 2 GB)

if __name__ == '__main__':
    M.main()
