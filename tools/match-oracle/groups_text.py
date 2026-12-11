"""P7-T3: hand-made cases for 008ecb60 (text builder) and 00969b70
(formation text), run by text_cases.py in Unicorn and by text_cases.js in
JS. Texts are ours: tags and short ASCII words, never game text.

A case: name, texts (INGAME, REPORT, REPLAY of variant 0; variants 1 and 2
get texts1 / texts2 or a marker of their own), event (the event id whose
variants are written; default: text_cases.pick_event), record fields
(variant, tick +4, time +8, p1 +0xc, s1 +0xd, p2 +0xe, s2 +0xf, value
+0x10), flags, silent (event byte +1), flag3 (event byte +3), kits (a patch
base whose +0x61c/+0x624/+0xca4/+0xcac give the kit colours), cols (the 20
colour words before the call), patches ([base, offset, size, value]: see
text_cases.resolve).
"""
import struct

FORMATION_CODES = [-1, 0, 1, 0xeb, 0xf4, 0xfd, 0x145, 0x14e, 0x157, 0x160, 0x1a8, 0x1b1, 0x1c3, 0x20b, 0x21d,
                   0xd54, 0xd5d, 0x1024, 0x1087, 0x10d8, 0x10e1, 0x113b, 0xa0fc, 0xa15f, 0xa548, 0xaca8, 0xaca9,
                   0xacaa, 0xacab, 0xacac, 0xcfd0, 0xcfd1, 0xcfd2, 0xcfd3, 0xcfd4, 0xcfd5, 0xcfd6, 0x1b2, 12345,
                   0xea, 0xec, 0x157 + 1, 0x1a7, 0x21e, 0xd53, 0xd55, 0xd5c, 0xd5e, 0x1023, 0x1025, 0x1086, 0x1088,
                   0x10d7, 0x10d9, 0x10e0, 0x10e2, 0x113a, 0x113c, 0xa0fb, 0xa0fd, 0xa15e, 0xa160, 0xa547, 0xa549,
                   0xcfcf, 0xcfd7, -2, 0x7fffffff, -0x80000000]


def record(eid, c):
    """The 24-byte record of a case."""
    tick = c.get('tick', 1000)
    return struct.pack('<hhiibbbbi4s', eid + 8000,
                       c.get('variant', 0), tick, c.get('time', tick),
                       c.get('p1', 5), c.get('s1', 0), c.get('p2', 6), c.get('s2', 1),
                       c.get('value', 0), bytes(4))


def all_events_record(eid, k):
    """A record for variant k of event eid (text_cases --all-events): people
    and sides varied with the id, a value that is a small count."""
    return record(eid, dict(variant=k, tick=2000 + eid + k, p1=1 + eid % 11, s1=eid % 2, p2=1 + (eid + 3) % 11,
                            s2=1 - eid % 2, value=1 + (eid + k) % 4))


CASES = []


def case(name, text, **kw):
    t = text if isinstance(text, (list, tuple)) else [text, '', '']
    CASES.append(dict(name=name, texts=list(t), **kw))


# every tag, one per case, on its own and inside words
TAGS = ['<p1>', '<P1>', '<P>', '<p>', '<p1c>', '<P1C>', '<p1C>', '<pc>', '<PC>', '<Pc>', '<p2>', '<P2>', '<p2c>',
        '<P2C>', '<p2C>', '<t>', '<T>', '<t1>', '<T1>', '<TC>', '<tc>', '<Tc>', '<tC>', '<t2>', '<T2>', '<d>', '<D>',
        '<d1>', '<D1>', '<n>', '<N>', '<o>', '<O>', '<y>', '<Y>', '<r>', '<R>', '<fm>', '<FM>', '<Fm>', '<Rf>',
        '<rf>', '<RF>', '<rF>', '<c>', '<C>', '<x>', '<', 'a<', '<p1', '<t', '<>', '<<p1>', '<p3>', '<t3>']
