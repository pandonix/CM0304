"""W1-F: collect the mutation logs of tools/game-oracle/w1f_mutate.js into
tools/game-oracle/w1f-mutants.tsv (a copy of w1e_mutants.py) (file, mutant, line, verdict, what
caught it or why it survives). Verdicts for survivors are the RULES
below (equivalent / unreachable, with the reason, by source line); a
survivor without one is written as "open".

  python3 -I tools/game-oracle/w1f_mutants.py <log ...>
"""
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
LINE = re.compile(r'^#(\d+) (\d+): (.*) => (killed|alive|timeout|error)\s*(.*)$')

# Verdicts for survivors, by source line (W1-E2: lines, not mutant
# numbers, so a rule survives renumbering when a file changes elsewhere):
# (file, first line, last line, text regex or None, verdict, reason).
# The text is the mutated line as the log shows it. A survivor no rule
# matches is "open".
RULES = []


def rule(f, lo, hi, verdict, reason, text=None):
    RULES.append((f, lo, hi, re.compile(text) if text else None, verdict, reason))


def verdict_for(name, ln, text):
    for f, lo, hi, rx, v, why in RULES:
        if f == name and lo <= ln <= hi and (rx is None or rx.search(text)):
            return v, why
    return None


# -- rules (filled from the reviewed survivors) --

NODE = ('equivalent', 'the module test: under node both operands are true, as a browser script (no require/module) both are false, '
        'so && and || agree (the browser load is tested in game-dbf.test.js)')
for _f in ('club', 'geo'):
    rule(f'game-db-{_f}.js', 1, 40, *NODE, text=r"const node = typeof require === 'function' \|\| typeof module")

rule('game-db-club.js', 26, 26, 'equivalent', 'VT_STRING_CLIENT is used once, by teamNew (00759a40), and that store to +0xc is overwritten by the next statement (0x00c127ac)',
     text=r'VT_STRING_CLIENT = ')
rule('game-db-club.js', 27, 27, 'unreachable', 'NEW_HANDLER_THIS is only passed to the new handler inside the realloc retry loop (reallocRetry), which never runs: the stand-in realloc never returns 0 for a non-zero size',
     text=r'NEW_HANDLER_THIS = ')
rule('game-db-club.js', 51, 51, 'unreachable', 'realloc retry loop: the stand-in realloc returns 0 only for size 0 and otherwise a heap address (never 1 or -1), so the loop body never runs in the original or in any mutant of it',
     text=r'while \(q ')
rule('game-db-club.js', 37, 37, 'equivalent', 'newMem: the first R.call argument is ecx, which 009740c0 (cdecl operator new) never reads (it loads ecx = 00eecc70 itself at 009740de)',
     text=r'R\.call\(0x009740c0, (1|-1), n\)')
NEW0 = 'operator new (009740c0) and the pool take (0071d440) never return 0 under the stand-in allocator (it never fails for a non-zero size; heap exhaustion stops the oracle), so the null branch is never taken'
for _ln in (256, 261, 300, 307, 589, 620, 637):
    rule('game-db-club.js', _ln, _ln, 'unreachable', NEW0, text=r'(=== 0 \? (1|-1) :|=== 0\) return (1|-1))')
for _ln in (729, 733):
    rule('game-db-club.js', _ln, _ln, 'unreachable', NEW0, text=r's === 0 \? (1|-1) :')
rule('game-db-club.js', 258, 265, 'unreachable', 'listAdd: node / nx is the new node from 007ced80, which returns its this (a fresh non-zero block), so the "no node" return is never taken',
     text=r'(node|nx) === 0\) return (1|-1)')
rule('game-db-club.js', 278, 278, 'unreachable', 'datedRecord (007a5500): +8 is a SHORT_DATE (vtable 00ab53bc, set by the sole caller 0075850a), whose vf4 009757f0 always returns 1 (0097580f), so the failure return is never taken',
     text=r'return (1|-1);$')
