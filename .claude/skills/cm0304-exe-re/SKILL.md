---
name: cm0304-exe-re
description: Decompile and reverse-engineer the Championship Manager 03/04 executable (cm0304.exe, also cm data editor.exe) with Ghidra headless on this Mac. Use when setting up or repairing the Ghidra/JDK environment, re-running the decompile pipeline, looking up what a function in cm0304.exe does, finding the code behind a game rule (match engine, player development, PA/CA generation, transfers, finances, competition rules, database loading), naming functions, or comparing 4.1.0 with the 4.1.5 or Modern exe.
---

# CM0304 exe reverse engineering

This skill records how to decompile `cm0304.exe` and what has been learned from
it. It grows with each session: add findings and names as you confirm them (see
"Keeping this skill current"). Data-file formats belong to the `cm0304-data`
skill; this one covers the program.

## Ground rules

- The exe and everything derived from it (Ghidra project, decompiled C, string
  dumps) are copyrighted. Keep them under `copy/re/` (gitignored). Never commit
  or upload decompiled code.
- What may be committed: the tools in `tools/ghidra/`, the hand-confirmed names
  file (addresses and names only), and findings written in our own words in
  `references/findings.md` (rules, constants and formulas, not pasted code).
- Never run the game on the Mac. Since 2026-12-04 (approved by the user),
  single functions may run in the Unicorn emulator to compare the JS port
  with the original: `tools/match-oracle/` (imports trapped, no game loop).
  Its fixtures are derived data and stay under `copy/`.
- Use the unpacked 4.1.0 exe from the CD's `Data1.cab`
  (`copy/cm0304-4.1.0-from-iso/install/cm0304.exe`, SHA-256 prefix F5963EBD6C9DF918).
  The exe in the ISO root is wrapped by disc protection; do not analyse it.
- Treat a reading of the code as a claim to check: confirm it against the data
  (`cm0304-data` skill), or a second code path, before building game logic on it.

## Environment (already installed on this Mac)

| Item | Location | Notes |
| --- | --- | --- |
| Ghidra 12.2 | `~/tools/ghidra_12.2_PUBLIC` | official zip, SHA-256 verified |
| Native decompiler for macOS ARM | `Ghidra/Features/Decompiler/os/mac_arm_64/` | **built locally**; the release ships only linux and windows natives |
| JDK 25 (Temurin 25.0.5.1) | `~/tools/jdk-25.0.5.1+2` | Ghidra 12.x needs JDK 25+. Homebrew `openjdk` (23) is too old |
| Headless memory | 6 GB (`GHIDRA_HEADLESS_MAXMEM`) | machine has 16 GB |

`tools/ghidra/run_headless.sh` finds the JDK and puts it first on PATH. That
matters because `/usr/bin/java` on macOS is a stub that fails. To rebuild the
environment from scratch, see [references/setup.md](references/setup.md).

## Pipeline

```sh
# Full run, about 6 minutes: import, auto-analysis, names, decompile everything
tools/ghidra/run_headless.sh analyze copy/cm0304-4.1.0-from-iso/install/cm0304.exe copy/re/cm0304-4.1.0

# Re-export only (after adding names), about 4 minutes
tools/ghidra/run_headless.sh export  <exe> copy/re/cm0304-4.1.0

# One script on the saved project, e.g. apply new names
tools/ghidra/run_headless.sh script  <exe> copy/re/cm0304-4.1.0 CmApplyNames.java $PWD/tools/ghidra/names/cm0304.exe.tsv
```

`analyze` runs these steps in order:

1. `msvc_rtti.py`: rebuilds MSVC RTTI (classes, bases, vftables). Ghidra's own
   RTTI analyzer finds only `type_info` in this MSVC 7.1 build.
2. `CmApplyNames.java` with `rtti/names.tsv`: names about 8,500 virtual methods
   `CLASS::vfN_addr` and labels 4,186 `CLASS::vftable`.
3. `CmApplyNames.java` with `tools/ghidra/names/cm0304.exe.tsv`: applies the
   hand-confirmed names, stored as USER_DEFINED so later passes never overwrite them.
4. `CmDebugNames.java`: names about 150 functions after the
   `"CLASS::method() - message"` strings they print.
5. `CmExport.java`: writes the text export under `copy/re/cm0304-4.1.0/export/`:
   - `functions.tsv`, `calls.tsv` and `strings.tsv`.
   - `decomp/`: the decompiled C for all ~48,200 functions, grouped by class.

Query the export without opening Ghidra:

```sh
q() { python3 -I tools/ghidra/cmre.py copy/re/cm0304-4.1.0/export "$@"; }
q str 'setup_angle_table'     # strings and the functions that use them
q fn '^eng_'                  # functions by name or address
q c 00761600                  # decompiled C of one function
q callers 00761600; q callees 00761600
q grep 'DAT_00d0e644'         # functions whose C matches
q class 'MATCH'               # classes and method counts
```

RTTI tables (`copy/re/cm0304-4.1.0/rtti/`): `rtti_classes.tsv` lists each class
with its base chain; `rtti_vtables.tsv` maps class, vftable offset and slot to
the target function.

## Checking a reading of the code

The decompiled C can be wrong. Run the function in the oracle instead of
trusting it: `copy/venv-oracle/bin/python -I tools/match-oracle/disasm.py <addr>`
shows the instructions, `calls.py <addr>` shows the `this` of every call,
and `gen_fixtures.py` compares the port with the original byte for byte
(see `tools/match-oracle/README.md`).

## How to find the code behind a rule

Use these anchors in this order. Each was proved useful on this exe.

