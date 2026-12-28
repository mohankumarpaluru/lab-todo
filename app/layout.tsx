import type { Metadata, Viewport } from 'next'
import { Geist, Geist_Mono } from 'next/font/google'
import './globals.css'

const geistSans = Geist({ subsets: ['latin'], variable: '--font-geist-sans', display: 'swap' })
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono', display: 'swap' })

export const metadata: Metadata = {
  title: { default: 'lab / todo', template: '%s · lab / todo' },
  description: 'A private daily task and Kanban workspace.',
  applicationName: 'lab / todo',
  robots: { index: false, follow: false },
  icons: {
    icon: [{ url: '/todo/icon.svg', type: 'image/svg+xml' }],
  },
}

export const viewport: Viewport = {
  colorScheme: 'dark light',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f9f9f6' },
    { media: '(prefers-color-scheme: dark)', color: '#0e0e0d' },
  ],
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
}

// Applied before first paint so the persisted (or system) surface material never flashes.
const themeScript = `(function(){try{var root=document.documentElement;var stored=localStorage.getItem('lab-todo:surface');if(stored!=='obsidian'&&stored!=='paper'&&stored!=='eink'){var legacy=localStorage.getItem('lab-todo:theme');stored=legacy==='dark'?'obsidian':legacy==='light'?'paper':(window.matchMedia('(prefers-color-scheme: dark)').matches?'obsidian':'paper');}root.classList.toggle('dark',stored==='obsidian');root.classList.toggle('eink',stored==='eink');root.classList.toggle('light',stored!=='obsidian');}catch(e){}})();`

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} bg-canvas`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="font-sans antialiased">{children}</body>
    </html>
  )
}
