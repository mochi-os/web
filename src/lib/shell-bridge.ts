// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Shell bridge: communication between sandboxed iframe apps and the shell page.
// When an app runs inside the shell's sandboxed iframe, it has an opaque origin
// and cannot access cookies, localStorage, or the parent DOM. All communication
// happens via postMessage.

import { isSameOriginResource } from './safe-navigation'
import {
  getAppPath,
  getDomainRoutePath,
  isDomainEntityRouting,
} from './app-path'
import { RELOAD_PARAM } from './page-load-recovery'
import { shellErrorMessage } from './shell-errors'

type DomainRouteInfo = {
  method: string
  entity: string
  fingerprint: string
  class: string
  /**
   * The path the route matched, as the page's mochi:domain meta carries it
   * outside the shell: '/' for a whole-domain route, '/shop' beside it on
   * the same host. Absent from an older core, and the page then takes '/'.
   */
  path?: string
}

export type ColorTheme = {
  hue: string
  chroma: string
  background: string
  overrides?: Record<string, string>
}

/**
 * A colour theme as it arrived over postMessage, from the shell or another
 * app. Builds older than 2026-09 send the background hue as `hueBg`; read
 * either for one release.
 */
export function colorThemeFromMessage(value: unknown): ColorTheme | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as {
    hue?: unknown
    chroma?: unknown
    background?: unknown
    hueBg?: unknown
    overrides?: unknown
  }
  const text = (v: unknown) => (typeof v === 'string' ? v : '')
  const theme: ColorTheme = {
    hue: text(raw.hue),
    chroma: text(raw.chroma),
    background: text(raw.background !== undefined ? raw.background : raw.hueBg),
  }
  if (raw.overrides && typeof raw.overrides === 'object') {
    theme.overrides = raw.overrides as Record<string, string>
  }
  return theme
}

// What a theme is allowed to install. A theme arrives over postMessage from an
// app we do not trust, so these three rules decide what survives; the server's
// themes_validate applies the same ones at manifest ingestion.

/** A CSS custom property name — the only key shape a theme may set. */
export function isThemeProperty(name: string): boolean {
  return /^--[A-Za-z0-9_-]+$/.test(name)
}

/**
 * A theme value that would make the browser fetch. Custom properties are
 * consumed in image contexts, so a URL-bearing value beacons every page view.
 * Backslash and comment syntax count: `\75rl(` is `url(`.
 */
export function isFetchingValue(value: string): boolean {
  return /url|image|src|element|cross-fade|paint|\\|\/\*/i.test(value)
}

/**
 * font-size, the one standard property a theme carries. Bounded rather than
 * passed through: any app can post a theme, and 0.01% hides every app's
 * content.
 */
export function isThemeFontSize(value: string): boolean {
  if (!/^\d{2,3}(\.\d+)?%$/.test(value)) return false
  const size = parseFloat(value)
  return size >= 50 && size <= 200
}

export type LocalePreferences = {
  date_format: string
  time_format: string
  timestamp_display: string
  week_start: string
  number_format: string
  units: string
  timezone: string
  /** Where a location links to; absent on a server older than the preference. */
  maps?: string
  /** Where a flight number links to; absent on a server older than the preference. */
  flights?: string
}

type ShellInitData = {
  token: string
  /**
   * The short-lived, read-only token for URL-borne use: an image or attachment
   * source, which a browser fetches with no header of ours on it. Without one
   * authenticatedUrl adds no token at all.
   */
  asset?: string
  theme?: string
  colorTheme?: ColorTheme | null
  inShell: boolean
  /**
   * Whether the shell carries the app's requests (see shell-fetch.ts). Absent
   * from an older shell, and the app then sends them itself.
   */
  fetch?: boolean
  /**
   * Whether the shell reports a carried download's progress (fetch.progress)
   * to a request that asks. Absent from an older shell, which answers only
   * once the whole body is in.
   */
  progress?: boolean
  /**
   * Whether the shell takes carried requests on a channel of the page's own
   * (fetch.port), whose answers no later page in the frame can hear. Absent
   * from an older shell, and requests then go to the frame's window.
   */
  port?: boolean
  /**
   * Whether the shell takes what moves its chrome (the top URL, the title,
   * the menu) on the page's own channel (shellChrome). Absent from an older
   * shell, which takes it through the frame's window only.
   */
  chrome?: boolean
  sidebarOpen?: boolean
  /**
   * The width the user dragged the sidebar to, in CSS pixels, shared by every
   * app. Null when they never have, absent from an older shell.
   */
  sidebarWidth?: number | null
  domain?: DomainRouteInfo | null
  locale?: LocalePreferences | null
  /**
   * BCP 47 language tag for the active catalog: the user's `language`
   * preference, else the request's Accept-Language, else "en".
   */
  language?: string | null
  /**
   * "rtl" or "ltr": the direction `language` is written in, as core decides
   * it. Absent from an older shell or core, and the page then judges by its
   * own list (isRtlLocale).
   */
  direction?: string | null
  /**
   * The signed-in identity, so the page need not ask /_/identity. Absent from
   * an older shell or core, and the page then asks as before.
   */
  identity?: ShellIdentity | null
}

/** Who is signed in, as the shell reports it from /_/shell. */
export type ShellIdentity = {
  id: string
  name: string
}

/** The identity an init message carries, or null when it has none usable. */
export function shellIdentity(value: unknown): ShellIdentity | null {
  if (!value || typeof value !== 'object') return null
  const identity = value as { id?: unknown; name?: unknown }
  if (typeof identity.id !== 'string' || !identity.id) return null
  return {
    id: identity.id,
    name: typeof identity.name === 'string' ? identity.name : '',
  }
}

type ShellMessage = {
  type: string
  [key: string]: unknown
}

let shellInitData: ShellInitData | null = null
let shellInitPromise: Promise<ShellInitData> | null = null
let messageListeners: Array<(msg: ShellMessage) => void> = []

