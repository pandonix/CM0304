#!/usr/bin/env python3
"""Static call closure of the match engine of cm0304.exe (plan M0, section 3.4).

Computes the set of functions the match engine needs, starting from the
session entry points, and writes the denominator for the port ledger:
tools/match-oracle/closure.tsv for 4.1.0, closure-4.1.5.tsv for 4.1.5.

    copy/venv-oracle/bin/python -I tools/match-oracle/closure.py [--exe 4.1.5] [--unresolved]

--exe picks the build (default 4.1.0; 4.1.5 is the port target, plan D3/M11).
Each build has its own roots, address ranges and overrides below; the 4.1.5
ones are the 4.1.0 ones moved through the 4.1.0 -> 4.1.5 pairing
(pair_415.py: machine_415's map extended by hand, layout and call-site pairs).
For 4.1.5 the ledger and the names file, both keyed by 4.1.0 addresses, are
read through the same pairing.

Inputs (all under copy/, gitignored): the Ghidra export (functions.tsv,
calls.tsv, strings.tsv), the RTTI vtable dump, and the exe image itself
(through pe.py) for a recursive-descent disassembly with capstone.

Edges followed:
  direct   calls.tsv (Ghidra call references) plus call/jmp imm found by the
           disassembly (tail jumps, calls Ghidra missed)
  table    call/jmp through a global pointer whose value is a function entry
  fnref    a function entry used as an immediate (push imm / mov x, imm),
           e.g. ctor/dtor pointers handed to eh_vector_*_iterator; SEH
           unwind funclets are ignored
  vcall    call [reg+off] or mov reg,[r+off]; call reg, where the base was
           read from an object ([obj+0]): resolved to slot off/4 of every
           engine class vtable (MATCH, MATCH_PERSON family, MATCH_TEAM,
           MATCH_BALL, the stats and incident classes, RANDOM). Those
           vtables have slots 0..3 only (dtor, pack, unpack, slot 3), so this
           over-approximates: every slot-0 call pulls in all engine dtors.
           Calls through the random logger (MATCH+0x427a8) are not resolved.
  containerN  a call through the vtable of an embedded object
           ((*(obj+off))[N]) or through a slot >= 4: assumed to be one of the
           containers the engine instantiates (T_* classes whose destructor
           lies in the engine range) and resolved to their slot N.
  import   call [IAT] or mov reg,[IAT]; call reg
Whatever stays unresolved is printed (summary always, list with
--unresolved): calls into game-world objects in the setup code and stream
read/write calls in pack/unpack.

Descent stops at functions classified crt, ui or world; they are listed
(with their depth) but their callees are not. Classes:
  engine  match engine proper (address range of the match modules, the
          tactics module the engine reads roles from, the MATCH_SESSION
          driver, RANDOM) and the few helpers outside that range that only
          operate on match state
  crt     C runtime, imports, the SI library (STRING, containers, DATA_STREAM,
          FOLDER, text formatting) and pure helpers (realloc wrappers, pow)
  ui      screens, dialogs, sound, diagnostics output
  world   game-world code the engine calls (fixtures, player/club/team
          data, game objects): the input boundary; by default every
          unnamed function below the tactics module
  unknown none of the rules applied

Output columns: address, name, bytes, class, depth (BFS distance from a
root), callers (closure functions calling it), status (from port-ledger.tsv;
blank = not in the ledger), via (edge kind by which it was first reached),
note (why it got its class, or its role). Code entries Ghidra missed (qsort
comparators) get the size the disassembly covered.
Only addresses, names and sizes are written.
"""
import bisect
import collections
import os
import re
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
EXPORT = os.path.join(ROOT, 'copy', 're', 'cm0304-4.1.0', 'export')
RTTI = os.path.join(ROOT, 'copy', 're', 'cm0304-4.1.0', 'rtti', 'rtti_vtables.tsv')
NAMES = os.path.join(ROOT, 'tools', 'ghidra', 'names', 'cm0304.exe.tsv')
LEDGER = os.path.join(HERE, 'port-ledger.tsv')
OUT = os.path.join(HERE, 'closure.tsv')

ROOTS = [
    0x005acb10,  # MATCH_SESSION::play_match_to_time
    0x008d88f0,  # match driver (called with a mode and a target time)
    0x005af600,  # MATCH_SESSION::calculate_incidents (background matches)
    0x008dee90,  # MATCH setup from a fixture (teams, players: init_from_player)
    0x008de690,  # static constructor of the position-history pool
]

# ---- 4.1.0 (retail CD): reference build ----
# Address ranges. The match modules are linked contiguously after the
# tactics module (TACTIC_ROLES ends at 008b6cd0) and before the SI library
# (thunk at 00966180, memory helpers from 00967420).
ENGINE_RANGE = (0x008b7000, 0x00967420)
SESSION_RANGE = (0x005a0000, 0x005b1000)     # MATCH_SESSION, MATCH_KEY_INCIDENT
HELPER_RANGE = (0x00401000, 0x00402000)      # string / file helpers
TACTICS_RANGE = (0x008b2000, 0x008b7000)   # TACTICS, PLAYER_TACTICS, TACTIC_ROLES
LIB_RANGE = (0x00967420, 0x009a0000)       # STRING, DATA_STREAM, FOLDER, PROCESS, RANDOM, traits
OS_UI_RANGE = (0x009a0000, 0x00a2fe00)     # widgets, OS detection, localisation
CRT_START = 0x00a2fe00                     # import thunks, CRT, then SEH funclets
UNWIND_START = 0x00a30600

