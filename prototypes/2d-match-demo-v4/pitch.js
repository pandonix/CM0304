(() => {
  'use strict';
  const Pitch = CMRenderPitch,
    Icons = CMRenderIcons;
  const canvas = document.getElementById('pitch'),
    ctx = canvas.getContext('2d');
  const clock = document.getElementById('clock'),
    skin = window.CM_SKIN || {};
  for (const [key, variable] of [
    ['rail', '--rail-img'],
    ['background', '--bg-photo'],
    ['tabs', '--tab-img']
  ]) {
    if (skin[key]) document.documentElement.style.setProperty(variable, 'url("' + skin[key] + '")');
  }

  // Map v3's 105 × 68 m simulation to the original widget's tenths of a yard.
  // The reference penalty was measured in a different stadium (674:429 touchlines).
  const metrePitch = { length: 1148, width: 744 };
  const replayPitch = { length: 1150, width: 732 };
  const ground = document.createElement('canvas');
  let layout,
    dpr,
    pendingResize = true,
    terrainDirty = true,
    stadium,
    pointer = null;
  const images = {},
    loading = [];
  let font = '"Trebuchet MS","PingFang SC","Microsoft YaHei",sans-serif';
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const colour = (css) => (0xff000000 | parseInt(css.slice(1), 16)) >>> 0;
  function palette(base, shift) {
    const data = new Uint8ClampedArray(32 * 32 * 4),
      rand = Pitch.grainRandom(304);
    for (let i = 0; i < data.length; i += 4) {
      const n = rand(33) - 16;
      for (let k = 0; k < 3; k++) data[i + k] = base ? base[i + k] + shift : [100, 126, 35][k] + n + shift;
      data[i + 3] = 255;
    }
    return { w: 32, h: 32, data };
  }
  const textures = { normal: palette(null, 0), lush: palette(null, 10) };
  const local = new URL('../../copy/CM0304-MC/data/', document.currentScript?.src || location.href);
  function loadTile(src, name) {
    const img = new Image();
    img.src = src;
    loading.push(
      img.decode().then(() => {
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        let data;
        try {
          data = g.getImageData(0, 0, c.width, c.height).data;
        } catch {
          return;
        }
        textures[name] = { w: c.width, h: c.height, data };
        if (name === 'normal' && !textures.originalLush) textures.lush = palette(data, 10);
        if (name === 'lush') textures.originalLush = true;
        terrainDirty = true;
      })
    );
  }
  if (skin.grass) {
    loadTile(skin.grass, 'normal');
    if (skin.lush) loadTile(skin.lush, 'lush');
    else loadTile(new URL('graphics/textures/grass/lush.gif', local), 'lush');
  }
  if (skin.grass && typeof FontFace !== 'undefined') {
    const face = new FontFace(
      'CM Match Text',
      'url("' + (skin.font || new URL('fonts/RUSSIAN.TTF', local)) + '")'
    );
    loading.push(
      face.load().then((loaded) => {
        document.fonts.add(loaded);
        font = '"CM Match Text","PingFang SC",sans-serif';
        document.documentElement.style.setProperty('--match-font', font);
      })
    );
  }
  for (const key of ['replay', 'yellow', 'red', 'offside']) {
    if (!skin[key]) continue;
    const img = new Image();
    img.src = skin[key];
    loading.push(
      img.decode().then(() => {
        images[key] = img;
      })
    );
  }
  new ResizeObserver(() => {
    pendingResize = true;
  }).observe(canvas);
  function resize() {
    dpr = Math.min(3, window.devicePixelRatio || 1);
    const w = Math.max(1, canvas.clientWidth),
      h = Math.max(1, canvas.clientHeight);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    layout = Pitch.layout(w, h, stadium);
    terrainDirty = true;
    pendingResize = false;
  }
  function prepareTerrain() {
    const L = layout;
    ground.width = L.bw;
    ground.height = L.bh;
    if (!L.bw || !L.bh) return;
    const g = ground.getContext('2d');
    const grass = Pitch.fillGrass(L, textures, { seed: 304, wear: 2.6 });
    g.putImageData(new ImageData(grass.data, L.bw, L.bh), 0, 0);
    Pitch.drawMarkings(g, L);
    terrainDirty = false;
  }
  function screen(x, y) {
    return Pitch.toScreen(layout, (y * layout.width) / 68, (x * layout.length) / 105);
  }
  function cameraView(camera) {
    const L = layout;
    if (!camera) return { zoom: 1, x: 0, y: 0 };
    const zoom = Math.max(
      1,
      Math.min(L.W / ((camera.width * L.pitchX) / 105), L.H / ((camera.height * L.pitchY) / 68))
    );
    const centre = screen(camera.x, camera.y);
    const fit = (size, first, span, target) =>
      span * zoom >= size
        ? clamp(size / 2 - target * zoom, size - (first + span) * zoom, -first * zoom)
        : (size - span * zoom) / 2 - first * zoom;
    return { zoom, x: fit(L.W, L.bitmapX, L.bw, centre.x), y: fit(L.H, L.bitmapY, L.bh, centre.y) };
  }
  function draw(state) {
    const chosen = state.yellowBall ? replayPitch : metrePitch;
    if (chosen !== stadium) {
      stadium = chosen;
      pendingResize = true;
    }
    if (pendingResize || dpr !== Math.min(3, window.devicePixelRatio || 1)) resize();
    if (!layout.bw || !layout.bh) return;
    if (terrainDirty) prepareTerrain();
    const L = layout,
      view = cameraView(state.camera),
      z = view.zoom;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, L.W, L.H);
    ctx.translate(view.x, view.y);
    ctx.scale(z, z);
    ctx.drawImage(ground, L.bitmapX, L.bitmapY);
    clock.style.left = Math.max(0, L.bitmapX * z + view.x) + 4 + 'px';
    clock.style.top = Math.max(0, L.bitmapY * z + view.y) + 4 + 'px';
    const kits = state.teams.map((team) => ({
      fill: colour(team.color),
      outline: colour(team.edge || '#e6e7de'),
      text: 0xffffffff
    }));
    function person(x, y, kit, text, extra) {
      if (!Number.isFinite(x + y)) return;
      const p = screen(x, y);
      Icons.drawPerson(ctx, L, { ...p, kit, text, fontFamily: font, ...extra });
    }
    state.bench.forEach((row, k) =>
      row.forEach((n, i) =>
        person(k ? 54.5 + i * 1.9 : 50.4 - (row.length - i - 1) * 1.9, -4.25, kits[k], n, { marks: false })
      )
    );
    person(52.5, -1.7, Icons.MEDICAL, 'P', { marks: false });
    for (const x of [101, 104.6]) person(x, -3.5, Icons.MEDICAL, '+', { marks: false });
    state.officials.forEach(([x, y], i) => person(x, y, Icons.DEFAULT_OFFICIALS, i ? 'A' : 'R'));
    for (const [index, trail] of (state.tracks || []).entries()) {
      ctx.save();
      ctx.beginPath();
      trail.forEach(([x, y], i) => {
        const p = screen(x, y);
        if (i) ctx.lineTo(p.x, p.y);
        else ctx.moveTo(p.x, p.y);
      });
      ctx.strokeStyle = index ? '#f4f6eba8' : '#ffeb83da';
      ctx.lineWidth = 1.6;
      if (!index) ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.restore();
    }
    const labels = new Set(state.focus || []);
    if (state.showNames && state.owner >= 0) labels.add(state.owner);
    let nearest = -1,
      best = 15;
    if (pointer)
      state.points.forEach(([x, y], i) => {
        const p = screen(x, y),
          d = Math.hypot(p.x * z + view.x - pointer.x, p.y * z + view.y - pointer.y);
        if (d < best) {
          best = d;
          nearest = i;
        }
      });
    if (nearest >= 0) labels.add(nearest);
    // The original draws visitors first, home players above them, then the ball.
    for (let i = state.points.length - 1; i >= 0; i--) {
      const [x, y] = state.points[i],
        side = i < 11 ? 0 : 1;
      const kit =
        i % 11
          ? kits[side]
          : { fill: colour(state.teams[side].gkColor), outline: 0xff191919, text: 0xffffffff };
      const flag = i === state.cardSlot ? (state.icon === 'red' ? 4 : 2) : 1;
      person(x, y, kit, state.numbers[i], {
        heading: state.headings?.[i],
        name: state.names[i],
        label: labels.has(i) ? flag : 0
      });
    }
    const [x, y, height] = state.ball;
    Icons.drawBall(ctx, L, { ...screen(x, y), z: height * CM_MOTION.UNITS });
    const badge = state.icon || (state.replay ? 'replay' : '');
    if (badge) {
      // Normal play uses the touchline corner. A close-up keeps the badge in the visible area.
      const size = L.H < 320 ? 22 : 32,
        pos = Icons.eventIconPos(L, size, size);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const bx = clamp(pos.x * z + view.x, 4, L.W - size - 4),
        by = clamp(pos.y * z + view.y, 4, L.H - size - 4);
      if (images[badge]) ctx.drawImage(images[badge], bx, by, size, size);
      else if (badge === 'replay') {
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 25px Arial';
        ctx.fillText('R', bx + 15, by + 19);
      } else {
        ctx.fillStyle = badge === 'red' ? '#e00000' : badge === 'offside' ? '#eee9ba' : '#fff000';
        ctx.fillRect(bx + 4, by, 22, 30);
      }
    }
  }
  canvas.addEventListener('pointermove', (e) => {
    pointer = { x: e.offsetX, y: e.offsetY };
  });
  canvas.addEventListener('pointerleave', () => {
    pointer = null;
  });
  window.CM_PITCH = { draw, ready: Promise.allSettled(loading) };
})();
