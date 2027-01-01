// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Fixture strings only. No lingui macro in this file: every app's
// lingui.config.js scans lib/web/src/**, so fixtures would be extracted.

import type { ReactNode } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { GameStatsPage } from './game-stats-page'

vi.mock('../layout/page-header', () => ({
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}))

vi.mock('@tanstack/react-router', () => ({
  useRouter: () => ({ navigate: vi.fn() }),
  Link: ({
    to,
    search,
    children,
  }: {
    to: string
    search?: Record<string, string>
    children: ReactNode
  }) => (
    <a href={search ? `${to}?${new URLSearchParams(search)}` : to}>
      {children}
    </a>
  ),
}))

const labels = {
  played: 'Played',
  won: 'Won',
  lost: 'Lost',
  drawn: 'Drawn',
  opponent: 'Opponent',
  date: 'Date',
  result: 'Result',
  back: 'Stats',
  empty: 'Nothing yet',
}

const stats = {
  totals: { played: 3, won: 2, lost: 1, drawn: 0 },
  opponents: [
    { id: 'ann', name: 'Ann', played: 2, won: 1, lost: 1, drawn: 0, last: 2 },
    { id: 'bob', name: 'Bob', played: 1, won: 1, lost: 0, drawn: 0, last: 1 },
  ],
  games: [
    {
      id: 'g3',
      result: 'won' as const,
      ended: 300,
      opponents: ['ann'],
      deleted: false,
    },
    {
      id: 'g2',
      result: 'won' as const,
      ended: 200,
      opponents: ['bob'],
      deleted: false,
    },
    {
      id: 'g1',
      result: 'lost' as const,
      ended: 100,
      opponents: ['ann'],
      deleted: false,
    },
  ],
}

describe('GameStatsPage', () => {
  it('shows the totals and one row per opponent', () => {
    render(<GameStatsPage title='Stats' stats={stats} labels={labels} />)

    const totals = screen.getByText('Played', { selector: 'dt' }).closest('dl')!
    expect(
      within(totals)
        .getAllByRole('definition')
        .map((d) => d.textContent)
    ).toEqual(['3', '2', '1', '0'])

    const rows = screen.getAllByRole('row').slice(1)
    expect(rows.map((row) => row.textContent)).toEqual(['Ann2110', 'Bob1100'])
  })

  it('shows the empty state while no game has ended', () => {
    render(
      <GameStatsPage
        title='Stats'
        stats={{
          totals: { played: 0, won: 0, lost: 0, drawn: 0 },
          opponents: [],
          games: [],
        }}
        labels={labels}
        icon='/icon.svg'
      />
    )

    expect(screen.getByText('Nothing yet')).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('shows neither while loading', () => {
    render(
      <GameStatsPage title='Stats' stats={stats} labels={labels} isLoading />
    )

    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByText('Nothing yet')).toBeNull()
  })

  it('links each opponent to the games against them', () => {
    render(<GameStatsPage title='Stats' stats={stats} labels={labels} />)
    expect(screen.getByRole('link', { name: 'Ann' })).toHaveAttribute(
      'href',
      '/stats?opponent=ann'
    )
  })

  it('lists only the games against the opponent in the address', () => {
    render(
      <GameStatsPage
        title='Stats'
        stats={stats}
        labels={labels}
        opponentId='ann'
      />
    )
    expect(screen.getByRole('heading')).toHaveTextContent('Ann')
    expect(
      screen.getAllByRole('link').map((link) => link.getAttribute('href'))
    ).toEqual(['/g3', '/g1'])
    const rows = screen.getAllByRole('row').slice(1)
    expect(rows[0]).toHaveTextContent('Won')
    expect(rows[1]).toHaveTextContent('Lost')
  })

  it('lists a deleted game without a link', () => {
    render(
      <GameStatsPage
        title='Stats'
        stats={{
          ...stats,
          games: stats.games.map((game) => ({
            ...game,
            deleted: game.id === 'g1',
          })),
        }}
        labels={labels}
        opponentId='ann'
      />
    )
    expect(
      screen.getAllByRole('link').map((link) => link.getAttribute('href'))
    ).toEqual(['/g3'])
    expect(screen.getAllByRole('row').slice(1)[1]).toHaveTextContent('Lost')
  })

  it('shows the whole record for an opponent it does not know', () => {
    render(
      <GameStatsPage
        title='Stats'
        stats={stats}
        labels={labels}
        opponentId='nobody'
      />
    )
    expect(screen.getByRole('heading')).toHaveTextContent('Stats')
  })
})
