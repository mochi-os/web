// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { I18nProvider } from '@lingui/react'
import { i18n } from '@lingui/core'
import { addDays } from './layout'
import { MonthGrid } from './month-grid'
import type { CalendarEvent } from './types'

// The user's zone; the provider's default is UTC.
let zone: string | undefined

vi.mock('../../context/locale-provider', async (importOriginal) => {
  const original =
    await importOriginal<typeof import('../../context/locale-provider')>()
  return {
    ...original,
    useLocale: () => {
      const value = original.useLocale()
      return zone
        ? { ...value, locale: { ...value.locale, timezone: zone } }
        : value
    },
  }
})

afterEach(() => {
  zone = undefined
})

const WEEK = [
  '2026-09-21',
  '2026-09-22',
  '2026-09-23',
  '2026-09-24',
  '2026-09-25',
  '2026-09-26',
  '2026-09-27',
]

function show(today: string) {
  const { container } = render(
    <I18nProvider i18n={i18n}>
      <MonthGrid
        days={WEEK}
        month={9}
        events={[]}
        today={today}
        onSelect={vi.fn()}
        onCreate={vi.fn()}
        onMove={vi.fn()}
        onDay={vi.fn()}
      />
    </I18nProvider>
  )
  return container
}

const cell = (container: HTMLElement, day: string) =>
  container.querySelector(`[data-day="${day}"]`) as HTMLElement

describe('MonthGrid', () => {
  it("puts today's number inside a band in the primary colour across its cell", () => {
    const today = cell(show('2026-09-22'), '2026-09-22')
    const number = today.querySelector('button') as HTMLElement
    const band = number.parentElement as HTMLElement
    expect(band.classList.contains('bg-primary')).toBe(true)
    expect(band.classList.contains('text-primary-foreground')).toBe(true)
    expect(number.classList.contains('bg-primary')).toBe(false)
  })

  it('draws no band on any other day', () => {
    const container = show('2026-09-22')
    for (const day of WEEK.filter((other) => other !== '2026-09-22')) {
      expect(cell(container, day).querySelector('.bg-primary')).toBeNull()
    }
  })
})

describe('MonthGrid all-day placement', () => {
  it('draws an all-day occurrence on its own date, not on the days its instants fall', () => {
    // Expanded by a server nine hours ahead of this browser's UTC: the instants
    // begin on the 21st here, but the occurrence is the 22nd, one day long.
    const start = Date.UTC(2026, 8, 21, 15) / 1000
    render(
      <I18nProvider i18n={i18n}>
        <MonthGrid
          days={WEEK}
          month={9}
          events={[
            {
              key: 'laundry',
              title: 'Laundry',
              colour: '#60a5fa',
              start,
              finish: start + 86400,
              allday: true,
              date: '2026-09-22',
            },
          ]}
          today='2026-09-22'
          onSelect={vi.fn()}
          onCreate={vi.fn()}
          onMove={vi.fn()}
          onDay={vi.fn()}
        />
      </I18nProvider>
    )
    const bars = screen.getAllByRole('button', { name: /Laundry/ })
    // Tuesday the 22nd alone.
    expect(bars).toHaveLength(1)
    expect(bars[0].closest('[data-day]')!.getAttribute('data-day')).toBe(
      '2026-09-22'
    )
  })
})

describe('MonthGrid wheel', () => {
  function grid(onStep: (direction: number) => void) {
    const { container } = render(
      <I18nProvider i18n={i18n}>
        <MonthGrid
          days={WEEK}
          month={9}
          events={[]}
          today='2026-09-22'
          onSelect={vi.fn()}
          onCreate={vi.fn()}
          onMove={vi.fn()}
          onDay={vi.fn()}
          onStep={onStep}
        />
      </I18nProvider>
    )
    return container.firstChild as HTMLElement
  }

  it('steps forward on a wheel notch down', () => {
    const onStep = vi.fn()
    fireEvent.wheel(grid(onStep), { deltaY: 100 })
    expect(onStep).toHaveBeenCalledWith(1)
  })

  it('steps back on a wheel notch up', () => {
    const onStep = vi.fn()
    fireEvent.wheel(grid(onStep), { deltaY: -100 })
    expect(onStep).toHaveBeenCalledWith(-1)
  })

  it('does not step on a delta under the threshold', () => {
    const onStep = vi.fn()
    fireEvent.wheel(grid(onStep), { deltaY: 5 })
    expect(onStep).not.toHaveBeenCalled()
  })
})

