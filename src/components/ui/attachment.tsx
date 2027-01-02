// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { Slot } from '@radix-ui/react-slot'
import { Captions, GripVertical, Plus, X } from 'lucide-react'

import { cn } from '../../lib/utils'
import { AssetImage } from '../asset-image'
import type { UploadSlice } from '../../lib/upload-slices'
import { Button } from './button'

/**
 * Fill for one attachment's own bytes along the bottom edge of its parent.
 * Decorative on purpose: ten progressbar roles would bury the byte counts
 * beside it. Timing matches the aggregate bar in `upload-progress.tsx`.
 */
function AttachmentProgress({
  fraction,
  className,
}: {
  fraction: number
  className?: string
}) {
  const percent = Math.min(Math.max(fraction, 0), 1) * 100
  return (
    <div
      aria-hidden
      data-slot='attachment-progress'
      className={cn(
        'bg-foreground/15 absolute inset-x-0 bottom-0 h-1 overflow-hidden rounded-b-[inherit]',
        className
      )}
    >
      <div
        className='bg-primary h-full transition-[width] duration-300'
        style={{ width: `${percent}%` }}
      />
    </div>
  )
}

const attachmentVariants = cva(
  'group/attachment relative flex w-fit max-w-full min-w-0 shrink-0 flex-wrap rounded-xl border bg-card text-card-foreground transition-colors focus-within:ring-1 focus-within:ring-ring/50 has-[>a,>button]:hover:bg-muted/50 data-[state=error]:border-destructive/30 data-[state=idle]:border-dashed',
  {
    variants: {
      size: {
        default:
          'gap-2 text-sm has-data-[slot=attachment-content]:px-2.5 has-data-[slot=attachment-content]:py-2 has-data-[slot=attachment-media]:p-2',
        sm: 'gap-2.5 text-xs has-data-[slot=attachment-content]:px-2 has-data-[slot=attachment-content]:py-1.5 has-data-[slot=attachment-media]:p-1.5',
        xs: 'gap-1.5 rounded-lg text-xs has-data-[slot=attachment-content]:px-1.5 has-data-[slot=attachment-content]:py-1 has-data-[slot=attachment-media]:p-1',
      },
      orientation: {
        horizontal: 'min-w-40 items-center',
        vertical: 'w-24 flex-col has-data-[slot=attachment-content]:w-30',
      },
    },
  }
)

function Attachment({
  className,
  state = 'done',
  size = 'default',
  orientation = 'horizontal',
  progress,
  children,
  ...props
}: React.ComponentProps<'div'> &
  VariantProps<typeof attachmentVariants> & {
    state?: 'idle' | 'uploading' | 'processing' | 'error' | 'done'
    /** This file's own share of an upload in flight. */
    progress?: UploadSlice | null
  }) {
  return (
    <div
      data-slot='attachment'
      data-state={state}
      data-size={size}
      data-orientation={orientation}
      className={cn(attachmentVariants({ size, orientation }), className)}
      {...props}
    >
      {children}
      {progress && <AttachmentProgress fraction={progress.fraction} />}
    </div>
  )
}

const attachmentMediaVariants = cva(
  "relative flex aspect-square w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-foreground group-data-[orientation=vertical]/attachment:w-full group-data-[size=sm]/attachment:w-8 group-data-[size=xs]/attachment:w-7 group-data-[size=xs]/attachment:rounded-md group-data-[state=error]/attachment:bg-destructive/10 group-data-[state=error]/attachment:text-destructive group-data-[orientation=vertical]/attachment:*:data-[slot=spinner]:size-6! [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 group-data-[orientation=vertical]/attachment:[&_svg:not([class*='size-'])]:size-6 group-data-[size=xs]/attachment:[&_svg:not([class*='size-'])]:size-3.5",
  {
    variants: {
      variant: {
        icon: '',
        image:
          'opacity-60 group-data-[state=done]/attachment:opacity-100 group-data-[state=idle]/attachment:opacity-100 *:[img]:aspect-square *:[img]:w-full *:[img]:object-cover',
      },
    },
    defaultVariants: {
      variant: 'icon',
    },
  }
)

