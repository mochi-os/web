// @vitest-environment node
// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// The shared stylesheet in a real build: Tailwind over lib/web, as every app's
// index.css has it, plus a class of the app's own.

import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import { build } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mochiPlugin } from './mochi-plugin.js'
import { ownName, sharedSource } from './shared-style.js'

// lib/web installs Tailwind's Vite plugin but not Tailwind itself, which each
// app installs: the one the plugin runs with is linked in, as an app has it.
const TAILWIND = path.dirname(
  createRequire(
    createRequire(import.meta.url).resolve('@tailwindcss/vite')
  ).resolve('tailwindcss/package.json')
)

// The app's own class, which lib/web's source does not hold. In pieces:
// Tailwind scans this file with the rest of lib/web, and the whole name here
// would put the class in every app's shared sheet.
const OWN = ['bg', '[#123456]'].join('-')

let root = ''
let split = ''
let whole = ''

// The built page's stylesheets, in the order the loader is given them.
function styles(dist: string): string[] {
  const html = readFileSync(path.join(dist, 'index.html'), 'utf8')
  const found = /,(\["[^\]]*\.css"\]),/.exec(html)
  expect(found).not.toBeNull()
  return JSON.parse(found![1])
}

beforeAll(async () => {
  root = mkdtempSync(path.join(tmpdir(), 'mochi-shared-style-'))
  const modules = path.join(root, 'node_modules')
  mkdirSync(modules)
  symlinkSync(realpathSync(TAILWIND), path.join(modules, 'tailwindcss'), 'dir')
  // tw-animate-css's place: every app installs it, lib/web does not, and
  // the sheet only needs it there to import.
  const animate = path.join(modules, 'tw-animate-css')
  mkdirSync(animate)
  writeFileSync(
    path.join(animate, 'package.json'),
    JSON.stringify({
      name: 'tw-animate-css',
      style: 'index.css',
      exports: { '.': { style: './index.css' } },
    })
  )
  writeFileSync(path.join(animate, 'index.css'), '')
  mkdirSync(path.join(root, 'src'))
  writeFileSync(
    path.join(root, 'index.html'),
    `<!doctype html><html><head><meta charset="UTF-8" />
<script type="module" src="/src/main.js"></script>
</head><body><div id="root"></div></body></html>`
  )
  writeFileSync(path.join(root, 'src/main.js'), `import './index.css'\n`)
  writeFileSync(
    path.join(root, 'src/index.css'),
    sharedSource() + `@source inline(${JSON.stringify(OWN)});\n`
  )
  const bundle = async (out: string, shared: boolean) => {
    await build({
      root,
      configFile: false,
      logLevel: 'silent',
      base: './',
      plugins: [tailwindcss(), mochiPlugin({ shared })],
      build: { outDir: out, emptyOutDir: true, cssCodeSplit: false },
    })
    return out
  }
  split = await bundle(path.join(root, 'split'), true)
  whole = await bundle(path.join(root, 'whole'), false)
}, 180000)

afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true })
})

describe('mochiPlugin: the shared stylesheet in a built app', () => {
  it('puts the shared sheet first, carried by digest, then the app’s own', () => {
    const [first, own] = styles(split)
    expect(first).toMatch(/^\.\/assets\/shared\/theme-[\w-]{8}\.css$/)
    expect(own).toMatch(/^\.\/assets\/style-[\w-]{8}\.css$/)
    const shared = readFileSync(path.join(split, first))
    const digest = createHash('sha256').update(shared).digest('base64')
    const html = readFileSync(path.join(split, 'index.html'), 'utf8')
    // Listed beside the app's code, as the loader reads the shared files.
    expect(html).toContain(
      JSON.stringify(first.replace('./assets/', '')) +
        ':' +
        JSON.stringify(digest)
    )
    // The app's own class is in its own sheet, not the shared one.
    const mine = readFileSync(path.join(split, own), 'utf8')
    expect(mine).toContain('#123456')
    expect(shared.toString()).not.toContain('#123456')
  })

  it('never serves the cut sheet under the whole sheet’s name', () => {
    const [wholeName] = styles(whole)
    const [, ownSheet] = styles(split)
    // THE POINT: a browser keeps a hashed file a year by its name. Were the
    // cut under the whole's name, a build that keeps the whole sheet again
    // would reach a browser holding the cut, and its app would lose every
    // shared rule.
    expect(ownSheet).not.toBe(wholeName)
    expect(existsSync(path.join(split, wholeName))).toBe(false)
    expect(existsSync(path.join(split, ownSheet))).toBe(true)
    // And the whole build is the whole sheet, under its own name.
    expect(styles(whole)).toHaveLength(1)
    const wholeText = readFileSync(path.join(whole, wholeName), 'utf8')
    expect(wholeText.length).toBeGreaterThan(
      readFileSync(path.join(split, ownSheet), 'utf8').length
    )
  })
})

describe('ownName', () => {
  it('takes the hash from the text, keeping the name around it', () => {
    const a = ownName('style-4bZUOuLe.css', '.a{color:red}')
    expect(a).toMatch(/^style-[\w-]{8}\.css$/)
    expect(a).not.toBe('style-4bZUOuLe.css')
    expect(ownName('style-4bZUOuLe.css', '.a{color:red}')).toBe(a)
    expect(ownName('style-4bZUOuLe.css', '.b{color:red}')).not.toBe(a)
    expect(ownName('style.css', '.a{color:red}')).toBe(a)
  })
})
