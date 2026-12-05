# match-oracle

Function-level comparison between the JS port in `src/core/` and the
original `cm0304.exe` (4.1.0, unpacked CD build). See the plan,
`plan/CM0304 比赛模块 exe 还原开发与测试计划.md`, section 5.2.

The oracle runs single functions of the original in the Unicorn x86
emulator on the Mac. It never runs the game: imports are trapped and fail
loudly. Everything it produces is derived from the original and stays under
`copy/` (gitignored).

## Setup (once)

```sh
python3 -m venv copy/venv-oracle
copy/venv-oracle/bin/pip install unicorn capstone
```

## Use

```sh
# Run the original functions and write fixtures to copy/fixtures/match/ (about 70 s)
copy/venv-oracle/bin/python -I tools/match-oracle/gen_fixtures.py --n 10000

# Replay them on the port
cd src && node --test 'test/*.test.js'

# Disassemble a function when the decompiled C is in doubt
copy/venv-oracle/bin/python -I tools/match-oracle/disasm.py 008ee170 0x440
```

## Files

| File | Role |
| --- | --- |
| `pe.py` | Minimal PE32 reader: sections, imports |
| `machine.py` | Unicorn harness: image, heap, stack, call one function |
| `gen_fixtures.py` | Case generators per function group; writes fixtures |
| `disasm.py` | Capstone disassembly of the original |
| `port-ledger.tsv` | Every function in the port, its status and case count |

## How a case works

1. A fixed world is built on the heap at `0x10000000`: a MATCH (with its
   RANDOM seeded by the original `mt_seed`), two MATCH_TEAMs, 22
   MATCH_PLAYERs and four CURVE objects.
2. The generator writes randomized field values (plausible ranges, plus
   wild values in a quarter of the cases).
3. The original functions run; the generator records their return values
   and every heap byte they change. A write to the image's globals stops
   the run, since the port would not see it.
4. The JS test rebuilds the same heap, applies the same writes, calls the
   port and requires identical return values and identical heap pages.
