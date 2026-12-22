// Mochi: Mention-textarea component for @mention autocomplete
// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import {
  forwardRef,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { isComposing } from '../lib/composing'
import { cn } from '../lib/utils'
import { computeMentionDropdownPosition } from './mention-dropdown-position'
import {
  getMentionQuery,
  mentionQueryPattern,
  mentionToken,
  mentionTokens,
  shouldSyncMentionQueryFromValue,
} from './mention-query'

/** Minimal user shape needed for mentions. */
export interface MentionUser {
  id: string
  name: string
  /** Secondary line when names collide (e.g. short identity). */
  detail?: string
}

interface MentionTextareaProps extends Omit<
  React.TextareaHTMLAttributes<HTMLTextAreaElement>,
  'onChange'
> {
  value: string
  onValueChange: (value: string) => void
  /** Static list of people to filter client-side (used by CRM/projects). */
  people?: MentionUser[]
  /** Async search function for people (used by feeds/forums). */
  onSearchPeople?: (query: string) => Promise<MentionUser[]>
  /** Optional callback fired when a mention is explicitly selected from the dropdown. */
  onMentionSelect?: (user: MentionUser) => void
}

/** Convert @[name] tokens to styled React nodes. Use for plain-text comment bodies. */
export function renderMentions(content: string): ReactNode {
  const nodes: ReactNode[] = []
  let last = 0
  for (const token of mentionTokens(content)) {
    if (token.index > last) nodes.push(content.slice(last, token.index))
    nodes.push(
      <span key={token.index} className='text-primary font-medium'>
        @{token.name}
      </span>
    )
    last = token.index + token.length
  }
  if (last < content.length) nodes.push(content.slice(last))
  return nodes
}

/**
 * Convert @[name] tokens in sanitized HTML to styled spans. Run AFTER
 * sanitizeHtml. Only text nodes are rewritten: a token inside an attribute (an
 * href, a title) is left as it is, so no markup is ever spliced into an
 * attribute value.
 */
export const highlightMentions = (html: string): string => {
  if (!html.includes('@[')) return html
  const template = document.createElement('template')
  template.innerHTML = html
  const walker = document.createTreeWalker(
    template.content,
    NodeFilter.SHOW_TEXT
  )
  const nodes: Text[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeValue?.includes('@[')) nodes.push(node as Text)
  }
  for (const node of nodes) {
    const text = node.nodeValue ?? ''
    const fragment = document.createDocumentFragment()
    let last = 0
    for (const token of mentionTokens(text)) {
      if (token.index > last)
        fragment.appendChild(
          document.createTextNode(text.slice(last, token.index))
        )
      const span = document.createElement('span')
      span.className = 'text-primary font-medium'
      span.textContent = `@${token.name}`
      fragment.appendChild(span)
      last = token.index + token.length
    }
    if (last < text.length)
      fragment.appendChild(document.createTextNode(text.slice(last)))
    node.replaceWith(fragment)
  }
  return template.innerHTML
}

export {
  classifyUnresolvedMentions,
  extractMentionDisplayNames,
  getMentionQuery,
  mentionDisplayTokenPattern,
  mentionIds,
  mentionMaximum,
  mentionQueryPattern,
  mentionToken,
  resolveMentionsFromBody,
  unresolvedMentionDisplayNames,
  type MentionResolvePerson,
} from './mention-query'

export const MentionTextarea = forwardRef<
  HTMLTextAreaElement,
  MentionTextareaProps
