// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// The board's share of a chess or go page, with the state of play beside or
// under it on narrow views. Wide ones show that panel above the chat instead.
//
// The board comes first: it keeps the width of the screen and the page scrolls
// to the panel where the two do not fit. Letting the panel take its height
// first left a finished game with a board 118px across on a phone on its side.

import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'

interface GameBoardAreaProps {
  /** The board, or what stands in for it while there is none. */
  children: ReactNode
  /** The state of play, for views with no side column. */
  panel?: ReactNode
  /**
   * A question for the player, for the same views. Above the board there, not
   * in the panel, where it could wait unseen below the end of the screen.
   */
  banner?: ReactNode
  className?: string
}

export function GameBoardArea({
  children,
  panel,
  banner,
  className,
}: GameBoardAreaProps) {
  return (
    // Two size containers, one in the other: this one says how much of the
    // page there is, the inner one what the board gets of it.
    <div
      className={cn(
        'min-h-0 min-w-0 flex-1 overflow-y-auto px-2 pb-2 sm:px-4 lg:overflow-hidden',
        className
      )}
      style={{ containerType: 'size' }}
    >
      {/* A phone on its side has no height to spare and width going unused,
          so there the panel sits beside the board. The height is fixed, and
          the panel runs past it: with one that grew, Chrome sized the board
          from a first pass in which its container had no height. */}
      <div className='flex h-full flex-col [@container_(min-width:32rem)_and_(min-aspect-ratio:5/4)]:flex-row [@container_(min-width:32rem)_and_(min-aspect-ratio:5/4)]:gap-3'>
        {banner ? (
          <div className='shrink-0 pt-3 lg:hidden [@container_(min-width:32rem)_and_(min-aspect-ratio:5/4)]:hidden'>
            {banner}
          </div>
        ) : null}
        <div
          // A board as wide as the page, the two player rows and their gaps
          // (5.5rem, see GameBoardFrame) and the padding here, held to what
          // one screen shows.
          className='min-h-[min(100cqw+6.25rem,100cqh)] min-w-0 flex-1 shrink-0 pt-3'
          style={{ containerType: 'size' }}
        >
          {children}
        </div>
        {panel ? (
          <div className='shrink-0 pb-2 lg:hidden [@container_(min-width:32rem)_and_(min-aspect-ratio:5/4)]:w-64 [@container_(min-width:32rem)_and_(min-aspect-ratio:5/4)]:overflow-y-auto'>
            {banner ? (
              <div className='hidden pt-3 [@container_(min-width:32rem)_and_(min-aspect-ratio:5/4)]:block'>
                {banner}
              </div>
            ) : null}
            {panel}
          </div>
        ) : null}
      </div>
    </div>
  )
}
