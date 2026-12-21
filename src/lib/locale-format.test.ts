// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { i18n } from '@lingui/core'
import names from '../data/timezone-names.json'
import configuration from '../configuration/lingui.js'
import {
  currentZone,
  dayPeriods,
  formatClock,
  formatClockRange,
  formatDate,
  formatDay,
  formatHour,
  formatTime,
  formatRange,
  formatDateTime,
  formatList,
  formatRelativeTime,
  formatUserTimestamp,
  formatWeekdayDay,
  formatWeekdayNarrow,
  formatWeekdayShort,
  formatLongDate,
  formatMonthName,
  formatMonthShort,
  parseClock,
  parseDate,
  timestampAt,
  zonedDay,
} from './locale-format'

// A date whose month abbreviation differs visibly between languages.
const MARCH = new Date(2026, 2, 14, 15, 30, 0)

function load(locale: string, messages: Record<string, string> = {}) {
  i18n.load(locale, messages)
  i18n.activate(locale)
}

const original = i18n.locale
afterEach(() => {
  if (original) i18n.activate(original)
})

describe('month names follow the active language', () => {
  beforeEach(() => load('en'))

  it('uses English abbreviations under en', () => {
    expect(formatDate(MARCH, 'D MMM YYYY')).toBe('14 Mar 2026')
  })

  it("uses the language's own abbreviation, not English", () => {
    load('de')
    const german = formatDate(MARCH, 'D MMM YYYY')
    load('fr')
    const french = formatDate(MARCH, 'D MMM YYYY')
    load('ja')
    const japanese = formatDate(MARCH, 'D MMM YYYY')

    // The bug was a literal 'en' passed to toLocaleString, so every language
    // rendered the English abbreviation. Japanese is the clearest witness: it
    // has no Latin month abbreviation at all.
    expect(japanese).not.toContain('Mar')
    expect(japanese).toContain('3')
    expect(french).toContain('14')
    expect(french).toContain('2026')
    expect(german).toContain('2026')
  })

  it('leaves the numeric formats alone', () => {
    load('ja')
    expect(formatDate(MARCH, 'YYYY-MM-DD')).toBe('2026-03-14')
    expect(formatDate(MARCH, 'DD/MM/YYYY')).toBe('14/03/2026')
  })
})

describe('a month named on its own is in the nominative', () => {
  it('names a Greek month as a heading does, not as inside a date', () => {
    load('el')
    // The plain long month in Greek is the genitive, "Μαρτίου".
    expect(formatMonthName(MARCH)).toBe('Μάρτιος')
  })

  it('keeps the plain name where it is already the nominative', () => {
    load('ru')
    expect(formatMonthName(MARCH)).toBe('март')
    load('en')
    expect(formatMonthName(MARCH)).toBe('March')
  })

  it('keeps a capital where the plain name stands alone with one', () => {
    load('vi')
    expect(formatMonthName(MARCH)).toBe('Tháng 3')
  })
})

describe('a month abbreviated on its own', () => {
  it("uses the language's own abbreviation", () => {
    load('en')
    expect(formatMonthShort(MARCH)).toBe('Mar')
    load('fr')
    expect(formatMonthShort(MARCH)).toBe('mars')
    load('ja')
    expect(formatMonthShort(MARCH)).toBe('3月')
  })

  it('takes the full name where the abbreviation is a bare number', () => {
    load('bg')
    expect(formatMonthShort(MARCH)).toBe(formatMonthName(MARCH))
    expect(formatMonthShort(MARCH)).toMatch(/\p{L}/u)
  })
})

describe('a month named inside a sentence', () => {
  it('is in lower case where the language writes it so', () => {
    load('vi')
    expect(formatMonthName(MARCH, undefined, { inline: true })).toBe('tháng 3')
    load('kk')
    expect(formatMonthName(MARCH, undefined, { inline: true })).toBe('наурыз')
  })

  it('is the nominative in Greek', () => {
    load('el')
    expect(formatMonthName(MARCH, undefined, { inline: true })).toBe('Μάρτιος')
  })

  it('keeps the plain name where the month is a bare number', () => {
    load('ja')
    expect(formatMonthName(MARCH, undefined, { inline: true })).toBe('3月')
    load('de')
    expect(formatMonthName(MARCH, undefined, { inline: true })).toBe('März')
  })
})

describe("a column header puts the weekday and the day in the language's order", () => {
  // Noon UTC on a Tuesday, read in UTC so the weekday cannot slip.
  const TUESDAY = new Date(Date.UTC(2026, 8, 22, 12))

  it('reads weekday first in British English', () => {
    load('en-GB')
    expect(formatWeekdayDay(TUESDAY, 'UTC')).toBe('Tue 22')
  })

  it('reads day first in American English', () => {
    load('en-US')
    expect(formatWeekdayDay(TUESDAY, 'UTC')).toBe('22 Tue')
  })

  it("uses the language's own weekday name", () => {
    load('fr')
    expect(formatWeekdayDay(TUESDAY, 'UTC')).toBe('mar. 22')
    load('ja')
    const japanese = formatWeekdayDay(TUESDAY, 'UTC')
    expect(japanese).toContain('22')
    expect(japanese).toContain('火')
  })
})

