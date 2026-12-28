// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// One player's row above or below the board in chess and go: avatar, name and
// colour, what they have captured, their material lead, and the time they
// have used. The row above the board is the opponent's and stands in for the
// page header, so it also takes the page's actions. Every string arrives
// resolved from the app.

import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { EntityAvatar } from '../entity-avatar'
import { GameHeaderStoneDot } from '../layout/game-header-stats'

export interface GamePlayerClock {
  /** The time used, already formatted. */
  value: string
  /** Read before the time by screen readers, e.g. "Time used". */
  label: string
  /** This player is to move and the clock is running. */
  running: boolean
}

interface GamePlayerBarProps {
  /** The player's name, or the app's word for the viewer. */
  name: ReactNode
  color: 'black' | 'white'
  /** The colour's name, read after the player's name. */
  colorLabel: string
  /** Through the app's own player-asset route. Initials without one. */
  avatarUrl?: string | null
  avatarStyleUrl?: string | null
  /** The name the initials come from. */
  avatarName?: string
  /** What this player has captured. Omit, or pass null, while there is none. */
  captures?: ReactNode
  /** A lead such as "+3", shown only on the side that has it. */
  score?: string | null
  clock?: GamePlayerClock | null
  /** Page actions, on the row that stands in for the header. */
  actions?: ReactNode
  className?: string
}

export function GamePlayerBar({
  name,
  color,
  colorLabel,
  avatarUrl,
  avatarStyleUrl,
  avatarName,
  captures,
  score,
  clock,
  actions,
  className,
}: GamePlayerBarProps) {
  return (
    <div
      className={cn('flex h-10 min-w-0 items-center gap-2 text-sm', className)}
    >
      <EntityAvatar
        src={avatarUrl ?? null}
        styleUrl={avatarStyleUrl ?? null}
        name={avatarName}
        size='sm'
        className='shrink-0'
      />
      {/* Cut off on a narrow board, not run under the clock beside it. */}
      <span className='flex min-w-0 items-center gap-1.5 overflow-hidden'>
        <span className='truncate font-semibold'>{name}</span>
        <GameHeaderStoneDot color={color} />
        {/* Gives way before the name does: the dot already shows the colour. */}
        <span className='text-muted-foreground min-w-0 shrink-[99] truncate'>
          {colorLabel}
        </span>
      </span>
      <span className='flex min-w-0 flex-1 items-center justify-end gap-2 overflow-hidden'>
        {captures}
        {score ? (
          <span className='text-muted-foreground shrink-0 font-medium tabular-nums'>
            {score}
          </span>
        ) : null}
      </span>
      {clock ? (
        <span
          className={cn(
            'shrink-0 rounded-md border px-2 py-0.5 font-semibold tabular-nums transition-colors',
            clock.running
              ? 'bg-primary text-primary-foreground border-primary'
              : 'bg-surface-2 text-muted-foreground border-border'
          )}
        >
          <span className='sr-only'>{clock.label} </span>
          {clock.value}
        </span>
      ) : null}
      {actions ? (
        <span className='flex shrink-0 items-center'>{actions}</span>
      ) : null}
    </div>
  )
}
