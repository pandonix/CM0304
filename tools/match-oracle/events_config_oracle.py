#!/usr/bin/env python3
"""P7-T: the original's commentary event table, as MATCH_EVENT_HANDLER::
load_config (008ef950, 4.1.5) builds it from data/match events/events.cfg.

The loader is pure text parsing on top of the game's STRING class; only the
file layer touches the C runtime. This script runs the original 008ef950 in
Unicorn on a 4.1.5 machine (static constructors run, so the event list at
0x00eecb9c is the game's own) and stands in for the file layer only:

  * 009750a0 (FILE_STREAM open, ret 0x24): succeeds; the stream gets a
    dummy FILE (+0xc) and UTF-16 little-endian mode (+4 = 1), as after the
    byte-order mark;
  * the C runtime's fgetwc (import): the file's UTF-16 units after the
    mark, then WEOF with the FILE's end flag set, so the game's own line
    reader (009754e0, 009747d0) and end test (00974730) run unchanged;
  * 00975390 (close): nothing;
  * the folder objects that make the file's path (009800e0 from a named
    root, 0097f940 a subfolder, 0097f700 destroy): nothing, as the path
    only feeds the open above.

The game language comes from the language object at 0x00d54f6c (vtable +8);
a Python object stands in and answers --lang (default 0xf4242: the id whose
language name in the loader is CHINESE_SIMPLIFIED).

Output (exe-derived, under copy/): for every record 0..0x2d7 of the list:
bytes +0..+7, the variant count (+0x10) and total (+0x14), the two sound
names (STRINGs at +0x18 and +0x24), and per variant (0x28-byte objects from
the list at +8): weight (+0), duration (+2) and the three texts (STRINGs at
+4, +0x10, +0x1c). src/test/event-config.test.js compares the JS loader
(src/io/event-config.js) with it field by field.

  copy/venv-oracle/bin/python -I tools/match-oracle/events_config_oracle.py \\
      [--cfg copy/CM0304-MC/data/match events/events.cfg] [--lang 0xf4242] \\
      [--out copy/p7t/events-oracle.json] [--lines N] [--text FILE]

--lines N feeds only the first N lines (edge cases: a file cut inside an
event); --text FILE feeds a UTF-8 text file instead of the UTF-16 events.cfg
(hand-made cases for branches the real file never takes).
"""
import argparse
import json
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import machine                                   # noqa: E402
import machine_415                               # noqa: E402
import replay_pkm                                # noqa: E402
from unicorn import UC_HOOK_CODE                 # noqa: E402
from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_EAX, UC_X86_REG_ECX  # noqa: E402

ROOT = machine.ROOT
CFG = os.path.join(ROOT, 'copy', 'CM0304-MC', 'data', 'match events', 'events.cfg')
OUT = os.path.join(ROOT, 'copy', 'p7t', 'events-oracle.json')

LOAD_CONFIG = 0x008ef950
LANG_CHINESE = 0xf4242     # the id the loader names CHINESE_SIMPLIFIED
LIST = 0x00eecb9c            # the event list object (vtable +0x24: get(i))
LANG_OBJ = 0x00d54f6c        # pointer to the language object (vtable +8: id)
LOADED_LANG = 0x00d2ac98     # the language the table was last loaded for
OPEN, CLOSE = 0x009750a0, 0x00975390
ERROR_MSG = 0x00981390      # shows a message (cdecl: 1, STRING *text, 0); the load goes on
COUNT = 0x2d8
FOLDER_CTOR, FOLDER_SUB, FOLDER_DTOR = 0x009800e0, 0x0097f940, 0x0097f700
TRAMPOLINE = 0x00974751   # int3 padding after 00974730
LIST_CTOR = 0x008ef760    # run by the static initializer 00aa23b0 (atexit part skipped)


def replace(mc, addr, pop, fn):
    """Run fn(uc) instead of the function at addr (thiscall/stdcall, pop
    argument bytes); its return value goes to eax."""
    def hook(uc, a, size, _):
        esp = uc.reg_read(UC_X86_REG_ESP)
        ret = struct.unpack('<I', bytes(uc.mem_read(esp, 4)))[0]
        eax = fn(uc, esp)
        if eax is not None:
            uc.reg_write(UC_X86_REG_EAX, eax & 0xffffffff)
        uc.reg_write(UC_X86_REG_ESP, esp + 4 + pop)
        uc.reg_write(UC_X86_REG_EIP, ret)
    mc.uc.hook_add(UC_HOOK_CODE, hook, begin=addr, end=addr)


