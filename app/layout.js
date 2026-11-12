import './globals.css';
import ServiceWorkerRegistrar from './service-worker';

export const metadata = {
  title: '学习教练',
  description: '输入一个学习目标，生成一份每天都能执行的计划。',
  applicationName: '学习教练',
  appleWebApp: {
    capable: true,
    title: '学习教练',
    statusBarStyle: 'default',
  },
  icons: {
    icon: '/icons/icon-192.png',
    apple: '/icons/apple-touch-icon.png',
  },
  formatDetection: { telephone: false },
};

// 没有这个，手机浏览器会按 980px 的虚拟宽度排版，整页被缩小
export const viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#2f6f5e',
};

export default function RootLayout({ children }) {
  return (
    <html lang="zh-CN">
      <body>
        {children}
        <ServiceWorkerRegistrar />
      </body>
    </html>
  );
}