function AttachmentMedia({
  className,
  variant = 'icon',
  ...props
}: React.ComponentProps<'div'> & VariantProps<typeof attachmentMediaVariants>) {
  return (
    <div
      data-slot='attachment-media'
      data-variant={variant}
      className={cn(attachmentMediaVariants({ variant }), className)}
      {...props}
    />
  )
}

function AttachmentContent({
  className,
  ...props
}: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot='attachment-content'
      className={cn(
        'max-w-full min-w-0 flex-1 leading-tight group-data-[orientation=vertical]/attachment:px-1',
        className
      )}
      {...props}
    />
  )
}

function AttachmentTitle({
  className,
  ...props
}: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot='attachment-title'
      className={cn(
        'block max-w-full min-w-0 truncate font-medium group-data-[state=processing]/attachment:animate-pulse group-data-[state=uploading]/attachment:animate-pulse',
        className
      )}
      {...props}
    />
  )
}

function AttachmentDescription({
  className,
  ...props
}: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot='attachment-description'
      className={cn(
        'mt-0.5 block min-w-0 truncate text-xs text-muted-foreground group-data-[state=error]/attachment:text-destructive/80',
        'max-w-full',
        className
      )}
      {...props}
    />
  )
}

function AttachmentActions({
  className,
  ...props
}: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot='attachment-actions'
      className={cn(
        'relative z-20 flex shrink-0 items-center group-data-[orientation=vertical]/attachment:absolute group-data-[orientation=vertical]/attachment:top-3 group-data-[orientation=vertical]/attachment:right-3 group-data-[orientation=vertical]/attachment:gap-1',
        className
      )}
      {...props}
    />
  )
}

function AttachmentAction({
  className,
  variant,
  size = 'icon',
  type = 'button',
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button
      data-slot='attachment-action'
      variant={variant ?? 'ghost'}
      size={size}
      // A bare button defaults to type="submit", and these actions live inside
      // composer and create forms: removing a staged file submitted the form,
      // creating the record and closing the dialog under the user.
      type={type}
      className={cn(className)}
      {...props}
    />
  )
}

function AttachmentTrigger({
  className,
  asChild = false,
  type,
  ...props
}: React.ComponentProps<'button'> & {
  asChild?: boolean
}) {
  const Comp = asChild ? Slot : 'button'

  return (
    <Comp
      data-slot='attachment-trigger'
      type={asChild ? undefined : (type ?? 'button')}
      className={cn('absolute inset-0 z-10 outline-none', className)}
      {...props}
    />
  )
}

const attachmentGroupVariants = cva('flex min-w-0 gap-3 py-1', {
  variants: {
    layout: {
      // One row that scrolls sideways. Compact, but only ever shows the few
      // attachments that fit, which is wrong wherever the order matters.
      row: 'snap-x snap-mandatory scroll-px-1 no-scrollbar overflow-x-auto overscroll-x-contain *:data-[slot=attachment]:flex-none *:data-[slot=attachment]:snap-start',
      // Wraps onto as many rows as it takes, so every attachment is on screen.
      // items-start is load-bearing: a flex line stretches its items to the
      // tallest one by default, which pulls every tile to the height of the
      // largest and leaves dead space under the short ones.
      grid: 'flex-wrap content-start items-start',
    },
  },
  defaultVariants: {
    layout: 'row',
  },
})

function AttachmentGroup({
  className,
  layout,
  ...props
}: React.ComponentProps<'div'> & VariantProps<typeof attachmentGroupVariants>) {
  return (
    <div
      data-slot='attachment-group'
      data-layout={layout ?? 'row'}
      className={cn(attachmentGroupVariants({ layout }), className)}
      {...props}
    />
  )
}

/**
 * How many columns a tile grid has. The count follows the grid's own width
 * (the composer makes it a size container), about 6rem a cell and three at the
 * fewest, so a row of photos fills the composer instead of leaving a gutter at
 * its end.
 */
