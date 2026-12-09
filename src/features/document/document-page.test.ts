// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'
import { typography } from './document-page'

// A utility that names a physical side, which a right-to-left locale does not
// mirror: margin, padding, inset, border, corner, alignment and float.
const physical =
  /(?:^|[\s:])-?(?:m[lr]|p[lr]|left|right|border-[lr]|rounded-[lr]|rounded-[tb][lr]|text-(?:left|right)|float-(?:left|right)|clear-(?:left|right))(?:-|\s|$)/

describe('document typography', () => {
  it('draws the blockquote bar on the side its padding is on', () => {
    expect(typography).toContain('[&_blockquote]:border-s-4')
    expect(typography).toContain('[&_blockquote]:ps-4')
  })

  it('names no physical side, so a right-to-left locale mirrors it all', () => {
    expect(typography).not.toMatch(physical)
  })
})
