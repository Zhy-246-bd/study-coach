"""
重新生成猫头鹰：修正骨骼绑定。
关键点：
1. 每个部件绑定到自己的骨骼，但顶点保持在造型时的位置（静止姿势）
2. 逆绑定矩阵要真实反映骨骼位置（骨骼在世界空间的位置取反），
   否则旋转时顶点会绕原点飞出去
3. 顶点权重按骨骼分配，权重和为 1
"""
import math
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(__file__))
from glb_builder import sphere, write_glb

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "models", "owl2.glb")

# 骨骼：名字 -> 世界空间位置（旋转枢轴）
BONES = [
    ("root",   (0.00, 0.00, 0.00)),
    ("body",   (0.00, 0.00, 0.00)),
    ("head",   (0.00, 0.36, 0.00)),
    ("wingL",  (-0.26, 0.12, 0.00)),
    ("wingR",  (0.26, 0.12, 0.00)),
    ("footL",  (-0.11, -0.28, 0.02)),
    ("footR",  (0.11, -0.28, 0.02)),
]
BONE_INDEX = {name: i for i, (name, _) in enumerate(BONES)}

parts = []

# 材质：名字 -> baseColorFactor
MATS = {
    "feather": [0.72, 0.71, 0.73, 1.0],   # 灰羽
    "cream":   [0.94, 0.92, 0.88, 1.0],   # 浅色脸盘/肚子
    "dark":    [0.10, 0.10, 0.12, 1.0],   # 眼睛
    "orange":  [0.85, 0.45, 0.15, 1.0],   # 喙
    "beak":    [0.92, 0.62, 0.25, 1.0],
}
MAT_ORDER = list(MATS.keys())
MAT_INDEX = {k: i for i, k in enumerate(MAT_ORDER)}


def add(name, bone, verts, faces, mat="feather"):
    parts.append((name, BONE_INDEX[bone], verts, faces, MAT_INDEX[mat]))


# 身体
v, f = sphere((0, -0.02, 0), 0.30, 28, 20, squash=(1.0, 1.08, 0.92))
add("body", "body", v, f, "feather")

# 头
v, f = sphere((0, 0.36, 0.02), 0.235, 28, 20, squash=(1.05, 0.95, 1.0))
add("head", "head", v, f, "cream")

# 耳
for sx in (-1, 1):
    v, f = sphere((0.135 * sx, 0.55, 0.0), 0.055, 14, 10, squash=(0.7, 1.3, 0.7))
    add(f"ear{sx}", "head", v, f, "feather")

# 眼圈
for sx in (-1, 1):
    v, f = sphere((0.10 * sx, 0.40, 0.185), 0.095, 18, 14, squash=(1.0, 1.0, 0.35))
    add(f"ring{sx}", "head", v, f, "cream")

# 眼球
for sx in (-1, 1):
    v, f = sphere((0.10 * sx, 0.405, 0.222), 0.052, 16, 12, squash=(1.0, 1.0, 0.8))
    add(f"eye{sx}", "head", v, f, "dark")

# 喙
v, f = sphere((0, 0.335, 0.242), 0.042, 14, 10, squash=(0.85, 1.05, 1.25))
add("beak", "head", v, f, "beak")

# 翅膀：枢轴在肩部，翅膀从肩往下垂
for sx, bone in ((-1, "wingL"), (1, "wingR")):
    pivot = (0.26 * sx, 0.12, 0)
    v, f = sphere((0.30 * sx, -0.10, 0.0), 0.185, 20, 16, squash=(0.35, 1.15, 0.85))
    add(f"wing{sx}", bone, v, f, "feather")

# 爪子
for sx, bone in ((-1, "footL"), (1, "footR")):
    v, f = sphere((0.11 * sx, -0.30, 0.04), 0.065, 14, 10, squash=(1.0, 0.55, 1.35))
    add(f"foot{sx}", bone, v, f, "orange")

# 尾巴
v, f = sphere((0, -0.24, -0.18), 0.10, 14, 12, squash=(1.0, 0.6, 0.75))
add("tail", "body", v, f, "feather")

# ---------------- 合并（按材质分组） ----------------
groups = {}  # mat_index -> {positions, indices, joints, weights}

