"""Decode the match statistics archive (match_stats_*) of CM 03/04 save games.

A save game (.cm4) carries one MATCH_STATS record per kept match in
match_stats_dt (with match_stats_cfg / match_stats_id as index) and, for some
of them, the kick-off snapshot match_<archive id>.pkm. This tool extracts
those members, decodes every record, joins it with its .pkm and counts what
happens in the real matches.

  python3 -I tools/cm0304_matchstats.py all <games dir> <out dir>
  python3 -I tools/cm0304_matchstats.py extract <save.cm4> <out dir>
  python3 -I tools/cm0304_matchstats.py decode <save out dir>

Keep <out dir> under copy/ (game-derived data is not committed).

Layout source (addresses in the 4.1.0 exe; 4.1.5 packs the same bytes):
- match_stats_dt: 12-byte file header, then fixed-size records. Each record
  is MATCH_STATS::pack (008b83b0; 4.1.5 008c20e0) followed by one i32 link
  written by the record store (007d4f70), always -1 here. 3,806 + 4 bytes.
- MATCH_STATS::pack order: u8 +0xe9, RESULT (007abd00: i32 id, two 6-byte
  score arrays, FIXTURE 007aba80 in reference-by-id mode), four i32[5]
  tables interleaved (+0x78, +0x8c, +0xa0, +0xb4), i32 +0xc8 +0xcc +0xd0,
  i32[3] +0xd4, u8 +0xe0, u16 +0xe2 +0xe4 +0xe6, u8 +0xe8, u8 incident count
  +0x59c, 50 MATCH_INCIDENTs (008b9560, 16 bytes), 2 MATCH_TEAM_STATS
  (008b8a80, 181 bytes + 23 MATCH_PLAYER_STATS 008ba220 of 53 bytes), i32
  archive id +0x12b8, 4 bytes (005c8ac0), u16 +0x12b4, u16 +0x12b6.
- Defaults from the constructor 008b9e90; incidents are appended by
  add_incident 008b87f0 (4.1.5 008c2520): team, squad slot, type, minute,
  clock, two extra ints. Player stat meanings from the stat getter 008b7ec0
  and its labels 008b81c0; team stat meanings from the match stats panel
  005b0de0 / 005b0c60.
- match_stats_cfg (MATCH_STATS_MANAGER::save, 4.1.5 007ddb20): u16 total,
  u32, four (capacity, first id, next slot), u32 n, n record numbers, then
  per category a list of record numbers.
"""
import argparse
import collections
import datetime
import importlib.util
import json
import os
import re
import struct
import sys

SAVE_MAGIC = struct.pack('<I', 123456789)
RECORD = 3810            # MATCH_STATS pack (3,806) + i32 list link
HEADER = 12              # game-file header (compression, ext, version, sub)
N_INCIDENTS = 50
N_PLAYERS = 23
EVENT_BASE = 8000        # exe commentary id = 8000 + events.cfg number

# Incident types (MATCH_INCIDENT +6). Each entry: name, what x (+0x10) and
# y (+0x14) hold, commentary event (events.cfg number), creating function
# (4.1.0 address unless noted), confidence. The event is the id the creating
# code passes to the commentary (exe id = 8000 + number) except for types
# 1, 3, 4, 6, 7, 8, where it is matched by name only (EVENT_BY_NAME).
INCIDENT_TYPES = {
    1: ('goal', 'quality score', 'description flags', 191, '008cc7f0', 'high'),
    2: ('own_goal', '-', '-', 143, '008cc7f0 (724 when the keeper)', 'high'),
    3: ('penalty_goal', 'quality score', 'description flags', 145, '008cc7f0', 'high'),
    4: ('missed_penalty', '-', '-', 144, '0092df20/008d88f0', 'high'),
    5: ('sent_off', '-', '-', 184, '00901170', 'high'),
    6: ('injured_off', '-', '-', 22, '00901170', 'high'),
    7: ('shootout_scored', '-', '-', 193, '008d3520/008d88f0', 'high'),
    8: ('shootout_missed', '-', '-', 200, '008d3520/008d88f0', 'high'),
    9: ('wonder_solo_goal', 'run length (yards, step 5)', 'players beaten', 687, '008cc7f0', 'medium'),
    10: ('great_solo_goal', 'run length (yards, step 5)', '-', 218, '008cc7f0', 'medium'),
    11: ('golden_goal', '-', '-', 148, '4.1.5 008d6f00', 'medium'),
    12: ('sent_off_handball', 'foul code', '-', 181, '008cf240', 'high'),
    13: ('sent_off_professional_foul', 'foul code', 'fouled slot', 182, '008cf240', 'high'),
    14: ('second_yellow', 'foul code', 'fouled slot', 183, '00904720', 'high'),
    15: ('straight_red', 'foul code', 'fouled slot', 184, '008cf240', 'high'),
    16: ('shootout_won', 'winner shoot-out goals', 'loser shoot-out goals', 196, '008d20e0', 'high'),
    17: ('hat_trick', '-', '-', 149, '008cc7f0', 'high'),
    18: ('landmark_goal_for_club', 'count', '-', 202, '008cc7f0', 'medium'),
    19: ('landmark_goal_for_country', 'count', '-', 203, '008cc7f0', 'medium'),
    20: ('landmark_league_goal_for_club', 'count', '-', 204, '008cc7f0', 'medium'),
    21: ('landmark_league_goal_career', 'count', '-', 205, '008cc7f0', 'medium'),
    22: ('landmark_goal_season', 'count', '-', 206, '008cc7f0', 'medium'),
    23: ('first_goal_for_club', '-', '-', 207, '008cc7f0', 'medium'),
    24: ('scored_on_debut', '-', '-', 208, '008cc7f0 (or 630)', 'medium'),
    25: ('hat_trick_on_debut', '-', '-', 209, '008cc7f0', 'medium'),
    26: ('first_career_goal', '-', '-', 210, '008cc7f0', 'medium'),
    27: ('pushes_referee', '-', '-', 410, '009062f0', 'medium'),
    28: ('strikes_referee', '-', '-', 411, '009062f0', 'medium'),
    34: ('late_equaliser', '-', '-', 152, '4.1.5 008d6f00 (153 with fewer men)', 'medium'),
    35: ('late_winner', '-', '-', 147, '4.1.5 008d6f00', 'medium'),
}
EVENT_BY_NAME = {1, 3, 4, 6, 7, 8}
GOAL_TYPES = {1: 'normal', 3: 'penalty', 2: 'own_goal'}
DISMISSAL_REASON = {12: 'handball', 13: 'professional_foul', 14: 'second_yellow', 15: 'foul'}

