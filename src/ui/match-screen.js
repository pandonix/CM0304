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
      if (id !== 'hilg') ui.lastPanel = id;     // 0059a0a0: +0x2ce0, the panel to come back to
      for (const k in ui.panels) ui.panels[k].el.hidden = k !== id;
      for (const bar of ui.tabBars || []) {
        for (const tab of bar.querySelectorAll('.cm-tab')) {
          const sel = tab.dataset.panel === id;
          // the report until full time; the 2D pitch between highlights (P4-W6, watchView)
          const dis = (tab.dataset.panel === 'mtrp' && !driver.state.finished) || (tab.dataset.panel === 'hilg' && !!ui.pitchTabOff);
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
          }, turfOptions(), pitchOptions()));
          if (ui.renderer.ready && ui.renderer.ready.catch) ui.renderer.ready.catch(err => console.error(err));
        } catch (err) { console.error('CMRender.create failed', err); ui.renderer = null; }
      }
      if (!ui.renderer) drawPlaceholderPitch(c);
    }
    // The renderer's pitch and officials from the match the driver plays
    // (the stadium's length and width, match info +8 / +0xc, which the
    // original's match screen hands to the pitch widget, 00595180 ->
    // 009d7380; frame-driver.js renderOptions), then the page's own
    // opts.renderOptions on top. A page that passes none (the play page)
    // still draws the stadium's pitch: with the default 1100 x 750 a
    // longer or narrower pitch put the players at its ends beyond the
    // drawn goal lines (corner takers off the pitch, P8-V).
    function pitchOptions() {
      const FD = root.CMFrameDriver || (typeof module !== 'undefined' && module.exports ? require('./frame-driver.js') : null);
      const rec = driver && driver.recording;
      const base = rec && FD && FD.renderOptions ? FD.renderOptions(rec) : {};
      return Object.assign(base, opts.renderOptions || {});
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
          // Icon names (00595770): 008c5730 "surname" for a person whose
          // +0x784 is clear, 008c5800 "reversed_initial" when it is set
          // (driver pitchName); without them the full name or surname.
          numbers: list.map(p => (p ? p.num : null)),
          names: list.map(p => (p ? p.pitchName || (p.fullName ? p.name : p.surname || p.name.split(' ').slice(1).join(' ')) : null)), gkSlot: 0,
          // Keeper colours per icon when the driver has 00595770's choice
          // (iconKeeper); else the slot of role 0.
          keepers: list.some(p => p && p.iconKeeper != null) ? list.map(p => !!(p && p.iconKeeper)) : null,
          // Everyone off the pitch keeps his squad slot: unused substitutes
          // (11 + bench order) and, with a recorded squad, those who left.
          subs: tm.squad ? tm.squad.map((p, i) => (list.includes(p) ? null : { slot: i, num: p.num, keeper: p.iconKeeper != null ? p.iconKeeper : p.pos === 'GK' && !p.subbedOff }))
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
    // The stand-in replays above (mock driver) and the driver's own
    // replays (P4-W6: the in-match goal replay and the highlights viewer,
    // frame-driver.js replay): while either plays, it has the bar.
    const rpBase = RP ? RP.create() : null;
    const driverReplay = () => (driver.replay && driver.replay.active) || null;
    ui.replay = rpBase && Object.create(rpBase, { playing: { get: () => rpBase.playing || !!driverReplay() } });

    // P4-W6: the Options settings (replay.js DEFAULTS: Extended, Medium,
    // Replays Yes as the session's constructor 005b1ce0 sets them), the
    // stored choice first (the original keeps it in the registry, 009955c0;
    // the page in localStorage) and saved on every change.
    const storage = opts.storage !== undefined ? opts.storage : (() => { try { return root.localStorage; } catch (e) { return null; } })();
    ui.settings = RP ? RP.loadSettings(storage) : { mode: driver.state.mode, speed: driver.state.speed, replays: true };
    function setOption(k, v) {
      ui.settings[k] = v;
      if (k === 'mode') { driver.setMode(v); if (ui.renderer && ui.renderer.setMode) ui.renderer.setMode(v); }
      if (k === 'speed') driver.setSpeed(v);
      if (k === 'replays' && driver.setReplays) driver.setReplays(v);
      if (RP) RP.saveSettings(storage, ui.settings);
    }
    // ------------------------------------------------------ sounds ---
    // P10-SND (match-sound.js): the original's sounds through WebAudio. The
    // audio context is made at the first click or key on the page (the
    // browsers' autoplay rule); before it nothing plays, as with the
    // original's sound off. Off or a volume, stored (localStorage). The
    // original's buffers are silent while its window is not in front
    // (no focus flags), so the page's are while it is hidden or blurred.
    const MS = root.CMMatchSound;
    ui.sound = null;
    if (MS && data.sounds && data.sounds.cfg && driver.setSound) {
      const settings = MS.loadSettings(storage);
      const audio = MS.webBackend(data.sounds.files, { volume: settings.volume, muted: settings.muted,
        onReady: () => { if (driver.sound && driver.state.running && !driver.state.finished) driver.sound.background(); } });
      const table = data.commentary && data.commentary.table;
      const eventSounds = id => { const r = table && table[id]; return r ? r[2] : null; };
      // the ids and chant prefixes the exe names (the build reads them there)
      const mixer = MS.createMixer(MS.parseConfig(data.sounds.cfg), audio.backend, { chant: data.sounds.chant });
      const screenSound = MS.screenSound(mixer, eventSounds, data.sounds.roles);
      ui.sound = {
        settings, audio, mixer, screen: screenSound,
        set(v) {
          v = Math.max(0, Math.min(100, v | 0));
          if (v) settings.volume = v / 100;
          settings.muted = !v;
          audio.setVolume(settings.volume); audio.setMuted(settings.muted);
          MS.saveSettings(storage, settings);
          show();
        },
      };
      // the control: outside the stage (the original's screen and its
      // Options menu stay as they are), on/off and the volume
      const box = el('div', 'cm-sound', host);
      box.setAttribute('role', 'group');
      box.setAttribute('aria-label', '声音');
      const tab = el('span', null, box, '音');
      tab.setAttribute('aria-hidden', 'true');
      box.tabIndex = -1;
      const tog = el('button', null, box);
      tog.type = 'button';
      tog.setAttribute('aria-keyshortcuts', 'M');
      const vol = el('input', null, box);
      vol.type = 'range'; vol.min = '0'; vol.max = '100'; vol.step = '10';
      vol.setAttribute('aria-label', '音量');
      tog.addEventListener('click', () => ui.sound.set(settings.muted ? Math.round(settings.volume * 100) || 80 : 0));
      vol.addEventListener('input', () => ui.sound.set(Number(vol.value)));
      function show() {
        const v = Math.round(settings.volume * 100);
        stage.dataset.sound = settings.muted ? 'off' : String(v);
        tog.textContent = settings.muted ? '声音：关' : '声音：开';
        tab.textContent = settings.muted ? '静' : '音';
        box.title = (settings.muted ? '声音：关' : '声音：开 ' + v + '%') + '（M）';
        tog.setAttribute('aria-pressed', settings.muted ? 'false' : 'true');
        vol.value = String(settings.muted ? 0 : v);
      }
      show();
      driver.setSound(screenSound);
      const unlock = () => { if (audio.unlock()) { stage.dataset.audio = 'on'; root.removeEventListener('pointerdown', unlock, true); root.removeEventListener('keydown', unlock, true); } };
      root.addEventListener('pointerdown', unlock, true);
      root.addEventListener('keydown', unlock, true);
      const focus = () => audio.setFocused(!(root.document && root.document.hidden) && (!root.document.hasFocus || root.document.hasFocus()));
      root.addEventListener('blur', () => audio.setFocused(false));
      root.addEventListener('focus', focus);
      if (root.document) root.document.addEventListener('visibilitychange', focus);
    }
    if (driver.state.mode !== ui.settings.mode) driver.setMode(ui.settings.mode);
    if (driver.state.speed !== ui.settings.speed) driver.setSpeed(ui.settings.speed);
    if (driver.setReplays) driver.setReplays(ui.settings.replays);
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
      // P4-W6: the driver's replay steps at the animation frame (it holds
      // the live match while it plays); its frames carry event 'replay'
      // (the big R, drawn by the renderer)
      const dr = driverReplay();
      if (dr) {
        const before = driver.replay.state && driver.replay.state.tick;
        driver.replay.run(root.performance ? root.performance.now() : Date.now());
        const st2 = driver.replay.state;
        if (st2 && st2.tick !== before) replayHeader();
      }
      const live = driver.frame ? driver.frame() : null;
      const rp = rpBase;
      if (rp && live && !driverReplay()) rp.record(live);
      if (!ui.renderer || ui.panel !== 'hilg') return;
      let f = null;
      if (driverReplay()) {
        // replay frames are drawn between ticks as live ones are (0059d9f0)
        f = driver.smoothFrame ? driver.smoothFrame(root.performance ? root.performance.now() : Date.now()) : live;
        replayCommentary(f);
      } else if (rp) {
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
    // P4-W6: with the driver's replays (frame-driver.js replay) the bar
    // belongs to the highlights viewer only; an in-match goal replay shows
    // no bar (reference 022). The buttons are the viewer's (005a2700);
    // Previous / Next are greyed when there is no highlight that way
    // (reference 097, 099). The speed popup lists the five speeds with a
    // check at the current one; '-' / '+' step through them.
    const HL_BAR_H = 22;
    const viewerOn = () => !!(driver.replay && driver.replay.viewer);
    function barSpeedIdx() {
      const id = driver.replay ? driver.replay.speed : (rpBase ? RP.SPEEDS[rpBase.speedIdx].id : 3);
      return Math.max(0, Math.min(RP.SPEEDS.length - 1, (id | 0) - 1));
    }
    function setBarSpeed(i) {
      i = Math.max(0, Math.min(RP.SPEEDS.length - 1, i));
      if (rpBase) rpBase.setSpeed(i);
      if (driver.replay) driver.replay.setSpeed(RP.SPEEDS[i].id);
      else if (paced()) driver.pacing.setPitchSpeed(RP.SPEEDS[i].id);
      paintHighlightsBar();
    }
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
      const rp = rpBase, dr = driver.replay;
      add('reph', t('Replay'), 100, () => (dr && (viewerOn() || driverReplay()) ? dr.again() : rp.replay()));
      add('preh', t('<< Previous'), 100, () => (dr && viewerOn() ? dr.previous() : rp.previous()));
      add('nexh', t('Next >'), 100, () => (dr && viewerOn() ? dr.next() : rp.next()));
      const sp = add('rpsd', t(RP.SPEEDS[barSpeedIdx()].name) + ' ▼', 170, () => openSpeedList(sp));
      sp.setAttribute('aria-haspopup', 'menu');
      add('spdn', '-', 22, () => setBarSpeed(barSpeedIdx() - 1));
      add('spup', '+', 22, () => setBarSpeed(barSpeedIdx() + 1));
      p.bar = bar;
    }
    // The bar's state: the speed shown, Previous / Next greyed at the ends.
    function paintHighlightsBar() {
      const p = ui.panels.hilg;
      if (!p || !p.bar) return;
      const btn = id => p.bar.querySelector('[data-id="' + id + '"]');
      const sp = btn('rpsd');
      if (sp) sp.querySelector('.lbl').textContent = t(RP.SPEEDS[barSpeedIdx()].name) + ' ▼';
      if (viewerOn()) {
        for (const [id, on] of [['preh', driver.replay.hasPrevious()], ['nexh', driver.replay.hasNext()]]) {
          const b = btn(id);
          if (!b) continue;
          b.disabled = !on;
          SK.slice3(b, 'button/button', on ? null : 'disabled');
          b.querySelector('.lbl').style.color = rgb(on ? textColour : dscl);
        }
      }
    }
    // 005a1e70's speed popup: opens on a click (reference 098).
    function openSpeedList(anchor) {
      closePopup();
      if (ui.popup && ui.popup.anchor === anchor) { closePopup(); return; }
      const menu = el('div', 'cm-menu cm-speed-menu', stage);
      menu.setAttribute('role', 'menu');
      SK.slice9(menu, 'menu/box');
      const items = RP.SPEEDS.map((v, i) => {
        const it = el('button', 'cm-menu-item', menu, t(v.name));
        it.type = 'button';
        it.dataset.item = 'barspeed:' + v.id;
        it.setAttribute('role', 'menuitemradio');
        it.setAttribute('aria-checked', i === barSpeedIdx() ? 'true' : 'false');
        it.addEventListener('click', () => { setBarSpeed(i); closePopup(); anchor.focus(); });
        return it;
      });
      placePopup(menu, anchor);
      menuKeys(menu, items, anchor);
      ui.popup = { el: menu, anchor };
      (items.find(i => i.getAttribute('aria-checked') === 'true') || items[0]).focus();
    }
    function exitHighlights() {
      if (rpBase) rpBase.stop();
      ui.pendingMoments.length = 0;
      if (driver.replay && (driver.replay.active || driver.replay.viewer)) driver.replay.exit();
      showHighlightsBar(false);
      showExitButton(false);
    }
    // Info bar while a highlight plays (005a0660): Options and both Tactics
    // hidden, one button: "Exit Replay" during an in-match replay
    // (005963d0), else "Exit Highlights" during a run (+0x2e0c not -1) or
    // "Exit Highlight".
    function showExitButton(on) {
      for (const id of ['opts', 'htac', 'atac']) if (ui.refs[id]) ui.refs[id].hidden = on;
      if (ui.refs.repl) ui.refs.repl.hidden = !on;
      const b = ui.refs['repl:btn'];
      if (!b || !on) return;
      let key;
      if (driverReplay() === 'goal') key = 'Exit Replay';
      else if (viewerOn()) key = driver.replay.viewer.next !== -1 ? 'Exit Highlights' : 'Exit Highlight';
      else key = ui.pendingMoments.length ? 'Exit Highlights' : 'Exit Highlight';
      b.querySelector('.lbl').textContent = t(key);
    }
    function showHighlightsBar(on) {
      const p = ui.panels.hilg;
      if (!p) return;
      buildHighlightsBar();
      if (on) paintHighlightsBar();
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
    // The header while a replay plays: the replayed frame's score (the
    // shown match +0x30 is the replay's; reference 221: the score before
    // the goal), and in the viewer its period and minute too (reference
    // 097). After it, update() puts the live values back.
    function replayHeader() {
      const f = driverReplay() ? driver.frame() : null;
      if (!f || !f.score) return;
      const r = ui.refs;
      if (r['hgls:text']) r['hgls:text'].textContent = f.score[0];
      if (r['agls:text']) r['agls:text'].textContent = f.score[1];
      if (driverReplay() === 'viewer' && r['mttm:min']) {
        r['mttm:min'].textContent = Math.floor(f.time / 60);
        if (r['mttm:half']) r['mttm:half'].textContent = f.half === 2 ? t('second_half') : t('first_half');
      }
    }
    // The report's 'View Highlights' popup (005a95d0): Goals, Key,
    // Extended (lists 4, 2, 1); a choice plays every top play highlight of
    // the list in turn (005a9b40 'vwah' -> 0059bc90(-1, list, 0, 1)). The
    // original's popup only stays open while the button is held; here a
    // click opens it too.
    function viewHighlightsButton(row) {
      const text = t('View Highlights') + ' ▼';
      const w = Math.ceil(measureText(text, fonts.control)) + 32;
      const box = el('div', 'cm-hl-btn', row);
      Object.assign(box.style, { position: 'absolute', right: '8px', top: '2px', width: w + 'px' });
      const b = skinButton(box, 'button/button', text, textColour, () => openViewList(b));
      b.dataset.id = 'vwah';
      b.setAttribute('aria-haspopup', 'menu');
      ui.refs['vwah:btn'] = b;
    }
    function openViewList(anchor) {
      if (ui.popup && ui.popup.anchor === anchor) { closePopup(); return; }
      closePopup();
      const menu = el('div', 'cm-menu cm-view-menu', stage);
      menu.setAttribute('role', 'menu');
      SK.slice9(menu, 'menu/box');
      let fired = false;
      const items = RP.VIEW_LISTS.map(v => {
        const it = el('button', 'cm-menu-item', menu, t(v.name));
        it.type = 'button';
        it.dataset.item = 'view:' + v.list;
        it.setAttribute('role', 'menuitem');
        const go = () => { if (fired) return; fired = true; closePopup(); driver.replay.view(v.list); };
        it.addEventListener('click', go);
        it.addEventListener('pointerup', go);    // press, move, release (reference §7)
        return it;
      });
      placePopup(menu, anchor);
      menuKeys(menu, items, anchor);
      ui.popup = { el: menu, anchor };
      items[0].focus();
    }
    // The driver's replay starts or ends (0059a610 / 0059b3b0 / 0059be70).
    // Start: the 2D tab enabled and chosen ('iten', 'sltd' hilg), view 1.
    // End of an in-match replay: view 3 set as it is (no tab change; the
    // next view change does that, see watchView). Viewer exit: the 2D tab
    // greyed ('itds') and back to the Overview (reference §7; 0059be70's
    // 00595b80 would choose the last-chosen panel, +0x2ce0).
    function onReplay(e) {
      replayStep = null;
      if (e.on) {
        ui.ctlView = 1;
        setPitchTab(true);
        selectPanel('hilg', false);
        showHighlightsBar(e.kind === 'viewer');
        showExitButton(true);
        replayHeader();
      } else {
        showHighlightsBar(false);
        showExitButton(false);
        if (e.kind === 'goal') ui.ctlView = 3;
        else { setPitchTab(false); selectPanel('bmin', false); }
        update();
      }
    }
    if (driver.on) driver.on('replay', onReplay);

    // The 2D tab between highlights (00596cb0, the controller's view
    // change): to the 2D view (00595a40) the panel shown is remembered
    // (+0x2ce0) unless it is the 2D pitch, and the 2D tab is enabled and
    // chosen; from it, the remembered panel comes back (00595b80, the
    // Overview when none) and the 2D tab is greyed ('itds'). A panel the
    // user chooses (0059a0a0) is remembered unless it is the 2D pitch.
    // The controller starts in view 2 (0059e310) with the Overview chosen.
    ui.ctlView = 2;
    ui.pitchTabOff = false;
    function setPitchTab(on) {
      ui.pitchTabOff = !on;
      for (const bar of ui.tabBars || []) {
        const tab = bar.querySelector('.cm-tab[data-panel="hilg"]');
        if (!tab) continue;
        if (on) tab.removeAttribute('aria-disabled'); else tab.setAttribute('aria-disabled', 'true');
        tabState(tab, ui.panel === 'hilg', !on);
      }
    }
    function watchView() {
      if (!paced() || driverReplay()) return;
      const v = driver.pacing.view;
      if (v == null || v === ui.ctlView) return;
      const was = ui.ctlView;
      ui.ctlView = v;
      if (v === PC.VIEW.PITCH) {
        if (ui.panel !== 'hilg') ui.lastPanel = ui.panel;
        setPitchTab(true);
        if (ui.panel !== 'hilg') selectPanel('hilg', false);
      } else if (was === PC.VIEW.PITCH) {
        const back = ui.lastPanel || 'bmin';
        if (ui.panel !== back) selectPanel(back, false);
        setPitchTab(false);
      }
    }
    if (driver.on) { driver.on('tick', watchView); driver.on('state', watchView); }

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
        // P4-W6: the report's View Highlights button (engine lists only)
        viewHighlights: driver.replay && driver.pacing && driver.pacing.lists && driver.pacing.lists() ? viewHighlightsButton : null,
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
        }, turfOptions(), pitchOptions()));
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
      if (p.node.kind === 'bmts' && opts.onProfile) hookRatings(box);
      const again = box.querySelector('.cm-scroll');
      if (again) again.scrollTop = scroll;
      if (id === 'bmin') paintCommentary();
    }

    // P6-PROF: a name in the Player Ratings panel (either team, the bench
    // too) opens that player's profile (copy/web-ref/index.md §17, prof/
    // 001-003); hovering shows the original's yellow box. The rows are the
    // ones panels.js teamTable lays out: the men on the pitch, then the bench.
    function hookRatings(box) {
      const PS = root.CMProfileScreen, PT = root.CMPlayText;
      stage.querySelectorAll('.cm-prof-tip').forEach(x => x.remove());     // a box of the rows drawn before
      [...box.querySelectorAll('.cm-tab-table')].forEach((tb, side) => {
        if (side > 1) return;
        const active = panelCtx(box).active(side);
        const list = active.concat((teams[side].bench || []).filter(p => !active.includes(p)));
        [...tb.querySelectorAll('.cm-row:not(.head)')].forEach((r, k) => {
          const p = list[k], cell = r.querySelectorAll('.cm-cell')[2];
          if (!p || !cell) return;
          cell.classList.add('cm-prof-link');
          cell.dataset.person = p.id;
          cell.dataset.side = String(side);
          if (PS && PT) PS.hint(cell, PT.t('prof_hint', { person: p.name }), stage, () => ui.scale || 1);
          cell.addEventListener('click', () => opts.onProfile(side, p));
        });
      });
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
      const unscaled = !!CM.eventByte(def, 3);
      return { inc, view: v.view, key: ev.index === inc.endIdx && ev.code === inc.keyId, unscaled };
    }
    // A line is on the bar: in the commentary view the match waits for it.
    // The key event's last line (or the bar more than 5 events past it)
    // ends a commentary highlight: the rest runs on FAST (0059a880, +0x2cc9).
    function lineShown() {
      const c = ui.commentary;
      // a line with a <Y> / <R> tag starts the pitch's card icon (0059a880)
      if (ui.panel === 'hilg' && ui.renderer && ui.renderer.cue && c.lines[c.idx] && c.lines[c.idx].card) ui.renderer.cue(c.lines[c.idx].card);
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
      c.flashLine = null;   // painted in its own colours: the flash timer starts again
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
    // The goal bar flashes (P4-W4). 0059a880 keeps the shown record's
    // events.cfg byte +3 (the 4th number after the id; set only for
    // EVENT_GOAL_SCORED, EVENT_ILLEGAL_GOAL_SCORED and EVENT_SHOOTOUT_SCORED)
    // at +0x2cdc and, for each of its lines, sets the timer +0x2c70 (a
    // restarting timer, kind 2) to 100 ms. Every frame (0059d9f0), while
    // +0x2cdc is set and the timer has run out, 005972a0 swaps the text
    // colour ('cmnt' colr) and the box colour ('cmpc' bcol) of the bar, and
    // of the overview's own box when the overview is the panel shown. A new
    // line is painted in its own colours again (00599ac0).
    const FLASH_MS = 100;
    function flashOf(ev) {
      if (!ev) return false;
      const def = ev.key ? commentaryDb.events && commentaryDb.events[ev.key] : ev.code != null && commentaryDb.events ? CM.byId(commentaryDb, ev.code) : null;
      return !!CM.eventByte(def, 3);
    }
    function flashCommentary(now) {
      const c = ui.commentary, line = c.lines[c.idx];
      if (!line || !flashOf(c.ev)) { c.flashLine = null; return; }
      if (c.flashLine !== line) { c.flashLine = line; c.flashAt = now; c.swapped = false; return; }
      if (!(now > c.flashAt + FLASH_MS)) return;
      c.flashAt = now;
      c.swapped = !c.swapped;
      const fg = c.swapped ? line.bg : line.fg, bg = c.swapped ? line.fg : line.bg;
      const box = ui.refs['cmpc:box'], txt = ui.refs['cmnt:text'];
      if (box && txt && !box.hidden) { thinBorder(box, bg); txt.style.color = rgb(fg); }
      const p = ui.panels.bmin, b = p && ui.panel === 'bmin' ? p.el.querySelector('.cm-ovcm') : null;
      if (b && !b.hidden) { thinBorder(b, bg); b.querySelector('.lbl').style.color = rgb(fg); }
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
      flashCommentary(now);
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

    // 008d2390: the words for each period code (P4-W4).
    const PERIOD_KEYS = ['Kick Off', 'Half Time', 'First Half', 'Second Half', 'ET Kick Off', 'ET Half Time',
      'ET First Half', 'ET Second Half', 'Penalties', 'Abandoned', 'Full Time<COMMENT - end of match>'];
    // The engine drivers give the code; the mock driver only its half.
    function periodOf(st) {
      if (st.period != null) return st.period;
      return st.finished ? 10 : st.half === 0 ? 0 : st.half === 1 ? 2 : 3;
    }
    function update() {
      const st = driver.state;
      const r = ui.refs;
      if (r['hgls:text']) r['hgls:text'].textContent = st.score[0];
      if (r['agls:text']) r['agls:text'].textContent = st.score[1];
      if (r['mttm:half']) {
        // MATCH_TIME_BOX (0058f730): 'half' from the period code (008d2340
        // -> 008d2390, frame-driver periodCode) when it changes; 'mins' is
        // trunc(MATCH +0xac x +0xa0f48 / 480), the clock minute, so stoppage
        // time counts on (46, 47 ...) and full time keeps the last minute.
        r['mttm:half'].textContent = t(PERIOD_KEYS[periodOf(st)]);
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
      replayHeader();     // P4-W6: a replay's own score (and in the viewer its time)
    }

    // ---------------------------------------------- popups and dialogs ---

    // Options menu (P4-W6): built in code by 0059ef80 (from 005a0660),
    // not from match controls.xml: Replays > No / Yes, Speed > Very Slow ..
    // Very Fast, Highlights > Full Match .. Only Commentary, each with a
    // check at the current choice, then Save. The three submenus are only
    // there outside the highlights viewer (+0x12f4 -1 or 1000000); Save is
    // greyed while the match is played (reference 010, 094). The page has
    // no game to save, so Save does nothing at full time either.
    function placePopup(menu, anchor) {
      const a = anchor.getBoundingClientRect(), s = stage.getBoundingClientRect();
      menu.style.left = (a.left - s.left) / ui.scale + 'px';     // client rects are scaled
      menu.style.bottom = ((s.bottom - a.top) / ui.scale + 2) + 'px';
      anchor.setAttribute('aria-expanded', 'true');
    }
    function menuKeys(menu, items, anchor, o) {
      o = o || {};
      menu.addEventListener('keydown', ev => {
        const live = items.filter(i => !i.disabled);
        const k = live.indexOf(document.activeElement);
        if (ev.key === 'ArrowDown') { ev.preventDefault(); live[(k + 1) % live.length].focus(); }
        else if (ev.key === 'ArrowUp') { ev.preventDefault(); live[(k - 1 + live.length) % live.length].focus(); }
        else if (ev.key === 'ArrowRight' && o.right) { ev.preventDefault(); o.right(document.activeElement); }
        else if (ev.key === 'ArrowLeft' && o.left) { ev.preventDefault(); ev.stopPropagation(); o.left(); }
        else if (ev.key === 'Escape') { ev.preventDefault(); if (o.left && o.isSub && o.isSub()) o.left(); else { closePopup(); anchor.focus(); } }
        else if (ev.key === 'Tab') { closePopup(); }
      });
    }
    function openOptions(anchor) {
      // a second click closes it (reference §7)
      if (ui.popup && ui.popup.anchor === anchor) { closePopup(); return; }
      closePopup();
      const menu = el('div', 'cm-menu cm-options', stage);
      menu.setAttribute('role', 'menu');
      SK.slice9(menu, 'menu/box');
      const st = driver.state;
      const groups = [
        { id: 'replays', title: 'Replays<COMMENT - match screen replays menu>',
          items: [{ id: 'norp', name: 'No', v: false }, { id: 'glrp', name: 'Yes', v: true }], cur: ui.settings.replays },
        { id: 'speed', title: 'Speed', items: RP.OPTION_SPEEDS.map(v => ({ id: v.id, name: v.name, v: v.x })), cur: st.speed },
        { id: 'mode', title: 'Highlights', items: RP.WATCH_MODES.map((n, i) => ({ id: 'm' + i, name: n, v: i })), cur: st.mode },
      ];
      const viewing = !!driverReplay() && driverReplay() === 'viewer';
      let sub = null;
      const closeSub = () => { if (sub) { sub.el.remove(); sub.parent.setAttribute('aria-expanded', 'false'); const p = sub.parent; sub = null; p.focus(); } };
      const top = [];
      const openSub = (g, parent) => {
        if (sub && sub.parent === parent) return;
        if (sub) { sub.el.remove(); sub.parent.setAttribute('aria-expanded', 'false'); sub = null; }
        const m = el('div', 'cm-menu cm-submenu', stage);
        m.setAttribute('role', 'menu');
        m.setAttribute('aria-label', t(g.title));
        SK.slice9(m, 'menu/box');
        const its = g.items.map(x => {
          const it = el('button', 'cm-menu-item', m, t(x.name));
          it.type = 'button';
          it.dataset.item = g.id + ':' + x.id;
          it.setAttribute('role', 'menuitemradio');
          const on = x.v === g.cur;
          it.setAttribute('aria-checked', on ? 'true' : 'false');
          if (on) it.style.color = rgb(selc);
          it.addEventListener('click', () => { setOption(g.id, x.v); closePopup(); anchor.focus(); });
          return it;
        });
        // beside the parent item, on its right (reference 011-013)
        // (on its left when the stage has no room; kept above the stage's bottom)
        const pr = parent.getBoundingClientRect(), mr = menu.getBoundingClientRect(), sr = stage.getBoundingClientRect();
        const sw = sr.width / ui.scale, sh = sr.height / ui.scale, mw = m.offsetWidth, mh = m.offsetHeight;
        let x = (mr.right - sr.left) / ui.scale;
        if (x + mw > sw) x = (mr.left - sr.left) / ui.scale - mw;
        m.style.left = Math.max(0, x) + 'px';
        m.style.top = Math.max(0, Math.min((pr.top - sr.top) / ui.scale - 10, sh - mh - 2)) + 'px';
        menuKeys(m, its, anchor, { left: closeSub, isSub: () => true });
        parent.setAttribute('aria-expanded', 'true');
        sub = { el: m, parent, items: its };
        ui.popup.sub = m;
      };
      ui.popup = { el: menu, anchor, sub: null };
      for (const g of groups) {
        const it = el('button', 'cm-menu-item cm-menu-parent', menu, t(g.title) + '  ▸');
        it.type = 'button';
        it.dataset.item = g.id;
        it.setAttribute('role', 'menuitem');
        it.setAttribute('aria-haspopup', 'menu');
        it.setAttribute('aria-expanded', 'false');
        if (viewing) { it.disabled = true; it.style.color = rgb(dscl); }
        const show = () => { if (!it.disabled) openSub(g, it); };
        it.addEventListener('click', () => { show(); if (sub) (sub.items.find(x => x.getAttribute('aria-checked') === 'true') || sub.items[0]).focus(); });
        it.addEventListener('pointerenter', show);
        top.push(it);
      }
      const save = el('button', 'cm-menu-item', menu, t('Save'));
      save.type = 'button';
      save.dataset.item = 'save';
      save.setAttribute('role', 'menuitem');
      save.disabled = !st.finished;
      if (save.disabled) save.style.color = rgb(dscl);
      else save.title = t('not_available');
      save.addEventListener('pointerenter', () => { if (sub) { sub.el.remove(); sub.parent.setAttribute('aria-expanded', 'false'); sub = null; } });
      top.push(save);
      placePopup(menu, anchor);
      menuKeys(menu, top, anchor, {
        right: item => { const g = groups.find(x => x.id === item.dataset.item); if (g && !item.disabled) { openSub(g, item); (sub.items.find(x => x.getAttribute('aria-checked') === 'true') || sub.items[0]).focus(); } },
      });
      (top.find(i => !i.disabled) || top[0]).focus();
    }
    function closePopup() {
      if (!ui.popup) return;
      ui.popup.anchor.setAttribute('aria-expanded', 'false');
      if (ui.popup.sub) ui.popup.sub.remove();
      ui.popup.el.remove();
      ui.popup = null;
    }

    // Tactics: for now only the substitution, sent as driver.applyChange.
    function openTactics(side, anchor) {
      closePopup(); closeDialog();
      if (opts.onTactics) return opts.onTactics(side, anchor);   // P6-T1: the play page's tactics screen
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

    function onKey(ev) {
      if (ui.dialog || ev.altKey || ev.ctrlKey || ev.metaKey) return;
      const tag = (ev.target && ev.target.tagName) || '';
      const typing = tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA';
      if (typing) return;
      if ((ev.key === ' ' && tag !== 'BUTTON') || ev.key === 'p' || ev.key === 'P') { ev.preventDefault(); driver.toggle(); }
      // the five Options speeds (P4-W6), stored like a menu choice
      else if (ev.key === '+' || ev.key === '=') setOption('speed', RP.stepSpeed(driver.state.speed, 1));
      else if (ev.key === '-' || ev.key === '_') setOption('speed', RP.stepSpeed(driver.state.speed, -1));
      else if (ev.key === 'v' || ev.key === 'V') setOption('mode', (driver.state.mode + 1) % 4);
      else if ((ev.key === 'o' || ev.key === 'O') && ui.refs['opts:btn']) openOptions(ui.refs['opts:btn']);
      else if ((ev.key === 'm' || ev.key === 'M') && ui.sound) ui.sound.set(ui.sound.settings.muted ? Math.round(ui.sound.settings.volume * 100) : 0);
      else if (ev.key === 'Escape') closePopup();
      else if (/^[1-9]$/.test(ev.key) && !ui.popup) {
        const tabs = [...stage.querySelectorAll('.cm-tab')];
        const tab = tabs[Number(ev.key) - 1];
        if (tab && !tab.getAttribute('aria-disabled')) selectPanel(tab.dataset.panel, true);
      }
    }
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', ev => {
      if (ui.popup && !ui.popup.el.contains(ev.target) && !ui.popup.anchor.contains(ev.target)
        && !(ui.popup.sub && ui.popup.sub.contains(ev.target))) closePopup();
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
          return { lines: f.lines.length, d: f.duration, flag3: !!CM.eventByte(def, 3) };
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
      renderer: () => ui.renderer,
      destroy() { root.cancelAnimationFrame(raf); document.removeEventListener('keydown', onKey); if (ui.sound) ui.sound.mixer.stopAll(); host.textContent = ''; },
      sound: () => ui.sound,
    };
  }

  root.CMMatchScreen = { create };
})(this);
