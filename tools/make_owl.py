"""
用代码从零生成一只带翅膀骨骼、能扇动的猫头鹰。
整体风格：圆润、柔和的灰白羽毛，橙色喙，大眼圈（和原来那只同色系）。
导出 public/models/owl2.glb，动画名：Idle / Flap / Hop
"""
import json
import math
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(__file__))
from glb_builder import sphere, write_glb

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "models", "owl2.glb")

# ---------------- 几何：各部位的球体拼装 ----------------
parts = []  # (name, verts, faces, bone_index)

# 骨骼顺序（索引即 skin 的 joint 顺序）
# 0 根 1 身体 2 头 3 左翅 4 右翅 5 左脚 6 右脚
BONES = ["root", "body", "head", "wingL", "wingR", "footL", "footR"]

# 身体：略扁的椭球
v, f = sphere((0, 0.0, 0), 0.30, 28, 20, squash=(1.0, 1.05, 0.92))
parts.append(("body", v, f, 1))

# 头：坐在身体上方
v, f = sphere((0, 0.40, 0.02), 0.235, 28, 20, squash=(1.05, 0.95, 1.0))
parts.append(("head", v, f, 2))

# 两只耳朵小尖
for sx in (-1, 1):
    v, f = sphere((0.135 * sx, 0.60, 0.0), 0.055, 14, 10, squash=(0.7, 1.3, 0.7))
    parts.append((f"ear{sx}", v, f, 2))

# 眼睛周围的大眼圈（浅色圆盘）
for sx in (-1, 1):
    v, f = sphere((0.105 * sx, 0.44, 0.185), 0.095, 18, 14, squash=(1.0, 1.0, 0.35))
    parts.append((f"ring{sx}", v, f, 2))

# 眼球（深色）
for sx in (-1, 1):
    v, f = sphere((0.105 * sx, 0.445, 0.225), 0.052, 16, 12, squash=(1.0, 1.0, 0.8))
    parts.append((f"eye{sx}", v, f, 2))

# 喙（橙色小锥）
v, f = sphere((0, 0.375, 0.245), 0.042, 14, 10, squash=(0.85, 1.05, 1.25))
parts.append(("beak", v, f, 2))

# 翅膀：从肩膀往下垂的扁椭球，绕肩关节旋转
for sx, bone in ((-1, 3), (1, 4)):
    v, f = sphere((0.30 * sx, -0.02, 0.0), 0.185, 20, 16, squash=(0.35, 1.15, 0.85))
    parts.append((f"wing{sx}", v, f, bone))

# 爪子
for sx, bone in ((-1, 5), (1, 6)):
    v, f = sphere((0.115 * sx, -0.275, 0.03), 0.065, 14, 10, squash=(1.0, 0.55, 1.35))
    parts.append((f"foot{sx}", v, f, bone))

# 尾巴（后面一小撮）
v, f = sphere((0, -0.22, -0.19), 0.10, 14, 12, squash=(1.0, 0.55, 0.75))
parts.append(("tail", v, f, 1))

# ---------------- 合并成单个网格 ----------------
positions = []
indices = []
joints = []
weights = []
for name, verts, faces, bone in parts:
    base = len(positions)
    positions.extend(verts)
    for a, b, c in faces:
        indices.extend([base + a, base + b, base + c])
    for _ in verts:
        joints.append([bone, 0, 0, 0])
        weights.append([1.0, 0.0, 0.0, 0.0])

print(f"顶点 {len(positions)}，三角形 {len(indices)//3}")

# ---------------- 二进制数据 ----------------
def pack_vec3(arr):
    return b"".join(struct.pack("<3f", *v) for v in arr)

def pack_u16(arr):
    return b"".join(struct.pack("<H", v) for v in arr)

def pack_u32(arr):
    return b"".join(struct.pack("<I", v) for v in arr)

def pack_mat4(m):
    """m 是 4x4 行列表，glTF 要列主序"""
    flat = [m[row][col] for col in range(4) for row in range(4)]
    return struct.pack("<16f", *flat)

