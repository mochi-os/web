// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, it, vi } from 'vitest'
import { getBrowserName, subscribe } from './push'

// The server's key, and another the browser may have subscribed against.
const SERVER = 'BAECAwQ'
const OTHER = 'CQgHBgU'

function bytes(base64: string): ArrayBuffer {
  const raw = atob(base64.replace(/-/g, '+').replace(/_/g, '/') + '=')
  return Uint8Array.from(raw, (c) => c.charCodeAt(0)).buffer
}

function browser(existing: { key: ArrayBuffer | null } | null) {
  const unsubscribe = vi.fn(async () => true)
  const current = existing
    ? { options: { applicationServerKey: existing.key }, unsubscribe }
    : null
  const fresh = { options: { applicationServerKey: bytes(SERVER) } }
  const manager = {
    getSubscription: vi.fn(async () => current),
    subscribe: vi.fn(async () => fresh),
  }
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      register: vi.fn(async () => ({ pushManager: manager })),
      ready: Promise.resolve(),
    },
  })
  Object.defineProperty(window, 'PushManager', {
    configurable: true,
    value: function PushManager() {},
  })
  return { manager, unsubscribe, current, fresh }
}

afterEach(() => {
  Reflect.deleteProperty(navigator, 'serviceWorker')
  Reflect.deleteProperty(window, 'PushManager')
})

describe('subscribe', () => {
  it('keeps a subscription made against the server key', async () => {
    const b = browser({ key: bytes(SERVER) })
    expect(await subscribe(SERVER)).toBe(b.current)
    expect(b.unsubscribe).not.toHaveBeenCalled()
    expect(b.manager.subscribe).not.toHaveBeenCalled()
  })

  it('replaces a subscription made against another key', async () => {
    const b = browser({ key: bytes(OTHER) })
    expect(await subscribe(SERVER)).toBe(b.fresh)
    expect(b.unsubscribe).toHaveBeenCalledOnce()
    expect(b.manager.subscribe).toHaveBeenCalledOnce()
  })

  it('keeps a subscription whose browser does not report its key', async () => {
    const b = browser({ key: null })
    expect(await subscribe(SERVER)).toBe(b.current)
    expect(b.unsubscribe).not.toHaveBeenCalled()
  })

  it('subscribes when there is no subscription', async () => {
    const b = browser(null)
    expect(await subscribe(SERVER)).toBe(b.fresh)
    expect(b.manager.subscribe).toHaveBeenCalledOnce()
  })
})

// The name labels the browser's notification account in the menu.
describe('getBrowserName', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const named = (agent: string) => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(agent)
    return getBrowserName()
  }

  it('names Opera and Edge, whose user agents name Chrome too', () => {
    const chrome =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
    expect(named(chrome + ' OPR/115.0.0.0')).toBe('Opera')
    expect(named(chrome + ' Edg/130.0.0.0')).toBe('Edge')
    expect(named(chrome)).toBe('Chrome')
  })
})
