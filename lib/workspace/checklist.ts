/** GFM task-list lines: `- [ ] text`, `* [x] text`, `1. [ ] text`, with any indentation. */
const CHECKLIST_LINE = /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\].*)$/

export interface ChecklistItem {
  /** Zero-based order among checklist items in the document. */
  index: number
  /** One-based source line number (matches react-markdown's node position). */
  line: number
  checked: boolean
  text: string
}

/** Finds every GFM task-list item in a Markdown string, in document order. */
export function parseChecklist(markdown: string): ChecklistItem[] {
  const items: ChecklistItem[] = []
  const lines = markdown.split('\n')
  for (let position = 0; position < lines.length; position += 1) {
    const match = CHECKLIST_LINE.exec(lines[position])
    if (!match) continue
    items.push({
      index: items.length,
      line: position + 1,
      checked: match[2].toLowerCase() === 'x',
      text: match[3].slice(1).trim(),
    })
  }
  return items
}

export function checklistProgress(markdown: string): { done: number; total: number } {
  const items = parseChecklist(markdown)
  return { done: items.filter((item) => item.checked).length, total: items.length }
}

/** Flips one checkbox by document index, leaving every other character untouched. */
export function toggleChecklistItem(markdown: string, index: number): string {
  const lines = markdown.split('\n')
  let seen = -1
  for (let position = 0; position < lines.length; position += 1) {
    const match = CHECKLIST_LINE.exec(lines[position])
    if (!match) continue
    seen += 1
    if (seen !== index) continue
    const nextMark = match[2].toLowerCase() === 'x' ? ' ' : 'x'
    lines[position] = `${match[1]}${nextMark}${match[3]}`
    return lines.join('\n')
  }
  return markdown
}
