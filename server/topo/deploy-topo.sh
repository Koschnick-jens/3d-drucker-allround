#!/usr/bin/env bash
# MAC-TERMINAL:  bash ~/3d-tools/koschiprint/server/topo/deploy-topo.sh
# Bringt den Topologie-Dienst (CalculiX + beso) als Docker-Container auf koschi (192.168.0.158).
#  1. kopiert server/topo nach /opt/home-server/koschi-topo (alte Fassung wird vorher gesichert)
#  2. baut und startet den Container über die eigene compose.yml (die übrige Server-Konfiguration bleibt unberührt)
#  3. trägt den nginx-Block ein (fragt nach dem sudo-Passwort auf dem Server)
# Danach KoschiPrint wie gewohnt bauen und mit ~/Downloads/koschiprint-deploy-koschi.sh hochladen.
set -euo pipefail
HOST=koschi@192.168.0.158
DEST=/opt/home-server/koschi-topo
SRC="$(cd "$(dirname "$0")" && pwd)"
TS="$(date +%Y%m%d-%H%M%S)"

for f in app.py pipeline.py smooth_stl.py Dockerfile compose.yml nginx-topo.sh beso/beso_main.py; do
  [ -f "$SRC/$f" ] || { echo "✗ $SRC/$f fehlt"; exit 1; }
done

echo "Port 8090 auf dem Server:"
if ssh $HOST "ss -ltn | grep -q ':8090 ' && ! docker ps --format '{{.Names}}' | grep -qx koschi-topo"; then
  echo "✗ Port 8090 ist schon von einem anderen Dienst belegt. Bitte in compose.yml, nginx-topo.sh und hier einen freien Port wählen."; exit 1
fi
echo "  frei bzw. schon koschi-topo"

ssh $HOST "if [ -d $DEST ]; then cp -a $DEST $DEST.bak-$TS && echo 'Sicherung: $DEST.bak-$TS'; fi; mkdir -p $DEST"
tar -C "$SRC" --exclude='__pycache__' --exclude='*.pyc' -czf - . | ssh $HOST "tar -xzf - -C $DEST"
echo "✓ Dateien in $DEST"

ssh $HOST "cd $DEST && docker compose -f compose.yml up -d --build 2>&1 | tail -5"
echo "warte auf den Dienst (bis 90 s) …"
ssh $HOST "for i in \$(seq 1 45); do curl -sf http://127.0.0.1:8090/health && echo && exit 0; sleep 2; done; docker ps --filter name=koschi-topo --format '{{.Names}} {{.Status}}'; docker logs --tail=20 koschi-topo; exit 1"
echo "✓ Container läuft"

echo "nginx eintragen (sudo-Passwort auf koschi):"
ssh -t $HOST "sudo bash $DEST/nginx-topo.sh"

cat <<'TXT'

Fertig. Prüfen:
  - angemeldet https://koschi-tester.de/koschiprint/#topo öffnen, Teil laden, Lager + Kraft markieren, Optimieren
  - Logs:        ssh koschi@192.168.0.158 'docker logs --tail=40 koschi-topo'
  - Zurück:      ssh koschi@192.168.0.158 'cd /opt/home-server/koschi-topo && docker compose -f compose.yml down'
                 und in /etc/nginx/sites-available/koschi-tester.de die Sicherung .bak-<Zeit> zurückspielen
TXT
