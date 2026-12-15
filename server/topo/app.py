"""HTTP-Dienst fuer die KoschiPrint-Topologie-Optimierung (nur Python-Standardbibliothek + numpy).

Laeuft hinter nginx unter /koschiprint-api/topo/ (Login ueber auth_request, Benutzer im Header X-Auth-User).

  POST   /jobs              {"stl": base64, "marks": {...}, "params": {...}} -> {"id", "position"}
  GET    /jobs/<id>         Status
  GET    /jobs/<id>/result.stl
  DELETE /jobs/<id>         Abbrechen bzw. sofort loeschen
  GET    /health

Datenschutz: Modelle liegen nur im Auftragsordner. Nach der Berechnung bleibt nur result.stl;
der Browser loescht den Auftrag nach dem Abholen (DELETE), spaetestens nach TOPO_TTL Sekunden
(Standard 1 Stunde) wird alles geloescht. Kein Protokoll der Inhalte.
"""
import base64
import binascii
import json
import os
import queue
import re
import shutil
import threading
import time
import traceback
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pipeline

DATA = os.environ.get("TOPO_DATA", "/data/jobs")
PORT = int(os.environ.get("TOPO_PORT", "8090"))
TTL = int(os.environ.get("TOPO_TTL", "3600"))
MAX_BODY = int(os.environ.get("TOPO_MAX_MB", "30")) * 1024 * 1024
MAX_QUEUE = int(os.environ.get("TOPO_MAX_QUEUE", "5"))
PREFIX = os.environ.get("TOPO_PREFIX", "")  # z. B. "/koschiprint-api/topo", falls nginx den Pfad nicht kuerzt

jobs = {}  # id -> dict(state, user, created, step, iteration, mass, message, result, cancel)
lock = threading.Lock()
work = queue.Queue()
ID_RE = re.compile(r"^[0-9a-f]{32}$")


def public(j, jid):
    with lock:
        pos = 0
        if j["state"] == "queued":
            pos = 1 + sum(1 for k, o in jobs.items() if o["state"] == "queued" and o["created"] < j["created"])
        return {"id": jid, "state": j["state"], "position": pos, "step": j.get("step", ""),
                "iteration": j.get("iteration", 0), "mass": j.get("mass"), "elements": j.get("elements"),
                "message": j.get("message", ""), "result": j.get("result")}


def worker():
    while True:
        jid = work.get()
        j = jobs.get(jid)
        if not j or j["state"] != "queued":
            continue
        j["state"] = "running"
        d = os.path.join(DATA, jid)

        def status(s, j=j):
            j.update({k: v for k, v in s.items() if v is not None or k == "mass"})
        try:
            j["result"] = pipeline.run_job(d, status, lambda j=j: j["cancel"])
            j["state"] = "done"
            j["step"] = "Fertig"
            for f in os.listdir(d):  # nur das Ergebnis behalten
                if f not in ("result.stl", "result.json"):
                    p = os.path.join(d, f)
                    shutil.rmtree(p, ignore_errors=True) if os.path.isdir(p) else os.remove(p)
        except pipeline.JobError as e:
            j["state"], j["message"] = "error", str(e)
        except Exception:
            traceback.print_exc()
            j["state"], j["message"] = "error", "Interner Fehler bei der Berechnung."
        if j["state"] == "error":
            shutil.rmtree(d, ignore_errors=True)


def cleaner():
    while True:
        time.sleep(60)
        now = time.time()
        with lock:
            old = [k for k, j in jobs.items() if now - j["created"] > TTL and j["state"] != "running"]
            for k in old:
                jobs.pop(k, None)
        for k in old:
            shutil.rmtree(os.path.join(DATA, k), ignore_errors=True)
        # Reste frueherer Laeufe (z. B. nach Neustart)
        for k in os.listdir(DATA):
            p = os.path.join(DATA, k)
            if k not in jobs and now - os.path.getmtime(p) > TTL:
                shutil.rmtree(p, ignore_errors=True)


