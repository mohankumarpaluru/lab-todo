import { z } from 'zod'

export const SCHEMA_VERSION = 1
export const MIN_PASSWORD_LENGTH = 10

/** Path-safe identifiers for boards, columns, tasks and users. */
export const ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,63}$/
export const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,23}$/
export const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export const BOARD_ACCENT_VALUES = ['terracotta', 'cobalt', 'sage', 'ochre', 'plum', 'slate'] as const
export const BOARD_MODE_VALUES = ['individual', 'team'] as const
export const PRIORITY_VALUES = ['low', 'medium', 'high'] as const

export const boardAccentSchema = z.enum(BOARD_ACCENT_VALUES)
export const boardModeSchema = z.enum(BOARD_MODE_VALUES)
export const prioritySchema = z.enum(PRIORITY_VALUES)
export const shareRoleSchema = z.enum(['editor', 'viewer'])
export const idSchema = z.string().regex(ID_PATTERN, 'Invalid identifier.')
export const shaSchema = z.string().min(1).max(200)
export const dateOnlySchema = z.string().regex(DATE_ONLY_PATTERN, 'Enter a valid date (YYYY-MM-DD).')

const timestampSchema = z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'Invalid timestamp.')

export const usernameInputSchema = z
  .string()
  .max(64)
  .transform((value) => value.trim().toLowerCase())
  .pipe(
    z
      .string()
      .regex(USERNAME_PATTERN, 'Usernames are 3–24 characters: letters, numbers, dots, dashes or underscores.'),
  )

export const boardTitleSchema = z
  .string()
  .max(200)
  .transform((value) => value.trim().replace(/\s+/g, ' '))
  .pipe(z.string().min(1, 'Board title is required.').max(80, 'Board title must be 80 characters or fewer.'))

// ------------------------------------------------------------------ stored files

export const shareSchema = z
  .object({
    userId: idSchema,
    role: shareRoleSchema,
  })
  .strict()

export const columnSchema = z
  .object({
    id: idSchema,
    title: z.string().min(1).max(40),
    isDone: z.boolean(),
  })
  .strict()

export const taskSchema = z
  .object({
    id: idSchema,
    boardId: idSchema,
    columnId: idSchema,
    title: z.string().min(1).max(200),
    description: z.string().max(20_000),
    priority: prioritySchema,
    tags: z.array(z.string().max(24)).max(8),
    dueDate: dateOnlySchema.nullable(),
    completed: z.boolean(),
    previousColumnId: idSchema.nullable(),
    order: z.number().int().min(0),
    // Backward-compatible task assignment field: omitted on older files.
    assigneeId: idSchema.nullable().optional(),
    // Backward-compatible focus fields: older files omit them and read as zero/false.
    timeSpentSeconds: z.number().int().min(0).max(100_000_000).optional(),
    pomodoroCount: z.number().int().min(0).max(100_000).optional(),
    isTodayFocus: z.boolean().optional(),
    // Backward-compatible timeblock fields: absent on older files.
    scheduledDate: dateOnlySchema.optional(),
    scheduledStartMinute: z.number().int().min(0).max(1439).optional(),
    scheduledDurationMinutes: z.number().int().min(15).max(180).optional(),
    completedAt: timestampSchema.optional(),
    createdBy: z.string().min(1).max(128),
    updatedBy: z.string().min(1).max(128),
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
  })
  .strict()

export const boardFileSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    id: idSchema,
    title: z.string().min(1).max(80),
    ownerId: idSchema,
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
    updatedBy: z.string().min(1).max(128),
    accent: boardAccentSchema.default('terracotta'),
    mode: boardModeSchema.optional(),
    hideAdminsFromMembers: z.boolean().optional(),
    shares: z.array(shareSchema).max(500),
    columns: z.array(columnSchema).min(1).max(50),
    tasks: z.array(taskSchema).max(5000),
  })
  .strict()

