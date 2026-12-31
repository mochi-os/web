// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect } from 'vitest'
import {
  gameResult,
  summariseGames,
  summariseResults,
  type GameStatsRecord,
} from './game-stats'

const me = 'me'
const ann = { id: 'ann', name: 'Ann' }
const bob = { id: 'bob', name: 'Bob' }

function game(
  id: string,
  status: string,
  winner: string | null,
  opponents = [ann],
  updated = 1
): GameStatsRecord {
  return { id, status, winner, opponents, updated }
}

describe('gameResult', () => {
  it('reads a win, a loss and a draw from the winner', () => {
    expect(gameResult(game('1', 'checkmate', me), me)).toBe('won')
    expect(gameResult(game('2', 'resigned', 'ann'), me)).toBe('lost')
    expect(gameResult(game('3', 'draw', null), me)).toBe('drawn')
    expect(gameResult(game('4', 'stalemate', ''), me)).toBe('drawn')
  })
})

describe('summariseGames', () => {
  it('counts ended games only', () => {
    const stats = summariseGames(
      [
        game('1', 'active', null),
        game('2', 'checkmate', me),
        game('3', 'resigned', 'ann'),
        game('4', 'draw', null),
      ],
      me
    )
    expect(stats.totals).toEqual({ played: 3, won: 1, lost: 1, drawn: 1 })
  })

  it('takes a custom live test, so go can skip games in scoring', () => {
    const records = [game('1', 'scoring', null), game('2', 'finished', me)]
    const stats = summariseGames(records, me, (r) =>
      ['active', 'scoring'].includes(r.status)
    )
    expect(stats.totals).toEqual({ played: 1, won: 1, lost: 0, drawn: 0 })
  })

  it('keeps one row per opponent, busiest first', () => {
    const stats = summariseGames(
      [
        game('1', 'finished', me, [bob], 5),
        game('2', 'finished', 'ann', [ann], 2),
        game('3', 'finished', me, [ann], 3),
      ],
      me
    )
    expect(stats.opponents.map((o) => [o.id, o.played, o.won, o.lost])).toEqual(
      [
        ['ann', 2, 1, 1],
        ['bob', 1, 1, 0],
      ]
    )
  })

  it('names an opponent from the newest game', () => {
    const stats = summariseGames(
      [
        game('1', 'finished', me, [{ id: 'ann', name: 'Ann' }], 9),
        game('2', 'finished', me, [{ id: 'ann', name: 'Annie' }], 1),
      ],
      me
    )
    expect(stats.opponents[0]).toMatchObject({ name: 'Ann', last: 9 })
  })

  it('counts a game once per opponent with several players', () => {
    const stats = summariseGames([game('1', 'finished', 'bob', [ann, bob])], me)
    expect(stats.totals.played).toBe(1)
    expect(stats.opponents).toHaveLength(2)
    expect(stats.opponents.every((o) => o.lost === 1)).toBe(true)
  })

  it('never lists the viewer as their own opponent', () => {
    const stats = summariseGames(
      [game('1', 'finished', me, [{ id: me, name: 'Me' }, ann])],
      me
    )
    expect(stats.opponents.map((o) => o.id)).toEqual(['ann'])
  })

  it('lists the ended games newest first, with everyone they were against', () => {
    const stats = summariseGames(
      [
        game('1', 'finished', 'ann', [ann], 2),
        game('2', 'active', null, [ann], 9),
        game('3', 'finished', me, [ann, bob], 5),
      ],
      me
    )
    expect(stats.games).toEqual([
      {
        id: '3',
        result: 'won',
        ended: 5,
        opponents: ['ann', 'bob'],
        deleted: false,
      },
      { id: '1', result: 'lost', ended: 2, opponents: ['ann'], deleted: false },
    ])
  })
})

describe('summariseResults', () => {
  const row = {
    id: '1',
    players: [{ id: me, name: 'Me' }, ann],
    status: 'resigned',
    winner: me,
    ended: 3,
    deleted: false,
  }

  it('counts a deleted game, and marks it', () => {
    const stats = summariseResults(
      [row, { ...row, id: '2', winner: 'ann', ended: 5, deleted: true }],
      me
    )
    expect(stats.totals).toEqual({ played: 2, won: 1, lost: 1, drawn: 0 })
    expect(stats.games.map((g) => [g.id, g.ended, g.deleted])).toEqual([
      ['2', 5, true],
      ['1', 3, false],
    ])
  })

  it('reads an empty winner as a draw', () => {
    const stats = summariseResults([{ ...row, winner: '' }], me)
    expect(stats.totals.drawn).toBe(1)
  })

  it('leaves the viewer out of the opponents', () => {
    const stats = summariseResults(
      [{ ...row, players: [ann, bob, row.players[0]] }],
      me
    )
    expect(stats.games[0].opponents).toEqual(['ann', 'bob'])
  })
})
