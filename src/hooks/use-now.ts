// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useState } from 'react'

/**
 * The time in seconds, moving on every second while `enabled`. Stopped, it
 * holds the time it last read, so an ended game's clocks do not keep a timer.
 */
export function useNow(enabled: boolean): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))
  useEffect(() => {
    if (!enabled) return
    setNow(Math.floor(Date.now() / 1000))
    const timer = window.setInterval(
      () => setNow(Math.floor(Date.now() / 1000)),
      1000
    )
    return () => window.clearInterval(timer)
  }, [enabled])
  return now
}
