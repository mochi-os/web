// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// What to tell the user when a part of a page (a dialog's form, a picker) did
// not load. A part comes from a file built with the app and named by its
// content. A deploy replaces those files, so a page opened before it asks for
// a file the server no longer has, and asks again on every open: only a
// reload, which loads the new build, brings the part back. "Check your
// connection" sends the user after a fault they do not have. So the server is
// asked whether the file is still there. Gone means the app was updated, and
// the message says so with a Reload button; anything else is the connection,
// as before.

import { t } from '@lingui/core/macro'
import { connectionErrorMessage } from './error-normalizer'
import { isLoadFailure, reloadPage } from './page-load-recovery'
import { isInShell } from './shell-bridge'
import { shellGet } from './shell-fetch'
import { toast } from './toast-utils'

// As long as an error toast stays, so there is time to press Reload
const SHOWN_FOR = 10000

// How long the server has to say whether the file is there. The dialog has
// already closed, so until then the user sees nothing: the shell can take a
// minute to give up, and a direct request has no limit of its own.
const CHECK_FOR = 5000

// The message on screen, which the next one replaces
let message: string | number | undefined

// The address of the file a failed load names. The loader's message, and
// Chrome's and Firefox's, end with it; Safari's names no file.
function failedFile(error: unknown): string | null {
  if (!isLoadFailure(error)) return null
  const last = (error as Error).message.trim().split(/\s+/).pop() ?? ''
  if (!last.includes('/')) return null
  try {
    return new URL(last, document.baseURI).href
  } catch {
    return null
  }
}

// True only when the server answers that the file is not there. Asked through
// the shell where it carries the request, as the loader asked, and direct
// otherwise. No answer, or any other answer, is no proof of a deploy.
async function askFileGone(url: string): Promise<boolean> {
  const carried = await shellGet(url, [], { revalidate: true })
  if (carried) return carried.status === 404
  try {
    const response = await fetch(url, { cache: 'no-store' }) // method-ok: the app's own built file, served as a file, not an action
    return response.status === 404
  } catch {
    return false
  }
}

// askFileGone's answer, or false once CHECK_FOR has passed without one
async function fileGone(url: string): Promise<boolean> {
  if (navigator.onLine === false) return false
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), CHECK_FOR)
  })
  try {
    return await Promise.race([askFileGone(url), late])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Tells the user why a part did not load: the app was updated, with a Reload
 * button, when the server no longer has the part's file, and otherwise the
 * connection. For useLazyPart's onError, beside closing what asked for the
 * part. Resolves once the message is shown.
 */
export async function reportPartFailure(error: unknown): Promise<void> {
  const file = failedFile(error)
  const updated = file !== null && (await fileGone(file))
  // Dismissed rather than updated in place, which would keep the old
  // message's remaining time
  if (message !== undefined) toast.dismiss(message)
  if (!updated) {
    message = toast.error(connectionErrorMessage())
    return
  }
  message = toast.info(
    t`This app has been updated. Reload to get the new version.`,
    {
      duration: SHOWN_FOR,
      action: { label: t`Reload`, onClick: () => reloadPage(isInShell()) },
    }
  )
}