describe('MonthGrid scrolling', () => {
  /** Four weeks from a Monday. */
  const weeks = (from: string) =>
    Array.from({ length: 28 }, (_, index) => addDays(from, index))
  let tall: { mockRestore: () => void }

  beforeEach(() => {
    // Four weeks in 600 pixels: 150 a week.
    tall = vi
      .spyOn(Element.prototype, 'clientHeight', 'get')
      .mockImplementation(function (this: Element) {
        return (this as HTMLElement).dataset?.testid === 'weeks' ? 600 : 0
      })
  })

  afterEach(() => tall.mockRestore())

  function grid(from: string, onStep = vi.fn()) {
    const element = (start: string, buffer = 2) => (
      <I18nProvider i18n={i18n}>
        <MonthGrid
          days={weeks(start)}
          events={[]}
          today='2026-09-22'
          buffer={buffer}
          onSelect={vi.fn()}
          onCreate={vi.fn()}
          onMove={vi.fn()}
          onDay={vi.fn()}
          onStep={onStep}
        />
      </I18nProvider>
    )
    const { container, rerender } = render(element(from))
    const weeksBox = container.querySelector('[data-testid="weeks"]')!
    const track = weeksBox.firstElementChild as HTMLElement
    return {
      onStep,
      track,
      rows: () => [...track.children] as HTMLElement[],
      roll: (...deltas: number[]) => {
        for (const deltaY of deltas) fireEvent.wheel(weeksBox, { deltaY })
      },
      move: (start: string) => rerender(element(start)),
      page: (start: string) => rerender(element(start, 0)),
    }
  }

  it('draws two weeks beyond each end, out of reach until they are scrolled to', () => {
    const { rows, track } = grid('2026-09-21')
    expect(
      rows().map((row) =>
        row.querySelector('[data-day]')!.getAttribute('data-day')
      )
    ).toEqual([
      '2026-09-07',
      '2026-09-14',
      '2026-09-21',
      '2026-09-28',
      '2026-10-05',
      '2026-10-12',
      '2026-10-19',
      '2026-10-26',
    ])
    expect(rows().map((row) => row.hasAttribute('inert'))).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
      true,
      true,
    ])
    expect(rows()[2].style.height).toBe('150px')
    // The first shown week at the top.
    expect(track.style.transform).toBe('translateY(-300px)')
  })

  it("moves the weeks as far as a trackpad's deltas, stepping once most of a week has passed", () => {
    const { roll, track, onStep } = grid('2026-09-21')
    roll(10, 20, 30, 20)
    expect(track.style.transform).toBe('translateY(-380px)')
    expect(onStep).not.toHaveBeenCalled()
    roll(10)
    expect(onStep).toHaveBeenCalledExactlyOnceWith(1)
    // Still one step until the range has moved.
    roll(10)
    expect(onStep).toHaveBeenCalledTimes(1)
    expect(track.style.transform).toBe('translateY(-400px)')
  })

  it('keeps the weeks where they are drawn when the range steps on under them', () => {
    const { roll, track, move, onStep } = grid('2026-09-21')
    roll(10, 20, 30, 20, 10, 10)
    move('2026-09-28')
    // 100 past the old first week is 50 short of the new one.
    expect(track.style.transform).toBe('translateY(-250px)')
    roll(30, 30, 30, 20)
    expect(onStep).toHaveBeenLastCalledWith(1)
  })

  it('starts afresh on a range it did not step to', () => {
    const { roll, track, move } = grid('2026-09-21')
    roll(10, 20, 30)
    move('2027-01-04')
    expect(track.style.transform).toBe('translateY(-300px)')
  })

  it('leaves no week moved when it becomes a grid that pages', () => {
    const { track, page } = grid('2026-09-21')
    page('2026-08-31')
    expect(track.style.transform).toBe('')
  })

  it('scrolls back as well as forward', () => {
    const { roll, track, onStep } = grid('2026-09-21')
    roll(-10, -20, -30, -30)
    expect(track.style.transform).toBe('translateY(-210px)')
    expect(onStep).toHaveBeenCalledExactlyOnceWith(-1)
  })
})

