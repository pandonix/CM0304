# 2D 比赛画面绘制规则（M7 研究笔记）

These notes cover the drawing rules of the original 2D pitch, worked out by static reading of `cm0304.exe` 4.1.0 (Ghidra export plus disassembly where the decompiler hides float maths). Everything here is described in our own words. No decompiled code is copied. Addresses are function entry points or data addresses in the 4.1.0 exe, and `+0x..` offsets are fields of the object named.

**Port target since M11 (2026-12-05): the 4.1.5 Chinese edition** (`copy/CM0304-MC/cm0304.exe` 4.1.5.51, export `copy/re/cm0304-4.1.5-chs/export`, data `copy/CM0304-MC/data`). The rules were first read from 4.1.0 and then re-checked on 4.1.5: every address below is given as the 4.1.5 address first, with the 4.1.0 one in brackets. Section 9 lists the check, function by function, and the one drawing rule that changed (the big ball).

The code is in `src/render/`: `pitch.js`, `icons.js`, `assets.js` and `renderer.js`. Tests are in `src/test/render.test.js`.

Each rule has a confidence mark:

- **H**: read directly from code and constants.
- **M**: read from code, but part of the reasoning is inference, or it was checked only against screenshots.
- **L**: taken from screenshots or a guess, with no code found.

## 1. Classes

| Class | Role |
| --- | --- |
| `MATCH_PITCH_PANEL` | The match screen's "2D Pitch" tab. Its widget kind in `screens/match.xml` is `hilg`. |
| `PITCH_WITH_PLAYERS < PITCH < CONTAINER` | Owns the grass bitmap, the line markings and the icon list. |
| `PITCH_ICON` | Base icon class. |
| `PERSON_ICON` / `PLAYER_ICON` | Players and match officials. |
| `OFFICIAL_ICON` / `MEDICAL_ICON` | Specialisations of the person icon. |
| `BALL_ICON` | The ball. |
| `MATCH_CONTROLLER` | Writes icon positions every step. The main update is `0059ceb0` (4.1.0 `0059bbd0`). |

## 2. Units, pitch size and layout

| Rule | Evidence | Conf |
| --- | --- | --- |
| The pitch widget defaults to length 1100 and width 750, in tenths of a yard (110 × 75 yd). Margin is 80 units, player-dot property 6, font size 10. | Widget ctor `009d8200` (4.1.0 `009c8cd0`) (+0xb20 margin, +0xb18 dot ×10, +0xb45/+0xb46 font sizes) | H |
| A match overrides the size from the stadium's match info: length, width and goal depth. Without match info the defaults are 1100, 750 and 18. | `00595180` (4.1.0 `00594170`) → `009d7380` (4.1.0 `009c7e50`) (args from match info +0x8, +0xc, +0x20) | H |
| Markings are in yards. They are scaled by `s10 = float(s × 10)`, which is why the units are tenths of a yard. | `009d5cc0` (4.1.0 `009c6790`), constant 10.0 at `0xadb7d8` (4.1.0 `0xacb7a0`) | H |
| Scale fit: `s = min(W / (length + 2·margin), H / (width + 2·margin))`. The pitch always fits completely, with no scrolling or camera. Pixel sizes are truncated: `pitchX = trunc(length·s)`, `pitchY = trunc(width·s)`, `margin = trunc(80·s)`. Leftover space is split as `left = (W − pitchX) div 2`, with the remainder going right, and the same rule applies top and bottom. | Layout `009d74f0` (4.1.0 `009c7fc0`) | H |
| Icon base sizes are `playerBase = max(2, trunc(6·s))` and `ballBase = max(2, trunc(3·s))`. | `009d74f0` (4.1.0 `009c7fc0`), constant 3.0 at `0xadb608` (4.1.0 `0xacb5d0`), fields +0xb04 and +0xb06 | H |
| World to screen, horizontal mode: `px = trunc(left + y·s)`, `py = trunc(top + x·s)`. The origin is an integer and the float sum is truncated. The vertical mode is used only by the tactics screen. | `009d8110` (4.1.0 `009c8be0`), scale double +0xb38, origins +0xb2c, +0xb2e, +0xb30 | H |
| Engine frame `x` runs across the pitch (0..750) and `y` runs along it (0..1100). Icon world[0] is the engine x and world[1] is the engine y. | `0059ceb0` (4.1.0 `0059bbd0`) with `009581a0` (4.1.0 `0094bf40`) and `008c5980` (4.1.0 `008bbac0`) | M (stream A should confirm against the ported state) |
| The renderer default is 1100 × 750 with goal depth 18, changeable through `options.pitch`. | — | — |

For the 768 × 534 match panel (1024 × 768 screen), these rules give `s = 0.58681`, a pitch of 645 × 440 px, a 46 px margin, a 737 × 532 bitmap at (15, 1), player base 3 and ball base 2.

## 3. Grass

| Rule | Evidence | Conf |
| --- | --- | --- |
| The grass is a bitmap of the pitch plus the margin, built once and cached. It is pre-filled with `0xff606f30`. | `009d5a80` (4.1.0 `009c6550`), `009d5760` (4.1.0 `009c6230`) | H |
| Textures are the 32 × 32 GIFs in `data/graphics/textures/grass/`, read by name. | Strings at `00aa93e0..` (4.1.0 `00a988e0..`) | H |
| Default textures: stripes alternate lush and normal, the border (margin area) is lush, and the wear texture is normal. With the DRY flag, wear uses dry. With MUD, MUD_HEAVY, or MUD_SOME plus a random(10) > 5, wear uses muddy. With SNOW every texture is snowy, and with FROZEN every texture is frozen. | `009d5a80` (4.1.0 `009c6550`) | H |
| Stripes are vertical (across the screen x), start at the touchline, and are `bitmapHeight >> 4` px wide when the stripe-width property is 0. They cover rows `margin .. bh−margin−1`. | `009d5a80` (4.1.0 `009c6550`), PITCH ctor `009d5620` (4.1.0 `009c60f0`) | H |
| Each pixel takes one random texel position, used in both the stripe texture and the wear texture. It blends them with `t = random(min(255, trunc(weight·255)))` and `out = (a·(255−t) + b·t) >> 8`. | `009d5760` (4.1.0 `009c6230`) | H |
| The wear weight is greatest on the goal lines and the halfway line and zero on the touchlines. Folded distances give a quadratic shape scaled by `wear / (hy²·2hx²)`. Outside the pitch it is distance/margin, or 0.25. | `009d53e0` (4.1.0 `009c5eb0`), `009d5450` (4.1.0 `009c5f20`) | H (formula), M (folding detail) |
| The wear amount is random in 2.00–3.49, then multiplied by condition factors and `(1.25 − p·1e−5)`, then clamped to 1..5. The renderer takes it as `options.wear` (default 2.6). | `009d5120` (4.1.0 `009c5bf0`) | M |
| The grass RNG is the pitch's own RANDOM, seeded from stadium data, so the exact noise is not reproduced. We use `options.grassSeed` with xorshift. | `009d55e0` (4.1.0 `009c60b0`) | M (seed source not traced) |

## 4. Markings

These are drawn by PITCH vf40 `009d5cc0` (4.1.0 `009c6790`) (horizontal branch near `009d6b98` (4.1.0 `009c7668`)). All sizes are in yards × `s10`, truncated.

