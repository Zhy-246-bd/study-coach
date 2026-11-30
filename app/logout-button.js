'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function LogoutButton({ username, showName = true }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function logout() {
    setLoading(true);
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  return (
    <div className="user-box">
      {showName && <span className="user-name">{username}</span>}
      <button type="button" className="logout" onClick={logout} disabled={loading}>
        {loading ? '…' : '退出登录'}
      </button>
    </div>
  );
}
