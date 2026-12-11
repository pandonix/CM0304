#!/usr/bin/env python3
"""The original's highlight lists for a real archived match (P3-UI5).

Before a human watches a match the session plays it once to the end and
builds, per watch mode, the list of stretches worth showing (005aec90,
called by MATCH_SESSION::calculate_incidents 005b0ac0 and by the match
controller 0059xxxx with the same level floor 2). This script rebuilds the
match the way replay_pkm does (MATCH::unpack of the .pkm, MATCH::start(0, 1))
with the events.cfg table the game loads (008ef950: the eight bytes of each
'=' line, the variants of the game's language), then runs 005aec90 itself in
Unicorn: it plays the match tick by tick and fills five lists that Python
stands in for (vtable slots: +4 add, +0x10 remove, +0x24 get, count at +8).
The commentary text maker 008ecb60 is skipped (it returns no lines): it only
fills the incidents' own text lists, which the screen does not use.

  copy/venv-oracle/bin/python -I tools/match-oracle/highlights_oracle.py \\
      copy/replay/222/members/match_1051.pkm [--out copy/highlights/222-1051.json]

Output (under copy/, derived from the original): for each list the incidents
in order with the fields the screen reads (MATCH_KEY_INCIDENT, 0x68 bytes,
005a6c50): +0x10 first tick, +0x14 / +0x16 first and last event index,
+0x18 first event, +0x30 key event (id, tick, people), +0x48 last tick,
+0x4c level, +0x4d kind, +0x4e minute, +0x50 / +0x54 / +0x58 the replay
window. src/test/ui-highlights.test.js compares the JS port
(src/io/highlights.js) with it.
"""
import argparse
import json
import os
import re
import struct
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(ROOT, 'tools'))

import replay_pkm                                # noqa: E402
import record_frames                             # noqa: E402
from machine import OracleError                  # noqa: E402
from unicorn import UC_HOOK_CODE                 # noqa: E402
from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_EIP, UC_X86_REG_EAX  # noqa: E402

BUILDER = 0x005aec90          # 4.1.5
TEXT_MAKER = 0x008ecb60       # 4.1.5, skipped
MIN_LEVEL, TEXT_FLAGS = 2, 1  # the arguments calculate_incidents passes
EVENTS_CFG = record_frames.EVENTS_CFG


def event_bytes(path):
    """{id: [b0..b7]}: the eight numbers after the id on each '=' line, the
    bytes +0..+7 of the event's record (008ef950 stores them in order)."""
    text = open(path, 'rb').read().decode('utf-16-le').replace('\r', '')
    out = {}
    for line in text.split('\n'):
        if line.startswith('='):
            nums = [int(x) for x in re.findall(r'-?\d+', line.split('SOUND_')[0])]
            out[nums[0]] = (nums[1:9] + [0] * 8)[:8]
    return out


