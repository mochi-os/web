// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// A project's or CRM's item list and people, as every view of them asks: the
// page, the item panel with its parent picker and links, the create dialog,
// the comment list, and the route loader that starts both before the page
// draws. One key, one fetcher and one freshness window each, so a loader's
// prefetch or a second observer reuses the answer rather than download it
// again. The entity websocket's events and the page's own edits invalidate
// them, and the websocket hook asks again on subscribing (unless just fetched)
// and after a reconnect, for what changed while nothing was listening.

import { t } from '@lingui/core/macro'
import { queryOptions } from '@tanstack/react-query'
import type { EntityAttachment, EntityComment } from '../../types/entity-object'

/** How long an item list or people list counts as fresh, in milliseconds. */
export const ENTITY_LIST_FRESH = 60_000

// How many item-list fetches have begun, for every container alike.
let fetches = 0

/**
 * The count of item-list fetches begun so far. Each list carries the count
 * its own fetch began at as `fetch`, so a list whose count is greater than
 * the one a write was answered at was asked for after it, and holds it.
 */
export function entityObjectsFetches() {
  return fetches
}

export function entityObjectsQuery<TList extends { objects: unknown[] }>(
  listObjects: (containerId: string) => Promise<{ data: TList }>,
  containerId: string
) {
  return queryOptions({
    queryKey: ['objects', containerId],
    queryFn: async (): Promise<TList & { fetch: number }> => {
      const number = ++fetches
      return { ...(await listObjects(containerId)).data, fetch: number }
    },
    staleTime: ENTITY_LIST_FRESH,
  })
}

/**
 * How long an item's comments or attachments count as fresh, in
 * milliseconds. The item panel starts both as it opens, and its tab bodies,
 * which mount once the panel's slide has settled, take that answer rather
 * than ask again. Only that long: nothing asks for them again when the page's
 * websocket subscribes, so an item opened later reads them afresh.
 */
export const ENTITY_ITEM_FRESH = 5_000

/** An item's comments, as the comment list and the item panel ask for them. */
export function entityCommentsQuery(
  listComments: (
    containerId: string,
    objectId: string
  ) => Promise<{ data: { comments: EntityComment[]; count: number } }>,
  containerId: string,
  objectId: string
) {
  return queryOptions({
    queryKey: ['comments', containerId, objectId],
    queryFn: async () => (await listComments(containerId, objectId)).data,
    staleTime: ENTITY_ITEM_FRESH,
  })
}

/** An item's attachments, as the attachments field and the item panel ask
 * for them. */
export function entityAttachmentsQuery(
  listAttachments: (
    containerId: string,
    objectId: string
  ) => Promise<{ data: { attachments: EntityAttachment[] } }>,
  containerId: string,
  objectId: string
) {
  return queryOptions({
    queryKey: ['attachments', containerId, objectId],
    queryFn: async () =>
      (await listAttachments(containerId, objectId)).data.attachments,
    staleTime: ENTITY_ITEM_FRESH,
  })
}

/**
 * The names of the people a container's values name, by entity id: the names
 * the item list carries beside its objects (`people`, for anyone a value
 * names: a member, someone picked from the directory who never joined, a
 * member who has left, everyone on a replica, which has no roster), then the
 * members' own. A server whose list carries no names gives the members alone.
 */
export function entityPeopleNames(
  people: { id: string; name: string }[] | undefined,
  listed: { objects: unknown[]; people?: Record<string, string> } | undefined
): Record<string, string> {
  const names: Record<string, string> = { ...(listed?.people ?? {}) }
  for (const person of people ?? []) names[person.id] = person.name
  return names
}

/**
 * A person's name from what the page knows, the one reader every view of a
 * person field uses. Undefined while nothing has loaded (a loaded list always
 * names the reader, so an empty one is still loading); "Unknown" once the
 * names are in and none is this person's, never their entity id. No names at
 * all (a design preview) will never name anyone.
 */
export function personName(
  names: Record<string, string> | undefined,
  id: string
): string | undefined {
  if (names?.[id]) return names[id]
  if (names && Object.keys(names).length === 0) return undefined
  return t`Unknown`
}

export function entityPeopleQuery(
  listPeople: (
    containerId: string
  ) => Promise<{ data: { people: { id: string; name: string }[] } }>,
  containerId: string
) {
  return queryOptions({
    queryKey: ['people', containerId],
    queryFn: async () => (await listPeople(containerId)).data.people,
    staleTime: ENTITY_LIST_FRESH,
  })
}
