// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Client for the object/class/field server API, shared by crm and projects. The
// per-app response shapes arrive as one type bundle:
// createEntityApi<CrmApiShapes>({ request, endpoints, resourceKey: 'crm' })

import type { TransferProgress } from './http'
import type { AppClient } from './create-app-client'
import type { EntityEndpoints } from './entity-endpoints'
import type { AccessRule } from '../features/access/types'
import type {
  EntityActivity,
  EntityAttachment,
  EntityComment,
  EntityObject,
  EntityObjectLink,
  EntityWatcher,
} from '../types/entity-object'

/**
 * The pieces of the API surface that carry an app-specific shape. Everything
 * else in this client is identical between apps and is typed concretely below.
 */
export interface EntityApiShapes {
  /** Row shape in the list response. */
  summary: unknown
  /** Payload of the info endpoint. */
  details: unknown
  /** The app's object type. */
  object: EntityObject
  /** Payload of the single-object endpoint. */
  objectDetail: unknown
  /** Payload of the object-create endpoint. */
  objectCreated: unknown
  /** Body of the entity-create endpoint. */
  createRequest: unknown
  /** Body of the entity-update endpoint. */
  updateRequest: unknown
  /** Plural key the list and recommendation responses are keyed by. */
  listKey: string
}

/** Optional progress and stop for a long transfer, such as a full export. */
export interface EntityTransferOptions {
  onProgress?: (event: TransferProgress) => void
  signal?: AbortSignal
}

export interface EntityApiConfig {
  request: AppClient
  endpoints: EntityEndpoints
  /**
   * Singular key the subscribe and unsubscribe payloads carry. The server names
   * the field after the resource ("crm", "project"), so it cannot be derived.
   */
  resourceKey: string
}

// Response types
export interface EntitySuccessResponse {
  data: {
    success: boolean
  }
}

export interface EntityCreateResponse {
  data: {
    id: string
    fingerprint: string
  }
}

export interface EntityViewCreateResponse {
  data: {
    id: string
    name: string
    viewtype: string
  }
}

export interface EntityObjectListResponse<TObject> {
  data: {
    objects: TObject[]
    watched?: string[]
  }
}

export interface EntityCommentUpdateResponse {
  data: {
    success: boolean
    /**
     * The comment's attachments after the edit. Absent from a server older
     * than attachment edits, so a caller refetches rather than relying on it.
     */
    attachments?: EntityAttachment[]
  }
}

export interface EntityCommentListResponse {
  data: {
    comments: EntityComment[]
    count: number
  }
}

export interface EntityActivityListResponse {
  data: {
    activities: EntityActivity[]
  }
}

export interface EntityAttachmentListResponse {
  data: {
    attachments: EntityAttachment[]
  }
}

export interface EntityWatcherListResponse {
  data: {
    watchers: EntityWatcher[]
    watching: boolean
  }
}

export interface EntityLinkListResponse {
  data: {
    outgoing: EntityObjectLink[]
    incoming: EntityObjectLink[]
  }
}

export interface EntityMoveObjectRequest {
  /** Column field name (e.g. "status" or "column") */
  field?: string
  /** New column value; empty keeps the column */
  value?: string
  /**
   * "true" to clear the column field, with no value: a drop on the column for
   * no value from a column with one
   */
  clear?: string
  /** The object it was dropped directly after, as the list showed them */
  after?: string
  /**
   * The object it was dropped directly before, as the list showed them: the
   * server places it there when `after` is gone or in another column or parent
   */
  before?: string
  /** Swimlane move: the row field and the value the card lands in */
  row?: { field: string; value?: string }
  /** "true" to clear parent (promote child to top-level) */
  promote?: string
  /**
   * New parent, set in the same move as the place among its children: a drop
   * into another parent's children beside one of them
   */
  parent?: string
  /**
   * The parent whose children a reorder moves among, "" for the top level: the
   * server takes `after` and `before` only from those children
   */
  scope?: string
}

export interface EntityCreateObjectRequest {
  class: string
  title?: string
  template?: string
  parent?: string
  /** The new object's other field values, by field. */
  values?: Record<string, string>
}

