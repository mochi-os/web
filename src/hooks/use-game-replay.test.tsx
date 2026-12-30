// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect } from 'vitest'
import { act, fireEvent, render, renderHook } from '@testing-library/react'
import { useGameReplay } from './use-game-replay'

function press(key: string, target: Element | Window = window) {
  act(() => {
    fireEvent.keyDown(target, { key })
  })
}

describe('useGameReplay', () => {
  it('opens on the final position', () => {
    const { result } = renderHook(() => useGameReplay(5))
    expect(result.current).toMatchObject({
      index: 4,
      lastIndex: 4,
      atEnd: true,
      atStart: false,
    })
  })

  it('steps and stops at both ends', () => {
    const { result } = renderHook(() => useGameReplay(3))
    act(() => result.current.forward())
    expect(result.current.index).toBe(2)
    act(() => result.current.back())
    act(() => result.current.back())
    act(() => result.current.back())
    expect(result.current.index).toBe(0)
    expect(result.current.atStart).toBe(true)
    act(() => result.current.last())
    expect(result.current.index).toBe(2)
    act(() => result.current.first())
    expect(result.current.index).toBe(0)
  })

  it('jumps to a position, held to the range', () => {
    const { result } = renderHook(() => useGameReplay(5))
    act(() => result.current.goTo(2))
    expect(result.current.index).toBe(2)
    act(() => result.current.goTo(99))
    expect(result.current.index).toBe(4)
  })

  it('goes back to the end when the record changes', () => {
    const { result, rerender } = renderHook(({ n }) => useGameReplay(n), {
      initialProps: { n: 4 },
    })
    act(() => result.current.first())
    rerender({ n: 6 })
    expect(result.current.index).toBe(5)
  })

  it('follows the arrow, Home and End keys', () => {
    const { result } = renderHook(() => useGameReplay(4))
    press('ArrowLeft')
    expect(result.current.index).toBe(2)
    press('Home')
    expect(result.current.index).toBe(0)
    press('ArrowRight')
    expect(result.current.index).toBe(1)
    press('End')
    expect(result.current.index).toBe(3)
  })

  it('leaves the keys alone while typing or when the board took them', () => {
    const { result } = renderHook(() => useGameReplay(4))
    const { container } = render(
      <div>
        <textarea />
        <div role='application' tabIndex={0} />
      </div>
    )
    press('ArrowLeft', container.querySelector('textarea')!)
    press('ArrowLeft', container.querySelector('[role=application]')!)
    expect(result.current.index).toBe(3)

    act(() => {
      const event = new KeyboardEvent('keydown', {
        key: 'ArrowLeft',
        cancelable: true,
      })
      event.preventDefault()
      window.dispatchEvent(event)
    })
    expect(result.current.index).toBe(3)
  })

  it('has nothing to step through with one position', () => {
    const { result } = renderHook(() => useGameReplay(1))
    expect(result.current).toMatchObject({
      index: 0,
      atStart: true,
      atEnd: true,
    })
    press('ArrowLeft')
    expect(result.current.index).toBe(0)
  })
})
