// The match screen (plan M8): the original's global panels (menu bar, info
// bar), screens/match.xml and the skin's match title bar, laid out by
// CMLayout with the exe's attachment rules and drawn with the skin images.
//
// Boundaries:
// - Data comes from a driver (src/ui/mock-driver.js documents the
//   interface); the screen never runs match logic and never draws random
//   numbers.
// - The 2D pitch is stream D's renderer: CMRender.create(canvas, options)
//   with draw(frame) and resize(). Without src/render a placeholder canvas
//   is drawn; see mountPitch() below.
// - Text: Chinese (text-zh.js); commentary from events.cfg via CMCommentary.
(function (root) {
  'use strict';

  const L = root.CMLayout, SK = root.CMSkin, CM = root.CMCommentary, TX = root.CMText;
  const t = (k, v) => TX.t(k, v);
  const pt = v => Math.round(v * 4 / 3);          // skin font sizes are points
  const rgb = SK.rgbCss;

  // Sizes the exe gives widget kinds from their skin images (not in XML).
  const KIND_SIZE = {
    meno: { h: 42 }, mnp3: { h: 42 }, reci: { h: 42 },   // menubar/option_* are 42 high
    tab3: { h: 22 },                                     // tabs/* are 22 high
    abtn: { h: 22 }, pbtn: { h: 22 },                    // button/* are 22 high
    tick: { h: 21 },                                     // ticker/frame_* are 21 high
  };

  function el(tag, cls, parent, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function place(e, abs, base) {
    e.style.left = (abs.x - base.x) + 'px';
    e.style.top = (abs.y - base.y) + 'px';
    e.style.width = Math.max(0, abs.w) + 'px';
    e.style.height = Math.max(0, abs.h) + 'px';
  }

  function create(host, opts) {
    const data = opts.data;
    const driver = opts.driver;
    const S = data.settings;
    const selc = S.selc || [255, 255, 51];
    const dscl = S.dscl || [160, 160, 160];
    const textColour = Array.isArray(S.txcl) ? S.txcl : [255, 255, 255];
    const fonts = {
      control: pt(S.cnsn || 9), controlSmall: pt(S.cnss || 7), title: pt(S.tlss || 22),
      text: pt(S.txsn || 10), textSmall: pt(S.txss || 9),
    };
    SK.setAssets(data.assets || {});
    // The original's own Chinese UI strings (languages/*.ltf), when built.
    if (TX.setOriginal) TX.setOriginal(data.lang || null);
    const commentaryDb = data.commentary && data.commentary.events ? data.commentary : CM.placeholderDb();
    const placeholderDb = CM.placeholderDb();
    const matchColours = data.trees.match.colours;
    const teams = driver.teams;

    const ui = {
      panel: opts.initialPanel || L.find(data.trees.match, 'pnls').props.dflt || 'bmin',
      refs: {}, panels: {}, renderer: null, commentary: { lines: [], idx: 0, until: 0, shownAt: 0 },
      popup: null, dialog: null,
    };

    host.classList.add('cm-host');
    const stage = el('div', 'cm-stage', host);
    stage.setAttribute('role', 'application');
    stage.setAttribute('aria-label', '比赛界面');

    // ----------------------------------------------------------- layout ---

    function intrinsic(node) {
      if (node.kind === 'mttp') return { h: L.num(data.trees.titleBar.props.heig, 80) };
      if (node.kind === 'cmmp') return { w: L.num(data.trees.menuBar.props.widt, 90) };
      if (node.kind === 'infp') return { h: L.num(data.trees.infoBar.props.heig, 30) };
      if (node.kind === 'cmtp') return { h: 84 };
      if (node.kind === 'pict') {
        const a = SK.asset(node.props.file + '_left') || SK.asset(node.props.file + '_top') || SK.asset(node.props.file);
        // asiz: take the picture's own size on that axis ('horizontal' for the
        // menu bar strip: 90 wide, so it no longer shows past the bar).
        if (a && node.props.asiz) {
          const z = String(node.props.asiz);
          if (z.includes('horizontal')) return { w: a.w };
          if (z.includes('all')) return { w: a.w, h: a.h };
          return { h: a.h };
        }
      }
      if ((node.kind === 'abtn' || node.kind === 'pbtn') && node.measure) return { w: node.measure, h: 22 };
      return KIND_SIZE[node.kind] || null;
    }

    function measureText(s, px) {
      const c = measureText.c || (measureText.c = document.createElement('canvas').getContext('2d'));
      c.font = 'bold ' + px + 'px ' + getComputedStyle(stage).fontFamily;
      return Math.ceil(c.measureText(s).width);
    }

    // A PLAIN_BOX ('pbox') places its children inside its box image's
    // borders: client rect = box rect shrunk by the image's brdl/brdt/
    // brdr/brdb (009dacc0 -> 009d3570, metrics 009d31a0; ter skin
    // boxes/plain.xml: 3 on every side). This is the 3 px between the
    // commentary bar and the possession bar / commentary box.
    const PLAIN_BORDER = 3;
    function clientInset(node) {
      return node.kind === 'pbox' ? { l: PLAIN_BORDER, t: PLAIN_BORDER, r: PLAIN_BORDER, b: PLAIN_BORDER } : null;
    }

    function computeLayout(W, H) {
      const lay = o => Object.assign({ intrinsic, clientInset, defaultWidth: L.num(S.dcwd, 128), defaultHeight: L.num(S.dcht, 20) }, o);
      const global = L.clone(data.trees.global);
      L.layout(global, { x: 0, y: 0, w: W, h: H }, lay());
      const menu = L.find(global, 'menu').abs, info = L.find(global, 'info').abs;
      // The screen takes the space the visible global panels leave in their
      // box, less 8 on each side (FILL_SPACE, see layout.js fillSpace). In a
      // match the global title bar and tab panels are hidden, so only the
      // menu bar and the info bar count: x 95, 921 wide at 1024 x 768.
      const content = L.fillSpace({ x: 0, y: 0, w: W, h: H }, [menu, info], 8);

      const match = L.clone(data.trees.match);
      L.layout(match, content, lay());

      const menuBar = L.clone(data.trees.menuBar);
      // In a match the date box and Continue are hidden and the match
      // clock and Play/Pause are shown (reference screenshots).
      L.find(menuBar, 'gamd').props.hidn = '1';
      L.find(menuBar, 'mttm').props.hidn = '0';
      L.find(menuBar, 'cont').props.hidn = '1';
      L.find(menuBar, 'mtpl').props.hidn = '0';
      L.layout(menuBar, menu, lay());

      const infoBar = L.clone(data.trees.infoBar);
      const acts = L.find(infoBar, 'acts');
      // The match screen adds its action buttons to the info bar's action
      // box (the exe does this in code; texts from match controls.xml).
      const btn = (id, kind, text) => ({ kind, id, props: { text }, colours: {}, layouts: [], children: [], measure: measureText(text, fonts.control) + 32 });
      acts.children.push(btn('opts', 'pbtn', t('options') + ' ▼'));
      acts.children.push(btn('htac', 'abtn', t('tactics_of', { team: teams[0].short })));
      acts.children.push(btn('atac', 'abtn', t('tactics_of', { team: teams[1].short })));
      // 005a0660: while a highlight or replay plays, Options and both Tactics
      // buttons are hidden and the 'repl' button shows "Exit Replay",
      // "Exit Highlights" (a run of highlights) or "Exit Highlight". Its
      // place comes from a second pass with only that button visible.
      const exitText = [t('Exit Highlight'), t('Exit Highlights'), t('Exit Replay')]
        .reduce((a, s) => (measureText(s, fonts.control) > measureText(a, fonts.control) ? s : a));
      const repl = btn('repl', 'abtn', exitText);
      const alt = L.clone(infoBar);
      for (const id of ['opts', 'htac', 'atac']) L.find(alt, id).props.hidn = '1';
      L.find(alt, 'acts').children.push(Object.assign(L.clone(repl), { props: { text: exitText } }));
      L.layout(alt, info, lay());
      L.layout(infoBar, info, lay());
      repl.props.hidn = '1';
      repl.abs = L.find(alt, 'repl').abs;
      acts.children.push(repl);

      const mttp = L.find(match, 'mttl');
      const titleBar = L.clone(data.trees.titleBar);
      L.layout(titleBar, mttp.abs, lay());
      return { W, H, global, match, menuBar, infoBar, titleBar };
    }

    // ------------------------------------------------------------ render ---

    // Web scaling (docs/ui-notes.md §10): lay out at the logical size
    // from CMLayout.screenScale, then scale the stage uniformly with a CSS
    // transform. Canvases draw at logical size x pixelRatio() so text and
    // dots stay sharp. At 1024 x 768 the scale is 1 and no transform is set.
    ui.scale = 1;
    const pixelRatio = () => ui.scale * (root.devicePixelRatio || 1);
    function build() {
      const fit = L.screenScale(host.clientWidth || 1024, host.clientHeight || 768);
      const W = fit.w, H = fit.h;
      ui.scale = fit.scale;
      const L0 = computeLayout(W, H);
      ui.layout = L0;
      stage.textContent = '';
      ui.refs = {}; ui.panels = {};
      if (ui.renderer && ui.renderer.destroy) ui.renderer.destroy();
      ui.renderer = null;
      stage.style.width = W + 'px'; stage.style.height = H + 'px';
      stage.style.transform = ui.scale === 1 ? '' : 'scale(' + ui.scale + ')';
      stage.style.transformOrigin = ui.scale === 1 ? '' : '0 0';
      const base = { x: 0, y: 0 };
      // Background picture, darkened by the skin's bgcl at bgop.
      const bg = el('div', 'cm-bg', stage);
      place(bg, { x: 0, y: 0, w: W, h: H }, base);
      const pic = SK.asset('bg/default');
      if (pic) bg.style.backgroundImage = 'url("' + pic.url + '")';
      const shade = el('div', 'cm-bg-shade', bg);
      shade.style.background = rgb(S.bgcl || [0, 0, 0], L.num(S.bgop, 0.7));

      renderTree(L0.menuBar, stage, base);
      renderTree(L0.infoBar, stage, base);
      renderTree(L0.match, stage, base);
      update();
    }

    function renderTree(node, parentEl, parentAbs) {
      const e = el('div', 'w w-' + node.kind, parentEl);
      place(e, node.abs, parentAbs);
      if (node.id) { e.dataset.id = node.id; if (!ui.refs[node.id]) ui.refs[node.id] = e; }
      if (L.isHidden(node)) e.hidden = true;
      const r = RENDER[node.kind] || RENDER[node.id];
      const skipKids = r ? r(node, e) : false;
      if (!skipKids) for (const c of node.children) renderTree(c, e, node.abs);
      return e;
    }

    const colourOf = (c, dflt) => (c === 'selection' ? selc : Array.isArray(c) ? c : dflt);

    function label(e, text, px, colour, align) {
      const s = el('span', 'lbl', e, text);
      s.style.fontSize = px + 'px';
      if (colour) s.style.color = rgb(colour);
      if (align) s.style.justifyContent = align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center';
      return s;
    }

    function skinButton(e, base, text, colour, onClick, opts2) {
      opts2 = opts2 || {};
      const b = el('button', 'cm-btn', e);
      b.type = 'button';
      SK.slice3(b, base);
      const s = el('span', 'lbl', b, text);
      s.style.fontSize = (opts2.px || fonts.control) + 'px';
      s.style.color = rgb(colour || textColour);
      const state = st => SK.slice3(b, base, st);
      b.addEventListener('pointerenter', () => !b.disabled && !opts2.inert && state('over'));
      b.addEventListener('pointerleave', () => state(b.disabled ? 'disabled' : null));
      b.addEventListener('pointerdown', () => !b.disabled && !opts2.inert && state('clicked'));
      b.addEventListener('pointerup', () => !b.disabled && !opts2.inert && state('over'));
      if (onClick) b.addEventListener('click', onClick);
      if (opts2.disabled) { b.disabled = true; state('disabled'); s.style.color = rgb(dscl); }
      // Shell buttons that lead to other screens: drawn as in the original,
      // announced as unavailable, no action in this phase.
      if (opts2.inert) { b.setAttribute('aria-disabled', 'true'); b.tabIndex = -1; b.title = t('not_available'); }
      if (opts2.title) b.setAttribute('aria-label', opts2.title);
      return b;
    }

    const RENDER = {
      // --- pictures ---
      pict(node, e) {
        const f = node.props.file;
        if (f === 'panels/menubar') SK.slice3v(e, f);
        else if (f === 'panels/titlebar' && (node.id === 'hpic' || node.id === 'apic')) {
          const team = teams[node.id === 'hpic' ? 0 : 1];
          SK.slice3Tinted(e, f, team.bg);
        } else if (SK.asset(f + '_left')) SK.slice3(e, f);
        else if (SK.asset(f)) { e.style.backgroundImage = 'url("' + SK.asset(f).url + '")'; e.style.backgroundRepeat = 'no-repeat'; }
        return true;
      },
      // --- title bar texts ---
      text(node, e) {
        if (node.id === 'tea1' || node.id === 'tea2') {
          const team = teams[node.id === 'tea1' ? 0 : 1];
          const s = label(e, team.name, fonts.title, team.fg, node.props.algn);
          s.classList.add('title');
        }
        return true;
      },
      labl(node, e) {
        const id = node.id;
        if (id === 'hgls' || id === 'agls') {
          const s = label(e, '0', pt(L.num(node.props.size, 18)), colourOf(node.colours.colr, [0, 0, 0]));
          s.setAttribute('aria-live', 'polite');
          ui.refs[id + ':text'] = s;
        } else if (id === 'vers') {
          label(e, data.version || '4.1.5', fonts.controlSmall, colourOf(node.colours.colr, selc));
        } else if (id === 'cmnt') {
          const s = label(e, '', pt(L.num(node.props.size, 13)), null, 'centre');
          s.setAttribute('aria-live', 'polite');
          ui.refs['cmnt:text'] = s;
        } else if (node.props.text && node.props.text !== 'version') {
          label(e, t(node.props.text), fonts.control, colourOf(node.colours.colr, textColour));
        }
        return true;
      },
      // --- menu bar ---
      mttm(node, e) {
        const half = label(e, '', fonts.controlSmall, textColour);
        half.classList.add('mttm-half');
        const min = label(e, '', fonts.title - 3, textColour);
        min.classList.add('mttm-min');
        ui.refs['mttm:half'] = half; ui.refs['mttm:min'] = min;
        return true;
      },
      meno(node, e) {
        if (node.id === 'prev' && opts.onBack) {
          // P3-UI2: back to the match picker when the page came from it
          skinButton(e, 'menubar/' + node.id, '', null, () => opts.onBack(), { title: t('back_to_pick') });
        } else if (node.id === 'prev' || node.id === 'next') {
          skinButton(e, 'menubar/' + node.id, '', null, null, { inert: true, title: t(node.props.hint || '') });
        } else if (node.id === 'mtpl') {
          const b = skinButton(e, 'menubar/option', t('pause'), colourOf(node.colours.colr, selc), () => driver.toggle(), { title: t('pause') + '（空格）' });
          b.setAttribute('aria-keyshortcuts', 'Space');
          ui.refs['mtpl:btn'] = b;
        } else if (node.props.text) {
          skinButton(e, 'menubar/option', t(node.props.text), colourOf(node.colours.colr, textColour), null, { inert: true });
        }
        return true;
      },
      mnp3(node, e) {
        const name = node.id === 'mang' ? (opts.managerName || '经理') : t(node.props.text || '');
        skinButton(e, 'menubar/option', name, colourOf(node.colours.colr, textColour), null, { inert: true });
        return true;
      },
      reci(node, e) { return RENDER.mnp3(node, e); },
      urnp() { return true; },
      // --- info bar ---
      tick(node, e) {
        e.classList.add('cm-ticker');
        SK.slice3(e, 'ticker/frame');
        const s = label(e, teams[0].name + ' 对 ' + teams[1].name, fonts.control, colourOf(node.colours.colr, [0, 255, 255]));
        s.style.color = 'rgb(121,206,255)';
        return true;
      },
      prgp() { return true; },
      pbtn(node, e) {
        if (node.id === 'opts') {
          const b = skinButton(e, 'button/button', node.props.text, textColour, () => openOptions(b));
          b.setAttribute('aria-haspopup', 'menu');
          b.setAttribute('aria-keyshortcuts', 'O');
          ui.refs['opts:btn'] = b;
        }
        return true;
      },
      abtn(node, e) {
        if (node.id === 'htac' || node.id === 'atac') {
          const side = node.id === 'htac' ? 0 : 1;
          const b = skinButton(e, 'button/button', node.props.text, textColour, () => openTactics(side, b));
          b.setAttribute('aria-haspopup', 'dialog');
        }
        if (node.id === 'repl') {
          const b = skinButton(e, 'button/button', node.props.text, textColour, () => exitHighlights());
          ui.refs['repl:btn'] = b;
        }
        return true;
      },
      // --- match screen ---
      mttp() { // the title bar is drawn from the skin's match title bar tree
        renderTree(ui.layout.titleBar, stage, { x: 0, y: 0 });
        return true;
      },
      mbox(node, e) { buildPanels(node, e); return true; },
      pbox(node, e) {
        // The commentary bar shows the ter skin's boxes/plain picture (white
        // at alpha 0x26 with rounded 6 px corners), measured on the 4.1.5
        // videos (box over the background = background * 0.85 + 38). The
        // widget's 'darkened' style (bit 0x40, painter 0098dc00 halves every
        // channel) is not what the recordings show, so it is not applied.
        if (node.id === 'cmif') SK.slice9(e, 'boxes/plain');
        if (node.id === 'cmpc') { e.classList.add('thin-border'); ui.refs['cmpc:box'] = e; }
        return false;
      },
      poss(node, e) { buildPossession(node, e); return true; },
      mtct() { return true; },
    };

    // ------------------------------------------------------- panels box ---

    function buildPanels(node, e) {
      const tabsTop = L.num((node.props.tprp || {}).tabs, 5);
      const bottomOffs = L.num((node.props.bprp || {}).offs, 5);
      const all = node.children;
      const top = all.slice(0, Math.min(tabsTop, bottomOffs)).filter(p => !L.isHidden(p));
      // Latest scores and the league table are hidden unless the session
      // says otherwise (00599540 'ithd' mlsp / mltp, flags from message 0xf:
      // 00594f10, rules MATCH_SERVER_GAME vf19 0042a160 / vf18 0042ba60):
      // a driver whose fixture carries the rule decides; otherwise (mock)
      // both show, the league table unless opts.leagueMatch is false.
      const fxr = (driver.state && driver.state.fixture) || {};
      const shows = id => (id === 'mlsp' ? fxr.otherMatches !== false
        : id === 'mltp' ? fxr.leagueStage !== false && opts.leagueMatch !== false : true);
      const bottom = all.slice(bottomOffs).filter(p => !L.isHidden(p) && shows(p.id));
      const TAB_H = KIND_SIZE.tab3.h;
      const W = node.abs.w, H = node.abs.h;
      const body = el('div', 'cm-panel-body', e);
      Object.assign(body.style, { left: '0px', top: TAB_H + 'px', width: W + 'px', height: (H - 2 * TAB_H) + 'px' });
      ui.refs['pnls:body'] = body;
      ui.bodySize = { w: W, h: H - 2 * TAB_H };
      const bars = [];
      const makeBar = (list, y, name) => {
        const bar = el('div', 'cm-tabs', e);
        bar.setAttribute('role', 'tablist');
        bar.setAttribute('aria-label', name);
        Object.assign(bar.style, { left: '0px', top: y + 'px', width: W + 'px', height: TAB_H + 'px' });
        const n = list.length;
        list.forEach((p, i) => {
          const x0 = Math.round(i * W / n), x1 = Math.round((i + 1) * W / n);
          const tab = el('button', 'cm-tab', bar);
          tab.type = 'button';
          tab.setAttribute('role', 'tab');
          tab.dataset.panel = p.id;
          tab.dataset.pos = i === 0 ? 'first' : i === n - 1 ? 'last' : 'normal';
          Object.assign(tab.style, { left: x0 + 'px', width: (x1 - x0) + 'px' });
          let title = t(p.props.title);
          if (p.id === 'hfms') title = t('stats_of', { team: teams[0].short });
          if (p.id === 'afms') title = t('stats_of', { team: teams[1].short });
          el('span', 'lbl', tab, title).style.fontSize = fonts.control + 'px';
          tab.addEventListener('click', () => { if (!tab.getAttribute('aria-disabled')) selectPanel(p.id, true); });
          tab.addEventListener('keydown', ev => {
            const tabs = [...bar.querySelectorAll('.cm-tab')];
            const k = tabs.indexOf(tab);
            let j = null;
            if (ev.key === 'ArrowRight') j = (k + 1) % tabs.length;
            else if (ev.key === 'ArrowLeft') j = (k - 1 + tabs.length) % tabs.length;
            else if (ev.key === 'Home') j = 0;
            else if (ev.key === 'End') j = tabs.length - 1;
            if (j != null) { ev.preventDefault(); tabs[j].focus(); }
          });
        });
        bars.push(bar);
      };
      makeBar(top, 0, '比赛面板');
      makeBar(bottom, H - TAB_H, '统计面板');
      ui.tabBars = bars;
      for (const p of top.concat(bottom)) {
        const pe = el('div', 'cm-panel cm-panel-' + p.kind, body);
        pe.setAttribute('role', 'tabpanel');
        pe.hidden = true;
        ui.panels[p.id] = { node: p, el: pe };
      }
      selectPanel(ui.panel, false);
    }

    function tabState(tab, sel, dis) {
      const pos = tab.dataset.pos;
      SK.slice3(tab, 'tabs/' + pos, dis ? 'disabled' : sel ? 'selected' : null);
      tab.querySelector('.lbl').style.color = rgb(dis ? dscl : sel ? selc : textColour);
    }

    function selectPanel(id, focus) {
      if (!ui.panels[id]) id = Object.keys(ui.panels)[0];
      ui.panel = id;
      for (const k in ui.panels) ui.panels[k].el.hidden = k !== id;
      for (const bar of ui.tabBars || []) {
        for (const tab of bar.querySelectorAll('.cm-tab')) {
          const sel = tab.dataset.panel === id;
          const dis = tab.dataset.panel === 'mtrp' && !driver.state.finished;
          tab.setAttribute('aria-selected', sel ? 'true' : 'false');
          if (dis) tab.setAttribute('aria-disabled', 'true'); else tab.removeAttribute('aria-disabled');
          tab.tabIndex = sel || (!bar.querySelector('[aria-selected="true"]') && tab === bar.firstChild) ? 0 : -1;
          tabState(tab, sel, dis);
        }
        if (!bar.querySelector('[tabindex="0"]') && bar.firstChild) bar.firstChild.tabIndex = 0;
      }
      if (id === 'hilg') mountPitch();
      renderPanel(id);
      if (ui.commentary) paintCommentary();
      if (focus) {
        const tab = stage.querySelector('.cm-tab[data-panel="' + id + '"]');
        if (tab) tab.focus();
      }
    }

    // -------------------------------------------------------- 2D pitch ---

    // Integration point for stream D (src/render). The renderer owns the
    // whole panel: pitch picture, players, ball, clock box and player
    // markers. This side only provides the canvas, the teams and frames.
    const PITCH_INSET = 4;
    function mountPitch() {
      const p = ui.panels.hilg;
      if (!p || p.canvas) return;
      const c = el('canvas', 'cm-pitch', p.el);
      c.setAttribute('aria-label', '2D 球场');
      const dpr = pixelRatio();
      // The pitch widget keeps the default stks inset of 4 (009a8fa0): at
      // 1024 x 768 the 921 x 542 body gives a 913 x 534 widget at x 99.
      // (Before the screen's FILL_SPACE rule was read, the body was 920 at
      // x 96 and a measured 911 stood in for this.)
      const inset = PITCH_INSET;
      const w = ui.bodySize.w - 2 * inset, h = ui.bodySize.h - 2 * inset;
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      c.style.width = w + 'px'; c.style.height = h + 'px';
      c.style.left = inset + 'px'; c.style.top = inset + 'px';
      p.canvas = c;
      const R = opts.renderer || root.CMRender;
      if (R && typeof R.create === 'function') {
        try {
          ui.renderer = R.create(c, Object.assign({
            assetBase: data.renderAssetBase, sources: data.renderSources || null,
            teams: renderTeams(), fontFamily: getComputedStyle(stage).fontFamily, showClock: true,
            letters: iconLetters(), sideline: { upSide: 0 }, devicePixelRatio: dpr,
          }, turfOptions(), opts.renderOptions || {}));
          if (ui.renderer.ready && ui.renderer.ready.catch) ui.renderer.ready.catch(err => console.error(err));
        } catch (err) { console.error('CMRender.create failed', err); ui.renderer = null; }
      }
      if (!ui.renderer) drawPlaceholderPitch(c);
    }
    // Team colours and numbers in the renderer's format (0xAARRGGBB).
    const argb = c => (0xff000000 | (c[0] << 16) | (c[1] << 8) | c[2]) >>> 0;
    const RI = root.CMRenderIcons;
    // Turf inputs from the match data the screen has. The grain seed is the
    // kick-off SI_DATE packed by 00995b30, modulo 10 (00595180). SI_DATE:
    // +4 day of the year counted from 0 (1 January = 0: the month tables
    // 00d44270 / 00d44288 start at -1, day of month 00976110), +6 year, +8
    // the kick-off time slot: 0 = no time, otherwise 06:00 + (slot - 1) x
    // 15 minutes (date text 009957f0). With the raw date (fixture.siDate
    // { day, year, flag }) the seed is exact; an ISO string gives the same
    // values when it carries the kick-off time ("2003-08-16T15:00" -> slot
    // 37), otherwise the slot is 0. Wear inputs: wearAmount in
    // render/pitch.js (stadium flag, capacity, temperature), when known.
    function timeSlot(h, min) {
      const q = (h - 6) * 4 + Math.trunc(min / 15);
      return q >= 0 && q < 127 ? q + 1 : 0;
    }
    function turfOptions() {
      const P = root.CMRenderPitch, fx = (driver.state && driver.state.fixture) || {};
      const o = {};
      if (P && P.grassSeedOfDate) {
        let d = fx.siDate;
        if (!d && typeof fx.date === 'string') {
          const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(fx.date);
          if (m) {
            const y = +m[1], t0 = Date.UTC(y, 0, 1), t1 = Date.UTC(y, +m[2] - 1, +m[3]);
            d = { year: y, day: Math.round((t1 - t0) / 86400000), flag: m[4] ? timeSlot(+m[4], +m[5]) : 0 };
          }
        }
        if (d) o.grassSeed = P.grassSeedOfDate(d.year, d.day, d.flag || 0);
      }
      if (fx.covered != null || fx.capacity != null || fx.temperature != null)
        o.wearInputs = { covered: !!fx.covered, capacity: fx.capacity, temperature: fx.temperature };
      if (fx.condition != null) o.condition = fx.condition;
      return o;
    }
    function renderTeams() {
      return teams.map((tm, side) => {
        const list = driver.active ? driver.active(side) : tm.players;
        return {
          // A driver with engine state gives the dot colours the team holds
          // (MATCH_TEAM +0x4b4..; the kit choice uses the engine RNG);
          // otherwise create_squad's rule turns the club colours into them.
          kit: tm.kit || (RI && RI.squadKit ? RI.squadKit({ foreground: argb(tm.fg), background: argb(tm.bg), trim: argb(tm.trim || tm.fg) })
            : { fill: argb(tm.bg), outline: argb(tm.fg), text: argb(tm.fg) }),
          gk: tm.gk || (side ? { fill: 0xfff0a000, outline: 0xff000000, text: 0xff000000 } : { fill: 0xff2a8c2a, outline: 0xff000000, text: 0xffffffff }),
          // Icon names (00595770): the full name for a person whose +0x784
          // is set, else the short form.
          numbers: list.map(p => (p ? p.num : null)),
          names: list.map(p => (p ? (p.fullName ? p.name : p.surname || p.name.split(' ').slice(1).join(' ')) : null)), gkSlot: 0,
          // Everyone off the pitch keeps his squad slot: unused substitutes
          // (11 + bench order) and, with a recorded squad, those who left.
          subs: tm.squad ? tm.squad.map((p, i) => (list.includes(p) ? null : { slot: i, num: p.num, keeper: p.pos === 'GK' && !p.subbedOff }))
            .filter(Boolean)
            : (tm.bench || []).map((p, i) => (list.includes(p) || p.used ? null : { slot: 11 + i, num: p.num, keeper: p.pos === 'GK' }))
              .filter(Boolean),
        };
      });
    }
    // Official and physio letters are translated strings of the original
    // (the Chinese edition draws 裁 / 边 / 医 from its .ltf).
    function iconLetters() {
      return { referee: t('R<COMMENT - referee pitch icon>'), assistant: t('A<COMMENT - assistant referee pitch icon>'),
        physio: t('P<COMMENT - physio pitch icon>') };
    }
    function drawPlaceholderPitch(c) {
      const g = c.getContext('2d');
      const w = c.width, h = c.height;
      g.fillStyle = '#5d742e'; g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = 2;
      g.strokeRect(w * 0.06, h * 0.08, w * 0.88, h * 0.84);
      g.beginPath(); g.moveTo(w / 2, h * 0.08); g.lineTo(w / 2, h * 0.92); g.stroke();
      g.fillStyle = '#fff'; g.font = 'bold ' + Math.round(14 * pixelRatio()) + 'px sans-serif';
      g.textAlign = 'center'; g.fillText(t('pitch_waiting'), w / 2, h / 2);
    }
    // Viewing (src/ui/replay.js): every live frame is recorded; incidents and
    // commentary moments are marked; in the Key / Extended modes the pitch
    // stays empty between moments and each qualifying moment is replayed from
    // the recorded frames with the highlights bar shown.
    const RP = root.CMReplay;
    ui.replay = RP ? RP.create() : null;
    ui.pendingMoments = [];
    ui.commentaryLog = [];      // { step, ev } of every commentary event, for replays
    let lastDraw = 0, replayStep = null;
    // During a replay the bar shows each event's replay text as the clip
    // passes the step it happened at (008ecb60 with the replay flag).
    function replayCommentary(f) {
      const s = f && (f.t != null ? f.t : f.tick);
      if (s == null) return;
      const from = (replayStep == null || s < replayStep) ? s - 1 : replayStep;
      replayStep = s;
      for (const c of ui.commentaryLog) if (c.step > from && c.step <= s) showCommentary(c.ev, 'replay');
    }
    function currentStep() { const f = driver.frame ? driver.frame() : null; return f ? (f.t != null ? f.t : f.tick) : null; }
    function markMoment(ev, importance) {
      if (!ui.replay) return;
      const step = currentStep();
      const ms = ui.replay.moments, last = ms[ms.length - 1];
      if (step == null || (last && step - last.t < 5 * RP.STEPS_PER_SECOND)) return;   // one moment per incident
      const idx = ui.replay.mark(step, ev.key || ev.type, ev.type || null);
      // with pacing the highlight is played live on the pitch (pacing.js),
      // as the original does; replays are the bar's buttons only
      if (!paced() && RP.qualifies(driver.state.mode, importance)) ui.pendingMoments.push(idx);
    }
    function drawPitchFrame(now) {
      const dt = lastDraw ? Math.min(250, now - lastDraw) : 0;
      lastDraw = now;
      const live = driver.frame ? driver.frame() : null;
      const rp = ui.replay;
      if (rp && live) rp.record(live);
      if (!ui.renderer || ui.panel !== 'hilg') return;
      let f = null;
      if (rp) {
        if (!rp.playing && ui.pendingMoments.length && rp.ready(ui.pendingMoments[0])) {
          if (rp.play(ui.pendingMoments.shift())) showHighlightsBar(true);
        }
        if (rp.playing) {
          f = rp.step(dt);
          if (!f) { replayStep = null; showHighlightsBar(false); } else replayCommentary(f);
        }
      }
      if (!f) {
        const mode = driver.state.mode;
        // Extended / Key / Commentary: empty pitch between moments; with
        // pacing, the pitch shows while the view is the pitch
        f = mode === 0 || (paced() && driver.pacing.view === PC.VIEW.PITCH) ? live : null;
        // between pitch updates the icons move smoothly (0059d9f0)
        if (f && paced() && driver.smoothFrame) f = driver.smoothFrame(root.performance ? root.performance.now() : Date.now());
      }
      try { ui.renderer.draw(f); } catch (err) { console.error(err); ui.renderer = null; }
    }

    // MATCH_HIGHLIGHTS_PANEL's bar 'hlba' (005a1e70): hidden until a
    // highlight plays; buttons Replay ('reph'), << Previous ('preh'),
    // Next > ('nexh') and the speed popup 'rpsd' (170 wide: Very Slow ..
    // Very Fast), arranged horizontally and centred. Screenshot 07 adds
    // '-' / '+' after the popup; the exit button lives in the info bar
    // (005a0660, see showExitButton).
    const HL_BAR_H = 22;
    function buildHighlightsBar() {
      const p = ui.panels.hilg;
      if (!p || p.bar || !ui.replay) return;
      const bar = el('div', 'cm-hlbar', p.el);
      bar.setAttribute('role', 'toolbar');
      bar.setAttribute('aria-label', t('Highlights'));
      bar.hidden = true;
      const add = (id, text, w, fn) => {
        const box = el('div', 'cm-hl-btn', bar);
        box.style.width = w + 'px';
        const b = skinButton(box, 'button/button', text, textColour, fn);
        b.dataset.id = id;
        return b;
      };
      const rp = ui.replay;
      add('reph', t('Replay'), 100, () => rp.replay());
      add('preh', t('<< Previous'), 100, () => rp.previous());
      add('nexh', t('Next >'), 100, () => rp.next());
      const sp = add('rpsd', t(RP.SPEEDS[rp.speedIdx].name) + ' ▼', 170, () => { rp.setSpeed((rp.speedIdx + 1) % RP.SPEEDS.length); paintSpeed(); });
      // the bar's speed is also the live pitch's (controller +0x2e10, 00595d50)
      const paintSpeed = () => {
        sp.querySelector('.lbl').textContent = t(RP.SPEEDS[rp.speedIdx].name) + ' ▼';
        if (paced()) driver.pacing.setPitchSpeed(RP.SPEEDS[rp.speedIdx].id);
      };
      add('spdn', '-', 22, () => { rp.setSpeed(rp.speedIdx - 1); paintSpeed(); });
      add('spup', '+', 22, () => { rp.setSpeed(rp.speedIdx + 1); paintSpeed(); });
      p.bar = bar;
    }
    function exitHighlights() {
      if (ui.replay) ui.replay.stop();
      ui.pendingMoments.length = 0;
      showHighlightsBar(false);
    }
    // Info bar while a highlight plays (005a0660).
    function showExitButton(on) {
      for (const id of ['opts', 'htac', 'atac']) if (ui.refs[id]) ui.refs[id].hidden = on;
      if (ui.refs.repl) ui.refs.repl.hidden = !on;
      const b = ui.refs['repl:btn'];
      if (b && on) b.querySelector('.lbl').textContent = t(ui.pendingMoments.length ? 'Exit Highlights' : 'Exit Highlight');
    }
    function showHighlightsBar(on) {
      const p = ui.panels.hilg;
      if (!p) return;
      buildHighlightsBar();
      if (!p.bar || p.bar.hidden === !on) return;
      p.bar.hidden = !on;
      showExitButton(on);
      // The bar takes its height (+4) from the bottom of the pitch widget.
      if (p.canvas) {
        const dpr = pixelRatio();
        const h = ui.bodySize.h - 2 * PITCH_INSET - (on ? HL_BAR_H + 4 : 0);
        p.canvas.style.height = h + 'px';
        p.canvas.height = Math.round(h * dpr);
        if (ui.renderer && ui.renderer.resize) ui.renderer.resize();
      }
    }

    // ---------------------------------------------------- other panels ---

    // The panels' contents are built by src/ui/panels.js after the exe's
    // panel builders (TITLED_BOX / TABLE widgets, see that file).
    const PANELS = root.CMPanels;
    function panelCtx(box) {
      return {
        doc: document, root: box, t, colours: matchColours, selc, teams, state: driver.state, skin: SK,
        icon: name => { const a = SK.asset('icons/' + name); return a ? a.url : ''; },
        active: side => (driver.active ? driver.active(side) : teams[side].players),
        formatReport: ev => { const f = formatCommentary(ev, 'report'); return f ? f.lines.map(l => l.text).join(' ') : ''; },
        mountPitch: mountZonesPitch,
        leagueStage: data.trees.leagueStage ? data.trees.leagueStage.props : null,
      };
    }
    // Action zones: an empty 2D pitch (grass and markings, no players or
    // clock) on the panel's canvas; returns the touchline rectangle.
    function mountZonesPitch(c, w, h) {
      const R = opts.renderer || root.CMRender;
      if (!R || typeof R.create !== 'function') return null;
      const dpr = pixelRatio();
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      try {
        const v = R.create(c, Object.assign({
          assetBase: data.renderAssetBase, sources: data.renderSources || null,
          teams: renderTeams(), fontFamily: getComputedStyle(stage).fontFamily, showClock: false, devicePixelRatio: dpr,
        }, turfOptions(), opts.renderOptions || {}));
        const paint = () => { try { v.draw(null); } catch (err) { console.error(err); } };
        paint();
        if (v.ready && v.ready.then) v.ready.then(paint, () => {});
        const L0 = v.layout;
        return L0 ? { x: L0.originX, y: L0.originY, w: L0.pitchX + 1, h: L0.pitchY + 1 } : null;
      } catch (err) { console.error('zones pitch', err); return null; }
    }
    function renderPanel(id) {
      const p = ui.panels[id];
      if (!p || id === 'hilg') return;
      const box = p.el;
      const keep = box.querySelector('.cm-scroll');
      const scroll = keep ? keep.scrollTop : 0;
      box.textContent = '';
      const build = PANELS && PANELS.BUILDERS[p.node.kind];
      if (build) build(panelCtx(box), ui.bodySize);
      const again = box.querySelector('.cm-scroll');
      if (again) again.scrollTop = scroll;
      if (id === 'bmin') paintCommentary();
    }

    // ------------------------------------------------------ commentary ---

    function formatCommentary(ev, part) {
      const o = { lang: 'CHINESE_SIMPLIFIED', part: part || 'ingame' };
      // A replay that shows no text for an event shows none (008ecb60).
      if (o.part === 'replay' && commentaryDb.events && commentaryDb.events[ev.key]) return CM.format(ev, commentaryDb, teams, o);
      return CM.format(ev, commentaryDb, teams, o) || CM.format(ev, placeholderDb, teams, o);
    }

    // POSSESSION_BAR (paint 009d4a60, props via PROGRESS_BAR 009dc5c0 /
    // 009dcb80). 'inse' is the width of the label column, the text centred
    // in it; 'gap ' is the space between label and bar, but the paint
    // resets it to 5 every time, so the XML's 40 has no effect. The well
    // (possession/well, 22 high) fills the rest of the width, centred
    // vertically; the fills sit 3 px inside it (16 high, centred): home
    // from the left over trunc(w * value / maxv), away over the remaining
    // width from the right, then the dotted centre mark (possession/centre)
    // at trunc(w / 2), as high as the well. Fill colours: hcol / acol.
    // The widget itself starts 3 px inside the commentary bar on both sides
    // because the bar is a PLAIN_BOX (see clientInset); videos 02 and 03:
    // well 183..1012 in a bar 95..1015.
    const POSS = { inset: 0, gap: 5, wellH: 22, fillIn: 3, fillH: 16 };
    const POSS_THRESHOLD = [0xb2, 0x96];
    function buildPossession(node, e) {
      e.classList.add('cm-poss');
      const inse = L.num(node.props.inse, 80);
      const lab = label(e, t(node.props.text || 'Last 5 Mins'), fonts.control, textColour, 'centre');
      Object.assign(lab.style, { left: POSS.inset + 'px', width: inse + 'px', right: 'auto' });
      const well = el('div', 'cm-poss-well', e);
      Object.assign(well.style, { left: (POSS.inset + inse + POSS.gap) + 'px', right: POSS.inset + 'px',
        top: 'calc(50% - ' + (POSS.wellH >> 1) + 'px)', height: POSS.wellH + 'px' });
      SK.slice3(well, 'possession/well');
      const fill = el('div', 'cm-poss-fill', well);
      Object.assign(fill.style, { left: POSS.fillIn + 'px', right: POSS.fillIn + 'px',
        top: ((POSS.wellH >> 1) - (POSS.fillH >> 1)) + 'px', height: POSS.fillH + 'px' });
      const away = el('div', 'cm-poss-away', fill), home = el('div', 'cm-poss-home', fill);
      const centre = el('div', 'cm-poss-centre', well);
      Object.assign(centre.style, { top: '0', height: POSS.wellH + 'px', width: '1px' });
      const cen = SK.asset('possession/centre');
      if (cen) centre.style.backgroundImage = 'url("' + cen.url + '")';
      home.style.background = rgb(teams[0].bg); away.style.background = rgb(teams[1].bg);
      // The fill pictures are recoloured to hcol / acol with thresholds 178
      // (home) and 150 (away) ('rclr' / 'rthr', 009d4a60; routine 0099d2c0).
      if (SK.slice3Recoloured) {
        SK.slice3Recoloured(home, 'possession/home', teams[0].bg, POSS_THRESHOLD[0]);
        SK.slice3Recoloured(away, 'possession/away', teams[1].bg, POSS_THRESHOLD[1]);
      }
      Object.assign(ui.refs, { 'poss:home': home, 'poss:away': away, 'poss:fill': fill, 'poss:centre': centre,
        'poss:label': lab, 'poss:text': lab.textContent });
      well.setAttribute('role', 'meter');
      well.setAttribute('aria-label', t('Last 5 Mins') + ' ' + t('possession'));
      ui.refs['poss:well'] = well;
    }
    // Widths in whole pixels, as the paint computes them.
    function setPossession(v) {
      const r = ui.refs, w = r['poss:fill'].clientWidth;
      if (!w) {   // not laid out yet: proportional fallback
        r['poss:home'].style.cssText += ';left:0;width:' + v + '%';
        r['poss:away'].style.cssText += ';right:0;width:' + (100 - v) + '%';
        return;
      }
      const hw = Math.min(w, Math.trunc(w * v / 100));
      Object.assign(r['poss:home'].style, { left: '0', width: hw + 'px' });
      Object.assign(r['poss:away'].style, { right: '0', width: (w - hw) + 'px' });
      r['poss:centre'].style.left = (POSS.fillIn + (w >> 1)) + 'px';
    }

    // Pacing (P3-UI4, pacing.js): with a pacing driver each line has two
    // times, as in 0059a880: `next`, when the following line or event may
    // come (in the commentary view also how long the match waits, which the
    // driver is told), and `times`, how long the last line stays when
    // nothing follows. The pitch view never holds the match and its times
    // are not scaled by speed. Without pacing (the mock driver, replays)
    // the line times are both.
    const PC = root.CMPacing;
    const paced = () => !!(driver.pacing && PC);
    function showCommentary(ev, part, behind) {
      const f = formatCommentary(ev, part);
      if (!f) return false;
      const c = ui.commentary;
      c.lines = f.lines;
      c.idx = 0;
      c.duration = f.duration;
      c.times = CM.lineTimes ? CM.lineTimes(f.duration, f.lines.length, driver.state.speed, behind) : null;
      c.next = null;
      c.key = false;
      c.ev = ev;
      c.keyOf = null;
      if (paced() && part !== 'replay') {
        const view = driver.pacing.view, sp = driver.state.speed;
        // the highlight's own event (008ea2a0 against the incident's key
        // event) and the incident's hold-unscaled flag (byte +3 of the key
        // event's record, what 008ecb60 returns to +0x2cdc) with the
        // engine's lists; else a stand-in, an event of level 1 or more
        // outside Full Match
        const k = keyOf(ev);
        if (k) { c.key = k.key || k.unscaled; c.keyOf = k; } else if (!driver.pacing.lists || !driver.pacing.lists()) c.key = !!(driver.state.mode && f.importance > 0);
        c.view = view;
        if (view === PC.VIEW.PITCH) {
          const playOn = !(f.importance >= 2);
          c.next = f.lines.map(() => PC.lineMs(view, f.duration, sp, { playOn }));
          c.times = f.lines.map((x, i) => PC.pitchClearMs(f.duration, { last: i === f.lines.length - 1, key: c.key, behind }));
        } else c.next = f.lines.map(() => PC.lineMs(view, f.duration, sp, { key: c.key }));
      }
      c.placeholder = f.placeholder;
      c.shownAt = nowMs();
      paintCommentary();
      lineShown();
      return true;
    }
    // The session's highlight now (engine lists only) and whether ev is
    // its key event; unscaled: the key event's record has byte +3 set.
    function keyOf(ev) {
      const v = driver.pacing.session ? driver.pacing.session() : null;
      if (!v || !v.inc || ev.index == null) return null;
      const inc = v.inc;
      const def = commentaryDb.events && CM.byId(commentaryDb, inc.keyId);
      const unscaled = !!(def && def.fields && def.fields[3]);
      return { inc, view: v.view, key: ev.index === inc.endIdx && ev.code === inc.keyId, unscaled };
    }
    // A line is on the bar: in the commentary view the match waits for it.
    // The key event's last line (or the bar more than 5 events past it)
    // ends a commentary highlight: the rest runs on FAST (0059a880, +0x2cc9).
    function lineShown() {
      const c = ui.commentary;
      if (paced() && c.next && c.view === PC.VIEW.COMMENTARY) driver.pacing.lineShown(c.duration, c.key, c.shownAt);
      const k = c.keyOf;
      if (paced() && k && driver.pacing.keyDone && c.idx === c.lines.length - 1 && k.view === PC.VIEW.COMMENTARY) {
        const past = k.inc.endIdx >= 0 && c.ev.index > k.inc.endIdx + 5 && c.ev.tick > k.inc.keyTick;
        if ((k.key && c.ev.index === k.inc.endIdx) || past) driver.pacing.keyDone(k.inc);
      }
    }
    // The bar skips to the highlight's first event (0059a880: in the
    // commentary view, and in the pitch view outside Full Match while the
    // ball is out of play): events before it are not read out.
    function skipToHighlight(q) {
      if (!paced() || !driver.pacing.session) return;
      const v = driver.pacing.session();
      if (!v || !v.inc || driver.frame == null) return;
      const f = driver.frame();
      if (!f || f.tick < v.inc.start) return;
      const out = driver.pacing.inPlay ? driver.pacing.inPlay() === false : false;
      if (!(v.view === PC.VIEW.COMMENTARY || (v.view === PC.VIEW.PITCH && driver.state.mode && out))) return;
      while (q.length && q[0].index != null && q[0].index < v.inc.startIdx) q.shift();
    }
    // Events wait in order for the bar (the controller's index +0x2c0e into
    // the event list, 00599010). When the bar has fallen more than five
    // events behind, it moves on to the newest important event waiting, or
    // the newest one, and shows that one's last line for 2000 / speed ms
    // (0059a880; which index it jumps to comes from the server, +0x2d30 /
    // +0x2d32, and is approximated here).
    ui.commentaryQueue = [];
    function takeCommentary() {
      const q = ui.commentaryQueue;
      // After a jump (?t=, seek) the skipped stretch is not read out: events
      // more than a minute of match time old are dropped (ours, not the exe's).
      const now = driver.state.time;
      while (q.length && q[0].time != null && q[0].time < now - 60) q.shift();
      skipToHighlight(q);
      while (q.length) {
        let k = 0;
        const behind = q.length > 5;
        if (behind) {
          k = q.length - 1;
          for (let j = q.length - 1; j >= 0; j--) { const d = formatCommentary(q[j]); if (d && d.importance > 0) { k = j; break; } }
        }
        const ev = q[k];
        q.splice(0, k + 1);
        if (showCommentary(ev, 'ingame', behind)) return true;
      }
      return false;
    }
    // While the Overview is the current panel the commentary goes to the
    // overview's own box instead of the bar under the panels (00599ac0: view
    // 'bmin' -> that panel's 'cmpc' / 'cmnt'; the bar stays hidden, so the
    // possession bar shows).
    // Both commentary boxes are 'cmpc' boxes with the thin_border style:
    // their colour plus the shaded 2 px band (skin.js borderBand).
    function thinBorder(box, bg) {
      const pic = data.borders && data.borders.thin;
      if (pic && SK.paintBorderedBox) SK.paintBorderedBox(box, bg, pic, 2);
      else box.style.background = rgb(bg);
    }
    function paintCommentary() {
      const box = ui.refs['cmpc:box'], txt = ui.refs['cmnt:text'];
      const c = ui.commentary;
      const line = c.lines[c.idx];
      if (!box || !txt) return;
      const onOverview = ui.panel === 'bmin';
      paintOverviewBanner(onOverview ? line : null);
      if (!line || onOverview) { box.hidden = true; if (ui.refs.ls5m) ui.refs.ls5m.hidden = false; return; }
      box.hidden = false;
      if (ui.refs.ls5m) ui.refs.ls5m.hidden = true;
      thinBorder(box, line.bg);
      txt.style.color = rgb(line.fg);
      txt.textContent = line.text + (c.placeholder ? '  ' + t('commentary_placeholder') : '');
    }
    // BOTH_MATCH_INCIDENTS_PANELS' commentary box (005a42f7): 'cmpc' style 4,
    // 65 high, 50 in from both sides (009b7a90 args), centred on the panel
    // body; label 'cmnt' 17 pt, centred. Video 02 (0:08) shows it at
    // 146..966 x 352..416 in the team's commentary colours.
    const OV_BANNER = { h: 65, side: 50 };
    function paintOverviewBanner(line) {
      const p = ui.panels.bmin;
      if (!p) return;
      let b = p.el.querySelector('.cm-ovcm');
      if (!line) { if (b) b.hidden = true; return; }
      if (!b) {
        b = el('div', 'cm-ovcm thin-border', p.el);
        const W = ui.bodySize.w, H = ui.bodySize.h;
        Object.assign(b.style, { position: 'absolute', left: OV_BANNER.side + 'px', width: (W - 2 * OV_BANNER.side) + 'px',
          top: (4 + Math.floor((H - 2 * 4 - OV_BANNER.h) / 2)) + 'px', height: OV_BANNER.h + 'px' });
        b.setAttribute('role', 'status');
        label(b, '', pt(17), null, 'centre');
      }
      b.hidden = false;
      thinBorder(b, line.bg);
      const s = b.querySelector('.lbl');
      s.style.color = rgb(line.fg);
      s.textContent = line.text + (ui.commentary.placeholder ? '  ' + t('commentary_placeholder') : '');
    }
    // Successive '|' lines each stay for the event's duration (scaled by
    // speed); the last one stays until the next event or three durations.
    function stepCommentary(now) {
      const c = ui.commentary;
      // the driver's bar (P3-UI6) takes the lines itself, except while a
      // replay has the bar
      if (barOn() && !(ui.replay && ui.replay.playing)) return;
      if (!c.lines.length) { if (!(ui.replay && ui.replay.playing)) takeCommentary(); return; }
      if (c.next) {
        // paced: the next line or event after `next`; the last line goes
        // after its clear time when nothing follows
        if (now - c.shownAt < c.next[c.idx]) return;
        if (c.idx < c.lines.length - 1) { c.idx++; c.shownAt = now; paintCommentary(); lineShown(); return; }
        if (ui.commentaryQueue.length && !(ui.replay && ui.replay.playing)) { takeCommentary(); return; }
        const clear = c.times && c.times[c.idx] != null ? c.times[c.idx] : 3000;
        if (now - c.shownAt > clear && !driver.state.finished) { c.lines = []; c.next = null; paintCommentary(); }
        return;
      }
      let per = c.times && c.times[c.idx] != null ? c.times[c.idx] : (c.duration || 2000) / Math.max(0.25, driver.state.speed);
      if (c.idx === c.lines.length - 1 && ui.commentaryQueue.length > 5) per = Math.min(per, 2000 / Math.max(0.25, driver.state.speed));
      if (now - c.shownAt < per) return;
      if (c.idx < c.lines.length - 1) { c.idx++; c.shownAt = now; paintCommentary(); }
      else if (ui.commentaryQueue.length && !(ui.replay && ui.replay.playing)) takeCommentary();
      else if (now - c.shownAt > per * 3 || !driver.state.running && driver.state.finished) {
        if (!driver.state.finished) { c.lines = []; paintCommentary(); }
      }
    }

    // -------------------------------------------------- dynamic values ---

    function update() {
      const st = driver.state;
      const r = ui.refs;
      if (r['hgls:text']) r['hgls:text'].textContent = st.score[0];
      if (r['agls:text']) r['agls:text'].textContent = st.score[1];
      if (r['mttm:half']) {
        const half = st.finished ? t('full_time') : st.half === 0 ? t('not_started') : st.half === 1 ? t('first_half') : t('second_half');
        r['mttm:half'].textContent = half;
        r['mttm:min'].textContent = Math.floor(st.time / 60);
      }
      const b = r['mtpl:btn'];
      if (b) {
        const lbl = b.querySelector('.lbl');
        lbl.textContent = st.running ? t('pause') : t('resume');
        b.disabled = !!st.finished;
        b.setAttribute('aria-pressed', st.running ? 'false' : 'true');
      }
      if (r['poss:home']) {
        // at full time the bar shows the whole match's share as
        // "Possession" (0059c550; driver state last5Label)
        const pl = st.last5Label ? t(st.last5Label) : r['poss:text'];
        if (r['poss:label'] && r['poss:label'].textContent !== pl) r['poss:label'].textContent = pl;
        const h = Math.round(st.last5[0]);
        setPossession(h);
        r['poss:well'].setAttribute('aria-valuenow', h);
        r['poss:well'].setAttribute('aria-valuetext', teams[0].short + ' ' + h + '% / ' + teams[1].short + ' ' + (100 - h) + '%');
      }
      if (ui.panel !== 'hilg') renderPanel(ui.panel);
    }

    // ---------------------------------------------- popups and dialogs ---

    // Options menu: the match controls.xml popups (speed, highlights).
    function openOptions(anchor) {
      closePopup();
      const ctl = data.trees.controls;
      const speed = L.findAll(ctl, n => n.id === 'sped')[0];
      const hl = L.findAll(ctl, n => n.props.sele === 'sthl')[0];
      const menu = el('div', 'cm-menu', stage);
      menu.setAttribute('role', 'menu');
      SK.slice9(menu, 'menu/box');
      const items = [];
      const group = (title, list, current, apply, valueOf, key) => {
        el('div', 'cm-menu-head', menu, t(title) + (key ? '（' + key + '）' : ''));
        list.forEach(rec => {
          const v = valueOf(rec);
          const it = el('button', 'cm-menu-item', menu, t(rec.name));
          it.type = 'button';
          it.setAttribute('role', 'menuitemradio');
          const on = v === current;
          it.setAttribute('aria-checked', on ? 'true' : 'false');
          if (on) it.style.color = rgb(selc);
          it.addEventListener('click', () => { apply(v); closePopup(); anchor.focus(); });
          items.push(it);
        });
      };
      group('Speed', speed.props.itms, driver.state.speed, v => driver.setSpeed(v), r => Number(r.sped), '+/-');
      group('Highlights', hl.props.itms, driver.state.mode, v => { driver.setMode(v); if (ui.renderer && ui.renderer.setMode) ui.renderer.setMode(v); }, r => Number(r.inf1), 'V');
      const a = anchor.getBoundingClientRect(), s = stage.getBoundingClientRect();
      menu.style.left = (a.left - s.left) / ui.scale + 'px';     // client rects are scaled
      menu.style.bottom = ((s.bottom - a.top) / ui.scale + 2) + 'px';
      anchor.setAttribute('aria-expanded', 'true');
      menu.addEventListener('keydown', ev => {
        const k = items.indexOf(document.activeElement);
        if (ev.key === 'ArrowDown') { ev.preventDefault(); items[(k + 1) % items.length].focus(); }
        else if (ev.key === 'ArrowUp') { ev.preventDefault(); items[(k - 1 + items.length) % items.length].focus(); }
        else if (ev.key === 'Escape') { ev.preventDefault(); closePopup(); anchor.focus(); }
        else if (ev.key === 'Tab') { closePopup(); }
      });
      ui.popup = { el: menu, anchor };
      (items.find(i => i.getAttribute('aria-checked') === 'true') || items[0]).focus();
    }
    function closePopup() {
      if (!ui.popup) return;
      ui.popup.anchor.setAttribute('aria-expanded', 'false');
      ui.popup.el.remove();
      ui.popup = null;
    }

    // Tactics: for now only the substitution, sent as driver.applyChange.
    function openTactics(side, anchor) {
      closePopup(); closeDialog();
      const team = teams[side];
      const dlg = el('div', 'cm-dialog', stage);
      dlg.setAttribute('role', 'dialog');
      dlg.setAttribute('aria-modal', 'true');
      SK.slice9(dlg, 'boxes/plain');
      const h = el('h2', null, dlg, t('sub_title', { team: team.name }));
      h.id = 'cm-dlg-title';
      dlg.setAttribute('aria-labelledby', h.id);
      const row = (name, list) => {
        const lab = el('label', 'cm-field', dlg);
        el('span', null, lab, name);
        const sel = el('select', null, lab);
        list.forEach(p => { const o = el('option', null, sel, p.num + '  ' + p.name + '  ' + p.pos); o.value = p.id; });
        return sel;
      };
      const offSel = row(t('sub_off'), (driver.active ? driver.active(side) : team.players));
      const onSel = row(t('sub_on'), team.bench.filter(p => !p.used));
      const btns = el('div', 'cm-dialog-buttons', dlg);
      const ok = skinButton(el('div', 'cm-dlg-btn', btns), 'button/button', t('confirm'), textColour, () => {
        driver.applyChange({ type: 'substitution', team: side, off: offSel.value, on: onSel.value });
        closeDialog(); anchor.focus();
      });
      skinButton(el('div', 'cm-dlg-btn', btns), 'button/button', t('cancel'), textColour, () => { closeDialog(); anchor.focus(); });
      if (!onSel.options.length) { ok.disabled = true; }
      dlg.addEventListener('keydown', ev => {
        if (ev.key === 'Escape') { ev.preventDefault(); closeDialog(); anchor.focus(); }
        if (ev.key === 'Tab') { // keep focus inside
          const f = [...dlg.querySelectorAll('select,button:not([disabled])')];
          const i = f.indexOf(document.activeElement);
          if (ev.shiftKey && i <= 0) { ev.preventDefault(); f[f.length - 1].focus(); }
          else if (!ev.shiftKey && i === f.length - 1) { ev.preventDefault(); f[0].focus(); }
        }
      });
      ui.dialog = dlg;
      offSel.focus();
    }
    function closeDialog() { if (ui.dialog) { ui.dialog.remove(); ui.dialog = null; } }

    // ------------------------------------------------------- keyboard ---

    const SPEEDS = [0.5, 1, 2];
    function onKey(ev) {
      if (ui.dialog || ev.altKey || ev.ctrlKey || ev.metaKey) return;
      const tag = (ev.target && ev.target.tagName) || '';
      const typing = tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA';
      if (typing) return;
      if ((ev.key === ' ' && tag !== 'BUTTON') || ev.key === 'p' || ev.key === 'P') { ev.preventDefault(); driver.toggle(); }
      else if (ev.key === '+' || ev.key === '=') { const i = SPEEDS.indexOf(driver.state.speed); driver.setSpeed(SPEEDS[Math.min(SPEEDS.length - 1, i + 1)]); }
      else if (ev.key === '-' || ev.key === '_') { const i = SPEEDS.indexOf(driver.state.speed); driver.setSpeed(SPEEDS[Math.max(0, i - 1)]); }
      else if (ev.key === 'v' || ev.key === 'V') driver.setMode((driver.state.mode + 1) % 4);
      else if ((ev.key === 'o' || ev.key === 'O') && ui.refs['opts:btn']) openOptions(ui.refs['opts:btn']);
      else if (ev.key === 'Escape') closePopup();
      else if (/^[1-9]$/.test(ev.key) && !ui.popup) {
        const tabs = [...stage.querySelectorAll('.cm-tab')];
        const tab = tabs[Number(ev.key) - 1];
        if (tab && !tab.getAttribute('aria-disabled')) selectPanel(tab.dataset.panel, true);
      }
    }
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', ev => {
      if (ui.popup && !ui.popup.el.contains(ev.target) && !ui.popup.anchor.contains(ev.target)) closePopup();
    });

    // ------------------------------------------------------ wiring ---

    const nowMs = () => (root.performance ? root.performance.now() : Date.now());
    if (paced()) {
      // the hold: an event waiting for the bar, or lines of the newest one
      // still to come (0059ceb0, commentary view)
      driver.pacing.setBusy(() => {
        const c = ui.commentary;
        return ui.commentaryQueue.length > 0 || (c.lines.length > 0 && c.idx < c.lines.length - 1);
      });
      // the bar's half of the quiet-tick rule (0059ceb0)
      if (driver.pacing.setBarSettled) driver.pacing.setBarSettled(t => {
        const c = ui.commentary;
        return PC.barSettled({ t, lines: c.lines.length, line: c.idx, waiting: ui.commentaryQueue.length > 0,
          barTick: c.lines.length && c.ev ? c.ev.tick : null });
      });
      // highlights (stand-in for the session's list): events.cfg importance
      driver.pacing.setLevel(r => {
        const def = commentaryDb.events && CM.byId(commentaryDb, r[0]);
        return def && !CM.silent(def) ? def.importance | 0 : 0;
      });
    }
    // P3-UI6: the controller's bar (pacing.js createBar, run by the
    // driver at each update): the screen gives each record's lines, d (the
    // variant's ms) and its events.cfg byte +3, and draws the line the bar
    // takes; the bar's own index, timers and holds decide when.
    if (paced() && driver.pacing.setBar && driver.eventAt && Array.isArray(driver.recording && driver.recording.events)) {
      const defOf = id => commentaryDb.events && CM.byId(commentaryDb, id);
      driver.pacing.setBar({
        silent(i) { const r = driver.recording.events[i]; const def = r && defOf(r[0]); return !!def && CM.silent(def); },
        format(i) {
          const ev = driver.eventAt(i);
          const f = ev && formatCommentary(ev);
          if (!f || !f.lines.length) return null;
          const def = defOf(ev.code);
          return { lines: f.lines.length, d: f.duration, flag3: !!(def && def.fields && def.fields[3]) };
        },
      });
    }
    function barOn() { return paced() && !!driver.pacing.barActive && driver.pacing.barActive(); }
    driver.on('bar', b => {
      if (ui.replay && ui.replay.playing) return;   // the bar belongs to the replay while one plays
      const c = ui.commentary;
      if (b.type === 'clear') {
        if (!driver.state.finished) { c.lines = []; c.next = null; paintCommentary(); }
        return;
      }
      const f = b.ev && formatCommentary(b.ev);
      if (!f) return;
      c.lines = f.lines; c.idx = Math.min(b.line, f.lines.length - 1); c.duration = f.duration;
      c.times = null; c.next = null; c.key = !!b.key; c.ev = b.ev; c.keyOf = null; c.view = b.view;
      c.placeholder = f.placeholder; c.shownAt = nowMs();
      c.bar = b;
      paintCommentary();
    });
    driver.on('commentary', ev => {
      const step = currentStep();
      if (step != null) ui.commentaryLog.push({ step, ev });
      if (ui.replay && ui.replay.playing) return;   // the bar belongs to the replay while one plays
      const f = formatCommentary(ev);
      if (!f) return;
      if (barOn()) { if (f.importance > 0) markMoment(ev, f.importance); return; }
      ui.commentaryQueue.push(ev);
      if (!ui.commentary.lines.length) takeCommentary();
      if (f.importance > 0) markMoment(ev, f.importance);
    });
    driver.on('tick', () => update());
    // A backward seek (P3-UI3, frame-driver.js reset): what the screen keeps
    // of the match so far (commentary waiting or shown, the replay frames
    // and moments) is cut back to the time the seek goes to; the frame
    // driver then steps there again.
    driver.on('rewind', info => {
      const step = info && info.clock != null ? Math.trunc(info.clock * 3 / 2) : 0;
      exitHighlights();
      if (ui.replay && ui.replay.truncate) ui.replay.truncate(step);
      ui.commentaryLog = ui.commentaryLog.filter(c => c.step < step);
      ui.commentaryQueue.length = 0;
      ui.commentary.lines = [];
      replayStep = null;
      paintCommentary();
      if (ui.renderer && ui.renderer.setOptions) ui.renderer.setOptions({ teams: renderTeams() });
      // the report is there only at full time: its tab is disabled again,
      // and a screen showing it goes to the default panel
      const dflt = L.find(data.trees.match, 'pnls').props.dflt || 'bmin';
      selectPanel(ui.panel === 'mtrp' ? dflt : ui.panel, false);
      update();
    });
    driver.on('incident', inc => { if (inc.type === 'substitution' && ui.renderer) ui.renderer.setOptions({ teams: renderTeams() });
      markMoment(inc, inc.type === 'goal' || inc.type === 'own_goal' || inc.type === 'penalty' || inc.type === 'red' ? 2 : 1); update(); });
    driver.on('state', () => {
      if (driver.state.mode === 0) ui.pendingMoments.length = 0;   // Full Match: nothing queued for replay
      update(); if (driver.state.finished) selectPanel(ui.panel, false);
    });

    let raf = null;
    function frame(now) {
      stepCommentary(now);
      drawPitchFrame(now);
      raf = root.requestAnimationFrame(frame);
    }

    build();
    raf = root.requestAnimationFrame(frame);
    let rsz = null;
    function relayout() {
      clearTimeout(rsz);
      rsz = setTimeout(() => {
        const keep = ui.panel;
        build(); selectPanel(keep, false);
        if (ui.renderer && ui.renderer.resize) ui.renderer.resize();
      }, 100);
    }
    root.addEventListener('resize', relayout);
    // A window moved to a screen with another pixel ratio need not resize:
    // watch the current ratio and lay out again when it changes.
    (function watchRatio() {
      if (!root.matchMedia) return;
      const q = root.matchMedia('(resolution: ' + (root.devicePixelRatio || 1) + 'dppx)');
      const on = () => { q.removeEventListener('change', on); relayout(); watchRatio(); };
      if (q.addEventListener) q.addEventListener('change', on);
    })();

    return {
      selectPanel, showCommentary, update, layout: () => ui.layout, scale: () => ui.scale,
      destroy() { root.cancelAnimationFrame(raf); document.removeEventListener('keydown', onKey); host.textContent = ''; },
    };
  }

  root.CMMatchScreen = { create };
})(this);