rule('game-db-club.js', 639, 639, 'unreachable', 'the +0x124 element is a SHORT_DATE (vtable 00ab53bc set just above); its vf4 009757f0 always returns 1 (0097580f)',
     text=r'return (1|-1);$')
rule('game-db-club.js', 484, 484, 'equivalent', '0071d0b0 always returns 1, so the false arm of the ternary is never taken',
     text=r'\? 1 : (1|-1);')
TYP = 'table-instance types 1-11 (vbase, the constructor argument): no case can run them until the other legs port those constructors and reads (docs/game-heap.md 21.3)'
rule('game-db-club.js', 699, 703, 'open', TYP)
rule('game-db-club.js', 733, 733, 'open', TYP, text=r'arg === null \? 4 : (7|9)')
rule('game-db-club.js', 57, 57, 'equivalent', 'zero() is only called under k - c !== 0 (lines 121, 157, 184) with an element size of at least 1, so bytes is never 0 and "<= 0" / "< 1" agree with "< 0"',
     text=r'if \(bytes (<= 0|< 1)\)')
rule('game-db-club.js', 71, 71, 'equivalent', 'the scratch buffer of asFloat: only bytes 0..3 are ever written or read (line 72), so a 7- or 9-byte buffer behaves the same',
     text=r'new ArrayBuffer\((7|9)\)')
# W1-F3
rule('game-db-club.js', 35, 35, 'equivalent', 'rdbl is used once (financeRead, the +0x88 double). A failed read there means the stream ran dry: the raw read (00974a30) took what was left and exact() (game-stream.js) failed for fewer than 8 bytes, so the next read (the +0x90 byte) reads 0 bytes, writes nothing and returns 0 too: "| 0xff" only moves the return 0 one read later, to the same state (0077cfb0 fail cases cut at each byte of the double)',
     text=r'R\.call\(0x009742f0, s, u32\(p\)\) \| 0xff')
rule('game-db-club.js', 44, 44, 'equivalent', 'R.alloca(3) is R.alloca(4): the stack pointer is always 4-aligned here (frame sizes and alloca are multiples of 4), (sp - 3) & ~3 = sp - 4 and the fill is (3 + 3) & ~3 = 4 bytes',
     text=r'R\.alloca\(3\)')
rule('game-db-club.js', 44, 44, 'equivalent', 'R.alloca(5) puts the slot 4 bytes lower and fills the 4 above it with 0xcd. Neither place is compared (the stack below the entry esp is not part of the compared state) and the slot is written with s before any read of it; the only other effect is that callees run 4 bytes lower, and the callees made while a slot is live (the stream reads, 0079cb90, 00787900, 0071d0b0, the vf calls, and 00752470 from 007581e0) write each frame local before reading it',
     text=r'R\.alloca\(5\)')
rule('game-db-club.js', 57, 57, 'equivalent', 'zero() gets (k - c) * size with size 2, 4, 8 or 12 (all callers, lines 121/157/184 and PORTS), so bytes is even: bytes < -1 and bytes < 0 agree',
     text=r'if \(bytes < -1\)')
rule('game-db-club.js', 66, 66, 'equivalent', '9223372036854775808 + 1 prints as 9223372036854776000, the same double (2^63): the program is unchanged',
     text=r'9223372036854776000')
rule('game-db-club.js', 66, 66, 'equivalent', '"> 2^63" differs from ">= 2^63" only at x = 2^63, where the next lines give BigInt.asIntN(64, 2^63) & 0xffffffff = 0, the value returned here',
     text=r'Math\.abs\(x\) > 9223372036854775808\) return 0')
rule('game-db-club.js', 68, 68, 'equivalent', 'for any finite integer t below 2^63, t | 0 (ToInt32: t mod 2^32, signed) and the next line (low dword of the 64-bit value) are the same number, so the bound on this line never changes the result',
     text=r'Math\.abs\(t\) (<=|<) 214748364[6789]\) return t \| 0')
