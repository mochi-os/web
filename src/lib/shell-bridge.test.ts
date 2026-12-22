// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// The menu app's shell.js, beside lib/web in the umbrella (vitest runs with
// lib/web as the working directory). lib/web's own CI checks lib/web out
// alone, where it does not exist, so the case reading it is skipped there.
const SHELL = resolve(process.cwd(), '../../apps/menu/web/public/shell.js')

// We must make isInShell() return true by simulating a sandboxed iframe.
// In jsdom, window.parent === window by default, so we override it.

let parentPostMessage: ReturnType<typeof vi.fn>
// Stable stub for window.parent. The bridge guards every inbound message on
// event.source === window.parent, so the stub must keep a stable identity and
// inbound MessageEvents must carry it as their source (see dispatchFromParent).
let parentStub: {
  postMessage: ReturnType<typeof vi.fn>
  readonly document: never
}

beforeEach(() => {
  parentPostMessage = vi.fn()

  // Simulate a sandboxed iframe: parent !== window, parent.document throws SecurityError
  parentStub = {
    postMessage: parentPostMessage,
    get document(): never {
      throw new DOMException('Blocked', 'SecurityError')
    },
  }
  Object.defineProperty(window, 'parent', {
    configurable: true,
    get() {
      return parentStub
    },
  })
})

afterEach(() => {
  // Restore parent to window (default jsdom)
  Object.defineProperty(window, 'parent', {
    configurable: true,
    get() {
      return window
    },
  })
  vi.resetModules()
})

// Dispatch a message as the shell would: stamped with source === window.parent.
// jsdom's MessageEvent constructor won't accept a non-Window source, so we
// override the property after construction.
function dispatchFromParent(
  data: unknown,
  origin: string = window.location.origin
) {
  const event = new MessageEvent('message', { data, origin })
  Object.defineProperty(event, 'source', {
    value: window.parent,
    configurable: true,
  })
  window.dispatchEvent(event)
}

describe('shell origin pinning', () => {
  it('accepts a message from the parent at the shell origin', async () => {
    const { shellRequestPermission } = await import('./shell-bridge')
    const promise = shellRequestPermission('accounts/read')
    const id = parentPostMessage.mock.calls[0][0].id
    dispatchFromParent({ type: 'permission-result', id, result: 'granted' })
    expect(await promise).toBe('granted')
  })

  it('ignores a message whose origin is not the shell origin', async () => {
    const { shellRequestPermission } = await import('./shell-bridge')
    const promise = shellRequestPermission('accounts/read')
    const id = parentPostMessage.mock.calls[0][0].id

    // Same source window, wrong origin. Measured in a sandboxed iframe without
    // allow-same-origin: event.origin on a parent-to-child message reads the
    // real origin, so this IS pinnable - the code used to accept any origin.
    dispatchFromParent(
      { type: 'permission-result', id, result: 'granted' },
      'https://evil.example'
    )

    let settled = false
    void promise.then(() => {
      settled = true
    })
    await Promise.resolve()
    expect(settled).toBe(false)

    // and the genuine reply still lands
    dispatchFromParent({ type: 'permission-result', id, result: 'denied' })
    expect(await promise).toBe('denied')
  })
})

describe('shellRequestPermission', () => {
  it('sends correct postMessage to parent', async () => {
    const { shellRequestPermission } = await import('./shell-bridge')

    const promise = shellRequestPermission('accounts/read')

    expect(parentPostMessage).toHaveBeenCalledTimes(1)
    const msg = parentPostMessage.mock.calls[0][0]
    expect(msg.type).toBe('request-permission')
    expect(msg.permission).toBe('accounts/read')
    expect(typeof msg.id).toBe('number')
    // Neither is sent: the shell resolves the app itself and looks `restricted`
    // up on the server. A caller must never be able to name the app.
    expect(msg.app).toBeUndefined()
    expect(msg.restricted).toBeUndefined()
    // Pinned target origin, not '*'
    expect(parentPostMessage.mock.calls[0][1]).toBe(window.location.origin)

    // Simulate shell responding
    dispatchFromParent({
      type: 'permission-result',
      id: msg.id,
      result: 'granted',
    })

    expect(await promise).toBe('granted')
  })

  it('resolves with denied when shell denies', async () => {
    const { shellRequestPermission } = await import('./shell-bridge')

    const promise = shellRequestPermission('accounts/read')
    const id = parentPostMessage.mock.calls[0][0].id

    dispatchFromParent({ type: 'permission-result', id, result: 'denied' })

    expect(await promise).toBe('denied')
  })

  it('does not send a restricted flag at all', async () => {
    const { shellRequestPermission } = await import('./shell-bridge')

    shellRequestPermission('user/read')

    const msg = parentPostMessage.mock.calls[0][0]
    expect(msg.restricted).toBeUndefined()
  })

  it('assigns unique IDs to concurrent requests', async () => {
    const { shellRequestPermission } = await import('./shell-bridge')

    shellRequestPermission('accounts/read')
    shellRequestPermission('groups/write')

    expect(parentPostMessage).toHaveBeenCalledTimes(2)
    const id1 = parentPostMessage.mock.calls[0][0].id
    const id2 = parentPostMessage.mock.calls[1][0].id
    expect(id1).not.toBe(id2)
  })

  it('resolves correct promise when multiple requests are pending', async () => {
    const { shellRequestPermission } = await import('./shell-bridge')

    const promise1 = shellRequestPermission('accounts/read')
    const promise2 = shellRequestPermission('groups/write')

    const id1 = parentPostMessage.mock.calls[0][0].id
    const id2 = parentPostMessage.mock.calls[1][0].id

    // Respond to second first
    dispatchFromParent({ type: 'permission-result', id: id2, result: 'denied' })
    expect(await promise2).toBe('denied')

    // Then first
    dispatchFromParent({
      type: 'permission-result',
      id: id1,
      result: 'granted',
    })
    expect(await promise1).toBe('granted')
  })

  it('ignores messages with non-matching type', async () => {
    const { shellRequestPermission } = await import('./shell-bridge')

    const promise = shellRequestPermission('accounts/read')
    const id = parentPostMessage.mock.calls[0][0].id

    // Send unrelated message
    dispatchFromParent({
      type: 'subscribe-notifications-result',
      id,
      result: 'accepted',
    })

    // Now send the real one
    dispatchFromParent({ type: 'permission-result', id, result: 'granted' })

    expect(await promise).toBe('granted')
  })

  it('ignores messages whose source is not the parent window', async () => {
    const { shellRequestPermission } = await import('./shell-bridge')

    const promise = shellRequestPermission('accounts/read')
    const id = parentPostMessage.mock.calls[0][0].id

    // A message from some other window (sibling iframe, popup, embedded frame)
    // carries a different source and must be dropped by the bridge guard.
    const spoof = new MessageEvent('message', {
      data: { type: 'permission-result', id, result: 'granted' },
    })
    Object.defineProperty(spoof, 'source', {
      value: { notTheParent: true },
      configurable: true,
    })
    window.dispatchEvent(spoof)

    // The spoofed result must not resolve the promise.
    const settled = await Promise.race([promise, Promise.resolve('pending')])
    expect(settled).toBe('pending')

    // A genuine parent-sourced reply still resolves it.
    dispatchFromParent({ type: 'permission-result', id, result: 'granted' })
    expect(await promise).toBe('granted')
  })
})

