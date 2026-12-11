// Start screen of the play page (stream P6-T1): the club pool, search by
// name, grouped by save; pick the home club, then the away club, and the
// side you manage. Drawn like the match picker (picker.js): the skin's
// background, a title bar, a titled box with a skin table, skin buttons.
//
// The pool (play-gen.js): stream P6-N1's clubs (every club of every save
// with a kick-off archive, copy/new-matches/pool.json) when present, else
// the engine worlds' clubs. A pair the page's engine can play now is a
// pair with an engine world (copy/engine-worlds/<name>.js); other pairs
// wait for N1's composed matches and can only be tried on the mock driver
// (opts.allowMock), which is labelled as such.
(function (root) {
  'use strict';
  const SK = root.CMSkin, P = root.CMPanels, PT = root.CMPlayText;
  const t = (k, v) => PT.t(k, v);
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
  const ROWH = 20, PAD = 8, TITLE_H = 64, FOOT_H = 76, SCROLLBAR = 14, MAX_ROWS = 400;
  const LAYO = '60, -1, 120, 90';

  // Flat club list from the pool: [{ key, save, id, name, short, date, squad }]
  function clubsOf(pool) {
    const out = [];
    for (const [save, list] of Object.entries((pool && pool.saves) || {})) {
      for (const c of list) out.push({ key: save + ':' + c.id, save, id: c.id, name: c.name || c.short || ('#' + c.id), short: c.short || c.name,
        date: c.date || '', squad: c.squad || [], human: !!c.human, fromWorld: pool.kind === 'worlds',
        group: c.group || null, opponents: c.opponents || null });
    }
    out.sort((a, b) => (a.save < b.save ? -1 : a.save > b.save ? 1 : 0) || a.name.localeCompare(b.name, 'zh'));
    return out;
  }
  // The engine index and N1's pool number clubs differently (the world's
  // club record id, the pool's archive club id), so a world is matched by
  // save and club name; in the worlds-only pool the ids are the world's.
  const same = (c, w) => (c.fromWorld ? c.id === w.id : c.name === w.name);
  function worldFor(pool, home, away) {
    // P6-I1: a pool of new matches (play-new.js startPool): the pair is
    // built in the page from its two archives; only pairs compose() takes
    // are listed
    if (pool && pool.kind === 'compose') {
      return home.group && home.group === away.group && (home.opponents || []).indexOf(away.id) >= 0
        ? { name: 'compose', compose: { group: home.group, home: home.id, away: away.id } } : null;
    }
    return ((pool && pool.worlds) || []).find(w => w.save === home.save && w.save === away.save && same(home, w.home) && same(away, w.away)) || null;
  }

  function create(host, opts) {
    const data = opts.data, pool = opts.pool;
    const S = data.settings || {};
    const selc = S.selc || [255, 255, 51], hilc = S.hilc || [64, 113, 167];
    const txcl = Array.isArray(S.txcl) ? S.txcl : [255, 255, 255];
    const dscl = S.dscl || [160, 160, 160];
    SK.setAssets(data.assets || {});
    const clubs = clubsOf(pool);
    const saves = [...new Set(clubs.map(c => c.save))];
    const pick = { home: null, away: null, side: 0, save: '', query: '' };
    const ui = {};

    host.classList.add('cm-host');
    const stage = el('div', 'cm-stage cm-play-start', host);
    stage.setAttribute('role', 'application');
    stage.setAttribute('aria-label', t('play_title'));

    function skinButton(parent, r, text, onClick) {
      const holder = at(el('div', 'w', parent), r);
      const b = el('button', 'cm-btn', holder);
      b.type = 'button';
      SK.slice3(b, 'button/button');
      const s = el('span', 'lbl', b, text);
      s.style.fontSize = pt(S.cnsn || 9) + 'px';
      s.style.color = SK.rgbCss(txcl);
      const state = st => SK.slice3(b, 'button/button', st);
      b.addEventListener('pointerenter', () => !b.disabled && state('over'));
      b.addEventListener('pointerleave', () => state(b.disabled ? 'disabled' : null));
      b.addEventListener('click', ev => !b.disabled && onClick(ev));
      b.setEnabled = on => { b.disabled = !on; state(on ? null : 'disabled'); s.style.color = SK.rgbCss(on ? txcl : dscl); };
      return b;
    }

    function visible() {
      const q = pick.query.trim().toLowerCase();
      let list = clubs.filter(c => (!pick.save || c.save === pick.save) && (!q || c.name.toLowerCase().includes(q) || (c.short || '').toLowerCase().includes(q)));
      if (pick.home && !pick.away) {
        list = list.filter(c => c.save === pick.home.save && c.key !== pick.home.key);
        if (pool.kind === 'worlds' || pool.kind === 'compose') list = list.filter(c => worldFor(pool, pick.home, c));
      }
      return list;
    }

    function build() {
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

      const bar = at(el('div', 'w cm-pick-title', stage), { x: PAD, y: PAD, w: W - 2 * PAD, h: TITLE_H });
      if (SK.asset('panels/titlebar_left')) SK.slice3Tinted(bar, 'panels/titlebar', hilc);
      const h1 = el('h1', 'lbl title', bar, t('play_title'));
      h1.style.fontSize = pt(S.tlss || 22) + 'px';
      h1.style.color = SK.rgbCss(S.tlcl || txcl);
      const sub = el('span', 'lbl cm-pick-sub', bar, pool.kind === 'compose'
        ? t('pool_count_new', { n: clubs.length, m: clubs.reduce((k, c) => k + (c.opponents ? c.opponents.length : 0), 0) })
        : t('pool_count', { n: clubs.length, m: (pool.worlds || []).length }));
      sub.style.fontSize = pt(S.cnsn || 9) + 'px';

      // filter row: save group and search
      const fy = PAD + TITLE_H + PAD;
      const frow = at(el('div', 'w cm-play-filter', stage), { x: PAD, y: fy, w: W - 2 * PAD, h: 26 });
      const lab = el('label', 'cm-play-flabel', frow, t('pool_save') + ' ');
      const sel = el('select', 'cm-play-save', lab);
      el('option', null, sel, '—').value = '';
      saves.forEach(s => { const o = el('option', null, sel, s); o.value = s; });
      sel.value = pick.save;
      sel.addEventListener('change', () => { pick.save = sel.value; fill(); });
      const lab2 = el('label', 'cm-play-flabel', frow, t('Search:') + ' ');
      const inp = el('input', 'cm-play-search', lab2);
      inp.type = 'search'; inp.value = pick.query; inp.setAttribute('aria-label', t('Search:'));
      inp.addEventListener('input', () => { pick.query = inp.value; fill(); });
      ui.search = inp;
      if (pool.kind !== 'pool' && pool.kind !== 'compose') { const n = el('span', 'cm-play-note', frow, t('pool_temp')); n.style.color = SK.rgbCss(dscl); }

      const top = fy + 26 + PAD;
      const boxRect = { x: PAD, y: top, w: W - 2 * PAD, h: H - top - FOOT_H - PAD };
      const { box, body, client } = P.titledBox(document, stage, boxRect, t('pool_box'));
      box.classList.add('w');
      ui.body = body; ui.client = client;
      ui.boxTitle = box.querySelector('.cm-tbox-title');
      fill();

      // foot: the pair, the side, the button
      const foot = at(el('div', 'w cm-pick-foot cm-play-foot', stage), { x: PAD, y: H - FOOT_H, w: W - 2 * PAD, h: FOOT_H - PAD });
      SK.slice9(foot, 'boxes/plain');
      ui.pair = el('div', 'cm-play-pair', foot);
      ui.pair.style.fontSize = pt(S.txsn || 10) + 'px';
      ui.pair.setAttribute('aria-live', 'polite');
      const sides = el('div', 'cm-play-sides', foot);
      sides.setAttribute('role', 'radiogroup');
      sides.setAttribute('aria-label', t('you_manage'));
      el('span', null, sides, t('you_manage') + '：');
      ui.sideBtns = [0, 1].map(s => {
        const b = el('button', 'cm-play-side', sides, t(s ? 'pick_away' : 'pick_home'));
        b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.side = s;
        b.addEventListener('click', () => { pick.side = s; paint(); });
        return b;
      });
      const reset = el('button', 'cm-play-side cm-play-reset', sides, '×');
      reset.type = 'button'; reset.title = t('Cancel');
      reset.addEventListener('click', () => { pick.home = pick.away = null; fill(); paint(); });
      ui.go = skinButton(foot, { x: W - 2 * PAD - 230, y: Math.round((FOOT_H - PAD - 24) / 2), w: 220, h: 24 }, t('start_match'), go);
      paint();
    }

    function fill() {
      const body = ui.body, client = ui.client;
      body.textContent = '';
      const list = visible();
      const shown = list.slice(0, MAX_ROWS);
      const wTable = client.w - SCROLLBAR;
      P.table(document, body, { x: 0, y: 0, w: wTable, h: 17 }, {
        layo: LAYO, rowh: ROWH, header: [t('pool_save'), t('Club'), t('pool_date'), ''].map(text => ({ text })), headerHeight: 17, rows: [], fontSize: 13,
      }, SK);
      const scroll = at(el('div', 'cm-scroll cm-pick-scroll', body), { x: 0, y: 19, w: client.w, h: client.h - 19 });
      const tb = P.table(document, scroll, { x: 0, y: 0, w: wTable, h: shown.length * (ROWH + 1) }, {
        layo: LAYO, rowh: ROWH, stripes: true, fontSize: 13, cellPad: 4,
        rows: shown.map(c => [
          { text: c.save, colour: dscl },
          { text: c.name },
          { text: c.date || '', align: 'centre', colour: dscl },
          { text: pick.home && pick.home.key === c.key ? t('pick_home') : pick.away && pick.away.key === c.key ? t('pick_away') : '', align: 'centre', colour: selc },
        ]),
      }, SK);
      tb.setAttribute('role', 'listbox');
      tb.setAttribute('aria-label', t('pool_box'));
      tb.tabIndex = 0;
      [...tb.querySelectorAll('.cm-row')].forEach((r, i) => {
        r.setAttribute('role', 'option');
        r.dataset.key = shown[i].key;
        r.classList.add('cm-pick-row', 'cm-play-club');
        r.addEventListener('click', () => choose(shown[i]));
        r.addEventListener('dblclick', () => { choose(shown[i]); if (pick.home && pick.away) go(); });
      });
      if (ui.boxTitle) ui.boxTitle.textContent = t('pool_box') + '（' + list.length + '）' + (pick.home && !pick.away ? ' · ' + t('choose_away') : !pick.home ? ' · ' + t('choose_home') : '');
    }
    function choose(c) {
      if (!pick.home || (pick.home && pick.away)) { pick.home = c; pick.away = null; }
      else if (c.key !== pick.home.key) pick.away = c;
      fill(); paint();
    }
    function paint() {
      const h = pick.home, a = pick.away;
      const w = h && a ? worldFor(pool, h, a) : null;
      ui.pair.textContent = (h ? h.name : t('choose_home')) + '  ' + t('versus') + '  ' + (a ? a.name : (h ? t('choose_away') : '…'))
        + (h && a ? (w ? '' : '  ·  ' + t('no_pair') + (opts.allowMock ? '（' + t('mock_mode') + '）' : '')) : '');
      ui.sideBtns.forEach((b, s) => { b.setAttribute('aria-checked', pick.side === s ? 'true' : 'false'); b.classList.toggle('on', pick.side === s); });
      ui.go.setEnabled(!!(h && a && (w || opts.allowMock)));
    }
    function go() {
      const h = pick.home, a = pick.away;
      if (!h || !a) return;
      const w = worldFor(pool, h, a);
      if (!w && !opts.allowMock) return;
      opts.onStart({ home: h, away: a, side: pick.side, world: w ? w.name : null, compose: w && w.compose ? w.compose : null });
    }

    build();
    let rsz = null;
    const onResize = () => { clearTimeout(rsz); rsz = setTimeout(build, 100); };
    root.addEventListener('resize', onResize);
    return {
      pick, clubs, choose: key => { const c = clubs.find(q => q.key === key); if (c) choose(c); }, setSide: s => { pick.side = s; paint(); },
      search: q => { pick.query = q; if (ui.search) ui.search.value = q; fill(); }, go,
      destroy() { root.removeEventListener('resize', onResize); host.textContent = ''; },
    };
  }

  const api = { create, clubsOf, worldFor };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPlayStart = api;
})(this);