pos_bytes = pack_vec3(positions)
idx_bytes = pack_u32(indices)
joint_bytes = pack_u16([j for js in joints for j in js])
# glTF 规定 WEIGHTS_0 必须是 VEC4（4 个分量，和 JOINTS_0 对齐）
weight_bytes = b"".join(struct.pack("<4f", w[0], w[1], w[2], 0.0) for w in weights)

# 法线：简单地指向顶点相对身体中心的方向（够用）
normals = []
c = (0, 0.12, 0)
for p in positions:
    dx, dy, dz = p[0] - c[0], p[1] - c[1], p[2] - c[2]
    L = math.sqrt(dx*dx + dy*dy + dz*dz) or 1
    normals.append((dx/L, dy/L, dz/L))
normal_bytes = pack_vec3(normals)

# inverse bind matrices：每根骨头一个单位矩阵（共 len(BONES) 个，每个 16 个 float）
IDENTITY = [[1,0,0,0],[0,1,0,0],[0,0,1,0],[0,0,0,1]]
ibm = b"".join(pack_mat4(IDENTITY) for _ in BONES)

# 骨骼动画：翅膀上下扇动 + 身体轻微起伏
FRAMES = 40
FPS = 20

def quat_from_euler(x, y, z):
    cx, cy, cz = math.cos(x/2), math.cos(y/2), math.cos(z/2)
    sx, sy, sz = math.sin(x/2), math.sin(y/2), math.sin(z/2)
    return [
        sx*cy*cz - cx*sy*sz,
        cx*sy*cz + sx*cy*sz,
        cx*cy*sz - sx*sy*cz,
        cx*cy*cz + sx*sy*sz,
    ]

def build_anim(name, wing_amp, body_amp, head_amp):
    times = [i / FPS for i in range(FRAMES)]
    time_bytes = b"".join(struct.pack("<f", t) for t in times)

    tracks = []
    # 每根骨骼的旋转轨道
    for bi in range(len(BONES)):
        quats = []
        for i in range(FRAMES):
            t = i / FPS
            if bi == 3:      # 左翅
                ang = math.sin(t * 2 * math.pi * 1.6) * wing_amp
                quats.append(quat_from_euler(0, 0, ang))
            elif bi == 4:    # 右翅（反方向）
                ang = -math.sin(t * 2 * math.pi * 1.6) * wing_amp
                quats.append(quat_from_euler(0, 0, ang))
            elif bi == 2:    # 头
                ang = math.sin(t * 2 * math.pi * 0.7) * head_amp
                quats.append(quat_from_euler(ang, math.sin(t*2*math.pi*0.4)*head_amp, 0))
            elif bi == 1:    # 身体轻微转
                ang = math.sin(t * 2 * math.pi * 0.9) * body_amp
                quats.append(quat_from_euler(0, 0, ang))
            else:
                quats.append([0, 0, 0, 1])
        qbytes = b"".join(struct.pack("<4f", *q) for q in quats)
        tracks.append((bi, qbytes))

    return times, time_bytes, tracks


# 三个状态：平时轻微扇 / 开心频繁扇 / 跳一下
anims = [
    ("Idle", 0.12, 0.02, 0.05),
    ("Flap", 0.45, 0.05, 0.09),
    ("Hop", 0.28, 0.08, 0.12),
]

# ---------------- 组装 bufferViews / accessors ----------------
bin_parts = []
bufferViews = []
accessors = []

def add_view(data, target=None):
    while len(b"".join(bin_parts)) % 4:
        bin_parts.append(b"\x00")
    offset = len(b"".join(bin_parts))
    bin_parts.append(data)
    bv = {"buffer": 0, "byteOffset": offset, "byteLength": len(data)}
    if target:
        bv["target"] = target
    bufferViews.append(bv)
    return len(bufferViews) - 1

def add_accessor(view, comp_type, count, type_, minv=None, maxv=None):
    a = {"bufferView": view, "componentType": comp_type, "count": count, "type": type_}
    if minv: a["min"] = minv
    if maxv: a["max"] = maxv
    accessors.append(a)
    return len(accessors) - 1

