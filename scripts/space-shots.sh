#!/bin/sh
# Usage: scripts/space-shots.sh "<views>" [extra query] [suffix]. The dev server must run on port 5181.
cd "$(dirname "$0")/.." || exit 1
for view in $1; do
  node scripts/shot.mjs "http://localhost:5181/dev/space.html?view=$view&hud=0$2" ".shots/space-$view$3.png" 2500 | grep -v '^$' | head -12 | cut -c1-400 &
done
wait