describe('MonthGrid event appearance', () => {
  const at = (day: number, hour: number) => Date.UTC(2026, 8, day, hour) / 1000
  const events = [
    {
      key: 'standup',
      title: 'Standup',
      colour: '#60a5fa',
      start: at(23, 9),
      finish: at(23, 10),
      allday: false,
    },
    {
      key: 'weekly',
      title: 'Weekly',
      colour: '#a855f7',
      start: at(24, 11),
      finish: at(24, 12),
      allday: false,
      recurring: true,
      alarm: true,
    },
    {
      key: 'earlier',
      title: 'Earlier',
      colour: '#f97316',
      start: at(21, 9),
      finish: at(21, 10),
      allday: false,
    },
    {
      key: 'holiday',
      title: 'Holiday',
      colour: '#22c55e',
      start: at(24, 0),
      finish: at(25, 0),
      allday: true,
      date: '2026-09-24',
    },
  ]

  function draw() {
    vi.useFakeTimers({
      now: new Date(Date.UTC(2026, 8, 22, 12)),
      toFake: ['Date'],
    })
    const { container } = render(
      <I18nProvider i18n={i18n}>
        <MonthGrid
          days={WEEK}
          month={9}
          events={events}
          today='2026-09-22'
          onSelect={vi.fn()}
          onCreate={vi.fn()}
          onMove={vi.fn()}
          onDay={vi.fn()}
        />
      </I18nProvider>
    )
    vi.useRealTimers()
    return (key: string) =>
      container.querySelector(`[data-key="${key}"]`) as HTMLElement
  }

  it('reads a timed event as its dot and title, with its time on a line under the title', () => {
    const chip = draw()('standup')
    const [first, second] = Array.from(chip.children) as HTMLElement[]
    const dot = first.firstElementChild as HTMLElement
    expect(dot.getAttribute('aria-hidden')).toBe('true')
    expect(dot.classList.contains('rounded-full')).toBe(true)
    expect(dot.style.backgroundColor).toBe('rgb(96, 165, 250)')
    expect(first.textContent).toBe('Standup')
    // The title sits after its dot as an all-day bar's does, so a day's
    // titles line up; the time sits under the title, not the dot.
    expect(first.classList.contains('gap-1.5')).toBe(true)
    expect(second.textContent).toMatch(/^\d{1,2}:\d{2}/)
    expect(second.classList.contains('ps-3.5')).toBe(true)
    expect(chip.style.borderInlineStartColor).toBe('')
    expect(chip.style.backgroundColor).toBe('')
  })

  it('draws an all-day event as its dot and its title, with no time', () => {
    const bar = draw()('holiday')
    // No fill: the grey card is for the week's timed blocks only.
    expect(bar.className).not.toMatch(/(^|\s)bg-/)
    expect([...bar.classList].some((name) => name.startsWith('border'))).toBe(
      false
    )
    expect((bar.firstElementChild as HTMLElement).style.backgroundColor).toBe(
      'rgb(34, 197, 94)'
    )
    expect(bar.textContent).toBe('Holiday')
    expect(bar.style.borderInlineStartColor).toBe('')
  })

  it('draws an event that is over quieter than one still to come', () => {
    const find = draw()
    expect(find('earlier').classList.contains('opacity-60')).toBe(true)
    expect(find('standup').classList.contains('opacity-60')).toBe(false)
  })

  it('puts the time, then the repeat mark, then the reminder under the title', () => {
    const chip = draw()('weekly')
    expect((chip.children[0] as HTMLElement).textContent).toBe('Weekly')
    const second = chip.children[1] as HTMLElement
    const parts = Array.from(second.children) as HTMLElement[]
    expect(parts[0].textContent).toMatch(/^\d{1,2}:\d{2}/)
    expect(parts[1].getAttribute('aria-label')).toBe('Repeats')
    expect(parts[2].getAttribute('aria-label')).toBe('Reminder')
  })

  it('shows no reminder mark on an event without one', () => {
    const find = draw()
    expect(find('standup').querySelector('[aria-label="Reminder"]')).toBeNull()
  })
})

