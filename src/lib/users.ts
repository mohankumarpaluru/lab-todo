import type { User } from '@/lib/workspace/types'
import { canManageUsers } from './authz'
import { HttpError } from './http-error'
import { newId, nowIso } from './ids'
import { getDummyPasswordRecord, hashPassword, verifyPassword } from './password'
import { MIN_PASSWORD_LENGTH, USERNAME_PATTERN, type StoredUser } from './schemas'
import { ensureSchemaFiles, loadUsersFile, updateUsersFile, writeUsersFile } from './store/files'
import { FileConflictError } from './store/transport'

export const INVALID_CREDENTIALS_MESSAGE = 'Invalid username or password'
const ADMIN_ONLY_MESSAGE = 'Administrator access is required.'

/** Strips password material and session bookkeeping before anything leaves the server. */
export function toPublicUser(user: StoredUser): User {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    status: user.status,
    mustChangePassword: user.mustChangePassword,
    createdAt: user.createdAt,
  }
}

export function toPublicUsers(users: StoredUser[]): User[] {
  return users.map(toPublicUser)
}

export function prettifyUsername(username: string): string {
  const words = username.split(/[._-]+/).filter(Boolean)
  if (words.length === 0) return username
  return words
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
    .slice(0, 60)
}

interface BuildUserParams {
  username: string
  displayName?: string
  role: 'admin' | 'user'
  password: string
  mustChangePassword: boolean
  now?: string
}

async function buildStoredUser(params: BuildUserParams): Promise<StoredUser> {
  const password = await hashPassword(params.password)
  const now = params.now ?? nowIso()
  return {
    id: newId('user'),
    username: params.username,
    displayName: params.displayName?.trim() || prettifyUsername(params.username),
    role: params.role,
    status: 'active',
    mustChangePassword: params.mustChangePassword,
    sessionVersion: 1,
    ...password,
    createdAt: now,
    updatedAt: now,
  }
}

/**
 * Seeds users.json from BOOTSTRAP_ADMIN_* only when the file has no users yet.
 * The bootstrap administrator must change their temporary password on first use.
 */
export async function ensureBootstrapAdmin(credentials: { username: string; password: string }): Promise<void> {
  await ensureSchemaFiles()
  const current = await loadUsersFile()
  if (current.users.length > 0) return

  const username = credentials.username.trim().toLowerCase()
  const record = await buildStoredUser({
    username,
    role: 'admin',
    password: credentials.password,
    mustChangePassword: true,
  })
  try {
    await writeUsersFile([record], current.exists ? current.sha : null, 'Create bootstrap administrator')
  } catch (error) {
    // Another instance seeded it first; the existing users stay authoritative.
    if (error instanceof FileConflictError) return
    throw error
  }
}

/**
 * Checks a username/password pair. Unknown usernames still pay for a scrypt
 * derivation and receive the exact same error as a wrong password, so responses
 * cannot be used to enumerate accounts.
 */
export async function authenticateCredentials(usernameInput: string, password: string): Promise<StoredUser> {
  const username = usernameInput.trim().toLowerCase()
  const { users } = await loadUsersFile()
  const user = users.find((candidate) => candidate.username === username)

  if (!user) {
    await verifyPassword(password, await getDummyPasswordRecord())
    throw new HttpError(401, INVALID_CREDENTIALS_MESSAGE)
  }

  const valid = await verifyPassword(password, user)
  if (!valid || user.status !== 'active') {
    throw new HttpError(401, INVALID_CREDENTIALS_MESSAGE)
  }
  return user
}

export async function listUsers(actor: StoredUser): Promise<User[]> {
  if (!canManageUsers(actor)) throw new HttpError(403, ADMIN_ONLY_MESSAGE)
  const { users } = await loadUsersFile()
  return toPublicUsers(users)
}

export interface CreateUserParams {
  username: string
  temporaryPassword: string
  role: 'admin' | 'user'
  displayName?: string
}

