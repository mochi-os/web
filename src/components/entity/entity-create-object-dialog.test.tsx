// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// The create dialog's contract with a failed attempt: the object the first
// try created is the one the retry finishes, and the sentence naming the
// classes a parent may come from is built by the locale, not by joining.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  act,
  render,
  screen,
  waitFor,
  fireEvent,
  createMockEntityDesign,
  createMockEntityClass,
} from './entity-test-utils'
import { EntityCreateObjectDialog } from './entity-create-object-dialog'
import type { EntityObject } from '../../types/entity-object'
import { httpErrors } from '../../lib/http'
import { connectionErrorMessage } from '../../lib/error-normalizer'

function show(over: Record<string, unknown> = {}) {
  const createObject = vi.fn(async (..._args: unknown[]) => ({
    data: { id: 'o1' },
  }))
  const setValue = vi.fn(async (..._args: string[]) => ({}))
  const props = {
    open: true,
    onOpenChange: vi.fn(),
    containerId: 'c1',
    recordId: 'r1',
    // At the top level, as a new class is: the server refuses to create a
    // class the hierarchy gives no position.
    design: createMockEntityDesign({ hierarchy: { task: [''] } }),
    defaultFields: [
      { field: 'status', value: 'todo' },
      { field: 'priority', value: 'high' },
    ],
    srTitle: 'Create',
    srDescription: 'Create an object',
    buildObject: (base: EntityObject) => base,
    listObjects: vi.fn(async () => ({
      data: { objects: [] as EntityObject[] },
    })),
    listPeople: vi.fn(async () => ({ data: { people: [] } })),
    createObject,
    setValue,
    uploadAttachments: vi.fn(async () => ({})),
    searchUsers: vi.fn(async () => ({ data: { results: [] } })),
    ...over,
  }
  const dialog = (open: boolean) => (
    <EntityCreateObjectDialog
      {...(props as Parameters<typeof EntityCreateObjectDialog>[0])}
      open={open}
    />
  )
  // A test that reads the board's list brings its own client; the nearest
  // provider is the one the dialog uses.
  const client = over.client as QueryClient | undefined
  const tree = (open: boolean) =>
    client ? (
      <QueryClientProvider client={client}>{dialog(open)}</QueryClientProvider>
    ) : (
      dialog(open)
    )
  const view = render(tree(props.open as boolean))
  // Opens the same form, as a page does that has held it closed meanwhile.
  const reopen = () => view.rerender(tree(true))
  return { createObject, setValue, reopen }
}

