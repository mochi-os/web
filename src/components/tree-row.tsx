// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { memo, useRef, type CSSProperties, type DragEvent } from 'react'
import {
  Calendar,
  Check,
  CheckSquare,
  ChevronRight,
  ChevronDown,
  GripVertical,
  MoreHorizontal,
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'
import { cn } from '../lib/utils'
import { useFormat } from '../hooks/use-format'
import { decimalPlaces } from '../lib/locale-format'
import { useLingui } from '@lingui/react/macro'
import { entityAddress, entityAssets } from '../lib/entity-endpoints'
import { EntityAvatar } from './entity-avatar'
import { personName } from './entity/entity-queries'
import { checklistItems } from './entity/checklist'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'

export interface TreeRowField {
  id: string
  name?: string
  fieldtype: string
}

export interface TreeRowObject {
  id: string
  class: string
  number?: number
  values: Record<string, string>
}

export interface TreeRowFieldOption {
  id: string
  name: string
  colour: string
}

export interface TreeRowProps {
  object: TreeRowObject
  depth: number
  hasChildren: boolean
  isExpanded: boolean
  anySiblingHasChildren: boolean
  fields: TreeRowField[]
  options: Record<string, TreeRowFieldOption[]>
  /** Names by entity id; empty while loading, absent where none will come. */
  peopleMap?: Record<string, string>
  /**
   * The tree's objects' titles by id. An object field holds another object's
   * id, which is shown as that object's title, and as empty where the tree
   * does not hold it: an id is no name.
   */
  titles?: ReadonlyMap<string, string>
  classMap: Record<string, string>
  titleFieldId?: string
  /** Optional prefix for object number display (e.g. "PROJ"). Enables the ID column when set. */
  prefix?: string
  showClass?: boolean
  showId?: boolean
  /** Enumerated field id used for card/row border colour (e.g. priority). */
  borderField?: string
  /** App resource id for user avatar URLs (project/crm fingerprint). */
  resourceId?: string
  /** Highlight row when detail panel is open for this object. */
  isSelected?: boolean
  isDragOver: boolean
  isDragBefore: boolean
  isDragAfter: boolean
  canReorder: boolean
  canReparent: boolean
  /**
   * Whether this row may start a drag at all. False for a reader without write
   * access, who would otherwise get a grab cursor and a drop indicator for a
   * move the tree refuses. Defaults to true.
   */
  canDrag?: boolean
  /**
   * The sections of a grouped list, offered in the row's menu as places to
   * move it with no drag (the keyboard's way, and a touch screen's), less
   * `section`, the one the row is in.
   */
  moves?: { id: string; name: string }[]
  section?: string
  onMove?: (objectId: string, sectionId: string) => void
  /** Each is called with the row's object id, so one function serves every row. */
  onToggleExpand: (objectId: string) => void
  onClick: (objectId: string) => void
  onDragStart: (objectId: string) => void
  onDragOver: (objectId: string, position: 'before' | 'after' | 'on') => void
  /** A row released on this one: the only event that moves anything. */
  onDrop?: () => void
  /** The drag is over, dropped or abandoned (Escape, released outside). */
  onDragEnd: () => void
}

function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text
  return text.slice(0, maxLength - 1) + '…'
}

// Whether a day held as YYYY-MM-DD is before today, both as text: a date
// field names a calendar day, not an instant, and today is the user's own.
function isPastDue(day: string, today: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && day < today
}

function withTruncationTooltip(
  fullText: string,
  maxLength: number,
  className?: string
) {
  const display = truncate(fullText, maxLength)
  const node = (
    <span className={cn('truncate block', className)}>{display}</span>
  )
  if (fullText.length <= maxLength) return node
  return (
    <Tooltip>
      <TooltipTrigger asChild>{node}</TooltipTrigger>
      <TooltipContent className='max-w-sm whitespace-pre-wrap break-words'>
        {fullText}
      </TooltipContent>
    </Tooltip>
  )
}

// Widths mirror tree-table-width.ts and tree-table-header.tsx; change them
// together.
function columnWidthClass(field: TreeRowField, isTitle: boolean): string {
  if (isTitle) return 'min-w-[15rem] w-full max-w-0'
  switch (field.fieldtype) {
    case 'user':
      return 'w-40 shrink-0'
    case 'date':
      return 'w-32 shrink-0'
    case 'enumerated':
      return 'w-36 shrink-0'
    default:
      return 'w-48 shrink-0 max-w-xs'
  }
}

/**
 * One row of the tree table. Memoised: a list of a thousand rows draws again
 * only the rows whose props changed, given callbacks that do not change.
 */