describe('MonthGrid full days', () => {
  const day = '2026-09-23'
  const at = (hour: number) => Date.UTC(2026, 8, 23, hour) / 1000
  // Eight timed events on the 23rd, 40 pixels each.
  const busy = Array.from({ length: 8 }, (_, index) => ({
    key: `busy${index}`,
    title: `Busy ${index}`,
    colour: '#60a5fa',
    start: at(8 + index),
    finish: at(8 + index) + 1800,
    allday: false,
  }))

  /** Draws the week in a row `height` pixels tall, 25 of them not for events. */
  function draw(events: CalendarEvent[] = busy, height = 150) {
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(
      function (this: Element) {
        return (this as HTMLElement).dataset?.testid === 'weeks' ? height : 0
      }
    )
    const calls = {
      onSelect: vi.fn(),
      onCreate: vi.fn(),
      onDay: vi.fn(),
      onStep: vi.fn(),
    }
    const grid = (days: string[]) => (
      <I18nProvider i18n={i18n}>
        <MonthGrid
          days={days}
          month={9}
          events={events}
          today='2026-09-22'
          more={(count) => `+${count} more`}
          onCreateRange={vi.fn()}
          onMove={vi.fn()}
          {...calls}
        />
      </I18nProvider>
    )
    const { container, rerender } = render(grid(WEEK))
    return {
      container,
      page: () => rerender(grid(WEEK.map((each) => addDays(each, 7)))),
      ...calls,
    }
  }

  const keys = (element: Element) =>
    [...element.querySelectorAll<HTMLElement>('[data-key]')].map(
      (entry) => entry.dataset.key
    )
  const line = () => screen.queryByRole('button', { name: /more/ })
  const open = () => {
    fireEvent.click(line()!)
    return screen.getByRole('dialog')
  }
  /** A whole press and release, as a mouse makes it. */
  const press = (element: Element) => {
    fireEvent.pointerDown(element, { pointerType: 'mouse', button: 0 })
    fireEvent.pointerUp(element, { pointerType: 'mouse', button: 0 })
    fireEvent.click(element)
  }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('draws the events that fit whole and counts the rest', () => {
    const { container } = draw()
    // 125 pixels, less 20 for the count, hold two.
    expect(keys(cell(container, day))).toEqual(['busy0', 'busy1'])
    expect(line()!.textContent).toBe('+6 more')
    expect(cell(container, day).contains(line())).toBe(true)
  })

  it('counts nothing on a day whose events just fit', () => {
    const { container } = draw(busy.slice(0, 3), 145)
    expect(keys(cell(container, day))).toHaveLength(3)
    expect(line()).toBeNull()
    cleanup()
    const short = draw(busy.slice(0, 3), 144)
    expect(keys(cell(short.container, day))).toHaveLength(2)
    expect(line()!.textContent).toBe('+1 more')
  })

  it('leaves out of its room what the theme makes of the day numbers', () => {
    // Three events fit 145 pixels but for a header drawn five pixels taller.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element) {
        const { dataset } = this as HTMLElement
        const height =
          dataset?.week !== undefined
            ? 145
            : dataset?.events !== undefined
              ? 113
              : 0
        return { height } as DOMRect
      }
    )
    const { container } = draw(busy.slice(0, 3), 145)
    expect(keys(cell(container, day))).toHaveLength(2)
    expect(line()!.textContent).toBe('+1 more')
  })

  it('counts alone where the grid is given no words for it', () => {
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(150)
    render(
      <I18nProvider i18n={i18n}>
        <MonthGrid
          days={WEEK}
          events={busy}
          today={day}
          onSelect={vi.fn()}
          onCreate={vi.fn()}
          onMove={vi.fn()}
          onDay={vi.fn()}
        />
      </I18nProvider>
    )
    expect(screen.getByRole('button', { name: '+6' })).toBeTruthy()
  })

  it('lists the whole day, named by its date, without leaving the view', () => {
    const { onDay } = draw()
    const list = open()
    expect(list.getAttribute('aria-label')).toMatch(/23/)
    expect(keys(list)).toEqual(busy.map((event) => event.key))
    expect(line()!.getAttribute('aria-expanded')).toBe('true')
    expect(onDay).not.toHaveBeenCalled()
  })

  it('opens an event chosen from the list and closes the list', () => {
    const { container, onSelect, onCreate } = draw()
    fireEvent.click(open().querySelector('[data-key="busy7"]')!)
    expect(onSelect).toHaveBeenCalledWith('busy7', cell(container, day))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onCreate).not.toHaveBeenCalled()
  })

  it('pages under the wheel over a full day, and not over its list', () => {
    const { container, onStep } = draw()
    fireEvent.wheel(cell(container, day).querySelector('[data-key]')!, {
      deltaY: 100,
    })
    expect(onStep).toHaveBeenCalledWith(1)
    onStep.mockClear()
    fireEvent.wheel(open().querySelector('[data-key]')!, { deltaY: 100 })
    expect(onStep).not.toHaveBeenCalled()
  })

  it('closes the list by its line, by Escape and when the range moves on', () => {
    const { page } = draw()
    open()
    press(line()!)
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.keyDown(open(), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(line())
    open()
    page()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('creates nothing with the press that closes the list, and something with the next', async () => {
    const { container, onCreate } = draw()
    open()
    // The list hears presses outside it from the next task on.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    press(cell(container, '2026-09-25'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onCreate).not.toHaveBeenCalled()
    press(cell(container, '2026-09-25'))
    expect(onCreate).toHaveBeenCalledWith('2026-09-25')
  })

  it('opens the day from its number', () => {
    const { onDay } = draw()
    fireEvent.click(screen.getByRole('button', { name: '23' }))
    expect(onDay).toHaveBeenCalledWith(day)
  })

  it("creates an event from the empty space below a day's events", () => {
    const { container, onCreate } = draw(busy.slice(0, 1), 600)
    fireEvent.click(
      cell(container, day).querySelector('[data-list]')!.parentElement!
    )
    expect(onCreate).toHaveBeenCalledWith(day)
  })
})

describe('MonthGrid day stacking', () => {
  const day = (date: number, hour: number) =>
    Date.UTC(2026, 8, date, hour) / 1000
  // All-day events on the 23rd, one line each.
  const holidays = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      key: `holiday${index}`,
      title: `Holiday ${index}`,
      colour: '#22c55e',
      start: day(23, 0),
      finish: day(24, 0),
      allday: true,
      date: '2026-09-23',
    }))
  const timed = (key: string, date: number, hour: number) => ({
    key,
    title: key,
    colour: '#60a5fa',
    start: day(date, hour),
    finish: day(date, hour + 1),
    allday: false,
  })

  /** Draws one week in a row `height` pixels tall. */
  function draw(
    events: CalendarEvent[],
    height = 600,
    allday?: 'first' | 'last',
    onStep = vi.fn()
  ) {
    const tall = vi
      .spyOn(Element.prototype, 'clientHeight', 'get')
      .mockImplementation(function (this: Element) {
        return (this as HTMLElement).dataset?.testid === 'weeks' ? height : 0
      })
    const { container } = render(
      <I18nProvider i18n={i18n}>
        <MonthGrid
          days={WEEK}
          month={9}
          events={events}
          today='2026-09-22'
          allday={allday}
          onSelect={vi.fn()}
          onCreate={vi.fn()}
          onMove={vi.fn()}
          onDay={vi.fn()}
          onStep={onStep}
        />
      </I18nProvider>
    )
    tall.mockRestore()
    return { container, onStep }
  }

  /** A day's groups, top to bottom, each as the keys it lists. */
  const groups = (container: HTMLElement, date: string) =>
    [...cell(container, date).querySelectorAll('[data-band], [data-list]')].map(
      (group) =>
        [...group.querySelectorAll('[data-key]')].map(
          (entry) => (entry as HTMLElement).dataset.key
        )
    )
  const band = (container: HTMLElement, date: string) =>
    cell(container, date).querySelector('[data-band]') as HTMLElement
  const list = (container: HTMLElement, date: string) =>
    cell(container, date).querySelector('[data-list]') as HTMLElement

  it("starts a day's timed events at its top, whatever the week's other days hold", () => {
    const { container } = draw([...holidays(3), timed('standup', 24, 9)])
    expect(groups(container, '2026-09-24')).toEqual([['standup']])
    expect(band(container, '2026-09-24')).toBeNull()
    // Nothing in the day sits above its list.
    expect(list(container, '2026-09-24').previousElementSibling).toBeNull()
    expect(list(container, '2026-09-24').style.top).toBe('')
  })

  it('draws a multi-day event on every day it covers, a timed one saying its start on its first day', () => {
    const retreat = {
      key: 'retreat',
      title: 'Retreat',
      colour: '#16a34a',
      start: day(22, 0),
      finish: day(25, 0),
      allday: true,
      date: '2026-09-22',
    }
    const flight = {
      ...timed('flight', 25, 22),
      finish: day(26, 6),
    }
    const { container } = draw([retreat, flight])
    for (const date of ['2026-09-22', '2026-09-23', '2026-09-24'])
      expect(groups(container, date)).toEqual([['retreat']])
    expect(groups(container, '2026-09-21')).toEqual([])
    expect(groups(container, '2026-09-25')).toEqual([['flight']])
    expect(band(container, '2026-09-25').textContent).toMatch(/22:00/)
    expect(groups(container, '2026-09-26')).toEqual([['flight']])
    expect(band(container, '2026-09-26').textContent).not.toMatch(/\d\d:\d\d/)
  })

  it('puts all-day events above the timed ones, or below them when asked', () => {
    const day23 = [...holidays(1), timed('standup', 23, 9)]
    expect(groups(draw(day23).container, '2026-09-23')).toEqual([
      ['holiday0'],
      ['standup'],
    ])
    cleanup()
    expect(groups(draw(day23, 600, 'last').container, '2026-09-23')).toEqual([
      ['standup'],
      ['holiday0'],
    ])
  })

  it('runs each group by start, all-day first at the same start, then by title', () => {
    const late = { ...timed('flight', 22, 20), finish: day(23, 6) }
    // Timed over midnight, starting when the holidays do, and named so that
    // only its being timed puts it after them.
    const overnight = {
      ...timed('night', 23, 0),
      title: 'Arrival',
      finish: day(24, 2),
    }
    const { container } = draw([
      timed('b', 23, 9),
      timed('a', 23, 9),
      timed('early', 23, 7),
      overnight,
      ...holidays(2).reverse(),
      late,
    ])
    expect(groups(container, '2026-09-23')).toEqual([
      ['flight', 'holiday0', 'holiday1', 'night'],
      ['early', 'a', 'b'],
    ])
  })

  it('leads with what carries over from an earlier day, though an all-day start is earlier', () => {
    zone = 'America/Los_Angeles'
    // A birthday starts at midnight in UTC, 17:00 the evening before here,
    // after an overnight event that began at 20:00.
    const birthday = {
      key: 'birthday',
      title: 'Birthday',
      colour: '#f97316',
      start: day(23, 0),
      finish: day(24, 0),
      allday: true,
      date: '2026-09-23',
    }
    // Named to follow the birthday, so only its earlier day puts it first.
    const overnight = { ...timed('overnight', 23, 3), finish: day(23, 9) }
    const { container } = draw([birthday, overnight])
    expect(groups(container, '2026-09-23')).toEqual([['overnight', 'birthday']])
  })

  it('leads with what carries over from an earlier day with the all-day events last', () => {
    const retreat = {
      key: 'retreat',
      title: 'Retreat',
      colour: '#16a34a',
      start: day(22, 0),
      finish: day(25, 0),
      allday: true,
      date: '2026-09-22',
    }
    const flight = { ...timed('flight', 22, 20), finish: day(23, 6) }
    const events = [timed('standup', 23, 9), ...holidays(1), flight, retreat]
    expect(groups(draw(events).container, '2026-09-23')).toEqual([
      ['retreat', 'flight', 'holiday0'],
      ['standup'],
    ])
    cleanup()
    const { container } = draw(events, 600, 'last')
    expect(groups(container, '2026-09-23')).toEqual([
      ['retreat', 'flight'],
      ['standup'],
      ['holiday0'],
    ])
    // On the day they begin they go with the rest, all-day first.
    expect(groups(container, '2026-09-22')).toEqual([['retreat', 'flight']])
  })

  it('keeps one of every group in view, then fills the day from its top', () => {
    const long = (key: string) => ({
      key,
      title: key,
      colour: '#16a34a',
      start: day(22, 0),
      finish: day(24, 0),
      allday: true,
      date: '2026-09-22',
    })
    const events = [
      long('long0'),
      long('long1'),
      timed('a', 23, 9),
      timed('b', 23, 10),
      timed('c', 23, 11),
      ...holidays(1),
    ]
    // 155 pixels less 20 for the count: one of each takes 96, and the second
    // carried line 28 of the 39 left.
    expect(groups(draw(events, 180, 'last').container, '2026-09-23')).toEqual([
      ['long0', 'long1'],
      ['a'],
      ['holiday0'],
    ])
    expect(screen.getByRole('button', { name: '+2' })).toBeTruthy()
  })

  it('keeps a timed event in view beneath more all-day ones than fit', () => {
    const { container } = draw([...holidays(4), timed('standup', 23, 9)], 150)
    // 125 pixels less 20 for the count and 40 for the timed one.
    expect(groups(container, '2026-09-23')).toEqual([
      ['holiday0', 'holiday1'],
      ['standup'],
    ])
  })

  it('draws a whole day where there is room for it', () => {
    const { container } = draw([...holidays(3), timed('standup', 23, 9)], 600)
    expect(groups(container, '2026-09-23')).toEqual([
      ['holiday0', 'holiday1', 'holiday2'],
      ['standup'],
    ])
    expect(
      cell(container, '2026-09-23').querySelector('[data-more]')
    ).toBeNull()
  })

  it('only counts where there is no room for one event', () => {
    const { container } = draw([...holidays(3), timed('standup', 23, 9)], 60)
    expect(groups(container, '2026-09-23')).toEqual([])
    expect(screen.getByRole('button', { name: '+4' })).toBeTruthy()
  })
})

