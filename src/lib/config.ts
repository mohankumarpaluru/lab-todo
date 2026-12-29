import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'

export const MIN_SECRET_BYTES = 32
export const DEV_BOOTSTRAP_USERNAME = 'admin'
export const DEV_BOOTSTRAP_PASSWORD = 'lab-todo-dev-admin'
const DEV_APP_ORIGIN = 'http://localhost:3000'
const DEV_USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,23}$/
const DEV_PASSWORD_MIN = 10

export type StorageMode = 'r2' | 'github' | 'local' | 'unconfigured'

export type StorageConfig =
  | {
      mode: 'r2'
      accountId: string
      accessKeyId: string
      secretAccessKey: string
      bucket: string
    }
  | { mode: 'github'; owner: string; repo: string; token: string; branch?: string }
  | { mode: 'local'; root: string }

export interface AdminCredentials {
  username: string
  password: string
}

export interface AppConfig {
  storage: StorageConfig
  sessionSecret: string
  appOrigin: string
  /** Local development allows requests whose Origin matches the request host (preview URLs). */
  allowRequestOrigins: boolean
  bootstrapAdmin: AdminCredentials | null
  /** Dev-only hint shown on the sign-in screen while the seeded password is still active. */
  devLogin: AdminCredentials | null
}

export type ConfigDescription =
  | { configured: true; storage: StorageMode; config: AppConfig }
  | { configured: false; storage: StorageMode; missing: string[] }

export class ConfigError extends Error {
  readonly missing: string[]

  constructor(missing: string[]) {
    super(`Missing or invalid configuration: ${missing.join(', ')}`)
    this.name = 'ConfigError'
    this.missing = missing
  }
}

function env(name: string): string | undefined {
  const value = process.env[name]?.trim()
  return value ? value : undefined
}

function isProduction(): boolean {
  return process.env.NODE_ENV === 'production'
}

function devSecretPath(): string {
  return path.join(process.cwd(), '.data', '.session-secret')
}

/**
 * Local development only: when SESSION_SECRET is not configured, keep a
 * generated secret on disk so sessions survive a dev-server restart. Never
 * used in production — production fails closed without SESSION_SECRET.
 */
function ensureDevSessionSecret(): string {
  const file = devSecretPath()
  try {
    const existing = fs.readFileSync(file, 'utf8').trim()
    if (Buffer.byteLength(existing, 'utf8') >= MIN_SECRET_BYTES) return existing
  } catch {
    // Not created yet.
  }
  const secret = randomBytes(48).toString('base64url')
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
    fs.writeFileSync(file, secret, { encoding: 'utf8', mode: 0o600 })
  } catch {
    // A read-only filesystem still gets an ephemeral secret for this process.
  }
  return secret
}

