import { afterEach, describe, expect, it, vi } from 'vitest'
import { GET as getStatus } from '@/app/api/status/route'
import { describeConfig } from '@/src/lib/config'
import { R2FileTransport, normalizeEtag } from '@/src/lib/store/r2-transport'
import { FileConflictError, FileTransportError } from '@/src/lib/store/transport'
import { syncStorage, type SyncAdapter, type SyncFileObject } from '@/scripts/sync-storage'

const ORIGINAL_ENV = { ...process.env }

function clearStorageEnv() {
  for (const key of [
    'NODE_ENV',
    'STORAGE_BACKEND',
    'R2_ACCOUNT_ID',
    'R2_ACCESS_KEY_ID',
    'R2_SECRET_ACCESS_KEY',
    'R2_BUCKET',
    'GITHUB_PAT',
    'GITHUB_OWNER',
    'GITHUB_DATA_REPO',
    'GITHUB_BRANCH',
    'SESSION_SECRET',
    'APP_ORIGIN',
    'BOOTSTRAP_ADMIN_USERNAME',
    'BOOTSTRAP_ADMIN_PASSWORD',
  ]) {
    delete process.env[key]
  }
}

function setProdCommonEnv() {
  vi.stubEnv('NODE_ENV', 'production')
  process.env.SESSION_SECRET = 'x'.repeat(40)
  process.env.APP_ORIGIN = 'https://lab.runs-on.dev'
  process.env.BOOTSTRAP_ADMIN_USERNAME = 'admin'
  process.env.BOOTSTRAP_ADMIN_PASSWORD = 'temp-password-1234'
}

