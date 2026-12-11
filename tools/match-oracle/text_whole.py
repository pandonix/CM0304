#!/usr/bin/env python3
"""P7-T: a whole real match in Unicorn with the game's own commentary table.

whole_js.py replays an archive with replay_pkm's one-variant stand-in for
the match-event table, so its commentary records all carry variant 0 and
no event has a sound. This run is whole_js.py's (same snapshot, loop-head
rows, whole-memory fingerprints, packs) with one change before the MATCH
is built: the event list at 0x00eecb9c is rebuilt with its own constructor
and filled by the original MATCH_EVENT_HANDLER::load_config (008ef950) from
data/match events/events.cfg for the Chinese language
(events_config_oracle.py: only the file layer is stood in for). So the
original engine draws its variants and queues its sounds exactly as the
game does. orig.json.gz also gets `events`: every commentary record of the
handler (MATCH+0x5eec, count +0x3a980) at full time, 24 bytes each as hex,
and `commentary_random`: the handler's RANDOM state. (No post-match step:
the text check needs the match only.)

  copy/venv-oracle/bin/python -I tools/match-oracle/text_whole.py --save 222 --id 1051 \\
      [--restore auto|on|off] [--every 500] | --new N
  node tools/match-oracle/text_whole.js copy/wholejs-text/222-1051-auto

Output (exe-derived) in copy/wholejs-text/<save>-<id>-<restore>/. Takes the
Unicorn lock itself (copy/locks/unicorn) for the run and frees it after.
"""
import argparse
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import whole_js                                     # noqa: E402
import events_config_oracle as EC                   # noqa: E402
from machine import ROOT                            # noqa: E402

OUT = os.path.join(ROOT, 'copy', 'wholejs-text')
LOCK = os.path.join(ROOT, 'copy', 'locks', 'unicorn')
HANDLER, COUNT, RND = 0x5eec, 0x3a980, 0x3b4e8


class TextRecorder(whole_js.Recorder):
    """whole_js.Recorder with its output under copy/wholejs-text/ and the
    archive given as (members dir, .pkm) so P6-N1's new matches run too."""

    def __init__(self, a, members, pkm, restore):
        super().__init__(a)
        self.out = os.path.join(OUT, f'{a.save}-{a.id}-{a.restore}')
        os.makedirs(self.out, exist_ok=True)
        self.members, self.pkm, self.restore_mode = members, pkm, restore

    def run(self):
        import replay_pkm
        import groups_p3sim2 as S2
        from unicorn import UC_HOOK_CODE
        a = self.a
        whole_js.oracle_lib.set_target('4.1.5')
        self.pristine = S2.pristine_image()
        self.t_start = time.time()
        self.rp = rp = replay_pkm.Replay(self.members, '4.1.5', restore_is_away=self.restore_mode)
        self.mc = mc = rp.mc
        # the game's own table: the list rebuilt, then the original loader
        mc.call(EC.LIST_CTOR, [], ecx=EC.LIST)
        _, ok, _ = EC.run(cfg_units(), EC.LANG_CHINESE, mc=mc)
        if ok != 1:
            raise SystemExit('load_config failed')
        self.m = m = rp.build(self.pkm)
        if a.text_only:
            return self.text_only(mc, m)
        mc.uc.hook_add(UC_HOOK_CODE, self.head, begin=whole_js.LOOP, end=whole_js.LOOP)
        eax = rp.run(m)
        t_play = time.time() - self.t_start
        res = rp.result(m)
        end = {'row': [mc.i32(m + 0xb0), mc.i32(m + 0xac), mc.u32(m + 0x6c8),
                       mc.u8(mc.u32(m + 0x88) + 0x4ac), mc.u8(mc.u32(m + 0x8c) + 0x4ac), mc.brk,
                       whole_js.objects_crc(mc, m)],
               'full': self.full_fp(mc, m), 'eax': eax}
        h = m + HANDLER
        n = mc.i16(h + COUNT)
        events = [mc.read(h + 0x18 * k, 0x18).hex() for k in range(n)]
        pack_ft = rp.stats_record(m)
        # P7-T2: the original's text builder on every record, at full time
        # (names and teams do not change during a match; <fm> may)
        try:
            self.clubs = attach_clubs(self, m)
            text = text_lines(mc, m, h, n)
            text['names'] = builder_names(mc, m)
        except Exception as e:                       # never lose the run for it
            text = {'error': f'{type(e).__name__}: {e}'[:300]}
        doc = {'format': 'wholejs-text-orig-1', 'save': a.save, 'id': a.id, 'restore': a.restore, 'match': m,
               'every': a.every, 'result': res, 'end': end,
               'fields': ['tick', 'clock', 'flags', 'home', 'away', 'brk', 'objects_crc'],
               'ticks': self.rows, 'full': self.full,
               'events': events, 'commentary_random': mc.read(h + RND, 0x9d4).hex(),
               'pack_full_time': pack_ft.hex(), 'text': text,
               'seconds': {'total': round(time.time() - self.t_start, 1), 'to_snapshot': self.snap_seconds,
                           'build_and_play': round(t_play, 1), 'fingerprints': round(self.t_fp, 1)}}
        whole_js.dump_json(os.path.join(self.out, 'orig.json.gz'), doc)
        return doc


