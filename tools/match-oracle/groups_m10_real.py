"""Fixture groups from real matches (plan M10, M2 exit criterion).

Each group is one archived match from a save (match_<id>.pkm), unpacked by
the original MATCH::unpack in the 4.1.0 exe (see replay_pkm.py). The world is
the whole heap and globals at the moment the original match start
(008d7b40) makes the first setup_for_kickoff call (008fcd10) of one team's
setup (00957d50; one group per team, because the second team's setup runs
between the two teams' calls); the single case replays every
setup_for_kickoff call of that team setup, with the arguments match start
used, in the same order. The JS port
(src/core/kickoff.js) must give the same bytes for every player.

Between those calls the team setup only builds log strings, which touch
nothing the kick-off reads; check_faithful() confirms that replaying the
calls back to back leaves each player byte for byte as the next real call
found it.

The save is read from copy/replay/<save>/members (tools/cm0304_pkm.py extract).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import machine                                   # noqa: E402
from machine import HEAP, OracleError            # noqa: E402
import oracle_lib                                # noqa: E402
from oracle_lib import World, diff, install_target_tables, A  # noqa: E402
import replay_pkm                                # noqa: E402

SAVE = '222'
MATCHES = (1050, 1051, 1052, 1053)               # archive ids in that save
SETUP_FOR_KICKOFF = 0x008fcd10
PLAYER_SIZE = 0xcc0

RETURNS = {SETUP_FOR_KICKOFF: None}


def save_dir(save=SAVE):
    return os.path.join(machine.ROOT, 'copy', 'replay', save, 'members')


TEAM_SETUP = 0x00957d50


def kickoff_world(aid, team, save=SAVE):
    """Run the real match start once. Returns (replay, MATCH, the kick-off
    calls of team setup number `team` (0 or 1), snapshot at its first call,
    those players after match start)."""
    from unicorn import UC_HOOK_CODE
    from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_ECX
    rp = replay_pkm.Replay(save_dir(save), oracle_lib.TARGET)
    IMAGE_LO, IMAGE_HI = oracle_lib.IMAGE_LO, oracle_lib.IMAGE_HI
    mc = rp.mc
    m = rp.build(os.path.join(save_dir(save), f'match_{aid}.pkm'), start=False)
    state = {'on': True, 'calls': [], 'snap': None, 'team': -1, 'after': {}}

    def team_hook(uc, addr, size, _):
        if state['on']:
            state['team'] += 1

    def hook(uc, addr, size, _):
        if not state['on'] or state['team'] != team:
            return
        esp = uc.reg_read(UC_X86_REG_ESP)
        args = [mc.u32(esp + 4 + 4 * k) for k in range(3)]
        if state['snap'] is None:
            state['snap'] = (mc.brk, dict(mc.sizes), mc.read(HEAP, mc.brk - HEAP),
                             mc.read(IMAGE_LO, IMAGE_HI - IMAGE_LO))
        if state['calls']:                # the previous call's player, once it returned
            prev = state['calls'][-1][0]
            state['after'][prev] = mc.read(prev, PLAYER_SIZE)
        state['calls'].append((uc.reg_read(UC_X86_REG_ECX), args))
    mc.uc.hook_add(UC_HOOK_CODE, hook, begin=A(SETUP_FOR_KICKOFF), end=A(SETUP_FOR_KICKOFF))
    mc.uc.hook_add(UC_HOOK_CODE, team_hook, begin=A(TEAM_SETUP), end=A(TEAM_SETUP))
    mc.call(rp.A(replay_pkm.MATCH_START), [0, 1], ecx=m)
    state['on'] = False
    if state['snap'] is None:
        raise OracleError(f'match {aid}: match start made no kick-off calls')
    # Each player as the next kick-off call found it (the last one has no
    # next call and is left out of the check).
    return rp, m, state['calls'], state['snap'], state['after']


class WorldReal(World):
    """The heap and globals at the first kick-off call of a real match."""
    AID = None
    TEAM = 0

    def __init__(self, mc, rng):
        IMAGE_LO, IMAGE_HI = oracle_lib.IMAGE_LO, oracle_lib.IMAGE_HI
        mc.reset_data()                       # the image every fixture starts from
        install_target_tables(mc)
        startup = mc.read(IMAGE_LO, IMAGE_HI - IMAGE_LO)
        rp, m, calls, snap, players = kickoff_world(self.AID, self.TEAM)
        self.mc = rmc = rp.mc
        self.rng = rng
        self.match, self.calls, self.after_start = m, calls, players
        brk, sizes, heap, image = snap
        # Put the machine back to the snapshot: the recorder compares with it.
        rmc.write(HEAP, heap)
        rmc.write(brk, bytes(rmc.brk - brk))
        rmc.write(IMAGE_LO, image)
        rmc.brk, rmc.sizes = brk, dict(sizes)
        self.image_changes = diff(startup, image, IMAGE_LO)
        self.end, self.sizes, self.bytes = brk, dict(sizes), heap

    def build(self):
        raise NotImplementedError


def gen_real(rec, r):
    return [(SETUP_FOR_KICKOFF, ecx, args) for ecx, args in rec.w.calls]


def check_faithful(aid, team):
    """Replaying the calls back to back from the snapshot gives the players
    match start left (returns the differing players)."""
    w = type('W', (WorldReal,), {'AID': aid, 'TEAM': team})(oracle_lib.TargetMachine(), None)
    bad = []
    for ecx, args in w.calls:
        w.mc.call(A(SETUP_FOR_KICKOFF), args, ecx=ecx)
        want = w.after_start.get(ecx)
        if want is not None:
            got = w.mc.read(ecx, PLAYER_SIZE)
            if got != want:
                bad.append((hex(ecx), [hex(k) for k in range(PLAYER_SIZE) if got[k] != want[k]][:8]))
    return bad, len(w.calls)


GROUPS = {f'm10-real-{SAVE}-{aid}-{t}': (type(f'WorldReal{aid}_{t}', (WorldReal,), {'AID': aid, 'TEAM': t}),
                                         gen_real, 0.0005)
          for aid in MATCHES for t in (0, 1)}


if __name__ == '__main__':
    for aid in MATCHES:
        for t in (0, 1):
            bad, n = check_faithful(aid, t)
            print(f'match {aid} team setup {t}: {n} kick-off calls, players differing from the real run: {bad or "none"}')
