// Skin drawing helpers: the original skins are sets of 3-slice images
// (`<name>_left`, `_middle`, `_right`; vertical ones `_top`, `_middle`,
// `_bottom`) plus 9-slice boxes. Images come from the build (CM_MATCH_DATA
// .assets: key -> { url, w, h }); nothing from the original is in src/.
(function (root) {
  'use strict';

  let ASSETS = {};
  function setAssets(a) { ASSETS = a || {}; }
  function asset(key) { return ASSETS[key] || null; }
  function has(key) { return !!ASSETS[key]; }

  function css(el, styles) { Object.assign(el.style, styles); return el; }
  function layer(parent, key, styles) {
    const a = asset(key);
    const i = document.createElement('i');
    i.className = 'sk';
    css(i, Object.assign({ backgroundImage: a ? 'url("' + a.url + '")' : 'none' }, styles));
    parent.appendChild(i);
    return i;
  }

  // Horizontal 3-slice: left and right at their natural width, middle
  // stretched between them, all stretched to the element's height. The
  // layers are replaced when the state changes (normal/over/clicked/...).
  function slice3(el, base, state) {
    const pre = state ? base + '_' + state : base;
    const l = asset(pre + '_left') || asset(base + '_left');
    const r = asset(pre + '_right') || asset(base + '_right');
    let box = el.querySelector(':scope > .sk3');
    if (box) box.remove();
    box = document.createElement('span');
    box.className = 'sk3';
    el.insertBefore(box, el.firstChild);
    const lw = l ? l.w : 0, rw = r ? r.w : 0;
    layer(box, (asset(pre + '_left') ? pre : base) + '_left', { left: '0', width: lw + 'px', backgroundSize: '100% 100%' });
    layer(box, (asset(pre + '_middle') ? pre : base) + '_middle', { left: lw + 'px', right: rw + 'px', backgroundSize: '100% 100%' });
    layer(box, (asset(pre + '_right') ? pre : base) + '_right', { right: '0', width: rw + 'px', backgroundSize: '100% 100%' });
    return box;
  }

  // Vertical 3-slice (the menubar picture: _top, _middle, _bottom). The top
  // image is tall (763 px) and is cropped, not scaled.
  function slice3v(el, base) {
    const t = asset(base + '_top'), b = asset(base + '_bottom');
    const box = document.createElement('span');
    box.className = 'sk3';
    el.insertBefore(box, el.firstChild);
    const bh = b ? b.h : 0;
    layer(box, base + '_middle', { top: '0', bottom: bh + 'px', left: '0', right: '0', backgroundSize: '100% 1px', backgroundRepeat: 'repeat-y' });
    layer(box, base + '_top', { top: '0', bottom: bh + 'px', left: '0', right: '0', backgroundSize: '100% auto', backgroundRepeat: 'no-repeat' });
    layer(box, base + '_bottom', { bottom: '0', height: bh + 'px', left: '0', right: '0', backgroundSize: '100% 100%' });
    return box;
  }

  // 9-slice box (boxes/plain_*, menu/box_*).
  function slice9(el, base) {
    const tl = asset(base + '_top_left'), br = asset(base + '_bottom_right');
    const cw = tl ? tl.w : 0, ch = tl ? tl.h : 0, rw = br ? br.w : 0, rh = br ? br.h : 0;
    const box = document.createElement('span');
    box.className = 'sk3';
    el.insertBefore(box, el.firstChild);
    const S = '100% 100%';
    layer(box, base + '_middle_middle', { left: cw + 'px', right: rw + 'px', top: ch + 'px', bottom: rh + 'px', backgroundSize: S });
    layer(box, base + '_top_left', { left: 0, top: 0, width: cw + 'px', height: ch + 'px', backgroundSize: S });
    layer(box, base + '_top_middle', { left: cw + 'px', right: rw + 'px', top: 0, height: ch + 'px', backgroundSize: S });
    layer(box, base + '_top_right', { right: 0, top: 0, width: rw + 'px', height: ch + 'px', backgroundSize: S });
    layer(box, base + '_middle_left', { left: 0, top: ch + 'px', bottom: rh + 'px', width: cw + 'px', backgroundSize: S });
    layer(box, base + '_middle_right', { right: 0, top: ch + 'px', bottom: rh + 'px', width: rw + 'px', backgroundSize: S });
    layer(box, base + '_bottom_left', { top: 'auto', left: 0, bottom: 0, width: cw + 'px', height: rh + 'px', backgroundSize: S });
    layer(box, base + '_bottom_middle', { top: 'auto', left: cw + 'px', right: rw + 'px', bottom: 0, height: rh + 'px', backgroundSize: S });
    layer(box, base + '_bottom_right', { top: 'auto', right: 0, bottom: 0, width: rw + 'px', height: rh + 'px', backgroundSize: S });
    return box;
  }

  // Team colour on a red skin picture (the match title bar). The skin
  // images are drawn in red and the game recolours them with the team
  // colour (colour mode, skin property cmod). How the exe mixes the colour
  // was not recovered; this keeps the picture's light/dark texture and
  // scales it to the team colour (approximation, see docs/ui-notes.md).
  const tintCache = {};
  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = reject;
      im.src = url;
    });
  }
  async function tinted(key, rgb) {
    const id = key + '|' + rgb.join(',');
    if (tintCache[id]) return tintCache[id];
    const a = asset(key);
    if (!a) return null;
    const im = await loadImage(a.url);
    const c = document.createElement('canvas');
    c.width = im.naturalWidth; c.height = im.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(im, 0, 0);
    let d;
    try { d = g.getImageData(0, 0, c.width, c.height); } catch (e) { return a.url; } // file:// taint
    const p = d.data;
    // Reference: the median red and green of opaque pixels. Red carries the
    // shading, green above its median marks the pale highlight lines.
    const reds = [], greens = [];
    for (let i = 0; i < p.length; i += 4) if (p[i + 3] > 200) { reds.push(p[i]); greens.push(p[i + 1]); }
    const med = a => { a.sort((x, y) => x - y); return a.length ? a[a.length >> 1] : 0; };
    const ref = Math.max(1, med(reds)), gref = med(greens);
    for (let i = 0; i < p.length; i += 4) {
      const k = p[i] / ref;
      const h = Math.max(0, p[i + 1] - gref) / 255;
      for (let ch = 0; ch < 3; ch++) {
        const base = rgb[ch] * k;
        const v = base + (255 - base) * h;
        p[i + ch] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
    }
    g.putImageData(d, 0, 0);
    return (tintCache[id] = c.toDataURL());
  }
  async function slice3Tinted(el, base, rgb) {
    const box = slice3(el, base);
    const parts = box.children;
    const names = ['_left', '_middle', '_right'];
    for (let i = 0; i < 3; i++) {
      const url = await tinted(base + names[i], rgb);
      if (url) parts[i].style.backgroundImage = 'url("' + url + '")';
    }
    return box;
  }

  // Recolour of a skin picture to a colour ('rclr') around a grey
  // threshold ('rthr'), routine 0099d2c0 (called per picture from
  // 009f0e50 when the image set is loaded, 009d2be0). For every pixel:
  // grey = trunc((r + g + b) / 3); above the threshold the colour is
  // mixed towards white by a = trunc((grey - thr) * 255 / (255 - thr)),
  // below it towards black by a = trunc((thr - grey) * 255 / thr), each
  // channel (c * (255 - a) + target * a) >> 8; at the threshold the colour
  // itself. The picture keeps its own alpha.
  function recolourPixel(rgb, grey, thr) {
    if (grey > thr) {
      const a = Math.trunc((grey - thr) * 255 / (255 - thr));
      return rgb.map(c => (c * (255 - a) + 255 * a) >> 8);
    }
    if (grey < thr) {
      const a = Math.trunc((thr - grey) * 255 / thr);
      return rgb.map(c => (c * (255 - a)) >> 8);
    }
    return rgb.slice();
  }
  async function recoloured(key, rgb, thr) {
    const id = 'rclr|' + key + '|' + rgb.join(',') + '|' + thr;
    if (tintCache[id]) return tintCache[id];
    const a = asset(key);
    if (!a) return null;
    const im = await loadImage(a.url);
    const c = document.createElement('canvas');
    c.width = im.naturalWidth; c.height = im.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(im, 0, 0);
    let d;
    try { d = g.getImageData(0, 0, c.width, c.height); } catch (e) { return null; }
    const p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      const out = recolourPixel(rgb, Math.trunc((p[i] + p[i + 1] + p[i + 2]) / 3), thr);
      p[i] = out[0]; p[i + 1] = out[1]; p[i + 2] = out[2];
    }
    g.putImageData(d, 0, 0);
    return (tintCache[id] = c.toDataURL());
  }
  async function slice3Recoloured(el, base, rgb, thr) {
    const box = slice3(el, base);
    const names = ['_left', '_middle', '_right'];
    for (let i = 0; i < 3; i++) {
      const url = await recoloured(base + names[i], rgb, thr);
      if (url && box.children[i]) box.children[i].style.backgroundImage = 'url("' + url + '")';
    }
    return box;
  }

  const rgbCss = (c, a) => (a == null ? 'rgb(' + c.join(',') + ')' : 'rgba(' + c.join(',') + ',' + a + ')');

  // ------------------------------------------------- box border shading ---
  //
  // The 'thin_border' style (box style bit 4; box painter 0098dc00 loads
  // graphics/borders/thin_border_normal.pcx and calls 0098c010 -> 0099fb20
  // with a band width of 2). The border picture is a grey shade map: each
  // pixel's grey value g picks entry g of a 256-entry table built from the
  // box colour, and a band n px wide just inside the box edge is painted
  // with those entries. The picture is mapped like a 9-slice from its two
  // halves: a box column c <= half (half = min(box w, picture w) >> 1) reads
  // picture column c, one past w - half reads picture column
  // pictureW + (c - w), anything between reads the middle column `half`;
  // rows the same. With the box alpha at 1.0 (the commentary box sets
  // 'btrn' 1.0, 00599ac0) the entry replaces the pixel; the box is then
  // filled inside the band with its colour.

  // RGB -> HSL of the shade table (0099c8c0): channels times 1/255, l the
  // mid-range, hue by the sextant of the largest channel.
  function rgbToHsl(R, G, B) {
    const k = 0.00392156862745098;
    const r = R * k, g = G * k, b = B * k;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (min + max) * 0.5;
    let h = 0, s = 0;
    if (l > 0) {
      const d = max - min;
      s = d;
      if (d > 0) {
        s = d / (l > 0.5 ? (2 - max) - min : min + max);
        const inv = 1 / d;
        const rr = (max - r) * inv, gg = (max - g) * inv, bb = (max - b) * inv;
        if (r === max) h = g === min ? bb + 5 : 1 - gg;
        else if (g !== max) h = r === min ? gg + 3 : 5 - rr;
        else h = b === min ? rr + 1 : 3 - bb;
        h *= 0.16666666666666666;
      }
    }
    return [h, s, l];
  }

  // HSL -> RGB (0099cb10): sextant model, channels truncated after x255.
  function hslToRgb(h, s, l) {
    const v = l > 0.5 ? (s + l) - s * l : (s + 1) * l;
    if (!(v > 0)) return [0, 0, 0];
    const m = l + l - v;
    const sv = (v - m) / v;
    const h6 = h * 6;
    const sext = Math.trunc(h6 < 5 ? h6 : 5);
    const vsf = v * sv * (h6 - sext);
    const mid1 = m + vsf, mid2 = v - vsf;
    const out = [[v, mid1, m], [mid2, v, m], [m, v, mid1], [m, mid2, v], [mid1, m, v], [v, m, mid2]][sext];
    return out.map(x => Math.min(255, Math.trunc(x * 255) & 0xff));
  }

  // The 256 shades of a colour (0099fb20 table): below 128 the colour
  // scaled by i/128 (integer, >> 7); from 128 up the colour's lightness
  // raised by (i - 128) / 256, clamped to 0..1.
  function shadeTable(rgb) {
    const [R, G, B] = rgb;
    const [h, s, l] = rgbToHsl(R, G, B);
    const t = new Array(256);
    for (let i = 0; i < 256; i++) {
      if (i < 128) t[i] = [(R * i) >> 7, (G * i) >> 7, (B * i) >> 7];
      else {
        let L = (i - 128) * 0.00390625 + l;
        if (L <= 0) L = 0; else if (L >= 1) L = 1;
        t[i] = hslToRgb(h, s, L);
      }
    }
    return t;
  }

  // Pixels of a w x h box with the border band: array of [r, g, b] rows,
  // or null where the band does not paint (the fill shows). pic is the
  // border picture { w, h, px: [r, g, b, ...] }.
  function borderBand(w, h, pic, n, rgb) {
    const t = shadeTable(rgb);
    const hw = Math.min(w, pic.w) >> 1, hh = Math.min(h, pic.h) >> 1;
    const map = (c, size, half, psize) => (c <= half ? c : c > size - half ? psize + (c - size) : half);
    const out = [];
    for (let y = 0; y < h; y++) {
      const row = [];
      for (let x = 0; x < w; x++) {
        if (x >= n && x < w - n && y >= n && y < h - n) { row.push(null); continue; }
        const py = map(y, h, hh, pic.h), px = map(x, w, hw, pic.w);
        const i = 3 * (py * pic.w + px);
        const R = pic.px[i], G = pic.px[i + 1], B = pic.px[i + 2];
        const wgt = (G - B - 1) & 0xff;
        if (!wgt) { row.push(null); continue; }
        // The picture is loaded as 32-bit pixels; the index is the low byte
        // of (pixel >> 8) * 255 / weight, i.e. the green byte for a grey.
        const idx = Math.trunc((((R << 8) | G) * 255) / wgt) & 0xff;
        if (wgt === 0xff) row.push(t[idx]);
        else row.push({ shade: t[idx], weight: wgt });
      }
      out.push(row);
    }
    return out;
  }

  // Paint a box element's background: its colour plus the border band.
  // The canvas is the box's first child and is redrawn only when the
  // colour or size changes.
  function paintBorderedBox(el, rgb, pic, n) {
    const w = Math.round(parseFloat(el.style.width) || el.clientWidth), h = Math.round(parseFloat(el.style.height) || el.clientHeight);
    let c = el.querySelector(':scope > canvas.sk-bdr');
    const key = rgb.join(',') + '|' + w + 'x' + h;
    if (c && c.dataset.key === key) return c;
    if (!c) {
      c = document.createElement('canvas');
      c.className = 'sk-bdr';
      el.insertBefore(c, el.firstChild);
    }
    c.dataset.key = key;
    c.width = w; c.height = h;
    css(c, { position: 'absolute', left: '0', top: '0', width: w + 'px', height: h + 'px' });
    const g = c.getContext('2d');
    const d = g.createImageData(w, h);
    const band = pic ? borderBand(w, h, pic, n, rgb) : null;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let p = band ? band[y][x] : null;
        if (p && !Array.isArray(p)) {
          const a = p.weight, b = 255 - a;
          p = rgb.map((v, k) => Math.trunc((v * b + p.shade[k] * a) / 255));
        }
        const q = p || rgb, o = 4 * (y * w + x);
        d.data[o] = q[0]; d.data[o + 1] = q[1]; d.data[o + 2] = q[2]; d.data[o + 3] = 255;
      }
    }
    g.putImageData(d, 0, 0);
    el.style.background = 'none';
    return c;
  }

  const api = { setAssets, asset, has, slice3, slice3v, slice9, slice3Tinted, slice3Recoloured, recolourPixel, tinted, rgbCss,
    rgbToHsl, hslToRgb, shadeTable, borderBand, paintBorderedBox };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMSkin = api;
})(this);
