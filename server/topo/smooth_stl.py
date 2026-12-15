# -*- coding: utf-8 -*-
# Glatte STL aus beso-Ergebnissen (fileNNN_stateK.inp)
#
# Als FreeCAD-Makro: Makro > Makros ... > beso_smooth_stl.FCMacro ausfuehren.
#   Fragt nach der Ergebnisdatei, den Glaettungsschritten und (bei Schalen) der Dicke,
#   schreibt <Datei>_smooth.stl und zeigt das Netz im aktiven Dokument an.
#
# Im Terminal (ohne FreeCAD):
#   python3 beso_smooth_stl.FCMacro ~/beso-run                 # neueste Iteration im Ordner
#   python3 beso_smooth_stl.FCMacro file040_state1.inp -n 30 -t 2 -o teil.stl
#
# Verfahren:
#   Volumenelemente (C3D4/10, C3D6/15, C3D8/20): Aussenflaeche bestimmen, Taubin-Glaettung.
#   Schalen/2D (S3/4/6/8, CPS*, CPE*, M3D*): Netz in der Ebene glaetten (Rand nur entlang
#   des Randes), danach um die Dicke beidseitig aufdicken zu einem geschlossenen Koerper.
#   Taubin (lambda/mu) glaettet ohne das Teil schrumpfen zu lassen.
#   Knoten auf dem Rand des urspruenglichen Bauraums (state0 + state1 derselben Iteration)
#   bleiben fest, damit Aussenkanten, Ecken, Lager- und Lastflaechen erhalten bleiben.
#   Mit --alles-glaetten wird auch dieser Rand geglaettet.

__Name__ = "beso smooth STL"
__Comment__ = "Exportiert beso-Ergebnisse als geglaettete STL"
__Version__ = "1.0"

import glob
import math
import os
import re
import struct
import sys

# Eckknoten (0-basiert) und Art je Elementtyp
SHELL_TRI = ("S3", "S3R", "S6", "CPS3", "CPE3", "CPS6", "CPE6", "CAX3", "CAX6", "M3D3", "M3D6", "STRI3", "STRI65")
SHELL_QUAD = ("S4", "S4R", "S8", "S8R", "CPS4", "CPS4R", "CPE4", "CPE4R", "CPS8", "CPS8R", "CPE8", "CPE8R",
              "CAX4", "CAX4R", "CAX8", "CAX8R", "M3D4", "M3D4R", "M3D8", "M3D8R")
NODES_PER_TYPE = {"S3": 3, "S3R": 3, "S6": 6, "CPS3": 3, "CPE3": 3, "CPS6": 6, "CPE6": 6, "CAX3": 3, "CAX6": 6,
                  "M3D3": 3, "M3D6": 6, "STRI3": 3, "STRI65": 6,
                  "S4": 4, "S4R": 4, "S8": 8, "S8R": 8, "CPS4": 4, "CPS4R": 4, "CPE4": 4, "CPE4R": 4,
                  "CPS8": 8, "CPS8R": 8, "CPE8": 8, "CPE8R": 8, "CAX4": 4, "CAX4R": 4, "CAX8": 8, "CAX8R": 8,
                  "M3D4": 4, "M3D4R": 4, "M3D8": 8, "M3D8R": 8,
                  "C3D4": 4, "C3D10": 10, "C3D10T": 10, "C3D6": 6, "C3D15": 15,
                  "C3D8": 8, "C3D8R": 8, "C3D8I": 8, "C3D20": 20, "C3D20R": 20}
SOLID_FACES = {
    "tet": [(0, 1, 2), (0, 1, 3), (1, 2, 3), (0, 2, 3)],
    "wedge": [(0, 1, 2), (3, 4, 5), (0, 1, 4, 3), (1, 2, 5, 4), (2, 0, 3, 5)],
    "hex": [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)],
}


