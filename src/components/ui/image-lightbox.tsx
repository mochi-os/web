// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Trans } from '@lingui/react/macro'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileWarning,
  ImageOff,
  Loader2,
  MessageCircle,
  X,
} from 'lucide-react'
import type { ReactZoomPanPinchRef } from 'react-zoom-pan-pinch'
import { cn } from '../../lib/utils'
import { shellDownload } from '../../lib/shell-bridge'
import { preloadAssetImage } from '../../lib/shell-image'
import { AssetImage } from '../asset-image'
import { toast } from '../../lib/toast-utils'
import { useShellStorage } from '../../hooks/use-shell-storage'
import { useFormat } from '../../hooks/use-format'
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip'
import { t } from '@lingui/core/macro'

type Zoom = typeof import('react-zoom-pan-pinch')

// The zoom and pan package loads with the first image opened, not with every
// page that shows a thumbnail. The image shows without zoom until it arrives,
// so the picture's own download does not wait for it. Not React.lazy: lazy()
// keeps a failed load for the life of the page, and a dropped connection would
// then leave every image without zoom until a reload. A failed load here is
// forgotten, so the next image opened asks again.
let zoomPackage: Zoom | null = null
let zoomLoading: Promise<Zoom> | null = null
function loadZoom(): Promise<Zoom> {
  zoomLoading ??= import('react-zoom-pan-pinch').then(
    (module) => (zoomPackage = module),
    (error: unknown) => {
      zoomLoading = null
      throw error
    }
  )
  return zoomLoading
}

// A layer opened over the lightbox, which closes on its own Escape: a menu, a
// list, a dialog other than the lightbox itself.
const LAYERS = `[role="menu"], [role="listbox"], [role="alertdialog"], [role="dialog"]:not([data-lightbox])`

// What owns an Escape pressed inside it ahead of the lightbox: the comments
// panel, and the layers.
const ESCAPE_OWNERS = `[data-slot="lightbox-comments"], ${LAYERS}`

function rightToLeft(): boolean {
  return getComputedStyle(document.documentElement).direction === 'rtl'
}

export type LightboxMedia = {
  id: string
  name: string
  url: string
  type: 'image' | 'video'
  caption?: string
}

// Legacy type alias for backwards compatibility
type ImageLightboxProps = {
  images: LightboxMedia[]
  currentIndex: number
  open: boolean
  onOpenChange: (open: boolean) => void
  onIndexChange: (index: number) => void
  /**
   * The comments slot. Supplied together, these draw a comment button in the
   * title pill and a panel beside the image. The lightbox renders
   * `renderComments(mediaId)` and nothing else, so it owns only the chrome.
   */
  commentCount?: (mediaId: string) => number
  renderComments?: (mediaId: string) => ReactNode
  /** Open with the comments panel already showing (a comment's chip was clicked). */
  commentsInitiallyOpen?: boolean
}

