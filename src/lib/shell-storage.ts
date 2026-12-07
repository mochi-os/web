// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Shell storage: async localStorage proxy for sandboxed iframe apps.
// When in shell, localStorage is unavailable (opaque origin), so we relay
// via postMessage to the shell which namespaces keys by app ID.
// When not in shell, uses real localStorage directly.

import { fromShell, isInShell, shellRequest } from './shell-bridge'
import { getAppIdentifier, getAppPath } from './app-path'

// The prefixes an app's keys sit under on the direct path, the one a page
// outside the shell takes (an anonymous visit, the login app); the first is
// the one written. The shell keys an app's values on its id, `app:<id>:`
// (shell.js storagePrefix), and so does this path, with the id core names in
// the page, so a value written in one is seen by the other whatever address
// the app was reached by. Keys kept before under the app's path,
// `app:<path>:`, are read where the id's holds nothing and removed with it,
// for one release, as the shell reads its own. A page from a core that names
// no id keeps the path's. Not applied in the shell, or it prefixes twice.
function prefixes(): string[] {
  const path = `app:${getAppPath().replace(/^\//, '')}:`
  const identifier = getAppIdentifier()
  if (!identifier) return [path]
  const prefix = `app:${identifier}:`
  return prefix === path ? [prefix] : [prefix, path]
}

// The value kept for key on the direct path, under the id's prefix or else
// the path's.
function stored(key: string): string | null {
  for (const prefix of prefixes()) {
    const value = localStorage.getItem(prefix + key)
    if (value !== null) return value
  }
  return null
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
      return stored(key)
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
      localStorage.setItem(prefixes()[0] + key, value)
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
    // Under the path's prefix too: left there, the key would be read back
    // through the fallback once the id's copy is gone.
    try {
      for (const prefix of prefixes()) localStorage.removeItem(prefix + key)
    } catch {
      // Ignore storage errors
    }
    return
  }
  shellRequest({ type: 'storage.remove', key })
}
