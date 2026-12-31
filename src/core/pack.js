// MATCH::pack and the per-object pack functions it calls, ported from
// cm0304.exe 4.1.5 (Chinese edition). Plan phase P7, stream W (S1's
// "archive write" class). The inverse of src/core/unpack.js: the bytes a
// kick-off archive (.pkm) body holds, written in the original's order.
//
// The .pkm is a reference-by-id stream (DATA_STREAM +8 set). The other
// form is ported as far as it needs no database fields this module does not
// model: a competition (00732030) and a person reference in mode 8 throw
// "not ported".
//
// Two boundaries, as in unpack.js:
//   stream  `s`: write(bytes) -> bool (the stream's raw write, vtable +0x20;
//           its result is the result of every DATA_STREAM write below),
//           order() -> i32 (DATA_STREAM +4: 1 = no byte swap), byId() -> bool
//           (+8). `ByteSink` below is the plain one.
//   db      what the original asks the game database's records:
//           index(rec) (+8), uid(rec) (vtable +8), names(rec) (the three
//           names of a PERSON, vtable +0x30/+0x34/+0x38 then +0xc: each the
//           address of a STRING object or a text),
//           club(rec) -> { b20, b24, parent } (TEAM_BASE +0x20, +0x24 and
//           the parent record +0x1c), text(node) -> string or undefined
//           (a STRING node this app keeps as a handle; undefined: read the
//           node from memory, u16 length +4, UTF-16 units at *(+8)).
//           src/io/pack.js builds one from unpack's input log.
//
// Every function returns the original's bool (al). A write that fails
// stops the function where the original stops; some writers ignore their
// writes' results as the original does (noted).
(function (root) {
  'use strict';

  class NotPorted extends Error {}

  // ---- DATA_STREAM writes (00974400 / 00974410 / 00974440 / 00974520) -----
  // A stream whose +4 is not 1 swaps the bytes of each value.
  const w8 = (s, v) => s.write([v & 0xff]);
  function w16(s, v) {
    const b = [v & 0xff, (v >>> 8) & 0xff];
    return s.write(s.order() !== 1 ? b.reverse() : b);
  }
  function w32(s, v) {
    const b = [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
    return s.write(s.order() !== 1 ? b.reverse() : b);
  }
  // 00974520: the low word, then the high word, as 8 bytes; swapped as a
  // whole 64-bit value
  function w64(s, lo, hi) {
    const b = [lo & 0xff, (lo >>> 8) & 0xff, (lo >>> 16) & 0xff, (lo >>> 24) & 0xff,
      hi & 0xff, (hi >>> 8) & 0xff, (hi >>> 16) & 0xff, (hi >>> 24) & 0xff];
    return s.write(s.order() !== 1 ? b.reverse() : b);
  }

  // A growing byte array (a reference-by-id, little-endian stream).
  class ByteSink {
    constructor() { this.buf = new Uint8Array(1 << 16); this.n = 0; }
    write(bytes) {
      if (this.n + bytes.length > this.buf.length) {
        const b = new Uint8Array(Math.max(this.buf.length * 2, this.n + bytes.length));
        b.set(this.buf.subarray(0, this.n));
        this.buf = b;
      }
      for (let k = 0; k < bytes.length; k++) this.buf[this.n++] = bytes[k];
      return true;
    }
    order() { return 1; }
    byId() { return true; }
    bytes() { return this.buf.slice(0, this.n); }
  }

  const VT = {
    PERSON_BASE: 0x00c42788, RELATIONSHIP: 0x00c42778, REFEREE: 0x00c427d8, LINESMAN: 0x00c427c4,
    MANAGER_SLOT: 0x00c427fc, STADIUM: 0x00c427ec, TEAM: 0x00c450ec, TEAM_PERSON: 0x00c45028,
    MANAGER: 0x00c45098, MATCH_PLAYER: 0x00c4376c, MARKER: 0x00c4375c, TACTICS: 0x00ab5650,
    PLAYER_TACTICS: 0x00c41ab0, TEAM_TACTICS: 0x00beaf7c, TACTIC_ROLES: 0x00c423b4,
    SEED: 0x00add728,
    CH_PLAYER_TACTICS: 0x00beb524, CH_TEAM_TACTICS: 0x00beb534, CH_SUBSTITUTION: 0x00beb544,
    CH_ROLES: 0x00beb820, CH_INJURED: 0x00beb554,
  };

  // ---- strings ------------------------------------------------------------
  // RAW_STRING::write 0097a030 (vtable +4 of a STRING): u32 length, then
  // length + 1 UTF-16 units (the last is the node's terminator slot).
  function stringPack(m, s, str, db) {
    const node = m.u32(str + 4);
    const t = db.text ? db.text(node) : undefined;
    if (t !== undefined) return textPack(s, t);
    const n = m.u16(node + 4);
    if (!w32(s, n)) return false;
    for (let i = 0; n !== 0 && i <= n; i++) {
      if (!w16(s, m.u16(node + 4) < i ? 0 : m.u16(m.u32(node + 8) + 2 * i))) return false;
    }
    return true;
  }
  // the same over a text this app holds (terminator 0)
  function textPack(s, t) {
    if (!w32(s, t.length)) return false;
    for (let i = 0; i <= t.length && t.length; i++) if (!w16(s, i < t.length ? t.charCodeAt(i) : 0)) return false;
    return true;
  }

  // ---- database references (game-world writers) -----------------------------
  // In a reference-by-id stream (+8 set, the .pkm) a record is its index;
  // otherwise (the save game's own lists) 00414530 adds its uid. The
  // competition's other form (00732030) and a person's mode 8 read
  // database fields this module does not model: "not ported".
  const DATABASE = 0x00d54ec8;            // the game database object; +0xac is read below

  // 00548270 and the inline form in 009657c0, 007b2ee0, 008dabe0: by id an
  // i16 index, -1 none; else 00414530: i16 index and i32 uid (-1 alone for
  // none). The writes' result.
  function refPack(s, rec, db) {
    if (s.byId()) return w16(s, rec === 0 ? -1 : db.index(rec));
    if (rec === 0) return w16(s, -1);
    if (!w16(s, db.index(rec))) return false;
    return w32(s, db.uid(rec));
  }

  // 00738360: a competition; by id as refPack, else 00732030 (db.comp where
  // the whole game is there; alone only its "none" case)
  function compRef(s, rec, db) {
    if (s.byId()) return w16(s, rec === 0 ? -1 : db.index(rec));
    if (db.comp) return db.comp(rec);          // the game's own writer (its adapter)
    if (rec !== 0) throw new NotPorted('competition reference outside a reference-by-id stream (00732030)');
    return w16(s, -1);
  }

  // 0040e1a0: a nation record, i32 index and i32 uid (-1: none)
  function nationPack(s, rec, db) {
    if (rec === 0) return w32(s, -1);
    if (!w32(s, db.index(rec))) return false;
    return w32(s, db.uid(rec));
  }

  // 00732130 (with its third argument 0, as 007388a0 passes it): an embedded
  // club: i32 index, i32 uid, +0x20, 0xff, then +0x24 and the parent's
  // reference (refPack), or 0x32 and the parent nation. Results ignored
  // past the first.
  function clubEmbed(s, rec, db) {
    if (rec === 0) return w32(s, -1);
    const c = db.club(rec);
    w32(s, db.index(rec));
    w32(s, db.uid(rec));
    w8(s, c.b20);
    w8(s, 0xff);
    if ((c.b24 << 24 >> 24) !== 0) {
      w8(s, c.b24);
      refPack(s, c.parent, db);
      return true;
    }
    w8(s, 0x32);
    nationPack(s, c.parent, db);
    return true;
  }

  // 007388a0: a club reference. Outside by-id the embedded club alone; by
  // id the mode byte (result ignored), then mode 2 embeds the club (the
  // only mode the match's packs pass).
  function clubRef(s, rec, mode, db) {
    if (!s.byId()) return clubEmbed(s, rec, db);
    w8(s, mode);
    if ((mode & 0xff) === 2) return clubEmbed(s, rec, db);
    // the other modes come only from callers outside the match (FIXTURE packs with 1 here)
    throw new NotPorted('club reference mode ' + mode);
    return true;
  }

  // 0072c4d0: a person reference, i32 index then the mode byte; mode 2
  // (MATCH_PERSON's own reference) adds 4 to it, the uid and the three
  // names; mode 0 (the FIXTURE's referee) nothing more. Outside by-id a
  // mode 0 becomes 8 when the database's byte +0xac is set.
  function personRef(m, s, rec, mode, db) {
    if (mode === 0 && !s.byId() && m.u8(DATABASE + 0xac) !== 0) mode = 8;
    if (rec === 0) {
      if (!w32(s, -1)) return false;
      return w8(s, mode);
    }
    if (mode === 8 && db.person) return db.person(rec);          // the game's own writer
    if (!w32(s, db.index(rec))) return false;
    if (mode === 0) return w8(s, 0);
    if (mode === 8) throw new NotPorted('person reference mode 8 (0079c560/0079c580)');
    if (!w8(s, mode | 4)) return false;
    if (!w32(s, db.uid(rec))) return false;
    if (mode !== 2) throw new NotPorted('person reference mode ' + mode);
    const names = db.names(rec);
    // each name: a STRING object (its address) or a text this app holds
    for (let k = 0; k < 3; k++) {
      const n = names[k];
      if (!(typeof n === 'number' ? stringPack(m, s, n, db) : textPack(s, n || ''))) return false;
    }
    return true;
  }

  // ---- engine objects --------------------------------------------------------

  // 0095cda0 MATCH_RELATIONSHIP::pack
  function relationshipPack(m, s, a) {
    return w8(s, m.u8(a + 7)) && w8(s, m.u8(a + 6)) && w8(s, m.u8(a + 5)) && w8(s, m.u8(a + 4)) &&
      w32(s, m.i32(a + 8)) && w8(s, m.u8(a + 0xc)) && w32(s, m.i32(a + 0x10));
  }

  // 008c33a0 MARKER::pack (a player's 12-byte marker record; no archive
  // holds one)
  function markerPack(m, s, a) {
    for (let k = 4; k < 0xc; k++) if (!w8(s, m.u8(a + k))) return false;
    return true;
  }

  // 00965a40 MATCH_INJURY::pack (no archive holds one)
  function injuryPack(m, s, a) {
    return w32(s, m.i32(a + 4)) && w8(s, m.u8(a + 8)) && w8(s, m.u8(a + 9));
  }

  // 008b5e60 RANDOM_SEED::pack: the two seeds
  function seedPack(m, s, a) {
    return w32(s, m.i32(a + 4)) && w32(s, m.i32(a + 8));
  }

  // 009828f0 RANDOM::pack: its seed object at +0x9c8 (vtable +4; no archive
  // holds a RANDOM)
  function randomPack(m, s, a) {
    return vcall(m, s, a + 0x9c8, null);
  }

  // 008c5b30 MATCH_PERSON::pack
  const PERSON_I32 = [0x35c, 0x354, 0x358, 0x360, 0x364, 0x36c, 0x370, 0x37c, 0x380, 0x374, 0x378, 0x384, 8];
  function personPack(m, s, p, db) {
    if (!personRef(m, s, m.u32(p + 0x788), 2, db)) return false;
    if (!w32(s, m.i32(p + 0xc))) return false;
    if (!stringPack(m, s, p + 0x78c, db)) return false;
    if (!stringPack(m, s, p + 0x798, db)) return false;
    for (const o of PERSON_I32) if (!w32(s, m.i32(p + o))) return false;
    if (!w8(s, m.u8(p + 0x388))) return false;
    for (let i = 0; i < m.i8(p + 0x388); i++) {
      if (!vcall(m, s, p + 0x38c + 0x14 * i, db)) return false;
    }
    if (!w32(s, m.i32(p + 0x368))) return false;
    return stringPack(m, s, p + 0x7a4, db);
  }

  // 008bc170 PLAYER_TACTICS::pack
  function playerTacticsPack(m, s, e) {
    for (let k = 0; k < 48; k++) if (!w8(s, m.u8(e + 4 + k))) return false;
    return w16(s, m.u16(e + 0x34)) && w16(s, m.u16(e + 0x36)) && w8(s, m.u8(e + 0x3b)) &&
      w64(s, m.u32(e + 0x3c), m.u32(e + 0x40)) && w8(s, m.u8(e + 0x4d)) && w8(s, m.u8(e + 0x4c)) &&
      w64(s, m.u32(e + 0x44), m.u32(e + 0x48)) && w8(s, m.u8(e + 0x4e)) && w8(s, m.u8(e + 0x4f)) &&
      w8(s, m.u8(e + 0x50));
  }

  // 008bc880 TEAM_TACTICS::pack
  function teamTacticsPack(m, s, a) {
    return w32(s, m.u32(a + 4)) && w64(s, m.u32(a + 8), m.u32(a + 0xc));
  }

  // 008bcc10 TACTICS::pack
  function tacticsPack(m, s, t, db) {
    if (!stringPack(m, s, t + 6, db) || !stringPack(m, s, t + 0x12, db) || !stringPack(m, s, t + 0x1e, db)) return false;
    if (!w32(s, m.i32(t + 0x2a)) || !w8(s, m.u8(t + 0x2e))) return false;
    for (let i = 0; i < 11; i++) if (!vcall(m, s, t + 0x30 + 0x52 * i, db)) return false;
    return vcall(m, s, t + 0x3b6, db);
  }

  // 008be890 TACTIC_ROLES::pack: -1 (eight counted lists follow), each
  // list's count and values (004a30b0 get), +0x64, the 11 bytes at +0x68.
  // The counts' results are ignored.
  function rolesPack(m, s, r) {
    w16(s, -1);
    for (let i = 0; i < 8; i++) {
      const l = r + 4 + 0xc * i;
      w16(s, m.u16(l + 8));
      for (let k = 0; (k << 16 >> 16) < m.i16(l + 8); k++) {
        if (!w32(s, m.u32(m.u32(l + 4) + 4 * (k << 16 >> 16)))) return false;
      }
    }
    if (!w32(s, m.i32(r + 0x64))) return false;
    for (let k = 0; k < 11; k++) if (!w8(s, m.u8(r + 0x68 + k))) return false;
    return true;
  }

  // 009665d0 MATCH_MANAGER::pack
  function managerPack(m, s, g, db) {
    if (!vcall(m, s, g + 0x8f0, db) || !vcall(m, s, g + 0xcb8, db)) return false;
    for (const o of [0x878, 0xd2c, 0x808, 0x884]) if (!w32(s, m.i32(g + o))) return false;
    for (let k = 0; k < 0x1c; k++) w8(s, m.u8(g + 0x7b0 + 0xc + k));   // 00787f70: results ignored, 1
    if (!w32(s, m.i32(g + 0x7e8)) || !w32(s, m.i32(g + 0x7f8))) return false;
    for (const o of [0x7d8, 0x7da, 0x7dc, 0x7de, 0x7e0]) if (!w16(s, m.u16(g + o))) return false;
    for (let k = 0; k < 3; k++) if (!w32(s, m.i32(g + 0x7ec + 4 * k))) return false;
    for (let k = 0; k < 23; k++) {
      if (!w16(s, m.u16(g + 0x80c + 2 * k)) || !w16(s, m.u16(g + 0x83a + 2 * k))) return false;
    }
    if (!w16(s, m.u16(g + 0x7e2)) || !w8(s, m.u8(g + 0x875)) || !w16(s, m.u16(g + 0x7e4)) ||
      !w16(s, m.u16(g + 0x7e6))) return false;
    return personPack(m, s, g, db);
  }

  // 0071d5d0: a player's attribute block (MATCH_PLAYER +0x7b0)
  function attributesPack(m, s, a) {
    if (!w8(s, m.u8(a + 0x4d))) return false;
    for (let k = 0; k < 0x41; k++) if (!w8(s, m.u8(a + 0xc + k))) return false;
    return true;
  }

  // 008f5080 MATCH_PLAYER::pack
  const PLAYER_FIELDS = [
    [8, 0x830], [16, 0x800], [16, 0x802], [16, 0x804], [16, 0x806], [16, 0x808], [16, 0x80a], [16, 0x80c],
    [16, 0x810], [8, 0x818], [32, 0x824], [32, 0x828], [32, 0x82c], [32, 0x820], [32, 0x81c], [16, 0x882],
    [16, 0x884], [8, 0x832], [8, 0x833], [32, 0xbfc], [32, 0x814], [16, 0x860], [16, 0x870], [16, 0x872],
    [8, 0x874], [8, 0x875], [8, 0x876], [32, 0x878], [32, 0x87c], [8, 0x880], [8, 0x881],
    [32, 0x838], [32, 0x83c], [32, 0x840], [32, 0x844], [32, 0x848], [32, 0x84c], [32, 0x850], [32, 0x854],
    [16, 0x834], [64, 0x868], [32, 0x858], [32, 0x85c]];
  function playerPack(m, s, p, db) {
    if (!attributesPack(m, s, p + 0x7b0)) return false;
    for (const [bits, o] of PLAYER_FIELDS) {
      const ok = bits === 8 ? w8(s, m.u8(p + o)) : bits === 16 ? w16(s, m.u16(p + o)) :
        bits === 32 ? w32(s, m.u32(p + o)) : w64(s, m.u32(p + o), m.u32(p + o + 4));
      if (!ok) return false;
    }
    return personPack(m, s, p, db);
  }

  // 009ad430: a colour (0xffrrggbb in memory) as RGB555
  function colourPack(m, s, a) {
    return w16(s, ((m.u8(a + 2) & 0xf8) << 7) | ((m.u8(a + 1) & 0xf8) << 2) | (m.u8(a) >>> 3));
  }

  // 0095d060 MATCH_TEAM::pack. Like the original it first points the
  // physio's and the manager's MATCH (+0x68) at the team's, and each
  // player's before packing him.
  function teamPack(m, s, t, db) {
    m.w32(m.u32(t + 0x448) + 0x68, m.u32(t + 0x62c));
    m.w32(m.u32(t + 0x444) + 0x68, m.u32(t + 0x62c));
    if (!clubRef(s, m.u32(t + 0x4a8), 2, db)) return false;
    if (!vcall(m, s, m.u32(t + 0x444), db)) return false;
    if (!w8(s, m.u8(t + 4)) || !w32(s, m.i32(t + 8)) || !w8(s, m.u8(t + 0x630))) return false;
    if (!vcall(m, s, m.u32(t + 0x448), db)) return false;
    for (let k = 0; k < 6; k++) if (!colourPack(m, s, t + 0x4b4 + 4 * k)) return false;
    if (!stringPack(m, s, t + 0xc, db) || !stringPack(m, s, t + 0x18, db)) return false;
    if (!w16(s, m.u16(t + 0x24)) || !w8(s, m.u8(t + 0x26)) || !w32(s, m.i32(t + 0x634))) return false;
    if (!w8(s, m.u8(t + 0x418)) || !w8(s, m.u8(t + 0x2c)) || !w8(s, m.u8(t + 0x564))) return false;
    for (const o of [0x41c, 0x420, 0x424, 0x428]) if (!w32(s, m.i32(t + o))) return false;
    if (!w8(s, m.u8(t + 0x2d))) return false;
    for (let i = 0; i < m.i8(t + 0x2d); i++) if (!vcall(m, s, t + 0x30 + 0x14 * i, db)) return false;
    for (let i = 0; i < m.i8(t + 0x564); i++) {
      const p = m.u32(t + 0x44c + 4 * i);
      m.w32(p + 0x68, m.u32(t + 0x62c));
      if (!vcall(m, s, p, db)) return false;
    }
    if (!w8(s, m.u8(t + 0x43f)) || !w32(s, m.i32(t + 0x440)) || !w32(s, m.i32(t + 0x638))) return false;
    for (const o of [0x42c, 0x430, 0x438]) if (!w32(s, m.i32(t + o))) return false;
    for (const o of [0x434, 0x43d, 0x43c]) if (!w8(s, m.u8(t + o))) return false;
    return w8(s, m.u8(t + 0x43e));
  }

  // 009657c0 MATCH_STADIUM::pack
  function stadiumPack(m, s, st, db) {
    if (!refPack(s, m.u32(st + 4), db)) return false;
    for (const o of [8, 0xc, 0x10, 0x14, 0x18]) if (!w32(s, m.i32(st + o))) return false;
    if (!w8(s, m.u8(st + 0x1c))) return false;
    for (const o of [0x24, 0x28, 0x2c, 0x20, 0x30]) if (!w32(s, m.i32(st + o))) return false;
    return w8(s, m.u8(st + 0x1d));
  }

  // SI_DATE::pack 00995a50 (u8 +8, then SI_SHORT_DATE::pack 00975820:
  // u16 +4, u16 +6); results ignored, 1
  function datePack(m, s, d) {
    w8(s, m.u8(d + 8));
    w16(s, m.u16(d + 4)); w16(s, m.u16(d + 6));
    return true;
  }

  // 007b2ee0 FIXTURE::pack (world code): every result ignored, 1. Its clubs
  // are embedded (mode 2) when `embed`, else by index (mode 0).
  function fixturePack(m, s, f, embed, db) {
    compRef(s, m.u32(f + 4), db);
    refPack(s, m.u32(f + 8), db);
    w8(s, m.u8(f + 0xc));
    const mode = embed ? 2 : 0;
    clubRef(s, m.u32(f + 0x10), mode, db);
    w8(s, m.u8(f + 0x14)); w8(s, m.u8(f + 0x15));
    clubRef(s, m.u32(f + 0x18), mode, db);
    w8(s, m.u8(f + 0x1c)); w8(s, m.u8(f + 0x1d));
    datePack(m, s, f + 0x24);
    w16(s, m.u16(f + 0x34)); w16(s, m.u16(f + 0x36));       // SI_SHORT_DATE at +0x30
    w16(s, m.u16(f + 0x38));
    personRef(m, s, m.u32(f + 0x20), 0, db);
    refPack(s, m.u32(f + 0x3c), db);
    refPack(s, m.u32(f + 0x40), db);
    refPack(s, m.u32(f + 0x44), db);
    w8(s, m.u8(f + 0x48)); w8(s, m.u8(f + 0x49)); w8(s, m.u8(f + 0x4a));
    w16(s, m.u16(f + 0x4c));
    for (const o of [0x4e, 0x4f, 0x50, 0x51]) w8(s, m.u8(f + o));
    w16(s, m.u16(f + 0x60));
    w32(s, m.i32(f + 0x54)); w32(s, m.i32(f + 0x58)); w32(s, m.i32(f + 0x5c));
    return true;
  }

  // 007b3160 RESULT::pack (world code): +0x64, the two 6-byte rows
  // (007b1d50), the FIXTURE; results ignored, the FIXTURE's (1)
  function resultPack(m, s, r, embed, db) {
    w32(s, m.i32(r + 0x64));
    for (let k = 0; k < 6; k++) w8(s, m.u8(r + 0x68 + k));
    for (let k = 0; k < 6; k++) w8(s, m.u8(r + 0x6e + k));
    return fixturePack(m, s, r, embed, db);
  }

  // The change records of the touchline log (008e2610 reads them):
  // 0095cb60 PLAYER_TACTICS_CHANGE, 0095cd40 (team tactics and roles
  // changes), 0095cc20 SUBSTITUTION, 0095ccd0 PLAYER_INJURED.
  const changeHead = (m, s, c) => w8(s, m.u8(c + 4)) && w32(s, m.i32(c + 8)) && w8(s, m.u8(c + 0xc));
  function changePlayerTactics(m, s, c, db) {
    return changeHead(m, s, c) && w8(s, m.u8(c + 0x10)) && vcall(m, s, c + 0x12, db);
  }
  function changeObject(m, s, c, db) { return changeHead(m, s, c) && vcall(m, s, c + 0x10, db); }
  function changeSubstitution(m, s, c) {
    return changeHead(m, s, c) && w8(s, m.u8(c + 0x10)) && w8(s, m.u8(c + 0x11));
  }
  function changeInjured(m, s, c) { return changeHead(m, s, c) && w8(s, m.u8(c + 0x10)); }

  // 008d3d50: every record of the MATCH's change list (+0x4276c: storage
  // +4, i16 count +8), each by its vtable +4
  function changesPack(m, s, match, db) {
    const list = match + 0x4276c;
    for (let i = 0; (i << 16 >> 16) < m.i16(match + 0x42774); i++) {
      const c = m.u32(m.u32(list + 4) + 4 * (i << 16 >> 16));
      if (!vcall(m, s, c, db)) return false;
    }
    return true;
  }

  // vtable +4 of the objects a pack reaches
  const PACK = new Map([
    [VT.PERSON_BASE, personPack], [VT.REFEREE, personPack], [VT.LINESMAN, personPack],
    [VT.MANAGER_SLOT, personPack], [VT.TEAM_PERSON, personPack],
    [VT.MANAGER, managerPack], [VT.MATCH_PLAYER, playerPack], [VT.TEAM, teamPack], [VT.STADIUM, stadiumPack],
    [VT.RELATIONSHIP, relationshipPack], [VT.MARKER, markerPack], [VT.SEED, seedPack],
    [VT.TACTICS, tacticsPack], [VT.PLAYER_TACTICS, playerTacticsPack], [VT.TEAM_TACTICS, teamTacticsPack],
    [VT.TACTIC_ROLES, rolesPack],
    [VT.CH_PLAYER_TACTICS, changePlayerTactics], [VT.CH_TEAM_TACTICS, changeObject], [VT.CH_ROLES, changeObject],
    [VT.CH_SUBSTITUTION, changeSubstitution], [VT.CH_INJURED, changeInjured],
  ]);
  function vcall(m, s, obj, db) {
    const f = PACK.get(m.u32(obj));
    if (!f) throw new NotPorted(`pack of an object with vtable ${(m.u32(obj) >>> 0).toString(16)} at ${(obj >>> 0).toString(16)}`);
    return f(m, s, obj, db);
  }

  // 008dabe0 MATCH::pack. `db.warn(text)` hears the original's warning
  // (00981500) when the MATCH is already set up (+4): the pack goes on.
  // Like the original it re-points the stadium's, the officials' and the
  // teams' MATCH at this one.
  function matchPack(m, s, match, db) {
    if (m.u8(match + 4) !== 0 && db.warn) db.warn('warning 00981500: packing a match that is already set up');
    if (!compRef(s, m.u32(match + 0x18), db)) return false;
    if (!refPack(s, m.u32(match + 0x24), db)) return false;
    if (!refPack(s, m.u32(match + 0x28), db)) return false;
    if (!refPack(s, m.u32(match + 0x2c), db)) return false;
    if (!w16(s, m.u16(match + 6))) return false;
    m.w32(m.u32(match + 0x7c) + 0x34, match);
    for (const o of [0x78, 0x74, 0x70]) m.w32(m.u32(match + o) + 0x68, match);
    m.w32(m.u32(match + 0x8c) + 0x62c, match);
    m.w32(m.u32(match + 0x88) + 0x62c, match);
    for (let k = 0; k < 4; k++) w8(s, m.u8(match + 0x58 + k));      // 005ca220: results ignored, 1
    datePack(m, s, match + 0xc);
    if (!w8(s, m.u8(match + 0x30)) || !w32(s, m.i32(match + 0x38)) || !w8(s, m.u8(match + 0x3c)) ||
      !w32(s, m.i32(match + 0x34)) || !w8(s, m.u8(match + 0x3d)) || !w8(s, m.u8(match + 0x94)) ||
      !w16(s, m.u16(match + 0x3e)) || !w32(s, m.i32(match + 0x40)) || !w32(s, m.i32(match + 0x44))) return false;
    for (const o of [0x70, 0x74, 0x78, 0x7c]) if (!vcall(m, s, m.u32(match + o), db)) return false;
    if (!vcall(m, s, match + 0x427ac, db)) return false;
    resultPack(m, s, m.u32(match + 0x90) + 4, true, db);
    if (!w8(s, m.u8(match + 8))) return false;
    if (!colourPack(m, s, match + 0x6c0) || !colourPack(m, s, match + 0x6c4)) return false;
    if (!vcall(m, s, m.u32(match + 0x88), db) || !vcall(m, s, m.u32(match + 0x8c), db)) return false;
    if (!w32(s, m.i32(match + 0x1c)) || !w32(s, m.i32(match + 0x20))) return false;
    if (m.u16(match + 6) >= 0xd2 && !w32(s, m.i32(match + 0xa0f50))) return false;
    return changesPack(m, s, match, db);
  }

  const api = { NotPorted, ByteSink, VT, w8, w16, w32, w64, stringPack, textPack, refPack, compRef, nationPack, clubEmbed,
    clubRef, personRef, relationshipPack, markerPack, injuryPack, seedPack, randomPack, personPack,
    playerTacticsPack, teamTacticsPack, tacticsPack, rolesPack, managerPack, attributesPack, playerPack,
    colourPack, teamPack, stadiumPack, datePack, fixturePack, resultPack, changesPack, matchPack, vcall };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPack = api;
})(this);