TEXT_BUILDER = 0x008ecb60     # cdecl (match, record, STRING out[10], char *lines, flags, colA[10], colB[10], kits, bool *)
STRING_CTOR = 0x00411db0


def crt_towupper(mc, c, *_):
    """msvcr71 towupper in the "C" locale (the game sets none): a-z only."""
    c &= 0xffff
    return c - 0x20 if 0x61 <= c <= 0x7a else c


def crt_swprintf(mc, buf, fmt, *va):
    """msvcr71 swprintf(buf, fmt, ...) (no count), "C" locale: flags - + 0
    space, a width, a precision, the h / l / w size letters and the
    conversions d i u x X s S c %; anything else stops the run, so an
    unmodelled format is never silently wrong."""
    f = _wstr(mc, fmt)
    out, i, k = [], 0, 0
    args = list(va)
    while i < len(f):
        c = f[i]
        if c != 0x25:
            out.append(c); i += 1; continue
        i += 1
        flags = ''
        while i < len(f) and chr(f[i]) in '-+0 #':
            flags += chr(f[i]); i += 1
        width = ''
        while i < len(f) and 0x30 <= f[i] <= 0x39:
            width += chr(f[i]); i += 1
        prec = None
        if i < len(f) and f[i] == 0x2e:
            i += 1; prec = ''
            while i < len(f) and 0x30 <= f[i] <= 0x39:
                prec += chr(f[i]); i += 1
            prec = int(prec or '0')
        size = ''
        while i < len(f) and chr(f[i]) in 'hlw':
            size += chr(f[i]); i += 1
        conv = chr(f[i]); i += 1
        if conv == '%':
            out.append(0x25); continue
        v = args[k]; k += 1
        if conv in 'di':
            if size == 'h':
                v &= 0xffff; v = v - 0x10000 if v & 0x8000 else v
            else:
                v = v - (1 << 32) if v & 0x80000000 else v
            t = str(abs(v))
            if prec is not None: t = t.rjust(prec, '0')
            sign = '-' if v < 0 else '+' if '+' in flags else ' ' if ' ' in flags else ''
            t = sign + t
        elif conv in 'uxX':
            if size == 'h': v &= 0xffff
            t = str(v) if conv == 'u' else format(v, conv)
            if prec is not None: t = t.rjust(prec, '0')
        elif conv in 'sS':
            narrow = (conv == 's' and size == 'h') or (conv == 'S' and size not in ('l', 'w'))
            if not v:
                t = '(null)'
            elif narrow:
                bs = []
                while mc.u8(v + len(bs)):
                    bs.append(mc.u8(v + len(bs)))
                t = bytes(bs).decode('latin-1')
            else:
                t = ''.join(chr(u) for u in _wstr(mc, v))
            if prec is not None: t = t[:prec]
        elif conv in 'cC':
            t = chr(v & (0xff if (conv == 'c' and size == 'h') or (conv == 'C' and size not in ('l', 'w')) else 0xffff))
        else:
            raise machine_error('swprintf format ' + ''.join(chr(u) for u in f))
        if width and len(t) < int(width):
            if '-' in flags: t = t.ljust(int(width))
            elif '0' in flags and conv not in 'sScC' and prec is None:
                sg = t[0] if t[:1] in '+- ' and t else ''
                t = sg + t[len(sg):].rjust(int(width) - len(sg), '0')
            else: t = t.rjust(int(width))
        out.extend(ord(ch) for ch in t)
    for j, u in enumerate(out + [0]):
        mc.w16(buf + 2 * j, u)
    return len(out)


