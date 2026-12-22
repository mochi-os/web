// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Recursive threaded comment for the object/class/field apps. Actions are
// hover-revealed inline on desktop and collapsed behind a dropdown below the md
// breakpoint, where there is no hover to reveal them with.

import { useCallback, useEffect, useRef, useState } from 'react'
import { Trans } from '@lingui/react/macro'
import { t, plural } from '@lingui/core/macro'
import {
  Check,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Reply,
  Trash2,
} from 'lucide-react'
import { Button } from '../ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { UploadProgress } from '../ui/upload-progress'
import { AttachmentComposer, type ComposerItem } from '../attachment-composer'
import { CommentTreeLayout } from '../comment-tree-layout'
import { ConfirmDialog } from '../confirm-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { EntityAvatar } from '../entity-avatar'
import { useFormat } from '../../hooks/use-format'
import { useImageObjectUrls } from '../../hooks/use-image-object-urls'
import { entityAddress, entityAssets } from '../../lib/entity-endpoints'
import { authenticatedUrl } from '../../lib/shell-bridge'
import {
  isImage,
  isMedia,
  isVideo,
  pendingFileKey,
  removePendingFile,
} from '../../lib/attachment-utils'
import { mergePendingFiles } from '../../lib/composer-files'
import { cn } from '../../lib/utils'
import { mentionIds } from '../mention-query'
import {
  MentionTextarea,
  renderMentions,
  type MentionUser,
} from '../mention-textarea'
import { ENTITY_LIMIT } from '../../lib/entity-api'
import { textUnchanged } from '../../lib/change-detection'
import {
  CommentBox,
  dropActiveClass,
  useComposerDrop,
  useDiscardGuard,
} from '../comment-composer'
import type { Upload } from '../../hooks/use-upload-progress'
import { EntityCommentAttachments } from './entity-comment-attachments'
import type { EntityComment } from '../../types/entity-object'

interface Person {
  id: string
  name: string
}

export interface EntityCommentThreadProps {
  comment: EntityComment
  containerId: string
  currentUserId?: string
  readOnly: boolean
  replyingTo: string | null
  replyDraft: string
  onStartReply: (commentId: string) => void
  onCancelReply: () => void
  onReplyDraftChange: (value: string) => void
  /** Reports how many files this comment has staged while it is the one being
   * replied to, so the list can warn before a switch throws them away. */
  onReplyFilesChange?: (count: number) => void
  /** `mentions`: the ids the reply mentions, as CommentBox gives them. */
  onSubmitReply: (
    commentId: string,
    files: File[] | undefined,
    mentions: string[]
  ) => void | Promise<void>
  /** Byte progress of the reply upload, when the caller tracks it */
  uploadProgress?: Upload | null
  /**
   * `mentions`: the ids of the people picked from the mention list while
   * editing whose token the text still holds (mentionIds). `files`: added to
   * the comment's attachments. `remove`: ids of its attachments to delete.
   * Reject to keep the edit open with its staged changes; the caller reports
   * the failure.
   */
  onEdit: (
    commentId: string,
    content: string,
    mentions: string[],
    files: File[],
    remove: string[]
  ) => void | Promise<void>
  onDelete: (commentId: string) => void
  people?: Person[]
  depth?: number
  /**
   * One asset address per person across the list (`addressByAuthor`), so a
   * person's avatar and style are fetched once, not once per comment.
   */
  avatars?: ReadonlyMap<string, string>
}

