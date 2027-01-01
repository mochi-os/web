// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import type { ReactElement, ReactNode } from 'react'
import { useRouterState } from '@tanstack/react-router'

// Turn the spinner by the clock rather than from when it was drawn. The shell's
// first-load spinner (the menu's shell.js) does the same, and this one takes
// its place, so the two read as one.
function spinByClock(icon: SVGSVGElement | null): void {
  for (const animation of icon?.getAnimations?.() ?? []) {
    animation.startTime = -(performance.timeOrigin % 1000)
  }
}

// The Mochi face, as home's favicon draws it, still inside a turning ring. The
// shell page (the menu's shell.html) carries the same markup for the time
// before any app's code has come: change one and change the other. Sized in
// pixels: Tailwind's spacing follows the theme's density, which would make this
// one larger or smaller than the shell's as it takes over.
function Logo() {
  return (
    <div className='relative grid size-[64px] place-items-center'>
      <svg
        ref={spinByClock}
        className='absolute inset-0 size-full animate-spin'
        viewBox='0 0 64 64'
        fill='none'
        strokeWidth='2.5'
        strokeLinecap='round'
        aria-hidden='true'
      >
        <circle cx='32' cy='32' r='30' stroke='currentColor' opacity='.15' />
        <path d='M32 2a30 30 0 0 1 30 30' stroke='var(--primary)' />
      </svg>
      <svg className='size-[36px]' viewBox='0 0 32 32' aria-hidden='true'>
        <defs>
          <linearGradient id='first-load-face' x1='0' y1='0' x2='0' y2='1'>
            <stop offset='0' stopColor='#FEFEFE' />
            <stop offset='1' stopColor='#F5F0E8' />
          </linearGradient>
          <radialGradient id='first-load-blush'>
            <stop offset='0' stopColor='#FFB5B5' stopOpacity='.7' />
            <stop offset='1' stopColor='#FFB5B5' stopOpacity='0' />
          </radialGradient>
        </defs>
        <path
          d='M16 2.5C25.5 2.5 30.5 9 30.5 17.5C30.5 25 25 29.5 16 29.5C7 29.5 1.5 25 1.5 17.5C1.5 9 6.5 2.5 16 2.5Z'
          fill='url(#first-load-face)'
          stroke='#E0D8C8'
        />
        <ellipse cx='12' cy='16' rx='2' ry='2.4' fill='#3D3D3D' />
        <ellipse cx='11.4' cy='15.2' rx='.7' ry='.9' fill='#FFF' />
        <ellipse cx='20' cy='16' rx='2' ry='2.4' fill='#3D3D3D' />
        <ellipse cx='19.4' cy='15.2' rx='.7' ry='.9' fill='#FFF' />
        <path
          d='M13.5 21Q16 24 18.5 21'
          fill='none'
          stroke='#3D3D3D'
          strokeWidth='1.2'
          strokeLinecap='round'
        />
        <ellipse cx='7' cy='18.5' rx='3' ry='2' fill='url(#first-load-blush)' />
        <ellipse
          cx='25'
          cy='18.5'
          rx='3'
          ry='2'
          fill='url(#first-load-blush)'
        />
      </svg>
    </div>
  )
}

// What an app shows before it has anything of its own to draw, in the middle
// of the window, where the shell's stood.
export function FirstLoadSpinner() {
  return (
    <div
      className='text-muted-foreground flex min-h-svh flex-col items-center justify-center gap-3'
      role='status'
      aria-busy='true'
      aria-live='polite'
    >
      <Logo />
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
