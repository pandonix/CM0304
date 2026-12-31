// W2C: the game page (src/game.html): the player's club between matches - the
// line-up, the check of the next match, the clock - and his match on the
// match screen (src/ui/play.js). The game runs in a worker (game-worker.js);
// this file only shows what it answers and sends what is clicked.
(function (root) {
  'use strict';
  const LINES = [[0x1, '门将'], [0x2, '清道夫'], [0x4, '后卫'], [0x8, '后腰'], [0x10, '中场'], [0x20, '前腰'], [0x40, '前锋']];
  const SIDES = [[0x80, '左', 10], [0x100, '中左', 30], [0x200, '中', 50], [0x400, '中右', 70], [0x800, '右', 90]]   // (a bit, its name, how far across the pitch in %);
  const ABILITY = [['GK', '门将'], ['SW', '清道夫'], ['D', '后卫'], ['WB', '翼卫'], ['DM', '后腰'], ['M', '中场'], ['AM', '前腰'], ['ST', '前锋']];
  const OUT = { international: '国家队征召', loaned: '外租', ineligible: '无资格', banned: '停赛', injured: '受伤', noPermit: '无劳工证',
    otherMatch: '有其他比赛', opposition: '不能对阵原东家', cupTied: '杯赛限制', absent: '缺席' };
  const STOPPED = { matchDay: '今天有比赛，请确认阵容。', match: '比赛已经准备好。', game: '游戏自己停了下来，点“继续”接着走。', asked: '已暂停。', noMatch: '这一天过去了，比赛没有进行。' };
  const GOOD = 15;

  const el = (tag, cls, parent, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  };
  // the day of the year (from 0, as the game counts) in words
  function dateText(d) {
    const x = new Date(Date.UTC(d.year, 0, 1 + d.day)), q = Math.floor(d.period * 15);
    return `${x.getUTCFullYear()} 年 ${x.getUTCMonth() + 1} 月 ${x.getUTCDate()} 日 星期${'日一二三四五六'[x.getUTCDay()]} ${String(Math.floor(q / 60) % 24).padStart(2, '0')}:${String(q % 60).padStart(2, '0')}`;
  }
  const placeName = w => { const l = LINES.find(x => w & x[0]), s = SIDES.find(x => w & x[0]); return !l ? '?' : l[0] === 1 || !s ? l[1] : (s[0] === 0x200 && l[1][0] === '中' ? '' : s[1]) + l[1]; };
  function goodAt(a) {
    const side = [['L', '左'], ['C', '中'], ['R', '右']].filter(([k]) => a[k] >= GOOD).map(x => x[1]).join('');
    const line = ABILITY.filter(([k]) => a[k] >= GOOD).map(x => x[1]).join('/');
    return line + (side && a.GK < GOOD ? `（${side}）` : '');
  }

  function channel(worker, onProgress) {
    let n = 0;
    const wait = new Map();
    worker.onmessage = ev => {
      const r = ev.data;
      if (r.progress) return onProgress(r.progress);
      const k = wait.get(r.id);
      wait.delete(r.id);
      if (r.ok) k[0](r.value); else k[1](Object.assign(new Error(r.error), { at: r.at, inGame: r.stack }));
      return undefined;
    };
    worker.onerror = ev => { for (const k of wait.values()) k[1](new Error(ev.message || '后台线程出错')); wait.clear(); };
    return (type, more, move) => new Promise((ok, no) => { wait.set(++n, [ok, no]); worker.postMessage(Object.assign({ id: n, type }, more), move || []); });
  }

  // env: { worker, start (what init takes), data, play, params }
  function run(app, env) {
    const api = { info: null, match: null, busy: '', error: null, changes: null, finished: null, news: null, reading: null, tables: null };
    const ask = channel(env.worker, p => { api.progress = p; if (clock) clock.textContent = dateText(p.date); });
    let clock = null, picked = null, note = '';

    async function work(text, f) {
      if (api.busy) return;
      api.busy = text;
      draw();
      try { await f(); api.error = null; } catch (e) { api.error = e; console.error(e, e.inGame || ''); }
      api.busy = '';
      if (!api.match) draw();
    }
    const change = (type, more) => work('调整阵容…', async () => { api.info = await ask(type, more); picked = null; });
    const go = () => work('推进中…', async () => { api.news = api.tables = null; api.info = await ask('advance'); note = STOPPED[api.info.stopped] || ''; });
    const kickOff = () => work('正在准备比赛…', async () => {
      const F = api.info.fixture, r = await ask('kickOff');
      api.news = api.tables = null;
      if (!r.doc) { api.info = r; note = STOPPED[r.stopped]; return; }
      if (F) api.clubs = F.clubs.map(c => c.name.short || c.name.name);
      app.textContent = '';
      api.changes = null;
      api.match = root.CMPlay.run(app, { data: env.data, play: env.play, params: env.params, match: { world: r.doc, side: r.side, onBack: leave } });
      const back = el('button', 'cg-back', document.body, '回俱乐部');
      back.type = 'button';
      back.onclick = () => { const D = api.match && api.match.driver; if (D && D.state.running) D.pause(); if (api.match && api.match.screen) api.match.leave(); };
      api.back = back;
    });
    function leave(r) {
      if (!r.finished && !root.confirm('比赛还没结束。现在离开的话，余下的时间会按目前的安排踢完。要离开吗？')) return;
      const D = api.match.driver;
      api.back.remove();
      api.match = null;
      api.changes = r.changes;
      app.textContent = '';
      work('正在记录比赛结果…', async () => {
        // left early: the page's engine plays the rest without its being
        // shown, for the score (none, when it makes no more of it for 10 s)
        if (D.commands.held) await D.commands.release();
        for (let n = -1, still = 0; !D.engine.ended && still < 200;) {
          const k = D.recording.frames.length;
          still = k === n ? still + 1 : 0; n = k;
          D.commands.prefetch(k + 4000);
          await new Promise(ok => setTimeout(ok, 50));
        }
        const end = D.engine.ended ? D.recording.result : null;
        r.close();
        api.info = api.finished = await ask('finish', { changes: r.changes, score: end ? end.score : null, tick: end ? end.tick : 0 });
        note = `比赛结束${api.clubs && end ? `：${api.clubs[0]} ${end.score[0]} : ${end.score[1]} ${api.clubs[1]}` : ''}。可以继续推进日期。`; });
    }

    // his news opened or put away
    function news() {
      if (api.news) { api.news = null; draw(); return; }
      work('正在读收件箱…', async () => { api.news = (await ask('news', {})).news; api.tables = null; api.reading = null; note = ''; });
    }
    // the league tables
    function tables() {
      if (api.tables) { api.tables = null; draw(); return; }
      work('正在读积分榜…', async () => { api.tables = (await ask('tables', {})).tables; api.news = null; note = api.tables.length ? '' : '现在没有积分榜。'; });
    }

    // a click on a place or a man: the first is picked, the second changes with him
    function click(t) {
      if (api.busy) return;
      const L = api.info.lineup.players;
      if (!picked) { if (t.id == null) return; picked = t; draw(); return; }
      const a = picked;
      if (a.id === t.id && a.at === t.at) { picked = null; draw(); return; }
      if (t.id != null && a.id != null && L.includes(t.id) && L.includes(a.id)) change('swap', { a: a.id, b: t.id });
      else if (a.at != null && t.at == null) change('put', { player: t.id, at: a.at });
      else if (t.at != null) change('put', { player: a.id, at: t.at });
      else { picked = t; draw(); }
    }

    function draw() {
      const I = api.info;
      app.textContent = '';
      const page = el('div', 'cg-page' + (api.busy ? ' busy' : ''), app);
      const head = el('header', 'cg-head', page);
      el('h1', '', head, I && I.club ? I.club.name : 'CM0304');
      clock = el('div', 'cg-date', head, I ? dateText(I.date) : '');
      if (api.error) {
        const b = el('div', 'cg-error', page);
        b.setAttribute('role', 'alert');
        el('strong', '', b, '这一步没有走通：');
        el('span', '', b, api.error.message + (api.error.at ? `（${dateText(api.error.at)}）` : ''));
        el('p', '', b, '请把这行文字发给我。刷新页面可以从头再来。');
      }
      const bar = el('div', 'cg-bar', page);
      const status = el('div', 'cg-status', bar, api.busy || note);
      status.setAttribute('role', 'status');
      if (!I) return;
      const button = (id, text, f, main) => { const b = el('button', main ? 'main' : '', bar, text); b.id = id; b.type = 'button'; b.disabled = !!api.busy || !!(api.error && api.error.inGame); b.onclick = f; return b; };
      if (api.busy === '推进中…') { const b = button('cg-pause', '暂停', () => { env.worker.postMessage({ type: 'pause' }); b.disabled = true; }); b.disabled = false; }
      else if (I.fixture || I.match) button('cg-kick', '开始比赛', kickOff, true);
      else button('cg-go', '继续', go, true);
      if (I.told) button('cg-news', api.news ? '关闭收件箱' : `收件箱（${I.told}）`, news).setAttribute('aria-expanded', String(!!api.news));
      button('cg-tables', api.tables ? '关闭积分榜' : '积分榜', tables).setAttribute('aria-expanded', String(!!api.tables));
      if (api.tables) {
        const s = el('section', 'cg-tables', page);
        for (const t of api.tables) {
          const T = el('table', '', s);
          el('caption', '', T, t.competition + (t.group < 0 ? '' : ` 第 ${t.group + 1} 组`));
          const h = el('tr', '', el('thead', '', T));
          for (const x of ['', '球队', '赛', '胜', '平', '负', '进', '失', '积分']) el('th', '', h, x).scope = 'col';
          const b = el('tbody', '', T);
          t.rows.forEach((r, i) => {
            const line = el('tr', r.own ? 'own' : '', b);
            [i + 1, r.name.short || r.name.name, r.played, r.won, r.drawn, r.lost, r.goals, r.against, r.points].forEach(x => el('td', '', line, String(x)));
          });
        }
      }
      if (api.news) {
        const s = el('section', 'cg-inbox', page), list = el('div', 'cg-letters', s), one = el('article', 'cg-letter', s);
        const q = api.news.find(n => n.id === api.reading) || api.news[0];
        for (const n of api.news) {
          const b = el('button', n === q ? 'on' : '', list);
          b.type = 'button';
          b.setAttribute('aria-pressed', String(n === q));
          el('span', '', b, dateText(n.date).replace(/^.*? 年 /, '').replace(/ \S+$/, ''));
          el('strong', '', b, n.heading || '（这类消息还没有移植）');
          b.onclick = () => { api.reading = n.id; const at = list.scrollTop; draw(); const l = app.querySelector('.cg-letters'); if (l) { l.scrollTop = at; const on = l.querySelector('.on'); if (on) on.focus({ preventScroll: true }); } };
        }
        if (q) {
          el('h2', '', one, q.heading || '（没有标题）');
          el('p', '', one, q.missing ? `这类消息（种类 ${q.kind}）的文字还没有移植。` : q.text);
        }
      }

      if (I.fixture) {
        const F = I.fixture, f = el('section', 'cg-fixture', page);
        el('h2', '', f, '今天的比赛');
        el('p', 'cg-clubs', f, F.clubs.map(c => c.name.short || c.name.name).join('  对  '));
        el('p', '', f, F.competition);
        const line = [`首发 ${F.eleven} 人`, `替补 ${F.bench} 人`, F.goalkeeper ? '有门将' : '没有门将'].concat(Object.keys(F.out).map(k => `${OUT[k]} ${F.out[k]} 人`));
        el('p', F.eleven === 11 && F.goalkeeper ? 'cg-ok' : 'cg-warn', f, '阵容检查：' + line.join('，'));
      }
      if (I.coming && I.coming.length) {
        const s = el('section', 'cg-coming', page);
        el('h2', '', s, '接下来的比赛');
        for (const c of I.coming) {
          const li = el('div', '', s);
          el('span', '', li, dateText(c.date).replace(/^.*? 年 /, '').replace(/ \S+$/, ''));
          el('strong', '', li, c.clubs.map(k => k.name.short || k.name.name).join(' 对 '));
          el('small', '', li, c.competition);
        }
      }
      if (I.results && I.results.length) {
        const s = el('section', 'cg-coming cg-results', page);
        el('h2', '', s, '踢过的比赛');
        for (const c of I.results) {
          const li = el('div', '', s), n = c.clubs.map(k => k.name.short || k.name.name);
          el('span', '', li, dateText(c.date).replace(/^.*? 年 /, '').replace(/ \S+$/, ''));
          el('strong', '', li, `${n[0]} ${c.score ? c.score.join(' : ') : '对'} ${n[1]}`);
          el('small', '', li, c.competition);
        }
      }
      if (!I.squad) return;
      const by = new Map(I.squad.map(p => [p.id, p])), L = I.lineup.players;
      const main = el('div', 'cg-main', page), pitch = el('section', 'cg-pitch', main);
      pitch.setAttribute('aria-label', '首发位置');
      const man = (parent, cls, at, id, label) => {
        const b = el('button', cls + (picked && picked.id === id && picked.at === at ? ' on' : '') + (id == null ? ' empty' : ''), parent);
        b.type = 'button'; b.disabled = !!api.busy; b.dataset.at = at == null ? '' : at; b.dataset.id = id == null ? '' : id;
        const p = by.get(id);
        el('span', 'cg-name', b, p ? p.surname || p.name : id == null ? '空' : '#' + id);
        el('span', 'cg-place', b, label);
        if (p) b.title = `${p.name}：${goodAt(p.ability)}`;
        b.onclick = () => click({ at, id });
        return b;
      };
      I.formation.forEach((w, i) => {
        const b = man(pitch, 'cg-dot', i, L[i], placeName(w) + (L[i] != null && L[i] === I.lineup.captain ? ' · 队长' : ''));
        const line = LINES.findIndex(x => w & x[0]), side = SIDES.find(x => w & x[0]);
        b.style.left = (side ? side[2] : 50) + '%';
        b.style.bottom = 2 + [0, 13, 24, 38, 50, 64, 80][Math.max(0, line)] + '%';
      });
      const side = el('div', 'cg-side', main);
      const bench = el('section', '', side);
      el('h2', '', bench, '替补');
      const places = el('div', 'cg-bench', bench);
      const rows = I.fixture ? Math.max(5, I.fixture.places) : 7;
      for (let i = 11; i < 11 + rows && i < L.length; i++) man(places, 'cg-seat', i, L[i], L[i] != null ? goodAt(by.get(L[i]) ? by.get(L[i]).ability : {}) : '替补席');
      const rest = el('section', '', side);
      el('h2', '', rest, '其余球员');
      const free = el('div', 'cg-bench', rest);
      for (const p of I.squad) if (!L.includes(p.id)) man(free, 'cg-seat', null, p.id, goodAt(p.ability));
      el('p', 'cg-hint', side, picked ? '再点一个位置或球员，两者互换。再点一次同一个人取消。' : '点一名球员，再点另一名球员或位置，就能换人。');
      if (picked && picked.at != null) {
        const b = el('button', '', side, '移出阵容');
        b.type = 'button'; b.id = 'cg-out'; b.onclick = () => change('drop', { player: picked.id });
      }
    }
    api.click = click;
    work('正在载入游戏…', async () => { api.info = await ask('init', env.start); note = api.info.fixture ? STOPPED.matchDay : ''; });
    return api;
  }

  const api = { run, dateText, placeName, goodAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMGamePage = api;
})(this);
