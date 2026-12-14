#!/usr/bin/env python3
"""P7-T3: the commentary text builder 008ecb60 and the formation text
00969b70 run in Unicorn on one real match at its first loop head (the
state of text_whole.py's snap.json.gz, which the JS side loads):

  * every commentary record of the match (orig.json.gz events) with each
    report flag of FLAG_SETS (1 live bar, 2 the mm'ss prefix, 4 REPORT text,
    8 replay text, and mixes);
  * hand-made cases (CASES in groups_text.py): a text of our own written
    into one event's variant (only tags and ASCII words of ours, never game
    text), a record of our own (variant, people, sides, value, times),
    flags, the colour arrays and a kit source, and memory patches (a
    person's name object, a team's list, the tactics flags, ...), each
    applied for the case and put back;
  * 00969b70 on both tactics objects for every code of FORMATION_CODES
    under the patches of groups_text.FORMATION_CASES;
  * branch coverage of both functions: the direction of every conditional
    jump and the target of every jump-table jump seen.

The two clubs' and the competition's database records are read from the
save's game_db.dat first (text_clubs.py), so team and competition tags are
named as in the game.

  copy/venv-oracle/bin/python -I tools/match-oracle/text_cases.py --save "AC Milan" --id 2214
      [--restore auto|on|off] [--no-records] [--flags 2,4,8] [--all-events]

Run it under the Unicorn lock (withlock.sh unicorn ...). Output
(exe-derived): copy/p7t3/cases/<save>-<id>.json.gz; the JS side is
tools/match-oracle/text_cases.js.
"""
import argparse
import gzip
import json
import os
import struct
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import text_whole as TW                              # noqa: E402
import whole_js                                      # noqa: E402
import text_clubs                                    # noqa: E402
import groups_text as G                              # noqa: E402
from machine import ROOT, OracleError                # noqa: E402

OUT = os.path.join(ROOT, 'copy', 'p7t3', 'cases')
BUILDER, FORMATION = 0x008ecb60, 0x00969b70
COVER_FNS = {BUILDER: 8097, FORMATION: 1352}
STRING_CTOR = TW.STRING_CTOR
STRING_ASSIGN_C = 0x0097cef0      # STRING = const char * ('' at 0xab6849)
STRING_APPEND = 0x0097bb70        # STRING += (pointer to a STRING's buffer field)
EMPTY_C = 0x00ab6849
FILL = 0x5a5a5a5a


def setup(a):
    """The replay machine at the first loop head, both clubs' and the
    competition's database records attached. Returns (rec, mc, m, events)."""
    import replay_pkm
    import groups_p3sim2 as S2
    import events_config_oracle as EC
    from unicorn import UC_HOOK_CODE
    members = os.path.join(ROOT, 'copy', 'replay', a.save, 'members')
    pkm = os.path.join(members, f'match_{a.id}.pkm')
    restore = {'auto': 'auto', 'on': True, 'off': False}[a.restore]
    a.every, a.text_only, a.dump_at, a.dump_end, a.new = 500, True, '', False, None
    rec = TW.TextRecorder(a, members, pkm, restore)
    whole_js.oracle_lib.set_target('4.1.5')
    rec.pristine = S2.pristine_image()
    rp = rec.rp = replay_pkm.Replay(members, '4.1.5', restore_is_away=restore)
    mc = rp.mc
    mc.call(EC.LIST_CTOR, [], ecx=EC.LIST)
    _, ok, _ = EC.run(TW.cfg_units(), EC.LANG_CHINESE, mc=mc)
    if ok != 1:
        raise SystemExit('load_config failed')
    m = rp.build(pkm)
    st = {'hit': False}

    def stop(uc, addr, size, _):
        if not st['hit']:
            st['hit'] = True
            uc.emu_stop()
    hk = mc.uc.hook_add(UC_HOOK_CODE, stop, begin=whole_js.LOOP, end=whole_js.LOOP)
    try:
        rp.run(m)
    except Exception:
        pass
    mc.uc.hook_del(hk)
    if not st['hit']:
        raise SystemExit('the first loop head was not reached')
    orig = TW.whole_js_load(os.path.join(rec.out, 'orig.json.gz'))
    return rec, mc, m, orig['events']


