# Commentary and event text: the pipeline (P7-T, 2026-12-11)

How the original 4.1.5 (Chinese) makes the commentary lines it shows during a
match, what our pages show instead, and what is ported and verified. Addresses
are 4.1.5. No game text appears here; the text lives in
`data/match events/events.cfg` (under `copy/`, never in git).

## 1. The four stages

| Stage | Original | Where it runs | JS |
| --- | --- | --- | --- |
| 1. Table | `008ef950` MATCH_EVENT_HANDLER::load_config fills the event list at `0x00eecb9c` from events.cfg, once per game language | MATCH::MATCH (`008e9170`) asks for it; it returns at once when the language is already loaded (`0x00d2ac98`) | `src/io/event-config.js` loadConfig (P7-T) |
| 2. Records | the engine adds 24-byte records to the handler at MATCH+0x5eec (`008eecc0` add_event, `008eb510` combine, `008ef170` replace_last, and their callers) | every tick, inside MATCH::simulate | `src/core/events.js` and callers (fn-verified since P2-L4..P3) |
| 3. Session lists | MATCH_SESSION::calculate_incidents `005b0ac0` plays the match once before it is watched and turns the records into highlight lists (`005aec90`) | before watching | `src/io/highlights.js`, `src/core/incidents.js` (P3-UI5) |
| 4. Text | the match controller takes the next record (`00599010`, `0059a880`) and `008ecb60` turns it into coloured lines (tags, names, colours); `00599ac0` writes the bar | while watching | `src/ui/commentary.js` format (V7, by reading the code; not compared with the original) |

Only stage 2 draws random numbers, and only from the handler's own RANDOM at
MATCH+0x413d4 (handler +0x3b4e8), never the match RANDOM (+0x427b8). The
handler's RANDOM is seeded at kick-off from the archive's seed pair
(`008ead70` attach: MATCH +0x427b0 / +0x427b4), so the variants a saved match
shows are fixed by the archive and the table.

## 2. The table (stage 1)

`008ef950` reads the file line by line through the game's stream (`009754e0`
read line, `00974730` end of file) and parses it with the STRING class.
Language: the id from the language object at `0x00d54f6c` selects the name the
`INGAME`/`REPORT`/`REPLAY` lines must carry; 4.1.5 Chinese is id 0xf4242,
`CHINESE_SIMPLIFIED`. Lines marked `ALL_LANGUAGES` count for every language.

One record per event id (0x2d8 = 728, cleared by `008ef780`, built by
`008ef6d0`): bytes +0..+7 (the eight numbers after the id), a variant list (+8,
count +0x10), a total (+0x14), two sound names (STRINGs +0x18, +0x24). A
variant (`008ea0c0`): weight, duration in ms, INGAME/REPORT/REPLAY texts.

Rules that matter (all confirmed against the original, §5):

- `>` starts a variant, but reuses the last one while it has no text at all,
  so the other languages' `>` lines do not leave empty variants. Every `>`
  raises the record's running maximum weight, whatever its language.
- The next `=` line ends the event: an empty last variant is dropped, the
  total becomes 10 x the maximum, each weight w becomes trunc(total / w), and
  the total becomes the sum of the new weights. A weight of 0 would divide by
  zero (the game stops); the shipped file has none.
- **The file's last event is never ended** (the loop ends at end of file), so
  its weights and total stay raw. The old Python and JS readers ended it.
- Numbers are read by `0097a0f0`: digits, blanks and one minus go to wcstol;
  other text packs its first characters into an integer.
  A field that starts `0x` goes to swscanf `%x`. P7-L ran both with the
  game's own msvcr71.dll in Unicorn (`tools/match-oracle/crt_msvcr71.py`,
  `number_crt_check.py`): equal to the port on every case except `0x` with
  no hex digit after it, where the real swscanf stores nothing and
  `0097a0f0` returns its uninitialised local, which holds the STRING
  holder's address (the `ecx` it pushed). The port returns 0 there. The
  shipped events.cfg has no `0x` field.