# 位置
pv = add_view(pos_bytes, 34962)
pmin = [min(p[i] for p in positions) for i in range(3)]
pmax = [max(p[i] for p in positions) for i in range(3)]
p_acc = add_accessor(pv, 5126, len(positions), "VEC3", pmin, pmax)

# 法线
nv = add_view(normal_bytes, 34962)
n_acc = add_accessor(nv, 5126, len(normals), "VEC3")

# 索引
iv = add_view(idx_bytes, 34963)
i_acc = add_accessor(iv, 5125, len(indices), "SCALAR")

# 关节
jv = add_view(joint_bytes, 34962)
j_acc = add_accessor(jv, 5123, len(joints), "VEC4")

# 权重
wv = add_view(weight_bytes, 34962)
w_acc = add_accessor(wv, 5126, len(weights), "VEC4")

# 逆绑定矩阵
bv = add_view(ibm)
ibm_acc = add_accessor(bv, 5126, len(BONES), "MAT4")

# 动画数据
anim_defs = []
for name, wa, ba, ha in anims:
    times, time_bytes, tracks = build_anim(name, wa, ba, ha)
    tv = add_view(time_bytes)
    t_acc = add_accessor(tv, 5126, FRAMES, "SCALAR", [0.0], [times[-1]])

    channels = []
    samplers = []
    for bone_i, qbytes in tracks:
        qv = add_view(qbytes)
        q_acc = add_accessor(qv, 5126, FRAMES, "VEC4")
        samplers.append({"input": t_acc, "output": q_acc, "interpolation": "LINEAR"})
        channels.append({"sampler": len(samplers) - 1, "target": {"node": 0, "path": "rotation"}})

    anim_defs.append({"name": name, "channels": channels, "samplers": samplers})

# ---------------- 节点 / 骨骼 ----------------
# 节点结构：0=根（含 mesh + skin），1..7=骨骼，骨骼必须是根的子节点
nodes = [
    {"name": "owl", "mesh": 0, "skin": 0, "children": [1]},
    {"name": "root", "translation": [0, 0, 0], "children": [2, 4, 5, 6, 7]},
    {"name": "body", "translation": [0, 0, 0], "children": [3]},
    {"name": "head", "translation": [0, 0.40, 0.02]},
    {"name": "wingL", "translation": [-0.30, 0, 0]},
    {"name": "wingR", "translation": [0.30, 0, 0]},
    {"name": "footL", "translation": [-0.115, -0.275, 0.03]},
    {"name": "footR", "translation": [0.115, -0.275, 0.03]},
]

# 动画通道指向真正的骨骼节点。
# 骨骼节点 = 节点索引 1 + 骨骼序号（bone 0=root → node 1，bone 3=wingL → node 4）
for a in anim_defs:
    for ch in a["channels"]:
        bone_i = ch["sampler"]
        ch["target"]["node"] = bone_i + 1

skins = [{
    "joints": list(range(1, len(BONES) + 1)),
    "inverseBindMatrices": ibm_acc,
    "skeleton": 1,
}]

meshes = [{
    "primitives": [{
        "attributes": {"POSITION": p_acc, "NORMAL": n_acc, "JOINTS_0": j_acc, "WEIGHTS_0": w_acc},
        "indices": i_acc,
        "material": 0,
    }]
}]

materials = [{
    "pbrMetallicRoughness": {
        "baseColorFactor": [0.62, 0.62, 0.66, 1.0],
        "metallicFactor": 0.0,
        "roughnessFactor": 0.85,
    },
    "doubleSided": True,
}]

buf = write_glb(
    nodes=nodes,
    meshes=meshes,
    accessors=accessors,
    bufferViews=bufferViews,
    buffers=[b"".join(bin_parts)],
    skins=skins,
    animations=anim_defs,
    materials=materials,
)

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, "wb") as fh:
    fh.write(buf)

print(f"已生成 {OUT}")
print(f"大小 {len(buf)/1024:.1f} KB")