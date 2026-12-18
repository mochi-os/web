// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { useRef } from 'react'
import { Plural, useLingui } from '@lingui/react/macro'
import { Check, CheckSquare, MoreHorizontal } from 'lucide-react'
import { Card } from '../ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { Skeleton } from '../ui/skeleton'
import { EntityAvatar } from '../entity-avatar'
import { cn } from '../../lib/utils'
import { useFormat } from '../../hooks/use-format'
import { decimalPlaces } from '../../lib/locale-format'
import { entityAddress, entityAssets } from '../../lib/entity-endpoints'
import { checklistItems } from './checklist'
import { personName } from './entity-queries'
import type {
  EntityClass,
  EntityDragPreview,
  EntityField,
  EntityFieldOption,
  EntityObject,
} from '../../types/entity-object'

// Generic over the object type so each app keeps its own — a callback taking a
// CrmObject cannot be passed where one taking a bare EntityObject is expected,
// and widening the callbacks instead would lose the app's type at every call
// site.
export interface EntityBoardCardProps<TObject extends EntityObject> {
  object: TObject
  /** CRM or project id; drives the avatar asset URLs. */
  containerId?: string
  fields: EntityField[]
  options: Record<string, EntityFieldOption[]>
  /**
   * Title shown when the class has no title field or it is empty. A function
   * because projects derives it from the object (PROJ-14) while crm is literal.
   */
  fallbackTitle: (object: TObject) => string
  allFields?: Record<string, EntityField[]>
  statusField?: string
  rowField?: string
  borderField?: string
  classMap?: Record<string, EntityClass>
  peopleMap?: Record<string, string>
  /**
   * The board's objects' titles by id. An object field holds another
   * object's id, which is shown as that object's title, and not at all where
   * the board does not hold it: an id is no name.
   */
  titles?: ReadonlyMap<string, string>
  draggable?: boolean
  onClick?: () => void
  onDoubleClick?: () => void
  children?: TObject[]
  childrenByParent?: Record<string, TObject[]>
  depth?: number
  onChildClick?: (object: TObject) => void
  onChildDoubleClick?: (object: TObject) => void
  dragPreview?: EntityDragPreview | null
  /** The object the page's j/k keys have selected, drawn with a ring. */
  selectedObjectId?: string | null
  /**
   * The columns the card may move to without a drag (the keyboard, a touch
   * screen where a drag does not start), offered in its menu.
   */
  moves?: { id: string; name: string }[]
  onMove?: (columnId: string) => void
}

const MAX_NESTING_DEPTH = 3

// The field editor stores a ticked checkbox as "1" (and reads back "1" or
// "true"); the server accepts "0"/"1"/"true"/"false". Testing only for "true"
// here meant a box ticked in the detail panel never appeared on the card.
function isChecked(value: string): boolean {
  return value === '1' || value === 'true'
}

function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text
  return text.slice(0, maxLength - 1) + '…'
}

