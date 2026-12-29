'use client'

import { useCallback, useEffect, useState } from 'react'

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[]
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
  prompt(): Promise<void>
}

export type PwaInstallMode = 'hidden' | 'prompt' | 'ios'

export interface PwaInstallState {
  mode: PwaInstallMode
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>
}

function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false
  if (window.matchMedia?.('(display-mode: standalone)').matches) return true
  return (window.navigator as Navigator & { standalone?: boolean }).standalone === true
}

function isIosSafariBrowser(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent ?? ''
  const isIosDevice =
    /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  if (!isIosDevice) return false
  return /Safari/i.test(ua) && !/CriOS|FxiOS|OPiOS|EdgiOS/i.test(ua)
}

/**
 * Handles progressive web app installation cleanly under /todo without any
 * offline HTML-caching service worker (authenticated routes stay no-store).
 */
export function usePwaInstall(): PwaInstallState {
  const [standalone, setStandalone] = useState(false)
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [iosSafari, setIosSafari] = useState(false)

  useEffect(() => {
    setStandalone(isStandaloneDisplay())
    setIosSafari(isIosSafariBrowser())

    const media = window.matchMedia?.('(display-mode: standalone)')
    const onMediaChange = (event: MediaQueryListEvent) => setStandalone(event.matches)
    media?.addEventListener?.('change', onMediaChange)

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault()
      setDeferredPrompt(event as BeforeInstallPromptEvent)
    }

    const onAppInstalled = () => {
      setDeferredPrompt(null)
      setStandalone(true)
    }

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt)
    window.addEventListener('appinstalled', onAppInstalled)

    return () => {
      media?.removeEventListener?.('change', onMediaChange)
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt)
      window.removeEventListener('appinstalled', onAppInstalled)
    }
  }, [])

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredPrompt) return 'unavailable'
    const prompt = deferredPrompt
    setDeferredPrompt(null)
    try {
      await prompt.prompt()
      const choice = await prompt.userChoice
      if (choice.outcome === 'accepted') setStandalone(true)
      return choice.outcome
    } catch {
      return 'unavailable'
    }
  }, [deferredPrompt])

  const mode: PwaInstallMode = standalone ? 'hidden' : deferredPrompt ? 'prompt' : iosSafari ? 'ios' : 'hidden'
  return { mode, promptInstall }
}
