"""00564a60 of the original run in Unicorn over many flags and numbers; prints
the cases as JSON lines [flags, number, [addresses said]] for flag_choice's JS
(docs/game-w2c.md, 32). goal_check.py OUT [N]"""
import json, random, sys
from pathlib import Path
from unicorn import Uc, UC_ARCH_X86, UC_MODE_32, UC_HOOK_CODE
from unicorn.x86_const import UC_X86_REG_ESP, UC_X86_REG_ECX
sys.path.insert(0, str(Path(__file__).resolve().parent))
from text_choice import Image

im = Image(); uc = Uc(UC_ARCH_X86, UC_MODE_32)
n = (len(im.data) + 0xfff) & ~0xfff
uc.mem_map(im.base, n); uc.mem_write(im.base, bytes(im.data)); uc.mem_write(0x977690, b'\xc2\x08\x00'); uc.mem_map(0x30000000, 0x10000); uc.mem_map(0x20000000, 0x1000)
said = []
def say(u, a, size, _):
    sp = u.reg_read(UC_X86_REG_ESP); lit, z = (int.from_bytes(u.mem_read(sp + 4 * i, 4), 'little') for i in (1, 2))
    said.append(lit if z == 0 and u.reg_read(UC_X86_REG_ECX) == 0x1234 else -1)
uc.hook_add(UC_HOOK_CODE, say, begin=0x977690, end=0x977690)
rnd = random.Random(1); N = int(sys.argv[2]) if len(sys.argv) > 2 else 60000
with open(sys.argv[1], 'w') as out:
    for i in range(N):
        f = 0
        for b in range(21):
            if rnd.random() < 0.3: f |= 1 << b
        if i % 2: f = (f & ~0xff) | 1 << rnd.randrange(8)
        if i % 5 == 0: f = 1 << rnd.randrange(21) | 1 << rnd.randrange(21) | 1 << rnd.randrange(21)
        k = rnd.randrange(-40, 121); sp = 0x30008000; said.clear()
        uc.mem_write(sp, b''.join((v & 0xffffffff).to_bytes(4, 'little') for v in (0x20000000, f, 0x1234, k)))
        uc.reg_write(UC_X86_REG_ESP, sp); uc.emu_start(0x564a60, 0x20000000)
        if uc.reg_read(UC_X86_REG_ESP) != sp + 4 or len(said) > 2: raise SystemExit("%x %d: esp %d, said %s" % (f, k, uc.reg_read(UC_X86_REG_ESP) - sp, [hex(x) for x in said]))
        out.write(json.dumps([f, k, said]) + '\n')
