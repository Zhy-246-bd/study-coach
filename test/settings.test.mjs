// 设置与隐私的回归测试
//
// 重点：
//   - 设置项校验（范围、格式、未知项拒绝）
//   - 默认值
//   - 隐私开关的字段语义
//   - user_settings 的 kv 结构（一个用户一行，不是 key/value 表）
//
//   node test/settings.test.mjs

import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS,
  normalizeSetting,
  WRITABLE_KEYS,
} from '../lib/user-settings.js';

let pass = 0, fail = 0;
const failures = [];
function test(name, fn) {
  try { fn(); pass++; console.log(`  ok   ${name}`); }
  catch (e) { fail++; failures.push([name, e]); console.log(`  FAIL ${name}`); console.log(`       ${e.message}`); }
}
function section(t) { console.log(`\n=== ${t} ===`); }

/* ---------------- 默认值 ---------------- */

section('默认设置');

test('默认值包含所有设置项', () => {
  for (const k of [
    'pet_memory', 'pet_quiet_start', 'pet_quiet_end', 'pet_proactive', 'pet_float',
    'daily_budget', 'remind_time', 'focus_minutes', 'break_minutes',
    'theme', 'show_task', 'show_status', 'show_hours',
  ]) {
    assert.ok(k in DEFAULT_SETTINGS, `缺少默认项 ${k}`);
  }
});

test('记忆默认开启（用户没设过就是开）', () => {
  assert.equal(DEFAULT_SETTINGS.pet_memory, true);
});

test('主动提醒默认开启', () => {
  assert.equal(DEFAULT_SETTINGS.pet_proactive, true);
});

test('悬浮显示默认开启', () => {
  assert.equal(DEFAULT_SETTINGS.pet_float, true);
});

test('免打扰默认 23-7', () => {
  assert.equal(DEFAULT_SETTINGS.pet_quiet_start, 23);
  assert.equal(DEFAULT_SETTINGS.pet_quiet_end, 7);
});

test('隐私默认：show_task 关，show_status/show_hours 开', () => {
  assert.equal(DEFAULT_SETTINGS.show_task, false);
  assert.equal(DEFAULT_SETTINGS.show_status, true);
  assert.equal(DEFAULT_SETTINGS.show_hours, true);
});

test('主题默认浅色（不再跟随系统）', () => {
  assert.equal(DEFAULT_SETTINGS.theme, 'light');
});

test('专注默认 25 分钟 / 休息 5 分钟', () => {
  assert.equal(DEFAULT_SETTINGS.focus_minutes, 25);
  assert.equal(DEFAULT_SETTINGS.break_minutes, 5);
});

test('提醒时间默认 09:00', () => {
  assert.equal(DEFAULT_SETTINGS.remind_time, '09:00');
});

/* ---------------- 校验 ---------------- */

section('设置项校验');

test('theme 只接受 light / dark（旧的 system 归一成浅色）', () => {
  assert.equal(normalizeSetting('theme', 'dark').ok, true);
  assert.equal(normalizeSetting('theme', 'light').ok, true);
  assert.equal(normalizeSetting('theme', 'system').ok, true);
  assert.equal(normalizeSetting('theme', 'system').value, 'light');
  assert.equal(normalizeSetting('theme', 'blue').ok, false);
  assert.equal(normalizeSetting('theme', '').ok, false);
});

test('remind_time 接受 HH:MM，拒绝非法', () => {
  assert.equal(normalizeSetting('remind_time', '08:30').value, '08:30');
  assert.equal(normalizeSetting('remind_time', '8:5').ok, false);
  assert.equal(normalizeSetting('remind_time', '25:00').ok, false);
  assert.equal(normalizeSetting('remind_time', 'abc').ok, false);
});

test('remind_time 补零（8:05 → 08:05）', () => {
  assert.equal(normalizeSetting('remind_time', '8:05').value, '08:05');
});

