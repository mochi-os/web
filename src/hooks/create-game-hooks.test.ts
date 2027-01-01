// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { createElement, type ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  QueryClient,
  QueryClientProvider,
  focusManager,
} from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { GameWebsocketContext } from '../context/game-websocket-context'
import type { ChatWebsocketManager } from '../lib/realtime-websocket-manager'
import { createGameHooks, type GameApiShape } from './create-game-hooks'

function makeApi() {
  let answer!: (value: unknown) => void
  const detail = vi.fn(
    () =>
      new Promise((resolve) => {
        answer = resolve
      })
  )
  const api = {
    list: vi.fn(),
    detail,
    messages: vi.fn(),
    sendMessage: vi.fn(),
    move: vi.fn(),
    resign: vi.fn(),
    delete: vi.fn(),
    getFriendsForNewGame: vi.fn(),
  } as unknown as GameApiShape
  return { api, detail, answer: (value: unknown) => answer(value) }
}

describe('gameKey', () => {
  it("joins the page's request for the game rather than sending another", async () => {
    // The page's detail query is on its way when the websocket asks for the
    // key; a second view would also clear the game's notifications again.
    const { api, detail, answer } = makeApi()
    const { gameKey, gameKeys } = createGameHooks(api)
    const client = new QueryClient()
    const page = client.fetchQuery({
      queryKey: gameKeys.detail('g1'),
      queryFn: () => api.detail('g1'),
    })
    const key = gameKey(client, 'g1')
    answer({ game: { id: 'g1', key: 'k1' } })
    await page
    expect(await key).toBe('k1')
    expect(detail).toHaveBeenCalledTimes(1)
  })

  it('uses the game the page already holds, however old', async () => {
    const { api, detail } = makeApi()
    const { gameKey, gameKeys } = createGameHooks(api)
    const client = new QueryClient()
    client.setQueryData(gameKeys.detail('g1'), {
      game: { id: 'g1', key: 'k1' },
    })
    expect(await gameKey(client, 'g1')).toBe('k1')
    expect(detail).not.toHaveBeenCalled()
  })

  it('asks for the game when nothing holds it', async () => {
    const { api, detail, answer } = makeApi()
    const { gameKey } = createGameHooks(api)
    const key = gameKey(new QueryClient(), 'g1')
    answer({ game: { id: 'g1', key: 'k1' } })
    expect(await key).toBe('k1')
    expect(detail).toHaveBeenCalledWith('g1')
  })
})

interface MovePayload {
  fen: string
  status?: string
  winner?: string
}

/** An api shaped like chess's, whose list and move answer at once. */
function playable() {
  const list = vi.fn(() =>
    Promise.resolve({
      games: [
        {
          id: 'g1',
          status: 'active',
          winner: null,
          draw_offer: 'g2-player',
          fen: 'before',
          updated: 100,
        },
      ],
    })
  )
  const api = {
    list,
    detail: vi.fn(() => Promise.resolve({ game: { id: 'g1' } })),
    messages: vi.fn(() => Promise.resolve({ messages: [], more: false })),
    sendMessage: vi.fn(),
    move: vi.fn((_gameId: string, _payload: MovePayload) =>
      Promise.resolve({ id: 'm1' })
    ),
    resign: vi.fn(),
    delete: vi.fn(),
    getFriendsForNewGame: vi.fn(),
  }
  return { api, list }
}

/** Game sockets the test opens and drops by hand. */
function sockets() {
  let open = false
  const watchers = new Set<() => void>()
  const manager = {
    ready: () => open,
    watch: (watcher: () => void) => {
      watchers.add(watcher)
      return () => watchers.delete(watcher)
    },
  } as unknown as ChatWebsocketManager
  const set = (next: boolean) => {
    open = next
    watchers.forEach((watcher) => watcher())
  }
  return { manager, set }
}

function wrap(
  client: QueryClient,
  manager: ChatWebsocketManager | null = null
) {
  return ({ children }: { children: ReactNode }) =>
    createElement(
      QueryClientProvider,
      { client },
      createElement(GameWebsocketContext.Provider, { value: manager }, children)
    )
}

// Lets a fetch answer and the cache tell its observers.
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

