// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { I18nProvider } from '@lingui/react'
import { i18n } from '@lingui/core'
import {
  CreateEntityDialog,
  DISALLOWED_NAME_CHARS,
} from './create-entity-dialog'

// The form's packages load when the dialog first opens, so the form appears a
// turn after the render that opens it.
async function show(maximum?: number) {
  const onSubmit = vi.fn(async (_values: { name: string }) => {})
  render(
    <I18nProvider i18n={i18n}>
      <CreateEntityDialog
        open
        onOpenChange={() => {}}
        title='Create wiki'
        submitLabel='Create wiki'
        maximum={maximum}
        onSubmit={onSubmit}
        hideTrigger
      />
    </I18nProvider>
  )
  await screen.findByRole('textbox')
  return onSubmit
}

describe('CreateEntityDialog', () => {
  it('accepts every name the server accepts, apostrophes included', async () => {
    const onSubmit = await show()
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: "Ada's notes; \\ `quoted`" },
    })
    const create = screen.getByRole('button', { name: 'Create wiki' })
    await waitFor(() => expect(create).toBeEnabled())
    fireEvent.click(create)
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      name: "Ada's notes; \\ `quoted`",
    })
  })

  it('refuses the two characters the server refuses', async () => {
    const onSubmit = await show()
    const box = screen.getByRole('textbox')
    const create = screen.getByRole('button', { name: 'Create wiki' })
    fireEvent.change(box, { target: { value: 'fine' } })
    await waitFor(() => expect(create).toBeEnabled())
    fireEvent.change(box, { target: { value: '<b>' } })
    await waitFor(() => expect(create).toBeDisabled())
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it("stops the name at the app's own maximum when it sets one", async () => {
    await show(100)
    expect(screen.getByRole('textbox')).toHaveAttribute('maxlength', '100')
  })

  it('leaves the name to the shared limit when the app sets none', async () => {
    await show()
    expect(screen.getByRole('textbox')).not.toHaveAttribute('maxlength')
  })

  it('shares the pattern the app settings pages check', () => {
    expect(DISALLOWED_NAME_CHARS.test("it's")).toBe(false)
    expect(DISALLOWED_NAME_CHARS.test('a<b')).toBe(true)
  })

  // A sentence built around the app's noun cannot inflect it, so every text
  // that names the thing created is the app's own, whole.
  it("shows the app's whole labels and builds none from a noun", async () => {
    render(
      <I18nProvider i18n={i18n}>
        <CreateEntityDialog
          open
          onOpenChange={() => {}}
          title='Новая вики'
          nameLabel='Название вики'
          submitLabel='Создать вики'
          showPrivacyToggle
          privacyLabel='Разрешить всем находить вики'
          onSubmit={vi.fn()}
          hideTrigger
        />
      </I18nProvider>
    )
    expect(
      await screen.findByRole('button', { name: 'Создать вики' })
    ).toBeInTheDocument()
    expect(screen.getByText('Разрешить всем находить вики')).toBeInTheDocument()
    expect(screen.getByLabelText('Название вики')).toBeInTheDocument()
  })

  it('labels the name field "Name" when the app gives no label', async () => {
    await show()
    expect(screen.getByLabelText('Name')).toBeInTheDocument()
  })

  it('stays open with the name typed when the create fails, rather than rejecting', async () => {
    const onSubmit = vi.fn(async () => {
      throw new Error('refused')
    })
    render(
      <I18nProvider i18n={i18n}>
        <CreateEntityDialog
          open
          onOpenChange={() => {}}
          title='Create wiki'
          submitLabel='Create wiki'
          onSubmit={onSubmit}
          hideTrigger
        />
      </I18nProvider>
    )
    fireEvent.change(await screen.findByRole('textbox'), {
      target: { value: 'Notes' },
    })
    const create = screen.getByRole('button', { name: 'Create wiki' })
    await waitFor(() => expect(create).toBeEnabled())
    fireEvent.click(create)
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(create).toBeEnabled())
    expect(screen.getByRole('textbox')).toHaveValue('Notes')
  })

  it('opens from its own button, the form loading on the way', async () => {
    render(
      <I18nProvider i18n={i18n}>
        <CreateEntityDialog
          title='New wiki'
          submitLabel='Create wiki'
          onSubmit={vi.fn()}
        />
      </I18nProvider>
    )
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Create wiki' }))
    expect(await screen.findByRole('textbox')).toBeInTheDocument()
  })

  // Layouts mount this dialog closed on every page. With the form packages
  // imported at the top of this file, about 95 KB shipped with each of those
  // pages, opened or not.
  it('imports the form packages only when the dialog opens', async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    // vitest runs with lib/web as the working directory.
    const source = readFileSync(
      resolve(process.cwd(), 'src/components/ui/create-entity-dialog.tsx'),
      'utf8'
    )
    for (const name of [
      'zod',
      'react-hook-form',
      '@hookform/resolvers/zod',
      './form',
      './create-entity-dialog-form',
    ]) {
      const pattern = new RegExp(
        `^import\\s+(?!type\\b)[^'"]*['"]${name.replace(/[/.]/g, '\\$&')}['"]`,
        'm'
      )
      expect(source).not.toMatch(pattern)
    }
  })
})
