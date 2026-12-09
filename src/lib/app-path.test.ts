// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, afterEach, vi } from 'vitest'
import type { RouterHistory } from '@tanstack/react-router'
import {
  createAppHistory,
  entityBrowserPath,
  entityRouterPath,
  getApiBasepath,
  getAppBasepath,
  getAppPath,
  getDomainEntity,
  getEntityFingerprint,
  getRouterBasepath,
  isDomainEntityRouting,
  normalizeEntityUrl,
} from './app-path'

type ShellInitData = NonNullable<
  ReturnType<(typeof import('./shell-bridge'))['getShellInitData']>
>

// The shell's init message, as a frame has it once the shell has answered;
// null outside the shell and before the answer, as the real bridge has it.
const shell = vi.hoisted(() => ({ init: null as ShellInitData | null }))

vi.mock('./shell-bridge', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./shell-bridge')>()),
  getShellInitData: () => shell.init,
}))

const FINGERPRINT = 'v9VpRumgT'
const POST = '019fe7b461987e22afdd712ac4baf1dd'

function metas(tags: Record<string, string>): void {
  document.head.innerHTML = Object.entries(tags)
    .map(([name, content]) => `<meta name="${name}" content="${content}">`)
    .join('')
}

function at(path: string): void {
  window.history.replaceState(null, '', path)
}

let history: RouterHistory | undefined

afterEach(() => {
  history?.destroy()
  history = undefined
  shell.init = null
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  at('/')
})

// Core splices the routing metas right after <head>. Long lists inside the
// shell's frame, which carries none, look them up several times per row, so a
// lookup must not walk the document: on a 500-comment thread that cost
// seconds of frozen tab.
describe('meta lookups', () => {
  it('never search the whole document', () => {
    const whole = vi.spyOn(document, 'querySelector')
    at(`/feeds/${FINGERPRINT}/-/posts`)
    getAppPath()
    getRouterBasepath()
    getEntityFingerprint()
    isDomainEntityRouting()
    normalizeEntityUrl(`/feeds/${FINGERPRINT}/-/posts`)
    expect(whole).not.toHaveBeenCalled()
  })

  it('read only the head, so a meta in the body routes nothing', () => {
    document.body.innerHTML =
      '<meta name="mochi:app" content="other"><meta name="mochi:domain" content="/">'
    at('/wikis/home')
    expect(getAppPath()).toBe('/wikis')
    expect(isDomainEntityRouting()).toBe(false)
    metas({ 'mochi:app': 'feeds' })
    expect(getAppPath()).toBe('/feeds')
  })
})

// A document without routing metas: the menu shell's iframe. The helpers
// derive the context from the URL, and a leading entity segment (a direct
// entity URL such as /<fingerprint>/home) is told apart from an app path.
describe('fallbacks without metas', () => {
  it('addresses an entity segment under -/ and an app path directly', () => {
    at(`/${FINGERPRINT}/home`)
    expect(getApiBasepath()).toBe(`/${FINGERPRINT}/-/`)
    expect(getEntityFingerprint()).toBe(FINGERPRINT)
    expect(getAppPath()).toBe('')
    expect(getAppBasepath()).toBe('/')
    at('/wikis/home')
    expect(getApiBasepath()).toBe('/wikis/')
    expect(getEntityFingerprint()).toBeNull()
    expect(getAppPath()).toBe('/wikis')
    expect(getAppBasepath()).toBe('/wikis/')
  })

  it('routes a direct entity URL from the root and an app path from its segment', () => {
    at(`/${FINGERPRINT}/${POST}`)
    expect(getRouterBasepath()).toBe('/')
    at(`/forums/${FINGERPRINT}/${POST}`)
    expect(getRouterBasepath()).toBe('/forums/')
  })

  it('still prefers the metas when they are present', () => {
    metas({ 'mochi:app': 'wikis', 'mochi:fingerprint': FINGERPRINT })
    at(`/${FINGERPRINT}/home`)
    expect(getApiBasepath()).toBe(`/wikis/${FINGERPRINT}/-/`)
    expect(getRouterBasepath()).toBe(`/wikis/${FINGERPRINT}/`)
  })
})

