import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import {
  FileConflictError,
  FileNotFoundError,
  FileTransportError,
  byteLength,
  type FileReadResult,
  type FileTransport,
  type FileWriteOptions,
  type StoredFile,
} from './transport'

/** Git's blob object id — the same shape GitHub uses for Contents API shas. */
export function gitBlobSha(content: string): string {
  const buffer = Buffer.from(content, 'utf8')
  return createHash('sha1').update(`blob ${buffer.length}\0`).update(buffer).digest('hex')
}

/**
 * Development-only file store under .data/store. It implements the same sha
 * conflict semantics as GitHub so the app behaves identically before GitHub
 * credentials are configured. Production never selects this transport.
 */
export class LocalFileTransport implements FileTransport {
  private readonly cache = new Map<string, StoredFile>()

  constructor(private readonly root: string) {}

  private resolve(filePath: string): string {
    const target = path.resolve(this.root, filePath)
    const rootWithSep = this.root.endsWith(path.sep) ? this.root : `${this.root}${path.sep}`
    if (target !== this.root && !target.startsWith(rootWithSep)) {
      throw new FileTransportError('Refusing to access a path outside the data directory.')
    }
    return target
  }

  private async stat(filePath: string): Promise<StoredFile | null> {
    try {
      const content = await fs.readFile(this.resolve(filePath), 'utf8')
      return { content, sha: gitBlobSha(content), size: byteLength(content) }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
  }

  async read(filePath: string): Promise<FileReadResult> {
    const file = await this.stat(filePath)
    if (!file) {
      this.cache.delete(filePath)
      return { kind: 'not-found' }
    }
    const cached = this.cache.get(filePath)
    this.cache.set(filePath, file)
    return { kind: 'ok', file, notModified: cached?.sha === file.sha }
  }

  async write(filePath: string, content: string, options: FileWriteOptions): Promise<StoredFile> {
    const existing = await this.stat(filePath)
    if (options.expectedSha === null) {
      if (existing) throw new FileConflictError(`The file ${filePath} already exists.`)
    } else if (!existing || existing.sha !== options.expectedSha) {
      throw new FileConflictError(`The file ${filePath} changed since it was loaded.`)
    }

    const target = this.resolve(filePath)
    await fs.mkdir(path.dirname(target), { recursive: true })
    const temporary = `${target}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
    await fs.writeFile(temporary, content, 'utf8')
    await fs.rename(temporary, target)

    const file: StoredFile = { content, sha: gitBlobSha(content), size: byteLength(content) }
    this.cache.set(filePath, file)
    return file
  }

  async remove(filePath: string, options: { expectedSha: string; message: string }): Promise<void> {
    const existing = await this.stat(filePath)
    if (!existing) {
      this.cache.delete(filePath)
      throw new FileNotFoundError(filePath)
    }
    if (existing.sha !== options.expectedSha) {
      throw new FileConflictError(`The file ${filePath} changed since it was loaded.`)
    }
    await fs.unlink(this.resolve(filePath))
    this.cache.delete(filePath)
  }
}
