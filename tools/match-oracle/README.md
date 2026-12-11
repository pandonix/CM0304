# match-oracle

Function-level comparison between the JS port in `src/core/` and the
original `cm0304.exe`. The target is the 4.1.5 Chinese edition
(`copy/CM0304-MC/cm0304.exe`, the build the saves come from); the 4.1.0
unpacked CD build stays available as a reference with `--exe 4.1.0`. See the plan,
`plan/比赛模块/CM0304 比赛模块 exe 还原开发与测试计划.md`, section 5.2.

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
# Run the original functions and write fixtures to copy/fixtures/match/
copy/venv-oracle/bin/python -I tools/match-oracle/gen_fixtures.py --n 2500
#   --only m2-     one milestone or group (prefix)   --seed 7   another sample
#   --exe 4.1.0 --out copy/fixtures/match-4.1.0   the 4.1.0 reference set
# Groups name functions by their 4.1.0 address; oracle_lib.A() maps them to
# the target through copy/replay/addrmap-*.json and funcmap-*.json, and a
# missing mapping is an error. Each fixture records its exe and sha256, and
# the image is image-<exe>.bin. The port (src/test/ports.js) is keyed by
# 4.1.5 entry points, so the 4.1.0 set does not replay on it.

# Replay them on the port
cd src && node --test 'test/*.test.js'

# When the decompiled C is in doubt
copy/venv-oracle/bin/python -I tools/match-oracle/disasm.py 008f88d0 0x4a0   # --exe 4.1.0 for the reference
copy/venv-oracle/bin/python -I tools/match-oracle/calls.py 00901bc0 0xe43   # `this` of each call (--exe 4.1.0, or 410:<addr>)

# Real matches (4.1.5): coverage, real-call fixtures of the ports, call samples
# of the functions not ported yet (copy/fixtures/match-samples/<batch>/)
copy/venv-oracle/bin/python -I tools/match-oracle/trace_match.py \
    --pkm copy/replay/222/members/match_1050.pkm --capture --samples
copy/venv-oracle/bin/python -I tools/match-oracle/trace_match.py --merge t415-1050 t415-1051
copy/venv-oracle/bin/python -I tools/match-oracle/check_samples.py   # samples replay in the original?

