"""
按实测几何绑定骨骼。
实测：翅膀在 Y 0.54~0.86、|X| > 0.30 的区域（Z 靠后为背面）。
"""
from __future__ import annotations

import json
import math
import struct
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent.parent / "owl3d" / "tools"))
from glb_io import load_glb, accessor  # noqa: E402

SRC = HERE / ".." / "public" / "models" / "owl.glb"
OUT = HERE / ".." / "public" / "models" / "owl-winged.glb"

gltf, blob = load_glb(SRC)
prim = gltf["meshes"][0]["primitives"][0]
pos = accessor(gltf, blob, prim["attributes"]["POSITION"]).astype(np.float32)

P = np.stack([pos[:, 0], pos[:, 2], -pos[:, 1]], axis=1)  # Y-up
mn, mx = P.min(0), P.max(0)
H = mx[1] - mn[1]
Pn = P.copy()
Pn[:, 0] -= (mn[0] + mx[0]) / 2
Pn[:, 1] -= mn[1]
Pn[:, 2] -= (mn[2] + mx[2]) / 2
Pn /= H

X, Y = Pn[:, 0], Pn[:, 1]
absX = np.abs(X)

print(f"顶点 {len(Pn)}")

# ---- 骨骼：肩关节在实测的翅膀根部
SHOULDER_X = 0.28
SHOULDER_Y = 0.62      # 翅膀根部高度（实测 0.54~0.86 的中段偏上）
HEAD_Y = 0.72

BONES = [
    ("root",  (0.0, 0.0, 0.0)),
    ("body",  (0.0, 0.32, 0.0)),
    ("head",  (0.0, HEAD_Y, 0.0)),
    ("wingL", (-SHOULDER_X, SHOULDER_Y, 0.0)),
    ("wingR", (SHOULDER_X, SHOULDER_Y, 0.0)),
]
NB = len(BONES)
BI = {b[0]: i for i, b in enumerate(BONES)}

# ---- 权重
# 翅膀：|X| 从 0.28 到 0.42 线性增强，Y 在 0.50~0.88 之间有效
lat = np.clip((absX - 0.28) / 0.10, 0.0, 1.0)
vert = np.clip((Y - 0.50) / 0.06, 0.0, 1.0) * np.clip((0.88 - Y) / 0.06, 0.0, 1.0)
wing = lat * vert
wing = np.where(absX > 0.28, wing, 0.0)

wL = np.where(X < 0, wing, 0.0)
wR = np.where(X > 0, wing, 0.0)

# 头：Y > 0.70 且不是翅膀
head = np.clip((Y - 0.66) / 0.08, 0.0, 1.0) * (1.0 - wing)

w = np.zeros((len(Pn), NB), dtype=np.float32)
w[:, BI["wingL"]] = wL
w[:, BI["wingR"]] = wR
w[:, BI["head"]] = head
rest = np.clip(1.0 - wing - head, 0.0, 1.0)
w[:, BI["body"]] = rest * 0.8
w[:, BI["root"]] = rest * 0.2

s = w.sum(1, keepdims=True)
s[s == 0] = 1
w /= s

print(f"  wingL 影响: {(w[:, BI['wingL']] > 0.5).sum()} 顶点")
print(f"  wingR 影响: {(w[:, BI['wingR']] > 0.5).sum()} 顶点")
print(f"  head  影响: {(w[:, BI['head']] > 0.5).sum()} 顶点")

joints = np.zeros((len(Pn), 4), dtype=np.uint16)
weights = np.zeros((len(Pn), 4), dtype=np.float32)
for i in range(len(Pn)):
    order = np.argsort(-w[i])[:4]
    tot = float(w[i][order].sum()) or 1.0
    for k, j in enumerate(order):
        joints[i, k] = j
        weights[i, k] = w[i][j] / tot

# ---- 动画
FRAMES, FPS = 40, 20


def qz(a):
    return (0.0, 0.0, math.sin(a / 2), math.cos(a / 2))


def qy(a):
    return (0.0, math.sin(a / 2), 0.0, math.cos(a / 2))


def qx(a):
    return (math.sin(a / 2), 0.0, 0.0, math.cos(a / 2))


def qmul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    )


def build_anim(wing_amp, head_amp, speed):
    times = [i / FPS for i in range(FRAMES)]
    tb = b"".join(struct.pack("<f", t) for t in times)
    tracks = []
    for bi in range(NB):
        quats = []
        for i in range(FRAMES):
            t = i / FPS
            wob = math.sin(t * 2 * math.pi * speed)
            wob2 = math.sin(t * 2 * math.pi * speed * 0.5)
            q = (0.0, 0.0, 0.0, 1.0)
            if bi == BI["wingL"]:
                q = qz(wob * wing_amp)
            elif bi == BI["wingR"]:
                q = qz(-wob * wing_amp)
            elif bi == BI["head"]:
                q = qmul(qy(wob2 * head_amp), qx(wob2 * head_amp * 0.4))
            quats.append(q)
        tracks.append((bi, b"".join(struct.pack("<4f", *q) for q in quats)))
    return times, tb, tracks


