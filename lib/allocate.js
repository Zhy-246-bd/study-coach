// 阶段比例 → 天数。
// 用"最大余数法"分配，保证总和精确等于总天数，且每阶段不少于 3 天。
// 这一步刻意不让模型做：模型算除法会出错，代码不会。

export function allocateDays(total, weights, minPerPhase = 3) {
  const n = weights.length;
  if (n === 0) throw new Error('没有阶段可分配');

  if (total < minPerPhase * n) {
    throw new Error(
      `可用学习日只有 ${total} 天，${n} 个阶段每阶段至少 ${minPerPhase} 天，放不下。` +
        '请减少阶段数，或延长总天数、减少禁用日。',
    );
  }

  const sum = weights.reduce((a, b) => a + b, 0);
  const raw = weights.map((w) => (total * w) / sum);

  // 先取整数部分
  const alloc = raw.map(Math.floor);
  let left = total - alloc.reduce((a, b) => a + b, 0);

  // 余数大的先补 1 天；余数相同则看原始值，再相同按顺序
  const order = raw
    .map((_, i) => i)
    .sort((a, b) => {
      const ra = raw[a] - alloc[a];
      const rb = raw[b] - alloc[b];
      if (Math.abs(rb - ra) > 1e-9) return rb - ra;
      if (Math.abs(raw[b] - raw[a]) > 1e-9) return raw[b] - raw[a];
      return a - b;
    });
  for (let i = 0; i < left; i++) alloc[order[i % n]]++;

  // 兜底：任何阶段不足 minPerPhase，就从天数最多的阶段借
  for (let guard = 0; guard < 10000; guard++) {
    let minI = 0;
    let maxI = 0;
    for (let i = 1; i < n; i++) {
      if (alloc[i] < alloc[minI]) minI = i;
      if (alloc[i] > alloc[maxI]) maxI = i;
    }
    if (alloc[minI] >= minPerPhase) break;
    if (alloc[maxI] <= minPerPhase) throw new Error('无法满足"每阶段至少 3 天"的约束');
    alloc[maxI]--;
    alloc[minI]++;
  }

  return alloc;
}
