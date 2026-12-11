// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

export default function configuration(): {
  sourceLocale: string
  /** Every locale the apps ship, the source locale first. */
  locales: string[]
  catalogs: { path: string; include: string[] }[]
  fallbackLocales: Record<string, string | string[]>
  format: string
  formatOptions: { origins: boolean; lineNumbers: boolean }
  compileNamespace: string
}
