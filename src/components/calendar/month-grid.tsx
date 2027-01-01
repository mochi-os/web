// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useLingui } from '@lingui/react/macro'
import { Bell, Copy, Repeat, Repeat2 } from 'lucide-react'
import { cn, naturalCompare } from '../../lib/utils'
import { useFormat } from '../../hooks/use-format'
import { Popover, PopoverAnchor, PopoverContent } from '../ui/popover'
import {
  addDays,
  coveredDays,
  daysBetween,
  finished,
  fitEntries,
  monthOf,
  shiftedEvent,
  weekNumber,
  weekRows,
} from './layout'
import {
  arm,
  Hold,
  hover,
  PAGE_EDGE,
  runEnds,
  swallow,
  target,
  type Choosing,
  type Point,
} from './gesture'
import { EventDot } from './event-dot'
import { EventTitle } from './event-title'
import { useEventTooltip } from './tooltip'
import { Scroll, Wheel } from './wheel'
import type { CalendarEvent, DayMove } from './types'

// The space after each of a day's lines, which the heights below include.
const GAP = 2
// An all-day or multi-day event's one line.
const BAR = 28
// A timed event's two lines: its title, then its time and marks.
const CHIP = 40
// The line under a day's events that counts those it has no room for.
const MORE = 20
// What a week's row spends on other than events, until it is measured: its
// border, its day numbers, and the space above and below a day's events.
const HEADER = 27
// Milliseconds without a wheel event before scrolling weeks settle on one.
const SETTLE = 150

export interface MonthGridProps {
  /** The days shown; a whole number of weeks. */
  days: string[]
  /** The anchored month, 1 through 12; days outside it are dimmed. */
  month?: number
  events: CalendarEvent[]
  /** Today in the user's own zone. */
  today: string
  /** Draws the ISO week number in the corner of each row's first day. */
  weekNumbers?: boolean
  /**
   * Where a day's all-day and multi-day events go among its timed ones:
   * above them, the default, or below. Those carried over from an earlier
   * day lead the day either way.
   */
  allday?: 'first' | 'last'
  /** The occurrence whose summary or editor is open, drawn tinted. */
  selected?: string
  onSelect: (key: string, anchor: HTMLElement) => void
  /** An empty cell clicked. */
  onCreate: (day: string) => void
  /**
   * A drag across empty cells, with the first and last day it covers. Without
   * it a drag does nothing and only a click creates.
   */
  onCreateRange?: (first: string, last: string) => void
  /** A chip dragged onto another day or calendar. */
  onMove: (move: DayMove) => void
  /** A day number clicked. */
  onDay: (day: string) => void
  /**
   * Words the line under a day holding more events than it has room for,
   * "+3 more"; it opens a list of the whole day. Without it the line is the
   * count alone, "+3".
   */
  more?: (count: number) => string
  /**
   * The wheel over the grid, or a chip held at its top or bottom edge: 1 for
   * the next range, -1 for the previous. A scrolling grid steps by weeks, as
   * many as it has scrolled past.
   */
  onStep?: (direction: number) => void
  /**
   * Weeks drawn beyond each end of `days`, through which the wheel scrolls
   * the grid by the pixel, stepping the range by weeks as they pass and
   * settling on a week when it stops; their occurrences belong in `events`.
   * Without it the wheel pages.
   */
  buffer?: number
}

interface Dragging {
  event: CalendarEvent
  /** The day under the pointer. */
  day: string
  /** Where it started, so a drop that never left it writes nothing. */
  from: string
  /**
   * The first day of the occurrence, which moves by as many days as the
   * pointer does; a multi-day one may be taken by any of its days.
   */
  start: string
  /** Alt held: a copy lands there and the original stays. */
  copy: boolean
  /** A calendar outside the grid under the pointer, which takes the chip. */
  calendar?: string
  /** Driven by the arrow keys rather than the pointer. */
  keyboard: boolean
}

/** The day cell under a point, if any. */
function dayAt(x: number, y: number): string | null {
  if (typeof document.elementFromPoint !== 'function') return null
  const under = document.elementFromPoint(x, y)?.closest('[data-day]')
  return under?.getAttribute('data-day') ?? null
}

