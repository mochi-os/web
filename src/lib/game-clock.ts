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
 * game. The wait after the last move leaves no line of its own: pass `toMove`
 * and `until` to charge it to the player to move, up to now on a live game or
 * up to `endedBetweenMoves` on one that stopped during that wait.
 */
export function timeUsed(
  moves: GameMoveStamp[],
  start: number,
  wait?: { toMove: string; until: number }
): Record<string, number> {
  const used: Record<string, number> = {}
  let previous = start
  for (const move of moves) {
    // A peer's clock can run behind ours; a gap below zero is not time spent.
    used[move.member] =
      (used[move.member] ?? 0) + Math.max(0, move.created - previous)
    previous = Math.max(previous, move.created)
  }
  if (wait) {
    used[wait.toMove] =
      (used[wait.toMove] ?? 0) + Math.max(0, wait.until - previous)
  }
  return used
}

/**
 * When a game stopped while a player was still to move: by resignation or an
 * agreed draw. Null for one a move ended, whose last gap that move already
 * accounts for. Both write the game's row, so its last change is the end. A
 * status of 'draw' covers stalemates and equal scores too, so only the
 * activity tells an agreed one.
 */
export function endedBetweenMoves(
  game: { status: string; updated: number },
  activity: { type: string; event?: string }[]
): number | null {
  const agreed = () =>
    activity.some((m) => m.type === 'system' && m.event === 'draw_accept')
  return game.status === 'resigned' || (game.status === 'draw' && agreed())
    ? game.updated
    : null
}

/** `0:42`, `12:05`, `1:02:05`. */
export function formatTimeUsed(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  const h = Math.floor(whole / 3600)
  const m = Math.floor((whole % 3600) / 60)
  const s = String(whole % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}