anims_def = [
    ("Idle", 0.05, 0.04, 0.5),
    ("Flap", 0.22, 0.06, 1.5),
    ("Hop",  0.14, 0.09, 1.0),
]

# ---- 组装
out_gltf = json.loads(json.dumps(gltf))
extra = bytearray()
old_bv_count = len(out_gltf["bufferViews"])


def add_bv(data, target=None):
    while len(extra) % 4:
        extra.append(0)
    off = len(extra)
    extra.extend(data)
    item = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
    if target:
        item["target"] = target
    out_gltf["bufferViews"].append(item)
    return len(out_gltf["bufferViews"]) - 1


def add_acc(view, ct, count, typ, mnv=None, mxv=None):
    item = {"bufferView": view, "componentType": ct, "count": count, "type": typ}
    if mnv is not None:
        item["min"] = mnv
    if mxv is not None:
        item["max"] = mxv
    out_gltf["accessors"].append(item)
    return len(out_gltf["accessors"]) - 1


jv = add_bv(joints.astype("<u2").tobytes(), 34962)
j_acc = add_acc(jv, 5123, len(joints), "VEC4")
wv = add_bv(weights.astype("<f4").tobytes(), 34962)
w_acc = add_acc(wv, 5126, len(weights), "VEC4")


def yup_to_zup(p):
    return (p[0], -p[2], p[1])


ibm_bytes = bytearray()
for name, p in BONES:
    q = yup_to_zup(p)
    ibm_bytes.extend(struct.pack("<16f", 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -q[0], -q[1], -q[2], 1))
iv = add_bv(bytes(ibm_bytes))
ibm_acc = add_acc(iv, 5126, NB, "MAT4")

anim_defs = []
for nm, wa, ha, sp in anims_def:
    times, tb, tracks = build_anim(wa, ha, sp)
    tv = add_bv(tb)
    t_acc = add_acc(tv, 5126, FRAMES, "SCALAR", [0.0], [times[-1]])
    ch, sm = [], []
    for bi, qb in tracks:
        qv = add_bv(qb)
        qa = add_acc(qv, 5126, FRAMES, "VEC4")
        sm.append({"input": t_acc, "output": qa, "interpolation": "LINEAR"})
        ch.append({"sampler": len(sm) - 1, "target": {"node": bi + 1, "path": "rotation"}})
    anim_defs.append({"name": nm, "channels": ch, "samplers": sm})

prim2 = out_gltf["meshes"][0]["primitives"][0]
prim2["attributes"]["JOINTS_0"] = j_acc
prim2["attributes"]["WEIGHTS_0"] = w_acc

orig_rot = None
for n in gltf["nodes"]:
    if "rotation" in n:
        orig_rot = n["rotation"]

root_node = {"name": "owl", "mesh": 0, "skin": 0, "children": [1]}
if orig_rot:
    root_node["rotation"] = orig_rot

# 层级：root -> body(+head) / wingL / wingR
bone_nodes = [
    {"name": "root", "translation": [0, 0, 0], "children": [2, 4, 5]},
    {"name": "body", "translation": [0, yup_to_zup(BONES[1][1])[1], 0], "children": [3]},
    {"name": "head", "translation": [0, yup_to_zup(BONES[2][1])[1] - yup_to_zup(BONES[1][1])[1], 0]},
    {"name": "wingL", "translation": [-SHOULDER_X, SHOULDER_Y, 0]},
    {"name": "wingR", "translation": [SHOULDER_X, SHOULDER_Y, 0]},
]

out_gltf["nodes"] = [root_node] + bone_nodes
out_gltf["scenes"] = [{"nodes": [0]}]
out_gltf["skins"] = [{"joints": list(range(1, NB + 1)), "inverseBindMatrices": ibm_acc, "skeleton": 1}]

old_bin = bytearray(blob)
while len(old_bin) % 4:
    old_bin.append(0)
extra_off = len(old_bin)
for i, item in enumerate(out_gltf["bufferViews"]):
    if i >= old_bv_count:
        item["byteOffset"] = item.get("byteOffset", 0) + extra_off

new_bin = bytes(old_bin) + bytes(extra)
out_gltf["buffers"] = [{"byteLength": len(new_bin)}]
out_gltf["animations"] = anim_defs

js = json.dumps(out_gltf, separators=(",", ":")).encode("utf-8")
while len(js) % 4:
    js += b" "
bn = new_bin
while len(bn) % 4:
    bn += b"\x00"
total = 12 + 8 + len(js) + 8 + len(bn)
out = bytearray()
out += struct.pack("<III", 0x46546C67, 2, total)
out += struct.pack("<II", len(js), 0x4E4F534A)
out += js
out += struct.pack("<II", len(bn), 0x004E4942)
out += bn

Path(OUT).write_bytes(out)
print(f"已生成 {OUT}，{len(out)/1024:.0f} KB")