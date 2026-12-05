// Test frames for the 2D view, in the frame shape of plan 3.3, generated
// without any match engine: a static line-up, players moving, and a ball arc
// with height. Units are the engine's as far as they are known (tenths of a
// yard on a 1100 x 750 pitch, 8 steps per second); every number here is an
// arbitrary test value, not a claim about the engine.
(function (root) {
  'use strict';

  const STEPS_PER_SECOND = 8;
  const PITCH = { length: 1100, width: 750 };

  // 4-4-2 shapes as fractions of (across, along) for the team attacking +y.
  const SHAPE = [
    [0.50, 0.04],                                                   // keeper
    [0.15, 0.22], [0.38, 0.18], [0.62, 0.18], [0.85, 0.22],          // back four
    [0.15, 0.40], [0.38, 0.36], [0.62, 0.36], [0.85, 0.40],          // midfield
    [0.42, 0.485], [0.58, 0.47],                                     // forwards
  ];

  function lineupPositions(pitch) {
    const P = Object.assign({}, PITCH, pitch || {});
    const out = [];
    for (let side = 0; side < 2; side++) {
      for (const [a, b] of SHAPE) {
        const across = Math.round(a * P.width);
        const along = Math.round(b * P.length);
        out.push(side === 0
          ? { x: across, y: along, heading: 0 }
          : { x: P.width - across, y: P.length - along, heading: 180 });
      }
    }
    return out;
  }

  const officials = (P, t) => [
    { kind: 'referee', x: Math.round(P.width * 0.62), y: Math.round(P.length * 0.47 + 30 * Math.sin(t / 40)), heading: 0 },
    { kind: 'assistant', x: -20, y: Math.round(P.length * 0.27), heading: 90 },
    { kind: 'assistant', x: P.width + 20, y: Math.round(P.length * 0.73), heading: 270 },
  ];

  // Heading in degrees from a movement vector: 0 = towards +y, 90 = towards +x.
  function headingOf(dx, dy, fallback) {
    if (dx === 0 && dy === 0) return fallback;
    return Math.round(Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
  }

  // Static line-up for kick-off: n identical frames.
  function lineup(n, pitch) {
    const P = Object.assign({}, PITCH, pitch || {});
    const players = lineupPositions(P);
    const frames = [];
    for (let t = 0; t < (n || 1); t++) {
      frames.push({ t, players: players.map(p => Object.assign({}, p)),
        ball: { x: P.width / 2, y: P.length / 2, z: 0 }, holder: 9, officials: officials(P, 0) });
    }
    return frames;
  }

  // Everyone drifts on a circle around their line-up spot (radius 40..90),
  // facing the way they move; the ball stays with a moving holder.
  function moving(n, pitch) {
    const P = Object.assign({}, PITCH, pitch || {});
    const base = lineupPositions(P);
    const frames = [];
    for (let t = 0; t < n; t++) {
      const players = base.map((b, i) => {
        const r = 40 + (i * 7) % 50, w = 0.03 + (i % 5) * 0.006, ph = i * 0.7;
        const x = Math.round(b.x + r * Math.cos(w * t + ph)), y = Math.round(b.y + r * Math.sin(w * t + ph));
        const dx = -r * w * Math.sin(w * t + ph), dy = r * w * Math.cos(w * t + ph);
        return { x, y, heading: headingOf(dx, dy, b.heading) };
      });
      const h = players[9];
      const ball = { x: h.x + Math.round(12 * Math.sin(h.heading * Math.PI / 180)),
        y: h.y + Math.round(12 * Math.cos(h.heading * Math.PI / 180)), z: 0 };
      frames.push({ t, players, ball, holder: 9, officials: officials(P, t) });
    }
    return frames;
  }

  // A ball arc from one player to another: straight line on the ground,
  // parabola in height with the given peak (engine height units).
  function ballArc(opts) {
    const o = Object.assign({ from: 6, to: 20, steps: 24, peak: 120, pitch: null, t0: 0 }, opts || {});
    const P = Object.assign({}, PITCH, o.pitch || {});
    const players = lineupPositions(P);
    const a = players[o.from], b = players[o.to];
    const frames = [];
    for (let k = 0; k <= o.steps; k++) {
      const u = k / o.steps;
      const ball = { x: Math.round(a.x + (b.x - a.x) * u), y: Math.round(a.y + (b.y - a.y) * u),
        z: Math.round(4 * o.peak * u * (1 - u)) };
      const ps = players.map((p, i) => {
        const q = Object.assign({}, p);
        if (i === o.to) { q.heading = headingOf(a.x - b.x, a.y - b.y, p.heading); q.lift = k >= o.steps - 2 ? 1 : 0.5; }
        if (i === o.from) q.heading = headingOf(b.x - a.x, b.y - a.y, p.heading);
        return q;
      });
      frames.push({ t: o.t0 + k, players: ps, ball,
        holder: k === 0 ? o.from : (k === o.steps ? o.to : -1), officials: officials(P, o.t0 + k) });
    }
    return frames;
  }

  // The dev page's default reel: line-up, a long ball, a short chip, then
  // free movement; t counts on across the pieces.
  function reel(pitch) {
    const out = [];
    const push = fs => { for (const f of fs) { f.t = out.length; out.push(f); } };
    push(lineup(3 * STEPS_PER_SECOND, pitch));
    push(ballArc({ from: 6, to: 9, steps: 12, peak: 30, pitch }));
    push(ballArc({ from: 9, to: 20, steps: 28, peak: 140, pitch }));
    push(ballArc({ from: 20, to: 15, steps: 16, peak: 60, pitch }));
    push(moving(20 * STEPS_PER_SECOND, pitch));
    return out;
  }

  const api = { STEPS_PER_SECOND, PITCH, SHAPE, lineupPositions, headingOf, lineup, moving, ballArc, reel };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMRenderTestFrames = api;
})(this);
