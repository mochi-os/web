// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi } from 'vitest'
import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
} from '@testing-library/react'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { CopyButton } from './copy-button'

// The shell bridge picks a clipboard path by environment; the button's own
// behaviour is what is under test here.
vi.mock('../../lib/shell-bridge', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/shell-bridge')>()),
  shellClipboardWrite: vi.fn(async () => true),
}))

i18n.loadAndActivate({ locale: 'en', messages: {} })

function renderButton() {
  return render(
    <I18nProvider i18n={i18n}>
      <CopyButton value='x' icon={<span data-testid='own-icon' />} />
    </I18nProvider>
  )
}

describe('CopyButton', () => {
  it('shows a passed icon in place of the copy icon', () => {
    renderButton()
    expect(screen.getByTestId('own-icon')).toBeInTheDocument()
  })

  it('still shows the tick after a copy, whatever the icon', async () => {
    renderButton()
    fireEvent.click(screen.getByRole('button'))
    await waitFor(() => expect(screen.queryByTestId('own-icon')).toBeNull())
  })

  it('drops the tick when the value changes, since the new one was not copied', async () => {
    const { rerender } = renderButton()
    fireEvent.click(screen.getByRole('button'))
    await waitFor(() => expect(screen.queryByTestId('own-icon')).toBeNull())
    rerender(
      <I18nProvider i18n={i18n}>
        <CopyButton value='y' icon={<span data-testid='own-icon' />} />
      </I18nProvider>
    )
    expect(screen.getByTestId('own-icon')).toBeInTheDocument()
  })

  it("keeps a later copy's tick for its own two seconds", async () => {
    vi.useFakeTimers()
    try {
      const view = (value: string) => (
        <I18nProvider i18n={i18n}>
          <CopyButton value={value} icon={<span data-testid='own-icon' />} />
        </I18nProvider>
      )
      const { rerender } = render(view('x'))
      await act(async () => fireEvent.click(screen.getByRole('button')))
      await act(async () => vi.advanceTimersByTime(1000))
      rerender(view('y'))
      await act(async () => fireEvent.click(screen.getByRole('button')))
      expect(screen.queryByTestId('own-icon')).toBeNull()
      // The first copy's timer runs out here; the second copy's tick stays.
      await act(async () => vi.advanceTimersByTime(1500))
      expect(screen.queryByTestId('own-icon')).toBeNull()
      await act(async () => vi.advanceTimersByTime(1000))
      expect(screen.getByTestId('own-icon')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps a second copy of the same value its own two seconds too', async () => {
    vi.useFakeTimers()
    try {
      renderButton()
      await act(async () => fireEvent.click(screen.getByRole('button')))
      await act(async () => vi.advanceTimersByTime(1500))
      await act(async () => fireEvent.click(screen.getByRole('button')))
      // Two and a half seconds after the first copy, one after the second
      await act(async () => vi.advanceTimersByTime(1000))
      expect(screen.queryByTestId('own-icon')).toBeNull()
      await act(async () => vi.advanceTimersByTime(1500))
      expect(screen.getByTestId('own-icon')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('still copies when a wrapper passes its own click handler', async () => {
    const { shellClipboardWrite } = await import('../../lib/shell-bridge')
    const wrapperClick = vi.fn()
    render(
      <I18nProvider i18n={i18n}>
        <CopyButton value='copied' onClick={wrapperClick} />
      </I18nProvider>
    )
    fireEvent.click(screen.getByRole('button'))
    expect(wrapperClick).toHaveBeenCalled()
    await waitFor(() =>
      expect(shellClipboardWrite).toHaveBeenCalledWith('copied')
    )
  })
})
