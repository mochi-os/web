// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { t } from '@lingui/core/macro'
import { CSSProperties, memo } from 'react'
import { cn, initials } from '../lib/utils'

type FacelessAvatarProps = {
  seed?: string
  name?: string
  size?: number
  className?: string
  style?: CSSProperties
  icon?: React.ComponentType<{ size?: number; className?: string }>
}

const backgroundColors = ['#DFE4EA', '#E5E7EB', '#D1D5DB', '#F3F4F6']
const textColors = ['#111827', '#1F2937', '#374151', '#4B5563']

const hashSeed = (value: string) => {
  let hash = 0
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash << 5) - hash + value.charCodeAt(i)
    hash |= 0
  }
  return Math.abs(hash)
}

const getInitials = (value?: string) => initials(value) || '?'

export const FacelessAvatar = memo(function FacelessAvatar({
  seed,
  name,
  size = 48,
  className,
  style,
  icon: Icon,
}: FacelessAvatarProps) {
  const base = name?.trim() || seed || 'mochi-friend'
  const hashed = hashSeed(base)
  const bg = backgroundColors[hashed % backgroundColors.length]
  const color = textColors[hashed % textColors.length]
  const initials = getInitials(name || seed)

  return (
    <div
      className={cn(
        'border-border bg-muted inline-flex shrink-0 items-center justify-center rounded-full border font-semibold tracking-wide uppercase',
        className
      )}
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.4),
        lineHeight: 1,
        backgroundColor: bg,
        color,
        ...style,
      }}
      role='img'
      aria-label={name ? t`Initials avatar for ${name}` : t`Initials avatar`}
    >
      {Icon ? <Icon size={Math.round(size * 0.5)} /> : initials}
    </div>
  )
})