# Home outcome byte (score array [5]), set at the end of a tie; 008d20e0
# writes 3/10/9 after a shoot-out. Names below are read from the data
# (score, extra time, penalties, two-leg aggregate), not from code.
OUTCOME = {1: 'win', 9: 'draw', 10: 'loss_or_eliminated', 7: 'won_tie_on_aggregate',
           2: 'won_after_extra_time', 3: 'won_on_penalties', 5: 'won_on_away_goals',
           6: 'won_by_golden_goal', 11: 'won_by_silver_goal'}

# MATCH_PLAYER_STATS bytes +0x0c..+0x22 (index = offset - 0x0c).
PLAYER_BYTES = {
    0x0c: ('x0c', 'low'), 0x0d: ('condition_raw', 'high'), 0x0e: ('goals', 'high'),
    0x0f: ('goals_conceded', 'high'), 0x10: ('penalties_taken', 'medium'),
    0x11: ('penalties_scored', 'medium'), 0x12: ('shots', 'high'),
    0x13: ('shots_on_target', 'high'), 0x14: ('assists', 'high'),
    0x15: ('runs_past_opponent', 'high'), 0x16: ('fouls_made', 'high'),
    0x17: ('fouls_against', 'high'), 0x18: ('offsides', 'high'),
    0x19: ('yellow_cards', 'high'), 0x1a: ('sent_off', 'high'),
    0x1b: ('first_card_reason', 'medium'), 0x1c: ('second_yellow_reason', 'medium'),
    0x1d: ('minute_off', 'high'), 0x1e: ('position_code', 'low'),
    0x1f: ('minute_on', 'high'), 0x20: ('minute_injured', 'high'),
    0x21: ('minute_sent_off', 'high'), 0x22: ('rating', 'high'),
}
# Tail bytes in pack order.
PLAYER_TAIL = [(0x32, 'pass_attempts'), (0x33, 'passes_completed'), (0x34, 'key_passes'),
               (0x30, 'crosses_attempted'), (0x31, 'crosses_completed'),
               (0x35, 'tackles_attempted'), (0x36, 'tackles_won'), (0x37, 'key_tackles'),
               (0x38, 'headers_attempted'), (0x39, 'headers_won'), (0x3a, 'key_headers'),
               (0x3b, 'interceptions')]
# MATCH_TEAM_STATS bytes +0x08..+0x19.
TEAM_BYTES = {
    0x08: ('squad_size', 'medium'), 0x09: ('goals', 'high'), 0x0a: ('x0a', 'low'),
    0x0b: ('goals_conceded', 'high'), 0x0c: ('penalties', 'medium'),
    0x0d: ('penalties_scored', 'medium'), 0x0e: ('x0e', 'low'), 0x0f: ('x0f', 'low'),
    0x10: ('x10', 'low'), 0x11: ('shots', 'high'), 0x12: ('shots_on_target', 'high'),
    0x13: ('corners', 'high'), 0x14: ('free_kicks', 'high'), 0x15: ('throw_ins', 'high'),
    0x16: ('fouls', 'high'), 0x17: ('offsides', 'high'), 0x18: ('yellow_cards', 'high'),
    0x19: ('red_cards', 'high'),
}
TEAM_WORDS = [(0x1e, 'pass_attempts'), (0x20, 'passes_completed'), (0x22, 'tackles_attempted'),
              (0x24, 'tackles_won'), (0x26, 'headers_attempted'), (0x28, 'headers_won'),
              (0x2a, 'x2a')]

