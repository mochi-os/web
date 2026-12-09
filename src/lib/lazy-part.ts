// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Code a page mounts closed and only needs once it opens: a dialog, or a
// picker inside a dialog. Loading it on first open, rather than with the
// page, keeps its packages off the first load.
//
// Not React.lazy: lazy() keeps a failed load for the life of the page, so a
// dropped connection would leave the part broken until a reload. A failed load
// here is forgotten, here and by the app's module loader, so the next open
// asks again. Only a page built for the shell's frame has that loader: one
// built as native modules (the sign-in page, the menu) keeps a failed import
// until a reload in Chrome, so it bundles its parts rather than loading them
// this way.

import { type RefObject, useEffect, useRef, useState } from 'react'
import { prefetchAllowed } from './route-prefetch'

export interface LazyPart<T> {
  /** The loaded module, or null until it has arrived */
  current: () => T | null
  load: () => Promise<T>
  /** Loads ahead and ignores a failure: the open that follows asks again */
  preload: () => void
}

export function lazyPart<T>(importer: () => Promise<T>): LazyPart<T> {
  let module: T | null = null
  let loading: Promise<T> | null = null
  const load = () => {
    loading ??= importer().then(
      (loaded) => (module = loaded),
      (error: unknown) => {
        loading = null
        throw error
      }
    )
    return loading
  }
  return {
    current: () => module,
    load,
    preload: () => void load().catch(() => {}),
  }
}

/**
 * The part's module once it has arrived, or null. Loading starts when
 * `wanted` turns true. A failed load calls `onError`, which should close what
 * asked for the part, so the next open asks again.
 */
export function useLazyPart<T>(
  part: LazyPart<T>,
  wanted: boolean,
  onError?: (error: unknown) => void
): T | null {
  const [loaded, setLoaded] = useState<T | null>(part.current)
  // Loaded since this hook mounted, by a preload or another user of the part
  const module = loaded ?? part.current()

  useEffect(() => {
    if (!wanted || module) return
    let current = true
    part.load().then(
      (ready) => {
        if (current) setLoaded(() => ready)
      },
      (error: unknown) => {
        if (current) onError?.(error)
      }
    )
    return () => {
      current = false
    }
  }, [part, wanted, module, onError])

  return module
}

/**
 * Gives a part's first control the focus when the part arrives in a dialog
 * that is already open. The dialog focused what it held as it opened, its
 * close button or itself while the part was on its way, and does not look
 * again, so without this a keystroke goes to the close button. A part already
 * there as the dialog opened is left to the dialog, as is a focus outside it,
 * and a field that already has the focus keeps it.
 */
export function useFocusOnArrival(
  container: RefObject<HTMLElement | null>,
  part: unknown
) {
  // What the last render held: the part arrives when that was nothing.
  const held = useRef(part)
  useEffect(() => {
    const arrived = !held.current && part
    held.current = part
    const node = container.current
    const active = document.activeElement
    if (!arrived || !node || !(active instanceof HTMLElement)) return
    if (!node.contains(active) || active.matches(EDITABLE)) return
    for (const candidate of node.querySelectorAll<HTMLElement>(FOCUSABLE)) {
      if (candidate === active || candidate.tabIndex < 0) continue
      if (candidate.matches(UNREACHABLE) || candidate.closest(HIDDEN)) continue
      candidate.focus()
      // One that cannot take the focus (not displayed, inert) leaves it where
      // it was, and the next is tried.
      if (document.activeElement === candidate) return
    }
  }, [container, part])
}

const EDITABLE =
  'input, select, textarea, [contenteditable]:not([contenteditable="false"])'
const FOCUSABLE = `a[href], button, [tabindex], ${EDITABLE}`
const UNREACHABLE = ':disabled, [type="hidden"]'
const HIDDEN = '[aria-hidden="true"], [inert]'

/**
 * Asks for the part once the page has settled, off the first load, unless
 * fetching ahead would cost the user (data saver, a slow link, offline). A
 * page opened in a background tab waits until it is first shown. Returns the
 * cancel function, so it can be an effect's body.
 */
export function preloadWhenIdle(part: LazyPart<unknown>): () => void {
  if (part.current()) return () => {}
  let cancel = () => {}
  const schedule = () => {
    if (part.current() || !prefetchAllowed()) return
    if (typeof window.requestIdleCallback === 'function') {
      const handle = window.requestIdleCallback(part.preload, {
        timeout: 5000,
      })
      cancel = () => window.cancelIdleCallback(handle)
    } else {
      const timer = window.setTimeout(part.preload, 2000)
      cancel = () => window.clearTimeout(timer)
    }
  }
  if (document.visibilityState !== 'hidden') {
    schedule()
    return () => cancel()
  }
  const shown = () => {
    if (document.visibilityState === 'hidden') return
    document.removeEventListener('visibilitychange', shown)
    schedule()
  }
  document.addEventListener('visibilitychange', shown)
  return () => {
    document.removeEventListener('visibilitychange', shown)
    cancel()
  }
}

/** preloadWhenIdle for as long as the calling component is mounted */
export function usePreloadWhenIdle(part: LazyPart<unknown>) {
  useEffect(() => preloadWhenIdle(part), [part])
}
