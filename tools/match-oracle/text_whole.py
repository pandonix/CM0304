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
import json  # noqa: F401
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
        doc = {'format': 'wholejs-text-orig-1', 'save': a.save, 'id': a.id, 'restore': a.restore, 'match': m,
               'every': a.every, 'result': res, 'end': end,
               'fields': ['tick', 'clock', 'flags', 'home', 'away', 'brk', 'objects_crc'],
               'ticks': self.rows, 'full': self.full,
               'events': events, 'commentary_random': mc.read(h + RND, 0x9d4).hex(),
               'pack_full_time': pack_ft.hex(),
               'seconds': {'total': round(time.time() - self.t_start, 1), 'to_snapshot': self.snap_seconds,
                           'build_and_play': round(t_play, 1), 'fingerprints': round(self.t_fp, 1)}}
        whole_js.dump_json(os.path.join(self.out, 'orig.json.gz'), doc)
        return doc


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