rule('game-db-club.js', 82, 82, 'equivalent', '(v >> 8) & 0xff00 and (v >>> 8) & 0xff00 keep bits 16..23 of v, which the sign extension of >> does not touch',
     text=r'\(\(v >> 8\) & 0xff00\)')
APPEND = ('equivalent', 'the append resizes to count + 1 and then writes the whole new element (size = 4 x the values at every caller: 4/[v], 8/[x, y], 12/[x, y, z], appendW 4/[v]), so clearing that element first changes nothing. Only when count + 1 wraps (a byte count 0x7f / 0xff, word 0x7fff) would the clear differ, and there the original cannot go on: the realloc to a negative size exhausts the heap, or realloc(p, 0) returns 0 and the store faults')
rule('game-db-club.js', 126, 126, *APPEND, text=r'& 0xff, (1|-1)\);')
rule('game-db-club.js', 190, 190, *APPEND, text=r'& 0xffff, (1|-1)\);')
rule('game-db-club.js', 164, 164, 'equivalent', 'the ring makes its data on first use: then the count is 0 (the NATION constructor 0075e720 sets data, count and start to 0, and the count only rises after the data exists), so a clear zeroes all 8 slots of a block realloc(0, 16) just returned, new memory from the bump heap that is already 0',
     text=r'R\.call\(0x00402380, a, 8, (1|-1)\)')
DRY = ('a read fails only when the stream has run dry (the raw read takes what is left; exact() in game-stream.js fails short), '
       'so every later read fails too: b is anded with 0 by the next read whatever the first gave, and on success al is 1 either way')
rule('game-db-club.js', 219, 219, 'equivalent', DRY, text=r'r32t\(R, s, o\) \| 1;')
rule('game-db-club.js', 226, 226, 'equivalent', DRY, text=r'r16\(R, s, t\) \| 1;')
SP = ('R.call does not restore R.sp, so this only changes the stack pointer left after 00799140 / 00776640 returns. Every caller '
      'puts R.sp back to its own entry esp in its finally (clubRead, financeRead through clubRead, the table instances), the stack '
      'below the entry esp is not compared, and the only callees run in between (stream reads, 007a5500, 006c5840, the factory '
      'types\' reads, 00752470) write each frame local before reading it')
rule('game-db-club.js', 233, 233, 'equivalent', SP, text=r'R\.sp = u32\(t (- 4|\+ 5|\+ 3)\)')
rule('game-db-club.js', 410, 410, 'equivalent', SP, text=r'R\.sp = u32\(t (- 4|\+ 5|\+ 3)\)')
C = 'game-db-club.js'
rule(C, 465, 466, 'equivalent', DRY + ' (a string read that fails leaves the stream dry, so the next string / byte read fails and returns 0 the same)', text=r'8, s\) \| 0xff\)')
rule(C, 639, 639, 'unreachable', 'the +0x124 element is a SHORT_DATE (vtable 00ab53bc set just above); its vf4 009757f0 always returns 1 (0097580f): | 0xff changes nothing',
     text=r'\| 0xff\)\) return 0;')
rule(C, 469, 480, 'equivalent', 'the result of 00752470 is never used: its callers (007581e0 line 648, 007a1c10 line 676, game-db-geo.js 0075c250) call it as a statement',
     text=r'return (1|-1);$')
rule(C, 484, 484, 'equivalent', '0071d0b0 never reads its second stack argument (0071d0b4 / 0071d0ce read [esp+0xc] and [esp+0x14] after two pushes) and always returns al = 1 (0071d0e4; W1-E3 rule D0B0)',
     text=r'(\| 0xff\) \?|o, s, (1|-1), db)')