def s16(v):
    v &= 0xffff
    return v - 0x10000 if v & 0x8000 else v


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('pkm')
    ap.add_argument('--out')
    ap.add_argument('--events', default=EVENTS_CFG)
    a = ap.parse_args()
    pkm = os.path.abspath(a.pkm)
    save_dir = os.path.dirname(pkm)
    save = os.path.basename(os.path.dirname(save_dir)) if os.path.basename(save_dir) == 'members' else os.path.basename(save_dir)
    aid = int(os.path.basename(pkm)[6:-4])
    out = a.out or os.path.join(ROOT, 'copy', 'highlights', f'{save}-{aid}.json')
    t0 = time.time()

    rp = replay_pkm.Replay(save_dir, exe='4.1.5')
    table = record_frames.read_event_table(a.events)
    eb = event_bytes(a.events)
    for i, ev in table.items():
        ev['bytes'] = eb.get(i, [0] * 8)
    record_frames.install_event_table(rp, table)
    m = rp.build(pkm)
    mc, db = rp.mc, rp.db

    lists = [[] for _ in range(5)]
    vt_outer = db._vtable('highlight lists', 0x20)
    vt_inner = db._vtable('highlight list', 0x20)
    vt_all = db._vtable('all events', 0x20)
    outer = mc.alloc(0x20)
    mc.w32(outer, vt_outer)
    inner = []
    for _ in range(5):
        o = mc.alloc(0x20)
        mc.w32(o, vt_inner)
        mc.w16(o + 8, 0)
        inner.append(o)
    which = {o: k for k, o in enumerate(inner)}
    ops = []

    def outer_get(mc, this, i):
        return inner[i]

    def add(mc, this, item):
        L = lists[which[this]]
        L.append(item)
        mc.w16(this + 8, len(L))
        ops.append(('add', which[this], mc.i32(m + 0xb0)))

    def remove(mc, this, i, x, y):
        L = lists[which[this]]
        del L[s16(i)]
        mc.w16(this + 8, len(L))
        ops.append(('remove', which[this], mc.i32(m + 0xb0)))

    def get(mc, this, i):
        L = lists[which[this]]
        i = s16(i)
        return L[i] if 0 <= i < len(L) else 0

    def clear(mc, this, x, y):
        lists[which[this]].clear()
        mc.w16(this + 8, 0)

    db.handle(vt_outer, 9, 4, outer_get)
    db.handle(vt_inner, 1, 4, add)
    db.handle(vt_inner, 4, 12, remove)
    db.handle(vt_inner, 6, 8, clear)
    db.handle(vt_inner, 9, 4, get)
    every = []
    all_events = mc.alloc(0x20)
    mc.w32(all_events, vt_all)
    db.handle(vt_all, 1, 4, lambda mc, this, item: every.append(item))

    # 008ecb60 (cdecl): no lines (its count out-parameter, arg 4, set to 0)
    def skip_text(uc, addr, size, _):
        esp = uc.reg_read(UC_X86_REG_ESP)
        ret, = struct.unpack('<I', mc.read(esp, 4))
        count_ptr, = struct.unpack('<I', mc.read(esp + 16, 4))
        flag_ptr, = struct.unpack('<I', mc.read(esp + 36, 4))
        mc.w8(count_ptr, 0)
        mc.w8(flag_ptr, 0)
        uc.reg_write(UC_X86_REG_EAX, 0)
        uc.reg_write(UC_X86_REG_ESP, esp + 4)
        uc.reg_write(UC_X86_REG_EIP, ret)
    mc.uc.hook_add(UC_HOOK_CODE, skip_text, begin=TEXT_MAKER, end=TEXT_MAKER)

    status = 'ok'
    try:
        mc.call(BUILDER, [m, 0, outer, all_events, MIN_LEVEL, TEXT_FLAGS, 0, 0, 0xffffffff, 0], limit=100_000_000_000)
    except OracleError as e:
        status = f'builder stopped: {e}'

    def ev(p):
        return {'id': mc.u16(p) - 8000, 'tick': mc.i32(p + 4), 'people': [mc.i8(p + 0xc + k) for k in range(4)]}

    def incident(p):
        return {
            'start': mc.i32(p + 0x10), 'startIdx': s16(mc.u16(p + 0x14)), 'endIdx': s16(mc.u16(p + 0x16)),
            'first': ev(p + 0x18), 'key': ev(p + 0x30), 'end': mc.i32(p + 0x48),
            'level': mc.i8(p + 0x4c), 'kind': mc.i8(p + 0x4d), 'minute': mc.u8(p + 0x4e),
            'replay': [mc.i32(p + 0x50), mc.i32(p + 0x54), mc.i32(p + 0x58)],
        }
    res = rp.result(m)
    doc = {
        'source': f'{save} match_{aid}.pkm, original 4.1.5 005aec90 in Unicorn (tools/match-oracle/highlights_oracle.py)',
        'save': save, 'archive': aid, 'status': status, 'result': res,
        'events': mc.i16(m + 0x4086c), 'eventsCopied': len(every), 'scale': struct.unpack('<d', mc.read(m + 0xa0f48, 8))[0],
        'lists': [[incident(p) for p in L] for L in lists],
        'ops': len(ops), 'seconds': round(time.time() - t0, 1),
    }
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w') as f:
        json.dump(doc, f, separators=(',', ':'))
    print(f'{out}: {status}, {res.get("score")}, tick {mc.i32(m + 0xb0)}, events {doc["events"]}, '
          f'lists {[len(L) for L in lists]}, {doc["seconds"]} s')


if __name__ == '__main__':
    main()
