---
name: cm0304-web-emulator
description: Play the ORIGINAL Championship Manager 03/04 (4.1.5) in the retroonline.net browser emulator with the Playwright MCP browser, to watch real matches and compare them with our match page (decision D6). Use whenever a task needs to see how the original looks or behaves on screen - match screen, 2D pitch, panels, commentary bar, options menu, replays, highlights, pacing, fixture box, bottom buttons - or to capture reference screenshots, resume the saved emulator game, advance the in-game calendar to a match, or check a visual rule against the running game, even if the user only says "look at the real game", "check in the original", "对照原版", or "去模拟器里看看".
---

# Watching the original in the web emulator

The original game runs in a Windows emulator on retroonline.net. Use it to see
what the original does on screen. Don't use it to pull out data: numbers and
rules come from the exe (`cm0304-exe-re` skill) and from Unicorn
(`tools/match-oracle/`).

- **Game page:** `https://retroonline.net/Windows/%E5%86%A0%E5%86%9B%E8%B6%B3%E7%90%83%E7%BB%8F%E7%90%864%2003-04%E8%B5%9B%E5%AD%A3%20CD%E7%89%88`
- **Version:** 4.1.5 (the version we port), but the interface is English. Chinese wording and fonts still come from the Chinese edition's data.
- **Resolution:** 800 × 600, the Windows desktop size. The game has no resolution option. Its 800 × 600 screen is the 1024 × 768 layout scaled by 0.78125.

## Rules that come with it

- **Allowed by D6 (2026-12-10) only for visual comparison.** Everything else stays as `CLAUDE.md` says: the original's code runs only in Unicorn, never on this Mac.
- **Screenshots of the original are original content.**
  - Keep them under `copy/web-ref/` (gitignored).
  - Never put them, or text copied from them (commentary lines, player names, team names), into git.
  - Describe what you saw in your own words.
- **One browser, one user.** The Playwright MCP browser is a single shared session.
  - Only one stream may drive it at a time. Say so in the stream's task.
  - Every other stream uses its own headless Chromium through `src/test/browser-kit.js` to look at our page.
- **Don't reload or close the emulator tab** unless you mean to start over. Loading takes about 5 minutes, and the live game state is lost.

## Where things are

- `copy/web-ref/index.md` is the reference library from stream P4-REF1. It has 13 sections: bottom buttons, fixture box, incidents, header, commentary bar, 2D pitch, viewing modes and replays, pacing, half and full time, subs, options, saves, and what is still open. **Read it first; the answer may already be there.**
- `copy/web-ref/ref1/NNN-*.png` holds about 100 screenshots, numbered by match:
  - 000–105: Community Shield
  - 200s: Premier League home
  - 250s: friendly
  - 270s: Premier League away
  - 290s: a Premier League game that was the only one in its time slot
- `copy/web-ref/notes-raw.txt` is the running log, with timings.
- `copy/web-ref/js/` holds the Playwright snippets that were used.
- `copy/web-ref/run1/` holds the first comparison shots: `ro-*` are the original, `ours-*` are our page.
- **Saves:**
  - In-game save "ref1", in the default games folder.
  - The browser-side save, made with the toolbar button 保存.
  - Downloaded copies: `copy/web-ref/ref1/save-after-community-shield.ddyx` and `save-after-villa-20aug.ddyx`.
- **The test club:** Arsenal, manager "test manager", England only, 4 divisions, started 13 July 2003.

## Getting in

1. Check the open tabs first: `browser_tabs` or `context().pages()`. If a retroonline tab is open, reuse it.
2. Otherwise open the game page. A first-visit modal appears; close it with `locator('#firstTimeModal').getByText('关闭', {exact: true})`, because a plain '关闭' matches two buttons.
3. Wait for Windows and the game to load (about 5 minutes).
   - To resume, use the toolbar's load-save option (or upload a `.ddyx`), then load the in-game save "ref1".
   - A new game takes about 4 more minutes to build.
4. **Switch the mouse to pass-through.** Click the toolbar button whose title starts with "鼠标捕捉模式" so that it reads pass-through (直通). In capture mode, automated clicks are ignored.

## Driving it

The game is drawn into `#canvas`, an OffscreenCanvas.

