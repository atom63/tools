#!/usr/bin/env bash
# Makes the plates in public/materials again. See README.md. About half an hour on four cores, without a GPU.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out="$here/../../public/materials"
work=${1:?"Usage: make.sh <work folder>"}
python=${PYTHON:-python3}
mkdir -p "$work" "$out"
cd "$work"

film() { "$python" "$here/film_sim.py" "$1" "$2" 340 "$1-$2.npz" && "$python" "$here/film_light.py" "$1-$2.npz" 2000 "$1-$2.png" 24; }
tape() { "$python" "$here/tape_sim.py" "$1" 3 0 0 0 && "$python" "$here/tape_light.py" "$1" 3 2400 "t-$1.png" 24; }
light() { "$python" "$here/sheet_light.py" "sheet-$1-1.npz" "$2" "$3" "$4" 24 "$5" "$6"; }

film crumpled 2; film crumpled 3; film pulled 1; film pulled 2; film sleeve 2
"$python" "$here/film_scuffed.py"
"$python" "$here/acrylic.py"
for kind in masking kraft duct clear matte black white; do tape "$kind"; done
"$python" "$here/sheet_sim.py" vinyl 1
light vinyl shade 1600 s-v1shade.png 2 2
light vinyl gloss 1000 s-v1gloss.png 2 2
light vinyl foil 1000 s-foil.png 2 2

"$python" "$here/pack.py" "$out"
"$python" "$here/vellum.py" "$out/vellum.jpg"
"$python" "$here/wear.py" 1 "$out/wear.jpg"
"$python" "$here/wear.py" 2 "$out/wear-2.jpg"
