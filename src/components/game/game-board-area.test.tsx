// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Fixture strings only. No lingui macro in this file: every app's
// lingui.config.js scans lib/web/src/**, so fixtures would be extracted.
// jsdom lays nothing out, so the sizes themselves are checked in a browser.

import { render, screen } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import { GameBoardArea } from './game-board-area'

describe('GameBoardArea', () => {
  it('scrolls to the panel instead of taking the board height for it', () => {
    const { container } = render(
      <GameBoardArea panel='panel'>board</GameBoardArea>
    )
    expect(container.textContent).toBe('boardpanel')
    expect(container.firstElementChild).toHaveClass('overflow-y-auto')
    expect(screen.getByText('board')).toHaveClass(
      'min-h-[min(100cqw+6.25rem,100cqh)]'
    )
  })

  it('keeps the panel to views without a side column', () => {
    render(<GameBoardArea panel='panel'>board</GameBoardArea>)
    expect(screen.getByText('panel')).toHaveClass('lg:hidden')
  })

  it('puts a question above the board, where it is seen without scrolling', () => {
    const { container } = render(
      <GameBoardArea panel='panel' banner='banner'>
        board
      </GameBoardArea>
    )
    // Twice, each for its own layout: the stylesheet shows one at a time.
    expect(container.textContent).toBe('bannerboardbannerpanel')
  })

  it('adds nothing beside the board without a panel', () => {
    render(<GameBoardArea>board</GameBoardArea>)
    expect(screen.getByText('board').nextSibling).toBeNull()
  })
})