RANDOM_RANGE = (0x009747a0, 0x00974af0)  # RANDOM methods and the set_seeds wrapper

# Functions outside the engine range that the closure reaches directly,
# checked one by one against the decompiled code (the "why" is the note).
OVERRIDES = {
    # MATCH_SESSION driver (roots and their session-level callees)
    0x005acb10: ('engine', 'session root'),
    0x005af600: ('engine', 'session root'),
    0x005ad840: ('engine', 'session: run match, build key incidents'),
    0x005ad0f0: ('engine', 'session: seeds error check'),
    0x005ab360: ('engine', 'session: rebuild_match (allocates MATCH)'),
    0x005a58b0: ('engine', 'MATCH_KEY_INCIDENT ctor'),
    0x005a4f50: ('engine', 'session: reset match clients'),
    0x005ab230: ('engine', 'reads MATCH+0x423f8'),
    0x005ab250: ('engine', 'wrapper on 008c96e0'),
    0x005ac100: ('ui', 'match-check diagnostics report (log file, OS info)'),
    0x005ab420: ('crt', 'command-line switch -safe_match'),
    0x00493e60: ('ui', 'progress dialog "Playing Matches"'),
    # library helpers placed low in the image (COMDAT folded)
    0x00401060: ('crt', 'realloc with out-of-memory retry'),
    0x005ddb00: ('crt', 'malloc/calloc with out-of-memory retry'),
    0x0050a8d0: ('crt', 'byte array get'),
    0x0079f6e0: ('crt', 'shared scalar deleting destructor'),
    0x007b3f10: ('crt', 'empty virtual (MATCH_BALL read/write)'),
    0x0059a760: ('crt', 'pointer array push with realloc'),
    0x00401260: ('crt', 'STRING ctor'),
    0x00401280: ('crt', 'STRING dtor'),
    0x0058b640: ('crt', 'STRING ctor'),
    0x00402850: ('crt', 'empty function'),
    0x00404950: ('crt', 'container get through vtable'),
    0x0053d810: ('crt', 'lowest set bit of a 64-bit mask'),
    0x005e1c10: ('crt', 'integer power as float'),
    0x005e1bd0: ('crt', 'integer power'),
    0x007f6fc0: ('crt', 'container clear'),
    0x004384e0: ('crt', 'container bounds check'),
    0x0043ac70: ('crt', 'container dtor'),
    0x004014c0: ('world', 'TACTICS dtor'),
    # game-world access (input boundary)
    0x005940b0: ('world', 'flag on a game object (+0x882)'),
    0x005940c0: ('world', 'flag on a game object (+0x6c8)'),
    0x006a2210: ('world', 'load tactics from the game'),
    0x007196f0: ('world', 'player data bit set'),
    0x00745c80: ('world', 'world container lookup'),
    0x00745ca0: ('world', 'world container lookup'),
    0x007aa200: ('world', 'FIXTURE field reset'),
    0x007ab0a0: ('world', 'FIXTURE ctor'),
    0x007aacd0: ('world', 'competition type table'),
}

# Notes on engine functions whose role matters for planning (class stays engine).
NOTES = {
    0x008e22c0: 'commentary text (key incidents)',
    0x008e50b0: 'commentary text files loader',
    0x008e6cd0: 'MATCH_EVENT_HANDLER ctor (commentary; owns its own RANDOM)',
    0x0095d540: 'formation names for commentary',
    0x008cb750: '.mdt table loader', 0x008cb8b0: '.mdt table loader', 0x008cba00: '.mdt table loader',
    0x008cbdd0: '.mdt table loader', 0x008cbf40: '.mdt table loader', 0x008cc0b0: '.mdt table loader',
    0x008deb20: 'writes the packed match file',
}

