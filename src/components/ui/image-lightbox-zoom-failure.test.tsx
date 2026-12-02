// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// The zoom code loads when the first image opens. When it cannot (a dropped
// connection, or a deploy since the page loaded), the picture still shows,
// without zoom, rather than the page's error screen.

import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { I18nProvider } from '@lingui/react'
import { i18n } from '@lingui/core'
import { ImageLightbox } from './image-lightbox'

vi.mock('react-zoom-pan-pinch', () => {
  throw new Error('Failed to fetch dynamically imported module')
})

vi.mock('../../lib/shell-storage', () => ({
  getItem: vi.fn(async () => null),
  readItem: vi.fn(async () => null),
  setItem: vi.fn(async () => {}),
  removeItem: vi.fn(async () => {}),
}))

describe('ImageLightbox without its zoom code', () => {
  it('shows the image without zoom', async () => {
    // The boundary reports what it caught; that report is expected here.
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <I18nProvider i18n={i18n}>
        <ImageLightbox
          images={[{ id: 'a', name: 'a.png', url: 'blob:a', type: 'image' }]}
          currentIndex={0}
          open
          onOpenChange={() => {}}
          onIndexChange={() => {}}
        />
      </I18nProvider>
    )
    expect(await screen.findByAltText('a.png')).toBeInTheDocument()
    error.mockRestore()
  })
})
