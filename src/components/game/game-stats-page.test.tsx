// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Fixture strings only. No lingui macro in this file: every app's
// lingui.config.js scans lib/web/src/**, so fixtures would be extracted.

import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { GameStatsPage } from './game-stats-page'

vi.mock('../layout/page-header', () => ({
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}))

const labels = {
  played: 'Played',
  won: 'Won',
  lost: 'Lost',
  drawn: 'Drawn',
  opponent: 'Opponent',
  empty: 'Nothing yet',
}

const stats = {
  totals: { played: 3, won: 2, lost: 1, drawn: 0 },
  opponents: [
    { id: 'ann', name: 'Ann', played: 2, won: 1, lost: 1, drawn: 0, last: 2 },
    { id: 'bob', name: 'Bob', played: 1, won: 1, lost: 0, drawn: 0, last: 1 },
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
})