const tileColumnsClass =
  '[--columns:3] @min-[21.5rem]:[--columns:4] @min-[32rem]:[--columns:5] @min-[38.5rem]:[--columns:6] @min-[45rem]:[--columns:7] @min-[51.5rem]:[--columns:8] @min-[58rem]:[--columns:9] @min-[64.5rem]:[--columns:10]'

/**
 * Width of one cell of a tile grid. The gap it subtracts is the grid's
 * `gap-2`, read through `--spacing` because a theme scales that unit: change
 * the two together.
 */
const tileCellClass = `${tileColumnsClass} w-[calc((100%_-_(var(--columns)_-_1)_*_var(--spacing)_*_2)_/_var(--columns))]`

/** The round controls and markers over a tile's preview. */
const tileControlClass =
  'grid size-6 place-items-center rounded-full backdrop-blur-sm'

/**
 * A control revealed on hover where there is a pointer, always visible where
 * there is not — a tap has no hover state to reveal it with.
 */
const tileRevealedClass =
  'bg-black/55 text-white opacity-0 transition hover:bg-black/80 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-white group-hover/tile:opacity-100 [@media(hover:none)]:opacity-100'

type AttachmentTileProps = Omit<React.ComponentProps<'div'>, 'children'> & {
  /**
   * File name: the preview's alt text and the tile's tooltip, and printed in
   * the square when there is no preview to show.
   */
  name: string
  /**
   * Printed under the name on a tile without a preview: the formatted size, or
   * what the caller put in its place.
   */
  meta?: React.ReactNode
  /**
   * Printed over a preview, which otherwise carries no text: something the
   * caller flagged, such as an error, or the bytes of a file on the wire.
   */
  notice?: React.ReactNode
  /** Object URL or thumbnail. Falls back to `icon` when absent. */
  previewUrl?: string | null
  /** A video preview needs a <video>; an <img> renders nothing for one. */
  previewKind?: 'image' | 'video'
  /** Shown in place of a preview, for anything that is not an image. */
  icon?: React.ReactNode
  state?: 'idle' | 'uploading' | 'error'
  /**
   * This file's own share of an upload in flight. Supersedes the pulse that
   * `state: "uploading"` draws on the name.
   */
  progress?: UploadSlice | null
  /** Lifts the tile while the pointer is carrying it. */
  dragging?: boolean
  /**
   * This tile can be dragged into a different place, which draws the grip and
   * position chip. Purely the affordance — the drag itself is the caller's.
   */
  draggable?: boolean
  /** 1-based place in the list, shown beside the grip. */
  position?: number
  /** Small label over the bottom-left of the preview, such as "New". */
  badge?: React.ReactNode
  onRemove?: () => void
  /** Translated; the tile holds no copy of its own. */
  removeLabel?: string
  /** Opens the caption editor. The affordance only draws when supplied. */
  onCaption?: () => void
  /** Translated; the tile holds no copy of its own. */
  captionLabel?: string
  /**
   * The attachment has a caption. Its marker then stays shown, filled, since
   * a tile prints no caption text; without `onCaption` it is a marker only.
   */
  captioned?: boolean
}

/**
 * One attachment as a square gallery cell, sized to the tile grid's columns.
 * A preview fills the whole square, with the remove button over the top corner
 * and the caption button under it; without one, the icon and name are drawn in
 * its place.
 */
