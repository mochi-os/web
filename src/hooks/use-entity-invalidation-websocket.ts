// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useAuthStore } from '../stores/auth-store'
import {
  entityWebsocketManager,
  type EntityWebsocketEvent,
} from '../lib/entity-websocket-manager'

export interface UseEntityInvalidationWebsocketOptions {
  /** Fingerprint of the subscribed entity. Undefined means do not connect. */
  fingerprint?: string
  /** WebSocket event types to listen for. */
  eventTypes: string[]
  /** React Query key to invalidate when a matching event arrives. */
  queryKey: unknown[]
}

/**
 * Subscribe to an entity's WebSocket events and invalidate a query key when
 * any specified event type is received, or the socket opens again after a drop.
 */
export function useEntityInvalidationWebsocket({
  fingerprint,
  eventTypes,
  queryKey,
}: UseEntityInvalidationWebsocketOptions) {
  const queryClient = useQueryClient()
  const authReady = useAuthStore((state) => state.isInitialized)
  const signedIn = useAuthStore((state) => state.isAuthenticated)
  // The account, not the token: a token refresh every ten minutes would
  // close the socket and lose what was sent in the gap; the manager reads the
  // current token whenever it connects.
  const identity = useAuthStore((state) => state.identity)

  useEffect(() => {
    if (!authReady) return
    // Core refuses a socket with no signed-in user, and the manager retries a
    // refused one for as long as the page is open, so an anonymous reader
    // gets none. Signing in on the page opens it.
    if (!signedIn) return
    if (!fingerprint) return

    const handleMessage = (data: EntityWebsocketEvent) => {
      // A socket opened again after a drop has lost what was sent meanwhile,
      // which may have been any of them.
      if (data.type === 'socket/reopen' || eventTypes.includes(data.type)) {
        void queryClient.invalidateQueries({ queryKey })
      }
    }

    return entityWebsocketManager.subscribe(fingerprint, handleMessage)
  }, [
    authReady,
    signedIn,
    identity,
    fingerprint,
    queryClient,
    eventTypes,
    queryKey,
  ])
}
