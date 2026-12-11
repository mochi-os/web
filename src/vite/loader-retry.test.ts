// @vitest-environment node
// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// A chunk that failed to arrive is asked for again by the next import(). Code
// that loads on first use (the image zoom, the map, the create form) forgets a
// failed load so the next open retries, and that retry only reaches the
// network if the loader has forgotten the failure too. Before this, the loader
// answered every later import() with the first failure until a reload.

import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { build } from 'vite'
import { beforeAll, describe, expect, it } from 'vitest'
import { mochiPlugin } from './mochi-plugin.js'

type Window = Record<string, unknown> & { close: () => void }
const { JSDOM, ResourceLoader } = createRequire(import.meta.url)('jsdom') as {
  JSDOM: new (
    html: string,
    options: Record<string, unknown>
  ) => {
    window: Window
  }
  ResourceLoader: new () => object
}

const ORIGIN = 'http://mochi.test'

// Each import is tried in turn. dep.js is a chunk of its own that withdep.js
// imports statically; throws.js loads but throws as it runs. both.js imports
// mid.js and b.js, and mid.js imports c.js, each a chunk of its own: when b
// and c fail together, mid arrives but cannot link, and both.js fails on b
// before it ever links mid. deep.js imports upper.js and side.js, upper.js
// imports lower.js and lower.js imports leaf.js: the build lists leaf in
// deep.js but not in upper.js, so a failed leaf leaves upper linked to lower.
const SOURCES: Record<string, string> = {
  'index.html': `<!doctype html><html><head><meta charset="UTF-8" /><script type="module" src="/src/main.js"></script></head><body></body></html>`,
  'src/main.js': `
const go = (load) => load().then((m) => 'ok:' + m.v, (e) => 'fail:' + (e && e.message))
const lazy = () => import('./lazy.js')
const withdep = () => import('./withdep.js')
const throws = () => import('./throws.js')
const both = () => import('./both.js')
const deep = () => import('./deep.js')
;(async () => {
  const r = {}
  r.lazy1 = await go(lazy)
  r.lazy2 = await go(lazy)
  r.dep1 = await go(withdep)
  r.dep2 = await go(withdep)
  r.throws1 = await go(throws)
  r.throws2 = await go(throws)
  r.both1 = await go(both)
  r.both2 = await go(both)
  r.deep1 = await go(deep)
  r.deep2 = await go(deep)
  window.__result = r
})()
`,
  'src/lazy.js': `window.__lazyRuns = (window.__lazyRuns || 0) + 1\nexport const v = 'lazy'\n`,
  'src/withdep.js': `import { d } from './dep.js'\nexport const v = 'with ' + d\n`,
  'src/dep.js': `window.__depRuns = (window.__depRuns || 0) + 1\nexport const d = 'dep'\n`,
  'src/throws.js': `window.__throwRuns = (window.__throwRuns || 0) + 1\nthrow new Error('boom')\nexport const v = 'never'\n`,
  'src/both.js': `import { m } from './mid.js'\nimport { b } from './b.js'\nexport const v = m + '+' + b\n`,
  'src/mid.js': `import { c } from './c.js'\nwindow.__midRuns = (window.__midRuns || 0) + 1\nexport const m = 'mid' + c\n`,
  'src/b.js': `export const b = 'b'\n`,
  'src/c.js': `window.__cRuns = (window.__cRuns || 0) + 1\nexport const c = 'c'\n`,
  'src/deep.js': `import { u } from './upper.js'\nimport { s } from './side.js'\nexport const v = u + '+' + s\n`,
  'src/upper.js': `import { l } from './lower.js'\nwindow.__upperRuns = (window.__upperRuns || 0) + 1\nexport const u = 'u' + l\n`,
  'src/lower.js': `import { f } from './leaf.js'\nwindow.__lowerRuns = (window.__lowerRuns || 0) + 1\nexport const l = 'l' + f\n`,
  'src/leaf.js': `window.__leafRuns = (window.__leafRuns || 0) + 1\nexport const f = 'f'\n`,
  'src/side.js': `export const s = 's'\n`,
}

// The chunks whose first request fails, natively and through the shell
const FAIL_ONCE = ['lazy', 'dep', 'b', 'c', 'leaf']

let output = ''

beforeAll(async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'mochi-loader-retry-'))
  for (const [name, text] of Object.entries(SOURCES)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
    writeFileSync(path.join(root, name), text)
  }
  output = path.join(root, 'dist')
  await build({
    root,
    configFile: false,
    logLevel: 'silent',
    base: './',
    plugins: [mochiPlugin({ frame: true })],
    build: {
      outDir: output,
      emptyOutDir: true,
      target: 'es2022',
      minify: false,
      rollupOptions: {
        output: {
          manualChunks: (id: string) => {
            for (const name of [
              'dep',
              'mid',
              'b',
              'c',
              'upper',
              'lower',
              'leaf',
              'side',
            ])
              if (id.endsWith('/src/' + name + '.js')) return name
            return undefined
          },
        },
      },
    },
  })
}, 60000)

