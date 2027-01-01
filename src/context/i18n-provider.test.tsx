// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { I18nProvider, type Catalogs } from './i18n-provider'

// A catalog that never arrives, so the fallback stays.
const catalogs = { en: () => new Promise(() => {}) } as unknown as Catalogs

describe('I18nProvider while the first catalog loads', () => {
  it('centres its spinner in the whole window, where the shell’s own stood', () => {
    render(<I18nProvider catalogs={catalogs}>page</I18nProvider>)
    expect(screen.getByRole('status')).toHaveClass(
      'min-h-svh',
      'items-center',
      'justify-center'
    )
    expect(screen.queryByText('page')).toBeNull()
  })

  it('draws nothing for an empty fallback', () => {
    render(
      <I18nProvider catalogs={catalogs} bootstrapFallback={<></>}>
        page
      </I18nProvider>
    )
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByText('page')).toBeNull()
  })
})
