// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// The query and mutation layer shared by chess and go. Each app keeps its own
// move-history query, pass mutation and create mutation; response types are
// inferred from the app's own api client.

import { useEffect } from 'react'
import {
  focusManager,
  useMutation,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
  type QueryKey,
  type UseMutationOptions,
  type UseQueryOptions,
} from '@tanstack/react-query'
import {
  useQueryWithError,
  useInfiniteQueryWithError,
} from './use-query-with-error'
import type { GameResultRow } from '../lib/game-stats'
import { useGameWebsocketReady } from './use-game-websocket-manager'
import {
  mergeNewestMessages,
  patchListedGame,
  type GameWebsocketMessage,
} from './use-game-websocket'

/** One page of chat messages. Both apps' message endpoint answers this shape. */
export interface GameMessagesPage {
  more?: boolean
  cursor?: string
}

/**
 * The calls every game has. An app's own client has these and more; the extra
 * ones (chess's move history, go's pass) stay in the app.
 */
export interface GameApiShape {
  list: () => Promise<unknown>
  detail: (gameId: string) => Promise<unknown>
  messages: (
    gameId: string,
    options: { before?: string; limit?: number }
  ) => Promise<GameMessagesPage>
  sendMessage: (gameId: string, payload: never) => Promise<unknown>
  move: (gameId: string, payload: never) => Promise<unknown>
  resign: (gameId: string) => Promise<unknown>
  delete: (gameId: string) => Promise<unknown>
  getFriendsForNewGame: () => Promise<unknown>
}

/**
 * The draw calls, which not every game has. An api carrying all three is handed
 * the three draw hooks; one carrying none is handed none.
 */
export interface GameDrawApi {
  drawOffer: (gameId: string) => Promise<unknown>
  drawAccept: (gameId: string) => Promise<unknown>
  drawDecline: (gameId: string) => Promise<unknown>
}

/** The finished games, for an api that asks for them. */
export interface GameResultsApi {
  results: () => Promise<GameResultRow[]>
}

const gameQueryKeys = {
  all: () => ['games'] as const,
  detail: (gameId: string) => ['games', gameId] as const,
  messages: (gameId: string) => ['games', gameId, 'messages'] as const,
  newGame: () => ['games', 'new'] as const,
  results: () => ['games', 'results'] as const,
}

const DEFAULT_PAGE_SIZE = 30

/**
 * How often the games list is asked for again while no game socket is open,
 * in milliseconds.
 */
const GAMES_POLL = 30_000

interface CreateGameHooksOptions {
  /**
   * Extra keys a move invalidates, on success and on failure alike. chess
   * passes its move-history key; go has no equivalent.
   */
  extraMoveKeys?: (gameId: string) => QueryKey[]
  /**
   * Whether an accepted move is written into the games list from what the
   * client sent, rather than the list being downloaded again. A move's
   * variables name the columns it set, and the list row takes those it
   * carries. chess and go pass true. words cannot: its row holds whose turn
   * it is and the scores, which only the server works out.
   */
  patch?: boolean
}

type Result<F> = F extends (...args: never[]) => Promise<infer R> ? R : never
type Payload<F> = F extends (id: string, payload: infer P) => unknown
  ? P
  : never

