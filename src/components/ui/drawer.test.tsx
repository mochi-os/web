// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// The mobile half of a responsive dialog: a drawer closes on a pointer-down
// outside itself, and the error toast beside a failed submit is outside.

import { createRef, useState } from 'react'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '../../context/theme-provider'
import { toast } from '../../lib/toast-utils'
import {
  Drawer,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from './drawer'
import { Toaster } from './sonner'

function Fixture({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  return (
    <ThemeProvider>
      <Drawer open onOpenChange={onOpenChange}>
        <DrawerContent>
          <DrawerTitle>Edit</DrawerTitle>
        </DrawerContent>
      </Drawer>
      <Toaster />
      <p>elsewhere</p>
    </ThemeProvider>
  )
}

// Radix attaches its outside-pointer listener a tick after mount.
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function raiseToast() {
  act(() => {
    toast.error('Boom')
  })
  return waitFor(() => {
    const copy = document.querySelector('[data-sonner-toast] [data-button]')
    if (!copy) throw new Error('no copy button yet')
    return copy
  })
}

function press(target: Element) {
  fireEvent.pointerDown(target)
  fireEvent.click(target)
}

describe('DrawerContent beside a toast', () => {
  it('stays open when the pointer lands on the toast', async () => {
    const onOpenChange = vi.fn()
    render(<Fixture onOpenChange={onOpenChange} />)
    const copy = await raiseToast()
    await settle()

    press(copy)

    expect(onOpenChange).not.toHaveBeenCalledWith(false)
  })

  it('still closes on a pointer anywhere else outside', async () => {
    const onOpenChange = vi.fn()
    render(<Fixture onOpenChange={onOpenChange} />)
    await raiseToast()
    await settle()

    press(screen.getByText('elsewhere'))

    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})

// Header, body and footer share one edge only while the drawer owns the side
// inset. Padding moved back onto the children covers the first body block and
// nothing after it, and a width a caller meant for the desktop dialog pins a
// narrow sheet to the left edge between 640 and 767px.
// The drawer rises above a phone's on-screen keyboard, which it learns of
// from the visual viewport shrinking. A caller's ref on the drawer must not
// take the node from that lift.
describe('DrawerContent above the keyboard', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function keyboard() {
    const viewport = Object.assign(new EventTarget(), {
      height: window.innerHeight,
      offsetTop: 0,
    })
    vi.stubGlobal('visualViewport', viewport)
    return (height: number) =>
      act(() => {
        viewport.height = window.innerHeight - height
        viewport.dispatchEvent(new Event('resize'))
      })
  }

  it('rises by the keyboard height with a ref of the caller on it', async () => {
    const show = keyboard()
    const given = createRef<HTMLDivElement>()
    render(
      <Drawer open>
        <DrawerContent ref={given}>
          <DrawerTitle>Edit</DrawerTitle>
        </DrawerContent>
      </Drawer>
    )
    await settle()
    // CONTROL: the caller's ref has the drawer.
    expect(given.current).toBe(
      document.querySelector('[data-slot=drawer-content]')
    )

    show(300)

    // THE POINT: the drawer rose above the keyboard all the same.
    expect(given.current?.style.bottom).toBe('300px')
  })
})

// A close the drawer's owner refuses (a draft it asks about first, a save under
// way) leaves the drawer open, but vaul began its close before the owner
// answered: a drag let go of past the threshold has left the drawer part way
// down, and the body has lost what an open drawer holds it to. Both are put
// back before the browser paints, so every assertion on a refusal is made as
// the close event returns. A close the owner makes is left to vaul.
describe('Drawer refusing to close', () => {
  const PLACE = 'translate3d(0, 0, 0)'
  const SAFARI =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'

  beforeEach(() => {
    // vaul lets a drag begin only half a second after the drawer opened. The
    // clock moves only when a test moves it, so a drag takes no time at all
    // and is always quick enough to close on.
    vi.useFakeTimers({ toFake: ['Date'] })
    computed()
  })

  afterEach(async () => {
    // Unmounted while it is still Safari, so vaul lets go of any lock it
    // holds: it keeps one for the whole page, from one test to the next. It
    // scrolls the page back a frame later, still to the stand-in.
    cleanup()
    await new Promise((resolve) => requestAnimationFrame(resolve))
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.removeAttribute('style')
  })

  // jsdom's computed style is a snapshot of the cascade, with no transform
  // matrix. An animation is read live, and the transform a drag leaves is
  // read as the matrix a browser gives for it.
  function computed() {
    const real = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation(
      (element, pseudo) =>
        new Proxy(real(element, pseudo), {
          get: (target, key) => {
            if (key === 'animationName') return real(element).animationName
            if (key === 'transform') {
              const moved = /^translate3d\(0, (-?[\d.]+)px, 0\)$/.exec(
                (element as HTMLElement).style.transform
              )
              return moved ? `matrix(1, 0, 0, 1, 0, ${moved[1]})` : 'none'
            }
            const value = Reflect.get(target, key)
            return typeof value === 'function' ? value.bind(target) : value
          },
        })
    )
  }

  // Safari on a page scrolled down, where vaul locks the body in place while
  // a drawer it opened is open.
  function safari() {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(SAFARI)
    vi.stubGlobal('scrollY', 120)
    const scroll = vi.fn()
    vi.stubGlobal('scrollTo', scroll)
    return scroll
  }

  // The body's inline styles that vaul's close changes as it begins. jsdom
  // drops the priority vaul fixes the position with, which a browser keeps.
  function body() {
    const style = document.body.style
    return Object.fromEntries(
      ['pointer-events', 'position', 'top', 'left', 'right', 'height'].map(
        (name) => [
          name,
          `${style.getPropertyValue(name)} ${style.getPropertyPriority(name)}`.trim(),
        ]
      )
    )
  }

  function parts() {
    return {
      content: document.querySelector<HTMLElement>(
        '[data-slot=drawer-content]'
      )!,
      overlay: document.querySelector<HTMLElement>(
        '[data-slot=drawer-overlay]'
      )!,
    }
  }

  // Down the drawer and let go: under the pointer until it is let go.
  function drag(content: HTMLElement) {
    vi.setSystemTime(Date.now() + 1000)
    vi.spyOn(content, 'getBoundingClientRect').mockReturnValue({
      height: 400,
      width: 400,
    } as DOMRect)
    fireEvent.pointerDown(content, { clientY: 100, pointerId: 1 })
    fireEvent.pointerMove(content, { clientY: 300, pointerId: 1 })
    return () => fireEvent.pointerUp(content, { clientY: 300, pointerId: 1 })
  }

  // An owner that answers a close as `close` says, opened by its trigger as
  // a person opens it, and that throws the draft away on Discard.
  function Owner({
    close,
    asked,
  }: {
    close: boolean
    asked?: (open: boolean) => void
  }) {
    const [open, setOpen] = useState(false)
    return (
      <Drawer
        open={open}
        onOpenChange={(next) => {
          asked?.(next)
          if (next || close) setOpen(next)
        }}
      >
        <DrawerTrigger>Open</DrawerTrigger>
        <DrawerContent>
          <DrawerTitle>Edit</DrawerTitle>
          <button type='button' onClick={() => setOpen(false)}>
            Discard
          </button>
        </DrawerContent>
      </Drawer>
    )
  }

  // Two drawers a person opens by their triggers: Discard closes both at once.
  function Pair() {
    const [first, setFirst] = useState(false)
    const [second, setSecond] = useState(false)
    return (
      <>
        <Drawer open={first} onOpenChange={(next) => next && setFirst(true)}>
          <DrawerTrigger>Open</DrawerTrigger>
          <DrawerContent>
            <DrawerTitle>Edit</DrawerTitle>
            <button
              type='button'
              onClick={() => {
                setFirst(false)
                setSecond(false)
              }}
            >
              Discard
            </button>
          </DrawerContent>
        </Drawer>
        <Drawer open={second} onOpenChange={(next) => next && setSecond(true)}>
          <DrawerTrigger>More</DrawerTrigger>
          <DrawerContent>
            <DrawerTitle>More</DrawerTitle>
          </DrawerContent>
        </Drawer>
      </>
    )
  }

  async function opened() {
    fireEvent.click(screen.getByText('Open'))
    await settle()
    return parts()
  }

  it('puts the drawer back when its owner keeps it open', async () => {
    const asked = vi.fn()
    render(<Owner close={false} asked={asked} />)
    const { content, overlay } = await opened()
    const release = drag(content)
    // CONTROL: the drag moved the drawer, the overlay fading with it.
    expect(content.style.transform).toBe('translate3d(0, 200px, 0)')
    expect(overlay.style.opacity).toBe('0.5')
    release()
    // CONTROL: the owner was asked, and said no.
    expect(asked).toHaveBeenLastCalledWith(false)
    expect(content).toHaveAttribute('data-state', 'open')
    expect(content.style.transform).toBe(PLACE)
    expect(overlay.style.opacity).toBe('1')
  })

  // vaul's close frees the pointer, which lets taps through to the page under
  // a modal drawer, and on Safari lifts the lock that keeps that page from
  // scrolling.
  it.each([
    ['a drag', (content: HTMLElement) => drag(content)()],
    [
      'Escape',
      (content: HTMLElement) => fireEvent.keyDown(content, { key: 'Escape' }),
    ],
  ])(
    'holds the body as an open drawer does after a refused close by %s',
    async (_, close) => {
      const scroll = safari()
      const asked = vi.fn()
      render(<Owner close={false} asked={asked} />)
      const { content } = await opened()
      const held = body()
      // CONTROL: the open drawer holds the pointer, and the lock holds the
      // page where it was scrolled to.
      expect(held).toMatchObject({
        'pointer-events': 'none',
        position: expect.stringMatching(/^fixed/),
        top: '-120px',
      })
      close(content)
      // CONTROL: the owner was asked, and said no.
      expect(asked).toHaveBeenLastCalledWith(false)
      expect(body()).toEqual(held)
      // CONTROL: vaul had let its lock go, scrolling the page back to where
      // it was.
      await waitFor(() =>
        expect(scroll).toHaveBeenCalledWith(expect.any(Number), 120)
      )
      expect(body()).toEqual(held)
    }
  )

  // vaul no longer knows of a lock to let go, so the one held in its place
  // goes as vaul's own would.
  it('lets the lock go as the drawer closes after a refusal', async () => {
    const scroll = safari()
    render(<Owner close={false} />)
    const { content } = await opened()
    fireEvent.keyDown(content, { key: 'Escape' })
    // CONTROL: still locked after the refusal.
    expect(body().position).toMatch(/^fixed/)
    await waitFor(() => expect(scroll).toHaveBeenCalled())
    scroll.mockClear()
    fireEvent.click(screen.getByText('Discard'))
    expect(body()).toMatchObject({ position: '', top: '', left: '' })
    await waitFor(() => expect(scroll).toHaveBeenCalledWith(0, 120))
  })

  // A drawer opened while the lock is held lays vaul's lock over it, and
  // puts the held one back as it goes: after the held one has gone, when
  // both go at once.
  it('lets the lock go when a drawer opened over it goes at the same time', async () => {
    const scroll = safari()
    render(<Pair />)
    const { content } = await opened()
    fireEvent.keyDown(content, { key: 'Escape' })
    await waitFor(() => expect(scroll).toHaveBeenCalled())
    fireEvent.click(screen.getByText('More'))
    await settle()
    // CONTROL: both open, the page locked.
    expect(document.querySelectorAll('[data-vaul-drawer]')).toHaveLength(2)
    expect(body().position).toMatch(/^fixed/)
    scroll.mockClear()
    fireEvent.click(screen.getByText('Discard'))
    await settle()
    // vaul's styles animate a closing drawer out, which jsdom never ends:
    // the end is sent here, as jsdom has no AnimationEvent to carry its name,
    // and Radix reads it with the CSS.escape jsdom lacks.
    vi.stubGlobal('CSS', { escape: (name: string) => name })
    const closing = document.querySelectorAll('[data-vaul-drawer]')
    // CONTROL: both still in the page as they animate out.
    expect(closing).toHaveLength(2)
    for (const drawer of closing) {
      const end = Object.assign(new Event('animationend', { bubbles: true }), {
        animationName: getComputedStyle(drawer).animationName,
      })
      fireEvent(drawer, end)
    }
    await settle()
    expect(document.querySelectorAll('[data-vaul-drawer]')).toHaveLength(0)
    expect(body()).toMatchObject({ position: '', top: '', left: '' })
    await waitFor(() => expect(scroll).toHaveBeenCalledWith(0, 120))
    // The other drawer's restore may come after: vaul's runs as an effect,
    // which React may leave until after the page has changed.
    scroll.mockClear()
    act(() => {
      document.body.style.setProperty('position', 'fixed')
      document.body.style.top = '-120px'
    })
    await waitFor(() => expect(body().position).toBe(''))
    await waitFor(() => expect(scroll).toHaveBeenCalledWith(0, 120))
    // A change to the page that is no lock is left alone, the page where it
    // is.
    scroll.mockClear()
    act(() => {
      document.body.style.color = 'red'
    })
    await new Promise((resolve) => requestAnimationFrame(resolve))
    expect(scroll).not.toHaveBeenCalled()
  })

  // A drawer opened over a held lock takes it for the page's own and locks
  // at the scroll it reads, which the fixed page has put at the top.
  it('keeps the page where it was behind a drawer opened over a held lock', async () => {
    const scroll = safari()
    render(<Pair />)
    const { content } = await opened()
    fireEvent.keyDown(content, { key: 'Escape' })
    await waitFor(() => expect(scroll).toHaveBeenCalled())
    // The fixed page reads as at its top, as a browser reports it.
    vi.stubGlobal('scrollY', 0)
    fireEvent.scroll(window)
    fireEvent.click(screen.getByText('More'))
    await settle()
    // CONTROL: both open, the page locked.
    expect(document.querySelectorAll('[data-vaul-drawer]')).toHaveLength(2)
    expect(body().position).toMatch(/^fixed/)
    // THE POINT: at the offset the page was held at.
    expect(body().top).toBe('-120px')
  })

  // A caller holding the snap point, with four: vaul calls onDrag only near
  // the last, so a release is what tells the person's move.
  const POINTS = [0.25, 0.5, 0.75, 1]
  function Snapping({ start }: { start: number }) {
    const [point, setPoint] = useState<number | string | null>(start)
    return (
      <Drawer
        open
        onOpenChange={() => {}}
        snapPoints={POINTS}
        activeSnapPoint={point}
        setActiveSnapPoint={setPoint}
      >
        <DrawerContent>
          <DrawerTitle>Edit</DrawerTitle>
          <output data-testid='point'>{String(point)}</output>
        </DrawerContent>
      </Drawer>
    )
  }
  const point = () => screen.getByTestId('point').textContent

  // A slow drag by `by` pixels, up where negative, let go where it ends:
  // vaul snaps to the nearest point.
  function slide(content: HTMLElement, by: number) {
    vi.setSystemTime(Date.now() + 1000)
    fireEvent.pointerDown(content, { clientY: 400, pointerId: 1 })
    fireEvent.pointerMove(content, { clientY: 400 + by / 2, pointerId: 1 })
    fireEvent.pointerMove(content, { clientY: 400 + by, pointerId: 1 })
    vi.setSystemTime(Date.now() + 2000)
    fireEvent.pointerUp(content, { clientY: 400 + by, pointerId: 1 })
  }

  const reset = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600))
    })

  // The person's own move to the first point, inside the half second before
  // vaul's reset, is theirs, not the reset.
  it("takes the person's move to the first point before the reset comes", async () => {
    render(<Snapping start={0.5} />)
    await settle()
    const { content } = parts()
    vi.spyOn(content, 'getBoundingClientRect').mockReturnValue({
      height: 400,
      width: 400,
    } as DOMRect)
    fireEvent.keyDown(content, { key: 'Escape' })
    // CONTROL: still at its point after the refusal.
    expect(point()).toBe('0.5')
    slide(content, 192)
    await settle()
    expect(point()).toBe('0.25')
  })

  it('keeps a drawer at its snap point when the reset comes mid-drag', async () => {
    render(<Snapping start={0.75} />)
    await settle()
    const { content } = parts()
    vi.spyOn(content, 'getBoundingClientRect').mockReturnValue({
      height: 400,
      width: 400,
    } as DOMRect)
    fireEvent.keyDown(content, { key: 'Escape' })
    vi.setSystemTime(Date.now() + 1000)
    fireEvent.pointerDown(content, { clientY: 400, pointerId: 1 })
    fireEvent.pointerMove(content, { clientY: 410, pointerId: 1 })
    fireEvent.pointerMove(content, { clientY: 420, pointerId: 1 })
    await reset()
    expect(point()).toBe('0.75')
  })

  // Its rest is the snap point vaul has it at, which vaul alone knows: given
  // its snap points anew, vaul snaps it back there itself.
  it('puts a drawer with snap points back at its snap point', async () => {
    const asked = vi.fn()
    render(
      <Drawer open onOpenChange={asked} snapPoints={[0.5, 1]}>
        <DrawerContent>
          <DrawerTitle>Edit</DrawerTitle>
        </DrawerContent>
      </Drawer>
    )
    await settle()
    const { content } = parts()
    const half = window.innerHeight / 2
    // CONTROL: vaul rests it at its first snap point, half way down.
    expect(content.style.getPropertyValue('--snap-point-height')).toBe(
      `${half}px`
    )
    const release = drag(content)
    // CONTROL: the drag moved it on down from there.
    expect(content.style.transform).toBe(`translate3d(0, ${half + 200}px, 0)`)
    release()
    // CONTROL: the owner was asked, and said no.
    expect(asked).toHaveBeenLastCalledWith(false)
    expect(content.style.transform).toBe(`translate3d(0, ${half}px, 0)`)
  })

  // vaul's close sets the active snap point back to the first half a second
  // on, whether the close went ahead or not: after a refusal, the drawer
  // stays at the point it was put back at.
  it('keeps a drawer refused its close at its snap point', async () => {
    const set = vi.fn()
    const asked = vi.fn()
    render(
      <Drawer
        open
        onOpenChange={asked}
        snapPoints={[0.5, 1]}
        activeSnapPoint={1}
        setActiveSnapPoint={set}
      >
        <DrawerContent>
          <DrawerTitle>Edit</DrawerTitle>
        </DrawerContent>
      </Drawer>
    )
    await settle()
    const { content } = parts()
    // Escape asks for the close through vaul's closeDrawer, as a drag does.
    fireEvent.keyDown(content, { key: 'Escape' })
    // CONTROL: the owner was asked, and kept it open.
    expect(asked).toHaveBeenLastCalledWith(false)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600))
    })
    // THE POINT: not dropped to the first snap point.
    expect(set).not.toHaveBeenCalledWith(0.5)
  })

  // The same where the caller holds no snap point, which the drawer holds.
  it('keeps a drawer whose caller holds no snap point at its own', async () => {
    render(
      <Drawer open onOpenChange={() => {}} snapPoints={[0.5, 1]}>
        <DrawerContent>
          <DrawerTitle>Edit</DrawerTitle>
        </DrawerContent>
      </Drawer>
    )
    await settle()
    const { content } = parts()
    const snapped = () => content.style.getPropertyValue('--snap-point-height')
    // Up, quickly: to the top snap point.
    vi.setSystemTime(Date.now() + 1000)
    vi.spyOn(content, 'getBoundingClientRect').mockReturnValue({
      height: 400,
      width: 400,
    } as DOMRect)
    fireEvent.pointerDown(content, { clientY: 300, pointerId: 1 })
    fireEvent.pointerMove(content, { clientY: 100, pointerId: 1 })
    fireEvent.pointerUp(content, { clientY: 100, pointerId: 1 })
    await settle()
    const top = snapped()
    // CONTROL: no longer at the first snap point, half way down.
    expect(top).not.toBe(`${window.innerHeight / 2}px`)
    fireEvent.keyDown(content, { key: 'Escape' })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600))
    })
    // THE POINT: still at the top snap point.
    expect(snapped()).toBe(top)
  })

  // vaul's close frees the page's pointer; a drawer stacked on another (the
  // discard question over a draft) closing leaves the one under it open, and
  // the page under both must still not take taps.
  it('keeps the page from taps while a drawer stacked on it closes', async () => {
    function Stacked() {
      const [asking, ask] = useState(true)
      return (
        <>
          <Drawer open onOpenChange={() => {}}>
            <DrawerContent>
              <DrawerTitle>Edit</DrawerTitle>
            </DrawerContent>
          </Drawer>
          <Drawer open={asking} onOpenChange={ask}>
            <DrawerContent>
              <DrawerTitle>Discard?</DrawerTitle>
            </DrawerContent>
          </Drawer>
        </>
      )
    }
    render(<Stacked />)
    await settle()
    // CONTROL: the open drawers hold the page from taps.
    expect(document.body.style.pointerEvents).toBe('none')
    const question = screen
      .getByText('Discard?')
      .closest<HTMLElement>('[data-slot=drawer-content]')!
    fireEvent.keyDown(question, { key: 'Escape' })
    await settle()
    // CONTROL: the question has gone.
    expect(question).toHaveAttribute('data-state', 'closed')
    // THE POINT: the drawer under it is still open, and holds the page.
    expect(document.body.style.pointerEvents).toBe('none')
  })

  it('leaves a drawer its owner closes to go', async () => {
    // Kept in the page as it animates out, as in a browser: an animation for
    // each state, and the CSS.escape jsdom lacks.
    const style = document.createElement('style')
    style.textContent =
      '[data-vaul-drawer][data-state=open] { animation-name: opening; }' +
      '[data-vaul-drawer][data-state=closed] { animation-name: closing; }'
    document.head.append(style)
    vi.stubGlobal('CSS', { escape: (name: string) => name })
    const scroll = safari()
    try {
      render(<Owner close />)
      const { content } = await opened()
      // CONTROL: locked while open.
      expect(body().position).toMatch(/^fixed/)
      drag(content)()
      // CONTROL: closed, and still in the page as it animates out.
      expect(content).toHaveAttribute('data-state', 'closed')
      expect(content.isConnected).toBe(true)
      // THE POINT: it goes from where it was let go, not pulled back up,
      // and vaul's close has let the lock go, scrolling the page back.
      expect(content.style.transform).toBe('translate3d(0, 200px, 0)')
      expect(body()).toMatchObject({ position: '', top: '' })
      await waitFor(() =>
        expect(scroll).toHaveBeenCalledWith(expect.any(Number), 120)
      )
      await settle()
      expect(content.style.transform).toBe('translate3d(0, 200px, 0)')
      expect(body()).toMatchObject({ position: '', top: '' })
    } finally {
      style.remove()
    }
  })
})

