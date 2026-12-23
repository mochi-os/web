// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Time used by each player of a chess or go game, worked out from when each
// move was made. The games keep no clock: every move leaves a 'move' line in
// the game's activity with the mover and the time, and the gap since the move
// before it is the time the mover spent. Nothing here limits anyone's time.

/** One move from the game's activity. `created` is in seconds. */
export interface GameMoveStamp {
  member: string
  created: number
}

/**
 * Seconds used per player. The first move is timed from the start of the
 * game. While the game is live, pass `toMove` and `now` and the player to move
 * is also charged for the time since the last move.
 */
export function timeUsed(
  moves: GameMoveStamp[],
  start: number,
  live?: { toMove: string; now: number }
): Record<string, number> {
  const used: Record<string, number> = {}
  let previous = start
  for (const move of moves) {
    // A peer's clock can run behind ours; a gap below zero is not time spent.
    used[move.member] =
      (used[move.member] ?? 0) + Math.max(0, move.created - previous)
    previous = Math.max(previous, move.created)
  }
  if (live) {
    used[live.toMove] =
      (used[live.toMove] ?? 0) + Math.max(0, live.now - previous)
  }
  return used
}

/** `0:42`, `12:05`, `1:02:05`. */
export function formatTimeUsed(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  const h = Math.floor(whole / 3600)
  const m = Math.floor((whole % 3600) / 60)
  const s = String(whole % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}