rule(C, 495, 495, 'equivalent', 'o is a heap object (16-aligned), so its bit 0 is 0: (o & 0xffffff01) | b equals (o & 0xffffff00) | b', text=r'4294967041')
rule(C, 529, 529, 'equivalent', 'with no +0x58 entry 0 or 2 the value is only multiplied by 2.5 and compared with +0xb0 (line 563): 1499 / 1501 x 2.5 is far below 10000, and line 565 raises +0xb0 to 10000 whatever came before',
     text=r'\? (1501|1499) :')
STORE_SAME = 'the store writes the value the field already holds at the bound (1 kept as 1, 0x5dc as 0x5dc, 0x2710 as 0x2710, t as t)'
rule(C, 548, 550, 'equivalent', STORE_SAME, text=r'b <= 1 \|\|')
rule(C, 557, 557, 'equivalent', STORE_SAME, text=r'(<= 0x5dc|< 1501)\)')
rule(C, 562, 563, 'equivalent', STORE_SAME + ' (equal values: the store writes the same number)', text=r'(old <= t\)|0xb0\) <= ftol)')
rule(C, 565, 565, 'equivalent', STORE_SAME, text=r'(<= 0x2710|< 10001)\)')
rule(C, 570, 570, 'equivalent', 'the u16 is read and not used: the local L(0x1c) is read by nothing (the only other locals near it, L(0x18) and L(0x20), are written before they are read), and the frame is below the entry esp, which is not compared',
     text=r'L\((29|27)\)')
PTR = 'a pointer from operator new or the object pointer: a heap address (16-aligned, from 0x31000000), never 1 or -1 (and never 0 under the stand-in allocator), so the test is false either way'
for _ln in (243, 256, 258, 261, 265, 300, 307, 585, 589, 596, 620, 637, 650):
    rule(C, _ln, _ln, 'unreachable', PTR, text=r'[=!]== (1|-1)[) ]')
rule(C, 585, 585, 'equivalent', 'the 12-byte block is new (the stand-in heap hands out zero memory, rounded to 16): a 0 stored at +9 or +7 instead of +8 writes zero bytes over zero bytes (+4..+7 are not written, +0xc is slack)',
     text=r'p \+ (9|7), 0\)')
rule(C, 596, 596, 'equivalent', 'a u16 0 at +0xb instead of +0xc: +0xb is the high byte of the vtable 00ab53bc just stored (0x00) and +0xc..+0xd of the new block are zero',
     text=r'p \+ 11, 0\)')
rule(C, 638, 638, 'equivalent', 'a u16 0 at +3 instead of +4: +3 is the high byte of the vtable 00ab53bc just stored (0x00) and +4 of the new block is zero',
     text=r'p \+ 3, 0\)')
rule(C, 590, 590, 'equivalent', 'the CLUB constructor (0075b320, line 518) set +0xd0 and +0xd4 to 0 and the bytes +0xcd..+0xcf are zero in the new record; the u32 0 stored one byte off writes zeros there, and +0xd4 is read next (line 592)',
     text=r'o \+ (209|207), 0\)')
rule(C, 603, 603, 'equivalent', '006c5840 tests own as own & 0xff (nodeNew, line 241): 2 acts as 1', text=r'L\(0x2c\), 2\)')
rule(C, 613, 613, 'equivalent', 'ecx of 00796830: the factory reads only its stack argument (factory(R, _, type))', text=r'0x00796830, (1|-1),')
rule(C, 648, 648, 'equivalent', 'the third argument of 00752470 is not read (teamRead(R, o, s, _a2, ...))', text=r'o, s, (1|-1), db')
rule(C, 676, 676, 'equivalent', 'the third argument of 00752470 is not read (teamRead(R, o, s, _a2, ...))', text=r'o, s, (1|-1), db')
G = 'game-db-geo.js'
rule(G, 10, 10, 'equivalent', 'u32 with >> 0: every u32() here feeds a store (w32 keeps the low 32 bits), an address (heap from 0x31000000, .data, both below 2^31) or a call argument (the runtime takes it mod 2^32), as W1-E3 argued for game-db-small.js', text=r'v >> 0;')
rule(G, 15, 23, 'equivalent', 'VT_STRING_CLIENT is used only by head() (line 23), whose store to +0xc is overwritten by the next store of the same line (vt12); a changed value or a store to +0xd (+0xd..+0x10: +0xd..+0xf rewritten by vt12, +0x10 written later by every caller: CITY and STADIUM by the string constructor 0097ac30 at +0x10, COMP by its own store of 0 to +0x10) leaves nothing',
     text=r'(VT_STRING_CLIENT = |p \+ 13, VT_STRING_CLIENT)')
