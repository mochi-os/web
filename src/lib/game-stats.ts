// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Win, loss and draw totals for chess, go and words, worked out from the
// finished games each server answers at -/results. Those include the games the
// viewer has since deleted, which the games list no longer holds.

export type GameResult = 'won' | 'lost' | 'drawn'

export interface GameStatsPlayer {
  id: string
  name: string
}

/** One finished game, as -/results answers it in every game. */
export interface GameResultRow {
  id: string
  /** Everyone in the game, the viewer included. */
  players: GameStatsPlayer[]
  status: string
  /** The winning identity. Empty on a draw. */
  winner: string
  /** In seconds. */
  ended: number
  /** The viewer deleted the game, so it has no page to open. */
  deleted: boolean
}

/** One game, reduced to what a result needs. */
export interface GameStatsRecord {
  id: string
  status: string
  /** The winning identity. Empty on a draw, and on every live game. */
  winner?: string | null
  /** Everyone in the game except the viewer. words can have three. */
  opponents: GameStatsPlayer[]
  updated: number
  /** The game is gone and only its result is left. */
  deleted?: boolean
}

export interface GameStatsTotals {
  played: number
  won: number
  lost: number
  drawn: number
}

export interface GameStatsOpponent extends GameStatsTotals {
  id: string
  /** From the newest game against them, so a renamed friend reads current. */
  name: string
  /** When the newest ended game against them last changed. */
  last: number
}

/** One ended game, for the list of games against an opponent. */
export interface GameStatsGame {
  id: string
  result: GameResult
  /** When it last changed, which is when it ended. In seconds. */
  ended: number
  /** The other players' identities. */
  opponents: string[]
  /** Only its result is left, so it has no page to open. */
  deleted: boolean
}

export interface GameStats {
  totals: GameStatsTotals
  /** Most games first, then the most recent. */
  opponents: GameStatsOpponent[]
  /** The ended games, newest first. */
  games: GameStatsGame[]
}

/**
 * The viewer's result in an ended game. All three servers write the winner as
 * an identity and leave it empty on a draw, so no winner means drawn.
 */
export function gameResult(record: GameStatsRecord, me: string): GameResult {
  if (!record.winner) return 'drawn'
  return record.winner === me ? 'won' : 'lost'
}

function emptyTotals(): GameStatsTotals {
  return { played: 0, won: 0, lost: 0, drawn: 0 }
}

function add(totals: GameStatsTotals, result: GameResult) {
  totals.played += 1
  totals[result] += 1
}

/**
 * Totals over the ended games, and one row per opponent. A live game counts
 * for nothing. `isLive` defaults to status 'active', the same default the
 * sidebar uses; go passes its own so a game in scoring is not counted.
 */
export function summariseGames(
  records: GameStatsRecord[],
  me: string,
  isLive: (record: GameStatsRecord) => boolean = (r) => r.status === 'active'
): GameStats {
  const totals = emptyTotals()
  const byOpponent = new Map<string, GameStatsOpponent>()
  const games: GameStatsGame[] = []

  for (const record of records) {
    if (isLive(record)) continue
    const result = gameResult(record, me)
    add(totals, result)
    games.push({
      id: record.id,
      result,
      ended: record.updated,
      opponents: record.opponents.map((opponent) => opponent.id),
      deleted: record.deleted ?? false,
    })

    for (const opponent of record.opponents) {
      if (!opponent.id || opponent.id === me) continue
      let row = byOpponent.get(opponent.id)
      if (!row) {
        row = {
          ...emptyTotals(),
          id: opponent.id,
          name: opponent.name,
          last: 0,
        }
        byOpponent.set(opponent.id, row)
      }
      add(row, result)
      if (record.updated >= row.last) {
        row.last = record.updated
        row.name = opponent.name || row.name
      }
    }
  }

  const opponents = [...byOpponent.values()].sort(
    (a, b) => b.played - a.played || b.last - a.last
  )
  games.sort((a, b) => b.ended - a.ended)
  return { totals, opponents, games }
}

/**
 * The same for the rows of -/results, every one of which is over. A game of
 * three or four counts once against each other player.
 */
export function summariseResults(rows: GameResultRow[], me: string): GameStats {
  return summariseGames(
    rows.map((row) => ({
      id: row.id,
      status: row.status,
      winner: row.winner,
      updated: row.ended,
      opponents: row.players.filter((player) => player.id !== me),
      deleted: row.deleted,
    })),
    me,
    () => false
  )
}
