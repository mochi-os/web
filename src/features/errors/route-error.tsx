// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { useState } from 'react'
import { useLingui } from '@lingui/react/macro'
import { useRouter, type ErrorComponentProps } from '@tanstack/react-router'
import { isLoadFailure, loadPageAgain } from '../../lib/page-load-recovery'
import { isInShell } from '../../lib/shell-bridge'
import { GeneralError } from './general-error'

/**
 * A route's own error screen, for the router's defaultErrorComponent: the
 * inline card the pages use, drawn in the content pane beside the sidebar.
 * A page whose code failed to load asks the user to check the connection (the
 * sentence GeneralError already shows for a network error), and Try again
 * loads the page again from the server: lazyRouteComponent keeps the failed
 * import, so the router's reset would only throw it again. Any other error
 * loads the routes in view again, data included.
 */
export function RouteError({
  error,
  fallbackMode = 'inline',
}: ErrorComponentProps & { fallbackMode?: 'fullscreen' | 'inline' }) {
  const router = useRouter()
  // Loads the routes in view again. The boundary's own reset only draws the
  // page again, and a route whose data failed keeps that error until it loads.
  // The card stays up while either runs, so the button shows it is busy; a
  // second failure draws a fresh card, and a reload replaces the document.
  const [retrying, setRetrying] = useState(false)
  const retry = () => {
    setRetrying(true)
    void router.invalidate().finally(() => setRetrying(false))
  }
  const reload = () => {
    setRetrying(true)
    loadPageAgain(router, isInShell())
  }
  const { t } = useLingui()
  const failed = isLoadFailure(error)
  const inline = failed || fallbackMode === 'inline'
  const notice = (
    <GeneralError
      error={
        failed
          ? new Error(t`Please check your internet connection and try again.`)
          : error
      }
      reset={failed ? reload : retry}
      retrying={retrying}
      minimal={inline}
      mode={inline ? 'inline' : 'fullscreen'}
    />
  )
  return inline ? <div className='p-4'>{notice}</div> : notice
}

/** Keep a route's fullscreen error layout for errors after its code loads. */
export function FullscreenRouteError(props: ErrorComponentProps) {
  return <RouteError {...props} fallbackMode='fullscreen' />
}
