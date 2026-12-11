// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0
// The query sits apart from the page so a route's loader can start it without
// pulling the page, its header and their packages into the app's first load.

import { queryOptions } from '@tanstack/react-query'
import { apiClient } from '../../lib/api-client'

export type DocumentName = 'rules' | 'terms' | 'privacy'

interface DocumentResponse {
  name: string
  body: string
  html: string
}

/**
 * One of the server-level documents, as DocumentPage and a route's loader
 * ask for it, so a loader that starts it beside the route's code hands the
 * page its answer. Fresh across the page mounting; the documents change only
 * when an administrator edits them.
 */
export function documentQuery(name: DocumentName) {
  return queryOptions({
    queryKey: ['document', name],
    queryFn: async () => {
      const response = await apiClient.post<DocumentResponse>(
        '-/document/get',
        { name }
      )
      return response.data.html ?? ''
    },
    staleTime: 30_000,
  })
}
