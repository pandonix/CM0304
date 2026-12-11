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
    const data = env.data, play = env.play, params = env.params || new URLSearchParams('');
    const allowMock = params.has('mock') || play.pool.kind !== 'worlds';
    let screen = null, driver = null, cmd = null, side = 0, sel = null, tac = null, waiting = null;
    const page = [null, null];      // per side: the lineup and tactics as the page has them
    const api = { get screen() { return screen; }, get driver() { return driver; }, get tactics() { return tac; },
      get commands() { return cmd; }, get side() { return side; }, page, notes: [], commits: [] };

    const start = root.CMPlayStart.create(app, { data, pool: play.pool, allowMock, onStart: begin });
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
      env.loadWorld(s.world).then(world => {
        const opts = { rate: Number(params.get('rate')) || 0 };
        const evs = data.commentary && data.commentary.events;
        if (evs) { opts.eventBytes = {}; Object.keys(evs).forEach(k => { if (evs[k].bytes && evs[k].id >= 0) opts.eventBytes[evs[k].id] = evs[k].bytes; }); }
        const useWorker = params.get('worker') !== '0' && typeof Worker === 'function';
        let started;
        try { started = useWorker ? root.CMEngineDriver.startWorker(world, opts) : root.CMEngineDriver.load(world, opts); }
        catch (e) { started = root.CMEngineDriver.load(world, opts); }
        if (useWorker) started = started.catch(() => root.CMEngineDriver.load(world, opts));
        return started;
      }).then(go, e => { msg.textContent = t('load_failed') + '：' + (e && e.message || e); console.error(e); });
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
        onBack: () => { location.href = location.pathname + location.search; },
      });
      root.cmMatch = { screen, driver };
      if (mock) note(t('mock_mode'));
      // before kick-off: the team's tactics screen over the paused match
      openTactics(side, false);
    }

    const person = (s, id) => driver.teams[s].squad ? driver.teams[s].squad.find(p => p.id === id)
      : driver.teams[s].players.concat(driver.teams[s].bench).find(p => p.id === id);

    function tacticsClicked(s, btn) {
      if (tac) return;
      if (waiting) { cancelWaiting(); return; }
      const st = driver.state;
      if (s !== side || st.finished || !st.running) {
        if (st.running && s !== side) driver.pause();
        return openTactics(s, st.time > 0 || st.half > 0);
      }
      // ball in play: wait for the next stoppage
      const lbl = btn.querySelector('.lbl');
      waiting = { btn, lbl, text: lbl ? lbl.textContent : '', s };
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
      const O1 = !!(driver.commands && root.CMCommands && typeof driver.cursor === 'function' && driver.commands.stops().length);
      if (O1) waiting.from = driver.cursor();
      const o1Stop = () => {
        const cur = driver.cursor();
        const stop = root.CMCommands.nextStop(driver.commands.stops(), waiting.from);
        return stop && cur >= stop[0] ? stop : null;
      };
      const poll = () => {
        if (!waiting) return;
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
    function cancelWaiting() {
      if (!waiting) return;
      root.cancelAnimationFrame(waiting.raf);
      if (waiting.lbl) waiting.lbl.textContent = waiting.text;
      waiting.btn.removeAttribute('aria-busy');
      waiting = null;
    }

    function openTactics(s, inMatch) {
      const pg = page[s], tm = driver.teams[s];
      const team = { name: tm.name, short: tm.short, fg: tm.fg, bg: tm.bg, squad: tm.squad || tm.players.concat(tm.bench),
        players: pg.onPitch.map(id => person(s, id)).filter(Boolean),
        bench: pg.bench.map(id => person(s, id)).filter(Boolean) };
      const model = root.CMTacticsModel.create(team, {
        inMatch, subsLeft: 3 - pg.subs, used: pg.off.slice(), tacticName: pg.tacticName,
        slots: pg.slots, instructions: pg.instructions, setPieces: pg.setPieces,
      });
      const stage = app.querySelector('.cm-stage');
      tac = root.CMTacticsScreen.open({
        stage, data, play, layout: screen.layout(), team, side: s, model, readOnly: s !== side,
        onClose: (changes, keep) => {
          tac = null;
          if (keep) commit(s, model, changes);
          else if (driver.commands && driver.commands.held) driver.commands.release();
        },
      });
      api.lastModel = model;
    }

    function commit(s, model, changes) {
      const pg = page[s], st = model.state;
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
      }
      // pitch places and instructions as the screen left them (kept on the
      // page also when the engine has not taken them yet)
      pg.slots = Object.assign({}, st.place);
      pg.instructions = Object.assign({}, st.instructions);
      pg.setPieces = Object.assign({}, st.setPieces);
      pg.tacticName = st.tacticName;
      pg.pending.push(...pending);
      if (pending.length) note(t(pending.some(c => c.type === 'substitution') ? 'sub_pending' : 'engine_pending'));
      if (held) {
        // the batch goes in at the stop, as the original's confirm does
        driver.commands.commit().then(r => {
          api.commits.push(r);
          if (!r || !r.ok) { console.warn('[play] engine refused the batch: ' + (r && r.error)); note(t('engine_pending')); driver.commands.release(); }
          screen.update();
        });
      }
      screen.update();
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
    api.openTactics = openTactics;
    return api;
  }

  const api = { run, mockTeams };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPlay = api;
})(this);
