// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { useLayoutEffect, useRef, type HTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

// The one place that knows where a pinned bar sits: under the page header,
// whose height PageHeader measures into --page-header-height. A page with no
// PageHeader leaves the variable unset and the bar pins at the top instead.
const stickyBarClass =
  'bg-background sticky top-[calc(var(--sticky-top,0px)+var(--page-header-height,0px))] z-20'

// A bar pinned inside the column's own (a diff's file header): under that bar
// too, whose height it publishes on the column as --sticky-bar-height.
const nestedBarClass =
  'bg-background sticky top-[calc(var(--sticky-top,0px)+var(--page-header-height,0px)+var(--sticky-bar-height,0px))] z-10'

export interface StickyBarProps extends HTMLAttributes<HTMLDivElement> {
  /**
   * The bar sits inside a column whose own StickyBar is pinned above it: it
   * pins under that bar, and publishes no height of its own.
   */
  nested?: boolean
}

// Keeps tabs, pickers and other controls in view while a long page scrolls
// under them. It must be a direct child of the tall column it belongs to:
// sticky only holds for as long as its parent is on screen. No ancestor
// between it and the page may set overflow, or it stops sticking.
export function StickyBar({ className, nested, ...props }: StickyBarProps) {
  const reference = useRef<HTMLDivElement>(null)

  // Publish the bar's height on the column it pins in, so a nested bar
  // further down the column pins under it rather than behind it.
  useLayoutEffect(() => {
    const bar = reference.current
    const column = bar?.parentElement
    if (nested || !bar || !column) return
    const publish = () => {
      column.style.setProperty(
        '--sticky-bar-height',
        `${bar.getBoundingClientRect().height}px`
      )
    }
    publish()
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publish)
    observer?.observe(bar)
    return () => {
      observer?.disconnect()
      column.style.removeProperty('--sticky-bar-height')
    }
  }, [nested])

  return (
    <div
      ref={reference}
      data-slot='sticky-bar'
      className={cn(nested ? nestedBarClass : stickyBarClass, className)}
      {...props}
    />
  )
}
