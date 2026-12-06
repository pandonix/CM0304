// CMRender: the 2D match view (plan M7), drawn by the rules of the original
// pitch widget (MATCH_PITCH_PANEL -> PITCH_WITH_PLAYERS, cm0304.exe
// 4.1.5; addresses in comments are 4.1.0, mapped in the notes).
// Evidence and confidence for each rule: docs/render-notes.md.
//
// ---------------------------------------------------------------------------
// Embedding API (for the match screen, stream E)
//
//   <script src="render/pitch.js"></script>
//   <script src="render/icons.js"></script>
//   <script src="render/assets.js"></script>
//   <script src="render/renderer.js"></script>
//
//   const view = CMRender.create(canvas, {
//     assetBase: '<install>/data/graphics',  // original images, required
//     sources: null,          // or { 'grass/lush': dataURL, 'icon/yellow card': ... }
//     pitch: { length: 1100, width: 750, goalDepth: 18 },  // engine units
//     condition: 0,           // pitch condition flags (CMRenderPitch.COND)
//     wear: 2.6,              // wear strength 1..5 (PITCH +0x58)
//     grassSeed: 1,
//     teams: [                // index 0 = home (frame players 0..10), 1 = away (11..21)
//       { kit: { fill, outline, text }, gk: { fill, outline, text },
//         numbers: [11 squad numbers], names: [11 names], gkSlot: 0 },
//       { ... } ],
//     officials: { fill, outline, text },   // optional, default black / white
//     fontFamily: 'Tahoma, Verdana, Arial, sans-serif',
//     showClock: true,
//     ticksPerMinute: 480,    // clock: 480 engine steps per match minute
//   });
//   view.ready      // Promise: resolves when the original images are loaded,
//                   // rejects (and the canvas shows the missing files) if not
//   view.resize()   // after the canvas' CSS size changes; recomputes the layout
//   view.draw(frame)
//   view.setOptions(partialOptions)   // teams, condition, pitch ...; redraws
//   view.layout     // current layout (scale, insets, pixel sizes)
//   view.toWorld(px, py) / view.toScreen(x, y)   // logical pixel <-> engine units
//   view.destroy()
//
// Colours are 0xAARRGGBB numbers (the original's format) or CSS strings.
//
// Frame (plan 3.3), one per original time step, engine integer units:
//   {
//     t: 1234,                     // optional step number, drives the clock
//     players: [22 x { x, y, heading, lift?, label? } or null],
//         // x across the pitch (0..width), y along it (0..length);
//         // heading in degrees, 0 = towards +y, 90 = towards +x;
//         // lift: 0 lying, 0.5 standing (default), 1 in the air;
//         // label: 1 show name, 2 yellow name, 4 red name (icon flags)
//     ball: { x, y, z },           // z = height, engine units
//     holder: 7,                   // index into players or -1
//     officials: [{ x, y, heading, kind: 'referee'|'assistant'|'physio'|'doctor' }], // optional
//     event: 'yellow'|'red'|'offside'|'replay'|null,   // optional icon
//   }
//
// draw() also takes the engine's own frame (plan 3.3 v1, CMState.frame()):
//   { tick, clock, state, score, ball: [x, y, z], players: [22 x [x, y, heading] | null] }
// fromEngine() converts it; t becomes clock * 1.5, the original's
// match-length factor (008c96e0), so the 480-steps-per-minute clock shows
// the same minute the engine does (320 clock steps per minute).
// ---------------------------------------------------------------------------
(function (root) {
  'use strict';

  const isNode = typeof module !== 'undefined' && module.exports;
  const Pitch = isNode ? require('./pitch.js') : root.CMRenderPitch;
  const Icons = isNode ? require('./icons.js') : root.CMRenderIcons;
  const Assets = isNode ? null : root.CMRenderAssets;
  const trunc = Math.trunc;

  const DEFAULT_TEAMS = [
    { kit: { fill: 0xffc81e1e, outline: 0xffffffff, text: 0xffffffff },
      gk: { fill: 0xff2a8c2a, outline: 0xff000000, text: 0xffffffff },
      numbers: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], names: [], gkSlot: 0 },
    { kit: { fill: 0xff1e46b4, outline: 0xffffffff, text: 0xffffffff },
      gk: { fill: 0xfff0a000, outline: 0xff000000, text: 0xff000000 },
      numbers: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], names: [], gkSlot: 0 },
  ];

  const OFFICIAL_LETTER = { referee: 'R', assistant: 'A', physio: 'P', doctor: '+' };

  function colour(c) {
    if (typeof c === 'number') return c >>> 0;
    return c; // CSS string, passed through
  }
  function kitOf(k) {
    return { fill: colour(k.fill), outline: colour(k.outline), text: colour(k.text) };
  }

  // Engine frame v1 -> renderer frame. Renderer frames pass through.
  function fromEngine(f) {
    if (!f || !Array.isArray(f.ball)) return f;
    return {
      t: f.clock != null ? trunc(f.clock * 3 / 2) : f.t,
      players: (f.players || []).map(p => (p ? { x: p[0], y: p[1], heading: p[2] } : null)),
      ball: { x: f.ball[0], y: f.ball[1], z: f.ball[2] },
      holder: f.holder != null ? f.holder : -1,
      officials: f.officials,
      event: f.event,
    };
  }

  // Pure: everything that will be drawn for a frame, in draw order (first =
  // bottom). Officials are created last in the original, players next and the
  // ball first; the widget draws its icon list from last to first.
  function plan(L, frame, opts) {
    const o = opts || {};
    const teams = o.teams || DEFAULT_TEAMS;
    const out = [];
    const offKit = kitOf(o.officials || Icons.DEFAULT_OFFICIALS);
    const offs = (frame && frame.officials) || [];
    for (let i = offs.length - 1; i >= 0; i--) {
      const f = offs[i];
      if (!f) continue;
      const p = Pitch.toScreen(L, f.x, f.y);
      const medical = f.kind === 'physio' || f.kind === 'doctor';
      out.push({ type: 'person', x: p.x, y: p.y, heading: f.heading, lift: f.lift,
        kit: medical ? Icons.MEDICAL : offKit, text: OFFICIAL_LETTER[f.kind] || '?', index: -1 - i });
    }
    const players = (frame && frame.players) || [];
    for (let i = players.length - 1; i >= 0; i--) {
      const f = players[i];
      if (!f) continue;
      const side = i < 11 ? 0 : 1, slot = i % 11;
      const t = teams[side] || DEFAULT_TEAMS[side];
      const keeper = slot === (t.gkSlot == null ? 0 : t.gkSlot);
      const p = Pitch.toScreen(L, f.x, f.y);
      let label = f.label | 0;
      if (o.holderLabel && frame.holder === i && !label) label = 1;
      out.push({ type: 'person', x: p.x, y: p.y, heading: f.heading, lift: f.lift,
        kit: kitOf(keeper ? t.gk : t.kit), text: t.numbers ? t.numbers[slot] : slot + 1,
        name: t.names ? t.names[slot] : null, label, index: i });
    }
    if (frame && frame.ball) {
      const p = Pitch.toScreen(L, frame.ball.x, frame.ball.y);
      out.push({ type: 'ball', x: p.x, y: p.y, z: frame.ball.z || 0, big: !!o.bigBall });
    }
    return out;
  }

  // Clock text of the pitch widget: minutes and seconds of match time; the
  // original shows (steps % 480) >> 3 seconds, i.e. 8 steps per second
  // (0059c710).
  function clockText(t, perMinute) {
    const pm = perMinute || 480;
    const mm = trunc(t / pm), ss = trunc((t % pm) * 60 / pm);
    return String(mm).padStart(2, '0') + ':' + String(ss).padStart(2, '0');
  }

  function create(canvas, options) {
    let opts = Object.assign({ fontFamily: 'Tahoma, Verdana, Arial, sans-serif', showClock: true,
      ticksPerMinute: 480, teams: DEFAULT_TEAMS }, options || {});
    const ctx = canvas.getContext('2d');
    let L = null, dpr = 1, layer = null, assets = null, failure = null, last = null;

    const ready = Assets.load({ base: opts.assetBase, sources: opts.sources }).then(a => {
      assets = a; layer = null; redraw(); return api;
    }, e => { failure = e; redraw(); throw e; });

    function cssSize() {
      const W = Math.round(opts.width || canvas.clientWidth || canvas.width);
      const H = Math.round(opts.height || canvas.clientHeight || canvas.height);
      return { W, H };
    }

    function resize() {
      const { W, H } = cssSize();
      dpr = opts.devicePixelRatio || (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
      canvas.width = Math.max(1, Math.round(W * dpr));
      canvas.height = Math.max(1, Math.round(H * dpr));
      L = Pitch.layout(W, H, opts.pitch);
      layer = null;
      redraw();
    }

    function buildLayer() {
      const grass = Pitch.fillGrass(L, assets.grass, { condition: opts.condition, wear: opts.wear, seed: opts.grassSeed });
      const flat = document.createElement('canvas');
      flat.width = L.bw; flat.height = L.bh;
      flat.getContext('2d').putImageData(new ImageData(grass.data, L.bw, L.bh), 0, 0);
      const c = document.createElement('canvas');
      c.width = Math.round(L.bw * dpr); c.height = Math.round(L.bh * dpr);
      const g = c.getContext('2d');
      g.imageSmoothingEnabled = false;
      g.drawImage(flat, 0, 0, c.width, c.height);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      Pitch.drawMarkings(g, L);
      layer = c;
    }

    function drawError() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, L.W, L.H);
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, L.W, L.H);
      ctx.fillStyle = '#ff6060'; ctx.font = `bold 13px ${opts.fontFamily}`;
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      const lines = ['缺少原版资源，无法绘制球场 (missing original graphics):'].concat(failure.missing || [String(failure.message)]);
      lines.forEach((s, i) => ctx.fillText(s, 8, 8 + i * 17));
    }

    function draw(frame) {
      if (frame !== undefined) last = fromEngine(frame);
      if (!L) resize();
      if (failure) return drawError();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!assets) return;
      if (!layer) buildLayer();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(layer, Math.round(L.bitmapX * dpr), Math.round(L.bitmapY * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const f = last;
      if (f) {
        for (const it of plan(L, f, opts)) {
          if (it.type === 'ball') Icons.drawBall(ctx, L, it);
          else Icons.drawPerson(ctx, L, Object.assign({ fontFamily: opts.fontFamily }, it));
        }
        if (opts.showClock && f.t != null) drawClock(f.t);
        if (f.event && assets.icons[f.event]) {
          const img = assets.icons[f.event];
          const p = Icons.eventIconPos(L, img.naturalWidth, img.naturalHeight);
          ctx.drawImage(img, p.x, p.y);
        }
      }
    }

    // The clock box sits 4 pixels inside the top-left corner of the pitch
    // bitmap and is sized to "000:00" plus 4 (009c7fc0). Its colours and font
    // size come from the reference screenshots (see the notes).
    function drawClock(t) {
      ctx.save();
      ctx.font = `bold 15px ${opts.fontFamily}`;
      const w = Math.ceil(ctx.measureText('000:00').width) + 4, h = 15 + 4 + 4;
      const x = L.bitmapX + 4, y = L.bitmapY + 4;
      ctx.fillStyle = 'rgba(0,0,0,0.2)';
      ctx.fillRect(x, y, w, h);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const s = clockText(t, opts.ticksPerMinute);
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillText(s, x + w / 2 + 1, y + h / 2 + 1);
      ctx.fillStyle = 'rgb(250,247,50)';
      ctx.fillText(s, x + w / 2, y + h / 2);
      ctx.restore();
    }

    function redraw() { if (L) draw(); }

    function setOptions(p) {
      const relayout = p && (p.pitch || p.width || p.height || p.devicePixelRatio);
      const regrass = p && ('condition' in p || 'wear' in p || 'grassSeed' in p);
      opts = Object.assign({}, opts, p || {});
      if (relayout) resize();
      else { if (regrass) layer = null; redraw(); }
    }

    const api = {
      ready, draw, resize, setOptions,
      get layout() { return L; },
      toWorld: (px, py) => Pitch.toWorld(L, px, py),
      toScreen: (x, y) => Pitch.toScreen(L, x, y),
      destroy() { layer = null; assets = null; last = null; },
    };
    resize();
    ready.catch(() => {});
    return api;
  }

  const api = { create, plan, clockText, fromEngine, DEFAULT_TEAMS };
  if (isNode) module.exports = api;
  else root.CMRender = api;
})(this);
