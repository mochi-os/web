// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect } from 'vitest'
import configuration from '../configuration/lingui.js'
import { isRtlLocale, textDirection } from './rtl'

type TextInfo = { direction: string }
type Located = Intl.Locale & {
  getTextInfo?: () => TextInfo
  textInfo?: TextInfo
}

describe('isRtlLocale', () => {
  // Kurmanji (`ku`) is written in Latin script; Sorani is `ckb`. Listing `ku`
  // as right to left mirrored the whole interface under left-to-right text.
  it('gives every shipped locale the direction of its script', () => {
    const wrong: string[] = []
    for (const locale of configuration().locales) {
      const tag = new Intl.Locale(locale) as Located
      const info = tag.getTextInfo?.() ?? tag.textInfo
      if (isRtlLocale(locale) !== (info?.direction === 'rtl')) {
        wrong.push(locale)
      }
    }
    expect(wrong).toEqual([])
    expect(isRtlLocale('ku')).toBe(false)
    expect(isRtlLocale('ckb')).toBe(true)
  })
})

describe('textDirection', () => {
  it("takes core's direction for the language, and the list without one", () => {
    expect(textDirection('ku', 'rtl')).toBe('rtl')
    expect(textDirection('ar', 'ltr')).toBe('ltr')
    expect(textDirection('ar')).toBe('rtl')
    expect(textDirection('ar', null)).toBe('rtl')
    expect(textDirection('ku', 'sideways')).toBe('ltr')
  })
})
