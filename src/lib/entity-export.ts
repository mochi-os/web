// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// A container's full backup archive, as Export data and Duplicate both take it.

import type { EntityTransferOptions } from './entity-api'

/** The two createEntityApi calls an archive export makes. */
export interface EntityArchiveApi {
  warmExport: (
    entityId: string,
    options?: Pick<EntityTransferOptions, 'signal'>
  ) => Promise<{ data?: { remaining: number; failed?: number } | null }>
  exportData: (
    entityId: string,
    options?: EntityTransferOptions
  ) => Promise<Blob>
}

/**
 * A container's name as the start of an export's file name, the same for the
 * backup, the design and the CSV: lower-cased, spaces as hyphens, and only
 * what a file name cannot hold taken out (path separators, the characters
 * Windows refuses, control characters), so a name in any script keeps its
 * letters. Empty when nothing is left, and the caller then names the file by
 * its own word.
 */
export function exportName(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[\\/:*?"<>|\p{Cc}]/gu, '')
    .trim()
    .replace(/\s+/g, '-')
  // A leading dot hides the file; Windows drops a trailing one. Sixty letters
  // leave room for the rest of the name within the 255 bytes a file system
  // allows, at three bytes a letter.
  return Array.from(cleaned.replace(/^[-.]+/, ''))
    .slice(0, 60)
    .join('')
    .replace(/[-.]+$/, '')
}

/** The archive, and how many attachments it lacks. */
export interface EntityArchive {
  archive: Blob
  /** Attachments whose bytes could not be fetched, which the export leaves out. */
  missing: number
}

/**
 * Warm the server's attachment cache, then download the archive.
 *
 * A remote container fetches attachment bytes over P2P in bounded server
 * rounds of up to a minute each, so the cache is warmed until nothing remains
 * (at most 120 rounds) before the export, or a large one would time out. The
 * last round's failures are the attachments the export cannot include.
 */
export async function exportEntityArchive(
  api: EntityArchiveApi,
  entityId: string,
  options?: EntityTransferOptions
): Promise<EntityArchive> {
  let missing = 0
  for (let round = 0; round < 120; round++) {
    const warm = await api.warmExport(entityId, { signal: options?.signal })
    missing = warm.data?.failed ?? 0
    if (!warm.data || warm.data.remaining === 0) break
  }
  return { archive: await api.exportData(entityId, options), missing }
}