def crt_strstr(mc, a, b, *_):
    def cs(x):
        o = []
        while mc.u8(x + len(o)):
            o.append(mc.u8(x + len(o)))
        return bytes(o)
    i = cs(a).find(cs(b))
    return 0 if i < 0 else a + i


def _unmodelled(name):
    def f(mc, *_):
        raise machine_error(f'C runtime {name} not modelled for the text run')
    return f


def _wstr(mc, a):
    out = []
    while mc.u16(a + 2 * len(out)):
        out.append(mc.u16(a + 2 * len(out)))
    return out


def machine_error(msg):
    import machine
    return machine.OracleError(msg)


def text_lines(mc, m, h, n, flags=1, limit=None):
    """008ecb60 on a copy of each commentary record (flags 1: the live
    bar's INGAME text; no kit source, so the colour arrays get only the
    tag colours). Per record: [returned, lines, [text...], colA, colB,
    bool] (exe-derived: copy/ only)."""
    import wholematch_probe as wp
    # The probe machine answers 0 to the C runtime calls it does not model;
    # the formatter's two (towupper, swprintf) must work: modelled here
    # after the match (the match itself never calls them).
    import machine
    machine.CRT['towupper'] = crt_towupper
    machine.CRT['swprintf'] = crt_swprintf
    machine.CRT['wcslen'] = lambda mc_, a, *_: len(_wstr(mc_, a))
    machine.CRT['isdigit'] = lambda mc_, c, *_: 4 if 0x30 <= (c & 0xffffffff) <= 0x39 else 0
    machine.CRT['strstr'] = crt_strstr
    # any other C runtime call from here on stops the run (the probe
    # machine's silent 0 would make wrong text)
    zero = {k for k, v in machine.CRT.items() if getattr(getattr(v, '__code__', None), 'co_filename', '').endswith('wholematch_probe.py')}
    modelled = set(machine.CRT) - zero
    for full in mc.imports.values():
        dll, _, name = full.partition('!')
        if dll.upper().startswith('MSVCR') and name not in modelled:
            machine.CRT[name] = _unmodelled(name)
    before = dict(wp.CALLED)
    out, errors = [], 0
    scratch = mc.alloc(0x18)
    cnt = mc.alloc(4)
    cols = mc.alloc(4 * 20)
    flag = mc.alloc(4)
    for k in range(n if limit is None else min(n, limit)):
        mc.write(scratch, mc.read(h + 0x18 * k, 0x18))
        strs = mc.alloc(0xc * 10)
        for j in range(10):
            mc.call(STRING_CTOR, [], ecx=strs + 0xc * j)
        mc.w32(cnt, 0)
        for j in range(20):
            mc.w32(cols + 4 * j, 0x5a5a5a5a)
        mc.w32(flag, 0x5a5a5a5a)
        try:
            eax, _ = mc.call(TEXT_BUILDER, [m, scratch, strs, cnt, flags, cols, cols + 40, 0, flag], limit=200_000_000)
        except Exception as e:
            out.append({'error': f'{type(e).__name__}: {e}'[:200]})
            errors += 1
            continue
        lines = mc.u8(cnt)
        import events_config_oracle as EC_
        texts = [EC_.read_string(mc, strs + 0xc * j) for j in range(min(max(lines, 0), 10))]
        out.append([eax & 0xff, lines, texts, [mc.u32(cols + 4 * j) for j in range(10)],
                    [mc.u32(cols + 40 + 4 * j) for j in range(10)], mc.u8(flag)])
    crt = {k: v - before.get(k, 0) for k, v in wp.CALLED.items() if v != before.get(k, 0)}
    return {'flags': flags, 'records': out, 'crt_called': crt}


