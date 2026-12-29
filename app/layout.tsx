import type { Metadata, Viewport } from 'next'
import { Geist } from 'next/font/google'
import localFont from 'next/font/local'
import { WorkspaceApp } from '@/components/workspace/workspace-app'
import './globals.css'

const geistSans = Geist({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-geist-sans',
  display: 'swap',
})

const monaspaceNeon = localFont({
  src: './fonts/monaspace-neon-latin-wght.woff2',
  weight: '200 800',
  style: 'normal',
  variable: '--font-monaspace-neon',
  display: 'swap',
  fallback: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'Segoe UI Symbol', 'monospace'],
})

export const metadata: Metadata = {
  title: { default: 'lab / todo', template: '%s · lab / todo' },
  description: 'A private daily task, Kanban, and focus workspace.',
  applicationName: 'lab / todo',
  manifest: '/todo/manifest.webmanifest',
  robots: { index: false, follow: false },
  icons: {
    icon: [
      { url: '/todo/icon.svg', type: 'image/svg+xml' },
      { url: '/todo/icon-dark-32x32.png', sizes: '32x32', type: 'image/png', media: '(prefers-color-scheme: dark)' },
      { url: '/todo/icon-light-32x32.png', sizes: '32x32', type: 'image/png', media: '(prefers-color-scheme: light)' },
    ],
    apple: [{ url: '/todo/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
}

export const viewport: Viewport = {
  colorScheme: 'dark light',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f5f4ee' },
    { media: '(prefers-color-scheme: dark)', color: '#0b0b0a' },
  ],
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
}

// Applied before first paint so Obsidian, Warm Paper, E-Ink Mono, and Android theme-color never flash.
const themeScript = `(function(){try{var root=document.documentElement;var raw=localStorage.getItem('lab-todo:surface')||localStorage.getItem('lab-todo-theme')||localStorage.getItem('lab-todo:theme');var mat=(raw==='obsidian'||raw==='paper'||raw==='eink')?raw:raw==='dark'?'obsidian':raw==='light'?'paper':(window.matchMedia('(prefers-color-scheme: light)').matches?'paper':'obsidian');var theme=mat==='obsidian'?'dark':mat==='eink'?'eink':'light';var color=mat==='obsidian'?'#0B0B0A':mat==='eink'?'#F8F8F8':'#F5F4EE';root.setAttribute('data-theme',theme);root.classList.toggle('dark',mat==='obsidian');root.classList.toggle('eink',mat==='eink');root.classList.toggle('light',mat!=='obsidian');var metas=document.querySelectorAll('meta[name="theme-color"]');if(metas.length>0){metas[0].removeAttribute('media');metas[0].setAttribute('content',color);for(var i=1;i<metas.length;i++){metas[i].parentNode.removeChild(metas[i]);}}else{var m=document.createElement('meta');m.setAttribute('name','theme-color');m.setAttribute('content',color);document.head.appendChild(m);}}catch(e){document.documentElement.setAttribute('data-theme','dark');document.documentElement.classList.add('dark');}})();`

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${monaspaceNeon.variable} bg-canvas`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="font-sans antialiased">
        <WorkspaceApp>{children}</WorkspaceApp>
      </body>
    </html>
  )
}
