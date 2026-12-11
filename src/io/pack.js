// P7-W: write a MATCH as a kick-off archive (.pkm), the way the game's
// MATCH::pack (008dabe0, ported in src/core/pack.js) writes it.
//
//   pack(m, match, { input })      -> Uint8Array, the whole .pkm file
//
// `input` is the unpack input the MATCH was built with (src/core/unpack.js
// defaultInput, or kickoff-build.js's): its log says what each database
// handle stands for, which is what the original asks its database records
// when it packs (index, uid, a person's names, a club's bytes and parent).
// The file starts with the 12-byte header the game writes (u8 0 = not
// compressed, ".pkm" in UTF-16, u16 file version, u8 0); the version is
// `opts.version` or 0xe0, the version of every archive seen.
//
// A MATCH that has been played (+4 set) is packed all the same: the
// original only logs a warning (opts.onWarn hears it).
(function (root) {
  'use strict';
  const req = typeof require === 'function' ? require : null;
  const P = req ? req('../core/pack.js') : root.CMPack;

  const PKM_HEADER = 12;
  const FILE_VERSION = 0xe0;

  // The database side of the pack from an unpack input's log.
  function databaseFromInput(input, opts = {}) {
    const info = new Map();
    for (const [h, kind, v] of input.log || []) info.set(h, [kind, v]);
    const get = rec => {
      const e = info.get(rec);
      if (!e) throw new P.NotPorted(`database record ${(rec >>> 0).toString(16)}: not in the unpack input`);
      return e;
    };
    // a club's parent: a token standing for the record the original holds
    const parentOf = par => {
      if (!par) return 0;
      if (par[0] === 'nation') return par[1] === -1 ? 0 : { index: par[1], uid: par[2] };
      if (par[0] === 'u16') return par[1] === 0xffff ? 0 : { index: par[1] };
      return par[1] === -1 ? 0 : { index: par[1] };      // 'index': not a form this pack writes
    };
    return {
      index(rec) {
        if (typeof rec === 'object') return rec.index;
        const [kind, v] = get(rec);
        return kind === 'ref' ? v.index : v.id;
      },
      uid(rec) {
        if (typeof rec === 'object') return rec.uid;
        const [kind, v] = get(rec);
        if (v.uid === null || v.uid === undefined) throw new P.NotPorted(`uid of ${kind} record ${JSON.stringify(v)}: not in the archive`);
        return v.uid;
      },
      names(rec) {
        const [kind, v] = get(rec);
        if (kind !== 'person') throw new P.NotPorted(`names of a ${kind} record: not in the archive`);
        return v.names;
      },
      club(rec) {
        const [kind, v] = get(rec);
        if (kind !== 'club') throw new P.NotPorted(`club fields of a ${kind} record: not in the archive`);
        const b24 = v.b[2] === 0x32 ? 0 : v.b[2];
        return { b20: v.b[0], b24, parent: parentOf(v.parent) };
      },
      text(node) {
        const e = info.get(node);
        return e && e[0] === 'string' ? e[1] : undefined;
      },
      warn: opts.onWarn || null,
    };
  }

  // The archive body (no header) of a MATCH.
  function packBody(m, match, opts = {}) {
    const db = opts.db || databaseFromInput(opts.input, opts);
    const s = new P.ByteSink();
    if (!P.matchPack(m, s, match, db)) throw new Error('MATCH::pack failed');
    return s.bytes();
  }

  function pack(m, match, opts = {}) {
    const body = packBody(m, match, opts);
    const out = new Uint8Array(PKM_HEADER + body.length);
    const v = opts.version === undefined ? FILE_VERSION : opts.version;
    out.set([0, 0x2e, 0, 0x70, 0, 0x6b, 0, 0x6d, 0, v & 0xff, (v >>> 8) & 0xff, 0]);
    out.set(body, PKM_HEADER);
    return out;
  }

  const api = { pack, packBody, databaseFromInput, PKM_HEADER, FILE_VERSION };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMPackArchive = api;
})(this);