for i, t in enumerate(TAGS):
    case(f'tag {t}', f'ab {t} cd', value=7)
    case(f'tag alone {t}', t, value=-3, s1=1, s2=0, p1=2, p2=3)

# people: index byte below 1, sides, three and four person tags, no name object
for p1 in (0, -1, -128, 1, 10, 13):
    case(f'p1 index {p1}', '<p1>/<p2>', p1=p1, p2=p1)
case('three persons', '<p1> x <p2> y <p1>')
case('four persons', '<p1> <p2> <p1> <p2>')
case('three persons bar', '<p1> <p2> <p1>|<p2>')
case('no name object p1', '<p1> and <p2>', p1=3, s1=0, patches=[['p:0:3', 0x788, 4, 0]])
case('no name object p2', '<p1> and <p2>', p2=4, s2=1, patches=[['p:1:4', 0x788, 4, 0]])
case('no name object bar', '<p2>|<p1>', p1=3, s1=0, patches=[['p:0:3', 0x788, 4, 0]])
for tick in range(5):
    case(f'surname rule tick {tick}', '<p1> <p2>', tick=1000 + tick, p1=2, p2=7)
    case(f'surname rule +0x784 tick {tick}', '<p1>', tick=1000 + tick, p1=2, patches=[['p:0:2', 0x784, 1, 1]])
    case(f'surname rule +0x784 p2 tick {tick}', '<p2>', tick=1000 + tick, p2=2, s2=0, patches=[['p:0:2', 0x784, 1, 1]])
for tag in ('<p1c>', '<pc>', '<p2c>', '<P>', '<p>', '<P1>', '<P2>'):
    for tick in range(5):
        case(f'surname {tag} tick {tick}', tag, tick=1000 + tick, p1=4, p2=4, s2=0)

# teams and competition
case('two teams', '<t1> v <t2>')
case('two teams bar', '<t1> v <t2>|<t2> v <t1>')
case('two teams then comp', '<t1> v <t2> <c>')
case('comp bar', '<c>|<c> <t>')
case('three teams', '<t1> <t2> <t1>')
case('three teams bar', '<t1> <t2> <t1>|x')
case('team sides', '<t> <t1> <t2>', s1=1, s2=0)
case('no club', '<t1> v <t2>', patches=[['team:0', 0x4a8, 4, 0]])
case('no club bar', '<t1> v <t2>|<t2>', patches=[['team:1', 0x4a8, 4, 0]])
case('no comp', '<c> x', patches=[['match', 0x18, 4, 0]])
case('no comp bar', '<c>|<c>', patches=[['match', 0x18, 4, 0]])
for s in (0, 1):
    case(f'name team {s}', '<t>', s1=s)
case('name comp', '<c>')

# the markup pass on each line (0097c730): brackets, doubled brackets,
# formatter tags, white space at both ends, never-closed brackets
for i, t in enumerate(['ab<>cd', 'ab [x] cd', 'ab [[ cd', 'ab << cd', 'ab <<p1> cd', 'ab <%x> cd', 'ab [%x] cd',
                       'ab ] cd > ef', '[a]<b>c', '<f> ab', 'ab <x>|<y> cd', '  ab  ', '\tab\t', 'ab \t\r\n ',
                       'ab\t \t', ' ', '  ', '<x>', '<x> ', ' <x>', 'ab <x', 'ab [x', 'ab cd <p2', 'x<', 'xy<p1',
                       ' <x', '  ab <y', 'ab <x>> cd', 'ab <<>> cd', 'ab <[>] cd', 'ab [<]> cd', 'ab %< cd>',
                       'a<p1>b<p2>c', '<p1><p2>', 'ab <x>%', 'ab<%', 'ab <%person#1-surname> cd',
                       'ab {upper} cd', '{upper}ab <p1>', '{UPPER}ab', '{Upper}ab <p2>', '{lower}AB <p1>', '{x}ab',
                       'ab {', '{upper}', 'a{upper}b{upper}c', '{upper}<tc> ab', '{upper}<P>|{upper}x', 'ab {{ cd',
                       'ab }', '{upper} <p1c> x', ' {upper}ab ', 'ab {upper}', '{upper}{upper}ab', '{up per}ab']):
    case(f'markup {i}', t)