class Handler(BaseHTTPRequestHandler):
    server_version = "koschi-topo"

    def log_message(self, fmt, *args):  # keine Pfade/IDs/Inhalte protokollieren
        pass

    def send(self, code, obj=None, body=None, ctype="application/json"):
        data = body if body is not None else json.dumps(obj or {}).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def route(self):
        path = self.path.split("?", 1)[0]
        if PREFIX and path.startswith(PREFIX):
            path = path[len(PREFIX):]
        return [p for p in path.split("/") if p]

    def user(self):
        return self.headers.get("X-Auth-User", "") or "anon"

    def own(self, jid):
        if not ID_RE.match(jid):
            return None
        j = jobs.get(jid)
        return j if j and j["user"] == self.user() else None

    def do_GET(self):
        r = self.route()
        if r == ["health"]:
            return self.send(200, {"ok": True, "queue": work.qsize()})
        if len(r) >= 2 and r[0] == "jobs":
            j = self.own(r[1])
            if not j:
                return self.send(404, {"error": "Auftrag nicht gefunden (abgelaufen?)."})
            if len(r) == 2:
                return self.send(200, public(j, r[1]))
            if r[2:] == ["result.stl"] and j["state"] == "done":
                p = os.path.join(DATA, r[1], "result.stl")
                return self.send(200, body=open(p, "rb").read(), ctype="model/stl")
        self.send(404, {"error": "Nicht gefunden."})

    def do_DELETE(self):
        r = self.route()
        if len(r) == 2 and r[0] == "jobs":
            j = self.own(r[1])
            if not j:
                return self.send(404, {"error": "Auftrag nicht gefunden."})
            j["cancel"] = True
            if j["state"] != "running":
                with lock:
                    jobs.pop(r[1], None)
                shutil.rmtree(os.path.join(DATA, r[1]), ignore_errors=True)
            return self.send(200, {"ok": True})
        self.send(404, {"error": "Nicht gefunden."})

    def do_POST(self):
        if self.route() != ["jobs"]:
            return self.send(404, {"error": "Nicht gefunden."})
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > MAX_BODY:
            return self.send(413, {"error": "Modell zu gross (hoechstens %d MB)." % (MAX_BODY // 1048576)})
        try:
            req = json.loads(self.rfile.read(n))
            stl = base64.b64decode(req["stl"], validate=True)
            marks, params = req["marks"], req["params"]
            if not isinstance(marks, dict) or not isinstance(params, dict):
                raise ValueError
        except (ValueError, KeyError, TypeError, binascii.Error):
            return self.send(400, {"error": "Ungueltige Anfrage."})
        user = self.user()
        with lock:
            if any(j["user"] == user and j["state"] in ("queued", "running") for j in jobs.values()):
                return self.send(429, {"error": "Es laeuft schon eine Optimierung von dir. Bitte warten oder abbrechen."})
            if sum(1 for j in jobs.values() if j["state"] == "queued") >= MAX_QUEUE:
                return self.send(503, {"error": "Gerade sind zu viele Auftraege in der Warteschlange. Bitte spaeter erneut versuchen."})
            jid = uuid.uuid4().hex
            d = os.path.join(DATA, jid)
            os.makedirs(d)
            open(os.path.join(d, "input.stl"), "wb").write(stl)
            json.dump(marks, open(os.path.join(d, "marks.json"), "w"))
            json.dump(params, open(os.path.join(d, "params.json"), "w"))
            jobs[jid] = {"state": "queued", "user": user, "created": time.time(), "cancel": False, "step": "Wartet"}
        work.put(jid)
        self.send(202, public(jobs[jid], jid))


def main():
    os.makedirs(DATA, exist_ok=True)
    threading.Thread(target=worker, daemon=True).start()
    threading.Thread(target=cleaner, daemon=True).start()
    srv = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print("koschi-topo laeuft auf Port %d" % PORT, flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
