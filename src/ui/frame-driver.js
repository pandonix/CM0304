// Recorded-frames match driver: plays back a real match that the original
// engine played (tools/match-oracle/record_frames.py writes the recording;
// the page loads it as window.CM_MATCH_FRAMES). It speaks the same interface
// as mock-driver.js, so the screen cannot tell the two apart.
//
// What the recording gives is exact engine state per tick: positions, ball,
// holder, officials, people beside the pitch, score, clock, state bits, the
// teams' dot colours after the kit choice, names, shirt numbers and the turf
// inputs. What it does not carry (yet) is the engine's commentary and match
// statistics; the driver derives a few incidents (goals from the score,
// substitutions and men leaving from the slot owners) and says the matching
// commentary keys so the commentary bar shows something real-timed.
//
// Time: one recorded frame per engine tick. The clock (MATCH +0xac) advances
// 320 per match minute and stands still in stoppages, while ticks go on, so
// playback walks ticks: `rate` match seconds per real second at speed 1 means
// rate * 320 / 60 ticks per second.
(function (root) {
  'use strict';

  const CLOCK_PER_MINUTE = 320;
  const S_FIRST_HALF = 0x40, S_SECOND_HALF = 0x80, S_FINISHED = 0x8000000;

  // Display height of a person from the byte the pitch controller reads
  // (0059ceb0): 1 -> 1.0, 0xfe -> 0, 0 or 0xff -> 0.5; other values keep the
  // last one (the controller leaves its double unchanged).
  function liftOf(b, prev) {
    if (b === 1) return 1;
    if (b === 0xfe) return 0;
    if (b === 0 || b === 0xff) return 0.5;
    return prev == null ? 0.5 : prev;
  }
  const rgbOf = c => [(c >>> 16) & 255, (c >>> 8) & 255, c & 255];

  function create(doc, opts) {
    opts = opts || {};
    const F = doc.frames;
    const nf = doc.frameFields.length, np = doc.personFields.length;
    const people = [];
    const teams = doc.teams.map((t, side) => {
      const squad = t.squad.map(q => {
        const p = { id: 'p' + q.index, index: q.index, num: q.shirt, name: q.name || q.surname || String(q.shirt),
          surname: q.surname || q.name, pos: q.keeper ? 'GK' : '', rating: null, shots: 0, goals: 0, played: q.squad < 11, captain: false };
        people[q.index] = p;
        return p;
      });
      const name = t.name || (side ? 'Away' : 'Home');
      return {
        name, short: t.short || name,
        // Commentary colours: the team's number and fill colours.
        fg: rgbOf(t.kit.text), bg: rgbOf(t.kit.fill),
        kit: t.kit, gk: t.gk,
        players: squad.filter(p => p.played), bench: squad.filter(p => !p.played), squad,
      };
    });

    const listeners = {};
    const emit = (type, payload) => (listeners[type] || []).forEach(fn => fn(payload));
    const fx = doc.turf || {};
    const st = {
      time: 0, half: 0, running: false, speed: 1, mode: 0, finished: false,
      score: [0, 0], incidents: [], report: [], last5: [50, 50],
      stats: [0, 1].map(() => ({ shots: 0, on_target: 0, corners: 0, free_kicks: 0, throw_ins: 0, fouls: 0, offsides: 0, yellow: 0, red: 0,
        possession: 50, passes: [0, 0], crosses: [0, 0], tackles: [0, 0], headers: [0, 0] })),
      fixture: {
        competition: '', competitionShort: '', siDate: doc.siDate, referee: doc.referee || '', venue: '',
        attendance: doc.crowd, condition: fx.condition, covered: fx.covered, capacity: fx.capacity, temperature: fx.temperature,
      },
      halfTimeScore: null, zones: [[33, 34, 33], [33, 34, 33]], latest: [], table: [], tableZones: {},
      recorded: { source: doc.source, frames: F.length, check: doc.check },
    };

    // Slot owners (22 pitch slots -> person index) as of a frame index.
    const lineup = doc.lineup || [];
    const owners = new Array(22).fill(-1);
    let lineupAt = 0;
    const active = [0, 1].map(s => teams[s].players.slice(0, 11));
    // Slots follow the tactic roles, so a reshuffle moves people between
    // slots without anyone coming on; only people new to the pitch (or gone
    // from it) after a tick's changes make incidents.
    function applyLineup(tick) {
      if (lineupAt >= lineup.length || lineup[lineupAt][0] > tick) return;
      const before = owners.slice();
      while (lineupAt < lineup.length && lineup[lineupAt][0] <= tick) {
        const [, slot, who] = lineup[lineupAt++];
        owners[slot] = who;
        active[slot < 11 ? 0 : 1][slot % 11] = who >= 0 ? people[who] : null;
      }
      if (tick === 0) return;
      for (let side = 0; side < 2; side++) {
        const was = new Set(before.slice(11 * side, 11 * side + 11).filter(i => i >= 0));
        const now = new Set(owners.slice(11 * side, 11 * side + 11).filter(i => i >= 0));
        const on = [...now].filter(i => !was.has(i)).map(i => people[i]);
        const off = [...was].filter(i => !now.has(i)).map(i => people[i]);
        on.forEach((p, j) => {
          const o = off[j];
          p.played = true; p.used = true;
          if (o) o.subbedOff = true;
          incident('substitution', side, p, o || null);
          say('EVENT_SUBSTITUTION', side, { p1: p.surname, p2: o ? o.surname : '' });
        });
        off.slice(on.length).forEach(o => incident('off', side, o));
      }
    }
    // The people beside the pitch as of a tick (recorded when they change).
    const sideline = doc.sideline || [];
    let sidelineAt = -1;
    function sidelineFor(tick) {
      while (sidelineAt + 1 < sideline.length && sideline[sidelineAt + 1][0] <= tick) sidelineAt++;
      return sidelineAt >= 0 ? sideline[sidelineAt][1] : [];
    }

    function incident(type, side, player, player2) {
      const inc = { type, team: side, minute: Math.floor(st.time / 60) + 1, player: player ? player.name : null, player2: player2 ? player2.name : null };
      st.incidents.push(inc);
      emit('incident', inc);
    }
    function say(key, side, args) {
      const ev = { key, team: side, variant: 0, args: args || {}, time: st.time };
      st.report.push(ev);
      emit('commentary', ev);
    }

    let cur = 0;                       // frame index shown
    let pos = 0;                       // fractional tick cursor
    const at = (i, k) => F[i][k];
    function step(i) {
      const row = F[i];
      const clock = row[1], state = row[2] >>> 0;
      st.time = clock * 60 / CLOCK_PER_MINUTE;
      applyLineup(i === 0 ? 0 : row[0]);
      if (i === 0) say('EVENT_KICK_OFF', 0, { t: teams[0].name });
      const half = state & S_SECOND_HALF ? 2 : state & S_FIRST_HALF ? 1 : st.half;
      if (half === 2 && st.half === 1) { st.halfTimeScore = st.score.slice(); say('EVENT_HALF_TIME_WHISTLE', 0, {}); }
      st.half = half;
      for (let s = 0; s < 2; s++) {
        const g = row[3 + s];
        while (st.score[s] < g) {
          st.score[s]++;
          st.stats[s].shots++; st.stats[s].on_target++;
          incident('goal', s, null);
          say('EVENT_GOAL_SCORED', s, { tc: teams[s].short });
        }
      }
      if ((state & S_FINISHED || i === F.length - 1) && !st.finished) {
        st.finished = true; st.running = false;
        say('EVENT_FINAL_WHISTLE', 0, {});
        emit('state', st);
      }
    }
    let started = false;
    function start() { if (!started) { started = true; step(0); } }
    function goTo(i) {
      i = Math.max(0, Math.min(F.length - 1, i));
      start();
      while (cur < i) step(++cur);
    }
    // Advance by a match-time delta in seconds (the mock's unit).
    function advance(dt) {
      if (st.finished) return;
      pos += dt * CLOCK_PER_MINUTE / 60;
      goTo(Math.floor(pos));
      emit('tick', st);
    }
    // Jump to the first frame whose clock reaches `seconds` of match time.
    function seek(seconds) {
      const want = seconds * CLOCK_PER_MINUTE / 60;
      let i = cur;
      while (i < F.length - 1 && F[i][1] < want) i++;
      goTo(i);
      pos = cur;
      emit('tick', st);
    }

    const lifts = new Array(25).fill(null);
    function person(i, k) {
      const o = nf + k * np, row = F[i];
      lifts[k] = liftOf(row[o + 3], lifts[k]);
      const p = { x: row[o], y: row[o + 1], heading: row[o + 2], lift: lifts[k] };
      if (np > 4 && row[o + 4]) p.label = row[o + 4];
      return p;
    }

    const rate = opts.rate || 10;
    let timer = null, last = 0;
    const nowMs = () => (root.performance ? root.performance.now() : Date.now());
    const raf = root.requestAnimationFrame || (f => setTimeout(() => f(Date.now()), 16));
    function loop(now) {
      if (!st.running) { timer = null; return; }
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      advance(dt * rate * st.speed);
      timer = raf(loop);
    }

    const api = {
      teams, state: st, recording: doc,
      on(type, fn) { (listeners[type] = listeners[type] || []).push(fn); return api; },
      play() {
        if (st.finished || st.running) return;
        start();
        st.running = true; last = nowMs();
        emit('state', st);
        if (!timer) timer = raf(loop);
      },
      pause() { st.running = false; emit('state', st); },
      toggle() { st.running ? api.pause() : api.play(); },
      setSpeed(x) { st.speed = x; emit('state', st); },
      setMode(m) { st.mode = m; emit('state', st); },
      // A recording cannot take the user's changes.
      applyChange() { return false; },
      active: side => active[side],
      advance, seek,
      frame() {
        if (!F.length) return null;
        start();
        const i = cur;
        const row = F[i];
        const players = [];
        for (let k = 0; k < 22; k++) players.push(owners[k] >= 0 ? person(i, k) : null);
        const kinds = ['referee', 'assistant', 'assistant'];
        const officials = kinds.map((kind, j) => Object.assign(person(i, 22 + j), { kind }));
        const side = sidelineFor(row[0]).map(([kind, s, idx, x, y, h, b]) => {
          if (kind !== 'sub') return { kind, side: s, x, y, heading: h, lift: liftOf(b) };
          const p = people[idx], t = teams[s];
          return { kind, side: s, slot: t.squad.indexOf(p), x, y, heading: h, lift: liftOf(b) };
        });
        return {
          t: Math.trunc(at(i, 1) * 3 / 2), tick: row[0], players,
          ball: { x: row[7], y: row[8], z: row[9] }, holder: row[6],
          officials, sideline: side, upSide: row[5],
        };
      },
    };
    return api;
  }

  // Options for the renderer from a recording: the pitch and the officials'
  // colours (MATCH +0x6c4 / +0x6c0).
  function renderOptions(doc) {
    const o = {};
    if (doc.pitch && doc.pitch.length) o.pitch = { length: doc.pitch.length, width: doc.pitch.width, goalDepth: 18 };
    if (doc.officialsKit) o.officials = doc.officialsKit;
    return o;
  }

  const api = { create, renderOptions, liftOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMFrameDriver = api;
})(this);
