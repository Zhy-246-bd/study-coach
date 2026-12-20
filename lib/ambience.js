'use client';

/**
 * 用 Web Audio 实时合成环境音。
 *
 * 为什么不下载音频文件：
 *   1. 版权说不清，课程要求"搬运要标出处"，干脆不搬
 *   2. 一首 mp3 一到几 MB，为了听个背景音不值
 *   3. 合成出来的可以无缝循环，不会有接缝
 *
 * 三个音色：
 *   rain  雨声 —— 白噪音 + 低通滤波 + 缓慢起伏，模拟雨打在窗上
 *   brown 棕噪音 —— 比白噪音低沉，像远处的车流/翻书声
 *   night 夜声 —— 棕噪音 + 极轻的高频，像夏夜
 *
 * 全部用 ScriptProcessor 之外的现代接口（AudioWorklet 需要单独文件，
 * 这里用 BufferSource + 循环播放更简单，也不需要异步加载模块）。
 */

const SAMPLE_RATE = 44100;
/** 缓冲区 5 秒，循环播放（首尾做淡入淡出，听不出接缝） */
const DURATION = 5;

/** 生成一段可无缝循环的噪声缓冲 */
function makeNoiseBuffer(ctx, kind) {
  const len = SAMPLE_RATE * DURATION;
  const buffer = ctx.createBuffer(1, len, SAMPLE_RATE);
  const data = buffer.getChannelData(0);

  if (kind === 'brown') {
    // 棕噪音：对白噪音做积分（低通），低频更重，听感更"厚"
    let last = 0;
    for (let i = 0; i < len; i += 1) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.5;
    }
  } else {
    // 白噪音：均匀分布
    for (let i = 0; i < len; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
  }

  // 首尾各 0.15 秒交叉淡入淡出，循环时不咔哒
  const fade = Math.floor(SAMPLE_RATE * 0.15);
  for (let i = 0; i < fade; i += 1) {
    const k = i / fade;
    data[i] *= k;
    data[len - 1 - i] *= k;
  }

  return buffer;
}

export class Ambience {
  constructor() {
    this.ctx = null;
    this.nodes = [];
    this.current = null;
    this.volume = 0.5;
  }

  /** 懒初始化：浏览器要求用户手势后才能开音频 */
  _ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error('这个浏览器不支持环境音');
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  _teardown() {
    for (const n of this.nodes) {
      try {
        n.stop?.();
        n.disconnect?.();
      } catch {
        /* 已经停了 */
      }
    }
    this.nodes = [];
    this.current = null;
  }

  /** 播放某个音色；重复调用同一个音色不重新开始 */
  play(kind) {
    if (this.current === kind) return;
    const ctx = this._ensure();
    this._teardown();

    const master = ctx.createGain();
    master.gain.setValueAtTime(0, ctx.currentTime);
    master.gain.linearRampToValueAtTime(this.volume, ctx.currentTime + 1.2); // 淡入
    master.connect(ctx.destination);

    let srcKind = 'white';
    if (kind === 'rain') srcKind = 'white';
    if (kind === 'brown' || kind === 'night') srcKind = 'brown';

    const src = ctx.createBufferSource();
    src.buffer = makeNoiseBuffer(ctx, srcKind);
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    if (kind === 'rain') {
      // 雨：收掉过低的隆隆声，留中高频的"沙沙"
      filter.type = 'highpass';
      filter.frequency.value = 420;
      filter.Q.value = 0.5;
    } else if (kind === 'night') {
      filter.type = 'lowpass';
      filter.frequency.value = 1100;
    } else {
      filter.type = 'lowpass';
      filter.frequency.value = 700;
    }

    src.connect(filter);
    filter.connect(master);
    src.start();

    // 雨声加一层很慢的音量起伏，像风带着雨变大变小
    let lfo = null;
    let lfoGain = null;
    if (kind === 'rain') {
      lfo = ctx.createOscillator();
      lfo.frequency.value = 0.07; // 约 14 秒一个来回
      lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.18;
      lfo.connect(lfoGain);
      lfoGain.connect(master.gain);
      lfo.start();
    }

    this.nodes = [src, filter, master, lfo, lfoGain].filter(Boolean);
    if (this.nodes.length === 3) this.nodes = this.nodes.filter((x) => x);
    this.master = master;
    this.current = kind;
  }

  stop() {
    if (!this.ctx) return;
    const master = this.master;
    if (master) {
      // 淡出后再拆，不要突然断掉
      try {
        master.gain.cancelScheduledValues(this.ctx.currentTime);
        master.gain.setValueAtTime(master.gain.value, this.ctx.currentTime);
        master.gain.linearRampToValueAtTime(0, this.ctx.currentTime + 0.6);
      } catch {
        /* ignore */
      }
    }
    const nodes = this.nodes;
    this.nodes = [];
    this.master = null;
    this.current = null;
    setTimeout(() => {
      for (const n of nodes) {
        try {
          n.stop?.();
          n.disconnect?.();
        } catch {
          /* ignore */
        }
      }
    }, 700);
  }

  setVolume(v) {
    this.volume = Math.min(1, Math.max(0, v));
    if (this.master && this.ctx) {
      try {
        this.master.gain.cancelScheduledValues(this.ctx.currentTime);
        this.master.gain.setValueAtTime(this.volume, this.ctx.currentTime);
      } catch {
        /* ignore */
      }
    }
  }

  destroy() {
    this._teardown();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

export const SOUNDS = [
  { key: 'rain', label: '雨声' },
  { key: 'brown', label: '低噪' },
  { key: 'night', label: '夜声' },
];