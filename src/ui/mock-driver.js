// MOCK match driver: feeds the match screen with a scripted clock, fake
// commentary events, incidents, stats and frames until the ported engine
// (src/core, plan M2-M5) can drive it. Nothing here models the real engine;
// it only exercises the UI. Teams and player names are invented, apart from
// two club names used to compare colours with the reference screenshots.
//
// The screen talks to any driver through this interface:
//   driver.teams                [home, away]: { name, short, fg, bg, players, bench }
//                               player: { id, num, name, pos, captain, rating, goals, yellow,
//                                 red, injured, mom, played, <stat keys of panels.js> }
//   driver.state                { time (match seconds), half, running, speed, mode,
//                                 score, stats, incidents, ratings, last5, report,
//                                 latest, table, finished, fixture, halfTimeScore, zones }
//                               stats[side]: the MATCH_STATS_PANEL record (panels.js
//                                 STAT_ROWS): shots, on_target, corners, free_kicks,
//                                 throw_ins, fouls, offsides, yellow, red, possession and
//                                 [attempted, completed] pairs passes, crosses, tackles, headers
//   driver.on(type, fn)         'tick' | 'commentary' | 'incident' | 'state'
//   driver.play() / pause() / setSpeed(x) / setMode(m) / applyChange(change)
//   driver.frame()              current frame for the 2D renderer (or null)
(function (root) {
  'use strict';

  function lcg(seed) {
    let s = seed >>> 0 || 1;
    return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  }

  const FIRST = ['Adam', 'Ben', 'Carl', 'Dan', 'Eli', 'Finn', 'Gus', 'Hal', 'Ian', 'Jon', 'Kai', 'Leo', 'Max', 'Ned', 'Oli', 'Pat', 'Ray', 'Sam', 'Tom', 'Vic'];
  const LAST = ['Ashby', 'Brook', 'Carver', 'Dale', 'Ellis', 'Frost', 'Grange', 'Hollis', 'Irwin', 'Jessop', 'Kerr', 'Lowe', 'Marsh', 'Nolan', 'Orme', 'Pryce', 'Quill', 'Rowe', 'Stone', 'Tate', 'Upton', 'Vance', 'Wren', 'Yates'];
  const POS = ['GK', 'D', 'D', 'D', 'D', 'M', 'M', 'M', 'M', 'F', 'F'];

  function makeTeam(rand, name, short, fg, bg) {
    const used = new Set();
    const person = () => {
      let n;
      do n = LAST[(rand() * LAST.length) | 0]; while (used.has(n));
      used.add(n);
      return FIRST[(rand() * FIRST.length) | 0] + ' ' + n;
    };
    const players = POS.map((p, i) => ({ id: name + i, num: i + 1, name: person(), pos: p, rating: 6.0, shots: 0, goals: 0, played: true, captain: i === 4 }));
    const bench = ['GK', 'D', 'M', 'M', 'F'].map((p, i) => ({ id: name + 'b' + i, num: 12 + i, name: person(), pos: p, rating: null, shots: 0, goals: 0, played: false }));
    return { name, short, fg, bg, players, bench };
  }
  const surname = p => p.name.split(' ').slice(1).join(' ');

  const GENERIC = [
    'EVENT_WAIT', 'EVENT_PASS_SHORT_FORWARD', 'EVENT_PASS_MEDIUM_LEFT', 'EVENT_PASS_MEDIUM_RIGHT',
    'EVENT_FINDS_A_GAP', 'EVENT_BALL_GOES_LOOSE', 'EVENT_ATTEMPT_PASS_CROSS', 'EVENT_SHOT_JUST_WIDE',
    'EVENT_SHOT_HEADER', 'EVENT_TAKE_CORNER', 'EVENT_TAKE_THROW_IN', 'EVENT_GOALKEEPER_HELD',
  ];

  function create(opts) {
    opts = opts || {};
    const rand = lcg(opts.seed || 20031030);
    const teams = opts.teams || [
      makeTeam(rand, 'Charlton', 'Charlton', [255, 255, 255], [224, 0, 0]),
      makeTeam(rand, 'Arsenal', 'Arsenal', [0, 60, 200], [245, 236, 10]),
    ];
    const listeners = {};
    const emit = (type, payload) => (listeners[type] || []).forEach(fn => fn(payload));
    const st = {
      time: 0, half: 0, running: false, speed: 1, mode: 0, finished: false,
      score: [0, 0], incidents: [], report: [], last5: [50, 50],
      stats: [0, 1].map(() => ({ shots: 0, on_target: 0, corners: 0, free_kicks: 0, throw_ins: 0, fouls: 0, offsides: 0, yellow: 0, red: 0,
        possession: 50, passes: [0, 0], crosses: [0, 0], tackles: [0, 0], headers: [0, 0] })),
      fixture: { competition: 'Premier Division', competitionShort: 'Prem', date: '2003-10-30', referee: 'Alan Roberts', venue: 'The Valley', weather: 'Dry 8°C', attendance: 26500 },
      halfTimeScore: null, zones: [[30, 45, 25], [25, 45, 30]],
      latest: [
        { home: 'Leeds', away: 'Everton', score: [0, 0], minute: 0 },
        { home: 'Fulham', away: 'Bolton', score: [0, 0], minute: 0 },
        { home: 'Wolves', away: 'Portsmouth', score: [0, 0], minute: 0 },
      ],
      table: [],
    };
    const tableTeams = ['Arsenal', 'Chelsea', 'Charlton', 'Leeds', 'Everton', 'Fulham', 'Bolton', 'Wolves', 'Portsmouth', 'Southampton'];
    st.table = tableTeams.map((t, i) => ({ team: t, p: 10, w: 7 - (i >> 1), d: 2, l: 1 + (i >> 1), gf: 20 - i, ga: 8 + i, pts: 3 * (7 - (i >> 1)) + 2,
      prev: i === 2 ? 4 : i === 3 ? 3 : i === 4 ? 3 : i + 1, own: t === 'Charlton' }));
    st.tableZones = { promoted: 0, playoff: 0, relegationPlayoff: 0, relegated: 3 };

    // Script: one commentary event every 6-14 match seconds, incidents at
    // fixed minutes so every colour of match.xml shows up.
    const script = [];
    let t = 2;
    while (t < 90 * 60) { script.push({ t, kind: 'generic' }); t += 6 + ((rand() * 9) | 0); }
    const fixed = [
      { t: 0, kind: 'kickoff' }, { t: 3 * 60 + 20, kind: 'yellow', team: 1 },
      { t: 11 * 60, kind: 'goal', team: 0 }, { t: 24 * 60 + 5, kind: 'injury', team: 1 },
      { t: 24 * 60 + 40, kind: 'sub', team: 1 }, { t: 31 * 60, kind: 'goal', team: 1 },
      { t: 38 * 60, kind: 'penalty_missed', team: 0 }, { t: 45 * 60, kind: 'half_time' },
      { t: 52 * 60, kind: 'own_goal', team: 0 }, { t: 63 * 60, kind: 'red', team: 0 },
      { t: 70 * 60, kind: 'penalty', team: 1 }, { t: 90 * 60, kind: 'full_time' },
    ];
    script.push(...fixed);
    script.sort((a, b) => a.t - b.t);
    let next = 0;

    const active = [0, 1].map(i => teams[i].players.slice());
    const pick = side => active[side][1 + ((rand() * (active[side].length - 1)) | 0)];

    function incident(type, side, player, player2) {
      const inc = { type, team: side, minute: Math.floor(st.time / 60) + 1, player: player ? player.name : null, player2: player2 ? player2.name : null };
      st.incidents.push(inc);
      emit('incident', inc);
    }
    function say(key, side, args, variant) {
      const ev = { key, team: side, variant: variant == null ? (rand() * 4) | 0 : variant, args: args || {}, time: st.time };
      st.report.push(ev);
      emit('commentary', ev);
    }

    function run(s) {
      const side = s.team != null ? s.team : (rand() < 0.5 ? 0 : 1);
      const p1 = pick(side), p2 = pick(side);
      const name = p => surname(p);
      switch (s.kind) {
        case 'kickoff': st.half = 1; say('EVENT_KICK_OFF', 0, { t: teams[0].name }, 0); break;
        case 'generic': {
          const key = GENERIC[(rand() * GENERIC.length) | 0];
          if (/SHOT/.test(key)) { st.stats[side].shots++; if (rand() < 0.4) st.stats[side].on_target++; p1.shots++; }
          if (/CORNER/.test(key)) st.stats[side].corners++;
          if (/THROW/.test(key)) st.stats[side].throw_ins++;
          if (/PASS/.test(key)) { st.stats[side].passes[0] += 3; st.stats[side].passes[1] += rand() < 0.75 ? 3 : 2; p1.pass_att = (p1.pass_att || 0) + 1; p1.pass_cmp = (p1.pass_cmp || 0) + 1; }
          if (/CROSS/.test(key)) { st.stats[side].crosses[0]++; if (rand() < 0.3) st.stats[side].crosses[1]++; }
          if (/HEADER/.test(key)) { st.stats[side].headers[0]++; st.stats[1 - side].headers[0]++; st.stats[rand() < 0.5 ? side : 1 - side].headers[1]++; }
          if (/LOOSE|GAP/.test(key)) { st.stats[1 - side].tackles[0]++; if (rand() < 0.6) st.stats[1 - side].tackles[1]++; }
          say(key, side, { p1: name(p1), p2: name(p2), t: teams[side].name, t2: teams[1 - side].name, d: 10 + ((rand() * 30) | 0) });
          break;
        }
        case 'goal':
          st.score[side]++; st.stats[side].shots++; st.stats[side].on_target++; p1.goals++; p1.rating += 1;
          say('EVENT_SHOT_HEADER', side, { p1: name(p1) }, 0);
          say('EVENT_GOAL_SCORED', side, { tc: teams[side].short }, 0);
          incident('goal', side, p1);
          break;
        case 'own_goal':
          st.score[1 - side]++;
          say('EVENT_GOALIE_OWN_GOAL', side, { p1: name(p1) }, 1);
          incident('own_goal', side, p1);
          break;
        case 'penalty':
          st.score[side]++; p1.goals++;
          say('EVENT_SCORED_PENALTY', side, { p1: name(p1) }, 0);
          incident('penalty', side, p1);
          break;
        case 'penalty_missed':
          say('EVENT_MISSED_PENALTY', side, { p1: name(p1) }, 0);
          incident('missed_penalty', side, p1);
          break;
        case 'yellow':
          st.stats[side].yellow++; st.stats[side].fouls++; st.stats[1 - side].free_kicks++; p1.yellow = (p1.yellow || 0) + 1;
          say('EVENT_YELLOW_CARD', side, { p1: name(p1) }, 1);
          incident('yellow', side, p1);
          break;
        case 'red':
          st.stats[side].red++; st.stats[side].fouls++; st.stats[1 - side].free_kicks++; p1.red = 1;
          say('EVENT_SENT_OFF', side, { p1: name(p1) }, 0);
          incident('red', side, p1);
          active[side].splice(active[side].indexOf(p1), 1);
          break;
        case 'injury':
          p1.injured = true;
          say('EVENT_PLAYER_INJURED_FORCED_OFF', side, { p1: name(p1) }, 0);
          incident('injury', side, p1);
          break;
        case 'sub': substitute(side, null, null); break;
        case 'half_time': st.half = 2; st.halfTimeScore = st.score.slice(); say('EVENT_HALF_TIME_WHISTLE', 0, {}, 0); break;
        case 'full_time':
          st.finished = true; st.running = false;
          say('EVENT_FINAL_WHISTLE', 0, {}, 0);
          emit('state', st);
          break;
      }
    }

    function substitute(side, offId, onId) {
      const team = teams[side];
      const off = active[side].find(p => p.id === offId) || active[side][active[side].length - 1];
      const on = team.bench.find(p => p.id === onId && !p.used) || team.bench.find(p => !p.used);
      if (!off || !on) return false;
      on.used = true; on.played = true; off.subbedOff = true; on.rating = 6.0;
      active[side][active[side].indexOf(off)] = on;
      say('EVENT_SUBSTITUTION', side, { p1: surname(on), p2: surname(off) }, 0);
      incident('substitution', side, on, off);
      return true;
    }

    // Advance by a match-time delta in seconds.
    function advance(dt) {
      if (st.finished) return;
      const end = Math.min(90 * 60, st.time + dt);
      while (next < script.length && script[next].t <= end) {
        st.time = script[next].t;
        run(script[next++]);
        if (st.finished) break;
      }
      st.time = end;
      // Possession over the last five minutes wanders slowly.
      st.last5[0] = Math.max(25, Math.min(75, st.last5[0] + (rand() - 0.5) * dt * 0.5));
      st.last5[1] = 100 - st.last5[0];
      st.stats[0].possession = Math.round(50 + (st.last5[0] - 50) / 3);
      st.stats[1].possession = 100 - st.stats[0].possession;
      for (const g of st.latest) {
        g.minute = Math.floor(st.time / 60);
        if (rand() < dt / 1800) g.score[rand() < 0.5 ? 0 : 1]++;
      }
      emit('tick', st);
    }

    // Real-time pacing: at speed 1, one real second is `rate` match seconds.
    const rate = opts.rate || 10;
    let timer = null, last = 0;
    function loop(now) {
      if (!st.running) { timer = null; return; }
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      advance(dt * rate * st.speed);
      timer = (root.requestAnimationFrame || (f => setTimeout(() => f(Date.now()), 16)))(loop);
    }
    const nowMs = () => (root.performance ? root.performance.now() : Date.now());

    const api = {
      teams, state: st,
      on(type, fn) { (listeners[type] = listeners[type] || []).push(fn); return api; },
      play() {
        if (st.finished || st.running) return;
        st.running = true; last = nowMs();
        emit('state', st);
        if (!timer) timer = (root.requestAnimationFrame || (f => setTimeout(() => f(Date.now()), 16)))(loop);
      },
      pause() { st.running = false; emit('state', st); },
      toggle() { st.running ? api.pause() : api.play(); },
      setSpeed(x) { st.speed = x; emit('state', st); },
      setMode(m) { st.mode = m; emit('state', st); },
      applyChange(change) {
        if (change && change.type === 'substitution') return substitute(change.team, change.off, change.on);
        return false;
      },
      active: side => active[side],
      advance,
      // A frame for the renderer in the plan 3.3 shape and engine units
      // (x across the pitch 0..750, y along it 0..1100, heading in degrees;
      // player 0..10 home, 11..21 away). Positions are made up.
      frame() {
        const ph = st.time / 7;
        // Ends change at half time: the home side plays in the low-y half
        // first, then in the high-y half (upSide, MATCH +0x5ebc).
        const upSide = st.half >= 2 ? 1 : 0;
        const players = [];
        for (let s = 0; s < 2; s++) {
          for (let i = 0; i < 11; i++) {
            if (!active[s][i]) { players.push(null); continue; }
            const col = i === 0 ? 0 : 1 + Math.floor((i - 1) / 4);
            const row = i === 0 ? 1.5 : (i - 1) % 4;
            const low = s === upSide;
            const along = low ? 0.04 + col * 0.14 : 0.96 - col * 0.14;
            players.push({
              x: Math.round(750 * (0.14 + row * 0.24 + 0.03 * Math.cos(ph * 1.3 + i))),
              y: Math.round(1100 * (along + 0.03 * Math.sin(ph + i))),
              heading: low ? 0 : 180,
            });
          }
        }
        return {
          t: Math.floor(st.time * 8),   // 8 steps per second, as the renderer's clock expects
          players,
          ball: { x: Math.round(375 + 250 * Math.cos(ph / 4)), y: Math.round(550 + 330 * Math.sin(ph / 3)), z: 0 },
          holder: -1, mock: true, upSide,
        };
      },
    };
    return api;
  }

  const api = { create };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMMockDriver = api;
})(this);