| Rule | Evidence | Conf |
| --- | --- | --- |
| Line width is 2 px, colour white, alpha 0.8 (`0.8·255` as the alpha byte). | PITCH ctor `009d5620` (4.1.0 `009c60f0`), 255.0 at `0xae0998` (4.1.0 `0xacff08`); the observed line colour e2e6d4 on grass fits 0.8 | H |
| Rectangles are drawn inward. Sizes in yards: <ul><li>touchline rectangle</li><li>halfway line at the centre</li><li>centre circle, radius 10</li><li>centre spot, plus a second disc beside it when the line width is even</li><li>six-yard box: 6 deep, ±10 wide</li><li>penalty box: 18 deep, ±22 wide</li><li>penalty spot at 12</li><li>D arc: radius 10 around the spot, clipped outside the box</li><li>corner arcs: radius 1</li><li>goal: ±4 wide, `goalDepth·0.1` yd deep outside the line</li></ul> | Float constants `0xc3cdb8..0xc3cdd0` (−12, 22, −22, −18, −10, −6, −4), 10 at `0xc415d0` (4.1.0 `0xc30480`), 4 at `0xadb634` (4.1.0 `0xacb5fc`), 0.1 at `0xadb5f0` (4.1.0 `0xacb5b8`) | H (sizes), M (pixel rounding of arcs) |

## 5. Icons

| Rule | Evidence | Conf |
| --- | --- | --- |
| The size step is `trunc(z·4)`, clamped to 0..4. | `009f7e40` (4.1.0 `009e7dd0`), 4.0 at `0xbfc7a8` (4.1.0 `0xbeb028`) | H |
| Player z comes from a per-step state byte: 1 gives 1.0 (in the air), 0xfe gives 0 (on the ground), 0 or 0xff gives 0.5 (standing). The frame field is `lift`, default 0.5. | `0059ceb0` (4.1.0 `0059bbd0`) | H (mapping), M (meaning of the states) |
| Player dot radius is `playerBase + step`. When that is below the font size (10), the radius grows by 1 and the number font drops to 9. The box is `2r + 5`. | `009dbbf0` (4.1.0 `009cc6d0`) | H |
| Dot drawing order: <ol><li>fill</li><li>2 px outline in the kit outline colour</li><li>white rims at alpha 0x7f on the upper-left quarter</li><li>black rims at alpha 0x3f on the lower-right quarter</li><li>bold number in the kit number colour</li></ol> | `009db910` (4.1.0 `009cc3f0`) | H (order and colours), M (exact rim pixels) |
| The player shadow is a disc in `0x80202020`, offset `trunc(z·5)` px down and right. | `009db5c0` (4.1.0 `009cc0a0`), 5.0 at `0xbecc58` (4.1.0 `0xbdcd80`) | H |
| Heading marks are two radius-2 discs in the number colour, placed on the rim at ±20° from the facing direction. The displayed angle is engine heading + 90. | `009db5c0` (4.1.0 `009cc0a0`), `009dcd40` (4.1.0 `009cd820`)/`009dcd70` (4.1.0 `009cd850`), `009dbb60` (4.1.0 `009cc640`) | M (engine heading unit and zero direction are assumed: degrees, 0 = +y) |
| Kit colours come in triples (fill, outline, number) for home, home keeper, away, away keeper, officials and medics. The team triples come from MATCH_TEAM +0x4b4/+0x4bc/+0x4b8 and keeper +0x4c0... The team builder derives them from club kit colours and can force a white outline. The renderer takes them as options. | `009d7340` (4.1.0 `009c7e10`), `005952f0` (4.1.0 `005942e0`), `FUN_00958510` (4.1.0; unpaired in 4.1.5 so far, left to M11-P) | H (slots), L (derivation from the kit: not reproduced) |
| Officials have a black fill with white outline and letter (MATCH +0x6c4/+0x6c0). Letters are R for the referee and A for assistants. Medics are white with a red letter: P for the physio and + for the doctor. | `009f84d0` (4.1.0 `009e8450`), `009f8570` (4.1.0 `009e84f0`), string at `00c05c2c` (4.1.0 `00bf4e8c`) | H |
| Name label: 9 px, centred, top at box bottom + 2. It shows when icon flag 1 is set. Flag 2 makes it yellow and flag 4 makes it red; otherwise it is white with a dark edge. | `009db5c0` (4.1.0 `009cc0a0`), `009dbeb0` (4.1.0 `009cc990`) | H (flags, position); the edge and the box are in §15 (P4-W5) |
| Ball: `z_icon = z_engine·0.01`, so the size step changes every 25 height units. Radius is `ballBase + step`. With the big flag it is `ballBase + trunc(2·step / 3)` in 4.1.5; 4.1.0 used `2·ballBase + step`. Colour `0xfffff000`. The shadow disc is `0x80202020`, offset `trunc(z_icon·75)` px down and right (not scaled with the pitch). | `0059ceb0` (4.1.0 `0059bbd0`), `009f8290` (4.1.0 `009e8220`), `009f8370` (4.1.0 `009e82f0`), 75.0 at `0xbfdc38` (4.1.0 `0xbecf40`), colour from `DAT_00d45528` (4.1.0 `00d313f8`) via `00597940` (4.1.0 `00596700`) | H |
| Draw order: the icon list is drawn last to first. It is created as ball, home players, away players, then officials and medics. So officials are at the bottom, home players sit above away players, and the ball is on top. | `009d7820` (4.1.0 `009c82f0`) | H |
| Event icons (yellow, red, offside, replay) are the 32 × 32 PNGs in `pitch/icons/`, drawn 17 px inside the bottom-right touchline corner. Offside shows when the referee decision is 0x200. States, timing and triggers: §15. | `009d8670` (4.1.0 `009c9140`), strings `00aa94c0..` (4.1.0 `00a989c0..`), `0059d9f0` (4.1.0 `0059c710`) | H |

## 6. Clock and controls

| Rule | Evidence | Conf |
| --- | --- | --- |
| The clock box sits at the bitmap's top-left + 4 and is sized to "000:00" + 4. 8 engine steps make one game second: seconds = `(t % 480) >> 3`. Minutes also carry a match-length factor (+0xa0f40) that is not modelled. | `0059d9f0` (4.1.0 `0059c710`), `009d74f0` (4.1.0 `009c7fc0`) | H (position, step rate), L (colours: sampled from screenshot 05) |
| The '+' buttons at the top right change the icon size (properties `ppsz` and `pprd`). The substitute and bench icon rows at the top are not implemented. | `match.xml`, widget ctor | M |

## 7. Comparison with the reference screenshots

QA screenshots are in `copy/render-qa/` (gitignored).

- **Screenshot 04 (4.1.4 JPEG)**:
  - The original's bitmap is 737 × 532 at x 172+15, which matches this layout.
  - Touchline and halfway columns and rows are within 1 px (ref 232/555/878 against ours 233/555/877; ref 164/605 against ours 165/604).
  - The box edges differ by 1 px.
  - Ours is 2 px shorter overall, so that stadium's pitch is probably slightly longer than 1100. The real stadium size goes in through `options.pitch`.
