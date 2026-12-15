#!/bin/bash
# PreToolUse (Edit|Write): Build-Ergebnis und Lockdatei nicht von Hand ändern.
#   dist/              -> entsteht nur durch „npm run build“
#   package-lock.json  -> ändert nur npm (npm install / npm ci)
root="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null)}"
f="$(python3 -c 'import json,sys; d=json.load(sys.stdin); print((d.get("tool_input") or {}).get("file_path") or "")')"
[ -n "$root" ] && [ -n "$f" ] || exit 0
case "$f" in
  "$root"/dist/*)
    echo "Gesperrt: dist/ ist das Build-Ergebnis. Quelle in src/, index.html oder public/ ändern und „npm run build“ ausführen." >&2
    exit 2 ;;
  "$root"/package-lock.json)
    echo "Gesperrt: package-lock.json nur über npm ändern (npm install <paket> bzw. npm ci)." >&2
    exit 2 ;;
esac
exit 0
