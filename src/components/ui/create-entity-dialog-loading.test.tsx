// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// The create form's packages load on first use. While they do, the dialog is
// already open with its title; when they cannot load, the dialog closes and
// says so, and the next press asks again. A module of its own, so the packages
// start unloaded, and the first load fails.

import { describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { I18nProvider } from '@lingui/react'
import { i18n } from '@lingui/core'
import { CreateEntityDialog } from './create-entity-dialog'

const form = vi.hoisted(() => ({ attempts: 0 }))

vi.mock('./create-entity-dialog-form', async (importOriginal) => {
  form.attempts += 1
  if (form.attempts === 1)
    throw new Error('Failed to fetch dynamically imported module')
  return importOriginal()
})

const toast = vi.hoisted(() => ({ error: vi.fn() }))
vi.mock('../../lib/toast-utils', () => ({ toast }))

function dialog(open: boolean, onOpenChange: (open: boolean) => void) {
  return (
    <I18nProvider i18n={i18n}>
      <CreateEntityDialog
        open={open}
        onOpenChange={onOpenChange}
        title='Create wiki'
        submitLabel='Create wiki'
        onSubmit={vi.fn()}
        hideTrigger
      />
    </I18nProvider>
  )
}

describe('CreateEntityDialog while its form loads', () => {
  it('closes and says so when the form cannot load, and loads it on the next open', async () => {
    const onOpenChange = vi.fn()
    const { rerender } = render(dialog(true, onOpenChange))
    // Open at once, before the form: the title, not a blank screen
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByText('Create wiki')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    // A spinner holds the form's place
    expect(
      screen.getByRole('dialog').querySelector('[aria-busy="true"]')
    ).not.toBeNull()

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(toast.error).toHaveBeenCalledWith(
      'Please check your internet connection and try again.'
    )

    rerender(dialog(false, onOpenChange))
    rerender(dialog(true, onOpenChange))
    expect(await screen.findByRole('textbox')).toBeInTheDocument()
    expect(form.attempts).toBe(2)
    expect(toast.error).toHaveBeenCalledTimes(1)
  })
})