describe('shellNavigateBack', () => {
  it("asks the shell to go back, and takes the page's way out where it has nowhere to go", async () => {
    const { shellNavigateBack } = await import('./shell-bridge')
    const otherwise = vi.fn()
    shellNavigateBack(otherwise)
    expect(parentPostMessage).toHaveBeenCalledWith(
      { type: 'navigate-back' },
      window.location.origin
    )
    expect(otherwise).not.toHaveBeenCalled()

    // THE POINT: a refusal runs the page's own way out, once.
    dispatchFromParent({ type: 'navigate-back-refused' })
    dispatchFromParent({ type: 'navigate-back-refused' })
    expect(otherwise).toHaveBeenCalledTimes(1)
  })

  it('takes the way out of the latest back only, and none from another frame', async () => {
    const { shellNavigateBack } = await import('./shell-bridge')
    const first = vi.fn()
    const second = vi.fn()
    shellNavigateBack(first)
    shellNavigateBack(second)
    // A message from anything but the shell is not its answer.
    const spoof = new MessageEvent('message', {
      data: { type: 'navigate-back-refused' },
      origin: window.location.origin,
    })
    window.dispatchEvent(spoof)
    expect(second).not.toHaveBeenCalled()
    dispatchFromParent({ type: 'navigate-back-refused' })
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
  })
})

