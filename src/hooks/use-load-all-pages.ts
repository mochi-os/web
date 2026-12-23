// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { useEffect } from 'react'

interface PagedQuery {
  isSuccess: boolean
  hasNextPage: boolean
  isFetchingNextPage: boolean
  isError: boolean
  fetchNextPage: () => unknown
}

/**
 * Keeps fetching older pages until there are none, and says when that is.
 * The game clocks need every move's time, and the activity arrives a page at
 * a time. A failed page stops the loop rather than retrying it forever.
 */
export function useLoadAllPages(query: PagedQuery, enabled = true): boolean {
  const { isSuccess, hasNextPage, isFetchingNextPage, isError, fetchNextPage } =
    query
  useEffect(() => {
    if (enabled && hasNextPage && !isFetchingNextPage && !isError) {
      fetchNextPage()
    }
  }, [enabled, hasNextPage, isFetchingNextPage, isError, fetchNextPage])
  // Not before the first page: until then there is no next page either.
  return isSuccess && !hasNextPage
}
