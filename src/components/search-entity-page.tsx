// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { t } from '@lingui/core/macro'
import { useCallback, useState, useEffect, type ReactNode } from 'react'
import { Trans } from '@lingui/react/macro'
import { useQuery } from '@tanstack/react-query'
import { Search, Loader2, type LucideIcon } from 'lucide-react'
import { Input } from './ui/input'
import { requestHelpers } from '../lib/request'
import { getAppPath } from '../lib/app-path'
import { usePageTitle } from '../hooks/use-page-title'
import { Header } from './layout/header'
import { Main } from './layout/main'
import { GeneralError } from '../features/errors/general-error'
import { EntityCard, type EntityCardItem } from './entity-card'
import { isEntityLink } from './inline-entity-search'

interface DirectoryEntry extends EntityCardItem {
  class?: string
  location?: string
  subscribed?: boolean
  /** libp2p peer from a pasted mochi://<peer>/<entity> link; reaches a private entity. */
  peer?: string
}

type RecommendedEntity = EntityCardItem

interface FindEntityPageProps {
  /** Called when user clicks subscribe on an entity */
  onSubscribe: (entityId: string, entity: DirectoryEntry) => Promise<void>
  /** Resolve a pasted link (mochi://<peer>/<id> or a web URL) to a named entry via the app's probe action. */
  resolveUri?: (url: string) => Promise<DirectoryEntry | null>
  /** Set of already subscribed entity IDs or fingerprints */
  subscribedIds?: Set<string>
  /** Entity class being searched (e.g., "feed", "forum", "wiki") */
  entityClass: string
  /** API endpoint for directory search (e.g., "/feeds/directory/search") */
  searchEndpoint: string
  /** Icon to display for each result */
  icon: LucideIcon
  /** Tailwind classes for icon container (e.g., "bg-orange-500/10 text-orange-600") */
  iconClassName?: string
  /** Page title (e.g., "Find feeds") */
  title: string
  /** Input placeholder */
  placeholder?: string
  /** Empty state message when no results */
  emptyMessage?: string
  /** Label for subscribe button */
  subscribeLabel?: string
  /** Optional recommended entities to show when not searching */
  recommendations?: RecommendedEntity[]
  /** Whether recommendations are loading */
  isLoadingRecommendations?: boolean
  /** Whether recommendations failed to load */
  isRecommendationsError?: boolean
  /** Error object for recommendations failure */
  recommendationsError?: unknown
  /** Retry callback for failed recommendations */
  onRetryRecommendations?: () => void
  /** Text to start with, such as a share link a notification opened the page with */
  initialQuery?: string
  /** Rendered above the results for the settled query: what the app finds
   * beyond the directory, such as a person on another network. It may call
   * found(true) once it shows a result, and the page then shows no empty
   * message for that query. */
  supplement?: (query: string, found: (yes: boolean) => void) => ReactNode
  /** Rendered above the recommendations while nothing is searched: what the
   * app offers besides the directory, such as the user's accounts elsewhere. */
  aside?: ReactNode
}

