// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { I18nProvider } from '@lingui/react'
import { i18n } from '@lingui/core'
import {
  SidebarProvider,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  useSidebar,
} from './sidebar'

// Inside the shell or not, the shell's saved sidebar state, and the width.
const page = vi.hoisted(() => ({
  shell: false,
  saved: undefined as boolean | undefined,
  width: 1280,
}))

vi.mock('../../lib/shell-bridge', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/shell-bridge')>()),
  isInShell: () => page.shell,
  initShellBridge: () =>
    Promise.resolve({
      token: '',
      inShell: page.shell,
      sidebarOpen: page.saved,
    }),
}))

vi.mock('../../hooks/use-screen-size', () => ({
  useScreenSize: () => ({
    width: page.width,
    isMobile: page.width < 768,
    isTablet: page.width >= 768 && page.width < 1024,
    isDesktop: page.width >= 1024,
  }),
}))

afterEach(() => {
  page.shell = false
  page.saved = undefined
  page.width = 1280
})

describe('Sidebar', () => {
  it('marks the active item with colour alone, no bar on its start edge', () => {
    render(
      <I18nProvider i18n={i18n}>
        <SidebarProvider>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton isActive>Feeds</SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarProvider>
      </I18nProvider>
    )
    const button = screen.getByRole('button', { name: 'Feeds' })
    expect(button.className).toContain('data-[active=true]:bg-sidebar-active')
    expect(button.className).toContain('data-[active=true]:text-primary')
    // A start border curled on the rounded button and squeezed the icon when
    // collapsed, and a separate bar was clipped at full radius.
    expect(button.className).not.toContain('border-s-')
    expect(button.className).not.toContain('before:')
    expect(button.closest('li')!.className).not.toContain('before:')
  })
})

// Between 768 and 900 pixels a 16rem sidebar leaves a tablet in portrait half
// a page, so it starts collapsed whatever was saved; above that the saved
// state holds. Inside the shell the saved state arrives after the first
// render, and the rule holds for it too.
describe('Sidebar on a narrow tablet', () => {
  function State() {
    return <span data-testid='open'>{String(useSidebar().open)}</span>
  }

  async function start(width: number) {
    page.width = width
    render(
      <I18nProvider i18n={i18n}>
        <SidebarProvider>
          <State />
        </SidebarProvider>
      </I18nProvider>
    )
    await act(async () => {})
    return screen.getByTestId('open').textContent
  }

  it("keeps it collapsed when the shell's saved state says open", async () => {
    page.shell = true
    page.saved = true
    expect(await start(800)).toBe('false')
  })

  it('honours the saved state above 900 pixels', async () => {
    page.shell = true
    page.saved = true
    expect(await start(960)).toBe('true')
  })
})
