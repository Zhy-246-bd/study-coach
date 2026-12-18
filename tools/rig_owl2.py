"""
修正版骨骼绑定：
1. 骨骼层级 root -> body -> wingShoulder -> wingTip，绕肩关节旋转
2. 权重按到"肩关节"的距离平滑过渡，避免撕裂
3. 扇动幅度收敛
"""
from __future__ import annotations

import json
import math
import struct
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
OWL3D = HERE.parent.parent / "owl3d"
sys.path.insert(0, str(OWL3D / "tools"))

from glb_io import load_glb, accessor  # noqa: E402

SRC = HERE / ".." / "public" / "models" / "owl.glb"
OUT = HERE / ".." / "public" / "models" / "owl-winged.glb"

gltf, blob = load_glb(SRC)
prim = gltf["meshes"][0]["primitives"][0]

pos = accessor(gltf, blob, prim["attributes"]["POSITION"]).astype(np.float32)
a = gltf["accessors"][prim["indices"]]
bv = gltf["bufferViews"][a["bufferView"]]
ncomp = {5121: 1, 5123: 2, 5125: 4}[a["componentType"]]
fmt = {5121: "B", 5123: "H", 5125: "I"}[a["componentType"]]
start_off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)

print(f"顶点 {len(pos)}")

# glTF 节点旋转：+90° 绕 X（Z-up -> Y-up）
# 四元数 [0.7071, 0, 0, 0.7071]
def zup_to_yup(p):
    return np.stack([p[:, 0], p[:, 2], -p[:, 1]], axis=1)

P = zup_to_yup(pos)
mn, mx = P.min(0), P.max(0)
H = mx[1] - mn[1]
# 归一：脚底 y=0，身高 1，左右居中
Pn = P.copy()
Pn[:, 0] -= (mn[0] + mx[0]) / 2
Pn[:, 1] -= mn[1]
Pn[:, 2] -= (mn[2] + mx[2]) / 2
Pn /= H

X = Pn[:, 0]
Y = Pn[:, 1]

print("X:", round(float(X.min()), 3), "~", round(float(X.max()), 3))
print("Y:", round(float(Y.min()), 3), "~", round(float(Y.max()), 3))

# ---- 骨骼（Y-up, 身高=1）
SHOULDER_X = 0.30   # 肩膀在 X 轴的位置
SHOULDER_Y = 0.56   # 肩膀高度
HEAD_Y = 0.62

BONES = [
    ("root",     (0.0, 0.0, 0.0),        -1),
    ("body",     (0.0, 0.30, 0.0),       0),
    ("head",     (0.0, HEAD_Y, 0.0),     1),
    ("wingL",    (-SHOULDER_X, SHOULDER_Y, 0.0), 1),   # 左肩，父级 body
    ("wingR",    (SHOULDER_X, SHOULDER_Y, 0.0),  1),   # 右肩
]
NB = len(BONES)
BI = {b[0]: i for i, b in enumerate(BONES)}

# ---- 权重
# 到肩关节的距离决定影响强度
def shoulder_weight(sign):
    sx = sign * SHOULDER_X
    # 用 X 距离 + Y 高度双重衰减
    dx = sign * (X - (sx * 1.0) * 1.0)  # 只取同侧
    dx = np.where(np.sign(X) == sign, np.abs(X) - SHOULDER_X, -1.0)
    dy = np.abs(Y - SHOULDER_Y)   # 离肩膀高度多远

    # 只在肩膀外侧 + 高度合适的地方给权重
    lateral = np.clip(dx / 0.14, 0.0, 1.0)        # 0.14 内渐变
    vertical = np.clip(1.0 - dy / 0.26, 0.0, 1.0)  # 高低衰减
    return lateral * vertical

wL = shoulder_weight(-1)
wR = shoulder_weight(1)

# 头：Y 高于 0.60 且不在翅膀区
head_w = np.clip((Y - (HEAD_Y - 0.06)) / 0.10, 0.0, 1.0)
head_w = head_w * (1 - np.clip(wL + wR, 0, 1))

