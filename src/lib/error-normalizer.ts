// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { i18n } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { HttpError } from './http'
import { Refusal } from './request-path'

type JsonRecord = Record<string, unknown>

// Whether text can be translated now. Lingui throws without an active locale,
// and a request can fail before the app's catalogue has loaded - the sign-in
// page sends its first requests then. Text a failure makes is made only with
// a locale; without one it is left empty, and the caller's fallback, which is
// translated where the error is shown, says what failed.
export const translatable = (): boolean => Boolean(i18n.locale)

// Resolved at call time, not module load: the catalogue is activated after
// this module is evaluated, and the language can change underneath it.
export const GENERIC_ERROR_MESSAGE = msg`An unexpected error occurred`
export const genericErrorMessage = (): string =>
  translatable() ? i18n._(GENERIC_ERROR_MESSAGE) : ''

// What to say when a request or a download of code never reached the server.
// Runtime lookup, not a macro: this file is imported by tests without babel.
// The msgid stays in every catalog via the identical <Trans> sentence in
// general-error.tsx, and a caller in another file adds nothing to any catalog.
export const connectionErrorMessage = (): string =>
  translatable()
    ? i18n._('Please check your internet connection and try again.')
    : ''

function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === 'object'
}

function asNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

function extractErrorFromPayloadWithSource(payload: unknown): {
  message?: string
  code?: string
  source?: string
} {
  if (!isRecord(payload)) return {}

  // respond_error's envelope is { error: <code>, message: <localized text> }.
  // Prefer message for display and keep error as the code; a payload carrying
  // only `error` falls back to it as the message.
  const topError = asNonEmptyString(payload.error)
  const topMessage = asNonEmptyString(payload.message)
  if (topError && topMessage) {
    return {
      message: topMessage,
      code: topError,
      source: 'payload.error+message',
    }
  }
  if (topError) {
    return { message: topError, code: topError, source: 'payload.error' }
  }
  if (topMessage) {
    return { message: topMessage, source: 'payload.message' }
  }

  const topTitle = asNonEmptyString(payload.title)
  if (topTitle) {
    return { message: topTitle, source: 'payload.title' }
  }

  const nestedData = payload.data
  if (!isRecord(nestedData)) return {}

  const nestedError = asNonEmptyString(nestedData.error)
  const nestedMessage = asNonEmptyString(nestedData.message)
  if (nestedError && nestedMessage) {
    return {
      message: nestedMessage,
      code: nestedError,
      source: 'payload.data.error+message',
    }
  }
  if (nestedError) {
    return {
      message: nestedError,
      code: nestedError,
      source: 'payload.data.error',
    }
  }
  if (nestedMessage) {
    return { message: nestedMessage, source: 'payload.data.message' }
  }

  const nestedTitle = asNonEmptyString(nestedData.title)
  if (nestedTitle) {
    return { message: nestedTitle, source: 'payload.data.title' }
  }

  return {}
}

/**
 * The text a response body gives for its failure, read as normalizeError reads
 * it: the localized message before the code. Undefined for a body without one
 * (an HTML page from a proxy, an empty answer).
 */
export function extractMessage(payload: unknown): string | undefined {
  return extractErrorFromPayloadWithSource(payload).message
}

/**
 * Detect an HTML document served where data was expected: a path with no
 * matching action falls through to the SPA catch-all, which answers 200 with
 * index.html. The caller builds the message - this file is imported without
 * babel, so no macro.
 */
export function detectHtmlResponse(body: unknown): { detail?: string } | null {
  if (typeof body !== 'string') return null

  const trimmed = body.trimStart()
  const lowered = trimmed.slice(0, 16).toLowerCase()
  if (!lowered.startsWith('<!') && !lowered.startsWith('<html')) return null

  // Development only: on a panic page the <pre> is a stack trace with
  // filesystem paths in it. Production keeps the signal that matters, the
  // non-null return.
  if (!import.meta.env.DEV) return {}

  const pre = asNonEmptyString(trimmed.match(/<pre>([^<]*)<\/pre>/i)?.[1])
  const title = asNonEmptyString(trimmed.match(/<title>([^<]*)<\/title>/i)?.[1])
  const detail = pre ?? title

  return detail ? { detail } : {}
}