- **Screenshots 01 and 05 (PNG, version not shown)**: these looked stretched, but they are not. The bitmap is height-limited exactly as in 04, and only its width differs (768 in 05 and 770 in 01, against 737 in 04), because those stadiums have longer pitches. Rendering with `pitch 1120 × 730` reproduces 05: bitmap 768 × 534, the same size as the original and 1 px to the right (05 sits 1 px left of 04 overall). 01 fits about 1140 × 740 (01 is cropped to 1023 × 762, so it is offset). The equal margins on the long and short sides (47 px each in 05) rule out separate x and y scales. The B station 4.1.5 Chinese videos show the same thing (video 01: equal margins, bitmap centred with gaps on both sides). Stadium pitch sizes vary in real games: the `.pkm` stadium record of the 4.1.5 saves holds length × width from 1090 to 1150 by 690 to 760.
- **Line placement, all three screenshots**: against 04 (1100 × 750) and 05 (1120 × 730) alike, our goal lines and touchlines sit 1 px inside the original and our penalty-box lines 1 px outside it. The halfway line matches. This is the same in 4.1.4 and 4.1.5, so it is a rounding difference in our marking code, not a version change. It is still open.
- **Dot zoom (`05-dots-zoom-x4.png`)**: radius, outline, rims and number size match the original at about 1 px.

## 8. Open questions

Rewritten in P4-W3 (2026-12-10) to list only what is still open. Items that were listed here before and are now done:

| Was open | Now |
| --- | --- |
| Stretched layout in 4.1.4/4.1.5 | No stretch (M11, §7). The stadium size from the match (stadium record +8 / +0xc) reaches the renderer (`src/io/frames.js`, `record_frames.py`, `frame-driver.js` renderOptions). |
| Units of `z` and `heading` | §11 (height byte to icon height, ball height × 0.01). |
| Kit derivation and the clash rule | §10 Kits and §11 Dot colours: the screen uses the team triples the engine set at kick-off; the RNG kit choice is the engine's. |
| Grass seed | §10 Turf seed and Wear. |
| Bench and substitute icons | §10 Sideline, §12 Icon list and Players who leave. |
| Clock match-length factor | MATCH +0xa0f48 is the constant 1.5 in 4.1.5 (`src/core/constants.js`); the clock uses clock × 3 / 2. |
| Line placement 1 px off (§7) | §10 Lines: every row and column lines up with the recording. |
| Commentary hold, quiet ticks, stretches, controller details | §12 (P3-UI4..UI6) and §13 (P4-W3). |

Still open:

1. Dot number size and weight: the dot itself matches the running original at 800 × 600 (§15), but the number's glyphs are smaller than the reference's. The reference is the English edition (Chianti Bold); the Chinese edition draws every text with its one Chinese font (`docs/ui-notes.md` §3), whose digits we have not seen in a 4.1.5 Chinese 2D view at this size. Not changed.
2. The '+' buttons at the top right that change the icon size (`ppsz`, `pprd`, §6) are not implemented; `pitch.js` uses the default `pprd`.
3. When the icon list is built: `00598950` builds it when the pitch widget is attached and has no icons (`00597940`); the recorder reads the keeper choice at kick-off (§15). Whether a later rebuild happens (a new widget on a tab change) is not read (M).
4. The pitch controller clears +0xb20 in the engine's memory (§15). The engine reads +0xb20 itself for time wasting, so with the 2D view running the original's engine state can differ from the engine without a screen, which is what the recordings and our worker play. Not modelled; to decide.
5. The ball at the holder's feet: the pull back for a holder beyond the lines is not applied (§11, M).
6. Sounds: the page plays none. The controller's waits on its own sounds (§13) are therefore those of the original with sound off.

## 9. 4.1.5 check (M11, 2026-12-05)

Each function cited above was paired with its 4.1.5 counterpart through `copy/replay/addrmap-4.1.0-4.1.5.json` (M10-B). Both decompilations were then compared after their addresses and generated names were masked. Where they differed, the disassembly was read.

| Result | Functions (4.1.5) |
| --- | --- |
| Same after normalisation | 50 of 61, including the layout `009d74f0`, the grass `009d5a80` (4.1.0 `009c6550`), world-to-screen `009d8110`, the widget ctor `009d8200`, event icons `009d8670`, the player, official and medic icons, and the shadows |
| Differ only in names the decompiler gave (RANDOM, `random_below`, MATCH_CONTROLLER) | `009d5120` wear, `009d5620` PITCH ctor, `009d5760` grass blend, `009d5cc0` markings, `0059ceb0` controller update (one constant shown as a pointer) |
| Real change, drawing | `009f8290` BALL_ICON draw: the big-ball radius is `base + trunc(2·step/3)` instead of `2·base + step`. Ported in `icons.js` `ballRadius`; test updated. |
| Real change, not drawing | `0059d9f0` (clock): the match-length factor moved from MATCH +0xa0f40 to +0xa0f48 (struct layout), same rule. `00599ac0` (commentary bar write): the check `current view == "hilg"` became `byte +0x2cc8 == 1`. `0059a880` (bar clear): the sign test on +0x2d30 changed form. Neither is modelled. |
| Large, layout-only diffs | `008ecb60` commentary build (same strings, same colour fields +0x61c/+0x624/+0xca4/+0xcac, same colour constants), `008ef950` events loader (rewritten; see ui-notes §4) |

Data constants found by value in the paired function: 0.1 `0xadb5f0`, 3.0 `0xadb608`, `0xadb634`, 10.0 `0xadb7d8`, 255.0 `0xae0998`, 0.8 `0xbeda10` (4.1.0 `0xbdccd8`), 5.0 `0xbecc58`, 4.0 `0xbfc7a8`, 75.0 `0xbfdc38`, the marking tables `0xc415d0`, `0xc4e508` and `0xc4e520`. The texture names are set by the stubs `00aa93e0..00aa9450`, the icon names by `00aa94c0..`, and the layout flag table `00c4a808` has the same 10 words and values. The commentary colours `00d454f8..00d45528` hold the same BGRA values.

## 10. Rules confirmed in V1–V5 (2026-12-09)

Read from the 4.1.5 exe and checked against 4.1.5 recordings. H means the code was read and agrees with the recording; M means measured or partly read; L means not decoded.

- **Lines** (`0099e550`): the rectangle is first grown by lw>>1, then lw one-pixel frames are drawn inward. Markings (`009d5cc0`) pass inclusive rectangles, so a 2-px line covers [x0−1, x0] and [x1, x1+1]. The halfway line (`0099dc60`) is a separate strip from y0 to y1, which blends the touchlines' inner rows twice. Against the recording every line row and column lines up. (H)
- **Stripes** (`009d5a80`): the first stripe uses the normal colour at PITCH +0xcc, then alternates with the lush colour at +0xc8. (H)
- **Turf seed** (`00595180` → `009d55e0`): v is the packed match date (SI_DATE at MATCH +0xc, packed by `00995b30`), and the seeds are set to (v % 5, v % 10). The first draw, random(150), is the wear base. Per-pixel row, column and blend come from `009d5760`. SI_DATE: +4 day of the year from 0, +6 year, +8 kick-off slot, where the time is 06:00 + (slot−1) × 15 min (`009957f0`). (H)
- **Wear** (`009d5120`): start from (r+200)/100 with r = random(150), then multiply by each factor that applies:
  - ×0.5 for a covered stadium (stadium +0x1c);
  - ×1.5 for condition 0x26;
  - ×1.5 for flag 0x08;
  - ×1.2 when the temperature (MATCH +0x90, copied to MATCH_STATS +0x12b2, default 14) is below 5 or above 25;
  - ×0.8 when bits 0x40 and 0x10 are set;
  - ×(1.25 − capacity × 1e−5), with capacity at stadium +0x30 (set up in `00965520`).

  Clamp the result to 1..5. Wear is only drawn once engine frames exist. (H)
