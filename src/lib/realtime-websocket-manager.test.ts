// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Client-initiated closes (idle, manual, force) settle synchronously with the
// handlers detached, so a replacement opened during the close window is not
// clobbered by the dying socket's late close event.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatWebsocketManager } from './realtime-websocket-manager'

class MockWebSocket {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSING = 2
  static CLOSED = 3
  static instances: MockWebSocket[] = []

  url: string
  protocols?: string | string[]
  readyState = MockWebSocket.CONNECTING
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onclose: ((event: { wasClean: boolean }) => void) | null = null
  onerror: (() => void) | null = null
  closeCalled = false

  constructor(url: string, protocols?: string | string[]) {
    this.url = url
    this.protocols = protocols
    MockWebSocket.instances.push(this)
  }

  close() {
    this.closeCalled = true
    this.readyState = MockWebSocket.CLOSING
  }

  open() {
    this.readyState = MockWebSocket.OPEN
    this.onopen?.()
  }

  finishClose(wasClean = false) {
    this.readyState = MockWebSocket.CLOSED
    this.onclose?.({ wasClean })
  }

  deliver(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) })
  }
}

// openSocket awaits the chat key before constructing the socket.
async function flush() {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

describe('ChatWebsocketManager close races', () => {
  let manager: ChatWebsocketManager

  beforeEach(() => {
    vi.useFakeTimers()
    MockWebSocket.instances = []
    vi.stubGlobal('WebSocket', MockWebSocket)
    manager = new ChatWebsocketManager({ base: 'http://localhost' })
  })

  afterEach(() => {
    manager.dispose()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('a resubscribe after the idle close cannot be orphaned by the old socket', async () => {
    const unsubscribe = manager.subscribe('c1', {
      chatKey: 'k1',
      onMessage: () => {},
    })
    await flush()
    const [first] = MockWebSocket.instances
    first.open()

    unsubscribe()
    vi.advanceTimersByTime(10_000)
    expect(first.closeCalled).toBe(true)
    expect(first.onclose).toBeNull()
    expect(first.onmessage).toBeNull()

    // A new subscriber arrives while the old socket is still CLOSING.
    const received: unknown[] = []
    manager.subscribe('c1', {
      chatKey: 'k1',
      onMessage: (e) => received.push(e.payload.id),
    })
    await flush()
    expect(MockWebSocket.instances).toHaveLength(2)
    const second = MockWebSocket.instances[1]
    second.open()

    // The old socket's close completes late; detached handlers mean it cannot
    // touch the replacement or schedule a reconnect on top of it.
    first.finishClose()
    await vi.runAllTimersAsync()

    expect(MockWebSocket.instances).toHaveLength(2)
    second.deliver({ id: 'm1', body: 'one delivery expected' })
    expect(received).toEqual(['m1'])
  })

  it('forceReconnect cycles to exactly one replacement', async () => {
    manager.subscribe('c2', { chatKey: 'k2', onMessage: () => {} })
    await flush()
    const [first] = MockWebSocket.instances
    first.open()

    manager.forceReconnect('c2')
    await flush()
    expect(first.closeCalled).toBe(true)
    expect(first.onclose).toBeNull()
    expect(MockWebSocket.instances).toHaveLength(2)

    MockWebSocket.instances[1].open()
    first.finishClose()
    await vi.runAllTimersAsync()
    expect(MockWebSocket.instances).toHaveLength(2)
  })

  it('a server-initiated clean close reconnects while subscribers remain', async () => {
    // A restart or deploy closes with code 1000/1001. That close reaches
    // handleClose only when the server sent it (client closes detach the
    // handler first), and the subscriber still wants the stream.
    manager.subscribe('c4', { chatKey: 'k4', onMessage: () => {} })
    await flush()
    const [first] = MockWebSocket.instances
    first.open()

    first.finishClose(true)
    await vi.advanceTimersByTimeAsync(0)
    await flush()

    expect(MockWebSocket.instances).toHaveLength(2)
  })

  it('a server-initiated clean close with no subscribers left stays closed', async () => {
    const unsubscribe = manager.subscribe('c5', {
      chatKey: 'k5',
      onMessage: () => {},
    })
    await flush()
    const [first] = MockWebSocket.instances
    first.open()
    // Detach the listener without the client-side close, so the server's
    // clean close is the only close this entry sees.
    unsubscribe()
    first.finishClose(true)
    await vi.advanceTimersByTimeAsync(0)
    await flush()

    expect(MockWebSocket.instances).toHaveLength(1)
  })

  it('a server-initiated unclean close still reconnects', async () => {
    const statuses: string[] = []
    manager.subscribe('c3', {
      chatKey: 'k3',
      onStatusChange: (s) => statuses.push(s.status),
    })
    await flush()
    const [first] = MockWebSocket.instances
    first.open()

    first.finishClose(false)
    expect(statuses.at(-1)).toBe('error')
    await vi.advanceTimersByTimeAsync(0)
    await flush()

    expect(MockWebSocket.instances).toHaveLength(2)
  })
})

// The games list is polled only while no game socket is open, so what counts
// as open, and the word that it changed, decide whether the list goes stale.
describe('ChatWebsocketManager readiness', () => {
  let manager: ChatWebsocketManager

  beforeEach(() => {
    vi.useFakeTimers()
    MockWebSocket.instances = []
    vi.stubGlobal('WebSocket', MockWebSocket)
    manager = new ChatWebsocketManager({ base: 'http://localhost' })
  })

  afterEach(() => {
    manager.dispose()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('is ready while a subscribed socket is open, and says when that changes', async () => {
    const changed = vi.fn()
    manager.watch(changed)
    expect(manager.ready()).toBe(false)

    const unsubscribe = manager.subscribe('c1', {
      chatKey: 'k1',
      onMessage: () => {},
    })
    await flush()
    expect(manager.ready()).toBe(false)

    changed.mockClear()
    MockWebSocket.instances[0].open()
    expect(manager.ready()).toBe(true)
    expect(changed).toHaveBeenCalled()

    // Left open for its idle period, the socket has no one to hear it.
    changed.mockClear()
    unsubscribe()
    expect(manager.ready()).toBe(false)
    expect(changed).toHaveBeenCalled()

    // Rejoined before it closed: open again with no status change.
    changed.mockClear()
    manager.subscribe('c1', { chatKey: 'k1', onMessage: () => {} })
    expect(manager.ready()).toBe(true)
    expect(changed).toHaveBeenCalled()
  })

  it('is not ready once the socket drops', async () => {
    manager.subscribe('c1', { chatKey: 'k1', onMessage: () => {} })
    await flush()
    MockWebSocket.instances[0].open()
    expect(manager.ready()).toBe(true)

    MockWebSocket.instances[0].finishClose(false)
    expect(manager.ready()).toBe(false)
  })

  // A socket that survives a short drop went on carrying messages while the
  // page said "Disconnected" and ready() said false for as long as it stayed
  // open.
  it('keeps an open socket ready through a drop, and opens a fresh one when the network returns', async () => {
    const statuses: string[] = []
    manager.subscribe('c1', {
      chatKey: 'k1',
      onMessage: () => {},
      onStatusChange: (snapshot) => statuses.push(snapshot.status),
    })
    await flush()
    MockWebSocket.instances[0].open()

    window.dispatchEvent(new Event('offline'))
    expect(manager.ready()).toBe(true)

    statuses.length = 0
    window.dispatchEvent(new Event('online'))
    await flush()
    expect(MockWebSocket.instances[0].closeCalled).toBe(true)
    expect(MockWebSocket.instances).toHaveLength(2)
    MockWebSocket.instances[1].open()
    expect(manager.ready()).toBe(true)
    expect(statuses.at(-1)).toBe('ready')
  })

  it('stops telling a watcher that has let go', async () => {
    const changed = vi.fn()
    const unwatch = manager.watch(changed)
    unwatch()
    manager.subscribe('c1', { chatKey: 'k1', onMessage: () => {} })
    await flush()
    MockWebSocket.instances[0].open()
    expect(changed).not.toHaveBeenCalled()
  })
})

// After ten tries, about three minutes, it used to give up for good: the open
// conversation or game stayed without live updates once the server was back.
describe('ChatWebsocketManager through a long outage', () => {
  let manager: ChatWebsocketManager

  beforeEach(() => {
    vi.useFakeTimers()
    MockWebSocket.instances = []
    vi.stubGlobal('WebSocket', MockWebSocket)
    manager = new ChatWebsocketManager({ base: 'http://localhost' })
  })

  afterEach(() => {
    manager.dispose()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  const latest = () =>
    MockWebSocket.instances[MockWebSocket.instances.length - 1]

  // Every socket opened is refused, for this many milliseconds.
  async function refuse(milliseconds: number) {
    for (let passed = 0; passed < milliseconds; passed += 1000) {
      if (latest().readyState === MockWebSocket.CONNECTING)
        latest().finishClose()
      await vi.advanceTimersByTimeAsync(1000)
    }
  }

  it('goes on trying, no more than twice a minute, and opens once the server is back', async () => {
    const statuses: string[] = []
    manager.subscribe('c1', {
      chatKey: 'k1',
      onStatusChange: (snapshot) => statuses.push(snapshot.status),
    })
    await flush()
    await refuse(30 * 60_000)
    const before = MockWebSocket.instances.length
    await refuse(10 * 60_000)
    const tries = MockWebSocket.instances.length - before
    expect(tries).toBeGreaterThan(10)
    expect(tries).toBeLessThan(26)

    await vi.advanceTimersByTimeAsync(40_000)
    latest().open()
    expect(statuses.at(-1)).toBe('ready')
  })

  it('stops trying once nothing is subscribed', async () => {
    const unsubscribe = manager.subscribe('c1', {
      chatKey: 'k1',
      onMessage: () => {},
    })
    await flush()
    await refuse(5 * 60_000)
    unsubscribe()
    if (latest().readyState === MockWebSocket.CONNECTING) latest().finishClose()
    const before = MockWebSocket.instances.length
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(MockWebSocket.instances).toHaveLength(before)
  })

  it('gives up where a limit is asked for', async () => {
    const limited = new ChatWebsocketManager({
      base: 'http://localhost',
      retries: 2,
    })
    limited.subscribe('c1', { chatKey: 'k1', onMessage: () => {} })
    await flush()
    await refuse(10 * 60_000)
    expect(MockWebSocket.instances).toHaveLength(3)
    limited.dispose()
  })

  it('tries at once as the tab is shown, one socket for each, and leaves an open one', async () => {
    manager.subscribe('down', { chatKey: 'k1', onMessage: () => {} })
    await flush()
    await refuse(5 * 60_000)
    if (latest().readyState === MockWebSocket.CONNECTING) latest().finishClose()
    manager.subscribe('up', { chatKey: 'k2', onMessage: () => {} })
    await flush()
    latest().open()
    const before = MockWebSocket.instances.length

    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    document.dispatchEvent(new Event('visibilitychange'))
    await flush()
    expect(MockWebSocket.instances).toHaveLength(before)

    hidden.mockReturnValue(false)
    document.dispatchEvent(new Event('visibilitychange'))
    document.dispatchEvent(new Event('visibilitychange'))
    await flush()
    expect(MockWebSocket.instances).toHaveLength(before + 1)
    expect(latest().url).toContain('key=k1')
  })
})

// The handshake carries the app token in its subprotocol, so it needs the same
// same-origin gate api-client.ts applies to the Authorization header.
describe('ChatWebsocketManager token scoping', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    MockWebSocket.instances = []
    vi.stubGlobal('WebSocket', MockWebSocket)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  async function connect(base: string) {
    const manager = new ChatWebsocketManager({
      base,
      token: () => 'Bearer secret-jwt',
    })
    manager.subscribe('c1', { chatKey: 'k1', onMessage: () => {} })
    await vi.advanceTimersByTimeAsync(0)
    const socket = MockWebSocket.instances[0]
    manager.dispose()
    return { url: socket?.url ?? '', protocols: socket?.protocols }
  }

  it('defaults to the socket route core serves', async () => {
    // Every app used to carry VITE_WEBSOCKET_URL=./_/ because the default
    // derived /websocket, which core does not serve.
    const manager = new ChatWebsocketManager({
      token: () => 'Bearer secret-jwt',
    })
    manager.subscribe('c1', { chatKey: 'k1', onMessage: () => {} })
    await vi.advanceTimersByTimeAsync(0)
    const url = new URL(MockWebSocket.instances[0]?.url ?? 'ws://unset/')
    manager.dispose()
    expect(url.pathname).toBe('/_/websocket')
  })

  // The token is presented in the handshake's subprotocol, not its URL, where
  // it landed in every access log and in any URL a viewer copied.
  it('sends the token to this origin, in the subprotocol', async () => {
    // Companion to the refusals below: without it, "no token presented"
    // would pass just as well against a manager that never connects.
    const { url, protocols } = await connect(window.location.origin)
    expect(url).toContain('key=k1')
    expect(protocols).toEqual(['mochi.token.secret-jwt'])
    expect(url).not.toContain('token=')
  })

  it('withholds the token from another origin', async () => {
    const { url, protocols } = await connect('https://evil.example')
    expect(url).toContain('key=k1')
    expect(url).not.toContain('secret-jwt')
    expect(url).not.toContain('token=')
    expect(protocols).toBeUndefined()
  })

  it('withholds the token from another port on this host', async () => {
    // A port is part of an origin, and this is the case a host-only check
    // would wave through.
    const { url, protocols } = await connect(
      `${window.location.protocol}//${window.location.hostname}:8443`
    )
    expect(url).not.toContain('secret-jwt')
    expect(protocols).toBeUndefined()
  })
})
