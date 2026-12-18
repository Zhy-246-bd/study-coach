from __future__ import annotations
import sys
from pathlib import Path
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent.parent / "owl3d" / "tools"))
from glb_io import load_glb, accessor

gltf, blob = load_glb(HERE / ".." / "public" / "models" / "owl.glb")
prim = gltf["meshes"][0]["primitives"][0]
pos = accessor(gltf, blob, prim["attributes"]["POSITION"]).astype(np.float32)

# Z-up -> Y-up
P = np.stack([pos[:, 0], pos[:, 2], -pos[:, 1]], axis=1)
mn, mx = P.min(0), P.max(0)
H = mx[1] - mn[1]
Pn = P.copy()
Pn[:, 0] -= (mn[0] + mx[0]) / 2
Pn[:, 1] -= mn[1]
Pn[:, 2] -= (mn[2] + mx[2]) / 2
Pn /= H

X, Y, Z = Pn[:, 0], Pn[:, 1], Pn[:, 2]
print("归一化后范围: X", round(float(X.min()),3), round(float(X.max()),3),
      "Y", round(float(Y.min()),3), round(float(Y.max()),3),
      "Z", round(float(Z.min()),3), round(float(Z.max()),3))

# 逐层看 X 的最大范围，找出"身体"和"翅膀"的分界
print("\n各高度的 X 范围:")
for k in range(10, -1, -1):
    lo, hi = k/10, (k+1)/10
    m = (Y >= lo) & (Y < hi)
    if m.sum() < 10: continue
    xs = X[m]
    zs = Z[m]
    print(f"  Y {lo:.1f}~{hi:.1f}: N={m.sum():5d}  X[{xs.min():.2f},{xs.max():.2f}]  中位|X|={np.median(np.abs(xs)):.2f}  Z[{zs.min():.2f},{zs.max():.2f}]")

# 找最外侧：|X| > 0.30 的点在哪些高度
print("\n|X| > 0.30 的点的分布:")
outer = np.abs(X) > 0.30
print(f"  共 {outer.sum()} 个点")
if outer.sum():
    print(f"  Y 范围: {Y[outer].min():.2f} ~ {Y[outer].max():.2f}")
    print(f"  Z 范围: {Z[outer].min():.2f} ~ {Z[outer].max():.2f}")
    for k in range(10):
        lo, hi = k/10, (k+1)/10
        m = outer & (Y >= lo) & (Y < hi)
        if m.sum():
            print(f"    Y {lo:.1f}~{hi:.1f}: {m.sum()} 个")