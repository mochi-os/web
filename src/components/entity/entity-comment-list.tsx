// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Threaded comment list and composer for the object/class/field apps. The four
// API calls arrive as props; the module behind them is per-app.

import { useCallback, useEffect, useMemo, useState, useRef } from 'react'
import { useLingui } from '@lingui/react/macro'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { MessageSquare } from 'lucide-react'
import type { TransferProgress } from '../../lib/http'
import { EmptyState } from '../ui/empty-state'
import { ListSkeleton } from '../ui/list-skeleton'
import { toast } from '../../lib/toast-utils'
import { ENTITY_LIMIT } from '../../lib/entity-api'
import { GeneralError } from '../../features/errors/general-error'
import { getErrorMessage } from '../../lib/handle-server-error'
import { useAttachmentError } from '../../hooks/use-attachment-error'
import { useAuthStore } from '../../stores/auth-store'
import { useUploadProgress } from '../../hooks/use-upload-progress'
import { textUnchanged } from '../../lib/change-detection'
import { entityAddress, entityAssets } from '../../lib/entity-endpoints'
import { addressByAuthor, findCommentTextInTree } from '../../lib/comment-tree'
import { CommentBox, useDiscardGuard } from '../comment-composer'
import { EntityCommentThread } from './entity-comment-thread'
import { entityCommentsQuery, entityPeopleQuery } from './entity-queries'
import type { EntityComment } from '../../types/entity-object'

export interface EntityCommentListProps {
  containerId: string
  objectId: string
  readOnly?: boolean
  listComments: (
    containerId: string,
    objectId: string
  ) => Promise<{ data: { comments: EntityComment[]; count: number } }>
  listPeople: (
    containerId: string
  ) => Promise<{ data: { people: { id: string; name: string }[] } }>
  /** `mentions`: the ids the comment mentions, as CommentBox gives them. */
  createComment: (
    containerId: string,
    objectId: string,
    content: string,
    parent?: string,
    files?: File[],
    onProgress?: (event: TransferProgress) => void,
    mentions?: string[]
  ) => Promise<unknown>
  /**
   * `files`: added to the comment's attachments. `remove`: ids of the comment's
   * attachments to delete. A text-only edit passes neither.
   */
  updateComment: (
    containerId: string,
    objectId: string,
    commentId: string,
    content: string,
    mentions?: string[],
    files?: File[],
    remove?: string[],
    onProgress?: (event: TransferProgress) => void
  ) => Promise<unknown>
  deleteComment: (
    containerId: string,
    objectId: string,
    commentId: string
  ) => Promise<unknown>
}

