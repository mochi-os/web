import { t, plural } from '@lingui/core/macro'
import { i18n } from '@lingui/core'
import names from '../data/timezone-names.json'
// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Locale-aware formatting utilities.
// All functions are pure — they take the format preference as a parameter.

function pad(n: number): string {
  return n < 10 ? '0' + n : String(n)
}

// The language the interface is shown in, which month names and meridiem
// markers follow - not the format preferences the other functions take. Intl is
// used directly here on purpose: this module is the canonical formatter,
// allowlisted in check-i18n-format.py, and call sites still go through
// useFormat().
function language(): string {
  return i18n.locale || 'en'
}

// The tag Intl formats with: the interface language, carrying the browser's
// script and region when the browser speaks the same language. A British
// browser on the base `en` therefore reads "Tuesday 22 September" and "Tue 22"
// rather than the American forms `en` alone gives, while `fr` under an en-GB
// browser stays plain French. A region-qualified catalogue (en-us, de-ch,
// es-ar) is already complete and passes through as it is.
function tag(): string {
  const lang = language()
  if (lang.includes('-')) return lang
  const browser =
    typeof navigator !== 'undefined' ? navigator.language : undefined
  if (!browser || !browser.includes('-')) return lang
  try {
    return new Intl.Locale(browser).language === lang ? browser : lang
  } catch {
    return lang
  }
}

// Cached: constructing an Intl formatter is expensive relative to formatting,
// and these run per row in long lists.
const monthFormatters = new Map<string, Intl.DateTimeFormat>()
const clockFormatters = new Map<string, Intl.DateTimeFormat>()

// A formatter for the zone when Intl accepts it, else for the browser's own:
// an unusable stored preference degrades to local time rather than throwing
// inside a render, as zonedParts does.
function dateFormatter(
  lang: string,
  timezone: string | undefined,
  options: Intl.DateTimeFormatOptions
): Intl.DateTimeFormat {
  if (timezone) {
    try {
      return new Intl.DateTimeFormat(lang, { ...options, timeZone: timezone })
    } catch {
      // Fall through to the browser's zone.
    }
  }
  return new Intl.DateTimeFormat(lang, options)
}

function monthShort(date: Date, timezone?: string): string {
  const lang = tag()
  const key = timezone ? lang + '|' + timezone : lang
  let formatter = monthFormatters.get(key)
  if (!formatter) {
    formatter = dateFormatter(lang, timezone, { month: 'short' })
    monthFormatters.set(key, formatter)
  }
  return formatter.format(date)
}

/**
 * A time as the active language writes it on the chosen clock: its short time
 * (hours and minutes), its medium time (with seconds) or its hour alone, with
 * the period where the language puts it, its own word for the part of the day,
 * and what it puts between hours and minutes. Digits stay 0-9, and minutes and
 * seconds two of them, as the calendar lays a time out; ICU leaves Yoruba's
 * unpadded.
 */
function clockText(
  date: Date,
  timeFormat: TimeFormat,
  timezone: string | undefined,
  style: 'short' | 'medium' | 'hour'
): string {
  const lang = tag()
  const key = `${style}|${timeFormat}|${lang}|${timezone ?? ''}`
  let formatter = clockFormatters.get(key)
  if (!formatter) {
    const hourCycle = timeFormat === '12h' ? 'h12' : 'h23'
    formatter = dateFormatter(
      lang,
      timezone,
      style === 'hour'
        ? { hour: 'numeric', hourCycle, numberingSystem: 'latn' }
        : { timeStyle: style, hourCycle, numberingSystem: 'latn' }
    )
    clockFormatters.set(key, formatter)
  }
  return formatter
    .formatToParts(date)
    .map((part) =>
      part.type === 'minute' || part.type === 'second'
        ? part.value.padStart(2, '0')
        : part.value
    )
    .join('')
}

