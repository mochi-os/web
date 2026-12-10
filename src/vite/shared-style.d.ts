// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

/** A sheet's rule with one selector, block at-rule or statement. */
export interface Leaf {
  /** The at-rules around it, outermost first. */
  context: string[]
  text: string
  kind: string
  /** Its layer and the property families it sets, as `layer|family`. */
  families: Set<string>
  /** A rule's declarations; null for anything else. */
  body: string | null
}

/**
 * The stylesheet every framed app shares, built from lib/web alone for an app
 * built at root, or null where the app does not install Tailwind.
 */
export function sharedStyle(
  root: string,
  library?: string
): Promise<{ fileName: string; code: string } | null>

/** The shared sheet's source, as an app's index.css would write it. */
export function sharedSource(library?: string): string

/** An app's cut sheet's file name: fileName with its hash taken from css. */
export function ownName(fileName: string, css: string): string

/** A sheet's leaves in order, or null where it holds a rule nested in a rule. */
export function parse(css: string): Leaf[] | null

/** Leaves written back as a sheet. */
export function write(leaves: Leaf[]): string

/**
 * The app's own sheet when the shared one comes before it, or null with the
 * reason where the two would not style the app as its whole sheet did.
 */
export function split(
  whole: string,
  shared: string
): { css: string; reason?: undefined } | { css: null; reason: string }
