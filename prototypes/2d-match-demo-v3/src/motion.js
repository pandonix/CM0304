// CM 03/04 4.1.0. Coordinates exposed to the player are metres, x along the pitch.
// The retail angle convention has 0 along its second axis and 90 along its first.
(function (root) {
  'use strict';
  const SCALE = 16384;
  const UNITS = 80 / 7.32; // project the original 80-unit goal mouth onto this pitch
  const TICK = 0.05; // demo playback time per native trajectory sample
  const layout = {
    angle_lookup_table: [120000, 2], direction_table: [720, 4],
    speed_direction_table: [720, 4], ball_at_feet_offsets: [3600, 4],
  };

  function loadTables() {
    let read;
    if (typeof module !== 'undefined' && module.exports) {
      const fs = require('node:fs'), path = require('node:path');
      const dir = path.resolve(__dirname, '../../../copy/cm0304-4.1.0-from-iso/install/data/tables');
      if (!fs.existsSync(dir)) return null;
      read = name => fs.readFileSync(path.join(dir, name + '.mdt')).subarray(12);
    } else {
      const data = JSON.parse(document.getElementById('motionData').textContent);
      if (!data) return null;
      read = name => Uint8Array.from(atob(data[name]), c => c.charCodeAt(0));
    }
    const tables = {};
    for (const [name, [count, size]] of Object.entries(layout)) {
      const raw = read(name), view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
      if (raw.length !== count * size) throw new Error('运动查找表长度异常 ' + name);
      const values = tables[name] = new Int32Array(count);
      for (let i = 0; i < count; i++) values[i] = size === 2 ? view.getUint16(i * size, true) : view.getInt32(i * size, true);
    }
    return tables;
  }
  const tables = loadTables();
  const wrap = n => (n % 360 + 360) % 360;
  const trunc = Math.trunc;
  const rnd10 = n => trunc((n + Math.sign(n) * 5) / 10);

  // 008c6080 rounds to tenths, magnifying tiny near-axis vectors before lookup.
  function bearing(dx, dy) {
    const x = Math.round(dy * UNITS), y = Math.round(dx * UNITS);
    if (!x && !y) return 0;
    let a = rnd10(x), b = rnd10(y);
    if ((!a && x && Math.abs(b) < 20) || (!b && y && Math.abs(a) < 20) || (!a && !b)) {
      a = rnd10(5 * x); b = rnd10(5 * y);
      if (!a && !b) { a = x; b = y; }
    }
    if (tables && a >= -150 && a < 150 && b >= -200 && b < 200) {
      return tables.angle_lookup_table[(a + 150) * 400 + b + 200];
    }
    return wrap(Math.round(Math.atan2(dy, dx) * 180 / Math.PI));
  }
  function component(angle, axis, table, scale) {
    if (tables) return tables[table][angle * 2 + 1 - axis] / scale;
    const radians = angle * Math.PI / 180;
    return trunc(scale * (axis ? Math.sin(radians) : Math.cos(radians))) / scale;
  }
  function speedComponent(angle, axis) { return component(angle, axis, 'speed_direction_table', 1024); }
  function direction(angle, axis) { return component(angle, axis, 'direction_table', SCALE); }
  function foot(angle, axis, slot = 0) {
    // set_coords_to_ball_player uses the first pair. Other kick states have four further pairs.
    if (tables) return tables.ball_at_feet_offsets[(angle * 5 + slot) * 2 + 1 - axis] / UNITS;
    return trunc(direction(angle, axis) * (15 + slot)) / UNITS;
  }
  function turn(from, to) {
    // Shortest-arc midpoint, 008c7520 (unbiased branch). Snap the final degree in the demo.
    const diff = wrap(to - from + 180) - 180;
    return Math.abs(diff) < 2 ? to : wrap(Math.floor(from + diff / 2));
  }

  // 0094c500 builds the two interior control points. 0094bb80 initializes
  // fixed-point cubic forward differences, advanced by additions at 0094c7b0.
  function axisSamples(start, end, side, ticks, curved) {
    const path = new Int32Array(ticks + 1);
    const h = trunc(SCALE / ticks), h2 = trunc(h * h / SCALE), h3 = trunc(h * h2 / SCALE);
    const third = trunc((end - start) / 3);
    const c1 = start + third + side, c2 = end - third + side;
    const quad = (start - 2 * c1 + c2) * h2;
    const cubic = (-start + 3 * c1 - 3 * c2 + end) * h3;
    let pos = start * SCALE;
    let velocity = curved ? 3 * ((c1 - start) * h + quad) + cubic : (end - start) * h;
    let acc = curved ? 6 * (quad + cubic) : 0;
    const jerk = curved ? 6 * cubic : 0;
    for (let i = 0; i <= ticks; i++) {
      path[i] = Math.floor(pos / SCALE);
      pos += velocity; velocity += acc; acc += jerk;
    }
    return path;
  }

  // Positive-lift branch of plot_bounce (0094cbb0): integer rise to the
  // midpoint, mirrored descent, plus the distributed end-height difference.
  function flight(sx, sy, tx, ty, seconds, bend, startZ, endZ, apex) {
    const ticks = Math.max(2, Math.round(seconds / TICK));
    const x0 = Math.round(sx * UNITS), y0 = Math.round(sy * UNITS);
    const x1 = Math.round(tx * UNITS), y1 = Math.round(ty * UNITS);
    const dx = x1 - x0, dy = y1 - y0, len = Math.max(1, Math.floor(Math.hypot(dx, dy)));
    let curve = trunc(len * bend / 133);
    if (len < 250) curve = len < 80 ? 0 : trunc(curve * (len - 80) / 170);
    const normal = trunc(curve * 4 / 3);
    // Swapping the two original pitch axes reverses the perpendicular.
    const x = axisSamples(x0, x1, -trunc(normal * dy / len), ticks, !!curve);
    const y = axisSamples(y0, y1, trunc(normal * dx / len), ticks, !!curve);
    const z = new Int32Array(ticks + 1);
    const z0 = Math.round(startZ * UNITS), z1 = Math.round(endZ * UNITS);
    const rise = Math.max(0, Math.round(apex * UNITS / Math.max(1, Math.floor(ticks / 2))));
    const slope = trunc(100 * (z1 - z0) / ticks);
    for (let i = 0; i <= ticks; i++) z[i] = Math.max(0, z0 + trunc(i * slope / 100) + Math.min(i, ticks - i) * rise);
    return { x, y, z, ticks };
  }
  function point(path, i) { return { x: path.x[i] / UNITS, y: path.y[i] / UNITS, z: path.z[i] / UNITS }; }

  // Retail replay panel: 00594ca0 -> 009e7dd0 -> 009e8220 / 009e82f0.
  // Work in logical sprite pixels first, then scale the whole sprite for the
  // Canvas zoom and device density. The normal-size ball uses a 2r+1 bitmap.
  function ballSprite(zMetres, pixelsPerMetre, dpr) {
    const pixel = Math.max(dpr, pixelsPerMetre / 5); // v3 reference view: 5 px per metre
    const base = 2; // normal retail radius at the reference pitch scale
    // Live matches store float32 metres. Snap only floating-point noise at band edges.
    const z = Math.max(0, zMetres * UNITS) + 0.00001;
    const level = Math.min(4, trunc(z / 25));
    return {
      radius: (base + level + 0.5) * pixel,
      shadowOffset: trunc(z * 0.75) * pixel,
    };
  }

  // 0094cbb0 checks the interpolated crossing of the line, inside +/-40 and below 27.
  function goalLine(y, z, centre) {
    const lateral = Math.floor(Math.abs(y - centre) * UNITS + 1e-8);
    const height = Math.floor(z * UNITS + 1e-8);
    if (height < 27 && lateral < 40) return 'goal';
    if (height === 27 && lateral <= 41) return 'bar';
    if (height < 27 && (lateral === 40 || lateral === 41)) return 'post';
    return 'miss';
  }
  const api = { goalLine, bearing, direction, speedComponent, foot, turn, flight, point, ballSprite, TICK, UNITS, retail: !!tables };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CM_MOTION = api;
})(globalThis);