# Archived real matches against the save's own results (4.1.5)
copy/venv-oracle/bin/python -I tools/match-oracle/replay_pkm.py copy/replay/222/members --exe 4.1.5 --jobs 6
#   competition +0x60 from the archive (MATCH +0x3e); --no-archive-competition takes
#   the save's record (comp_values.json) instead; --competition-value I=V overrides
# The save's competition records, read by the original table readers
copy/venv-oracle/bin/python -I tools/match-oracle/comp_values.py --all            # <save>/comp_values.json
copy/venv-oracle/bin/python -I tools/match-oracle/comp_values.py --all --archives # <save>/comp_archive.tsv
# Field names of statistics-record differences (replay JSON with stats_record)
copy/venv-oracle/bin/python -I tools/match-oracle/stats_fields.py <replay json> [--per-match]
# Several saves in one pool of 4 (picks: '<save>|<ids>' lines; resumable)
copy/venv-oracle/bin/python -I tools/match-oracle/replay_many.py <picks> <out dir> --jobs 4 [--restore-is-away auto|on|off]
# Second legs that kick off level with goals (picks file, human / not split; --scan adds humans.dat sides)
copy/venv-oracle/bin/python -I tools/match-oracle/level_ties.py --out copy/replay/p2v/level-ties.txt [--scan <tsv>]
# Touchline changes carried by archives (MATCH::unpack only)
copy/venv-oracle/bin/python -I tools/match-oracle/tactic_changes.py <save> [--human]
# Kick-off state, port against original. Both sides get the competition's +0x60
# from the archive (MATCH +0x3e) and, unless a human club plays, MATCH_TEAM +0x27
# before start (src/core/start.js restoreIsAway, run by src/io/kickoff-run.js).
copy/venv-oracle/bin/python -I tools/match-oracle/kickoff_compare.py copy/replay/222/members [--restore-is-away auto|on|off]
# Rare-path coverage: real matches with rare events, traced (coverage only)
copy/venv-oracle/bin/python -I tools/match-oracle/rare_paths.py select|run|first|report
```

## Shadow comparison (whole real matches, plan phase P2-T)

```sh
# The whole-match metric: save 222, 10 matches (1050, 1051, 1463, 1464, ...; 441=20 by default for 222)
copy/venv-oracle/bin/python -I tools/match-oracle/shadow.py --save 222 --matches 10 --jobs 4
#   --ids 1050 1051 ...        chosen matches      --match 'AC Milan:1652'   a match of another save
#   --competition-value 441=20 (repeatable)        --ticks N                 stop early (development)
#   --full-minutes 2 --rare 2000 --stride 1000    what is checked (below)
copy/venv-oracle/bin/python -I tools/match-oracle/shadow.py --report 222   # table of the last runs
node src/io/shadow-run.js --repro copy/shadow/222/<id>/mismatch-<fn>-<n>.json   # rerun one mismatch
# Exact-entry samples of functions not ported yet, for later batches; replay them once ported:
copy/venv-oracle/bin/python -I tools/match-oracle/shadow.py --ids 1050 --capture 4b --capture 4d
node src/io/shadow-run.js --repro-dir copy/shadow/samples/4b
```

The original replays the match (replay_pkm chain). At every call of a
function that has a JS port (all entry points in `src/test/ports*.js` when the
run starts), the main machine pauses and a second Unicorn machine (the
checker) runs the same call from the same state, copying each 4 KB page from
the paused machine on first touch: so the call's whole input (heap, globals,
stack including leftovers below esp, stand-ins) and its output (return value,
every byte written, allocations) are known exactly, while the main run has no
memory hooks. A persistent node process (`src/io/shadow-run.js`) runs the port
on those pages and compares return value, written bytes (the callee's own
frame and argument slots excepted) and heap end. The main machine then runs
the call itself and must agree with the checker (harness self-check).

Which calls: a profiling pass first numbers every call and records its branch
signature (the set of the function's own basic blocks); then a call is checked
if it runs during the build or `MATCH::start`, in the first `--full-minutes`
minutes, belongs to a function called at most `--rare` times in the match,
has a (function, signature) not seen before in the match, or is a multiple of
`--stride`. Both passes must see the same calls and final state
(`det` column). Times are the incident minute from the original
`MATCH::display_minute` at the step start.

Output under `copy/shadow/<save>/<id>/`: `summary.json` (per function calls,
checked, signatures, mismatches; the metric line), `profile.json` (pass-1
cache, reused per function: only newly ported functions are profiled again), `worker.log`, and up to three
`mismatch-*.json` dumps per function. Columns of the report: `mism` wrong
results, `uncov` calls the port says it does not cover (e.g. qsort with a
comparator not ported), `unchk` calls the checker cannot run alone (they call
a database stand-in or another import), `harn` checker != main run (must be 0).

A watchdog stops the node worker when a write to it blocks for more than
300 s (a port stuck in a loop), writes `hang-report.json` with the JS stack
and the tick, and fails the match.

## Files

| File | Role |
| --- | --- |
| `pe.py` | Minimal PE32 reader: sections, imports |
| `machine.py` | Unicorn harness: image, heap, stack, CRT stand-ins, call one function |
| `oracle_lib.py` | Worlds, case recording (dirty pages), `.mdt` install, fixture format 2 |
| `groups_m1.py`, `groups_m2.py` | Case generators per function group, one file per milestone |
| `gen_fixtures.py` | Command line: builds each group's world and writes its fixture |
| `disasm.py` | Capstone disassembly of the original |
| `calls.py` | Each call in a function with the instruction that last set ecx |
| `port-ledger.tsv` | Every function in the port, its status and case count |
| `closure.py` | Static call closure of the engine: `closure.tsv` (4.1.0), `--exe 4.1.5` writes `closure-4.1.5.tsv` with each function's 4.1.0 partner and same / changed / new |
| `trace_match.py` | A whole real match (original `MATCH::unpack` of a `.pkm`, then `start` and the driver) under a block hook: coverage per closure function, `m10-trace-*` fixtures of the ported functions, call samples of the others filed by M4 batch (shared world per epoch, `world_ref`); arguments pointing into the caller's stack frame are kept as a stack segment. A sample also keeps its entry `esp` and the non-zero stack bytes below it (16 KB): the original reads leftovers of earlier calls there (uninitialised locals, e.g. `008c6ef0`), and without them some samples do not reproduce. A replayed match's worlds also carry the database stand-ins' memory and table (`standin`) and the archive they came from (`replay`) |
| `check_samples.py` | Replays archived samples in the original: which ones reproduce (ready fixtures for their batch) and why the others do not. Samples of a replayed match run on the replay machine rebuilt from the same archive (its stand-in handlers), with the stand-in table restored; space above the world's heap is zeroed before each sample |
| `replay_pkm.py` | Replays an archived real match (`match_<id>.pkm`): original `MATCH::unpack` over a Python FILE_STREAM, database stand-ins, the save's tactic library, then `start(0,1)`, the driver, and the game's post-match step before it files the record (`0061a120`: `008ddb30` new reputations and team ratings into MATCH_STATS, the archive id of `add_match`); compares the packed MATCH_STATS with the save's `match_stats_dt.cmt` byte for byte (`stats_diff_bytes`, `stats_record`). Restores what the archive does not carry the way the game has it: MATCH_TEAM +0x27 (away side, set by `create_squad` 00964720; not for a human club's match, `played_in_session`; a human match the game played at once, `006172a0`/`00770460`, needs it: `--restore-is-away on`), the competition's u16 +0x60 (MATCH +0x3e), the competition's record references (+0x48, +0x4c nation, +0x50 club, from the save) and, for the CLUB and NATION records the archive's TEAM_BASE teams point at (+0x1c), the kits (MATCH::start stores kit 0 as the team colours) and the byte +0x10 (1 for a nation; TEAM_BASE copies it to +0x24). Records which side a human of `humans.dat` manages (`human_side`) and the archive's touchline change count. The people list is a table (`004047b0`, the captain lookup of a touchline roles change). Runs the two static constructors of the cached number and year strings (`00aa2c70`, `00aa5140`) that `0097d840` copies. A FILE_STREAM's version field is +0x42a in 4.1.5 (+0x426 in 4.1.0), found from vtable slot 4 (`version_offset`) |
| `comp_values.py` | Runs the original `DATABASE::load` table readers over a save's `game_db.dat` in Unicorn up to the nations (DB+0xc .. +0x2c; COMP records `0072af80`): `<save>/comp_values.json` with each competition's scalar fields, the uids of the tables a COMP refers to (`refs`: +0x48 -> DB+0x1c, +0x4c -> DB+0x2c nations, +0x50 -> DB+0x14 clubs, as `COMP::vf4` 0072aa60 links them) and each club's and nation's uid, byte +0x10 and kits (`teams`: list at +0x40, count +0x48); `--archives` compares each archive's MATCH +0x3e with it (`comp_archive.tsv`) |
| `rare_paths.py` | Picks real matches with rare events from the decoded statistics, traces them with `trace_match.py` (coverage), records where each of the 209 never-run engine functions is first called (unpack, start or tick) and writes `copy/trace/rare/rare-paths.tsv` with `rare_paths_notes.tsv` (static reasons for the unreachable ones) |
| `stats_fields.py` | The MATCH_STATS pack layout (`008c20e0`, 3,806 bytes) as named fields; turns replay-vs-save differences into fields per match and in total |
| `replay_many.py` | One pool over archives of many saves (`replay_pkm.replay_one`), resumable `results.json` |
| `level_ties.py` | Second legs whose first leg was level with goals, with a `.pkm`, from the decoded records of all saves; `--scan` lists the human side (humans.dat) and change count |
| `tactic_changes.py` | Change-log kinds each archive carries (MATCH +0x4276c after `MATCH::unpack`) |
| `pair_415.py` | Function pairing 4.1.0 -> 4.1.5 for the port (extends `machine_415`'s map by hand, layout and call-site pairs; `--check` prints the evidence) |

## How a case works

1. Each group builds a world on the heap at `0x10000000` (for example a
   MATCH with its RANDOM seeded by the original `mt_seed`, two teams,
   their MATCH_MANAGERs and players), on top of the exe's globals with the `.mdt`
   tables installed where the original's loaders put them.
2. The generator writes randomized field values (plausible ranges, plus
   wild values in some cases, plus exact thresholds where a branch needs
   them).
3. The original functions run; the generator records their return values
   and every byte they change on the heap (including memory they
   allocate) and in the globals.
4. The JS test rebuilds the same memory, applies the same writes, calls the
   port and requires identical return values and identical pages.

Cases where the original faults (for example a division by zero on a wild
value) are dropped and counted in the generator's output.
A CPU exception stops the case and is reported with its vector and EIP
(`CPU divide error (int 0) at eip ...`); the machine then restores its
saved CPU context, because the emulator otherwise keeps the exception
pending and the next one turns into a double fault or a run to the
instruction limit. "did not return within N instructions" therefore means
a real endless loop in the original (for example the post-heading redraw
in `plot_bounce`).

## CPU state

Functions run as in a Windows process: a GDT gives `fs` a thread block (for
exception frames), the x87 control word is 0x27f (53-bit precision, as
Windows sets it), and imports go to stand-ins for `malloc`, `calloc`,
`realloc`, `free`, `memmove` and `strcoll`. The heap allocator is a bump
allocator that the JS `Mem` mirrors, so both hand out the same addresses.
Page 0 is unmapped, so null-pointer reads fault as in the original.