export function EntityBoardCard<TObject extends EntityObject>({
  containerId,
  object,
  fields,
  options,
  fallbackTitle,
  allFields,
  statusField,
  rowField,
  borderField,
  classMap,
  peopleMap,
  titles,
  draggable: canDrag = true,
  onClick,
  onDoubleClick,
  children: childObjects,
  childrenByParent,
  depth = 0,
  onChildClick,
  onChildDoubleClick,
  dragPreview,
  selectedObjectId,
  moves,
  onMove,
}: EntityBoardCardProps<TObject>) {
  const selected = !!selectedObjectId && selectedObjectId === object.id
  const { formatDay, formatNumber } = useFormat()
  const { t } = useLingui()
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const isNested = depth > 0

  // Use the class's title field as the card header
  const cls = classMap?.[object.class]
  const titleFieldId = cls?.title
  const headerField = titleFieldId
    ? fields.find((f) => f.id === titleFieldId)
    : undefined
  const rawTitle = headerField
    ? object.values[headerField.id] || fallbackTitle(object)
    : fallbackTitle(object)
  const title = truncate(rawTitle, 160)

  // Body fields: exclude the header field, statusField, and rowField
  const cardFields = fields.filter(
    (f) => f !== headerField && f.id !== statusField && f.id !== rowField
  )

  // Get border color from the view's border field
  let borderColor: string | undefined
  if (borderField) {
    const value = object.values[borderField]
    if (value) {
      const match = options[borderField]?.find(
        (o) => o.id === value && o.colour
      )
      if (match) {
        borderColor = match.colour
      }
    }
  }

  // Count total nested children beyond depth cap, each once: a walk that
  // meets an object it has already counted (parents in a cycle) stops there.
  const countDeepChildren = (objId: string): number => {
    const seen = new Set<string>([objId])
    const pending = [objId]
    while (pending.length > 0) {
      for (const kid of childrenByParent?.[pending.pop() as string] || []) {
        if (seen.has(kid.id)) continue
        seen.add(kid.id)
        pending.push(kid.id)
      }
    }
    return seen.size - 1
  }

  // Render a field value inline on the card
  const renderField = (field: EntityField) => {
    const value = object.values[field.id]
    if (!value) return null

    const fieldOptions = options[field.id] || []
    const option = fieldOptions.find((o) => o.id === value)

    switch (field.fieldtype) {
      case 'enumerated':
        if (!option) return null
        return (
          <span
            key={field.id}
            className='inline-flex items-center gap-1 text-[10px] text-muted-foreground'
          >
            {option.colour && (
              <span
                className='w-2 h-2 rounded-full shrink-0'
                style={{ backgroundColor: option.colour }}
              />
            )}
            {option.name}
          </span>
        )

      case 'checklist': {
        const items = checklistItems(value)
        if (items.length === 0) return null
        const doneCount = items.filter((item) => item.done).length
        const allDone = doneCount === items.length
        return (
          <span
            key={field.id}
            className={cn(
              'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium ring-1 ring-inset',
              allDone
                ? 'bg-success/10 text-success ring-success/30'
                : 'bg-surface-2 text-muted-foreground ring-border'
            )}
          >
            <CheckSquare className='h-3 w-3' />
            {doneCount}/{items.length}
          </span>
        )
      }

      case 'date':
        return (
          <span key={field.id} className='text-[10px] text-muted-foreground'>
            {formatDay(value)}
          </span>
        )

      case 'user': {
        // A skeleton while the names load, never the entity id; a person the
        // names lack reads as unknown, and a card given no names at all (a
        // design preview) will never have one.
        const name = personName(peopleMap, value)
        const assets = containerId
          ? entityAddress(() => entityAssets.user(containerId, value))
          : undefined
        return (
          <span
            key={field.id}
            className='inline-flex items-center gap-1.5 text-[10px] text-muted-foreground'
          >
            <EntityAvatar
              src={assets && `${assets}/avatar`}
              styleUrl={assets && `${assets}/style`}
              fingerprint={containerId ? undefined : value}
              seed={value}
              name={name}
              size='xs'
            />
            {name ? truncate(name, 25) : <Skeleton className='h-2.5 w-14' />}
          </span>
        )
      }

      case 'checkbox':
        if (!isChecked(value)) return null
        return (
          <span
            key={field.id}
            className='inline-flex items-center gap-1 text-[10px] text-muted-foreground'
          >
            <Check className='h-3 w-3' />
            {field.name}
          </span>
        )

      case 'number': {
        const numeric = Number(value)
        return (
          <span key={field.id} className='text-[10px] text-muted-foreground'>
            {Number.isFinite(numeric)
              ? formatNumber(numeric, decimalPlaces(value))
              : value}
          </span>
        )
      }

      case 'object': {
        const named = titles?.get(value)
        if (!named) return null
        return (
          <span
            key={field.id}
            className='text-[10px] text-muted-foreground truncate max-w-[200px]'
          >
            {truncate(named, 80)}
          </span>
        )
      }

      case 'text':
      default:
        return (
          <span
            key={field.id}
            className='text-[10px] text-muted-foreground truncate max-w-[200px]'
          >
            {truncate(value, 80)}
          </span>
        )
    }
  }

  // Check if any body field has a value to render
  const hasBodyFields =
    !isNested &&
    cardFields.some((f) => {
      const value = object.values[f.id]
      if (!value) return false
      if (f.fieldtype === 'checkbox' && !isChecked(value)) return false
      if (f.fieldtype === 'object' && !titles?.get(value)) return false
      return true
    })

  const hasChildren = !!childObjects && childObjects.length > 0
  const hasMenu = !!onMove && !!moves && moves.length > 0
  const atDepthCap = depth >= MAX_NESTING_DEPTH

  // Render a single nested child wrapped in its drag-target div
  const renderChild = (child: TObject) => {
    const childFields = allFields?.[child.class] || fields
    const childOptions = allFields
      ? Object.fromEntries(childFields.map((f) => [f.id, options[f.id] || []]))
      : options
    return (
      <div
        key={child.id}
        data-card-id={child.id}
        className='rounded-lg data-drop-target:ring-2 data-drop-target:ring-primary'
      >
        <EntityBoardCard
          containerId={containerId}
          object={child}
          fields={childFields}
          options={childOptions}
          fallbackTitle={fallbackTitle}
          allFields={allFields}
          statusField={statusField}
          rowField={rowField}
          borderField={borderField}
          classMap={classMap}
          peopleMap={peopleMap}
          titles={titles}
          draggable={canDrag}
          onClick={() => onChildClick?.(child)}
          onDoubleClick={
            onChildDoubleClick ? () => onChildDoubleClick(child) : undefined
          }
          children={childrenByParent?.[child.id] || []}
          childrenByParent={childrenByParent}
          depth={depth + 1}
          onChildClick={onChildClick}
          onChildDoubleClick={onChildDoubleClick}
          dragPreview={dragPreview}
          selectedObjectId={selectedObjectId}
        />
      </div>
    )
  }

  // Render children with a gap placeholder when the drag preview targets this card.
  // Mirrors renderCardsWithGap in board-column.tsx for top-level cards.
  const renderChildrenWithGap = () => {
    const list = childObjects || []
    const reorder = dragPreview?.childReorder
    const draggedId = dragPreview?.draggedId
    // During a child-reorder preview the dragged card is hidden from any current
    // parent; the target parent shows a gap at the drop position. Mirrors the
    // top-level cross-column pattern (card "disappears" from source).
    const filtered =
      reorder && draggedId ? list.filter((c) => c.id !== draggedId) : list
    const cards = filtered.map(renderChild)
    if (reorder && reorder.parentId === object.id) {
      const insertAt = Math.max(0, Math.min(filtered.length, reorder.rank - 1))
      cards.splice(
        insertAt,
        0,
        <div
          key={draggedId}
          data-card-id={draggedId}
          className='rounded-lg border-2 border-dashed border-primary/30 bg-primary/5'
          style={{ height: dragPreview!.cardHeight }}
        />
      )
    }
    return cards
  }

  return (
    // A plain container: a click or a drag anywhere on it acts on the item,
    // but the control a keyboard and a screen reader meet is the title, so
    // the menu button and the child cards sit beside a control, never in one.
    <Card
      className={cn(
        'group/card relative transition-[background-color,border-color,box-shadow,transform] duration-200',
        isNested
          ? 'bg-surface-1 p-1.5 md:p-1.5'
          : 'px-3 py-2.5 md:py-2.5 gap-2 hover:bg-surface-2 hover:shadow-md',
        'cursor-pointer active:scale-[0.99]',
        selected && 'ring-2 ring-primary'
      )}
      style={borderColor ? { borderColor: borderColor } : undefined}
      onClick={(e) => {
        e.stopPropagation()
        if (onDoubleClick) {
          if (clickTimer.current) clearTimeout(clickTimer.current)
          clickTimer.current = setTimeout(() => {
            clickTimer.current = null
            onClick?.()
          }, 200)
        } else {
          onClick?.()
        }
      }}
      onDoubleClick={
        onDoubleClick
          ? (e) => {
              e.stopPropagation()
              if (clickTimer.current) {
                clearTimeout(clickTimer.current)
                clickTimer.current = null
              }
              onDoubleClick()
            }
          : undefined
      }
      draggable={canDrag}
      onDragStart={
        canDrag
          ? (e) => {
              e.stopPropagation()
              e.dataTransfer.setData('text/plain', object.id)
              e.dataTransfer.setData(
                `application/x-mochi-class-${object.class}`,
                ''
              )
              e.dataTransfer.setData(`application/x-mochi-id-${object.id}`, '')
              e.dataTransfer.effectAllowed = 'move'
            }
          : undefined
      }
    >
      {/* Header row */}
      <div className='flex items-start gap-1.5'>
        {/* The card's control: Tab stops here, a screen reader hears the
            item's title, Enter or Space opens it, and the page's j/k keys
            move the focus here. Not a <button>: Firefox starts no drag from
            inside one, and the title is where a card is usually grabbed. A
            click reaches the card's own handler. */}
        <div
          role='button'
          tabIndex={0}
          data-card-focus=''
          className={cn(
            'font-medium leading-tight text-card-foreground flex-1 min-w-0 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring',
            isNested ? 'text-xs' : 'text-sm'
          )}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              e.stopPropagation()
              onClick?.()
            }
          }}
        >
          {title}
        </div>
        {(hasChildren || hasMenu) && (
          // One line of the title's own text tall, so the count and the menu
          // centre on the title's first line however many lines it wraps to.
          <div
            className={cn(
              'flex h-[1lh] shrink-0 items-center gap-1 leading-tight',
              isNested ? 'text-xs' : 'text-sm'
            )}
          >
            {hasChildren && (
              <span className='tabular-nums text-card-foreground'>
                {formatNumber(childObjects.length)}
              </span>
            )}
            {hasMenu && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type='button'
                    aria-label={t`More actions`}
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    className='shrink-0 rounded-sm p-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover/card:opacity-100 group-focus-within/card:opacity-100 [@media(hover:none)]:opacity-100'
                  >
                    <MoreHorizontal className='size-3.5' />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align='end'
                  onClick={(e) => e.stopPropagation()}
                >
                  <DropdownMenuLabel>{t`Move to`}</DropdownMenuLabel>
                  {moves.map((column) => (
                    <DropdownMenuItem
                      key={column.id || '__none__'}
                      onSelect={() => onMove(column.id)}
                    >
                      {column.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )}
      </div>

      {/* Body fields (top-level only) */}
      {hasBodyFields && (
        <div className='flex flex-col gap-1'>
          {cardFields.map((field) => renderField(field))}
        </div>
      )}

      {/* Nested children */}
      {/* data-children marks the list a drag places into by position. */}
      {hasChildren && (
        <div
          className='space-y-1.5 border-t pt-1.5'
          data-children={atDepthCap ? undefined : object.id}
        >
          {atDepthCap ? (
            <span className='text-[10px] text-muted-foreground'>
              <Plural
                value={countDeepChildren(object.id)}
                one='+# nested'
                other='+# nested'
              />
            </span>
          ) : (
            renderChildrenWithGap()
          )}
        </div>
      )}
    </Card>
  )
}
