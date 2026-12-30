// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// The in-game chat list shared by chess, go and words. The move line is a
// render prop, which chess and go omit: their move list shows the moves. Every
// other string arrives resolved from the app.

import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
} from 'react'
import type {
  UseInfiniteQueryResult,
  InfiniteData,
} from '@tanstack/react-query'
import { GeneralError } from '../../features/errors/general-error'
import { LoadMoreTrigger } from '../load-more-trigger'
import { Skeleton } from '../ui/skeleton'
import { getChatBubbleToneClass } from '../../lib/chat-ui'
import { useFormat } from '../../hooks/use-format'
import { cn } from '../../lib/utils'

/** The message fields the list reads. Each game's own type is this. */
export interface GameChatMessage {
  id: string
  member: string
  name: string
  body: string
  type: string
  /**
   * For type 'system': the event kind (resign / draw_offer / draw_accept /
   * draw_decline / score_accept / score_agreed / score_resume). Empty or
   * absent on legacy rows, which fall back to `body`.
   */
  event?: string
  created: number
}

/**
 * System events, resolved by the app. Each is optional, and an absent one - or
 * a callback returning nullish - renders the row's stored `body` instead.
 */
export interface GameChatSystemLabels {
  resigned?: (name: string) => ReactNode
  drawOffered?: (name: string) => ReactNode
  drawAgreed?: ReactNode
  drawDeclined?: (name: string) => ReactNode
  scoreAccepted?: (name: string) => ReactNode
  scoreAgreed?: ReactNode
  scoreResumed?: (name: string) => ReactNode
}

interface GameChatMessageListProps<M extends GameChatMessage> {
  messagesQuery: UseInfiniteQueryResult<InfiniteData<unknown>, unknown>
  chatMessages: M[]
  isLoadingMessages: boolean
  messagesError: unknown
  currentUserIdentity: string
  emptyLabel: string
  systemLabels?: GameChatSystemLabels
  /** The move line. Omit to leave moves out, where a move list shows them. */
  renderMove?: (message: M, isSent: boolean) => ReactNode
  /**
   * Name the sender above the first bubble of each run of received messages
   * from one member. Words sets it when a game has more than one opponent;
   * with one, every received bubble is theirs.
   */
  showNames?: boolean
}

// A chat line, as against a move or a system line.
function isBubble(message: GameChatMessage): boolean {
  return message.type !== 'system' && message.type !== 'move'
}

