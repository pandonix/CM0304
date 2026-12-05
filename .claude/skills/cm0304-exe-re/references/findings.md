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

### Match RNG (confirmed)

- `MATCH::rand_logged` (`008bca20`) draws `random_below(n)` and reports the
  value to the match's random-index logger (used for network sync).
  `MATCH::rand_range_logged` (`008bca50`) returns a value in [low, high).
  Engine code uses these two, not `random_below` directly.

### MATCH_PLAYER layout (confirmed from constructor, loader and getters)

- The constructor `008e9df0` embeds a `PLAYING_DATA` object at `+0x7b0`.
  `PLAYING_DATA` keeps the 65 attributes as bytes at `+0x0c`, in database order
  (PLAYING_DATA::vf3 `007195b0` reads them; it reorders a few only for file
  versions below 102, so not for the shipped version 145). In a MATCH_PLAYER,
  attribute *i* of the cm0304-data `ATTRIBUTES` list is therefore at
  `+0x7bc + i` (finishing `0x7ca`, consistency `0x7f5`, pace `0x7ef`).
- `init_from_player` (`008fc810`) copies, from the ACTUAL_PLAYER virtual getters:
  `+0x80c` CA (plus an optional small form bonus), `+0x810` PA, `+0x806/0x808/0x80a`
  reputations, and three 0–10000 values at `+0x800/0x802/0x804` (default 10000;
  `+0x802` behaves like condition/fitness).
- `+0x74` is the side index (0 or 1) used to pick team arrays; it is not by
  itself a home-advantage switch.

### Match rating and effective attributes (code-only, structure confirmed)

- At kick-off, `setup_for_kickoff` (`008fcd10`) turns CA into a match rating:
  optionally blended with a team value as (team + 4·CA)/5, plus the engine
  constant at `MATCH+0xa0da4` (set to 100 by `init_engine_constants`), then
  `rating = 100 + that/2`, i.e. about **150 + CA/2**. A second, condition-aware
  rating at `+0x8a4` is `rating/4 − (10000 − condition)/200 + 150` (before the
  halving). A different branch (a match-object flag, meaning not yet known)
  uses `3·CA/4 + 25` instead.
- `effective_attribute` (`008ee0b0`, args: attribute index, flags): for attribute
  indices **12–36** (crossing … technique, which includes the GK technical
  attributes, anticipation, decisions, one-on-ones and positioning) it returns
  **(rating + 2·attribute) / 10**. Flags can swap in the condition-aware rating,
  or average both. Every other attribute (position ratings, feet, flair,
  teamwork, work rate, physical and hidden attributes) is returned raw.
  - Consequence: for these attributes one attribute point is worth +0.2 and one
    CA point +0.05, so a CA gap of 4 equals one attribute point. CA dominates;
    the attribute value mostly sets a player's profile. The remake models this
    as attribute + (CA − ref)/4 before its own calibration curve.
- `attribute_with_modifiers` (`008ee170`, args: attribute index, flags) is the
  general in-match accessor. It calls `effective_attribute`, then applies a
  response curve chosen by flags (×2, x³/200, x²/13, ×3/2, +5, /2+10, /2+5),
  and adds modifiers chosen by flags (the per-match variation `+0xb34`, and
  fields `+0xb3c … +0xb88`), summed, divided by 40 and clamped to about ±10.
  Callers ask for acceleration, pace, strength, stamina, jumping, dirtiness,
  balance, finishing, crossing, heading and others; mapping each caller to an
  action is the next step.
- `roll_by_rating` (`008edf90`): picks a base value by action type; if
  `rand(1000) < rand(rating²/200)` the result is in the upper half of the base,
  otherwise anywhere in [0, base). A higher rating makes good rolls likelier.

### Consistency (code-only)

- In `setup_for_kickoff`: the player gets a per-match variation `+0xb34` when
  `rand(consistency) < rand(27 − consistency)` (so low consistency triggers far
  more often). Its size is `rand(80)` bounded by rating/10 and rating/2;
  otherwise it is 0. `attribute_with_modifiers` adds 2·`+0xb34` before dividing
  by 40 for some flags. The sign and which actions use it are not traced yet.

### Engine constants (code-only)

- `init_engine_constants` (`009598d0`) fills a block at `MATCH+0xa0d90…+0xa0f48`
  with tuning values that depend on an engine/version number at `MATCH+6`
  (branches for about 0xc9–0xda). Examples: `+0xa0da4 = 100` (rating offset),
  `+0xa0da8 = 133`, `+0xa0d94 = 50`, `+0xa0dac/+0xa0db0 = 5000 or 5500`
  (copied per player at kick-off, by shirt number up to 10 or above). The
  meaning of most fields is still open.