# coverage (P7-T3 text_cover.py): every person tag with index bytes 0 and
# with +0x784 set; names and clubs missing on either side, on a line of its
# own, before a bar and after it
PTAGS = ['<p1>', '<P1>', '<P>', '<p>', '<p1c>', '<pc>', '<p2>', '<P2>', '<p2c>', '<PC>', '<Pc>', '<P1C>']
for tag in PTAGS:
    case(f'index 0 {tag}', f'{tag} x', p1=0, p2=0)
    case(f'index 0 bar {tag}', f'{tag}|{tag}', p1=0, p2=0)
    for tick in (1000, 1001):
        case(f'784 {tag} tick {tick}', f'{tag} y', tick=tick, p1=2, p2=2, s1=0, s2=0, patches=[['p:0:2', 0x784, 1, 1]])
        case(f'784 bar {tag} tick {tick}', f'{tag}|{tag} z', tick=tick, p1=2, p2=2, s1=0, s2=0,
             patches=[['p:0:2', 0x784, 1, 1]])
for who, kw in (('p1', dict(p1=3, s1=0, p2=4, s2=1)), ('p2', dict(p1=4, s1=1, p2=3, s2=0))):
    for t in ('<p1> <p2>', '<p1>|<p2>', '<p2>|<p1>', '<p1> <p2>|<p1> <p2>', '<p1>', '<p2>'):
        case(f'no name {who} {t}', t, patches=[['p:0:3', 0x788, 4, 0]], **kw)
for side in (0, 1):
    for t in ('<t1>', '<t2>', '<t1> v <t2>', '<t1>|<t2>', '<t2>|<t1>', '<t1> <t2>|<t1> <t2>', '<c>|<t2>'):
        case(f'no club {side} {t}', t, patches=[[f'team:{side}', 0x4a8, 4, 0]])

# numbers and ordinals
for v in (0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 20, 21, 22, 23, 24, 99, 100, 101, 102, 103, 104, 111, 112, 113,
          121, 122, 123, 1000, 1001, 1011, 1012, 1013, 1950, 2010, 2011, 1949, -1, -2, -3, -4, -11, -12, -13, -21,
          -99, -100, -101, 123456, 2147483647, -2147483648):
    case(f'numbers {v}', '<d> <D> <d1> <D1> <N>|<n>', value=v)

# lines
case('bars', '|a||b|')
case('bar start', '|x')
case('bar end', 'x|')
case('many bars', 'a|b|c|d|e|f|g')
case('one minutes last', 'ab|x 1 minutes y')
case('one minutes first', '1 minutes x|y')
case('one minutes upper', '<p1c> 1 minutes')
case('one minute', 'x 1 minute y')
case('one minutes case', 'x 1 Minutes y')
case('one minutes tag', '<d> minutes', value=1)
case('upper p1c', '<p1c> abc|def')
case('upper tc', 'abc <TC>|def <tc>')
case('upper p2c bar', 'xyz|<p2c> uvw')
case('upper non-ascii', '<pc> éßıſ a z')
case('prefix', 'a|b|c', flags=3, time=0)
for t in (0, 7, 8, 59 * 8, 60 * 8, 61 * 8 - 1, 479, 480, 481, 959, 960, 28800, 43199, -1, -8, -9, -480, -481,
          123456789, 2147483647, -2147483648):
    case(f'prefix time {t}', 'a|b', flags=2, time=t)
case('prefix tick not time', 'a|b', flags=2, tick=5, time=4800)

