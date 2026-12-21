// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi } from 'vitest'
import { i18n } from '@lingui/core'
import { render, screen, createMockEntityField } from './entity-test-utils'
import { EntityActivityList } from './entity-activity-list'

const activities = [
  {
    id: 'a1',
    user: 'u1',
    name: 'Ada',
    action: 'update',
    field: 'due_date',
    oldvalue: '1',
    newvalue: '2',
    created: 1,
  },
  {
    id: 'a2',
    user: 'u1',
    name: 'Ada',
    action: 'create',
    field: '',
    oldvalue: '',
    newvalue: '',
    created: 2,
  },
  {
    id: 'a3',
    user: 'u1',
    name: 'Ada',
    action: 'update',
    field: 'gone',
    oldvalue: '',
    newvalue: '',
    created: 3,
  },
]

describe('EntityActivityList', () => {
  it('names the field from the design and never shows its id', async () => {
    render(
      <EntityActivityList
        containerId='c1'
        objectId='o1'
        listActivity={vi.fn(async () => ({ data: { activities } }))}
        fields={[createMockEntityField({ id: 'due_date', name: 'Due date' })]}
      />
    )
    expect(await screen.findByText(/^Updated Due date/)).toBeInTheDocument()
    expect(screen.getByText('Created')).toBeInTheDocument()
    // A field the design no longer has is not named by its id.
    expect(screen.queryByText(/due_date/)).toBeNull()
    expect(screen.queryByText(/gone/)).toBeNull()
    expect(screen.getAllByText('Updated')).toHaveLength(1)
  })

  it('names the past-tense actions the server logs', async () => {
    const logged = (action: string, id: string) => ({
      id,
      user: 'u1',
      name: 'Ada',
      action,
      field: '',
      oldvalue: '',
      newvalue: '',
      created: 1,
    })
    render(
      <EntityActivityList
        containerId='c1'
        objectId='o1'
        listActivity={vi.fn(async () => ({
          data: {
            activities: [
              logged('created', 'a'),
              logged('updated', 'b'),
              logged('moved', 'c'),
            ],
          },
        }))}
      />
    )
    expect(await screen.findByText('Created')).toBeInTheDocument()
    expect(screen.getByText('Updated')).toBeInTheDocument()
    expect(screen.getByText('Moved')).toBeInTheDocument()
    expect(screen.queryByText('Changed')).toBeNull()
  })

  // The server names what an entry refers to; the list formats the rest by the
  // field's type and never shows an id.
  it('shows what the server named, and formats the rest by type', async () => {
    const entry = (
      id: string,
      action: string,
      field: string,
      oldvalue: string,
      newvalue: string,
      display: Record<string, string>
    ) => ({
      id,
      user: 'u1',
      name: '',
      action,
      field,
      oldvalue,
      newvalue,
      created: 1,
      display,
    })
    const person = 'p'.repeat(50)
    render(
      <EntityActivityList
        containerId='c1'
        objectId='o1'
        listActivity={vi.fn(async () => ({
          data: {
            activities: [
              entry('a1', 'updated', 'stage', 'lead', 'won', {
                field: 'Stage',
                type: 'enumerated',
                old: 'Lead',
                new: 'Won',
              }),
              entry('a2', 'updated', 'owner', '', person, {
                field: 'Owner',
                type: 'user',
                new: 'Ada Lovelace',
              }),
              entry('a3', 'moved', 'parent', '', 'obj9', { new: 'Launch' }),
              entry('a4', 'updated', 'class', 'task', 'bug', {
                old: 'Task',
                new: 'Bug',
              }),
              entry('a5', 'linked', 'blocks', '', 'obj8', { new: 'Deploy' }),
              entry('a6', 'updated', 'done', '0', '1', {
                field: 'Done',
                type: 'checkbox',
              }),
              entry('a7', 'updated', 'points', '', '1500', {
                field: 'Points',
                type: 'number',
              }),
              entry('a8', 'moved', 'parent', 'obj7', '', {}),
            ],
          },
        }))}
      />
    )
    expect(await screen.findByText('Won')).toBeInTheDocument()
    expect(screen.getByText('Lead')).toBeInTheDocument()
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument()
    expect(screen.getByText('Launch')).toBeInTheDocument()
    expect(screen.getByText(/^Changed class/)).toBeInTheDocument()
    expect(screen.getByText('Task')).toBeInTheDocument()
    expect(screen.getByText('Bug')).toBeInTheDocument()
    expect(screen.getByText(/^Blocks/)).toBeInTheDocument()
    expect(screen.getByText('Deploy')).toBeInTheDocument()
    expect(screen.getByText('No')).toBeInTheDocument()
    expect(screen.getByText('Yes')).toBeInTheDocument()
    expect(screen.getByText('1,500')).toBeInTheDocument()
    // A parent that no longer exists reads as unknown, the top level by name.
    expect(
      screen.getByText('Unknown', { selector: '.line-through' })
    ).toBeInTheDocument()
    expect(screen.getAllByText('Top level')).toHaveLength(2)
    // No stored id is ever shown: not an option's, a person's, an object's or a class's.
    for (const raw of [
      'lead',
      'won',
      person,
      'obj9',
      'obj8',
      'obj7',
      'task',
      'bug',
    ]) {
      expect(screen.queryByText(raw)).toBeNull()
    }
    // A person the server could not name reads as unknown, not as their id.
    expect(screen.queryByText('u1')).toBeNull()
  })

  // The server names every option it still has; a deleted one's side carries
  // only its stored id. A date is a calendar day, written with no zone; a
  // value that is no day is shown as it is rather than thrown on.
  it('never shows a deleted option by its id, and writes days as stored', async () => {
    const zone = process.env.TZ
    process.env.TZ = 'Asia/Tokyo'
    try {
      render(
        <EntityActivityList
          containerId='c1'
          objectId='o1'
          listActivity={vi.fn(async () => ({
            data: {
              activities: [
                {
                  id: 'a1',
                  user: 'u1',
                  name: 'Ada',
                  action: 'updated',
                  field: 'stage',
                  oldvalue: 'opt_gone',
                  newvalue: 'opt_won',
                  created: 1,
                  display: { field: 'Stage', type: 'enumerated', new: 'Won' },
                },
                {
                  id: 'a2',
                  user: 'u1',
                  name: 'Ada',
                  action: 'updated',
                  field: 'due',
                  oldvalue: 'soon',
                  newvalue: '2026-11-17',
                  created: 2,
                  display: { field: 'Due', type: 'date' },
                },
              ],
            },
          }))}
        />
      )
      expect(await screen.findByText('Won')).toBeInTheDocument()
    } finally {
      if (zone === undefined) delete process.env.TZ
      else process.env.TZ = zone
    }
    expect(screen.queryByText('opt_gone')).toBeNull()
    expect(
      screen.getByText('Unknown', { selector: '.line-through' })
    ).toBeInTheDocument()
    expect(screen.getByText('2026-11-17')).toBeInTheDocument()
    expect(screen.getByText('soon')).toBeInTheDocument()
  })

  // A field the class no longer has leaves the entry with no type: its stored
  // values may be a person's id or a checklist's JSON, so neither is shown.
  // An attached file's name names no field and is shown as it is.
  it('shows no stored value for a field it has no type for', async () => {
    const person = 'p'.repeat(50)
    const checklist = JSON.stringify([{ id: 'i1', text: 'Draft', done: true }])
    render(
      <EntityActivityList
        containerId='c1'
        objectId='o1'
        listActivity={vi.fn(async () => ({
          data: {
            activities: [
              {
                id: 'a1',
                user: 'u1',
                name: 'Ada',
                action: 'updated',
                field: 'gone_person',
                oldvalue: '',
                newvalue: person,
                created: 1,
              },
              {
                id: 'a2',
                user: 'u1',
                name: 'Ada',
                action: 'updated',
                field: 'gone_list',
                oldvalue: '[]',
                newvalue: checklist,
                created: 2,
              },
              {
                id: 'a3',
                user: 'u1',
                name: 'Ada',
                action: 'attached',
                field: '',
                oldvalue: '',
                newvalue: 'report.pdf',
                created: 3,
              },
              {
                id: 'a4',
                user: 'u1',
                name: 'Ada',
                action: 'updated',
                field: 'title',
                oldvalue: 'Old title',
                newvalue: 'New title',
                created: 4,
                display: { field: 'Title', type: 'text' },
              },
            ],
          },
        }))}
        fields={[]}
      />
    )
    expect(await screen.findByText('report.pdf')).toBeInTheDocument()
    expect(screen.getByText('Old title')).toBeInTheDocument()
    expect(screen.getByText('New title')).toBeInTheDocument()
    expect(screen.queryByText(new RegExp(person))).toBeNull()
    expect(screen.queryByText(/Draft|\[\]/)).toBeNull()
    expect(screen.getAllByText('Updated')).toHaveLength(2)
  })

  // The label and both values are one message, so a right-to-left catalogue
  // can write the arrow pointing from the old value to the new.
  it('asks for the whole change line as one message', async () => {
    const original = i18n._.bind(i18n)
    const asked: string[] = []
    const spy = vi.spyOn(i18n, '_').mockImplementation((...args: unknown[]) => {
      const [id, values, options] = args as [
        string,
        Record<string, unknown>,
        { message?: string } | undefined,
      ]
      const message = options?.message
      if (typeof id === 'string' && message?.includes('→')) {
        asked.push(message)
        return original(id, values, {
          ...options,
          message: message.replace('→', '←'),
        })
      }
      return original(...(args as [string]))
    })
    try {
      render(
        <EntityActivityList
          containerId='c1'
          objectId='o1'
          listActivity={vi.fn(async () => ({
            data: {
              activities: [
                {
                  id: 'a1',
                  user: 'u1',
                  name: 'Ada',
                  action: 'updated',
                  field: 'stage',
                  oldvalue: 'lead',
                  newvalue: 'won',
                  created: 1,
                  display: {
                    field: 'Stage',
                    type: 'enumerated',
                    old: 'Lead',
                    new: 'Won',
                  },
                },
              ],
            },
          }))}
        />
      )
      const won = await screen.findByText('Won')
      expect(won.closest('p')).toHaveTextContent('Updated Stage: Lead ← Won')
      expect(asked).toEqual(['{label}: <0>{before}</0> → <1>{value}</1>'])
    } finally {
      spy.mockRestore()
    }
  })

  it('says the load failed rather than that there is no activity', async () => {
    render(
      <EntityActivityList
        containerId='c1'
        objectId='o1'
        listActivity={vi.fn(async () => {
          throw new Error('Server unreachable')
        })}
      />
    )
    expect(await screen.findByText(/Server unreachable/)).toBeInTheDocument()
    expect(screen.queryByText('No activity yet')).toBeNull()
  })
})

