// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { usePendingItems } from './use-pending-items'

describe('usePendingItems', () => {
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