# text choice, variants, silent, flag byte
case('report', ['in', 'rep', 'rpl'], flags=4)
case('report empty', ['in', '', 'rpl'], flags=4)
case('replay', ['in', 'rep', 'rpl'], flags=8)
case('replay no text', ['in', 'rep', 'NO_REPLAY_TEXT'], flags=8)
case('replay no text lower', ['in', 'rep', 'no_replay_text'], flags=8)
case('replay no text longer', ['in', 'rep', 'NO_REPLAY_TEXT '], flags=8)
case('replay empty', ['in', 'rep', ''], flags=8)
case('report and replay', ['in', 'rep', 'rpl'], flags=12)
case('ingame flag 1', ['in', 'rep', 'rpl'], flags=1)
case('ingame flag 0', ['in', 'rep', 'rpl'], flags=0)
case('ingame flag 0x10', ['in', 'rep', 'rpl'], flags=0x10)
case('empty', ['', 'rep', 'rpl'])
case('silent', 'abc', silent=1)
case('silent 2', 'abc', silent=2)
case('flag byte', 'abc', flag3=1)
case('flag byte 0x80', 'abc', flag3=0x80)
for v in (-1, -32768, 1, 2, 3, 4, 100):
    case(f'variant {v}', 'v0', variant=v, texts1=['v1', '', ''], texts2=['v2', '', ''])

# colours
for s in (0, 1):
    case(f'kits side {s}', 'a <o> b|<o>|<y>|<r>|<O>', s1=s, kits='team:0')
    case(f'no kits side {s}', 'a <o> b|<o>|<y>|<r>|<Y>|<R>', s1=s)
case('kits side 2', '<o>', s1=2, kits='team:1')
case('kits side -1', '<o>', s1=-1, kits='team:1')
case('colours many lines', '<y>|<r>|<o>|<y><r>|<r><y>', kits='match')
case('cols given', 'x', kits='team:1', cols=list(range(1, 21)))
case('cols given no kits', '<y>', cols=list(range(100, 120)))

# replay text chosen by code (REPLAY text empty): events by code
for eid in (26, 27, 28, 145, 146, 147, 148, 201, 202, 203, 688, 689, 690, 692, 693, 694, 696, 697, 698, 702, 703,
            704, 708, 712, 713, 100, 175):
    case(f'replay code {eid + 8000:#x}', ['in', 'rep', ''], flags=8, event=eid)
    case(f'replay text code {eid + 8000:#x}', ['in', 'rep', 'x'], flags=8, event=eid)

# <fm> through the builder
for v in (-1, 0, 0xaca9, 0x1b1, 12345):
    case(f'fm {v}', 'f <fm> g', value=v)
    case(f'fm side 1 {v}', '<fm>', value=v, s1=1)

FORMATION_CASES = [dict(name='as is')]
for fl in (0, 1, 2, 3, 4, 0x80, 0xfc):
    FORMATION_CASES.append(dict(name=f'flags {fl:#x}', codes=[-1, 0, 0xaca9, 0x1b1],
                                patches=[[f'tac:{s}', 0x878, 1, fl] for s in (0, 1)]))
for n in (0, 10, 11, 12, -1):
    FORMATION_CASES.append(dict(name=f'list {n}', codes=[-1, 0xaca9],
                                patches=[[f'team:{s}', 0x568, 4, n] for s in (0, 1)]))
for own in (0x1b1, 0xaca9, 0, -1):
    FORMATION_CASES.append(dict(name=f'own code {own:#x}', codes=[-1],
                                patches=[[f'tac:{s}', 0xd2c, 4, own] for s in (0, 1)]))
for n in (0, 1, 5, 11):
    FORMATION_CASES.append(dict(name=f'counted players {n}', codes=[-1],
                                patches=[[f'tac:{s}', 0x878, 1, 1] for s in (0, 1)] +
                                        [[f'team:{s}', 0x528, 1, n] for s in (0, 1)]))