export const boardIndexEntrySchema = z
  .object({
    id: idSchema,
    title: z.string().min(1).max(80),
    ownerId: idSchema,
    accent: boardAccentSchema.default('terracotta'),
    mode: boardModeSchema.optional(),
    hideAdminsFromMembers: z.boolean().optional(),
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
    updatedBy: z.string().min(1).max(128),
    shares: z.array(shareSchema).max(500),
  })
  .strict()

export const boardIndexSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    boards: z.array(boardIndexEntrySchema).max(1000),
  })
  .strict()

export const passwordParamsSchema = z
  .object({
    N: z.number().int().min(1024),
    r: z.number().int().min(1).max(32),
    p: z.number().int().min(1).max(16),
    keylen: z.number().int().min(16).max(128),
  })
  .strict()

export const storedUserSchema = z
  .object({
    id: idSchema,
    username: z.string().regex(USERNAME_PATTERN),
    displayName: z.string().min(1).max(60),
    role: z.enum(['admin', 'user']),
    status: z.enum(['active', 'disabled']),
    mustChangePassword: z.boolean(),
    sessionVersion: z.number().int().min(0),
    passwordHash: z.string().min(1),
    passwordSalt: z.string().min(1),
    passwordParams: passwordParamsSchema,
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
  })
  .strict()

export const usersFileSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    users: z.array(storedUserSchema).max(5000),
  })
  .strict()

export const schemaVersionFileSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    updatedAt: timestampSchema,
  })
  .strict()

export type StoredUser = z.infer<typeof storedUserSchema>
export type BoardFile = z.infer<typeof boardFileSchema>
export type BoardIndexEntry = z.infer<typeof boardIndexEntrySchema>
export type UsersFile = z.infer<typeof usersFileSchema>
export type BoardIndexFile = z.infer<typeof boardIndexSchema>
export type BoardShareInput = z.infer<typeof shareSchema>

// -------------------------------------------------------------------- API input

export const loginBodySchema = z
  .object({
    username: z.string().min(1).max(64),
    password: z.string().min(1).max(200),
  })
  .strict()

export const changePasswordBodySchema = z
  .object({
    currentPassword: z.string().min(1).max(200),
    newPassword: z
      .string()
      .min(MIN_PASSWORD_LENGTH, `New password must be at least ${MIN_PASSWORD_LENGTH} characters.`)
      .max(200),
  })
  .strict()

export const createUserBodySchema = z
  .object({
    username: usernameInputSchema,
    temporaryPassword: z
      .string()
      .min(MIN_PASSWORD_LENGTH, `Temporary password must be at least ${MIN_PASSWORD_LENGTH} characters.`)
      .max(200),
    role: z.enum(['admin', 'user']).default('user'),
    displayName: z.string().trim().min(1).max(60).optional(),
  })
  .strict()

export const updateUserBodySchema = z.union([
  z.object({ status: z.enum(['active', 'disabled']) }).strict(),
  z
    .object({
      temporaryPassword: z
        .string()
        .min(MIN_PASSWORD_LENGTH, `Temporary password must be at least ${MIN_PASSWORD_LENGTH} characters.`)
        .max(200),
    })
    .strict(),
])

export const createBoardBodySchema = z
  .object({
    title: boardTitleSchema,
    accent: boardAccentSchema.optional(),
    mode: boardModeSchema.optional(),
  })
  .strict()

