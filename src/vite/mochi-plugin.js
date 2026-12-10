// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Mochi Vite plugin for common index.html transformations and locale filtering.

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { transformWithEsbuild } from 'vite'
import { loader } from './loader.js'
import {
  bundlesFrom,
  bundlesReact,
  isReact,
  sharedFor,
  sharedPackages,
  sharedReact,
} from './shared-react.js'
import { ownName, sharedStyle, split } from './shared-style.js'

// The entry module script and the stylesheets Vite writes into the built page.
const entryScript = /<script type="module"[^>]*\ssrc="([^"]+)"[^>]*><\/script>/
const stylesheet = /<link rel="stylesheet"[^>]*\shref="([^"]+)"[^>]*>\s*/g

/**
 * For each chunk that statically imports others, every chunk it imports,
 * directly or not: [files, imports], files the paths relative to the entry's
 * directory and imports a list of [chunk, [dependencies]] as indices into
 * files. The page carries it, so it is kept small.
 *
 * shared, where the build left React and the common packages to the shared
 * files, is { names, imports }: names each bare name's file, imports each
 * shared file's own static imports, every path in the bundle's terms. A chunk
 * importing React is then taken to import its shared file, so that file is
 * asked for with the chunk rather than once the chunk has been read.
 */
export function manifest(bundle, entry, shared) {
  const names = shared?.names ?? {}
  const imports = new Map(Object.entries(shared?.imports ?? {}))
  for (const item of Object.values(bundle)) {
    if (item.type === 'chunk') {
      imports.set(
        item.fileName,
        item.imports.map((id) => names[id] ?? id)
      )
    }
  }
  const directory = path.posix.dirname(entry)
  const files = []
  const index = new Map()
  const number = (file) => {
    if (!index.has(file)) {
      index.set(file, files.length)
      files.push(path.posix.relative(directory, file))
    }
    return index.get(file)
  }
  const result = []
  for (const name of [...imports.keys()].sort()) {
    const closure = new Set()
    const stack = [...imports.get(name)]
    while (stack.length > 0) {
      const next = stack.pop()
      if (closure.has(next) || next === name) continue
      closure.add(next)
      stack.push(...(imports.get(next) ?? []))
    }
    if (closure.size === 0) continue
    result.push([number(name), [...closure].sort().map(number)])
  }
  return [files, result]
}

// Rollup's external: React, the packages taken from the shared files, and
// whatever the app leaves out itself, as Rollup reads an id, a pattern or a
// list of either, or a function.
function externals(theirs, packages) {
  const ours = (id) => isReact(id) || packages.has(id)
  if (theirs === undefined || theirs === null) return ours
  const listed =
    typeof theirs === 'function'
      ? theirs
      : (id) =>
          [theirs]
            .flat()
            .some((item) =>
              item instanceof RegExp ? item.test(id) : item === id
            )
  return (id, parent, resolved) =>
    ours(id) || Boolean(listed(id, parent, resolved))
}

// Where every app looks for the shared files first: menu's own copy, which
// the shell carries to any app's frame (shell.js), so the browser keeps them
// once for every app. Exported for menu's tests, which hold it, the folder
// menu's build emits into and the shell's rule (SHARED_FILE) to one another.
export const MENU_SHARED = '/menu/assets/shared/'

// Where every framed app looks for its fonts first: menu's own assets folder.
// The fonts come from lib/web's theme, so menu's build writes the same files
// under the same names as every app's, and the shell carries them to any
// app's frame (shell.js, SHARED_FONT). Each app downloaded its own copy of
// the same bytes before: IBM Plex Mono where a page shows monospace text
// (about 15 KB a weight), and Atkinson Hyperlegible for everything under the
// dyslexia font preference (about 35 KB for normal and bold). Text in the
// default system font downloads none.
// Exported for menu's tests, as MENU_SHARED is.
export const MENU_FONTS = '/menu/assets/'

/**
 * The page's inline loader script, in place of the module script that would
 * load the entry. shared, where the build left React external, is { names,
 * files, menu } as loader.js reads it. rooted, as loader.js reads it: the
 * app declares its own assets folder, so its code loads from there.
 */
