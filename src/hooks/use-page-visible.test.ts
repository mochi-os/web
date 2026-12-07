// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { usePageVisible } from './use-page-visible'

function show(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state,
  })
  document.dispatchEvent(new Event('visibilitychange'))
}

describe('usePageVisible', () => {
  afterEach(() => show('visible'))

  it('follows the page as it is hidden and shown again', () => {
    show('visible')
    const { result } = renderHook(() => usePageVisible())
    expect(result.current).toBe(true)
    act(() => show('hidden'))
    expect(result.current).toBe(false)
    act(() => show('visible'))
    expect(result.current).toBe(true)
  })
})
