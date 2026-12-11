// P7-T2: the commentary text builder's helpers, ported from the original.
//
// 00969b70 (4.1.5): a team's formation as text, for the <fm> tag of the
// text builder 008ecb60 (which calls it with the tactics object at
// MATCH_TEAM +0x444 of the record's side +0xd and the record's value
// +0x10 as the code). code -1 means the object's own code (+0xd2c). When
// the team (+0x6c) has 11 or more in its list (+0x568) and the object's
// flags byte +0x878 has neither bit 0 nor 1, the code names a formation
// (unknown codes give ''); otherwise the formation is counted from the
// players of the team list (+0x4cc, count byte +0x528): only role bytes
// +0x8a6 of 1, 4 or 7 with bit 0 of the position flags (+0x882) clear,
// sorted into five counts by those flags, written "a[-b]-c[-d]-e" (b and
// d only when non-zero; d is never counted: its test is inside c's).
//
// m: the match memory (src/core/mem.js); tac: the tactics object address.
(function (root) {
  'use strict';
  // code -> formation (the strings 00969b70 picks; football formations,
  // not game text)
  const NAMED = new Map([
    [0xeb, '2-3-5'], [0xf4, '2-4-4'], [0xfd, '2-5-3'], [0x145, '3-2-5'], [0x14e, '3-3-4'], [0x157, '3-4-3'],
    [0x160, '3-5-2'], [0x1a8, '4-2-4'], [0x1b1, '4-3-3'], [0x1c3, '4-5-1'], [0x20b, '5-2-3'], [0x21d, '5-4-1'],
    [0xd54, '3-4-1-2'], [0xd5d, '3-4-2-1'], [0x1024, '4-1-3-2'], [0x1087, '4-2-3-1'], [0x10d8, '4-3-1-2'],
    [0x10e1, '4-3-2-1'], [0x113b, '4-4-1-1'], [0xa0fc, '4-1-2-1-2'], [0xa15f, '4-1-3-1-1'], [0xa548, '4-2-3-1'],
    [0xaca9, '4-4-2'], [0xacaa, '4-4-2'], [0xacab, '4-4-2'],
    [0xcfd1, '5-3-2'], [0xcfd2, '5-3-2'], [0xcfd3, '5-3-2'], [0xcfd5, '5-3-2'],
  ]);
  const i8 = v => (v << 24) >> 24;

  function formation(m, tac, code) {
    if ((code | 0) === -1) code = m.i32(tac + 0xd2c);
    code |= 0;
    const team = m.u32(tac + 0x6c);
    if (!(m.i32(team + 0x568) < 0xb) && (m.u8(tac + 0x878) & 3) === 0) return NAMED.get(code) || '';
    let a = 0, b = 0, c = 0, d = 0, e = 0;
    const n = m.u8(team + 0x528);
    for (let k = 0; k < n; k++) {
      const p = m.u32(team + 0x4cc + 4 * k);
      const role = m.u8(p + 0x8a6);
      if (role !== 1 && role !== 4 && role !== 7) continue;
      const f = m.u16(p + 0x882);
      if (f & 1) continue;
      if ((f & 6) || ((f & 8) && (f & 0x880))) { a = i8(a + 1); continue; }
      if (f & 8) { b = i8(b + 1); continue; }
      if ((f & 0x30) && (f & 0x700)) { c = i8(c + 1); continue; }
      if (f & 0x40) { e = i8(e + 1); continue; }
      if ((f & 0x20) && (f & 0x700)) d = i8(d + 1);
      else c = i8(c + 1);
    }
    let s = String(a);
    if (b) s += '-' + b;
    s += '-' + c;
    if (d) s += '-' + d;
    return s + '-' + e;
  }

  // ------------------------------------------------------------------
  // 008ecb60: one commentary record -> its lines.
  //
  // rec: the record's 24 bytes (code +0, variant +2, tick +4, people
  // indexes +0xc / +0xe with their sides +0xd / +0xf, value +0x10, ...);
  // cfg: src/io/event-config.js loadConfig output (the game's table);
  // flags: 1 the live bar (INGAME), 4 the REPORT text, 8 a replay.
  // Returns null when the original returns 0 (silent event, no text), else
  // { lines, flag } (flag: the event's byte +3, which the caller gets).
  //
  // The line is built as the original builds its format: game tags become
  // the formatter's own tags, which the formatter then fills from the
  // bound people and teams (names from the person's name object at +0x788,
  // teams from the club's at +0x4a8): names() below does that part.
  const PERSON_TAGS = [['<p1>', 4, 0, false], ['<P1>', 4, 0, false], ['<P>', 3, 0, false], ['<p>', 3, 0, false]];
  const startsAt = (s, pos, tag) => s.startsWith(tag, pos);
  const startsAtNoCase = (s, pos, tag) => s.substr(pos, tag.length).toUpperCase() === tag.toUpperCase();

  function build(m, mt, rec, cfg, flags, names) {
    const code = (rec[0] | (rec[1] << 8)) << 16 >> 16;
    const r = cfg.records[(code - 8000) | 0];
    if (!r || r.bytes[1]) return null;                 // silent (byte +1)
    let vi = (rec[2] | (rec[3] << 8)) << 16 >> 16;
    if (vi < 0 || r.variants.length - 1 < vi) vi = 0;
    const v = r.variants[vi];
    let text;
    if (flags & 4) text = v ? v.text[1] : '';
    else if (flags & 8) {
      if (v && v.text[2] !== '') {
        if (v.text[2] === 'NO_REPLAY_TEXT') return null;
        text = v.text[2];
      } else if ((code >= 0x21f1 && code <= 0x21fe && code !== 0x21f5 && code !== 0x21f6 && code !== 0x21f7 && code !== 0x21f8) ||
                 (code >= 0x2200 && code <= 0x2208) || code === 0x1f5b) return null;
      else if (code === 0x1fd2 || code === 0x1fd3 || code === 0x200a) text = v ? v.text[0] : '';
      else text = v ? v.text[1] : '';
    } else text = v ? v.text[0] : '';
    if (!text) return null;
    const i32 = o => rec[o] | (rec[o + 1] << 8) | (rec[o + 2] << 16) | (rec[o + 3] << 24);
    const s8 = o => (rec[o] << 24) >> 24;
    const tick = i32(4), value = i32(0x10);
    const lines = [];
    let line = '', persons = [], teams = [], comp = 0, upper = false;
    const team = side => m.u32((mt + 0x88 + 4 * side) >>> 0);
    const person = (idxAt, sideAt) => {
      const k = s8(idxAt) < 1 ? 0 : s8(idxAt);
      return m.u32((team(s8(sideAt)) + 0x4cc + 4 * k) >>> 0);
    };
    const finish = () => {
      let out = names.fill(line, persons, teams, comp);
      if (upper) out = names.upper(out);
      lines.push(out);
      line = ''; persons = []; teams = []; comp = 0; upper = false;
    };
    const personTag = (p, up) => {
      persons.push(p);
      const sur = m.u8(p + 0x784) === 0 && ((m.i32(p + 8) - tick) % 5) !== 0;
      line += '<%person#' + persons.length + (sur ? '-surname>' : '>');
      if (up) upper = true;
    };
    const teamTag = side => { teams.push(team(side)); line += '<%team#' + teams.length + '-short-notype>'; };
    let i = 0;
    while (i < text.length) {
      const ch = text[i];
      if (ch === '|') { finish(); i++; continue; }
      if (ch !== '<') { line += ch; i++; continue; }
      if (startsAt(text, i, '<p1>') || startsAt(text, i, '<P1>')) { personTag(person(0xc, 0xd), false); i += 4; }
      else if (startsAt(text, i, '<P>') || startsAt(text, i, '<p>')) { personTag(person(0xc, 0xd), false); i += 3; }
      else if (startsAtNoCase(text, i, '<p1c>') || startsAtNoCase(text, i, '<pc>')) { personTag(person(0xc, 0xd), true); i += 5; }
      else if (startsAt(text, i, '<p2>') || startsAt(text, i, '<P2>')) { personTag(person(0xe, 0xf), false); i += 4; }
      else if (startsAtNoCase(text, i, '<p2c>')) { personTag(person(0xe, 0xf), true); i += 5; }
      else if (startsAt(text, i, '<t>') || startsAt(text, i, '<T>')) { teamTag(s8(0xd)); i += 3; }
      else if (startsAt(text, i, '<t1>') || startsAt(text, i, '<T1>')) { teamTag(s8(0xd)); i += 4; }
      else if (startsAt(text, i, '<TC>') || startsAt(text, i, '<tc>')) { teamTag(s8(0xd)); upper = true; i += 4; }
      else if (startsAt(text, i, '<t2>') || startsAt(text, i, '<T2>')) { teamTag(s8(0xf)); i += 4; }
      else if (startsAt(text, i, '<d>') || startsAt(text, i, '<D>')) { line += names.number(value); i += 3; }
      else if (startsAt(text, i, '<d1>') || startsAt(text, i, '<D1>')) { line += names.number(value + 1); i += 4; }
      else if (startsAt(text, i, '<n>')) { line += names.nth(value); i += 3; }
      else if (startsAt(text, i, '<N>')) { line += names.number(value); i += 3; }
      else if (startsAt(text, i, '<o>') || startsAt(text, i, '<O>')) { i += 3; }
      else if (startsAt(text, i, '<y>') || startsAt(text, i, '<Y>')) { i += 3; }
      else if (startsAt(text, i, '<r>') || startsAt(text, i, '<R>')) { i += 3; }
      else if (startsAt(text, i, '<fm>')) { line += formation(m, m.u32(team(s8(0xd)) + 0x444), value); i += 4; }
      else if (startsAt(text, i, '<Rf>')) { line += names.text('The referee'); i += 4; }
      else if (startsAt(text, i, '<rf>')) { line += names.text('the referee'); i += 4; }
      else if (startsAt(text, i, '<c>') || startsAt(text, i, '<C>')) { comp = m.u32(mt + 0x18); line += '<%comp#1-short>'; i += 3; }
      else { line += '<'; i++; }
    }
    // the last line only: a line holding "1 minutes" is replaced whole
    // (names.oneMinute gives the replacement, from the game's text)
    if (line.indexOf('1 minutes') >= 0 && names.oneMinute) line = names.oneMinute();
    finish();
    return { lines, flag: r.bytes[3] !== 0 ? 1 : 0 };
  }

  // The formatter's part for a match in memory (what 00979650 / 00979510
  // bind and the text formatter writes): people by the name object at
  // +0x788 (+0x14 first name, +0x18 second name: each an entry whose +0x10
  // is the name's STRING buffer: +4 length, +8 characters), teams by the
  // club's name object at MATCH_TEAM +0x4a8. text(s): the game's
  // translation of an English UI string (the caller's table, e.g. the
  // .ltf; s itself when it has none).
  function wstr(m, buf) {
    if (!buf) return '';
    const n = m.u16(buf + 4), p = m.u32(buf + 8);
    let s = '';
    for (let k = 0; k < n; k++) s += String.fromCharCode(m.u16(p + 2 * k));
    return s;
  }
  function ordinal(n) {
    const a = Math.abs(n) % 100, b = a % 10;
    return n + (a >= 11 && a <= 13 ? 'th' : b === 1 ? 'st' : b === 2 ? 'nd' : b === 3 ? 'rd' : 'th');
  }

  function memoryNames(m, opts) {
    opts = opts || {};
    const personName = (p, surnameOnly) => {
      const n = personNames(m, p);
      return n === null ? null : surnameOnly ? n.surname : n.name;
    };
    const teamName = t => (opts.teamName ? opts.teamName(t) : null);
    return {
      fill(line, persons, teams, comp) {
        return line.replace(/<%person#(\d)(-surname)?>/g, (all, k, sur) => {
          const p = persons[k - 1];
          const n = p ? personName(p, !!sur) : null;
          return n === null ? all : n;
        }).replace(/<%team#(\d)-short-notype>/g, (all, k) => {
          const n = teams[k - 1] ? teamName(teams[k - 1]) : null;
          return n === null ? all : n;
        });
      },
      upper: s => s.replace(/[a-z]/g, c => c.toUpperCase()),
      number: v => String(v | 0),
      // "<%number#1-nth>": the formatter's English ordinal suffix, kept in
      // the Chinese edition (seen in the oracle: 1 -> 1st)
      nth: v => (opts.nth ? opts.nth(v) : ordinal(v | 0)),
      text: s => (opts.text ? opts.text(s) : s),
      oneMinute: opts.oneMinute || null,
    };
  }

  // A person's two name forms as the text builder's formatter writes them
  // (<%person#k> / <%person#k-surname>): the forms of his database
  // person's name object (+0x788 -> +0x14 first, +0x18 second, +0x1c a
  // common name that stands for both); null when +0x788 is 0.
  // A page world (src/core/unpack.js default input, kickoff-build.js) keeps
  // at +0x788 a 16-byte database handle in the segment m.handles, not the
  // database person: his name object is not in the world. The archive's
  // copies on the person (STRINGs +0x78c full name, +0x798 surname) are
  // then read: in Unicorn kick-offs they equal the name object's forms for
  // every person that has one (7 real matches, Korean common names
  // included, and new-8 against the original's records).
  function personNames(m, p) {
    const nm = m.u32(p + 0x788);
    if (!nm) return null;
    const h = m.handles;
    if (h && nm >= h.base && nm < h.base + h.bytes.length) {
      // their nodes are string handles too (kickoff-build.js): the text
      // at +8, ending with 0, no length at +4
      const z = a => { const node = m.u32(a + 4), t = node ? m.u32(node + 8) : 0; let o = ''; for (let i = 0; t; i++) { const c = m.u16(t + 2 * i); if (!c) break; o += String.fromCharCode(c); } return o; };
      return { name: z(p + 0x78c), surname: z(p + 0x798) };
    }
    const part = off => { const e = m.u32(nm + off); return e ? wstr(m, m.u32(e + 0x10)) : ''; };
    const common = part(0x1c);
    if (common) return { name: common, surname: common };
    const first = part(0x14), second = part(0x18);
    return { name: first && second ? first + ' ' + second : first || second, surname: second };
  }

  const api = { formation, NAMED, build, memoryNames, personNames };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMTextBuilder = api;
})(this);