export async function loaderScript(
  entrySource,
  map,
  styles = [],
  shared,
  rooted = false
) {
  const call = `(${loader.toString()})(${JSON.stringify(map)}, ${JSON.stringify(entrySource)}, ${JSON.stringify(styles)}, ${JSON.stringify(shared ?? null)}, ${JSON.stringify(rooted)})`
  const minified = await transformWithEsbuild(call, 'loader.js', {
    minify: true,
    target: 'es2020',
  })
  return `<script>${minified.code.trim()}</script>`
}

/**
 * app.json's text as plain JSON. Core reads it as JWCC (hujson): JSON with
 * comments and trailing commas. Both go, outside strings.
 */
export function standardJson(text) {
  // The end of the string opening at i, past its closing quote.
  const string = (from, i) => {
    let j = i + 1
    while (j < from.length && from[j] !== '"') j += from[j] === '\\' ? 2 : 1
    return j + 1
  }
  let bare = ''
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') {
      const end = string(text, i)
      bare += text.slice(i, end)
      i = end - 1
    } else if (text.startsWith('//', i)) {
      while (i < text.length && text[i] !== '\n') i++
      bare += '\n'
    } else if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2)
      i = end < 0 ? text.length : end + 1
      bare += ' '
    } else {
      bare += text[i]
    }
  }
  let out = ''
  for (let i = 0; i < bare.length; i++) {
    if (bare[i] === '"') {
      const end = string(bare, i)
      out += bare.slice(i, end)
      i = end - 1
    } else if (bare[i] === ',' && /^\s*[}\]]/.test(bare.slice(i + 1))) {
      // A trailing comma goes.
    } else {
      out += bare[i]
    }
  }
  return out
}

/**
 * Whether app.json (manifest, its text) declares the app's own assets folder
 * as the one the build writes (files, relative to the app's directory): the
 * "assets" action, which core serves to anyone at /<app>/assets/. False for
 * anything else, a manifest that does not read included.
 */
export function rootAssets(manifest, files) {
  try {
    const action = JSON.parse(standardJson(manifest))?.actions?.assets
    return (
      typeof action?.files === 'string' &&
      path.posix.normalize(action.files) === path.posix.normalize(files)
    )
  } catch {
    return false
  }
}

// A src declaration and its list, a url() - which a data URI's ';' may sit
// inside - read whole.
const fontSources = /(^|[{;\s])src:((?:url\([^)]*\)|[^;}])*)/g

/**
 * Drops each font's WOFF copy where its WOFF2 sits beside it. A font face's
 * src list that offers both is served WOFF2 by every browser that can show the
 * pages, so the WOFF was never fetched, yet the fontsource stylesheets the
 * theme imports name both, and every app zip carried 23 of them (0.22 MB). A
 * list with WOFF alone keeps it, as does a WOFF inlined as a data: address,
 * which is no file. A WOFF file left named nowhere in the bundle is removed
 * from it.
 */
// The entries of a src list, split at its own commas: one inside a url(), a
// format() or a quoted string is part of the entry.
function sourceEntries(list) {
  const entries = []
  let depth = 0
  let quote = ''
  let start = 0
  for (let i = 0; i < list.length; i++) {
    const c = list[i]
    if (quote) {
      if (c === quote) quote = ''
    } else if (c === '"' || c === "'") {
      quote = c
    } else if (c === '(') {
      depth++
    } else if (c === ')') {
      depth--
    } else if (c === ',' && depth === 0) {
      entries.push(list.slice(start, i))
      start = i + 1
    }
  }
  entries.push(list.slice(start))
  return entries
}