- **Kits** (`00964720`): number colour at team +0x4b8, fill at +0x4b4, trim at +0x4bc; the default is white on 0xff0030a0 with black trim. Clash families: `008d15c0` blue, `008d1750` red, `008d16d0` purple and maroon. The away and keeper kit choice (`008d4a40`) uses the engine's random generator, so it belongs to the engine side. (H)
- **Sideline** (`009614f0`, draw order `00595450` / `00595770` / `00597940`):
  - substitutes at x = −50, y = halfLength ± (slot−10) × 20, side chosen by MATCH +0x5ebc;
  - physios (team +0x448) at (−20, halfLength), MEDICAL_ICON type 6;
  - doctors (MATCH +0x80 / +0x84) at (−40, length−40) and (−40, length), type 4.

  Against the recording the horizontal offset is 0 to 1 px. (H)
- **Pitch canvas**: 911 px wide inside the plain box at 1024 × 768 (measured, M). The highlights bar takes 26 px from the pitch.
- **Still open**: linesman positions and player names on the pitch need engine frames (done in §11).

## 11. Engine frames in the screen (V6, 2026-12-09)

Read from the 4.1.5 exe and checked against whole matches the original engine played in Unicorn (`tools/match-oracle/record_frames.py`, save 222 match 1051 and Brescia-20230101 match 203).

