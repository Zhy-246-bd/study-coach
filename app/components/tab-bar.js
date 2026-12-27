'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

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

function IconMe() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8.5" r="3.2" />
      <path d="M5.5 19.5c1.2-3.2 3.6-4.7 6.5-4.7s5.3 1.5 6.5 4.7" />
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
  {
    href: '/me',
    label: '我的',
    icon: IconMe,
    match: (p) => p.startsWith('/me'),
  },
];

export default function TabBar() {
  const path = usePathname() || '/';

  if (path === '/login') return null;
  // 专注页要干净：不留导航栏
  if (path.startsWith('/focus')) return null;

  return (
    <nav className="tabbar">
      {TABS.map((tab) => {
        const Icon = tab.icon;
        return (
          <Link key={tab.href} href={tab.href} className={`tab ${tab.match(path) ? 'on' : ''}`}>
            <span className="ico"><Icon /></span>
            <span className="lbl">{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