describe('MonthGrid event states', () => {
  const at = (day: number, hour: number) => Date.UTC(2026, 8, day, hour) / 1000
  const events: CalendarEvent[] = [
    {
      key: 'called',
      title: 'Called off',
      colour: '#60a5fa',
      start: at(23, 9),
      finish: at(23, 10),
      allday: false,
      status: 'cancelled',
    },
    {
      key: 'maybe',
      title: 'Maybe',
      colour: '#a855f7',
      start: at(24, 11),
      finish: at(24, 12),
      allday: false,
      status: 'tentative',
    },
    {
      key: 'blank',
      title: '',
      colour: '#f97316',
      start: at(25, 9),
      finish: at(25, 10),
      allday: false,
    },
    {
      key: 'offsite',
      title: 'Offsite',
      colour: '#22c55e',
      start: at(24, 0),
      finish: at(25, 0),
      allday: true,
      date: '2026-09-24',
      status: 'tentative',
    },
  ]

  function draw(selected?: string) {
    vi.useFakeTimers({
      now: new Date(Date.UTC(2026, 8, 22, 12)),
      toFake: ['Date'],
    })
    const { container } = render(
      <I18nProvider i18n={i18n}>
        <MonthGrid
          days={WEEK}
          month={9}
          events={events}
          today='2026-09-22'
          selected={selected}
          onSelect={vi.fn()}
          onCreate={vi.fn()}
          onMove={vi.fn()}
          onDay={vi.fn()}
        />
      </I18nProvider>
    )
    vi.useRealTimers()
    return (key: string) =>
      container.querySelector(`[data-key="${key}"]`) as HTMLElement
  }

  const dot = (element: HTMLElement) =>
    element.querySelector('[aria-hidden].rounded-full') as HTMLElement

  it('strikes through and quietens a cancelled event', () => {
    const chip = draw()('called')
    expect(
      screen.getByText('Called off').classList.contains('line-through')
    ).toBe(true)
    expect(chip.classList.contains('opacity-60')).toBe(true)
  })

  it('draws a tentative event with a ring for its dot, a bar with no outline', () => {
    const find = draw()
    expect(dot(find('maybe')).style.borderColor).toBe('rgb(168, 85, 247)')
    expect(dot(find('maybe')).style.backgroundColor).toBe('')
    expect(dot(find('offsite')).style.borderColor).toBe('rgb(34, 197, 94)')
    expect(
      [...find('offsite').classList].some((name) => name.startsWith('border'))
    ).toBe(false)
    expect(dot(find('called')).style.backgroundColor).toBe('rgb(96, 165, 250)')
  })

  it('names an event with no title, quietly', () => {
    draw()
    const title = screen.getByText('(No title)')
    expect(title.classList.contains('text-muted-foreground')).toBe(true)
  })

  it('tints the open event, chip or bar', () => {
    let find = draw('maybe')
    expect(find('maybe').classList.contains('bg-primary/10')).toBe(true)
    expect(find('called').classList.contains('bg-primary/10')).toBe(false)
    cleanup()
    find = draw('offsite')
    expect(find('offsite').classList.contains('bg-primary/10')).toBe(true)
    expect(
      [...find('offsite').classList].some((name) => name.startsWith('border'))
    ).toBe(false)
  })
})

