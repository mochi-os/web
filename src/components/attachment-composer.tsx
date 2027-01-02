// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import {
  Fragment,
  useMemo,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { t } from '@lingui/core/macro'
import { Trans } from '@lingui/react/macro'
import type { UploadSlice } from '../lib/upload-slices'
import { Check, GripVertical, RotateCcw, X } from 'lucide-react'
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTile,
  AttachmentTitle,
} from './ui/attachment'
import { Button } from './ui/button'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from './ui/responsive-dialog'
import { Textarea } from './ui/textarea'
import { useDragReorder } from '../hooks/use-drag-reorder'
import { useFormat } from '../hooks/use-format'
import { getFileIcon, isMedia } from '../lib/attachment-utils'
import { isComposing } from '../lib/composing'
import { cn } from '../lib/utils'
import { AssetImage } from './asset-image'

/**
 * Longest caption the composer stages. Matches the bound the attachment library
 * holds peer captions to, so a local caption is not truncated on federation.
 */
const attachmentCaptionMaximum = 1000

/**
 * Lifecycle of a composer's files. On `error` they stay staged so the user can
 * retry.
 */
export type ComposerFileState = 'idle' | 'uploading' | 'error'

/**
 * One attachment being staged, normalised: the shared list renders this and
 * nothing else, and each app maps its own shape onto it. Anything translated
 * (`meta`, `badge`) is a node the app supplies, so this carries no copy.
 */
export interface ComposerItem {
  /** Stable across renders and reorders: React key and drag identity. */
  key: string
  name: string
  size: number
  /** MIME type, used to pick the icon when there is no preview. */
  type: string
  /** Already resolved by the caller, as the gallery resolves its URLs. */
  previewUrl?: string | null
  /** A video preview needs a <video>; an <img> renders nothing for one. */
  previewKind?: 'image' | 'video'
  /** Shown in the caption editor and, when set, as the second line. */
  caption?: string
  /** Second line. Defaults to the caption, then the formatted size. */
  meta?: ReactNode
  /** Small label over the preview, such as a translated "New" chip. */
  badge?: ReactNode
  /**
   * Appearance for this one attachment, overriding the list's. Appearance only:
   * whether the list reorders or removes is a property of the send.
   */
  state?: ComposerFileState
  /**
   * This file's own share of the send in flight. Per item because the list a
   * composer shows is not always the list it uploads; the caller lines the
   * slices up with the array that goes into the body.
   */
  progress?: UploadSlice
}

export interface AttachmentComposerProps {
  items: ComposerItem[]
  /**
   * `row` keeps one line that scrolls sideways; `grid` wraps onto as many rows
   * as it takes, so every attachment is on screen at once.
   */
  layout?: 'row' | 'grid'
  /**
   * `inline` is a small thumbnail beside the name. `tile` draws images and
   * video as square previews filling the grid's columns, and every other file
   * as a one-line row, two to a line where there is room: a document's icon
   * says nothing a row does not, and its name is what tells it apart.
   */
  preview?: 'inline' | 'tile'
  state?: ComposerFileState
  onRemove?: (index: number) => void
  /**
   * Supply to let the attachments be dragged into a different order.
   * Independent of `layout` and `preview`: reordering does not imply photo
   * tiles.
   */
  onReorder?: (from: number, to: number) => void
  /**
   * Draw images and video first and everything else after, the order
   * `AttachmentGallery` posts them in. Staged order is kept inside each block,
   * and a drag stays in the block it started in. Off by default.
   */
  groupMedia?: boolean
  /**
   * Names for the two blocks `groupMedia` draws, as app-supplied nodes so no
   * string lands in every app catalog. Without them a rule still separates
   * them.
   */
  blockLabels?: { media?: ReactNode; files?: ReactNode }
  /**
   * The app's own "add files" tile. Rendered as the last cell of the grid,
   * except in a grouped tile grid, where it closes the media block: the square
   * cells are its own shape, and after the rows it would sit alone on a line.
   */
  addSlot?: ReactNode
  /** Drawn before the first item, such as the map a post shows its photos after. */
  leadSlot?: ReactNode
  /** Offered when `state` is `error`. */
  onRetry?: () => void
  /**
   * Supply to let media attachments carry captions: draws the caption button on
   * every media tile and receives what was saved (empty string removes it).
   * Tile preview only.
   */
  onCaption?: (index: number, caption: string) => void
  className?: string
}

