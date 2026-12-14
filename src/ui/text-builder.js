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
  // m: the match memory; mt: the MATCH; rec: the record's 24 bytes (code
  // +0, variant +2, tick +4, time +8, people indexes +0xc / +0xe with their
  // sides +0xd / +0xf, value +0x10), changed in place as the original
  // changes its record (+2 set to 0 when the variant is out of range);
  // cfg: src/io/event-config.js loadConfig output (the game's table);
  // flags: 2 a "mm'ss " prefix on every line, 4 the REPORT text, 8 the
  // replay text (else the INGAME text); names: the formatter's part
  // (memoryNames below); opts.kits: the address of the caller's kit
  // source (+0x61c/+0x624 home, +0xca4/+0xcac away; 0 none); opts.colA /
  // opts.colB: the caller's two arrays of ten colours, written as the
  // original writes them (also when it returns 0); opts.state: an object
  // that gets unclosed = true when a line had a '<' or '[' never closed
  // (see clean).
  // Returns null when the original returns 0, else { lines, flag } (flag:
  // the event's byte +3 != 0, which the original stores for its caller).
  //
  // A line is built as the original builds it: game tags become the
  // formatter's tags (<%person#k[-surname]>, <%team#k-short-notype>,
  // <%comp#1-short>), bound at the end of the line ('|' or the end of the
  // text) by names.bind, the way 00979650 binds them.
  const towupper = c => (c >= 0x61 && c <= 0x7a ? c - 0x20 : c);   // the C runtime's, "C" locale
  // 0097c380(tag, pos, exact): the tag starts at pos (exact 0: both upper-cased first)
  function at(text, pos, tag, exact) {
    if (pos + tag.length > text.length) return false;
    for (let k = 0; k < tag.length; k++) {
      const a = text.charCodeAt(pos + k), b = tag.charCodeAt(k);
      if (exact ? a !== b : towupper(a) !== towupper(b)) return false;
    }
    return true;
  }
  const i16 = (r, o) => ((r[o] | (r[o + 1] << 8)) << 16) >> 16;
  const i32 = (r, o) => r[o] | (r[o + 1] << 8) | (r[o + 2] << 16) | (r[o + 3] << 24);
  const s8 = (r, o) => (r[o] << 24) >> 24;
  // the codes whose replay text, when empty, is 0 (none) or the INGAME
  // text (else the REPORT text): the two switches at 008ecd01
  function replayFallback(code) {
    if (code > 0x21f4) return (code >= 0x21f9 && code <= 0x21fe) || (code >= 0x2200 && code <= 0x2208) ? 'none' : 'report';
    if (code >= 0x21f1) return 'none';
    if (code === 0x1f5b) return 'none';
    if (code === 0x1fd2 || code === 0x1fd3 || code === 0x200a) return 'ingame';
    return 'report';
  }
  // _ftol: truncation; out of range gives the integer indefinite
  function ftol(x) {
    const t = Math.trunc(x);
    return t >= -2147483648 && t <= 2147483647 ? t | 0 : -2147483648;
  }
  function f64(m, a) {
    const dv = new DataView(new ArrayBuffer(8));
    dv.setUint32(0, m.u32(a), true);
    dv.setUint32(4, m.u32(a + 4), true);
    return dv.getFloat64(0, true);
  }
  // 009776b0(0) -> 0097c730: the STRING's markup pass, run on each line
  // before its tags are bound. Leading and trailing spaces are kept (taken
  // off and put back); other trailing white space (tab, CR, LF) goes; the
  // line goes through the game's translation (0097c320 -> 0097b7f0:
  // names.translate, the line itself when the table has no entry); then
  // from each '<' or '[': a doubled one stays single, "<%" is kept (a
  // formatter tag), anything else is cut up to and with its '>' or ']'.
  // A '<' or '[' that is never closed: the original cuts with the line's
  // length as the last index (one past its end), see below.
  const WS = [0x20, 0x09, 0x0a, 0x0d];
  function clean(line, names, state) {
    let lead = 0;
    while (lead < line.length && line.charCodeAt(lead) === 0x20) lead++;
    let trail = 0;
    for (let k = line.length - 1; k >= 0 && line.charCodeAt(k) === 0x20; k--) trail++;
    line = line.slice(lead);
    let end = line.length;
    while (end > 0 && WS.includes(line.charCodeAt(end - 1))) end--;
    line = names.translate(line.slice(0, end));
    const next = from => { for (let k = from; k < line.length; k++) { const c = line.charCodeAt(k); if (c === 0x3c || c === 0x5b) return k; } return line.length; };
    let i = next(0);
    while (i < line.length) {
      const c = line.charCodeAt(i), d = i + 1 < line.length ? line.charCodeAt(i + 1) : 0;
      if (d === c) { line = line.slice(0, i) + line.slice(i + 1); i = next(i + 1); continue; }
      if (d === 0x25) { i = next(i + 1); continue; }
      const close = c === 0x3c ? 0x3e : 0x5d;
      let j = i + 1;
      while (j < line.length && line.charCodeAt(j) !== close) j++;
      if (j >= line.length) {
        // 00481400(i, length): the part kept is i - 1 long (the character
        // before the '<' goes too); with i 0 the length becomes 0xffff and
        // the text is whatever memory follows (not modelled: state.unclosed)
        if (i === 0) { if (state) state.unclosed = true; line = ''; } else line = line.slice(0, i - 1);
        break;
      }
      line = line.slice(0, i) + line.slice(j + 1);
      i = next(i);
    }
    return ' '.repeat(lead) + line + ' '.repeat(trail);
  }

  // 00978b90 (the formatter, through each 00979650 bind): the first bind
  // of a line takes out every "{...}" group (a '{' at the start, or not
  // after '>' or ']', or right after a tag bound on the line, closed by a
  // '}' later in the line); the character after the '}' is then taken as it
  // is, even a '{'. A line no slot is bound to keeps them. The group's
  // effect on the tag (the shipped texts have "{upper}" only, in lines a
  // 'c' tag upper-cases) is not modelled: the oracle cases show none on
  // names.
  function braces(line, binds) {
    const boundEnd = i => {
      const s = line.lastIndexOf('<%', i);
      if (s < 0) return false;
      const mt = /^<%([a-z]+)#(\d+)(?:-[a-z_]+)*>$/.exec(line.slice(s, i));
      return !!mt && binds.some(([kind, k]) => kind === mt[1] && String(k) === mt[2]);
    };
    let out = '', i = 0;
    while (i < line.length) {
      const c = line[i];
      if (c === '{' && (i === 0 || (line[i - 1] !== '>' && line[i - 1] !== ']') || boundEnd(i))) {
        const j = line.indexOf('}', i + 1);
        if (j >= 0) {
          if (j + 1 < line.length) out += line[j + 1];
          i = j + 2;
          continue;
        }
      }
      out += c;
      i++;
    }
    return out;
  }

  // the exe's data the builder reads (constants in the image)
  const MIN_SCALE = 0x00be8b00, SEC_SCALE = 0x00be8f98;
  const YELLOW_A = 0x00d454f8, YELLOW_B = 0x00d45528, RED_B = 0x00d45514;
  const NO_REPLAY = 'NO_REPLAY_TEXT';            // the marker in events.cfg (a keyword of the file)

  function build(m, mt, rec, cfg, flags, names, opts) {
    opts = opts || {};
    const kits = opts.kits >>> 0;
    const colA = opts.colA || [], colB = opts.colB || [];
    const code = i16(rec, 0);
    const r = cfg.records[(code - 8000) | 0];
    if (r.bytes[1]) return null;                                   // silent
    if (kits) {
      for (let k = 0; k < 10; k++) {
        const home = rec[0xd] === 0;
        colA[k] = m.u32(kits + (home ? 0x61c : 0xca4));
        colB[k] = m.u32(kits + (home ? 0x624 : 0xcac));
      }
    }
    const count = r.variants.length;
    let vi = i16(rec, 2);
    if (vi < 0 || count - 1 < vi) { rec[2] = 0; rec[3] = 0; vi = 0; }
    const v = r.variants[vi];
    let text;
    if (flags & 4) text = v.text[1];
    else if (flags & 8) {
      if (v.text[2] !== '') {
        if (v.text[2] === NO_REPLAY) return null;
        text = v.text[2];
      } else {
        const f = replayFallback(code);
        if (f === 'none') return null;
        text = f === 'ingame' ? v.text[0] : v.text[1];
      }
    } else text = v.text[0];
    if (text.length === 0) return null;
    const flag = r.bytes[3] !== 0 ? 1 : 0;
    const prefix = flags & 2;
    const time = i32(rec, 8), tick = i32(rec, 4), value = i32(rec, 0x10);
    const lines = [];
    let line;
    // slots as the original keeps them (esp+0x38..): [0] [1] teams, [2] the
    // competition, [3] [4] people; a third person or team writes on
    const slot = [0, 0, 0, 0, 0, 0, 0, 0];
    let nP = 0, nT = 0, upper = false;
    if (prefix) {
      const t = time * f64(m, mt + 0xa0f48);
      line = names.prefix(ftol(t * f64(m, MIN_SCALE)), ftol(t * f64(m, SEC_SCALE)) % 60);
    } else line = '';
    const team = side => m.u32((mt + 0x88 + 4 * side) >>> 0);
    const person = (idxAt, sideAt) => {
      const k = s8(rec, idxAt) < 1 ? 0 : s8(rec, idxAt);
      return m.u32((team(s8(rec, sideAt)) + 0x4cc + 4 * k) >>> 0);
    };
    const bind = last => {
      const b = [];
      if (nP > 0 && m.u32(slot[3] + 0x788)) b.push(['person', 1, slot[3]]);
      if (nP > 1 && m.u32(slot[4] + 0x788)) b.push(['person', 2, slot[4]]);
      if (nT > 0 && m.u32(slot[0] + 0x4a8)) b.push(['team', 1, slot[0]]);
      // at a '|' the second team is bound as team 1 again (008ee9c3)
      if (nT > 1 && m.u32(slot[1] + 0x4a8)) b.push(['team', last ? 2 : 1, slot[1]]);
      if (slot[2]) b.push(['comp', 1, slot[2]]);
      line = clean(line, names, opts.state);
      if (b.length) line = braces(line, b);
      line = names.bind(line, b);
      if (upper) line = names.upper(line);
      lines.push(line);
    };
    const personTag = (p, up) => {
      nP++;
      if (nP + 2 < 8) slot[nP + 2] = p;
      const sur = m.u8(p + 0x784) === 0 && ((m.i32(p + 8) - tick) % 5) !== 0;
      line += '<%person#' + names.number(nP) + (sur ? '-surname>' : '>');
      if (up) upper = true;
    };
    const teamTag = (side, up) => {
      if (nT < 8) slot[nT] = team(side);
      nT++;
      line += '<%team#' + names.number(nT) + '-short-notype>';
      if (up) upper = true;
    };
    const colour = (a, b) => { const n = lines.length; colA[n] = a; colB[n] = b; };
    let i = 0;
    while (i < text.length) {
      const ch = text.charCodeAt(i);
      if (ch === 0x7c) {                                             // '|'
        bind(false);
        nT = 0; nP = 0; upper = false; slot[2] = 0;
        if (prefix) line = names.prefix((time / 0x1e0) | 0, ((time / 8) | 0) % 60);
        else line = '';
        i++;
        continue;
      }
      if (ch !== 0x3c) { line += text[i]; i++; continue; }           // not '<'
      if (at(text, i, '<p1>', 1) || at(text, i, '<P1>', 1)) { personTag(person(0xc, 0xd), false); i += 4; }
      else if (at(text, i, '<P>', 1) || at(text, i, '<p>', 1)) { personTag(person(0xc, 0xd), false); i += 3; }
      else if (at(text, i, '<p1c>', 0) || at(text, i, '<pc>', 0)) { personTag(person(0xc, 0xd), true); i += 5; }
      else if (at(text, i, '<p2>', 1) || at(text, i, '<P2>', 1)) { personTag(person(0xe, 0xf), false); i += 4; }
      else if (at(text, i, '<p2c>', 0)) { personTag(person(0xe, 0xf), true); i += 5; }
      else if (at(text, i, '<t>', 1)) { teamTag(s8(rec, 0xd), false); i += 3; }
      else if (at(text, i, '<T>', 1)) { teamTag(s8(rec, 0xd), false); i += 3; }
      else if (at(text, i, '<t1>', 1)) { teamTag(s8(rec, 0xd), false); i += 4; }
      else if (at(text, i, '<T1>', 1)) { teamTag(s8(rec, 0xd), false); i += 4; }
      else if (at(text, i, '<TC>', 1) || at(text, i, '<tc>', 1)) { teamTag(s8(rec, 0xd), true); i += 4; }
      else if (at(text, i, '<t2>', 1)) { teamTag(s8(rec, 0xf), false); i += 4; }
      else if (at(text, i, '<T2>', 1)) { teamTag(s8(rec, 0xf), false); i += 4; }
      else if (at(text, i, '<d>', 1)) { line += names.number(value); i += 3; }
      else if (at(text, i, '<D>', 1)) { line += names.number(value); i += 3; }
      else if (at(text, i, '<d1>', 1)) { line += names.number((value + 1) | 0); i += 4; }
      else if (at(text, i, '<D1>', 1)) { line += names.number((value + 1) | 0); i += 4; }
      else if (at(text, i, '<n>', 1)) { line += names.nth(value); i += 3; }
      else if (at(text, i, '<N>', 1)) { line += names.number(value); i += 3; }
      else if (at(text, i, '<o>', 1) || at(text, i, '<O>', 1)) {
        if (kits) {
          if (rec[0xd] === 1) colour(m.u32(kits + 0x61c), m.u32(kits + 0x624));
          else colour(m.u32(kits + 0xca4), m.u32(kits + 0xcac));
        }
        i += 3;
      }
      else if (at(text, i, '<y>', 1) || at(text, i, '<Y>', 1)) { colour(m.u32(YELLOW_A), m.u32(YELLOW_B)); i += 3; }
      else if (at(text, i, '<r>', 1) || at(text, i, '<R>', 1)) { colour(m.u32(YELLOW_A), m.u32(RED_B)); i += 3; }
      else if (at(text, i, '<fm>', 1)) { line += formation(m, m.u32(team(s8(rec, 0xd)) + 0x444), value); i += 4; }
      else if (at(text, i, '<Rf>', 1)) { line += names.text('The referee'); i += 4; }
      else if (at(text, i, '<rf>', 1)) { line += names.text('the referee'); i += 4; }
      else if (at(text, i, '<c>', 1) || at(text, i, '<C>', 1)) { slot[2] = m.u32(mt + 0x18); line += '<%comp#1-short>'; i += 3; }
      else { line += '<'; i++; }
    }
    // the last line only: a line holding "1 minutes" is replaced whole
    // (names.oneMinute: the original's own replacement line, 008ecff1)
    if (line.indexOf('1 minutes') >= 0) line = names.oneMinute();
    bind(true);
    return { lines, flag };
  }

  // The formatter's part (what 00979650 / 00979560 bind and the text
  // formatter writes), for a match in memory:
  //   bind(line, binds): binds = [[kind, k, object]] in the original's
  //     order; each replaces every <%kind#k...> tag of the line: people by
  //     the name object at +0x788 (personNames), teams by opts.teamName
  //     (the MATCH_TEAM; the original asks the club's database record),
  //     the competition by opts.compName. A tag nobody binds stays as it is
  //     (as in the original: a third person, a second team at a '|', a
  //     person without a name object).
  //   upper: 0097c030 on the whole line (00979850 per character: a-z and
  //     0xe0..0xfd but 0xf7 up by 0x20, the rest as the C runtime's
  //     towupper in the "C" locale: unchanged).
  //   number: 0097ef40 (decimal); nth: "<%number#1-nth>" (English suffix,
  //     the remainders taken as C takes them: -1 gives "-1th");
  //   prefix(min, sec): "<%number#1>'<%number#2> " with both bound;
  //   text(s): the UI string as the builder gets it (977690 with the
  //     English text; s itself unless opts.text);
  //   translate(line): the game's translation of a whole line (0097b7f0;
  //     the oracle machine has no translation table, so the line itself);
  //   oneMinute(): the line that replaces one holding "1 minutes" (the
  //     exe's own string at 00c431b4, read from the image in m, or
  //     opts.oneMinute()).
  function wstr(m, buf) {
    if (!buf) return '';
    const n = m.u16(buf + 4), p = m.u32(buf + 8);
    let s = '';
    for (let k = 0; k < n; k++) s += String.fromCharCode(m.u16(p + 2 * k));
    return s;
  }
  function ordinal(n) {
    const a = n % 100, b = n % 10;
    return n + (a >= 11 && a <= 13 ? 'th' : b === 1 ? 'st' : b === 2 ? 'nd' : b === 3 ? 'rd' : 'th');
  }
  function upperChar(c) {
    if ((c >= 0xe0 && c <= 0xf6) || (c >= 0xf8 && c <= 0xfd)) return c - 0x20;
    return c >= 0x61 && c <= 0x7a ? c - 0x20 : c;
  }
  const ONE_MINUTE = 0x00c431b4;
  function cstr(m, a) {
    let s = '';
    for (let i = 0; i < 256; i++) { const c = m.u8(a + i); if (!c) break; s += String.fromCharCode(c); }
    return s;
  }

  function memoryNames(m, opts) {
    opts = opts || {};
    const nameOf = (kind, obj, opt) => {
      if (kind === 'person') {
        if (opt !== '-surname' && opt !== '') return null;
        const n = personNames(m, obj, opt === '-surname' ? 'surname' : 'name');
        return n === null ? null : opt === '-surname' ? n.surname : n.name;
      }
      if (kind === 'team') return opt === '-short-notype' && opts.teamName ? opts.teamName(obj) : null;
      return opt === '-short' && opts.compName ? opts.compName(obj) : null;
    };
    return {
      bind(line, binds) {
        for (const [kind, k, obj] of binds) {
          line = line.replace(new RegExp('<%' + kind + '#' + k + '((?:-[a-z_]+)*)>', 'g'), (all, opt) => {
            const n = nameOf(kind, obj, opt);
            return n === null || n === undefined ? all : n;
          });
        }
        return line;
      },
      upper: s => String.fromCharCode(...Array.from(s, c => upperChar(c.charCodeAt(0)))),
      number: v => String(v | 0),
      nth: v => (opts.nth ? opts.nth(v) : ordinal(v | 0)),
      prefix: (min, sec) => String(min | 0) + "'" + String(sec | 0) + ' ',
      text: s => (opts.text ? opts.text(s) : s),
      translate: s => (opts.translate ? opts.translate(s) : s),
      oneMinute: () => (opts.oneMinute ? opts.oneMinute() : cstr(m, ONE_MINUTE)),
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
  // want: 'name' or 'surname' to read only the parts that form needs (the
  // original reads the three part slots, then only the strings it uses:
  // read check, text_readcheck.js); both forms when not given.
  function personNames(m, p, want) {
    const nm = m.u32(p + 0x788);
    if (!nm) return null;
    const h = m.handles;
    if (h && nm >= h.base && nm < h.base + h.bytes.length) {
      // their nodes are string handles too (kickoff-build.js): the text
      // at +8, ending with 0, no length at +4
      const z = a => { const node = m.u32(a + 4), t = node ? m.u32(node + 8) : 0; let o = ''; for (let i = 0; t; i++) { const c = m.u16(t + 2 * i); if (!c) break; o += String.fromCharCode(c); } return o; };
      return { name: z(p + 0x78c), surname: z(p + 0x798) };
    }
    // the common name first: with it the original never asks the second
    // part when the first is 0 (00723fa0 asks +0x18 only behind a set +0x14
    // or when there is no common name; P7-T4 read check, parma-new-107)
    const part = e => (e ? wstr(m, m.u32(e + 0x10)) : '');
    const common = part(m.u32(nm + 0x1c));
    if (common) return { name: common, surname: common };
    // a missing second part: the first stands for the surname too
    const second = part(m.u32(nm + 0x18));
    if (want === 'surname' && second) return { name: undefined, surname: second };
    const first = part(m.u32(nm + 0x14));
    return { name: first && second ? first + ' ' + second : first || second, surname: second || first };
  }

  const api = { formation, NAMED, build, memoryNames, personNames, ordinal, upperChar, clean, braces };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMTextBuilder = api;
})(this);
