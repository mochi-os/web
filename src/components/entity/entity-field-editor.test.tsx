// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi } from 'vitest'
import {
  cleanup,
  render,
  screen,
  fireEvent,
  createMockEntityField,
  createMockEntityOption,
} from './entity-test-utils'
import { EntityFieldEditor } from './entity-field-editor'

const searchUsers = vi.fn(async () => [])

function show(over: Record<string, unknown>) {
  const onChange = vi.fn()
  const onValidationError = vi.fn()
  render(
    <EntityFieldEditor
      field={createMockEntityField()}
      value=''
      options={[]}
      onChange={onChange}
      onValidationError={onValidationError}
      searchUsers={searchUsers}
      immediate
      {...over}
    />
  )
  return { onChange, onValidationError }
}

describe('EntityFieldEditor', () => {
  describe('checklist', () => {
    const field = createMockEntityField({
      id: 'steps',
      name: 'Steps',
      fieldtype: 'checklist',
    })
    const value = JSON.stringify([{ id: 'a', text: 'Draft', done: false }])

    it('keeps typed item text local until the field is left', () => {
      const { onChange } = show({ field, value })
      const input = screen.getByDisplayValue('Draft')
      fireEvent.change(input, { target: { value: 'Drafting' } })
      fireEvent.change(input, { target: { value: 'Drafting now' } })
      expect(onChange).not.toHaveBeenCalled()
      fireEvent.blur(input)
      expect(onChange).toHaveBeenCalledTimes(1)
      expect(JSON.parse(onChange.mock.calls[0][0])[0].text).toBe('Drafting now')
    })

    it('commits on Enter as well', () => {
      const { onChange } = show({ field, value })
      const input = screen.getByDisplayValue('Draft')
      fireEvent.change(input, { target: { value: 'Done soon' } })
      fireEvent.keyDown(input, { key: 'Enter' })
      fireEvent.blur(input)
      expect(onChange).toHaveBeenCalledTimes(1)
    })

    it('leaves an Enter an input method is composing with to the input method', () => {
      const first = show({ field, value })
      const item = screen.getByDisplayValue('Draft')
      item.focus()
      fireEvent.change(item, { target: { value: 'したがき' } })
      fireEvent.keyDown(item, { key: 'Enter', isComposing: true })
      fireEvent.keyDown(item, { key: 'Enter', keyCode: 229 })
      expect(document.activeElement).toBe(item)
      expect(first.onChange).not.toHaveBeenCalled()
      cleanup()

      const { onChange } = show({ field, value })
      const added = screen.getByPlaceholderText('Add item')
      fireEvent.change(added, { target: { value: 'あたらしい' } })
      fireEvent.keyDown(added, { key: 'Enter', isComposing: true })
      fireEvent.keyDown(added, { key: 'Enter', keyCode: 229 })
      expect(onChange).not.toHaveBeenCalled()
      fireEvent.keyDown(added, { key: 'Enter' })
      expect(onChange).toHaveBeenCalledTimes(1)
    })

    it('shows the remove control where there is no hover', () => {
      show({ field, value })
      const remove = screen.getByRole('button', { name: 'Remove item' })
      expect(remove.className).toContain('[@media(hover:none)]:opacity-100')
    })

    it('exposes completion progress to assistive technology', () => {
      show({ field, value })

      expect(
        screen.getByRole('progressbar', { name: 'Steps' })
      ).toHaveAttribute('aria-valuenow', '0')
    })

    it('moves the editor bar with the items that are done', () => {
      show({
        field,
        value: JSON.stringify([
          { id: 'a', text: 'Draft', done: true },
          { id: 'b', text: 'Review', done: false },
        ]),
      })

      expect(
        screen.getByRole('progressbar', { name: 'Steps' })
      ).toHaveAttribute('aria-valuenow', '50')
    })

    it('shows the same bar in the read-only view', () => {
      show({
        field,
        readOnly: true,
        value: JSON.stringify([
          { id: 'a', text: 'Draft', done: true },
          { id: 'b', text: 'Review', done: false },
          { id: 'c', text: 'Ship', done: true },
          { id: 'd', text: 'Tell', done: true },
        ]),
      })

      expect(
        screen.getByRole('progressbar', { name: 'Steps' })
      ).toHaveAttribute('aria-valuenow', '75')
    })

    it('draws no bar for an empty read-only list', () => {
      show({ field, readOnly: true, value: '[]' })

      expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
    })

    it('toggles one item of a list written without ids', () => {
      const { onChange } = show({
        field,
        value: JSON.stringify([
          { text: 'Draft', done: false },
          { text: 'Review', done: false },
        ]),
      })

      fireEvent.click(screen.getAllByRole('switch')[0])

      expect(onChange).toHaveBeenCalledTimes(1)
      expect(JSON.parse(onChange.mock.calls[0][0])).toEqual([
        { id: 'item-0', text: 'Draft', done: true },
        { id: 'item-1', text: 'Review', done: false },
      ])
    })

    it('reads an item marked checked as done', () => {
      show({
        field,
        readOnly: true,
        value: JSON.stringify([
          { text: 'Draft', checked: true },
          { text: 'Review', checked: false },
        ]),
      })

      expect(
        screen.getByRole('progressbar', { name: 'Steps' })
      ).toHaveAttribute('aria-valuenow', '50')
    })
  })

  describe('text pattern', () => {
    const field = createMockEntityField({
      id: 'code',
      name: 'Code',
      fieldtype: 'text',
      rows: 1,
      pattern: '^[A-Z]{3}$',
    })

    it('refuses a value the pattern rejects and says so', () => {
      const { onChange, onValidationError } = show({ field })
      const input = screen.getByRole('textbox')
      fireEvent.change(input, { target: { value: 'abcd' } })
      expect(onChange).not.toHaveBeenCalled()
      expect(onValidationError).toHaveBeenLastCalledWith(true)
      expect(
        screen.getByText('Does not match the required pattern')
      ).toBeInTheDocument()
    })

    it('writes a value the pattern accepts and clears the error', () => {
      const { onChange, onValidationError } = show({ field })
      const input = screen.getByRole('textbox')
      fireEvent.change(input, { target: { value: 'abcd' } })
      fireEvent.change(input, { target: { value: 'ABC' } })
      expect(onChange).toHaveBeenCalledWith('ABC')
      expect(onValidationError).toHaveBeenLastCalledWith(false)
      expect(
        screen.queryByText('Does not match the required pattern')
      ).toBeNull()
    })

    it('constrains nothing when the pattern does not compile', () => {
      const { onChange } = show({ field: { ...field, pattern: '[' } })
      fireEvent.change(screen.getByRole('textbox'), {
        target: { value: 'anything' },
      })
      expect(onChange).toHaveBeenCalledWith('anything')
    })
  })

  describe('date', () => {
    it('renders the shared picker and commits a typed day', () => {
      const { onChange } = show({
        field: createMockEntityField({ fieldtype: 'date' }),
        value: '2026-09-22',
      })
      expect(screen.getByRole('button', { name: 'Choose a date' })).toBeTruthy()
      const input = screen.getByDisplayValue('2026-09-22')
      fireEvent.focus(input)
      fireEvent.change(input, { target: { value: '2026-10-01' } })
      expect(onChange).toHaveBeenLastCalledWith('2026-10-01')
    })

    it('says so when the text left in the field is not a day', () => {
      const { onValidationError } = show({
        field: createMockEntityField({ fieldtype: 'date' }),
      })
      const input = screen.getByRole('textbox')
      fireEvent.focus(input)
      fireEvent.change(input, { target: { value: 'soon' } })
      fireEvent.blur(input)
      expect(screen.getByText('Invalid date')).toBeTruthy()
      expect(onValidationError).toHaveBeenLastCalledWith(true)
    })

    // Read as midnight on the device and written in the user's zone, the
    // stored day read one early where that zone was behind the device's; a
    // value that is no day threw in render.
    it('shows the stored day read-only, and text that is no day as it is', () => {
      const zone = process.env.TZ
      process.env.TZ = 'Asia/Tokyo'
      try {
        show({
          field: createMockEntityField({ fieldtype: 'date' }),
          value: '2026-11-17',
          readOnly: true,
        })
        show({
          field: createMockEntityField({ fieldtype: 'date' }),
          value: 'soon',
          readOnly: true,
        })
      } finally {
        if (zone === undefined) delete process.env.TZ
        else process.env.TZ = zone
      }
      expect(screen.getByText('2026-11-17')).toBeInTheDocument()
      expect(screen.getByText('soon')).toBeInTheDocument()
    })
  })

  // The select listed the options and nothing else, so a value once chosen
  // could not be cleared; a required field keeps no way out of holding one.
  describe('option select', () => {
    const options = [
      createMockEntityOption({ id: 'open', name: 'Open', colour: '' }),
      createMockEntityOption({ id: 'done', name: 'Done', colour: '' }),
    ]
    const choose = (name: string) => {
      const trigger = screen.getByRole('combobox')
      fireEvent.pointerDown(
        trigger,
        new MouseEvent('pointerdown', { bubbles: true, button: 0 })
      )
      fireEvent.click(trigger)
      fireEvent.click(screen.getByRole('option', { name }))
    }

    it('offers None, which clears the value', () => {
      const { onChange } = show({
        field: createMockEntityField({ id: 'stage', fieldtype: 'enumerated' }),
        value: 'open',
        options,
      })
      choose('None')
      expect(onChange).toHaveBeenLastCalledWith('')
    })

    it('offers no None for a required field', () => {
      show({
        field: createMockEntityField({
          id: 'stage',
          fieldtype: 'enumerated',
          flags: 'required',
        }),
        value: 'open',
        options,
      })
      const trigger = screen.getByRole('combobox')
      fireEvent.pointerDown(
        trigger,
        new MouseEvent('pointerdown', { bubbles: true, button: 0 })
      )
      fireEvent.click(trigger)
      expect(screen.queryByRole('option', { name: 'None' })).toBeNull()
      expect(screen.getByRole('option', { name: 'Done' })).toBeInTheDocument()
    })
  })

  // A person picked from the directory, a member who left, or anyone on a
  // replica is not in the members list; the read-only panel showed a dash, as
  // if the field were empty.
  describe('person display', () => {
    const field = createMockEntityField({ id: 'owner', fieldtype: 'user' })
    it('names a person from the names the page holds, not the members alone', () => {
      show({
        field,
        value: 'p1',
        readOnly: true,
        names: { reader: 'Reader', p1: 'Ada' },
      })
      expect(screen.getByText('Ada')).toBeInTheDocument()
    })

    it('says unknown for a person the loaded names lack, never their id', () => {
      show({ field, value: 'p2', readOnly: true, names: { reader: 'Reader' } })
      expect(screen.getByText('Unknown')).toBeInTheDocument()
      expect(screen.queryByText('p2')).toBeNull()
    })
  })

  // The item panel and the new-item form drew each name as a label tied to
  // nothing: a screen reader heard "edit text" for every field, and clicking
  // the name focused nothing.
  describe('labels', () => {
    it.each([
      ['text', 'Title', { rows: 1 }],
      ['text', 'Notes', { rows: 3 }],
      ['number', 'Points', {}],
      ['checkbox', 'Done', {}],
      ['date', 'Due', {}],
      ['enumerated', 'Stage', {}],
      ['url', 'Link', {}],
    ] as const)(
      'names a %s field by its own label',
      (fieldtype, name, extra) => {
        show({
          field: createMockEntityField({
            id: name.toLowerCase(),
            name,
            fieldtype,
            ...extra,
          }),
          layout: 'row',
        })
        const control = screen.getByLabelText(name)
        expect(control.tagName).toMatch(/^(INPUT|TEXTAREA|BUTTON)$/)
      }
    )
  })

  describe('number display', () => {
    it('groups the digits and keeps every decimal the value carries', () => {
      const field = createMockEntityField({
        id: 'amount',
        name: 'Amount',
        fieldtype: 'number',
      })
      show({ field, value: '1234567.125', readOnly: true })
      expect(screen.getByText('1,234,567.125')).toBeInTheDocument()
    })
  })
})
