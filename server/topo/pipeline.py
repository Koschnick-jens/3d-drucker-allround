"""Topologie-Optimierung fuer KoschiPrint: STL + Markierungen -> gmsh -> CalculiX/beso -> glatte STL.

Ablauf je Auftrag (alles im Auftragsordner, keine Leerzeichen im Pfad):
  1. input.stl (Dreiecksreihenfolge wie im Browser) und Markierungen lesen
  2. gmsh: Tetraedernetz C3D10 (mesh.inp)
  3. Markierte Flaechen den Netzflaechen zuordnen:
       fest  -> *BOUNDARY (alle Freiheitsgrade)
       Kraft -> *CLOAD, flaechengewichtet auf die Kantenmittelknoten (konsistent fuer C3D10)
       erhalten, fest, Kraft -> Elemente in der Naehe kommen in den nicht optimierten Bereich "keep"
  4. beso (CalculiX) optimiert den Bereich "design"
  5. smooth_stl: glatte, geschlossene STL der verbleibenden Elemente
"""
import json
import math
import os
import re
import signal
import struct
import subprocess
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import smooth_stl  # noqa: E402

CCX = os.environ.get("CCX", "ccx")
GMSH = os.environ.get("GMSH", "gmsh")
PYTHON = os.environ.get("PYTHON", sys.executable)
CPU = int(os.environ.get("TOPO_CPU", "2"))
MAX_ELEMENTS = int(os.environ.get("TOPO_MAX_ELEMENTS", "60000"))
MAX_ITER = int(os.environ.get("TOPO_MAX_ITER", "90"))

# Werkstoffe (FDM-Richtwerte, mm/N/MPa). Zulaessige Spannung mit Sicherheit ca. 2.
MATERIALS = {
    "pla": ("PLA", 3500.0, 0.35, 25.0),
    "petg": ("PETG", 2100.0, 0.38, 20.0),
    "abs": ("ABS", 2200.0, 0.35, 18.0),
    "asa": ("ASA", 2200.0, 0.35, 18.0),
    "pa": ("PA (Nylon)", 1800.0, 0.39, 22.0),
    "pacf": ("PA-CF", 5500.0, 0.35, 35.0),
    "placf": ("PLA-CF", 5000.0, 0.35, 25.0),
    "pctg": ("PCTG", 2000.0, 0.38, 20.0),
}
def _keep_zone():
    try:
        return min(3.0, max(0.1, float(os.environ.get("TOPO_KEEP_ZONE", "0.5"))))
    except ValueError:
        return 0.5


KEEP_ZONE = _keep_zone()  # Schutzstreifen um markierte Flaechen, in Elementgroessen
RESOLUTION = {"grob": 28.0, "mittel": 40.0, "fein": 55.0}  # Teile der Bauteildiagonale


class JobError(Exception):
    """Fehler mit einer Meldung, die der Nutzer verstehen soll."""


# ---------------------------------------------------------------- Eingaben
def read_stl(path):
    data = open(path, "rb").read()
    if len(data) < 84:
        raise JobError("Die STL-Datei ist leer oder beschaedigt.")
    n = struct.unpack("<I", data[80:84])[0]
    if 84 + 50 * n != len(data):
        raise JobError("Nur binaere STL-Dateien werden angenommen.")
    if n > int(os.environ.get("TOPO_MAX_TRIS", "400000")):
        raise JobError("Das Modell hat zu viele Dreiecke (%d). Bitte vorher vereinfachen." % n)
    arr = np.frombuffer(data, dtype=np.dtype([("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")]), count=n, offset=84)
    return arr["v"].astype(np.float64)  # (n, 3, 3)