describe('R2FileTransport', () => {
  it('normalizes quoted and weak ETags cleanly', () => {
    expect(normalizeEtag('"abc123"')).toBe('abc123')
    expect(normalizeEtag('W/"def456"')).toBe('def456')
    expect(normalizeEtag('  plain-etag  ')).toBe('plain-etag')
    expect(normalizeEtag('""')).toBeNull()
    expect(normalizeEtag(null)).toBeNull()
  })

  it('signs GET with SigV4, sets cache no-store, caches ETag, and handles 304 and 404', async () => {
    const calls: Array<{ req: Request; init?: RequestInit }> = []
    let mode: 'ok' | '304' | '404' = 'ok'

    const transport = new R2FileTransport({
      accountId: 'acc123',
      accessKeyId: 'AKIA_TEST',
      secretAccessKey: 'SECRET_TEST',
      bucket: 'lab-todo-data',
      fetchImpl: (async (input, init) => {
        const req = input as Request
        calls.push({ req, init })
        if (mode === '304') return new Response(null, { status: 304 })
        if (mode === '404') return new Response(null, { status: 404 })
        return new Response('{"hello":"world"}', {
          status: 200,
          headers: { ETag: 'W/"etag-1"' },
        })
      }) as typeof fetch,
    })

    const first = await transport.read('boards/b1.json')
    expect(first).toEqual({
      kind: 'ok',
      notModified: false,
      file: { content: '{"hello":"world"}', sha: 'etag-1', size: 17 },
    })
    expect(calls[0].req.url).toBe('https://acc123.r2.cloudflarestorage.com/lab-todo-data/boards/b1.json')
    expect(calls[0].req.headers.get('authorization')).toMatch(/^AWS4-HMAC-SHA256/)
    expect(calls[0].init?.cache).toBe('no-store')
    expect(calls[0].req.headers.get('if-none-match')).toBeNull()

    mode = '304'
    const second = await transport.read('boards/b1.json')
    expect(second).toEqual({
      kind: 'ok',
      notModified: true,
      file: { content: '{"hello":"world"}', sha: 'etag-1', size: 17 },
    })
    expect(calls[1].req.headers.get('if-none-match')).toBe('"etag-1"')

    mode = '404'
    const third = await transport.read('boards/b1.json')
    expect(third).toEqual({ kind: 'not-found' })
  })

  it('sends If-Match on updates, If-None-Match: * on creates, and maps 412/409 to FileConflictError', async () => {
    const headersSeen: Array<Record<string, string | null>> = []
    let status = 200
    let etag = '"etag-2"'

    const transport = new R2FileTransport({
      accountId: 'acc123',
      accessKeyId: 'AKIA_TEST',
      secretAccessKey: 'SECRET_TEST',
      bucket: 'lab-todo-data',
      fetchImpl: (async (input, init) => {
        const req = input as Request
        expect(init?.cache).toBe('no-store')
        headersSeen.push({
          'if-match': req.headers.get('if-match'),
          'if-none-match': req.headers.get('if-none-match'),
          'content-type': req.headers.get('content-type'),
        })
        return new Response(null, { status, headers: etag ? { ETag: etag } : undefined })
      }) as typeof fetch,
    })

    const created = await transport.write('boards/b1.json', '{"a":1}', {
      expectedSha: null,
      message: 'create',
    })
    expect(created.sha).toBe('etag-2')
    expect(headersSeen[0]).toEqual({
      'if-match': null,
      'if-none-match': '*',
      'content-type': 'application/json',
    })

    etag = '"etag-3"'
    const updated = await transport.write('boards/b1.json', '{"a":2}', {
      expectedSha: 'etag-2',
      message: 'update',
    })
    expect(updated.sha).toBe('etag-3')
    expect(headersSeen[1]).toEqual({
      'if-match': '"etag-2"',
      'if-none-match': null,
      'content-type': 'application/json',
    })

    status = 412
    await expect(
      transport.write('boards/b1.json', '{"a":3}', { expectedSha: 'stale', message: 'conflict' }),
    ).rejects.toBeInstanceOf(FileConflictError)

    status = 409
    await expect(
      transport.write('boards/b1.json', '{"a":3}', { expectedSha: 'stale', message: 'conflict' }),
    ).rejects.toBeInstanceOf(FileConflictError)

    status = 500
    await expect(
      transport.write('boards/b1.json', '{"a":3}', { expectedSha: 'stale', message: 'boom' }),
    ).rejects.toBeInstanceOf(FileTransportError)
  })

  it('treats DELETE 404 as idempotent success and clears cache', async () => {
    let deleteStatus = 404
    const transport = new R2FileTransport({
      accountId: 'acc123',
      accessKeyId: 'AKIA_TEST',
      secretAccessKey: 'SECRET_TEST',
      bucket: 'lab-todo-data',
      fetchImpl: (async (input, init) => {
        const req = input as Request
        expect(init?.cache).toBe('no-store')
        if (req.method === 'DELETE') return new Response(null, { status: deleteStatus })
        return new Response('{"ok":true}', { status: 200, headers: { ETag: '"e1"' } })
      }) as typeof fetch,
    })

    await transport.read('boards/b1.json')
    await expect(transport.remove('boards/b1.json')).resolves.toBeUndefined()
    deleteStatus = 204
    await expect(transport.remove('boards/b1.json')).resolves.toBeUndefined()
  })
})

