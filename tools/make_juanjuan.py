"""
按卷卷原图重建 —— 严格照测量比例，每个部件独立骨骼。
测量数据（来自 owl_ref.png，高宽比 1.316）：
  羽毛笔      Y 100%~82%（头顶那根）
  头          Y  82%~62%
  最宽处      Y  32%（身体中部，100% 宽）
  腿脚        Y  12%~0%
坐标系：y 向上，身高 = 1.0，原点在脚底
"""
import math
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(__file__))
from glb_builder import write_glb

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "models", "owl2.glb")

# ============ 骨骼（每个部件都能独立动） ============
BONES = [
    ("root",    (0.000, 0.000, 0.000)),
    ("body",    (0.000, 0.345, 0.000)),
    ("head",    (0.000, 0.640, 0.000)),
    ("wingL",   (-0.355, 0.460, 0.000)),
    ("wingR",   (0.355, 0.460, 0.000)),
    ("footL",   (-0.150, 0.080, 0.020)),
    ("footR",   (0.150, 0.080, 0.020)),
    ("quill",   (0.050, 0.800, -0.050)),
    ("earL",    (-0.300, 0.800, 0.000)),
    ("earR",    (0.300, 0.800, 0.000)),
]
BONE_INDEX = {n: i for i, (n, _) in enumerate(BONES)}

MATS = {
    "feather": [0.68, 0.67, 0.69, 1.0],
    "belly":   [0.85, 0.84, 0.82, 1.0],
    "face":    [0.74, 0.73, 0.75, 1.0],
    "dark":    [0.16, 0.16, 0.19, 1.0],
    "eye":     [0.55, 0.62, 0.68, 1.0],
    "pupil":   [0.06, 0.06, 0.08, 1.0],
    "beak":    [0.88, 0.48, 0.12, 1.0],
    "claw":    [0.70, 0.40, 0.10, 1.0],
    "quill":   [0.93, 0.90, 0.84, 1.0],
}
MAT_ORDER = list(MATS.keys())
MAT_INDEX = {k: i for i, k in enumerate(MAT_ORDER)}

parts = []


def add(name, bone, verts, faces, mat):
    parts.append((name, BONE_INDEX[bone], verts, faces, MAT_INDEX[mat]))


def ellipse(cx, cy, cz, rx, ry, rz, seg=32, ring=22, power=1.0):
    """椭球；power<1 更方，power>1 更尖"""
    verts, faces = [], []
    for i in range(ring + 1):
        v = i / ring
        phi = v * math.pi
        sp, cp = math.sin(phi), math.cos(phi)
        for j in range(seg):
            u = j / seg
            th = u * 2 * math.pi
            st, ct = math.sin(th), math.cos(th)
            x = math.copysign(abs(sp * ct) ** power, sp * ct) * rx
            y = math.copysign(abs(cp) ** power, cp) * ry
            z = math.copysign(abs(sp * st) ** power, sp * st) * rz
            verts.append((cx + x, cy + y, cz + z))
    for i in range(ring):
        for j in range(seg):
            a = i * seg + j
            b = i * seg + (j + 1) % seg
            c = (i + 1) * seg + j
            d = (i + 1) * seg + (j + 1) % seg
            faces.append((a, c, b))
            faces.append((b, c, d))
    return verts, faces


def taper(p0, p1, r0, r1, seg=14, rings=10):
    """从 p0 到 p1 的锥形（羽毛笔、爪子用）"""
    dx, dy, dz = p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]
    L = math.sqrt(dx * dx + dy * dy + dz * dz) or 1
    ax = (dx / L, dy / L, dz / L)
    # 任意垂直向量
    up = (0, 0, 1) if abs(ax[2]) < 0.9 else (1, 0, 0)
    u = (ax[1] * up[2] - ax[2] * up[1], ax[2] * up[0] - ax[0] * up[2], ax[0] * up[1] - ax[1] * up[0])
    lu = math.sqrt(sum(c * c for c in u)) or 1
    u = tuple(c / lu for c in u)
    v = (ax[1] * u[2] - ax[2] * u[1], ax[2] * u[0] - ax[0] * u[2], ax[0] * u[1] - ax[1] * u[0])

    verts, faces = [], []
    for i in range(rings + 1):
        t = i / rings
        r = r0 + (r1 - r0) * t
        cx = p0[0] + dx * t
        cy = p0[1] + dy * t
        cz = p0[2] + dz * t
        for j in range(seg):
            th = j / seg * 2 * math.pi
            verts.append((
                cx + (u[0] * math.cos(th) + v[0] * math.sin(th)) * r,
                cy + (u[1] * math.cos(th) + v[1] * math.sin(th)) * r,
                cz + (u[2] * math.cos(th) + v[2] * math.sin(th)) * r,
            ))
    for i in range(rings):
        for j in range(seg):
            a = i * seg + j
            b = i * seg + (j + 1) % seg
            c = (i + 1) * seg + j
            d = (i + 1) * seg + (j + 1) % seg
            faces.append((a, c, b))
            faces.append((b, c, d))
    return verts, faces


