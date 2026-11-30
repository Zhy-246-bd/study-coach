'use client';

export default function GlobalError({ error, reset }) {
  return (
    <div className="wrap center-page">
      <div className="card state-card">
        <div className="state-code">出错了</div>
        <h1 className="state-title">页面没能正常加载</h1>
        <p className="state-text">
          {error?.message || '发生了未知错误，可以重试一次。'}
        </p>
        <button type="button" className="primary" onClick={() => reset()}>
          重试
        </button>
      </div>
    </div>
  );
}
