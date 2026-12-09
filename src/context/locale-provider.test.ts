// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, afterEach, vi } from 'vitest'
import { detectDateFormat, resolveLocale } from './locale-provider'
import { detectTimezone } from '../lib/locale-format'

const preferences = {
  date_format: 'auto',
  time_format: 'auto',
  timestamp_display: 'auto',
  week_start: 'auto',
  number_format: 'auto',
  units: 'auto',
  timezone: 'auto',
}

const zone = process.env.TZ
afterEach(() => {
  if (zone === undefined) delete process.env.TZ
  else process.env.TZ = zone
})

// Node, which runs these tests, names zones as Chrome does: the device in
// India is in Asia/Calcutta.
describe("the user's zone by its current name", () => {
  it('reads the device zone by its current name', () => {
    process.env.TZ = 'Asia/Kolkata'
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(
      'Asia/Calcutta'
    )
    expect(detectTimezone()).toBe('Asia/Kolkata')
    expect(resolveLocale(preferences).timezone).toBe('Asia/Kolkata')
  })

  it('reads a preference stored under an old name by its current one', () => {
    expect(
      resolveLocale({ ...preferences, timezone: 'Europe/Kiev' }).timezone
    ).toBe('Europe/Kyiv')
    expect(
      resolveLocale({ ...preferences, timezone: 'Europe/London' }).timezone
    ).toBe('Europe/London')
  })
})

describe("the date order of the browser's locale", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const detected = (language: string) => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue(language)
    return detectDateFormat()
  }

  it('reads the order of a locale that writes its own digits or calendar', () => {
    // Each formats 15 January 2024 in digits or a calendar of its own, and
    // matched no test of the text, so took the American month-first order.
    for (const language of ['ar-EG', 'ar-SA', 'bn', 'mr', 'my']) {
      expect([language, detected(language)]).toEqual([language, 'DD/MM/YYYY'])
    }
    for (const language of ['fa', 'ps', 'ne', 'ckb', 'sd']) {
      expect([language, detected(language)]).toEqual([language, 'YYYY-MM-DD'])
    }
  })

  it('keeps the orders the Latin-digit locales give', () => {
    expect(detected('en-US')).toBe('MM/DD/YYYY')
    expect(detected('en-GB')).toBe('DD/MM/YYYY')
    expect(detected('de-DE')).toBe('DD.MM.YYYY')
    expect(detected('sv-SE')).toBe('YYYY-MM-DD')
  })
})

// A top-window page: the locale and the language providers each read a part
// of the signed-in user's preferences from /_/shell. Each test loads the
// modules afresh, so the page's one request is its own.
describe('the providers on a top-window page', () => {
  type Answer = Record<string, unknown>

  const catalog = (word: string) => async () => ({ messages: { word } })
  const catalogs = { en: catalog('en'), ar: catalog('ar'), ku: catalog('ku') }

  async function page(answer: Answer | null, anonymous = false) {
    vi.resetModules()
    document.head.innerHTML = anonymous
      ? '<meta name="mochi:anonymous" content="true">'
      : ''
    document.documentElement.dir = ''
    const fetched = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        new Response(JSON.stringify(answer ?? {}), {
          status: answer ? 200 : 401,
        })
    )
    vi.stubGlobal('fetch', fetched)
    const { createElement } = await import('react')
    const { render } = await import('@testing-library/react')
    const { LocaleProvider } = await import('./locale-provider')
    const { I18nProvider } = await import('./i18n-provider')
    const view = render(
      createElement(LocaleProvider, {
        children: createElement(I18nProvider, { catalogs, children: 'page' }),
      })
    )
    mounted.push(view.unmount)
    // Both providers' effects, the request and the catalogue settle.
    for (let turn = 0; turn < 5; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    return fetched
  }

  // Rendered through a fresh copy of the testing library, whose own clean-up
  // the suite does not run.
  const mounted: Array<() => void> = []

  afterEach(() => {
    for (const unmount of mounted.splice(0)) unmount()
    vi.unstubAllGlobals()
    document.head.innerHTML = ''
    document.documentElement.dir = ''
  })

  it('asks /_/shell once for both, with the device zone', async () => {
    const fetched = await page({ language: 'en', locale: preferences })
    expect(fetched).toHaveBeenCalledTimes(1)
    const [url, init] = fetched.mock.calls[0]
    expect(url).toBe('/_/shell')
    expect(JSON.parse(String(init?.body))).toEqual({
      timezone: detectTimezone(),
    })
  })

  it('asks nothing on a page core marked anonymous', async () => {
    const fetched = await page({ language: 'en' }, true)
    expect(fetched).not.toHaveBeenCalled()
  })

  it("takes the direction core gives with the language over the page's list", async () => {
    await page({ language: 'ku', direction: 'rtl' })
    expect(document.documentElement.dir).toBe('rtl')
    await page({ language: 'ar', direction: 'ltr' })
    expect(document.documentElement.dir).toBe('ltr')
  })

  it("judges by the page's list when an older core gives no direction", async () => {
    await page({ language: 'ar' })
    expect(document.documentElement.dir).toBe('rtl')
    await page({ language: 'ku' })
    expect(document.documentElement.dir).toBe('ltr')
  })
})

// Two activations begun one after the other, the first one's catalogue
// arriving last: the page must end in the later language.
describe('a superseded catalogue activation', () => {
  it('leaves the language of the activation begun last', async () => {
    vi.resetModules()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 401 }))
    )
    const { createElement } = await import('react')
    const { act, render } = await import('@testing-library/react')
    const { i18n } = await import('@lingui/core')
    const { I18nProvider } = await import('./i18n-provider')
    const shell = await import('../lib/shell-bridge')

    let release = () => {}
    const slow = new Promise<void>((resolve) => (release = resolve))
    const catalogs = {
      en: async () => ({ messages: { word: 'en' } }),
      fr: async () => {
        await slow
        return { messages: { word: 'fr' } }
      },
      de: async () => ({ messages: { word: 'de' } }),
    }
    const language = vi.spyOn(navigator, 'language', 'get')
    language.mockReturnValue('fr')
    const message = vi.spyOn(shell, 'onShellMessage')
    const view = render(
      createElement(I18nProvider, { catalogs, children: 'page' })
    )
    const listener = message.mock.calls[0]?.[0]
    expect(listener).toBeTypeOf('function')
    // The user's language arrives while the browser's catalogue loads.
    await act(async () =>
      listener!({ type: 'language-change', language: 'de' })
    )
    await act(async () => {
      for (let turn = 0; turn < 10; turn++) await Promise.resolve()
    })
    expect(i18n.locale).toBe('de')
    await act(async () => {
      release()
      for (let turn = 0; turn < 10; turn++) await Promise.resolve()
    })
    expect(i18n.locale).toBe('de')
    view.unmount()
    language.mockRestore()
    vi.unstubAllGlobals()
  })
})
