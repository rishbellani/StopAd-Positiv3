#!/bin/sh
# Rebuilds the blocking rules and the downloadable zip.
set -e
cd "$(dirname "$0")"
python3 make_rules.py
tmp=$(mktemp -d)
cp -R extension "$tmp/stop-ad-positive"
rm -rf "$tmp/stop-ad-positive/_metadata"
rm -f site/stop-ad-positive.zip
out="$PWD/site/stop-ad-positive.zip"
(cd "$tmp" && zip -qr "$out" stop-ad-positive)
rm -r "$tmp"
