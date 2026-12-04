# Findings in cm0304.exe 4.1.0

All addresses are virtual addresses in the unpacked CD build (image base
0x400000). Each entry is marked:

- **confirmed:** read in the code and consistent with a second source (data,
  another function, the class tree).
- **code-only:** read in the code, not yet checked against data or play.

Rules are paraphrased here. The decompiled C stays in `copy/re/`.

## Program overview (confirmed)

- MSVC 7.1 C++. It uses MSVCR71.DLL and WSOCK32 (network play).
- 3,217 RTTI types and 4,186 vftables.
- After the pipeline runs, about 48,200 functions exist:
  - about 8,500 named from RTTI;
  - about 150 named from debug strings;
  - about 250 exported names.
- Daily simulation runs through `PROCESS` subclasses:
  - AWARD_MANAGER, CONTRACT_MANAGER and FINANCE_MANAGER;
  - INJURY_MANAGER, MORALE_MANAGER and REGENERATION_MANAGER (new young players);
  - SCOUT_MANAGER, TRAINING_MANAGER and TRANSFER_MANAGER;
  - WEATHER_MANAGER and MATCHDAY_MANAGER;
  - MATCH_SERVER and MATCH_SERVER_GAME.
- People are created in two weights:
  - `ACTUAL_*` (ACTUAL_PLAYER, ACTUAL_NON_PLAYER, ACTUAL_PERSON): fully simulated.
  - `VIRTUAL_*`: lightweight placeholders.
  - The database-size option picks which is which (see "people_db loading").
- `ACTUAL_PLAYER` inherits from both `ACTUAL_PERSON < PERSON` and
  `PLAYER < PERSON` (virtual inheritance), so it has several vftables: offsets
  0, 164, 176 and 188.

## Random numbers (confirmed)

- Class `RANDOM` is MT19937. `mt_seed` (`009748f0`) uses the standard
  init_genrand constant 0x6c078965; `mt_twist` (`009747a0`) uses 0x9908b0df.
- `RANDOM::get(n)` (`00974850`) works as follows:
  1. Take one output with the standard tempering.
  2. Mask it to 31 bits: `y`.
  3. Return `(y * 2n) >> 32`, which is uniform in [0, n).
- Unlike reference MT, it reads the state array from index 623 down to 0.
- `random_below(n)` (`009748c0`) is the wrapper used by game rules; there are 324 call sites.
- Seeds come from `rand()` after `srand(time)`, reduced modulo a global.
  Network play compares "random index" values between server and client
  (`MATCH_SESSION::play_match_to_time`), so a match is replayable from its seed.

## Competitions: England (confirmed from class names; details code-only)

- `eng_setup_comps` (`00887c80`, exported) creates these competitions, in order:

  | Order | Class | Notes |
  | --- | --- | --- |
  | 1 | `ENG_PRM` | |
  | 2 | `ENG_FIRST` | |
  | 3 | `ENG_SECOND` | |
  | 4 | `ENG_THIRD` | |
  | 5 | `ENG_CONF` | |
  | 6 | `ENG_FA_CUP` | |
  | 7 | `ENG_LEAGUE_CUP` | object size 0x120 (the others are 0x11c) |
  | 8 | `ENG_CHARITY` | |
  | 9 | `ENG_VANS_TROPHY` | only when the loaded depth is high enough |
  | 10 | `ENG_FA_TROPHY` | only when the loaded depth is high enough |

  The last two depend on a game-wide setting and a value returned by the
  `ENG_THIRD` constructor (thresholds 2 and 4).
- Every nation has the same six exported entry points: `<nat>_get_settings`,
  `_setup_comps`, `_setup_fixture_rules`, `_setup_transfer_rules`,
  `_setup_discipline_rules` and `_get_minimum_division_teams`. There are about
  40 nation prefixes plus `eur`, `inter`, `wc` and `wwclub`.
- `data/comps/*.cmp` covers only Belgium, France and Italy. England's rules
  live in this code.
- Each `ENG_*` constructor sets a few byte fields (for example ENG_PRM:
  `+0x6b=7`, `+0x6d=4`, `+0x6e=1`). Their meaning is not mapped yet.

