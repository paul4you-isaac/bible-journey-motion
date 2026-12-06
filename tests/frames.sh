#!/bin/sh
# usage: sh tests/frames.sh capture <dir>          capture check frames of both test projects into <dir>/{ur,nz}/
#        sh tests/frames.sh compare <dirA> <dirB>  print PSNR per frame; exit 1 if any is under 45 dB
set -e
WORK="${BJM_WORK:-/tmp/bjm-work}"
FRAMES="240,1500,2460,4800,5300"
case "$1" in
capture)
  OUT="$2"; [ -n "$OUT" ] || { echo "usage: frames.sh capture <dir>"; exit 1; }
  mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"
  for N in ur nz; do for MODE in split integrated; do
    (cd "$WORK/$N" && node scripts/capture.mjs "$MODE" "$OUT/$N" "$FRAMES" >/dev/null)
  done; done
  echo "captured $(ls "$OUT"/ur "$OUT"/nz | grep -c jpg) frames in $OUT" ;;
compare)
  A="$2"; B="$3"; [ -d "$A" ] && [ -d "$B" ] || { echo "usage: frames.sh compare <dirA> <dirB>"; exit 1; }
  BAD=0; COUNT=0
  for N in ur nz; do for FA in "$A/$N"/*.jpg; do
    FB="$B/$N/$(basename "$FA")"
    [ -f "$FB" ] || { echo "missing $FB"; BAD=1; continue; }
    V="$(ffmpeg -hide_banner -i "$FA" -i "$FB" -lavfi psnr -f null - 2>&1 | grep -o 'average:[^ ]*' | tail -1 | cut -d: -f2)"
    echo "$N/$(basename "$FA") $V"; COUNT=$((COUNT + 1))
    if [ "$V" != "inf" ]; then
      if [ -z "$V" ] || [ "$(echo "$V < 45" | bc)" = "1" ]; then BAD=1; fi
    fi
  done; done
  echo "$COUNT files compared"
  [ "$COUNT" -gt 0 ] && [ "$BAD" = "0" ] ;;
*) echo "usage: frames.sh capture <dir> | compare <dirA> <dirB>"; exit 1 ;;
esac
