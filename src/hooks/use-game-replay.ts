// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Step state for replaying an ended game, shared by chess and go. The app owns
// the positions; this owns which one is showing and the keys that move it.

import { useCallback, useEffect, useState } from 'react'

// Where focus means the keys belong to something else. The boards themselves
// take the arrows to move a cursor and call preventDefault, which the check on
// defaultPrevented below already respects.
const OWNS_KEYS =
  "input, textarea, select, [contenteditable='true'], [role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox'], [role='combobox'], [role='application']"

export interface GameReplay {
  /** The position showing, from 0 (the start) to `last`. */
  index: number
  /** The index of the final position. -1 when there is nothing to replay. */
  lastIndex: number
  atStart: boolean
  atEnd: boolean
  first: () => void
  back: () => void
  forward: () => void
  last: () => void
  /** Show the position at `index`, held to the range. */
  goTo: (index: number) => void
}

interface UseGameReplayOptions {
  /** Listen for the arrow, Home and End keys. Defaults to true. */
  keyboard?: boolean
}

/**
 * `count` is the number of positions, the start included, so a game of 40
 * moves has 41. The replay opens on the final position, and goes back there
 * whenever the count changes, which is a different game or a new record.
 */
export function useGameReplay(
  count: number,
  { keyboard = true }: UseGameReplayOptions = {}
): GameReplay {
  const lastIndex = Math.max(-1, count - 1)
  const [state, setState] = useState({ count, index: lastIndex })

  // Reset during render rather than in an effect, so the first paint after a
  // new record never shows an index past its end.
  let index = state.index
  if (state.count !== count) {
    index = lastIndex
    setState({ count, index })
  }

  const go = useCallback(
    (next: (index: number) => number) =>
      setState((s) => ({
        ...s,
        index: Math.min(Math.max(next(s.index), 0), Math.max(0, s.count - 1)),
      })),
    []
  )

  const first = useCallback(() => go(() => 0), [go])
  const back = useCallback(() => go((i) => i - 1), [go])
  const forward = useCallback(() => go((i) => i + 1), [go])
  const last = useCallback(() => go(() => Number.MAX_SAFE_INTEGER), [go])
  const goTo = useCallback((index: number) => go(() => index), [go])

  useEffect(() => {
    if (!keyboard || count < 2) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      const target = e.target as HTMLElement | null
      if (target?.isContentEditable || target?.closest?.(OWNS_KEYS)) return

      const step = {
        ArrowLeft: back,
        ArrowRight: forward,
        Home: first,
        End: last,
      }[e.key]
      if (!step) return
      e.preventDefault()
      step()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [keyboard, count, first, back, forward, last])

  return {
    index,
    lastIndex,
    atStart: index <= 0,
    atEnd: index >= lastIndex,
    first,
    back,
    forward,
    last,
    goTo,
  }
}