FORMATION = 0x00969b70
FORMATION_CODES = [-1, 0, 1, 0xeb, 0xf4, 0xfd, 0x145, 0x14e, 0x157, 0x160, 0x1a8, 0x1b1, 0x1c3, 0x20b, 0x21d,
                   0xd54, 0xd5d, 0x1024, 0x1087, 0x10d8, 0x10e1, 0x113b, 0xa0fc, 0xa15f, 0xa548, 0xaca8, 0xaca9,
                   0xacaa, 0xacab, 0xacac, 0xcfd0, 0xcfd1, 0xcfd2, 0xcfd3, 0xcfd4, 0xcfd5, 0xcfd6, 0x1b2, 12345]


def formation_runs(mc, m):
    """00969b70 on both teams' tactics objects (the pointer at MATCH_TEAM +0x444; MATCH +0x88 + 4*side)
    for a list of codes, as the team is and with the flags byte +0x878
    bit 0 set (the counted form); the byte is put back after."""
    import events_config_oracle as EC_
    out = []
    for side in (0, 1):
        tac = mc.u32(mc.u32(m + 0x88 + 4 * side) + 0x444)
        keep = mc.u8(tac + 0x878)
        for fl in (keep, keep | 1):
            mc.w8(tac + 0x878, fl)
            for code in FORMATION_CODES:
                st = mc.alloc(0xc)
                mc.call(STRING_CTOR, [], ecx=st)
                try:
                    mc.call(FORMATION, [st, code & 0xffffffff], ecx=tac)
                    out.append([side, fl, code, EC_.read_string(mc, st)])
                except Exception as e:
                    out.append([side, fl, code, {'error': str(e)[:120]}])
        mc.w8(tac + 0x878, keep)
    return out


def _text_only(self, mc, m):
    """P7-T2 --text-only: play to the first match-loop head (the state of
    snap.json.gz), stop, and run the text builder there on every record of
    the existing orig.json.gz (kick-off people, teams and tactics; the JS
    side reads snap.json.gz). Writes text-kick.json.gz."""
    from unicorn import UC_HOOK_CODE
    orig = whole_js_load(os.path.join(self.out, 'orig.json.gz'))
    st = {'hit': False}

    def stop(uc, addr, size, _):
        if not st['hit']:
            st['hit'] = True
            uc.emu_stop()
    hk = mc.uc.hook_add(UC_HOOK_CODE, stop, begin=whole_js.LOOP, end=whole_js.LOOP)
    try:
        self.rp.run(m)
    except Exception:
        pass
    mc.uc.hook_del(hk)
    if not st['hit']:
        raise SystemExit('the first loop head was not reached')
    h = m + HANDLER
    scratch = mc.alloc(0x18 * max(1, len(orig['events'])))
    for k, hx in enumerate(orig['events']):
        mc.write(scratch + 0x18 * k, bytes.fromhex(hx))
    clubs = attach_clubs(self, m)
    text = text_lines(mc, m, scratch, len(orig['events']))
    text['names'] = builder_names(mc, m)
    doc = {'format': 'wholejs-text-kick-1', 'tick': mc.i32(m + 0xb0), 'text': text, 'clubs': clubs,
           'formation': formation_runs(mc, m),
           'seconds': round(time.time() - self.t_start, 1)}
    whole_js.dump_json(os.path.join(self.out, 'text-kick.json.gz'), doc)
    return {'result': {'score': None}, 'ticks': [], 'events': orig['events'], 'seconds': {'total': doc['seconds']}}