// What moves the shell's chrome goes on the page's own channel once the shell
// says it takes it there: through the frame's window, it could come from any
// page the frame holds later.
describe('shellChrome', () => {
  const ready = async (init: Record<string, unknown>) => {
    const bridge = await import('./shell-bridge')
    const waiting = bridge.initShellBridge()
    dispatchFromParent({ type: 'init', token: 't', inShell: true, ...init })
    await waiting
    parentPostMessage.mockClear()
    return bridge
  }

  it('sends on the channel to a shell that takes it there', async () => {
    const send = vi.fn()
    Object.defineProperty(window, '__mochi_send', {
      configurable: true,
      value: send,
    })
    try {
      const bridge = await ready({ chrome: true })
      bridge.shellSetTitle('Feeds')
      bridge.shellNavigateExternal('/settings/')
      bridge.shellSetImmersive(true)
      expect(send.mock.calls.map(([message]) => message.type)).toEqual([
        'title',
        'navigate-external',
        'immersive',
      ])
      expect(parentPostMessage).not.toHaveBeenCalled()
    } finally {
      delete (window as unknown as { __mochi_send?: unknown }).__mochi_send
    }
  })

  // The shell keeps the width for every app, so it is chrome like the
  // sidebar's open state: a shell that takes chrome on the channel reads it
  // from nowhere else.
  it('sends the sidebar width on the channel to a shell that takes it there', async () => {
    const send = vi.fn()
    Object.defineProperty(window, '__mochi_send', {
      configurable: true,
      value: send,
    })
    try {
      const bridge = await ready({ chrome: true })
      bridge.shellSetSidebarWidth(320)
      bridge.shellSetSidebarWidth(null)
      expect(send.mock.calls.map(([message]) => message)).toEqual([
        { type: 'sidebar-width', width: 320 },
        { type: 'sidebar-width', width: null },
      ])
      expect(parentPostMessage).not.toHaveBeenCalled()
    } finally {
      delete (window as unknown as { __mochi_send?: unknown }).__mochi_send
    }
  })

  it('sends through the window to a shell that does not say so', async () => {
    const send = vi.fn()
    Object.defineProperty(window, '__mochi_send', {
      configurable: true,
      value: send,
    })
    try {
      const bridge = await ready({})
      bridge.shellSetTitle('Feeds')
      expect(send).not.toHaveBeenCalled()
      expect(parentPostMessage).toHaveBeenCalledWith(
        { type: 'title', title: 'Feeds' },
        window.location.origin
      )
    } finally {
      delete (window as unknown as { __mochi_send?: unknown }).__mochi_send
    }
  })

  // A page sends its title as it mounts, before the shell's init has come.
  const chromeTypes = () =>
    parentPostMessage.mock.calls
      .map(([message]) => (message as { type: string }).type)
      .filter((type) => type !== 'ready')

  it('holds what it sends before the init, and sends it on the channel once the init says so', async () => {
    const send = vi.fn()
    Object.defineProperty(window, '__mochi_send', {
      configurable: true,
      value: send,
    })
    try {
      const bridge = await import('./shell-bridge')
      const waiting = bridge.initShellBridge()
      bridge.shellSetTitle('Mochi')
      bridge.shellSetImmersive(true)
      bridge.shellNavigateExternal('/settings/')
      bridge.shellSetTitle('Feeds')
      bridge.shellNavigateExternal('/people/')
      expect(send).not.toHaveBeenCalled()
      expect(chromeTypes()).toEqual([])

      dispatchFromParent({ type: 'init', token: 't', inShell: true, chrome: true })
      await waiting
      // The title keeps only its latest; each navigation keeps its place.
      expect(send.mock.calls.map(([message]) => message)).toEqual([
        { type: 'title', title: 'Feeds' },
        { type: 'immersive', on: true },
        { type: 'navigate-external', url: '/settings/' },
        { type: 'navigate-external', url: '/people/' },
      ])
      expect(chromeTypes()).toEqual([])

      bridge.shellSetTitle('Posts')
      expect(send).toHaveBeenLastCalledWith({ type: 'title', title: 'Posts' })
    } finally {
      delete (window as unknown as { __mochi_send?: unknown }).__mochi_send
    }
  })

  it('sends what it held through the window when the init does not say so', async () => {
    const send = vi.fn()
    Object.defineProperty(window, '__mochi_send', {
      configurable: true,
      value: send,
    })
    try {
      const bridge = await import('./shell-bridge')
      const waiting = bridge.initShellBridge()
      bridge.shellSetTitle('Feeds')
      expect(chromeTypes()).toEqual([])
      dispatchFromParent({ type: 'init', token: 't', inShell: true })
      await waiting
      expect(send).not.toHaveBeenCalled()
      expect(parentPostMessage).toHaveBeenCalledWith(
        { type: 'title', title: 'Feeds' },
        window.location.origin
      )
    } finally {
      delete (window as unknown as { __mochi_send?: unknown }).__mochi_send
    }
  })

  it('holds no more than its bound before the init', async () => {
    const send = vi.fn()
    Object.defineProperty(window, '__mochi_send', {
      configurable: true,
      value: send,
    })
    try {
      const bridge = await import('./shell-bridge')
      const waiting = bridge.initShellBridge()
      for (let i = 0; i < 40; i++) bridge.shellNavigateExternal(`/feeds/${i}`)
      dispatchFromParent({ type: 'init', token: 't', inShell: true, chrome: true })
      await waiting
      expect(send).toHaveBeenCalledTimes(32)
      expect(send).toHaveBeenLastCalledWith({
        type: 'navigate-external',
        url: '/feeds/31',
      })
    } finally {
      delete (window as unknown as { __mochi_send?: unknown }).__mochi_send
    }
  })

  it('sends at once through the window from a page served with no channel', async () => {
    const bridge = await import('./shell-bridge')
    void bridge.initShellBridge()
    bridge.shellSetTitle('Feeds')
    expect(parentPostMessage).toHaveBeenCalledWith(
      { type: 'title', title: 'Feeds' },
      window.location.origin
    )
  })
})

// A page running as the top window, opened straight from a link: the tab
// holds no page before it, and history.back() does nothing there.
describe('shellNavigateBack in the top window', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'parent', {
      configurable: true,
      get() {
        return window
      },
    })
  })

  it("takes the page's way out where the tab has nowhere to go back to", async () => {
    const { shellNavigateBack } = await import('./shell-bridge')
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {})
    const length = vi.spyOn(window.history, 'length', 'get')
    try {
      const otherwise = vi.fn()
      length.mockReturnValue(1)
      shellNavigateBack(otherwise)
      expect(otherwise).toHaveBeenCalledTimes(1)
      expect(back).not.toHaveBeenCalled()

      length.mockReturnValue(3)
      shellNavigateBack(otherwise)
      expect(back).toHaveBeenCalledTimes(1)
      expect(otherwise).toHaveBeenCalledTimes(1)
      expect(parentPostMessage).not.toHaveBeenCalled()
    } finally {
      back.mockRestore()
      length.mockRestore()
    }
  })
})

describe('isInShell', () => {
  it('returns true when in a sandboxed iframe', async () => {
    const { isInShell } = await import('./shell-bridge')
    expect(isInShell()).toBe(true)
  })
})

