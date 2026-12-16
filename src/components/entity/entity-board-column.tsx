// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// One board column, shared by crm and projects. Drag state is held in refs and
// applied with direct DOM writes rather than React state: a dragover fires on
// every mouse move, and re-rendering a column of cards each time drops frames.

import { useState, useRef, useEffect, useCallback } from 'react'
import { Plural, Trans } from '@lingui/react/macro'
import { t } from '@lingui/core/macro'
import { cn } from '../../lib/utils'
import { isUnder } from '../../lib/entity-tree'
import { ConfirmDialog } from '../confirm-dialog'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogFooter,
} from '../ui/responsive-dialog'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { ENTITY_LIMIT } from '../../lib/entity-api'
import { Label } from '../ui/label'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '../ui/tooltip'
import {
  ArrowLeftToLine,
  Inbox,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import { EntityBoardCard } from './entity-board-card'
import {
  entityBoardDropTarget,
  entityBoardSlot,
  entityBoardTopAllowed,
  type EntityBoardDrop,
  type EntityBoardDropTarget,
} from './entity-board-drop'
import type {
  EntityClass,
  EntityDragPreview,
  EntityField,
  EntityFieldOption,
  EntityObject,
  EntityPlace,
} from '../../types/entity-object'

export interface EntityBoardColumnRow<TObject extends EntityObject> {
  id: string
  label: string
  colour?: string
  objects: TObject[]
}

export interface EntityBoardColumnProps<TObject extends EntityObject> {
  id: string
  name: string
  colour?: string
  /** CRM or project id; drives the avatar asset URLs. */
  containerId?: string
  /** Title shown when the class has no title field, or it is empty. */
  fallbackTitle: (object: TObject) => string
  objects: TObject[]
  fields: EntityField[]
  options: Record<string, EntityFieldOption[]>
  objectMap: Record<string, TObject>
  allFields?: Record<string, EntityField[]>
  statusField?: string
  rowField?: string
  borderField?: string
  classMap?: Record<string, EntityClass>
  peopleMap?: Record<string, string>
  /** The board's objects' titles by id, naming an object field's value. */
  titles?: ReadonlyMap<string, string>
  childrenByParent?: Record<string, TObject[]>
  hierarchy?: Record<string, string[]>
  onCardClick?: (object: TObject) => void
  onCardDoubleClick?: (object: TObject) => void
  onCreateClick?: () => void
  onCreateInRow?: (rowId: string) => void
  onDrop?: (objectId: string, columnId: string, drop: EntityBoardDrop) => void
  onDragPreview?: (preview: EntityDragPreview | null) => void
  dragPreview?: EntityDragPreview | null
  onRenameColumn?: (newName: string) => Promise<void>
  onDeleteColumn?: () => Promise<void>
  isReordering?: boolean
  isDragging?: boolean
  hideHeader?: boolean
  rows?: EntityBoardColumnRow<TObject>[]
  preview?: boolean
  /** Shown as a narrow strip with its name and count. */
  collapsed?: boolean
  /** Swimlane rows folded to a single line: their cells show no cards. */
  collapsedRows?: string[]
  /** Collapsing is offered only when this and the labels are both passed. */
  onToggleCollapsed?: () => void
  collapseLabels?: EntityBoardCollapseLabels
  /** The object the page's j/k keys have selected. */
  selectedObjectId?: string | null
  /**
   * How many of the container's objects hold this column's value, whatever
   * is filtered out or drawn inside a parent elsewhere. Delete is offered
   * only while none does.
   */
  held?: number
  /**
   * The other columns a card here may move to from its menu, with no drag:
   * the keyboard's way, and a touch screen's.
   */
  moves?: { id: string; name: string }[]
}

/** Accessible names for the collapse control, from each app's own catalog. */
export interface EntityBoardCollapseLabels {
  collapse: (columnName: string) => string
  expand: (columnName: string) => string
}

export function EntityBoardColumn<TObject extends EntityObject>({
  id,
  name,
  colour,
  containerId,
  fallbackTitle,
  objects,
  fields,
  options,
  objectMap,
  allFields,
  statusField,
  rowField,
  borderField,
  classMap,
  peopleMap,
  titles,
  childrenByParent,
  hierarchy,
  onCardClick,
  onCardDoubleClick,
  onCreateClick,
  onCreateInRow,
  onDrop,
  onDragPreview,
  dragPreview,
  onRenameColumn,
  onDeleteColumn,
  isReordering,
  isDragging,
  hideHeader,
  rows,
  preview,
  collapsed,
  collapsedRows,
  onToggleCollapsed,
  collapseLabels,
  selectedObjectId,
  moves,
  held,
}: EntityBoardColumnProps<TObject>) {
  const [showRenameDialog, setShowRenameDialog] = useState(false)
  const [newName, setNewName] = useState(name)
  const [isRenaming, setIsRenaming] = useState(false)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)

  // Total object count across rows (or flat objects)
  const totalCount = rows
    ? rows.reduce((sum, r) => sum + r.objects.length, 0)
    : objects.length
  // Whether the column's value is held by no object at all, which is what
  // deleting the column asks: the cards drawn here leave out every object
  // the search, the Watched filter or the view's classes hide, and children
  // drawn inside parents in other columns. The page's count where it gives
  // one, else the cards drawn.
  const unused = (held ?? totalCount) === 0

  // Drag state managed via refs + direct DOM manipulation to avoid re-renders
  const columnRef = useRef<HTMLDivElement>(null)
  const cardsContainerRef = useRef<HTMLDivElement>(null)
  const dropIndexRef = useRef(0)
  const dropPlaceRef = useRef<EntityPlace>({})
  // The swimlane row aimed at; none leaves the card in its own row.
  const dropRowRef = useRef<string | undefined>(undefined)
  const rowsRef = useRef(rows)
  rowsRef.current = rows
  const objectsRef = useRef(objects)
  objectsRef.current = objects
  const collapsedRef = useRef(false)
  const collapsedRowsRef = useRef(collapsedRows)
  collapsedRowsRef.current = collapsedRows
  const isDragOverRef = useRef(false)
  const safetyTimeoutRef = useRef<ReturnType<typeof setTimeout>>(undefined)
  const dropModeRef = useRef<'between' | 'on'>('between')
  const dropTargetCardRef = useRef<string>('')
  const childReorderRef = useRef<{
    parentId: string
    rank: number
    place: EntityPlace
  } | null>(null)
  const objectMapRef = useRef(objectMap)
  objectMapRef.current = objectMap
  const hierarchyRef = useRef(hierarchy)
  hierarchyRef.current = hierarchy
  const allFieldsRef = useRef(allFields)
  allFieldsRef.current = allFields
  const dragSourceRef = useRef<{
    id: string
    column: string
    row: string
    height: number
  } | null>(null)
  const onDragPreviewRef = useRef(onDragPreview)
  onDragPreviewRef.current = onDragPreview

  useEffect(() => {
    // Reset this column's drag source only. Preview teardown is
    // board-container's and is data-driven; clearing it on dragend reveals the
    // card in its source column for a frame before the move applies.
    const onDragEnd = () => {
      dragSourceRef.current = null
    }
    document.addEventListener('dragend', onDragEnd)
    return () => {
      clearTimeout(safetyTimeoutRef.current)
      document.removeEventListener('dragend', onDragEnd)
    }
  }, [])

  // Clear all drop-target highlights from card elements
  const clearDropTargetHighlights = useCallback(() => {
    columnRef.current?.querySelectorAll('[data-drop-target]').forEach((el) => {
      el.removeAttribute('data-drop-target')
    })
  }, [])

  const clearDragState = useCallback(() => {
    isDragOverRef.current = false
    dropModeRef.current = 'between'
    dropTargetCardRef.current = ''
    // Nothing of this drag's aim may carry into the next: a drop the next
    // drag does not aim would send this one's neighbour and row.
    dropIndexRef.current = 0
    dropPlaceRef.current = {}
    dropRowRef.current = undefined
    childReorderRef.current = null
    dragSourceRef.current = null
    columnRef.current?.removeAttribute('data-drag-over')
    clearDropTargetHighlights()
    clearTimeout(safetyTimeoutRef.current)
  }, [clearDropTargetHighlights])

  const handleDragEnter = useCallback(
    (e: React.DragEvent) => {
      if (isReordering) return
      e.preventDefault()
    },
    [isReordering]
  )

  const handleDragOver = useCallback(
    (e: React.DragEvent) => {
      if (isReordering) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'

      // Show column highlight via data attribute (CSS handles styling)
      if (!isDragOverRef.current) {
        isDragOverRef.current = true
        columnRef.current?.setAttribute('data-drag-over', '')
      }

      // Safety net: clear if dragover stops firing
      clearTimeout(safetyTimeoutRef.current)
      safetyTimeoutRef.current = setTimeout(clearDragState, 500)

      const mouseY = e.clientY
      const om = objectMapRef.current
      const hr = hierarchyRef.current
      let draggedId = ''
      let draggedClass = ''
      for (const t of e.dataTransfer.types) {
        if (t.startsWith('application/x-mochi-class-'))
          draggedClass = t.slice(26)
        else if (t.startsWith('application/x-mochi-id-'))
          draggedId = t.slice(23)
      }
      const draggedObj = draggedId ? om[draggedId] : undefined

      // Capture drag source info on first dragover if not yet set
      if (draggedId && !dragSourceRef.current) {
        const draggedObjData = om[draggedId]
        if (draggedObjData) {
          const sourceStatus = draggedObjData.values[statusField || ''] || ''
          // The row the card is drawn in: its own, or the one for no value
          // when no row is drawn for its value.
          const lane = rowField ? draggedObjData.values[rowField] || '' : ''
          const sourceRow = rowsRef.current?.some((row) => row.id === lane)
            ? lane
            : ''
          // Measure card height from the DOM
          const cardEl =
            columnRef.current?.querySelector(
              `[data-card-id="${CSS.escape(draggedId)}"]`
            ) ||
            document.querySelector(`[data-card-id="${CSS.escape(draggedId)}"]`)
          const height = cardEl ? cardEl.getBoundingClientRect().height : 60
          dragSourceRef.current = {
            id: draggedId,
            column: sourceStatus,
            row: sourceRow,
            height,
          }
        }
      }

      const canParent = (parentClass: string) => {
        if (!draggedClass || !hr) return true
        return hr[draggedClass]?.includes(parentClass) ?? true
      }
      const isAncestor = (objId: string, ancestorId: string) =>
        isUnder((id) => om[id]?.parent, objId, ancestorId)
      // Whether a card may take the dragged object as its child
      const accepts = (cardId: string) => {
        const card = om[cardId]
        return (
          !!card &&
          cardId !== draggedId &&
          canParent(card.class) &&
          (!draggedId || !isAncestor(cardId, draggedId))
        )
      }

      // Where the pointer aims: see entityBoardDropTarget. A drag over a text
      // node has no element to start from.
      const target = e.target
      const drop: EntityBoardDropTarget =
        target instanceof Element
          ? entityBoardDropTarget(
              target,
              mouseY,
              draggedId,
              draggedObj?.parent,
              accepts
            )
          : { kind: 'top' }

      // The slot among a list of cards: its index for the gap, and the cards
      // either side for the move.
      const aim = (cards: Iterable<Element>) => {
        const slot = entityBoardSlot(cards, mouseY, draggedId)
        dropIndexRef.current = slot.index
        dropPlaceRef.current = slot.place
      }
      // A list that shows no cards to aim at takes a drop at its end, after
      // its last card.
      const end = (list: TObject[]) => {
        const others = list.filter((o) => o.id !== draggedId)
        dropIndexRef.current = list.length
        dropPlaceRef.current = others.length
          ? { after: others[others.length - 1].id }
          : {}
      }

      if (collapsedRef.current) {
        // A collapsed column shows no cards or rows to aim at, so a drop lands
        // at the end of the card's own row, which it keeps.
        const row = dragSourceRef.current?.row ?? ''
        dropRowRef.current = row
        end(
          rowsRef.current
            ? (rowsRef.current.find((r) => r.id === row)?.objects ?? [])
            : objectsRef.current
        )
      } else if (rowsRef.current && columnRef.current) {
        // The row under the pointer: the first whose bottom is not above it,
        // so a pointer over the column's header, above every row, aims at
        // the top of the first.
        const sections = columnRef.current.querySelectorAll('[data-row-id]')
        for (const section of sections) {
          if (mouseY <= section.getBoundingClientRect().bottom) {
            const rowId = section.getAttribute('data-row-id') || ''
            dropRowRef.current = rowId
            if (collapsedRowsRef.current?.includes(rowId)) {
              end(rowsRef.current.find((r) => r.id === rowId)?.objects ?? [])
            } else {
              aim(section.querySelectorAll(':scope > [data-card-id]'))
            }
            break
          }
        }
      } else if (cardsContainerRef.current) {
        aim(
          cardsContainerRef.current.querySelectorAll(':scope > [data-card-id]')
        )
      }

      // Visual feedback
      clearDropTargetHighlights()

      const source = dragSourceRef.current
      const child = !!(draggedObj?.parent && om[draggedObj.parent])
      const topAllowed = entityBoardTopAllowed(
        { fields: allFieldsRef.current || {}, hierarchy: hr || {} },
        draggedObj?.class || draggedClass,
        child,
        statusField || '',
        id
      )

      if (drop.kind === 'on') {
        dropModeRef.current = 'on'
        dropTargetCardRef.current = drop.id
        childReorderRef.current = null
        drop.card.setAttribute('data-drop-target', '')
        // Send preview for drop-on-card mode
        if (onDragPreviewRef.current && source) {
          onDragPreviewRef.current({
            draggedId,
            sourceColumn: source.column,
            sourceRow: source.row,
            targetColumn: id,
            targetRow: dropRowRef.current ?? source.row,
            targetIndex: dropIndexRef.current,
            mode: 'on',
            dropOnCardId: drop.id,
            cardHeight: source.height,
          })
        }
      } else if (drop.kind === 'sibling') {
        dropModeRef.current = 'between'
        dropTargetCardRef.current = ''
        childReorderRef.current = {
          parentId: drop.parent,
          rank: drop.rank,
          place: drop.place,
        }

        // Gap placeholder in BoardCard's children list provides visual feedback
        // Send preview for sibling reorder
        if (onDragPreviewRef.current && source) {
          onDragPreviewRef.current({
            draggedId,
            sourceColumn: source.column,
            sourceRow: source.row,
            targetColumn: id,
            targetRow: dropRowRef.current ?? source.row,
            targetIndex: dropIndexRef.current,
            mode: 'between',
            cardHeight: source.height,
            childReorder: { parentId: drop.parent, rank: drop.rank },
          })
        }
      } else if (topAllowed) {
        dropModeRef.current = 'between'
        dropTargetCardRef.current = ''
        childReorderRef.current = null
        // Send preview for between-cards mode
        if (onDragPreviewRef.current && source) {
          onDragPreviewRef.current({
            draggedId,
            sourceColumn: source.column,
            sourceRow: source.row,
            targetColumn: id,
            targetRow: dropRowRef.current ?? source.row,
            targetIndex: dropIndexRef.current,
            mode: 'between',
            cardHeight: source.height,
          })
        }
      } else {
        // Nowhere here can take this drag: take down the last gap and show the
        // drop is refused, rather than leave a gap up over a drop that does
        // nothing. entityBoardDropAction refuses the drop itself.
        dropModeRef.current = 'between'
        dropTargetCardRef.current = ''
        childReorderRef.current = null
        e.dataTransfer.dropEffect = 'none'
        onDragPreviewRef.current?.(null)
      }
    },
    [
      isReordering,
      id,
      statusField,
      rowField,
      clearDragState,
      clearDropTargetHighlights,
    ]
  )

  const handleDragLeave = useCallback(
    (e: React.DragEvent) => {
      if (isReordering) return
      const relatedTarget = e.relatedTarget as Node | null
      // Only clear if relatedTarget is definitively outside the column.
      // Null relatedTarget (common when crossing nested element boundaries)
      // is handled by the safety timeout instead.
      if (relatedTarget && !columnRef.current?.contains(relatedTarget)) {
        clearDragState()
      }
    },
    [isReordering, clearDragState]
  )

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      const childReorder = childReorderRef.current
      const drop: EntityBoardDrop = {
        place: childReorder ? childReorder.place : dropPlaceRef.current,
        row: rowsRef.current ? dropRowRef.current : undefined,
        on:
          dropModeRef.current === 'on' ? dropTargetCardRef.current : undefined,
        parent: childReorder?.parentId,
      }
      clearDragState()
      const objectId = e.dataTransfer.getData('text/plain')
      if (objectId && onDrop) onDrop(objectId, id, drop)
      // Do NOT clear the preview here: the optimistic move's data lands a render
      // later, so clearing now reveals the card in its source column for that
      // gap. board-container tears it down when the data lands, or on a cancelled
      // drag.
    },
    [id, onDrop, clearDragState]
  )

  // Render a gap placeholder where the dragged card will land.
  // For same-column moves, include data-card-id so entityBoardSlot skips it.
  const renderGap = (height: number, cardId?: string) => (
    <div
      key={cardId || '__drag-gap__'}
      data-card-id={cardId}
      className='rounded-lg border-2 border-dashed border-primary/30 bg-primary/5 transition-all duration-150'
      style={{ height }}
    />
  )

  // Render a single card with its children
  const renderCard = (object: TObject) => (
    <div
      key={object.id}
      data-card-id={object.id}
      className='rounded-lg transition-shadow data-drop-target:ring-2 data-drop-target:ring-primary'
    >
      <EntityBoardCard
        containerId={containerId}
        fallbackTitle={fallbackTitle}
        object={object}
        fields={fields}
        options={options}
        allFields={allFields}
        statusField={statusField}
        rowField={rowField}
        borderField={borderField}
        classMap={classMap}
        peopleMap={peopleMap}
        titles={titles}
        draggable={!!onDrop}
        onClick={() => onCardClick?.(object)}
        onDoubleClick={
          onCardDoubleClick ? () => onCardDoubleClick(object) : undefined
        }
        children={childrenByParent?.[object.id] || []}
        childrenByParent={childrenByParent}
        onChildClick={onCardClick}
        onChildDoubleClick={onCardDoubleClick}
        dragPreview={dragPreview}
        selectedObjectId={selectedObjectId}
        moves={onDrop && !preview ? moves : undefined}
        // Into the other column as a drop at its end would put it, keeping
        // its swimlane.
        onMove={(columnId) => onDrop?.(object.id, columnId, { place: {} })}
      />
    </div>
  )

  // Render cards for a list, inserting gap placeholder at the preview target index
  const renderCardsWithGap = (cardObjects: TObject[], rowId?: string) => {
    const preview = dragPreview
    const showGap =
      preview &&
      preview.mode === 'between' &&
      !preview.childReorder &&
      preview.targetColumn === id &&
      (rowId !== undefined ? preview.targetRow === rowId : !rows)
    if (!showGap) return cardObjects.map((obj) => renderCard(obj))

    const sameColumn = preview.sourceColumn === preview.targetColumn
    if (sameColumn) {
      // Same-column: remove card from list, insert gap with data-card-id at target.
      // The gap has data-card-id so entityBoardSlot will skip it, keeping
      // index calculations consistent between the first and subsequent dragover events.
      const filtered = cardObjects.filter((o) => o.id !== preview.draggedId)
      const cards = filtered.map((obj) => renderCard(obj))
      cards.splice(
        preview.targetIndex,
        0,
        renderGap(preview.cardHeight, preview.draggedId)
      )
      return cards
    } else {
      // Cross-column: card already removed by applyPreviewToList, just insert gap
      const cards = cardObjects.map((obj) => renderCard(obj))
      cards.splice(preview.targetIndex, 0, renderGap(preview.cardHeight))
      return cards
    }
  }

  const canCollapse =
    !preview && !isReordering && !!onToggleCollapsed && !!collapseLabels
  collapsedRef.current = !!collapsed && canCollapse

  if (collapsed && canCollapse) {
    return (
      <div
        ref={columnRef}
        // On a swimlane board the strip runs down through every row.
        className={cn(
          'flex h-full w-10 shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-surface-1 transition-colors data-drag-over:border-primary data-drag-over:bg-primary/5',
          rows && 'row-span-full'
        )}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <button
          type='button'
          onClick={onToggleCollapsed}
          aria-expanded={false}
          aria-label={collapseLabels.expand(name)}
          className='flex flex-1 flex-col items-center gap-2 bg-primary/10 py-3 text-primary transition-colors hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset'
        >
          {colour && (
            <span
              className='size-3 shrink-0 rounded-full'
              style={{ backgroundColor: colour }}
            />
          )}
          <span className='text-sm font-medium [writing-mode:vertical-rl]'>
            {name}
          </span>
          <span className='text-xs tabular-nums text-muted-foreground'>
            {totalCount}
          </span>
        </button>
      </div>
    )
  }

  return (
    <div
      ref={columnRef}
      className={cn(
        'rounded-lg',
        rows
          ? 'grid grid-rows-subgrid row-span-full'
          : 'flex flex-col w-72 shrink-0 h-full',
        'bg-surface-1 overflow-hidden border border-border transition-colors',
        'data-drag-over:border-primary data-drag-over:bg-primary/5',
        isReordering && !isDragging && 'border-dashed border-border-strong',
        isDragging && 'border-primary border-2 bg-background shadow-lg'
      )}
      onDragStart={!onDrop || preview ? (e) => e.preventDefault() : undefined}
      onDragEnter={isReordering || preview ? undefined : handleDragEnter}
      onDragOver={isReordering || preview ? undefined : handleDragOver}
      onDragLeave={isReordering || preview ? undefined : handleDragLeave}
      onDrop={isReordering || preview ? undefined : handleDrop}
    >
      {/* Column header */}
      <div
        className='group/column flex items-center justify-between px-3 py-2 border-b cursor-pointer bg-primary/10 text-primary'
        onDoubleClick={
          preview
            ? undefined
            : (e) => {
                if (!(e.target as HTMLElement).closest('[data-column-menu]')) {
                  onCreateClick?.()
                }
              }
        }
      >
        <div className='flex items-center gap-2'>
          {colour && (
            <div
              className='w-3 h-3 rounded-full'
              style={{ backgroundColor: colour }}
            />
          )}
          <TooltipProvider delayDuration={0}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className='flex items-baseline gap-2'>
                  <span className='font-medium text-sm'>{name}</span>
                  <span className='text-xs tabular-nums text-muted-foreground'>
                    {totalCount}
                  </span>
                </span>
              </TooltipTrigger>
              <TooltipContent>
                <Plural value={totalCount} one='# item' other='# items' />
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
        <div className='flex items-center gap-1'>
          {canCollapse && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type='button'
                  data-column-menu
                  onClick={onToggleCollapsed}
                  aria-expanded
                  aria-label={collapseLabels.collapse(name)}
                  // Shown on hover, and always on touch screens and keyboard
                  // focus, where there is no hover to reveal it.
                  className='rounded p-1 opacity-0 transition-[opacity,background-color] group-hover/column:opacity-100 hover:bg-hover focus-visible:opacity-100 active:bg-interactive-active [@media(hover:none)]:opacity-100'
                >
                  <ArrowLeftToLine className='size-4 text-muted-foreground rtl:-scale-x-100' />
                </button>
              </TooltipTrigger>
              <TooltipContent>{collapseLabels.collapse(name)}</TooltipContent>
            </Tooltip>
          )}
          {!isReordering &&
            (preview ||
              onCreateClick ||
              onRenameColumn ||
              (unused && onDeleteColumn)) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type='button'
                    data-column-menu
                    aria-label={t`Column actions`}
                    className='rounded p-1 transition-colors hover:bg-hover active:bg-interactive-active'
                  >
                    <MoreHorizontal className='size-4 text-muted-foreground' />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align='end'>
                  {(onCreateClick || preview) && (
                    <DropdownMenuItem
                      onClick={preview ? undefined : onCreateClick}
                    >
                      <Plus className='size-4 me-2' />
                      <Trans>Create</Trans>
                    </DropdownMenuItem>
                  )}
                  {(onRenameColumn || preview) && (
                    <DropdownMenuItem
                      onClick={
                        preview
                          ? undefined
                          : () => {
                              setNewName(name)
                              setShowRenameDialog(true)
                            }
                      }
                    >
                      <Pencil className='size-4 me-2' />
                      <Trans>Rename</Trans>
                    </DropdownMenuItem>
                  )}
                  {unused && (onDeleteColumn || preview) && (
                    <DropdownMenuItem
                      onClick={
                        preview ? undefined : () => setShowDeleteDialog(true)
                      }
                    >
                      <Trash2 className='size-4 me-2' />
                      <Trans>Delete</Trans>
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
        </div>
      </div>

      <ResponsiveDialog
        open={showRenameDialog}
        onOpenChange={setShowRenameDialog}
      >
        <ResponsiveDialogContent>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              if (!newName.trim() || newName.trim() === name) {
                setShowRenameDialog(false)
                return
              }
              setIsRenaming(true)
              try {
                await onRenameColumn?.(newName.trim())
                setShowRenameDialog(false)
              } finally {
                setIsRenaming(false)
              }
            }}
          >
            <ResponsiveDialogHeader>
              <ResponsiveDialogTitle>
                <Trans>Rename column</Trans>
              </ResponsiveDialogTitle>
              <ResponsiveDialogDescription className='sr-only'>
                <Trans>Rename this board column</Trans>
              </ResponsiveDialogDescription>
            </ResponsiveDialogHeader>
            <div className='py-4 space-y-2'>
              <Label htmlFor='column-name'>
                <Trans>Name</Trans>
              </Label>
              <Input
                id='column-name'
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                maxLength={ENTITY_LIMIT.name}
                autoFocus
              />
            </div>
            <ResponsiveDialogFooter>
              <Button
                type='button'
                variant='outline'
                onClick={() => setShowRenameDialog(false)}
              >
                <Trans>Cancel</Trans>
              </Button>
              <Button
                type='submit'
                disabled={!newName.trim()}
                loading={isRenaming}
                icon={<Pencil className='size-4' />}
              >
                <Trans>Rename</Trans>
              </Button>
            </ResponsiveDialogFooter>
          </form>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      <ConfirmDialog
        open={showDeleteDialog}
        onOpenChange={setShowDeleteDialog}
        title={t`Delete column`}
        desc={t`Are you sure you want to delete the "${name}" column? This cannot be undone.`}
        confirmText={t`Delete`}
        icon={<Trash2 className='size-4' />}
        destructive
        isLoading={isDeleting}
        handleConfirm={async () => {
          if (!unused) {
            setShowDeleteDialog(false)
            return
          }
          setIsDeleting(true)
          try {
            await onDeleteColumn?.()
            setShowDeleteDialog(false)
          } finally {
            setIsDeleting(false)
          }
        }}
      />

      {/* Cards */}
      {rows ? (
        rows.map((row, index) => (
          <div
            key={row.id}
            data-row-id={row.id}
            className={cn(
              'p-2 space-y-2 min-h-0 overflow-y-auto',
              index < rows.length - 1 && 'border-b'
            )}
            onDoubleClick={
              onCreateInRow && !preview && !collapsedRows?.includes(row.id)
                ? (e) => {
                    if (
                      e.target === e.currentTarget ||
                      (e.target as HTMLElement).closest('[data-card-id]') ===
                        null
                    ) {
                      onCreateInRow(row.id)
                    }
                  }
                : undefined
            }
          >
            {!collapsedRows?.includes(row.id) &&
              renderCardsWithGap(row.objects, row.id)}
          </div>
        ))
      ) : (
        <div
          ref={cardsContainerRef}
          className='p-2 space-y-2 flex-1 min-h-0 overflow-y-auto relative'
          onDoubleClick={
            preview
              ? undefined
              : (e) => {
                  if (
                    e.target === e.currentTarget ||
                    (e.target as HTMLElement).closest('[data-card-id]') === null
                  ) {
                    onCreateClick?.()
                  }
                }
          }
        >
          {renderCardsWithGap(objects)}

          {totalCount === 0 && !hideHeader && (
            <div className='flex flex-col items-center justify-center py-8 gap-2'>
              <Inbox className='size-8 text-muted-foreground/30' />
              {(onCreateClick || preview) && (
                <button
                  type='button'
                  onClick={preview ? undefined : onCreateClick}
                  className='text-xs text-muted-foreground hover:text-foreground flex items-center gap-1'
                >
                  <Plus className='size-3' />
                  <Trans>Create</Trans>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
