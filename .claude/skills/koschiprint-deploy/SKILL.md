---
name: koschiprint-deploy
description: KoschiPrint nach koschi-tester.de ausrollen – Build, Rechtsprüfung, Gateway (Datenschutzerklärung), Topologie-Dienst und App in der richtigen Reihenfolge, mit Prüfung nach jedem Schritt. Nur auf ausdrücklichen Wunsch starten.
disable-model-invocation: true
---

# KoschiPrint ausrollen

Server: `koschi@192.168.0.158`. Alle Deploy-Skripte brauchen ssh (und teils sudo) und laufen deshalb
**im Terminal von Jens**, nicht in der Sandbox. Gib ihm jeden Befehl einzeln in einem eigenen
```bash-Block und warte auf seine Rückmeldung, bevor du zum nächsten Schritt gehst.

## 0. Ausgangslage klären
- `git status` und `git log --oneline -5`: Ist alles committet? Welcher Branch? (Deploy normalerweise von `main`.)
- Was hat sich seit dem letzten Deploy geändert? `git diff --stat <letzter-deploy>..HEAD` bzw. nach `version.json` fragen.
- Betrifft die Änderung nur die App (`src/`, `index.html`, `public/`), den Topologie-Dienst (`server/topo/`)
  oder neue Daten im Browser / Uploads / externe Dienste? Davon hängt ab, welche Schritte nötig sind.

## 1. Prüfen und bauen (hier in der Sitzung)
```bash
npx tsc --noEmit
npm run build
```
- Bei Änderungen an `server/topo/`: einen lokalen Testlauf mit `python3 server/topo/pipeline.py <ordner>` machen
  (siehe `server/topo/README.md`), mindestens aber `python3 -c "import ast; ..."` auf alle `.py`.
- Relevante Prüfskripte aus `scripts/test-*.ts` mit `npx tsx` laufen lassen.

## 2. Rechtsprüfung (Pflicht laut ~/.claude/CLAUDE.md)
Agent `recht-pruefer` einsetzen, **vor** jedem Deploy. Ihm sagen, was neu ist (Uploads, Speicher im Browser,
externe Dienste, Lizenzen). Er soll Änderungen nur vorschlagen; umsetzen tust du nach Rückfrage.
Neue Browser-Speicher, Uploads oder externe Dienste gehören in die Datenschutzerklärung in
`~/Köder-cloud/koschi-startseite/gateway-server.js` (Funktion `datenschutzPage`).

## 3. Gateway (nur wenn gateway-server.js geändert wurde)
**Achtung:** `deploy-startseite.sh` überschreibt die Server-Fassung komplett mit der lokalen Datei.
Vorher vergleichen, ob auf dem Server neuere Änderungen liegen:
```bash
ssh koschi@192.168.0.158 'cat /opt/home-server/auth-gateway/server.js' | diff - ~/Köder-cloud/koschi-startseite/gateway-server.js | head -60
```
Nur wenn der Unterschied genau unsere Änderungen sind:
```bash
bash ~/Köder-cloud/koschi-startseite/deploy-startseite.sh
```
Sonst die Server-Fassung erst lokal übernehmen und unsere Änderung darauf neu einbauen.

## 4. Topologie-Dienst (nur wenn server/topo geändert wurde oder noch nicht läuft)
```bash
bash ~/3d-tools/koschiprint/server/topo/deploy-topo.sh
```
Das Skript sichert, baut den Container `koschi-topo` und trägt nginx ein (sudo). Erwartet am Ende:
Container läuft, `/health` antwortet, „Ohne Login: 401“ (oder Weiterleitung).

## 5. App
```bash
bash ~/Downloads/koschiprint-deploy-koschi.sh
```
Nimmt `~/3d-tools/koschiprint/dist` – deshalb muss Schritt 1 vorher gelaufen sein.

## 6. Nachkontrolle
- https://koschi-tester.de/koschiprint/ angemeldet öffnen (Cmd+Shift+R), Version im Menü prüfen.
- Bei Topologie-Änderungen: Teil laden, Lager + Kraft markieren, auf „grob“ optimieren, Ergebnis abholen.
- Logs bei Problemen: `ssh koschi@192.168.0.158 'docker logs --tail=40 koschi-topo'`
- Kurz berichten: was ausgerollt wurde, Version, was geprüft wurde, was offen ist.