def cover(mc):
    """(seen set) of (site, direction) for conditional jumps and (site,
    target) for jump-table jumps of COVER_FNS, filled from now on."""
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    from unicorn import UC_HOOK_CODE
    cs = Cs(CS_ARCH_X86, CS_MODE_32)
    sites, tables = {}, set()
    for a, n in COVER_FNS.items():
        for ins in cs.disasm(bytes(mc.read(a, n)), a):
            if ins.mnemonic.startswith('j') and ins.mnemonic != 'jmp' and ins.op_str.startswith('0x'):
                sites[ins.address] = (ins.address + ins.size, int(ins.op_str, 16))
            elif ins.mnemonic == 'jmp' and ins.op_str.startswith('dword ptr ['):
                tables.add(ins.address)
    seen = set()
    st = {'p': None, 't': None}

    def hook(uc, addr, size, _):
        p = st['p']
        if p is not None:
            st['p'] = None
            ft, tg = sites[p]
            seen.add((p, 1 if addr == tg else 0 if addr == ft else -1))
        t = st['t']
        if t is not None:
            st['t'] = None
            seen.add((t, addr))
        if addr in sites:
            st['p'] = addr
        elif addr in tables:
            st['t'] = addr
    for a, n in COVER_FNS.items():
        mc.uc.hook_add(UC_HOOK_CODE, hook, begin=a, end=a + n - 1)
    return sites, tables, seen


