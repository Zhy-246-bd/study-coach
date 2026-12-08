'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { postJSON } from '@/lib/fetcher';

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
    conditions: '',
    syllabus: '',
    ability: 3,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [canRetry, setCanRetry] = useState(false);
  const [smart, setSmart] = useState('');
  const [parsing, setParsing] = useState(false);
  const [parsed, setParsed] = useState(null);
  const [parseError, setParseError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadInfo, setUploadInfo] = useState('');
  const [uploadError, setUploadError] = useState('');
  const fileRef = useRef(null);

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  async function onUpload(e) {
    const file = e.target.files?.[0];
    if (!file || uploading) return;

    setUploading(true);
    setUploadError('');
    setUploadInfo('');

    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/parse-file', { method: 'POST', body: fd }).then((r) =>
        r.json(),
      );

      if (!res || res.error) throw new Error(res?.error || '解析失败');

      setForm((f) => ({ ...f, syllabus: res.outlineText }));

      const how =
        res.method === 'heading'
          ? '从章节标题里读出来的'
          : res.method === 'slide-title'
            ? '用每页标题拼的'
            : 'AI 读内容归纳的';
      setUploadInfo(
        `已解析 ${res.pages} 页，${how}，共 ${res.outline.length} 条。下面可以直接改。`,
      );
    } catch (err) {
      setUploadError(err.message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  const toggleDay = (d) =>
    setForm((f) => ({
      ...f,
      disabled_weekdays: f.disabled_weekdays.includes(d)
        ? f.disabled_weekdays.filter((x) => x !== d)
        : [...f.disabled_weekdays, d].sort((a, b) => a - b),
    }));

  // 前端先挡一遍，不用等服务端返回才知道填错了
  function validate() {
    if (!form.title.trim()) return '先给这个目标起个名字';

    const days = Number(form.total_days);
    if (!Number.isInteger(days) || days < 7 || days > 120) {
      return '总天数要在 7–120 天之间';
    }

    const wd = Number(form.workday_hours);
    const we = Number(form.weekend_hours);
    if (!(wd >= 0.5 && wd <= 12)) return '工作日时长要在 0.5–12 小时之间';
    if (!(we >= 0.5 && we <= 12)) return '周末时长要在 0.5–12 小时之间';

    if (form.disabled_weekdays.length >= 6) return '不能把 6 天及以上都设为不能学';

    return '';
  }

  async function runGenerate() {
    const problem = validate();
    if (problem) {
      setError(problem);
      setCanRetry(false);
      return;
    }

    setLoading(true);
    setError('');
    setCanRetry(false);

    try {
      const data = await postJSON('/api/plan', {
        ...form,
        total_days: Number(form.total_days),
        workday_hours: Number(form.workday_hours),
        weekend_hours: Number(form.weekend_hours),
        ability: Number(form.ability),
        weak_points: form.weak_points.split(/[,，、\s]+/).filter(Boolean),
        conditions: form.conditions,
        syllabus: form.syllabus,
      });

      router.push(`/plan/${data.id}`);
    } catch (err) {
      setError(err.message);
      setCanRetry(true);
      setLoading(false);
    }
  }

  async function parseGoal() {
    const text = smart.trim();
    if (text.length < 4 || parsing) return;

    setParsing(true);
    setParseError('');
    setParsed(null);

    try {
      const res = await fetch('/api/parse-goal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      }).then((r) => r.json());

      if (!res || res.error) throw new Error(res?.error || '识别失败');

      setForm((f) => ({
        ...f,
        title: res.title || f.title,
        goal_type: res.goal_type || f.goal_type,
        description: `${res.description || f.description}。原话：${text}`.slice(0, 160),
        total_days: res.total_days || f.total_days,
        workday_hours: res.workday_hours || f.workday_hours,
        weekend_hours: res.weekend_hours || f.weekend_hours,
        weak_points: (res.weak_points || []).join('，'),
        conditions: res.conditions || f.conditions,
        syllabus: res.syllabus || f.syllabus,
      }));

      setParsed(res);
    } catch (err) {
      setParseError(err.message);
    } finally {
      setParsing(false);
    }
  }

  function submit(e) {
    e.preventDefault();
    runGenerate();
  }

  return (
    <form onSubmit={submit}>
      <div className="smart-box">
        <label className="smart-label" htmlFor="smart">用你自己的话说说</label>
        <textarea
          id="smart"
          rows={3}
          value={smart}
          onChange={(e) => setSmart(e.target.value)}
          placeholder="例：四级考了两次都没过，听力最差，12 月 14 号考试，每天只能晚上学一小时"
        />
        <div className="smart-foot">
          <span className="muted">写清楚考试时间、每天能学多久、哪块最弱，排出来更准</span>
          <button
            className="btn-sm"
            type="button"
            onClick={parseGoal}
            disabled={parsing || smart.trim().length < 4}
          >
            {parsing ? '识别中…' : '帮我识别'}
          </button>
        </div>

        {parseError && <div className="error-inline">{parseError}</div>}

        {parsed && (
          <div className="smart-result">
            <b>{parsed.title}</b>
            <span>{parsed.total_days} 天</span>
            <span>工作日 {parsed.workday_hours}h</span>
            <span>周末 {parsed.weekend_hours}h</span>
            {parsed.weak_points?.length > 0 && <span>薄弱：{parsed.weak_points.join('、')}</span>}
          </div>
        )}
      </div>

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
        <div className="syl-head">
          <label htmlFor="syl">课程大纲 / 资料（决定计划准不准）</label>
          <button
            className="btn-sm"
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
          >
            {uploading ? '解析中…' : '上传课件自动提取'}
          </button>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept=".pptx,.pdf"
          hidden
          onChange={onUpload}
        />

        <textarea
          id="syl"
          rows={6}
          value={form.syllabus}
          onChange={(e) => set('syllabus', e.target.value)}
          placeholder={
            '把教材目录、课件标题、老师划的重点粘进来，一行一条。例：\n第一章 数字经济概述\n第二章 数据要素与确权\n第三章 平台经济与垄断\n第四章 数字治理'
          }
        />

        {uploadInfo && <p className="upload-info">{uploadInfo}</p>}
        {uploadError && <div className="error-inline">{uploadError}</div>}

        <p className="field-hint">
          支持 .pptx / .pdf（15MB 内）。没目录也没关系：会自动归纳成章节。提取结果出来记得看一眼、能改。
        </p>
      </div>

      <div className="field">
        <label htmlFor="cond">你的条件 / 习惯（很重要）</label>
        <textarea
          id="cond"
          rows={3}
          value={form.conditions}
          onChange={(e) => set('conditions', e.target.value)}
          placeholder="例：只有晚上 9 点后有空；数学基础差；必须用学校的教材"
        />
        <p className="field-hint">
          写清楚：什么时间能学、有什么资料限制、哪些内容不能碰。</p>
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

      {!form.syllabus.trim() && (
        <div className="warn-inline">
          没填课程大纲，生成的是**通用备考节奏**，具体章节是 AI 猜的，可能和你的课对不上。
        </div>
      )}

      <button className="primary" type="submit" disabled={loading}>
        {loading ? '生成中…（10–30 秒）' : '生成计划'}
      </button>

      {error && (
        <div className="error-inline">
          {error}
          {canRetry && (
            <button type="button" className="retry" onClick={runGenerate} disabled={loading}>
              重试
            </button>
          )}
        </div>
      )}
      {loading && (
        <p className="muted" style={{ marginTop: '10px' }}>
          模型要先分阶段，再逐阶段排节奏，稍等。
        </p>
      )}
    </form>
  );
}
