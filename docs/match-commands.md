# A human manager's commands during a match (P6-O1)

How the original 4.1.5 exe takes the human manager's in-match changes into its engine, and how the port does the same.
Addresses are 4.1.5 (Chinese edition). Names in brackets are ours.

## 1. The path in the original

The match a human watches is not changed in place. It is replayed.

1. **The session pre-plays the whole match.** A match with a human club is played by a `MATCH_SESSION`.
   - `calculate_incidents` (`005b0ac0`) rebuilds the match from the session's archive (`rebuild_match` `005ac750`: a new MATCH, then MATCH::unpack), starts it (`MATCH::start` with `(0, 1)`) and plays it to the end with `005aec90`.
   - `005aec90` keeps, after each engine step, a **stop list** (session `+0x48`, `MATCH_STOP_TIME` entries). An entry is written whenever MATCH `+0x5ee8` is non-zero after the step:
     - tick: MATCH `+0xb0` after the step;
     - type: 5 when `+0x5ee8` is 1 and MATCH `+0x6c8` has bit 3, 1 when it is 1 otherwise, else the value of `+0x5ee8` (2 or 3);
     - the two teams' byte `+0x5a0` (set when a man of that team goes down or is sent off: `dismiss.js`, `player-down.js`), cleared after reading;
     - for type 1, bit 17 of `+0x6c8` inverted.
   - In real matches type 1 is half time, type 5 full time and type 2 every restart (about 210 a match).
   - The screen then shows the match by playing a rebuilt copy up to the display time (`play_match_to_time` `005adf60`). The session checks the random index at each time against the pre-played one.

2. **"Tactics" waits for a stop.** The controller shows "Waiting" on the team's tactics button (`0059ec30`, settings `htbp` / `atbp`). The tactic-edit session is marked as requested (its `+0x30` = 2).
   - While the display advances, `005ae370` walks the stop list. At an entry of type 1 or 5 reached exactly, or of type 2, it halts the display if an edit session is waiting (`005ad300`), and sets session `+0x83`.
   - `005ad190` also opens the screen by itself: a type 1/2/5 stop whose home or away `+0x5a0` byte is set opens that club's edit session (the user's injured player, web-ref §10).
   - The session's current time `+0x64` is the stop's tick.

3. **Confirming the screen makes change records** (`005c02b0`). Every record gets tick = session `+0x64` and side = 1 when the edited club is the MATCH's away team, else 0. Records, in this order:
   - kind 2 `PLAYER_TACTICS_CHANGE` (0x64 bytes): for each role slot 0..10 whose PLAYER_TACTICS was edited (`008bc700`), the slot and the whole PLAYER_TACTICS;
   - kind 3 `TEAM_TACTICS_CHANGE` (0x20): when the team instructions were edited (`008bc820`), the TEAM_TACTICS (a 32-bit and a 64-bit word);
   - kind 4 `SUBSTITUTION` (0x14) / kind 6 `PLAYER_INJURED` (0x14): from the screen's substitution list, in its order. An entry with a man coming on is a substitution (squad index off at `+0x10`, on at `+0x11`); an entry without one is kind 6 (the man leaves, no replacement);
   - kind 5 `TACTIC_ROLES_CHANGE` (0x84): when the captain or set-piece takers were edited (`008bea90`).

4. **The records enter the match** (`005b11e0`, `005b1040`). The session deletes its MATCH, rebuilds it, then `008df590`:
   - removes that side's records whose tick is at or after the new tick (`008d6930`, walking from the end);
   - appends the new records to the MATCH's change list (`+0x4276c`);
   - packs the MATCH into the session's archive, starts it again and runs `calculate_incidents`.
   - So the records are ordinary archive input from then on: the same change log at the end of the `.pkm` that saved matches carry.

