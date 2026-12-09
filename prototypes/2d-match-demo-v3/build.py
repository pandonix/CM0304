import argparse
import base64
import json
from pathlib import Path

BASE = Path(__file__).resolve().parent
SRC = BASE / 'src'
TABLES = BASE.parents[1] / 'copy/cm0304-4.1.0-from-iso/install/data/tables'
parser = argparse.ArgumentParser()
parser.add_argument('--demo', action='store_true', help='use the demonstration squads')
parser.add_argument('--output', type=Path, default=BASE / 'index.html')
args = parser.parse_args()
teams = 'teams.orig.js' if (SRC / 'teams.orig.js').exists() and not args.demo else 'teams.js'
packed = None
if TABLES.exists():
    packed = {}
    for name, count, size in [('angle_lookup_table', 120000, 2), ('direction_table', 720, 4),
                              ('speed_direction_table', 720, 4), ('ball_at_feet_offsets', 3600, 4)]:
        raw = (TABLES / (name + '.mdt')).read_bytes()
        if raw[:12] != bytes.fromhex('002e006d0064007400010000') or len(raw) != 12 + count * size:
            raise ValueError('Unexpected retail table layout: ' + name)
        packed[name] = base64.b64encode(raw[12:]).decode('ascii')
html = (SRC / 'template.html').read_text()
html = html.replace('/*MOTION_DATA*/', json.dumps(packed, separators=(',', ':')))
for key, name in [('TEAMS', teams), ('MOTION', 'motion.js'), ('ENGINE', 'engine.js'), ('SCENARIOS', 'scenarios.js'), ('APP', 'app.js')]:
    html = html.replace(f'/*{key}*/', (SRC / name).read_text())
args.output.parent.mkdir(parents=True, exist_ok=True)
args.output.write_text(html, encoding='utf-8')
print(f'{args.output} ({teams}, {"retail" if packed else "approximate"} motion tables)')
