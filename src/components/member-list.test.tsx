// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect } from 'vitest'
import { render, screen } from './entity/entity-test-utils'
import { MemberList } from './member-list'

const members = [
  { id: 'c', name: 'Carol' },
  { id: 'b', name: 'Bob' },
  { id: 'a', name: 'Alice' },
]

const names = () =>
  screen
    .getAllByRole('listitem')
    .map((row) => row.querySelector('.truncate')?.textContent)

describe('MemberList', () => {
  it('sorts by name', () => {
    render(<MemberList members={members} />)
    expect(names()).toEqual(['Alice', 'Bob', 'Carol'])
  })

  it('pins the current user first when there is no owner', () => {
    render(<MemberList members={members} currentUserId='c' />)
    expect(names()).toEqual(['Carol', 'Alice', 'Bob'])
  })

  it('pins the owner first, then the current user', () => {
    render(<MemberList members={members} ownerId='b' currentUserId='c' />)
    expect(names()).toEqual(['Bob', 'Carol', 'Alice'])
  })

  it("never shows, sorts by or names a button after a member's entity id", () => {
    const id = '1TestEntityAbcdefghijkmnopqrstuvwxyz23456789ABCDEF'
    const { container } = render(
      <MemberList
        members={[{ id, name: '' }, ...members]}
        onRemove={() => {}}
        onBlock={() => {}}
      />
    )
    expect(container.textContent).not.toContain(id)
    expect(names()).toEqual(['Alice', 'Bob', 'Carol', 'Unknown'])
    expect(
      screen.getByRole('button', { name: 'Remove member' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Block member' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Remove Alice' })
    ).toBeInTheDocument()
  })

  it("shows what the app says of a member beside their name", () => {
    render(
      <MemberList
        members={[{ id: 'a', name: 'Alice', detail: 'Moderator' }, ...members.slice(0, 2)]}
      />
    )
    const rows = screen.getAllByRole('listitem').map((row) => row.textContent)
    expect(rows).toEqual(['AliceModerator', 'Bob', 'Carol'].map((text) => expect.stringContaining(text)))
    expect(screen.getAllByText('Moderator')).toHaveLength(1)
  })
})