// Calendar fields as they read in `timezone`. Returns null for the browser's
// own zone (the caller then uses the plain Date getters) and for a zone Intl
// rejects, so an unusable preference degrades to local time rather than
// throwing inside a render.
type ZonedParts = {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

const partFormatters = new Map<string, Intl.DateTimeFormat>()

function zonedParts(date: Date, timezone?: string): ZonedParts | null {
  if (!timezone) return null
  let formatter = partFormatters.get(timezone)
  if (!formatter) {
    try {
      formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    } catch {
      return null
    }
    partFormatters.set(timezone, formatter)
  }
  const found: Record<string, string> = {}
  for (const part of formatter.formatToParts(date))
    found[part.type] = part.value
  if (!found.year) return null
  return {
    year: Number(found.year),
    month: Number(found.month),
    day: Number(found.day),
    // h23 should never produce 24, but engines have disagreed here and an
    // off-by-one-day hour is worse than a redundant guard.
    hour: Number(found.hour) % 24,
    minute: Number(found.minute),
    second: Number(found.second),
  }
}

// --- Calendar formatting ---
// A calendar reads and writes whole days in the user's own zone, and names
// weekdays and months in the interface language, neither of which the
// preference-driven formatters above cover. They live here because this module
// is the one place allowed to reach Intl directly.

// A day in the user's zone, as YYYY-MM-DD. Every calendar view addresses days
// by this string, so no view has to carry a Date whose meaning depends on the
// browser's own zone.
export function zonedDay(date: Date, timezone?: string): string {
  const parts = zonedParts(date, timezone)
  if (!parts) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  }
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`
}

/**
 * The city an IANA zone is named for, as a label beside a time in that zone:
 * "America/New_York" reads "New York", "UTC" stays "UTC".
 */
export function zoneCity(zone: string): string {
  // A sea zone is named the zone database's way, where Etc/GMT-8 is eight
  // hours ahead of UTC; it reads as the offset it is, "UTC+8".
  if (/^Etc\/GMT([+-]\d{1,2})?$/.test(zone)) return offsetLabel(zone) || zone
  return (zone.split('/').pop() ?? zone).replace(/_/g, ' ')
}

/**
 * A zone's offset from UTC at an instant, as a short label: "UTC+1",
 * "UTC-5:30", "UTC" for none. "" for a zone the browser does not know.
 */
export function offsetLabel(zone: string, date = new Date()): string {
  try {
    const part = new Intl.DateTimeFormat('en-US', {
      // i18n-format-ok: reads the offset, not a date
      timeZone: zone,
      timeZoneName: 'shortOffset',
    })
      .formatToParts(date)
      .find((item) => item.type === 'timeZoneName')
    // Some runtimes spell no offset "GMT+0".
    return (part?.value ?? '')
      .replace(/^GMT/, 'UTC')
      .replace(/^UTC[+-]0$/, 'UTC')
  } catch {
    return ''
  }
}

// The zones the time zone map draws, by their current names, and each name a
// browser may give one of them by instead: Chrome resolves Asia/Kolkata to
// Asia/Calcutta and lists only the latter. Built the first time a zone is
// named, from the browser's own resolution of each drawn zone.
let drawn: Set<string> | null = null
let renamed: Map<string, string> | null = null

function resolvedZone(zone: string): string | null {
  try {
    // i18n-format-ok: resolves the zone's name, formats nothing
    return new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
    }).resolvedOptions().timeZone
  } catch {
    return null
  }
}

/**
 * A zone's current name, the one the zone database and the time zone map
 * give it, so that one zone compares equal under whichever name a browser,
 * a stored preference or another calendar used: Asia/Kolkata for
 * Asia/Calcutta, Europe/Kyiv for Europe/Kiev. A zone too small for the map
 * reads as the zone it is drawn within, as Europe/Busingen does as
 * Europe/Zurich. A zone the map does not draw, such as UTC or a sea zone,
 * keeps its name.
 */
export function currentZone(zone: string): string {
  if (!drawn || !renamed) {
    drawn = new Set(names.zones)
    renamed = new Map(Object.entries(names.within))
    for (const name of names.zones) {
      const listed = resolvedZone(name)
      if (listed && listed !== name && !renamed.has(listed)) {
        renamed.set(listed, name)
      }
    }
  }
  if (drawn.has(zone)) return zone
  const known = renamed.get(zone)
  if (known) return known
  // Another alias of a drawn zone, such as US/Eastern, resolves to it or to
  // the browser's own name for it.
  const listed = resolvedZone(zone)
  if (!listed) return zone
  if (drawn.has(listed)) return listed
  return renamed.get(listed) ?? zone
}

// The device's zone by its current name: Chrome still gives Asia/Calcutta.
export function detectTimezone(): string {
  try {
    return currentZone(Intl.DateTimeFormat().resolvedOptions().timeZone)
  } catch {
    return 'UTC'
  }
}

/**
 * The sea's zones, which the browser's own list leaves out: one per whole
 * hour from UTC-12 to UTC+12, named the zone database's way, where Etc/GMT+5
 * is UTC-5.
 */
export function seaTimezones(): string[] {
  const base = 'Etc/GMT' // eslint-disable-line lingui/no-unlocalized-strings -- a zone identifier, not text
  const out: string[] = []
  for (let offset = -12; offset <= 12; offset++) {
    out.push(
      offset === 0
        ? base
        : `${base}${offset > 0 ? '-' : '+'}${Math.abs(offset)}`
    )
  }
  return out
}

/** Minutes since midnight in the user's zone. */
export function zonedMinutes(date: Date, timezone?: string): number {
  const parts = zonedParts(date, timezone)
  if (!parts) return date.getHours() * 60 + date.getMinutes()
  return parts.hour * 60 + parts.minute
}

// How far the zone runs ahead of UTC at that instant, in seconds.
function zoneOffset(seconds: number, timezone?: string): number {
  const parts = zonedParts(new Date(seconds * 1000), timezone)
  if (!parts) return -new Date(seconds * 1000).getTimezoneOffset() * 60
  const asUtc =
    Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second
    ) / 1000
  return asUtc - seconds
}

/**
 * The instant a wall-clock time falls at in the user's zone, in unix seconds.
 * The second pass is what makes the hour after a DST change land correctly:
 * the offset is read at the first guess, which can sit on the other side of
 * the transition from the answer. A time the clocks skip is read with the
 * offset in force before the gap, as RFC 5545 3.3.5 says and the server
 * places it, so New York's 02:30 on 10 March 2024 is 07:30Z, 03:30 in summer
 * time. A time the clocks repeat is the first of the two, in every zone, as
 * RFC 5545 3.3.5 says: London's 01:30 on 27 October 2024 is 00:30Z, in
 * summer time. Minutes outside the day carry into the days either side of
 * it.
 */
export function timestampAt(
  day: string,
  minutes: number,
  timezone?: string
): number {
  const [year, month, date] = day.split('-').map(Number)
  const wall = Date.UTC(year, month - 1, date, 0, minutes) / 1000
  const first = wall - zoneOffset(wall, timezone)
  const second = wall - zoneOffset(first, timezone)
  const offset = zoneOffset(second, timezone)
  if (second + offset === wall) {
    // A reading the clocks repeat is its first occurrence, which east of UTC
    // `second` is not: read at the offset in force before the change that
    // began `second`'s offset, the latest within the 26 hours a change of
    // offset can span, Kwajalein's from +11 to -12 in 1969 among them.
    const start = second - 93600
    if (zoneOffset(start, timezone) === offset) return second
    const before = offsetBefore(start, second, offset, timezone)
    const earlier = wall - before
    return earlier < second && earlier + zoneOffset(earlier, timezone) === wall
      ? earlier
      : second
  }
  // Skipped: of the reading at the offset `second` has and at the one it was
  // read with, the later is the one at the offset before the gap.
  return Math.max(second, wall - offset)
}

/**
 * The offset in force just before the latest change of offset between
 * `from`, whose offset is not `offset`, and `to`, whose offset is: found
 * by halving the span, to the second.
 */
function offsetBefore(
  from: number,
  to: number,
  offset: number,
  timezone?: string
): number {
  let low = from
  let high = to
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2)
    if (zoneOffset(middle, timezone) === offset) high = middle
    else low = middle
  }
  return zoneOffset(low, timezone)
}

// Each shape gets its own cache: building an Intl formatter costs far more
// than formatting with it, and a week view asks for dozens per render.
const calendarFormatters = new Map<string, Intl.DateTimeFormat>()

function calendarFormatter(
  shape: string,
  timezone: string | undefined,
  options: Intl.DateTimeFormatOptions
): Intl.DateTimeFormat {
  const lang = tag()
  const key = `${shape}|${lang}|${timezone ?? ''}`
  let formatter = calendarFormatters.get(key)
  if (!formatter) {
    formatter = dateFormatter(lang, timezone, options)
    calendarFormatters.set(key, formatter)
  }
  return formatter
}

/** The weekday's full name, as a column header reads it. */
export function formatWeekday(date: Date, timezone?: string): string {
  return calendarFormatter('weekday', timezone, { weekday: 'long' }).format(
    date
  )
}

/** The weekday abbreviated, for narrow column headers. */
export function formatWeekdayShort(date: Date, timezone?: string): string {
  return calendarFormatter('weekdayShort', timezone, {
    weekday: 'short',
  }).format(date)
}

// Whether Intl has no narrow weekdays of a language's own and answers the
// root locale's, English initials, in their place: as it does for Bhojpuri,
// Pashto, Swahili, Urdu and Yiddish. English's own are the same letters, so
// English is what a language is compared with: 'und' is no locale any engine
// carries, and Intl resolves it to the browser's own language, not to root.
const rootNarrow = new Map<string, boolean>()

function narrowFallsBack(lang: string): boolean {
  let answer = rootNarrow.get(lang)
  if (answer === undefined) {
    const week = Array.from(
      { length: 7 },
      (_, index) => new Date(Date.UTC(2000, 0, 2 + index, 12))
    )
    const names = (locale: string) => {
      const formatter = new Intl.DateTimeFormat(locale, {
        weekday: 'narrow',
        timeZone: 'UTC',
      })
      return week.map((day) => formatter.format(day)).join(' ')
    }
    let english = false
    try {
      english = new Intl.Locale(lang).language === 'en'
    } catch {
      english = lang.toLowerCase().startsWith('en')
    }
    answer = !english && names(lang) === names('en')
    rootNarrow.set(lang, answer)
  }
  return answer
}

/**
 * The weekday as a calendar's column heading writes it, which CLDR keeps
 * apart for exactly that: "M" in English, "ث" in Arabic, "T3" in
 * Vietnamese, "二" in Cantonese. Where the language has none of its own the
 * abbreviated name is taken whole; a name is never cut, since many languages
 * tell their days apart only past the first letters.
 */
export function formatWeekdayNarrow(date: Date, timezone?: string): string {
  if (narrowFallsBack(tag())) return formatWeekdayShort(date, timezone)
  return calendarFormatter('weekdayNarrow', timezone, {
    weekday: 'narrow',
  }).format(date)
}

/**
 * The weekday abbreviated with the day of the month, as a week view's column
 * header reads it on one line, in the language's own order: "Tue 22" in
 * British English, "22 Tue" in American, "mar. 22" in French, "22日(火)" in
 * Japanese.
 */
export function formatWeekdayDay(date: Date, timezone?: string): string {
  return calendarFormatter('weekdayDay', timezone, {
    weekday: 'short',
    day: 'numeric',
  }).format(date)
}

/**
 * The month's full name, as a heading or a pick list reads it, or with
 * `inline` as it reads inside a sentence. The month inside "month year" is
 * the form running text takes: the nominative in Greek, whose plain long
 * month is the genitive ("Μαρτίου", "of March"), and lower case in the
 * languages whose plain month is capitalised to stand alone ("Tháng 3" in
 * Vietnamese, "Наурыз" in Kazakh). A heading takes that form only where it
 * is a different word from the plain one, not merely a different case.
 * Chinese and Japanese write the month as a bare number there, so they keep
 * the plain name.
 */
export function formatMonthName(
  date: Date,
  timezone?: string,
  options: { inline?: boolean } = {}
): string {
  const plain = calendarFormatter('month', timezone, { month: 'long' }).format(
    date
  )
  const running = calendarFormatter('monthYear', timezone, {
    month: 'long',
    year: 'numeric',
  })
    .formatToParts(date)
    .find((part) => part.type === 'month')?.value
  if (!running || !/\p{L}/u.test(running)) return plain
  if (options.inline) return running
  return running.toLocaleLowerCase() !== plain.toLocaleLowerCase()
    ? running
    : plain
}

/**
 * The month abbreviated, standing on its own: "Sep", "sept.", "9月". Where
 * the language abbreviates a month as a bare number ("09" in Bulgarian and
 * Lithuanian) it takes the full name instead.
 */
export function formatMonthShort(date: Date, timezone?: string): string {
  const short = calendarFormatter('monthShort', timezone, {
    month: 'short',
  }).format(date)
  return /\p{L}/u.test(short) ? short : formatMonthName(date, timezone)
}

/** The day of the month as a bare number, for a grid cell. */
export function formatDayNumber(date: Date, timezone?: string): string {
  return calendarFormatter('day', timezone, { day: 'numeric' }).format(date)
}

/** A whole date spelled out: "Tuesday 16 September 2026". */
export function formatLongDate(date: Date, timezone?: string): string {
  return calendarFormatter('long', timezone, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date)
}

/** A month and its year: "September 2026". */
export function formatMonthYear(date: Date, timezone?: string): string {
  return calendarFormatter('monthYear', timezone, {
    month: 'long',
    year: 'numeric',
  }).format(date)
}

/**
 * A span of days the way the language writes one: "14 – 20 September 2026",
 * "14 September – 11 October 2026". formatRange is looked up structurally
 * because the apps compile against an ES2020 library that does not declare it;
 * where it is missing the two dates are joined plainly.
 */
export function formatDayRange(
  from: Date,
  to: Date,
  timezone?: string
): string {
  const formatter = calendarFormatter('dayRange', timezone, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }) as Intl.DateTimeFormat & {
    formatRange?: (from: Date, to: Date) => string
  }
  if (typeof formatter.formatRange === 'function') {
    try {
      return formatter.formatRange(from, to)
    } catch {
      // Fall through to the plain join.
    }
  }
  return `${formatter.format(from)} - ${formatter.format(to)}`
}

/** A clock reading without seconds: "14:30", "2:30 PM", "午後2:30", "14.30". */
export function formatClock(
  date: Date,
  timeFormat: TimeFormat,
  timezone?: string
): string {
  return clockText(date, timeFormat, timezone, 'short')
}

// A part of a formatted range, which says which end it belongs to. The range
// methods are looked up structurally, as in formatDayRange: the apps compile
// against an ES2020 library that does not declare them.
type RangePart = {
  type: string
  value: string
  source: 'startRange' | 'endRange' | 'shared'
}
type Ranging = Intl.DateTimeFormat & {
  formatRangeToParts?: (from: Date, to: Date) => RangePart[]
}

// Minutes and seconds two digits each, as clockText writes them.
function padded(parts: { type: string; value: string }[]): string {
  return parts
    .map((part) =>
      part.type === 'minute' || part.type === 'second'
        ? part.value.padStart(2, '0')
        : part.value
    )
    .join('')
}

// A range as the language writes it, or the two ends joined by a dash where
// the engine has no ranges or refuses this one (an end the clock puts before
// the start).
function ranged(formatter: Intl.DateTimeFormat, from: Date, to: Date): string {
  try {
    const parts = (formatter as Ranging).formatRangeToParts?.(from, to)
    if (parts) return padded(parts)
  } catch {
    // Fall through to the plain join.
  }
  const begins = padded(formatter.formatToParts(from))
  const ends = padded(formatter.formatToParts(to))
  return `${begins} – ${ends}`
}

// The clock reading [date] has in [zone], on a fixed day in UTC: two of them
// make a range of clock times alone, which an end at midnight or in a zone
// already on the next day cannot turn into one of dates.
function clockOf(date: Date, zone?: string): Date {
  const parts = zonedParts(date, zone)
  const hour = parts ? parts.hour : date.getHours()
  const minute = parts ? parts.minute : date.getMinutes()
  return new Date(Date.UTC(2000, 0, 1, hour, minute))
}

/**
 * The clock times of a span within one day, as the language writes them on
 * the chosen clock: "09:00 – 10:30", "9:00 – 10:30 AM" with a shared period
 * once, "22:00 – 00:00" for one ending at midnight. Each end is read in its
 * own zone, [startZone] and [finishZone].
 */
export function formatClockRange(
  from: Date,
  to: Date,
  timeFormat: TimeFormat,
  startZone?: string,
  finishZone: string | undefined = startZone
): string {
  const formatter = dateFormatter(tag(), 'UTC', {
    timeStyle: 'short',
    hourCycle: timeFormat === '12h' ? 'h12' : 'h23',
    numberingSystem: 'latn',
  })
  return ranged(formatter, clockOf(from, startZone), clockOf(to, finishZone))
}

// The joint a language puts between the two ends of a range of dates and
// times, read from the engine's own range of two instants a year apart, so
// no part is shared. Brackets and full stops at its edges belong to the
// pattern for one end (Basque closes its time in brackets), not to the joint.
const joints = new Map<string, string>()
function joint(): string {
  const language = tag()
  let found = joints.get(language)
  if (found !== undefined) return found
  found = ' – '
  try {
    const formatter = dateFormatter(language, 'UTC', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      numberingSystem: 'latn',
    }) as Ranging
    const parts = formatter.formatRangeToParts?.(
      new Date(Date.UTC(2000, 0, 1)),
      new Date(Date.UTC(2001, 1, 2, 1, 1))
    )
    if (parts) {
      const last = parts.map((part) => part.source).lastIndexOf('startRange')
      const first = parts.findIndex((part) => part.source === 'endRange')
      const between = parts
        .slice(last + 1, first)
        .map((part) => part.value)
        .join('')
        .replace(/^[\p{Ps}\p{Pe}\p{Po}]+|[\p{Ps}\p{Pe}\p{Po}]+$/gu, '')
      if (last >= 0 && first > last && between.trim()) found = between
    }
  } catch {
    // Keep the dash.
  }
  joints.set(language, found)
  return found
}

/**
 * The two ends of a span, each already written, joined as the language joins
 * a range of dates and times: " – " in English, "～" in Japanese, " تا " in
 * Persian. [broken] ends the first line at the joint and puts the second end
 * on the next.
 */
export function formatRange(
  start: string,
  finish: string,
  broken = false
): string {
  const between = joint()
  return broken
    ? `${start}${between.trimEnd()}\n${finish}`
    : `${start}${between}${finish}`
}

/**
 * A time-grid axis label: "08:00", or "8 AM" where a whole hour needs no
 * minutes.
 */
export function formatHour(
  date: Date,
  timeFormat: TimeFormat,
  timezone?: string
): string {
  const zoned = zonedParts(date, timezone)
  const minutes = zoned ? zoned.minute : date.getMinutes()
  if (timeFormat === '12h' && minutes === 0) {
    return clockText(date, timeFormat, timezone, 'hour')
  }
  return formatClock(date, timeFormat, timezone)
}

// --- User-facing formatting (respects preferences) ---

export type DateFormat =
  'YYYY-MM-DD' | 'DD/MM/YYYY' | 'DD.MM.YYYY' | 'MM/DD/YYYY' | 'D MMM YYYY'
export type TimeFormat = '12h' | '24h'
export type TimestampDisplay = 'auto' | 'relative' | 'absolute'
export type NumberFormat =
  '1,000.00' | '1.000,00' | '1 000,00' | "1'000.00" | '1,00,000.00'

export function formatDate(
  date: Date,
  dateFormat: DateFormat,
  timezone?: string
): string {
  const zoned = zonedParts(date, timezone)
  const y = zoned ? zoned.year : date.getFullYear()
  const monthNumber = zoned ? zoned.month : date.getMonth() + 1
  const dayNumber = zoned ? zoned.day : date.getDate()
  const m = pad(monthNumber)
  const d = pad(dayNumber)
  switch (dateFormat) {
    case 'YYYY-MM-DD':
      return `${y}-${m}-${d}`
    case 'DD/MM/YYYY':
      return `${d}/${m}/${y}`
    case 'DD.MM.YYYY':
      return `${d}.${m}.${y}`
    case 'MM/DD/YYYY':
      return `${m}/${d}/${y}`
    case 'D MMM YYYY':
      return `${dayNumber} ${monthShort(date, timezone)} ${y}`
  }
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/

function civilDay(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1) return null
  if (day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return null
  return `${year}-${pad(month)}-${pad(day)}`
}

/**
 * A calendar day held as YYYY-MM-DD (a date field, a due date), in the user's
 * date format. A day is not an instant, so no zone applies: it is the same day
 * wherever it is read. Text that is not a day is returned as it is, so stored
 * data that is not one shows rather than throwing in a render.
 */
export function formatDay(day: string, dateFormat: DateFormat): string {
  const found = ISO_DAY.exec(day)
  if (!found) return day
  const [year, month, date] = [found[1], found[2], found[3]].map(Number)
  if (!civilDay(year, month, date)) return day
  switch (dateFormat) {
    case 'YYYY-MM-DD':
      return `${found[1]}-${found[2]}-${found[3]}`
    case 'DD/MM/YYYY':
      return `${found[3]}/${found[2]}/${found[1]}`
    case 'DD.MM.YYYY':
      return `${found[3]}.${found[2]}.${found[1]}`
    case 'MM/DD/YYYY':
      return `${found[2]}/${found[3]}/${found[1]}`
    case 'D MMM YYYY':
      // Mid-month at noon names the month in every zone the browser runs in.
      return `${date} ${monthShort(new Date(year, month - 1, 15, 12))} ${found[1]}`
  }
}

// What tells one month name from another: its letters, their marks and its
// digits, lower-cased. The full stops, geresh and spaces some languages write
// inside a short month name ("ม.ค.", "ינו׳", "Tháng 1") are left out, so a name
// matches however it is punctuated.
function monthKey(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '')
}

/** The twelve short month names of the interface language, as monthKey. */
function monthShortNames(): string[] {
  return Array.from({ length: 12 }, (_, index) =>
    monthKey(monthShort(new Date(2000, index, 15)))
  )
}

// A month typed as a number or as the language's short name, as 1-12, or 0.
function monthNumber(text: string): number {
  const key = monthKey(text)
  if (/^\d{1,2}$/.test(key)) return Number(key)
  return monthShortNames().indexOf(key) + 1
}

/**
 * The day a person typed in their own date format, as YYYY-MM-DD, or null
 * when the text is not a day. The numbers are read in the format's order and
 * any separator will do; the ISO form is accepted under every format; the
 * short-month form takes the language's month names, with or without a
 * trailing full stop, or a month number in their place. Whatever is typed
 * last must be complete before the text is a day, so a half-typed date never
 * commits as a different one: the year is always four digits, and in the
 * year-first format the month and the day take two digits each.
 */
export function parseDate(text: string, dateFormat: DateFormat): string | null {
  const trimmed = text.trim()
  const iso = ISO_DAY.exec(trimmed)
  if (iso) return civilDay(Number(iso[1]), Number(iso[2]), Number(iso[3]))
  if (dateFormat === 'D MMM YYYY') {
    // Read by position, not by splitting on separators: a short month name may
    // itself hold marks, full stops or a space, as formatDate writes it. The
    // leading digits are the day, the trailing four the year, and what lies
    // between is the month, which must not end in a digit of a longer year.
    // No lookbehind: Safari before 16.4 cannot compile one.
    const found = /^(\d{1,2})(?!\d)(.*?)(\d{4})$/su.exec(trimmed)
    if (!found || /\d$/.test(found[2])) return null
    const month = monthNumber(found[2])
    if (!month) return null
    return civilDay(Number(found[3]), month, Number(found[1]))
  }
  const parts = trimmed.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  if (parts.length !== 3) return null
  const order: Record<
    Exclude<DateFormat, 'D MMM YYYY'>,
    [number, number, number]
  > = {
    'YYYY-MM-DD': [0, 1, 2],
    'DD/MM/YYYY': [2, 1, 0],
    'DD.MM.YYYY': [2, 1, 0],
    'MM/DD/YYYY': [2, 0, 1],
  }
  const [yearAt, monthAt, dayAt] = order[dateFormat]
  const year = parts[yearAt]
  const day = parts[dayAt]
  const digits = dateFormat === 'YYYY-MM-DD' ? /^\d{2}$/ : /^\d{1,2}$/
  if (!/^\d{4}$/.test(year) || !digits.test(day)) return null
  let month: number
  if (digits.test(parts[monthAt])) {
    month = Number(parts[monthAt])
  } else {
    month = monthShortNames().indexOf(monthKey(parts[monthAt])) + 1
    if (month === 0) return null
  }
  return civilDay(Number(year), month, Number(day))
}

/**
 * The active language's words for the morning and the afternoon on a 12-hour
 * clock, as it writes them beside a time: "AM" and "PM" in English, "午前" and
 * "午後" in Japanese.
 */
export function dayPeriods(): { am: string; pm: string } {
  const word = (hour: number) =>
    // i18n-format-ok: reads the language's word for the part of the day
    new Intl.DateTimeFormat(tag(), {
      hour: 'numeric',
      hourCycle: 'h12',
      timeZone: 'UTC',
    })
      .formatToParts(new Date(Date.UTC(2000, 0, 1, hour)))
      .find((part) => part.type === 'dayPeriod')?.value ?? ''
  return { am: word(9), pm: word(21) }
}

/**
 * A time of day typed by hand, as minutes since midnight, or null when the
 * text is not one. Hours and minutes may be separated by a colon, a full stop
 * or an h, or run together: "9", "930", "9:30", "21.30", "14h30". A period,
 * the language's own word or AM and PM, puts the hour on the 12-hour clock.
 */
export function parseClock(text: string): number | null {
  const lower = text.trim().toLowerCase()
  const split = /(\d{1,2})\s*[:.h]\s*(\d{2})/.exec(lower)
  const run = split ? null : /\d+/.exec(lower)
  if (!split && !run) return null
  let hour: number
  let minute = 0
  if (split) {
    hour = Number(split[1])
    minute = Number(split[2])
  } else {
    const digits = run![0]
    if (digits.length > 4) return null
    hour = Number(digits.length > 2 ? digits.slice(0, -2) : digits)
    minute = digits.length > 2 ? Number(digits.slice(-2)) : 0
  }
  // A bare trailing h marks the hour, as "14h" does in French.
  const rest = lower
    .replace(split ? split[0] : run![0], '')
    .replace(/[\s.]/g, '')
    .replace(/^h$/, '')
  if (rest) {
    const key = (word: string) => word.toLowerCase().replace(/[\s.]/g, '')
    const { am, pm } = dayPeriods()
    const morning = [key(am), 'am', 'a'].includes(rest)
    const afternoon = [key(pm), 'pm', 'p'].includes(rest)
    if (!morning && !afternoon) return null
    if (hour < 1 || hour > 12) return null
    hour = (hour % 12) + (afternoon ? 12 : 0)
  }
  if (hour > 23 || minute > 59) return null
  return hour * 60 + minute
}

export function formatTime(
  date: Date,
  timeFormat: TimeFormat,
  timezone?: string
): string {
  return clockText(date, timeFormat, timezone, 'medium')
}

export function formatDateTime(
  date: Date,
  dateFormat: DateFormat,
  timeFormat: TimeFormat,
  timezone?: string
): string {
  return `${formatDate(date, dateFormat, timezone)} ${formatTime(date, timeFormat, timezone)}`
}

export type ResolvedLocaleForTimestamp = {
  dateFormat: DateFormat
  timeFormat: TimeFormat
  timestampDisplay: TimestampDisplay
  timezone?: string
}

/** Compact relative time: Just now, 5m, 3h, 2d, 3w, then date */
export function formatRelativeTime(
  timestamp: number,
  dateFormat: DateFormat,
  timezone?: string
): string {
  const now = Date.now() / 1000
  const diff = now - timestamp

  // The unit abbreviations are translated too: "m" for minutes is an English
  // convention. Kept as plurals so a language that inflects them can say so.
  if (diff < 60) return t`Just now`
  if (diff < 3600) {
    const count = Math.floor(diff / 60)
    return plural(count, { one: '#m', other: '#m' })
  }
  if (diff < 86400) {
    const count = Math.floor(diff / 3600)
    return plural(count, { one: '#h', other: '#h' })
  }
  if (diff < 604800) {
    const count = Math.floor(diff / 86400)
    return plural(count, { one: '#d', other: '#d' })
  }
  if (diff < 2592000) {
    const count = Math.floor(diff / 604800)
    return plural(count, { one: '#w', other: '#w' })
  }

  return formatDate(new Date(timestamp * 1000), dateFormat, timezone)
}

// How far ahead of the browser's clock a time may be and still read as now: the
// server's clock and the browser's disagree by a few seconds, and a post made a
// moment ago is not in the future.
const SKEW = 60

/** Format a Unix timestamp for user display, respecting timestamp_display preference */
export function formatUserTimestamp(
  timestamp: number,
  locale: ResolvedLocaleForTimestamp,
  fallback = ''
): string {
  if (!timestamp) return fallback
  const diff = Date.now() / 1000 - timestamp
  // A time in the future is a date and time under every preference, since the
  // relative form has no words for one. Auto is relative for the past 24 hours.
  const future = diff <= -SKEW
  if (locale.timestampDisplay === 'auto' && !future && diff < 86400) {
    return formatRelativeTime(timestamp, locale.dateFormat, locale.timezone)
  }
  if (locale.timestampDisplay === 'relative' && !future) {
    return formatRelativeTime(timestamp, locale.dateFormat, locale.timezone)
  }
  return formatDateTime(
    new Date(timestamp * 1000),
    locale.dateFormat,
    locale.timeFormat,
    locale.timezone
  )
}

// --- Number formatting ---

type NumberFormatParts = { group: string; decimal: string; indian: boolean }

const numberFormats: Record<NumberFormat, NumberFormatParts> = {
  '1,000.00': { group: ',', decimal: '.', indian: false },
  '1.000,00': { group: '.', decimal: ',', indian: false },
  '1 000,00': { group: '\u202F', decimal: ',', indian: false }, // narrow no-break space
  "1'000.00": { group: "'", decimal: '.', indian: false },
  '1,00,000.00': { group: ',', decimal: '.', indian: true },
}

export function formatNumber(
  value: number,
  numberFormat: NumberFormat,
  decimals?: number
): string {
  const fmt = numberFormats[numberFormat]
  const isNeg = value < 0
  const abs = Math.abs(value)
  const dec = decimals ?? (Number.isInteger(abs) ? 0 : 2)
  const fixed = abs.toFixed(dec)
  const [intPart, decPart] = fixed.split('.')

  let grouped: string
  if (fmt.indian) {
    // Indian grouping: last 3 digits, then groups of 2
    if (intPart.length <= 3) {
      grouped = intPart
    } else {
      const last3 = intPart.slice(-3)
      let rest = intPart.slice(0, -3)
      const parts: string[] = []
      while (rest.length > 2) {
        parts.unshift(rest.slice(-2))
        rest = rest.slice(0, -2)
      }
      if (rest) parts.unshift(rest)
      grouped = parts.join(fmt.group) + fmt.group + last3
    }
  } else {
    // Standard grouping: groups of 3
    const parts: string[] = []
    let remaining = intPart
    while (remaining.length > 3) {
      parts.unshift(remaining.slice(-3))
      remaining = remaining.slice(0, -3)
    }
    parts.unshift(remaining)
    grouped = parts.join(fmt.group)
  }

  const result = decPart ? grouped + fmt.decimal + decPart : grouped
  return isNeg ? '-' + result : result
}

/** Format a byte count as a human-readable file size (e.g. 1048576 → "1.0 MB") */
export function formatFileSize(
  bytes: number,
  numberFormat: NumberFormat
): string {
  if (bytes < 1024) return `${formatNumber(bytes, numberFormat, 0)} B`
  if (bytes < 1024 * 1024)
    return `${formatNumber(bytes / 1024, numberFormat, 1)} KB`
  if (bytes < 1024 * 1024 * 1024)
    return `${formatNumber(bytes / (1024 * 1024), numberFormat, 1)} MB`
  return `${formatNumber(bytes / (1024 * 1024 * 1024), numberFormat, 1)} GB`
}

// --- System formatting (always fixed, ignores preferences) ---

/** Always YYYY-MM-DD HH:MM:SS — for admin pages, logs, diagnostics */
export function formatSystemTimestamp(
  timestamp?: number,
  fallback = ''
): string {
  if (!timestamp) return fallback
  const date = new Date(timestamp * 1000)
  const y = date.getFullYear()
  const m = pad(date.getMonth() + 1)
  const d = pad(date.getDate())
  const hh = pad(date.getHours())
  const mm = pad(date.getMinutes())
  const ss = pad(date.getSeconds())
  return `${y}-${m}-${d} ${hh}:${mm}:${ss}`
}

// The interface languages the runtime's list formatter has no data for, which
// it answers in English: what separates their items, and the word before the
// last for "and" and for "or", as the catalogues translate them.
const listWords: Record<
  string,
  { separator: string; conjunction: string; disjunction: string }
> = {
  ay: { separator: ', ', conjunction: 'ukat', disjunction: 'jan ukax' }, // eslint-disable-line lingui/no-unlocalized-strings -- Aymara's own word, not English text
  bho: { separator: ', ', conjunction: 'आ', disjunction: 'या' },
  ckb: { separator: '، ', conjunction: 'و', disjunction: 'یان' },
  gn: { separator: ', ', conjunction: 'ha', disjunction: 'térã' },
  ht: { separator: ', ', conjunction: 'ak', disjunction: 'oswa' },
  om: { separator: ', ', conjunction: 'fi', disjunction: 'ykn' },
}

// Joins a list the way the language does - "a, b, or c", "a、b、c", "a ou b" -
// so no sentence is assembled from a translated fragment and a separator.
// Where the runtime has no list formatter the items are joined plainly.
export function formatList(
  items: string[],
  language: string,
  type: 'conjunction' | 'disjunction' = 'conjunction'
): string {
  const words = listWords[language.toLowerCase().split('-')[0]]
  if (words) {
    if (items.length < 2) return items.join('')
    return `${items.slice(0, -1).join(words.separator)} ${words[type]} ${items[items.length - 1]}`
  }
  // The apps compile against an ES2020 library, which has no ListFormat type;
  // the runtime has had it since 2019, so it is looked up structurally.
  const ListFormat = (
    Intl as unknown as {
      ListFormat?: new (
        language: string,
        options: { type: string }
      ) => { format(items: string[]): string }
    }
  ).ListFormat
  if (!ListFormat) return items.join(', ')
  try {
    return new ListFormat(language, { type }).format(items) // i18n-format-ok: the shared list formatter itself
  } catch {
    return items.join(', ')
  }
}

// How many decimals a stored number carries, so formatting it keeps them all.
export function decimalPlaces(value: string): number {
  const point = value.indexOf('.')
  return point < 0 ? 0 : value.length - point - 1
}
