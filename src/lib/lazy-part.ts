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

import { useEffect, useState } from 'react'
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
