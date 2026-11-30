'use client';

import { useState } from 'react';
import { postJSON } from '@/lib/fetcher';

export default function LoginPage() {
  const [mode, setMode] = useState('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setLoading(true);
    setError('');

    if (!/^1[3-9]\d{9}$/.test(username)) {
      setError('请输入 11 位手机号');
      setLoading(false);
      return;
    }
    if (password.length < 6) {
      setError('密码至少 6 位');
      setLoading(false);
      return;
    }

    try {
      await postJSON(`/api/auth/${mode}`, { phone: username, password }, { redirectOn401: false });
      // 整页跳转：确保浏览器带上刚下发的 cookie，比客户端路由更可靠
      window.location.href = '/';
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  }

  const isLogin = mode === 'login';

  return (
    <div className="wrap auth-wrap">
      <div className="card auth-card">
        <h1 className="auth-title">学习教练</h1>
        <p className="auth-sub">
          {isLogin ? '登录后管理你的学习计划' : '注册一个账号，开始规划'}
        </p>

        <div className="auth-tabs">
          <button
            type="button"
            className={`auth-tab ${isLogin ? 'on' : ''}`}
            onClick={() => { setMode('login'); setError(''); }}
          >
            登录
          </button>
          <button
            type="button"
            className={`auth-tab ${!isLogin ? 'on' : ''}`}
            onClick={() => { setMode('register'); setError(''); }}
          >
            注册
          </button>
        </div>

        <form onSubmit={submit}>
          <div className="field">
            <label htmlFor="phone">手机号</label>
            <input
              id="phone"
              type="tel"
              inputMode="numeric"
              maxLength={11}
              value={username}
              onChange={(e) => setUsername(e.target.value.replace(/\D/g, '').slice(0, 11))}
              placeholder="11 位手机号"
              autoComplete={isLogin ? 'tel' : 'tel'}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
          </div>

          <div className="field">
            <label htmlFor="password">密码</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="至少 6 位"
              autoComplete={isLogin ? 'current-password' : 'new-password'}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
          </div>

          <button className="primary" type="submit" disabled={loading}>
            {loading ? '处理中…' : isLogin ? '登录' : '注册并进入'}
          </button>

          {error && <div className="error-inline">{error}</div>}
        </form>

        <p className="auth-hint">
          {isLogin ? '还没有账号？点上面的「注册」。' : '注册后会自动登录，数据只属于你。'}
        </p>

        <p className="auth-hint" style={{ marginTop: 8, opacity: 0.75 }}>
          登录后又回到这一页？说明浏览器没有保存登录状态，
          请关闭无痕模式，并允许本站使用 Cookie。
        </p>
      </div>
    </div>
  );
}