# ---- 4.1.5 (Chinese edition 4.1.5.51, copy/CM0304-MC/cm0304.exe): plan D3, M11 ----
# Every constant is the 4.1.0 one moved through the pairing; range bounds sit
# in the same gap between the same neighbouring functions.
EXPORT_415 = os.path.join(ROOT, 'copy', 're', 'cm0304-4.1.5-chs', 'export')
RTTI_415 = os.path.join(ROOT, 'copy', 're', 'cm0304-4.1.5-chs', 'rtti', 'rtti_vtables.tsv')
OUT_415 = os.path.join(HERE, 'closure-4.1.5.tsv')
ROOTS_415 = [
    0x005adf60,  # MATCH_SESSION::play_match_to_time      (4.1.0 005acb10)
    0x008e3100,  # match driver                            (4.1.0 008d88f0)
    0x005b0ac0,  # MATCH_SESSION::calculate_incidents      (4.1.0 005af600)
    0x008e97c0,  # MATCH setup from a fixture              (4.1.0 008dee90)
    0x008e8fb0,  # static constructor of the position-history pool (4.1.0 008de690)
]
RANGES_415 = dict(
    ENGINE_RANGE=(0x008c1240, 0x00973fd0),   # after 008c0990 (4.1.0 008b6cf0); 00973fd0 = 4.1.0 00967420
    TACTICS_RANGE=(0x008bbb70, 0x008c1240),  # 008bbb70 = 4.1.0 008b2000
    LIB_RANGE=(0x00973fd0, 0x009ae9e0),      # 009ae9e0 = 4.1.0 009a0060, first function past 009a0000
    OS_UI_RANGE=(0x009ae9e0, 0x00a3fed0),
    CRT_START=0x00a3fed0,                    # = 4.1.0 00a2fe00
    UNWIND_START=0x00a40690,                 # first Unwind@ funclet (4.1.0: 00a305b0; 00a30600 there)
    RANDOM_RANGE=(0x00982670, 0x009829a0),   # = 4.1.0 009747a0, 00974af0
    SESSION_RANGE=(0x005a1310, 0x005b2560),  # 4.1.0 005a0010 .. 005b1010
    HELPER_RANGE=(0x00401000, 0x00402020),   # 4.1.0 up to 00402040 excluded
)
OVERRIDES_415 = {  # keys moved from OVERRIDES
    # copies the linker placed inside the engine range in 4.1.5 (4.1.0 has
    # them elsewhere, where the range rules class them as below)
    0x008d6df0: ('crt', 'container method (4.1.0 copy 007b1440)'),
    0x00964700: ('crt', 'container method (4.1.0 copy 004cb9b0)'),
    0x00972ac0: ('crt', 'library thunk (4.1.0 00966180)'),
    0x00982a20: ('engine', 'RANDOM dtor (placed past the RANDOM methods in 4.1.5)'),
    # MATCH_SESSION driver (roots and their session-level callees)
    0x005adf60: ('engine', 'session root'),
    0x005b0ac0: ('engine', 'session root'),
    0x005aec90: ('engine', 'session: run match, build key incidents'),
    0x005ae540: ('engine', 'session: seeds error check'),
    0x005ac750: ('engine', 'session: rebuild_match (allocates MATCH)'),
    0x005a6c50: ('engine', 'MATCH_KEY_INCIDENT ctor'),
    0x005a6290: ('engine', 'session: reset match clients'),
    0x005ac620: ('engine', 'reads MATCH+0x423f8'),
    0x005ac640: ('engine', 'wrapper on 008d3da0 (display_minute)'),
    0x005ad4f0: ('ui', 'match-check diagnostics report (log file, OS info)'),
    0x005ac800: ('crt', 'command-line switch -safe_match'),
    0x00493d70: ('ui', 'progress dialog "Playing Matches"'),
    # library helpers placed low in the image (COMDAT folded)
    0x00401050: ('crt', 'realloc with out-of-memory retry'),
    0x005df5a0: ('crt', 'malloc/calloc with out-of-memory retry'),
    0x0050b1d0: ('crt', 'byte array get'),
    0x0079b9d0: ('crt', 'shared scalar deleting destructor'),
    0x004e55a0: ('crt', 'empty virtual (MATCH_BALL read/write)'),
    0x0052b900: ('crt', 'pointer array push with realloc'),
    0x00401270: ('crt', 'STRING ctor'),
    0x00401290: ('crt', 'STRING dtor'),
    0x0058c670: ('crt', 'STRING ctor'),
    0x0045fb70: ('crt', 'empty function'),
    0x004047b0: ('crt', 'container get through vtable'),
    0x005b78e0: ('crt', 'lowest set bit of a 64-bit mask'),
    0x005e37f0: ('crt', 'integer power as float'),
    0x005e37b0: ('crt', 'integer power'),
    0x007ffc20: ('crt', 'container clear'),
    0x004384c0: ('crt', 'container bounds check'),
    0x0043ab80: ('crt', 'container dtor'),
    0x004014b0: ('world', 'TACTICS dtor'),
    # game-world access (input boundary)
    0x005950c0: ('world', 'flag on a game object (+0x882)'),
    0x005950d0: ('world', 'flag on a game object (+0x6c8)'),
    0x006a6660: ('world', 'load tactics from the game'),
    0x0071edd0: ('world', 'player data bit set'),
    0x0074d370: ('world', 'world container lookup'),
    0x0074d390: ('world', 'world container lookup'),
    0x007b1650: ('world', 'FIXTURE field reset'),
    0x007b24f0: ('world', 'FIXTURE ctor'),
    0x007b2120: ('world', 'competition type table'),
}

NOTES_415 = {
    0x008ecb60: 'commentary text (key incidents)',
    0x008ef950: 'commentary text files loader',
    0x008f1380: 'MATCH_EVENT_HANDLER ctor (commentary; owns its own RANDOM)',
    0x00969b70: 'formation names for commentary',
    0x008d5e10: '.mdt table loader', 0x008d5f70: '.mdt table loader', 0x008d60c0: '.mdt table loader',
    0x008d6490: '.mdt table loader', 0x008d6600: '.mdt table loader', 0x008d6770: '.mdt table loader',
    0x008e9440: 'writes the packed match file',
}


