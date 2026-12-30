import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

interface WebManifest {
  id?: string
  start_url?: string
  scope?: string
  display?: string
  icons?: Array<{ src: string; sizes?: string; type?: string; purpose?: string }>
  shortcuts?: Array<{ name: string; url: string; icons?: Array<{ src: string }> }>
  share_target?: { action: string; method?: string; enctype?: string; params?: Record<string, string> }
}

describe('PWA manifest & theme-color head safety', () => {
  it('serves a valid static public/manifest.webmanifest with explicit share_target enctype and reachable icons', () => {
    const manifestPath = path.join(process.cwd(), 'public/manifest.webmanifest')
    expect(fs.existsSync(manifestPath)).toBe(true)

    const data = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as WebManifest

    expect(data.id).toBe('/todo')
    expect(data.start_url).toBe('/todo')
    expect(data.scope).toBe('/todo')
    expect(data.display).toBe('standalone')
    expect(data.share_target).toMatchObject({
      action: '/todo/today',
      method: 'GET',
      enctype: 'application/x-www-form-urlencoded',
    })
    expect(data.shortcuts).toHaveLength(3)
    expect(data.icons?.length).toBeGreaterThanOrEqual(3)

    for (const icon of data.icons ?? []) {
      const publicRelative = icon.src.replace(/^\/todo\//, '')
      expect(fs.existsSync(path.join(process.cwd(), 'public', publicRelative))).toBe(true)
    }
  })

  it('emits exactly one static <link rel="manifest"> directly in <head> without Next.Metadata churn', () => {
    const layoutSource = fs.readFileSync(path.join(process.cwd(), 'app/layout.tsx'), 'utf8')
    const nextConfigSource = fs.readFileSync(path.join(process.cwd(), 'next.config.mjs'), 'utf8')

    // app/manifest.ts triggers mergeStaticMetadata() which emits a HostHoistable link inside
    // Next.Metadata that React 19 removes and re-adds on hydration and client-side navigation.
    expect(fs.existsSync(path.join(process.cwd(), 'app/manifest.ts'))).toBe(false)
    expect(layoutSource).not.toMatch(/\bmanifest\s*:/)

    const manifestLinks = layoutSource.match(/<link[^>]*rel=["']manifest["'][^>]*>/g) ?? []
    expect(manifestLinks).toHaveLength(1)
    expect(manifestLinks[0]).toContain('href="/todo/manifest.webmanifest"')

    const headBlock = layoutSource.match(/<head>([\s\S]*?)<\/head>/)?.[1] ?? ''
    expect(headBlock).toContain(manifestLinks[0])

    expect(nextConfigSource).toContain("'/manifest.webmanifest'")
    expect(nextConfigSource).toContain('application/manifest+json; charset=utf-8')
  })

  it('never deletes React-managed viewport theme-color meta tags from <head>', () => {
    const layoutSource = fs.readFileSync(path.join(process.cwd(), 'app/layout.tsx'), 'utf8')
    const toggleSource = fs.readFileSync(path.join(process.cwd(), 'components/workspace/theme-toggle.tsx'), 'utf8')

    expect(layoutSource).not.toMatch(/themeColor\s*:/)
    expect(layoutSource).not.toContain('removeChild')
    expect(toggleSource).not.toContain('removeChild')
    expect(layoutSource).toContain('data-lab-theme-color')
    expect(toggleSource).toContain('data-lab-theme-color')
  })

  it('isolates the dynamic Pomodoro favicon to its own unmanaged <link> element', () => {
    const focusProviderSource = fs.readFileSync(
      path.join(process.cwd(), 'components/workspace/focus/focus-provider.tsx'),
      'utf8',
    )

    expect(focusProviderSource).toContain('data-lab-dynamic-favicon')
    expect(focusProviderSource).not.toMatch(/querySelector[^;]*link\[rel="icon"\]/)
    expect(focusProviderSource).not.toContain('removeChild')
  })
})
