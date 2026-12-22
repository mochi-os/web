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

  it('offers a select the switch that remembers its last value, keeping its other flags', () => {
    const onUpdate = vi.fn()
    const dialog = (
      field: ReturnType<typeof createMockEntityField>,
      remember?: string
    ) => (
      <EditFieldDialog
        open
        onOpenChange={() => {}}
        field={field}
        options={[]}
        onUpdate={onUpdate}
        onDelete={vi.fn()}
        onAddOption={vi.fn()}
        onEditOption={vi.fn()}
        onDeleteOption={vi.fn()}
        remember={remember}
      />
    )
    const category = createMockEntityField({
      id: 'category',
      name: 'Category',
      fieldtype: 'enumerated',
      flags: 'sort',
    })
    const { rerender } = render(dialog(category, 'Remember last value'))
    fireEvent.click(screen.getByRole('switch', { name: 'Remember last value' }))
    expect(onUpdate).toHaveBeenLastCalledWith({ flags: 'sort,remember' })

    rerender(
      dialog({ ...category, flags: 'remember,sort' }, 'Remember last value')
    )
    fireEvent.click(screen.getByRole('switch', { name: 'Remember last value' }))
    expect(onUpdate).toHaveBeenLastCalledWith({ flags: 'sort' })

    // A text field holds no option to keep, and an app that passes no words
    // for the switch offers none.
    rerender(
      dialog(
        createMockEntityField({ id: 'notes', name: 'Notes' }),
        'Remember last value'
      )
    )
    expect(
      screen.queryByRole('switch', { name: 'Remember last value' })
    ).toBeNull()
    rerender(dialog(category))
    expect(
      screen.queryByRole('switch', { name: 'Remember last value' })
    ).toBeNull()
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