def solid_kind(etype):
    if etype.startswith("C3D4") or etype.startswith("C3D10"):
        return "tet"
    if etype.startswith("C3D6") or etype.startswith("C3D15"):
        return "wedge"
    if etype.startswith("C3D8") or etype.startswith("C3D20"):
        return "hex"
    return None


# ---------------------------------------------------------------- Vektoren
def sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def add(a, b):
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def mul(a, s):
    return (a[0] * s, a[1] * s, a[2] * s)


def cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def norm(a):
    length = math.sqrt(dot(a, a))
    return mul(a, 1.0 / length) if length > 0 else (0.0, 0.0, 0.0)


def centroid(points):
    n = float(len(points))
    return (sum(p[0] for p in points) / n, sum(p[1] for p in points) / n, sum(p[2] for p in points) / n)


# ---------------------------------------------------------------- Einlesen
def read_inp(files):
    """Liest *NODE und alle *ELEMENT-Bloecke. Gibt nodes {id: (x,y,z)} und elements [(typ, [knoten])] zurueck."""
    nodes = {}
    elements = []
    for file_name in files:
        mode = None
        etype = None
        pending = []
        with open(file_name, "r") as f:
            for line in f:
                s = line.strip()
                if not s or s.startswith("**"):
                    continue
                if s.startswith("*"):
                    key = s.upper()
                    pending = []
                    if key.startswith("*NODE") and not key.startswith("*NODE PRINT") and not key.startswith("*NODE FILE"):
                        mode = "node"
                    elif key.startswith("*ELEMENT"):
                        m = re.search(r"TYPE\s*=\s*([A-Z0-9]+)", key)
                        etype = m.group(1) if m else None
                        mode = "elem" if etype in NODES_PER_TYPE else None
                        if etype and mode is None:
                            print("Hinweis: Elementtyp %s wird uebersprungen" % etype)
                    else:
                        mode = None
                    continue
                if mode == "node":
                    v = [x for x in s.split(",") if x.strip()]
                    nodes[int(v[0])] = (float(v[1]), float(v[2]), float(v[3]) if len(v) > 3 else 0.0)
                elif mode == "elem":
                    pending += [int(x) for x in s.split(",") if x.strip()]
                    if len(pending) >= NODES_PER_TYPE[etype] + 1:
                        elements.append((etype, pending[1:NODES_PER_TYPE[etype] + 1]))
                        pending = []
    return nodes, elements


def find_shell_thickness(folder):
    """Sucht in den Ausgangs-.inp-Dateien des Ordners die Dicke aus *SHELL SECTION / *SOLID SECTION."""
    for file_name in sorted(glob.glob(os.path.join(folder, "*.inp"))):
        if re.search(r"file\d+_state\d+\.inp$", file_name):
            continue
        with open(file_name, "r") as f:
            lines = f.readlines()
        for i, line in enumerate(lines):
            key = line.strip().upper()
            if key.startswith("*SHELL SECTION") or (key.startswith("*SOLID SECTION") and i + 1 < len(lines)):
                for nxt in lines[i + 1:i + 4]:
                    s = nxt.strip()
                    if s and not s.startswith("*"):
                        try:
                            return float(s.split(",")[0])
                        except ValueError:
                            break
                    if s.startswith("*"):
                        break
    return None


def latest_state_files(folder):
    """Alle stateK-Dateien (K >= 1) der hoechsten Iteration im Ordner."""
    found = {}
    for file_name in glob.glob(os.path.join(folder, "file*_state*.inp")):
        m = re.search(r"file(\d+)_state(\d+)\.inp$", file_name)
        if m and int(m.group(2)) >= 1:
            found.setdefault(int(m.group(1)), []).append(file_name)
    if not found:
        return []
    return sorted(found[max(found)])


def sibling_state_files(files):
    """Alle stateK-Dateien (inkl. state0) derselben Iteration wie die gewaehlten Dateien."""
    out = set()
    for file_name in files:
        m = re.search(r"^(.*file\d+)_state\d+\.inp$", file_name)
        if m:
            out.update(glob.glob(m.group(1) + "_state*.inp"))
    return sorted(out)


