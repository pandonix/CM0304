// P6-N1: new matches composed from real kick-off archives (.pkm).
//
// A kick-off archive is what MATCH::pack (008dabe0) writes: one linear
// DATA_STREAM in reference-by-id mode, with no references inside the stream
// (everything outside the match is named by a database index or embedded).
// Its parts, in order (MATCH::unpack 008e87c0, ported in src/core/unpack.js):
//
//   head   competition and three fixture references, engine version, the
//          weather bytes (+0x58..), the date, the fixture-derived MATCH
//          fields (+0x30 .. +0x44), the three officials, the stadium, the
//          match seeds (+0x427b0, +0x427b4), the RESULT with its FIXTURE
//          (competition, stadium, home and away club, first-leg bytes, date,
//          referee, attendance), MATCH +8 and the two colours +0x6c0/+0x6c4
//   home   MATCH_TEAM::pack of the home team (0095d060): club reference,
//          manager with tactics, physio, colours, names, team fields, the
//          relationships, every squad player
//   away   the same for the away team
//   tail   MATCH +0x1c, +0x20, +0xa0f50 (file version >= 0xd2)
//   log    the touchline change log, records until the end
//
// The original's pack and unpack are exact inverses on real archives: run in
// Unicorn, unpack then pack gives every archive back byte for byte
// (tools/match-oracle/compose_check.py roundtrip). So a new match can be
// written at the stream level: the head and home block from club A's
// archive, the away block from club B's, with the fields that tie them to
// their old matches set as the game's match build (008e97c0) and
// MATCH_TEAM::create_squad (00964720) would set them for A at home to B
// (see RULES below). compose_check.py then has the original unpack the new
// file and pack it again: a file it does not give back byte for byte is
// rejected.
//
// Everything this module reads or writes is derived from the saves: it
// works on bytes passed in and never writes into the repository.
(function (root) {
  'use strict';
  const req = typeof require === 'function' ? require : null;
  const U = req ? req('../core/unpack.js') : root.CMUnpack;
  const MemMod = req ? req('../core/mem.js') : { Mem: root.Mem };

  const PKM_HEADER = 12;
  const EMPTY_STRING = 0x00eedc64;

  // A scratch memory the unpack readers can write into: a heap and the
  // interned empty string node they reference-count.
  function scratch() {
    const m = new MemMod.Mem(0x01000000, 0x00400000);
    m.addSegment(0x00eed000, new Uint8Array(0x1000));
    m.w32(EMPTY_STRING, 0x00eed800);
    return m;
  }
  // Handles as unpack.js's default input gives them; texts are kept so a
  // person's names can be read back (text(handle)).
  const TEXTS = new Map();
  const REFS = new Map();
  const quietInput = () => {
    let h = 0x7e000000;
    return { ref: (list, index) => { h += 16; REFS.set(h, index); return h; },
      person: p => { h += 16; REFS.set(h, p.id); return h; }, club: () => (h += 16),
      string: t => { h += 16; TEXTS.set(h, t); return h; } };
  };
  const nameOf = (m, p) => [0x78c, 0x798, 0x7a4].map(o => TEXTS.get(m.u32(p + o + 4)) || '');

  // A reader over the body that records where each named field starts.
  class Walker {
    constructor(bytes) {
      this.s = new U.Stream(bytes, PKM_HEADER);
      this.at = {};
    }
    get pos() { return this.s.pos; }
    mark(name, fn) {
      const p = this.s.pos;
      const v = fn();
      this.at[name] = [p, this.s.pos];
      return v;
    }
  }

  // 0073bf10 / 00738930 club reference (as unpack.js clubRef reads it):
  // returns { mode, id, uid }.
  function skipClub(s) {
    const mode = s.u8();
    if (mode === 2) {
      const id = s.i32();
      if (id === -1) return { mode, id };
      const uid = s.i32();
      s.u8(); s.u8(); const b2 = s.u8();
      if (b2 === 0) s.i32();
      else if (b2 === 0x32) { const pid = s.i32(); if (pid !== -1) s.i32(); }
      else s.u16();
      return { mode, id, uid };
    }
    const id = s.i32();
    return { mode, id };
  }
  // 00741360 person reference (unpack.js personRef)
  function skipPersonRef(s) {
    const id = s.i32();
    let mode = s.u8();
    if (id === -1 || mode === 0) return id;
    if (mode & 4) { s.i32(); mode -= 4; }
    if (mode === 2 || mode === 8) { s.text(); s.text(); s.text(); return id; }
    throw new Error('person reference mode ' + mode);
  }

  // The head: positions of every field compose touches, and the values.
  function walkHead(w, m) {
    const s = w.s;
    const f = {};
    f.competition = w.mark('competition', () => s.i16());
    w.mark('fixtureRefs', () => [s.i16(), s.i16(), s.i16()]);
    f.version = w.mark('version', () => s.u16());
    f.weather = w.mark('weather', () => [s.u8(), s.u8(), s.u8(), s.u8()]);   // MATCH +0x58..+0x5b
    f.date = w.mark('date', () => [s.u8(), s.u16(), s.u16()]);               // +0x14 flag, +0x10 day, +0x12 year
    f.x30 = w.mark('x30', () => s.u8());
    f.x38 = w.mark('x38', () => s.i32());
    f.x3c = w.mark('x3c', () => s.u8());
    f.x34 = w.mark('x34', () => s.i32());
    f.x3d = w.mark('x3d', () => s.u8());
    f.x94 = w.mark('x94', () => s.u8());
    f.x3e = w.mark('x3e', () => s.u16());
    f.x40 = w.mark('x40', () => s.i32());
    f.x44 = w.mark('x44', () => s.i32());
    const input = quietInput();
    for (const name of ['linesman1', 'linesman2', 'referee']) {
      const p = U.personCtor(m, m.malloc(0x7b0), 0);
      w.mark(name, () => U.personRead(m, s, p, input));
      f[name] = { id: m.i32(p + 0xc), uid: m.i32(p + 8), names: nameOf(m, p) };
    }
    const st = m.malloc(0x38);
    w.mark('stadium', () => U.stadiumRead(m, s, st, input));
    f.stadium = { index: null, length: m.i32(st + 8), width: m.i32(st + 0xc), crowd: m.i32(st + 0x24) };
    f.stadiumIndex = (() => { const d = s.d, p = w.at.stadium[0]; return (d[p] | (d[p + 1] << 8)) << 16 >> 16; })();
    f.seeds = w.mark('seeds', () => [s.i32(), s.i32()]);
    w.mark('resultHead', () => { s.i32(); for (let k = 0; k < 12; k++) s.u8(); });
    f.fixtureCompetition = w.mark('fxCompetition', () => s.i16());
    f.fixtureStadium = w.mark('fxStadium', () => s.i16());
    w.mark('fx0c', () => s.u8());
    f.homeClub = w.mark('fxHomeClub', () => skipClub(s));
    f.fx14 = w.mark('fx14', () => (s.u8() << 24 >> 24));
    f.fx15 = w.mark('fx15', () => (s.u8() << 24 >> 24));
    f.awayClub = w.mark('fxAwayClub', () => skipClub(s));
    f.fx1c = w.mark('fx1c', () => (s.u8() << 24 >> 24));
    f.fx1d = w.mark('fx1d', () => (s.u8() << 24 >> 24));
    f.fixtureDate = w.mark('fxDate', () => [s.u8(), s.u16(), s.u16()]);
    w.mark('fxRest1', () => { s.u16(); s.u16(); s.u16(); skipPersonRef(s); s.i16(); s.i16(); s.i16();
      s.u8(); s.u8(); s.u8(); s.u16(); });
    f.fx4e = w.mark('fx4e', () => [s.u8(), s.u8(), s.u8(), s.u8()]);
    w.mark('fx60', () => s.u16());
    f.attendance = w.mark('fxCrowd', () => [s.i32(), s.i32(), s.i32()]);
    f.incidentsOnly = w.mark('x08', () => s.u8());
    w.mark('colours', () => [s.u16(), s.u16()]);
    return f;
  }

  // One MATCH_TEAM block (00964e10's order); offsets are body positions.
  function walkTeam(w, m) {
    const s = w.s;
    const start = s.pos;
    const at = {};
    const mk = (name, fn) => { const p = s.pos; const v = fn(); at[name] = [p, s.pos]; return v; };
    const input = quietInput();
    const t = U.teamCtor(m, m.malloc(0x63c));
    const club = mk('club', () => skipClub(s));
    const zeroed = n => { const a = m.malloc(n); m.fill(a, n, 0); return a; };
    const g = U.managerCtor(m, zeroed(0xd70), input);
    const mgrAt = s.pos;
    mk('manager', () => U.managerRead(m, s, g, input));
    // where MATCH_MANAGER +0x878 sits: 009667d0 reads the tactics and the
    // roles, then +0x878, +0xd2c, +0x808, +0x884 (i32 each)
    {
      const s2 = new U.Stream(s.d, mgrAt);
      const g2 = U.managerCtor(m, zeroed(0xd70), input);
      U.tacticsRead(m, s2, g2 + 0x8f0, input);
      U.rolesRead(m, s2, g2 + 0xcb8);
      at.mgr878 = [s2.pos, s2.pos + 4];
      // P6-I1: the TACTICS team instruction word (+0x3ba of the TACTICS at
      // manager +0x8f0): 008c0790 reads three strings, +0x2a (i32), +0x2e
      // (u8), the eleven PLAYER_TACTICS (008bc2d0: 74 bytes each), then it
      const s3 = new U.Stream(s.d, mgrAt);
      s3.text(); s3.text(); s3.text();
      const w = s3.pos + 5 + 11 * 74;
      at.team32 = [w, w + 4];
    }
    const form = mk('x04', () => s.u8() << 24 >> 24);
    const x08 = mk('x08', () => s.i32());
    const x630 = mk('x630', () => s.u8());
    const physio = U.personCtor(m, zeroed(0x7b0), 0);
    mk('physio', () => U.personRead(m, s, physio, input));
    mk('colours', () => { for (let k = 0; k < 6; k++) s.u16(); });
    const names = mk('names', () => [s.text(), s.text()]);
    const reputation = mk('x24', () => s.i16());
    const ownGround = mk('x26', () => s.u8());
    const x634 = mk('x634', () => s.i32());
    const x418 = mk('x418', () => s.u8());
    const relationBase = mk('x2c', () => s.u8() << 24 >> 24);
    const squad = mk('x564', () => s.u8() << 24 >> 24);
    const x41c = mk('x41c', () => [s.i32(), s.i32(), s.i32(), s.i32()]);
    const nrel = mk('x2d', () => s.u8() << 24 >> 24);
    mk('relations', () => { for (let i = 0; i < nrel; i++) U.relationshipRead(m, s, t + 0x30 + 0x14 * i); });
    const players = [];
    for (let i = 0; i < squad; i++) {
      const p = U.playerCtor(m, zeroed(0xcc0));
      const p0 = s.pos;
      U.playerRead(m, s, p, input);
      players.push({ at: [p0, s.pos], id: m.i32(p + 0xc), uid: m.i32(p + 8), shirt: m.i32(p + 0x82c),
        names: nameOf(m, p) });
    }
    const x43f = mk('x43f', () => s.u8());
    const teamId = mk('x440', () => s.i32());
    const x638 = mk('x638', () => s.i32());
    const x42c = mk('x42c', () => [s.i32(), s.i32(), s.i32()]);     // +0x42c, +0x430, +0x438
    const x434 = mk('x434', () => [s.u8(), s.u8(), s.u8(), s.u8()]);  // +0x434, +0x43d, +0x43c, +0x43e
    return {
      at: [start, s.pos], fields: at, club, form, x08, names, reputation, ownGround, relationBase, squad,
      teamId, raw: { x630, x634, x418, x41c, x43f, x638, x42c, x434 }, players,
      teamWord: (s.d[at.team32[0]] | (s.d[at.team32[0] + 1] << 8) | (s.d[at.team32[0] + 2] << 16) | (s.d[at.team32[0] + 3] << 24)) >>> 0, manager: { id: m.i32(g + 0xc), person: REFS.has(m.u32(g + 0x788)) ? REFS.get(m.u32(g + 0x788)) : -1,
        uid: m.i32(g + 8), x874: m.i8(g + 0x874), x878: m.u32(g + 0x878), xd2c: m.i32(g + 0xd2c), x808: m.u32(g + 0x808),
        x884: m.i32(g + 0x884), names: nameOf(m, g) },
      physio: { id: m.i32(physio + 0xc), uid: m.i32(physio + 8) },
      // create_squad copies the club's relations: bytes 0..3 to +0x34..+0x37
      // of each 0x14 record at +0x30, the target club's uid to +0x38
      relations: Array.from({ length: nrel }, (_, i) => {
        const r = t + 0x30 + 0x14 * i;
        return { type: m.u8(r + 4), b1: m.u8(r + 5), value: m.i8(r + 6), b3: m.u8(r + 7), target: m.i32(r + 8) };
      }),
    };
  }

  // The parts of an archive with the byte positions compose needs.
  function scan(bytes) {
    if (bytes[0] !== 0) throw new Error('compressed archive');
    const m = scratch();
    TEXTS.clear(); REFS.clear();
    const w = new Walker(bytes);
    const head = walkHead(w, m);
    const headEnd = w.pos;
    const home = walkTeam(w, m);
    const away = walkTeam(w, m);
    const tailStart = w.pos;
    const s = w.s;
    const tail = { x1c: s.i32(), x20: s.i32(), homeEdge: head.version >= 0xd2 ? s.i32() : null };
    const logStart = s.pos;
    let changes = 0;
    // the change log: records (kind u8, i32, u8, payload) until the end
    const PAY = { 2: true,
      3: s2 => { s2.i32(); s2.i32(); s2.i32(); }, 4: s2 => { s2.u8(); s2.u8(); },
      5: s2 => { const r = m.malloc(0x74); U.rolesCtor(m, r); U.rolesRead(m, s2, r); }, 6: s2 => { s2.u8(); } };
    while (s.pos < bytes.length) {
      const kind = s.u8(); s.i32(); s.u8();
      if (!PAY[kind]) throw new Error('change kind ' + kind);
      if (kind === 2) { s.u8(); const e = m.malloc(0x52); U.playerTacticsCtor(m, e); U.playerTacticsRead(m, s, e); }
      else PAY[kind](s);
      changes++;
    }
    return { fileVersion: bytes[9] | (bytes[10] << 8), header: bytes.slice(0, PKM_HEADER), head, headAt: w.at,
      headEnd, home, away, tailStart, tail, logStart, changes, length: bytes.length };
  }

  // ---- composition -----------------------------------------------------------
  //
  // A new match is club A at home to club B. Sources: V, A's archive where A
  // was at home (it gives the head: competition, fixture, stadium, officials,
  // weather, date, home edge, and A's team block), and W, B's archive in the
  // same competition (B's team block, B at home or away there). The fields
  // that tie a block to its old match are set as the game's match build
  // (008e97c0) and MATCH_TEAM::create_squad (00964720) set them for A v B:
  //
  //   seeds          MATCH +0x427b0/+0x427b4 (008e97c0 copies them from its
  //                  argument): new.
  //   FIXTURE +0x18  away club: the club reference bytes of B's own team block
  //                  (the fixture's home club is checked to be packed exactly
  //                  as A's block packs its club).
  //   FIXTURE +0x1c/+0x1d  B's own pair from W's fixture (its side): the
  //                  first-leg byte (single-leg ties only: -1) and the byte
  //                  008e97c0 copies to the team's +8 (B's block already holds
  //                  it, checked).
  //   team +4        0: 008e97c0 sets it from FIXTURE +0x14 / +0x1c only when
  //                  >= 0 (single-leg ties only, checked).
  //   B +0x26        own ground (create_squad: the team MATCH_STADIUM::setup
  //                  returns is this team): 0, or 1 when B's own ground is
  //                  V's stadium and A's is not. setup returns one team, the
  //                  home team when both share the ground: the saves' Milan,
  //                  Rome and Barcelona derbies all have the away side's 0.
  //   +0x2c, MATCH +0x94, +0x3d (008e97c0 at 008e9c90..008e9d8f):
  //     - V's +0x3d = 1 (competition kind not 3 and FIXTURE +0x4f = 1): both
  //       +0x2c = 0, +0x94 = 0 (V already has these; kept).
  //     - derby (both clubs' 00755a00 equal and 0074ecc0(home, away) != 0):
  //       +0x94 = 1, +0x3d = 0, both +0x2c = 100.
  //     - otherwise +0x94 = 0, +0x3d = 0 and each team's +0x2c =
  //       0074ecc0(own club, opponent) = 00752d10: the value byte of the
  //       club's first relation of type 5 or 6 whose target is the opponent,
  //       0 if none. create_squad copies the club's relations into the team
  //       (+0x30 records, target uid at +0x38, the opponent's uid is its
  //       +0x440), so this is read from the blocks. 007558c0 can then raise
  //       a value to 50 when both clubs' division is the match competition
  //       (a league match); the league table it reads is not in the
  //       archives, so plan() refuses non-derby league pairs.
  //   change log     empty: no touchline change has been made.
  // Everything else is the source archives' (see the plan section P6 for the
  // list of what is then "as of each team's own last match").

  // 00752d10 over a team block's copy of its club's relations
  function rivalry(team, opp) {
    for (const r of team.relations) if ((r.type === 5 || r.type === 6) && r.target === opp.teamId) return r.value;
    return 0;
  }

  // The field values for A (home block of V) v B (block `bSide` of W).
  // ctx: { derbyPair: bool (the save has an archive of these two clubs with
  // MATCH +0x94 = 1: the same 00755a00), bOwnGroundHere: bool,
  // league: bool (the competition is a division: the 50 raise may apply) }.
  function plan(V, W, bSide, ctx) {
    const A = V.home, B = W[bSide];
    const fail = msg => { throw new Error('compose: ' + msg); };
    if (V.changes) fail('the home archive carries touchline changes');
    if (V.head.competition !== W.head.competition) fail('the two archives are of different competitions');
    if (V.head.fx14 !== -1) fail('two-legged tie (home archive)');
    const bFx = bSide === 'home' ? [W.head.fx14, W.head.fx15] : [W.head.fx1c, W.head.fx1d];
    if (bFx[0] !== -1) fail('two-legged tie (away archive)');
    if (B.x08 !== bFx[1]) fail(`B's +8 ${B.x08} is not its fixture byte ${bFx[1]}`);
    if (A.form !== 0 || B.form !== 0) fail('team +4 not 0');
    if (A.club.id === B.club.id) fail('same club');
    const p = { seeds: null, fx1c: bFx[0], fx1d: bFx[1], bOwnGround: ctx.bOwnGroundHere ? 1 : 0 };
    const rAB = rivalry(A, B), rBA = rivalry(B, A);
    if (V.head.x3d === 1) {
      Object.assign(p, { branch: 'no-relations', x94: 0, x3d: 1, x2c: [0, 0] });
    } else if (ctx.derbyPair && rAB !== 0) {
      Object.assign(p, { branch: 'derby', x94: 1, x3d: 0, x2c: [100, 100] });
    } else {
      if (ctx.league) fail('a league pair that is not a derby: 007558c0 (league table) cannot be decided');
      Object.assign(p, { branch: 'rivalry', x94: 0, x3d: 0, x2c: [rAB, rBA] });
    }
    p.rivalry = [rAB, rBA];
    return p;
  }

  function u8put(out, p, v) { out[p] = v & 0xff; }
  function i32put(out, p, v) { out[p] = v & 0xff; out[p + 1] = (v >>> 8) & 0xff; out[p + 2] = (v >>> 16) & 0xff; out[p + 3] = (v >>> 24) & 0xff; }
  const same = (x, a, y, b) => a[1] - a[0] === b[1] - b[0] && x.subarray(a[0], a[1]).every((v, i) => v === y[b[0] + i]);

  // The new archive: V's header and head (B's club as the fixture's away
  // club), A's block, B's block, V's tail, no change log; then the patches.
  //
  // human ('home' | 'away' | null): the side a human manages. In the saves'
  // archives a human side differs from an AI side in the MATCH_MANAGER fields
  // 009667d0 reads after the roles: +0x878 bit 0 set (1 in most human
  // archives; 2 and 6 also occur, with bit 0 clear, when the assistant
  // manages) and +0xd2c (the AI manager's tactic number) 0 (every human
  // archive of Roma20241012 and chelsea-20221231; AI sides there have
  // +0x878 = 0 and +0xd2c > 0, a few 0). So a human side gets +0x878 = 1 and
  // +0xd2c = 0; everything else the original does for a human follows from
  // +0x878 (docs/match-commands.md). Its tactics stay those its AI manager
  // chose for its last match until the human changes them.
  //
  // P6-I1, opts.teamWord ({ home, away }: a u32 or absent): the team
  // instructions a human chose before kick-off. In the original the human's
  // own TACTICS is the one the match build gives his MATCH_MANAGER (+0x8f0)
  // and MATCH::pack writes into the archive (docs/match-commands.md §4), so
  // a pre-match change is the TACTICS +0x3ba word of that side's block. Only
  // a human side may carry one; the word must keep one bit in each run the
  // reader normalises (unpack.js FIX_TEAM32), which compose checks.
  function compose(vBytes, wBytes, bSide, ctx, seeds, human = null, opts = null) {
    const V = scan(vBytes), W = scan(wBytes);
    if (V.fileVersion !== W.fileVersion) throw new Error(`file versions differ: ${V.fileVersion} / ${W.fileVersion}`);
    if (V.head.version !== W.head.version) throw new Error('engine versions differ');
    if (!same(vBytes, V.headAt.fxHomeClub, vBytes, V.home.fields.club)) throw new Error('fixture home club is not packed as the home block\'s club');
    const p = plan(V, W, bSide, ctx);
    if (!seeds || seeds.length !== 2) throw new Error('two seeds needed');
    p.seeds = seeds;
    const A = V.home, B = W[bSide];
    const [ac0, ac1] = V.headAt.fxAwayClub;
    const [bc0, bc1] = B.fields.club;
    const parts = [vBytes.subarray(0, ac0), wBytes.subarray(bc0, bc1), vBytes.subarray(ac1, V.headEnd),
      vBytes.subarray(A.at[0], A.at[1]), wBytes.subarray(B.at[0], B.at[1]), vBytes.subarray(V.tailStart, V.logStart)];
    const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
    const starts = [];
    let o = 0;
    for (const x of parts) { starts.push(o); out.set(x, o); o += x.length; }
    const shift = (bc1 - bc0) - (ac1 - ac0);
    const headPos = name => V.headAt[name][0] + (V.headAt[name][0] >= ac1 ? shift : 0);
    const homePos = name => starts[3] + A.fields[name][0] - A.at[0];
    const awayPos = name => starts[4] + B.fields[name][0] - B.at[0];
    i32put(out, headPos('seeds'), seeds[0]);
    i32put(out, headPos('seeds') + 4, seeds[1]);
    u8put(out, headPos('fx1c'), p.fx1c);
    u8put(out, headPos('fx1d'), p.fx1d);
    u8put(out, headPos('x94'), p.x94);
    u8put(out, headPos('x3d'), p.x3d);
    u8put(out, homePos('x2c'), p.x2c[0]);
    u8put(out, awayPos('x2c'), p.x2c[1]);
    u8put(out, awayPos('x26'), p.bOwnGround);
    if (human !== null && human !== 'home' && human !== 'away') throw new Error('human: home, away or null');
    p.human = human;
    if (human) {
      const at = human === 'home' ? homePos('mgr878') : awayPos('mgr878');
      const t = human === 'home' ? A : B;
      if (t.manager.x878 !== 0) throw new Error(`the ${human} manager's +0x878 is ${t.manager.x878}, not an AI side's 0`);
      i32put(out, at, 1);
      i32put(out, at + 4, 0);
    }
    const tw = (opts && opts.teamWord) || {};
    p.teamWord = {};
    for (const side of ['home', 'away']) {
      if (tw[side] == null) continue;
      if (side !== human) throw new Error(`pre-match team instructions for the ${side} side, which no human manages`);
      const v = tw[side] >>> 0;
      if (!teamWordValid(v)) throw new Error(`pre-match team word ${v.toString(16)} does not keep one bit per run`);
      i32put(out, side === 'home' ? homePos('team32') : awayPos('team32'), v);
      p.teamWord[side] = v;
    }
    // the result: rescan and check every patched value reads back
    const N = scan(out);
    const want = [[N.head.seeds.join(), seeds.join()], [N.head.fx1c, p.fx1c], [N.head.fx1d, p.fx1d], [N.head.x94, p.x94],
      [N.head.x3d, p.x3d], [N.home.relationBase, p.x2c[0] << 24 >> 24], [N.away.relationBase, p.x2c[1] << 24 >> 24],
      [N.away.ownGround, p.bOwnGround], [N.home.club.id, A.club.id], [N.away.club.id, B.club.id],
      [N.head.awayClub.id, B.club.id], [N.changes, 0], [N.home.players.length, A.players.length],
      [N.away.players.length, B.players.length],
      [N.home.manager.x878, human === 'home' ? 1 : A.manager.x878], [N.away.manager.x878, human === 'away' ? 1 : B.manager.x878],
      [N.home.manager.xd2c, human === 'home' ? 0 : A.manager.xd2c], [N.away.manager.xd2c, human === 'away' ? 0 : B.manager.xd2c]];
    for (const side of Object.keys(p.teamWord)) want.push([N[side].teamWord, p.teamWord[side]]);
    for (const [got, exp] of want) if (got !== exp) throw new Error(`compose check: ${got} != ${exp}`);
    return { bytes: out, plan: p, V, W, N };
  }

  // The runs of the TACTICS 32-bit word that TACTICS::read keeps to one bit
  // (unpack.js FIX_TEAM32, 008c0400): a word for the archive must have
  // exactly one bit in each, and no bit outside them.
  const TEAM_RUNS = [[0x1, 0x8], [0x200, 0x800], [0x1000, 0x4000], [0x8000, 0x10000], [0x20000, 0x40000],
    [0x80000, 0x100000], [0x200000, 0x2000000], [0x10, 0x100], [0x4000000, 0x8000000]];
  function teamWordValid(v) {
    let all = 0;
    for (const [a, b] of TEAM_RUNS) {
      let mask = 0;
      for (let x = a; x <= b; x *= 2) mask |= x;
      all |= mask;
      const bits = v & mask;
      if (!bits || (bits & (bits - 1))) return false;
    }
    return (v & ~all) === 0;
  }

  // Person uids (MATCH_PERSON +8, drawn per person when a match is built)
  // that appear on both sides: the engine tells people apart by them.
  function uidClashes(sc) {
    const side = t => [t.manager.uid, t.physio.uid, ...t.players.map(p => p.uid)];
    const a = new Set(side(sc.home));
    return side(sc.away).filter(u => a.has(u));
  }

  const api = { scan, compose, plan, rivalry, uidClashes, teamWordValid, PKM_HEADER };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMCompose = api;
})(this);
