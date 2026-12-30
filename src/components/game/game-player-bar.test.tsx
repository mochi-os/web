// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Fixture strings only. No lingui macro in this file: every app's
// lingui.config.js scans lib/web/src/**, so fixtures would be extracted.

import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { GamePlayerBar } from './game-player-bar'

// The avatar fetches the player's style; not what this file is about.
vi.mock('../entity-avatar', () => ({ EntityAvatar: () => null }))

describe('GamePlayerBar', () => {
  it('reads the name, the colour, the lead and the time', () => {
    render(
      <GamePlayerBar
        name='Ann'
        color='black'
        colorLabel='Black'
        score='+3'
        clock={{ value: '1:05', label: 'Time used', running: false }}
      />
    )
    expect(screen.getByText('Ann')).toBeTruthy()
    expect(screen.getByText('Black')).toBeTruthy()
    expect(screen.getByText('+3')).toBeTruthy()
    expect(screen.getByText('1:05').textContent).toBe('Time used 1:05')
  })

  it('marks the running clock', () => {
    render(
      <GamePlayerBar
        name='Ann'
        color='white'
        colorLabel='White'
        clock={{ value: '0:10', label: 'Time used', running: true }}
      />
    )
    expect(screen.getByText('0:10').className).toContain('bg-primary')
  })

  it('leaves out the lead and the clock when there are none', () => {
    const { container } = render(
      <GamePlayerBar name='Ann' color='white' colorLabel='White' />
    )
    expect(container.textContent).toBe('AnnWhite')
  })
})