function AttachmentTile({
  name,
  meta,
  notice,
  previewUrl,
  previewKind = 'image',
  icon,
  state = 'idle',
  progress,
  dragging = false,
  draggable = false,
  position,
  badge,
  onRemove,
  removeLabel,
  onCaption,
  captionLabel,
  captioned = false,
  className,
  ...props
}: AttachmentTileProps) {
  // Files still queued behind the one on the wire are dimmed, so the order the
  // upload is working through is legible without reading a single number.
  const waiting = progress?.state === 'waiting'
  const filledClass = 'bg-primary text-primary-foreground'
  return (
    <div
      data-slot='attachment-tile'
      data-state={state}
      title={name}
      className={cn(
        'group/tile bg-card text-card-foreground relative flex shrink-0 flex-col overflow-hidden rounded-xl border transition-[transform,box-shadow,border-color] focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none',
        tileCellClass,
        state === 'error' && 'border-destructive/40',
        dragging && 'ring-primary z-10 scale-[1.04] shadow-lg ring-2',
        className
      )}
      {...props}
    >
      <div
        className={cn(
          'bg-muted relative aspect-square w-full shrink-0 overflow-hidden',
          waiting && 'opacity-50 transition-opacity'
        )}
      >
        {previewUrl && previewKind === 'video' ? (
          <video
            src={previewUrl}
            muted
            playsInline
            draggable={false}
            aria-label={name}
            className={cn(
              'absolute inset-0 size-full object-contain',
              // The blanket dim is the indeterminate signal. With a real slice
              // the fill and the queued dim say it better, and stacking the two
              // put a waiting tile at 30% — which reads as broken, not queued.
              state === 'uploading' && !progress && 'opacity-60'
            )}
          />
        ) : previewUrl ? (
          <>
            {/* Blurred, over-scaled copy of the same image behind the real one,
             * so `object-contain` letterboxing reads as a backdrop rather than
             * grey bands. The browser already has this bitmap. */}
            <AssetImage
              src={previewUrl}
              alt=''
              aria-hidden
              draggable={false}
              className='absolute inset-0 size-full scale-110 object-cover opacity-40 blur-xl'
            />
            {/* Absolutely positioned, not merely sized: an in-flow image keeps its
             * intrinsic height as a minimum, so a tall screenshot forces the square
             * open. `object-contain` to avoid centre-cropping. */}
            <AssetImage
              src={previewUrl}
              alt={name}
              draggable={false}
              className={cn(
                'absolute inset-0 size-full object-contain',
                // The blanket dim is the indeterminate signal. With a real slice
                // the fill and the queued dim say it better, and stacking the two
                // put a waiting tile at 30% — which reads as broken, not queued.
                state === 'uploading' && !progress && 'opacity-60'
              )}
            />
          </>
        ) : (
          // No picture to say which file this is, so the name says it, a
          // little below centre to clear the grip chip over the top corner.
          <div
            className={cn(
              'text-muted-foreground absolute inset-0 flex flex-col items-center justify-center gap-0.5 px-2 pt-3 text-center [&_svg]:size-6',
              state === 'error' && 'text-destructive'
            )}
          >
            {icon}
            <p
              className={cn(
                'text-foreground w-full truncate text-xs leading-tight font-medium',
                state === 'uploading' && !progress && 'animate-pulse'
              )}
            >
              {name}
            </p>
            {meta && (
              <p
                className={cn(
                  'text-muted-foreground w-full truncate text-[11px] leading-tight',
                  state === 'error' && 'text-destructive'
                )}
              >
                {meta}
              </p>
            )}
          </div>
        )}
        {previewUrl && notice && (
          <div className='pointer-events-none absolute inset-x-1.5 top-1/2 flex -translate-y-1/2 justify-center'>
            <span
              className={cn(
                'max-w-full truncate rounded-full px-2 py-0.5 text-[11px] leading-tight font-medium text-white backdrop-blur-sm',
                state === 'error' ? 'bg-destructive' : 'bg-black/60'
              )}
            >
              {notice}
            </span>
          </div>
        )}
        {/* Grip and position marker: the grab cursor is invisible on touch.
         * pointer-events-none so the press still reaches the tile and starts the
         * drag - this is a marker, not a handle. */}
        {draggable && (
          <div
            aria-hidden
            className='pointer-events-none absolute top-1.5 left-1.5 flex items-center gap-0.5 rounded-full bg-black/55 py-0.5 pr-1.5 pl-1 text-[11px] leading-none font-medium text-white backdrop-blur-sm'
          >
            <GripVertical className='size-3' />
            {position != null && <span>{position}</span>}
          </div>
        )}
        {badge && <div className='absolute bottom-1.5 left-1.5'>{badge}</div>}
        {onRemove && (
          <button
            type='button'
            onClick={onRemove}
            aria-label={removeLabel}
            className={cn(
              tileControlClass,
              tileRevealedClass,
              'absolute top-1.5 right-1.5'
            )}
          >
            <X className='size-3.5' strokeWidth={2.5} />
          </button>
        )}
        {/* Bottom corner so the caption and remove buttons never crowd each
         * other, opposite the badge. */}
        {onCaption ? (
          <button
            type='button'
            onClick={onCaption}
            aria-label={captionLabel}
            className={cn(
              tileControlClass,
              captioned
                ? cn(
                    filledClass,
                    'hover:bg-primary/85 focus-visible:outline-2 focus-visible:outline-white'
                  )
                : tileRevealedClass,
              'absolute right-1.5 bottom-1.5'
            )}
          >
            <Captions className='size-3.5' />
          </button>
        ) : (
          captioned && (
            <span
              aria-hidden
              className={cn(
                tileControlClass,
                filledClass,
                'absolute right-1.5 bottom-1.5'
              )}
            >
              <Captions className='size-3.5' />
            </span>
          )
        )}
        {progress && (
          <AttachmentProgress
            fraction={progress.fraction}
            // Square preview, square corners: the tile's own radius is on its
            // border, not on this edge.
            className='rounded-none'
          />
        )}
      </div>
    </div>
  )
}

