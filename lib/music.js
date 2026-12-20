'use client';

/**
 * 专注页的背景音乐。
 *
 * 音频文件放在 public/sounds/，由用户自己提供。
 * 文件缺失时（比如没放进来）自动隐藏对应按钮，不会出现点了没声音的按钮。
 */

export const TRACKS = [
  { key: 'canon', file: '/sounds/canon-in-d.mp3', name: '卡农', hint: '白天' },
  { key: 'kiss', file: '/sounds/kiss-the-rain.mp3', name: '雨的印记', hint: '轻快' },
  { key: 'whispers', file: '/sounds/whispers-rain.mp3', name: '雨中低语', hint: '下雨天' },
  { key: 'clair', file: '/sounds/clair-de-lune.mp3', name: '月光', hint: '夜里' },
];

/**
 * 单例播放器：换页时不会叠好几首同时响。
 * 用 <audio> 而不是 Web Audio——mp3 直接放就行，还能省内存。
 */
let sharedAudio = null;

export function getAudio() {
  if (typeof window === 'undefined') return null;
  if (!sharedAudio) {
    sharedAudio = new Audio();
    sharedAudio.loop = true;
    sharedAudio.preload = 'metadata';
    sharedAudio.volume = 0.45;
  }
  return sharedAudio;
}

export function stopMusic() {
  if (!sharedAudio) return;
  sharedAudio.pause();
  sharedAudio.currentTime = 0;
}

export function setMusicVolume(v) {
  const a = getAudio();
  if (a) a.volume = Math.min(1, Math.max(0, v));
}