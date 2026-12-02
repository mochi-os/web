// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

/** One occurrence as every calendar view draws it. */
export interface CalendarEvent {
  /** Identifies the occurrence to the caller; unique within a range. */
  key: string
  title: string
  location?: string
  /** Shown, shortened, in the hover text. */
  description?: string
  /** The event's own colour when it has one, else its calendar's, as #rrggbb. */
  colour: string
  /** Unix seconds. */
  start: number
  /** Unix seconds; an all-day occurrence finishes at the end of its last day. */
  finish: number
  allday: boolean
  /**
   * The first day an all-day occurrence covers, as YYYY-MM-DD from the
   * calendar itself rather than from any zone; present on all-day occurrences.
   */
  date?: string
  /** A read-only calendar's occurrence cannot be dragged or resized. */
  readonly?: boolean
  recurring?: boolean
  /** True when the occurrence overrides its series. */
  exception?: boolean
  /** The occurrence carries a reminder of its own. */
  alarm?: boolean
  /** Not confirmed: cancelled, or only tentative. */
  status?: 'cancelled' | 'tentative'
  /**
   * The zone each end was written in, present when the calendar shows events
   * in their own zones: a view then places that end at its wall-clock time
   * there, so a flight reads 10:00 London to 13:00 New York. An end with no
   * zone of its own, or an occurrence without this, is placed in the user's.
   */
  zone?: { start?: string; finish?: string }
}

/** Where a drag left an occurrence in the day and week views. */
export interface EventMove {
  key: string
  /** The new span in unix seconds; for an all-day landing, the day's bounds. */
  start: number
  finish: number
  /** It landed in the all-day band, and becomes an all-day occurrence. */
  allday?: boolean
  /**
   * For a block moved within the grid, the clock reading it was dropped at,
   * the day and minutes `start` is read from in `zone`, the occurrence's own
   * start zone where the grid places it there (CalendarEvent.zone), or the
   * user's where it has none. A reading the clocks skip, such as 02:30 on
   * New York's 10 March 2024, names the instant 03:30 does, so the start
   * alone cannot say which of the two it was dropped on. A resize, a move
   * into the band or onto a calendar carries none.
   */
  reading?: { day: string; minutes: number; zone?: string }
  /** Alt was held: a copy lands there and the original stays where it was. */
  copy?: boolean
  /**
   * It was dropped on a calendar outside the grid, whose name this is; the
   * span is then the one it already had.
   */
  calendar?: string
}

/** Where a drag left an occurrence in the month and multiweek views. */
export interface DayMove {
  key: string
  /** The day it landed on; it keeps its time of day. */
  day: string
  copy?: boolean
  calendar?: string
}