describe('MonthGrid week numbers', () => {
  const week = (first: string, today = '2026-10-07') => {
    const days = Array.from({ length: 7 }, (_, index) => {
      const day = new Date(`${first}T00:00:00Z`)
      day.setUTCDate(day.getUTCDate() + index)
      return day.toISOString().slice(0, 10)
    })
    render(
      <I18nProvider i18n={i18n}>
        <MonthGrid
          days={days}
          month={10}
          events={[]}
          today={today}
          weekNumbers
          onSelect={vi.fn()}
          onCreate={vi.fn()}
          onMove={vi.fn()}
          onDay={vi.fn()}
        />
      </I18nProvider>
    )
    return screen.getByTestId('week-number')
  }
  const label = (first: string) => week(first).textContent

  afterEach(cleanup)

  it('names the ISO week most of a Sunday-first row is in', () => {
    // Sunday 4 to Saturday 10 October: Monday on is week 41.
    expect(label('2026-10-04')).toBe('41')
  })

  it('names the ISO week most of a Saturday-first row is in', () => {
    expect(label('2026-10-03')).toBe('41')
  })

  it('names a Monday-first row by its own week, as before', () => {
    expect(label('2026-10-05')).toBe('41')
  })

  it("sits in the corner of the row's first day, before its date", () => {
    const number = week('2026-10-05')
    const day = number.closest('[data-day]')
    expect(day?.getAttribute('data-day')).toBe('2026-10-05')
    expect(number.nextElementSibling?.textContent).toBe('5')
  })

  it('takes no column of its own beside the days or the weekday names', () => {
    week('2026-10-05')
    const weeks = screen.getByTestId('weeks')
    // A row, within the track that holds the rows, holds the seven days
    // alone, and so does the header above.
    const row = weeks.firstElementChild?.firstElementChild
    expect(row?.childElementCount).toBe(1)
    expect(row?.firstElementChild?.childElementCount).toBe(7)
    expect(weeks.previousElementSibling?.childElementCount).toBe(7)
  })

  it("reads on today's coloured header when the first day is today", () => {
    const number = week('2026-10-05', '2026-10-05')
    expect(number.classList.contains('text-muted-foreground')).toBe(false)
    expect(number.classList.contains('text-primary-foreground/80')).toBe(true)
  })
})

