"""P3-Q5 fixture groups: cases that kill mutants earlier streams had
argued equivalent (the equivalence audit), on cm0304.exe 4.1.5.

  m4-p3q5-rk-k3link-*  restart move (00928d20), kind 3 for p's side with p
                       linked (+0x890) to a man not on the pitch. B0 needs
                       bit 0 of +0x882 clear for kind 3; the first target
                       point of the kind (00910860 through 00919f20) drops
                       the link and links p to a taker (0090f140), whose
                       +0x898 becomes p's +0x882. With that word bit 0 and
                       0x10 / 0x20 but no 0x80 and no line bit, kind 3's
                       side tests after the run (0092bb07) reach the 0x30
                       test (008f3ee0 with 0x80) with bit 0 set, which the
                       0x81 mask would take. The same trick as P3-S3's
                       k14link, on kind 3.

Generators are imported from the groups files that own them.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import oracle_lib                                     # noqa: E402
import groups_p3g2 as G2                              # noqa: E402
import groups_p3g4 as G4                              # noqa: E402
import groups_p3s1 as S1                              # noqa: E402

RETURNS = dict(S1.RETURNS)


def rk_k3link(rec, r):
    """Kind 3 for p's side, p linked to a man off the pitch; the taker
    0090f140 picks (peeked at 0090f154, its first arrival) gets a role word
    with bit 0 and a 0x30 bit, mostly without 0x80 or a line bit."""
    calls = G4.GEN['k3'](rec, r)
    mc, m, p, team, mates, opp = S1._rk_parts(rec, calls)
    rec.i32(m + 0x5ec4, 3)
    rec.i8(p + 0xaa7, 1)
    rec.i16(p + 0x882, mc.u16(p + 0x882) & ~1)
    if r.random() < 0.6:
        # p not on his own run (midRun), so the side tests are reached
        rec.i32(p + 0x8f4, r.choice([0x1c4, 0x4b5]))
    k = r.choice(mates + opp)
    rec.i32(p + 0x890, k)
    rec.i8(k + 0x8a6, r.choice([0, 2, 3]))
    q = S1.peek(rec, calls[-1], 0x0090f154, lambda uc, g: g['eax'] & 0xffffffff)
    if q:
        rec.i16(q + 0x898, r.choice([0x11, 0x21, 0x31, 0x11, 0x21, 0x31, 0x13, 0x91, 0x10, 1, 0x111]))
    return calls


GROUPS = {}
for _k in (0, 5):
    GROUPS[f'm4-p3q5-rk-k3link-{_k}'] = (G2.snap_any(0x00926620, _k), rk_k3link, 0.5)


def main(argv):
    oracle_lib.set_target('4.1.5')
    print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
