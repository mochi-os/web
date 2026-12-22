// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ChatWebsocketListener,
  ChatWebsocketStatusListener,
  WebsocketConnectionStatus,
} from '../lib/realtime-websocket-manager'
import { useResyncOnOpen } from './use-resync-on-open'

// A socket as a manager holds it: the listeners it was subscribed with, which
// a test calls as the socket would.
function socket() {
  const held: {
    key?: string
    message?: ChatWebsocketListener
    changed?: ChatWebsocketStatusListener
    subscriptions: number
  } = { subscriptions: 0 }
  const manager = {
    subscribe: (
      _key: string,
      options: {
        chatKey?: string
        onMessage?: ChatWebsocketListener
        onStatusChange?: ChatWebsocketStatusListener
      }
    ) => {
      held.subscriptions++
      held.key = options.chatKey
      held.message = options.onMessage
      held.changed = options.onStatusChange
      return () => undefined
    },
  }
  return { held, manager }
}

// A query whose changes a socket tells of is read again each time the socket
// opens, the first opening included, unless it was read since.
describe('useResyncOnOpen', () => {
  let client: QueryClient
  let reads: number

  beforeEach(() => {
    vi.useFakeTimers()
    client = new QueryClient()
    reads = 0
    const invalidate = client.invalidateQueries.bind(client)
    client.invalidateQueries = ((filters?: object) => {
      reads++
      return invalidate(filters as never)
    }) as typeof client.invalidateQueries
  })

  afterEach(() => vi.useRealTimers())

  function mount(
    manager: ReturnType<typeof socket>['manager'],
    onMessage?: ChatWebsocketListener
  ) {
    return renderHook(
      () => useResyncOnOpen(manager, 'user', ['list'], { delay: 300, onMessage }),
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      }
    )
  }

  const status = (
    held: ReturnType<typeof socket>['held'],
    value: WebsocketConnectionStatus
  ) => act(() => held.changed?.({ chat: 'user', status: value, retries: 0 }))

  const wait = () => act(() => vi.advanceTimersByTime(1000))

  it('reads a list held from before the first opening', () => {
    const { held, manager } = socket()
    client.setQueryData(['list'], ['a'])
    const view = mount(manager)
    expect(held.key).toBe('user')
    expect(view.result.current).toBe(false)
    status(held, 'ready')
    expect(view.result.current).toBe(true)
    wait()
    expect(reads).toBe(1)
  })

  it('reads it again each time the socket opens after being down', () => {
    const { held, manager } = socket()
    client.setQueryData(['list'], ['a'])
    mount(manager)
    status(held, 'ready')
    wait()
    status(held, 'error')
    status(held, 'connecting')
    wait()
    expect(reads).toBe(1)
    status(held, 'ready')
    wait()
    expect(reads).toBe(2)
  })

  it('leaves a query nothing holds to its own first read', () => {
    const { held, manager } = socket()
    mount(manager)
    status(held, 'ready')
    wait()
    expect(reads).toBe(0)
  })

  it('leaves a list read since the opening', () => {
    const { held, manager } = socket()
    client.setQueryData(['list'], ['a'])
    mount(manager)
    status(held, 'ready')
    act(() => vi.advanceTimersByTime(100))
    client.setQueryData(['list'], ['a', 'b'])
    wait()
    expect(reads).toBe(0)
  })

  it('passes the socket its frames, on the one subscription', () => {
    const { held, manager } = socket()
    const heard = vi.fn()
    mount(manager, heard)
    act(() => held.message?.({ chat: 'user', payload: { event: 'list' } }))
    expect(heard).toHaveBeenCalledWith({ chat: 'user', payload: { event: 'list' } })
    expect(held.subscriptions).toBe(1)
  })
})