D0 = '0071d0b0 never reads its second stack argument (0071d0b4 / 0071d0ce read [esp+0xc] and [esp+0x14] after two pushes) and always returns al = 1 (0071d0e4; W1-E3 rule D0B0): the argument, "| 0xff" and the return on failure make no difference'
for _ln in (44, 81, 124):
    rule(G, _ln, _ln, 'equivalent', D0, text=r'(o, s, (1|-1), db|\| 0xff\)|return (1|-1);)')
rule(G, 46, 46, 'unreachable', PTR, text=r'o !== (1|-1)\)')
rule(G, 198, 198, 'equivalent', 'newMem: the first R.call argument is ecx, which 009740c0 (cdecl operator new) never reads (it loads ecx = 00eecc70 itself at 009740de)', text=r'0x009740c0, (1|-1), 4')
rule(G, 199, 199, 'unreachable', PTR, text=r'p === (1|-1)\)')
rule(G, 237, 237, 'equivalent', 'ecx of 00796830: the factory reads only its stack argument (factory(R, _, type))', text=r'0x00796830, (1|-1),')
rule(G, 265, 265, 'equivalent', 'the third argument of 00752470 is not read (teamRead(R, o, s, _a2, ...))', text=r'o, s, (1|-1), db')
# (end of rules)


def main():
    rows = {}
    # later logs replace earlier rows of the same mutant (re-runs)
    for p in sys.argv[1:]:
        name = None
        for line in open(p):
            m = re.match(r'^src/game/(game-db-\w+\.js) mutants', line)
            if m:
                name = m.group(1)
            if name is None:
                m = re.search(r'(club|geo)', os.path.basename(p))
                name = f'game-db-{m.group(1)}.js'
            m = LINE.match(line.rstrip('\n'))
            if m and name:
                i, ln, text, kind, rest = int(m.group(1)), int(m.group(2)), m.group(3), m.group(4), m.group(5)
                if kind == 'killed':
                    v, why = 'killed', rest
                elif kind == 'timeout' and (name, i) in rows and rows[(name, i)][1] == 'timeout-1':
                    v, why = 'killed', 'timeout in two fresh processes (an endless loop on a path the steps run)'
                elif kind == 'timeout':
                    v, why = 'timeout-1', 'timeout once; not yet re-run'
                else:
                    v, why = verdict_for(name, ln, text) or ('open', kind + (' ' + rest if rest else ''))
                rows[(name, i)] = (ln, v, why)
    with open(os.path.join(HERE, 'w1f-mutants.tsv'), 'w') as f:
        f.write('# W1-F mutation verdicts: whole-file mutants of src/game/game-db-{club,geo}.js\n'
                '# (tools/game-oracle/w1f_mutate.js), frozen copies, one fresh process per mutant. Kills name what caught\n'
                '# them (step:<call>, cases:<function>#<case>, <trace>#<function>); survivors carry a reason\n'
                '# (RULES in tools/game-oracle/w1f_mutants.py).\n'
                'file\tmutant\tline\tverdict\tby_or_reason\n')
        for (name, i), (ln, v, why) in sorted(rows.items()):
            f.write(f'{name}\t{i}\t{ln}\t{v}\t{why}\n')
    from collections import Counter
    c = Counter((n, v) for (n, _), (_, v, _) in rows.items())
    for k in sorted(c):
        print(k, c[k])


if __name__ == '__main__':
    main()
