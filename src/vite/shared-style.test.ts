// @vitest-environment node
// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'
import { parse, split, write } from './shared-style.js'

// Sheets as the minifier writes them, small enough to read. Tailwind scans
// this file with the rest of lib/web for every app's sheet, so no class here
// is one of its utilities: each would be written into every app.
const LAYERS = '@layer theme,base,components,utilities;'

// Where each of the whole sheet's rules takes effect once the shared sheet
// and the app's own are on the page: the last place its text appears.
// Read from the two sheets' text, apart from split()'s own bookkeeping.
function effects(whole: string, shared: string, own: string) {
  const final = [...parse(shared)!, ...parse(own)!].map(
    (leaf) => leaf.context.join('\n') + '\n' + leaf.text
  )
  return parse(whole)!.map((leaf) => ({
    leaf,
    at: final.lastIndexOf(leaf.context.join('\n') + '\n' + leaf.text),
  }))
}

// Every rule of the whole sheet is on the page, and any two that set a
// property of one family in one layer still take effect in the order they
// had.
function expectSameCascade(whole: string, shared: string, own: string) {
  const placed = effects(whole, shared, own)
  for (const { leaf, at } of placed) expect(at, leaf.text).toBeGreaterThan(-1)
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      const a = placed[i].leaf
      const b = placed[j].leaf
      if ([...a.families].some((name) => b.families.has(name))) {
        expect(placed[i].at, `${a.text} before ${b.text}`).toBeLessThan(
          placed[j].at
        )
      }
    }
  }
}

describe('shared stylesheet: reading a sheet', () => {
  it('reads one rule per selector, each with its layer and families', () => {
    const leaves = parse(
      `${LAYERS}@layer utilities{.a,.b{padding-inline:1px;--x:1}@media (width>=48rem){.c{top:0}}}`
    )!
    expect(leaves.map((leaf) => leaf.text)).toEqual([
      '@layer theme,base,components,utilities;',
      '.a{padding-inline:1px;--x:1}',
      '.b{padding-inline:1px;--x:1}',
      '.c{top:0}',
    ])
    expect([...leaves[1].families]).toEqual([
      '@layer utilities|padding',
      '@layer utilities|--x',
    ])
    // top is a side of inset, whatever the context.
    expect([...leaves[3].families]).toEqual(['@layer utilities|inset'])
    expect(leaves[3].context).toEqual([
      '@layer utilities',
      '@media (width>=48rem)',
    ])
  })

  it('reads a block at-rule whole, and refuses a rule nested in a rule', () => {
    const leaves = parse(
      '@keyframes spin{to{transform:rotate(1turn)}}@property --x{syntax:"*";inherits:false}'
    )!
    expect(leaves.map((leaf) => leaf.kind)).toEqual(['@keyframes', '@property'])
    expect(parse('.a{color:red;&:hover{color:blue}}')).toBeNull()
  })

  it('keeps a brace, comma or semicolon inside a string or brackets', () => {
    const leaves = parse(
      `.a[data-x="{;}"],.b:is(.c,.d){content:"a;b";background:url(x;y)}`
    )!
    expect(leaves.map((leaf) => leaf.text)).toEqual([
      '.a[data-x="{;}"]{content:"a;b";background:url(x;y)}',
      '.b:is(.c,.d){content:"a;b";background:url(x;y)}',
    ])
    expect([...leaves[0].families]).toEqual(['|content', '|background'])
  })

  it('writes leaves back, joining side by side rules with one body', () => {
    const css = `@layer utilities{.a,.b{top:0}.c{left:0}@media print{.d{top:1px}}}`
    expect(write(parse(css)!)).toBe(css)
  })
})

