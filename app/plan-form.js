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
    title: '',
    goal_type: 'exam',
    description: '',
    total_days: 30,
    start_date: todayISO(),
    workday_hours: 2,
    weekend_hours: 3,
    disabled_weekdays: [],
    weak_points: '',
    conditions: '',
    syllabus: '',
    ability: 3,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [canRetry, setCanRetry] = useState(false);
  /** 冲突确认面板的数据：有值说明正在等用户决定 */
  const [pending, setPending] = useState(null);
  /** 正在提交确认，防重复点击 */
  const [confirming, setConfirming] = useState(false);
  const [smart, setSmart] = useState('');
  const [parsing, setParsing] = useState(false);
  const [parsed, setParsed] = useState(null);
  const [parseError, setParseError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadInfo, setUploadInfo] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [groups, setGroups] = useState([]); // [{ name, meta, text }]
  const [failedFiles, setFailedFiles] = useState([]);
  const fileRef = useRef(null);

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  /** 把分组 + 手动补充拼成最终交给 AI 的大纲 */
  function buildSyllabus() {
    const parts = [];
    for (const g of groups) {
      const body = g.text.trim();
      if (body) parts.push(`【${g.name}】\n${body}`);
    }
    const manual = form.syllabus.trim();
    if (manual) parts.push(`【手动补充】\n${manual}`);
    return parts.join('\n\n');
  }

  async function uploadFiles(fileList) {
    const files = Array.from(fileList || []).filter(Boolean);
    if (!files.length || uploading) return;

    setUploading(true);
    setUploadError('');
    setUploadInfo('');

    try {
      const fd = new FormData();
      for (const f of files) fd.append('file', f);

      const res = await fetch('/api/parse-file', { method: 'POST', body: fd }).then((r) =>
        r.json(),
      );

      if (!res || res.error) {
        if (res?.files) setFailedFiles(res.files.filter((x) => !x.ok));
        throw new Error(res?.error || '解析失败');
      }

      const okFiles = (res.files || []).filter((f) => f.ok && f.outline?.length);
      const badFiles = (res.files || []).filter((f) => !f.ok);

      // 按文件分组，同名文件覆盖而不是重复
      setGroups((prev) => {
        const next = [...prev];
        for (const f of okFiles) {
          const meta = `${f.pages} 页 · ${
            f.method === 'heading' ? '章节标题' : f.method === 'slide-title' ? '页标题' : 'AI 归纳'
          }`;
          const idx = next.findIndex((g) => g.name === f.name);
          if (idx >= 0) next[idx] = { name: f.name, meta, text: f.outline.join('\n') };
          else next.push({ name: f.name, meta, text: f.outline.join('\n') });
        }
        return next;
      });

      setFailedFiles(badFiles);

      // 提示里给"当前总分组数"，避免两次上传各说各的
      const names = new Set(groups.map((g) => g.name));
      for (const f of okFiles) names.add(f.name);
      setUploadInfo(
        badFiles.length
          ? `本次 ${okFiles.length} 个成功、${badFiles.length} 个没读出内容（见下方红条）`
          : `本次解析 ${okFiles.length} 个文件，当前共 ${names.size} 个文件分组`,
      );
    } catch (err) {
      setUploadError(err.message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  function dropGroup(i) {
    setGroups((gs) => gs.filter((_, idx) => idx !== i));
  }

  function editGroup(i, text) {
    setGroups((gs) => gs.map((g, idx) => (idx === i ? { ...g, text } : g)));
  }

  function onDrop(e) {
    e.preventDefault();
    setDragging(false);
    uploadFiles(e.dataTransfer?.files);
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
    if (!Number.isInteger(days) || days < 1 || days > 120) {
      return '天数要在 1–120 天之间';
    }

    const wd = Number(form.workday_hours);
    const we = Number(form.weekend_hours);
    if (!(wd >= 0.2 && wd <= 12)) return '工作日时长要在 0.2–12 小时之间';
    if (!(we >= 0.2 && we <= 12)) return '周末时长要在 0.2–12 小时之间';

    if (form.disabled_weekdays.length >= 6) return '不能把 6 天及以上都设为不能学';

    return '';
  }

  /** 把小时换成"X 分钟"，让 0.33 这种值一眼看懂 */
  function minutesOf(h) {
    const n = Number(h);
    if (!Number.isFinite(n) || n <= 0) return '';
    const m = Math.round(n * 60);
    return '= ' + m + ' 分钟';
  }

  /** 按开始日期 + 总天数算出截止日期 */
  function endDateLabel() {
    const days = Number(form.total_days);
    if (!form.start_date || !Number.isInteger(days) || days < 1) return '—';
    const d = new Date(form.start_date + 'T00:00:00');
    if (Number.isNaN(d.getTime())) return '—';
    d.setDate(d.getDate() + days - 1);
    const y = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const da = String(d.getDate()).padStart(2, '0');
    return y + '-' + mo + '-' + da;
  }
  async function runGenerate(opts = {}) {
    const problem = validate();
    if (problem) {
      setError(problem);
      setCanRetry(false);
      return;
    }

    setLoading(true);
    setError('');
    setCanRetry(false);

    const payload = {
      ...form,
      total_days: Number(form.total_days),
      workday_hours: Number(form.workday_hours),
      weekend_hours: Number(form.weekend_hours),
      ability: Number(form.ability),
      weak_points: form.weak_points.split(/[,，、\s]+/).filter(Boolean),
      conditions: form.conditions,
      syllabus: buildSyllabus(),
    };

    try {
      // 一次生成：服务端跑一次 AI，把结果存成草稿并返回 draftId。
      // 之后无论用户怎么选，都复用这份草稿，不再调 AI。
      const preview = await postJSON('/api/plan', { ...payload, preview: true });

      if (!preview.draftId) {
        throw new Error('服务端没有返回草稿，请重试');
      }

      const conflict = preview.conflict;

      // 没有冲突 → 直接用草稿确认落库（同一份计划）
      if (!conflict || conflict.ok) {
        const saved = await postJSON('/api/plan/confirm', {
          draftId: preview.draftId,
          choice: 'as-is',
        });
        router.push(`/plan/${saved.id}`);
        return;
      }

      // 有冲突 → 停下来让用户选，此时不落库
      setPending({
        payload,
        conflict,
        plan: preview.plan,
        budget: preview.budget,
        draftId: preview.draftId,
      });
      setLoading(false);
    } catch (err) {
      setError(err.message);
      setCanRetry(true);
      setLoading(false);
    }
  }

  /** 用草稿确认并落库；choice: 'as-is' | 'fit' */
  async function confirmDraft(choice) {
    if (!pending || confirming) return;
    setConfirming(true);
    setError('');

    try {
      const saved = await postJSON('/api/plan/confirm', {
        draftId: pending.draftId,
        choice,
      });
      setPending(null);
      router.push(`/plan/${saved.id}`);
    } catch (err) {
      // 草稿过期/已用过/预算变了，都要让用户知道
      setError(err.message);
      setCanRetry(false);
      setConfirming(false);
    }
  }

  /** 取消：草稿不消费，也不落库 */
  function cancelPending() {
    setPending(null);
    setConfirming(false);
    setLoading(false);
    setError('');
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
    if (pending) return; // 等用户处理冲突，不要重复提交
    runGenerate();
  }

  return (
    <form onSubmit={submit} className="plan-form">
      <details className="form-details">
        <summary>不想一项项填？用一句话描述，AI 帮你填</summary>
        <div className="smart-box">
          <textarea
            id="smart"
            rows={3}
            value={smart}
            onChange={(e) => setSmart(e.target.value)}
            placeholder="例：四级考了两次都没过，听力最差，12 月 14 号考试，每天只能晚上学一小时"
          />
          <div className="smart-foot">
            <span className="muted">写清楚考试时间、每天能学多久、哪块最弱</span>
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
      </details>

      {/* ---------- 1 学什么 ---------- */}
      <section className="form-section">
        <h2 className="form-h2">1 · 学什么</h2>

        <div className="field">
          <label htmlFor="title">课程 / 目标名称</label>
          <input
            id="title"
            type="text"
            value={form.title}
            onChange={(e) => set('title', e.target.value)}
            placeholder="比如：数字经济技术基础"
          />
        </div>

        <div className="field">
          <div className="syl-head">
            <label htmlFor="syl">课程大纲</label>
            {(groups.length > 0 || form.syllabus.trim()) && (
              <button
                className="btn-sm ghost"
                type="button"
                onClick={() => {
                  set('syllabus', '');
                  setGroups([]);
                  setFailedFiles([]);
                  setUploadInfo('');
                  setUploadError('');
                }}
                disabled={uploading}
              >
                清空全部
              </button>
            )}
          </div>

          <div
            className={`drop-zone ${dragging ? 'on' : ''} ${uploading ? 'busy' : ''}`}
            onClick={() => !uploading && fileRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') fileRef.current?.click();
            }}
          >
            <input
              ref={fileRef}
              type="file"
              accept=".pptx,.pdf"
              multiple
              hidden
              onChange={(e) => uploadFiles(e.target.files)}
            />
            <p className="drop-main">
              {uploading ? '正在解析，多个文件需要几秒…' : '把课件拖到这里'}
            </p>
            <p className="drop-sub">
              也可以点击选择 · 支持多选 · .pptx / .pdf · 合计 40MB 内
            </p>
          </div>

          {groups.map((g, i) => (
            <div className="syl-group" key={g.name}>
              <div className="syl-group-head">
                <span className="syl-file" title={g.name}>
                  {g.name}
                </span>
                <span className="syl-meta">{g.meta}</span>
                <button
                  className="syl-del"
                  type="button"
                  onClick={() => dropGroup(i)}
                  aria-label="移除这个文件"
                >
                  ✕
                </button>
              </div>
              <textarea
                className="syl-group-text"
                value={g.text}
                onChange={(e) => editGroup(i, e.target.value)}
                rows={Math.min(10, Math.max(3, g.text.split('\n').length))}
              />
            </div>
          ))}

          {failedFiles.length > 0 && (
            <ul className="file-list">
              {failedFiles.map((f) => (
                <li key={f.name} className="bad">
                  <span className="file-name">{f.name}</span>
                  <span className="file-meta">{f.error || '没读出内容'}</span>
                </li>
              ))}
            </ul>
          )}

          <label className="manual-label" htmlFor="syl">
            {groups.length > 0 ? '手动补充（没有文件的章节写这里）' : '没有课件？直接粘贴目录'}
          </label>
          <textarea
            id="syl"
            rows={groups.length > 0 ? 3 : 4}
            value={form.syllabus}
            onChange={(e) => set('syllabus', e.target.value)}
            placeholder={
              '一行一条。例：\n第一章 数字经济概述\n第二章 数据要素与确权\n第三章 平台经济与垄断'
            }
          />

          {uploadInfo && <p className="upload-info">{uploadInfo}</p>}
          {uploadError && <div className="error-inline">{uploadError}</div>}
        </div>
      </section>

      {/* ---------- 2 你的情况 ---------- */}
      <section className="form-section">
        <h2 className="form-h2">2 · 你的情况</h2>

        <div className="field">
          <label htmlFor="cond">条件 / 习惯</label>
          <textarea
            id="cond"
            rows={2}
            value={form.conditions}
            onChange={(e) => set('conditions', e.target.value)}
            placeholder="例：只有晚上 9 点后有空；必须用学校的教材"
          />
        </div>

        <div className="field">
          <label htmlFor="weak">薄弱点（逗号分隔，可空）</label>
          <input
            id="weak"
            type="text"
            value={form.weak_points}
            onChange={(e) => set('weak_points', e.target.value)}
            placeholder="例：概率论、听力"
          />
        </div>

        <details className="form-details">
          <summary>调整天数、时间、休息日</summary>

          <div className="row">
            <div className="field">
              <label htmlFor="days">总天数</label>
              <input
                id="days"
                type="number"
                min="1"
                max="120"
                value={form.total_days}
                onChange={(e) => set('total_days', e.target.value)}
              />
              <span className="field-hint">1–120 天，临考只剩几天也能排</span>
            </div>
            <div className="field">
              <label htmlFor="start">开始日期</label>
              <input
                id="start"
                type="date"
                value={form.start_date}
                onChange={(e) => set('start_date', e.target.value)}
              />
              <span className="field-hint">
                截止 {endDateLabel()}
              </span>
            </div>
          </div>

          <div className="row">
            <div className="field">
              <label htmlFor="wd">工作日（小时）</label>
              <input
                id="wd"
                type="number"
                step="0.1"
                min="0.2"
                max="12"
                value={form.workday_hours}
                onChange={(e) => set('workday_hours', e.target.value)}
              />
              <span className="field-hint">{minutesOf(form.workday_hours)}</span>
            </div>
            <div className="field">
              <label htmlFor="we">周末（小时）</label>
              <input
                id="we"
                type="number"
                step="0.1"
                min="0.2"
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
              rows={2}
              value={form.description}
              onChange={(e) => set('description', e.target.value)}
              placeholder="越具体，计划越准"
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
        </details>
      </section>

      {/* ---------- 3 生成 ---------- */}
      <div className="form-actions">
        {!buildSyllabus().trim() && (
          <div className="warn-inline">
            没填课程大纲，生成的是通用备考节奏，具体章节是 AI 猜的，可能和你的课对不上。
          </div>
        )}

        {/* 冲突确认：先让用户看清会撞车，再决定要不要建 */}
        {pending && (
          <div className="conflict-panel">
            <p className="conflict-title">这份计划会和你已有的计划撞车</p>
            <p className="conflict-sub">
              你设的每天总时间是 {pending.budget} 小时，下面这些天加起来会超：
            </p>
            <ul className="conflict-days">
              {pending.conflict.conflicts.slice(0, 10).map((c) => (
                <li key={c.date}>
                  <span>{c.date}</span>
                  <span>
                    共 {c.totalHours}h，超 {c.over}h
                  </span>
                </li>
              ))}
              {pending.conflict.conflicts.length > 10 && (
                <li>
                  <span>…</span>
                  <span>还有 {pending.conflict.conflicts.length - 10} 天</span>
                </li>
              )}
            </ul>
            <div className="conflict-actions">
              <button type="button" className="fit" onClick={() => confirmDraft('fit')} disabled={confirming}>
                按每天的余量排
              </button>
              <button type="button" className="go" onClick={() => confirmDraft('as-is')} disabled={confirming}>
                知道了，照样建
              </button>
              <button type="button" className="cancel" onClick={cancelPending} disabled={confirming}>
                取消
              </button>
            </div>
          </div>
        )}

        {!pending && (
          <button className="primary" type="submit" disabled={loading}>
            {loading ? '生成中…' : '生成计划'}
          </button>
        )}

        {error && (
          <div className="error-inline">
            {error}
            {canRetry && (
              <button type="button" className="retry" onClick={() => runGenerate()} disabled={loading}>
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
      </div>
    </form>
  );
}
