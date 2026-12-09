// Event presentation depends only on the viewed instant, including when scrubbing backwards.
(function (root) {
  const decisions = new Set(['red', 'yellow', 'offside']);
  function at(events, time) {
    let lo = 0,
      hi = events.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (events[mid].t <= time + 1e-7) lo = mid + 1;
      else hi = mid;
    }
    let latest, card, goal;
    for (let i = lo - 1; i >= 0; i--) {
      const e = events[i];
      if (e.type === 'weather') continue;
      latest ||= e;
      if (time - e.t > 5) break;
      if (time - e.t < 3 && decisions.has(e.type)) card ||= e;
      if (e.type === 'goal') goal ||= e;
    }
    latest ||= events[0];
    let line = latest;
    if (!['ft', 'ht', 'kickoff'].includes(latest.type)) {
      if (goal && time - goal.t < 2.8) line = goal;
      else if (card && card.type !== 'offside' && time - card.t < 1.5) line = card;
    }
    return { line, score: latest.score, decision: card, goal };
  }
  // One attack can produce a shot, save, rebound and goal within a few seconds.
  // Adjacent qualifying events share one clip. Prefer the decisive incident as its caption.
  function highlights(events, until) {
    const priority = { shot: 1, pen: 2, save: 2, offside: 1, yellow: 3, red: 4, goal: 5 };
    const groups = [];
    for (const e of events) {
      if (e.t > until + 1e-7) break;
      if (!priority[e.type]) continue;
      const last = groups.at(-1);
      if (last && e.t - last.last <= 3) {
        last.last = e.t;
        if (priority[e.type] >= priority[last.event.type]) last.event = e;
      } else groups.push({ first: e.t, last: e.t, event: e });
    }
    return groups.map((g) => ({ ...g, start: Math.max(0, g.first - 7), end: Math.min(until, g.last + 4) }));
  }
  // During the five seconds before the simulated restart, show the scorer and a
  // nearby teammate peeling toward the corner. Read exclusively from the goal frame.
  function celebrate(match, goal, time, points) {
    const dt = time - goal.t;
    if (dt < 0 || dt >= 5 || goal.pid < 0) return;
    const i = Math.min(match.frames.length - 1, Math.round(goal.t * match.hz)),
      f = match.frames[i];
    const scorer = match.ridsAt(i).indexOf(goal.pid);
    if (scorer < 0 || !f) return;
    const px = (n) => f[3 + n * 2],
      py = (n) => f[4 + n * 2];
    const endX = f[0] < 52.5 ? 1 : 104,
      endY = py(scorer) < 34 ? 1 : 67;
    let mate = -1,
      dist = Infinity;
    for (let n = 11 * goal.team + 1; n < 11 * (goal.team + 1); n++) {
      const d = Math.hypot(px(n) - px(scorer), py(n) - py(scorer));
      if (n !== scorer && d < dist) {
        dist = d;
        mate = n;
      }
    }
    function run(slot, delay, speed, offset) {
      if (slot < 0) return;
      const x = px(slot),
        y = py(slot),
        dx = endX - x,
        dy = endY + offset - y;
      const elapsed = Math.max(0, dt - delay);
      const travel = speed * (elapsed - 0.35 * (1 - Math.exp(-elapsed / 0.35)));
      const fraction = Math.min(1, travel / Math.max(0.001, Math.hypot(dx, dy)));
      points[slot] = [x + dx * fraction, y + dy * fraction];
    }
    run(scorer, 0, 6.3, 0);
    if (dist < 25) run(mate, 0.45, 5.8, endY < 34 ? 3 : -3);
  }
  const api = { at, highlights, celebrate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CM_PRESENTATION = api;
})(globalThis);
