// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useRef } from 'react'
import { useRouterState } from '@tanstack/react-router'
import LoadingBar, { type LoadingBarRef } from 'react-top-loading-bar'

export function NavigationProgress() {
  const ref = useRef<LoadingBarRef>(null)
  const state = useRouterState()

  useEffect(() => {
    if (state.status === 'pending') {
      ref.current?.continuousStart()
    } else {
      ref.current?.complete()
    }
  }, [state.status])

  // The theme's primary, which the bar uses as its background and its glow,
  // so it follows the user's theme like the rest of the chrome.
  return (
    <LoadingBar
      color='var(--primary)'
      ref={ref}
      shadow={true}
      height={2}
      waitingTime={200}
    />
  )
}