- **Pixels:** `getContext` fails, so use `page.locator('#canvas').screenshot({path})` to get pixels.
- **Coordinates:** give positions relative to the canvas bounding box. The canvas CSS box is about 826 × 620, so 1 game pixel ≈ 1.0325 CSS pixels.
- **Clicks only register when they look human.** Move in several steps, wait, then press and release slowly:

  ```js
  const b = await page.locator('#canvas').boundingBox();
  const click = async (x, y) => {
    await page.mouse.move(b.x + x, b.y + y, { steps: 8 });
    await page.waitForTimeout(500);
    await page.mouse.down(); await page.waitForTimeout(180); await page.mouse.up();
  };
  ```

  Faster settings (5 steps, 300 ms, 100 ms) work most of the time but miss menu items. When a click seems ignored, take a screenshot before trying again.
- **Run one `browser_run_code_unsafe` per step** and keep each under about 2 minutes. Longer calls are moved to the background. Each call starts by recomputing `b`.
- **Move the mouse away after each click,** for example to (400, 30), so hover highlights don't show up in screenshots.
- **Menus behave in three ways:**
  - Options: a click toggles it.
  - "View Highlights" on the Report tab opens only while the button is held. Press, move to the item, then release.
  - Most dropdowns: a click opens them.
- **Keyboard:** `page.keyboard.type` works but loses capitals. Choose names that don't need them.
- **Timed sequences:** take clipped screenshots in a loop. For the clock alone, clip `{x: b.x+150, y: b.y+96, w: 60, h: 20}`. Then tile them with ffmpeg (`/opt/homebrew/bin`; PIL is not installed), for example `ffmpeg -i a.png -i b.png -filter_complex hstack=2 out.png`.

Screen positions (left nav, match tabs, bottom buttons, Options menu) and the
ways to move the calendar on are in `references/ui-map.md`. Ready-made
snippets are in `scripts/snippets.js`.

## Getting to a match quickly

- **Continue Game** (left nav, top) moves time on. It stops at every unread message.
  - Mark news read: News → Select All → "Mark As Read". The label toggles, so check it before clicking.
  - "Needs Response" offers block progress: Respond → Reject Proposal → "Reject all offers" → Yes.
- **Holiday is faster:** manager menu → Go On Holiday.
  - Choose reject all offers, do not buy, and a return date via Choose… → month → day → Set → OK.
  - Returning on "Next match" skips friendlies.
- **Friendlies:** Fixtures → Arrange Friendly.
- **Picking a side:** the tactics slots open player instructions, not a player list, and "Ask Assistant To Pick" did nothing. Use the squad screen instead.
  - Left-click each player's selection button. Each click fills the next free position, in the order GK, DR, DL, DC, DC, MR, ML, MC, MC, FC, FC.
  - Then Go To Match and confirm.
- **Kick-off:** the match screen opens paused at "Kick Off 0". The left-nav top button is Play/Pause.
- **Different competitions show different things.** The bottom buttons, for example, show 3, 4 or 5 depending on the competition.
  - Plan which kinds of match you need: league, cup, friendly, a league game alone in its time slot.
  - Cup ties come late in the calendar. The League Cup and Champions League start from mid-September.

## Measuring

- **Pacing:** the emulator is CPU-bound.
  - Every speed setting gives about 1.5–2.2 match seconds per real second, and it swings 1.4–2.9 over 30-second windows.
  - Use the emulator for what happens and in what order, not for speed ratios. Take speeds from the exe (the table at `00d23200`).
- **Sizes:** measure in the canvas screenshot, then divide by 1.0325 to get game pixels.
  - Our page at 800 × 600 uses the same scale rule (ui-notes §10), so the two can be compared directly.
  - For side-by-side images, shoot our page in headless Chromium at 800 × 600 and put the pair together with ffmpeg.
- **Settings persist across matches.** Highlights mode, speed and replays are kept by the game (in its registry), so they are not proof of the defaults. Read the defaults in the exe (`005b1ce0`, `0059e310`). Before you finish, put back any setting you changed.

## Before you stop

- Pause the match.
- Save in game ("ref1", or a new name you write down).
- Save with the toolbar's 保存.
- For a milestone, also use 下载存档 into `copy/web-ref/`.
- Write down where the game stands in `copy/web-ref/index.md` §12: date, match, score, settings.
- Add new screenshots to the index with a one-line description and the facts they show.
- List what you could not reach (§13), so the next session knows what is still missing.

## Known gaps (as of 2026-12-11)

Not seen yet:

- a cup tie;
- a red card;
- extra time;
- a penalty shoot-out;
- a substitution watched in 2D at the moment it happens.

The game was last left at Arsenal v Man Utd, paused at half time (0-1), with Replays Yes and Highlights Key.
