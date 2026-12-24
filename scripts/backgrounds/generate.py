"""Draws the Home header pictures into public/backgrounds/.

Each scene is our own artwork (no stock images), drawn deterministically (fixed random
seeds), in two shapes: `<id>-wide.svg` for the desktop band and `<id>-phone.svg` for the
phone hero and the picker's thumbnails. Re-run after changing scenes.py:

    python3 scripts/backgrounds/generate.py
"""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from scenes import SCENES, sign_in_lines

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "public", "backgrounds")
SHAPES = {"wide": (1440, 300), "phone": (390, 330)}

for key, _label, fn in SCENES:
    for shape, (w, h) in SHAPES.items():
        body = fn(shape, w, h)
        svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" '
               f'width="{w}" height="{h}" preserveAspectRatio="xMidYMid slice">{body}</svg>\n')
        with open(os.path.join(OUT, f"{key}-{shape}.svg"), "w") as f:
            f.write(svg)
# The sign-in brand panel's faint lines: the Sunrise one shown on screen, and the older colours that
# `--panel-lines` starts from in globals.css.
PANELS = {
    "panel-lines-sunrise": ("#3F2434", "#63304F", "#B5698F", "#B5698F"),
    "panel-lines": ("#0C2436", "#114A55", "#20D6BE", "#9BF7E7"),
}
for name, colours in PANELS.items():
    with open(os.path.join(OUT, "..", "auth", f"{name}.svg"), "w") as f:
        f.write('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 900" width="800" height="900" '
                f'preserveAspectRatio="xMidYMid slice">{sign_in_lines(800, 900, *colours)}</svg>\n')
print("drew", len(SCENES) * len(SHAPES) + len(PANELS), "files")
