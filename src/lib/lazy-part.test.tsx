// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// A part loads when first wanted, a failed load is forgotten so the next want
// asks again, and the idle preload stays off while fetching ahead is not
// allowed.

import { afterEach, describe, it, expect, vi } from 'vitest'
import { useRef } from 'react'
import { act, render, renderHook, waitFor } from '@testing-library/react'
import {
  lazyPart,
  preloadWhenIdle,
  useFocusOnArrival,
  useLazyPart,
} from './lazy-part'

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

// A dialog open while its part loads holds only its close button, which it
// focused; the part arriving takes the focus to its first control.
describe('useFocusOnArrival', () => {
  function Dialog({
    part,
    closeFirst = false,
    obstacles = false,
  }: {
    part: boolean
    /** The close button takes the focus as the dialog mounts */
    closeFirst?: boolean
    /** Controls ahead of the part's field that cannot take the focus */
    obstacles?: boolean
  }) {
    const content = useRef<HTMLDivElement>(null)
    useFocusOnArrival(content, part || null)
    return (
      <div ref={content} tabIndex={-1}>
        {part && obstacles && (
          <>
            <div aria-hidden='true'>
              <button>Hidden</button>
            </div>
            <button
              ref={(button) => {
                if (button) button.focus = () => {}
              }}
            >
              Refusing
            </button>
          </>
        )}
        {part && <input aria-label='Body' />}
        <button autoFocus={closeFirst}>Close</button>
      </div>
    )
  }

  it('moves the focus from the close button to the part as it arrives', () => {
    const { rerender, getByRole, getByLabelText } = render(
      <Dialog part={false} />
    )
    getByRole('button', { name: 'Close' }).focus()
    rerender(<Dialog part />)
    expect(document.activeElement).toBe(getByLabelText('Body'))
  })

  it('passes over controls that cannot take the focus', () => {
    const { rerender, getByRole, getByLabelText } = render(
      <Dialog part={false} obstacles />
    )
    getByRole('button', { name: 'Close' }).focus()
    rerender(<Dialog part obstacles />)
    expect(document.activeElement).toBe(getByLabelText('Body'))
  })

  it('leaves the focus alone where the part was there as the dialog opened', () => {
    const { getByRole } = render(<Dialog part closeFirst />)
    expect(document.activeElement).toBe(getByRole('button', { name: 'Close' }))
  })

  it('leaves a focus outside the dialog alone', () => {
    const outside = document.createElement('button')
    document.body.append(outside)
    outside.focus()
    try {
      const { rerender } = render(<Dialog part={false} />)
      rerender(<Dialog part />)
      expect(document.activeElement).toBe(outside)
    } finally {
      outside.remove()
    }
  })

  it('leaves a field of the dialog that has the focus alone', () => {
    function Titled({ part }: { part: boolean }) {
      const content = useRef<HTMLDivElement>(null)
      useFocusOnArrival(content, part || null)
      return (
        <div ref={content}>
          <input aria-label='Title' />
          {part && <input aria-label='Body' />}
        </div>
      )
    }
    const { rerender, getByLabelText } = render(<Titled part={false} />)
    getByLabelText('Title').focus()
    rerender(<Titled part />)
    expect(document.activeElement).toBe(getByLabelText('Title'))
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
