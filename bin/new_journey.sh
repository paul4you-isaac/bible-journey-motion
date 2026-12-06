#!/bin/sh
# usage: new_journey.sh <project-dir> [example]
#   Creates a journey project from the template in a new or empty folder.
#   example = ur-haran (long, no nights; default) or nazareth-bethlehem (days and nights).
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DST="$1"; EX="${2:-ur-haran}"
[ -n "$DST" ] || { echo "usage: new_journey.sh <project-dir> [ur-haran|nazareth-bethlehem]"; exit 1; }
[ -d "$ROOT/examples/$EX" ] || { echo "no example: $EX (choose one of: $(ls "$ROOT/examples" | tr '\n' ' '))"; exit 1; }
if [ -e "$DST" ] && [ -n "$(ls -A "$DST" 2>/dev/null)" ]; then
  echo "refusing to write into a folder that is not empty: $DST"; exit 1
fi
mkdir -p "$DST"/data "$DST"/media "$DST"/audio/narration "$DST"/audio/music "$DST"/audio/sfx "$DST"/output "$DST"/logs
cp -R "$ROOT/template/render" "$ROOT/template/scripts" "$ROOT/template/package.json" "$ROOT/template/VERSION" "$DST/"
E="$ROOT/examples/$EX"
cp "$E/journey.js" "$DST/render/journey.js"
cp "$E/waypoints.json" "$E/area.json" "$DST/data/"
if [ -f "$E/snap.json" ]; then cp "$E/snap.json" "$DST/data/"; fi
cp "$E/lines.json" "$DST/audio/narration/lines.json"
cp "$E/music_spec.json" "$DST/audio/music/spec.json"
cat > "$DST/.gitignore" <<'GI'
node_modules/
.env
data/tiles/
data/osm/
data/dem.png
data/sat.jpg
data/*.json
!data/waypoints.json
!data/area.json
!data/snap.json
audio/**/*.mp3
audio/mix.m4a
audio/music/*.plan.json
stills/
output/
player/
player.tmp/
render.bak*/
scripts.bak*/
logs/
GI
cd "$DST"
if ! npm install --silent; then echo "npm install failed in $DST"; exit 1; fi
npx playwright install chromium >/dev/null 2>&1 || echo "! browser install failed: run  npx playwright install chromium"
python3 -c "import numpy, PIL" 2>/dev/null || echo "! this python3 has no numpy/Pillow: pip3 install numpy pillow (or use a python3 that has them)"
command -v ffmpeg >/dev/null || echo "! ffmpeg is required"
echo "project ready: $DST (example: $EX)"