/** Check if the app is running inside the shell's sandboxed iframe */
export function isInShell(): boolean {
  if (typeof window === 'undefined') return false

  // Fast path: already detected
  if (shellInitData !== null) return true

  // Check if we're in a cross-origin iframe by trying to access parent document
  try {
    if (window.parent === window) return false
    // This will throw SecurityError for sandboxed iframes (opaque origin)
    void window.parent.document
    return false // Same origin — not sandboxed
  } catch {
    return true // SecurityError — we're in a sandboxed iframe
  }
}

/**
 * The origin to pin on every message to and from the shell.
 *
 * The iframe is sandboxed WITHOUT allow-same-origin, but that does not make its
 * own URL opaque: measured inside such a frame, `new URL(location.href).origin`
 * and `event.origin` on a parent-to-child message both read the real origin,
 * and a child-to-parent post with that origin as targetOrigin is delivered.
 * (What IS opaque is the child's origin as the PARENT sees it - `event.origin`
 * reads "null" there - which is why shell.js pins event.source instead.)
 *
 * Falls back to '*' only where there is no parseable URL at all, so a context
 * this cannot resolve degrades to the previous behaviour rather than going deaf.
 */
export function shellOrigin(): string {
  if (typeof window === 'undefined') return '*'
  try {
    const origin = new URL(window.location.href).origin
    return origin && origin !== 'null' ? origin : '*'
  } catch {
    return '*'
  }
}

/**
 * Whether a message really came from the shell: our direct parent window AND
 * the shell's origin. The source pin alone rests entirely on
 * X-Frame-Options: SAMEORIGIN, with no frame-ancestors CSP behind it, and this
 * channel carries the session token inbound and Blob bytes outbound.
 */
export function fromShell(event: MessageEvent): boolean {
  if (typeof window === 'undefined' || event.source !== window.parent)
    return false
  const origin = shellOrigin()
  return origin === '*' || event.origin === origin
}

/**
 * Ask the shell for what only the page its frame was made for may ask: the
 * app's storage, the clipboard, downloads, passkeys, the microphone, the
 * camera, a grant and push. On the page's own channel, which core's frame
 * shim offers the shell (menu's iframe-shim.js); the shell refuses these
 * through the frame's window. A shell from before the channel provides no
 * way to it, and hears them through the window as it did.
 */
export function shellRequest(message: Record<string, unknown>): void {
  const send = (
    window as unknown as { __mochi_send?: (message: unknown) => void }
  ).__mochi_send
  if (typeof send === 'function') {
    send(message)
    return
  }
  window.parent.postMessage(message, shellOrigin())
}

/**
 * Send what moves the shell's chrome: the top URL, the title, the menu, the
 * leave prompt, the theme and language. On the page's own channel when the
 * shell's init says it takes them there, so no page the frame holds later
 * can send them in this page's name; to an older shell, and from a page
 * served with no channel, through the window, as they always went. A page
 * with a channel holds what it sends before the init until the init says
 * which way it goes (chromeHold).
 */
export function shellChrome(message: Record<string, unknown>): void {
  if (chromeHeld && typeof shellSend() === 'function') {
    chromeHold(message)
    return
  }
  chromeSend(message)
}

function shellSend(): ((message: unknown) => void) | undefined {
  return (window as unknown as { __mochi_send?: (message: unknown) => void })
    .__mochi_send
}

function chromeSend(message: Record<string, unknown>): void {
  const send = shellSend()
  if (shellInitData?.chrome === true && typeof send === 'function') {
    send(message)
    return
  }
  window.parent.postMessage(message, shellOrigin())
}

// Chrome sent before the shell's init, which a page sends as it mounts (its
// title), while the init is still on its way. The init says whether the
// shell takes chrome on the page's channel, so until then it is held rather
// than sent through the window, which a shell that takes it on the channel
// does not hear. A step (a navigation, a leave answer) keeps its place, up to
// the bound; what states how the chrome stands (the title, the theme,
// immersive) keeps only its latest. Null once the init has come.
const CHROME_STEPS = new Set([
  'navigate',
  'navigate-external',
  'navigate-top',
  'navigate-back',
  'leave-answer',
])
const CHROME_HELD_MAXIMUM = 32
let chromeHeld: Record<string, unknown>[] | null = []

function chromeHold(message: Record<string, unknown>): void {
  const held = chromeHeld
  if (!held) return
  if (!CHROME_STEPS.has(message.type as string)) {
    const earlier = held.findIndex((item) => item.type === message.type)
    if (earlier >= 0) {
      held[earlier] = message
      return
    }
  }
  if (held.length < CHROME_HELD_MAXIMUM) held.push(message)
}

// The init has come: send what was held, the way it says.
function chromeRelease(): void {
  const held = chromeHeld
  chromeHeld = null
  for (const message of held ?? []) chromeSend(message)
}

/** Initialize the shell bridge. Sends 'ready' and waits for 'init' from shell. */
export function initShellBridge(): Promise<ShellInitData> {
  if (shellInitPromise) return shellInitPromise

  if (!isInShell()) {
    // Cached like the shell branch: this is the one path that skipped it, so
    // every top-window caller re-ran isInShell() and allocated a new promise.
    shellInitPromise = Promise.resolve({
      token: '',
      inShell: false,
    })
    return shellInitPromise
  }

  shellInitPromise = new Promise((resolve) => {
    // Resolve after 5s so nothing hangs on a shell that will not answer, but
    // keep the listener: the shell's own ready watchdog is 10s, so init
    // legitimately arrives after we have given up.
    const timeoutId = window.setTimeout(() => {
      shellInitData = { token: '', inShell: true }
      resolve(shellInitData)
    }, 5000)

    function onMessage(event: MessageEvent) {
      // Only the shell may drive the bridge: fromShell pins both the source
      // window (blocking siblings, popups and embedded frames) and the origin.
      if (!fromShell(event)) return
      const data = event.data
      if (!data || typeof data !== 'object') return
      if (data.type !== 'init') return

      window.clearTimeout(timeoutId)
      if (shellInitData) {
        // Late arrival: callers hold the placeholder object resolved above, so
        // fill it in place rather than replacing the reference. Token refresh
        // relies on the same in-place update.
        Object.assign(shellInitData, data)
      } else {
        shellInitData = data as ShellInitData
      }
      // Before anything the page sends once it hears the init.
      chromeRelease()
      // A no-op once settled, which is what makes the late path safe.
      resolve(shellInitData)
    }

    window.addEventListener('message', onMessage)

    // As this page goes, say so: the shell ends its requests then, before
    // whatever page the frame loads next can listen for their answers. The
    // shell cannot see the frame navigate - its origin is opaque - and a page
    // that leaves by a form post or a link the interceptor does not route
    // stays in the same window.
    window.addEventListener('pagehide', () => {
      window.parent.postMessage({ type: 'leaving' }, shellOrigin())
    })

    // Tell the shell we're ready, and where this page is: a page the shell
    // did not load itself is loaded again by the shell at this path, in a new
    // frame, rather than handed the previous page's token.
    window.parent.postMessage(
      {
        type: 'ready',
        path:
          window.location.pathname +
          window.location.search +
          window.location.hash,
      },
      shellOrigin()
    )
  })

  return shellInitPromise
}

