#!/bin/sh
# Registers the Auto Flow native messaging host. All the logic lives in install.mjs (Node); this
# wrapper only checks that node is available. Works in Linux, macOS and Git Bash on Windows.
# Usage: native/install.sh [--id <extension id>]... [--uninstall] [--dry-run] [user-data-dir...]
if ! command -v node >/dev/null 2>&1; then
    echo "node not found on PATH. Install Node.js (https://nodejs.org) and run this again." >&2
    exit 1
fi
exec node "$(dirname "$0")/install.mjs" "$@"