- Errors (unknown line start, text before an event or a variant, text already
  loaded, unknown `<` marker, missing language, no text, no game text) show a
  message (`00981390`) and the load goes on.
- The sound names matter to the match memory: when `008ef170` replaces a
  record whose event has a sound, it queues the old event at MATCH+0x41dac
  (a per-tick queue the screen reads; play never does). The lengths of the two
  names are what the engine tests (events.js followA / followB).

## 3. Records (stage 2) and the variant draw

`008eecc0` draws the variant when the event has more than one: a number below
the record's total from the handler's RANDOM, then the first variant whose
running sum of weights passes it. The record keeps the variant index (+2).
Everything else in a record (code, people, value, tick) comes from the match.

## 4. Text (stage 4) and what the pages show today

- The page's engine worker (`src/io/engine-world.js` liveMatch) plays the
  match with `eventTable(parseEventWeights(events.cfg))`: the Chinese weights,
  the same variant draws, but no sound names (followA/B = 0). The records,
  their variants and the commentary RANDOM come out the same as the
  original's (222-1051: 1896 of 1896 records); only the sound queue at
  MATCH+0x41dac differs, from the first replaced record with a sound (tick
  1298 there). The match itself is not affected.
- `src/io/frames.js` copies each new record into the recording (`events`
  rows: code, variant, tick, people, value, byte).
- `src/ui/commentary.js` format turns a row into lines from the build's
  events.cfg extract (`src/ui/gen-data.js`, English and Chinese only), read
  with its own rules: per language, the variants that have an INGAME line, by
  event name. Against the game's table (§5) 725 of 728 events give the same
  Chinese variant list. The three others: event 603 has no list and event 604
  gets 603's and its own (604's header line is a comment, not `# EVENT_...`,
  so the page files 604 under 603's name; the game goes by the `=` id), and
  event 727 (the last; never ended by the loader) keeps an empty second
  variant in the game, which its raw weights never draw.
  Tags, names, colours and upper-casing follow `008ecb60` as read in V7.
- `008ecb60` is ported (`src/ui/text-builder.js` build, P7-T2/T3), with the
  STRING steps it runs on each line: the markup pass `0097c730` (spaces kept
  at both ends, other trailing white space dropped, `<...>` and `[...]` cut
  unless doubled or followed by `%`, a never-closed one cuts the line one
  character before it) and the formatter's `{...}` groups (`00978b90`: taken
  out by the first bind of a line, except after a literal `>` or `]`; lines
  with nothing bound keep them). Names come from the person's name object
  at +0x788 (a missing second part: the first stands for the surname); team
  and competition names from the save's database (§7).

## 5. Verification (P7-T)

- **Table:** `tools/match-oracle/events_config_oracle.py` runs the original
  `008ef950` in Unicorn on the shipped file. Only the file layer is stood in
  for: the open (`009750a0`), the C runtime's fgetwc and wcstol (the probe
  machine answers 0 to C runtime calls it does not model, which made every
  weight 0 at first), the close and the folder objects. The probe machine
  skips the loader at its entry (replays never load it), so the script enters
  past that hook through a two-instruction trampoline. The list is rebuilt
  with its own constructor (`008ef760`, static initializer `00aa23b0`).
  `src/test/event-config.test.js`: all 728 records equal, field by field
  (bytes, count, total, both sounds, every variant's weight, duration and
  three texts).