# ============ 造型（严格按测量比例） ============
# 身体：最宽在 Y=0.32，宽 1.0 → 半宽 0.50；上窄下也窄
v, f = ellipse(0, 0.345, 0, 0.455, 0.335, 0.410, seg=36, ring=26, power=0.85)
add("body", "body", v, f, "feather")

# 肚皮（浅色，稍小，往前凸）
v, f = ellipse(0, 0.300, 0.130, 0.310, 0.265, 0.300, seg=30, ring=22, power=0.95)
add("belly", "body", v, f, "belly")

# 头：Y 0.62~0.86，宽约 0.60 → 半径 0.30
v, f = ellipse(0, 0.640, 0.02, 0.42, 0.215, 0.375, seg=34, ring=22, power=0.9)
add("head", "head", v, f, "face")

# 脸盘（两个大圆，浅灰白）
for sx in (-1, 1):
    v, f = ellipse(0.155 * sx, 0.655, 0.290, 0.190, 0.150, 0.075, seg=26, ring=18)
    add(f"disc{sx}", "head", v, f, "belly")

# 眼球（蓝灰）
for sx in (-1, 1):
    v, f = ellipse(0.155 * sx, 0.662, 0.330, 0.092, 0.092, 0.055, seg=24, ring=16)
    add(f"eye{sx}", "head", v, f, "eye")

# 瞳孔（黑）
for sx in (-1, 1):
    v, f = ellipse(0.155 * sx, 0.662, 0.368, 0.052, 0.052, 0.030, seg=20, ring=14)
    add(f"pupil{sx}", "head", v, f, "pupil")

# 喙（橙色，尖朝下前）
v, f = taper((0, 0.615, 0.350), (0, 0.540, 0.415), 0.052, 0.008, seg=16, rings=8)
add("beak", "head", v, f, "beak")

# 眉毛（深色斜块，卷卷的招牌"凶"表情）
for sx in (-1, 1):
    v, f = taper((0.050 * sx, 0.770, 0.295), (0.280 * sx, 0.735, 0.262), 0.026, 0.010, seg=10, rings=6)
    add(f"brow{sx}", "head", v, f, "dark")

# 耳朵（头顶两侧尖）
for sx, bone in ((-1, "earL"), (1, "earR")):
    v, f = taper((0.300 * sx, 0.800, 0.02), (0.365 * sx, 0.880, 0.01), 0.060, 0.006, seg=12, rings=7)
    add(f"ear{sx}", bone, v, f, "feather")

# 翅膀：从 Y=0.52 肩膀往下垂到 Y=0.22
for sx, bone in ((-1, "wingL"), (1, "wingR")):
    v, f = ellipse(0.395 * sx, 0.310, -0.02, 0.105, 0.195, 0.155, seg=24, ring=18, power=0.95)
    add(f"wing{sx}", bone, v, f, "feather")

# 羽毛笔：从头顶斜后方伸出，往上翘
qv, qf = taper((0.05, 0.800, -0.05), (0.14, 0.980, -0.20), 0.022, 0.004, seg=12, rings=10)
add("quill_stem", "quill", qv, qf, "beak")

# 笔杆上的羽毛（一片扁椭球）
v, f = ellipse(0.120, 0.925, -0.170, 0.055, 0.130, 0.014, seg=20, ring=16)
add("quill_vane", "quill", v, f, "quill")

