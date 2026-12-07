// MATCH::unpack of a kick-off archive (.pkm), ported from cm0304.exe 4.1.5
// (Chinese edition), 4.1.0 addresses as reference. Plan phase P1, stream B.
//
// The archive is a DATA_STREAM in reference-by-id mode. Engine objects
// (MATCH, its officials, stadium, balls, teams, players) are rebuilt field by
// field as the original does. What the original resolves in the game
// database (competition, stadium, club and person records, interned name
// strings) is the input boundary: the port parses those bytes the way the
// database readers do (so the stream stays in step) and asks `input` for a
// handle to store where the original stores the database pointer. The
// default input hands out opaque handles from HANDLE_BASE; an app can pass
// its own (see src/io/input.js).
(function (root) {
  'use strict';
  const req = typeof require === 'function' ? require : null;
  const Ball = req ? req('./ball.js') : root.CMBall;

  const PKM_HEADER = 12;                 // u8 compressed, ".pkm" UTF-16, u16 file version, u8
  const HANDLE_BASE = 0x7e000000;
  const EMPTY_STRING = 0x00eedc64;       // the interned empty string node pointer (global)

  const VT = {
    STRING: 0x00ab53f8,                  // name string objects (12 bytes: vt, node, 0)
    PERSON_BASE: 0x00c42788,
    RELATIONSHIP: 0x00c42778,
    REFEREE: 0x00c427d8,                 // 008cd8c0
    LINESMAN: 0x00c427c4,                // 008cd530
    MANAGER_SLOT: 0x00c427fc,            // 008cd900
    STADIUM: 0x00c427ec,
    TEAM: 0x00c450ec,
    TEAM_TAIL: 0x00c450ac,
    TEAM_PERSON: 0x00c45028,
    MANAGER: 0x00c45098,
    ATTRIBUTES_MANAGER: 0x00c0c660,
    MATCH_PLAYER: 0x00c4376c,
    ATTRIBUTES_PLAYER: 0x00c02c44,
    MARKER: 0x00c4375c,
    TACTICS: 0x00ab5650,
    PLAYER_TACTICS: 0x00c41ab0,
    TEAM_TACTICS: 0x00beaf7c,
    TACTIC_ROLES: 0x00c423b4,
    LIST: 0x00acee28,
  };

  class StreamError extends Error {}

  // A DATA_STREAM over the archive bytes. Reads copy raw bytes to memory
  // the way DATA_STREAM::read_u8/u16/u32 (009741a0/009741b0/00974210) do on a
  // little-endian stream: no swapping.
  class Stream {
    constructor(bytes, pos = 0) { this.d = bytes; this.pos = pos; }
    take(n) {
      if (this.pos + n > this.d.length) throw new StreamError('archive ends at ' + this.pos);
      const p = this.pos; this.pos += n; return p;
    }
    u8() { return this.d[this.take(1)]; }
    u16() { const p = this.take(2); return this.d[p] | (this.d[p + 1] << 8); }
    i16() { return (this.u16() << 16) >> 16; }
    i32() { const p = this.take(4); return (this.d[p] | (this.d[p + 1] << 8) | (this.d[p + 2] << 16) | (this.d[p + 3] << 24)) | 0; }
    to8(m, a) { m.w8(a, this.u8()); }
    to16(m, a) { m.w16(a, this.u16()); }
    to32(m, a) { m.w32(a, this.i32()); }
    // RAW_STRING::read (0097f010): i32 length; 0 is the empty string;
    // otherwise that many UTF-16 units (none when negative) and then one more
    // u16, the terminator, whose value is not checked.
    text() {
      const n = this.i32();
      if (n === 0) return '';
      let s = '';
      for (let i = 0; i < n; i++) s += String.fromCharCode(this.u16());
      this.u16();
      return s;
    }
  }

  // Default input: opaque handles, recorded so a caller can see what the
  // archive referenced. `has(list, index)` says whether the database has
  // that entry (the original stores 0 for an index past its list); without
  // it every index is taken to exist. Lists: competitions, people, clubs,
  // stadiums, fixture_refs.
  // A competition handle has room for the record's scalar fields up to
  // +0x66 (COMP::vf3 0072af80): the kick-off reputation roll (00901bc0)
  // reads its u16 +0x60.
  const HANDLE_SIZE = { competitions: 0x70 };
  function defaultInput(has = () => true) {
    let next = HANDLE_BASE;
    const log = [];
    const handle = (kind, info, size = 16) => { const h = next; next += size; log.push([h, kind, info]); return h; };
    return {
      log,
      range: () => [HANDLE_BASE, next],
      ref: (list, index) => (has(list, index) ? handle('ref', { list, index }, HANDLE_SIZE[list] || 16) : 0),
      person: p => handle('person', p),
      club: c => handle('club', c),
      string: t => handle('string', t),
    };
  }

  // 00734f80 / 00468500 / 00548860: a database reference by index (i16):
  // -1 is none; an index below -1 or past the list leaves 0 and reports a
  // failure, which every caller here ignores.
  function refByIndex(m, s, a, list, input) {
    m.w32(a, 0);
    const i = s.i16();
    if (i === -1) return true;
    if (i < 0) return false;
    m.w32(a, input.ref(list, i));
    return m.u32(a) !== 0;
  }

  // 00741360: a person reference. i32 id (-1: none), u8 mode; mode 0 looks
  // the person up by index; bit 4 adds an i32 uid; modes 2 and 8 embed the
  // three names (first, second, common).
  function personRef(m, s, a, input) {
    const id = s.i32();
    let mode = s.u8();
    if (id === -1) { m.w32(a, 0); return true; }
    if (mode === 0) { m.w32(a, id > -1 ? input.ref('people', id) : 0); return true; }   // 0 past the list
    let uid = null;
    if (mode & 4) { uid = s.i32(); mode -= 4; }
    if (mode === 2 || mode === 8) {
      const names = [s.text(), s.text(), s.text()];
      if (mode === 8) throw new StreamError('person reference mode 8 (0079c600) not ported');
      m.w32(a, input.person({ id, uid, names }));
      return true;
    }
    throw new StreamError('person reference mode ' + mode + ' not ported');
  }

  // 0073bf10 / 00738930: a club reference. In reference-by-id mode a mode
  // byte; 2 embeds the club (i32 id, -1 none; i32 uid; three bytes, the last
  // choosing what follows: 0x32 a nation reference, i32 id and i32 uid).
  function clubRef(m, s, a, input) {
    m.w32(a, 0);
    const mode = s.u8();
    if (mode === 2) {
      const id = s.i32();
      if (id === -1) return true;
      const uid = s.i32();
      const b = [s.u8(), s.u8(), s.u8()];
      // the last byte picks the reader of the record's parent reference
      let parent;
      if (b[2] === 0) parent = ['index', s.i32()];                         // 0040fb70: i32, -1 none
      else if (b[2] === 0x32) {                                           // 0040f510: i32 id, i32 uid
        const pid = s.i32();
        parent = ['nation', pid, pid === -1 ? null : s.i32()];
      } else {
        const i = s.u16();                                                // 00419130: u16, 0xffff none
        parent = ['u16', i];
      }
      m.w32(a, input.club({ id, uid, b, parent }));
      return true;
    }
    const id = s.i32();
    if (id === -1) return true;
    if (mode === 1) throw new StreamError('club reference mode 1 not ported');
    if (id > -1) m.w32(a, input.ref('clubs', id));                    // 0 past the list
    return true;
  }

  // A name string object (vt, node, 0): 0097ac30 builds it on the empty
  // string (one more reference on that node); RAW_STRING::read (0097f010)
  // replaces the node with the interned text.
  function stringCtor(m, a) {
    const node = m.u32(EMPTY_STRING);
    const refs = m.u16(node);
    if (refs < 0xffff) m.w16(node, refs + 1);
    m.w32(a + 4, node);
    m.w32(a, VT.STRING);
    m.w32(a + 8, 0);
  }
  function stringRead(m, s, a, input) {
    const t = s.text();
    if (t.length) m.w32(a + 4, input.string(t));
    return true;
  }

  // 008c5490 MATCH_RELATIONSHIP::MATCH_RELATIONSHIP (0x14 bytes)
  function relationshipCtor(m, a) {
    m.w32(a, VT.RELATIONSHIP);
    m.w8(a + 4, 0xff); m.w8(a + 5, 0xff); m.w8(a + 6, 0xff); m.w8(a + 7, 0xff);
    m.w32(a + 8, -1); m.w8(a + 0xc, 0xff); m.w32(a + 0x10, -1);
  }
  // 0095ce30 MATCH_RELATIONSHIP::unpack
  function relationshipRead(m, s, a) {
    s.to8(m, a + 7); s.to8(m, a + 6); s.to8(m, a + 5); s.to8(m, a + 4);
    s.to32(m, a + 8); s.to8(m, a + 0xc); s.to32(m, a + 0x10);
  }

  // 008c55d0 MATCH_PERSON::MATCH_PERSON (0x7b0 bytes)
  function personCtor(m, p, vt) {
    m.w32(p, VT.PERSON_BASE);
    for (let i = 0; i < 50; i++) relationshipCtor(m, p + 0x38c + 0x14 * i);
    stringCtor(m, p + 0x78c); stringCtor(m, p + 0x798); stringCtor(m, p + 0x7a4);
    m.w32(p + 0x14, 0); m.w8(p + 0x18, 1);
    if (vt) m.w32(p, vt);
    return p;
  }

  // 008c5d20 MATCH_PERSON::unpack (4.1.0 008bbe60)
  function personRead(m, s, p, input) {
    personRef(m, s, p + 0x788, input);
    s.to32(m, p + 0xc);
    stringRead(m, s, p + 0x78c, input);
    stringRead(m, s, p + 0x798, input);
    for (const o of [0x35c, 0x354, 0x358, 0x360, 0x364, 0x36c, 0x370, 0x37c, 0x380, 0x374, 0x378, 0x384, 8]) s.to32(m, p + o);
    s.to8(m, p + 0x388);
    for (let i = 0; i < (m.i8(p + 0x388)); i++) relationshipRead(m, s, p + 0x38c + 0x14 * i);
    s.to32(m, p + 0x368);
    stringRead(m, s, p + 0x7a4, input);
  }

  // 00965370 MATCH_TEAM::MATCH_TEAM (0x63c bytes)
  function teamCtor(m, t) {
    m.w32(t, VT.TEAM);
    stringCtor(m, t + 0xc);
    stringCtor(m, t + 0x18);
    for (let i = 0; i < 50; i++) relationshipCtor(m, t + 0x30 + 0x14 * i);
    for (const o of [0x4b4, 0x4b8, 0x4bc, 0x4c0, 0x4c4, 0x4c8, 0x620]) m.w32(t + o, 0);
    m.w16(t + 0x624, 0);
    m.w32(t + 0x61c, VT.TEAM_TAIL);
    m.w32(t + 0x444, 0); m.w32(t + 0x448, 0);
    for (let i = 0; i < 0x17; i++) m.w32(t + 0x44c + 4 * i, 0);
    return t;
  }

  // 00965930 MATCH_STADIUM::unpack
  function stadiumRead(m, s, st, input) {
    refByIndex(m, s, st + 4, 'stadiums', input);
    for (const o of [8, 0xc, 0x10, 0x14, 0x18]) s.to32(m, st + o);
    s.to8(m, st + 0x1c);
    for (const o of [0x24, 0x28, 0x2c, 0x20, 0x30]) s.to32(m, st + o);
    s.to8(m, st + 0x1d);
  }

  // SI_DATE::unpack (00995a30) with SI_SHORT_DATE::unpack (009757f0)
  function dateRead(m, s, d) {
    s.to8(m, d + 8);
    s.to16(m, d + 4); s.to16(m, d + 6);
  }

  // 007b4600 FIXTURE::unpack (world code; the fields the engine keeps in
  // MATCH_STATS' RESULT)
  function fixtureRead(m, s, f, input) {
    if (!refByIndex(m, s, f + 4, 'competitions', input)) m.w32(f + 4, 0);
    refByIndex(m, s, f + 8, 'stadiums', input);
    s.to8(m, f + 0xc);
    clubRef(m, s, f + 0x10, input);
    s.to8(m, f + 0x14); s.to8(m, f + 0x15);
    clubRef(m, s, f + 0x18, input);
    s.to8(m, f + 0x1c); s.to8(m, f + 0x1d);
    dateRead(m, s, f + 0x24);
    s.to16(m, f + 0x34); s.to16(m, f + 0x36);        // SI_SHORT_DATE at +0x30
    s.to16(m, f + 0x38);
    personRef(m, s, f + 0x20, input);
    refByIndex(m, s, f + 0x3c, 'fixture_refs', input);
    refByIndex(m, s, f + 0x40, 'fixture_refs', input);
    refByIndex(m, s, f + 0x44, 'fixture_refs', input);
    s.to8(m, f + 0x48); s.to8(m, f + 0x49); s.to8(m, f + 0x4a);
    s.to16(m, f + 0x4c);
    s.to8(m, f + 0x4e); s.to8(m, f + 0x4f); s.to8(m, f + 0x50); s.to8(m, f + 0x51);
    s.to16(m, f + 0x60);
    s.to32(m, f + 0x54); s.to32(m, f + 0x58); s.to32(m, f + 0x5c);
  }

  // 007b4790 RESULT::unpack
  function resultRead(m, s, r, input) {
    s.to32(m, r + 0x64);
    for (let k = 0; k < 6; k++) s.to8(m, r + 0x68 + k);
    for (let k = 0; k < 6; k++) s.to8(m, r + 0x6e + k);
    fixtureRead(m, s, r, input);
  }

  // 009ad9f0: a colour, RGB555 in the archive, 0xffrrggbb in memory
  function colourRead(m, s, a) {
    const v = s.u16();
    const r = (v >>> 7) & 0xf8, g = (v >>> 2) & 0xf8, b = (v << 3) & 0xf8;
    m.w32(a, (0xff000000 | (r << 16) | (g << 8) | b) >>> 0);
  }

  // 008e87c0 MATCH::unpack (4.1.0 008dde10). Returns { pos, handles }.
  function unpackArchive(m, match, pkm, opts = {}) {
    const input = opts.input || defaultInput();
    const s = new Stream(pkm, PKM_HEADER);
    m.w8(match + 4, 0);
    m.w8(match + 0x5ee9, 1);
    if (!refByIndex(m, s, match + 0x18, 'competitions', input)) m.w32(match + 0x18, 0);
    refByIndex(m, s, match + 0x24, 'fixture_refs', input);
    refByIndex(m, s, match + 0x28, 'fixture_refs', input);
    refByIndex(m, s, match + 0x2c, 'fixture_refs', input);
    if (m.u32(match + 0x68) === 0) {
      const ball = () => { const b = m.malloc(0x3f24); m.fill(b, 0x3f24, 0); Ball.construct(m, b); return b; };
      m.w32(match + 0x68, ball());
      m.w32(match + 0x6c, ball());
      const st = m.malloc(0x38); m.fill(st, 0x38, 0); m.w32(st, VT.STADIUM);
      m.w32(match + 0x7c, st);
      m.w32(match + 0x78, personCtor(m, m.malloc(0x7b0), VT.REFEREE));
      m.w32(match + 0x70, personCtor(m, m.malloc(0x7b0), VT.LINESMAN));
      m.w32(match + 0x74, personCtor(m, m.malloc(0x7b0), VT.LINESMAN));
      m.w32(match + 0x80, personCtor(m, m.malloc(0x7b0), VT.MANAGER_SLOT));
      m.w32(match + 0x84, personCtor(m, m.malloc(0x7b0), VT.MANAGER_SLOT));
      m.w32(match + 0x88, teamCtor(m, m.malloc(0x63c)));
      m.w32(match + 0x8c, teamCtor(m, m.malloc(0x63c)));
    }
    s.to16(m, match + 6);
    if (m.u16(match + 6) < 0xc8) throw new StreamError('engine version ' + m.u16(match + 6) + ' too old');
    m.w32(m.u32(match + 0x7c) + 0x34, match);
    for (const o of [0x78, 0x74, 0x70]) m.w32(m.u32(match + o) + 0x68, match);
    m.w32(m.u32(match + 0x8c) + 0x62c, match);
    m.w32(m.u32(match + 0x88) + 0x62c, match);
    for (let k = 0; k < 4; k++) s.to8(m, match + 0x58 + k);      // 005ca270
    dateRead(m, s, match + 0xc);
    s.to8(m, match + 0x30); s.to32(m, match + 0x38); s.to8(m, match + 0x3c);
    s.to32(m, match + 0x34); s.to8(m, match + 0x3d); s.to8(m, match + 0x94);
    s.to16(m, match + 0x3e); s.to32(m, match + 0x40); s.to32(m, match + 0x44);
    for (const o of [0x70, 0x74, 0x78]) personRead(m, s, m.u32(match + o), input);
    stadiumRead(m, s, m.u32(match + 0x7c), input);
    s.to32(m, match + 0x427b0); s.to32(m, match + 0x427b4);    // RANDOM_SEED::unpack (004368c0)
    resultRead(m, s, m.u32(match + 0x90) + 4, input);
    s.to8(m, match + 8);
    colourRead(m, s, match + 0x6c0);
    colourRead(m, s, match + 0x6c4);
    if (opts.stopBeforeTeams) return { pos: s.pos - PKM_HEADER, handles: input.range ? input.range() : null };
    teamRead(m, s, m.u32(match + 0x88), input);
    teamRead(m, s, m.u32(match + 0x8c), input);
    s.to32(m, match + 0x1c); s.to32(m, match + 0x20);
    if (m.u16(match + 6) >= 0xd2) s.to32(m, match + 0xa0f50);
    else m.w32(match + 0xa0f50, 0);
    changeLogRead(m, s, match);
    return { pos: s.pos - PKM_HEADER, handles: input.range ? input.range() : null };
  }

  // ---- the team side ------------------------------------------------------

  // 008be6c0 PLAYER_TACTICS::PLAYER_TACTICS (0x52 bytes)
  function playerTacticsCtor(m, e) {
    m.w32(e, VT.PLAYER_TACTICS);
    for (let k = 4; k < 0x34; k++) m.w8(e + k, 0);
    m.w16(e + 0x34, 0); m.w16(e + 0x36, 0); m.w16(e + 0x38, 0);
    m.w8(e + 0x3a, 0); m.w8(e + 0x3b, 0);
    m.w32(e + 0x3c, 0); m.w32(e + 0x40, 0);
    m.w8(e + 0x4d, 0xff); m.w8(e + 0x4c, 0xff);
    m.w32(e + 0x44, 0); m.w32(e + 0x48, 0);
    m.w8(e + 0x4e, 0xff); m.w8(e + 0x4f, 0xff);
    m.w8(e + 0x50, 1);
  }

  // 008beab0 TACTICS::TACTICS (0x3c7 bytes). The three names start as
  // "unnamed", "cm4" and "" (interned strings: database side, handles here).
  function tacticsCtor(m, t, input) {
    m.w32(t, VT.TACTICS);
    stringCtor(m, t + 6); stringCtor(m, t + 0x12); stringCtor(m, t + 0x1e);
    for (let i = 0; i < 11; i++) playerTacticsCtor(m, t + 0x30 + 0x52 * i);
    m.w32(t + 0x3b6, VT.TEAM_TACTICS);
    m.w32(t + 0x3ba, 0);
    m.w32(t + 6 + 4, input.string('unnamed'));
    m.w32(t + 0x12 + 4, input.string('cm4'));
    m.w32(t + 0x2a, 0); m.w8(t + 0x2e, 0); m.w16(t + 4, 0);
    m.w8(t + 0x3c6, 1); m.w8(t + 0x2f, 0xa);
  }

  // A pointer list (vt LIST): +4 storage of i32 values, +8 i16 count.
  // 005ea270 add: grow the storage to count+1 (005d2e40, a realloc), append,
  // return the new index.
  function listAdd(m, l, v) {
    const n = m.i16(l + 8);
    m.w32(l + 4, m.realloc(m.u32(l + 4), ((n + 1) << 16 >> 16) * 4));
    m.w32(m.u32(l + 4) + 4 * n, v);
    m.w16(l + 8, n + 1);
    return (m.i16(l + 8) - 1) << 16 >> 16;
  }
  // 0052dd20 with keep-order set: remove entry i, the rest move down
  function listRemove(m, l, i) {
    const st = m.u32(l + 4);
    for (let k = i; k < m.i16(l + 8) - 1; k++) m.w32(st + 4 * k, m.u32(st + 4 * k + 4));
    m.w16(l + 8, m.i16(l + 8) - 1);
  }

  // 008bc7e0: empty the eight role lists of a TACTIC_ROLES (006dcc10 frees
  // the storage)
  function rolesClear(m, r) {
    for (let i = 0; i < 8; i++) {
      const l = r + 4 + 0xc * i;
      if (m.u32(l + 4)) m.w32(l + 4, 0);
      m.w16(l + 8, 0);
    }
    m.w32(r + 0x64, -1); m.w32(r + 0x68, -1); m.w32(r + 0x6c, -1);
    m.w16(r + 0x70, 0xffff); m.w8(r + 0x72, 0xff);
  }

  // 008c06e0 TACTIC_ROLES::TACTIC_ROLES (0x74 bytes): eight lists (vt, storage, u16 count)
  function rolesCtor(m, r) {
    m.w32(r, VT.TACTIC_ROLES);
    for (let i = 0; i < 8; i++) {
      const l = r + 4 + 0xc * i;
      m.w32(l, VT.LIST); m.w32(l + 4, 0); m.w16(l + 8, 0);
    }
    rolesClear(m, r);
  }

  // 008bfcf0 TACTIC_ROLES::unpack. A first u16 >= 0 is the first list's
  // count and only seven lists follow; otherwise eight counted lists.
  function rolesRead(m, s, r) {
    rolesClear(m, r);
    const first = s.i16();
    const lists = first >= 0 ? 7 : 8;
    for (let i = 0; i < lists; i++) {
      const n = first >= 0 && i === 0 ? first : s.i16();
      for (let k = 0; k < n; k++) {
        const v = s.i32();
        const l = r + 4 + 0xc * i;
        const at = listAdd(m, l, v);
        if (at === -1) continue;
        // a value already in the list elsewhere is dropped (the first
        // other copy found, then the scan stops)
        for (let j = 0; (j << 16 >> 16) < m.i16(l + 8); j++) {
          if (m.i32(m.u32(l + 4) + 4 * j) === v && j !== at) { listRemove(m, l, j); break; }
        }
      }
    }
    s.to32(m, r + 0x64);
    for (let k = 0; k < 11; k++) s.to8(m, r + 0x68 + k);
  }

  function raw8(m, s, a) { s.to32(m, a); s.to32(m, a + 4); }       // 00974330

  // 008bc2d0 PLAYER_TACTICS::read
  function playerTacticsRead(m, s, e) {
    for (let k = 0; k < 48; k++) s.to8(m, e + 4 + k);
    s.to16(m, e + 0x34); s.to16(m, e + 0x36);
    s.to8(m, e + 0x3b);
    raw8(m, s, e + 0x3c);
    s.to8(m, e + 0x4d); s.to8(m, e + 0x4c);
    raw8(m, s, e + 0x44);
    s.to8(m, e + 0x4e); s.to8(m, e + 0x4f); s.to8(m, e + 0x50);
  }

  // 005b78e0 / the 32-bit loop in 008bfa70: index of the lowest set bit, -1 if none
  function lowBit(v, bits) {
    for (let i = 0n; i < BigInt(bits); i++) if ((v >> i) & 1n) return Number(i);
    return -1;
  }

  // 008bf960 (64-bit) and 008bfa70 (32-bit): keep at most one flag set in
  // the run of bits from a's lowest bit to b's lowest bit; when none is set
  // (or c lies outside the run), set c.
  function oneOf(x, a, b, c, keep, bits) {
    const full = (1n << BigInt(bits)) - 1n;
    const lo = lowBit(a, bits), hi = lowBit(b, bits), v = lowBit(c, bits);
    const inRange = v >= lo && v <= hi;
    if (lo > hi) return x | c;
    let count = (hi - lo + 1) & 0xff, mask = a, flag = true;
    do {
      if ((x & mask) === mask && flag && !keep) { if (inRange) flag = false; }
      else if (inRange) x &= ~mask & full;
      mask = (mask << 1n) & full;
    } while (--count > 0);
    if (flag || (inRange && keep)) x |= c;
    return x;
  }
  const rd64 = (m, a) => BigInt(m.u32(a)) | (BigInt(m.u32(a + 4)) << 32n);
  const wr64 = (m, a, v) => { m.w32(a, Number(v & 0xffffffffn)); m.w32(a + 4, Number(v >> 32n)); };
  const H = v => BigInt(v) << 32n;
  // [a, b, c] for 008c00b0 (PLAYER_TACTICS +0x3c), 008c0270 (+0x44),
  // 008c0400 (TEAM_TACTICS +4, 32-bit) and 008c04e0 (TEAM_TACTICS +8)
  const FIX_3C = [[1n, 0x10n, 1n], [0x800n, 0x4000n, 0x800n], [0x1000000n, 0x2000000n, 0x1000000n],
    [0x4000000n, 0x10000000n, 0x4000000n], [0x20000000n, H(2), 0x20000000n], [H(0x100), H(0x200), H(0x100)],
    [0x80n, 0x400n, 0x80n], [H(4), H(8), H(4)], [H(0x400), H(0x800), H(0x400)], [H(0x10), H(0x20), H(0x10)],
    [H(0x40), H(0x80), H(0x40)], [0x20n, 0x40n, 0x20n], [0x40000n, 0x800000n, 0x800000n],
    [0x8000n, 0x20000n, 0x8000n], [H(0x1000), H(0x8000), H(0x1000)]];
  const FIX_44 = [[0x8000n, 0x800000n, 0x8000n], [1n, 0x40n, 1n], [0x1000000n, H(8), 0x1000000n],
    [0x80n, 0x4000n, 0x80n], [H(0x10), H(0x400), H(0x10)], [H(0x800), H(0x20000), H(0x800)]];
  const FIX_TEAM32 = [[1n, 8n, 1n], [0x200n, 0x800n, 0x200n], [0x1000n, 0x4000n, 0x1000n],
    [0x8000n, 0x10000n, 0x8000n], [0x20000n, 0x40000n, 0x20000n], [0x80000n, 0x100000n, 0x80000n],
    [0x200000n, 0x2000000n, 0x200000n], [0x10n, 0x100n, 0x10n], [0x4000000n, 0x8000000n, 0x4000000n]];
  const FIX_TEAM64 = [[1n, 0x20n, 1n], [0x40n, 0x800n, 0x40n], [0x1000n, 0x40000n, 0x1000n],
    [0x80000n, 0x2000000n, 0x80000n], [0x4000000n, 0x20000000n, 0x4000000n], [0x40000000n, H(2), 0x40000000n]];
  function fix64(m, a, table) { for (const [x, y, z] of table) wr64(m, a, oneOf(rd64(m, a), x, y, z, false, 64)); }
  function fix32(m, a, table) { for (const [x, y, z] of table) m.w32(a, Number(oneOf(BigInt(m.u32(a)), x, y, z, false, 32))); }

  // 008c0790 TACTICS::read
  function tacticsRead(m, s, t, input) {
    stringRead(m, s, t + 6, input); stringRead(m, s, t + 0x12, input); stringRead(m, s, t + 0x1e, input);
    s.to32(m, t + 0x2a); s.to8(m, t + 0x2e);
    for (let i = 0; i < 11; i++) playerTacticsRead(m, s, t + 0x30 + 0x52 * i);
    s.to32(m, t + 0x3ba); raw8(m, s, t + 0x3be);                   // 008bc8c0 TEAM_TACTICS::read
    for (let i = 0; i < 11; i++) {
      const e = t + 0x30 + 0x52 * i;
      if (m.u16(e + 0x36) === 0) m.w16(e + 0x36, m.u16(e + 0x34));
    }
    if (m.u8(t + 0x3c6)) { fixPlayerA(m, t); fixPlayerB(m, t); fixTeamA(m, t); fixTeamB(m, t); }
  }
  // 008c00b0 / 008c0270: each PLAYER_TACTICS' flag words at +0x3c and +0x44
  function fixPlayerA(m, t) { for (let i = 0; i < 11; i++) fix64(m, t + 0x30 + 0x52 * i + 0x3c, FIX_3C); }
  function fixPlayerB(m, t) { for (let i = 0; i < 11; i++) fix64(m, t + 0x30 + 0x52 * i + 0x44, FIX_44); }
  // 008c0400 / 008c04e0: the TEAM_TACTICS flag words at +0x3ba (32-bit) and +0x3be
  function fixTeamA(m, t) { fix32(m, t + 0x3ba, FIX_TEAM32); }
  function fixTeamB(m, t) { fix64(m, t + 0x3be, FIX_TEAM64); }

  // 00964600 MATCH_MANAGER::MATCH_MANAGER (0xd70 bytes, on a zeroed block)
  function managerCtor(m, g, input) {
    personCtor(m, g, VT.MANAGER);
    m.w32(g + 0x7b0, VT.ATTRIBUTES_MANAGER);
    tacticsCtor(m, g + 0x8f0, input);
    rolesCtor(m, g + 0xcb8);
    return g;
  }

  // 009667d0 MATCH_MANAGER::unpack
  function managerRead(m, s, g, input) {
    tacticsRead(m, s, g + 0x8f0, input);
    rolesRead(m, s, g + 0xcb8);
    for (const o of [0x878, 0xd2c, 0x808, 0x884]) s.to32(m, g + o);
    for (let k = 0; k < 0x1c; k++) s.to8(m, g + 0x7b0 + 0xc + k);   // 00787fa0
    s.to32(m, g + 0x7e8); s.to32(m, g + 0x7f8);
    for (const o of [0x7d8, 0x7da, 0x7dc, 0x7de, 0x7e0]) s.to16(m, g + o);
    for (let k = 0; k < 3; k++) s.to32(m, g + 0x7ec + 4 * k);
    for (let k = 0; k < 23; k++) { s.to16(m, g + 0x80c + 2 * k); s.to16(m, g + 0x83a + 2 * k); }
    s.to16(m, g + 0x7e2); s.to8(m, g + 0x875); s.to16(m, g + 0x7e4); s.to16(m, g + 0x7e6);
    personRead(m, s, g, input);
  }

  // 008c34d0: a player's 12-byte marker record
  function markerClear(m, a) {
    m.w8(a + 4, 0xff); m.w8(a + 5, 0xff); m.w8(a + 6, 0xff);
    m.w8(a + 7, 0); m.w8(a + 0xb, 0); m.w8(a + 0xa, 0); m.w8(a + 9, 0); m.w8(a + 8, 0);
  }

  // 008f44b0 MATCH_PLAYER::MATCH_PLAYER (0xcc0 bytes, on a zeroed block)
  function playerCtor(m, p) {
    personCtor(m, p, VT.MATCH_PLAYER);
    m.w32(p + 0x7b0, VT.ATTRIBUTES_PLAYER);
    m.w8(p + 0x7fe, 0);
    m.w32(p + 0x9a0, VT.MARKER); markerClear(m, p + 0x9a0);
    m.w32(p + 0x9ac, VT.MARKER); markerClear(m, p + 0x9ac);
    return p;
  }

  // 008f5490 MATCH_PLAYER::unpack
  function playerRead(m, s, p, input) {
    s.to8(m, p + 0x7b0 + 0x4d);                                      // 0071d620 attribute block
    for (let k = 0; k < 0x41; k++) s.to8(m, p + 0x7b0 + 0xc + k);
    s.to8(m, p + 0x830);
    for (const o of [0x800, 0x802, 0x804, 0x806, 0x808, 0x80a, 0x80c, 0x810]) s.to16(m, p + o);
    s.to8(m, p + 0x818);
    for (const o of [0x824, 0x828, 0x82c, 0x820, 0x81c]) s.to32(m, p + o);
    s.to16(m, p + 0x882); s.to16(m, p + 0x884);
    s.to8(m, p + 0x832); s.to8(m, p + 0x833);
    s.to32(m, p + 0xbfc); s.to32(m, p + 0x814);
    s.to16(m, p + 0x860); s.to16(m, p + 0x870); s.to16(m, p + 0x872);
    s.to8(m, p + 0x874); s.to8(m, p + 0x875); s.to8(m, p + 0x876);
    s.to32(m, p + 0x878); s.to32(m, p + 0x87c);
    s.to8(m, p + 0x880); s.to8(m, p + 0x881);
    for (const o of [0x838, 0x83c, 0x840, 0x844, 0x848, 0x84c, 0x850, 0x854]) s.to32(m, p + o);
    s.to16(m, p + 0x834);
    raw8(m, s, p + 0x868);
    s.to32(m, p + 0x858); s.to32(m, p + 0x85c);
    personRead(m, s, p, input);
  }

  // 00964e10 MATCH_TEAM::unpack
  function teamRead(m, s, t, input) {
    if (m.u32(t + 0x444) === 0) {
      const zeroed = n => { const a = m.malloc(n); m.fill(a, n, 0); return a; };
      m.w32(t + 0x444, managerCtor(m, zeroed(0xd70), input));
      m.w32(t + 0x448, personCtor(m, zeroed(0x7b0), VT.TEAM_PERSON));
      for (let i = 0; i < 23; i++) m.w32(t + 0x44c + 4 * i, playerCtor(m, zeroed(0xcc0)));
    }
    m.w32(m.u32(t + 0x448) + 0x68, m.u32(t + 0x62c));
    m.w32(m.u32(t + 0x444) + 0x68, m.u32(t + 0x62c));
    clubRef(m, s, t + 0x4a8, input);
    managerRead(m, s, m.u32(t + 0x444), input);
    s.to8(m, t + 4); s.to32(m, t + 8); s.to8(m, t + 0x630);
    personRead(m, s, m.u32(t + 0x448), input);
    for (let k = 0; k < 6; k++) colourRead(m, s, t + 0x4b4 + 4 * k);
    stringRead(m, s, t + 0xc, input); stringRead(m, s, t + 0x18, input);
    s.to16(m, t + 0x24); s.to8(m, t + 0x26); s.to32(m, t + 0x634);
    s.to8(m, t + 0x418); s.to8(m, t + 0x2c); s.to8(m, t + 0x564);
    for (const o of [0x41c, 0x420, 0x424, 0x428]) s.to32(m, t + o);
    s.to8(m, t + 0x2d);
    for (let i = 0; i < m.i8(t + 0x2d); i++) relationshipRead(m, s, t + 0x30 + 0x14 * i);
    for (let i = 0; i < m.i8(t + 0x564); i++) {
      const p = m.u32(t + 0x44c + 4 * i);
      m.w32(p + 0x68, m.u32(t + 0x62c));
      playerRead(m, s, p, input);
    }
    s.to8(m, t + 0x43f); s.to32(m, t + 0x440); s.to32(m, t + 0x638);
    s.to32(m, t + 0x42c); s.to32(m, t + 0x430); s.to32(m, t + 0x438);
    s.to8(m, t + 0x434); s.to8(m, t + 0x43d); s.to8(m, t + 0x43c); s.to8(m, t + 0x43e);
  }

  // 008e2610: the tactic-change log, records until the archive ends. Each
  // starts with the 0095caf0 header (u8 kind, i32, u8).
  // Records by kind: size, vtable and payload reader (vf2):
  //   2 PLAYER_TACTICS_CHANGE 0x64: u8 +0x10, PLAYER_TACTICS at +0x12 (0095cbd0)
  //   3 team tactics change   0x20: TEAM_TACTICS at +0x10 (0095cc10)
  //   4 SUBSTITUTION          0x14: u8 +0x10, u8 +0x11 (0095cc90)
  //   5 roles change          0x84: TACTIC_ROLES at +0x10 (005be4f0, 0095cc10)
  //   6 PLAYER_INJURED        0x14: u8 +0x10 (0095cd30)
  // Each goes on the MATCH's change list at +0x4276c (005cdab0: storage
  // +4, i16 count +8, i16 capacity +0xc grown by 10).
  const CHANGE = { 2: [0x64, 0x00beb524], 3: [0x20, 0x00beb534], 4: [0x14, 0x00beb544],
    5: [0x84, 0x00beb820], 6: [0x14, 0x00beb554] };
  function changeLogRead(m, s, match) {
    const list = match + 0x4276c;
    for (;;) {
      const left = s.d.length - s.pos;
      if (left === 0) return;
      if (left < 6) throw new StreamError('partial tactic-change header at ' + (s.pos - PKM_HEADER));
      const kind = s.u8(), id = s.i32(), side = s.u8();      // 0095caf0
      if (!CHANGE[kind]) throw new StreamError('tactic-change kind ' + kind + ' (the original fails on it)');
      const [size, vt] = CHANGE[kind];
      const c = m.malloc(size); m.fill(c, size, 0);
      m.w8(c + 4, kind); m.w32(c + 8, -1); m.w8(c + 0xc, 0xff);
      m.w32(c, vt);
      if (kind === 2) { playerTacticsCtor(m, c + 0x12); s.to8(m, c + 0x10); playerTacticsRead(m, s, c + 0x12); }
      else if (kind === 3) { m.w32(c + 0x10, VT.TEAM_TACTICS); m.w32(c + 0x14, 0); s.to32(m, c + 0x14); raw8(m, s, c + 0x18); }
      else if (kind === 4) { s.to8(m, c + 0x10); s.to8(m, c + 0x11); }
      else if (kind === 5) { rolesCtor(m, c + 0x10); rolesRead(m, s, c + 0x10); }
      else s.to8(m, c + 0x10);
      m.w8(c + 4, kind); m.w32(c + 8, id); m.w8(c + 0xc, side);  // 0095cb40
      const n = m.i16(list + 8), cap = m.i16(list + 0xc);
      if (n === cap) {
        m.w16(list + 0xc, cap + 10);
        m.w32(list + 4, m.realloc(m.u32(list + 4), (((cap + 10) << 16) >> 16) * 4));
      }
      m.w32(m.u32(list + 4) + 4 * n, c);
      m.w16(list + 8, n + 1);
    }
  }

  const api = { Stream, StreamError, defaultInput, unpackArchive, personCtor, personRead, teamCtor,
    teamRead, managerCtor, managerRead, playerCtor, playerRead, tacticsCtor, tacticsRead, rolesCtor, rolesRead,
    playerTacticsCtor, playerTacticsRead, markerClear, oneOf, rd64, wr64, rolesClear,
    fixPlayerA, fixPlayerB, fixTeamA, fixTeamB,
    relationshipCtor, relationshipRead, stringCtor, stadiumRead, resultRead, fixtureRead, VT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMUnpack = api;
})(this);
