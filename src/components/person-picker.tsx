// Mochi: Person picker component for selecting users/people
// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

'use client'

import { useState, useEffect, useMemo } from 'react'
import { Trans } from '@lingui/react/macro'
import { useQuery } from '@tanstack/react-query'
import { Loader2, X, Check } from 'lucide-react'
import { useFormat } from '../hooks/use-format'
import { Button } from './ui/button'
import { EntityAvatar } from './entity-avatar'
import { Checkbox } from './ui/checkbox'
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxClear,
  ComboboxContent,
  ComboboxInput,
} from './ui/combobox'
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from './ui/command'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover'
import { cn } from '../lib/utils'
import { plural, t } from '@lingui/core/macro'

export interface Person {
  id: string
  name: string
  fingerprint?: string
}

// Module-level cache for selected people's info (persists across component remounts)
const selectedPeopleGlobalCache = new Map<string, Person>()

// Case- and accent-insensitive, as naturalCompare sorts: NFD splits the marks
// off and they are dropped, so "e" finds "Élodie".
function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase()
}

// The length of a fingerprint, the shortest identifier a person is pasted by.
const FINGERPRINT_LENGTH = 9

/**
 * Whether a person answers a typed search. The name matches anywhere in it.
 * An id or fingerprint matches only from its start, and only once the query
 * is at least a fingerprint long (its hyphens dropped), so a pasted one still
 * finds its person while a short query, which sits somewhere in nearly every
 * fifty-character id, does not let unrelated people through.
 */
function personMatches(person: Person, search: string): boolean {
  const query = search.trim()
  if (!query) return true
  if (fold(person.name).includes(fold(query))) return true
  const identifier = query.replace(/-/g, '')
  if (identifier.length < FINGERPRINT_LENGTH) return false
  return (
    person.id.startsWith(identifier) ||
    !!person.fingerprint?.replace(/-/g, '').startsWith(identifier)
  )
}

export interface PersonPickerProps {
  /** Selection mode - single or multiple */
  mode: 'single' | 'multiple'
  /** Currently selected person ID(s) */
  value: string | string[]
  /** Callback when selection changes */
  onChange: (value: string | string[]) => void
  /** People the caller already knows: friends, members, participants. */
  local?: Person[]
  /** Group heading for `local` when it is shown beside fetched people. */
  localLabel?: string
  /** Searches the directory through the caller's own app. Omit to search
   *  only `local`. */
  directoryFn?: (query: string) => Promise<Person[]>
  /** Loads friends through the caller's own app. Omit to show only `local`. */
  friendsFn?: () => Promise<Person[]>
  /** A person's avatar or accent style, served by the caller's own app. Omit
   *  to show initials: the people app cannot be fetched from inside the shell. */
  assetUrl?: (person: Person, asset: 'avatar' | 'style') => string | undefined
  /** Placeholder text */
  placeholder?: string
  /** The combobox field's accessible name, for a field whose visible label
   *  is not tied to it. Defaults to the placeholder. */
  label?: string
  /** Empty state message */
  emptyMessage?: string
  /** Whether the picker is disabled */
  disabled?: boolean
  /** Additional CSS classes */
  className?: string
  /** How the picker looks. `trigger` is a button that opens a searchable
   *  list. `combobox` is a search field with the list under it, and one
   *  removable chip per person when `mode` is multiple. */
  presentation?: 'trigger' | 'combobox'
  /** Controlled open state */
  open?: boolean
  /** Callback when open state changes */
  onOpenChange?: (open: boolean) => void
}

