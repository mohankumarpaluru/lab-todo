export type NotificationPermissionState = 'unsupported' | 'default' | 'granted' | 'denied'

export type FaviconPhase = 'idle' | 'focus' | 'break' | 'paused'

export function getNotificationPermission(): NotificationPermissionState {
  if (typeof window === 'undefined' || typeof window.Notification === 'undefined') {
    return 'unsupported'
  }
  return window.Notification.permission
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (typeof window === 'undefined' || typeof window.Notification === 'undefined') {
    return 'unsupported'
  }
  try {
    return await window.Notification.requestPermission()
  } catch {
    return window.Notification.permission
  }
}

export function formatTabTitle({
  active,
  running,
  display,
  label,
  phase,
  baseTitle = 'lab / todo',
}: {
  active: boolean
  running: boolean
  display: string
  label: string | null
  phase: 'focus' | 'break'
  baseTitle?: string
}): string {
  if (!active) return baseTitle
  const cleanLabel = (label ?? (phase === 'break' ? 'Break' : 'Focus')).trim().slice(0, 32)
  const prefix = running ? '' : '⏸ '
  return `${prefix}${display} · ${cleanLabel} — ${baseTitle}`
}

export function buildDynamicFaviconHref(phase: FaviconPhase): string {
  const svg =
    phase === 'focus'
      ? '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#131312"/><circle cx="16" cy="16" r="10" fill="none" stroke="#f0784b" stroke-width="2.5" stroke-opacity="0.3"/><circle cx="16" cy="16" r="5" fill="#f0784b"/></svg>'
      : phase === 'break'
        ? '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#131312"/><circle cx="16" cy="16" r="10" fill="none" stroke="#68b68a" stroke-width="2.5" stroke-opacity="0.35"/><circle cx="16" cy="16" r="5" fill="#68b68a"/></svg>'
        : phase === 'paused'
          ? '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#131312"/><circle cx="16" cy="16" r="8" fill="none" stroke="#efefeb" stroke-width="2.5" stroke-opacity="0.6"/><rect x="12.5" y="12" width="2.6" height="8" rx="1" fill="#efefeb"/><rect x="16.9" y="12" width="2.6" height="8" rx="1" fill="#efefeb"/></svg>'
          : '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect width="256" height="256" rx="56" fill="#0E0E0D"/><path fill="#EDEDEA" d="M78 52h46l-10 28H78v108a14 14 0 0 1-14 14H50V80a28 28 0 0 1 28-28Z"/><path fill="#EDEDEA" d="M178 204h-46l10-28h36V68a14 14 0 0 1 14-14h14v122a28 28 0 0 1-28 28Z"/><polygon fill="#F0784B" points="139,52 169,52 117,204 87,204"/></svg>'
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

export function sendPhaseNotification({
  enabled,
  title,
  body,
  tag = 'lab-todo-focus',
  silent,
}: {
  enabled: boolean
  title: string
  body: string
  tag?: string
  /** Set true when Web Audio chime is active to prevent double chimes; false when muted so OS alert plays. */
  silent: boolean
}): boolean {
  if (!enabled) return false
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  if (typeof window.Notification === 'undefined') return false
  if (window.Notification.permission !== 'granted') return false
  if (!document.hidden) return false

  try {
    const notification = new window.Notification(title, {
      body,
      tag,
      silent,
      icon: '/todo/icon.svg',
    })
    notification.onclick = () => {
      try {
        window.focus()
      } catch {
        // Ignore browser focus restrictions.
      }
      notification.close()
    }
    return true
  } catch {
    return false
  }
}