def domain_boundary_nodes(files):
    """Knoten auf dem Rand des ganzen Bauraums (alle Zustaende zusammen). Leer, wenn state0 fehlt."""
    all_files = sibling_state_files(files)
    if len(all_files) <= len(set(files)):
        return set()
    nodes, elements = read_inp(all_files)
    fixed = set()
    if any(solid_kind(t) for t, _ in elements):
        count = {}
        for etype, en in elements:
            kind = solid_kind(etype)
            if kind is None:
                continue
            corners = en[:{"tet": 4, "wedge": 6, "hex": 8}[kind]]
            for fidx in SOLID_FACES[kind]:
                key = tuple(sorted(corners[i] for i in fidx))
                count[key] = count.get(key, 0) + 1
        for key, c in count.items():
            if c == 1:
                fixed.update(key)
    else:
        count = {}
        for etype, en in elements:
            face = en[:3] if etype in SHELL_TRI else en[:4] if etype in SHELL_QUAD else None
            if face is None:
                continue
            for a, b in edges_of(face):
                key = (min(a, b), max(a, b))
                count[key] = count.get(key, 0) + 1
        for key, c in count.items():
            if c == 1:
                fixed.update(key)
    return fixed


# ---------------------------------------------------------------- Glaettung
def taubin(points, neighbours, movable, iterations, lam=0.5, mu=-0.53):
    """Taubin-Glaettung. points: dict id->(x,y,z), neighbours: dict id->set, movable: Knoten, die bewegt werden."""
    pts = dict(points)
    for _ in range(iterations):
        for factor in (lam, mu):
            new = {}
            for n in movable:
                nb = neighbours.get(n)
                if not nb:
                    continue
                c = centroid([pts[k] for k in nb])
                new[n] = add(pts[n], mul(sub(c, pts[n]), factor))
            pts.update(new)
    return pts


def edges_of(face):
    return [(face[i], face[(i + 1) % len(face)]) for i in range(len(face))]


def triangulate(face, pts=None, ref=None):
    """Dreiecke einer Flaeche. Bei Vierecken die Diagonale waehlen, deren kleineres Dreieck
    (bezogen auf die Richtung ref) am groessten ist, damit nach dem Glaetten nichts umklappt."""
    if len(face) != 4 or pts is None:
        return [(face[0], face[i], face[i + 1]) for i in range(1, len(face) - 1)]

    def area(t):
        p = [pts[n] for n in t]
        return dot(cross(sub(p[1], p[0]), sub(p[2], p[0])), ref)
    a, b, c, d = face
    split1 = [(a, b, c), (a, c, d)]
    split2 = [(a, b, d), (b, c, d)]
    return split1 if min(map(area, split1)) >= min(map(area, split2)) else split2


def face_normal(face, pts):
    p = [pts[n] for n in face]
    if len(p) == 4:  # Normale eines Vierecks aus den Diagonalen
        return cross(sub(p[2], p[0]), sub(p[3], p[1]))
    return cross(sub(p[1], p[0]), sub(p[2], p[0]))


