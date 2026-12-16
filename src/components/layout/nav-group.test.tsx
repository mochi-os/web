// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { forwardRef } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { I18nProvider } from '@lingui/react'
import { i18n } from '@lingui/core'

vi.mock('@tanstack/react-router', () => ({
  Link: forwardRef<
    HTMLAnchorElement,
    { to: unknown; children?: React.ReactNode; preload?: unknown }
  >(function Link({ to, children, preload: _preload, ...rest }, ref) {
    return (
      <a ref={ref} data-router-link href={String(to)} {...rest}>
        {children}
      </a>
    )
  }),
  useLocation: ({
    select,
  }: {
    select: (location: { pathname: string }) => unknown
  }) => select({ pathname: '/' }),
}))

import { SidebarProvider } from '../ui/sidebar'
import { NavGroup } from './nav-group'
import type { NavItem } from './types'

const items: NavItem[] = [
  {
    title: 'Section',
    open: true,
    items: [
      { title: 'Inside', url: '/inside' },
      { title: 'Outside', url: 'https://other.example/x', external: true },
      { title: 'Nested', items: [{ title: 'Leaf', url: '/leaf' }] },
    ],
  },
]

function show(defaultOpen: boolean) {
  render(
    <I18nProvider i18n={i18n}>
      <SidebarProvider defaultOpen={defaultOpen}>
        <NavGroup title='Group' items={items} />
      </SidebarProvider>
    </I18nProvider>
  )
}

describe('NavGroup sub-items', () => {
  it('renders an external sub-item as a plain anchor, not a router link', () => {
    show(true)
    const outside = screen.getByText('Outside').closest('a')!
    expect(outside.getAttribute('href')).toBe('https://other.example/x')
    expect(outside.hasAttribute('data-router-link')).toBe(false)
    const inside = screen.getByText('Inside').closest('a')!
    expect(inside.hasAttribute('data-router-link')).toBe(true)
  })

  it('keeps a nested section reachable from the collapsed-sidebar dropdown', async () => {
    show(false)
    fireEvent.keyDown(screen.getByText('Section'), { key: 'Enter' })
    // The nested section is a flyout; its leaf has to be reachable from it,
    // not merely listed as a dead item.
    const nested = await screen.findByText('Nested')
    fireEvent.click(nested.closest('[role="menuitem"]') as HTMLElement)
    expect(await screen.findByText('Leaf')).toBeInTheDocument()
  })
})

describe('NavGroup links', () => {
  // Feeds keeps the feed picked in its sidebar as the one it opens on, and
  // only a pick: a link the row is not followed by leaves it alone.
  it('tells the app a link was followed, as a link, not an action', () => {
    const picked = vi.fn()
    render(
      <I18nProvider i18n={i18n}>
        <SidebarProvider defaultOpen>
          <NavGroup
            title='Group'
            items={[
              { title: 'Feed', url: '/feed', onSelect: picked },
              { title: 'Other', url: '/other' },
            ]}
          />
        </SidebarProvider>
      </I18nProvider>
    )
    const feed = screen.getByText('Feed').closest('a')!
    expect(feed.hasAttribute('data-router-link')).toBe(true)
    expect(feed.getAttribute('href')).toBe('/feed')
    expect(picked).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Other'))
    expect(picked).not.toHaveBeenCalled()
    fireEvent.click(feed)
    expect(picked).toHaveBeenCalledTimes(1)
  })
})

// A sidebar row that failed to load its list (forums, feeds) carries the
// server's reason in meta. An action row drew only its title, and the
// tooltip, the only label a collapsed sidebar shows, named only the title.
describe('NavGroup action rows', () => {
  function showAction(defaultOpen: boolean, tooltipAlways?: boolean) {
    const retry: NavItem[] = [
      {
        title: 'Retry forums load',
        meta: 'Server unavailable',
        onClick: () => {},
        tooltipAlways,
      },
    ]
    render(
      <I18nProvider i18n={i18n}>
        <SidebarProvider defaultOpen={defaultOpen}>
          <NavGroup title='Group' items={retry} />
        </SidebarProvider>
      </I18nProvider>
    )
    return screen.getByRole('button', { name: /Retry forums load/ })
  }

  it('shows its meta beside its title', () => {
    const row = showAction(true)
    expect(row).toHaveTextContent('Server unavailable')
  })

  // A mouse over the row, as Radix opens a tooltip for one (the trigger
  // opens on keyboard focus only where :focus-visible holds).
  const hover = (row: HTMLElement) =>
    fireEvent.pointerMove(row, { pointerType: 'mouse' })

  it('names its meta under its title in the collapsed tooltip', async () => {
    hover(showAction(false))
    const tooltip = await screen.findByRole('tooltip')
    expect(tooltip).toHaveTextContent('Retry forums load')
    expect(tooltip).toHaveTextContent('Server unavailable')
  })

  it('shows the tooltip on an expanded row only where it asks', async () => {
    hover(showAction(true))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('shows the tooltip on an expanded row that asks for it', async () => {
    hover(showAction(true, true))
    const tooltip = await screen.findByRole('tooltip')
    expect(tooltip).toHaveTextContent('Server unavailable')
  })
})
