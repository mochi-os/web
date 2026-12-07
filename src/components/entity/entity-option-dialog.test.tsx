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

  // The button and Enter both stayed live while the add was out: a double
  // click or a second Enter added two options of the name.
  it('adds once for a second click or Enter while the first is out', async () => {
    let finish = () => {}
    const onAdd = vi.fn(
      () => new Promise<void>((resolve) => (finish = resolve))
    )
    render(<EntityOptionDialog open onOpenChange={() => {}} onAdd={onAdd} />)
    const name = screen.getByLabelText('Name')
    fireEvent.change(name, { target: { value: 'Blocked' } })
    const add = screen.getByRole('button', { name: 'Add option' })
    fireEvent.click(add)
    fireEvent.keyDown(name, { key: 'Enter' })
    fireEvent.click(add)
    expect(onAdd).toHaveBeenCalledTimes(1)
    finish()
    await vi.waitFor(() => expect(add).not.toBeDisabled())
  })

  it('leaves an Enter an input method is composing with to the input method', () => {
    const onAdd = vi.fn(async () => {})
    render(<EntityOptionDialog open onOpenChange={() => {}} onAdd={onAdd} />)
    const name = screen.getByLabelText('Name')
    fireEvent.change(name, { target: { value: 'ブロック' } })
    fireEvent.keyDown(name, { key: 'Enter', isComposing: true })
    fireEvent.keyDown(name, { key: 'Enter', keyCode: 229 })
    expect(onAdd).not.toHaveBeenCalled()
    fireEvent.keyDown(name, { key: 'Enter' })
    expect(onAdd).toHaveBeenCalledTimes(1)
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