/** Get the cached init data (null if not yet initialized) */
export function getShellInitData(): ShellInitData | null {
  return shellInitData
}

// What the page would do instead if the shell has nowhere to go back to.
let backOtherwise: (() => void) | null = null

/**
 * Ask the shell to navigate back. history.back() silently no-ops in the
 * sandboxed iframe, which has no real history entries - every push was relayed
 * to the top window, and the shell pops it there. The shell never goes back
 * past the page it first loaded, so the site cannot walk the user off it;
 * there it answers 'navigate-back-refused', and `otherwise` runs, the page's
 * own way out (its app's home, say). A shell that predates the answer stays
 * silent, and nothing happens, as before. Outside the shell the tab decides:
 * back where it holds a page before this one, else `otherwise`, since a tab
 * opened straight on a link has nowhere to go back to.
 */
export function shellNavigateBack(otherwise?: () => void): void {
  if (!isInShell()) {
    if (window.history.length > 1 || !otherwise) window.history.back()
    else otherwise()
    return
  }
  backOtherwise = otherwise ?? null
  shellChrome({ type: 'navigate-back' })
}

/**
 * Tell the shell whether the page holds unsaved edits. While it does, the
 * shell asks the page ('leave-request') before back, forward or a cross-app
 * link replaces the frame, and prompts before an unload.
 */
export function shellSetUnsaved(unsaved: boolean): void {
  if (!isInShell()) return
  shellChrome({ type: 'unsaved', value: unsaved })
}

/** Answer the shell's 'leave-request': leave, or stay on the page. */
export function shellAnswerLeave(proceed: boolean): void {
  if (!isInShell()) return
  shellChrome({ type: 'leave-answer', proceed })
}

/** Send a cross-app navigation event to the shell */
export function shellNavigateExternal(url: string): void {
  if (!isInShell()) {
    window.location.href = url
    return
  }
  shellChrome({ type: 'navigate-external', url })
}

/**
 * Open a genuinely off-origin URL in a new tab. Not shellNavigateExternal: that
 * one crosses between Mochi apps, and the shell silently drops anything off its
 * own origin. False when the browser blocked the tab, or the address is not a
 * web page's.
 */
export function shellOpenExternal(url: string): boolean {
  let target: URL
  try {
    target = new URL(url, window.location.href)
  } catch {
    return false
  }
  // A javascript: address would run in the blank tab below, as this page.
  if (target.protocol !== 'http:' && target.protocol !== 'https:') return false

  // With noopener, window.open answers null whether or not the tab opened. So
  // the tab opens blank, and lets go of this page before it leaves.
  const tab = window.open('about:blank', '_blank') // method-ok: shellOpenExternal: a blank tab
  if (!tab) return false
  tab.opener = null

  // Out of the shell the page has an address to keep from the other site, and
  // location.replace would send it. A noreferrer link in the tab does not.
  if (!isInShell()) {
    const link = tab.document.createElement('a')
    link.href = target.href
    link.rel = 'noreferrer'
    tab.document.body.append(link)
    link.click()
    return true
  }

  // In the shell the frame's origin is opaque, so no referrer is sent.
  tab.location.replace(target.href)
  return true
}

/**
 * Navigate the top-level window to an arbitrary URL. Needed when the
 * destination refuses to load in a frame (X-Frame-Options), such as an OAuth
 * consent page.
 */
export function shellNavigateTop(url: string): void {
  if (!isInShell()) {
    window.location.href = url
    return
  }
  shellChrome({ type: 'navigate-top', url })
}

/** Update the document title (syncs to shell) */
export function shellSetTitle(title: string): void {
  document.title = title
  if (isInShell()) {
    shellChrome({ type: 'title', title })
  }
}

/** Save whether the sidebar is open, for every app. Only for the user's own
 * choice on a wide window; see shellSetSidebarShown for what is on screen. */
export function shellSetSidebarState(open: boolean): void {
  if (isInShell()) {
    shellChrome({ type: 'sidebar-state', open })
  }
}

/** Tell the shell whether the sidebar is open on screen right now, which it
 * does not save. A message of its own rather than a flag on sidebar-state, so a
 * shell that does not know it ignores it instead of saving it. */
export function shellSetSidebarShown(open: boolean): void {
  if (isInShell()) {
    shellChrome({ type: 'sidebar-shown', open })
  }
}

/** Tell the shell the width the user dragged the sidebar to, or null to go
 * back to the default. The shell keeps it for every app. */
export function shellSetSidebarWidth(width: number | null): void {
  if (isInShell()) {
    // Chrome like sidebar-state: a shell that takes chrome on the page's
    // channel no longer reads it from the frame's window.
    shellChrome({ type: 'sidebar-width', width })
  }
}

/** Notify the shell whether the current app has a sidebar at all.
 * When false, the shell menu should render horizontally regardless of the
 * persisted collapse state. */
export function shellSetSidebarPresent(present: boolean): void {
  if (isInShell()) {
    shellChrome({ type: 'sidebar-present', present })
  }
}

/** Ask the shell to hide its chrome for an immersive view. Repeated `on: true`
 * messages are a heartbeat the shell watchdogs, so a crashed app cannot leave
 * the
 * menu hidden. Prefer the `useShellImmersive` hook. */