// An entry's format(), or '' where it names none.
function sourceFormat(entry) {
  return /format\(\s*["']?([\w-]+)["']?\s*\)/.exec(entry)?.[1] ?? ''
}

// An entry's file: its url(), unless that is inlined as a data: address,
// which is no file in the zip.
function sourceFile(entry) {
  const url = /url\(\s*["']?([^"')]*)/.exec(entry)?.[1] ?? ''
  return url && !url.startsWith('data:') ? url : ''
}

export function woffDrop(bundle) {
  const dropped = new Set()
  for (const item of Object.values(bundle)) {
    if (item.type !== 'asset' || !item.fileName.endsWith('.css')) continue
    const css = String(item.source)
    item.source = css.replace(fontSources, (declaration, before, list) => {
      const entries = sourceEntries(list)
      if (!entries.some((entry) => sourceFormat(entry) === 'woff2')) {
        return declaration
      }
      // Only a WOFF file goes; every other entry - local(), a url() naming
      // no format, one inlined - stays as it was written.
      const woff = (entry) =>
        sourceFormat(entry) === 'woff' && sourceFile(entry) !== ''
      const kept = entries.filter((entry) => !woff(entry))
      if (kept.length === entries.length) return declaration
      for (const entry of entries) {
        if (!woff(entry)) continue
        // By its file name, which the build hashes: the URL is relative to
        // the stylesheet under base './', and absolute under an app's own.
        dropped.add(path.posix.basename(sourceFile(entry).split(/[?#]/)[0]))
      }
      return before + 'src:' + kept.join(',')
    })
  }
  for (const name of dropped) {
    const file = Object.keys(bundle).find(
      (key) => path.posix.basename(key) === name
    )
    if (!file) continue
    const named = Object.values(bundle).some((item) => {
      if (item.fileName === file) return false
      const text = item.type === 'chunk' ? item.code : item.source
      return typeof text === 'string' && text.includes(name)
    })
    if (!named) delete bundle[file]
  }
}

/**
 * @param {Object} options
 * @param {boolean} [options.frame] Whether the app's pages load in the
 *   shell's frame (default true). Its bundle is then built as System.register
 *   modules and loaded by the inline loader, which fetches it through the
 *   shell (see loader.js). The menu, which is the shell page itself, and the
 *   sign-in page, which never loads in the frame, keep native modules.
 * @param {boolean} [options.shared] Whether the build emits React, and the
 *   common packages after it, as fixed files in its assets' shared/ folder
 *   (see shared-react.js). A framed app then takes them from those files
 *   rather than bundling them, from menu's copy where that is the same
 *   bytes; default true, and false bundles them into the app, as before. A
 *   page that never loads in the frame only hosts them for the apps: the menu
 *   does, with true; default false.
 */
export function mochiPlugin(options = {}) {
  // BUILD_LOCALES=en builds only the `en` catalog; other locales resolve to an
  // empty stub module so Rollup never parses them. Unset builds every locale.
  const onlyEn = process.env.BUILD_LOCALES === 'en'
  const STUB_ID = '\0mochi-empty-locale'
  const frame = options.frame !== false
  const shared = frame ? options.shared !== false : options.shared === true
  let building = false
  let emitting = false
  let root = ''
  let assetsDir = 'assets'
  let rooted = false // the app declares the assets folder this build writes
  let react = null // Promise of the shared files, React's and the packages', or of null
  let failed = false // whether that promise rejected
  let style = null // Promise of the shared stylesheet, or of null
  let sharing = null // the shared stylesheet, where this app's page takes it
  let cut = null // the app's own sheet once cut: { from, to, css }
  let packages = new Map() // the packages this app takes from them -> folder

  // The shared files in the bundle's terms: each bare name's file and each
  // file's own imports, under the assets' shared/ folder.
  const inBundle = (file) => path.posix.join(assetsDir, 'shared', file)
  function bundled(built) {
    const names = {}
    for (const [name, file] of Object.entries(built.names)) {
      names[name] = inBundle(file)
    }
    // A package's file imports React by its bare name.
    const imports = {}
    for (const file of built.files) {
      imports[inBundle(file.fileName)] = file.imports.map(
        (id) => names[id] ?? inBundle(id)
      )
    }
    return { names, imports }
  }

  return {
    name: 'mochi',
    enforce: 'pre',
    config(_config, environment) {
      building = frame && environment.command === 'build'
      emitting = shared && environment.command === 'build'
      if (!building) return null
      return {
        build: {
          // No modulepreload links or polyfill: they would fetch the chunks
          // as native modules, outside the loader and the shell's cache.
          modulePreload: false,
          // One stylesheet the loader puts in place before the app runs,
          // rather than styles each chunk injects as it executes: a page
          // painted unstyled until its code had loaded.
          cssCodeSplit: false,
          rollupOptions: { output: { format: 'system' } },
        },
      }
    },
    // React comes from the shared files, as each chunk imports it. Set on
    // Rollup's own options, where the app's external is already in place to
    // keep: config() would have Vite replace an app's function with this one,
    // or put it in an app's list, where Rollup takes a function for an id.
    options(rollup) {
      if (!building || !shared) return null
      return { ...rollup, external: externals(rollup.external, packages) }
    },
    configResolved(config) {
      root = config.root
      assetsDir = config.build.assetsDir
      packages = building && shared ? sharedFor(root) : new Map()
      // app.json sits in the app's directory, the web root's parent, as the
      // apps are laid out. Without one the page keeps resolving its code
      // against its own base.
      const app = path.dirname(root)
      const written = path.resolve(root, config.build.outDir, assetsDir)
      try {
        rooted = rootAssets(
          readFileSync(path.join(app, 'app.json'), 'utf8'),
          path.relative(app, written).split(path.sep).join('/')
        )
      } catch {
        rooted = false
      }
    },
    // Built while the app is, and once per run of the build.
    buildStart() {
      // Built again only after a failure: in watch mode a passing failure
      // would otherwise fail every rebuild after it.
      if (!emitting || (react && !failed)) return
      failed = false
      // The packages need React's files, so they come only where React does.
      react = sharedReact(root).then(async (own) => {
        if (!own) return null
        const common = await sharedPackages()
        return {
          files: [...own.files, ...common.files],
          names: { ...own.names, ...common.names },
        }
      })
      // Awaited in generateBundle; this keeps a failure from being reported
      // as unhandled before then.
      react.catch(() => {
        failed = true
      })
      // The stylesheet's part every app shares, built once per run as the
      // files above are. Its failure is reported in generateBundle.
      sharing = null
      cut = null
      style = sharedStyle(root)
      style.catch(() => {})
    },
    resolveId(source) {
      if (!onlyEn) return null
      const m = /(?:^|\/)locales\/([^/]+)\/messages\.po$/.exec(source)
      if (m && m[1] !== 'en') return STUB_ID
      return null
    },
    load(id) {
      if (id === STUB_ID) return 'export const messages = {}'
      return null
    },
    // After every other plugin's: the stylesheet is emitted by Vite's own
    // CSS plugin in this same hook, and is not in the bundle before it.
    generateBundle: {
      order: 'post',
      async handler(_options, bundle) {
        // The app's sheet, cut in transformIndexHtml (which runs before this),
        // under its own name, before the WOFF entries go from it too.
        if (cut) {
          delete bundle[cut.from]
          this.emitFile({ type: 'asset', fileName: cut.to, source: cut.css })
        }
        woffDrop(bundle)
        const built = react && (await react)
        if (building && shared) {
          const folders = [...packages.values()]
          for (const item of Object.values(bundle)) {
            if (item.type !== 'chunk') continue
            // A name with no shared file would be asked for beside the chunk
            // as a file of its own, which is not there.
            for (const id of [...item.imports, ...item.dynamicImports]) {
              if ((isReact(id) || packages.has(id)) && !built?.names[id]) {
                this.error(
                  built
                    ? `${item.fileName} imports ${id}, which has no shared file`
                    : `${item.fileName} imports ${id}, but React is not installed ` +
                        `where the app is (${root}): add react and react-dom to its ` +
                        `package.json, or build with mochiPlugin({ shared: false })`
                )
              }
            }
            // A second React on the page breaks every hook, and a second
            // router or query client is not the one the app's providers set.
            const own = item.moduleIds.find(
              (id) => bundlesReact(id) || bundlesFrom(id, folders)
            )
            if (own) {
              // The file, without Rollup's marks for a module it made.
              const file = own.replace(/^\0/, '').replace(/\?.*$/, '')
              this.error(
                `${item.fileName} bundles ${file}, which the shared files hold`
              )
            }
          }
        }
        for (const file of built?.files ?? []) {
          this.emitFile({
            type: 'asset',
            fileName: inBundle(file.fileName),
            source: file.code,
          })
        }
        // Menu hosts the shared stylesheet for every app; an app carries its
        // own copy only when its page takes it (transformIndexHtml, which
        // runs before this).
        const sheet = style && (await style)
        if (sheet && (building ? sharing === sheet : emitting)) {
          this.emitFile({
            type: 'asset',
            fileName: inBundle(sheet.fileName),
            source: sheet.code,
          })
        }
      },
    },
    transformIndexHtml: {
      order: 'post',
      async handler(html, context) {
        if (!building || !context.bundle || !context.chunk) return html
        const found = entryScript.exec(html)
        if (!found) {
          throw new Error(
            'mochi: the built page has no entry module script to replace'
          )
        }
        const styles = [...html.matchAll(stylesheet)].map((match) => match[1])
        const built = react && (await react)
        const files = built ? bundled(built) : undefined
        const directory = path.posix.dirname(context.chunk.fileName)
        const relative = (file) => path.posix.relative(directory, file)
        const digest = (bytes) =>
          createHash('sha256').update(bytes).digest('base64')
        let page
        if (built) {
          page = { names: {}, files: {}, menu: MENU_SHARED }
          for (const [name, file] of Object.entries(files.names)) {
            page.names[name] = relative(file)
          }
          for (const file of built.files) {
            page.files[relative(inBundle(file.fileName))] = digest(file.code)
          }
        }
        // The fonts, by the same rule: menu's copy where its bytes are this
        // build's. Not tied to React's files, which an app can be built
        // without; only to taking from menu at all.
        if (shared) {
          const fonts = {}
          for (const item of Object.values(context.bundle)) {
            if (item.type === 'asset' && item.fileName.endsWith('.woff2')) {
              fonts[relative(item.fileName)] = digest(item.source)
            }
          }
          if (Object.keys(fonts).length > 0) {
            page = page ?? { names: {}, files: {}, menu: MENU_SHARED }
            page.fonts = { menu: MENU_FONTS, files: fonts }
          }
        }
        // The shared stylesheet before the app's own, which keeps only what
        // the shared one does not hold, where split() shows the two style
        // the app as its whole sheet did. The cut gets a name of its own
        // (ownName); generateBundle swaps it in for the whole.
        const sheet = shared && style && (await style)
        if (sheet && styles.length === 1) {
          const own = Object.values(context.bundle).find(
            (item) =>
              item.type === 'asset' &&
              path.posix.basename(item.fileName) ===
                path.posix.basename(styles[0])
          )
          const result = own && split(String(own.source), sheet.code)
          if (result?.css != null) {
            const to = path.posix.join(
              path.posix.dirname(own.fileName),
              ownName(path.posix.basename(own.fileName), result.css)
            )
            cut = { from: own.fileName, to, css: result.css }
            sharing = sheet
            styles[0] =
              path.posix.dirname(styles[0]) + '/' + path.posix.basename(to)
            styles.unshift(
              path.posix.dirname(styles[0]) + '/shared/' + sheet.fileName
            )
            page = page ?? { names: {}, files: {}, menu: MENU_SHARED }
            page.files[relative(inBundle(sheet.fileName))] = digest(sheet.code)
          } else {
            console.warn(
              `mochi: ${path.basename(path.dirname(root))} keeps its whole ` +
                `stylesheet: ${result?.reason ?? 'no stylesheet found'}`
            )
          }
        }
        const script = await loaderScript(
          found[1],
          manifest(context.bundle, context.chunk.fileName, files),
          styles,
          page,
          rooted
        )
        return html.replace(stylesheet, '').replace(found[0], () => script)
      },
    },
  }
}
