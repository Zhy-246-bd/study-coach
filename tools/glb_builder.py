"""
纯 Python 手写一个带骨骼的 GLB（不依赖任何 3D 库）。
思路：顶点由球体/椭球体采样得到，每个顶点分配给一根骨头，导出 skin + 动画。
"""
import json
import struct
import math


def write_glb(nodes, meshes, accessors, bufferViews, buffers, skins=None, animations=None, materials=None):
    gltf = {
        "asset": {"version": "2.0", "generator": "hand-written"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": nodes,
        "meshes": meshes,
        "accessors": accessors,
        "bufferViews": bufferViews,
        "buffers": [{"byteLength": sum(len(b) for b in buffers)}],
    }
    if skins:
        gltf["skins"] = skins
    if animations:
        gltf["animations"] = animations
    if materials:
        gltf["materials"] = materials

    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    # 4 字节对齐补空格
    while len(json_bytes) % 4:
        json_bytes += b" "

    bin_chunk = b""
    for bv_bytes in buffers:
        bin_chunk += bv_bytes
    while len(bin_chunk) % 4:
        bin_chunk += b"\x00"

    total = 12 + 8 + len(json_bytes) + 8 + len(bin_chunk)
    out = bytearray()
    out += struct.pack("<III", 0x46546C67, 2, total)          # magic, version, length
    out += struct.pack("<II", len(json_bytes), 0x4E4F534A)     # JSON chunk
    out += json_bytes
    out += struct.pack("<II", len(bin_chunk), 0x004E4942)      # BIN chunk
    out += bin_chunk
    return bytes(out)


def sphere(center, radius, seg=24, ring=16, squash=(1.0, 1.0, 1.0)):
    """UV 球采样，返回顶点和三角形索引"""
    verts = []
    for i in range(ring + 1):
        v = i / ring
        phi = v * math.pi
        for j in range(seg):
            u = j / seg
            theta = u * 2 * math.pi
            x = math.sin(phi) * math.cos(theta)
            y = math.cos(phi)
            z = math.sin(phi) * math.sin(theta)
            verts.append((
                center[0] + x * radius * squash[0],
                center[1] + y * radius * squash[1],
                center[2] + z * radius * squash[2],
            ))

    faces = []
    for i in range(ring):
        for j in range(seg):
            a = i * seg + j
            b = i * seg + (j + 1) % seg
            c = (i + 1) * seg + j
            d = (i + 1) * seg + (j + 1) % seg
            faces.append((a, c, b))
            faces.append((b, c, d))
    return verts, faces