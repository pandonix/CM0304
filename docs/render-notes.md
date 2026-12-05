# 2D 比赛画面绘制规则（M7 研究笔记）

These notes cover the drawing rules of the original 2D pitch, worked out by static reading of `cm0304.exe` 4.1.0 (Ghidra export plus disassembly where the decompiler hides float maths). Everything here is described in our own words. No decompiled code is copied. Addresses are function entry points or data addresses in the 4.1.0 exe, and `+0x..` offsets are fields of the object named.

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
| `MATCH_CONTROLLER` | Writes icon positions every step. The main update is `0059bbd0`. |

## 2. Units, pitch size and layout

| Rule | Evidence | Conf |
| --- | --- | --- |
| The pitch widget defaults to length 1100 and width 750, in tenths of a yard (110 × 75 yd). Margin is 80 units, player-dot property 6, font size 10. | Widget ctor `009c8cd0` (+0xb20 margin, +0xb18 dot ×10, +0xb45/+0xb46 font sizes) | H |
| A match overrides the size from the stadium's match info: length, width and goal depth. Without match info the defaults are 1100, 750 and 18. | `00594170` → `009c7e50` (args from match info +0x8, +0xc, +0x20) | H |
| Markings are in yards. They are scaled by `s10 = float(s × 10)`, which is why the units are tenths of a yard. | `009c6790`, constant 10.0 at `0xacb7a0` | H |
| Scale fit: `s = min(W / (length + 2·margin), H / (width + 2·margin))`. The pitch always fits completely, with no scrolling or camera. Pixel sizes are truncated: `pitchX = trunc(length·s)`, `pitchY = trunc(width·s)`, `margin = trunc(80·s)`. Leftover space is split as `left = (W − pitchX) div 2`, with the remainder going right, and the same rule applies top and bottom. | Layout `009c7fc0` | H |
| Icon base sizes are `playerBase = max(2, trunc(6·s))` and `ballBase = max(2, trunc(3·s))`. | `009c7fc0`, constant 3.0 at `0xacb5d0`, fields +0xb04 and +0xb06 | H |
| World to screen, horizontal mode: `px = trunc(left + y·s)`, `py = trunc(top + x·s)`. The origin is an integer and the float sum is truncated. The vertical mode is used only by the tactics screen. | `009c8be0`, scale double +0xb38, origins +0xb2c, +0xb2e, +0xb30 | H |
| Engine frame `x` runs across the pitch (0..750) and `y` runs along it (0..1100). Icon world[0] is the engine x and world[1] is the engine y. | `0059bbd0` with `0094bf40` and `008bbac0` | M (stream A should confirm against the ported state) |
| The renderer default is 1100 × 750 with goal depth 18, changeable through `options.pitch`. | — | — |

For the 768 × 534 match panel (1024 × 768 screen), these rules give `s = 0.58681`, a pitch of 645 × 440 px, a 46 px margin, a 737 × 532 bitmap at (15, 1), player base 3 and ball base 2.

## 3. Grass

| Rule | Evidence | Conf |
| --- | --- | --- |
| The grass is a bitmap of the pitch plus the margin, built once and cached. It is pre-filled with `0xff606f30`. | `009c6550`, `009c6230` | H |
| Textures are the 32 × 32 GIFs in `data/graphics/textures/grass/`, read by name. | Strings at `00a988e0..` | H |
| Default textures: stripes alternate lush and normal, the border (margin area) is lush, and the wear texture is normal. With the DRY flag, wear uses dry. With MUD, MUD_HEAVY, or MUD_SOME plus a random(10) > 5, wear uses muddy. With SNOW every texture is snowy, and with FROZEN every texture is frozen. | `009c6550` | H |
| Stripes are vertical (across the screen x), start at the touchline, and are `bitmapHeight >> 4` px wide when the stripe-width property is 0. They cover rows `margin .. bh−margin−1`. | `009c6550`, PITCH ctor `009c60f0` | H |
| Each pixel takes one random texel position, used in both the stripe texture and the wear texture. It blends them with `t = random(min(255, trunc(weight·255)))` and `out = (a·(255−t) + b·t) >> 8`. | `009c6230` | H |
| The wear weight is greatest on the goal lines and the halfway line and zero on the touchlines. Folded distances give a quadratic shape scaled by `wear / (hy²·2hx²)`. Outside the pitch it is distance/margin, or 0.25. | `009c5eb0`, `009c5f20` | H (formula), M (folding detail) |
| The wear amount is random in 2.00–3.49, then multiplied by condition factors and `(1.25 − p·1e−5)`, then clamped to 1..5. The renderer takes it as `options.wear` (default 2.6). | `009c5bf0` | M |
| The grass RNG is the pitch's own RANDOM, seeded from stadium data, so the exact noise is not reproduced. We use `options.grassSeed` with xorshift. | `009c60b0` | M (seed source not traced) |