describe("a calendar's column heading takes the weekday's narrow form", () => {
  // Sunday to Saturday, at noon UTC and read in UTC.
  const week = Array.from(
    { length: 7 },
    (_, index) => new Date(Date.UTC(2026, 8, 20 + index, 12))
  )
  const headings = () => week.map((day) => formatWeekdayNarrow(day, 'UTC'))

  it('tells every day apart where a cut short name would not', () => {
    // Arabic's short names all begin "ال", Cantonese's "星期", Gaelic's "Di".
    for (const language of ['ar', 'yue', 'gd', 'vi']) {
      load(language)
      expect(new Set(headings()).size).toBe(7)
    }
  })

  it("keeps the language's own narrow form whole", () => {
    load('vi')
    expect(headings()).toEqual(['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'])
    load('he')
    expect(headings()[1]).toBe('ב׳')
  })

  it("keeps English's own initials, repeated letters and all", () => {
    load('en')
    expect(headings()).toEqual(['S', 'M', 'T', 'W', 'T', 'F', 'S'])
  })

  // Intl resolves 'und' to the runtime's own language, not to root: compared
  // with it, an Arabic interface on an Arabic browser lost its narrow names,
  // and an Urdu one on a German browser showed English initials.
  it('judges the narrow form against root, whatever the browser speaks', async () => {
    const Original = Intl.DateTimeFormat
    for (const [browser, language] of [
      ['ar', 'ar'],
      ['de', 'ur'],
    ] as const) {
      const spy = vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function (
        locales?: string | string[],
        options?: Intl.DateTimeFormatOptions
      ) {
        return new Original(
          locales === undefined || locales === 'und' ? browser : locales,
          options
        )
      } as unknown as typeof Intl.DateTimeFormat)
      try {
        // A fresh module: the answer is kept per language.
        vi.resetModules()
        const { i18n: fresh } = await import('@lingui/core')
        const format = await import('./locale-format')
        fresh.load(language, {})
        fresh.activate(language)
        const shown = week.map((day) => format.formatWeekdayNarrow(day, 'UTC'))
        const narrow = new Original(language, {
          weekday: 'narrow',
          timeZone: 'UTC',
        })
        if (language === 'ar') {
          expect(shown).toEqual(week.map((day) => narrow.format(day)))
        } else {
          expect(shown).toEqual(
            week.map((day) => format.formatWeekdayShort(day, 'UTC'))
          )
          expect(shown).not.toEqual(['S', 'M', 'T', 'W', 'T', 'F', 'S'])
        }
      } finally {
        spy.mockRestore()
      }
    }
  })

  it('takes the abbreviated name whole where the language has no narrow form of its own', () => {
    for (const language of ['sw', 'ur', 'yi', 'ps', 'bho']) {
      load(language)
      expect(headings()).toEqual(
        week.map((day) => formatWeekdayShort(day, 'UTC'))
      )
      // Not the English initials Intl answers in their place.
      expect(headings()).not.toEqual(['S', 'M', 'T', 'W', 'T', 'F', 'S'])
    }
  })
})

describe("the browser's region reaches the formatters under a base language", () => {
  const TUESDAY = new Date(Date.UTC(2026, 8, 22, 12))
  const browser = navigator.language
  function speaks(language: string) {
    Object.defineProperty(navigator, 'language', {
      value: language,
      configurable: true,
    })
  }
  afterEach(() => speaks(browser))

  it('reads British under en with a British browser', () => {
    load('en')
    speaks('en-GB')
    expect(formatWeekdayDay(TUESDAY, 'UTC')).toBe('Tue 22')
    expect(formatLongDate(TUESDAY, 'UTC')).toContain('22 September 2026')
    expect(formatDate(TUESDAY, 'D MMM YYYY', 'UTC')).toBe('22 Sept 2026')
    expect(formatTime(TUESDAY, '12h', 'UTC')).toBe('12:00:00\u202fpm')
  })

  it('reads American under en with an American browser', () => {
    load('en')
    speaks('en-US')
    expect(formatWeekdayDay(TUESDAY, 'UTC')).toBe('22 Tue')
    expect(formatTime(TUESDAY, '12h', 'UTC')).toBe('12:00:00\u202fPM')
  })

  it('keeps the interface language when the browser speaks another', () => {
    load('fr')
    speaks('en-GB')
    expect(formatWeekdayDay(TUESDAY, 'UTC')).toBe('mar. 22')
  })

  it('keeps a region-qualified catalogue over the browser', () => {
    load('en-us')
    speaks('en-GB')
    expect(formatWeekdayDay(TUESDAY, 'UTC')).toBe('22 Tue')
  })
})

