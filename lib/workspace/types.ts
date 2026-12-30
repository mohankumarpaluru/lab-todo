export type UserRole = 'admin' | 'user'
export type UserStatus = 'active' | 'disabled'
export type ShareRole = 'editor' | 'viewer'
/** The signed-in member's effective role on one board, resolved by the server. */
export type BoardAccess = 'owner' | 'editor' | 'viewer'
export type Priority = 'low' | 'medium' | 'high'
export type BoardViewMode = 'kanban' | 'list'
export type BoardAccent = 'terracotta' | 'cobalt' | 'sage' | 'ochre' | 'plum' | 'slate'
export type BoardMode = 'individual' | 'team'
export type BoardMemberLabel = 'Former member' | 'Viewer' | 'Disabled'

export interface BoardMember {
  id: string
  username: string
  displayName: string
  role: BoardAccess | 'former'
  status: UserStatus
  assignable: boolean
  label?: BoardMemberLabel
  /** Set on admin projections when hideAdminsFromMembers hides this member from non-admins. */
  hidden?: boolean
}

export interface User {
  id: string
  username: string
  displayName: string
  role: UserRole
  status: UserStatus
  mustChangePassword: boolean
  createdAt: string
}

export interface BoardSizeWarning {
  sizeBytes: number
  thresholdBytes: number
}

export interface BoardShare {
  userId: string
  role: ShareRole
}

export interface Column {
  id: string
  title: string
  isDone: boolean
}

export interface Board {
  id: string
  title: string
  ownerId: string
  createdAt: string
  updatedAt: string
  updatedBy: string
  shares: BoardShare[]
  accent?: BoardAccent
  /** Omitted on legacy boards; defaults to 'individual'. */
  mode?: BoardMode
  /** When true, hides board owner and admin members from non-admins and makes admins non-assignable. Omitted for non-admins. */
  hideAdminsFromMembers?: boolean
  /** Server-computed: true when task assignment picker should appear for the current viewer. */
  canAssignTasks?: boolean
  /** Server-computed default assignee for new tasks (sole non-admin editor when admins are hidden on Team boards). */
  defaultAssigneeId?: string | null
  /** Effective access for the signed-in member. Set by the API, never stored. */
  access?: BoardAccess
}

export interface Task {
  id: string
  boardId: string
  columnId: string
  title: string
  description: string
  priority: Priority
  tags: string[]
  /** Local calendar date, YYYY-MM-DD, or null when no due date is set. */
  dueDate: string | null
  completed: boolean
  /** Where the task returns to when it is un-ticked. */
  previousColumnId: string | null
  order: number
  /** Assigned board member ID (optional/null for unassigned or legacy tasks). */
  assigneeId?: string | null
  /** Total focus seconds logged against this task. Absent means 0. */
  timeSpentSeconds?: number
  /** Completed Pomodoro intervals logged against this task. Absent means 0. */
  pomodoroCount?: number
  /** Starred for today's runway. Absent means false. */
  isTodayFocus?: boolean
  /** Local calendar day the task is timeblocked on, YYYY-MM-DD. */
  scheduledDate?: string
  /** Minutes from local midnight when the block starts (0–1439). */
  scheduledStartMinute?: number
  /** Block length in minutes (15–180). */
  scheduledDurationMinutes?: number
  /** ISO timestamp set when completed, cleared when uncompleted. */
  completedAt?: string
  createdBy: string
  updatedBy: string
  createdAt: string
  updatedAt: string
}

export interface BoardWithTasks extends Board {
  columns: Column[]
  tasks: Task[]
  /** Present when the repository reported the stored file is nearing GitHub's 1 MB limit. */
  sizeWarning?: BoardSizeWarning | null
  /** Board-scoped roster projection returned by the API (never stored on disk). */
  members?: BoardMember[]
  /** Minimal display info for former/disabled/viewer assignees referenced by completed tasks. */
  knownAssignees?: BoardMember[]
  /** Minimal display info for non-hidden task/board authors not present in `members`. */
  knownAuthors?: BoardMember[]
}

export interface BoardSummary extends Board {
  columns: Column[]
  openCount: number
  doneCount: number
  totalCount: number
  focusSeconds: number
  pomodoroCount: number
  /** Viewer-projected roster so CreateTaskDialog/QuickCapture work without /api/users. */
  members?: BoardMember[]
  /** Admin-only count of all tasks (open + completed) currently assigned to admins. */
  adminAssignedTaskCount?: number
}

/** A board the member can open, as needed by the cross-board Today view. */
export interface TodayBoard {
  id: string
  name: string
  accent: BoardAccent
  mode?: BoardMode
  role: BoardAccess
  sha: string
  editable: boolean
}

/** A task lifted out of its board with the board context needed to render it. */
export interface TodayTask extends Task {
  boardTitle: string
  boardAccent: BoardAccent
  boardRole: BoardAccess
  columnTitle: string
  editable: boolean
}

export interface TodayFocusEntry {
  boardId: string
  boardTitle: string
  boardAccent: BoardAccent
  taskId: string
  title: string
  seconds: number
  pomodoros: number
  completed: boolean
}

export interface TodayPayload {
  /** YYYY-MM-DD the payload was computed for. */
  day: string
  boards: TodayBoard[]
  /** Open tasks that are overdue, due today, or starred for today. */
  tasks: TodayTask[]
  /** Open tasks offered for quick-attaching in Focus Mode (filtered by board mode / assignee). */
  attachable: TodayTask[]
  /** Open tasks across all accessible boards for Cmd+K global search. */
  searchable?: TodayTask[]
  completedToday: TodayTask[]
  focus: {
    seconds: number
    pomodoros: number
    entries: TodayFocusEntry[]
  }
}

export interface TaskPatch {
  title?: string
  description?: string
  priority?: Priority
  tags?: string[]
  dueDate?: string | null
  assigneeId?: string | null
}

/** A timeblock for one local day: start is minutes from midnight, duration is 15–180 minutes. */
export interface TaskSchedule {
  scheduledDate: string
  scheduledStartMinute: number
  scheduledDurationMinutes: number
}

export interface CreateTaskInput {
  boardId: string
  columnId: string
  title: string
  description?: string
  priority?: Priority
  tags?: string[]
  dueDate?: string | null
  assigneeId?: string | null
}

export interface CreateUserInput {
  username: string
  temporaryPassword: string
  role: UserRole
  displayName?: string
}

export const PRIORITY_LABEL: Record<Priority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
}

export const PRIORITIES: Priority[] = ['low', 'medium', 'high']
