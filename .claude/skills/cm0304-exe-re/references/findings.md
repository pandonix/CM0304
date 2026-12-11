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
- **Quirk (confirmed by the oracle):** the twist sets the read index to 625,
  not 624. The next draw decrements it to 624 and reads the index cell
  itself, so the first value after every twist (and after seeding) is the
  tempered number 624. Each block therefore yields 625 draws: that constant,
  then state[623] down to state[0].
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

- Correction to the accessor: the flag-selected modifiers are a **penalty**.
  The function returns `max(1, curve − modifier)`. So the per-match variation
  `+0xb34` (consistency) always makes a player worse, and `+0xb40`/`+0xb58`
  (captain influence) work as bonuses because they enter with a minus sign.
- Correction (confirmed by the oracle): with flag 0x100000 the result is
  `((50 − w)·own + w·captain) / 50`, where `captain` is the **captain's own**
  value for the same attribute and flags (without 0x100000) and `w` is the
  captain's `+0xbfc`. The decompiler shows the recursive call on `this`;
  the disassembly loads the captain into ecx (`008ee559`).
- The penalty clamp is `[min(−10, ⌊(−10 − curve)/8⌋), max(10, ⌊(curve + 10)/8⌋)]`;
  with flags 0xd000 the upper bound is at least `+0xb5c / 10`.

### Ball flight curve (confirmed by the oracle)

- A 0x4c-byte CURVE object steps a cubic Bezier by forward differencing in
  1/16384 units: `0094c500` init (start, end, bend, steps), `0094bb80`
  coefficients, `0094c7b0` one step, `0094bc60` next segment (the control
  polygon is reflected about the end point). Bend 0 is a straight line.
  The control points sit at a third and two thirds of the way, pushed
  sideways by 4/3 of the bend.
- `008c64d0` is the rounded length of a vector (11-bit restoring square
  root of dx² + dy² as uint32); `008c6560` the rounded square root of a
  uint32.

### Cached attributes and contests (confirmed)

- `refresh_cached_attributes` (`008f8390`) calls `attribute_with_modifiers`
  once per attribute and caches the result on the MATCH_PLAYER, e.g. finishing
  `+0xbc4`, heading `+0xbe8`, long shots `+0xc0c`, crossing `+0xbc0`, passing
  `+0xbbc`, tackling `+0xbdc`, decisions `+0xb90`, reflexes `+0xbe4`, handling
  `+0xbe0`, penalties `+0xc14`, set pieces `+0xc10`, strength `+0xbb8`
  (curve "/2 + 10"), dirtiness `+0xbc8` (raw), aggression `+0xbb4`. Finishing
  uses the "×2" curve, decisions "×3/2".
- In-match contests roll on the cached values: small getters such as
  `roll_finishing` (`008e9960`) return `rand(cached + 2)`; the engine compares
  one roll against another (or against a fixed `rand(n)`).
- `RANDOM::get(n)` multiplies a 31-bit draw by `2n` and keeps the high word:
  for n > 0 it returns 0..n−1, for n = 0 always 0, for n < 0 a value in
  n..−1 (never 0). Several card rolls rely on this, because their size goes
  to zero or below for strict referees.

### Home advantage (code-only, structure confirmed)

- `MATCH_TEAM::create_squad` (`00958510`; the constructor is `00959160`) sets
  flag `+0x26` = "this is the home team": the team `MATCH_STADIUM::setup`
  (`00959310`) returns as playing at its own ground, none at a neutral venue (used
  that way by the team-mentality code, which raises the home side one notch).
- At kick-off (`setup_for_kickoff`) every player gets a venue value `+0xb38`;
  the accessor subtracts `round(b38 / 40)` from the cached value (flags with
  0x4000 or 0x100: technical and mental attributes, not pace, acceleration,
  strength or stamina):
  - home player: `b38 = −40 − crowd term`, where the crowd term grows with the
    attendance relative to capacity (thousands of spectators + 50, times the
    fill ratio and the home share). A full ground of ~38,000 gives about −120,
    a bonus of about 3 cached points.
  - away player: `b38 = max(0, (40 − p)·3 − away fan share % − q²/10)`; `p` is
    one of the person attributes at `+0x364` (1–20, default 10) and `q` the
    player byte at `+0x818`. About +60 to +80, a penalty of about 2 points.
  - A separate branch (match flag `+8`) uses club reputation instead: the
    lower-reputation home side gets up to +20 (bonus), the away side −5 to −30.
