export interface HttpErrorOptions {
  code?: string
  details?: Record<string, unknown>
  headers?: Record<string, string>
}

/** An error that maps directly onto an HTTP response. Messages are safe to show to clients. */
export class HttpError extends Error {
  readonly status: number
  readonly code?: string
  readonly details?: Record<string, unknown>
  readonly headers?: Record<string, string>

  constructor(status: number, message: string, options: HttpErrorOptions = {}) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.code = options.code
    this.details = options.details
    this.headers = options.headers
  }
}
