// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// View switcher, search, watched filter and sort for the object/class/field
// apps. Desktop renders a PageUtilityBar; below the sm breakpoint the same
// controls move into the shared bottom drawer behind one button.

import { useEffect, useState, useMemo } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { t } from '@lingui/core/macro'
import { ArrowUpDown, Eye, SlidersHorizontal } from 'lucide-react'
import { Button } from '../ui/button'
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '../ui/drawer'
import { Input } from '../ui/input'
import { Label } from '../ui/label'
import { PageUtilityBar } from '../layout/page-utility-bar'
import { StickyBar } from '../layout/sticky-bar'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '../ui/select'
import { SortDirectionButton } from '../ui/sort-direction-button'
import { Switch, SwitchLabel } from '../ui/switch'
import { Tooltip, TooltipTrigger, TooltipContent } from '../ui/tooltip'
import { SearchInput } from '../search-input'
import { ViewTabs } from '../view-tabs'
import { useScreenSize } from '../../hooks/use-screen-size'
import type {
  EntityField,
  EntitySortState,
  EntityView,
} from '../../types/entity-object'

/** The list's text search and its "watched only" switch. */
export interface FilterState {
  search: string
  watched: boolean
}

// `number` is only offered where the app issues numbered objects. Sorting a crm
// by it compared 0 against 0 for every pair, so the option sat in the dropdown
// and did nothing. A view that already stores it keeps it listed either way, or
// the dropdown renders blank next to a list it is genuinely sorting.
function useBuiltInSortOptions(numbered: boolean, activeSortId: string) {
  const { t } = useLingui()
  return useMemo(
    () => [
      { id: 'rank', label: t`Manual` },
      ...(numbered || activeSortId === 'number'
        ? [
            {
              id: 'number',
              label: t({ message: 'Number', context: 'item number' }),
            },
          ]
        : []),
      { id: 'created', label: t`Created` },
      { id: 'updated', label: t`Updated` },
    ],
    [t, numbered, activeSortId]
  )
}

export interface EntityViewOptionsBarProps {
  views: EntityView[]
  fields?: EntityField[]
  filters: FilterState
  onFilterChange: (filters: FilterState) => void
  activeViewId: string
  onViewChange: (viewId: string) => void
  sort: EntitySortState | null
  onSortChange: (sort: EntitySortState) => void
  showSort: boolean
  /**
   * True where the app numbers its objects (projects), which is what makes the
   * built-in Number sort meaningful. Apps without numbering (crm) leave it off.
   */
  numbered?: boolean
}