def configure(version):
    """Switch the module constants to one build: '4.1.0' (default) or '4.1.5'."""
    global EXPORT, RTTI, OUT, ROOTS, OVERRIDES, NOTES, SPURIOUS, VERSION
    VERSION = version
    if version == '4.1.0':
        return
    if version != '4.1.5':
        sys.exit(f'unknown --exe {version}')
    EXPORT, RTTI, OUT, ROOTS = EXPORT_415, RTTI_415, OUT_415, ROOTS_415
    OVERRIDES, NOTES = OVERRIDES_415, NOTES_415
    sys.path.insert(0, HERE)
    import pair_415
    SPURIOUS = pair_415.SPURIOUS_415
    globals().update(RANGES_415)


SPURIOUS = set()
VERSION = '4.1.0'


def pairing_415():
    """4.1.0 -> 4.1.5 address map (pair_415: machine_415's map, extended)."""
    sys.path.insert(0, HERE)
    import pair_415
    return pair_415.address_map()


VIA_NOTES = {'vcall0': 'virtual dtor', 'vcall1': 'virtual slot 1 (pack)', 'vcall2': 'virtual slot 2 (unpack)',
             'vcall3': 'virtual slot 3'}

UI_NAME = re.compile(r'PANEL|SCREEN|WIDGET|BUTTON|DIALOG|MENU|SOUND|WINDOW|BITMAP|FONT|'
                     r'GRAPHIC|PICTURE|MATCH_CONTROLLER|MODAL|DISPLAY|BOX\b|_BOX::')
CRT_NAME = re.compile(r'^(MSVCR71|KERNEL32|USER32|GDI32|ADVAPI32|WINMM|DSOUND|WSOCK32|IMM32|'
                      r'OLE32|SHELL32|VERSION|DDRAW|DINPUT)\.DLL::|^_|^`|^Unwind@|^thunk_FUN_00967|'
                      r'^T_[A-Z_]*ARRAY|^T_[A-Z_]*TRAITS|^STRING::|^RAW_STRING::|^DATA_STREAM|'
                      r'^FILE_STREAM|^FOLDER::|^EXTERNAL')
WORLD_NAME = re.compile(r'^(ACTUAL_|PLAYER::|CLUB::|NATION::|PERSON::|STAFF|COMP::|FIXTURE|DATABASE|'
                        r'TACTICS|PLAYER_TACTICS|TEAM_TACTICS|TACTIC_ROLES|HUMAN_|MANAGER::|TEAM::)')
CONTAINER_CLASS = re.compile(r'^T_|ARRAY|_LIST\b|_LIST$|LIST::|CELL_LIST|COLUMN_LIST|PLAYER_FORM|'
                             r'MOUSE_POINTER_LIST')
# MATCH fields holding objects that are not engine classes: calls through
# them are not resolved to engine vtables. +0x427a8 is the random-number
# logger (network sync sink; see src/core/random.js).
LOGGER_FIELDS = {0x427a8}
# classes whose vtables resolve virtual calls made by engine code
ENGINE_CLASS = re.compile(r'^(MATCH|MATCH_[A-Z_]+|RANDOM)$')
ENGINE_CLASS_EXCLUDE = re.compile(r'PANEL|SCREEN|CONTROLLER|TIME_BOX|SERVER|CLIENT_LIST|SESSION_LIST|'
                                  r'SUMMARY_NEWS|EVENT_ARRAY|INCIDENT_LIST')


def h(a):
    return f'{a:08x}'


def read_tsv(path):
    with open(path, encoding='utf-8') as f:
        lines = [l for l in f.read().split('\n') if l and not l.startswith('#')]
    head = lines[0].split('\t')
    return [dict(zip(head, l.split('\t'))) for l in lines[1:]]


class Program:
    def __init__(self):
        self.funcs = {}       # addr -> (ghidra name, bytes)
        for r in read_tsv(os.path.join(EXPORT, 'functions.tsv')):
            if r['entry'].startswith('EXTERNAL') or int(r['entry'], 16) in SPURIOUS:
                continue
            self.funcs[int(r['entry'], 16)] = (r['name'], int(r['bytes'] or 0))
        self.entries = sorted(self.funcs)
        self.synthetic = set()   # code entries found by the disassembly only
        self.calls = collections.defaultdict(set)
        for r in read_tsv(os.path.join(EXPORT, 'calls.tsv')):
            if r['callee'].startswith('EXTERNAL'):
                continue
            self.calls[int(r['caller'], 16)].add(int(r['callee'], 16))
        # names file and ledger are keyed by 4.1.0 addresses: for another
        # build, move them through the pairing (unpaired entries drop out)
        move = pairing_415().get if VERSION == '4.1.5' else (lambda a: a)
        self.unpaired = []
        if VERSION == '4.1.5':
            import pair_415
            pair_415.sizes()
            for a, n in pair_415.CUT_415.items():
                self.funcs[a] = (self.funcs[a][0], n)
        self.names = {}
        for r in read_tsv(NAMES):
            ns = r.get('namespace') or ''
            a = move(int(r['address'], 16))
            if a is not None:
                self.names[a] = f"{ns}::{r['name']}" if ns else r['name']
        self.ledger = {}
        for r in read_tsv(LEDGER):
            a = move(int(r['address'], 16))
            if a is None:
                self.unpaired.append(r)
                continue
            self.ledger[a] = r
            self.names.setdefault(a, r['name'])
        self.vtables = collections.defaultdict(dict)   # class -> slot -> target
        self.owners = collections.defaultdict(set)     # target -> classes listing it
        for r in read_tsv(RTTI):
            t = int(r['target'], 16)
            self.owners[t].add(r['class'])
            if r['offset'] == '0':
                self.vtables[r['class']][int(r['slot'])] = t

    def name(self, a):
        g = self.funcs.get(a, ('', 0))[0]
        if a in self.names:
            return self.names[a]
        return '' if g.startswith('FUN_') else g

    def end_of(self, a):
        i = bisect.bisect_left(self.entries, a)
        nxt = self.entries[i + 1] if i + 1 < len(self.entries) else a + 0x1000
        return min(nxt, a + max(self.funcs[a][1], 1) + 0x4000)