## 4. Markings

These are drawn by PITCH vf40 `009c6790` (horizontal branch near `009c7668`). All sizes are in yards × `s10`, truncated.

| Rule | Evidence | Conf |
| --- | --- | --- |
| Line width is 2 px, colour white, alpha 0.8 (`0.8·255` as the alpha byte). | PITCH ctor `009c60f0`, 255.0 at `0xacff08`; the observed line colour e2e6d4 on grass fits 0.8 | H |
| Rectangles are drawn inward. Sizes in yards: <ul><li>touchline rectangle</li><li>halfway line at the centre</li><li>centre circle, radius 10</li><li>centre spot, plus a second disc beside it when the line width is even</li><li>six-yard box: 6 deep, ±10 wide</li><li>penalty box: 18 deep, ±22 wide</li><li>penalty spot at 12</li><li>D arc: radius 10 around the spot, clipped outside the box</li><li>corner arcs: radius 1</li><li>goal: ±4 wide, `goalDepth·0.1` yd deep outside the line</li></ul> | Float constants `0xc3cdb8..0xc3cdd0` (−12, 22, −22, −18, −10, −6, −4), 10 at `0xc30480`, 4 at `0xacb5fc`, 0.1 at `0xacb5b8` | H (sizes), M (pixel rounding of arcs) |

## 5. Icons

| Rule | Evidence | Conf |
| --- | --- | --- |
| The size step is `trunc(z·4)`, clamped to 0..4. | `009e7dd0`, 4.0 at `0xbeb028` | H |
| Player z comes from a per-step state byte: 1 gives 1.0 (in the air), 0xfe gives 0 (on the ground), 0 or 0xff gives 0.5 (standing). The frame field is `lift`, default 0.5. | `0059bbd0` | H (mapping), M (meaning of the states) |
| Player dot radius is `playerBase + step`. When that is below the font size (10), the radius grows by 1 and the number font drops to 9. The box is `2r + 5`. | `009cc6d0` | H |
| Dot drawing order: <ol><li>fill</li><li>2 px outline in the kit outline colour</li><li>white rims at alpha 0x7f on the upper-left quarter</li><li>black rims at alpha 0x3f on the lower-right quarter</li><li>bold number in the kit number colour</li></ol> | `009cc3f0` | H (order and colours), M (exact rim pixels) |
| The player shadow is a disc in `0x80202020`, offset `trunc(z·5)` px down and right. | `009cc0a0`, 5.0 at `0xbdcd80` | H |
| Heading marks are two radius-2 discs in the number colour, placed on the rim at ±20° from the facing direction. The displayed angle is engine heading + 90. | `009cc0a0`, `009cd820`/`009cd850`, `009cc640` | M (engine heading unit and zero direction are assumed: degrees, 0 = +y) |
| Kit colours come in triples (fill, outline, number) for home, home keeper, away, away keeper, officials and medics. The team triples come from MATCH_TEAM +0x4b4/+0x4bc/+0x4b8 and keeper +0x4c0... The team builder derives them from club kit colours and can force a white outline. The renderer takes them as options. | `009c7e10`, `005942e0`, `FUN_00958510` | H (slots), L (derivation from the kit: not reproduced) |
| Officials have a black fill with white outline and letter (MATCH +0x6c4/+0x6c0). Letters are R for the referee and A for assistants. Medics are white with a red letter: P for the physio and + for the doctor. | `009e8450`, `009e84f0`, string at `00bf4e8c` | H |
| Name label: 9 px, centred, top at box bottom + 2. It shows when icon flag 1 is set. Flag 2 makes it yellow and flag 4 makes it red; otherwise it is white with a dark edge. | `009cc0a0`, `009cc990` | H (flags, position), L (outline style from screenshots) |
| Ball: `z_icon = z_engine·0.01`, so the size step changes every 25 height units. Radius is `ballBase + step`, or `2·ballBase + step` with the big flag. Colour `0xfffff000`. The shadow disc is `0x80202020`, offset `trunc(z_icon·75)` px down and right (not scaled with the pitch). | `0059bbd0`, `009e8220`, `009e82f0`, 75.0 at `0xbecf40`, colour from `DAT_00d313f8` via `00596700` | H |
| Draw order: the icon list is drawn last to first. It is created as ball, home players, away players, then officials and medics. So officials are at the bottom, home players sit above away players, and the ball is on top. | `009c82f0` | H |
| Event icons (yellow, red, offside, replay) are the 32 × 32 PNGs in `pitch/icons/`, drawn 17 px inside the bottom-right touchline corner. Offside shows when the referee decision is 0x200. | `009c9140`, strings `00a989c0..`, `0059c710` | H |

