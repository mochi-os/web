// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Closing leaves the form on screen while the dialog or drawer animates out,
// and a dialog reopened in that time keeps the same form. It is cleared as the
// dialog closes, so a reopen starts empty either way. jsdom never ends the
// drawer's exit animation, so on a phone width the closed drawer's form stays
// mounted here, as it does for a moment in a browser.

import { afterEach, describe, it, expect, vi } from 'vitest'
import { act, render, screen, fireEvent } from '@testing-library/react'
import { I18nProvider } from '@lingui/react'
import { i18n } from '@lingui/core'
import { CreateEntityDialog } from './create-entity-dialog'

const desktopWidth = window.innerWidth

function dialog(open: boolean) {
  return (
    <I18nProvider i18n={i18n}>
      <CreateEntityDialog
        open={open}
        onOpenChange={() => {}}
        title='Create wiki'
        entityLabel='wiki'
        onSubmit={vi.fn()}
        hideTrigger
      />
    </I18nProvider>
  )
}

describe('CreateEntityDialog reopened while closing', () => {
  afterEach(() => {
    act(() => {
      window.innerWidth = desktopWidth
      window.dispatchEvent(new Event('resize'))
    })
  })

  it('starts with an empty name', async () => {
    const { rerender } = render(dialog(false))
    // The width store only tells its readers about a change, so the phone
    // width arrives as a resize once the dialog is listening.
    act(() => {
      window.innerWidth = 375
      window.dispatchEvent(new Event('resize'))
    })
    rerender(dialog(true))
    const box = (await screen.findByRole('textbox')) as HTMLInputElement
    fireEvent.change(box, { target: { value: 'hello' } })
    expect(box.value).toBe('hello')

    rerender(dialog(false))
    // Still the same form, or the test proves nothing
    expect(box.isConnected).toBe(true)

    rerender(dialog(true))
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('')
  })
})
