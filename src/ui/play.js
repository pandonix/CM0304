// The play page's flow (stream P6-T1): start screen -> match screen with
// the pre-match tactics screen over it -> kick off -> in-match tactics
// through the bottom-right "<Team> Tactics" buttons -> full time.
//
// In the original (copy/web-ref/index.md §10, §14): clicking your team's
// Tactics while the ball is in play turns the button into "Waiting"; at the
// next stoppage the match pauses and the tactics screen opens. Confirm with
// changes asks "Return to match?"; the match comes back paused, and the
// player presses Play. A paused match opens the screen at once.
//
// Changes go to the engine through play-commands.js (P6-O1's command API
// when it is there). A change the engine cannot take yet is kept on the
// page and reported (pending), never faked in the match.
(function (root) {
  'use strict';
  const PT = root.CMPlayText;
  const t = (k, v) => PT.t(k, v);

  // Mock teams from the pool's squads (shirt, full name, pitch name): the
  // first eleven start, the next seven are the bench.
  function mockTeams(sel) {
    const kits = [[[255, 255, 255], [200, 16, 16]], [[255, 255, 255], [30, 60, 160]]];
    return [sel.home, sel.away].map((c, s) => {
      const sq = (c.squad || []).slice(0, 18);
      const person = (p, k) => ({ id: 's' + s + '-' + k, num: p[0], name: p[1], surname: p[2], pitchName: p[2], pos: k === 0 ? 'GK' : '',
        rating: k < 11 ? 6.0 : null, shots: 0, goals: 0, played: k < 11, captain: false });
      const all = sq.map(person);
      const players = all.slice(0, 11), bench = all.slice(11);
      if (players[4]) players[4].captain = true;
      return { name: c.name, short: c.short || c.name, fg: kits[s][0], bg: kits[s][1], players, bench, squad: all };
    });
  }

  function run(app, env) {
    const params = env.params || new URLSearchParams('');
    // P7-T2 ?text=js: the commentary's variant lists by '=' id from the
    // game loader's table (commentary.js fromTable), and the engine table
    // with it (engineOpts). Without the flag nothing changes.
    const textJs = params.get('text') === 'js' && !!(env.data.commentary && env.data.commentary.table);
    const data = textJs ? Object.assign({}, env.data, { commentary: root.CMCommentary.fromTable(env.data.commentary) }) : env.data;
    const play = env.play;
    const allowMock = params.has('mock') || play.pool.kind !== 'worlds';
    let screen = null, driver = null, cmd = null, side = 0, sel = null, tac = null, waiting = null, nm = null, prof = null;
    const page = [null, null];      // per side: the lineup and tactics as the page has them
    const api = { get screen() { return screen; }, get driver() { return driver; }, get tactics() { return tac; },
      // P6-PROF: the open profile screen, and each side's archive records by person
      get profile() { return prof; }, get profiles() { return nm && nm.profiles; },
      get commands() { return cmd; }, get side() { return side; }, page, notes: [], commits: [], textJs,
      // P6-FLOW: what the flow did, for the tests ('processing' / 'processed'
      // around a kept change, 'back' with the panel the match screen shows)
      flow: [] };
    // P6-FLOW: the tactic names (TACTICS +6) of both sides as the engine had
    // them at the last stop it was held at (teamState tacticNames)
    const knownTactic = ['', ''];
    // P6-FLOW: the stop a batch last went in at; the next hold is after it
    // (held there again the engine would stand before the batch has run, and
    // the screen would show the men as they were)
    let committedAt = -1;
    const fromFrame = () => Math.max(driver.cursor(), committedAt + 1);

    // W2C: the match of a running game (src/ui/game-page.js): no start screen,
    // the line-up was given to the game before; env.match = { world, side, onBack(changes) }
    const own = env.match || null;
    const changesOf = () => (api.commits.length ? api.commits[api.commits.length - 1].changes || [] : []);
    const start = own ? { destroy() {} } : root.CMPlayStart.create(app, { data, pool: play.pool, allowMock, onStart: begin });
    api.start = start;

    function begin(s) {
      sel = s; side = s.side;
      start.destroy();
      app.textContent = '';
      const msg = document.createElement('div');
      msg.className = 'cm-play-loading';
      msg.textContent = t('loading_match');
      app.appendChild(msg);
      const useMock = !s.world || params.has('mock');
      const go = d => { msg.remove(); driver = d; openMatch(useMock); };
      if (useMock) return go(root.CMMockDriver.create({ teams: mockTeams(s), rate: Number(params.get('rate')) || 10, seed: 20031030 }));
      // P6-I1: a new match built here from the two clubs' archives, the
      // chosen side managed by a human (play-new.js)
      if (s.compose && env.newMatch) {
        const P = env.newMatch.pool;
        const seeds = params.has('seeds') ? params.get('seeds').split(',').map(Number) : root.CMPlayNew.newSeeds();
        nm = { key: s.compose.group, k: root.CMPlayNew.pairIndex(P, s.compose.group, s.compose.home, s.compose.away),
          human: side ? 'away' : 'home', seeds, teamWord: null, spec: null, prematchDone: false };
        api.newMatch = nm;
        return buildNew().then(go, e => { msg.textContent = t('load_failed') + '：' + (e && e.message || e); console.error(e); });
      }
      (own ? Promise.resolve(own.world) : env.loadWorld(s.world)).then(world => {
        const opts = engineOpts();
        const useWorker = params.get('worker') !== '0' && typeof Worker === 'function';
        let started;
        try { started = useWorker ? root.CMEngineDriver.startWorker(world, opts) : root.CMEngineDriver.load(world, opts); }
        catch (e) { started = root.CMEngineDriver.load(world, opts); }
        if (useWorker) started = started.catch(() => root.CMEngineDriver.load(world, opts));
        return started;
      }).then(go, e => { msg.textContent = t('load_failed') + '：' + (e && e.message || e); console.error(e); });
    }

    function engineOpts() {
      const opts = { rate: Number(params.get('rate')) || 0 };
      const evs = data.commentary && data.commentary.events;
      if (evs) { opts.eventBytes = {}; Object.keys(evs).forEach(k => { if (evs[k].bytes && evs[k].id >= 0) opts.eventBytes[evs[k].id] = evs[k].bytes; }); }
      if (params.get('worker') === '0') opts.worker = false;
      // P7-T2 ?text=js: the engine's event table as the game's loader builds
      // it (sound names included; src/io/event-config.js)
      if (textJs) opts.eventConfig = root.CMCommentary.tableConfig(data.commentary.table);
      return opts;
    }
    // the new match's driver: compose, build the kick-off, play (worker)
    function buildNew() {
      const P = env.newMatch.pool;
      const tw = nm.teamWord === null ? null : { [nm.human]: nm.teamWord };
      return root.CMPlayNew.spec(P, nm.key, nm.k, nm.human, nm.seeds, tw).then(sp => {
        nm.spec = sp;
        nm.profiles = profilesOf(sp);
        return root.CMPlayNew.start(sp, engineOpts());
      });
    }
    // Before kick-off the original writes the human's choices into the
    // archive the match is built from (his TACTICS is the manager's): a
    // confirmed pre-match screen with new team instructions builds the
    // kick-off again from the archive with them (compose teamWord). Nothing
    // has been played yet, so the screen simply starts on the new build.
    function prematchRebuild(word) {
      nm.teamWord = word;
      nm.prematchDone = true;
      if (driver && driver.engine && driver.engine.terminate) driver.engine.terminate();
      if (screen) screen.destroy();
      screen = null;
      app.textContent = '';
      const msg = document.createElement('div');
      msg.className = 'cm-play-loading';
      msg.textContent = t('prematch_rebuild');
      app.appendChild(msg);
      return buildNew().then(d => { msg.remove(); driver = d; openMatch(false); note(t('prematch_applied')); },
        e => { msg.textContent = t('load_failed') + '：' + (e && e.message || e); console.error(e); });
    }

    function openMatch(mock) {
      cmd = root.CMPlayCommands.create(driver, { mock });
      for (let s = 0; s < 2; s++) {
        const tm = driver.teams[s];
        page[s] = { onPitch: tm.players.slice(0, 11).map(p => p.id), bench: tm.bench.map(p => p.id), off: [], subs: 0,
          slots: null, instructions: {}, setPieces: {}, tacticName: '', pending: [] };
      }
      screen = root.CMMatchScreen.create(app, {
        data, driver, managerName: t('you_manage'),
        onTactics: (s, btn) => tacticsClicked(s, btn),
        onProfile: (s, p) => openProfile(s, p, 'match'),
        onBack: () => (own ? leave() : (location.href = location.pathname + location.search)),
      });
      root.cmMatch = { screen, driver };
      if (mock) note(t('mock_mode'));
      if (humanEngine(side)) watchForced();
      // before kick-off: the team's tactics screen over the paused match
      // (once: after a pre-match rebuild the match is ready to start)
      if (!own && (!nm || !nm.prematchDone)) openTactics(side, false);
    }

    const person = (s, id) => driver.teams[s].squad ? driver.teams[s].squad.find(p => p.id === id)
      : driver.teams[s].players.concat(driver.teams[s].bench).find(p => p.id === id);

    function tacticsClicked(s, btn) {
      if (tac || busy || prof) return;
      if (waiting) { cancelWaiting(); return; }
      const st = driver.state;
      const inMatch = st.time > 0 || st.half > 0 || !!st.finished;
      // P6-PROF (§17 030-032): our own screen clicked while the match is
      // paused in open play waits too ("Waiting"), and nothing opens until
      // Play is pressed; at kick-off, half time or a stoppage (and after a
      // change confirmed there) it opens at once
      const untilPlay = s === side && !st.finished && !st.running && inMatch && !pausedAtStop();
      if (!untilPlay && (s !== side || st.finished || !st.running)) {
        // the opponent's screen opens at once and pauses the match (§16 041)
        if (st.running && s !== side) driver.pause();
        return openTactics(s, inMatch);
      }
      // ball in play: wait for the next stoppage
      const lbl = btn.querySelector('.lbl');
      waiting = { btn, lbl, text: lbl ? lbl.textContent : '', s, untilPlay };
      if (untilPlay) api.flow.push('waiting:paused');
      if (lbl) lbl.textContent = t('Waiting');
      btn.setAttribute('aria-busy', 'true');
      let sawPlay = false;
      const stoppage = () => {
        if (!driver.state.running) return true;
        if (driver.pacing && typeof driver.pacing.inPlay === 'function') {
          const p = driver.pacing.inPlay();
          if (p === null) return true;
          if (p) { sawPlay = true; return false; }
          return sawPlay || true;
        }
        return !!waiting.stop;          // the mock: a commentary line of a dead ball
      };
      if (!driver.pacing) {
        const onLine = ev => { if (waiting && /THROW|CORNER|FREE_KICK|GOAL_KICK|FOUL|OFFSIDE|INJUR|GOAL_SCORED|HALF_TIME|SUBSTITUTION|YELLOW|SENT_OFF/.test(ev.key)) waiting.stop = true; };
        driver.on('commentary', onLine);
      }
      // P6-O1's engine side (src/ui/commands.js): wait for the engine's next
      // stop after the click, halt the screen there and hold the engine
      // (only when the engine writes stop rows: an older engine bundle does not)
      const O1 = humanEngine(s);
      if (O1) waiting.from = fromFrame();
      const o1Stop = () => {
        const cur = driver.cursor();
        const stop = root.CMCommands.nextStop(driver.commands.stops(), waiting.from);
        // P6-I1: halt the screen just before it reaches the stop (it moves
        // several frames per animation frame): the engine is held at the
        // stop, and frames after it are made again with the batch, so the
        // screen must not have shown them
        if (stop && cur > stop[0]) { waiting.from = cur; return null; }
        return stop && cur >= stop[0] - 48 ? stop : null;
      };
      const poll = () => {
        if (!waiting) return;
        if (waiting.untilPlay) {
          // paused in open play: nothing happens until Play is pressed
          if (!driver.state.running && !driver.state.finished) { waiting.raf = root.requestAnimationFrame(poll); return; }
          waiting.untilPlay = false;
          if (O1) waiting.from = fromFrame();
        }
        const stop = O1 ? o1Stop() : null;
        if (O1 && (stop || !driver.state.running)) {
          const w = waiting; cancelWaiting();
          if (driver.state.running) driver.pause();
          if (!stop) { openTactics(w.s, true); return; }
          driver.commands.hold(w.s, stop[0]).then(() => openTactics(w.s, true),
            e => { console.warn('[play] engine hold failed: ' + (e && e.message || e)); openTactics(w.s, true); });
          return;
        }
        if (!O1 && stoppage()) {
          const w = waiting; cancelWaiting();
          if (driver.state.running) driver.pause();
          openTactics(w.s, true);
          return;
        }
        waiting.raf = root.requestAnimationFrame(poll);
      };
      waiting.raf = root.requestAnimationFrame(poll);
    }
    // P6-PROF: the match is paused at a stoppage (the ball not in play:
    // kick-off, half time, a dead ball; or the page halted it just before
    // a stop for a waiting screen, or a change was confirmed there). A
    // driver that does not say whether the ball is in play counts as stopped.
    function pausedAtStop() {
      const p = driver.pacing && typeof driver.pacing.inPlay === 'function' ? driver.pacing.inPlay() : null;
      if (p !== true) return true;
      if (humanEngine(side)) {
        const cur = driver.cursor();
        if (committedAt >= 0 && cur <= committedAt + 48) return true;
        const stop = root.CMCommands.nextStop(driver.commands.stops(), cur);
        if (stop && stop[0] - cur <= 48) return true;
      }
      return false;
    }
    // the engine takes this side's commands (a human manager, P6-O1 API)
    function humanEngine(s) {
      return !!(driver && driver.commands && root.CMCommands && typeof driver.cursor === 'function' &&
        driver.commands.humanSides()[s]);
    }
    // the engine's next stop from the frame shown (the worker plays ahead:
    // wait for its rows); null at full time
    function nextStopFrom(frame) {
      let want = Math.max(frame, (driver.recording && driver.recording.frames ? driver.recording.frames.length : frame));
      return new Promise(ok => {
        const look = () => {
          const st = root.CMCommands.nextStop(driver.commands.stops(), frame);
          if (st) return ok(st);
          if (driver.engine && driver.engine.ended) return ok(null);
          if (typeof driver.commands.prefetch === 'function') driver.commands.prefetch((want += 256));
          setTimeout(look, 20);
        };
        look();
      });
    }
    function cancelWaiting() {
      if (!waiting) return;
      root.cancelAnimationFrame(waiting.raf);
      if (waiting.lbl) waiting.lbl.textContent = waiting.text;
      waiting.btn.removeAttribute('aria-busy');
      waiting = null;
    }

    // P6-S: the screen of the human side in the match works on the engine's
    // state at the stop it is held at (the original's TACTICS_DETAILS is
    // filled from the MATCH there: 005c0ad0). Opened while the match is
    // paused, the engine is held at the next stop first.
    function openTactics(s, inMatch, how) {
      if (inMatch && s === side && humanEngine(s) && !driver.commands.held && !driver.state.finished && !(how && how.noHold)) {
        busy = true;
        nextStopFrom(fromFrame()).then(stop => {
          if (!stop) return null;
          return driver.commands.hold(s, stop[0]);
        }).catch(e => console.warn('[play] engine hold failed: ' + (e && e.message || e)))
          .then(() => { busy = false; openTactics(s, inMatch, Object.assign({}, how, { noHold: true })); });
        return;
      }
      const pg = page[s], tm = driver.teams[s];
      const held = inMatch && s === side && driver.commands && driver.commands.held && driver.commands.held.side === s ? driver.commands.held.state : null;
      if (held && held.tacticNames) held.tacticNames.forEach((n, k) => { if (n) knownTactic[k] = n; });
      // P6-FLOW (§16 041, 044): the opponent's screen, and either screen
      // after full time, is a view (nothing can be changed, no buttons)
      const finished = !!(driver.state && driver.state.finished);
      const view = s !== side || finished;
      let team, rules = null, indexOf = null;
      if (held) {
        // the list: the squad in squad-index order (the original keeps a
        // row for every member), the eleven of the kick-off first
        const squad = tm.squad || tm.players.concat(tm.bench);
        const pOf = q => squad.find(x => x.uid === q.uid) || null;
        const order = held.players.slice().sort((a, b) => a.index - b.index).map(q => pOf(q)).filter(Boolean);
        team = { name: tm.name, short: tm.short, fg: tm.fg, bg: tm.bg, squad, players: order.slice(0, 11), bench: order.slice(11) };
        const idx = new Map(held.players.map(q => [pOf(q) && pOf(q).id, q.index]));
        indexOf = id => (idx.has(id) ? idx.get(id) : -1);
        rules = root.CMTacticsModel.subRules(held);
      } else {
        team = { name: tm.name, short: tm.short, fg: tm.fg, bg: tm.bg, squad: tm.squad || tm.players.concat(tm.bench),
          players: pg.onPitch.map(id => person(s, id)).filter(Boolean),
          // P6-FLOW (§16 044): the men taken off keep their rows (after full
          // time the screen has no engine state to list the squad from)
          bench: pg.bench.concat(pg.off.filter(id => !pg.bench.includes(id) && !pg.onPitch.includes(id))).map(id => person(s, id)).filter(Boolean) };
      }
      const model = root.CMTacticsModel.create(team, {
        // P6-LOOK: the subtitle's tactic name: the manager's TACTICS +6 at the stop (teamState)
        inMatch, subsLeft: 3 - pg.subs, used: pg.off.slice(), tacticName: pg.tacticName || (held && held.tacticName) || knownTactic[s] || '',
        slots: pg.slots, instructions: pg.instructions, setPieces: pg.setPieces, rules, indexOf,
      });
      const stage = app.querySelector('.cm-stage');
      tac = root.CMTacticsScreen.open({
        stage, data, play, layout: screen.layout(), team, side: s, model, readOnly: view, finished, forced: !!(how && how.forced),
        // P6-PROF: a name in the list opens the profile over the screen
        onProfile: id => openProfile(s, team.squad.find(p => p.id === id) || person(s, id), 'tactics'),
        date: driver.state && driver.state.fixture ? driver.state.fixture.siDate || null : null,
        onClose: (changes, keep) => {
          tac = null;
          let done = null;
          if (keep) {
            if (model.inMatch && changes.length) api.flow.push('processing');
            done = commit(s, model, changes);
          } else if (driver.commands && driver.commands.held) driver.commands.release();
          // back on the match screen: paused, on the Overview (§16 019, 042)
          return Promise.resolve(done).then(() => {
            if (keep && model.inMatch && changes.length) api.flow.push('processed');
            if (inMatch && !finished && screen) { screen.selectPanel('bmin', false); screen.update(); }
            api.flow.push('back:' + (driver.state.running ? 'running' : 'paused'));
          });
        },
      });
      api.lastModel = model;
    }

    function commit(s, model, changes) {
      const pg = page[s], st = model.state;
      // P6-I1: before kick-off on the human side of a new match the team
      // instructions go into the archive (prematchRebuild); a new starting
      // eleven or new positions cannot yet (the original rebuilds the team's
      // strength from the eleven it is given: 00964720 / 004290d0, see
      // docs/match-commands.md §4) and stay on the page
      if (nm && !model.inMatch && s === side && !nm.prematchDone) {
        let word = null;
        const rest = changes.filter(ch => ch.type !== 'tactics');
        for (const ch of changes) if (ch.type === 'tactics') word = root.CMPlayNew.teamWordWith(nm.spec, nm.human, ch.instructions);
        for (const ch of rest) if (ch.type === 'lineup') { pg.onPitch = ch.starters.slice(); pg.bench = ch.bench.slice(); }
        pg.slots = Object.assign({}, st.place);
        pg.instructions = Object.assign({}, st.instructions);
        pg.setPieces = Object.assign({}, st.setPieces);
        pg.tacticName = st.tacticName;
        pg.pending.push(...rest);
        api.prematch = { word, kept: rest.map(c => c.type) };
        if (rest.length) note(t('prematch_lineup_pending'));
        if (word !== null) { prematchRebuild(word); return; }
        nm.prematchDone = true;
        screen.update();
        return;
      }
      // in the match, on the human side, with the screen opened while the
      // match was paused: the batch goes in at the next stop, as the
      // original takes every change at a stoppage
      if (model.inMatch && s === side && humanEngine(s) && !driver.commands.held && changes.length) {
        log(t('change_waiting'));
        return nextStopFrom(fromFrame()).then(stop => {
          if (!stop) { note(t('engine_pending')); return null; }
          return driver.commands.hold(s, stop[0]).then(() => commit(s, model, changes));
        }).catch(e => console.warn('[play] engine hold failed: ' + (e && e.message || e)));
      }
      const pending = [];
      const held = driver.commands && driver.commands.held;
      // O1 names players by their person uid (or squad index)
      const uidOf = id => { const p = person(s, id); return p && p.uid != null ? p.uid : id; };
      for (const ch of changes) {
        const r = cmd.apply(held && ch.type === 'substitution' ? Object.assign({}, ch, { off: uidOf(ch.off), on: uidOf(ch.on) }) : ch);
        if (!r.ok && !r.pending) continue;
        if (r.pending) pending.push(ch);
        if (ch.type === 'substitution' && r.ok) {
          const i = pg.onPitch.indexOf(ch.off);
          if (i >= 0) pg.onPitch[i] = ch.on;
          pg.bench = pg.bench.filter(id => id !== ch.on);
          pg.off.push(ch.off); pg.subs++;
        }
        if (ch.type === 'lineup' && r.ok) { pg.onPitch = ch.starters.slice(); pg.bench = ch.bench.slice(); }
        if (ch.type === 'subList' && r.ok) {
          // the page's own lists follow (the engine's state is what the next screen reads)
          const st0 = held.state, idOf = i => { const q = st0.players.find(x => x.index === i); const p = q && (driver.teams[s].squad || []).find(x => x.uid === q.uid); return p ? p.id : null; };
          for (const c of ch.commands) {
            if (c.kind === 'swapRoles') continue;    // P6-SW: places only (pg.slots below)
            const off = idOf(c.kind === 'sub' ? c.off : c.player), on = c.kind === 'sub' ? idOf(c.on) : null;
            const i = pg.onPitch.indexOf(off);
            if (on) { if (i >= 0) pg.onPitch[i] = on; pg.bench = pg.bench.filter(id => id !== on); pg.subs++; }
            else if (i >= 0) pg.onPitch.splice(i, 1);
            pg.off.push(off);
          }
        }
      }
      // pitch places and instructions as the screen left them (kept on the
      // page also when the engine has not taken them yet)
      pg.slots = Object.assign({}, st.place);
      pg.instructions = Object.assign({}, st.instructions);
      pg.setPieces = Object.assign({}, st.setPieces);
      pg.tacticName = st.tacticName;
      pg.pending.push(...pending);
      if (pending.length) note(t(held ? 'positions_pending' : pending.some(c => c.type === 'substitution') ? 'sub_pending' : 'engine_pending'));
      screen.update();
      if (held) {
        // the batch goes in at the stop, as the original's confirm does
        const at = driver.commands.heldFrame;
        return driver.commands.commit().then(r => {
          api.commits.push(r);
          if (r && r.ok) committedAt = Math.max(committedAt, at);
          if (!r || !r.ok) { console.warn('[play] engine refused the batch: ' + (r && r.error)); note(t('engine_pending')); driver.commands.release(); }
          else if (r.records && r.records.length && !pending.length) log(t('change_applied'));
          screen.update();
        });
      }
      return null;
    }

    // P6-S: a stop where one of the human side's men is down or sent off
    // opens the screen by itself (005ad190; commands.js opensItself): the
    // match halts there and the engine is held at the stop.
    let busy = false, forcedFrom = 0;
    function watchForced() {
      const poll = () => {
        if (!driver || !screen) return;
        if (!tac && !busy && !waiting && driver.state.running && !driver.state.finished) {
          const cur = driver.cursor();
          const stop = driver.commands.stops().find(x => x[0] >= forcedFrom && root.CMCommands.opensItself(x, side));
          if (stop && cur > stop[0]) forcedFrom = cur;
          else if (stop && cur >= stop[0] - 48) {
            forcedFrom = stop[0] + 1;
            driver.pause();
            busy = true;
            driver.commands.hold(side, stop[0]).then(() => { busy = false; api.forced.push(stop[1]); openTactics(side, true, { forced: true, noHold: true }); },
              e => { busy = false; console.warn('[play] engine hold failed: ' + (e && e.message || e)); });
          }
        }
        root.requestAnimationFrame(poll);
      };
      root.requestAnimationFrame(poll);
    }
    api.forced = [];

    // P6-FLOW: a line for the page's own log only (the original's ticker
    // keeps the fixture: change_waiting / change_applied are not shown)
    function log(text) {
      api.notes.push(text);
      console.info('[play] ' + text);
    }
    // a short line over the news ticker
    function note(text) {
      api.notes.push(text);
      console.info('[play] ' + text);
      const stage = app.querySelector('.cm-stage');
      if (!stage) return;
      let n = stage.querySelector('.cm-play-note-bar');
      if (!n) {
        n = document.createElement('div');
        n.className = 'cm-play-note-bar';
        n.setAttribute('role', 'status');
        stage.appendChild(n);
        const L0 = screen.layout(), tick = root.CMLayout.find(L0.infoBar, 'tick');
        const r = (tick || L0.infoBar).abs;
        Object.assign(n.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
      }
      n.textContent = text;
      clearTimeout(note.timer);
      note.timer = setTimeout(() => n.remove(), 6000);
    }
    // P6-PROF: each side's players as their kick-off archive records them
    // (the attribute bytes and the ability before kick-off: MATCH_PLAYER
    // +0x7bc and +0x80c, what the engine's match starts from): the home
    // side is club A of archive v, the away side club B of archive w on
    // its side there (compose.js). Keyed by the person (+0xc, the driver's
    // uid).
    function profilesOf(sp) {
      try {
        const C = root.CMEngineModules.require('io/compose.js'), PS = root.CMProfileScreen;
        const out = [new Map(), new Map()];
        const put = (bytes, team, s) => team.players.forEach(pl => out[s].set(pl.id, PS.fromArchive(bytes, pl.at[0])));
        put(sp.v, C.scan(sp.v).home, 0);
        put(sp.w, C.scan(sp.w)[sp.bSide], 1);
        return out;
      } catch (e) { console.warn('[play] no profile data: ' + (e && e.message || e)); return null; }
    }
    // P6-PROF (§17): the profile of a player over the match screen. Opened
    // while the ball is in play it pauses the match at once (022-024).
    // "Back To Match" returns to the match screen, paused, on the Overview;
    // the back arrow returns to where it came from (the tactics screen with
    // its edits, or the match screen as it was).
    function openProfile(s, p, from) {
      if (prof || !p || !screen) return;
      const st = driver.state;
      if (st.running && !st.finished) { driver.pause(); api.flow.push('profile:paused'); }
      if (waiting) cancelWaiting();
      const tm = driver.teams[s];
      const rec = nm && nm.profiles && nm.profiles[s] ? nm.profiles[s].get(p.uid) || null : null;
      // the condition as the tactics screen shows it (008c1bc0 of the
      // stats line +0x0d): the held state's when there is one
      let cond = p.condition == null ? null : p.condition;
      const held = driver.commands && driver.commands.held && driver.commands.held.side === s ? driver.commands.held.state : null;
      const q = held ? held.players.find(x => x.uid === p.uid) : null;
      if (q && q.condition != null) cond = q.condition;
      const under = from === 'tactics' && tac ? tac.el : null;
      if (under) under.style.visibility = 'hidden';
      const stage = app.querySelector('.cm-stage');
      prof = root.CMProfileScreen.open({
        stage, data, play, layout: screen.layout(), team: tm, side: s, own: s === side, person: p, profile: rec, condition: cond, from,
        date: st.fixture ? st.fixture.siDate || null : null,
        onClose: how => {
          prof = null;
          if (under) under.style.visibility = '';
          api.flow.push('profile:' + from + ':' + how);
          if (from === 'tactics') {
            // the left menu's "Back To Match" is the tactics screen's own
            // way back (its Confirm), taken after the profile is gone
            if (how === 'match' && tac) tac.action('cocc');
            return;
          }
          if (how === 'match' && !st.finished) screen.selectPanel('bmin', false);
          screen.update();
          api.flow.push('back:' + (driver.state.running ? 'running' : 'paused'));
        },
      });
    }
    function leave() {
      if (driver.state.running) driver.pause();
      own.onBack({ changes: changesOf(), finished: !!driver.state.finished, close });
    }
    if (own) api.leave = leave;
    // the match screen taken down (its engine stopped)
    function close() {
      if (driver && driver.engine && driver.engine.terminate) driver.engine.terminate();
      if (screen) screen.destroy();
      screen = null;
      app.textContent = '';
    }
    api.close = close;
    if (own) begin({ side: own.side, world: true });
    api.openProfile = openProfile;
    api.openTactics = openTactics;
    return api;
  }

  const api = { run, mockTeams };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPlay = api;
})(this);