export function MonthGrid({
  days,
  month,
  events,
  today,
  weekNumbers,
  allday = 'first',
  selected,
  onSelect,
  onCreate,
  onCreateRange,
  onMove,
  onDay,
  more,
  onStep,
  buffer = 0,
}: MonthGridProps) {
  const { t } = useLingui()
  const format = useFormat()
  const tooltip = useEventTooltip()
  const root = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const ghost = useRef<HTMLDivElement>(null)
  const [rowHeight, setRowHeight] = useState(120)
  const [header, setHeader] = useState(HEADER)
  const [wheel] = useState(() => new Wheel())
  const [scroll] = useState(() => new Scroll())
  // The first day a scrolling step asked for, until the range arrives there.
  const pending = useRef<string | null>(null)
  // The first day and row height the scroll's offset is measured against.
  const measured = useRef({ first: days[0], height: rowHeight })
  const motion = useRef<{
    frame: number
    timer?: ReturnType<typeof setTimeout>
  }>({ frame: 0 })
  const [dragging, setDragging] = useState<Dragging | null>(null)
  const draggingRef = useRef<Dragging | null>(null)
  draggingRef.current = dragging
  const [choosing, setChoosing] = useState<Choosing | null>(null)
  const choosingRef = useRef<Choosing | null>(null)
  choosingRef.current = choosing
  const point = useRef<Point>({ x: 0, y: 0, alt: false })
  const touch = useRef(false)
  const edge = useRef(new Hold())
  const arming = useRef<(() => void) | null>(null)
  const refocus = useRef<{ key: string; day: string } | null>(null)
  // The day whose whole list is open, and its cell, which the list is by.
  const [listed, setListed] = useState<{
    day: string
    cell: HTMLElement
  } | null>(null)
  // Whether the press now under way closed that list, and so does no more.
  const closing = useRef(false)

  const rows = useMemo(
    () => weekRows(days[0] ?? today, days.length),
    [days, today]
  )
  // The weeks drawn: those shown, and a scrolling grid's buffer each side.
  const drawn = useMemo(
    () =>
      buffer
        ? weekRows(
            addDays(days[0] ?? today, -7 * buffer),
            days.length + 14 * buffer
          )
        : rows,
    [rows, days, today, buffer]
  )

  useLayoutEffect(() => {
    const element = body.current
    if (!element) return
    const measure = () => {
      setRowHeight(element.clientHeight / Math.max(1, rows.length))
      // A theme may size the text and the spacing, and the header with them.
      const box = element.querySelector<HTMLElement>('[data-events]')
      const row = box?.closest<HTMLElement>('[data-week]')
      const tall = row?.getBoundingClientRect().height
      if (!box || !tall) return
      const { paddingTop, paddingBottom } = getComputedStyle(box)
      const inside =
        box.getBoundingClientRect().height -
        (parseFloat(paddingTop) || 0) -
        (parseFloat(paddingBottom) || 0)
      setHeader(tall - inside)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [rows.length])

  useEffect(
    () => () => {
      arming.current?.()
      hover(null)
    },
    []
  )

  // The dragged occurrence as it would land on the day under the pointer,
  // laid out like any other so it shows on every day it would cover;
  // nothing while it has not left its day or hovers a calendar row.
  const tentative = useMemo(() => {
    if (!dragging || dragging.calendar || dragging.day === dragging.from)
      return null
    const moved = shiftedEvent(
      dragging.event,
      daysBetween(dragging.from, dragging.day),
      format
    )
    return { ...moved, key: `${dragging.event.key}:lifted` }
  }, [dragging, format])
  const laid = useMemo(
    () => (tentative ? [...events, tentative] : events),
    [events, tentative]
  )

  // Each day's occurrences in the groups a cell draws: bars for the all-day
  // and multi-day ones, one on every day they cover, and chips for the timed
  // ones within a day. Bars carried over from an earlier day lead the day
  // whichever way the all-day ones are placed, so with those last they are
  // a group of their own above the chips. Each group runs by the day an
  // occurrence begins, then all-day before timed, then by start and title;
  // the lifted copy leads its group wherever it falls, so the days it would
  // land on show it. The first day is the one the grid draws it from, not
  // its start's: an all-day occurrence starts at midnight in the zone it was
  // expanded in, UTC for a birthday, which west of there is the evening
  // before, after an overnight event that began then.
  const lists = useMemo(() => {
    const out = new Map<
      string,
      {
        carried: CalendarEvent[]
        bars: CalendarEvent[]
        chips: CalendarEvent[]
      }
    >()
    const first = drawn[0]?.[0]
    const end = drawn[drawn.length - 1]
    const last = end?.[end.length - 1]
    if (!first || !last) return out
    const slot = (day: string) => {
      let list = out.get(day)
      if (!list) {
        list = { carried: [], bars: [], chips: [] }
        out.set(day, list)
      }
      return list
    }
    const opens = new Map<string, string>()
    for (const event of laid) {
      // A timed occurrence within one day is a chip on that day, read in its
      // own zone as its clock label is; one of no length, at midnight too.
      const covered = coveredDays(event, format.zonedDay)
      opens.set(event.key, covered.start)
      if (!event.allday && covered.start === covered.finish) {
        slot(covered.start).chips.push(event)
        continue
      }
      const to = covered.finish < last ? covered.finish : last
      for (
        let day = covered.start > first ? covered.start : first;
        day <= to;
        day = addDays(day, 1)
      ) {
        const list = slot(day)
        if (allday === 'last' && day > covered.start) list.carried.push(event)
        else list.bars.push(event)
      }
    }
    const leads = (event: CalendarEvent) =>
      event.key === tentative?.key ? 1 : 0
    const order = (a: CalendarEvent, b: CalendarEvent) =>
      leads(b) - leads(a) ||
      daysBetween(opens.get(b.key) ?? '', opens.get(a.key) ?? '') ||
      Number(b.allday) - Number(a.allday) ||
      a.start - b.start ||
      naturalCompare(a.title, b.title)
    for (const list of out.values()) {
      list.carried.sort(order)
      list.bars.sort(order)
      list.chips.sort(order)
    }
    return out
  }, [laid, drawn, tentative, allday, format])

  // --- Dragging a chip onto another day ---

  /** The page a chip resting at the grid's top or bottom wants. */
  const edgeAt = (x: number, y: number) => {
    const bounds = body.current?.getBoundingClientRect()
    if (!bounds) return 0
    if (x < bounds.left || x > bounds.right) return 0
    if (y >= bounds.top - PAGE_EDGE && y < bounds.top + PAGE_EDGE) return -1
    if (y > bounds.bottom - PAGE_EDGE && y <= bounds.bottom + PAGE_EDGE)
      return 1
    return 0
  }

  /** The drag as it stands with the pointer at `at`: the row or day under it. */
  const advance = (current: Dragging | null, at: Point): Dragging | null => {
    if (!current || current.keyboard) return current
    const { x, y, alt } = at
    const outside = target(x, y)
    hover(outside)
    const calendar = outside?.dataset.drop || undefined
    const day = calendar ? null : dayAt(x, y)
    return { ...current, day: day ?? current.day, copy: alt, calendar }
  }

  /**
   * Reads the pointer's place into the drag. The reference is set at once,
   * so a release in the same breath as a move sees where the move went.
   */
  const update = useCallback(() => {
    const next = advance(draggingRef.current, point.current)
    if (next === draggingRef.current) return
    draggingRef.current = next
    setDragging(next)
  }, [])

  const finish = useCallback(() => {
    const current = draggingRef.current
    if (!current) return
    setDragging(null)
    hover(null)
    if (current.keyboard)
      refocus.current = { key: current.event.key, day: current.day }
    if (current.calendar) {
      if (!current.keyboard) swallow()
      onMove({
        key: current.event.key,
        day: current.start,
        copy: current.copy,
        calendar: current.calendar,
      })
      return
    }
    if (current.day === current.from) return
    if (!current.keyboard) swallow()
    onMove({
      key: current.event.key,
      day: addDays(current.start, daysBetween(current.from, current.day)),
      copy: current.copy,
    })
  }, [onMove])

  const cancel = useCallback(() => {
    const current = draggingRef.current
    if (current?.keyboard)
      refocus.current = { key: current.event.key, day: current.from }
    setDragging(null)
    hover(null)
  }, [])

  const live = useRef({ update, finish, cancel, onStep })
  live.current = { update, finish, cancel, onStep }

  // --- Scrolling the weeks by the pixel ---

  /** Draws the weeks at the scroll's offset, held within the buffer. */
  const place = () => {
    const element = track.current
    if (!element) return
    if (!buffer) {
      // The view that scrolls left its weeks moved.
      element.style.transform = ''
      return
    }
    const most = buffer * rowHeight
    const offset = Math.max(-most, Math.min(most, scroll.offset))
    element.style.transform = `translateY(${-most - offset}px)`
  }

  /**
   * Steps the range once the weeks have passed most of a week, and draws
   * them; one step at a time, so each is taken from the range it moves.
   */
  const follow = () => {
    const first = days[0]
    if (pending.current === null && first) {
      const weeks = scroll.weeks(rowHeight)
      if (weeks) {
        pending.current = addDays(first, 7 * weeks)
        onStep?.(weeks)
      }
    }
    place()
  }

  const stop = () => {
    cancelAnimationFrame(motion.current.frame)
    motion.current.frame = 0
  }

  /** Runs the scroll's animated move a frame at a time until it arrives. */
  const run = () => {
    if (motion.current.frame) return
    let then = performance.now()
    const tick = (now: number) => {
      const going = scroll.frame(now - then)
      then = now
      motion.current.frame = going ? requestAnimationFrame(tick) : 0
      steer.current.follow()
    }
    motion.current.frame = requestAnimationFrame(tick)
  }

  const roll = (event: WheelEvent) => {
    if (!buffer) {
      const direction = wheel.step(event)
      if (direction) onStep?.(direction)
      return
    }
    if (event.deltaY === 0) return
    event.preventDefault()
    // The weeks move out from under an open list before the range steps.
    setListed(null)
    const animated = scroll.input(event, rowHeight)
    clearTimeout(motion.current.timer)
    motion.current.timer = setTimeout(() => {
      scroll.settle(steer.current.height)
      run()
    }, SETTLE)
    if (animated) {
      run()
    } else {
      stop()
      follow()
    }
  }

  const steer = useRef({ roll, follow, height: rowHeight })
  steer.current = { roll, follow, height: rowHeight }

  useEffect(() => {
    const element = root.current
    const current = motion.current
    if (!element) return
    const rolled = (event: WheelEvent) => steer.current.roll(event)
    element.addEventListener('wheel', rolled, { passive: false })
    return () => {
      element.removeEventListener('wheel', rolled)
      cancelAnimationFrame(current.frame)
      clearTimeout(current.timer)
    }
  }, [])

  // A step the scroll asked for arrives with the weeks still where they were
  // drawn. Any other change to the range, or to the row height, starts the
  // weeks afresh on its first.
  useLayoutEffect(() => {
    const first = days[0]
    const last = measured.current
    if (first === last.first && rowHeight === last.height) {
      place()
      return
    }
    if (
      buffer &&
      first &&
      last.first &&
      rowHeight === last.height &&
      pending.current === first
    ) {
      scroll.shift(daysBetween(last.first, first) / 7, rowHeight)
    } else {
      scroll.reset()
      stop()
    }
    pending.current = null
    measured.current = { first, height: rowHeight }
    follow()
  })

  const pointing = dragging !== null && !dragging.keyboard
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
    const still = (event: TouchEvent) => event.preventDefault()
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', lost)
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', key)
    if (touch.current)
      document.addEventListener('touchmove', still, { passive: false })
    document.body.style.setProperty('user-select', 'none')
    if (!touch.current) document.body.style.setProperty('cursor', 'grabbing')
    const held = edge.current
    let frame = 0
    const tick = () => {
      const { x, y } = point.current
      const direction = draggingRef.current?.calendar ? 0 : edgeAt(x, y)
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
  }, [pointing])

  // A day's whole list closes when the range moves on, and when an event
  // dragged out of it is let go: until then it is only out of sight, since a
  // finger's drag ends if what it went down on leaves the page.
  const first = days[0]
  const lifted = dragging !== null
  useEffect(() => {
    if (!lifted) setListed(null)
  }, [first, lifted])

  // A keyboard drag keeps focus on the chip as it moves, and gives it back
  // to the chip when it ends.
  const chipOf = (key: string) => {
    const chips = body.current?.querySelectorAll<HTMLElement>('[data-key]')
    for (const element of chips ?? []) {
      if (element.dataset.key === key) return element
    }
    return null
  }
  /** The line on a day that counts the events it has no room for, if any. */
  const moreOf = (day: string) =>
    body.current?.querySelector<HTMLElement>(
      `[data-day="${day}"] [data-more]`
    ) ?? null
  useEffect(() => {
    if (dragging?.keyboard) {
      ;(ghost.current ?? chipOf(dragging.event.key))?.focus()
    }
    if (!dragging && refocus.current) {
      const { key, day } = refocus.current
      refocus.current = null
      ;(chipOf(key) ?? moreOf(day))?.focus()
    }
  }, [dragging])

  /** Opens an event, closing the day's list it may have been chosen from. */
  const select = (key: string, element: HTMLElement) => {
    onSelect(key, listed?.cell ?? element)
    setListed(null)
  }

  /** The first day of an occurrence taken by its entry on `day`. */
  const firstDay = (item: CalendarEvent, day: string, bar: boolean) =>
    bar ? coveredDays(item, format.zonedDay).start : day

  const startMove = (
    event: React.PointerEvent,
    item: CalendarEvent,
    day: string,
    start: string
  ) => {
    if (item.readonly) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    point.current = { x: event.clientX, y: event.clientY, alt: event.altKey }
    touch.current = event.pointerType === 'touch'
    arming.current?.()
    arming.current = arm(event, (moved) => {
      if (moved)
        point.current = {
          x: moved.clientX,
          y: moved.clientY,
          alt: moved.altKey,
        }
      arming.current = null
      const fresh: Dragging = {
        event: item,
        day,
        from: day,
        start,
        copy: point.current.alt,
        keyboard: false,
      }
      draggingRef.current = fresh
      setDragging(fresh)
      update()
    })
  }

  /**
   * The arrow keys move a focused chip by a day or a week; Enter drops it
   * and Escape puts it back. The first arrow lifts the chip; until then
   * Enter opens it.
   */
  const keyed = (
    event: React.KeyboardEvent,
    item: CalendarEvent,
    day: string,
    start: string
  ) => {
    const current = draggingRef.current
    const own =
      current && current.keyboard && current.event.key === item.key
        ? current
        : null
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (own) finish()
      else select(item.key, event.currentTarget as HTMLElement)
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
    const rtl =
      typeof document !== 'undefined' && document.documentElement.dir === 'rtl'
    const shift =
      event.key === 'ArrowUp'
        ? -7
        : event.key === 'ArrowDown'
          ? 7
          : event.key === 'ArrowLeft'
            ? rtl
              ? 1
              : -1
            : rtl
              ? -1
              : 1
    const base = own ?? {
      event: item,
      day,
      from: day,
      start,
      copy: false,
      keyboard: true,
    }
    const next = addDays(base.day, shift)
    if (!days.includes(next)) onStep?.(shift < 0 ? -1 : 1)
    setDragging({ ...base, day: next })
  }

  // --- Dragging across empty cells to pick a new event's days ---

  const choose = (next: Choosing | null) => {
    choosingRef.current = next
    setChoosing(next)
  }

  /**
   * Arms a pick on an empty part of a cell: a mouse picks once it has moved,
   * a finger after the hold, so a click still creates on its one day and a
   * swipe still scrolls.
   */
  const startChoose = (event: React.PointerEvent, day: string) => {
    closing.current = listed !== null
    if (!onCreateRange || closing.current) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if ((event.target as Element).closest('button')) return
    touch.current = event.pointerType === 'touch'
    arming.current?.()
    arming.current = arm(event, (moved) => {
      arming.current = null
      const under = moved ? dayAt(moved.clientX, moved.clientY) : null
      choose({ anchor: day, day: under ?? day })
    })
  }

  const chosen = () => {
    const current = choosingRef.current
    if (!current) return
    choose(null)
    // The release is followed by a click on the cell under it, which would
    // create on that one day as well.
    swallow()
    const [first, last] = runEnds(current)
    if (first === last) onCreate(first)
    else onCreateRange?.(first, last)
  }
  const picking = useRef(chosen)
  picking.current = chosen

  const active = choosing !== null
  useEffect(() => {
    if (!active) return
    const move = (event: PointerEvent) => {
      const current = choosingRef.current
      const day = dayAt(event.clientX, event.clientY)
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
  }, [active])

  /** Whether a day falls in the run being picked. */
  const picked = (day: string) => {
    if (!choosing) return false
    const [first, last] = runEnds(choosing)
    return day >= first && day <= last
  }

  const weekdayNames = useMemo(
    () =>
      (rows[0] ?? []).map((day) =>
        format.formatWeekdayShort(new Date(format.timestampAt(day, 720) * 1000))
      ),
    [rows, format]
  )

  const dayName = (day: string) =>
    format.formatLongDate(new Date(format.timestampAt(day, 720) * 1000))

  /** The dragged occurrence, faded where it was while its copy is lifted. */
  const faded = (event: CalendarEvent) =>
    tentative !== null && dragging?.event.key === event.key && !dragging.copy

  /** Over already, or cancelled, and drawn quieter. */
  const over = (event: CalendarEvent) =>
    event.status === 'cancelled' ||
    finished(event, Date.now() / 1000, today, format.zonedDay)

  /** An event's start, in its own zone when it has one. */
  const clock = (event: CalendarEvent) =>
    format.formatClock(new Date(event.start * 1000), event.zone?.start)

  // The dot and the title, the title where an all-day bar's is, so a day's
  // titles line up; then under the title, aligned with it, the time, how it
  // repeats and whether it has a reminder.
  const chipContent = (event: CalendarEvent, lifted: boolean) => (
    <>
      <span className='flex min-w-0 items-center gap-1.5'>
        <EventDot event={event} />
        {lifted && dragging?.copy && (
          <Copy className='size-3 shrink-0' aria-label={t`Copy`} />
        )}
        <EventTitle
          event={event}
          className={cn('flex-1', lifted && 'font-medium')}
        />
      </span>
      <span className='text-muted-foreground flex items-center gap-1 ps-3.5 text-xs leading-4'>
        {!event.allday && <span className='shrink-0'>{clock(event)}</span>}
        {!lifted && <RepeatMark event={event} />}
        {!lifted && <AlarmMark event={event} />}
      </span>
    </>
  )

  /** Whether this is the lifted copy, drawn where it would land. */
  const carried = (event: CalendarEvent) =>
    dragging !== null && event.key === tentative?.key

  // Focus follows the lifted copy of a keyboard drag to the day it is on,
  // which is the one of its entries that takes the ghost reference.
  const ghostRef = (day: string) =>
    dragging && day === dragging.day ? ghost : undefined

  const chipButton = (event: CalendarEvent, day: string) =>
    dragging && carried(event) ? (
      <div
        key={event.key}
        ref={ghostRef(day)}
        tabIndex={-1}
        data-testid='ghost'
        onKeyDown={(pointer) =>
          keyed(pointer, dragging.event, dragging.from, dragging.start)
        }
        className='bg-surface-2 pointer-events-none flex w-full shrink-0 flex-col justify-center overflow-hidden rounded-md border px-2 text-start text-sm leading-5 shadow-md outline-none'
        style={{ height: `${CHIP - 2}px` }}
      >
        {chipContent(event, true)}
      </div>
    ) : (
      <button
        key={event.key}
        type='button'
        data-key={event.key}
        onPointerDown={(pointer) => {
          pointer.stopPropagation()
          startMove(pointer, event, day, day)
        }}
        onClick={(pointer) => {
          pointer.stopPropagation()
          select(event.key, pointer.currentTarget)
        }}
        onKeyDown={(pointer) => keyed(pointer, event, day, day)}
        title={tooltip(event)}
        className={cn(
          'hover:bg-hover flex w-full shrink-0 flex-col justify-center overflow-hidden rounded-md px-2 text-start text-sm leading-5',
          faded(event) ? 'opacity-40' : over(event) && 'opacity-60',
          event.readonly ? 'cursor-pointer' : 'cursor-grab',
          event.key === selected && 'bg-primary/10'
        )}
        style={{ height: `${CHIP - 2}px` }}
      >
        {chipContent(event, false)}
      </button>
    )

  // An all-day or multi-day occurrence, on one line in each day it covers;
  // a timed one says its start on its first day.
  const barButton = (event: CalendarEvent, day: string) => {
    const start = firstDay(event, day, true)
    return dragging && carried(event) ? (
      <div
        key={event.key}
        ref={ghostRef(day)}
        tabIndex={-1}
        data-testid='ghost'
        onKeyDown={(pointer) =>
          keyed(pointer, dragging.event, dragging.from, dragging.start)
        }
        className='bg-surface-2 pointer-events-none flex w-full shrink-0 items-center gap-1.5 overflow-hidden rounded-md border px-2 text-start text-sm shadow-md outline-none'
        style={{ height: `${BAR - 2}px` }}
      >
        <EventDot event={event} />
        {dragging.copy && (
          <Copy className='size-3 shrink-0' aria-label={t`Copy`} />
        )}
        <EventTitle event={event} className='flex-1 font-medium' />
      </div>
    ) : (
      <button
        key={event.key}
        type='button'
        data-key={event.key}
        onPointerDown={(pointer) => {
          pointer.stopPropagation()
          startMove(pointer, event, day, start)
        }}
        onClick={(pointer) => {
          pointer.stopPropagation()
          select(event.key, pointer.currentTarget)
        }}
        onKeyDown={(pointer) => keyed(pointer, event, day, start)}
        className={cn(
          'hover:bg-hover flex w-full shrink-0 items-center gap-1.5 overflow-hidden rounded-md px-2 text-start text-sm',
          faded(event) ? 'opacity-40' : over(event) && 'opacity-60',
          event.readonly ? 'cursor-pointer' : 'cursor-grab',
          event.key === selected && 'bg-primary/10'
        )}
        style={{ height: `${BAR - 2}px` }}
        title={tooltip(event)}
      >
        <EventDot event={event} />
        <EventTitle event={event} className='flex-1' />
        <EventMarks event={event} />
        {!event.allday && day === start && (
          <span className='text-muted-foreground shrink-0'>{clock(event)}</span>
        )}
      </button>
    )
  }

  /** A day's events in the groups it stacks from its top, none empty. */
  const groupsOf = (day: string) => {
    const list = lists.get(day)
    const carried = {
      name: 'carried',
      events: list?.carried ?? [],
      line: BAR,
      draw: barButton,
      band: true,
    }
    const bars = {
      name: 'bars',
      events: list?.bars ?? [],
      line: BAR,
      draw: barButton,
      band: true,
    }
    const chips = {
      name: 'chips',
      events: list?.chips ?? [],
      line: CHIP,
      draw: chipButton,
      band: false,
    }
    return (allday === 'last' ? [carried, chips, bars] : [bars, chips]).filter(
      (group) => group.events.length > 0
    )
  }

  /**
   * Whether a day draws an event however full it is: the lifted copy where
   * it would land, and the event it was lifted from, which holds a finger's
   * drag and takes the focus back from a keyboard's.
   */
  const held = (event: CalendarEvent, day: string) =>
    event.key === tentative?.key ||
    (day === dragging?.from && event.key === dragging.event.key)

  /**
   * A day's groups cut to the entries its cell has room for, and how many
   * that leaves out. A grid not yet laid out has no height to cut to.
   */
  const fitted = (day: string) => {
    const groups = groupsOf(day)
    const { shown, hidden } = fitEntries(
      groups.map((group) => ({
        count: group.events.length,
        line: group.line,
        held: group.events.filter((event) => held(event, day)).length,
      })),
      // No gap follows the last line.
      rowHeight > 0 ? rowHeight - header + GAP : Infinity,
      MORE
    )
    const cut = groups.map((group, index) => {
      let free =
        shown[index] - group.events.filter((event) => held(event, day)).length
      return {
        ...group,
        events: group.events.filter((event) => held(event, day) || free-- > 0),
      }
    })
    return { groups: cut.filter((group) => group.events.length > 0), hidden }
  }

  return (
    <div ref={root} className='flex h-full min-h-0 flex-col'>
      <div className='grid grid-cols-7 border-b'>
        {weekdayNames.map((name, index) => (
          <div
            key={index}
            className='text-muted-foreground py-1 text-center text-xs'
          >
            {name}
          </div>
        ))}
      </div>

      <div
        ref={body}
        data-testid='weeks'
        className={cn(
          'flex min-h-0 flex-1 flex-col',
          buffer > 0 && 'overflow-hidden'
        )}
      >
        {/* A scrolling grid draws its buffer beyond each end, out of sight
            and out of reach until the weeks move it into view. */}
        <div
          ref={track}
          className={cn(
            'flex flex-col',
            buffer > 0 ? 'shrink-0 will-change-transform' : 'min-h-0 flex-1'
          )}
        >
          {drawn.map((week, index) => (
            <div
              key={week[0]}
              data-week=''
              className={cn(
                'flex border-b',
                buffer > 0 ? 'shrink-0' : 'min-h-0 flex-1'
              )}
              style={buffer > 0 ? { height: `${rowHeight}px` } : undefined}
              inert={
                buffer > 0 && (index < buffer || index >= buffer + rows.length)
              }
            >
              <div className='grid flex-1 grid-cols-7'>
                {week.map((day, column) => {
                  const outside = month !== undefined && monthOf(day) !== month
                  const { groups, hidden } = fitted(day)
                  const landing =
                    dragging && !dragging.calendar && dragging.day === day
                      ? dragging
                      : null
                  // The middle day is in the ISO week most of the row is in,
                  // whichever day the week starts on.
                  const numeral =
                    weekNumbers && column === 0
                      ? weekNumber(week[Math.min(3, week.length - 1)])
                      : undefined
                  const noon = new Date(format.timestampAt(day, 720) * 1000)
                  return (
                    <div
                      key={day}
                      data-day={day}
                      className={cn(
                        'hover:bg-hover/40 flex min-h-0 cursor-pointer flex-col border-s first:border-s-0',
                        outside && 'bg-muted/30',
                        (landing || picked(day)) && 'bg-primary/10'
                      )}
                      onPointerDown={(pointer) => startChoose(pointer, day)}
                      onClick={(pointer) => {
                        // Anywhere in the cell but on an event or its number,
                        // unless the press only closed a day's list.
                        if (closing.current) closing.current = false
                        else if (!(pointer.target as Element).closest('button'))
                          onCreate(day)
                      }}
                    >
                      <div
                        className={cn(
                          'flex shrink-0 items-center justify-end px-1 py-px',
                          day === today && 'bg-primary text-primary-foreground'
                        )}
                      >
                        {/* The week number sits in the first day's corner,
                          opposite its date, taking no width of its own; a
                          month's first day names the month there too. */}
                        {day.endsWith('-01') ? (
                          <MonthStart
                            long={format.formatMonthName(noon)}
                            short={format.formatMonthShort(noon)}
                            week={numeral}
                            today={day === today}
                            outside={outside}
                          />
                        ) : (
                          numeral !== undefined && (
                            <WeekNumber
                              week={numeral}
                              today={day === today}
                              className='me-auto ps-0.5'
                            />
                          )
                        )}
                        <button
                          type='button'
                          onClick={() => onDay(day)}
                          className={cn(
                            'hover:bg-hover rounded-full px-1.5 text-sm/4.5',
                            outside && 'text-muted-foreground',
                            day === today &&
                              'text-primary-foreground hover:bg-primary-foreground/20 font-semibold'
                          )}
                        >
                          {format.formatDayNumber(noon)}
                        </button>
                      </div>
                      <div
                        data-events=''
                        className='flex min-h-0 flex-1 flex-col gap-[2px] overflow-hidden px-0.5 pt-1 pb-0.5'
                      >
                        {groups.map((group) => (
                          <div
                            key={group.name}
                            {...(group.band
                              ? { 'data-band': '' }
                              : { 'data-list': '' })}
                            className='flex shrink-0 flex-col gap-[2px]'
                          >
                            {group.events.map((event) =>
                              group.draw(event, day)
                            )}
                          </div>
                        ))}
                        {hidden > 0 && (
                          <button
                            type='button'
                            data-more=''
                            aria-haspopup='dialog'
                            aria-expanded={listed?.day === day}
                            onClick={(pointer) => {
                              const cell =
                                pointer.currentTarget.closest<HTMLElement>(
                                  '[data-day]'
                                )
                              setListed(
                                cell && listed?.day !== day
                                  ? { day, cell }
                                  : null
                              )
                            }}
                            className='text-muted-foreground hover:bg-hover w-full shrink-0 truncate rounded-md px-2 text-start text-xs/4.5'
                            style={{ height: `${MORE - GAP}px` }}
                          >
                            {more?.(hidden) ??
                              `+${format.formatNumber(hidden)}`}
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
      {/* Outside the cells, which would take a press in it for their own. */}
      {listed && (
        <Popover
          open
          onOpenChange={(open) => {
            if (!open) setListed(null)
          }}
        >
          <PopoverAnchor virtualRef={{ current: listed.cell }} />
          <PopoverContent
            align='start'
            aria-label={dayName(listed.day)}
            className={cn(
              'flex max-h-(--radix-popover-content-available-height) flex-col gap-1 p-2',
              lifted && 'invisible'
            )}
            collisionPadding={8}
            onEscapeKeyDown={() => moreOf(listed.day)?.focus()}
            onInteractOutside={(event) => {
              // The line that opened the list closes it by its own click.
              if (moreOf(listed.day)?.contains(event.target as Node))
                event.preventDefault()
            }}
          >
            <h2 className='shrink-0 px-2 text-sm font-semibold'>
              {dayName(listed.day)}
            </h2>
            <div className='flex min-h-0 flex-col gap-0.5 overflow-y-auto overscroll-contain'>
              {groupsOf(listed.day).flatMap((group) =>
                group.events
                  .filter((event) => event.key !== tentative?.key)
                  .map((event) => group.draw(event, listed.day))
              )}
            </div>
          </PopoverContent>
        </Popover>
      )}
      {dragging && !dragging.calendar && (
        <span className='sr-only' aria-live='polite'>
          {t`Moving to ${dayName(dragging.day)}`}
        </span>
      )}
    </div>
  )
}

function WeekNumber({
  week,
  today,
  probe,
  className,
}: {
  week: number
  today: boolean
  /** A hidden copy measured for width, which tests do not find. */
  probe?: boolean
  className?: string
}) {
  return (
    <span
      data-testid={probe ? undefined : 'week-number'}
      className={cn(
        // The day number's line height, so a browser that enlarges small
        // text cannot make this day's header taller than its neighbours'.
        'text-[0.6875rem] leading-4.5',
        today ? 'text-primary-foreground/80' : 'text-muted-foreground',
        className
      )}
    >
      {week}
    </span>
  )
}

/** One way to draw a month's start: its name, and the week number if any. */
interface Way {
  name: string
  week?: number
}

/**
 * A month's first day names the month at the start of its number's line, in
 * full where that fits and abbreviated where it does not. On a row's first
 * day the name follows the week number, which gives way where neither form
 * fits beside it; only where even the abbreviation alone is too wide is it
 * cut short.
 */
function MonthStart({
  long,
  short,
  week,
  today,
  outside,
}: {
  long: string
  short: string
  week?: number
  today: boolean
  outside: boolean
}) {
  const box = useRef<HTMLSpanElement>(null)
  // The fullest first.
  const ways = useMemo<Way[]>(() => {
    const names = short === long ? [long] : [long, short]
    const bare = names.map((name) => ({ name }))
    if (week === undefined) return bare
    return [...names.map((name) => ({ name, week })), ...bare]
  }, [long, short, week])
  const [chosen, setChosen] = useState(0)

  // Each way is drawn hidden at its natural width, and the first that fits
  // the room left beside the day number is shown.
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const probes = [...element.querySelectorAll<HTMLElement>('[data-probe]')]
    const measure = () => {
      const room = element.getBoundingClientRect().width
      const fits = probes.findIndex(
        (probe) => probe.getBoundingClientRect().width <= room
      )
      setChosen(fits < 0 ? probes.length - 1 : fits)
    }
    measure()
    // The copies as well as the room, so a font that arrives late counts.
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    for (const probe of probes) observer.observe(probe)
    return () => observer.disconnect()
  }, [ways])

  const line = (way: Way, probe: boolean) => (
    <>
      {way.week !== undefined && (
        <WeekNumber
          week={way.week}
          today={today}
          probe={probe}
          className='shrink-0'
        />
      )}
      <span
        data-testid={probe ? undefined : 'month-name'}
        className={cn(
          // The day number's line height, as the week number's.
          'text-xs/4.5 font-medium',
          !probe && 'min-w-0 truncate',
          outside && 'text-muted-foreground',
          today && 'text-primary-foreground'
        )}
      >
        {way.name}
      </span>
    </>
  )

  return (
    <span
      ref={box}
      className='relative flex min-w-0 flex-1 items-center gap-1 overflow-hidden ps-0.5'
    >
      {ways.map((way, index) => (
        <span
          key={index}
          data-probe=''
          aria-hidden
          className='invisible absolute start-0 top-0 flex w-max items-center gap-1 ps-0.5 whitespace-nowrap'
        >
          {line(way, true)}
        </span>
      ))}
      {line(ways[Math.min(chosen, ways.length - 1)], false)}
    </span>
  )
}

function EventMarks({ event }: { event: CalendarEvent }) {
  // Beside the time on one line: a reminder, then how it repeats.
  return (
    <>
      <AlarmMark event={event} />
      <RepeatMark event={event} />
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

function RepeatMark({ event }: { event: CalendarEvent }) {
  const { t } = useLingui()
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