describe('EntityCreateObjectDialog', () => {
  it('finishes the object the failed attempt created instead of creating another', async () => {
    const { createObject, setValue } = show()
    // The board's defaults are written after the object exists; the first
    // write fails.
    setValue.mockRejectedValueOnce(new Error('value write refused'))
    const create = await screen.findByRole('button', { name: 'Create' })
    fireEvent.submit(create.closest('form') as HTMLFormElement)
    await waitFor(() => expect(setValue).toHaveBeenCalled())
    // The button reads Create again once the attempt has settled.
    const again = await screen.findByRole('button', { name: 'Create' })
    expect(createObject).toHaveBeenCalledTimes(1)

    fireEvent.submit(again.closest('form') as HTMLFormElement)
    await waitFor(() =>
      expect(setValue.mock.calls.length).toBeGreaterThanOrEqual(3)
    )
    expect(createObject).toHaveBeenCalledTimes(1)
    expect(setValue.mock.calls.every((call) => call[1] === 'o1')).toBe(true)
  })

  // One request for each field made ten filled fields eleven requests, and a
  // failure among them left a half-filled item.
  it('sends the field values with the object, in one request', async () => {
    const onCreated = vi.fn()
    const values = { status: 'todo', priority: 'high' }
    const createObject = vi.fn(async (..._args: unknown[]) => ({
      data: { id: 'o1', values },
    }))
    const { setValue } = show({ createObject, onCreated })
    const create = await screen.findByRole('button', { name: 'Create' })
    fireEvent.submit(create.closest('form') as HTMLFormElement)
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(createObject).toHaveBeenCalledTimes(1)
    expect(createObject.mock.calls[0][1]).toMatchObject({ values })
    expect(setValue).not.toHaveBeenCalled()
  })

  // The container's owner may run a server from before a create took values:
  // it ignores them, and its answer names none.
  it('writes the values itself where the server took none', async () => {
    const onCreated = vi.fn()
    const { createObject, setValue } = show({ onCreated })
    const create = await screen.findByRole('button', { name: 'Create' })
    fireEvent.submit(create.closest('form') as HTMLFormElement)
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(createObject).toHaveBeenCalledTimes(1)
    expect(setValue.mock.calls).toEqual([
      ['r1', 'o1', 'status', 'todo'],
      ['r1', 'o1', 'priority', 'high'],
    ])
  })

  it('writes only what the object does not hold, such as a value changed before a retry', async () => {
    const onCreated = vi.fn()
    const { setValue } = show({
      onCreated,
      createObject: vi.fn(async () => ({
        data: { id: 'o1', values: { status: 'todo', priority: 'low' } },
      })),
    })
    const create = await screen.findByRole('button', { name: 'Create' })
    fireEvent.submit(create.closest('form') as HTMLFormElement)
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(setValue.mock.calls).toEqual([['r1', 'o1', 'priority', 'high']])
  })

  it('lists the parent classes the way the locale joins a list', async () => {
    // Every class needs a parent and nothing exists yet, so the class stays
    // on the first one and explains what it would need.
    const design = createMockEntityDesign({
      classes: [
        createMockEntityClass({ id: 'bug', name: 'Bug' }),
        createMockEntityClass({ id: 'epic', name: 'Epic' }),
        createMockEntityClass({ id: 'story', name: 'Story' }),
        createMockEntityClass({ id: 'task', name: 'Task' }),
      ],
      fields: { bug: [], epic: [], story: [], task: [] },
      options: {},
      hierarchy: {
        bug: ['epic', 'story', 'task'],
        epic: ['bug'],
        story: ['bug'],
        task: ['bug'],
      },
    })
    show({ design })
    expect(
      await screen.findByText('No Epic, Story, or Task to add to')
    ).toBeInTheDocument()
  })

  // A body the server cuts off mid-transfer reaches the browser as a network
  // failure; the comparison with the client's English "Network Error" never
  // matched once that text was translated. Only files can be too large: an
  // item sent with none is told about the connection.
  it('says the files may be too large when their upload fails in the network', async () => {
    show({
      uploadAttachments: vi.fn(async () => {
        throw httpErrors.network({ url: '/upload' })
      }),
    })
    const picker = document.querySelector<HTMLInputElement>('input[type=file]')!
    fireEvent.change(picker, {
      target: { files: [new File(['a'], 'a.txt', { type: 'text/plain' })] },
    })
    const create = await screen.findByRole('button', { name: 'Create' })
    fireEvent.submit(create.closest('form') as HTMLFormElement)
    expect(
      await screen.findByText(/The files may be too large/)
    ).toBeInTheDocument()
  })

  // The files go only in the last step: a failure before it is not theirs.
  it('tells of the connection when the item, not its files, failed in the network', async () => {
    const { createObject } = show()
    createObject.mockRejectedValueOnce(httpErrors.network({ url: '/create' }))
    const picker = document.querySelector<HTMLInputElement>('input[type=file]')!
    fireEvent.change(picker, {
      target: { files: [new File(['a'], 'a.txt', { type: 'text/plain' })] },
    })
    const create = await screen.findByRole('button', { name: 'Create' })
    fireEvent.submit(create.closest('form') as HTMLFormElement)
    expect(
      await screen.findByText(connectionErrorMessage())
    ).toBeInTheDocument()
  })

  it('tells an item sent without files lost on the network to check the connection', async () => {
    const { createObject } = show()
    createObject.mockRejectedValueOnce(httpErrors.network({ url: '/create' }))
    const create = await screen.findByRole('button', { name: 'Create' })
    fireEvent.submit(create.closest('form') as HTMLFormElement)
    expect(
      await screen.findByText(connectionErrorMessage())
    ).toBeInTheDocument()
  })

  it('says what failed in its own words when the failure has none', async () => {
    const { createObject } = show()
    createObject.mockRejectedValueOnce(new Error(''))
    const create = await screen.findByRole('button', { name: 'Create' })
    fireEvent.submit(create.closest('form') as HTMLFormElement)
    expect(await screen.findByText('Failed to create item')).toBeInTheDocument()
  })

  // Every route reload hands the form a new design object (another member's
  // change, a resync, a poll while the container fills), and each put the
  // defaults back: a copy's title went back to the original's over the
  // title the user had just typed.
  it('keeps what was typed over the defaults when the design reloads', async () => {
    const dialog = (design: ReturnType<typeof createMockEntityDesign>) => (
      <EntityCreateObjectDialog
        {...({
          open: true,
          onOpenChange: vi.fn(),
          containerId: 'c1',
          recordId: 'r1',
          design,
          defaultFields: [
            { field: 'title', value: 'Original' },
            { field: 'status', value: 'todo' },
          ],
          srTitle: 'Create',
          srDescription: 'Create an object',
          buildObject: (base: EntityObject) => base,
          listObjects: vi.fn(async () => ({ data: { objects: [] } })),
          listPeople: vi.fn(async () => ({ data: { people: [] } })),
          createObject: vi.fn(async () => ({ data: { id: 'o1' } })),
          setValue: vi.fn(async () => ({})),
          uploadAttachments: vi.fn(async () => ({})),
          searchUsers: vi.fn(async () => ({ data: { results: [] } })),
        } as unknown as Parameters<typeof EntityCreateObjectDialog>[0])}
      />
    )
    const { rerender } = render(
      dialog(createMockEntityDesign({ hierarchy: { task: [''] } }))
    )
    const title = await screen.findByDisplayValue('Original')
    fireEvent.focus(title)
    fireEvent.change(title, { target: { value: 'Retyped' } })
    fireEvent.blur(title)
    rerender(dialog(createMockEntityDesign({ hierarchy: { task: [''] } })))
    await act(async () => {})
    expect(screen.getByDisplayValue('Retyped')).toBeInTheDocument()
    expect(screen.queryByDisplayValue('Original')).toBeNull()
  })

  it('leads the Create button with the add glyph', async () => {
    show()
    const create = await screen.findByRole('button', { name: 'Create' })
    expect(create.querySelector('svg.lucide-plus')).not.toBeNull()
    expect(create.querySelector('svg.lucide-check')).toBeNull()
  })
})

