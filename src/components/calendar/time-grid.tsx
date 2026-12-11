// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLingui } from '@lingui/react/macro'
import { Bell, Copy, History, Repeat, Repeat2 } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useFormat } from '../../hooks/use-format'
import {
  addDays,
  barRows,
  coveredDays,
  finished,
  dayOfWeek,
  daysBetween,
  overlapColumns,
  shiftedEvent,
  snap,
  type Bar,
  type BarPlacement,
} from './layout'
import {
  arm,
  Hold,
  hover,
  PAGE_EDGE,
  scroll,
  runEnds,
  swallow,
  target,
  type Choosing,
  type Point,
} from './gesture'
import { EventDot } from './event-dot'
import { EventTitle } from './event-title'
import { useEventTooltip } from './tooltip'
import type { CalendarEvent, EventMove } from './types'

const HOUR = 80
// The shortest block still shows one line of text: its dot, its start and
// its title. One this tall puts its dot, time and marks on a line of their
// own and its title beneath, and a taller one adds the place.
const LINE = 24
const PAIR = 36
const THREE_LINES = 56
const SNAP = 15
const MINIMUM = 15

export interface TimeGridProps {
  /** The days shown, as YYYY-MM-DD in the user's own zone. */
  days: string[]
  events: CalendarEvent[]
  /** Minutes a new event lasts when the grid is clicked rather than dragged. */
  duration: number
  /** Working hours as whole hours; the rest of the day is shaded. */
  hours: { start: number; finish: number }
  /** Work days, 0 = Sunday through 6 = Saturday. */
  workdays: number[]
  /** Today in the user's own zone. */
  today: string
  /**
   * A label for the gutter, the zone its hours read in, shown when the
   * occurrences may sit at times in other zones.
   */
  zone?: string
  /** The occurrence whose summary or editor is open, drawn tinted. */
  selected?: string
  /** Opens the occurrence's summary popover. */
  onSelect: (key: string, anchor: HTMLElement) => void
  /** A drag across empty grid, in unix seconds. */
  onCreate: (start: number, finish: number) => void
  /**
   * A click or a drag across the all-day band, with the first and last day
   * it covers; the two are the same for a click. Without it the band creates
   * nothing.
   */
  onCreateRange?: (first: string, last: string) => void
  /** A block dragged to a new time or calendar, or its end dragged. */
  onMove: (move: EventMove) => void
  /** A day header clicked. */
  onDay: (day: string) => void
  /**
   * The range before or after this one wanted: a block held at the grid's
   * side turns the page, 1 for the next range and -1 for the previous.
   */
  onStep?: (direction: number) => void
}

/** A wall-clock reading: a day and the minutes into it. */
interface Moment {
  day: string
  minutes: number
}

/**
 * Where a block a drag can take sits, and what it is of its occurrence: an
 * occurrence crossing midnight draws one block on each day it covers, and
 * a later day's runs from 00:00.
 */
interface Place {
  day: string
  /** The block's top and height, in minutes by the clock. */
  start: number
  height: number
  band: boolean
  /** Where the occurrence itself begins, in its start's zone. */
  origin: Moment
  /** The block holds the occurrence's end, and alone resizes it. */
  last: boolean
}

type Drag =
  | {
      mode: 'create'
      day: string
      anchor: number
      start: number
      finish: number
    }
  | {
      mode: 'move'
      event: CalendarEvent
      /** The day and clock the block sits at now; in the band, only the day. */
      day: string
      start: number
      band: boolean
      /** The block's height in minutes by the clock, for keeping it on the day. */
      length: number
      /** How long the occurrence really lasts, in seconds, which a move keeps. */
      duration: number
      /** The occurrence's own zones, which its new instants are read in. */
      zone?: { start?: string; finish?: string }
      grab: number
      /** Where it began, so a drop that never moved writes nothing. */
      from: { day: string; start: number; band: boolean }
      /**
       * Where the occurrence begins, which the block taken may not: a move
       * shifts it by as much as the block has moved.
       */
      origin: Moment
      /** The block taken holds the occurrence's end. */
      last: boolean
      moved: boolean
      /** Alt held: a copy lands here and the original stays. */
      copy: boolean
      /** A calendar outside the grid under the pointer, which takes the block. */
      calendar?: string
      /** Driven by the arrow keys rather than the pointer. */
      keyboard: boolean
    }
  | {
      mode: 'resize'
      event: CalendarEvent
      day: string
      start: number
      finish: number
      zone?: { start?: string; finish?: string }
      from: number
      moved: boolean
      keyboard: boolean
    }

type Move = Extract<Drag, { mode: 'move' }>
type Resize = Extract<Drag, { mode: 'resize' }>

/**
 * The day a moved occurrence begins on in the band: its own first day,
 * shifted by as many days as the pointer has gone from the day it took hold
 * of, so a bar held by a later day, or one that began before the days shown,
 * does not jump to start under the pointer. A block lifted from the grid
 * moves its occurrence's first day by the days its own day moved, so a
 * later day's block of one crossing midnight does too.
 */
function opening(
  current: Move,
  zonedDay: (date: Date, zone?: string) => string
): string {
  const first = current.from.band
    ? coveredDays(current.event, zonedDay).start
    : current.origin.day
  return addDays(first, daysBetween(current.from.day, current.day))
}

type Instant = (day: string, minutes: number, zone?: string) => number

/**
 * The clock reading a moved occurrence begins at, in its start's zone: its
 * own start, shifted by as many days and minutes as the block taken has
 * moved, whichever of its days that block was. A bar lifted from the band
 * begins where it is dropped.
 */
function movedReading(current: Move): Moment {
  if (current.from.band) return { day: current.day, minutes: current.start }
  const minutes = current.origin.minutes + current.start - current.from.start
  // Whole days carried out of the minutes, which are then within the day.
  const carry = Math.floor(minutes / 1440)
  return {
    day: addDays(
      current.origin.day,
      daysBetween(current.from.day, current.day) + carry
    ),
    minutes: minutes - carry * 1440,
  }
}

