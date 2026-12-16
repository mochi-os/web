// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import type { MentionUser } from './mention-textarea'

/**
 * Match a mention query at the cursor: Unicode letters/marks/numbers,
 * underscore, and hyphen after `@`.
 */
export const mentionQueryPattern = /(^|[\s])@([\p{L}\p{M}\p{N}_-]*)$/u

/**
 * Display markup `@[Name]`, as mentionToken writes it: within the name a
 * backslash travels as `\\` and a `]` as `\]`, and the name runs to the first
 * `]` not escaped. A backslash before anything else is itself, so a token from
 * before the escapes, holding neither pair, reads as it did. Group 1 is the
 * name as written; mentionName reads it.
 */
export const mentionDisplayTokenPattern =
  /@\[((?:\\[\\\]]|\\(?![\\\]])|[^\\\]])+)\]/g

/**
 * The most ids a post or comment sends as its mentions: the most the server
 * keeps. An app merging an edit's picks with a comment's kept ids cuts at it.
 */
export const mentionMaximum = 50

/** The name a token carries, its escapes undone. */
function mentionName(written: string): string {
  return written.replace(/\\([\\\]])/g, '$1')
}

/**
 * The `@[Name]` token for a name, with a backslash or `]` in it escaped so the
 * name cannot end the token early. Inserted as written, never as a
 * replacement pattern.
 */
export function mentionToken(name: string): string {
  return `@[${name.replace(/[\\\]]/g, (character) => `\\${character}`)}]`
}

/** Each `@[Name]` token in text, in order: where it starts, its length and its name. */
export function mentionTokens(
  text: string
): { index: number; length: number; name: string }[] {
  const pattern = new RegExp(mentionDisplayTokenPattern.source, 'g')
  return Array.from(text.matchAll(pattern), (match) => ({
    index: match.index ?? 0,
    length: match[0].length,
    name: mentionName(match[1]),
  }))
}

/**
 * The mentions a post or comment sends beside its text: the ids of the
 * people picked from the mention list whose token is still in `text`, each
 * once, in the order picked, at most 50. A token typed by hand names no one.
 * Two people picked under one name both stay while a token carrying it does.
 */
export function mentionIds(text: string, picked: MentionUser[]): string[] {
  const names = new Set(mentionTokens(text).map((token) => token.name))
  const ids: string[] = []
  for (const person of picked) {
    if (ids.length >= mentionMaximum) break
    if (names.has(person.name) && !ids.includes(person.id)) ids.push(person.id)
  }
  return ids
}

/** Minimal person shape for resolving `@[Name]` tokens to ids. */
export type MentionResolvePerson = {
  id: string
  name: string
}

export function getMentionQuery(
  text: string,
  cursorPos: number
): string | null {
  const match = text.slice(0, cursorPos).match(mentionQueryPattern)
  return match ? match[2] : null
}

/**
 * True when `value` changed from outside the textarea. Local edits update
 * lastLocalValue first, so the sync effect skips them.
 */
export function shouldSyncMentionQueryFromValue(options: {
  propValue: string
  lastLocalValue: string
}): boolean {
  return options.propValue !== options.lastLocalValue
}

/**
 * Display names from `@[Name]` tokens in document order (duplicates allowed),
 * their escapes undone.
 */
export function extractMentionDisplayNames(body: string): string[] {
  return mentionTokens(body).map((token) => token.name)
}

/**
 * Resolve `@[Name]` tokens in `body` to people from `people`.
 *
 * Unique display name → that person. Ambiguous names (multiple roster
 * members share the name) → only ids already in `preferred` that still
 * have a matching token. Never guess on collisions.
 */
export function resolveMentionsFromBody(options: {
  body: string
  people: MentionResolvePerson[]
  preferred?: MentionResolvePerson[]
}): MentionResolvePerson[] {
  const namesInBody = new Set(extractMentionDisplayNames(options.body))
  if (namesInBody.size === 0) return []

  const preferred = options.preferred ?? []
  const result: MentionResolvePerson[] = []
  const seen = new Set<string>()

  for (const name of namesInBody) {
    const matches = options.people.filter((person) => person.name === name)
    if (matches.length === 1) {
      const person = matches[0]
      if (!seen.has(person.id)) {
        seen.add(person.id)
        result.push(person)
      }
      continue
    }
    if (matches.length > 1) {
      const matchIds = new Set(matches.map((person) => person.id))
      for (const person of preferred) {
        if (
          person.name === name &&
          matchIds.has(person.id) &&
          !seen.has(person.id)
        ) {
          seen.add(person.id)
          result.push(person)
        }
      }
    }
  }

  return result
}

/**
 * Split unresolved `@[Name]` tokens into unknown (no roster match) vs
 * ambiguous (multiple matches, no preferred pick).
 */
export function classifyUnresolvedMentions(options: {
  body: string
  people: MentionResolvePerson[]
  preferred?: MentionResolvePerson[]
}): { unknown: string[]; ambiguous: string[] } {
  const namesInBody = new Set(extractMentionDisplayNames(options.body))
  if (namesInBody.size === 0) return { unknown: [], ambiguous: [] }

  const preferred = options.preferred ?? []
  const unknown: string[] = []
  const ambiguous: string[] = []

  for (const name of namesInBody) {
    const matches = options.people.filter((person) => person.name === name)
    if (matches.length === 0) {
      unknown.push(name)
      continue
    }
    if (matches.length === 1) continue

    const matchIds = new Set(matches.map((person) => person.id))
    const hasPreferred = preferred.some(
      (person) => person.name === name && matchIds.has(person.id)
    )
    if (!hasPreferred) {
      ambiguous.push(name)
    }
  }

  return { unknown, ambiguous }
}

/**
 * Display names in `body` that could not be resolved to ids: unknown names,
 * or ambiguous names with no matching `preferred` pick.
 */
export function unresolvedMentionDisplayNames(options: {
  body: string
  people: MentionResolvePerson[]
  preferred?: MentionResolvePerson[]
}): string[] {
  const { unknown, ambiguous } = classifyUnresolvedMentions(options)
  return [...unknown, ...ambiguous]
}
