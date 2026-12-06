#!/bin/sh
# usage: [PY=python3] [BJM_WORK=dir] [BJM_SEED=dir] sh tests/make_projects.sh
#   Makes the two example projects for tests in $BJM_WORK (default /tmp/bjm-work): ur/ and nz/.
#   If they exist already, only render/ and scripts/ are copied again from the template.
#   BJM_SEED: a folder with earlier projects (<name>/data/tiles, <name>/data/osm) to copy instead of downloading.
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="${BJM_WORK:-/tmp/bjm-work}"; PY="${PY:-python3}"
mkdir -p "$WORK"
for pair in "ur ur-haran" "nz nazareth-bethlehem"; do
  set -- $pair; N="$1"; EX="$2"; D="$WORK/$N"
  if [ ! -f "$D/render/journey.js" ]; then
    sh "$ROOT/bin/new_journey.sh" "$D" "$EX"
    if [ -n "$BJM_SEED" ]; then
      for sub in tiles osm; do
        if [ -d "$BJM_SEED/$N/data/$sub" ]; then cp -R "$BJM_SEED/$N/data/$sub" "$D/data/"; fi
      done
    fi
  else
    cp "$D/render/journey.js" "$D/journey.keep"
    rm -rf "$D/render" "$D/scripts"
    cp -R "$ROOT/template/render" "$ROOT/template/scripts" "$D/"
    mv "$D/journey.keep" "$D/render/journey.js"
    if [ -f "$ROOT/template/VERSION" ]; then cp "$ROOT/template/VERSION" "$D/VERSION"; fi
  fi
  cd "$D"
  if [ ! -f data/route.json ]; then
    "$PY" scripts/fetch_tiles.py data
    if [ -f data/snap.json ] && [ ! -f data/osm/rivers.json ]; then "$PY" scripts/fetch_rivers.py data; fi
    "$PY" scripts/build_route.py data
  fi
  if [ ! -f data/timeline.json ]; then node scripts/timeline.mjs >/dev/null; fi
  cd "$ROOT"
done
echo "test projects ready in $WORK"
