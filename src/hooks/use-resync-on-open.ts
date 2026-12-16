// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useRef, useState } from 'react'
import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import type {
  ChatWebsocketListener,
  ChatWebsocketStatusListener,
} from '../lib/realtime-websocket-manager'

/** What useResyncOnOpen subscribes to: a realtime websocket manager. */
export interface ResyncSocket {
  subscribe(
    key: string,
    options: {
      chatKey?: string
      onMessage?: ChatWebsocketListener
      onStatusChange?: ChatWebsocketStatusListener
    }
  ): () => void
}

export interface ResyncOptions {
  enabled?: boolean
  /** Milliseconds the read waits after the socket opens. */
  delay?: number
  /** Whether the query key names one query only. */
  exact?: boolean
  /** The socket's frames, heard on the same subscription. */
  onMessage?: ChatWebsocketListener
}

/**
 * Keep a query whose changes a socket tells of current across the socket's
 * openings: each time it opens, the first time included, the query is read
 * again, since a change made before the socket could tell of it - after the
 * query's first read, or while the socket was down - would otherwise go
 * unshown. A query nothing holds yet is left to its own first read, which
 * comes after the opening; one read since the opening is current and is left
 * too. Answers whether the socket is open, so a page may poll only while it
 * is not.
 */
export function useResyncOnOpen(
  manager: ResyncSocket | null | undefined,
  key: string,
  queryKey: QueryKey,
  { enabled = true, delay = 0, exact = false, onMessage }: ResyncOptions = {}
): boolean {
  const queryClient = useQueryClient()
  const [live, setLive] = useState(false)
  const listener = useRef(onMessage)
  useEffect(() => {
    listener.current = onMessage
  })
  // The key by value, so a literal array each render does not subscribe
  // again.
  const target = JSON.stringify(queryKey)
  useEffect(() => {
    if (!enabled || !manager) return undefined
    const queried = JSON.parse(target) as QueryKey
    let timer: ReturnType<typeof setTimeout> | undefined
    const opened = () => {
      clearTimeout(timer)
      const state = queryClient.getQueryState(queried)
      const held = Boolean(state && state.dataUpdatedAt > 0)
      // A read under way began before the opening, and may answer from
      // before it.
      const underway = state?.fetchStatus === 'fetching'
      if (!held && !underway) return
      const at = Date.now()
      timer = setTimeout(() => {
        const now = queryClient.getQueryState(queried)
        if (!underway && now && now.dataUpdatedAt > at) return
        void queryClient.invalidateQueries({ queryKey: queried, exact })
      }, delay)
    }
    const unsubscribe = manager.subscribe(key, {
      chatKey: key,
      onMessage: (event) => listener.current?.(event),
      onStatusChange: (snapshot) => {
        const ready = snapshot.status === 'ready'
        if (ready) opened()
        else clearTimeout(timer)
        setLive(ready)
      },
    })
    return () => {
      clearTimeout(timer)
      unsubscribe()
      setLive(false)
    }
  }, [enabled, manager, key, target, delay, exact, queryClient])
  return live
}