### Kick-off setup (confirmed by the oracle, 2026-12-04)

Ported and compared with the original on 10,000 cases (plan M2, part 1).

- `setup_for_kickoff` (`008fcd10`) takes the MATCH, the shirt slot (0..10
  start, 11 and up on the bench) and a home flag. It runs once per player.
- **Attaching to the match** (`008bccc0`): in a full match (MATCH+8 == 0)
  the player gets a position history from a global pool at `0x00ed7834`
  (pointers to 0x10684-byte buffers; one is free again when its byte
  +0x10680 is 0; the array grows 40 at a time). The pitch size comes from
  the match info block (MATCH+0x7c, +8 length, +0xc width).
- **Condition** (+0x80c): blended 4:1 with the club value at +0x7de unless
  club flag +0x878 bit 0 is set. In a full match the engine constant at
  MATCH+0xa0da4 (100) is added, then the value is halved and 100 added.
  In an incidents-only match it becomes 3/4 of itself plus 25.
- **Relationship table** on the person (count +0x388, entries of 0x14
  bytes at +0x390: type, value at +2, id at +4). Types 3/4 name a team
  (team+0x440), types 1/2 a club (club+0xc) or a person (+0xc). Kick-off
  copies the values for the player's own and the opposing team or club to
  +0x774..+0x77b. The teams have a table of the same shape (count +0x2d,
  entries at +0x34) that names players.
- +0x77c and +0x780 start at -50 / +50 when MATCH+0x94 is set, then add the
  team value at +0x2c and the two team relation values: the opposing
  team's for +0x77c, the own team's for +0x780.
- +0xbfc (kept to 1..30) starts from the player's value and moves with
  +0x860, the relationship bytes and the own team's relation values.
- **Stats line:** +0xc60 points into the MATCH stats block (MATCH+0x90) at
  side × 0x688 + slot × 0x40 + 0x668; +0xc64 at side × 0x688 + 0x5a0.
- In an incidents-only match the starting goalkeeper (position bit 1) is
  stored at MATCH+0x423e8 + side × 4.
- **Tactical role** (`008f8280`): the club holds 11 role records of 0x52
  bytes from club+0x91c; slot +0x831 picks one (above 10 means 0). The record
  gives the main and second position words (+0x882, +0x884) and four
  instruction words (+0xc68..+0xc74).
- **Positions:** the position word has one bit per line (1, 2, 4, 8, 0x10,
  0x20, 0x40) and one per side (0x80..0x800); 0x1000 adds a free role. The
  bytes +0x7bd..+0x7c7 rate the player in each. `update_position_penalty`
  (`008ea390`) sets +0xb5c, the out-of-position penalty, from those ratings
  (the second position adds half). It also books the match time since its
  last call into one counter per line (+0xb68..+0xb80) as elapsed × 1.5 /
  480, using floating point. For a bit-4 role it books that time twice.
- **Cached values** (`refresh_cached_attributes`): five mental values
  (+0x354..+0x364) move towards the captain's by the captain's +0xbfc / 50
  into +0xc38..+0xc48. +0xb58 depends on the captain and on the
  relationship values between player and captain in both directions. The
  function reads the captain without a null check, so a team always has
  one at kick-off. Then two random rolls run: `008f7410` sets +0xb44 (only at
  kick-off) and +0xb40 (-100..100); `008ea020` sets +0xb88 (0..100). Both
  draw many times from the match RANDOM, and the number of draws depends on
  the state, so a port must follow the branch order exactly.
- **The decompiler shows the wrong `this`** for these calls: the
  team relation lookups in `setup_for_kickoff` (they run on teams), the club
  value in `008f7410` (team+0x444), and the second tie score in
  `008c34b0`/`008c35b0` (the opponent's). See lessons #9.

### Not yet found

- Shot, save and goal resolution; tackle and foul rolls; card thresholds; the
  home-advantage mechanism. Trace callers of `attribute_with_modifiers` by
  attribute (finishing 14 + one-on-ones 31 + reflexes 33 → shots; tackling 21,
  dirtiness 54, aggression 58 → fouls).

## Transfers (code-only)

- `ACTUAL_PLAYER::vf29` (`007c6910`) returns 0 and writes a reason code
  (seen: 1, 5, 6, 7, 10, 11) when a player cannot be moved or approached. It
  checks, among other things, a loan contract (dynamic cast to `LOAN_CONTRACT`)
  and whether the two clubs are the same. The meaning of each code is not yet
  mapped; match the codes to the UI text before using them.
- `SCOUT_DATA::create_data` (`00794830`) builds a scout's three ratings
  (each 1–200) from the scout's attributes, regional knowledge and `r(30)−15` noise.