def validate(params, marks, n_tris):
    def tri_list(x):
        if not isinstance(x, list) or not all(isinstance(t, int) and 0 <= t < n_tris for t in x):
            raise JobError("Ungueltige Markierung.")
        return sorted(set(x))
    def ring_list(x):
        # Unterlegscheiben-Ringe: [Mitte xyz, Achse xyz, Innenradius, Aussenradius]
        if x is None:
            return []
        if not isinstance(x, list) or len(x) > 64 or not all(
                isinstance(r, list) and len(r) == 8 and all(isinstance(v, (int, float)) and math.isfinite(v) for v in r)
                and 0 <= r[6] < r[7] <= 1e4 and math.sqrt(r[3] ** 2 + r[4] ** 2 + r[5] ** 2) > 1e-6 for r in x):
            raise JobError("Ungueltige Markierung.")
        return [[float(v) for v in r] for r in x]
    keep = tri_list(marks.get("keep", []))
    fixed = tri_list(marks.get("fixed", []))
    fixed_rings = ring_list(marks.get("fixedRings"))
    loads = []
    for ld in marks.get("loads", []):
        f = ld.get("force")
        if not (isinstance(f, list) and len(f) == 3 and all(isinstance(v, (int, float)) and math.isfinite(v) for v in f)):
            raise JobError("Ungueltige Kraft.")
        if math.sqrt(sum(v * v for v in f)) > 1e6:
            raise JobError("Kraft zu gross (hoechstens 1 000 000 N).")
        loads.append({"tris": tri_list(ld.get("tris", [])), "force": [float(v) for v in f], "rings": ring_list(ld.get("rings"))})
    if not fixed:
        raise JobError("Bitte mindestens eine Flaeche als fest (Lager) markieren.")
    if not any(ld["tris"] and any(ld["force"]) for ld in loads):
        raise JobError("Bitte mindestens eine Flaeche mit einer Kraft markieren.")
    mat = params.get("material", "pla")
    if mat not in MATERIALS:
        raise JobError("Unbekannter Werkstoff.")
    res = params.get("resolution", "mittel")
    if res not in RESOLUTION:
        raise JobError("Unbekannte Aufloesung.")
    mass = float(params.get("massRatio", 0.4))
    if not 0.1 <= mass <= 0.9:
        raise JobError("Zielmasse muss zwischen 10 und 90 % liegen.")
    smooth = int(params.get("smooth", 20))
    if not 0 <= smooth <= 100:
        raise JobError("Glaettung muss zwischen 0 und 100 liegen.")
    return {"keep": keep, "fixed": fixed, "fixedRings": fixed_rings, "loads": loads}, {"material": mat, "resolution": res, "massRatio": mass, "smooth": smooth}


# ---------------------------------------------------------------- Prozesse
def run(cmd, cwd, log, timeout, env=None, cancel=None):
    """Startet ein Programm als eigene Prozessgruppe, damit Abbruch und Zeitlimit alles beenden."""
    with open(log, "a") as lf:
        p = subprocess.Popen(cmd, cwd=cwd, stdout=lf, stderr=subprocess.STDOUT, env=env, start_new_session=True)
        try:
            waited = 0.0
            while True:
                try:
                    p.wait(timeout=1.0)
                    break
                except subprocess.TimeoutExpired:
                    waited += 1.0
                    if waited > timeout or (cancel and cancel()):
                        os.killpg(p.pid, signal.SIGKILL)
                        p.wait()
                        raise JobError("Abgebrochen." if cancel and cancel() else "Zeitlimit ueberschritten.")
        finally:
            if p.poll() is None:
                os.killpg(p.pid, signal.SIGKILL)
    # Vom System beendet (SIGKILL = meist Speichergrenze des Containers erreicht)
    if p.returncode in (-9, 137):
        raise JobError("Zu wenig Arbeitsspeicher auf dem Server fuer diese Aufloesung. Bitte mit Aufloesung \"grob\" erneut versuchen.")
    return p.returncode