## people_db loading (confirmed against the cm0304-data format)

- `DATABASE::load_people_db` (`00744b80`):
  1. Opens "people_db".
  2. Accepts version 0x60 or the current version.
  3. Calls, in order: `read_people_and_select_actual` (`0073bff0`), `00741750`,
     `00741350`, `00740f60`, `00727990`.

  This order matches the file: people, personData, playingData, staff data.
- **Database-size selection** (code-only, in `0073bff0`):
  - For each person, the loader computes `(nation[+0xa7] * 500 + nation[+0xbc]) / 20`
    and uses it together with the load mode at `DATABASE+0x100` (0, 1 or 2) to
    decide whether the person becomes ACTUAL or VIRTUAL.
  - Mode 2 loads everything.
  - One hard-coded id, `0x21ce`, is always loaded.

### Player block read order (code-only)

`ACTUAL_PLAYER::read_player_block` (`007674e0`) reads fields in the order
below. Some fields are read only when the file version is high enough. The
database is version 145 (0x91), so every conditional field below is present.
Object offsets are from the start of the ACTUAL_PLAYER object.

| # | Width | Object offset | Meaning (where known) |
| --- | --- | --- | --- |
| 1 | u16 ×5 | +0x0e, +0x10, +0x12, +0x14, +0x16 | reputation (current, home, world), **CA**, **PA** |
| 2 | u32 ×3 | +0x90, +0x18, +0x1c | playingData index (resolved to a pointer), unknown, estimated value |
| 3 | u8 ×2 | +0x28, +0x84 | |
| 4 | u16 ×3 | +0x0a, +0x0c, +0x08 | |
| 5 | u8 | in the virtual base | |
| 6 | u16, u16, u8 | +0x34, +0x36, +0x38 | |
| 7 | u8, u16, u16 | +0x29, +0x86, +0x88 | only if version > 59 |
| 8 | u8 | +0x85 | only if version > 43 |
| 9 | u32 | +0x20 | only if version > 47 |
| 10 | u8 flag | pointer at +0x40 | only if version > 82. If set, a sub-object (`0079e970`) follows |
| 11 | u32 | +0x8c | only if version > 100 |
| 12 | u8 flag | pointer at +0x2c | if set, a 0x1c-byte sub-object (`007904b0`) follows |
| 13 | u8 n | | then n × (u8 type; unless the type is 0xff, an object made by factory `0079ea90`) |
| 14 | variable | | a sub-structure read by `00792690` |
| 15 | u8 | +0x44 | forced to 0 when version < 43 |
| 16 | u8 flag | pointer at +0x30 | only if version > 121. If set, a `PLAYER_FORM` object follows (`00770860`) |

- Steps 1–9 always add up to 46 bytes after the type byte.
- After the player block, the person part is read: `00792e50`, `0075ad30` and
  `PERSON::vf3` (names and contracts; see the cm0304-data format).
- **Next step:** port the readers for steps 10–14 into `tools/cm0304_db.py`.
  The player block can then be parsed outright, instead of skipped by
  searching for the next name header.
- `ACTUAL_PLAYER` getters (primary vftable): slot 1 returns CA (+0x14),
  slot 2 PA (+0x16), slot 3 +0x12, slot 4 +0x10.

## Filling in ability, potential and reputation at game start (code-only)

`ACTUAL_PLAYER::init_missing_ability_and_reputation` (`00761600`) runs once
for each player when a game starts. It is called from
`DATABASE::init_person_missing_values` (`00729260`). The notation below:
`r(n)` = random_below(n), a value from 0 to n−1; `age` = the player's age at the
start date. Reputations are on a 1–200 scale here and are multiplied by 50 at
the end. Ability and potential are on a 1–200 scale.

### 1. Hidden-gem lottery

This applies only when `age < 25` and `PA < 150`:

| Chance | Result |
| --- | --- |
| 1/2000 | PA becomes −2 |
| otherwise 1/750 | PA becomes −1 |
| otherwise 1/1000 | PA becomes 0 (re-rolled below) |

### 2. Missing reputations

Missing values (outside 1–200) are derived from each other, from CA, and from
the nation's and club's reputation. Players without a club get a lower CA and
capped reputations.

