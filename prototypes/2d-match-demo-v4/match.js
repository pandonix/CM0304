(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const teams = [CM_TEAMS.arsenal, CM_TEAMS.chelsea],
    squads = teams.map((t) => t.players.concat(t.bench));
  const match = CM_ENGINE.createMatch(...teams, { seed: 20031018, weather: 'sunny', ai: [false, false] });
  const penalty = CM_PENALTY,
    modal = $('modal');
  const important = new Set(['shot', 'goal', 'pen', 'yellow', 'red', 'ht', 'ft']);
  const incidents = new Set([...important, 'sub', 'injury', 'kickoff', 'tactic']);
  const panels = {
    overview: '比赛概况',
    stats: '比赛统计',
    zones: '活动区域',
    report: '比赛报告',
    homeStats: '主队数据',
    awayStats: '客队数据',
    ratings: '球员评分',
    incidents: '重大事件',
    squads: '双方阵容'
  };
  const roles = { G: '门将', D: '后卫', M: '中场', A: '前锋' };
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const stamp = (t) =>
    [Math.floor(t / 60), Math.floor(t % 60)].map((n) => String(n).padStart(2, '0')).join(':');
  const escapeText = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    );
  let t = 0,
    playing = true,
    speed = 1,
    mode = 'full',
    view = 'pitch',
    namesOn = true,
    replay = null,
    busy = false;
  let nextKind = '',
    nextAfter = 0,
    segmentEnd = 12,
    lastHud = -1000,
    lastPanel = '',
    previousTs = 0;
  let rosterIds = null,
    frameNames = [],
    frameNumbers = [],
    benchNumbers = [];
  const currentT = () => (replay ? replay.t : t);
  const classic = () => replay?.kind === 'penalty';
  const sideTeams = () => (classic() ? penalty.teams : teams);
  const source = () => replay?.scene || match;
  const shownEvents = () => source().events.filter((e) => e.t <= currentT() + 1e-7);
  function lastHighlight(time) {
    return match.events.findLast(
      (e) => e.t <= time && important.has(e.type) && !['ht', 'ft'].includes(e.type)
    );
  }
  function skinHeader() {
    const [a, b] = sideTeams(),
      cls = classic();
    for (const [prefix, team] of [
      ['home', a],
      ['away', b]
    ]) {
      $(prefix + 'Name').textContent = team.name;
      $(prefix + 'Tab').textContent = team.name + '数据';
      $(prefix + 'Tactics').textContent = team.name + '战术';
      document.documentElement.style.setProperty('--' + prefix, team.color);
    }
    $('homeTactics').hidden = $('awayTactics').hidden = !!replay;
    $('leaveReplay').hidden = !replay;
    $('sceneCaption').hidden = $('slowTactic').hidden = !replay?.scene;
    $('replayControls').hidden = !replay;
    $('ticker').hidden = !!replay;
    $('next').title = $('next').ariaLabel = replay ? '下一个回放片段' : '跳到下个精彩片段';
    $('previous').title = $('previous').ariaLabel = replay ? '上一个回放片段' : '重看上个精彩片段';
    if (replay) $('scrub').max = replay.end - replay.start;
    $('archive').textContent = cls ? '重播点球' : '经典录像';
    $('ticker').textContent = cls
      ? '经典录像　·　埃弗顿 vs 布里斯托尔城　·　第 7 分钟点球'
      : replay?.scene
        ? replay.scene.title
        : replay
          ? '本场回放　·　' + match.events.find((e) => e.t === replay.eventT)?.text
          : '海布里球场　·　英格兰超级联赛　·　2003/04';
    for (const btn of document.querySelectorAll('[data-view]')) {
      btn.disabled =
        !!replay &&
        (cls
          ? !['pitch', 'overview', 'squads', 'incidents', 'report'].includes(btn.dataset.view)
          : !['pitch', 'overview', 'incidents', 'report'].includes(btn.dataset.view));
    }
  }
  function chooseView(v) {
    if (v === 'pitch' && !replay && mode === 'commentary') mode = 'full';
    view = v;
    lastPanel = '';
    $('field').hidden = $('recentPanel').hidden = v !== 'pitch';
    $('panel').hidden = v === 'pitch';
    for (const b of document.querySelectorAll('[data-view]')) {
      const on = b.dataset.view === v;
      b.classList.toggle('selected', on);
      b.setAttribute('aria-pressed', String(on));
    }
    refresh();
  }
  function pitchState(time, e, decision, goal) {
    if (classic())
      return {
        ...penalty.sample(time),
        teams: penalty.teams,
        numbers: penalty.teams.flatMap((s) => s.numbers),
        names: penalty.teams.flatMap((s) => s.names),
        bench: penalty.teams.map((s) => s.bench),
        focus: namesOn ? penalty.focus(time) : [],
        replay: true,
        yellowBall: true
      };
    const playback = source();
    const i = clamp(Math.floor(time * playback.hz), 0, playback.frames.length - 1),
      a = playback.frames[i],
      b = playback.frames[Math.min(i + 1, playback.frames.length - 1)];
    const f = clamp(time * playback.hz - i, 0, 1);
    const coord = (k) =>
      Number.isFinite(b[k]) && Math.abs(b[k] - a[k]) < 8 ? a[k] + (b[k] - a[k]) * f : a[k];
    const ids = playback.ridsAt(i);
    if (ids !== rosterIds) {
      rosterIds = ids;
      frameNames = Array.from(ids, (id) =>
        id < 0 ? '' : squads[id >> 4][id & 15].en?.split(' ').at(-1) || playback.nameOf(id)
      );
      frameNumbers = Array.from(ids, (id) => playback.numOf(id));
      // A substitute who has already played does not return to the bench on a later substitution.
      const played = new Set(ids);
      for (const ev of playback.events) {
        if (ev.t > time) break;
        if (ev.type === 'sub')
          for (const id of playback.ridsAt(Math.round(ev.t * playback.hz) + 1)) played.add(id);
      }
      benchNumbers = teams.map((team, k) =>
        team.bench.flatMap((p, j) => (played.has(k * 16 + 11 + j) ? [] : [p.num || j + 12]))
      );
    }
    const ball = [coord(0), coord(1), coord(2)],
      points = Array.from({ length: 22 }, (_, id) => [coord(3 + id * 2), coord(4 + id * 2)]);
    if (playback === match && goal && Math.abs(ball[0] - 52.5) > 15)
      CM_PRESENTATION.celebrate(match, goal, time, points);
    const lag = playback.frames[Math.max(0, i - Math.round(1.7 * playback.hz))];
    const ref = [
      clamp(14 + 0.66 * lag[0], 12, 93),
      clamp(9 + 0.66 * lag[1] + 4 * Math.sin(time * 0.14), 9, 59)
    ];
    // In open play each assistant follows the ball or the second-last defender,
    // whichever is closer to the defended goal in that assistant's half.
    const leftTeam = lag[3] < lag[25] ? 0 : 1;
    const depths = (team) =>
      Array.from({ length: 11 }, (_, slot) => lag[3 + (team * 11 + slot) * 2])
        .filter(Number.isFinite)
        .sort((a, b) => a - b);
    const left = depths(leftTeam),
      right = depths(1 - leftTeam);
    const officials = [
      ref,
      [clamp(Math.min(lag[0], left[1] ?? 0), 0, 52.5), -1.6],
      [clamp(Math.max(lag[0], right.at(-2) ?? 105), 52.5, 105), 69.6]
    ];
    const icon = decision?.type || '';
    const cardSlot = decision?.pid >= 0 ? ids.indexOf(decision.pid) : -1;
    const past = playback.frames[Math.max(0, i - 2)];
    const headings = points.map(([x, y], slot) => {
      const dx = x - past[3 + 2 * slot],
        dy = y - past[4 + 2 * slot];
      if (!Number.isFinite(dx + dy) || Math.hypot(dx, dy) < 0.03 || Math.hypot(dx, dy) > 5) return undefined;
      return (Math.atan2(dy, dx) * 180) / Math.PI;
    });
    const marked = ids.indexOf(e.pid);
    const scene = replay?.scene;
    const closeup = !!scene && speed <= 0.5;
    const tracks = [];
    if (closeup) {
      const tail = playback.frames.slice(Math.max(0, i - Math.round(1.5 * playback.hz)), i + 1);
      const index = 3 + scene.runner * 2;
      tracks.push(
        tail.map((f) => [f[0], f[1]]),
        tail.map((f) => [f[index], f[index + 1]])
      );
    }
    return {
      cardSlot,
      headings,
      camera: closeup ? scene.view : null,
      tracks,
      points,
      ball,
      teams,
      names: frameNames,
      numbers: frameNumbers,
      owner: playback.owners[i],
      showNames: namesOn,
      bench: benchNumbers,
      focus:
        scene && namesOn
          ? [e.actor]
          : cardSlot >= 0
            ? [cardSlot]
            : e.type === 'goal' && time - e.t < 3 && marked >= 0
              ? [marked]
              : [],
      officials,
      icon,
      replay: !!replay
    };
  }
  function atTime() {
    const time = currentT();
    if (classic()) {
      const [start, type, text] = penalty.cues.findLast((cue) => cue[0] <= time);
      return {
        time,
        clock: penalty.clock(time),
        score: penalty.score(time),
        half: '上半场',
        e: { t: start, type, text, team: 1 }
      };
    }
    const { line: e, score, decision, goal } = CM_PRESENTATION.at(source().events, time);
    if (replay?.scene) {
      const clock = replay.scene.clockStart + time;
      return { time, clock, score, decision, half: clock < 2700 ? '上半场' : '下半场', e };
    }
    const i = clamp(Math.floor(time * match.hz), 0, match.clocks.length - 1);
    const ht = match.events.find((ev) => ev.type === 'ht'),
      ft = match.ended && time >= match.t - 1e-7;
    return {
      time,
      clock: match.clocks[i],
      score,
      decision,
      goal,
      half: ft ? '全场结束' : ht && time >= ht.t ? '下半场' : '上半场',
      e
    };
  }
  function recentPossession(time) {
    const end = Math.min(match.owners.length - 1, Math.floor(time * match.hz)),
      start = Math.max(0, end - 300 * match.hz);
    let a = 0,
      b = 0;
    for (let i = start; i <= end; i += 5) {
      const owner = match.owners[i];
      if (owner >= 0) {
        if (owner < 11) a++;
        else b++;
      }
    }
    return a + b ? Math.round((100 * a) / (a + b)) : 50;
  }
  function commentary(state) {
    const { time, e } = state,
      bar = $('commentary'),
      words = $('words'),
      pos = $('possession');
    const timeout = ['goal', 'ft', 'ht', 'red', 'yellow'].includes(e.type) ? 6 : 4;
    const quiet = classic()
      ? time > 2.5 && time < 3.65
      : !replay?.scene && time - e.t > timeout && e.type !== 'ft';
    pos.hidden = !quiet;
    words.hidden = quiet;
    if (quiet) {
      bar.style.background = '#2d3c52';
      pos.querySelector('b').style.width = (classic() ? 36 : recentPossession(time)) + '%';
      return;
    }
    const team = sideTeams()[e.team];
    let bg = team?.color || '#365277',
      fg = '#fff';
    if (e.type === 'yellow') {
      bg = '#fff000';
      fg = '#000';
    } else if (e.type === 'red') {
      bg = '#e00000';
      fg = '#000';
    } else if (
      e.type === 'goal' &&
      speed <= 2 &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches &&
      time - e.t < 1.6 &&
      Math.floor((time - e.t) * 3) % 2
    ) {
      bg = '#fafafa';
      fg = team?.color || '#a20000';
    }
    bar.style.background = bg;
    bar.style.color = fg;
    words.textContent = e.text;
  }
  function table(head, rows, cls = '') {
    return (
      '<table class="' +
      cls +
      '"><thead><tr>' +
      head.map((s) => '<th>' + escapeText(s) + '</th>').join('') +
      '</tr></thead><tbody>' +
      rows
        .map(
          (row) =>
            '<tr>' +
            row
              .map((s, k) => '<td' + (k === 0 ? '' : ' class="number"') + '>' + escapeText(s) + '</td>')
              .join('') +
            '</tr>'
        )
        .join('') +
      '</tbody></table>'
    );
  }
  function logs(list) {
    return (
      '<div class="log">' +
      (list.length
        ? list.map((e) => '<p><time>' + stamp(e.clock) + '</time>' + escapeText(e.text) + '</p>').join('')
        : '<p>暂无重大事件</p>') +
      '</div>'
    );
  }
  function panelContent(state) {
    const { clock, score, time } = state,
      sides = sideTeams(),
      label = sides.map((s) => s.name);
    const evs = classic()
      ? penalty.cues
          .filter((c) => c[0] <= time)
          .map(([v, type, text]) => ({ type, text, clock: penalty.clock(v) }))
      : shownEvents()
          .filter((e) => e.type !== 'weather')
          .map((e) => (replay?.scene ? { ...e, clock: replay.scene.clockStart + e.t } : e));
    if (view === 'report' || view === 'incidents')
      return logs(
        view === 'report'
          ? evs.slice().reverse()
          : evs.filter((e) => incidents.has(e.type) || classic() || replay?.scene).reverse()
      );
    if (view === 'overview')
      return (
        table(
          ['比赛', '详情'],
          [
            ['对阵', label.join('　vs　')],
            ['比分', score.join(' – ')],
            ['比赛时间', state.half + '　' + stamp(clock)],
            ...(classic()
              ? [['片段', '第 7 分钟 · Leone 主罚点球']]
              : replay?.scene
                ? [
                    ['战术', replay.scene.title],
                    ['配合', replay.scene.description]
                  ]
                : [
                    ['赛事', '英格兰超级联赛 · 2003/04'],
                    ['球场', '海布里球场'],
                    ['天气', match.weatherName]
                  ])
          ]
        ) +
        '<h3>重大事件</h3>' +
        logs(evs.filter((e) => ['goal', 'red', 'yellow', 'pen', 'ht', 'ft', 'sub'].includes(e.type)))
      );
    if (view === 'squads' || view === 'ratings') {
      return (
        '<div class="pair">' +
        sides
          .map((team, k) => {
            let rows;
            if (classic()) rows = team.names.map((n, i) => [team.numbers[i], n, i === 0 ? '门将' : '首发']);
            else
              rows = match
                .teamInfo(k)
                .roster.map((p) => [
                  p.num,
                  squads[k][p.gid & 15].en || p.name,
                  view === 'ratings'
                    ? p.rating?.toFixed(1) || '—'
                    : p.sentOff
                      ? '罚下'
                      : p.subOff
                        ? '已换下'
                        : p.onPitch
                          ? p.role || roles[p.nat]
                          : '替补'
                ]);
            return (
              '<section><h3>' +
              team.name +
              '</h3>' +
              table(['号码', '球员', view === 'ratings' ? '评分' : '位置'], rows) +
              '</section>'
            );
          })
          .join('') +
        '</div>'
      );
    }
    if (view === 'zones') {
      const counts = [0, 0, 0],
        end = Math.min(Math.floor(time * match.hz), match.frames.length - 1);
      for (let i = 0; i <= end; i += match.hz) counts[clamp(Math.floor(match.frames[i][0] / 35), 0, 2)]++;
      const total = counts.reduce((a, b) => a + b, 0) || 1;
      return (
        '<p>按足球在各区域停留的时间统计</p><div class="zones">' +
        counts
          .map(
            (c, i) =>
              '<div><strong>' +
              Math.round((100 * c) / total) +
              '%</strong>' +
              ['左侧三区', '中场三区', '右侧三区'][i] +
              '</div>'
          )
          .join('') +
        '</div>'
      );
    }
    const stats = match.stats,
      keys = [
        ['射门', 'sh'],
        ['射正', 'sot'],
        ['角球', 'cor'],
        ['越位', 'off'],
        ['犯规', 'fo'],
        ['黄牌', 'yc'],
        ['红牌', 'rc'],
        ['传球', 'pa'],
        ['成功传球', 'pc']
      ];
    const possession = match.poss();
    const poss = possession[0] + possession[1] > 0 ? Math.round(possession[0] * 100) : 50;
    if (view === 'stats')
      return table(
        [label[0], '全场统计', label[1]],
        [
          [poss + '%', '控球率', 100 - poss + '%'],
          ...keys.map(([title, key]) => [stats[0][key], title, stats[1][key]])
        ],
        'center'
      );
    const k = view === 'homeStats' ? 0 : 1,
      info = match.teamInfo(k);
    return (
      table(
        [label[k], '数据'],
        [
          ['阵型', info.tactics.formation],
          ['可用换人', info.subsLeft],
          ...keys.map(([title, key]) => [title, stats[k][key]])
        ]
      ) +
      '<h3>进球球员</h3>' +
      table(
        ['球员', '进球'],
        info.roster.filter((p) => p.goals).map((p) => [p.name, p.goals])
      )
    );
  }
  let recentKey = '';
  function recentEvents(state) {
    if (view !== 'pitch' || !$('recentPanel').offsetWidth) return;
    const key = [
      replay?.scene?.id || replay?.kind || 'live',
      state.e.t,
      Math.floor(state.time),
      match.events.length
    ].join('|');
    if (key === recentKey) return;
    recentKey = key;
    const entries = [];
    if (classic()) {
      for (const [v, , text] of penalty.cues)
        if (v <= state.time) entries.unshift([penalty.clock(v), text, 1]);
    } else {
      const events = source().events;
      for (let i = events.length - 1; i >= 0 && entries.length < 3; i--) {
        const e = events[i];
        if (e.t <= state.time && e.type !== 'weather')
          entries.push([replay?.scene ? replay.scene.clockStart + e.t : e.clock, e.text, e.team]);
      }
    }
    $('recentList').replaceChildren(
      ...entries.slice(0, 3).map(([v, words, team]) => {
        const li = document.createElement('li'),
          tm = document.createElement('time');
        tm.textContent = stamp(v);
        li.style.borderColor = sideTeams()[team]?.color || '#aaa';
        li.append(tm, document.createTextNode(words));
        return li;
      })
    );
  }
  let lastDisplayKey = '';
  const displayKey = (s) => [s.e.t, s.e.type, s.score[0], s.score[1], s.half].join('|');
  function refresh(state = atTime()) {
    lastDisplayKey = displayKey(state);
    $('homeGoals').textContent = state.score[0];
    $('awayGoals').textContent = state.score[1];
    $('half').textContent = state.half;
    $('minute').textContent = Math.floor(state.clock / 60);
    $('clock').textContent = stamp(state.clock);
    $('play').textContent = playing
      ? '暂停'
      : replay && replay.t >= replay.end
        ? '重播'
        : !replay && match.ended
          ? '重看'
          : '播放';
    $('play').setAttribute('aria-pressed', String(!playing));
    if (replay) {
      if (replay.scene) {
        const rate = speed === 1 ? '原速' : speed <= 0.5 ? '慢镜' : '快放';
        $('sceneCaption').textContent = replay.scene.title + '　·　' + rate + ' ' + speed + '×';
      }
      const elapsed = replay.t - replay.start;
      $('scrub').value = elapsed;
      $('clipTime').textContent = elapsed.toFixed(1) + ' / ' + (replay.end - replay.start).toFixed(1) + ' 秒';
    }
    $('replayDeck').hidden = !replay || view !== 'pitch';
    $('stage').classList.toggle('has-deck', !$('replayDeck').hidden);
    if (replay) {
      $('replayPrev').disabled = $('previous').disabled = replay.index <= 0;
      $('replayNext').disabled = $('next').disabled = replay.index + 1 >= replay.entries.length;
      $('replayRate').value = speed === 0.5 ? '.5' : String(speed);
    } else {
      $('previous').disabled = !lastHighlight(t);
      $('next').disabled = match.ended;
    }
    commentary(state);
    recentEvents(state);
    if (view === 'pitch') CM_PITCH.draw(pitchState(state.time, state.e, state.decision, state.goal));
    else {
      const key = [view, state.e.t, Math.floor(state.time), match.events.length, classic()].join('|');
      if (key !== lastPanel) {
        $('panel').innerHTML =
          '<h2>' +
          (view === 'homeStats'
            ? sideTeams()[0].name + '数据'
            : view === 'awayStats'
              ? sideTeams()[1].name + '数据'
              : panels[view]) +
          '</h2>' +
          panelContent(state);
        lastPanel = key;
      }
    }
  }
  function leaveReplay() {
    if (!replay) return;
    const previous = replay;
    replay = null;
    syncRoute('');
    playing = previous.resume;
    speed = previous.liveSpeed;
    skinHeader();
    chooseView(previous.view);
  }
  function enterReplay(kind, item) {
    const saved = replay
      ? { resume: replay.resume, view: replay.view, liveSpeed: replay.liveSpeed }
      : { resume: playing, view, liveSpeed: speed };
    const entries =
      kind === 'match'
        ? CM_PRESENTATION.highlights(match.events, t)
        : kind === 'tactical'
          ? CM_TACTICS.list
          : [{ id: 'penalty' }];
    if (!entries.length && kind === 'match')
      entries.push({ start: 0, end: t, first: 0, last: t, event: item });
    let index =
      kind === 'match'
        ? entries.findIndex((g) => g.first <= item.t && g.last >= item.t)
        : kind === 'tactical'
          ? entries.findIndex((s) => s.id === item)
          : 0;
    // An anchor is the representative event even when two neighbouring pre-roll windows overlap.
    if (kind === 'match') {
      const exact = entries.findIndex((g) => g.event === item);
      if (exact >= 0) index = exact;
    }
    replay = { kind, entries, index: Math.max(0, index), ...saved };
    loadReplayEntry();
  }
  function loadReplayEntry() {
    const { kind, entries, index } = replay,
      entry = entries[index];
    const scene = kind === 'tactical' ? CM_TACTICS.create(entry.id, teams) : null;
    const start = entry.start ?? 0,
      end = entry.end ?? scene?.duration ?? penalty.duration;
    Object.assign(replay, { scene, start, end, t: start, eventT: entry.event?.t });
    syncRoute(scene?.id || (kind === 'penalty' ? 'penalty' : ''));
    playing = true;
    speed = 1;
    skinHeader();
    chooseView('pitch');
  }
  function stepReplay(delta) {
    if (!replay) return;
    const index = replay.index + delta;
    if (index < 0 || index >= replay.entries.length) return;
    replay.index = index;
    loadReplayEntry();
  }
  function toggle() {
    if (replay && replay.t >= replay.end) {
      replay.t = replay.start;
      playing = true;
    } else if (!replay && match.ended) {
      const e = lastHighlight(t) || match.events.at(-1);
      enterReplay('match', e);
    } else playing = !playing;
    refresh();
  }
  // Search in bounded chunks so a long quiet spell does not block a paint.
  // Return the live engine to the run-up before resuming the same seeded match.
  async function nextHighlight(kind = 'highlight') {
    if (busy) return;
    if (replay) {
      stepReplay(1);
      return;
    }
    if (match.ended) return;
    busy = true;
    const wasPlaying = playing,
      from = t,
      after = Math.max(nextKind === kind ? nextAfter : 0, from + 0.11);
    $('game').inert = true;
    $('game').setAttribute('aria-busy', 'true');
    $('ticker').textContent = kind === 'goal' ? '正在寻找下个进球……' : '正在寻找下个精彩片段……';
    let idx = match.events.length,
      found = null;
    try {
      do {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        match.runUntil(match.t + 35);
        for (; idx < match.events.length; idx++) {
          const e = match.events[idx];
          if (e.t < after) continue;
          if (
            e.type === 'ft' ||
            (kind === 'goal'
              ? e.type === 'goal'
              : mode === 'extended'
                ? e.ext || important.has(e.type)
                : important.has(e.type))
          ) {
            found = e;
            break;
          }
        }
      } while (!found && !match.ended);
      if (found && found.type !== 'ft') {
        nextKind = kind;
        nextAfter = found.t + (kind === 'goal' ? 0.11 : 2);
        segmentEnd = found.t + 5;
        t = Math.max(from, found.t - 6);
        match.rewindTo(t);
        playing = wasPlaying;
      } else {
        t = match.t;
        playing = false;
      }
    } finally {
      busy = false;
      $('game').inert = false;
      $('game').removeAttribute('aria-busy');
      skinHeader();
      lastPanel = '';
      refresh();
    }
  }
  function select(label, id, options, value) {
    return (
      '<label>' +
      label +
      '<select id="' +
      id +
      '">' +
      options
        .map(
          ([v, title]) =>
            '<option value="' +
            escapeText(v) +
            '"' +
            (String(v) === String(value) ? ' selected' : '') +
            '>' +
            escapeText(title) +
            '</option>'
        )
        .join('') +
      '</select></label>'
    );
  }
  function dialog(title, body) {
    modal.classList.toggle('tactic-dialog', title.endsWith('战术'));
    $('dialogTitle').textContent = title;
    $('dialogBody').innerHTML = body;
    modal.showModal();
  }
  function settings() {
    dialog(
      '比赛选项',
      '<fieldset><legend>观看比赛</legend>' +
        select(
          '播放速度',
          'speed',
          [0.5, 1, 2, 4, 8, 16].map((n) => [n, n + ' ×']),
          speed
        ) +
        (replay
          ? ''
          : select(
              '比赛画面',
              'mode',
              [
                ['full', '全场比赛'],
                ['extended', '扩展精彩'],
                ['key', '关键时刻'],
                ['commentary', '仅解说']
              ],
              mode
            )) +
        '<label>显示持球人姓名<input id="showNames" type="checkbox" ' +
        (namesOn ? 'checked' : '') +
        '></label></fieldset>' +
        '<p class="small">' +
        (classic()
          ? '录像 04 · 埃弗顿对布里斯托尔城，按画面重建。'
          : (teams[0].players[0].cm ? '本地 03/04 数据库阵容' : '演示阵容') +
            ' · ' +
            (CM_MOTION.retail ? '光盘运动查找表' : '近似运动查找表')) +
        '</p>' +
        '<div class="dialog-actions">' +
        (!replay && !match.ended ? '<button id="seekGoal">下个进球</button>' : '') +
        '<button id="done">确定</button></div>'
    );
    $('speed').onchange = () => {
      speed = Number($('speed').value);
    };
    if ($('mode'))
      $('mode').onchange = () => {
        const previousMode = mode;
        mode = $('mode').value;
        if (mode === 'commentary') chooseView('report');
        else if (previousMode === 'commentary' && view === 'report') chooseView('pitch');
        segmentEnd = t + 5;
        nextAfter = t;
      };
    $('showNames').onchange = () => {
      namesOn = $('showNames').checked;
    };
    $('done').onclick = () => modal.close();
    if ($('seekGoal'))
      $('seekGoal').onclick = () => {
        modal.close();
        nextHighlight('goal');
      };
  }
  function tactics(k) {
    const info = match.teamInfo(k),
      tac = info.tactics,
      finished = match.ended;
    const playerOptions = (rows) => [
      ['', '请选择球员'],
      ...rows.map((p) => [p.gid, '#' + p.num + ' ' + p.name + ' · ' + roles[p.nat]])
    ];
    dialog(
      teams[k].name + '战术',
      '<fieldset ' +
        (finished ? 'disabled' : '') +
        '><legend>球队指令</legend>' +
        select(
          '阵型',
          'formation',
          CM_ENGINE.FORMATIONS.map((f) => [f, f]),
          tac.formation
        ) +
        select(
          '比赛心态',
          'mentality',
          [
            [-1, '防守'],
            [0, '均衡'],
            [1, '进攻']
          ],
          tac.mentality
        ) +
        select(
          '传球方式',
          'passing',
          [
            ['short', '短传'],
            ['mixed', '混合'],
            ['long', '长传']
          ],
          tac.passing
        ) +
        select(
          '逼抢',
          'press',
          [
            ['low', '收缩'],
            ['normal', '正常'],
            ['high', '高位逼抢']
          ],
          tac.press
        ) +
        '</fieldset>' +
        '<fieldset ' +
        (info.subsLeft === 0 || finished ? 'disabled' : '') +
        '><legend>换人 · 剩余 ' +
        info.subsLeft +
        ' 次</legend>' +
        select('换下', 'outgoing', playerOptions(info.roster.filter((p) => p.onPitch)), '') +
        select('换上', 'incoming', playerOptions(info.roster.filter((p) => !p.played)), '') +
        '</fieldset>' +
        '<div class="dialog-actions"><button id="cancel">取消</button><button id="apply" ' +
        (finished ? 'disabled' : '') +
        '>确认调整</button></div>'
    );
    const valid = () => {
      $('apply').disabled = finished || Boolean($('incoming').value) !== Boolean($('outgoing').value);
    };
    $('incoming').onchange = $('outgoing').onchange = valid;
    $('cancel').onclick = () => modal.close();
    $('apply').onclick = () => {
      if ($('outgoing').value !== '')
        match.substitute(k, Number($('outgoing').value), Number($('incoming').value));
      match.setTactics(k, {
        formation: $('formation').value,
        mentality: Number($('mentality').value),
        passing: $('passing').value,
        press: $('press').value
      });
      t = match.t;
      nextAfter = t;
      lastPanel = '';
      modal.close();
      refresh();
    };
  }
  $('play').onclick = toggle;
  $('next').onclick = () => nextHighlight();
  $('previous').onclick = () => {
    if (replay) {
      stepReplay(-1);
    } else {
      const e = lastHighlight(t);
      if (e) enterReplay('match', e);
    }
  };
  $('tacticalLibrary').onclick = () => {
    dialog(
      '经典战术回放',
      '<div class="scene-list">' +
        CM_TACTICS.list
          .map(
            (s) =>
              '<button data-scene="' +
              s.id +
              '"><strong>' +
              escapeText(s.title) +
              '</strong><span>' +
              escapeText(s.description) +
              '</span></button>'
          )
          .join('') +
        '</div>'
    );
    $('dialogBody')
      .querySelectorAll('[data-scene]')
      .forEach((button) => {
        button.onclick = () => {
          modal.close();
          enterReplay('tactical', button.dataset.scene);
        };
      });
  };
  $('slowTactic').onclick = () => {
    if (!replay?.scene) return;
    replay.t = replay.scene.slowFrom;
    speed = 0.5;
    playing = true;
    refresh();
  };
  $('replayAgain').onclick = () => {
    replay.t = replay.start;
    playing = true;
    refresh();
  };
  $('replayPrev').onclick = () => stepReplay(-1);
  $('replayNext').onclick = () => stepReplay(1);
  $('replayRate').onchange = () => {
    speed = Number($('replayRate').value);
    refresh();
  };
  $('allPanels').onclick = () => {
    const buttons = Array.from(document.querySelectorAll('nav.tabs [data-view]')).filter((b) => !b.disabled);
    dialog(
      '全部面板',
      '<div class="panel-menu">' +
        (replay
          ? '<button id="panelPrevious" ' +
            ($('previous').disabled ? 'disabled' : '') +
            '>上一段</button><button id="panelNext" ' +
            ($('next').disabled ? 'disabled' : '') +
            '>下一段</button>'
          : '<button id="panelPrevious" ' +
            ($('previous').disabled ? 'disabled' : '') +
            '>重看精彩</button><button id="panelNext" ' +
            ($('next').disabled ? 'disabled' : '') +
            '>下个精彩</button>') +
        buttons
          .map(
            (b) => '<button data-panel="' + b.dataset.view + '">' + escapeText(b.textContent) + '</button>'
          )
          .join('') +
        '</div>'
    );
    $('panelPrevious').onclick = () => {
      modal.close();
      $('previous').click();
    };
    $('panelNext').onclick = () => {
      modal.close();
      $('next').click();
    };
    $('dialogBody')
      .querySelectorAll('[data-panel]')
      .forEach((b) => {
        b.onclick = () => {
          modal.close();
          chooseView(b.dataset.panel);
        };
      });
  };
  $('archive').onclick = () => enterReplay('penalty');
  $('leaveReplay').onclick = leaveReplay;
  $('scrub').oninput = () => {
    if (!replay) return;
    playing = false;
    replay.t = replay.start + Number($('scrub').value);
    refresh();
  };
  $('settings').onclick = $('options').onclick = settings;
  $('homeTactics').onclick = () => tactics(0);
  $('awayTactics').onclick = () => tactics(1);
  document.querySelectorAll('[data-view]').forEach((b) => {
    b.onclick = () => chooseView(b.dataset.view);
  });
  modal.addEventListener('close', () => {
    previousTs = 0;
    refresh();
  });
  document.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !busy && !modal.open && !e.target.closest('button,select,input')) {
      e.preventDefault();
      toggle();
    }
  });
  document.addEventListener('visibilitychange', () => {
    previousTs = 0;
  });
  function loop(ts) {
    const dt = previousTs ? Math.min(0.12, (ts - previousTs) / 1000) : 0;
    previousTs = ts;
    if (!busy && !modal.open) {
      if (playing) {
        if (replay) {
          replay.t = Math.min(replay.end, replay.t + dt * speed);
          if (replay.t >= replay.end) playing = false;
        } else {
          t += dt * speed;
          match.runUntil(t);
          if (match.ended && t >= match.t) {
            t = match.t;
            playing = false;
          } else if ((mode === 'key' || mode === 'extended') && t >= segmentEnd) nextHighlight();
        }
      }
      if (!busy) {
        const s = atTime();
        if (ts - lastHud >= 100 || displayKey(s) !== lastDisplayKey) {
          refresh(s);
          lastHud = ts;
        } else if (view === 'pitch') CM_PITCH.draw(pitchState(s.time, s.e, s.decision, s.goal));
      }
    }
    requestAnimationFrame(loop);
  }
  skinHeader();
  chooseView('pitch');
  function syncRoute(id) {
    const next = id ? '#' + id : '';
    if (location.hash !== next) history.replaceState(history.state, '', location.href.split('#')[0] + next);
  }
  function followRoute() {
    const id = location.hash.slice(1);
    if (id === 'penalty') enterReplay('penalty');
    else if (CM_TACTICS.list.some((s) => s.id === id)) enterReplay('tactical', id);
    else if (!id && replay) leaveReplay();
  }
  addEventListener('hashchange', followRoute);
  followRoute();
  requestAnimationFrame(loop);
})();
