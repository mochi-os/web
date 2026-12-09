// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// React, built apart from the app as fixed System.register files.
//
// Every app bundles its own React into its entry chunk, so each release of an
// app renames that chunk and browsers download React again with it. Built on
// its own, from fixed entries, React comes out byte for byte the same
// whichever app builds it and whenever, so its files keep their names from
// one release to the next, and every app names the same files.
//
// A chunk split out of the app's own build (manualChunks) would not do: Rollup
// names its exports from what that app imports, so it differs app to app and
// can change with any release.

import { execFileSync } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

// File name -> the specifier it stands for: every way the apps' code, and the
// packages it bundles, reach React and react-dom.
const ENTRIES = {
  react: 'react',
  'react-dom': 'react-dom',
  'react-dom-client': 'react-dom/client',
  'react-jsx-runtime': 'react/jsx-runtime',
  // What a package built with the React Compiler imports.
  'react-compiler-runtime': 'react/compiler-runtime',
}

const PREFIX = 'mochi-shared-react:'

// Each entry's export names, from React's production build, or null where
// React is not installed where the app is. A React that is there but cannot
// load (react-dom missing beside it, a package it requires missing) is an
// error, reported as Node reports it.
//
// Its development build exports two more (act, captureOwnerStack), and which
// one a require in this process gets depends on NODE_ENV and on what loaded
// React first, so the names are read in a process of their own with NODE_ENV
// production: the same list, and the same files, every build. NODE_PATH goes
// too: pnpm's commands set it to its whole store, where Node would find a
// React that Vite, which does not read it, then cannot.
function exportNames(root) {
  const script = `
const load = require('node:module').createRequire(process.argv[1])
try {
  load.resolve('react')
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error
  process.stdout.write('null')
  process.exit(0)
}
const names = {}
for (const specifier of JSON.parse(process.argv[2])) {
  names[specifier] = Object.keys(load(specifier))
}
process.stdout.write(JSON.stringify(names))`
  const env = { ...process.env, NODE_ENV: 'production' }
  delete env.NODE_PATH
  const output = execFileSync(
    process.execPath,
    [
      '-e',
      script,
      path.join(root, 'package.json'),
      JSON.stringify(Object.values(ENTRIES)),
    ],
    { env, encoding: 'utf8' }
  )
  return JSON.parse(output)
}

/**
 * React's shared files, built from the copy installed where the app is, or
 * null where React is not installed there: { files, names }, files a list of
 * { fileName, code, imports } (imports the files it imports statically) and
 * names each specifier's file.
 */
export async function sharedReact(root) {
  const names = exportNames(root)
  if (!names) return null
  const result = await build({
    root,
    configFile: false,
    logLevel: 'silent',
    mode: 'production',
    publicDir: false,
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    plugins: [
      {
        name: 'mochi-shared-react',
        resolveId(id) {
          return id.startsWith(PREFIX) ? '\0' + id : null
        },
        // The package's module.exports as the default export, as a CommonJS
        // package that requires React reads it, and each of its properties
        // as a named export, as an ES module imports them.
        load(id) {
          if (!id.startsWith('\0' + PREFIX)) return null
          const specifier = id.slice(PREFIX.length + 1)
          const named = names[specifier].filter(
            (name) => name !== 'default' && /^[A-Za-z_$][\w$]*$/.test(name)
          )
          return (
            `import exported from ${JSON.stringify(specifier)}\n` +
            `export default exported\n` +
            `export const { ${named.join(', ')} } = exported\n`
          )
        },
      },
    ],
    build: {
      write: false,
      modulePreload: false,
      reportCompressedSize: false,
      rollupOptions: {
        input: Object.fromEntries(
          Object.entries(ENTRIES).map(([name, specifier]) => [
            name,
            PREFIX + specifier,
          ])
        ),
        preserveEntrySignatures: 'strict',
        output: {
          format: 'system',
          // Hashed as the server expects of a file it may cache for a year.
          entryFileNames: '[name]-[hash].js',
          chunkFileNames: 'react-shared-[hash].js',
        },
      },
    },
  })
  const output = (Array.isArray(result) ? result[0] : result).output
  const files = []
  const named = {}
  for (const chunk of output) {
    if (chunk.type !== 'chunk') continue
    files.push({
      fileName: chunk.fileName,
      code: chunk.code,
      imports: chunk.imports,
    })
    if (chunk.isEntry) named[ENTRIES[chunk.name]] = chunk.fileName
  }
  return { files, names: named }
}

/**
 * Whether an import names React or react-dom, or a path inside either: what
 * an app leaves to the shared files.
 */
export function isReact(id) {
  return /^react(-dom)?(\/|$)/.test(id)
}

/**
 * Whether a module the app's build bundled is React's own code: a file of the
 * react or react-dom package, wherever pnpm keeps it.
 */
export function bundlesReact(id) {
  return /[\\/]node_modules[\\/]react(-dom)?[\\/]/.test(id)
}