export function GameChatMessageList<M extends GameChatMessage>({
  messagesQuery,
  chatMessages: activity,
  isLoadingMessages,
  messagesError,
  currentUserIdentity,
  emptyLabel,
  systemLabels = {},
  renderMove,
  showNames = false,
}: GameChatMessageListProps<M>) {
  const { formatDate, formatDateTime, zonedDay, timestampAt } = useFormat()
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const messagesEndRef = useRef<HTMLDivElement | null>(null)
  const prevScrollHeightRef = useRef<number>(0)
  const isLoadingMoreRef = useRef(false)
  const skipNextAutoScrollRef = useRef(false)
  const isInitialLoadRef = useRef(true)
  const prevMessageCountRef = useRef<number>(0)

  const showMoves = Boolean(renderMove)
  const chatMessages = useMemo(
    () => (showMoves ? activity : activity.filter((m) => m.type !== 'move')),
    [activity, showMoves]
  )
  // Pages holding only moves say nothing about the chat, so it is not known
  // to be empty until the last page is in.
  const stillLooking =
    !showMoves &&
    chatMessages.length === 0 &&
    Boolean(messagesQuery.hasNextPage)

  // Grouped by the day each message has in the user's zone, the zone its
  // time is shown in, so a message never sits under another day's heading.
  // The key is a YYYY-MM-DD string, which keeps insertion order.
  const groupedMessages = useMemo(() => {
    const groups: Record<string, M[]> = {}
    chatMessages.forEach((message) => {
      const date = zonedDay(new Date(message.created * 1000))
      if (!groups[date]) {
        groups[date] = []
      }
      groups[date].push(message)
    })
    return groups
  }, [chatMessages, zonedDay])

  const handleLoadMore = useCallback(() => {
    if (messagesQuery.isFetchingNextPage || !messagesQuery.hasNextPage) return

    if (scrollContainerRef.current) {
      prevScrollHeightRef.current = scrollContainerRef.current.scrollHeight
      isLoadingMoreRef.current = true
    }

    messagesQuery.fetchNextPage()
  }, [messagesQuery])

  useLayoutEffect(() => {
    if (
      isLoadingMoreRef.current &&
      scrollContainerRef.current &&
      !messagesQuery.isFetchingNextPage
    ) {
      const newScrollHeight = scrollContainerRef.current.scrollHeight
      const scrollDiff = newScrollHeight - prevScrollHeightRef.current
      scrollContainerRef.current.scrollTop += scrollDiff
      skipNextAutoScrollRef.current = true
      isLoadingMoreRef.current = false
    }
  }, [chatMessages, messagesQuery.isFetchingNextPage])

  useEffect(() => {
    const prevCount = prevMessageCountRef.current
    const currentCount = chatMessages.length

    if (isInitialLoadRef.current && currentCount > 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'instant' })
      isInitialLoadRef.current = false
    } else if (skipNextAutoScrollRef.current) {
      skipNextAutoScrollRef.current = false
    } else if (!isLoadingMoreRef.current && currentCount > prevCount) {
      requestAnimationFrame(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
      })
    }

    prevMessageCountRef.current = currentCount
  }, [chatMessages])

  if (isLoadingMessages || (stillLooking && !messagesError)) {
    return (
      <div className='flex flex-1 w-full flex-col justify-end gap-3 p-3'>
        {Array.from({ length: 3 }).map((_, i) => (
          <div
            key={i}
            className={cn(
              'flex w-full flex-col gap-1',
              i % 2 === 0 ? 'items-start' : 'items-end'
            )}
          >
            <Skeleton
              className={cn(
                'h-8 w-[70%] rounded-[12px]',
                i % 2 === 0 ? 'rounded-es-[4px]' : 'rounded-ee-[4px]'
              )}
            />
          </div>
        ))}
      </div>
    )
  }

  const errorNotice = messagesError ? (
    <GeneralError
      error={messagesError}
      minimal
      mode='inline'
      // Only the page that failed, where it was an older one.
      reset={
        messagesQuery.isFetchNextPageError
          ? handleLoadMore
          : messagesQuery.refetch
      }
      className='w-full max-w-md'
    />
  ) : null

  if (errorNotice && chatMessages.length === 0) {
    return (
      <div className='flex w-full flex-1 flex-col items-center justify-center py-4'>
        {errorNotice}
      </div>
    )
  }

  if (chatMessages.length === 0) {
    return (
      <div className='flex flex-1 flex-col items-center justify-center py-4 text-center'>
        <p className='text-muted-foreground text-xs'>{emptyLabel}</p>
      </div>
    )
  }

  return (
    <div
      ref={scrollContainerRef}
      className='flex w-full flex-1 flex-col justify-start gap-2 overflow-y-auto py-2 px-3 pb-3'
    >
      {/* Above the messages held, where the ones that failed belong. */}
      {errorNotice ? (
        <div className='flex justify-center'>{errorNotice}</div>
      ) : null}
      {/* Off after a failure: in view, it would ask again without end. */}
      <LoadMoreTrigger
        onLoadMore={handleLoadMore}
        hasMore={!messagesError && (messagesQuery.hasNextPage ?? false)}
        isLoading={messagesQuery.isFetchingNextPage}
        rootMargin='100px'
      />

      {Object.keys(groupedMessages).map((key) => (
        <Fragment key={key}>
          <div className='my-2 flex items-center justify-center'>
            <div className='text-muted-foreground text-[10px]'>
              {/* Noon of the day in the user's zone: an instant that is
                  that day there, whichever way a DST change moves midnight. */}
              {formatDate(new Date(timestampAt(key, 720) * 1000))}
            </div>
          </div>

          {groupedMessages[key].map((message, index) => {
            // System messages — localised per viewer from the event kind and
            // the actor name. Legacy rows (no event) fall back to the body.
            if (message.type === 'system') {
              const name = message.name
              let label: ReactNode = null
              if (message.event === 'resign') {
                label = systemLabels.resigned?.(name)
              } else if (message.event === 'draw_offer') {
                label = systemLabels.drawOffered?.(name)
              } else if (message.event === 'draw_accept') {
                label = systemLabels.drawAgreed
              } else if (message.event === 'draw_decline') {
                label = systemLabels.drawDeclined?.(name)
              } else if (message.event === 'score_accept') {
                label = systemLabels.scoreAccepted?.(name)
              } else if (message.event === 'score_agreed') {
                label = systemLabels.scoreAgreed
              } else if (message.event === 'score_resume') {
                label = systemLabels.scoreResumed?.(name)
              }
              const text = label ?? message.body
              return (
                <div
                  key={`${message.id}-${index}`}
                  className='flex justify-center py-1'
                >
                  <span className='text-muted-foreground text-[11px] italic'>
                    {text}
                  </span>
                </div>
              )
            }

            const isSent = Boolean(
              currentUserIdentity && message.member === currentUserIdentity
            )

            if (message.type === 'move') {
              return (
                <div
                  key={`${message.id}-${index}`}
                  className='flex justify-center py-0.5'
                >
                  <span className='text-[11px] text-muted-foreground/60'>
                    {renderMove?.(message, isSent)}
                  </span>
                </div>
              )
            }

            // A run is the bubbles one member sends between other lines; a
            // move, a system line or another sender ends it.
            const previous =
              index > 0 ? groupedMessages[key][index - 1] : undefined
            const named =
              showNames &&
              !isSent &&
              Boolean(message.name) &&
              (!previous ||
                !isBubble(previous) ||
                previous.member !== message.member)

            return (
              <div
                key={`${message.id}-${index}`}
                className={cn(
                  'group mb-1 flex w-full flex-col gap-0.5',
                  isSent ? 'items-end' : 'items-start'
                )}
              >
                {named && (
                  <span className='text-muted-foreground ms-1 text-[11px] font-semibold'>
                    {message.name}
                  </span>
                )}
                <div className='flex items-end gap-1.5'>
                  {/* Shown on hover, and always where there is no hover. */}
                  {isSent && (
                    <span className='text-muted-foreground/70 opacity-0 transition-opacity group-hover:opacity-100 [@media(hover:none)]:opacity-100 text-[9px]'>
                      {formatDateTime(new Date(message.created * 1000))}
                    </span>
                  )}

                  <div
                    className={cn(
                      'relative max-w-[85%] px-2.5 py-1.5 text-sm wrap-break-word',
                      getChatBubbleToneClass(isSent)
                    )}
                  >
                    <p className='leading-relaxed whitespace-pre-wrap'>
                      {message.body}
                    </p>
                  </div>

                  {!isSent && (
                    <span className='text-muted-foreground/70 opacity-0 transition-opacity group-hover:opacity-100 [@media(hover:none)]:opacity-100 text-[9px]'>
                      {formatDateTime(new Date(message.created * 1000))}
                    </span>
                  )}
                </div>
              </div>
            )
          })}
        </Fragment>
      ))}
      <div ref={messagesEndRef} />
    </div>
  )
}