def _crossing_nodes(pts, edges, ref):
    """Knoten von Randkanten, die sich in der Ebene (Normale ref) kreuzen."""
    ax = norm(cross(ref, (1.0, 0.0, 0.0)) if abs(ref[0]) < 0.9 else cross(ref, (0.0, 1.0, 0.0)))
    ay = cross(ref, ax)
    p2 = {n: (dot(pts[n], ax), dot(pts[n], ay)) for e in edges for n in e}
    cell = {}
    size = 0.0
    for a, b in edges:
        size += math.hypot(p2[a][0] - p2[b][0], p2[a][1] - p2[b][1])
    size = max(size / max(len(edges), 1), 1e-9) * 2.0
    for i, (a, b) in enumerate(edges):
        x0, x1 = sorted((p2[a][0], p2[b][0]))
        y0, y1 = sorted((p2[a][1], p2[b][1]))
        for cx in range(int(math.floor(x0 / size)), int(math.floor(x1 / size)) + 1):
            for cy in range(int(math.floor(y0 / size)), int(math.floor(y1 / size)) + 1):
                cell.setdefault((cx, cy), []).append(i)

    def orient(p, q, r):
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    bad = set()
    for ids in cell.values():
        for k, i in enumerate(ids):
            a, b = edges[i]
            for j in ids[k + 1:]:
                c, d = edges[j]
                if len({a, b, c, d}) < 4:
                    continue
                A, B, C, D = p2[a], p2[b], p2[c], p2[d]
                if orient(A, B, C) * orient(A, B, D) < 0 and orient(C, D, A) * orient(C, D, B) < 0:
                    bad.update((a, b, c, d))
    return bad


def untangle(original, smoothed, edges, ref, neighbours):
    """Schiebt Knoten sich kreuzender Konturstuecke schrittweise zur Ausgangslage zurueck."""
    pts = dict(smoothed)
    for _ in range(12):
        bad = _crossing_nodes(pts, edges, ref)
        if not bad:
            break
        for n in set(bad) | {m for n in bad for m in neighbours.get(n, ())}:
            pts[n] = mul(add(pts[n], original[n]), 0.5)
    else:
        for n in _crossing_nodes(pts, edges, ref):
            pts[n] = original[n]
    return pts


# ---------------------------------------------------------------- Volumen
def solid_surface(nodes, elements, iterations, fixed=()):
    count = {}
    oriented = {}
    for etype, en in elements:
        kind = solid_kind(etype)
        if kind is None:
            continue
        corners = en[:{"tet": 4, "wedge": 6, "hex": 8}[kind]]
        ec = centroid([nodes[n] for n in corners])
        for fidx in SOLID_FACES[kind]:
            face = [corners[i] for i in fidx]
            key = tuple(sorted(face))
            count[key] = count.get(key, 0) + 1
            p = [nodes[n] for n in face]
            normal = cross(sub(p[1], p[0]), sub(p[2], p[0]))
            if dot(normal, sub(centroid(p), ec)) < 0:
                face = face[::-1]
            oriented[key] = face
    faces = [oriented[k] for k, c in count.items() if c == 1]
    neighbours = {}
    for face in faces:
        for a, b in edges_of(face):
            neighbours.setdefault(a, set()).add(b)
            neighbours.setdefault(b, set()).add(a)
    smoothed = taubin(nodes, neighbours, [n for n in neighbours if n not in fixed], iterations)
    triangles = []
    for face in faces:
        for t in triangulate(face, smoothed, face_normal(face, nodes)):
            triangles.append(tuple(smoothed[n] for n in t))
    return triangles


