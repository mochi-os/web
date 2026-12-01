// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// The zoom code loads when an image opens. The image shows without waiting for
// it, and a failed load is not kept: the next open asks again, so one dropped
// connection does not leave every image without zoom until a reload.

import { describe, it, expect, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { I18nProvider } from '@lingui/react'
import { i18n } from '@lingui/core'
import { ImageLightbox } from './image-lightbox'

const zoom = vi.hoisted(() => ({ attempts: 0 }))

vi.mock('react-zoom-pan-pinch', async (importOriginal) => {
  zoom.attempts += 1
  if (zoom.attempts === 1)
    throw new Error('Failed to fetch dynamically imported module')
  return importOriginal()
})

vi.mock('../../lib/shell-storage', () => ({
  getItem: vi.fn(async () => null),
  readItem: vi.fn(async () => null),
  setItem: vi.fn(async () => {}),
  removeItem: vi.fn(async () => {}),
}))

function lightbox(open: boolean) {
  return (
    <I18nProvider i18n={i18n}>
      <ImageLightbox
        images={[{ id: 'a', name: 'a.png', url: 'blob:a', type: 'image' }]}
        currentIndex={0}
        open={open}
        onOpenChange={() => {}}
        onIndexChange={() => {}}
      />
    </I18nProvider>
  )
}

const wrapper = () => document.querySelector('.react-transform-wrapper')

describe('ImageLightbox zoom loading', () => {
  it('shows the image at once and asks for zoom again after a failed load', async () => {
    const { rerender } = render(lightbox(true))
    // In the first render, before the zoom code has had a chance to arrive
    expect(screen.getByAltText('a.png')).toBeInTheDocument()

    await waitFor(() => expect(zoom.attempts).toBe(1))
    await act(async () => {})
    expect(wrapper()).toBeNull()
    expect(screen.getByAltText('a.png')).toBeInTheDocument()

    rerender(lightbox(false))
    rerender(lightbox(true))
    await waitFor(() => expect(wrapper()).not.toBeNull())
    expect(zoom.attempts).toBe(2)
    expect(screen.getByAltText('a.png')).toBeInTheDocument()
  })
})
