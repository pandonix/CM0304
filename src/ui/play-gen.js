// Build-time step for the player's single-match page (src/play.html, stream
// P6-T1): reads the original's tactics screen definitions and their Chinese
// strings, and the club pool, and writes copy/ui-build/play-data.js
// (window.CM_PLAY_DATA). Run after src/build.py (which writes match-data.js):
//
//   node src/ui/play-gen.js [data dir]
//
// The output is derived from copyrighted game files and saves; it stays
// under copy/ (gitignored). P6-H1 inlines it into dist/cm0304-play.html.
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./layout.js');
const TX = require('./text-zh.js');
const PT = require('./play-text.js');
const PR = require('./profile-screen.js');

const ROOT = path.resolve(__dirname, '..', '..');

function readText(p) {
  const buf = fs.readFileSync(p);
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.toString('utf16le').replace(/^﻿/, '');
  return buf.toString('latin1');
}

// The club pool. First choice: stream P6-N1's pool (copy/new-matches/
// pool.json: clubs from the saves' kick-off archives, any pair can play).
// Until it exists: the engine worlds' index (copy/engine-worlds/index.js),
// where each world is one fixture of two clubs (pairs fixed).
function readPool() {
  const out = { kind: 'none', source: null, saves: {}, worlds: [] };
  // the engine worlds: fixtures the page's engine can play now
  const idx = path.join(ROOT, 'copy', 'engine-worlds', 'index.js');
  if (fs.existsSync(idx)) {
    const src = fs.readFileSync(idx, 'utf8');
    const m = /window\.CM_ENGINE_INDEX\s*=\s*(\{[\s\S]*\});?\s*$/.exec(src);
    if (m) out.worlds = JSON.parse(m[1]).matches.map(w => ({ name: w.name, save: w.save, date: w.date,
      home: { id: w.home.id, name: w.home.name, short: w.home.short }, away: { id: w.away.id, name: w.away.name, short: w.away.short } }));
  }
  const pool = path.join(ROOT, 'copy', 'new-matches', 'pool.json');
  if (fs.existsSync(pool)) {
    // N1's pool, slimmed to what the start screen shows: per save, per club
    // the latest archive (date, then id) and its match squad (shirt, full
    // name, pitch name), in the archive's squad order.
    const d = JSON.parse(fs.readFileSync(pool, 'utf8'));
    out.kind = 'pool'; out.source = 'copy/new-matches/pool.json';
    for (const [save, s] of Object.entries(d.saves || {})) {
      out.saves[save] = Object.values(s.clubs).map(c => {
        let best = null;
        for (const bc of Object.values(c.byComp || {})) for (const side of ['home', 'away']) {
          const a = bc[side];
          if (a && (!best || a.dateKey > best.dateKey || (a.dateKey === best.dateKey && a.archive > best.archive))) best = a;
        }
        return { id: c.id, name: c.name, short: c.short, human: !!c.human, archive: best ? best.archive : -1, date: best ? best.date : '',
          squad: best ? best.team.squad.map(p => [p.shirt, p.names[0], p.names[2] || p.names[1]]) : [] };
      });
    }
  } else if (out.worlds.length) {
    // until N1's pool exists: the clubs of the worlds, paired as they are
    out.kind = 'worlds'; out.source = 'copy/engine-worlds/index.js';
    for (const w of out.worlds) {
      const list = out.saves[w.save] = out.saves[w.save] || [];
      for (const c of [w.home, w.away]) if (!list.some(q => q.id === c.id)) list.push({ id: c.id, name: c.name, short: c.short, squad: [] });
    }
  }
  return out;
}

function main() {
  const dataDir = process.argv[2] || process.env.CM0304_DATA || path.join(ROOT, 'copy', 'CM0304-MC', 'data');
  const need = rel => {
    const p = path.join(dataDir, rel);
    if (!fs.existsSync(p)) { console.error('missing original file: ' + p); process.exit(3); }
    return p;
  };
  const trees = {
    tactics: L.parse(readText(need('screens/tactics.xml'))),
    teamSelection: L.parse(readText(need('panels/team_selection.xml'))),
    teamInstructions: L.parse(readText(need('panels/team_instructions.xml'))),
    teamSetPieces: L.parse(readText(need('panels/team_sp_instructions.xml'))),
    // P6-PROF: the Profile tab's panel (the three attribute boxes, colours)
    playerProfile: L.parse(readText(need('panels/player profile.xml'))),
  };
  // the stock tactics the File > Quick Load menu lists (data/tactics/*.tac)
  const tacDir = need('tactics');
  const stock = fs.readdirSync(tacDir).filter(n => /\.tac$/i.test(n)).map(n => n.replace(/\.tac$/i, '')).sort();

  const ltf = path.join(dataDir, 'languages', 'Chinese (Simplified).ltf');
  let lang = null;
  if (fs.existsSync(ltf)) {
    const keys = new Set(PT.KEYS);
    const walk = n => {
      if (!n) return;
      for (const k of ['text', 'title', 'hint', 'name']) if (n.props && typeof n.props[k] === 'string') keys.add(n.props[k]);
      for (const v of Object.values(n.props || {})) if (Array.isArray(v)) v.forEach(r => { if (r && r.name) keys.add(r.name); if (r && Array.isArray(r.itms)) r.itms.forEach(q => q && q.name && keys.add(q.name)); });
      (n.children || []).forEach(walk);
    };
    Object.values(trees).forEach(walk);
    stock.forEach(s => keys.add(s));
    // P6-PROF: attribute names (0071ddc0), titles and the special rows (007063f0)
    PR.KEYS.forEach(k => keys.add(k));
    const text = readText(ltf);
    lang = TX.parseLtf(text, [...keys]);
    // P6-S: strings named by their .ltf number (play-text.js LTF_IDS): the
    // exe's English keys of these messages are not kept in the repository
    const ids = new Set(Object.values(PT.LTF_IDS || {}).map(Number));
    for (const raw of text.split(/\r?\n/)) {
      const m = /^STR-(\d+): ?(.*)$/.exec(raw);
      if (m && ids.has(Number(m[1])) && m[2] !== '') lang['#' + m[1]] = m[2];
    }
  }
  const pool = readPool();
  // P6-LOOK: the message box's fill (skins/<skin>/graphics/boxes/dialog.xml:
  // its unnamed colour and 'tran'), the skin first, then its parents
  let dialogBox = null;
  for (const skin of ['ter', 'retro']) {
    const p = path.join(dataDir, 'skins', skin, 'graphics', 'boxes', 'dialog.xml');
    if (!fs.existsSync(p)) continue;
    const x = readText(p), set = L.parseSettings(x);
    const c = /<colour\s+red="(\d+)"\s+green="(\d+)"\s+blue="(\d+)"/.exec(x);
    dialogBox = { colour: c ? [+c[1], +c[2], +c[3]] : null, tran: typeof set.tran === 'number' ? set.tran : null };
    break;
  }
  const doc = { generated: 'play-gen.js from ' + path.basename(path.resolve(dataDir, '..')), trees, stock, lang, pool, dialogBox };
  const out = path.join(ROOT, 'copy', 'ui-build', 'play-data.js');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, '// Generated by src/ui/play-gen.js from the original game files and saves. Do not commit.\n'
    + 'window.CM_PLAY_DATA = ' + JSON.stringify(doc) + ';\n');
  console.log('wrote ' + path.relative(ROOT, out) + ' (' + (lang ? Object.keys(lang).length : 0) + ' original strings, '
    + stock.length + ' stock tactics, pool: ' + pool.kind + ')');
}

if (require.main === module) main();
module.exports = { readPool };
