// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import type { ReactElement, ReactNode } from 'react'
import { useRouterState } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'

// Turn the spinner by the clock rather than from when it was drawn. The shell's
// first-load spinner (the menu's shell.js) does the same, and this one takes
// its place, so the two read as one.
function spinByClock(icon: SVGSVGElement | null): void {
  for (const animation of icon?.getAnimations?.() ?? []) {
    animation.startTime = -(performance.timeOrigin % 1000)
  }
}

// The spinner an app shows before it has anything of its own to draw, in the
// middle of the window, where the shell's stood.
export function FirstLoadSpinner() {
  return (
    <div
      className='text-muted-foreground flex min-h-svh flex-col items-center justify-center gap-3'
      role='status'
      aria-busy='true'
      aria-live='polite'
    >
      <Loader2 ref={spinByClock} className='size-6 animate-spin' />
    </div>
  )
}

// A router's InnerWrap: keeps the spinner up until the first page's code has
// come. The router draws nothing before then, not even the root route's
// pendingComponent, as nothing in it suspends. Once it has matched a page it
// always has one, so moving between pages never brings the spinner back.
//
// The return type is written out: an app's registered router type holds this
// component, and inferring it from the router state read below would be circular.
export function FirstLoad({ children }: { children: ReactNode }): ReactElement {
  const empty = useRouterState({
    select: (state) => state.matches.length === 0,
  })
  return (
    <>
      {empty && <FirstLoadSpinner />}
      {children}
    </>
  )
}
