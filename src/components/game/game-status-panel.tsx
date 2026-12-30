// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// What the page header used to say about a chess or go game, now beside the
// board: the state of play, how long it has run, the questions waiting for an
// answer, the game's actions, the replay bar and the moves. Wide views show it
// above the chat; narrow ones under the board. Every string arrives resolved
// from the app.

import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'

interface GameStatusPanelProps {
  /** The state of play: whose move, or how the game ended. */
  status: ReactNode
  /** One quiet line under it, e.g. the play time and the move count. */
  meta?: ReactNode
  /** The actions menu, level with the state of play. */
  menu?: ReactNode
  /** A question for the player: a draw offer, a count to agree. */
  banner?: ReactNode
  /** The actions that stay in view, as buttons. */
  actions?: ReactNode
  controls?: ReactNode
  moves?: ReactNode
  className?: string
}

export function GameStatusPanel({
  status,
  meta,
  menu,
  banner,
  actions,
  controls,
  moves,
  className,
}: GameStatusPanelProps) {
  return (
    <section className={cn('flex min-h-0 flex-col gap-3 p-3', className)}>
      <div className='flex items-start gap-2'>
        <div className='min-w-0 flex-1 space-y-1'>
          <p
            aria-live='polite'
            className='text-base leading-tight font-semibold'
          >
            {status}
          </p>
          {meta ? (
            <p className='text-muted-foreground flex items-center gap-1.5 text-sm'>
              {meta}
            </p>
          ) : null}
        </div>
        {menu ? <div className='shrink-0'>{menu}</div> : null}
      </div>
      {banner}
      {actions ? <div className='flex flex-wrap gap-2'>{actions}</div> : null}
      {controls}
      {moves}
    </section>
  )
}