export function shellSetImmersive(on: boolean): void {
  if (isInShell()) {
    shellChrome({ type: 'immersive', on })
  }
}

/** Broadcast locale preference changes to the shell (which forwards to all iframes) */
export function shellSetLocale(locale: LocalePreferences): void {
  if (isInShell()) {
    shellChrome({ type: 'locale-set', locale })
  }
}

/**
 * Broadcast a language change; the shell forwards 'language-change' to every
 * iframe and each I18nProvider activates the catalog without a reload.
 */
export function shellSetLanguage(language: string): void {
  if (isInShell()) {
    shellChrome({ type: 'language-set', language })
  }
}

/**
 * Announce that a person's avatar changed. The avatar URL never changes and is
 * cached for five minutes, so the menus need a fresh version token. Posted
 * outside the shell too, where window.parent is the window itself.
 */
export function shellSetAvatar(person: string, version: string): void {
  window.parent.postMessage(
    { type: 'avatar-set', person, version },
    shellOrigin()
  )
}

/** Write text to the clipboard. Uses the shell proxy when sandboxed. */
let clipboardIdCounter = 0
const clipboardCallbacks = new Map<number, (ok: boolean) => void>()
const SHELL_CLIPBOARD_TIMEOUT_MS = 5_000

function fallbackExecCommandCopy(
  text: string,
  formats?: Record<string, string>
): boolean {
  if (typeof document === 'undefined' || !document.body) return false
  if (typeof document.execCommand !== 'function') return false

  // Further formats ride on the copy event: the text as plain text, and each
  // under its own type, which a page of this browser reads back on paste.
  const carry = (event: Event) => {
    const data = (event as ClipboardEvent).clipboardData
    if (!data || !formats) return
    data.setData('text/plain', text)
    for (const [type, value] of Object.entries(formats)) {
      data.setData(type, value)
    }
    event.preventDefault()
  }
  if (formats) document.addEventListener('copy', carry, true)

  const textArea = document.createElement('textarea')
  const activeElement =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
  const selection = document.getSelection()
  const selectedRange =
    selection && selection.rangeCount > 0
      ? selection.getRangeAt(0).cloneRange()
      : null

  textArea.value = text
  textArea.setAttribute('readonly', '')
  textArea.style.position = 'fixed'
  textArea.style.left = '-999999px'
  textArea.style.top = '-999999px'
  // Append inside the open modal dialog or menu rather than document.body: a
  // Radix Dialog traps focus in its content scope, and so does a DropdownMenu
  // or ContextMenu while open - and a menu item's onSelect runs before the menu
  // closes. A textarea outside the trap loses focus, so execCommand('copy')
  // returns true having copied nothing. The nearest scope to the focused
  // element wins, so a menu opened inside a dialog takes the textarea itself.
  const trap =
    (activeElement &&
      activeElement.closest(
        '[role="dialog"], [role="alertdialog"], [role="menu"]'
      )) ||
    document.querySelector(
      '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"]'
    )
  const container = trap || document.body
  container.appendChild(textArea)

  textArea.focus()
  textArea.select()

  try {
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    if (formats) document.removeEventListener('copy', carry, true)
    textArea.remove()

    if (selection) {
      selection.removeAllRanges()
      if (selectedRange) {
        selection.addRange(selectedRange)
      }
    }

    activeElement?.focus()
  }
}

export function shellClipboardWrite(
  text: string,
  formats?: Record<string, string>
): Promise<boolean> {
  // Outside shell, use native API directly; further formats ride only on a
  // copy event, so those try that first.
  if (!isInShell()) {
    if (formats && fallbackExecCommandCopy(text, formats)) {
      return Promise.resolve(true)
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(
        () => true,
        () => fallbackExecCommandCopy(text)
      )
    }
    return Promise.resolve(fallbackExecCommandCopy(text))
  }

  // In the shell the Clipboard API is blocked, and a postMessage round trip
  // loses the click's transient activation, which Chromium 122+ rejects.
  // execCommand('copy') is not origin-gated and runs inside the click handler.
  if (fallbackExecCommandCopy(text, formats)) return Promise.resolve(true)

  // execCommand failed (rare — usually means no document.body or a browser
  // that disabled it). Fall back to the parent proxy as a best effort.
  const id = ++clipboardIdCounter
  return new Promise((resolve) => {
    // A shell mid-navigation drops the request without answering, and a
    // promise that never settles leaves the copy button pending for good.
    const timer = setTimeout(() => {
      if (clipboardCallbacks.delete(id)) resolve(false)
    }, SHELL_CLIPBOARD_TIMEOUT_MS)
    clipboardCallbacks.set(id, (ok) => {
      clearTimeout(timer)
      resolve(ok)
    })
    shellRequest({ type: 'clipboard.write', text, id })
  })
}

/** Anchor-click save — only works where this document is same-origin and not
 * sandboxed (the top window). */
function saveBlob(blob: Blob, name: string): void {
  const objectUrl = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = objectUrl
  a.download = name
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  // Delay cleanup so the browser resolves the blob URL before it's revoked.
  setTimeout(() => {
    document.body.removeChild(a)
    URL.revokeObjectURL(objectUrl)
  }, 1000)
}

/** Follow a link that saves `url` as `name`, within the caller's tap: the
 * browser fetches and saves the file itself, so a browser embedded in an app
 * (an Android WebView) hands the download to that app by its address, which
 * a blob's address never is. The name holds only for this origin's files. */
function linkDownload(url: string, name: string): void {
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}

/** Fetch a URL and save it to disk via a blob — only safe where this document
 * is same-origin and not sandboxed (the top window). */
function directBlobDownload(url: string, name: string): Promise<boolean> {
  return fetch(url, { credentials: 'same-origin' }) // method-ok: shellDownload itself; the gate scans its callers
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return r.blob()
    })
    .then((blob) => {
      saveBlob(blob, name)
      return true
    })
    .catch(() => false)
}

/**
 * Trigger a file download. The sandboxed iframe silently refuses to save, so
 * the parent shell does it. Resolves false if the download could not be
 * started.
 */
