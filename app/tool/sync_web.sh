#!/usr/bin/env bash
# Copy the built web lab into the app's assets so the app can show the same 3D lab.
#
#   npm run build            # in the repo root, makes dist/
#   app/tool/sync_web.sh     # copies what the app needs into app/assets/web/
#
# The label images and pictograms are not copied: the app already bundles them in
# assets/chemicals/, and the app's local server maps /chemicals/labels and
# /chemicals/pictograms there.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
dist="${1:-$here/../dist}"
out="$here/assets/web"
[ -f "$dist/index.html" ] || { echo "No web build at $dist: run 'npm run build' in the repo root first." >&2; exit 1; }
rm -rf "$out"
mkdir -p "$out/assets" "$out/chemicals/models"
cp "$dist/index.html" "$out/"
cp -r "$dist/assets/." "$out/assets/"
cp -r "$dist/chemicals/models/." "$out/chemicals/models/"
echo "Web lab copied into $out ($(du -sh "$out" | cut -f1))."