describe('MonthGrid month names', () => {
  const days = (first: string, count = 7) =>
    Array.from({ length: count }, (_, index) => {
      const day = new Date(`${first}T00:00:00Z`)
      day.setUTCDate(day.getUTCDate() + index)
      return day.toISOString().slice(0, 10)
    })
  const draw = (
    first: string,
    { month, today = '2026-10-07', count = 7 } = {} as {
      month?: number
      today?: string
      count?: number
    }
  ) =>
    render(
      <I18nProvider i18n={i18n}>
        <MonthGrid
          days={days(first, count)}
          month={month}
          events={[]}
          today={today}
          weekNumbers
          onSelect={vi.fn()}
          onCreate={vi.fn()}
          onMove={vi.fn()}
          onDay={vi.fn()}
        />
      </I18nProvider>
    ).container
  const named = () =>
    screen
      .queryAllByTestId('month-name')
      .map((name) => [
        name.closest('[data-day]')?.getAttribute('data-day'),
        name.textContent,
      ])

  // Each hidden copy is six pixels a character wide, and the room beside the
  // day number is `room`.
  const spies: { mockRestore: () => void }[] = []
  const room = (width: number) =>
    spies.push(
      vi
        .spyOn(Element.prototype, 'getBoundingClientRect')
        .mockImplementation(function (this: Element) {
          if (this.hasAttribute('data-probe'))
            return { width: (this.textContent ?? '').length * 6 } as DOMRect
          if (this.firstElementChild?.hasAttribute('data-probe'))
            return { width } as DOMRect
          return { width: 0, top: 0, bottom: 0 } as DOMRect
        })
    )

  beforeEach(() => {
    i18n.load('en', {})
    i18n.activate('en')
  })
  afterEach(() => {
    cleanup()
    for (const spy of spies.splice(0)) spy.mockRestore()
  })

  it('names the month on its first day alone, in the multiweek view too', () => {
    draw('2026-09-28', { count: 42 })
    expect(named()).toEqual([
      ['2026-10-01', 'October'],
      ['2026-11-01', 'November'],
    ])
  })

  it('sits at the start of the line, opposite the day number', () => {
    const container = draw('2026-09-28', { month: 10 })
    const name = screen.getByTestId('month-name')
    const header = cell(container, '2026-10-01').firstElementChild
    expect(header?.firstElementChild?.contains(name)).toBe(true)
    expect(header?.lastElementChild?.textContent).toBe('1')
  })

  it("keeps the day number's line height beside it, so no day's header is taller than another's", () => {
    // A browser with a minimum font size enlarges the small text; a line
    // height of its own would then grow with it and push that day's events
    // below its neighbours'.
    draw('2025-09-01', { month: 9 })
    const number = screen.getByTestId('week-number')
    const name = screen.getByTestId('month-name')
    const date = number.closest('[data-day]')!.querySelector('button')!
    expect(date.classList.contains('text-sm/4.5')).toBe(true)
    expect(number.classList.contains('leading-4.5')).toBe(true)
    expect(name.classList.contains('text-xs/4.5')).toBe(true)
  })

  it("follows the week number on a row's first day", () => {
    draw('2025-09-01', { month: 9 })
    const number = screen.getByTestId('week-number')
    expect(number.textContent).toBe('36')
    expect(number.nextElementSibling).toBe(screen.getByTestId('month-name'))
    expect(screen.getByTestId('month-name').textContent).toBe('September')
  })

  it('is abbreviated where the full name does not fit', () => {
    room(40)
    draw('2026-09-28', { month: 10 })
    expect(named()).toEqual([['2026-10-01', 'Oct']])
  })

  it('keeps the week number while the abbreviation fits beside it', () => {
    // "36September" is 66 wide, "36Sep" 30.
    room(60)
    draw('2025-09-01', { month: 9 })
    expect(screen.getByTestId('week-number').textContent).toBe('36')
    expect(screen.getByTestId('month-name').textContent).toBe('Sep')
  })

  it('takes the week number away where neither form fits beside it', () => {
    room(25)
    draw('2025-09-01', { month: 9 })
    expect(screen.queryByTestId('week-number')).toBeNull()
    expect(screen.getByTestId('month-name').textContent).toBe('Sep')
  })

  it('is cut short only where even the abbreviation alone does not fit', () => {
    room(10)
    draw('2025-09-01', { month: 9 })
    const name = screen.getByTestId('month-name')
    expect(name.textContent).toBe('Sep')
    expect(name.classList.contains('truncate')).toBe(true)
    expect(screen.queryByTestId('week-number')).toBeNull()
  })

  it("is muted outside the month, and reads on today's coloured header", () => {
    draw('2026-10-26', { month: 10 })
    expect(
      screen
        .getByTestId('month-name')
        .classList.contains('text-muted-foreground')
    ).toBe(true)
    cleanup()
    draw('2026-10-26', { month: 10, today: '2026-11-01' })
    const name = screen.getByTestId('month-name')
    expect(name.classList.contains('text-primary-foreground')).toBe(true)
    expect(name.classList.contains('text-muted-foreground')).toBe(false)
  })
})
