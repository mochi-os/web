// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi } from 'vitest'
import {
  render,
  screen,
  fireEvent,
  createMockEntityField,
  createMockEntityOption,
} from './entity-test-utils'
import { EditFieldDialog } from './entity-field-dialog'

describe('EditFieldDialog', () => {
  it('shows the type by its name, not the stored value', () => {
    render(
      <EditFieldDialog
        open
        onOpenChange={() => {}}
        field={createMockEntityField({
          id: 'status',
          name: 'Status',
          fieldtype: 'enumerated',
        })}
        options={[]}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onAddOption={vi.fn()}
        onEditOption={vi.fn()}
        onDeleteOption={vi.fn()}
      />
    )
    expect(screen.getByText('Select')).toBeInTheDocument()
    expect(screen.queryByText('enumerated')).toBeNull()
    expect(screen.getByLabelText('Name')).toHaveAttribute('maxlength', '100')
  })

  it('asks before it deletes the field or one of its options', async () => {
    const onDelete = vi.fn()
    const onDeleteOption = vi.fn()
    render(
      <EditFieldDialog
        open
        onOpenChange={() => {}}
        field={createMockEntityField({
          id: 'status',
          name: 'Status',
          fieldtype: 'enumerated',
        })}
        options={[createMockEntityOption({ id: 'blocked', name: 'Blocked' })]}
        onUpdate={vi.fn()}
        onDelete={onDelete}
        onAddOption={vi.fn()}
        onEditOption={vi.fn()}
        onDeleteOption={onDeleteOption}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Delete field' }))
    expect(onDelete).not.toHaveBeenCalled()
    expect(
      await screen.findByText(
        'Are you sure you want to delete "Status"? This action cannot be undone.'
      )
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onDelete).toHaveBeenCalledTimes(1)

    fireEvent.click(
      screen.getByRole('button', { name: 'Delete option Blocked' })
    )
    expect(onDeleteOption).not.toHaveBeenCalled()
    expect(
      await screen.findByText(
        'Are you sure you want to delete "Blocked"? This action cannot be undone.'
      )
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onDeleteOption).toHaveBeenCalledWith('blocked')
  })
})
