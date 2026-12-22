// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { extractStatus } from './error-normalizer'
import { getErrorMessage } from './handle-server-error'
import { isHttpError, Unanswered } from './http'

export interface SendAttachmentErrorMessages {
  fallback: string
  tooLargeForServer: string
  networkMaybeTooLarge: string
}

export function isAttachmentPayloadTooLargeError(error: unknown): boolean {
  return extractStatus(error) === 413
}

// Whether the request never got an answer: the HTTP client's network failure,
// or an error wrapping one (requestHelpers' ApiError keeps it as its cause).
// The error's code, not its text, which is translated for display.
// One whose body had gone in full before no answer came (Unanswered) is not
// one a size can explain.
function networkFailure(error: unknown): boolean {
  let current = error
  for (let depth = 0; depth < 4 && current; depth++) {
    if (isHttpError(current))
      return (
        current.code === 'ERR_NETWORK' && !(current.cause instanceof Unanswered)
      )
    current = (current as { cause?: unknown }).cause
  }
  return false
}

/**
 * What to tell the sender of a refused send. files is how many files it
 * carried: their size can explain a failure only of a send that carried
 * some, so one without any is told what any request would be, a network
 * failure as the connection's.
 */
export function getSendAttachmentErrorMessage(
  error: unknown,
  messages: SendAttachmentErrorMessages,
  files: number
): string {
  if (files > 0) {
    if (extractStatus(error) === 413) {
      return messages.tooLargeForServer
    }
    // A body the server cuts off mid-transfer reaches the browser as a
    // network failure, with nothing to say the size was the reason.
    if (networkFailure(error)) {
      return messages.networkMaybeTooLarge
    }
  }

  return getErrorMessage(error, messages.fallback)
}
