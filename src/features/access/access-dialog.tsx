// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { useState, useEffect } from 'react'
import { Trans } from '@lingui/react/macro'
import { User, UsersRound, Search, Globe, Users, Plus } from 'lucide-react'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '../../components/ui/responsive-dialog'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { Label } from '../../components/ui/label'
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../../components/ui/tabs'
import { Card } from '../../components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select'
import {
  specialSubjects,
  type AccessLevel,
  type Group,
  type UserSearchResult,
} from './types'
import { GeneralError } from '../errors/general-error'
import { t } from '@lingui/core/macro'

export interface AccessDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onAdd: (subject: string, subjectName: string, level: string) => Promise<void>
  levels: AccessLevel[]
  defaultLevel: string
  // Data fetching
  userSearchResults?: UserSearchResult[]
  userSearchLoading?: boolean
  userSearchError?: unknown
  onRetryUserSearch?: () => void
  onUserSearch?: (query: string) => void
  groups?: Group[]
  groupsError?: unknown
  onRetryGroups?: () => void
}

export function AccessDialog({
  open,
  onOpenChange,
  onAdd,
  levels,
  defaultLevel,
  userSearchResults = [],
  userSearchLoading = false,
  userSearchError,
  onRetryUserSearch,
  onUserSearch,
  groups = [],
  groupsError,
  onRetryGroups,
}: AccessDialogProps) {
  const [userSearch, setUserSearch] = useState('')
  const [selectedUser, setSelectedUser] = useState<UserSearchResult | null>(
    null
  )
  const [selectedGroup, setSelectedGroup] = useState<Group | null>(null)
  const [selectedSpecial, setSelectedSpecial] = useState<{
    id: string
    name: string
  } | null>(null)
  const [level, setLevel] = useState(defaultLevel)
  const [activeTab, setActiveTab] = useState<'user' | 'group' | 'special'>(
    'user'
  )
  const [isAdding, setIsAdding] = useState(false)

  // Reset level when dialog opens
  useEffect(() => {
    if (open) {
      setLevel(defaultLevel)
    }
  }, [open, defaultLevel])

  // Trigger user search
  useEffect(() => {
    if (userSearch.length >= 1 && onUserSearch) {
      onUserSearch(userSearch)
    }
  }, [userSearch, onUserSearch])

  // Reset selections when tab changes
  useEffect(() => {
    setSelectedUser(null)
    setSelectedGroup(null)
    setSelectedSpecial(null)
  }, [activeTab])

  const handleAdd = async () => {
    let subject: string
    let subjectName: string

    if (activeTab === 'user' && selectedUser) {
      subject = selectedUser.id
      subjectName = selectedUser.name
    } else if (activeTab === 'group' && selectedGroup) {
      subject = `@${selectedGroup.id}`
      subjectName = selectedGroup.name
    } else if (activeTab === 'special' && selectedSpecial) {
      subject = selectedSpecial.id
      subjectName = selectedSpecial.name
    } else {
      return
    }

    setIsAdding(true)
    try {
      await onAdd(subject, subjectName, level)
      resetAndClose()
    } finally {
      setIsAdding(false)
    }
  }

  const resetAndClose = () => {
    setUserSearch('')
    setSelectedUser(null)
    setSelectedGroup(null)
    setSelectedSpecial(null)
    setLevel(defaultLevel)
    onOpenChange(false)
  }

  const canAdd =
    (activeTab === 'user' && selectedUser) ||
    (activeTab === 'group' && selectedGroup) ||
    (activeTab === 'special' && selectedSpecial)

  const getSelectedName = () => {
    if (activeTab === 'user' && selectedUser) return selectedUser.name
    if (activeTab === 'group' && selectedGroup) return selectedGroup.name
    if (activeTab === 'special' && selectedSpecial) return selectedSpecial.name
    return null
  }

  return (
    <ResponsiveDialog open={open} onOpenChange={resetAndClose}>
      <ResponsiveDialogContent className='sm:max-w-[500px]'>
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>
            <Trans>Add access</Trans>
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            <Trans>Select a user, group, or other rule to grant access.</Trans>
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as typeof activeTab)}
        >
          <TabsList className='grid w-full grid-cols-3'>
            <TabsTrigger value='user'>
              <User className='me-2 h-4 w-4' />
              <Trans>User</Trans>
            </TabsTrigger>
            <TabsTrigger value='group'>
              <UsersRound className='me-2 h-4 w-4' />
              <Trans>Group</Trans>
            </TabsTrigger>
            <TabsTrigger value='special'>
              <Globe className='me-2 h-4 w-4' />
              <Trans>Other</Trans>
            </TabsTrigger>
          </TabsList>

          <TabsContent value='user' className='mt-4'>
            <div className='space-y-4'>
              <div className='grid gap-2'>
                <Label htmlFor='user-search'>
                  <Trans>Search users</Trans>
                </Label>
                <div className='relative'>
                  <Search className='text-muted-foreground absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2' />
                  <Input
                    id='user-search'
                    value={userSearch}
                    onChange={(e) => {
                      setUserSearch(e.target.value)
                      setSelectedUser(null)
                    }}
                    className='ps-10'
                  />
                </div>
              </div>

              {userSearch.length < 1 ? (
                <p className='text-muted-foreground text-center text-sm'>
                  <Trans>Type to search users</Trans>
                </p>
              ) : userSearchError ? (
                <GeneralError
                  error={userSearchError}
                  minimal
                  mode='inline'
                  reset={onRetryUserSearch}
                />
              ) : userSearchLoading ? (
                <p className='text-muted-foreground text-center text-sm'>
                  <Trans>Searching...</Trans>
                </p>
              ) : !userSearchResults.length ? (
                <p className='text-muted-foreground text-center text-sm'>
                  <Trans>No users found</Trans>
                </p>
              ) : (
                <div className='max-h-48 overflow-y-auto rounded-md border'>
                  {userSearchResults.map((user) => (
                    <button
                      type='button'
                      key={user.id}
                      aria-pressed={selectedUser?.id === user.id}
                      className={`focus-visible:ring-ring flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-start outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset ${
                        selectedUser?.id === user.id
                          ? 'bg-hover text-hover-foreground'
                          : 'hover:bg-hover'
                      }`}
                      onClick={() => setSelectedUser(user)}
                    >
                      <User className='h-4 w-4 shrink-0' />
                      <span className='truncate text-sm'>{user.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </TabsContent>

          <TabsContent value='group' className='mt-4'>
            <div className='space-y-4'>
              <Label>
                <Trans>Select group</Trans>
              </Label>
              {groupsError ? (
                <GeneralError
                  error={groupsError}
                  minimal
                  mode='inline'
                  reset={onRetryGroups}
                />
              ) : groups.length === 0 ? (
                <p className='text-muted-foreground text-center text-sm'>
                  <Trans>No groups available</Trans>
                </p>
              ) : (
                <div className='max-h-48 overflow-y-auto rounded-md border'>
                  {groups.map((group) => (
                    <button
                      type='button'
                      key={group.id}
                      aria-pressed={selectedGroup?.id === group.id}
                      className={`focus-visible:ring-ring flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-start outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset ${
                        selectedGroup?.id === group.id
                          ? 'bg-hover text-hover-foreground'
                          : 'hover:bg-hover'
                      }`}
                      onClick={() => setSelectedGroup(group)}
                    >
                      <UsersRound className='h-4 w-4 shrink-0' />
                      <span className='block min-w-0'>
                        <span className='truncate text-sm'>{group.name}</span>
                        {group.description && (
                          <span className='text-muted-foreground block truncate text-xs'>
                            {group.description}
                          </span>
                        )}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </TabsContent>

          <TabsContent value='special' className='mt-4'>
            <div className='space-y-4'>
              <Label>
                <Trans>Select access rule</Trans>
              </Label>
              <div className='space-y-2'>
                {specialSubjects().map((special) => (
                  <Card
                    key={special.id}
                    className={`py-0 transition-colors ${
                      selectedSpecial?.id === special.id
                        ? 'border-primary'
                        : 'hover:bg-hover'
                    }`}
                  >
                    <button
                      type='button'
                      aria-pressed={selectedSpecial?.id === special.id}
                      className='focus-visible:ring-ring flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-start outline-none focus-visible:ring-2'
                      onClick={() => setSelectedSpecial(special)}
                    >
                      {special.id === '*' ? (
                        <Globe className='h-4 w-4 shrink-0' />
                      ) : (
                        <Users className='h-4 w-4 shrink-0' />
                      )}
                      <span className='block min-w-0'>
                        <span className='text-sm font-medium'>
                          {special.name}
                        </span>
                        <span className='text-muted-foreground block text-xs'>
                          {special.description}
                        </span>
                      </span>
                    </button>
                  </Card>
                ))}
              </div>
            </div>
          </TabsContent>
        </Tabs>

        {/* Access level selector - shown when something is selected */}
        {canAdd && (
          <div className='mt-4 space-y-3 border-t pt-4'>
            <p className='text-sm'>
              <Trans>
                Selected:{' '}
                <span className='font-medium'>{getSelectedName()}</span>
              </Trans>
            </p>
            <Select value={level} onValueChange={setLevel}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {levels.map((lvl) => (
                  <SelectItem key={lvl.value} value={lvl.value}>
                    {lvl.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <ResponsiveDialogFooter>
          <Button variant='outline' onClick={resetAndClose}>
            <Trans>Cancel</Trans>
          </Button>
          <Button
            onClick={handleAdd}
            disabled={!canAdd}
            loading={isAdding}
            icon={<Plus className='size-4' />}
          >
            {t`Add`}
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