export const updateBoardBodySchema = z
  .object({
    expectedSha: shaSchema,
    title: boardTitleSchema.optional(),
    accent: boardAccentSchema.optional(),
    mode: boardModeSchema.optional(),
    hideAdminsFromMembers: z.boolean().optional(),
    shares: z.array(shareSchema).max(500).optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined ||
      value.accent !== undefined ||
      value.mode !== undefined ||
      value.hideAdminsFromMembers !== undefined ||
      value.shares !== undefined,
    { message: 'Provide a title, accent, mode, hideAdminsFromMembers, or shares to update.' },
  )

export const taskPatchInputSchema = z
  .object({
    title: z
      .string()
      .max(300)
      .transform((value) => value.trim().replace(/\s+/g, ' '))
      .pipe(z.string().min(1, 'Task title is required.').max(200, 'Task title must be 200 characters or fewer.'))
      .optional(),
    description: z.string().max(20_000).optional(),
    priority: prioritySchema.optional(),
    tags: z.array(z.string().max(24)).max(8).optional(),
    dueDate: dateOnlySchema.nullable().optional(),
    assigneeId: idSchema.nullable().optional(),
  })
  .strict()

const columnTitleSchema = z
  .string()
  .max(100)
  .transform((value) => value.trim().replace(/\s+/g, ' '))
  .pipe(z.string().min(1, 'Column name is required.').max(40, 'Column name must be 40 characters or fewer.'))

const taskTitleSchema = z
  .string()
  .max(300)
  .transform((value) => value.trim().replace(/\s+/g, ' '))
  .pipe(z.string().min(1, 'Task title is required.').max(200, 'Task title must be 200 characters or fewer.'))

export const mutationOpSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('column.add'), title: columnTitleSchema }).strict(),
  z.object({ type: z.literal('column.rename'), columnId: idSchema, title: columnTitleSchema }).strict(),
  z.object({ type: z.literal('column.move'), columnId: idSchema, direction: z.union([z.literal(-1), z.literal(1)]) }).strict(),
  z
    .object({
      type: z.literal('column.delete'),
      columnId: idSchema,
      moveTasksTo: idSchema.nullable(),
    })
    .strict(),
  z
    .object({
      type: z.literal('task.create'),
      columnId: idSchema,
      title: taskTitleSchema,
      description: z.string().max(20_000).optional(),
      priority: prioritySchema.optional(),
      tags: z.array(z.string().max(24)).max(8).optional(),
      dueDate: dateOnlySchema.nullable().optional(),
      assigneeId: idSchema.nullable().optional(),
    })
    .strict(),
  z.object({ type: z.literal('task.update'), taskId: idSchema, patch: taskPatchInputSchema }).strict(),
  z.object({ type: z.literal('task.delete'), taskId: idSchema }).strict(),
  z
    .object({
      type: z.literal('task.move'),
      taskId: idSchema,
      columnId: idSchema,
      index: z.number().int().min(0).max(100_000),
    })
    .strict(),
  z.object({ type: z.literal('task.setCompleted'), taskId: idSchema, completed: z.boolean() }).strict(),
  z
    .object({
      type: z.literal('logFocusSession'),
      taskId: idSchema,
      addedSeconds: z.number().int().min(1).max(43_200),
      completedPomodoros: z.number().int().min(0).max(20),
    })
    .strict(),
  z.object({ type: z.literal('toggleTodayFocus'), taskId: idSchema, isTodayFocus: z.boolean() }).strict(),
  z
    .object({
      type: z.literal('scheduleTask'),
      taskId: idSchema,
      scheduledDate: dateOnlySchema,
      scheduledStartMinute: z.number().int().min(0).max(1439),
      scheduledDurationMinutes: z.number().int().min(15).max(180),
    })
    .strict(),
  z.object({ type: z.literal('clearSchedule'), taskId: idSchema }).strict(),
])

function isCalendarDate(value: string): boolean {
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

export const todayQuerySchema = z
  .object({
    day: dateOnlySchema.refine(isCalendarDate, 'Enter a real calendar date (YYYY-MM-DD).').optional(),
    tzOffset: z.number().int().min(-840).max(840).optional(),
  })
  .strict()

export type TodayQuery = z.infer<typeof todayQuerySchema>

export const mutationBodySchema = z
  .object({
    expectedSha: shaSchema,
    op: mutationOpSchema,
  })
  .strict()

export const exportFormatSchema = z.enum(['markdown', 'json'])

export const exportQuerySchema = z.object({
  format: exportFormatSchema.default('markdown'),
})

export type MutationOp = z.infer<typeof mutationOpSchema>
export type MutationBody = z.infer<typeof mutationBodySchema>
export type UpdateBoardBody = z.infer<typeof updateBoardBodySchema>
