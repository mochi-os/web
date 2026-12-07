// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// The idle preload of the create form fetches ahead only where route-prefetch
// would: not offline, on data saver or a 2G-class link. A page opened in a
// background tab preloads once it is first shown.

import { afterEach, describe, it, expect, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { I18nProvider } from '@lingui/react'
import { i18n } from '@lingui/core'
import { CreateEntityDialog } from './create-entity-dialog'

function mount() {
  return render(
    <I18nProvider i18n={i18n}>
      <CreateEntityDialog
        open={false}
        onOpenChange={() => {}}
        title='Create wiki'
        submitLabel='Create wiki'
        onSubmit={vi.fn()}
        hideTrigger
      />
    </I18nProvider>
  )
}

function idleCallbacks() {
  const idle = vi.fn(() => 1)
  vi.stubGlobal('requestIdleCallback', idle)
  vi.stubGlobal('cancelIdleCallback', () => {})
  return idle
}

describe('CreateEntityDialog idle preload gate', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it.each([
    [
      'offline',
      () => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false),
    ],
    [
      'data saver',
      () =>
        vi.stubGlobal('navigator', {
          onLine: true,
          connection: { saveData: true },
        }),
    ],
    [
      'a 2G link',
      () =>
        vi.stubGlobal('navigator', {
          onLine: true,
          connection: { effectiveType: '2g' },
        }),
    ],
  ])('asks for nothing ahead %s', (_, setup) => {
    const idle = idleCallbacks()
    setup()
    const { unmount } = mount()
    expect(idle).not.toHaveBeenCalled()
    unmount()
  })

  it('asks once the page settles otherwise', () => {
    const idle = idleCallbacks()
    const { unmount } = mount()
    expect(idle).toHaveBeenCalledTimes(1)
    unmount()
  })

  it('waits in a background tab until the tab is shown', () => {
    const idle = idleCallbacks()
    const visibility = vi
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('hidden')
    const { unmount } = mount()
    expect(idle).not.toHaveBeenCalled()

    visibility.mockReturnValue('visible')
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(idle).toHaveBeenCalledTimes(1)

    // Shown again later, it does not ask a second time
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(idle).toHaveBeenCalledTimes(1)
    unmount()
  })

  it('stops waiting when the dialog goes away before the tab is shown', () => {
    const idle = idleCallbacks()
    const visibility = vi
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('hidden')
    const { unmount } = mount()
    unmount()
    visibility.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(idle).not.toHaveBeenCalled()
  })
})
