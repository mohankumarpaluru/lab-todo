import { pathToFileURL } from 'node:url'
import { AwsClient } from 'aws4fetch'

export type SyncBackend = 'github' | 'r2'

export interface SyncFileObject {
  content: string
  sha: string
}

export interface SyncAdapter {
  readonly name: SyncBackend
  read(key: string): Promise<SyncFileObject | null>
  write(key: string, content: string, expectedSha: string | null, message: string): Promise<void>
}

export interface SyncSummaryRow {
  key: string
  action: 'create' | 'overwrite' | 'skip-exists' | 'identical'
  bytes: number
}

export interface SyncResult {
  from: SyncBackend
  to: SyncBackend
  dryRun: boolean
  force: boolean
  rows: SyncSummaryRow[]
}

const USERS_PATH = 'users.json'
const BOARD_INDEX_PATH = 'boards/index.json'
const SCHEMA_VERSION_PATH = 'metadata/schema-version.json'

function normalizeEtag(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim().replace(/^W\//i, '').replace(/^"|"$/g, '')
  return trimmed || null
}

function encodeKey(key: string): string {
  return key
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/')
}

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Missing required environment variable: ${name}`)
  return value
}

export function createGitHubAdapter(options: {
  owner: string
  repo: string
  token: string
  branch?: string
  fetchImpl?: typeof fetch
}): SyncAdapter {
  const fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init))
  const headers = (extra?: Record<string, string>): Record<string, string> => ({
    Authorization: `Bearer ${options.token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'lab-todo-sync-storage',
    ...(extra ?? {}),
  })
  const baseUrl = (key: string) =>
    `https://api.github.com/repos/${encodeURIComponent(options.owner)}/${encodeURIComponent(options.repo)}/contents/${encodeKey(key)}`

  return {
    name: 'github',
    async read(key: string): Promise<SyncFileObject | null> {
      const url = new URL(baseUrl(key))
      if (options.branch) url.searchParams.set('ref', options.branch)
      const res = await fetchImpl(url.toString(), { method: 'GET', headers: headers(), cache: 'no-store' })
      if (res.status === 404) return null
      if (!res.ok) throw new Error(`GitHub read failed for ${key} (${res.status})`)
      const body = (await res.json()) as { content?: string; sha?: string }
      if (!body.sha) throw new Error(`GitHub returned no sha for ${key}`)
      return { content: Buffer.from(body.content ?? '', 'base64').toString('utf8'), sha: body.sha }
    },
    async write(key: string, content: string, expectedSha: string | null, message: string): Promise<void> {
      const payload: Record<string, unknown> = {
        message,
        content: Buffer.from(content, 'utf8').toString('base64'),
      }
      if (expectedSha !== null) payload.sha = expectedSha
      if (options.branch) payload.branch = options.branch
      const res = await fetchImpl(baseUrl(key), {
        method: 'PUT',
        headers: headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
        cache: 'no-store',
      })
      if (res.status === 409 || res.status === 422) {
        throw new Error(`Conflict writing ${key} to GitHub (${res.status}). Re-run with --force to overwrite.`)
      }
      if (!res.ok) throw new Error(`GitHub write failed for ${key} (${res.status})`)
    },
  }
}

export function createR2Adapter(options: {
  accountId: string
  accessKeyId: string
  secretAccessKey: string
  bucket: string
  endpoint?: string
  fetchImpl?: typeof fetch
}): SyncAdapter {
  const fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init))
  const endpoint = (options.endpoint ?? `https://${options.accountId}.r2.cloudflarestorage.com`).replace(/\/+$/, '')
  const client = new AwsClient({
    accessKeyId: options.accessKeyId,
    secretAccessKey: options.secretAccessKey,
    region: 'auto',
    service: 's3',
  })
  const objectUrl = (key: string) => `${endpoint}/${encodeURIComponent(options.bucket)}/${encodeKey(key)}`

  return {
    name: 'r2',
    async read(key: string): Promise<SyncFileObject | null> {
      const signed = await client.sign(objectUrl(key), { method: 'GET' })
      const res = await fetchImpl(signed, { cache: 'no-store' })
      if (res.status === 404) return null
      if (!res.ok) throw new Error(`R2 read failed for ${key} (${res.status})`)
      const sha = normalizeEtag(res.headers.get('etag'))
      if (!sha) throw new Error(`R2 returned no ETag for ${key}`)
      const content = await res.text()
      return { content, sha }
    },
    async write(key: string, content: string, expectedSha: string | null): Promise<void> {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (expectedSha !== null) headers['If-Match'] = `"${expectedSha}"`
      else headers['If-None-Match'] = '*'
      const signed = await client.sign(objectUrl(key), { method: 'PUT', headers, body: content })
      const res = await fetchImpl(signed, { cache: 'no-store' })
      if (res.status === 412 || res.status === 409) {
        throw new Error(`Conflict writing ${key} to R2 (${res.status}). Re-run with --force to overwrite.`)
      }
      if (!res.ok) throw new Error(`R2 write failed for ${key} (${res.status})`)
    },
  }
}

