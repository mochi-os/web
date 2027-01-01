// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const theme = readFileSync(path.join(__dirname, 'theme.css'), 'utf8')

describe('reduced motion', () => {
  // Every element's transition-property is all by default, so any duration
  // above zero on * animates a page's first styles in from the browser's own.
  it('gives no element a transition, however short', () => {
    const start = theme.indexOf('@media (prefers-reduced-motion: reduce)')
    expect(start).toBeGreaterThan(-1)
    const rule = theme.slice(start, theme.indexOf('}', start))
    expect(rule.match(/transition-duration:\s*([^;]+);/)?.[1]).toBe(
      '0s !important'
    )
  })
})