- **Whole match:** `tools/match-oracle/text_whole.py` is whole_js.py with the
  original's own loaded table in the replay machine (the list rebuilt and
  `008ef950` run there before the MATCH is built); `text_whole.js` plays the
  match in JS from the same first loop head with the JS loader's table and
  compares every loop head (the MATCH holds the records, the variants, the
  commentary RANDOM and the sound queue), the whole-memory fingerprints, and
  at full time every record and the commentary RANDOM. Negative controls:
  `--flip-variant K` (one event's table changed so another variant is drawn)
  fails at the next draw; `--page-table` (today's page table) fails at the
  first sound.

## 6. The other functions of the class (deferred-m5.tsv, UI/commentary)

| Function | What it is | Status |
| --- | --- | --- |
| `008ef950` load_config | stage 1 | ported (`event-config.js`); real file equal |
| `008ef780` | clears the list (728 records) before a load | in loadConfig (new records) |
| `008ef6d0` | record constructor | in loadConfig |
| `008ea0c0` | variant constructor (three STRINGs; weight and duration left unset, always set by the `>` line) | in loadConfig |
| `008ecb60` | stage 4 text builder | fn-verified (§4, §7, §8) |
| `00969b70` | a team's formation as text ("4-4-2"; from player roles when the tactic code is unknown); for the `<fm>` tag of `008ecb60` | fn-verified (§7, §8); only reached from `008ecb60` |
| `008d24b0` | match clock in seconds (+0xac x +0xa0f48 x a constant, truncated); the `mm'ss` prefix of `008ecb60` with flag 2 (report text) | not ported; not called while playing |
| `005b0ac0`, `005adf60`, `005ac750`, `005ae540` | the session's driver: rebuild the MATCH from the archive, play it, compare final random indexes, error messages when two runs differ | the JS drivers play the match once (engine-world, match-run); the cross-check and its messages have no JS counterpart and change nothing when the runs agree |
| `005a5fd0`, `005a6130`, `005a5ec0`, `008ea130`, `008ea1f0` | write and read of key incidents and their records (session save) | not in a match; with the archive-write class (P7-W) if a session is ever saved |
| `005a6c50` | MATCH_KEY_INCIDENT constructor | its fields are what highlights.js fills (P3-UI5) |
| `005a6290` | empties a list of incident lists | no effect on output |
| `008c3660`, `009827a0` | destructors (MATCH_STATS, DATA_STREAM_CLIENT) | nothing to port |
| `008c3ab0` | appends a pointer to a growable array (outside the engine) | nothing to port |
| `005aec90`, `008eadd0`, `008d6a00`, `008ea8f0`, `008ea810` | highlights | done in P3-UI5 |

## 7. P7-T3: the builder against the original, case by case (2026-12-11)

- **Team and competition names.** The replay machine's clubs had no name
  object, so every record naming a team faulted in the original (`00979525`).
  `tools/match-oracle/text_clubs.py` reads the two clubs' and the
  competition's own records from the save's `game_db.dat` with the game's
  table readers (`00742e10` clubs, `00744a20` nations, `00743620`
  competitions; record spans found by running each reader over its whole
  table), checks each uid against `comp_values.json`, and runs the database
  link pass on them (vtable +0x10 with the database; a COMP's +0x48 needs a
  stand-in table at DB+0x1c). No name is made up: the names are the
  database's, through the game's own code.
- **Oracle cases.** `tools/match-oracle/text_cases.py` (cases in
  `groups_text.py`, texts of our own) plays a real match to the first loop
  head, then calls `008ecb60` on: 599 hand-made cases (every tag, case and
  position; person indexes, +0x784, +0x788, clubs and competition missing;
  numbers and ordinals; bars; "1 minutes"; upper-casing; time prefixes;
  report / replay choice by code; variants out of range; kit colours; the
  markup pass and `{...}` groups); the match's 2481 records with each flag
  1, 2, 4, 8; every variant of every event (3073) with each flag (extra time
  and shoot-out texts included); and `00969b70` alone under 43 patch sets
  (288 runs). `text_cases.js` runs the port on the same: AC Milan-2214
  23096 of 23096 equal (599 cases, 288 `00969b70` runs). Not compared: 4 cases whose line starts with a
  never-closed `<` (the original sets the length to 0xffff and the text is
  whatever memory follows; no shipped text does this: the two shipped
  never-closed tags, events 283 and 284 variant 3 report, have text before
  them and are compared), and 3 cases with three team tags in one line (the
  original faults at `00974440`; the shipped table has at most two team
  tags per line).
- **Ordinals** from the oracle: 1st, 2nd, 3rd, 11th, 12th, 13th, 21st,
  22nd, 111th, -1th, -11th (C remainders).
- **Branches** (`text_cover.py`): of 182 conditional jumps (364 directions)
  and the four jump tables of both functions, 332 directions and every table
  target are seen; the 32 others are argued from the disassembly in the
  tool (17 constructor results of stack STRINGs, 9 C++ clean-up flags set on
  every path to their test, 4 pointer or length facts, and 2 in `00969b70`
  where 00969eb7 can only be reached with `ah & 7 == 0`).
- **Reads** (`text_cases.py --reads`, `text_readcheck.js`): every hand-made
  case, every `00969b70` run and every tenth record run: the port reads no
  byte of the match memory the original does not (3112 builds). Reverse
  control: one extra read in a copy of the builder is reported.
- **Extra time and penalties.** No archived match plays extra time in the
  engine: the save's own stats record of matches whose fixture went to extra
  time equals the oracle's 90-minute record byte for byte, so the extra time
  and the shoot-out were decided outside the archived run. Their texts are
  covered by the every-event pass above.

## 8. P7-T4: the whole-match batch and more saves (2026-12-11)

- **Whole matches** (`text_whole.py` full run, then `text_whole.js --json`;
  driver `copy/p7t4/one.sh`, one match per heavy-lock call). Each run
  replays the archive in Unicorn with the game's own loaded table, and
  runs `008ecb60` (flags 1) on every commentary record at full time,
  with the team names read from the save's database. The port then plays the
  match in JS from the same first loop head and is compared at every loop
  head, every whole-memory fingerprint, the end row, every record, the
  commentary RANDOM, and the text of every record (character for character).
  It covers 20 real matches from 20 different saves (the 7 of P7-T2, run
  again with team names, and 13 more) and the new matches 1, 3 and 5.
  111-3 is a national-team match. All 23 runs are equal in every check:
  52,986 records, 57,238 lines.

| Match | Loop heads | Records | Lines | Equal (records / lines) | All checks equal |
| --- | --- | --- | --- | --- | --- |
| 111-3 | 52116 | 2274 | 2448 | 2274 / 2448 | yes |
| 222-1051 | 35821 | 1896 | 2055 | 1896 / 2055 | yes |
| AC Milan-2214 | 50148 | 2481 | 2670 | 2481 / 2670 | yes |
| Arsenal-2826 | 51762 | 2499 | 2690 | 2499 / 2690 | yes |
| Barcelona-1 | 52059 | 2287 | 2471 | 2287 / 2471 | yes |
| Brescia-20230101-1111 | 50642 | 2469 | 2652 | 2469 / 2652 | yes |
| Juventus-20221230-2209 | 35505 | 1943 | 2124 | 1943 / 2124 | yes |
| Juventus-875 | 50802 | 3252 | 3496 | 3252 / 3496 | yes |
| Real Madrid-20221230-800 | 50532 | 3649 | 3984 | 3649 / 3984 | yes |
| Roma-1492 | 50728 | 2746 | 2962 | 2746 / 2962 | yes |
| Roma20241012-125 | 51086 | 2952 | 3217 | 2952 / 3217 | yes |
| chelsea-20221231-1544 | 51911 | 2496 | 2696 | 2496 / 2696 | yes |
| livepool-190 | 35806 | 1874 | 2039 | 1874 / 2039 | yes |
| liverpool-120 | 36086 | 2020 | 2192 | 2020 / 2192 | yes |
| madeli-676 | 50666 | 2257 | 2453 | 2257 / 2453 | yes |
| manlian-2803 | 35506 | 1421 | 1542 | 1421 / 1542 | yes |
| new-1 | 36126 | 1954 | 2095 | 1954 / 2095 | yes |
| new-3 | 35901 | 2149 | 2302 | 2149 / 2302 | yes |
| new-5 | 35815 | 2017 | 2180 | 2017 / 2180 | yes |
| parma-1117 | 35702 | 1826 | 1960 | 1826 / 1960 | yes |
| parma-20221214-126 | 51013 | 2888 | 3102 | 2888 / 3102 | yes |
| parma-new-107 | 35807 | 1792 | 1922 | 1792 / 1922 | yes |
| 黅-1501 | 35820 | 1844 | 1986 | 1844 / 1986 | yes |

- **National teams.** On 111-3, the first full run failed in the text step
  (`0075c850`, the NATION record's link pass). That pass links the record's
  +0x88, +0x8c, +0xa0, its list at +0x94 and +0xc0 through DB+0x1c, +0x50,
  +0x10, +0x28 and +0x58, and replay_pkm has no stand-ins for those tables.
  `text_clubs.py` now puts a stand-in table into each of those holders that
  is empty, after play only. The builder writes the record's own name.
- **Extra time and penalties.** As in §7, no archived match plays extra time
  in the engine (111-3's fixture went to extra time; the archived run ends at
  90 minutes). The extra-time and shoot-out texts are covered by the
  every-event pass (§7 and below).
- **Competition names.** In every run, including the P7-T3 cases, the
  original writes `<c>` as an empty string for the competition record read
  from game_db.dat. So the batch checks the tag's place and markup but no
  non-empty competition name. The JS takes the name as an input from the
  original's own run (`text['names']`).
- **Reverse control.** A copy of the builder with the surname rule's `% 5`
  changed to `% 4` gives 1176 of 1896 records equal on 222-1051 (the real
  builder: 1896 of 1896).
- **More saves** (`text_cases.py --all-events --reads --out copy/p7t4/cases`,
  `text_cases.js`, `text_readcheck.js`):
  - Juventus-875: 26,222 of 26,222 equal (617 cases, 312 `00969b70` runs,
    3252 records x 4 flags, 3073 event variants x 4 flags); read check 0
    extra.
  - Roma20241012-125: 25,022 of 25,022 equal; read check 0 extra.
  - parma-new-107: 20,382 of 20,382 equal. The read check found one gap,
    7 builds of the case "name part 0x14 missing" (a person with a
    common name, his first part set to 0). The port read the name object's
    +0x18 and the original does not: `00723fa0` asks for the second part
    only when +0x14 is set or when there is no common name. On AC Milan the
    person had no common name, so this did not show there. `personNames` now
    reads the common name first, then the second part, then the first; its
    output is unchanged. After the fix: 0 extra reads over all four case
    files (12,833 builds), the same equal counts, and the 23 batch runs again
    equal on the port side (`copy/p7t4/recheck`). The changed lines were
    mutated again (`text_mutate.js --lines 409-431`, see the ledger note).
  - Not compared, as in §7: the 3 cases where the original faults and the 4
    cases with a never-closed opening tag.
- **Rare tactic-change kinds** (`tools/match-oracle/unpack_kinds.js`;
  reverse control `--self-test`: an appended kind 6 record is counted). Every
  `.pkm` under `copy/` was unpacked by the port: 36,120 files, 17,978
  distinct. The 20 real saves' archives (18,019) carry:
  - kind 5 (`0095cc10`): 131 records in 129 archives;
  - kind 6 (`0095cd30`): 3 records (parma 223, parma-new 293,
    Brescia-20230101 557);
  - kind 3 (`0095cc10`): 1 record (livepool 0).

  The human-command archives (Roma20241012@r250-*, i1-cmd@cmd) carry kinds 3
  and 6 as well. `kickoff_compare.py` was run at stages unpack and start on
  9 of these archives: parma 223, parma-new 293, Brescia-20230101 557 and 48,
  livepool 0, parma-new 107, Roma20241012 142, and r250-all and r250-roles
  250. All 18 compares are equal. parma-new-107 (kind 5) is also in the
  whole-match batch above.

  P7-L: both functions are fn-verified. Neither has a branch. 14 mutants of
  the kind 3/5/6 code were each run in a fresh process against 7 of these
  archives at stage unpack: 13 were killed and 1 is equivalent (a zero
  written and then overwritten at the same address). The port reads no
  memory for these records.