// A copy of an object: the form opens on its class, and Create copies the
// attachments it still carries onto the new object.
describe('EntityCreateObjectDialog making a copy', () => {
  const two = () =>
    createMockEntityDesign({
      classes: [
        createMockEntityClass({ id: 'bug', name: 'Bug' }),
        createMockEntityClass({ id: 'task', name: 'Task' }),
      ],
      fields: { bug: [], task: [] },
      options: {},
      hierarchy: { bug: [''], task: [''] },
    })

  const submit = async () => {
    const create = await screen.findByRole('button', { name: 'Create' })
    fireEvent.submit(create.closest('form') as HTMLFormElement)
  }

  it('opens on the class it is given, not the first', async () => {
    const { createObject } = show({
      design: two(),
      defaultFields: [],
      defaultClass: 'task',
    })
    await submit()
    await waitFor(() => expect(createObject).toHaveBeenCalledTimes(1))
    expect(createObject.mock.calls[0][1]).toMatchObject({ class: 'task' })
  })

  it('copies the attachments it carries onto the new object, less any taken off', async () => {
    const copyAttachments = vi.fn(async (..._args: unknown[]) => ({}))
    show({
      copyAttachments,
      copied: [
        { id: 'a1', name: 'plan.png' },
        { id: 'a2', name: 'notes.txt' },
      ],
    })
    expect(await screen.findByText('plan.png')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Remove notes.txt' }))
    expect(screen.queryByText('notes.txt')).toBeNull()
    await submit()
    await waitFor(() => expect(copyAttachments).toHaveBeenCalledTimes(1))
    expect(copyAttachments).toHaveBeenCalledWith('r1', 'o1', ['a1'])
  })

  it('copies them once when a later step fails and Create is tried again', async () => {
    const copyAttachments = vi.fn(async (..._args: unknown[]) => ({}))
    const uploadAttachments = vi
      .fn(async (..._args: unknown[]) => ({}))
      .mockRejectedValueOnce(new Error('upload refused'))
    show({
      copyAttachments,
      uploadAttachments,
      copied: [{ id: 'a1', name: 'plan.png' }],
    })
    const input = document.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'extra.txt')] },
    })
    await submit()
    await waitFor(() => expect(uploadAttachments).toHaveBeenCalledTimes(1))
    await submit()
    await waitFor(() => expect(uploadAttachments).toHaveBeenCalledTimes(2))
    expect(copyAttachments).toHaveBeenCalledTimes(1)
  })

  it.each(['First value', ''])(
    'saves a field changed back to %j after another upload failure',
    async (finalValue) => {
      const onCreated = vi.fn()
      const uploadAttachments = vi
        .fn(async () => ({}))
        .mockRejectedValueOnce(new Error('first upload refused'))
        .mockRejectedValueOnce(new Error('second upload refused'))
      const { setValue } = show({
        defaultFields: [{ field: 'description', value: 'First value' }],
        uploadAttachments,
        onCreated,
        createObject: vi.fn(async () => ({
          data: { id: 'o1', values: { description: 'First value' } },
        })),
      })
      const input = document.querySelector(
        'input[type="file"]'
      ) as HTMLInputElement
      fireEvent.change(input, {
        target: { files: [new File(['x'], 'extra.txt')] },
      })
      await submit()
      await screen.findByText('first upload refused')
      fireEvent.change(screen.getByDisplayValue('First value'), {
        target: { value: 'Second value' },
      })
      await submit()
      await screen.findByText('second upload refused')
      expect(setValue).toHaveBeenLastCalledWith(
        'r1',
        'o1',
        'description',
        'Second value'
      )
      fireEvent.change(screen.getByDisplayValue('Second value'), {
        target: { value: finalValue },
      })
      await submit()
      await waitFor(() => expect(onCreated).toHaveBeenCalled())
      expect(setValue).toHaveBeenLastCalledWith(
        'r1',
        'o1',
        'description',
        finalValue
      )
    }
  )

  it('copies nothing for a new item that is no copy', async () => {
    const copyAttachments = vi.fn(async (..._args: unknown[]) => ({}))
    const { createObject } = show({ copyAttachments })
    await submit()
    await waitFor(() => expect(createObject).toHaveBeenCalledTimes(1))
    expect(copyAttachments).not.toHaveBeenCalled()
  })
})

