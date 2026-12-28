/** The Day Runway spans 08:00–20:00 with quarter-hour snapping. */
export const RUNWAY_START_MINUTE = 8 * 60
export const RUNWAY_END_MINUTE = 20 * 60
export const RUNWAY_STEP_MINUTES = 15
export const MIN_BLOCK_MINUTES = 15
export const MAX_BLOCK_MINUTES = 180
export const DEFAULT_BLOCK_MINUTES = 30
export const RUNWAY_PIXELS_PER_MINUTE = 1.15

export interface RunwayBlock {
  scheduledStartMinute: number
  scheduledDurationMinutes: number
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : `${value}`
}

/** Minutes from midnight → `HH:MM` (24-hour clock, clamps to a valid day). */
export function formatMinuteOfDay(minute: number): string {
  const total = Math.max(0, Math.min(1439, Math.round(minute)))
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`
}

export function snapMinute(value: number, mode: 'round' | 'floor' = 'round'): number {
  const step = RUNWAY_STEP_MINUTES
  return mode === 'floor' ? Math.floor(value / step) * step : Math.round(value / step) * step
}

/** Keeps a block's start inside the runway window. */
export function clampBlockStart(start: number, duration: number): number {
  const latest = Math.max(RUNWAY_START_MINUTE, RUNWAY_END_MINUTE - duration)
  return Math.max(RUNWAY_START_MINUTE, Math.min(latest, start))
}

/** Keeps a block between 15 and 180 minutes and inside the runway window. */
export function clampBlockDuration(duration: number, start: number): number {
  const latest = Math.min(MAX_BLOCK_MINUTES, RUNWAY_END_MINUTE - start)
  return Math.max(MIN_BLOCK_MINUTES, Math.min(Math.max(MIN_BLOCK_MINUTES, latest), duration))
}

function blockFits(blocks: RunwayBlock[], start: number, duration: number): boolean {
  if (start < RUNWAY_START_MINUTE || start + duration > RUNWAY_END_MINUTE) return false
  return blocks.every(
    (block) => start + duration <= block.scheduledStartMinute || start >= block.scheduledStartMinute + block.scheduledDurationMinutes,
  )
}

/**
 * First quarter-hour slot that fits a block, preferring at or after
 * `preferredStart` and wrapping back to the morning when the afternoon is full.
 */
export function findNextFreeSlot(
  blocks: RunwayBlock[],
  preferredStart: number,
  duration: number = DEFAULT_BLOCK_MINUTES,
): number {
  const start = clampBlockStart(snapMinute(Math.max(RUNWAY_START_MINUTE, preferredStart)), duration)
  for (let candidate = start; candidate + duration <= RUNWAY_END_MINUTE; candidate += RUNWAY_STEP_MINUTES) {
    if (blockFits(blocks, candidate, duration)) return candidate
  }
  for (let candidate = RUNWAY_START_MINUTE; candidate + duration <= start; candidate += RUNWAY_STEP_MINUTES) {
    if (blockFits(blocks, candidate, duration)) return candidate
  }
  return start
}

export interface PositionedRunwayBlock<T extends RunwayBlock> {
  item: T
  lane: number
  laneCount: number
}

/** Assigns side-by-side lanes when timeblocks overlap on the Day Runway. */
export function layoutOverlappingBlocks<T extends RunwayBlock>(blocks: T[]): PositionedRunwayBlock<T>[] {
  const sorted = [...blocks].sort(
    (a, b) =>
      a.scheduledStartMinute - b.scheduledStartMinute || b.scheduledDurationMinutes - a.scheduledDurationMinutes,
  )
  const results: PositionedRunwayBlock<T>[] = []
  let cluster: T[] = []
  let clusterEnd = -1

  const flushCluster = () => {
    if (cluster.length === 0) return
    const laneEnds: number[] = []
    const assigned: Array<{ item: T; lane: number }> = []
    for (const item of cluster) {
      let laneIdx = laneEnds.findIndex((end) => end <= item.scheduledStartMinute)
      const end = item.scheduledStartMinute + item.scheduledDurationMinutes
      if (laneIdx === -1) {
        laneIdx = laneEnds.length
        laneEnds.push(end)
      } else {
        laneEnds[laneIdx] = end
      }
      assigned.push({ item, lane: laneIdx })
    }
    const laneCount = Math.max(1, laneEnds.length)
    for (const entry of assigned) {
      results.push({ item: entry.item, lane: entry.lane, laneCount })
    }
    cluster = []
    clusterEnd = -1
  }

  for (const item of sorted) {
    const end = item.scheduledStartMinute + item.scheduledDurationMinutes
    if (cluster.length === 0 || item.scheduledStartMinute < clusterEnd) {
      cluster.push(item)
      clusterEnd = Math.max(clusterEnd, end)
    } else {
      flushCluster()
      cluster.push(item)
      clusterEnd = end
    }
  }
  flushCluster()
  return results
}
