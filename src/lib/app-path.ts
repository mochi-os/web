// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Routing helpers that derive context from server-injected meta tags or URL path.
// Authenticated users always run inside the shell's sandboxed iframe, where no
// meta tags are injected — routing context comes from the shell init message.
// Unauthenticated/public pages may still have meta tags for OG and routing.

import {
  createBrowserHistory,
  type HistoryLocation,
  type RouterHistory,
} from '@tanstack/react-router'
import { getShellInitData } from './shell-bridge'

// A server-injected meta tag. Only the head is searched: core splices the
// routing metas right after <head>, and a whole-document search walks every
// node on a miss, which is every lookup inside the shell's frame, where long
// lists make several per row.
function meta(name: string): Element | null {
  return document.head?.querySelector(`meta[name="${name}"]`) ?? null
}

// Read a server-injected meta tag value (null when absent)
function getMeta(name: string): string | null {
  return meta(name)?.getAttribute('content') ?? null
}

// Check whether a server-injected meta tag is present
function hasMeta(name: string): boolean {
  return meta(name) !== null
}

/**
 * Whether the server served this page to a request with no session
 * (core's web_mark_anonymous). Such a page has no app token to fetch. A page
 * from an older core carries no mark, and reads as not anonymous.
 */
export function isAnonymousPage(): boolean {
  return getMeta('mochi:anonymous') === 'true'
}

// Check if we're on a domain with entity routing (subdomain or custom domain)
export function isDomainEntityRouting(): boolean {
  if (hasMeta('mochi:domain')) return true
  const init = getShellInitData()
  return !!init?.domain
}

/**
 * The entity a domain route names: its id and fingerprint, or null when the
 * page is not on a domain route or the route names an app, not an entity. On
 * such a host core answers every entity action for this entity, whatever the
 * path names. In the shell the route arrives with the init message, so this
 * answers null until it has.
 */
export function getDomainEntity(): { id: string; fingerprint: string } | null {
  if (hasMeta('mochi:domain')) {
    const id = getMeta('mochi:entity')
    const fingerprint = getMeta('mochi:fingerprint')
    return id && fingerprint ? { id, fingerprint } : null
  }
  // Core names an entity in the init's route only for an entity route.
  const domain = getShellInitData()?.domain
  if (!domain?.entity || !domain.fingerprint) return null
  return { id: domain.entity, fingerprint: domain.fingerprint }
}

// For domain routing: the matched route path with a trailing slash.
// '/' for whole-domain routes, '/feed/' for subpath routes like
// acunningham.org/feed → feed entity. In the shell's frame, which carries no
// metas, the route arrives with the init message; a core that names no path
// there leaves '/'.
export function getDomainRoutePath(): string {
  const meta = hasMeta('mochi:domain')
    ? getMeta('mochi:domain')
    : getShellInitData()?.domain?.path
  if (meta && meta !== '/' && meta.startsWith('/')) {
    return meta.endsWith('/') ? meta : meta + '/'
  }
  return '/'
}

// An entity id (50 or 51 base58 characters) or a fingerprint (9), the shapes
// core routes as an entity when they lead a path; the same test as the
// server's is_entity_segment. An app path is a lowercase word and never
// matches: it is too short for an id and, at nine letters, would have to
// avoid the letter l.
const ENTITY_SEGMENT = /^[1-9A-HJ-NP-Za-km-z]{9}$|^[1-9A-HJ-NP-Za-km-z]{50,51}$/

export function isEntitySegment(segment: string): boolean {
  return ENTITY_SEGMENT.test(segment)
}

// The first path segment when it names an entity rather than an app: a direct
// entity URL (/<fingerprint>/home) loaded inside the menu shell, whose
// document carries no routing metas.
function entitySegmentFromPath(): string | null {
  const match = window.location.pathname.match(/^\/([^/]+)/)
  return match && isEntitySegment(match[1]) ? match[1] : null
}

// Get the entity fingerprint from server context (null when not in entity context)
export function getEntityFingerprint(): string | null {
  const meta = getMeta('mochi:fingerprint')
  if (meta) return meta
  return getShellInitData()?.domain?.fingerprint ?? entitySegmentFromPath()
}