// Displays images and videos in a full-screen lightbox with navigation controls
export function ImageLightbox({
  images,
  currentIndex,
  open,
  onOpenChange,
  onIndexChange,
  commentCount,
  renderComments,
  commentsInitiallyOpen = false,
}: ImageLightboxProps) {
  const hasMultiple = images.length > 1
  const currentMedia = images[currentIndex]
  const { formatNumber } = useFormat()
  const isVideo = currentMedia?.type === 'video'

  // Whether the panel STARTS open is the reader's remembered preference;
  // opening from a comment's chip shows it regardless and does not move the
  // preference. Shell storage, not localStorage: the sandboxed iframe's origin
  // is opaque.
  const hasComments = Boolean(renderComments)
  const [rememberedOpen, setRememberedOpen] = useShellStorage(
    'lightbox.comments',
    false
  )
  const [commentsOpen, setCommentsOpen] = useState(false)
  useEffect(() => {
    setCommentsOpen(open ? commentsInitiallyOpen || rememberedOpen : false)
    // Only the open transition seeds the panel; the preference changing
    // while the lightbox is already open must not yank the panel around.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, commentsInitiallyOpen])
  const toggleComments = useCallback(() => {
    setCommentsOpen((value) => {
      setRememberedOpen(!value)
      return !value
    })
  }, [setRememberedOpen])

  // Track media loading and error state
  const [isLoading, setIsLoading] = useState(true)
  const [hasError, setHasError] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const transformRef = useRef<ReactZoomPanPinchRef>(null)
  const [currentScale, setCurrentScale] = useState(1)

  // Loaded since this lightbox mounted, by it or by another one
  const [loadedZoom, setZoom] = useState(zoomPackage)
  const zoom = loadedZoom ?? zoomPackage
  useEffect(() => {
    if (!open || zoom) return
    let current = true
    loadZoom().then(
      (module) => {
        if (current) setZoom(module)
      },
      () => {
        // The image stays without zoom; the next open asks again
      }
    )
    return () => {
      current = false
    }
  }, [open, zoom])
  const [naturalSize, setNaturalSize] = useState<{
    width: number
    height: number
  } | null>(null)

  // Download the current media. `<a download>` and blob clicks are ignored in
  // the shell's opaque-origin iframe, so shellDownload hands the fetch and save
  // to the parent shell; in the top window it saves directly.
  const [downloading, setDownloading] = useState(false)

  const handleDownload = useCallback(async () => {
    if (downloading || !currentMedia) return
    setDownloading(true)
    const ok = await shellDownload(currentMedia.url, currentMedia.name) // method-ok: an attachment's address, an asset route
    setDownloading(false)
    if (!ok) toast.error(t`Download failed`)
  }, [currentMedia, downloading])

  // Fullscreen tracks the lightbox lifecycle, which is what hides the shell
  // chrome while viewing; the browser owns the exit affordance. The request can
  // be refused and the lightbox is fine windowed, so refusals are swallowed.
  useEffect(() => {
    if (!open) return
    document.documentElement.requestFullscreen?.().catch(() => {})
    return () => {
      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {})
      }
    }
  }, [open])

  // Leaving fullscreen leaves the lightbox: the browser consumes the Esc that
  // exits fullscreen without delivering a keydown, so closing would take two
  // presses. The close path removes this listener before its own
  // exitFullscreen.
  useEffect(() => {
    if (!open) return
    const change = () => {
      if (!document.fullscreenElement) onOpenChange(false)
    }
    document.addEventListener('fullscreenchange', change)
    return () => document.removeEventListener('fullscreenchange', change)
  }, [open, onOpenChange])

  // Reset loading/error state, zoom, and pause video when media changes
  useEffect(() => {
    setIsLoading(true)
    setHasError(false)
    setCurrentScale(1)
    setNaturalSize(null)
    // Reset zoom to default
    if (transformRef.current) {
      transformRef.current.resetTransform()
    }
    // Pause any playing video when navigating away
    if (videoRef.current) {
      videoRef.current.pause()
    }
    // Keyed on the media, not its index: an edit that swaps the file at the
    // same position must reload too.
  }, [currentMedia?.url])

  // Handle double-click to toggle between fit-to-screen and 1:1 pixel scale
  const handleDoubleClick = useCallback(() => {
    if (!transformRef.current || !imgRef.current || !naturalSize) return

    const img = imgRef.current
    const displayedWidth = img.clientWidth
    const displayedHeight = img.clientHeight

    // Calculate scale needed to show image at 1:1 (1 image pixel = 1 screen pixel)
    const scaleForWidth = naturalSize.width / displayedWidth
    const scaleForHeight = naturalSize.height / displayedHeight
    const oneToOneScale = Math.max(scaleForWidth, scaleForHeight)

    // Toggle between 1x and 1:1 scale
    if (currentScale < oneToOneScale - 0.1) {
      // Zoom to 1:1
      transformRef.current.centerView(oneToOneScale, 300)
    } else {
      // Reset to fit
      transformRef.current.resetTransform(300)
    }
  }, [naturalSize, currentScale])

  // Preload adjacent images for smoother navigation (skip videos). In the
  // shell's frame through the shell, into the entry the image will be shown
  // from: the frame's opaque origin caches nothing a plain load would fetch.
  useEffect(() => {
    if (!open || images.length <= 1) return

    const preload = (index: number) => {
      const media = images[index]
      if (media.type === 'image') preloadAssetImage(media.url)
    }

    const prevIndex = currentIndex > 0 ? currentIndex - 1 : images.length - 1
    const nextIndex = currentIndex < images.length - 1 ? currentIndex + 1 : 0

    preload(prevIndex)
    preload(nextIndex)
  }, [open, currentIndex, images])

  const goToPrevious = useCallback(() => {
    onIndexChange(currentIndex > 0 ? currentIndex - 1 : images.length - 1)
  }, [currentIndex, images.length, onIndexChange])

  const goToNext = useCallback(() => {
    onIndexChange(currentIndex < images.length - 1 ? currentIndex + 1 : 0)
  }, [currentIndex, images.length, onIndexChange])

  // Handle keyboard navigation (capture phase so Escape fires before parent dialog handlers)
  useEffect(() => {
    if (!open) return

    const handleKeyDown = (e: KeyboardEvent) => {
      // The arrows move the caret inside the comment composer; only the
      // Escape belongs to the lightbox there.
      const editing =
        e.target instanceof Element &&
        // eslint-disable-next-line lingui/no-unlocalized-strings
        e.target.closest('input, textarea, [contenteditable="true"]')
      if (e.key === 'Escape') {
        // Inside the comments panel, or a menu or dialog opened from it, the
        // key is theirs first: a mention list or a menu closes, a draft asks
        // before it is discarded. The panel closes the lightbox itself when
        // the key reaches it unclaimed.
        if (e.target instanceof Element && e.target.closest(ESCAPE_OWNERS)) {
          return
        }
        e.stopImmediatePropagation()
        onOpenChange(false)
      } else if (editing) {
        return
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        // The arrows follow the reading direction: in a right-to-left page
        // the next picture is to the left.
        e.preventDefault()
        const forward = (e.key === 'ArrowRight') !== rightToLeft()
        if (forward) goToNext()
        else goToPrevious()
      }
    }

    document.addEventListener('keydown', handleKeyDown, true)
    return () => document.removeEventListener('keydown', handleKeyDown, true)
  }, [open, goToPrevious, goToNext, onOpenChange])

  // Handle controls visibility with auto-hide
  const [controlsVisible, setControlsVisible] = useState(true)
  const hideTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const HIDE_DELAY = 3000

  // While the comments panel is open the chrome stays: the viewer is
  // reading and writing, not looking at the picture, and a composer whose
  // toolbar fades mid-sentence is a bug. The ref (not state) lets the
  // timer callback read the live value.
  const commentsOpenRef = useRef(false)
  commentsOpenRef.current = commentsOpen

  const showControls = useCallback(() => {
    setControlsVisible(true)
    if (hideTimeoutRef.current) {
      clearTimeout(hideTimeoutRef.current)
    }
    if (commentsOpenRef.current) return
    hideTimeoutRef.current = setTimeout(() => {
      if (!commentsOpenRef.current) setControlsVisible(false)
    }, HIDE_DELAY)
  }, [])

  // Re-arm (or hold) the chrome as the panel opens and closes.
  useEffect(() => {
    if (open) showControls()
  }, [commentsOpen, open, showControls])

  // Set up activity listeners for showing controls
  useEffect(() => {
    if (!open) return

    showControls()

    const handleActivity = () => showControls()

    window.addEventListener('mousemove', handleActivity)
    window.addEventListener('keydown', handleActivity)
    window.addEventListener('touchstart', handleActivity)

    return () => {
      window.removeEventListener('mousemove', handleActivity)
      window.removeEventListener('keydown', handleActivity)
      window.removeEventListener('touchstart', handleActivity)
      if (hideTimeoutRef.current) {
        clearTimeout(hideTimeoutRef.current)
      }
    }
  }, [open, showControls])

  // Handle swipe gestures for mobile
  const touchStartX = useRef<number | null>(null)
  const touchStartY = useRef<number | null>(null)
  const SWIPE_THRESHOLD = 50

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX
    touchStartY.current = e.touches[0].clientY
  }, [])

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      if (touchStartX.current === null || touchStartY.current === null) return

      // Don't navigate when zoomed in - allow panning instead
      if (currentScale > 1) {
        touchStartX.current = null
        touchStartY.current = null
        return
      }

      const deltaX = e.changedTouches[0].clientX - touchStartX.current
      const deltaY = e.changedTouches[0].clientY - touchStartY.current

      // Only trigger if horizontal swipe is dominant and exceeds threshold.
      // A swipe towards the start of the line brings the next picture: to
      // the left in a left-to-right page, to the right in a right-to-left one.
      if (
        Math.abs(deltaX) > Math.abs(deltaY) &&
        Math.abs(deltaX) > SWIPE_THRESHOLD
      ) {
        if (deltaX > 0 !== rightToLeft()) {
          goToPrevious()
        } else {
          goToNext()
        }
      }

      touchStartX.current = null
      touchStartY.current = null
    },
    [goToPrevious, goToNext, currentScale]
  )

  if (!currentMedia) return null

  // The same image with zoom, or without it while the zoom code loads or
  // where it failed to (a dropped connection, or a deploy since the page
  // loaded).
  const image = (
    <AssetImage
      ref={imgRef}
      src={currentMedia.url}
      alt={currentMedia.caption || currentMedia.name}
      className={cn(
        'max-h-full max-w-full object-contain transition-opacity duration-200',
        isLoading ? 'opacity-0' : 'opacity-100'
      )}
      onLoad={(e) => {
        const img = e.currentTarget
        setNaturalSize({
          width: img.naturalWidth,
          height: img.naturalHeight,
        })
        setIsLoading(false)
      }}
      onError={() => {
        setIsLoading(false)
        setHasError(true)
      }}
    />
  )

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className='fixed inset-0 z-(--z-modal) bg-black/90 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0' />
        <DialogPrimitive.Content
          className='fixed inset-0 z-(--z-modal) outline-none'
          aria-describedby={undefined}
          data-lightbox=''
          // An Escape inside the comments panel is the panel's first (see
          // the keydown listener): Radix's would close the lightbox before
          // the panel's own handlers ran.
          onEscapeKeyDown={(event) => {
            if (
              event.target instanceof Element &&
              event.target.closest(ESCAPE_OWNERS)
            ) {
              event.preventDefault()
            }
          }}
        >
          <DialogPrimitive.Title className='sr-only'>
            {isVideo ? (
              <Trans>Video viewer: {currentMedia.name}</Trans>
            ) : (
              <Trans>Image viewer: {currentMedia.name}</Trans>
            )}
          </DialogPrimitive.Title>

          {/* Full-screen media area. With the comments panel open, on wide
              screens the image yields a column to it; on narrow ones the panel
              covers the lower part instead (see below) and the image keeps
              its size. Keyboard navigation and swipe stay on the image. */}
          <div
            className={cn(
              'flex h-full w-full items-center justify-center',
              hasComments && commentsOpen && 'sm:pe-[24rem]'
            )}
            onTouchStart={hasMultiple ? handleTouchStart : undefined}
            onTouchEnd={hasMultiple ? handleTouchEnd : undefined}
          >
            {isLoading && !hasError && (
              <Loader2 className='absolute size-8 animate-spin text-white/70' />
            )}
            {hasError ? (
              <div className='flex flex-col items-center gap-3 text-white/70'>
                {isVideo ? (
                  <FileWarning className='size-12' />
                ) : (
                  <ImageOff className='size-12' />
                )}
                <span className='text-sm'>
                  {isVideo ? (
                    <Trans>Failed to load video</Trans>
                  ) : (
                    <Trans>Failed to load image</Trans>
                  )}
                </span>
              </div>
            ) : isVideo ? (
              <video
                ref={videoRef}
                src={currentMedia.url}
                controls
                autoPlay
                className={cn(
                  'max-h-full max-w-full transition-opacity duration-200',
                  isLoading ? 'opacity-0' : 'opacity-100'
                )}
                onLoadedData={() => setIsLoading(false)}
                onError={() => {
                  setIsLoading(false)
                  setHasError(true)
                }}
                onClick={showControls}
                onPointerMove={showControls}
              />
            ) : (
              <div onDoubleClick={handleDoubleClick} className='h-full w-full'>
                {zoom ? (
                  <zoom.TransformWrapper
                    ref={transformRef}
                    initialScale={1}
                    minScale={1}
                    maxScale={8}
                    centerOnInit
                    doubleClick={{ disabled: true }}
                    onTransformed={(_, state) => setCurrentScale(state.scale)}
                  >
                    <zoom.TransformComponent
                      wrapperStyle={{ width: '100%', height: '100%' }}
                      contentStyle={{
                        width: '100%',
                        height: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {image}
                    </zoom.TransformComponent>
                  </zoom.TransformWrapper>
                ) : (
                  <div className='flex h-full w-full items-center justify-center'>
                    {image}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Top bar overlay with filename, counter, controls, and — when the
              image carries one — the caption as a second row in the same box.
              For videos, always show controls — native player handles
              play/pause but close is here only */}
          <div
            className={cn(
              // backdrop-blur keeps the text legible when the box straddles
              // an image edge: without it the translucent strip is nearly
              // invisible over the letterbox and fights bright image content
              // mid-word.
              'absolute left-1/2 top-3 flex max-w-[90vw] -translate-x-1/2 flex-col items-center gap-1 bg-black/60 backdrop-blur-md px-4 py-2 text-white transition-opacity duration-300',
              // Centred over the image, not the window: with the panel open
              // on a wide screen the image area is the remainder at the
              // inline start, the left in a left-to-right page.
              hasComments &&
                commentsOpen &&
                'sm:max-w-[calc(90vw-24rem)] sm:ltr:left-[calc(50%-12rem)] sm:rtl:left-[calc(50%+12rem)]',
              // A one-row bar keeps the pill; the caption row would stretch
              // fully-round corners into a lozenge, so it squares them a step.
              currentMedia.caption ? 'rounded-2xl' : 'rounded-full',
              isVideo || controlsVisible
                ? 'opacity-100'
                : 'opacity-0 pointer-events-none'
            )}
          >
            <div className='flex max-w-full items-center gap-4'>
              <span className='min-w-0 truncate text-sm text-white/70'>
                {hasMultiple && (
                  <>
                    {formatNumber(currentIndex + 1)}/
                    {formatNumber(images.length)} ·{' '}
                  </>
                )}
                {currentMedia.name}
              </span>
              <div className='flex shrink-0 items-center gap-1 text-white/70'>
                {hasComments && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type='button'
                        onClick={toggleComments}
                        aria-pressed={commentsOpen}
                        aria-label={t`Comments`}
                        className={cn(
                          'flex items-center gap-1 rounded-full px-2 py-2 transition-colors hover:bg-white/20 hover:text-white',
                          commentsOpen && 'bg-white/20 text-white'
                        )}
                      >
                        <MessageCircle className='size-5' />
                        {(commentCount?.(currentMedia.id) ?? 0) > 0 && (
                          <span className='text-xs tabular-nums'>
                            {commentCount?.(currentMedia.id)}
                          </span>
                        )}
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>{t`Comments`}</TooltipContent>
                  </Tooltip>
                )}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type='button'
                      onClick={handleDownload}
                      disabled={downloading}
                      aria-label={t`Download`}
                      className='rounded-full p-2 transition-colors hover:bg-white/20 hover:text-white disabled:opacity-60'
                    >
                      {downloading ? (
                        <Loader2 className='size-5 animate-spin' />
                      ) : (
                        <Download className='size-5' />
                      )}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>{t`Download`}</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DialogPrimitive.Close className='rounded-full p-2 outline-none transition-colors hover:bg-white/20 hover:text-white'>
                      <X className='size-5' />
                      <span className='sr-only'>
                        <Trans>Close</Trans>
                      </span>
                    </DialogPrimitive.Close>
                  </TooltipTrigger>
                  <TooltipContent>
                    <Trans>Close</Trans>
                  </TooltipContent>
                </Tooltip>
              </div>
            </div>
            {currentMedia.caption && (
              <span className='max-h-32 max-w-full overflow-y-auto text-center text-base text-white/70'>
                {currentMedia.caption}
              </span>
            )}
          </div>

          {/* Comments panel: a column at the inline end on wide screens, a
              sheet over the image on narrow ones. stopPropagation so pointer
              activity inside it neither re-arms the auto-hide nor reaches the
              swipe handlers. An Escape that reaches it, which nothing inside
              claimed by stopping it (a mention list, a reply box's discard
              question) and which no menu or dialog opened from it took,
              closes the lightbox from here. */}
          {hasComments && commentsOpen && (
            <div
              data-slot='lightbox-comments'
              className='absolute inset-x-0 bottom-0 flex max-h-[55vh] flex-col overflow-hidden bg-background text-foreground sm:inset-x-auto sm:inset-y-0 sm:end-0 sm:max-h-none sm:w-[24rem] sm:border-s'
              onTouchStart={(event) => event.stopPropagation()}
              onTouchEnd={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                event.stopPropagation()
                if (
                  event.key === 'Escape' &&
                  !(
                    event.target instanceof Element &&
                    event.target.closest(LAYERS)
                  )
                ) {
                  onOpenChange(false)
                }
              }}
            >
              <div className='min-h-0 flex-1 overflow-y-auto'>
                {renderComments?.(currentMedia.id)}
              </div>
            </div>
          )}

          {/* Navigation buttons */}
          {hasMultiple && (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    onClick={goToPrevious}
                    className={cn(
                      'absolute start-2 top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-2 text-white/70 transition-all duration-300 hover:bg-black/70 hover:text-white sm:start-4 sm:p-3',
                      isVideo || controlsVisible
                        ? 'opacity-100'
                        : 'opacity-0 pointer-events-none'
                    )}
                    aria-label={t`Previous image`}
                  >
                    <ChevronLeft className='size-6 sm:size-8 rtl:rotate-180' />
                  </button>
                </TooltipTrigger>
                <TooltipContent>{t`Previous image`}</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    onClick={goToNext}
                    className={cn(
                      'absolute end-2 top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-2 text-white/70 transition-all duration-300 hover:bg-black/70 hover:text-white sm:end-4 sm:p-3',
                      hasComments && commentsOpen && 'sm:end-[25rem]',
                      isVideo || controlsVisible
                        ? 'opacity-100'
                        : 'opacity-0 pointer-events-none'
                    )}
                    aria-label={t`Next image`}
                  >
                    <ChevronRight className='size-6 sm:size-8 rtl:rotate-180' />
                  </button>
                </TooltipTrigger>
                <TooltipContent>{t`Next image`}</TooltipContent>
              </Tooltip>
            </>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
