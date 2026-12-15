// The player profile in the match (stream P6-PROF): the person screen's
// Profile tab drawn over the match screen's area, opened from the Player
// Ratings panel (a name) or from the tactics screen's list (a name).
//
// What the original shows is in copy/web-ref/index.md §17 (prof/010, 022).
// The rules below are the exe's (4.1.5 addresses):
//
//   rows      PLAYER_PROFILE_PANEL fill (00706760): the display attributes
//             0..41 are sorted by their translated names (qsort with
//             0071e750: wcscoll of the 0071ddc0 names) and go to three
//             tables: Technical (11..21+22; a goalkeeper: 0..10 under the
//             title Goalkeeping), Mental (23..34), Physical (35..41), then
//             the special rows of 007063f0 in the Physical table: the
//             goalkeeper / outfield rating (0xff), Condition (0xfe),
//             Preferred Foot (0xfd), Form (0xfc) and Morale (0xfb)
//   values    ACTUAL_PLAYER vf14 (0076b7f0) maps a display attribute to its
//             database index; the getter vf6 (00768e00) gives the stored
//             byte, except indexes 12..36, stored relative to the ability,
//             which go through 00768ec0; a goalkeeper's (vf33: position
//             rating 0 >= 15, 00411dd0) Creativity and Off The Ball go
//             through 00768f70 instead
//   colours   player profile.xml: ctec/cteb, cmen/cmeb, cphy/cphb,
//             cgoa/cgob (>= exca: the bright one; 00706210), catt for the
//             names, cats/catv for the special rows
//
// The values come from the match's own record of each player (the kick-off
// archive: MATCH_PLAYER +0x7bc + i and +0x80c before kick-off), see
// docs/match-profile.md for what that leaves out.
(function (root) {
  'use strict';

  // ------------------------------------------------------- pure rules ---

  // display attribute -> database index (0076b7f0)
  const DISPLAY_DB = [24, 25, 26, 44, 23, 27, 33, 45, 46, 28, 31,
    12, 13, 14, 15, 16, 43, 17, 19, 20, 48, 21, 36,
    58, 29, 56, 22, 30, 64, 39, 53, 18, 32, 41, 42,
    47, 59, 55, 51, 50, 49, 52];
  // display attribute -> its long name (0071ddc0 with 2), the .ltf keys
  const NAMES = ['Aerial Ability', 'Command Of Area', 'Communication', 'Eccentricity', 'Handling', 'Kicking', 'Reflexes',
    'Rushing Out', 'Tendency To Punch', 'Throwing', 'One On Ones',
    'Crossing', 'Dribbling', 'Finishing', 'Heading', 'Long Shots', 'Long Throws', 'Marking', 'Passing', 'Penalty Taking',
    'Set Pieces', 'Tackling', 'Technique',
    'Aggression', 'Anticipation', 'Bravery', 'Creativity', 'Decisions', 'Determination', 'Flair', 'Influence',
    'Off The Ball', 'Positioning', 'Teamwork', 'Work Rate',
    'Acceleration', 'Agility', 'Balance<COMMENT - playing attribute>', 'Pace', 'Stamina', 'Strength', 'Jumping'];
  const GROUPS = { goalkeeping: [0, 10], technical: [11, 22], mental: [23, 34], physical: [35, 41] };
  const TITLES = { goalkeeping: 'Goalkeeping<COMMENT the title for goalkeeping player attributes>',
    technical: 'Technical<COMMENT the title for technical player attributes>', mental: 'Mental', physical: 'Physical' };
  const WORDS = ['Goalkeeper Rating', 'Outfield Rating', 'Condition', 'Preferred Foot', 'Right Only', 'Right<prefers right foot>',
    'Left Only', 'Left<prefers left foot>', 'Either', 'Profile', 'Information', 'Form', 'History', 'Back To Match',
    'Show effects of training', '<%number#1>%'];
  const KEYS = NAMES.concat(Object.values(TITLES), WORDS);

  const trunc = v => Math.trunc(v);
  // 00768ec0: an attribute stored relative to the ability (database 12..36)
  // as the screens show it. The game sets the x87 control word 0x027f (53-bit
  // precision, docs/d5-negative-pow.md), so doubles give the same results.
  function shown(a, ca) {
    const x = (a + a + ca) * 0.05 + 10.0;
    if (x < 1.0) return 1;
    const y = (x * x * 0.1 + x) * 0.3333333333333333 + 0.5;
    if (y > 1.0 && y >= 20.0) return 20;
    if (y <= 1.0) return 1;
    return trunc(y);
  }
  // 00768f70: a goalkeeper's Creativity / Off The Ball, the ability taken
  // a tenth (as the original does)
  function shownKeeper(a, ca) {
    const x = (a + a + ca * 0.1) * 0.05 + 10.0;
    if (x < 1.0) return 1;
    const y = (x * 0.1 + 1.0) * x * 0.3333333333333333 + 0.5;
    if (y > 1.0 && y >= 20.0) return 20;
    if (y <= 1.0) return 1;
    return trunc(y);
  }
  const i8 = v => (v << 24) >> 24;
  // vf33 -> 00411dd0: the goalkeeper position rating at least 15
  const isKeeper = attrs => i8(attrs[0]) >= 15;
  // vf6 (00768e00): database attribute i
  function attribute(attrs, ca, i) {
    const a = i8(attrs[i]);
    return i >= 12 && i <= 36 ? shown(a, ca) : a;
  }
  // vf14 (0076b7f0): the 42 display values
  function displayValues(attrs, ca) {
    const gk = isKeeper(attrs);
    return DISPLAY_DB.map((db, d) => {
      if (gk && (d === 0x1a || d === 0x1f)) return shownKeeper(i8(attrs[db]), ca);
      return attribute(attrs, ca, db);
    });
  }
  // 007063f0 case 0xff: the mean of the other kind's attributes (outfield
  // players: Goalkeeping 0..10; goalkeepers: Technical 11..22) times a
  // float 1/11 or 1/12, halved, at least 1, truncated; '-' when seven or
  // more of the values are unknown (negative) or the mean is negative
  // (the original counts 43 bytes: the 42 values and the byte after them,
  // not part of the match data; taken here as known)
  function rating(values, keeper) {
    const from = keeper ? 11 : 0, n = keeper ? 12 : 11;
    const k = keeper ? 0.0833333358168602 : 0.09090909361839294;
    let sum = 0;
    for (let i = from; i < from + n; i++) sum += values[i];
    const neg = values.filter(v => v < 0).length;
    const avg = sum * k;
    if (neg >= 7 || !(avg >= 0)) return null;
    let v = avg * 0.5;
    if (!(1.0 <= v)) v = 1.0;
    return trunc(v);
  }
  // 007063f0 case 0xfd: the two foot attributes (database 37 left, 38 right)
  function footWord(left, right) {
    if (left < 16) return left < 8 ? 'Right Only' : 'Right<prefers right foot>';
    if (right < 8) return 'Left Only';
    if (right < 14) return 'Left<prefers left foot>';
    return 'Either';
  }
  // the tables of the Profile tab. name(d) gives the translated name the
  // original sorts by (wcscoll in the C locale: UTF-16 code units)
  function tables(p, name) {
    const values = displayValues(p.attrs, p.ca);
    const keeper = isKeeper(p.attrs);
    const order = NAMES.map((n, d) => d).sort((a, b) => { const x = name(a), y = name(b); return x < y ? -1 : x > y ? 1 : 0; });
    const pick = g => order.filter(d => d >= GROUPS[g][0] && d <= GROUPS[g][1]).map(d => ({ id: d, key: NAMES[d], value: values[d] }));
    const first = keeper ? 'goalkeeping' : 'technical';
    const special = [
      { id: 0xff, key: keeper ? 'Outfield Rating' : 'Goalkeeper Rating', value: rating(values, keeper), special: true },
      { id: 0xfe, key: 'Condition', value: p.condition == null || p.condition === -1 ? null : p.condition, percent: true, special: true },
      { id: 0xfd, key: 'Preferred Foot', word: footWord(i8(p.attrs[37]), i8(p.attrs[38])), special: true },
    ];
    return { keeper, values, boxes: [
      { group: first, title: TITLES[first], rows: pick(first) },
      { group: 'mental', title: TITLES.mental, rows: pick('mental') },
      { group: 'physical', title: TITLES.physical, rows: pick('physical').concat(special) }] };
  }
  // the record of one player in a kick-off archive (MATCH_PLAYER::pack
  // 008f5080): a header byte, the 65 attribute bytes, the u8 +0x830 and the
  // u16 fields +0x800 .. +0x80c: the ability before kick-off at +79
  function fromArchive(bytes, at) {
    const attrs = Array.from(bytes.subarray(at + 1, at + 66), i8);
    const ca = bytes[at + 79] | (bytes[at + 80] << 8);
    return { attrs, ca: (ca << 16) >> 16 };
  }

  // ---------------------------------------------------------- screen ---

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

  // The yellow hover box of a name ("Select to view <name>'s profile", .ltf
  // STR-14857), as the original shows it under the pointer (prof/002, 034).
  function hint(target, text, host, scaleOf) {
    let tip = null;
    const hide = () => { if (tip) { tip.remove(); tip = null; } };
    target.addEventListener('pointerenter', ev => {
      hide();
      const k = scaleOf ? scaleOf() : 1;
      const base = host.getBoundingClientRect();
      tip = el('div', 'cm-prof-tip', host, text);
      tip.setAttribute('role', 'tooltip');
      tip.style.left = ((ev.clientX - base.left) / k - 40) + 'px';
      tip.style.top = ((ev.clientY - base.top) / k + 14) + 'px';
    });
    target.addEventListener('pointerleave', hide);
    target.addEventListener('click', hide);
    target.setAttribute('aria-description', text);
    return hide;
  }

  function open(opts) {
    const CML = root.CMLayout, SK = root.CMSkin, P = root.CMPanels, PT = root.CMPlayText;
    const t = (k, v) => PT.t(k, v);
    const S = opts.data.settings || {};
    const selc = S.selc || [255, 255, 51], dscl = S.dscl || [160, 160, 160];
    const txcl = Array.isArray(S.txcl) ? S.txcl : [255, 255, 255];
    const fonts = { control: pt(S.cnsn || 9), small: pt(S.cnss || 7), title: pt(S.tlss || 22), text: pt(S.txsn || 10) };
    const stage = opts.stage, lay = opts.layout, team = opts.team, person = opts.person;
    const W = lay.W, H = lay.H, R = lay.match.abs;
    const rgb = (c, a) => SK.rgbCss(c, a);
    const mttl = (CML.find(lay.match, 'mttl') || lay.match).abs;
    const pnls = CML.find(lay.match, 'pnls');
    const tabsTop = pnls ? pnls.abs.y : mttl.y + mttl.h + 16;
    const tabBar = stage.querySelector('.cm-tabs');
    const TAB_H = tabBar ? parseFloat(tabBar.style.height) || 20 : 20;
    const tree = opts.play && opts.play.trees && opts.play.trees.playerProfile;
    const col = (id, d) => {
      const c = tree && ((tree.colours && tree.colours[id]) || (tree.props && tree.props[id]));
      return Array.isArray(c) ? c : d;
    };
    const exca = tree && tree.props && typeof tree.props.exca === 'number' ? tree.props.exca : 15;
    const COL = { technical: [col('ctec', [255, 208, 0]), col('cteb', [255, 240, 0])], mental: [col('cmen', [255, 208, 0]), col('cmeb', [255, 240, 0])],
      physical: [col('cphy', [255, 208, 0]), col('cphb', [255, 240, 0])], goalkeeping: [col('cgoa', [255, 208, 0]), col('cgob', [255, 240, 0])],
      catt: col('catt', [255, 255, 255]), cats: col('cats', [255, 208, 0]), catv: col('catv', [255, 100, 0]) };

    const host = el('div', 'cm-prof', stage);
    host.setAttribute('role', 'dialog');
    host.setAttribute('aria-modal', 'true');
    at(host, { x: 0, y: 0, w: W, h: H });
    host.dataset.side = String(opts.side);
    host.dataset.from = opts.from || 'match';
    const area = at(el('div', 'cm-prof-area', host), R);
    const rel = r => ({ x: r.x - R.x, y: r.y - R.y, w: r.w, h: r.h });
    // the background picture, as the screens over the match screen copy it
    const bg = at(el('div', 'cm-bg', area), { x: -R.x, y: -R.y, w: W, h: H });
    const pic = SK.asset('bg/default');
    if (pic) bg.style.backgroundImage = 'url("' + pic.url + '")';
    el('div', 'cm-bg-shade', bg).style.background = rgb(S.bgcl || [0, 0, 0], CML.num(S.bgop, 0.7));

    // title bar in the club's colours: "<No>. <Full Name> (<Club>)"
    const tb = at(el('div', 'w cm-tac-title cm-prof-title', area), rel(mttl));
    if (SK.asset('panels/titlebar_left')) SK.slice3Tinted(tb, 'panels/titlebar', team.bg);
    else tb.style.background = rgb(team.bg);
    const head = (person.num != null && person.num >= 0 ? person.num + '. ' : '') + person.name + ' (' + (team.short || team.name) + ')';
    const h1 = el('div', 'lbl title cm-prof-h1', tb, head);
    h1.style.fontSize = fonts.title + 'px'; h1.style.color = rgb(team.fg);
    h1.setAttribute('role', 'heading');

    // the tabs: Profile, Information, Form, History (the opponent's: no
    // Form); only Profile has match data
    const tabs = opts.own ? ['Profile', 'Information', 'Form', 'History'] : ['Profile', 'Information', 'History'];
    const bar = at(el('div', 'cm-tabs cm-prof-tabs', area), { x: 0, y: tabsTop - R.y, w: R.w, h: TAB_H });
    bar.setAttribute('role', 'tablist');
    tabs.forEach((name, i) => {
      const x0 = Math.round(i * R.w / tabs.length), x1 = Math.round((i + 1) * R.w / tabs.length);
      const tab = el('button', 'cm-tab', bar);
      tab.type = 'button';
      tab.setAttribute('role', 'tab');
      tab.dataset.tab = name;
      Object.assign(tab.style, { left: x0 + 'px', width: (x1 - x0) + 'px' });
      const pos = i === 0 ? 'first' : i === tabs.length - 1 ? 'last' : 'normal';
      const sel = i === 0;
      tab.setAttribute('aria-selected', sel ? 'true' : 'false');
      if (!sel) { tab.setAttribute('aria-disabled', 'true'); tab.title = t('prof_no_data'); }
      SK.slice3(tab, 'tabs/' + pos, sel ? 'selected' : 'disabled');
      const s = el('span', 'lbl', tab, t(name));
      s.style.fontSize = fonts.control + 'px';
      s.style.color = rgb(sel ? selc : dscl);
    });

    // the panel (player profile.xml) under the tabs
    const body = { x: 0, y: tabsTop - R.y + TAB_H + 4, w: R.w, h: R.h - (tabsTop - R.y + TAB_H + 4) };
    const data = opts.profile ? tables(Object.assign({ condition: opts.condition }, opts.profile), d => t(NAMES[d])) : null;
    const ui = { tables: data };
    if (!data) {
      host.dataset.noData = '1';
      const n = at(el('div', 'cm-prof-none', area, t('prof_no_data')), { x: body.x + 12, y: body.y + 8, w: body.w - 24, h: 24 });
      n.style.fontSize = fonts.control + 'px';
      n.style.color = rgb(dscl);
    } else {
      const lt = tree ? CML.clone(tree) : null;
      const rowh = fonts.control + 2, rwsp = 3;
      const maxRows = Math.max(...data.boxes.map(b => b.rows.length));
      const boxH = 24 + maxRows * (rowh + rwsp) - rwsp + 8 + 4;
      let rects = null, shtp = null;
      if (lt) {
        CML.layout(lt, { x: body.x, y: body.y, w: body.w, h: boxH + 26 }, { defaultWidth: CML.num(S.dcwd, 128), defaultHeight: 22 });
        const boxes = [];
        CML.findAll(lt, n => n.kind === 'tbox', boxes);
        rects = boxes.map(b => b.abs);
        shtp = CML.find(lt, 'shtp');
      }
      // the opponent has no "Show effects of training" row: the boxes start
      // at its place (prof/022)
      const dy = !opts.own && shtp ? -(rects[0].y - shtp.abs.y) : 0;
      if (opts.own && shtp) {
        const cb = CML.find(lt, 'shtr').abs;
        const w = at(el('div', 'cm-prof-train', area), { x: cb.x, y: cb.y, w: cb.w + 40, h: cb.h });
        w.setAttribute('aria-disabled', 'true');
        w.title = t('prof_no_data');
        el('span', 'cm-tac-tick', w);
        const l = el('span', 'lbl', w, t('Show effects of training'));
        l.style.fontSize = fonts.control + 'px'; l.style.color = rgb(dscl);
        // right-aligned in the panel as the original (arhz right)
        w.style.left = (body.x + body.w - (cb.w + 40)) + 'px';
      }
      const fallback = k => ({ x: body.x + k * Math.trunc((body.w + 4) / 3), y: body.y + 26, w: Math.trunc((body.w + 4) / 3) - 4, h: boxH });
      data.boxes.forEach((b, k) => {
        const r0 = rects && rects[k] ? rects[k] : fallback(k);
        const r = { x: r0.x, y: r0.y + dy, w: r0.w, h: boxH };
        const { box, body: bb, client } = P.titledBox(document, area, r, t(b.title));
        box.dataset.group = b.group;
        const rows = b.rows.map(row => {
          if (row.special) {
            const v = row.word ? t(row.word) : row.value == null ? '-' : row.percent ? t('<%number#1>%').replace(/<%number#1[^>]*>/, String(row.value)) : String(row.value);
            return [{ text: t(row.key), colour: COL.cats }, { text: v, colour: COL.catv, align: 'right' }, {}];
          }
          const c = COL[b.group][row.value >= exca ? 1 : 0];
          return [{ text: t(row.key), colour: COL.catt }, { text: row.value < 1 ? '-' : String(row.value), colour: c, align: 'right' }, {}];
        });
        const tab = P.table(document, bb, { x: 0, y: 0, w: client.w, h: client.h }, { layo: '-6,-2,-1', rowh, rwsp, stripes: true, rows,
          fontSize: fonts.control, cellPad: 4, label: t(b.title) }, SK);
        tab.querySelectorAll('.cm-row').forEach((re, j) => { const row = b.rows[j]; re.dataset.attr = String(row.id); re.dataset.value = row.word || (row.value == null ? '-' : String(row.value)); });
      });
    }

    // the info bar: only the ticker (the original's "Actions" menu has
    // nothing the match data gives)
    const acts = stage.querySelector('[data-id="acts"]');
    if (acts) acts.style.visibility = 'hidden';
    const ticker = acts ? acts.querySelector('.cm-ticker') : null;
    if (ticker) ticker.style.visibility = 'visible';

    // the menu bar: "Back To Match" on the top button; the back arrow goes
    // back to where the profile came from
    const navBtn = stage.querySelector('[data-id="mtpl"] button');
    const navLbl = navBtn && navBtn.querySelector('.lbl');
    const navText = navLbl ? navLbl.textContent : '';
    const navWasDisabled = navBtn ? navBtn.disabled : false;
    if (navBtn) navBtn.disabled = false;
    if (navLbl) navLbl.textContent = t('Back To Match');
    const backBtn = stage.querySelector('[data-id="prev"] button');
    const onClick = ev => {
      const tgt = ev.target;
      if (navBtn && navBtn.contains(tgt)) { ev.stopImmediatePropagation(); ev.preventDefault(); finish('match'); return; }
      if (backBtn && backBtn.contains(tgt)) { ev.stopImmediatePropagation(); ev.preventDefault(); finish('back'); }
    };
    root.addEventListener('click', onClick, true);
    const onKey = ev => {
      if (ev.key === 'Escape') { ev.stopImmediatePropagation(); ev.preventDefault(); finish('back'); }
      else if (ev.key === ' ' || ev.code === 'Space') { ev.stopImmediatePropagation(); ev.preventDefault(); }
    };
    document.addEventListener('keydown', onKey, true);

    // the top-left box: the day, the date and the kick-off time (as the
    // tactics screen shows it, prof/010)
    const clockBox = stage.querySelector('[data-id="mttm"]');
    let dateBox = null;
    const hidden = [];
    const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const d = opts.date;
    if (clockBox && d && d.year > 0 && d.day != null && d.day >= 0 && !clockBox.querySelector('.cm-tac-date')) {
      const dt = new Date(Date.UTC(d.year, 0, 1 + d.day));
      const lines = [t(DAYS[dt.getUTCDay()]), dt.getUTCDate() + '.' + (dt.getUTCMonth() + 1) + '.' + d.year];
      if (d.flag > 0) { const m = 6 * 60 + (d.flag - 1) * 15; lines.push(String(Math.trunc(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')); }
      const lbls = [...clockBox.querySelectorAll('.lbl')];
      const colour = lbls[0] ? getComputedStyle(lbls[0]).color : rgb(selc);
      lbls.forEach(x => { hidden.push(x); x.style.visibility = 'hidden'; });
      dateBox = el('div', 'cm-tac-date', clockBox);
      lines.forEach(s => { const q = el('div', null, dateBox, s); q.style.fontSize = fonts.control + 'px'; q.style.color = colour; });
    }

    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      root.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey, true);
      if (acts) acts.style.visibility = '';
      if (ticker) ticker.style.visibility = '';
      if (dateBox) dateBox.remove();
      hidden.forEach(x => { x.style.visibility = ''; });
      if (navLbl) navLbl.textContent = navText;
      if (navBtn) navBtn.disabled = navWasDisabled;
      host.remove();
    }
    // how: 'match' (Back To Match) or 'back' (the back arrow, Escape)
    function finish(how) {
      close();
      if (opts.onClose) opts.onClose(how);
    }
    return { el: host, close, finish, get tables() { return ui.tables; } };
  }

  const api = { DISPLAY_DB, NAMES, GROUPS, KEYS, shown, shownKeeper, isKeeper, displayValues, rating, footWord, tables, fromArchive, hint, open };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMProfileScreen = api;
})(this);
