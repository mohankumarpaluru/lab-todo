import { z } from 'zod'
import {
  boardFileSchema,
  boardIndexSchema,
  schemaVersionFileSchema,
  SCHEMA_VERSION,
  usersFileSchema,
  type BoardFile,
  type BoardIndexEntry,
  type StoredUser,
} from '../schemas'
import { getFileTransport } from './index'
import { FileConflictError, byteLength, type StoredFile } from './transport'

export const USERS_PATH = 'users.json'
export const BOARD_INDEX_PATH = 'boards/index.json'
export const SCHEMA_VERSION_PATH = 'metadata/schema-version.json'
export const BOARD_SIZE_WARNING_BYTES = 800 * 1024
const MAX_UPDATE_ATTEMPTS = 5

/** Raised when a stored file exists but no longer matches its schema. */
export class StoreCorruptionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StoreCorruptionError'
  }
}

export function boardFilePath(boardId: string): string {
  return `boards/${boardId}.json`
}

export function serializeJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`
}

interface ValidatedFile<T> {
  value: T
  sha: string
  content: string
  size: number
}

async function readValidated<T>(path: string, schema: z.ZodType<T>): Promise<ValidatedFile<T> | null> {
  const result = await getFileTransport().read(path)
  if (result.kind === 'not-found') return null
  let raw: unknown
  try {
    raw = JSON.parse(result.file.content)
  } catch {
    throw new StoreCorruptionError(`Stored file ${path} is not valid JSON.`)
  }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    throw new StoreCorruptionError(`Stored file ${path} does not match its schema.`)
  }
  return {
    value: parsed.data,
    sha: result.file.sha,
    content: result.file.content,
    size: byteLength(result.file.content),
  }
}

// ------------------------------------------------------------------ users.json

export interface LoadedUsers {
  users: StoredUser[]
  sha: string | null
  exists: boolean
}

export async function loadUsersFile(): Promise<LoadedUsers> {
  const file = await readValidated(USERS_PATH, usersFileSchema)
  if (!file) return { users: [], sha: null, exists: false }
  return { users: file.value.users, sha: file.sha, exists: true }
}

export async function writeUsersFile(users: StoredUser[], expectedSha: string | null, message: string): Promise<StoredFile> {
  return getFileTransport().write(USERS_PATH, serializeJson({ schemaVersion: SCHEMA_VERSION, users }), {
    expectedSha,
    message,
  })
}

/** Read-modify-write with bounded retries when another writer changed users.json. */
export async function updateUsersFile<T>(
  mutator: (users: StoredUser[]) => { users: StoredUser[]; result: T } | Promise<{ users: StoredUser[]; result: T }>,
): Promise<T> {
  for (let attempt = 0; attempt < MAX_UPDATE_ATTEMPTS; attempt += 1) {
    const current = await loadUsersFile()
    const { users, result } = await mutator(current.users.map((user) => ({ ...user })))
    try {
      await writeUsersFile(users, current.sha, 'Update workspace users')
      return result
    } catch (error) {
      if (error instanceof FileConflictError && attempt < MAX_UPDATE_ATTEMPTS - 1) continue
      throw error
    }
  }
  throw new FileConflictError('users.json could not be updated after several attempts.')
}

// ------------------------------------------------------------ boards/index.json

export interface LoadedBoardIndex {
  entries: BoardIndexEntry[]
  sha: string | null
  exists: boolean
}

export async function loadBoardIndexFile(): Promise<LoadedBoardIndex> {
  const file = await readValidated(BOARD_INDEX_PATH, boardIndexSchema)
  if (!file) return { entries: [], sha: null, exists: false }
  return { entries: file.value.boards, sha: file.sha, exists: true }
}

export async function writeBoardIndexFile(
  entries: BoardIndexEntry[],
  expectedSha: string | null,
  message: string,
): Promise<StoredFile> {
  return getFileTransport().write(BOARD_INDEX_PATH, serializeJson({ schemaVersion: SCHEMA_VERSION, boards: entries }), {
    expectedSha,
    message,
  })
}

export async function updateBoardIndexFile<T>(
  mutator: (entries: BoardIndexEntry[]) => { entries: BoardIndexEntry[]; result: T } | Promise<{ entries: BoardIndexEntry[]; result: T }>,
): Promise<T> {
  for (let attempt = 0; attempt < MAX_UPDATE_ATTEMPTS; attempt += 1) {
    const current = await loadBoardIndexFile()
    const { entries, result } = await mutator(current.entries.map((entry) => ({ ...entry, shares: entry.shares.map((share) => ({ ...share })) })))
    try {
      await writeBoardIndexFile(entries, current.sha, 'Update board index')
      return result
    } catch (error) {
      if (error instanceof FileConflictError && attempt < MAX_UPDATE_ATTEMPTS - 1) continue
      throw error
    }
  }
  throw new FileConflictError('boards/index.json could not be updated after several attempts.')
}

// -------------------------------------------------------------- boards/{id}.json

export interface LoadedBoardFile {
  board: BoardFile
  sha: string
  sizeBytes: number
  content: string
}

export async function readBoardFile(boardId: string): Promise<LoadedBoardFile | null> {
  const path = boardFilePath(boardId)
  const file = await readValidated(path, boardFileSchema)
  if (!file) return null
  if (file.value.id !== boardId) {
    throw new StoreCorruptionError(`Board file ${path} contains a different board id.`)
  }
  return { board: file.value, sha: file.sha, sizeBytes: file.size, content: file.content }
}

export async function writeBoardFile(board: BoardFile, expectedSha: string | null, message: string): Promise<StoredFile> {
  return getFileTransport().write(boardFilePath(board.id), serializeJson(board), { expectedSha, message })
}

export async function removeBoardFile(boardId: string, expectedSha: string, message: string): Promise<void> {
  await getFileTransport().remove(boardFilePath(boardId), { expectedSha, message })
}

// ---------------------------------------------------------------- bootstrap

/** Creates metadata/schema-version.json and boards/index.json when missing. */
export async function ensureSchemaFiles(): Promise<void> {
  const transport = getFileTransport()

  const meta = await transport.read(SCHEMA_VERSION_PATH)
  if (meta.kind === 'not-found') {
    const value = { schemaVersion: SCHEMA_VERSION, updatedAt: new Date().toISOString() }
    schemaVersionFileSchema.parse(value)
    try {
      await transport.write(SCHEMA_VERSION_PATH, serializeJson(value), {
        expectedSha: null,
        message: 'Initialize schema version',
      })
    } catch (error) {
      if (!(error instanceof FileConflictError)) throw error
    }
  }

  const index = await transport.read(BOARD_INDEX_PATH)
  if (index.kind === 'not-found') {
    try {
      await transport.write(BOARD_INDEX_PATH, serializeJson({ schemaVersion: SCHEMA_VERSION, boards: [] }), {
        expectedSha: null,
        message: 'Initialize board index',
      })
    } catch (error) {
      if (!(error instanceof FileConflictError)) throw error
    }
  }
}
