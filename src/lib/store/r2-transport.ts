import { AwsClient } from 'aws4fetch'
import {
  FileConflictError,
  FileTransportError,
  byteLength,
  type FileReadResult,
  type FileTransport,
  type FileWriteOptions,
  type StoredFile,
} from './transport'

export interface R2TransportOptions {
  accountId: string
  accessKeyId: string
  secretAccessKey: string
  bucket: string
  /** Optional custom S3 endpoint (useful for tests or local R2 emulators). */
  endpoint?: string
  fetchImpl?: typeof fetch
}

export function normalizeEtag(raw: string | null | undefined): string | null {
  if (!raw) return null
  const normalized = raw.trim().replace(/^W\//i, '').replace(/^"|"$/g, '')
  return normalized || null
}

/**
 * Persists workspace JSON files in Cloudflare R2 via SigV4-signed S3 HTTP calls
 * (`aws4fetch`). Conditional reads use `If-None-Match`; updates require
 * `If-Match`; creates require `If-None-Match: *` so concurrent writers never
 * silently overwrite each other.
 */
export class R2FileTransport implements FileTransport {
  private readonly endpoint: string
  private readonly bucket: string
  private readonly client: AwsClient
  private readonly fetchImpl: typeof fetch
  private readonly cache = new Map<string, StoredFile>()

  constructor(options: R2TransportOptions) {
    this.endpoint = (options.endpoint ?? `https://${options.accountId}.r2.cloudflarestorage.com`).replace(/\/+$/, '')
    this.bucket = options.bucket
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init))
    this.client = new AwsClient({
      accessKeyId: options.accessKeyId,
      secretAccessKey: options.secretAccessKey,
      region: 'auto',
      service: 's3',
    })
  }

  private objectUrl(path: string): string {
    const encodedKey = path
      .split('/')
      .filter(Boolean)
      .map((segment) => encodeURIComponent(segment))
      .join('/')
    return `${this.endpoint}/${encodeURIComponent(this.bucket)}/${encodedKey}`
  }

  private async signedFetch(url: string, init: RequestInit): Promise<Response> {
    const signed = await this.client.sign(url, init)
    return this.fetchImpl(signed, { cache: 'no-store' })
  }

  private failure(status: number, action: string): FileTransportError {
    // Never echo response bodies: they can contain bucket/request details.
    return new FileTransportError(`Cloudflare R2 ${action} failed (${status})`, status)
  }

  async read(path: string): Promise<FileReadResult> {
    const cached = this.cache.get(path)
    const headers: Record<string, string> = {}
    if (cached) headers['If-None-Match'] = `"${cached.sha}"`

    const res = await this.signedFetch(this.objectUrl(path), {
      method: 'GET',
      headers,
    })

    if (res.status === 304) {
      if (cached) return { kind: 'ok', file: cached, notModified: true }
      return { kind: 'not-found' }
    }
    if (res.status === 404) {
      this.cache.delete(path)
      return { kind: 'not-found' }
    }
    if (!res.ok) throw this.failure(res.status, `read ${path}`)

    const sha = normalizeEtag(res.headers.get('etag'))
    if (!sha) throw new FileTransportError(`Cloudflare R2 returned no ETag for ${path}.`)

    const content = await res.text()
    const file: StoredFile = {
      content,
      sha,
      size: byteLength(content),
    }
    this.cache.set(path, file)
    return { kind: 'ok', file, notModified: false }
  }

  async write(path: string, content: string, options: FileWriteOptions): Promise<StoredFile> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    }
    if (options.expectedSha !== null) headers['If-Match'] = `"${options.expectedSha}"`
    else headers['If-None-Match'] = '*'

    const res = await this.signedFetch(this.objectUrl(path), {
      method: 'PUT',
      headers,
      body: content,
    })

    if (res.status === 412 || res.status === 409) {
      throw new FileConflictError(`Cloudflare R2 rejected the write to ${path} (ETag mismatch).`)
    }
    if (!res.ok) throw this.failure(res.status, `write ${path}`)

    const sha = normalizeEtag(res.headers.get('etag'))
    if (!sha) throw new FileTransportError(`Cloudflare R2 returned no ETag after writing ${path}.`)

    const file: StoredFile = {
      content,
      sha,
      size: byteLength(content),
    }
    this.cache.set(path, file)
    return file
  }

  async remove(path: string): Promise<void> {
    const res = await this.signedFetch(this.objectUrl(path), {
      method: 'DELETE',
    })
    if (res.status === 404) {
      this.cache.delete(path)
      return
    }
    if (!res.ok) throw this.failure(res.status, `delete ${path}`)
    this.cache.delete(path)
  }
}
