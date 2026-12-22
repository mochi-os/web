// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// The step bar under an ended chess or go board. Every string arrives resolved
// from the app, like the rest of the shared game shell, so no lingui string
// lives here and nothing lands in the catalogs of the apps that are not games.

import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from 'lucide-react'
import { Button } from '../ui/button'
import { cn } from '../../lib/utils'
import type { GameReplay } from '../../hooks/use-game-replay'

export interface GameReplayLabels {
  first: string
  back: string
  forward: string
  last: string
}

interface GameReplayControlsProps {
  replay: GameReplay
  labels: GameReplayLabels
  className?: string
}

export function GameReplayControls({
  replay,
  labels,
  className,
}: GameReplayControlsProps) {
  if (replay.lastIndex < 1) return null

  const button = (
    label: string,
    onClick: () => void,
    disabled: boolean,
    Icon: typeof ChevronLeft
  ) => (
    <Button
      variant='ghost'
      size='icon'
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon className='size-4' />
    </Button>
  )

  return (
    <div className={cn('flex items-center justify-center gap-1', className)}>
      {button(labels.first, replay.first, replay.atStart, ChevronsLeft)}
      {button(labels.back, replay.back, replay.atStart, ChevronLeft)}
      <span
        aria-live='polite'
        className='text-muted-foreground min-w-16 text-center text-sm tabular-nums'
      >
        {replay.index} / {replay.lastIndex}
      </span>
      {button(labels.forward, replay.forward, replay.atEnd, ChevronRight)}
      {button(labels.last, replay.last, replay.atEnd, ChevronsRight)}
    </div>
  )
}
