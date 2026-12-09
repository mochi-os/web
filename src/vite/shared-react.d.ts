// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

/** A shared file: its name, its code and the files or names it imports. */
export interface SharedFile {
  fileName: string
  code: string
  imports: string[]
}

/** Shared files, and each bare name's file among them. */
export interface SharedFiles {
  files: SharedFile[]
  names: Record<string, string>
}

export function sharedReact(root: string): Promise<SharedFiles | null>
export function isReact(id: string): boolean
export function bundlesReact(id: string): boolean

/** File name -> the package it holds, for the common packages. */
export declare const PACKAGES: Record<string, string>
export function packageFolder(from: string, name: string): string | null
export function sharedFor(root: string, library?: string): Map<string, string>
export function sharedPackages(library?: string): Promise<SharedFiles>
export function bundlesFrom(id: string, folders: string[]): boolean