// The two transforms, on their own. Base '/feed/' is a subpath route, '/' is a
// whole-domain route — both are real configurations.
describe('entity path translation', () => {
  it.each([
    ['/feed/', '/feed/', `/feed/${FINGERPRINT}`],
    ['/feed/' + POST, '/feed/', `/feed/${FINGERPRINT}/${POST}`],
    [`/feed/${FINGERPRINT}/${POST}`, '/feed/', `/feed/${FINGERPRINT}/${POST}`],
    ['/feed/settings', '/feed/', `/feed/${FINGERPRINT}/settings`],
    ['/', '/', `/${FINGERPRINT}`],
    ['/' + POST, '/', `/${FINGERPRINT}/${POST}`],
  ])('browser %s (base %s) -> router %s', (browser, base, router) => {
    expect(entityRouterPath(browser, base, FINGERPRINT)).toBe(router)
  })

  it.each([
    [`/feed/${FINGERPRINT}`, '/feed/', '/feed/'],
    [`/feed/${FINGERPRINT}/${POST}`, '/feed/', '/feed/' + POST],
    [`/feed/${FINGERPRINT}/settings`, '/feed/', '/feed/settings'],
    [`/${FINGERPRINT}/${POST}`, '/', '/' + POST],
  ])('router %s (base %s) -> browser %s', (router, base, browser) => {
    expect(entityBrowserPath(router, base, FINGERPRINT)).toBe(browser)
  })

  it('leaves paths outside the route base alone', () => {
    expect(entityRouterPath('/other/thing', '/feed/', FINGERPRINT)).toBe(
      '/other/thing'
    )
    expect(entityBrowserPath('/other/thing', '/feed/', FINGERPRINT)).toBe(
      '/other/thing'
    )
  })

  it('rewrites only addresses on this site on a domain route', () => {
    metas({ 'mochi:domain': '/' })
    expect(normalizeEntityUrl(`/feeds/${FINGERPRINT}/-/avatar?v=2#top`)).toBe(
      '/-/avatar?v=2#top'
    )
    expect(
      normalizeEntityUrl(
        `${window.location.origin}/feeds/${FINGERPRINT}/-/avatar?v=2`
      )
    ).toBe('/-/avatar?v=2')
    for (const outside of [
      'https://other.example/x/-/anything?y=',
      'https://gitlab.example/uploads/-/system/user/avatar/1/a.png',
      '//other.example/people/abc/-/avatar',
      'data:image/png;base64,AAAA/-/AA',
    ]) {
      expect(normalizeEntityUrl(outside)).toBe(outside)
    }
    metas({ 'mochi:domain': '/feed/' })
    expect(normalizeEntityUrl(`/feeds/${FINGERPRINT}/-/avatar`)).toBe(
      '/feed/-/avatar'
    )
    expect(normalizeEntityUrl('https://other.example/x/-/y')).toBe(
      'https://other.example/x/-/y'
    )
  })

  it('round-trips every browser path', () => {
    for (const path of ['/feed/', '/feed/' + POST, '/feed/settings']) {
      const router = entityRouterPath(path, '/feed/', FINGERPRINT)
      expect(entityBrowserPath(router, '/feed/', FINGERPRINT)).toBe(path)
    }
  })
})

describe('getDomainEntity', () => {
  const ENTITY = 'BUdyspADjGXuCxBNA4Hc7NbHBM6WhhFdnD1XJjzBmBHaYpVrn3'

  it('names the entity a domain route serves', () => {
    metas({
      'mochi:app': 'people',
      'mochi:domain': '/',
      'mochi:entity': ENTITY,
      'mochi:fingerprint': FINGERPRINT,
    })
    expect(getDomainEntity()).toEqual({ id: ENTITY, fingerprint: FINGERPRINT })
  })

  // A host routed to an app answers that app's class actions, as its own
  // path does: it serves no one entity.
  it('names nothing on a domain route to an app', () => {
    metas({ 'mochi:app': 'people', 'mochi:domain': '/' })
    expect(isDomainEntityRouting()).toBe(true)
    expect(getDomainEntity()).toBeNull()
  })

  it('names nothing for an entity addressed by its own path', () => {
    metas({
      'mochi:app': 'people',
      'mochi:entity': ENTITY,
      'mochi:fingerprint': FINGERPRINT,
    })
    expect(getDomainEntity()).toBeNull()
  })

  it("takes the entity from the shell's init in the frame", () => {
    metas({})
    shell.init = {
      inShell: true,
      token: '',
      domain: {
        method: 'entity',
        entity: ENTITY,
        fingerprint: FINGERPRINT,
        class: 'person',
      },
    }
    expect(getDomainEntity()).toEqual({ id: ENTITY, fingerprint: FINGERPRINT })
  })

  it("names nothing for the shell's app route", () => {
    metas({})
    shell.init = {
      inShell: true,
      token: '',
      domain: { method: 'app', entity: '', fingerprint: '', class: '' },
    }
    expect(isDomainEntityRouting()).toBe(true)
    expect(getDomainEntity()).toBeNull()
  })

  it('names nothing in the frame before the shell answers', () => {
    metas({})
    expect(getDomainEntity()).toBeNull()
  })
})

