'use client';

/**
 * 把用户选的图片压到指定尺寸内，输出 data URL。
 *
 * 为什么要在前端压：
 * 手机拍的照片轻松 3–5MB，直接 base64 之后接近 7MB，
 * 接口传不动，数据库也不该存这么大的字符串。
 * 压到长边 1080、质量 0.75，动态配图够用了。
 */
export function compressImage(file, { maxSide = 1080, quality = 0.75 } = {}) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('没有选图片'));
      return;
    }
    if (!file.type.startsWith('image/')) {
      reject(new Error('只能选图片'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读不了这张图'));

    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('这张图打不开'));

      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);

        // 依次降质量，直到小于 500KB（base64 前）
        let q = quality;
        let dataUrl = canvas.toDataURL('image/jpeg', q);
        while (dataUrl.length > 500_000 && q > 0.4) {
          q -= 0.1;
          dataUrl = canvas.toDataURL('image/jpeg', q);
        }

        resolve(dataUrl);
      };

      img.src = reader.result;
    };

    reader.readAsDataURL(file);
  });
}