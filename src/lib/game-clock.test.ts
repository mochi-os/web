// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect } from 'vitest'
import { endedBetweenMoves, formatTimeUsed, timeUsed } from './game-clock'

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
    expect(timeUsed(moves, 100, { toMove: 'b', until: 150 })).toEqual({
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
    expect(timeUsed([], 100, { toMove: 'w', until: 100 })).toEqual({ w: 0 })
  })
})

describe('endedBetweenMoves', () => {
  const system = (event: string) => ({ type: 'system', event })

  it('gives the last change of a game that was resigned', () => {
    expect(endedBetweenMoves({ status: 'resigned', updated: 900 }, [])).toBe(
      900
    )
  })

  it('gives the last change of a draw the players agreed', () => {
    expect(
      endedBetweenMoves({ status: 'draw', updated: 900 }, [
        system('draw_offer'),
        { type: 'move' },
        system('draw_accept'),
      ])
    ).toBe(900)
  })

  it('gives nothing for a game a move or a count ended', () => {
    const offered = [system('draw_offer'), system('draw_decline')]
    for (const status of ['checkmate', 'stalemate', 'draw', 'finished']) {
      expect(endedBetweenMoves({ status, updated: 900 }, offered)).toBeNull()
    }
  })

  it('makes the clocks add up to the length of a resigned game', () => {
    const moves = [
      { member: 'w', created: 110 },
      { member: 'b', created: 140 },
    ]
    const until = endedBetweenMoves({ status: 'resigned', updated: 400 }, [])!
    const used = timeUsed(moves, 100, { toMove: 'w', until })
    expect(used).toEqual({ w: 270, b: 30 })
    expect(used.w + used.b).toBe(400 - 100)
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