describe('shared stylesheet: the app’s own sheet', () => {
  it('keeps only the rules the shared sheet does not hold', () => {
    const shared = `${LAYERS}@layer utilities{.pad2{padding:2px}.top0{top:0}}`
    const whole = `${LAYERS}@layer utilities{.pad2{padding:2px}.top0{top:0}.own{color:red}}`
    const { css } = split(whole, shared)
    expect(css).toBe('@layer utilities{.own{color:red}}')
    expectSameCascade(whole, shared, css!)
  })

  it('brings back a shared rule that an own rule before it used to lose to', () => {
    // .padown came between the two shared rules; moved after both, it
    // would beat wide:pad4 on a phone-to-desktop element carrying both.
    const shared = `${LAYERS}@layer utilities{.pad2{padding:2px}@media (width>=48rem){.wide\\:pad4{padding:4px}}}`
    const whole = `${LAYERS}@layer utilities{.pad2{padding:2px}.padown{padding-inline:3px}@media (width>=48rem){.wide\\:pad4{padding:4px}}}`
    const { css } = split(whole, shared)
    // THE POINT: wide:pad4 is carried again after the own rule; pad2, before
    // it, is not.
    expect(css).toBe(
      '@layer utilities{.padown{padding-inline:3px}@media (width>=48rem){.wide\\:pad4{padding:4px}}}'
    )
    expectSameCascade(whole, shared, css!)
  })

  it('brings back what a brought-back rule used to lose to, in turn', () => {
    const shared = `${LAYERS}@layer utilities{.a{top:0;color:red}.b{color:blue}}`
    const whole = `${LAYERS}@layer utilities{.own{top:1px}.a{top:0;color:red}.b{color:blue}}`
    const { css } = split(whole, shared)
    // .a comes back for top; .b then comes back for color.
    expect(css).toBe(
      '@layer utilities{.own{top:1px}.a{top:0;color:red}.b{color:blue}}'
    )
    expectSameCascade(whole, shared, css!)
  })

  it.each([
    // A shorthand whose longhands start with another word: gap sets row-gap
    // and column-gap, so .own came before .s on the row gap, and moved after
    // it would win on an element carrying both.
    ['gap', 'row-gap'],
    ['gap', 'column-gap'],
    ['grid-gap', 'row-gap'],
    ['columns', 'column-count'],
    ['place-items', 'align-items'],
    ['place-content', 'justify-content'],
    // In pieces: text-wrap is also a Tailwind class, which Tailwind would
    // find in this file and write into every app's shared sheet.
    ['white-space', ['text', 'wrap'].join('-')],
    ['font', 'line-height'],
    ['word-wrap', 'overflow-wrap'],
    // Logical and physical names for one value.
    ['inline-size', 'width'],
    ['block-size', 'height'],
    ['vertical-align', 'baseline-shift'],
    ['page-break-before', 'break-before'],
  ])(
    'brings back a shared rule across %s and %s, either way round',
    (first, second) => {
      for (const [own, theirs] of [
        [first, second],
        [second, first],
      ]) {
        const shared = `${LAYERS}@layer utilities{.s{${theirs}:1px}}`
        const whole = `${LAYERS}@layer utilities{.own{${own}:2px}.s{${theirs}:1px}}`
        const { css } = split(whole, shared)
        // THE POINT: .s is carried again after .own.
        expect(css, `${own} then ${theirs}`).toBe(
          `@layer utilities{.own{${own}:2px}.s{${theirs}:1px}}`
        )
      }
    }
  )

  it('keeps the whole sheet for a rule that sets all', () => {
    // all resets every property, so it contests every rule after it.
    const shared = `${LAYERS}@layer utilities{.s{color:red}}`
    const whole = `${LAYERS}@layer utilities{.own{all:unset}.s{color:red}}`
    const result = split(whole, shared)
    expect(result.css).toBeNull()
    expect(result.reason).toMatch(/all/)
  })

  it('brings back nothing for an own rule in another layer', () => {
    // A base rule loses to every utility whatever the order.
    const shared = `${LAYERS}@layer utilities{.pad2{padding:2px}}`
    const whole = `${LAYERS}@layer base{*{padding:0}}@layer utilities{.pad2{padding:2px}}`
    const { css } = split(whole, shared)
    expect(css).toBe('@layer base{*{padding:0}}')
    expectSameCascade(whole, shared, css!)
  })

  it('compares a rule the minifier joined differently, one selector at a time', () => {
    const shared = `${LAYERS}@layer utilities{.a,.b{color:red}}`
    const whole = `${LAYERS}@layer utilities{.a,.b,.own{color:red}}`
    const { css } = split(whole, shared)
    expect(css).toBe('@layer utilities{.own{color:red}}')
  })

  it('takes a longer theme block whose shared values are all the app’s own', () => {
    const shared = `${LAYERS}@layer theme{:root{--a:1}}`
    const whole = `${LAYERS}@layer theme{:root{--a:1;--b:2}}`
    const { css } = split(whole, shared)
    expect(css).toBe('@layer theme{:root{--a:1;--b:2}}')
  })

  it.each([
    [
      'a shared rule the app lacks',
      `${LAYERS}@layer utilities{.a{top:0}.b{left:0}}`,
      `${LAYERS}@layer utilities{.a{top:0}}`,
    ],
    [
      'a theme value the app sets otherwise',
      `${LAYERS}@layer theme{:root{--a:1}}`,
      `${LAYERS}@layer theme{:root{--a:2;--b:2}}`,
    ],
    [
      'shared rules in another order than the app’s',
      `${LAYERS}@layer utilities{.a{top:0}.b{top:1px}}`,
      `${LAYERS}@layer utilities{.b{top:1px}.a{top:0}}`,
    ],
    [
      'a layer order of the app’s own',
      `${LAYERS}@layer utilities{.a{top:0}}`,
      `@layer utilities,base;${LAYERS}@layer utilities{.a{top:0}}`,
    ],
    ['a nested rule', `${LAYERS}`, `.a{color:red;&:hover{color:blue}}`],
  ])('keeps the whole sheet for %s', (_name, shared, whole) => {
    const result = split(whole, shared)
    expect(result.css).toBeNull()
    expect(result.reason).toBeTruthy()
  })

  it('keeps the cascade of random sheets', () => {
    // Small sheets from a few properties, layers and media, the shared one
    // drawn from the whole one in its order: every split either keeps every
    // contest or is refused.
    let seed = 7
    const random = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed % n
    }
    const properties = ['top', 'inset', 'padding', 'padding-inline', '--x']
    let checked = 0
    for (let round = 0; round < 300; round++) {
      const rules: string[] = []
      const sharedRules: string[] = []
      for (let i = 0; i < 12; i++) {
        const layer = ['base', 'utilities'][random(2)]
        const media = random(3) === 0
        const body = `${properties[random(properties.length)]}:${i}px`
        const rule = `.r${i}{${body}}`
        const text = `@layer ${layer}{${media ? `@media print{${rule}}` : rule}}`
        rules.push(text)
        if (random(3) !== 0) sharedRules.push(text)
      }
      const whole = LAYERS + rules.join('')
      const shared = LAYERS + sharedRules.join('')
      const { css } = split(whole, shared)
      if (css === null) continue
      expectSameCascade(whole, shared, css)
      checked++
    }
    // CONTROL: the splits were taken, not refused.
    expect(checked).toBeGreaterThan(250)
  })
})
