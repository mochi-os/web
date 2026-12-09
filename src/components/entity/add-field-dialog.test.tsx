// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from './entity-test-utils'
import { AddFieldDialog } from './add-field-dialog'

describe('AddFieldDialog', () => {
  it('caps the name where the server does and leads Add with the add glyph', () => {
    render(<AddFieldDialog open onOpenChange={() => {}} onAdd={vi.fn()} />)
    expect(screen.getByLabelText('Name')).toHaveAttribute('maxlength', '100')
    const add = screen.getByRole('button', { name: 'Add field' })
    expect(add.querySelector('svg.lucide-plus')).not.toBeNull()
    expect(add.querySelector('svg.lucide-check')).toBeNull()
  })

  // Each click while the request was out added another field of the name,
  // and a refused add escaped as an unhandled rejection.
  it('adds once for a second click while the first is out, and keeps the form when refused', async () => {
    let refuse = (_: Error) => {}
    const onAdd = vi.fn(
      () => new Promise<void>((_, reject) => (refuse = reject))
    )
    const onOpenChange = vi.fn()
    render(<AddFieldDialog open onOpenChange={onOpenChange} onAdd={onAdd} />)
    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: 'Due' },
    })
    const add = screen.getByRole('button', { name: 'Add field' })
    fireEvent.click(add)
    fireEvent.click(add)
    expect(onAdd).toHaveBeenCalledTimes(1)
    expect(add).toBeDisabled()
    refuse(new Error('refused'))
    await vi.waitFor(() => expect(add).not.toBeDisabled())
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Name')).toHaveValue('Due')
  })

  it('leaves an option name an input method is composing to the input method', () => {
    render(<AddFieldDialog open onOpenChange={() => {}} onAdd={vi.fn()} />)
    const trigger = screen.getByRole('combobox')
    fireEvent.pointerDown(
      trigger,
      new MouseEvent('pointerdown', { bubbles: true, button: 0 })
    )
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('option', { name: 'Select' }))
    const option = screen.getByPlaceholderText('Option name')
    fireEvent.change(option, { target: { value: 'ひらく' } })
    fireEvent.keyDown(option, { key: 'Enter', isComposing: true })
    fireEvent.keyDown(option, { key: 'Enter', keyCode: 229 })
    expect(screen.queryByText('ひらく', { selector: 'span' })).toBeNull()
    expect(option).toHaveValue('ひらく')
    fireEvent.keyDown(option, { key: 'Enter' })
    expect(screen.getByText('ひらく', { selector: 'span' })).toBeInTheDocument()
    expect(option).toHaveValue('')
  })
})
