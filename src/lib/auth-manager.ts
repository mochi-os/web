// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { t } from '@lingui/core/macro'
import { useAuthStore } from '../stores/auth-store'
import { authEndpoints } from './auth-endpoints'
import { requestHelpers } from './request'
import { setLogoutHandler } from './api-response-interceptors'
import { getSafeNavigationTarget } from './safe-navigation'
import { getAuthLoginUrl } from './app-path'
import { mergeProfileCookie } from './profile-cookie'
import { toast } from './toast-utils'

const LOGOUT_REDIRECT_FAILSAFE_MS = 4000

// Where a logout sends the browser. A caller-supplied return path is kept only
// when it is on this origin: a post-login redirect to anywhere else is an open
// redirect, whoever supplied the target. A forced logout (session expired)
// returns to the page the user was on so they can pick up where they left off.
export function logoutRedirectTarget(
  reason?: string,
  redirectUrl?: string
): string {
  const loginUrl = getAuthLoginUrl()
  if (redirectUrl) {
    const safe = getSafeNavigationTarget(redirectUrl, window.location.origin)
    if (safe) {
      return `${loginUrl}?redirect=${encodeURIComponent(safe)}`
    }
    return loginUrl
  }

  if (reason) {
    // Without the shell's markers: _frame is the secret only the page its
    // frame was made for may hold.
    const here = new URL(window.location.href)
    here.searchParams.delete('_shell')
    here.searchParams.delete('_frame')
    return `${loginUrl}?reauth=1&redirect=${encodeURIComponent(here.href)}`
  }

  return loginUrl
}

// The login page keeps the Mastodon server or Bluesky handle a network
// sign-in last began with in this origin's storage, under keys beginning
// this, so the next sign-in need not ask for it again. A deliberate sign-out
// forgets them, so they name nothing of the account to whoever signs in next.
const NETWORK_SIGN_IN_PREFIX = 'mochi:login:'

// The login page also holds, for the tab, the network of a sign-in whose
// account the login under way should add, to say if it did not. A sign-out
// follows a login that spent it, so one still held is stale, and would be
// named to whoever signs in next in the tab.
const NETWORK_SIGN_IN_HELD = 'mochi:network'

// Forget what network sign-ins began with, and the one the tab held. Storage
// may be refused, as it is in a sandboxed frame; there is then nothing of
// this origin's to forget.
function forgetNetworkSignIns(): void {
  try {
    const keys: string[] = []
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index)
      if (key?.startsWith(NETWORK_SIGN_IN_PREFIX)) keys.push(key)
    }
    for (const key of keys) localStorage.removeItem(key)
  } catch {
    // Refused: nothing kept.
  }
  try {
    sessionStorage.removeItem(NETWORK_SIGN_IN_HELD)
  } catch {
    // Refused: nothing held.
  }
}

class AuthManager {
  private static instance: AuthManager
  private isLoggingOut = false
  private isVerifying = false

  private constructor() {}

  public static getInstance(): AuthManager {
    if (!AuthManager.instance) {
      AuthManager.instance = new AuthManager()
      setLogoutHandler((reason) => AuthManager.instance.logout(reason))
    }
    return AuthManager.instance
  }

  public async logout(reason?: string, redirectUrl?: string): Promise<void> {
    // 1. Idempotency check
    if (this.isLoggingOut) {
      return
    }
    this.isLoggingOut = true
    useAuthStore.getState().startLogoutTransition()

    if (reason && import.meta.env.DEV) {
      console.warn(`[AuthManager] Logout initiated: ${reason}`)
    }

    try {
      // 2. Notify backend and give it a brief window to clear HttpOnly session cookie.
      await Promise.race([
        requestHelpers.post(authEndpoints.logout),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ])
    } catch (err) {
      if (import.meta.env.DEV) {
        console.warn('[AuthManager] Backend logout warning:', err)
      }
    }

    // 3. Clear local state. A forced logout (session expired) is no sign-out
    // by the user, who signs in again as before.
    useAuthStore.getState().clearAuth()
    if (!reason) {
      forgetNetworkSignIns()
    }

    // 4. Redirect (full reload clears in-memory state)
    const redirectTarget = logoutRedirectTarget(reason, redirectUrl)
    try {
      window.location.replace(redirectTarget)
    } catch (error) {
      if (import.meta.env.DEV) {
        console.error('[AuthManager] Redirect failed:', error)
      }
      useAuthStore.getState().endLogoutTransition()
      this.isLoggingOut = false
      toast.error(t`Unable to redirect to login. Please try again.`)
      return
    }

    window.setTimeout(() => {
      const store = useAuthStore.getState()
      if (!store.isLogoutInProgress) {
        return
      }

      store.endLogoutTransition()
      this.isLoggingOut = false
      toast.error(t`Unable to redirect to login. Please try again.`)
    }, LOGOUT_REDIRECT_FAILSAFE_MS)
  }

  /**
   * Take the identity the shell already holds (from /_/shell) instead of
   * asking /_/identity: the same id and name, and the profile cookie
   * refreshed as loadIdentity refreshes it.
   */
  public applyIdentity(identity: { id: string; name: string }): void {
    const store = useAuthStore.getState()
    store.setProfile(identity.id, identity.name)
    mergeProfileCookie({ name: identity.name || null })
  }

  public async loadIdentity(force = false): Promise<void> {
    const store = useAuthStore.getState()
    const { token, name } = store

    if (!token) {
      return
    }

    // Optimization: Skip non-forced checks when profile is already known.
    if (!force && name) {
      return
    }

    if (this.isVerifying) return
    this.isVerifying = true

    try {
      const data = await requestHelpers.get<{
        user?: { email?: string; name?: string }
        identity?: {
          id?: string
          name?: string
          privacy?: 'public' | 'private'
        }
      }>(authEndpoints.identity)

      if (data.identity) {
        const identityId = data.identity.id ?? ''
        const identityName = data.identity.name ?? ''
        store.setProfile(identityId, identityName)
        mergeProfileCookie({
          email: data.user?.email,
          name: identityName || null,
        })
      } else if (data.user) {
        // Fallback for some auth providers
        const displayName = data.user.name || data.user.email || ''
        store.setProfile('', displayName)
        mergeProfileCookie({
          email: data.user.email,
          name: displayName || null,
        })
      }
    } catch (error) {
      if (requestHelpers.isAuthError(error)) {
        if (import.meta.env.DEV) {
          console.warn(
            '[AuthManager] Identity check failed (401) -> Logging out'
          )
        }
        await this.logout('Identity check 401')
      } else if (import.meta.env.DEV) {
        console.error('[AuthManager] Identity check error:', error)
      }
    } finally {
      this.isVerifying = false
      // Mark initialized even on error, so nothing waits on a spinner.
      if (!store.isInitialized) {
        store.setInitialized()
      }
    }
  }
}

export const authManager = AuthManager.getInstance()