TextRecorder.text_only = _text_only


def attach_clubs(rec, m):
    """P7-T3: the two clubs' database records (+0x4a8 -> +0x1c) read from the
    save's game_db.dat by the original table reader (text_clubs.py), so
    008ecb60 can name the teams. After play only. [] when the archive has
    no save database beside it (e.g. P6-N1 new matches)."""
    import text_clubs
    save_dir = os.path.dirname(os.path.abspath(rec.members))
    if not os.path.exists(os.path.join(rec.members, 'game_db.dat')) or \
            not os.path.exists(os.path.join(save_dir, 'comp_values.json')):
        return []
    out = [list(x) for x in text_clubs.attach(rec.rp, m, save_dir)]
    out.append(['competition', text_clubs.attach_competition(rec.rp, m, save_dir)])
    return out


def builder_names(mc, m):
    """P7-T3: what the original's formatter writes for <t> on each side and
    for <c> (008ecb60 on a record of ours whose event text is the tag alone;
    the event's text is put back after). The JS side takes these as the
    names of the teams and the competition."""
    import text_cases as TC
    M = TC.Machine(mc, m)
    counts = [mc.i16(M.event(i) + 0x10) if M.event(i) else 0 for i in range(0x2d8)]
    eid, r = TC.pick_event(M, counts)
    v = M.variant(r, 0)
    keep = bytes(mc.read(v + 4, 0xc))
    out = {}
    import groups_text as G
    for key, tag, side in (('team0', '<t>', 0), ('team1', '<t>', 1), ('comp', '<c>', 0)):
        mc.write(v + 4, mc.read(TC.wtext(mc, tag), 0xc))
        res = M.build(G.record(eid, {'s1': side, 'variant': 0}), 1)
        out[key] = res[2][0] if isinstance(res, list) and res[0] else res
    mc.write(v + 4, keep)
    return out


def whole_js_load(path):
    import gzip
    with gzip.open(path, 'rt') as f:
        return json.load(f)


def cfg_units():
    text = open(EC.CFG, 'rb').read().decode('utf-16-le')
    if text.startswith('\ufeff'):
        text = text[1:]
    return text.encode('utf-16-le')


def run(a):
    if a.new:
        import compose_check
        mt = compose_check.meta(a.new)
        a.save, a.id = mt.get('key') or f'new-{a.new}', mt['id']
        restore = not mt.get('human')
        a.restore = 'on' if restore else 'off'
        members, pkm = os.path.join(ROOT, mt['members']), os.path.join(ROOT, mt['pkm'])
    else:
        members = os.path.join(ROOT, 'copy', 'replay', a.save, 'members')
        pkm = os.path.join(members, f'match_{a.id}.pkm')
        restore = {'auto': 'auto', 'on': True, 'off': False}[a.restore]
    return TextRecorder(a, members, pkm, restore).run()


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--save', default='222')
    ap.add_argument('--id', type=int, default=1051)
    ap.add_argument('--restore', default='auto', choices=('auto', 'on', 'off'))
    ap.add_argument('--every', type=int, default=500)
    ap.add_argument('--new', default=None, help='a P6-N1 new match: n or its key (copy/new-matches/<key>)')
    ap.add_argument('--no-lock', action='store_true')
    ap.add_argument('--text-only', action='store_true', help='only the text builder at the first loop head (text-kick.json.gz)')
    a = ap.parse_args(argv)
    a.dump_at, a.dump_end = '', False
    if not a.no_lock:
        while True:
            try:
                os.mkdir(LOCK)
                break
            except FileExistsError:
                time.sleep(20)
    try:
        doc = run(a)
    finally:
        if not a.no_lock:
            os.rmdir(LOCK)
    print(f"{a.save}/{a.id}: {doc['result']['score']} ticks {len(doc['ticks'])} events {len(doc['events'])} "
          f"seconds {doc['seconds']['total']}")


if __name__ == '__main__':
    main()