# ---------------------------------------------------------------- Vernetzen
def mesh_part(job, tris, resolution, log, cancel):
    lo, hi = tris.reshape(-1, 3).min(0), tris.reshape(-1, 3).max(0)
    diag = float(np.linalg.norm(hi - lo))
    if diag <= 0:
        raise JobError("Das Modell hat keine Ausdehnung.")
    h = diag / RESOLUTION[resolution]
    opts = ("Mesh.MeshSizeMax = %g;\n"
            "Mesh.MeshSizeMin = %g;\n"
            "Mesh.MeshSizeFromCurvature = 0;\n"
            "Mesh.ElementOrder = 2;\n"
            "Mesh.SecondOrderLinear = 1;\n"
            "Mesh.Optimize = 1;\n"
            "Mesh.SaveAll = 0;\n" % (h, h / 3.0))
    body = ("Surface Loop(1) = Surface{:};\n"
            "Volume(1) = {1};\n"
            'Physical Volume("part") = {1};\n')
    # 1. Versuch: Oberflaeche neu vernetzen (gleichmaessige Elemente).
    # 2. Versuch: Dreiecke der STL unveraendert als Rand nehmen. Hilft, wenn die
    #    Neuvernetzung an duennen Splittern oder fast gleichen Flaechen scheitert.
    variants = [("mesh.geo", 'Merge "input.stl";\nClassifySurfaces{40*Pi/180, 1, 1, Pi};\nCreateGeometry;\n'),
                ("mesh-direkt.geo", 'Merge "input.stl";\n')]
    out = os.path.join(job, "mesh.inp")
    for name, head in variants:
        with open(os.path.join(job, name), "w") as f:
            f.write(head + body + opts)
        if os.path.exists(out):
            os.remove(out)
        rc = run([GMSH, "-3", name, "-format", "inp", "-o", "mesh.inp", "-nt", str(CPU)], job, log, 600, cancel=cancel)
        if rc == 0 and os.path.exists(out) and os.path.getsize(out) > 0 and read_mesh_inp(out)[1].size:
            break
        with open(log, "a") as lf:
            lf.write("\n[pipeline] Vernetzung mit %s fehlgeschlagen (rc=%s)\n" % (name, rc))
    if rc != 0 or not os.path.exists(out):
        raise JobError("Das Modell liess sich nicht vernetzen. Meist liegen Flaechen ohne Dicke oder sich ueberschneidende Flaechen im Modell (oft an Bohrungen). Vorher „Pruefen & Reparieren“ nutzen oder das Teil im CAD neu exportieren.")
    nodes, elems = read_mesh_inp(os.path.join(job, "mesh.inp"))
    elems = drop_flat_elements(nodes, elems, h, log)
    if len(elems) == 0:
        raise JobError("gmsh hat kein Volumennetz erzeugt. Ist das Modell geschlossen (wasserdicht)?")
    if len(elems) > MAX_ELEMENTS:
        raise JobError("Zu viele Elemente (%d). Bitte eine groebere Aufloesung waehlen." % len(elems))
    return nodes, elems, h


def drop_flat_elements(nodes, elems, h, log):
    """Entfernt Tetraeder ohne Volumen (aus sehr schmalen STL-Dreiecken am Rand).
    CalculiX bricht an ihnen mit "nonpositive jacobian" ab; tragen koennen sie nichts."""
    if len(elems) == 0:
        return elems
    xyz = lambda k: np.array([nodes[int(n)] for n in elems[:, k]])
    a, b, c, d = xyz(0), xyz(1), xyz(2), xyz(3)
    vol = np.einsum("ij,ij->i", b - a, np.cross(c - a, d - a)) / 6.0
    ok = vol > 1e-6 * h ** 3
    if not ok.all():
        with open(log, "a") as lf:
            lf.write("\n[pipeline] %d flache Elemente entfernt\n" % int((~ok).sum()))
    return elems[ok]


def read_mesh_inp(path):
    ids, coords, elems = [], [], []
    mode = None
    for line in open(path):
        s = line.strip()
        if not s or s.startswith("**"):
            continue
        if s.startswith("*"):
            key = s.upper()
            if key.startswith("*NODE"):
                mode = "n"
            elif key.startswith("*ELEMENT") and "C3D10" in key:
                mode = "e"
            else:
                mode = None
            continue
        v = [x for x in s.split(",") if x.strip()]
        if mode == "n":
            ids.append(int(v[0]))
            coords.append([float(v[1]), float(v[2]), float(v[3])])
        elif mode == "e":
            elems.append([int(x) for x in v[1:11]])
    nodes = dict(zip(ids, coords))
    return nodes, np.array(elems, dtype=np.int64).reshape(-1, 10)