export function EntityCommentThread({
  comment,
  containerId,
  currentUserId,
  readOnly,
  replyingTo,
  replyDraft,
  onStartReply,
  onCancelReply,
  onReplyDraftChange,
  onReplyFilesChange,
  onSubmitReply,
  uploadProgress,
  onEdit,
  onDelete,
  people = [],
  depth = 0,
  avatars,
}: EntityCommentThreadProps) {
  const [collapsed, setCollapsed] = useState(false)
  // The editor holds the draft and mounts only while editing, so closing it
  // drops the text, files and removals it staged.
  const [editing, setEditing] = useState(false)
  const startEdit = () => setEditing(true)
  const [deleting, setDeleting] = useState(false)
  // The reply box owns its files and reports their count; the guard here and
  // the one in the list (which arbitrates switching between reply boxes) read
  // it. The box mounts only while replying, so closing drops the files.
  const [replyFileCount, setReplyFileCount] = useState(0)
  const [isSubmittingReply, setIsSubmittingReply] = useState(false)
  const { formatTimestamp } = useFormat()

  const isReplying = replyingTo === comment.id

  // Rejects on failure so the box keeps its files for Retry; the mutation
  // already reported it.
  const handleSubmitReply = useCallback(
    async (_body: string, files: File[] | undefined, mentions: string[]) => {
      setIsSubmittingReply(true)
      try {
        await onSubmitReply(comment.id, files, mentions)
      } finally {
        setIsSubmittingReply(false)
      }
    },
    [onSubmitReply, comment.id]
  )

  const handleReplyFilesChange = useCallback(
    (count: number) => {
      setReplyFileCount(count)
      onReplyFilesChange?.(count)
    },
    [onReplyFilesChange]
  )

  useEffect(() => {
    if (!isReplying) setReplyFileCount(0)
  }, [isReplying])

  const { requestClose: requestCloseReply, discardDialog } = useDiscardGuard({
    hasText: replyDraft.trim().length > 0,
    hasFiles: replyFileCount > 0,
    onDiscard: onCancelReply,
    locked: isSubmittingReply,
  })

  const hasChildren = comment.children && comment.children.length > 0
  const canEdit = currentUserId === comment.author && !readOnly
  const canDelete = currentUserId === comment.author && !readOnly

  const getTotalDescendants = (c: EntityComment): number => {
    if (!c.children) return 0
    return (
      c.children.length +
      c.children.reduce((acc, child) => acc + getTotalDescendants(child), 0)
    )
  }
  const totalDescendants = getTotalDescendants(comment)

  const timestamp = formatTimestamp(comment.created)
  // A comment the server could not name its author for reads as unknown, as
  // the activity list does; the author's entity id is no name.
  const author = comment.name || t`Unknown`

  const assets =
    avatars?.get(comment.author) ??
    entityAddress(() => entityAssets.comment(containerId, comment.id))
  const assetUrl = (slot: string) => assets && `${assets}/${slot}`
  const avatar = (
    <EntityAvatar
      src={assetUrl('avatar')}
      styleUrl={assetUrl('style')}
      seed={comment.author}
      name={comment.name || undefined}
      size='xs'
      className='z-10'
    />
  )

  const collapsedContent = (
    <div className='flex h-5 items-center gap-2 py-0.5 text-xs select-none'>
      <span className='text-muted-foreground font-medium'>{author}</span>
      <span className='text-muted-foreground'>&middot;</span>
      <span className='text-muted-foreground'>{timestamp}</span>
      <button
        type='button'
        onClick={() => setCollapsed(false)}
        className='text-primary ms-2 flex cursor-pointer items-center gap-1 hover:underline'
      >
        {totalDescendants > 0 ? (
          <span>
            {plural(totalDescendants, {
              one: '# reply',
              other: '+# more replies',
            })}
          </span>
        ) : (
          <span className='text-muted-foreground italic'>
            <Trans>(expand)</Trans>
          </span>
        )}
      </button>
    </div>
  )

  const content = (
    <div className='space-y-1.5'>
      <div className='group/row'>
        <div
          data-comment-header=''
          className='flex h-5 items-center gap-2 text-xs'
        >
          <span className='text-foreground font-medium'>{author}</span>
          <span className='text-muted-foreground'>&middot;</span>
          <span className='text-muted-foreground'>{timestamp}</span>
          {comment.edited > 0 && (
            <span className='text-muted-foreground italic'>
              <Trans>(edited)</Trans>
            </span>
          )}
          {/* Phones: the menu ends the name row. A row of its own under the
              text would cost every comment a line for one icon. */}
          {!readOnly && (
            <div className='ms-auto md:hidden'>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type='button'
                    aria-label={t`Comment actions`}
                    className='text-muted-foreground hover:bg-hover -my-1 rounded-full p-1 transition-colors'
                  >
                    <MoreHorizontal className='size-4' />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align='end'>
                  <DropdownMenuItem onClick={() => onStartReply(comment.id)}>
                    <Reply className='me-2 size-4' />
                    <Trans>Reply</Trans>
                  </DropdownMenuItem>
                  {canEdit && (
                    <DropdownMenuItem onClick={startEdit}>
                      <Pencil className='me-2 size-4' />
                      <Trans>Edit</Trans>
                    </DropdownMenuItem>
                  )}
                  {canDelete && (
                    <DropdownMenuItem
                      className='text-destructive focus:text-destructive'
                      onClick={() => setDeleting(true)}
                    >
                      <Trash2 className='me-2 size-4' />
                      <Trans>Delete</Trans>
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
        </div>

        {editing ? (
          <EntityCommentEditor
            comment={comment}
            containerId={containerId}
            people={people}
            progress={uploadProgress}
            onSave={(content, mentions, files, remove) =>
              onEdit(comment.id, content, mentions, files, remove)
            }
            onClose={() => setEditing(false)}
          />
        ) : (
          <>
            <p className='text-foreground text-sm leading-relaxed whitespace-pre-wrap'>
              {renderMentions(comment.content)}
            </p>
            <EntityCommentAttachments
              attachments={comment.attachments}
              containerId={containerId}
            />
          </>
        )}

        {!readOnly && (
          <div className='hidden min-h-7 items-center gap-2 pt-0.5 md:flex'>
            {/* From md up: inline actions, revealed on hover */}
            <div className='pointer-events-none hidden items-center gap-1 opacity-0 transition-opacity group-hover/row:pointer-events-auto group-hover/row:opacity-100 group-focus-within/row:pointer-events-auto group-focus-within/row:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100 md:flex'>
              <button
                type='button'
                className='text-muted-foreground hover:bg-hover hover:text-foreground inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs transition-colors'
                onClick={() => onStartReply(comment.id)}
              >
                <Reply className='size-3' />
                <span>
                  <Trans>Reply</Trans>
                </span>
              </button>

              {canEdit && (
                <button
                  type='button'
                  className='text-muted-foreground hover:bg-hover hover:text-foreground inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs transition-colors'
                  onClick={startEdit}
                >
                  <Pencil className='size-3' />
                  <span>
                    <Trans>Edit</Trans>
                  </span>
                </button>
              )}

              {canDelete && (
                <button
                  type='button'
                  className='text-muted-foreground hover:bg-hover hover:text-foreground inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs transition-colors'
                  onClick={() => setDeleting(true)}
                >
                  <Trash2 className='size-3' />
                  <span>
                    <Trans>Delete</Trans>
                  </span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {isReplying && (
        <CommentBox
          kind='reply'
          className='mt-2 border-t pt-2'
          value={replyDraft}
          onValueChange={onReplyDraftChange}
          onSubmit={handleSubmitReply}
          onClose={requestCloseReply}
          onFilesChange={handleReplyFilesChange}
          people={people}
          progress={uploadProgress}
          placeholder={comment.name ? t`Reply to ${comment.name}` : t`Reply`}
          autoFocus
        />
      )}

      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t`Delete comment`}
        desc={t`Are you sure you want to delete this comment? This will also delete all replies.`}
        confirmText={t`Delete`}
        icon={<Trash2 className='size-4' />}
        destructive
        handleConfirm={() => {
          onDelete(comment.id)
          setDeleting(false)
        }}
      />
      {discardDialog}
    </div>
  )

  const children = hasChildren ? (
    <>
      {comment.children.map((child) => (
        <EntityCommentThread
          key={child.id}
          comment={child}
          containerId={containerId}
          currentUserId={currentUserId}
          readOnly={readOnly}
          replyingTo={replyingTo}
          replyDraft={replyDraft}
          onStartReply={onStartReply}
          onCancelReply={onCancelReply}
          onReplyDraftChange={onReplyDraftChange}
          onReplyFilesChange={onReplyFilesChange}
          onSubmitReply={onSubmitReply}
          uploadProgress={uploadProgress}
          onEdit={onEdit}
          onDelete={onDelete}
          people={people}
          depth={depth + 1}
          avatars={avatars}
        />
      ))}
    </>
  ) : null

  return (
    <CommentTreeLayout
      depth={depth}
      isCollapsed={collapsed}
      onToggleCollapse={() => setCollapsed(!collapsed)}
      hasChildren={hasChildren}
      avatar={avatar}
      content={content}
      collapsedContent={collapsedContent}
    >
      {children}
    </CommentTreeLayout>
  )
}

interface EntityCommentEditorProps {
  comment: EntityComment
  containerId: string
  people: Person[]
  /** Byte progress of the save's upload, when the caller tracks it. */
  progress?: Upload | null
  /** Rejects on failure, which keeps the editor open with what it staged. */
  onSave: (
    content: string,
    mentions: string[],
    files: File[],
    remove: string[]
  ) => void | Promise<void>
  onClose: () => void
}

/**
 * The edit box of one comment: its text, the attachments it keeps, the files
 * it gains and the attachments it loses, all staged here until Save.
 */
function EntityCommentEditor({
  comment,
  containerId,
  people,
  progress,
  onSave,
  onClose,
}: EntityCommentEditorProps) {
  const [body, setBody] = useState(comment.content)
  // The people picked from the mention list during this edit.
  const [picked, setPicked] = useState<MentionUser[]>([])
  const [files, setFiles] = useState<File[]>([])
  // Ids of the comment's attachments staged for removal.
  const [removed, setRemoved] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const previewUrls = useImageObjectUrls(files)
  const fileRef = useRef<HTMLInputElement>(null)

  const attachments = comment.attachments ?? []
  const kept = attachments.filter((a) => !removed.includes(a.id))
  // Read off the comment as it is now, so an attachment gone since it was
  // staged is not named to the server, which would refuse the whole edit.
  const removing = attachments
    .filter((a) => removed.includes(a.id))
    .map((a) => a.id)

  const trimmed = body.trim()
  const changed =
    !textUnchanged(trimmed, comment.content) ||
    files.length > 0 ||
    removing.length > 0

  const addFiles = useCallback((incoming: File[]) => {
    setFailed(false)
    setFiles((previous) => mergePendingFiles(previous, incoming))
  }, [])

  const { isDragActive, dropzoneProps } = useComposerDrop({
    onFiles: addFiles,
    disabled: saving,
  })

  const save = async () => {
    if (!trimmed || saving) return
    if (!changed) {
      onClose()
      return
    }
    setSaving(true)
    setFailed(false)
    try {
      await onSave(trimmed, mentionIds(trimmed, picked), files, removing)
    } catch {
      // The caller reported the failure; the edit stays as staged.
      setFailed(true)
      setSaving(false)
      return
    }
    setSaving(false)
    onClose()
  }

  // Saved attachments first, then the new files: only the new files go into
  // the body, in this order, so a file's slice is its rank among them.
  const items: ComposerItem[] = [
    ...kept.map((attachment) => {
      const thumbnail = isImage(attachment.type)
        ? entityAddress(() =>
            entityAssets.attachment(containerId, attachment.id, 'thumbnail')
          )
        : undefined
      return {
        key: attachment.id,
        name: attachment.name,
        size: attachment.size,
        type: attachment.type,
        previewUrl: thumbnail ? authenticatedUrl(thumbnail) : null,
        // Not part of the upload, so still while the new files pulse.
        state: 'idle' as const,
      }
    }),
    ...files.map((file, index) => ({
      key: pendingFileKey(file),
      name: file.name,
      size: file.size,
      type: file.type,
      previewUrl: isMedia(file.type) ? previewUrls[index] : null,
      previewKind: isVideo(file.type) ? ('video' as const) : ('image' as const),
      progress: progress?.slices?.[index],
    })),
  ]

  const removeItem = (index: number) => {
    if (index < kept.length) {
      const id = kept[index].id
      setRemoved((previous) => [...previous, id])
      return
    }
    const file = files[index - kept.length]
    if (file) setFiles((previous) => removePendingFile(previous, file))
  }

  const attachLabel = comment.parent
    ? t`Attach reply files`
    : t`Attach comment files`

  return (
    <div
      data-comment-editor=''
      className={cn('space-y-2', isDragActive && dropActiveClass)}
      {...dropzoneProps}
    >
      <MentionTextarea
        className='placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50'
        value={body}
        onValueChange={(next) => {
          setFailed(false)
          setBody(next)
        }}
        maxLength={ENTITY_LIMIT.comment}
        rows={3}
        autoFocus
        disabled={saving}
        people={people}
        onMentionSelect={(person) =>
          setPicked((previous) =>
            previous.some((other) => other.id === person.id)
              ? previous
              : [...previous, person]
          )
        }
      />
      <AttachmentComposer
        items={items}
        layout='grid'
        preview='tile'
        groupMedia
        // Red and Retry describe files that did not go; a failed edit with
        // none has only the toast to say so, as a comment without files does.
        state={
          saving ? 'uploading' : failed && files.length > 0 ? 'error' : 'idle'
        }
        onRemove={removeItem}
        onRetry={trimmed ? () => void save() : undefined}
      />
      {saving && files.length > 0 && (
        <UploadProgress progress={progress ?? null} />
      )}
      <div className='flex items-center justify-end gap-2'>
        <input
          ref={fileRef}
          type='file'
          multiple
          onChange={(event) => {
            if (event.target.files) addFiles(Array.from(event.target.files))
            event.target.value = ''
          }}
          className='hidden'
        />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type='button'
              variant='ghost'
              size='icon'
              className='size-7'
              onClick={() => fileRef.current?.click()}
              disabled={saving}
              aria-label={attachLabel}
            >
              <Paperclip className='size-4' />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{attachLabel}</TooltipContent>
        </Tooltip>
        <Button
          variant='outline'
          size='sm'
          className='h-7 text-xs'
          onClick={onClose}
          disabled={saving}
        >
          <Trans>Cancel</Trans>
        </Button>
        <Button
          size='sm'
          className='h-7 text-xs'
          disabled={!trimmed || !changed}
          loading={saving}
          icon={<Check className='size-4' />}
          onClick={() => void save()}
        >
          <Trans>Save</Trans>
        </Button>
      </div>
    </div>
  )
}
