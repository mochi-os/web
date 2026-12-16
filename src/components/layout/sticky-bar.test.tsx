// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs'
import { PageHeader } from './page-header'
import { StickyBar } from './sticky-bar'
import { PageUtilityBar } from './page-utility-bar'

function strip(sticky: boolean, variant: 'segmented' | 'underline') {
  return render(
    <Tabs variant={variant} value='one'>
      <TabsList sticky={sticky} className='custom'>
        <TabsTrigger value='one'>One</TabsTrigger>
      </TabsList>
      <TabsContent value='one'>Panel</TabsContent>
    </Tabs>
  )
}

describe('StickyBar', () => {
  it('pins under the page header, at the top when there is none', () => {
    const { container } = render(<StickyBar className='pb-4' />)
    const bar = container.firstElementChild as HTMLElement
    expect(bar.className).toContain('sticky')
    expect(bar.className).toContain(
      'top-[calc(var(--sticky-top,0px)+var(--page-header-height,0px))]'
    )
    expect(bar.className).toContain('bg-background')
    expect(bar.className).toContain('pb-4')
  })

  // A diff's file header pins inside a column whose own bar (the repository's
  // tabs and diff controls) is pinned above it; at the same top it sat
  // wholly behind that bar.
  it('publishes its height on its column for a nested bar to pin under', () => {
    const height = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ height: 110 } as DOMRect)
    try {
      const { container, unmount } = render(
        <div data-testid='column'>
          <StickyBar>Tabs</StickyBar>
          <div>
            <StickyBar nested>File</StickyBar>
          </div>
        </div>
      )
      const column = container.firstElementChild as HTMLElement
      expect(column.style.getPropertyValue('--sticky-bar-height')).toBe(
        '110px'
      )
      const nested = column.querySelectorAll<HTMLElement>(
        '[data-slot=sticky-bar]'
      )[1]
      // The nested bar publishes nothing, or it would push itself down by
      // its own height.
      expect(
        nested.parentElement!.style.getPropertyValue('--sticky-bar-height')
      ).toBe('')
      expect(nested.className).toContain(
        'top-[calc(var(--sticky-top,0px)+var(--page-header-height,0px)+var(--sticky-bar-height,0px))]'
      )
      unmount()
      expect(column.style.getPropertyValue('--sticky-bar-height')).toBe('')
    } finally {
      height.mockRestore()
    }
  })
})

// A fixed guess at the header's height left the bar 5px under it on a desktop
// and showed 3px of the page between the two on a phone.
describe('PageUtilityBar', () => {
  it('pins under the measured page header as StickyBar does', () => {
    const { container } = render(<PageUtilityBar>Tools</PageUtilityBar>)
    const bar = container.firstElementChild as HTMLElement
    expect(bar.getAttribute('data-slot')).toBe('sticky-bar')
    expect(bar.className).toContain('var(--page-header-height,0px)')
    expect(bar.className).not.toContain('56px')
    // The translucent background over StickyBar's opaque one.
    expect(bar.className).toContain('bg-background/95')
    expect(bar.className).not.toMatch(/(^| )bg-background( |$)/)
  })

  it('does not stick when asked not to', () => {
    const { container } = render(
      <PageUtilityBar sticky={false}>Tools</PageUtilityBar>
    )
    const bar = container.firstElementChild as HTMLElement
    expect(bar.className).not.toContain('sticky')
  })

  it('leaves no fixed header height anywhere in the view bar', async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const source = readFileSync(
      resolve(__dirname, '../entity/entity-view-options-bar.tsx'),
      'utf8'
    )
    expect(source).not.toContain('+56px')
    expect(source).toContain('<StickyBar')
  })
})

describe('TabsList sticky', () => {
  it('leaves a strip that did not ask for it unwrapped', () => {
    const { container } = strip(false, 'underline')
    expect(container.querySelector('[data-slot=sticky-bar]')).toBeNull()
    const list = container.querySelector('[data-slot=tabs-list]')
    expect(list?.parentElement?.getAttribute('data-slot')).toBe('tabs')
  })

  it('puts the strip in a sticky bar beside its panels', () => {
    const { container } = strip(true, 'underline')
    const bar = container.querySelector('[data-slot=sticky-bar]')
    const list = container.querySelector('[data-slot=tabs-list]')
    expect(list?.parentElement).toBe(bar)
    // The bar, not the strip, is the child of Tabs: it shares a parent with
    // the panels, which is what keeps it pinned while they scroll.
    expect(bar?.parentElement?.getAttribute('data-slot')).toBe('tabs')
    // className still styles the strip itself.
    expect(list?.className).toContain('custom')
    expect(bar?.className).not.toContain('custom')
    expect(bar?.className).not.toContain('pb-2')
  })

  it('pads under a pill strip, which has no rule to end on', () => {
    const { container } = strip(true, 'segmented')
    const bar = container.querySelector('[data-slot=sticky-bar]')
    expect(bar?.className).toContain('pb-2')
    expect(bar?.className).toContain('-mb-2')
  })
})

describe('PageHeader height', () => {
  it('publishes its height while mounted and clears it after', () => {
    const root = document.documentElement
    const { unmount } = render(<PageHeader title='Title' />)
    expect(root.style.getPropertyValue('--page-header-height')).toMatch(
      /^\d+(\.\d+)?px$/
    )
    unmount()
    expect(root.style.getPropertyValue('--page-header-height')).toBe('')
  })
})
