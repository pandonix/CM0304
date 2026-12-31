// W1-D: the runtime the ported load-game functions run on.
//
// A port is a JS function (R, ecx, ...args) for an original function at a
// fixed address, working on the original's memory (GameMem) with the
// oracle's C runtime and Win32 answers (GameEnv). It keeps the original's
// calling shape: `ecx` is the object of a thiscall (0 when there is none),
// the rest are the stack arguments in order. An argument the original
// passes by value as a structure is passed as the address of a copy the
// caller made in its frame (the callee owns the copy, as in the original).
//
// Locals whose address the original takes live in the oracle's stack
// region (R.alloca); other locals are JS variables. The stack and the
// thread block (SEH frames at fs:[0]) are not part of the comparison
// (docs/game-heap.md section 5), so the frame layout is not reproduced.
//
// Virtual calls go through the object's vftable, as in the original: the
// method's address is read from memory and looked up among the registered
// ports (R.vcall). An unported method or callee throws Unported.
//
// The C runtime: the oracle runs wcslen, wcscpy, wcscat, wcsncpy and
// wcsncmp as msvcr71's own code (tools/game-oracle/gamevm.py REAL) and
// the rest as Python stand-ins; these are their equivalents.
(function (root) {
  'use strict';
  const node = typeof require === 'function' && typeof module !== 'undefined';
  const GM = node ? require('./game-mem.js') : root.CMGameMem;

  class Unported extends Error {}

  const u32 = v => v >>> 0;

  class Runtime {
    // m: GameMem with .rdata and the stack mapped; env: GameEnv on m.
    constructor(m, env, sp) {
      this.m = m;
      this.env = env;
      this.sp = u32(sp || (GM.STACK + GM.STACK_SIZE - 0x1000));
      this.ports = new Map();         // address -> port
      this.fn = 0;                    // the ported function that runs now
      this.entry = 0xffffffff;        // the esp it was entered at
      this.placed = true;             // was the last call made below that (or by a port that keeps no esp)?
    }
    register(table) {
      for (const [a, f] of Object.entries(table)) this.ports.set(Number(a), f);
      return this;
    }
    port(addr) {
      const f = this.ports.get(addr);
      if (!f) throw new Unported('0x' + addr.toString(16).padStart(8, '0') + ' not ported');
      return f;
    }
    // a direct call to the original at addr
    call(addr, ecx, ...args) {
      const f = this.port(addr), was = this.fn, e = this.entry;
      this.fn = addr; this.placed = this.sp < e; this.entry = this.sp;
      try { return f(this, ecx, ...args); } finally { this.fn = was; this.entry = e; }
    }
    // a virtual call: method at obj's vftable + slot
    vcall(obj, slot, ...args) {
      const a = this.m.u32(u32(this.m.u32(obj) + slot)), f = this.port(a), was = this.fn, e = this.entry;
      this.fn = a; this.placed = this.sp < e; this.entry = this.sp;
      try { return f(this, obj, ...args); } finally { this.fn = was; this.entry = e; }
    }
    // n bytes of stack (4-aligned); release by restoring R.sp. Filled with
    // 0xcd (as the original's frames hold whatever was there before), so a
    // port that reads a local before writing it does not see zeros
    alloca(n) {
      this.sp = u32((this.sp - n) & ~3);
      if (this.sp < GM.STACK + 0x1000) throw new RangeError('stack exhausted');
      this.m.fill(this.sp, u32(n + 3) & ~3, 0xcd);
      return this.sp;
    }

    // -- C runtime ---------------------------------------------------------------
    malloc(n) { return this.m.alloc(u32(n)); }
    free(p) { if (p) this.m.free(p); }
    realloc(p, n) { return this.m.realloc(u32(p), u32(n)); }
    // 009740c0: operator new (retries malloc while it fails and n != 0; the
    // stand-in never fails)
    newMem(n) { return this.malloc(n); }
    wcslen(a) {
      const m = this.m;
      let n = 0;
      while (m.u16(u32(a + 2 * n))) n++;
      return n;
    }
    wcscpy(d, s) {
      const m = this.m;
      for (let i = 0; ; i++) {
        const c = m.u16(u32(s + 2 * i));
        m.w16(u32(d + 2 * i), c);
        if (!c) break;
      }
      return d;
    }
    wcscat(d, s) { this.wcscpy(u32(d + 2 * this.wcslen(d)), s); return d; }
    wcsncpy(d, s, n) {
      const m = this.m;
      let i = 0;
      for (; i < n; i++) {
        const c = m.u16(u32(s + 2 * i));
        if (!c) break;
        m.w16(u32(d + 2 * i), c);
      }
      for (; i < n; i++) m.w16(u32(d + 2 * i), 0);
      return d;
    }
    wcsncmp(a, b, n) {
      const m = this.m;
      for (let i = 0; i < n; i++) {
        const x = m.u16(u32(a + 2 * i)), y = m.u16(u32(b + 2 * i));
        if (x !== y) return x < y ? -1 : 1;
        if (!x) return 0;
      }
      return 0;
    }
    strlen(a) {
      const m = this.m;
      let n = 0;
      while (m.u8(u32(a + n))) n++;
      return n;
    }
    // the "C" locale stand-ins (gamevm.py)
    tolower(c) { c = u32(c); return c >= 0x41 && c <= 0x5a ? c + 32 : c; }
    towlower(c) { c &= 0xffff; return c >= 0x41 && c <= 0x5a ? c + 32 : c; }
    // swprintf(buf, fmt, ...) for the %ls / %hs conversions the file code
    // uses (crtfmt.py: anything else is not modelled there either)
    swprintf(buf, fmt, ...args) {
      const m = this.m;
      const f = this.env.wstr(fmt);
      const out = [];
      let k = 0;
      for (let i = 0; i < f.length; i++) {
        const c = f[i];
        if (c !== '%') { out.push(c.charCodeAt(0)); continue; }
        const spec = f.slice(i + 1, i + 3);
        const a = args[k++];
        if (spec === 'ls') { for (let p = a, x; (x = m.u16(p)); p = u32(p + 2)) out.push(x); } else if (spec === 'hs') { for (let p = a, x; (x = m.u8(p)); p = u32(p + 1)) out.push(x); } else throw new Unported('swprintf: %' + spec);
        i += 2;
      }
      out.forEach((x, i) => m.w16(u32(buf + 2 * i), x));
      m.w16(u32(buf + 2 * out.length), 0);
      return out.length;
    }
    // stdio over the oracle's file stand-ins; paths and modes are C strings
    fopen(path, mode) { return this.env.fopen(this.env.cstr(path), this.env.cstr(mode)); }
    fclose(f) { return this.env.fclose(f); }
    fread(buf, size, count, f) { return this.env.fread(buf, size, count, f); }
    fwrite(buf, size, count, f) { return this.env.fwrite(buf, size, count, f); }
    fseek(f, off, whence) { return this.env.fseek(f, off, whence); }
    fgetwc(f) { return this.env.fgetwc(f); }
    fputwc(c, f) { return this.env.fputwc(c, f); }
    stat(path, buf) { return this.env.stat(this.env.cstr(path), buf); }
    // W1-D2: more of the oracle's stand-ins (gamevm.py)
    remove(path) { return u32(this.env.remove(this.env.cstr(path))); }
    rename(a, b) { return u32(this.env.rename(this.env.cstr(a), this.env.cstr(b))); }
    wrmdir(path) { return u32(this.env.rmdir(this.env.wstr(path))); }
    findfirst(spec, buf) { return u32(this.env.findfirst(this.env.cstr(spec), buf)); }
    findnext(h, buf) { return u32(this.env.findnext(h, buf)); }
    findclose(h) { return u32(this.env.findclose(h)); }
    localtime(p) { return this.env.localtime(p); }
    wcscmp(a, b) {
      const m = this.m;
      for (let i = 0; ; i++) {
        const x = m.u16(u32(a + 2 * i)), y = m.u16(u32(b + 2 * i));
        if (x !== y) return x < y ? -1 : 1;
        if (!x) return 0;
      }
    }
    // GetModuleFileNameA (wholematch_probe.py): the game's exe path
    getModuleFileName(buf, n) {
      const b = Array.from('C:\\CM0304\\cm0304.exe', c => c.charCodeAt(0)).concat([0]);
      b.slice(0, n).forEach((x, i) => this.m.w8(u32(buf + i), x));
      return b.length - 1;
    }
    mkdir(path) { return this.env.mkdir(this.env.cstr(path)); }
    globalMemoryStatus(p) { this.env.globalMemoryStatus(p); }
  }

  // A runtime for a state from game-state.js (with its stack): .rdata from
  // the user's exe (node) or given bytes.
  function fromState(st, opts = {}) {
    const GE = node ? require('./game-env.js') : root.CMGameEnv;
    const m = GM.GameMem.fromState(st, { withStack: true, slack: opts.slack });
    m.mapRdata(opts.exe);
    const env = GE.GameEnv.fromState(m, st, opts.base);
    return new Runtime(m, env, opts.sp);
  }

  const api = { Runtime, Unported, fromState };
  if (node && module.exports) module.exports = api;
  else root.CMGameRt = api;
})(this);
