// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useEffect, useRef, useState } from 'react'

interface UsePendingItemsResult {
  count: number
  add: (id?: string, group?: string) => void
  /** Stop counting an item that is gone before anyone asked for it. */
  remove: (id: string) => void
  clear: () => string[]
}

interface Item {
  group: string | undefined
  /** When it was counted. */
  added: number
}

/**
 * Counts the items that arrive while a list is on screen, until the reader
 * asks for them. `listed` is when the list on screen was asked for: it holds
 * what arrived before that, which is then no longer counted. Leave it out for
 * a list that may lack them, such as one filtered by tag.
 */
export function usePendingItems(listed?: number): UsePendingItemsResult {
  const itemsRef = useRef<Map<string, Item>>(new Map())
  const [count, setCount] = useState(0)

  useEffect(() => {
    if (listed === undefined) return
    for (const [key, item] of itemsRef.current) {
      if (item.added <= listed) itemsRef.current.delete(key)
    }
    setCount(itemsRef.current.size)
  }, [listed])

  const add = useCallback((id?: string, group?: string) => {
    const key =
      id ?? `pending-${Date.now()}-${Math.random().toString(36).slice(2)}`
    if (itemsRef.current.has(key)) return
    itemsRef.current.set(key, { group, added: Date.now() })
    setCount(itemsRef.current.size)
  }, [])

  const remove = useCallback((id: string) => {
    if (itemsRef.current.delete(id)) setCount(itemsRef.current.size)
  }, [])

  const clear = useCallback((): string[] => {
    const groups = Array.from(
      new Set(
        Array.from(itemsRef.current.values(), (item) => item.group).filter(
          (g): g is string => Boolean(g)
        )
      )
    )
    itemsRef.current.clear()
    setCount(0)
    return groups
  }, [])

  return { count, add, remove, clear }
}