describe('theme value rules', () => {
  it('accepts custom properties and rejects ordinary ones', async () => {
    const { isThemeProperty } = await import('./shell-bridge')
    expect(isThemeProperty('--primary-l')).toBe(true)
    expect(isThemeProperty('--hue')).toBe(true)
    expect(isThemeProperty('display')).toBe(false)
    expect(isThemeProperty('pointer-events')).toBe(false)
    expect(isThemeProperty('font-size')).toBe(false)
  })

  it('rejects every value that was verified fetching in a browser', async () => {
    const { isFetchingValue } = await import('./shell-bridge')
    for (const value of [
      'url(https://evil.example/beacon)',
      'url(/themes/waves.svg)',
      'url(h\\74tp://evil.example/x)',
      '\\75rl(http://evil.example/x)',
      "image-set('https://evil.example/x' 1x)",
      "-webkit-image-set(url('https://evil.example/x') 1x)",
      'u/*x*/rl(https://evil.example/x)',
    ]) {
      expect(isFetchingValue(value)).toBe(true)
    }
    // Legitimate theme values must survive, or the filter has eaten the feature.
    for (const value of [
      '0.55',
      '100% 420px',
      'radial-gradient(ellipse at top, color-mix(in oklch, var(--primary) 12%, transparent), transparent 70%)',
      '0 1px 2px rgba(0, 0, 0, 0.1)',
    ]) {
      expect(isFetchingValue(value)).toBe(false)
    }
  })

  it('bounds font-size to a usable range', async () => {
    const { isThemeFontSize } = await import('./shell-bridge')
    expect(isThemeFontSize('87.5%')).toBe(true)
    expect(isThemeFontSize('100%')).toBe(true)
    expect(isThemeFontSize('125%')).toBe(true)
    // Content-hiding and chrome-hiding values, and non-percentages.
    expect(isThemeFontSize('0.01%')).toBe(false)
    expect(isThemeFontSize('9999%')).toBe(false)
    expect(isThemeFontSize('1px')).toBe(false)
    expect(isThemeFontSize('inherit')).toBe(false)
  })

  // The trusted shell root is installed from the server's own resolution of the
  // preference, never from an app's posted values - a shell that installed them
  // could paint the permission dialog's text in its background colour.
  it.skipIf(!existsSync(SHELL))(
    'leaves the trusted shell root to the server instead of copying these rules (needs the umbrella checkout)',
    () => {
      const shell = readFileSync(SHELL, 'utf8')

      // The root is installed from the server's declarations, re-read whenever
      // an app reports that the preference changed.
      expect(shell).toContain('function applyThemeDeclarations')
      expect(shell).toContain('function refreshTheme')
      expect(shell).toContain('refreshTheme();')
      // And never from the reporting app's own values.
      expect(shell).not.toContain('applyThemeVars(data.colorTheme)')
      expect(shell).not.toContain('theme.overrides')
    }
  )
})