>(function MentionTextarea(
  {
    value,
    onValueChange,
    people = [],
    onSearchPeople,
    onMentionSelect,
    className,
    onKeyDown,
    ...props
  },
  forwardedRef
) {
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  /** Last value written locally (keystroke / insert). Skips redundant prop sync. */
  const lastLocalValueRef = useRef(value)

  const autoResize = useCallback((el: HTMLTextAreaElement | null) => {
    if (el) {
      el.style.height = 'auto'
      // The height includes the border and the scroll height does not.
      el.style.height =
        el.scrollHeight + el.offsetHeight - el.clientHeight + 'px'
    }
  }, [])

  useEffect(() => {
    autoResize(textareaRef.current)
  }, [value, autoResize])

  const [mentionQuery, setMentionQuery] = useState<string | null>(null)
  const [asyncResults, setAsyncResults] = useState<MentionUser[]>([])
  const [activeIndex, setActiveIndex] = useState(0)
  const [dropdownPos, setDropdownPos] = useState<{
    top?: number
    bottom?: number
    left: number
    width: number
    maxHeight: number
  } | null>(null)

  // Debounced async search
  useEffect(() => {
    if (!onSearchPeople || mentionQuery === null) {
      setAsyncResults([])
      return
    }
    // A search the query has moved past is dropped when it answers, so a slow
    // earlier reply cannot replace the list for the current query.
    let cancelled = false
    const timer = setTimeout(() => {
      onSearchPeople(mentionQuery)
        .then((results) => {
          if (!cancelled) setAsyncResults(Array.isArray(results) ? results : [])
        })
        .catch(() => {
          if (!cancelled) setAsyncResults([])
        })
    }, 150)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [mentionQuery, onSearchPeople])

  const filtered =
    mentionQuery !== null
      ? onSearchPeople
        ? asyncResults.slice(0, 8)
        : people
            .filter((p) =>
              p.name.toLowerCase().startsWith(mentionQuery.toLowerCase())
            )
            .slice(0, 8)
      : []
  const isOpen = mentionQuery !== null && filtered.length > 0

  // Reset active index when the filtered list changes
  useEffect(() => {
    setActiveIndex(0)
  }, [filtered.length])

  // Sync mention query only on programmatic value updates (not every keystroke).
  // Defer cursor read so insertMention's setSelectionRange(0) can land first when
  // a parent update races with selection restore.
  useEffect(() => {
    if (
      !shouldSyncMentionQueryFromValue({
        propValue: value,
        lastLocalValue: lastLocalValueRef.current,
      })
    ) {
      return
    }

    lastLocalValueRef.current = value
    let cancelled = false
    const frame = requestAnimationFrame(() => {
      if (cancelled) return
      const textarea = textareaRef.current
      const cursor = textarea?.selectionStart ?? value.length
      setMentionQuery(getMentionQuery(value, cursor))
    })

    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
    }
  }, [value])

  // Attach scroll/resize listeners only while the dropdown is open — not on
  // every keystroke. ResizeObserver covers textarea growth from typing.
  useEffect(() => {
    if (!isOpen) {
      setDropdownPos(null)
      return
    }

    const updateDropdownPosition = () => {
      if (!textareaRef.current) {
        return
      }

      const rect = textareaRef.current.getBoundingClientRect()
      const nextPos = computeMentionDropdownPosition({
        rect: {
          top: rect.top,
          bottom: rect.bottom,
          left: rect.left,
          width: rect.width,
        },
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      })

      setDropdownPos((currentPos) =>
        currentPos &&
        currentPos.top === nextPos.top &&
        currentPos.bottom === nextPos.bottom &&
        currentPos.left === nextPos.left &&
        currentPos.width === nextPos.width &&
        currentPos.maxHeight === nextPos.maxHeight
          ? currentPos
          : {
              top: nextPos.top,
              bottom: nextPos.bottom,
              left: nextPos.left,
              width: nextPos.width,
              maxHeight: nextPos.maxHeight,
            }
      )
    }

    updateDropdownPosition()

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && textareaRef.current
        ? new ResizeObserver(() => {
            updateDropdownPosition()
          })
        : null

    if (textareaRef.current && resizeObserver) {
      resizeObserver.observe(textareaRef.current)
    }

    // Capture phase so nested scroll containers also reposition the portal.
    window.addEventListener('scroll', updateDropdownPosition, true)
    window.addEventListener('resize', updateDropdownPosition)

    return () => {
      resizeObserver?.disconnect()
      window.removeEventListener('scroll', updateDropdownPosition, true)
      window.removeEventListener('resize', updateDropdownPosition)
    }
  }, [isOpen])

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const next = e.target.value
    lastLocalValueRef.current = next
    onValueChange(next)
    const cursor = e.target.selectionStart ?? next.length
    setMentionQuery(getMentionQuery(next, cursor))
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // A key an input method is composing with is the input method's: its
    // Enter confirms a candidate, and neither picks a mention nor reaches the
    // composer, which would send the message half-written.
    if (isComposing(e)) return
    if (isOpen) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setActiveIndex((i) => (i + 1) % filtered.length)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setActiveIndex((i) => (i - 1 + filtered.length) % filtered.length)
        return
      }
      // Ctrl/Cmd+Enter is the composer's submit chord; the dropdown only
      // claims a bare Enter.
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault()
        insertMention(filtered[activeIndex])
        return
      }
      if (e.key === 'Escape') {
        e.stopPropagation()
        setMentionQuery(null)
        return
      }
    }
    onKeyDown?.(e)
  }

  const insertMention = (person: MentionUser) => {
    const textarea = textareaRef.current
    if (!textarea) return
    const cursor = textarea.selectionStart ?? value.length
    // Spliced in, not put through a replacement pattern, so a name holding
    // `$&`, `$1` or `` $` `` is inserted as the name, not expanded; and
    // escaped, so a `]` in it does not end the token.
    const head = value.slice(0, cursor)
    const query = head.match(mentionQueryPattern)
    const before = query
      ? `${head.slice(0, (query.index ?? 0) + query[1].length)}${mentionToken(person.name)} `
      : head
    const next = before + value.slice(cursor)
    // Mark local write before parent setState so the value-sync effect skips
    // and does not re-open the dropdown from a stale selectionStart.
    lastLocalValueRef.current = next
    onValueChange(next)
    onMentionSelect?.(person)
    setMentionQuery(null)
    setTimeout(() => {
      textarea.focus()
      textarea.setSelectionRange(before.length, before.length)
    }, 0)
  }

  return (
    <>
      <textarea
        ref={(node) => {
          textareaRef.current = node
          if (typeof forwardedRef === 'function') {
            forwardedRef(node)
          } else if (forwardedRef) {
            forwardedRef.current = node
          }
          autoResize(node)
        }}
        value={value}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        aria-activedescendant={
          isOpen ? `mention-option-${filtered[activeIndex]?.id}` : undefined
        }
        className={cn(
          'border-input bg-background min-h-16 w-full rounded-lg border px-3 py-2 text-sm',
          className
        )}
        {...props}
      />
      {isOpen &&
        dropdownPos &&
        createPortal(
          <div
            role='listbox'
            style={{
              position: 'fixed',
              top: dropdownPos.top,
              bottom: dropdownPos.bottom,
              left: dropdownPos.left,
              width: dropdownPos.width,
              maxHeight: dropdownPos.maxHeight,
              overflowY: 'auto',
              zIndex: 'var(--z-popover)',
            }}
            className='bg-popover rounded-md border shadow-md'
          >
            {filtered.map((person, i) => (
              <button
                key={person.id}
                id={`mention-option-${person.id}`}
                role='option'
                aria-selected={i === activeIndex}
                type='button'
                className={cn(
                  'text-foreground flex w-full items-center px-3 py-2 text-start text-sm outline-none transition-colors',
                  i === activeIndex
                    ? 'bg-selected'
                    : 'hover:bg-hover hover:text-hover-foreground'
                )}
                onMouseDown={(e) => {
                  e.preventDefault()
                  insertMention(person)
                }}
                onMouseEnter={() => setActiveIndex(i)}
              >
                <span className='flex min-w-0 flex-col items-start gap-0.5'>
                  <span className='truncate'>{person.name}</span>
                  {person.detail ? (
                    <span className='text-muted-foreground truncate text-xs'>
                      {person.detail}
                    </span>
                  ) : null}
                </span>
              </button>
            ))}
          </div>,
          document.body
        )}
    </>
  )
})
