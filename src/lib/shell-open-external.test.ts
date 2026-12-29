// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// With noopener, window.open answers null whether or not the tab opened, so
// every caller was told the browser had blocked it: a market download said it
// had failed as it opened, and following a feed offered its link to click.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shellOpenExternal } from './shell-bridge'

const open = vi.fn()

/** A frame of the shell's has a parent whose document it may not read. */
function inShell() {
  const parent = {
    postMessage: vi.fn(),
    get document(): never {
      throw new DOMException('cross-origin', 'SecurityError')
    },
  }
  vi.spyOn(window, 'parent', 'get').mockReturnValue(
    parent as unknown as Window & typeof globalThis
  )
}

function blank() {
  return { opener: window as unknown, location: { replace: vi.fn() } }
}

beforeEach(() => {
  open.mockReset()
  vi.stubGlobal('open', open)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('shellOpenExternal in the shell', () => {
  beforeEach(inShell)

  it('says the tab opened, and lets go of this page before it leaves', () => {
    const tab = blank()
    tab.location.replace.mockImplementation(() => {
      expect(tab.opener).toBeNull()
    })
    open.mockReturnValue(tab)

    expect(shellOpenExternal('https://example.org/manual.pdf')).toBe(true)

    expect(open).toHaveBeenCalledWith('about:blank', '_blank')
    expect(tab.location.replace).toHaveBeenCalledWith(
      'https://example.org/manual.pdf'
    )
  })

  it('says a blocked tab did not open', () => {
    open.mockReturnValue(null)
    expect(shellOpenExternal('https://example.org/')).toBe(false)
  })

  it('takes a path on this server', () => {
    const tab = blank()
    open.mockReturnValue(tab)
    expect(shellOpenExternal('/chat/abc')).toBe(true)
    expect(tab.location.replace).toHaveBeenCalledWith(
      new URL('/chat/abc', window.location.href).href
    )
  })

  // It would run in the blank tab, as this page.
  it.each(['javascript:alert(1)', 'data:text/html,x', 'http://['])(
    'opens nothing for %s',
    (url) => {
      open.mockReturnValue(blank())
      expect(shellOpenExternal(url)).toBe(false)
      expect(open).not.toHaveBeenCalled()
    }
  )
})

describe('shellOpenExternal out of the shell', () => {
  it('says the tab opened, and sends the other site no referrer', () => {
    const page = document.implementation.createHTMLDocument()
    const tab = { ...blank(), document: page }
    const clicked = vi.fn()
    page.addEventListener('click', (event) => {
      const link = event.target as HTMLAnchorElement
      clicked(link.href, link.rel, tab.opener)
    })
    open.mockReturnValue(tab)

    expect(shellOpenExternal('https://example.org/')).toBe(true)

    expect(open).toHaveBeenCalledWith('about:blank', '_blank')
    expect(clicked).toHaveBeenCalledExactlyOnceWith(
      'https://example.org/',
      'noreferrer',
      null
    )
    // It would send this page's address.
    expect(tab.location.replace).not.toHaveBeenCalled()
  })

  it('says a blocked tab did not open', () => {
    open.mockReturnValue(null)
    expect(shellOpenExternal('https://example.org/')).toBe(false)
  })
})
