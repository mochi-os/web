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

  // Every keystroke stripped what lay outside a-z, 0-9 and _, so touching an
  // id holding "-" or written in another script renamed the field on leaving.
  it('keeps an id as typed, and refuses one a field cannot hold without renaming', () => {
    const onUpdate = vi.fn()
    render(
      <EditFieldDialog
        open
        onOpenChange={() => {}}
        field={createMockEntityField({ id: 'due-date', name: 'Due' })}
        options={[]}
        onUpdate={onUpdate}
        onDelete={vi.fn()}
        onAddOption={vi.fn()}
        onEditOption={vi.fn()}
        onDeleteOption={vi.fn()}
      />
    )
    const box = screen.getByLabelText('ID')
    fireEvent.focus(box)
    fireEvent.blur(box)
    expect(box).toHaveValue('due-date')
    expect(onUpdate).not.toHaveBeenCalled()

    fireEvent.change(box, { target: { value: 'срок-сдачи' } })
    expect(box).toHaveValue('срок-сдачи')
    fireEvent.blur(box)
    expect(onUpdate).toHaveBeenLastCalledWith({ id: 'срок-сдачи' })

    // A word with vowel signs, which are marks, not letters.
    fireEvent.change(box, { target: { value: 'कार्य' } })
    fireEvent.blur(box)
    expect(onUpdate).toHaveBeenLastCalledWith({ id: 'कार्य' })

    onUpdate.mockClear()
    fireEvent.change(box, { target: { value: 'due date,' } })
    expect(box).toHaveValue('due date,')
    expect(
      screen.getByText('Letters, numbers, hyphens, and underscores only')
    ).toBeInTheDocument()
    expect(box).toHaveAttribute('aria-invalid', 'true')
    fireEvent.blur(box)
    expect(onUpdate).not.toHaveBeenCalled()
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
