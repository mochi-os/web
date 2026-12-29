// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Fixture strings only. No lingui macro in this file: every app's
// lingui.config.js scans lib/web/src/**, so fixtures would be extracted.

import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { GameMoveList } from './game-move-list'

const moves = ['e4', 'e5', 'Nf3']

describe('GameMoveList', () => {
  it('numbers the moves in pairs', () => {
    render(<GameMoveList moves={moves} current={3} />)
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent)
    expect(rows).toEqual(['1.e4e5', '2.Nf3'])
  })

  it('marks the move that led to the position showing', () => {
    render(<GameMoveList moves={moves} current={2} onSelect={() => {}} />)
    expect(screen.getByRole('button', { name: 'e5' })).toHaveProperty(
      'ariaCurrent',
      'step'
    )
  })

  // The theme has no accent colour, so a mark drawn with it only turns bold.
  it('tints the marked move, on a live game as on an ended one', () => {
    const { rerender } = render(<GameMoveList moves={moves} current={2} />)
    expect(screen.getByText('e5')).toHaveClass('bg-primary/10', 'text-primary')
    expect(screen.getByText('e4')).not.toHaveClass('bg-primary/10')
    rerender(<GameMoveList moves={moves} current={2} onSelect={() => {}} />)
    expect(screen.getByText('e5')).toHaveClass('bg-primary/10', 'text-primary')
  })

  it('shows the position after a move when one is picked', () => {
    const onSelect = vi.fn()
    render(<GameMoveList moves={moves} current={3} onSelect={onSelect} />)
    fireEvent.click(screen.getByRole('button', { name: 'e4' }))
    expect(onSelect).toHaveBeenCalledWith(1)
  })

  it('only reads without a handler, and shows nothing without moves', () => {
    const { container, rerender } = render(
      <GameMoveList moves={moves} current={3} />
    )
    expect(screen.queryByRole('button')).toBeNull()
    rerender(<GameMoveList moves={[]} current={0} />)
    expect(container.textContent).toBe('')
  })
})