w = np.zeros((len(Pn), NB), dtype=np.float32)
w[:, BI["wingL"]] = wL
w[:, BI["wingR"]] = wR
w[:, BI["head"]] = head_w
rest = np.clip(1.0 - wL - wR - head_w, 0, 1)
w[:, BI["body"]] = rest * 0.75
w[:, BI["root"]] = rest * 0.25

s = w.sum(1, keepdims=True)
s[s == 0] = 1
w /= s

print("权重覆盖:")
print(f"  wingL>0.5 的顶点: {(w[:, BI['wingL']] > 0.5).sum()}")
print(f"  wingR>0.5 的顶点: {(w[:, BI['wingR']] > 0.5).sum()}")
print(f"  head>0.5  的顶点: {(w[:, BI['head']] > 0.5).sum()}")

# 只留前 4 个
joints = np.zeros((len(Pn), 4), dtype=np.uint16)
weights = np.zeros((len(Pn), 4), dtype=np.float32)
for i in range(len(Pn)):
    order = np.argsort(-w[i])[:4]
    tot = float(w[i][order].sum()) or 1.0
    for k, j in enumerate(order):
        joints[i, k] = j
        weights[i, k] = w[i][j] / tot

# ---- 动画
FRAMES = 40
FPS = 20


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
                # 绕 Z 轴：翅膀上下摆动（幅度小）
                q = qz(wob * wing_amp)
            elif bi == BI["wingR"]:
                q = qz(-wob * wing_amp)
            elif bi == BI["head"]:
                q = qmul(qy(wob2 * head_amp), qx(wob2 * head_amp * 0.4))
            quats.append(q)
        tracks.append((bi, b"".join(struct.pack("<4f", *q) for q in quats)))
    return times, tb, tracks


# 幅度收到之前的一半
anims_def = [
    ("Idle", 0.06, 0.05, 0.5),
    ("Flap", 0.26, 0.07, 1.6),
    ("Hop",  0.16, 0.10, 1.0),
]

# ---- 组装 GLB
out_gltf = json.loads(json.dumps(gltf))
extra = bytearray()


def align4():
    while len(extra) % 4:
        extra.append(0)


def add_bv(data, target=None):
    align4()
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


old_bv_count = len(out_gltf["bufferViews"])

jv = add_bv(joints.astype("<u2").tobytes(), 34962)
j_acc = add_acc(jv, 5123, len(joints), "VEC4")
wv = add_bv(weights.astype("<f4").tobytes(), 34962)
w_acc = add_acc(wv, 5126, len(weights), "VEC4")

# 逆绑定矩阵：骨骼世界位置取反（父节点带旋转，所以都在 mesh 局部空间算）
def yup_to_zup(p):
    return (p[0], -p[2], p[1])


ibm_bytes = bytearray()
for name, p, parent in BONES:
    q = yup_to_zup(p)
    m = (1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -q[0], -q[1], -q[2], 1)
    ibm_bytes.extend(struct.pack("<16f", *m))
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

# 节点树：0=owl(带 mesh+旋转), 1..N=骨骼
orig_rot = None
for n in gltf["nodes"]:
    if "rotation" in n:
        orig_rot = n["rotation"]

root_node = {"name": "owl", "mesh": 0, "skin": 0, "children": [1]}
if orig_rot:
    root_node["rotation"] = orig_rot

bone_nodes = []
for i, (name, p, parent) in enumerate(BONES):
    node = {"name": name}
    if i == 0:
        node["children"] = [2, 4, 5]      # root -> body, wingL, wingR
    elif i == 1:
        node["children"] = [3]            # body -> head
    # 骨骼的位移用「相对父骨骼」的差值
    if i == 0:
        node["translation"] = [0, 0, 0]
    else:
        pp = yup_to_zup(BONES[parent][1])
        cp = yup_to_zup(p)
        node["translation"] = [cp[0] - pp[0], cp[1] - pp[1], cp[2] - pp[2]]
    bone_nodes.append(node)

out_gltf["nodes"] = [root_node] + bone_nodes
out_gltf["scenes"] = [{"nodes": [0]}]
out_gltf["skins"] = [{
    "joints": list(range(1, NB + 1)),
    "inverseBindMatrices": ibm_acc,
    "skeleton": 1,
}]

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
print(f"\n已生成 {OUT}，{len(out)/1024:.0f} KB")