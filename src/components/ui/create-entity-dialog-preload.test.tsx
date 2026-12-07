// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Every app hides the dialog's own button and opens it from a menu. The form
// packages are asked for once the page has settled, so the first open shows
// the form at once rather than after a download. A module of its own, so the
// packages start unloaded.

import { describe, it, expect, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { I18nProvider } from '@lingui/react'
import { i18n } from '@lingui/core'
import { CreateEntityDialog } from './create-entity-dialog'

describe('CreateEntityDialog preload', () => {
  it('loads the form once the page settles, so the first open is immediate', async () => {
    const idle: (() => void)[] = []
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => {
      idle.push(callback)
      return idle.length
    })
    vi.stubGlobal('cancelIdleCallback', () => {})

    const dialog = (open: boolean) => (
      <I18nProvider i18n={i18n}>
        <CreateEntityDialog
          open={open}
          onOpenChange={() => {}}
          title='Create wiki'
          submitLabel='Create wiki'
          onSubmit={vi.fn()}
          hideTrigger
        />
      </I18nProvider>
    )
    const { rerender, unmount } = render(dialog(false))
    expect(idle).toHaveLength(1)

    await act(async () => {
      idle[0]()
      await import('./create-entity-dialog-form')
    })
    rerender(dialog(true))
    expect(screen.getByRole('textbox')).toBeInTheDocument()
    unmount()
    vi.unstubAllGlobals()
  })
})
