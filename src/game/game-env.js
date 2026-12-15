// W1-A: the world outside the game, as the Unicorn oracle fixes it
// (tools/game-oracle/gamevm.py): the file system and the C runtime / Win32
// stand-ins whose answers end up in the game's memory.
//
// The oracle's answers are fixed so two runs agree; a port must give the
// same ones for the whole-memory comparison to hold (docs/game-heap.md 4.4):
//
//   time()               FIXED_TIME, 2003-12-01 00:00:00 (UTC, as localtime)
//   GetTickCount()       starts at 100000, +16 per call
//   GlobalMemoryStatus   a 1 GB machine with 768 MB free (the .cm4 unpacker
//                        sizes its buffer from it, which moves every later
//                        heap address)
//   GetSystemInfo        one x86 processor, Pentium 4 family 15
//   GetKeyboardLayout    0x08040804 (Chinese, PRC)
//   rand / srand         msvcr71's LCG
//   _stat, _findfirst    file times FIXED_TIME
//
// Allocating stand-ins go through the GameMem heap: fopen takes a 0x20
// block for the FILE (fclose frees it; a file that does not exist for
// reading takes none), the first localtime a 0x24 block for its result.
//
// Files: Windows paths are folded to lower case under c:\cm0304\ (the game
// folder, read-only) with an overlay for written, unpacked and deleted
// files, as gamevm.VFS. The base is a host directory (node:
// copy/CM0304-MC, the user's own game) or, elsewhere, a provider object
// { read(rel) -> Uint8Array|null, isDir(rel), list(rel) -> [[name, isDir, size]] }
// over the user's files (rel: path below the game folder, lower case,
// backslashes).
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';

  const FIXED_TIME = 1070236800;
  const TICK_START = 100000;
  const TICK_STEP = 16;
  const WIN_ROOT = 'c:\\cm0304\\';
  const KEYBOARD_LAYOUT = 0x08040804;
  // MEMORYSTATUS: length, load, total phys, avail phys, total page file,
  // avail page file, total virtual, avail virtual
  const MEMORY_STATUS = [32, 25, 1 << 30, 768 << 20, 2 ** 31, 1536 << 20, 0x7ffe0000, 0x7f000000];
  // SYSTEM_INFO ('<HHIIIIIIIHH'): arch, reserved, page size, min app addr,
  // max app addr, active mask, processors, type, granularity, level, revision
  const SYSTEM_INFO = [[2, 0], [2, 0], [4, 4096], [4, 0x10000], [4, 0x7ffeffff], [4, 1], [4, 1], [4, 586],
    [4, 0x10000], [2, 15], [2, 0x0209]];
  const FILE_SIZE = 0x20;
  const TM_SIZE = 0x24;
  const IOEOF = 0x10;

  function norm(p) {
    p = p.replace(/\//g, '\\').toLowerCase();
    while (p.includes('\\\\')) p = p.replace(/\\\\/g, '\\');
    if (!p.startsWith('c:')) p = WIN_ROOT + p.replace(/^\\+/, '');
    const parts = [];
    for (const x of p.split('\\')) {
      if (x === '..') { if (parts.length > 1) parts.pop(); } else if (x !== '.' && x !== '') parts.push(x);
    }
    return parts.join('\\');
  }

  // node: a host directory as the read-only base (case-insensitive names)
  function hostProvider(dir) {
    const fs = require('fs');
    const path = require('path');
    const resolve = rel => {
      let cur = dir;
      if (!rel) return cur;
      for (const part of rel.split('\\')) {
        let names;
        try { names = fs.readdirSync(cur); } catch (e) { return null; }
        const hit = names.find(x => x.toLowerCase() === part);
        if (hit === undefined) return null;
        cur = path.join(cur, hit);
      }
      return cur;
    };
    return {
      read(rel) {
        const h = resolve(rel);
        if (!h) return null;
        try { return fs.statSync(h).isFile() ? new Uint8Array(fs.readFileSync(h)) : null; } catch (e) { return null; }
      },
      isDir(rel) {
        const h = resolve(rel);
        try { return !!h && fs.statSync(h).isDirectory(); } catch (e) { return false; }
      },
      list(rel) {
        const h = resolve(rel);
        let names;
        try { names = fs.readdirSync(h).sort(); } catch (e) { return null; }
        return names.map(x => {
          const st = fs.statSync(path.join(h, x));
          return [x, st.isDirectory(), st.isFile() ? st.size : 0];
        });
      },
    };
  }
  function defaultGameDir() {
    const path = require('path');
    return path.join(__dirname, '..', '..', 'copy', 'CM0304-MC');
  }

  class VFS {
    constructor(base) {
      this.base = base || (node ? hostProvider(defaultGameDir()) : null);
      this.overlay = new Map();
      this.deleted = new Set();
      this.dirs = new Set();
    }
    static norm(p) { return norm(p); }
    _rel(n) {
      const b = WIN_ROOT.slice(0, -1);
      if (n === b) return '';
      return n.startsWith(b + '\\') ? n.slice(b.length + 1) : null;
    }
    read(p) {
      const n = norm(p);
      if (this.overlay.has(n)) return this.overlay.get(n);
      if (this.deleted.has(n)) return null;
      const r = this._rel(n);
      return r === null || !this.base ? null : this.base.read(r);
    }
    write(p, data) {
      const n = norm(p);
      this.overlay.set(n, Uint8Array.from(data));
      this.deleted.delete(n);
    }
    remove(p) {
      const n = norm(p);
      const found = this.exists(p);
      this.overlay.delete(n);
      this.deleted.add(n);
      return found;
    }
    isDir(p) {
      const n = norm(p);
      if (this.dirs.has(n)) return true;
      if (this.deleted.has(n)) return false;
      const r = this._rel(n);
      return r !== null && !!this.base && this.base.isDir(r);
    }
    exists(p) { return this.read(p) !== null || this.isDir(p); }
    mkdir(p) {
      if (this.isDir(p)) return false;
      const n = norm(p);
      this.dirs.add(n);
      this.deleted.delete(n);
      return true;
    }
    rmdir(p) {
      const n = norm(p);
      if (!this.isDir(p)) return false;
      this.dirs.delete(n);
      this.deleted.add(n);
      return true;
    }
    // [[name, isDir, size]] of a directory, overlay merged, sorted by lower-case name
    listdir(d) {
      const n = norm(d);
      const out = new Map();
      const r = this._rel(n);
      if (r !== null && this.base && !this.deleted.has(n) && this.base.isDir(r)) {
        for (const [x, isDir, size] of this.base.list(r) || []) {
          if (this.deleted.has(norm(n + '\\' + x))) continue;
          out.set(x.toLowerCase(), [x, isDir, size]);
        }
      }
      const parentOf = k => k.slice(0, k.lastIndexOf('\\'));
      const nameOf = k => k.slice(k.lastIndexOf('\\') + 1);
      for (const [k, v] of this.overlay) if (parentOf(k) === n) out.set(nameOf(k), [nameOf(k), false, v.length]);
      for (const k of this.dirs) if (parentOf(k) === n) out.set(nameOf(k), [nameOf(k), true, 0]);
      return [...out.keys()].sort().map(k => out.get(k));
    }
  }

  // fnmatch.fnmatchcase
  function fnmatch(name, pat) {
    let re = '';
    for (let i = 0; i < pat.length; i++) {
      const c = pat[i];
      if (c === '*') re += '.*';
      else if (c === '?') re += '.';
      else if (c === '[') {
        const j = pat.indexOf(']', i + 2);
        if (j < 0) re += '\\[';
        else {
          let body = pat.slice(i + 1, j).replace(/\\/g, '\\\\');
          if (body[0] === '!') body = '^' + body.slice(1);
          re += '[' + body + ']';
          i = j;
        }
      } else re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
    return new RegExp('^' + re + '$', 's').test(name);
  }

  // Python's bytearray[pos:pos + len(x)] = x (a start past the end appends)
  function splice(data, pos, x) {
    const lo = Math.min(pos, data.length), hi = Math.min(pos + x.length, data.length);
    const out = new Uint8Array(data.length - (hi - lo) + x.length);
    out.set(data.subarray(0, lo));
    out.set(x, lo);
    out.set(data.subarray(hi), lo + x.length);
    return out;
  }

  function latin1(bytes) { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return s; }

  // The stand-ins bound to one GameMem. Paths and modes are JS strings
  // (callers read the C strings: env.cstr(addr)).
  class GameEnv {
    constructor(m, vfs) {
      this.m = m;
      this.vfs = vfs || new VFS();
      this.files = new Map();      // FILE* -> {path, mode, pos, writing, dirty, data}
      this.finds = new Map();
      this.nextFind = 1;
      this.tick = TICK_START;
      this.rand = 1;
      this.tm = null;
    }
    // counters, files and overlay from a state (game-state.js)
    static fromState(m, st, base) {
      const e = new GameEnv(m, new VFS(base));
      e.tick = st.tick; e.rand = st.rand; e.tm = st.tm; e.nextFind = st.nextFind;
      e.files = new Map([...st.files].map(([k, o]) => [k, Object.assign({}, o, { data: o.data.slice() })]));
      e.finds = new Map([...st.finds].map(([k, v]) => [k, v.map(x => x.slice())]));
      e.vfs.overlay = new Map(st.vfs.overlay);
      e.vfs.deleted = new Set(st.vfs.deleted);
      e.vfs.dirs = new Set(st.vfs.dirs);
      return e;
    }
    cstr(a) {
      const out = [];
      for (let c; (c = this.m.u8(a)); a++) out.push(c);
      return latin1(out);
    }
    wstr(a) {
      let s = '';
      for (let c; (c = this.m.u16(a)); a += 2) s += String.fromCharCode(c);
      return s;
    }

    // -- stdio -------------------------------------------------------------------
    setEof(f) { this.m.w32(f + 0xc, this.m.u32(f + 0xc) | IOEOF); }
    fopen(path, mode) {
      let data;
      if (mode.includes('r')) {
        data = this.vfs.read(path);
        if (data === null) return 0;
      } else if (mode.includes('a')) data = this.vfs.read(path) || new Uint8Array(0);
      else data = new Uint8Array(0);
      const f = this.m.alloc(FILE_SIZE);
      this.files.set(f, { path, mode, data: Uint8Array.from(data), pos: mode.includes('a') ? data.length : 0,
        writing: /[wa+]/.test(mode), dirty: mode.includes('w') });
      if (mode.includes('w')) this.vfs.write(path, new Uint8Array(0));
      return f;
    }
    fclose(f) {
      const o = this.files.get(f);
      if (!o) return -1;
      this.files.delete(f);
      if (o.writing) this.vfs.write(o.path, o.data);
      this.m.free(f);
      return 0;
    }
    fread(buf, size, count, f) {
      const o = this.files.get(f);
      const want = size * count;
      const chunk = o.data.subarray(o.pos, o.pos + want);
      if (chunk.length) this.m.write(buf, chunk);
      o.pos += chunk.length;
      if (chunk.length < want) this.setEof(f);
      return size ? Math.floor(chunk.length / size) : 0;
    }
    fwrite(buf, size, count, f) {
      const o = this.files.get(f);
      const n = size * count;
      o.data = splice(o.data, o.pos, n ? this.m.read(buf, n) : new Uint8Array(0));
      o.pos += n;
      return count;
    }
    fseek(f, off, whence) {
      const o = this.files.get(f);
      off |= 0;
      const base = [0, o.pos, o.data.length][whence];
      if (base + off < 0) return -1;
      o.pos = base + off;
      this.m.w32(f + 0xc, this.m.u32(f + 0xc) & ~IOEOF);
      return 0;
    }
    ftell(f) { const o = this.files.get(f); return o ? o.pos : -1; }
    fgetc(f) {
      const o = this.files.get(f);
      if (o.pos >= o.data.length) { this.setEof(f); return 0xffffffff; }
      return o.data[o.pos++];
    }
    // binary-mode wide read (the game opens its files "rb")
    fgetwc(f) {
      const o = this.files.get(f);
      if (!o.mode.includes('b')) throw new Error('fgetwc on a text-mode file ' + o.path);
      if (o.pos + 2 > o.data.length) { o.pos = o.data.length; this.setEof(f); return 0xffff; }
      const c = o.data[o.pos] | (o.data[o.pos + 1] << 8);
      o.pos += 2;
      return c;
    }
    fputwc(c, f) {
      const o = this.files.get(f);
      if (!o.mode.includes('b')) throw new Error('fputwc on a text-mode file ' + o.path);
      o.data = splice(o.data, o.pos, Uint8Array.of(c & 0xff, (c >> 8) & 0xff));
      o.pos += 2;
      return c & 0xffff;
    }
    rename(a, b) {
      const d = this.vfs.read(a);
      if (d === null || this.vfs.exists(b)) return 0xffffffff;
      this.vfs.write(b, d);
      this.vfs.remove(a);
      return 0;
    }
    remove(p) { return this.vfs.remove(p) ? 0 : -1; }
    mkdir(p) { return this.vfs.mkdir(p) ? 0 : -1; }
    rmdir(p) { return this.vfs.rmdir(p) ? 0 : -1; }
    // struct _stat (32-bit time_t)
    stat(path, buf) {
      const d = this.vfs.read(path);
      const isDir = d === null && this.vfs.isDir(path);
      if (d === null && !isDir) return 0xffffffff;
      const m = this.m;
      m.w32(buf, 2); m.w16(buf + 4, 0); m.w16(buf + 6, isDir ? 0x41ff : 0x81b6);
      m.w16(buf + 8, 1); m.w16(buf + 10, 0); m.w16(buf + 12, 0); m.w16(buf + 14, 0);
      m.w32(buf + 16, 2); m.w32(buf + 20, isDir ? 0 : d.length);
      m.w32(buf + 24, FIXED_TIME); m.w32(buf + 28, FIXED_TIME); m.w32(buf + 32, FIXED_TIME);
      return 0;
    }
    // struct _finddata_t: attrib, time_create, time_access, time_write, size, name[260]
    _findEntry(buf, [name, isDir, size]) {
      const m = this.m;
      m.w32(buf, isDir ? 0x10 : 0x20);
      m.w32(buf + 4, FIXED_TIME); m.w32(buf + 8, FIXED_TIME); m.w32(buf + 12, FIXED_TIME);
      m.w32(buf + 16, size);
      const nb = [];
      for (const ch of name) nb.push(ch.charCodeAt(0) < 256 ? ch.charCodeAt(0) : 0x3f);
      const b = new Uint8Array(260);
      b.set(nb.slice(0, 259));
      m.write(buf + 20, b);
    }
    findfirst(spec, buf) {
      const n = norm(spec);
      const i = n.lastIndexOf('\\');
      const d = i < 0 ? n : n.slice(0, i), pat = i < 0 ? '' : n.slice(i + 1);
      let hits = this.vfs.listdir(d).filter(e => fnmatch(e[0].toLowerCase(), pat.toLowerCase()));
      if (pat === '*' || pat === '*.*') hits = [['.', true, 0], ['..', true, 0]].concat(hits);
      if (!hits.length) return 0xffffffff;
      const h = this.nextFind++;
      this._findEntry(buf, hits[0]);
      this.finds.set(h, hits.slice(1));
      return h;
    }
    findnext(h, buf) {
      const rest = this.finds.get(h);
      if (!rest || !rest.length) return 0xffffffff;
      this._findEntry(buf, rest.shift());
      return 0;
    }
    findclose(h) { return this.finds.delete(h) ? 0 : -1; }

    // -- time, ticks, randomness, machine facts ---------------------------------
    time(p) { if (p) this.m.w32(p, FIXED_TIME); return FIXED_TIME; }
    // gmtime of *p into the one result buffer (allocated on first use)
    localtime(p) {
      const t = new Date(this.m.i32(p) * 1000);
      if (this.tm === null) this.tm = this.m.alloc(TM_SIZE);
      const y0 = Date.UTC(t.getUTCFullYear(), 0, 1);
      const yday = Math.floor((t.getTime() - y0) / 86400000);
      const v = [t.getUTCSeconds(), t.getUTCMinutes(), t.getUTCHours(), t.getUTCDate(), t.getUTCMonth(),
        t.getUTCFullYear() - 1900, t.getUTCDay(), yday, 0];
      v.forEach((x, i) => this.m.w32(this.tm + 4 * i, x));
      return this.tm;
    }
    srand(s) { this.rand = s >>> 0; return 0; }
    // msvcr71's rand: the MS LCG, 15 bits
    rnd() {
      this.rand = (Math.imul(this.rand, 214013) + 2531011) >>> 0;
      return (this.rand >>> 16) & 0x7fff;
    }
    getTickCount() { this.tick += TICK_STEP; return this.tick; }
    globalMemoryStatus(p) { MEMORY_STATUS.forEach((x, i) => this.m.w32(p + 4 * i, x)); }
    getSystemInfo(p) {
      let o = 0;
      for (const [n, x] of SYSTEM_INFO) { if (n === 2) this.m.w16(p + o, x); else this.m.w32(p + o, x); o += n; }
    }
    getKeyboardLayout() { return KEYBOARD_LAYOUT; }
  }

  const api = { VFS, GameEnv, norm, fnmatch, hostProvider, FIXED_TIME, TICK_START, TICK_STEP, MEMORY_STATUS,
    SYSTEM_INFO, KEYBOARD_LAYOUT, FILE_SIZE, TM_SIZE, WIN_ROOT };
  if (node && module.exports) module.exports = api;
  else root.CMGameEnv = api;
})(this);
