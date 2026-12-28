import './globals.css';
import ServiceWorkerRegistrar from './service-worker';
import TabBar from './components/tab-bar';
import DesktopNav from './components/desktop-nav';
import PetWidget from './components/pet-widget';
import StudyBar from './components/study-bar';
import ThemeBoot from './components/theme-boot';

export const metadata = {
  title: '卷卷伴学',
  description: '输入一个学习目标，生成一份每天都能执行的计划。',
  applicationName: '卷卷伴学',
  appleWebApp: {
    capable: true,
    title: '卷卷伴学',
    statusBarStyle: 'default',
  },
  icons: {
    icon: '/icons/icon-192.png',
    apple: '/icons/apple-touch-icon.png',
  },
  formatDetection: { telephone: false },
};

// 没有这个，手机浏览器会按 980px 的虚拟宽度排版
export const viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#2f6f5e',
};

export default function RootLayout({ children }) {
  return (
    <html lang="zh-CN">

      <body>
        <ThemeBoot />
        <DesktopNav />
        {children}
        <TabBar />
        <StudyBar />
        <PetWidget />
        <ServiceWorkerRegistrar />
      </body>
    </html>
  );
}