let downloadIdCounter = 0
const downloadCallbacks = new Map<number, (ok: boolean) => void>()

export function shellDownload(url: string, name: string): Promise<boolean> {
  // Resolve against this document's real app URL before the value leaves the
  // iframe, so the parent receives an unambiguous absolute URL.
  const absolute = new URL(url, document.baseURI).href
  if (!isInShell()) {
    // A link to another origin's file opens it in place of the page, so that
    // one is fetched and saved as a blob, as far as its origin allows.
    if (new URL(absolute).origin !== window.location.origin) {
      return directBlobDownload(absolute, name)
    }
    linkDownload(absolute, name)
    return Promise.resolve(true)
  }
  const id = ++downloadIdCounter
  return new Promise((resolve) => {
    // A shell page that predates the download channel never answers, and a
    // promise that never settles leaves the caller's spinner up for good.
    const timer = setTimeout(() => {
      if (downloadCallbacks.has(id)) {
        downloadCallbacks.delete(id)
        resolve(false)
      }
    }, 10000)
    downloadCallbacks.set(id, (ok) => {
      clearTimeout(timer)
      resolve(ok)
    })
    shellRequest({ type: 'download', url: absolute, name, id })
  })
}

/**
 * Save an in-memory Blob as `name`. Inside the shell the anchor click is
 * silently ignored, so the Blob is structured-cloned to the parent and saved
 * there. Resolves false if the save could not be started, a stale shell
 * included.
 */
export function shellSaveBlob(blob: Blob, name: string): Promise<boolean> {
  if (!isInShell()) {
    saveBlob(blob, name)
    return Promise.resolve(true)
  }
  const id = ++downloadIdCounter
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (downloadCallbacks.has(id)) {
        downloadCallbacks.delete(id)
        resolve(false)
      }
    }, 10000)
    downloadCallbacks.set(id, (ok) => {
      clearTimeout(timer)
      resolve(ok)
    })
    shellRequest({ type: 'download.content', blob, name, id })
  })
}

/**
 * Route navigator.clipboard.writeText through the shell proxy, so existing
 * calls work in the sandboxed iframe unchanged.
 */
let clipboardProxyInstalled = false
export function installShellClipboardProxy(): void {
  if (clipboardProxyInstalled || !isInShell()) return
  clipboardProxyInstalled = true

  if (!navigator.clipboard) {
    // Create a minimal clipboard object if it doesn't exist
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: (_text: string) => Promise.resolve() },
      writable: true,
      configurable: true,
    })
  }

  navigator.clipboard.writeText = function (text: string): Promise<void> {
    return shellClipboardWrite(text).then((ok) => {
      if (!ok)
        throw new DOMException('Clipboard write failed', 'NotAllowedError')
    })
  }
}

/**
 * Run a WebAuthn ceremony through the parent shell: the iframe's opaque origin
 * makes navigator.credentials throw NotAllowedError. Outside the shell it calls
 * navigator.credentials directly, with the same result shape.
 */
let webauthnIdCounter = 0
const webauthnCallbacks = new Map<
  number,
  (result: { credential?: unknown; error?: { name: string } }) => void
>()

type WebauthnError = Error & { name: string }

const SHELL_WEBAUTHN_TIMEOUT_MS = 60_000
const SHELL_WEBAUTHN_GRACE_MS = 5_000

function webauthnFailure(name: string): WebauthnError {
  const err = new Error(shellErrorMessage('webauthn', name)) as WebauthnError
  err.name = name
  return err
}

async function webauthnLocal(
  create: boolean,
  optionsJSON: unknown
): Promise<unknown> {
  const pk = window.PublicKeyCredential as unknown as
    | {
        parseCreationOptionsFromJSON?: (
          opts: unknown
        ) => PublicKeyCredentialCreationOptions
        parseRequestOptionsFromJSON?: (
          opts: unknown
        ) => PublicKeyCredentialRequestOptions
      }
    | undefined
  if (!pk) throw webauthnFailure('NotSupportedError')
  const publicKey = create
    ? pk.parseCreationOptionsFromJSON?.(optionsJSON)
    : pk.parseRequestOptionsFromJSON?.(optionsJSON)
  if (!publicKey) throw webauthnFailure('NotSupportedError')
  const cred = create
    ? await navigator.credentials.create({
        publicKey: publicKey as PublicKeyCredentialCreationOptions,
      })
    : await navigator.credentials.get({
        publicKey: publicKey as PublicKeyCredentialRequestOptions,
      })
  const withToJSON = cred as unknown as { toJSON?: () => unknown }
  if (!cred || typeof withToJSON.toJSON !== 'function') {
    throw webauthnFailure('NotSupportedError')
  }
  return withToJSON.toJSON()
}

// The ceremony's own timeout when the server set one, plus a grace period for
// the relay. A shell that navigated away mid-ceremony, or one too old to carry
// the webauthn bridge, never answers, and the step-up dialog awaits this.
function webauthnDeadline(optionsJSON: unknown): number {
  const timeout = (optionsJSON as { timeout?: unknown } | null)?.timeout
  const base =
    typeof timeout === 'number' && Number.isFinite(timeout) && timeout > 0
      ? timeout
      : SHELL_WEBAUTHN_TIMEOUT_MS
  return base + SHELL_WEBAUTHN_GRACE_MS
}

function webauthnThroughShell(
  create: boolean,
  optionsJSON: unknown
): Promise<unknown> {
  const id = ++webauthnIdCounter
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (webauthnCallbacks.delete(id)) {
        reject(webauthnFailure('TimeoutError'))
      }
    }, webauthnDeadline(optionsJSON))
    webauthnCallbacks.set(id, (result) => {
      clearTimeout(timer)
      if (result.error) {
        reject(webauthnFailure(result.error.name))
        return
      }
      resolve(result.credential)
    })
    shellRequest({
      type: create ? 'webauthn.create' : 'webauthn.get',
      requestId: id,
      optionsJSON,
    })
  })
}

export function shellWebauthnCreate(optionsJSON: unknown): Promise<unknown> {
  return isInShell()
    ? webauthnThroughShell(true, optionsJSON)
    : webauthnLocal(true, optionsJSON)
}

