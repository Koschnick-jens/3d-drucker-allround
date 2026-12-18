#!/usr/bin/env bash
# KoschiPrint nach https://koschi-tester.de/koschiprint/ bringen.
# Vorher bauen:  cd ~/3d-tools/koschiprint && npm run build
# Dann (Mac-Terminal):  bash ~/3d-tools/koschiprint/scripts/deploy-koschi.sh
# Spielt dist/ ein (index.html, assets/, .htaccess, THIRD-PARTY-NOTICES.txt, anleitung.html, kiri/ …).
# Nur der Ordner koschiprint wird beschrieben, nichts wird gelöscht; die alte Fassung wird vorher als
# koschiprint.bak-<Zeit> gesichert. Es bleiben nur die letzten drei Sicherungen. Die Karte „KoschiPrint“ in projects.json bekommt die neue Version
# und das Vorschaubild (screenshots/koschiprint.jpg).
set -euo pipefail
SRC="${KOSCHIPRINT_DIST:-$HOME/3d-tools/koschiprint/dist}"
HOST=koschi@192.168.0.158
WEB=/var/www/koschi-tester
TS="$(date +%Y%m%d-%H%M%S)"

[ -f "$SRC/index.html" ] && [ -f "$SRC/.htaccess" ] && [ -f "$SRC/THIRD-PARTY-NOTICES.txt" ] && [ -f "$SRC/version.json" ] && ls "$SRC"/assets/*.wasm >/dev/null \
  || { echo "✗ $SRC unvollständig – erst bauen: npm run build"; exit 1; }
grep -q KoschiPrint "$SRC/index.html" || { echo "✗ $SRC ist nicht der KoschiPrint-Stand"; exit 1; }
WASM="$(basename "$(ls "$SRC"/assets/*.wasm | head -n1)")"
KP_VERSION="$(node -p "require('$SRC/version.json').version")"
KP_COMMIT="$(node -p "require('$SRC/version.json').commit")"
echo "KoschiPrint Version $KP_VERSION (Commit $KP_COMMIT)"

echo "Platz auf dem Server:"; ssh $HOST "df -h / | tail -n +2"
ssh $HOST "if [ -d $WEB/koschiprint ]; then cp -a $WEB/koschiprint $WEB/koschiprint.bak-$TS && echo 'Sicherung: $WEB/koschiprint.bak-$TS'; fi; mkdir -p $WEB/koschiprint"
# tar überträgt auch die versteckte .htaccess; löscht nichts auf dem Server
tar -C "$SRC" -czf - . | ssh $HOST "tar -xzf - -C $WEB/koschiprint && chmod -R a+rX $WEB/koschiprint"
echo "✓ hochgeladen nach $WEB/koschiprint"
# Nur die letzten drei Sicherungen behalten
ssh $HOST "cd $WEB && ls -1d koschiprint.bak-* 2>/dev/null | sort | head -n -3 | while read d; do rm -rf -- \"\$d\" && echo \"alte Sicherung gelöscht: \$d\"; done"

if [ -f "$SRC/preview.jpg" ]; then
  PREV="$(mktemp -d)/koschiprint.jpg"
  sips -Z 960 -s format jpeg "$SRC/preview.jpg" --out "$PREV" >/dev/null
  scp -q "$PREV" "$HOST:$WEB/screenshots/koschiprint.jpg"
  ssh $HOST "chmod a+r $WEB/screenshots/koschiprint.jpg"
  echo "✓ Vorschaubild aktualisiert"
fi

# Karte auf der Startseite: nur Version nachführen (bzw. anlegen, falls sie fehlt)
ssh $HOST "KP_VERSION=$(printf %q "$KP_VERSION") python3 -" <<'PY'
import json, os, shutil, time
pj = "/var/www/koschi-tester/projects.json"
v = os.environ.get("KP_VERSION") or "unbekannt"
data = json.load(open(pj, encoding="utf-8"))
items = data["projects"] if isinstance(data, dict) and "projects" in data else data
shutil.copy2(pj, pj + ".bak-" + time.strftime("%Y%m%d-%H%M%S"))
for e in items:
    if e.get("path", "").strip("/") == "koschiprint":
        e["version"] = v; print("Karte KoschiPrint: Version", v); break
else:
    items.append({"name": "KoschiPrint", "path": "/koschiprint/", "version": v,
                  "screenshot": "screenshots/koschiprint.jpg",
                  "description": "3D-Druck optimieren: Modelle prüfen, reparieren und vieles mehr – läuft im Browser."})
    print("Karte KoschiPrint eingetragen")
json.dump(data, open(pj, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
PY
ssh $HOST "chmod a+r $WEB/projects.json"

echo "---- Prüfung ----"
for u in "" "THIRD-PARTY-NOTICES.txt" "assets/$WASM"; do
  echo "/koschiprint/$u"; curl -sI "https://koschi-tester.de/koschiprint/$u" | grep -iE '^(HTTP|location)' || true
done
echo "(302 = Login-Schutz greift; nach Anmeldung erreichbar)"
echo "Fertig: KoschiPrint $KP_VERSION auf https://koschi-tester.de/koschiprint/"