def classify(p, a):
    if a in OVERRIDES:
        return OVERRIDES[a]
    n = p.name(a) or p.funcs.get(a, ('', 0))[0]
    owners = p.owners.get(a, ())
    if a >= CRT_START or a < 0x00400000 or p.funcs.get(a, ('', 0))[0].count('.dll::'):
        return 'crt', 'CRT / import'
    if RANDOM_RANGE[0] <= a < RANDOM_RANGE[1]:
        return 'engine', 'RANDOM'
    if CRT_NAME.search(n):
        return 'crt', 'library'
    if UI_NAME.search(n):
        return 'ui', 'by name'
    if ENGINE_RANGE[0] <= a < ENGINE_RANGE[1]:
        return 'engine', ''
    if SESSION_RANGE[0] <= a < SESSION_RANGE[1] and n.startswith('MATCH_'):
        return 'engine', 'session / incidents'
    if owners and all(CONTAINER_CLASS.search(c) for c in owners):
        return 'crt', 'container method'
    if HELPER_RANGE[0] <= a < HELPER_RANGE[1]:
        return 'crt', 'string / file helper'
    if TACTICS_RANGE[0] <= a < TACTICS_RANGE[1]:
        return 'engine', 'tactics module'
    if LIB_RANGE[0] <= a < LIB_RANGE[1]:
        return 'crt', 'SI library'
    if OS_UI_RANGE[0] <= a < OS_UI_RANGE[1]:
        return 'ui', 'OS / UI library'
    if WORLD_NAME.search(n):
        return 'world', 'by name'
    if 0x00400000 <= a < TACTICS_RANGE[0]:
        return 'world', 'game code'
    return 'unknown', ''


