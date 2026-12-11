// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// shell-storage only registers a pending resolver when isInShell() is true, so
// every test here simulates the sandboxed iframe the same way shell-bridge's
// suite does: parent !== window, and parent.document throws SecurityError.

let parentPostMessage: ReturnType<typeof vi.fn>
let parentStub: {
  postMessage: ReturnType<typeof vi.fn>
  readonly document: never
}

beforeEach(() => {
  parentPostMessage = vi.fn()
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
  vi.useRealTimers()
  Object.defineProperty(window, 'parent', {
    configurable: true,
    get() {
      return window
    },
  })
  vi.resetModules()
})

function dispatchFrom(
  source: unknown,
  data: unknown,
  origin: string = window.location.origin
) {
  const event = new MessageEvent('message', { data, origin })
  Object.defineProperty(event, 'source', { value: source, configurable: true })
  window.dispatchEvent(event)
}

// What `promise` settled to, or 'PENDING'. Waits on a real timer: getItem's
// outer promise adopts the listener's, and the adoption ticks would read as
// 'PENDING' even when a value leaked.
const NOTHING = Symbol('nothing')
async function settledValue<T>(promise: Promise<T>): Promise<T | 'PENDING'> {
  let seen: T | typeof NOTHING = NOTHING
  void promise.then((value) => {
    seen = value
  })
  await new Promise((resolve) => setTimeout(resolve, 0))
  return seen === NOTHING ? 'PENDING' : (seen as T)
}

describe('shell-storage getItem', () => {
  it('asks the shell and resolves from its reply', async () => {
    const { getItem } = await import('./shell-storage')
    const pending = getItem('key')

    // Positive control: the read really did go out as a shell request, so a
    // "did not resolve" assertion below means the reply was refused rather
    // than that no request was ever registered.
    expect(parentPostMessage).toHaveBeenCalledTimes(1)
    const sent = parentPostMessage.mock.calls[0][0]
    expect(sent.type).toBe('storage.get')
    expect(sent.key).toBe('key')

    dispatchFrom(window.parent, {
      type: 'storage.result',
      id: sent.id,
      value: 'genuine',
    })
    expect(await pending).toBe('genuine')
  })

  // In a shell frame, core's frame shim provides the page's own channel
  // (__mochi_send), and the shell takes storage requests on it alone.
  it('asks on the page’s own channel where the shim provides one', async () => {
    const send = vi.fn()
    Object.defineProperty(window, '__mochi_send', {
      configurable: true,
      value: send,
    })
    try {
      const { getItem, setItem } = await import('./shell-storage')
      void getItem('key')
      setItem('key', 'value')
      expect(send.mock.calls.map(([message]) => message.type)).toEqual([
        'storage.get',
        'storage.set',
      ])
      // THE POINT: none through the frame's window.
      expect(parentPostMessage).not.toHaveBeenCalled()
    } finally {
      delete (window as unknown as { __mochi_send?: unknown }).__mochi_send
    }
  })

  it('ignores a reply forged by another window', async () => {
    const { getItem } = await import('./shell-storage')
    const pending = getItem('key')
    const sent = parentPostMessage.mock.calls[0][0]

    // A sibling frame or popup guessing the counter-based id.
    dispatchFrom(
      { name: 'not-the-shell' },
      {
        type: 'storage.result',
        id: sent.id,
        value: 'forged',
      }
    )
    expect(await settledValue(pending)).toBe('PENDING')

    // Still answerable by the real shell afterwards — the forged message must
    // not have consumed the pending resolver on its way to being ignored.
    dispatchFrom(window.parent, {
      type: 'storage.result',
      id: sent.id,
      value: 'genuine',
    })
    expect(await pending).toBe('genuine')
  })

  it('ignores a reply forged by the window itself', async () => {
    const { getItem } = await import('./shell-storage')
    const pending = getItem('key')
    const sent = parentPostMessage.mock.calls[0][0]

    dispatchFrom(window, {
      type: 'storage.result',
      id: sent.id,
      value: 'forged',
    })
    expect(await settledValue(pending)).toBe('PENDING')
  })

  it('ignores a message of another type from the shell', async () => {
    const { getItem } = await import('./shell-storage')
    const pending = getItem('key')
    const sent = parentPostMessage.mock.calls[0][0]

    dispatchFrom(window.parent, {
      type: 'init',
      id: sent.id,
      value: 'wrong-type',
    })
    expect(await settledValue(pending)).toBe('PENDING')
  })

  it('tells a read the shell did not answer in time from nothing stored, and getItem still reads it as nothing', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { getItem, readItem } = await import('./shell-storage')
    const unanswered = readItem('key')
    const plain = getItem('key')
    await vi.advanceTimersByTimeAsync(2000)
    vi.useRealTimers()
    expect(await unanswered).toBeUndefined()
    expect(await plain).toBeNull()

    // Asked again, it reads the shell's reply, and the late reply to the read
    // that timed out is not taken for it.
    const again = readItem('key')
    const [late, , next] = parentPostMessage.mock.calls.map((call) => call[0])
    expect(next.type).toBe('storage.get')
    dispatchFrom(window.parent, {
      type: 'storage.result',
      id: late.id,
      value: 'late',
    })
    expect(await settledValue(again)).toBe('PENDING')
    dispatchFrom(window.parent, {
      type: 'storage.result',
      id: next.id,
      value: 'genuine',
    })
    expect(await again).toBe('genuine')

    const absent = readItem('key')
    dispatchFrom(window.parent, {
      type: 'storage.result',
      id: parentPostMessage.mock.calls[3][0].id,
      value: null,
    })
    expect(await absent).toBeNull()
  })
})

