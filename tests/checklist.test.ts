import { describe, expect, it } from 'vitest'
import { checklistProgress, parseChecklist, toggleChecklistItem } from '@/lib/workspace/checklist'
import {
  RUNWAY_END_MINUTE,
  RUNWAY_START_MINUTE,
  clampBlockDuration,
  clampBlockStart,
  findNextFreeSlot,
  formatMinuteOfDay,
  snapMinute,
} from '@/lib/workspace/schedule'

const DOC = [
  '# Packing list',
  '',
  'Some intro text with a plain list:',
  '- not a checkbox',
  '',
  '- [ ] Passport',
  '- [x] Tickets',
  '  - [X] Nested charger',
  '* [ ] Snacks',
  '1. [ ] Numbered item',
  '> - [ ] Quoted (not a task list item)',
].join('\n')

describe('Markdown checklist parsing', () => {
  it('finds every GFM task-list item in order with line numbers and checked state', () => {
    const items = parseChecklist(DOC)
    expect(items.map((item) => item.text)).toEqual([
      'Passport',
      'Tickets',
      'Nested charger',
      'Snacks',
      'Numbered item',
    ])
    expect(items.map((item) => item.checked)).toEqual([false, true, true, false, false])
    expect(items.map((item) => item.line)).toEqual([6, 7, 8, 9, 10])
    expect(items.map((item) => item.index)).toEqual([0, 1, 2, 3, 4])
  })

  it('ignores plain bullets, numbers without brackets and quoted checkbox lines', () => {
    const items = parseChecklist('- plain\n1. plain\n> - [ ] quoted\n- [] missing space\n[ ] bare')
    expect(items).toHaveLength(0)
    expect(parseChecklist('')).toEqual([])
  })

  it('counts done and total for the progress badge', () => {
    expect(checklistProgress(DOC)).toEqual({ done: 2, total: 5 })
    expect(checklistProgress('no list here')).toEqual({ done: 0, total: 0 })
  })

  it('toggles the requested item and leaves every other character untouched', () => {
    const toggled = toggleChecklistItem(DOC, 0)
    expect(parseChecklist(toggled).map((item) => item.checked)).toEqual([true, true, true, false, false])
    expect(toggled.split('\n')[5]).toBe('- [x] Passport')

    const off = toggleChecklistItem(toggled, 1)
    expect(off.split('\n')[6]).toBe('- [ ] Tickets')
    expect(parseChecklist(off).map((item) => item.checked)).toEqual([true, false, true, false, false])

    const numbered = toggleChecklistItem(DOC, 4)
    expect(numbered.split('\n')[9]).toBe('1. [x] Numbered item')

    const nested = toggleChecklistItem(DOC, 2)
    expect(nested.split('\n')[7]).toBe('  - [ ] Nested charger')

    // Only the chosen mark changes.
    const strip = (value: string) => value.replace(/\[[ xX]\]/g, '[?]')
    expect(strip(toggled)).toBe(strip(DOC))

    expect(toggleChecklistItem(DOC, 99)).toBe(DOC)
    expect(toggleChecklistItem('plain text', 0)).toBe('plain text')
  })
})

describe('Day Runway scheduling helpers', () => {
  it('formats and snaps minutes of the day', () => {
    expect(formatMinuteOfDay(RUNWAY_START_MINUTE)).toBe('08:00')
    expect(formatMinuteOfDay(RUNWAY_END_MINUTE)).toBe('20:00')
    expect(formatMinuteOfDay(9 * 60 + 5)).toBe('09:05')
    expect(snapMinute(547)).toBe(540)
    expect(snapMinute(548)).toBe(555)
  })

  it('clamps blocks inside 08:00–20:00 and 15–180 minutes', () => {
    expect(clampBlockStart(0, 30)).toBe(RUNWAY_START_MINUTE)
    expect(clampBlockStart(RUNWAY_END_MINUTE, 30)).toBe(RUNWAY_END_MINUTE - 30)
    expect(clampBlockDuration(5, RUNWAY_START_MINUTE)).toBe(15)
    expect(clampBlockDuration(400, RUNWAY_START_MINUTE)).toBe(180)
    expect(clampBlockDuration(180, RUNWAY_END_MINUTE - 60)).toBe(60)
  })

  it('finds the next free quarter-hour slot, wrapping to the morning when needed', () => {
    const blocks = [
      { scheduledStartMinute: 540, scheduledDurationMinutes: 60 },
      { scheduledStartMinute: 600, scheduledDurationMinutes: 30 },
    ]
    expect(findNextFreeSlot(blocks, 9 * 60, 30)).toBe(630)
    expect(findNextFreeSlot(blocks, 500, 30)).toBe(495)
    expect(findNextFreeSlot(blocks, 8 * 60, 30)).toBe(480)

    // With 19:00–19:30 booked, the only remaining 30-minute slot starts at 19:30.
    const mostlyFull = Array.from({ length: 23 }, (_, index) => ({
      scheduledStartMinute: RUNWAY_START_MINUTE + index * 30,
      scheduledDurationMinutes: 30,
    }))
    expect(findNextFreeSlot(mostlyFull, 19 * 60, 30)).toBe(RUNWAY_END_MINUTE - 30)
  })
})