# ---------------------------------------------------------------- Zuordnung
# C3D10: Ecken 0-3, Kantenmitten 4:(0,1) 5:(1,2) 6:(2,0) 7:(0,3) 8:(1,3) 9:(2,3)
TET_FACES = [((0, 1, 2), (4, 5, 6)), ((0, 1, 3), (4, 8, 7)), ((1, 2, 3), (5, 9, 8)), ((0, 2, 3), (6, 9, 7))]


def boundary_faces(elems):
    """Aussenflaechen: (Element, Ecken, Mittelknoten) jeder Flaeche, die nur einmal vorkommt."""
    seen = {}
    for e, el in enumerate(elems):
        for corners, mids in TET_FACES:
            c = tuple(int(el[i]) for i in corners)
            key = tuple(sorted(c))
            if key in seen:
                seen[key] = None
            else:
                seen[key] = (e, c, tuple(int(el[i]) for i in mids))
    return [v for v in seen.values() if v is not None]


def _seg_dist(p, a, b):
    ab = b - a
    t = np.clip(np.einsum("ij,ij->i", p - a, ab) / np.maximum(np.einsum("ij,ij->i", ab, ab), 1e-30), 0.0, 1.0)
    return np.linalg.norm(p - (a + ab * t[:, None]), axis=1)


def point_tri_dist(p, tri):
    """Abstand eines Punktes p (3,) zu Dreiecken tri (m,3,3)."""
    a, b, c = tri[:, 0], tri[:, 1], tri[:, 2]
    P = np.broadcast_to(p, a.shape)
    n = np.cross(b - a, c - a)
    nn = np.linalg.norm(n, axis=1)
    nu = n / np.maximum(nn, 1e-30)[:, None]
    d = np.einsum("ij,ij->i", P - a, nu)
    q = P - nu * d[:, None]
    inside = ((np.einsum("ij,ij->i", np.cross(b - a, q - a), n) >= 0)
              & (np.einsum("ij,ij->i", np.cross(c - b, q - b), n) >= 0)
              & (np.einsum("ij,ij->i", np.cross(a - c, q - c), n) >= 0) & (nn > 1e-30))
    edge = np.minimum(np.minimum(_seg_dist(P, a, b), _seg_dist(P, b, c)), _seg_dist(P, c, a))
    return np.where(inside, np.abs(d), edge)


def nearest_tri(points, tris, cell):
    """Index des naechsten STL-Dreiecks je Punkt (echter Punkt-Dreieck-Abstand, Gitter-Suche)."""
    lo = np.floor(tris.min(axis=1) / cell).astype(np.int64)
    hi = np.floor(tris.max(axis=1) / cell).astype(np.int64)
    grid = {}
    for i in range(len(tris)):
        for x in range(lo[i, 0], hi[i, 0] + 1):
            for y in range(lo[i, 1], hi[i, 1] + 1):
                for z in range(lo[i, 2], hi[i, 2] + 1):
                    grid.setdefault((x, y, z), []).append(i)
    out = np.empty(len(points), dtype=np.int64)
    for j, p in enumerate(points):
        k0 = np.floor(p / cell).astype(np.int64)
        cand = set()
        r = 0
        while not cand and r < 50:
            for dx in range(-r, r + 1):
                for dy in range(-r, r + 1):
                    for dz in range(-r, r + 1):
                        if max(abs(dx), abs(dy), abs(dz)) == r:
                            cand.update(grid.get((k0[0] + dx, k0[1] + dy, k0[2] + dz), ()))
            r += 1
        for dx in range(-r, r + 1):  # einen Ring weiter, damit nichts Naeheres fehlt
            for dy in range(-r, r + 1):
                for dz in range(-r, r + 1):
                    if max(abs(dx), abs(dy), abs(dz)) == r:
                        cand.update(grid.get((k0[0] + dx, k0[1] + dy, k0[2] + dz), ()))
        c = np.fromiter(cand, dtype=np.int64)
        out[j] = c[int(np.argmin(point_tri_dist(p, tris[c])))] if len(c) else -1
    return out