def wtext(mc, s):
    """A STRING holding s (UTF-16), made with the class's own constructor
    and append."""
    units = s.encode('utf-16-le')
    chars = mc.alloc(len(units) + 2)
    mc.write(chars, units + b'\0\0')
    buf = mc.alloc(0x10)
    mc.w16(buf + 4, len(units) // 2)
    mc.w32(buf + 8, chars)
    ref = mc.alloc(4)
    mc.w32(ref, buf)
    st = mc.alloc(0xc)
    mc.call(STRING_CTOR, [], ecx=st)
    mc.call(STRING_APPEND, [ref], ecx=st)
    return st


class Machine:
    def __init__(self, mc, m):
        import events_config_oracle as EC
        self.mc, self.m, self.EC = mc, m, EC
        self.out_strs = None

    def event(self, eid):
        mc = self.mc
        getter = mc.u32(mc.u32(self.EC.LIST) + 0x24)
        r, _ = mc.call(getter, [eid], ecx=self.EC.LIST)
        return r

    def variant(self, r, k):
        mc = self.mc
        lst = r + 8
        v, _ = mc.call(mc.u32(mc.u32(lst) + 0x24), [k], ecx=lst)
        return v

    reads = None
    reading = None
    want_reads = True

    def hook_reads(self):
        """Read check, part 1: every byte the original reads during the
        builder (not the stack), kept per build in self.reads (as runs:
        last_reads()). Reads the machine's Python C runtime models make are
        not seen."""
        from unicorn import UC_HOOK_MEM_READ
        from machine import STACK, STACK_SIZE
        self.reads = set()

        def hook(uc, access, addr, size, value, _):
            if self.reading is not None and not (STACK <= addr < STACK + STACK_SIZE):
                self.reads.update(range(addr, addr + size))
        self.mc.uc.hook_add(UC_HOOK_MEM_READ, hook)
        self.mc.uc.ctl_flush_tb()

    def last_reads(self):
        out = []
        for a in sorted(self.reads or ()):
            if out and out[-1][0] + out[-1][1] == a:
                out[-1][1] += 1
            else:
                out.append([a, 1])
        return out

    def build(self, recbytes, flags, kits=0, cols=None):
        """008ecb60 on a copy of the record; [returned, lines, [texts],
        colA, colB, flag byte, record after (hex)]."""
        mc = self.mc
        scratch = mc.alloc(0x18)
        mc.write(scratch, recbytes)
        strs = mc.alloc(0xc * 10)
        for j in range(10):
            mc.call(STRING_CTOR, [], ecx=strs + 0xc * j)
        cnt = mc.alloc(4)
        mc.w32(cnt, 0)
        colp = mc.alloc(80)
        for j in range(20):
            mc.w32(colp + 4 * j, FILL if cols is None else cols[j])
        flag = mc.alloc(4)
        mc.w32(flag, FILL)
        if self.reads is not None and self.want_reads:
            self.reads.clear()
            self.reading = (scratch, strs, cnt, colp, flag)
        try:
            eax, _ = mc.call(BUILDER, [self.m, scratch, strs, cnt, flags, colp, colp + 40, kits, flag], limit=200_000_000)
        except Exception as e:
            return {'error': f'{type(e).__name__}: {e}'[:200]}
        finally:
            self.reading = None
        n = mc.u8(cnt)
        texts = [self.EC.read_string(mc, strs + 0xc * j) for j in range(min(n, 10))]
        return [eax & 0xff, n, texts, [mc.u32(colp + 4 * j) for j in range(10)],
                [mc.u32(colp + 40 + 4 * j) for j in range(10)], mc.u8(flag), mc.read(scratch, 0x18).hex()]


def resolve(mc, m, where):
    """A patch base: 'match', 'team:S', 'club:S' (+0x4a8), 'tac:S' (+0x444),
    'p:S:K' (team list +0x4cc entry K), 'name:S:K' (that person's +0x788)."""
    parts = where.split(':')
    if parts[0] == 'match':
        return m
    team = mc.u32(m + 0x88 + 4 * int(parts[1]))
    if parts[0] == 'team':
        return team
    if parts[0] == 'club':
        return mc.u32(team + 0x4a8)
    if parts[0] == 'tac':
        return mc.u32(team + 0x444)
    p = mc.u32(team + 0x4cc + 4 * int(parts[2]))
    if parts[0] == 'p':
        return p
    if parts[0] == 'name':
        return mc.u32(p + 0x788)
    raise ValueError(where)


def apply(mc, m, patches):
    """Write the patches; returns the undo list."""
    undo = []
    for where, off, size, value in patches:
        a = resolve(mc, m, where) + off
        undo.append((a, bytes(mc.read(a, size))))
        mc.write(a, (value & ((1 << (8 * size)) - 1)).to_bytes(size, 'little'))
    return undo


def undo_all(mc, undo):
    for a, b in reversed(undo):
        mc.write(a, b)


def pick_event(M, cfg_counts):
    """The event the cases write their texts into: the first with three or
    more variants and the silent byte 0 (its texts are replaced per case)."""
    for eid, n in enumerate(cfg_counts):
        if n >= 3:
            r = M.event(eid)
            if r and not M.mc.u8(r + 1):
                return eid, r
    raise OracleError('no event to write cases into')


def unclosed_first(c):
    """0: a normal case; 1: a line with a '<' or '[' never closed after
    other text; 2: one that starts with it (the line's length goes to 0xffff,
    the steps after write past the text, and later cases are not to be
    trusted: these run last of all)."""
    import re
    k = 0
    for t in [c['texts'][0]] + [c.get(f'texts{k}', [''])[0] for k in (1, 2)]:
        for line in t.split('|'):
            if re.match(r'^ *[<\[][^>\]]*$', line):
                return 2
            if re.search(r'[<\[][^>\]]*$', line):
                k = 1
    return k


def run(a):
    t0 = time.time()
    rec, mc, m, events = setup(a)
    clubs = TW.attach_clubs(rec, m)
    comp = text_clubs.attach_competition(rec.rp, m, os.path.dirname(os.path.abspath(rec.members)))
    # the C runtime models (towupper, swprintf, ...) and the stop on any
    # other C runtime call: text_lines installs them
    TW.text_lines(mc, m, mc.alloc(0x18), 0)
    sites, tables, seen = cover(mc)
    M = Machine(mc, m)
    if a.reads:
        M.hook_reads()
        doc_reads = {'runs': {}, 'all_runs': {}, 'cases': {}}

    def B(store, key, *args):
        lst = doc_reads[store].setdefault(key, []) if a.reads else None
        # runs of records: every a.reads_every-th build only (a read hook in
        # Python is slow); null for the others
        M.want_reads = a.reads and (store == 'cases' or len(lst) % a.reads_every == 0)
        res = M.build(*args)
        if a.reads:
            lst.append(M.last_reads() if M.want_reads else None)
        return res
    doc = {'format': 'text-cases-1', 'save': a.save, 'id': a.id, 'restore': a.restore, 'match': m,
           'tick': mc.i32(m + 0xb0), 'clubs': clubs, 'competition': comp, 'runs': {}}
    if not a.no_records:
        for fl in a.flags:
            doc['runs'][str(fl)] = [B('runs', str(fl), bytes.fromhex(hx), fl) for hx in events]
    counts = [mc.i16(M.event(i) + 0x10) if M.event(i) else 0 for i in range(0x2d8)]
    # every variant of every event of the table (texts of the game, our
    # records): extra time and shoot-out texts included, which no archived
    # match reaches in the engine
    if a.all_events:
        allrec = []
        for eid in range(0x2d8):
            for k in range(max(counts[eid], 0)):
                allrec.append(G.all_events_record(eid, k))
        doc['all_events'] = [r.hex() for r in allrec]
        doc['all_runs'] = {}
        for fl in a.flags:
            doc['all_runs'][str(fl)] = [B('all_runs', str(fl), r, fl) for r in allrec]
    # 00969b70 alone
    form = []
    for fc in G.FORMATION_CASES:
        undo = apply(mc, m, fc.get('patches', []))
        for side in (0, 1):
            tac = mc.u32(mc.u32(m + 0x88 + 4 * side) + 0x444)
            for code in fc.get('codes', G.FORMATION_CODES):
                st = mc.alloc(0xc)
                mc.call(STRING_CTOR, [], ecx=st)
                if a.reads:
                    M.reads.clear()
                    M.reading = True
                try:
                    mc.call(FORMATION, [st, code & 0xffffffff], ecx=tac)
                    form.append([fc['name'], side, code, M.EC.read_string(mc, st)])
                except Exception as e:
                    form.append([fc['name'], side, code, {'error': str(e)[:120]}])
                finally:
                    M.reading = None
                if a.reads:
                    doc_reads.setdefault('formation', []).append(M.last_reads())
        undo_all(mc, undo)
    doc['formation'] = form
    # hand-made cases
    eid0, _ = pick_event(M, counts)
    doc['case_event'] = eid0
    out = []
    # a '<' or '[' never closed at the start of a line leaves the line's
    # length 0xffff in the original (00481400), and the steps after it then
    # write past the text: such cases run last, after every other case
    for c in sorted(G.CASES, key=unclosed_first):
        eid = c.get('event', eid0)
        r = M.event(eid)
        nv = counts[eid]
        try:
            keep = bytes(mc.read(r, 4))
        except Exception as e:
            # P7-T4: the event list itself is no longer readable (a case
            # that starts with a never-closed tag wrote past its text): the
            # case is recorded as an oracle error, never compared
            print(f"case {c['name']!r} (order {unclosed_first(c)}): event {eid} at {r:#x} unreadable: {e}")
            out.append({'name': c['name'], 'event': eid, 'variants': nv, 'record': G.record(eid, c).hex(),
                        'result': {'error': f'event list unreadable: {e}'[:200]}})
            continue
        vs = [M.variant(r, k) for k in range(min(nv, 3))]
        keep_v = [bytes(mc.read(v + 4, 0x24)) for v in vs]
        for k, v in enumerate(vs):
            t = c['texts'] if k == 0 else c.get(f'texts{k}', [f'variant {k}', f'variant {k} r', f'variant {k} x'])
            for j, o in enumerate((4, 0x10, 0x1c)):
                mc.write(v + o, mc.read(wtext(mc, t[j]), 0xc))
        mc.w8(r + 1, c.get('silent', 0))
        mc.w8(r + 3, c.get('flag3', 0))
        undo = apply(mc, m, c.get('patches', []))
        recb = G.record(eid, c)
        kits = resolve(mc, m, c['kits']) if c.get('kits') else 0
        res = B('cases', c['name'], recb, c.get('flags', 1), kits, c.get('cols'))
        undo_all(mc, undo)
        mc.write(r, keep)
        for v, kv in zip(vs, keep_v):
            mc.write(v + 4, kv)
        out.append({'name': c['name'], 'event': eid, 'variants': nv, 'record': recb.hex(), 'result': res})
    doc['cases'] = out
    doc['cover'] = {'sites': {f'{k:x}': list(v) for k, v in sites.items()}, 'tables': [f'{t:x}' for t in sorted(tables)],
                    'seen': sorted([f'{s:x}', d if d in (0, 1, -1) else f'{d:x}'] for s, d in seen)}
    if a.reads:
        doc['reads'] = doc_reads
    doc['seconds'] = round(time.time() - t0, 1)
    out_dir = a.out or OUT
    os.makedirs(out_dir, exist_ok=True)
    p = os.path.join(out_dir, f'{a.save}-{a.id}.json.gz')
    with gzip.open(p + '.tmp', 'wt') as f:
        json.dump(doc, f)
    os.replace(p + '.tmp', p)
    errs = sum(1 for x in out if isinstance(x['result'], dict))
    print(f"{a.save}/{a.id}: runs {[(k, len(v)) for k, v in doc['runs'].items()]} cases {len(out)} (errors {errs}) "
          f"formation {len(form)} cover {len(seen)} seconds {doc['seconds']}")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', default='AC Milan')
    ap.add_argument('--id', type=int, default=2214)
    ap.add_argument('--restore', default='auto', choices=('auto', 'on', 'off'))
    ap.add_argument('--no-records', action='store_true')
    ap.add_argument('--flags', default='1,2,4,8')
    ap.add_argument('--all-events', action='store_true', help='every variant of every event, each flag')
    ap.add_argument('--reads-every', type=int, default=10)
    ap.add_argument('--reads', action='store_true', help='read check part 1: the bytes the original reads per build '
                    '(text_readcheck.js is part 2)')
    ap.add_argument('--out', default=None, help='output folder (default copy/p7t3/cases)')
    a = ap.parse_args(argv)
    a.flags = [int(x) for x in a.flags.split(',') if x]
    run(a)


if __name__ == '__main__':
    main()
