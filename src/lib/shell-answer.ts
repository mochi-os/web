// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { isAnonymousPage } from './app-path'
import { detectTimezone } from './locale-format'
import { isInShell, type LocalePreferences } from './shell-bridge'

/** The parts of /_/shell's answer a page running as the top window reads. */
type ShellAnswer = {
  language?: string | null
  /** "rtl" or "ltr" for `language`; absent from an older core. */
  direction?: string | null
  locale?: LocalePreferences | null
}

let asked: Promise<ShellAnswer | null> | null = null

function part<T>(body: Record<string, unknown>, key: string): T | undefined {
  const data = body.data as Record<string, unknown> | undefined
  return (body[key] ?? data?.[key]) as T | undefined
}

/**
 * The signed-in user's preferences for a page running as the top window,
 * asked of /_/shell once per page and shared by every provider that reads a
 * part of them. The request carries the device's zone, which the server keeps
 * as the user's while the preference is "auto". Null inside the shell, which
 * hands its init data over instead; on a page core marked anonymous, which
 * /_/shell can only refuse; and when the request fails.
 */
export function topShellAnswer(): Promise<ShellAnswer | null> {
  if (isInShell() || isAnonymousPage() || typeof fetch !== 'function') {
    return Promise.resolve(null)
  }
  asked ??= fetch('/_/shell', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ timezone: detectTimezone() }),
  })
    .then((response) => (response.ok ? response.json() : null))
    .then((body: unknown) => {
      if (!body || typeof body !== 'object') return null
      const record = body as Record<string, unknown>
      return {
        language: part<string>(record, 'language'),
        direction: part<string>(record, 'direction'),
        locale: part<LocalePreferences>(record, 'locale'),
      }
    })
    .catch(() => null)
  return asked
}
