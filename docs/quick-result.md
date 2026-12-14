# Quick result (MATCH +8)

Stream P7-Q, 2026-12-11. Target: cm0304.exe 4.1.5. All addresses are 4.1.5.
JS port: `src/core/quick-result.js`, runner `src/io/quick-run.js`
(`quickResult(world)`), oracle `tools/match-oracle/quick_oracle.py`, test
`src/test/quick-result.test.js`.

## Where it starts

`0061a7e0` plays one fixture. When the MATCH byte at +8 is 0 it runs the full
engine (`00617380`, then `MATCH::start(0, 0)` and `MATCH::simulate`). When
+8 is set it calls `MATCH::start(0, 1)` (`008e01d0`) and then the quick
driver `008ddcf0` on the same MATCH. Two other callers reach the driver:
`006a4030`, and `MATCH::simulate` (`008e3100`) itself when +8 is set. The
JS simulate still refuses that branch (`simulate.js`, NotPorted); the
quick path does not need it.

`MATCH::start` with +8 set skips the pitch set-up (grid, stadium,
officials, ball, kick-off positions). The JS `start.js` already had these
branches.

## The driver 008ddcf0

Not in the deferred list of 16, but the path needs it, so it is ported as
well (`quickDriver`).

1. Sets +8 to 1 and clears bit 1 of the state word +0x6c8. Two flags (one
   per side) note a sending-off, used in the goal block later.
2. Until +0x6c8 has bit 8 (the match is over):
   - Draws how many minutes to play in this step (below 10), capped at the
     end of the period (+0x6b8 less +0x6b4). It also keeps the square of the
     current minute over 45, for the tactical-change test at the end.
   - Each minute: +0x6b4 goes up by one; each team's figures are rebuilt
     (`0095e6c0`); each team's effort for the minute is spent
     (`0095d000`). Then three tests, each on a randomly picked player
     (side drawn, then a slot of the team's on-pitch list +0x4cc):
     - injury: a draw on the player's +0xc00 against a draw below 1000; a
       hit puts him down (`0093e250`) and off (`0090c0f0`, how 5) and ends
       the step;
     - card: skipped half the time in competition kind 3 (+0x44). A draw
       on +0xbc8 against a draw below 1000 sends him off (`0090c0f0`, how
       2) and ends the step. Otherwise a second draw may book him
       (`0090f7e0`);
     - chance (`chance` in the port): each team's attack strength (+0x618)
       makes one draw, with the momentum word +0x6bc as a handicap. The
       winner attacks. A gate draw follows, then five draws below 3 that
       open up to five kinds of chance. Each kind compares an attacking
       figure with a defending one (team +0x5e4..0x60c). Then the shooter
       is picked (`00960480` mode 0), and his position, form and fitness
       give a shot figure. A keeper's save draw (+0x5f8) decides the
       goal. A goal picks the assist (`00960480` mode 1) or a defender to
       blame (mode 2), adjusts ratings, and calls the goal routine
       `008d6f00`, which ends the step.
     The draw global `0x00dbf11c` is written along the way; it is part of
     the compared state.
   - At the step's end: in a two-legged or extra-time tie (rules +0x38 bit
     0x20, period bit 0x20) a decided score ends the match at once with
     the outcome codes. When the period's last minute is reached:
     half time `008daf30`, full time `008db2a0`, extra time `008dbc20` or
     its end `008dc170`, and a shoot-out when +0x6c8 has bit 0x40000.
   - Unless the competition byte +0x30 is 0x13: both managers make a
     tactical change (`009712b0`) after a goal, card or injury, or else
     when a draw on the minute figure beats a draw below 1000.
3. At the end: each team's ratings (`0095ff40`), two record bytes per
   player (`00960340`, `00960440`), stats +0xe2 set to 90, and, if the
   match is over, the shown-condition update `008d1e30`.

### The shoot-out

The quick path runs its own shoot-out. It lines up both teams' takers
(`009643f0`), alternates the sides from +0x42690, and for each taker
compares a draw on his +0xc14 (plus a margin) with a draw on the facing
keeper's +0xbe4 (`008f74b0`). Each kick adds a MATCH_STATS record (kind
7 scored, 8 missed) at the minute's tick count (`008d22f0`). The loop
stops when one side cannot catch up; with both lists used up it goes on
kick by kick. `008dc7f0` closes it.

## The 16 functions

