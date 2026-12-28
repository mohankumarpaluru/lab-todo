import { randomBytes, scrypt as scryptCallback, timingSafeEqual, type ScryptOptions } from 'node:crypto'
import { passwordParamsSchema } from './schemas'

export interface PasswordParams {
  N: number
  r: number
  p: number
  keylen: number
}

export interface PasswordRecord {
  passwordHash: string
  passwordSalt: string
  passwordParams: PasswordParams
}

/** scrypt cost: N=2^15, r=8, p=1 (~32 MB per derivation). */
export const DEFAULT_PASSWORD_PARAMS: PasswordParams = { N: 2 ** 15, r: 8, p: 1, keylen: 64 }
const SALT_BYTES = 16
const SCRYPT_MAXMEM = 256 * 1024 * 1024

function derive(password: string, salt: Buffer, params: PasswordParams): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const options: ScryptOptions = {
      N: params.N,
      r: params.r,
      p: params.p,
      maxmem: SCRYPT_MAXMEM,
    }
    scryptCallback(password, salt, params.keylen, options, (error, derivedKey) => {
      if (error) reject(error)
      else resolve(derivedKey)
    })
  })
}

export async function hashPassword(password: string, params: PasswordParams = DEFAULT_PASSWORD_PARAMS): Promise<PasswordRecord> {
  const salt = randomBytes(SALT_BYTES)
  const derived = await derive(password, salt, params)
  return {
    passwordHash: derived.toString('base64'),
    passwordSalt: salt.toString('base64'),
    passwordParams: { ...params },
  }
}

export async function verifyPassword(password: string, record: PasswordRecord): Promise<boolean> {
  try {
    const params = passwordParamsSchema.parse(record.passwordParams)
    const salt = Buffer.from(record.passwordSalt, 'base64')
    const expected = Buffer.from(record.passwordHash, 'base64')
    if (salt.length === 0 || expected.length !== params.keylen) return false
    const derived = await derive(password, salt, params)
    if (derived.length !== expected.length) return false
    return timingSafeEqual(derived, expected)
  } catch {
    return false
  }
}

let dummyRecord: Promise<PasswordRecord> | null = null

/**
 * A valid record used to verify passwords for unknown usernames so that login
 * takes the same time whether or not the account exists.
 */
export function getDummyPasswordRecord(): Promise<PasswordRecord> {
  if (!dummyRecord) dummyRecord = hashPassword(randomBytes(24).toString('base64'))
  return dummyRecord
}
