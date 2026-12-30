// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from 'vitest'
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from '../../components/entity/entity-test-utils'
import { AccessDialog } from './access-dialog'

function show() {
  const onAdd = vi.fn(async () => {})
  render(
    <AccessDialog
      open
      onOpenChange={vi.fn()}
      onAdd={onAdd}
      levels={[{ value: 'view', label: 'View only' }]}
      defaultLevel='view'
      userSearchResults={[
        { id: 'u1', name: 'Ada' },
        { id: 'u2', name: 'Grace' },
      ]}
      userSearchLoading={false}
      onUserSearch={vi.fn()}
      groups={[{ id: 'g1', name: 'Editors', description: 'Who edit' }]}
    />
  )
  return onAdd
}

/** Picks a row as the keyboard does: a button takes focus, and its key is a click. */
function pick(name: string | RegExp) {
  const row = screen.getByRole('button', { name })
  row.focus()
  expect(row).toHaveFocus()
  expect(row).toHaveAttribute('aria-pressed', 'false')
  fireEvent.click(row)
  expect(row).toHaveAttribute('aria-pressed', 'true')
}

// Every row was a plain box with a click on it, which Tab passed over, so
// access could be given with a mouse only.
describe('AccessDialog from the keyboard', () => {
  it('gives a user access', async () => {
    const onAdd = show()
    fireEvent.change(screen.getByLabelText('Search users'), {
      target: { value: 'a' },
    })
    pick('Grace')
    expect(screen.getByRole('button', { name: 'Ada' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() =>
      expect(onAdd).toHaveBeenCalledWith('u2', 'Grace', 'view')
    )
  })

  it.each([
    { tab: 'Group', row: /Editors/, subject: '@g1', name: 'Editors' },
    { tab: 'Other', row: /^Anyone\s*Including/, subject: '*', name: 'Anyone' },
  ])('gives access from the $tab tab', async ({ tab, row, subject, name }) => {
    const onAdd = show()
    fireEvent.mouseDown(screen.getByRole('tab', { name: tab }))
    pick(row)
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() =>
      expect(onAdd).toHaveBeenCalledWith(subject, name, 'view')
    )
  })
})
