// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from '@tanstack/react-router'
import type { LightboxMedia } from '../components/ui/image-lightbox'
import { pageAddress } from '../lib/page-load-recovery'
import { isInShell } from '../lib/shell-bridge'

type UseLightboxHashOptions = {
  hashPrefix?: string
}

type UseLightboxHashReturn = {
  open: boolean
  currentIndex: number
  openLightbox: (index: number) => void
  closeLightbox: () => void
  setCurrentIndex: (index: number) => void
}

// Keeps the open picture in the address's hash, so a link to it opens it.
//
// The open state is the hook's own: the address is written, never read back,
// except once as the page loads (a shared link) and on the top window's own
// back and forward. A shell frame on WebKit never sees its address change, so
// reading it back would reopen a picture the user had closed.
//
// History: in the top window, opening pushes one entry, stepping between
// pictures replaces it, and closing goes back over it, so Back closes an open
// picture and, once closed, goes where it went before the picture was opened.
// Inside the shell the address is only replaced: the shell answers every
// back with a new frame, so an entry for the picture would make closing it, or
// a Back after closing, load the whole page again.
export function useLightboxHash(
  images: LightboxMedia[],
  options: UseLightboxHashOptions = {}
): UseLightboxHashReturn {
  const { hashPrefix = 'attachment' } = options
  const router = useRouter({ warn: false })
  const [open, setOpen] = useState(false)
  const [currentIndex, setCurrentIndex] = useState(0)
  // Whether the address's hash at load has yet to be acted on.
  const loading = useRef(true)
  // Whether the open picture has a history entry of its own to go back over.
  const pushed = useRef(false)

  const parseHash = useCallback(
    (hash: string) => {
      const prefix = `#${hashPrefix}-`
      return hash.startsWith(prefix) ? hash.slice(prefix.length) : null
    },
    [hashPrefix]
  )

  // Find index of image by ID
  const findIndexById = useCallback(
    (id: string) => {
      return images.findIndex((img) => img.id === id)
    },
    [images]
  )

  // The page's address with the given hash, or none. The shell's private
  // _shell and _frame markers are dropped from the search: pushed back into
  // history they are re-broadcast through the shell relay and accumulate
  // across round trips.
  const address = useCallback(
    (id: string | null) => {
      const page = pageAddress(router)
      page.searchParams.delete('_shell')
      page.searchParams.delete('_frame')
      page.hash = id ? `${hashPrefix}-${id}` : ''
      return page.pathname + page.search + page.hash
    },
    [router, hashPrefix]
  )

  const openLightbox = useCallback(
    (index: number) => {
      if (index < 0 || index >= images.length) return
      setCurrentIndex(index)
      setOpen(true)
      loading.current = false
      const target = address(images[index].id)
      if (open || isInShell()) {
        window.history.replaceState(window.history.state, '', target)
      } else {
        window.history.pushState(window.history.state, '', target)
        pushed.current = true
      }
    },
    [images, address, open]
  )

  const closeLightbox = useCallback(() => {
    setOpen(false)
    if (pushed.current) {
      // Back over the entry the opening pushed; the hashchange it fires finds
      // the lightbox already closed.
      pushed.current = false
      window.history.back()
    } else {
      window.history.replaceState(window.history.state, '', address(null))
    }
  }, [address])

  // Change current index while open
  const handleSetCurrentIndex = useCallback(
    (index: number) => {
      if (index < 0 || index >= images.length) return
      setCurrentIndex(index)
      window.history.replaceState(
        window.history.state,
        '',
        address(images[index].id)
      )
    },
    [images, address]
  )

  // Open the picture a loaded address names, once its image is listed.
  useEffect(() => {
    if (!loading.current || images.length === 0) return
    const id = parseHash(pageAddress(router).hash)
    if (!id) {
      loading.current = false
      return
    }
    const index = findIndexById(id)
    if (index < 0) return
    loading.current = false
    // Delay opening to avoid flash during initial render
    requestAnimationFrame(() => {
      setCurrentIndex(index)
      setOpen(true)
    })
  }, [images, router, parseHash, findIndexById])

  // The top window's back and forward move the hash; the shell's frame is
  // loaded again instead, and hears nothing.
  useEffect(() => {
    const handleHashChange = () => {
      const id = parseHash(window.location.hash)
      const index = id ? findIndexById(id) : -1
      if (index >= 0) {
        setCurrentIndex(index)
        setOpen(true)
      } else {
        pushed.current = false
        setOpen(false)
      }
    }

    window.addEventListener('hashchange', handleHashChange)
    return () => window.removeEventListener('hashchange', handleHashChange)
  }, [parseHash, findIndexById])

  return {
    open,
    currentIndex,
    openLightbox,
    closeLightbox,
    setCurrentIndex: handleSetCurrentIndex,
  }
}
