// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// The stats page shared by chess, go and words: totals over the ended games,
// then the record against each opponent, whose name opens the ended games
// against them. Every string arrives resolved from
// the app, as in the rest of the shared game shell, so no lingui string lives
// here and nothing lands in the catalogs of the apps that are not games.

import { type ReactNode } from 'react'
import { Link, useRouter } from '@tanstack/react-router'
import { type LucideIcon } from 'lucide-react'
import { PageHeader } from '../layout/page-header'
import { Main } from '../layout/main'
import { Card } from '../ui/card'
import { EmptyState } from '../ui/empty-state'
import { Skeleton } from '../ui/skeleton'
import { GeneralError } from '../../features/errors/general-error'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui/table'
import { useFormat } from '../../hooks/use-format'
import { getAppPath } from '../../lib/app-path'
import { path, tryPath } from '../../lib/request-path'
import type { GameStats, GameStatsTotals } from '../../lib/game-stats'

export interface GameStatsLabels {
  played: string
  won: string
  lost: string
  drawn: string
  opponent: string
  date: string
  result: string
  /** The back button on one opponent's games. */
  back: string
  /** Shown in place of the page while no game has ended. */
  empty: string
}

interface GameStatsPageProps {
  /** The page title. Already translated by the caller. */
  title: ReactNode
  stats: GameStats
  labels: GameStatsLabels
  /** From the address: show the games against this opponent instead. */
  opponentId?: string
  /** Defaults to the calling app's own `images/icon.svg`. */
  icon?: LucideIcon | string
  /** The finished games have not arrived yet. */
  isLoading?: boolean
  /** The finished games failed to load. Shown with a retry. */
  error?: unknown
  onRetry?: () => void
}

// Typed wide: every app type-checks this file, and only the games have the
// route.
const STATS_ROUTE: string = '/stats'

// Stretched over its row, so the whole row is the target.
const ROW_LINK = 'after:absolute after:inset-0 hover:underline'

const COLUMNS: (keyof GameStatsTotals)[] = ['played', 'won', 'lost', 'drawn']

export function GameStatsPage({
  title,
  stats,
  labels,
  opponentId,
  icon,
  isLoading,
  error,
  onRetry,
}: GameStatsPageProps) {
  const { totals, opponents } = stats
  const router = useRouter()
  const { formatDate } = useFormat()
  const selected = opponentId
    ? opponents.find((row) => row.id === opponentId)
    : undefined

  if (selected && !isLoading && !error) {
    return (
      <div className='flex h-full flex-col overflow-hidden'>
        <PageHeader
          title={selected.name}
          back={{
            label: labels.back,
            onFallback: () => router.navigate({ to: STATS_ROUTE }),
          }}
        />
        <Main className='min-h-0 flex-1 overflow-y-auto p-4'>
          <Card className='py-0'>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{labels.date}</TableHead>
                  <TableHead className='text-end'>{labels.result}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stats.games
                  .filter((game) => game.opponents.includes(selected.id))
                  .map((game) => {
                    // A deleted game has no page, nor has an id that cannot
                    // be one path segment.
                    const url = game.deleted
                      ? null
                      : tryPath(() => path`/${game.id}`)
                    const date = formatDate(new Date(game.ended * 1000))
                    return (
                      <TableRow key={game.id} className='relative'>
                        <TableCell className='font-medium tabular-nums'>
                          {url ? (
                            <Link preload={false} to={url} className={ROW_LINK}>
                              {date}
                            </Link>
                          ) : (
                            date
                          )}
                        </TableCell>
                        <TableCell className='text-end'>
                          {labels[game.result]}
                        </TableCell>
                      </TableRow>
                    )
                  })}
              </TableBody>
            </Table>
          </Card>
        </Main>
      </div>
    )
  }

  return (
    <div className='flex h-full flex-col overflow-hidden'>
      <PageHeader title={title} />
      <Main className='flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-4'>
        {isLoading ? (
          <div className='grid grid-cols-2 gap-3 sm:grid-cols-4'>
            {COLUMNS.map((key) => (
              <Skeleton key={key} className='h-20' />
            ))}
          </div>
        ) : error ? (
          <GeneralError error={error} minimal mode='inline' reset={onRetry} />
        ) : totals.played === 0 ? (
          <div className='flex flex-1 items-center justify-center'>
            <EmptyState
              // Resolved during render, not at import: the app path arrives
              // from the shell asynchronously.
              icon={icon ?? `${getAppPath()}/images/icon.svg`}
              title={labels.empty}
            />
          </div>
        ) : (
          <>
            <dl className='grid grid-cols-2 gap-3 sm:grid-cols-4'>
              {COLUMNS.map((key) => (
                <Card key={key} className='gap-1 px-[var(--card-px)]'>
                  <dt className='text-muted-foreground text-sm'>
                    {labels[key]}
                  </dt>
                  <dd className='text-2xl font-semibold tabular-nums'>
                    {totals[key]}
                  </dd>
                </Card>
              ))}
            </dl>

            {opponents.length > 0 ? (
              <Card className='py-0'>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{labels.opponent}</TableHead>
                      {COLUMNS.map((key) => (
                        <TableHead key={key} className='text-end'>
                          {labels[key]}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {opponents.map((row) => (
                      <TableRow key={row.id} className='relative'>
                        <TableCell className='max-w-48 truncate font-medium'>
                          <Link
                            preload={false}
                            to={STATS_ROUTE}
                            search={{ opponent: row.id } as never}
                            className={ROW_LINK}
                          >
                            {row.name}
                          </Link>
                        </TableCell>
                        {COLUMNS.map((key) => (
                          <TableCell
                            key={key}
                            className='text-end tabular-nums'
                          >
                            {row[key]}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
            ) : null}
          </>
        )}
      </Main>
    </div>
  )
}
