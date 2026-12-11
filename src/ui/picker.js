// Match picker (P3-UI2): the sample matches the JS engine can play in the
// page, from the index tools/match-oracle/js_worlds.js writes
// (copy/engine-worlds/index.js, window.CM_ENGINE_INDEX). Choosing a match
// opens the match screen on it (index.html ?engine=<name>).
//
// Drawn with the match screen's skin and building blocks: the background
// picture under the skin's shade, a title bar (panels/titlebar tinted with
// the skin's highlight colour 'hilc'), a titled box (CMPanels.titledBox)
// holding a table with the skin's heading bar (CMPanels.table), skin
// buttons. Desktop layout, sized to the window (at least 800 x 600).
// The list is a listbox: arrows, Home/End and PageUp/PageDown move the
// choice, Enter or a double click plays it.
(function (root) {
  'use strict';

  const SK = root.CMSkin, P = root.CMPanels, TX = root.CMText;
  const t = (k, v) => TX.t(k, v);
  const pt = v => Math.round(v * 4 / 3);

  function el(tag, cls, parent, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function at(e, r) {
    e.style.left = r.x + 'px'; e.style.top = r.y + 'px';
    e.style.width = Math.max(0, r.w) + 'px'; e.style.height = Math.max(0, r.h) + 'px';
    return e;
  }

  const ROWH = 20, PAD = 8, TITLE_H = 64, FOOT_H = 40, SCROLLBAR = 14;
  // # | save | date | home | score | away | half time | checked
  const LAYO = '34, 150, 90, -1, 64, -1, 64, 60';
  // P6-H1: an index of new matches (P6-N1, every row has newMatch) lists
  // what to expect instead of the outcome: # | competition | date | home |
  // away | weather | note. The score stays hidden until the match is played.
  // newMatch.competitionName and .title are the build's Chinese words
  // (src/build_pages.py); the description is the fallback.
  const NEW_LAYO = '34, 150, 90, -1, -1, 120, 210';
  const NEW_TEXT = { title: '新比赛', count: '用原版存档里的球队组成的新对阵 · JS 引擎实时比赛 · 共 {n} 场',
    box: '新比赛', comp: '赛事', weather: '天气', note: '看点', from: '球队来自' };

  function create(host, opts) {
    const data = opts.data;
    const S = data.settings || {};
    const list = (opts.index && opts.index.matches) || [];
    const selc = S.selc || [255, 255, 51], hilc = S.hilc || [64, 113, 167];
    const txcl = Array.isArray(S.txcl) ? S.txcl : [255, 255, 255];
    const dscl = S.dscl || [160, 160, 160];
    SK.setAssets(data.assets || {});
    if (TX.setOriginal) TX.setOriginal(data.lang || null);
    let chosen = Math.max(0, list.findIndex(m => m.name === opts.selected));
    const fresh = list.length > 0 && list.every(m => m.newMatch);
    const tt = (k, v) => (fresh && NEW_TEXT[k] ? NEW_TEXT[k].replace(/\{(\w+)\}/g, (_, n) => v[n]) : t('pick_' + k, v));
    let rows = [];

    host.classList.add('cm-host');
    const stage = el('div', 'cm-stage cm-picker', host);
    stage.setAttribute('role', 'application');
    stage.setAttribute('aria-label', tt('title', {}));

    function skinButton(parent, text, onClick, label) {
      const b = el('button', 'cm-btn', parent);
      b.type = 'button';
      SK.slice3(b, 'button/button');
      const s = el('span', 'lbl', b, text);
      s.style.fontSize = pt(S.cnsn || 9) + 'px';
      s.style.color = SK.rgbCss(txcl);
      const state = st => SK.slice3(b, 'button/button', st);
      b.addEventListener('pointerenter', () => !b.disabled && state('over'));
      b.addEventListener('pointerleave', () => state(b.disabled ? 'disabled' : null));
      b.addEventListener('pointerdown', () => !b.disabled && state('clicked'));
      b.addEventListener('pointerup', () => !b.disabled && state('over'));
      b.addEventListener('click', onClick);
      if (label) b.setAttribute('aria-label', label);
      return b;
    }

    const score = m => (m.score ? m.score[0] + ' - ' + m.score[1] : '-');
    const half = m => (m.halfTime ? '(' + m.halfTime[0] + ' - ' + m.halfTime[1] + ')' : '');
    // a team the save's records do not name (js_worlds.js teamNames)
    const clubName = c => (c && (c.name || c.short)) || t('pick_unknown');
    const describe = m => clubName(m.home) + ' ' + t('versus') + ' ' + clubName(m.away);
    // new matches: the competition, the weather words of the fixture box
    // (panels.js weatherText; newMatch.weather is MATCH_STATS +0x12b0: wind,
    // rain, temperature as a signed byte) and the note
    const nm = m => m.newMatch || {};
    const compOf = m => nm(m).competitionName || '';
    const weatherOf = m => {
      const w = nm(m).weather;
      if (!w || !P.weatherText) return '';
      return P.weatherText(t, { wind: w[0], rain: w[1], temperature: w[2] > 127 ? w[2] - 256 : w[2] });
    };
    const noteOf = m => nm(m).title || nm(m).description || '';

    function build() {
      // the match screen's web scaling (CMLayout.screenScale)
      const fit = root.CMLayout.screenScale(host.clientWidth || 1024, host.clientHeight || 768);
      const W = fit.w, H = fit.h;
      stage.textContent = '';
      stage.style.width = W + 'px'; stage.style.height = H + 'px';
      stage.style.transform = fit.scale === 1 ? '' : 'scale(' + fit.scale + ')';
      stage.style.transformOrigin = fit.scale === 1 ? '' : '0 0';
      const bg = at(el('div', 'cm-bg', stage), { x: 0, y: 0, w: W, h: H });
      const pic = SK.asset('bg/default');
      if (pic) bg.style.backgroundImage = 'url("' + pic.url + '")';
      el('div', 'cm-bg-shade', bg).style.background = SK.rgbCss(S.bgcl || [0, 0, 0], S.bgop == null ? 0.7 : S.bgop);

      // title bar
      const bar = at(el('div', 'w cm-pick-title', stage), { x: PAD, y: PAD, w: W - 2 * PAD, h: TITLE_H });
      if (SK.asset('panels/titlebar_left')) SK.slice3Tinted(bar, 'panels/titlebar', hilc);
      const h1 = el('h1', 'lbl title', bar, tt('title', {}));
      h1.style.fontSize = pt(S.tlss || 22) + 'px';
      h1.style.color = SK.rgbCss(S.tlcl || txcl);
      const sub = el('span', 'lbl cm-pick-sub', bar, tt('count', { n: list.length }));
      sub.style.fontSize = pt(S.cnsn || 9) + 'px';

      // the list
      const top = PAD + TITLE_H + PAD;
      const boxRect = { x: PAD, y: top, w: W - 2 * PAD, h: H - top - FOOT_H - PAD };
      const { box, body, client } = P.titledBox(document, stage, boxRect, tt('box', {}));
      box.classList.add('w');
      const wTable = client.w - SCROLLBAR;
      const header = fresh ? ['#', NEW_TEXT.comp, t('pick_date'), t('pick_home'), t('pick_away'), NEW_TEXT.weather, NEW_TEXT.note]
        : ['#', t('pick_save'), t('pick_date'), t('pick_home'), t('pick_score'), t('pick_away'), t('pick_half'), t('pick_check')];
      P.table(document, body, { x: 0, y: 0, w: wTable, h: 17 }, {
        layo: fresh ? NEW_LAYO : LAYO, rowh: ROWH, header: header.map(text => ({ text })), headerHeight: 17, rows: [], fontSize: 13,
      }, SK);
      const scroll = at(el('div', 'cm-scroll cm-pick-scroll', body), { x: 0, y: 19, w: client.w, h: client.h - 19 });
      const tb = P.table(document, scroll, { x: 0, y: 0, w: wTable, h: list.length * (ROWH + 1) }, {
        layo: fresh ? NEW_LAYO : LAYO, rowh: ROWH, stripes: true, fontSize: 13, cellPad: 4,
        rows: list.map((m, i) => fresh ? [
          { text: String(i + 1), align: 'right', colour: dscl },
          { text: compOf(m) },
          { text: m.date || '-', align: 'centre' },
          { text: clubName(m.home), align: 'right' },
          { text: clubName(m.away) },
          { text: weatherOf(m), align: 'centre', colour: dscl },
          { text: noteOf(m), colour: dscl, hint: nm(m).description || '' },
        ] : [
          { text: String(i + 1), align: 'right', colour: dscl },
          { text: m.save + (m.restore && m.restore !== 'auto' ? ' (' + m.restore + ')' : '') },
          { text: m.date || '-', align: 'centre' },
          { text: clubName(m.home), align: 'right' },
          { text: score(m), align: 'centre', colour: selc },
          { text: clubName(m.away) },
          { text: half(m), align: 'centre', colour: dscl },
          { text: m.verified ? t('pick_equal') : m.verified === false ? t('pick_differs') : '-', align: 'centre',
            colour: m.verified ? [121, 206, 255] : dscl, hint: m.postMatchTarget ? t('pick_check_hint', { target: m.postMatchTarget }) : '' },
        ]),
      }, SK);
      tb.setAttribute('role', 'listbox');
      tb.setAttribute('aria-label', tt('box', {}));
      tb.tabIndex = 0;
      rows = [...tb.querySelectorAll('.cm-row')];
      rows.forEach((r, i) => {
        r.setAttribute('role', 'option');
        r.id = 'cm-pick-' + i;
        r.dataset.name = list[i].name;
        r.classList.add('cm-pick-row');
        r.querySelectorAll('[role="cell"]').forEach(c => c.removeAttribute('role'));
        r.addEventListener('click', () => choose(i, false));
        r.addEventListener('dblclick', () => play(i));
      });
      tb.addEventListener('keydown', ev => {
        const page = Math.max(1, Math.floor(scroll.clientHeight / (ROWH + 1)) - 1);
        const k = { ArrowDown: 1, ArrowUp: -1, PageDown: page, PageUp: -page }[ev.key];
        if (k) { ev.preventDefault(); choose(Math.max(0, Math.min(list.length - 1, chosen + k)), true); }
        else if (ev.key === 'Home') { ev.preventDefault(); choose(0, true); }
        else if (ev.key === 'End') { ev.preventDefault(); choose(list.length - 1, true); }
        else if (ev.key === 'Enter') { ev.preventDefault(); play(chosen); }
      });
      ui.list = tb; ui.scroll = scroll;

      // foot: the chosen match and the play button
      const foot = at(el('div', 'w cm-pick-foot', stage), { x: PAD, y: H - FOOT_H, w: W - 2 * PAD, h: FOOT_H - PAD });
      SK.slice9(foot, 'boxes/plain');
      const info = el('span', 'lbl cm-pick-info', foot, '');
      info.style.fontSize = pt(S.txsn || 10) + 'px';
      info.setAttribute('aria-live', 'polite');
      ui.info = info;
      const holder = el('div', 'cm-pick-btn', foot);
      ui.play = skinButton(holder, t('pick_play'), () => play(chosen), t('pick_play') + '（Enter）');
      if (!list.length) {
        ui.play.disabled = true;
        info.textContent = t('pick_empty');
        info.style.color = SK.rgbCss(dscl);
      }
      choose(chosen, false);
    }

    const ui = {};
    function choose(i, scrollTo) {
      if (!list.length) return;
      chosen = i;
      rows.forEach((r, j) => {
        const on = j === i;
        r.setAttribute('aria-selected', on ? 'true' : 'false');
        r.classList.toggle('chosen', on);
        r.style.background = on ? SK.rgbCss(hilc, 0.85) : '';
      });
      ui.list.setAttribute('aria-activedescendant', 'cm-pick-' + i);
      const m = list[i];
      const src = nm(m).sources;
      if (fresh) ui.info.textContent = [describe(m), compOf(m), m.date || '', weatherOf(m),
        src ? NEW_TEXT.from + ' ' + m.save + ' (' + [src.home, src.away].map(x => x && x.archive).join(', ') + ')' : ''].filter(Boolean).join(' · ');
      else ui.info.textContent = [describe(m) + '  ' + score(m) + ' ' + half(m), m.date || '',
        t('pick_save') + ' ' + m.save + (m.restore && m.restore !== 'auto' ? ' (' + m.restore + ')' : ''),
        t('pick_archive') + ' ' + m.archive].filter(Boolean).join(' · ');
      if (scrollTo) {
        const r = rows[i], s = ui.scroll;
        const y = r.offsetTop, h = r.offsetHeight;
        if (y < s.scrollTop) s.scrollTop = y;
        else if (y + h > s.scrollTop + s.clientHeight) s.scrollTop = y + h - s.clientHeight;
      }
    }
    function play(i) {
      const m = list[i];
      if (m && opts.onPick) opts.onPick(m.name, m);
    }

    build();
    if (ui.list) ui.list.focus();
    let rsz = null;
    const onResize = () => { clearTimeout(rsz); rsz = setTimeout(() => { const s = ui.scroll ? ui.scroll.scrollTop : 0; build(); if (ui.scroll) ui.scroll.scrollTop = s; }, 100); };
    root.addEventListener('resize', onResize);
    return {
      choose: i => choose(i, true), play: () => play(chosen), get chosen() { return list[chosen] || null; },
      destroy() { root.removeEventListener('resize', onResize); host.textContent = ''; },
    };
  }

  root.CMMatchPicker = { create };
})(this);