// The app that served the page, as a path (e.g. "/wikis"). Core names the app
// in its mochi:app meta on every route it serves an app's page from, an
// entity domain route included, where the address itself names no app: so
// this answers "/people" on example.org too, and a page there must not build
// a request from it (the route answers at getAppBasepath(), and core reads a
// "/people/-/..." path on that host as a page, not an action). Empty only
// when no meta names the app and the address cannot: a domain or direct
// entity route served without one, or a path that names no app.
export function getAppPath(): string {
  const app = getMeta('mochi:app')
  if (app !== null) return '/' + app
  // A domain or direct entity route served without the meta: the address
  // names the entity, not an app.
  if (isDomainEntityRouting() || hasMeta('mochi:fingerprint')) return ''
  // Derive from URL path: the first segment, unless it is the entity itself
  // (a direct entity URL in the menu shell, whose document carries no metas)
  const match = window.location.pathname.match(/^\/([^/]+)/)
  if (!match || isEntitySegment(match[1])) return ''
  return '/' + match[1]
}

// The id of the app that served the page, which core names in its
// mochi:app:identifier meta: the id /_/token answers the shell for the app's
// frames. Null from a core that names none, and in the shell's frame, whose
// page carries no metas.
export function getAppIdentifier(): string | null {
  return getMeta('mochi:app:identifier') || null
}

// Get the router basepath for TanStack Router
export function getRouterBasepath(): string {
  const app = getMeta('mochi:app')
  const fingerprint = getMeta('mochi:fingerprint')
  const domain = isDomainEntityRouting()

  if (domain) return getDomainRoutePath()
  if (fingerprint && app) return `/${app}/${fingerprint}/`
  if (fingerprint) return `/${fingerprint}/`
  if (app) return `/${app}/`

  // Derive from URL path. An entity segment stays in the path: the route
  // trees that use this basepath carry the entity as their first parameter
  // (/$forum/$post), so a direct entity URL routes from the root.
  const match = window.location.pathname.match(/^\/([^/]+)/)
  if (!match) return '/'
  return isEntitySegment(match[1]) ? '/' : '/' + match[1] + '/'
}

// Get the API basepath for backend calls
export function getApiBasepath(): string {
  const app = getMeta('mochi:app')
  const entity = getMeta('mochi:entity')
  const fingerprint = getMeta('mochi:fingerprint')
  const domain = isDomainEntityRouting()

  if (domain) return getDomainRoutePath() + '-/'
  if (entity && app) return `/${app}/${entity}/-/`
  if (entity) return `/${entity}/-/`
  // For remote entities, server injects fingerprint without entity/class
  if (fingerprint && app) return `/${app}/${fingerprint}/-/`
  if (fingerprint) return `/${fingerprint}/-/`
  if (app) return `/${app}/`

  // Derive from URL path: an entity segment addresses its actions under -/,
  // an app path its class-level actions directly.
  const match = window.location.pathname.match(/^\/([^/]+)/)
  if (!match) return '/'
  return isEntitySegment(match[1]) ? `/${match[1]}/-/` : `/${match[1]}/`
}

// Normalize an entity-scoped URL for the current routing context. API responses
// carry absolute paths like /feeds/<entity>/-/...; a whole-domain route drops
// that prefix, a subpath route replaces it with the route path. Only a path on
// this site is rewritten: an address on another origin (an avatar quoted from
// another network, another server's /people/<id>/-/avatar) names nothing of
// this entity's and is returned as given, as is a value that is not a URL.
export function normalizeEntityUrl(url: string): string {
  if (!isDomainEntityRouting()) return url
  let resolved: URL
  try {
    resolved = new URL(url, document.baseURI)
  } catch {
    return url
  }
  if (
    resolved.protocol !== window.location.protocol ||
    resolved.origin !== window.location.origin
  ) {
    return url
  }
  const path = resolved.pathname + resolved.search + resolved.hash
  const idx = path.indexOf('/-/')
  if (idx < 0) return url
  const suffix = path.slice(idx)
  const base = getDomainRoutePath()
  if (base === '/') return suffix
  return base.slice(0, -1) + suffix
}

// Router basepath for apps whose routes carry the entity id as a route
// parameter. The domain check comes first: core injects mochi:app on domain
// routes too, so getAppPath() would name a prefix the URL does not have and the
// first segment would be read as an entity id.
export function getAppBasepath(): string {
  if (isDomainEntityRouting()) return getRouterBasepath()
  const app = getAppPath()
  if (app) return app + '/'
  return getRouterBasepath()
}

