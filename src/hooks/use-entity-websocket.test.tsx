// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EntityWebsocketEvent } from '../lib/entity-websocket-manager'

const socket = vi.hoisted(() => ({
  handler: null as ((event: EntityWebsocketEvent) => void) | null,
  keys: [] as string[],
}))

vi.mock('../lib/entity-websocket-manager', () => ({
  entityWebsocketManager: {
    subscribe: (
      key: string,
      handler: (event: EntityWebsocketEvent) => void
    ) => {
      socket.handler = handler
      socket.keys.push(key)
      return () => {}
    },
  },
}))

const { useEntityWebsocket } = await import('./use-entity-websocket')
const { useAuthStore } = await import('../stores/auth-store')

const objects = ['objects', 'fp']
const people = ['people', 'fp']

function setup(age: number, onSync?: () => void) {
  const client = new QueryClient()
  const updatedAt = Date.now() - age
  client.setQueryData(objects, { objects: [] }, { updatedAt })
  client.setQueryData(people, [], { updatedAt })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  const { rerender } = renderHook(
    () => useEntityWebsocket({ entity: 'project', fingerprint: 'fp', onSync }),
    {
      wrapper,
    }
  )
  const stale = (key: string[]) =>
    client.getQueryState(key)?.isInvalidated ?? false
  return { stale, rerender }
}

describe('useEntityWebsocket held lists', () => {
  beforeEach(() => {
    useAuthStore.setState({
      isInitialized: true,
      isAuthenticated: true,
      token: 't',
    } as never)
    socket.handler = null
    socket.keys = []
  })

  // The lists are held for a while, and what changed while this page was not
  // listening reached no handler.
  it('asks again for lists held from before the page subscribed', () => {
    const { stale } = setup(60_000)
    expect(stale(objects)).toBe(true)
    expect(stale(people)).toBe(true)
  })

  it('takes lists this navigation has just fetched as current', () => {
    const { stale } = setup(500)
    expect(stale(objects)).toBe(false)
    expect(stale(people)).toBe(false)
  })

  it('asks again after a reconnect', () => {
    const { stale } = setup(500)
    socket.handler?.({ type: 'socket/reopen' })
    expect(stale(objects)).toBe(true)
    expect(stale(people)).toBe(true)
  })

  // The shell sends a fresh token every ten minutes; a new socket each time
  // lost what was sent in the gap.
  it('keeps the socket through a token refresh', () => {
    const { rerender } = setup(500)
    useAuthStore.setState({ token: 't2' } as never)
    rerender()
    expect(socket.keys).toEqual(['fp'])
  })

  // The board and list take the design from the route loader, which no
  // design event reached: a column another member added never appeared.
  it('reloads the design once a run of design events ends', () => {
    vi.useFakeTimers()
    try {
      const onSync = vi.fn()
      setup(500, onSync)
      socket.handler?.({ type: 'option/create' })
      socket.handler?.({ type: 'field/update' })
      socket.handler?.({ type: 'view/delete' })
      expect(onSync).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1000)
      expect(onSync).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })
})

// Core refuses a socket with no signed-in user, and a refused one is retried
// for as long as the page is open.
describe('useEntityWebsocket for a reader who is not signed in', () => {
  beforeEach(() => {
    useAuthStore.setState({
      isInitialized: true,
      isAuthenticated: false,
      token: '',
    } as never)
    socket.handler = null
    socket.keys = []
  })

  it('opens no socket', () => {
    setup(500)
    expect(socket.keys).toEqual([])
  })

  it('opens it once the reader signs in', () => {
    const { rerender } = setup(500)
    useAuthStore.setState({ isAuthenticated: true, token: 't' } as never)
    rerender()
    expect(socket.keys).toEqual(['fp'])
  })
})
