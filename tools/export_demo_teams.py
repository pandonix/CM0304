"""Build the 2D match demo's team file from the original CM 03/04 player data.

Input is the CSV written by tools/cm0304_db.py (all 65 playing attributes,
plain 1-20 values, 0 = not set). Output is a JS file in the shape the demo's
engine.js reads: { arsenal, chelsea, wolves } with players/bench lists.

The output contains original game data, so it is written to a gitignored path
(prototypes/2d-match-demo/src/teams.orig.js by default) and never committed.

Zero attributes: the shipped database leaves some attributes at 0 and the game
generates them when a new game starts. How it does that is not reverse
engineered yet (see the cm0304-data skill, "Open questions"). Until then a 0
in an outfield attribute is filled with the mean of the player's own set
attributes in the same group (technical / mental / physical), and GK-only
attributes of outfield players become 1. Every filled value is listed in the
output so it can be told apart from original data.

Usage:
  python3 -I tools/export_demo_teams.py copy/exports/england-club-players-0304.csv \
      [prototypes/2d-match-demo/src/teams.orig.js]
"""
import csv
import json
import sys

POSITIONS = ['goalkeeper', 'sweeper', 'defender', 'defensiveMidfielder', 'midfielder',
             'attackingMidfielder', 'attacker', 'wingBack', 'freeRole',
             'rightSide', 'leftSide', 'central']
GK_ONLY = ['handling', 'aerialAbility', 'commandOfArea', 'communication', 'kicking',
           'throwing', 'oneOnOnes', 'reflexes', 'eccentricity', 'rushingOut', 'tendencyToPunch']
TECHNICAL = ['crossing', 'dribbling', 'finishing', 'heading', 'longShots', 'marking',
             'passing', 'penalties', 'tackling', 'throwIns', 'firstTouch', 'technique',
             'corners', 'longThrows', 'setPieces', 'creativity']
MENTAL = ['offTheBall', 'anticipation', 'decisions', 'positioning', 'flair', 'teamwork',
          'workRate', 'influence', 'bravery', 'aggression', 'consistency',
          'importantMatches', 'determination', 'versatility']
PHYSICAL = ['acceleration', 'strength', 'stamina', 'pace', 'jumping', 'balance', 'agility',
            'naturalFitness']
# Kept as they are, 0 included: feet, dirtiness, injuryProneness.

# Formation slot order used by engine.js for 4-4-2:
# GK, RB, LB, CB, CB, RM, CM(hold), CM(runner), LM, ST(deep), ST
SQUADS = {
    'arsenal': {
        'club': 'Arsenal', 'name': '阿森纳', 'short': 'ARS', 'color': '#d6101c', 'gkColor': '#2b2b2b',
        'xi': [('Jens Lehmann', '莱曼'), ('Lauren', '劳伦'), ('Ashley Cole', '阿什利·科尔'),
               ('Kolo Abib Touré', '科洛·图雷'), ('Sol Campbell', '索尔·坎贝尔'),
               ('Freddie Ljungberg', '永贝里'), ('Gilberto', '吉尔伯托'), ('Patrick Vieira', '维埃拉'),
               ('Robert Pires', '皮雷'), ('Dennis Bergkamp', '博格坎普'), ('Thierry Henry', '亨利')],
        'bench': [('Martin Keown', '基翁'), ('Ray Parlour', '帕洛尔'), ('Edu', '埃杜'),
                  ('Sylvain Wiltord', '维尔托德'), ('Kanu', '卡努')],
    },
    'chelsea': {
        'club': 'Chelsea', 'name': '切尔西', 'short': 'CHE', 'color': '#1c3fae', 'gkColor': '#e8b400',
        'xi': [('Carlo Cudicini', '库迪奇尼'), ('Glen Johnson', '约翰逊'), ('Wayne Bridge', '布里奇'),
               ('William Gallas', '加拉斯'), ('John Terry', '特里'), ('Geremi', '赫雷米'),
               ('Claude Makélélé', '马克莱莱'), ('Frank Lampard', '兰帕德'), ('Damien Duff', '达夫'),
               ('Adrian Mutu', '穆图'), ('Jimmy Floyd Hasselbaink', '哈塞尔巴因克')],
        'bench': [('Marcel Desailly', '德赛利'), ('Juan Sebastián Verón', '维隆'), ('Joe Cole', '乔·科尔'),
                  ('Eidur Gudjohnsen', '古德约翰森'), ('Hernán Crespo', '克雷斯波')],
    },
    # Test-only opponent (relegated in 03/04) for checking that stronger teams win more.
    'wolves': {
        'club': 'Wolverhampton Wanderers', 'name': '狼队', 'short': 'WOL', 'color': '#f2a900', 'gkColor': '#2a7a2a',
        'auto': True,
    },
}

