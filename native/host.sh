#!/bin/sh
# Chrome starts this with a bare environment (a node installed by nvm isn't on PATH), so
# install.mjs saves the absolute path of node in node-path, next to this file.
HERE="$(dirname "$0")"
NODE="$(cat "$HERE/node-path" 2>/dev/null || command -v node)"
exec "$NODE" "$HERE/host.mjs" "$@"
