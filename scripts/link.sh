#!/bin/sh
# Link this repo's mods and layouts into Herdr app (or unlink them with --off).
# Only symlinks are touched: a real folder or file with the same name is left alone.
set -e
repo=$(cd "$(dirname "$0")/.." && pwd)
home=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
for src in "$repo"/mods/* "$repo"/layouts/*.json; do
  [ -e "$src" ] || continue
  kind=$(basename "$(dirname "$src")"); dst="$home/$kind/$(basename "$src")"
  if [ "${1:-}" = --off ]; then [ -L "$dst" ] && rm "$dst" && echo "unlinked $kind/$(basename "$src")"; continue; fi
  if [ -e "$dst" ] && [ ! -L "$dst" ]; then echo "skip $kind/$(basename "$src"): a real one is there"; continue; fi
  ln -sfn "$src" "$dst" && echo "linked $kind/$(basename "$src")"
  [ "$kind" = mods ] && (cd "$home" && herdr-app check "mods/$(basename "$src")")
done
if [ "${1:-}" != --off ]; then
  python3 "$repo/scripts/keys.py" "$home/keys.json"
  echo "merged ranch key bindings"
fi
exit 0
