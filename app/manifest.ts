import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/todo',
    name: 'lab / todo',
    short_name: 'lab/todo',
    description: 'A private daily task, Kanban, and focus workspace.',
    start_url: '/todo',
    scope: '/todo',
    display: 'standalone',
    background_color: '#0B0B0A',
    theme_color: '#0B0B0A',
    icons: [
      {
        src: '/todo/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/todo/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/todo/icons/icon-512-maskable.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
    shortcuts: [
      {
        name: 'Today',
        short_name: 'Today',
        description: 'Open your daily cockpit and Day Runway.',
        url: '/todo/today',
        icons: [{ src: '/todo/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
      },
      {
        name: 'Quick Capture',
        short_name: 'Capture',
        description: 'Capture a task into any editable board.',
        url: '/todo/today?capture=1',
        icons: [{ src: '/todo/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
      },
      {
        name: 'Boards',
        short_name: 'Boards',
        description: 'Open your boards dashboard.',
        url: '/todo',
        icons: [{ src: '/todo/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
      },
    ],
    share_target: {
      action: '/todo/today',
      method: 'GET',
      enctype: 'application/x-www-form-urlencoded',
      params: {
        title: 'shareTitle',
        text: 'shareText',
        url: 'shareUrl',
      },
    },
  } as MetadataRoute.Manifest
}