describe('meridiem follows the active language', () => {
  it('is AM/PM under en', () => {
    load('en')
    expect(formatTime(MARCH, '12h')).toBe('3:30:00\u202fPM')
  })

  it('is not the English marker under a language that uses its own', () => {
    load('ja')
    const japanese = formatTime(MARCH, '12h')
    // ja uses 午前/午後 rather than AM/PM.
    expect(japanese).not.toContain('PM')
    expect(japanese).toContain('午後')
  })

  it('does not touch 24h time, which has no marker', () => {
    load('ja')
    expect(formatTime(MARCH, '24h')).toBe('15:30:00')
  })
})

// The clock as each language writes its short time: where the period goes,
// the language's word for the part of the day, and what separates hours from
// minutes. The server writes a reminder's time the same way.
describe('the clock is written as the language writes it', () => {
  const at = (hours: number, minutes: number) =>
    new Date(Date.UTC(2026, 2, 14, hours, minutes, 0))

  it('puts the period where the language puts it', () => {
    load('ja')
    expect(formatClock(at(15, 30), '12h', 'UTC')).toBe('午後3:30')
    expect(formatTime(at(15, 30), '12h', 'UTC')).toBe('午後3:30:00')
    load('ko')
    expect(formatClock(at(15, 30), '12h', 'UTC')).toBe('PM 3:30')
    load('en-us')
    expect(formatClock(at(15, 30), '12h', 'UTC')).toBe('3:30\u202fPM')
  })

  it("uses the language's words for the parts of the day", () => {
    load('zh-hant')
    expect(formatClock(at(0, 30), '12h', 'UTC')).toBe('凌晨12:30')
    load('bg')
    expect(formatClock(at(15, 30), '12h', 'UTC')).toBe('3:30 ч. pm')
    load('ar')
    expect(formatClock(at(15, 30), '12h', 'UTC')).toBe('3:30 م')
  })

  it('separates hours from minutes as the language does', () => {
    load('da')
    expect(formatClock(at(15, 30), '24h', 'UTC')).toBe('15.30')
    load('fr-ca')
    expect(formatClock(at(15, 30), '24h', 'UTC')).toBe('15 h 30')
  })

  it('keeps the digits 0-9 and the minutes two of them', () => {
    load('fa')
    expect(formatClock(at(15, 30), '24h', 'UTC')).toBe('15:30')
    load('yo')
    expect(formatClock(at(15, 4), '24h', 'UTC')).toBe('15:04')
  })

  it("writes a whole hour on the 12-hour clock as the language's hour", () => {
    load('en-us')
    expect(formatHour(at(15, 0), '12h', 'UTC')).toBe('3\u202fPM')
    load('ja')
    expect(formatHour(at(15, 0), '12h', 'UTC')).toBe('午後3時')
    expect(formatHour(at(15, 30), '12h', 'UTC')).toBe('午後3:30')
  })
})

describe('relative-time units are translatable', () => {
  const now = () => Date.now() / 1000

  it('resolves each unit through the catalogue, not a bare literal', () => {
    load('en')
    // Spying on i18n._ rather than asserting on output: hand-loaded ICU source
    // falls back to the msgid, so the assertion would pass unwrapped either
    // way.
    const seen: string[] = []
    const real = i18n._.bind(i18n)
    i18n._ = ((id: unknown, ...rest: unknown[]) => {
      // The macro compiles to a message descriptor, not positional arguments.
      seen.push(
        typeof id === 'string' ? id : String((id as { id?: string })?.id)
      )
      // @ts-expect-error - forwarding to the real implementation
      return real(id, ...rest)
    }) as typeof i18n._

    try {
      formatRelativeTime(now() - 300, 'YYYY-MM-DD')
      formatRelativeTime(now() - 7200, 'YYYY-MM-DD')
      formatRelativeTime(now() - 172800, 'YYYY-MM-DD')
      formatRelativeTime(now() - 1209600, 'YYYY-MM-DD')
    } finally {
      i18n._ = real
    }

    // Four lookups, one per unit, all distinct. The id form is not asserted:
    // this config hashes ids while the app builds use the ICU source, so
    // pinning either would make the test a build-config detector.
    expect(seen).toHaveLength(4)
    expect(new Set(seen).size).toBe(4)
  })

  it('still renders the compact English form by default', () => {
    load('en')
    expect(formatRelativeTime(now() - 300, 'YYYY-MM-DD')).toBe('5m')
    expect(formatRelativeTime(now() - 7200, 'YYYY-MM-DD')).toBe('2h')
    expect(formatRelativeTime(now() - 172800, 'YYYY-MM-DD')).toBe('2d')
    expect(formatRelativeTime(now() - 1209600, 'YYYY-MM-DD')).toBe('2w')
  })

  it('keeps Just now and the absolute fallback', () => {
    load('en')
    expect(formatRelativeTime(now() - 10, 'YYYY-MM-DD')).toBe('Just now')
    // Older than a month falls through to an absolute date.
    expect(formatRelativeTime(now() - 5184000, 'YYYY-MM-DD')).toMatch(
      /^\d{4}-\d{2}-\d{2}$/
    )
  })
})