export async function createUser(actor: StoredUser, input: CreateUserParams): Promise<User> {
  if (!canManageUsers(actor)) throw new HttpError(403, ADMIN_ONLY_MESSAGE)
  const username = input.username.trim().toLowerCase()
  if (!USERNAME_PATTERN.test(username)) {
    throw new HttpError(422, 'Usernames are 3–24 characters: letters, numbers, dots, dashes or underscores.')
  }
  if (input.temporaryPassword.length < MIN_PASSWORD_LENGTH) {
    throw new HttpError(422, `Temporary password must be at least ${MIN_PASSWORD_LENGTH} characters.`)
  }

  const existing = await loadUsersFile()
  if (existing.users.some((candidate) => candidate.username === username)) {
    throw new HttpError(422, 'That username is already taken.')
  }

  const record = await buildStoredUser({
    username,
    displayName: input.displayName,
    role: input.role,
    password: input.temporaryPassword,
    mustChangePassword: true,
  })

  return updateUsersFile((users) => {
    if (users.some((candidate) => candidate.username === username)) {
      throw new HttpError(422, 'That username is already taken.')
    }
    return { users: [...users, record], result: toPublicUser(record) }
  })
}

export async function resetUserPassword(actor: StoredUser, userId: string, temporaryPassword: string): Promise<User> {
  if (!canManageUsers(actor)) throw new HttpError(403, ADMIN_ONLY_MESSAGE)
  if (temporaryPassword.length < MIN_PASSWORD_LENGTH) {
    throw new HttpError(422, `Temporary password must be at least ${MIN_PASSWORD_LENGTH} characters.`)
  }
  const password = await hashPassword(temporaryPassword)
  const now = nowIso()
  return updateUsersFile((users) => {
    const index = users.findIndex((candidate) => candidate.id === userId)
    if (index < 0) throw new HttpError(404, 'That user no longer exists.')
    const target = users[index]
    const next: StoredUser = {
      ...target,
      ...password,
      mustChangePassword: true,
      sessionVersion: target.sessionVersion + 1,
      updatedAt: now,
    }
    users[index] = next
    return { users, result: toPublicUser(next) }
  })
}

export async function setUserStatus(actor: StoredUser, userId: string, status: 'active' | 'disabled'): Promise<User> {
  if (!canManageUsers(actor)) throw new HttpError(403, ADMIN_ONLY_MESSAGE)
  const now = nowIso()
  return updateUsersFile((users) => {
    const index = users.findIndex((candidate) => candidate.id === userId)
    if (index < 0) throw new HttpError(404, 'That user no longer exists.')
    const target = users[index]
    if (target.id === actor.id && status === 'disabled') {
      throw new HttpError(400, 'You can’t disable your own account.')
    }
    const next: StoredUser = {
      ...target,
      status,
      sessionVersion: status === 'disabled' ? target.sessionVersion + 1 : target.sessionVersion,
      updatedAt: now,
    }
    users[index] = next
    return { users, result: toPublicUser(next) }
  })
}

export interface PasswordChangeResult {
  user: StoredUser
}

/**
 * Verifies the current password, stores the new hash, clears mustChangePassword
 * and bumps sessionVersion so every earlier session token is revoked.
 */
export async function changePassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
): Promise<PasswordChangeResult> {
  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    throw new HttpError(422, `New password must be at least ${MIN_PASSWORD_LENGTH} characters.`)
  }
  if (newPassword === currentPassword) {
    throw new HttpError(422, 'Choose a password that is different from the current one.')
  }
  return updateUsersFile(async (users) => {
    const index = users.findIndex((candidate) => candidate.id === userId)
    if (index < 0) throw new HttpError(401, 'Sign in to continue.')
    const target = users[index]
    const valid = await verifyPassword(currentPassword, target)
    if (!valid) throw new HttpError(400, 'Current password is incorrect.')

    const password = await hashPassword(newPassword)
    const next: StoredUser = {
      ...target,
      ...password,
      mustChangePassword: false,
      sessionVersion: target.sessionVersion + 1,
      updatedAt: nowIso(),
    }
    users[index] = next
    return { users, result: { user: next } }
  })
}
