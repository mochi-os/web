// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { I18nProvider } from '@lingui/react'
import { i18n } from '@lingui/core'
import { AuditTimeline } from './audit-timeline'

describe('AuditTimeline failure', () => {
  it('says the trail could not be read, unlike an empty one, and retries', async () => {
    const entry = {
      id: 'a1',
      action: 'listing.created',
      data: '{}',
      actor: 'system',
      actor_name: '',
      timestamp: 1700000000,
    }
    const fetchAudit = vi
      .fn()
      .mockRejectedValueOnce({})
      .mockResolvedValueOnce({ audit: [entry] })
    render(
      <I18nProvider i18n={i18n}>
        <AuditTimeline
          kind='listing'
          object='l1'
          fetchAudit={fetchAudit}
          actionLabels={{ 'listing.created': 'Created' }}
          formatFingerprint={(actor) => actor}
        />
      </I18nProvider>
    )
    expect(
      await screen.findByText('Failed to load history')
    ).toBeInTheDocument()
    expect(screen.getByText('History')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Created')).toBeInTheDocument()
    expect(screen.queryByText('Failed to load history')).toBeNull()
    expect(fetchAudit).toHaveBeenCalledTimes(2)
  })

  it('still shows nothing for a trail with no entries', async () => {
    const { container } = render(
      <I18nProvider i18n={i18n}>
        <AuditTimeline
          kind='listing'
          object='l1'
          fetchAudit={async () => ({ audit: [] })}
          actionLabels={{}}
          formatFingerprint={(actor) => actor}
        />
      </I18nProvider>
    )
    await waitFor(() => expect(container.innerHTML).toBe(''))
  })
})

describe('AuditTimeline', () => {
  it('labels an action the caller has no word for as Unknown', async () => {
    render(
      <I18nProvider i18n={i18n}>
        <AuditTimeline
          kind='listing'
          object='l1'
          fetchAudit={async () => ({
            audit: [
              {
                id: 'a1',
                action: 'weird.key',
                data: '{}',
                actor: 'system',
                actor_name: '',
                timestamp: 1700000000,
              },
            ],
          })}
          actionLabels={{}}
          formatFingerprint={(actor) => actor}
        />
      </I18nProvider>
    )
    expect(await screen.findByText('Unknown')).toBeInTheDocument()
    expect(screen.queryByText('weird.key')).not.toBeInTheDocument()
  })

  it('names an unnamed actor by the server fingerprint, never the id', async () => {
    render(
      <I18nProvider i18n={i18n}>
        <AuditTimeline
          kind='listing'
          object='l1'
          fetchAudit={async () => ({
            audit: [
              {
                id: 'a1',
                action: 'listing.created',
                data: '{}',
                actor: 'ENTITYID000000000000',
                actor_name: '',
                actor_fingerprint: 'abc123def',
                timestamp: 1700000000,
              },
            ],
          })}
          actionLabels={{ 'listing.created': 'Created' }}
          formatFingerprint={(fingerprint) => `fp:${fingerprint}`}
        />
      </I18nProvider>
    )
    expect(await screen.findByText(/fp:abc123def/)).toBeInTheDocument()
    expect(screen.queryByText(/ENTITYID/)).not.toBeInTheDocument()
  })

  it('leaves the separator off an entry the server names nobody on', async () => {
    render(
      <I18nProvider i18n={i18n}>
        <AuditTimeline
          kind='auction'
          object='a1'
          fetchAudit={async () => ({
            audit: [
              {
                id: 'a1',
                action: 'auction.bid_placed',
                data: '{}',
                actor: '',
                actor_name: '',
                actor_fingerprint: '',
                timestamp: 1700000000,
              },
            ],
          })}
          actionLabels={{ 'auction.bid_placed': 'Bid placed' }}
          formatFingerprint={(fingerprint) => fingerprint}
        />
      </I18nProvider>
    )
    expect(await screen.findByText('Bid placed')).toBeInTheDocument()
    expect(screen.queryByText(/·/)).not.toBeInTheDocument()
  })

  it('names an entry the caller has a word for its actor by that word', async () => {
    render(
      <I18nProvider i18n={i18n}>
        <AuditTimeline
          kind='order'
          object='o1'
          fetchAudit={async () => ({
            audit: [
              {
                id: 'a1',
                action: 'order.refunded',
                data: '{}',
                actor: 'staff',
                actor_name: '',
                actor_fingerprint: '',
                timestamp: 1700000000,
              },
            ],
          })}
          actionLabels={{ 'order.refunded': 'Refunded' }}
          actorLabels={{ staff: 'Staff' }}
          formatFingerprint={(fingerprint) => fingerprint}
        />
      </I18nProvider>
    )
    expect(await screen.findByText(/· Staff$/)).toBeInTheDocument()
  })

  it('loads the next page on the cursor the last page answered', async () => {
    const entry = (id: string, action: string) => ({
      id,
      action,
      data: '{}',
      actor: 'system',
      actor_name: '',
      timestamp: 1700000000,
    })
    const fetchAudit = vi.fn(
      async (params: {
        kind: string
        object: string
        limit: number
        after?: string
      }) =>
        params.after === 'c1'
          ? // The first page's last entry again, as a moved boundary sends it.
            { audit: [entry('a1', 'first'), entry('a2', 'second')], next: '' }
          : { audit: [entry('a1', 'first')], next: 'c1' }
    )
    render(
      <I18nProvider i18n={i18n}>
        <AuditTimeline
          kind='listing'
          object='l1'
          fetchAudit={fetchAudit}
          actionLabels={{ first: 'First', second: 'Second' }}
          formatFingerprint={(fingerprint) => fingerprint}
        />
      </I18nProvider>
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }))
    expect(await screen.findByText('Second')).toBeInTheDocument()
    expect(fetchAudit).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'listing', object: 'l1', after: 'c1' })
    )
    expect(screen.getAllByText('First')).toHaveLength(1)
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Load more' })
      ).not.toBeInTheDocument()
    )
  })

  it('offers no next page when the answer says nothing follows', async () => {
    render(
      <I18nProvider i18n={i18n}>
        <AuditTimeline
          kind='listing'
          object='l1'
          fetchAudit={async () => ({
            audit: [
              {
                id: 'a1',
                action: 'listing.created',
                data: '{}',
                actor: 'system',
                actor_name: '',
                timestamp: 1700000000,
              },
            ],
            next: '',
          })}
          actionLabels={{ 'listing.created': 'Created' }}
          formatFingerprint={(fingerprint) => fingerprint}
        />
      </I18nProvider>
    )
    expect(await screen.findByText('Created')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Load more' })
    ).not.toBeInTheDocument()
  })
})