| address | port | what it does |
|---|---|---|
| 0095e6c0 | teamStrength, playerShare | rebuild a team's minute figures from every player on the pitch: base from attributes, by position, scaled by form and reputation draws, by fitness, by goal margin, by condition (+0x800); sums into the team |
| 00960480 | pickPlayer | pick a player for a chance: shooter (mode 0, highest draw), assist (mode 1), defender to blame (mode 2, lowest draw, one in five) |
| 0095ff40 | rateTeam | ratings at the end: base value, the seven parts below, then goals, assists, clean sheets, result and condition adjustments (`00905e40`) |
| 008fe8e0 | ratePasses | passes tried / completed / key (record +0x32..+0x34), team totals |
| 008fef20 | rateTackles | tackles (record +0x35..+0x37) |
| 008ff3f0 | rateShots | shots and on target (record +0x30, +0x31); MATCH +0x5ec4 is set to 1 around the set-piece taker query (`00963090`) |
| 008ff6e0 | rateCrosses | crosses (record +0x38..+0x3a) |
| 008ffc50 | rateFouls | fouls (record +0x16), for his team and against the other |
| 008ffdf0 | rateOffsides | offsides (record +0x18) |
| 00900010 | rateChances | chances made (record +0x15), rating part halved for non-keepers |
| 00960340 | recordByte13 | record +0x13 from two draws |
| 00960440 | recordByte15 | record +0x15 from a draw on the team |
| 0095d000 | minuteEffort | spend each player's energy for the minute (`008c5f90`) |
| 0095cfb0 | oneKeeperLine | whether the team has a single player on the keeper line |
| 008d22f0 | minuteTicks | the tick count a minute stands for (MATCH_STATS time) |
| 0095e5f0 | drawT | a team's logged draw (through its MATCH +0x62c) |

Counts scaled by minutes: a player who did not play the whole match has
his counts scaled by the minutes in his record (+0x20, +0x21, the minute
he came off at +0x1f against 90 or 120, or +0x1d).

## Where the decompiled C was wrong

Checked against the disassembly (`disasm.py`):

- `0095e6c0`, condition factor: the C drops a subtraction. The factor is
  8000 less a scaled difference from the condition at +0x800, with a floor
  of 5000.
- `0095e6c0`, one field is scaled twice in a row (two separate ftol).
- `008ddcf0`: the MATCH_STATS record append (`008c2520`) is called with ecx
  = MATCH +0x90, not 0. The blame pick (mode 2) runs on the defending team.
- `008ddcf0`, kind of chance: the C mixes up which of the five draws opens
  which kind. The flags are bytes at esp+0x10..0x15 written while an
  argument is pushed (the offsets are 4 off). The fifth kind also opens
  when no draw was zero.
- `008ddcf0`, red card: the side flag set depends on the team's +0x26 byte.
- `00960340`: no use of a leftover register; the value is a plain sum.
- Float steps (`_ftol2`) are hidden as calls in the C. The constants are
  read from the image at run time (`f64` in the port), never written in.

## Oracle and checks

`quick_oracle.py run` builds each match's kick-off in Unicorn
(`replay_pkm.Replay.build(start=False)`), sets +8, and saves the world
(`kick.json.gz`, whole_js state format plus the kits the club stand-ins
serve). Then it runs start(0, 1) and the driver, and records the changes
after each (heap to its end, globals, stand-in area) and every draw
(return address and bound) in `orig.json.gz`. The output is in
`copy/quick/<key>/`, not in git.

`src/io/quick-run.js compareQuick` loads the kick world, runs the JS, and
compares the whole state after start and after the driver byte for byte.

### STRING pools during start

`MATCH::start` also builds and drops a few STRINGs that only touch the
world's STRING pools: eight debug notes on its stack, and per team a stack
TACTICS (`008beab0` / `004014b0`) inside `009640e0` with three name strings.
P7-Q2 moved these into `start.js` itself (`debugNote`, `tacticsNames`, at the
addresses noted there), so start's state is now equal on the full-engine
path too. The quick runner no longer has a stand-in for them.

The full-engine checks had not seen the gap because the pools sit in heap
made before the MATCH. The kick-off and world comparisons treat that heap
as database memory and do not compare it. On 222-1051 the original changes
7268 bytes there during start, and the port before the fix changed 1. After
the fix, the pool runs are equal.

### Per-function cases (P7-Q2)

`tools/match-oracle/groups_p7q.py gen` builds the 12 kick worlds in Unicorn,
snapshots them after start and after the driver, and writes cases for each
of the 17 functions into `copy/quick-fx/<group>.json.gz`. A case lists its
writes, the call, the changes (heap, image, stand-ins), and the return
value. Draws are placed by untempering the RANDOM state, which puts a draw
exactly on a boundary.
`src/io/quick-run.js compareCases` replays a case on the port.
`groups_p7q.py reads` records the original's reads for a sample.
`tools/match-oracle/quick_readcheck.js` checks that the port reads nothing
more.

## Status (2026-12-11, hand-back of P7-Q)

- Whole run: 253 distinct kick-offs (12 saves, 240 picked half cup ties and
  half other matches, plus the 11 composed new-N matches and 222-1050/1051)
  are equal byte for byte after start and after the driver, with the same
  draws. This includes 3 matches with extra time and 2 shoot-outs.
- Blocks of the port never entered over these runs: 55
  (`tools/match-oracle/quick_cover.js`). These are mostly rare positions in
  `pickPlayer` and `chance`, and module glue.
- Mutation (`tools/match-oracle/quick_mutate.js`, every 7th of the first 645
  of 2330 mutants): 79 killed, 14 alive.
- Not yet fn-verified: no per-function fixtures, no read check, coverage
  and mutation incomplete. Version gates: none in these 17 functions.