# ---------------------------------------------------------------- Schalen
def shell_solid(nodes, elements, iterations, thickness, fixed=()):
    faces = []
    for etype, en in elements:
        if etype in SHELL_TRI:
            faces.append(list(en[:3]))
        elif etype in SHELL_QUAD:
            faces.append(list(en[:4]))
    if not faces:
        return []
    # einheitliche Ausrichtung der Flaechen (fuer ebene und leicht gekruemmte Teile)
    ref = (0.0, 0.0, 0.0)
    for face in faces:
        p = [nodes[n] for n in face]
        ref = add(ref, cross(sub(p[1], p[0]), sub(p[2], p[0])))
    ref = norm(ref)
    for i, face in enumerate(faces):
        p = [nodes[n] for n in face]
        if dot(cross(sub(p[1], p[0]), sub(p[2], p[0])), ref) < 0:
            faces[i] = face[::-1]
    # Randkanten = Kanten, die nur zu einem Element gehoeren
    edge_count = {}
    for face in faces:
        for a, b in edges_of(face):
            key = (min(a, b), max(a, b))
            edge_count[key] = edge_count.get(key, 0) + 1
    boundary_nodes = set()
    border_nb = {}
    for (a, b), c in edge_count.items():
        if c == 1:
            boundary_nodes.update((a, b))
            border_nb.setdefault(a, set()).add(b)
            border_nb.setdefault(b, set()).add(a)
    neighbours = {}
    for face in faces:
        for a, b in edges_of(face):
            neighbours.setdefault(a, set()).add(b)
            neighbours.setdefault(b, set()).add(a)
    # 1. Kontur glaetten: Randknoten nur entlang des Randes, Innenknoten bleiben stehen
    smoothed = taubin(nodes, border_nb, [n for n in boundary_nodes if n not in fixed], iterations)
    border_edges = [k for k, c in edge_count.items() if c == 1]
    smoothed = untangle(nodes, smoothed, border_edges, ref, border_nb)
    # 2. Innenknoten bei festem Rand nachziehen (Laplace), damit keine Elemente umklappen
    if iterations > 0:
        interior = [n for n in neighbours if n not in boundary_nodes]
        smoothed = taubin(smoothed, neighbours, interior, max(2 * iterations, 30), lam=0.5, mu=0.0)
    # Knotennormalen und Aufdicken
    nnormal = {}
    for face in faces:  # aus dem ungeglaetteten Netz, da Eckelemente beim Glaetten entarten
        fn = norm(face_normal(face, nodes))
        for n in face:
            nnormal[n] = add(nnormal.get(n, (0.0, 0.0, 0.0)), fn)
    half = thickness / 2.0
    top = {n: add(smoothed[n], mul(norm(v), half)) for n, v in nnormal.items()}
    bot = {n: add(smoothed[n], mul(norm(v), -half)) for n, v in nnormal.items()}
    triangles = []
    for face in faces:
        for t in triangulate(face, smoothed, face_normal(face, nodes)):
            triangles.append(tuple(top[n] for n in t))
            triangles.append(tuple(bot[n] for n in t[::-1]))
        for a, b in edges_of(face):
            if edge_count[(min(a, b), max(a, b))] == 1:
                triangles.append((bot[a], bot[b], top[b]))
                triangles.append((bot[a], top[b], top[a]))
    return triangles


# ---------------------------------------------------------------- Ausgabe
def write_stl(file_name, triangles, name="beso"):
    with open(file_name, "wb") as f:
        f.write(struct.pack("<80s", ("beso smooth " + name)[:80].encode("ascii", "replace")))
        f.write(struct.pack("<I", len(triangles)))
        for p0, p1, p2 in triangles:
            n = norm(cross(sub(p1, p0), sub(p2, p0)))
            f.write(struct.pack("<12fH", n[0], n[1], n[2], *(p0 + p1 + p2), 0))


def make_stl(files, output=None, iterations=20, thickness=None, keep_domain=True):
    nodes, elements = read_inp(files)
    fixed = domain_boundary_nodes(files) if keep_domain else set()
    if not elements:
        raise ValueError("Keine verwertbaren Elemente in %s" % ", ".join(files))
    is_solid = any(solid_kind(t) for t, _ in elements)
    if is_solid:
        triangles = solid_surface(nodes, elements, iterations, fixed)
    else:
        if thickness is None:
            thickness = find_shell_thickness(os.path.dirname(os.path.abspath(files[0]))) or 1.0
        triangles = shell_solid(nodes, elements, iterations, thickness, fixed)
    if output is None:
        output = re.sub(r"_state\d+\.inp$", "", files[0])
        output = os.path.splitext(output)[0] + "_smooth.stl"
    write_stl(output, triangles, os.path.basename(output))
    return output, triangles, ("Volumen" if is_solid else "Schale, Dicke %g" % thickness), len(elements)