# Slot -> (position keys, side key) for automatic selection.
SLOTS = [(['goalkeeper'], None), (['defender', 'wingBack'], 'rightSide'),
         (['defender', 'wingBack'], 'leftSide'), (['defender'], 'central'), (['defender'], 'central'),
         (['midfielder', 'attackingMidfielder'], 'rightSide'),
         (['defensiveMidfielder', 'midfielder'], 'central'), (['midfielder', 'attackingMidfielder'], 'central'),
         (['midfielder', 'attackingMidfielder'], 'leftSide'), (['attacker'], 'central'), (['attacker'], 'central')]


def num(r, k):
    try:
        return int(r[k])
    except ValueError:
        return 0


def natural(r):
    if num(r, 'goalkeeper') >= 15:
        return 'G'
    d = max(num(r, 'defender'), num(r, 'wingBack'), num(r, 'sweeper'))
    m = max(num(r, 'defensiveMidfielder'), num(r, 'midfielder'), num(r, 'attackingMidfielder'))
    a = num(r, 'attacker')
    best = max(d, m, a)
    return 'A' if a == best else 'M' if m == best else 'D'


def fill(r):
    gk = natural(r) == 'G'
    attrs, filled = {}, []
    for group in (TECHNICAL, MENTAL, PHYSICAL):
        have = [num(r, k) for k in group if num(r, k) > 0]
        mean = round(sum(have) / len(have)) if have else 10
        for k in group:
            v = num(r, k)
            if v == 0:
                v = 1 if gk and group is TECHNICAL else mean
                filled.append(k)
            attrs[k] = v
    for k in GK_ONLY:
        v = num(r, k)
        if v == 0:
            v = 1 if not gk else 10
            if gk:
                filled.append(k)
        attrs[k] = v
    for k in ('leftFoot', 'rightFoot', 'dirtiness', 'injuryProneness'):
        attrs[k] = num(r, k)
    return attrs, filled


def player(r, cn):
    attrs, filled = fill(r)
    out = {'name': cn or r['name'], 'en': r['name'], 'num': num(r, 'squad_number'),
           'nat': natural(r), 'ca': num(r, 'ca'),
           'posr': {k: num(r, k) for k in POSITIONS}, 'cm': attrs}
    if filled:
        out['filled'] = filled
    return out


def suit(r, slot):
    poss, side = slot
    p = max(num(r, k) for k in poss)
    return p if side is None else min(p, num(r, side) if num(r, side) else 1)


def auto_squad(rows):
    pool = sorted([r for r in rows if num(r, 'ca') > 0], key=lambda r: -num(r, 'ca'))
    xi = []
    for slot in SLOTS:
        cand = [r for r in pool if r not in xi]
        best = max(cand, key=lambda r: (suit(r, slot) >= 15, num(r, 'ca') * suit(r, slot)))
        xi.append(best)
    outfield = [r for r in pool if r not in xi and natural(r) != 'G'][:5]
    return [(r, None) for r in xi], [(r, None) for r in outfield]


def main():
    src = sys.argv[1]
    out = sys.argv[2] if len(sys.argv) > 2 else 'prototypes/2d-match-demo/src/teams.orig.js'
    rows = list(csv.DictReader(open(src, encoding='utf-8')))
    teams = {}
    for key, cfg in SQUADS.items():
        club = [r for r in rows if r['club'] == cfg['club']]
        if cfg.get('auto'):
            xi, bench = auto_squad(club)
        else:
            byname = {r['name']: r for r in club}
            missing = [n for n, _ in cfg['xi'] + cfg['bench'] if n not in byname]
            if missing:
                sys.exit(f'{cfg["club"]}: not found in {src}: {missing}')
            xi = [(byname[n], cn) for n, cn in cfg['xi']]
            bench = [(byname[n], cn) for n, cn in cfg['bench']]
        teams[key] = {
            'name': cfg['name'], 'short': cfg['short'], 'color': cfg['color'], 'gkColor': cfg['gkColor'],
            'formation': '4-4-2', 'source': 'CM 03/04 original database',
            'players': [player(r, cn) for r, cn in xi],
            'bench': [player(r, cn) for r, cn in bench],
        }
    body = json.dumps(teams, ensure_ascii=False, indent=1)
    with open(out, 'w', encoding='utf-8') as f:
        f.write('// Generated by tools/export_demo_teams.py from the original CM 03/04 database.\n'
                '// Contains original game data: gitignored, do not commit or publish.\n'
                '// cm = the 65 original attributes (1-20); filled = attributes that were 0 in the\n'
                '// database and were estimated (the game generates them at start).\n'
                '(function (root) {\n  const TEAMS = ' + body.replace('\n', '\n  ') +
                ';\n  if (typeof module !== \'undefined\') module.exports = TEAMS;\n'
                '  else root.CM_TEAMS = TEAMS;\n})(this);\n')
    for key, t in teams.items():
        nf = sum(len(p.get('filled', [])) for p in t['players'] + t['bench'])
        print(f'{key}: {len(t["players"])}+{len(t["bench"])} players, {nf} filled attributes')
        if key == 'wolves':
            print('  XI:', ', '.join(f'{p["en"]}({p["ca"]})' for p in t['players']))
    print('written', out)


if __name__ == '__main__':
    main()
