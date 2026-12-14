// P6-O1: a human manager's commands during a live match: the API the play
// page (P6-T1) codes against. Engine side: src/io/match-commands.js; the
// original's path is in docs/match-commands.md.
//
// HOW THE ORIGINAL DOES IT (and so how this works)
//   * Commands are only taken at a stoppage. "<Team> Tactics" during play
//     shows "Waiting"; the match goes on to the next stop (a restart, half
//     time, full time), halts there and opens the tactics screen. A stop
//     where one of the human's men is down or sent off opens it by itself.
//   * The screen is confirmed once; everything edited goes in as one batch
//     stamped with that stop's tick. Nothing changes before the stop.
//   * 03/04 has no touchline shouts.
//
// STOPS (driver.commands.stops()): rows the engine writes as it plays,
//   [frame, tick, type, downHome, downAway, flag]
//   frame: index of the frame (driver.doc.frames) at which the engine
//   stands after the stop; type 1 half time, 5 full time, 2 a restart
//   (3: not a stop for tactics); downHome/downAway: a man of that team is
//   down or sent off (the screen opens by itself for a human side).
//   nextStop(stops, frame) / opensItself(stop, side) below pick them.
//
// DRIVER API (engine-driver.js installs it on the worker and the
// same-thread driver as driver.commands; every call returns a Promise):
//   stops()                    the rows above so far (synchronous)
//   humanSides()               [bool, bool] (MATCH_MANAGER +0x878 bit 0)
//   hold(side, stopFrame)      -> state: the engine goes to that stop and
//                              stays there; the screen must not step past
//                              stopFrame (driver.commands.heldFrame) until
//                              commit or release. state = TEAM STATE below.
//   commit(commands)           -> { ok, records: ['4@25237/1', ...], error }
//                              the batch goes in (one record list, as the
//                              original's confirm makes) and the engine plays
//                              on from the stop: frames after stopFrame are
//                              made again (the deltas replace them). On an
//                              error nothing went in and the hold stays.
//   release()                  -> leave the screen with no change
//   prefetch(frames)           the engine plays up to that many frames (no
//                              promise): stop rows past what the screen has
//                              asked for (P6-I1)
//
// TEAM STATE (match-commands.js teamState) for one side:
//   { side, human, subsLeft, captainId,
//     players: [{ index, uid, shirt, slot, role, status, onPitch, canComeOn,
//                 injured, replaced, replacedBy }],
//              index: the squad index commands use; uid: the person (doc.teams
//              squad entries carry the same uid); role: 0..10 the tactic slot
//              on the pitch, -1 off it
//     instructions: { passing, focus, tackling, closingDown, offsideTrap,
//                     counterAttack, menBehindBall, mentality, marking },
//     roles: [{ slot, position, position2, word3c, word44 }]  (11 slots) }
//
// COMMANDS (a batch is a list; merged per slot / team word / roles, then
// ordered as the original's confirm orders them):
//   { kind: 'sub', off: index, on: index }        a bench man (canComeOn) for
//                                                 one on the pitch; subsLeft
//   { kind: 'takeOff', player: index }            off with no replacement (an
//                                                 injured man the human leaves)
//   { kind: 'mentality', value }                  TEAM_INSTRUCTIONS.mentality
//   { kind: 'instruction', group, value }         any TEAM_INSTRUCTIONS group
//   { kind: 'swapRoles', slotA, slotB }           two men swap positions and
//                                                 individual instructions
//   { kind: 'role', slot, tactics: Uint8Array(0x52) }  a slot takes a role
//                                                 (e.g. from a preset formation)
//   { kind: 'playerInstruction', slot, word: 0x3c|0x44, lo, hi, mask: [lo, hi] }
//                                                 individual instruction bits
//   { kind: 'captain', player: index }            new captain
//   formation = 'role' for each slot that changes.
//
// T1 ADAPTER: supports(type) / apply(driver, change) take play-commands.js
// changes ('substitution', 'tactics', and P6-S 'subList': { commands: [{ kind:
// 'sub', off, on } | { kind: 'takeOff', player } | (P6-SW) { kind: 'swapRoles',
// slotA, slotB }] } in squad indexes and role slots, the list the original's
// screen rules made); they are added to the open batch
// (driver.commands must be holding) and go in on commit.
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports && typeof require === 'function';
  const MC = () => (node ? require('../io/match-commands.js') : root.CMEngineModules.require('io/match-commands.js'));

  // team_instructions panel widget ids -> our groups (TEAM_INSTRUCTIONS_PANEL
  // 005c1950 / 005c1c90); the check boxes give yes/no (marking: zonal/man)
  const PANEL = { ctss: 'passing', cfps: 'focus', cttk: 'tackling', ctpr: 'closingDown', ctme: 'mentality',
    ctof: 'offsideTrap', ctzm: 'marking', ctca: 'counterAttack', ctmb: 'menBehindBall' };
  const CHECKBOX = { ctof: ['no', 'yes'], ctzm: ['man', 'zonal'], ctca: ['no', 'yes'], ctmb: ['no', 'yes'] };

  const STOP_FIELDS = ['frame', 'tick', 'type', 'downHome', 'downAway', 'flag'];
  const haltsWaiting = s => s[2] === 1 || s[2] === 2 || s[2] === 5;
  // the first stop at or after `frame` that halts a waiting screen
  function nextStop(stops, frame) {
    for (const s of stops) if (s[0] >= frame && haltsWaiting(s)) return s;
    return null;
  }
  // a stop that opens a human side's screen by itself (a man down or sent off)
  const opensItself = (s, side) => haltsWaiting(s) && (side === 0 ? s[3] : s[4]) !== 0;

  function instructionCommands(instructions) {
    const out = [];
    for (const [id, v] of Object.entries(instructions || {})) {
      if (v == null) continue;
      const group = PANEL[id] || id;
      let value = CHECKBOX[id] && typeof v === 'boolean' ? CHECKBOX[id][v ? 1 : 0] : v;
      // P6-I1: the screen's drop-down lists give the item id of
      // team_instructions.xml, which is the bit's index in the TACTICS word
      // (Long 3 = 0x8, Attacking 24 = 0x1000000): the group's value of that bit
      if (/^\d+$/.test(String(value))) {
        const grp = MC().TEAM_INSTRUCTIONS.find(x => x.id === group);
        const bit = 2 ** Number(value);
        const name = grp && Object.keys(grp.values).find(k => grp.values[k] === bit);
        if (name) value = name;
      }
      out.push({ kind: 'instruction', group, value });
    }
    return out;
  }

  // play-commands.js shapes -> commands, given the held team state
  function fromChange(change, state) {
    const byUid = uid => state.players.find(p => p.uid === uid || p.index === uid);
    if (change.type === 'substitution') {
      const a = byUid(change.off), b = byUid(change.on);
      if (!a || !b) return null;
      return [{ kind: 'sub', off: a.index, on: b.index }];
    }
    if (change.type === 'tactics') return instructionCommands(change.instructions);
    // P6-S: the screen's sub list as the original's rules left it
    // (tactics-model.js subRules: squad indexes, list order, men taken off)
    if (change.type === 'subList') {
      const known = i => state.players.some(p => p.index === i);
      const slot = v => Number.isInteger(v) && v >= 0 && v < 11;
      for (const c of change.commands) {
        // P6-SW: two men on the pitch changed places (role slots, kind 2)
        if (c.kind === 'swapRoles') { if (!slot(c.slotA) || !slot(c.slotB)) return null; continue; }
        if (!known(c.kind === 'sub' ? c.off : c.player) || (c.kind === 'sub' && !known(c.on))) return null;
      }
      return change.commands.map(c => Object.assign({}, c));
    }
    return null;
  }
  const supports = type => type === 'substitution' || type === 'tactics' || type === 'subList';
  function apply(driver, change) {
    const c = driver && driver.commands;
    if (!c || !c.held) return false;
    const cmds = fromChange(change, c.held.state);
    if (!cmds) return false;
    c.pending.push(...cmds);
    return true;
  }

  // driver.commands for an engine on the calling thread (engine-driver
  // create): live is engine-world.js liveMatch.
  function sameThread(live) {
    const api = {
      held: null, pending: [],
      stops: () => live.stops,
      humanSides: () => live.humanSides(),
      get heldFrame() { return api.held ? api.held.frame : -1; },
      hold(side, frame) {
        const r = live.holdAt(side, frame);
        if (r.error) return Promise.reject(new Error(r.error));
        api.held = { side, frame, state: r.state };
        api.pending = [];
        return Promise.resolve(r.state);
      },
      commit(commands) {
        if (!api.held) return Promise.resolve({ ok: false, error: 'not holding' });
        const r = live.commitAt(api.held.side, commands || api.pending);
        if (r.ok) { api.held = null; api.pending = []; }
        return Promise.resolve(r);
      },
      release() { live.releaseHold(); api.held = null; api.pending = []; return Promise.resolve(); },
      // P6-I1: play on (not past a hold) up to `frames`, for the stop rows
      prefetch(frames) { while (!live.ended && !live.held && live.doc.frames.length < frames) live.playOne(); },
    };
    return api;
  }

  const api = { PANEL, CHECKBOX, STOP_FIELDS, nextStop, opensItself, fromChange, instructionCommands, supports, apply, sameThread,
    get TEAM_INSTRUCTIONS() { return MC().TEAM_INSTRUCTIONS; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMCommands = api;
})(this);
