// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// The moves of a chess or go game in numbered pairs, first player then second.
// On an ended game each move is a button that shows the position after it;
// on a live one the list only reads. Move labels arrive from the app (chess
// SAN, go coordinates), so no lingui string lives here.

import { useEffect, useRef } from 'react'
import { cn } from '../../lib/utils'

interface GameMoveListProps {
  /** Every move in order, as the app writes it. */
  moves: string[]
  /**
   * The position showing, counted in moves: 0 is the start, `moves.length`
   * the end. The move that led to it is marked.
   */
  current: number
  /** Show the position after a move. Omit to make the list read-only. */
  onSelect?: (position: number) => void
  className?: string
}

export function GameMoveList({
  moves,
  current,
  onSelect,
  className,
}: GameMoveListProps) {
  const listRef = useRef<HTMLOListElement>(null)

  // Keep the marked move in view as the replay steps or a move arrives.
  useEffect(() => {
    const marked = listRef.current?.querySelector('[data-current]')
    marked?.scrollIntoView?.({ block: 'nearest' })
  }, [current, moves.length])

  if (moves.length === 0) return null

  const rows: [number, number | null][] = []
  for (let i = 0; i < moves.length; i += 2) {
    rows.push([i, i + 1 < moves.length ? i + 1 : null])
  }

  const cell = (index: number) => {
    const position = index + 1
    const isCurrent = position === current
    const shared = cn(
      'min-w-0 truncate rounded px-1.5 py-0.5 text-start tabular-nums',
      isCurrent && 'bg-accent text-accent-foreground font-semibold'
    )
    return onSelect ? (
      <button
        type='button'
        className={cn(shared, 'hover:bg-hover hover:text-hover-foreground')}
        aria-current={isCurrent ? 'step' : undefined}
        data-current={isCurrent ? '' : undefined}
        onClick={() => onSelect(position)}
      >
        {moves[index]}
      </button>
    ) : (
      <span className={shared} data-current={isCurrent ? '' : undefined}>
        {moves[index]}
      </span>
    )
  }

  return (
    <ol
      ref={listRef}
      // About five rows, scrolled to the current move: the chat below needs the
      // height more than the older moves do.
      className={cn(
        'grid max-h-40 gap-y-0.5 overflow-y-auto text-sm',
        className
      )}
    >
      {rows.map(([first, second]) => (
        <li
          key={first}
          className='grid grid-cols-[2rem_1fr_1fr] items-center gap-1'
        >
          <span className='text-muted-foreground tabular-nums'>
            {first / 2 + 1}.
          </span>
          {cell(first)}
          {second !== null ? cell(second) : <span />}
        </li>
      ))}
    </ol>
  )
}