FIELD_CONFIDENCE = {
    'archive_id': 'high (+0x12b8; equals RESULT id and the .pkm name)',
    'category': 'high (match_stats_cfg lists)',
    'competition_id': 'high (FIXTURE+4, equals .pkm competition)',
    'home_club_id/away_club_id': 'high (FIXTURE+0x10/+0x18); names not resolved',
    'date/kickoff': 'high (FIXTURE+0x24 SI_DATE: time slot, day of year from 0, year; '
                    'time = 6:00 + (slot-1)*15 min, SI_DATE formatter 00987000)',
    'date2': 'low (FIXTURE+0x30 SI_SHORT_DATE)',
    'referee_id': 'high (FIXTURE+0x20 person id; equals the .pkm referee)',
    'attendance/home_fans/away_fans': 'high (FIXTURE+0x54/+0x58/+0x5c; home+away = total)',
    'first_leg': 'high (FIXTURE+0x14/+0x1c: first-leg goals of this home/away club, '
                 '0xff when not a second leg; aggregate = result + first leg)',
    'score.ft/ht/et/pens': 'high (RESULT score arrays [0] [1] [2] [3]; checked against incidents)',
    'score.aggregate': 'high (score array [4]; = result + first leg)',
    'score.outcome': 'medium (score array [5]; names from data)',
    'length_minutes': 'high (+0xe2; 90, 105/120 with extra time, other values end golden goal)',
    'player_of_match': 'high (+0xd0 person id; the best rating in 99.8%)',
    'incidents': 'high for type/team/slot/minute; see incident_types for x/y',
    'players.*': 'per PLAYER_BYTES confidence; slot = index in the squad list',
    'teams.*': 'per TEAM_BYTES confidence',
    'periods': 'medium (four i32[5] tables, index 0 = whole match, 1-2 halves, '
               '3-4 extra time; team table 0 is possession time, 008b89b0)',
    'raw.*': 'low (unknown meaning, kept for later work)',
}


def _load_pkm_module():
    here = os.path.dirname(os.path.abspath(__file__))
    spec = importlib.util.spec_from_file_location('cm0304_pkm', os.path.join(here, 'cm0304_pkm.py'))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class Reader:
    def __init__(self, d, p=0):
        self.d, self.p = d, p

    def _take(self, fmt):
        v = struct.unpack_from(fmt, self.d, self.p)[0]
        self.p += struct.calcsize(fmt)
        return v

    def u8(self): return self._take('<B')
    def i8(self): return self._take('<b')
    def u16(self): return self._take('<H')
    def i16(self): return self._take('<h')
    def i32(self): return self._take('<i')

    def raw(self, n):
        v = self.d[self.p:self.p + n]
        self.p += n
        return v


# ------------------------------------------------------------------ extract

def members(save):
    """Yield (name, body) for each member of a .cm4 container."""
    d = open(save, 'rb').read()
    for m in re.finditer(re.escape(SAVE_MAGIC), d):
        o = m.start()
        if o + 0x49 > len(d):
            continue
        name = d[o + 5:o + 0x45].decode('utf-16le', 'ignore').split('\0')[0]
        size = struct.unpack_from('<I', d, o + 0x45)[0]
        if not re.fullmatch(r'[A-Za-z0-9_.]+', name) or o + 0x49 + size > len(d):
            continue
        yield name, d[o + 0x49:o + 0x49 + size]


def extract(save, out):
    """Write match_* members (archives and match_stats_*) to out."""
    os.makedirs(out, exist_ok=True)
    n = 0
    for name, body in members(save):
        if not name.startswith('match_'):
            continue
        ext = body[1:9].decode('utf-16le', 'ignore')
        with open(os.path.join(out, name + ext), 'wb') as f:
            f.write(body)
        n += 1
    return n


# ------------------------------------------------------------------ decode

def file_header(d):
    return {'compressed': d[0], 'ext': d[1:9].decode('utf-16le'),
            'version': struct.unpack_from('<H', d, 9)[0], 'sub_version': d[11]}


def read_cfg(d):
    r = Reader(d, HEADER)
    out = {'total': r.u16(), 'x2': r.i32(), 'categories': []}
    for _ in range(4):
        out['categories'].append(dict(zip(('capacity', 'first_id', 'next_slot'),
                                          (r.i32(), r.i32(), r.i32()))))
    n = r.i32()
    out['record_numbers'] = [r.i32() for _ in range(n)]
    out['lists'] = []
    for _ in range(4):
        k = r.i32()
        out['lists'].append([r.i32() for _ in range(k)])
    if r.p != len(d):
        raise ValueError(f'match_stats_cfg: {len(d) - r.p} bytes left')
    return out


