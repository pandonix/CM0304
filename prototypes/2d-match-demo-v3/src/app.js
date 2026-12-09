// 回放与渲染（v2）：边模拟边播放；精彩模式下引擎在后台快进寻找下一个精彩片段。
// 换人和战术调整：先把模拟回退到当前播放时刻，再应用改动，之后的比赛重新模拟。
(function () {
  'use strict';
  const TEAMS = window.CM_TEAMS, ENGINE = window.CM_ENGINE;
  const home = TEAMS.arsenal, away = TEAMS.chelsea;
  const teams = [home, away];
  const ROLE = { GK: '门将', RB: '右后卫', LB: '左后卫', CB: '中后卫', RM: '右路', LM: '左路', CM: '中场', ST: '前锋' };
  const NAT = { G: '门将', D: '后卫', M: '中场', A: '前锋' };
  const SPEEDS = [0.5, 1, 2, 4, 8, 16];
  const MODES = [['key', '仅关键时刻'], ['ext', '扩展精彩'], ['full', '全场']];
  const EST_END = 96 * 60;
  const $ = (id) => document.getElementById(id);

  let M = null, seed = 20031122, myTeam = 0, wxSel = 'sunny';
  let playT = 0, playing = false, speed = 2, mode = 'ext', tab = 'stats';
  let segs = [], segEvN = -1, segMode = '';
  let possCum = [], hoverId = -1, lastPaneKey = '', skipTimer = 0, toastTimer = 0, seeking = false;
  let selOut = -1, selIn = -1;

  let clip = null, clipSearch = 0, showTrail = false;
  let savedMatch = null;
  const sceneButtons = new Map();
  for (const {id, title} of window.CM_SCENARIOS.list) {
    const button = document.createElement('button');
    button.type = 'button'; button.textContent = title; button.dataset.scene = id; button.disabled = true;
    button.setAttribute('aria-pressed', 'false');
    button.onclick = () => openScene(id);
    sceneButtons.set(id, button); $('sceneList').append(button);
  }
  const timestamp = t => '0:' + String(Math.floor(t)).padStart(2, '0') + '.' + Math.floor((t + 1e-7) * 10) % 10;
  function openScene(id) {
    const scene = window.CM_SCENARIOS.create(id, teams);
    if (!savedMatch) savedMatch = {match:M, playT, playing, speed, showTrail};
    clipSearch++;
    M = scene; playT = 0; playing = true; speed = 1; showTrail = true;
    geo = null; hoverId = -1; $('trail').checked = true;
    $('toast').style.opacity = $('skip').style.opacity = 0;
    document.body.classList.add('replay');
    sceneButtons.forEach((b, k) => {
      b.classList.toggle('on', k === id); b.setAttribute('aria-pressed', String(k === id));
    });
    $('wx').textContent = '场景回放'; $('sceneTitle').textContent = M.title;
    $('sceneScrub').max = M.duration;
    $('sceneCues').replaceChildren(...M.events.map(event => {
      const button = document.createElement('button'), time = document.createElement('time');
      button.className = 'cue'; time.textContent = timestamp(event.t);
      button.append(time, document.createTextNode(event.text));
      button.onclick = () => { playing = false; seekScene(event.t); showSceneOnMobile(); };
      return button;
    }));
    seekScene(0); showSceneOnMobile();
  }
  function showSceneOnMobile() {
    if (window.matchMedia('(max-width: 900px)').matches) document.querySelector('header').scrollIntoView();
  }
  function seekScene(t) {
    playT = Math.min(M.duration, Math.max(0, t));
    render(); sceneHud();
  }
  function sceneHud() {
    const e = lastEvent();
    $('clock').textContent = timestamp(playT) + ' / ' + timestamp(M.duration);
    $('goals').textContent = e.score.join(' - ');
    $('cMin').textContent = timestamp(e.t); $('cTxt').textContent = e.text;
    $('cTxt').className = 'txt' + (e.type === 'goal' ? ' goal' : '');
    $('sceneScrub').value = playT;
    const buttons = $('sceneCues').children;
    for (let i = 0; i < buttons.length; i++) buttons[i].setAttribute('aria-current', String(M.events[i] === e));
    refreshButtons();
  }
  $('sceneScrub').oninput = e => { if (savedMatch) seekScene(+e.target.value); };
  $('backToMatch').onclick = () => {
    if (!savedMatch) return;
    M = savedMatch.match; ({playT, playing, speed, showTrail} = savedMatch); savedMatch = null;
    geo = null; hoverId = -1; lastPaneKey = ''; seekKey = '';
    document.body.classList.remove('replay');
    sceneButtons.forEach(b => { b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); });
    $('trail').checked = showTrail; $('wx').textContent = '天气：' + M.weatherName;
    render(); hud();
  };
  $('trail').onchange = e => { showTrail = e.target.checked; };
  $('shotClip').onclick = () => findClip('shot');
  $('crossClip').onclick = () => findClip('cross');
  $('repeatClip').onclick = () => { if (clip) playClip(clip); };
  function playClip(e) {
    clip = e; $('repeatClip').disabled = false;
    playT = Math.max(0, e.t - (e.type === 'cross' ? 3 : 2));
    mode = 'full'; speed = 1; playing = true; segEvN = -1;
    buildSegs(); refreshButtons();
  }
  async function findClip(kind) {
    if (!M) return;
    const id = ++clipSearch, match = M;
    const after = Math.max(playT, clip && clip.type === kind ? clip.t : 0);
    playing = false; refreshButtons();
    while (id === clipSearch && match === M) {
      const found = M.events.find(e => e.t > after + 0.05 && (e.type === kind || (kind === 'shot' && e.type === 'pen' && e.text.includes('主罚'))));
      if (found) { playClip(found); return; }
      if (M.ended) { toast('本场后续没有该类片段'); return; }
      M.runUntil(M.t + 45);
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }

  // ---------- 初始化界面 ----------
  $('hName').textContent = home.name; $('aName').textContent = away.name;
  $('hChip').style.background = home.color; $('aChip').style.background = away.color;
  SPEEDS.forEach((s) => {
    const b = document.createElement('button'); b.textContent = s + '×'; b.dataset.s = s;
    b.onclick = () => { speed = s; refreshButtons(); };
    $('speeds').appendChild(b);
  });
  MODES.forEach(([k, label]) => {
    const b = document.createElement('button'); b.textContent = label; b.dataset.m = k;
    b.onclick = () => { mode = k; segEvN = -1; refreshButtons(); };
    $('modes').appendChild(b);
  });
  $('wxSel').innerHTML = '<option value="random">随机</option>' + Object.entries(ENGINE.WEATHER).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  $('wxSel').value = wxSel;
  $('wxSel').onchange = (e) => { wxSel = e.target.value; seed = Math.floor(Math.random() * 1e9); run(); };
  $('mySel').onchange = (e) => {
    myTeam = +e.target.value;
    if (M && !M.ended) { if (M.t > playT + 0.05) M.rewindTo(Math.max(playT, 0.1)); M.setAI(0, myTeam !== 0); M.setAI(1, myTeam !== 1); segEvN = -1; }
    lastPaneKey = '';
  };
  function refreshButtons() {
    [...$('speeds').children].forEach((b) => b.classList.toggle('on', +b.dataset.s === speed));
    [...$('modes').children].forEach((b) => b.classList.toggle('on', b.dataset.m === mode));
    $('play').textContent = playing ? '❚❚ 暂停' : M && M.ended && playT >= endT() ? '↺ 重看' : '▶ 播放';
  }
  $('play').onclick = togglePlay;
  $('newMatch').onclick = () => { seed = Math.floor(Math.random() * 1e9); run(); };
  document.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !e.target.closest('button, select, input')) { e.preventDefault(); togglePlay(); }
  });
  function togglePlay() {
    if (!M) return;
    if (M.ended && playT >= endT()) playT = 0;
    playing = !playing; refreshButtons();
  }
  $('tabs').onclick = (e) => {
    const t = e.target.dataset.tab; if (!t) return;
    tab = t; lastPaneKey = '';
    [...$('tabs').children].forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  };
  $('seek').onclick = (e) => {
    if (!M) return;
    clipSearch++; clip = null; $('repeatClip').disabled = true;
    const r = $('seek').getBoundingClientRect();
    const frac = (e.clientX - r.left) / r.width;
    const target = frac > 0.995 ? 1e9 : Math.max(0, frac * endT());
    if (target > M.t) { M.runUntil(target); }
    playT = Math.min(target, M.frames.length / M.hz);
    segEvN = -1; buildSegs(); if (mode !== 'full') snapToSeg(false);
  };
  const endT = () => savedMatch ? M.duration : (M && M.ended ? M.frames.length / M.hz : EST_END);

  function toast(msg) {
    $('toast').textContent = msg; $('toast').style.opacity = 1;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => ($('toast').style.opacity = 0), 2200);
  }

  // ---------- 比赛 ----------
  function run() {
    clipSearch++; clip = null; $('repeatClip').disabled = true;
    playing = false;
    sceneButtons.forEach(b => { b.disabled = true; });
    $('loading').style.display = 'flex';
    setTimeout(() => {
      M = ENGINE.createMatch(home, away, { seed, weather: wxSel === 'random' ? undefined : wxSel, ai: [myTeam !== 0, myTeam !== 1] });
      M.runUntil(20);
      possCum = [];
      segEvN = -1; buildSegs();
      playT = 0;
      $('wx').textContent = '天气：' + M.weatherName;
      $('loading').style.display = 'none';
      lastPaneKey = ''; selOut = selIn = -1;
      playing = true; refreshButtons();
      sceneButtons.forEach(b => { b.disabled = false; });
    }, 30);
  }

  // 精彩片段：从已经模拟出的事件里生成
  function buildSegs() {
    if (!M) return;
    if (segEvN === M.events.length && segMode === mode) return;
    segEvN = M.events.length; segMode = mode;
    if (mode === 'full') { segs = [{ a: 0, b: 1e9 }]; return; }
    const raw = [{ a: 0, b: 4 }];
    for (const e of M.events) {
      const take = mode === 'key' ? e.key || e.type === 'sub' || e.type === 'tactic' : e.ext;
      if (!take) continue;
      const pre = mode === 'key' ? (e.type === 'sub' || e.type === 'tactic' ? 1 : 13) : 8;
      raw.push({ a: Math.max(0, e.t - pre), b: e.t + 4.5 });
    }
    raw.sort((x, y) => x.a - y.a);
    segs = [];
    for (const s of raw) {
      const last = segs[segs.length - 1];
      if (last && s.a <= last.b + 2) last.b = Math.max(last.b, s.b);
      else segs.push({ ...s });
    }
  }
  // 返回当前所在片段；若不在片段内，则跳到下一个片段（必要时让引擎继续往后模拟）
  function snapToSeg(announce) {
    buildSegs();
    for (let guard = 0; guard < 4; guard++) {
      const cur = segs.find((s) => playT >= s.a && playT <= s.b);
      if (cur) { if (!M.ended && M.t < cur.b + 0.5) M.runUntil(cur.b + 0.5); return true; }
      const next = segs.find((s) => s.a > playT);
      if (next) {
        if (!M.ended && M.t < next.b + 0.5) M.runUntil(next.b + 0.5);
        playT = next.a; if (announce) showSkip(next.a); return true;
      }
      if (M.ended) { playT = endT(); return false; }
      M.runUntil(M.t + 240); // 快进寻找下一个精彩片段
      buildSegs();
    }
    if (announce) showSkip(M.t, true);
    playT = Math.min(playT, M.frames.length / M.hz - 0.01);
    return true;
  }

  // ---------- 主循环 ----------
  let lastTs = 0;
  function loop(ts) {
    const dt = Math.min(0.1, (ts - lastTs) / 1000 || 0);
    lastTs = ts;
    if (savedMatch) {
      if (playing) {
        playT = Math.min(playT + dt * speed, M.duration);
        if (playT === M.duration) playing = false;
      }
      render(); sceneHud();
    } else if (M) {
      if (playing) {
        playT += dt * speed;
        if (mode === 'full') {
          if (!M.ended) M.runUntil(playT + 4);
          if (M.ended && playT >= endT()) { playT = endT(); playing = false; refreshButtons(); }
        } else {
          const inSeg = segs.find((s) => playT >= s.a && playT <= s.b);
          if (!inSeg || (!M.ended && M.t < playT + 1)) {
            if (!snapToSeg(true)) { playing = false; refreshButtons(); }
          }
        }
      }
      playT = Math.min(playT, Math.max(0, M.frames.length / M.hz - 0.01));
      if (playing && M.ended && playT >= endT() - 0.05) { playT = endT(); playing = false; refreshButtons(); }
      render(); hud();
    }
    requestAnimationFrame(loop);
  }
  function showSkip(t, ff) {
    const i = Math.min(M.clocks.length - 1, Math.floor(t * M.hz));
    $('skip').textContent = (ff ? '⏩ 快进中 ' : '⏩ 跳到 ') + fmtClock(M.clocks[i], t);
    $('skip').style.opacity = 1;
    clearTimeout(skipTimer); skipTimer = setTimeout(() => ($('skip').style.opacity = 0), 1100);
  }
  function htT() { const e = M.events.find((x) => x.type === 'ht'); return e ? e.t : 1e9; }
  function fmtClock(c, t) {
    const firstHalf = t < htT();
    if (firstHalf && c > 2700) return '45+' + Math.ceil((c - 2700) / 60) + "'";
    if (!firstHalf && c > 5400) return '90+' + Math.ceil((c - 5400) / 60) + "'";
    return Math.floor(c / 60) + 1 + "'";
  }

  // ---------- 绘制 ----------
  const canvas = $('pitch'), ctx = canvas.getContext('2d');
  let pitchCache = null, geo = null, geoWx = '';
  function layout() {
    const r = $('pitchWrap').getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
    const m = 4, TW = 105 + m * 2, TH = 68 + m * 2;
    const sc = Math.min(canvas.width / TW, canvas.height / TH);
    geo = { sc, ox: (canvas.width - TW * sc) / 2 + m * sc, oy: (canvas.height - TH * sc) / 2 + m * sc, dpr };
    if (savedMatch) {
      // Keep the goal, the passer and the run into the box in the same shot.
      const scale = Math.min(canvas.width / M.view.width, canvas.height / M.view.height);
      const visibleWidth = canvas.width / scale;
      const left = M.attack === 0 ? Math.max(-4, 112 - visibleWidth) : -7;
      geo = { sc:scale, ox:-left * scale, oy:(canvas.height-M.view.height*scale)/2-M.view.top*scale, dpr };
    }
    pitchCache = document.createElement('canvas');
    pitchCache.width = canvas.width; pitchCache.height = canvas.height;
    geoWx = M ? M.weather : '';
    drawPitch(pitchCache.getContext('2d'), geoWx);
  }
  const X = (x) => geo.ox + x * geo.sc, Y = (y) => geo.oy + y * geo.sc;
  function drawPitch(g, wx) {
    const { sc } = geo;
    const dark = wx === 'heavyrain' ? 0.82 : wx === 'rain' ? 0.9 : 1;
    const shade = (hex) => { const n = parseInt(hex.slice(1), 16); const f = (v) => Math.round(v * dark); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };
    g.fillStyle = shade('#1f5f2a'); g.fillRect(0, 0, pitchCache.width, pitchCache.height);
    for (let i = 0; i < 14; i++) {
      g.fillStyle = shade(i % 2 ? '#2a7a35' : '#2f8539');
      g.fillRect(X((105 / 14) * i), Y(-0.2), (105 / 14) * sc + 1, 68.4 * sc);
    }
    if (wx === 'snow') { g.fillStyle = 'rgba(255,255,255,.22)'; g.fillRect(0, 0, pitchCache.width, pitchCache.height); }
    g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = Math.max(1.2, sc * 0.14);
    const rect = (x, y, w, h) => g.strokeRect(X(x), Y(y), w * sc, h * sc);
    rect(0, 0, 105, 68);
    g.beginPath(); g.moveTo(X(52.5), Y(0)); g.lineTo(X(52.5), Y(68)); g.stroke();
    g.beginPath(); g.arc(X(52.5), Y(34), 9.15 * sc, 0, Math.PI * 2); g.stroke();
    const dot = (x, y) => { g.beginPath(); g.arc(X(x), Y(y), Math.max(1.5, sc * 0.25), 0, Math.PI * 2); g.fillStyle = 'rgba(255,255,255,.9)'; g.fill(); };
    dot(52.5, 34);
    for (const side of [0, 1]) {
      const x0 = side ? 105 - 16.5 : 0, x1 = side ? 105 - 5.5 : 0;
      rect(x0, 34 - 20.16, 16.5, 40.32);
      rect(x1, 34 - 9.16, 5.5, 18.32);
      const px = side ? 105 - 11 : 11;
      dot(px, 34);
      g.beginPath();
      const a = Math.acos(5.5 / 9.15);
      if (side) g.arc(X(px), Y(34), 9.15 * sc, Math.PI - a, Math.PI + a); else g.arc(X(px), Y(34), 9.15 * sc, -a, a);
      g.stroke();
      g.fillStyle = 'rgba(255,255,255,.18)';
      const gx = side ? 105 : -2;
      g.fillRect(X(gx), Y(34 - 3.66), 2 * sc, 7.32 * sc);
      g.strokeRect(X(gx), Y(34 - 3.66), 2 * sc, 7.32 * sc);
    }
    for (const [cx, cy, a0] of [[0, 0, 0], [105, 0, Math.PI / 2], [105, 68, Math.PI], [0, 68, -Math.PI / 2]]) {
      g.beginPath(); g.arc(X(cx), Y(cy), sc, a0, a0 + Math.PI / 2); g.stroke();
    }
  }

  // 天气粒子
  const particles = Array.from({ length: 160 }, (_, i) => ({ x: Math.random(), y: Math.random(), s: 0.5 + Math.random() * 0.8, k: i }));
  function drawWeather(now) {
    const wx = M.weather;
    if (wx === 'sunny' || wx === 'cloudy') return;
    const w = canvas.width, h = canvas.height, t = now / 1000;
    ctx.save();
    if (wx === 'rain' || wx === 'heavyrain') {
      const n = wx === 'rain' ? 70 : 160;
      ctx.strokeStyle = wx === 'rain' ? 'rgba(200,220,255,.35)' : 'rgba(200,220,255,.45)';
      ctx.lineWidth = geo.dpr;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const p = particles[i];
        const x = ((p.x + t * 0.08 * p.s) % 1) * w, y = ((p.y + t * 1.1 * p.s) % 1) * h;
        ctx.moveTo(x, y); ctx.lineTo(x - 3 * geo.dpr, y + 14 * geo.dpr);
      }
      ctx.stroke();
    } else if (wx === 'snow') {
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      for (let i = 0; i < 120; i++) {
        const p = particles[i];
        const x = ((p.x + Math.sin(t * 0.8 + p.k) * 0.01 + t * 0.02) % 1) * w, y = ((p.y + t * 0.12 * p.s) % 1) * h;
        ctx.beginPath(); ctx.arc(x, y, (1.2 + p.s * 1.5) * geo.dpr, 0, Math.PI * 2); ctx.fill();
      }
    } else if (wx === 'wind') {
      ctx.strokeStyle = 'rgba(255,255,255,.16)'; ctx.lineWidth = 1.2 * geo.dpr;
      ctx.beginPath();
      for (let i = 0; i < 26; i++) {
        const p = particles[i];
        const x = ((p.x + t * 0.35 * p.s) % 1) * w, y = p.y * h;
        ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 20 * geo.dpr, y - 4 * geo.dpr, x + 44 * geo.dpr, y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawTrail(fi, key, colour, seconds, dashed) {
    const start = Math.max(0, fi - Math.round(seconds * M.hz));
    ctx.save(); ctx.strokeStyle = colour; ctx.lineWidth = geo.dpr * 1.6;
    if (dashed) ctx.setLineDash([3 * geo.dpr, 3 * geo.dpr]);
    ctx.beginPath();
    let last = null;
    for (let i = start; i <= fi; i++) {
      const f = M.frames[i], x = f[key], y = f[key + 1];
      if (!Number.isFinite(x) || !Number.isFinite(y)) { last = null; continue; }
      if (last && Math.hypot(x - last[0], y - last[1]) < 8) ctx.lineTo(X(x), Y(y));
      else ctx.moveTo(X(x), Y(y));
      last = [x, y];
    }
    ctx.stroke(); ctx.restore();
  }
  function render() {
    if (!geo || geoWx !== M.weather) layout();
    ctx.drawImage(pitchCache, 0, 0);
    const fps = M.hz;
    const maxI = M.frames.length - 1;
    const fi = Math.min(maxI, playT * fps);
    const i0 = Math.max(0, Math.floor(fi)), i1 = Math.min(maxI, i0 + 1), k = fi - i0;
    const A = M.frames[i0], B = M.frames[i1];
    if (!A) return;
    const lp = (j) => {
      const a = A[j], b = B[j];
      if (Number.isNaN(a) || Number.isNaN(b)) return a;
      return Math.abs(b - a) > 8 ? a : a + (b - a) * k;
    };
    const sc = geo.sc;
    const bx = X(lp(0)), by = Y(lp(1));
    const {radius, shadowOffset} = window.CM_MOTION.ballSprite(lp(2), sc, geo.dpr);
    if (showTrail) {
      for (let i = 0; i < 22; i++) drawTrail(i0, 3 + i * 2, i < 11 ? 'rgba(255,145,125,.62)' : 'rgba(120,200,255,.68)', 2.4, false);
      drawTrail(i0, 0, '#ffea92', 2, true);
    }
    if (shadowOffset > 0) {
      ctx.beginPath(); ctx.arc(bx + shadowOffset, by + shadowOffset, radius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(32,32,32,0.5)'; ctx.fill();
    }
    const owner = M.owners[i0];
    const focus = savedMatch ? lastEvent().actor : -1;
    const ids = M.ridsAt(i0);
    const R = Math.max(7 * geo.dpr, 1.35 * sc);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const pos = [];
    for (let i = 0; i < 22; i++) {
      const x = lp(3 + i * 2), y = lp(4 + i * 2);
      pos.push([x, y]);
      if (Number.isNaN(x)) continue;
      const tm = i < 11 ? 0 : 1, t = teams[tm];
      const isGK = i % 11 === 0;
      ctx.beginPath(); ctx.arc(X(x) + R * 0.15, Y(y) + R * 0.2, R, 0, Math.PI * 2); ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fill();
      ctx.beginPath(); ctx.arc(X(x), Y(y), R, 0, Math.PI * 2);
      ctx.fillStyle = isGK ? t.gkColor : t.color; ctx.fill();
      ctx.lineWidth = Math.max(1, R * 0.16); ctx.strokeStyle = owner === i ? '#f4c430' : 'rgba(255,255,255,.9)'; ctx.stroke();
      ctx.fillStyle = isGK && tm === 1 ? '#111' : '#fff';
      ctx.font = `700 ${Math.round(R * 1.05)}px system-ui, sans-serif`;
      ctx.fillText(String(M.numOf(ids[i])), X(x), Y(y) + R * 0.05);
    }
    const labelFor = (i) => {
      const [x, y] = pos[i]; if (Number.isNaN(x)) return;
      const name = M.nameOf(ids[i]);
      ctx.font = `600 ${Math.round(R * 0.95)}px "PingFang SC", "Microsoft YaHei", sans-serif`;
      const w = ctx.measureText(name).width + R * 0.8, h = R * 1.4;
      const lx = Math.max(w / 2, Math.min(canvas.width - w / 2, X(x)));
      const ly = Math.max(h / 2, Y(y) - R * 2.1);
      ctx.fillStyle = 'rgba(0,0,0,.65)'; roundRect(lx - w / 2, ly - h / 2, w, h, h / 2); ctx.fill();
      ctx.fillStyle = owner === i ? '#f4c430' : '#fff';
      ctx.fillText(name, lx, ly + 1);
    };
    if (focus >= 0 && focus !== owner) {
      const [x, y] = pos[focus];
      ctx.beginPath(); ctx.arc(X(x), Y(y), R * 1.35, 0, 2 * Math.PI);
      ctx.strokeStyle = '#ffe184'; ctx.lineWidth = geo.dpr * 1.5; ctx.stroke();
      labelFor(focus);
    }
    if (owner >= 0) labelFor(owner);
    if (hoverId >= 0 && hoverId !== owner) labelFor(hoverId);

    // Keep the contrast rim inside the recovered sprite diameter.
    ctx.beginPath(); ctx.arc(bx, by, radius, 0, Math.PI * 2); ctx.fillStyle = '#222'; ctx.fill();
    ctx.beginPath(); ctx.arc(bx, by, radius - Math.max(geo.dpr * 0.6, radius * 0.11), 0, Math.PI * 2);
    ctx.fillStyle = '#fff'; ctx.fill();

    drawWeather(performance.now());

    const g = lastEvent((e) => e.type === 'goal');
    if (!savedMatch && g && playT - g.t < 3.2) {
      ctx.globalAlpha = Math.min(1, (3.2 - (playT - g.t)) / 0.6);
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      ctx.fillRect(0, canvas.height / 2 - sc * 6, canvas.width, sc * 12);
      ctx.fillStyle = '#f4c430';
      ctx.font = `900 ${Math.round(sc * 7)}px "PingFang SC", "Microsoft YaHei", sans-serif`;
      ctx.fillText('球进了！', canvas.width / 2, canvas.height / 2 - sc * 1.2);
      ctx.fillStyle = '#fff';
      ctx.font = `700 ${Math.round(sc * 3)}px "PingFang SC", "Microsoft YaHei", sans-serif`;
      ctx.fillText(`${M.nameOf(g.pid)}  ·  ${home.name} ${g.score[0]}-${g.score[1]} ${away.name}`, canvas.width / 2, canvas.height / 2 + sc * 4);
      ctx.globalAlpha = 1;
    }
  }
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function lastEvent(pred) {
    let found = null;
    for (const e of M.events) { if (e.t > playT) break; if (!pred || pred(e)) found = e; }
    return found;
  }
  canvas.addEventListener('mousemove', (ev) => {
    if (!M || !geo) return;
    const r = canvas.getBoundingClientRect();
    const mx = ((ev.clientX - r.left) * geo.dpr - geo.ox) / geo.sc, my = ((ev.clientY - r.top) * geo.dpr - geo.oy) / geo.sc;
    const f = M.frames[Math.min(M.frames.length - 1, Math.floor(playT * M.hz))];
    let best = -1, bd = 2.2;
    for (let i = 0; i < 22; i++) { const d = Math.hypot(f[3 + i * 2] - mx, f[4 + i * 2] - my); if (d < bd) { bd = d; best = i; } }
    hoverId = best;
  });
  canvas.addEventListener('mouseleave', () => (hoverId = -1));
  window.addEventListener('resize', () => { geo = null; });

  // ---------- 信息面板 ----------
  function hud() {
    const fi = Math.min(M.clocks.length - 1, Math.floor(playT * M.hz));
    const last = lastEvent((e) => e.type !== 'weather');
    const sc = last ? last.score : [0, 0];
    $('goals').textContent = `${sc[0]} - ${sc[1]}`;
    $('clock').textContent = M.ended && playT >= endT() - 0.05 ? '完场' : fmtClock(M.clocks[fi], playT);
    if (last) {
      $('cMin').textContent = fmtClock(last.clock, last.t);
      $('cTxt').textContent = last.text;
      $('cTxt').className = 'txt' + (last.type === 'goal' ? ' goal' : '');
    }
    $('seekFill').style.width = Math.min(100, (playT / endT()) * 100) + '%';
    refreshButtons();
    let nEv = 0; for (const e of M.events) { if (e.t > playT) break; nEv++; }
    drawSeek(nEv);
    const key = tab + ':' + nEv + ':' + Math.floor(playT / (tab === 'stats' ? 2 : 6)) + ':' + M.ended + ':' + myTeam;
    if (key !== lastPaneKey) { lastPaneKey = key; renderPane(fi); }
  }
  function possAt(fi) {
    if (possCum.length > M.owners.length) possCum.length = M.owners.length;
    let c0 = possCum.length ? possCum[possCum.length - 1][0] : 0, c1 = possCum.length ? possCum[possCum.length - 1][1] : 0;
    for (let i = possCum.length; i <= fi && i < M.owners.length; i++) {
      const o = M.owners[i]; if (o >= 0) { if (o < 11) c0++; else c1++; }
      possCum.push([c0, c1]);
    }
    const c = possCum[Math.min(fi, possCum.length - 1)] || [1, 1];
    const p0 = c[0] + c[1] ? Math.round((c[0] / (c[0] + c[1])) * 100) : 50;
    return [p0, 100 - p0];
  }
  function liveStats(fi) {
    const s = [0, 1].map(() => ({ sh: 0, sot: 0, cor: 0, fo: 0, yc: 0, rc: 0, off: 0, cr: 0 }));
    for (const e of M.events) {
      if (e.t > playT) break;
      if (e.team < 0) continue;
      const t = e.team, o = 1 - t;
      if (e.type === 'shot' || (e.type === 'pen' && e.text.includes('主罚'))) s[t].sh++;
      if (e.type === 'goal') s[t].sot++;
      if (e.type === 'save' && e.onTarget !== false) s[o].sot++;
      if (e.type === 'corner') s[t].cor++;
      if (e.type === 'foul') s[t].fo++;
      if (e.type === 'yellow') s[t].yc++;
      if (e.type === 'red') s[t].rc++;
      if (e.type === 'offside') s[t].off++;
      if (e.type === 'cross') s[t].cr++;
    }
    return { s, poss: possAt(fi) };
  }
  const condColor = (c) => (c > 0.85 ? '#3ccf6e' : c > 0.72 ? '#f4c430' : '#ff5a5a');

  function renderPane(fi) {
    const pane = $('pane');
    if (tab === 'stats') {
      const { s, poss } = liveStats(fi);
      const rows = [['控球率 %', poss[0], poss[1]], ['射门', s[0].sh, s[1].sh], ['射正', s[0].sot, s[1].sot], ['传中', s[0].cr, s[1].cr], ['角球', s[0].cor, s[1].cor], ['犯规', s[0].fo, s[1].fo], ['越位', s[0].off, s[1].off], ['黄牌', s[0].yc, s[1].yc], ['红牌', s[0].rc, s[1].rc]];
      pane.innerHTML = `<table class="stats"><tr><td><span class="chip" style="display:inline-block;background:${home.color}"></span></td><td></td><td><span class="chip" style="display:inline-block;background:${away.color}"></span></td></tr>` +
        rows.map(([n, a, b]) => { const tot = a + b || 1; return `<tr><td>${a}</td><td>${n}<div class="bar"><div style="width:${(a / tot) * 100}%;background:${home.color}"></div><div style="width:${(b / tot) * 100}%;background:${away.color}"></div></div></td><td>${b}</td></tr>`; }).join('') +
        '</table>' +
        `<div class="note">运动数据 · ${ENGINE.retailMotion ? '4.1.0 原版查找表' : '三角函数近似'} · ${home.source ? '原版阵容' : '演示阵容'}。跑位决策沿用原型；射门在飞行中判定。打开轨迹可查看球的虚线和球员的跑动线。</div>`;
    } else if (tab === 'log') {
      const evs = M.events.filter((e) => e.t <= playT).reverse();
      pane.innerHTML = '<div class="log">' + evs.map((e) => {
        const cls = e.type === 'goal' ? 'goal' : e.type === 'yellow' ? 'card' : e.type === 'red' ? 'red' : '';
        const dotc = e.team >= 0 ? teams[e.team].color : 'transparent';
        return `<div><span class="m">${fmtClock(e.clock, e.t)}</span><span class="chip" style="width:8px;height:8px;border-width:1px;margin-top:6px;background:${dotc}"></span><span class="${cls}">${e.text}</span></div>`;
      }).join('') + '</div>';
    } else if (tab === 'lineups') {
      const done = M.ended && playT >= endT() - 0.05;
      const goals = {}, cards = {}, subbed = {};
      for (const e of M.events) {
        if (e.t > playT) break;
        if (e.type === 'goal') goals[e.pid] = (goals[e.pid] || 0) + 1;
        if (e.type === 'yellow') cards[e.pid] = '🟨';
        if (e.type === 'red') cards[e.pid] = '🟥';
      }
      const col = (t) => {
        const info = M.teamInfo(t);
        const rows = info.roster.filter((r) => r.played || !done).map((r) => {
          const rc = r.rating >= 7.5 ? 'var(--good)' : r.rating < 6 ? 'var(--bad)' : 'var(--text)';
          const status = r.sentOff ? '<span class="muted">罚下</span>' : r.subOff ? '<span class="muted">换下</span>' : r.onPitch ? ROLE[r.role] : '<span class="muted">替补</span>';
          return `<tr><td class="n">${r.num}</td><td>${r.name} ${'⚽'.repeat(goals[r.gid] || 0)}${cards[r.gid] || ''}<br>${status}</td>` +
            `<td style="width:46px"><div class="cond" title="体力 ${Math.round(r.cond * 100)}%"><i style="width:${r.cond * 100}%;background:${condColor(r.cond)}"></i></div></td>` +
            `<td class="r" style="color:${done && r.rating ? rc : 'var(--muted)'}">${done && r.rating ? r.rating.toFixed(1) : ''}</td></tr>`;
        }).join('');
        return `<div><h4><span class="chip" style="background:${teams[t].color}"></span>${teams[t].name}<span class="muted" style="font-weight:400">${info.tactics.formation}</span></h4><table>${rows}</table></div>`;
      };
      pane.innerHTML = `<div class="lineups">${col(0)}${col(1)}</div><div class="note">彩色条是体力。评分在全场结束后显示。</div>`;
    } else {
      renderTactics(pane);
    }
  }

  function renderTactics(pane) {
    if (myTeam < 0) { pane.innerHTML = '<div class="note" style="font-size:13px">现在是观战模式，双方都由电脑执教。在下方“执教”里选一支球队，就可以在这里调整战术和换人。</div>'; return; }
    if (M.ended && playT >= endT() - 0.05) { pane.innerHTML = '<div class="note" style="font-size:13px">比赛已经结束。</div>'; return; }
    const info = M.teamInfo(myTeam);
    const tac = info.tactics;
    const seg = (name, key, opts) => `<h5>${name}</h5><div class="group">${opts.map(([v, l]) => `<button data-k="${key}" data-v="${v}" class="${String(tac[key]) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    const on = info.roster.filter((r) => r.onPitch);
    const bench = info.roster.filter((r) => !r.played);
    const plRow = (r, name, sel, dis) => `<label class="${dis ? 'dis' : ''}"><input type="radio" name="${name}" value="${r.gid}" ${sel ? 'checked' : ''} ${dis ? 'disabled' : ''}><span class="muted">${r.num}</span><span>${r.name} <span class="muted">${r.onPitch ? ROLE[r.role] : NAT[r.nat]}</span></span><div class="cond"><i style="width:${r.cond * 100}%;background:${condColor(r.cond)}"></i></div><span class="muted" style="text-align:right">${Math.round(r.cond * 100)}%</span></label>`;
    pane.innerHTML = `<div class="tac">
      <div class="muted" style="font-size:12px">${teams[myTeam].name} · 改动从当前时刻（${fmtClock(M.clocks[Math.min(M.clocks.length - 1, Math.floor(playT * M.hz))], playT)}）起生效</div>
      <h5>阵型</h5><select id="fSel">${ENGINE.FORMATIONS.map((f) => `<option ${f === tac.formation ? 'selected' : ''}>${f}</option>`).join('')}</select>
      ${seg('比赛心态', 'mentality', [[-1, '防守'], [0, '均衡'], [1, '进攻']])}
      ${seg('传球方式', 'passing', [['short', '短传'], ['mixed', '混合'], ['long', '长传']])}
      ${seg('逼抢', 'press', [['low', '收缩'], ['normal', '正常'], ['high', '高位']])}
      ${seg('直塞', 'through', [[false, '少'], [true, '多']])}
      ${seg('远射', 'longshots', [['less', '少'], ['normal', '正常'], ['more', '多']])}
      <h5>换人（剩余 ${info.subsLeft} 次）· 选择换下</h5>
      <div class="plist">${on.filter((r) => r.role !== 'GK').map((r) => plRow(r, 'out', selOut === r.gid, false)).join('')}</div>
      <h5>选择换上</h5>
      <div class="plist">${bench.length ? bench.map((r) => plRow(r, 'in', selIn === r.gid, false)).join('') : '<span class="muted">没有可用的替补</span>'}</div>
      <button class="primary" id="doSub" ${info.subsLeft > 0 && selOut >= 0 && selIn >= 0 ? '' : 'disabled'}>确认换人</button>
    </div>`;
    pane.querySelectorAll('button[data-k]').forEach((b) => (b.onclick = () => {
      const k = b.dataset.k; let v = b.dataset.v;
      if (k === 'mentality') v = +v; if (k === 'through') v = v === 'true';
      applyChange(() => M.setTactics(myTeam, { [k]: v }), '战术已调整');
    }));
    $('fSel').onchange = (e) => applyChange(() => M.setTactics(myTeam, { formation: e.target.value }), '阵型已调整为 ' + e.target.value);
    pane.querySelectorAll('input[type=radio]').forEach(input => {
      input.onchange = () => {
        if (input.name === 'out') selOut = +input.value; else selIn = +input.value;
        $('doSub').disabled = info.subsLeft < 1 || selOut < 0 || selIn < 0;
      };
    });
    $('doSub').onclick = () => {
      applyChange(() => M.substitute(myTeam, selOut, selIn), '换人完成');
      selOut = selIn = -1;
    };
  }
  function applyChange(fn, msg) {
    if (!M || (M.ended && playT >= endT() - 0.05)) return;
    if (M.t > playT + 0.05) M.rewindTo(Math.max(0.1, playT)); // 引擎已经模拟到前面了：先回退到当前播放时刻
    const r = fn();
    playT = M.t;
    if (r && r !== 'ok') { toast('无法换人：' + (r === 'no-subs' ? '换人名额已用完' : '球员不可用')); return; }
    clipSearch++; clip = null; $('repeatClip').disabled = true;
    segEvN = -1; possCum.length = Math.min(possCum.length, M.owners.length);
    lastPaneKey = '';
    hud();
    toast(msg + '，从 ' + fmtClock(M.clocks[M.clocks.length - 1], playT) + ' 起生效');
  }

  let seekKey = '';
  function drawSeek(nEv) {
    const key = nEv + ':' + mode + ':' + M.ended + ':' + Math.floor(playT / 10);
    if (key === seekKey) return;
    seekKey = key;
    const sk = $('seek');
    [...sk.querySelectorAll('.mark,.seg,.ht')].forEach((n) => n.remove());
    const E = endT();
    if (mode !== 'full') for (const s of segs) {
      if (s.a > playT) break;
      const d = document.createElement('div'); d.className = 'seg';
      d.style.left = (s.a / E) * 100 + '%'; d.style.width = Math.max(0.2, ((Math.min(s.b, playT) - s.a) / E) * 100) + '%';
      sk.appendChild(d);
    }
    const ht = htT();
    if (ht <= playT) { const h = document.createElement('div'); h.className = 'ht'; h.style.left = (ht / E) * 100 + '%'; sk.appendChild(h); }
    for (const e of M.events) {
      if (e.t > playT) break;
      if (e.type !== 'goal' && e.type !== 'red') continue;
      const d = document.createElement('div'); d.className = 'mark';
      d.style.left = `calc(${(e.t / E) * 100}% - 1px)`;
      d.style.background = e.type === 'red' ? '#ff5a5a' : teams[e.team].color;
      d.style.boxShadow = '0 0 0 1px #fff';
      sk.appendChild(d);
    }
  }

  window.__cm = { get M() { return M; }, seek(t) { if (savedMatch) seekScene(t); else { M.runUntil(t + 5); playT = t; } }, get playT() { return playT; } }; // 调试用
  refreshButtons();
  run();
  requestAnimationFrame(loop);
})();
