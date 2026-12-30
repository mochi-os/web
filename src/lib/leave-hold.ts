// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// The pages holding unsaved edits, for code that loads the document again
// itself (reloadPage). Neither the router's blocker nor the shell sees such a
// load, and the browser's own prompt never shows in the shell's frame, whose
// sandbox has no allow-modals, so the edits went without a question.
// useLeaveGuard adds each page here and asks with the page's own confirmation.

export interface LeaveHold {
  /** Whether the page holds edits now */
  held: () => boolean
  /** Asks the user, and calls `go` only if they choose to leave */
  ask: (go: () => void) => void
}

const holds = new Set<LeaveHold>()

/** Adds a page; returns the function that takes it away */
export function holdLeave(hold: LeaveHold): () => void {
  holds.add(hold)
  return () => {
    holds.delete(hold)
  }
}

/** Runs `go` now if no page holds edits, or once each that does lets go */
export function whenLeaveAllowed(go: () => void) {
  for (const hold of holds) {
    if (hold.held()) {
      hold.ask(() => whenLeaveAllowed(go))
      return
    }
  }
  go()
}
