export interface RateLimitRule {
  limit: number
  windowMs: number
}

export interface ThrottleResult {
  blocked: boolean
  retryAfterSeconds: number
}

const MAX_TRACKED_KEYS = 50_000

/**
 * In-memory sliding-window limiter for sign-in attempts.
 *
 * Serverless instances do not share memory, so this slows a single instance
 * down but is not a global guarantee. Production must also enable a Vercel
 * Firewall rate-limit rule on /todo/api/auth/login (see README).
 */
export class LoginThrottle {
  private readonly attempts = new Map<string, number[]>()

  constructor(private readonly rules: { user: RateLimitRule; ip: RateLimitRule }) {}

  private keys(userKey: string, ipKey: string): Array<{ key: string; rule: RateLimitRule }> {
    return [
      { key: `user:${userKey}`, rule: this.rules.user },
      { key: `ip:${ipKey}`, rule: this.rules.ip },
    ]
  }

  private recent(key: string, windowMs: number, now: number): number[] {
    const list = this.attempts.get(key) ?? []
    const cutoff = now - windowMs
    const trimmed = list.filter((timestamp) => timestamp > cutoff)
    if (trimmed.length === 0) this.attempts.delete(key)
    else this.attempts.set(key, trimmed)
    return trimmed
  }

  check(userKey: string, ipKey: string, now: number = Date.now()): ThrottleResult {
    let retryAfterMs = 0
    for (const { key, rule } of this.keys(userKey, ipKey)) {
      const recent = this.recent(key, rule.windowMs, now)
      if (recent.length >= rule.limit) {
        const oldest = recent[0] ?? now
        retryAfterMs = Math.max(retryAfterMs, oldest + rule.windowMs - now)
      }
    }
    if (retryAfterMs > 0) {
      return { blocked: true, retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)) }
    }
    return { blocked: false, retryAfterSeconds: 0 }
  }

  recordFailure(userKey: string, ipKey: string, now: number = Date.now()): void {
    if (this.attempts.size > MAX_TRACKED_KEYS) this.prune(now)
    for (const { key, rule } of this.keys(userKey, ipKey)) {
      const recent = this.recent(key, rule.windowMs, now)
      recent.push(now)
      this.attempts.set(key, recent)
    }
  }

  resetUser(userKey: string): void {
    this.attempts.delete(`user:${userKey}`)
  }

  clear(): void {
    this.attempts.clear()
  }

  private prune(now: number): void {
    for (const [key, list] of this.attempts) {
      const rule = key.startsWith('user:') ? this.rules.user : this.rules.ip
      if (!list.some((timestamp) => timestamp > now - rule.windowMs)) this.attempts.delete(key)
    }
  }
}

export const loginThrottle = new LoginThrottle({
  user: { limit: 5, windowMs: 15 * 60 * 1000 },
  ip: { limit: 25, windowMs: 15 * 60 * 1000 },
})
