// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Compact language picker for login and anonymous chrome. The choice goes to
// When the language list cannot load, the popover closes and says why, and
// the next open asks again.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { toast } from '../lib/toast-utils'
import { LanguagePicker } from './language-picker'

vi.mock('./language-picker-list', () => {
  throw new Error('offline')
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('LanguagePicker when its list cannot load', () => {
  it('closes and says why', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ languages: ['en', 'de', 'fr'] }))
    )
    const error = vi.spyOn(toast, 'error').mockImplementation(() => '')
    render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider i18n={i18n}>
          <LanguagePicker />
        </I18nProvider>
      </QueryClientProvider>
    )
    const button = await screen.findByRole('button', {
      name: 'Choose language',
    })
    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')

    await waitFor(() => expect(error).toHaveBeenCalledTimes(1))
    expect(button).toHaveAttribute('aria-expanded', 'false')
  })
})
