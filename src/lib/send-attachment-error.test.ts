// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { getErrorMessage } from './handle-server-error'
import { HttpError, httpErrors, Unanswered } from './http'
import { getSendAttachmentErrorMessage } from './send-attachment-error'

const messages = {
  fallback: 'Failed to send',
  tooLargeForServer: 'too large for the server',
  networkMaybeTooLarge: 'the files may be too large',
}

const network = () => new HttpError('Network Error', 'ERR_NETWORK', {})
const tooLarge = () =>
  new HttpError(
    'Request failed with status code 413',
    'ERR_BAD_REQUEST',
    {},
    {
      data: {},
      status: 413,
      statusText: 'Payload Too Large',
      headers: {},
      config: {},
    }
  )

// A size can explain a failure only of a send that carried files: one with
// none is told what any request would be.
describe('getSendAttachmentErrorMessage', () => {
  it('puts a dropped connection down to the size of the files sent', () => {
    expect(getSendAttachmentErrorMessage(network(), messages, 2)).toBe(
      messages.networkMaybeTooLarge
    )
  })

  it('tells a send without files of the connection, not of files', () => {
    const error = network()
    const message = getSendAttachmentErrorMessage(error, messages, 0)
    expect(message).not.toBe(messages.networkMaybeTooLarge)
    expect(message).toBe(getErrorMessage(error, messages.fallback))
  })

  it("names the server's size limit only where files were sent", () => {
    expect(getSendAttachmentErrorMessage(tooLarge(), messages, 1)).toBe(
      messages.tooLargeForServer
    )
    expect(getSendAttachmentErrorMessage(tooLarge(), messages, 0)).not.toBe(
      messages.tooLargeForServer
    )
  })

  // The answer limit runs only once the whole body has gone: nothing about
  // the files can explain an answer that never came.
  it('tells a send whose answer never came of the connection, files or not', () => {
    const unanswered = httpErrors.network({}, new Unanswered('No answer'))
    expect(getSendAttachmentErrorMessage(unanswered, messages, 2)).toBe(
      getErrorMessage(unanswered, messages.fallback)
    )
  })
})