// The board's list, which the dialog adds the new object to as soon as it is
// made rather than waiting for a reload.
describe('EntityCreateObjectDialog and the board list', () => {
  // The first load is empty; any reload after it stays pending, so the list
  // reads as the dialog left it.
  function board() {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    })
    const listObjects = vi
      .fn()
      .mockResolvedValueOnce({ data: { objects: [] as EntityObject[] } })
      .mockReturnValue(new Promise(() => {}))
    const copies = () =>
      (
        client.getQueryData(['objects', 'c1']) as { objects: EntityObject[] }
      ).objects.filter((object) => object.id === 'o1').length
    return { client, listObjects, copies }
  }

  async function create(onCreated: ReturnType<typeof vi.fn>) {
    const button = await screen.findByRole('button', { name: 'Create' })
    fireEvent.submit(button.closest('form') as HTMLFormElement)
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
  }

  it('adds the new object at once', async () => {
    const { client, listObjects, copies } = board()
    const onCreated = vi.fn()
    show({ client, listObjects, onCreated })
    await waitFor(() => expect(listObjects).toHaveBeenCalled())
    await create(onCreated)
    expect(copies()).toBe(1)
  })

  it('adds it once when a reload has already brought it', async () => {
    const { client, listObjects, copies } = board()
    const onCreated = vi.fn()
    // The server's object/create message reloads the list while the dialog
    // is still writing the board's defaults.
    const setValue = vi.fn(async () => {
      client.setQueryData(['objects', 'c1'], {
        objects: [{ id: 'o1', class: 'task', values: {} } as EntityObject],
      })
      return {}
    })
    show({ client, listObjects, onCreated, setValue })
    await waitFor(() => expect(listObjects).toHaveBeenCalled())
    await create(onCreated)
    expect(copies()).toBe(1)
  })
})