for name, bone_i, verts, faces, mat_i in parts:
    g = groups.setdefault(mat_i, {"pos": [], "idx": [], "jt": [], "wt": []})
    base = len(g["pos"])
    g["pos"].extend(verts)
    for a, b, c in faces:
        g["idx"].extend([base + a, base + b, base + c])
    for _ in verts:
        g["jt"].append([bone_i, 0, 0, 0])
        g["wt"].append([1.0, 0.0, 0.0, 0.0])

total = sum(len(g["pos"]) for g in groups.values())
print(f"顶点 {total}，材质组 {len(groups)}")

# 每组的法线与缓冲
part_centers = {}
for name, bone_i, verts, faces, mat_i in parts:
    cx = sum(q[0] for q in verts) / len(verts)
    cy = sum(q[1] for q in verts) / len(verts)
    cz = sum(q[2] for q in verts) / len(verts)
    part_centers[name] = (cx, cy, cz)

group_normals = {k: [] for k in groups}
for name, bone_i, verts, faces, mat_i in parts:
    cx, cy, cz = part_centers[name]
    for q in verts:
        d = (q[0]-cx, q[1]-cy, q[2]-cz)
        L = math.sqrt(d[0]**2 + d[1]**2 + d[2]**2) or 1
        group_normals[mat_i].append((d[0]/L, d[1]/L, d[2]/L))



def pack_mat4_cols(cols):
    flat = []
    for c in range(4):
        for r in range(4):
            flat.append(cols[c][r])
    return struct.pack("<16f", *flat)


# 逆绑定矩阵 = 骨骼世界位置的逆；这里骨骼无旋转，所以平移取反即可
ibm = b""
for name, pos in BONES:
    m = [
        [1, 0, 0, 0],
        [0, 1, 0, 0],
        [0, 0, 1, 0],
        [-pos[0], -pos[1], -pos[2], 1],
    ]
    ibm += pack_mat4_cols(m)

# ---------------- 动画 ----------------
FRAMES = 40
FPS = 20


def quat_x(ang):
    return [math.sin(ang / 2), 0, 0, math.cos(ang / 2)]


def quat_y(ang):
    return [0, math.sin(ang / 2), 0, math.cos(ang / 2)]


def quat_z(ang):
    return [0, 0, math.sin(ang / 2), math.cos(ang / 2)]


def build_anim(wing_amp, head_amp, speed):
    times = [i / FPS for i in range(FRAMES)]
    time_bytes = b"".join(struct.pack("<f", t) for t in times)

    tracks = []
    for bi in range(len(BONES)):
        quats = []
        for i in range(FRAMES):
            t = i / FPS
            w = math.sin(t * 2 * math.pi * speed)
            if bi == 3:        # 左翅：绕 Z 轴摆
                quats.append(quat_z(w * wing_amp))
            elif bi == 4:      # 右翅：反向
                quats.append(quat_z(-w * wing_amp))
            elif bi == 2:      # 头：轻微点 + 转
                quats.append(quat_y(math.sin(t * 2 * math.pi * speed * 0.5) * head_amp))
            else:
                quats.append([0, 0, 0, 1])
        tracks.append((bi, b"".join(struct.pack("<4f", *q) for q in quats)))
    return times, time_bytes, tracks


anims_def = [
    ("Idle", 0.10, 0.05, 0.55),
    ("Flap", 0.50, 0.08, 1.7),
    ("Hop", 0.30, 0.12, 1.1),
]

bin_parts = []
bufferViews = []
accessors = []


def add_view(data, target=None):
    cur = sum(len(x) for x in bin_parts)
    pad = (4 - cur % 4) % 4
    if pad:
        bin_parts.append(b"\x00" * pad)
    offset = cur + pad
    bin_parts.append(data)
    bv = {"buffer": 0, "byteOffset": offset, "byteLength": len(data)}
    if target:
        bv["target"] = target
    bufferViews.append(bv)
    return len(bufferViews) - 1