export function EntityCommentList({
  containerId,
  objectId,
  readOnly,
  listComments,
  listPeople,
  createComment,
  updateComment,
  deleteComment,
}: EntityCommentListProps) {
  const { t } = useLingui()
  const [newComment, setNewComment] = useState('')
  // The comment box owns its files and reports their count; it is always on
  // screen, so clearing it means remounting it (the key), not closing it.
  const [newFileCount, setNewFileCount] = useState(0)
  const [composerKey, setComposerKey] = useState(0)
  const [replyingTo, setReplyingTo] = useState<string | null>(null)
  const [replyDraft, setReplyDraft] = useState('')
  const [isSendingComment, setIsSendingComment] = useState(false)

  const [replyFileCount, setReplyFileCount] = useState(0)
  const pendingReplyTarget = useRef<string | null>(null)

  const clearComposer = useCallback(() => {
    setNewComment('')
    setNewFileCount(0)
    setComposerKey((key) => key + 1)
  }, [])

  useEffect(() => {
    clearComposer()
    setReplyingTo(null)
    setReplyDraft('')
    setReplyFileCount(0)
  }, [objectId, clearComposer])
  const queryClient = useQueryClient()
  const currentUserId = useAuthStore((s) => s.identity)
  const { progress: uploadProgress, upload } = useUploadProgress()
  const attachmentError = useAttachmentError()

  const { data, isLoading, isError, error, refetch } = useQuery(
    entityCommentsQuery(listComments, containerId, objectId)
  )

  const { data: peopleData } = useQuery(
    entityPeopleQuery(listPeople, containerId)
  )
  const people = peopleData ?? []

  // One avatar address per person across the whole thread: the route names a
  // comment, and any comment on the item answers with its author's picture.
  const avatars = useMemo(
    () =>
      addressByAuthor(data?.comments ?? [], {
        getAuthor: (comment) => comment.author,
        getAddress: (comment) =>
          entityAddress(() => entityAssets.comment(containerId, comment.id)),
        getChildren: (comment) => comment.children,
      }),
    [data, containerId]
  )

  const createMutation = useMutation({
    mutationFn: async ({
      content,
      parent,
      files,
      mentions,
    }: {
      content: string
      parent?: string
      files?: File[]
      mentions: string[]
    }) => {
      if (files?.length) {
        return upload(
          (onProgress) =>
            createComment(
              containerId,
              objectId,
              content,
              parent,
              files,
              onProgress,
              mentions
            ),
          { sizes: files.map((file) => file.size) }
        )
      }
      return createComment(
        containerId,
        objectId,
        content,
        parent,
        files,
        undefined,
        mentions
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['comments', containerId, objectId],
      })
      queryClient.invalidateQueries({
        queryKey: ['object', containerId, objectId],
      })
    },
    onError: (err, sent) => {
      toast.error(
        attachmentError(err, t`Failed to post comment`, sent.files?.length ?? 0)
      )
    },
  })

  const updateMutation = useMutation({
    mutationFn: async ({
      commentId,
      content,
      mentions,
      files,
      remove,
    }: {
      commentId: string
      content: string
      mentions: string[]
      files: File[]
      remove: string[]
    }) => {
      if (files.length > 0) {
        return upload(
          (onProgress) =>
            updateComment(
              containerId,
              objectId,
              commentId,
              content,
              mentions,
              files,
              remove.length > 0 ? remove : undefined,
              onProgress
            ),
          { sizes: files.map((file) => file.size) }
        )
      }
      if (remove.length > 0) {
        return updateComment(
          containerId,
          objectId,
          commentId,
          content,
          mentions,
          undefined,
          remove
        )
      }
      return updateComment(containerId, objectId, commentId, content, mentions)
    },
    // Awaited, so the edit stays open until the comment as saved is in the
    // cache; closing on the response would show the old attachments until the
    // refetch lands.
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['comments', containerId, objectId],
      })
    },
    onError: (err, sent) => {
      toast.error(
        attachmentError(err, t`Failed to update comment`, sent.files.length)
      )
      // A removal the server could not find changed nothing and means the
      // list is out of date: refetched, the edit drops what is already gone.
      if (sent.remove.length > 0) {
        queryClient.invalidateQueries({
          queryKey: ['comments', containerId, objectId],
        })
      }
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async (commentId: string) => {
      return deleteComment(containerId, objectId, commentId)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['comments', containerId, objectId],
      })
      queryClient.invalidateQueries({
        queryKey: ['object', containerId, objectId],
      })
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, t`Failed to delete comment`))
    },
  })

  // Rejects on failure so the box keeps the draft and its attachments staged
  // for Retry; the mutation already reported it.
  const handleCreate = async (
    content: string,
    files: File[] | undefined,
    mentions: string[]
  ) => {
    setIsSendingComment(true)
    try {
      await createMutation.mutateAsync({ content, files, mentions })
      setNewComment('')
    } finally {
      setIsSendingComment(false)
    }
  }

  const handleReply = async (
    parentId: string,
    files: File[] | undefined,
    mentions: string[]
  ) => {
    const trimmed = replyDraft.trim()
    if (!trimmed) return
    await createMutation.mutateAsync({
      content: trimmed,
      parent: parentId,
      files,
      mentions,
    })
    setReplyingTo(null)
    setReplyDraft('')
  }

  // Rejects on failure so the edit stays open with its staged changes; the
  // mutation already reported it.
  const handleEdit = async (
    commentId: string,
    content: string,
    mentions: string[],
    files: File[] = [],
    remove: string[] = []
  ) => {
    const original = findCommentTextInTree(data?.comments ?? [], commentId, {
      getId: (c) => c.id,
      getText: (c) => c.content,
      getChildren: (c) => c.children,
    })
    if (
      files.length === 0 &&
      remove.length === 0 &&
      original !== undefined &&
      textUnchanged(content, original)
    ) {
      return
    }
    await updateMutation.mutateAsync({
      commentId,
      content,
      mentions,
      files,
      remove,
    })
  }

  const handleDelete = (commentId: string) => {
    deleteMutation.mutate(commentId)
  }

  // The page composer is always on screen, so there is nothing to close —
  // discarding clears it in place.
  const hasDraft = newComment.trim().length > 0 || newFileCount > 0

  const { requestClose, discardDialog } = useDiscardGuard({
    hasText: newComment.trim().length > 0,
    hasFiles: newFileCount > 0,
    onDiscard: clearComposer,
    locked: isSendingComment,
  })

  const startReply = useCallback((commentId: string) => {
    setReplyingTo(commentId)
    setReplyFileCount(0)
    const selected = window.getSelection()?.toString().trim()
    if (selected) {
      const quoted =
        selected
          .split('\n')
          .map((line) => `> ${line}`)
          .join('\n') + '\n\n'
      setReplyDraft(quoted)
    } else {
      setReplyDraft('')
    }
  }, [])

  const cancelReply = useCallback(() => {
    setReplyingTo(null)
    setReplyDraft('')
    setReplyFileCount(0)
  }, [])

  // Opening another comment's reply box throws the current draft away, so it
  // asks first, exactly like closing the box does. The guard lives here rather
  // than in the thread because the comment being replied to is not the one
  // whose Reply button was clicked.
  const { requestClose: requestReplySwitch, discardDialog: replySwitchDialog } =
    useDiscardGuard({
      hasText: replyDraft.trim().length > 0,
      hasFiles: replyFileCount > 0,
      onDiscard: () => {
        const next = pendingReplyTarget.current
        pendingReplyTarget.current = null
        if (next) startReply(next)
        else cancelReply()
      },
    })

  const handleStartReply = useCallback(
    (commentId: string) => {
      if (replyingTo && replyingTo !== commentId) {
        pendingReplyTarget.current = commentId
        requestReplySwitch()
        return
      }
      startReply(commentId)
    },
    [replyingTo, requestReplySwitch, startReply]
  )

  if (isLoading) {
    return <ListSkeleton count={3} variant='simple' height='h-12' />
  }

  const comments = data?.comments ?? []

  return (
    <div className='space-y-4'>
      {!readOnly && (
        <div>
          <CommentBox
            key={composerKey}
            value={newComment}
            onValueChange={setNewComment}
            onSubmit={handleCreate}
            maxLength={ENTITY_LIMIT.comment}
            // Cancel only once there is something to discard.
            onClose={hasDraft ? requestClose : undefined}
            onFilesChange={setNewFileCount}
            people={people}
            progress={uploadProgress}
            placeholder={t`Add a comment`}
            rows={3}
          />
          {discardDialog}
        </div>
      )}

      {isError && !data ? (
        // A failed first load is not an item without comments.
        <GeneralError
          error={error}
          minimal
          mode='inline'
          reset={() => {
            void refetch()
          }}
        />
      ) : comments.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title={t`No comments yet`}
          description={t`Start the discussion by adding the first comment.`}
          className='py-4'
        />
      ) : (
        <div className='space-y-1'>
          {comments.map((comment) => (
            <EntityCommentThread
              key={comment.id}
              comment={comment}
              containerId={containerId}
              currentUserId={currentUserId}
              readOnly={!!readOnly}
              people={people}
              replyingTo={replyingTo}
              replyDraft={replyDraft}
              onStartReply={handleStartReply}
              onCancelReply={cancelReply}
              onReplyDraftChange={setReplyDraft}
              onReplyFilesChange={setReplyFileCount}
              onSubmitReply={handleReply}
              uploadProgress={uploadProgress}
              onEdit={handleEdit}
              onDelete={handleDelete}
              avatars={avatars}
            />
          ))}
        </div>
      )}
      {replySwitchDialog}
    </div>
  )
}
