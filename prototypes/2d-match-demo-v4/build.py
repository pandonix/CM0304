"""Prepare the local retail resources, or bundle a portable demonstration."""
import argparse
import base64
import json
import mimetypes
import re
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
LOCAL = ROOT / "copy/exports/cm0304-v4"
DATA = ROOT / "copy/cm0304-4.1.0-from-iso/install/data"
RETAIL_SRC = "../../copy/exports/cm0304-v4/retail.js"


def retail_pack():
    LOCAL.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=LOCAL) as scratch:
        scratch = Path(scratch)
        csv = ROOT / "copy/exports/england-club-players-0304.csv"
        if not csv.exists():
            csv = scratch / "squad.csv"
            subprocess.run([sys.executable, "-I", ROOT / "tools/cm0304_db.py", DATA / "db", csv], check=True)
        squad = scratch / "teams.js"
        subprocess.run([sys.executable, "-I", ROOT / "tools/export_demo_teams.py", csv, squad], check=True)
        teams = squad.read_text(encoding="utf-8")

    tables = {}
    for name, length in (("angle_lookup_table", 240000), ("direction_table", 2880),
                         ("speed_direction_table", 2880), ("ball_at_feet_offsets", 14400)):
        raw = (DATA / "tables" / (name + ".mdt")).read_bytes()
        if raw[:12] != bytes.fromhex("002e006d0064007400010000") or len(raw) != length + 12:
            raise ValueError(f"运动表格式异常 {name}")
        tables[name] = base64.b64encode(raw[12:]).decode("ascii")

    def uri(path):
        return "data:" + mimetypes.guess_type(path)[0] + ";base64," + base64.b64encode(path.read_bytes()).decode("ascii")

    graphics = DATA / "graphics"
    skin = DATA / "skins/ter/graphics"
    images = {key: uri(path) for key, path in {
        "background": graphics / "backgrounds/default.jpg", "grass": graphics / "textures/grass/normal.gif",
        "lush": graphics / "textures/grass/lush.gif",
        "rail": skin / "panels/menubar_top.png", "tabs": skin / "tabs/normal_middle.png",
        "replay": graphics / "pitch/icons/replay.png", "yellow": graphics / "pitch/icons/yellow card.png",
        "red": graphics / "pitch/icons/red card.png", "offside": graphics / "pitch/icons/offside.png",
    }.items()}
    chinese_font = ROOT / "copy/CM0304-MC/data/fonts/RUSSIAN.TTF"
    if chinese_font.is_file():
        images["font"] = uri(chinese_font)
    return (teams + "\nwindow.CM_SKIN = " + json.dumps(images) + ";\n" +
            "document.getElementById('motionData').textContent = " + json.dumps(json.dumps(tables)) + ";\n")


def bundle(pack, target):
    html = (HERE / "index.html").read_text(encoding="utf-8")
    css = (HERE / "match.css").read_text(encoding="utf-8")
    html = html.replace('<link rel="stylesheet" href="match.css">', '<style>' + css + '</style>')

    def inline(match):
        src = match[1]
        code = pack if src == RETAIL_SRC else (HERE / src).read_text(encoding="utf-8")
        return "<script>\n" + code + "\n</script>"

    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(re.sub(r'<script src="([^"]+)"></script>', inline, html), encoding="utf-8")
    print(target)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--demo", action="store_true", help="仅使用公开的演示阵容和自绘草皮")
    args = parser.parse_args()
    if args.demo or not DATA.is_dir():
        bundle("", HERE / "dist/index.html")
    else:
        pack = retail_pack()
        # Read by the prototype entry point. Keep all original exports under copy/.
        with tempfile.NamedTemporaryFile(mode="w", dir=LOCAL, encoding="utf-8", delete=False) as file:
            file.write(pack)
        Path(file.name).replace(LOCAL / "retail.js")
        bundle(pack, LOCAL / "index.html")
