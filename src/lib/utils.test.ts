// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'
import { compareVersions, initials } from './utils'

describe('initials', () => {
  it('takes whole characters, never half of a surrogate pair', () => {
    expect(initials('𠮷野 太郎')).toBe('𠮷太')
    expect(initials('𝔄lice 𝔅rown')).toBe('𝔄𝔅')
    expect(initials('🌸')).toBe('🌸')
    expect(initials('👩‍👩‍👧 family')).toBe('F')
    expect(initials('Élodie')).toBe('É')
    expect(initials('Élodie')).toBe('É')
  })

  it('passes over a word that starts with no letter or digit', () => {
    expect(initials('🌸 Sakura')).toBe('S')
    expect(initials('🌸 Sakura Tanaka')).toBe('ST')
    expect(initials('- Ann')).toBe('A')
  })

  it('splits on any whitespace and takes as many words as asked', () => {
    expect(initials('ann\tlee')).toBe('AL')
    expect(initials('ann　lee')).toBe('AL')
    expect(initials('ann lee', 1)).toBe('A')
    expect(initials('  ')).toBe('')
    expect(initials(undefined)).toBe('')
  })
})

describe('compareVersions', () => {
  it('orders numerically, not lexically', () => {
    expect(compareVersions('1.13', '1.2')).toBeGreaterThan(0)
    expect(compareVersions('0.9', '0.10')).toBeLessThan(0)
    expect(compareVersions('1.0', '1.0.0')).toBe(0)
  })

  it('ranks a bare version above any suffixed form of the same number', () => {
    expect(compareVersions('2.0', '2.0-rc2')).toBeGreaterThan(0)
    expect(compareVersions('2.0-rc2', '2.0')).toBeLessThan(0)
    expect(compareVersions('1.0b', '1.0')).toBeLessThan(0)
  })

  it('orders two suffixed versions by their text so they never tie', () => {
    expect(compareVersions('2.0-rc2', '2.0-rc1')).toBeGreaterThan(0)
    expect(compareVersions('2.0-rc1', '2.0-rc2')).toBeLessThan(0)
    expect(compareVersions('2.0-rc1', '2.0-rc1')).toBe(0)
  })

  it('reads the leading digits of a suffixed segment as its number', () => {
    expect(compareVersions('1.2-rc1', '1.1')).toBeGreaterThan(0)
    expect(compareVersions('1.1', '1.2-rc1')).toBeLessThan(0)
  })
})
