// Playwright snippets for the retroonline emulator (Playwright MCP tool
// browser_run_code_unsafe). Paste one function body per call; replace the
// __PLACEHOLDERS__. Coordinates are canvas CSS pixels (references/ui-map.md).
// Screenshots go under copy/web-ref/ (gitignored) - never into git.

// --- common header: put at the start of every snippet --------------------
const HEADER = `
const D = '/Users/insunny/Documents/CM0304/copy/web-ref/__DIR__/';
const b = await page.locator('#canvas').boundingBox();
const click = async (x, y) => {           // human-like: slow move, wait, slow press
  await page.mouse.move(b.x + x, b.y + y, { steps: 8 });
  await page.waitForTimeout(500);
  await page.mouse.down(); await page.waitForTimeout(180); await page.mouse.up();
};
const away = async () => { await page.mouse.move(b.x + 400, b.y + 30, { steps: 3 }); await page.waitForTimeout(300); };
const shot = async (n) => { await page.locator('#canvas').screenshot({ path: D + n }); };
const clip = async (n, x, y, w, h) => { await page.screenshot({ path: D + n, clip: { x: b.x + x, y: b.y + y, width: w, height: h } }); };
`;

// 1. Click a list of points, screenshot after each (name or null).
//    L = [[x, y, '201-name.png'], [x, y, null], ...]
async function clickAndShoot(page) {
  /* HEADER */
  const L = __LIST__;
  for (const [x, y, n] of L) { await click(x, y); await page.waitForTimeout(1800); await away(); if (n) await shot(n); }
  return 'ok';
}

// 2. Play and switch to the 2D Pitch tab.
async function play2d(page) {
  /* HEADER */
  await click(35, 112); await page.waitForTimeout(1500);
  await click(597, 81); await away();
  return 'ok';
}

// 3. Pick an Options submenu item. OX = Options button x (find it in a
//    screenshot); ROW = parent row y (548 Speed, 565 Highlights, ~531
//    Replays); ITEM = item y (ui-map.md). Then re-open and clip to verify.
async function optionsPick(page) {
  /* HEADER */
  const OX = __OX__, ROW = __ROW__, ITEM = __ITEM__;
  await click(OX, 603); await page.waitForTimeout(1000);
  await page.mouse.move(b.x + OX - 7, b.y + ROW, { steps: 5 }); await page.waitForTimeout(900);
  await page.mouse.move(b.x + OX + 57, b.y + ROW, { steps: 5 }); await page.waitForTimeout(400);
  await page.mouse.move(b.x + OX + 67, b.y + ITEM, { steps: 4 }); await page.waitForTimeout(500);
  await page.mouse.down(); await page.waitForTimeout(180); await page.mouse.up(); await page.waitForTimeout(800);
  // verify: open again, hover the row, clip the menu, close
  await click(OX, 603); await page.waitForTimeout(1000);
  await page.mouse.move(b.x + OX - 7, b.y + ROW, { steps: 5 }); await page.waitForTimeout(1000);
  await clip('menu-check.png', 500, 500, 260, 115);
  await click(OX, 603); await page.waitForTimeout(800); await away();
  return 'ok';
}

// 4. Timed sequence: N clipped shots every MS ms; returns the real times so
//    match seconds per real second can be read off the clock images.
//    Keep N * MS under ~100 s per call (longer calls go to the background).
async function timed(page) {
  /* HEADER */
  const TAG = '__TAG__', N = __N__, MS = __MS__;
  await away();
  const t = [];
  for (let i = 0; i < N; i++) {
    if (i) await page.waitForTimeout(MS);
    t.push(Date.now());
    await clip(`${TAG}-${i}.png`, 150, 96, 60, 20);   // the 2D clock; use 0,0,826,118 for the header strip
  }
  return t.map(x => x - t[0]).join(',');
}

// 5. Held-button dropdown (Report tab "View Highlights"): press, move to the
//    item while holding, release.
async function holdPick(page) {
  /* HEADER */
  const [BX, BY, IX, IY] = __BUTTON_AND_ITEM__;
  await page.mouse.move(b.x + BX, b.y + BY, { steps: 8 }); await page.waitForTimeout(500);
  await page.mouse.down(); await page.waitForTimeout(600);
  await page.mouse.move(b.x + IX, b.y + IY, { steps: 6 }); await page.waitForTimeout(400);
  await page.mouse.up(); await page.waitForTimeout(1000); await away();
  return 'ok';
}

module.exports = { HEADER, clickAndShoot, play2d, optionsPick, timed, holdPick };
