import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildDynamicFaviconHref,
  formatFocusStopMessage,
  formatTabTitle,
  getNotificationPermission,
  sendPhaseNotification,
} from '@/lib/workspace/browser-notify'
import { formatDuration } from '@/lib/workspace/dates'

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

describe('focus stop / exit controls', () => {
  it('formats stop toast accurately for unpersisted, short, and logged sessions', () => {
    expect(formatFocusStopMessage({ loggedSeconds: 0, persisted: true, formatSpan: formatDuration })).toBe(
      'Focus stopped',
    )
    expect(formatFocusStopMessage({ loggedSeconds: 180, persisted: false, formatSpan: formatDuration })).toBe(
      'Focus stopped',
    )
    expect(formatFocusStopMessage({ loggedSeconds: 240, persisted: true, formatSpan: formatDuration })).toBe(
      'Focus stopped · 4m logged',
    )
  })

  it('orders minimize before Stop/End focus on both dock and stage with matching Esc dock hint', () => {
    const dock = fs.readFileSync(path.join(process.cwd(), 'components/workspace/focus/focus-dock.tsx'), 'utf8')
    const stage = fs.readFileSync(path.join(process.cwd(), 'components/workspace/focus/focus-stage.tsx'), 'utf8')

    expect(dock.indexOf('Expand focus stage')).toBeGreaterThan(-1)
    expect(dock.indexOf('data-focus-stop="dock"')).toBeGreaterThan(dock.indexOf('Expand focus stage'))

    const minimizeIdx = stage.indexOf('data-focus-minimize="stage"')
    const stopIdx = stage.indexOf('data-focus-stop="stage"')
    expect(minimizeIdx).toBeGreaterThan(-1)
    expect(stopIdx).toBeGreaterThan(minimizeIdx)
    expect(stage).toContain('<Kbd>Esc</Kbd> dock')
    expect(stage).not.toContain('<Kbd>Esc</Kbd> collapse')
    // Only one Stop / End button on the stage (dial transport row stays symmetric: Reset · Pause/Start · Skip).
    expect(stage.match(/onClick=\{focus\.endSession\}/g)).toHaveLength(1)
  })
})
