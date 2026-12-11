// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { I18nProvider } from '@lingui/react'
import { i18n } from '@lingui/core'
import { ColourPicker, PRESET_COLOURS } from './colour-picker'

function show(value: string) {
  return render(
    <I18nProvider i18n={i18n}>
      <ColourPicker
        collapsible
        value={value}
        onChange={vi.fn()}
        onClear={vi.fn()}
      />
    </I18nProvider>
  )
}

describe('ColourPicker canvases', () => {
  function canvases(onChange = vi.fn()) {
    const { container } = render(
      <I18nProvider i18n={i18n}>
        <ColourPicker value='#f87171' onChange={onChange} />
      </I18nProvider>
    )
    const [box, hue] = Array.from(container.querySelectorAll('canvas'))
    for (const canvas of [box, hue]) {
      canvas.getBoundingClientRect = () =>
        ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect
    }
    return { box, hue, onChange }
  }

  // A finger dragging on a canvas must neither scroll the page nor pull the
  // drawer the picker is shown in: React's touchmove is passive, so only CSS
  // and vaul's opt-out can keep them still.
  it('keeps a touch drag on the canvases from scrolling or pulling the drawer', () => {
    const { box, hue } = canvases()
    for (const canvas of [box, hue]) {
      expect(canvas.className).toContain('touch-none')
      expect(canvas.hasAttribute('data-vaul-no-drag')).toBe(true)
      expect(canvas.getAttribute('aria-hidden')).toBe('true')
    }
  })

  it('follows a pointer from press to release, and no further', () => {
    const { box, hue, onChange } = canvases()
    fireEvent.pointerDown(box, { pointerId: 3, clientX: 100, clientY: 0 })
    expect(onChange).toHaveBeenLastCalledWith('#ff0000')
    onChange.mockClear()
    fireEvent.pointerMove(box, { pointerId: 3, clientX: 0, clientY: 100 })
    expect(onChange).toHaveBeenLastCalledWith('#000000')
    fireEvent.pointerUp(box, { pointerId: 3 })
    onChange.mockClear()
    fireEvent.pointerMove(box, { pointerId: 3, clientX: 50, clientY: 50 })
    expect(onChange).not.toHaveBeenCalled()

    fireEvent.pointerDown(hue, { pointerId: 4, clientX: 0, clientY: 0 })
    expect(onChange).toHaveBeenCalledTimes(1)
    fireEvent.pointerCancel(hue, { pointerId: 4 })
    fireEvent.pointerMove(hue, { pointerId: 4, clientX: 50, clientY: 0 })
    expect(onChange).toHaveBeenCalledTimes(1)
  })
})

describe('ColourPicker names', () => {
  it('names every swatch, says which is chosen, and labels the hex field', () => {
    const { container } = render(
      <I18nProvider i18n={i18n}>
        <ColourPicker value={PRESET_COLOURS[2]} onChange={vi.fn()} />
      </I18nProvider>
    )
    const swatches = Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        'button[style*="background-color"]'
      )
    )
    expect(swatches).toHaveLength(PRESET_COLOURS.length)
    const names = swatches.map((s) => s.getAttribute('aria-label'))
    expect(names.every((n) => n && !n.startsWith('#'))).toBe(true)
    expect(new Set(names).size).toBe(PRESET_COLOURS.length)
    expect(screen.getByRole('button', { name: 'Red' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.getByRole('button', { name: 'Blue' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    expect(screen.getByRole('textbox', { name: 'Hex code' })).toBeTruthy()
  })
})

describe('ColourPicker collapsible', () => {
  it('puts the custom toggle on the row of preset swatches', () => {
    const { container } = show(PRESET_COLOURS[2])
    const swatch = container.querySelector(`button[style*="background-color"]`)!
    const custom = screen.getByRole('button', { name: /custom/i })
    expect(custom.parentElement).toBe(swatch.parentElement!.parentElement)
  })

  it('wraps the swatches among themselves, so the toggle never drops to a line of its own', () => {
    const { container } = show(PRESET_COLOURS[2])
    const swatch = container.querySelector(`button[style*="background-color"]`)!
    const custom = screen.getByRole('button', { name: /custom/i })
    const row = custom.parentElement!
    const swatches = swatch.parentElement!
    expect(row.className).not.toContain('flex-wrap')
    expect(swatches.className).toContain('flex-wrap')
    // The swatches give way to the toggle, never the toggle to them.
    expect(swatches.className).toContain('min-w-0')
    expect(custom.className).toContain('shrink-0')
  })

  it('keeps clear on a row of its own below the swatches', () => {
    const { container } = show(PRESET_COLOURS[2])
    const swatch = container.querySelector(`button[style*="background-color"]`)!
    const clear = screen.getByRole('button', { name: /clear/i })
    expect(clear.parentElement).not.toBe(swatch.parentElement)
  })

  it('opens the picker below the swatch row', () => {
    const { container } = show(PRESET_COLOURS[2])
    const canvas = container.querySelector('canvas')!
    const picker = canvas.parentElement!
    expect(picker.className).toContain('hidden')

    const custom = screen.getByRole('button', { name: /custom/i })
    expect(custom.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(custom)
    expect(picker.className).not.toContain('hidden')
    expect(custom.getAttribute('aria-expanded')).toBe('true')

    // The picker follows the swatch row, not sits inside it.
    const row = custom.parentElement!
    expect(row.contains(picker)).toBe(false)
    expect(
      row.compareDocumentPosition(picker) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })
})
