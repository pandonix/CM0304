// Build-time step (run by src/build.py): read the original's screen, panel,
// skin and commentary files from the local game directory and write one
// JSON document with the parsed widget trees, settings and commentary.
//
// usage: node src/ui/gen-data.js <game data dir> <skin> <out.json>
//
// The output is derived from copyrighted game files; build.py writes it
// under copy/ (gitignored) or inlines it into dist/, never into src/.
'use strict';
const fs = require('fs');
const path = require('path');
const L = require('./layout.js');
const C = require('./commentary.js');
const TX = require('./text-zh.js');

function readText(p) {
  const buf = fs.readFileSync(p);
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.toString('utf16le').replace(/^﻿/, '');
  return buf.toString('latin1');
}

function main() {
  const [dataDir, skin, out] = process.argv.slice(2);
  if (!dataDir || !skin || !out) {
    console.error('usage: node gen-data.js <data dir> <skin> <out.json>');
    process.exit(2);
  }
  const need = rel => {
    const p = path.join(dataDir, rel);
    if (!fs.existsSync(p)) {
      console.error('missing original file: ' + p);
      process.exit(3);
    }
    return p;
  };
  const skinDir = path.join('skins', skin);
  const settings = L.parseSettings(readText(need('settings.xml')));
  const skinSettings = L.parseSettings(readText(need(path.join(skinDir, skin + '.xml'))));
  const trees = {
    match: L.parse(readText(need('screens/match.xml'))),
    controls: L.parse(readText(need('panels/match controls.xml'))),
    global: L.parse(readText(need(path.join(skinDir, 'panels/global panels.xml')))),
    menuBar: L.parse(readText(need(path.join(skinDir, 'panels/cm4 menu bar.xml')))),
    infoBar: L.parse(readText(need(path.join(skinDir, 'panels/infobar.xml')))),
    titleBar: L.parse(readText(need(path.join(skinDir, 'panels/match title bar.xml')))),
    // LEAGUE_STAGE_PANEL properties (nlay / xlay, row styles, column styles):
    // the match league table panel builds one of these per stage (006f6770).
    leagueStage: L.parse(readText(need('panels/league stage.xml'))),
  };
  const events = C.parseEventsCfg(readText(need('match events/events.cfg')));
  // The original's Chinese interface strings (only the Chinese edition has
  // the file): the keys the screen asks for plus every text of the XML trees.
  const ltf = path.join(dataDir, 'languages', 'Chinese (Simplified).ltf');
  let lang = null;
  if (fs.existsSync(ltf)) {
    const keys = new Set(TX.ORIGINAL_KEYS);
    const walk = n => { if (!n) return; for (const k of ['text', 'title', 'hint']) if (n.props && typeof n.props[k] === 'string') keys.add(n.props[k]);
      if (n.props && Array.isArray(n.props.itms)) n.props.itms.forEach(r => r && r.name && keys.add(r.name));
      (n.children || []).forEach(walk); };
    Object.values(trees).forEach(walk);
    lang = TX.parseLtf(readText(ltf), [...keys]);
  }
  // Keep only what the UI uses: drop sound names and the extra fields.
  const slim = {};
  for (const k in events) {
    const e = events[k];
    const langs = {};
    for (const l in e.langs) langs[l] = e.langs[l].map(v => (Object.assign({ duration: v.duration, ingame: v.ingame, report: v.report }, v.replay ? { replay: v.replay } : {})));
    slim[k] = { id: e.id, importance: e.importance, langs };
  }
  const doc = {
    generated: 'gen-data.js from ' + path.basename(path.resolve(dataDir, '..')) + ', skin ' + skin,
    skin,
    settings: Object.assign({}, settings, skinSettings),
    trees,
    commentary: { source: 'data/match events/events.cfg', events: slim },
    lang,
  };
  fs.writeFileSync(out, JSON.stringify(doc));
  console.log('wrote ' + out + ' (' + Object.keys(slim).length + ' commentary events, ' + (lang ? Object.keys(lang).length + ' original UI strings' : 'no .ltf') + ')');
}

main();
