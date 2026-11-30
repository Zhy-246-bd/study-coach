import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="wrap center-page">
      <div className="card state-card">
        <div className="state-code">404</div>
        <h1 className="state-title">没有找到这个页面</h1>
        <p className="state-text">
          链接可能过期了，或者这个计划不属于当前账号。
        </p>
        <Link className="primary link-btn" href="/">
          回到首页
        </Link>
      </div>
    </div>
  );
}