def si_date(slot, day, year):
    if year <= 1900:
        return None, None
    date = str(datetime.date(year, 1, 1) + datetime.timedelta(days=day))
    if slot <= 0:
        return date, None
    t = slot - 1
    return date, f'{6 + t // 4:02d}:{(t % 4) * 15:02d}'


def fixture(r):
    """FIXTURE::pack (007aba80) in reference-by-id mode, 64 bytes."""
    f = {'competition_id': r.i16(), 'x08_ref': r.i16(), 'x0c': r.u8()}
    r.u8()  # club reference mode (0 = id only)
    f['home_club_id'] = r.i32()
    f['first_leg_home'], f['x15'] = r.u8(), r.u8()
    r.u8()
    f['away_club_id'] = r.i32()
    f['first_leg_away'], f['x1d'] = r.u8(), r.u8()
    slot, day, year = r.u8(), r.u16(), r.u16()
    f['date'], f['kickoff'] = si_date(slot, day, year)
    f['date_raw'] = [slot, day, year]
    day2, year2 = r.u16(), r.u16()
    f['date2'] = si_date(0, day2, year2)[0]
    f['x38'] = r.u16()
    f['referee_id'] = r.i32()
    r.u8()  # person reference mode
    f['x3c_refs'] = [r.i16(), r.i16(), r.i16()]
    f['x48'] = [r.u8(), r.u8(), r.u8()]
    f['x4c'] = r.u16()
    f['x4e'] = list(r.raw(4))
    f['x60'] = r.i16()
    f['attendance'], f['home_fans'], f['away_fans'] = r.i32(), r.i32(), r.i32()
    return f


def periods(r):
    """Four i32[5] tables packed interleaved: (a[i], b[i], c[i], d[i])."""
    t = [[0] * 5 for _ in range(4)]
    for i in range(5):
        for k in range(4):
            t[k][i] = r.i32()
    return t


def incident(r):
    team, slot, typ = r.i8(), r.i8(), r.u8()
    clock, minute = r.i32(), r.u8()
    x, y = r.i32(), r.i32()
    return {'team': team, 'slot': slot, 'type': typ, 'minute': minute, 'clock': clock,
            'x': x, 'y': y}


