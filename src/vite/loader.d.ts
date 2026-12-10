// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

export function loader(
  manifest: [string[], Array<[number, number[]]>],
  entry: string,
  styles?: string[],
  shared?: {
    names: Record<string, string>
    files: Record<string, string>
    menu: string
    /** The app's fonts: each file's SHA-256, and menu's folder holding them. */
    fonts?: { menu: string; files: Record<string, string> }
  } | null,
  rooted?: boolean
): void