describe('the timezone preference reaches the rendered value', () => {
  beforeEach(() => load('en'))

  // A fixed instant, so the assertions below do not depend on the machine's
  // own zone: 2026-03-14T15:30:00Z.
  const INSTANT = new Date(Date.UTC(2026, 2, 14, 15, 30, 0))

  it('renders the same instant differently either side of the world', () => {
    expect(formatTime(INSTANT, '24h', 'UTC')).toBe('15:30:00')
    expect(formatTime(INSTANT, '24h', 'Asia/Tokyo')).toBe('00:30:00')
    expect(formatTime(INSTANT, '24h', 'America/Los_Angeles')).toBe('08:30:00')
  })

  it('rolls the date over when the zone crosses midnight', () => {
    expect(formatDate(INSTANT, 'YYYY-MM-DD', 'UTC')).toBe('2026-03-14')
    // Tokyo is already the next day at 15:30Z.
    expect(formatDate(INSTANT, 'YYYY-MM-DD', 'Asia/Tokyo')).toBe('2026-03-15')
  })

  it('applies the zone to the 12-hour clock and its meridiem', () => {
    expect(formatTime(INSTANT, '12h', 'UTC')).toBe('3:30:00\u202fPM')
    expect(formatTime(INSTANT, '12h', 'Asia/Tokyo')).toBe('12:30:00\u202fAM')
  })

  it('applies the zone to the month name form', () => {
    expect(formatDate(INSTANT, 'D MMM YYYY', 'Asia/Tokyo')).toBe('15 Mar 2026')
  })

  it('combines both halves in formatDateTime', () => {
    expect(formatDateTime(INSTANT, 'YYYY-MM-DD', '24h', 'Asia/Tokyo')).toBe(
      '2026-03-15 00:30:00'
    )
  })

  it('falls back to local time when the zone is absent or unusable', () => {
    // No preference: identical to the plain Date getters, which is what every
    // existing caller relied on before the parameter existed.
    const local = new Date(2026, 2, 14, 15, 30, 0)
    expect(formatTime(local, '24h')).toBe('15:30:00')
    expect(formatDate(local, 'YYYY-MM-DD')).toBe('2026-03-14')
    // A zone Intl rejects must degrade rather than throw inside a render.
    expect(formatTime(local, '24h', 'Not/AZone')).toBe('15:30:00')
    expect(formatDate(local, 'YYYY-MM-DD', 'Not/AZone')).toBe('2026-03-14')
    // The month-name and meridiem forms build their own Intl formatters,
    // which used to throw where the numeric forms already degraded.
    expect(formatDate(local, 'D MMM YYYY', 'Not/AZone')).toBe('14 Mar 2026')
    expect(formatTime(local, '12h', 'Not/AZone')).toBe('3:30:00\u202fPM')
  })
})

// The preference object carries the zone, but two of the three display modes
// dropped it on the floor: an absolute timestamp, and the date a relative
// timestamp falls back to after a month, both rendered in the machine's zone.
describe('the timezone preference reaches every timestamp display', () => {
  beforeEach(() => load('en'))

  // 2026-03-14T15:30:00Z as a Unix timestamp.
  const INSTANT = Date.UTC(2026, 2, 14, 15, 30, 0) / 1000
  const preferences = (
    timestampDisplay: 'absolute' | 'relative' | 'auto',
    timezone: string
  ) => ({
    dateFormat: 'YYYY-MM-DD' as const,
    timeFormat: '24h' as const,
    timestampDisplay,
    timezone,
  })

  it('renders an absolute timestamp in the preferred zone', () => {
    expect(formatUserTimestamp(INSTANT, preferences('absolute', 'UTC'))).toBe(
      '2026-03-14 15:30:00'
    )
    expect(
      formatUserTimestamp(INSTANT, preferences('absolute', 'Asia/Tokyo'))
    ).toBe('2026-03-15 00:30:00')
  })

  it('renders the date a relative timestamp falls back to in the preferred zone', () => {
    // Older than the thirty-day relative window in every zone, so the branch
    // under test is the absolute-date fallback.
    expect(formatRelativeTime(INSTANT, 'YYYY-MM-DD', 'UTC')).toBe('2026-03-14')
    expect(formatRelativeTime(INSTANT, 'YYYY-MM-DD', 'Asia/Tokyo')).toBe(
      '2026-03-15'
    )
    expect(
      formatUserTimestamp(INSTANT, preferences('relative', 'Asia/Tokyo'))
    ).toBe('2026-03-15')
  })
})