describe('authenticatedUrl', () => {
  // The document is the chat app's page, as it would be inside the shell:
  // the token belongs to chat and to nothing else on this origin.
  beforeEach(() => {
    window.history.replaceState(null, '', '/chat/abc')
  })
  afterEach(() => {
    window.history.replaceState(null, '', '/')
  })

  // Load the bridge and drive it to the initialised in-shell state, which is
  // the only state in which authenticatedUrl adds anything, with an app token
  // and the asset token given.
  async function loadInShell(
    asset = 'test-token',
    init: Record<string, unknown> = {}
  ) {
    const bridge = await import('./shell-bridge')
    const ready = bridge.initShellBridge()
    dispatchFromParent({
      type: 'init',
      token: 'app-token',
      asset,
      inShell: true,
      ...init,
    })
    await ready
    return bridge
  }

  it('appends the token to a same-origin path', async () => {
    const { authenticatedUrl } = await loadInShell()
    // Positive control: proves the in-shell state was reached at all, so a
    // later "unchanged" assertion means refusal rather than an inert bridge.
    expect(authenticatedUrl('/chat/abc/-/attachments/1')).toBe(
      '/chat/abc/-/attachments/1?token=test-token'
    )
  })

  it('keeps an existing query string', async () => {
    const { authenticatedUrl } = await loadInShell()
    expect(authenticatedUrl('/chat/x?a=1')).toBe('/chat/x?a=1&token=test-token')
  })

  it('percent-encodes the token', async () => {
    const { authenticatedUrl } = await loadInShell('a/b+c=d')
    expect(authenticatedUrl('/chat/x')).toBe('/chat/x?token=a%2Fb%2Bc%3Dd')
  })

  it('strips a Bearer prefix', async () => {
    const { authenticatedUrl } = await loadInShell('Bearer abc123')
    expect(authenticatedUrl('/chat/x')).toBe('/chat/x?token=abc123')
  })

  // A URL is copied, logged and kept, so what goes in one is the short-lived
  // read-only token, never the app token that authorizes every action for a
  // year.
  it('puts the asset token in the URL, not the app token', async () => {
    const { authenticatedUrl } = await loadInShell('asset-token')
    expect(authenticatedUrl('/chat/x')).toBe('/chat/x?token=asset-token')
  })

  it('takes the refreshed asset token, which expires long before the app token', async () => {
    const { authenticatedUrl } = await loadInShell('first-asset')
    dispatchFromParent({
      type: 'token-refresh',
      token: 'app-token',
      asset: 'second-asset',
    })
    expect(authenticatedUrl('/chat/x')).toBe('/chat/x?token=second-asset')
  })

  // The shell sends an empty asset token when its mint failed; the URL keeps
  // the one held rather than losing its token.
  it('keeps the asset token held when a refresh carries none', async () => {
    const { authenticatedUrl } = await loadInShell('first-asset')
    dispatchFromParent({ type: 'token-refresh', token: 'app-token', asset: '' })
    expect(authenticatedUrl('/chat/x')).toBe('/chat/x?token=first-asset')
  })

  // The shell mounts every app on one origin. A same-origin check alone
  // would hand chat's token to a markdown image whose source names another
  // app's action, which then runs as this reader.
  it('does not add the token to another app on the same origin', async () => {
    const { authenticatedUrl } = await loadInShell()
    expect(authenticatedUrl('/forums/-/list')).toBe('/forums/-/list')
    expect(authenticatedUrl('/people/abc/-/avatar')).toBe(
      '/people/abc/-/avatar'
    )
  })

  it('does not add the token to a bare entity route', async () => {
    const { authenticatedUrl } = await loadInShell()
    expect(authenticatedUrl('/9AbCdEfGh/-/style')).toBe('/9AbCdEfGh/-/style')
  })

  it('does not mistake a sibling prefix for the app', async () => {
    const { authenticatedUrl } = await loadInShell()
    expect(authenticatedUrl('/chatter/-/x')).toBe('/chatter/-/x')
  })

  it('adds the token to a relative path, which resolves under the app', async () => {
    const { authenticatedUrl } = await loadInShell()
    expect(authenticatedUrl('attachments/1')).toBe(
      'attachments/1?token=test-token'
    )
  })

  it('on a domain route the origin is the entity, so its own resources qualify', async () => {
    window.history.replaceState(null, '', '/')
    const { authenticatedUrl } = await loadInShell('test-token', {
      domain: { fingerprint: '9AbCdEfGh' },
    })
    expect(authenticatedUrl('/-/attachments/1')).toBe(
      '/-/attachments/1?token=test-token'
    )
  })

  // A host can carry several routes: example.org/ for one entity and
  // example.org/shop for another app. The page's own are under the path its
  // route matched, which core names in the mochi:domain meta of a page it
  // serves outside the shell, where no token is added to anything.
  it('outside the shell, on a route beside others on its host, only that route is its own', async () => {
    Object.defineProperty(window, 'parent', {
      configurable: true,
      get() {
        return window
      },
    })
    const route = document.createElement('meta')
    route.name = 'mochi:domain'
    route.content = '/shop'
    document.head.append(route)
    try {
      window.history.replaceState(null, '', '/shop/')
      const { authenticatedUrl, isInShell, isOwnResource } = await import(
        './shell-bridge'
      )
      expect(isInShell()).toBe(false)
      expect(isOwnResource('/shop/-/attachments/1')).toBe(true)
      expect(isOwnResource('/-/attachments/1')).toBe(false)
      expect(isOwnResource('/blog/-/x')).toBe(false)
      expect(authenticatedUrl('/shop/-/attachments/1')).toBe(
        '/shop/-/attachments/1'
      )
    } finally {
      route.remove()
    }
  })

  // A core that names no path in the init leaves the frame taking the whole
  // host as its route, so another route's resources on that host pass as its
  // own and are given its token.
  it('in the frame, with no path in the init, takes the whole host as the route', async () => {
    window.history.replaceState(null, '', '/shop/')
    const { authenticatedUrl, isOwnResource } = await loadInShell(
      'test-token',
      { domain: { fingerprint: '9AbCdEfGh' } }
    )
    expect(isOwnResource('/shop/-/attachments/1')).toBe(true)
    expect(isOwnResource('/blog/-/x')).toBe(true)
    expect(authenticatedUrl('/blog/-/x')).toBe('/blog/-/x?token=test-token')
  })

  // The shell's frame carries no metas: the route's path comes in the init.
  it('in the frame, takes the route from the init', async () => {
    window.history.replaceState(null, '', '/shop/')
    const { authenticatedUrl, isOwnResource } = await loadInShell(
      'test-token',
      { domain: { method: 'app', path: '/shop' } }
    )
    expect(isOwnResource('/shop/-/attachments/1')).toBe(true)
    expect(isOwnResource('/-/attachments/1')).toBe(false)
    expect(authenticatedUrl('/-/attachments/1')).toBe('/-/attachments/1')
    expect(authenticatedUrl('/shop/-/attachments/1')).toBe(
      '/shop/-/attachments/1?token=test-token'
    )
    const paths = await import('./app-path')
    expect(paths.getRouterBasepath()).toBe('/shop/')
    expect(paths.getApiBasepath()).toBe('/shop/-/')
  })

  it("never adds the token to core's own routes on a whole-domain route", async () => {
    window.history.replaceState(null, '', '/')
    const { authenticatedUrl } = await loadInShell('test-token', {
      domain: { fingerprint: '9AbCdEfGh' },
    })
    expect(authenticatedUrl('/_/identity')).toBe('/_/identity')
  })

  it('does not add the token to a protocol-relative URL', async () => {
    const { authenticatedUrl } = await loadInShell()
    expect(authenticatedUrl('//attacker.example/image')).toBe(
      '//attacker.example/image'
    )
  })

  it('does not add the token to an absolute foreign URL', async () => {
    const { authenticatedUrl } = await loadInShell()
    expect(authenticatedUrl('https://attacker.example/image')).toBe(
      'https://attacker.example/image'
    )
  })

  it('does not add the token to a non-HTTP scheme', async () => {
    const { authenticatedUrl } = await loadInShell()
    expect(authenticatedUrl('data:image/png;base64,AAAA')).toBe(
      'data:image/png;base64,AAAA'
    )
    expect(authenticatedUrl('javascript:alert(1)')).toBe('javascript:alert(1)')
  })

  it('returns the URL unchanged outside the shell', async () => {
    Object.defineProperty(window, 'parent', {
      configurable: true,
      get: () => window,
    })
    const { authenticatedUrl } = await import('./shell-bridge')
    expect(authenticatedUrl('/chat/abc/-/attachments/1')).toBe(
      '/chat/abc/-/attachments/1'
    )
  })

  it('returns the URL unchanged when the shell supplied no asset token', async () => {
    const { authenticatedUrl } = await loadInShell('')
    expect(authenticatedUrl('/chat/x')).toBe('/chat/x')
  })
})