/**
 * The staged attachment list every composer shares. Renders nothing when
 * empty, so callers do not have to guard it.
 */
export function AttachmentComposer({
  items,
  layout = 'row',
  preview = 'inline',
  state = 'idle',
  onRemove,
  onReorder,
  groupMedia = false,
  blockLabels,
  addSlot,
  leadSlot,
  onRetry,
  onCaption,
  className,
}: AttachmentComposerProps) {
  const { formatFileSize } = useFormat()
  // A send in flight owns the order it is uploading; letting a drag race it
  // would change the list under the request that is already using it.
  const reorderable = Boolean(onReorder) && state !== 'uploading'
  // Staged index of the item whose caption is being edited, or null.
  const [captioning, setCaptioning] = useState<number | null>(null)

  // Indices into `items`, in the order they are drawn. Everything handed back
  // to the caller — a removal, a reorder — is translated through this, so the
  // array the caller holds stays the staged order and never becomes the drawn
  // one. Grouping is a way of showing that array, not a way of rewriting it.
  const order = useMemo(() => {
    const indices = items.map((_, index) => index)
    if (!groupMedia) return indices
    return [
      ...indices.filter((index) => isMedia(items[index].type)),
      ...indices.filter((index) => !isMedia(items[index].type)),
    ]
  }, [items, groupMedia])

  // Media takes the first `mediaCount` drawn positions, so a position says
  // which block it is in. Dragging a tile into the other block would land it at
  // that block's edge instead of under the pointer, so those slots refuse it.
  const mediaCount = items.filter((item) => isMedia(item.type)).length
  const sameBlock = (from: number, to: number) =>
    from < mediaCount === to < mediaCount

  const { draggingIndex, getGroupProps, getItemProps } = useDragReorder({
    count: items.length,
    enabled: reorderable,
    // The hook counts in drawn positions; the caller counts in staged ones.
    onMove: (from, to) => onReorder?.(order[from], order[to]),
    canMove: groupMedia ? sameBlock : undefined,
  })

  if (items.length === 0 && !addSlot && !leadSlot) return null

  const canDrag = reorderable && items.length > 1
  const removable = state !== 'uploading' && Boolean(onRemove)
  const dragClass = cn(
    'select-none',
    canDrag && 'cursor-grab active:cursor-grabbing'
  )

  /**
   * Arrow keys move the focused tile one place. Left and right only: the grid
   * wraps at a width nothing here knows, so up and down have no honest meaning.
   */
  const moveByKey = (position: number, delta: number) => {
    const to = position + delta
    if (to < 0 || to >= items.length) return
    if (groupMedia && !sameBlock(position, to)) return
    onReorder?.(order[position], order[to])
  }

  const keyProps = (position: number) =>
    canDrag
      ? {
          tabIndex: 0,
          onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
            const step =
              event.key === 'ArrowRight'
                ? 1
                : event.key === 'ArrowLeft'
                  ? -1
                  : 0
            if (step === 0) return
            event.preventDefault()
            // Read the direction off the tile rather than assuming: in an RTL
            // locale the tile to the visual right is the previous one.
            const rtl =
              getComputedStyle(event.currentTarget).direction === 'rtl'
            moveByKey(position, rtl ? -step : step)
          },
        }
      : {}

  // Where the add slot is drawn: before the first file in a grouped tile grid,
  // after everything otherwise.
  const addAt = preview === 'tile' && groupMedia ? mediaCount : items.length

  // The rule goes in front of the first file. `w-full` is what breaks the line
  // in a wrapping flex row; grid only, since in the scrolling row it would be a
  // gap as wide as the composer. An add tile closing an empty media block needs
  // it as much as a photo does, or the first row would share its line.
  const dividerAt =
    layout === 'grid' &&
    groupMedia &&
    mediaCount < items.length &&
    (mediaCount > 0 || (addAt === mediaCount && addSlot != null))
      ? mediaCount
      : -1

  // A tile's cell widths assume this gap; the group is the size container the
  // column count is read from.
  const groupClass = layout === 'grid' ? '@container w-full gap-2' : undefined

  return (
    <div className={cn('space-y-1', className)}>
      {blockLabels?.media && mediaCount > 0 && (
        <div className='text-muted-foreground text-[11px] font-medium'>
          {blockLabels.media}
        </div>
      )}
      <AttachmentGroup
        layout={layout}
        className={groupClass}
        {...getGroupProps()}
      >
        {leadSlot}
        {order.flatMap((index, position) => {
          const item = items[index]
          const FileIcon = getFileIcon(item.type)
          const itemState = item.state ?? state
          // Only the composer that is actually sending draws fills. Comment
          // trees hand one `useUploadProgress` to every box in the tree, so an
          // idle box holding staged files would otherwise render the sending
          // box's slices against its own list — the wrong files, filling.
          const slice = itemState === 'uploading' ? item.progress : undefined

          // Byte counts only while this file is on the wire; on a queued or
          // finished file they are noise. sentLabel/totalLabel match
          // `UploadProgress` so the two share one message.
          const sentLabel = formatFileSize(
            Math.round((slice?.fraction ?? 0) * item.size)
          )
          const totalLabel = formatFileSize(item.size)
          const bytes =
            slice?.state === 'uploading' ? (
              <Trans>
                {sentLabel} of {totalLabel}
              </Trans>
            ) : null
          const meta = bytes ?? item.meta ?? (item.caption || totalLabel)
          // A preview says which file it is, so its tile prints only what has
          // to be said: what the caller flagged, or the bytes on the wire. The
          // name, caption and size stay in its tooltip.
          const notice = bytes ?? item.meta

          const add =
            position === addAt ? (
              <Fragment key='add-slot'>{addSlot}</Fragment>
            ) : null

          const rule =
            position === dividerAt ? (
              <div
                key='block-rule'
                className='flex w-full items-center gap-2 pt-1'
              >
                {blockLabels?.files && (
                  <span className='text-muted-foreground text-[11px] font-medium'>
                    {blockLabels.files}
                  </span>
                )}
                <span aria-hidden className='bg-border h-px flex-1' />
              </div>
            ) : null

          if (preview === 'tile' && !isMedia(item.type)) {
            return [
              add,
              rule,
              <Attachment
                key={item.key}
                state={itemState}
                progress={slice}
                size='sm'
                title={item.name}
                {...getItemProps(position)}
                {...keyProps(position)}
                className={cn(
                  dragClass,
                  // Full width on a narrow composer, two to a line on a wider
                  // one, less half the grid's gap-2. Solid like the tiles
                  // beside it, where an inline chip is dashed while staged.
                  'w-full min-w-0 flex-nowrap data-[state=idle]:border-solid focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none @min-[28rem]:w-[calc(50%_-_var(--spacing))]',
                  draggingIndex === position &&
                    'ring-primary z-10 scale-[1.02] shadow-lg ring-2'
                )}
              >
                {canDrag && (
                  // The tiles' grip and position chip, for the same reason: the
                  // grab cursor is invisible on touch.
                  <span
                    aria-hidden
                    className='text-muted-foreground -me-1 flex shrink-0 items-center text-[11px] font-medium'
                  >
                    <GripVertical className='size-3' />
                    {position + 1}
                  </span>
                )}
                <AttachmentMedia variant='icon'>
                  <FileIcon />
                </AttachmentMedia>
                <AttachmentContent>
                  <AttachmentTitle>{item.name}</AttachmentTitle>
                  <AttachmentDescription>{meta}</AttachmentDescription>
                </AttachmentContent>
                {item.badge && <span className='shrink-0'>{item.badge}</span>}
                {removable && (
                  <AttachmentActions>
                    <AttachmentAction
                      onClick={() => onRemove?.(index)}
                      aria-label={t`Remove`}
                    >
                      <X className='size-4' />
                    </AttachmentAction>
                  </AttachmentActions>
                )}
              </Attachment>,
            ]
          }

          if (preview === 'tile') {
            return [
              add,
              rule,
              <AttachmentTile
                key={item.key}
                name={item.name}
                meta={meta}
                notice={notice}
                title={[item.name, item.caption, totalLabel]
                  .filter(Boolean)
                  .join('\n')}
                previewUrl={item.previewUrl}
                previewKind={item.previewKind}
                icon={<FileIcon />}
                badge={item.badge}
                state={itemState}
                progress={slice}
                dragging={draggingIndex === position}
                draggable={canDrag}
                position={canDrag ? position + 1 : undefined}
                aria-label={item.name}
                onRemove={removable ? () => onRemove?.(index) : undefined}
                removeLabel={t`Remove`}
                onCaption={
                  onCaption && isMedia(item.type) && state !== 'uploading'
                    ? () => setCaptioning(index)
                    : undefined
                }
                captionLabel={item.caption ? t`Edit caption` : t`Add caption`}
                captioned={Boolean(item.caption)}
                {...getItemProps(position)}
                {...keyProps(position)}
                className={dragClass}
              />,
            ]
          }

          return [
            add,
            rule,
            <Attachment
              key={item.key}
              state={itemState}
              progress={slice}
              size='sm'
              {...getItemProps(position)}
              className={cn(
                dragClass,
                draggingIndex === position &&
                  'ring-primary z-10 scale-105 shadow-lg ring-2'
              )}
            >
              <AttachmentMedia variant={item.previewUrl ? 'image' : 'icon'}>
                {item.previewUrl && item.previewKind === 'video' ? (
                  <video
                    src={item.previewUrl}
                    muted
                    playsInline
                    draggable={false}
                  />
                ) : item.previewUrl ? (
                  <AssetImage
                    src={item.previewUrl}
                    alt={item.name}
                    draggable={false}
                  />
                ) : (
                  <FileIcon />
                )}
              </AttachmentMedia>
              <AttachmentContent>
                <AttachmentTitle>{item.name}</AttachmentTitle>
                <AttachmentDescription>{meta}</AttachmentDescription>
              </AttachmentContent>
              {removable && (
                <AttachmentActions>
                  <AttachmentAction
                    onClick={() => onRemove?.(index)}
                    aria-label={t`Remove`}
                  >
                    <X className='size-4' />
                  </AttachmentAction>
                </AttachmentActions>
              )}
            </Attachment>,
          ]
        })}
        {addAt >= items.length && addSlot}
      </AttachmentGroup>
      {state === 'error' && onRetry && (
        <button
          type='button'
          onClick={onRetry}
          className='text-destructive hover:bg-destructive/10 inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs transition-colors active:translate-y-px'
        >
          <RotateCcw className='size-3' />
          <Trans>Retry</Trans>
        </button>
      )}
      {captioning != null && items[captioning] && (
        <AttachmentCaptionDialog
          item={items[captioning]}
          onSave={(caption) => {
            onCaption?.(captioning, caption)
            setCaptioning(null)
          }}
          onClose={() => setCaptioning(null)}
        />
      )}
    </div>
  )
}

