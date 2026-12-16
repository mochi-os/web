// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, it } from 'vitest'
import {
  forget,
  hold,
  held,
  release,
  remember,
  remembered,
} from './network-sign-in'

afterEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

// Storage that refuses every use, as a sandboxed frame's does.
function refusing(name: 'localStorage' | 'sessionStorage'): () => void {
  const storage = Object.getOwnPropertyDescriptor(window, name)
  Object.defineProperty(window, name, {
    configurable: true,
    get() {
      throw new DOMException('The operation is insecure.', 'SecurityError')
    },
  })
  return () => {
    if (storage) Object.defineProperty(window, name, storage)
  }
}

describe('networkSignIn', () => {
  it('reads back the server or handle each provider began with', () => {
    expect(remembered('mastodon')).toBe('')
    remember('mastodon', 'mastodon.social')
    remember('bluesky', 'alice.bsky.social')
    expect(remembered('mastodon')).toBe('mastodon.social')
    expect(remembered('bluesky')).toBe('alice.bsky.social')
  })

  it('holds a network for the tab until it is released', () => {
    expect(held()).toBeNull()
    hold('bluesky')
    expect(held()).toBe('bluesky')
    expect(held()).toBe('bluesky')
    expect(release()).toBe('bluesky')
    expect(held()).toBeNull()
    expect(release()).toBeNull()
  })

  it("forgets every provider's value and the held network, and nothing else", () => {
    remember('mastodon', 'mastodon.social')
    remember('bluesky', 'alice.bsky.social')
    hold('mastodon')
    localStorage.setItem('mochi:language', 'de')
    sessionStorage.setItem('mochi:other', 'kept')
    forget()
    expect(remembered('mastodon')).toBe('')
    expect(remembered('bluesky')).toBe('')
    expect(held()).toBeNull()
    expect(localStorage.getItem('mochi:language')).toBe('de')
    expect(sessionStorage.getItem('mochi:other')).toBe('kept')
  })

  it('keeps, reads and forgets nothing, silently, where storage is refused', () => {
    const local = refusing('localStorage')
    const session = refusing('sessionStorage')
    try {
      expect(() => remember('mastodon', 'mastodon.social')).not.toThrow()
      expect(remembered('mastodon')).toBe('')
      expect(() => hold('mastodon')).not.toThrow()
      expect(held()).toBeNull()
      expect(release()).toBeNull()
      expect(() => forget()).not.toThrow()
    } finally {
      local()
      session()
    }
  })
})
