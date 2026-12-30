'use client'

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronDown, Play, Star, Trash2, X } from 'lucide-react'
import { resolveAccent } from '@/lib/workspace/accents'
import { checklistProgress, toggleChecklistItem } from '@/lib/workspace/checklist'
import { formatDateTime, formatDueDate, formatDuration } from '@/lib/workspace/dates'
import {
  formatAssigneeOptionLabel,
  getAssignableMembers,
  isTeamMode,
  resolveAssigneeDisplay,
  resolveAuthorDisplay,
} from '@/lib/workspace/members'
import { PRIORITIES, PRIORITY_LABEL, type Priority, type Task, type TaskPatch } from '@/lib/workspace/types'
import { cn } from '@/lib/utils'
import { useFocus } from './focus/focus-provider'
import { MarkdownContent } from './markdown-content'
import { IconButton } from './ui/button'
import { PriorityMark, TagPill, tagTintClass } from './ui/bits'
import { TaskCheckbox } from './ui/checkbox'
import { useScrollLock } from './ui/dialog'
import { Menu } from './ui/floating'
import { Segmented } from './ui/segmented'
import { useWorkspace } from './workspace-provider'

const AUTOSAVE_MS = 600

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false)
  useEffect(() => {
    const media = window.matchMedia(query)
    const update = () => setMatches(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [query])
  return matches
}

interface AutoGrowTextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  value: string
}

function AutoGrowTextarea({ value, className, ...props }: AutoGrowTextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = `${element.scrollHeight + 2}px`
  }, [value])
  return <textarea ref={ref} value={value} className={className} {...props} />
}

interface Draft {
  title: string
  description: string
}

function buildPatch(task: Task, draft: Draft): { patch: TaskPatch; titleError: string | null } {
  const patch: TaskPatch = {}
  let titleError: string | null = null
  const trimmed = draft.title.trim()
  if (!trimmed) titleError = 'A task needs a title.'
  else if (trimmed !== task.title) patch.title = trimmed
  if (draft.description !== task.description) patch.description = draft.description
  return { patch, titleError }
}

function hasChanges(patch: TaskPatch): boolean {
  return patch.title !== undefined || patch.description !== undefined
}

function MetaRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[84px_minmax(0,1fr)] items-center gap-2">
      <dt className="text-ui text-muted">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  )
}