5. **The engine plays them** (all already ported and verified for archived human matches):
   - `008e2840` (outer-late.js `playChanges`) runs on steps where the clock is stopped and MATCH `+0x6c8` has bit 0x40000 (simulate.js `clockStopped`). It plays every record whose tick is MATCH `+0xb0`, for a side whose manager has `+0x878` bit 0.
   - `008df600` (`processChange`) does each kind: role slot set and the grid redone, the team words copied, the substitution (subs left `+0xd48` minus one, the newcomer placed, his condition set), the roles and captain, the injured man off.
   - After any record, both sides' mentality (`0096af40`), formation grids and instructions (`0096cb00`) are redone, and the substitution events are raised.

6. **A human side differs from an AI side only by MATCH_MANAGER `+0x878`** (bit 0; bit 1 also gates some code). The port keys every difference on it:
   - the AI's own change routine `009712b0` returns at once;
   - mentality limits by the chosen mentality (mentality.js);
   - instructions come from the TACTICS roles (team-instructions.js);
   - set-piece takers come from the tactic (restart-taker.js);
   - several action and pass rules (action.js, pass-choice.js, simulate.js);
   - `MATCH::start` installs the random-draw log (start.js, `+0x4317c` index) when either side is human.
   - A new match makes a side human by setting `+0x878` in its archive.

7. **No shouts.** 03/04 has no touchline shouts: no such strings, panel or record kind exist in the exe.

### Team instructions

The in-match team instructions panel (`TEAM_INSTRUCTIONS_PANEL` `005c1950` / `005c1c90`) edits runs of the TACTICS 32-bit word at `+0x3ba` (manager `+0xcaa`). Each run keeps exactly one bit. Value names follow `008bdde0`; the identifiers are ours.

| Group | Widget | Bits |
| --- | --- | --- |
| passing | ctss | 1 mixed, 2 short, 4 direct, 8 long |
| focus | cfps | 0x10 mixed, 0x20 both flanks, 0x40 left, 0x80 right, 0x100 middle |
| tackling | cttk | 0x200 normal, 0x400 easy, 0x800 hard |
| closingDown | ctpr | 0x1000 stand off, 0x2000 own half, 0x4000 always |
| offsideTrap | ctof | 0x8000 no, 0x10000 yes |
| counterAttack | ctca | 0x20000 no, 0x40000 yes |
| menBehindBall | ctmb | 0x80000 no, 0x100000 yes |
| mentality | ctme | 0x200000 normal, 0x400000 ultra defensive, 0x800000 defensive, 0x1000000 attacking, 0x2000000 gung-ho |
| marking | ctzm | 0x4000000 zonal, 0x8000000 man |

Individual instructions (the player instructions panel) are runs of the two 64-bit words of each PLAYER_TACTICS, `+0x3c` and `+0x44`. Their value names are in `008befa0`. The runs are those `TACTICS::read` keeps to one bit (unpack.js `FIX_3C`, `FIX_44`).

The deferred S1 functions and ledger `todo` rows are not on this path. The path is UI and session code (`005xxxxx`, not part of the engine) plus functions that are already ported: unpack's change-log reader, `008e2840`, `008df600`.

## 2. The port

- `src/io/match-commands.js`:
  - `teamState` reads what the tactics screen shows;
  - `buildRecords` turns a batch of commands into the records `005c02b0` would make, in its order (one record per edited slot, one for the team word, one for the roles);
  - `appendLive` does `008d6930` + `008df590` on the live match;
  - `packRecords` writes the archive bytes;
  - `stopAfterStep` is `005aec90`'s stop entry.
- `src/io/engine-world.js` liveMatch:
  - `doc.stops` rows;
  - `holdAt(side, frame)`: go to the loop head after a stop and stay there;
  - `commitAt(side, commands)`;
  - `releaseHold()`;
  - commits are played again after a rewind.
- `src/ui/engine-driver.js`: worker messages `hold`, `commit` and `release`; `driver.commands`.
- `src/ui/commands.js`: the API for the page (its head documents it).

