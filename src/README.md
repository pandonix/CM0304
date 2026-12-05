# src: the match module ported from cm0304.exe

Plain JavaScript, no dependencies: each file works as a browser script
(global `CM*` objects) and as a Node module. Only this tech stack is shared
with `prototypes/`; the code and its rules come from the exe and the
original data files.

| File | Contents |
| --- | --- |
| `core/cint.js` | C integer semantics of the original (int32 wrap, truncating division, shifts, 64-bit high word) |
| `core/mem.js` | The byte heap: match state in the original's memory layout, pointers as addresses |
| `core/random.js` | RANDOM (MT19937 as the original reads it) and the match's logged draws |
| `core/attributes.js` | In-match attribute values and rolls of a MATCH_PLAYER |
| `core/curve.js` | Fixed-point Bezier stepping for ball flight; integer square roots |
| `core/tables.js` | The original `.mdt` lookup tables and where the original keeps them |
| `core/crt.js` | C runtime stand-ins (allocation, `memmove`, `strcoll`) on the byte heap |
| `core/constants.js` | Engine tuning constants by engine version |
| `core/person.js` | MATCH_PERSON setup: position history pool, placement, headings, small helpers |
| `core/cached.js` | Per-match cached values and the kick-off rolls |
| `core/positions.js` | Tactical role, position words and the out-of-position penalty |
| `core/kickoff.js` | `setup_for_kickoff`: everything a player needs before the first step |
| `core/ball.js` | MATCH_BALL: flight path, bounces, goal frame, ball queries |
| `core/state.js` | Field tables for MATCH, teams, managers, players, ball and stats, with accessors and `frame()` |
| `io/input.js` | The input record that replaces the original's database reads (`init_from_player`) |
| `render/` | 2D pitch renderer (`CMRender.create(canvas, options)`), rules in `docs/render-notes.md`; `dev.html` plays test frames |
| `ui/` | Match screen built from the original `match.xml`, panels and skins; commentary from `events.cfg`; mock driver. Rules in `docs/ui-notes.md` |
| `index.html` | Dev page for the match screen (needs `python3 -I src/build.py` first) |
| `build.py` | Generates the UI data from `copy/` and the single-file page `dist/cm0304-match.html` |
| `test/core.test.js` | Unit tests that need no original data |
| `test/oracle.test.js` | Replays fixtures recorded from the original exe |
| `test/ports.js` | Original entry point -> port, for the oracle test; merges `test/ports-*.js` |
| `test/render.test.js`, `test/ui.test.js` | Renderer rules; layout parser and screen layout against the original XML |

Each ported function names its original address. Status per function is in
`tools/match-oracle/port-ledger.tsv`.

```sh
cd src && node --test 'test/*.test.js'
```

Without `copy/fixtures/match/` the oracle test is skipped with a notice and
does not count as passed; see `tools/match-oracle/README.md` to generate it.

The renderer, the screen and the build read original images, fonts, XML and
commentary from `copy/` at build or run time. The outputs (`copy/ui-build/`,
`dist/`) contain original assets and are gitignored. Serve the repo root over
http to open `src/index.html` or `src/render/dev.html`.