export function EntityViewOptionsBar({
  views,
  fields,
  filters,
  onFilterChange,
  activeViewId,
  onViewChange,
  sort,
  onSortChange,
  showSort,
  numbered = false,
}: EntityViewOptionsBarProps) {
  const [isMobileControlsOpen, setIsMobileControlsOpen] = useState(false)
  const hasSearchValue = filters.search.trim().length > 0

  // Below `lg` the controls live in a drawer: from 640 px up the inline bar
  // still needs about 950 px for the tabs, search, Watched and sort, so a
  // tablet would scroll it sideways. The drawer only opens while compact and
  // its overlay carries no responsive class, so leaving it open across the
  // breakpoint dims the page with nothing to dismiss. Close it on leaving
  // compact.
  const { size } = useScreenSize()
  const isCompact = size === 'xs' || size === 'sm' || size === 'md'
  useEffect(() => {
    if (!isCompact) setIsMobileControlsOpen(false)
  }, [isCompact])

  // Build sort options: built-in + fields with 'sort' flag.
  // A view's designed default sort can name any field (the design editor lists
  // them all), not just the flagged ones — so keep whatever is currently active
  // in the list, or the dropdown renders blank next to a correctly sorted board.
  const activeSortId = sort?.field || 'rank'
  const sortFieldOptions = useMemo(() => {
    const options = (fields || [])
      .filter((f) => f.flags?.split(',').includes('sort'))
      .map((f) => ({ id: `field:${f.id}`, label: f.name }))
    if (
      activeSortId.startsWith('field:') &&
      !options.some((o) => o.id === activeSortId)
    ) {
      const fieldId = activeSortId.slice('field:'.length)
      const field = (fields || []).find((f) => f.id === fieldId)
      options.push({ id: activeSortId, label: field?.name || fieldId })
    }
    return options
  }, [fields, activeSortId])
  const builtInSortOptions = useBuiltInSortOptions(numbered, activeSortId)

  // Read through the same default the button shows. A view with no stored
  // sort draws ascending, and comparing the missing value itself sent the
  // first tap to ascending again, so it did nothing.
  const nextDirection: EntitySortState['direction'] =
    (sort?.direction || 'asc') === 'asc' ? 'desc' : 'asc'

  const updateSearch = (search: string) => {
    onFilterChange({ ...filters, search })
  }

  const hasActiveMobileControls =
    hasSearchValue ||
    filters.watched ||
    (showSort && (sort?.field || 'rank') !== 'rank') ||
    (showSort && (sort?.direction || 'asc') !== 'asc')

  return (
    <>
      <StickyBar className='border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/90 lg:hidden'>
        <div className='flex items-center'>
          <div className='min-w-0 flex-1 overflow-x-auto no-scrollbar'>
            <div className='flex min-w-max items-center px-4 py-2'>
              <ViewTabs
                variant='pill'
                views={views}
                activeViewId={activeViewId}
                onViewChange={onViewChange}
              />
            </div>
          </div>
          <div className='flex shrink-0 items-center border-s px-2'>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant={hasActiveMobileControls ? 'default' : 'ghost'}
                  size='icon'
                  className='size-9'
                  aria-label={t`Open view controls`}
                  onClick={() => setIsMobileControlsOpen(true)}
                >
                  <SlidersHorizontal className='size-4' />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t`Open view controls`}</TooltipContent>
            </Tooltip>
          </div>
        </div>
      </StickyBar>

      <Drawer
        open={isCompact && isMobileControlsOpen}
        onOpenChange={setIsMobileControlsOpen}
        direction='bottom'
      >
        <DrawerContent onOpenAutoFocus={(event) => event.preventDefault()}>
          <DrawerHeader>
            <DrawerTitle>
              <Trans>View controls</Trans>
            </DrawerTitle>
            <DrawerDescription className='sr-only'>
              <Trans>Search, watch, and sort this view.</Trans>
            </DrawerDescription>
          </DrawerHeader>

          <SearchInput
            aria-label={t`Search`}
            placeholder={t`Search`}
            value={filters.search}
            onValueChange={updateSearch}
          />

          {/* One bordered group, a row per control, the control at the row's
              end: the shape a phone's own settings use. */}
          <div className='divide-y rounded-lg border'>
            <SwitchLabel
              className='min-h-12 px-3'
              label={
                <span className='flex items-center gap-2'>
                  <Eye className='text-muted-foreground size-4 shrink-0' />
                  <Trans>Watched only</Trans>
                </span>
              }
            >
              <Switch
                checked={!!filters.watched}
                onCheckedChange={(watched) =>
                  onFilterChange({ ...filters, watched })
                }
              />
            </SwitchLabel>

            {showSort && (
              <div className='flex min-h-12 items-center gap-2 px-3 py-1.5'>
                <Label
                  id='entity-mobile-view-sort'
                  className='flex shrink-0 items-center gap-2 font-normal'
                >
                  <ArrowUpDown className='text-muted-foreground size-4 shrink-0' />
                  <Trans>Sort</Trans>
                </Label>
                <div className='ms-auto flex min-w-0 items-center gap-2'>
                  <Select
                    value={sort?.field || 'rank'}
                    onValueChange={(value) =>
                      onSortChange({
                        field: value,
                        direction: sort?.direction || 'asc',
                      })
                    }
                  >
                    <SelectTrigger
                      aria-labelledby='entity-mobile-view-sort'
                      className='max-w-44 min-w-0'
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {sortFieldOptions.length > 0 && (
                        <>
                          <SelectGroup>
                            {sortFieldOptions.map((option) => (
                              <SelectItem key={option.id} value={option.id}>
                                {option.label}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                          <SelectSeparator />
                        </>
                      )}
                      <SelectGroup>
                        {builtInSortOptions.map((option) => (
                          <SelectItem key={option.id} value={option.id}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <SortDirectionButton
                    direction={sort?.direction || 'asc'}
                    onToggle={() =>
                      onSortChange({
                        field: sort?.field || 'rank',
                        direction: nextDirection,
                      })
                    }
                    className='shrink-0'
                  />
                </div>
              </div>
            )}
          </div>
        </DrawerContent>
      </Drawer>

      <PageUtilityBar compact scrollable className='hidden lg:block'>
        <ViewTabs
          variant='pill'
          views={views}
          activeViewId={activeViewId}
          onViewChange={onViewChange}
        />

        {/* Views sit with the page title on the left; searching, filtering and
            sorting are actions on what is shown, so they gather on the right. */}
        <div className='ms-auto flex items-center gap-2'>
          <Input
            type='search'
            placeholder={t`Search`}
            value={filters.search}
            onChange={(e) => updateSearch(e.target.value)}
            className='h-9 w-[200px] text-xs'
          />

          <Button
            variant={filters.watched ? 'default' : 'ghost'}
            size='sm'
            className='px-2 text-xs'
            aria-label={t`Toggle watched filter`}
            onClick={() =>
              onFilterChange({ ...filters, watched: !filters.watched })
            }
          >
            <Eye className='size-3.5 sm:me-1' />
            <span>
              <Trans>Watched</Trans>
            </span>
          </Button>

          {showSort && (
            <div className='flex items-center gap-2'>
              <Select
                value={sort?.field || 'rank'}
                onValueChange={(value) =>
                  onSortChange({
                    field: value,
                    direction: sort?.direction || 'asc',
                  })
                }
              >
                <SelectTrigger className='w-[132px] text-xs'>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {sortFieldOptions.length > 0 && (
                    <>
                      <SelectGroup>
                        {sortFieldOptions.map((option) => (
                          <SelectItem key={option.id} value={option.id}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                      <SelectSeparator />
                    </>
                  )}
                  <SelectGroup>
                    {builtInSortOptions.map((option) => (
                      <SelectItem key={option.id} value={option.id}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <SortDirectionButton
                direction={sort?.direction || 'asc'}
                onToggle={() =>
                  onSortChange({
                    field: sort?.field || 'rank',
                    direction: nextDirection,
                  })
                }
                size='sm'
                className='size-9'
              />
            </div>
          )}
        </div>
      </PageUtilityBar>
    </>
  )
}
