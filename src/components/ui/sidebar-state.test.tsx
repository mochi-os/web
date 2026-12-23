// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { act, fireEvent, render, screen } from '@testing-library/react'
import { I18nProvider } from '@lingui/react'
import { i18n } from '@lingui/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../../stores/auth-store'
import { AppSidebar } from '../layout/app-sidebar'
import { SidebarProvider, useSidebar } from './sidebar'

// What the sidebar tells the shell to save, and what it says is on screen.
const shell = vi.hoisted(() => ({
  saved: [] as boolean[],
  shown: [] as boolean[],
}))

vi.mock('../../lib/shell-bridge', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/shell-bridge')>()),
  isInShell: () => true,
  onShellMessage: () => () => {},
  initShellBridge: () =>
    Promise.resolve({ token: '', inShell: true, sidebarOpen: true }),
  shellSetSidebarState: (open: boolean) => shell.saved.push(open),
  shellSetSidebarShown: (open: boolean) => shell.shown.push(open),
}))

// The menu outside the shell fetches; only the button under it matters here.
vi.mock('../layout/mochi-menu', () => ({
  HomeIcon: () => null,
  MochiMenu: () => null,
}))

const innerWidth = window.innerWidth

function resize(width: number) {
  act(() => {
    window.innerWidth = width
    window.dispatchEvent(new Event('resize'))
  })
}

function State() {
  const { open, toggleSidebar, setOpenMobile } = useSidebar()
  return (
    <>
      <span data-testid='open'>{String(open)}</span>
      <button type='button' data-testid='toggle' onClick={toggleSidebar} />
      <button
        type='button'
        data-testid='dismiss'
        onClick={() => setOpenMobile(false)}
      />
    </>
  )
}

async function start(width: number, children: React.ReactNode = null) {
  window.innerWidth = width
  render(
    <I18nProvider i18n={i18n}>
      <SidebarProvider>
        <State />
        {children}
      </SidebarProvider>
    </I18nProvider>
  )
  await act(async () => {})
}

const open = () => screen.getByTestId('open').textContent === 'true'
const press = (id: string) => fireEvent.click(screen.getByTestId(id))

beforeEach(() => {
  shell.saved = []
  shell.shown = []
})

afterEach(() => {
  useAuthStore.setState({ isAuthenticated: false })
  resize(innerWidth)
})

describe('Sidebar as the window changes width', () => {
  it('opens again when a page loaded narrow is widened', async () => {
    await start(800)
    expect(open()).toBe(false)
    expect(shell.shown.at(-1)).toBe(false)

    resize(1280)
    expect(open()).toBe(true)
    expect(shell.shown.at(-1)).toBe(true)
    expect(shell.saved).toEqual([])
  })

  it('stays collapsed when widened if the user collapsed it', async () => {
    await start(1280)
    press('toggle')
    expect(shell.saved).toEqual([false])
    resize(800)
    resize(1280)
    expect(open()).toBe(false)
  })

  it('opens on a narrow tablet for that width only', async () => {
    await start(1280)
    press('toggle')
    resize(800)
    press('toggle')
    expect(open()).toBe(true)
    expect(shell.shown.at(-1)).toBe(true)
    expect(shell.saved).toEqual([false])

    resize(1280)
    expect(open()).toBe(false)
    resize(800)
    expect(open()).toBe(false)
  })

  it('saves nothing when the phone menu opens and closes', async () => {
    await start(375)
    expect(shell.shown.at(-1)).toBe(false)
    press('toggle')
    expect(shell.shown.at(-1)).toBe(true)
    press('toggle')
    expect(shell.shown.at(-1)).toBe(false)
    expect(shell.saved).toEqual([])

    resize(1280)
    expect(open()).toBe(true)
  })

  it('tells the shell when the phone menu is dismissed', async () => {
    await start(375)
    press('toggle')
    press('dismiss')
    expect(shell.shown.at(-1)).toBe(false)
  })

  it('does not bring the phone menu back after a wide window', async () => {
    await start(375)
    press('toggle')
    resize(1280)
    resize(375)
    expect(shell.shown.at(-1)).toBe(false)
  })
})

describe('Collapse button', () => {
  const button = () => screen.queryByRole('button', { name: /sidebar$/ })

  async function sidebar(width: number, hideMenu: boolean) {
    useAuthStore.setState({ isAuthenticated: true })
    await start(
      width,
      <AppSidebar data={{ navGroups: [] }} hideMenu={hideMenu} />
    )
  }

  it('gives way to the one in the shell’s top bar below 1024 pixels', async () => {
    await sidebar(1023, true)
    expect(button()).toBeNull()
    resize(1024)
    expect(button()).not.toBeNull()
    resize(768)
    expect(button()).toBeNull()
  })

  it('stays on a tablet outside the shell, which has no top bar', async () => {
    await sidebar(900, false)
    expect(button()).not.toBeNull()
  })
})
