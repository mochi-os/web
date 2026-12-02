// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi } from 'vitest'
import {
  render,
  screen,
  fireEvent,
  createMockEntityOption,
} from './entity-test-utils'
import { EntityOptionDialog } from './entity-option-dialog'

describe('EntityOptionDialog', () => {
  it('will not save an option whose name was cleared', () => {
    const onUpdate = vi.fn()
    render(
      <EntityOptionDialog
        open
        onOpenChange={() => {}}
        option={createMockEntityOption({ name: 'Todo' })}
        onUpdate={onUpdate}
      />
    )
    const name = screen.getByLabelText('Name')
    expect(name).toHaveAttribute('maxlength', '100')
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
    fireEvent.change(name, { target: { value: '   ' } })
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(onUpdate).not.toHaveBeenCalled()
  })

  it('asks before it deletes the option', async () => {
    const onDelete = vi.fn()
    render(
      <EntityOptionDialog
        open
        onOpenChange={() => {}}
        option={createMockEntityOption({ name: 'Blocked' })}
        onUpdate={vi.fn()}
        onDelete={onDelete}
      />
    )
    fireEvent.pointerDown(
      screen.getByRole('button', { name: 'Open option actions' }),
      { button: 0, ctrlKey: false, pointerType: 'mouse' }
    )
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete option' }))
    expect(onDelete).not.toHaveBeenCalled()
    expect(
      await screen.findByText(
        'Are you sure you want to delete "Blocked"? This action cannot be undone.'
      )
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onDelete).toHaveBeenCalledTimes(1)
  })
})
