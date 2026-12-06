#!/bin/sh
# usage: update_journey.sh <project-dir>
#   Brings a journey project up to this plugin's template: render/ and scripts/ are replaced,
#   render/journey.js is kept. The old folders stay as render.bak-<time>/ and scripts.bak-<time>/.
#   data/, audio/, output/ and node_modules/ are not touched.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DST="$1"
[ -n "$DST" ] || { echo "usage: update_journey.sh <project-dir>"; exit 1; }
[ -f "$DST/render/app.js" ] || { echo "not a journey project (no render/app.js): $DST"; exit 1; }
[ -f "$DST/render/journey.js" ] || { echo "no render/journey.js in $DST: this project was made before the plugin. Start a new one with new_journey.sh and move the settings over."; exit 1; }
[ -d "$DST/scripts" ] || { echo "not a journey project (no scripts/): $DST"; exit 1; }
# The new files are made ready beside the old ones first, so a failed copy changes nothing.
# Every run keeps its own backup; nothing is ever deleted.
STAMP="$(date +%Y%m%d-%H%M%S)"
while [ -e "$DST/render.bak-$STAMP" ] || [ -e "$DST/scripts.bak-$STAMP" ]; do STAMP="${STAMP}x"; done
rm -rf "$DST/.update-new"
mkdir "$DST/.update-new"
cp -R "$ROOT/template/render" "$ROOT/template/scripts" "$DST/.update-new/"
cp "$DST/render/journey.js" "$DST/.update-new/render/journey.js"
mv "$DST/render" "$DST/render.bak-$STAMP"
mv "$DST/scripts" "$DST/scripts.bak-$STAMP"
mv "$DST/.update-new/render" "$DST/render"
mv "$DST/.update-new/scripts" "$DST/scripts"
rmdir "$DST/.update-new"
cp "$ROOT/template/package.json" "$ROOT/template/VERSION" "$DST/"
echo "updated $DST to template version $(cat "$ROOT/template/VERSION")"
echo "old files: render.bak-$STAMP/, scripts.bak-$STAMP/ (delete them when you no longer need them)"
