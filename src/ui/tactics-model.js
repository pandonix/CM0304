// The tactics screen's working copy (stream P6-T1): the team selection rows,
// the pitch positions, the team instructions, an undo list. No drawing here
// (tactics-screen.js draws it), so node tests can drive it.
//
// What the original does on its screen (copy/web-ref/index.md §14):
//   - the list keeps its rows: a starter replaced in a match keeps his row
//     (button blue, red arrow), the sub keeps his (button green, green
//     arrow) and takes the starter's place on the pitch;
//   - dragging one starter onto another swaps their places on the pitch,
//     the list order stays;
//   - a pitch dot dragged snaps to a grid of slots;
//   - every change can be undone one at a time (Undo Last); the title says
//     "[Modified]" while there is any.
// Before kick-off (not in the match) a bench player dragged onto a starter
// simply changes places with him in the list: that is team selection, not a
// substitution.
//
// The pitch grid is our own reading of the original's drag grid: 7 columns
// across, 6 rows from sweeper to forward, the keeper apart (row -1). The
// stock formations (File > Quick Load) are placed from the digits of their
// names with our own column patterns; the .tac files' position data is not
// decoded yet (open item).
(function (root) {
  'use strict';
  const COLS = 7, ROWS = 6, GK = { col: 3, row: -1 };
  // columns for k players in a line
  const SPREAD = { 1: [3], 2: [2, 4], 3: [1, 3, 5], 4: [0, 2, 4, 6], 5: [0, 1, 3, 5, 6], 6: [0, 1, 2, 4, 5, 6] };
  // rows for a formation of n lines (defence first)
  const LINE_ROWS = { 2: [1, 4], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 4, 5] };
  // the squad order the original's selection fills (REF1 notes): GK, DR,
  // DL, DC, DC, MR, ML, MC, MC, FC, FC
  const DEFAULT_442 = [GK, { col: 6, row: 1 }, { col: 0, row: 1 }, { col: 2, row: 1 }, { col: 4, row: 1 },
    { col: 6, row: 3 }, { col: 0, row: 3 }, { col: 2, row: 3 }, { col: 4, row: 3 }, { col: 2, row: 5 }, { col: 4, row: 5 }];

  function formationSlots(name) {
    const m = /^(\d(?:-\d){1,4})/.exec(name || '');
    if (!m) return null;
    const lines = m[1].split('-').map(Number);
    if (lines.reduce((a, b) => a + b, 0) !== 10 || !LINE_ROWS[lines.length]) return null;
    const rows = LINE_ROWS[lines.length];
    const out = [];
    lines.forEach((k, i) => (SPREAD[k] || []).forEach(col => out.push({ col, row: rows[i] })));
    return out.length === 10 ? out : null;
  }

  // Lines from kick-off positions: outfield players sorted by depth, split
  // where the gap is large, the lines given rows as a formation of that
  // many lines, columns from across the pitch.
  function slotsFromFrame(points) {
    const pts = points.map((p, i) => Object.assign({ i }, p)).sort((a, b) => a.d - b.d);
    const lines = [];
    for (const p of pts) {
      const last = lines[lines.length - 1];
      if (last && p.d - last[last.length - 1].d < 45) last.push(p); else lines.push([p]);
    }
    while (lines.length > 5) { // merge the closest pair of lines
      let best = 0, gap = Infinity;
      for (let k = 0; k + 1 < lines.length; k++) { const g = lines[k + 1][0].d - lines[k][lines[k].length - 1].d; if (g < gap) { gap = g; best = k; } }
      lines.splice(best, 2, lines[best].concat(lines[best + 1]));
    }
    if (lines.length < 2) return null;
    const rows = LINE_ROWS[lines.length];
    const out = new Array(points.length);
    lines.forEach((line, k) => {
      line.sort((a, b) => a.a - b.a);
      const cols = line.length <= 6 ? SPREAD[line.length] : line.map((p, j) => Math.round(j * 6 / (line.length - 1)));
      line.forEach((p, j) => { out[p.i] = { col: cols[j], row: rows[k] }; });
    });
    return out;
  }

  // team: driver.teams[side] ({ players (on the pitch, 11), bench, squad });
  // opts.inMatch, opts.subsLeft, opts.kickoff (points for slotsFromFrame:
  // [{ d along from own goal, a across from the left }] for players 1..10),
  // opts.used (ids already substituted earlier: not selectable).
  // P6-S: opts.rules (a subRules edit over the held team state) with
  // opts.indexOf(id) -> squad index: the list is the squad in index order,
  // the men on the pitch are those with a role, and every drag in the match
  // goes through the original's rules.
  function create(team, opts) {
    opts = opts || {};
    const inMatch = !!opts.inMatch;
    const rules = inMatch && opts.rules ? opts.rules : null;
    const ix = id => (rules ? opts.indexOf(id) : -1);
    const starters = team.players.slice(0, 11);
    const bench = team.bench.slice();
    const rows = starters.concat(bench).map((p, k) => ({
      id: p.id, num: p.num, name: p.name, pitchName: initialName(p), keeper: p.pos === 'GK' || k === 0,
      starter: k < 11, status: k < 11 ? 'starter' : (opts.used && opts.used.includes(p.id) ? 'used' : 'bench'),
      unavailable: !!(p.red || p.subbedOff || (opts.used && opts.used.includes(p.id))),
    }));
    // pitch places of the eleven: id -> slot
    const place = {};
    let slots = null;
    // with the rules the men with a role are on the pitch (the original's
    // list keeps a row for every squad member)
    const eleven = rules ? starters.concat(bench).filter(p => rules.onPitch(ix(p.id))) : starters;
    if (opts.slots) slots = eleven.map(p => opts.slots[p.id] || null);
    else if (opts.kickoff && opts.kickoff.length === 10) { const s = slotsFromFrame(opts.kickoff); if (s) slots = [GK].concat(s); }
    if (slots && slots.some(s => !s)) {
      // a player the kept places do not know (a change the engine has not
      // taken): the first default slot nobody holds
      const key = s => s.col + ':' + s.row;
      const used = new Set(slots.filter(Boolean).map(key));
      const free = DEFAULT_442.filter(s => !used.has(key(s))).concat(formationSlots('4-4-2') || []);
      slots = slots.map((s, k) => s || (k === 0 && !used.has(key(GK)) ? GK : free.find(f => f.row !== -1 && !used.has(key(f)) && used.add(key(f)))) || null);
    }
    if (!slots || slots.some(s => !s)) slots = DEFAULT_442;
    eleven.forEach((p, k) => { if (slots[k]) place[p.id] = Object.assign({}, slots[k]); });

    const st = {
      rows, place, tacticName: opts.tacticName || '', instructions: Object.assign({}, opts.instructions || {}),
      setPieces: Object.assign({}, opts.setPieces || {}), subs: [], swaps: 0, moved: 0,
    };
    const history = [];
    const snapshot = () => JSON.stringify({ rows: st.rows, place: st.place, tacticName: st.tacticName, instructions: st.instructions,
      setPieces: st.setPieces, subs: st.subs, swaps: st.swaps, moved: st.moved, rules: rules ? rules.snapshot() : null });
    let initial = snapshot();
    const push = () => history.push(snapshot());
    const row = id => st.rows.find(r => r.id === id);
    const subsLeft = () => (rules ? rules.subsLeft() : (opts.subsLeft == null ? 3 : opts.subsLeft) - st.subs.length);
    // the list rows from the rules: sent off, injured, replaced, came on
    function syncRows() {
      if (!rules) return;
      for (const r of st.rows) {
        const q = rules.status(ix(r.id));
        if (!q) continue;
        const thisEdit = rules.state.entries;
        const i = ix(r.id);
        r.sentOff = q.sentOff; r.injured = q.injured; r.cameOn = q.cameOn;
        r.status = thisEdit.some(e => e.off === i) ? 'off' : thisEdit.some(e => e.on === i) ? 'on'
          : q.onPitch ? 'starter' : q.sentOff ? 'sent' : q.replaced ? 'used' : 'bench';
        r.unavailable = q.sentOff || r.status === 'used' || (q.injured && !q.onPitch);
      }
    }
    syncRows();
    initial = snapshot();

    // the eleven on the pitch now (ids, in list order of their places)
    function onPitch() { return Object.keys(st.place); }

    // Drag of row a's button onto row b's.
    function drop(aId, bId) {
      const a = row(aId), b = row(bId);
      if (!a || !b || a === b) return { ok: false, why: 'same' };
      if (rules) return ruleDrop(a, b);
      const aOn = !!st.place[aId], bOn = !!st.place[bId];
      if (aOn && bOn) {            // two on the pitch: swap places
        push();
        const t = st.place[aId]; st.place[aId] = st.place[bId]; st.place[bId] = t;
        st.swaps++;
        return { ok: true, kind: 'swap' };
      }
      if (!aOn && !bOn) return { ok: false, why: 'bench' };
      const on = aOn ? b : a, off = aOn ? a : b;
      if (on.unavailable || on.status === 'off' || on.status === 'used') return { ok: false, why: 'unavailable' };
      if (inMatch) {
        if (off.status === 'on' && st.subs.some(s => s.on === off.id)) {
          // undo-like: the sub brought on this session goes back; not allowed in the original either way
          return { ok: false, why: 'just_on' };
        }
        if (subsLeft() <= 0) return { ok: false, why: 'no_subs' };
        push();
        st.place[on.id] = st.place[off.id]; delete st.place[off.id];
        off.status = 'off'; on.status = 'on';
        st.subs.push({ off: off.id, on: on.id });
        return { ok: true, kind: 'substitution' };
      }
      // before kick-off: the two change places in the list and on the pitch
      push();
      st.place[on.id] = st.place[off.id]; delete st.place[off.id];
      const i = st.rows.indexOf(off), j = st.rows.indexOf(on);
      st.rows[i] = on; st.rows[j] = off;
      on.starter = true; off.starter = false; on.status = 'starter'; off.status = 'bench';
      st.subs.push({ off: off.id, on: on.id, lineup: true });
      return { ok: true, kind: 'lineup' };
    }
    // P6-S: a drag in the match through the original's substitute (008f33e0)
    function ruleDrop(a, b) {
      const ia = ix(a.id), ib = ix(b.id);
      const offId = rules.onPitch(ia) ? a.id : b.id, onId = offId === a.id ? b.id : a.id;
      push();
      const res = rules.substitute(ia, ib);
      if (!res.ok) { history.pop(); return { ok: false, why: res.why, message: res.message || null }; }
      if (res.kind === 'swap') {
        const t = st.place[a.id]; st.place[a.id] = st.place[b.id]; st.place[b.id] = t;
        st.swaps++;
      } else {
        st.place[onId] = st.place[offId]; delete st.place[offId];
        st.subs = rules.commands();
      }
      syncRows();
      return { ok: true, kind: res.kind === 'swap' ? 'swap' : 'substitution', message: res.message || null };
    }
    // P6-S: 005bdc60's checks when the screen is left in the match. A man
    // taken off with nobody for him leaves the pitch here.
    function confirmCheck() {
      if (!rules) return { ok: true, takenOff: [] };
      const r = rules.confirm();
      if (r.block) return r;
      for (const i of r.takenOff) {
        const rw = st.rows.find(x => ix(x.id) === i);
        if (rw) delete st.place[rw.id];
      }
      st.subs = rules.commands();
      syncRows();
      return r;
    }
    function occupant(slot) { return Object.keys(st.place).find(id => st.place[id].col === slot.col && st.place[id].row === slot.row) || null; }
    // A dot dropped on a slot: an empty slot takes it; another player's
    // slot swaps the two (as the list's drag does).
    function move(id, slot) {
      if (!st.place[id]) return false;
      const keeper = st.place[id].row === -1;
      if (keeper !== (slot.row === -1)) return false;          // the keeper stays in goal
      const cur = st.place[id];
      if (cur.col === slot.col && cur.row === slot.row) return false;
      push();
      const other = occupant(slot);
      if (other) st.place[other] = Object.assign({}, cur);
      st.place[id] = { col: slot.col, row: slot.row };
      st.moved++;
      return true;
    }
    function quickLoad(name) {
      const slots = formationSlots(name);
      if (!slots) return false;
      push();
      // outfield players keep their order from the back, left to right
      const ids = onPitch().filter(id => st.place[id].row !== -1)
        .sort((a, b) => (st.place[a].row - st.place[b].row) || (st.place[a].col - st.place[b].col));
      const to = slots.slice().sort((a, b) => (a.row - b.row) || (a.col - b.col));
      ids.forEach((id, k) => { st.place[id] = Object.assign({}, to[k]); });
      st.tacticName = name;
      st.moved++;
      return true;
    }
    function setInstruction(group, key, value) {
      const g = group === 'setPieces' ? st.setPieces : st.instructions;
      if ((g[key] == null ? null : g[key]) === (value == null ? null : value)) return false;
      push();
      if (value == null) delete g[key]; else g[key] = value;
      return true;
    }
    function undo() {
      if (!history.length) return false;
      const s = JSON.parse(history.pop());
      st.rows.length = 0; st.rows.push(...s.rows);
      for (const k of Object.keys(st.place)) delete st.place[k];
      Object.assign(st.place, s.place);
      st.tacticName = s.tacticName; st.instructions = s.instructions; st.setPieces = s.setPieces;
      st.subs = s.subs; st.swaps = s.swaps; st.moved = s.moved;
      if (rules && s.rules) { rules.restore(s.rules); syncRows(); }
      return true;
    }
    const modified = () => snapshot() !== initial;
    // The changes to send, in the order the engine needs them.
    function changes(side) {
      const out = [];
      if (!modified()) return out;
      const was = JSON.parse(initial);
      if (rules) { const cmds = rules.commands(); if (cmds.length) out.push({ type: 'subList', team: side, commands: cmds }); }
      else if (inMatch) st.subs.forEach(s => out.push({ type: 'substitution', team: side, off: s.off, on: s.on }));
      else if (st.subs.length) out.push({ type: 'lineup', team: side, starters: st.rows.filter(r => st.place[r.id]).map(r => r.id),
        bench: st.rows.filter(r => !st.place[r.id]).map(r => r.id) });
      // P6-SW: with the rules a swap of two men on the pitch is a kind 2
      // pair in the sub list above; only dots moved on the pitch stay here
      if (JSON.stringify(was.place) !== JSON.stringify(st.place) && ((!rules && st.swaps) || st.moved))
        out.push({ type: 'positions', team: side, tactic: st.tacticName, slots: onPitch().map(id => Object.assign({ id }, st.place[id])) });
      if (JSON.stringify(was.instructions) !== JSON.stringify(st.instructions) || JSON.stringify(was.setPieces) !== JSON.stringify(st.setPieces))
        out.push({ type: 'tactics', team: side, instructions: Object.assign({}, st.instructions), setPieces: Object.assign({}, st.setPieces) });
      return out;
    }
    // back to how the screen opened (Cancel in the match, P6-S)
    function reset() {
      if (!history.length) return false;
      history.length = 1;
      return undo();
    }
    // P6-LOOK: what a list row shows (005c4e30): on the pitch (bullet,
    // green button, white name), the icon, the rating and condition columns
    const person = id => (team.squad || starters.concat(bench)).find(p => p.id === id) || null;
    function view(id) {
      const r = row(id), on = !!st.place[id];
      if (!r) return null;
      if (rules) {
        const q = rules.status(ix(id));
        if (q) return { on, icon: q.icon, rating: q.rating, condition: q.condition, injured: q.injured };
      }
      const p = person(id) || {};
      const f = { sentOff: !!(r.sentOff || p.red), booked: (p.yellow | 0) > 0, subOff: r.status === 'off' || r.status === 'used',
        injured: !!r.injured, knock: false, subOn: r.status === 'on' };
      return { on, icon: rowIcon(f), rating: (on || f.subOff) && p.rating != null ? p.rating : null,
        condition: p.condition == null ? null : p.condition, injured: f.injured };
    }
    // the row with the "Capt" tag: the rules' captain (008f3070), else the
    // page's captain while on the pitch, else the first row on the pitch
    function captainRow() {
      if (rules) { const i = rules.captain(); const r = st.rows.find(x => ix(x.id) === i); return r ? r.id : null; }
      const c = st.rows.find(r => st.place[r.id] && (person(r.id) || {}).captain);
      if (c) return c.id;
      const f = st.rows.find(r => st.place[r.id]);
      return f ? f.id : null;
    }
    // P6-FLOW: the "Return to match?" box (005bdc60 -> 0095c470): what the
    // body says, from this edit against the state the screen opened with.
    // { changed, pieces } (returnText); changed false: no box, straight back.
    const was0 = JSON.parse(initial);
    const slotSig = place => Object.values(place).map(p => p.col + ':' + p.row).sort().join(',');
    function returnInfo() {
      const was = was0;
      // 008bd090 on the copies' TACTICS: name, team and set piece
      // instructions, the eleven role slots (positions: moved dots, two men
      // swapped, a stock formation). A substitution leaves the TACTICS as it is.
      const tacticsChanged = st.tacticName !== was.tacticName || JSON.stringify(st.instructions) !== JSON.stringify(was.instructions) ||
        JSON.stringify(st.setPieces) !== JSON.stringify(was.setPieces) || (st.moved > 0 && slotSig(st.place) !== slotSig(was.place));
      const nameOf = p => (p ? p.name || '' : null);
      if (rules) {
        const r = rules.returnInput();
        const byIndex = i => { const rw = st.rows.find(x => ix(x.id) === i); return rw ? person(rw.id) || rw : null; };
        const byPid = id => { const i = r.capIndex(id); return i >= 0 ? byIndex(i) : null; };
        const out = returnText({ table: r.table, name: i => (i >= 0 ? nameOf(byIndex(i)) : null),
          capNow: r.capNow, capOld: r.capOld, first: r.first, capName: id => (id >= 0 ? nameOf(byPid(id)) : null),
          list7Changed: r.list7Changed, setPiecesChanged: false, tacticsChanged: tacticsChanged || r.posChanged });
        if (out.captainSet != null) rules.setCaptainId(out.captainSet);
        return out;
      }
      // without the rules (the mock driver, a side the engine does not take):
      // the page's own list of substitutions as the table, rows as squad indexes
      const idx = id => st.rows.findIndex(x => x.id === id);
      const table = Array.from({ length: 11 }, (_, k) => {
        const e = inMatch ? st.subs[k] : null;
        return e ? { on: idx(e.on), off: idx(e.off) } : { on: -1, off: -1 };
      });
      // the captain counts as changed only when his man left the pitch in
      // this visit (the page has no captain choice of its own)
      const capRow = captainRow(), capWas = was0cap && st.place[was0cap] ? capRow : was0cap;
      return returnText({ table, name: i => (i >= 0 && st.rows[i] ? nameOf(person(st.rows[i].id) || st.rows[i]) : null),
        capNow: capRow ? idx(capRow) : -1, capOld: capWas ? idx(capWas) : -1, first: 0,
        capName: i => (i >= 0 && st.rows[i] ? nameOf(person(st.rows[i].id) || st.rows[i]) : null),
        list7Changed: false, setPiecesChanged: false, tacticsChanged });
    }
    const was0cap = captainRow();
    return { state: st, row, onPitch, drop, move, quickLoad, setInstruction, undo, reset, modified, changes, subsLeft, occupant,
      confirmCheck, rules, canUndo: () => history.length > 0, inMatch, view, captainRow, returnInfo };
  }

  // ---------------------------------------------------------------------------
  // P6-S: the original's substitution rules on the in-match tactics screen
  // (TACTICS_DETAILS, 4.1.5; docs/substitutions.md). Works on squad indexes
  // (the change records' index, MATCH_TEAM +0x4cc, and the MATCH_STATS line
  // of the same number). `ts` is the held team state (match-commands.js
  // teamState: players with role, minutes offMin / onMin / injuredMin /
  // redMin, subsLeft (+0xd48), gkSubs (+0xd49), squadSize (+0x564),
  // linesOff, roles[].position).
  //   substitute(a, b)  008f33e0: a dragged onto b
  //   allowed()         008f1a80: one more ordinary substitution
  //   confirm()         005bdc60's checks before "Return to match?"
  //   commands()        the sub list as 005c02b0 walks it (kinds 4 and 6)
  // Messages: play-text.js ids of the original's strings (the .ltf text by
  // its number, LTF_IDS); the boxes with a person (the assistant manager's
  // name, TACTICS_DETAILS +8) use the variant without one.
  const MSG = {
    title: 'sub_title', noMore: 'sub_no_more', outfield: 'sub_outfield',
    noKeeperTitle: 'no_keeper_title', noKeeper: 'no_keeper', injuredTitle: 'injured_title', injured: 'injured',
  };
  const b8 = v => ((v & 0xff) << 24) >> 24;   // the screen's char arithmetic

  function subRules(ts, opts) {
    opts = opts || {};
    const N = 23;
    const by = new Array(N).fill(null);
    for (const p of ts.players) if (p.index >= 0 && p.index < N) by[p.index] = p;
    const exists = i => i >= 0 && i < N && !!by[i];
    const s = {
      role: by.map(p => (p ? p.role : -1)),                 // TS_PLAYER +0x2a
      pos: (ts.roles || []).map(r => r.position),            // the edited TACTICS slots' position words
      entries: Array.from({ length: 11 }, () => ({ on: -1, off: -1 })),  // TACTICS_DETAILS +0x4dc / +0x4dd
      gk: b8(ts.gkSubs | 0),                                  // +0x20
      // P6-SW: the role-slot pairs whose PLAYER_TACTICS changed places
      // (008c14d0 on the working TACTICS +0xfc), in the order made
      swaps: [],
      // P6-LOOK: the screen's captain: TACTICS_DETAILS +0xec (its roles
      // copy's +0x64, a person id; 005c0ad0 writes the person of squad
      // index MATCH_MANAGER +0x8e4) and the copy's list 7
      capId: -1, capList: (ts.captainList || []).slice(),
    };
    const pidOf = i => (exists(i) && by[i].pid != null ? by[i].pid : -1);
    const indexOfPid = id => (id === -1 || id == null ? -1 : by.findIndex(p => !!p && p.pid === id));
    if (ts.captainIndex != null && ts.captainIndex >= 0) s.capId = pidOf(ts.captainIndex);
    const subsLeft = b8(ts.subsLeft | 0), base = 0;          // +0x1f; +0x530 (only ever 0: 005c0c71, 0095c966)
    const keeperOf = i => (opts.isKeeper ? !!opts.isKeeper(i) : !!(by[i] && by[i].keeper));  // TS_PLAYER +0x14 bit 0
    const onPitch = i => exists(i) && s.role[i] >= 0;                       // 008f17e0
    const sentOff = i => exists(i) && by[i].redMin !== 0;                   // 008f2590
    const injured = i => exists(i) && by[i].injuredMin !== 0;               // 008f24e0
    const offIn = i => s.entries.findIndex(e => e.off === i);                // 008f1af0
    const freeEntry = () => s.entries.findIndex(e => e.on === -1 && e.off === -1);  // 008f1410
    const editSubs = () => s.entries.filter(e => e.on >= 0 && e.off >= 0).length;  // 008f1480
    // 008f1450: squad members with a person (the team's +0x564 of them)
    const squad = () => (ts.squadSize != null ? ts.squadSize : ts.players.filter(p => p.index >= 0 && p.index < N).length);
    // 008f1a00: subs in this edit + the lines with a replaced minute (+0x1d)
    const used = () => b8(base + editSubs() + (ts.linesOff | 0));
    function allowed() {                                                    // 008f1a80
      // +0x1e: 596ea0 sets it when MATCH +0x6c8 bit 17 is clear (the
      // shoot-out phase); match-commands.js teamState reads it as noSubs
      if (opts.noSubs || ts.noSubs) return false;
      if (!(used() < squad() - 11)) return false;
      return editSubs() < subsLeft;
    }
    // 008f33e0. Returns { ok, kind: 'swap' | 'sub', message } (message: a
    // key of MSG, shown in a one-button box titled MSG.title).
    function substitute(a, b) {
      if (!(a >= 0 && a < N && b >= 0 && b < N)) return { ok: false, why: 'index' };
      if (a === b) return { ok: false, why: 'same' };
      if (sentOff(a) || sentOff(b)) return { ok: false, why: 'sent_off' };
      if (injured(a) && s.role[a] < 0) return { ok: false, why: 'injured' };
      if (injured(b) && s.role[b] < 0) return { ok: false, why: 'injured' };
      const onA = onPitch(a), onB = onPitch(b);
      if (onA && onB) {                       // 008f1be0 -> 008c14d0: the two role slots change contents
        const ra = s.role[a], rb = s.role[b];
        const t = s.pos[ra]; s.pos[ra] = s.pos[rb]; s.pos[rb] = t;
        s.swaps.push([ra, rb]);
        return { ok: true, kind: 'swap' };
      }
      if (!onA && !onB) return { ok: false, why: 'bench' };
      const off = onA ? a : b, on = onA ? b : a;
      if (offIn(on) >= 0) return { ok: false, why: 'taken_off' };
      if (sentOff(on)) return { ok: false, why: 'sent_off' };
      if (exists(on) && by[on].offMin !== 0) return { ok: false, why: 'replaced' };   // 008f2630
      let message = null;
      if (!allowed()) {
        if (s.gk < 1) return { ok: false, why: 'no_subs', message: 'noMore' };
        // the box is shown and the substitution is still made (008f36cf
        // falls through to 008f36ee): the original's own behaviour
        if (!keeperOf(on)) message = 'outfield';
      }
      const rOff = s.role[off], rOn = s.role[on];
      s.role[off] = rOn; s.role[on] = rOff;
      // 008f1900: the man going off came on in this edit: his entry goes,
      // the man he replaced is the one replaced now
      let was = -1;
      for (const e of s.entries) if (e.on === off) { was = e.off; e.on = -1; e.off = -1; }
      const k = freeEntry();
      if (k < 0) return { ok: false, why: 'full' };
      s.entries[k].on = on; s.entries[k].off = was >= 0 ? was : off;
      if (s.gk > 0 && keeperOf(on)) s.gk = b8(s.gk - 1);
      fixCaptain();
      return { ok: true, kind: 'sub', message };
    }
    // 008f2a80 / 008f2720: the holder of the first slot whose position has
    // the keeper bit, through this edit's chain of men taken off
    function keeper() {
      const r = s.pos.findIndex(v => (v & 1) !== 0);
      if (r < 0) return -1;
      let h = s.role.findIndex(v => v === r);
      if (h < 0) return -1;
      for (let e = offIn(h), n = 0; e >= 0 && n < 12; n++) {
        h = s.entries[e].on;
        if (h < 0) return -1;
        e = offIn(h);
      }
      return h;
    }
    const hasKeeper = () => { const h = keeper(); return h >= 0 && !injured(h); };
    // 008f3950: every injured man (+0x20) was replaced (+0x1d) or is taken off in this edit
    const injuredDealtWith = () => by.every((p, i) => !p || !injured(i) || p.offMin !== 0 || offIn(i) >= 0);
    // 005bdc60 (in the match): the goalkeeper box, the injured players box
    // (only while one more substitution is allowed), else the injured men
    // still on are taken off with nobody for them (kind 6). Returns
    // { block: { title, text } } (the screen stays) or { ok, takenOff: [...] }.
    function confirm() {
      if (!hasKeeper()) return { block: { title: MSG.noKeeperTitle, text: MSG.noKeeper, why: 'no_keeper' } };
      if (!injuredDealtWith() && allowed()) return { block: { title: MSG.injuredTitle, text: MSG.injured, why: 'injured' } };
      const takenOff = [];
      let capGone = false;
      for (let i = 0; i < N; i++) {
        if (!injured(i)) continue;
        if (by[i].offMin !== 0 || offIn(i) >= 0) continue;                   // 008f2ac0
        if (s.role[i] < 0) continue;                                          // 008f38b0
        const k = freeEntry();
        if (k < 0) continue;
        s.entries[k].on = -1; s.entries[k].off = i;
        takenOff.push(i);
        // P6-FLOW: 008f38b0 then asks for the captain (008f3070; the man
        // keeps his role, so he still counts) and, when it is the man just
        // taken off, clears +0xec. 005bdc60 goes on to 0095c470 with no list
        // fill in between, so the box says no captain was chosen.
        if (cap3070() === i) { s.capId = -1; capGone = true; }
      }
      if (!capGone) fixCaptain();
      return { ok: true, takenOff };
    }
    // 008f3070 (in the match, not read-only) without the list fill: the
    // first of list 7 with a role (written to +0xec), else +0xec while its
    // man has a role; -1 when none
    function cap3070() {
      for (const id of s.capList) { const i = indexOfPid(id); if (i >= 0 && s.role[i] >= 0) { s.capId = id; return i; } }
      const c = indexOfPid(s.capId);
      return s.capId >= 0 && c >= 0 && s.role[c] >= 0 ? c : -1;
    }
    // 005c02b0: first the role slots the swaps touched (kind 2; the slots
    // whose PLAYER_TACTICS ends up different, 008bc700, are found by
    // match-commands.js buildRecords from these swaps), then the entries in
    // list order: with a man on a substitution, with none a man taken off
    function commands() {
      const out = s.swaps.map(([a, b]) => ({ kind: 'swapRoles', slotA: a, slotB: b }));
      for (const e of s.entries) {
        if (e.off < 0) continue;
        if (e.on >= 0) out.push({ kind: 'sub', off: e.off, on: e.on });
        else out.push({ kind: 'takeOff', player: e.off });
      }
      return out;
    }
    // P6-LOOK: who carries the "Capt" tag. 008f3070 (in the match, the
    // screen not read-only): the first of list 7 with a role in this edit
    // (+0x562, the TS_PLAYER's +0x2a) becomes +0xec; else +0xec while its
    // man has a role; else none, and the list fill (005c4e30) puts the tag
    // on the first row with a role and makes him captain (008f31f0: +0xec,
    // and he moves to the end of list 7, as no one before him has a role).
    // Run where the fill runs, after each change (and once at the start, so
    // the opening state is the one the screen shows).
    function fixCaptain() {
      for (const id of s.capList) { const i = indexOfPid(id); if (i >= 0 && s.role[i] >= 0) { s.capId = id; return i; } }
      const c = indexOfPid(s.capId);
      if (s.capId >= 0 && c >= 0 && s.role[c] >= 0) return c;
      for (let i = 0; i < N; i++) {
        if (!onPitch(i)) continue;
        const id = pidOf(i);
        if (id >= 0) { s.capId = id; s.capList = s.capList.filter(x => x !== id).concat([id]); }
        return i;
      }
      return -1;
    }
    fixCaptain();
    // P6-FLOW: the copies 0095c470 compares with (TACTICS_DETAILS +0x1eb8 and
    // +0xf70): the state the screen opened with
    const opened = { capId: s.capId, capList: s.capList.slice(), pos: s.pos.slice() };
    const captain = () => {
      const c = indexOfPid(s.capId);
      if (s.capId >= 0 && c >= 0 && s.role[c] >= 0) return c;
      for (let i = 0; i < N; i++) if (onPitch(i)) return i;
      return -1;
    };
    const snapshot = () => JSON.stringify(s);
    const restore = j => { const o = JSON.parse(j); s.role = o.role; s.pos = o.pos; s.entries = o.entries; s.gk = o.gk; s.swaps = o.swaps || [];
      s.capId = o.capId == null ? -1 : o.capId; s.capList = o.capList || []; };
    // what the list shows for a squad index
    function status(i) {
      if (!exists(i)) return null;
      const p = by[i];
      const onIn = s.entries.findIndex(e => e.on === i);
      const replaced = p.offMin !== 0 || offIn(i) >= 0;                  // 008f2ac0 (008f2630 the same test)
      const st = { onPitch: onPitch(i), sentOff: p.redMin !== 0, injured: p.injuredMin !== 0, replaced,
        cameOn: p.onMin !== 0 || onIn >= 0, takenOff: offIn(i) >= 0 && s.entries[offIn(i)].on < 0,
        // P6-LOOK: the list's columns (005c4e30, 005c2850)
        booked: (p.booked | 0) !== 0,                                           // 008f25e0: +0x19
        knock: p.injuredMin === 0 && (p.knock | 0) > 0,                         // 008f2540: +0x0c > 0, +0x20 clear
        subOff: replaced,                                                       // 008f2ac0 / 008f2b20
        subOn: b8(p.onMin | 0) > 0 || onIn >= 0,                                // 008f2b80 / 008f2be0
        rating: onPitch(i) || replaced ? p.rating : null,                       // 005c2850 'vrat': 008f1820 (+0x22)
        condition: p.condition == null ? null : p.condition,                    // 005c2850 last column: 008f2480 -> 008c1bc0
      };
      st.icon = rowIcon(st);
      return st;
    }
    // P6-FLOW: what 0095c470 compares (see returnText): this edit's table,
    // the captain (+0xec, the copy's +0xc4) now and at the start, list 7
    // (008bfc00(7)) and the role slots' positions (part of 008bd090)
    function returnInput() {
      return { table: s.entries.map(e => ({ on: e.on, off: e.off })), capNow: s.capId, capOld: opened.capId,
        first: pidOf(0), capIndex: indexOfPid, list7Changed: JSON.stringify(s.capList) !== JSON.stringify(opened.capList),
        posChanged: JSON.stringify(s.pos) !== JSON.stringify(opened.pos) };
    }
    // the side effect of 0095c470's "no captain" sentence: the copy's +0xc4
    // becomes the person of squad index 0
    function setCaptainId(id) { s.capId = id; }
    return { state: s, MSG, substitute, allowed, confirm, commands, keeper, hasKeeper, injuredDealtWith, status, snapshot, restore,
      editSubs, subsLeft: () => subsLeft - editSubs(), onPitch, exists, captain, returnInput, setCaptainId };
  }

  // ---------------------------------------------------------------------------
  // P6-FLOW: 0095c470, the body of the "Return to match?" box (005bdc60
  // calls it against the copy +0x1eb8, then, when that says nothing
  // changed, against +0xf70; the page has one copy, the opened state).
  // Read from the disassembly:
  //   * the "old" table argument is null (count 0), so the count compared is
  //     this edit's entries with both a man on and a man off (+4 and +5 not
  //     negative); a man taken off with nobody (on -1) is not counted;
  //   * count 1, 2, 3: one sentence with the full names (person +0xc) of the
  //     first `count` entries by position, on then off (persons 2k+1, 2k+2);
  //     a man whose person is not found leaves his field (and, for the man
  //     on, his partner's) unset; count 4 or more: the sentence with the
  //     number as a word (00977b20 through the .ltf; over 20: digits);
  //   * captain: the copy's +0xc4 negative -> the no-captain sentence (the
  //     person of squad index 0), and +0xc4 becomes him; else when it
  //     differs from the old copy's -> the new-captain sentence;
  //   * list 7 (captains) differs (008bfc00(7)) -> the tactics sentence;
  //     else lists 0..6 (008c0740, set piece takers) -> the takers sentence;
  //   * each later sentence is added after a blank line and one space; one
  //     into an empty text just becomes the text;
  //   * only when the text is still empty: the TACTICS differ (008bd090,
  //     name, instructions, role slots) -> the tactics sentence. So a tactics
  //     change in the same visit as a substitution gets no sentence.
  //   * the result: whether any sentence was made (the flag is also set by
  //     the captain and list branches).
  // Returns { changed, pieces: [{ key, persons, n }], captainSet }, keys of
  // play-text.js; the screen joins them (joinReturnText).
  function returnText(inp) {
    const pieces = [];
    let changed = false, captainSet = null;
    const tab = inp.table || [];
    const valid = e => e && e.on >= 0 && e.off >= 0;
    let count = 0;
    for (const e of tab) if (valid(e)) count++;
    const countOld = 0;
    if (count !== countOld) {
      changed = true;
      if (count > 3) pieces.push({ key: 'ret_subs_n', persons: [], n: count });
      else {
        const p = { key: ['', 'ret_sub1', 'ret_sub2', 'ret_sub3'][count], persons: [] };
        for (let k = 0; k < count; k++) {
          const e = tab[k] || { on: -1, off: -1 };
          const a = e.on >= 0 ? inp.name(e.on) : null;
          if (a == null) continue;
          p.persons[2 * k] = a;
          const b = e.off >= 0 ? inp.name(e.off) : null;
          if (b != null) p.persons[2 * k + 1] = b;
        }
        pieces.push(p);
      }
    }
    if (inp.capNow == null || inp.capNow < 0) {
      changed = true;
      captainSet = inp.first;
      pieces.push({ key: 'ret_capt_none', persons: [inp.first >= 0 ? inp.capName(inp.first) : null] });
    } else if (inp.capNow !== inp.capOld) {
      changed = true;
      pieces.push({ key: 'ret_capt', persons: [inp.capName(inp.capNow)] });
    }
    if (inp.list7Changed) { changed = true; pieces.push({ key: 'ret_tactics', persons: [] }); }
    else if (inp.setPiecesChanged) { changed = true; pieces.push({ key: 'ret_set_pieces', persons: [] }); }
    if (!pieces.length && inp.tacticsChanged) { changed = true; pieces.push({ key: 'ret_tactics', persons: [] }); }
    return { changed, pieces, captainSet };
  }
  // The box body as 005bdc60 makes it: the sentences joined as above, then
  // "\n\n" and the question. `t(key, vars)` is play-text.js t.
  function joinReturnText(info, t) {
    const word = n => (n >= 4 && n <= 11 ? t('num_' + n) : String(n));
    let s = '';
    for (const p of info.pieces) {
      const one = t(p.key, { persons: p.persons, n1: p.n != null ? word(p.n) : undefined });
      s = s ? s + '\n\n ' + one : one;
    }
    return s + '\n\n' + t('Do you want to keep these changes and return to the match?');
  }

  // P6-LOOK: the one icon of the list's second column (005c4e30's fill;
  // TACTIC_STATUS_BUTTON 00592f50 picks the picture by its state: 0
  // yellow_card, 1 two_yellows, 2 red_card, 3 slightly injured, 4 injured,
  // 5 sub_off, 6 sub_on, the tactics/ skin pictures of 00a9a3c0..00a9a660).
  // In the fill's order: sent off (with a booking two yellows, else red),
  // taken off, injured (or a knock), booked, brought on.
  function rowIcon(f) {
    if (f.sentOff) return f.booked ? 'two_yellows' : 'red_card';
    if (f.subOff) return 'sub_off';
    if (f.injured) return 'injured';
    if (f.knock) return 'slightly injured';
    if (f.booked) return 'yellow_card';
    if (f.subOn) return 'sub_on';
    return null;
  }
  // The pitch dots' label (P6-LOOK, t1/014): "Surname, I", the person's
  // +0x7a4 (frames.js pitchNames[1]); without it made from the name.
  function initialName(p) {
    if (p.initialName) return p.initialName;
    const sur = p.surname || '', parts = String(p.name || '').trim().split(/\s+/);
    if (sur && parts.length > 1 && parts[0] !== sur) return sur + ', ' + parts[0].charAt(0);
    return sur || p.pitchName || p.name || '';
  }

  const api = { create, formationSlots, slotsFromFrame, subRules, rowIcon, initialName, returnText, joinReturnText, SUB_MSG: MSG, COLS, ROWS, GK, DEFAULT_442 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMTacticsModel = api;
})(this);
