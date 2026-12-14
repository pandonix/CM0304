// Recorded-frames match driver: plays back a real match that the original
// engine played (tools/match-oracle/record_frames.py writes the recording;
// the page loads it as window.CM_MATCH_FRAMES). It speaks the same interface
// as mock-driver.js, so the screen cannot tell the two apart.
//
// What the recording gives is exact engine state per tick: positions, ball,
// holder, officials, people beside the pitch, score, clock, state bits, the
// teams' dot colours after the kit choice, names, shirt numbers, the turf
// inputs, and (V7) the engine's own commentary list, the MATCH_STATS team
// and player records, the incident list and the action-zone tables. An
// older recording without those falls back to commentary keys derived from
// the score and the slot owners.
//
// Time: one recorded frame per engine tick. How many ticks a real second
// shows, and when the match waits for the commentary bar, is pacing.js
// (P3-UI4, the original's match controller 0059ceb0 / 0059a880 / 0059d9f0):
// Full Match plays the 2D pitch at 8 ticks a second whatever the speed;
// the other watch modes fast-forward between highlights (800 ticks a second
// times the speed) and play each highlight on the pitch or at commentary
// pace, where every line holds the match for its time divided by the speed.
// Pacing only decides when the next frame is shown; the frames are the
// recording's. opts.rate (match seconds per real second) keeps a fixed
// rate instead (QA).
(function (root) {
  'use strict';
  const PC = typeof module !== 'undefined' && module.exports ? require('./pacing.js') : root.CMPacing;
  // The engine's incident rules (008eadd0's levels for the bar, P3-UI6):
  // under node the module, in a page the engine bundle's when it is loaded.
  function incidentRules() {
    try {
      if (typeof module !== 'undefined' && module.exports) return require('../core/incidents.js');
      if (root.CMEngineModules) return root.CMEngineModules.require('core/incidents.js');
    } catch (e) { /* recordings without the engine */ }
    return null;
  }

  const CLOCK_PER_MINUTE = 320;
  // advanceTicks' unit: the commentary view's rate between holds (pacing.js)
  const TICKS_PER_SECOND = 64;
  const S_FIRST_HALF = 0x40, S_SECOND_HALF = 0x80, S_FINISHED = 0x8000000;

  // P4-W4: the period of play from MATCH +0x6c8 (008d2340): 0 Kick Off, 1
  // Half Time, 2 First Half, 3 Second Half, 4..7 the same four in extra time,
  // 8 Penalties, 9 Abandoned, 10 Full Time. 0x10 normal time and 0x20 extra
  // time, each split by 0x1 (stopped: kick-off or half time) and 0x40 (first
  // half); neither of them: 0x20000 clear is the shoot-out, else 0x4 set is
  // abandoned, else full time. The header's period text (008d2390).
  const GOAL_TYPES = new Set(['goal', 'penalty', 'own_goal']);
  const incidentSide = x => (x.type === 'own_goal' ? 1 - x.team : x.team);
  function periodCode(state) {
    const f = state >>> 0;
    const firstBit = (~(f >>> 6)) & 1;        // 1 when 0x40 is clear
    if (f & 0x10) return f & 1 ? firstBit : firstBit | 2;
    if (f & 0x20) return f & 1 ? firstBit | 4 : firstBit | 6;
    if (!(f & 0x20000)) return 8;
    return f & 4 ? 9 : 10;
  }

  // Display height of a person from the byte the pitch controller reads
  // (0059ceb0): 1 -> 1.0, 0xfe -> 0, 0 or 0xff -> 0.5; other values keep the
  // last one (the controller leaves its double unchanged).
  function liftOf(b, prev) {
    if (b === 1) return 1;
    if (b === 0xfe) return 0;
    if (b === 0 || b === 0xff) return 0.5;
    return prev == null ? 0.5 : prev;
  }
  const rgbOf = c => [(c >>> 16) & 255, (c >>> 8) & 255, c & 255];

  // MATCH_PLAYER_STATS bytes (offset - 0x0c in a recorded row) behind each
  // panel column: the stat getter 008c1bf0 (column ids of panels.js).
  const PLAYER_BYTES = {
    pass_att: 0x32, pass_cmp: 0x33, key_passes: 0x34, tck_att: 0x35, tck_won: 0x36, key_tackles: 0x37,
    hea_att: 0x38, hea_won: 0x39, key_headers: 0x3a, assists: 0x14, shots: 0x12, on_target: 0x13,
    interceptions: 0x3b, runs: 0x15, offsides: 0x18, fouls: 0x16, fouled: 0x17, rating: 0x22, goals: 0x0e,
  };
  // Condition (008c1bc0): the signed byte +0x0d times 3 / 5, plus 40, kept to 1..100.
  function condition(raw) {
    const b = raw << 24 >> 24;
    const v = ((Math.trunc(b * 3 / 5) + 40) << 24) >> 24;
    return v > 100 ? 100 : v < 1 ? 1 : v;
  }
  // Name colour flags of an icon (00595c80, run when the commentary bar
  // changes): 4 (red) when the player is sent off (+0x1a) or has two
  // bookings (+0x19 == 2); 2 (yellow) for any other non-zero booking count.
  function cardFlags(pr) {
    if (!pr) return 0;
    const yellow = pr[0x19 - 0x0c], off = pr[0x1a - 0x0c];
    if (off || yellow === 2) return 4;
    return yellow ? 2 : 0;
  }
  // Team counts (record row: bytes +0x08..+0x19, then the shorts +0x1a..
  // +0x28) as the match stats panel reads them (005b2310).
  function teamStats(c) {
    return {
      shots: c[9], on_target: c[10], corners: c[11], free_kicks: c[12], throw_ins: c[13], fouls: c[14],
      offsides: c[15], yellow: c[16], red: c[17],
      crosses: [c[18], c[19]], passes: [c[20], c[21]], tackles: [c[22], c[23]], headers: [c[24], c[25]],
    };
  }
  // Action zones (00594810): labels from MATCH_STATS +0x78 / +0x8c / +0xa0
  // (008c25d0: a * 100 / sum truncated, the third 100 minus the others,
  // all 0 when nothing was counted), bars from each team's table k at
  // +0x2c + 0x14 k (008c36f0 / 008c26e0: home * 100 / (home + away),
  // 50 when both are 0). Period 1, 2: entries 1, 2; extra time: 3 + 4;
  // whole match: entry 0.
  function zonesOf(row, period) {
    const pick = (tab, k) => (period === 3 ? tab[k * 5 + 3] + tab[k * 5 + 4] : tab[k * 5 + (period === 4 ? 0 : period)]);
    const [, ms, ts] = row;
    const a = pick(ms, 0), b = pick(ms, 1), c = pick(ms, 2), sum = a + b + c;
    let play = [0, 0, 0];
    if (sum) {
      const pa = Math.trunc(a * 100 / sum), pb = Math.trunc(b * 100 / sum);
      play = [pa, pb, 100 - pa - pb];
    }
    const home = [1, 2, 3].map(k => {
      const h = pick(ts[0], k), w = pick(ts[1], k);
      return h === 0 && w === 0 ? 50 : Math.trunc(h * 100 / (h + w));
    });
    return { play, home };
  }
  // Incident kinds (MATCH_INCIDENT +6) the incident panel knows.
  const INCIDENT_TYPE = { 1: 'goal', 2: 'own_goal', 3: 'penalty', 4: 'missed_penalty', 5: 'red', 6: 'injury',
    7: 'shootout_scored', 8: 'shootout_missed' };

  function create(doc, opts) {
    opts = opts || {};
    const F = doc.frames;
    const nf = doc.frameFields.length, np = doc.personFields.length;
    const people = [];
    const hasEngine = Array.isArray(doc.events);
    const teams = doc.teams.map((t, side) => {
      const squad = t.squad.map(q => {
        const p = { id: 'p' + q.index, index: q.index, num: q.shirt, name: q.name || q.surname || String(q.shirt),
          surname: q.surname || q.name, pos: q.keeper ? 'GK' : '', rating: null, shots: 0, goals: 0, played: q.squad < 11, captain: false,
          uid: q.uid, fullName: !!q.fullName, nameSeed: q.nameSeed | 0, statsSlot: q.statsSlot == null ? -1 : q.statsSlot };
        // P4-W5: the icon's name (surname, or the reversed initial when
        // +0x784 is set: 00595770) and keeper colours, when recorded
        const pn = doc.pitchNames && doc.pitchNames[q.index];
        if (pn) p.pitchName = (p.fullName ? pn[1] : pn[0]) || null;
        // P6-LOOK: the tactics screen's pitch labels are always "Surname, I" (+0x7a4)
        if (pn && pn[1]) p.initialName = pn[1];
        if (doc.iconKits) p.iconKeeper = !!doc.iconKits[q.index];
        people[q.index] = p;
        return p;
      });
      // a team without a name in the recording: the Chinese UI's words
      // for home and away
      const name = t.name || (side ? '客队' : '主队');
      const cc = doc.commentaryColours && doc.commentaryColours[side];
      return {
        name, short: t.short || name,
        // Commentary colours: the team's pair in MATCH_STATS when recorded
        // (team stats +0x7c text, +0x84 background), else the dot colours.
        fg: rgbOf(cc && (cc.fg || cc.bg) ? cc.fg : t.kit.text), bg: rgbOf(cc && (cc.fg || cc.bg) ? cc.bg : t.kit.fill),
        kit: t.kit, gk: t.gk,
        players: squad.filter(p => p.played), bench: squad.filter(p => !p.played), squad,
      };
    });
    // Each person's fields as created, for reset() (a backward seek).
    const initial = people.map(p => (p ? Object.assign({}, p) : null));
    // Player-stats slot -> person, by the uid each slot holds.
    const bySlot = [0, 1].map(side => {
      const m = {};
      teams[side].squad.forEach(p => { if (p.statsSlot >= 0) m[p.statsSlot] = p; });
      ((doc.statsSlots || [])[side] || []).forEach((uid, k) => { if (m[k] == null) { const p = teams[side].squad.find(q => q.uid === uid); if (p) m[k] = p; } });
      return m;
    });

    const listeners = {};
    const emit = (type, payload) => (listeners[type] || []).forEach(fn => fn(payload));
    const fx = doc.turf || {};
    // The overview's fixture box (005a4ff0) as data; panels.js words it.
    // A recording with the MATCH_STATS fields (doc.fixture, frames.js
    // fixtureOf) gives the date, weather, stadium and competition records
    // and the attendance; names of the competition and stadium records are
    // not in the world (open: the save database's tables), so they come
    // from doc.meta when a tool put them there, else from the page
    // (opts.fixtureNames, P7-L: the world compared with node stays as it
    // is). Older recordings keep the
    // crowd from MATCH_STADIUM and no rules.
    const DF = doc.fixture || null;
    function fixtureOf() {
      const names = (doc.meta && doc.meta.fixtureNames) || (opts && opts.fixtureNames) || {};
      const out = {
        competition: names.competition || '', competitionShort: names.competitionShort || names.competition || '',
        siDate: DF ? DF.date : doc.siDate, referee: doc.referee || '', venue: names.stadium || '', city: names.city || '',
        attendance: DF ? null : doc.crowd, condition: fx.condition, covered: fx.covered, capacity: fx.capacity, temperature: fx.temperature,
      };
      if (DF) {
        Object.assign(out, {
          crowd: DF.attendance, weatherRaw: DF.weather, hasStadium: DF.stadium != null, hasReferee: DF.referee,
          competitionId: DF.competition, stadiumId: DF.stadium,
          // the bottom bar's buttons (00599540 / 0059b920, from the session's
          // message 0xf, 00594f10): latest scores only when the session plays
          // other matches (MATCH_SERVER_GAME vf19 0042a160), the league
          // table only for a league or group stage (vf18 0042ba60: stage
          // +0x4c >= 0 and the stage a league, or a group stage with group
          // +0x4d in range). One match is played here, and the stage kinds
          // are database records the world lacks: a stage with group -1 and
          // a round (+0x4e) is read as a league stage.
          otherMatches: false,
          leagueStage: DF.stage >= 0 && DF.group === -1 && DF.round >= 0,
        });
      }
      return out;
    }
    // Attendance (005a4ff0): written when MATCH_STATS +0x58 is not 0, except
    // while MATCH +0x6c8 has both 0x40 (first half) and 0x10 set, so it shows
    // from the second half on; until then the cell keeps its "-".
    function showAttendance(state) {
      if (!DF) return;
      if (DF.attendance && (state & 0x50) !== 0x50) st.fixture.attendance = DF.attendance;
    }
    // The commentary bar's possession (0059a470 / 0059a880): 100 -
    // trunc(MATCH +0x427a4 / 100) for the home side while the match runs;
    // at full time (0059c550 / 00598b10 state 5) the whole match's share
    // from each team's +0x2c (home * 100 / (home + away), 50 when both are
    // 0) under the label "Possession".
    const PO = doc.possession || [], CP = doc.captains || [];
    const blank = () => ({ shots: 0, on_target: 0, corners: 0, free_kicks: 0, throw_ins: 0, fouls: 0, offsides: 0, yellow: 0, red: 0,
      possession: 50, passes: [0, 0], crosses: [0, 0], tackles: [0, 0], headers: [0, 0] });
    const st = {
      time: 0, half: 0, running: false, speed: 1, mode: 0, view: 1, finished: false,
      score: [0, 0], incidents: [], report: [], last5: [50, 50], last5Label: null,
      stats: [blank(), blank()],
      fixture: fixtureOf(),
      halfTimeScore: null, zones: { play: [0, 0, 0], home: [50, 50, 50] }, latest: [], table: [], tableZones: {},
      period: 0, etScore: null, pens: null,
      recorded: { source: doc.source, frames: F.length, check: doc.check, saveCheck: doc.saveCheck || null, events: hasEngine ? doc.events.length : 0 },
    };

    // Slot owners (22 pitch slots -> person index) as of a frame index.
    const lineup = doc.lineup || [];
    const owners = new Array(22).fill(-1);
    let lineupAt = 0;
    const active = [0, 1].map(s => teams[s].players.slice(0, 11));
    // Slots follow the tactic roles, so a reshuffle moves people between
    // slots without anyone coming on; only people new to the pitch (or gone
    // from it) after a tick's changes make incidents.
    function applyLineup(tick) {
      if (lineupAt >= lineup.length || lineup[lineupAt][0] > tick) return;
      const before = owners.slice();
      while (lineupAt < lineup.length && lineup[lineupAt][0] <= tick) {
        const [, slot, who] = lineup[lineupAt++];
        owners[slot] = who;
        active[slot < 11 ? 0 : 1][slot % 11] = who >= 0 ? people[who] : null;
      }
      if (tick === 0) return;
      for (let side = 0; side < 2; side++) {
        const was = new Set(before.slice(11 * side, 11 * side + 11).filter(i => i >= 0));
        const now = new Set(owners.slice(11 * side, 11 * side + 11).filter(i => i >= 0));
        const on = [...now].filter(i => !was.has(i)).map(i => people[i]);
        const off = [...was].filter(i => !now.has(i)).map(i => people[i]);
        on.forEach((p, j) => {
          const o = off[j];
          p.played = true; p.used = true;
          if (o) o.subbedOff = true;
          emit('incident', { type: 'substitution', team: side, minute: Math.floor(st.time / 60) + 1, player: p.name, player2: o ? o.name : null });
          if (!hasEngine) say('EVENT_SUBSTITUTION', side, { p1: p.surname, p2: o ? o.surname : '' });
        });
      }
    }
    // The people beside the pitch as of a tick (recorded when they change).
    const sideline = doc.sideline || [];
    let sidelineAt = -1;
    function sidelineFor(tick) {
      while (sidelineAt + 1 < sideline.length && sideline[sidelineAt + 1][0] <= tick) sidelineAt++;
      return sidelineAt >= 0 ? sideline[sidelineAt][1] : [];
    }
    // P4-W5: the referee's last call as of a tick ([call tick, kind], from
    // doc.refCalls rows [tick, call tick, kind]); the pitch raises the
    // offside flag from it (0059d9f0, renderer.js).
    const RC = doc.refCalls || [];
    function refCallAt(tick) {
      let lo = 0, hi = RC.length - 1, at = -1;
      while (lo <= hi) { const mid = (lo + hi) >> 1; if (RC[mid][0] <= tick) { at = mid; lo = mid + 1; } else hi = mid - 1; }
      return at >= 0 ? [RC[at][1], RC[at][2]] : null;
    }
    // Squad members who have left the pitch (substituted, sent off): the
    // icon list holds the whole squad (00595770), so they stay drawn where
    // the engine puts them.
    const gone = doc.gone || [];
    let goneAt = -1;
    function goneFor(tick) {
      while (goneAt + 1 < gone.length && gone[goneAt + 1][0] <= tick) goneAt++;
      return goneAt >= 0 ? gone[goneAt][1] : [];
    }

    // A quiet catch-up (a seek) keeps its commentary in the report and shows
    // only the last line once it gets there.
    let quiet = false, quietLast = null;
    function commentary(ev) {
      if (quiet) quietLast = ev; else emit('commentary', ev);
    }
    function say(key, side, args) {
      const ev = { key, team: side, variant: 0, args: args || {}, time: st.time };
      st.report.push(ev);
      commentary(ev);
    }

    // ------------------------------------------- engine commentary ---
    // A record: [id, variant, tick, time, slot1, side1, slot2, side2, value,
    // byte, person1, person2]. 008ecb60 names a person in full when his
    // +0x784 is set or (his +8 - the record's tick) % 5 == 0, else by
    // surname.
    const EV = doc.events || [];
    let evAt = 0;
    const nameFor = (pi, tick) => {
      const p = pi >= 0 ? people[pi] : null;
      if (!p) return '';
      return p.fullName || (p.nameSeed - tick) % 5 === 0 ? p.name : p.surname;
    };
    // <c> / <C>: the competition (008ecb60 binds MATCH +0x18 as
    // <%comp#1-short>); its name, when the page knows it, is the fixture
    // box's (doc.meta.fixtureNames), else empty as in the Unicorn runs
    const FN = (doc.meta && doc.meta.fixtureNames) || (opts && opts.fixtureNames) || {};
    const compShort = FN.competitionShort || FN.competition || '';
    function engineEvent(r, index) {
      const [id, variant, tick, , , side1, , side2, value, byte, p1, p2] = r;
      const t1 = side1 === 0 || side1 === 1 ? teams[side1] : null, t2 = side2 === 0 || side2 === 1 ? teams[side2] : null;
      return {
        code: id, variant, team: side1 === 0 ? 0 : 1, side1, side2, tick, byte, index, people: [r[4], r[5], r[6], r[7]],
        time: st.time,
        args: { p1: nameFor(p1, tick), p2: nameFor(p2, tick), t: t1 ? t1.short : '', t2: t2 ? t2.short : '', value, c: compShort, C: compShort,
          ...(r.length > 12 ? { fm: r[12] } : {}) },          // P7-T2 ?text=js: the <fm> text (frames.js)
      };
    }
    function emitEvents(tick) {
      while (evAt < EV.length && EV[evAt][2] <= tick) {
        const ev = engineEvent(EV[evAt], evAt);
        evAt++;
        st.report.push(ev);
        commentary(ev);
      }
    }

    // ---------------------------------------------- engine statistics ---
    const TS = doc.teamStats || [], PS = doc.playerStats || [], IN = doc.incidents || [], ZN = doc.zones || [];
    const at = { ts: 0, ps: 0, inc: 0, zn: 0, po: 0, cp: 0 };
    function lastFive(v) {
      const h = 100 - Math.trunc(v / 100);
      return [h, 100 - h];
    }
    // "(c)" goes with the player whose record slot is the team's +0x88 (005b4570)
    function setCaptain(side, slot) {
      teams[side].squad.forEach(p => { p.captain = p.statsSlot >= 0 && p.statsSlot === slot; });
    }
    const statsRow = [{}, {}];
    const nameOfSlot = (side, slot) => { const p = bySlot[side] && bySlot[side][slot]; return p ? p.name : ''; };
    function applyStats(tick) {
      while (at.ts < TS.length && TS[at.ts][0] <= tick) { const [, side, c] = TS[at.ts++]; Object.assign(st.stats[side], teamStats(c)); }
      while (at.ps < PS.length && PS[at.ps][0] <= tick) {
        const [, side, slot, pr] = PS[at.ps++];
        statsRow[side][slot] = pr;
        const p = bySlot[side][slot];
        if (!p) continue;
        for (const k in PLAYER_BYTES) p[k] = pr[PLAYER_BYTES[k] - 0x0c];
        p.condition = condition(pr[0x0d - 0x0c]);
        p.yellow = pr[0x19 - 0x0c]; p.red = pr[0x1a - 0x0c] ? 1 : 0;
        p.cardFlags = cardFlags(pr);
      }
      let changed = false;
      while (at.inc < IN.length && IN[at.inc][0] <= tick) { changed = true; at.inc++; }
      if (changed) {
        const list = IN[at.inc - 1][1];
        const before = st.incidents.length;
        st.incidents = list.filter(i => INCIDENT_TYPE[i[2]]).map(i => ({
          type: INCIDENT_TYPE[i[2]], team: i[0], minute: i[4], step: i[3], player: nameOfSlot(i[0], i[1]) }));
        st.incidents.slice(before).forEach(inc => emit('incident', inc));
      }
      while (at.zn < ZN.length && ZN[at.zn][0] <= tick) at.zn++;
      if (at.zn) st.zones = zonesOf(ZN[at.zn - 1], st.half >= 3 ? 3 : st.half === 2 ? 2 : 1);
      let po = null;
      while (at.po < PO.length && PO[at.po][0] <= tick) po = PO[at.po++][1];
      if (po !== null) st.last5 = lastFive(po);
      while (at.cp < CP.length && CP[at.cp][0] <= tick) { const [, side, slot] = CP[at.cp++]; setCaptain(side, slot); }
    }
    // Full time: the whole match's possession (+0x2c of each team's stats).
    function finalPossession() {
      if (!ZN.length) return;
      const tz = ZN[ZN.length - 1][2], h = tz[0][0], a = tz[1][0];
      const v = h + a === 0 ? 50 : Math.trunc(h * 100 / (h + a));
      st.last5 = [v, 100 - v];
      st.last5Label = 'Possession';
    }

    let cur = 0;                       // frame index shown
    let pos = 0;                       // fractional tick cursor
    const frameAt = (i, k) => F[i][k];
    function step(i) {
      const row = F[i];
      const clock = row[1], state = row[2] >>> 0;
      st.time = clock * 60 / CLOCK_PER_MINUTE;
      applyLineup(i === 0 ? 0 : row[0]);
      if (hasEngine) { applyStats(row[0]); emitEvents(row[0]); }
      else if (i === 0) say('EVENT_KICK_OFF', 0, { t: teams[0].name });
      showAttendance(state);
      const half = state & S_SECOND_HALF ? 2 : state & S_FIRST_HALF ? 1 : st.half;
      if (half === 2 && st.half === 1 && !st.halfTimeScore) { st.halfTimeScore = st.score.slice(); if (!hasEngine) say('EVENT_HALF_TIME_WHISTLE', 0, {}); }
      st.half = half;
      // P4-W4: the period (008d2340). From the extra-time kick-off on,
      // MATCH_STATS +0x6e / +0x74 hold the running score with the extra-time
      // goals (set to the score at 90 at the ET kick-off; +0x6c / +0x72, the
      // frame's score, stay at the 90-minute score): counted here from the
      // goal records (goal, penalty, own goal for the other side). From the
      // shoot-out on, +0x6f / +0x75: the shoot-out goals of each side (0 when
      // it starts). Both seen in the engine's MATCH_STATS over whole matches
      // (222-450 extra time, Arsenal-2826 extra time and a shoot-out).
      const period = periodCode(state);
      if (period >= 4 && period <= 7 && !st.etScore) st.etScore = [0, 0];
      if (st.etScore) st.etScore = [0, 1].map(s => st.incidents.filter(x => incidentSide(x) === s && GOAL_TYPES.has(x.type)).length);
      if (period === 8 && !st.pens) st.pens = [0, 0];
      if (st.pens) st.pens = [0, 1].map(s => st.incidents.filter(x => x.type === 'shootout_scored' && x.team === s).length);
      st.period = period;
      for (let s = 0; s < 2; s++) {
        const g = row[3 + s];
        while (st.score[s] < g) {
          st.score[s]++;
          if (!hasEngine) {
            st.stats[s].shots++; st.stats[s].on_target++;
            const inc = { type: 'goal', team: s, minute: Math.floor(st.time / 60) + 1, player: null };
            st.incidents.push(inc); emit('incident', inc);
            say('EVENT_GOAL_SCORED', s, { tc: teams[s].short });
          }
        }
      }
      // P4-W4: the score box (0059a880 'hgls' / 'agls') reads MATCH_TEAM
      // +0x4ac, which is the frame's +0x6c / +0x72 in normal time but goes
      // back down when a goal is ruled out (Juventus-20221230-2212, ticks
      // 26150 -> 26174) and counts the extra-time goals (+0x6e / +0x74)
      // from the extra-time kick-off on. score90: +0x6c / +0x72 itself (the
      // half-time line's "FT").
      st.score90 = [row[3], row[4]];
      if (st.etScore) st.score = st.etScore.slice();
      else for (let s = 0; s < 2; s++) if (st.score[s] > row[3 + s]) st.score[s] = row[3 + s];
      if ((state & S_FINISHED || i === F.length - 1) && !st.finished) {
        st.finished = true; st.running = false;
        if (hasEngine) {
          // Player of the match (MATCH_STATS +0xd0, a person uid) is known at full time.
          teams.forEach(t => t.squad.forEach(p => { p.mom = doc.playerOfMatch != null && p.uid === doc.playerOfMatch; }));
          if (at.zn) st.zones = zonesOf(ZN[ZN.length - 1], 4);
          finalPossession();
        } else say('EVENT_FINAL_WHISTLE', 0, {});
        emit('state', st);
      }
    }
    let started = false;
    function start() { if (!started) { started = true; step(0); } }
    // opts.ensure(n): a live source (engine-driver.js) makes sure at least
    // n frames exist, or that its match has ended, before they are read.
    // A source that makes frames elsewhere (the engine in a Web Worker)
    // cannot wait: it asks for them and gives opts.limit(), the last frame
    // index that may be shown now (not the newest frame while the match
    // goes on, so the end of the recording is not taken for full time).
    const ensure = opts.ensure || (() => {});
    const limit = opts.limit || (() => F.length - 1);
    // P3-UI6: a live source also gives the last frame the session's lists
    // are final for (opts.settled; opts.ensureSettled(n) makes it reach n -
    // 1 where the source can wait): paced play with the lists takes its
    // decisions (views, stretches, quiet ticks) no further.
    const ensureSettled = opts.ensureSettled || (() => {});
    const settledTo = opts.settled || limit;
    function goTo(i) {
      ensure(i + 2);
      i = Math.max(0, Math.min(limit(), i));
      start();
      if (cur < i) { barJump = true; stretch = null; }
      while (cur < i) step(++cur);
    }
    // While frames are still on their way, time does not run ahead of them.
    function hold() { if (opts.limit && pos > cur + 1) pos = cur + 1; }
    // Advance by a match-time delta in seconds (the mock's unit): clock
    // units, one per tick while the clock runs.
    function advance(dt) {
      if (st.finished) return;
      pos += dt * CLOCK_PER_MINUTE / 60;
      goTo(Math.floor(pos));
      hold();
      emit('tick', st);
    }
    // Advance by real time at the live rate (ticks, not clock units).
    function advanceTicks(n) {
      if (st.finished) return;
      pos += n;
      goTo(Math.floor(pos));
      hold();
      emit('tick', st);
    }
    // Step towards frame i for at most budgetMs (checked every 32 frames),
    // then show where it got: the chunked seek of engine-driver.js. True
    // once frame i (or the last frame that may be shown) is reached.
    // quietly: commentary on the way is not shown line by line (see
    // commentary()); the last line comes once frame i is reached.
    function catchUp(i, budgetMs, quietly) {
      const t0 = nowMs();
      start();
      i = Math.max(0, Math.min(limit(), i));
      if (cur < i) { barJump = true; stretch = null; }
      quiet = !!quietly;
      try {
        while (cur < i) {
          step(++cur);
          if ((cur & 31) === 0 && nowMs() - t0 > budgetMs) break;
        }
      } finally { quiet = false; }
      pos = cur;
      const done = cur >= i;
      if (done && quietLast) { const ev = quietLast; quietLast = null; emit('commentary', ev); }
      emit('tick', st);
      return done;
    }
    // Back to before the first frame (P3-UI3, a backward seek): every value
    // derived from the frames shown so far goes back to how create() made
    // it, in the same objects (the screen holds st, the teams and their
    // people). The rows are kept; stepping again rebuilds the same state.
    // info (for the screen's own lists, see match-screen.js 'rewind'):
    // { clock } the clock the seek is going back to.
    function reset(info) {
      people.forEach((p, i) => {
        if (!p) return;
        for (const k of Object.keys(p)) if (!(k in initial[i])) delete p[k];
        Object.assign(p, initial[i]);
      });
      owners.fill(-1);
      lineupAt = 0;
      for (let s = 0; s < 2; s++) { const a = active[s], b = teams[s].players.slice(0, 11); a.length = 0; a.push(...b); }
      sidelineAt = -1; goneAt = -1;
      quiet = false; quietLast = null;
      evAt = 0;
      at.ts = 0; at.ps = 0; at.inc = 0; at.zn = 0; at.po = 0; at.cp = 0;
      statsRow[0] = {}; statsRow[1] = {};
      cur = 0; pos = 0; started = false;
      incAt = 0; pacer.restart();
      lifts.fill(null);
      if (snd) { snd.reset(); snd.stopAll(); if (st.running) snd.background(); }
      bar.reset(); barJump = true; keyDone = null; stretch = null;
      rpl = null; viewer = null; replayedTo = null;
      Object.assign(st, { time: 0, half: 0, finished: false, score: [0, 0], incidents: [], last5: [50, 50], last5Label: null,
        stats: [blank(), blank()], halfTimeScore: null, zones: { play: [0, 0, 0], home: [50, 50, 50] }, latest: [],
        period: 0, etScore: null, pens: null });
      if (DF) st.fixture.attendance = null;
      st.report.length = 0;
      emit('rewind', info || {});
      // the first frame again, its commentary held back as in a quiet
      // catch-up (the seek shows the last line once it gets there), so the
      // screen does not read out the kick-off on its way back
      if (F.length) {
        quiet = true;
        try { started = true; step(0); } finally { quiet = false; }
      }
    }
    // Jump to the first frame whose clock reaches `seconds` of match time;
    // an earlier time than the frame shown starts again from the first
    // frame (reset) and steps there.
    function seek(seconds) {
      const want = seconds * CLOCK_PER_MINUTE / 60;
      if (started && F.length && want < F[cur][1]) {
        reset({ clock: want });
        // this seek steps aloud: the line held back by reset comes first
        if (quietLast) { const ev = quietLast; quietLast = null; emit('commentary', ev); }
      }
      let i = cur;
      ensure(i + 2);
      while (i < F.length - 1 && F[i][1] < want) { i++; ensure(i + 2); }
      goTo(i);
      pos = cur;
      emit('tick', st);
    }

    const lifts = new Array(25).fill(null);
    function person(i, k) {
      const o = nf + k * np, row = F[i];
      lifts[k] = liftOf(row[o + 3], lifts[k]);
      const p = { x: row[o], y: row[o + 1], heading: row[o + 2], lift: lifts[k] };
      let label = np > 4 ? row[o + 4] | 0 : 0;
      if (k < 22 && owners[k] >= 0) label |= people[owners[k]].cardFlags | 0;
      if (label) p.label = label;
      return p;
    }

    // ------------------------------------------------------- pacing ---
    // The watch mode's view at a tick. With the engine's highlight lists
    // (doc.highlights, the session's builder in the engine worker, P3-UI5)
    // as the original's session chooses it (pacing.js sessionView);
    // otherwise from the stand-in highlights (pacing.js incidents, from the
    // commentary events as far as they have come; level(ev) is set by the
    // screen).
    const pacer = PC.create({ speed: st.speed });
    let level = opts.level || null, busy = null, barSettled = null;
    let incs = [], incFrom = 0, incAt = 0;
    function refreshIncidents() {
      if (!level || incFrom >= EV.length) return;
      // the last window may still grow: build again from its first event
      let from = incFrom;
      if (incs.length) {
        const lastStart = incs[incs.length - 1].start;
        incs.pop();
        while (from > 0 && EV[from - 1][2] >= lastStart) from--;
      }
      incs = incs.concat(PC.incidents(EV.slice(from), level));
      incFrom = EV.length;
      if (incAt > incs.length) incAt = 0;
    }
    function incidentAt(t) {
      refreshIncidents();
      if (incAt >= incs.length || (incs[incAt] && incs[incAt].start > t)) incAt = 0;
      while (incAt < incs.length && incs[incAt].end < t) incAt++;
      const inc = incs[incAt];
      return inc && inc.start <= t && t <= inc.end ? inc : null;
    }
    // The session's lists, rebuilt when the rows change (rows are replaced,
    // never changed in place).
    const hasLists = () => Array.isArray(doc.highlights);
    let hlRows = null, hlSeen = [], lists = null;
    function sessionLists() {
      const rows = doc.highlights;
      let same = rows === hlRows && rows.length === hlSeen.length;
      for (let i = 0; same && i < rows.length; i++) if (rows[i] !== hlSeen[i]) same = false;
      if (!same) { hlRows = rows; hlSeen = rows.slice(); lists = PC.listsOf(rows); }
      return lists;
    }
    // After the key event's last line a COMMENTARY highlight runs on FAST
    // (+0x2cc9): the highlight it was for.
    let keyDone = null;
    const sameInc = (a, b) => !!a && !!b && a.start === b.start && a.startIdx === b.startIdx && a.endIdx === b.endIdx;
    function sessionAt(t) {
      const mode = st.mode | 0;
      const inc = PC.current(sessionLists()[mode] || [], t);
      const v = PC.sessionView(mode, inc, t);
      if (v.view === PC.VIEW.COMMENTARY && keyDone && sameInc(keyDone, inc)) return Object.assign({}, v, { view: PC.VIEW.FAST, until: v.inc.end < 0 ? Infinity : v.inc.end });
      return v;
    }
    function viewAt(t) {
      if (hasLists()) return sessionAt(t).view;
      return st.mode ? PC.viewFor(st.mode, incidentAt(t)) : PC.VIEW.PITCH;
    }
    // One frame on, as the pacer asks: false while the next frame may not
    // be shown yet. Commentary passed while fast-forwarding is not read
    // out (the bar skips it, 0059a880 mode 2), only kept for the report.
    function stepOne() {
      ensure(cur + 2);
      const gate = hasLists();
      if (gate) ensureSettled(cur + 2);
      if (cur >= (gate ? Math.min(limit(), settledTo()) : limit()) || st.finished) return false;
      if (stretch && stretchOn() && F[cur][0] >= syncStretch(stretch).until) return false;   // 0059ceb0: not past the stretch
      start();
      const fast = pacer.view === PC.VIEW.FAST;
      if (fast) quiet = true;
      try { step(++cur); } finally { if (fast) { quiet = false; quietLast = null; } }
      pos = cur;
      return true;
    }
    // Per-frame flags from the engine worker (`quiet` rows, P3-UI5/UI6):
    // bit 0 the engine's half of the quiet-tick rule, bit 1 MATCH +0x6cc
    // (a goal was scored in the tick just played), bit 2 a restart pending
    // (008d68c0 with 1), bit 3 the 2D line-timer test (pending, no kick
    // under way: not 008d1df0, 008d1ce0 or +0x42414). Recordings without
    // the rows: all clear.
    const QT = () => doc.quiet || [];
    const flagsAt = i => QT()[i] | 0;

    // ----------------------------------------- the commentary bar ---
    // P3-UI6: with the screen's texts (pacing.setBar) the bar is the
    // controller's (pacing.js createBar): it runs at each update after the
    // step, takes lines and records by its own index and timers, sets the
    // hold in the commentary view, and ends a commentary highlight after its
    // key record (FAST). The screen draws what it takes ('bar' events).
    // Without them (tests, the mock) the screen's own queue and lineShown().
    const bar = PC.createBar();
    let barIo = null, barJump = false, decisionLog = null;
    const IR = incidentRules();
    // 008eadd0 with no previous record and no earlier highlight: level 6 or
    // more depends on the code alone (goals; outcomes 6..9)
    const level6 = code => (IR ? IR.goalEvent(code) === 1 || [6, 7, 8, 9].includes(IR.outcome(code)) : false);
    const barActive = () => !!barIo && hasEngine && !opts.rate;
    function barCtx(view) {
      const row = F[cur], t = row[0];
      let inc = null;
      if (stretch && stretchOn()) inc = stretch.inc;
      else if (hasLists()) {
        const v = sessionAt(t);
        if (v.inc && t >= v.inc.start) inc = v.inc;
      }
      const fl = flagsAt(cur);
      const keyRec = inc && EV[inc.endIdx] && EV[inc.endIdx][0] === inc.keyId ? EV[inc.endIdx] : null;
      return {
        view, tick: t, mode: st.mode | 0, records: EV,
        inc: inc && { startIdx: inc.startIdx, endIdx: inc.endIdx, keyTick: inc.keyTick, first: EV[inc.startIdx] || null, key: keyRec },
        outOfPlay: ((row[2] >>> 0) & 0x200) === 0, goalJump: (fl & 2) !== 0, restartPending: (fl & 4) !== 0, restartLine: (fl & 8) !== 0,
        speed: st.speed, silent: barIo.silent, format: barIo.format, level6,
      };
    }
    // The record at index i as the screen formats it (engineEvent).
    const eventAt = i => (EV[i] ? engineEvent(EV[i], i) : null);
    // 0059a880 at the end of an update
    function barUpdate(view, now) {
      if (!barActive() || !F.length) return false;
      if (barJump) {
        barJump = false;
        if (bar.jump(barCtx(view))) emit('bar', { type: 'clear' });
      }
      const c = barCtx(view);
      const a = bar.update(now, c);
      if (a.clear) emit('bar', { type: 'clear' });
      if (a.line) {
        if (decisionLog) decisionLog.push(['b', c.tick, c.view, a.line.index, a.line.line, a.line.lineMs, a.line.clearMs, a.line.key ? 1 : 0, a.fast ? 1 : 0]);
        emit('bar', Object.assign({ type: 'line', ev: eventAt(a.line.index), tick: c.tick, fast: a.fast, flag3: bar.state.flag3, at: now }, a.line));
        // 0059a880: in the commentary view below speed 3.0, the record's two sounds
        if (snd && c.view === PC.VIEW.COMMENTARY && st.speed < 3 && EV[a.line.index]) snd.line(EV[a.line.index]);
      }
      if (a.step != null) pacer.hold(now, a.step);
      if (a.fast) {
        // 00596cb0 with 2: the rest of the stretch fast-forward
        if (stretch && stretchOn()) { stretch.view = PC.VIEW.FAST; stretch.until = maxOf(stretch); }
        else keyDone = sessionAt(c.tick).inc;
      }
      return a.busy;
    }
    // ------------------------------------- the controller's stretches ---
    // P3-UI6 (with the bar and the session's lists): the controller plays
    // a stretch at a time (pacing.js stretchMax / extendStretch). It asks
    // the session (005ae9c0, sessionView) for a view, the tick it lasts to
    // and the highlight (the current one or the next, +0x2d1c); it steps
    // no further than that tick (0059ceb0); there, outside Full Match and
    // below the most (005acfb0), the stretch is drawn out by 8 or 16 ticks
    // or the rest up to the most is fast-forward (0059b290 with 00596160);
    // a commentary stretch waits for the bar to take what it still has, a
    // fast-forward one for the bar to clear; then it asks again. The key
    // record's last line in the commentary view also turns the rest of the
    // stretch, up to the most, to fast-forward (0059a880).
    let stretch = null;
    const stretchOn = () => barActive() && hasLists();
    function findInc(list, inc) {
      if (!inc) return null;
      for (const x of list) if (sameInc(x, inc)) return x;
      return null;
    }
    // 005acfb0 with the lists as they are now (a later highlight only
    // starts past the ticks the screen may take decisions at)
    function maxOf(sx) {
      const list = sessionLists()[sx.mode] || [];
      return PC.stretchMax(sx.mode, list, sx.inside ? findInc(list, sx.inc) : null, sx.until0);
    }
    function askSession(t) {
      const mode = st.mode | 0;
      const list = sessionLists()[mode] || [];
      const inc = PC.current(list, t);
      const v = PC.sessionView(mode, inc, t);
      const inside = !!inc && t >= inc.start;
      stretch = { view: v.view, until: v.until, until0: v.until, inc: inc || null, inside, mode, from: t,
        span: inside ? 0 : mode ? 480 : 240 };
      if (decisionLog) decisionLog.push(['a', t, mode, v.view, v.until, maxOf(stretch), inc ? inc.startIdx : -1, inc ? inc.endIdx : -1]);
    }
    // Outside a highlight the stretch lasts to the next one's start or
    // `span` ticks, and its highlight is that next one: both from the
    // lists as they are now, since the next highlight may not be known
    // when the stretch is asked for (it only starts past the ticks the
    // screen may take decisions at, so this changes nothing the screen
    // has done).
    function syncStretch(sx) {
      if (!sx || sx.inside) return sx;
      const next = PC.current(sessionLists()[sx.mode] || [], sx.from);
      sx.inc = next || null;
      sx.until = sx.until0 = Math.min(next ? next.start : Infinity, sx.from + sx.span);
      return sx;
    }
    function extCtx(sx, t) {
      const b = bar.state, inc = sx.inc, row = F[cur];
      return { view: sx.view, mode: sx.mode, tick: t, inc: inc && { start: inc.start, end: inc.end, startIdx: inc.startIdx, keyTick: inc.keyTick },
        shown: b.shown, line: b.line, lines: b.lines, keyDone: b.keyDone, first: b.first,
        outOfPlay: ((row[2] >>> 0) & 0x200) === 0, state: row[2] >>> 0, stopped: (flagsAt(cur) & 16) !== 0,
        sound: snd ? () => snd.check() : null };
    }
    // 0059b290: true once the stretch is done
    function stretchDone(now) {
      const sx = stretch, t = F[cur][0];
      const max = maxOf(sx);
      if (sx.view !== PC.VIEW.FAST && sx.mode && t === sx.until && sx.until < max) {
        const ext = PC.extendStretch(extCtx(sx, t));
        if (decisionLog) decisionLog.push(['x', t, sx.view, ext, max, sx.mode, sx.until0, sx.inc ? sx.inc.startIdx : -1, sx.inc ? sx.inc.endIdx : -1]);
        if (ext) sx.until = Math.min(sx.until + ext, max);
        else { sx.view = PC.VIEW.FAST; sx.until = max; }
      }
      if (t < sx.until) return false;
      if (decisionLog && !sx.inside && !sx.logged) { sx.logged = true; decisionLog.push(['o', sx.from, sx.mode, sx.until, sx.inc ? sx.inc.startIdx : -1, sx.inc ? sx.inc.endIdx : -1]); }
      if (sx.view === PC.VIEW.FAST && bar.state.shown && !bar.clearDue(now)) return false;
      if (sx.view === PC.VIEW.COMMENTARY && bar.more(barCtx(sx.view)) && barUpdate(sx.view, now)) return false;
      return true;
    }
    // The view of the update beginning now (the pacer's io.stretch).
    function stretchView(now) {
      if (!F.length) return PC.VIEW.PITCH;
      // a decision at this frame waits for the lists to be final there
      ensureSettled(cur + 1);
      // until the session has answered, the controller keeps the view it
      // has: at first the one its constructor sets (0059e310: +0x2cc8 = 2,
      // fast-forward, with +0x2c94 = 0 so it does not step), i.e. the
      // pacer's initial view; after a seek the one before it
      if (settledTo() < cur) return stretch ? stretch.view : pacer.view;
      syncStretch(stretch);
      if (!stretch || stretchDone(now)) {
        // 0059dce0: at a stretch's end a goal may be replayed first
        if (stretch && goalReplay(now)) return PC.VIEW.PITCH;
        askSession(F[cur][0]);
        // 0059c1d0: the bar at once, and the update right away
        barUpdate(stretch.view, now);
      }
      return stretch.view;
    }
    const stretchWaiting = () => !!stretch && stretchOn() && F.length > 0 && F[cur][0] >= stretch.until;

    // 0059ceb0's loop: after a PITCH step, step on through a quiet tick.
    function quietNow() {
      if (!hasLists() || cur + 1 >= F.length) return false;
      const t = F[cur][0];
      const v = stretch && stretchOn() ? { view: stretch.view, until: stretch.until, inc: stretch.inc } : sessionAt(t);
      if (v.view !== PC.VIEW.PITCH) return false;
      const settledBar = barActive() ? bar.settled(barCtx(PC.VIEW.PITCH)) : barSettled ? !!barSettled(t) : true;
      const o = { quiet: (flagsAt(cur) & 1) === 1, t, until: v.until, inc: v.inc, mode: st.mode | 0, barSettled: settledBar };
      let r = PC.quietOk(o);
      // the +8 check last (0059ceb0): no step on while the sound plays
      if (r && snd && snd.check()) r = false;
      if (decisionLog) decisionLog.push(['q', t, o.mode, o.quiet ? 1 : 0, settledBar ? 1 : 0, r ? 1 : 0, o.until,
        o.inc ? o.inc.startIdx : -1, o.inc ? o.inc.endIdx : -1, o.inc ? o.inc.start : -1, o.inc ? o.inc.end : -1]);
      return r;
    }
    // Drawing between PITCH updates (0059d9f0): the frame shown before the
    // update (prev) and the one reached (cur), and the people's lift at
    // the frame before (the controller smooths x, y and z of every icon).
    let drawFrom = null, drawTo = null;
    const liftFrom = new Array(25).fill(null);
    function updateBegins(view) {
      drawFrom = view === PC.VIEW.PITCH ? cur : null;
      if (drawFrom != null && F.length) for (let k = 0; k < 25; k++) liftFrom[k] = liftOf(F[cur][nf + k * np + 3], lifts[k]);
    }
    function loggedView(t) {
      const v = viewAt(t);
      if (decisionLog) decisionLog.push(['v', t, st.mode | 0, v, keyDone ? keyDone.endIdx : -1]);
      return v;
    }
    // ------------------------------------------------- the sounds ---
    // P10-SND (match-sound.js screenSound, set by the screen): 0059ceb0's
    // sounds at the end of each 2D update outside an in-match replay (the
    // kick, the match's sound queue, the new records), the commentary
    // view's line sounds (0059a880, barUpdate) and the +8 check (the quiet
    // loop, extendStretch). None without it: the original with sound off.
    let snd = null, sndOn = false;
    const SD = () => doc.sound || [];
    const stadium = () => (doc.crowdSides ? { crowd: doc.crowd | 0, home: doc.crowdSides[0] | 0, away: doc.crowdSides[1] | 0,
      capacity: (doc.turf && doc.turf.capacity) | 0 } : null);
    function pitchSound(view) {
      if (!snd || view !== PC.VIEW.PITCH || rpl || !F.length) return;
      snd.pitch({ tick: F[cur][0], state: F[cur][2] >>> 0, row: SD()[cur] || 0, records: hasEngine ? EV : null });
    }
    // the match is played (00599450 with state 4): the levels once
    // (00599540 -> 0095c350, which stops every sound), the backgrounds
    // (00596c40, skipped while they play)
    function soundOn() {
      if (!snd) return;
      if (!sndOn) { sndOn = true; snd.levels(stadium()); }
      snd.background();
    }
    const io = { tick: () => (F.length ? F[cur][0] : 0), step: stepOne, viewAt: loggedView, busy: () => !!(busy && busy()), quiet: quietNow,
      update: updateBegins, held: null, bar: null, stretch: null, waiting: null, sound: pitchSound };
    function paced(now) {
      if (st.finished || rpl) return;     // a replay holds the live match (P4-W6)
      start();
      const on = barActive();
      io.held = on ? () => stretchWaiting() || bar.held(barCtx(PC.VIEW.COMMENTARY)) : null;
      io.bar = on ? barUpdate : null;
      io.stretch = on && hasLists() ? stretchView : null;
      io.waiting = stretchWaiting;
      const n = pacer.run(now, io);
      drawTo = cur;
      st.view = pacer.view;
      if (n) emit('tick', st);
    }

    // ------------------------------------------------------ replays ---
    // P4-W6 (docs/render-notes.md §14). The original replays by
    // re-simulating a copy of the match from a saved state (0059a610); the
    // page has every frame the engine played, so a replay shows those
    // frames again. One replay at a time: rpl = { kind 'goal' (in-match,
    // 005963d0) or 'viewer', from, to, slow, i (frame index shown),
    // speedId (+0x2e10), due (timer) }. While it plays the live match does
    // not step (the controller's shown match +0x30 is the replay's).
    const RPL = () => (typeof module !== 'undefined' && module.exports ? require('./replay.js') : root.CMReplay);
    // Replays are off until the screen sets its Options choice (setReplays;
    // the original's default is Yes, replay.js DEFAULTS), so a driver run
    // on its own (tests) plays the match through.
    let rpl = null, viewer = null, replayedTo = null, replaysOn = false, barSpeedId = 3;
    // first frame index with tick >= t (frames are in tick order)
    function indexOfTick(t) {
      let a = 0, b = F.length;
      while (a < b) { const m = (a + b) >> 1; if (F[m][0] < t) a = m + 1; else b = m; }
      return Math.min(a, F.length - 1);
    }
    function startReplay(w, kind) {
      if (!F.length || w.from < 0) return false;
      const i = indexOfTick(w.from);
      const to = w.to < 0 ? F[Math.min(cur, F.length - 1)][0] : w.to;
      rpl = { kind, from: w.from, to, slow: kind === 'goal' ? w.slow : -1, i, prev: i, speedId: barSpeedId, due: null, liftFrom: new Array(25).fill(null) };
      replayedTo = F[i][0];
      emit('replay', { on: true, kind, from: w.from, to, index: viewer ? viewer.index : -1, list: viewer ? viewer.list : -1 });
      // 0059a610 ends with 00596c40: the backgrounds (skipped while they play)
      if (snd) snd.background();
      return true;
    }
    // 0059dce0 -> 00596370 -> 0059a610 with the highlight's replay window
    function goalReplay(now) {
      const inc = stretch && stretch.inc;
      const R = RPL();
      if (!R || !R.replayWanted(inc, { tick: F[cur][0], replays: replaysOn, replayedTo })) return false;
      if (decisionLog) decisionLog.push(['r', F[cur][0], inc.replay[0], inc.replay[1], inc.replay[2]]);
      return startReplay(R.goalWindow(inc), 'goal');
    }
    // 0059b3b0 (an in-match replay is over or exited): back to the live
    // match, the bar speed to 3; the session is asked again at the next
    // update. 0059be70 (the viewer exited or its run is over).
    function endReplay(exit) {
      if (!rpl) return;
      const kind = rpl.kind;
      rpl = null;
      if (kind === 'goal') {
        barSpeedId = 3; pacer.setPitchSpeed(barSpeedId); stretch = null; pacer.restart();
        // 0059b3b0: back to the live match, 00599540 (-> 0095c350: every
        // sound stops, the levels again) and 00596c40 (the backgrounds)
        if (snd) { snd.levels(stadium()); snd.background(); }
      }
      else if (exit || !viewer || viewer.next === -1) viewer = null;
      else { viewerPlay(viewer.next, viewer.list, true); return; }
      emit('replay', { on: false, kind, exit: !!exit });
    }
    // One update of the replay at real time now (the screen's animation
    // frame): the 2D view, one tick per T x 0.125 ms (0059a610 sets view
    // 1; 00595d50 T by +0x2e10). An in-match replay only runs while the
    // match does (paused, it waits) and slows at its slow tick (0059dce0).
    function runReplay(now) {
      if (!rpl) return false;
      if (rpl.kind === 'goal' && !st.running) { rpl.due = null; return false; }
      const R = RPL();
      const period = () => PC.pitchTickMs(rpl.speedId);
      if (rpl.due == null) { rpl.due = now + period(); return true; }
      if (now - rpl.due > 250) rpl.due = now;     // a late frame does not burst
      while (rpl && now >= rpl.due) {
        const t = F[rpl.i][0];
        if (t >= rpl.to || rpl.i + 1 > Math.min(cur, F.length - 1)) { endReplay(false); return true; }
        // the update's previous positions (0059d9f0 smooths every update,
        // the replay's as the live match's): see smoothFrame
        rpl.prev = rpl.i;
        for (let k = 0; k < 25; k++) rpl.liftFrom[k] = liftOf(F[rpl.i][nf + k * np + 3], lifts[k]);
        rpl.i++;
        // a viewer highlight (+0x2e00 set, so 005963d0 is false): 0059ceb0's
        // kick and queue sounds; its new-records index stays the live
        // match's (0059a610 does not reset +0x2c12)
        if (snd && rpl.kind === 'viewer') snd.pitch({ tick: F[rpl.i][0], state: F[rpl.i][2] >>> 0, row: SD()[rpl.i] || 0, records: null });
        const nt = F[rpl.i][0];
        replayedTo = nt;
        if (rpl.kind === 'goal') rpl.speedId = R.replaySpeedAt(nt, rpl.slow, rpl.speedId);
        rpl.due += period();
      }
      return true;
    }
    // 0059bc90 (index, list, 0, run) for the viewer; index -1 with run:
    // the first of the list. The run's next is found when a highlight starts.
    function viewerPlay(index, list, run) {
      const R = RPL(), L = (hasLists() ? sessionLists()[list] : null) || [];
      let next = -1;
      if (run) {
        if (index === -1) index = R.viewerIndex(L, list, 0, true);
        if (index === -1) return false;
        next = R.viewerIndex(L, list, index + 1, true);
      }
      if (index < 0 || index >= L.length) return false;
      viewer = { list, index, next };
      rpl = null;
      return startReplay(R.viewerWindow(L[index], false), 'viewer');
    }
    // The highlights bar's buttons (005a2700): Replay plays the current
    // one again (an in-match replay: 0059bc70, the same window); Next and
    // Previous the next top play highlight either way (00597aa0); nothing
    // when there is none.
    function viewerStep(dir) {
      if (!viewer) return false;
      const R = RPL(), L = sessionLists()[viewer.list] || [];
      if (dir === 0) return viewerPlay(viewer.index, viewer.list, viewer.next !== -1);
      const i = R.viewerIndex(L, viewer.list, viewer.index + dir, dir > 0);
      return i === -1 ? false : viewerPlay(i, viewer.list, viewer.next !== -1);
    }
    function viewerHas(dir) {
      if (!viewer) return false;
      const L = sessionLists()[viewer.list] || [];
      return RPL().viewerIndex(L, viewer.list, viewer.index + dir, dir > 0) !== -1;
    }

    // opts.rate (match seconds per real second) keeps a fixed rate for QA.
    const rate = opts.rate || 0;
    let timer = null, last = 0;
    const nowMs = () => (root.performance ? root.performance.now() : Date.now());
    const raf = root.requestAnimationFrame || (f => setTimeout(() => f(Date.now()), 16));
    function loop(now) {
      if (!st.running) { timer = null; return; }
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      if (rate) advance(dt * rate * st.speed);
      else paced(nowMs());
      timer = raf(loop);
    }

    const api = {
      teams, state: st, recording: doc,
      on(type, fn) { (listeners[type] = listeners[type] || []).push(fn); return api; },
      play() {
        if (st.finished || st.running) return;
        start();
        st.running = true; last = nowMs();
        pacer.restart();
        emit('state', st);
        if (!timer) timer = raf(loop);
        soundOn();
      },
      pause() { st.running = false; emit('state', st); },
      toggle() { st.running ? api.pause() : api.play(); },
      setSpeed(x) { st.speed = x; pacer.setSpeed(x); emit('state', st); },
      // P4-W6: Options > Replays (+0x2d85), the replays and the viewer
      setReplays(on) { replaysOn = !!on; },
      // P10-SND: the screen's sounds (match-sound.js screenSound), or null
      setSound(s) { snd = s || null; sndOn = false; if (snd && st.running) soundOn(); },
      get sound() { return snd; },
      replay: {
        run(now) { return runReplay(now == null ? nowMs() : now); },
        get active() { return rpl ? rpl.kind : null; },
        get state() { return rpl ? Object.assign({}, rpl, { tick: F[rpl.i][0] }) : null; },
        get viewer() { return viewer ? Object.assign({}, viewer) : null; },
        // the in-match replay again (0059bc70) or the viewer's current one
        again() {
          if (viewer) return viewerStep(0);
          if (rpl && rpl.kind === 'goal') { const w = { from: rpl.from, to: rpl.to, slow: rpl.slow }; rpl = null; return startReplay(w, 'goal'); }
          return false;
        },
        next: () => viewerStep(1), previous: () => viewerStep(-1),
        hasNext: () => viewerHas(1), hasPrevious: () => viewerHas(-1),
        // the report's View Highlights (005a9b40 'vwah'): list 4 goals, 2 key, 1 extended
        view: list => viewerPlay(-1, list, true),
        exit() { if (rpl || viewer) { if (!rpl) { viewer = null; emit('replay', { on: false, kind: 'viewer', exit: true }); } else endReplay(true); } },
        // the bar's speed popup (+0x2e10, 'speh'); also the live 2D speed
        setSpeed(id) { barSpeedId = id | 0 || 3; if (rpl) rpl.speedId = barSpeedId; pacer.setPitchSpeed(barSpeedId); },
        get speed() { return rpl ? rpl.speedId : barSpeedId; },
        get replayedTo() { return replayedTo; },
      },
      setMode(m) { st.mode = m; keyDone = null; stretch = null; st.view = viewAt(F.length ? F[cur][0] + 1 : 0); pacer.setView(st.view); emit('state', st); },
      // Pacing (pacing.js): the screen gives the commentary level of an
      // event (highlights), whether the bar is busy (the hold), and tells
      // when it shows a line (the line's hold). run(now) steps as the
      // animation loop would, for tests.
      pacing: {
        setLevel(fn) { level = fn; incs = []; incFrom = 0; incAt = 0; },
        setBusy(fn) { busy = fn; },
        // the bar's half of the quiet-tick rule (pacing.js barSettled)
        setBarSettled(fn) { barSettled = fn; },
        // the session's highlight at tick t for the watch mode (null
        // without the engine's lists), and its view
        session(t) { return hasLists() ? sessionAt(t == null ? (F.length ? F[cur][0] : 0) : t) : null; },
        lists() { return hasLists() ? sessionLists() : null; },
        // the key event's last line is done: the rest of the highlight
        // runs on FAST (+0x2cc9)
        keyDone(inc) { keyDone = inc; },
        // P3-UI6: the controller's bar (pacing.js createBar) with the
        // screen's texts: io { silent(i), format(i) -> { lines, d, flag3 }
        // or null } for record index i; null: the screen's own queue
        setBar(io) { barIo = io || null; bar.reset(); barJump = true; },
        barActive,
        bar: () => bar.state,
        // decisions as taken (tests): ['v', t, mode, view, keyDone endIdx]
        // (per tick, without stretches), ['a', t, mode, view, until, most,
        // startIdx, endIdx] (a stretch asked), ['x', t, view, ext, most,
        // mode, until asked, startIdx, endIdx] (its end), ['q', t, mode,
        // quiet, barSettled, result, until, startIdx, endIdx, start, end],
        // ['b', tick, view, index, line, lineMs, clearMs, key, fast]
        setLog(a) { decisionLog = a || null; },
        // the ball in play at the frame shown (state bit 0x200)
        inPlay() { return F.length ? ((F[cur][2] >>> 0) & 0x200) !== 0 : null; },
        setPitchSpeed(id) { pacer.setPitchSpeed(id); },
        lineShown(d, key, now) { return pacer.lineShown(now == null ? nowMs() : now, d, key); },
        run(now) { paced(now == null ? nowMs() : now); },
        viewAt,
        incidents() {
          if (hasLists()) return sessionLists()[st.mode | 0] || [];
          refreshIncidents(); return incs;
        },
        get view() { return pacer.view; },
        get stats() { return pacer.state; },
      },
      // A recording cannot take the user's changes.
      applyChange() { return false; },
      active: side => active[side],
      advance, advanceTicks, seek, catchUp, reset,
      cursor: () => cur,
      eventAt,
      // The frame as drawn at real time `now` (ms, the pacer's clock):
      // between two PITCH updates the people and the ball are drawn on the
      // way from the frame before the update to the one reached (0059d9f0,
      // pacing.js fraction; headings are not smoothed). 0059d9f0 does this
      // on every update whatever match it shows, so a replay (the replay
      // match at +0x2c1c shown as +0x30) is smoothed the same way, over
      // the replay's own step timer (T x 0.125 ms by the bar speed, slower
      // at the slow tick). Anything else (another view, a seek, no pacing,
      // a paused replay) is frame().
      smoothFrame(now) {
        const f = api.frame();
        if (!f) return f;
        if (now == null) now = nowMs();
        let a, b, k, lf;
        if (rpl) {
          if (rpl.due == null || rpl.prev === rpl.i || rpl.prev >= F.length) return f;
          a = F[rpl.prev]; b = F[rpl.i]; lf = rpl.liftFrom;
          k = PC.fraction(now, rpl.due, PC.pitchTickMs(rpl.speedId));
        } else {
          if (drawFrom == null || drawTo !== cur || drawFrom === cur || drawFrom >= F.length || pacer.view !== PC.VIEW.PITCH) return f;
          a = F[drawFrom]; b = F[cur]; lf = liftFrom;
          k = PC.lerp(0, 1, pacer.between(now));
        }
        const at = (p, j) => {
          if (!p) return;
          const o = nf + j * np;
          if (a[o + 3] === 0xfe || b[o + 3] === 0xfe) return;   // not on the pitch at one end
          p.x = PC.lerp(a[o], b[o], k); p.y = PC.lerp(a[o + 1], b[o + 1], k);
          // z: the lift (0059ceb0's double from the person's byte)
          if (lf[j] != null && p.lift != null) p.lift = PC.lerp(lf[j], p.lift, k);
        };
        f.players.forEach(at);
        f.officials.forEach((p, j) => at(p, 22 + j));
        f.ball = { x: PC.lerp(a[7], b[7], k), y: PC.lerp(a[8], b[8], k), z: PC.lerp(a[9], b[9], k) };
        f.between = k;
        return f;
      },
      frame() {
        if (!F.length) return null;
        start();
        // P4-W6: while a replay plays the screen shows the replay's frame
        if (rpl) return Object.assign(frameOf(rpl.i), { event: 'replay', replay: rpl.kind });
        return frameOf(cur);
      },
    };
    // P4-W6: the score box for a replayed frame, by P4-W4's rule in step
    // (MATCH_TEAM +0x4ac): the frame's +0x6c / +0x72 in normal time (it
    // goes down when a goal is ruled out); from the extra-time kick-off on,
    // the goal incidents up to the frame's tick.
    function boxScore(row) {
      const pc = periodCode(row[2] >>> 0);
      if ((pc >= 4 && pc <= 9) || (pc === 10 && st.etScore)) {
        return [0, 1].map(s => st.incidents.filter(x => incidentSide(x) === s && GOAL_TYPES.has(x.type) && (x.step == null || x.step <= row[0])).length);
      }
      return [row[3], row[4]];
    }
    // The frame at index i (the people on the pitch as of the frame shown).
    function frameOf(i) {
        const row = F[i];
        const players = [];
        for (let k = 0; k < 22; k++) players.push(owners[k] >= 0 ? person(i, k) : null);
        const kinds = ['referee', 'assistant', 'assistant'];
        const officials = kinds.map((kind, j) => Object.assign(person(i, 22 + j), { kind }));
        const side = sidelineFor(row[0]).map(([kind, s, idx, x, y, h, b]) => {
          if (kind !== 'sub') return { kind, side: s, x, y, heading: h, lift: liftOf(b) };
          const p = people[idx], t = teams[s];
          return { kind, side: s, slot: t.squad.indexOf(p), x, y, heading: h, lift: liftOf(b) };
        });
        for (const [idx, , x, y, h, b] of goneFor(row[0])) {
          const p = people[idx];
          if (!p) continue;
          const s = teams[0].squad.includes(p) ? 0 : 1;
          side.push({ kind: 'sub', side: s, slot: teams[s].squad.indexOf(p), x, y, heading: h, lift: liftOf(b), gone: true });
        }
        const state = row[2] >>> 0;
        return {
          t: Math.trunc(frameAt(i, 1) * 3 / 2), tick: row[0], players,
          ball: { x: row[7], y: row[8], z: row[9] }, holder: row[6],
          officials, sideline: side, upSide: row[5], refCall: refCallAt(row[0]),
          // P4-W6: what the header shows of a replayed frame
          score: boxScore(row), time: row[1] * 60 / CLOCK_PER_MINUTE,
          half: state & S_SECOND_HALF ? 2 : state & S_FIRST_HALF ? 1 : 0,
        };
    }
    return api;
  }

  // Options for the renderer from a recording: the pitch and the officials'
  // colours (MATCH +0x6c4 / +0x6c0). The pitch is the stadium record's
  // length, width and goal depth (00595180 reads MATCH +0x7c +8, +0xc,
  // +0x20 for 009d7380); a recording made before the goal depth was kept
  // gets the control's default 18.
  function renderOptions(doc) {
    const o = {};
    if (doc.pitch && doc.pitch.length) {
      const d = doc.pitch.goalDepth;
      o.pitch = { length: doc.pitch.length, width: doc.pitch.width, goalDepth: typeof d === 'number' ? d : 18 };
    }
    if (doc.officialsKit) o.officials = doc.officialsKit;
    return o;
  }

  const api = { create, renderOptions, liftOf, condition, cardFlags, teamStats, zonesOf, periodCode, TICKS_PER_SECOND };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMFrameDriver = api;
})(this);