export function shellWebauthnGet(optionsJSON: unknown): Promise<unknown> {
  return isInShell()
    ? webauthnThroughShell(false, optionsJSON)
    : webauthnLocal(false, optionsJSON)
}

/**
 * Microphone recording via the top-level shell: opaque-origin iframes cannot
 * use getUserMedia, so the shell records and returns a Blob. Outside the shell,
 * use createMicSessionHost.
 */

export type ShellMicResult = {
  blob: Blob
  mimeType: string
  filename: string
  /** Recording length in seconds. */
  duration: number
}

export type ShellMicError = Error & { name: string }

const SHELL_MIC_START_TIMEOUT_MS = 30_000
const SHELL_MIC_STOP_TIMEOUT_MS = 120_000
const SHELL_MIC_CANCEL_TIMEOUT_MS = 30_000
const SHELL_MIC_PROBE_TIMEOUT_MS = 800
function shellMicFailure(name: string): ShellMicError {
  const err = new Error(shellErrorMessage('microphone', name)) as ShellMicError
  err.name = name
  return err
}

let micIdCounter = 0
const micProbeCallbacks = new Map<
  number,
  {
    resolve: (supported: boolean) => void
    timer: ReturnType<typeof setTimeout>
  }
>()
const micStartCallbacks = new Map<
  number,
  {
    resolve: (requestId: number) => void
    reject: (err: ShellMicError) => void
    timer: ReturnType<typeof setTimeout>
  }
>()
const micStopCallbacks = new Map<
  number,
  {
    resolve: (result: ShellMicResult) => void
    reject: (err: ShellMicError) => void
    timer: ReturnType<typeof setTimeout>
  }
>()
type MicCancelEntry = {
  resolve: () => void
  reject: (err: ShellMicError) => void
  timer: ReturnType<typeof setTimeout>
}
// Keyed by the recording being cancelled. A cancel with no recording named
// ("cancel whatever is pending") is keyed by its own minted id and answered
// together with every other such cancel, since one answer settles them all.
const micCancelCallbacks = new Map<number, MicCancelEntry>()
const micCancelAnonymous = new Map<number, MicCancelEntry>()

function micCancelSettle(requestId: number | undefined) {
  const named = requestId ? micCancelCallbacks.get(requestId) : undefined
  if (named) {
    micCancelCallbacks.delete(requestId as number)
    clearMicTimer(named)
    named.resolve()
    return
  }
  for (const [id, entry] of micCancelAnonymous) {
    micCancelAnonymous.delete(id)
    clearMicTimer(entry)
    entry.resolve()
  }
}

function clearMicTimer(
  entry: { timer: ReturnType<typeof setTimeout> } | undefined
) {
  if (entry) clearTimeout(entry.timer)
}

/**
 * Probe whether the parent shell implements the mic bridge.
 * Old shells ignore the message → false after a short timeout (no 30s hang).
 */
export function shellMicProbe(): Promise<boolean> {
  if (!isInShell()) {
    return Promise.resolve(false)
  }

  const requestId = ++micIdCounter
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      micProbeCallbacks.delete(requestId)
      resolve(false)
    }, SHELL_MIC_PROBE_TIMEOUT_MS)

    micProbeCallbacks.set(requestId, { resolve, timer })
    shellRequest({ type: 'mic.probe', requestId })
  })
}

/** Start shell-side microphone recording. Resolves with shell requestId. */
export function shellMicStart(): Promise<number> {
  if (!isInShell()) {
    return Promise.reject(shellMicFailure('InvalidStateError'))
  }

  const requestId = ++micIdCounter
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      micStartCallbacks.delete(requestId)
      // Best-effort cancel so the shell discards a still-pending permission
      // request. Do not await shellMicCancel() — that adds another timeout.
      shellRequest({ type: 'mic.cancel', requestId })
      reject(shellMicFailure('TimeoutError'))
    }, SHELL_MIC_START_TIMEOUT_MS)

    micStartCallbacks.set(requestId, { resolve, reject, timer })
    shellRequest({ type: 'mic.start', requestId })
  })
}

/** Stop shell-side recording and receive the Blob result. */
export function shellMicStop(requestId: number): Promise<ShellMicResult> {
  if (!isInShell()) {
    return Promise.reject(shellMicFailure('InvalidStateError'))
  }

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      micStopCallbacks.delete(requestId)
      reject(shellMicFailure('TimeoutError'))
    }, SHELL_MIC_STOP_TIMEOUT_MS)

    micStopCallbacks.set(requestId, { resolve, reject, timer })
    shellRequest({ type: 'mic.stop', requestId })
  })
}

/** Cancel shell-side recording (or a pending permission request). */
export function shellMicCancel(requestId?: number): Promise<void> {
  if (!isInShell()) {
    return Promise.resolve()
  }

  const callbacks = requestId ? micCancelCallbacks : micCancelAnonymous
  const id = requestId ?? ++micIdCounter
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      callbacks.delete(id)
      reject(shellMicFailure('TimeoutError'))
    }, SHELL_MIC_CANCEL_TIMEOUT_MS)

    callbacks.set(id, { resolve, reject, timer })
    shellRequest({ type: 'mic.cancel', requestId: requestId ?? null })
  })
}

type MicLevelListener = (requestId: number, level: number) => void
const micLevelListeners = new Set<MicLevelListener>()

/** Subscribe to live microphone level samples from the shell (0..1). */
export function onShellMicLevel(listener: MicLevelListener): () => void {
  micLevelListeners.add(listener)
  return () => {
    micLevelListeners.delete(listener)
  }
}

/** Listen for messages from the shell */
export function onShellMessage(
  listener: (msg: ShellMessage) => void
): () => void {
  messageListeners.push(listener)

  return () => {
    messageListeners = messageListeners.filter((l) => l !== listener)
  }
}

/** Safely write document.cookie (no-op in sandboxed iframes) */
export function safeCookieSet(value: string): void {
  try {
    document.cookie = value
  } catch {
    // Sandboxed iframe — cannot set cookies
  }
}