export function PersonPicker({
  mode,
  value,
  onChange,
  local = [],
  localLabel,
  directoryFn,
  friendsFn,
  assetUrl,
  placeholder = t`Select person`,
  label,
  emptyMessage = t`No people found`,
  disabled = false,
  className,
  presentation = 'trigger',
  open: controlledOpen,
  onOpenChange,
}: PersonPickerProps) {
  const { formatList, formatNumber } = useFormat()
  const [internalOpen, setInternalOpen] = useState(false)
  const open = controlledOpen ?? internalOpen
  const setOpen = onOpenChange ?? setInternalOpen
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  // Force re-render when global cache updates
  const [cacheVersion, setCacheVersion] = useState(0)
  // Single combobox: the input holds the chosen name until the user types.
  const [editing, setEditing] = useState(false)

  // Normalize value to array for internal use
  const selectedIds = useMemo(() => {
    if (mode === 'single') {
      return value ? [value as string] : []
    }
    return (value as string[]) || []
  }, [mode, value])

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery), 300)
    return () => clearTimeout(timer)
  }, [searchQuery])

  // Clear search when popover closes
  useEffect(() => {
    if (!open) {
      setSearchQuery('')
      setDebouncedSearch('')
      setEditing(false)
    }
  }, [open])

  // Both fetchers go through the caller's own app: a request to the people
  // app from inside the shell's sandboxed iframe carries no cookies and is
  // refused, so there is no default to fall back to. The loaders are the
  // app's fixed functions, not query inputs.
  // eslint-disable-next-line @tanstack/query/exhaustive-deps
  const { data: friendsData, isLoading: isLoadingFriends } = useQuery({
    queryKey: ['person-picker', 'friends'],
    queryFn: () => (friendsFn ? friendsFn() : Promise.resolve([])),
    enabled: !!friendsFn && open,
    staleTime: 60000, // Cache for 1 minute
  })

  // eslint-disable-next-line @tanstack/query/exhaustive-deps
  const { data: directoryData, isLoading: isLoadingDirectory } = useQuery({
    queryKey: ['person-picker', 'directory', debouncedSearch],
    queryFn: () =>
      directoryFn ? directoryFn(debouncedSearch) : Promise.resolve([]),
    enabled: !!directoryFn && debouncedSearch.length >= 2 && open,
  })

  // Combine and deduplicate all people sources
  const allPeople = useMemo(() => {
    const peopleMap = new Map<string, Person>()

    // Add local people first (highest priority)
    for (const person of local) {
      peopleMap.set(person.id, person)
    }

    // Add friends
    if (friendsData) {
      for (const friend of friendsData) {
        if (!peopleMap.has(friend.id)) {
          peopleMap.set(friend.id, friend)
        }
      }
    }

    // Add directory results
    if (directoryData) {
      for (const person of directoryData) {
        if (!peopleMap.has(person.id)) {
          peopleMap.set(person.id, person)
        }
      }
    }

    return Array.from(peopleMap.values())
  }, [local, friendsData, directoryData])

  // Filter people based on search query
  const filteredPeople = useMemo(
    () => allPeople.filter((person) => personMatches(person, searchQuery)),
    [allPeople, searchQuery]
  )

  // Group people by source for display
  const groupedPeople = useMemo(() => {
    const localIds = new Set(local.map((p) => p.id))
    const friendIds = new Set(friendsData?.map((p) => p.id) || [])

    const groups: { label: string; people: Person[] }[] = []

    const localPeople = filteredPeople.filter((p) => localIds.has(p.id))
    if (localPeople.length > 0) {
      groups.push({ label: localLabel ?? t`People`, people: localPeople })
    }

    const friendPeople = filteredPeople.filter(
      (p) => friendIds.has(p.id) && !localIds.has(p.id)
    )
    if (friendPeople.length > 0) {
      groups.push({ label: t`Friends`, people: friendPeople })
    }

    const otherPeople = filteredPeople.filter(
      (p) => !localIds.has(p.id) && !friendIds.has(p.id)
    )
    if (otherPeople.length > 0) {
      groups.push({ label: t`Directory`, people: otherPeople })
    }

    return groups
  }, [filteredPeople, local, localLabel, friendsData])

  const isLoading = isLoadingFriends || isLoadingDirectory

  const handleSelect = (personId: string) => {
    // Cache the selected person's info in global cache so it persists across remounts
    const person = allPeople.find((p) => p.id === personId)
    if (person && !selectedPeopleGlobalCache.has(personId)) {
      selectedPeopleGlobalCache.set(personId, person)
      setCacheVersion((v) => v + 1)
    }

    if (mode === 'single') {
      onChange(personId)
      setOpen(false)
    } else {
      const newValue = selectedIds.includes(personId)
        ? selectedIds.filter((id) => id !== personId)
        : [...selectedIds, personId]
      onChange(newValue)
    }
  }

  // Every selected id in order, with its person when one can be found.
  const selectedPeople = useMemo(
    () =>
      selectedIds.map(
        (id) =>
          allPeople.find((p) => p.id === id) ||
          local.find((p) => p.id === id) ||
          selectedPeopleGlobalCache.get(id)
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedIds, allPeople, local, cacheVersion]
  )

  // The trigger's text: the first two names it can find, and how many of the
  // selection that leaves unshown, counting those it has no name for; "N
  // selected" when it can name none.
  const displayInfo = useMemo(() => {
    if (selectedIds.length === 0) return null
    const names = selectedPeople
      .filter((person): person is Person => !!person)
      .map((person) => person.name)
      .slice(0, 2)
    return { names, rest: selectedIds.length - names.length }
  }, [selectedIds, selectedPeople])

  const searching = isLoading && !!debouncedSearch
  const hasPeople = filteredPeople.length > 0
  const searchedAndEmpty = !isLoading && !!debouncedSearch && !hasPeople

  if (presentation === 'combobox') {
    const single = mode === 'single'
    const showList = searching || hasPeople || searchedAndEmpty
    // An id with no name to show, as when a caller preselects someone who is
    // in no loaded list, reads "N selected" like the trigger does, never the
    // raw id. In multiple mode the unknown ones share one chip.
    const unknownIds = selectedIds.filter((_, index) => !selectedPeople[index])
    // Written out rather than shared so both extract to the trigger's own
    // strings, "{0, plural, ...}" and "Remove {name}", already translated.
    const name = plural(unknownIds.length, {
      one: '# selected',
      other: '# selected',
    })
    const chosenName =
      selectedIds.length === 0
        ? ''
        : (selectedPeople[0]?.name ??
          plural(selectedIds.length, {
            one: '# selected',
            other: '# selected',
          }))
    const inputValue = single && !editing ? chosenName : searchQuery

    return (
      <Combobox open={open} onOpenChange={setOpen}>
        <ComboboxChips disabled={disabled} className={className}>
          {!single &&
            selectedIds.map((id, index) => {
              const person = selectedPeople[index]
              if (!person) return null
              const { name } = person
              return (
                <ComboboxChip
                  key={id}
                  removeLabel={t`Remove ${name}`}
                  onRemove={() => handleSelect(id)}
                  disabled={disabled}
                >
                  {name}
                </ComboboxChip>
              )
            })}
          {!single && unknownIds.length > 0 && (
            <ComboboxChip
              removeLabel={t`Remove ${name}`}
              onRemove={() =>
                onChange(selectedIds.filter((id) => !unknownIds.includes(id)))
              }
              disabled={disabled}
            >
              {name}
            </ComboboxChip>
          )}
          <ComboboxInput
            value={inputValue}
            onValueChange={(next) => {
              setEditing(true)
              setSearchQuery(next)
            }}
            onFocus={(event) => {
              if (single) event.currentTarget.select()
            }}
            onKeyDown={(event) => {
              if (
                !single &&
                event.key === 'Backspace' &&
                event.currentTarget.value === '' &&
                selectedIds.length > 0
              ) {
                // Removes the last chip shown, which is the shared one when
                // any id has no name.
                if (unknownIds.length > 0)
                  onChange(selectedIds.filter((id) => !unknownIds.includes(id)))
                else handleSelect(selectedIds[selectedIds.length - 1])
              }
            }}
            placeholder={selectedIds.length === 0 ? placeholder : undefined}
            aria-label={label ?? placeholder}
            disabled={disabled}
          />
          {single && selectedIds.length > 0 && (
            <ComboboxClear label={t`Clear`} onClick={() => onChange('')} />
          )}
        </ComboboxChips>
        {showList && (
          <ComboboxContent>
            <CommandList className='p-1'>
              {searching && (
                <div className='flex items-center justify-center py-6'>
                  <Loader2 className='size-5 animate-spin text-muted-foreground' />
                </div>
              )}

              {searchedAndEmpty && (
                <div className='py-6 text-center text-sm text-muted-foreground'>
                  {emptyMessage}
                </div>
              )}

              {!isLoading &&
                groupedPeople.map((group) => (
                  <CommandGroup
                    key={group.label}
                    heading={groupedPeople.length > 1 ? group.label : undefined}
                    className='p-0'
                  >
                    {group.people.map((person) => (
                      <CommandItem
                        key={person.id}
                        value={person.id}
                        onSelect={() => {
                          handleSelect(person.id)
                          if (!single) setSearchQuery('')
                        }}
                      >
                        <div className='size-4 shrink-0 flex items-center justify-center'>
                          {selectedIds.includes(person.id) && (
                            <Check className='size-4' />
                          )}
                        </div>
                        <EntityAvatar
                          src={
                            assetUrl ? assetUrl(person, 'avatar') : undefined
                          }
                          styleUrl={
                            assetUrl ? assetUrl(person, 'style') : undefined
                          }
                          seed={person.id}
                          name={person.name}
                          size='sm'
                        />
                        <span className='truncate text-sm'>{person.name}</span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                ))}
            </CommandList>
          </ComboboxContent>
        )}
      </Combobox>
    )
  }

  const showNone = mode === 'single' && selectedIds.length > 0 && !searchQuery
  const showList = showNone || searching || hasPeople || searchedAndEmpty
  // The clear control sits beside the trigger, not inside it: a button
  // within a button is neither reachable nor named.
  const clearable = !!displayInfo && !disabled

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className='relative w-full'>
        <PopoverTrigger asChild>
          <Button
            variant='outline'
            role='combobox'
            aria-expanded={open}
            disabled={disabled}
            className={cn(
              'w-full justify-between font-normal',
              clearable && 'pe-9',
              !displayInfo && 'text-muted-foreground',
              className
            )}
          >
            {displayInfo ? (
              <span className='flex items-center gap-1 min-w-0 flex-1'>
                <span className='truncate'>
                  {displayInfo.names.length > 0
                    ? formatList(displayInfo.names)
                    : plural(displayInfo.rest, {
                        one: '# selected',
                        other: '# selected',
                      })}
                </span>
                {displayInfo.names.length > 0 && displayInfo.rest > 0 && (
                  <span className='shrink-0 text-xs text-muted-foreground'>
                    +{formatNumber(displayInfo.rest)}
                  </span>
                )}
              </span>
            ) : (
              <span className='truncate'>{placeholder}</span>
            )}
          </Button>
        </PopoverTrigger>
        {clearable && (
          <button
            type='button'
            aria-label={t`Clear`}
            onClick={() => onChange(mode === 'single' ? '' : [])}
            className='hover:bg-hover absolute end-2 top-1/2 -translate-y-1/2 rounded-sm p-0.5'
          >
            <X className='size-4 opacity-50 hover:opacity-100' />
          </button>
        )}
      </div>
      <PopoverContent className='w-72 p-0' align='start'>
        {/* The component filters, so cmdk only moves the highlight: the
            arrow keys step through the rows, Enter chooses one. */}
        <Command shouldFilter={false}>
          <CommandInput
            placeholder={t`Search`}
            value={searchQuery}
            onValueChange={setSearchQuery}
            autoFocus
          />
          {showList && (
            <CommandList className='max-h-64 p-1'>
              {showNone && (
                <CommandItem
                  value='none'
                  onSelect={() => {
                    onChange('')
                    setOpen(false)
                  }}
                  className='text-muted-foreground'
                >
                  <div className='size-4 shrink-0' />
                  <span className='text-sm'>
                    <Trans>None</Trans>
                  </span>
                </CommandItem>
              )}

              {searching && (
                <div className='flex items-center justify-center py-6'>
                  <Loader2 className='size-5 animate-spin text-muted-foreground' />
                </div>
              )}

              {searchedAndEmpty && (
                <div className='py-6 text-center text-sm text-muted-foreground'>
                  {emptyMessage}
                </div>
              )}

              {!isLoading &&
                groupedPeople.map((group) => (
                  <CommandGroup
                    key={group.label}
                    heading={groupedPeople.length > 1 ? group.label : undefined}
                    className='p-0'
                  >
                    {group.people.map((person) => {
                      const isSelected = selectedIds.includes(person.id)
                      return (
                        <CommandItem
                          key={person.id}
                          value={`person-${person.id}`}
                          aria-checked={isSelected}
                          onSelect={() => handleSelect(person.id)}
                          className={cn(isSelected && 'bg-selected')}
                        >
                          {mode === 'multiple' ? (
                            <Checkbox
                              checked={isSelected}
                              tabIndex={-1}
                              aria-hidden='true'
                              className='pointer-events-none shrink-0'
                            />
                          ) : (
                            <div className='size-4 shrink-0 flex items-center justify-center'>
                              {isSelected && <Check className='size-4' />}
                            </div>
                          )}
                          <EntityAvatar
                            src={
                              assetUrl ? assetUrl(person, 'avatar') : undefined
                            }
                            styleUrl={
                              assetUrl ? assetUrl(person, 'style') : undefined
                            }
                            seed={person.id}
                            name={person.name}
                            size='sm'
                          />
                          <span className='truncate text-sm'>
                            {person.name}
                          </span>
                        </CommandItem>
                      )
                    })}
                  </CommandGroup>
                ))}
            </CommandList>
          )}
        </Command>
      </PopoverContent>
    </Popover>
  )
}
