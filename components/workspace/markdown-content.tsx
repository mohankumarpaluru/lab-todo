import { Children, isValidElement } from 'react'
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { parseChecklist } from '@/lib/workspace/checklist'

const ALLOWED_PROTOCOLS = new Set(['http', 'https', 'mailto', 'tel'])

/**
 * Task descriptions are Markdown authored by workspace members. Raw HTML is
 * never rendered (react-markdown escapes it), and link/image URLs may only use
 * web, mail or relative targets — never javascript:, data: or vbscript:.
 * Links and images whose URL is rejected are rendered as plain text / dropped.
 */
export function safeUrlTransform(url: string): string {
  const value = url.trim()
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(value)
  if (scheme && !ALLOWED_PROTOCOLS.has(scheme[1].toLowerCase())) return ''
  return defaultUrlTransform(value)
}

interface MarkdownContentProps {
  children: string
  /**
   * When provided, GFM task-list checkboxes become interactive controls and
   * call this with the zero-based item index. Omit for read-only rendering.
   */
  onToggleChecklistItem?: (index: number) => void
}

export function MarkdownContent({ children, onToggleChecklistItem }: MarkdownContentProps) {
  const checklistByLine = new Map<number, { index: number; checked: boolean }>()
  if (onToggleChecklistItem) {
    for (const item of parseChecklist(children)) {
      checklistByLine.set(item.line, { index: item.index, checked: item.checked })
    }
  }

  const components: Components = {
    a: ({ node: _node, href, children: linkChildren, ...props }) =>
      href ? (
        <a {...props} href={href} target="_blank" rel="noopener noreferrer">
          {linkChildren}
        </a>
      ) : (
        <span>{linkChildren}</span>
      ),
    img: ({ node: _node, src, alt, ...props }) =>
      src ? (
        // eslint-disable-next-line @next/next/no-img-element -- Markdown images are arbitrary external content.
        <img {...props} src={src} alt={alt ?? ''} />
      ) : null,
  }

  if (onToggleChecklistItem) {
    components.li = ({ node, className, children: itemChildren, ...props }) => {
      const isTaskItem = typeof className === 'string' && className.split(/\s+/).includes('task-list-item')
      const line = node?.position?.start.line
      const item = isTaskItem && line !== undefined ? checklistByLine.get(line) : undefined
      if (!item) {
        return (
          <li className={className} {...props}>
            {itemChildren}
          </li>
        )
      }
      return (
        <li className={className} {...props}>
          {Children.map(itemChildren, (child) => {
            if (isValidElement<{ type?: string }>(child) && child.props.type === 'checkbox') {
              return (
                <input
                  key={`checklist-${item.index}`}
                  type="checkbox"
                  checked={item.checked}
                  onChange={() => onToggleChecklistItem(item.index)}
                  aria-label={item.checked ? 'Mark checklist item as not done' : 'Mark checklist item as done'}
                />
              )
            }
            return child
          })}
        </li>
      )
    }
  }

  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} urlTransform={safeUrlTransform} components={components}>
      {children}
    </ReactMarkdown>
  )
}