// The direct (not-in-shell) path on a page that names no app id. Every app on
// this library requires a core that names it, so such a page was served
// outside core's page path, and any key it chose would be shared with whatever
// else lands there: it keeps nothing, and reads nothing.
describe('storage keeps nothing outside the shell without an app id', () => {
  beforeEach(() => {
    // Undo the outer stub: parent IS window here, so isInShell() is false and
    // these calls take the direct localStorage path rather than postMessage.
    Object.defineProperty(window, 'parent', {
      configurable: true,
      get() {
        return window
      },
    })
    localStorage.clear()
    document.head.innerHTML = '<meta name="mochi:app" content="feeds">'
    window.history.replaceState(null, '', '/feeds/')
  })
  afterEach(() => {
    localStorage.clear()
    document.head.innerHTML = ''
    window.history.replaceState(null, '', '/')
  })

  it('writes no key, under the path or anywhere else', async () => {
    const { getItem, setItem } = await import('./shell-storage')
    setItem('sidebar', 'open')
    expect(localStorage.length).toBe(0)
    expect(await getItem('sidebar')).toBeNull()
  })

  it('neither reads nor removes what the path holds', async () => {
    const { getItem, removeItem } = await import('./shell-storage')
    localStorage.setItem('app:feeds:sidebar', 'open')
    expect(await getItem('sidebar')).toBeNull()
    removeItem('sidebar')
    // Left for a page that names the id to move.
    expect(localStorage.getItem('app:feeds:sidebar')).toBe('open')
  })
})