## Status (2026-12-11, hand-back of P7-Q2)

- Port fixes:
  - The bonus draws of 008fe8e0, 008fef20 and 008ff6e0 take
    their byte sum unsigned (`movzx` at 008fed19, 008ff1c8, 008ffa24).
    Before the fix the port signed it. Attribute bytes below 0 showed the
    difference.
  - Five reads were made lazy, as the original reads them: the products
    in `playerShare`, `played` (+0x8a6 first), `oneKeeperLine` slot by
    slot, `pickPlayer`'s keeper-line and +0x854 tests.
- Per-function cases: 27 groups, 6940 cases in `copy/quick-fx` (12 kick
  worlds, at start and at the end). All are equal on the port
  (`src/test/quick-result.test.js` runs them).
- Branch coverage, whole runs and cases together: every block of the 17
  is entered except:
  - `drawM`'s throw, a port-only guard;
  - `chance`'s `s2c < s20` sides of the scorer's bonus draw. These are
    reachable only with both values below 0 (the draw at the end of the
    five kinds returns early otherwise). `q7-neg-team` aims at them, but
    coverage has not been rerun on it.
- Read check: 880 sampled cases, 0 extra reads (`quick_readcheck.js`).
  The reverse control on `played` reports 12.
- Version gates: none in the 17.
- Mutation: 2350 mutants (`quick_mutate.js`). The first pass
  (`--fx-quick`: the function's own groups and 80 cases of each driver
  group) covered 0-539 and 1175-1496, 862 mutants:
  - 792 killed, each with its case.
  - 70 alive, with verdicts in `copy/quick-mut/verdicts.tsv`:
    - 56 argued equivalent, with the line;
    - 7 killed in a second pass (all cases, then whole runs) in a fresh
      process, by the new edge groups;
    - 7 open: 447, 452, 522, 523, 531 and 533, which need cases on exact
      boundaries, and 481.
  - The planted shoot-out mutant (`r1 > 5` to `>=`, number 1879) is killed
    by q7-shoot#2 in a fresh process.
  - Not yet run: 540-1174 and 1497-2349.

## Status (2026-12-11, hand-back of P7-Q4, part)

The 17 rows stay `ported`. This stream fixed the mutation harness and redid the first pass, but did not finish it.

Harness fixes:
- `quick_mutate.js` no longer keeps every mutant's module tree alive. Each mutant takes milliseconds to about 50 s, and the process stays at 2.5–4 GB. Before, an alive mutant took 50–57 minutes and the process used 6 GB.
- `compareCases` (`src/io/quick-run.js`, option `beyond`) now tracks writes past the heap end, past a stand-in's end, and outside heap, image and stand-ins. It reports them and clears them. Before, such writes stayed in the cached base world and caused false kills in later cases, so all P7-Q2/Q3 first-pass kills are distrusted. A planted stray write is reported (reverse control).
- Before any mutant runs, case bases are now built with the unmutated source.
- A mutant that runs longer than `--max-ms` is marked unresolved.
- `quick_mutcov.js` records which mutant positions each case reaches, using V8 block coverage. The optimizing tiers must be off: inlined helpers otherwise read as not run. `quick_mutate.js --cov` runs a mutant only on the cases that reach it. A mutant that survives that subset still needs a fresh-process run on the full set (`--only N`) before it counts as alive.
- `quick_hunt.js` searches the port for inputs that tell a survivor apart from the unmutated port. `groups_p7q.py hunt` turns those inputs into original-generated cases.
- `quick_kickcheck.js` checks the engine worlds at kick-off against the original and flags worlds older than `src/core/start.js`.

Results so far (current numbering, 2,271 mutants):
- Mutants 0–1605, coverage-selected first pass: 1,465 killed, each naming its case (`copy/quick-mut/q4/p1-*.txt`). 20 sampled kills (18 case kills and 2 whole-run kills) were each re-run in a fresh process, and all 20 still fail (`copy/quick-mut/q4/sample-rerun.txt`).
- The 141 first-pass survivors are not yet confirmed. Most have a draft equivalence reason in `copy/quick-mut/q4/manual.tsv`. The main kinds:
  - a mask with bit 0 added (k → k|1) where an earlier `f & 1` test has already left that bit clear;
  - a boundary mutant on a clamp that stores the boundary value anyway.
- The 17 non-equivalent survivors are 612, 613, 670, 792, 909, 912, 936, 938, 1012, 1086, 1478, 1479, 1484, 1495, 1498, 1565 and 1568. Their distinguishing inputs are in `copy/quick-mut/q4/hunt1.json`, but the `q7-hunt1` group has not been generated in Unicorn yet.
- Mutants 1606–2270 have not been run.

What is left:
- Generate `q7-hunt1`.
- Run the first pass on 1606–2270.
- Rebuild `cov.json.gz` with the fixed tool.
- Confirm every survivor in a fresh process on the full set.
- Run the read check on `q7-hunt1`.
- Write `copy/quick-mut/verdicts.tsv`.
- Regenerate the engine worlds.
