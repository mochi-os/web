// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { useSyncExternalStore } from 'react'

function subscribe(callback: () => void) {
  document.addEventListener('visibilitychange', callback)
  return () => document.removeEventListener('visibilitychange', callback)
}

function visible() {
  return document.visibilityState === 'visible'
}

/**
 * Whether the page can be seen: not in a background tab, a minimised window
 * or a phone's locked screen. A frame inside the shell follows the top
 * window. Whatever marks something read on the reader's behalf waits for it,
 * so an open page left behind another tab reads nothing and tells nobody it
 * did.
 */
export function usePageVisible(): boolean {
  return useSyncExternalStore(subscribe, visible, () => true)
}
