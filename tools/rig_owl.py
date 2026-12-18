"""
给卷卷原模型加骨骼：不改外观，用空间权重绑定。
思路：翅膀区域按 X 距离分配权重，其余绑到根骨。
输出：owl-winged.glb（原贴图原 UV 全部保留）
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
nrm = accessor(gltf, blob, prim["attributes"]["NORMAL"]).astype(np.float32)
uv = accessor(gltf, blob, prim["attributes"]["TEXCOORD_0"]).astype(np.float32)

a = gltf["accessors"][prim["indices"]]
bv = gltf["bufferViews"][a["bufferView"]]
ct = a["componentType"]
ncomp = {5121: 1, 5123: 2, 5125: 4}[ct]
fmt = {5121: "B", 5123: "H", 5125: "I"}[ct]
start = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
indices = np.frombuffer(blob, dtype=np.dtype("<" + fmt), count=a["count"], offset=start)

print(f"顶点 {len(pos)} | 三角形 {len(indices)//3}")

# glTF 节点带 +90° 绕 X 旋转（Z-up → Y-up），先转到 Y-up 空间做判断
def rot_x_90(p):
    # (x, y, z) -> (x, z, -y)  即绕 X 轴 -90°? 用 +90°: y'=z, z'=-y
    return np.stack([p[:, 0], p[:, 2], -p[:, 1]], axis=1)

P = rot_x_90(pos)
mn, mx = P.min(0), P.max(0)
print("Y-up 包围盒 min:", np.round(mn, 3), "max:", np.round(mx, 3))

# 归一到身高 1，脚底 y=0
H = mx[1] - mn[1]
Pn = P - np.array([(mn[0] + mx[0]) / 2, mn[1], (mn[2] + mx[2]) / 2])
Pn /= H
print("归一后 X:", round(float(Pn[:, 0].min()), 3), "~", round(float(Pn[:, 0].max()), 3))
print("         Y:", round(float(Pn[:, 1].min()), 3), "~", round(float(Pn[:, 1].max()), 3))

# ---- 骨骼定义（Y-up，身高=1）
BONES = [
    ("root",  (0.0, 0.0, 0.0)),
    ("body",  (0.0, 0.35, 0.0)),
    ("head",  (0.0, 0.66, 0.0)),
    ("wingL", (-0.42, 0.52, 0.0)),
    ("wingR", (0.42, 0.52, 0.0)),
]
NB = len(BONES)
BI = {n: i for i, (n, _) in enumerate(BONES)}

X = Pn[:, 0]
Y = Pn[:, 1]

# ---- 权重分配
# 翅膀：|X| 超过 0.30 且 Y 在 0.25~0.65 之间
wing_zone = (np.abs(X) > 0.28) & (Y > 0.20) & (Y < 0.70)
# 平滑过渡：0.28 → 0.42 线性增强
t = np.clip((np.abs(X) - 0.28) / 0.14, 0, 1)
t = t * wing_zone.astype(np.float32)

head_zone = Y > 0.60
th = np.clip((Y - 0.58) / 0.10, 0, 1)

w = np.zeros((len(Pn), NB), dtype=np.float32)

left = (X < 0).astype(np.float32) * t
right = (X >= 0).astype(np.float32) * t

w[:, BI["wingL"]] = left
w[:, BI["wingR"]] = right
w[:, BI["head"]] = (1 - t) * th
body_w = (1 - t) * (1 - th)
w[:, BI["body"]] = body_w * 0.6
w[:, BI["root"]] = body_w * 0.4

# 归一化
s = w.sum(1, keepdims=True)
s[s == 0] = 1
w /= s

print("权重统计:")
print("  wingL 平均", round(float(w[:, BI['wingL']].mean()), 4), "最大", round(float(w[:, BI['wingL']].max()), 3))
print("  wingR 平均", round(float(w[:, BI['wingR']].mean()), 4), "最大", round(float(w[:, BI['wingR']].max()), 3))
print("  head  平均", round(float(w[:, BI['head']].mean()), 4))
print("  body  平均", round(float(w[:, BI['body']].mean()), 4))

# 只保留最大的 4 个权重（glTF 要求 VEC4）
joints = np.zeros((len(Pn), 4), dtype=np.uint16)
weights = np.zeros((len(Pn), 4), dtype=np.float32)
for i in range(len(Pn)):
    order = np.argsort(-w[i])[:4]
    tot = w[i][order].sum() or 1
    for k, j in enumerate(order):
        joints[i, k] = j
        weights[i, k] = w[i][j] / tot

# ---- 动画（简版：只做翅膀）
FRAMES = 40
FPS = 20


def qz(ang):
    return (0.0, 0.0, math.sin(ang / 2), math.cos(ang / 2))


def qy(ang):
    return (0.0, math.sin(ang / 2), 0.0, math.cos(ang / 2))


def qx(ang):
    return (math.sin(ang / 2), 0.0, 0.0, math.cos(ang / 2))


def qmul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    )


def build_anim(wing, head, speed):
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
                q = qz(wob * wing)
            elif bi == BI["wingR"]:
                q = qz(-wob * wing)
            elif bi == BI["head"]:
                q = qmul(qy(wob2 * head), qx(wob2 * head * 0.5))
            quats.append(q)
        tracks.append((bi, b"".join(struct.pack("<4f", *q) for q in quats)))
    return times, tb, tracks


anims = [
    ("Idle", 0.10, 0.06, 0.5),
    ("Flap", 0.60, 0.10, 1.8),
    ("Hop",  0.35, 0.14, 1.1),
]

# ---- 组装新的 GLB（保留原材质贴图，只加 skin + animation）
out_gltf = json.loads(json.dumps(gltf))  # 深拷贝

# 清掉旧的 nodes / scenes
out_gltf["nodes"] = []
out_gltf["scenes"] = [{"nodes": [0]}]

# 二进制追加区
extra = bytearray()


def align4():
    while len(extra) % 4:
        extra.append(0)


def add_bv(data: bytes, target=None):
    align4()
    off = len(extra)
    extra.extend(data)
    bv = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
    if target:
        bv["target"] = target
    out_gltf["bufferViews"].append(bv)
    return len(out_gltf["bufferViews"]) - 1


def add_acc(view, ct, count, typ, mn=None, mx=None):
    a = {"bufferView": view, "componentType": ct, "count": count, "type": typ}
    if mn is not None:
        a["min"] = mn
    if mx is not None:
        a["max"] = mx
    out_gltf["accessors"].append(a)
    return len(out_gltf["accessors"]) - 1


# 新 accessor
jb = joints.astype("<u2").tobytes()
wb = weights.astype("<f4").tobytes()
jv = add_bv(jb, 34962)
j_acc = add_acc(jv, 5123, len(joints), "VEC4")
wv = add_bv(wb, 34962)
w_acc = add_acc(wv, 5126, len(weights), "VEC4")

# 逆绑定矩阵：骨骼在 Y-up 身高1 空间；但模型顶点在原始空间
# 模型有根节点旋转，所以骨骼也要放在同一旋转下 → 直接把骨骼放在 mesh 节点内
# 简化：骨骼平移用原始坐标系（Z-up），由父节点统一旋转
def back_rot(p):
    # (x,z,-y) 的逆： (x, -z, y)
    return (p[0], -p[2], p[1])


ibm_bytes = bytearray()
for name, p in BONES:
    q = back_rot(p)
    m = (
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        -q[0], -q[1], -q[2], 1,
    )
    ibm_bytes.extend(struct.pack("<16f", *m))
iv = add_bv(bytes(ibm_bytes))
ibm_acc = add_acc(iv, 5126, NB, "MAT4")

# 动画
anim_defs = []
for nm, wa, ha, sp in anims:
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

# 修改 primitive 属性
prim2 = out_gltf["meshes"][0]["primitives"][0]
prim2["attributes"]["JOINTS_0"] = j_acc
prim2["attributes"]["WEIGHTS_0"] = w_acc

# 节点：0=根(带 mesh+skin, 保留原旋转), 1..N=骨骼
orig_rot = None
for n in gltf["nodes"]:
    if "rotation" in n:
        orig_rot = n["rotation"]
print("原节点旋转:", orig_rot)

root_node = {"name": "owl", "mesh": 0, "skin": 0, "children": list(range(1, NB + 1))}
if orig_rot:
    # 骨骼也要跟着旋转，所以把旋转放在根，骨骼作为子节点
    root_node["rotation"] = orig_rot

bones_nodes = []
parent_map = {1: 2, 2: 3, 4: 1, 5: 1}  # bone index+1 -> parent
for i, (name, p) in enumerate(BONES):
    n = {"name": name}
    q = back_rot(p)
    if i > 0:
        parent = BONES[0][1]
        n["translation"] = [q[0] - 0, q[1] - 0, q[2] - 0]
    else:
        n["translation"] = [0, 0, 0]
    bones_nodes.append(n)

out_gltf["nodes"] = [root_node] + bones_nodes
out_gltf["skins"] = [{
    "joints": list(range(1, NB + 1)),
    "inverseBindMatrices": ibm_acc,
    "skeleton": 1,
}]

# 缓冲合并
old_bin = bytearray(blob)
while len(old_bin) % 4:
    old_bin.append(0)
# 新 bufferView 的 offset 是相对 extra 的，需要加上 old_bin 长度
extra_off = len(old_bin)
for bvx in out_gltf["bufferViews"]:
    if "byteOffset" in bvx and bvx["byteOffset"] >= extra_off - len(extra):
        pass

# 重新给新增的 bufferView 加偏移
n_new = 0
for i, bvx in enumerate(out_gltf["bufferViews"]):
    if i >= len(gltf["bufferViews"]):
        bvx["byteOffset"] = bvx.get("byteOffset", 0) + extra_off
        n_new += 1

new_bin = bytes(old_bin) + bytes(extra)
out_gltf["buffers"] = [{"byteLength": len(new_bin)}]
out_gltf["animations"] = anim_defs

# 写出 GLB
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

OUT.parent.mkdir(parents=True, exist_ok=True)
Path(OUT).write_bytes(out)
print(f"\n已生成 {OUT}，{len(out)/1024:.0f} KB（新 bufferView {n_new} 个）")