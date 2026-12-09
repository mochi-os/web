// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0
import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { fileKey, mintId, useResend } from './use-resend'

describe('useResend', () => {
  it('sends the same content again under the same id', () => {
    const { result } = renderHook(() => useResend())
    const first = result.current.id({ body: 'Hello' })
    expect(first).toMatch(/^[0-9a-f]{32}$/)
    expect(result.current.id({ body: 'Hello' })).toBe(first)
  })

  it('gives other content an id of its own', () => {
    const { result } = renderHook(() => useResend())
    const first = result.current.id({ body: 'Hello' })
    expect(result.current.id({ body: 'Hello there' })).not.toBe(first)
    // The first is still waiting for its resend.
    expect(result.current.id({ body: 'Hello' })).toBe(first)
  })

  it('mints anew once the content is known to have gone', () => {
    const { result } = renderHook(() => useResend())
    const first = result.current.id({ body: 'Hello' })
    result.current.done({ body: 'Hello' })
    expect(result.current.id({ body: 'Hello' })).not.toBe(first)
  })

  it('mints anew once the page shows what the id names', () => {
    const { result } = renderHook(() => useResend())
    const first = result.current.id({ body: 'Thanks!' })
    // Not yet on the page: the same content is the same send.
    expect(result.current.id({ body: 'Thanks!' }, () => false)).toBe(first)
    // On the page: the first went through, and this is a new send.
    const shown = (id: string) => id === first
    expect(result.current.id({ body: 'Thanks!' }, shown)).not.toBe(first)
  })

  it('hands back the same functions from one render to the next', () => {
    const { result, rerender } = renderHook(() => useResend())
    const before = result.current
    rerender()
    expect(result.current).toBe(before)
  })

  it('tells files apart by name, size and date, not as objects', () => {
    const a = new File(['a'], 'a.txt', { lastModified: 1 })
    const b = new File(['bb'], 'b.txt', { lastModified: 1 })
    const { result } = renderHook(() => useResend())
    const one = result.current.id({ files: [fileKey(a)] })
    expect(result.current.id({ files: [fileKey(b)] })).not.toBe(one)
    expect(
      result.current.id({
        files: [fileKey(new File(['a'], 'a.txt', { lastModified: 1 }))],
      })
    ).toBe(one)
  })

  it('mints ids of the shape servers accept, each new', () => {
    expect(mintId()).toMatch(/^[0-9a-f]{32}$/)
    expect(mintId()).not.toBe(mintId())
  })
})
