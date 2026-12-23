// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// A chess or go board between its two player rows: the opponent above, the
// viewer below. The opponent's row stands in for the page header, so the
// board takes every row of height the view has left after the two rows.
//
// Sized against the nearest size container, which the game views put around
// the board (`containerType: 'size'`), not against the viewport: the sidebar
// and the side panel take their own share of a wide window.

import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'

interface GameBoardFrameProps {
  board: ReactNode
  /** The other player's row. */
  top: ReactNode
  /** The viewer's row. */
  bottom: ReactNode
  className?: string
}

export function GameBoardFrame({
  board,
  top,
  bottom,
  className,
}: GameBoardFrameProps) {
  return (
    // The two rows (2 × 2.5rem) and their gaps take 5.5rem of the height.
    <div
      className={cn(
        'mx-auto flex w-[min(100cqw,calc(100cqh-5.5rem))] flex-col gap-1',
        className
      )}
    >
      {top}
      {board}
      {bottom}
    </div>
  )
}
