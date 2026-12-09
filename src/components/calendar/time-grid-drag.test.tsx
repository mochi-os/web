// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { I18nProvider } from '@lingui/react'
import { i18n } from '@lingui/core'
import { TimeGrid } from './time-grid'
import { PAGE_HOLD_MS, TOUCH_HOLD_MS } from './gesture'
import type { CalendarEvent, EventMove } from './types'

const WEEK = [
  '2026-09-21',
  '2026-09-22',
  '2026-09-23',
  '2026-09-24',
  '2026-09-25',
  '2026-09-26',
  '2026-09-27',
]

// The user's zone in tests is UTC, so a day's minutes map straight to instants.
const at = (day: string, minutes: number) =>
  Date.UTC(2026, 8, Number(day.slice(8)), 0, minutes) / 1000

// The columns start 56px in for the gutter and 100px down, below the band;
// each of the seven days is 100px wide and an hour is 80px tall.
const LEFT = 56
const TOP = 100
const x = (day: string) => LEFT + WEEK.indexOf(day) * 100 + 50
const y = (minutes: number) => TOP + (minutes / 60) * 80

const rect = (left: number, top: number, width: number, height: number) =>
  ({
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
  }) as DOMRect

const meeting: CalendarEvent = {
  key: 'e1',
  title: 'Standup',
  colour: '#2563eb',
  start: at('2026-09-22', 540),
  finish: at('2026-09-22', 600),
  allday: false,
}

const party: CalendarEvent = {
  key: 'e2',
  title: 'Party',
  colour: '#16a34a',
  start: at('2026-09-24', 0),
  finish: at('2026-09-25', 0),
  allday: true,
  date: '2026-09-24',
}

const pointer = (
  pointerType: 'mouse' | 'touch',
  clientX: number,
  clientY: number,
  rest: Record<string, unknown> = {}
) => ({ pointerId: 1, pointerType, clientX, clientY, button: 0, ...rest })

let frames: FrameRequestCallback[] = []
const frame = () => {
  const due = frames
  frames = []
  act(() => {
    for (const callback of due) callback(0)
  })
}

function show(
  events: CalendarEvent[],
  props: Partial<Parameters<typeof TimeGrid>[0]> = {}
) {
  const onMove = vi.fn<(move: EventMove) => void>()
  const onSelect = vi.fn()
  const onCreate = vi.fn()
  const onStep = vi.fn()
  render(
    <I18nProvider i18n={i18n}>
      <TimeGrid
        days={WEEK}
        events={events}
        duration={60}
        hours={{ start: 8, finish: 17 }}
        workdays={[1, 2, 3, 4, 5]}
        today='2026-09-21'
        onSelect={onSelect}
        onCreate={onCreate}
        onMove={onMove}
        onDay={vi.fn()}
        onStep={onStep}
        {...props}
      />
    </I18nProvider>
  )
  return { onMove, onSelect, onCreate, onStep }
}

const block = (title: string) =>
  screen
    .getAllByText(title)
    .map((element) => element.closest('[data-key]'))
    .find(Boolean) as HTMLElement
const ghost = () => screen.queryByTestId('ghost')

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  frames = []
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.push(callback)
    return frames.length
  })
  vi.stubGlobal('cancelAnimationFrame', () => {})
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLElement) {
      switch (this.dataset.testid) {
        case 'scroller':
          return rect(0, TOP, 756, 600)
        case 'hours':
          return rect(LEFT, TOP, 700, 1920)
        case 'band':
          return rect(LEFT, 60, 700, 32)
        default:
          return rect(0, 0, 756, 700)
      }
    }
  )
})

