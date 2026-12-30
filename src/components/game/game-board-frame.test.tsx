// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Fixture strings only. No lingui macro in this file: every app's
// lingui.config.js scans lib/web/src/**, so fixtures would be extracted.

import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import { GameBoardFrame } from './game-board-frame'

describe('GameBoardFrame', () => {
  it('keeps the reading order: opponent, board, viewer', () => {
    const { container } = render(
      <GameBoardFrame top='top' board='board' bottom='bottom' />
    )
    expect(container.textContent).toBe('topboardbottom')
  })
})
