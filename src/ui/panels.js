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
  // n shares of what is left. Column resolution as in 009a7ca0:
  //   avail = width - left inset - right inset
  //   free  = avail - fixed widths - (n - 1) * gap        (gap = 'cosp')
  //   share column i: trunc(n_i * free / total shares)
  // then the pixels the truncation lost are handed out one per share
  // column, left to right, in whole passes (every share column of the pass
  // gets one, so a row can end up to (share columns - 1) px wider than
  // avail). With no share column the passes go to every column. Columns
  // start at the left inset and are 'gap' apart (cell placement 009a9b60).
  // o: { gap, left, right }; the TABLE ctor 009a9280 sets cosp 1, and the
  // insets are 0 unless the table has a heading row (see table()).
  function resolveColumns(layo, width, o) {
    const ws = String(layo).split(',').map(s => Number(s.trim())).filter(n => !Number.isNaN(n));
    const gap = (o && o.gap) || 0, left = (o && o.left) || 0, right = (o && o.right) || 0;
    const n = ws.length;
    const avail = width - left - right;
    const fixed = ws.filter(w => w > 0).reduce((a, b) => a + b, 0);
    const shares = ws.filter(w => w < 0).reduce((a, b) => a - b, 0);
    const free = avail - fixed - gap * Math.max(0, n - 1);
    const out = ws.map(w => (w < 0 ? Math.trunc(-w * free / shares) : w));
    let left_over = avail - gap * Math.max(0, n - 1) - out.reduce((a, b) => a + b, 0);
    let stuck = false;
    while (left_over > 0 && n) {
      const before = left_over;
      ws.forEach((w, i) => { if (w < 0 || (stuck && !shares)) { out[i]++; left_over--; } });
      if (left_over === before) { if (stuck) break; stuck = true; }
    }
    let x = left;
    return out.map(w => { const c = { x, w }; x += w + gap; return c; });
  }
  // ARRANGE_HORIZONTAL with a 'layo' (009b6650, sizes 009eff10): children
  // 'gap' apart from 'offs' in; a share child gets trunc(n * free /
  // shares) of free = width - 2 offs - gaps - fixed, and the remainders are
  // summed and turned into an extra pixel only when the sum passes 99 (the
  // code assumes shares add up to 100), so with small share counts the
  // spare pixels stay unused at the end.
  function arrangeColumns(layo, width, gap, offs) {
    const ws = String(layo).split(',').map(s => Number(s.trim())).filter(n => !Number.isNaN(n));
    gap = gap || 0; offs = offs || 0;
    const fixed = ws.filter(w => w > 0).reduce((a, b) => a + b, 0);
    const shares = ws.filter(w => w < 0).reduce((a, b) => a - b, 0);
    const free = width - 2 * offs - gap * Math.max(0, ws.length - 1) - fixed;
    let rem = 0, x = offs;
    return ws.map(w => {
      let v = w;
      if (w < 0) {
        v = free > 0 && shares ? Math.trunc(-w * free / shares) : 0;
        if (free > 0 && shares) { rem += (-w * free) % shares; if (rem > 99) { rem -= 100; v++; } }
      }
      const c = { x, w: v };
      x += v + gap;
      return c;
    });
  }
  // Heading cells tile the whole row (009a9b60 with its heading flag): the
  // first takes the left inset and half a gap, the inner ones one gap, the
  // last the rest of the gap and the right inset.
  function headingCells(cols, width, gap) {
    const h = gap >> 1;
    return cols.map((c, i) => {
      const x0 = i === 0 ? 0 : c.x - (gap - h);
      const x1 = i === cols.length - 1 ? width : c.x + c.w + h;
      return { x: x0, w: x1 - x0 };
    });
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
    // Client rects include the screen's scale (match-screen.js build): divide
    // by the box's own rendered / layout width to get layout pixels.
    const k = box.getBoundingClientRect && rect.w > 0 ? (box.getBoundingClientRect().width / rect.w) || 1 : 1;
    const tw = Math.ceil(t.getBoundingClientRect ? t.getBoundingClientRect().width / k - 1e-6 : title.length * fh);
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
  // Column spacing 'cosp' is 1 (ctor 009a9280). A table with a heading row
  // gets its insets from the heading skin (009ab8f0, first heading cell):
  // 'fcin' = left image border of table/heading/first, 'lcin' = right image
  // border of table/heading/last (COLUMN_HEADING 009cb3f0; ter: 6 and 6).
  // Without a heading row both are 0.
  const HEAD_INSET = { left: 6, right: 6 };
  function table(doc, parent, rect, spec, skin) {
    const gap = spec.cosp == null ? 1 : spec.cosp;
    const ins = spec.header ? HEAD_INSET : { left: 0, right: 0 };
    const cols = resolveColumns(spec.layo, rect.w, { gap, left: ins.left, right: ins.right });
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
    const heads = spec.header ? headingCells(cols, rect.w, gap) : null;
    // A cell may span columns ('clsp'); the columns it covers are null.
    const spanBox = (list, i, c) => {
      const last = list[Math.min(list.length - 1, i + ((c && c.span) || 1) - 1)];
      return { x: list[i].x, w: last.x + last.w - list[i].x };
    };
    const put = (rowEl, c, i, y, hh, isHead) => {
      if (!cols[i] || c === null) return;
      const box = spanBox(isHead ? heads : cols, i, c);
      const cell = at(el(doc, 'div', 'cm-cell' + (isHead ? ' head' : '') + (c && c.cls ? ' ' + c.cls : ''), rowEl),
        { x: box.x, y: 0, w: box.w, h: hh });
      cell.setAttribute('role', isHead ? 'columnheader' : 'cell');
      const a = align(c, i);
      cell.style.justifyContent = a === 'centre' ? 'center' : a === 'right' ? 'flex-end' : 'flex-start';
      if (spec.fontSize) cell.style.fontSize = spec.fontSize + 'px';
      if (c && c.fontSize) cell.style.fontSize = c.fontSize + 'px';
      if (spec.cellPad != null && !isHead) cell.style.padding = '0 ' + spec.cellPad + 'px';
      if (c && c.icon) {
        const img = el(doc, 'img', 'cm-icon', cell);
        img.src = c.icon; img.alt = c.alt || '';
      }
      if (c && c.text != null) el(doc, 'span', null, cell, c.text);
      if (c && c.colour) cell.style.color = 'rgb(' + c.colour.join(',') + ')';
      if (c && c.hint) cell.title = c.hint;
      if (c && c.lineRight) cell.style.boxShadow = 'inset -1px 0 0 rgb(' + c.lineRight.join(',') + ')';
    };
    if (spec.header) {
      const hr = at(el(doc, 'div', 'cm-row head', tb), { x: 0, y: 0, w: rect.w, h: barH });
      hr.setAttribute('role', 'row');
      spec.header.forEach((c, i) => {
        if (!cols[i] || c === null) return;
        const end = i + ((c && c.span) || 1) - 1;
        const pos = i === 0 ? 'first' : end >= cols.length - 1 ? 'last' : 'normal';
        const hb = spanBox(heads, i, c);
        const bg = at(el(doc, 'div', 'cm-head-bg', hr), { x: hb.x, y: 0, w: hb.w, h: barH });
        if (skin) skin.slice3(bg, 'table/heading/' + pos);
        put(hr, Object.assign({ align: 'centre' }, c), i, 0, barH, true);
      });
    }
    rows.forEach((r, j) => {
      const re = at(el(doc, 'div', 'cm-row', tb), { x: 0, y: headH + j * pitch, w: rect.w, h: rowh });
      re.setAttribute('role', 'row');
      if (spec.stripes && j % 2 === 0) re.classList.add('stripe');
      if (r.separator) re.classList.add('sep');
      if (r.tint) re.style.background = r.tint;
      if (r.lineTop) re.style.boxShadow = 'inset 0 1px 0 rgb(' + r.lineTop.join(',') + ')';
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
    // Columns 1 px apart inside the heading insets (6 / 6, see table()); on
    // video 04 (4.1.1) the Name text starts at 160 = client 107 + 6 + 30 +
    // 1 + 15 + 1, the cell's own left edge, so no extra text padding.
    return table(ctx.doc, parent, rect, { layo: cols.layo, header, headerHeight: 20, rowh: 20, stripes: true,
      rows: rows.concat(subs), fontSize: 13, label: team.name }, ctx.skin);
  }

  function playerRatings(ctx, b) {
    const { box, client } = titledBox(ctx.doc, ctx.root, fullRect(b), ctx.t('Player Ratings'));
    // Two half panels side by side: ARRANGE_HORIZONTAL built in code
    // (005b3200 -> 009b6e80) with algn left, gap 0, offs 0 and layo "-1, -1",
    // so each half is trunc(w / 2) wide and they touch.
    const hw = Math.trunc(client.w / 2);
    [0, 1].forEach(side => teamTable(ctx, box.lastChild, { x: side ? hw : 0, y: 0, w: hw, h: client.h }, side, false));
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
    shootout_scored: ['penc', '<%string#1 player name> scored'],
    shootout_missed: ['misc', '<%string#1 player name> missed'],
  };
  // Which incidents are listed and in what order (filler 005a5a60, read
  // from the disassembly). Records are kind bytes below 9: goal 1, penalty
  // goal 3 (the "goal" kinds, 008c1b70), own goal 2, missed penalty 4, sent
  // off 5, injured 6, shoot-out scored 7 / missed 8 (the adder 008c2520's
  // callers). Bookings are kind 14 (0090f7e0) and never appear; there is no
  // kind below 9 for substitutions. A list holds either the shoot-out kinds
  // 7 / 8 or everything else (008c1b90 against the list's flag at +0x5c).
  // Two passes over the records in match order:
  //   1. goals and own goals, one row per player (players already given a
  //      row are skipped; goals and own goals are counted separately). The
  //      row's minutes are every record of the same group, player and team,
  //      joined by ', '; a penalty goal reads "pen <n>" (005a4710).
  //   2. every other listed record, one row each with its own minute; a
  //      missed penalty (kind 4) is dropped when the row added just before
  //      in this pass is a missed penalty by the same player at the same
  //      match time (+8, the step).
  // An own goal is listed under the other team (the side test is reversed
  // for kind 2).
  const KIND_NO = { goal: 1, own_goal: 2, penalty: 3, missed_penalty: 4, red: 5, injury: 6, shootout_scored: 7, shootout_missed: 8 };
  const isGoal = k => k === 1 || k === 3;
  const isShootout = k => k === 7 || k === 8;
  function incidentSide(i) { return i.type === 'own_goal' ? 1 - i.team : i.team; }
  function incidentRows(ctx, list, opts) {
    const shootout = !!(opts && opts.shootout);
    const recs = list.map(i => ({ i, k: KIND_NO[i.type] })).filter(r => r.k != null && isShootout(r.k) === shootout);
    const rowOf = (r, minutes) => {
      const kind = INCIDENT_KIND[r.i.type] || ['incc', null];
      const name = r.i.player || '';
      return { colour: kind[0], text: kind[1] ? ctx.t(kind[1], { s1: name }) : name, minutes };
    };
    const minuteText = r => (r.k === 3 ? ctx.t('pen <%number#1>', { n1: r.i.minute }).trim() : String(r.i.minute));
    const out = [];
    const seen = [new Set(), new Set()];
    for (const r of recs) {
      if (!isGoal(r.k) && r.k !== 2) continue;
      const g = isGoal(r.k) ? 0 : 1, who = r.i.player || '';
      if (seen[g].has(who)) continue;
      seen[g].add(who);
      const same = recs.filter(o => (g === 0 ? isGoal(o.k) : o.k === 2) && (o.i.player || '') === who && o.i.team === r.i.team);
      out.push(rowOf(r, same.map(minuteText)));
    }
    let prev = null;
    for (const r of recs) {
      if (isGoal(r.k) || r.k === 2) continue;
      if (prev && prev.k === 4 && r.k === 4 && prev.i.player === r.i.player &&
          (prev.i.step != null ? prev.i.step === r.i.step : prev.i.minute === r.i.minute)) continue;
      out.push(rowOf(r, [String(r.i.minute)]));
      prev = r;
    }
    return out;
  }
  // Fixture box values (005a4ff0). Date: SI_DATE "-long" (SI_SHORT_DATE
  // 00976400, default branch): "<day name> <nth day> <month> <year>" through
  // the language file, the day of the year from 0; the Chinese ordinal is the
  // bare number (its .ltf writes "第 <%number#1-nth> 名"). Weather
  // (006ded50): wind 1..4 Breezy / Gusty / Strong Wind / Gale; rain 0..9 Dry,
  // Wet, Drizzle, Shower, (4 invalid), Downpour, Sleet, Hail, Light Snow,
  // Heavy Snow ("Dry" not said when it is windy); then the temperature and
  // the degree-C sign (the metric option, +0x16a = 0): "wind, rain t", "wind t" or
  // "rain t". Venue: "<%stadium#1>, <%city#1>" when the stadium has a city,
  // "Unknown Stadium" when the fixture has none.
  const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
    'October', 'November', 'December'];
  const WIND_WORDS = [null, 'Breezy', 'Gusty', 'Strong Wind', 'Gale'];
  const RAIN_WORDS = ['Dry', 'Wet', 'Drizzle', 'Shower', 'Invalid Precipitation', 'Downpour', 'Sleet', 'Hail',
    'Light Snow', 'Heavy Snow'];
  const LONG_DATE = '<%string#1 day of month> <%number#1-nth day of month> <%string#2 month> <%number#2 year>';
  function longDate(t, d) {
    if (!d || !(d.year > 0) || d.day == null || d.day < 0) return '';
    const dt = new Date(Date.UTC(d.year, 0, 1 + d.day));
    return t(LONG_DATE, { s1: t(DAY_NAMES[dt.getUTCDay()]), n1: dt.getUTCDate(), s2: t(MONTH_NAMES[dt.getUTCMonth()]), n2: d.year });
  }
  function weatherText(t, w) {
    if (!w) return '';
    const temp = w.temperature + t('\u00b0C');
    const wind = w.wind ? t(WIND_WORDS[w.wind] || 'Invalid Wind') : '';
    const rain = w.rain === 0 && wind ? '' : t(RAIN_WORDS[w.rain] || 'Invalid Precipitation');
    if (wind) return rain ? wind + ', ' + rain + ' ' + temp : wind + ' ' + temp;
    return rain + ' ' + temp;
  }
  function fixtureValues(t, fx) {
    let venue = fx.venue || '';
    if (fx.hasStadium === false || (fx.hasStadium == null && !venue)) venue = t('Unknown Stadium');
    else if (venue && fx.city) venue = t('<%stadium#1>, <%city#1>', { stadium: venue, city: fx.city });
    return {
      competition: fx.competition || '',
      date: fx.siDate && fx.weatherRaw ? longDate(t, fx.siDate) : fx.date || '',
      referee: fx.referee || t('Unknown<COMMENT referee>'),
      weather: fx.weatherRaw ? weatherText(t, fx.weatherRaw) : fx.weather || '',
      venue, attendance: fx.attendance,
    };
  }
  const rgbOf = c => 'rgb(' + c.join(',') + ')';
  // The 'hfts' label's text (005a4ff0), or null before half time.
  function halfTimeText(t, st) {
    if (!st.halfTimeScore) return null;   // +0x6d stays set once half time came (extra time has 0x40 again)
    const hs = st.halfTimeScore, et = st.etScore, pens = st.pens;
    let s = !et && !pens ? t('Score at half time: <%number#1>-<%number#2>', { n1: hs[0], n2: hs[1] })
      : t('HT <%number#1>-<%number#2>', { n1: hs[0], n2: hs[1] });
    if (et) s += ' ' + t('/ FT <%number#1>-<%number#2> ET <%number#3>-<%number#4>', { n1: (st.score90 || st.score)[0], n2: (st.score90 || st.score)[1], n3: et[0], n4: et[1] });
    if (pens) s += ' ' + t('Pens <%number#1>-<%number#2>', { n1: pens[0], n2: pens[1] });
    return s;
  }
  function overview(ctx, b) {
    const t = ctx.t, fx = fixtureValues(ctx.t, ctx.state.fixture || {});
    // Fixture box 106 high with 23 px rows centred in its client area:
    // measured on the 4.1.5 recording (video 02, 0:08); not read from code.
    const fxRows = 3, rowh = 23;
    const fixtureH = 2 * FRAME_INSET + TITLE_PX + 2 + CONTENT_BOTTOM + fxRows * rowh + 5;
    const r = fullRect(b);
    const fixRect = { x: 0, y: r.y + r.h - fixtureH, w: r.w, h: fixtureH };
    const incRect = { x: 0, y: r.y, w: r.w, h: r.h - fixtureH - 4 };
    const inc = titledBox(ctx.doc, ctx.root, incRect, t('Match Incidents'));
    // home list, 10 px, away list: ARRANGE_HORIZONTAL gap 0, offs 0 (005a30eb)
    const cols = arrangeColumns('-1, 10, -1', inc.client.w, 0, 0);
    const st = ctx.state;
    const lab = ctx.colours;
    // Rows sit 5 px inside the list on the left, top and right (measured on
    // video 02 0:08: first name ink at x 116, y 152; the minutes at 480).
    // One row every 20 px (REF1 240: three rows 19.85 px apart at 1024).
    const ROW_INSET = 5, ROW_H = 20, CELL_PAD = 3;
    const listRows = (side, shootout) => incidentRows(ctx, st.incidents.filter(i => incidentSide(i) === side), { shootout }).map(r => {
      const col = lab[r.colour] || [255, 255, 255];
      return [{ text: r.text, colour: col }, { text: r.minutes.join(', '), colour: col }];
    });
    const putList = (x, w, y, rows, side) => table(ctx.doc, inc.box.lastChild, { x: x + ROW_INSET, y: y + ROW_INSET, w: w - 2 * ROW_INSET, h: Math.max(0, inc.client.h - y - ROW_INSET) },
      { layo: '-1, 70', rowh: ROW_H, rwsp: 0, rows, fontSize: 13, cellPad: CELL_PAD, label: ctx.teams[side].name }, ctx.skin);
    const lists = [0, 1].map(side => listRows(side, false));
    [0, 2].forEach((c, side) => putList(cols[c].x, cols[c].w, 0, lists[side], side));
    // The half-time score label 'hfts' (built at 005a2d00: 24 high, colour
    // 0x00d45588, which the skin loader 009be720 fills from the skin's
    // 'selc', yellow in ter; text set by 005a4ff0 once MATCH_STATS +0x6d is
    // set, i.e. from half time). It follows the longer list: on REF1 070 and
    // 240 its text centre is 32 px below the last row's (1024 scale), and
    // it starts where the names start. Text (005a4ff0): "Score at half time:
    // h-a" (+0x6d / +0x73); once extra time has started (+0x6e) or there is
    // a shoot-out (+0x6f) "HT h-a", then " / FT <+0x6c>-<+0x72> ET
    // <+0x6e>-<+0x74>" when +0x6e is set (+0x6c: the score at 90, +0x6e:
    // the score with extra time), then " Pens <+0x6f>-<+0x75>".
    const ht = halfTimeText(t, st);
    let below = ROW_INSET + Math.max(lists[0].length, lists[1].length) * ROW_H + 10;
    if (ht) {
      const hl = at(el(ctx.doc, 'div', 'cm-hfts', inc.box.lastChild), { x: cols[0].x + ROW_INSET + CELL_PAD, y: below, w: inc.client.w - cols[0].x - ROW_INSET - CELL_PAD, h: 24 });
      hl.textContent = ht;
      hl.style.color = rgbOf(ctx.selc || [255, 255, 51]);
      below += 24;
    }
    // Shoot-out (005a4ff0 'penl', shown when +0x6f is set): the label
    // "Penalty Shoot-out" and two lists "-1, -1" of the shoot-out kinds 7 /
    // 8 (005a5a60's second kind of list). Placement under the half-time
    // label is ours (no reference has a shoot-out; L).
    if (st.pens) {
      const pl = at(el(ctx.doc, 'div', 'cm-penl', inc.box.lastChild), { x: cols[0].x + ROW_INSET + CELL_PAD, y: below, w: inc.client.w - cols[0].x - ROW_INSET - CELL_PAD, h: 24 });
      pl.textContent = t('Penalty Shoot-out');
      pl.style.color = rgbOf(ctx.selc || [255, 255, 51]);
      below += 24;
      const half = Math.trunc(inc.client.w / 2);
      [0, 1].forEach(side => putList(side ? half : 0, side ? inc.client.w - half : half, below, listRows(side, true), side));
    }
    const fix = titledBox(ctx.doc, ctx.root, fixRect, t('Fixture'), { collapsable: true });
    const val = v => ({ text: v == null || v === '' ? '-' : String(v), colour: ctx.selc });
    const white = s => ({ text: t(s), colour: [255, 255, 255] });
    // The table sits 4 px in from both sides (STICK_TO_SIDES horizontal,
    // inset 4, built at 005a3890); cells 1 px apart. On video 02 this puts
    // the four text columns at 112 / 233 / 573 / 694 as recorded.
    table(ctx.doc, fix.box.lastChild, { x: 4, y: 0, w: fix.client.w - 8, h: fix.client.h }, {
      layo: '120, -1, 30, 120, -1', rowh, rwsp: 0, fontSize: 13, vcentre: true, label: t('Fixture'), rows: [
        [white('Competition'), val(fx.competition), {}, white('Date'), val(fx.date)],
        [white('Referee'), val(fx.referee), {}, white('Weather'), val(fx.weather)],
        [white('Venue'), val(fx.venue), {}, white('Attendance'), val(fx.attendance)],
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
    if (ctx.mountPitch) {
      const c = at(el(ctx.doc, 'canvas', 'cm-az-canvas', area), { x: 0, y: 0, w: client.w, h: client.h });
      ctx.mountPitch(c, client.w, client.h);
    } else area.classList.add('plain');
    // The row is a child CONTAINER created with the pitch widget's own size
    // (009a4340 -> 009a3b00 copies the parent's width and height), and
    // PITCH / PITCH_WITH_PLAYERS keep the default client rect, so the
    // thirds split the whole widget, not the touchline rectangle. Its
    // children stick to the top and bottom with inset 4 (STICK_TO_SIDES
    // 0xc, laye, inset 4, built at 00591213). H for the code path, the
    // panel itself is on no recording.
    const field = { x: 0, y: 4, w: client.w, h: Math.max(0, client.h - 8) };
    const z = st.zones || { play: [33, 34, 33], home: [50, 50, 50] };
    const play = Array.isArray(z) ? [0, 1, 2].map(i => Math.round((z[0][i] + z[1][2 - i]) / 2)) : z.play;
    const home = Array.isArray(z) ? [0, 1, 2].map(i => { const a = z[0][i], c = z[1][2 - i]; return a + c ? Math.round(a * 100 / (a + c)) : 50; }) : z.home;
    // ARRANGE_HORIZONTAL left, gap 4, offs 4 (00591176)
    const cols = arrangeColumns('-1, 1, -1, 1, -1', field.w, 4, 4);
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
      // fills 3 px inside the well, as in the POSSESSION_BAR paint (009d4a60)
      const fill = el(ctx.doc, 'div', 'cm-poss-fill', bar);
      Object.assign(fill.style, { left: '3px', right: '3px', top: '3px', bottom: '3px' });
      const a = el(ctx.doc, 'div', 'cm-poss-away', fill), h = el(ctx.doc, 'div', 'cm-poss-home', fill);
      h.style.background = hc; a.style.background = ac;
      h.style.left = '0'; h.style.width = home[k] + '%'; a.style.right = '0'; a.style.width = (100 - home[k]) + '%';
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

  // MATCH_LEAGUE_TABLE_PANEL. The panel (006f84e0) refreshes through
  // 006f8080 when a score changes or every 2400 steps, which posts request
  // 0xd (00596790); the reply 0x1d (006f94e0 -> 006f90d0) applies the live
  // scores to each league stage and builds one LEAGUE_STAGE_PANEL per stage
  // (006f6770) in a titled box named after the stage (fixture name, long).
  // LEAGUE_STAGE_PANEL, from panels/league stage.xml (read at build) and
  // the builder:
  //   columns 'nlay' (normal; 'xlay' with home/away splits): Pos, Inf, Team
  //     (its heading "Team" spans the team and nation columns; rows span
  //     them too unless nations are shown), then the stat columns of list
  //     00d1ef04: Pld Won Drn Lst For Ag G.D. Pts (labels and hints 007e1250);
  //   Pos "<%number#1-nth>"; Inf an up / down arrow (league table/up, /down)
  //     when the position differs from the one before; G.D. above 0 gets '+';
  //   'cold': team column 'title, large'; a grey line on the right of
  //     columns 4, 7, 9 (12, 14 extended);
  //   row tints from the stage's counts: 'prom' for the top n, 'tppo' after
  //     them, 'rleg' for the bottom n, 'btpo' above those (bcol at btrn).
  // From the builder (LEAGUE_STAGE_PANEL 006f6770):
  //   the team column's font spec is set to 0x104 = text | large (font spec
  //     names 00c4e090: title 1, control 2, text 4, menu 8, hint 0x10,
  //     large 0x100, small 0x200) after the cold list is applied, i.e. the
  //     skin's large text size, txsl 12 pt = 16 px; other cells keep the
  //     table's normal text size (13 px). H for the spec, M for the size.
  //   'asrw' (TABLE props: auto-size rows, rowh reset to 4) makes each row
  //     as tall as its cells; with a 16 px cell that is taken as 16 + 2 =
  //     18 (the TABLE default of font height + 2). L: no recording shows
  //     this panel.
  //   stage byte +0xf, when not negative, is a row index: that row gets a
  //     line (imod 2) in colour 00d45510 = (200, 200, 200) with picture
  //     alignment 0x10 = top (alignment names 00c4e040), i.e. a 1 px
  //     divider along the top of the row (line painter 009f0b00). H.
  //   Team cells are TEAM_BUTTONs; the human manager's team is drawn in the
  //     skin's 'selc' (ter.xml: "used for highlighting your team/players"),
  //     taken from the skin comment, not from the button's paint (M).
  // Arrow placement is not read from code (L).
  const LEAGUE_ROWH = 18, LEAGUE_TEAM_PX = 16, LEAGUE_DIVIDER = [200, 200, 200];
  const LEAGUE_STATS = [
    ['Pld<(games played)>', 'Games Played', r => r.p], ['Won<(games won)>', 'Games Won', r => r.w],
    ['Drn<games drawn>', 'Games Drawn', r => r.d], ['Lst<(games lost)>', 'Games Lost', r => r.l],
    ['For<(goals for)>', 'Goals For', r => r.gf], ['Ag<(goals against)>', 'Goals Against', r => r.ga],
    ['G.D.<(goals difference)>', 'Goal Difference', r => r.gf - r.ga], ['Pts<(points)>', 'Points', r => r.pts],
  ];
  const LEAGUE_DEFAULT = { nlay: '50, 20, -1, 50, 50, 50, 50, 50, 50, 50, 50, 50', cold: [] };
  // Row tint per position: zones { promoted, playoff, relegationPlayoff, relegated }.
  function leagueZone(i, n, z) {
    if (!z) return null;
    const pr = z.promoted || 0, po = z.playoff || 0, rl = z.relegated || 0, rp = z.relegationPlayoff || 0;
    if (i < pr) return 'prom';
    if (i < pr + po) return 'tppo';
    if (i >= n - rl) return 'rleg';
    if (i >= n - rl - rp) return 'btpo';
    return null;
  }
  function leagueRows(table, zones) {
    return table.map((r, i) => ({
      pos: i + 1, move: r.prev == null || r.prev === i + 1 ? null : r.prev > i + 1 ? 'up' : 'down',
      team: r.team, own: !!r.own, zone: leagueZone(i, table.length, zones),
      stats: LEAGUE_STATS.map((c, k) => { const v = c[2](r); return k === 6 && v > 0 ? '+' + v : String(v); }),
    }));
  }
  function leagueTable(ctx, b) {
    const t = ctx.t, st = ctx.state;
    const cfg = ctx.leagueStage || LEAGUE_DEFAULT;
    const fx = st.fixture || {};
    const { box, client } = titledBox(ctx.doc, ctx.root, fullRect(b), fx.competition || t('League Table'));
    const lineCols = new Set((cfg.cold || []).filter(c => String(c.lsty) === 'right').map(c => Number(c.indx)));
    const lineCol = (cfg.cold || []).find(c => String(c.lsty) === 'right');
    const lineRgb = lineCol && Array.isArray(lineCol.bcol) ? lineCol.bcol : [128, 128, 128];
    const head = [{ text: t('Pos<(league position)>'), hint: t('League Position') }, { text: t('Inf<(league info)>') },
      { text: t('Team'), span: 2 }, null]
      .concat(LEAGUE_STATS.map(c => ({ text: t(c[0]), hint: t(c[1]) })));
    const up = ctx.skin && ctx.skin.asset && ctx.skin.asset('league table/up');
    const down = ctx.skin && ctx.skin.asset && ctx.skin.asset('league table/down');
    const rows = leagueRows(st.table || [], st.tableZones).map(r => {
      const z = r.zone && cfg[r.zone];
      const arrow = r.move === 'up' ? up : r.move === 'down' ? down : null;
      const cells = [{ text: t('<%number#1-nth>', { n1: r.pos }), align: 'centre' },
        arrow ? { icon: arrow.url, alt: r.move, align: 'centre' } : {},
        Object.assign({ text: r.team, span: 2, cls: 'cm-lg-team', fontSize: LEAGUE_TEAM_PX }, r.own && ctx.selc ? { colour: ctx.selc } : {}), null]
        .concat(r.stats.map(v => ({ text: v, align: 'centre' })));
      cells.forEach((c, i) => { if (c && lineCols.has(i)) c.lineRight = lineRgb; });
      return { cells, tint: z && Array.isArray(z.bcol) ? 'rgba(' + z.bcol.join(',') + ',' + (z.btrn == null ? 0.15 : z.btrn) + ')' : null,
        lineTop: st.tableDivider != null && st.tableDivider >= 0 && r.pos - 1 === st.tableDivider ? LEAGUE_DIVIDER : null };
    });
    table(ctx.doc, box.lastChild, { x: 0, y: 0, w: client.w, h: client.h }, {
      layo: cfg.nlay || LEAGUE_DEFAULT.nlay, header: head, headerHeight: 20, rowh: LEAGUE_ROWH, fontSize: 13,
      rows, label: t('League Table') }, ctx.skin);
  }

  // MATCH_REPORT_PANEL (005a9b40, 005aa8f0): 'Match Report', table
  // "100, -1": "<n> min" and the REPORT text of each event; before the end
  // "Waiting for match report...".
  // P4-W6: at full time a row under the list holds the 'View Highlights'
  // popup button (005a95d0, 'vwah'; right-aligned, reference 091/095),
  // built by the screen (ctx.viewHighlights). Row height 26 (M).
  const REPORT_BUTTON_ROW = 26;
  function report(ctx, b) {
    const t = ctx.t, st = ctx.state;
    const rect = fullRect(b);
    if (st.finished && ctx.viewHighlights) {
      rect.h -= REPORT_BUTTON_ROW;
      const row = at(el(ctx.doc, 'div', 'cm-report-buttons', ctx.root), { x: rect.x, y: rect.y + rect.h, w: rect.w, h: REPORT_BUTTON_ROW });
      row.style.position = 'absolute';
      ctx.viewHighlights(row);
    }
    const { box, client } = titledBox(ctx.doc, ctx.root, rect, t('Match Report'));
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

  const api = { halfTimeText, longDate, weatherText, fixtureValues, STAT_ROWS, statValue, statsRows, resolveColumns, arrangeColumns, headingCells, HEAD_INSET, leagueRows, leagueZone, incidentSide, teamColumns, playerStat, incidentRows, STAT_COLUMNS, BUILDERS, titledBox, table, TITLE_PX };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPanels = api;
})(this);
