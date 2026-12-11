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
`start.js` leaves these out. Its worlds may have no pools made. The quick
runner replays them right after start, in the order a Unicorn probe
showed: four notes, the home TACTICS, a note, the away TACTICS, three
notes. Without this step only the pool bytes differed. With it, the whole
state is equal. The full-engine path has the same gap in `start.js`, but
whole-state checks there start from the original's state after start.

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