- **What the controller reads per step** (`0059ceb0`, the pitch widget's update): for each person, the position at tick − 1 through `008c5980` (the position history before the person's last planned tick, else the current target at +0x38/+0x3c), the heading (+0x42 or the history entry's +0x10) and a height byte (history +8 or +0x40). The ball comes from `MATCH_BALL::point_at` (`009581a0`) at the same tick, height × 0.01 for the icon. (H)
- **Height byte to icon height**: 1 → 1.0, 0xfe → 0, 0 or 0xff → 0.5; any other value leaves the icon's last height. In the recorded matches almost every value is 0; 0xff, 1 and 0xfe come up a few hundred times per match. (H)
- **Name labels** (same function, `0059d900`..`0059d979`): a person whose byte +0xb20 is set gets icon flag 1 (the name shows). The controller first clears +0xb20 when the person's +0x34 is before the tick and his status +0x8a6 is not 1, 4 or 7. When +0xb20 is clear and the icon had flag 1, flag 1 is removed and flag 8 set. In save 222 match 1051 about one player carries the flag at any tick (35201 player-ticks in 35821 ticks), in line with the one or two names the 4.1.5 recordings show. The flags 2 and 4 (yellow and red names) are set elsewhere and are still unread. (H for flag 1, L for 2 and 4)
- **Who is in which slot**: MATCH_TEAM +0x4cc lists the whole matchday squad (+0x528 entries), not just the eleven. Status +0x8a6 is 1 on the pitch, 8 on the bench and 3 after being substituted; the tactic role +0x831 (0 = keeper) is −1 off the pitch and is reshuffled when the manager moves players. The recording puts each player on the pitch in the slot of his role, so the keeper kit follows role 0 and a substitute takes over the number shown in the replaced role. Whether the original's icon list is ordered by role or by squad index is not read. (H for the fields, L for the icon order)
- **Linesmen and referee**: MATCH +0x70 / +0x74 / +0x78, read like players. In the recordings one linesman runs on x = −20 (the top touchline on screen), the other on x = 770 for a 750-wide pitch, each in one half; the referee stays on the pitch. Drawn with the officials' colours MATCH +0x6c4 (fill) and +0x6c0 (outline and letter). (H)
- **Beside the pitch**: the recorded positions of unused substitutes, physios and doctors match the §10 rule exactly (x −50 / −20 / −40, y as given). (H)
- **Dot colours**: the team's +0x4b4/+0x4b8/+0x4bc and keeper +0x4c0/+0x4c4/+0x4c8 after kick-off are what the screen uses; the recording takes them from there, so the RNG kit choice of `008d4a40` is the engine's own. (H)
- **Turf inputs**: condition = stadium +0x1e, covered = stadium +0x1c bit 0, capacity = stadium +0x30, temperature = MATCH +0x5a, date = SI_DATE at MATCH +0xc. Save 222 match 1051: condition 4 (dry), capacity 27000, 26 °C, 3 August 2003 15:00. Brescia match 203: condition 4, capacity 69041, 8 °C, 17 February 2010 19:30. (H)
- **Ball at the holder's feet**: the recording adds `ball_at_feet`'s in-pitch offset (table at 4.1.5 `00dbf120`) to the holder's position but not its pull back for a holder beyond the lines. (M)


## 12. Name colours, icon list and playback speed (V7, 2026-12-09)

Read from the 4.1.5 exe; checked against the two recorded matches and the 4.1.5 videos where noted.

- **Name colours** (`00595c80`, run from `0059a880`, `00598950` and `0059c550`, i.e. when the commentary bar or the view changes): for each icon whose object is a person, the person's statistics record (+0xc60) decides: sent off (+0x1a) or two bookings (+0x19 == 2) sets flag 4 and clears 2; one booking (any other non-zero +0x19) sets 2 and clears 4; none clears both. Other icons have both cleared. Flags 2 and 4 only colour a name that flag 1 shows (§5). (H for the rule, M for the moment it runs)
- **Icon list** (`00595770`): ball, then for the home team and then the away team every squad member in MATCH_TEAM +0x44c order (count +0x528) whose +0xc is not −1, then the officials and medics (`00595450`). So unused substitutes, substituted players and sent-off players all keep an icon. Kit: the keeper triple when +0x882 bit 0 is set and the man is on the pitch (+0x8a6 == 1) or +0xb68 is set; a bench player from squad index 11 on can also get it through an attribute test (`effective_attribute` == 0x14, at most two), not reproduced (L). Number: +0x82c. Name: +0x784 clear gives one name form (`008c5730`), set the other (`008c5800`); which forms they are was not read (M). Home icons come before away icons, so with the list drawn last to first the home team is on top. (H)
- **Players who leave**: status +0x8a6 becomes 3 when substituted and 2 when sent off. In both recorded matches they then walk to (−100, halfLength) and stay there, outside the touchline beyond the bench (x −50). The screen draws them there with their team's dot. (H from the recordings)
- **Live playback rate** (corrected in P3-UI4, 2026-12-10; `src/ui/pacing.js`): the session picks one of three client views for each stretch of the match (`005ae9c0`; message read by `0059c550`, stored at controller +0x2cc8 by `00596cb0`), and the step timer +0x2c20 checked by `0059d9f0` paces it:
  - view 1, the 2D pitch: one tick per update, timer T × 0.125 ms with T from the highlights bar speed (`00595d50`, 1000 when live, so 125 ms a tick, 8 ticks a second; positions are interpolated in between, `0059d9f0`). The Options speed plays no part. Within an update the controller also steps through quiet ticks (the loop in `0059ceb0`); reproduced in P3-UI5, see below.
  - view 2, fast-forward: up to 40 ticks, timer trunc(n × 10 / (speed × 8)) ms: 800 ticks a second at Normal, 1600 Fast, 400 Slow. No new commentary.
  - view 3, commentary pace: one tick, timer 1 ms (a GetTickCount deadline: about 64 a second). No step while the next commentary event has been reached and the bar has not taken it (unless +0x2cc9), or while the newest event still has lines to show. When the bar takes a line (`0059a880`) it sets both the line timer +0x2c50 and the step timer to trunc(d / speed); for the incident's key event (`008ea2a0`) to d. So each line holds the match d / speed.
  - Which view: Full Match (session +0x80 = 0, the lowest choice of the clients, `005ae160`) is view 1 throughout. Otherwise view 2 between highlights; inside one, Extended view 1, Key view 1 for the top ones (`005a5fa0`: incident +0x4c ≥ 5), view 2 for the other top-level ones and view 3 for the rest, Only Commentary view 3. The highlight list is built by `005aec90` (importance `008eadd0`); ported in P3-UI5, see below.
  - The earlier reading here (view 3 = the live 2D view, 64 ticks a second) was wrong: view 3 draws no pitch. The 4.1.5 videos' 12 match seconds a second were not in Full Match.
- **Highlights, quiet ticks and smoothing** (P3-UI5, 2026-12-10; `src/core/incidents.js`, `src/io/highlights.js`, `src/ui/pacing.js`):
  - The session plays the whole match once before it is watched (`005b0ac0` → `005aec90`, a tick at a time) and after every tick turns the new commentary records into highlights, five lists (watch modes 0–3 and a goals-only list 4). Per record: the level, the lead (how many records before it the highlight starts) and the kind (1 commentary only, 2 card-like, 3 play) from `008eadd0` (a 13-way switch on the code; the lead from byte +4 of the code's events.cfg record; a "close game" rule in the last minutes; goals `008ea8f0` level 7 with a replay window). Records under level 2 are dropped. Each list then has its own rules for the first tick (back to earlier records, clear of the kick-off and restart ticks), merging into the list's last highlight (gaps of 8 to 240 ticks by list and kind; never across the codes of `008ea810`), and the last tick, set when play next stops (`008d6a00`). The engine worker runs the same builder on the same memory after each tick and sends the lists as `highlights` rows. Verified: the lists equal the original's (`005aec90` run in Unicorn, `tools/match-oracle/highlights_oracle.py`) on 222-1051, 222-1062 and 222-1456, every field of every highlight. (H)
  - View choice (`005ae9c0`): inside a highlight [start, end) view 1 in Full Match, for play highlights the mode rates top (`005a5fa0`: Extended any, Key level ≥ 5, list 4 level 7, Only Commentary none) and for card-like ones in Extended; view 2 for other play highlights in Key; else view 3 (re-asked every 40 ticks). Outside: view 1 in Full Match (re-asked at the next highlight or 240 ticks), else view 2 (480). (H)
  - Quiet ticks (`0059ceb0`, view 1): after its one step the controller steps on, in the same update, while a restart is pending (`008d68c0` with 1) or state bit 0 is set, something is due (+0x42424, +0x6ce, or +0x5ee4 ahead), the referee's +0xa0, the restart tick +0x5edc and the queued +0x100/+0x104/+0x108 are 40 ticks back, the ball's +0x3f06 wait is over, the stretch has not ended, the bar is on its last line with no event under 16 ticks old waiting, and outside Full Match the highlight began more than 48 ticks ago and ends more than 40 ticks on. The engine half goes with each frame (`quiet`). (H for the rule; the sound check on controller +8 is the original with sound off, §13)
  - Smoothing (`0059d9f0`): every update copies each icon's current position to its previous one; a view-1 update sets the current one from the tick reached. Icons are drawn at prev + (cur − prev) × f, f = (now + period − deadline) / period (`00998f10`, not clamped); x, y and z, not the heading. The screen smooths x and y of people and x, y, z of the ball, and since P3-UI6 the people's lift (z) too. (H)
  - The bar (`0059a880`): in view 3, and in view 1 outside Full Match with the ball out of play, it skips to the highlight's first record; the key record's lines hold unscaled, as do all lines when the key record's events.cfg byte +3 is set (`008ecb60`'s flag, +0x2cdc); after the key record's last line (or more than 5 records past it) a view-3 highlight runs on in view 2 (+0x2cc9, `00596cb0`). (Superseded by the P3-UI6 reading below.)
- **The controller's bar, stretches and the settled tick** (P3-UI6, 2026-12-10; `src/ui/pacing.js` createBar / stretchMax / extendStretch, `src/ui/frame-driver.js`, `src/io/highlights.js` settled):
  - Timers (`00998fe0` set, `00999010` due): a deadline now + period (0 becomes 1); due once now is past it, then the deadline moves on one period. Never set: always due. (H)
  - The bar index +0x2c0e (line +0x2c10 of +0x2c11), run by `0059d9f0` after each step (`0059a880`): before a take, in view 3 the index is at least the highlight's first record − 1; in view 1 after a goal tick (MATCH +0x6cc) it goes back to the last kick-off record (codes 0x1fff/0x2000) and that is taken at once; otherwise, once on its last line, it moves to the newest record − 1 (records before the tick, `005980e0`), or, a record made in the tick just played with a prompt code (`008ea990`), to it at once; with the ball out of play outside Full Match to the highlight's first record − 1. A take (`00599010`): the next line, else the next record that is not silent (events.cfg byte +1). Never in view 2; otherwise when the line timer +0x2c50 is due, forced, or nothing is shown. (H)
  - Hold times: view 3 sets the step timer and the line timer to trunc(d / speed) (min(d, 1000 / speed) from speed 3 on), d unscaled for the key record's last line or byte +3 (+0x2cdc, per shown record). View 1's line timer is 700 ms, d for kick-off codes, for a restart set up with no kick under way (`008d68c0`, `008d1df0`, `008d1ce0`, +0x42414), and for level 6 or more (`008eadd0`) with none pending. The clear timer +0x2c80: d (view 3: d / speed) while lines are left; max(d, 3000) on a last line; 2000 after the key record's last line (view 3: max(d, 2000) / speed) or more than 5 records past the key once its tick has passed, which also sets +0x2cc9. So the 2000 ms floor is the clear time, not a step hold. (H)
  - Stretches: the session's answer (`005ae9c0`) is a view, the tick it lasts to (+0x2c94) and the most it may be drawn out to (+0x2c98, `005acfb0`: inside a highlight outside Full Match the last tick + 240 or the next highlight's start if sooner; else the last tick). The controller does not step past the last tick (`0059ceb0`). There (`0059b290`), outside Full Match and below the most, `00596160` draws it out by 8 (lines left; the ball out of play after the end in view 1; play going on past end + 8) or 16 (key record not reached within 16 ticks of the end) ticks, or else the rest up to the most is view 2. A view-2 stretch ends once the bar is cleared, a view-3 one once the bar has nothing left to take; then the session is asked again. After the key record's last line in view 3 the stretch is view 2 up to its most (`00596cb0` with 2). (H for the rules; the sound check on controller +8, §13)
  - The live page: a highlight's last tick is only known at the next stoppage, while the original builds its lists over the whole match first. The builder gives a settled tick: no later record or stoppage can change what the lists say up to it (`highlights.js` settled: the lead-back of the latest records, the referee and restart windows, the merge gaps of each list's open highlights). The worker plays on until the settled tick is past what the screen wants, and the screen does not step past it. Checked on 222-1051, 222-1062 and 222-1456; the views, stretches and quiet ticks the screen takes equal those from the finished lists in all four modes on 222-1051 (`src/test/ui-bar.test.js`).
- **Replay rate** (view mode 1, `0059a610`): the timer is trunc(T × n × 0.125) ms for n ticks with T = 4000 / 2000 / 1000 / 600 / 300 by the replay speed +0x2e10 (V2 rule); `0059dce0` drops the speed to 2 at the incident's tick and to 1 eight ticks later, so replays slow down at the moment itself. (H)
- **Mode 2** (fast-forward): up to 40 ticks per update, timer trunc(n × 10 / (speed × 8)) ms. (H.) It is the session's view 2 (see Live playback rate above), not a control of its own.


## 13. Controller details left by P3-UI6 (P4-W3, 2026-12-10)

