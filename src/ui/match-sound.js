// P10-SND: the match screen's sounds, after the original (cm0304.exe 4.1.5).
// Addresses only; the rules in our words. Write-up: docs/match-sound.md.
//
//   * The sound table (0095bba0; the game's file, read by src/build.py), one
//     line per sound: id, "file" (no extension), loop flag, type, chance,
//     pre-load flag. Lines that are empty or start with '#' are skipped; a
//     line with an empty id ends the file. A line whose id differs from the
//     line before starts a new entry; the others add a choice to it.
//   * MATCH_SOUNDS::play (0095b250) with (id, home, volume, team id, player
//     id): the first entry of that id; a choice drawn by weight (chance)
//     from the game's global RANDOM (not the match's: the match is not
//     disturbed); with a team id >= 0 the file is the team chant prefix
//     (the exe's string at 00c44d98) and the id, else with a player id >= 0
//     the player chant prefix (00c44d8c) and the id. By the choice's type:
//       0, 5  background loop on channel 1 or 2 (1 when home and type 0, or
//             not home and type 5), skipped while the channel plays; volume
//             the crowd's - 10.
//       1, 4  the crowd (1: the event's side's crowd, 4: the other side's);
//             a pre-loaded sound (not for chants) plays on its own buffer,
//             skipped while it plays; else the first free channel of 3..10,
//             skipped when a channel plays the same entry or none is free.
//       2, 3  the pitch (volume 60) and the referee (80) the same way, except
//             that a channel's entry is noted one slot up (the original's
//             +0x34 store against the +0x30 check), and only a pre-loaded
//             pitch sound takes the caller's volume.
//     Returns 1 when it played or skipped, 0 for an unknown id or a file
//     that does not play (none named, missing, sound off).
//   * Levels (0095c350, from 00599540 / 00597f80): home pan 00597040, home
//     volume 005970c0, away pan 00597080, away volume 005971b0 (MATCH_STADIUM
//     crowd numbers), pitch 60, referee 80; setting them stops every sound.
//   * DirectSound: volume v (0..100) is (v - 100) x 50 hundredths of a dB,
//     -5000 and below silent (00994130); pan p (-100..100) x 100 (009941f0).
//     The buffers have no focus flags (009942a0: 0xc2), so they are silent
//     while the game's window is not in front.
//   * 00994060 (the controller's +8 check): is any sound that does not loop
//     playing.
// The triggers (where the screen calls play) are in frame-driver.js:
// screenSound below holds the controller's part of them.
//
// No name of the original's is written here: the ids the controller names
// itself (ROLES) and the chant prefixes are the exe's strings at the
// addresses below, which the build reads from the exe and gives the page
// (data.sounds.roles, data.sounds.chant). The defaults are our own labels
// (the tests' made-up tables).
(function (root) {
  'use strict';

  const i32 = v => v | 0;
  const tdiv = (a, b) => i32(a / b);           // C division of two i32 (b > 0)

  // ------------------------------------------------------ levels ---
  // s: { crowd (+0x24), home (+0x28), away (+0x2c), capacity (+0x30) } or
  // null (no match: pans 0, volumes 50).
  function homePan(s) {                                     // 00597040
    if (!s) return 0;
    const c = Math.max(i32(s.crowd), 1);
    return tdiv(Math.imul(i32(tdiv(Math.imul(s.home, 100), c) - 100), 50), 100);
  }
  function awayPan(s) {                                     // 00597080
    if (!s) return 0;
    const c = Math.max(i32(s.capacity), 1);
    return tdiv(Math.imul(i32(100 - tdiv(Math.imul(s.away, 100), c)), 50), 100);
  }
  const clampTo = (v, top) => (v < 0 ? 0 : v >= top ? top : v);
  function crowdVolume(n) {                                 // 005970c0 / 005971b0
    n = i32(n);
    let v = tdiv(Math.min(n, 900), 30) + 40;
    v += tdiv(clampTo(i32(n - 900), 5000), 500);
    v += tdiv(clampTo(i32(n - 5900), 20000), 2000);
    v += tdiv(clampTo(i32(n - 25900), 50000), 5000);
    return v < 50 ? 50 : v > 100 ? 100 : v;
  }
  const homeVolume = s => (s ? crowdVolume(s.home) : 50);
  const awayVolume = s => (s ? crowdVolume(s.away) : 50);
  // 0095c350's six: [home pan, home volume, away pan, away volume, pitch, referee]
  const levels = s => [homePan(s), homeVolume(s), awayPan(s), awayVolume(s), 60, 80];
  function dsVolume(v) {                                    // 00994130
    v = i32(v);
    v = v < 0 ? 0 : v > 100 ? 100 : v;
    const x = Math.imul(v - 100, 50);
    return x > -5000 ? x : -10000;
  }
  function dsPan(p) {                                       // 009941f0
    p = i32(p);
    return (p < -100 ? -100 : p > 100 ? 100 : p) * 100;
  }
  // DirectSound's hundredths of a dB as gains: [left, right, master]
  function gains(vol, pan) {
    const g = vol <= -10000 ? 0 : Math.pow(10, vol / 2000);
    return [pan > 0 ? Math.pow(10, -pan / 2000) : 1, pan < 0 ? Math.pow(10, pan / 2000) : 1, g];
  }

  // --------------------------------------------------- the table ---
  // 0097a0f0 on a field: blanks, an optional minus and digits read as a
  // number (anything else: 0 here; the table has only numbers).
  function num(s) {
    const m = /^\s*(-?\d+)/.exec(s);
    return m ? parseInt(m[1], 10) : 0;
  }
  function parseConfig(text) {
    const entries = [];
    let prev = null;
    for (const raw of String(text).split('\n')) {
      const line = raw.replace(/\r$/, '');
      if (!line.length || line[0] === '#') continue;
      const comma = line.indexOf(',');
      const id = comma < 0 ? line : line.slice(0, comma);
      if (!id.length) break;
      const fields = (comma < 0 ? '' : line.slice(comma + 1)).split(',');
      // the file: what lies between the field's first two quotes
      const q = fields[0] || '';
      const a = q.indexOf('"'), b = a < 0 ? -1 : q.indexOf('"', a + 1);
      const file = a < 0 ? '' : (b < 0 ? q.slice(a + 1) : q.slice(a + 1, b));
      const choice = { file, loop: num(fields[1] || '') !== 0, type: num(fields[2] || '') << 24 >> 24, chance: num(fields[3] || '') << 16 >> 16,
        pre: num(fields[4] || '') !== 0 };
      if (id !== prev) entries.push({ id, choices: [] });
      prev = id;
      entries[entries.length - 1].choices.push(choice);
    }
    return entries;
  }

  // ------------------------------------------------ MATCH_SOUNDS ---
  // backend: { playing(key), start(key, file, { loop, volume, pan }) ->
  //   bool, stopAll(), anyOnce() } with keys 'ch1'..'ch10' and 'pre:i:k'.
  // rng(n): a number in 0..n-1. cacheMode: the 'Sound Cache Mode' setting
  // (00993e70; 1 when not stored: only the flagged sounds are pre-loaded).
  // the ids the controller names: the string each call site pushes
  //   kick         00be8f88 (0059ceb0, at 0059d2fd)
  //   chantPlayer  00be8f74 (0059ceb0, at 0059d3f4)
  //   chantTeam    00be8f60 (0059ceb0, at 0059d496)
  //   bgHome       00be8bac (00596c40, at 00596c5d)
  //   bgAway       00be8b94 (00596c40, at 00596c93)
  const ROLES = { kick: 'kick', chantPlayer: 'chant-player', chantTeam: 'chant-team', bgHome: 'background-home', bgAway: 'background-away' };
  // the chant files' prefixes (0095b250 at 0095b5b8 and 0095b4f5)
  const CHANT = { player: 'player-chant-', team: 'team-chant-' };

  function createMixer(entries, backend, opts) {
    opts = opts || {};
    const prefix = Object.assign({}, CHANT, opts.chant || {});
    const rng = opts.rng || (n => Math.floor(Math.random() * Math.max(0, n)));
    const cacheMode = opts.cacheMode == null ? 1 : opts.cacheMode;
    const L = [0, 0, 0, 0, 60, 80];
    const slot = new Array(12).fill(-1);
    const st = { last: -1, unknown: [], calls: 0 };
    const preOf = c => cacheMode !== 0 && (c.pre || cacheMode === 2);
    function startOn(key, c, file, vol, pan) {
      return !!backend.start(key, file, { loop: c.loop, volume: dsVolume(vol), pan: dsPan(pan) });
    }
    // the first free channel of 3..10 (index k = channel - 1), or a skip
    function freeChannel(i) {
      let free = 0;
      for (let k = 2; k < 10; k++) {
        if (backend.playing('ch' + (k + 1))) { if (slot[k] === i) return -1; } else if (!free) free = k;
      }
      return free ? free : -1;
    }
    function play(name, home, vol, team, player) {
      st.calls++;
      const i = entries.findIndex(e => e.id === name);
      if (i < 0) { st.unknown.push(name); return 0; }
      const cs = entries[i].choices;
      let sum = 0;
      for (const c of cs) sum += c.chance;
      let k = rng(sum);
      for (let j = 0, u = 0, found = false; j < cs.length && !found; j++) {
        for (let w = 0; w < cs[j].chance; w++, u++) if (u === k) { found = true; k = j; break; }
      }
      const c = cs[k];
      if (!c) return 1;
      vol = vol == null ? -1 : vol;
      team = team == null ? -1 : team;
      player = player == null ? -1 : player;
      const chant = team >= 0 || player >= 0;
      const file = team >= 0 ? prefix.team + team : player >= 0 ? prefix.player + player : c.file;
      const preKey = 'pre:' + i + ':' + k;
      const done = () => { st.last = i; return 1; };
      switch (c.type) {
        case 0: case 5: {
          const ch = (home ? c.type === 0 : c.type === 5) ? 1 : 2;
          if (backend.playing('ch' + ch)) return done();
          return startOn('ch' + ch, c, file, L[ch === 1 ? 1 : 3] - 10, L[ch === 1 ? 0 : 2]) ? done() : 0;
        }
        case 1: case 4: {
          const own = home ? c.type === 1 : c.type === 4;
          const vol2 = L[own ? 1 : 3], pan = L[own ? 0 : 2];
          if (!chant && preOf(c)) {
            if (backend.playing(preKey)) return done();
            return startOn(preKey, c, file, vol2, pan) ? done() : 0;
          }
          const free = freeChannel(i);
          if (free < 0) return 1;
          if (!startOn('ch' + (free + 1), c, file, vol2, pan)) return 0;
          slot[free] = i;
          return done();
        }
        case 2: case 3: {
          const level = c.type === 2 ? L[4] : L[5];
          if (preOf(c)) {
            if (backend.playing(preKey)) return done();
            return startOn(preKey, c, file, c.type === 2 && vol !== -1 ? vol : level, 0) ? done() : 0;
          }
          const free = freeChannel(i);
          if (free < 0) return 1;
          if (!startOn('ch' + (free + 1), c, file, level, 0)) return 0;
          slot[free + 1] = i;
          return done();
        }
        default: return 1;
      }
    }
    return {
      play,
      busy: () => !!backend.anyOnce(),                       // 00994060
      stopAll() { backend.stopAll(); },                      // 00993ba0(0)
      setLevels(six) { for (let j = 0; j < 6; j++) L[j] = six[j]; backend.stopAll(); st.last = -1; },   // 0095c350
      get levels() { return L.slice(); },
      state: st, entries,
    };
  }

  // ------------------------------------- the controller's part ---
  // mixer: createMixer's; eventSounds(id) -> [name A, name B] (events.cfg,
  // the loader's two names; '' when none). The frame driver calls:
  //   pitch(c)  at the end of each 2D update outside an in-match replay
  //             (0059ceb0): c = { tick, state, row (the frame's sound row),
  //             records (the recording's events), records: true to run the
  //             new-records part };
  //   line(rec) a line taken in the commentary view at a speed below 3.0
  //             (0059a880);
  //   check()   the +8 check (0059ceb0's quiet loop, 00596160): true while
  //             a sound the controller started still plays;
  //   background() 00596c40; levels(s) 00599540 -> 0095c350;
  //   reset()   after a seek: no sound of the controller's pending.
  function screenSound(mixer, eventSounds, roles, log) {
    const R0 = Object.assign({}, ROLES, roles || {});
    const st = { flag8: false, recIdx: 0 };
    const names = id => (eventSounds && eventSounds(id)) || ['', ''];
    function call(set, name, home, vol, team, player) {
      if (log) log.push([name, home ? 1 : 0, vol == null ? -1 : vol, team == null ? -1 : team, player == null ? -1 : player]);
      const r = mixer.play(name, home, vol, team, player);
      if (set && !st.flag8) st.flag8 = !!r;
      return r;
    }
    // play with +8: assigned only while +8 is clear (both branches play)
    const play8 = (name, home, vol, team, player) => (st.flag8 ? call(false, name, home, vol, team, player) : call(true, name, home, vol, team, player));
    function pitch(c) {
      const row = c.row;
      // the kick: the ball struck in the tick before, in play
      if (row && row[0] && (c.state & 0x200)) play8(R0.kick, true, tdiv(i32(row[1]), 20) + 30, -1, -1);
      // the match's sound queue (MATCH +0x41dac): [code, player uid, side, team id] each
      const n = row ? row[2] | 0 : 0;
      for (let q = 0; q < n; q++) {
        let code = row[3 + q * 4];
        const uid = row[4 + q * 4], side = row[5 + q * 4], teamId = row[6 + q * 4];
        const home = side === 0;
        const [A, B] = names(code - 8000);
        let teamChant = code === 0x2127;
        if (code === 0x216c) {
          if (!play8(R0.chantPlayer, home, -1, -1, uid)) { code = 0x2127; teamChant = true; }
        }
        if (teamChant) play8(R0.chantTeam, home, -1, teamId, -1);
        else if (A) play8(A, home, -1, -1, -1);
        if (B) play8(B, home, -1, -1, -1);
      }
      // the new records (+0x2c12): made before the tick shown, the last
      // tick's or later, not replayed (+0x14), a match event's code
      if (c.records) {
        const R = c.records, t = c.tick;
        let count = 0;
        if (t >= 1) while (count < R.length && R[count][2] < t) count++;
        while (st.recIdx < count) {
          const r = R[st.recIdx++];
          if (r[9] !== 0 || r[2] < t - 1) continue;
          const code = r[0] + 8000;
          if (code < 8000 || code > 0x2217) break;
          if ((c.state & 0x100000) && code !== 0x2004) continue;
          const [A, B] = names(r[0]);
          if (A) play8(A, r[5] === 0, -1, -1, -1);
          if (B) play8(B, r[5] === 0, -1, -1, -1);
        }
      }
    }
    function line(rec) {
      const [A, B] = names(rec[0]);
      const home = rec[5] !== 1;
      if (A) call(false, A, home, -1, -1, -1);
      if (B) call(false, B, home, -1, -1, -1);
    }
    function check() {
      if (!st.flag8) return false;
      if (mixer.busy()) return true;
      st.flag8 = false;
      return false;
    }
    return {
      pitch, line, check,
      background() { call(false, R0.bgHome, true, -1, -1, -1); call(false, R0.bgAway, false, -1, -1, -1); },
      levels(s) { mixer.setLevels(levels(s)); },
      stopAll() { mixer.stopAll(); },
      reset() { st.flag8 = false; st.recIdx = 0; },
      skipRecords(n) { st.recIdx = n; },
      state: st, mixer,
    };
  }

  // ------------------------------------------------- WebAudio ---
  // files: { name: { url, frames, rate, delay } } (the build's sound data;
  // frames/rate the original's length, delay the encoder's lead-in in
  // samples when the decoder keeps it). The context is made on the first
  // gesture (autoplay rules) and decodes the files then; until a file is
  // decoded it does not play (as a missing file).
  function webBackend(files, opts) {
    opts = opts || {};
    const AC = root.AudioContext || root.webkitAudioContext;
    const st = { ctx: null, master: null, buffers: new Map(), pending: 0, failed: [], playing: new Map(), started: 0, ready: null };
    let volume = opts.volume == null ? 1 : opts.volume, muted = !!opts.muted, focused = true;
    const applyGain = () => { if (st.master) st.master.gain.value = muted || !focused ? 0 : volume; };
    function decodeAll() {
      const names = Object.keys(files || {});
      st.pending = names.length;
      const ctx = st.ctx;
      st.ready = Promise.all(names.map(n => {
        const f = files[n];
        return fetch(f.url).then(r => r.arrayBuffer()).then(b => new Promise((ok, no) => ctx.decodeAudioData(b, ok, no)))
          .then(buf => {
            const want = f.frames && f.rate ? f.frames / f.rate : buf.duration;
            // the encoder's lead-in, when the decoder did not drop it
            const extra = buf.duration - want;
            const lead = f.delay && extra * f.rate >= f.delay - 2 ? f.delay / f.rate : 0;
            st.buffers.set(n, { buf, offset: lead, duration: Math.min(want, buf.duration - lead) });
          })
          .catch(e => { st.failed.push(n + ': ' + (e && e.message || e)); })
          .then(() => { st.pending--; });
      })).then(() => { if (opts.onReady) opts.onReady(); });
    }
    function unlock() {
      if (!AC) return false;
      if (!st.ctx) {
        st.ctx = new AC();
        st.master = st.ctx.createGain();
        st.master.connect(st.ctx.destination);
        applyGain();
        decodeAll();
      }
      if (st.ctx.state === 'suspended') st.ctx.resume();
      return true;
    }
    function stop(key) {
      const e = st.playing.get(key);
      if (!e) return;
      st.playing.delete(key);
      try { e.src.stop(); } catch (x) { /* already stopped */ }
    }
    const live = e => e && (e.loop || st.ctx.currentTime < e.end);
    const backend = {
      playing(key) { const e = st.playing.get(key); if (e && !live(e)) st.playing.delete(key); return !!(e && live(e)); },
      start(key, file, o) {
        if (!st.ctx || st.ctx.state !== 'running') return false;
        const b = st.buffers.get(file);
        if (!b) return false;
        stop(key);
        const ctx = st.ctx, src = ctx.createBufferSource();
        src.buffer = b.buf;
        const [l, r, g] = gains(o.volume, o.pan);
        const up = ctx.createGain();
        up.channelCount = 2; up.channelCountMode = 'explicit'; up.channelInterpretation = 'speakers';
        up.gain.value = g;
        const split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2);
        const gl = ctx.createGain(), gr = ctx.createGain();
        gl.gain.value = l; gr.gain.value = r;
        src.connect(up); up.connect(split);
        split.connect(gl, 0); split.connect(gr, 1);
        gl.connect(merge, 0, 0); gr.connect(merge, 0, 1);
        merge.connect(st.master);
        const e = { src, loop: !!o.loop, end: Infinity, file };
        if (o.loop) {
          src.loop = true; src.loopStart = b.offset; src.loopEnd = b.offset + b.duration;
          src.start(0, b.offset);
        } else {
          src.start(0, b.offset, b.duration);
          e.end = ctx.currentTime + b.duration;
        }
        src.onended = () => { if (st.playing.get(key) === e) st.playing.delete(key); };
        st.playing.set(key, e);
        st.started++;
        return true;
      },
      stopAll() { for (const k of Array.from(st.playing.keys())) stop(k); },
      anyOnce() { for (const [k, e] of st.playing) if (!e.loop && live(e)) return true; else if (!live(e)) st.playing.delete(k); return false; },
    };
    return {
      backend, unlock, state: st,
      get unlocked() { return !!st.ctx && st.ctx.state === 'running'; },
      setVolume(v) { volume = Math.max(0, Math.min(1, +v || 0)); applyGain(); },
      setMuted(m) { muted = !!m; applyGain(); },
      setFocused(f) { focused = !!f; applyGain(); },
      get volume() { return volume; }, get muted() { return muted; },
    };
  }

  // The page's stored choice (localStorage 'cm0304.match.sound').
  const KEY = 'cm0304.match.sound';
  function loadSettings(storage) {
    const s = { muted: false, volume: 0.8 };
    try {
      const o = storage && JSON.parse(storage.getItem(KEY) || 'null');
      if (o && typeof o.muted === 'boolean') s.muted = o.muted;
      if (o && typeof o.volume === 'number' && o.volume >= 0 && o.volume <= 1) s.volume = o.volume;
    } catch (e) { /* defaults */ }
    return s;
  }
  function saveSettings(storage, s) {
    try { if (storage) storage.setItem(KEY, JSON.stringify({ muted: !!s.muted, volume: s.volume })); } catch (e) { /* not stored */ }
  }

  const api = { homePan, awayPan, crowdVolume, homeVolume, awayVolume, levels, dsVolume, dsPan, gains, parseConfig, createMixer, screenSound,
    ROLES, CHANT, webBackend, loadSettings, saveSettings, KEY };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.CMMatchSound = api;
})(typeof window !== 'undefined' ? window : this);
