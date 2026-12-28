import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GET as statusRoute } from '@/app/api/status/route'
import { DEV_BOOTSTRAP_PASSWORD, DEV_BOOTSTRAP_USERNAME, describeConfig } from '@/src/lib/config'
import { resetServerState, seedUsers } from './helpers/api'

const GITHUB_KEYS = ['GITHUB_PAT', 'GITHUB_OWNER', 'GITHUB_DATA_REPO', 'GITHUB_BRANCH'] as const
const BOOTSTRAP_KEYS = ['BOOTSTRAP_ADMIN_USERNAME', 'BOOTSTRAP_ADMIN_PASSWORD'] as const

const saved: Record<string, string | undefined> = {}
const TRACKED = [...GITHUB_KEYS, ...BOOTSTRAP_KEYS, 'NODE_ENV', 'SESSION_SECRET', 'APP_ORIGIN']

beforeEach(() => {
  for (const key of TRACKED) saved[key] = process.env[key]
})

afterEach(() => {
  for (const key of TRACKED) {
    if (saved[key] === undefined) delete process.env[key]
    else Reflect.set(process.env, key, saved[key])
  }
})

describe('local dev login hint guard', () => {
  it('never exposes a dev login hint when GitHub storage is active', async () => {
    const described = describeConfig()
    expect(described.configured).toBe(true)
    if (described.configured) {
      expect(described.storage).toBe('github')
      expect(described.config.devLogin).toBeNull()
    }

    const github = resetServerState()
    await seedUsers(github, [{ id: 'user-ada', username: 'ada', password: 'ada-password-123', role: 'admin' }])
    const response = await statusRoute()
    const body = (await response.json()) as { storage: string; devLogin: unknown }
    expect(response.status).toBe(200)
    expect(body.storage).toBe('github')
    expect(body.devLogin).toBeNull()
  })

  it('fails closed in production without GitHub storage and never offers dev credentials', () => {
    for (const key of GITHUB_KEYS) delete process.env[key]
    Reflect.set(process.env, 'NODE_ENV', 'production')

    const described = describeConfig()
    expect(described.configured).toBe(false)
    expect(described).not.toHaveProperty('config')
    expect(described).not.toHaveProperty('devLogin')
    expect(JSON.stringify(described)).not.toContain('lab-todo-dev-admin')
  })

  it('offers the seeded admin hint only for local development storage', () => {
    for (const key of GITHUB_KEYS) delete process.env[key]
    for (const key of BOOTSTRAP_KEYS) delete process.env[key]
    Reflect.set(process.env, 'NODE_ENV', 'development')

    const described = describeConfig()
    expect(described.configured).toBe(true)
    if (described.configured) {
      expect(described.storage).toBe('local')
      expect(described.config.devLogin).toEqual({
        username: DEV_BOOTSTRAP_USERNAME,
        password: DEV_BOOTSTRAP_PASSWORD,
      })
    }
  })
})