async function until(test: () => unknown) {
  for (let i = 0; i < 400; i++) {
    if (test()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('timed out waiting for the app')
}

const chunk = (name: string) => new RegExp('/assets/' + name + '-[\\w-]+\\.js$')

// How many of urls are the chunk name
const count = (urls: string[], name: string) =>
  urls.filter((url) => chunk(name).test(new URL(url).pathname)).length

// The first time url is one of the FAIL_ONCE chunks, by the record in failed
function failsNow(url: string, failed: Set<string>) {
  const name = FAIL_ONCE.find((name) => chunk(name).test(new URL(url).pathname))
  if (!name || failed.has(name)) return false
  failed.add(name)
  return true
}

function bytes(pathname: string) {
  return readFileSync(path.join(output, pathname.replace(/^\/app\//, '')))
}

// Serves the built app, failing the first request for each FAIL_ONCE chunk,
// as a dropped connection would. framed puts the page in a frame the shell
// named mochi:bridge, its scripts carried by a shell that answers 503 the
// first time it is asked for each FAIL_ONCE chunk, as shell.js's handleFetch
// passes on a failed response.
function serve(framed: boolean) {
  const page = readFileSync(path.join(output, 'index.html'), 'utf8')
  const asked: string[] = [] // native requests
  const carried: string[] = [] // asks of the shell
  const failedNative = new Set<string>()
  const failedShell = new Set<string>()
  class Loader extends ResourceLoader {
    fetch(url: string) {
      asked.push(url)
      const { pathname } = new URL(url)
      if (failsNow(url, failedNative))
        return Promise.reject(new Error('dropped ' + url))
      const body = Promise.resolve(
        pathname.startsWith('/app/assets/')
          ? bytes(pathname)
          : Buffer.from(
              page.replace(
                '<head>',
                `<head><script>window.name = 'mochi:bridge'; window.TextDecoder = parent.TextDecoder</script>`
              )
            )
      ) as Promise<Buffer> & { abort: () => void }
      body.abort = () => {}
      return body
    }
  }
  const dom = new JSDOM(
    framed
      ? `<!doctype html><html><body><iframe src="${ORIGIN}/app/"></iframe></body></html>`
      : page,
    {
      url: framed ? ORIGIN + '/' : ORIGIN + '/app/',
      runScripts: 'dangerously',
      resources: new Loader(),
      beforeParse(window: Window) {
        window.TextDecoder = TextDecoder
      },
    }
  )
  const app = () =>
    framed
      ? ((dom.window.document as unknown as Document).querySelector('iframe')
          ?.contentWindow as unknown as Window)
      : dom.window
  if (framed) {
    ;(dom.window as unknown as EventTarget).addEventListener(
      'message',
      (event) => {
        const data = (event as MessageEvent).data as Record<string, unknown>
        if (data?.type !== 'fetch') return
        const url = String(data.url)
        carried.push(url)
        // jsdom's postMessage sets neither source nor origin, which the
        // loader checks, so the answer is dispatched as a browser would.
        const frame = app() as unknown as EventTarget & {
          MessageEvent: typeof MessageEvent
        }
        const reply = (message: Record<string, unknown>) =>
          setTimeout(() =>
            frame.dispatchEvent(
              new frame.MessageEvent('message', {
                data: { type: 'fetch.result', id: data.id, ...message },
                origin: ORIGIN,
                source: dom.window as unknown as MessageEventSource,
              })
            )
          )
        const { pathname } = new URL(url)
        if (!pathname.startsWith('/app/assets/')) {
          reply({ refused: true })
          return
        }
        if (failsNow(url, failedShell)) {
          reply({ status: 503, headers: [], body: new ArrayBuffer(0) })
          return
        }
        const body = bytes(pathname)
        reply({
          status: 200,
          headers: [['content-type', 'text/javascript; charset=utf-8']],
          body: body.buffer.slice(
            body.byteOffset,
            body.byteOffset + body.length
          ),
        })
      }
    )
  }
  return { dom, app, asked, carried }
}

describe('loader: a chunk that failed to arrive', () => {
  it('is asked for again by the next import, and a chunk that ran is kept', async () => {
    // The build made dep.js a chunk of its own, or the test proves nothing
    const page = readFileSync(path.join(output, 'index.html'), 'utf8')
    expect(page).toMatch(/dep-[\w-]+\.js/)

    const site = serve(false)
    try {
      await until(() => site.app().__result)
      const result = site.app().__result as Record<string, string>
      const asks = (name: string) => count(site.asked, name)

      // A chunk that failed: the next import fetches it again and runs it
      expect(result.lazy1).toMatch(/^fail:/)
      expect(result.lazy2).toBe('ok:lazy')
      expect(asks('lazy')).toBe(2)

      // A chunk whose static dependency failed: both are fetched again, and
      // the dependency runs once in all
      expect(result.dep1).toMatch(/^fail:/)
      expect(result.dep2).toBe('ok:with dep')
      expect(asks('dep')).toBe(2)
      expect(site.app().__depRuns).toBe(1)

      // A chunk that arrived and threw as it ran keeps its error: it is not
      // fetched or run again
      expect(result.throws1).toBe('fail:boom')
      expect(result.throws2).toBe('fail:boom')
      expect(asks('throws')).toBe(1)
      expect(site.app().__throwRuns).toBe(1)
    } finally {
      site.dom.window.close()
    }
  })

  // THE POINT: mid arrived, but its own dependency c did not, and both.js
  // failed on b before linking mid. Kept, mid answered the second import with
  // c's old failure without asking for c again, and only a third worked.
  it('is asked for again when another chunk failed first, from one retry', async () => {
    const site = serve(false)
    try {
      await until(() => site.app().__result)
      const result = site.app().__result as Record<string, string>
      const asks = (name: string) => count(site.asked, name)

      expect(result.both1).toMatch(/^fail:/)
      expect(result.both2).toBe('ok:midc+b')
      expect(asks('b')).toBe(2)
      expect(asks('c')).toBe(2)
      // Each ran once in all
      expect(site.app().__midRuns).toBe(1)
      expect(site.app().__cRuns).toBe(1)
    } finally {
      site.dom.window.close()
    }
  })

  // THE POINT: leaf failed, which dropped lower, while upper had already
  // linked to it. Kept, upper ran on the next import against lower's empty
  // exports ('uundefined+s') and lower never ran at all.
  it('runs every chunk of a deeper chain on the retry, each once', async () => {
    // The build left leaf out of upper's own imports, or the test proves
    // nothing
    const imports = (name: string) => {
      const file = readdirSync(path.join(output, 'assets')).find((file) =>
        chunk(name).test('/assets/' + file)
      )
      return readFileSync(
        path.join(output, 'assets', String(file)),
        'utf8'
      ).match(/System\.register\(\[[^\]]*\]/)?.[0]
    }
    expect(imports('upper')).toMatch(/lower-/)
    expect(imports('upper')).not.toMatch(/leaf-/)

    const site = serve(false)
    try {
      await until(() => site.app().__result)
      const result = site.app().__result as Record<string, string>

      expect(result.deep1).toMatch(/^fail:/)
      expect(result.deep2).toBe('ok:ulf+s')
      expect(count(site.asked, 'leaf')).toBe(2)
      expect(site.app().__upperRuns).toBe(1)
      expect(site.app().__lowerRuns).toBe(1)
      expect(site.app().__leafRuns).toBe(1)
    } finally {
      site.dom.window.close()
    }
  })

  // Inside the shell, a failed chunk's text is asked of the shell again, so
  // the retry is served from the top window's cache like the first try,
  // rather than downloaded again by the frame, which caches nothing.
  it('is asked of the shell again in its frame', async () => {
    const site = serve(true)
    try {
      await until(() => site.app()?.__result)
      const result = site.app().__result as Record<string, string>
      const shell = (name: string) => count(site.carried, name)
      const native = (name: string) => count(site.asked, name)

      // The shell carried the app: its frame was named and asked
      expect(shell('index')).toBe(1)
      expect(native('index')).toBe(0)

      // The shell answered 503 and the frame's own request failed too: the
      // next import asks the shell again, and the shell serves it
      expect(result.lazy1).toMatch(/^fail:/)
      expect(result.lazy2).toBe('ok:lazy')
      expect(shell('lazy')).toBe(2)
      expect(native('lazy')).toBe(1)
      expect(site.app().__lazyRuns).toBe(1)

      expect(result.dep2).toBe('ok:with dep')
      expect(site.app().__depRuns).toBe(1)

      expect(result.both1).toMatch(/^fail:/)
      expect(result.both2).toBe('ok:midc+b')
      expect(site.app().__midRuns).toBe(1)
      expect(site.app().__cRuns).toBe(1)

      expect(result.deep1).toMatch(/^fail:/)
      expect(result.deep2).toBe('ok:ulf+s')
      expect(site.app().__upperRuns).toBe(1)
      expect(site.app().__lowerRuns).toBe(1)
      expect(site.app().__leafRuns).toBe(1)
    } finally {
      site.dom.window.close()
    }
  })
})
