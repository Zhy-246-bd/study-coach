import './globals.css';
import ServiceWorkerRegistrar from './service-worker';
import TabBar from './components/tab-bar';
import DesktopNav from './components/desktop-nav';
import PetWidget from './components/pet-widget';
import StudyBar from './components/study-bar';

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

// 没有这个，手机浏览器会按 980px 的虚拟宽度排版
export const viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#2f6f5e',
};

export default function RootLayout({ children }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var q=new URLSearchParams(location.search).get('theme');var t=q||localStorage.getItem('theme')||'system';var d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=d?'dark':'light';}catch(e){}`,
          }}
        />
      </head>
      <body>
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



