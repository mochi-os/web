// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Compact language picker for login and anonymous chrome. The choice goes to
// Hovering or focusing the language button fetches the list ahead of the
// press, unless fetching ahead would cost the user: on data saver it waits
// for the press.
import { afterEach, describe, expect, it, vi } from 'vitest'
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

afterEach(() => {
  vi.restoreAllMocks()
  Reflect.deleteProperty(navigator, 'connection')
})

describe('LanguagePicker on hover and focus', () => {
  it('fetches the list ahead only where fetching ahead costs nothing', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ languages: ['en', 'de', 'fr'] }))
    )
    Object.defineProperty(navigator, 'connection', {
      value: { saveData: true },
      configurable: true,
    })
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

    fireEvent.pointerEnter(button)
    fireEvent.focus(button)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(state.loaded).toBe(false)

    Object.defineProperty(navigator, 'connection', {
      value: { saveData: false },
      configurable: true,
    })
    fireEvent.pointerEnter(button)
    await vi.waitFor(() => expect(state.loaded).toBe(true))
  })
})
