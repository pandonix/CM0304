# Screen map of the original at 800 × 600 (canvas CSS pixels)

All positions are relative to the `#canvas` bounding box, which is about 826 × 620. Divide by 1.0325 to get game pixels.

Positions marked "≈" were not clicked directly; they were worked out from neighbouring items. Take a screenshot to confirm before relying on them.

## Left nav (x ≈ 35)

| y | Button |
|---|---|
| 112 | Top button. Outside a match: Continue Game. In a match: Play/Pause. It shows "Processing" while busy. At full time it is Continue Game again. |
| 152 | Manager menu (Go On Holiday, …) |
| ≈ 188 | Competitions |
| ≈ 222 | Nations & Clubs |
| ≈ 258 | Screen History |
| ≈ 293 | Game Options: Preferences, Save, Save As, Quit, … |

## Match screen

**Header:** the period and minute box is at the top left, above the left nav. The team bars and score boxes run across the top.

**Main tabs (y = 81):**

| x | Tab |
|---|---|
| 151 | Overview |
| 300 | Match Stats |
| 447 | Action Zones |
| 597 | 2D Pitch |
| 745 | Report |

The 2D Pitch tab is greyed at half time, at full time, and between highlights in Key and Extended modes. Report becomes available at full time.

**Bottom panel buttons (y = 536):** there are 3 to 5 buttons, sharing the width equally:

- home stats;
- Player Ratings;
- Latest Scores, only when other matches of the same competition are being played at the same time;
- League Table, only in league matches;
- away stats.

**Commentary bar:** y ≈ 560–575. The "Last 5 Mins" / "Possession" bar replaces it when no line is showing.

**Bottom-right buttons (y = 603):**

- They are right-aligned and as wide as their text: "Options ▾", then "<Home> Tactics" and "<Away> Tactics".
- With Arsenal and Portsmouth, Options was at x ≈ 563. It moves with the team-name lengths, so find it from a screenshot.
- During a replay the group becomes a single "Exit Replay"; in the highlights viewer, "Exit Highlights".

## Options menu (Options button at (OX, 603))

**Top level:** click (OX, 603) to open it; a second click closes it. The rows sit just above the button:

| y | Row |
|---|---|
| ≈ 531 | Replays ▸ |
| 548 | Speed ▸ |
| 565 | Highlights ▸ |
| ≈ 582 | Save (greyed during play) |

**Opening a submenu:**

1. Hover the row at (OX − 7, rowY).
2. Slide right along the same row to (OX + 57, rowY), so the cursor stays inside the menu.
3. Click the item at (OX + 67, itemY).

**Speed items** (OX = 563):

| y | Speed |
|---|---|
| 532 | Very Slow |
| 549 | Slow |
| 566 | Medium |
| 583 | Fast |
| 600 | Very Fast |

**Highlights items** (OX 563–570):

| y | Mode |
|---|---|
| ≈ 549 | Full Match |
| 567 | Extended |
| 585 | Key |
| ≈ 602 | Only Commentary |

**Replays items:** No above Yes, at ≈ 532 and ≈ 549. Confirm with a screenshot.

**Check the result:** open the menu again and clip `{x: b.x+500, y: b.y+500, w: 260, h: 115}`. The current choice has a check mark.

## Clips worth reusing

| What | Clip (relative to the canvas) |
|---|---|
| Match clock in the 2D view | {x: 150, y: 96, w: 60, h: 20} |
| Header (period, minute, score, bench row) | {x: 0, y: 0, w: 826, h: 118} |
| Options menu area | {x: 500, y: 500, w: 260, h: 115} |
| 2D green area, Highbury-sized stadium | x 151–744, y 95–523 |
| 2D green area, Villa Park | x 128–767 |

## Calendar and screens outside the match

- **News:** Select All, then the "Mark As Read" button. It toggles between read and unread, so read the label before clicking.
- **Offers needing a response:** Respond → Reject Proposal → "Reject all offers" → Yes.
- **Holiday:** manager menu (35, 152) → Go On Holiday.
  - Choose reject all offers, do not buy, and a return date: Choose… → month → day → Set → OK.
  - Returning on "Next match" skips friendlies.
- **Fixtures → Arrange Friendly:** pick the opponent and a date. The rules "90 Mins + Penalties" were used.
- **Squad screen:** left-click a player's selection button to put him in the next free position: GK, DR, DL, DC, DC, MR, ML, MC, MC, FC, FC.
- **Tactics during a match:** clicking "<Team> Tactics" while the match plays pauses it. The button shows "Waiting" until a stoppage, then the tactics screen opens.
  - To substitute, drag a sub onto a starter.
  - The game also opens the tactics screen by itself when one of your players is injured.