Read from the 4.1.5 disassembly. Code: `src/ui/pacing.js` current, create; `src/ui/frame-driver.js` stretchView. Tests: `src/test/ui-controller-w3.test.js`.

- **The sound checks** (controller byte +8, dword +0xc). +8 means "a sound the controller started is still playing", +0xc is its channel. Only `0059ceb0` sets +8, from the return value of `MATCH_SOUNDS::play` (`0095b250`). In view 1 it plays SOUND_KICK_BALL when the ball was struck in the tick before (ball +4 = tick − 1, in play, ball +0x3f10 not 0x75..0x77), and the crowd chants SOUND_PLAYER_CHANT / SOUND_TEAM_CHANT for the match's sound records (MATCH +0x41dac, code 0x216c). `00994060` polls the DirectSound buffers from that channel on (vtable +0x24 GetStatus: playing and not looping). It returns the channel still playing, or −1. It returns 0 when there is no DirectSound object or the sound option byte `00d44ae3` is off. Two places read +8:
  - The quiet-tick loop in `0059ceb0` stops while the sound plays.
  - `00596160` at a stretch's end: with no highlight records (+0x2d30 == −1), a sound still playing lets the other draw-out checks run; otherwise the stretch is not drawn out.

  With no DirectSound object or the option off, the buffer functions `00993fc0` and `00994820` report nothing playing and fail, so `play` returns 0 and +8 stays 0 and neither check has any effect. The page plays no sound, so it matches the original with sound off. `extendStretch` returns 0 for startIdx −1, and the quiet loop has no sound term. Nothing changed. With sound on, the original's 2D view would show fewer quiet-tick bursts while kick sounds play; the page cannot reproduce this without the sound lengths. (H)
