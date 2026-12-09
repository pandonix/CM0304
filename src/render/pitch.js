// 2D pitch geometry and pitch drawing, after PITCH / PITCH_WITH_PLAYERS of
// cm0304.exe 4.1.5 (same rules as 4.1.0). See docs/render-notes.md for the
// evidence behind every number here; the addresses in the comments are the
// 4.1.0 ones, and the notes give the 4.1.5 address next to each.
//
// Coordinates:
// - World ("engine") units: the first coordinate x runs across the pitch
//   (0..width), the second y along it (0..length). Default pitch 1100 x 750,
//   i.e. 110 x 75 yards in tenths of a yard. The match screen passes the
//   stadium's own length and width (match info +8 / +0xc) and the goal depth
//   (+0x20) to the pitch widget (00594170 -> 009c7e50).
// - Logical pixels: the widget's own pixel grid (CSS pixels on the web). The
//   canvas backing store is scaled by devicePixelRatio by the renderer.
//
// The pure functions (layout, toScreen, markings) do the original's integer
// truncations so their results can be checked against the exe constants.
(function (root) {
  'use strict';

  const f32 = Math.fround;
  const trunc = Math.trunc;
  // C division of two ints, truncated towards zero (shorts in the original).
  const idiv = (a, b) => trunc(a / b);

  const DEFAULTS = Object.freeze({
    length: 1100,       // PITCH_WITH_PLAYERS +0xb08 default (009c8cd0); 'plen'
    width: 750,         // +0xb10 default; 'pwid'
    margin: 80,         // +0xb20: grass border around the touchlines, world units
    playerRadius: 6,    // +0xb18 = 'pprd' x 10: player dot base radius, world units
    goalDepth: 18,      // PITCH +0x88 default (009c60f0); drawn x 0.1 (1.8 yards)
    lineWidth: 2,       // PITCH +0x70
    lineColour: 0xffffffff, // PITCH +0x74 (white)
    lineAlpha: 0.8,     // PITCH +0x78
    stripeWidth: 0,     // PITCH +0x68; 0 = bitmap height >> 4
  });

  // 009c7fc0: fit the pitch (plus a margin on every side) into a W x H widget
  // with one scale for both axes, then centre it. Horizontal orientation (the
  // match screen; the 'vert' flag is only used by the tactics screen).
  function layout(W, H, opts) {
    const o = Object.assign({}, DEFAULTS, opts || {});
    const two = o.margin + o.margin;
    const sAlong = W / (two + o.length);
    const sAcross = H / (two + o.width);
    const s = sAlong < sAcross ? sAlong : sAcross;          // fcom, keep the smaller
    const pitchX = trunc(o.length * s);                      // pixels along the length
    const pitchY = trunc(o.width * s);
    const margin = trunc(o.margin * s);                      // PITCH +0x90
    const s10 = f32(s * 10);                                 // PITCH +0x6c, a float
    const ballBase = Math.max(2, trunc(s * 3));              // +0xb06
    const playerBase = Math.max(2, trunc(o.playerRadius * s)); // +0xb04
    const insetL = idiv(W - pitchX, 2);                      // PITCH +0x80
    const insetR = (W - pitchX) - insetL;                    // +0x84
    const insetT = idiv(H - pitchY, 2);                      // +0x82
    const insetB = (H - pitchY) - insetT;                    // +0x86
    const bw = pitchX + 2 * margin;                          // pitch bitmap size
    const bh = pitchY + 2 * margin;
    return {
      W, H, s, s10, pitchX, pitchY, margin, insetL, insetR, insetT, insetB,
      originX: insetL,              // +0xb2c (widget x is 0 here)
      originY: insetT,              // +0xb2e
      bitmapX: insetL - margin,     // where the pitch bitmap is blitted (009c5e40)
      bitmapY: insetT - margin,
      bw, bh, ballBase, playerBase,
      length: o.length, width: o.width, goalDepth: o.goalDepth,
      lineWidth: o.lineWidth, lineColour: o.lineColour, lineAlpha: o.lineAlpha,
      stripeWidth: o.stripeWidth || (bh >> 4),
    };
  }

  // 009c8be0 (horizontal branch): world -> widget pixel. The integer origin is
  // added before the truncation (fild + fadd, then _ftol).
  function toScreen(L, x, y) {
    return { x: trunc(L.originX + y * L.s), y: trunc(L.originY + x * L.s) };
  }

  // Inverse, for hit testing and tools (not in the original).
  function toWorld(L, px, py) {
    return { x: (py - L.originY) / L.s, y: (px - L.originX) / L.s };
  }

  // The markings of PITCH::vf40 (009c6790, horizontal branch from 009c7668),
  // as primitives in pitch-bitmap coordinates. Distances are in yards and are
  // scaled by s10 (pixels per yard) and truncated one by one.
  //   rect:   outline of the rectangle [x0..x1] x [y0..y1]; the line straddles
  //           each edge outwards (see drawMarkings)
  //   line:   vertical line at x from y0 to y1
  //   disc:   filled circle
  //   ring:   circle outline, optionally clipped to a rectangle
  function markings(L) {
    const m = L.margin, s10 = L.s10, lw = L.lineWidth;
    const T = k => trunc(s10 * k);          // _ftol(s10 * k); k may be negative
    const xR = L.bw - m, yB = L.bh - m;
    const cx = idiv(xR - m + 1, 2) + m;
    const cy = idiv(yB - m + 1, 2) + m;
    const out = [];
    out.push({ kind: 'rect', id: 'touchlines', x0: m, y0: m, x1: xR, y1: yB });
    out.push({ kind: 'line', id: 'halfway', x: cx, y0: m, y1: yB });
    out.push({ kind: 'disc', id: 'centre-spot', cx, cy, r: lw });
    if (lw % 2 === 0) out.push({ kind: 'disc', id: 'centre-spot-2', cx: cx - 1, cy, r: lw });
    out.push({ kind: 'ring', id: 'centre-circle', cx, cy, r: T(10) });
    const full = { y0: 0, y1: L.bh - 1 };  // the widget clip; whole bitmap here
    for (const [d, x0, end] of [[1, m, 'left'], [-1, xR, 'right']]) {
      const goalBack = x0 - d * trunc(s10 * L.goalDepth * 0.1);
      out.push(normRect({ kind: 'rect', id: end + '-goal', x0: x0 - d, y0: cy - T(4), x1: goalBack, y1: cy - T(-4) }));
      out.push(normRect({ kind: 'rect', id: end + '-six', x0: x0, y0: cy - T(-10), x1: x0 - d * T(-6), y1: cy - T(10) }));
      out.push(normRect({ kind: 'rect', id: end + '-box', x0: x0, y0: cy - T(-22), x1: x0 - d * T(-18), y1: cy - T(22) }));
      const spotX = x0 - d * T(-12);
      out.push({ kind: 'disc', id: end + '-spot', cx: spotX, cy, r: lw });
      const boxX = x0 - d * T(-18);
      // The arc shows outside the box only, beyond the box line's pixels.
      const arcEdge = boxX + d * (lw >> 1);
      out.push({ kind: 'ring', id: end + '-arc', cx: spotX, cy, r: T(10),
        clip: { x0: Math.min(arcEdge, cx), x1: Math.max(arcEdge, cx), y0: full.y0, y1: full.y1 } });
      const cr = trunc(s10);               // corner arc radius: one yard
      out.push({ kind: 'ring', id: end + '-corner-top', cx: x0, cy: m, r: cr,
        clip: { x0: Math.min(x0, cx), x1: Math.max(x0, cx), y0: m, y1: full.y1 } });
      out.push({ kind: 'ring', id: end + '-corner-bottom', cx: x0, cy: yB, r: cr,
        clip: { x0: Math.min(x0, cx), x1: Math.max(x0, cx), y0: full.y0, y1: yB } });
    }
    return { cx, cy, list: out };
  }

  function normRect(r) {
    if (r.x0 > r.x1) { const t = r.x0; r.x0 = r.x1; r.x1 = t; }
    if (r.y0 > r.y1) { const t = r.y0; r.y0 = r.y1; r.y1 = t; }
    return r;
  }

  // Pitch condition flags (PITCH +0x56, property 'cond'), and the grass
  // textures they select (PITCH::vf40 start; names from 00a988e0..00a98950).
  const COND = Object.freeze({ MUD: 1, MUD_SOME: 2, DRY: 4, MUD_HEAVY: 8, FROZEN: 0x10, SNOW: 0x20 });

  function textureNames(cond, rand) {
    cond = cond | 0;
    const t = { stripeA: 'lush', stripeB: 'normal', border: 'lush', wear: 'normal' };
    if (cond & COND.DRY) t.wear = 'dry';
    else if (cond & COND.MUD_HEAVY) t.wear = 'muddy';
    else if ((cond & COND.MUD) || ((cond & COND.MUD_SOME) && rand(10) > 5)) t.wear = 'muddy';
    else if (cond & COND.SNOW) { t.wear = t.stripeA = t.stripeB = 'snowy'; }
    else if (cond & COND.FROZEN) { t.wear = t.stripeA = t.stripeB = 'frozen'; }
    return t;
  }

  // 009c5eb0 + 009c5f20: how strongly the wear texture shows at bitmap pixel
  // (x, y). Zero along the touchlines, highest along the goal lines and the
  // halfway line in the middle of the pitch. Returns a factor; the caller
  // multiplies by 255.
  function wearCoef(L, wear) {
    const hx = idiv(L.bw - 2 * L.margin + 1, 2), hy = idiv(L.bh - 2 * L.margin + 1, 2);
    return wear / (hy * hy * (2 * hx * hx));
  }
  function wearWeight(L, c60, x, y) {
    const rx = L.margin, ry = L.margin, rw = L.bw - 2 * L.margin + 1, rh = L.bh - 2 * L.margin + 1;
    if (x < rx || y < ry || x > rx + rw - 1 || y > ry + rh - 1) {
      let d = ry - y;
      if (d < 0) d = (y - rh - ry) + 1;
      return d > 0 ? d / L.margin : 0.25;
    }
    const hx = idiv(rw, 2), hy = idiv(rh, 2);
    let px = x - rx, py = y - ry;
    if (px > hx) px = rw - px;
    if (py > hy) py = rh - py;
    const a = trunc(hx - px);
    return (a * a + px * px) * py * py * c60;
  }

  // Small deterministic generator for the grass grain. The original uses the
  // pitch's own MT19937 seeded from the stadium; the exact grain is noise and
  // is not reproduced.
  function grainRandom(seed) {
    let s = (seed >>> 0) || 0x9e3779b9;
    return n => {
      s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
      return n > 0 ? s % n : 0;
    };
  }

  // 009c6550 + 009c6230: fill the pitch bitmap. Stripes across the length
  // alternate between two textures; each pixel takes a random texel of the
  // stripe texture and blends in a random amount (0..weight x 255) of the
  // same texel of the wear texture. The border outside the touchlines uses one
  // texture. `tex` maps texture names to {w, h, data} (RGBA bytes).
  function fillGrass(L, tex, opts) {
    const o = opts || {};
    const rand = grainRandom(o.seed == null ? 1 : o.seed);
    const names = textureNames(o.condition || 0, rand);
    const A = need(tex, names.stripeA), B = need(tex, names.stripeB);
    const C = need(tex, names.wear), D = need(tex, names.border);
    const w = L.bw, h = L.bh, m = L.margin;
    const out = new Uint8ClampedArray(w * h * 4);
    // New bitmaps start in the colour 0xff606f30 (DAT_00d30e40, also the
    // colour key of the icon bitmaps). The stripes stop one row short of the
    // bottom border, so that row keeps it.
    for (let k = 0; k < out.length; k += 4) { out[k] = 0x60; out[k + 1] = 0x6f; out[k + 2] = 0x30; out[k + 3] = 255; }
    const c60 = wearCoef(L, o.wear == null ? 2.6 : o.wear);
    const blit = (x0, y0, x1, y1, T, U) => {   // inclusive-exclusive, clipped
      x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(w, x1); y1 = Math.min(h, y1);
      const tw = Math.min(T.w, U.w), th = Math.min(T.h, U.h);
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const ty = rand(th), tx = rand(tw);
          const i = (ty * T.w + tx) * 4, j = (ty * U.w + tx) * 4;
          let lim = trunc(wearWeight(L, c60, x, y) * 255);
          if (lim > 255) lim = 255;
          const t = rand(lim);
          const k = (y * w + x) * 4;
          out[k] = (T.data[i] * (255 - t) + U.data[j] * t) >> 8;
          out[k + 1] = (T.data[i + 1] * (255 - t) + U.data[j + 1] * t) >> 8;
          out[k + 2] = (T.data[i + 2] * (255 - t) + U.data[j + 2] * t) >> 8;
          out[k + 3] = 255;
        }
      }
    };
    const sw = L.stripeWidth;
    let useA = true;
    for (let x = m; x < w - m; x += sw) {
      blit(x, m, x + sw, h - m, useA ? A : B, C);
      useA = !useA;
    }
    blit(0, 0, w, m, D, D);                    // border: top, bottom, left, right
    blit(0, h - m + 1, w, h, D, D);
    blit(0, 0, m, h, D, D);
    blit(w - m + 1, 0, w, h, D, D);
    return { width: w, height: h, data: out, textures: names };
  }

  function need(tex, name) {
    const t = tex && tex[name];
    if (!t) throw new Error('missing grass texture: ' + name);
    return t;
  }

  // Draw the markings on a 2D context whose unit is one bitmap pixel.
  // Rectangles and lines are drawn as whole pixels. The frame routine
  // 0099e550 (4.1.5) first grows the rectangle by lw >> 1 on every side and
  // then draws lw one-pixel frames, each 1 px inside the last. The marking
  // code passes the rectangle as [x0..x1] inclusive (width x1 - x0 + 1), so
  // for lw = 2 the line covers [x0 - 1, x0] and [x1, x1 + 1]: half outside,
  // half on the edge. Within one rectangle the frames do not overlap, so
  // each pixel is blended once. This matches screenshots 04 and 05 and the
  // 4.1.5 recording line for line. Circles are anti-aliased, as the
  // original's are (centre circle edge pixels are blended).
  function drawMarkings(ctx, L) {
    const mk = markings(L);
    const lw = L.lineWidth;
    ctx.save();
    ctx.globalAlpha = L.lineAlpha;
    const col = argbCss(L.lineColour);
    ctx.fillStyle = col; ctx.strokeStyle = col;
    for (const p of mk.list) {
      if (p.kind === 'rect') {
        const a = lw >> 1;
        const x0 = p.x0 - a, y0 = p.y0 - a, x1 = p.x1 + (lw - a) + 1, y1 = p.y1 + (lw - a) + 1;   // outer box, exclusive end
        const w = x1 - x0, h = y1 - y0;
        // four strips without overlap so the alpha is uniform
        ctx.fillRect(x0, y0, w, lw);
        ctx.fillRect(x0, y1 - lw, w, lw);
        ctx.fillRect(x0, y0 + lw, lw, h - 2 * lw);
        ctx.fillRect(x1 - lw, y0 + lw, lw, h - 2 * lw);
      } else if (p.kind === 'line') {
        const a = (lw >> 1);
        // 0099dc60: a separate blended strip from y0 to y1 inclusive, so the
        // touchlines' inner rows under it are blended twice (as screenshot
        // 05 shows: brighter pixels where the halfway line meets them).
        ctx.fillRect(p.x - a, p.y0, lw, p.y1 - p.y0 + 1);
      }
    }
    for (const p of mk.list) {
      if (p.kind === 'disc') {
        ctx.beginPath(); ctx.arc(p.cx + 0.5, p.cy + 0.5, p.r - 0.5, 0, Math.PI * 2); ctx.fill();
      } else if (p.kind === 'ring') {
        ctx.save();
        if (p.clip) {
          ctx.beginPath();
          ctx.rect(p.clip.x0, p.clip.y0, p.clip.x1 - p.clip.x0 + 1, p.clip.y1 - p.clip.y0 + 1);
          ctx.clip();
        }
        ctx.lineWidth = lw;
        ctx.beginPath(); ctx.arc(p.cx + 0.5, p.cy + 0.5, p.r + 0.25, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();
    return mk;
  }

  // 0xAARRGGBB -> CSS colour.
  function argbCss(c, alphaScale) {
    c >>>= 0;
    const a = ((c >>> 24) & 255) / 255 * (alphaScale == null ? 1 : alphaScale);
    return `rgba(${(c >>> 16) & 255},${(c >>> 8) & 255},${c & 255},${+a.toFixed(4)})`;
  }

  const api = { DEFAULTS, COND, layout, toScreen, toWorld, markings, textureNames,
    wearCoef, wearWeight, fillGrass, drawMarkings, argbCss, grainRandom };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMRenderPitch = api;
})(this);
