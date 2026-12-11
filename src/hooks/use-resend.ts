// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useMemo, useRef } from 'react'

/** A new id in the shape servers accept from a client: 32 lowercase hex digits. */
export function mintId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('')
}

/**
 * The id a create is sent under, for a server that answers a repeat of an id
 * with what the first made. A send whose answer was lost has most likely
 * been made, so sending the same content again reuses its id and finds it,
 * rather than making it twice. Different content, the draft edited or
 * another one written, is a new send with an id of its own.
 *
 * content describes what is sent, in a form JSON can compare: files by name,
 * size and date (see fileKey), not as File objects, which all write as {}.
 * done(content) forgets the id once the send is known to have gone through.
 * known(id), where given, says whether the page already shows what the id
 * names: then the first send went through, though its answer was lost, and
 * the same content sent now is a new send, made with an id of its own.
 */
export function useResend() {
  const pending = useRef(new Map<string, string>())

  const id = useCallback(
    (content: unknown, known?: (id: string) => boolean): string => {
      const key = JSON.stringify(content)
      let held = pending.current.get(key)
      if (!held || known?.(held)) {
        held = mintId()
        pending.current.set(key, held)
      }
      return held
    },
    []
  )

  const done = useCallback((content: unknown) => {
    pending.current.delete(JSON.stringify(content))
  }, [])

  return useMemo(() => ({ id, done }), [id, done])
}

/**
 * A file as a resend compares it, as a pending file is told apart: the same
 * file, picked again, is equal.
 */
export { pendingFileSignature as fileKey } from '../lib/attachment-utils'
