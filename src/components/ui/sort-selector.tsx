// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react'
import { useLingui } from '@lingui/react/macro'
import { Flame, Sparkles, Star, Trophy, Clock } from 'lucide-react'
import { cn } from '../../lib/utils'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './select'

export type SortType =
  | 'relevant'
  | 'ai'
  | 'interests'
  | 'new'
  | 'hot'
  | 'top'
  | 'active'
  | 'scaled'
  | 'controversial'
  | 'old'
  | 'comments'

export interface SortOption {
  value: SortType
  label: string
  icon: React.ReactNode
}

interface SortSelectorProps {
  value: SortType
  onValueChange: (value: SortType) => void
  options?: SortType[]
  /** Sorts an app offers beyond the shared ones, labelled by the app. */
  extra?: SortOption[]
  disabled?: boolean
  className?: string
}

export function SortSelector({
  value,
  onValueChange,
  options,
  extra = [],
  disabled,
  className,
}: SortSelectorProps) {
  const { t } = useLingui()
  const SORT_OPTIONS: SortOption[] = [
    { value: 'ai', label: t`AI`, icon: <Sparkles className='size-4' /> },
    {
      value: 'interests',
      label: t`Interests`,
      icon: <Star className='size-4' />,
    },
    {
      value: 'new',
      label: t({ message: 'New', context: 'sort order' }),
      icon: <Clock className='size-4' />,
    },
    { value: 'hot', label: t`Hot`, icon: <Flame className='size-4' /> },
    {
      value: 'top',
      label: t({ message: 'Top', context: 'sort order' }),
      icon: <Trophy className='size-4' />,
    },
  ]
  const visibleOptions = [
    ...(options
      ? SORT_OPTIONS.filter((opt) => options.includes(opt.value))
      : SORT_OPTIONS),
    ...extra,
  ]

  // Map legacy 'relevant' to 'interests' for display
  const effectiveValue = value === 'relevant' ? 'interests' : value
  const currentOption =
    visibleOptions.find((opt) => opt.value === effectiveValue) ??
    visibleOptions[0]

  return (
    <Select
      value={effectiveValue}
      onValueChange={(v: string) => onValueChange(v as SortType)}
      disabled={disabled}
    >
      <SelectTrigger className={cn('border-0 shadow-none', className)}>
        <SelectValue>
          <div className='flex items-center gap-2'>
            {currentOption?.icon}
            <span>{currentOption?.label}</span>
          </div>
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {visibleOptions.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            <div className='flex items-center gap-2'>
              {option.icon}
              <span>{option.label}</span>
            </div>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