# player roles and position flags (counted form): 11 players each
ROLES = [1, 4, 7, 0, 2, 3, 5, 6, 8, 0xff]
FLAGS = [0, 1, 2, 4, 6, 8, 9, 0x88, 0x808, 0x80, 0x800, 0x10, 0x20, 0x30, 0x40, 0x50, 0x60, 0x110, 0x120, 0x130,
         0x210, 0x220, 0x410, 0x420, 0x430, 0x440, 0x100, 0x700, 0x8f, 0xffff, 0x31, 0x41, 0x8000, 0x60 | 0x100, 0x48]
for i in range(12):
    pats = [[f'tac:{s}', 0x878, 1, 1] for s in (0, 1)] + [[f'team:{s}', 0x528, 1, 11] for s in (0, 1)]
    for s in (0, 1):
        for k in range(11):
            j = i * 11 + k + 5 * s
            pats.append([f'p:{s}:{k}', 0x8a6, 1, ROLES[(j // len(FLAGS) + k) % 3] if i < 9 else ROLES[j % len(ROLES)]])
            pats.append([f'p:{s}:{k}', 0x882, 2, FLAGS[j % len(FLAGS)]])
    FORMATION_CASES.append(dict(name=f'roles {i}', codes=[-1], patches=pats))

# mutation (P7-T3 text_mutate.js): the list count against 11 with the
# flags byte 0 (named form unless the count is below 11), and position
# flags 0x10 with 0x700 and 0x40 but no 0x20, for each counted role
for n in (0, 10, 11, 12, -1, 0x100, 0x10a):
    FORMATION_CASES.append(dict(name=f'list {n} flags 0', codes=[-1, 0xaca9],
                                patches=[[f'team:{s}', 0x568, 4, n] for s in (0, 1)] +
                                        [[f'tac:{s}', 0x878, 1, 0] for s in (0, 1)]))
for r in (1, 4, 7):
    pats = [[f'tac:{s}', 0x878, 1, 1] for s in (0, 1)] + [[f'team:{s}', 0x528, 1, 11] for s in (0, 1)]
    for s in (0, 1):
        for k in range(11):
            pats.append([f'p:{s}:{k}', 0x8a6, 1, r])
            pats.append([f'p:{s}:{k}', 0x882, 2, (0x150, 0x450, 0x250, 0x750, 0x10, 0x40)[k % 6]])
    FORMATION_CASES.append(dict(name=f'flags 0x10 0x40 role {r}', codes=[-1], patches=pats))
# the C runtime's towupper at its bounds ('`' 'a' 'z' '{' and others)
case('upper bounds', '<p1c> `az{ @AZ[]^_~ 09')
case('upper bounds 2', 'x`y{z}a <p2c>')
case('upper latin1', '<p1c> ßàö÷øýþÿÀá')
case('upper latin1 2', 'àö÷øýþ x <p2c>')
# "{...}" groups after '>' or ']', inside the line, unclosed, back to back
for i, t in enumerate(['a{x}b <p1>', 'a>{x}b <p1>', 'a]{x}b <p1>', '<p1>{x}b', 'x {x}', '{a}{b}c <p1>', 'a{x <p1>',
                       'a}{x}b <p1>', '<p1> ]{x}', '<p1> >{x}', 'a{}b <p1>', 'a{x}', '{x} <p1>', '<p1>{x}', 'a{x}{y}b <t>',
                       '>{x}y <p2>', ']{x}y <c>', 'a {x}', 'a{x}é <p1c>']):
    case(f'braces {i}', t)
# mutation, round 2: markup next to brackets, '%' and doubled brackets;
# kit colours that differ byte by byte; names, clubs and the competition
# missing with bytes beside them set; large ticks and +8 values; variants
# at and past the count; a first or second name part missing
for i, t in enumerate(['ab><x>cd', 'a<<<x>b', 'a<<[x]b', 'a<%<x>b', 'a[%[x]b', 'a<[<x>b', '<<x>>', 'a><b>c<d']):
    case(f'markup b {i}', t)
KITS = [['team:0', 0x618 + 4 * k, 4, 0x11223344 + 0x01010101 * k] for k in range(8)] + \
       [['team:0', 0xca0 + 4 * k, 4, 0x55667788 + 0x01010101 * k] for k in range(8)]
for s1 in (0, 1):
    case(f'kits bytes s1 {s1}', '<o>a|<O>b', s1=s1, kits='team:0', patches=KITS)
    case(f'kits bytes start s1 {s1}', 'a', s1=s1, kits='team:0', patches=KITS)
case('fm upper', 'x <FM> <Fm> <fM> y', value=0xaca9)
case('fm upper 2', '<FM>', value=0x1b1)
for t, kw in (('{x}a <p1>', dict(p1=3, s1=0)), ('{x}a <p2>', dict(p2=3, s2=0)), ('{x}a <p1> <p2>', dict(p1=3, s1=0, p2=3, s2=0))):
    case(f'no name, bytes beside, {t}', t, patches=[['p:0:3', 0x788, 4, 0], ['p:0:3', 0x784, 4, 0x01010101],
                                                    ['p:0:3', 0x78c, 4, 0x01010101]], **kw)
for side in (0, 1):
    for t in ('{x}a <t1>', '{x}a <t1> <t2>', '{x}a <t2>'):
        case(f'no club, bytes beside, {side} {t}', t, patches=[[f'team:{side}', 0x4a8, 4, 0],
                                                               [f'team:{side}', 0x4a4, 4, 0x01010101],
                                                               [f'team:{side}', 0x4ac, 4, 0x01010101]])
case('comp then braces', '<c>|{x}a')
case('comp then braces 2', '<c> x|{x}a|{y}b')
for tick in (0x12345678, 0x7fffff01, 0x00ffffff, 0x01000003):
    case(f'surname big tick {tick:#x}', '<p1> <p2>', tick=tick, p1=2, p2=7)
for v8 in (0x12345678, 0x7ffffff3, 0x01000001):
    for tick in (1000, 1001, 1002):
        case(f'surname +8 {v8:#x} tick {tick}', '<p1>', tick=tick, p1=2, s1=0, patches=[['p:0:2', 8, 4, v8]])
for v in range(5, 13):
    case(f'variant {v}', 'v0', variant=v, texts1=['v1', '', ''], texts2=['v2', '', ''])
for off in (0x14, 0x18):
    for tag in ('<P>', '<p1>', '<p>'):
        case(f'name part {off:#x} missing {tag}', f'{tag} x', p1=2, s1=0, patches=[['name:0:2', off, 4, 0]])
# mutation, round 3
for n in (10, 11, 0x10a):
    FORMATION_CASES.append(dict(name=f'list {n} flags 0 codes', codes=[0, 12345, 0x1b1, 0xaca9],
                                patches=[[f'team:{s}', 0x568, 4, n] for s in (0, 1)] +
                                        [[f'tac:{s}', 0x878, 1, 0] for s in (0, 1)]))
case('braces after an unbound tag', '<p1>{x}a <t1>', p1=3, s1=0, patches=[['p:0:3', 0x788, 4, 0]])
case('braces after an unbound tag 2', '<p2>{x}a <c>', p2=3, s2=0, patches=[['p:0:3', 0x788, 4, 0]])
case('comp twice', '<c> <c>')
case('comp twice bar', '<c> <C>|<c>')
for off in (0x14, 0x18):
    for tag in ('<P>', '<p1>', '<p>', '<p2>'):
        case(f'full name, part {off:#x} missing {tag}', f'{tag} x', p1=2, s1=0, p2=2, s2=0,
             patches=[['name:0:2', off, 4, 0], ['p:0:2', 0x784, 1, 1]])
for i, t in enumerate(['\t', '\r', '\n', ' \t', '\t|x', 'x|\r']):
    case(f'white space {i}', t)
