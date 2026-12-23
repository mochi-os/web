// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect } from 'vitest'
import { formatTimeUsed, timeUsed } from './game-clock'

describe('timeUsed', () => {
  it('charges each gap to the player who moved', () => {
    const moves = [
      { member: 'w', created: 110 },
      { member: 'b', created: 140 },
      { member: 'w', created: 145 },
    ]
    expect(timeUsed(moves, 100)).toEqual({ w: 15, b: 30 })
  })

  it('charges the player to move for the time since the last move', () => {
    const moves = [{ member: 'w', created: 110 }]
    expect(timeUsed(moves, 100, { toMove: 'b', now: 150 })).toEqual({
      w: 10,
      b: 40,
    })
  })

  it('never counts a gap below zero', () => {
    const moves = [
      { member: 'w', created: 120 },
      { member: 'b', created: 115 },
      { member: 'w', created: 130 },
    ]
    expect(timeUsed(moves, 100)).toEqual({ w: 30, b: 0 })
  })

  it('starts the first player at nothing before any move', () => {
    expect(timeUsed([], 100, { toMove: 'w', now: 100 })).toEqual({ w: 0 })
  })
})

describe('formatTimeUsed', () => {
  it('writes minutes and seconds, and hours once there are some', () => {
    expect(formatTimeUsed(0)).toBe('0:00')
    expect(formatTimeUsed(42)).toBe('0:42')
    expect(formatTimeUsed(725)).toBe('12:05')
    expect(formatTimeUsed(3725)).toBe('1:02:05')
    expect(formatTimeUsed(-5)).toBe('0:00')
  })
})