def build_model(job, tris, marks, params, nodes, elems, h):
    faces = boundary_faces(elems)
    xyz = lambda n: nodes[n]
    centers = np.array([np.mean([xyz(n) for n in f[1]], axis=0) for f in faces])
    owner = nearest_tri(centers, tris, max(h, 1e-6))

    tag = np.zeros(len(tris), dtype=np.int64)  # 0 frei, 1 erhalten, 2..: Kraft k, -1 fest
    for t in marks["keep"]:
        tag[t] = 1
    for k, ld in enumerate(marks["loads"]):
        for t in ld["tris"]:
            tag[t] = 2 + k
    for t in marks["fixed"]:
        tag[t] = -1

    # Ringe (Unterlegscheiben um Bohrungen): Randflaechen auf der Muendungsebene im Ring, quer zur Achse
    face_tag = np.array([tag[t] if t >= 0 else 0 for t in owner], dtype=np.int64)
    ring_sets = [(-1, marks.get("fixedRings", []))] + [(2 + k, ld.get("rings", [])) for k, ld in enumerate(marks["loads"])]
    if any(r for _, r in ring_sets):
        normals = []
        for f in faces:
            a, b, c = (np.array(xyz(n)) for n in f[1])
            nv = np.cross(b - a, c - a)
            normals.append(nv / (np.linalg.norm(nv) or 1.0))
        normals = np.array(normals)
        for g, rings in ring_sets:
            for r in rings:
                cen, ax = np.array(r[:3]), np.array(r[3:6]) / np.linalg.norm(r[3:6])
                d = centers - cen
                along = d @ ax
                radial = np.linalg.norm(d - np.outer(along, ax), axis=1)
                hit = (np.abs(along) < 0.35 * h) & (radial >= 0.9 * r[6]) & (radial <= r[7]) & (np.abs(normals @ ax) > 0.9)
                face_tag[hit] = np.where(face_tag[hit] == -1, -1, g)

    fixed_nodes, keep_seed = set(), []
    load_faces = [[] for _ in marks["loads"]]
    for f, g in zip(faces, face_tag):
        if g == 0:
            continue
        keep_seed.append(f[0])
        if g == -1:
            fixed_nodes.update(f[1] + f[2])
        elif g >= 2:
            load_faces[g - 2].append(f)
    if not fixed_nodes:
        raise JobError("Die Lagerflaeche wurde im Netz nicht gefunden. Bitte eine groessere Flaeche markieren.")

    # Kraefte: Flaechenlast, konsistent fuer quadratische Dreiecke (Ecken 0, Kantenmitten je A/3)
    cload = {}
    for ld, fl in zip(marks["loads"], load_faces):
        if not fl:
            raise JobError("Eine Kraftflaeche wurde im Netz nicht gefunden. Bitte eine groessere Flaeche markieren.")
        areas = []
        for _, c, _m in fl:
            a, b, d = (np.array(xyz(n)) for n in c)
            areas.append(0.5 * np.linalg.norm(np.cross(b - a, d - a)))
        total = sum(areas)
        for (_, c, mids), a in zip(fl, areas):
            for n in mids:
                v = cload.setdefault(n, [0.0, 0.0, 0.0])
                for i in range(3):
                    v[i] += ld["force"][i] * a / total / 3.0
    # Erhaltene Bereiche: Elemente an markierten Flaechen und alle Elemente innerhalb KEEP_ZONE * h davon.
    # Frueher 1,5 h: bei schlanken Teilen (z. B. Fachwerkstreben) war damit fast alles geschuetzt.
    cen_el = np.array([np.mean([xyz(int(n)) for n in el[:4]], axis=0) for el in elems])
    keep = np.zeros(len(elems), dtype=bool)
    keep[list(set(keep_seed))] = True
    seeds = cen_el[keep]
    if len(seeds):
        cell = KEEP_ZONE * h
        grid = {}
        for i, k in enumerate(map(tuple, np.floor(seeds / cell).astype(np.int64))):
            grid.setdefault(k, []).append(i)
        for e, p in enumerate(cen_el):
            if keep[e]:
                continue
            k0 = np.floor(p / cell).astype(np.int64)
            cand = [i for dx in (-1, 0, 1) for dy in (-1, 0, 1) for dz in (-1, 0, 1)
                    for i in grid.get((k0[0] + dx, k0[1] + dy, k0[2] + dz), ())]
            if cand and np.min(np.linalg.norm(seeds[cand] - p, axis=1)) <= cell:
                keep[e] = True
    if keep.all():
        raise JobError("Alles ist als erhalten markiert – es bleibt nichts zum Optimieren.")

    name, E, nu, _ = MATERIALS[params["material"]]
    with open(os.path.join(job, "model.inp"), "w") as f:
        f.write("** KoschiPrint Topologie-Optimierung, Einheiten mm N MPa\n*NODE, NSET=Nall\n")
        for n in sorted(nodes):
            x, y, z = nodes[n]
            f.write("%d, %.6e, %.6e, %.6e\n" % (n, x, y, z))
        for setname, mask in (("design", ~keep), ("keep", keep)):
            if not mask.any():
                continue
            f.write("*ELEMENT, TYPE=C3D10, ELSET=%s\n" % setname)
            for e in np.nonzero(mask)[0]:
                f.write("%d, %s\n" % (e + 1, ", ".join(str(int(n)) for n in elems[e])))
        f.write("*ELSET, ELSET=Eall\n%s\n" % ("design, keep" if keep.any() else "design"))
        f.write("*NSET, NSET=fixed\n")
        fx = sorted(fixed_nodes)
        for i in range(0, len(fx), 10):
            f.write(", ".join(map(str, fx[i:i + 10])) + "\n")
        f.write("*MATERIAL, NAME=mat\n*ELASTIC\n%g, %g\n" % (E, nu))
        f.write("*SOLID SECTION, ELSET=design, MATERIAL=mat\n")
        if keep.any():
            f.write("*SOLID SECTION, ELSET=keep, MATERIAL=mat\n")
        f.write("*STEP\n*STATIC\n*BOUNDARY\nfixed, 1, 3\n*CLOAD\n")
        for n in sorted(cload):
            for i in range(3):
                if cload[n][i] != 0.0:
                    f.write("%d, %d, %.6e\n" % (n, i + 1, cload[n][i]))
        f.write("*NODE FILE\nU\n*EL FILE\nS\n*EL PRINT, ELSET=Eall\nS\n*END STEP\n")
    return {"elements": int(len(elems)), "keep": int(keep.sum()), "fixedNodes": len(fixed_nodes), "material": name}


