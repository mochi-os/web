// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Compact language picker for login and anonymous chrome. The choice goes to
// The language list brings cmdk, so it loads when it first opens rather than
// with the sign-in page. Until it arrives the open popover shows placeholder
// rows.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { LanguagePicker } from './language-picker'

const state = vi.hoisted(() => ({ loaded: false }))

vi.mock('./language-picker-list', async (original) => {
  state.loaded = true
  return await original()
})

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(JSON.stringify({ languages: ['en', 'de', 'fr'] }))
  )
})

afterEach(() => {
  vi.restoreAllMocks()
})

function showPicker() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider i18n={i18n}>
        <LanguagePicker />
      </I18nProvider>
    </QueryClientProvider>
  )
}

describe('LanguagePicker', () => {
  it('loads its list only once it opens', async () => {
    showPicker()
    const button = await screen.findByRole('button', {
      name: 'Choose language',
    })
    expect(state.loaded).toBe(false)

    fireEvent.click(button)
    expect(await screen.findByText('Deutsch')).toBeInTheDocument()
    expect(state.loaded).toBe(true)
  })
})
