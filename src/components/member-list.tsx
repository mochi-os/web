// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { useMemo } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { Ban, LogOut, UserMinus } from 'lucide-react'
import { Button } from './ui/button'
import { ListSkeleton } from './ui/list-skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'
import { EntityAvatar } from './entity-avatar'
import { GeneralError } from '../features/errors/general-error'
import { naturalCompare } from '../lib/utils'

export interface MemberListMember {
  id: string
  name: string
  // What else the app says of the member - their role in a room, say - shown
  // beside their name in the app's own words.
  detail?: string
}

export interface MemberListProps {
  members: MemberListMember[]
  // Marks this member's row "(you)" and pins it under the owner. Leave it out
  // where the row already says Owner and only the owner can see the list; it
  // would restate the tag.
  currentUserId?: string
  // Pinned first, tagged Owner, never removable.
  ownerId?: string
  // Avatar and style URLs. Apps without a person-asset route leave it out and
  // the rows show initials.
  avatarUrls?: (id: string) => { src: string; styleUrl?: string }
  // Omitted, no row offers a removal.
  onRemove?: (member: MemberListMember) => void
  // Omitted, no row offers a block. Shown beside the removal.
  onBlock?: (member: MemberListMember) => void
  // Offered on the current user's own row in place of a removal.
  leave?: { label: string; onClick: () => void }
  disabled?: boolean
  isLoading?: boolean
  error?: unknown
  onRetry?: () => void
}

// The row action stays hidden until the row is hovered or focused so a long
// list reads as names, not a column of buttons. Touch screens cannot hover,
// so it is always shown there.
const ACTION_CLASS =
  'text-muted-foreground size-8 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100'

export function MemberList({
  members,
  currentUserId,
  ownerId,
  avatarUrls,
  onRemove,
  onBlock,
  leave,
  disabled = false,
  isLoading = false,
  error,
  onRetry,
}: MemberListProps) {
  const { t } = useLingui()

  const sorted = useMemo(
    () =>
      [...members].sort((a, b) => {
        if (a.id === ownerId) return -1
        if (b.id === ownerId) return 1
        if (a.id === currentUserId) return -1
        if (b.id === currentUserId) return 1
        // A member the server sent no name for sorts after the named ones;
        // an entity id is no name to sort by.
        if (!a.name || !b.name) return (a.name ? 0 : 1) - (b.name ? 0 : 1)
        return naturalCompare(a.name, b.name)
      }),
    [members, ownerId, currentUserId]
  )

  if (error) {
    return <GeneralError error={error} minimal mode='inline' reset={onRetry} />
  }
  if (isLoading) {
    // Same height and spacing as the rows below, so the list does not jump
    // when it loads.
    return (
      <ListSkeleton
        variant='simple'
        height='h-12'
        count={3}
        className='gap-1 py-1'
      />
    )
  }

  return (
    <ul className='space-y-1 py-1'>
      {sorted.map((member) => {
        // Read as unknown, as the comment thread and the activity list do,
        // and the row's buttons name the act alone.
        const name = member.name || t`Unknown`
        const removeLabel = member.name ? t`Remove ${name}` : t`Remove member`
        const blockLabel = member.name ? t`Block ${name}` : t`Block member`
        const isOwner = member.id === ownerId
        const isSelf = member.id === currentUserId
        const urls = avatarUrls?.(member.id)

        let action: React.ReactNode = null
        if (isOwner) {
          action = (
            <span className='text-muted-foreground shrink-0 text-sm'>
              <Trans>Owner</Trans>
            </span>
          )
        } else if (isSelf) {
          if (leave) {
            action = (
              <Button
                variant='ghost'
                size='icon'
                aria-label={leave.label}
                disabled={disabled}
                onClick={leave.onClick}
                className={ACTION_CLASS}
              >
                <LogOut className='size-4' />
              </Button>
            )
          }
        } else if (onRemove || onBlock) {
          action = (
            <div className='flex shrink-0 items-center'>
              {onRemove && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant='ghost'
                      size='icon'
                      aria-label={removeLabel}
                      disabled={disabled}
                      onClick={() => onRemove(member)}
                      className={ACTION_CLASS}
                    >
                      <UserMinus className='size-4' />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{removeLabel}</TooltipContent>
                </Tooltip>
              )}
              {onBlock && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant='ghost'
                      size='icon'
                      aria-label={blockLabel}
                      disabled={disabled}
                      onClick={() => onBlock(member)}
                      className={ACTION_CLASS}
                    >
                      <Ban className='size-4' />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{blockLabel}</TooltipContent>
                </Tooltip>
              )}
            </div>
          )
        }

        return (
          <li
            key={member.id}
            className='group hover:bg-hover flex min-h-12 items-center justify-between gap-3 rounded-lg px-3 py-2 transition-colors'
          >
            <div className='flex min-w-0 items-center gap-3'>
              <EntityAvatar
                src={urls?.src ?? null}
                styleUrl={urls?.styleUrl ?? null}
                seed={member.id}
                name={member.name || undefined}
                size='md'
              />
              <span className='truncate font-medium'>{name}</span>
              {member.detail && (
                <span className='text-muted-foreground shrink-0 text-xs'>
                  {member.detail}
                </span>
              )}
              {isSelf && (
                <span className='text-muted-foreground shrink-0 text-xs'>
                  <Trans>(you)</Trans>
                </span>
              )}
            </div>
            {action}
          </li>
        )
      })}
    </ul>
  )
}