/** Where a moved occurrence begins: the instant its reading names. */
function movedStart(current: Move, timestampAt: Instant): number {
  const reading = movedReading(current)
  return timestampAt(reading.day, reading.minutes, current.zone?.start)
}

/**
 * Where a resized occurrence ends: where the last day's block was dragged
 * to, and never sooner after the occurrence's own start than a block lasts.
 */
function resizedFinish(current: Resize, timestampAt: Instant): number {
  return Math.max(
    current.event.start + MINIMUM * 60,
    timestampAt(current.day, current.finish, current.zone?.finish)
  )
}

export function TimeGrid({
  days,
  events,
  duration,
  hours,
  workdays,
  today,
  zone,
  selected,
  onSelect,
  onCreate,
  onCreateRange,
  onMove,
  onDay,
  onStep,
}: TimeGridProps) {
  const { t } = useLingui()
  const format = useFormat()
  const tooltip = useEventTooltip()
  // A new or converted block is never shorter than the grid can show.
  const length = Math.max(MINIMUM, duration)
  const root = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const columns = useRef<HTMLDivElement>(null)
  const band = useRef<HTMLDivElement>(null)
  const ghost = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 1000))
  // The pointer's last position, read by the frame that scrolls and pages
  // while it rests, and whether the drag began with a finger.
  const point = useRef<Point>({ x: 0, y: 0, alt: false })
  const touch = useRef(false)
  const edge = useRef(new Hold())
  // A pointer that went down and may yet become a drag.
  const arming = useRef<(() => void) | null>(null)
  // The block to give focus back to when a keyboard drag ends.
  const refocus = useRef<string | null>(null)
  const dragRef = useRef<Drag | null>(null)
  dragRef.current = drag
  const [choosing, setChoosing] = useState<Choosing | null>(null)
  const choosingRef = useRef<Choosing | null>(null)
  choosingRef.current = choosing

  // Which occurrences are over only has to be right to the minute.
  useEffect(() => {
    const timer = window.setInterval(
      () => setMinute(Math.floor(Date.now() / 1000)),
      30000
    )
    return () => window.clearInterval(timer)
  }, [])

  // Opens on the working day rather than on midnight.
  useEffect(() => {
    // A little above the first working hour, so its label is not clipped.
    if (scroller.current)
      scroller.current.scrollTop = Math.max(0, hours.start * HOUR - 10)
  }, [hours.start])

  // Nothing armed or marked outlives the grid.
  useEffect(
    () => () => {
      arming.current?.()
      hover(null)
    },
    []
  )

  const timed = useMemo(() => events.filter((e) => !e.allday), [events])
  const whole = useMemo(() => events.filter((e) => e.allday), [events])

  // Blocks per day, already placed side by side where they overlap. An
  // occurrence crossing midnight draws a block on each day it covers. Each
  // end is placed at its wall-clock time in its own zone when it has one, so
  // a flight can read 10:00 London to 13:00 New York; when that puts the end
  // before the start by the clock, the block sits on the start day alone, as
  // short as a block gets, and says so with a glyph.
  const blocks = useMemo(() => {
    const perDay = new Map<
      string,
      {
        event: CalendarEvent
        start: number
        finish: number
        origin: Moment
        last: boolean
        backwards?: boolean
      }[]
    >()
    for (const day of days) perDay.set(day, [])
    for (const event of timed) {
      const begins = new Date(event.start * 1000)
      const ends = new Date(Math.max(event.start, event.finish) * 1000)
      const from = {
        day: format.zonedDay(begins, event.zone?.start),
        minutes: format.zonedMinutes(begins, event.zone?.start),
      }
      const to = {
        day: format.zonedDay(ends, event.zone?.finish),
        minutes: format.zonedMinutes(ends, event.zone?.finish),
      }
      // A finish on the stroke of midnight belongs to the day before.
      if (to.minutes === 0 && to.day > from.day) {
        to.day = addDays(to.day, -1)
        to.minutes = 1440
      }
      const backwards =
        to.day < from.day || (to.day === from.day && to.minutes < from.minutes)
      for (const day of days) {
        const list = perDay.get(day)
        if (!list || day < from.day) continue
        if (backwards) {
          if (day === from.day) {
            list.push({
              event,
              start: from.minutes,
              finish: from.minutes + MINIMUM,
              origin: from,
              last: true,
              backwards: true,
            })
          }
          continue
        }
        if (day > to.day) continue
        list.push({
          event,
          start: day === from.day ? from.minutes : 0,
          finish: day === to.day ? to.minutes : 1440,
          origin: from,
          last: day === to.day,
        })
      }
    }
    const out = new Map<
      string,
      {
        event: CalendarEvent
        start: number
        finish: number
        origin: Moment
        last: boolean
        backwards?: boolean
        column: number
        width: number
      }[]
    >()
    for (const [day, list] of perDay) {
      const placements = overlapColumns(
        list.map((item) => ({
          start: item.start,
          // A very short occurrence still needs a clickable block.
          finish: Math.max(item.finish, item.start + MINIMUM),
        }))
      )
      out.set(
        day,
        list.map((item, index) => ({
          ...item,
          column: placements[index].column,
          width: placements[index].columns,
        }))
      )
    }
    return out
  }, [days, timed, format])

  // The dragged occurrence as it would land in the band: an all-day bar
  // moved by whole days, or a timed one made all-day over as many days as it
  // covered, laid out like any other bar so it takes a row of its own and
  // spans every day. Nothing while it has not moved or hovers a calendar row.
  const landing = useMemo(() => {
    if (
      !drag ||
      drag.mode !== 'move' ||
      !drag.band ||
      drag.calendar ||
      !drag.moved
    )
      return null
    const { event } = drag
    const key = `${event.key}:lifted`
    if (event.allday) {
      const shift = daysBetween(drag.from.day, drag.day)
      return { ...shiftedEvent(event, shift, format), key }
    }
    const covered = coveredDays(event, format.zonedDay)
    const first = opening(drag, format.zonedDay)
    const start = format.timestampAt(first, 0)
    return {
      ...event,
      key,
      allday: true,
      date: first,
      start,
      finish: start + (daysBetween(covered.start, covered.finish) + 1) * 86400,
    }
  }, [drag, format])

  // All-day and multi-day occurrences, stacked into the band above the grid.
  const bars = useMemo(() => {
    const laid = landing ? [...whole, landing] : whole
    const source: Bar[] = laid.map((event) => ({
      key: event.key,
      ...coveredDays(event, format.zonedDay),
    }))
    const byKey = new Map(laid.map((event) => [event.key, event]))
    const out: { placement: BarPlacement; event: CalendarEvent }[] = []
    for (const placement of barRows(days, source)) {
      const event = byKey.get(placement.key)
      if (event) out.push({ placement, event })
    }
    return out
  }, [days, whole, landing, format])

  const bandRows = bars.reduce(
    (most, item) => Math.max(most, item.placement.row + 1),
    0
  )

  // --- Pointer geometry ---

  const rtl = () =>
    typeof document !== 'undefined' && document.documentElement.dir === 'rtl'

  const pointAt = useCallback(
    (clientX: number, clientY: number) => {
      const element = columns.current
      if (!element) return null
      const rect = element.getBoundingClientRect()
      const across = rtl() ? rect.right - clientX : clientX - rect.left
      const width = rect.width / Math.max(1, days.length)
      const index = Math.min(
        days.length - 1,
        Math.max(0, Math.floor(across / width))
      )
      const minutes = Math.min(
        1440,
        Math.max(0, ((clientY - rect.top) / HOUR) * 60)
      )
      return { day: days[index], minutes }
    },
    [days]
  )

  /** Above the hour grid is the all-day band. */
  const inBand = (clientY: number) => {
    const element = scroller.current
    return element ? clientY < element.getBoundingClientRect().top : false
  }

  /**
   * The page a drag resting at the grid's side wants: -1 at the start edge,
   * 1 at the end edge, 0 elsewhere or outside the grid altogether, where a
   * calendar in the sidebar may be the target instead.
   */
  const edgeAt = (x: number, y: number) => {
    const bounds = root.current?.getBoundingClientRect()
    const rect = columns.current?.getBoundingClientRect()
    if (!bounds || !rect) return 0
    if (
      x < bounds.left ||
      x > bounds.right ||
      y < bounds.top ||
      y > bounds.bottom
    )
      return 0
    const across = rtl() ? rect.right - x : x - rect.left
    if (across < PAGE_EDGE) return -1
    if (across > rect.width - PAGE_EDGE) return 1
    return 0
  }

  /**
   * The drag as it stands with the pointer at `at`: the calendar row or the
   * day and time under it. A move away and back again is no move at all.
   */
  const advance = useCallback(
    (current: Drag | null, at: Point): Drag | null => {
      if (!current) return null
      const { x, y, alt } = at
      const place = pointAt(x, y)
      if (current.mode === 'create') {
        return place
          ? { ...current, finish: snap(place.minutes, SNAP) }
          : current
      }
      if (current.keyboard) return current
      if (current.mode === 'resize') {
        if (!place) return current
        const end = Math.max(current.start + MINIMUM, snap(place.minutes, SNAP))
        return { ...current, finish: end, moved: end !== current.from }
      }
      const outside = target(x, y)
      hover(outside)
      const calendar = outside?.dataset.drop || undefined
      if (calendar) return { ...current, calendar, copy: alt, moved: true }
      if (!place) return { ...current, calendar: undefined, copy: alt }
      if (inBand(y)) {
        return {
          ...current,
          day: place.day,
          band: true,
          calendar: undefined,
          copy: alt,
          moved: !current.from.band || place.day !== current.from.day,
        }
      }
      const start = Math.max(
        0,
        Math.min(
          1440 - current.length,
          snap(place.minutes, SNAP) - current.grab
        )
      )
      return {
        ...current,
        day: place.day,
        start,
        band: false,
        calendar: undefined,
        copy: alt,
        moved:
          current.from.band ||
          place.day !== current.from.day ||
          start !== current.from.start,
      }
    },
    [pointAt]
  )

  /**
   * Reads the pointer's place into the drag. The reference is set at once,
   * so a release in the same breath as a move sees where the move went.
   */
  const update = useCallback(() => {
    const next = advance(dragRef.current, point.current)
    if (next === dragRef.current) return
    dragRef.current = next
    setDrag(next)
  }, [advance])

  const finish = useCallback(() => {
    const current = dragRef.current
    if (!current) return
    setDrag(null)
    hover(null)
    if (current.mode === 'create') {
      const from = Math.min(current.start, current.finish)
      const to = Math.max(current.start, current.finish)
      const start = format.timestampAt(current.day, from)
      // A click rather than a drag: the default length, as "New event" uses.
      const end =
        to - from < SNAP
          ? start + length * 60
          : format.timestampAt(current.day, to)
      onCreate(start, end)
      return
    }
    if (current.keyboard) refocus.current = current.event.key
    // A drop that never moved writes nothing.
    if (!current.moved) return
    if (!current.keyboard) swallow()
    const { key } = current.event
    if (current.mode === 'move') {
      if (current.calendar) {
        onMove({
          key,
          start: current.event.start,
          finish: current.event.finish,
          calendar: current.calendar,
          copy: current.copy,
        })
        return
      }
      if (current.band) {
        const first = opening(current, format.zonedDay)
        onMove({
          key,
          start: format.timestampAt(first, 0),
          finish: format.timestampAt(addDays(first, 1), 0),
          allday: true,
          copy: current.copy,
        })
        return
      }
      const start = movedStart(current, format.timestampAt)
      onMove({
        key,
        start,
        finish: start + current.duration,
        reading: {
          ...movedReading(current),
          zone: current.zone?.start || undefined,
        },
        copy: current.copy,
      })
      return
    }
    onMove({
      key,
      start: current.event.start,
      finish: resizedFinish(current, format.timestampAt),
    })
  }, [length, format, onCreate, onMove])

  const cancel = useCallback(() => {
    const current = dragRef.current
    if (current && current.mode !== 'create' && current.keyboard)
      refocus.current = current.event.key
    setDrag(null)
    hover(null)
  }, [])

  // The latest callbacks, so the listeners below need attaching only once
  // per drag rather than on every pointer move.
  const live = useRef({ update, finish, cancel, onStep })
  live.current = { update, finish, cancel, onStep }

  // A pointer drag: the window's moves and release drive it, Escape drops
  // it, and a frame scrolls the day and turns the page while the pointer
  // rests at an edge.
  const pointing = drag !== null && (drag.mode === 'create' || !drag.keyboard)
  useEffect(() => {
    if (!pointing) return
    const move = (event: PointerEvent) => {
      point.current = { x: event.clientX, y: event.clientY, alt: event.altKey }
      live.current.update()
    }
    const up = (event: PointerEvent) => {
      point.current = { x: event.clientX, y: event.clientY, alt: event.altKey }
      live.current.update()
      live.current.finish()
    }
    const lost = () => live.current.cancel()
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') live.current.cancel()
      if (event.key === 'Alt') {
        point.current.alt = event.type === 'keydown'
        live.current.update()
      }
    }
    // Non-passive, and attached only now: the hold has already proved the
    // finger is not scrolling, and a browser ignores preventDefault once a
    // scroll is under way.
    const still = (event: TouchEvent) => event.preventDefault()
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', lost)
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', key)
    if (touch.current)
      document.addEventListener('touchmove', still, { passive: false })
    document.body.style.setProperty('user-select', 'none')
    const mode = dragRef.current?.mode
    if (!touch.current && mode !== 'create')
      document.body.style.setProperty(
        'cursor',
        mode === 'resize' ? 'ns-resize' : 'grabbing'
      )
    const held = edge.current
    let frame = 0
    const tick = () => {
      const { x, y } = point.current
      const current = dragRef.current
      const element = scroller.current
      if (element && scroll(element, y)) live.current.update()
      const direction =
        current?.mode === 'move' && !current.calendar ? edgeAt(x, y) : 0
      const step = held.step(direction, Date.now())
      if (step) live.current.onStep?.(step)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', lost)
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', key)
      document.removeEventListener('touchmove', still)
      document.body.style.removeProperty('user-select')
      document.body.style.removeProperty('cursor')
      cancelAnimationFrame(frame)
      held.reset()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- edgeAt reads refs only
  }, [pointing])

  // A keyboard drag keeps focus on the block as it moves, and gives it back
  // to the block when it ends.
  useEffect(() => {
    if (drag && drag.mode !== 'create' && drag.keyboard) ghost.current?.focus()
    if (!drag && refocus.current) {
      const key = refocus.current
      refocus.current = null
      const blocks = root.current?.querySelectorAll<HTMLElement>('[data-key]')
      for (const element of blocks ?? []) {
        if (element.dataset.key === key) {
          element.focus()
          break
        }
      }
    }
  }, [drag])

  // A drag on a day the grid no longer shows, after the page turned, lands on
  // the day now under the pointer at the next move; until then it is not
  // drawn.

  // --- Picking days in the all-day band ---

  const choose = (next: Choosing | null) => {
    choosingRef.current = next
    setChoosing(next)
  }

  /** The band's day under a point, by its column. */
  const bandDayAt = (clientX: number): string | null => {
    const element = band.current
    if (!element || days.length === 0) return null
    const rect = element.getBoundingClientRect()
    const across = rtl() ? rect.right - clientX : clientX - rect.left
    const width = rect.width / days.length
    const index = Math.min(
      days.length - 1,
      Math.max(0, Math.floor(across / width))
    )
    return days[index]
  }

  /**
   * Arms a pick on an empty part of the band: a click creates on its one
   * day, and a mouse that moves, or a finger after the hold, picks a run.
   */
  const startChoose = (event: React.PointerEvent) => {
    if (!onCreateRange) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if ((event.target as Element).closest('button')) return
    const day = bandDayAt(event.clientX)
    if (!day) return
    down(event)
    arming.current = arm(
      event,
      (moved) => {
        arming.current = null
        const under = moved ? bandDayAt(moved.clientX) : null
        choose({ anchor: day, day: under ?? day })
      },
      () => {
        arming.current = null
        onCreateRange(day, day)
      }
    )
  }

  const chosen = () => {
    const current = choosingRef.current
    if (!current) return
    choose(null)
    // The release is followed by a click on whatever lies under it.
    swallow()
    const [first, last] = runEnds(current)
    onCreateRange?.(first, last)
  }
  const picking = useRef(chosen)
  picking.current = chosen

  const active = choosing !== null
  useEffect(() => {
    if (!active) return
    const move = (event: PointerEvent) => {
      const current = choosingRef.current
      const day = bandDayAt(event.clientX)
      if (current && day && day !== current.day) choose({ ...current, day })
    }
    const up = (event: PointerEvent) => {
      move(event)
      picking.current()
    }
    const lost = () => choose(null)
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') lost()
    }
    const still = (event: TouchEvent) => event.preventDefault()
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', lost)
    window.addEventListener('keydown', key)
    if (touch.current)
      document.addEventListener('touchmove', still, { passive: false })
    document.body.style.setProperty('user-select', 'none')
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', lost)
      window.removeEventListener('keydown', key)
      document.removeEventListener('touchmove', still)
      document.body.style.removeProperty('user-select')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- bandDayAt reads refs and the days only
  }, [active])

  /** Where the run being picked sits across the band, if one is. */
  const picked = (() => {
    if (!choosing) return null
    const [first, last] = runEnds(choosing)
    const from = days.indexOf(first)
    const to = days.indexOf(last)
    if (from < 0 || to < 0) return null
    return { from, span: to - from + 1 }
  })()

  // --- Starting drags ---

  const down = (event: React.PointerEvent) => {
    point.current = { x: event.clientX, y: event.clientY, alt: event.altKey }
    touch.current = event.pointerType === 'touch'
    arming.current?.()
  }

  /** Starts a drag and places it under the pointer at once. */
  const lift = (fresh: Drag) => {
    dragRef.current = fresh
    setDrag(fresh)
    update()
  }

  const startCreate = (event: React.PointerEvent, day: string) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    const at = pointAt(event.clientX, event.clientY)
    if (!at) return
    const minutes = snap(at.minutes, SNAP)
    down(event)
    arming.current = arm(
      event,
      (moved) => {
        if (moved)
          point.current = {
            x: moved.clientX,
            y: moved.clientY,
            alt: moved.altKey,
          }
        arming.current = null
        // The span starts empty, so a drag of one step is told apart from a
        // click, which gets the default event length instead.
        lift({
          mode: 'create',
          day,
          anchor: minutes,
          start: minutes,
          finish: minutes,
        })
      },
      () => {
        arming.current = null
        const start = format.timestampAt(day, minutes)
        onCreate(start, start + length * 60)
      }
    )
  }

  const startMove = (
    event: React.PointerEvent,
    item: CalendarEvent,
    place: Place
  ) => {
    // Stopped first: a read-only block must not fall through to the grid
    // beneath it and start creating an event.
    event.stopPropagation()
    if (item.readonly) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    const at = pointAt(event.clientX, event.clientY)
    if (!at) return
    down(event)
    const { start, band } = place
    const grab = band ? 0 : snap(at.minutes, SNAP) - start
    // A bar is held by the day under the pointer, which may be any of its
    // days, and moves by as many days as the pointer goes from there.
    const held = band ? at.day : place.day
    arming.current = arm(event, (moved) => {
      if (moved)
        point.current = {
          x: moved.clientX,
          y: moved.clientY,
          alt: moved.altKey,
        }
      arming.current = null
      lift({
        mode: 'move',
        event: item,
        day: held,
        start,
        band,
        // A bar dragged into the grid takes the default length there.
        length: band ? length : place.height,
        duration: band
          ? length * 60
          : Math.max(MINIMUM * 60, item.finish - item.start),
        zone: item.zone,
        grab,
        from: { day: held, start, band },
        origin: place.origin,
        last: place.last,
        moved: false,
        copy: point.current.alt,
        keyboard: false,
      })
    })
  }

  // Only the block holding the occurrence's end has a handle to drag; the
  // resize keeps the occurrence's own start.
  const startResize = (
    event: React.PointerEvent,
    item: CalendarEvent,
    day: string,
    start: number,
    end: number
  ) => {
    event.stopPropagation()
    if (item.readonly) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    down(event)
    arming.current = arm(event, (moved) => {
      if (moved)
        point.current = {
          x: moved.clientX,
          y: moved.clientY,
          alt: moved.altKey,
        }
      arming.current = null
      lift({
        mode: 'resize',
        event: item,
        day,
        start,
        finish: end,
        zone: item.zone,
        from: end,
        moved: false,
        keyboard: false,
      })
    })
  }

  /**
   * The arrow keys move a focused block by one step, or a day; with Shift
   * they move its end, which only the block holding it does. Enter drops it
   * where it is and Escape puts it back. The first arrow lifts the block;
   * until then Enter opens it.
   */
  const keyed = (
    event: React.KeyboardEvent,
    item: CalendarEvent,
    place: Place
  ) => {
    const { day, start, height, band } = place
    const current = dragRef.current
    const own =
      current &&
      current.mode !== 'create' &&
      current.keyboard &&
      current.event.key === item.key
        ? current
        : null
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (own) finish()
      else onSelect(item.key, event.currentTarget as HTMLElement)
      return
    }
    if (event.key === 'Escape') {
      if (own) {
        event.preventDefault()
        cancel()
      }
      return
    }
    if (!event.key.startsWith('Arrow') || item.readonly) return
    event.preventDefault()
    const vertical =
      event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
    const horizontal =
      event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    // A resize follows Shift; a move does not. A key of the other kind while
    // one is under way does nothing.
    if (event.shiftKey) {
      if (own?.mode === 'move' || band || horizontal) return
      if (!own && !place.last) return
      const base: Resize =
        own?.mode === 'resize'
          ? own
          : {
              mode: 'resize',
              event: item,
              day,
              start,
              finish: start + height,
              zone: item.zone,
              from: start + height,
              moved: false,
              keyboard: true,
            }
      const end = Math.max(
        base.start + MINIMUM,
        Math.min(1440, base.finish + vertical * SNAP)
      )
      setDrag({ ...base, finish: end, moved: end !== base.from })
      return
    }
    if (own?.mode === 'resize') return
    const base: Move =
      own?.mode === 'move'
        ? own
        : {
            mode: 'move',
            event: item,
            day,
            start,
            band,
            length: band ? length : height,
            duration: band
              ? length * 60
              : Math.max(MINIMUM * 60, item.finish - item.start),
            zone: item.zone,
            grab: 0,
            from: { day, start, band },
            origin: place.origin,
            last: place.last,
            moved: false,
            copy: false,
            keyboard: true,
          }
    // Where the block's top stands when the occurrence itself starts at
    // 00:00: the top of the day for its first day's block, and above it for
    // a later day's, whose top is the midnight the occurrence runs through.
    const midnight = base.from.start - base.origin.minutes
    let next: Move = { ...base }
    if (horizontal) {
      // Left is earlier where the days run left to right.
      const shift = rtl() ? -horizontal : horizontal
      next.day = addDays(base.day, shift)
      if (!days.includes(next.day)) onStep?.(shift)
    } else if (base.band) {
      // Down leaves the band for the first working hour of the day.
      if (vertical > 0)
        next = { ...next, band: false, start: midnight + hours.start * 60 }
    } else if (base.start <= midnight && vertical < 0) {
      // Up from an occurrence starting at 00:00 lifts it into the band.
      next = { ...next, band: true }
    } else {
      next.start = Math.max(
        midnight,
        Math.min(1440 - base.length, base.start + vertical * SNAP)
      )
    }
    next.moved =
      next.day !== base.from.day ||
      next.band !== base.from.band ||
      (!next.band && next.start !== base.from.start)
    setDrag(next)
  }

  // --- What a dragged block says ---

  /** Where a dragged occurrence would begin and end, as it would be written. */
  const instants = (current: Move | Resize): [number, number] => {
    if (current.mode === 'resize') {
      return [current.event.start, resizedFinish(current, format.timestampAt)]
    }
    const start = movedStart(current, format.timestampAt)
    return [start, start + current.duration]
  }

  /**
   * The clock readings a dragged occurrence would begin and end at: its own,
   * which the block taken, a later day's of one crossing midnight, is not.
   */
  const span = (current: Move | Resize): [string, string] => {
    const [start, end] = instants(current)
    return [
      format.formatClock(new Date(start * 1000), current.zone?.start),
      format.formatClock(new Date(end * 1000), current.zone?.finish),
    ]
  }

  /** The time a dragged block would land on, as its clock line reads. */
  const tentative = (current: Move | Resize): string => {
    if (current.mode === 'move' && current.band) return t`All day`
    const [from, to] = span(current)
    return t`${from} to ${to}`
  }

  const dayName = (day: string) =>
    format.formatLongDate(new Date(format.timestampAt(day, 720) * 1000))

  /** What a screen reader hears as a dragged block moves. */
  const said = (current: Drag): string => {
    if (current.mode === 'create') return ''
    if (current.mode === 'move' && current.calendar) return ''
    if (current.mode === 'move' && current.band) {
      return t`Moving to ${dayName(opening(current, format.zonedDay))}`
    }
    // The day the occurrence would begin on, in the zone it begins in.
    const begins = new Date(instants(current)[0] * 1000)
    const day = dayName(format.zonedDay(begins, current.zone?.start))
    const [from, to] = span(current)
    return t`${day}, ${from} to ${to}`
  }

  const nowDay = format.zonedDay(new Date(minute * 1000))

  /** An event's start, in its own zone when it has one. */
  const clock = (event: CalendarEvent) =>
    format.formatClock(new Date(event.start * 1000), event.zone?.start)

  /**
   * When an event starts and ends, each in its own zone when it has one, as
   * its drag preview reads the time it would land on.
   */
  const reading = (event: CalendarEvent) => {
    const from = clock(event)
    const to = format.formatClock(
      new Date(event.finish * 1000),
      event.zone?.finish
    )
    return t`${from} to ${to}`
  }

  /** Over already, or cancelled, and drawn quieter. */
  const over = (event: CalendarEvent) =>
    event.status === 'cancelled' ||
    finished(event, minute, nowDay, format.zonedDay)

  /** How an event's card is drawn: tinted when open, dashed when tentative. */
  const card = (event: CalendarEvent) =>
    cn(
      event.status === 'tentative' && 'border-dashed',
      event.key === selected && 'bg-primary/10 border-primary'
    )

  const gridTemplate = {
    // eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS grid template, never shown to anyone
    gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
  }

  const lifted = drag && drag.mode !== 'create' ? drag : null

  /**
   * Where a dragged block is drawn on its day, in pixels: a later day's
   * block of an occurrence crossing midnight, moved earlier than the day's
   * top by the arrows, shows what of it is still on the day.
   */
  const drawn = (current: Move | Resize) => {
    const top = Math.max(0, current.start)
    const end =
      current.mode === 'move' ? current.start + current.length : current.finish
    return { top: (top / 60) * HOUR, height: ((end - top) / 60) * HOUR }
  }

  /** Where a bar in the band sits: its first day, a day at a time. */
  const barPlace = (event: CalendarEvent): Place => {
    const first = coveredDays(event, format.zonedDay).start
    return {
      day: first,
      start: 0,
      height: length,
      band: true,
      origin: { day: first, minutes: 0 },
      last: false,
    }
  }

  // The dragged block's element: focusable, so the arrow keys keep driving
  // it, and coloured as the block it stands for.
  const ghostProps = lifted
    ? {
        ref: ghost,
        tabIndex: -1,
        'data-testid': 'ghost',
        onKeyDown: (event: React.KeyboardEvent) =>
          keyed(event, lifted.event, {
            day: lifted.day,
            start: lifted.start,
            height:
              lifted.mode === 'move'
                ? lifted.length
                : lifted.finish - lifted.start,
            band: lifted.mode === 'move' && lifted.band,
            origin:
              lifted.mode === 'move'
                ? lifted.origin
                : { day: lifted.day, minutes: lifted.start },
            // A resize is only ever lifted from the block holding the end.
            last: lifted.mode === 'move' ? lifted.last : true,
          }),
      }
    : null

  return (
    <div ref={root} className='flex h-full min-h-0 flex-col'>
      {/* Day headers: the columns' names, which a single column does not
          need since the toolbar's title already says which day it is. */}
      {days.length > 1 && (
        <div className='flex border-b'>
          <div className='w-14 shrink-0' />
          <div className='grid flex-1' style={gridTemplate}>
            {days.map((day) => {
              const date = new Date(format.timestampAt(day, 720) * 1000)
              return (
                <button
                  key={day}
                  type='button'
                  onClick={() => onDay(day)}
                  className={cn(
                    'hover:bg-hover py-1 text-sm',
                    day === today &&
                      'bg-primary text-primary-foreground hover:bg-primary/90 font-semibold'
                  )}
                >
                  {format.formatWeekdayDay(date)}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* All-day band */}
      <div className='flex border-b'>
        <div className='text-muted-foreground w-14 shrink-0 px-1 py-1.5 text-xs'>
          {zone && (
            <div
              className='truncate text-[10px] leading-3'
              data-testid='gutter-zone'
            >
              {zone}
            </div>
          )}
          {t`All day`}
        </div>
        <div
          ref={band}
          data-testid='band'
          className={cn('relative flex-1', onCreateRange && 'cursor-pointer')}
          style={{ minHeight: `${Math.max(1, bandRows) * 28 + 4}px` }}
          onPointerDown={startChoose}
        >
          <div className='absolute inset-0 grid' style={gridTemplate}>
            {days.map((day) => (
              <div key={day} className='border-s first:border-s-0' />
            ))}
          </div>
          {picked && (
            <div
              data-testid='picked'
              className='bg-primary/15 border-primary/60 pointer-events-none absolute inset-y-0.5 z-10 rounded-md border'
              style={{
                insetInlineStart: `${(picked.from / days.length) * 100}%`,
                width: `calc(${(picked.span / days.length) * 100}% - 2px)`,
              }}
            />
          )}
          {bars.map(({ placement, event }) => {
            if (lifted && event.key === landing?.key) {
              return (
                <div
                  key={placement.key}
                  {...ghostProps}
                  className='bg-surface-2 pointer-events-none absolute z-20 flex h-[26px] items-center gap-1.5 overflow-hidden rounded-md border px-2 text-start text-sm shadow-md outline-none'
                  style={{
                    insetInlineStart: `${(placement.column / days.length) * 100}%`,
                    width: `calc(${(placement.span / days.length) * 100}% - 2px)`,
                    top: `${placement.row * 28 + 2}px`,
                  }}
                >
                  <EventDot event={event} />
                  {lifted.mode === 'move' && lifted.copy && (
                    <Copy className='size-3 shrink-0' aria-label={t`Copy`} />
                  )}
                  <EventTitle event={event} className='flex-1 font-medium' />
                </div>
              )
            }
            // The dragged bar fades where it was once its copy is lifted
            // elsewhere; a copy leaves it whole.
            const dragging =
              lifted?.event.key === event.key &&
              lifted.mode === 'move' &&
              lifted.moved &&
              !lifted.copy
            return (
              <button
                key={placement.key}
                type='button'
                data-key={event.key}
                onPointerDown={(pointer) =>
                  startMove(pointer, event, barPlace(event))
                }
                onClick={(pointer) =>
                  onSelect(event.key, pointer.currentTarget)
                }
                onKeyDown={(pointer) => keyed(pointer, event, barPlace(event))}
                title={tooltip(event)}
                className={cn(
                  'hover:bg-hover absolute flex h-[26px] items-center gap-1.5 overflow-hidden rounded-md px-2 text-start text-sm',
                  dragging ? 'opacity-40' : over(event) && 'opacity-60',
                  event.readonly ? 'cursor-pointer' : 'cursor-grab',
                  event.key === selected && 'bg-primary/10'
                )}
                style={{
                  insetInlineStart: `${(placement.column / days.length) * 100}%`,
                  width: `calc(${(placement.span / days.length) * 100}% - 2px)`,
                  top: `${placement.row * 28 + 2}px`,
                }}
              >
                <EventDot event={event} />
                <EventTitle event={event} className='flex-1' />
                <EventMarks event={event} />
                {/* A timed run of days reads its start where it begins. */}
                {!event.allday &&
                  coveredDays(event, format.zonedDay).start >= days[0] && (
                    <span className='text-muted-foreground shrink-0'>
                      {clock(event)}
                    </span>
                  )}
              </button>
            )
          })}
        </div>
      </div>

      {/* Hour grid */}
      <div
        ref={scroller}
        data-testid='scroller'
        className='min-h-0 flex-1 overflow-y-auto'
      >
        <div className='flex'>
          {/* Each hour read from a day with no clock change, in UTC: a day
              the clocks go forward on has no 02:00 to read. */}
          <div className='w-14 shrink-0'>
            {Array.from({ length: 24 }, (_, hour) => (
              <div
                key={hour}
                className='text-muted-foreground relative text-end text-xs'
                style={{ height: `${HOUR}px` }}
              >
                <span className='absolute end-1 -top-1.5'>
                  {hour > 0
                    ? format.formatHour(
                        new Date(Date.UTC(2000, 0, 1, hour)),
                        'UTC'
                      )
                    : ''}
                </span>
              </div>
            ))}
          </div>
          <div
            ref={columns}
            data-testid='hours'
            className='relative grid flex-1'
            style={gridTemplate}
          >
            {days.map((day) => {
              const working = workdays.includes(dayOfWeek(day))
              return (
                <div
                  key={day}
                  className='relative border-s first:border-s-0'
                  style={{ height: `${24 * HOUR}px` }}
                  onPointerDown={(pointer) => startCreate(pointer, day)}
                >
                  {/* Non-working shading */}
                  {!working ? (
                    <div className='bg-muted/40 pointer-events-none absolute inset-0' />
                  ) : (
                    <>
                      <div
                        className='bg-muted/40 pointer-events-none absolute inset-x-0 top-0'
                        style={{ height: `${hours.start * HOUR}px` }}
                      />
                      <div
                        className='bg-muted/40 pointer-events-none absolute inset-x-0 bottom-0'
                        style={{ height: `${(24 - hours.finish) * HOUR}px` }}
                      />
                    </>
                  )}
                  {Array.from({ length: 24 }, (_, hour) => (
                    <div
                      key={hour}
                      className='pointer-events-none absolute inset-x-0 border-t'
                      style={{ top: `${hour * HOUR}px` }}
                    />
                  ))}

                  {(blocks.get(day) ?? []).map((item) => {
                    const dragging = lifted?.event.key === item.event.key
                    // A resized block is drawn by its ghost alone, beside the
                    // occurrence's blocks on its earlier days; a moved one
                    // stays, faded, where it was, and whole when a copy lands.
                    if (
                      dragging &&
                      lifted.mode === 'resize' &&
                      lifted.day === day
                    )
                      return null
                    const start = item.start
                    const end = Math.max(item.finish, item.start + MINIMUM)
                    const place: Place = {
                      day,
                      start: item.start,
                      height: Math.max(MINIMUM, item.finish - item.start),
                      band: false,
                      origin: item.origin,
                      last: item.last,
                    }
                    return (
                      <div
                        key={item.event.key}
                        role='button'
                        tabIndex={0}
                        data-key={item.event.key}
                        onPointerDown={(pointer) =>
                          startMove(pointer, item.event, place)
                        }
                        onClick={(pointer) =>
                          onSelect(item.event.key, pointer.currentTarget)
                        }
                        onKeyDown={(pointer) =>
                          keyed(pointer, item.event, place)
                        }
                        title={tooltip(item.event)}
                        className={cn(
                          'bg-surface-2 hover:bg-surface-3 absolute z-10 overflow-hidden rounded-md border px-2 py-0.5 text-start text-sm leading-5',
                          dragging && !(lifted.mode === 'move' && lifted.copy)
                            ? 'opacity-40'
                            : over(item.event) && 'opacity-60',
                          item.event.readonly
                            ? 'cursor-pointer'
                            : 'cursor-grab',
                          card(item.event)
                        )}
                        style={{
                          top: `${(start / 60) * HOUR}px`,
                          height: `${Math.max(LINE, ((end - start) / 60) * HOUR - 1)}px`,
                          insetInlineStart: `${(item.column / item.width) * 100}%`,
                          width: `calc(${100 / item.width}% - 2px)`,
                        }}
                      >
                        {((end - start) / 60) * HOUR >= PAIR ? (
                          <>
                            <div className='text-muted-foreground flex items-center gap-1 text-xs leading-4'>
                              {/* As far from the time as an all-day bar's
                                  dot is from its title. */}
                              <EventDot event={item.event} className='me-0.5' />
                              <span className='min-w-0 truncate'>
                                {reading(item.event)}
                              </span>
                              <RepeatMark
                                event={item.event}
                                backwards={item.backwards}
                              />
                              <AlarmMark event={item.event} />
                            </div>
                            <div className='flex'>
                              <EventTitle
                                event={item.event}
                                className='flex-1 font-medium'
                              />
                            </div>
                            {((end - start) / 60) * HOUR >= THREE_LINES &&
                              item.event.location && (
                                <div className='text-muted-foreground truncate text-xs leading-4'>
                                  {item.event.location}
                                </div>
                              )}
                          </>
                        ) : (
                          <div className='flex items-center gap-1.5'>
                            <EventDot event={item.event} />
                            <span className='text-muted-foreground shrink-0 text-xs'>
                              {clock(item.event)}
                            </span>
                            <EventTitle
                              event={item.event}
                              className='flex-1 font-medium'
                            />
                            <EventMarks
                              event={item.event}
                              backwards={item.backwards}
                            />
                          </div>
                        )}
                        {/* An earlier day's block ends at midnight, which is
                            not the occurrence's end. */}
                        {!item.event.readonly && item.last && (
                          <div
                            role='presentation'
                            className='absolute inset-x-0 bottom-0 h-2 cursor-ns-resize'
                            onPointerDown={(pointer) =>
                              startResize(
                                pointer,
                                item.event,
                                day,
                                item.start,
                                Math.max(item.finish, item.start + MINIMUM)
                              )
                            }
                          />
                        )}
                      </div>
                    )
                  })}

                  {/* The dragged block, at the time it would land on, reading
                      that time where its clock line was. */}
                  {lifted &&
                    lifted.day === day &&
                    !(
                      lifted.mode === 'move' &&
                      (lifted.band || lifted.calendar)
                    ) && (
                      <div
                        {...ghostProps}
                        className='bg-surface-2 pointer-events-none absolute inset-x-0 z-20 overflow-hidden rounded-md border px-2 py-0.5 text-start text-sm leading-5 shadow-md outline-none'
                        style={{
                          top: `${drawn(lifted).top}px`,
                          height: `${Math.max(LINE, drawn(lifted).height - 1)}px`,
                        }}
                      >
                        {drawn(lifted).height >= PAIR ? (
                          <>
                            <div className='text-muted-foreground flex items-center gap-1 text-xs leading-4'>
                              <EventDot
                                event={lifted.event}
                                className='me-0.5'
                              />
                              {lifted.mode === 'move' && lifted.copy && (
                                <Copy
                                  className='size-3 shrink-0'
                                  aria-label={t`Copy`}
                                />
                              )}
                              <span className='min-w-0 truncate'>
                                {tentative(lifted)}
                              </span>
                            </div>
                            <div className='flex'>
                              <EventTitle
                                event={lifted.event}
                                className='flex-1 font-medium'
                              />
                            </div>
                          </>
                        ) : (
                          <div className='flex items-center gap-1.5'>
                            <EventDot event={lifted.event} />
                            {lifted.mode === 'move' && lifted.copy && (
                              <Copy
                                className='size-3 shrink-0'
                                aria-label={t`Copy`}
                              />
                            )}
                            <span className='text-muted-foreground shrink-0 text-xs'>
                              {span(lifted)[0]}
                            </span>
                            <EventTitle
                              event={lifted.event}
                              className='flex-1 font-medium'
                            />
                          </div>
                        )}
                      </div>
                    )}

                  {drag?.mode === 'create' && drag.day === day && (
                    <div
                      className='bg-primary/15 border-primary/60 pointer-events-none absolute inset-x-1 z-20 rounded-md border'
                      style={{
                        top: `${(Math.min(drag.start, drag.finish) / 60) * HOUR}px`,
                        height: `${(Math.max(SNAP, Math.abs(drag.finish - drag.start)) / 60) * HOUR}px`,
                      }}
                    />
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>
      {lifted && (
        <span className='sr-only' aria-live='polite'>
          {said(lifted)}
        </span>
      )}
    </div>
  )
}

function EventMarks({
  event,
  backwards,
}: {
  event: CalendarEvent
  /** The end falls before the start by the clock, across zones. */
  backwards?: boolean
}) {
  // Beside the time on one line: a reminder, then how it repeats.
  return (
    <>
      <AlarmMark event={event} />
      <RepeatMark event={event} backwards={backwards} />
    </>
  )
}

function AlarmMark({ event }: { event: CalendarEvent }) {
  const { t } = useLingui()
  if (!event.alarm) return null
  return (
    <Bell className='size-3 shrink-0 opacity-70' aria-label={t`Reminder`} />
  )
}

function RepeatMark({
  event,
  backwards,
}: {
  event: CalendarEvent
  /** The end falls before the start by the clock, across zones. */
  backwards?: boolean
}) {
  const { t } = useLingui()
  if (backwards) {
    return (
      <History
        className='size-3 shrink-0 opacity-70'
        aria-label={t`Ends before it starts`}
      />
    )
  }
  if (event.exception) {
    return (
      <Repeat2
        className='size-3 shrink-0 opacity-70'
        aria-label={t`Changed occurrence`}
      />
    )
  }
  if (event.recurring) {
    return (
      <Repeat className='size-3 shrink-0 opacity-70' aria-label={t`Repeats`} />
    )
  }
  return null
}
