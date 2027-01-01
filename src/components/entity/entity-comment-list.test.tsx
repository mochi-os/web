// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// A person's avatar route names one of their comments, so a thread that built
// each comment's own address fetched the same picture once per comment: an
// item with 80 comments by one person sent 81 avatar and 81 style requests.

import { afterEach, describe, it, expect, vi } from 'vitest'
import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from './entity-test-utils'
import { EntityCommentList } from './entity-comment-list'
import { useAuthStore } from '../../stores/auth-store'
import type { EntityAttachment, EntityComment } from '../../types/entity-object'

function by(
  id: string,
  author: string,
  children: EntityComment[] = []
): EntityComment {
  return {
    id,
    parent: '',
    author,
    name: author,
    content: `body ${id}`,
    created: 1,
    edited: 0,
    children,
    attachments: [],
  }
}

describe('EntityCommentList avatars', () => {
  it('fetches each person once, however many comments and replies', async () => {
    const comments = [
      by('c1', 'Bob', [by('c2', 'Ann'), by('c3', 'Bob', [by('c4', 'Ann')])]),
      by('c5', 'Ann'),
      by('c6', 'Bob'),
    ]
    render(
      <EntityCommentList
        containerId='p1'
        objectId='o1'
        listComments={vi.fn(async () => ({
          data: { comments, count: comments.length },
        }))}
        listPeople={vi.fn(async () => ({ data: { people: [] } }))}
        createComment={vi.fn()}
        updateComment={vi.fn()}
        deleteComment={vi.fn()}
      />
    )
    const sources = async (name: string) =>
      (await screen.findAllByAltText(`Avatar for ${name}`)).map((img) =>
        img.getAttribute('src')
      )
    // Replies come before the next comment, so Ann's first is the reply c2.
    expect(await sources('Ann')).toEqual([
      '/p1/-/comment/c2/asset/avatar',
      '/p1/-/comment/c2/asset/avatar',
      '/p1/-/comment/c2/asset/avatar',
    ])
    expect(await sources('Bob')).toEqual([
      '/p1/-/comment/c1/asset/avatar',
      '/p1/-/comment/c1/asset/avatar',
      '/p1/-/comment/c1/asset/avatar',
    ])
  })
})

// Mentions travel as ids beside the text: a new comment, a reply and an edit
// each hand the app's calls the people picked whose token the text holds.
describe('EntityCommentList mentions', () => {
  afterEach(() => useAuthStore.setState({ identity: '' }))

  async function show() {
    useAuthStore.setState({ identity: 'u1' })
    const createComment = vi.fn(async () => ({}))
    const updateComment = vi.fn(async () => ({}))
    const listPeople = vi.fn(async () => ({
      data: {
        people: [
          { id: 'p1', name: 'Ann' },
          { id: 'p2', name: 'Bob' },
        ],
      },
    }))
    const comments = [{ ...by('c1', 'u1'), name: 'Ada' }]
    render(
      <EntityCommentList
        containerId='k1'
        objectId='o1'
        listComments={vi.fn(async () => ({
          data: { comments, count: comments.length },
        }))}
        listPeople={listPeople}
        createComment={createComment}
        updateComment={updateComment}
        deleteComment={vi.fn()}
      />
    )
    await screen.findByText('body c1')
    await waitFor(() => expect(listPeople).toHaveBeenCalled())
    await act(async () => {})
    return { createComment, updateComment }
  }

  function mention(box: HTMLElement, text: string) {
    fireEvent.change(box, { target: { value: text } })
    fireEvent.keyDown(box, { key: 'Enter' })
  }

  it('hands a new comment its mentions', async () => {
    const { createComment } = await show()
    mention(screen.getByPlaceholderText('Add a comment'), 'hi @An')
    fireEvent.click(screen.getByRole('button', { name: 'Submit comment' }))
    await waitFor(() =>
      expect(createComment).toHaveBeenCalledWith(
        'k1',
        'o1',
        'hi @[Ann]',
        undefined,
        undefined,
        undefined,
        ['p1']
      )
    )
  })

  it('hands a reply its mentions', async () => {
    const { createComment } = await show()
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }))
    mention(screen.getByPlaceholderText('Reply to Ada'), 'ok @Bo')
    fireEvent.click(screen.getByRole('button', { name: 'Submit reply' }))
    await waitFor(() =>
      expect(createComment).toHaveBeenCalledWith(
        'k1',
        'o1',
        'ok @[Bob]',
        'c1',
        undefined,
        undefined,
        ['p2']
      )
    )
  })

  it('hands an edit its mentions', async () => {
    const { updateComment } = await show()
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    mention(screen.getByDisplayValue('body c1'), 'body c1 @An')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(updateComment).toHaveBeenCalledWith(
        'k1',
        'o1',
        'c1',
        'body c1 @[Ann]',
        ['p1']
      )
    )
  })
})