## 6. Clock and controls

| Rule | Evidence | Conf |
| --- | --- | --- |
| The clock box sits at the bitmap's top-left + 4 and is sized to "000:00" + 4. 8 engine steps make one game second: seconds = `(t % 480) >> 3`. Minutes also carry a match-length factor (+0xa0f40) that is not modelled. | `0059c710`, `009c7fc0` | H (position, step rate), L (colours: sampled from screenshot 05) |
| The '+' buttons at the top right change the icon size (properties `ppsz` and `pprd`). The substitute and bench icon rows at the top are not implemented. | `match.xml`, widget ctor | M |

## 7. Comparison with the reference screenshots

QA screenshots are in `copy/render-qa/` (gitignored).

- **Screenshot 04 (4.1.4 JPEG)**:
  - The original's bitmap is 737 × 532 at x 172+15, which matches this layout.
  - Touchline and halfway columns and rows are within 1 px (ref 232/555/878 against ours 233/555/877; ref 164/605 against ours 165/604).
  - The box edges differ by 1 px.
  - Ours is 2 px shorter overall, so that stadium's pitch is probably slightly longer than 1100. The real stadium size goes in through `options.pitch`.
- **Screenshots 01 (4.1.5) and 05 (4.1.4 PNG)**: the pitch is stretched to fill the widget, with touchlines at about x 218..892 and y 165..605, and the x and y scales differ. That is not the 4.1.0 layout code.
- **Dot zoom (`05-dots-zoom-x4.png`)**: radius, outline, rims and number size match the original at about 1 px.

## 8. Open questions

1. The 4.1.4/4.1.5 stretched layout (screenshots 01 and 05) does not follow the 4.1.0 min-scale fit. A later version may have changed `009c7fc0`. We follow 4.1.0.
2. Number and label font. The skin font ids are system fonts (Chianti BT Bold, VAG Rounded BT), so the exact face used on the pitch is unknown. The default is Tahoma bold, and it can be set with `fontFamily`.
3. The engine units of `z` (ball height) and `heading` should be confirmed by stream A from the ported state.
4. Kit derivation and the clash rule (`FUN_00958510`) are not reproduced. Colours are inputs.
5. The grass RNG seed comes from stadium data and is not traced, so the noise pattern differs from the original pixel by pixel. The structure is the same.
6. Bench and substitute icons, the '+' size buttons and the clock's match-length factor are not implemented.
