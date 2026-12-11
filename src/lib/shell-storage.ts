// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Shell storage: async localStorage proxy for sandboxed iframe apps.
// When in shell, localStorage is unavailable (opaque origin), so we relay
// via postMessage to the shell which namespaces keys by app ID.
// When not in shell, uses real localStorage directly.

import { fromShell, isInShell, shellRequest } from './shell-bridge'
import { getAppIdentifier, getAppPath } from './app-path'

// The prefix an app's keys sit under on the direct path, the one a page
// outside the shell takes (an anonymous visit, the login app). The shell keys
// an app's values on its id, `app:<id>:` (shell.js storagePrefix), and so does
// this path, with the id core names in the page, so a value written in one is
// seen by the other whatever address the app was reached by. Every app built
// on this library requires a core that names the id, so a page without one
// was served outside core's page path (a frame core serves bare, opened
// unsandboxed): it keeps nothing, as any key it chose would be shared with
// whatever else lands there. Not applied in the shell, or it prefixes twice.
function prefix(): string | null {
  const identifier = getAppIdentifier()
  if (!identifier) return null
  const own = `app:${identifier}:`
  const path = `app:${getAppPath().replace(/^\//, '')}:`
  if (own !== path) move(path, own)
  return own
}

// Pages before the id kept an app's values under its path. They move to the
// id's prefix the first time this page touches storage, as the shell moves
// its own (storageMove), so a value the app only ever reads survives and
// nothing is left under the old prefix. A key the id's prefix already holds
// was written since and is kept; the old copy goes either way. One that
// cannot be written (the pool is full) stays, to move on a later load.
const moved = new Set<string>()
function move(from: string, to: string): void {
  if (moved.has(from)) return
  moved.add(from)
  try {
    const names: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i)
      if (name?.startsWith(from)) names.push(name)
    }
    for (const name of names) {
      const key = to + name.slice(from.length)
      const value = localStorage.getItem(name)
      try {
        if (value !== null && localStorage.getItem(key) === null)
          localStorage.setItem(key, value)
        localStorage.removeItem(name)
      } catch {
        // Left for a later load
      }
    }
  } catch {
    // Ignore storage errors
  }
}

let requestId = 0
const pendingRequests = new Map<number, (value: string | null) => void>()

// Listen for storage results from shell
if (typeof window !== 'undefined') {
  window.addEventListener('message', (event: MessageEvent) => {
    // Only the shell (our direct parent) may answer: request ids are a plain
    // counter; fromShell pins the source window and the origin.
    if (!fromShell(event)) return
    const data = event.data
    if (!data || data.type !== 'storage.result') return

    const resolver = pendingRequests.get(data.id)
    if (resolver) {
      pendingRequests.delete(data.id)
      resolver(data.value ?? null)
    }
  })
}

/** Get an item from storage (async when in shell, sync-wrapped otherwise) */
export async function getItem(key: string): Promise<string | null> {
  return (await readItem(key)) ?? null
}

/**
 * Read an item as getItem does, but answer undefined when the shell does not
 * answer within 2 seconds, which says nothing of what is stored; null is
 * nothing stored. For useShellStorage, which must not write over a value it
 * could not read.
 */
export async function readItem(
  key: string
): Promise<string | null | undefined> {
  if (!isInShell()) {
    try {
      const own = prefix()
      return own === null ? null : localStorage.getItem(own + key)
    } catch {
      return null
    }
  }

  return new Promise((resolve) => {
    const id = ++requestId
    pendingRequests.set(id, resolve)
    shellRequest({ type: 'storage.get', id, key })

    setTimeout(() => {
      if (pendingRequests.has(id)) {
        pendingRequests.delete(id)
        resolve(undefined)
      }
    }, 2000)
  })
}

/** Set an item in storage */
export function setItem(key: string, value: string): void {
  if (!isInShell()) {
    try {
      const own = prefix()
      if (own !== null) localStorage.setItem(own + key, value)
    } catch {
      // Ignore storage errors
    }
    return
  }
  shellRequest({ type: 'storage.set', key, value })
}

/** Remove an item from storage */
export function removeItem(key: string): void {
  if (!isInShell()) {
    try {
      const own = prefix()
      if (own !== null) localStorage.removeItem(own + key)
    } catch {
      // Ignore storage errors
    }
    return
  }
  shellRequest({ type: 'storage.remove', key })
}
