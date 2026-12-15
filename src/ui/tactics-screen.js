// The tactics screen of the play page (stream P6-T1), before kick-off and in
// the match. Drawn over the match screen's stage, in its logical pixels,
// from the original's screen definition (data/screens/tactics.xml laid out
// with the same rules, layout.js) with the match screen's skin:
//
//   title    the match title bar's place, the team's colour (panels/
//            titlebar tinted), "<Team> Tactics" and the tactic's name with
//            " [Modified]" while there are changes
//   buttons  tactics.xml 'buts': File (Quick Load), View, Set Positions,
//            Set Instructions (Player, Team), Set Priorities
//   left     'squd' Team Selection: team_selection.xml's table (columns
//            45,25,-1,40,80,30, rows 22): number button, arrow, name,
//            captain tag, rating; the eleven, a dashed line, the bench
//   right    'tdmb': the pitch ('posn', own goal at the bottom, dots that
//            snap to the slot grid while dragged) or the team instructions
//            ('tetb': team_instructions.xml and team_sp_instructions.xml)
//   foot     the info bar's action box: Cancel, Undo Last, Confirm, with
//            the original's two dialogs ("Cancel Changes?", "Return to
//            match?")
// What the original shows is described in copy/web-ref/index.md §14.
(function (root) {
  'use strict';
  const L = root.CMLayout, SK = root.CMSkin, P = root.CMPanels, M = root.CMTacticsModel, PT = root.CMPlayText;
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
  const rgb = (c, a) => SK.rgbCss(c, a);

  // pbtn ids -> the word the original shows on a greyed (team default)
  // dropdown (copy/web-ref t1/007)
  const DEFAULT_WORD = { mtss: 'Mixed', mfps: 'Mixed', mttk: 'Normal', mtpr: 'Stand Off', mtme: 'Normal' };
  // pitch slot -> place in the field, as fractions of the field rectangle
  // (P6-PITCH, measured on the original's 4-4-2: copy/web-ref prof/033 and
  // t1/025, whose drag grid shows every row; rows SW..F, keeper)
  const ROW_Y = { '-1': 0.971, 0: 0.867, 1: 0.776, 2: 0.605, 3: 0.443, 4: 0.276, 5: 0.107 };
  // columns: the original's slots sit at 1/8, 3/8, 1/2, 5/8, 7/8 of the
  // width; our seven columns are the eighths between the touchlines
  const colX = c => (c + 1) / 8;
  // The pitch widget of the tactics screen (screens/tactics.xml 'ptwt',
  // PITCH_WITH_TACTICS < PITCH_WITH_PLAYERS < PITCH): the widget defaults
  // (ctor 009d8200: 110 x 75 yards in tenths, margin 80) laid out by
  // 009d74f0 in its vertical mode ('vert'), which fits length + 2 margins
  // to the height and width + 2 margins to the width with one scale;
  // 'pprd' 3 makes the dot property 30 (radius trunc(30 x s), 009d74f0).
  const PITCH_OPTS = { length: 1100, width: 750, margin: 80 };
  const DOT_PROP = 30, LABEL_PX = 9;

  // ------------------------------------------------- the pitch (P6-PITCH) ---
  const Pitch = () => root.CMRenderPitch || (typeof require === 'function' ? require('../render/pitch.js') : null);
  // The pitch in a W x H box: the field rectangle (touch and goal lines),
  // the layout of src/render/pitch.js for the transposed widget (H x W:
  // its x runs down our box), the dot radius and number font (PERSON_ICON
  // 009dbbf0 with size step 0) and where the name goes.
  function pitchGeometry(W, H) {
    const P = Pitch();
    const L = P.layout(H, W, PITCH_OPTS);
    const field = { x: L.insetT, y: L.insetL, w: L.pitchY, h: L.pitchX };
    let dot = Math.max(2, Math.trunc(DOT_PROP * L.s)), font = 10;
    if (dot < font) { dot += 1; font -= 1; }
    // the markings in our coordinates (transposed), for tests and tools
    const tx = (x, y) => ({ x: y + L.bitmapY, y: x + L.bitmapX });
    const markings = P.markings(L).list.map(m => {
      const o = { id: m.id, kind: m.kind };
      if (m.kind === 'rect') { const a = tx(m.x0, m.y0), b = tx(m.x1, m.y1); Object.assign(o, { x0: a.x, y0: a.y, x1: b.x, y1: b.y }); }
      else if (m.kind === 'line') { const a = tx(m.x, m.y0), b = tx(m.x, m.y1); Object.assign(o, { x0: a.x, y0: a.y, x1: b.x, y1: b.y }); }
      else { const c = tx(m.cx, m.cy); Object.assign(o, { cx: c.x, cy: c.y, r: m.r }); }
      return o;
    });
    // PERSON_ICON draw 009db5c0: the name's top at the dot box's bottom + 2
    return { W, H, L, field, dot, font, labelDy: Math.trunc((2 * dot + 5) / 2) + 2, markings };
  }

  // The original grass textures (data/graphics/textures/grass, inlined by
  // the build as renderSources), decoded once for the page.
  let grass = null, grassJob = null;
  function loadGrass(data) {
    if (grass) return Promise.resolve(grass);
    if (!grassJob) {
      const A = root.CMRenderAssets;
      grassJob = A ? A.load({ base: data && data.renderAssetBase, sources: (data && data.renderSources) || null })
        .then(a => { grass = a.grass; return grass; }) : Promise.reject(new Error('no CMRenderAssets'));
      grassJob.catch(() => { grassJob = null; });
    }
    return grassJob;
  }
  // The box's grass as RGBA at its logical size: the pitch bitmap
  // (PITCH fillGrass, turned upright) on the border texture, which also
  // fills the room the letterbox leaves.
  const grassCache = new Map();
  function grassPixels(g) {
    const key = g.W + 'x' + g.H;
    if (grassCache.has(key)) return grassCache.get(key);
    const P = Pitch(), L = g.L, W = g.W, H = g.H;
    const out = new Uint8ClampedArray(W * H * 4);
    const D = grass.lush, rand = P.grainRandom(1);
    for (let k = 0; k < W * H; k++) {
      const i = (rand(D.h) * D.w + rand(D.w)) * 4;
      out[k * 4] = D.data[i]; out[k * 4 + 1] = D.data[i + 1]; out[k * 4 + 2] = D.data[i + 2]; out[k * 4 + 3] = 255;
    }
    const b = P.fillGrass(L, grass, { seed: 0 });
    for (let y = 0; y < b.height; y++) {
      for (let x = 0; x < b.width; x++) {
        const X = y + L.bitmapY, Y = x + L.bitmapX;
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const s = (y * b.width + x) * 4, d = (Y * W + X) * 4;
        out[d] = b.data[s]; out[d + 1] = b.data[s + 1]; out[d + 2] = b.data[s + 2]; out[d + 3] = 255;
      }
    }
    if (grassCache.size > 4) grassCache.clear();
    grassCache.set(key, out);
    return out;
  }
  // Paint the box at q device pixels per logical pixel: the grass (two
  // flat greens in the same stripes until the textures are in), then
  // PITCH's markings (drawMarkings) through a transposing transform.
  function paintPitch(cv, g, q) {
    q = Math.max(1, q || 1);
    const P = Pitch(), L = g.L, W = g.W, H = g.H;
    cv.width = Math.max(1, Math.round(W * q)); cv.height = Math.max(1, Math.round(H * q));
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    if (grass) {
      const flat = document.createElement('canvas');
      flat.width = W; flat.height = H;
      flat.getContext('2d').putImageData(new ImageData(grassPixels(g), W, H), 0, 0);
      ctx.drawImage(flat, 0, 0, cv.width, cv.height);
      cv.dataset.grass = 'texture';
    } else {
      ctx.setTransform(q, 0, 0, q, 0, 0);
      ctx.fillStyle = 'rgb(84,128,44)'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = 'rgb(76,118,40)';
      const y0 = L.bitmapX + L.margin, y1 = L.bitmapX + L.bw - L.margin;
      for (let y = y0, k = 0; y < y1; y += L.stripeWidth, k++) {
        if (k % 2 === 0) ctx.fillRect(L.bitmapY + L.margin, y, L.bh - 2 * L.margin, Math.min(L.stripeWidth, y1 - y));
      }
      cv.dataset.grass = 'flat';
    }
    // (x, y) of the horizontal bitmap -> (bitmapY + y, bitmapX + x) here
    ctx.setTransform(0, q, q, 0, L.bitmapY * q, L.bitmapX * q);
    P.drawMarkings(ctx, L);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  const KEEPER = [40, 160, 70], ON = [44, 150, 70], OFF = [45, 100, 175];

  function open(opts) {
    const S = opts.data.settings || {};
    const selc = S.selc || [255, 255, 51], dscl = S.dscl || [160, 160, 160];
    const txcl = Array.isArray(S.txcl) ? S.txcl : [255, 255, 255];
    const fonts = { control: pt(S.cnsn || 9), small: pt(S.cnss || 7), title: pt(S.tlss || 22), text: pt(S.txsn || 10) };
    const stage = opts.stage, lay = opts.layout, team = opts.team, model = opts.model, ro = !!opts.readOnly;
    const play = opts.play;
    const W = lay.W, H = lay.H;
    const R = lay.match.abs;
    const mttl = (L.find(lay.match, 'mttl') || lay.match).abs;
    const pnls = L.find(lay.match, 'pnls');
    const top = pnls ? pnls.abs.y : mttl.y + mttl.h + 16;
    const ui = { view: 'posn', dialog: null, menu: null };

    const root_ = el('div', 'cm-tac', stage);
    root_.setAttribute('role', 'dialog');
    root_.setAttribute('aria-modal', 'true');
    at(root_, { x: 0, y: 0, w: W, h: H });
    // the match screen's own buttons in the info bar give way to ours
    const acts = stage.querySelector('[data-id="acts"]');
    if (acts) acts.style.visibility = 'hidden';
    // P6-FLOW (§16 017, 041): the ticker in that box stays ("Home v Away")
    const ticker = acts ? acts.querySelector('.cm-ticker') : null;
    if (ticker) ticker.style.visibility = 'visible';
    // the menu bar's top button reads "Back To Match" while the screen is
    // open (t1/001) and acts as Confirm
    const navBtn = stage.querySelector('[data-id="mtpl"] button');
    const navLbl = navBtn && navBtn.querySelector('.lbl');
    const navText = navLbl ? navLbl.textContent : '';
    const navClick = ev => { ev.stopImmediatePropagation(); ev.preventDefault(); action('cocc'); };
    // P6-FLOW (§16 043/044): after full time the screen is a view and the
    // button keeps what the match screen shows there (the original: "Continue
    // Game"); it is the way out, so it is enabled while the view is open
    const navWasDisabled = navBtn ? navBtn.disabled : false;
    if (navBtn) {
      navBtn.addEventListener('click', navClick, true);
      if (opts.finished) navBtn.disabled = false;
      else if (navLbl) navLbl.textContent = t('Back To Match');
    }

    // P6-LOOK (§15 014): while the screen is open the menu bar's top box
    // shows the day, the date and the kick-off time (SI_DATE: +4 day of the
    // year, +6 year, +8 the time slot, 06:00 + (slot - 1) x 15 min; date
    // text 009957f0) in place of the match clock
    const clockBox = stage.querySelector('[data-id="mttm"]');
    let dateBox = null;
    const hidden = [];
    const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    function showDate() {
      const d = opts.date;
      if (!clockBox || !d || !(d.year > 0) || d.day == null || d.day < 0) return;
      const dt = new Date(Date.UTC(d.year, 0, 1 + d.day));
      const lines = [t(DAYS[dt.getUTCDay()]), dt.getUTCDate() + '.' + (dt.getUTCMonth() + 1) + '.' + d.year];
      if (d.flag > 0) { const m = 6 * 60 + (d.flag - 1) * 15; lines.push(String(Math.trunc(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')); }
      const lbls = [...clockBox.querySelectorAll('.lbl')];
      const colour = lbls[0] ? getComputedStyle(lbls[0]).color : rgb(selc);
      lbls.forEach(x => { hidden.push(x); x.style.visibility = 'hidden'; });
      dateBox = el('div', 'cm-tac-date', clockBox);
      lines.forEach(s => { const q = el('div', null, dateBox, s); q.style.fontSize = fonts.control + 'px'; q.style.color = colour; });
    }

    function bgCopy(parent, r) {
      const bg = at(el('div', 'cm-bg', parent), { x: -r.x, y: -r.y, w: W, h: H });
      const pic = SK.asset('bg/default');
      if (pic) bg.style.backgroundImage = 'url("' + pic.url + '")';
      el('div', 'cm-bg-shade', bg).style.background = rgb(S.bgcl || [0, 0, 0], L.num(S.bgop, 0.7));
    }
    function skinButton(parent, r, text, onClick, o) {
      o = o || {};
      const holder = at(el('div', 'w', parent), r);
      const b = el('button', 'cm-btn', holder);
      b.type = 'button';
      SK.slice3(b, 'button/button');
      const s = el('span', 'lbl', b, text);
      s.style.fontSize = fonts.control + 'px';
      s.style.color = rgb(txcl);
      const state = st => SK.slice3(b, 'button/button', st);
      b.addEventListener('pointerenter', () => !b.disabled && state('over'));
      b.addEventListener('pointerleave', () => state(b.disabled ? 'disabled' : null));
      if (onClick) b.addEventListener('click', ev => { if (!b.disabled) onClick(ev, b); });
      b.setEnabled = on => { b.disabled = !on; state(on ? null : 'disabled'); s.style.color = rgb(on ? txcl : dscl); };
      if (o.disabled) b.setEnabled(false);
      if (o.id) b.dataset.act = o.id;
      return b;
    }
    const measure = (text, px) => {
      const c = measure.c || (measure.c = document.createElement('canvas').getContext('2d'));
      c.font = 'bold ' + px + 'px CMText, sans-serif';
      return Math.ceil(c.measureText(text).width);
    };

    // ------------------------------------------------------------ build ---
    function build() {
      root_.textContent = '';
      // the screen area (title to the commentary bar's bottom) over the match screen
      const area = at(el('div', 'cm-tac-area', root_), R);
      bgCopy(area, R);
      const rel = r => ({ x: r.x - R.x, y: r.y - R.y, w: r.w, h: r.h });

      // title bar
      const tb = at(el('div', 'w cm-tac-title', area), rel(mttl));
      if (SK.asset('panels/titlebar_left')) SK.slice3Tinted(tb, 'panels/titlebar', team.bg);
      else tb.style.background = rgb(team.bg);
      const h1 = el('div', 'lbl title cm-tac-h1', tb, t('<%team#1-short> Tactics', { team: team.short || team.name }));
      h1.style.fontSize = fonts.title + 'px'; h1.style.color = rgb(team.fg);
      const h2 = el('div', 'lbl cm-tac-h2', tb, '');
      h2.style.fontSize = fonts.control + 'px'; h2.style.color = rgb(team.fg);
      ui.subtitle = h2;

      // the screen definition, laid out in the space under the title
      const tree = L.clone(play.trees.tactics);
      L.layout(tree, { x: R.x, y: top, w: R.w, h: R.y + R.h - top }, { defaultWidth: L.num(S.dcwd, 128), defaultHeight: 22 });
      const buts = L.find(tree, 'buts').abs, squd = L.find(tree, 'squd').abs, tdmb = L.find(tree, 'tdmb').abs;

      // button row: File, View at the left; Set Positions, Set Instructions, Set Priorities at the right
      const row = rel({ x: buts.x, y: buts.y, w: buts.w, h: 22 });
      const bw = text => measure(text, fonts.control) + 32;
      let x = row.x;
      const leftBtn = (id, text, fn) => { const w = bw(text); const b = skinButton(area, { x, y: row.y, w, h: 22 }, text, fn, { id }); x += w + 4; return b; };
      leftBtn('film', t('File') + ' ▼', (ev, b) => fileMenu(b));
      leftBtn('viem', t('View') + ' ▼', (ev, b) => listMenu(b, L.find(tree, 'viem').props.itms, null));
      const right = [['posn', t('Set Positions[COMMENT: tactics screen button - positions/pitch]'), () => showView('posn')],
        ['sein', t('Set Instructions') + ' ▼', (ev, b) => listMenu(b, L.find(tree, 'sein').props.itms, id => id === 'tetb' ? showView('tetb') : null, ['tetb'])],
        ['shom', t('Set Priorities') + ' ▼', (ev, b) => listMenu(b, L.find(tree, 'shom').props.itms, null)]];
      let rx = row.x + row.w;
      ui.posnBtn = null;
      for (let k = right.length - 1; k >= 0; k--) {
        const [id, text, fn] = right[k], w = bw(text);
        rx -= w;
        const b = skinButton(area, { x: rx, y: row.y, w, h: 22 }, text, fn, { id });
        if (id === 'posn') ui.posnBtn = b;
        rx -= 4;
      }

      // Team Selection
      const tsRect = rel(squd);
      const { body, client } = P.titledBox(document, area, tsRect, t('Team Selection'));
      ui.listBody = body; ui.listClient = client;
      drawList();

      // right half
      ui.right = at(el('div', 'w cm-tac-right', area), rel(tdmb));
      ui.rightRect = rel(tdmb);
      drawRight();

      // info bar actions
      const ia = (L.find(lay.infoBar, 'acts') || lay.infoBar).abs;
      const foot = at(el('div', 'w cm-tac-foot', root_), { x: ia.x, y: ia.y, w: ia.w, h: ia.h });
      // P6-FLOW (§16 041, 044): a view (the opponent's side, or after full
      // time) has no buttons here, only the ticker; the left menu's top
      // button is the way out
      const names = ro ? [] : [['cchc', t('Cancel')], ['uchc', t('Undo Last')], ['cocc', t('Confirm')]];
      let fx = ia.w;
      const bh = 22, by = Math.max(0, Math.round((ia.h - bh) / 2));
      ui.foot = {};
      for (let k = names.length - 1; k >= 0; k--) {
        const [id, text] = names[k];
        const w = bw(text);
        fx -= w;
        ui.foot[id] = skinButton(foot, { x: fx, y: by, w, h: bh }, text, () => action(id), { id });
        fx -= 4;
      }
      refresh();
    }

    // --------------------------------------------------- team selection ---
    // team_selection.xml's table (P6-LOOK, copy/web-ref/index.md §15): a
    // bullet (table/bullet, show_bullets) left of the rows of men on the
    // pitch; the number button drawn with tactics/on_* (on the pitch) or
    // tactics/off_* (the bench, a man going off); one icon in the second
    // column (005c4e30: tactics-model.js rowIcon); the name, grey for a man
    // not on the pitch; the "Capt" tag (tactics/captain_*, 008f3070); the
    // rating (for men who have played) and the condition % (everybody).
    const LAYO = '45,25,-1,40,80,30';
    const GUTTER = 20;                      // the bullet's width (table/bullet is 20 px)
    const ICON_TITLE = { sub_off: 'mark_sub_off', sub_on: 'mark_sub_on', injured: 'mark_injured', 'slightly injured': 'mark_knock',
      yellow_card: 'mark_yellow', two_yellows: 'mark_two_yellows', red_card: 'mark_red' };
    function skinPic(parent, key, cls, w, h) {
      const a = SK.asset(key);
      const i = el('i', 'cm-tac-pic ' + (cls || ''), parent);
      i.style.width = (w || (a ? a.w : 20)) + 'px'; i.style.height = (h || (a ? a.h : 20)) + 'px';
      if (a) i.style.backgroundImage = 'url("' + a.url + '")';
      i.dataset.pic = key;
      return i;
    }
    function numButton(parent, r, on) {
      const btn = el('button', 'cm-tac-num', parent);
      btn.type = 'button';
      const base = on ? 'tactics/on' : 'tactics/off';
      btn.dataset.skin = base;
      if (SK.asset(base + '_left')) SK.slice3(btn, base);
      else btn.style.background = rgb(on ? ON : OFF);
      const n = el('span', 'lbl', btn, String(r.num));
      n.style.fontSize = fonts.small + 'px';
      btn.addEventListener('pointerenter', () => { if (!btn.disabled && SK.asset(base + '_over_left')) SK.slice3(btn, base, 'over'); });
      btn.addEventListener('pointerleave', () => { if (SK.asset(base + '_left')) SK.slice3(btn, base); });
      return btn;
    }
    function drawList() {
      const body = ui.listBody, client = ui.listClient;
      body.textContent = '';
      stage.querySelectorAll('.cm-prof-tip').forEach(x => x.remove());   // P6-PROF: a name's hover box of the rows drawn before
      const st = model.state;
      const header = [t('No.') === 'No.' ? 'No' : t('No.'), '', t('Player'), '', 'Rat', ''].map(text => ({ text }));
      const tw = client.w - GUTTER;
      P.table(document, body, { x: GUTTER, y: 0, w: tw, h: 17 }, { layo: LAYO, rowh: 22, header, headerHeight: 17, rows: [], fontSize: fonts.control }, SK);
      const rowh = 22, gap = 1;
      let y = 19;
      ui.rowEls = {};
      const capt = model.captainRow ? model.captainRow() : null;
      st.rows.forEach((r, k) => {
        if (k === 11) { // the dashed line between the eleven and the bench
          const d = at(el('div', 'cm-tac-dash', body), { x: 4, y: y + 3, w: client.w - 8, h: 1 });
          d.setAttribute('aria-hidden', 'true');
          y += 7;
        }
        const v = model.view ? model.view(r.id) : { on: !!st.place[r.id] };
        const on = v.on;
        const e = at(el('div', 'cm-tac-row', body), { x: 0, y, w: client.w, h: rowh });
        e.dataset.id = r.id;
        e.dataset.on = on ? '1' : '0';
        e.setAttribute('role', 'row');
        if (k % 2 === 0) e.style.background = 'rgba(0,0,0,0.15)';
        if (on) {
          const bl = at(el('div', 'cm-tac-cell bullet', e), { x: 0, y: 0, w: GUTTER, h: rowh });
          skinPic(bl, 'table/bullet', 'bullet');
        }
        const cols = colWidths(tw);
        let cx = GUTTER;
        const cell = (i, cls) => { const c = at(el('div', 'cm-tac-cell ' + (cls || ''), e), { x: cx, y: 0, w: cols[i], h: rowh }); cx += cols[i] + 1; return c; };
        const c0 = cell(0);
        const btn = numButton(c0, r, on);
        btn.dataset.id = r.id;
        btn.title = t('drag_hint');
        btn.setAttribute('aria-label', r.num + ' ' + r.name);
        if (!ro && !r.unavailable) btn.addEventListener('pointerdown', ev => startRowDrag(ev, r, btn));
        else btn.disabled = true;
        const c1 = cell(1, 'icon');
        if (v.icon) {
          const ic = skinPic(c1, 'tactics/' + v.icon, 'status');
          ic.title = t(ICON_TITLE[v.icon] || v.icon);
          ic.setAttribute('role', 'img');
          ic.setAttribute('aria-label', ic.title);
          e.dataset.icon = v.icon;
        }
        const c2 = cell(2, 'name');
        c2.textContent = r.name;
        // P6-PROF (§17 034/035): hovering a name shows "Select to view
        // <name>'s profile"; a click opens the profile over this screen
        if (opts.onProfile) {
          c2.classList.add('cm-prof-link');
          c2.dataset.person = r.id;
          if (root.CMProfileScreen) root.CMProfileScreen.hint(c2, t('prof_hint', { person: r.name }), stage, scale);
          c2.addEventListener('click', () => { closeMenu(); opts.onProfile(r.id); });
        }
        c2.style.fontSize = fonts.control + 'px';
        c2.style.color = rgb(on ? txcl : dscl);
        const c3 = cell(3, 'capt');
        if (capt === r.id && on) {
          const cp = el('span', 'cm-tac-capt', c3);
          if (SK.asset('tactics/captain_left')) SK.slice3(cp, 'tactics/captain');
          const lb = el('span', 'lbl', cp, t('Capt<COMMENT short for captain>'));
          lb.style.fontSize = fonts.small + 'px';
          e.dataset.capt = '1';
        }
        if (r.status) e.dataset.status = r.status;
        const c4 = cell(4, 'num rat');
        c4.textContent = v.rating != null ? String(Math.trunc(v.rating)) : '';
        c4.style.fontSize = fonts.control + 'px';
        c4.style.color = rgb(on ? txcl : dscl);
        const c5 = cell(5, 'num cond');
        c5.textContent = v.condition != null ? v.condition + '%' : '';
        c5.style.fontSize = fonts.control + 'px';
        c5.style.color = rgb(on ? txcl : dscl);
        ui.rowEls[r.id] = e;
        y += rowh + gap;
      });
    }
    function colWidths(w) {
      const spec = LAYO.split(',').map(Number);
      const fixed = spec.filter(v => v > 0).reduce((a, b) => a + b, 0) + (spec.length - 1);
      return spec.map(v => (v > 0 ? v : Math.max(40, w - fixed)));
    }

    // Drag a number button onto another row (swap / substitution / lineup)
    function startRowDrag(ev, r, btn) {
      ev.preventDefault();
      const ghost = el('div', 'cm-tac-ghost', root_);
      if (btn.dataset.skin && SK.asset(btn.dataset.skin + '_left')) SK.slice3(ghost, btn.dataset.skin);
      else ghost.style.background = btn.style.background;
      el('span', 'lbl', ghost, String(r.num)).style.fontSize = fonts.small + 'px';
      const k = scale();
      const base = root_.getBoundingClientRect();
      const moveTo = e2 => { ghost.style.left = ((e2.clientX - base.left) / k - 13) + 'px'; ghost.style.top = ((e2.clientY - base.top) / k - 9) + 'px'; };
      moveTo(ev);
      let target = null;
      const mv = e2 => {
        moveTo(e2);
        ghost.style.display = 'none';
        const hit = document.elementFromPoint(e2.clientX, e2.clientY);
        ghost.style.display = '';
        const rowEl = hit && hit.closest ? hit.closest('.cm-tac-row') : null;
        if (target && target !== rowEl) target.classList.remove('drop');
        target = rowEl && rowEl.dataset.id !== r.id ? rowEl : null;
        if (target) target.classList.add('drop');
      };
      const up = () => {
        document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up);
        ghost.remove();
        if (target) { target.classList.remove('drop'); dropRows(r.id, target.dataset.id); }
      };
      document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
    }
    function dropRows(a, b) {
      const res = model.drop(a, b);
      // P6-S: the original's box (008f33e0: "Substitution" with one button);
      // a refusal without a box is silent, as in the original
      const box = () => res.message && notice(t(M.SUB_MSG.title), t(M.SUB_MSG[res.message]));
      if (!res.ok) { if (res.message) box(); else if (!model.rules) flash(res.why === 'no_subs' ? t('no_subs_left') : ''); return; }
      drawList(); drawRight(); refresh();
      box();
    }

    // ------------------------------------------------------- right half ---
    function showView(v) { ui.view = v; drawRight(); refresh(); }
    function drawRight() {
      const box = ui.right, r = ui.rightRect;
      box.textContent = '';
      if (ui.view === 'tetb') drawInstructions(box, r); else drawPitch(box, r);
    }
    // The pitch (P6-PITCH): PITCH's own drawing turned upright. The
    // horizontal layout and markings of src/render/pitch.js (the same
    // widget) are computed for an H x W widget and drawn through a
    // transposing transform, so the field keeps the original's
    // proportions in any box (letterboxed in grass, never stretched). The
    // grass is the original textures: stripes bitmap width >> 4 across the
    // length (009d5a80 with 'vert'), the border texture around.
    function slotXY(f, s) { return { x: f.x + Math.round(f.w * colX(s.col)), y: f.y + Math.round(f.h * ROW_Y[s.row]) }; }
    function drawPitch(box, r) {
      const turf = at(el('div', 'cm-tac-turf', box), { x: 0, y: 0, w: r.w, h: r.h });
      const g = pitchGeometry(r.w, r.h), f = g.field;
      const cv = at(el('canvas', 'cm-tac-grass', turf), { x: 0, y: 0, w: r.w, h: r.h });
      turf.dataset.field = [f.x, f.y, f.w, f.h].join(',');
      const paint = () => { if (cv.isConnected) paintPitch(cv, g, scale() * (root.devicePixelRatio || 1)); };
      paint();
      if (!grass) loadGrass(opts.data).then(paint, () => {});
      ui.field = f; ui.turf = turf; ui.pitch = g;
      const st = model.state;
      ui.dots = {};
      const rad = g.dot;
      for (const id of Object.keys(st.place)) {
        const r0 = model.row(id);
        const s = st.place[id], p = slotXY(f, s);
        const d = el('div', 'cm-tac-dot', turf);
        d.style.width = 2 * rad + 'px'; d.style.height = 2 * rad + 'px';
        d.style.left = (p.x - rad) + 'px'; d.style.top = (p.y - rad) + 'px';
        const keeper = s.row === -1;
        const kit = keeper ? KEEPER : (team.bg || [200, 0, 0]);
        d.style.background = rgb(kit);
        d.style.color = rgb(keeper ? [255, 255, 255] : (team.fg || [255, 255, 255]));
        if (keeper) d.classList.add('keeper');
        d.style.fontSize = g.font + 'px';
        el('span', 'n', d, String(r0 ? r0.num : ''));
        const lab = el('div', 'cm-tac-dotname', turf, r0 ? r0.pitchName : '');
        lab.style.left = (p.x - 60) + 'px'; lab.style.top = (p.y + g.labelDy) + 'px';
        lab.style.fontSize = LABEL_PX + 'px';
        d.dataset.id = id;
        // the injured man's dot is drawn faded (REF1 030)
        const v = model.view ? model.view(id) : null;
        if (v && v.injured) { d.classList.add('injured'); d.dataset.injured = '1'; }
        if (!ro) d.addEventListener('pointerdown', ev => startDotDrag(ev, id, d, lab));
        ui.dots[id] = d;
      }
    }
    function startDotDrag(ev, id, dot, lab) {
      ev.preventDefault();
      const f = ui.field, turf = ui.turf, k = scale(), rad = ui.pitch.dot, dy = ui.pitch.labelDy;
      const keeper = model.state.place[id].row === -1;
      const grid = [];
      // the faint slot grid of the original (t1/025): dot-sized discs
      if (!keeper) for (let row = 0; row < M.ROWS; row++) for (let col = 0; col < M.COLS; col++) {
        const p = slotXY(f, { col, row });
        const g = el('div', 'cm-tac-slot', turf);
        g.style.width = 2 * rad + 'px'; g.style.height = 2 * rad + 'px';
        g.style.left = (p.x - rad) + 'px'; g.style.top = (p.y - rad) + 'px';
        grid.push({ col, row, x: p.x, y: p.y });
      }
      const base = turf.getBoundingClientRect();
      let pos = null;
      const mv = e2 => {
        const x = (e2.clientX - base.left) / k, y = (e2.clientY - base.top) / k;
        dot.style.left = (x - rad) + 'px'; dot.style.top = (y - rad) + 'px';
        lab.style.left = (x - 60) + 'px'; lab.style.top = (y + dy) + 'px';
        pos = { x, y };
      };
      const up = () => {
        document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up);
        let best = null, bd = Infinity;
        if (pos) for (const g of grid) { const d2 = (g.x - pos.x) ** 2 + (g.y - pos.y) ** 2; if (d2 < bd) { bd = d2; best = g; } }
        if (best) model.move(id, { col: best.col, row: best.row });
        drawRight(); refresh();
      };
      document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
    }

    // Team instructions and team set pieces: the two panels' tables, rows
    // of a tick box and a dropdown or an explanation label ('lnkw').
    function drawInstructions(box, r) {
      const half = Math.round(r.h * 0.52);
      const sets = [[play.trees.teamInstructions, 'instructions', t('<%team#1-short> Team Instructions', { team: team.short || team.name }), { x: 0, y: 0, w: r.w, h: half - 4 }],
        [play.trees.teamSetPieces, 'setPieces', t('<%team#1-short> Set Piece Instructions', { team: team.short || team.name }), { x: 0, y: half, w: r.w, h: r.h - half }]];
      for (const [tree, group, title, rect] of sets) {
        const { body, client } = P.titledBox(document, box, rect, title);
        const tab = tree.children.find(c => c.kind === 'tabl');
        if (!tab) continue;
        const rowh = Number(tab.props.rowh) || 25;
        const values = group === 'setPieces' ? model.state.setPieces : model.state.instructions;
        const byId = {};
        tab.children.forEach(c => { if (c.props.id) byId[c.props.id] = c; });
        const colW = Math.floor(client.w / 2);
        tab.children.filter(c => c.kind === 'cbox').forEach(cb => {
          const rr = Number(cb.props.row) || 0, y = rr * rowh;
          const link = byId[cb.props.lnkw];
          const val = values[cb.props.id];
          const ticked = val != null;
          const lab = at(el('label', 'cm-tac-check', body), { x: 0, y, w: colW, h: rowh });
          const boxEl = el('span', 'cm-tac-tick' + (ticked ? ' on' : ''), lab, ticked ? '✓' : '');
          boxEl.setAttribute('role', 'checkbox');
          boxEl.setAttribute('aria-checked', ticked ? 'true' : 'false');
          boxEl.tabIndex = ro ? -1 : 0;
          const txt = el('span', 'cm-tac-ctext', lab, t(cb.props.text));
          txt.style.fontSize = fonts.control + 'px';
          if (cb.props.hint) lab.title = t(cb.props.hint);
          const toggle = () => {
            if (ro) return;
            let v = null;
            if (!ticked) v = link && link.kind === 'pbtn' ? String(link.props.slct || (link.props.itms[0] && link.props.itms[0].id)) : true;
            if (model.setInstruction(group, cb.props.id, v)) { drawRight(); refresh(); }
          };
          lab.addEventListener('click', ev => { ev.preventDefault(); toggle(); });
          boxEl.addEventListener('keydown', ev => { if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); toggle(); } });
          if (link && link.kind === 'pbtn') {
            const items = link.props.itms || [];
            const cur = items.find(i => String(i.id) === String(val));
            const word = cur ? t(cur.name) : t(DEFAULT_WORD[link.props.id] || 'Mixed');
            const b = skinButton(body, { x: colW, y: y + 2, w: client.w - colW, h: 21 }, word + '  ▼',
              (e2, btn) => listMenu(btn, items, id => { if (model.setInstruction(group, cb.props.id, String(id))) { drawRight(); refresh(); } }, null, String(val)),
              { id: link.props.id });
            b.querySelector('.lbl').style.justifyContent = 'flex-start';
            if (!ticked || ro) b.setEnabled(false);
          } else if (link && link.kind === 'labl' && ticked) {
            const l = at(el('div', 'cm-tac-expl', body), { x: colW, y, w: client.w - colW, h: rowh }, null);
            l.textContent = t(link.props.text);
            l.style.color = rgb(selc);
            l.style.fontSize = fonts.small + 'px';
          }
        });
      }
    }

    // -------------------------------------------------------------- menus ---
    function closeMenu() { if (ui.menu) { ui.menu.remove(); ui.menu = null; } }
    function placeMenu(m, anchor) {
      const k = scale(), b = anchor.getBoundingClientRect(), base = root_.getBoundingClientRect();
      m.style.left = Math.round((b.left - base.left) / k) + 'px';
      m.style.top = Math.round((b.bottom - base.top) / k + 2) + 'px';
      // keep it on the stage
      requestAnimationFrame(() => {
        const r = m.getBoundingClientRect();
        if ((r.bottom - base.top) / k > H) m.style.top = Math.max(0, Math.round((b.top - base.top) / k - r.height / k - 2)) + 'px';
        if ((r.right - base.left) / k > W) m.style.left = Math.max(0, Math.round(W - r.width / k - 4)) + 'px';
      });
    }
    // items: [{ name, id, itms? }]; onPick(id) or null (shown, not available here)
    function listMenu(anchor, items, onPick, enabled, checked) {
      if (ui.menu && ui.menu.anchor === anchor) { closeMenu(); return; }
      closeMenu();
      const m = el('div', 'cm-menu cm-tac-menu', root_);
      m.anchor = anchor;
      m.setAttribute('role', 'menu');
      SK.slice9(m, 'menu/box');
      (items || []).forEach(it => {
        if (it.id === '----') { el('div', 'cm-tac-sep', m); return; }
        const b = el('button', 'cm-menu-item', m, t(it.name));
        b.type = 'button';
        b.setAttribute('role', 'menuitem');
        b.dataset.id = it.id;
        const can = onPick && (!enabled || enabled.includes(it.id)) && !it.itms;
        if (checked != null && String(it.id) === checked) b.setAttribute('aria-checked', 'true');
        if (!can) { b.disabled = true; b.style.color = rgb(dscl); b.title = t('not_available'); }
        else b.addEventListener('click', () => { closeMenu(); onPick(it.id); });
      });
      placeMenu(m, anchor);
      ui.menu = m;
    }
    function fileMenu(anchor) {
      const items = (L.find(play.trees.tactics, 'film').props.itms || []);
      if (ui.menu && ui.menu.anchor === anchor) { closeMenu(); return; }
      closeMenu();
      const m = el('div', 'cm-menu cm-tac-menu', root_);
      m.anchor = anchor;
      m.setAttribute('role', 'menu');
      SK.slice9(m, 'menu/box');
      items.forEach(it => {
        if (it.id === '----') { el('div', 'cm-tac-sep', m); return; }
        const b = el('button', 'cm-menu-item', m, t(it.name) + (it.id === 'fqui' ? '  ▶' : ''));
        b.type = 'button';
        b.setAttribute('role', 'menuitem');
        b.dataset.id = it.id;
        if (it.id !== 'fqui' || ro) { b.disabled = true; b.style.color = rgb(dscl); return; }
        const sub = () => {
          if (m.sub) return;
          const s = el('div', 'cm-menu cm-tac-menu cm-tac-stock', root_);
          SK.slice9(s, 'menu/box');
          (play.stock || []).forEach(name => {
            const ok = !!M.formationSlots(name);
            const q = el('button', 'cm-menu-item', s, t(name));
            q.type = 'button'; q.dataset.id = name;
            if (!ok) { q.disabled = true; q.style.color = rgb(dscl); return; }
            q.addEventListener('click', () => { closeMenu(); if (model.quickLoad(name)) { drawList(); drawRight(); refresh(); } });
          });
          const k = scale(), bb = b.getBoundingClientRect(), base = root_.getBoundingClientRect();
          s.style.left = Math.round((bb.right - base.left) / k + 4) + 'px';
          s.style.top = Math.max(4, Math.round((bb.top - base.top) / k - 10)) + 'px';
          m.sub = s;
        };
        b.addEventListener('click', sub);
        b.addEventListener('pointerenter', sub);
      });
      const close0 = closeMenu;
      placeMenu(m, anchor);
      ui.menu = m;
      const orig = m.remove.bind(m);
      m.remove = () => { if (m.sub) m.sub.remove(); orig(); };
      void close0;
    }
    root_.addEventListener('pointerdown', ev => {
      if (ui.menu && !ui.menu.contains(ev.target) && !(ui.menu.sub && ui.menu.sub.contains(ev.target)) && ev.target !== ui.menu.anchor && !(ui.menu.anchor && ui.menu.anchor.contains(ev.target))) closeMenu();
    });

    // ------------------------------------------------------------ dialogs ---
    // The message boxes (P6-LOOK, §15 017/018): panels/dialog.xml (text,
    // then the buttons right-aligned on the last row; the box centred on the
    // screen) drawn with the skin's boxes/dialog pictures over its fill
    // colour; the title in yellow on the top border; the whole stage dimmed
    // behind, above everything of the screen.
    function box(title, lines, buttons, o) {
      closeDialog();
      const { d, dim, bs } = boxFrame(root_, { W, H, play, selc, txcl, fonts, measure }, title, lines, o);
      const made = buttons.map(([text, fn]) => {
        const w = measure(text, fonts.control) + 32;
        const holder = el('div', 'cm-dlg-btn', bs);
        holder.style.width = w + 'px';
        return skinButton(holder, { x: 0, y: 0, w, h: 22 }, text, fn);
      });
      ui.dialog = d; ui.dim = dim;
      made[made.length - 1].focus();
      return d;
    }
    function dialog(title, lines, onYes, o) {
      box(title, lines, [[t('No'), () => closeDialog()], [t('Yes'), () => { closeDialog(); onYes(); }]], o);
    }
    function closeDialog() {
      if (ui.dialog) { ui.dialog.remove(); ui.dialog = null; }
      if (ui.dim) { ui.dim.remove(); ui.dim = null; }
    }
    // P6-S: a box with one button (the original's message boxes of the
    // tactics screen, 009b9280 with 'NONE': OK_DIALOG, its "OK" button of
    // panels/dialog.xml); "\n" in the .ltf text breaks lines
    function notice(title, text, onOk) {
      const d = box(title, String(text).split(/\\n|\n/), [[t('OK'), () => { closeDialog(); if (onOk) onOk(); }]]);
      d.classList.add('cm-tac-notice');
    }
    // P6-S: leaving the screen in the match runs the original's checks
    // (005bdc60): the goalkeeper box, the injured players box; men still
    // injured with no substitution left are taken off. Returns false when
    // the screen stays.
    function leaveChecks() {
      if (!model.rules) return true;
      const r = model.confirmCheck();
      if (r.block) { notice(t(r.block.title), t(r.block.text)); return false; }
      if (r.takenOff.length) { drawList(); drawRight(); refresh(); }
      return true;
    }

    function action(id) {
      closeMenu();
      if (id === 'uchc') { if (model.undo()) { drawList(); drawRight(); refresh(); } return; }
      if (id === 'cchc') {
        // in the match the edit is dropped and the screen is left as any
        // way out of it is (the checks below)
        const back = () => { if (model.rules) { model.reset(); drawList(); drawRight(); refresh(); if (!leaveChecks()) return; if (model.modified()) return finish(true); } finish(false); };
        if (!model.modified()) return back();
        return dialog(t('Cancel Changes?'), [t('Do you want to discard all your changes?')], back);
      }
      if (id === 'cocc') {
        if (ro) return finish(false);
        if (!leaveChecks()) return;
        // P6-FLOW: the body as 0095c470 makes it (tactics-model.js
        // returnText); when it finds nothing there is no box. 005bdc60 then
        // goes straight back without sending the edit (open item: a man
        // taken off with nobody for him, and nothing else, would be lost
        // that way; the page still sends him, docs/substitutions.md §8)
        const info = model.returnInfo();
        ui.lastReturn = info;
        if (!info.changed) return finish(model.modified());
        const body = M.joinReturnText(info, t);
        // 005bdc60 gives the box 'widt' 500 and 'heig' 400 (00985240)
        return dialog(t('Return to match?'), body.split('\n'), () => finish(true), { maxW: 500, maxH: 400 });
      }
    }
    // P6-FLOW: with a change kept in the match the screen stays while it
    // goes in, the "Match Setup" box over it (§16 018); onClose may return
    // a promise for that
    function finish(keep) {
      const changes = keep ? model.changes(opts.side) : [];
      if (!(keep && model.inMatch && changes.length)) {
        close();
        if (opts.onClose) opts.onClose(changes, keep);
        return;
      }
      closeMenu(); closeDialog();
      document.removeEventListener('keydown', onKey, true);
      const busy = processing({ stage, data: opts.data, play, layout: lay });
      ui.busy = busy;
      if (opts.onBusy) opts.onBusy(true);
      let r;
      try { r = opts.onClose ? opts.onClose(changes, keep) : null; } catch (e) { r = Promise.reject(e); }
      const done = () => { busy.close(); ui.busy = null; close(); if (opts.onBusy) opts.onBusy(false); };
      Promise.resolve(r).then(done, e => { console.warn('[tactics] ' + (e && e.message || e)); done(); });
    }

    // -------------------------------------------------------------- state ---
    let flashTimer = null;
    function flash(text) {
      if (!text) return;
      ui.subtitle.textContent = text;
      clearTimeout(flashTimer);
      flashTimer = setTimeout(refresh, 1800);
    }
    function refresh() {
      // the tactic's name and " [Modified]" (005be8b0); the original shows
      // no count of substitutions left: kept for tests as a data attribute
      const name = model.state.tacticName;
      ui.subtitle.textContent = ((name ? t(name) : '') + (model.modified() ? ' [' + t('Modified') + ']' : '')).trim();
      root_.dataset.subsLeft = String(model.subsLeft());
      if (ui.foot.uchc) ui.foot.uchc.setEnabled(model.canUndo());
      if (ui.posnBtn) ui.posnBtn.setEnabled(ui.view !== 'posn');
    }
    function scale() {
      const r = stage.getBoundingClientRect();
      return r.width && W ? r.width / W : 1;
    }
    function onKey(ev) {
      if (ev.key === 'Escape') { ev.stopPropagation(); if (ui.dialog) closeDialog(); else if (ui.menu) closeMenu(); else action(ro ? 'cocc' : 'cchc'); }
    }
    document.addEventListener('keydown', onKey, true);
    function close() {
      closeMenu(); closeDialog();
      document.removeEventListener('keydown', onKey, true);
      if (acts) acts.style.visibility = '';
      if (ticker) ticker.style.visibility = '';
      if (dateBox) { dateBox.remove(); dateBox = null; }
      hidden.forEach(x => { x.style.visibility = ''; });
      if (navBtn) { navBtn.removeEventListener('click', navClick, true); if (navLbl) navLbl.textContent = navText; if (opts.finished) navBtn.disabled = navWasDisabled; }
      root_.remove();
    }

    build();
    showDate();
    return { close, el: root_, model, action, showView, rebuild: build, get view() { return ui.view; }, get lastReturn() { return ui.lastReturn || null; } };
  }

  // The message box's frame (P6-LOOK, §15 017/018): panels/dialog.xml (text,
  // then the buttons right-aligned on the last row; the box centred on the
  // screen) drawn with the skin's boxes/dialog pictures over its fill
  // colour; the title in yellow on the top border; the whole stage dimmed
  // behind. Width from the longest line, as the dialog's text field sizes
  // itself, up to o.maxW (the box's 'widt'); o.maxH caps the height.
  function boxFrame(host, env, title, lines, o) {
    o = o || {};
    const { W, H, play, selc, txcl, fonts, measure } = env;
    const rgb = (c, a) => SK.rgbCss(c, a);
    const mk = (tag, cls, parent, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; parent.appendChild(e); return e; };
    const dim = mk('div', 'cm-tac-dim', host);
    Object.assign(dim.style, { left: '0px', top: '0px', width: W + 'px', height: H + 'px' });
    dim.setAttribute('aria-hidden', 'true');
    const d = mk('div', 'cm-dialog cm-tac-dialog', host);
    d.setAttribute('role', 'alertdialog');
    d.setAttribute('aria-modal', 'true');
    const DB = (play && play.dialogBox) || {};
    const fill = mk('span', 'cm-tac-dlg-fill', d);
    fill.style.background = rgb(DB.colour || [0, 50, 90], DB.tran == null ? 0.9 : DB.tran);
    if (SK.asset('boxes/dialog_top_left')) SK.slice9(d, 'boxes/dialog');
    else SK.slice9(d, 'boxes/plain');
    const h = mk('h2', 'cm-tac-dlg-title', d, title);
    h.id = 'cm-tac-dlg-title';
    d.setAttribute('aria-labelledby', h.id);
    h.style.color = rgb(selc);
    h.style.fontSize = fonts.text + 'px';
    const body = mk('div', 'cm-tac-dlg-body', d);
    lines.forEach(s => { const p = mk('p', 'cm-tac-dlg-text', body, s); p.style.fontSize = fonts.text + 'px'; p.style.color = rgb(txcl); if (!s) p.style.minHeight = '1.2em'; });
    const bs = mk('div', 'cm-tac-dlg-btns', d);
    const tw = Math.max(measure(title, fonts.text), ...lines.map(s => measure(s, fonts.text)));
    d.style.width = Math.min(W - 80, o.maxW || Infinity, Math.max(260, tw + 48)) + 'px';
    if (o.maxH) d.style.maxHeight = o.maxH + 'px';
    return { d, dim, bs, body };
  }

  // P6-FLOW (§16 018): after Yes on "Return to match?" the original shows
  // the processing box, its title and text by their .ltf keys (005bd760, when the
  // edit differs from the copy +0x1eb8: 008f2150) while the change goes in,
  // with no button. Drawn on the stage over the match screen; close() takes
  // it away.
  function processing(opts) {
    const S = opts.data.settings || {};
    const stage = opts.stage, lay = opts.layout;
    const fonts = { control: pt(S.cnsn || 9), text: pt(S.txsn || 10) };
    const host = el('div', 'cm-tac-busy', stage);
    at(host, { x: 0, y: 0, w: lay.W, h: lay.H });
    const measure = (text, px) => {
      const c = measure.c || (measure.c = document.createElement('canvas').getContext('2d'));
      c.font = 'bold ' + px + 'px CMText, sans-serif';
      return Math.ceil(c.measureText(text).width);
    };
    const lines = String(t('Processing...\\n\\nPlease wait')).split(/\\n|\n/);
    const f = boxFrame(host, { W: lay.W, H: lay.H, play: opts.play, selc: S.selc || [255, 255, 51],
      txcl: Array.isArray(S.txcl) ? S.txcl : [255, 255, 255], fonts, measure }, t('Match Setup'), lines);
    f.d.classList.add('cm-tac-processing');
    f.d.setAttribute('aria-busy', 'true');
    f.bs.remove();
    return { el: host, close() { host.remove(); } };
  }

  const api = { open, processing, pitchGeometry, ROW_Y, colX };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMTacticsScreen = api;
})(this);
