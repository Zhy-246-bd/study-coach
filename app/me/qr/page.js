import Link from 'next/link';
import { redirect } from 'next/navigation';
import QRCode from 'qrcode';
import { getCurrentUser } from '@/lib/auth';
import { ensureUserCode, getUserProfile } from '@/lib/repo';

export const dynamic = 'force-dynamic';

export default async function QrPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const [code, profile] = await Promise.all([ensureUserCode(user.id), getUserProfile(user.id)]);
  const svg = await QRCode.toString(`SC:${code}`, {
    type: 'svg',
    margin: 1,
    width: 240,
    errorCorrectionLevel: 'M',
    color: { dark: '#1c1c1e', light: '#ffffff' },
  });

  return (
    <div className="wrap">
      <header className="page-head">
        <div>
          <Link className="back" href="/me">← 我的</Link>
          <h1 className="page-title" style={{ marginTop: 8 }}>我的二维码</h1>
        </div>
      </header>

      <div className="card qr-card">
        <div className="qr-box" dangerouslySetInnerHTML={{ __html: svg }} />
        <p className="qr-name">{profile?.nickname || user.username}</p>
        <p className="qr-code">学习号 {code}</p>
      </div>

      <Link className="primary qr-scan" href="/me/scan">扫一扫，加别人</Link>

      <p className="pet-note" style={{ marginTop: 12 }}>
        让对方用「扫一扫」扫这张图，或者直接把学习号念给他。
      </p>
    </div>
  );
}
