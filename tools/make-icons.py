# 生成 PWA 图标：一个白勾 + 主色背景。不依赖字体，避免中文字体路径问题。
# 用法：python tools/make-icons.py

import os
from PIL import Image, ImageDraw

BG = (47, 111, 94, 255)      # --accent
WHITE = (255, 255, 255, 255)
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "icons")


def draw(size, radius_ratio, content_scale, path):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    if radius_ratio > 0:
        d.rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * radius_ratio), fill=BG)
    else:
        d.rectangle([0, 0, size, size], fill=BG)

    cx = cy = size / 2
    # 单位坐标（以 512 为基准），再按实际尺寸缩放
    pts = [(-104, -8), (-16, 76), (104, -82)]
    pts = [(cx + x * content_scale * size / 512, cy + y * content_scale * size / 512) for x, y in pts]
    width = max(2, int(46 * content_scale * size / 512))

    d.line(pts, fill=WHITE, width=width, joint="curve")
    r = width / 2
    for p in (pts[0], pts[-1]):
        d.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=WHITE)

    img.save(path)
    print("wrote", os.path.relpath(path))


os.makedirs(OUT, exist_ok=True)

draw(512, 0.22, 1.0, os.path.join(OUT, "icon-512.png"))
draw(192, 0.22, 1.0, os.path.join(OUT, "icon-192.png"))
# maskable：内容缩到 80% 安全区，背景铺满，不圆角
draw(512, 0.0, 0.78, os.path.join(OUT, "icon-maskable-512.png"))
# iOS 主屏图标：系统自己加圆角，所以不要自己切
draw(180, 0.0, 1.0, os.path.join(OUT, "apple-touch-icon.png"))
