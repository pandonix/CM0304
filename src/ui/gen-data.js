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
const EC = require('../io/event-config.js');
module.exports = { readPcx: buf => readPcx(buf) };

function tableOf(text) {
  return EC.loadConfig(text, 'CHINESE_SIMPLIFIED').records.map(r => [r.bytes, r.total, r.sounds, r.variants.map(v => [v.weight, v.ms, ...v.text])]);
}

function readText(p) {
  const buf = fs.readFileSync(p);
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.toString('utf16le').replace(/^﻿/, '');
  return buf.toString('latin1');
}

// ZSoft PCX, version 5, run-length encoded, 8 bits per plane (the border
// shade pictures in data/graphics/borders are 24-bit, three planes).
// Returns { w, h, px: [r, g, b, ...] }.
function readPcx(buf) {
  if (buf[0] !== 0x0a || buf[2] !== 1 || buf[3] !== 8) throw new Error('unsupported PCX');
  const w = buf.readUInt16LE(8) - buf.readUInt16LE(4) + 1, h = buf.readUInt16LE(10) - buf.readUInt16LE(6) + 1;
  const planes = buf[65], bpl = buf.readUInt16LE(66);
  const line = planes * bpl, raw = Buffer.alloc(line * h);
  let i = 128, o = 0;
  while (o < raw.length && i < buf.length) {
    const b = buf[i++];
    if (b >= 0xc0) { const n = b & 0x3f, v = buf[i++]; for (let k = 0; k < n && o < raw.length; k++) raw[o++] = v; }
    else raw[o++] = b;
  }
  const px = new Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 3; c++) px[3 * (y * w + x) + c] = raw[y * line + (planes === 3 ? c : 0) * bpl + x];
    }
  }
  return { w, h, px };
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
  // Keep only what the UI uses: drop sound names. bytes: the eight numbers
  // after the id (the event record's bytes +0..+7; the engine's highlight
  // rules read them, src/core/incidents.js).
  const slim = {};
  for (const k in events) {
    const e = events[k];
    const langs = {};
    for (const l in e.langs) langs[l] = e.langs[l].map(v => (Object.assign({ duration: v.duration, ingame: v.ingame, report: v.report }, v.replay ? { replay: v.replay } : {})));
    const bytes = e.fields.slice(0, 8);
    while (bytes.length < 8) bytes.push(0);
    slim[k] = { id: e.id, importance: e.importance, bytes, langs };
  }
  const doc = {
    generated: 'gen-data.js from ' + path.basename(path.resolve(dataDir, '..')) + ', skin ' + skin,
    skin,
    settings: Object.assign({}, settings, skinSettings),
    trees,
    // P7-T2: the table as the game's loader builds it (008ef950, src/io/
    // event-config.js, Chinese): per '=' id the eight bytes, the total, the
    // two sound names and the variants [weight, ms, INGAME, REPORT, REPLAY].
    // The page uses it behind ?text=js (engine table with the sound names;
    // commentary variant lists by id, commentary.js fromTable).
    commentary: { source: 'data/match events/events.cfg', events: slim, table: tableOf(readText(need('match events/events.cfg'))) },
    lang,
    // Border shade pictures of the box styles (box painter 0098dc00).
    borders: { thin: readPcx(fs.readFileSync(need('graphics/borders/thin_border_normal.pcx'))) },
  };
  fs.writeFileSync(out, JSON.stringify(doc));
  console.log('wrote ' + out + ' (' + Object.keys(slim).length + ' commentary events, ' + (lang ? Object.keys(lang).length + ' original UI strings' : 'no .ltf') + ')');
}

if (require.main === module) main();
