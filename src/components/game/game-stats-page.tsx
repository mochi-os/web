// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// The stats page shared by chess, go and words: totals over the ended games,
// then the record against each opponent. Every string arrives resolved from
// the app, as in the rest of the shared game shell, so no lingui string lives
// here and nothing lands in the catalogs of the apps that are not games.

import { type ReactNode } from 'react'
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
import { getAppPath } from '../../lib/app-path'
import type { GameStats, GameStatsTotals } from '../../lib/game-stats'

export interface GameStatsLabels {
  played: string
  won: string
  lost: string
  drawn: string
  opponent: string
  /** Shown in place of the page while no game has ended. */
  empty: string
}

interface GameStatsPageProps {
  /** The page title. Already translated by the caller. */
  title: ReactNode
  stats: GameStats
  labels: GameStatsLabels
  /** Defaults to the calling app's own `images/icon.svg`. */
  icon?: LucideIcon | string
  /** The games list has not arrived yet. */
  isLoading?: boolean
  /** The games list failed to load. Shown with a retry. */
  error?: unknown
  onRetry?: () => void
}

const COLUMNS: (keyof GameStatsTotals)[] = ['played', 'won', 'lost', 'drawn']

export function GameStatsPage({
  title,
  stats,
  labels,
  icon,
  isLoading,
  error,
  onRetry,
}: GameStatsPageProps) {
  const { totals, opponents } = stats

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
                      <TableRow key={row.id}>
                        <TableCell className='max-w-48 truncate font-medium'>
                          {row.name}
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