function adapterFromEnv(backend: SyncBackend): SyncAdapter {
  if (backend === 'github') {
    return createGitHubAdapter({
      owner: requiredEnv('GITHUB_OWNER'),
      repo: requiredEnv('GITHUB_DATA_REPO'),
      token: requiredEnv('GITHUB_PAT'),
      branch: process.env.GITHUB_BRANCH?.trim() || undefined,
    })
  }
  return createR2Adapter({
    accountId: requiredEnv('R2_ACCOUNT_ID'),
    accessKeyId: requiredEnv('R2_ACCESS_KEY_ID'),
    secretAccessKey: requiredEnv('R2_SECRET_ACCESS_KEY'),
    bucket: requiredEnv('R2_BUCKET'),
  })
}

function parseBoardIds(indexContent: string): string[] {
  const parsed = JSON.parse(indexContent) as { boards?: Array<{ id?: unknown }> }
  if (!Array.isArray(parsed.boards)) return []
  return parsed.boards
    .map((entry) => entry?.id)
    .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
}

/**
 * Copies workspace JSON files between GitHub and Cloudflare R2.
 * Always writes individual `boards/{id}.json` files *before* `boards/index.json`
 * so readers never see an index entry pointing at a missing board object.
 */
export async function syncStorage(options: {
  source: SyncAdapter
  target: SyncAdapter
  dryRun: boolean
  force: boolean
}): Promise<SyncResult> {
  const { source, target, dryRun, force } = options
  if (source.name === target.name) {
    throw new Error('Source and target backends must be different.')
  }

  const indexObj = await source.read(BOARD_INDEX_PATH)
  const boardIds = indexObj ? parseBoardIds(indexObj.content) : []

  // Order matters: metadata + users + every board file BEFORE boards/index.json.
  const keys = [
    SCHEMA_VERSION_PATH,
    USERS_PATH,
    ...boardIds.map((id) => `boards/${id}.json`),
    ...(indexObj ? [BOARD_INDEX_PATH] : []),
  ]

  const rows: SyncSummaryRow[] = []
  for (const key of keys) {
    const srcObj = key === BOARD_INDEX_PATH ? indexObj : await source.read(key)
    if (!srcObj) continue
    const bytes = Buffer.byteLength(srcObj.content, 'utf8')
    const existing = await target.read(key)

    let action: SyncSummaryRow['action']
    if (!existing) action = 'create'
    else if (existing.content === srcObj.content) action = 'identical'
    else if (!force) action = 'skip-exists'
    else action = 'overwrite'

    rows.push({ key, action, bytes })
    if (dryRun || action === 'identical' || action === 'skip-exists') continue

    await target.write(
      key,
      srcObj.content,
      action === 'overwrite' ? existing!.sha : null,
      `Sync ${key} from ${source.name} to ${target.name}`,
    )
  }

  return { from: source.name, to: target.name, dryRun, force, rows }
}

export function parseSyncArgs(argv: string[], defaults?: { from?: SyncBackend; to?: SyncBackend }): {
  from: SyncBackend
  to: SyncBackend
  dryRun: boolean
  force: boolean
} {
  let from: string | undefined = defaults?.from
  let to: string | undefined = defaults?.to
  let dryRun = false
  let force = false

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--from' && argv[i + 1]) {
      from = argv[++i]
    } else if (arg.startsWith('--from=')) {
      from = arg.slice('--from='.length)
    } else if (arg === '--to' && argv[i + 1]) {
      to = argv[++i]
    } else if (arg.startsWith('--to=')) {
      to = arg.slice('--to='.length)
    } else if (arg === '--dry-run') {
      dryRun = true
    } else if (arg === '--force') {
      force = true
    } else if (arg === '--') {
      continue
    } else {
      throw new Error(`Unknown flag: ${arg}`)
    }
  }

  if (from !== 'github' && from !== 'r2') {
    throw new Error('Specify --from github or --from r2.')
  }
  if (to !== 'github' && to !== 'r2') {
    throw new Error('Specify --to github or --to r2.')
  }
  if (from === to) {
    throw new Error('Source (--from) and target (--to) must be different.')
  }
  return { from, to, dryRun, force }
}

export async function runSyncCli(argv: string[], defaults?: { from?: SyncBackend; to?: SyncBackend }): Promise<void> {
  const args = parseSyncArgs(argv, defaults)
  const source = adapterFromEnv(args.from)
  const target = adapterFromEnv(args.to)
  const result = await syncStorage({ source, target, dryRun: args.dryRun, force: args.force })

  const label = result.dryRun ? 'DRY RUN' : 'SYNCED'
  console.log(`${label}: ${result.from} -> ${result.to} (${result.rows.length} files inspected)`)
  for (const row of result.rows) {
    console.log(`  ${row.action.padEnd(11)}  ${row.key}  (${row.bytes} B)`)
  }
  const skipped = result.rows.filter((r) => r.action === 'skip-exists').length
  if (skipped > 0) {
    console.log(`Note: ${skipped} existing file(s) skipped. Re-run with --force to overwrite target files.`)
  }
}

const isDirectEntry = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (isDirectEntry) {
  runSyncCli(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  })
}