// Splice the domain entity's fingerprint into a browser path. On a domain route
// the entity is named by the hostname and absent from the URL, but the route
// trees expect it as their first parameter.
export function entityRouterPath(
  path: string,
  base: string,
  fingerprint: string
): string {
  if (!path.startsWith(base)) return path
  const rest = path.slice(base.length)
  // Already canonical: a link written before this mapping existed, or one the
  // router itself produced. Left alone here, createHref shortens it on the way
  // back out, so the URL converges on the short form.
  if (rest === fingerprint || rest.startsWith(fingerprint + '/')) return path
  return base + fingerprint + (rest ? '/' + rest : '')
}

// Remove the domain entity's fingerprint from a router path.
export function entityBrowserPath(
  path: string,
  base: string,
  fingerprint: string
): string {
  if (!path.startsWith(base)) return path
  const rest = path.slice(base.length)
  if (rest === fingerprint) return base
  if (rest.startsWith(fingerprint + '/'))
    return base + rest.slice(fingerprint.length + 1)
  return path
}

// Split a href into its path and the search/hash that follow it.
function splitHref(href: string): [string, string] {
  const index = href.search(/[?#]/)
  return index < 0 ? [href, ''] : [href.slice(0, index), href.slice(index)]
}

// Mirrors parseHref from @tanstack/history, which the router does not
// re-export. createBrowserHistory guarantees window.history.state carries the
// router's key before it first calls parseLocation, so the state is passed
// straight through.
function parseHistoryHref(href: string, state: unknown): HistoryLocation {
  const hash = href.indexOf('#')
  const search = href.indexOf('?')
  const end =
    hash > 0
      ? search > 0
        ? Math.min(hash, search)
        : hash
      : search > 0
        ? search
        : href.length
  return {
    href,
    pathname: href.substring(0, end),
    hash: hash > -1 ? href.substring(hash) : '',
    search:
      search > -1 ? href.slice(search, hash === -1 ? undefined : hash) : '',
    state: (state ?? { __TSR_index: 0 }) as HistoryLocation['state'],
  }
}

// The router path for each history made below, from a browser path. Links
// carry the short browser form, so code that turns a link's href back into a
// route (route-prefetch) splices the fingerprint in the way parseLocation does.
const routerPaths = new WeakMap<RouterHistory, (path: string) => string>()

// The router path for a browser path under this history: the path itself for
// any history not made by createAppHistory.
export function routerPathForHref(
  history: RouterHistory,
  path: string
): string {
  return routerPaths.get(history)?.(path) ?? path
}

// Router history for an entity domain route, hiding the fingerprint from the
// address bar; undefined everywhere else. Only for route trees that put the
// entity id first - a domain-aware tree (wikis, repositories) routes its root
// wrong with one spliced in. Keyed on the meta tag, which only a top-window
// entity route has.
export function createAppHistory(window_?: Window): RouterHistory | undefined {
  const win = window_ ?? (typeof window !== 'undefined' ? window : undefined)
  if (!win) return undefined
  if (!isDomainEntityRouting()) return undefined
  const fingerprint = getMeta('mochi:fingerprint')
  if (!fingerprint) return undefined
  const base = getDomainRoutePath()

  const history = createBrowserHistory({
    window: win,
    parseLocation: () =>
      parseHistoryHref(
        entityRouterPath(win.location.pathname, base, fingerprint) +
          win.location.search +
          win.location.hash,
        win.history.state
      ),
    createHref: (href) => {
      const [path, rest] = splitHref(href)
      return entityBrowserPath(path, base, fingerprint) + rest
    },
  })
  routerPaths.set(history, (path) => entityRouterPath(path, base, fingerprint))
  return history
}

export function getAuthLoginUrl(): string {
  return (
    (typeof import.meta !== 'undefined' &&
      import.meta.env?.VITE_AUTH_LOGIN_URL) ||
    '/'
  )
}

// The full address of a route, for a link someone copies and opens elsewhere.
// It goes the way the router itself navigates: the base path is a rewrite
// that publicHref already carries, and the history's createHref drops the
// fingerprint on a domain route.
export function absoluteRouteUrl(
  router: {
    buildLocation: (opts: never) => { publicHref: string }
    history: { createHref: (href: string) => string }
  },
  location: {
    to: string
    params?: Record<string, string>
    search?: Record<string, string | undefined>
  }
): string {
  const { publicHref } = router.buildLocation(location as never)
  return window.location.origin + router.history.createHref(publicHref)
}
