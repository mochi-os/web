// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useCallback } from 'react'

// Controls that handle Enter themselves. Calling preventDefault on Enter while
// one of these has focus swallows its activation, so a keyboard-only user could
// tab to a button or link and never fire it.
const ACTIVATES_ON_ENTER =
  "button, a[href], select, summary, [role='button'], [role='link'], [role='menuitem'], [role='option'], [role='tab'], [role='switch'], [role='checkbox']"

// What owns the keyboard while focus is inside it: a dialog or panel, a menu,
// a select's list or its trigger. Radix selects and menus take letters and
// digits for type-ahead without claiming the key, so a page shortcut would
// fire as well: "c" in a select of the item panel closed the panel and
// opened the new-item form.
const OWNS_KEYS =
  "[role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox'], [role='combobox']"

interface KeyboardShortcutsOptions {
  onCreateNew?: () => void
  onFocusSearch?: () => void
  onSwitchView?: (viewIndex: number) => void
  onSelectNext?: () => void
  onSelectPrevious?: () => void
  onOpenSelected?: () => void
  onEditSelected?: () => void
  onClose?: () => void
  onShowHelp?: () => void
  enabled?: boolean
}

/**
 * Board and tree keyboard shortcuts, shared by crm and projects. Every handler
 * is optional; an unwired key stays inert rather than swallowing the keystroke.
 */
export function useKeyboardShortcuts({
  onCreateNew,
  onFocusSearch,
  onSwitchView,
  onSelectNext,
  onSelectPrevious,
  onOpenSelected,
  onEditSelected,
  onClose,
  onShowHelp,
  enabled = true,
}: KeyboardShortcutsOptions) {
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      // Don't handle shortcuts when typing in inputs
      const target = e.target as HTMLElement
      const isInput =
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable

      // Always handle Escape
      if (e.key === 'Escape') {
        onClose?.()
        return
      }

      // Ctrl/Cmd+K is taken in the capture phase by handleCtrlK below, which
      // stops propagation, so it never reaches this handler.

      // Don't handle other shortcuts in inputs, nor where a dialog, a menu or
      // a select has the keys
      if (isInput) return
      if (target.closest?.(OWNS_KEYS)) return

      // A key a focused control has already handled, an arrow moving through
      // an open select's options, is not also a shortcut.
      if (e.defaultPrevented) return

      // Don't handle single-key shortcuts when modifier keys are held
      if (e.ctrlKey || e.metaKey || e.altKey) return

      switch (e.key) {
        case 'c':
        case 'n':
          e.preventDefault()
          onCreateNew?.()
          break
        case '?':
          e.preventDefault()
          onShowHelp?.()
          break
        case 'j':
        case 'ArrowDown':
          e.preventDefault()
          onSelectNext?.()
          break
        case 'k':
        case 'ArrowUp':
          e.preventDefault()
          onSelectPrevious?.()
          break
        case 'Enter':
          // Leave Enter to the focused control; only claim it when the page
          // itself has focus.
          if (target.closest?.(ACTIVATES_ON_ENTER)) return
          e.preventDefault()
          onOpenSelected?.()
          break
        case 'e':
          e.preventDefault()
          onEditSelected?.()
          break
        case '1':
        case '2':
        case '3':
        case '4':
        case '5':
        case '6':
        case '7':
        case '8':
        case '9':
          e.preventDefault()
          onSwitchView?.(parseInt(e.key) - 1)
          break
      }
    },
    [
      onCreateNew,
      onFocusSearch,
      onSwitchView,
      onSelectNext,
      onSelectPrevious,
      onOpenSelected,
      onEditSelected,
      onClose,
      onShowHelp,
    ]
  )

  // Handle Ctrl+K in capture phase to intercept before other handlers
  const handleCtrlK = useCallback(
    (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        e.stopPropagation()
        onFocusSearch?.()
      }
    },
    [onFocusSearch]
  )

  useEffect(() => {
    if (!enabled) return

    // Capture phase for Ctrl+K, so the page's own search takes it first
    document.addEventListener('keydown', handleCtrlK, true)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleCtrlK, true)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [enabled, handleKeyDown, handleCtrlK])
}