describe('getAppBasepath', () => {
  it('uses the domain route path when the page is entity-routed', () => {
    metas({
      'mochi:app': 'feeds',
      'mochi:domain': '/feed/',
      'mochi:fingerprint': FINGERPRINT,
    })
    at('/feed/')
    expect(getAppBasepath()).toBe('/feed/')
  })

  it('uses the whole-domain route path', () => {
    metas({
      'mochi:app': 'feeds',
      'mochi:domain': '/',
      'mochi:fingerprint': FINGERPRINT,
    })
    at('/')
    expect(getAppBasepath()).toBe('/')
  })

  it('uses the app path on the main site', () => {
    metas({ 'mochi:app': 'feeds' })
    at('/feeds/')
    expect(getAppBasepath()).toBe('/feeds/')
  })

  it('keeps the fingerprint out of the basepath on direct entity routing', () => {
    metas({ 'mochi:app': 'feeds', 'mochi:fingerprint': FINGERPRINT })
    at(`/feeds/${FINGERPRINT}/`)
    expect(getAppBasepath()).toBe('/feeds/')
  })

  it('derives the app path from the URL in the shell, where no meta tags exist', () => {
    metas({})
    at(`/feeds/${FINGERPRINT}/?_shell=1`)
    expect(getAppBasepath()).toBe('/feeds/')
  })
})

describe('createAppHistory', () => {
  it('is not installed on the main site', () => {
    metas({ 'mochi:app': 'feeds' })
    at('/feeds/')
    expect(createAppHistory()).toBeUndefined()
  })

  it('is not installed on direct entity routing', () => {
    metas({ 'mochi:app': 'feeds', 'mochi:fingerprint': FINGERPRINT })
    at(`/feeds/${FINGERPRINT}/`)
    expect(createAppHistory()).toBeUndefined()
  })

  it('is not installed in the shell', () => {
    metas({})
    at('/feeds/?_shell=1')
    expect(createAppHistory()).toBeUndefined()
  })

  it('is not installed on an app domain route, which names no entity', () => {
    metas({ 'mochi:app': 'feeds', 'mochi:domain': '/feeds/' })
    at('/feeds/')
    expect(createAppHistory()).toBeUndefined()
  })

  it.each([
    ['/feed/', `/feed/${FINGERPRINT}`],
    ['/feed/' + POST, `/feed/${FINGERPRINT}/${POST}`],
    [`/feed/${FINGERPRINT}/${POST}`, `/feed/${FINGERPRINT}/${POST}`],
  ])('shows the router %s as %s', (browser, expected) => {
    metas({
      'mochi:app': 'feeds',
      'mochi:domain': '/feed/',
      'mochi:fingerprint': FINGERPRINT,
    })
    at(browser)
    history = createAppHistory()
    expect(history?.location.pathname).toBe(expected)
  })

  it('preserves search and hash', () => {
    metas({
      'mochi:app': 'feeds',
      'mochi:domain': '/feed/',
      'mochi:fingerprint': FINGERPRINT,
    })
    at(`/feed/${POST}?sort=new#comments`)
    history = createAppHistory()
    expect(history?.location.pathname).toBe(`/feed/${FINGERPRINT}/${POST}`)
    expect(history?.location.search).toBe('?sort=new')
    expect(history?.location.hash).toBe('#comments')
  })

  it('writes the short form back to the address bar', () => {
    metas({
      'mochi:app': 'feeds',
      'mochi:domain': '/feed/',
      'mochi:fingerprint': FINGERPRINT,
    })
    at('/feed/')
    history = createAppHistory()
    expect(history?.createHref(`/feed/${FINGERPRINT}/${POST}`)).toBe(
      '/feed/' + POST
    )
    expect(history?.createHref(`/feed/${FINGERPRINT}`)).toBe('/feed/')
    expect(history?.createHref(`/feed/${FINGERPRINT}/${POST}?sort=new`)).toBe(
      '/feed/' + POST + '?sort=new'
    )
  })
})
