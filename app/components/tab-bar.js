'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { fetchDeduped } from '@/lib/fetch-dedupe';

function IconToday() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="8" />
      <path d="M8.5 12.2l2.4 2.4 4.6-4.9" />
    </svg>
  );
}

function IconPlans() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 7h16M4 12h16M4 17h10" />
    </svg>
  );
}

function IconBuddies() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="9" cy="9" r="3" />
      <path d="M3.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6" />
      <circle cx="17.5" cy="8.5" r="2.4" />
      <path d="M16 14.4c2.3.2 3.9 1.6 4.4 4.1" />
    </svg>
  );
}

function IconMe() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="9" r="3.2" />
      <path d="M5.5 19c.8-3.2 3.3-4.8 6.5-4.8s5.7 1.6 6.5 4.8" />
    </svg>
  );
}

function IconPet() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 8.5c0-2.5 2.7-4.5 6-4.5s6 2 6 4.5v5c0 3.3-2.7 5.5-6 5.5s-6-2.2-6-5.5z" />
      <circle cx="9.8" cy="11" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="14.2" cy="11" r="1.5" fill="currentColor" stroke="none" />
      <path d="M11 14l1 1.2 1-1.2" />
    </svg>
  );
}

const TABS = [
  { href: '/', label: '今天', icon: IconToday, match: (p) => p === '/' },
  {
    href: '/plans',
    label: '计划',
    icon: IconPlans,
    match: (p) => p.startsWith('/plans') || p.startsWith('/plan/') || p === '/new',
  },
  { href: '/me/buddies', label: '搭子', icon: IconBuddies, match: (p) => p.startsWith('/me/buddies') },
  {
    href: '/me',
    label: '我的',
    icon: IconMe,
    match: (p) => p.startsWith('/me') && !p.startsWith('/me/buddies'),
  },
];

export default function TabBar() {
  const path = usePathname() || '/';
  const [unread, setUnread] = useState(0);

  // 搭子未读/待处理邀请总数（底栏「搭子」上显示数字）
  // 只在搭子页/我的页去拉（别的页面省掉这条慢请求），并缓存到 localStorage
  // 只在搭子/我的页去拉（别的页面省掉这条慢请求）
  const onBuddies = path.startsWith('/me/buddies') || path === '/me';

  useEffect(() => {
    let alive = true;
    // 先用缓存，避免每次换页都空着等
    try {
      const cached = Number(localStorage.getItem('tab_unread') || '0');
      if (Number.isFinite(cached) && cached > 0) setUnread(cached);
    } catch { /* 忽略 */ }

    if (!onBuddies) return undefined;

    const load = () => {
      // 页面在后台就不拉了
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      fetchDeduped('/api/buddies')
        .then((d) => {
          if (!alive || !d) return;
          const n = Number(d.unreadTotal) || (d.incoming || []).length || 0;
          setUnread(n);
          try { localStorage.setItem('tab_unread', String(n)); } catch { /* 忽略 */ }
        })
        .catch(() => {});
    };
    load();
    const t = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(t); };
  }, [onBuddies]);

  if (path === '/login') return null;
  // 专注页要干净：不留导航栏
  if (path.startsWith('/focus')) return null;

  return (
    <nav className="tabbar">
      {TABS.map((tab) => {
        const Icon = tab.icon;
        const badge = tab.href === '/me/buddies' ? unread : 0;
        return (
          <Link key={tab.href} href={tab.href} className={`tab ${tab.match(path) ? 'on' : ''}`}>
            <span className="ico">
              <Icon />
              {badge > 0 && <span className="tab-badge">{badge > 99 ? '99+' : badge}</span>}
            </span>
            <span className="lbl">{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

