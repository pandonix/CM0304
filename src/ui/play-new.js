// P6-I1: the play page's new matches, built on demand in the browser.
//
// The pool (window.CM_PLAY_POOL, copy/ui-build/play-pool.js written by
// tools/match-oracle/play_pool.js from the saves) holds, per save and
// competition, the clubs and the pairs compose() accepts (every other pair
// is not offered), the source archives, the pre-match world and the save's
// kits and competition records. A pair becomes a match here:
//   spec(...)   the two archives (gunzipped), the pair's compose context,
//               new seeds, the side the player manages (a HUMAN manager:
//               MATCH_MANAGER +0x878 = 1, compose.js) and, after the
//               pre-match tactics screen, the team instructions chosen
//               (compose teamWord: the TACTICS word the archive carries)
//   start(...)  the engine driver: the worker builds the world itself
//               (engine-driver.js workerMain with world.compose,
//               src/io/new-match.js buildDoc); without a worker the page
//               thread builds and plays it (engine-driver.js create)
// startPool(P) gives the start screen's pool (play-start.js, kind
// 'compose'): one list per save and competition, each club with the
// opponents it can meet at home.
(function (root) {
  'use strict';


  function startPool(P) {
    const out = { kind: 'compose', source: 'copy/ui-build/play-pool.js', saves: {}, worlds: [], groups: {} };
    for (const g of P.groups) {
      let name = g.save + ' · ' + g.label;
      if (out.groups[name]) name += ' ' + g.competition;
      const opp = new Map();
      g.pairs.forEach((p, k) => {
        if (!opp.has(p[0])) opp.set(p[0], []);
        opp.get(p[0]).push(p[1]);
      });
      out.groups[name] = g.key;
      const list = out.saves[name] = out.saves[name] || [];
      for (const c of g.clubs) {
        list.push({ id: c.id, name: c.name, short: c.short, date: c.date, squad: c.squad, group: g.key, opponents: opp.get(c.id) || [] });
      }
    }
    return out;
  }

  function pairIndex(P, key, home, away) {
    const g = P.groups.find(x => x.key === key);
    if (!g) return -1;
    return g.pairs.findIndex(p => p[0] === home && p[1] === away);
  }

  async function gunzip64(s) {
    const bin = atob(s);
    const gz = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) gz[i] = bin.charCodeAt(i);
    const stream = new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  // new seeds: two numbers in 1..999, the range the saves' archives use
  // (tools/match-oracle/compose_new.js)
  const newSeeds = () => [1 + Math.floor(Math.random() * 999), 1 + Math.floor(Math.random() * 999)];

  async function spec(P, key, k, human, seeds, teamWord) {
    const g = P.groups.find(x => x.key === key);
    const p = g.pairs[k];
    const [v, w] = await Promise.all([gunzip64(P.archives[g.save][p[2]]), gunzip64(P.archives[g.save][p[3]])]);
    const s = { base: P.base, v, w, bSide: p[4] ? 'home' : 'away',
      ctx: { derbyPair: !!p[5], bOwnGroundHere: !!p[6], league: !!p[7] }, seeds: seeds || newSeeds(), human,
      kits: P.kits[g.save], database: P.database[g.save], eventWeights: P.eventWeights,
      name: 'new match', save: g.save, archive: 0 };
    if (teamWord) s.teamWord = teamWord;
    // P7-L: the fixture box's competition: a cup or European group's label
    // is its competition's name (play_pool.js GROUPS); a league derby's
    // group is labelled as derbies and the league's name is not in the pool
    if (!p[7] && g.label) s.fixtureNames = { competition: g.label };
    return s;
  }

  // the team instruction word of `side` in the archive, with the tactics
  // screen's team instructions (panel ids: commands.js PANEL) applied
  function teamWordWith(spec, side, instructions) {
    const C = root.CMEngineModules.require('io/compose.js');
    const MC = root.CMEngineModules.require('io/match-commands.js');
    const CC = root.CMCommands;
    const sc = side === 'home' ? C.scan(spec.v).home : C.scan(spec.w)[spec.bSide];
    let w = sc.teamWord >>> 0;
    let changed = false;
    for (const cmd of CC.instructionCommands(instructions)) {
      const grp = MC.TEAM_INSTRUCTIONS.find(x => x.id === cmd.group);
      if (!grp || !(cmd.value in grp.values)) continue;
      const mask = Object.values(grp.values).reduce((a, x) => a | x, 0);
      const nw = ((w & ~mask) | grp.values[cmd.value]) >>> 0;
      if (nw !== w) changed = true;
      w = nw;
    }
    return changed ? w : null;
  }

  // the driver for a spec: the worker builds and plays the match, or (no
  // worker, or it fails) the page thread does
  function start(sp, opts) {
    const ED = root.CMEngineDriver;
    // P7-L: the fixture box's competition goes to the frame driver; the
    // world (built by new-match.js, compared with node's) stays as it is
    if (sp.fixtureNames) opts = Object.assign({}, opts, { fixtureNames: sp.fixtureNames });
    const world = { compose: sp, name: 'new-match', save: sp.save, archive: sp.archive };
    const onPage = async () => {
      const bb = await ED.decode(sp.base);
      const built = root.CMEngineModules.require('io/new-match.js').buildDoc(sp, s => bb.get(s));
      return ED.create(built.doc, { get: x => x }, opts);
    };
    if (opts.worker === false || typeof Worker !== 'function') return onPage();
    let started;
    try { started = ED.startWorker(world, opts); } catch (e) { return onPage(); }
    return started.catch(e => { console.warn('[play] engine worker failed, playing on the page: ' + (e && e.message || e)); return onPage(); });
  }

  const api = { startPool, pairIndex, spec, start, teamWordWith, newSeeds, gunzip64 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPlayNew = api;
})(this);