export const TreeRow = memo(function TreeRow({
  object,
  depth,
  hasChildren,
  isExpanded,
  anySiblingHasChildren,
  fields,
  options,
  peopleMap,
  titles,
  classMap,
  titleFieldId,
  prefix,
  showClass = true,
  showId = true,
  borderField,
  resourceId,
  isSelected = false,
  isDragOver,
  isDragBefore,
  isDragAfter,
  canReorder,
  canReparent,
  canDrag = true,
  onToggleExpand,
  onClick,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  moves,
  section,
  onMove,
}: TreeRowProps) {
  const rowRef = useRef<HTMLTableRowElement>(null)
  const { formatDay, formatNumber, zonedDay } = useFormat()
  const { t } = useLingui()

  let borderColor: string | undefined
  if (borderField) {
    const value = object.values[borderField]
    if (value) {
      const match = options[borderField]?.find(
        (o) => o.id === value && o.colour
      )
      if (match) borderColor = match.colour
    }
  }

  const renderFieldValue = (
    field: TreeRowField,
    value: string,
    isTitleField: boolean
  ) => {
    // An unticked box is stored as "0" (or "false"), which reads as empty,
    // as the board card leaves it out.
    if (field.fieldtype === 'checkbox' && value !== '1' && value !== 'true') {
      value = ''
    }
    if (!value) {
      if (field.fieldtype === 'date') {
        return (
          <span
            className='inline-flex size-7 items-center justify-center rounded-full border border-dashed border-muted-foreground/35 text-muted-foreground/45'
            aria-hidden='true'
          >
            <Calendar className='size-3.5' />
          </span>
        )
      }
      if (field.fieldtype === 'user') {
        return (
          <span className='inline-flex size-7 items-center justify-center rounded-full border border-dashed border-muted-foreground/35 text-muted-foreground/45 text-xs'>
            —
          </span>
        )
      }
      return <span className='text-muted-foreground'>—</span>
    }

    switch (field.fieldtype) {
      case 'enumerated': {
        const fieldOptions = options[field.id] || []
        const option = fieldOptions.find((o) => o.id === value)
        if (option) {
          return (
            <span className='inline-flex items-center gap-1.5 max-w-full'>
              {option.colour ? (
                <span
                  className='size-2 rounded-full shrink-0'
                  style={{ backgroundColor: option.colour }}
                />
              ) : null}
              <span className='truncate'>{option.name}</span>
            </span>
          )
        }
        // An option since deleted, or not yet loaded: no value the reader
        // can name, as the board shows it under "[not set]". The stored id
        // is no name.
        return <span className='text-muted-foreground'>—</span>
      }

      case 'date': {
        const overdue = isPastDue(value, zonedDay(new Date()))
        const label = formatDay(value)
        return (
          <span
            className={cn(
              'truncate tabular-nums',
              overdue && 'text-destructive font-medium'
            )}
          >
            {label}
          </span>
        )
      }

      case 'user': {
        const name = personName(peopleMap, value) ?? ''
        const assets = resourceId
          ? entityAddress(() => entityAssets.user(resourceId, value))
          : undefined
        const avatarSrc = assets && `${assets}/avatar`
        const styleUrl = assets && `${assets}/style`
        return (
          <span className='inline-flex items-center gap-2 truncate max-w-full'>
            <EntityAvatar
              src={avatarSrc}
              styleUrl={styleUrl}
              fingerprint={resourceId ? undefined : value}
              seed={value}
              name={name}
              size='xs'
            />
            <span className='truncate text-sm'>{truncate(name, 22)}</span>
          </span>
        )
      }

      case 'checklist': {
        // One reader decides what a checklist holds, as the board card and
        // the editor count it.
        const items = checklistItems(value)
        if (items.length === 0) {
          return <span className='text-muted-foreground'>—</span>
        }
        const doneCount = items.filter((item) => item.done).length
        const allDone = doneCount === items.length
        return (
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset',
              allDone
                ? 'bg-success/10 text-success ring-success/30'
                : 'bg-muted text-muted-foreground ring-border'
            )}
          >
            <CheckSquare className='size-3' />
            {doneCount}/{items.length}
          </span>
        )
      }

      case 'checkbox':
        return (
          <Check
            role='img'
            aria-label={field.name}
            className='size-4 text-foreground'
          />
        )

      case 'number': {
        const numeric = Number(value)
        return (
          <span className='truncate tabular-nums'>
            {Number.isFinite(numeric)
              ? formatNumber(numeric, decimalPlaces(value))
              : value}
          </span>
        )
      }

      case 'object': {
        const named = titles?.get(value)
        if (!named) return <span className='text-muted-foreground'>—</span>
        return withTruncationTooltip(named, 80, 'text-muted-foreground')
      }

      case 'text':
      default: {
        const maxLen = isTitleField ? 120 : 80
        return withTruncationTooltip(
          value,
          maxLen,
          isTitleField ? 'font-medium text-foreground' : 'text-muted-foreground'
        )
      }
    }
  }

  // The cell holding the row's own control: its title, or its first field
  // where the class's title is not shown.
  const openFieldId = fields.some((f) => f.id === titleFieldId)
    ? titleFieldId
    : fields[0]?.id
  const rowMoves = (moves ?? []).filter((target) => target.id !== section)

  const indentPx = depth * 20
  const hasId = prefix !== undefined && showId
  const firstContentCol = showClass
    ? 'class'
    : hasId
      ? 'id'
      : fields[0]?.id || ''
  const indentStyle =
    indentPx > 0 ? { paddingInlineStart: indentPx } : undefined

  // The handle and first content cells stay put while the rest of the row
  // scrolls beneath them (see TreeTableHeader), so they need an opaque fill.
  // The row's selected and drop colours are translucent, so they are pre-mixed
  // with the page here.
  //
  // Layering, lowest first: first content cell z-[1]; handle z-[2], since the
  // grip and expand button are wider than the w-10 handle and spill into the
  // first content cell's start padding, which would otherwise paint over half
  // the button; ring overlay and drop lines z-[3]; the header at z-10 above all
  // of it as rows scroll up.
  const pinnedFill = cn(
    'sticky transition-colors',
    isDragOver
      ? 'bg-[color-mix(in_srgb,var(--color-primary)_20%,var(--color-background))]'
      : isSelected
        ? 'bg-[color-mix(in_srgb,var(--color-primary)_10%,var(--color-background))]'
        : 'bg-background group-hover:bg-hover'
  )
  const pinnedHandle = cn(pinnedFill, 'start-0 z-[2]')
  // The divider is drawn by the cell, not as a border: in a collapsed-border
  // table the table paints the borders, so a border-e stays where the column
  // started and scrolls away while the cell itself stays pinned.
  const pinnedFirst = cn(
    pinnedFill,
    'start-10 z-[1] after:absolute after:inset-y-0 after:end-0 after:w-px after:bg-border'
  )

  const handleDragOver = (e: DragEvent) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'

    if (!rowRef.current) return

    const rect = rowRef.current.getBoundingClientRect()
    const y = e.clientY - rect.top
    const height = rect.height
    const edge = canReparent ? height * 0.35 : height * 0.5

    if (canReorder && y < edge) {
      onDragOver(object.id, 'before')
    } else if (canReorder && y > height - edge) {
      onDragOver(object.id, 'after')
    } else if (canReparent) {
      onDragOver(object.id, 'on')
    } else if (canReorder) {
      onDragOver(object.id, y < height * 0.5 ? 'before' : 'after')
    }
  }

  return (
    <tr
      ref={rowRef}
      data-card-id={object.id}
      className={cn(
        'hover:bg-hover transition-colors cursor-pointer text-sm group relative border-b border-border/60',
        // The ring is drawn on an overlay rather than the row itself: a row's
        // own shadow paints under its cells, so the opaque pinned cells would
        // hide it along their stretch of the row.
        (isSelected || isDragOver) &&
          'after:pointer-events-none after:absolute after:inset-0 after:z-[3] after:ring-inset',
        isSelected &&
          'bg-primary/10 hover:bg-primary/10 after:ring-1 after:ring-primary/20',
        isDragOver && 'bg-primary/20 after:ring-2 after:ring-primary/50'
      )}
      onClick={() => onClick(object.id)}
      draggable={canDrag}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', object.id)
        onDragStart(object.id)
      }}
      onDragOver={handleDragOver}
      onDrop={(e) => {
        e.preventDefault()
        onDrop?.()
      }}
      onDragEnd={() => onDragEnd()}
    >
      {isDragBefore ? (
        <td
          colSpan={100}
          className='absolute -top-px left-0 right-0 z-[3] pointer-events-none'
        >
          <div className='relative h-0.5 bg-primary shadow-[0_0_4px_1px] shadow-primary/50'>
            <div className='absolute -start-1 -top-[3px] size-2 rounded-full bg-primary' />
          </div>
        </td>
      ) : null}

      {/* The colour bar is drawn by the pinned handle, not as a border-s on the
          row: the table paints a collapsed row border in place, so it scrolled
          away sideways and half its width showed past the pinned cell. */}
      <td
        className={cn(
          'whitespace-nowrap py-2 ps-2 pe-2 w-10 min-w-10',
          pinnedHandle,
          borderColor &&
            'before:absolute before:inset-y-0 before:start-0 before:w-[3px] before:bg-(--row-border)'
        )}
        style={
          borderColor
            ? ({ '--row-border': borderColor } as CSSProperties)
            : undefined
        }
      >
        <div className='flex items-center gap-0.5'>
          {/* Shown on hover, and always on a touch screen, which has none. */}
          <div
            className={cn(
              'w-5 shrink-0 flex items-center justify-center opacity-0 group-hover:opacity-50 cursor-grab',
              canDrag && 'pointer-coarse:opacity-50'
            )}
          >
            <GripVertical className='size-3' />
          </div>
          {hasChildren ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  aria-label={isExpanded ? t`Collapse` : t`Expand`}
                  className='size-5 flex items-center justify-center hover:bg-hover transition-colors rounded'
                  onClick={(e) => {
                    e.stopPropagation()
                    onToggleExpand(object.id)
                  }}
                >
                  {isExpanded ? (
                    <ChevronDown className='size-4' />
                  ) : (
                    <ChevronRight className='size-4 rtl:rotate-180' />
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent>
                {isExpanded ? t`Collapse` : t`Expand`}
              </TooltipContent>
            </Tooltip>
          ) : anySiblingHasChildren ? (
            <div className='size-5' />
          ) : null}
        </div>
      </td>

      {showClass ? (
        <td
          className={cn(
            'whitespace-nowrap ps-1 pe-2 py-2 w-24 shrink-0',
            pinnedFirst
          )}
          style={firstContentCol === 'class' ? indentStyle : undefined}
        >
          <span className='text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded'>
            {classMap[object.class] || t`Unknown`}
          </span>
        </td>
      ) : null}

      {hasId ? (
        <td
          className={cn(
            'whitespace-nowrap ps-1 pe-2 py-2 text-xs text-muted-foreground font-mono w-20 shrink-0',
            firstContentCol === 'id' && pinnedFirst
          )}
          style={firstContentCol === 'id' ? indentStyle : undefined}
        >
          {prefix}-{object.number}
        </td>
      ) : null}

      {fields.map((field) => {
        const isTitleField = field.id === titleFieldId
        const value = object.values[field.id] || ''
        const rendered = renderFieldValue(field, value, isTitleField)
        return (
          <td
            key={field.id}
            className={cn(
              'px-2 py-2',
              columnWidthClass(field, isTitleField),
              firstContentCol === field.id && cn('ps-3', pinnedFirst)
            )}
            style={firstContentCol === field.id ? indentStyle : undefined}
          >
            {field.id === openFieldId ? (
              // The row's control: Tab stops here, a screen reader hears the
              // item's title, Enter and Space open it as a click on the row
              // does, and the page's j/k keys move the focus here.
              <div className='flex min-w-0 items-center gap-1'>
                <button
                  type='button'
                  data-card-focus=''
                  className='min-w-0 flex-1 rounded-sm text-start outline-none focus-visible:ring-2 focus-visible:ring-ring'
                  onClick={(e) => {
                    e.stopPropagation()
                    onClick(object.id)
                  }}
                >
                  {rendered}
                </button>
                {rowMoves.length > 0 && onMove && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type='button'
                        aria-label={t`More actions`}
                        onClick={(e) => e.stopPropagation()}
                        className='shrink-0 rounded-sm p-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100'
                      >
                        <MoreHorizontal className='size-3.5' />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align='end'
                      onClick={(e) => e.stopPropagation()}
                    >
                      <DropdownMenuLabel>{t`Move to`}</DropdownMenuLabel>
                      {rowMoves.map((target) => (
                        <DropdownMenuItem
                          key={target.id}
                          onSelect={() => onMove(object.id, target.id)}
                        >
                          {target.name}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            ) : (
              rendered
            )}
          </td>
        )
      })}

      {isDragAfter ? (
        <td
          colSpan={100}
          className='absolute -bottom-px left-0 right-0 z-[3] pointer-events-none'
        >
          <div className='relative h-0.5 bg-primary shadow-[0_0_4px_1px] shadow-primary/50'>
            <div className='absolute -start-1 -top-[3px] size-2 rounded-full bg-primary' />
          </div>
        </td>
      ) : null}
    </tr>
  )
})
