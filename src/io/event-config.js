// P7-T: the commentary event table as the game loads it.
//
// 008ef950 MATCH_EVENT_HANDLER::load_config (4.1.0 008e50b0) reads
// data/match events/events.cfg once per game language into the event list
// at 0x00eecb9c: 0x2d8 records (008ef6d0), cleared first by 008ef780. This
// module is that loader on the file's text; it holds no text of its own.
// Compared with the original run in Unicorn (tools/match-oracle/
// events_config_oracle.py) record by record: src/test/event-config.test.js.
//
// A record: bytes +0..+7 (the eight numbers after the id on its '=' line),
// the variant list (+8; count the short at +0x10), the total (+0x14), and
// two sound names (STRINGs at +0x18, +0x24). A variant (008ea0c0, 0x28
// bytes): weight (short +0), duration in ms (short +2) and three texts:
// INGAME (+4), REPORT (+0x10), REPLAY (+0x1c).
//
// The file, line by line (the stream's reader 009754e0 ends a line at CR,
// LF or CR LF; empty lines are skipped). The first character decides:
//   '#', CR, LF   nothing.
//   '='  ends the current event (below), then: the id, eight byte fields
//        and two sound names, comma separated (each field: white space
//        skipped, then up to the next comma; numbers by 0097a0f0). With no
//        comma after the id the line is an error and no event is current.
//   '>'  a variant: the last one is reused while it has no text at all,
//        else a new one is added; weight and duration fields. The record's
//        +0x14 keeps the largest weight seen (every language's).
//   'I', 'R', 'i', 'r'  a text line "<KIND> <LANGUAGE>: <text>": KIND is
//        INGAME, REPORT or anything else (REPLAY); a slot already holding
//        text is an error. Only ALL_LANGUAGES or the game's language is
//        kept: the text from the first non-blank after the colon to the end
//        of the line. Each '<' in it must be followed by one of
//        C D F N O P R T Y (either case), else an error (the text stays).
//   anything else: an error.
// Ending an event ('=' only: the file's last event is never ended): a last
// variant with no text is dropped; no variant at all is an error; the
// total becomes 10 x the largest weight, each variant's weight becomes
// trunc(total / weight) (a weight of 0 divides by zero: the game stops),
// a variant without INGAME text is an error; the total then becomes the
// sum of the new weights.
// Errors (00981390 shows a message) do not stop the load; they are listed
// in `errors` as { line, what }.
(function (root) {
  'use strict';
  const COUNT = 0x2d8;
  const isBlank = c => c === 0x20 || c === 9 || c === 10 || c === 13;     // 00979ab0
  const ALLOWED = new Set('CDFNOPRTYcdfnoprty'.split('').map(ch => ch.charCodeAt(0)));
  const i16 = v => (v << 16) >> 16;

  // The C runtime's wcstol(s, 0, 10) on the units of a field.
  function wcstol(u) {
    let i = 0;
    while (i < u.length && (u[i] === 0x20 || (u[i] >= 9 && u[i] <= 13))) i++;
    let neg = false;
    if (u[i] === 0x2b || u[i] === 0x2d) { neg = u[i] === 0x2d; i++; }
    let v = 0, any = false;
    while (i < u.length && u[i] >= 0x30 && u[i] <= 0x39) { v = v * 10 + (u[i] - 0x30); any = true; i++; if (v > 0x80000000) v = 0x80000000; }
    if (!any) return 0;
    v = neg ? -v : v;
    if (v > 0x7fffffff) v = 0x7fffffff;
    if (v < -0x80000000) v = -0x80000000;
    return v | 0;
  }

  // 0097a0f0 STRING -> int: "0x..." by swscanf; digits, blanks and one
  // '-' by wcstol; anything else packs the first characters into a tag.
  function number(u) {
    const n = u.length;
    const at = k => (k < n ? u[k] : 0);
    if (at(0) === 0x30 && n >= 1 && at(1) === 0x78) {
      let v = 0;                       // swscanf "%x" (no 0x number in the shipped file)
      for (let k = 2; k < n; k++) {
        const c = u[k];
        const d = c >= 0x30 && c <= 0x39 ? c - 0x30 : c >= 0x61 && c <= 0x66 ? c - 0x57 : c >= 0x41 && c <= 0x46 ? c - 0x37 : -1;
        if (d < 0) break;
        v = ((v * 16) + d) >>> 0;
      }
      return v | 0;
    }
    let minus = false, ok = true;
    for (let k = 0; k < n; k++) {
      const c = u[k];
      if (c === 0x2d) { if (minus) { ok = false; break; } minus = true; } else if (!(c >= 0x30 && c <= 0x39) && !isBlank(c) && c !== 9) { ok = false; break; }
    }
    if (ok) return wcstol(u);
    const c0 = at(0), c1 = n >= 1 ? at(1) : 0, c2 = n >= 2 ? at(2) : 0, c3 = n >= 3 ? at(3) : 0;
    if (n === 1) return ((c0 << 24) | 0x202020) | 0;
    if (n === 2) return ((((c0 << 8) | (c1 & 0xff)) << 16) | 0x2020) | 0;
    if (n === 3) return ((((((c0 << 8) | (c1 & 0xff)) << 8) | (c2 & 0xff)) << 8) | 0x20) | 0;
    return ((((((c0 << 8) | (c1 & 0xff)) << 8) | (c2 & 0xff)) << 8) | (c3 & 0xff)) | 0;
  }

  function lines(text) {
    const out = [];
    let cur = [];
    for (let k = 0; k < text.length; k++) {
      const c = text.charCodeAt(k);
      if (c === 13 || c === 10) {
        out.push(cur);
        cur = [];
        if (c === 13 && text.charCodeAt(k + 1) === 10) k++;
      } else cur.push(c);
    }
    out.push(cur);
    return out;
  }
  const str = u => String.fromCharCode(...u);

  // prevSounds: a reload (008ef780 on a list that has records) clears the
  // bytes, the variants and the total but keeps both sound names, which an
  // '=' line only replaces when its field is not empty.
  function newRecord(prevSounds) {
    return { bytes: [0, 0, 0, 0, 0, 0, 0, 0], variants: [], total: 0, sounds: prevSounds ? prevSounds.slice() : ['', ''] };
  }

  // text: the file's characters (no byte-order mark); lang: the game
  // language's name as the loader spells it (CHINESE_SIMPLIFIED for 4.1.5's
  // Chinese id 0xf4242, ENGLISH by default; langName). prev: the table a
  // previous load built (a load for another language), or none.
  function loadConfig(text, lang, prev) {
    const records = [];
    for (let i = 0; i < COUNT; i++) records.push(newRecord(prev ? prev.records[i].sounds : null));
    const errors = [];
    let cur = -1, lineNo = 0;
    const err = what => errors.push({ line: lineNo, what });
    const empty = v => v.text[0] === '' && v.text[1] === '' && v.text[2] === '';
    const get = id => {
      if (!(id >= 0 && id < COUNT)) throw new Error(`event id ${id} outside the list (the game asserts)`);
      return records[id];
    };
    function finish(id) {
      const r = get(id);
      if (r.variants.length && empty(r.variants[r.variants.length - 1])) r.variants.pop();
      if (r.variants.length === 0) err('no text');
      r.total = (r.total * 10) | 0;
      let sum = 0;
      for (const v of r.variants) {
        if (v.text[0] === '') err('no game text');
        if (v.weight === 0) throw new Error(`event ${id}: a variant weight of 0 divides by zero (the game stops)`);
        v.weight = i16(Math.trunc(r.total / v.weight));
        sum = (sum + v.weight) | 0;
      }
      r.total = sum;
    }
    for (const u of lines(text)) {
      lineNo++;
      const n = u.length;
      if (n === 0) continue;
      const at = k => (k <= n ? (k < n ? u[k] : 0) : 0);
      let pos = 0;
      const skipBlank = () => { while (pos < n && isBlank(at(pos))) pos++; };
      const field = () => { const f = []; while (pos < n && at(pos) !== 0x2c) { f.push(at(pos)); pos++; } return f; };
      const comma = () => { if (at(pos) === 0x2c) pos++; };
      const c0 = u[0];
      if (c0 === 10 || c0 === 13 || c0 === 0x23) continue;
      if (c0 === 0x3d) {                                  // '='
        if (cur !== -1) finish(cur);
        pos = 1;
        if (pos < n) skipBlank();
        const f = field();
        if (!(pos < n)) { err('no event id'); cur = -1; continue; }
        const id = number(f);
        comma();
        const r = get(id);
        for (let k = 0; k < 8; k++) {
          skipBlank();
          r.bytes[k] = number(field()) & 0xff;
          comma();
        }
        skipBlank();
        let s = field();
        if (s.length) r.sounds[0] = str(s);
        comma();
        if (pos < n) skipBlank();
        s = field();
        if (s.length) r.sounds[1] = str(s);
        cur = id;
      } else if (c0 === 0x3e) {                           // '>'
        if (cur === -1) { err('variant before event'); continue; }
        const r = get(cur);
        let v = r.variants[r.variants.length - 1];
        if (!v || !empty(v)) { v = { weight: 0, ms: 0, text: ['', '', ''] }; r.variants.push(v); }
        pos = 1;
        if (pos < n) skipBlank();
        v.weight = i16(number(field()));
        if (v.weight > r.total) r.total = v.weight;
        comma();
        skipBlank();
        v.ms = i16(number(field()));
      } else if (c0 === 0x49 || c0 === 0x52 || c0 === 0x69 || c0 === 0x72) {
        if (cur === -1) { err('text before event'); continue; }
        const r = get(cur);
        if (r.variants.length === 0) { err('text before variant'); continue; }
        const kind = [];
        while (pos < n && !isBlank(at(pos))) { kind.push(at(pos)); pos++; }
        const k = str(kind);
        const slot = k === 'INGAME' ? 0 : k === 'REPORT' ? 1 : 2;
        const v = r.variants[r.variants.length - 1];
        if (v.text[slot] !== '') { err('text already loaded'); continue; }
        skipBlank();
        const lg = [];
        while (pos < n && at(pos) !== 0x3a) { lg.push(at(pos)); pos++; }
        if (!(pos < n)) { err('no language'); cur = -1; continue; }
        const name = str(lg);
        if (name !== 'ALL_LANGUAGES' && name !== lang) continue;
        if (at(pos) === 0x3a) pos++;
        skipBlank();
        const t = u.slice(pos, n);
        v.text[slot] = str(t);
        for (let i = 0; i < t.length; i++) {
          if (t[i] === 0x3c && !ALLOWED.has(i + 1 < t.length ? t[i + 1] : 0)) err('unknown text marker');
        }
      } else {
        err('unknown line');
      }
    }
    return { records, errors, lang };
  }

  // The model src/core/events.js asks for (m.eventTable): per record the
  // variant count, total, weight(k), and followA / followB: the lengths of
  // the two sound names (the shorts at +4 of the STRING buffers +0x1c /
  // +0x28). bytes(id) gives the record's eight bytes (highlights).
  function eventTable(cfg) {
    const recs = cfg.records.map(r => ({
      variants: r.variants.length, total: r.total, weight: k => (r.variants[k] ? r.variants[k].weight : 0),
      followA: r.sounds[0].length, followB: r.sounds[1].length,
    }));
    return { get: i => recs[i], bytes: i => (cfg.records[i] ? cfg.records[i].bytes : null), config: cfg };
  }

  // 008ef950's language name for the game language id (the language
  // object at 0x00d54f6c, vtable +8; -1 when there is none): the names the
  // INGAME / REPORT / REPLAY lines carry. 4.1.5 Chinese is 0xf4242.
  const LANG_BY_ID = new Map([[6, 'CZECH'], [7, 'DUTCH'], [10, 'FRENCH'], [11, 'GERMAN'], [15, 'ITALIAN'],
    [16, 'JAPANESE'], [17, 'KOREAN'], [18, 'POLISH'], [19, 'PORTUGUESE'], [22, 'NORWEGIAN'], [24, 'SPANISH'],
    [25, 'TURKISH'], [30, 'SWEDISH'], [32, 'DANISH'], [0xf4242, 'CHINESE_SIMPLIFIED']]);
  function langName(id) {
    return LANG_BY_ID.get(id == null ? -1 : id | 0) || 'ENGLISH';
  }

  const api = { COUNT, loadConfig, eventTable, number, lines, langName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMEventConfig = api;
})(this);