- **`005ad010`'s "mode bit"** is not a mode. The decompiler read it as the session's watch mode +0x80, but it is the function's own byte argument (`[esp+0x18]` after three pushes). The function finds the session's current highlight +0x6c for the tick +0x64 in the list of watch mode +0x80: the first whose last tick +0x48 is after the tick. Then:
  - Bit 2: when the next highlight starts before that one ends and has already started (start ≤ tick), take the next.
  - Bit 1: step back to the previous highlight while the found one has not started. No caller passes it: `005ae9c0`, `005ae160`, `005b1040` and `005b11e0` pass 2; `005ae240` passes 0.

  The view choice (`005ae9c0`) therefore takes a later, overlapping highlight once it has begun. The lists can overlap when a merge stops early: a level-7 highlight while the clock stands, or a no-merge key code (`008ea810`). The three sample matches have no overlaps in their final lists, so their decisions do not change. Ported in `pacing.js` current, which the session view, the stretches (`stretchMax`'s next highlight) and the tests' checks all use. (H)
- **The view before the first stretch.** The controller's constructor (`0059e310`) sets the view +0x2cc8 = 2 (fast-forward), the stretch end +0x2c94 = 0, the highlight copy +0x2d1c to −1s, and the watch mode +0x2d84 = 1. So until the session answers, `0059ceb0` does not step, and nothing is drawn on the pitch outside Full Match. The answer (`005b0d00` → `005ae9c0`, read by `0059c550`) then sets the view; a view byte of 0 keeps the current one. The page used to default to the 2D view while the lists were not yet settled. It now keeps the controller's view: the pacer starts in view 2, and after a seek the view stays as it was. Full Match draws the pitch in every view, so only the other modes show the difference: an empty pitch until the first answer, as in the original. (H)
- **The "behind" clear time** (`0059a880` from `0059ac36`): +0x2d30, +0x2d32 and +0x2d50 are fields of the controller's copy of a highlight (MATCH_KEY_INCIDENT at +0x2d1c):
  - +0x2d2c start, +0x2d30 first record, +0x2d32 key record, +0x2d34 the first record's copy;
  - +0x2d4c the key record's copy, whose tick is +0x2d50;
  - +0x2d64 last tick, +0x2d68 level, +0x2d69 kind.

  Only two places write them. The constructor sets −1. `0059c550` reads the session's answer into them (MATCH_KEY_INCIDENT read through vtable +8; written by `005a5fd0`). The session sends the highlight `005ae9c0` chose: the current one, the next one when the tick is before it, or all −1 when none is left (`005a5ef0` copies it). A change of +0x2d32 clears +0x2cc9 and +0x2cca. `005b0d00`, when it is not asked for a stretch (second argument 0, from `005b14a0`), sends the blank highlight with view 2 up to the current tick.

  On a last line, when the key record index is > −1 (signed word), the bar is more than 5 records past it, and the key record's tick is before the tick shown, the clear time is 2000 ms (view 3: 2000 / speed) and +0x2cc9 is set. This happens in single-player matches. Since P3-UI6 the bar (`createBar`, `inc.endIdx` / `inc.keyTick`) has done it whenever the engine's lists drive the page. On 222-1051 it fires 10 times in Extended, all in view 1 (for example ticks 8062..8122, records 496..502, key record 490 at tick 7820), and never in Key or Only Commentary. In those two modes the key record's last line ends the stretch first. Without the engine's lists (the mock, recordings without texts), the screen's own queue uses a stand-in instead (`match-screen.js`: more than 5 lines waiting). (H)



## 14. Viewing modes, replays and the Options menu (P4-W6, 2026-12-11)

Read from the 4.1.5 disassembly and checked against the running original (`copy/web-ref/index.md` §7). Code: `src/ui/replay.js` (the rules), `src/ui/frame-driver.js` replay (the playback), `src/ui/match-screen.js` (menu, tabs, bar, header). Tests: `src/test/ui-modes-w6.test.js`.

- **Options menu** (`0059ef80`, built by `005a0660` from the controller's +0x2cc0 speed, +0x2d84 watch mode and +0x2d85 replays): Replays > No / Yes ('norp' / 'glrp'), Speed > Very Slow / Slow / Medium / Fast / Very Fast, Highlights > Full Match / Extended / Key / Only Commentary, then Save. The current choice of each submenu carries the check ('tick'). The three submenus are only offered outside the highlights viewer (+0x12f4 −1 or 1000000; `00595c50` greys them otherwise). Not from `match controls.xml` (its 3-speed "Speed" and "Incidents" popups belong to the debugging panel). Save is greyed while the match is played and enabled at full time (reference 010, 094); the page has nothing to save, so it does nothing. (H)
- **Speed multipliers** (`005a0660`, doubles at `00d23200`..`00d23220`): Very Slow 0.6, Slow 0.72, Medium 1.0, Fast 3.0, Very Fast 8.0. They scale the FAST and COMMENTARY views (§12: trunc(n × 10 / (speed × 8)) ms per fast update, trunc(d / speed) per line, min(d, 1000 / speed) from speed 3 on); the 2D view runs at the highlights bar's speed, so in Full Match the Options speed changes nothing, as the emulator showed. The +/− keys step through the five values (ours). (H)
- **Defaults and keeping them**: MATCH_SESSION's constructor `005b1ce0` sets watch mode +0x80 = 1 (Extended), replays +0x81 = 1, speed +0x78 = 1.0; the controller `0059e310` the same at +0x2d84, +0x2d85, +0x2cc0. Then three stored values override them (`009955c0` → `00995330`, a value under HKCU in the registry; speed stored in thousandths). Each change is written back (`005acb70` speed, `005acc60` replays, via `00995210`), so a choice holds for later matches. The reference's Key comes from the emulator's own registry. The page: Extended / Medium / Yes without a stored choice, the choice kept in `localStorage` (`cm0304.match.options`). (H)
- **The 2D tab between highlights** (`00596cb0`, the controller's view change): to view 1, `00595a40` remembers the panel shown in +0x2ce0 unless it is the 2D pitch ('hilg') or the debug panel, and enables ('iten') and chooses ('sltd') the 2D tab; from view 1 to another, `00595b80` chooses +0x2ce0 again (the Overview when 0) and the 2D tab is greyed ('itds'). A panel the user chooses is remembered (`0059a0a0`). The controller starts in view 2 with the Overview chosen (+0x2de8 = 'bmin'). In Full Match the view is 1 throughout, so only the first answer switches to the pitch. (H)
- **In-match goal replay** (`0059dce0`, live controller state 4): when a stretch is over (`0059b290`), `00596370` decides: the controller's copy of the session's highlight (+0x2d1c) has a replay window (+0x50 and +0x58 not −1), its last tick (+0x48) is not after the tick shown, the replay match (+0x2c1c) does not exist or its tick is not past the highlight's start (each highlight once), Replays is Yes and the level is 7 or more. Then `0059a610(+0x50, +0x58, +0x54)` re-simulates a copy of the match from a saved state up to +0x50 and shows it in view 1 up to +0x58; the shown match (+0x30) is the copy, so the score box and the clock show the replayed moment (reference 221: the score before the goal). The window (`src/io/highlights.js`): from max(start, goal tick − 0x30), slow at max(start, tick − 0x10), to tick + 4. While it runs, the bar speed +0x2e10 drops to 2 (250 ms a tick) at the slow tick and to 1 (500 ms) eight ticks later (`0059dce0` with `005963d0`). At the end `0059b3b0` goes back to the live match with +0x2e10 = 3 and view 3 set directly (no tab change). The page plays the recorded frames of that window again (it keeps every frame), with frame event 'replay' (the big R, drawn by the renderer's replay icon), and holds the live match meanwhile. (H)
  - The page's difference: its lists grow while the match is played, and a highlight is open (last tick −1) until play next stops. The original's check (`jg`) would pass −1, but its lists are final before the match is watched. An open highlight is not replayed here, or the next highlight, which the session sends between highlights, would be replayed before it is played.
  - The quiet-tick loop of `0059ceb0` is not run inside replays (the windows are a few seconds of play around a goal).
- **Info bar** (`005a0660`): while a replay or the viewer plays, Options and both Tactics buttons are hidden and one button reads "Exit Replay" (in-match replay, `005963d0`), "Exit Highlights" (a run, +0x2e0c not −1) or "Exit Highlight". Exit (`0059be70`) of an in-match replay is `0059b3b0`. The highlights bar is the viewer's only; an in-match replay shows none (reference 022). (H)
- **Post-match viewer**: the report panel (`005a95d0`) has a "View Highlights" popup: Goals, Key, Extended, playing lists 4, 2 and 1 (`005a9b40` 'vwah' → `0059bc90(−1, list, 0, 1)`). `0059bc90` sets the list as the watch mode, finds the first highlight with `00597aa0` (from an index on or back, the first that rates top for the list, `005a5fa0`, and is play, +0x4d == 3) and the next one (+0x2e0c), and replays start..last tick with no slow-down (without its goal-window flag; with it, max(start, +0x50 − 0x20)..+0x58). At the end of each (`0059dce0`) the next of the run plays, and after the last the viewer exits. The bar (`005a2700`): Replay plays the current one again (in an in-match replay `0059bc70`, the same window), Next / Previous the next top play highlight either way, nothing when there is none (the page greys the button then, reference 097/099), the speed popup sets +0x2e10 1..5 (Very Slow .. Very Fast; T = 4000 .. 300, §12). The header shows the replayed frame's period, minute and score. Exit: the reference returns to the Overview with the 2D tab greyed; `0059be70`'s `00595b80` would choose the remembered panel (+0x2ce0), which after a click on the Report tab is the report. The page follows the reference (M). (H for the rules)
- **Not done**: a click on a report line plays that one highlight of list 1 (`005a9af0` 'vwhl'); the original's popup opens only while the button is held, the page's also on a click.

## 15. The 2D pitch against the running original (P4-W5, 2026-12-11)

Compared with the original 4.1.5 in the web emulator at 800 × 600 (`copy/web-ref/index.md` §6; ours in `copy/ui-qa/w5/`). Code: `src/render/icons.js` (label, icon slot), `src/render/renderer.js` (triggers, keeper per icon), `src/io/frames.js` (pitchNames, iconKits, refCalls), `src/ui/frame-driver.js`, `src/ui/match-screen.js` renderTeams and lineShown, `src/ui/commentary.js` (line.card). Tests: `src/test/render-w5.test.js`.

- **Pitch size per stadium.** The layout (`009d74f0`, §2) is height-limited at this aspect, so the green keeps its height and its width and line box follow the stadium's length and width. The reference measures Highbury 1.46 and Villa Park 1.60 (line box length : width), which fits pitches of about 1140 × 780 and 1170 × 735 in the same widget. Engine mode already used the match's stadium record (+8 length, +0xc width): `frames.js` doc.pitch → `frame-driver.js` renderOptions → the renderer. Checked in the page: 222-1051 (1100 × 750) and 111-1501 (1140 × 740) give bitmaps 737 × 532 and 770 × 533. (H)
- **Name labels.** Which players: the engine sets +0xb20 for the people in the current action (the passer, target, tackler and so on, `outer-match.js`), and the controller shows the name of a person whose +0xb20 is set (§11). In 222-1051 about two frames in three have one label. Drawing (PERSON_ICON draw `009db5c0`): the skin's font (flags 0x204, `009d2000`) one size smaller; its colour from the skin, yellow (`00d45528`) with flag 2, else red (`00d45514`) with flag 4 (flag 2 is tested first); a second colour of black (`00d454f8`). The text box is the text's width + 2 by its height + 2, at x − trunc(w / 2) − 1 and the dot box's bottom + 2; the text is drawn left-aligned and centred in height (align flags 6, `00978050`). Because the second colour differs from the first, `00977810` / `009780c0` draw the text nine times: the eight one-pixel offsets in black, then the text itself. The reference's labels look like a black box because these edges merge at this size. The page used a 2.5-pixel stroke before. (H)
- **Name form.** The icon list (`00595770`) names a person by `008c5730`, which asks his name object (+0x788) for "surname" (or uses the string at +0x798), when +0x784 is clear, and by `008c5800`, "reversed_initial" (+0x7a4, e.g. "Surname, I"), when it is set. +0x784 marks a team-mate with the same surname (`person.js`). The page used the full name for those. The recorder now copies both strings (`pitchNames`). The screen takes the one +0x784 picks. (H for the choice; M that the name object gives the same text as the saved copies)
- **Keeper colours per icon** (`00595770`): per team, over MATCH_TEAM +0x44c (count +0x528), skipping +0xc == −1. A person gets the keeper triple when his keeper flag +0x882 bit 0 is set and he is on the pitch (+0x8a6 == 1) or +0xb68 is set. He also gets it when he is at squad index 11 or later, not on the pitch, fewer than two of the team's icons have keeper colours so far, and `effective_attribute(0, 0)` (`008f8800`: below 12 the raw byte +0x7bc) is 20. The colours stay with the icon, so they follow the person, not the role-0 slot. The recorder reads it at kick-off (`iconKits`, `frames.js` keeperIcons). The screen passes `keepers` per slot and the subs' keeper flag. In 222-1051 both teams get squad 0 and 11. (H for the rule; M for the moment, see §8)
- **Bench row.** Placement is the engine's (§10 Sideline): the substitutes stand at x −50, slot 11 nearest the halfway line. The sub keeper is squad index 11 in the samples, so he sits nearest the line, as in the reference. Players who leave walk to (−100, halfLength), outside the bitmap's top edge, so they vanish from view. The reference's sub waiting on the touchline (233) is the engine moving him. In the samples the AI substitutions come on at a stoppage straight from x −50, so the drop is not seen; the screen draws whatever positions the engine gives. (H for the drawing)
- **The white dots** are the medical staff (§10 Sideline, `009f8570`): each team's physio at (−20, halfLength), below the bench (both physios overlap there, P), and the two doctors at (−40, length − 40) and (−40, length), the top right (+). They are white with a red letter. Our page already drew them.
- **Event icon slot** (PITCH_WITH_PLAYERS +0xb74 image, +0xb88 state, timer +0xb78 with a 500 ms period set in the ctor `009d8200`, alpha +0xb94):
  - Set (`009d8670`): the image, timer restarted, alpha 0, and the state given.
  - Each update (`009d7990`), with f = elapsed / 500:
    - states 1, 2 and 6 fade in at trunc(f × 255); past f = 1 they become 5, 4 and 7;
    - states 3 and 7 fade out at trunc((1 − f) × 255); past 0 they become 0 and 6;
    - state 5 holds until f > 5 (2.5 s, 5.0 at `0xbecc58`), then becomes 3;
    - any other state is opaque.
  - The draw (`009d8900`) paints at that alpha and drops the image at state 0.
  - So a card or the flag fades in for 0.5 s, holds for 2.5 s and fades out for 0.5 s. The replay R blinks every 0.5 s.
  - Triggers:
    - Replay: the controller sets the pitch property 'ispl' while a replay shows (`0059d9f0`). Turning it on sets the R with state 6; turning it off sets state 3 and keeps the timer (`009d89b0`). Replay frames carry event 'replay' (P4-W6).
    - Offside: each update, if the referee's (MATCH +0x78) call tick +0x9c is after the last one the controller saw (+0x2d88), the panel shown is the 2D pitch ('hilg') or the debug pitch ('mpdb'), the slot is empty (+0xb88 == 0) and the call's kind +0x90 is 0x200, the flag is set with state 1 (`0059d9f0`). Either way +0x2d88 takes the call's tick. The recorder adds `refCalls` rows. Frames carry `refCall`. The renderer keeps the controller's last-seen tick, but it is only called while the pitch is drawn, so after a pause in drawing (over 250 ms) or a seek (back, or forward over 480 ticks) it marks the call as seen without the flag.
    - Cards: when the bar takes a line (`0059a880`) and the pitch is shown with the slot empty, `008ec820` looks for `<Y>` or `<y>` in that line of the record's text (lines split at '|'), then `008ec9c0` looks for `<R>` or `<r>`. These give the yellow or the red card (images `00f9135c` and `00f91360`), state 1. `commentary.js` marks such a line (`card`), and `lineShown` cues the renderer.
  - Checked in the page: 222-1051 raises the flag at tick 3561 (the call noted in tick 3560), and it holds, then fades. A yellow-card line shows the card in 111-1501. (H)
- **Ball shadow and officials**: unchanged; they match the reference (shadow offset trunc(z × 0.75) px, not scaled; R and A black with white letters, the assistants on the touchlines).
- **Dot size at 800 × 600**: the page lays out at 1024 × 768 and scales by 0.78125 (ui-notes §10), and so does the reference. Our dot (r 6 at 1024, about 11 px across with the outline at 800) is the same size as the reference's (about 11 px). See §8 item 1 for the number's glyphs.


## 16. The controller's write to +0xb20 (review item R2, P5-R2, 2026-12-11)

Read from the 4.1.5 disassembly; measured with `tools/match-oracle/r2_hook.js`, `r2_census.js`, `r2_unicorn.py` and `r2_scan_b20.py` (results in `copy/r2/`).

- **The rule** (`0059ceb0`, icon loop `0059d878`..`0059d983`, store `0059d92e`): this runs only when the controller's view +0x2cc8 is 1 (the 2D pitch). It runs once per controller update, after that update's step and any quiet ticks, and only while the pitch widget +0x12fc exists. For each icon whose object is a MATCH_PLAYER (type byte +0x10 == 4; the ball, officials and medics get no object), the controller clears +0xb20 = 0 when all three hold: +0xb20 is set, the player's last planned tick +0x34 is before the shown match's tick +0xb0, and his status +0x8a6 is not 1, 4 or 7. So it only clears players who have left the pitch and stopped walking: 2 sent off, 3 replaced, 5 hurt and off, 8 bench. No 4.1.5 engine code writes status 7. (H)
- **Which MATCH it writes**: the controller's own copy (+0x30). `0059b5f0` builds that copy from the match stream it receives (+0x2ce8) and `0059bfe0` steps it (MATCH::simulate on +0x30). It is not the session's match. The session's match produces the highlight lists (`005b0ac0`, played without a screen, then rebuilt). It also produces the result the game keeps: `0061acc0` plays the session's MATCH (+8) to the end without a screen and runs the post-match step `0061a120` on it. So in the original, watching can never change the stored result or the highlights; at most it changes the copy on screen. The per-tick check of the copy against the session's random index (`0059bfe0` → `00597c00`, rebuild on divergence) is on only in "safe match" mode (`005ac800`: `-safe_match`, or a processor-architecture byte of 1). An x86 PC reports 2, so by default the check is off. (H)
- **Engine readers of +0xb20** (every displacement 0xb20 in the exe): writers set it to 1 on the people of an event (`008d7313`..`008e6472`, `0093e3da`..`0093e666`, `00948564`, `008e23cd`). It is cleared by leave_pitch (`0090c134`), the walk-off at a half's end (`0095dc92`) and setup_for_kickoff (`00907884`). The only reader is the time-wasting block of MATCH_PLAYER::action (`0093f504`, `0093f5ce`), which runs for players on the pitch. The other read, `00906abe`, is MATCH_PLAYER's field-by-field equality method (`009060d0`, virtual), which real matches never reach. Of the players the controller clears, only the bench (8) can come back on, so the write could matter only if a bench player had +0xb20 set. (H)
- **Measured** (all 82 whole-match snapshots, 20 saves, `copy/acceptance/sample.tsv`): the write applied at every loop head, an upper bound for Full Match, Extended and every other watch mode, cleared nothing in any match. The census found 615 players leaving the pitch (568 replaced, 34 hurt, 13 sent off), none with +0xb20 set then or later; +0xb20 was only ever set on statuses 1 and 4. No bench player was marked, and no player came on marked. (H)
- **Model check in Unicorn** (222-1051, 222-1062):
  - The same write applied to the original's memory at every loop head also clears nothing. On 222-1051 the original's loop heads (random index, match objects with +0xb20 masked) are the same as the JS port's with the hook.
  - A negative control clears +0xb20 of players on the pitch instead. The masked state then diverges from the screenless run at tick 18 (1051) and tick 24 (1062), through +0xb24 in the time-wasting block. The JS port with the same hook gives the same state as the original at every one of the 35,821 / 35,537 loop heads and the same full-time MATCH_STATS. In both, the score and the stats do not change.
- **For the page**: the worker's engine is the session's match, and the screen only reads it (`frames.js` label() applies the rule without writing), so the page needs no change. This is not an exception: the page shows the match the original stores, and for the original's own on-screen copy the write has no effect in any measured match.
