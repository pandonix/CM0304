# CM 03/04 database format (internal version 145)

Everything here was verified on the retail 4.1.0 data, whose data files other
than `lang_db.dat` are identical to 4.1.5. Integers are little-endian. "Verified"
means a whole table reads end to end; "partial" means only some fields are mapped.

## Primitives

| Name | Encoding |
| --- | --- |
| string | `i32 n`, `n` UTF-16LE code units, then `u16 0` only if `n > 0` |
| date | `u16 day` (0-based day of the year), `u16 year`. Year 1900 means unknown |
| boolean | `u8`, 0 or 1. Any other value means the read has drifted |
| array(w, c) | count stored in `c` bytes (1, 2 or 4), then count × `w` bytes |
| identity | `i32 id, i32 uid`, always at the **end** of a row |

A table is `i32 count` followed by rows. Each row is `u8 type, fields, identity`.
In `people_db.dat` some counts live in the file header instead (see below).

## File header (all .dat files)

`00 2e 00 64 00 61 00 74 00` (".dat" in UTF-16BE-like form), then `u16 version`
(0x91 = 145 for the database, 0x01 for `pl_hist_dt`/`pl_hist_id`).

## server_db.dat

Table order follows the save editor's `read_database`: awards, cities, clubs,
competitions, continents, injuries, media, languages, nations, firstNames,
surnames, commonNames, regions, sponsors, stadiums, stadiumChanges, stages,
teams, weather, playerTypes. A sequential read has not yet been done on
version 145; the readers below locate tables by pattern.

### Name tables (verified)

There are three tables back to back: first names (59,135 rows), surnames
(137,486) and common names (19,078). Row 0 of the first-name table is "Ole".

Row: `u8 0`, `string text`, `u16 usage count`, `i32 nation`, `i32 id`,
`i32 uid of the first person who used the name`.

Rows are grouped by nation, most used first. `client_db.dat` holds an
identical copy at different offsets.

### Clubs and nations (partial)

Both end in a "team container": `u8 kind` (0 = club, 1 = nation), `u16`,
`string name`, `string short name`, `array(6,1)`, `array(4,1)`, `array(8,1)`,
identity.

A club row starts with `u8 type` (0 or 12; type 12 has 9 extra bytes), then
`i32 nation index`. England is nation 139; Arsenal is club 390. The clubs
table is contiguous, so a club's row starts right after the previous club's
container. Pattern matches can collide with stray bytes elsewhere, so resolve
a duplicate index by position order. That is how "Hinton" was mistaken for
Manchester United (club 467).

## people_db.dat (verified end to end)

Header, after the signature and version:

| Offset | Value | Meaning |
| --- | --- | --- |
| 12 | 237,427 | people rows |
| 16 | 234,247 | personData rows |
| 20 | 191,486 | playingData rows |
| 24 | 44,675 | staff data rows |
| 28 | 140,331 | unknown |

The people rows start at offset 32 with no count prefix, followed by:

1. **personData**: no count prefix. Each row is 17 bytes: `u8 0`, 8 personality bytes, identity.
   The 8 values are, in order: adaptability, ambition, loyalty, pressure,
   professionalism, sportsmanship, temperament, controversy.
2. **playingData**: `i32 count` prefix. Each row is 75 bytes: `u8 0`, 65 attribute bytes, `u8`, identity.
3. **staff data**: `i32 count` prefix. Each row is 37 bytes; the fields are not yet mapped.
4. 4 zero bytes, then the end of the file.

### Person row by type

| Type | Count | Meaning | Before the name header |
| --- | --- | --- | --- |
| 1 | 41,323 | non-player staff | 15 bytes |
| 2 | 188,241 | player | player block, variable length |
| 3 | 1,876 | player and staff | player block, then 15 bytes |
| 4 | 5,987 | other | 24 bytes |
| 5 | 0 | | `string, string, u16`, identity, `i32` |
| 6, 7 | 0 | | 1 or 6 bytes, identity, `i32` |
| 8, 9 | 0 | 9 = human manager | see the save editor's `human()` |

**Player block (partial).** These offsets are counted from the type byte:

| Offset | Field |
| --- | --- |
| +1 | `u16 × 3` reputation (current, home, world) |
| +7 | `i16` CA |
| +9 | `i16` PA |
| +11 | `i32` playingData index |
| +15 | `i32` skipped |
| +19 | `i32` estimated value |

After that come morale, fitness, jadedness, condition, height and weight, and
conditional injury, ban, booking and history lists. The length differs from
version 147 by one or more conditional bytes that are not yet identified. The
reader therefore jumps to the next valid name header (regex `HEADER` in
`cm0304_db.py`) instead of parsing this block.

The exe's own reader (`ACTUAL_PLAYER::read_player_block`, `007674e0`) gives
the exact field order and the version thresholds for each optional field. See
the `cm0304-exe-re` skill, references/findings.md, "Player block read order".
A negative PA is resolved at game start; the rules are in the same file.

**Name header and tail (verified):**

```
i32 first name id, i32 surname id, i32 common name id (-1 = none)
date birth
i32 nationality (-1 = unset)
13 bytes skipped
i32 team index (a squad, not a club)
6 bytes skipped (contains a date)
i32 personData index
4 bytes skipped
array(4,1)
8 bytes skipped
u8 n, then n × (u8 contract type, contract)
u8 n, then n × (u8 type, 6 bytes, contract unless the type is 255)   -- loans or past contracts
boolean; if true: u8 n, then n × 8 bytes                              -- squad entries
array(4,2)
boolean; if true: string, then 4 bytes
1 byte skipped
identity
i32   -- version 145 only; not present in saves
```

