// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

/**
 * Whether a key belongs to an input method's composition: writing Japanese,
 * Chinese or Korean, Enter confirms the candidate the input method offers,
 * and the browser still delivers it as a keydown whose key is Enter. A
 * handler that sends, saves or picks on Enter asks this first and leaves the
 * key to the input method. Safari marks the keystroke by its keyCode alone.
 */
export function isComposing(event: {
  nativeEvent?: { isComposing?: boolean }
  isComposing?: boolean
  keyCode?: number
}): boolean {
  return Boolean(
    event.nativeEvent?.isComposing || event.isComposing || event.keyCode === 229
  )
}
