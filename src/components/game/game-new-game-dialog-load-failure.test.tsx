// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Fixture strings only. No lingui macro in this file: every app's
// lingui.config.js scans lib/web/src/**, so fixtures would be extracted.

// The friend picker loads when the dialog opens. When its code cannot arrive,
// the dialog closes and says why, so the next open asks again. Its own file:
// the failing import is mocked for the whole file.

import { afterEach, describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { toast } from '../../lib/toast-utils'
import { GameNewGameDialog } from './game-new-game-dialog'

vi.mock('../person-picker', () => {
  throw new Error('offline')
})

afterEach(() => {
  vi.restoreAllMocks()
})

function show(friends: { id: string; name: string }[]) {
  const onOpenChange = vi.fn()
  render(
    <I18nProvider i18n={i18n}>
      <GameNewGameDialog
        open
        onOpenChange={onOpenChange}
        friends={friends}
        isLoading={false}
        error={null}
        onRetry={vi.fn()}
        mode='single'
        value=''
        onChange={vi.fn()}
        canSubmit={false}
        isSubmitting={false}
        onSubmit={vi.fn()}
        labels={{
          title: 'New game',
          description: 'Start a new test game',
          opponentLabel: 'Choose opponent',
          emptyTitle: 'No friends yet',
          emptyHint: 'Add friends in the People app to start playing',
          addFriends: 'Add friends',
          placeholder: 'Select a friend...',
          emptyMessage: 'No friends found',
          cancel: 'Cancel',
          submit: 'Start game',
        }}
      />
    </I18nProvider>
  )
  return onOpenChange
}

describe('GameNewGameDialog when the picker cannot load', () => {
  it('closes and says why', async () => {
    const error = vi.spyOn(toast, 'error').mockImplementation(() => '')
    const onOpenChange = show([{ id: 'f1', name: 'Ana' }])

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(error).toHaveBeenCalledTimes(1)
  })

  it('keeps the empty list open, which needs no picker', async () => {
    const error = vi.spyOn(toast, 'error').mockImplementation(() => '')
    const onOpenChange = show([])

    expect(await screen.findByText('No friends yet')).toBeInTheDocument()
    // Long enough for a load the dialog asked for to have failed
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
  })
})
