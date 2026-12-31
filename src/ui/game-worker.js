// W2C: the game itself in a Web Worker of the game page (src/game.html).
//
// The worker runs the whole ported game (src/game/game-host.js) on a saved
// state and answers the page's requests one at a time through
// src/game/game-client.js; nothing here knows a rule of the game.
//   in:  { id, type, ... }     out: { id, ok, value | error, at } and
//        { progress: { date, passes } } while days go by
//   init     { exe, state, top, game, files }   bytes; files: { path: bytes }
//   info                       date, club, squad, line-up, formation, next match
//   put { player, at }, drop { player }, swap { a, b }, clear { at }
//   advance                    the clock runs until his next match day, or the
//                              game stops by itself, or { type: 'pause' }
//   kickOff                    the match set up: the world the match screen plays
//   finish { changes }         the game's own match played with those changes
// src/build_pages.py puts the function's text in the page's worker script.
(function (root) {
  'use strict';
  function gameWorker(self, req) {
    const GM = req('game/game-mem.js'), GS = req('game/game-state.js'), Host = req('game/game-host.js');
    let g = null, base = null, opt = null, dictionary = null, played = '', paused = false, squad = null;
    const SQUAD = 16;                                        // (where the original takes the size of the squad from is not looked up)
    const day = () => { const d = g.date(); return d.year + '-' + d.day; };
    const nap = () => new Promise(ok => setTimeout(ok, 0));

    // the game's files as they are asked for (paths below its folder, in small letters)
    function provider(files) {
      const names = Object.keys(files);
      return { read: r => files[r] || null, isDir: r => r === '' || names.some(n => n.startsWith(r + '\\')),
        list(r) {
          const at = r === '' ? '' : r + '\\', out = new Map();
          for (const n of names) if (n.startsWith(at)) { const [x, more] = n.slice(at.length).split('\\'); out.set(x, [x, more !== undefined, more === undefined ? files[n].length : 0]); }
          return [...out.values()];
        } };
    }
    async function init(q) {
      GM.useExe(q.exe);
      base = GS.emptyState();
      GS.applyRecord(base, GS.decode(await GS.inflateAsync(q.state)));
      opt = { top: q.top, game: q.game, exe: q.exe, files: provider(q.files || {}) };
      dictionary = q.words || null;
      g = Host.open(base, opt);
      g.autosaveOff();                        // a page has no folder of saves (G4)
      return info();
    }
    // his men, named and rated once a day
    function men() {
      if (!squad || squad.day !== day()) {
        squad = { day: day(), list: g.squad().map(p => Object.assign({ id: p.id, ability: g.ability(p.record) }, g.personName(g.inner(p.record)))) };
      }
      return squad.list;
    }
    // his matches to come (the one just played left out), read again when the day changes
    let list = null;
    const results = [];                    // his matches played since the page was opened
    function next() {
      if (!list || list.day !== day()) list = { day: day(), of: g.schedule() };
      return played === day() ? list.of.filter(f => !today(f)) : list.of;
    }
    const today = f => f.year + '-' + f.day === day();
    const both = f => [f.home, f.away].map(x => ({ own: x === g.human().club, name: g.clubName(x) }));
    function fixture() {
      const f = next()[0];
      if (!f || !today(f)) return null;
      const c = g.check(f.record, SQUAD), clubs = both(f);
      const people = k => c[k].length;
      return { clubs, competition: g.recordName(g.R.m.u32(f.record + 4)), period: f.period, eleven: c.eleven, bench: c.bench, places: c.places, goalkeeper: c.goalkeeper,
        out: Object.fromEntries(['international', 'loaned', 'ineligible', 'banned', 'injured', 'noPermit', 'otherMatch', 'opposition', 'cupTied', 'absent'].map(k => [k, people(k)]).filter(x => x[1])) };
    }
    function info() {
      const h = g.human(), x = g.session();
      if (!h || !h.club) return { date: g.date(), club: null };
      return { date: g.date(), running: g.running(), club: g.clubName(h.club), squad: men(), lineup: g.lineup(), formation: g.formation(),
        fixture: fixture(), told: g.inbox().length,
        coming: next().filter(f => !today(f)).slice(0, 6).map(f => ({ date: { day: f.day, year: f.year, period: f.period }, clubs: both(f), competition: g.recordName(g.R.m.u32(f.record + 4)) })), results: results.slice(-6).reverse(), match: !!x && !g.watched(x).ended, played: played === day() };
    }
    // his news with their words, newest first; what was read once is kept
    const told = new Map();
    function news() {
      const all = g.inbox(), unread = all.filter(q => !told.has(q.id));
      if (unread.length) {
        const copy = Host.open(Host.state(g, base), opt);
        if (dictionary) copy.speak(dictionary);
        for (const q of unread) {
          let say;
          try { say = { heading: copy.words(q.record, false), text: copy.words(q.record, true) }; }
          catch (e) { say = { heading: '', text: '', missing: String((e && e.message) || e) }; }
          told.set(q.id, Object.assign(say, { id: q.id, kind: q.kind, date: { day: q.day, year: q.year, period: q.period } }));
        }
      }
      return { news: all.map(q => told.get(q.id)).reverse() };
    }
    // the league tables his club stands in
    const tables = () => ({ tables: g.tables().map(t => ({ competition: g.recordName(t.competition), group: t.group,
      rows: t.rows.map(r => Object.assign({}, r, { own: r.club === g.human().club, name: g.clubName(r.club) })) })) });
    async function advance() {
      paused = false;
      if (!g.running()) g.go(7);
      for (let n = 1; ; n++) {
        g.pass();
        const x = g.session();
        if (x && !g.watched(x).ended) return Object.assign(info(), { stopped: 'match' });
        if (next().some(today)) return Object.assign(info(), { stopped: 'matchDay' });
        if (!g.running()) return Object.assign(info(), { stopped: 'game' });
        self.postMessage({ progress: { date: g.date(), passes: n } });
        await nap();
        if (paused) return Object.assign(info(), { stopped: 'asked' });
      }
    }
    async function kickOff() {
      const from = day();
      while (day() === from) {
        const x = g.session();
        if (x && !g.watched(x).ended) {
          const doc = g.matchDoc(Host.open(Host.state(g, base), opt), x);
          return { doc, side: g.watched(x).side };
        }
        g.pass();
        self.postMessage({ progress: { date: g.date(), passes: 0 } });
        await nap();
      }
      return Object.assign(info(), { stopped: 'noMatch' });
    }
    function finish(q) {
      const x = g.session();
      if (x) {
        const f = next().find(today), of = f && { date: g.date(), clubs: both(f), competition: g.recordName(g.R.m.u32(f.record + 4)) };
        g.watchOut(q.changes || [], x);
        // the page's own match gives the goals (the game's session holds no
        // MATCH played to its end): the same match, when it ends at the same tick
        if (of) results.push(Object.assign(of, { score: q.score && g.watched(x).tick === q.tick ? q.score : null }));
      }
      played = day();
      const w = g.watched(x);
      return Object.assign(info(), { ended: !!w && w.ended, tick: w ? w.tick : 0 });
    }
    const DO = { init, info, news, tables, advance, kickOff, finish, put: q => { g.put(q.player, q.at); return info(); }, drop: q => { g.drop(q.player); return info(); },
      swap: q => { g.swap(q.a, q.b); return info(); }, clear: q => { g.clear(q.at); return info(); } };
    let line = Promise.resolve();
    self.onmessage = ev => {
      const q = ev.data;
      if (q.type === 'pause') { paused = true; return; }
      line = line.then(async () => {
        try {
          const value = await DO[q.type](q);
          const move = value.doc ? value.doc.segments.map(s => s.data.buffer) : [];
          self.postMessage({ id: q.id, ok: true, value }, move);
        } catch (e) {
          self.postMessage({ id: q.id, ok: false, error: String(e && e.message || e), at: g ? g.date() : null, stack: String(e && e.stack || '') });
        }
      });
    };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { gameWorker };
  else root.CMGameWorker = { gameWorker };
})(typeof globalThis !== 'undefined' ? globalThis : this);
