// The uid of a database record that the post-match step asks for (vtable
// slot 2, through 009675a0). Shared by the node world (match-world.js) and
// the page's world (engine-world.js, also bundled into the Web Worker by
// src/build.py), so it uses no node modules.
//
// Two kinds of world answer it:
//   * the world built from the .pkm (stage B): the record is a nation handle
//     the build made, and m.handleUids maps it to the save database's uid;
//   * the replay's world (stage A): the record is a database stand-in whose
//     slot-2 trap answers the uid kept at +4 (DATABASE_RECORD +4 is the uid;
//     replay_pkm.py Database lays the stand-ins out that way).
// Any other record throws: the world does not serve it.
'use strict';

const STANDIN_TRAPS_END = 0x0d010000;   // the stand-in area starts with its trap code
const STANDIN_SIZE = 0x00800000;

function recordUid(m, rec) {
  rec >>>= 0;
  if (m.handleUids && m.handleUids.has(rec)) return m.handleUids.get(rec);
  if (m.standin && rec >= STANDIN_TRAPS_END && rec < m.standin.base + STANDIN_SIZE) {
    const slot2 = m.u32(m.u32(rec) + 8);
    if (slot2 < m.standin.base || slot2 >= STANDIN_TRAPS_END) throw new Error(`record ${rec.toString(16)}: vtable slot 2 is not a stand-in trap`);
    return m.i32(rec + 4);
  }
  throw new Error(`uid of database record ${rec.toString(16)} asked: not served by this world`);
}

// Make m answer the post-match step's uid requests.
function serveRecordUids(m) {
  m.recordUid = rec => recordUid(m, rec);
}

module.exports = { recordUid, serveRecordUids, STANDIN_TRAPS_END, STANDIN_SIZE };