export function extractStatus(error: unknown): number | undefined {
  if (!isRecord(error)) return undefined

  const response = error.response
  if (isRecord(response)) {
    const responseStatus = toFiniteNumber(response.status)
    if (responseStatus !== undefined) {
      return responseStatus
    }
  }

  const directStatus = toFiniteNumber(error.status)
  if (directStatus !== undefined) {
    return directStatus
  }

  return undefined
}

export interface NormalizedError {
  message: string
  status?: number
  code?: string
  source: string
}

// Whether error is a request that never reached the server: the request
// client says "Network Error" and a bare fetch "Failed to fetch".
function transportFailure(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const own = asNonEmptyString(error.message)?.toLowerCase()
  return own === 'network error' || own === 'failed to fetch'
}

// The request client's own message ("Request failed with status code 502",
// "timeout of 30000ms exceeded") is English for developers: the response body
// says what failed, and without one the caller's fallback does.
function clientMessage(error: unknown): boolean {
  return error instanceof HttpError && !transportFailure(error)
}

export function normalizeError(
  error: unknown,
  fallback?: string
): NormalizedError {
  // A request refused before it was sent explains itself in English for
  // developers; the person is shown the caller's own words. requestHelpers
  // wraps it in an ApiError whose cause it is.
  if (
    error instanceof Refusal ||
    (error instanceof Error &&
      (error as { cause?: unknown }).cause instanceof Refusal)
  ) {
    return {
      message: asNonEmptyString(fallback) ?? genericErrorMessage(),
      source: 'fallback',
    }
  }

  // requestHelpers wraps a failed request in an ApiError whose message was
  // made without the caller's words: read the request's own failure with them.
  if (isRecord(error) && error.cause instanceof HttpError) {
    return normalizeError(
      error.cause,
      asNonEmptyString(fallback) ?? asNonEmptyString(error.message)
    )
  }

  if (typeof error === 'string') {
    const direct = asNonEmptyString(error)
    if (direct) {
      return { message: direct, source: 'string' }
    }
  }

  let status = extractStatus(error)
  let message: string | undefined
  let code: string | undefined
  let source = 'fallback'

  if (isRecord(error)) {
    const responsePayload = isRecord(error.response)
      ? (error.response as JsonRecord).data
      : undefined
    const dataPayload = error.data

    for (const payload of [responsePayload, dataPayload]) {
      if (payload === undefined) continue

      const extracted = extractErrorFromPayloadWithSource(payload)
      if (extracted.message && !message) {
        message = extracted.message
        code = extracted.code
        source = extracted.source ?? 'payload'
      }
    }

    // Conservative app-level envelope handling: only treat as error when
    // status is present and >= 400. Same error/message preference as the
    // extractor above - prefer the localized message field for display.
    const envelopePayload = responsePayload ?? dataPayload
    if (isRecord(envelopePayload)) {
      const envelopeStatus = toFiniteNumber(envelopePayload.status)
      const envelopeError = asNonEmptyString(envelopePayload.error)
      const envelopeMessage = asNonEmptyString(envelopePayload.message)
      if (
        envelopeError &&
        envelopeStatus !== undefined &&
        envelopeStatus >= 400
      ) {
        message = envelopeMessage ?? envelopeError
        code = envelopeError
        source = envelopeMessage
          ? 'payload.status-error-envelope+message'
          : 'payload.status-error-envelope'
        status = status ?? envelopeStatus
      }
    }

    // A transport failure's own message is the client's or the browser's
    // English, said below in the user's language instead.
    if (!message && !transportFailure(error) && !clientMessage(error)) {
      const extracted = extractErrorFromPayloadWithSource(error)
      if (extracted.message) {
        message = extracted.message
        code = extracted.code
        source = extracted.source ?? 'error-object'
      }
    }
  }

  if (!message && error instanceof Error) {
    const errorMessage = asNonEmptyString(error.message)
    if (errorMessage && !clientMessage(error)) {
      if (transportFailure(error)) {
        if (translatable()) {
          message = connectionErrorMessage()
          source = 'error.message (network)'
        }
      } else {
        message = errorMessage
        source = 'error.message'
      }
    }
  }

  const fallbackMessage = asNonEmptyString(fallback) ?? genericErrorMessage()

  return {
    message: message ?? fallbackMessage,
    ...(status !== undefined ? { status } : {}),
    ...(code ? { code } : {}),
    source: message ? source : 'fallback',
  }
}
