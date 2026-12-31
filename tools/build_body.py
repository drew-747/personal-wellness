# /// script
# dependencies = ["numpy"]
# ///
"""Builds public/body.json (rigged mannequin with muscle groups) from MakeHuman's CC0 base mesh.

Only needed to change the figure: uv run tools/build_body.py [folder with already downloaded files]
"""
import json, sys, tempfile, urllib.request
from pathlib import Path
import numpy as np

REPO = "https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/"
FILES = {
    "base.obj": "3dobjs/", "default.mhskel": "rigs/", "default_weights.mhw": "rigs/",
    "caucasian-male-young.target": "targets/macrodetails/", "african-male-young.target": "targets/macrodetails/",
    "asian-male-young.target": "targets/macrodetails/",
    "universal-male-young-maxmuscle-averageweight.target": "targets/macrodetails/",
}
MORPHS = {"caucasian-male-young.target": .34, "african-male-young.target": .33, "asian-male-young.target": .33,
          "universal-male-young-maxmuscle-averageweight.target": .6}
SIDED = ["clavicle", "upperarm01", "lowerarm01", "wrist", "upperleg01", "lowerleg01", "foot"]
KEEP = ["root", "spine04", "spine02", "neck01", "head"] + [f"{b}.{s}" for b in SIDED for s in "LR"]
GROUPS = ["chest", "shoulders", "biceps", "triceps", "forearms", "core", "back", "glutes", "quads", "hamstrings", "calves"]

src = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.mkdtemp())
for name, folder in FILES.items():
    if not (src / name).exists():
        urllib.request.urlretrieve(REPO + folder + name, src / name)

verts, quads, group = [], [], ""
for line in (src / "base.obj").read_text().splitlines():
    if line.startswith("v "): verts.append([float(x) for x in line.split()[1:4]])
    elif line.startswith("g "): group = line[2:].strip()
    elif line.startswith("f ") and group in ("body", "helper-l-eye", "helper-r-eye"):
        quads.append([int(t.split("/")[0]) - 1 for t in line.split()[1:]])
V, Q = np.array(verts), np.array(quads)
for name, k in MORPHS.items():
    for line in (src / name).read_text().splitlines():
        if line and line[0] != "#":
            i, *d = line.split()
            V[int(i)] += k * np.array(d, float)

rig = json.loads((src / "default.mhskel").read_text())
bones, joints = rig["bones"], rig["joints"]
head_of = lambda b: V[joints[bones[b]["head"]]].mean(0)
def kept(b):
    while b not in KEEP: b = bones[b]["parent"]
    return b
W, fine = np.zeros((len(V), len(KEEP))), {}
for b, pairs in json.loads((src / "default_weights.mhw").read_text())["weights"].items():
    for i, w in pairs:
        W[i, KEEP.index(kept(b))] += w
        if w > fine.get(i, ("", 0))[1]: fine[i] = (b, w)

used = np.unique(Q); remap = np.full(len(V), -1); remap[used] = np.arange(len(used))
Q = remap[Q]; P = V[used]; W = W[used]
tri = np.vstack([Q[:, [0, 1, 2]], Q[:, [0, 2, 3]]])
N = np.zeros_like(P); fn = np.cross(P[tri[:, 1]] - P[tri[:, 0]], P[tri[:, 2]] - P[tri[:, 0]])
for k in range(3): np.add.at(N, tri[:, k], fn)
N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-9

y = {b: head_of(b)[1] for b in KEEP}
hip, knee, ankle = y["upperleg01.L"], y["lowerleg01.L"], y["foot.L"]
clav, waist = y["clavicle.L"], y["spine04"]
shoulder_x = abs(head_of("upperarm01.L")[0])
def muscle(i):
    b = fine.get(used[i], ("", 0))[0].split(".")[0]; p, n = P[i], N[i]
    front = n[2] > 0
    if b.startswith(("upperleg", "pelvis", "lowerleg", "root")):
        if p[1] < ankle + .12 * (knee - ankle): return None
        if p[1] < knee - .06 * (knee - ankle): return None if n[2] > .35 or p[1] < ankle + .3 * (knee - ankle) else "calves"
        if p[1] < knee + .08 * (hip - knee): return None
        if p[1] < hip - .12 * (hip - knee): return "quads" if n[2] > -.15 else "hamstrings"
        if not front: return "glutes" if p[1] < hip + .3 * (waist - hip) + .5 else "back"
        return "quads" if p[1] < hip - .02 * (hip - knee) and abs(p[0]) > .5 else "core" if p[1] > hip + .4 else None
    if b.startswith("lowerarm"): return "forearms"
    if b.startswith("upperarm02") or b == "upperarm01" and abs(p[0]) > shoulder_x + .75: return "biceps" if n[2] > -.05 else "triceps"
    if b.startswith(("upperarm01", "shoulder01")): return "shoulders"
    if b.startswith(("spine", "breast", "clavicle")):
        if not front: return "back"
        if abs(p[0]) > shoulder_x * .95: return "shoulders"
        return None if p[1] > clav - .05 else "chest" if p[1] > clav - 1.75 else "core"
    if b.startswith("neck01") and not front: return "back"

M = np.zeros((len(P), len(GROUPS)))
for i in range(len(P)):
    if g := muscle(i): M[i, GROUPS.index(g)] = 1
edges = np.vstack([Q[:, [k, (k + 1) % 4]] for k in range(4)]); edges = np.vstack([edges, edges[:, ::-1]])
deg = np.bincount(edges[:, 0], minlength=len(P))[:, None]
for _ in range(9):
    S = np.zeros_like(M); np.add.at(S, edges[:, 0], M[edges[:, 1]]); M = (M + S / np.maximum(deg, 1)) / 2
top = M.argmax(1); fall = np.clip((M.max(1) - .45) / .35, 0, 1)

order = np.argsort(-W, 1)[:, :4]; w4 = np.take_along_axis(W, order, 1); w4 /= np.maximum(w4.sum(1, keepdims=True), 1e-9)
ground = P[:, 1].min(); offset = np.array([0, ground, 0])
flat = lambda a, d: np.round(a, d).ravel().tolist()
out = Path(__file__).parent.parent / "public" / "body.json"
out.write_text(json.dumps({
    "bones": [{"name": b, "parent": KEEP.index(kept(bones[b]["parent"])) if b != "root" else -1,
               "head": flat((head_of(b) - offset) / 10, 4)} for b in KEEP],
    "position": flat((P - offset) / 10, 4), "index": tri.ravel().tolist(),
    "skinIndex": order.ravel().tolist(), "skinWeight": flat(w4, 3),
    "groups": GROUPS, "group": top.tolist(), "fall": flat(fall, 2)}, separators=(",", ":")))
print(out, out.stat().st_size // 1024, "KB", len(P), "vertices", {g: int((top == i)[fall > .5].sum()) for i, g in enumerate(GROUPS)})
