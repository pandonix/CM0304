// Pitch icons: player dots, officials, the ball and the event icon, after
// PITCH_ICON / PERSON_ICON / PLAYER_ICON / BALL_ICON of cm0304.exe 4.1.5
// (rules first read from 4.1.0 and re-checked on 4.1.5; addresses in
// comments are 4.1.0 ones unless marked, mapped in docs/render-notes.md).
// Size rules are pure functions (tested in src/test/render.test.js); the draw
// functions take a 2D context in logical pixels.
(function (root) {
  'use strict';

  const trunc = Math.trunc;
  const idiv = (a, b) => trunc(a / b);
  const Pitch = (typeof module !== 'undefined' && module.exports)
    ? require('./pitch.js') : root.CMRenderPitch;
  const css = Pitch.argbCss;

  // Fixed colours of the original (0xAARRGGBB).
  const COLOURS = Object.freeze({
    black: 0xff000000,        // DAT_00d313c8
    white: 0xffffffff,        // DAT_00d313cc
    ball: 0xfffff000,         // DAT_00d313f8, passed to the ball icon (00596700)
    shadow: 0x80202020,       // ball and player shadow discs (009e8220, 009cc6d0)
    labelYellow: 0xfffff000,  // name label, icon flag 2
    labelRed: 0xffe00000,     // name label, icon flag 4 (DAT_00d313e4)
  });

  // Colour sets of the pitch widget (+0xabc + i * 12): fill, outline, number.
  // 0 home, 1 home keeper, 2 away, 3 away keeper (MATCH_TEAM +0x4b4/+0x4bc/
  // +0x4b8 and +0x4c0/+0x4c8/+0x4c4, set by 005942e0), 4 officials (MATCH
  // +0x6c4 fill, +0x6c0 outline and letter), 5 medical staff (white, white,
  // red letter).
  const KIT = Object.freeze({ HOME: 0, HOME_GK: 1, AWAY: 2, AWAY_GK: 3, OFFICIAL: 4, MEDICAL: 5 });
  const DEFAULT_OFFICIALS = Object.freeze({ fill: 0xff000000, outline: 0xffffffff, text: 0xffffffff });
  const MEDICAL = Object.freeze({ fill: 0xffffffff, outline: 0xffffffff, text: 0xffe00000 });

  // MATCH_TEAM::create_squad (00964720, 4.1.5): a team's dot colours come
  // from the club kit in use, whose three colours are foreground (the
  // number, +0x4b8), background (the fill, +0x4b4) and trim (the outline,
  // +0x4bc). Missing kit: white number on blue 0xff0030a0 with a black trim.
  // A number that would not read on its fill is then made white:
  //   - fill black and number in the blue family, or
  //   - fill in the blue family and number black, or
  //   - one of them blue and the other in the red family.
  // When that happens and the trim equals the fill or the old number, the
  // trim takes the old number.
  // "Family" means within 99 of one of the palette words below, compared as
  // whole 32-bit ARGB values, as 008d15c0 / 008d1750 do.
  // The away-kit choice against the home kit and the keepers' kits are made
  // in 008d4a40 with the engine's logged RNG, so they belong to the engine
  // and arrive here as inputs.
  const PALETTE = Object.freeze({
    black: 0xff000000, white: 0xffffffff,
    blues: [0xff002060, 0xff002080, 0xff0030a0, 0xff0050d0, 0xff60c0ff, 0xff001040, 0xff102060, 0xff009edf, 0xff122c69],
    reds: [0xffe00000, 0xffb00000, 0xff901000],
  });
  const near = (c, list) => list.some(k => Math.abs((c >>> 0) - k) <= 99);
  function squadKit(kit) {
    const k = kit || {};
    let text = k.foreground == null ? PALETTE.white : k.foreground >>> 0;
    const fill = k.background == null ? 0xff0030a0 : k.background >>> 0;
    let outline = k.trim == null ? PALETTE.black : k.trim >>> 0;
    const blue = c => near(c, PALETTE.blues), red = c => near(c, PALETTE.reds);
    const { black, white } = PALETTE;
    const clash = (fill === black && blue(text)) || (blue(fill) && text === black) ||
      (blue(fill) && red(text)) || (red(fill) && blue(text));
    if (clash) {
      if (outline === fill || outline === text) outline = text;
      text = white;
    }
    return { fill, outline, text };
  }

  // PITCH_ICON::vf8 (009e7dd0): the size step from the icon's third world
  // coordinate, trunc(z * 4) clamped to 0..4.
  function sizeLevel(z) {
    const l = trunc(z * 4);
    return l > 4 ? 4 : (l < 0 ? 0 : l);
  }

  // The match controller (0059bbd0) gives players z = 1.0, 0.5 or 0 from a
  // per-step state byte (1 -> 1.0, 0xfe -> 0, 0 or 0xff -> 0.5). The renderer
  // takes it as `lift` with 0.5 for a normal standing player.
  const LIFT_DEFAULT = 0.5;

  // PERSON_ICON::vf11 (009cc6d0): dot radius and number font size.
  // base = max(2, trunc(6 * s)) (+0xb04); radius = base + level; a dot smaller
  // than the font size (10) grows by one pixel and the font drops to 9.
  function playerDot(L, level, fontSize) {
    const fs = fontSize == null ? 10 : fontSize;
    let r = L.playerBase + level, font = fs;
    if (r < fs) { r += 1; font = fs - 1; }
    return { r, font, box: 2 * r + 5 };
  }

  // Player shadow offset in pixels (009cc0a0): trunc(z * 5) down and right.
  const playerShadowOffset = lift => trunc(lift * 5);

  // The ball icon gets z = engine height * 0.01 (0059bbd0); size step as
  // above, shadow offset trunc(z * 75) pixels down and right (009e82f0).
  // The offset does not scale with the pitch.
  function ballZ(zEngine) { return zEngine * 0.01; }
  function ballLevel(zEngine) { return sizeLevel(ballZ(zEngine)); }
  function ballShadowOffset(zEngine) { return trunc(ballZ(zEngine) * 75); }
  // BALL_ICON::vf11 (009e8220): radius = base + level, or 2 * base + level
  // with ball flag 1; base = max(2, trunc(3 * s)) (+0xb06).
  // 4.1.5 (BALL_ICON draw 009f8290): the big ball adds two thirds of the
  // height step, truncated; 4.1.0 (009e8220) doubled the base instead.
  function ballRadius(L, level, big) {
    return big ? L.ballBase + Math.trunc(2 * level / 3) : L.ballBase + level;
  }

  // Heading marks (009cc0a0): two small discs (radius 2, number colour) on
  // the dot's rim at +-20 degrees from the facing direction. The displayed
  // angle is engine heading + 90 on the horizontal pitch (009e7dd0); 0 points
  // up the screen and angles turn clockwise.
  function headingMarks(r, heading) {
    const a = (((heading | 0) + 90) % 360 + 360) % 360;
    const rr = idiv(2 * r + 5, 2) - 1;
    const out = [];
    for (let d = a - 20; d <= a + 20; d += 40) {
      const rad = (d % 360) * Math.PI / 180;
      out.push({ dx: trunc(Math.sin(rad) * rr), dy: -trunc(Math.cos(rad) * rr) });
    }
    return out;
  }

  function disc(ctx, x, y, r, fill) {
    ctx.fillStyle = fill;
    ctx.beginPath(); ctx.arc(x + 0.5, y + 0.5, Math.max(0.5, r - 0.5), 0, Math.PI * 2); ctx.fill();
  }
  function ring(ctx, x, y, r, width, colour, from, to) {
    ctx.strokeStyle = colour; ctx.lineWidth = width;
    ctx.beginPath(); ctx.arc(x + 0.5, y + 0.5, r + width / 2 - 0.75, from == null ? 0 : from, to == null ? Math.PI * 2 : to);
    ctx.stroke();
  }

  // One person icon (player, official or medic) centred on pixel (x, y).
  // Order as in PERSON_ICON::vf4: shadow, heading marks, dot, then the name.
  function drawPerson(ctx, L, p) {
    const level = sizeLevel(p.lift == null ? LIFT_DEFAULT : p.lift);
    const d = playerDot(L, level, p.fontSize);
    const kit = p.kit;
    const off = playerShadowOffset(p.lift == null ? LIFT_DEFAULT : p.lift);
    if (p.marks !== false) {
      disc(ctx, p.x + off, p.y + off, d.r, css(COLOURS.shadow));
      if (p.heading != null) {
        for (const m of headingMarks(d.r, p.heading)) disc(ctx, p.x + m.dx, p.y + m.dy, 2, css(kit.text));
      }
    }
    // 009cc3f0: fill, 2-pixel outline, then a light rim on the upper left
    // quarter and a dark rim on the lower right quarter.
    disc(ctx, p.x, p.y, d.r, css(kit.fill));
    ring(ctx, p.x, p.y, d.r, 2, css(kit.outline));
    ctx.save();
    ctx.beginPath(); ctx.rect(p.x - d.r - 2, p.y - d.r - 2, d.r + 3, d.r + 3); ctx.clip();
    ring(ctx, p.x, p.y, d.r - 1, 1, css(COLOURS.white, 0x7f / 255));
    ring(ctx, p.x, p.y, d.r, 1, css(COLOURS.white, 0x7f / 255));
    ctx.restore();
    ctx.save();
    ctx.beginPath(); ctx.rect(p.x, p.y, d.r + 3, d.r + 3); ctx.clip();
    ring(ctx, p.x, p.y, d.r - 1, 1, css(COLOURS.black, 0x3f / 255));
    ring(ctx, p.x, p.y, d.r + 1, 1, css(COLOURS.black, 0x3f / 255));
    ctx.restore();
    if (p.text != null && p.text !== '') {
      ctx.fillStyle = css(kit.text);
      ctx.font = `bold ${d.font}px ${p.fontFamily}`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(p.text), p.x + 0.5, p.y + 1);
    }
    if (p.name && p.label) drawName(ctx, p.x, p.y + idiv(d.box, 2) + 2, p.name, p.label, p.fontFamily);
    return d;
  }

  // Name under the dot (009cc0a0, 009cc990): size 9, top at dot box bottom
  // + 2, centred. Flag 2 yellow, 4 red, otherwise white with a dark edge as in
  // the reference screenshots.
  function drawName(ctx, x, top, name, label, family) {
    const colour = (label & 4) ? COLOURS.labelRed : (label & 2) ? COLOURS.labelYellow : COLOURS.white;
    ctx.save();
    ctx.font = `bold 9px ${family}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.lineJoin = 'round'; ctx.lineWidth = 2.5;
    ctx.strokeStyle = css(COLOURS.black);
    ctx.strokeText(name, x, top);
    ctx.fillStyle = css(colour);
    ctx.fillText(name, x, top);
    ctx.restore();
  }

  // BALL_ICON::vf4 (009e82f0): shadow disc at the offset, then the ball.
  function drawBall(ctx, L, b) {
    const level = ballLevel(b.z || 0);
    const r = ballRadius(L, level, b.big);
    const off = ballShadowOffset(b.z || 0);
    disc(ctx, b.x + off, b.y + off, r, css(COLOURS.shadow));
    disc(ctx, b.x, b.y, r, css(b.colour == null ? COLOURS.ball : b.colour));
    return { r, off, level };
  }

  // 009c9140: event icons (cards, offside, replay) sit 17 pixels inside the
  // bottom-right corner of the touchline rectangle.
  function eventIconPos(L, w, h) {
    return { x: L.W - L.insetR - w - 17, y: L.H - L.insetB - h - 17 };
  }

  const api = { COLOURS, KIT, DEFAULT_OFFICIALS, MEDICAL, LIFT_DEFAULT, sizeLevel, playerDot,
    playerShadowOffset, ballZ, ballLevel, ballShadowOffset, ballRadius, headingMarks,
    drawPerson, drawName, drawBall, eventIconPos, squadKit, PALETTE, near };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMRenderIcons = api;
})(this);