/**
 * Caption editor for one media attachment; saving an empty text removes the
 * caption. Opened by the composer for staged files, and directly by managers of
 * saved attachments with an item built from the saved row.
 */
export function AttachmentCaptionDialog({
  item,
  onSave,
  onClose,
}: {
  item: Pick<ComposerItem, 'name' | 'caption' | 'previewUrl' | 'previewKind'>
  onSave: (caption: string) => void
  onClose: () => void
}) {
  const [value, setValue] = useState(item.caption ?? '')

  return (
    <ResponsiveDialog open onOpenChange={(open) => !open && onClose()}>
      <ResponsiveDialogContent className='sm:max-w-md'>
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>
            <Trans>Caption</Trans>
          </ResponsiveDialogTitle>
        </ResponsiveDialogHeader>
        <div className='space-y-3'>
          {item.previewUrl && (
            <div className='bg-muted flex max-h-[40vh] items-center justify-center overflow-hidden rounded-[8px]'>
              {item.previewKind === 'video' ? (
                <video
                  src={item.previewUrl}
                  muted
                  playsInline
                  className='max-h-[40vh] max-w-full object-contain'
                />
              ) : (
                <AssetImage
                  src={item.previewUrl}
                  alt={item.name}
                  className='max-h-[40vh] max-w-full object-contain'
                />
              )}
            </div>
          )}
          <Textarea
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              // Captions are a line or two; Enter saves, Shift+Enter breaks.
              // An Enter confirming an input method's candidate is its own.
              if (
                event.key === 'Enter' &&
                !event.shiftKey &&
                !isComposing(event)
              ) {
                event.preventDefault()
                onSave(value.trim())
              }
            }}
            maxLength={attachmentCaptionMaximum}
            rows={2}
            autoFocus
            aria-label={t`Caption`}
          />
        </div>
        <ResponsiveDialogFooter className='gap-2 pt-2'>
          <Button type='button' variant='outline' onClick={onClose}>
            <Trans>Cancel</Trans>
          </Button>
          <Button type='button' onClick={() => onSave(value.trim())}>
            <Check className='size-4' />
            <Trans>Save</Trans>
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