def add_acc(view, ct, count, typ, mn=None, mx=None):
    a = {"bufferView": view, "componentType": ct, "count": count, "type": typ}
    if mn:
        a["min"] = mn
    if mx:
        a["max"] = mx
    accessors.append(a)
    return len(accessors) - 1



bv = add_view(ibm)
ibm_acc = add_acc(bv, 5126, len(BONES), "MAT4")

anim_defs = []
for name, wa, ha, sp in anims_def:
    times, time_bytes, tracks = build_anim(wa, ha, sp)
    tv = add_view(time_bytes)
    t_acc = add_acc(tv, 5126, FRAMES, "SCALAR", [0.0], [times[-1]])

    channels, samplers = [], []
    for bone_i, qbytes in tracks:
        qv = add_view(qbytes)
        q_acc = add_acc(qv, 5126, FRAMES, "VEC4")
        samplers.append({"input": t_acc, "output": q_acc, "interpolation": "LINEAR"})
        # 骨骼节点索引 = 1 + bone_i
        channels.append({"sampler": len(samplers) - 1, "target": {"node": bone_i + 1, "path": "rotation"}})

    anim_defs.append({"name": name, "channels": channels, "samplers": samplers})

# ---------------- 节点 ----------------
children = [2, 4, 5, 6, 7]  # root 挂 body/翅膀/脚
nodes = [
    {"name": "owl", "mesh": 0, "skin": 0, "children": [1]},
    {"name": "root", "translation": [0, 0, 0], "children": children},
    {"name": "body", "translation": [0, 0, 0], "children": [3]},
    {"name": "head", "translation": [0, 0.36, 0]},
    {"name": "wingL", "translation": [-0.26, 0.12, 0]},
    {"name": "wingR", "translation": [0.26, 0.12, 0]},
    {"name": "footL", "translation": [-0.11, -0.28, 0.02]},
    {"name": "footR", "translation": [0.11, -0.28, 0.02]},
]

skins = [{"joints": list(range(1, len(BONES) + 1)), "inverseBindMatrices": ibm_acc, "skeleton": 1}]

meshes = [{"primitives": []}]
materials = []

for mat_i in sorted(groups.keys()):
    g = groups[mat_i]
    pb = b"".join(struct.pack("<3f", *q) for q in g["pos"])
    nb = b"".join(struct.pack("<3f", *q) for q in group_normals[mat_i])
    ib = b"".join(struct.pack("<I", i) for i in g["idx"])
    jb = b"".join(struct.pack("<4H", *j) for j in g["jt"])
    wb = b"".join(struct.pack("<4f", *w) for w in g["wt"])

    pv2 = add_view(pb, 34962)
    mn = [min(q[i] for q in g["pos"]) for i in range(3)]
    mx = [max(q[i] for q in g["pos"]) for i in range(3)]
    pa = add_acc(pv2, 5126, len(g["pos"]), "VEC3", mn, mx)

    nv2 = add_view(nb, 34962)
    na = add_acc(nv2, 5126, len(g["pos"]), "VEC3")

    iv2 = add_view(ib, 34963)
    ia = add_acc(iv2, 5125, len(g["idx"]), "SCALAR")

    jv2 = add_view(jb, 34962)
    ja = add_acc(jv2, 5123, len(g["jt"]), "VEC4")

    wv2 = add_view(wb, 34962)
    wa = add_acc(wv2, 5126, len(g["wt"]), "VEC4")

    meshes[0]["primitives"].append({
        "attributes": {"POSITION": pa, "NORMAL": na, "JOINTS_0": ja, "WEIGHTS_0": wa},
        "indices": ia,
        "material": len(materials),
    })

    color = MATS[MAT_ORDER[mat_i]]
    materials.append({
        "pbrMetallicRoughness": {
            "baseColorFactor": color,
            "metallicFactor": 0.0,
            "roughnessFactor": 0.7,
        },
        "doubleSided": True,
    })

buf = write_glb(
    nodes=nodes, meshes=meshes, accessors=accessors,
    bufferViews=bufferViews, buffers=[b"".join(bin_parts)],
    skins=skins, animations=anim_defs, materials=materials,
)

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, "wb") as fh:
    fh.write(buf)

print(f"已生成 {OUT}，{len(buf)/1024:.1f} KB")