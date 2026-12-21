// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { useState } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { i18n } from '@lingui/core'
import { render, screen, fireEvent, waitFor } from './entity-test-utils'
import { EntityCommentThread } from './entity-comment-thread'
import type { EntityComment } from '../../types/entity-object'

function comment(id: string, children: EntityComment[] = []): EntityComment {
  return {
    id,
    parent: '',
    author: 'u1',
    name: 'Ada',
    content: `body ${id}`,
    created: 1,
    edited: 0,
    children,
    attachments: [],
  }
}

function show(root: EntityComment) {
  render(
    <EntityCommentThread
      comment={root}
      containerId='c1'
      currentUserId='u1'
      readOnly={false}
      replyingTo={null}
      replyDraft=''
      onStartReply={vi.fn()}
      onCancelReply={vi.fn()}
      onReplyDraftChange={vi.fn()}
      onSubmitReply={vi.fn()}
      onEdit={vi.fn()}
      onDelete={vi.fn()}
    />
  )
}

describe('EntityCommentThread', () => {
  it('counts the hidden replies with a plural form', () => {
    // The plural macro hands the count to the catalogue; a template literal
    // renders the same English without ever reaching i18n, so the marker
    // below can only come from plural().
    const original = i18n._.bind(i18n)
    const spy = vi.spyOn(i18n, '_').mockImplementation((...args: unknown[]) => {
      const descriptor = (
        typeof args[0] === 'object' ? args[0] : { id: args[0], values: args[1] }
      ) as {
        message?: string
        values?: Record<string, unknown>
      }
      if (descriptor.message?.includes('plural'))
        return `PLURAL(${String(Object.values(descriptor.values ?? {})[0])})`
      return original(...(args as [string]))
    })
    show(comment('root', [comment('a'), comment('b', [comment('c')])]))
    fireEvent.click(screen.getAllByRole('button', { name: 'Collapse' })[0])
    expect(screen.getByText('PLURAL(3)')).toBeInTheDocument()
    spy.mockRestore()
  })

  // The author line, the collapsed line and the reply box printed the
  // author's 50-character entity id when the server sent no name.
  it('never shows the author by entity id when the server sent no name', () => {
    const author = 'p'.repeat(50)
    render(
      <EntityCommentThread
        comment={{ ...comment('root'), author, name: '' }}
        containerId='c1'
        currentUserId='u1'
        readOnly={false}
        replyingTo='root'
        replyDraft=''
        onStartReply={vi.fn()}
        onCancelReply={vi.fn()}
        onReplyDraftChange={vi.fn()}
        onSubmitReply={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />
    )
    expect(screen.queryByText(author)).toBeNull()
    expect(screen.getByText('Unknown')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Reply')).toBeInTheDocument()
    expect(document.body.innerHTML).not.toContain(author)
  })

  it('caps the edited body where the server does', () => {
    show(comment('root'))
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    expect(screen.getByRole('textbox')).toHaveAttribute('maxlength', '50000')
  })

  it('puts the phone menu on the name row instead of a row of its own', () => {
    // Asserted on classes: jsdom applies no media queries, so both layouts
    // render here and only the classes say which one a phone gets.
    show(comment('root'))
    const menu = screen.getByRole('button', { name: 'Comment actions' })
    const nameRow = screen.getByText('Ada').parentElement as HTMLElement
    expect(nameRow.contains(menu)).toBe(true)
    expect(menu.parentElement?.className).toContain('md:hidden')

    const actionsRow = screen.getByRole('button', { name: 'Reply' })
      .parentElement?.parentElement as HTMLElement
    expect(actionsRow.className).toMatch(/(^|\s)hidden(\s|$)/)
    expect(actionsRow.className).toContain('md:flex')
  })
})

// Mentions travel as ids beside the text: a reply and an edit each hand on
// the people picked from the list whose token the text still holds.
describe('EntityCommentThread mentions', () => {
  const people = [
    { id: 'p1', name: 'Bea' },
    { id: 'p2', name: 'Cal' },
  ]

  it('hands a reply its mentions beside the text', async () => {
    const onSubmitReply = vi.fn(async () => {})
    function Thread() {
      const [draft, setDraft] = useState('')
      return (
        <EntityCommentThread
          comment={comment('root')}
          containerId='c1'
          currentUserId='u1'
          readOnly={false}
          replyingTo='root'
          replyDraft={draft}
          onStartReply={vi.fn()}
          onCancelReply={vi.fn()}
          onReplyDraftChange={setDraft}
          onSubmitReply={onSubmitReply}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          people={people}
        />
      )
    }
    render(<Thread />)
    const box = screen.getByPlaceholderText(
      'Reply to Ada'
    ) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: 'ok @Be' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    fireEvent.click(screen.getByRole('button', { name: 'Submit reply' }))
    await waitFor(() =>
      expect(onSubmitReply).toHaveBeenCalledWith('root', undefined, ['p1'])
    )
  })

  it('hands an edit its mentions beside the text', async () => {
    const onEdit = vi.fn()
    render(
      <EntityCommentThread
        comment={comment('root')}
        containerId='c1'
        currentUserId='u1'
        readOnly={false}
        replyingTo={null}
        replyDraft=''
        onStartReply={vi.fn()}
        onCancelReply={vi.fn()}
        onReplyDraftChange={vi.fn()}
        onSubmitReply={vi.fn()}
        onEdit={onEdit}
        onDelete={vi.fn()}
        people={people}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const box = screen.getByRole('textbox') as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: 'body root, @Ca' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onEdit).toHaveBeenCalledWith(
      'root',
      'body root, @[Cal]',
      ['p2'],
      [],
      []
    )
    // The save settles before the edit closes.
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
  })

  it('names a comment edit attach button as a comment composer does', () => {
    show(comment('root'))
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    expect(
      screen.getByRole('button', { name: 'Attach comment files' })
    ).toBeTruthy()
  })

  it('names a reply edit attach button as a reply composer does', () => {
    show({ ...comment('reply'), parent: 'root' })
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    expect(
      screen.getByRole('button', { name: 'Attach reply files' })
    ).toBeTruthy()
  })
})

// A person's avatar route names one of their comments, so a thread that built
// each comment's own address fetched the same picture once per comment.
describe('EntityCommentThread avatars', () => {
  function by(
    id: string,
    author: string,
    children: EntityComment[] = []
  ): EntityComment {
    return { ...comment(id, children), author, name: author }
  }

  const sources = (name: string) =>
    screen
      .getAllByAltText(`Avatar for ${name}`)
      .map((img) => img.getAttribute('src'))

  it('draws every reply by one person from the address the list gives them', () => {
    const root = by('c1', 'Ann', [
      by('c2', 'Bob', [by('c3', 'Ann'), by('c4', 'Bob')]),
      by('c5', 'Ann'),
    ])
    render(
      <EntityCommentThread
        comment={root}
        containerId='p1'
        readOnly={false}
        replyingTo={null}
        replyDraft=''
        onStartReply={vi.fn()}
        onCancelReply={vi.fn()}
        onReplyDraftChange={vi.fn()}
        onSubmitReply={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        avatars={
          new Map([
            ['Ann', '/p1/-/comment/c1/asset'],
            ['Bob', '/p1/-/comment/c2/asset'],
          ])
        }
      />
    )
    expect(new Set(sources('Ann'))).toEqual(
      new Set(['/p1/-/comment/c1/asset/avatar'])
    )
    expect(new Set(sources('Bob'))).toEqual(
      new Set(['/p1/-/comment/c2/asset/avatar'])
    )
    expect(sources('Ann').length + sources('Bob').length).toBe(5)
  })

  it('keeps its own address for a person missing from the list', () => {
    show(comment('c9'))
    expect(screen.getByAltText('Avatar for Ada')).toHaveAttribute(
      'src',
      '/c1/-/comment/c9/asset/avatar'
    )
  })
})
