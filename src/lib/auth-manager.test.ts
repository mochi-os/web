// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fakeNetwork } from '../test/fake-network'

vi.mock('./request', () => ({
  requestHelpers: {
    get: vi.fn(),
    post: vi.fn(),
    isAuthError: vi.fn(() => false),
  },
}))
vi.mock('./toast-utils', () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() },
}))

import { authManager, logoutRedirectTarget } from './auth-manager'
import { createApiResponseHandlers } from './api-response-interceptors'
import { createHttpClient } from './http-client'
import { requestHelpers } from './request'
import { useAuthStore } from '../stores/auth-store'

describe('logoutRedirectTarget', () => {
  it('sends the user to the login page with no redirect by default', () => {
    expect(logoutRedirectTarget()).toBe('/')
  })

  it('keeps a same-origin return path', () => {
    expect(logoutRedirectTarget(undefined, '/feeds/abc')).toBe(
      `/?redirect=${encodeURIComponent('/feeds/abc')}`
    )
  })

  it('drops a foreign return path: a post-login redirect is an open redirect otherwise', () => {
    expect(logoutRedirectTarget(undefined, 'https://evil.example/phish')).toBe(
      '/'
    )
    expect(logoutRedirectTarget(undefined, '//evil.example/phish')).toBe('/')
  })

  it('marks a forced logout as a re-authentication back to the current page', () => {
    expect(logoutRedirectTarget('Session expired')).toBe(
      `/?reauth=1&redirect=${encodeURIComponent(window.location.href)}`
    )
  })
})

describe('authManager', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    useAuthStore.getState().clearAuth()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.mocked(requestHelpers.get).mockReset()
  })

  it('is wired as the logout handler the moment the module loads', async () => {
    // No dynamic import in between: a 401 arriving before it resolved used to
    // fall to the bare clearAuth path instead of the manager's logout.
    const logout = vi.spyOn(authManager, 'logout').mockResolvedValue(undefined)
    useAuthStore.setState({ token: 'session-token' })
    fakeNetwork(() => ({ status: 401, body: {} }))
    const client = createHttpClient({ handlers: createApiResponseHandlers() })
    await client.get('/feeds/-/list').catch(() => {})
    expect(logout).toHaveBeenCalledWith('Session expired')
  })

  it('loads the identity into the store', async () => {
    useAuthStore.setState({ token: 'session-token', isInitialized: true })
    vi.mocked(requestHelpers.get).mockResolvedValue({
      identity: { id: 'person-1', name: 'Person One' },
    })
    await authManager.loadIdentity(true)
    expect(useAuthStore.getState().identity).toBe('person-1')
    expect(useAuthStore.getState().name).toBe('Person One')
  })

  it('marks the store initialized after a failed identity check, without re-running initialize', async () => {
    useAuthStore.setState({ token: 'session-token', isInitialized: false })
    const initialize = vi.spyOn(useAuthStore.getState(), 'initialize')
    vi.mocked(requestHelpers.get).mockRejectedValue(new Error('Network Error'))
    await authManager.loadIdentity(true)
    expect(useAuthStore.getState().isInitialized).toBe(true)
    expect(initialize).not.toHaveBeenCalled()
  })
})

// The login page keeps the Mastodon server or Bluesky handle a network
// sign-in began with (network-sign-in.ts), which would name the account to
// whoever signs in next at this browser.
describe('signing out', () => {
  const original = window.location
  let replace: ReturnType<typeof vi.fn>

  // A manager of its own for each test: one that has signed out stays
  // signed out, as the page it leaves for is a new one.
  async function manager() {
    vi.resetModules()
    return (await import('./auth-manager')).authManager
  }

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    replace = vi.fn()
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        ...original,
        href: original.href,
        origin: original.origin,
        replace,
      },
    })
    localStorage.clear()
  })
  afterEach(() => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: original,
    })
    localStorage.clear()
    sessionStorage.clear()
    vi.restoreAllMocks()
  })

  // Kept as the login page keeps them, through the one module that knows
  // where, so a move of the keys cannot leave this passing on stale ones.
  it('forgets what each network sign-in began with, before it leaves', async () => {
    const signIn = await import('./network-sign-in')
    signIn.remember('mastodon', 'mastodon.social')
    signIn.remember('bluesky', 'alice.bsky.social')
    signIn.hold('mastodon')
    localStorage.setItem('mochi:shell:theme', 'dark')
    let kept: (string | null)[] = []
    replace.mockImplementation(() => {
      kept = [
        signIn.remembered('mastodon'),
        signIn.remembered('bluesky'),
        signIn.held(),
      ]
    })
    await (await manager()).logout()
    expect(replace).toHaveBeenCalledWith('/')
    // THE POINT: gone by the time the browser leaves, the network the tab
    // held included.
    expect(kept).toEqual(['', '', null])
    expect(localStorage.getItem('mochi:shell:theme')).toBe('dark')
  })

  it('keeps them through a logout the session forced', async () => {
    const signIn = await import('./network-sign-in')
    signIn.remember('mastodon', 'mastodon.social')
    await (await manager()).logout('Session expired')
    expect(replace).toHaveBeenCalled()
    // THE POINT: the user did not sign out.
    expect(signIn.remembered('mastodon')).toBe('mastodon.social')
  })

  it('signs out where storage is refused', async () => {
    const storage = Object.getOwnPropertyDescriptor(window, 'localStorage')
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('The operation is insecure.', 'SecurityError')
      },
    })
    try {
      await (await manager()).logout()
    } finally {
      if (storage) Object.defineProperty(window, 'localStorage', storage)
      else Reflect.deleteProperty(window, 'localStorage')
    }
    // THE POINT: the refusal stops nothing.
    expect(replace).toHaveBeenCalledWith('/')
  })
})
