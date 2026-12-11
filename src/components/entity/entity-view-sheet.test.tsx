// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi, beforeAll } from 'vitest'

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.releasePointerCapture = () => {}
  Element.prototype.scrollIntoView = () => {}
})
import {
  render,
  screen,
  fireEvent,
  createMockEntityClass,
  createMockEntityView,
} from './entity-test-utils'
import { ViewSheet } from './entity-view-sheet'

function openSort() {
  // The sort select is the one whose current value reads None.
  const trigger = screen
    .getAllByRole('combobox')
    .find((el) => el.textContent?.includes('None')) as HTMLElement
  fireEvent.pointerDown(
    trigger,
    new MouseEvent('pointerdown', { bubbles: true, button: 0, ctrlKey: false })
  )
  fireEvent.click(trigger)
}

describe('ViewSheet', () => {
  it('offers the Number sort only where objects are numbered', () => {
    const { unmount } = render(
      <ViewSheet
        open
        onOpenChange={() => {}}
        mode='create'
        fields={[]}
        classes={[createMockEntityClass()]}
        onCreate={vi.fn()}
      />
    )
    openSort()
    expect(screen.queryByRole('option', { name: 'Number' })).toBeNull()
    expect(screen.getByRole('option', { name: 'Created' })).toBeInTheDocument()
    unmount()

    render(
      <ViewSheet
        open
        onOpenChange={() => {}}
        mode='create'
        numbered
        fields={[]}
        classes={[createMockEntityClass()]}
        onCreate={vi.fn()}
      />
    )
    openSort()
    expect(screen.getByRole('option', { name: 'Number' })).toBeInTheDocument()
  })

  it('keeps Number listed for a view that already sorts by it', () => {
    render(
      <ViewSheet
        open
        onOpenChange={() => {}}
        mode='edit'
        fields={[]}
        classes={[createMockEntityClass()]}
        view={createMockEntityView({ sort: 'number' })}
        onUpdate={vi.fn()}
      />
    )
    const trigger = screen
      .getAllByRole('combobox')
      .find((el) => el.textContent?.includes('Number')) as HTMLElement
    expect(trigger).toBeDefined()
  })

  it('asks before it deletes the view', async () => {
    const onDelete = vi.fn()
    render(
      <ViewSheet
        open
        onOpenChange={() => {}}
        mode='edit'
        fields={[]}
        classes={[createMockEntityClass()]}
        view={createMockEntityView({ name: 'Roadmap' })}
        onUpdate={vi.fn()}
        onDelete={onDelete}
      />
    )
    fireEvent.pointerDown(
      screen.getByRole('button', { name: 'Open view actions' }),
      { button: 0, ctrlKey: false, pointerType: 'mouse' }
    )
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete view' }))
    expect(onDelete).not.toHaveBeenCalled()
    expect(
      await screen.findByText(
        'Are you sure you want to delete "Roadmap"? This action cannot be undone.'
      )
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onDelete).toHaveBeenCalledTimes(1)
  })

  it('leads Add view with the add glyph', () => {
    render(
      <ViewSheet
        open
        onOpenChange={() => {}}
        mode='create'
        fields={[]}
        classes={[createMockEntityClass()]}
        onCreate={vi.fn()}
      />
    )
    const add = screen.getByRole('button', { name: 'Add view' })
    expect(add.querySelector('svg.lucide-plus')).not.toBeNull()
  })

  // Each click while the request was out added another view of the same name.
  it('adds one view for a second click while the first is out', async () => {
    let finish = () => {}
    const onCreate = vi.fn(
      () => new Promise<void>((resolve) => (finish = resolve))
    )
    render(
      <ViewSheet
        open
        onOpenChange={() => {}}
        mode='create'
        fields={[]}
        classes={[createMockEntityClass()]}
        onCreate={onCreate}
      />
    )
    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: 'Mine' },
    })
    const add = screen.getByRole('button', { name: 'Add view' })
    fireEvent.click(add)
    fireEvent.click(add)
    expect(onCreate).toHaveBeenCalledTimes(1)
    expect(add).toBeDisabled()
    finish()
    await vi.waitFor(() => expect(add).not.toBeDisabled())
  })

  // An empty class list is the stored form of "every class": turning the
  // last one off showed every class under switches that all read off.
  it('keeps the last class on', () => {
    const onUpdateClasses = vi.fn()
    render(
      <ViewSheet
        open
        onOpenChange={() => {}}
        mode='edit'
        fields={[]}
        classes={[
          createMockEntityClass({ id: 'task', name: 'Task' }),
          createMockEntityClass({ id: 'bug', name: 'Bug' }),
        ]}
        view={createMockEntityView({ classes: ['task'] })}
        onUpdate={vi.fn()}
        onUpdateClasses={onUpdateClasses}
      />
    )
    const task = screen.getByRole('switch', { name: 'Task' })
    expect(task).toBeDisabled()
    fireEvent.click(task)
    expect(onUpdateClasses).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('switch', { name: 'Bug' }))
    expect(onUpdateClasses).toHaveBeenLastCalledWith(['task', 'bug'])
  })

  // The list's Class and ID columns had no switch anywhere: they are kept as
  // the view's own `show`, apart from its fields.
  it("switches a list view's Class and ID columns, the ID where items are numbered", () => {
    const onUpdate = vi.fn()
    const { unmount } = render(
      <ViewSheet
        open
        onOpenChange={() => {}}
        mode='edit'
        numbered
        fields={[]}
        classes={[createMockEntityClass()]}
        view={createMockEntityView({ viewtype: 'list', show: 'id' })}
        onUpdate={onUpdate}
      />
    )
    expect(screen.getByRole('switch', { name: 'ID' })).toBeChecked()
    fireEvent.click(screen.getByRole('switch', { name: 'Class' }))
    expect(onUpdate).toHaveBeenLastCalledWith({ show: 'id,class' })
    unmount()

    render(
      <ViewSheet
        open
        onOpenChange={() => {}}
        mode='edit'
        fields={[]}
        classes={[createMockEntityClass()]}
        view={createMockEntityView({ viewtype: 'list' })}
        onUpdate={vi.fn()}
      />
    )
    expect(screen.getByRole('switch', { name: 'Class' })).toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: 'ID' })).toBeNull()
  })
})