def read_string(mc, s):
    """A STRING object (vtable, +4 buffer: +4 length (u16), +8 UTF-16 chars)."""
    b = mc.u32(s + 4)
    if not b:
        return None
    n = mc.u16(b + 4)
    p = mc.u32(b + 8)
    if n == 0:
        return ''
    if not p:
        return None
    return mc.read(p, 2 * n).decode('utf-16-le', 'replace')


def wcstol(mc, s, end, base, *_):
    """The C runtime's wcstol (the probe machine answers 0 to C runtime
    calls it does not model; the loader's numbers need the real one):
    leading white space, a sign, then digits of the base; clamped to the
    int range; *end set when end is not null."""
    base = base & 0xffffffff
    i = s
    ch = lambda a: mc.u16(a)
    while ch(i) in (0x20, 9, 10, 11, 12, 13):
        i += 2
    neg = False
    if ch(i) in (0x2b, 0x2d):
        neg = ch(i) == 0x2d
        i += 2
    if base == 0:
        base = 10
    assert base == 10, base
    v, start = 0, i
    while 0x30 <= ch(i) <= 0x39:
        v = v * 10 + ch(i) - 0x30
        i += 2
    if i == start:
        i, v = s, 0
    v = -v if neg else v
    v = max(-0x80000000, min(0x7fffffff, v))
    if end:
        mc.w32(end, i)
    return v & 0xffffffff


def swscanf_x(mc, s, fmt, out, *_):
    """msvcr71 swscanf(s, L"%x", &v), the one use (0097a0f0, a field that
    starts "0x"): white space, a sign, an optional 0x / 0X, then hex digits
    (the value wraps at 32 bits); with no digit nothing is stored and 0 is
    returned. Any other format stops the run."""
    f = []
    while mc.u16(fmt + 2 * len(f)):
        f.append(mc.u16(fmt + 2 * len(f)))
    if f != [0x25, 0x78]:
        raise machine.OracleError('swscanf format not modelled')
    i = s
    ch = lambda a: mc.u16(a)
    while ch(i) in (0x20, 9, 10, 11, 12, 13):
        i += 2
    neg = False
    if ch(i) in (0x2b, 0x2d):
        neg = ch(i) == 0x2d
        i += 2
    v, any_ = 0, False
    if ch(i) == 0x30 and ch(i + 2) in (0x78, 0x58):
        i += 4
        any_ = True        # "0x" alone reads as 0
    while True:
        c = ch(i)
        d = c - 0x30 if 0x30 <= c <= 0x39 else c - 0x57 if 0x61 <= c <= 0x66 else c - 0x37 if 0x41 <= c <= 0x46 else -1
        if d < 0:
            break
        v = (v * 16 + d) & 0xffffffff
        any_ = True
        i += 2
    if not any_:
        return 0
    if neg:
        v = (-v) & 0xffffffff
    mc.w32(out, v)
    return 1


def machine_for():
    machine.HEAP_SIZE = max(machine.HEAP_SIZE, replay_pkm.REPLAY_HEAP)
    mc = machine_415.Machine415()
    mc.reset_data()
    machine_415.install_tables(mc)
    mc.sizes = {}
    replay_pkm.run_static_ctors(mc)
    mc.call(LIST_CTOR, [], ecx=LIST)     # the list's own constructor (static init 00aa23b0)
    return mc


