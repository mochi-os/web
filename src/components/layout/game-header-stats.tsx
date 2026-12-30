// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { cn } from '../../lib/utils'

interface GameHeaderStoneDotProps {
  color: 'black' | 'white'
  className?: string
}

export function GameHeaderStoneDot({
  color,
  className,
}: GameHeaderStoneDotProps) {
  return (
    <span
      aria-hidden='true'
      className={cn(
        'inline-block size-3 shrink-0 rounded-full',
        color === 'black'
          ? 'border border-gray-700 bg-gray-900 dark:border-gray-600 dark:bg-gray-800'
          : 'border border-gray-400 bg-gray-100 dark:border-gray-500 dark:bg-gray-200',
        className
      )}
    />
  )
}
