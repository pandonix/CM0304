// Contents of the match screen's panels (plan M8). The exe builds each panel
// in code from generic widgets (TITLED_BOX 'tbox', TABLE 'tabl', LABEL,
// STANDARD_COLUMN_LABEL 'sclb'), so this file reproduces those widgets in the
// DOM and fills them the way each panel's builder does. Addresses are 4.1.5;
// what each rule rests on, and how sure it is, is in the hand-back notes.
//
// Pure helpers (statsRows, resolveColumns, teamColumns, ...) need no DOM and
// are tested under node; the DOM builders take a document from the parent.
(function (root) {
  'use strict';

  // ------------------------------------------------------- pure rules ---

  // MATCH_STATS_PANEL rows (labels 005b2190, values 005b2310 -> 005b2100).
  // `get` reads the team stats record: counts are bytes, the four ratios are
  // completed * 100 / attempted with C truncation, '-' when nothing was tried.
  const STAT_ROWS = [
    { label: 'Shots', get: s => s.shots },
    { label: 'On Target', get: s => s.on_target },
    { label: 'Off Target', get: s => s.shots - s.on_target },
    { label: 'Corners', get: s => s.corners },
    { label: 'Free Kicks', get: s => s.free_kicks },
    { label: 'Throw-Ins', get: s => s.throw_ins },
    { label: 'Fouls', get: s => s.fouls },
    { label: 'Offsides', get: s => s.offsides },
    { label: 'Passes Completed', ratio: 'passes' },
    { label: 'Crosses Completed', ratio: 'crosses' },
    { label: 'Tackles Won', ratio: 'tackles' },
    { label: 'Headers Won', ratio: 'headers' },
    { label: 'Yellow Cards', get: s => s.yellow, colour: 'yelc' },
    { label: 'Red Cards', get: s => s.red, colour: 'redc' },
  ];
  function statValue(row, s) {
    if (row.ratio) {
      const r = (s && s[row.ratio]) || [0, 0];       // [attempted, completed]
      if (!r[0]) return '-';
      return Math.trunc(r[1] * 100 / r[0]) + '%';
    }
    const v = s ? row.get(s) : -1;
    return String(v == null || v === -1 || Number.isNaN(v) ? 0 : v);
  }
  function statsRows(stats) {
    return STAT_ROWS.map(r => ({ label: r.label, home: statValue(r, stats[0]), away: statValue(r, stats[1]), colour: r.colour || null }));
  }

  // TABLE 'layo': a comma list of column widths. Positive = pixels; -n =
  // n shares of what the fixed columns leave (stats "-1, -6, -1" puts the
  // value columns at 1/16 and 15/16 of the width, as the 4.1.5 recording
  // shows). Edges are rounded on the running sum so the columns tile exactly.
  // Optional o: { gap, left, right }: columns 'gap' apart (TABLE 'cosp',
  // default 1 in the ctor 009a9280) inside left / right insets.
  function resolveColumns(layo, width, o) {
    const ws = String(layo).split(',').map(s => Number(s.trim())).filter(n => !Number.isNaN(n));
    const gap = (o && o.gap) || 0, left = (o && o.left) || 0, right = (o && o.right) || 0;
    const fixed = ws.filter(w => w > 0).reduce((a, b) => a + b, 0);
    const shares = ws.filter(w => w < 0).reduce((a, b) => a - b, 0);
    const free = Math.max(0, width - left - right - gap * Math.max(0, ws.length - 1) - fixed);
    const out = [];
    let acc = left, x = left;
    ws.forEach((w, i) => {
      acc += w > 0 ? w : (shares ? free * -w / shares : 0);
      const x1 = Math.round(acc);
      out.push({ x, w: x1 - x });
      acc += gap;
      x = x1 + gap;
      if (i === ws.length - 1) x = x1;
    });
    return out;
  }

  // MATCH_TEAM_STATS_PANEL columns (005b3630): No., C., Name, Inf. at
  // "30, 15, -1, 60", then one 26 px column per stat. The full panels
  // (Home/Away Stats tabs) list 0xd17ec0, the half ones inside Player
  // Ratings list 0xd17ed8 (Rat, Gls). Abbreviations 008c1d00, hints 008c1ef0.
  const STAT_COLUMNS = [
    ['Pas', 'Pass Attempts'], ['Cmp', 'Passes Completed'], ['Key<COMMENT - key passes>', 'Key Passes'],
    ['Tck', 'Tackles Attempted'], ['Won<COMMENT - tackles won>', 'Tackles Won'], ['Key<COMMENT - key tackles>', 'Key Tackles'],
    ['Hea', 'Headers Attempted'], ['Won<COMMENT - headers won>', 'Headers Won'], ['Key<COMMENT - key headers>', 'Key Headers'],
    ['Ast', 'Assists'], ['Sho<COMMENT - shots>', 'Shots Attempted'], ['Sot<COMMENT - shots on target>', 'Shots On Goal'],
    ['Int<COMMENT - interceptions>', 'Interceptions Made'], ['Run', 'Runs Past Opponent'], ['Off<COMMENT - offsides>', 'Offside'],
    ['Fou', 'Fouls Made'], ['Fld', 'Fouls Against'], ['Con<COMMENT - condition>', 'Condition'], ['Rat<COMMENT - rating>', 'Rating'],
    ['Gls', 'Goals'],
  ];
  const STAT_KEYS = ['pass_att', 'pass_cmp', 'key_passes', 'tck_att', 'tck_won', 'key_tackles', 'hea_att', 'hea_won',
    'key_headers', 'assists', 'shots', 'on_target', 'interceptions', 'runs', 'offsides', 'fouls', 'fouled',
    'condition', 'rating', 'goals'];
  const FULL_LIST = [0, 1, 2, 3, 4, 5, 6, 7, 8, 12, 13, 14, 15, 16, 9, 10, 11, 17, 18, 19];
  const HALF_LIST = [18, 19];
  function teamColumns(full) {
    const list = full ? FULL_LIST : HALF_LIST;
    return {
      layo: '30, 15, -1, 60' + list.map(() => ', 26').join(''),
      stats: list.map(i => ({ id: i, key: STAT_KEYS[i], abbr: STAT_COLUMNS[i][0], hint: STAT_COLUMNS[i][1] })),
    };
  }
  function playerStat(p, key) {
    if (key === 'rating') return p.rating == null ? '' : String(Math.round(p.rating));
    const v = p[key];
    return v == null ? '0' : String(v);
  }

  // ---------------------------------------------------------- widgets ---

  function el(doc, tag, cls, parent, text) {
    const e = doc.createElement(tag);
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

  // TITLED_BOX < BORDERED_BOX < PLAIN_BOX. Frame style 'spec' 0x204 =
  // thin_border | textured_light (style names 00c53b44.., bits 0x4/0x200),
  // painted by 0098dc00. The frame line is drawn on the box rectangle shrunk
  // by the box style's image borders (PLAIN_BOX 009dacc0 -> 009d3570 with
  // the metrics of 009d31a0; ter skin boxes/plain.xml brdl..brdb = 3), then
  // moved down half a title-font height (009a2500). The title sits 8 px in
  // from that rectangle's left (009a2700) over a gap in the top line.
  // Content: 11 px in from the box sides and 24 px down from its top
  // (= 3 + 3 + title font + 2, 009a2480), measured on both recordings
  // (4.1.5 video 01, 4.1.1 video 04) once the videos are mapped to 1024 x 768
  // with their own x and y scales. Fill strength and line colour were
  // measured on the 4.1.5 recording (the texture itself is not reproduced).
  const TITLE_PX = 16;          // title font (skin 'tlsl' 12 pt)
  const FRAME_INSET = 3;        // plain.xml image borders
  const CONTENT_X = 11;         // content inset left and right (measured)
  const CONTENT_BOTTOM = 8;     // content inset at the bottom (measured, 4.1.5 stats rows)
  function titledBox(doc, parent, rect, title, opts) {
    opts = opts || {};
    const box = at(el(doc, 'div', 'cm-tbox', parent), rect);
    const fh = TITLE_PX;
    const half = fh >> 1;
    const lineY = half + FRAME_INSET;
    const line = at(el(doc, 'div', 'cm-tbox-line', box), { x: FRAME_INSET, y: lineY, w: rect.w - 2 * FRAME_INSET, h: rect.h - half - 2 * FRAME_INSET });
    line.setAttribute('aria-hidden', 'true');
    const t = el(doc, 'div', 'cm-tbox-title', box, title);
    const tx = FRAME_INSET + 8;
    t.style.left = tx + 'px';
    // The glyphs sit 1 px lower than a box centred on the line: measured on
    // the 4.1.5 recordings (title ink rows 122..135, videos 01 and 02).
    t.style.top = (lineY - (fh >> 1) + 1) + 'px';
    t.style.height = fh + 'px';
    t.style.lineHeight = fh + 'px';
    t.style.fontSize = fh + 'px';
    t.setAttribute('role', 'heading');
    // The top line stops at the title's box (text width + 8, 009a2700).
    const tw = Math.ceil(t.getBoundingClientRect ? t.getBoundingClientRect().width : title.length * fh);
    const seg = at(el(doc, 'div', 'cm-tbox-top', box), { x: tx + tw, y: lineY, w: Math.max(0, rect.w - FRAME_INSET - tx - tw), h: 1 });
    seg.setAttribute('aria-hidden', 'true');
    at(el(doc, 'div', 'cm-tbox-top', box), { x: FRAME_INSET, y: lineY, w: tx - FRAME_INSET, h: 1 }).setAttribute('aria-hidden', 'true');
    if (opts.collapsable) el(doc, 'div', 'cm-tbox-arrow', box, '\u25be').setAttribute('aria-hidden', 'true');
    const top = 2 * FRAME_INSET + fh + 2;
    const client = { x: CONTENT_X, y: top, w: rect.w - 2 * CONTENT_X, h: rect.h - top - CONTENT_BOTTOM };
    const body = at(el(doc, 'div', 'cm-tbox-body', box), client);
    return { box, body, client };
  }

  // TABLE: columns from 'layo', optional header row (skin table/heading
  // first/normal/last), fixed or automatic row height, stripes ('tstr',
  // skin table/stripe: black at 0.15, on rows 0, 2, 4 ...). Cells take
  // { text, colour, align, icon, cls }.
  // Rows are 'rowh' high and 'rwsp' apart (TABLE ctor 009a9280: rwsp 1,
  // rowh font height + 2; height n * (rowh + rwsp) - rwsp, 009a6d10). The
  // header row takes headerHeight; its skin bar is headerBar (17) high.
  function table(doc, parent, rect, spec, skin) {
    const cols = resolveColumns(spec.layo, rect.w, spec.columns);
    const rowh = spec.rowh;
    const rwsp = spec.rwsp == null ? 1 : spec.rwsp;
    const pitch = rowh + rwsp;
    const headH = spec.header ? spec.headerHeight || 17 : 0;
    const barH = Math.min(headH, spec.headerBar || 17);
    const rows = spec.rows || [];
    const h = headH + Math.max(0, rows.length * pitch - rwsp);
    let y0 = rect.y;
    if (spec.vcentre) y0 = rect.y + Math.max(0, Math.floor((rect.h - h) / 2));
    const tb = at(el(doc, 'div', 'cm-tab-table', parent), { x: rect.x, y: y0, w: rect.w, h: Math.min(h, rect.h) });
    tb.setAttribute('role', 'table');
    if (spec.label) tb.setAttribute('aria-label', spec.label);
    const align = (c, i) => (c && c.align) || (spec.align && spec.align[i]) || 'left';
    const put = (rowEl, c, i, y, hh, isHead) => {
      if (!cols[i]) return;
      const cell = at(el(doc, 'div', 'cm-cell' + (isHead ? ' head' : '') + (c && c.cls ? ' ' + c.cls : ''), rowEl),
        { x: cols[i].x, y: 0, w: cols[i].w, h: hh });
      cell.setAttribute('role', isHead ? 'columnheader' : 'cell');
      const a = align(c, i);
      cell.style.justifyContent = a === 'centre' ? 'center' : a === 'right' ? 'flex-end' : 'flex-start';
      if (spec.fontSize) cell.style.fontSize = spec.fontSize + 'px';
      if (spec.cellPad != null && !isHead) cell.style.padding = '0 ' + spec.cellPad + 'px';
      if (c && c.icon) {
        const img = el(doc, 'img', 'cm-icon', cell);
        img.src = c.icon; img.alt = c.alt || '';
      }
      if (c && c.text != null) el(doc, 'span', null, cell, c.text);
      if (c && c.colour) cell.style.color = 'rgb(' + c.colour.join(',') + ')';
      if (c && c.hint) cell.title = c.hint;
    };
    if (spec.header) {
      const hr = at(el(doc, 'div', 'cm-row head', tb), { x: 0, y: 0, w: rect.w, h: barH });
      hr.setAttribute('role', 'row');
      spec.header.forEach((c, i) => {
        if (!cols[i]) return;
        const pos = i === 0 ? 'first' : i === cols.length - 1 ? 'last' : 'normal';
        const bx = i === 0 ? 0 : cols[i].x, bx1 = i === cols.length - 1 ? rect.w : cols[i + 1].x;
        const bg = at(el(doc, 'div', 'cm-head-bg', hr), { x: bx, y: 0, w: bx1 - bx, h: barH });
        if (skin) skin.slice3(bg, 'table/heading/' + pos);
        put(hr, Object.assign({ align: 'centre' }, c), i, 0, barH, true);
      });
    }
    rows.forEach((r, j) => {
      const re = at(el(doc, 'div', 'cm-row', tb), { x: 0, y: headH + j * pitch, w: rect.w, h: rowh });
      re.setAttribute('role', 'row');
      if (spec.stripes && j % 2 === 0) re.classList.add('stripe');
      if (r.separator) re.classList.add('sep');
      (r.cells || r).forEach((c, i) => put(re, c, i, 0, rowh, false));
    });
    return tb;
  }

  // ------------------------------------------------------- the panels ---

  // Each builder gets (ctx, body {w, h}) and fills ctx.root. ctx carries
  // document, t (text), colours (match.xml), teams, state, skin, icons.
  const BOX_V_INSET = 4;   // panel box: stks horizontal 0 / vertical 4 (005b2560)
  const fullRect = b => ({ x: 0, y: BOX_V_INSET, w: b.w, h: b.h - 2 * BOX_V_INSET });

  function matchStats(ctx, b) {
    const { box, client } = titledBox(ctx.doc, ctx.root, fullRect(b), ctx.t('Match Stats'));
    const rows = statsRows(ctx.state.stats).map(r => [
      { text: r.home }, { text: ctx.t(r.label), colour: r.colour ? ctx.colours[r.colour] : null }, { text: r.away }]);
    // 'mstb': layo "-1, -6, -1", cells 15 pt (spec 0x204, size 15, asiz 12),
    // columns 0 and 2 centred (algn 3), stripes, centred in the box (cenp).
    // Rows 25 apart as on the 4.1.5 recording: rowh 24 plus the default
    // rwsp 1, which also puts the text where video 01 has it.
    table(ctx.doc, box.lastChild, { x: 0, y: 0, w: client.w, h: client.h },
      { layo: '-1, -6, -1', rowh: 24, fontSize: 20, stripes: true, vcentre: true, align: ['centre', 'centre', 'centre'], rows, label: ctx.t('Match Stats') }, ctx.skin);
  }

  function teamTable(ctx, parent, rect, side, full) {
    const t = ctx.t, team = ctx.teams[side];
    const cols = teamColumns(full);
    const header = [{ text: t('No.'), hint: t('Squad Number') }, { text: t('C.<COMMENT - cards>'), hint: t('Cards') },
      { text: t('Name'), align: 'left' }, { text: t('Inf.'), hint: t('Info') }]
      .concat(cols.stats.map(s => ({ text: t(s.abbr), hint: t(s.hint) })));
    const active = ctx.active(side);
    const bench = (team.bench || []).filter(p => !active.includes(p));
    const sub = ctx.colours.subc || [150, 150, 150];
    const mom = ctx.colours.momc, goal = ctx.colours.goac;
    const row = (p, isSub) => {
      const name = p.captain ? t('<%person#1> (c)<COMMENT - marker to show captain of team>', { person: p.name }) : p.name;
      const card = p.red ? 'red card' : p.yellow >= 2 ? 'two yellows' : p.yellow ? 'yellow card' : null;
      const inf = p.injured ? 'injured' : p.mom ? 'man of the match' : null;
      const cells = [{ text: String(p.num), align: 'centre' }, card ? { icon: ctx.icon(card), alt: t(card) } : {},
        { text: name, colour: isSub ? sub : null }, inf ? { icon: ctx.icon(inf), alt: inf } : {}];
      for (const s of cols.stats) {
        // Goals stay blank while 0 (video 04: an empty Gls column at kick-off).
        const v = isSub && !p.played ? '' : playerStat(p, s.key);
        const c = { text: s.key === 'goals' && v === '0' ? '' : v, align: 'centre' };
        if (s.key === 'rating' && p.mom) c.colour = mom;
        if (s.key === 'goals' && p.goals) c.colour = goal;
        cells.push(c);
      }
      if (isSub) cells.forEach(c => { if (!c.colour && c.text != null) c.colour = sub; });
      return { cells };
    };
    const rows = active.map(p => row(p, false));
    const subs = bench.map(p => row(p, true));
    if (subs.length) subs[0].separator = true;
    // rowh 0x14 (005b3982), rows 21 apart; the header row takes a full row
    // height (20) under its 17 px bar: on video 04 the bar spans 142..158 and
    // the first row starts at 162, the dashed line (top of row 11) at 393.
    // Columns 1 px apart (cosp) inside a 5 px left and 6 px right inset, text
    // 1 px into its cell: measured on video 04 (No. cell 112..141, C. from
    // 143, Name from 159 with its text at 160, Rat from 495), not read from code.
    return table(ctx.doc, parent, rect, { layo: cols.layo, header, headerHeight: 20, rowh: 20, stripes: true,
      columns: { gap: 1, left: 5, right: 6 }, cellPad: 1,
      rows: rows.concat(subs), fontSize: 13, label: team.name }, ctx.skin);
  }

  function playerRatings(ctx, b) {
    const { box, client } = titledBox(ctx.doc, ctx.root, fullRect(b), ctx.t('Player Ratings'));
    // Two half panels, arrange horizontal "-1, -1" (005b3200). On video 04
    // they are 447 wide, 1 px apart, and leave 3 px free on the right
    // (measured: 107..553 and 555..1002 in a 107..1004 client).
    const hw = Math.floor((client.w - 4) / 2);
    [0, 1].forEach(side => teamTable(ctx, box.lastChild, { x: side ? hw + 1 : 0, y: 0, w: hw, h: client.h }, side, false));
  }

  function teamStats(ctx, b, side) {
    const title = ctx.t('<%team#1-short> Stats', { team: ctx.teams[side].short });
    const { box, client } = titledBox(ctx.doc, ctx.root, fullRect(b), title);
    teamTable(ctx, box.lastChild, { x: 0, y: 0, w: client.w, h: client.h }, side, true);
  }

  // BOTH_MATCH_INCIDENTS_PANELS (005a2d00): 'Match Incidents' box taking the
  // free height (arrange vertical bottom+extend), home and away incident lists
  // at "-1, 10, -1", the half-time score label (colour 0xd45588, 24 high,
  // shown from half time), then the collapsable 'Fixture' box whose table
  // 'fxdt' is "120, -1, 30, 120, -1": Competition/Date, Referee/Weather,
  // Venue/Attendance; labels white (0xd454fc).
  // Incident rows (005a4710): one row per player and incident kind, the
  // player's text in a label that takes the free width and the minutes,
  // joined by ', ', in a 70 px label after it. Text and colour by kind
  // (incident byte +6, jump table 0x5a4fcc): own goal 'ownc' "<p> own goal",
  // missed penalty 'misc' "<p> missed penalty", sent off 'redc', injured
  // 'injc', penalty scored in a shoot-out 'penc' "<p> scored", missed 'misc'
  // "<p> missed"; anything else (a goal) just the name in 'incc'. A penalty
  // goal's minute reads "pen <n>".
  const INCIDENT_KIND = {
    own_goal: ['ownc', '<%string#1 player name> own goal'],
    missed_penalty: ['misc', '<%string#1 player name> missed penalty'],
    red: ['redc', '<%string#1 player name> sent off'],
    injury: ['injc', '<%string#1 player name> injured'],
  };
  function incidentRows(ctx, list) {
    const out = [], byKey = new Map();
    for (const i of list) {
      const kind = INCIDENT_KIND[i.type] || ['incc', null];
      const name = i.type === 'substitution' && i.player2 ? i.player + ' / ' + i.player2 : (i.player || '');
      // a penalty goal joins the player's other goals (its minute reads "pen n")
      const key = kind[0] + '\u0000' + (kind[1] || (i.type === 'penalty' ? 'goal' : i.type)) + '\u0000' + name;
      const min = i.type === 'penalty' ? ctx.t('pen <%number#1>', { n1: i.minute }).trim() : String(i.minute);
      if (byKey.has(key)) { byKey.get(key).minutes.push(min); continue; }
      const row = { colour: kind[0], text: kind[1] ? ctx.t(kind[1], { s1: name }) : name, minutes: [min] };
      byKey.set(key, row); out.push(row);
    }
    return out;
  }
  function overview(ctx, b) {
    const t = ctx.t, fx = ctx.state.fixture || {};
    // Fixture box 106 high with 23 px rows centred in its client area:
    // measured on the 4.1.5 recording (video 02, 0:08); not read from code.
    const fxRows = 3, rowh = 23;
    const fixtureH = 2 * FRAME_INSET + TITLE_PX + 2 + CONTENT_BOTTOM + fxRows * rowh + 5;
    const r = fullRect(b);
    const fixRect = { x: 0, y: r.y + r.h - fixtureH, w: r.w, h: fixtureH };
    const incRect = { x: 0, y: r.y, w: r.w, h: r.h - fixtureH - 4 };
    const inc = titledBox(ctx.doc, ctx.root, incRect, t('Match Incidents'));
    const cols = resolveColumns('-1, 10, -1', inc.client.w);
    const st = ctx.state;
    const lab = ctx.colours;
    // Rows sit 5 px inside the list on the left, top and right (measured on
    // video 02 0:08: first name ink at x 116, y 152; the minutes at 480).
    const ROW_INSET = 5;
    [0, 2].forEach((c, side) => {
      const rows = incidentRows(ctx, st.incidents.filter(i => i.team === side)).map(r => {
        const col = lab[r.colour] || [255, 255, 255];
        return [{ text: r.text, colour: col }, { text: r.minutes.join(', '), colour: col }];
      });
      table(ctx.doc, inc.box.lastChild, { x: cols[c].x + ROW_INSET, y: ROW_INSET, w: cols[c].w - 2 * ROW_INSET, h: inc.client.h - 24 - ROW_INSET },
        { layo: '-1, 70', rowh: 20, rows, fontSize: 13, label: ctx.teams[side].name }, ctx.skin);
    });
    if (st.half >= 2 && st.halfTimeScore) {
      const hl = at(el(ctx.doc, 'div', 'cm-hfts', inc.box.lastChild), { x: 0, y: inc.client.h - 24, w: inc.client.w, h: 24 });
      hl.textContent = t('Score at half time: <%number#1>-<%number#2>', { n1: st.halfTimeScore[0], n2: st.halfTimeScore[1] });
      hl.style.color = 'rgb(136,136,187)';
    }
    const fix = titledBox(ctx.doc, ctx.root, fixRect, t('Fixture'), { collapsable: true });
    const val = v => ({ text: v == null || v === '' ? '-' : String(v), colour: ctx.selc });
    const white = s => ({ text: t(s), colour: [255, 255, 255] });
    table(ctx.doc, fix.box.lastChild, { x: 0, y: 0, w: fix.client.w, h: fix.client.h }, {
      layo: '120, -1, 30, 120, -1', rowh, rwsp: 0, fontSize: 13, vcentre: true, label: t('Fixture'), rows: [
        [white('Competition'), val(fx.competition), {}, white('Date'), val(fx.date)],
        [white('Referee'), val(fx.referee || t('Unknown<COMMENT referee>')), {}, white('Weather'), val(fx.weather)],
        [white('Venue'), val(fx.venue || t('Unknown Stadium')), {}, white('Attendance'), val(fx.attendance)],
      ] }, ctx.skin);
  }

  // MATCH_ACTION_ZONES_PANEL / PITCH_ACTION_ZONES (builder 005910c0, setter
  // 005916b0). The panel is a real 2D pitch widget (009d8200: grass and
  // markings, no players) with a row laid over it, arrange horizontal
  // "-1, 1, -1, 1, -1": the three thirds and, between them, two LINE widgets
  // in 0xff8888bb, line width 1, dashed. Each third stacks a LABEL ("50%" at
  // first, spec 0x104, colour 0xff8888bb, centred) and a POSSESSION_BAR 30
  // high with maxv 100. The setter writes 'dfb%' / 'mdb%' / 'atb%' as the
  // label text "<n>%" and 'dfp%' / 'mdp%' / 'atp%' as the bar value; 'hcol'
  // and 'acol' colour all three bars. Read here as: label = share of play in
  // that third, bar = home share of it (home colour from the left).
  // Confidence: structure H (code), meaning of the two numbers M, pixel
  // placement inside the third L (not on any reference).
  const AZ_LINE = [136, 136, 187];
  function actionZones(ctx, b) {
    const t = ctx.t, st = ctx.state;
    const period = st.half >= 2 ? t('Second Half') : t('First Half');
    const title = t('<%string#1 - Match period, e.g.First Half> Action Zones', { s1: period });
    const { box, client } = titledBox(ctx.doc, ctx.root, fullRect(b), title);
    const area = at(el(ctx.doc, 'div', 'cm-az-pitch', box.lastChild), { x: 0, y: 0, w: client.w, h: client.h });
    let field = { x: 0, y: 0, w: client.w, h: client.h };
    if (ctx.mountPitch) {
      const c = at(el(ctx.doc, 'canvas', 'cm-az-canvas', area), { x: 0, y: 0, w: client.w, h: client.h });
      const r = ctx.mountPitch(c, client.w, client.h);
      if (r) field = r;       // the touchline rectangle, in canvas pixels
    } else area.classList.add('plain');
    const z = st.zones || { play: [33, 34, 33], home: [50, 50, 50] };
    const play = Array.isArray(z) ? [0, 1, 2].map(i => Math.round((z[0][i] + z[1][2 - i]) / 2)) : z.play;
    const home = Array.isArray(z) ? [0, 1, 2].map(i => { const a = z[0][i], c = z[1][2 - i]; return a + c ? Math.round(a * 100 / (a + c)) : 50; }) : z.home;
    const cols = resolveColumns('-1, 1, -1, 1, -1', field.w);
    const names = ['def', 'mid', 'att'];
    const hc = 'rgb(' + ctx.teams[0].bg.join(',') + ')', ac = 'rgb(' + ctx.teams[1].bg.join(',') + ')';
    cols.forEach((c, i) => {
      if (i % 2) {
        const line = at(el(ctx.doc, 'div', 'cm-az-line', area), { x: field.x + c.x, y: field.y, w: 1, h: field.h });
        line.style.borderLeftColor = 'rgb(' + AZ_LINE.join(',') + ')';
        line.setAttribute('aria-hidden', 'true');
        return;
      }
      const k = i >> 1;
      const third = at(el(ctx.doc, 'div', 'cm-az-third', area), { x: field.x + c.x, y: field.y, w: c.w, h: field.h });
      third.dataset.zone = names[k];
      const lab = el(ctx.doc, 'div', 'cm-az-val', third, play[k] + '%');
      lab.style.color = 'rgb(' + AZ_LINE.join(',') + ')';
      const bar = el(ctx.doc, 'div', 'cm-az-bar', third);
      if (ctx.skin && ctx.skin.slice3) ctx.skin.slice3(bar, 'possession/well');
      const h = el(ctx.doc, 'div', 'cm-poss-home', bar), a = el(ctx.doc, 'div', 'cm-poss-away', bar);
      h.style.background = hc; a.style.background = ac;
      h.style.width = 'calc(' + home[k] + '% - 3px)'; a.style.left = home[k] + '%'; a.style.right = '3px';
      bar.setAttribute('role', 'meter');
      bar.setAttribute('aria-valuenow', home[k]);
      bar.setAttribute('aria-label', names[k] + ' ' + home[k] + '%');
    });
  }

  // MATCH_LATEST_SCORES_PANEL: title "<comp> Latest", table "110, -1, 100,
  // -1, 100" (strings next to 005a7c00), score "<n> : <n>".
  function latestScores(ctx, b) {
    const t = ctx.t, st = ctx.state;
    const comp = (st.fixture && st.fixture.competitionShort) || '';
    const { box, client } = titledBox(ctx.doc, ctx.root, fullRect(b), (comp ? comp + ' ' : '') + t('Latest Scores'));
    table(ctx.doc, box.lastChild, { x: 0, y: 0, w: client.w, h: client.h }, {
      layo: '110, -1, 100, -1, 100', rowh: 20, stripes: true, fontSize: 13,
      rows: st.latest.map(g => [{ text: g.minute + "'", align: 'centre' }, { text: g.home, align: 'right' },
        { text: g.score[0] + ' : ' + g.score[1], align: 'centre', colour: ctx.selc }, { text: g.away }, {}]),
    }, ctx.skin);
  }

  // MATCH_LEAGUE_TABLE_PANEL (vf5 006f84e0): not decoded beyond its class;
  // drawn as a standard table in the same widgets. Own team in 'selc'.
  function leagueTable(ctx, b) {
    const t = ctx.t, st = ctx.state;
    const { box, client } = titledBox(ctx.doc, ctx.root, fullRect(b), t('League Table'));
    const head = ['Pos', 'Team', 'Played', 'Won', 'Drawn', 'Lost', 'For', 'Against', 'Points'].map(k => ({ text: t(k) }));
    table(ctx.doc, box.lastChild, { x: 0, y: 0, w: client.w, h: client.h }, {
      layo: '40, -1, 50, 50, 50, 50, 50, 50, 60', header: head, rowh: 20, stripes: true, fontSize: 13,
      align: ['centre', 'left', 'centre', 'centre', 'centre', 'centre', 'centre', 'centre', 'centre'],
      rows: st.table.map((r, i) => {
        const own = ctx.teams.some(tm => tm.name === r.team) ? ctx.selc : null;
        return [i + 1, r.team, r.p, r.w, r.d, r.l, r.gf, r.ga, r.pts].map(v => ({ text: String(v), colour: own }));
      }),
    }, ctx.skin);
  }

  // MATCH_REPORT_PANEL (005a9b40, 005aa8f0): 'Match Report', table
  // "100, -1": "<n> min" and the REPORT text of each event; before the end
  // "Waiting for match report...".
  function report(ctx, b) {
    const t = ctx.t, st = ctx.state;
    const { box, client } = titledBox(ctx.doc, ctx.root, fullRect(b), t('Match Report'));
    if (!st.finished) {
      el(ctx.doc, 'div', 'cm-note', box.lastChild, t('Waiting for match report...'));
      return;
    }
    const rows = st.report.map(ev => {
      const f = ctx.formatReport(ev);
      return f ? [{ text: t('<%number#1> min', { n1: Math.floor(ev.time / 60) }), align: 'centre' }, { text: f }] : null;
    }).filter(Boolean);
    const wrap = el(ctx.doc, 'div', 'cm-scroll', box.lastChild);
    at(wrap, { x: 0, y: 0, w: client.w, h: client.h });
    table(ctx.doc, wrap, { x: 0, y: 0, w: client.w - 14, h: rows.length * 20 }, { layo: '100, -1', rowh: 20, stripes: true, rows, fontSize: 13 }, ctx.skin);
  }

  const BUILDERS = {
    mtst: matchStats, bmts: playerRatings, bmin: overview, mazp: actionZones, mlsp: latestScores,
    mltp: leagueTable, mtrp: report, hfms: (c, b) => teamStats(c, b, 0), afms: (c, b) => teamStats(c, b, 1),
  };

  const api = { STAT_ROWS, statValue, statsRows, resolveColumns, teamColumns, playerStat, incidentRows, STAT_COLUMNS, BUILDERS, titledBox, table, TITLE_PX };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPanels = api;
})(this);
