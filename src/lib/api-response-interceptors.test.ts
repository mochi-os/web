// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { i18n } from '@lingui/core'
import { fakeNetwork } from '../test/fake-network'

vi.mock('./toast-utils', () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() },
}))

import {
  createApiResponseHandlers,
  setLogoutHandler,
} from './api-response-interceptors'
import { createHttpClient } from './http-client'
import { HttpError } from './http'
import { useAuthStore } from '../stores/auth-store'
import { toast } from './toast-utils'

// A client whose every request is answered with a fixed status and body, so
// the handlers run against the real client without a network.
function clientAnswering(
  status: number,
  data: unknown,
  options?: Parameters<typeof createApiResponseHandlers>[0]
) {
  fakeNetwork(() => ({ status, body: data }))
  return createHttpClient({ handlers: createApiResponseHandlers(options) })
}

describe('response interceptors', () => {
  const logout = vi.fn()

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    setLogoutHandler(logout)
    useAuthStore.setState({ token: 'session-token' })
  })
  afterEach(() => {
    vi.clearAllMocks()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    useAuthStore.setState({ token: '' })
  })

  it('a 401 on an ordinary endpoint with a live session logs the user out', async () => {
    await clientAnswering(401, {})
      .get('/feeds/-/list')
      .catch(() => {})
    expect(logout).toHaveBeenCalledWith('Session expired')
  })

  // A 401 that is not core's word on the session is an app's answer, possibly
  // relaying another server's, and only core can say the session has ended.
  describe('a 401 signs out only when it is about this session', () => {
    // Answers the request with [status] and [body], and core's identity
    // check with [identity] (a status, or a dropped connection).
    function network(status: number, body: unknown, identity: number | 'lost') {
      return fakeNetwork((request) => {
        if (request.url === '/_/identity') {
          if (identity === 'lost') {
            return Promise.reject(new TypeError('Failed to fetch'))
          }
          return { status: identity, body: {} }
        }
        return { status, body }
      })
    }
    const client = () =>
      createHttpClient({ handlers: createApiResponseHandlers() })

    it("signs out on core's own refusal without asking again", async () => {
      const { sent } = network(
        401,
        {
          error: 'authentication_required',
          message: 'Authentication required',
        },
        200
      )
      await client()
        .get('/_/shell')
        .catch(() => {})
      expect(logout).toHaveBeenCalledWith('Session expired')
      expect(sent.map((request) => request.url)).not.toContain('/_/identity')
    })

    it("does not take core's words from an app, which may be relaying a peer", async () => {
      const { sent } = network(
        401,
        {
          error: 'authentication_required',
          message: 'Authentication required',
        },
        200
      )
      await client()
        .get('/forums/x/-/posts')
        .catch(() => {})
      expect(logout).not.toHaveBeenCalled()
      expect(sent.map((request) => request.url)).toContain('/_/identity')
    })

    it('keeps the session when an app answers 401 and core still knows it', async () => {
      const { sent } = network(401, { error: 'Access denied' }, 200)
      const failure = await client()
        .get('/forums/x/-/posts')
        .catch((e: unknown) => e)
      expect(logout).not.toHaveBeenCalled()
      expect(useAuthStore.getState().token).toBe('session-token')
      expect((failure as HttpError).response?.status).toBe(401)
      const check = sent.find((request) => request.url === '/_/identity')
      expect(check?.method).toBe('GET')
      expect(check?.headers.authorization).toBe('Bearer session-token')
    })

    it('signs out when core says the session has ended too', async () => {
      network(401, { error: 'Access denied' }, 401)
      await client()
        .get('/forums/x/-/posts')
        .catch(() => {})
      expect(logout).toHaveBeenCalledWith('Session expired')
    })

    it('keeps the session when core cannot be asked', async () => {
      network(401, { error: 'Access denied' }, 'lost')
      await client()
        .get('/forums/x/-/posts')
        .catch(() => {})
      expect(logout).not.toHaveBeenCalled()
    })

    it('asks core once for 401s that arrive together', async () => {
      const { sent } = network(401, { error: 'Access denied' }, 200)
      const answers = client()
      await Promise.all([
        answers.get('/forums/x/-/posts').catch(() => {}),
        answers.get('/feeds/y/-/posts').catch(() => {}),
      ])
      expect(
        sent.filter((request) => request.url === '/_/identity')
      ).toHaveLength(1)
    })
  })

  it('a 401 on the login flow itself is the flow answering, not an expired session', async () => {
    await clientAnswering(401, {})
      .post('/_/auth/login')
      .catch(() => {})
    expect(logout).not.toHaveBeenCalled()
  })

  it('a 401 under a path that merely contains "auth" still logs out', async () => {
    // "/author/…" is not an auth endpoint; the substring match this replaced
    // suppressed the logout here.
    await clientAnswering(401, {})
      .get('/forums/-/author/x')
      .catch(() => {})
    expect(logout).toHaveBeenCalled()
  })

  it('a 401 with no session was anonymous access, so nothing to expire', async () => {
    useAuthStore.setState({ token: '' })
    await clientAnswering(401, {})
      .get('/feeds/-/list')
      .catch(() => {})
    expect(logout).not.toHaveBeenCalled()
  })

  it('suppress401Handling leaves the session alone', async () => {
    await clientAnswering(401, {}, { suppress401Handling: true })
      .get('/feeds/-/list')
      .catch(() => {})
    expect(logout).not.toHaveBeenCalled()
  })

  it('a 200 carrying a web page is a routing mistake, and fails', async () => {
    const page =
      '<!doctype html><html><head><title>Mochi</title></head><body></body></html>'
    const failure = await clientAnswering(200, page)
      .get('/feeds/-/lists')
      .catch((e) => e)
    expect(failure).toBeInstanceOf(Error)
    expect(failure.message).toMatch(/web page/)
  })

  it('a 500 toasts by default and is silent when the caller opts out', async () => {
    await clientAnswering(500, { error: 'boom' })
      .post('/x')
      .catch(() => {})
    expect(toast.error).toHaveBeenCalledTimes(1)
    vi.mocked(toast.error).mockClear()
    await clientAnswering(
      500,
      { error: 'boom' },
      { defaultShowGlobalErrorToast: false }
    )
      .post('/x')
      .catch(() => {})
    expect(toast.error).not.toHaveBeenCalled()
  })

  // Core answers { error: <code>, message: <text in the user's language> }:
  // the toast says the text, never the code.
  it("describes a 500, 502, 503 or 409 with the server's message, not its code", async () => {
    for (const status of [500, 502, 503, 409]) {
      vi.mocked(toast.error).mockClear()
      await clientAnswering(status, {
        error: 'restore_failed',
        message: 'La restauration a échoué',
      })
        .post('/x')
        .catch(() => {})
      expect([status, vi.mocked(toast.error).mock.calls[0]?.[1]]).toEqual([
        status,
        { description: 'La restauration a échoué' },
      ])
    }
  })

  it('toasts a dropped connection, but not a request that was never sent', async () => {
    fakeNetwork(() => Promise.reject(new TypeError('Failed to fetch')))
    const client = createHttpClient({ handlers: createApiResponseHandlers() })
    await client.post('/x', {}).catch(() => {})
    expect(toast.error).toHaveBeenCalledTimes(1)
    vi.mocked(toast.error).mockClear()

    // A header the browser refuses fails before anything leaves: the
    // caller's fault, returned as it was thrown, with no toast and no logout.
    const refused = await client
      .post('/x', {}, { headers: { 'X-Name': 'Zoë ✓' } })
      .catch((e: unknown) => e)
    expect(refused).toBeInstanceOf(TypeError)
    expect(toast.error).not.toHaveBeenCalled()
    expect(logout).not.toHaveBeenCalled()
  })

  // A request can fail before the app's catalogue has loaded, when Lingui
  // throws for any message: the failure passes through as it came, with its
  // status, and nothing is toasted into a page that has not drawn yet.
  it('passes a failure through untouched and toasts nothing before a locale is active', async () => {
    vi.spyOn(i18n, 'locale', 'get').mockReturnValue('')
    for (const status of [409, 500, 502]) {
      const failure = await clientAnswering(status, { error: 'boom' })
        .post('/x')
        .catch((e: unknown) => e)
      expect(failure).toBeInstanceOf(HttpError)
      expect((failure as HttpError).response?.status).toBe(status)
    }
    const html = await clientAnswering(200, '<!doctype html><html></html>')
      .get('/x')
      .catch((e: unknown) => e)
    expect((html as Error).message).not.toMatch(/Lingui/)

    fakeNetwork(() => Promise.reject(new TypeError('Failed to fetch')))
    const offline = createHttpClient({ handlers: createApiResponseHandlers() })
    const lost = await offline.post('/x', {}).catch((e: unknown) => e)
    expect((lost as HttpError).code).toBe('ERR_NETWORK')

    // With no logout handler the interceptor clears the session itself and
    // would say so in a toast.
    setLogoutHandler(undefined as never)
    const expired = await clientAnswering(401, {})
      .get('/feeds/-/list')
      .catch((e: unknown) => e)
    expect((expired as HttpError).response?.status).toBe(401)
    expect(useAuthStore.getState().token).toBe('')
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('never toasts a query-style request: the section owning it shows the error', async () => {
    await clientAnswering(500, { error: 'boom' })
      .get('/x')
      .catch(() => {})
    expect(toast.error).not.toHaveBeenCalled()
  })
})
