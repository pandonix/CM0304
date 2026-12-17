"""W1-E: collect the mutation logs of tools/game-oracle/w1e_mutate.js into
tools/game-oracle/w1e-mutants.tsv (file, mutant, line, verdict, what
caught it or why it survives). Verdicts for survivors are the RULES
below (equivalent / unreachable, with the reason, by source line); a
survivor without one is written as "open".

  python3 -I tools/game-oracle/w1e_mutants.py <log ...>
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
        'so && and || agree (the browser load is tested in game-db.test.js)')
ALLOC = ('the stand-in allocator (gamevm.GameVM alloc/_realloc, game-mem.js) never returns 0 for a non-zero size: it grows the heap')
for _f in ('pool', 'table', 'small', 'clear', 'head', 'crt', 'link'):
    rule(f'game-db-{_f}.js', 1, 40, *NODE, text=r"const node = typeof require === 'function' \|\| typeof module")

P = 'game-db-pool.js'
rule(P, 20, 20, 'equivalent', 'u32 with >> 0: every value this file converts is below 2^31 (heap addresses from 0x31000000, .data '
     'addresses, sizes, counts and indexes), and the results are only stored (w32 keeps the low 32 bits) or returned to callers '
     'that compare them as u32')
rule(P, 24, 24, 'equivalent', '00401050 hands ecx only to the new handler 00973fe0, which it calls only after realloc failed; ' + ALLOC)
rule(P, 31, 31, 'equivalent', 'the retry runs only when realloc returned 0 for a non-zero size; ' + ALLOC + '; realloc(p, 0) gives 0 '
     'and the original then returns 0 too (q is never 1 or -1: heap addresses)')
rule(P, 44, 44, 'equivalent', '+4 (next) is always rewritten after this store: by the next slot\'s link store or the final store of the '
     'old head (0071d083 / 0071d091 do the same in the original); s is 0 only for a page at 0 (' + ALLOC + ')', text=r's \+ 4, (1|-1)\)')
rule(P, 44, 44, 'equivalent', 's is a slot address in a page from operator new, never 0, 1 or -1 (' + ALLOC + ')', text=r'if \(s !== (1|-1)\)')
rule(P, 82, 82, 'equivalent', 'p is the pool object from operator new, never 0, 1 or -1 (' + ALLOC + ')', text=r'p !== (1|-1)')
rule(P, 86, 86, 'unreachable', 'the else branch runs only when operator new returned 0 (' + ALLOC + ')')

# W1-E3: more pool survivors
rule(P, 44, 44, 'equivalent', 's + 3: byte +3 is the in-use word\'s high byte, already 0 after m.w32(s, 1); +4..+7 are '
     'rewritten by the next link store (line 45 of the next slot, or line 48)', text=r's \+ 3, 0\)')
rule(P, 75, 75, 'equivalent', 'size | 1 differs from size only for an even size = POOL_COUNT - 1, where the table already has '
     'size + 1 entries: the realloc to the same size returns the same block unchanged (same capacity in the stand-in '
     'allocator), the loop runs no step and POOL_COUNT gets the same size + 1', text=r'\(size \| 1\) >= n')
rule(P, 91, 91, 'equivalent', '0x4000 / size is below 2^31: >> 0 and >>> 0 agree', text=r'>> 0\);')
FRESH = ('the new pool object comes from operator new on the stand-in heap, whose fresh memory is zero (gamevm alloc, '
         'game-mem.js), and the shifted store only writes 0 over bytes that are still zero or are written later: +0..+3 by the '
         'vftable store (line 84), +0x10..+0x13 by line 91, the size at +0x14 (line 89) only in its high byte, which is 0; bytes '
         'past +0x28 are the block\'s zero slack or the heap top')
rule(P, 83, 83, 'equivalent', FRESH, text=r'p \+ (3|5|7|9), 0\)')
rule(P, 85, 85, 'equivalent', FRESH, text=r'p \+ (11|13), 0\)')
rule(P, 90, 90, 'equivalent', FRESH, text=r'q \+ (23|25|27|29|31|33|35|37), 0\)')
rule(P, 77, 77, 'equivalent', 'size | 1 adds one entry only for an even size: entry size + 1 lies past the 4 * size + 4 bytes asked '
     'for, inside the block\'s capacity slack (4 * size + 4 is 4 or 12 mod 16 for an even size), which the stand-in allocator '
     'hands out zero and nothing else writes: storing 0 there changes nothing', text=r'n <= \(size \| 1\)')
S = 'game-db-small.js'
# W1-E3: small.js survivors of the fixed --cover run (19.3), by line
D0B0 = ('0071d0b0 never reads its second stack argument (it reads [esp+0xc] = the stream and [esp+0x14] = the '
        'database after its two pushes, 0071d0b4 / 0071d0ce) and always returns al = 1 (0071d0e4)')
rule(S, 22, 22, 'equivalent', 'u32 with >> 0: every u32() here feeds a store (w32 keeps the low 32 bits), an address (heap from '
     '0x31000000, .data, both below 2^31), a call argument (the runtime takes it mod 2^32) or the loop counter of 007e5dc0 '
     '(counted down to 0 either way); no comparison uses its sign')
rule(S, 26, 26, 'equivalent', 'every store of VT_STRING_CLIENT is overwritten at the same address before the function returns '
     '(head: +0xc by vt12, line 89; 00726270: +0xc0, line 502; 00791550: +0x44, line 532)', text=r'VT_STRING_CLIENT = 1122807[57]')
rule(S, 34, 34, 'equivalent', 'a failed read means the stream is at the end of its file (its refill got 0 bytes), so the next read '
     'fails too and writes nothing; at each site whose result is tested (lines 292 twice, 357) the next step is such a read '
     'and then return 0', text=r'\| 0xff')
rule(S, 42, 42, 'equivalent', D0B0, text=r'0071d0b0, obj, s, (1|-1),')
for _l in (160, 294, 368):
    rule(S, _l, _l, 'equivalent', D0B0, text=r'0071d0b0, o, s, (1|-1),')
for _l in (131, 378, 463, 472):
    rule(S, _l, _l, 'equivalent', D0B0 + ': the test is never true', text=r'0071d0b0, o, s, (0|1|-1), db, a4, i, a6\) (&|\|) 0xff\)\) return 0')
    rule(S, _l, _l, 'unreachable', D0B0 + ': the return under the test never runs', text=r'& 0xff\)\) return (1|-1);')
DROP2 = ('the drop flag 2 instead of 1: the arrays\' vf3 0073a6d0 hands it to 0079e770, which tests only al (0079e77d / 0079e781), '
         'nonzero both ways (the <read>-o cases show the drop path is taken)')
for _l in (44, 132, 161, 295, 369, 383, 464, 473):
    rule(S, _l, _l, 'equivalent', DROP2, text=r', i, 2\);')
rule(S, 45, 45, 'equivalent', 'obj is a record slot from the pool (0x31000000 heap), never 1 or -1', text=r'obj !== (1|-1)')
rule(S, 384, 384, 'equivalent', 'obj is a record slot from the pool (0x31000000 heap), never 1 or -1', text=r'obj !== (1|-1)')
LOCAL = ('a local below the caller\'s esp (alloca): only this function reads it, between its own write and the next read '
         'into it; after the return the stack below esp is dead (not state; game-trace diffState leaves it out)')
rule(S, 61, 61, 'equivalent', LOCAL, text=r'alloca\((3|5)\)')
rule(S, 112, 113, 'equivalent', LOCAL + '; the byte is the junk target of the version < 0x50 read', text=r'alloca\((3|5)\)|w8\(junk, (1|-1)\)')
rule(S, 232, 232, 'equivalent', LOCAL + ' (N and V are both inside it; N is only written by the read and read back)')
rule(S, 66, 66, 'equivalent', 'v is a u16, so >> and >>> agree; & 254 after & 0xf8 keeps the same bits')
rule(S, 67, 67, 'equivalent', 'v is a u16, so >> and >>> agree', text=r'\(v >> 2\)')
rule(S, 68, 68, 'equivalent', '(v << 3) has its low three bits 0, so & 254 and & 0xff agree', text=r'& 254')
rule(S, 88, 88, 'equivalent', 'p + 13: bytes +0xd..+0xf are overwritten by line 89 and +0x10 (0x00) by the vftable store of '
     'the RAW_STRING constructor 0097ac30 (0097ac3b) that every head() caller runs on p + 0x10 next', text=r'p \+ 13,')
rule(S, 116, 116, 'equivalent', 'the colours read 0079cb90 fails only at the end of the stream; the next read (r16 +0x48) then '
     'fails and returns 0, as the original does', text=r'\| 0xff')
rule(S, 118, 118, 'equivalent', 'the date at +0x50 has vftable 00ab53bc (set by the constructor 0074c1e0), whose vf4 009757f0 always '
     'returns al = 1 (0097580f): the test is never true', text=r'\| 0xff')
rule(S, 118, 118, 'unreachable', 'the date vf4 009757f0 always returns al = 1 (0097580f): the return under the test never runs',
     text=r'& 0xff\)\) return (1|-1);')
rule(S, 122, 122, 'equivalent', 'the colour read 009ad9f0 fails only at the end of the stream; the next read (r8 +0x59) then '
     'fails and returns 0, as the original does', text=r'\| 0xff')
rule(S, 156, 156, 'equivalent', 'the store writes 0 into the byte tested: for b = 0 (the only value the mutant adds) it writes '
     'the 0 already there', text=r'b !== (1|-1) && b !== 1')
rule(S, 207, 207, 'equivalent', '00401050 hands ecx only to the new handler 00973fe0, which it calls only after realloc '
     'returned 0 for a non-zero size; ' + ALLOC)
rule(S, 217, 217, 'equivalent', 'clear in 0074ff40\'s resize: k - old = 1 (n = count + 1; count <= 127, the media list\'s count '
     'byte N is a signed byte), so the one entry cleared is entry `count`, which the next line overwrites with p',
     text=r', (1|-1)\);')
rule(S, 415, 415, 'equivalent', 'b is indexed by f - 0x2f, 0..7 only: the ninth byte read is never used', text=r', 9\)')
VB = ('overwritten before the return: the virtual-base offset is d = 0xb0 (vbtable 00c0c0c0 +4), so line 507 writes '
      '+0xb4, line 509 +0xc0, line 511 +0xb0, and line 503 the byte +0xc4')
rule(S, 500, 503, 'equivalent', VB, text=r'o \+ (193|181|179), |0xb4, 1122825[13]|0xc0, 1122823[57]')
HV = ('overwritten before the return: the virtual-base offsets are 0x34 and 0x4c (vbtable 00c1bb94 +4 / +8), so line 538/545 '
      'write +0x38, 540/547 +0x44, 542 and 551 +0x34, 549 +0x50, 553 +0x4c, line 533 the byte +0x48, line 537 / 544 +0')
rule(S, 530, 532, 'equivalent', HV, text=r'o \+ (69|55), |0x38, 1122825[13]|0x44, 1122823[57]')
rule(S, 537, 537, 'equivalent', HV, text=r'1262893[13]')
rule(S, 538, 538, 'equivalent', HV, text=r'd \+ o (- 4|\+ 3)\)|1262842[79]')
rule(S, 540, 540, 'equivalent', HV, text=r'1262841[13]')
rule(S, 542, 542, 'equivalent', HV, text=r'o \+ d\), (1|-1)\)')

SD = ('the dates at +0x14 and +0x1c have vftable 00ab53bc (SI_SHORT_DATE, set by the constructor 0072cd60), whose vf4 '
      '009757f0 always returns al = 1 (0097580f)')
rule(S, 461, 461, 'equivalent', SD + ': the test is never true', text=r'\| 0xff\)')
rule(S, 461, 461, 'unreachable', SD + ': the return under the test never runs', text=r'& 0xff\)\) return (1|-1);')
CL = 'game-db-clear.js'
rule(CL, 16, 16, 'equivalent', 'u32 with >> 0: only heap addresses (below 2^31: from 0x31000000) and slot addresses pass through it')
rule(CL, 18, 19, 'equivalent', 'the base vftables are stored only to be overwritten before the chain returns (00739430 stores '
     '00c0d294 then 00c0ca04, lines 82 and 91), and no vf10 is called under them: 0073f230 empties the array first and sets the '
     'count 0 (line 76); an entry into 0073d250 / 00739430 with slots to drop calls _purecall in the original')
rule(CL, 36, 36, 'equivalent', 'dropAll runs no step for a count <= 0 (line 25 loops while i < count), so testing count >= 0 / '
     '> -1 / the word at +7 (0x31 high byte of the block pointer, then the count\'s low three bytes) changes nothing',
     text=r'(>= 0\) dropAll|> -1\) dropAll|a \+ 7\) > 0)')
NZ = ('line 35 has just checked the block pointer at +4 is not 0 and dropAll does not change +4 (0073d8b0 writes only the slot), '
      'so the test is true either way: the pointer is a heap address (never 1 or -1), and the word at +3 / +5 holds its middle '
      'bytes and the 0x31 high byte (+5..+7), or the vftable\'s 00 high byte and the pointer\'s low three bytes (+3), which are '
      'zero only for the stand-in heap\'s first block at 0x31000000 (the loader\'s first allocation, never an array block)')
rule(CL, 37, 37, 'equivalent', NZ, text=r'(a \+ (3|5)\) !== 0|a \+ 4\) !== (1|-1))')
rule(CL, 55, 55, 'equivalent', 'the block pointer is a heap address, never 1 or -1: the test is the !== 0 one', text=r'!== (1|-1)')
LK = ('in the chain 0073f230 -> 0073d250 -> 00739430, the next body (line 78) writes the count 0 again (lines 76 / 90) and frees '
      'and zeroes any block still at +4 (lines 71-73, 85-87), so ')
rule(CL, 71, 71, 'equivalent', LK + 'a block not freed here is freed by the next body with the same result',
     text=r'(a \+ 4\) === 0|a (\+ (3|5)|- 4)\) !== 0|a \+ 4\) !== (1|-1))')
rule(CL, 76, 76, 'equivalent', LK + 'what this store leaves at +7..+0xb (the block pointer\'s high byte, already 0 or rewritten '
     'by line 73; the count) is rewritten', text=r'(a \+ (7|9), 0\)|a \+ 8, (1|-1)\))')
rule(CL, 92, 94, 'unreachable', 'lines 85-87 have freed and zeroed any block at +4 and nothing between (line 90, the vftable '
     'store on line 91) writes +4, so the test on line 92 is never true', text=r'(R\.free|m\.w32\(a [-+] \d, |m\.w32\(a \+ 4, (1|-1)\))')
rule(CL, 92, 92, 'equivalent', 'the block pointer at +4 is 0 here (lines 85-87 freed and zeroed it): a mutated test that is '
     'true runs free(0) (nothing) and stores 0 over 0', text=r'(a \+ 4\) === 0|a \+ 4\) !== (1|-1))')
rule(CL, 106, 106, 'equivalent', 'p is an element address (a heap block, never 1 or -1): the test is the !== 0 one', text=r'p !== (1|-1)')
rule(CL, 107, 107, 'equivalent', '009740b0 is jmp [0xab51dc], the import of msvcr71 operator delete (cdecl: the pointer on the stack, ecx not read)', text=r'0x009740b0, (1|-1), p')
rule(CL, 124, 124, 'equivalent', '009740b0 is jmp [0xab51dc], the import of msvcr71 operator delete (cdecl: the pointer on the stack, ecx not read)', text=r'0x009740b0, (1|-1), old')
rule(CL, 127, 127, 'unreachable', 'p is 0 only when operator new failed (' + ALLOC + ')', text=r'p === 0\)')
rule(CL, 127, 127, 'equivalent', 'p is a heap address from operator new, never 1 or -1: the test is never true either way',
     text=r'p === (1|-1)\)')
T = 'game-db-table.js'
rule(T, 26, 26, 'equivalent', 'u32 with >> 0: only heap and .data addresses, sizes and indexes pass through it, all below 2^31')
rule(T, 67, 67, 'equivalent', 'w8(19, 0) is w8(0x13, 0): the mutation only rewrote the number in decimal', text=r'w8\(19, 0\)')
L = 'game-db-link.js'
rule(L, 31, 31, 'unreachable', 'IO entries 3 and 4 (00974440 / 00974410) are the RAW_STRING write helpers: no E step or case writes '
     'a stream', text=r'IO = \[0x00974210, 0x009741b0, (9913409|9913407|0x00974440), (0x00974410|9913361|9913359)\]')
rule(L, 43, 43, 'equivalent', '0097f010\'s frame only holds its own locals (length, units), below the caller\'s esp: dead stack '
     'in the original, which the checks do not compare; any frame below the caller\'s esp gives the same result')
rule(L, 54, 55, 'unreachable', 'F_PORTS registers leg F\'s ports and 00a400ac only: no E port or E case calls them (W1-F\'s '
     'checks, game-dbf.test.js, cover these lines)')
rule(L, 59, 59, 'unreachable', 'no E port reaches 009740c0 through R.call: they call R.newMem directly, the text ports m.malloc')
rule(CL, 27, 27, 'equivalent', 'the vf10 just called on slot i (0073d8b0, 0040ae00: the only ones reached) leaves it 0, and slots '
     'below i are 0 already; 3 * i .. 3 * i + 3 lies inside slots 0..i, so the store writes 0 over 0', text=r'\+ 3 \* i\), 0\)')
rule(CL, 85, 85, 'equivalent', 'whatever block lines 85-87 leave at +4 is freed and zeroed by lines 92-94 (nothing between writes '
     '+4): the same frees on the same blocks, the same final state')
rule(CL, 90, 90, 'equivalent', 'line 96 writes the count 0 again; +7 is the block pointer\'s high byte, 0 after lines 85-87')
rule(CL, 96, 96, 'equivalent', '+7..+0xa: +7 is the high byte of the block pointer, 0 after lines 92-94; +8..+0xa and +0xb are the '
     'count, 0 since line 90', text=r'a \+ 7, 0\)')
rule(CL, 108, 108, 'equivalent', '0040ae00 is reached only as vf10 from dropAll, whose next line (27) stores 0 in the same slot',
     text=r'm\.w32\(slot, (1|-1)\)')
rule(CL, 116, 116, 'equivalent', 'off runs 0xc, 0x10, ... in steps of 4: <= 137 stops after 0x88 as <= 0x88 does', text=r'off <= 137')
rule(CL, 118, 119, 'equivalent', 'the drop and release flags are tested as & 0xff (007c0020, 0072f9d0, 0078a050): 2 acts as 1',
     text=r'0x18, (2, 1|1, 2)\)')
rule(CL, 128, 128, 'equivalent', 'the link array comes from operator new on the stand-in heap, fresh memory zero (gamevm alloc, '
     'reused blocks cleared too): a store of 0 shifted by one byte inside +3..+0x10 writes zero bytes, +0..+3 are then '
     'overwritten by the vftable (line 129); +0x10 is past the 16-byte block', text=r'p \+ (3|5|7|9|11|13), 0\)')
rule(CL, 119, 119, 'equivalent', 'the index arrays\' vf6 is 0078a050, which never reads its drop argument: it reads only the release byte ([esp + 8] at 0078a050, [esp + 0xc] after the push at 0078a073; it frees the block '
     'under release): drop 0 and 1 act the same', text=r'0x18, 0, 1\)')
H = 'game-db-head.js'
rule(H, 15, 15, 'equivalent', 'u32 with >> 0: only addresses (DATABASE in .data, below 2^31) pass through it, as call arguments')
DATE1 = ('the dates at DATABASE +0xb0/+0xbc/+0xd0/+0xdc have vftable 00add61c, whose vf4 00995a30 returns the al of 009757f0, '
         'always 1 (0097580f)')
for _l in (27, 28, 31, 32):
    rule(H, _l, _l, 'equivalent', DATE1 + ': the test is never true', text=r'\| 0xff\)\) return 0')
    rule(H, _l, _l, 'unreachable', DATE1 + ': the return under the test never runs', text=r'& 0xff\)\) return (1|-1);')
C = 'game-db-crt.js'
rule(C, 12, 12, 'equivalent', 'u32 with >> 0: every value here is below 2^31 (heap and .data addresses, element counts and '
     'widths, offsets), so the unsigned compares lo > hi and the stores agree')
HI = ('hi is redundant: lo + (num - 1) * width = hi holds after every step (both branches), so lo > hi only when num = 0, '
      'where the next pass returns 0 anyway; the mutated hi is never below the true one, so its lo > hi never fires early')
rule(C, 24, 24, 'equivalent', HI)
rule(C, 37, 37, 'equivalent', HI, text=r'mid \+ width')
rule(C, 27, 27, 'equivalent', 'num is an element count, below 2^31: >> and >>> agree', text=r'num >> 1')
CMP = 'the comparator is cdecl and takes no ecx: 0071d170 writes ecx (0071d174) before any read of it'
rule(C, 30, 30, 'equivalent', CMP, text=r'cmp, (1|-1),')
rule(C, 34, 34, 'equivalent', CMP, text=r'cmp, (1|-1),')
rule(C, 36, 36, 'equivalent', 'r = 0 has returned on the line before, so r <= 0 and r < 1 are r < 0', text=r'r (<= 0|< 1)\)')
rule(C, 65, 65, 'equivalent', 'every RTTI type name starts with the same byte \'.\' (.?AV / .?AU; msvcr71 compares the names '
     'from +8), so starting the compare at the second byte gives the same answer', text=r'let k = 1;')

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
                m = re.search(r'(pool|table|small|clear|link|head|crt)', os.path.basename(p))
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
    with open(os.path.join(HERE, 'w1e-mutants.tsv'), 'w') as f:
        f.write('# W1-E mutation verdicts: whole-file mutants of src/game/game-db-{pool,table,small,clear,link}.js\n'
                '# (tools/game-oracle/w1e_mutate.js), frozen copies, one fresh process per mutant. Kills name what caught\n'
                '# them (step:<call>, cases:<function>#<case>, <trace>#<function>); survivors carry a reason\n'
                '# (RULES in tools/game-oracle/w1e_mutants.py).\n'
                'file\tmutant\tline\tverdict\tby_or_reason\n')
        for (name, i), (ln, v, why) in sorted(rows.items()):
            f.write(f'{name}\t{i}\t{ln}\t{v}\t{why}\n')
    from collections import Counter
    c = Counter((n, v) for (n, _), (_, v, _) in rows.items())
    for k in sorted(c):
        print(k, c[k])


if __name__ == '__main__':
    main()
