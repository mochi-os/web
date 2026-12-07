// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { useEffect } from 'react'
import { Trans } from '@lingui/react/macro'
import { Outlet } from '@tanstack/react-router'

import { cn } from '../../lib/utils'
import { getCookie } from '../../lib/cookies'
import {
  isInShell,
  installShellLinkInterceptor,
  installShellNavigationSync,
  installShellClipboardProxy,
  getShellInitData,
  shellSetSidebarPresent,
} from '../../lib/shell-bridge'
import { useAuthStore } from '../../stores/auth-store'

import { LocaleProvider } from '../../context/locale-provider'
import { SearchProvider } from '../../context/search-provider'

import { SidebarInset, SidebarProvider } from '../ui/sidebar'
import { TopBar } from './top-bar'
import type { MochiMenuNotifications } from './mochi-menu'
import { AppSidebar } from './app-sidebar'
import { useVerifySession } from '../../hooks/use-verify-session'

import type { SidebarData } from './types'

/* ------------------------------------------------------------------ */
/* Types */
/* ------------------------------------------------------------------ */

type AuthenticatedLayoutProps = {
  children?: React.ReactNode
  sidebarData?: SidebarData
  /** Sits above the first sidebar group, hidden in the icon-collapsed rail. */
  sidebarHeader?: React.ReactNode
  sidebarFooter?: React.ReactNode
  notifications?: MochiMenuNotifications
  mobileTitle?: React.ReactNode
  isLoadingSidebar?: boolean
}

/* ------------------------------------------------------------------ */
/* Layout */
/* ------------------------------------------------------------------ */

export function AuthenticatedLayout({
  children,
  sidebarData,
  notifications,
  mobileTitle: _mobileTitle,
  sidebarHeader,
  sidebarFooter,
  isLoadingSidebar,
}: AuthenticatedLayoutProps) {
  // Skip session verification when in shell — shell guarantees authentication
  const inShell = isInShell()
  useVerifySession(!inShell)

  // Install shell interceptors (link clicks + navigation sync via pushState monkey-patch)
  useEffect(() => {
    if (inShell) {
      installShellLinkInterceptor()
      installShellNavigationSync()
      installShellClipboardProxy()
    }
  }, [inShell])

  useEffect(() => {
    const root = document.documentElement
    if (inShell) {
      root.style.setProperty('--sheet-top-offset', '0px')
    } else {
      root.style.removeProperty('--sheet-top-offset')
    }

    return () => {
      root.style.removeProperty('--sheet-top-offset')
    }
  }, [inShell])

  const isLoggedIn = useAuthStore((state) => state.isAuthenticated)
  const isLogoutInProgress = useAuthStore((state) => state.isLogoutInProgress)

  // When in shell, suppress notifications in the app (menu app handles them)
  // In the shell the menu app supplies the header and its own notifications;
  // the app's copy of the menu must not show a second, separate list.
  const effectiveNotifications = inShell ? undefined : notifications

  const shellInit = getShellInitData()
  const defaultOpen = inShell
    ? shellInit?.sidebarOpen !== false
    : getCookie('sidebar_state') !== 'false'
  const hasSidebar = !!(sidebarData && sidebarData.navGroups.length > 0)

  // Inform the shell whether this app has a sidebar. The shell menu uses this
  // to decide whether to apply the persisted collapse state to its layout —
  // sidebar-less apps (e.g. home) should always render the menu horizontally.
  useEffect(() => {
    if (inShell) shellSetSidebarPresent(hasSidebar)
  }, [inShell, hasSidebar])

  if (isLogoutInProgress) {
    return (
      <div className='flex h-svh w-full items-center justify-center bg-background px-4'>
        <div className='text-center'>
          <p className='text-sm font-medium'>
            <Trans>Signing out...</Trans>
          </p>
          <p className='text-muted-foreground mt-1 text-sm'>
            <Trans>Redirecting to login.</Trans>
          </p>
        </div>
      </div>
    )
  }

  /* ------------------------------------------------------------------
   * Anonymous users (logged out)
   * ------------------------------------------------------------------ */
  if (!isLoggedIn) {
    return (
      <LocaleProvider>
        <SearchProvider>
          <SidebarProvider defaultOpen={defaultOpen}>
            {/* A flex column, as SidebarInset is for a signed-in visitor:
                a page's fixed Main then fills the screen and its own
                container scrolls, rather than growing to its content. */}
            <div
              className={cn(
                '@container/content',
                'flex h-svh w-full flex-col overflow-auto'
              )}
            >
              {children ?? <Outlet />}
            </div>
          </SidebarProvider>
        </SearchProvider>
      </LocaleProvider>
    )
  }

  /* ------------------------------------------------------------------
   * Authenticated layout
   * ------------------------------------------------------------------ */

  const layoutContent = (
    <div
      className={cn(
        'h-svh w-full',
        hasSidebar ? 'flex' : 'flex flex-col lg:flex-row'
      )}
    >
      {hasSidebar ? (
        <>
          {/* Desktop sidebar */}
          <AppSidebar
            data={sidebarData}
            notifications={effectiveNotifications}
            sidebarHeader={sidebarHeader}
            sidebarFooter={sidebarFooter}
            isLoading={isLoadingSidebar}
            hideMenu={inShell}
          />

          {/* Mobile TopBar (hidden in shell — menu app provides the header) */}
          {!inShell && (
            <header className='fixed top-0 left-0 right-0 z-[60] h-12 overflow-visible border-b bg-background md:hidden'>
              <div className='flex h-full items-center overflow-visible px-2'>
                <TopBar
                  notifications={effectiveNotifications}
                  showSidebarTrigger
                />
              </div>
            </header>
          )}

          {/* Main content */}
          <SidebarInset
            className={cn(
              '@container/content',
              'flex-1 h-full overflow-auto',
              !inShell && 'pt-12 md:pt-0 max-md:[--sticky-top:3rem]'
            )}
          >
            {children ?? <Outlet />}
          </SidebarInset>
        </>
      ) : (
        <>
          {/* No sidebar layout */}

          {/* Mobile (hidden in shell — menu app provides the header) */}
          {!inShell && (
            <div
              className={cn(
                'flex h-12 shrink-0 items-center px-2 lg:hidden',
                !_mobileTitle && 'border-b'
              )}
            >
              <TopBar
                notifications={notifications}
                className='w-full'
                mobileTitle={_mobileTitle}
              />
            </div>
          )}

          {/* Desktop vertical TopBar (hidden in shell) */}
          {!inShell && (
            <div className='hidden h-full shrink-0 lg:flex'>
              <TopBar notifications={notifications} vertical />
            </div>
          )}

          {/* Left padding at desktop widths in shell clears the fixed menu
              overlay (~88px wide; ps-24 = 96px). At mobile widths shell.html
              positions the iframe below the menu bar, so none is needed. */}
          <div
            className={cn(
              '@container/content',
              'min-h-0 min-w-0 flex-1 overflow-auto',
              inShell && 'md:ps-24'
            )}
          >
            {children ?? <Outlet />}
          </div>
        </>
      )}
    </div>
  )

  /* ------------------------------------------------------------------ */

  return (
    <LocaleProvider>
      <SearchProvider>
        <SidebarProvider defaultOpen={defaultOpen}>
          {layoutContent}
        </SidebarProvider>
      </SearchProvider>
    </LocaleProvider>
  )
}