/**
 * Intercept cross-app <a> clicks and route them through shellNavigateExternal:
 * the iframe cannot navigate cross-app itself, as it sends no cookies.
 */
let linkInterceptorInstalled = false
export function installShellLinkInterceptor(): void {
  if (linkInterceptorInstalled || !isInShell()) return
  linkInterceptorInstalled = true

  const currentApp = window.location.pathname.match(/^\/([^/]+)/)?.[1] || ''

  document.addEventListener(
    'click',
    (event) => {
      // Find the nearest <a> element
      const target = (event.target as HTMLElement).closest?.('a')
      if (!target) return

      const href = target.getAttribute('href')
      if (!href) return

      // Resolved as the browser will follow it: //host/path, /\host/path and
      // a tab or newline inside the slashes all name another host, and a
      // relative ../other/path another app, which a test of the text misses.
      let url: URL
      try {
        url = new URL(href, window.location.href)
      } catch {
        return
      }
      // mailto:, tel: and the like are left to the browser, as before.
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return
      // A link written out whole, this server's included (in a post or a
      // feed's item), opens a new tab rather than loading inside the frame.
      // Its scheme in any case: the browser reads HTTPS:// as https://.
      const absolute = /^[a-z][a-z0-9+.-]*:/i.test(href.trim())
      if (absolute || url.origin !== shellOrigin()) {
        target.setAttribute('target', '_blank')
        target.setAttribute('rel', 'noopener noreferrer')
        return
      }

      // Only intercept links to other apps
      const linkApp = url.pathname.match(/^\/([^/]+)/)?.[1] || ''
      if (!linkApp || linkApp === currentApp || linkApp.startsWith('_')) return

      if (
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.button !== 0
      )
        return

      // Cross-app link — route through shell
      event.preventDefault()
      event.stopPropagation()
      shellNavigateExternal(url.pathname + url.search + url.hash)
    },
    true
  ) // capture phase to intercept before app handlers
}

/**
 * Relay history.pushState and replaceState to the shell, so the top-window URL
 * follows client-side navigation inside the iframe.
 */
let navigationSyncInstalled = false
export function installShellNavigationSync(): void {
  if (navigationSyncInstalled || !isInShell()) return
  navigationSyncInstalled = true

  const origReplaceState = history.replaceState.bind(history)

  // Distinguish push from replace: the shell owns the real top-window history,
  // and pushing for both turns every URL canonicalization and filter
  // replaceState into a back-stack entry that buries the app's own home.
  const notifyShell = (location: URL | Location, replace: boolean) => {
    // Shed the shell's private _shell and _frame markers: the relayed path re-enters the
    // iframe src from the top history, where re-tagging plus the router's
    // search serialization nests duplicate keys. Shed page-load-recovery's
    // _reload too: a page opened from an address carrying it gets no reload.
    const params = new URLSearchParams(location.search)
    params.delete('_shell')
    params.delete('_frame')
    params.delete(RELOAD_PARAM)
    const query = params.toString()
    const path = location.pathname + (query ? `?${query}` : '') + location.hash
    shellChrome({ type: 'navigate', path, replace })
  }

  // Mirror both push and replace locally with origReplaceState: the iframe must
  // not grow its own session history, or those entries interleave with the
  // shell's and make browser-back skip. Only the relayed flag decides push or
  // replace.
  //
  // WebKit, so every iOS browser, refuses a path or fragment change from the
  // iframe's opaque origin with a SecurityError; Chrome allows it. The shell
  // owns the real URL and reloads the iframe on back, so relay the requested
  // URL anyway and leave the iframe's own copy behind.
  const mirror = (
    args: Parameters<typeof history.replaceState>,
    replace: boolean
  ) => {
    try {
      origReplaceState(...args)
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'SecurityError')) {
        throw error
      }
    }
    const url = args[2]
    notifyShell(
      url == null ? window.location : new URL(url, window.location.href),
      replace
    )
  }

  history.pushState = function (...args: Parameters<typeof history.pushState>) {
    mirror(args, false)
  }

  history.replaceState = function (
    ...args: Parameters<typeof history.replaceState>
  ) {
    mirror(args, true)
  }

  // popstate (back/forward within the iframe) moves an existing entry — mirror
  // it as a replace so it never adds a new top-window entry.
  window.addEventListener('popstate', () => notifyShell(window.location, true))
}

/**
 * Add the auth token to a resource URL as a query parameter: <img src> and <a
 * href> in a sandboxed iframe send neither headers nor cookies. Unchanged
 * outside the shell.
 */
export function authenticatedUrl(url: string): string {
  if (!isInShell() || !shellInitData || !url) return url

  // Resolve before deciding rather than pattern-matching the string: a
  // protocol-relative URL ("//host/path") names another origin without a
  // scheme, and a "starts with http(s)://" test would hand it the token.
  if (!isSameOriginResource(url)) return url

  // Same origin is not the same app. The shell mounts every app on one
  // origin, so an author-controlled URL naming another app's action - a
  // markdown image source, say - would otherwise carry this reader's token
  // to it. Only this app's own route gets the token.
  if (!isOwnResource(url)) return url

  // The asset token and never the app token: this one ends up in the DOM, in a
  // copied image address and in anything that keeps a URL, so it is minted
  // read-only and expires in half an hour rather than a year. Without one the
  // URL goes as it is, and its load fails where it needs a credential.
  const token = shellInitData.asset
  if (!token) return url

  const rawToken = token.startsWith('Bearer ') ? token.slice(7) : token
  const separator = url.includes('?') ? '&' : '?'
  return `${url}${separator}token=${encodeURIComponent(rawToken)}`
}

/**
 * Whether a URL names a resource of this app on this origin: the only URLs
 * that may carry this app's token, in a URL or in a header.
 */
export function isOwnResource(url: string): boolean {
  if (!isSameOriginResource(url)) return false
  const prefix = ownResourcePrefix()
  const path = new URL(url, document.baseURI).pathname
  // Core's own routes are no app's, whatever the prefix.
  return !!prefix && path.startsWith(prefix) && !path.startsWith('/_/')
}

