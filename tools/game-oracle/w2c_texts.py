"""The words of the player's news recorded (docs/game-w2c.md, section 32).

From a state, every message in the player's box is asked for its heading and
its words, as 0064f3a0 asks them for its log: a string is made, the message's
vf 0x18 (0, string, 0 heading / 1 words) writes into it, 00978a30 is called on
it, the string is freed. With --each N at most N messages of a kind. The steps
are `outside` calls as in w2c_watch.py; w2b_chain.js replays them. texts.txt
in DIR has what the original wrote (original words: stays in copy/).

  copy/venv-oracle/bin/python -I tools/game-oracle/w2c_texts.py --from STATE --out DIR [--each N] [--kinds K,K]
"""
import argparse
import json
import os
import pickle
import sys
import time
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamevm                                    # noqa: E402
import w0                                        # noqa: E402
import w2a_steps as W                            # noqa: E402
from w2c_watch import items, outside             # noqa: E402

NEW, STRING, GONE, SETTLE = 0x009740c0, 0x0097ac30, 0x0097acb0, 0x00978a30


def text(mc, s):
    q = mc.u32(s + 4)
    if not q:
        return ''
    n, at = mc.u32(q + 4) & 0xffff, mc.u32(q + 8)
    return bytes(mc.uc.mem_read(at, 2 * n)).decode('utf-16-le', 'replace') if n else ''


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--from', dest='src', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--each', type=int, default=1000)
    ap.add_argument('--kinds', default='')
    a = ap.parse_args()
    t0 = time.time()
    st = pickle.loads(zlib.decompress(open(a.src, 'rb').read()))
    mc = gamevm.GameVM()
    mc.restore(st)
    mc.uc.ctl_flush_tb()
    game = st['game']
    del st
    procs = w0.processes(mc)
    human = items(mc, procs[mc.u8(0x00d0d317)] + 0x18)[0]
    box = items(mc, mc.u32(human + 0x14) + 0x38)
    rec = W.Recorder(a.out, 64, lean=True)
    rec.mc = mc
    rec.write(rec.snap(), {'kind': 'start', 'pass': 0, 'date': list(w0.date(mc)), 'game': game})
    before = {x for x in mc.snapshot()['sizes']}
    outside(rec, mc, NEW, 0, [0x40])
    room = max(x for x in mc.snapshot()['sizes'] if x not in before)
    want, count, words, steps = {int(k) for k in a.kinds.split(',') if k}, {}, [], []
    for msg in box:
        vt = mc.u32(msg)
        kind = mc.call(mc.u32(vt + 0x1c), [], ecx=msg)[0] & 0xffff
        if want and kind not in want:
            continue
        count[kind] = count.get(kind, 0) + 1
        if count[kind] > a.each:
            continue
        for part in (0, 1):
            outside(rec, mc, STRING, room, [])
            steps.append([rec.passno, kind, part])
            outside(rec, mc, mc.u32(vt + 0x18), msg, [0, room, part])
            words.append(f'{kind}.{part} {msg:08x}\t{text(mc, room)!r}')
            outside(rec, mc, SETTLE, room, [])
            words[-1] += f'\t{text(mc, room)!r}'
            outside(rec, mc, GONE, room, [])
    rec.write(rec.snap(), {'kind': 'end', 'pass': rec.passno, 'date': list(w0.date(mc))})
    res = {'from': a.src, 'messages': len(box), 'kinds': count, 'asked': steps, 'run': {'passes': rec.passno, 'stop': 'cases', 'to': list(w0.date(mc))},
           'records': len(rec.index), 'quiet': getattr(rec, 'quiet', []), 'replay_mismatch': rec.mismatch, 'seconds': round(time.time() - t0, 1)}
    with open(os.path.join(a.out, 'index.json'), 'w') as f:
        json.dump({'result': res, 'records': rec.index}, f, indent=1, default=str)
    with open(os.path.join(a.out, 'texts.txt'), 'w', encoding='utf-8') as f:
        f.write('\n'.join(words) + '\n')
    print(json.dumps({k: v for k, v in res.items() if k != 'asked'}, default=str))


if __name__ == '__main__':
    main()
