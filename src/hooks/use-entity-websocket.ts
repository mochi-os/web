// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useAuthStore } from '../stores/auth-store'
import {
  entityWebsocketManager,
  type EntityWebsocketEvent,
} from '../lib/entity-websocket-manager'

/**
 * How recently a list must have been fetched for the page that subscribes to
 * take it as current: long enough to cover the route loader's request and
 * the page mounting, in milliseconds.
 */
const ENTITY_LIST_JOIN = 5000

/** How long a run of design events must pause before the design reloads. */
const DESIGN_SETTLE = 300

interface UseEntityWebsocketOptions {
  /**
   * The app's entity noun, used in the server event type (`<entity>/update`)
   * and the root of the entity's query key.
   */
  entity: string
  /** Fingerprint of the subscribed entity. Undefined means do not connect. */
  fingerprint?: string
  /**
   * Called when a bulk sync batch lands. The entity, schema and populated flag
   * come from the route loader, so the caller re-runs it here.
   */
  onSync?: () => void
}

/**
 * Subscribe to an entity's WebSocket events and invalidate the queries each one
 * affects. The event vocabulary below is the entity object model crm and
 * projects both implement, so it lives here rather than being passed in.
 */
export function useEntityWebsocket({
  entity,
  fingerprint,
  onSync,
}: UseEntityWebsocketOptions) {
  const queryClient = useQueryClient()
  const authReady = useAuthStore((state) => state.isInitialized)
  const signedIn = useAuthStore((state) => state.isAuthenticated)
  // The account, not the token: the shell sends a fresh token every ten
  // minutes, and the manager reads it from the store whenever it connects.
  // Closing the socket on each refresh lost the events sent in the gap.
  const identity = useAuthStore((state) => state.identity)
  // Keep the latest onSync without re-subscribing the socket on every render.
  const onSyncRef = useRef(onSync)
  onSyncRef.current = onSync

  useEffect(() => {
    if (!authReady) return
    // Core refuses a socket with no signed-in user, and the manager retries a
    // refused one for as long as the page is open, so an anonymous reader
    // gets none. Signing in on the page opens it.
    if (!signedIn) return
    if (!fingerprint) return

    const invalidate = (queryKey: unknown[]) =>
      void queryClient.invalidateQueries({ queryKey })
    // A pending reload of the design, for a run of design events.
    let design: ReturnType<typeof setTimeout> | null = null

    // The item and people lists are held for a while (entity-queries.ts), and
    // whatever changed while this page was not listening - away on another
    // page, or before its socket opened - reached no handler. So they are
    // asked for again here, unless this navigation has only just fetched
    // them, and again after a reconnect.
    for (const queryKey of [
      ['objects', fingerprint],
      ['people', fingerprint],
    ]) {
      const updated = queryClient.getQueryState(queryKey)?.dataUpdatedAt ?? 0
      if (updated && Date.now() - updated > ENTITY_LIST_JOIN) {
        invalidate(queryKey)
      }
    }

    const handleMessage = (data: EntityWebsocketEvent) => {
      const pid = fingerprint

      if (data.type === 'socket/reopen') {
        invalidate(['objects', pid])
        invalidate(['people', pid])
        return
      }

      // Handled before the switch: an entity noun of 'object' would otherwise
      // produce a `case` that collides with 'object/update' below, and the
      // first matching case would win.
      if (data.type === `${entity}/update`) {
        // A bulk sync batch has landed. The entity, schema and populated flag
        // come from the route loader, so onSync() re-runs it; objects and
        // people are react-query keys and are invalidated here.
        onSyncRef.current?.()
        invalidate(['objects', pid])
        invalidate(['people', pid])
        return
      }

      switch (data.type) {
        case 'comment/create':
        case 'comment/update':
        case 'comment/delete':
          if (data.object) {
            invalidate(['comments', pid, data.object])
            invalidate(['object', pid, data.object])
          }
          break
        case 'object/create':
        case 'object/update':
        case 'object/delete':
          invalidate(['objects', pid])
          if (data.id) invalidate(['object', pid, data.id])
          break
        case 'object/ranks':
          invalidate(['objects', pid])
          break
        case 'values/update':
          if (data.id) invalidate(['object', pid, data.id])
          invalidate(['objects', pid])
          break
        case 'link/create':
        case 'link/delete':
          if (data.source) invalidate(['object', pid, data.source])
          if (data.target) invalidate(['object', pid, data.target])
          break
        case 'attachment/add':
        case 'attachment/remove':
          if (data.object) invalidate(['attachments', pid, data.object])
          break
        case 'class/create':
        case 'class/update':
        case 'class/delete':
        case 'field/create':
        case 'field/update':
        case 'field/delete':
        case 'field/reorder':
        case 'option/create':
        case 'option/update':
        case 'option/delete':
        case 'option/reorder':
        case 'view/create':
        case 'view/update':
        case 'view/delete':
        case 'view/reorder':
        case 'hierarchy/set':
          // The design editor holds the design as the [entity, id] query;
          // the board and list take theirs from the route loader, which
          // onSync re-runs. A design change arrives as a run of events (an
          // import sends one per class, field and option), so the reload
          // waits for the run to end.
          invalidate([entity, pid])
          if (design) clearTimeout(design)
          design = setTimeout(() => {
            design = null
            onSyncRef.current?.()
          }, DESIGN_SETTLE)
          break
      }
    }

    const unsubscribe = entityWebsocketManager.subscribe(
      fingerprint,
      handleMessage
    )
    return () => {
      if (design) clearTimeout(design)
      unsubscribe()
    }
  }, [authReady, signedIn, identity, entity, fingerprint, queryClient])
}
