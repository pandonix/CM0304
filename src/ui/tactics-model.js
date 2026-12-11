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
  function create(team, opts) {
    opts = opts || {};
    const inMatch = !!opts.inMatch;
    const starters = team.players.slice(0, 11);
    const bench = team.bench.slice();
    const rows = starters.concat(bench).map((p, k) => ({
      id: p.id, num: p.num, name: p.name, pitchName: p.pitchName || p.surname || p.name, keeper: p.pos === 'GK' || k === 0,
      starter: k < 11, status: k < 11 ? 'starter' : (opts.used && opts.used.includes(p.id) ? 'used' : 'bench'),
      unavailable: !!(p.red || p.subbedOff || (opts.used && opts.used.includes(p.id))),
    }));
    // pitch places of the eleven: id -> slot
    const place = {};
    let slots = null;
    if (opts.slots) slots = starters.map(p => opts.slots[p.id] || null);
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
    starters.forEach((p, k) => { place[p.id] = Object.assign({}, slots[k]); });

    const st = {
      rows, place, tacticName: opts.tacticName || '', instructions: Object.assign({}, opts.instructions || {}),
      setPieces: Object.assign({}, opts.setPieces || {}), subs: [], swaps: 0, moved: 0,
    };
    const history = [];
    const snapshot = () => JSON.stringify({ rows: st.rows, place: st.place, tacticName: st.tacticName, instructions: st.instructions,
      setPieces: st.setPieces, subs: st.subs, swaps: st.swaps, moved: st.moved });
    const initial = snapshot();
    const push = () => history.push(snapshot());
    const row = id => st.rows.find(r => r.id === id);
    const subsLeft = () => (opts.subsLeft == null ? 3 : opts.subsLeft) - st.subs.length;

    // the eleven on the pitch now (ids, in list order of their places)
    function onPitch() { return Object.keys(st.place); }

    // Drag of row a's button onto row b's.
    function drop(aId, bId) {
      const a = row(aId), b = row(bId);
      if (!a || !b || a === b) return { ok: false, why: 'same' };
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
      return true;
    }
    const modified = () => snapshot() !== initial;
    // The changes to send, in the order the engine needs them.
    function changes(side) {
      const out = [];
      if (!modified()) return out;
      const was = JSON.parse(initial);
      if (inMatch) st.subs.forEach(s => out.push({ type: 'substitution', team: side, off: s.off, on: s.on }));
      else if (st.subs.length) out.push({ type: 'lineup', team: side, starters: st.rows.filter(r => st.place[r.id]).map(r => r.id),
        bench: st.rows.filter(r => !st.place[r.id]).map(r => r.id) });
      if (JSON.stringify(was.place) !== JSON.stringify(st.place) && (st.swaps || st.moved))
        out.push({ type: 'positions', team: side, tactic: st.tacticName, slots: onPitch().map(id => Object.assign({ id }, st.place[id])) });
      if (JSON.stringify(was.instructions) !== JSON.stringify(st.instructions) || JSON.stringify(was.setPieces) !== JSON.stringify(st.setPieces))
        out.push({ type: 'tactics', team: side, instructions: Object.assign({}, st.instructions), setPieces: Object.assign({}, st.setPieces) });
      return out;
    }
    return { state: st, row, onPitch, drop, move, quickLoad, setInstruction, undo, modified, changes, subsLeft, occupant,
      canUndo: () => history.length > 0, inMatch };
  }

  const api = { create, formationSlots, slotsFromFrame, COLS, ROWS, GK, DEFAULT_442 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMTacticsModel = api;
})(this);
