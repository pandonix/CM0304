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
//     wear: null,             // wear strength 1..5 (PITCH +0x58); null: from
//                             // the generator's first draw and wearInputs
//     wearInputs: null,       // { covered, capacity, temperature } (wearAmount)
//     grassSeed: 0,           // 0..9: the match date value % 10 (grassSeedOfDate)
//     teams: [                // index 0 = home (frame players 0..10), 1 = away (11..21)
//       { kit: { fill, outline, text }, gk: { fill, outline, text },
//         numbers: [11 squad numbers], names: [11 names], gkSlot: 0 },
//       { ... } ],
//     officials: { fill, outline, text },   // optional, default black / white
//     letters: { referee, assistant, physio },   // optional icon letters
//     sideline: { upSide: 0 },  // optional: draw substitutes, physios and
//                             // doctors beside the pitch (teams[i].subs:
//                             // [{ slot: 11.., num, keeper }]); upSide = the
//                             // team playing in the low-y half (frame.upSide
//                             // overrides)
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
//     event: 'yellow'|'red'|'offside'|'replay'|null,   // optional: 'replay' while
//         // a replay plays (blinking R); another value starts that icon once
//     refCall: [callTick, kind],   // optional: the referee's last call (offside flag)
//   }
//   view.cue('yellow' | 'red')   // the bar took a line with a <Y> / <R> tag
//   view.eventIcon               // { kind, state, alpha } of the icon slot
//   teams[i].keepers: [11 booleans] (optional) keeper colours per icon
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

  // Letters of the official and medical icons (009f84d0, 009f8570): the
  // referee, assistant and physio letters are translated strings (the match
  // screen passes the Chinese ones through options.letters); the doctor's '+'
  // is a fixed string.
  const OFFICIAL_LETTER = { referee: 'R', assistant: 'A', physio: 'P', doctor: '+' };

  // People beside the pitch, placed by the engine's own rules (engine units,
  // x across, y along; heading 90):
  //   - substitutes (kick-off placing 009614f0, players not in the eleven): x -50,
  //     y = halfLength +/- (slot - 10) * 20, slot = shirt slot 11, 12 ...;
  //     the side that plays in the low-y half (MATCH +0x5ebc) sits on the
  //     low-y side, the other on the high-y side, slot 11 nearest the middle;
  //   - each team's physio (team +0x448, 00973f60): x -20, y = halfLength;
  //   - the two doctors (MATCH +0x80 / +0x84, 00972800): x -40, y = length
  //     - 40 and y = length.
  // halfLength is the match info's +0x14 (length / 2).
  // Returns [{ x, y, heading, side, slot, kind }] in the icon list's order
  // (subs after their team's players, then doctors, then physios).
  function sidelinePeople(pitch, upSide, subs) {
    const P = Object.assign({ length: 1100, width: 750 }, pitch || {});
    const cy = trunc(P.length / 2);
    const out = [];
    [0, 1].forEach(side => {
      (subs && subs[side] || []).forEach(s => {
        if (!s) return;
        const slot = s.slot | 0;
        const d = Math.imul(slot - 10, 20);
        out.push({ kind: 'sub', side, slot, x: -50, y: side === upSide ? cy - d : cy + d, heading: 90 });
      });
    });
    out.push({ kind: 'doctor', x: -40, y: P.length - 40, heading: 90 });
    out.push({ kind: 'doctor', x: -40, y: P.length, heading: 90 });
    out.push({ kind: 'physio', side: 0, x: -20, y: cy, heading: 90 });
    out.push({ kind: 'physio', side: 1, x: -20, y: cy, heading: 90 });
    return out;
  }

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
      upSide: f.upSide,      // MATCH +0x5ebc when the frame carries it (ends change at half time)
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
    const letters = Object.assign({}, OFFICIAL_LETTER, o.letters || {});
    // Sideline people: from the frame when the engine provides them, else
    // placed by the engine's rules when options.sideline is set.
    let beside = (frame && frame.sideline) || null;
    if (!beside && o.sideline) {
      const up = frame && frame.upSide != null ? frame.upSide : (o.sideline.upSide | 0);
      beside = sidelinePeople(L, up, teams.map(t => t && t.subs));
    }
    const staff = beside ? beside.filter(q => q.kind !== 'sub') : [];
    const offs = ((frame && frame.officials) || []).concat(staff);
    for (let i = offs.length - 1; i >= 0; i--) {
      const f = offs[i];
      if (!f) continue;
      const p = Pitch.toScreen(L, f.x, f.y);
      const medical = f.kind === 'physio' || f.kind === 'doctor';
      out.push({ type: 'person', x: p.x, y: p.y, heading: f.heading, lift: f.lift,
        kit: medical ? Icons.MEDICAL : offKit, text: letters[f.kind] || '?', index: -1 - i });
    }
    // Substitutes follow their team's players in the icon list, so they are
    // drawn before (under) them; away before home.
    const subsOf = s => beside ? beside.filter(q => q.kind === 'sub' && q.side === s) : [];
    const pushSubs = s => {
      const t = teams[s] || DEFAULT_TEAMS[s];
      const list = subsOf(s);
      for (let i = list.length - 1; i >= 0; i--) {
        const q = list[i];
        const info = (t.subs || []).find(u => u && u.slot === q.slot) || {};
        const p = Pitch.toScreen(L, q.x, q.y);
        out.push({ type: 'person', x: p.x, y: p.y, heading: q.heading, lift: q.lift,
          kit: kitOf(info.keeper ? t.gk : t.kit), text: info.num != null ? info.num : q.slot + 1,
          label: 0, index: 100 + s * 50 + q.slot });
      }
    };
    const players = (frame && frame.players) || [];
    pushSubs(1);
    if (players.length <= 10) pushSubs(0);
    for (let i = players.length - 1; i >= 0; i--) {
      if (i === 10) pushSubs(0);
      const f = players[i];
      if (!f) continue;
      const side = i < 11 ? 0 : 1, slot = i % 11;
      const t = teams[side] || DEFAULT_TEAMS[side];
      // the icon list's keeper choice per icon (00595770) when given
      const keeper = t.keepers ? !!t.keepers[slot] : slot === (t.gkSlot == null ? 0 : t.gkSlot);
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

  // The event icon slot's triggers (pure; create() draws what it says).
  // (icons.js iconStep holds the slot's own states.)
  //   - replay: the frames of a replay carry event 'replay'; the controller
  //     sets the pitch property 'ispl' while one plays (0059d9f0), and the
  //     widget starts the blinking R (state 6) when it turns on and fades
  //     it out (state 3) when it turns off (009d89b0);
  //   - offside: each update the controller compares the referee's call
  //     tick (MATCH +0x78 person +0x9c) with the last one it saw
  //     (controller +0x2d88); a newer call of kind 0x200 (+0x90) raises the
  //     flag while the 2D pitch is shown and the slot is free (0059d9f0).
  //     Frames carry the call as refCall [tick, kind]. The screen only
  //     draws while the pitch is shown, so a call made while it was not
  //     (the last draw more than CALL_GAP ms ago, or a jump back or of
  //     more than CALL_TICKS ticks: a seek) is taken as seen without a
  //     flag. One update may step many quiet ticks (0059ceb0), so the
  //     tick limit is a minute of play;
  //   - cards: cue('yellow' | 'red') when the commentary bar takes a line
  //     with a <Y> / <R> tag (0059a880, 008ec820 / 008ec9c0), slot free.
  //   - frames with another event ('yellow', 'red', 'offside') start that
  //     icon once, as a cue would (test frames, the mock).
  const CALL_GAP = 250, CALL_TICKS = 480;
  function iconTracker() {
    const empty = () => ({ kind: null, state: 0, start: 0, alpha: 0 });
    let slot = empty();
    let replayOn = false, callSeen = null, lastDrawAt = null, lastTick = null, lastEvent = null;
    const set = (kind, state, t) => { slot = Icons.iconSet(kind, state, t); };
    function cue(kind, t) {
      if (slot.state !== Icons.ICON.NONE) return false;
      set(kind, Icons.ICON.SHOW, t);
      return true;
    }
    function track(f, t) {
      const replay = !!(f && f.event === 'replay');
      if (replay !== replayOn) {
        replayOn = replay;
        if (replay) set('replay', Icons.ICON.BLINK_IN, t);
        else if (slot.kind) slot.state = Icons.ICON.FADE_OUT;
      }
      const ev = f && f.event && f.event !== 'replay' ? f.event : null;
      if (ev && ev !== lastEvent) cue(ev, t);
      lastEvent = ev;
      const call = f && f.refCall;
      if (call && !replay) {
        const fresh = lastDrawAt != null && t - lastDrawAt <= CALL_GAP && lastTick != null && f.tick != null &&
          f.tick >= lastTick && f.tick - lastTick <= CALL_TICKS;
        if (callSeen == null || !fresh) callSeen = call[0];
        else if (call[0] > callSeen) {
          if (slot.state === Icons.ICON.NONE && call[1] === 0x200) set('offside', Icons.ICON.SHOW, t);
          callSeen = call[0];
        }
      }
      if (f && f.tick != null && !replay) lastTick = f.tick;
      lastDrawAt = t;
    }
    // one update (009d7990): the slot to draw, or null when empty
    function step(t) { if (!slot.kind) return null; Icons.iconStep(slot, t); return slot; }
    // after the draw (009d8900): the image goes once the state is 0
    function drop() { if (slot.state === Icons.ICON.NONE) slot = empty(); }
    return { cue, track, step, drop, get state() { return { kind: slot.kind, state: slot.state, alpha: slot.alpha, callSeen, lastTick }; } };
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
      const grass = Pitch.fillGrass(L, assets.grass, { condition: opts.condition, wear: opts.wear, seed: opts.grassSeed, wearInputs: opts.wearInputs });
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
      }
      drawEventIcon(f);
    }

    const now = () => (opts.now ? opts.now() : (typeof performance !== 'undefined' ? performance.now() : Date.now()));
    const icon = iconTracker();
    const cue = kind => icon.cue(kind, now());
    function drawEventIcon(f) {
      const t = now();
      icon.track(f, t);
      const slot = icon.step(t);
      if (!slot) return;
      const img = assets.icons[slot.kind];
      if (img) {
        const p = Icons.eventIconPos(L, img.naturalWidth, img.naturalHeight);
        ctx.save();
        ctx.globalAlpha = slot.alpha / 255;
        ctx.drawImage(img, p.x, p.y);
        ctx.restore();
      }
      icon.drop();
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
      const regrass = p && ('condition' in p || 'wear' in p || 'grassSeed' in p || 'wearInputs' in p);
      opts = Object.assign({}, opts, p || {});
      if (relayout) resize();
      else { if (regrass) layer = null; redraw(); }
    }

    const api = {
      ready, draw, resize, setOptions, cue,
      get eventIcon() { return icon.state; },
      get layout() { return L; },
      toWorld: (px, py) => Pitch.toWorld(L, px, py),
      toScreen: (x, y) => Pitch.toScreen(L, x, y),
      destroy() { layer = null; assets = null; last = null; },
    };
    resize();
    ready.catch(() => {});
    return api;
  }

  const api = { create, plan, clockText, fromEngine, sidelinePeople, iconTracker, DEFAULT_TEAMS, CALL_GAP, CALL_TICKS };
  if (isNode) module.exports = api;
  else root.CMRender = api;
})(this);
