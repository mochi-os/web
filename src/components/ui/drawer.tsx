// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react'
import { Drawer as DrawerPrimitive } from 'vaul'
import { cn } from '../../lib/utils'
import { insideToaster } from '../../lib/toast-utils'

// The drawer and its overlay, which a close its owner refuses puts back.
type Placed = { content: HTMLElement | null; overlay: HTMLElement | null }
const DrawerPlaced = React.createContext<React.RefObject<Placed> | null>(null)

// vaul's own transition, as its resetDrawer puts a drawer back with.
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)'
const MOVE = `transform 0.5s ${EASE}`
const FADE = `opacity 0.5s ${EASE}`
const PLACE = 'translate3d(0, 0, 0)'

function Drawer({
  open,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Root>) {
  // A close the owner refuses (a draft it asks about first, a save under way)
  // leaves the drawer open, and vaul leaves it where a drag let go of it,
  // part way down. Once the owner has answered, a drawer still open is put
  // back, as vaul does itself for a drag too short to close it.
  const placed = React.useRef<Placed>({ content: null, overlay: null })
  const opened = React.useRef(open)
  React.useEffect(() => {
    opened.current = open
  })
  const change = (next: boolean) => {
    onOpenChange?.(next)
    if (next) return
    setTimeout(() => {
      const { content, overlay } = placed.current
      if (!opened.current || !content) return
      content.style.transition = MOVE
      content.style.transform = PLACE
      if (!overlay) return
      overlay.style.transition = FADE
      overlay.style.opacity = '1'
    })
  }
  // Disable vaul's built-in input repositioning; we handle keyboard offset
  // ourselves via visualViewport in DrawerContent to avoid conflicting scrolls.
  return (
    <DrawerPlaced.Provider value={placed}>
      <DrawerPrimitive.Root
        data-slot='drawer'
        repositionInputs={false}
        open={open}
        onOpenChange={change}
        {...props}
      />
    </DrawerPlaced.Provider>
  )
}

/**
 * A callback ref giving the node to `own` and to the caller's ref as well: a
 * caller's ref, a prop since React 19, would otherwise take the place of a
 * component's own in a spread.
 */
function useShared<T>(
  given: React.Ref<T> | undefined,
  own: (node: T | null) => void
) {
  return React.useCallback(
    (node: T | null) => {
      own(node)
      const cleanup = typeof given === 'function' ? given(node) : undefined
      if (given && typeof given !== 'function') given.current = node
      return () => {
        own(null)
        if (typeof cleanup === 'function') cleanup()
        else if (typeof given === 'function') given(null)
        else if (given) given.current = null
      }
    },
    [given, own]
  )
}

function DrawerTrigger({
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Trigger>) {
  return <DrawerPrimitive.Trigger data-slot='drawer-trigger' {...props} />
}

function DrawerPortal({
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Portal>) {
  return <DrawerPrimitive.Portal data-slot='drawer-portal' {...props} />
}

function DrawerClose({
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Close>) {
  return <DrawerPrimitive.Close data-slot='drawer-close' {...props} />
}

function DrawerOverlay({
  className,
  ref: given,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Overlay>) {
  const placed = React.useContext(DrawerPlaced)
  const own = React.useCallback(
    (node: HTMLElement | null) => {
      if (placed) placed.current.overlay = node
    },
    [placed]
  )
  const refs = useShared(given, own)
  return (
    <DrawerPrimitive.Overlay
      ref={refs}
      data-slot='drawer-overlay'
      className={cn(
        'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-(--z-modal) bg-black/50',
        className
      )}
      {...props}
    />
  )
}

function DrawerContent({
  className,
  children,
  onPointerDownOutside,
  ref: given,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Content>) {
  const ref =
    React.useRef<React.ComponentRef<typeof DrawerPrimitive.Content>>(null)
  // The keyboard lift below needs the node, and so does the root, to put
  // the drawer back after a refused close; the caller's ref has it too.
  const placed = React.useContext(DrawerPlaced)
  const own = React.useCallback(
    (node: React.ComponentRef<typeof DrawerPrimitive.Content> | null) => {
      ref.current = node
      if (placed) placed.current.content = node
    },
    [placed]
  )
  const refs = useShared(given, own)

  React.useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return

    const onViewportChange = () => {
      if (!ref.current) return
      // Keyboard height = layout viewport height minus the visible area height
      // (offsetTop accounts for any top-level page scroll on desktop)
      const keyboardHeight = Math.max(
        0,
        window.innerHeight - vv.height - vv.offsetTop
      )
      ref.current.style.bottom = keyboardHeight > 0 ? `${keyboardHeight}px` : ''
    }

    vv.addEventListener('resize', onViewportChange)
    vv.addEventListener('scroll', onViewportChange)
    return () => {
      vv.removeEventListener('resize', onViewportChange)
      vv.removeEventListener('scroll', onViewportChange)
    }
  }, [])

  return (
    <DrawerPortal data-slot='drawer-portal'>
      <DrawerOverlay />
      <DrawerPrimitive.Content
        ref={refs}
        data-slot='drawer-content'
        className={cn(
          // One level with every other modal surface (--z-modal): a confirm
          // drawer opened from a sheet or dialog mounts after it, so it sits
          // above it and stays visible and interactive.
          // The side inset lives here, once, so header, every body block and
          // the footer share one 16px edge whatever shape the body takes:
          // loose siblings, a form around all of it, a form around body and
          // footer only, or a footer nested inside a body block. Padding the
          // children instead covered only the first block after the header,
          // and it padded a bordered or tinted block from the inside, leaving
          // its edge on the screen edge.
          'group/drawer-content bg-background fixed z-(--z-modal) flex h-auto flex-col overflow-y-auto px-4',
          // vaul hangs an absolute ::after, twice the drawer's height, below
          // it to cover the gap on an upward overdrag. Once the drawer is its
          // own scroll container that strip counts as scrollable overflow, so
          // every sheet scrolled on past its footer into blank space. Hiding
          // it costs only that overdrag cover.
          'after:hidden',
          // DialogContent spaces its blocks with gap-6. A plain gap here would
          // also land under the handle and above the footer, which carry their
          // own spacing, so only a body block that follows another body block
          // gets the margin - directly inside the drawer or inside a form.
          '[&>:not([data-slot=drawer-handle]):not([data-slot=drawer-header])+:not([data-slot=drawer-footer])]:mt-4',
          '[&>form>:not([data-slot=drawer-header])+:not([data-slot=drawer-footer])]:mt-4',
          // A footer carries the bottom inset. Without one the last block
          // would sit on the bottom edge, so the drawer carries it instead.
          '[&:not(:has([data-slot=drawer-footer]))]:pb-[calc(1rem+env(safe-area-inset-bottom))]',
          // Callers size the desktop dialog with sm:max-w-*, and the drawer
          // renders up to 767px. Without this a 640-767px sheet takes that
          // width and sits against the left edge.
          'data-[vaul-drawer-direction=bottom]:max-w-none data-[vaul-drawer-direction=top]:max-w-none',
          'data-[vaul-drawer-direction=top]:inset-x-0 data-[vaul-drawer-direction=top]:top-0 data-[vaul-drawer-direction=top]:mb-24 data-[vaul-drawer-direction=top]:max-h-[80dvh] data-[vaul-drawer-direction=top]:rounded-b-lg data-[vaul-drawer-direction=top]:border-b',
          'data-[vaul-drawer-direction=bottom]:inset-x-0 data-[vaul-drawer-direction=bottom]:bottom-0 data-[vaul-drawer-direction=bottom]:mt-24 data-[vaul-drawer-direction=bottom]:max-h-[80dvh] data-[vaul-drawer-direction=bottom]:rounded-t-lg data-[vaul-drawer-direction=bottom]:border-t',
          'data-[vaul-drawer-direction=right]:inset-y-0 data-[vaul-drawer-direction=right]:right-0 data-[vaul-drawer-direction=right]:w-3/4 data-[vaul-drawer-direction=right]:border-s data-[vaul-drawer-direction=right]:sm:max-w-sm',
          'data-[vaul-drawer-direction=left]:inset-y-0 data-[vaul-drawer-direction=left]:left-0 data-[vaul-drawer-direction=left]:w-3/4 data-[vaul-drawer-direction=left]:border-e data-[vaul-drawer-direction=left]:sm:max-w-sm',
          className
        )}
        onPointerDownOutside={(event) => {
          if (insideToaster(event.detail.originalEvent.target))
            event.preventDefault()
          onPointerDownOutside?.(event)
        }}
        {...props}
      >
        <div
          data-slot='drawer-handle'
          className='bg-muted mx-auto mt-2 mb-1 hidden h-1.5 w-9 shrink-0 rounded-full group-data-[vaul-drawer-direction=bottom]/drawer-content:block'
        />
        {children}
      </DrawerPrimitive.Content>
    </DrawerPortal>
  )
}

function DrawerHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot='drawer-header'
      className={cn(
        // Sticky, not just a normal flex item: DrawerContent scrolls as one
        // box once content is taller than the sheet, and without this the
        // title scrolls away with everything else instead of staying put.
        'bg-background sticky top-0 z-10 flex flex-col gap-0.5 py-4 group-data-[vaul-drawer-direction=bottom]/drawer-content:text-center group-data-[vaul-drawer-direction=top]/drawer-content:text-center md:gap-1.5 md:text-start',
        className
      )}
      {...props}
    />
  )
}

function DrawerFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot='drawer-footer'
      className={cn(
        // Sticky, not just mt-auto: mt-auto only pins the footer to the
        // bottom of a sheet short enough to have spare room. Once a form is
        // tall enough that DrawerContent itself scrolls, mt-auto stops
        // helping and the buttons end up below the fold - sticky is what
        // keeps Cancel/Submit visible at the bottom of the scrolled viewport
        // instead of requiring a scroll to reach them.
        // No side padding: DrawerContent owns the inset.
        'bg-background sticky bottom-0 z-10 mt-auto flex flex-col gap-2 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]',
        className
      )}
      {...props}
    />
  )
}

function DrawerTitle({
  className,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Title>) {
  return (
    <DrawerPrimitive.Title
      data-slot='drawer-title'
      className={cn('text-foreground font-semibold', className)}
      {...props}
    />
  )
}

function DrawerDescription({
  className,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Description>) {
  return (
    <DrawerPrimitive.Description
      data-slot='drawer-description'
      className={cn('text-muted-foreground text-sm', className)}
      {...props}
    />
  )
}

export {
  Drawer,
  DrawerTrigger,
  DrawerClose,
  DrawerContent,
  DrawerHeader,
  DrawerFooter,
  DrawerTitle,
  DrawerDescription,
}
