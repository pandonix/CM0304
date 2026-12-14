"""P7-L (tools/match-oracle/number_crt_check.py; output copy/p7l/number-crt.json): 0097a0f0 (STRING -> int) in Unicorn with the game's own msvcr71.dll
wcstol / swscanf (crt_msvcr71.py) in place of the oracle's Python stand-ins, on
the 86 P7-T2 fields (copy/p7t/number-oracle.json), against the stand-in run
and the JS port (src/io/event-config.js number). Run from the repo root."""
import json, os, subprocess, sys, struct
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(ROOT, 'tools/match-oracle'))
os.chdir(ROOT)
import crt_msvcr71 as crt_dll
import events_config_oracle as E, machine

crt = crt_dll.Crt()
print('msvcr71 exports wcstol %#x swscanf %#x' % (crt.exp['wcstol'], crt.exp['swscanf']))
calls = []


def rd(mc, a):
    out = []
    while True:
        c = mc.u16(a + 2 * len(out))
        if not c:
            return out
        out.append(c)


def dll_wcstol(mc, s, end, base, *_):
    assert end == 0
    u = rd(mc, s)
    v = crt.wcstol(u, base)
    calls.append(['wcstol', u, v, E.wcstol(mc, s, 0, base)])
    return v & 0xffffffff


def dll_swscanf(mc, s, fmt, out, *_):
    u, f = rd(mc, s), rd(mc, fmt)
    assert f == [0x25, 0x78], f
    prior = mc.u32(out)
    r, v = crt.swscanf_x(u, prior)
    mc.w32(out, v)
    calls.append(['swscanf', u, [r, v, prior]])
    return r & 0xffffffff


cases = json.load(open('copy/p7t/number-oracle.json'))['cases']
mc = E.machine_for()
machine.CRT['wcstol'] = dll_wcstol
machine.CRT['swscanf'] = dll_swscanf
res = []
for u, want in cases:
    w = mc.alloc(2 * len(u) + 4)
    for i, c in enumerate(u + [0]):
        mc.w16(w + 2 * i, c)
    buf = mc.alloc(0x10); mc.w16(buf + 4, len(u)); mc.w32(buf + 8, w)
    st = mc.alloc(0x10); mc.w32(st + 4, buf)
    n0 = len(calls)
    try:
        eax, _ = mc.call(0x0097a0f0, [], ecx=st)
        res.append([u, eax & 0xffffffff, want, calls[n0:]])
    except Exception as e:
        res.append([u, 'ERR ' + str(e)[:200], want, calls[n0:]])
js = json.loads(subprocess.run(['node', '-e', 'const N=require("./src/io/event-config.js").number;'
                                 'const c=JSON.parse(require("fs").readFileSync(0,"utf8"));'
                                 'console.log(JSON.stringify(c.map(u=>N(u)>>>0)))'],
                                input=json.dumps([r[0] for r in res]), capture_output=True, text=True, check=True).stdout)
bad_oracle = [r for r in res if r[1] != r[2]]
bad_js = [(r, j) for r, j in zip(res, js) if r[1] != j]
stand_in_diff = [c for r in res for c in r[3] if c[0] == 'wcstol' and (c[2] & 0xffffffff) != (c[3] & 0xffffffff)]
paths = {'wcstol': sum(1 for r in res if any(c[0] == 'wcstol' for c in r[3])),
         'swscanf': sum(1 for r in res if any(c[0] == 'swscanf' for c in r[3])),
         'neither': sum(1 for r in res if not r[3])}
out = {'cases': len(res), 'paths': paths, 'dll_vs_standin_run': len(bad_oracle), 'dll_vs_js': len(bad_js),
       'wcstol_standin_diff': len(stand_in_diff), 'rows': res}
os.makedirs('copy/p7l', exist_ok=True); json.dump(out, open('copy/p7l/number-crt.json', 'w'))
print(json.dumps({k: v for k, v in out.items() if k != 'rows'}), 'answered imports', sorted(crt.answered))
for r in bad_oracle[:10]:
    print('vs stand-in run:', r)
for r, j in bad_js[:10]:
    print('vs JS:', r, 'js', j)
for r in res:
    for c in r[3]:
        if c[0] == 'swscanf':
            print('swscanf', ''.join(map(chr, c[1])).encode('unicode_escape').decode(), '->', c[2])