def run(text, lang, loaded=-1, mc=None, lang_obj=True, open_ok=True):
    """text: the file's bytes after the BOM (UTF-16LE). mc: a 4.1.5 machine
    to load the table into (text_whole.py passes a replay's machine, after
    rebuilding the list there with LIST_CTOR); a fresh one by default.
    Called again on the same machine it loads again (the stand-ins are
    hooked once and read the newest call's state). lang_obj False: no
    language object (0x00d54f6c null); open_ok False: the open fails."""
    if mc is None:
        mc = machine_for()
    ctx = mc.__dict__.setdefault('_ec', {})
    # the language object: vtable with +8 -> lang (a tiny stub in the heap)
    code = mc.alloc(0x20)
    mc.write(code, bytes([0xb8]) + struct.pack('<I', lang & 0xffffffff) + bytes([0xc3]))   # mov eax, lang; ret
    vt = mc.alloc(0x20)
    mc.w32(vt + 8, code)
    obj = mc.alloc(0x10)
    mc.w32(obj, vt)
    mc.w32(LANG_OBJ, obj if lang_obj else 0)
    mc.w32(LOADED_LANG, loaded & 0xffffffff)
    st = {'i': 0, 'opened': 0, 'errors': [], 'stream': 0, 'open_ok': open_ok}
    units = list(struct.unpack('<%dH' % (len(text) // 2), text)) if text else []
    # line of each unit (1-based, the JS loader's numbering: CR, LF and
    # CR LF end a line), for the error lines
    line_of = []
    ln, k = 1, 0
    while k < len(units):
        c = units[k]
        line_of.append(ln)
        if c == 13 and k + 1 < len(units) and units[k + 1] == 10:
            line_of.append(ln)
            k += 1
        if c in (10, 13):
            ln += 1
        k += 1
    ctx.update(st=st, units=units, line_of=line_of, dummy=mc.alloc(0x40))
    machine.CRT['wcstol'] = wcstol
    machine.CRT['swscanf'] = swscanf_x
    if not ctx.get('hooked'):
        ctx['hooked'] = True

        def op(uc, esp):
            st = ctx['st']
            if not st['open_ok']:
                return 0
            ecx = uc.reg_read(UC_X86_REG_ECX)
            mc.w32(ecx + 0xc, ctx['dummy'])  # FILE *
            mc.w32(ecx + 4, 1)               # UTF-16, little-endian (the BOM is not fed)
            mc.w32(ecx + 0x41c, 0xffffffff)  # no character pushed back
            mc.w32(ecx + 0x434, 0)
            mc.w32(ecx + 0x414, 0)
            mc.w32(ecx + 0x418, 0)
            st['opened'] += 1
            st['stream'] = ecx
            return 1

        def fgetwc(mc_, f, *_):
            st, units = ctx['st'], ctx['units']
            if st['i'] >= len(units):
                mc.w8(f + 0xc, mc.u8(f + 0xc) | 0x10)     # _IOEOF
                return 0xffff
            u = units[st['i']]
            st['i'] += 1
            return u

        # 00981390 (the message box) is stood in for: each call is recorded
        # with the file line the reader is on and the message (exe text:
        # copy/ only).
        def error(uc, esp):
            st, line_of = ctx['st'], ctx['line_of']
            i = st['i']
            if st['stream'] and mc.u32(st['stream'] + 0x41c) != 0xffffffff:
                i -= 1                            # a character read ahead and pushed back
            line = line_of[i - 1] if 0 < i <= len(line_of) else (line_of[-1] + 1 if line_of else 1)
            st['errors'].append({'line': line, 'what': read_string(mc, mc.u32(esp + 8))})
            return 0
        machine.CRT['fgetwc'] = fgetwc
        replace(mc, OPEN, 0x24, op)
        replace(mc, CLOSE, 0, lambda uc, esp: 0)
        replace(mc, ERROR_MSG, 0, error)
        # The folder that holds the file (named root, then 'match events'):
        # only the path for the open above, which the stand-in ignores.
        replace(mc, FOLDER_CTOR, 4, lambda uc, esp: uc.reg_read(UC_X86_REG_ECX))
        replace(mc, FOLDER_SUB, 4, lambda uc, esp: uc.reg_read(UC_X86_REG_ECX))
        replace(mc, FOLDER_DTOR, 0, lambda uc, esp: 0)
        # The probe machine skips the loader at its entry (it runs in
        # MATCH::MATCH and the replays stand in for the table). Enter it past
        # that hook: a trampoline in int3 padding does its first instruction
        # (push -1) and jumps to the second.
        assert mc.read(TRAMPOLINE, 7) == b'\xcc' * 7
        mc.write(TRAMPOLINE, b'\x6a\xff\xe9' + struct.pack('<i', (LOAD_CONFIG + 2) - (TRAMPOLINE + 7)))
    eax, _ = mc.call(TRAMPOLINE, [], limit=2_000_000_000)
    return mc, eax & 0xff, st


# The loader and its helpers as separate code (start, size): branch
# coverage (--cover) records the direction of every conditional jump there.
COVER_FNS = {0x008ef950: 6218, 0x008ef780: 269, 0x008ef6d0: 111, 0x008ea0c0: 110}


def jcc_sites(mc):
    """{address: (fall-through, target)} of the conditional jumps in COVER_FNS."""
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    out = {}
    cs = Cs(CS_ARCH_X86, CS_MODE_32)
    for a, n in COVER_FNS.items():
        for ins in cs.disasm(bytes(mc.read(a, n)), a):
            if ins.mnemonic.startswith('j') and ins.mnemonic != 'jmp' and ins.op_str.startswith('0x'):
                out[ins.address] = (ins.address + ins.size, int(ins.op_str, 16))
    return out


def cover(mc):
    """Hook the jumps; returns the set of (site, taken) seen, filled while
    the loader runs."""
    sites = jcc_sites(mc)
    seen = set()
    st = {'pending': None}

    def hook(uc, addr, size, _):
        p = st['pending']
        if p is not None:
            st['pending'] = None
            ft, tg = sites[p]
            if addr == tg:
                seen.add((p, 1))
            elif addr == ft:
                seen.add((p, 0))
        if addr in sites:
            st['pending'] = addr
    for a, n in COVER_FNS.items():
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=a, end=a + n - 1)
    return sites, seen


def dump(mc):
    getter = mc.u32(mc.u32(LIST) + 0x24)
    recs = []
    for i in range(COUNT):
        r, _ = mc.call(getter, [i], ecx=LIST)
        if not r:
            recs.append(None)
            continue
        lst = r + 8
        n = mc.i16(r + 0x10)
        vget = mc.u32(mc.u32(lst) + 0x24)
        vs = []
        for k in range(max(n, 0)):
            v, _ = mc.call(vget, [k], ecx=lst)
            vs.append([mc.i16(v), mc.i16(v + 2), read_string(mc, v + 4), read_string(mc, v + 0x10),
                       read_string(mc, v + 0x1c)])
        recs.append({'bytes': list(mc.read(r, 8)), 'count': n, 'total': mc.i32(r + 0x14),
                     'sounds': [read_string(mc, r + 0x18), read_string(mc, r + 0x24)], 'variants': vs})
    return recs


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--cfg', default=CFG)
    ap.add_argument('--text', default=None)
    ap.add_argument('--raw', action='store_true', help='--text file as is (no CR LF normalising: lone CR, LF lines)')
    ap.add_argument('--lang', type=lambda s: int(s, 0), default=0xf4242)
    ap.add_argument('--loaded', type=lambda s: int(s, 0), default=-1)
    ap.add_argument('--lines', type=int, default=None)
    ap.add_argument('--out', default=OUT)
    ap.add_argument('--no-lang', action='store_true', help='no language object (0x00d54f6c null)')
    ap.add_argument('--open-fails', action='store_true', help='the file open fails')
    ap.add_argument('--then', default=None, help='then load FILE (UTF-8, CR LF) again on the same machine with --then-lang')
    ap.add_argument('--then-lang', type=lambda s: int(s, 0), default=0xf4242)
    ap.add_argument('--cover', action='store_true', help='record the direction of every conditional jump of the loader and helpers')
    a = ap.parse_args(argv)
    if a.text and a.raw:
        text = open(a.text, 'rb').read().decode('utf-8')
    elif a.text:
        text = open(a.text, encoding='utf-8').read().replace('\r\n', '\n').replace('\n', '\r\n')
    else:
        text = open(a.cfg, 'rb').read().decode('utf-16-le')
    if text.startswith('\ufeff'):
        text = text[1:]
    if a.lines is not None:
        text = ''.join(text.splitlines(keepends=True)[:a.lines])
    cov = None
    mc0 = machine_for()
    if a.cover:
        cov = cover(mc0)
    mc, ok, st = run(text.encode('utf-16-le'), a.lang, a.loaded, mc=mc0, lang_obj=not a.no_lang, open_ok=not a.open_fails)
    first = None
    if a.then:
        # the first load's outcome kept; the records dumped are the second's
        first = {'returned': ok, 'errors': st['errors']}
        t2 = open(a.then, encoding='utf-8').read().replace('\r\n', '\n').replace('\n', '\r\n')
        mc, ok, st = run(t2.encode('utf-16-le'), a.then_lang, mc.i32(LOADED_LANG), mc=mc0)
    doc = {'format': 'p7t-events-oracle-1', 'lang': None if a.no_lang else a.lang, 'open_fails': a.open_fails, 'first': first,
           'then': os.path.relpath(os.path.abspath(a.then), ROOT) if a.then else None, 'then_lang': a.then_lang if a.then else None, 'loaded': a.loaded, 'returned': ok,
           'units_read': st['i'], 'opened': st['opened'], 'loaded_lang_after': mc.i32(LOADED_LANG),
           'errors': st['errors'], 'records': dump(mc)}
    if cov is not None:
        doc['cover'] = {'sites': sorted(cov[0]), 'seen': sorted([x, t] for x, t in cov[1])}
    if a.text:
        doc['source'] = os.path.relpath(os.path.abspath(a.text), ROOT)
        doc['raw'] = bool(a.raw)
        doc['lines'] = a.lines
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    with open(a.out, 'w', encoding='utf-8') as f:
        json.dump(doc, f, ensure_ascii=False)
    n = sum(1 for r in doc['records'] if r and r['count'])
    print(f'returned {ok}, units {st["i"]}, records with variants {n}, out {a.out}')


if __name__ == '__main__':
    main()
