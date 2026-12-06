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

  // Where the original's loaders put each table in its globals, and how
  // (read from the loops in 008cb750, 008cb8b0, 008cba00, 008cbdd0,
  // 008cbf40, 008cc0b0). Records with a stride wider than the values read
  // keep their other bytes untouched (zero at startup).
  //   [global address, bytes per value, record stride, value offsets in record]
  const PLACEMENT = {
    angle_lookup_table: [0x00dc4588, 2, 2, [0]],  // 4.1.0 00daf2e0
    distance_lookup_table: [0x00dfef08, 4, 4, [0]],  // 4.1.0 00de9c60
    ball_at_feet_offsets: [0x00dbf120, 4, 12, [0, 4]],  // 4.1.0 00da9e78
    distance_angle_table: [0x00d55998, 4, 12, [0, 4]],  // 4.1.0 00d406f0
    si_sqrt_table: [0x00e74d48, 4, 4, [0]],  // 4.1.0 00e5faa0
    direction_table: [0x00eebf90, 4, 4, [0]],  // 4.1.0 00ed6ce8
    speed_direction_table: [0x00e74208, 4, 4, [0]],  // 4.1.0 00e5ef60
    speed_angle_table: [0x00ea5a90, 4, 20, [0x10, 0, 4, 8, 0xc]],  // 4.1.0 00e907e8
  };

  // Write the payloads into the exe globals on memory `m`, as the
  // original's loaders do at startup. read(name) returns the whole file.
  function install(m, read) {
    for (const [name, [addr, size, stride, offsets]] of Object.entries(PLACEMENT)) {
      const file = read(name);
      const raw = file.subarray(HEADER);
      const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
      const n = raw.length / size;
      for (let i = 0; i < n; i++) {
        const rec = Math.floor(i / offsets.length), k = i % offsets.length;
        const at = addr + rec * stride + offsets[k];
        if (size === 2) m.w16(at, view.getUint16(i * 2, true));
        else m.w32(at, view.getUint32(i * 4, true));
      }
    }
  }

  function loadFromDir(dir) {
    const fs = require('node:fs'), path = require('node:path');
    return load(name => new Uint8Array(fs.readFileSync(path.join(dir, name + '.mdt'))));
  }

  function installFromDir(m, dir) {
    const fs = require('node:fs'), path = require('node:path');
    install(m, name => new Uint8Array(fs.readFileSync(path.join(dir, name + '.mdt'))));
  }

  const api = { LAYOUT, PLACEMENT, parse, load, loadFromDir, install, installFromDir };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMTables = api;
})(this);