export function createGameHooks<A extends GameApiShape>(
  gamesApi: A,
  { extraMoveKeys, patch = false }: CreateGameHooksOptions = {}
) {
  type GamesResponse = Result<A['list']>
  type ViewResponse = Result<A['detail']>
  type MessagesResponse = Result<A['messages']>
  type SendResponse = Result<A['sendMessage']>
  type MoveResponse = Result<A['move']>
  type ResignResponse = Result<A['resign']>
  type DrawResponse = A extends GameDrawApi ? Result<A['drawOffer']> : never
  type DeleteResponse = Result<A['delete']>
  type NewGameResponse = Result<A['getFriendsForNewGame']>

  const invalidateExtras = (queryClient: QueryClient, gameId: string) => {
    extraMoveKeys?.(gameId).forEach((queryKey) => {
      queryClient.invalidateQueries({ queryKey })
    })
  }

  /**
   * Asks again for a game's newest messages. An infinite query reloads every
   * page it holds, and chess and go hold them all for their clocks, so with
   * more than one held only the newest is fetched and put in its place. All of
   * them are reloaded when that cannot be done: the request failed, the new
   * page does not meet the held ones, or another fetch would write over it.
   */
  const refreshMessages = async (queryClient: QueryClient, gameId: string) => {
    type Page = GameMessagesPage & { messages: GameWebsocketMessage[] }
    const queryKey = gameQueryKeys.messages(gameId)
    const held = () => queryClient.getQueryData<InfiniteData<Page>>(queryKey)
    const fetching = () => queryClient.isFetching({ queryKey }) > 0

    if ((held()?.pages.length ?? 0) > 1 && !fetching()) {
      const newest = await gamesApi
        .messages(gameId, { limit: DEFAULT_PAGE_SIZE })
        .catch(() => null)
      const current = held()
      const merged =
        newest && current && !fetching()
          ? mergeNewestMessages(current, newest as Page)
          : null
      if (merged) {
        queryClient.setQueryData(queryKey, merged)
        return
      }
    }
    await queryClient.invalidateQueries({ queryKey })
  }

  const useGameDetailQuery = (
    gameId?: string,
    options?: Omit<
      UseQueryOptions<
        ViewResponse,
        Error,
        ViewResponse,
        ReturnType<typeof gameQueryKeys.detail>
      >,
      'queryKey' | 'queryFn'
    >
  ) =>
    useQueryWithError({
      queryKey: gameQueryKeys.detail(gameId ?? 'unknown'),
      enabled: Boolean(gameId) && (options?.enabled ?? true),
      queryFn: () => {
        if (!gameId) {
          throw new Error('Game ID is required')
        }
        return gamesApi.detail(gameId) as Promise<ViewResponse>
      },
      ...options,
    })

  /**
   * A game's chat key for the websocket, read through the detail query. The
   * page subscribes as soon as it knows the game, often before the detail has
   * answered, and this joins that request rather than sending a second view,
   * which would also clear the game's notifications on the server again. The
   * key never changes, so a held answer of any age will do.
   */
  const gameKey = async (queryClient: QueryClient, gameId: string) => {
    const detail = (await queryClient.ensureQueryData({
      queryKey: gameQueryKeys.detail(gameId),
      queryFn: () => gamesApi.detail(gameId) as Promise<ViewResponse>,
    })) as { game?: { key?: string } } | undefined
    return detail?.game?.key
  }

  const useGamesQuery = (
    options?: Pick<
      UseQueryOptions<
        GamesResponse,
        Error,
        GamesResponse,
        ReturnType<typeof gameQueryKeys.all>
      >,
      'enabled' | 'staleTime' | 'gcTime'
    >
  ) => {
    // An open game socket writes each move of its game into the list
    // (useGameWebsocket), so the list is polled only while none is open. What
    // a socket misses is asked for again when it reopens, when the window
    // regains focus, and by the poll while it is down. The layout and the page
    // each observe the list, and that is still one request per interval: every
    // update to the query re-arms all its observers' intervals together, and
    // the first to fire starts a fetch that re-arms the rest.
    const ready = useGameWebsocketReady()
    return useQueryWithError({
      queryKey: gameQueryKeys.all(),
      queryFn: () => gamesApi.list() as Promise<GamesResponse>,
      refetchInterval: ready ? false : GAMES_POLL,
      refetchOnWindowFocus: true,
      ...options,
    })
  }

  // Narrowed as the draw calls are below.
  const { results } = gamesApi as Partial<GameResultsApi>

  /**
   * Every finished game, those since deleted included. Kept current as the
   * games list is: nothing writes to it, so while it is on screen a game that
   * ends is picked up by the poll or when the window regains focus.
   */
  const useGameResultsQuery = () => {
    const ready = useGameWebsocketReady()
    return useQueryWithError({
      queryKey: gameQueryKeys.results(),
      queryFn: () => results!(),
      refetchInterval: ready ? false : GAMES_POLL,
      refetchOnWindowFocus: true,
    })
  }

  const useInfiniteMessagesQuery = (
    gameId?: string,
    options?: { enabled?: boolean }
  ) => {
    const queryClient = useQueryClient()
    const enabled = Boolean(gameId) && (options?.enabled ?? true)

    // In place of the query's own refetch on focus, which reloads every page.
    useEffect(() => {
      if (!enabled || !gameId) return
      return focusManager.subscribe((focused) => {
        const queryKey = gameQueryKeys.messages(gameId)
        if (!focused || queryClient.isFetching({ queryKey }) > 0) return
        void refreshMessages(queryClient, gameId)
      })
    }, [enabled, gameId, queryClient])

    return useInfiniteQueryWithError<
      MessagesResponse,
      Error,
      InfiniteData<MessagesResponse>,
      ReturnType<typeof gameQueryKeys.messages>,
      string | undefined
    >({
      queryKey: gameQueryKeys.messages(gameId ?? 'unknown'),
      enabled,
      refetchOnWindowFocus: false,
      initialPageParam: undefined,
      queryFn: ({ pageParam }) => {
        if (!gameId) {
          return Promise.resolve({ messages: [] } as MessagesResponse)
        }
        return gamesApi.messages(gameId, {
          before: pageParam,
          limit: DEFAULT_PAGE_SIZE,
        }) as Promise<MessagesResponse>
      },
      getNextPageParam: (
        lastPage,
        _allPages,
        _lastPageParam,
        allPageParams
      ) => {
        if (!lastPage.more) {
          return undefined
        }
        if (lastPage.cursor === undefined) {
          return undefined
        }
        if (allPageParams.includes(lastPage.cursor)) {
          return undefined
        }
        return lastPage.cursor
      },
    })
  }

  const useSendMessageMutation = (
    options?: UseMutationOptions<
      SendResponse,
      Error,
      Payload<A['sendMessage']> & { gameId: string },
      unknown
    >
  ) => {
    const queryClient = useQueryClient()
    const { onSuccess, ...restOptions } = options ?? {}
    return useMutation({
      mutationFn: ({ gameId, ...payload }) =>
        gamesApi.sendMessage(gameId, payload as never) as Promise<SendResponse>,
      onSuccess: (data, variables, context, mutation) => {
        void refreshMessages(queryClient, variables.gameId)
        onSuccess?.(data, variables, context, mutation)
      },
      ...restOptions,
    })
  }

  const useMoveMutation = (
    options?: UseMutationOptions<
      MoveResponse,
      Error,
      Payload<A['move']> & { gameId: string },
      unknown
    >
  ) => {
    const queryClient = useQueryClient()
    const { onSuccess, onError, ...restOptions } = options ?? {}
    return useMutation({
      mutationFn: ({ gameId, ...payload }) =>
        gamesApi.move(gameId, payload as never) as Promise<MoveResponse>,
      onSuccess: (data, variables, context, mutation) => {
        void refreshMessages(queryClient, variables.gameId)
        queryClient.invalidateQueries({
          queryKey: gameQueryKeys.detail(variables.gameId),
          exact: true,
        })
        invalidateExtras(queryClient, variables.gameId)
        if (patch) {
          // As the move's own frame does: the row is patched, and the list
          // downloaded again only when the move ended the game.
          const { gameId, ...changes } = variables
          patchListedGame(queryClient, gameQueryKeys.all(), gameId, () => ({
            ...(changes as Record<string, unknown>),
            draw_offer: null,
            updated: Math.floor(Date.now() / 1000),
          }))
        } else {
          queryClient.invalidateQueries({
            queryKey: gameQueryKeys.all(),
            exact: true,
          })
        }
        onSuccess?.(data, variables, context, mutation)
      },
      onError: (error, variables, context, mutation) => {
        // The board is advanced locally, so a rejected move leaves the client
        // showing a position the server never took - notably the 409 when the
        // position moved on under us. Refetch so the board snaps back.
        queryClient.invalidateQueries({
          queryKey: gameQueryKeys.detail(variables.gameId),
          exact: true,
        })
        invalidateExtras(queryClient, variables.gameId)
        onError?.(error, variables, context, mutation)
      },
      ...restOptions,
    })
  }

  const useNewGameFriendsQuery = (
    options?: Omit<
      UseQueryOptions<
        NewGameResponse,
        Error,
        NewGameResponse,
        ReturnType<typeof gameQueryKeys.newGame>
      >,
      'queryKey' | 'queryFn'
    >
  ) =>
    useQueryWithError({
      queryKey: gameQueryKeys.newGame(),
      queryFn: () =>
        gamesApi.getFriendsForNewGame() as Promise<NewGameResponse>,
      ...options,
    })

  /**
   * The three end-of-game mutations differ only in which call they make and
   * whether the list needs refetching as well as the game.
   */
  const gameAction = <R>(
    call: (gameId: string) => Promise<unknown>,
    invalidatesList: boolean
  ) =>
    function useGameAction(
      options?: UseMutationOptions<R, Error, { gameId: string }, unknown>
    ) {
      const queryClient = useQueryClient()
      const { onSuccess, ...restOptions } = options ?? {}
      return useMutation({
        mutationFn: ({ gameId }: { gameId: string }) =>
          call(gameId) as Promise<R>,
        onSuccess: (data, variables, context, mutation) => {
          if (invalidatesList) {
            queryClient.invalidateQueries({
              queryKey: gameQueryKeys.all(),
              exact: true,
            })
          }
          queryClient.invalidateQueries({
            queryKey: gameQueryKeys.detail(variables.gameId),
            exact: true,
          })
          onSuccess?.(data, variables, context, mutation)
        },
        ...restOptions,
      })
    }

  const useResignMutation = gameAction<ResignResponse>(
    (gameId) => gamesApi.resign(gameId),
    true
  )

  // Narrowed rather than required, so an api without the three still satisfies
  // GameApiShape. The non-null calls below only ever run through `drawHooks`,
  // which is spread in only when all three are present.
  const draws = gamesApi as Partial<GameDrawApi>
  const hasDraws =
    typeof draws.drawOffer === 'function' &&
    typeof draws.drawAccept === 'function' &&
    typeof draws.drawDecline === 'function'

  const drawHooks = {
    useDrawOfferMutation: gameAction<DrawResponse>(
      (gameId) => draws.drawOffer!(gameId),
      false
    ),
    useDrawAcceptMutation: gameAction<DrawResponse>(
      (gameId) => draws.drawAccept!(gameId),
      true
    ),
    useDrawDeclineMutation: gameAction<DrawResponse>(
      (gameId) => draws.drawDecline!(gameId),
      false
    ),
  }

  const useDeleteGameMutation = (
    options?: UseMutationOptions<
      DeleteResponse,
      Error,
      { gameId: string },
      unknown
    >
  ) => {
    const queryClient = useQueryClient()
    const { onSuccess, ...restOptions } = options ?? {}
    return useMutation({
      mutationFn: ({ gameId }: { gameId: string }) =>
        gamesApi.delete(gameId) as Promise<DeleteResponse>,
      onSuccess: (data, variables, context, mutation) => {
        queryClient.invalidateQueries({
          queryKey: gameQueryKeys.all(),
          exact: true,
        })
        onSuccess?.(data, variables, context, mutation)
      },
      ...restOptions,
    })
  }

  const base = {
    gameKeys: gameQueryKeys,
    gameKey,
    useGameDetailQuery,
    useGamesQuery,
    useInfiniteMessagesQuery,
    useSendMessageMutation,
    useMoveMutation,
    useNewGameFriendsQuery,
    useResignMutation,
    useDeleteGameMutation,
  }

  // The cast is what lets one factory serve both: chess and go satisfy
  // GameDrawApi and see the draw hooks on the returned type, words does not and
  // does not. The runtime spread and the conditional type agree by
  // construction, since both key on the same three calls being present. The
  // results hook is handed out the same way.
  return {
    ...base,
    ...(hasDraws ? drawHooks : {}),
    ...(typeof results === 'function' ? { useGameResultsQuery } : {}),
  } as typeof base &
    (A extends GameDrawApi ? typeof drawHooks : object) &
    (A extends GameResultsApi
      ? { useGameResultsQuery: typeof useGameResultsQuery }
      : object)
}