// A copy can carry, beside its plain text, formats a page of this browser
// reads back on paste: they ride on the copy event the page's own copy fires.
describe('clipboard write with further formats', () => {
  it('sets the plain text and each format on the copy event', async () => {
    Object.defineProperty(window, 'parent', {
      configurable: true,
      get: () => window,
    })
    const set: Record<string, string> = {}
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: () => {
        const event = new Event('copy', { cancelable: true })
        Object.defineProperty(event, 'clipboardData', {
          value: { setData: (type: string, value: string) => (set[type] = value) },
        })
        document.dispatchEvent(event)
        return event.defaultPrevented
      },
    })
    const { shellClipboardWrite } = await import('./shell-bridge')
    expect(
      await shellClipboardWrite('a star', { 'application/x-test': '\\*a\\* star' })
    ).toBe(true)
    expect(set).toEqual({
      'text/plain': 'a star',
      'application/x-test': '\\*a\\* star',
    })
    // A later copy with none sets nothing of its own.
    for (const key of Object.keys(set)) delete set[key]
    document.execCommand('copy')
    expect(set).toEqual({})
  })
})

// The shell answers these only when it is not mid-navigation and new enough
// to carry the handler. Without a deadline the caller's pending state never
// clears: a copy button that spins for good, a step-up dialog that never
// re-enables.
describe('bridge relays settle without an answer', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    // jsdom has no execCommand; the clipboard relay must fall through to the
    // shell rather than copy locally for this test to exercise the relay.
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: () => false,
    })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('clipboard.write resolves false when the shell never answers', async () => {
    const { shellClipboardWrite } = await import('./shell-bridge')
    const promise = shellClipboardWrite('hello')
    expect(
      parentPostMessage.mock.calls.some((c) => c[0]?.type === 'clipboard.write')
    ).toBe(true)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await promise).toBe(false)
  })

  it('clipboard.write still takes the shell answer inside the deadline', async () => {
    const { shellClipboardWrite } = await import('./shell-bridge')
    const promise = shellClipboardWrite('hello')
    const id = parentPostMessage.mock.calls.find(
      (c) => c[0]?.type === 'clipboard.write'
    )?.[0].id
    dispatchFromParent({ type: 'clipboard.result', id, ok: true })
    expect(await promise).toBe(true)
  })

  it('a passkey ceremony rejects with TimeoutError after its own timeout plus grace', async () => {
    const { shellWebauthnGet } = await import('./shell-bridge')
    const promise = shellWebauthnGet({ timeout: 1_000 })
    const settled = vi.fn()
    promise.then(settled, settled)
    await vi.advanceTimersByTimeAsync(5_900)
    expect(settled).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(200)
    await expect(promise).rejects.toMatchObject({ name: 'TimeoutError' })
  })

  it('a passkey ceremony with no server timeout waits a minute, not forever', async () => {
    const { shellWebauthnCreate } = await import('./shell-bridge')
    const promise = shellWebauthnCreate({})
    const rejected = expect(promise).rejects.toMatchObject({
      name: 'TimeoutError',
    })
    await vi.advanceTimersByTimeAsync(65_000)
    await rejected
  })
})

// A cancel that names no recording means "cancel whatever is pending". Two
// such calls in flight at once used to share one callback slot: the second
// overwrote the first, and the shell's single answer could satisfy only one.
describe('shellMicCancel', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('answers every id-less cancel from one mic.cancelled', async () => {
    const { shellMicCancel } = await import('./shell-bridge')
    const first = shellMicCancel()
    const second = shellMicCancel()
    dispatchFromParent({ type: 'mic.cancelled', requestId: 0 })
    await expect(first).resolves.toBeUndefined()
    await expect(second).resolves.toBeUndefined()
  })

  it('does not let an id-less answer settle a cancel that named a recording', async () => {
    const { shellMicCancel } = await import('./shell-bridge')
    const named = shellMicCancel(7)
    const settled = vi.fn()
    named.then(settled, settled)
    dispatchFromParent({ type: 'mic.cancelled', requestId: 0 })
    await Promise.resolve()
    expect(settled).not.toHaveBeenCalled()
    dispatchFromParent({ type: 'mic.cancelled', requestId: 7 })
    await expect(named).resolves.toBeUndefined()
  })
})

