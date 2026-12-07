// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Compact language picker for login and anonymous chrome. The choice goes to
// The language list, apart from its button. It brings cmdk, and login shows
// the button on its sign-in page, so the list loads when it first opens, on
// the button's hover or focus, or once the page has settled.
import { Command, CommandGroup, CommandItem, CommandList } from './ui/command'
import type { LanguageEntry } from './language-picker'

export function LanguagePickerList({
  entries,
  onSelect,
}: {
  entries: LanguageEntry[]
  onSelect: (tag: string) => void
}) {
  return (
    <Command>
      <CommandList className='max-h-[60vh]'>
        <CommandGroup>
          {entries.map((entry) => (
            <CommandItem
              key={entry.tag}
              value={entry.tag}
              onSelect={() => onSelect(entry.tag)}
            >
              <span className='truncate'>{entry.native}</span>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </Command>
  )
}