// A person's avatar route names one of their activity rows, so a list that
// built each row's own address fetched the same picture once per row.
describe('EntityActivityList avatars', () => {
  it('draws every row by one person from their first row', async () => {
    const row = (id: string, user: string) => ({
      id,
      user,
      name: user,
      action: 'created',
      field: '',
      oldvalue: '',
      newvalue: '',
      created: 1,
    })
    render(
      <EntityActivityList
        containerId='p1'
        objectId='o1'
        listActivity={vi.fn(async () => ({
          data: {
            activities: [
              row('a1', 'Ann'),
              row('a2', 'Bob'),
              row('a3', 'Ann'),
              row('a4', 'Bob'),
              row('a5', ''),
            ],
          },
        }))}
        fields={[]}
      />
    )
    const sources = async (name: string) =>
      (await screen.findAllByAltText(`Avatar for ${name}`)).map((img) =>
        img.getAttribute('src')
      )
    expect(await sources('Ann')).toEqual([
      '/p1/-/activity/a1/asset/avatar',
      '/p1/-/activity/a1/asset/avatar',
    ])
    expect(await sources('Bob')).toEqual([
      '/p1/-/activity/a2/asset/avatar',
      '/p1/-/activity/a2/asset/avatar',
    ])
    // A row naming no one keeps its own address rather than borrowing one.
    expect(screen.getByAltText('Avatar')).toHaveAttribute(
      'src',
      '/p1/-/activity/a5/asset/avatar'
    )
  })
})
