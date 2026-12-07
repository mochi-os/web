// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import React from 'react'
import { Trans } from '@lingui/react/macro'
import { useNavigate } from '@tanstack/react-router'
import { defaultFilter } from 'cmdk'
import { ArrowRight, ChevronRight } from 'lucide-react'
import { useSearch } from '../context/search-provider'
import { shellNavigateExternal } from '../lib/shell-bridge'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from './ui/command'
import { ScrollArea } from './ui/scroll-area'
import type { SidebarData } from './layout/types'
import { t } from '@lingui/core/macro'

interface CommandMenuProps {
  sidebarData: SidebarData
}

export function CommandMenu({ sidebarData }: CommandMenuProps) {
  const navigate = useNavigate()
  const { open, setOpen } = useSearch()

  const runCommand = React.useCallback(
    (command: () => unknown) => {
      setOpen(false)
      command()
    },
    [setOpen]
  )

  const navigateTo = React.useCallback(
    (url: string, external?: boolean) => {
      runCommand(() => {
        if (external) {
          // Inside the shell a location assignment moves only the iframe.
          shellNavigateExternal(url)
        } else {
          navigate({ to: url })
        }
      })
    },
    [navigate, runCommand]
  )

  // Each item's value is its place in the menu, which only tells it apart:
  // cmdk selects, steps and runs by value, so two entries with one title (two
  // feeds called "News") would light up together and trap the arrow keys.
  // What a search matches is the item's title, given as its keywords.
  const filter = React.useCallback(
    (_value: string, search: string, keywords?: string[]) =>
      defaultFilter((keywords ?? []).join(' '), search),
    []
  )

  return (
    <CommandDialog modal open={open} onOpenChange={setOpen} filter={filter}>
      <CommandInput placeholder={t`Type a command or search`} />
      <CommandList>
        <ScrollArea type='hover' className='h-72 pe-1'>
          <CommandEmpty>
            <Trans>No results found.</Trans>
          </CommandEmpty>
          {sidebarData.navGroups.map((group, index) => (
            <CommandGroup key={group.id ?? `${index}`} heading={group.title}>
              {group.items.map((navItem, i) => {
                // Handle action items (onClick)
                if ('onClick' in navItem && navItem.onClick) {
                  return (
                    <CommandItem
                      key={`action-${navItem.title}-${i}`}
                      value={`${index}-${i}`}
                      keywords={[navItem.title]}
                      onSelect={() => runCommand(() => navItem.onClick())}
                    >
                      <div className='flex size-4 items-center justify-center'>
                        <ArrowRight className='text-muted-foreground/80 size-2 rtl:rotate-180' />
                      </div>
                      {navItem.title}
                    </CommandItem>
                  )
                }

                // Handle link items (url)
                if ('url' in navItem && navItem.url)
                  return (
                    <CommandItem
                      key={`${navItem.url}-${i}`}
                      value={`${index}-${i}`}
                      keywords={[navItem.title]}
                      onSelect={() =>
                        navigateTo(
                          navItem.url as string,
                          'external' in navItem ? navItem.external : undefined
                        )
                      }
                    >
                      <div className='flex size-4 items-center justify-center'>
                        <ArrowRight className='text-muted-foreground/80 size-2 rtl:rotate-180' />
                      </div>
                      {navItem.title}
                    </CommandItem>
                  )

                // Handle collapsible items (items array)
                return ('items' in navItem ? navItem.items : [])?.map(
                  (subItem, j) => (
                    <CommandItem
                      key={`${navItem.title}-${subItem.url}-${j}`}
                      value={`${index}-${i}-${j}`}
                      keywords={[navItem.title, subItem.title]}
                      onSelect={() =>
                        navigateTo(subItem.url as string, subItem.external)
                      }
                    >
                      <div className='flex size-4 items-center justify-center'>
                        <ArrowRight className='text-muted-foreground/80 size-2 rtl:rotate-180' />
                      </div>
                      {navItem.title}{' '}
                      <ChevronRight className='rtl:rotate-180' />{' '}
                      {subItem.title}
                    </CommandItem>
                  )
                )
              })}
            </CommandGroup>
          ))}
        </ScrollArea>
      </CommandList>
    </CommandDialog>
  )
}