// An edit can add files to a comment and remove its attachments. All of it is
// staged in the edit until Save; Cancel drops it.
describe('EntityCommentList attachment edits', () => {
  afterEach(() => useAuthStore.setState({ identity: '' }))

  const attachment = (id: string, name: string): EntityAttachment => ({
    id,
    name,
    size: 3,
    type: 'text/plain',
    created: 1,
  })

  async function show(
    updateComment: (...args: unknown[]) => Promise<unknown> = vi.fn(
      async () => ({})
    )
  ) {
    useAuthStore.setState({ identity: 'u1' })
    const comments = [
      {
        ...by('c1', 'u1'),
        name: 'Ada',
        attachments: [attachment('a1', 'one.txt'), attachment('a2', 'two.txt')],
      },
    ]
    const listPeople = vi.fn(async () => ({ data: { people: [] } }))
    render(
      <EntityCommentList
        containerId='k1'
        objectId='o1'
        listComments={vi.fn(async () => ({
          data: { comments, count: comments.length },
        }))}
        listPeople={listPeople}
        createComment={vi.fn()}
        updateComment={updateComment}
        deleteComment={vi.fn()}
      />
    )
    await screen.findByText('body c1')
    await waitFor(() => expect(listPeople).toHaveBeenCalled())
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  }

  const editor = () =>
    document.querySelector('[data-comment-editor]') as HTMLElement | null
  const inEditor = () => within(editor() as HTMLElement)
  const remove = (name: string) =>
    fireEvent.click(
      within(inEditor().getByTitle(name)).getByRole('button', {
        name: 'Remove',
      })
    )
  const attach = (file: File) =>
    fireEvent.change(
      (editor() as HTMLElement).querySelector(
        'input[type=file]'
      ) as HTMLInputElement,
      { target: { files: [file] } }
    )
  const save = () =>
    fireEvent.click(inEditor().getByRole('button', { name: 'Save' }))

  it("shows the comment's attachments in the edit, each removable", async () => {
    await show()
    expect(inEditor().getByTitle('one.txt')).toBeInTheDocument()
    expect(inEditor().getByTitle('two.txt')).toBeInTheDocument()
    expect(inEditor().getAllByRole('button', { name: 'Remove' })).toHaveLength(
      2
    )
  })

  it('hands the save its removals and the files added', async () => {
    const updateComment = vi.fn(async () => ({}))
    await show(updateComment)
    remove('one.txt')
    expect(inEditor().queryByTitle('one.txt')).toBeNull()
    const file = new File(['x'], 'three.txt', { type: 'text/plain' })
    attach(file)
    expect(inEditor().getByTitle('three.txt')).toBeInTheDocument()
    save()
    await waitFor(() =>
      expect(updateComment).toHaveBeenCalledWith(
        'k1',
        'o1',
        'c1',
        'body c1',
        [],
        [file],
        ['a1'],
        expect.any(Function)
      )
    )
    await waitFor(() => expect(editor()).toBeNull())
  })

  it('saves a removal on its own, without files', async () => {
    const updateComment = vi.fn(async () => ({}))
    await show(updateComment)
    remove('two.txt')
    save()
    await waitFor(() =>
      expect(updateComment).toHaveBeenCalledWith(
        'k1',
        'o1',
        'c1',
        'body c1',
        [],
        undefined,
        ['a2']
      )
    )
    await waitFor(() => expect(editor()).toBeNull())
  })

  it('sends nothing on Cancel and drops what the edit staged', async () => {
    const updateComment = vi.fn(async () => ({}))
    await show(updateComment)
    remove('one.txt')
    attach(new File(['x'], 'three.txt', { type: 'text/plain' }))
    expect(inEditor().queryByTitle('one.txt')).toBeNull()
    expect(inEditor().getByTitle('three.txt')).toBeInTheDocument()
    fireEvent.click(inEditor().getByRole('button', { name: 'Cancel' }))

    expect(editor()).toBeNull()
    expect(screen.queryAllByText('one.txt')).not.toHaveLength(0)
    expect(screen.queryAllByText('three.txt')).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    expect(inEditor().getByTitle('one.txt')).toBeInTheDocument()
    expect(inEditor().queryByTitle('three.txt')).toBeNull()
    expect(updateComment).not.toHaveBeenCalled()
  })

  it('keeps the edit open with its staged changes when the save fails', async () => {
    const updateComment = vi
      .fn<(...args: unknown[]) => Promise<unknown>>()
      .mockRejectedValueOnce(new Error('refused'))
      .mockResolvedValue({})
    await show(updateComment)
    remove('one.txt')
    const file = new File(['x'], 'three.txt', { type: 'text/plain' })
    attach(file)
    save()

    await waitFor(() => expect(updateComment).toHaveBeenCalledTimes(1))
    await waitFor(() => {
      expect(editor()).not.toBeNull()
      expect(inEditor().getByRole('button', { name: 'Save' })).toBeEnabled()
    })
    expect(inEditor().queryByTitle('one.txt')).toBeNull()
    expect(inEditor().getByTitle('three.txt')).toBeInTheDocument()

    save()
    await waitFor(() => expect(updateComment).toHaveBeenCalledTimes(2))
    expect(updateComment).toHaveBeenLastCalledWith(
      'k1',
      'o1',
      'c1',
      'body c1',
      [],
      [file],
      ['a1'],
      expect.any(Function)
    )
    await waitFor(() => expect(editor()).toBeNull())
  })
})

// A server error read as "No comments yet", as if the thread had been lost.
describe('EntityCommentList when the comments fail to load', () => {
  it('says so and offers to try again, rather than showing none', async () => {
    const listComments = vi
      .fn()
      .mockRejectedValueOnce(new Error('comments are down'))
      .mockResolvedValue({
        data: { comments: [by('c1', 'Ann')], count: 1 },
      })
    render(
      <EntityCommentList
        containerId='p1'
        objectId='o1'
        listComments={listComments}
        listPeople={vi.fn(async () => ({ data: { people: [] } }))}
        createComment={vi.fn()}
        updateComment={vi.fn()}
        deleteComment={vi.fn()}
      />
    )
    expect(await screen.findByText('comments are down')).toBeInTheDocument()
    expect(screen.queryByText('No comments yet')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('body c1')).toBeInTheDocument()
    expect(screen.queryByText('comments are down')).toBeNull()
  })
})