# 腿
for sx, bone in ((-1, "footL"), (1, "footR")):
    v, f = taper((0.145 * sx, 0.130, 0.02), (0.145 * sx, 0.045, 0.05), 0.055, 0.048, seg=14, rings=6)
    add(f"leg{sx}", bone, v, f, "claw")

# 脚掌 + 三根脚趾
for sx, bone in ((-1, "footL"), (1, "footR")):
    v, f = ellipse(0.145 * sx, 0.028, 0.075, 0.078, 0.028, 0.100, seg=18, ring=12)
    add(f"foot{sx}", bone, v, f, "claw")
    for ti, tx in enumerate((-0.045, 0, 0.045)):
        v, f = taper(
            (0.145 * sx + tx, 0.022, 0.100),
            (0.145 * sx + tx * 1.5, 0.010, 0.170),
            0.020, 0.008, seg=8, rings=5,
        )
        add(f"toe{sx}{ti}", bone, v, f, "claw")

# 尾巴（身后）
v, f = ellipse(0, 0.16, -0.36, 0.14, 0.09, 0.07, seg=16, ring=12)
add("tail", "body", v, f, "feather")

print(f"部件数 {len(parts)}")

# ============ 合并（按材质） ============
groups = {}
for name, bone_i, verts, faces, mat_i in parts:
    g = groups.setdefault(mat_i, {"pos": [], "idx": [], "jt": [], "wt": [], "nrm": []})
    base = len(g["pos"])
    cx = sum(p[0] for p in verts) / len(verts)
    cy = sum(p[1] for p in verts) / len(verts)
    cz = sum(p[2] for p in verts) / len(verts)
    for p in verts:
        d = (p[0] - cx, p[1] - cy, p[2] - cz)
        L = math.sqrt(sum(c * c for c in d)) or 1
        g["pos"].append(p)
        g["nrm"].append((d[0] / L, d[1] / L, d[2] / L))
        g["jt"].append((bone_i, 0, 0, 0))
        g["wt"].append((1.0, 0.0, 0.0, 0.0))
    for a, b, c in faces:
        g["idx"].extend((base + a, base + b, base + c))

total = sum(len(g["pos"]) for g in groups.values())
print(f"总顶点 {total}")

# ============ 动画 ============
FRAMES = 48
FPS = 24


def qz(a):
    return (0, 0, math.sin(a / 2), math.cos(a / 2))


def qy(a):
    return (0, math.sin(a / 2), 0, math.cos(a / 2))


def qx(a):
    return (math.sin(a / 2), 0, 0, math.cos(a / 2))


def qmul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    )


def anim(name, wing, head, bob, speed):
    times = [i / FPS for i in range(FRAMES)]
    tb = b"".join(struct.pack("<f", t) for t in times)
    tracks = []
    for bi in range(len(BONES)):
        quats = []
        for i in range(FRAMES):
            t = i / FPS
            w = math.sin(t * 2 * math.pi * speed)
            w2 = math.sin(t * 2 * math.pi * speed * 0.5)
            q = (0, 0, 0, 1)
            if bi == 3:
                q = qmul(qz(w * wing), qx(w2 * 0.08))
            elif bi == 4:
                q = qmul(qz(-w * wing), qx(w2 * 0.08))
            elif bi == 2:
                q = qmul(qy(w2 * head), qx(math.sin(t * 2 * math.pi * speed * 0.33) * head * 0.6))
            elif bi == 7:
                q = qmul(qx(w2 * 0.14), qz(w * 0.06))
            elif bi in (8, 9):
                q = qx(w2 * 0.10)
            quats.append(q)
        tracks.append((bi, b"".join(struct.pack("<4f", *q) for q in quats)))
    return times, tb, tracks


anims_def = [
    ("Idle", 0.07, 0.10, 0.010, 0.45),
    ("Flap", 0.55, 0.13, 0.020, 1.9),
    ("Hop",  0.32, 0.16, 0.030, 1.2),
]

# ============ 组装 GLB ============
bin_parts, bufferViews, accessors = [], [], []


def add_view(data, target=None):
    cur = sum(len(x) for x in bin_parts)
    pad = (4 - cur % 4) % 4
    if pad:
        bin_parts.append(b"\x00" * pad)
    off = cur + pad
    bin_parts.append(data)
    bv = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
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


