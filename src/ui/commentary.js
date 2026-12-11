// Match commentary: the original's text source and the UI's event -> text
// interface.
//
// Source (see docs/ui-notes.md): the original reads its commentary from
// `data/match events/events.cfg`, a UTF-16LE text file with 727 events, each
// in 14 languages including CHINESE_SIMPLIFIED. The loader is 008e50b0 and
// the text builder (tags, per-line colours) is 008e22c0. The file is
// copyrighted game data: build.py reads it from copy/ at build time and the
// result is never committed. Without it the UI falls back to the small
// PLACEHOLDER table below.
//
// Interface: the engine emits commentary events
//   { key: 'EVENT_SHOT_HEADER', variant: 2, team: 0|1, args: { p1, p2, t, ... } }
// The variant index is chosen by the engine (the original stores it in the
// incident, 008e22c0 reads param_2[1]), never by the UI, so the UI draws no
// random numbers.
(function (root) {
  'use strict';

  // ---------------------------------------------------- events.cfg ---

  // Format, one event:
  //   # EVENT_NAME
  //   = id, importance, f2..f8 [, SOUND_...]
  //   > weight, duration_ms [, x]           before every variant
  //   INGAME <LANG>: text with <tags>, '|' separates successive lines
  //   REPORT <LANG>: past-tense text for the match report
  //   REPLAY <LANG>: text used in replays (often empty)
  // Each language has its own list of variants, and the lists do not always
  // have the same length (38 events differ between English and Chinese), so
  // variants are kept per language. 008e22c0 looks the incident's variant
  // index up in the current language's list and uses variant 0 when the
  // index is out of range.
  function parseEventsCfg(text, langs) {
    langs = langs || ['ENGLISH', 'CHINESE_SIMPLIFIED'];
    const want = new Set(langs);
    const events = {};
    let ev = null, pending = null;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.replace(/\r$/, '');
      if (line.startsWith('# EVENT_')) {
        const name = line.slice(2).trim();
        ev = events[name] = { name, id: -1, importance: 0, fields: [], sounds: [], langs: {} };
        for (const l of langs) ev.langs[l] = [];
        continue;
      }
      if (!ev) continue;
      if (line.startsWith('=')) {
        const parts = line.slice(1).split(',').map(s => s.trim()).filter(s => s !== '');
        const nums = [];
        for (const p of parts) { if (/^-?\d+$/.test(p)) nums.push(Number(p)); else ev.sounds.push(p); }
        ev.id = nums[0];
        ev.importance = nums[1] || 0;
        ev.fields = nums.slice(1);
        continue;
      }
      if (line.startsWith('>')) {
        const nums = line.slice(1).split(',').map(s => s.trim()).filter(s => s !== '').map(Number);
        pending = { weight: nums[0] || 0, duration: nums[1] || 0, extra: nums.length > 2 ? nums[2] : null };
        continue;
      }
      const m = /^(INGAME|REPORT|REPLAY) ([A-Z_]+): ?(.*)$/.exec(line);
      if (!m) continue;
      const [, part, lang, body] = m;
      if (!want.has(lang)) continue;
      const list = ev.langs[lang];
      if (part === 'INGAME') {
        list.push({ weight: pending ? pending.weight : 0, duration: pending ? pending.duration : 0, extra: pending ? pending.extra : null, ingame: body, report: '' });
      } else if (part === 'REPORT' && list.length) {
        list[list.length - 1].report = body;
      } else if (part === 'REPLAY' && list.length && body.trim()) {
        list[list.length - 1].replay = body;
      }
    }
    return events;
  }

  // ------------------------------------------------------ placeholder ---

  // PLACEHOLDER: our own short Chinese lines, used only when events.cfg was
  // not available at build time. Not the original text.
  const PLACEHOLDER = {
    EVENT_WAIT: ['<p1> 控球'],
    EVENT_PASS_SHORT_FORWARD: ['<p1> 把球传给 <p2>'],
    EVENT_SHOT_JUST_WIDE: ['<p1> 射门稍稍偏出'],
    EVENT_TAKE_CORNER: ['<p1> 主罚角球'],
    EVENT_SHOT_HEADER: ['<p1> 头球攻门!'],
    EVENT_GOAL_SCORED: ['<tc> 进球了!!'],
    EVENT_GOALIE_OWN_GOAL: ['<p1> 打进乌龙球!!!'],
    EVENT_SCORED_PENALTY: ['<p1> 罚进点球!'],
    EVENT_MISSED_PENALTY: ['<p1> 罚失点球!'],
    EVENT_YELLOW_CARD: ['<Y><p1> 吃到黄牌'],
    EVENT_SECOND_YELLOW_CARD: ['<R><p1> 两黄变一红，被罚下场'],
    EVENT_SENT_OFF: ['<R><p1> 被红牌罚下'],
    EVENT_PLAYER_INJURED_FORCED_OFF: ['<p1> 受伤，无法坚持'],
    EVENT_SUBSTITUTION: ['<p1> 替换 <p2> 上场'],
    EVENT_KICK_OFF: ['<t> 开球'],
    EVENT_HALF_TIME_WHISTLE: ['上半场结束'],
    EVENT_FINAL_WHISTLE: ['全场比赛结束'],
  };

  function placeholderDb() {
    const events = {};
    for (const name in PLACEHOLDER) {
      events[name] = {
        name, id: -1, importance: /GOAL|PENALTY|RED/.test(name) ? 2 : (/YELLOW|INJUR|SUBST/.test(name) ? 1 : 0),
        fields: [], sounds: [], placeholder: true,
        langs: { CHINESE_SIMPLIFIED: PLACEHOLDER[name].map(t => ({ weight: 10, duration: 2000, extra: null, ingame: t, report: t })) },
      };
    }
    return { placeholder: true, events };
  }

  // ------------------------------------------------------- formatting ---

  // Fixed colours of the tag table in 008e22c0, stored as BGRA at
  // 00d313c8 (black), 00d313cc (white), 00d313e4 (red 224,0,0) and
  // 00d313f8 (yellow 255,240,0).
  const BLACK = [0, 0, 0], WHITE = [255, 255, 255], RED = [224, 0, 0], YELLOW = [255, 240, 0];

  // Which text a replay shows (008ecb60 with flag 8). The variant's own
  // REPLAY text when it has one (the marker NO_REPLAY_TEXT means none).
  // Otherwise by event code (8000 + the '=' id): substitutions (27) and the
  // match-story events 689..692, 697..702 and 704..712 show nothing; the
  // clinching, winning and landmark goals (146, 147, 202) show the INGAME
  // text; every other event shows its REPORT text.
  const REPLAY_SILENT = new Set([27, 689, 690, 691, 692, 697, 698, 699, 700, 701, 702,
    704, 705, 706, 707, 708, 709, 710, 711, 712]);
  const REPLAY_INGAME = new Set([146, 147, 202]);
  function replayTemplate(def, v) {
    if (v.replay) return v.replay === 'NO_REPLAY_TEXT' ? null : v.replay;
    if (REPLAY_SILENT.has(def.id)) return null;
    return REPLAY_INGAME.has(def.id) ? v.ingame : (v.report || null);
  }

  // The event with a given '=' id (an engine record's code - 8000).
  function byId(db, id) {
    if (!db.byId) {
      db.byId = {};
      for (const k in db.events) if (db.events[k].id >= 0) db.byId[db.events[k].id] = db.events[k];
    }
    return db.byId[id];
  }
  // Silent events: the '=' line's third number (table byte +1) set. The
  // bar skips them (00599010) and 008ecb60 builds no text.
  // The numbers after the id on the '=' line: 'fields' from the parser,
  // 'bytes' in the built page data (gen-data.js); [k] is the event
  // record's byte +k (P4-W4: the page read 'fields' only, so silent events
  // and byte +3 were never seen there).
  function eventByte(def, k) {
    const nums = def && (def.fields || def.bytes);
    return nums ? nums[k] | 0 : 0;
  }
  function silent(def) { return !!eventByte(def, 1); }

  // Build the lines of one commentary event.
  //   ev     { key | code, variant, team, side1?, side2?, args }
  //   db     { events } (from parseEventsCfg or placeholderDb)
  //   teams  [home, away], each { fg:[r,g,b], bg:[r,g,b], name }
  // Each line starts in the acting team's colours (foreground and
  // background, 008ecb60 at its top: the home pair when the record's side
  // byte +0xd is 0, the away pair otherwise); <Y> and <R> switch the line
  // to black on yellow / red, <O> to the other pair (home when the side is
  // 1, else away).
  // Tags of an engine record (008ecb60, 4.1.5): <p1> <P1> <p> <P> <p1c>
  // <pc> name the first person (slot +0xc of side +0xd), <p2> <P2> <p2c>
  // the second (+0xe / +0xf); a line with a 'c' person or team tag
  // (<p1c> <pc> <p2c> <tc> <TC>) is upper-cased whole (0097c030). <t> <T> <t1> <T1> <tc> <TC> are
  // the side +0xd team, <t2> <T2> the side +0xf team, all by short name.
  // <d> <D> <N> print the record's value +0x10, <d1> <D1> the value + 1,
  // <n> it as an ordinal; <Rf> / <rf> are the translated words "The
  // referee" / "the referee", not his name.
  function format(ev, db, teams, opts) {
    opts = opts || {};
    const lang = opts.lang || 'CHINESE_SIMPLIFIED';
    const part = opts.part || 'ingame';
    const def = db && (ev.key ? db.events[ev.key] : ev.code != null ? byId(db, ev.code) : null);
    if (!def || silent(def)) return null;
    let list = def.langs[lang];
    if (!list || !list.length) list = def.langs.ENGLISH;
    if (!list || !list.length) return null;
    let vi = ev.variant | 0;
    if (vi < 0 || vi >= list.length) vi = 0; // as the original does
    const v = list[vi];
    const tpl = part === 'replay' ? replayTemplate(def, v) : (v[part] || v.ingame);
    if (!tpl) return null;
    const sideByte = ev.side1 != null ? ev.side1 : ev.team;
    const side = sideByte === 0 ? 0 : 1;
    const own = teams && teams[side], other = teams && teams[sideByte === 1 ? 0 : 1];
    const baseFg = own ? own.fg : WHITE, baseBg = own ? own.bg : BLACK;
    const args = ev.args || {};
    const lines = tpl.split('|').map(seg => {
      let fg = baseFg, bg = baseBg, upper = false;
      const value = args.value | 0;
      let text = seg.replace(/<([A-Za-z0-9]+)>/g, (m, tag) => {
        switch (tag) {
          case 'Y': case 'y': fg = BLACK; bg = YELLOW; return '';
          case 'R': case 'r': fg = BLACK; bg = RED; return '';
          case 'O': case 'o': if (other) { fg = other.fg; bg = other.bg; } return '';
          case 'Rf': return args.Rf || (lang === 'ENGLISH' ? 'The referee' : '主裁判');
          case 'rf': return args.rf || (lang === 'ENGLISH' ? 'the referee' : '主裁判');
          case 'tc': case 'TC': upper = true; return args.tc || args.t || (own ? (own.short || own.name) : '');
          case 't': case 'T': case 'T1': return args.t || (own ? own.short || own.name : '');
          case 't1': return args.t1 || args.t || (own ? own.short || own.name : '');
          case 't2': case 'T2': return args.t2 || (other ? other.short || other.name : '');
          case 'p': case 'P': case 'P1': return args.p1 || '';
          case 'p1c': case 'pc': upper = true; return args.p1c || args.p1 || '';
          case 'p2c': upper = true; return args.p2 || '';
          case 'P2': return args.p2 || '';
          case 'd': case 'D': case 'N': return args[tag] != null ? String(args[tag]) : 'value' in args ? String(value) : '';
          case 'd1': case 'D1': return 'value' in args ? String(value + 1) : '';
          case 'n': return 'value' in args ? (lang === 'ENGLISH' ? ordinal(value) : '第' + value) : (args.n != null ? String(args.n) : '');
          default: return args[tag] != null ? String(args[tag]) : '';
        }
      }).replace(/\{s\}/g, lang === 'ENGLISH' ? "'s" : '').replace(/\s+/g, ' ').trim();
      if (upper) text = text.toUpperCase();
      // the pitch's card icon (0059a880): 008ec820 looks for <Y> / <y> in
      // the line, then 008ec9c0 for <R> / <r>
      const card = /<[Yy]>/.test(seg) ? 'yellow' : /<[Rr]>/.test(seg) ? 'red' : null;
      return card ? { text, fg, bg, card } : { text, fg, bg };
    });
    return { key: def.name, importance: def.importance, duration: v.duration || 2000, lines, placeholder: !!def.placeholder };
  }

  function ordinal(n) {
    const t = n % 100, u = n % 10;
    return n + (t >= 11 && t <= 13 ? 'th' : u === 1 ? 'st' : u === 2 ? 'nd' : u === 3 ? 'rd' : 'th');
  }

  // How long each line of a shown event stays on the bar, in ms (0059a880,
  // live view): every line but the last its variant time / speed; the last
  // max(time / speed, 3000), or 2000 / speed when the bar is running behind
  // (the branch that sets +0x2cc9). Speed is the Options value (0.5, 1, 2).
  function lineTimes(duration, lines, speed, behind) {
    const s = speed > 0 ? speed : 1, out = [];
    for (let i = 0; i < lines; i++) {
      if (i < lines - 1) out.push(Math.trunc(duration / s));
      else if (behind) out.push(Math.trunc(2000 / s));
      else out.push(Math.max(Math.trunc(duration / s), 3000));
    }
    return out;
  }

  // P7-T2 (?text=js): the commentary as the game's loader builds it.
  // table: gen-data.js commentary.table, one row per '=' id: [bytes, total,
  // [sound A, sound B], [[weight, ms, INGAME, REPORT, REPLAY], ...]].
  // tableConfig gives the loader's records (src/io/event-config.js shape)
  // for the engine's event table (eventTable: the sound names count);
  // fromTable a db for format() whose variant list for a code is the
  // game's own list for that id (008ecb60 reads the list of record
  // code - 8000), so 603, 604 and the last event 727 read as the game reads
  // them. Names come from the parsed events where the id matches.
  function tableConfig(table) {
    return { records: table.map(([bytes, total, sounds, vs]) => ({ bytes, total, sounds,
      variants: vs.map(v => ({ weight: v[0], ms: v[1], text: [v[2], v[3], v[4]] })) })) };
  }
  function fromTable(commentary) {
    const names = {};
    for (const k in commentary.events || {}) {
      const e = commentary.events[k];
      if (e.id >= 0 && !(e.id in names)) names[e.id] = k;
    }
    const events = {}, ids = {};
    commentary.table.forEach(([bytes, , , vs], id) => {
      if (!vs.length) return;
      const name = names[id] && commentary.events[names[id]].id === id ? names[id] : 'EVENT_' + id;
      const def = { name, id, importance: bytes[0], bytes, langs: {
        CHINESE_SIMPLIFIED: vs.map(v => Object.assign({ duration: v[1], ingame: v[2], report: v[3] }, v[4] ? { replay: v[4] } : {})) } };
      ids[id] = def;
      if (!(name in events)) events[name] = def;
    });
    return { source: commentary.source, events, byId: ids, table: commentary.table, fromTable: true };
  }

  const api = { tableConfig, fromTable, lineTimes, byId, silent, eventByte, parseEventsCfg, placeholderDb, format, replayTemplate, PLACEHOLDER, COLOURS: { BLACK, WHITE, RED, YELLOW } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMCommentary = api;
})(this);