### 3. Resolving PA

| PA value | Rule |
| --- | --- |
| −2 | 1 in 10: `160 + r(41)` (160–200); otherwise `160 + r(21)` (160–180) |
| −1 (or a rare reroll: PA above 140, CA below 170, `age < r(30)`, and `r(10010 − x) == 0`) | 2 in 3: `120 + r(41)` (120–160). Otherwise 1 in 20: `120 + r(81)` (120–200), else `120 + r(61)` (120–180) |
| 1–200 | Kept, except that a player aged 24 or under has a 1 in 25 chance of being re-rolled as if PA were 0 |
| 0, out of range, or re-rolled | Tier draw, below |

The tier draw:
1. Pick a tier: 1/100 gives `r(21)`; otherwise 1/2 gives `6 + r(6)`; otherwise
   1/2000 gives `1 + r(20)`; otherwise `4 + r(7)`. A tier outside 1–20 becomes `3 + r(10)`.
2. Set `PA = BASE[tier] + r(60) − 30`, where BASE is the static i16 table at
   `0x00d0e644`:
   `1, 5, 8, 10, 15, 20, 25, 33, 45, 65, 90, 110, 127, 135, 142, 149, 155, 161, 166, 171, 175`
   (tiers 0–20).

After any of these rules, PA is raised to at least CA and clamped to 10–200.

### 4. Missing CA

CA outside 1–200 is derived from PA and age: an amount that depends on random
draws and the age gap from about 20 is subtracted from PA. If the result is
1, there is a 9 in 10 chance of `1 + r(PA/5)` instead.

### 5. Final adjustments

- If CA is above PA, CA becomes `PA − r(40)` (at least 1–5).
- When `age` is below 13 or above 50 (a missing or invalid birth date), the
  function sets a new birth date: day `r(365)`; year = start year − 18 − r(15)
  by default. Some roles use other offsets: −17 − r(4), or −31 − r(8).

### Open point

A second stack argument shows up as `unaff_retaddr`. It is used in
`r(10010 − x)` and `(10000 − x)/200`, so it looks like a 0–10000 value
(possibly a reputation). Check it in the disassembly before relying on those
two terms.

## Match engine (partly confirmed)

- Classes, all deriving from `DATA_STREAM_CLIENT`: `MATCH`, `MATCH_TEAM`,
  `MATCH_PLAYER`, `MATCH_BALL`, `MATCH_PLAYER_ACTION`, `MATCH_INCIDENT`,
  `MATCH_STATS`, `MATCH_PLAYER_STATS` and `MATCH_REFEREE`/`LINESMAN`.
- Engine logic is mostly non-virtual. Entry points named from debug strings:
  - `MATCH_PLAYER::action` (`0092df20`, "No decision found");
  - `MATCH_BALL::plot_bounce` and `MATCH_BALL::set_coords_to_ball_player`;
  - `MATCH::process_tactical_change`;
  - `MATCH_SESSION::calculate_incidents` and `MATCH_SESSION::play_match_to_time`.
- **Lookup tables (confirmed):** the engine loads `data/tables/*.mdt` into
  global arrays. The files hold precomputed tables:

  | File | Loader |
  | --- | --- |
  | si_sqrt_table | `008cc0b0` |
  | setup_angle | `008cb750` |
  | distance_lookup | `008cb8b0` |
  | direction, speed_angle and speed_direction (one shared loader) | `008cba00` |
  | ball_at_feet_offsets | `008cbdd0` |
  | distance_angle | `008cbf40` |

  Parse the files directly; there is no need to recover how they were generated.

## Transfers (code-only)

- `ACTUAL_PLAYER::vf29` (`007c6910`) returns 0 and writes a reason code
  (seen: 1, 5, 6, 7, 10, 11) when a player cannot be moved or approached. It
  checks, among other things, a loan contract (dynamic cast to `LOAN_CONTRACT`)
  and whether the two clubs are the same. The meaning of each code is not yet
  mapped; match the codes to the UI text before using them.
- `SCOUT_DATA::create_data` (`00794830`) builds a scout's three ratings
  (each 1–200) from the scout's attributes, regional knowledge and `r(30)−15` noise.
