#!/bin/bash
# PostToolUse (Edit|Write): nach Änderungen sofort prüfen.
#   src/**/*.ts           -> TypeScript-Typprüfung des ganzen Projekts (npx tsc --noEmit)
#   server/topo/**/*.py   -> Python-Syntaxprüfung der geänderten Datei (ohne __pycache__ zu schreiben)
# Exit 2 gibt die Fehler an Claude zurück, damit sie gleich behoben werden.
root="${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null)}"
f="$(python3 -c 'import json,sys; d=json.load(sys.stdin); print((d.get("tool_input") or {}).get("file_path") or "")')"
[ -n "$root" ] && [ -n "$f" ] || exit 0
cd "$root" || exit 0
case "$f" in
  "$root"/src/*.ts)
    out="$(npx --no-install tsc --noEmit 2>&1)"; rc=$?
    if [ $rc -ne 0 ]; then
      echo "TypeScript-Fehler nach Änderung an ${f#"$root"/}:" >&2
      echo "$out" | grep -v "trust settings" | head -40 >&2
      exit 2
    fi ;;
  "$root"/server/topo/*.py)
    if ! out="$(python3 -c 'import ast,sys; ast.parse(open(sys.argv[1]).read(), sys.argv[1])' "$f" 2>&1)"; then
      echo "Python-Syntaxfehler in ${f#"$root"/}:" >&2
      echo "$out" | tail -3 >&2
      exit 2
    fi ;;
esac
exit 0