describe('a time in the future is a date and time under every preference', () => {
  beforeEach(() => load('en'))

  const now = () => Math.floor(Date.now() / 1000)
  const preferences = (timestampDisplay: 'absolute' | 'relative' | 'auto') => ({
    dateFormat: 'YYYY-MM-DD' as const,
    timeFormat: '24h' as const,
    timestampDisplay,
    timezone: 'UTC',
  })

  it('writes a renewal a month ahead, or an hour ahead, as a date and time', () => {
    for (const ahead of [30 * 86400, 3600]) {
      const later = now() + ahead
      const written = formatDateTime(
        new Date(later * 1000),
        'YYYY-MM-DD',
        '24h',
        'UTC'
      )
      for (const display of ['relative', 'auto', 'absolute'] as const) {
        expect([display, formatUserTimestamp(later, preferences(display))]).toEqual(
          [display, written]
        )
      }
    }
  })

  it('reads a time a few seconds ahead, clock skew, as now', () => {
    expect(formatUserTimestamp(now() + 5, preferences('relative'))).toBe(
      'Just now'
    )
    expect(formatUserTimestamp(now() + 5, preferences('auto'))).toBe('Just now')
  })
})

describe('a calendar day is written in the date format, with no zone', () => {
  beforeEach(() => load('en'))

  it('writes the stored day in every format', () => {
    expect(formatDay('2026-11-07', 'YYYY-MM-DD')).toBe('2026-11-07')
    expect(formatDay('2026-11-07', 'DD/MM/YYYY')).toBe('07/11/2026')
    expect(formatDay('2026-11-07', 'DD.MM.YYYY')).toBe('07.11.2026')
    expect(formatDay('2026-11-07', 'MM/DD/YYYY')).toBe('11/07/2026')
    expect(formatDay('2026-11-07', 'D MMM YYYY')).toBe('7 Nov 2026')
    load('fr')
    expect(formatDay('2026-03-14', 'D MMM YYYY')).toBe(
      formatDate(new Date(2026, 2, 14), 'D MMM YYYY')
    )
  })

  it('returns text that is not a day as it is, rather than throwing', () => {
    expect(formatDay('next week', 'DD/MM/YYYY')).toBe('next week')
    expect(formatDay('2026-02-30', 'DD/MM/YYYY')).toBe('2026-02-30')
    expect(formatDay('', 'D MMM YYYY')).toBe('')
  })
})

