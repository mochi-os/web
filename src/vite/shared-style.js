// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// The stylesheet every framed app shares: what Tailwind writes for lib/web's
// own source and theme, built apart from the app, and the app's own sheet cut
// down to what that one does not hold.
//
// Every app's sheet scans all of lib/web and imports its theme, so 75 to 100%
// of it is the same in every app, and each app downloaded its own copy, about
// 27 KB gzip, before it could paint. Built on its own, from lib/web alone, the
// shared part comes out the same bytes in every app and in menu, and the
// browser keeps menu's copy for all of them (loader.js, the shared files).
//
// Cutting a sheet in two moves rules. Tailwind's utilities all weigh the
// same, so where two set one property on one element the later in the sheet
// wins, and every rule left in the app's own sheet now comes after every
// shared one. split() keeps each such contest as it was: the app's sheet also
// carries every shared rule that came after one of the app's own and sets a
// property of the same family, and again for those, until nothing is added.
// The result is checked against the whole sheet before it is used; anything
// it cannot prove the same, the app keeps its whole sheet for.
//
// lib/web's base.css is left out: market, menu, repos and staff do not import
// it and carry base rules of their own, which the shared sheet must not
// change. So are the fonts, which stay in each app's sheet beside the font
// files they name (mochi-plugin.js, MENU_FONTS).

import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import { build } from 'vite'
import { packageFolder } from './shared-react.js'

const LIBRARY = fileURLToPath(new URL('../..', import.meta.url))

// The shared sheet's source, as an app's own index.css writes it, without
// base.css's base rules and without the app's own. base.css's utilities come
// in from their own file: left out, each would stay in every app's sheet,
// and container, near the start of the utilities, would draw every margin
// and padding utility after it back in with it. source(none): Tailwind scans
// lib/web alone, never the app the build runs in. Exported for tests, which
// build an app from the same source.
export function sharedSource(library = LIBRARY) {
  const styles = path.join(library, 'src/styles')
  return [
    `@import 'tailwindcss' source(none);`,
    `@import 'tw-animate-css';`,
    `@import ${JSON.stringify(path.join(styles, 'theme.css'))};`,
    `@import ${JSON.stringify(path.join(styles, 'utilities.css'))};`,
    `@source ${JSON.stringify(path.join(library, 'src') + '/**/*.{ts,tsx}')};`,
    `@custom-variant dark (&:is(.dark *));`,
    '',
  ].join('\n')
}

// Where the entry is said to sit, in the app's own folder, so Tailwind finds
// the tailwindcss and tw-animate-css the app itself builds with. Never written.
const ENTRY = 'mochi-shared-style.css'

// One build per Tailwind install: test suites and menu build several apps.
const built = new Map()

/**
 * The shared sheet for an app built at root: { fileName, code }, or null
 * where the app does not install Tailwind (it has no sheet to share).
 * library is for tests.
 */
export function sharedStyle(root, library = LIBRARY) {
  const tailwind = packageFolder(root, 'tailwindcss')
  const animate = packageFolder(root, 'tw-animate-css')
  if (!tailwind || !animate) return Promise.resolve(null)
  const key = [tailwind, animate, library].join('\n')
  if (!built.has(key)) {
    const result = buildStyle(root, library)
    built.set(key, result)
    result.catch(() => built.delete(key))
  }
  return built.get(key)
}