# ---------------------------------------------------------------- Start
def run_freecad():
    import FreeCAD
    import FreeCADGui
    import Mesh
    try:
        from PySide import QtGui
    except ImportError:
        from PySide2 import QtWidgets as QtGui
    start = os.path.expanduser("~/beso-run")
    latest = latest_state_files(start) if os.path.isdir(start) else []
    files, _ = QtGui.QFileDialog.getOpenFileNames(None, "beso-Ergebnis waehlen (fileNNN_state1.inp)",
                                                  latest[0] if latest else start, "beso state (*_state*.inp);;INP (*.inp)")
    if not files:
        return
    iterations, ok = QtGui.QInputDialog.getInt(None, "Glaettung", "Glaettungsschritte (0 = aus):", 20, 0, 500)
    if not ok:
        return
    keep = QtGui.QMessageBox.question(None, "Bauraumrand", "Aussenrand des Bauraums (Lager, Lastflaechen) unveraendert lassen?",
                                      QtGui.QMessageBox.Yes | QtGui.QMessageBox.No) == QtGui.QMessageBox.Yes
    nodes, elements = read_inp(files)
    thickness = None
    if not any(solid_kind(t) for t, _ in elements):
        default = find_shell_thickness(os.path.dirname(files[0])) or 1.0
        thickness, ok = QtGui.QInputDialog.getDouble(None, "Schalendicke", "Dicke fuer das Aufdicken (mm):",
                                                     default, 0.001, 1e6, 3)
        if not ok:
            return
    output, triangles, kind, n_el = make_stl(files, None, iterations, thickness, keep)
    doc = FreeCAD.ActiveDocument or FreeCAD.newDocument("beso")
    obj = doc.addObject("Mesh::Feature", "beso_smooth")
    obj.Mesh = Mesh.Mesh([list(map(FreeCAD.Vector, t)) for t in triangles])
    doc.recompute()
    FreeCADGui.SendMsgToActiveView("ViewFit")
    FreeCAD.Console.PrintMessage("beso: %d Elemente (%s) -> %d Dreiecke -> %s\n" % (n_el, kind, len(triangles), output))


def run_cli(argv):
    import argparse
    ap = argparse.ArgumentParser(description="Glatte STL aus beso-Ergebnissen")
    ap.add_argument("inputs", nargs="+", help="fileNNN_stateK.inp oder ein Ordner (nimmt die neueste Iteration)")
    ap.add_argument("-o", "--output", help="STL-Datei (Standard: fileNNN_smooth.stl daneben)")
    ap.add_argument("-n", "--iterations", type=int, default=20, help="Glaettungsschritte (Standard 20, 0 = aus)")
    ap.add_argument("-t", "--thickness", type=float, help="Dicke fuer Schalen (Standard: aus *SHELL SECTION)")
    ap.add_argument("--alles-glaetten", action="store_true", help="auch den Rand des Bauraums glaetten")
    a = ap.parse_args(argv)
    files = []
    for item in a.inputs:
        item = os.path.expanduser(item)
        files += latest_state_files(item) if os.path.isdir(item) else [item]
    if not files:
        sys.exit("Keine fileNNN_stateK.inp gefunden in: %s" % ", ".join(a.inputs))
    output, triangles, kind, n_el = make_stl(files, a.output, a.iterations, a.thickness, not a.alles_glaetten)
    print("Eingabe: %s" % ", ".join(os.path.basename(f) for f in files))
    print("%d Elemente (%s) -> %d Dreiecke -> %s" % (n_el, kind, len(triangles), output))


if __name__ == "__main__":
    try:
        import FreeCADGui  # noqa: F401
        in_freecad = hasattr(FreeCADGui, "getMainWindow") and FreeCADGui.getMainWindow() is not None
    except ImportError:
        in_freecad = False
    if in_freecad:
        run_freecad()
    else:
        run_cli(sys.argv[1:])
