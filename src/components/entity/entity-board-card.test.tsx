// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi } from 'vitest'
import { i18n } from '@lingui/core'
import {
  render,
  screen,
  fireEvent,
  createMockEntityField,
  createMockEntityObject,
} from './entity-test-utils'
import { EntityBoardCard } from './entity-board-card'

describe('EntityBoardCard', () => {
  // A loaded people list always holds the reader, so an empty one is still
  // loading; one that lacks the person never will name them.
  it('reads a person a loaded list lacks as unknown, never as the id', () => {
    const person = 'p'.repeat(50)
    const card = (peopleMap: Record<string, string>) => (
      <EntityBoardCard
        object={createMockEntityObject({
          values: { title: 'Deal', reviewer: person },
        })}
        fields={[
          createMockEntityField({ id: 'title', name: 'Title', card: 1 }),
          createMockEntityField({
            id: 'reviewer',
            name: 'Reviewer',
            fieldtype: 'user',
            card: 1,
          }),
        ]}
        options={{}}
        peopleMap={peopleMap}
        fallbackTitle={() => 'Untitled'}
      />
    )
    const { rerender } = render(card({}))
    expect(screen.queryByText('Unknown')).toBeNull()
    rerender(card({ reader: 'Reader' }))
    expect(screen.getByText('Unknown')).toBeInTheDocument()
    expect(screen.queryByText(person)).toBeNull()
    rerender(card({ reader: 'Reader', [person]: 'Ada' }))
    expect(screen.getByText('Ada')).toBeInTheDocument()
  })

  // The design preview passes no names at all: its cards drew a pulsing
  // skeleton for as long as the editor was open.
  it('reads a person as unknown where no names will ever come', () => {
    const person = 'p'.repeat(50)
    const { container } = render(
      <EntityBoardCard
        object={createMockEntityObject({
          values: { title: 'Deal', reviewer: person },
        })}
        fields={[
          createMockEntityField({ id: 'title', name: 'Title', card: 1 }),
          createMockEntityField({
            id: 'reviewer',
            name: 'Reviewer',
            fieldtype: 'user',
            card: 1,
          }),
        ]}
        options={{}}
        fallbackTitle={() => 'Untitled'}
      />
    )
    expect(screen.getByText('Unknown')).toBeInTheDocument()
    expect(container.querySelector('[data-slot="skeleton"]')).toBeNull()
  })

  // A date field holds a calendar day: read as midnight on the device and
  // written in the user's zone it showed the day before; a value that is no
  // day threw in render and replaced the whole board.
  it('shows a date field as its stored day, and text that is no day as it is', () => {
    const zone = process.env.TZ
    process.env.TZ = 'Asia/Tokyo'
    try {
      render(
        <EntityBoardCard
          object={createMockEntityObject({
            values: { title: 'Deal', due: '2026-11-17', broken: 'soon' },
          })}
          fields={[
            createMockEntityField({ id: 'title', name: 'Title', card: 1 }),
            createMockEntityField({
              id: 'due',
              name: 'Due',
              fieldtype: 'date',
              card: 1,
            }),
            createMockEntityField({
              id: 'broken',
              name: 'Broken',
              fieldtype: 'date',
              card: 1,
            }),
          ]}
          options={{}}
          fallbackTitle={() => 'Untitled'}
        />
      )
    } finally {
      if (zone === undefined) delete process.env.TZ
      else process.env.TZ = zone
    }
    expect(screen.getByText('2026-11-17')).toBeInTheDocument()
    expect(screen.getByText('soon')).toBeInTheDocument()
  })

  it('formats a number field for the locale', () => {
    const field = createMockEntityField({
      id: 'amount',
      name: 'Amount',
      fieldtype: 'number',
      card: 1,
    })
    render(
      <EntityBoardCard
        object={createMockEntityObject({
          values: { title: 'Deal', amount: '1234567.5' },
        })}
        fields={[
          createMockEntityField({ id: 'title', name: 'Title', card: 1 }),
          field,
        ]}
        options={{}}
        fallbackTitle={() => 'Untitled'}
      />
    )
    expect(screen.getByText('1,234,567.5')).toBeInTheDocument()
  })

  it('counts the done items of a checklist written with checked', () => {
    render(
      <EntityBoardCard
        object={createMockEntityObject({
          values: {
            title: 'Deal',
            steps: JSON.stringify([
              { text: 'Draft', checked: true },
              { text: 'Review', checked: false },
            ]),
          },
        })}
        fields={[
          createMockEntityField({ id: 'title', name: 'Title', card: 1 }),
          createMockEntityField({
            id: 'steps',
            name: 'Steps',
            fieldtype: 'checklist',
            card: 1,
          }),
        ]}
        options={{}}
        fallbackTitle={() => 'Untitled'}
      />
    )
    expect(screen.getByText('1/2')).toBeInTheDocument()
  })

  it('counts the nested children below the depth cap with a plural form', () => {
    // The Plural macro hands the count to the catalogue; a template literal
    // renders the same English without reaching i18n.
    const original = i18n._.bind(i18n)
    const spy = vi.spyOn(i18n, '_').mockImplementation((...args: unknown[]) => {
      // The Trans component passes (id, values, { message }); the macro
      // passes one descriptor object.
      const descriptor = (
        typeof args[0] === 'object'
          ? args[0]
          : { id: args[0], values: args[1], ...(args[2] as object) }
      ) as { message?: string; values?: Record<string, unknown> }
      if (descriptor.message?.includes('plural'))
        return `PLURAL(${String(Object.values(descriptor.values ?? {})[0])})`
      return original(...(args as [string]))
    })
    const parent = createMockEntityObject({ id: 'p' })
    const kid = createMockEntityObject({
      id: 'k',
      parent: 'p',
      values: { title: 'Kid' },
    })
    render(
      <EntityBoardCard
        object={parent}
        fields={[
          createMockEntityField({ id: 'title', name: 'Title', card: 1 }),
        ]}
        options={{}}
        fallbackTitle={() => 'Untitled'}
        depth={3}
        children={[kid]}
        childrenByParent={{ p: [kid] }}
      />
    )
    expect(screen.getByText('PLURAL(1)')).toBeInTheDocument()
    spy.mockRestore()
  })

  // A card was a div with a click handler: Tab never stopped on it, a screen
  // reader heard no control, and only a drag moved it to another column.
  it('is a control named by its title, opened by Enter, and moved from its menu', async () => {
    const onClick = vi.fn()
    const onMove = vi.fn()
    render(
      <EntityBoardCard
        object={createMockEntityObject({ values: { title: 'Deal' } })}
        fields={[
          createMockEntityField({ id: 'title', name: 'Title', card: 1 }),
        ]}
        options={{}}
        fallbackTitle={() => 'Deal'}
        onClick={onClick}
        moves={[
          { id: 'won', name: 'Won' },
          { id: '', name: '[not set]' },
        ]}
        onMove={onMove}
      />
    )
    const card = screen.getByRole('button', { name: 'Deal' })
    expect(card).toHaveAttribute('tabindex', '0')
    expect(card).toHaveAttribute('data-card-focus')
    fireEvent.keyDown(card, { key: 'Enter' })
    fireEvent.keyDown(card, { key: ' ' })
    expect(onClick).toHaveBeenCalledTimes(2)

    fireEvent.pointerDown(
      screen.getByRole('button', { name: 'More actions' }),
      new MouseEvent('pointerdown', { bubbles: true, button: 0 })
    )
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Won' }))
    expect(onMove).toHaveBeenCalledWith('won')
    expect(onClick).toHaveBeenCalledTimes(2)
  })

  it('shows how many sub-items it holds beside its menu, and nothing for none', () => {
    const parent = createMockEntityObject({ id: 'p', values: { title: 'Ticket' } })
    const kids = ['a', 'b'].map((id) =>
      createMockEntityObject({ id, parent: 'p', values: { title: `Task ${id}` } })
    )
    const card = (children: typeof kids) => (
      <EntityBoardCard
        object={parent}
        fields={[
          createMockEntityField({ id: 'title', name: 'Title', card: 1 }),
        ]}
        options={{}}
        fallbackTitle={() => 'Ticket'}
        children={children}
        childrenByParent={{ p: children }}
        moves={[{ id: 'done', name: 'Done' }]}
        onMove={vi.fn()}
      />
    )
    const { rerender } = render(card(kids))
    const menu = screen.getByRole('button', { name: 'More actions' })
    expect(menu.parentElement?.textContent).toBe('2')
    rerender(card([]))
    expect(
      screen.getByRole('button', { name: 'More actions' }).parentElement
        ?.textContent
    ).toBe('')
  })

  // A button's descendants are presentational to a screen reader, so a card
  // that was itself the button hid its menu and its child cards inside it.
  it('holds no control inside another', () => {
    const onClick = vi.fn()
    const onChildClick = vi.fn()
    const parent = createMockEntityObject({
      id: 'p',
      values: { title: 'Parent' },
    })
    const kid = createMockEntityObject({
      id: 'k',
      parent: 'p',
      values: { title: 'Kid' },
    })
    render(
      <EntityBoardCard
        object={parent}
        fields={[
          createMockEntityField({ id: 'title', name: 'Title', card: 1 }),
        ]}
        options={{}}
        fallbackTitle={(object) => (object.id === 'p' ? 'Parent' : 'Kid')}
        onClick={onClick}
        onChildClick={onChildClick}
        children={[kid]}
        childrenByParent={{ p: [kid] }}
        moves={[{ id: 'won', name: 'Won' }]}
        onMove={() => {}}
      />
    )
    const controls = screen.getAllByRole('button')
    expect(controls.map((c) => c.textContent || c.getAttribute('aria-label')))
      .toEqual(expect.arrayContaining(['Parent', 'Kid', 'More actions']))
    for (const control of controls) {
      expect(
        control.querySelector('button, [role="button"], [tabindex]')
      ).toBeNull()
    }
    // The page's j/k keys focus the first control in a card's wrapper: the
    // parent's own, before its children's.
    expect(document.querySelector('[data-card-focus]')).toBe(
      screen.getByRole('button', { name: 'Parent' })
    )
    fireEvent.keyDown(screen.getByRole('button', { name: 'Kid' }), {
      key: 'Enter',
    })
    expect(onChildClick).toHaveBeenCalledTimes(1)
    expect(onClick).not.toHaveBeenCalled()
  })

  // A count that recursed through children named in a cycle overflowed the
  // stack and froze the tab.
  it('counts each nested child once where their parents form a cycle', () => {
    const parent = createMockEntityObject({ id: 'p' })
    const kid = createMockEntityObject({ id: 'k', parent: 'p' })
    const back = createMockEntityObject({ id: 'p', parent: 'k' })
    render(
      <EntityBoardCard
        object={parent}
        fields={[
          createMockEntityField({ id: 'title', name: 'Title', card: 1 }),
        ]}
        options={{}}
        fallbackTitle={() => 'Untitled'}
        depth={3}
        children={[kid]}
        childrenByParent={{ p: [kid], k: [back] }}
      />
    )
    expect(screen.getByText('+1 nested')).toBeInTheDocument()
  })
})
