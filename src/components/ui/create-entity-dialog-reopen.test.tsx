// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Closing leaves the form on screen while the dialog or drawer animates out,
// and a dialog reopened in that time keeps the same form. It is cleared as the
// dialog closes, so a reopen starts empty either way. Whether jsdom keeps a
// closed dialog's content depends on the dialog library and its version, so
// the dialog here is a stand-in that keeps it, as every one does for the
// length of its exit animation in a browser.

import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { I18nProvider } from '@lingui/react'
import { i18n } from '@lingui/core'
import type { ReactNode } from 'react'
import { CreateEntityDialog } from './create-entity-dialog'

vi.mock('./responsive-dialog', () => {
  const Part = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return {
    ResponsiveDialog: Part,
    ResponsiveDialogClose: Part,
    // Mounted whether open or not: a dialog mid-way through closing
    ResponsiveDialogContent: Part,
    ResponsiveDialogFooter: Part,
    ResponsiveDialogHeader: Part,
    ResponsiveDialogTitle: Part,
    ResponsiveDialogTrigger: Part,
  }
})

function dialog(open: boolean) {
  return (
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
}

describe('CreateEntityDialog reopened while closing', () => {
  it('starts with an empty name', async () => {
    const { rerender } = render(dialog(true))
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
