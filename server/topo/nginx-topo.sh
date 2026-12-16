#!/usr/bin/env bash
# Leitet https://koschi-tester.de/koschiprint-api/topo/ an den Docker-Dienst koschi-topo (127.0.0.1:8090) weiter.
# Nur mit koschi-Login (auth_request der Seite), Benutzername geht als X-Auth-User an den Dienst.
# Sichert die nginx-Konfiguration, prüft sie, rollt bei Fehlern zurück und prüft, dass ohne Login nichts geht.
# Aufruf auf koschi:   sudo bash /opt/home-server/koschi-topo/nginx-topo.sh
set -euo pipefail
# Die Datei, die nginx wirklich liest: sites-enabled (kann ein Verweis auf sites-available oder eine eigene Kopie sein)
CONF="$(readlink -f /etc/nginx/sites-enabled/koschi-tester.de 2>/dev/null || true)"
[ -n "$CONF" ] || CONF=/etc/nginx/sites-available/koschi-tester.de
echo "Aktive nginx-Datei: $CONF"
# Alte Sicherungen aus sites-enabled/ räumen (nginx würde sie als doppelten Server lesen)
BAKDIR=/etc/nginx/koschi-backups
if ls /etc/nginx/sites-enabled/*.bak-* >/dev/null 2>&1; then
  [ "$(id -u)" = 0 ] && { mkdir -p "$BAKDIR"; mv /etc/nginx/sites-enabled/*.bak-* "$BAKDIR/"; echo "Alte Sicherungen aus sites-enabled nach $BAKDIR verschoben."; }
fi
[ "$(id -u)" = 0 ] || { echo "Bitte mit sudo starten: sudo bash $0"; exit 1; }
[ -f "$CONF" ] || { echo "$CONF nicht gefunden."; exit 1; }
if grep -q 'location /koschiprint-api/topo/' "$CONF"; then
  if nginx -T 2>/dev/null | grep -q 'location /koschiprint-api/topo/'; then echo "Schon eingetragen und aktiv – nichts zu tun."; exit 0; fi
  echo "In $CONF eingetragen, aber nginx hat es noch nicht geladen – lade neu."; nginx -t && systemctl reload nginx; exit 0
fi
grep -q 'auth_request' "$CONF" || { echo "In $CONF steht kein auth_request – ohne Login-Schutz trage ich nichts ein."; exit 1; }
TS="$(date +%Y%m%d-%H%M%S)"
# Sicherung NICHT neben die Datei legen: nginx liest alles in sites-enabled/ – eine Kopie dort wäre ein doppelter Server
mkdir -p "$BAKDIR"
BAK="$BAKDIR/$(basename "$CONF").bak-$TS"
cp -p "$CONF" "$BAK"
python3 - "$CONF" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
anchor = "    # --- Alles andere unter /auth/ (z.B. /auth/register) braucht gültige Session ---"
if s.count(anchor) != 1:
    sys.exit("Ankerstelle in der nginx-Config nicht eindeutig gefunden")
block = """    # --- KoschiPrint Topologie-Optimierung (Docker koschi-topo, nur mit Login) ---
    location /koschiprint-api/topo/ {
        auth_request_set $topo_user $upstream_http_x_auth_user;
        proxy_set_header X-Auth-User $topo_user;
        proxy_pass http://127.0.0.1:8090/;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        client_max_body_size 32m;
        proxy_request_buffering off;   # Upload nicht als Temp-Datei auf die Platte legen
        proxy_read_timeout 120s;
    }

"""
open(p, "w").write(s.replace(anchor, block + anchor))
PY
if nginx -t 2>&1 && systemctl reload nginx; then
  # Ist der Eintrag wirklich in der laufenden Konfiguration? (Die Login-Weiterleitung allein beweist das nicht.)
  if ! nginx -T 2>/dev/null | grep -q 'location /koschiprint-api/topo/'; then
    echo "✗ nginx hat den Eintrag nicht übernommen (falsche Datei?) – nehme die Änderung zurück."
    cp -p "$BAK" "$CONF"; nginx -t && systemctl reload nginx
    exit 1
  fi
  code="$(curl -sk -o /dev/null -w '%{http_code}' -H 'Host: koschi-tester.de' https://127.0.0.1/koschiprint-api/topo/health)"
  if [ "$code" = 200 ]; then
    echo "✗ /koschiprint-api/topo/ ist OHNE Login erreichbar – nehme die Änderung zurück."
    cp -p "$BAK" "$CONF"; nginx -t && systemctl reload nginx
    exit 1
  fi
  echo "✓ eingetragen und nginx neu geladen (Sicherung: $BAK)"
  echo "  Ohne Login: $code (erwartet 401 oder Weiterleitung zum Login)"
else
  cp -p "$BAK" "$CONF"; nginx -t || true
  echo "✗ nginx-Prüfung fehlgeschlagen – alte Konfiguration wiederhergestellt."
  exit 1
fi
