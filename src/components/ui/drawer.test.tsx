// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// The mobile half of a responsive dialog: a drawer closes on a pointer-down
// outside itself, and the error toast beside a failed submit is outside.

import { createRef, useState } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '../../context/theme-provider'
import { toast } from '../../lib/toast-utils'
import {
  Drawer,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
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
// way) leaves the drawer open, and a drag let go of past the threshold has left
// it part way down: it is put back. A close the owner makes is left alone.
describe('Drawer refusing to close', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  function letGo() {
    const content = document.querySelector<HTMLElement>(
      '[data-slot=drawer-content]'
    )!
    const overlay = document.querySelector<HTMLElement>(
      '[data-slot=drawer-overlay]'
    )!
    // Where a drag let go of it, the overlay faded with it.
    content.style.transform = 'translate3d(0, 240px, 0)'
    overlay.style.opacity = '0.4'
    fireEvent.keyDown(content, { key: 'Escape' })
    return { content, overlay }
  }

  it('puts the drawer back when its owner keeps it open', async () => {
    const asked = vi.fn()
    render(
      <Drawer open onOpenChange={asked}>
        <DrawerContent>
          <DrawerTitle>Edit</DrawerTitle>
        </DrawerContent>
      </Drawer>
    )
    await settle()
    const { content, overlay } = letGo()
    // CONTROL: the owner was asked, and said no.
    expect(asked).toHaveBeenCalledWith(false)
    await waitFor(() =>
      expect(content.style.transform).toBe('translate3d(0, 0, 0)')
    )
    expect(overlay.style.opacity).toBe('1')
  })

  it('leaves a drawer its owner closes to go', async () => {
    // Kept in the page as it animates out, as in a browser: an animation for
    // each state, read live (jsdom's computed style is a snapshot), and the
    // CSS.escape jsdom lacks.
    const style = document.createElement('style')
    style.textContent =
      '[data-vaul-drawer][data-state=open] { animation-name: opening; }' +
      '[data-vaul-drawer][data-state=closed] { animation-name: closing; }'
    document.head.append(style)
    const computed = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation(
      (element, pseudo) =>
        new Proxy(computed(element, pseudo), {
          get: (target, key) => {
            if (key === 'animationName') return computed(element).animationName
            const value = Reflect.get(target, key)
            return typeof value === 'function' ? value.bind(target) : value
          },
        })
    )
    vi.stubGlobal('CSS', { escape: (name: string) => name })
    function Owner() {
      const [open, setOpen] = useState(true)
      return (
        <Drawer open={open} onOpenChange={setOpen}>
          <DrawerContent>
            <DrawerTitle>Edit</DrawerTitle>
          </DrawerContent>
        </Drawer>
      )
    }
    try {
      render(<Owner />)
      await settle()
      const { content } = letGo()
      // CONTROL: closed, and still in the page as it animates out.
      await waitFor(() =>
        expect(content).toHaveAttribute('data-state', 'closed')
      )
      expect(content.isConnected).toBe(true)
      await settle()
      // THE POINT: it goes from where it was let go, not pulled back up.
      expect(content.style.transform).toBe('translate3d(0, 240px, 0)')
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
