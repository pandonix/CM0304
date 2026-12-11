// P7-W: the archive-write class (src/core/pack.js). Keys are 4.1.5
// addresses; the 4.1.0 partner follows in the comment.
//
// The fixture worlds (tools/match-oracle/groups_pack.py) give each call a
// stream in the heap: +4 byte order, +8 reference-by-id, +0x10 cursor,
// +0x14 limit; its write slot copies at the cursor and fails (writes
// nothing, returns 0) past the limit. The database records the pack asks
// are the original's own (people and clubs it built from the archive) or
// stand-ins copied into the heap; what the original's virtual calls return
// is read here only from the slots the worlds hold, checked by vtable.
'use strict';
const P = require('../core/pack.js');

const UID_STUB = 0xc304418b;           // mov eax, [ecx + 4]; ret (the worlds' stand-in slot 2)
const ID_AT_4 = 0x00401230;            // the database records' slot 2: mov eax, [ecx + 4]
const NAME_AT = { 0x00531a60: 0x14, 0x007a5270: 0x18, 0x007a5280: 0x1c };   // PERSON slots 12..14

function memStream(m, st) {
  return {
    write(bytes) {
      const cur = m.u32(st + 0x10);
      const end = (cur + bytes.length) >>> 0;
      if (end > m.u32(st + 0x14)) return false;
      for (let k = 0; k < bytes.length; k++) m.w8(cur + k, bytes[k]);
      m.w32(st + 0x10, end);
      return true;
    },
    order: () => m.i32(st + 4),
    byId: () => m.u8(st + 8) !== 0,
  };
}

function memDb(m) {
  const slot = (rec, k) => m.u32(m.u32(rec) + 4 * k);
  return {
    index: rec => m.i32(rec + 8),
    uid(rec) {
      const f = slot(rec, 2);
      if (f !== ID_AT_4 && m.u32(f) !== UID_STUB) throw new Error(`record ${rec.toString(16)}: slot 2 ${f.toString(16)} is not an id at +4`);
      return m.i32(rec + 4);
    },
    names(rec) {
      return [12, 13, 14].map(k => {
        const at = NAME_AT[slot(rec, k)];
        if (at === undefined) throw new Error(`record ${rec.toString(16)}: name slot ${k} ${slot(rec, k).toString(16)}`);
        const nr = m.u32(rec + at);
        return nr ? nr + 0xc : '';
      });
    },
    club: rec => ({ b20: m.u8(rec + 0x20), b24: m.u8(rec + 0x24), parent: m.u32(rec + 0x1c) }),
    text: () => undefined,
    warn: null,
  };
}

const call = f => (m, ecx, [st]) => (f(m, memStream(m, st >>> 0), ecx >>> 0, memDb(m)) ? 1 : 0);

const PORTS = {
  '008dabe0': call(P.matchPack),                       // 4.1.0 008d04d0
  '0095d060': call(P.teamPack),                        // 4.1.0 00950d30
  '009665d0': call(P.managerPack),                     // 4.1.0 0095a1f0
  '008f5080': call(P.playerPack),                      // 4.1.0 008ea9c0
  '008c5b30': call(P.personPack),                      // 4.1.0 008bbc70
  '009657c0': call(P.stadiumPack),                     // 4.1.0 009595b0
  '0095cda0': call(P.relationshipPack),                // 4.1.0 00950a70
  '008d3d50': call(P.changesPack),                     // 4.1.0 008c9690
  '008c33a0': call(P.markerPack),                      // 4.1.0 008b9670
  '00965a40': call(P.injuryPack),                      // 4.1.0 00959830
  '009828f0': call(P.randomPack),                      // 4.1.0 00974a20
};

module.exports = { PORTS, memStream, memDb };