class Disasm:
    """Recursive descent over one function; finds calls the export lacks."""

    def __init__(self, p):
        from capstone import Cs, CS_ARCH_X86, CS_MODE_32
        sys.path.insert(0, HERE)
        from pe import PE
        if VERSION == '4.1.5':
            from machine_415 import EXE_415 as EXE
        else:
            from machine import EXE
        self.pe = PE(EXE)
        self.img = self.pe.image()
        self.base = self.pe.image_base
        self.iat = {va: f'{dll}::{fn}' for dll, fn, va in self.pe.imports()}
        self.cs = Cs(CS_ARCH_X86, CS_MODE_32)
        self.cs.detail = True
        self.p = p

    def dword(self, va):
        off = va - self.base
        if 0 <= off <= len(self.img) - 4:
            return struct.unpack_from('<I', self.img, off)[0]
        return None

    def scan(self, entry):
        """Return (edges, indirect) for the function at entry.

        edges: list of (target, via); indirect: list of (site, kind, slot)
        kind: vcall (through the vtable of an object), logger (through the
        vtable of the random logger), ptrcall (through a pointer that is not
        known to be a vtable: embedded containers, stream objects), reg
        (register of unknown origin), gptr (global pointer that is not a
        function). slot is the byte offset / 4.
        Also sets self.codeptrs (code entries Ghidra missed) and self.extent."""
        from capstone.x86 import (X86_OP_IMM, X86_OP_MEM, X86_OP_REG, X86_REG_INVALID,
                                  X86_REG_EAX, X86_REG_ECX, X86_REG_EDX)
        lo, hi = entry, self.p.end_of(entry)
        seen, work = set(), [entry]
        edges, indirect = [], []
        self.codeptrs = []
        while work:
            pc = work.pop()
            # reg -> ('vt', origin) | ('load', base, disp, from_vt, origin) | ('imm', v) | ('import', va)
            regsrc = {}
            while lo <= pc < hi and pc not in seen:
                code = bytes(self.img[pc - self.base: pc - self.base + 16])
                ins = next(self.cs.disasm(code, pc, 1), None)
                if ins is None:
                    break
                seen.add(pc)
                m, ops = ins.mnemonic, ins.operands
                nxt = pc + ins.size
                if m in ('call', 'jmp') and ops:
                    op = ops[0]
                    if op.type == X86_OP_IMM:
                        t = op.imm
                        if m == 'jmp' and lo <= t < hi:
                            pc = t
                            continue
                        if t in self.p.funcs:
                            edges.append((t, 'direct'))
                        elif m == 'call' and 0x00401000 <= t < CRT_START and t % 16 == 0:
                            # a call target Ghidra did not make a function
                            # (callers it sized to 1 byte, e.g. MATCH::unpack)
                            self.codeptrs.append(t)
                            edges.append((t, 'direct'))
                        if m == 'jmp':
                            break
                    elif op.type == X86_OP_MEM:
                        mem = op.mem
                        if mem.base == X86_REG_INVALID and mem.index == X86_REG_INVALID:
                            if mem.disp in self.iat:
                                edges.append((mem.disp, 'import'))
                            else:
                                v = self.dword(mem.disp)
                                if v in self.p.funcs:
                                    edges.append((v, 'table'))
                                else:
                                    indirect.append((pc, 'gptr', None))
                        elif m == 'jmp' and mem.base == X86_REG_INVALID and mem.scale == 4:
                            for i in range(512):         # switch table
                                v = self.dword(mem.disp + 4 * i)
                                if v is None or not (lo <= v < hi):
                                    break
                                work.append(v)
                            break
                        elif mem.index == X86_REG_INVALID:
                            src = regsrc.get(mem.base)
                            vt = src is not None and src[0] == 'vt'
                            kind = 'vcall' if vt else 'ptrcall'
                            if vt and src[1] in LOGGER_FIELDS:
                                kind = 'logger'
                            indirect.append((pc, kind, mem.disp // 4))
                        else:
                            indirect.append((pc, 'ptrcall', None))
                        if m == 'jmp':
                            break
                    elif op.type == X86_OP_REG:
                        src = regsrc.get(op.reg)
                        if src and src[0] == 'imm' and src[1] in self.p.funcs:
                            edges.append((src[1], 'direct'))
                        elif src and src[0] == 'import':
                            edges.append((src[1], 'import'))
                        elif src and src[0] == 'load' and src[3]:
                            indirect.append((pc, 'logger' if src[4] in LOGGER_FIELDS else 'vcall',
                                             src[2] // 4))
                        elif src and src[0] == 'load':
                            indirect.append((pc, 'ptrcall', src[2] // 4))
                        else:
                            indirect.append((pc, 'reg', None))
                        if m == 'jmp':
                            break
                    if m == 'call':
                        for r in (X86_REG_EAX, X86_REG_ECX, X86_REG_EDX):
                            regsrc.pop(r, None)
                    pc = nxt
                    continue
                if m in ('ret', 'retn', 'int3', 'hlt'):
                    break
                if m.startswith('j') or m.startswith('loop'):
                    if ops and ops[0].type == X86_OP_IMM and lo <= ops[0].imm < hi:
                        work.append(ops[0].imm)
                    pc = nxt
                    continue
                # function pointers taken as immediates
                for op in ops:
                    if op.type == X86_OP_IMM and op.imm in self.p.funcs and op.imm < UNWIND_START \
                            and op.imm != entry:
                        if not (m == 'push' and self._seh_push(pc)):
                            edges.append((op.imm, 'fnref'))
                    elif m == 'push' and op.type == X86_OP_IMM and 0x00401000 <= op.imm < CRT_START \
                            and op.imm not in self.p.funcs and not (lo <= op.imm < hi) \
                            and self._looks_like_entry(op.imm) and not self._seh_push(pc):
                        # code Ghidra did not make a function (qsort comparators)
                        self.codeptrs.append(op.imm)
                        edges.append((op.imm, 'fnref'))
                # track register sources for call reg / call [reg+off]
                if m == 'mov' and len(ops) == 2 and ops[0].type == X86_OP_REG:
                    d, s = ops[0].reg, ops[1]
                    if s.type == X86_OP_MEM and s.mem.index == X86_REG_INVALID \
                            and s.mem.base != X86_REG_INVALID:
                        # [obj] (displacement 0) is taken as a vtable fetch;
                        # [vtable+off] as a method pointer
                        prev = regsrc.get(s.mem.base)
                        if s.mem.disp == 0 and not (prev and prev[0] == 'vt'):
                            # remember where the object pointer came from
                            regsrc[d] = ('vt', prev[2] if prev and prev[0] == 'load' else None)
                        elif prev and prev[0] == 'vt':
                            regsrc[d] = ('load', s.mem.base, s.mem.disp, True, prev[1])
                        else:
                            regsrc[d] = ('load', s.mem.base, s.mem.disp, False, None)
                    elif s.type == X86_OP_MEM and s.mem.base == X86_REG_INVALID \
                            and s.mem.index == X86_REG_INVALID:
                        if s.mem.disp in self.iat:
                            regsrc[d] = ('import', s.mem.disp)
                        elif self.dword(s.mem.disp) in self.p.funcs:
                            regsrc[d] = ('imm', self.dword(s.mem.disp))
                        else:
                            regsrc[d] = ('load', None, s.mem.disp, False, None)
                    elif s.type == X86_OP_IMM:
                        regsrc[d] = ('imm', s.imm)
                    elif s.type == X86_OP_REG and s.reg in regsrc:
                        regsrc[d] = regsrc[s.reg]
                    else:
                        regsrc.pop(d, None)
                else:
                    try:
                        _, written = ins.regs_access()
                    except Exception:
                        written = []
                    for r in written:
                        regsrc.pop(r, None)
                pc = nxt
        self.extent = entry          # end of the last instruction reached
        if seen:
            last = max(seen)
            ins = next(self.cs.disasm(bytes(self.img[last - self.base:last - self.base + 16]), last, 1), None)
            self.extent = last + (ins.size if ins else 1)
        return edges, indirect

    def _looks_like_entry(self, va):
        prev = self.img[va - self.base - 1]
        return va % 16 == 0 and prev in (0xcc, 0xc3, 0x90)

    def _seh_push(self, pc):
        # push handler; mov eax, fs:[0] -- the SEH frame setup
        code = bytes(self.img[pc - self.base: pc - self.base + 24])
        for i, ins in enumerate(self.cs.disasm(code, pc)):
            if i > 3:
                break
            if 'fs:' in ins.op_str:
                return True
        return False


_BACK = None


_CALLS_410 = None


def borrowed_calls(a):
    """For code the 4.1.5 export lacks (no call references): the Ghidra
    call references of its 4.1.0 partner, moved to 4.1.5. Ghidra lists
    references the disassembly cannot see (calls through objects it typed)."""
    global _CALLS_410, _BACK
    import pair_415
    if _CALLS_410 is None:
        _CALLS_410 = collections.defaultdict(set)
        for r in read_tsv(os.path.join(ROOT, 'copy', 're', 'cm0304-4.1.0', 'export', 'calls.tsv')):
            if 'EXTERNAL' not in r['callee']:
                _CALLS_410[int(r['caller'], 16)].add(int(r['callee'], 16))
    if _BACK is None:
        compare_410(None, None, None)
    amap = pair_415.address_map()
    old = _BACK.get(a)
    return sorted(amap[t] for t in _CALLS_410.get(old, ()) if t in amap)


def compare_410(p, dis, a):
    """(4.1.0 partner, same | changed | new) for a 4.1.5 function."""
    global _BACK
    import pair_415
    if _BACK is None:
        _BACK = {y: x for x, y in pair_415.address_map().items()}
        _BACK.update({b: x for x, (b, _) in pair_415.function_pairs().items()})
    if a is None:
        return None
    old = _BACK.get(a)
    if old is None:
        return ('', 'new')
    if a in dis.iat:
        return (h(old), '')
    n = None
    if a in p.synthetic or a not in pair_415.sizes()[1] or old not in pair_415.sizes()[0]:
        n = p.funcs[a][1]
    return (h(old), 'same' if pair_415.same_code(old, a, n) else 'changed')


def main(argv):
    show_unresolved = '--unresolved' in argv
    if '--exe' in argv:
        configure(argv[argv.index('--exe') + 1])
    p = Program()
    try:
        dis = Disasm(p)
    except ImportError as e:
        sys.exit(f'capstone or unicorn missing ({e}); run with copy/venv-oracle/bin/python -I')

    # vtable slot -> candidate targets among engine classes, and among the
    # containers instantiated by the engine (destructor in the engine range)
    slots = collections.defaultdict(set)
    cslots = collections.defaultdict(set)
    for cls, vt in p.vtables.items():
        if ENGINE_CLASS.match(cls) and not ENGINE_CLASS_EXCLUDE.search(cls):
            for s, t in vt.items():
                slots[s].add(t)
        elif cls.startswith('T_') and ENGINE_RANGE[0] <= vt.get(0, 0) < ENGINE_RANGE[1]:
            for s, t in vt.items():
                cslots[s].add(t)
    for a, n in dis.iat.items():
        p.funcs[a] = (n, 0)

    depth, via, cls, note = {}, {}, {}, {}
    callers = collections.defaultdict(set)
    unresolved = []          # (caller, site, kind, slot)
    resolved = []
    queue = collections.deque()
    for r in ROOTS:
        depth[r], via[r] = 0, 'root'
        queue.append(r)
    while queue:
        a = queue.popleft()
        cls[a], note[a] = classify(p, a)
        if cls[a] != 'engine' and a not in ROOTS:
            continue
        edges = [(t, 'direct') for t in sorted(p.calls.get(a, ()))]
        if VERSION == '4.1.5' and a in p.synthetic:
            edges += [(t, 'direct') for t in borrowed_calls(a)]
        e2, ind = dis.scan(a)
        for t in dis.codeptrs:
            if t not in p.funcs:
                i = bisect.bisect(p.entries, t)
                nxt = p.entries[i] if i < len(p.entries) else t + 16
                p.funcs[t] = ('', nxt - t)
                p.synthetic.add(t)
                bisect.insort(p.entries, t)
        edges += e2
        for site, kind, slot in ind:
            if kind == 'vcall' and slot in slots:
                edges += [(t, f'vcall{slot}') for t in sorted(slots[slot])]
                resolved.append((a, site, kind, slot))
            elif slot is not None and slot in cslots and (kind == 'ptrcall' or (kind == 'vcall' and slot >= 4)):
                edges += [(t, f'container{slot}') for t in sorted(cslots[slot])]
                unresolved.append((a, site, 'assumed-container', slot))
            else:
                unresolved.append((a, site, kind, slot))
        for t, how in edges:
            if t not in p.funcs or (t >= UNWIND_START and t not in dis.iat):
                continue
            callers[t].add(a)
            if t not in depth:
                depth[t], via[t] = depth[a] + 1, how
                queue.append(t)

    for t in p.synthetic:        # size of code Ghidra missed: what the descent covered
        dis.scan(t)
        p.funcs[t] = ('', dis.extent - t)
    rows = []
    for a in sorted(depth):
        if a not in cls:
            cls[a], note[a] = classify(p, a)
        if not note[a]:
            note[a] = NOTES.get(a) or VIA_NOTES.get(via[a], '')
        led = p.ledger.get(a)
        rows.append((h(a), p.name(a), p.funcs[a][1], cls[a], depth[a], len(callers[a]),
                     led['status'] if led else '', via[a], note[a]))
    extra = ''
    if VERSION == '4.1.5':
        rows = [r + compare_410(p, dis, int(r[0], 16)) for r in rows]
        extra = '\ta410\tvs410'
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write(f'# Static call closure of the match engine, cm0304.exe {VERSION}. Generated by\n'
                '# tools/match-oracle/closure.py; do not edit by hand. Addresses, names and sizes only.\n'
                '# class: engine | crt | ui | world | unknown. Descent stops at crt, ui and world.\n'
                '# status: from port-ledger.tsv (blank = not in the ledger yet).\n')
        if extra:
            f.write('# status is what the ledger records, checked against 4.1.0 (ledger column exe).\n'
                    '# a410: the 4.1.0 partner. vs410: same (identical instructions, image addresses\n'
                    '# masked) | changed | new (no 4.1.0 partner).\n')
        f.write('address\tname\tbytes\tclass\tdepth\tcallers\tstatus\tvia\tnote' + extra + '\n')
        for r in rows:
            f.write('\t'.join(str(x) for x in r) + '\n')

    if extra:
        eng = [r for r in rows if r[3] == 'engine']
        c = collections.Counter(r[10] for r in eng)
        print('engine vs 4.1.0: ' + ', '.join(f'{k} {c[k]}' for k in ('same', 'changed', 'new')))
        led = [r for r in eng if r[6]]
        c = collections.Counter(r[10] for r in led)
        print('ledger entries in the engine closure vs 4.1.0: '
              + ', '.join(f'{k} {c[k]}' for k in ('same', 'changed', 'new')))
        for r in led:
            if r[10] != 'same':
                print(f'  {r[10]:8} {r[0]} (4.1.0 {r[9] or "-"}) {r[1]}')

    # totals
    tot = collections.defaultdict(lambda: [0, 0])
    for r in rows:
        tot[r[3]][0] += 1
        tot[r[3]][1] += r[2]
    print(f'closure: {len(rows)} functions, {sum(r[2] for r in rows)} bytes -> {os.path.relpath(OUT, ROOT)}')
    for k in ('engine', 'crt', 'ui', 'world', 'unknown'):
        print(f'  {k:8} {tot[k][0]:5} functions {tot[k][1]:8} bytes')
    eng = [r for r in rows if r[3] == 'engine']
    done = [r for r in eng if r[6] in ('ported', 'fn-verified', 'subsystem-verified')]
    print(f'engine ported/verified: {len(done)} functions {sum(r[2] for r in done)} bytes; '
          f'remaining {len(eng) - len(done)} functions {sum(r[2] for r in eng) - sum(r[2] for r in done)} bytes')
    other = [r for r in rows if r[3] != 'engine' and r[6] in ('ported', 'fn-verified', 'subsystem-verified')]
    if other:
        print(f'ported outside engine class: {len(other)} functions ({", ".join(r[0] for r in other)})')
    missing = [a for a in p.ledger if a not in depth]
    if missing:
        print('ledger entries not in the closure: ' + ', '.join(h(a) for a in missing))
    if p.unpaired:
        print(f'ledger entries without a {VERSION} partner: '
              + ', '.join(f"{r['address']} {r['name']}" for r in p.unpaired))
    vc = collections.Counter(r[7] for r in rows)
    print('reached via: ' + ', '.join(f'{k} {v}' for k, v in sorted(vc.items())))
    kinds = collections.Counter(u[2] for u in unresolved)
    print(f'unresolved indirect calls: {len(unresolved)} in {len(set(u[0] for u in unresolved))} engine functions; '
          + ', '.join(f'{k} {v}' for k, v in sorted(kinds.items())))
    byslot = collections.Counter((u[2], u[3]) for u in unresolved)
    print('  by kind/slot: ' + ', '.join(f'{k}/{"-" if s is None else hex(s * 4)} {v}'
                                          for (k, s), v in byslot.most_common(15)))
    print(f'resolved through engine vtables: {len(resolved)} call sites in '
          f'{len(set(r[0] for r in resolved))} functions')
    if show_unresolved:
        for c, site, kind, slot in resolved:
            print(f'{h(c)}\t{p.name(c)}\t{h(site)}\tresolved-{kind}\t{hex(slot * 4)}')
        for c, site, kind, slot in unresolved:
            print(f'{h(c)}\t{p.name(c)}\t{h(site)}\t{kind}\t{"" if slot is None else hex(slot * 4)}')


if __name__ == '__main__':
    main(sys.argv[1:])
