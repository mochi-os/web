// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import type { Plugin, Rollup } from 'vite'

export interface MochiPluginOptions {
  /**
   * Whether the app's pages load in the shell's frame (default: true). Its
   * bundle is then built as System.register modules for the inline loader,
   * which fetches it through the shell.
   */
  frame?: boolean
  /**
   * Whether the build emits React, and the common packages after it (the
   * router, the query client, toasts, class merging, Lingui), as fixed
   * System.register files in its assets' shared/ folder. A framed app then
   * takes them from those files rather than bundling them, from menu's copy
   * where that is the same bytes (default: true; false bundles them into the
   * app, as before). A page that never loads in the frame only hosts them
   * for the apps (default: false).
   */
  shared?: boolean
}

export function mochiPlugin(options?: MochiPluginOptions): Plugin

/** The address of menu's folder of shared files, where apps look first. */
export declare const MENU_SHARED: string

/** The address of menu's assets folder, where apps look for their fonts first. */
export declare const MENU_FONTS: string

export type Manifest = [string[], Array<[number, number[]]>]

/** React's shared files in the bundle's terms: see manifest(). */
export interface SharedFiles {
  names: Record<string, string>
  imports: Record<string, string[]>
}

export function manifest(
  bundle: Rollup.OutputBundle,
  entry: string,
  shared?: SharedFiles
): Manifest

export function loaderScript(
  entry: string,
  manifest: Manifest,
  styles?: string[],
  shared?: {
    names: Record<string, string>
    files: Record<string, string>
    menu: string
    /** The app's fonts: each file's SHA-256, and menu's folder holding them. */
    fonts?: { menu: string; files: Record<string, string> }
  } | null,
  rooted?: boolean
): Promise<string>

/** app.json's JWCC text (comments, trailing commas) as plain JSON */
export function standardJson(text: string): string

/**
 * Whether app.json's text declares the app's own "assets" action serving
 * files, the folder the build writes, relative to the app's directory.
 */
export function rootAssets(manifest: string, files: string): boolean

/**
 * Drops each font's WOFF file where its WOFF2 is offered beside it, from the
 * stylesheets' src lists and from the bundle.
 */
export function woffDrop(bundle: Record<string, unknown>): void
