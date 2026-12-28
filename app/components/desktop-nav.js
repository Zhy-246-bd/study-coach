'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [
  { href: '/', label: '今天', match: (p) => p === '/' },
  {
    href: '/plans',
    label: '计划',
    match: (p) => p.startsWith('/plans') || p.startsWith('/plan/') || p === '/new',
  },
  { href: '/me/buddies', label: '搭子', match: (p) => p.startsWith('/me/buddies') },
  { href: '/me', label: '我的', match: (p) => p.startsWith('/me') && !p.startsWith('/me/buddies') },
];

export default function DesktopNav() {
  const path = usePathname() || '/';
  if (path.startsWith('/focus')) return null;
  if (path === '/login') return null;

  return (
    <nav className="topnav">
      <span className="brand">卷卷伴学</span>
      <div className="links">
        {LINKS.map((l) => (
          <Link key={l.href} href={l.href} className={l.match(path) ? 'on' : ''}>
            {l.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}