describe('DrawerContent layout', () => {
  it('owns the side inset and ignores caller widths', async () => {
    render(
      <ThemeProvider>
        <Drawer open direction='bottom'>
          <DrawerContent className='sm:max-w-md'>
            <DrawerHeader>
              <DrawerTitle>Edit</DrawerTitle>
            </DrawerHeader>
            <p>First</p>
            <p>Second</p>
            <DrawerFooter>
              <button type='button'>Save</button>
            </DrawerFooter>
          </DrawerContent>
        </Drawer>
      </ThemeProvider>
    )
    await settle()

    const content = document.querySelector('[data-slot=drawer-content]')!
    const header = document.querySelector('[data-slot=drawer-header]')!
    const footer = document.querySelector('[data-slot=drawer-footer]')!
    expect(content.className).toMatch(/(^|\s)px-4(\s|$)/)
    expect(content.className).toContain(
      'data-[vaul-drawer-direction=bottom]:max-w-none'
    )
    // vaul's ::after strip would otherwise scroll into view below the footer.
    expect(content.className).toMatch(/(^|\s)after:hidden(\s|$)/)
    for (const part of [header, footer]) {
      expect(part.className).not.toMatch(/(^|\s)(p|px)-\d/)
    }
    expect(
      document.querySelector('[data-slot=drawer-handle]')?.nextElementSibling
    ).toBe(header)
  })
})