def player_stats(r):
    p = {'person_id': r.i32(), 'number': r.u8(), 'x09': r.u8(), 'x0a': r.u16()}
    for off in range(0x0c, 0x23):
        p[PLAYER_BYTES[off][0]] = r.u8()
    p['flags'] = r.i32()
    p['x24'], p['x26'], p['x28'] = r.u16(), r.u16(), r.u16()
    for _, name in PLAYER_TAIL:
        p[name] = r.u8()
    p['condition'] = max(1, min(100, p['condition_raw'] * 3 // 5 + 40))  # 008b7e90
    return p


def team_stats(r):
    t = {'x04': r.i32()}
    for off in range(0x08, 0x1a):
        t[TEAM_BYTES[off][0]] = r.u8()
    for _, name in TEAM_WORDS:
        t[name] = r.u16()
    t['periods'] = periods(r)
    t['colours_rgb555'] = [r.u16(), r.u16()]
    t['x88'] = r.u8()
    pairs = [(r.u16(), r.u16()) for _ in range(11)]
    t['x8a_xa0'] = [list(p) for p in pairs]
    t['xb8'], t['xbc'] = r.i32(), r.i32()
    t['xc0'] = [r.u16() for _ in range(4)]
    t['players'] = [player_stats(r) for _ in range(N_PLAYERS)]
    return t


def score(a, b, first_leg):
    def pair(i):
        return None if a[i] == 255 else [a[i], b[i]]
    return {'ft': pair(0), 'ht': pair(1), 'et': pair(2), 'pens': pair(3),
            'aggregate': pair(4), 'outcome_code': [a[5], b[5]],
            'outcome': [OUTCOME.get(a[5], f'code_{a[5]}'), OUTCOME.get(b[5], f'code_{b[5]}')],
            'raw': [list(a), list(b)], 'first_leg': first_leg}


def read_record(d, p):
    r = Reader(d, p)
    m = {'x_e9': r.u8()}
    m['result_id'] = r.i32()
    sa, sb = list(r.raw(6)), list(r.raw(6))
    fx = fixture(r)
    first_leg = None if fx['first_leg_home'] == 255 else [fx['first_leg_home'], fx['first_leg_away']]
    m['score'] = score(sa, sb, first_leg)
    m['fixture'] = fx
    m['periods'] = periods(r)
    m['raw'] = {'xc8': r.i32(), 'xcc': r.i32()}
    m['player_of_match'] = r.i32()
    m['raw']['xd4'] = [r.i32(), r.i32(), r.i32()]
    m['raw']['xe0'] = r.u8()
    m['length_minutes'] = r.u16()
    m['raw']['xe4'], m['raw']['xe6'], m['raw']['xe8'] = r.u16(), r.u16(), r.u8()
    n = r.i8()
    incs = [incident(r) for _ in range(N_INCIDENTS)]
    m['incident_count'] = n
    m['incidents'] = incs[:max(0, n)]
    m['teams'] = [team_stats(r), team_stats(r)]
    m['archive_id'] = r.i32()
    m['raw']['x12b0'] = list(r.raw(4))
    m['raw']['x12b4'], m['raw']['x12b6'] = r.u16(), r.u16()
    m['link'] = r.i32()
    if r.p - p != RECORD:
        raise ValueError(f'record at {p:#x} is {r.p - p} bytes')
    return m


def annotate(m):
    """Resolve slots to people and derive goals, cards, injuries, subs."""
    def person(team, slot):
        if team in (0, 1) and 0 <= slot < N_PLAYERS:
            return m['teams'][team]['players'][slot]['person_id']
        return None

    for inc in m['incidents']:
        t = INCIDENT_TYPES.get(inc['type'])
        inc['type_name'] = t[0] if t else f'type_{inc["type"]}'
        inc['person_id'] = person(inc['team'], inc['slot'])
    goals, reds, injuries, missed, shootout = [], [], [], [], []
    for inc in m['incidents']:
        ty, team = inc['type'], inc['team']
        if ty in GOAL_TYPES:
            # An own goal is stored under the scorer's own team; it counts for
            # the other side (008cc7f0 passes 1 - scoring team).
            goals.append({'for_team': 1 - team if ty == 2 else team, 'person_id': inc['person_id'],
                          'minute': inc['minute'], 'kind': GOAL_TYPES[ty]})
        elif ty == 5:
            reason = next((DISMISSAL_REASON[j['type']] for j in m['incidents']
                           if j['type'] in DISMISSAL_REASON and j['team'] == team
                           and j['slot'] == inc['slot']), None)
            reds.append({'team': team, 'person_id': inc['person_id'], 'minute': inc['minute'],
                         'reason': reason})
        elif ty == 6:
            injuries.append({'team': team, 'person_id': inc['person_id'], 'minute': inc['minute']})
        elif ty == 4:
            missed.append({'team': team, 'person_id': inc['person_id'], 'minute': inc['minute']})
        elif ty in (7, 8):
            shootout.append({'team': team, 'person_id': inc['person_id'], 'scored': ty == 7})
    subs, yellows = [], []
    for ti, t in enumerate(m['teams']):
        off = [(p['minute_off'], p['person_id']) for p in t['players']
               if p['person_id'] != -1 and p['minute_off']]
        on = [(p['minute_on'], p['person_id']) for p in t['players']
              if p['person_id'] != -1 and p['minute_on']]
        used = set()
        for minute, pid in sorted(on):
            match = next((o for o in sorted(off) if o[0] == minute and o not in used), None)
            if match:
                used.add(match)
            subs.append({'team': ti, 'minute': minute, 'on': pid,
                         'off': match[1] if match else None})
        for p in t['players']:
            if p['person_id'] != -1 and p['yellow_cards']:
                yellows.append({'team': ti, 'person_id': p['person_id'], 'count': p['yellow_cards']})
    m['derived'] = {'goals': goals, 'red_cards': reds, 'yellow_cards': yellows,
                    'injuries': injuries, 'substitutions': subs, 'missed_penalties': missed,
                    'shootout': shootout,
                    'incident_list_full': m['incident_count'] >= N_INCIDENTS}


def checks(m):
    """Consistency checks; each is True, False or None (not applicable)."""
    s, inc, d = m['score'], m['incidents'], m['derived']
    full = not d['incident_list_full']
    final = s['et'] or s['ft']
    goals = [sum(1 for g in d['goals'] if g['for_team'] == t) for t in (0, 1)]
    ht_goals = [sum(1 for g in d['goals'] if g['for_team'] == t and g['minute'] <= 45)
                for t in (0, 1)]
    c = {}
    c['goal_incidents_eq_final_score'] = (goals == final) if full and final else None
    c['first_half_goals_eq_ht_score'] = (ht_goals == s['ht']) if full and s['ht'] else None
    c['team_goals_eq_final_score'] = ([t['goals'] for t in m['teams']] == final) if final else None
    c['team_conceded_eq_opponent_score'] = ([m['teams'][0]['goals_conceded'],
                                             m['teams'][1]['goals_conceded']] ==
                                            [final[1], final[0]]) if final else None
    pg = [sum(p['goals'] for p in t['players'] if p['person_id'] != -1) for t in m['teams']]
    og = [sum(1 for g in d['goals'] if g['for_team'] == t and g['kind'] == 'own_goal')
          for t in (0, 1)]
    c['player_goals_plus_own_goals_eq_team_goals'] = (
        [pg[t] + og[t] for t in (0, 1)] == [t['goals'] for t in m['teams']]) if full else None
    c['team_yellows_eq_player_yellows'] = all(
        t['yellow_cards'] == sum(p['yellow_cards'] for p in t['players'] if p['person_id'] != -1)
        for t in m['teams'])
    c['team_reds_eq_player_sent_off'] = all(
        t['red_cards'] == sum(p['sent_off'] for p in t['players'] if p['person_id'] != -1)
        for t in m['teams'])
    if full:
        c['sent_off_incidents_eq_player_flags'] = sorted(
            (r['team'], r['person_id'], r['minute']) for r in d['red_cards']) == sorted(
            (ti, p['person_id'], p['minute_sent_off']) for ti, t in enumerate(m['teams'])
            for p in t['players'] if p['person_id'] != -1 and p['sent_off'])
        c['injury_incidents_eq_player_minutes'] = sorted(
            (r['team'], r['person_id'], r['minute']) for r in d['injuries']) == sorted(
            (ti, p['person_id'], p['minute_injured']) for ti, t in enumerate(m['teams'])
            for p in t['players'] if p['person_id'] != -1 and p['minute_injured'])
    else:
        c['sent_off_incidents_eq_player_flags'] = None
        c['injury_incidents_eq_player_minutes'] = None
    if s['pens'] and full and d['shootout']:
        c['shootout_incidents_eq_pens'] = [sum(1 for k in d['shootout'] if k['team'] == t and k['scored'])
                                           for t in (0, 1)] == s['pens']
    else:
        c['shootout_incidents_eq_pens'] = None
    if s['aggregate'] and s['first_leg']:
        # FIXTURE+0x14/+0x1c hold the first-leg goals of this fixture's home
        # and away club, so they add straight on.
        c['aggregate_eq_final_plus_first_leg'] = [final[0] + s['first_leg'][0],
                                                  final[1] + s['first_leg'][1]] == s['aggregate']
    else:
        c['aggregate_eq_final_plus_first_leg'] = None
    fx = m['fixture']
    c['attendance_eq_home_plus_away_fans'] = fx['attendance'] == fx['home_fans'] + fx['away_fans']
    pom = m['player_of_match']
    ids = {p['person_id']: p for t in m['teams'] for p in t['players'] if p['person_id'] != -1}
    if pom in ids:
        c['player_of_match_has_best_rating'] = ids[pom]['rating'] == max(p['rating'] for p in ids.values())
    else:
        c['player_of_match_has_best_rating'] = None
    c['result_id_eq_archive_id'] = m['result_id'] == m['archive_id']
    return c


def decode_save(sdir, pkm_mod=None):
    """Decode one extracted save directory; write matches.json; return it."""
    dt = open(os.path.join(sdir, 'match_stats_dt.cmt'), 'rb').read()
    cfg = read_cfg(open(os.path.join(sdir, 'match_stats_cfg.cmt'), 'rb').read())
    if (len(dt) - HEADER) % RECORD:
        raise ValueError(f'{sdir}: match_stats_dt size {len(dt)} is not 12 + n * {RECORD}')
    n = (len(dt) - HEADER) // RECORD
    category = {}
    for ci, lst in enumerate(cfg['lists']):
        for k in lst:
            category[k] = ci
    pkm_mod = pkm_mod or _load_pkm_module()
    records = []
    for k in range(n):
        m = read_record(dt, HEADER + k * RECORD)
        annotate(m)
        m['record_index'] = k
        m['category'] = category.get(k)
        cat = cfg['categories'][m['category']] if m['category'] is not None else None
        m['category_slot'] = m['archive_id'] - cat['first_id'] if cat else None
        pk = os.path.join(sdir, f"match_{m['archive_id']}.pkm")
        m['pkm'] = os.path.relpath(pk, os.path.dirname(sdir)) if os.path.exists(pk) else None
        m['checks'] = checks(m)
        records.append(m)
    by_id = {m['archive_id']: m for m in records}
    pairs = []
    for fn in sorted(os.listdir(sdir)):
        mm = re.fullmatch(r'match_(\d+)\.pkm', fn)
        if not mm:
            continue
        aid = int(mm.group(1))
        pairs.append(join_pkm(os.path.join(sdir, fn), aid, by_id.get(aid), pkm_mod))
    out = {'save': os.path.basename(sdir.rstrip('/')),
           'files': {'match_stats_dt': file_header(dt),
                     'match_stats_cfg': file_header(open(os.path.join(sdir, 'match_stats_cfg.cmt'), 'rb').read())},
           'config': {k: v for k, v in cfg.items() if k != 'record_numbers'},
           'record_count': n, 'record_size': RECORD,
           'field_confidence': FIELD_CONFIDENCE,
           'incident_types': {str(k): {'name': v[0], 'x': v[1], 'y': v[2], 'event': v[3],
                                       'event_by_name_only': k in EVENT_BY_NAME,
                                       'code': v[4], 'confidence': v[5]}
                              for k, v in INCIDENT_TYPES.items()},
           'matches': records, 'pkm_pairs': pairs}
    with open(os.path.join(sdir, 'matches.json'), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    return out


def join_pkm(path, aid, rec, pkm_mod):
    """What the .pkm says next to the stats record with the same id."""
    d = open(path, 'rb').read()
    j = {'archive_id': aid, 'pkm': os.path.basename(path), 'size': len(d), 'record': None}
    try:
        p = pkm_mod.read_pkm(d)
    except Exception as e:  # pkm reader is heuristic for the squads
        h = pkm_mod.header(pkm_mod.Reader(d))
        j.update({'read_error': str(e), 'file_version': h['file_version'],
                  'engine_version': h['engine_version'], 'competition_id': h['competition']})
        p = None
    if p:
        dt = p['date']
        j.update({'file_version': p['file_version'], 'engine_version': p['engine_version'],
                  'competition_id': p['competition'], 'seed': list(p['seed']),
                  'date': si_date(dt['byte'], dt['day'], dt['year'])[0],
                  'referee_id': p['officials'][2]['ref']['id'], 'stadium_id': p['stadium']['id'],
                  'squad_sizes': [len(s) for s in p['squads']],
                  'tactic_change_bytes': p['tactic_change_bytes']})
    if rec is None:
        return j
    j['record'] = rec['record_index']
    j['category'] = rec['category']
    if p:
        names = {}
        for s in p['squads']:
            for pl in s:
                names[pl['person']['ref']['id']] = pl['person']['full']
        rec['names_from_pkm'] = {str(k): v for k, v in names.items()}
        same = []
        for t in (0, 1):
            a = {x['person_id'] for x in rec['teams'][t]['players'] if x['person_id'] != -1}
            b = {pl['person']['ref']['id'] for pl in p['squads'][t]}
            same.append(a <= b)  # the record lists the matchday squad only
        j['match'] = {'competition': p['competition'] == rec['fixture']['competition_id'],
                      'date': j['date'] == rec['fixture']['date'],
                      'referee': j['referee_id'] == rec['fixture']['referee_id'],
                      'squads': same}
    j['truth'] = {'score': rec['score'], 'goals': rec['derived']['goals'],
                  'red_cards': rec['derived']['red_cards'],
                  'yellow_cards': rec['derived']['yellow_cards'],
                  'injuries': rec['derived']['injuries'],
                  'substitutions': rec['derived']['substitutions'],
                  'length_minutes': rec['length_minutes']}
    return j


# ------------------------------------------------------------------ summary

def event_names(path):
    """events.cfg (UTF-16LE): '# EVENT_NAME' then '= number, ...'."""
    names, last = {}, None
    if not path or not os.path.exists(path):
        return names
    for line in open(path, encoding='utf-16'):
        line = line.strip()
        if line.startswith('# EVENT_'):
            last = line[2:].split()[0]
        elif line.startswith('=') and last:
            names[int(line[1:].split(',')[0])] = last
            last = None
    return names


def inventory(saves, events=None):
    """Count what happens in all decoded records."""
    events = events or {}
    inc_types = collections.Counter()
    goal_kinds = collections.Counter()
    red_reasons = collections.Counter()
    c = collections.Counter()
    lengths = collections.Counter()
    outcomes = collections.Counter()
    comps = collections.Counter()
    kick = collections.Counter()
    for s in saves:
        for m in s['matches']:
            c['matches'] += 1
            comps[m['fixture']['competition_id']] += 1
            kick[m['fixture']['kickoff']] += 1
            lengths[m['length_minutes']] += 1
            sc = m['score']
            outcomes[sc['outcome'][0]] += 1
            if sc['et']:
                c['extra_time'] += 1
            if sc['pens']:
                c['penalty_shootouts'] += 1
            if sc['first_leg']:
                c['second_legs'] += 1
            if m['derived']['incident_list_full']:
                c['incident_list_full_50'] += 1
            for i in m['incidents']:
                inc_types[i['type']] += 1
            for g in m['derived']['goals']:
                goal_kinds[g['kind']] += 1
            for r in m['derived']['red_cards']:
                red_reasons[r['reason'] or 'none_recorded'] += 1
            c['red_cards'] += len(m['derived']['red_cards'])
            c['injuries'] += len(m['derived']['injuries'])
            c['substitutions'] += len(m['derived']['substitutions'])
            c['missed_penalties'] += len(m['derived']['missed_penalties'])
            c['shootout_kicks'] += len(m['derived']['shootout'])
            for t in m['teams']:
                c['yellow_cards'] += t['yellow_cards']
                c['yellow_cards_players_with_two'] += sum(
                    1 for p in t['players'] if p['person_id'] != -1 and p['yellow_cards'] >= 2)
                c['team_red_cards'] += t['red_cards']
                c['team_penalties'] += t['penalties']
                c['team_penalties_scored'] += t['penalties_scored']
            if m['pkm']:
                c['records_with_pkm'] += 1
    return {
        'counts': dict(c),
        'goal_kinds': dict(goal_kinds),
        'red_card_reasons': dict(red_reasons),
        'incident_types': {str(k): {'name': INCIDENT_TYPES.get(k, ('?',))[0], 'count': v,
                                    'event': INCIDENT_TYPES.get(k, (0, 0, 0, None))[3],
                                    'event_by_name_only': k in EVENT_BY_NAME,
                                    'event_name': events.get(INCIDENT_TYPES.get(k, (0, 0, 0, None))[3]),
                                    'event_exe_id': (EVENT_BASE + INCIDENT_TYPES[k][3])
                                    if k in INCIDENT_TYPES else None}
                           for k, v in sorted(inc_types.items())},
        'match_length_minutes': {str(k): v for k, v in sorted(lengths.items())},
        'home_outcome': dict(outcomes),
        'competitions': {str(k): v for k, v in comps.most_common()},
        'kickoff_times': {str(k): v for k, v in kick.most_common()},
        'not_recorded': ['first-yellow minute (only count and reason code per player)',
                         'goal body part (header/volley) and set-piece origin: not a stored '
                         'field; the goal y flags are unmapped',
                         'weather', 'tactical changes (only in .pkm tactic log)',
                         'abandoned/postponed (not seen)'],
    }


def check_summary(saves):
    tot = collections.defaultdict(collections.Counter)
    for s in saves:
        for m in s['matches']:
            for k, v in m['checks'].items():
                tot[k][{True: 'pass', False: 'fail', None: 'n/a'}[v]] += 1
    return {k: dict(v) for k, v in tot.items()}


def pair_summary(saves):
    c = collections.Counter()
    by_comp = collections.Counter()
    by_engine = collections.Counter()
    by_file = collections.Counter()
    match = collections.Counter()
    for s in saves:
        for p in s['pkm_pairs']:
            c['pkm'] += 1
            by_engine[p.get('engine_version')] += 1
            by_file[p.get('file_version')] += 1
            if 'read_error' in p:
                c['pkm_read_error'] += 1
            if p['record'] is None:
                c['pkm_without_record'] += 1
                continue
            c['pairs'] += 1
            by_comp[p.get('competition_id')] += 1
            for k, v in p.get('match', {}).items():
                ok = all(v) if isinstance(v, list) else v
                match[(k, ok)] += 1
    return {'counts': dict(c),
            'by_competition': {str(k): v for k, v in by_comp.most_common()},
            'by_engine_version': {str(k): v for k, v in by_engine.items()},
            'by_file_version': {str(k): v for k, v in by_file.items()},
            'field_agreement': {f'{k}={v}': n for (k, v), n in sorted(match.items())}}


def run_all(games, out, events_cfg=None):
    pkm_mod = _load_pkm_module()
    saves = []
    for fn in sorted(os.listdir(games)):
        if not fn.endswith('.cm4'):
            continue
        sdir = os.path.join(out, fn[:-4])
        n = extract(os.path.join(games, fn), sdir)
        s = decode_save(sdir, pkm_mod)
        saves.append(s)
        print(f"{fn}: {n} members, {s['record_count']} records, {len(s['pkm_pairs'])} pkm")
    inv = inventory(saves, event_names(events_cfg))
    with open(os.path.join(out, 'inventory.json'), 'w', encoding='utf-8') as f:
        json.dump(inv, f, ensure_ascii=False, indent=1)
    summary = {
        'saves': [{'save': s['save'], 'records': s['record_count'], 'pkm': len(s['pkm_pairs']),
                   'pairs': sum(1 for p in s['pkm_pairs'] if p['record'] is not None),
                   'total_capacity': s['config']['total'],
                   'categories': s['config']['categories']} for s in saves],
        'pairs': pair_summary(saves),
        'checks': check_summary(saves),
    }
    with open(os.path.join(out, 'summary.json'), 'w', encoding='utf-8') as f:
        json.dump(summary, f, ensure_ascii=False, indent=1)
    print(json.dumps(summary['pairs'], indent=1))
    print(json.dumps(summary['checks'], indent=1))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    sub = ap.add_subparsers(dest='cmd', required=True)
    a = sub.add_parser('all')
    a.add_argument('games')
    a.add_argument('out')
    a.add_argument('--events', help="data/match events/events.cfg, to name commentary events")
    e = sub.add_parser('extract')
    e.add_argument('save')
    e.add_argument('out')
    d = sub.add_parser('decode')
    d.add_argument('dir')
    args = ap.parse_args()
    if args.cmd == 'all':
        run_all(args.games, args.out, args.events)
    elif args.cmd == 'extract':
        print(extract(args.save, args.out), 'members written')
    else:
        s = decode_save(args.dir)
        print(s['record_count'], 'records,', len(s['pkm_pairs']), 'pkm')


if __name__ == '__main__':
    sys.exit(main())
