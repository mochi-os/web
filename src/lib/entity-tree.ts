// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Walks over the parent links of a container's objects. The servers refuse a
// write that would make an object its own ancestor, but an import or an
// owner's sync can still deliver two objects that name each other, so every
// walk here stops at an object it has already passed.

/**
 * Whether `id` sits under `ancestor`, at any depth, following `parentOf`
 * ("" or undefined for none). An object is not under itself.
 */
export function isUnder(
  parentOf: (id: string) => string | undefined,
  id: string,
  ancestor: string
): boolean {
  const seen = new Set<string>([id])
  let current = parentOf(id) || ''
  while (current && !seen.has(current)) {
    if (current === ancestor) return true
    seen.add(current)
    current = parentOf(current) || ''
  }
  return false
}

/** Each object's parent by id, looked up in one step rather than a search. */
export function entityParentOf(
  objects: readonly { id: string; parent?: string }[]
): (id: string) => string | undefined {
  const parents = new Map<string, string>()
  for (const obj of objects) parents.set(obj.id, obj.parent || '')
  return (id) => parents.get(id)
}

/**
 * The parent each object is drawn under, by id: its own where that is in the
 * list, "" (the top level) where it is not. An object whose parents lead back
 * to it is drawn at the top level as well: drawn under each other, the
 * objects of a cycle would never be drawn at all, nor anything under them.
 */
export function entityDrawnParents(
  objects: readonly { id: string; parent?: string }[]
): Map<string, string> {
  const parentOf = entityParentOf(objects)
  const drawn = new Map<string, string>()
  for (const obj of objects) {
    const parent = obj.parent || ''
    const kept =
      parent &&
      parentOf(parent) !== undefined &&
      parent !== obj.id &&
      !isUnder(parentOf, parent, obj.id)
    drawn.set(obj.id, kept ? parent : '')
  }
  return drawn
}

/** How many items sit under `rootId`, at any depth. */
export function countEntityDescendants(
  objects: readonly { id: string; parent: string }[],
  rootId: string
): number {
  const children = new Map<string, string[]>()
  for (const obj of objects) {
    if (!obj.parent) continue
    const siblings = children.get(obj.parent)
    if (siblings) siblings.push(obj.id)
    else children.set(obj.parent, [obj.id])
  }
  const seen = new Set<string>([rootId])
  const pending = [...(children.get(rootId) ?? [])]
  while (pending.length > 0) {
    const id = pending.pop() as string
    if (seen.has(id)) continue
    seen.add(id)
    pending.push(...(children.get(id) ?? []))
  }
  return seen.size - 1
}
