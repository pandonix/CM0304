// The original's precomputed match tables, data/tables/*.mdt.
//
// File layout: the tag ".mdt" in UTF-16BE (8 bytes), a u16 BE stream flag
// (1), two bytes of padding, then the payload. The payload values are
// little-endian. The engine loads them into globals at startup
// (008cba00, 008cb750, 008cb8b0, 008cbdd0, 008cbf40, 008cc0b0).
// They are parsed as is, never regenerated: the port must read the same
// numbers the original reads.
(function (root) {
  'use strict';

  // name -> [element count, element size, signed]. Layouts not yet
  // confirmed against their loader are kept as raw bytes (size 1).
  const LAYOUT = {
    angle_lookup_table: [120000, 2, false],
    direction_table: [720, 4, true],
    speed_direction_table: [720, 4, true],
    ball_at_feet_offsets: [3600, 4, true],
    distance_angle_table: [288000, 1, false],
    distance_lookup_table: [480000, 1, false],
    si_sqrt_table: [200000, 1, false],
    speed_angle_table: [288000, 1, false],
  };
  const HEADER = 12;
  const MAGIC = [0x00, 0x2e, 0x00, 0x6d, 0x00, 0x64, 0x00, 0x74, 0x00, 0x01];

  function parse(name, file) {
    const [count, size, signed] = LAYOUT[name];
    for (let i = 0; i < MAGIC.length; i++) {
      if (file[i] !== MAGIC[i]) throw new Error(`${name}.mdt: bad header`);
    }
    const raw = file.subarray(HEADER);
    if (raw.length !== count * size) {
      throw new Error(`${name}.mdt: payload ${raw.length} bytes, expected ${count * size}`);
    }
    if (size === 1) return raw;
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const out = size === 2 ? new Uint16Array(count) : new Int32Array(count);
    for (let i = 0; i < count; i++) {
      out[i] = size === 2 ? view.getUint16(i * 2, true)
        : (signed ? view.getInt32(i * 4, true) : view.getUint32(i * 4, true));
    }
    return out;
  }

  // read(name) -> Uint8Array of the whole file. Throws if any table is
  // missing: there is no approximate fallback in the remake.
  function load(read) {
    const t = {};
    for (const name of Object.keys(LAYOUT)) t[name] = parse(name, read(name));
    return t;
  }

  function loadFromDir(dir) {
    const fs = require('node:fs'), path = require('node:path');
    return load(name => new Uint8Array(fs.readFileSync(path.join(dir, name + '.mdt'))));
  }

  const api = { LAYOUT, parse, load, loadFromDir };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMTables = api;
})(this);