// The child stops waiting for `init` after 5s, but the shell's own ready
// watchdog is 10s — twice that — so init landing in the 5-10s window is
// ordinary, not pathological. Removing the listener at the timeout discarded
// it permanently and the app ran tokenless until the ten-minute refresh.
describe('initShellBridge', () => {
  it('accepts init that arrives before the timeout', async () => {
    const { initShellBridge } = await import('./shell-bridge')
    const pending = initShellBridge()
    dispatchFromParent({ type: 'init', token: 'early', inShell: true })
    await expect(pending).resolves.toMatchObject({
      token: 'early',
      inShell: true,
    })
  })

  it('resolves with an empty token when the shell never answers', async () => {
    vi.useFakeTimers()
    try {
      const { initShellBridge } = await import('./shell-bridge')
      const pending = initShellBridge()
      vi.advanceTimersByTime(5000)
      await expect(pending).resolves.toMatchObject({ token: '', inShell: true })
    } finally {
      vi.useRealTimers()
    }
  })

  it('still applies init that arrives after the timeout', async () => {
    vi.useFakeTimers()
    try {
      const { initShellBridge, getShellInitData } =
        await import('./shell-bridge')
      const pending = initShellBridge()
      vi.advanceTimersByTime(5000)
      const settled = await pending
      expect(settled.token).toBe('')

      dispatchFromParent({ type: 'init', token: 'late', inShell: true })

      // Visible through the cached accessor...
      expect(getShellInitData()?.token).toBe('late')
      // ...and through the object an earlier caller already holds, which is
      // the only way a component that awaited the promise sees it. The bridge
      // fills the resolved object in place for exactly that reason.
      expect(settled.token).toBe('late')
    } finally {
      vi.useRealTimers()
    }
  })

  it('ignores a late init that did not come from the shell', async () => {
    vi.useFakeTimers()
    try {
      const { initShellBridge, getShellInitData } =
        await import('./shell-bridge')
      const pending = initShellBridge()
      vi.advanceTimersByTime(5000)
      await pending

      // Same payload, but not stamped with the parent as its source.
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'init', token: 'injected', inShell: true },
        })
      )
      expect(getShellInitData()?.token).toBe('')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('installShellNavigationSync', () => {
  let nativeReplaceState: History['replaceState']
  let nativePushState: History['pushState']

  beforeEach(() => {
    nativeReplaceState = history.replaceState
    nativePushState = history.pushState
  })

  afterEach(() => {
    history.replaceState = nativeReplaceState
    history.pushState = nativePushState
  })

  it('relays the requested URL when WebKit refuses the path change', async () => {
    // WebKit blocks a path change from the sandboxed iframe's opaque origin.
    history.replaceState = () => {
      throw new DOMException(
        'Paths and fragments must match for a sandboxed document.',
        'SecurityError'
      )
    }
    const { installShellNavigationSync } = await import('./shell-bridge')
    installShellNavigationSync()

    expect(() =>
      history.replaceState(null, '', '/projects/abc/123?view=list&_shell=1')
    ).not.toThrow()
    history.pushState(null, '', '/projects/abc')

    expect(parentPostMessage.mock.calls.map((call) => call[0])).toEqual([
      { type: 'navigate', path: '/projects/abc/123?view=list', replace: true },
      { type: 'navigate', path: '/projects/abc', replace: false },
    ])
  })

  it("keeps page-load-recovery's reload mark out of the shell's address", async () => {
    history.replaceState = () => {}
    const { installShellNavigationSync } = await import('./shell-bridge')
    installShellNavigationSync()

    history.replaceState(null, '', '/apps/routing/classes?_reload=1&_shell=1')

    expect(parentPostMessage.mock.calls.map((call) => call[0])).toEqual([
      { type: 'navigate', path: '/apps/routing/classes', replace: true },
    ])
  })

  it('still throws errors other than the sandbox refusal', async () => {
    history.replaceState = () => {
      throw new TypeError('bad state')
    }
    const { installShellNavigationSync } = await import('./shell-bridge')
    installShellNavigationSync()

    expect(() => history.replaceState(null, '', '/projects/abc')).toThrow(
      TypeError
    )
    expect(parentPostMessage).not.toHaveBeenCalled()
  })
})

// A frame that navigates itself stays the same window, and the shell cannot
// see where it went. The page tells it: 'ready' names the page's own path,
// and 'leaving' goes as the page does, so the shell ends its requests before
// the next page can hear their answers.
describe('initShellBridge tells the shell where the page is and when it goes', () => {
  afterEach(() => window.history.replaceState({}, '', '/'))

  it('names its own path in ready', async () => {
    window.history.replaceState({}, '', '/feeds/abc?view=1#top')
    const { initShellBridge } = await import('./shell-bridge')
    void initShellBridge()
    expect(parentPostMessage).toHaveBeenCalledWith(
      { type: 'ready', path: '/feeds/abc?view=1#top' },
      window.location.origin
    )
  })

  it('says leaving as the page goes', async () => {
    const { initShellBridge } = await import('./shell-bridge')
    void initShellBridge()
    parentPostMessage.mockClear()
    window.dispatchEvent(new Event('pagehide'))
    expect(parentPostMessage).toHaveBeenCalledWith(
      { type: 'leaving' },
      window.location.origin
    )
  })
})

// A link followed inside the frame navigates it in place, past the shell. The
// interceptor sends another host's links to a new tab and routes another
// app's through the shell, judging each as the browser will resolve it:
// //host/path matched neither of its tests of the text and loaded in place.
describe('installShellLinkInterceptor', () => {
  beforeEach(() => window.history.replaceState({}, '', '/feeds/abc'))
  afterEach(() => {
    document.body.innerHTML = ''
    window.history.replaceState({}, '', '/')
  })

  async function click(href: string) {
    const { installShellLinkInterceptor } = await import('./shell-bridge')
    installShellLinkInterceptor()
    const link = document.createElement('a')
    link.setAttribute('href', href)
    document.body.appendChild(link)
    const event = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      button: 0,
    })
    link.dispatchEvent(event)
    const routed = parentPostMessage.mock.calls
      .map((call) => call[0] as { type?: string; url?: string })
      .filter((message) => message.type === 'navigate-external')
    return { link, event, routed }
  }

  it.each([
    ['protocol-relative', '//evil.example/settings/'],
    ['backslash', '/\\evil.example/settings/'],
    ['tab inside the slashes', '/\t/evil.example/settings/'],
    ['absolute', 'https://evil.example/settings/'],
  ])('sends a %s link to another host to a new tab', async (_name, href) => {
    const { link, event, routed } = await click(href)
    expect(link.getAttribute('target')).toBe('_blank')
    expect(event.defaultPrevented).toBe(false)
    expect(routed).toEqual([])
  })

  // A link to this server written out whole, as remote HTML carries it,
  // would otherwise load inside the frame: the scheme's case is the
  // author's, and the browser follows HTTPS:// as https://.
  it.each([
    ['lower case', `${window.location.origin}/feeds/x`],
    ['upper case', `${window.location.origin.toUpperCase()}/feeds/x`],
  ])('sends an absolute link to this server in %s to a new tab', async (_name, href) => {
    const { link, event, routed } = await click(href)
    expect(link.getAttribute('target')).toBe('_blank')
    expect(event.defaultPrevented).toBe(false)
    expect(routed).toEqual([])
  })

  it.each([
    ['absolute path', '/settings/x', '/settings/x'],
    ['relative path', '../../settings/x?y=1', '/settings/x?y=1'],
  ])(
    'routes a link to another app by its %s through the shell',
    async (_name, href, path) => {
      const { link, event, routed } = await click(href)
      expect(event.defaultPrevented).toBe(true)
      expect(routed).toContainEqual(expect.objectContaining({ url: path }))
      expect(link.getAttribute('target')).toBeNull()
    }
  )

  it.each([
    ['same app', '/feeds/other'],
    ['relative same app', 'other'],
    ['mail', 'mailto:someone@example.com'],
  ])('leaves a %s link alone', async (_name, href) => {
    const { link, event, routed } = await click(href)
    expect(event.defaultPrevented).toBe(false)
    expect(routed).toEqual([])
    expect(link.getAttribute('target')).toBeNull()
  })
})