def pack_m4(pos):
    return struct.pack(
        "<16f",
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        -pos[0], -pos[1], -pos[2], 1,
    )


ibm = b"".join(pack_m4(p) for _, p in BONES)
bvi = add_view(ibm)
ibm_acc = add_acc(bvi, 5126, len(BONES), "MAT4")

anim_defs = []
for nm, wa, ha, ba, sp in anims_def:
    times, tb, tracks = anim(nm, wa, ha, ba, sp)
    tv = add_view(tb)
    t_acc = add_acc(tv, 5126, FRAMES, "SCALAR", [0.0], [times[-1]])
    ch, sm = [], []
    for bi, qb in tracks:
        qv = add_view(qb)
        qa = add_acc(qv, 5126, FRAMES, "VEC4")
        sm.append({"input": t_acc, "output": qa, "interpolation": "LINEAR"})
        ch.append({"sampler": len(sm) - 1, "target": {"node": bi + 1, "path": "rotation"}})
    anim_defs.append({"name": nm, "channels": ch, "samplers": sm})

prims, materials = [], []
for mat_i in sorted(groups):
    g = groups[mat_i]
    pb = b"".join(struct.pack("<3f", *p) for p in g["pos"])
    nb = b"".join(struct.pack("<3f", *n) for n in g["nrm"])
    ib = b"".join(struct.pack("<I", i) for i in g["idx"])
    jb = b"".join(struct.pack("<4H", *j) for j in g["jt"])
    wb = b"".join(struct.pack("<4f", *w) for w in g["wt"])

    pvv = add_view(pb, 34962)
    mn = [min(p[k] for p in g["pos"]) for k in range(3)]
    mx = [max(p[k] for p in g["pos"]) for k in range(3)]
    pa = add_acc(pvv, 5126, len(g["pos"]), "VEC3", mn, mx)
    nvv = add_view(nb, 34962)
    na = add_acc(nvv, 5126, len(g["nrm"]), "VEC3")
    ivv = add_view(ib, 34963)
    ia = add_acc(ivv, 5125, len(g["idx"]), "SCALAR")
    jvv = add_view(jb, 34962)
    ja = add_acc(jvv, 5123, len(g["jt"]), "VEC4")
    wvv = add_view(wb, 34962)
    wacc = add_acc(wvv, 5126, len(g["wt"]), "VEC4")

    prims.append({
        "attributes": {"POSITION": pa, "NORMAL": na, "JOINTS_0": ja, "WEIGHTS_0": wacc},
        "indices": ia,
        "material": len(materials),
    })
    materials.append({
        "pbrMetallicRoughness": {
            "baseColorFactor": MATS[MAT_ORDER[mat_i]],
            "metallicFactor": 0.0,
            "roughnessFactor": 0.62,
        },
        "doubleSided": True,
    })

nodes = [
    {"name": "owl", "mesh": 0, "skin": 0, "children": [1]},
    {"name": "root", "children": [2, 4, 5, 6, 7, 8, 9, 10]},
    {"name": "body", "translation": [0, 0.38, 0], "children": [3]},
    {"name": "head", "translation": [0, 0.35, 0]},
    {"name": "wingL", "translation": [-0.38, 0.14, 0]},
    {"name": "wingR", "translation": [0.38, 0.14, 0]},
    {"name": "footL", "translation": [-0.15, -0.30, 0.02]},
    {"name": "footR", "translation": [0.15, -0.30, 0.02]},
    {"name": "quill", "translation": [0.05, 0.51, -0.05]},
    {"name": "earL", "translation": [-0.26, 0.45, 0]},
    {"name": "earR", "translation": [0.26, 0.45, 0]},
]

buf = write_glb(
    nodes=nodes,
    meshes=[{"primitives": prims}],
    accessors=accessors,
    bufferViews=bufferViews,
    buffers=[b"".join(bin_parts)],
    skins=[{"joints": list(range(1, len(BONES) + 1)), "inverseBindMatrices": ibm_acc, "skeleton": 1}],
    animations=anim_defs,
    materials=materials,
)

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, "wb") as fh:
    fh.write(buf)
print(f"已生成 {OUT}，{len(buf)/1024:.0f} KB")