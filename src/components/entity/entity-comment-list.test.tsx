// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// A person's avatar route names one of their comments, so a thread that built
// each comment's own address fetched the same picture once per comment: an
// item with 80 comments by one person sent 81 avatar and 81 style requests.

import { afterEach, describe, it, expect, vi } from 'vitest'
import { act, render, screen, fireEvent, waitFor } from './entity-test-utils'
import { EntityCommentList } from './entity-comment-list'
import { useAuthStore } from '../../stores/auth-store'
import type { EntityComment } from '../../types/entity-object'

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