1. **Exported names.** About 250 functions are exported by name: per-nation
   rule modules such as `eng_setup_comps`, `eng_setup_fixture_rules`,
   `eng_setup_transfer_rules`, `eng_get_settings`. Competition rules start here.
2. **Debug strings.** The text `CLASS::method()` inside error messages names
   the function that raises the message. `q str 'MATCH_PLAYER::'`.
3. **RTTI classes.** These give the class tree. `PROCESS` subclasses are the
   daily simulation managers (TRAINING_MANAGER, TRANSFER_MANAGER,
   REGENERATION_MANAGER, ...). Constructors install `&CLASS::vftable`, so
   `q grep 'ENG_PRM::vftable'` finds a class's constructor and destructor.
4. **Field offsets from the loader.** Read the data-file reader for a record
   (it reads fields in file order) to learn which object offset holds which
   field. Then grep for writes or checks on that offset. This is how the PA
   logic was found (`+ 0x16`).
5. **Constants.** Distinctive constants point at code: `0x9908b0df` found the
   Mersenne Twister. Thresholds of 200 or 10000 point at attribute and
   reputation scales.
6. **The RNG.** Game rules call `random_below(n)` (`009748c0`), so filter
   candidate functions by calls to it.

When you confirm what a function does:
- Add it to `tools/ghidra/names/cm0304.exe.tsv`.
- Write the rule in [references/findings.md](references/findings.md).
- Re-export.

## Reading the decompiled C: pitfalls

- `unaff_retaddr` or `in_stack_000000xx` in a function means Ghidra lost track
  of stack arguments. Check the call site (`q callers`) for the real argument
  list before you trust any expression that uses them.
- Virtual inheritance: `PLAYER`/`PERSON` methods are often called through
  `*(*(this+4)+4)+4+this` (a virtual-base adjustment). The `this` inside a
  method reached through a secondary vftable (`vfN_offNNN`) is offset by NNN.
  Correct for that before you compare field offsets between functions.
- `CONCAT31(...)` and `uVar & 0xffffff00` are byte-sized bool returns. They are
  not real arithmetic.
- `random_below(n)` returns a value from 0 to n-1, so `random_below(41) + 160`
  gives 160 to 200.

## Status

Findings so far are in [references/findings.md](references/findings.md):
- The England competition set and its classes.
- The RNG.
- The people_db loading order and the player-block field order, which settles
  the version-145 block-length question in the `cm0304-data` skill.
- The database-size selection.
- The **rules that fill in missing or negative PA, CA and reputation at game start**.
- The `.mdt` match tables.

Open targets, in priority order:

1. Match engine core: `MATCH_PLAYER::action()` (`0092df20`) and its callers,
   `MATCH_BALL`, and the shot and goal resolution.
2. Player development during a season: `TRAINING_MANAGER` and the yearly CA change.
3. AI transfer valuation: `FULL_TRANSFER_OFFER` and `TRANSFER_MANAGER`, and the value field `+0x1c`.
4. The England league rules: what the `ENG_*` constructor fields mean (teams,
   promotion and relegation places, play-offs) and `eng_setup_fixture_rules`.
5. The second stack argument of `init_missing_ability_and_reputation`.
6. Comparing against the 4.1.5 exe, once it arrives from Windows: diff
   functions by name and size.

## Keeping this skill current

- Put new rules in findings.md and new names in the names TSV. When you learn
  a new technique or pitfall, add it to lessons.md.
- When a data-format question is answered from code, update the `cm0304-data`
  skill (format.md) too.
- Keep SKILL.md short. Add one changelog line per session.

## Changelog

- 2026-12-04: First version.
  - Environment: Ghidra 12.2, locally built mac_arm_64 natives, JDK 25.
  - Pipeline: RTTI, names, debug names, full export.
  - Findings: England comps, MT19937, people_db reader, the player block, and PA/CA/reputation initialisation.
- 2026-12-04: Match engine first pass: MATCH_PLAYER attribute layout (`+0x7bc + i`),
  CA-based match rating, `effective_attribute` formula, attribute accessor and
  consistency variation, engine constants block. Used to calibrate the 2D demo.
- 2026-12-04: Oracle and first verified port (plan M1): RNG, attribute chain,
  rolls, ball curve and integer square roots match the original on 10,000
  cases each. Corrections: RNG first draw after a twist, captain blend.
- 2026-12-04: Match engine second pass: home advantage (venue modifier), foul
  attempt, foul classes and the referee's card tables, cached attributes and
  roll getters, RANDOM::get behaviour for n <= 0. Ported into the 2D demo.
- 2026-12-04: Match recording: MATCH::pack/unpack, `match_<id>.pkm` archive
  bundled into the save, re-simulation replay, "Save match to file".
- 2026-12-04: Kick-off setup verified (plan M2 part 1): `setup_for_kickoff`,
  the functions it calls and `init_engine_constants` (34 in all) match the
  original (position pool, positions and penalty, cached values and rolls). Three more wrong-`this` calls found.
- 2026-12-04: Match archive checked on a 4.1.5 Chinese save: ring buffers,
  archive ids and the `.pkm` header confirmed. 4.1.5 Chinese exe decompiled
  to `copy/re/cm0304-4.1.5-chs`: MATCH::pack order unchanged; person
  references embed whole person records. All 47 `.pkm` in the save read to
  the end (seed, both squads, attributes) with `tools/cm0304_pkm.py`.
- 2026-12-05: Whole match runs in Unicorn (driver `008d88f0`); time units,
  pitch units (tenths of a yard), MATCH_MANAGER at team+0x444, `.tac` format.
  Ball flight ported (28 functions incl. `plot_bounce`, `plot_kick`); a loop in
  the original near the posts that never ends. Engine closure: 749 functions.