export function TaskPanel() {
  const {
    activeTask,
    board,
    permissions,
    session,
    users,
    updateTask,
    moveTask,
    setTaskCompleted,
    toggleTodayFocus,
    deleteTask,
    closeTask,
  } = useWorkspace()
  const canEdit = permissions.canEditTasks
  const focus = useFocus()
  const isMobile = useMediaQuery('(max-width: 767px)')
  const panelRef = useRef<HTMLDivElement>(null)

  const task = activeTask
  const boardId = board?.id ?? null

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [tab, setTab] = useState<'write' | 'preview'>('write')
  const [titleError, setTitleError] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<'saved' | 'saving'>('saved')
  const [tagDraft, setTagDraft] = useState('')
  const [tagError, setTagError] = useState<string | null>(null)

  const draftRef = useRef<Draft>({ title: '', description: '' })
  /** Most recent task object (kept after close so unmount can still flush). */
  const latestTaskRef = useRef<Task | null>(null)
  /** Task whose drafts are currently in draftRef; used when switching tasks. */
  const loadedTaskRef = useRef<Task | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const seqRef = useRef(0)
  const discardRef = useRef(false)
  const updateTaskRef = useRef(updateTask)
  const handleCloseRef = useRef<() => void>(() => undefined)
  const markLoadedSavedRef = useRef<(patch: TaskPatch) => void>(() => undefined)

  updateTaskRef.current = updateTask

  if (task) latestTaskRef.current = task

  const open = task !== null
  useScrollLock(isMobile && open)

  /** After a save is issued, treat the loaded drafts as clean so unmount never re-sends them. */
  function markLoadedSaved(patch: TaskPatch) {
    const current = loadedTaskRef.current
    if (!current) return
    loadedTaskRef.current = {
      ...current,
      ...(patch.title !== undefined ? { title: patch.title } : null),
      ...(patch.description !== undefined ? { description: patch.description } : null),
    }
  }

  markLoadedSavedRef.current = markLoadedSaved

  const flush = useCallback(async (seq?: number) => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const current = latestTaskRef.current
    if (!current || discardRef.current) return
    const { patch, titleError: error } = buildPatch(current, draftRef.current)
    const mySeq = seq ?? ++seqRef.current
    if (error) setTitleError(error)
    else setTitleError(null)
    if (!hasChanges(patch)) {
      if (mySeq === seqRef.current) setSaveState('saved')
      return
    }
    markLoadedSavedRef.current(patch)
    await updateTaskRef.current(current.boardId, current.id, patch)
    if (mySeq === seqRef.current) setSaveState('saved')
  }, [])

  function scheduleSave() {
    seqRef.current += 1
    setSaveState('saving')
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      void flush()
    }, AUTOSAVE_MS)
  }

  // Load a task's drafts when a different task opens, flushing any pending edits first.
  const taskId = task?.id ?? null
  useEffect(() => {
    if (!task) return
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const previous = loadedTaskRef.current
    if (previous && previous.id !== task.id && !discardRef.current) {
      const { patch } = buildPatch(previous, draftRef.current)
      if (hasChanges(patch)) void updateTaskRef.current(previous.boardId, previous.id, patch)
    }
    loadedTaskRef.current = task
    seqRef.current += 1
    discardRef.current = false
    setTitle(task.title)
    setDescription(task.description)
    draftRef.current = { title: task.title, description: task.description }
    setTab(checklistProgress(task.description).total > 0 ? 'preview' : 'write')
    setTitleError(null)
    setTagDraft('')
    setTagError(null)
    setSaveState('saved')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId])

  // Flush pending edits as soon as the panel closes or the board changes underneath it,
  // and again on unmount. Every task carries its own boardId, so flushing still works
  // after navigation has cleared the active board.
  function flushLoadedDraft() {
    const current = loadedTaskRef.current
    if (!current || discardRef.current) return
    const { patch } = buildPatch(current, draftRef.current)
    if (hasChanges(patch)) {
      markLoadedSaved(patch)
      void updateTaskRef.current(current.boardId, current.id, patch)
    }
  }

  useEffect(() => {
    if (task) return
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    flushLoadedDraft()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task])

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current)
      flushLoadedDraft()
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  // Move focus into the panel when a task opens.
  useEffect(() => {
    if (!taskId) return
    const frame = requestAnimationFrame(() => panelRef.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(frame)
  }, [taskId])

  function handleClose() {
    void flush()
    closeTask()
  }
  handleCloseRef.current = handleClose

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (document.querySelector('[data-floating-menu]') || document.querySelector('[data-floating-popover]')) return
      event.stopPropagation()
      handleCloseRef.current()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

  function handleTitleChange(value: string) {
    setTitle(value)
    draftRef.current = { ...draftRef.current, title: value }
    setTitleError(value.trim() ? null : 'A task needs a title.')
    scheduleSave()
  }

  function handleDescriptionChange(value: string) {
    setDescription(value)
    draftRef.current = { ...draftRef.current, description: value }
    scheduleSave()
  }

  function addTag(raw: string) {
    if (!task || !boardId) return
    const value = raw.trim().replace(/^#+/, '').toLowerCase().slice(0, 24)
    if (!value) {
      setTagDraft('')
      return
    }
    if (task.tags.includes(value)) {
      setTagError('That tag is already on this task.')
      return
    }
    if (task.tags.length >= 8) {
      setTagError('Up to 8 tags per task.')
      return
    }
    setTagError(null)
    setTagDraft('')
    void updateTask(boardId, task.id, { tags: [...task.tags, value] })
  }

  function handleDelete() {
    if (!task || !boardId) return
    discardRef.current = true
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    deleteTask(boardId, task.id)
    closeTask()
  }

  function handleToggleChecklist(index: number) {
    if (!task || !boardId || !canEdit) return
    const next = toggleChecklistItem(description, index)
    if (next === description) return
    setDescription(next)
    draftRef.current = { ...draftRef.current, description: next }
    markLoadedSaved({ description: next })
    void updateTask(boardId, task.id, { description: next })
  }

  function handleStartFocus() {
    if (!task || !board) return
    if (canEdit) {
      focus.startWithTask({
        boardId: board.id,
        taskId: task.id,
        title: task.title,
        boardTitle: board.title,
        accent: resolveAccent(board.accent),
        editable: true,
      })
    } else if (focus.state.status !== 'running') {
      focus.start()
    }
    closeTask()
    focus.openStage()
  }

  const createdBy = task ? resolveAuthorDisplay(task.createdBy, board, users) : null
  const updatedBy = task ? resolveAuthorDisplay(task.updatedBy, board, users) : null
  const column = board && task ? board.columns.find((candidate) => candidate.id === task.columnId) : undefined
  const team = isTeamMode(board)
  const assignableMembers = team && board ? getAssignableMembers(board, users) : []
  const currentAssignee = team && board && task ? resolveAssigneeDisplay(task, board, users) : null
  const historicalAssignee =
    currentAssignee && !assignableMembers.some((member) => member.id === currentAssignee.id)
      ? currentAssignee
      : null

  return (
    <AnimatePresence>
      {task && board && boardId ? (
        <>
          <motion.div
            key="panel-scrim"
            className="fixed inset-0 z-[73] bg-drawer-scrim"
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14 } }}
            transition={{ duration: 0.2 }}
            onClick={handleClose}
          />
          <motion.aside
            key="task-panel"
            ref={panelRef}
            role="dialog"
            aria-modal={isMobile ? true : undefined}
            aria-label="Task details"
            tabIndex={-1}
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%', transition: { duration: 0.18, ease: [0.4, 0, 1, 1] } }}
            transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
            className="fixed inset-y-0 right-0 z-[74] flex w-full max-w-[440px] flex-col overflow-x-hidden border-l border-line bg-surface shadow-modal outline-none"
          >
            <header className="flex h-[52px] min-w-0 shrink-0 items-center justify-between gap-2 border-b border-line pl-5 pr-2.5">
              <span className="inline-flex min-w-0 items-center gap-1.5 text-ui font-medium text-muted">
                <span className="truncate">{column?.title ?? 'Task'}</span>
              </span>
              <div className="flex shrink-0 items-center gap-1">
                <span className="mr-1 font-mono text-[11px] tabular-nums text-dim" aria-live="polite">
                  {canEdit ? (saveState === 'saving' ? 'SAVING' : 'SAVED') : 'READ-ONLY'}
                </span>
                {!task.completed ? (
                  <button
                    type="button"
                    onClick={handleStartFocus}
                    className="lab-press inline-flex h-7 items-center gap-1 rounded-[7px] border border-line bg-recessed px-2 font-mono text-[11px] font-medium text-ink transition-colors hover:border-accent/60"
                    title={canEdit ? 'Start focus session on this task' : 'Start local focus timer'}
                  >
                    <Play className="size-3 text-accent" fill="currentColor" aria-hidden="true" />
                    Focus
                  </button>
                ) : null}
                {canEdit ? (
                  <IconButton label="Delete task" tone="danger" onClick={handleDelete}>
                    <Trash2 className="size-4" aria-hidden="true" />
                  </IconButton>
                ) : null}
                <IconButton label="Close task details" onClick={handleClose}>
                  <X className="size-4" aria-hidden="true" />
                </IconButton>
              </div>
            </header>

            <div className="scroll-thin flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 pb-6 pt-5">
              {canEdit ? (
                <div className="flex flex-col gap-1.5">
                  <AutoGrowTextarea
                    value={title}
                    onChange={(event) => handleTitleChange(event.target.value)}
                    onBlur={() => {
                      if (timerRef.current) void flush()
                    }}
                    rows={1}
                    placeholder="Task title"
                    aria-label="Task title"
                    aria-invalid={titleError ? true : undefined}
                    maxLength={200}
                    className="w-full resize-none overflow-hidden border-b border-transparent bg-transparent p-0 text-title font-semibold leading-6 text-ink transition-colors placeholder:text-muted focus:border-line-strong focus:outline-none focus-visible:border-accent"
                  />
                  {titleError ? (
                    <p role="alert" className="text-meta text-danger">
                      {titleError}
                    </p>
                  ) : null}
                </div>
              ) : (
                <h2 className="text-title font-semibold leading-6 text-ink text-balance">{task.title}</h2>
              )}

              <section className="flex min-w-0 flex-col gap-2" aria-label="Description">
                <div className="flex min-w-0 items-center justify-between gap-3">
                  <span className="min-w-0 truncate text-ui font-medium text-muted">Description</span>
                  {canEdit ? (
                    <Segmented
                      size="sm"
                      ariaLabel="Description editor mode"
                      value={tab}
                      onChange={setTab}
                      options={[
                        { value: 'write', label: 'Write' },
                        { value: 'preview', label: 'Preview' },
                      ]}
                    />
                  ) : null}
                </div>
                {canEdit && tab === 'write' ? (
                  <AutoGrowTextarea
                    value={description}
                    onChange={(event) => handleDescriptionChange(event.target.value)}
                    onBlur={() => {
                      if (timerRef.current) void flush()
                    }}
                    rows={3}
                    placeholder="Add a description… Markdown is supported."
                    aria-label="Task description"
                    className="field min-h-[96px] text-body leading-relaxed"
                  />
                ) : description.trim() ? (
                  <div className="md rounded-[8px] border border-line bg-recessed/50 p-3">
                    <MarkdownContent onToggleChecklistItem={canEdit ? handleToggleChecklist : undefined}>
                      {description}
                    </MarkdownContent>
                  </div>
                ) : (
                  <p className="text-ui text-muted">{canEdit ? 'Nothing to preview yet.' : 'No description.'}</p>
                )}
              </section>

              <dl className="flex flex-col gap-2.5 border-t border-line pt-5">
                <MetaRow label="Status">
                  {canEdit ? (
                    <Menu
                      align="start"
                      label="Status"
                      minWidth={176}
                      renderTrigger={(props) => (
                        <button
                          {...props}
                          aria-label={`Status: ${column?.title ?? 'Unknown'}. Change status`}
                          className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-card border border-line bg-surface px-2.5 text-ui font-medium text-ink transition-colors duration-[120ms] hover:border-line-strong"
                        >
                          <span className="truncate">{column?.title ?? 'Unknown'}</span>
                          <ChevronDown className="size-3.5 shrink-0 text-muted" aria-hidden="true" />
                        </button>
                      )}
                      entries={board.columns.map((candidate) => ({
                        id: candidate.id,
                        label: candidate.title,
                        checked: candidate.id === task.columnId,
                        onSelect: () => {
                          if (candidate.id === task.columnId) return
                          void moveTask(board.id, task.id, { columnId: candidate.id, index: 0 })
                        },
                      }))}
                    />
                  ) : (
                    <span className="text-ui text-ink">{column?.title ?? 'Unknown'}</span>
                  )}
                </MetaRow>

                <MetaRow label="Priority">
                  {canEdit ? (
                    <Menu
                      align="start"
                      label="Priority"
                      minWidth={150}
                      renderTrigger={(props) => (
                        <button
                          {...props}
                          aria-label={`Priority: ${PRIORITY_LABEL[task.priority]}. Change priority`}
                          className="inline-flex h-7 items-center gap-1.5 rounded-card border border-line bg-surface px-2.5 text-ui font-medium text-ink transition-colors duration-[120ms] hover:border-line-strong"
                        >
                          <PriorityMark priority={task.priority} />
                          <ChevronDown className="size-3.5 text-muted" aria-hidden="true" />
                        </button>
                      )}
                      entries={PRIORITIES.map((priority) => ({
                        id: priority,
                        label: PRIORITY_LABEL[priority],
                        checked: priority === task.priority,
                        onSelect: () => {
                          if (priority !== task.priority) void updateTask(board.id, task.id, { priority: priority as Priority })
                        },
                      }))}
                    />
                  ) : (
                    <PriorityMark priority={task.priority} />
                  )}
                </MetaRow>

                {team ? (
                  <MetaRow label="Assignee">
                    {canEdit ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <div className="relative min-w-0">
                          <select
                            aria-label="Assignee"
                            value={task.assigneeId ?? ''}
                            onChange={(event) => {
                              const nextId = event.target.value || null
                              void updateTask(board.id, task.id, { assigneeId: nextId })
                            }}
                            className="field h-7 min-w-[152px] appearance-none py-0 pl-2 pr-7 text-ui"
                          >
                            <option value="">Unassigned</option>
                            {historicalAssignee ? (
                              <option value={historicalAssignee.id} disabled>
                                {formatAssigneeOptionLabel(historicalAssignee)}
                              </option>
                            ) : null}
                            {assignableMembers.map((member) => (
                              <option key={member.id} value={member.id}>
                                {member.displayName}
                              </option>
                            ))}
                          </select>
                          <ChevronDown
                            className="pointer-events-none absolute right-2 top-1/2 size-3.5 -translate-y-1/2 text-muted"
                            aria-hidden="true"
                          />
                        </div>
                        {session &&
                        task.assigneeId !== session.id &&
                        assignableMembers.some((member) => member.id === session.id) ? (
                          <button
                            type="button"
                            onClick={() => void updateTask(board.id, task.id, { assigneeId: session.id })}
                            className="inline-flex h-7 shrink-0 items-center rounded-card border border-line bg-surface px-2 font-mono text-[11px] font-medium text-muted transition-colors hover:border-accent/60 hover:text-ink"
                          >
                            Assign to me
                          </button>
                        ) : null}
                      </div>
                    ) : (
                      <span className="text-ui text-ink">
                        {currentAssignee ? formatAssigneeOptionLabel(currentAssignee) : 'Unassigned'}
                      </span>
                    )}
                  </MetaRow>
                ) : null}

                <MetaRow label="Due date">
                  {canEdit ? (
                    <div className="flex items-center gap-1">
                      <input
                        type="date"
                        aria-label="Due date"
                        value={task.dueDate ?? ''}
                        onChange={(event) => void updateTask(board.id, task.id, { dueDate: event.target.value || null })}
                        className="field h-7 w-[150px] px-2 font-mono text-meta tabular-nums"
                      />
                      {task.dueDate ? (
                        <IconButton
                          size="sm"
                          label="Clear due date"
                          onClick={() => void updateTask(board.id, task.id, { dueDate: null })}
                        >
                          <X className="size-3.5" aria-hidden="true" />
                        </IconButton>
                      ) : null}
                    </div>
                  ) : task.dueDate ? (
                    <span
                      className={cn(
                        'font-mono text-meta tabular-nums',
                        formatDueDate(task.dueDate).overdue && !task.completed ? 'text-danger' : 'text-muted',
                      )}
                    >
                      {formatDueDate(task.dueDate).full}
                    </span>
                  ) : (
                    <span className="text-ui text-muted">No due date</span>
                  )}
                </MetaRow>

                <MetaRow label="Today">
                  {canEdit ? (
                    <button
                      type="button"
                      onClick={() => void toggleTodayFocus(board.id, task.id, !task.isTodayFocus)}
                      aria-pressed={task.isTodayFocus === true}
                      className={cn(
                        'inline-flex h-7 max-w-full items-center gap-1.5 rounded-card border px-2.5 text-ui font-medium transition-colors duration-[120ms]',
                        task.isTodayFocus
                          ? 'border-accent bg-accent-soft text-ink'
                          : 'border-line bg-surface text-muted hover:border-line-strong hover:text-ink',
                      )}
                    >
                      <Star
                        className="size-3.5 shrink-0"
                        fill={task.isTodayFocus ? 'currentColor' : 'none'}
                        aria-hidden="true"
                      />
                      <span className="truncate">{task.isTodayFocus ? 'In today’s focus' : 'Star for today'}</span>
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-ui text-ink">
                      <Star
                        className="size-3.5 shrink-0 text-muted"
                        fill={task.isTodayFocus ? 'currentColor' : 'none'}
                        aria-hidden="true"
                      />
                      {task.isTodayFocus ? 'In today’s focus' : 'Not starred'}
                    </span>
                  )}
                </MetaRow>

                <MetaRow label="Focus">
                  <span className="font-mono text-meta tabular-nums text-muted">
                    {(task.pomodoroCount ?? 0) > 0 || (task.timeSpentSeconds ?? 0) > 0
                      ? [
                          task.timeSpentSeconds ? formatDuration(task.timeSpentSeconds) : null,
                          (task.pomodoroCount ?? 0) > 0
                            ? `${task.pomodoroCount} ${task.pomodoroCount === 1 ? 'pomodoro' : 'pomodoros'}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')
                      : 'No focus logged yet'}
                  </span>
                </MetaRow>

                <MetaRow label="Tags">
                  {canEdit ? (
                    <div className="flex flex-col gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {task.tags.map((tag) => (
                          <span
                            key={tag}
                            className={cn(
                              'inline-flex h-6 items-center gap-1 rounded-[5px] border pl-2 pr-1 text-meta',
                              tagTintClass(tag),
                            )}
                          >
                            <span>#{tag}</span>
                            <button
                              type="button"
                              aria-label={`Remove tag ${tag}`}
                              onClick={() =>
                                void updateTask(board.id, task.id, { tags: task.tags.filter((item) => item !== tag) })
                              }
                              className="inline-flex size-4 items-center justify-center rounded-full transition-colors duration-[120ms] hover:bg-surface hover:text-ink"
                            >
                              <X className="size-3" aria-hidden="true" />
                            </button>
                          </span>
                        ))}
                        <input
                          value={tagDraft}
                          onChange={(event) => {
                            setTagDraft(event.target.value)
                            setTagError(null)
                          }}
                          onKeyDown={(event) => {
                            if (event.nativeEvent.isComposing || event.keyCode === 229) return
                            if (event.key === 'Enter' || event.key === ',') {
                              event.preventDefault()
                              addTag(tagDraft)
                            } else if (event.key === 'Escape') {
                              event.stopPropagation()
                              setTagDraft('')
                            }
                          }}
                          onBlur={() => {
                            if (tagDraft.trim()) addTag(tagDraft)
                          }}
                          placeholder="Add tag…"
                          aria-label="Add tag"
                          maxLength={24}
                          autoComplete="off"
                          className="h-6 w-[92px] rounded-[5px] border border-dashed border-line bg-transparent px-2 text-meta text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                        />
                      </div>
                      {tagError ? (
                        <p role="alert" className="text-meta text-danger">
                          {tagError}
                        </p>
                      ) : null}
                    </div>
                  ) : task.tags.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {task.tags.map((tag) => (
                        <TagPill key={tag} tag={tag} />
                      ))}
                    </div>
                  ) : (
                    <span className="text-ui text-muted">No tags</span>
                  )}
                </MetaRow>

                <MetaRow label="Completed">
                  <div className="flex items-center gap-2">
                    <TaskCheckbox
                      checked={task.completed}
                      onToggle={() => {
                        if (canEdit) void setTaskCompleted(board.id, task.id, !task.completed)
                      }}
                      label={task.completed ? 'Mark task as not completed' : 'Mark task as completed'}
                      disabled={!canEdit}
                    />
                    {canEdit ? (
                      <button
                        type="button"
                        onClick={() => void setTaskCompleted(board.id, task.id, !task.completed)}
                        className="text-ui text-ink"
                      >
                        {task.completed ? 'Completed' : 'Not completed'}
                      </button>
                    ) : (
                      <span className="text-ui text-ink">{task.completed ? 'Completed' : 'Not completed'}</span>
                    )}
                  </div>
                </MetaRow>
              </dl>
            </div>

            <footer className="shrink-0 border-t border-line px-5 py-3">
              <div className="flex flex-col gap-0.5 font-mono text-meta tabular-nums text-muted">
                <p>
                  {createdBy ? (
                    <>
                      Created by {createdBy.displayName} <span aria-hidden="true">·</span>{' '}
                    </>
                  ) : (
                    'Created '
                  )}
                  {formatDateTime(task.createdAt)}
                </p>
                <p>
                  {updatedBy ? (
                    <>
                      Updated by {updatedBy.displayName} <span aria-hidden="true">·</span>{' '}
                    </>
                  ) : (
                    'Updated '
                  )}
                  {formatDateTime(task.updatedAt)}
                </p>
              </div>
            </footer>
          </motion.aside>
        </>
      ) : null}
    </AnimatePresence>
  )
}
