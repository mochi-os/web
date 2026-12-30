// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// The map's data loads on first use. A dropped connection or an app update
// must not leave the map blank until the page is reloaded.

import { cleanup, render, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

const load = vi.hoisted(() => ({ asked: 0 }))
vi.mock('../data/timezones.json', () => ({
  get default() {
    load.asked++
    if (load.asked === 1)
      throw new Error('Failed to fetch dynamically imported module: /x.js')
    return {
      attribution: '',
      release: '',
      width: 10,
      height: 10,
      oceans: {},
      zones: {},
      land: { 'Europe/London': 'M0 0' },
    }
  },
}))

import { TimezoneMap } from './timezone-map'

it('asks for the map again on the next open after a failed load', async () => {
  const show = () =>
    render(<TimezoneMap value='Europe/London' onSelect={() => {}} />).container
  const zones = (container: HTMLElement) =>
    container.querySelectorAll('[data-zone]').length

  const first = show()
  await waitFor(() => expect(load.asked).toBe(1))
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(zones(first)).toBe(0)
  cleanup()

  const second = show()
  await waitFor(() => expect(zones(second)).toBe(1))
})