describe('useMoveMutation and the games list', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(1_000_000_000))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  async function play(patch: boolean, move: MovePayload) {
    const { api } = playable()
    const { useMoveMutation, gameKeys } = createGameHooks(api, { patch })
    const client = new QueryClient()
    client.setQueryData(gameKeys.all(), await api.list())
    const { result } = renderHook(() => useMoveMutation(), {
      wrapper: wrap(client),
    })
    await act(() => result.current.mutateAsync({ gameId: 'g1', ...move }))
    const row = client.getQueryData<{ games: Record<string, unknown>[] }>(
      gameKeys.all()
    )!.games[0]
    const stale = client.getQueryState(gameKeys.all())?.isInvalidated
    return { row, stale }
  }

  it('writes an accepted move into the row without downloading the list', async () => {
    const { row, stale } = await play(true, { fen: 'after' })
    expect(row).toEqual({
      id: 'g1',
      status: 'active',
      winner: null,
      draw_offer: null,
      fen: 'after',
      updated: 1_000_000,
    })
    expect(stale).toBe(false)
  })

  it('downloads the list again when the move ends the game', async () => {
    const { row, stale } = await play(true, {
      fen: 'after',
      status: 'checkmate',
      winner: 'me',
    })
    expect(row).toMatchObject({ status: 'checkmate', winner: 'me' })
    expect(stale).toBe(true)
  })

  it('downloads the list again for a game that cannot be patched', async () => {
    const { row, stale } = await play(false, { fen: 'after' })
    expect(row).toMatchObject({ fen: 'before', updated: 100 })
    expect(stale).toBe(true)
  })
})

describe('useGamesQuery polling', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    focusManager.setFocused(true)
  })

  afterEach(() => {
    focusManager.setFocused(undefined)
    vi.useRealTimers()
  })

  it('polls the list only while no game socket is open', async () => {
    const { api, list } = playable()
    const { useGamesQuery } = createGameHooks(api)
    const socket = sockets()
    renderHook(() => useGamesQuery(), {
      wrapper: wrap(new QueryClient(), socket.manager),
    })
    await settle()
    expect(list).toHaveBeenCalledTimes(1)

    act(() => vi.advanceTimersByTime(30_000))
    await settle()
    expect(list).toHaveBeenCalledTimes(2)

    act(() => socket.set(true))
    act(() => vi.advanceTimersByTime(90_000))
    await settle()
    expect(list).toHaveBeenCalledTimes(2)

    // The socket dropped: polling is the repair until it is back.
    act(() => socket.set(false))
    act(() => vi.advanceTimersByTime(30_000))
    await settle()
    expect(list).toHaveBeenCalledTimes(3)
  })

  it('asks for the list again when the window regains focus', async () => {
    const { api, list } = playable()
    const { useGamesQuery } = createGameHooks(api)
    const socket = sockets()
    socket.set(true)
    // As in development, where the shared client turns focus refetches off.
    const client = new QueryClient({
      defaultOptions: { queries: { refetchOnWindowFocus: false } },
    })
    renderHook(() => useGamesQuery(), {
      wrapper: wrap(client, socket.manager),
    })
    await settle()
    expect(list).toHaveBeenCalledTimes(1)

    act(() => {
      focusManager.setFocused(false)
      focusManager.setFocused(true)
    })
    await settle()
    expect(list).toHaveBeenCalledTimes(2)
  })
})

describe('useGameResultsQuery', () => {
  it('asks for the finished games', async () => {
    const rows = [
      {
        id: 'g1',
        players: [],
        status: 'resigned',
        winner: '',
        ended: 1,
        deleted: true,
      },
    ]
    const results = vi.fn(() => Promise.resolve(rows))
    const { useGameResultsQuery } = createGameHooks({
      ...playable().api,
      results,
    })
    const { result } = renderHook(() => useGameResultsQuery(), {
      wrapper: wrap(new QueryClient()),
    })
    await waitFor(() => expect(result.current.data).toEqual(rows))
    expect(results).toHaveBeenCalledTimes(1)
  })

  it('is not handed to an api without them', () => {
    expect(createGameHooks(playable().api)).not.toHaveProperty(
      'useGameResultsQuery'
    )
  })
})

interface Row {
  id: string
  game: string
  member: string
  name: string
  body: string
  type: string
  created: number
}