describe("parseDate reads the user's own format", () => {
  beforeEach(() => load('en'))

  it("reads the numbers in the format's order, with any separator", () => {
    expect(parseDate('22/09/2026', 'DD/MM/YYYY')).toBe('2026-09-22')
    expect(parseDate('22.9.2026', 'DD.MM.YYYY')).toBe('2026-09-22')
    expect(parseDate('9/22/2026', 'MM/DD/YYYY')).toBe('2026-09-22')
    expect(parseDate('2026/09/22', 'YYYY-MM-DD')).toBe('2026-09-22')
    expect(parseDate('2/9/2026', 'DD/MM/YYYY')).toBe('2026-09-02')
    expect(parseDate(' 22-09-2026 ', 'DD/MM/YYYY')).toBe('2026-09-22')
  })

  it('accepts the ISO form under every format', () => {
    for (const format of [
      'DD/MM/YYYY',
      'DD.MM.YYYY',
      'MM/DD/YYYY',
      'D MMM YYYY',
    ] as const) {
      expect(parseDate('2026-09-22', format)).toBe('2026-09-22')
    }
  })

  it('reads the short month name in the interface language, or a number in its place', () => {
    expect(parseDate('22 Sep 2026', 'D MMM YYYY')).toBe('2026-09-22')
    expect(parseDate('22 sep. 2026', 'D MMM YYYY')).toBe('2026-09-22')
    expect(parseDate('22 9 2026', 'D MMM YYYY')).toBe('2026-09-22')
    load('fr')
    expect(parseDate('14 mars 2026', 'D MMM YYYY')).toBe('2026-03-14')
    expect(parseDate('14 Mar 2026', 'D MMM YYYY')).toBeNull()
  })

  it('reads back the short-month form formatDate writes, in every shipped language', () => {
    // Names holding marks (Hindi), inner full stops (Thai), a geresh (Hebrew)
    // or a space (Vietnamese) once split into more than three parts.
    const failed: string[] = []
    for (const locale of configuration().locales) {
      load(locale)
      for (let month = 0; month < 12; month++) {
        const day = new Date(2026, month, month + 9, 12)
        const written = formatDate(day, 'D MMM YYYY')
        if (parseDate(written, 'D MMM YYYY') !== zonedDay(day)) {
          failed.push(`${locale}: ${written}`)
        }
      }
    }
    expect(failed).toEqual([])
  })

  it('reads the short-month form by position, so the year and day stay whole', () => {
    load('en')
    expect(parseDate('22 Sep 202', 'D MMM YYYY')).toBeNull()
    expect(parseDate('22 Sep 20261', 'D MMM YYYY')).toBeNull()
    expect(parseDate('122 Sep 2026', 'D MMM YYYY')).toBeNull()
    expect(parseDate('22  2026', 'D MMM YYYY')).toBeNull()
    expect(parseDate('22-Sep-2026', 'D MMM YYYY')).toBe('2026-09-22')
    // No digit directly before the year: a month that ends in one is part of
    // a longer year.
    expect(parseDate('5 12024', 'D MMM YYYY')).toBeNull()
    expect(parseDate('5 Sep12024', 'D MMM YYYY')).toBeNull()
    expect(parseDate('5 9 2024', 'D MMM YYYY')).toBe('2024-09-05')
  })

  // Safari before 16.4 cannot compile a lookbehind, and the build rewrites the
  // literal to a RegExp call, so there every short-month date typed threw.
  it('reads the short-month form with no lookbehind', () => {
    expect(parseDate.toString()).not.toMatch(/\(\?<[!=]/)
  })

  it('refuses a day that does not exist', () => {
    expect(parseDate('31/04/2026', 'DD/MM/YYYY')).toBeNull()
    expect(parseDate('29/02/2026', 'DD/MM/YYYY')).toBeNull()
    expect(parseDate('29/02/2024', 'DD/MM/YYYY')).toBe('2024-02-29')
    expect(parseDate('22/13/2026', 'DD/MM/YYYY')).toBeNull()
    expect(parseDate('0/09/2026', 'DD/MM/YYYY')).toBeNull()
  })

  it('needs a four-digit year, so a half-typed date never commits as another', () => {
    expect(parseDate('22/09/20', 'DD/MM/YYYY')).toBeNull()
    expect(parseDate('2026-09-2', 'YYYY-MM-DD')).toBeNull()
    expect(parseDate('2026-9-22', 'YYYY-MM-DD')).toBeNull()
    expect(parseDate('22/09/202', 'DD/MM/YYYY')).toBeNull()
    expect(parseDate('22/09', 'DD/MM/YYYY')).toBeNull()
    expect(parseDate('', 'DD/MM/YYYY')).toBeNull()
    expect(parseDate('yesterday', 'DD/MM/YYYY')).toBeNull()
  })
})

// These tests run on Node, whose zone data names zones as Chrome does:
// Asia/Calcutta, never Asia/Kolkata.
describe('a zone by its current name', () => {
  it('reads an old name as the current one', () => {
    expect(currentZone('Asia/Calcutta')).toBe('Asia/Kolkata')
    expect(currentZone('Europe/Kiev')).toBe('Europe/Kyiv')
    expect(currentZone('America/Buenos_Aires')).toBe(
      'America/Argentina/Buenos_Aires'
    )
    expect(currentZone('America/Coral_Harbour')).toBe('America/Atikokan')
    expect(currentZone('Pacific/Truk')).toBe('Pacific/Chuuk')
  })

  it('keeps a current name, and resolves any other alias of a drawn zone', () => {
    expect(currentZone('Asia/Kolkata')).toBe('Asia/Kolkata')
    expect(currentZone('Europe/London')).toBe('Europe/London')
    expect(currentZone('US/Eastern')).toBe('America/New_York')
  })

  it('reads a zone too small for the map as the one it is drawn within', () => {
    expect(currentZone('Europe/Busingen')).toBe('Europe/Zurich')
    expect(currentZone('Europe/Vatican')).toBe('Europe/Rome')
  })

  it('leaves a zone the map does not draw as it is', () => {
    for (const zone of [
      'UTC',
      'Etc/GMT',
      'Etc/GMT-8',
      'Antarctica/Troll',
      'Not/AZone',
    ]) {
      expect(currentZone(zone)).toBe(zone)
    }
  })

  it('finds every zone the browser lists on the map, but those below its southern edge', () => {
    const drawn = new Set(names.zones)
    const missing = Intl.supportedValuesOf('timeZone').filter(
      (zone) =>
        !drawn.has(currentZone(zone)) &&
        !zone.startsWith('Antarctica/') &&
        zone !== 'UTC'
    )
    expect(missing).toEqual([])
  })
})

describe('a time typed by hand', () => {
  beforeEach(() => load('en'))

  it('reads hours and minutes however they are separated, or run together', () => {
    expect(parseClock('9')).toBe(9 * 60)
    expect(parseClock('930')).toBe(9 * 60 + 30)
    expect(parseClock('0930')).toBe(9 * 60 + 30)
    expect(parseClock('9:30')).toBe(9 * 60 + 30)
    expect(parseClock('21.45')).toBe(21 * 60 + 45)
    expect(parseClock('14h30')).toBe(14 * 60 + 30)
    expect(parseClock('14h')).toBe(14 * 60)
    expect(parseClock(' 23:59 ')).toBe(23 * 60 + 59)
    expect(parseClock('0:00')).toBe(0)
  })

  it('puts a time with a period on the 12-hour clock', () => {
    expect(parseClock('9:30 pm')).toBe(21 * 60 + 30)
    expect(parseClock('9:30PM')).toBe(21 * 60 + 30)
    expect(parseClock('9 p.m.')).toBe(21 * 60)
    expect(parseClock('2p')).toBe(14 * 60)
    expect(parseClock('12 am')).toBe(0)
    expect(parseClock('12:15 pm')).toBe(12 * 60 + 15)
    expect(parseClock('11:59 AM')).toBe(11 * 60 + 59)
  })

  it("reads the language's own word for the part of the day", () => {
    load('ja')
    const { am, pm } = dayPeriods()
    expect(am).toBe('午前')
    expect(pm).toBe('午後')
    expect(parseClock('午後3:04')).toBe(15 * 60 + 4)
    expect(parseClock('午前 9:05')).toBe(9 * 60 + 5)
  })

  it('reads what the clock writes, on either clock', () => {
    for (const minutes of [
      0,
      9 * 60 + 5,
      12 * 60,
      13 * 60 + 30,
      23 * 60 + 55,
    ]) {
      const at = new Date(Date.UTC(2000, 0, 1, 0, minutes))
      expect(parseClock(formatClock(at, '24h', 'UTC'))).toBe(minutes)
      expect(parseClock(formatClock(at, '12h', 'UTC'))).toBe(minutes)
    }
  })

  it('is null for text that is not a time', () => {
    for (const text of [
      '',
      'soon',
      '24:00',
      '9:60',
      '13 pm',
      '0 am',
      '12345',
      '9:30 tomorrow',
    ]) {
      expect(parseClock(text)).toBeNull()
    }
  })
})

describe('a span of time is written as the language writes a range', () => {
  const at = (day: number, hours: number, minutes = 0) =>
    new Date(Date.UTC(2026, 2, day, hours, minutes))

  it('writes the clock times of a span within a day, a shared period once', () => {
    load('en-us')
    expect(formatClockRange(at(14, 9), at(14, 10, 30), '24h', 'UTC')).toBe(
      '09:00\u2009–\u200910:30'
    )
    expect(formatClockRange(at(14, 9), at(14, 10, 30), '12h', 'UTC')).toBe(
      '9:00\u2009–\u200910:30\u202fAM'
    )
    load('de')
    expect(formatClockRange(at(14, 9), at(14, 10, 30), '24h', 'UTC')).toBe(
      '09:00–10:30 Uhr'
    )
  })

  it('writes clock times alone for a span ending at midnight', () => {
    load('en-us')
    expect(formatClockRange(at(14, 22), at(15, 0), '24h', 'UTC')).toBe(
      '22:00\u2009–\u200900:00'
    )
  })

  it('reads each end in its own zone', () => {
    load('en-us')
    // 15:00 in London is 00:00 the next day in Tokyo.
    expect(
      formatClockRange(at(14, 15), at(14, 23), '24h', 'Europe/London', 'Asia/Tokyo')
    ).toBe('15:00\u2009–\u200908:00')
  })

  it('joins two ends as the language joins a range of dates and times', () => {
    load('en-us')
    expect(formatRange('Tue 22', 'Thu 24')).toMatch(/^Tue 22\s–\sThu 24$/)
    load('ja')
    expect(formatRange('22日', '24日')).toBe('22日～24日')
    load('fa')
    expect(formatRange('a', 'b')).toBe('a تا b')
  })

  it('keeps no bracket of the pattern for one end in the joint', () => {
    // Basque writes "2000/01/01 (00:00) – 2001/02/02 (01:01)".
    load('eu')
    expect(formatRange('a', 'b')).toMatch(/^a\s–\sb$/)
  })

  it('ends the first line at the joint when broken', () => {
    load('en-us')
    expect(formatRange('Tue 22', 'Thu 24', true)).toMatch(/^Tue 22\s–\nThu 24$/)
    load('ja')
    expect(formatRange('22日', '24日', true)).toBe('22日～\n24日')
  })
})

describe('a wall-clock time outside its day', () => {
  const utc = (day: number, hour: number, minute: number) =>
    Date.UTC(2026, 2, day, hour, minute) / 1000

  it('reads minutes before midnight as the evening before', () => {
    expect(timestampAt('2026-03-14', -30, 'UTC')).toBe(utc(13, 23, 30))
    expect(timestampAt('2026-03-14', -90, 'UTC')).toBe(utc(13, 22, 30))
  })

  it('reads minutes past midnight as the morning after', () => {
    expect(timestampAt('2026-03-14', 1470, 'UTC')).toBe(utc(15, 0, 30))
  })

  it("carries the minutes in the zone's own wall clock", () => {
    // 23:30 on the 13th in Tokyo is 14:30 UTC.
    expect(timestampAt('2026-03-14', -30, 'Asia/Tokyo')).toBe(utc(13, 14, 30))
    expect(timestampAt('2026-03-14', 750, 'Asia/Tokyo')).toBe(utc(14, 3, 30))
  })
})

describe('a wall-clock time across a change of clocks', () => {
  // The instant as ISO text, in UTC.
  const iso = (day: string, minutes: number, zone: string) =>
    new Date(timestampAt(day, minutes, zone) * 1000).toISOString()
  const YORK = 'America/New_York'

  it('reads a time the clocks skip with the offset before the gap', () => {
    // New York goes from 02:00 to 03:00 on 10 March 2024.
    expect(iso('2024-03-10', 150, YORK)).toBe('2024-03-10T07:30:00.000Z')
    expect(iso('2024-03-10', 120, YORK)).toBe('2024-03-10T07:00:00.000Z')
    // Havana goes from midnight to 01:00 that day.
    expect(iso('2024-03-10', 0, 'America/Havana')).toBe(
      '2024-03-10T05:00:00.000Z'
    )
    // London goes from 01:00 to 02:00 on 31 March 2024, east of UTC.
    expect(iso('2024-03-31', 90, 'Europe/London')).toBe(
      '2024-03-31T01:30:00.000Z'
    )
  })

  it('reads a time the clocks repeat as the first of the two west of UTC', () => {
    // New York's 01:00 to 02:00 comes round twice on 3 November 2024, and
    // São Paulo's 23:00 to midnight on 17 February 2018.
    expect(iso('2024-11-03', 90, YORK)).toBe('2024-11-03T05:30:00.000Z')
    expect(iso('2018-02-17', 1410, 'America/Sao_Paulo')).toBe(
      '2018-02-18T01:30:00.000Z'
    )
  })

  it('reads a time the clocks repeat as the first of the two east of UTC', () => {
    // London's 01:00 to 02:00 comes round twice on 27 October 2024, and
    // Berlin's 02:00 to 03:00; Sydney's 02:00 to 03:00 on 7 April 2024.
    expect(iso('2024-10-27', 90, 'Europe/London')).toBe(
      '2024-10-27T00:30:00.000Z'
    )
    expect(iso('2024-10-27', 150, 'Europe/Berlin')).toBe(
      '2024-10-27T00:30:00.000Z'
    )
    expect(iso('2024-04-07', 150, 'Australia/Sydney')).toBe(
      '2024-04-06T15:30:00.000Z'
    )
    // London's 01:00 that day, whose second occurrence is the change itself,
    // 01:00Z: the first is an hour before.
    expect(iso('2024-10-27', 60, 'Europe/London')).toBe(
      '2024-10-27T00:00:00.000Z'
    )
  })

  it('reads a time repeated across a change of more than half a day as the first of the two', () => {
    // Kwajalein went from +11 to -12 at midnight on 1 October 1969, back to
    // 01:00 on 30 September: 13:00 that day came round twice, first at
    // 02:00Z, then at 01:00Z on 1 October.
    expect(iso('1969-09-30', 780, 'Pacific/Kwajalein')).toBe(
      '1969-09-30T02:00:00.000Z'
    )
    // Just after the change, and just before it, read once.
    expect(iso('1969-09-30', 30, 'Pacific/Kwajalein')).toBe(
      '1969-09-29T13:30:00.000Z'
    )
    expect(iso('1969-10-01', 60, 'Pacific/Kwajalein')).toBe(
      '1969-10-01T13:00:00.000Z'
    )
  })

  it('reads any other time as its zone does', () => {
    expect(iso('2024-03-10', 90, YORK)).toBe('2024-03-10T06:30:00.000Z')
    expect(iso('2024-03-10', 180, YORK)).toBe('2024-03-10T07:00:00.000Z')
    expect(iso('2024-03-11', 150, YORK)).toBe('2024-03-11T06:30:00.000Z')
    // London's 02:30 and 00:30 on the day its 01:00 to 02:00 repeats.
    expect(iso('2024-10-27', 150, 'Europe/London')).toBe(
      '2024-10-27T02:30:00.000Z'
    )
    expect(iso('2024-10-27', 30, 'Europe/London')).toBe(
      '2024-10-26T23:30:00.000Z'
    )
  })
})

describe('a list in a language the runtime has no list data for', () => {
  it('is joined with that language’s own words, not English', () => {
    expect(formatList(['A', 'B', 'C'], 'ht')).toBe('A, B ak C')
    expect(formatList(['A', 'B', 'C'], 'ht', 'disjunction')).toBe('A, B oswa C')
    expect(formatList(['A', 'B'], 'gn')).toBe('A ha B')
    expect(formatList(['A', 'B', 'C'], 'ckb')).toBe('A، B و C')
    expect(formatList(['A', 'B'], 'om', 'disjunction')).toBe('A ykn B')
    expect(formatList(['A', 'B'], 'bho')).toBe('A आ B')
    expect(formatList(['A', 'B'], 'ay', 'disjunction')).toBe('A jan ukax B')
    expect(formatList(['A'], 'ay')).toBe('A')
    expect(formatList([], 'ay')).toBe('')
  })

  it('leaves the languages the runtime knows to it', () => {
    expect(formatList(['A', 'B', 'C'], 'fr')).toBe('A, B et C')
    expect(formatList(['A', 'B', 'C'], 'en')).toBe('A, B, and C')
  })
})
