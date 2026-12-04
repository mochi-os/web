// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// A part loads when first wanted, a failed load is forgotten so the next want
// asks again, and the idle preload stays off while fetching ahead is not
// allowed.

import { afterEach, describe, it, expect, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { lazyPart, preloadWhenIdle, useLazyPart } from './lazy-part'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('lazyPart', () => {
  it('imports once, however often it is asked', async () => {
    const importer = vi.fn(() => Promise.resolve({ value: 1 }))
    const part = lazyPart(importer)

    expect(part.current()).toBeNull()
    await Promise.all([part.load(), part.load()])
    part.preload()

    expect(importer).toHaveBeenCalledTimes(1)
    expect(part.current()).toEqual({ value: 1 })
  })

  it('forgets a failed import, so the next load asks again', async () => {
    const importer = vi
      .fn<() => Promise<{ value: number }>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ value: 2 })
    const part = lazyPart(importer)

    await expect(part.load()).rejects.toThrow('offline')
    expect(part.current()).toBeNull()
    await expect(part.load()).resolves.toEqual({ value: 2 })
    expect(importer).toHaveBeenCalledTimes(2)
  })
})

describe('useLazyPart', () => {
  it('loads nothing until wanted, then hands back the module', async () => {
    const importer = vi.fn(() => Promise.resolve({ value: 3 }))
    const part = lazyPart(importer)
    const { result, rerender } = renderHook(
      ({ wanted }) => useLazyPart(part, wanted),
      { initialProps: { wanted: false } }
    )

    expect(importer).not.toHaveBeenCalled()
    expect(result.current).toBeNull()

    rerender({ wanted: true })
    await waitFor(() => expect(result.current).toEqual({ value: 3 }))
  })

  it('reports a failed load, and loads on the next want', async () => {
    const importer = vi
      .fn<() => Promise<{ value: number }>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ value: 4 })
    const part = lazyPart(importer)
    const onError = vi.fn()
    const { result, rerender } = renderHook(
      ({ wanted }) => useLazyPart(part, wanted, onError),
      { initialProps: { wanted: true } }
    )

    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1))
    expect(result.current).toBeNull()

    // The owner closes on failure; the next open asks again
    rerender({ wanted: false })
    rerender({ wanted: true })
    await waitFor(() => expect(result.current).toEqual({ value: 4 }))
  })
})

describe('preloadWhenIdle', () => {
  it('asks for the part when the browser is idle', async () => {
    const importer = vi.fn(() => Promise.resolve({}))
    const part = lazyPart(importer)
    let idle: (() => void) | undefined
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => {
      idle = callback
      return 1
    })
    vi.stubGlobal('cancelIdleCallback', () => {})

    preloadWhenIdle(part)
    expect(importer).not.toHaveBeenCalled()
    await act(async () => idle?.())
    expect(importer).toHaveBeenCalledTimes(1)
  })

  it('does not fetch ahead offline', () => {
    const importer = vi.fn(() => Promise.resolve({}))
    const idle = vi.fn(() => 1)
    vi.stubGlobal('requestIdleCallback', idle)
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)

    preloadWhenIdle(lazyPart(importer))

    expect(idle).not.toHaveBeenCalled()
    expect(importer).not.toHaveBeenCalled()
  })
})