export interface EntityCreateViewRequest {
  name: string
  viewtype?: 'board' | 'list'
  filter?: string
  columns?: string
  rows?: string
  fields?: string
  sort?: string
  direction?: 'asc' | 'desc'
  classes?: string
  border?: string
  /** The list's own columns to draw, comma-separated: 'class', 'id'. */
  show?: string
}

export type EntityUpdateViewRequest = Partial<EntityCreateViewRequest>

export interface EntityClassCreateResponse {
  data: {
    id: string
    name: string
    sort: number
  }
}

export interface EntityCreateClassRequest {
  name: string
  title?: string
}

export interface EntityUpdateClassRequest {
  name?: string
  title?: string
}

export interface EntityFieldCreateResponse {
  data: {
    id: string
    name: string
    fieldtype: string
    sort: number
  }
}

export interface EntityCreateFieldRequest {
  name: string
  fieldtype?: string
  flags?: string
  multi?: string
  card?: string
  rows?: string
}

export interface EntityUpdateFieldRequest {
  id?: string
  name?: string
  flags?: string
  multi?: string
  card?: string
  min?: string
  max?: string
  pattern?: string
  minlength?: string
  maxlength?: string
  prefix?: string
  suffix?: string
  format?: string
  position?: string
  rows?: string
}

export interface EntityOptionCreateResponse {
  data: {
    id: string
    name: string
    colour: string
    sort: number
  }
}

export interface EntityCreateOptionRequest {
  name: string
  colour?: string
  icon?: string
}

export interface EntityUpdateOptionRequest {
  name?: string
  colour?: string
  icon?: string
}

export interface EntityDirectoryEntry {
  id: string
  name: string
  fingerprint: string
  location?: string
}

export interface EntitySearchResponse {
  data: EntityDirectoryEntry[]
}

