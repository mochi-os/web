// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// A part whose file the server no longer has came from an older build: the
// user is told the app was updated and offered a reload. Every other failure
// still reads as the connection.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reportPartFailure } from './part-failure'

const shown = vi.hoisted(() => ({
  error: vi.fn(),
  info: vi.fn(),
  dismiss: vi.fn(),
}))
const carried = vi.hoisted(() => ({ shellGet: vi.fn() }))
const recovery = vi.hoisted(() => ({ reloadPage: vi.fn() }))
const shell = vi.hoisted(() => ({ isInShell: vi.fn(() => false) }))

vi.mock('./toast-utils', () => ({ toast: shown }))
vi.mock('./shell-fetch', () => carried)
vi.mock('./shell-bridge', () => shell)
vi.mock('./page-load-recovery', async (actual) => ({
  ...(await actual<typeof import('./page-load-recovery')>()),
  reloadPage: recovery.reloadPage,
}))

const CONNECTION = 'Please check your internet connection and try again.'
const UPDATED = 'This app has been updated. Reload to get the new version.'
const FILE = '/feeds/assets/new-post-form-CSvmoOIC.js'
// As the frame's loader words it
const gone = new Error('Failed to fetch dynamically imported module: ' + FILE)

const answer = (status: number) =>
  vi.fn(() => Promise.resolve(new Response('', { status })))

beforeEach(() => {
  carried.shellGet.mockResolvedValue(null)
  shell.isInShell.mockReturnValue(false)
})

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    get: () => true,
  })
})

describe('reportPartFailure', () => {
  it('says the app was updated when the server no longer has the file', async () => {
    const fetch = answer(404)
    vi.stubGlobal('fetch', fetch)

    await reportPartFailure(gone)

    expect(fetch).toHaveBeenCalledWith(new URL(FILE, document.baseURI).href, {
      cache: 'no-store',
    })
    expect(shown.error).not.toHaveBeenCalled()
    expect(shown.info).toHaveBeenCalledWith(UPDATED, expect.anything())
  })

  it('reloads the page from the toast', async () => {
    vi.stubGlobal('fetch', answer(404))
    shell.isInShell.mockReturnValue(true)

    await reportPartFailure(gone)
    const [, options] = shown.info.mock.calls[0]
    expect(options.action.label).toBe('Reload')
    options.action.onClick()

    expect(recovery.reloadPage).toHaveBeenCalledWith(true)
  })

  it('asks through the shell where it carries the request', async () => {
    const fetch = answer(200)
    vi.stubGlobal('fetch', fetch)
    carried.shellGet.mockResolvedValue({
      status: 404,
      headers: [],
      body: new ArrayBuffer(0),
    })

    await reportPartFailure(gone)

    expect(carried.shellGet).toHaveBeenCalledWith(
      new URL(FILE, document.baseURI).href,
      [],
      { revalidate: true }
    )
    expect(fetch).not.toHaveBeenCalled()
    expect(shown.info).toHaveBeenCalledWith(UPDATED, expect.anything())
  })

  it('blames the connection when the file is still there', async () => {
    // THE POINT: a dropped download of a file that exists is not an update,
    // and a reload would not be what fixes it.
    vi.stubGlobal('fetch', answer(200))

    await reportPartFailure(gone)

    expect(shown.info).not.toHaveBeenCalled()
    expect(shown.error).toHaveBeenCalledWith(CONNECTION)
  })

  it('blames the connection when the server cannot be reached', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch')))
    )

    await reportPartFailure(gone)

    expect(shown.error).toHaveBeenCalledWith(CONNECTION)
  })

  it('blames the connection after 5 s without an answer', async () => {
    vi.useFakeTimers()
    try {
      carried.shellGet.mockReturnValue(new Promise(() => {}))

      const told = reportPartFailure(gone)
      await vi.advanceTimersByTimeAsync(4999)
      expect(shown.error).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      await told

      expect(shown.error).toHaveBeenCalledExactlyOnceWith(CONNECTION)
      expect(shown.info).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('takes the last message away as the next one shows', async () => {
    shown.error.mockReturnValueOnce('first')
    vi.stubGlobal('fetch', answer(200))
    await reportPartFailure(gone)
    shown.dismiss.mockClear()

    vi.stubGlobal('fetch', answer(404))
    await reportPartFailure(gone)

    expect(shown.dismiss).toHaveBeenCalledExactlyOnceWith('first')
    expect(shown.info).toHaveBeenCalledTimes(1)
  })

  it('asks nothing while offline', async () => {
    const fetch = answer(404)
    vi.stubGlobal('fetch', fetch)
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      get: () => false,
    })

    await reportPartFailure(gone)

    expect(carried.shellGet).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
    expect(shown.error).toHaveBeenCalledWith(CONNECTION)
  })

  it('blames the connection when the message names no file', async () => {
    // Safari's message for a failed dynamic import
    const fetch = answer(404)
    vi.stubGlobal('fetch', fetch)

    await reportPartFailure(new TypeError('Importing a module script failed.'))

    expect(fetch).not.toHaveBeenCalled()
    expect(shown.error).toHaveBeenCalledWith(CONNECTION)
  })

  it('blames the connection for an error that is not a failed load', async () => {
    const fetch = answer(404)
    vi.stubGlobal('fetch', fetch)

    await reportPartFailure(new Error('x is not a function /feeds/assets/a.js'))

    expect(fetch).not.toHaveBeenCalled()
    expect(shown.error).toHaveBeenCalledWith(CONNECTION)
  })
})