afterEach(() => {
  // A drop leaves a one-shot click swallower on a zero timer; run it out so
  // it cannot eat the next test's first click.
  vi.runOnlyPendingTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('TimeGrid dragging with a mouse', () => {
  it('moves a block once the mouse has travelled, in snapped steps, and writes the new span', () => {
    const { onMove, onSelect } = show([meeting])
    const target = block('Standup')
    fireEvent.pointerDown(target, pointer('mouse', x('2026-09-22'), y(540)))
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-22'), y(540) + 3))
    expect(ghost()).toBeNull()
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-22'), y(570)))
    expect(ghost()).not.toBeNull()
    // The dragged block reads the time it would land on, not where it was,
    // on the line above its title as a block at rest does.
    expect(ghost()!.children[0].textContent).toMatch(/09:30 to 10:30/)
    expect(ghost()!.children[1].textContent).toBe('Standup')
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-22'), y(570)))
    expect(onMove).toHaveBeenCalledWith({
      key: 'e1',
      start: at('2026-09-22', 570),
      finish: at('2026-09-22', 630),
      reading: { day: '2026-09-22', minutes: 570 },
      copy: false,
    })
    expect(ghost()).toBeNull()
    // The click the browser fires after the drop does not open the block.
    fireEvent.click(target)
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('carries a block to another day', () => {
    const { onMove } = show([meeting])
    fireEvent.pointerDown(
      block('Standup'),
      pointer('mouse', x('2026-09-22'), y(540))
    )
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-24'), y(540)))
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-24'), y(540)))
    expect(onMove).toHaveBeenCalledWith({
      key: 'e1',
      start: at('2026-09-24', 540),
      finish: at('2026-09-24', 600),
      reading: { day: '2026-09-24', minutes: 540 },
      copy: false,
    })
  })

  it('opens a block that was clicked without moving, and writes nothing', () => {
    const { onMove, onSelect } = show([meeting])
    const target = block('Standup')
    fireEvent.pointerDown(target, pointer('mouse', x('2026-09-22'), y(540)))
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-22'), y(540)))
    fireEvent.click(target)
    expect(onMove).not.toHaveBeenCalled()
    expect(onSelect).toHaveBeenCalledWith('e1', target)
  })

  it('drags the end of a block to change when it finishes', () => {
    const { onMove } = show([meeting])
    const handle = block('Standup').querySelector(
      '[role="presentation"]'
    ) as HTMLElement
    fireEvent.pointerDown(handle, pointer('mouse', x('2026-09-22'), y(599)))
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-22'), y(630)))
    expect(ghost()!.textContent).toMatch(/09:00 to 10:30/)
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-22'), y(630)))
    expect(onMove).toHaveBeenCalledWith({
      key: 'e1',
      start: at('2026-09-22', 540),
      finish: at('2026-09-22', 630),
    })
  })

  it('creates an event over a dragged span, and of the default length on a click', () => {
    const { onCreate } = show([])
    const column = screen.getByTestId('hours').children[1] as HTMLElement
    fireEvent.pointerDown(column, pointer('mouse', x('2026-09-22'), y(600)))
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-22'), y(600)))
    expect(onCreate).toHaveBeenLastCalledWith(
      at('2026-09-22', 600),
      at('2026-09-22', 660)
    )
    fireEvent.pointerDown(column, pointer('mouse', x('2026-09-22'), y(600)))
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-22'), y(720)))
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-22'), y(720)))
    expect(onCreate).toHaveBeenLastCalledWith(
      at('2026-09-22', 600),
      at('2026-09-22', 720)
    )
  })

  it('leaves a read-only block where it is', () => {
    const { onMove } = show([{ ...meeting, readonly: true }])
    fireEvent.pointerDown(
      block('Standup'),
      pointer('mouse', x('2026-09-22'), y(540))
    )
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-22'), y(600)))
    expect(ghost()).toBeNull()
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-22'), y(600)))
    expect(onMove).not.toHaveBeenCalled()
  })

  it('puts a block back on Escape', () => {
    const { onMove } = show([meeting])
    fireEvent.pointerDown(
      block('Standup'),
      pointer('mouse', x('2026-09-22'), y(540))
    )
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-22'), y(600)))
    expect(ghost()).not.toBeNull()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(ghost()).toBeNull()
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-22'), y(600)))
    expect(onMove).not.toHaveBeenCalled()
  })
})

describe('TimeGrid dragging with a finger', () => {
  it('scrolls, not drags, when the finger moves before the hold', () => {
    const { onMove } = show([meeting])
    fireEvent.pointerDown(
      block('Standup'),
      pointer('touch', x('2026-09-22'), y(540))
    )
    fireEvent.pointerMove(
      window,
      pointer('touch', x('2026-09-22'), y(540) + 15)
    )
    act(() => {
      vi.advanceTimersByTime(TOUCH_HOLD_MS)
    })
    expect(ghost()).toBeNull()
    fireEvent.pointerMove(window, pointer('touch', x('2026-09-22'), y(600)))
    fireEvent.pointerUp(window, pointer('touch', x('2026-09-22'), y(600)))
    expect(onMove).not.toHaveBeenCalled()
  })

  it('lifts the block after the hold and drops it where the finger goes', () => {
    const { onMove } = show([meeting])
    fireEvent.pointerDown(
      block('Standup'),
      pointer('touch', x('2026-09-22'), y(540))
    )
    act(() => {
      vi.advanceTimersByTime(TOUCH_HOLD_MS)
    })
    expect(ghost()).not.toBeNull()
    fireEvent.pointerMove(window, pointer('touch', x('2026-09-23'), y(600)))
    fireEvent.pointerUp(window, pointer('touch', x('2026-09-23'), y(600)))
    expect(onMove).toHaveBeenCalledWith({
      key: 'e1',
      start: at('2026-09-23', 600),
      finish: at('2026-09-23', 660),
      reading: { day: '2026-09-23', minutes: 600 },
      copy: false,
    })
  })
})

describe('TimeGrid dragging between the band and the grid', () => {
  it('makes a timed block all-day when it lands in the band', () => {
    const { onMove } = show([meeting])
    fireEvent.pointerDown(
      block('Standup'),
      pointer('mouse', x('2026-09-22'), y(540))
    )
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-23'), 50))
    expect(ghost()!.textContent).toMatch(/Standup/)
    // One day wide, in Wednesday's column of the band.
    expect(ghost()!.style.width).toMatch(/^calc\(14\.28\d*% - 2px\)$/)
    expect(ghost()!.style.insetInlineStart).toMatch(/^28\.57\d*%$/)
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-23'), 50))
    expect(onMove).toHaveBeenCalledWith({
      key: 'e1',
      start: at('2026-09-23', 0),
      finish: at('2026-09-24', 0),
      allday: true,
      copy: false,
    })
  })

  it('spans as many days in the band as a timed block covered', () => {
    const overnight: CalendarEvent = {
      key: 'e5',
      title: 'Overnight',
      colour: '#2563eb',
      start: at('2026-09-22', 1320),
      finish: at('2026-09-23', 120),
      allday: false,
    }
    show([overnight])
    fireEvent.pointerDown(
      block('Overnight'),
      pointer('mouse', x('2026-09-22'), y(1320))
    )
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-24'), 50))
    expect(ghost()!.style.width).toMatch(/^calc\(28\.57\d*% - 2px\)$/)
    expect(ghost()!.style.insetInlineStart).toMatch(/^42\.85\d*%$/)
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-24'), 50))
  })

  it('gives an all-day bar the default length at the time it lands on in the grid', () => {
    const { onMove } = show([party])
    fireEvent.pointerDown(block('Party'), pointer('mouse', x('2026-09-24'), 50))
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-22'), y(540)))
    expect(ghost()!.textContent).toMatch(/09:00 to 10:00/)
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-22'), y(540)))
    expect(onMove).toHaveBeenCalledWith({
      key: 'e2',
      start: at('2026-09-22', 540),
      finish: at('2026-09-22', 600),
      reading: { day: '2026-09-22', minutes: 540 },
      copy: false,
    })
  })

  it('lays a bar out over every day it covers where it would land', () => {
    const retreat: CalendarEvent = {
      key: 'e3',
      title: 'Retreat',
      colour: '#16a34a',
      start: at('2026-09-24', 0),
      finish: at('2026-09-26', 0),
      allday: true,
      date: '2026-09-24',
    }
    const { onMove } = show([retreat])
    fireEvent.pointerDown(
      block('Retreat'),
      pointer('mouse', x('2026-09-24'), 50)
    )
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-26'), 50))
    const lifted = ghost()!
    // Two days from Saturday, in the band's own layout.
    expect(lifted.style.insetInlineStart).toMatch(/^71\.42\d*%$/)
    expect(lifted.style.width).toMatch(/^calc\(28\.57\d*% - 2px\)$/)
    expect(lifted.textContent).toBe('Retreat')
    expect(block('Retreat').classList.contains('opacity-40')).toBe(true)
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-26'), 50))
    expect(onMove).toHaveBeenCalledWith({
      key: 'e3',
      start: at('2026-09-26', 0),
      finish: at('2026-09-27', 0),
      allday: true,
      copy: false,
    })
  })

  it('draws no lifted copy and fades nothing while a bar has not left its day', () => {
    show([party])
    fireEvent.pointerDown(block('Party'), pointer('mouse', x('2026-09-24'), 50))
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-24') + 12, 52))
    expect(ghost()).toBeNull()
    expect(block('Party').classList.contains('opacity-40')).toBe(false)
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-24') + 12, 52))
  })

  it('moves an all-day bar to another day within the band', () => {
    const { onMove } = show([party])
    fireEvent.pointerDown(block('Party'), pointer('mouse', x('2026-09-24'), 50))
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-26'), 50))
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-26'), 50))
    expect(onMove).toHaveBeenCalledWith({
      key: 'e2',
      start: at('2026-09-26', 0),
      finish: at('2026-09-27', 0),
      allday: true,
      copy: false,
    })
  })

  const retreat: CalendarEvent = {
    key: 'e3',
    title: 'Retreat',
    colour: '#16a34a',
    start: at('2026-09-24', 0),
    finish: at('2026-09-26', 0),
    allday: true,
    date: '2026-09-24',
  }

  it('leaves a bar held by a later day where it is while the pointer stays on that day', () => {
    const { onMove } = show([retreat])
    fireEvent.pointerDown(
      block('Retreat'),
      pointer('mouse', x('2026-09-25'), 50)
    )
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-25') + 12, 52))
    expect(ghost()).toBeNull()
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-25') + 12, 52))
    expect(onMove).not.toHaveBeenCalled()
  })

  it('moves a bar held by a later day by as many days as the pointer goes', () => {
    const { onMove } = show([retreat])
    fireEvent.pointerDown(
      block('Retreat'),
      pointer('mouse', x('2026-09-25'), 50)
    )
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-26'), 50))
    // One day on: Friday and Saturday, not Saturday and Sunday.
    const lifted = ghost()!
    expect(lifted.style.insetInlineStart).toMatch(/^57\.14\d*%$/)
    expect(lifted.style.width).toMatch(/^calc\(28\.57\d*% - 2px\)$/)
    expect(document.querySelector('[aria-live]')!.textContent).toContain('25')
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-26'), 50))
    expect(onMove).toHaveBeenCalledWith({
      key: 'e3',
      start: at('2026-09-25', 0),
      finish: at('2026-09-26', 0),
      allday: true,
      copy: false,
    })
  })

  it('moves a bar that began before the days shown by the days the pointer goes', () => {
    const trip: CalendarEvent = {
      key: 'e4',
      title: 'Trip',
      colour: '#16a34a',
      start: at('2026-09-19', 0),
      finish: at('2026-09-23', 0),
      allday: true,
      date: '2026-09-19',
    }
    const { onMove } = show([trip])
    fireEvent.pointerDown(block('Trip'), pointer('mouse', x('2026-09-21'), 50))
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-21') + 12, 52))
    expect(ghost()).toBeNull()
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-22'), 50))
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-22'), 50))
    expect(onMove).toHaveBeenCalledWith({
      key: 'e4',
      start: at('2026-09-20', 0),
      finish: at('2026-09-21', 0),
      allday: true,
      copy: false,
    })
  })
})

describe("TimeGrid moving an occurrence crossing midnight by a later day's block", () => {
  // 22:00 on Tuesday to 02:00 on Wednesday: a block on each day, the second
  // running from 00:00.
  const overnight: CalendarEvent = {
    key: 'e6',
    title: 'Night shift',
    colour: '#2563eb',
    start: at('2026-09-22', 1320),
    finish: at('2026-09-23', 120),
    allday: false,
  }
  const blocks = () =>
    [
      ...screen.getByTestId('hours').querySelectorAll('[data-key="e6"]'),
    ] as HTMLElement[]

  it('moves the occurrence by as much as the block was moved, from its own start', () => {
    const { onMove } = show([overnight])
    const [, second] = blocks()
    fireEvent.pointerDown(second, pointer('mouse', x('2026-09-23'), y(60)))
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-23'), y(120)))
    expect(ghost()!.textContent).toMatch(/23:00 to 03:00/)
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-23'), y(120)))
    expect(onMove).toHaveBeenCalledWith({
      key: 'e6',
      start: at('2026-09-22', 1380),
      finish: at('2026-09-23', 180),
      reading: { day: '2026-09-22', minutes: 1380 },
      copy: false,
    })
  })

  it('moves the occurrence a day sideways by its later block, keeping its times', () => {
    const { onMove } = show([overnight])
    const [, second] = blocks()
    fireEvent.pointerDown(second, pointer('mouse', x('2026-09-23'), y(60)))
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-24'), y(60)))
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-24'), y(60)))
    expect(onMove).toHaveBeenCalledWith({
      key: 'e6',
      start: at('2026-09-23', 1320),
      finish: at('2026-09-24', 120),
      reading: { day: '2026-09-23', minutes: 1320 },
      copy: false,
    })
  })

  it('resizes from the last day alone, keeping the occurrence own start', () => {
    const { onMove } = show([overnight])
    const [first, second] = blocks()
    expect(first.querySelector('[role="presentation"]')).toBeNull()
    const handle = second.querySelector('[role="presentation"]') as HTMLElement
    fireEvent.pointerDown(handle, pointer('mouse', x('2026-09-23'), y(119)))
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-23'), y(180)))
    expect(ghost()!.textContent).toMatch(/22:00 to 03:00/)
    // The block on the first day stays while the last day's is resized.
    expect(blocks()).toHaveLength(1)
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-23'), y(180)))
    expect(onMove).toHaveBeenCalledWith({
      key: 'e6',
      start: at('2026-09-22', 1320),
      finish: at('2026-09-23', 180),
    })
  })

  it('moves the occurrence by a step from its later block with the arrows', () => {
    const { onMove } = show([overnight])
    const [, second] = blocks()
    fireEvent.keyDown(second, { key: 'ArrowDown' })
    expect(ghost()!.textContent).toMatch(/22:15 to 02:15/)
    fireEvent.keyDown(ghost()!, { key: 'Enter' })
    expect(onMove).toHaveBeenCalledWith({
      key: 'e6',
      start: at('2026-09-22', 1335),
      finish: at('2026-09-23', 135),
      reading: { day: '2026-09-22', minutes: 1335 },
      copy: false,
    })
  })

  it('moves the occurrence earlier by a step from its later block with Up', () => {
    const { onMove } = show([overnight])
    const [, second] = blocks()
    fireEvent.keyDown(second, { key: 'ArrowUp' })
    expect(ghost()!.textContent).toMatch(/21:45 to 01:45/)
    // Drawn from the top of the day, as much of it as is still on the day.
    expect(ghost()!.style.top).toBe('0px')
    expect(ghost()!.style.height).toBe(`${(105 / 60) * 80 - 1}px`)
    fireEvent.keyDown(ghost()!, { key: 'Enter' })
    expect(onMove).toHaveBeenCalledWith({
      key: 'e6',
      start: at('2026-09-22', 1305),
      finish: at('2026-09-23', 105),
      reading: { day: '2026-09-22', minutes: 1305 },
      copy: false,
    })
  })

  describe('one starting just after midnight and running into the next day', () => {
    // 00:30 on Tuesday to 01:00 on Wednesday.
    const long: CalendarEvent = {
      ...overnight,
      start: at('2026-09-22', 30),
      finish: at('2026-09-23', 60),
    }

    it('lifts into the band by Up from its later block only once it starts at 00:00', () => {
      const { onMove } = show([long])
      const [, second] = blocks()
      fireEvent.keyDown(second, { key: 'ArrowUp' })
      fireEvent.keyDown(ghost()!, { key: 'ArrowUp' })
      expect(ghost()!.textContent).toMatch(/00:00 to 00:30/)
      fireEvent.keyDown(ghost()!, { key: 'ArrowUp' })
      fireEvent.keyDown(ghost()!, { key: 'Enter' })
      expect(onMove).toHaveBeenCalledWith({
        key: 'e6',
        start: at('2026-09-22', 0),
        finish: at('2026-09-23', 0),
        allday: true,
        copy: false,
      })
    })

    it('comes down from the band to start at the first working hour', () => {
      const { onMove } = show([long])
      const [, second] = blocks()
      for (let step = 0; step < 3; step++)
        fireEvent.keyDown(ghost() ?? second, { key: 'ArrowUp' })
      fireEvent.keyDown(ghost()!, { key: 'ArrowDown' })
      fireEvent.keyDown(ghost()!, { key: 'Enter' })
      expect(onMove).toHaveBeenCalledWith({
        key: 'e6',
        start: at('2026-09-22', 480),
        finish: at('2026-09-23', 510),
        reading: { day: '2026-09-22', minutes: 480 },
        copy: false,
      })
    })
  })

  it('moves the end with Shift and the arrows from the last day alone', () => {
    const { onMove } = show([overnight])
    const [first, second] = blocks()
    fireEvent.keyDown(first, { key: 'ArrowDown', shiftKey: true })
    expect(ghost()).toBeNull()
    fireEvent.keyDown(second, { key: 'ArrowDown', shiftKey: true })
    expect(ghost()!.textContent).toMatch(/22:00 to 02:15/)
    fireEvent.keyDown(ghost()!, { key: 'Enter' })
    expect(onMove).toHaveBeenCalledWith({
      key: 'e6',
      start: at('2026-09-22', 1320),
      finish: at('2026-09-23', 135),
    })
  })

  it('makes the occurrence all-day from its own first day when its later block lands in the band', () => {
    const { onMove } = show([overnight])
    const [, second] = blocks()
    fireEvent.pointerDown(second, pointer('mouse', x('2026-09-23'), y(60)))
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-23'), 50))
    // Two days wide from Tuesday's column.
    expect(ghost()!.style.width).toMatch(/^calc\(28\.57\d*% - 2px\)$/)
    expect(ghost()!.style.insetInlineStart).toMatch(/^14\.28\d*%$/)
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-23'), 50))
    expect(onMove).toHaveBeenCalledWith({
      key: 'e6',
      start: at('2026-09-22', 0),
      finish: at('2026-09-23', 0),
      allday: true,
      copy: false,
    })
  })

  it('tells a screen reader the day the occurrence would begin on', () => {
    show([overnight])
    const [, second] = blocks()
    fireEvent.keyDown(second, { key: 'ArrowDown' })
    const live = document.querySelector('[aria-live="polite"]')!
    expect(live.textContent).toContain('Tuesday')
    expect(live.textContent).not.toContain('Wednesday')
    expect(live.textContent).toMatch(/22:15 to 02:15/)
  })
})

describe('TimeGrid copying and dropping elsewhere', () => {
  it('copies rather than moves while Alt is held, and says so on the block', () => {
    const { onMove } = show([meeting])
    fireEvent.pointerDown(
      block('Standup'),
      pointer('mouse', x('2026-09-22'), y(540))
    )
    fireEvent.pointerMove(
      window,
      pointer('mouse', x('2026-09-22'), y(600), { altKey: true })
    )
    expect(ghost()!.querySelector('[aria-label="Copy"]')).not.toBeNull()
    // The original stays whole: it is not going anywhere.
    expect(block('Standup').classList.contains('opacity-40')).toBe(false)
    fireEvent.pointerUp(
      window,
      pointer('mouse', x('2026-09-22'), y(600), { altKey: true })
    )
    expect(onMove).toHaveBeenCalledWith({
      key: 'e1',
      start: at('2026-09-22', 600),
      finish: at('2026-09-22', 660),
      reading: { day: '2026-09-22', minutes: 600 },
      copy: true,
    })
  })

  it('moves a block to the calendar whose row it is dropped on, keeping its span', () => {
    const row = document.createElement('div')
    row.dataset.drop = 'cal-2'
    document.body.appendChild(row)
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: (px: number) => (px < 0 ? row : null),
    })
    try {
      const { onMove } = show([meeting])
      fireEvent.pointerDown(
        block('Standup'),
        pointer('mouse', x('2026-09-22'), y(540))
      )
      fireEvent.pointerMove(window, pointer('mouse', -20, 300))
      expect(row.hasAttribute('data-over')).toBe(true)
      fireEvent.pointerUp(window, pointer('mouse', -20, 300))
      expect(row.hasAttribute('data-over')).toBe(false)
      expect(onMove).toHaveBeenCalledWith({
        key: 'e1',
        start: meeting.start,
        finish: meeting.finish,
        calendar: 'cal-2',
        copy: false,
      })
    } finally {
      row.remove()
      delete (document as { elementFromPoint?: unknown }).elementFromPoint
    }
  })
})

describe('TimeGrid dropping on a time the clocks skip', () => {
  it('gives the reading of the row a block is dropped on, which names the instant an hour later does', () => {
    // 09:00 in New York on 10 March 2024, when its clocks go from 02:00 to
    // 03:00, dropped on the 02:30 row: 07:30Z, as 03:30 is.
    const YORK = 'America/New_York'
    const days = Array.from({ length: 7 }, (_, index) => `2024-03-1${index}`)
    const at = (text: string) => Date.parse(text) / 1000
    const shift: CalendarEvent = {
      key: 'e7',
      title: 'Shift',
      colour: '#2563eb',
      start: at('2024-03-10T13:00:00Z'),
      finish: at('2024-03-10T14:00:00Z'),
      allday: false,
      zone: { start: YORK, finish: YORK },
    }
    const { onMove } = show([shift], { days, today: '2024-03-10' })
    const column = LEFT + 50
    fireEvent.pointerDown(block('Shift'), pointer('mouse', column, y(540)))
    fireEvent.pointerMove(window, pointer('mouse', column, y(150)))
    fireEvent.pointerUp(window, pointer('mouse', column, y(150)))
    expect(onMove).toHaveBeenCalledWith({
      key: 'e7',
      start: at('2024-03-10T07:30:00Z'),
      finish: at('2024-03-10T08:30:00Z'),
      reading: { day: '2024-03-10', minutes: 150, zone: YORK },
      copy: false,
    })
  })

  it("names no zone for the reading of a block placed on the user's clock", () => {
    const { onMove } = show([meeting])
    const column = x('2026-09-22')
    fireEvent.pointerDown(block('Standup'), pointer('mouse', column, y(540)))
    fireEvent.pointerMove(window, pointer('mouse', column, y(600)))
    fireEvent.pointerUp(window, pointer('mouse', column, y(600)))
    expect(onMove.mock.lastCall?.[0].reading).toEqual({
      day: '2026-09-22',
      minutes: 600,
    })
  })
})

describe('TimeGrid resting at an edge', () => {
  it('turns the page after a hold at the side, and again for each hold it stays', () => {
    const { onStep } = show([meeting])
    fireEvent.pointerDown(
      block('Standup'),
      pointer('mouse', x('2026-09-22'), y(540))
    )
    fireEvent.pointerMove(window, pointer('mouse', LEFT + 4, y(300)))
    frame()
    expect(onStep).not.toHaveBeenCalled()
    act(() => {
      vi.advanceTimersByTime(PAGE_HOLD_MS)
    })
    frame()
    expect(onStep).toHaveBeenCalledTimes(1)
    expect(onStep).toHaveBeenLastCalledWith(-1)
    frame()
    expect(onStep).toHaveBeenCalledTimes(1)
    act(() => {
      vi.advanceTimersByTime(PAGE_HOLD_MS)
    })
    frame()
    expect(onStep).toHaveBeenCalledTimes(2)
    // Away from the edge the count starts over.
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-24'), y(300)))
    frame()
    act(() => {
      vi.advanceTimersByTime(PAGE_HOLD_MS)
    })
    frame()
    expect(onStep).toHaveBeenCalledTimes(2)
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-24'), y(300)))
  })

  it('scrolls the day while the pointer rests near the bottom', () => {
    show([meeting])
    const scroller = screen.getByTestId('scroller')
    scroller.scrollTop = 0
    fireEvent.pointerDown(
      block('Standup'),
      pointer('mouse', x('2026-09-22'), y(540))
    )
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-22'), TOP + 590))
    frame()
    frame()
    expect(scroller.scrollTop).toBeGreaterThan(0)
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-22'), TOP + 590))
  })
})

describe('TimeGrid keyboard', () => {
  it('moves a focused block by a step with the arrows, drops it on Enter', () => {
    const { onMove } = show([meeting])
    const target = block('Standup')
    target.focus()
    fireEvent.keyDown(target, { key: 'ArrowDown' })
    expect(ghost()!.textContent).toMatch(/09:15 to 10:15/)
    expect(document.activeElement).toBe(ghost())
    fireEvent.keyDown(ghost()!, { key: 'ArrowRight' })
    fireEvent.keyDown(ghost()!, { key: 'Enter' })
    expect(onMove).toHaveBeenCalledWith({
      key: 'e1',
      start: at('2026-09-23', 555),
      finish: at('2026-09-23', 615),
      reading: { day: '2026-09-23', minutes: 555 },
      copy: false,
    })
    expect(ghost()).toBeNull()
  })

  it('puts a lifted block back on Escape', () => {
    const { onMove } = show([meeting])
    const target = block('Standup')
    fireEvent.keyDown(target, { key: 'ArrowUp' })
    expect(ghost()).not.toBeNull()
    fireEvent.keyDown(ghost()!, { key: 'Escape' })
    expect(ghost()).toBeNull()
    expect(onMove).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(block('Standup'))
  })

  it('moves the end with Shift and the arrows', () => {
    const { onMove } = show([meeting])
    const target = block('Standup')
    fireEvent.keyDown(target, { key: 'ArrowDown', shiftKey: true })
    expect(ghost()!.textContent).toMatch(/09:00 to 10:15/)
    fireEvent.keyDown(ghost()!, { key: 'Enter' })
    expect(onMove).toHaveBeenCalledWith({
      key: 'e1',
      start: at('2026-09-22', 540),
      finish: at('2026-09-22', 615),
    })
  })

  it('opens a block on Enter when nothing was lifted', () => {
    const { onMove, onSelect } = show([meeting])
    const target = block('Standup')
    fireEvent.keyDown(target, { key: 'Enter' })
    expect(onSelect).toHaveBeenCalledWith('e1', target)
    expect(onMove).not.toHaveBeenCalled()
  })

  it('asks for the next page when the arrows leave the shown days', () => {
    const { onStep } = show([meeting])
    fireEvent.keyDown(block('Standup'), { key: 'ArrowLeft' })
    expect(onStep).not.toHaveBeenCalled()
    fireEvent.keyDown(ghost()!, { key: 'ArrowLeft' })
    expect(onStep).toHaveBeenCalledWith(-1)
  })
})

describe('TimeGrid picking days in the all-day band', () => {
  const band = () => screen.getByTestId('band')
  const picked = () => screen.queryByTestId('picked')

  it('picks the days a mouse drag crosses, drawing the run on the way', () => {
    const onCreateRange = vi.fn()
    const { onCreate } = show([], { onCreateRange })
    fireEvent.pointerDown(band(), pointer('mouse', x('2026-09-22'), 70))
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-25'), 70))
    expect(picked()).not.toBeNull()
    // From the second day, four days wide.
    expect(parseFloat(picked()!.style.insetInlineStart)).toBeCloseTo(
      (1 / 7) * 100,
      2
    )
    expect(picked()!.style.width).toMatch(/^calc\(57\.14\d*% - 2px\)$/)
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-25'), 70))
    expect(onCreateRange).toHaveBeenCalledWith('2026-09-22', '2026-09-25')
    expect(picked()).toBeNull()
    expect(onCreate).not.toHaveBeenCalled()
  })

  it('gives the run in order when dragged backwards', () => {
    const onCreateRange = vi.fn()
    show([], { onCreateRange })
    fireEvent.pointerDown(band(), pointer('mouse', x('2026-09-26'), 70))
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-23'), 70))
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-23'), 70))
    expect(onCreateRange).toHaveBeenCalledWith('2026-09-23', '2026-09-26')
  })

  it('creates on the one day clicked', () => {
    const onCreateRange = vi.fn()
    show([], { onCreateRange })
    fireEvent.pointerDown(band(), pointer('mouse', x('2026-09-24'), 70))
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-24'), 70))
    expect(onCreateRange).toHaveBeenCalledWith('2026-09-24', '2026-09-24')
  })

  it('drops the run on Escape', () => {
    const onCreateRange = vi.fn()
    show([], { onCreateRange })
    fireEvent.pointerDown(band(), pointer('mouse', x('2026-09-22'), 70))
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-25'), 70))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(picked()).toBeNull()
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-25'), 70))
    expect(onCreateRange).not.toHaveBeenCalled()
  })

  it('picks under a finger only after the hold, so a swipe still scrolls', () => {
    const onCreateRange = vi.fn()
    show([], { onCreateRange })
    fireEvent.pointerDown(band(), pointer('touch', x('2026-09-22'), 70))
    fireEvent.pointerMove(window, pointer('touch', x('2026-09-25'), 70))
    act(() => {
      vi.advanceTimersByTime(TOUCH_HOLD_MS)
    })
    expect(picked()).toBeNull()
    fireEvent.pointerUp(window, pointer('touch', x('2026-09-25'), 70))
    expect(onCreateRange).not.toHaveBeenCalled()

    fireEvent.pointerDown(band(), pointer('touch', x('2026-09-22'), 70))
    act(() => {
      vi.advanceTimersByTime(TOUCH_HOLD_MS)
    })
    expect(picked()).not.toBeNull()
    fireEvent.pointerMove(window, pointer('touch', x('2026-09-25'), 70))
    fireEvent.pointerUp(window, pointer('touch', x('2026-09-25'), 70))
    expect(onCreateRange).toHaveBeenCalledWith('2026-09-22', '2026-09-25')
  })

  it('moves a bar rather than picking from it', () => {
    const onCreateRange = vi.fn()
    const { onMove } = show([party], { onCreateRange })
    fireEvent.pointerDown(block('Party'), pointer('mouse', x('2026-09-24'), 70))
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-26'), 70))
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-26'), 70))
    expect(picked()).toBeNull()
    expect(onCreateRange).not.toHaveBeenCalled()
    expect(onMove).toHaveBeenCalled()
  })

  it('picks nothing without a range handler', () => {
    show([])
    fireEvent.pointerDown(band(), pointer('mouse', x('2026-09-22'), 70))
    fireEvent.pointerMove(window, pointer('mouse', x('2026-09-25'), 70))
    expect(picked()).toBeNull()
    fireEvent.pointerUp(window, pointer('mouse', x('2026-09-25'), 70))
  })
})