// The path prefix this document's own resources live under: on a domain
// route the path the route matched ('/' for a whole-domain route, '/shop/'
// beside it on the same host), else the app segment the page was served from.
function ownResourcePrefix(): string {
  if (isDomainEntityRouting()) return getDomainRoutePath()
  const app = getAppPath()
  return app ? app + '/' : ''
}

/** Request the shell to show the permission request dialog */
let permissionIdCounter = 0
const permissionCallbacks = new Map<number, (result: string) => void>()

export function shellRequestPermission(
  permission: string
): Promise<'granted' | 'denied'> {
  // Only the shell can show this dialog. In the top window window.parent is
  // window itself, so the message would be posted to a document with no
  // handler and the promise would never settle - denied is both the honest
  // answer and the safe one.
  if (!isInShell()) return Promise.resolve('denied')
  const id = ++permissionIdCounter
  return new Promise((resolve) => {
    // Generous, because a real person has to read the dialog and decide; the
    // point is only that a shell which never answers cannot hang the caller.
    const timer = setTimeout(() => {
      if (permissionCallbacks.has(id)) {
        permissionCallbacks.delete(id)
        resolve('denied')
      }
    }, 120000)
    permissionCallbacks.set(id, ((result: string) => {
      clearTimeout(timer)
      resolve(result as 'granted' | 'denied')
    }) as (r: string) => void)
    // Neither the app nor a `restricted` flag is sent: the shell resolves the
    // app from __mochi_shell.appId and looks `restricted` up on the server. It
    // must never be the caller that names which app is being granted, and a
    // parameter the receiver discards implies otherwise.
    shellRequest({ type: 'request-permission', id, permission })
  })
}

// Global message listener — routes shell messages to registered listeners
if (typeof window !== 'undefined') {
  window.addEventListener('message', (event: MessageEvent) => {
    // Only accept messages from the shell (our direct parent). In top-window
    // contexts window.parent === window, so self-posted messages still pass;
    // this blocks injection from siblings, popups, or embedded frames.
    if (!fromShell(event)) return
    const data = event.data
    if (!data || typeof data !== 'object' || !data.type) return

    // Handle token refresh
    if (data.type === 'token-refresh' && shellInitData) {
      shellInitData.token = data.token as string
      // The asset token expires far sooner than the app token, so the refresh
      // is what keeps later image URLs working. A refresh whose asset mint
      // failed carries none, and the one held stays.
      if (typeof data.asset === 'string' && data.asset) {
        shellInitData.asset = data.asset
      }
    }

    // Handle clipboard result
    if (data.type === 'clipboard.result') {
      const cb = clipboardCallbacks.get(data.id as number)
      if (cb) {
        clipboardCallbacks.delete(data.id as number)
        cb(data.ok as boolean)
      }
    }

    // Handle download result
    if (data.type === 'download.result') {
      const cb = downloadCallbacks.get(data.id as number)
      if (cb) {
        downloadCallbacks.delete(data.id as number)
        cb(data.ok as boolean)
      }
    }

    // The shell had nowhere to go back to: the page's own way out instead.
    if (data.type === 'navigate-back-refused') {
      const otherwise = backOtherwise
      backOtherwise = null
      otherwise?.()
    }

    // Handle permission-result
    if (data.type === 'permission-result') {
      const cb = permissionCallbacks.get(data.id as number)
      if (cb) {
        permissionCallbacks.delete(data.id as number)
        cb(data.result as string)
      }
    }

    // Handle WebAuthn ceremony result
    if (
      data.type === 'webauthn.create.result' ||
      data.type === 'webauthn.get.result'
    ) {
      const cb = webauthnCallbacks.get(data.requestId as number)
      if (cb) {
        webauthnCallbacks.delete(data.requestId as number)
        cb({
          credential: data.credential,
          error: data.error as { name: string; message: string } | undefined,
        })
      }
    }

    // Handle microphone bridge results from the shell
    if (data.type === 'mic.probe.result') {
      const requestId = data.requestId as number
      const cb = micProbeCallbacks.get(requestId)
      if (cb) {
        micProbeCallbacks.delete(requestId)
        clearMicTimer(cb)
        cb.resolve(data.supported === true)
      }
    }

    if (data.type === 'mic.started') {
      const requestId = data.requestId as number
      const cb = micStartCallbacks.get(requestId)
      if (cb) {
        micStartCallbacks.delete(requestId)
        clearMicTimer(cb)
        cb.resolve(requestId)
      }
    }

    if (data.type === 'mic.level') {
      const requestId = data.requestId as number
      const level = Number(data.level)
      if (Number.isFinite(level)) {
        for (const listener of micLevelListeners) {
          listener(requestId, level)
        }
      }
    }

    if (data.type === 'mic.result') {
      const requestId = data.requestId as number
      const startCb = micStartCallbacks.get(requestId)
      if (startCb) {
        micStartCallbacks.delete(requestId)
        clearMicTimer(startCb)
        const err = data.error as
          { name?: string; message?: string } | undefined
        startCb.reject(
          shellMicFailure(
            err?.name || (data.cancelled ? 'AbortError' : 'Error')
          )
        )
      }

      const stopCb = micStopCallbacks.get(requestId)
      if (stopCb) {
        micStopCallbacks.delete(requestId)
        clearMicTimer(stopCb)
        if (data.ok && data.blob instanceof Blob) {
          stopCb.resolve({
            blob: data.blob,
            mimeType: String(data.mimeType || 'audio/webm'),
            filename: String(data.filename || 'Voice Note.webm'),
            // Shells older than 2026-09 send durationSecs; drop after one release.
            duration:
              Number(
                data.duration !== undefined ? data.duration : data.durationSecs
              ) || 1,
          })
        } else {
          const err = data.error as
            { name?: string; message?: string } | undefined
          stopCb.reject(
            shellMicFailure(
              err?.name || (data.cancelled ? 'AbortError' : 'Error')
            )
          )
        }
      }

      micCancelSettle(requestId)
    }

    if (data.type === 'mic.cancelled') {
      micCancelSettle((data.requestId as number) || undefined)
    }

    // Route to all registered listeners
    for (const listener of messageListeners) {
      listener(data as ShellMessage)
    }
  })
}