**Live append versus rebuild.** The original rebuilds the match from its archive and replays it to the stop. The port appends the same records to the live match at the stop.
- This gives the same match: nothing reads the records before their tick, and the replay up to the stop is the same one.
- It is checked: the live path and the archive path give the same loop-head rows and the same MATCH_STATS (src/test/match-commands.test.js).

## 3. Verification in Unicorn

Each check works the same way:
1. `tools/match-oracle/command_make.js` takes a real archive with a human side. The port plays to the stop, builds the records, appends them, packs the change log into a new `.pkm`, and plays the live match on.
2. `tools/match-oracle/command_inject.py` has the original replay that `.pkm` in Unicorn: `whole_js.py run` and `pre`. Feeding the archive is the original's own way in (step 4 above).
3. `src/io/match-run.js --pkm` then compares the original's loop-head fingerprints and whole-memory checks with the port, built from the same `.pkm`, bit for bit.

Results are in the plan's progress log (P6-O1 row).

## 4. Before kick-off (P6-I1)

The original does not send pre-match choices as change records. The human's
choices are the club's own team selection and TACTICS, and the match is
built from them:

- `008e97c0` (the match build) calls `MATCH_TEAM::create_squad` (`00964720`)
  for each side. The MATCH_MANAGER is set up from the club's manager
  (`00972580`: `+0x878` from the human/AI test, the TACTICS at `+0x8f0`), the
  squad is filled in selection order, and `MATCH::pack` writes the result
  into the archive the session replays.
- So a pre-match change is part of the archive. In the port the human
  side's TACTICS team word (`+0x3ba`) is patched in that side's team block
  (`compose.js` option `teamWord`), and the kick-off is built from the
  archive again (`src/ui/play.js prematchRebuild`). The RNG order is the
  archive's own: nothing extra is drawn.
- The starting eleven and positions are not done yet. Squad index is the
  tactic slot (`kickoff.js setupForKickoff`: `+0x830` = index, `+0x831` = the
  role for index < 11). `create_squad` also averages the players' `+0x858` /
  `+0x85c` into the team's `+0x42c` / `+0x430` (starters in full, the bench
  halved, divided by `(n - 11) / 2 + 22`). The starting value comes from
  `004290d0`: 150 when the team has no league row (`+0x43e` = 0), otherwise
  a value derived from the competition's table that the archive does not
  hold. Moving a man between the eleven and the bench changes the average,
  and the archive alone does not fix it exactly (2–3 candidate starting
  values), so the page keeps those changes on screen only.

Checked in Unicorn: a new match with the human home side and four team
instructions changed before kick-off (`tools/match-oracle/play_verify.js
--team-word`, then `command_inject.py`). The original and the port were equal
at every loop head (35,714) and in every whole-memory check. The same match
without the change diverges from loop head 3 on.

## 5. New matches in the page (P6-I1)

- `tools/match-oracle/play_pool.js` writes `copy/ui-build/play-pool.js`:
  - the pre-match world (the same for every save; the saves differ only in
    kits);
  - per save and competition, the clubs and every pair `compose()` accepts.
    The groups are Champions League and FA Cup (no league table is
    needed), plus league derbies;
  - the source archives, each save's kits and competition records.
- The start screen lists, for the home club, only the opponents it can meet.
- The engine worker builds the match itself (`engine-driver.js workerMain`
  with `world.compose`, `src/io/new-match.js buildDoc` = `compose.js` +
  `kickoff-build.js`, the body `match-world.js buildFromPkm` also uses).
  The player's side has a human manager.
- Checked: the page's build equals the node path byte for byte
  (`play_pool.js --check`, `src/test/new-match.test.js`, and in Chromium the
  memory hash of two pairings). A new match with a substitution, Mentality
  Attacking and Passing Long at a stop was equal to the original in Unicorn
  at every loop head (35,223).
