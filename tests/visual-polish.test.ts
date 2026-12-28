import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildDynamicFaviconHref,
  formatTabTitle,
  getNotificationPermission,
  sendPhaseNotification,
} from '@/lib/workspace/browser-notify'

describe('browser-notify helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('formats live tab titles for idle, running focus, paused, and break states', () => {
    expect(
      formatTabTitle({ active: false, running: false, display: '25:00', label: null, phase: 'focus' }),
    ).toBe('lab / todo')

    expect(
      formatTabTitle({ active: true, running: true, display: '24:59', label: 'Fix pooling', phase: 'focus' }),
    ).toBe('24:59 · Fix pooling — lab / todo')

    expect(
      formatTabTitle({ active: true, running: false, display: '04:12', label: null, phase: 'break' }),
    ).toBe('⏸ 04:12 · Break — lab / todo')
  })

  it('builds valid encoded SVG data URIs for every favicon phase', () => {
    for (const phase of ['idle', 'focus', 'break', 'paused'] as const) {
      const href = buildDynamicFaviconHref(phase)
      expect(href.startsWith('data:image/svg+xml,')).toBe(true)
      const decoded = decodeURIComponent(href.slice('data:image/svg+xml,'.length))
      expect(decoded).toContain('<svg')
      expect(decoded).toContain('</svg>')
    }
    expect(buildDynamicFaviconHref('focus')).not.toBe(buildDynamicFaviconHref('break'))
    expect(buildDynamicFaviconHref('paused')).not.toBe(buildDynamicFaviconHref('idle'))
  })

  it('gates browser notifications strictly on enabled, granted permission, and hidden tab', () => {
    const calls: Array<{ title: string; options?: NotificationOptions }> = []
    let focused = false
    let closed = false

    class FakeNotification {
      static permission: NotificationPermission = 'granted'
      onclick: (() => void) | null = null
      constructor(title: string, options?: NotificationOptions) {
        calls.push({ title, options })
      }
      close() {
        closed = true
      }
    }

    const fakeDoc = { hidden: false }
    vi.stubGlobal('Notification', FakeNotification)
    vi.stubGlobal('document', fakeDoc)
    vi.stubGlobal('window', {
      Notification: FakeNotification,
      focus: () => {
        focused = true
      },
    })

    expect(getNotificationPermission()).toBe('granted')

    // Disabled -> never fires
    fakeDoc.hidden = true
    expect(sendPhaseNotification({ enabled: false, title: 'T', body: 'B', silent: true })).toBe(false)
    expect(calls).toHaveLength(0)

    // Tab visible -> never fires
    fakeDoc.hidden = false
    expect(sendPhaseNotification({ enabled: true, title: 'T', body: 'B', silent: true })).toBe(false)
    expect(calls).toHaveLength(0)

    // Permission denied -> never fires
    fakeDoc.hidden = true
    FakeNotification.permission = 'denied'
    expect(sendPhaseNotification({ enabled: true, title: 'T', body: 'B', silent: false })).toBe(false)
    expect(calls).toHaveLength(0)

    // Granted + hidden + enabled + audio muted -> fires with silent: false so OS sound alerts user
    FakeNotification.permission = 'granted'
    expect(
      sendPhaseNotification({ enabled: true, title: 'Focus complete', body: 'Take 5m', silent: false }),
    ).toBe(true)
    expect(calls).toHaveLength(1)
    expect(calls[0].options?.silent).toBe(false)

    // Granted + hidden + enabled + audio active -> fires with silent: true to prevent double chime
    expect(
      sendPhaseNotification({ enabled: true, title: 'Break complete', body: 'Back in', silent: true }),
    ).toBe(true)
    expect(calls).toHaveLength(2)
    expect(calls[1].options?.silent).toBe(true)
    expect(focused).toBe(false)
    expect(closed).toBe(false)
  })
})