const row = (created: number): Row => ({
  id: `m${created}`,
  game: 'g1',
  member: 'alice',
  name: 'Alice',
  body: `row ${created}`,
  type: 'move',
  created,
})

/** An api whose messages endpoint pages a store as the servers do. */
function paged(count: number) {
  const store = Array.from({ length: count }, (_, i) => row(i + 1))
  const messages = vi.fn(
    (_gameId: string, options: { before?: string; limit?: number }) => {
      const before = options.before ? Number(options.before) : Infinity
      const older = store.filter((message) => message.created < before)
      const page = older.slice(-(options.limit ?? 30))
      const more = older.length > page.length
      return Promise.resolve({
        messages: page,
        more,
        cursor: more ? String(page[0].created) : undefined,
      })
    }
  )
  const add = () => store.push(row(store.length + 1))
  const { api } = playable()
  return {
    store,
    messages,
    add,
    api: {
      ...api,
      messages,
      sendMessage: vi.fn(() => {
        add()
        return Promise.resolve({ id: 'sent' })
      }),
      move: vi.fn((_gameId: string, _payload: MovePayload) => {
        add()
        return Promise.resolve({ id: 'moved' })
      }),
    },
  }
}

describe('refreshing a game’s messages', () => {
  afterEach(() => focusManager.setFocused(undefined))

  // 70 messages, so three pages, all of them loaded as the clocks do.
  async function open(count = 70) {
    const server = paged(count)
    const hooks = createGameHooks(server.api)
    const { result } = renderHook(
      () => ({
        messages: hooks.useInfiniteMessagesQuery('g1'),
        send: hooks.useSendMessageMutation(),
        move: hooks.useMoveMutation(),
      }),
      { wrapper: wrap(new QueryClient()) }
    )
    const load = async () => {
      await waitFor(() =>
        expect(result.current.messages.isFetching).toBe(false)
      )
      while (result.current.messages.hasNextPage) {
        const held = result.current.messages.data!.pages.length
        await act(() => result.current.messages.fetchNextPage())
        await waitFor(() =>
          expect(result.current.messages.data!.pages.length).toBeGreaterThan(
            held
          )
        )
      }
    }
    await waitFor(() => expect(result.current.messages.data).toBeDefined())
    await load()
    const shown = () =>
      result.current.messages
        .data!.pages.toReversed()
        .flatMap((page) => page.messages.map((message) => message.id))
    const stored = () => server.store.map((message) => message.id)
    expect(shown()).toEqual(stored())
    server.messages.mockClear()
    return { ...server, result, load, shown, stored }
  }

  it('asks for one page after a move, and after a message', async () => {
    const { messages, result, shown, stored } = await open()

    await act(() =>
      result.current.move.mutateAsync({ gameId: 'g1', fen: 'after' })
    )
    await waitFor(() => expect(shown()).toEqual(stored()))
    expect(messages).toHaveBeenCalledTimes(1)

    await act(() => result.current.send.mutateAsync({ gameId: 'g1' } as never))
    await waitFor(() => expect(shown()).toEqual(stored()))
    expect(messages).toHaveBeenCalledTimes(2)
  })

  it('asks for one page when the window regains focus', async () => {
    const { add, messages, shown, stored } = await open()
    add()

    act(() => {
      focusManager.setFocused(false)
      focusManager.setFocused(true)
    })
    await waitFor(() => expect(shown()).toEqual(stored()))
    expect(messages).toHaveBeenCalledTimes(1)
  })

  it('reloads every page when more was missed than one page holds', async () => {
    const { add, messages, load, shown, stored, result } = await open()
    for (let i = 0; i < 40; i++) add()

    await act(() =>
      result.current.move.mutateAsync({ gameId: 'g1', fen: 'after' })
    )
    await waitFor(() => expect(shown()).toContain(stored().at(-1)))
    expect(messages.mock.calls.length).toBeGreaterThan(1)
    // The reload can end short of the oldest messages, paged in again as ever.
    await load()
    expect(shown()).toEqual(stored())
  })

  it('reloads the one page of a short game', async () => {
    const { messages, result, shown, stored } = await open(5)

    await act(() =>
      result.current.move.mutateAsync({ gameId: 'g1', fen: 'after' })
    )
    await waitFor(() => expect(shown()).toEqual(stored()))
    expect(messages).toHaveBeenCalledTimes(1)
  })
})