- The referee does not favour the home side: `judge_challenge` has a "same team
  as the referee" branch, but the referee's team field is never set.

### Fouls and cards (code-only, structure confirmed)

- Foul attempt (`00911840`, the tackling code): only when the tackler fails a
  decisions roll (`rand(decisions + 5) == 0`); then foul if
  `rand(40 + (one-on-one ? rand(decisions + 5)·10 : 0)) < severity`. The
  severity function (`008fda10`) rolls on dirtiness (plus `rand(5)` far from
  the player's own goal) and holds back booked players unless they fail another
  decisions roll. Its exact return value is lost in the decompilation.
- `choose_foul_type` (`00904030`) picks a foul class from the angle between
  the two players' headings, a severity roll `rand((yellows + 1)·1000) < severity`,
  a sliding-tackle flag (`+0x8af`) and strength rolls:
  severe + head-on → 0x1f7; severe + sliding → 0x1fa; sliding → 0x1f9;
  from behind (headings within 60°) → 0x1f5 or 0x1f8 (coin flip);
  victim away from the ball → 0x1f6 if `rand(30) < rand(strength + 2)`;
  otherwise 0x1f9 if `rand(20) < rand(strength + 2)`, else 0x1f8.
  `foul_type_severity` (`008eb4e0`) maps the classes to injury severities
  (103 … 500).
- `judge_challenge` (`008be440`): per call the referee draws
  `b = rand(L)/4 − 5`, where `L` is one of the official's 1–20 person
  attributes (`MATCH_PERSON +0x35c`, default 10). So `b` is usually −5 … −1.
  Higher `b` = more lenient. For each class there is a "not seen" roll, then
  red / yellow / warning rolls, for example (no previous cards):
  - 0x1f8: missed 1/((10−b)·2); red 1/(900b + 5000); yellow 1/(b + 10 + 20·yellows);
    otherwise warning with chance 1 − 1/(5·yellows + 2).
  - 0x1f9: missed 1/(7 − b/2); yellow only when `(b + yellows + 1)·50` is 0 (b = −1);
    otherwise mostly no card.
  - 0x1f7: red unless `rand(b + 2)` is 0, which needs b ≥ −1.
  - When the victim was through on goal (`00904430`), 0x1f5/0x1f8 become red
    with chance 1 − 1/(10 − b).
  - Non-foul challenges can be called as fouls by mistake (separate small rolls).
- Card codes: 1 warning (sets `+0xaa1`; a later warning-level card on the same
  player becomes a yellow; the flag is only cleared at kick-off), 2 yellow
  (second yellow sends off), 3 straight red, 4 red for denying a goal chance.
  `apply_referee_decision` (`008cf240`) applies them; `book` (`00904720`) adds
  a yellow.
- The referee whistles through `MATCH_REFEREE::whistle` (`008bce60`), storing
  offender `+0x88`, victim `+0x8c`, type `+0x90`, card `+0x98`, position
  `+0xa4/+0xa8`. A foul whose position is inside the penalty area becomes a
  penalty.

### Kick-off setup (confirmed by the oracle, 2026-12-04)

Ported and compared with the original on 10,000 cases (plan M2, part 1).

- `setup_for_kickoff` (`008fcd10`) takes the MATCH, the shirt slot (0..10
  start, 11 and up on the bench) and a home flag. It runs once per player.
- **Attaching to the match** (`008bccc0`): in a full match (MATCH+8 == 0)
  the player gets a position history from a global pool at `0x00ed7834`
  (pointers to 0x10684-byte buffers; one is free again when its byte
  +0x10680 is 0; the array grows 40 at a time). The pitch size comes from
  the match info block (MATCH+0x7c, +8 length, +0xc width).
- **Condition** (+0x80c): blended 4:1 with the manager value at +0x7de unless
  manager flag +0x878 bit 0 is set. In a full match the engine constant at
  MATCH+0xa0da4 (100) is added, then the value is halved and 100 added.
  In an incidents-only match it becomes 3/4 of itself plus 25.
- **Relationship table** on the person (count +0x388, entries of 0x14
  bytes at +0x390: type, value at +2, id at +4). Types 3/4 name a team
  (team+0x440), types 1/2 the team's MATCH_MANAGER (team+0x444, person id at +0xc).
  Kick-off copies the values for the player's own and the opposing team or manager to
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
- **Tactical role** (`008f8280`): the MATCH_MANAGER (team+0x444) holds 11 role records of 0x52
  bytes from manager+0x91c; slot +0x831 picks one (above 10 means 0). The record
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
  team relation lookups in `setup_for_kickoff` (they run on teams), the manager
  value in `008f7410` (team+0x444), and the second tie score in
  `008c34b0`/`008c35b0` (the opponent's). See lessons #9.

### Not yet found

- Shot and save resolution is physical: the kick code (`009234a0`, with case
  labels per kick type) computes an aim error inversely proportional to the
  attribute (for penalties `6480 / (20·penalties)` plus `rand(−20, 20)`), and
  the ball flight and keeper reaction follow from geometry (reflexes roll
  `rand(reflexes + 2)` × a reach value against the shot). Porting it needs the
  ball model and the `.mdt` tables, so the 2D demo keeps its xG model.
- What `+0x364` and `+0x818` are (a person attribute and a player byte), and
  the meaning of the referee's attribute behind `+0x35c`.

### Main loop, time and units (confirmed in the emulator, 2026-12-05)

- **Driver.** `MATCH::simulate` (`008d88f0`) is called by
  `play_match_to_time` (`005acb10`) in mode 5 with a target time, and by
  `calculate_incidents` (`005af600`) in mode 5 with no target after
  `MATCH::start` (`008d7b40`). Modes 1, 2 and 3 stop after 40, 480 and 480
  steps; the safety cap is 96,000. One step runs the period and restart
  state machine (flags at MATCH+0x6c8), calls `MATCH_PLAYER::action` for each
  person in the step list (MATCH+0x426a0, count byte +0x42768), books
  possession time, computes the next planned step (`008c72a0`, into +0xbc),
  then adds 1 to the step counter +0xb0 and, while bit 0x20000 is set, to
  the match clock +0xac.
- **Time.** The shown minute is clock × 1.5 / 480 + 1 (`008c96e0`), so 320
  clock steps make a minute and 14,400 a half. State bits: 0x40 first half,
  0x80 second half, 0x20 extra time, 0x10000000 after half time, 0x8000000
  finished.
- **Units.** Positions and heights are tenths of a yard: the posts stand at
  goal centre ± 40 (a goal 8 yards wide) and the bar at height 27 (8 feet).
  The pitch is 1100 × 750 unless the stadium gives its own size (yards × 10,
  kept within 1000–1300 × 600–900; `MATCH_STADIUM::setup`, `00959310`).
  x runs across the pitch, y along it. In the match info block (MATCH+0x7c):
  +8 length, +0xc width, +0x10 goal-centre x (half the width), +0x14
  halfway-line y (half the length), +0x20 goal depth, +0x1e pitch-condition
  bits. The home side defends y = 0 in the first half.
- **Objects.** The two MATCH_BALLs hang at MATCH+0x68/+0x6c; each team's
  starting eleven at team+0x4cc. team+0x444 is a **MATCH_MANAGER** (built by
  `00958410`), not a club: it holds the tactics at +0x8ec, the 11 role
  records at +0x91c, the captain index +0x8e0 and the person id at +0xc that
  relationship types 1/2 refer to. Earlier notes that said "club" mean this
  object.
- **Score.** team+0x4ac holds the goals; half time copies it to +0x4ad and
  the end of normal time to +0x4b0. +0x4b1/+0x4b2 are shoot-out goals (-1
  until one starts) and kicks left (5). The stats block keeps goals at
  +0x6c + side × 6 and half-time goals at +0x6d + side × 6.
- **Whole match in the emulator.** Built with the original constructors
  (MATCH, balls, officials, teams, managers, 23 players a side) and a
  shipped `.tac` tactic per side, a full match runs in Unicorn in about
  140 s and repeats exactly. The match-events (commentary) loader is not
  needed. `qsort` and the x87 helpers must run as the game's own
  `msvcr71.dll`: the order qsort gives equal keys feeds the simulation. A
  restart needs a taker with player +0x8a6 = 1 and a person at +0x7ac.
- **Database boundary.** `init_from_player` (`008fc810`) and
  `init_from_person` (`008c0020`) read every database value through virtual
  calls on PERSON/PLAYER and the game object, so the port replaces them by a
  plain input record (`src/io/input.js`). Setup draws one
  `random_below(100000)` per person, so set-up order changes the random
  sequence.
- **Tactic files (`.tac`).** 12-byte header (".tac" in UTF-16BE and a
  version), then a little-endian TACTICS record: three strings, a u32, a u8
  and 11 roles. A role holds 24 (x, y) byte pairs (2 phases × 3 × 4 ball
  zones), the main and second position words, instruction words and bytes,
  then a TEAM_TACTICS record. Read by `008b6af0` / `008b2760`; kick-off copies
  role n to the player in slot n.

### Ball flight (fn-verified, 2026-12-05)

- **Path.** A kick (`plot_kick`, `0094e980`) or bounce (`plot_bounce`,
  `0094cbb0`) fills a 1000-entry path inside MATCH_BALL, one point per step
  (x, y, height, speed tag), following a cubic curve. Height moves linearly
  toward the target height and then bounces; the vertical speed comes from
  the drop, and the percentage rate halves after the first flight. Each
  bounce shortens the next flight: distance × 300‰, speed × 400‰, vertical
  speed × 300‰, adjusted by the pitch-condition bits. Spin adds a drift from
  the distance/angle table, at most 20 per step and halved beyond ± 10.
- **Goal frame.** A point crossing a goal line is interpolated to the line.
  Strictly inside the posts (± 40) and below 27 is a goal; the far end is
  credited to MATCH+0x5ebc and the near end to the other team. At ± 40 or
  ± 41 the ball hits a post and a new heading is drawn at random; some drawn
  headings still go in and are clamped to 275, 85, 265 or 95. At exactly 27
  between the posts it hits the bar and the heading is mirrored. After the
  frame, vertical speed becomes min(v + 4, 3v) and speed and rate halve. A
  goal stops the ball at the back of the net (from engine version 0xd1 it is
  walked back a tenth of a step at a time). Side netting at goal centre ∓ 41
  cuts speed to a quarter. Leaving play sets +0x3f06 and the exit step; the
  path is cut 80 beyond the pitch.
- **A loop in the original that never ends.** Near the near-goal posts the
  heading is redrawn until it fits. With a kick heading of 0–24 crossing
  left of centre, or 336–359 crossing right of centre, no heading fits and
  the loop runs forever (about 1.7% of generated post cases). The port keeps
  it; whatever drives a whole match must guard it or show real play never
  gets there.
- **Quirk.** When the previous point has the same y as the current one, the
  back-of-net placement multiplies where it otherwise divides. Kept.
- **Decompiler traps here.** `plot_bounce` loses the `this` of its curve
  and other-team calls and prints the post-heading loop after its
  `return`; `0094c620` shows a 64-bit division that is a 32-bit `idiv`; the
  ball's byte-returning queries leave junk in the upper bytes of eax;
  `vector_length`, `isqrt32` and `angle_to` pop their own arguments.

### Drawing and screen layout (2026-12-05)

The 2D pitch drawing rules (scale, markings, grass, dot and ball sizes,
shadows, draw order) are in `docs/render-notes.md`, and the match screen's
XML layout rules (attachment flags, stacking, arrangement) and the commentary
source in `docs/ui-notes.md`, each with addresses and a confidence mark.
Commentary text comes from `data/match events/events.cfg` (UTF-16LE, 727
events × 14 languages, Simplified Chinese included), loaded by
`MATCH_EVENT_HANDLER::load_config` (`008e50b0`) and assembled by `008e22c0`.

## Match recording and replay (code-only, 2026-12-04)

A match is never stored as frames. It is stored as its kick-off input and is
re-simulated to be watched again.

- `MATCH::pack` (`008d04d0`) / `MATCH::unpack` (`008dde10`) serialise a MATCH
  to a network or file stream: engine version (`MATCH+6`, 0xda in 4.1.0),
  date, fixture and team references, flags, officials and stadium, the
  `RANDOM_SEED` (`+0x427ac`, two ints), both `MATCH_TEAM`s (lineups, tactics),
  and from version 0xd2 an extra int at `+0xa0f48`. The MATCH also holds a
  `TACTIC_CHANGE` log (each entry: byte, int, byte).
- Each `MATCH_PLAYER` packs its 65 attribute bytes (`pack_attribute_block`
  `00717f00`, one header byte then `+0xc .. +0x4c`) and its match state, so a
  packed match carries the kick-off attributes and does not depend on the
  later database. Person references go through `00726ec0` (id plus type).
- Version-dependent branches in `init_engine_constants` exist so an old
  recorded match sets up as it did.
- `MATCH_SESSION::rebuild_match` (`005ab360`) unpacks the kick-off state
  again; `play_match_to_time` replays from kick-off and compares the RNG draw
  count with a per-time checkpoint list; `calculate_incidents` simulates the
  whole match up front (twice on a server, a third time on a mismatch). A
  tactic change re-simulates and checks the part before the change is
  unchanged. In-match "Replays"/"Highlights" therefore need no frame buffer.
- **Archive in the save game.** After a match, `MATCH_STATS_MANAGER::add_match`
  (`007d6e10`, called from the matchday code `00618230`) picks a category with
  `archive_category` (`007d6510`; -1 = not kept). The rules look at the human
  managers' clubs and nations and at team reputations (for example both under
  0x2134 and a sum over 10000 or one over 0x1963). Each category is a ring
  buffer; the record id is stored in `MATCH_STATS+0x12b8` and the packed
  match is written to `match_<id>.pkm` (`write_match_archive` `007d5790`);
  an evicted slot is overwritten. `read_match_archive` (`007d59e0`) reloads it,
  rejects version < 0x6e or 0x6d, and checks the home and away team ids
  against the fixture.
- `GAME::save_game` (`0043ce70`) collects every `.cmt`, `.pkm` and `.apm` file
  in the game folder (`DAT_00ed8cb0`) into the save, so archived matches
  travel with the save. Match stats go to `match_stats_cfg`/`match_stats_ext`
  (`.cmt`); `MATCH_STATS` holds results, team and player stats and incidents
  but no seed.
- User side: the match controls menu has "Save match to file" (`0059f8c0`,
  default name "<home> v <away>", extension `.pkm`); the main menu has
  "Choose a match file to load" (command `PLSM` in `00496ee0`).
- Checked on a real save (4.1.5 Chinese edition, `copy/CM0304-MC`, save
  `222.cm4`; container format in the `cm0304-data` skill, format.md):
  - The save holds 47 `match_<id>.pkm`, 17-24 KB each (not the 659 KB
    in-memory MATCH), plus `match_stats_cfg`, `match_stats_id` and
    `match_stats_dt` (`.cmt`). **Confirmed.**
  - `match_stats_cfg` (file version 3): `u16 1500` (total), `u32 0`, then
    four categories of `u32 capacity, u32 first id, u32 next slot`:
    (450, 0, 0), (600, 450, 3), (375, 1050, 29), (75, 1425, 50), then
    `u32 107` (records in use) and id lists. The `.pkm` ids in the save are
    450-452, 1050-1078 and 22 ids in 1453-1474: exactly the filled slots of
    categories 1 and 2, and part of category 3. **Confirmed.**
  - `match_stats_dt` holds 107 fixed-size MATCH_STATS records of 3,810
    bytes after the 12-byte header; `match_stats_id` lists their offsets.
    The archive id (`MATCH_STATS+0x12b8`) is the `i32` 16 bytes before the
    end of each record. All 47 `.pkm` ids appear there; the other 60 records
    (category 3, ids 1425-1499) have statistics but no `.pkm`, so some kept
    matches keep no replay (the `param_4` delete path of
    `write_match_archive`). **Confirmed.**
  - `.pkm` layout so far: 12-byte file header (see format.md), file version
    0xe0 = 224 (4.1.0 writes 0xda = 218). The archive stream is in
    reference-by-id mode (stream `+8` set), so the opening references are
    `u16` ids: competition (80 in these files), then three null (`0xffff`)
    references, then `u16` engine version 0xe0. Next come four bytes (the
    third varies 0x0e-0x1f between matches), the kick-off `SI_DATE` (`u8`,
    `u16` day, `u16` year: day 214 of 2003 onward) and the scalar fields
    (`u8`, `i32`, `u8`, `i32`, `u8`, `u8`, `u16`, `i32` about 675-700,
    `i32` 3). **Confirmed** on eight files.
  - The 4.1.5 exe (export `copy/re/cm0304-4.1.5-chs`) packs a MATCH in the
    same order as 4.1.0: `MATCH::pack` is `008dabe0`, the person reference
    `0072c4d0`, `MATCH_PERSON::pack` `008c5b30`, `MATCH_STADIUM::pack`
    `009657c0`, `RANDOM_SEED::pack` `008b5e60` (two `i32`). The extra bytes
    come from the person references: the officials, managers and players
    are packed with mode 2, which writes `i32` person id, `u8` mode|4,
    `i32` type and then the whole person record with its name strings
    (referee "Daniele Tombolini", manager "Alberto Malesani", the squad). The
    team tactic follows with its name and author ("3-4-3", "Paul Collyer").
  - `MATCH_PERSON::pack` in 4.1.5: person reference, `i32 +0xc`, objects
    `+0x78c` and `+0x798`, 13 `i32` (`+0x35c, 354, 358, 360, 364, 36c, 370,
    37c, 380, 374, 378, 384, +8`), `u8` count with that many objects (stride
    0x14), `i32 +0x368`, object `+0x7a4`. **Confirmed** on the two empty
    assistant slots of each file: a null reference is `i32 -1, u8 2`, and
    each such official takes exactly 78 bytes (offsets 0x35 and 0x83).
  - Person reference, mode 2: `i32` person id, `u8` 6, `i32` uid, then the
    first name, surname and common name as strings (`i32 n`, UTF-16, `u16 0`
    when `n > 0`). A null reference is `i32 -1, u8 2`. `MATCH_PERSON` objects
    `+0x78c`, `+0x798` and `+0x7a4` are strings too (full name, short name,
    list name such as "Tombolini, D"), and each of the `+0x388` objects
    takes 14 bytes (`u8, u16, u8, i32, i32, u8`).
  - After the three officials: `MATCH_STADIUM` (`u16` id, 5 `i32`, `u8`,
    5 `i32`, `u8`), then **the seed** (`i32, i32`), then the MATCH_STATS'
    `RESULT` (`i32`, two 6-byte score arrays, all `0xff` before the match,
    then the FIXTURE with embedded club records), then both `MATCH_TEAM`s.
    The kick-off setup (`008dee90` in 4.1.0) copies the two seed values to
    `MATCH+0x427b0/b4` and calls `RANDOM::set_seeds(a, b)`; `b` goes to
    `mt_seed`. The game makes seeds as `GetTickCount() % 270` and `% 569`,
    and all 47 saved pairs are inside those ranges. **Confirmed.**
  - Each `MATCH_PLAYER` (`008f5080`): `u8` header and the 65 attribute bytes
    (`0071d5d0`), 121 bytes of match fields (CA `+0x80c`, PA `+0x810`,
    condition `+0x802`, reputations `+0x806..+0x80a`, ...), then its
    `MATCH_PERSON` record. Each team has one staff record before its squad.
  - Read with `tools/cm0304_pkm.py` on all 47 files of `222.cm4`: two squads
    each (23+23 for the Italian pre-season games, 18+18 for others), 2,022
    players. 1,422 of them are in the Chinese edition's `people_db.dat` by
    uid; 88% of their non-technical attributes are equal and 87% of CAs are
    within 10 (the save has moved on from the database). Technical
    attributes (indexes 12-36) are stored relative to CA, as in saves.
    Every file ends with 25 bytes of team trailer and three `i32`
    (`+0x1c`, `+0x20`, `+0xa0f50`), so the tactic-change log is empty in all
    47 (no human changes in these matches). The scores are not set: a
    `.pkm` is the kick-off input, and the result lives in MATCH_STATS.
    **Confirmed.**
  - Still open: replaying a `.pkm` bit for bit needs the whole match engine
    ported; the embedded fixture and club records are skipped, not decoded.
  - Still open: the category rules in detail, the seed's position, and
    whether an unpacked match reproduces the original result bit for bit.

## Transfers (code-only)

- `ACTUAL_PLAYER::vf29` (`007c6910`) returns 0 and writes a reason code
  (seen: 1, 5, 6, 7, 10, 11) when a player cannot be moved or approached. It
  checks, among other things, a loan contract (dynamic cast to `LOAN_CONTRACT`)
  and whether the two clubs are the same. The meaning of each code is not yet
  mapped; match the codes to the UI text before using them.
- `SCOUT_DATA::create_data` (`00794830`) builds a scout's three ratings
  (each 1–200) from the scout's attributes, regional knowledge and `r(30)−15` noise.