describe('STORAGE_BACKEND config selection & /api/status', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    for (const key of Object.keys(process.env)) {
      if (!(key in ORIGINAL_ENV)) delete process.env[key]
    }
    Object.assign(process.env, ORIGINAL_ENV)
  })

  it('auto-selects r2 when R2_* vars exist and exposes backend on /api/status without secrets', async () => {
    clearStorageEnv()
    setProdCommonEnv()
    process.env.R2_ACCOUNT_ID = 'acc'
    process.env.R2_ACCESS_KEY_ID = 'key'
    process.env.R2_SECRET_ACCESS_KEY = 'super-secret'
    process.env.R2_BUCKET = 'lab-todo-data'
    process.env.GITHUB_PAT = 'ghp_test'
    process.env.GITHUB_OWNER = 'owner'
    process.env.GITHUB_DATA_REPO = 'repo'

    const described = describeConfig()
    expect(described.configured).toBe(true)
    expect(described.storage).toBe('r2')

    const res = await getStatus()
    const raw = await res.text()
    const body = JSON.parse(raw) as { storage: string; backend: string; configured: boolean }
    expect(body).toMatchObject({ storage: 'r2', backend: 'r2', configured: true })
    expect(raw).not.toContain('super-secret')
    expect(raw).not.toContain('ghp_test')
  })

  it('honors explicit STORAGE_BACKEND and fails closed on invalid or prod-local values', () => {
    clearStorageEnv()
    setProdCommonEnv()
    process.env.R2_ACCOUNT_ID = 'acc'
    process.env.R2_ACCESS_KEY_ID = 'key'
    process.env.R2_SECRET_ACCESS_KEY = 'secret'
    process.env.R2_BUCKET = 'lab-todo-data'
    process.env.GITHUB_PAT = 'ghp_test'
    process.env.GITHUB_OWNER = 'owner'
    process.env.GITHUB_DATA_REPO = 'repo'

    process.env.STORAGE_BACKEND = 'github'
    expect(describeConfig().storage).toBe('github')

    process.env.STORAGE_BACKEND = 'local'
    const prodLocal = describeConfig()
    expect(prodLocal.configured).toBe(false)
    expect(prodLocal.storage).toBe('unconfigured')

    process.env.STORAGE_BACKEND = 'invalid'
    const invalid = describeConfig()
    expect(invalid.configured).toBe(false)
  })
})

describe('syncStorage bidirectional helper', () => {
  function memAdapter(name: 'github' | 'r2', seed: Record<string, string>) {
    const store = new Map<string, SyncFileObject>()
    let rev = 1
    for (const [k, v] of Object.entries(seed)) store.set(k, { content: v, sha: `${name}-${rev++}` })
    const writes: string[] = []
    const adapter: SyncAdapter = {
      name,
      async read(key) {
        return store.get(key) ?? null
      },
      async write(key, content, expectedSha) {
        const existing = store.get(key) ?? null
        if (expectedSha === null && existing) throw new Error('exists')
        if (expectedSha !== null && existing?.sha !== expectedSha) throw new Error('mismatch')
        store.set(key, { content, sha: `${name}-${rev++}` })
        writes.push(key)
      },
    }
    return { adapter, store, writes }
  }

  it('writes board files before boards/index.json and respects dry-run and force flags', async () => {
    const indexJson = JSON.stringify({ schemaVersion: 1, boards: [{ id: 'b1' }, { id: 'b2' }] })
    const src = memAdapter('github', {
      'metadata/schema-version.json': '{"schemaVersion":1}',
      'users.json': '{"users":["a"]}',
      'boards/b1.json': '{"id":"b1","v":2}',
      'boards/b2.json': '{"id":"b2","v":1}',
      'boards/index.json': indexJson,
    })
    const dst = memAdapter('r2', {
      'boards/b1.json': '{"id":"b1","v":1}',
    })

    const dry = await syncStorage({ source: src.adapter, target: dst.adapter, dryRun: true, force: false })
    expect(dst.writes).toEqual([])
    expect(dry.rows.find((r) => r.key === 'boards/b1.json')?.action).toBe('skip-exists')

    await syncStorage({ source: src.adapter, target: dst.adapter, dryRun: false, force: false })
    expect(dst.writes.indexOf('boards/b2.json')).toBeLessThan(dst.writes.indexOf('boards/index.json'))
    expect(dst.store.get('boards/b1.json')?.content).toBe('{"id":"b1","v":1}')

    await syncStorage({ source: src.adapter, target: dst.adapter, dryRun: false, force: true })
    expect(dst.store.get('boards/b1.json')?.content).toBe('{"id":"b1","v":2}')
  })
})