// Core names the app's id in the page (mochi:app:identifier), the id the
// shell keys the app's values on, so the direct path keys on it too, and
// moves what pages before the id kept under the path to it.
describe('storage keys follow the app id core names outside the shell', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'parent', {
      configurable: true,
      get() {
        return window
      },
    })
    localStorage.clear()
  })
  afterEach(() => {
    localStorage.clear()
    document.head.innerHTML = ''
    window.history.replaceState(null, '', '/')
  })

  // A page as core serves it for app, whose id is identifier, reached at
  // address: the feeds app unless named.
  function served(address: string, app = 'feeds', identifier = '1feeds') {
    window.history.replaceState(null, '', address)
    document.head.innerHTML =
      `<meta name="mochi:app" content="${app}">` +
      `<meta name="mochi:app:identifier" content="${identifier}">`
  }

  it('keeps two apps apart on the same key', async () => {
    const { getItem, setItem } = await import('./shell-storage')
    served('/feeds/')
    setItem('view', 'grid')
    served('/forums/', 'forums', '1forums')
    setItem('view', 'list')

    expect(await getItem('view')).toBe('list')
    served('/feeds/')
    expect(await getItem('view')).toBe('grid')
    expect(localStorage.getItem('view')).toBeNull()
  })

  it('removes the namespaced key, not a bare one', async () => {
    const { getItem, setItem, removeItem } = await import('./shell-storage')
    served('/wikis/', 'wikis', '1wikis')
    localStorage.setItem('draft', 'bare')
    setItem('draft', 'x')
    expect(localStorage.getItem('app:1wikis:draft')).toBe('x')
    removeItem('draft')
    expect(localStorage.getItem('app:1wikis:draft')).toBeNull()
    expect(localStorage.getItem('draft')).toBe('bare')
    expect(await getItem('draft')).toBeNull()
  })

  it('writes under the app id, as the shell does, whatever the address', async () => {
    const { getItem, setItem } = await import('./shell-storage')
    served('/abcdefghi/')
    setItem('sidebar', 'open')
    // Exactly shell.js's storagePrefix: 'app:' + id + ':' + key.
    expect(localStorage.getItem('app:1feeds:sidebar')).toBe('open')
    expect(localStorage.getItem('app:feeds:sidebar')).toBeNull()
    served('/feeds/')
    expect(await getItem('sidebar')).toBe('open')
  })

  it('moves what was kept under the path before the id to the id', async () => {
    const { getItem } = await import('./shell-storage')
    served('/feeds/')
    localStorage.setItem('app:feeds:view', 'grid')
    localStorage.setItem('app:feeds:pinned', '["a","b"]')
    expect(await getItem('view')).toBe('grid')
    expect(localStorage.getItem('app:1feeds:view')).toBe('grid')
    expect(localStorage.getItem('app:1feeds:pinned')).toBe('["a","b"]')
    expect(localStorage.getItem('app:feeds:view')).toBeNull()
    expect(localStorage.getItem('app:feeds:pinned')).toBeNull()
  })

  it('keeps a value the id already holds over the one the path kept', async () => {
    const { getItem } = await import('./shell-storage')
    served('/feeds/')
    localStorage.setItem('app:feeds:view', 'grid')
    localStorage.setItem('app:1feeds:view', 'list')
    expect(await getItem('view')).toBe('list')
    // The superseded copy goes too: left there it would never be read.
    expect(localStorage.getItem('app:feeds:view')).toBeNull()
  })

  it("moves only this app's path keys, on a write as on a read", async () => {
    const { setItem } = await import('./shell-storage')
    served('/feeds/')
    localStorage.setItem('app:feedsx:view', 'theirs')
    localStorage.setItem('app:settings:view', 'theirs')
    localStorage.setItem('sidebar', 'bare')
    localStorage.setItem('app:feeds:view', 'mine')
    setItem('other', 'x')
    expect(localStorage.getItem('app:1feeds:view')).toBe('mine')
    expect(localStorage.getItem('app:feedsx:view')).toBe('theirs')
    expect(localStorage.getItem('app:settings:view')).toBe('theirs')
    expect(localStorage.getItem('sidebar')).toBe('bare')
  })

  it('reads and removes under the id alone once the values have moved', async () => {
    const { getItem, setItem, removeItem } = await import('./shell-storage')
    served('/feeds/')
    setItem('gone', 'x')
    // Written after the move, as a page that never loaded the moved app
    // might: nothing reads the old prefix any more.
    localStorage.setItem('app:feeds:stale', 'old')
    expect(await getItem('stale')).toBeNull()
    removeItem('gone')
    removeItem('stale')
    expect(localStorage.getItem('app:1feeds:gone')).toBeNull()
    expect(localStorage.getItem('app:feeds:stale')).toBe('old')
  })

  it('keeps the values of an app whose id is its path where they are', async () => {
    const { getItem } = await import('./shell-storage')
    // A development app's id can be its directory name, so the two prefixes
    // are one: a move would read every key as already held and delete it.
    window.history.replaceState(null, '', '/feeds/')
    document.head.innerHTML =
      '<meta name="mochi:app" content="feeds">' +
      '<meta name="mochi:app:identifier" content="feeds">'
    localStorage.setItem('app:feeds:view', 'grid')
    expect(await getItem('view')).toBe('grid')
    expect(localStorage.getItem('app:feeds:view')).toBe('grid')
  })
})
