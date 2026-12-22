// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// What a network sign-in (Mastodon, Bluesky) keeps in this origin's storage,
// written in this one module: the login page keeps it and a sign-out forgets
// it, and the two must agree on where it is kept. Exported as networkSignIn.
// Storage may be refused, as it is in a sandboxed frame: nothing is then
// kept, and there is nothing to read or forget.

// The server or handle a network sign-in last began with, one key per
// provider, so the next sign-in need not ask for it again.
const REMEMBERED = 'mochi:login:'

// The network a sign-in with an account nobody holds yet came back from, held
// for the tab, whose account the login under way should add. It may cross
// full page loads before that login completes.
const HELD = 'mochi:network'

/** The server or handle `provider`'s sign-in last began with, or ''. */
export function remembered(provider: string): string {
  try {
    return localStorage.getItem(REMEMBERED + provider) ?? ''
  } catch {
    return ''
  }
}

/** Keep the server or handle `provider`'s sign-in began with. */
export function remember(provider: string, value: string): void {
  try {
    localStorage.setItem(REMEMBERED + provider, value)
  } catch {
    // Refused: the next sign-in asks again.
  }
}

/** Hold `provider` for the tab as the network the login should add. */
export function hold(provider: string): void {
  try {
    sessionStorage.setItem(HELD, provider)
  } catch {
    // Refused: nothing is held.
  }
}

/** The network the tab holds, as stored, without spending it. */
export function held(): string | null {
  try {
    return sessionStorage.getItem(HELD)
  } catch {
    return null
  }
}

/** The network the tab holds, as stored, dropping it. */
export function release(): string | null {
  try {
    const value = sessionStorage.getItem(HELD)
    sessionStorage.removeItem(HELD)
    return value
  } catch {
    return null
  }
}

/**
 * Forget every server and handle remembered and the network the tab holds,
 * as a deliberate sign-out does, so they name nothing of the account to
 * whoever signs in next. Nothing else of the origin's storage is touched.
 */
export function forget(): void {
  try {
    const keys: string[] = []
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index)
      if (key?.startsWith(REMEMBERED)) keys.push(key)
    }
    for (const key of keys) localStorage.removeItem(key)
  } catch {
    // Refused: nothing was remembered.
  }
  release()
}
