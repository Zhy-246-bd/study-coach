'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

const GOAL_TYPES = [
  { value: 'exam', label: '考试（期末 / 考研）' },
  { value: 'skill', label: '技能（语言 / 工具）' },
  { value: 'cert', label: '认证（刷题 + 模考）' },
  { value: 'project', label: '项目（有交付物）' },
  { value: 'other', label: '其他' },
];

const WEEKDAYS = [
  { v: 1, l: '一' },
  { v: 2, l: '二' },
  { v: 3, l: '三' },
  { v: 4, l: '四' },
  { v: 5, l: '五' },
  { v: 6, l: '六' },
  { v: 7, l: '日' },
];

function todayISO() {
  const d = new Date();
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

export default function PlanForm() {
  const router = useRouter();
  const [form, setForm] = useState({
    title: '考研数学一',
    goal_type: 'exam',
    description: '高数基础看完，线代刚看前 2 章，目标 120 分',
    total_days: 30,
    start_date: todayISO(),
    workday_hours: 3,
    weekend_hours: 5,
    disabled_weekdays: [3],
    weak_points: '定积分换元，级数收敛判断，线代特征值',
    ability: 3,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const toggleDay = (d) =>
    setForm((f) => ({
      ...f,
      disabled_weekdays: f.disabled_weekdays.includes(d)
        ? f.disabled_weekdays.filter((x) => x !== d)
        : [...f.disabled_weekdays, d].sort((a, b) => a - b),
    }));

  async function submit(e) {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const res = await fetch('/api/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          total_days: Number(form.total_days),
          workday_hours: Number(form.workday_hours),
          weekend_hours: Number(form.weekend_hours),
          ability: Number(form.ability),
          weak_points: form.weak_points.split(/[,，、\s]+/).filter(Boolean),
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '生成失败');
      router.push(`/plan/${data.id}`);
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <div className="field">
        <label htmlFor="title">学习目标</label>
        <input
          id="title"
          type="text"
          value={form.title}
          onChange={(e) => set('title', e.target.value)}
          placeholder="比如：考研数学一"
        />
      </div>

      <div className="field">
        <label htmlFor="type">目标类型</label>
        <select id="type" value={form.goal_type} onChange={(e) => set('goal_type', e.target.value)}>
          {GOAL_TYPES.map((g) => (
            <option key={g.value} value={g.value}>{g.label}</option>
          ))}
        </select>
      </div>

      <div className="field">
        <label htmlFor="desc">现在到哪一步了</label>
        <textarea
          id="desc"
          value={form.description}
          onChange={(e) => set('description', e.target.value)}
          placeholder="越具体，计划越准"
        />
      </div>

      <div className="row">
        <div className="field">
          <label htmlFor="days">总天数</label>
          <input
            id="days"
            type="number"
            min="7"
            max="120"
            value={form.total_days}
            onChange={(e) => set('total_days', e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="start">开始日期</label>
          <input
            id="start"
            type="date"
            value={form.start_date}
            onChange={(e) => set('start_date', e.target.value)}
          />
        </div>
      </div>

      <div className="row">
        <div className="field">
          <label htmlFor="wd">工作日（小时）</label>
          <input
            id="wd"
            type="number"
            step="0.5"
            min="0.5"
            max="12"
            value={form.workday_hours}
            onChange={(e) => set('workday_hours', e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="we">周末（小时）</label>
          <input
            id="we"
            type="number"
            step="0.5"
            min="0.5"
            max="12"
            value={form.weekend_hours}
            onChange={(e) => set('weekend_hours', e.target.value)}
          />
        </div>
      </div>

      <div className="field">
        <label>哪几天不能学</label>
        <div className="weekdays">
          {WEEKDAYS.map((d) => (
            <button
              type="button"
              key={d.v}
              className={`wd ${form.disabled_weekdays.includes(d.v) ? 'on' : ''}`}
              onClick={() => toggleDay(d.v)}
            >
              {d.l}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <label htmlFor="weak">薄弱点（逗号分隔）</label>
        <input
          id="weak"
          type="text"
          value={form.weak_points}
          onChange={(e) => set('weak_points', e.target.value)}
          placeholder="定积分换元，级数收敛"
        />
      </div>

      <div className="field">
        <label htmlFor="ability">自评能力：{form.ability} / 5</label>
        <input
          id="ability"
          type="range"
          min="1"
          max="5"
          step="1"
          value={form.ability}
          onChange={(e) => set('ability', e.target.value)}
          style={{ width: '100%' }}
        />
      </div>

      <button className="primary" type="submit" disabled={loading}>
        {loading ? '生成中…（10–30 秒）' : '生成计划'}
      </button>

      {error && <div className="error-inline">{error}</div>}
      {loading && (
        <p className="muted" style={{ marginTop: '10px' }}>
          模型要先分阶段，再逐阶段排节奏，稍等。
        </p>
      )}
    </form>
  );
}
