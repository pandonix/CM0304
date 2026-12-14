// P9-R1: was a real match played rebuilt from its archive (a match session)?
//
// Why it matters: MATCH_TEAM +0x27 (is the away side) is set by the game's
// match build (MATCH_TEAM::create_squad 00964720, from 008e97c0) and not
// packed. A fixture the game plays at once (play_fixture 0061a7e0, the path
// after 006172a0 returns 1 or the fixture is not in the deferred list) runs
// that built match, so +0x27 is set at kick-off. A fixture deferred to a
// MATCH_SESSION is played rebuilt from the archive (calculate_incidents
// 005b0ac0 ends in rebuild_match + start(0, 1)), so +0x27 is 0 there, as in a
// plain replay. The replay's input step (start.js restoreIsAway,
// replay_pkm.set_is_away) has to know which.
//
// The archive itself says it. The match build sets MATCH_MANAGER +0x878
// (00972580) from the session server's slot 0x60 (MATCH_SERVER_GAME
// 00429b50), which returns 1 only when the team's manager is a human
// (0074f5b0 + the HUMAN_NON_PLAYER cast 00722090), the fixture is in the
// matchday's deferred list (00616bd0), the human's entry for it is the
// "manages it himself" kind (006176d0, byte +4 == 1), he is connected and
// not on holiday (00401a60: +0xa2 == 0 and +0xa0 != -2) and 00616890 agrees
// (the friendly-skip preference, below). MATCH::pack stores +0x878
// (009667d0 reads it back after the tactics and the roles), so bit 0 of
// either side's +0x878 in the archive = the fixture was deferred with a
// human managing a side = played in a session.
//
// The other values seen in the saves: 0 (an AI side, or a human who was on
// holiday / not connected without the holiday options), 2 and 6 (on
// holiday or not connected, by the options of HUMAN_NON_PLAYER +0xb4:
// bit 7 gives 4 at 009709a9, bit 6 gives 2 at 00970cf8, both in 0096f380;
// the slot's value is stored at 009725d8). A holiday or absent human is
// skipped by the matchday scheduler (0061c430 at 0061c5bc..0061c5d2) and the
// deferral (0061bff0), so those fixtures are played at once.
//
// The preference the plan first pointed at (00770460, the human's
// "play this team's matches yourself" byte for a club's second and third
// teams) cannot change 006172a0's answer: when it says no, 006168f0 still
// finds the human (same +0x20 / 00753030 / slot 0x140 tests) and 006172a0
// returns 0 all the same (docs/r1-human-preference.md).
//
// Not a function of the original: an input rule read from the archive.
(function (root) {
  'use strict';
  const req = typeof require === 'function' ? require : null;

  // MATCH +0x88 / +0x8c the teams, MATCH_TEAM +0x444 the MATCH_MANAGER.
  function managerFlags(m, match) {
    return [0x88, 0x8c].map(slot => {
      const team = m.u32(match + slot);
      if (team === 0) return 0;
      const g = m.u32(team + 0x444);
      return g === 0 ? 0 : m.u32(g + 0x878);
    });
  }

  // An unpacked MATCH (memory as the port's unpack leaves it).
  function playedInSession(m, match) {
    return managerFlags(m, match).some(v => (v & 1) !== 0);
  }

  // A kick-off archive's bytes (.pkm, uncompressed): the same test on the
  // MATCH_MANAGER blocks as compose.js scan reads them.
  function archivePlayedInSession(bytes) {
    const C = req ? req('./compose.js') : root.CMCompose;
    const sc = C.scan(bytes);
    return ((sc.home.manager.x878 | sc.away.manager.x878) & 1) !== 0;
  }

  // The rule the replay's input step applies in 'auto' mode.
  const restoreIsAwayAuto = bytes => !archivePlayedInSession(bytes);

  const api = { managerFlags, playedInSession, archivePlayedInSession, restoreIsAwayAuto };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CMSessionRule = api;

  // node src/io/session-rule.js --scan <save members dir>
  //   prints {"<archive id>": 0|1, ...} (1: played in a session) for every
  //   match_<id>.pkm there; replay_pkm.archive_session caches it.
  if (req && typeof module !== 'undefined' && req.main === module) {
    const fs = req('fs');
    const path = req('path');
    const args = process.argv.slice(2);
    if (args[0] !== '--scan' || !args[1]) {
      process.stderr.write('usage: node src/io/session-rule.js --scan <members dir>\n');
      process.exit(2);
    }
    const out = {};
    for (const f of fs.readdirSync(args[1]).sort()) {
      const mm = /^match_(\d+)\.pkm$/.exec(f);
      if (!mm) continue;
      out[mm[1]] = archivePlayedInSession(new Uint8Array(fs.readFileSync(path.join(args[1], f)))) ? 1 : 0;
    }
    process.stdout.write(JSON.stringify(out) + '\n');
  }
})(this);