// A class whose positions were all unchecked in the design editor has no
// hierarchy entry, and the server refuses to create it anywhere.
describe('EntityCreateObjectDialog with a class that has no position', () => {
  const retired = createMockEntityClass({ id: 'retired', name: 'Retired' })
  const task = createMockEntityClass({ id: 'task', name: 'Task' })

  function designOf(classes: ReturnType<typeof createMockEntityClass>[]) {
    return createMockEntityDesign({
      classes,
      fields: Object.fromEntries(classes.map((cls) => [cls.id, []])),
      options: {},
      hierarchy: { task: [''] },
    })
  }

  // The objects arrive when the test says so, so what the dialog offers can
  // be read after it has reconsidered its classes against them.
  function deferredObjects() {
    let resolve: (objects: EntityObject[]) => void = () => {}
    const listObjects = vi.fn(
      () =>
        new Promise<{ data: { objects: EntityObject[] } }>((done) => {
          resolve = (objects) => done({ data: { objects } })
        })
    )
    async function arrive() {
      await waitFor(() => expect(listObjects).toHaveBeenCalled())
      await act(async () => resolve([]))
    }
    return { listObjects, arrive }
  }

  // Radix Select drives the type picker, and jsdom implements none of this.
  beforeEach(() => {
    Element.prototype.hasPointerCapture ??= () => false
    Element.prototype.setPointerCapture ??= () => {}
    Element.prototype.releasePointerCapture ??= () => {}
    Element.prototype.scrollIntoView ??= () => {}
  })

  async function submitted(
    createObject: ReturnType<typeof show>['createObject']
  ) {
    const create = await screen.findByRole('button', { name: 'Create' })
    fireEvent.submit(create.closest('form') as HTMLFormElement)
    await waitFor(() => expect(createObject).toHaveBeenCalled())
    return createObject.mock.calls[0][1]
  }

  it('leaves it out of the type picker once the objects have loaded', async () => {
    const { listObjects, arrive } = deferredObjects()
    show({ design: designOf([task, retired]), defaultFields: [], listObjects })
    await arrive()

    fireEvent.click(screen.getByRole('combobox'))
    expect(
      await screen.findByRole('option', { name: 'Task' })
    ).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Retired' })).toBeNull()
  })

  it('creates the next class instead, before the objects have loaded', async () => {
    const { createObject } = show({
      design: designOf([retired, task]),
      defaultFields: [],
      listObjects: vi.fn(() => new Promise(() => {})),
    })
    expect(await submitted(createObject)).toMatchObject({ class: 'task' })
  })

  it('has nothing to create when that is the only class', async () => {
    const { listObjects, arrive } = deferredObjects()
    show({ design: designOf([retired]), defaultFields: [], listObjects })
    await arrive()

    expect(
      screen.getByText(
        'No item types can be created yet. Create the required parent items first.'
      )
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled()
  })

  // A select the design flags "remember" starts where the last item created
  // on this device left it, as the calendars app keeps an event's all-day.
  describe('remembering the last value', () => {
    // Storage outside the shell keys on the app id the page names, and keeps
    // nothing without one.
    beforeEach(() => {
      localStorage.clear()
      const meta = document.createElement('meta')
      meta.name = 'mochi:app:identifier'
      meta.content = '1tests'
      document.head.append(meta)
    })
    afterEach(() => {
      document.head.querySelector('meta[name="mochi:app:identifier"]')?.remove()
    })

    const KEY = 'app:1tests:create:remembered'
    const design = (flags = 'remember') => {
      const base = createMockEntityDesign({ hierarchy: { task: [''] } })
      return {
        ...base,
        fields: {
          task: base.fields.task.map((f) =>
            f.id === 'priority' ? { ...f, flags } : f
          ),
        },
      }
    }
    const keep = (value: string) =>
      localStorage.setItem(
        KEY,
        JSON.stringify({ r1: { task: { priority: value } } })
      )
    const stored = () => JSON.parse(localStorage.getItem(KEY) ?? '{}')
    // Lets the stored values be read, or a write land, before going on.
    const settle = () =>
      act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20))
      })
    // The form a page has held closed while the stored values were read,
    // then opened: the way it is almost always met.
    const opened = async (over: Record<string, unknown>) => {
      const shown = show({ ...over, open: false })
      await settle()
      shown.reopen()
      return shown
    }
    const submit = async () => {
      const create = await screen.findByRole('button', { name: 'Create' })
      fireEvent.submit(create.closest('form') as HTMLFormElement)
    }
    const status = [{ field: 'status', value: 'todo' }]
    const wrote = (setValue: ReturnType<typeof vi.fn>, field: string) =>
      setValue.mock.calls.some((call) => call[2] === field)

    it('starts a flagged select on the value the last item was created with', async () => {
      keep('low')
      const { setValue } = await opened({
        design: design(),
        defaultFields: status,
      })
      await submit()
      await waitFor(() =>
        expect(setValue).toHaveBeenCalledWith('r1', 'o1', 'priority', 'low')
      )
    })

    it('takes it when the value is read only after the form has opened', async () => {
      keep('low')
      const { setValue } = show({ design: design(), defaultFields: status })
      await settle()
      await submit()
      await waitFor(() =>
        expect(setValue).toHaveBeenCalledWith('r1', 'o1', 'priority', 'low')
      )
    })

    it('lets the column the item was created in win, and remembers that', async () => {
      keep('low')
      const { setValue } = await opened({ design: design() })
      await submit()
      await waitFor(() =>
        expect(setValue).toHaveBeenCalledWith('r1', 'o1', 'priority', 'high')
      )
      await waitFor(() => expect(stored().r1.task.priority).toBe('high'))
    })

    it('ignores an option since deleted', async () => {
      keep('gone')
      const { setValue } = await opened({
        design: design(),
        defaultFields: status,
      })
      await submit()
      await waitFor(() => expect(setValue).toHaveBeenCalled())
      expect(wrote(setValue, 'priority')).toBe(false)
    })

    it('ignores a field the design does not flag', async () => {
      keep('low')
      const { setValue } = await opened({
        design: design('sort'),
        defaultFields: status,
      })
      await submit()
      await waitFor(() => expect(setValue).toHaveBeenCalled())
      expect(wrote(setValue, 'priority')).toBe(false)
    })

    it('remembers a field left empty as empty, over what was kept', async () => {
      // Kept but since deleted, so the form opens with the field empty.
      keep('gone')
      const { setValue } = await opened({
        design: design(),
        defaultFields: status,
      })
      await submit()
      await waitFor(() => expect(setValue).toHaveBeenCalled())
      await waitFor(() => expect(stored().r1.task.priority).toBe(''))
    })

    it('neither fills nor records a copy, which repeats the copied item', async () => {
      keep('low')
      const { setValue } = await opened({
        design: design(),
        defaultFields: status,
        defaultClass: 'task',
      })
      await submit()
      await waitFor(() => expect(setValue).toHaveBeenCalled())
      expect(wrote(setValue, 'priority')).toBe(false)
      await settle()
      expect(stored().r1.task.priority).toBe('low')
    })
  })
})
