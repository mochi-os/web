// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Images through the shell.
//
// Inside the shell's sandboxed frame the page's origin is opaque, and the
// browser's HTTP cache neither stores nor serves anything for it, so every
// image was downloaded again on every page view. Each also carried the
// half-hour asset token in its URL (authenticatedUrl), which changes on every
// load. The shell page shares the server's origin and its cache works, so an
// image of this app's own is fetched through it (shell-fetch.ts), with the
// asset token in a header and none in the URL, and shown from the bytes it
// hands back. The asset token and not the app token: core honours it only on
// the actions that serve assets, and only to read, so an image address a page
// author chose - a markdown image naming one of the app's own actions - runs
// nothing as the reader. Each use is revalidated, as the address no longer
// differs per account. Anything the shell will not carry - another app's
// image, an older shell, a refusal - loads as before. An SVG is carried too:
// shown by an <img>, from an object URL or its own address, it runs no script.

import { useEffect, useState } from 'react'
import { rewritesPath } from './http'
import { getShellInitData, isInShell, isOwnResource } from './shell-bridge'
import { shellGet } from './shell-fetch'

// How long an image no element shows stays in memory, for the element that
// comes back - a row scrolled away and back, a dialog reopened.
const LINGER = 60_000

/**
 * The address the shell fetches an image at, or null when the page loads it
 * itself: this app's own URL, made absolute, with any token taken out of it.
 */
export function carriedImage(src: string): string | null {
  if (!isInShell() || getShellInitData()?.fetch !== true) return null
  if (!getShellInitData()?.asset) return null
  let url: URL
  try {
    url = new URL(src, document.baseURI)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  // Judged on the address as given: resolved, its dot segments are gone.
  if (rewritesPath(src)) return null
  if (!isOwnResource(url.href)) return null
  url.searchParams.delete('token')
  return url.href
}

type Entry = {
  users: number
  // The object URL of the image's bytes, or null to load it directly.
  result: Promise<string | null>
  ready?: string | null
  timer?: ReturnType<typeof setTimeout>
}

const entries = new Map<string, Entry>()

// Images only, SVG among them: the policy the server serves an SVG under does
// not survive into an object URL, but an <img> runs none of its script either
// way, and the address the page would otherwise show carries the asset token.
const image = /^image\/[\w.+-]+/i

async function load(url: string): Promise<string | null> {
  const token = getShellInitData()?.asset
  if (!token) return null
  const reply = await shellGet(
    url,
    // eslint-disable-next-line lingui/no-unlocalized-strings -- an HTTP header name
    [['Authorization', `Bearer ${token}`]],
    { revalidate: true }
  )
  if (!reply || reply.status !== 200) return null
  const type =
    reply.headers.find(
      ([name]) => name.toLowerCase() === 'content-type'
    )?.[1] ?? ''
  if (!image.test(type)) return null
  return URL.createObjectURL(new Blob([reply.body], { type }))
}

function acquire(url: string): Entry {
  let entry = entries.get(url)
  if (!entry) {
    const created: Entry = { users: 0, result: load(url) }
    void created.result.then((object) => {
      created.ready = object
      // A failure is not kept: the next element to show it tries again.
      if (!object && entries.get(url) === created) entries.delete(url)
    })
    entries.set(url, created)
    entry = created
  }
  entry.users++
  if (entry.timer !== undefined) {
    clearTimeout(entry.timer)
    entry.timer = undefined
  }
  return entry
}

function release(url: string, entry: Entry) {
  entry.users--
  if (entry.users > 0) return
  entry.timer = setTimeout(() => {
    if (entries.get(url) === entry) entries.delete(url)
    void entry.result.then((object) => {
      if (object) URL.revokeObjectURL(object)
    })
  }, LINGER)
}

/**
 * Fetches an image ahead of an element that may show it soon, such as the
 * neighbours of the picture a viewer shows. Through the shell it takes the
 * entry the element's useAssetImage will use, held for the linger; a page
 * loading its images itself warms the browser's cache with a plain load. In
 * the shell's frame an image the shell does not carry is left alone: the
 * frame's opaque origin keeps nothing a load would fetch.
 */
export function preloadAssetImage(src: string): void {
  const url = carriedImage(src)
  if (url) {
    release(url, acquire(url))
    return
  }
  if (isInShell() || typeof Image === 'undefined') return
  const element = new Image()
  element.src = src
}

export type AssetImageState = {
  /** What the <img> shows: undefined while the shell fetches it. */
  src: string | undefined
  /** True while the shell is fetching it. */
  pending: boolean
  /** The <img>, which a lazy image watches for nearing the screen. */
  ref: (element: Element | null) => void
}

/**
 * The source an <img> shows for an address that may be this app's own image.
 * In the shell's frame that is an object URL of bytes the shell fetched, once
 * per address however many elements show it; anywhere else, and for anything
 * the shell does not carry, the address as given. Lazy, it fetches only once
 * the element nears the screen, as the browser's loading="lazy" does.
 */
export function useAssetImage(
  src: string | null | undefined,
  lazy = false
): AssetImageState {
  const url = src ? carriedImage(src) : null
  const [element, setElement] = useState<Element | null>(null)
  const [near, setNear] = useState(!lazy)
  const [shown, setShown] = useState<{
    url: string
    object: string | null
  } | null>(null)

  useEffect(() => {
    if (!url || near || !element) return
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true)
      return
    }
    // The distance Chrome starts a lazy image at on a fast connection.
    const observer = new IntersectionObserver(
      (records) => {
        if (records.some((record) => record.isIntersecting)) {
          setNear(true)
          observer.disconnect()
        }
      },
      { rootMargin: '1250px 0px' }
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [url, near, element])

  useEffect(() => {
    if (!url || !near) return
    let live = true
    const entry = acquire(url)
    void entry.result.then((object) => {
      if (live) setShown({ url, object })
    })
    return () => {
      live = false
      release(url, entry)
    }
  }, [url, near])

  if (!src) return { src: undefined, pending: false, ref: setElement }
  if (!url) return { src, pending: false, ref: setElement }
  const object = shown?.url === url ? shown.object : entries.get(url)?.ready
  if (object !== undefined) {
    return { src: object ?? src, pending: false, ref: setElement }
  }
  return { src: undefined, pending: true, ref: setElement }
}