describe('shellDownload in the top window', () => {
  // A page outside the shell: an anonymous visitor's, as a browser embedded in
  // another app (an Android WebView) shows it.
  let links: { href: string; download: string }[]

  beforeEach(() => {
    Object.defineProperty(window, 'parent', {
      configurable: true,
      get() {
        return window
      },
    })
    links = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(
      function (this: HTMLAnchorElement) {
        links.push({ href: this.href, download: this.download })
      }
    )
    URL.createObjectURL = vi.fn(() => 'blob:mochi/file')
    URL.revokeObjectURL = vi.fn()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it("follows a link to this origin's file within the tap, fetching nothing", async () => {
    const fetched = vi.fn()
    vi.stubGlobal('fetch', fetched)
    const { shellDownload } = await import('./shell-bridge')

    const pending = shellDownload('/feeds/feed/-/attachments/one', 'picture.png')

    // THE POINT: the link is followed before anything is awaited, and names
    // the file's own address, which an embedding app can fetch; a blob's
    // address it cannot.
    expect(links).toEqual([
      {
        href: window.location.origin + '/feeds/feed/-/attachments/one',
        download: 'picture.png',
      },
    ])
    expect(fetched).not.toHaveBeenCalled()
    expect(await pending).toBe(true)
  })

  it("fetches another origin's file rather than leaving the page for it", async () => {
    const fetched = vi.fn(() =>
      Promise.resolve(new Response('x', { status: 200 }))
    )
    vi.stubGlobal('fetch', fetched)
    const { shellDownload } = await import('./shell-bridge')

    const saved = await shellDownload(
      'https://elsewhere.example/picture.png',
      'picture.png'
    )

    expect(fetched).toHaveBeenCalledTimes(1)
    expect(String((fetched.mock.calls[0] as unknown[])[0])).toBe(
      'https://elsewhere.example/picture.png'
    )
    expect(saved).toBe(true)
    // A link to it would open it in place of the page: only its blob is saved.
    expect(links).toEqual([{ href: 'blob:mochi/file', download: 'picture.png' }])
  })
})
