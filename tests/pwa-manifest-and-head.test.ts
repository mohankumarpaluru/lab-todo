import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import manifest from '@/app/manifest'

describe('PWA manifest & theme-color head safety', () => {
  it('sets share_target enctype explicitly to avoid Chrome manifest warnings', () => {
    const data = manifest() as ReturnType<typeof manifest> & {
      share_target?: { action: string; method?: string; enctype?: string; params?: Record<string, string> }
    }

    expect(data.id).toBe('/todo')
    expect(data.share_target).toMatchObject({
      action: '/todo/today',
      method: 'GET',
      enctype: 'application/x-www-form-urlencoded',
    })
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
