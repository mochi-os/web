// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { I18nProvider } from '@lingui/react'
import { i18n } from '@lingui/core'

const navigate = vi.hoisted(() => ({ to: vi.fn() }))
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate.to,
}))
vi.mock('../../lib/shell-bridge', () => ({
  shellNavigateBack: vi.fn(),
}))

import { shellNavigateBack } from '../../lib/shell-bridge'
import { NotFoundError } from './not-found-error'
import { AccessDeniedError } from './access-denied-error'

// history.go(-1) is a silent no-op inside the shell's sandboxed iframe, which
// has no history entries of its own; shellNavigateBack asks the top window.
describe('error pages go back through the shell bridge', () => {
  beforeEach(() => {
    vi.mocked(shellNavigateBack).mockClear()
    navigate.to.mockClear()
  })

  // Where the shell has nowhere to go back to, as on a page opened straight
  // from a link, the page goes home rather than doing nothing.
  const refused = () => {
    const otherwise = vi.mocked(shellNavigateBack).mock.calls[0][0]
    expect(otherwise).toBeTypeOf('function')
    otherwise?.()
    expect(navigate.to).toHaveBeenCalledWith({ to: '/' })
  }

  it('not found', () => {
    render(
      <I18nProvider i18n={i18n}>
        <NotFoundError />
      </I18nProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: /go back/i }))
    expect(shellNavigateBack).toHaveBeenCalledTimes(1)
    refused()
  })

  // The page as the top window, opened straight from a link in a new tab:
  // the bridge itself, not a stand-in, decides there.
  it('goes home from a tab with nowhere to go back to', async () => {
    const actual = await vi.importActual<
      typeof import('../../lib/shell-bridge')
    >('../../lib/shell-bridge')
    vi.mocked(shellNavigateBack).mockImplementation(actual.shellNavigateBack)
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {})
    try {
      expect(window.history.length).toBe(1)
      render(
        <I18nProvider i18n={i18n}>
          <NotFoundError />
        </I18nProvider>
      )
      fireEvent.click(screen.getByRole('button', { name: /go back/i }))
      expect(navigate.to).toHaveBeenCalledWith({ to: '/' })
      expect(back).not.toHaveBeenCalled()
    } finally {
      back.mockRestore()
      vi.mocked(shellNavigateBack).mockReset()
    }
  })

  it('access denied', () => {
    render(
      <I18nProvider i18n={i18n}>
        <AccessDeniedError />
      </I18nProvider>
    )
    expect(screen.getByText('Access denied')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /go back/i }))
    expect(shellNavigateBack).toHaveBeenCalledTimes(1)
    refused()
  })
})
