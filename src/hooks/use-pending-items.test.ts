// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { usePendingItems } from './use-pending-items'

describe('usePendingItems', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('stops counting what arrived before the list on screen was asked for, and only that', () => {
    vi.useFakeTimers({ now: 1000 })
    const { result, rerender } = renderHook(
      ({ listed }: { listed?: number }) => usePendingItems(listed),
      { initialProps: { listed: 500 as number | undefined } }
    )
    act(() => result.current.add('a'))
    vi.setSystemTime(3000)
    act(() => result.current.add('b'))
    expect(result.current.count).toBe(2)
    // A list that may lack them, then an older one held from before.
    rerender({ listed: undefined })
    rerender({ listed: 600 })
    expect(result.current.count).toBe(2)
    // Asked for between the two.
    rerender({ listed: 2000 })
    expect(result.current.count).toBe(1)
    rerender({ listed: 4000 })
    expect(result.current.count).toBe(0)
  })

  it('stops counting an item removed, and only one it counted', () => {
    const { result } = renderHook(() => usePendingItems())
    act(() => {
      result.current.add('a')
      result.current.add('b')
    })
    act(() => result.current.remove('other'))
    expect(result.current.count).toBe(2)
    act(() => result.current.remove('a'))
    expect(result.current.count).toBe(1)
    act(() => result.current.add('a'))
    expect(result.current.count).toBe(2)
  })
})
