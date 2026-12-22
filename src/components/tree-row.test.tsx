// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { I18nProvider } from '@lingui/react'
import { i18n } from '@lingui/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { TreeRow } from './tree-row'

describe('TreeRow', () => {
  it('shows Unknown, not an id, for a class or person it cannot name', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider i18n={i18n}>
          <table>
            <tbody>
              <TreeRow
                object={{
                  id: 'o1',
                  class: 'cls_7',
                  values: { owner: 'usr_3' },
                }}
                depth={0}
                hasChildren={false}
                isExpanded={false}
                anySiblingHasChildren={false}
                fields={[{ id: 'owner', name: 'Owner', fieldtype: 'user' }]}
                options={{}}
                // Loaded: the names always hold the reader.
                peopleMap={{ reader: 'Reader' }}
                classMap={{}}
                showId={false}
                isDragOver={false}
                isDragBefore={false}
                isDragAfter={false}
                canReorder={false}
                canReparent={false}
                onToggleExpand={() => {}}
                onClick={() => {}}
                onDragStart={() => {}}
                onDragOver={() => {}}
                onDragEnd={() => {}}
              />
            </tbody>
          </table>
        </I18nProvider>
      </QueryClientProvider>
    )
    expect(screen.getAllByText('Unknown')).toHaveLength(2)
    expect(screen.queryByText('cls_7')).not.toBeInTheDocument()
    expect(screen.queryByText('usr_3')).not.toBeInTheDocument()
  })

  // As the board card shows them: a tick for a ticked box and nothing for an
  // unticked one, never the stored 1 or 0, and a number in the reader's format.
  it('shows a checkbox as a tick and a number formatted, never as stored', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider i18n={i18n}>
          <table>
            <tbody>
              <TreeRow
                object={{
                  id: 'o1',
                  class: 'c',
                  values: { ticked: '1', unticked: '0', amount: '1234567.50' },
                }}
                depth={0}
                hasChildren={false}
                isExpanded={false}
                anySiblingHasChildren={false}
                fields={[
                  { id: 'ticked', name: 'Ticked', fieldtype: 'checkbox' },
                  { id: 'unticked', name: 'Unticked', fieldtype: 'checkbox' },
                  { id: 'amount', name: 'Amount', fieldtype: 'number' },
                ]}
                options={{}}
                peopleMap={{}}
                classMap={{ c: 'Class' }}
                showId={false}
                isDragOver={false}
                isDragBefore={false}
                isDragAfter={false}
                canReorder={false}
                canReparent={false}
                onToggleExpand={() => {}}
                onClick={() => {}}
                onDragStart={() => {}}
                onDragOver={() => {}}
                onDragEnd={() => {}}
              />
            </tbody>
          </table>
        </I18nProvider>
      </QueryClientProvider>
    )
    expect(screen.getByRole('img', { name: 'Ticked' })).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'Unticked' })).toBeNull()
    expect(screen.queryByText('1')).toBeNull()
    expect(screen.queryByText('0')).toBeNull()
    expect(screen.getByText('1,234,567.50')).toBeInTheDocument()
  })

  // The list reads a checklist as the board card and the editor do: an item
  // written with checked counts as done, a null or string item is skipped
  // rather than throwing the whole cell to a dash.
  it('counts a checklist as the board card does', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider i18n={i18n}>
          <table>
            <tbody>
              <TreeRow
                object={{
                  id: 'o1',
                  class: 'c',
                  values: {
                    checked: JSON.stringify([
                      { text: 'A', checked: true },
                      { text: 'B', checked: true },
                      { text: 'C', checked: true },
                    ]),
                    mixed: JSON.stringify([
                      { text: 'A', done: true },
                      null,
                      'stray',
                      { text: 'B', done: false },
                    ]),
                  },
                }}
                depth={0}
                hasChildren={false}
                isExpanded={false}
                anySiblingHasChildren={false}
                fields={[
                  { id: 'checked', name: 'Checked', fieldtype: 'checklist' },
                  { id: 'mixed', name: 'Mixed', fieldtype: 'checklist' },
                ]}
                options={{}}
                peopleMap={{}}
                classMap={{ c: 'Class' }}
                showId={false}
                isDragOver={false}
                isDragBefore={false}
                isDragAfter={false}
                canReorder={false}
                canReparent={false}
                onToggleExpand={() => {}}
                onClick={() => {}}
                onDragStart={() => {}}
                onDragOver={() => {}}
                onDragEnd={() => {}}
              />
            </tbody>
          </table>
        </I18nProvider>
      </QueryClientProvider>
    )
    expect(screen.getByText('3/3')).toBeInTheDocument()
    expect(screen.getByText('1/2')).toBeInTheDocument()
    expect(screen.queryByText('—')).toBeNull()
  })

  // A date field holds a calendar day. Read as midnight on the device and
  // written in the user's zone, it showed the day before wherever the zone
  // was behind the device's; a value that is no day threw in render and took
  // the whole list down.
  it('shows a day as stored, text that is no day as it is, and no option id', () => {
    const zone = process.env.TZ
    process.env.TZ = 'Asia/Tokyo'
    try {
      render(
        <QueryClientProvider client={new QueryClient()}>
          <I18nProvider i18n={i18n}>
            <table>
              <tbody>
                <TreeRow
                  object={{
                    id: 'o1',
                    class: 'c',
                    values: {
                      due: '2099-11-17',
                      late: '2020-01-01',
                      broken: 'next week',
                      status: 'opt_gone',
                    },
                  }}
                  depth={0}
                  hasChildren={false}
                  isExpanded={false}
                  anySiblingHasChildren={false}
                  fields={[
                    { id: 'due', name: 'Due', fieldtype: 'date' },
                    { id: 'late', name: 'Late', fieldtype: 'date' },
                    { id: 'broken', name: 'Broken', fieldtype: 'date' },
                    { id: 'status', name: 'Status', fieldtype: 'enumerated' },
                  ]}
                  options={{
                    status: [{ id: 'opt_open', name: 'Open', colour: '' }],
                  }}
                  peopleMap={{}}
                  classMap={{ c: 'Class' }}
                  showId={false}
                  isDragOver={false}
                  isDragBefore={false}
                  isDragAfter={false}
                  canReorder={false}
                  canReparent={false}
                  onToggleExpand={() => {}}
                  onClick={() => {}}
                  onDragStart={() => {}}
                  onDragOver={() => {}}
                  onDragEnd={() => {}}
                />
              </tbody>
            </table>
          </I18nProvider>
        </QueryClientProvider>
      )
    } finally {
      if (zone === undefined) delete process.env.TZ
      else process.env.TZ = zone
    }
    expect(screen.getByText('2099-11-17')).not.toHaveClass('text-destructive')
    expect(screen.getByText('2020-01-01')).toHaveClass('text-destructive')
    expect(screen.getByText('next week')).toBeInTheDocument()
    expect(screen.queryByText('opt_gone')).toBeNull()
  })

  // Matches the header: the handle and the first content column stay put, and
  // everything after them scrolls.
  it('pins the handle and first content cells', () => {
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider i18n={i18n}>
          <table>
            <tbody>
              <TreeRow
                object={{ id: 'o1', class: 'c', values: { title: 'A' } }}
                depth={0}
                hasChildren={false}
                isExpanded={false}
                anySiblingHasChildren={false}
                fields={[
                  { id: 'title', name: 'Title', fieldtype: 'text' },
                  { id: 'due', name: 'Due', fieldtype: 'date' },
                ]}
                options={{}}
                peopleMap={{}}
                classMap={{}}
                titleFieldId='title'
                showId={false}
                isDragOver={false}
                isDragBefore={false}
                isDragAfter={false}
                canReorder={false}
                canReparent={false}
                onToggleExpand={() => {}}
                onClick={() => {}}
                onDragStart={() => {}}
                onDragOver={() => {}}
                onDragEnd={() => {}}
              />
            </tbody>
          </table>
        </I18nProvider>
      </QueryClientProvider>
    )
    const cells = container.querySelectorAll('td')
    expect(cells[0]).toHaveClass('sticky', 'start-0')
    expect(cells[1]).toHaveClass('sticky', 'start-10')
    expect(cells[2]).not.toHaveClass('sticky')
    expect(cells[2]).toHaveClass('min-w-[15rem]')
  })

  // A row was a <tr> with a click handler: Tab stopped only on its expand
  // chevron, so a keyboard user could open no item in the list.
  it('opens the item from a control named by its title', () => {
    const onClick = vi.fn()
    render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider i18n={i18n}>
          <table>
            <tbody>
              <TreeRow
                object={{ id: 'o1', class: 'c', values: { title: 'Ship it' } }}
                depth={0}
                hasChildren={false}
                isExpanded={false}
                anySiblingHasChildren={false}
                fields={[{ id: 'title', name: 'Title', fieldtype: 'text' }]}
                options={{}}
                classMap={{}}
                titleFieldId='title'
                showId={false}
                isDragOver={false}
                isDragBefore={false}
                isDragAfter={false}
                canReorder={false}
                canReparent={false}
                onToggleExpand={() => {}}
                onClick={onClick}
                onDragStart={() => {}}
                onDragOver={() => {}}
                onDragEnd={() => {}}
              />
            </tbody>
          </table>
        </I18nProvider>
      </QueryClientProvider>
    )
    const open = screen.getByRole('button', { name: 'Ship it' })
    expect(open).toHaveAttribute('data-card-focus')
    fireEvent.click(open)
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(onClick).toHaveBeenCalledWith('o1')
  })
})
