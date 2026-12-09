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
    layer(box, base + '_bottom_left', { left: 0, bottom: 0, width: cw + 'px', height: rh + 'px', backgroundSize: S });
    layer(box, base + '_bottom_middle', { left: cw + 'px', right: rw + 'px', bottom: 0, height: rh + 'px', backgroundSize: S });
    layer(box, base + '_bottom_right', { right: 0, bottom: 0, width: rw + 'px', height: rh + 'px', backgroundSize: S });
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

  // Possession bar fills: the skin draws them in yellow (R = G, B low) and
  // the bar recolours them with the team colour (POSSESSION_BAR paint
  // 009d4a60 sets 'rclr' / 'rthr' on its images; the recolour routine
  // itself was not decoded). Here the colour is scaled by the picture's red
  // channel, which keeps its top-to-bottom shading: for a white kit this
  // gives the grey ramp of the 4.1.5 recording (video 02). Confidence L.
  async function scaledBy(key, rgb) {
    const id = 'mul|' + key + '|' + rgb.join(',');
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
      const k = p[i] / 255;
      for (let ch = 0; ch < 3; ch++) p[i + ch] = Math.round(rgb[ch] * k);
    }
    g.putImageData(d, 0, 0);
    return (tintCache[id] = c.toDataURL());
  }
  async function slice3Scaled(el, base, rgb) {
    const box = slice3(el, base);
    const names = ['_left', '_middle', '_right'];
    for (let i = 0; i < 3; i++) {
      const url = await scaledBy(base + names[i], rgb);
      if (url && box.children[i]) box.children[i].style.backgroundImage = 'url("' + url + '")';
    }
    return box;
  }

  const rgbCss = (c, a) => (a == null ? 'rgb(' + c.join(',') + ')' : 'rgba(' + c.join(',') + ',' + a + ')');

  const api = { setAssets, asset, has, slice3, slice3v, slice9, slice3Tinted, slice3Scaled, tinted, rgbCss };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMSkin = api;
})(this);
