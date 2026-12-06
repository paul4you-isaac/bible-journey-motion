#!/bin/sh
# usage: update_journey.sh <project-dir>
#   Brings a journey project up to this plugin's template: render/ and scripts/ are replaced,
#   render/journey.js is kept. The old folders stay as render.bak/ and scripts.bak/.
#   data/, audio/, output/ and node_modules/ are not touched.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DST="$1"
[ -n "$DST" ] || { echo "usage: update_journey.sh <project-dir>"; exit 1; }
[ -f "$DST/render/app.js" ] || { echo "not a journey project (no render/app.js): $DST"; exit 1; }
[ -f "$DST/render/journey.js" ] || { echo "no render/journey.js in $DST: this project was made before the plugin. Start a new one with new_journey.sh and move the settings over."; exit 1; }
[ -d "$DST/scripts" ] || { echo "not a journey project (no scripts/): $DST"; exit 1; }
rm -rf "$DST/render.bak" "$DST/scripts.bak"
mv "$DST/render" "$DST/render.bak"
mv "$DST/scripts" "$DST/scripts.bak"
cp -R "$ROOT/template/render" "$ROOT/template/scripts" "$DST/"
cp "$ROOT/template/package.json" "$ROOT/template/VERSION" "$DST/"
cp "$DST/render.bak/journey.js" "$DST/render/journey.js"
echo "updated $DST to template version $(cat "$ROOT/template/VERSION") (old files: render.bak/, scripts.bak/)"
