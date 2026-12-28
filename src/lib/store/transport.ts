export interface StoredFile {
  content: string
  sha: string
  size: number
}

export type FileReadResult =
  | { kind: 'ok'; file: StoredFile; notModified: boolean }
  | { kind: 'not-found' }

export interface FileWriteOptions {
  /** `null` means the file must not exist yet; a string must match the current sha exactly. */
  expectedSha: string | null
  message: string
}

/**
 * The small file-store contract shared by the GitHub Contents API transport and
 * the local development transport. Reads are conditional when the transport
 * already cached a file; writes always require the caller's expected sha.
 */
export interface FileTransport {
  read(path: string): Promise<FileReadResult>
  write(path: string, content: string, options: FileWriteOptions): Promise<StoredFile>
  remove(path: string, options: { expectedSha: string; message: string }): Promise<void>
}

export class FileConflictError extends Error {
  constructor(message = 'The file changed since it was loaded.') {
    super(message)
    this.name = 'FileConflictError'
  }
}

export class FileNotFoundError extends Error {
  constructor(path: string) {
    super(`The file ${path} does not exist.`)
    this.name = 'FileNotFoundError'
  }
}

export class FileTransportError extends Error {
  readonly status?: number

  constructor(message: string, status?: number) {
    super(message)
    this.name = 'FileTransportError'
    this.status = status
  }
}

export function byteLength(value: string): number {
  return Buffer.byteLength(value, 'utf8')
}