export function FindEntityPage({
  onSubscribe,
  resolveUri,
  subscribedIds = new Set(),
  entityClass,
  searchEndpoint,
  icon: Icon,
  iconClassName = 'bg-primary/10 text-primary',
  title,
  placeholder = t`Search`,
  emptyMessage = t`No results found`,
  subscribeLabel = t`Subscribe`,
  recommendations = [],
  isLoadingRecommendations = false,
  isRecommendationsError = false,
  recommendationsError,
  onRetryRecommendations,
  initialQuery = '',
  supplement,
  aside,
}: FindEntityPageProps) {
  usePageTitle(title)

  const [searchQuery, setSearchQuery] = useState(initialQuery)
  const [debouncedSearch, setDebouncedSearch] = useState(initialQuery)
  const [pendingEntityId, setPendingEntityId] = useState<string | null>(null)

  // A pasted link - mochi://<peer>/<entity> (a private entity reached by peer)
  // or a web URL (https://server/<app>/<id>) - is resolved via the app's probe
  // action, not a directory search: the directory can't find a private/unlisted
  // entity, and can't match a raw URL string. Probe parses both link forms.
  // One settled query drives the probe, the directory search and the
  // supplement: the probe connects to the server a link names, so it waits
  // for the typing to stop like the search does, rather than going out for
  // every character of a link typed by hand.
  const settled = debouncedSearch.trim()
  const isLink = isEntityLink(settled)

  const { data: resolvedEntry, isLoading: isResolving } = useQuery({
    queryKey: [entityClass, 'resolve-link', settled],
    queryFn: () => resolveUri!(settled),
    enabled: isLink && !!resolveUri,
    retry: false,
    refetchOnWindowFocus: false,
  })

  // The settled query the supplement has a result for: a late answer for a
  // query since changed names that one, so it holds back no empty message.
  const [supplied, setSupplied] = useState('')
  const found = useCallback(
    (yes: boolean) =>
      setSupplied((current) =>
        yes ? settled : current === settled ? '' : current
      ),
    [settled]
  )
  const answered = supplied !== '' && supplied === settled

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery), 500)
    return () => clearTimeout(timer)
  }, [searchQuery])

  // Search query
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: [entityClass, 'directory-search', settled],
    queryFn: async () => {
      // Build an absolute URL so the client ignores the entity-context baseURL set by apiClient.
      // Without this, getApiBasepath() (e.g. /forums/va7kZSfKM/-/) gets prepended to the
      // relative searchEndpoint, producing double /-/-/ when a fingerprint is in the page meta.
      const base = `${window.location.origin}${getAppPath()}/`
      const url = new URL(searchEndpoint, base)
      url.searchParams.set('search', settled)
      // method-ok: searchEndpoint is each app's directory search, all marked read
      const response = await requestHelpers.get<
        DirectoryEntry[] | { results: DirectoryEntry[] }
      >(url.href)
      return Array.isArray(response) ? response : response.results || []
    },
    enabled: settled.length > 0 && !isLink,
  })

  const results = data || []

  const handleSubscribe = async (entity: DirectoryEntry) => {
    setPendingEntityId(entity.id)
    try {
      await onSubscribe(entity.id, entity)
    } finally {
      setPendingEntityId(null)
    }
  }

  const isSubscribed = (entity: DirectoryEntry) =>
    entity.subscribed ||
    subscribedIds.has(entity.id) ||
    (!!entity.fingerprint && subscribedIds.has(entity.fingerprint))

  const isRecommendationSubscribed = (entity: EntityCardItem) =>
    subscribedIds.has(entity.id) ||
    (!!entity.fingerprint && subscribedIds.has(entity.fingerprint))

  const filteredRecommendations = recommendations.filter(
    (rec) => !isRecommendationSubscribed(rec)
  )
  const filteredResults = results.filter((entity) => !isSubscribed(entity))

  return (
    <>
      <Header>
        <div className='flex items-center gap-2'>
          <Icon className='size-5' />
          <h1 className='text-lg font-semibold'>{title}</h1>
        </div>
      </Header>
      <Main>
        <div className='mx-auto max-w-2xl'>
          <div className='sticky top-0 z-10 -mx-2 bg-background px-2 pb-4 pt-4 md:-mx-4 md:px-4'>
            <div className='relative'>
              <Search className='text-muted-foreground absolute left-3 top-1/2 size-4 -translate-y-1/2' />
              <Input
                placeholder={placeholder}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className='ps-9 bg-muted/50 border-transparent focus:bg-background focus:border-input transition-all'
                autoFocus
              />
            </div>
          </div>

          <div className='space-y-6'>
            {settled && supplement?.(settled, found)}

            {isLink && isResolving && (
              <div className='flex items-center justify-center py-8'>
                <Loader2 className='text-muted-foreground size-5 animate-spin' />
              </div>
            )}

            {isLink && !isResolving && resolvedEntry && (
              <EntityCard
                entity={{
                  id: resolvedEntry.id,
                  name: resolvedEntry.name,
                  fingerprint: resolvedEntry.fingerprint,
                  blurb: resolvedEntry.blurb,
                }}
                icon={Icon}
                iconClassName={iconClassName}
                isPending={pendingEntityId === resolvedEntry.id}
                onSubscribe={() => handleSubscribe(resolvedEntry)}
                subscribeLabel={subscribeLabel}
              />
            )}

            {isLink && !isResolving && !resolvedEntry && !answered && (
              <div className='py-12 text-center'>
                <div className='bg-muted/50 rounded-full p-4 w-fit mx-auto mb-3'>
                  <Icon className='text-muted-foreground size-8' />
                </div>
                <h3 className='font-semibold text-sm'>{emptyMessage}</h3>
              </div>
            )}

            {!isLink && isLoading && settled && (
              <div className='flex flex-col items-center justify-center py-12 gap-2'>
                <Loader2 className='text-primary size-8 animate-spin' />
                <p className='text-sm text-muted-foreground'>
                  <Trans>Searching...</Trans>
                </p>
              </div>
            )}

            {isError && (
              <div className='py-12'>
                <GeneralError
                  error={error}
                  minimal
                  mode='inline'
                  reset={refetch}
                />
              </div>
            )}

            {!isLink &&
              !isLoading &&
              !isError &&
              settled &&
              !answered &&
              filteredResults.length === 0 && (
                <div className='py-12 text-center'>
                  <div className='bg-muted/50 rounded-full p-4 w-fit mx-auto mb-3'>
                    <Icon className='text-muted-foreground size-8' />
                  </div>
                  <h3 className='font-semibold text-sm'>{emptyMessage}</h3>
                  <p className='text-muted-foreground text-xs mt-1'>
                    <Trans>Try adjusting your search terms</Trans>
                  </p>
                </div>
              )}

            {!settled && aside}

            {!settled && (
              <div>
                {isLoadingRecommendations ? (
                  <div className='flex items-center justify-center py-8'>
                    <Loader2 className='text-muted-foreground size-5 animate-spin' />
                  </div>
                ) : isRecommendationsError ? (
                  <div className='py-8'>
                    <GeneralError
                      error={recommendationsError}
                      minimal
                      mode='inline'
                      reset={onRetryRecommendations}
                    />
                  </div>
                ) : filteredRecommendations.length === 0 ? (
                  <div className='flex flex-col items-center justify-center py-8 text-center text-muted-foreground'>
                    <Search className='size-12 opacity-20 mb-3' />
                  </div>
                ) : (
                  <div>
                    <p className='text-muted-foreground mb-3 text-xs font-medium uppercase tracking-wide'>
                      <Trans>Recommended</Trans>
                    </p>
                    <div className='space-y-1'>
                      {filteredRecommendations.map((rec) => (
                        <EntityCard
                          key={rec.id}
                          entity={rec}
                          icon={Icon}
                          iconClassName={iconClassName}
                          isPending={pendingEntityId === rec.id}
                          onSubscribe={() =>
                            handleSubscribe({
                              id: rec.id,
                              name: rec.name,
                              fingerprint: rec.fingerprint,
                            })
                          }
                          subscribeLabel={subscribeLabel}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {filteredResults.length > 0 && (
              <div className='space-y-1'>
                {filteredResults.map((entity) => (
                  <EntityCard
                    key={entity.fingerprint || entity.id}
                    entity={entity}
                    icon={Icon}
                    iconClassName={iconClassName}
                    isPending={pendingEntityId === entity.id}
                    onSubscribe={() => handleSubscribe(entity)}
                    subscribeLabel={subscribeLabel}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </Main>
    </>
  )
}
