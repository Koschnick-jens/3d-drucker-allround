# koschi-topo – Topologie-Optimierung für KoschiPrint

Docker-Dienst hinter nginx unter `/koschiprint-api/topo/` (nur mit koschi-Login, `auth_request`).
Kette: STL + Markierungen → gmsh (Tetraeder C3D10) → CalculiX + beso (BESO-Optimierung) → Aufräumen
(lose Inseln, Kantenberührungen) → Taubin-Glättung (`smooth_stl.py`) → geschlossene STL.

| Datei | Inhalt |
|---|---|
| `app.py` | HTTP-Dienst: Warteschlange (1 Auftrag zur Zeit, max. 1 je Nutzer), Status, Abbruch, Löschen nach Abholen bzw. nach 1 h |
| `pipeline.py` | Vernetzen, Lager/Kräfte/Erhalten zuordnen, CalculiX-Eingabe, beso-Konfiguration, Aufräumen |
| `smooth_stl.py` | Glatte STL aus beso-Ergebnissen (auch als FreeCAD-Makro nutzbar) |
| `beso/` | beso (LGPL-3.0), angepasst: `BESO_CONF`, numpy-2-Fix |

## Lokal testen (Mac)
```bash
brew install costerwi/homebrew-calculix/calculix-ccx gmsh
cd server/topo && TOPO_DATA=/tmp/topo-data CCX=$(ls /opt/homebrew/bin/ccx_* | head -1) python3 app.py
npm run dev   # Vite leitet /koschiprint-api/topo auf 127.0.0.1:8090 um (Benutzer „dev“)
```
Einzelner Auftrag ohne HTTP: `python3 pipeline.py <ordner mit input.stl, marks.json, params.json>`

## Einstellungen (Umgebungsvariablen)
`TOPO_CPU` (2), `TOPO_MAX_ELEMENTS` (60000), `TOPO_MAX_ITER` (90), `TOPO_TIMEOUT` (1500 s für beso),
`TOPO_TTL` (3600 s), `TOPO_MAX_QUEUE` (5), `TOPO_MAX_MB` (30).

## Deploy
`bash server/topo/deploy-topo.sh` (vom Mac): kopiert den Dienst nach `/opt/home-server/koschi-topo`,
startet ihn über die eigene `compose.yml` (die übrige Server-Konfiguration bleibt unberührt) und ergänzt
mit `nginx-topo.sh` den nginx-Block – mit Sicherung, `nginx -t`, Rücksprung und Prüfung, dass ohne Login nichts geht.