/**
 * A cell of a tile grid two columns wide and as tall as the tiles beside it,
 * filled by what it is given rather than by a file's preview. `label` names it
 * and, like `removeLabel`, comes translated.
 */
function AttachmentWideTile({
  label,
  onRemove,
  removeLabel,
  className,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  label: string
  onRemove?: () => void
  removeLabel?: string
}) {
  return (
    <div
      role='group'
      aria-label={label}
      data-slot='attachment-wide-tile'
      className={cn(
        'group/tile bg-muted relative shrink-0 overflow-hidden rounded-xl border',
        tileColumnsClass,
        'h-[calc((100cqw_-_(var(--columns)_-_1)_*_var(--spacing)_*_2)_/_var(--columns))] w-[calc((100%_-_(var(--columns)_-_1)_*_var(--spacing)_*_2)_/_var(--columns)_*_2_+_var(--spacing)_*_2)]',
        className
      )}
      {...props}
    >
      {children}
      {onRemove && (
        <button
          type='button'
          onClick={onRemove}
          aria-label={removeLabel}
          className={cn(
            tileControlClass,
            tileRevealedClass,
            'absolute top-1.5 right-1.5'
          )}
        >
          <X className='size-3.5' strokeWidth={2.5} />
        </button>
      )}
    </div>
  )
}

/**
 * The "add files" cell of a tile grid, with the same footprint as a tile.
 * `label` is a node the app supplies, so this file adds no catalog strings.
 */
function AttachmentAddTile({
  label,
  className,
  ...props
}: React.ComponentProps<'button'> & { label?: React.ReactNode }) {
  return (
    <button
      type='button'
      data-slot='attachment-add-tile'
      className={cn(
        'text-muted-foreground hover:border-ring hover:text-foreground focus-visible:ring-ring flex aspect-square shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed transition-colors focus-visible:ring-2 focus-visible:outline-none active:translate-y-px disabled:pointer-events-none disabled:opacity-50',
        tileCellClass,
        className
      )}
      {...props}
    >
      <Plus className='size-5' />
      {label && (
        <span className='px-1.5 text-xs leading-tight font-medium break-words hyphens-auto'>
          {label}
        </span>
      )}
    </button>
  )
}

export {
  Attachment,
  AttachmentAddTile,
  AttachmentProgress,
  AttachmentTile,
  AttachmentWideTile,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentContent,
  AttachmentTitle,
  AttachmentDescription,
  AttachmentActions,
  AttachmentAction,
  AttachmentTrigger,
}