test('daily_budget 范围 0.5–16', () => {
  assert.equal(normalizeSetting('daily_budget', 3).ok, true);
  assert.equal(normalizeSetting('daily_budget', 0.5).ok, true);
  assert.equal(normalizeSetting('daily_budget', 16).ok, true);
  assert.equal(normalizeSetting('daily_budget', 0.4).ok, false);
  assert.equal(normalizeSetting('daily_budget', 17).ok, false);
  assert.equal(normalizeSetting('daily_budget', 'abc').ok, false);
});

test('daily_budget 取一位小数', () => {
  assert.equal(normalizeSetting('daily_budget', 2.55).value, 2.6);
});

test('免打扰小时 0–23', () => {
  assert.equal(normalizeSetting('pet_quiet_start', 23).ok, true);
  assert.equal(normalizeSetting('pet_quiet_start', 0).ok, true);
  assert.equal(normalizeSetting('pet_quiet_start', 24).ok, false);
  assert.equal(normalizeSetting('pet_quiet_start', -1).ok, false);
});

test('focus_minutes 范围 5–180', () => {
  assert.equal(normalizeSetting('focus_minutes', 25).ok, true);
  assert.equal(normalizeSetting('focus_minutes', 5).ok, true);
  assert.equal(normalizeSetting('focus_minutes', 180).ok, true);
  assert.equal(normalizeSetting('focus_minutes', 3).ok, false);
  assert.equal(normalizeSetting('focus_minutes', 200).ok, false);
});

test('break_minutes 范围 1–60', () => {
  assert.equal(normalizeSetting('break_minutes', 5).ok, true);
  assert.equal(normalizeSetting('break_minutes', 0).ok, false);
  assert.equal(normalizeSetting('break_minutes', 61).ok, false);
});

test('布尔项接受 true/false/1/0/字符串', () => {
  assert.equal(normalizeSetting('pet_memory', true).value, true);
  assert.equal(normalizeSetting('pet_memory', false).value, false);
  assert.equal(normalizeSetting('pet_memory', 1).value, true);
  assert.equal(normalizeSetting('pet_memory', '1').value, true);
  assert.equal(normalizeSetting('pet_memory', 0).value, false);
});

test('未知设置项拒绝', () => {
  assert.equal(normalizeSetting('evil_key', 1).ok, false);
  assert.equal(normalizeSetting('', 1).ok, false);
});

test('WRITABLE_KEYS 覆盖所有可写项', () => {
  for (const k of ['theme', 'remind_time', 'daily_budget', 'pet_memory',
    'pet_quiet_start', 'pet_quiet_end', 'show_task', 'show_status', 'show_hours',
    'focus_minutes', 'break_minutes', 'pet_proactive', 'pet_float']) {
    assert.ok(WRITABLE_KEYS.includes(k), `缺少可写项 ${k}`);
  }
});

/* ---------------- 隐私语义 ---------------- */

section('隐私开关语义');

test('show_task 默认关（搭子看不到我完成的任务名）', () => {
  assert.equal(DEFAULT_SETTINGS.show_task, false);
});

test('show_status 默认开（搭子能看到我今天做了多少）', () => {
  assert.equal(DEFAULT_SETTINGS.show_status, true);
});

test('show_hours 默认开（搭子能看到我今天的时长）', () => {
  assert.equal(DEFAULT_SETTINGS.show_hours, true);
});

test('隐私开关可以关掉', () => {
  assert.equal(normalizeSetting('show_status', false).value, false);
  assert.equal(normalizeSetting('show_hours', false).value, false);
  assert.equal(normalizeSetting('show_task', false).value, false);
});

/* ---------------- 结果 ---------------- */

console.log(`\n通过 ${pass}，失败 ${fail}`);
if (fail > 0) {
  console.log('\n失败项：');
  for (const [n, e] of failures) console.log(`  - ${n}: ${e.message}`);
  process.exit(1);
}