function isValidOrigin(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

export function describeConfig(): ConfigDescription {
  const production = isProduction()
  const missing: string[] = []

  const backendRaw = env('STORAGE_BACKEND')?.toLowerCase()
  const r2AccountId = env('R2_ACCOUNT_ID')
  const r2AccessKeyId = env('R2_ACCESS_KEY_ID')
  const r2SecretAccessKey = env('R2_SECRET_ACCESS_KEY')
  const r2Bucket = env('R2_BUCKET')
  const hasAllR2 = Boolean(r2AccountId && r2AccessKeyId && r2SecretAccessKey && r2Bucket)

  const token = env('GITHUB_PAT')
  const owner = env('GITHUB_OWNER')
  const repo = env('GITHUB_DATA_REPO')
  const hasAllGithub = Boolean(token && owner && repo)

  let storage: StorageConfig | null = null
  if (backendRaw === 'r2') {
    if (hasAllR2) {
      storage = {
        mode: 'r2',
        accountId: r2AccountId!,
        accessKeyId: r2AccessKeyId!,
        secretAccessKey: r2SecretAccessKey!,
        bucket: r2Bucket!,
      }
    } else {
      if (!r2AccountId) missing.push('R2_ACCOUNT_ID')
      if (!r2AccessKeyId) missing.push('R2_ACCESS_KEY_ID')
      if (!r2SecretAccessKey) missing.push('R2_SECRET_ACCESS_KEY')
      if (!r2Bucket) missing.push('R2_BUCKET')
    }
  } else if (backendRaw === 'github') {
    if (hasAllGithub) {
      storage = { mode: 'github', owner: owner!, repo: repo!, token: token!, branch: env('GITHUB_BRANCH') }
    } else {
      if (!token) missing.push('GITHUB_PAT')
      if (!owner) missing.push('GITHUB_OWNER')
      if (!repo) missing.push('GITHUB_DATA_REPO')
    }
  } else if (backendRaw === 'local') {
    if (!production) {
      storage = { mode: 'local', root: env('TODO_LOCAL_DATA_DIR') ?? path.join(process.cwd(), '.data', 'store') }
    } else {
      missing.push('STORAGE_BACKEND')
    }
  } else if (backendRaw !== undefined) {
    missing.push('STORAGE_BACKEND')
  } else if (hasAllR2) {
    storage = {
      mode: 'r2',
      accountId: r2AccountId!,
      accessKeyId: r2AccessKeyId!,
      secretAccessKey: r2SecretAccessKey!,
      bucket: r2Bucket!,
    }
  } else if (hasAllGithub) {
    storage = { mode: 'github', owner: owner!, repo: repo!, token: token!, branch: env('GITHUB_BRANCH') }
  } else if (!production) {
    storage = { mode: 'local', root: env('TODO_LOCAL_DATA_DIR') ?? path.join(process.cwd(), '.data', 'store') }
  } else {
    if (!r2AccountId) missing.push('R2_ACCOUNT_ID')
    if (!r2AccessKeyId) missing.push('R2_ACCESS_KEY_ID')
    if (!r2SecretAccessKey) missing.push('R2_SECRET_ACCESS_KEY')
    if (!r2Bucket) missing.push('R2_BUCKET')
    if (!token) missing.push('GITHUB_PAT')
    if (!owner) missing.push('GITHUB_OWNER')
    if (!repo) missing.push('GITHUB_DATA_REPO')
  }

  const local = storage?.mode === 'local'

  let sessionSecret: string | null = null
  const envSecret = env('SESSION_SECRET')
  if (envSecret && Buffer.byteLength(envSecret, 'utf8') >= MIN_SECRET_BYTES) {
    sessionSecret = envSecret
  } else if (local) {
    sessionSecret = ensureDevSessionSecret()
  } else {
    missing.push('SESSION_SECRET')
  }

  let appOrigin: string | null = null
  const envOrigin = env('APP_ORIGIN')?.replace(/\/+$/, '')
  if (envOrigin && isValidOrigin(envOrigin)) {
    appOrigin = envOrigin
  } else if (local) {
    appOrigin = DEV_APP_ORIGIN
  } else {
    missing.push('APP_ORIGIN')
  }

  const envAdminUsername = env('BOOTSTRAP_ADMIN_USERNAME')
  const envAdminPassword = env('BOOTSTRAP_ADMIN_PASSWORD')
  let bootstrapAdmin: AdminCredentials | null = null
  let usingDevBootstrap = false
  if (envAdminUsername && envAdminPassword) {
    if (!DEV_USERNAME_PATTERN.test(envAdminUsername.toLowerCase())) missing.push('BOOTSTRAP_ADMIN_USERNAME')
    else if (envAdminPassword.length < DEV_PASSWORD_MIN) missing.push('BOOTSTRAP_ADMIN_PASSWORD')
    else bootstrapAdmin = { username: envAdminUsername.toLowerCase(), password: envAdminPassword }
  } else if (local) {
    bootstrapAdmin = { username: DEV_BOOTSTRAP_USERNAME, password: DEV_BOOTSTRAP_PASSWORD }
    usingDevBootstrap = true
  } else {
    if (!envAdminUsername) missing.push('BOOTSTRAP_ADMIN_USERNAME')
    if (!envAdminPassword) missing.push('BOOTSTRAP_ADMIN_PASSWORD')
  }

  const mode: StorageMode = storage?.mode ?? 'unconfigured'
  if (!storage || !sessionSecret || !appOrigin || missing.length > 0) {
    return { configured: false, storage: mode, missing }
  }

  return {
    configured: true,
    storage: mode,
    config: {
      storage,
      sessionSecret,
      appOrigin,
      allowRequestOrigins: local,
      bootstrapAdmin,
      devLogin: local && usingDevBootstrap ? bootstrapAdmin : null,
    },
  }
}

export function readConfig(): AppConfig {
  const described = describeConfig()
  if (!described.configured) throw new ConfigError(described.missing)
  return described.config
}
