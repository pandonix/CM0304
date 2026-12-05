// Original image resources for the 2D pitch. They are not part of the
// repository: they are read at run time from the local install of the game,
// `<base>/textures/grass/<name>.gif` and `<base>/pitch/icons/<name>.png`,
// where <base> is the install's data/graphics directory. Missing files are an
// error; the renderer then shows which files it could not load and draws no
// substitute art.
//
// The pixels of the grass textures are read back through a canvas, so the
// page must be served over http(s) from the same origin as the images (a
// file:// page taints the canvas). The single-file build can pass the images
// as data: URLs through `sources` instead.
(function (root) {
  'use strict';

  const GRASS = ['normal', 'lush', 'muddy', 'dry', 'snowy', 'frozen'];
  const ICONS = { yellow: 'yellow card', red: 'red card', offside: 'offside', replay: 'replay' };

  function urlFor(base, kind, name, sources) {
    const key = kind + '/' + name;
    if (sources && sources[key]) return sources[key];
    const b = String(base || '').replace(/\/+$/, '');
    const file = kind === 'grass' ? `textures/grass/${name}.gif` : `pitch/icons/${name}.png`;
    return `${b}/${file.split('/').map(encodeURIComponent).join('/')}`;
  }

  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('cannot load ' + url));
      img.src = url;
    });
  }

  function pixels(img) {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height);
    return { w: c.width, h: c.height, data: d.data };
  }

  // Resolves to { grass: {name: {w, h, data}}, icons: {key: HTMLImageElement} }
  // or rejects with an Error whose `missing` lists every file that failed.
  function load(opts) {
    const o = opts || {};
    const jobs = [];
    const out = { grass: {}, icons: {} };
    const missing = [];
    for (const n of GRASS) {
      const url = urlFor(o.base, 'grass', n, o.sources);
      jobs.push(loadImage(url).then(img => { out.grass[n] = pixels(img); },
        () => missing.push(url)));
    }
    for (const [k, n] of Object.entries(ICONS)) {
      const url = urlFor(o.base, 'icon', n, o.sources);
      jobs.push(loadImage(url).then(img => { out.icons[k] = img; },
        () => missing.push(url)));
    }
    return Promise.all(jobs).then(() => {
      if (missing.length) {
        const e = new Error('missing original pitch graphics:\n' + missing.join('\n'));
        e.missing = missing;
        throw e;
      }
      return out;
    });
  }

  const api = { GRASS, ICONS, urlFor, load };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMRenderAssets = api;
})(this);
