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
  };
  const events = C.parseEventsCfg(readText(need('match events/events.cfg')));
  // Keep only what the UI uses: drop sound names and the extra fields.
  const slim = {};
  for (const k in events) {
    const e = events[k];
    const langs = {};
    for (const l in e.langs) langs[l] = e.langs[l].map(v => ({ duration: v.duration, ingame: v.ingame, report: v.report }));
    slim[k] = { id: e.id, importance: e.importance, langs };
  }
  const doc = {
    generated: 'gen-data.js from ' + path.basename(path.resolve(dataDir, '..')) + ', skin ' + skin,
    skin,
    settings: Object.assign({}, settings, skinSettings),
    trees,
    commentary: { source: 'data/match events/events.cfg', events: slim },
  };
  fs.writeFileSync(out, JSON.stringify(doc));
  console.log('wrote ' + out + ' (' + Object.keys(slim).length + ' commentary events)');
}

main();