export function createEntityApi<TShapes extends EntityApiShapes>({
  request,
  endpoints,
  resourceKey,
}: EntityApiConfig) {
  type TObject = TShapes['object']
  return {
    // List all entities
    list: async (): Promise<{
      data: Record<TShapes['listKey'], TShapes['summary'][]>
    }> => {
      return request.get(endpoints.list)
    },

    // Search for entities in the directory
    search: async (params: {
      search: string
    }): Promise<EntitySearchResponse> => {
      return request.get<EntitySearchResponse>(
        `${endpoints.search}?search=${encodeURIComponent(params.search)}`
      )
    },

    // Create a new entity
    create: async (
      data: TShapes['createRequest']
    ): Promise<EntityCreateResponse> => {
      return request.post<EntityCreateResponse, TShapes['createRequest']>(
        endpoints.create,
        data
      )
    },

    // Get entity details
    get: async (entityId: string): Promise<{ data: TShapes['details'] }> => {
      return request.get(endpoints.information(entityId))
    },

    // Update entity
    update: async (
      entityId: string,
      data: TShapes['updateRequest']
    ): Promise<EntitySuccessResponse> => {
      return request.post<EntitySuccessResponse, TShapes['updateRequest']>(
        endpoints.update(entityId),
        data
      )
    },

    // Delete entity
    delete: async (entityId: string): Promise<EntitySuccessResponse> => {
      return request.post<EntitySuccessResponse>(endpoints.delete(entityId))
    },

    // List entity members (subscribers + owners)
    listPeople: async (
      entityId: string
    ): Promise<{ data: { people: { id: string; name: string }[] } }> => {
      return request.get(endpoints.people(entityId))
    },

    // ============= Object Methods =============

    // List objects
    listObjects: async (
      entityId: string,
      params?: { class?: string; status?: string; parent?: string }
    ): Promise<EntityObjectListResponse<TObject>> => {
      const searchParams = new URLSearchParams()
      if (params?.class) searchParams.set('class', params.class)
      if (params?.status) searchParams.set('status', params.status)
      if (params?.parent !== undefined)
        searchParams.set('parent', params.parent)
      const query = searchParams.toString()
      const url = endpoints.objects(entityId) + (query ? `?${query}` : '')
      return request.get<EntityObjectListResponse<TObject>>(url)
    },

    // Create object
    createObject: async (
      entityId: string,
      data: EntityCreateObjectRequest
    ): Promise<{ data: TShapes['objectCreated'] }> => {
      return request.post<
        { data: TShapes['objectCreated'] },
        EntityCreateObjectRequest
      >(endpoints.objectCreate(entityId), data)
    },

    // Get object
    getObject: async (
      entityId: string,
      objectId: string
    ): Promise<{ data: TShapes['objectDetail'] }> => {
      return request.get<{ data: TShapes['objectDetail'] }>(
        endpoints.object(entityId, objectId)
      )
    },

    // Update object
    updateObject: async (
      entityId: string,
      objectId: string,
      data: { parent?: string; class?: string }
    ): Promise<EntitySuccessResponse> => {
      return request.post<EntitySuccessResponse>(
        endpoints.objectUpdate(entityId, objectId),
        data
      )
    },

    // Delete object
    deleteObject: async (
      entityId: string,
      objectId: string
    ): Promise<EntitySuccessResponse> => {
      return request.post<EntitySuccessResponse>(
        endpoints.objectDelete(entityId, objectId)
      )
    },

    // Move object (change status - for drag-drop)
    moveObject: async (
      entityId: string,
      objectId: string,
      data: EntityMoveObjectRequest
    ): Promise<EntitySuccessResponse> => {
      return request.post<EntitySuccessResponse, EntityMoveObjectRequest>(
        endpoints.objectMove(entityId, objectId),
        data
      )
    },

    // Set single value
    setValue: async (
      entityId: string,
      objectId: string,
      field: string,
      value: string
    ): Promise<EntitySuccessResponse> => {
      return request.post<EntitySuccessResponse>(
        endpoints.valueSet(entityId, objectId, field),
        { value }
      )
    },

    // ============= Link Methods =============

    // List links
    listLinks: async (
      entityId: string,
      objectId: string
    ): Promise<EntityLinkListResponse> => {
      return request.get<EntityLinkListResponse>(
        endpoints.links(entityId, objectId)
      )
    },

    // Create link
    createLink: async (
      entityId: string,
      objectId: string,
      target: string,
      linktype: string
    ): Promise<EntitySuccessResponse> => {
      return request.post<EntitySuccessResponse>(
        endpoints.linkCreate(entityId, objectId),
        { target, linktype }
      )
    },

    // Delete link
    deleteLink: async (
      entityId: string,
      objectId: string,
      target: string,
      linktype: string
    ): Promise<EntitySuccessResponse> => {
      return request.post<EntitySuccessResponse>(
        endpoints.linkDelete(entityId, objectId),
        { target, linktype }
      )
    },

    // ============= Comment Methods =============

    // List comments
    listComments: async (
      entityId: string,
      objectId: string
    ): Promise<EntityCommentListResponse> => {
      return request.get<EntityCommentListResponse>(
        endpoints.comments(entityId, objectId)
      )
    },

    // Create comment
    // `mentions`: the ids of the people the comment mentions (mentionIds),
    // sent as a JSON array whenever given, an empty one included, so the
    // server matches on the ids rather than on the names in the text.
    createComment: async (
      entityId: string,
      objectId: string,
      content: string,
      parent?: string,
      files?: File[],
      onProgress?: (event: TransferProgress) => void,
      mentions?: string[]
    ): Promise<{ data: EntityComment }> => {
      const formData = new FormData()
      formData.append('content', content)
      if (parent) formData.append('parent', parent)
      if (mentions) formData.append('mentions', JSON.stringify(mentions))
      if (files) {
        files.forEach((file) => formData.append('files', file))
      }
      return request.post<{ data: EntityComment }>(
        endpoints.commentCreate(entityId, objectId),
        formData,
        { timeout: 0, onUploadProgress: onProgress }
      )
    },

    // Update comment; `mentions` as createComment sends it. `files` are added
    // to the comment's attachments and `remove` names attachments of the
    // comment to delete, sent as a JSON array. Either one makes the edit
    // multipart, as createComment sends its files; a text-only edit stays a
    // plain body.
    updateComment: async (
      entityId: string,
      objectId: string,
      commentId: string,
      content: string,
      mentions?: string[],
      files?: File[],
      remove?: string[],
      onProgress?: (event: TransferProgress) => void
    ): Promise<EntityCommentUpdateResponse> => {
      const route = endpoints.commentUpdate(entityId, objectId, commentId)
      if (!files?.length && !remove?.length) {
        return request.post<EntityCommentUpdateResponse>(
          route,
          mentions
            ? { content, mentions: JSON.stringify(mentions) }
            : { content }
        )
      }
      const formData = new FormData()
      formData.append('content', content)
      if (mentions) formData.append('mentions', JSON.stringify(mentions))
      if (remove?.length) formData.append('remove', JSON.stringify(remove))
      if (!files?.length) {
        return request.post<EntityCommentUpdateResponse>(route, formData)
      }
      files.forEach((file) => formData.append('files', file))
      return request.post<EntityCommentUpdateResponse>(route, formData, {
        timeout: 0,
        onUploadProgress: onProgress,
      })
    },

    // Delete comment
    deleteComment: async (
      entityId: string,
      objectId: string,
      commentId: string
    ): Promise<EntitySuccessResponse> => {
      return request.post<EntitySuccessResponse>(
        endpoints.commentDelete(entityId, objectId, commentId)
      )
    },

    // ============= Activity Methods =============

    // List activity, newest first. `page` asks for one slice of the history;
    // without it the server answers with its default first page.
    listActivity: async (
      entityId: string,
      objectId: string,
      page?: { limit: number; offset: number }
    ): Promise<EntityActivityListResponse> => {
      const query = page ? `?limit=${page.limit}&offset=${page.offset}` : ''
      return request.get<EntityActivityListResponse>(
        `${endpoints.activity(entityId, objectId)}${query}`
      )
    },

    // ============= Attachment Methods =============

    // Upload attachments
    uploadAttachments: async (
      entityId: string,
      objectId: string,
      files: File[],
      onProgress?: (event: TransferProgress) => void
    ): Promise<EntityAttachmentListResponse> => {
      const formData = new FormData()
      for (const file of files) {
        formData.append('files', file)
      }
      return request.post(
        endpoints.attachmentCreate(entityId, objectId),
        formData,
        { timeout: 0, onUploadProgress: onProgress }
      )
    },

    // List attachments
    listAttachments: async (
      entityId: string,
      objectId: string
    ): Promise<EntityAttachmentListResponse> => {
      return request.get<EntityAttachmentListResponse>(
        endpoints.attachments(entityId, objectId)
      )
    },

    // Delete attachment
    deleteAttachment: async (
      entityId: string,
      objectId: string,
      attachmentId: string
    ): Promise<EntitySuccessResponse> => {
      return request.post<EntitySuccessResponse>(
        endpoints.attachmentDelete(entityId, objectId, attachmentId)
      )
    },

    // Copy attachments of other objects in the container onto an object
    copyAttachments: async (
      entityId: string,
      objectId: string,
      attachments: string[]
    ): Promise<EntityAttachmentListResponse> => {
      return request.post<EntityAttachmentListResponse>(
        endpoints.attachmentCopy(entityId, objectId),
        { attachments: attachments.join(',') }
      )
    },

    // ============= Watcher Methods =============

    // List watchers
    listWatchers: async (
      entityId: string,
      objectId: string
    ): Promise<EntityWatcherListResponse> => {
      return request.get<EntityWatcherListResponse>(
        endpoints.watchers(entityId, objectId)
      )
    },

    // Add watcher (self)
    addWatcher: async (
      entityId: string,
      objectId: string
    ): Promise<EntitySuccessResponse & { data: { watching: boolean } }> => {
      return request.post<
        EntitySuccessResponse & { data: { watching: boolean } }
      >(endpoints.watcherAdd(entityId, objectId))
    },

    // Remove watcher (self)
    removeWatcher: async (
      entityId: string,
      objectId: string
    ): Promise<EntitySuccessResponse & { data: { watching: boolean } }> => {
      return request.post<
        EntitySuccessResponse & { data: { watching: boolean } }
      >(endpoints.watcherRemove(entityId, objectId))
    },

    // ============= Design Import/Export Methods =============

    // Export design as template JSON
    exportDesign: async (
      entityId: string
    ): Promise<{ data: Record<string, unknown> }> => {
      return request.get(endpoints.designExport(entityId))
    },

    // Import design from template JSON or built-in template ID
    importDesign: async (
      entityId: string,
      data: Record<string, unknown>,
      template?: string,
      templateVersion?: number
    ): Promise<EntitySuccessResponse> => {
      const payload: Record<string, string> = {
        template: template || '',
        version: String(templateVersion || 0),
      }
      // Only send data if it has content (for file imports)
      // For built-in templates, the backend loads the template file by template ID
      if (Object.keys(data).length > 0) {
        payload.data = JSON.stringify(data)
      }
      return request.post<EntitySuccessResponse>(
        endpoints.designImport(entityId),
        payload
      )
    },

    // ============= Data Import/Export Methods =============

    // Export data as a zip container: a manifest plus one entry per attachment.
    // Fetched as a blob because the attachment bytes never become JSON - the
    // server streams them into the archive rather than base64-encoding them.
    exportData: async (
      entityId: string,
      options?: EntityTransferOptions
    ): Promise<Blob> => {
      // No timeout, like the imports: a large archive (100 MB and more) takes
      // longer than the client's 30-second default to download, which
      // aborted it after the server had already answered. The caller's signal
      // is the way to stop it instead.
      const response = await request.get<Blob>(endpoints.dataExport(entityId), {
        responseType: 'blob',
        timeout: 0,
        onDownloadProgress: options?.onProgress,
        signal: options?.signal,
      })
      return response as unknown as Blob
    },

    // Import data from JSON
    // Pre-fetch attachment bytes on the server before an export. Remote entities
    // fetch bytes over P2P in bounded rounds; loop until remaining is zero,
    // then call exportData.
    warmExport: async (
      entityId: string,
      options?: Pick<EntityTransferOptions, 'signal'>
    ): Promise<{
      data: { attachments: number; remaining: number; failed?: number }
    }> => {
      // A round can spend up to a minute fetching, past the 30-second default.
      return request.post(
        endpoints.dataExportWarm(entityId),
        {},
        { timeout: 0, signal: options?.signal }
      )
    },

    // Import data from an export file. Uploaded as a multipart file part:
    // form fields cap out at a few megabytes at the HTTP layer, while file
    // parts spool to disk.
    importData: async (
      entityId: string,
      file: Blob,
      onProgress?: (event: TransferProgress) => void,
      design?: boolean,
      signal?: AbortSignal
    ): Promise<{
      data: {
        objects: number
        comments: number
        attachments: number
        links: number
      }
    }> => {
      const form = new FormData()
      form.append('file', file, 'import.zip')
      // A container carries the design its objects were validated against, so a
      // restore applies both in one upload.
      if (design) form.append('design', '1')
      return request.post(endpoints.dataImport(entityId), form, {
        timeout: 0,
        onUploadProgress: onProgress,
        signal,
      })
    },

    // ============= View Methods =============

    // Create view
    createView: async (
      entityId: string,
      data: EntityCreateViewRequest
    ): Promise<EntityViewCreateResponse> => {
      return request.post<EntityViewCreateResponse, EntityCreateViewRequest>(
        endpoints.viewCreate(entityId),
        data
      )
    },

    // Update view
    updateView: async (
      entityId: string,
      viewId: string,
      data: EntityUpdateViewRequest
    ): Promise<EntitySuccessResponse> => {
      // Filter out undefined values before sending
      const cleanData: Record<string, string> = {}
      for (const [key, value] of Object.entries(data)) {
        if (value !== undefined && value !== null) {
          cleanData[key] = value
        }
      }
      return request.post<EntitySuccessResponse, Record<string, string>>(
        endpoints.viewUpdate(entityId, viewId),
        cleanData
      )
    },

    // Delete view
    deleteView: async (
      entityId: string,
      viewId: string
    ): Promise<EntitySuccessResponse> => {
      return request.post<EntitySuccessResponse>(
        endpoints.viewDelete(entityId, viewId)
      )
    },

    // Reorder views
    reorderViews: async (
      entityId: string,
      order: string[]
    ): Promise<EntitySuccessResponse> => {
      return request.post<EntitySuccessResponse>(
        endpoints.viewReorder(entityId),
        { order: order.join(',') }
      )
    },

    // ============= Class Methods =============

    // Create class
    createClass: async (
      entityId: string,
      data: EntityCreateClassRequest
    ): Promise<EntityClassCreateResponse> => {
      return request.post<EntityClassCreateResponse, EntityCreateClassRequest>(
        endpoints.classCreate(entityId),
        data
      )
    },

    // Update class
    updateClass: async (
      entityId: string,
      classId: string,
      data: EntityUpdateClassRequest
    ): Promise<EntitySuccessResponse> => {
      return request.post<EntitySuccessResponse, EntityUpdateClassRequest>(
        endpoints.classUpdate(entityId, classId),
        data
      )
    },

    // Delete class
    deleteClass: async (
      entityId: string,
      classId: string
    ): Promise<EntitySuccessResponse> => {
      return request.post<EntitySuccessResponse>(
        endpoints.classDelete(entityId, classId)
      )
    },

    // ============= Hierarchy Methods =============

    // Set hierarchy
    setHierarchy: async (
      entityId: string,
      classId: string,
      parents: string[]
    ): Promise<EntitySuccessResponse> => {
      // Use _none_ to indicate empty list, since empty string means "can be root"
      const parentsStr = parents.length === 0 ? '_none_' : parents.join(',')
      return request.post<EntitySuccessResponse, { parents: string }>(
        endpoints.hierarchySet(entityId, classId),
        { parents: parentsStr }
      )
    },

    // ============= Field Methods =============

    // Create field
    createField: async (
      entityId: string,
      classId: string,
      data: EntityCreateFieldRequest
    ): Promise<EntityFieldCreateResponse> => {
      return request.post<EntityFieldCreateResponse, EntityCreateFieldRequest>(
        endpoints.fieldCreate(entityId, classId),
        data
      )
    },

    // Update field
    updateField: async (
      entityId: string,
      classId: string,
      fieldId: string,
      data: EntityUpdateFieldRequest
    ): Promise<EntitySuccessResponse> => {
      return request.post<EntitySuccessResponse, EntityUpdateFieldRequest>(
        endpoints.fieldUpdate(entityId, classId, fieldId),
        data
      )
    },

    // Delete field
    deleteField: async (
      entityId: string,
      classId: string,
      fieldId: string
    ): Promise<EntitySuccessResponse> => {
      return request.post<EntitySuccessResponse>(
        endpoints.fieldDelete(entityId, classId, fieldId)
      )
    },

    // Reorder fields
    reorderFields: async (
      entityId: string,
      classId: string,
      order: string[]
    ): Promise<EntitySuccessResponse> => {
      return request.post<EntitySuccessResponse>(
        endpoints.fieldReorder(entityId, classId),
        { order: order.join(',') }
      )
    },

    // ============= Option Methods =============

    // Create option
    createOption: async (
      entityId: string,
      classId: string,
      fieldId: string,
      data: EntityCreateOptionRequest
    ): Promise<EntityOptionCreateResponse> => {
      return request.post<
        EntityOptionCreateResponse,
        EntityCreateOptionRequest
      >(endpoints.optionCreate(entityId, classId, fieldId), data)
    },

    // Update option
    updateOption: async (
      entityId: string,
      classId: string,
      fieldId: string,
      optionId: string,
      data: EntityUpdateOptionRequest
    ): Promise<EntitySuccessResponse> => {
      return request.post<EntitySuccessResponse, EntityUpdateOptionRequest>(
        endpoints.optionUpdate(entityId, classId, fieldId, optionId),
        data
      )
    },

    // Delete option
    deleteOption: async (
      entityId: string,
      classId: string,
      fieldId: string,
      optionId: string
    ): Promise<EntitySuccessResponse> => {
      return request.post<EntitySuccessResponse>(
        endpoints.optionDelete(entityId, classId, fieldId, optionId)
      )
    },

    // Reorder options
    reorderOptions: async (
      entityId: string,
      classId: string,
      fieldId: string,
      order: string[]
    ): Promise<EntitySuccessResponse> => {
      return request.post<EntitySuccessResponse>(
        endpoints.optionReorder(entityId, classId, fieldId),
        { order: order.join(',') }
      )
    },

    // ============================================================================
    // Remote entitys (Subscribe)
    // ============================================================================

    // Probe a remote entity by URL
    probe: async (
      url: string
    ): Promise<{
      data: {
        id: string
        name: string
        description: string
        prefix: string
        fingerprint: string
        class: string
        server?: string
        /** owner's peer from a mochi:// share-link probe; subscribe pins the same peer. */
        peer?: string
        remote: boolean
      }
    }> => {
      return request.post(endpoints.probe, { url })
    },

    // Get recommended entities
    recommendations: async (): Promise<{
      data: Record<
        TShapes['listKey'],
        Array<{
          id: string
          name: string
          blurb: string
          fingerprint: string
          server: string
        }>
      >
    }> => {
      return request.get(endpoints.recommendations)
    },

    // Subscribe to a remote entity
    subscribe: async (
      entityId: string,
      server?: string,
      peer?: string
    ): Promise<{ data: { fingerprint: string } }> => {
      return request.post(endpoints.subscribe, {
        [resourceKey]: entityId,
        server,
        peer,
      })
    },

    // Produce a mochi://<peer>/<entity> share link for a entity the caller owns.
    share: async (
      entityId: string
    ): Promise<{ data: { link: string; peer: string } }> => {
      return request.post(endpoints.share(entityId), {})
    },

    // Unsubscribe from a remote entity
    unsubscribe: async (
      entityId: string
    ): Promise<{ data: { success: boolean } }> => {
      return request.post(endpoints.unsubscribe, {
        [resourceKey]: entityId,
      })
    },

    // ============================================================================
    // Access Control
    // ============================================================================

    // Get access rules for a entity
    getAccessRules: async (
      entityId: string
    ): Promise<{
      data: {
        rules: AccessRule[]
        owner: { id: string; name: string }
      }
    }> => {
      return request.get(endpoints.access(entityId))
    },

    // Set access level for a subject
    setAccessLevel: async (
      entityId: string,
      subject: string,
      level: string
    ): Promise<{ data: { success: boolean } }> => {
      return request.post(endpoints.accessSet(entityId), {
        subject,
        level,
      })
    },

    // Revoke access for a subject
    revokeAccess: async (
      entityId: string,
      subject: string
    ): Promise<{ data: { success: boolean } }> => {
      return request.post(endpoints.accessRevoke(entityId), {
        subject,
      })
    },

    // Search users (for adding access rules)
    searchUsers: async (
      query: string
    ): Promise<{
      data: { results: { id: string; name: string; fingerprint: string }[] }
    }> => {
      return request.get(
        `${endpoints.usersSearch}?search=${encodeURIComponent(query)}`
      )
    },

    // List groups (for adding access rules)
    listGroups: async (): Promise<{
      data: { groups: { id: string; name: string }[] }
    }> => {
      return request.get(endpoints.groups)
    },
  }
}

/** The length caps the entity apps' servers enforce, so an input stops where a 400 would start. */
export const ENTITY_LIMIT = {
  name: 100,
  description: 10000,
  comment: 50000,
} as const

/**
 * Whether text may stand as a structural id (a field's, an option's): letters
 * and their marks of any script (a vowel sign of Devanagari or Thai is part of
 * the word), decimal digits, "_" and "-", the characters the servers'
 * structural_id keeps when it mints one. An id is a key, a URL segment and an
 * element of a comma-separated list, so nothing else may stand in one.
 */
export function isStructuralId(text: string): boolean {
  return /^[\p{L}\p{M}\p{Nd}_-]+$/u.test(text)
}