async function buildStyle(root, library) {
  const entry = path.join(root, ENTRY)
  const result = await build({
    root,
    configFile: false,
    logLevel: 'silent',
    mode: 'production',
    publicDir: false,
    base: './',
    plugins: [
      {
        name: 'mochi-shared-style',
        enforce: 'pre',
        resolveId(id) {
          return id === entry ? entry : null
        },
        load(id) {
          return id === entry ? sharedSource(library) : null
        },
      },
      tailwindcss(),
    ],
    build: {
      write: false,
      modulePreload: false,
      reportCompressedSize: false,
      assetsInlineLimit: 0,
      rollupOptions: { input: entry },
    },
  })
  const output = (Array.isArray(result) ? result[0] : result).output
  const sheet = output.find(
    (item) => item.type === 'asset' && item.fileName.endsWith('.css')
  )
  if (!sheet) throw new Error('mochi: the shared stylesheet built empty')
  const leaves = parse(String(sheet.source))
  if (!leaves) throw new Error('mochi: the shared stylesheet does not parse')
  const kept = leaves.filter((leaf) => leaf.kind !== '@font-face')
  const code = write(kept)
  // Every address in a sheet is relative to where it sits, and this one sits
  // in menu's folder as well as the app's: none may be left.
  if (/url\(/i.test(code)) {
    throw new Error('mochi: the shared stylesheet names a file')
  }
  const hash = createHash('sha256').update(code).digest('base64url').slice(0, 8)
  return { fileName: `theme-${hash}.css`, code }
}

/**
 * The name for an app's own sheet once it is cut: fileName with its hash
 * taken from css. The whole sheet's name was hashed from the whole text, and
 * a browser keeps a hashed file a year under its name, so the cut must not
 * take it: a build that keeps the whole sheet again (a split refused, a
 * release rolled back) would otherwise ship it under the cut's name, and a
 * browser holding the cut would style the app without the shared rules.
 */
export function ownName(fileName, css) {
  const hash = createHash('sha256').update(css).digest('base64url').slice(0, 8)
  const dot = fileName.lastIndexOf('.')
  const stem = fileName.slice(0, dot).replace(/-[\w-]{8}$/, '')
  return `${stem}-${hash}${fileName.slice(dot)}`
}

// --- Reading a sheet ---

// The at-rules whose blocks hold rules, read through as context. Any other
// block (@font-face, @keyframes, @property) is one leaf.
const CONTAINERS = /^@(layer|media|supports|container|scope|starting-style)\b/i

// The index past the string, comment or bracketed run starting at i, or -1
// where none starts there.
function skip(text, i) {
  const c = text[i]
  if (c === '"' || c === "'") {
    for (let j = i + 1; j < text.length; j++) {
      if (text[j] === '\\') j++
      else if (text[j] === c) return j + 1
    }
    return text.length
  }
  if (c === '/' && text[i + 1] === '*') {
    const end = text.indexOf('*/', i + 2)
    return end < 0 ? text.length : end + 2
  }
  if (c === '(' || c === '[') {
    const close = c === '(' ? ')' : ']'
    for (let j = i + 1; j < text.length; j++) {
      const k = skip(text, j)
      if (k >= 0) j = k - 1
      else if (text[j] === '\\') j++
      else if (text[j] === close) return j + 1
    }
    return text.length
  }
  return -1
}

// The first of the characters wanted at the top level of text from i on, as
// an index, or -1.
function next(text, i, wanted) {
  for (let j = i; j < text.length; j++) {
    const k = skip(text, j)
    if (k >= 0) j = k - 1
    else if (text[j] === '\\') j++
    else if (wanted.includes(text[j])) return j
  }
  return -1
}

// The index of the '}' closing the block opened at i.
function closing(text, i) {
  let depth = 0
  for (let j = i; j < text.length; j++) {
    const k = skip(text, j)
    if (k >= 0) j = k - 1
    else if (text[j] === '\\') j++
    else if (text[j] === '{') depth++
    else if (text[j] === '}' && --depth === 0) return j
  }
  return -1
}

// text cut at its top-level occurrences of separator.
function pieces(text, separator) {
  const out = []
  let from = 0
  for (let j = 0; j < text.length; j++) {
    const k = skip(text, j)
    if (k >= 0) j = k - 1
    else if (text[j] === '\\') j++
    else if (text[j] === separator) {
      out.push(text.slice(from, j))
      from = j + 1
    }
  }
  out.push(text.slice(from))
  return out
}

// Declarations whose order against one another decides an element's style:
// one family for a property and its longhands (padding, padding-inline,
// padding-top), one for inset and its sides, and a custom property alone.
// Wider than the cascade needs, so a family never misses a contest. Order
// counts only within one cascade layer: between two layers the layer decides
// (the later for normal declarations, the earlier for !important ones), and
// an unlayered rule beats every layered one, wherever each sits. So each
// family is named with the layers around it (layer()).
//
// The first word alone misses a shorthand whose longhands start with another
// word, and a logical name that shares its value with a physical one. Missed,
// an own gap-6 came before a shared gap-x-3 in market's whole sheet and moved
// after it, so an element carrying both took a 24px column gap, not 12px.
// These join one family each, by first word or by whole name.
const JOINED = {
  row: 'gap', // gap sets row-gap
  column: 'gap', // and column-gap; columns sets column-count and column-width
  columns: 'gap',
  place: 'align', // place-items sets align-items and justify-items
  justify: 'align',
  white: 'text', // white-space sets text-wrap-mode
  line: 'font', // font sets line-height
  baseline: 'vertical', // vertical-align sets baseline-shift and
  alignment: 'vertical', // alignment-baseline
  page: 'break', // page-break-before is break-before by another name
}
const ALIASES = {
  'grid-gap': 'gap',
  'grid-row-gap': 'gap',
  'grid-column-gap': 'gap',
  'word-wrap': 'overflow', // overflow-wrap by another name
  'inline-size': 'width', // width in a horizontal writing mode
  'block-size': 'height',
}
function family(property) {
  const name = property.trim().toLowerCase()
  if (name.startsWith('--')) return name
  const bare = name.replace(/^-(webkit|moz|ms|o)-/, '')
  if (/^(top|right|bottom|left)$/.test(bare)) return 'inset'
  if (ALIASES[bare]) return ALIASES[bare]
  const first = bare.split('-')[0]
  return JOINED[first] ?? first
}

// The cascade layer a leaf sits in: its @layer at-rules, outermost first,
// or '' for none.
function layer(context) {
  return context.filter((prelude) => /^@layer\b/i.test(prelude)).join(' ')
}

/**
 * A sheet's leaves in order, or null where it holds what this does not read
 * (a rule nested in a rule). A leaf is a rule with one selector, a block
 * at-rule read whole, or a statement, each with the at-rules around it:
 * { context, text, kind, families, body }.
 */
export function parse(css) {
  const leaves = []
  function read(text, context) {
    let i = 0
    while (i < text.length) {
      while (i < text.length && /\s/.test(text[i])) i++
      if (i >= text.length) return true
      if (text.startsWith('/*', i)) {
        i = skip(text, i)
        continue
      }
      const stop = next(text, i, '{;')
      if (stop < 0) return false
      const prelude = text.slice(i, stop).trim()
      if (text[stop] === ';') {
        leaves.push({
          context,
          text: prelude + ';',
          kind: 'statement',
          families: new Set(),
          body: null,
        })
        i = stop + 1
        continue
      }
      const end = closing(text, stop)
      if (end < 0) return false
      const inside = text.slice(stop + 1, end)
      if (prelude.startsWith('@')) {
        if (CONTAINERS.test(prelude)) {
          if (!read(inside, [...context, prelude])) return false
        } else {
          const name = /^@[\w-]+/.exec(prelude)[0].toLowerCase()
          const bare = name.replace(/^@-(webkit|moz|ms|o)-/, '@')
          const families = new Set()
          if (bare === '@keyframes' || bare === '@property') {
            families.add(
              layer(context) +
                '|' +
                bare +
                ' ' +
                prelude.slice(name.length).trim()
            )
          } else {
            families.add(layer(context) + '|' + bare)
          }
          leaves.push({
            context,
            text: prelude + '{' + inside + '}',
            kind: bare,
            families,
            body: null,
          })
        }
      } else {
        // Declarations only: a nested rule is not read here.
        if (next(inside, 0, '{') >= 0) return false
        const families = new Set()
        for (const declaration of pieces(inside, ';')) {
          const colon = next(declaration, 0, ':')
          if (colon > 0) {
            families.add(
              layer(context) + '|' + family(declaration.slice(0, colon))
            )
          }
        }
        // A rule per selector, as its list says: the same rule either way,
        // and the minifier joins rules with the same body differently in
        // every app.
        for (const selector of pieces(prelude, ',')) {
          leaves.push({
            context,
            text: selector.trim() + '{' + inside + '}',
            kind: 'rule',
            families,
            body: inside,
          })
        }
      }
      i = end + 1
    }
    return true
  }
  return read(css, []) ? leaves : null
}

/** Leaves as a sheet, in order, rules with one body side by side joined. */
export function write(leaves) {
  let out = ''
  let open = []
  for (let i = 0; i < leaves.length; i++) {
    const leaf = leaves[i]
    let same = 0
    while (
      same < open.length &&
      same < leaf.context.length &&
      open[same] === leaf.context[same]
    )
      same++
    out += '}'.repeat(open.length - same)
    for (const prelude of leaf.context.slice(same)) out += prelude + '{'
    open = leaf.context
    if (leaf.kind !== 'rule') {
      out += leaf.text
      continue
    }
    const selectors = [
      leaf.text.slice(0, leaf.text.length - leaf.body.length - 2),
    ]
    while (
      i + 1 < leaves.length &&
      leaves[i + 1].kind === 'rule' &&
      leaves[i + 1].body === leaf.body &&
      leaves[i + 1].context.join('\n') === leaf.context.join('\n')
    ) {
      i++
      const other = leaves[i]
      selectors.push(
        other.text.slice(0, other.text.length - other.body.length - 2)
      )
    }
    out += selectors.join(',') + '{' + leaf.body + '}'
  }
  return out + '}'.repeat(open.length)
}

// A leaf's identity: where it sits and what it says. The same rule twice in
// one sheet is told apart by its count.
function keys(leaves) {
  const seen = new Map()
  return leaves.map((leaf) => {
    const key = leaf.context.join('\n') + '\n' + leaf.text
    const count = (seen.get(key) ?? 0) + 1
    seen.set(key, count)
    return key + '\n#' + count
  })
}

// The declarations of a theme rule, name -> value, or null where it holds
// anything but custom properties.
function variables(leaf) {
  if (leaf.kind !== 'rule') return null
  const found = new Map()
  for (const declaration of pieces(leaf.body, ';')) {
    if (!declaration.trim()) continue
    const colon = next(declaration, 0, ':')
    const name = declaration.slice(0, colon).trim()
    if (colon < 0 || !name.startsWith('--')) return null
    found.set(name, declaration.slice(colon + 1).trim())
  }
  return found
}

/**
 * The app's own sheet when the shared one comes before it, or null with the
 * reason where the two would not style the app as its whole sheet did:
 * { css } or { css: null, reason }.
 */
export function split(whole, shared) {
  const own = parse(whole)
  const common = parse(shared)
  if (!own || !common) return { css: null, reason: 'a sheet does not parse' }
  const ownKeys = keys(own)
  const commonKeys = keys(common)
  const place = new Map(commonKeys.map((key, i) => [key, i]))

  // Every shared rule must be one the app already had. The one exception is
  // a theme block of custom properties, which an app that defines more
  // tokens of its own writes as a longer block: each of its values must be
  // the app's own for the same selector.
  const present = new Set(ownKeys)
  const theme = new Map() // selector -> name -> value, the app's theme
  for (const leaf of own) {
    if (leaf.context.join('\n') !== '@layer theme') continue
    const found = variables(leaf)
    if (!found) continue
    const selector = leaf.text.slice(0, leaf.text.length - leaf.body.length - 2)
    const into = theme.get(selector) ?? new Map()
    for (const [name, value] of found) into.set(name, value)
    theme.set(selector, into)
  }
  for (let i = 0; i < common.length; i++) {
    if (present.has(commonKeys[i])) continue
    const leaf = common[i]
    const found = leaf.context.join('\n') === '@layer theme' && variables(leaf)
    const selector =
      leaf.body !== null &&
      leaf.text.slice(0, leaf.text.length - leaf.body.length - 2)
    const theirs = selector && theme.get(selector)
    if (
      !found ||
      !theirs ||
      [...found].some(([name, value]) => theirs.get(name) !== value)
    ) {
      return { css: null, reason: `the app lacks ${leaf.text.slice(0, 80)}` }
    }
  }

  // A statement (an @layer order) the shared sheet does not make first.
  for (let i = 0; i < own.length; i++) {
    if (own[i].kind === 'statement' && !place.has(ownKeys[i])) {
      return { css: null, reason: `the app declares ${own[i].text}` }
    }
  }

  // all sets every property, so it contests every rule around it, which no
  // family says.
  for (const leaf of own) {
    if ([...leaf.families].some((name) => name.endsWith('|all'))) {
      return { css: null, reason: `${leaf.text.slice(0, 80)} sets all` }
    }
  }

  // The app's own rules, and the closure: every shared rule after one of
  // them in a family it sets.
  const kept = own.map((_, i) => !place.has(ownKeys[i]))
  for (let changed = true; changed;) {
    changed = false
    const set = new Set()
    own.forEach((leaf, i) => {
      if (kept[i]) {
        leaf.families.forEach((name) => set.add(name))
      } else if ([...leaf.families].some((name) => set.has(name))) {
        kept[i] = true
        changed = true
        leaf.families.forEach((name) => set.add(name))
      }
    })
  }

  // The check: where each of the app's rules now takes effect, its last
  // copy (in the shared sheet, or later in its own), must rise in the
  // order the whole sheet had, within every family.
  const effect = []
  let rank = 0
  for (let i = 0; i < own.length; i++) {
    effect.push(kept[i] ? common.length + rank++ : place.get(ownKeys[i]))
  }
  const last = new Map()
  for (let i = 0; i < own.length; i++) {
    for (const name of own[i].families) {
      if (last.has(name) && last.get(name) >= effect[i]) {
        return { css: null, reason: `order of ${own[i].text.slice(0, 80)}` }
      }
      last.set(name, effect[i])
    }
  }
  return { css: write(own.filter((_, i) => kept[i])) }
}