A type-3 person has 2 more bytes after that.

**Contract.** Allowed types are 0, 1, 2 and 5.

- Type 0 first has 20 bytes (including three bonuses), then `u8 n`, 6 bytes, and `n × 5` bytes.
- Type 1 first has 6 bytes; type 5 first has 7 bytes.
- Every type except 2 then has 1 more byte.

All types continue with:

```
u8 entity type (0 = club), i32 entity index (club id), i32 weekly wage
date expires
u8 squad status, u8 transfer status, 8 bytes, date started, 3 bytes
u8 squad number, 3 bytes
```

Use the club from the first contract whose entity type is 0. Henry's contract
gives club 390 (Arsenal), wage 40,000 a week and squad number 14.

### The 65 attributes (verified)

These are values from 1 to 20; 0 means not set. Indexes 0–11 are position
ratings: goalkeeper, sweeper, defender, defensiveMidfielder, midfielder,
attackingMidfielder, attacker, wingBack, freeRole, rightSide, leftSide, central.

Indexes 12 onward are crossing, dribbling, finishing, heading, longShots,
marking, offTheBall, passing, penalties, tackling, creativity, handling,
aerialAbility, commandOfArea, communication, kicking, throwing, anticipation,
decisions, oneOnOnes, positioning, reflexes, throwIns, firstTouch, technique,
leftFoot, rightFoot, flair, corners, teamwork, workRate, longThrows,
eccentricity, rushingOut, tendencyToPunch, acceleration, setPieces, strength,
stamina, pace, jumping, influence, dirtiness, balance, bravery, consistency,
aggression, agility, importantMatches, injuryProneness, versatility,
naturalFitness, determination.

The order matches `FIELDS` in the save editor's `attributes.rs`. Its
`convert()` applies only to saves.

## Save games (`user data/games/*.cm4`)

Read on the 4.1.5 Chinese edition (`copy/CM0304-MC`, save `222.cm4`, 21 MB).

- The `.cm4` file is a plain, uncompressed container. Each member starts with
  `u32 123456789` (0x075BCD15), `u8` flag (2 for files), the member name in
  UTF-16LE padded to 0x40 bytes, and `u32 size`. The member's bytes follow at
  member offset 0x49, and the next member starts at offset `0x49 + size`.
- The first entries (`rgman` and one more) are part of a summary block and do
  not follow this chain; scanning for the magic and keeping names that match
  `[A-Za-z0-9_.]+` recovers 140 members from `222.cm4`.
- Each member is a game file with its own header, which carries the
  extension: `.dat` (managers such as `comp_man`, `game_db`), `.cmt` (records
  such as `match_stats_dt`, `fixtures_2003`) or `.pkm` (packed matches,
  `match_<id>`). See the `cm0304-exe-re` skill (findings.md, "Match recording
  and replay") for the match files.
- `game_db.dat` is the save's database (internal version 147), as read by the
  community save editor.
- `tools/cm0304_pkm.py extract <save.cm4> <out>` writes the members out (keep
  the output under `copy/`); `show <match_<id>.pkm>` prints the seed and both
  squads of an archived match.

Game-file header, from the exe's file-stream code (`00968520`, `009683e0`):
`u8` compression flag (0 = none), four `u16` characters of the extension
(".pkm", ".cmt", ".dat"), `u16` file version, then one `u8` sub-version
(the requested version modulo 10). The `.dat` header described above is the
same layout. File versions seen: `.pkm` 224, `match_stats_cfg` 3, other
`.cmt` 1.

## Match commentary (`data/match events/events.cfg`, mapped 2026-12-05)

- UTF-16LE text, 727 events, each with lines in 14 languages including
  CHINESE_SIMPLIFIED. Each event has an id and an importance value; each
  language has its own number of variants (38 events differ between English
  and Chinese), and about 25 events still carry English text in the Chinese
  lines. Markers in a line: `<Y>` black on yellow, `<R>` black on red, `<O>`
  switch to the other team's colours; otherwise the acting team's colours.
  The incident stores the variant index; an out-of-range index uses variant 0.
  Loaded by the exe at `008e50b0` (see `cm0304-exe-re`). Details and open
  fields: `docs/ui-notes.md`.

## Tactic files (`data/tactics/*.tac`, mapped 2026-12-05)

- 12-byte header: ".tac" in UTF-16BE and a version. Then a little-endian
  TACTICS record: three strings, a u32, a u8, and 11 role records. A role
  holds 24 (x, y) byte pairs (2 phases × 3 × 4 ball zones), the main and
  second position words, instruction words and bytes, then a TEAM_TACTICS
  record. Read by the exe at `008b6af0` / `008b2760`.

## Other files (not yet mapped)

- `lang_db.dat`: names of clubs, competitions, stadiums and awards in several
  languages, in UTF-16. It is the only data file the 4.1.4 and 4.1.5 patches change.
- `client_db.dat`: a copy of the name tables plus client-side data.
- `pl_hist_index.dat`, `pl_hist_id.dat`, `pl_hist_dt.dat`: career history
  (index, ids, data). `pl_hist_dt` rows look like `u16 year, …`.
- `cm0304.exe`: the 4.1.0 exe in the CAB is unpacked (sections .text,
  .rdata, .data, .rsrc). The exe in the ISO root carries a disc-protection
  wrapper with extra sections `.mlxjdx` and `.svhdd`.