// The packages after React that every framed app bundled for itself, each
// whole in a fixed file of its own: file name -> the specifier it stands for.
// The router, the query client, toasts, class merging and Lingui's runtime
// are about 190 KB in every app's first load; shared, the browser keeps one
// copy for all of them. Every app imports each by its bare name only (Lingui's
// macros compile away), so one entry per package covers every import.
//
// Each holds its whole package, where an app's own build kept only what that
// app used: the first app opened downloads about 30 KB more than it did, and
// every app after it downloads none of it.
export const PACKAGES = {
  'tanstack-react-router': '@tanstack/react-router',
  'tanstack-react-query': '@tanstack/react-query',
  sonner: 'sonner',
  'tailwind-merge': 'tailwind-merge',
  'lingui-core': '@lingui/core',
  'lingui-react': '@lingui/react',
  'class-variance-authority': 'class-variance-authority',
  clsx: 'clsx',
  zustand: 'zustand',
  'js-cookie': 'js-cookie',
}

const PACKAGE_PREFIX = 'mochi-shared-package:'

// lib/web's own folder. The packages are built from the copies installed for
// it, never from the app's, so every app and menu build the same bytes and
// name the same files: menu does not install the router at all, and an app
// that pins another version keeps its own (see sharedFor).
const LIBRARY = fileURLToPath(new URL('../..', import.meta.url))

/**
 * The real folder of the package name as Node finds it from a folder, walking
 * up through each node_modules, or null where none has it.
 */
export function packageFolder(from, name) {
  for (let folder = from; ; folder = path.dirname(folder)) {
    const candidate = path.join(folder, 'node_modules', name)
    if (existsSync(candidate)) return realpathSync(candidate)
    if (path.dirname(folder) === folder) return null
  }
}

/**
 * The packages an app built at root takes from the shared files, each name
 * mapped to the folder its shared file is built from: each package installed
 * for lib/web that the app either does not install itself or installs as the
 * very same copy. A package the app holds at another version stays in the
 * app's own bundle, as before, rather than run its code against a version it
 * was not written for. None where React is not installed for the app, as the
 * packages' files import React's. library is for tests.
 */
export function sharedFor(root, library = LIBRARY) {
  const names = new Map()
  if (!packageFolder(root, 'react')) return names
  for (const specifier of Object.values(PACKAGES)) {
    const theirs = packageFolder(library, specifier)
    if (!theirs) continue
    const own = packageFolder(root, specifier)
    if (own === null || own === theirs) names.set(specifier, theirs)
  }
  return names
}

// One build per process: the packages do not change while it runs, and test
// suites build many apps.
const built = new Map()

/**
 * The packages' shared files, built from lib/web's copies, React left to
 * React's own shared files: { files, names } as sharedReact gives them. A
 * package lib/web does not install is left out. library is for tests.
 */
export function sharedPackages(library = LIBRARY) {
  if (!built.has(library)) {
    const result = buildPackages(library)
    built.set(library, result)
    result.catch(() => built.delete(library))
  }
  return built.get(library)
}

async function buildPackages(library) {
  const entries = Object.entries(PACKAGES).filter(([, specifier]) =>
    packageFolder(library, specifier)
  )
  const importer = path.join(library, 'package.json')
  const result = await build({
    root: library,
    configFile: false,
    logLevel: 'silent',
    mode: 'production',
    publicDir: false,
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    plugins: [
      {
        name: 'mochi-shared-packages',
        resolveId(id) {
          return id.startsWith(PACKAGE_PREFIX) ? '\0' + id : null
        },
        // Every named export, and the default where the package has one
        // (js-cookie's), which export * leaves out.
        async load(id) {
          if (!id.startsWith('\0' + PACKAGE_PREFIX)) return null
          const specifier = id.slice(PACKAGE_PREFIX.length + 1)
          const resolved = await this.resolve(specifier, importer)
          if (!resolved) {
            this.error(`${specifier} is not installed for lib/web`)
          }
          const info = await this.load(resolved)
          const quoted = JSON.stringify(specifier)
          return (
            `export * from ${quoted}\n` +
            (info.exports?.includes('default')
              ? `export { default } from ${quoted}\n`
              : '')
          )
        },
      },
    ],
    build: {
      write: false,
      modulePreload: false,
      reportCompressedSize: false,
      rollupOptions: {
        input: Object.fromEntries(
          entries.map(([name, specifier]) => [name, PACKAGE_PREFIX + specifier])
        ),
        external: isReact,
        preserveEntrySignatures: 'strict',
        output: {
          format: 'system',
          entryFileNames: '[name]-[hash].js',
          chunkFileNames: 'packages-shared-[hash].js',
        },
      },
    },
  })
  const output = (Array.isArray(result) ? result[0] : result).output
  const files = []
  const named = {}
  for (const chunk of output) {
    if (chunk.type !== 'chunk') continue
    files.push({
      fileName: chunk.fileName,
      code: chunk.code,
      imports: chunk.imports,
    })
    if (chunk.isEntry) named[PACKAGES[chunk.name]] = chunk.fileName
  }
  return { files, names: named }
}

/**
 * Whether a module an app's build bundled belongs to one of the folders
 * given: a shared package the app should have left to the shared files.
 */
export function bundlesFrom(id, folders) {
  const file = id.replace(/^\0/, '').replace(/\?.*$/, '')
  return folders.some((folder) => file.startsWith(folder + path.sep))
}