# ---------------------------------------------------------------- beso
def write_beso_conf(job, params, n_design=0):
    name, E, nu, sigma = MATERIALS[params["material"]]
    void = "*ELASTIC\\n%g, %g" % (E * 1e-6, nu)
    full = "*ELASTIC\\n%g, %g" % (E, nu)
    conf = os.path.join(job, "beso_conf.py")
    with open(conf, "w") as f:
        f.write('path = %r\npath_calculix = %r\nfile_name = "model.inp"\n' % (job, CCX))
        for dn, opt in (("design", True), ("keep", False)):
            f.write('domain_optimized[%r] = %r\n' % (dn, opt))
            f.write('domain_density[%r] = [1e-6, 1]\n' % dn)
            f.write('domain_thickness[%r] = [1.0, 1.0]\n' % dn)
            f.write('domain_offset[%r] = 0.0\n' % dn)
            f.write('domain_orientation[%r] = []\n' % dn)
            # Spannung nur im optimierten Bereich begrenzen: an Lager- und Kraftraendern (im Bereich "keep")
            # gibt es Spannungsspitzen (Singularitaeten), die sonst die ganze Optimierung einfrieren.
            lim = sigma if opt else 1e9
            f.write('domain_FI[%r] = [[("stress_von_Mises", %g)], [("stress_von_Mises", %g)]]\n' % (dn, lim, lim))
            f.write('domain_material[%r] = ["%s", "%s"]\n' % (dn, void, full))
            f.write('domain_same_state[%r] = False\n' % dn)
        f.write("mass_goal_ratio = %g\n" % params["massRatio"])
        f.write('filter_list = [["simple", "auto"]]\n')
        f.write('optimization_base = "stiffness"\n')
        f.write("cpu_cores = %d\n" % CPU)
        f.write("iterations_limit = %d\n" % MAX_ITER)
        f.write("compensate_state_filter = True\n")
        f.write("mass_removal_ratio = 0.04\n")
        f.write("mass_addition_ratio = 0.015\n")
        # Mittelwert je Element statt Spitzenwert, und einzelne Spannungsspitzen dulden (1 % der Elemente)
        f.write('reference_value = "average"\n')
        f.write("tolerance = 3e-3\n")
        f.write("FI_violated_tolerance = %d\n" % max(5, n_design // 100))
        f.write("save_iteration_results = 0\n")
        f.write('save_resulting_format = "inp"\n')
    return conf


def beso_masses(job):
    """Masse zu Beginn und am Ende aus der beso-Tabelle (model.log)."""
    rows = []
    try:
        for line in open(os.path.join(job, "model.log")):
            v = line.split()
            if len(v) > 2 and v[0].isdigit():
                try:
                    rows.append(float(v[1]))
                except ValueError:
                    pass
    except OSError:
        pass
    return (rows[0], rows[-1]) if rows else (None, None)


def beso_progress(job):
    """Iteration und aktuelle Masse aus dem beso-Protokoll."""
    path = os.path.join(job, "job.log")
    it, mass = 0, None
    try:
        for line in open(path):
            m = re.search(r"new iteration number (\d+)", line)
            if m:
                it = int(m.group(1))
            m = re.search(r"^mass = ([0-9.eE+-]+)", line.strip())
            if m:
                mass = float(m.group(1))
    except OSError:
        pass
    return it, mass


def _read_state(path):
    head, elems, etype = [], [], "C3D10"
    in_el = False
    for line in open(path):
        if line.upper().startswith("*ELEMENT"):
            in_el = True
            m = re.search(r"TYPE\s*=\s*(\w+)", line, re.I)
            etype = m.group(1) if m else etype
            continue
        if in_el:
            v = [int(x) for x in line.split(",") if x.strip()]
            if v:
                elems.append(v)
        else:
            head.append(line)
    return head, etype, elems


def _write_state(path, head, etype, elems, setname):
    with open(path, "w") as f:
        f.writelines(head)
        if elems:
            f.write("*ELEMENT, TYPE=%s, ELSET=%s\n" % (etype, setname))
            for v in elems:
                f.write(", ".join(map(str, v)) + "\n")


def clean_states(job, files):
    """Ergebnis druckbar machen: Kanten, an denen sich Bereiche nur beruehren, auffuellen und
    lose Inseln ohne Verbindung zum Lager entfernen. Arbeitet auf fileNNN_state0/1.inp."""
    f1 = [f for f in files if f.endswith("_state1.inp")]
    if len(f1) != 1:
        return {}
    f0 = f1[0].replace("_state1.inp", "_state0.inp")
    head1, etype, full = _read_state(f1[0])
    head0, _t, void = _read_state(f0) if os.path.exists(f0) else (head1, etype, [])
    fixed = set()
    mode = False
    for line in open(os.path.join(job, "model.inp")):
        if line.startswith("*"):
            mode = line.upper().startswith("*NSET, NSET=FIXED")
            continue
        if mode:
            fixed.update(int(x) for x in line.split(",") if x.strip())
    node_lines = {}  # beso schreibt je Datei nur die benutzten Knoten; nach dem Umsortieren brauchen beide alle
    for line in head1 + head0:
        v = line.split(",", 1)
        if not line.startswith("*") and len(v) == 2 and v[0].strip().isdigit():
            node_lines[int(v[0])] = line
    head1 = head0 = ["*NODE\n"] + [node_lines[k] for k in sorted(node_lines)]
    full = {v[0]: v[1:] for v in full}
    void = {v[0]: v[1:] for v in void}
    filled = removed = 0
    for _ in range(8):
        # Inseln ohne Lager entfernen
        face_owner = {}
        for e, n in full.items():
            for corners, _m in TET_FACES:
                face_owner.setdefault(tuple(sorted(n[i] for i in corners)), []).append(e)
        parent = {e: e for e in full}

        def find(x):
            while parent[x] != x:
                parent[x] = parent[parent[x]]
                x = parent[x]
            return x
        for owners in face_owner.values():
            if len(owners) == 2:
                parent[find(owners[0])] = find(owners[1])
        anchored = {find(e) for e, n in full.items() if fixed.intersection(n)}
        for e in [e for e in full if find(e) not in anchored]:
            void[e] = full.pop(e)
            removed += 1
        # Kanten, die von mehr als zwei Aussenflaechen genutzt werden, auffuellen
        edge_use = {}
        for key, owners in face_owner.items():
            if len(owners) == 1 and owners[0] in full:
                for a, b in ((key[0], key[1]), (key[1], key[2]), (key[0], key[2])):
                    edge_use[(a, b)] = edge_use.get((a, b), 0) + 1
        bad = {k for k, c in edge_use.items() if c > 2}
        if not bad:
            break
        for e in list(void):
            c = void[e][:4]
            if any(a in c and b in c for a, b in bad):
                full[e] = void.pop(e)
                filled += 1
    _write_state(f1[0], head1, etype, [[e] + n for e, n in sorted(full.items())], "state1")
    _write_state(f0, head0, etype, [[e] + n for e, n in sorted(void.items())], "state0")
    return {"filled": filled, "removedIslands": removed}


def run_job(job, status, cancel):
    """status(dict) meldet Fortschritt, cancel() -> True bricht ab. Ergebnis: result.stl, result.json."""
    log = os.path.join(job, "job.log")
    marks = json.load(open(os.path.join(job, "marks.json")))
    params = json.load(open(os.path.join(job, "params.json")))
    status({"step": "Modell lesen"})
    tris = read_stl(os.path.join(job, "input.stl"))
    marks, params = validate(params, marks, len(tris))

    status({"step": "Vernetzen (gmsh)"})
    nodes, elems, h = mesh_part(job, tris, params["resolution"], log, cancel)
    status({"step": "Lager, Kraefte und erhaltene Bereiche zuordnen"})
    info = build_model(job, tris, marks, params, nodes, elems, h)

    status({"step": "Optimieren (CalculiX + beso)", "elements": info["elements"]})
    conf = write_beso_conf(job, params, info["elements"] - info["keep"])
    env = dict(os.environ, BESO_CONF=conf, MPLBACKEND="Agg", PYTHONUNBUFFERED="1", MPLCONFIGDIR=os.path.join(job, ".mpl"),
               OMP_NUM_THREADS=str(CPU), CCX_NPROC_EQUATION_SOLVER=str(CPU))
    import threading
    done = threading.Event()

    def watch():
        while not done.wait(2.0):
            it, mass = beso_progress(job)
            status({"iteration": it, "mass": mass})
    w = threading.Thread(target=watch, daemon=True)
    w.start()
    try:
        rc = run([PYTHON, os.path.join(HERE, "beso", "beso_main.py")], job, log,
                 int(os.environ.get("TOPO_TIMEOUT", "1500")), env=env, cancel=cancel)
    finally:
        done.set()
    files = smooth_stl.latest_state_files(job)
    if rc != 0 or not files:
        raise JobError("Die Optimierung ist fehlgeschlagen. Oft hilft: Kraft kleiner, Lagerflaeche groesser oder groebere Aufloesung.")

    status({"step": "Glaetten und STL erzeugen"})
    info["cleanup"] = clean_states(job, files)
    out, triangles, _kind, n_el = smooth_stl.make_stl(files, os.path.join(job, "result.stl"), params["smooth"], None, True)
    it, mass = beso_progress(job)
    m0, m1 = beso_masses(job)
    if m0:
        info["achievedMass"] = round(m1 / m0, 3)
    info.update({"iterations": it, "resultElements": n_el, "triangles": len(triangles), "massRatio": params["massRatio"]})
    json.dump(info, open(os.path.join(job, "result.json"), "w"))
    return info


if __name__ == "__main__":
    # Lokaler Test: python3 pipeline.py <auftragsordner mit input.stl, marks.json, params.json>
    job = os.path.abspath(sys.argv[1])
    print(json.dumps(run_job(job, lambda s: print("  ", s, flush=True), lambda: False), indent=1))
