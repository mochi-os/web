// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// The object detail sheet for the object/class/field apps (crm, projects). Both
// apps carried a copy of this; 325 of the smaller file's 472 code lines matched.
// Every network call arrives on one `api` prop, which both apps satisfy by
// passing the object `createEntityApi` returns.
//
// The two things the apps do differently are driven by data, not by flags:
// the readable-id line appears when the object has a `readable`, and the
// merge-requests tab arrives through `extraTabs`.

import { useState, useEffect, useRef, useMemo, type ReactNode } from 'react'
import { Trans } from '@lingui/react/macro'
import { t } from '@lingui/core/macro'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Copy,
  Eye,
  EyeOff,
  Link,
  Trash2,
  MessageSquare,
  Activity,
  Settings2,
} from 'lucide-react'
import { Button } from '../ui/button'
import { CopyButton } from '../ui/copy-button'
import { ConfirmDialog } from '../confirm-dialog'
import { SidePanel, SidePanelBody, SidePanelHeader } from '../ui/side-panel'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { ListSkeleton } from '../ui/list-skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs'
import { GeneralError } from '../../features/errors/general-error'
import { naturalCompare } from '../../lib/utils'
import { toast } from '../../lib/toast-utils'
import { getErrorMessage } from '../../lib/handle-server-error'
import { optimistic } from '../../lib/optimistic'
import { textUnchanged } from '../../lib/change-detection'
import {
  entityObjectTitle,
  type EntityTitleObject,
} from '../../lib/entity-title'
import { canWrite, canComment } from '../../lib/entity-access'
import { countEntityDescendants } from '../../lib/entity-tree'
import { useShellOverlay } from '../../hooks/use-shell-overlay'
import { EntityFieldEditor } from './entity-field-editor'
import {
  entityAttachmentsQuery,
  entityCommentsQuery,
  entityObjectsQuery,
  entityPeopleQuery,
} from './entity-queries'
import {
  EntityCommentList,
  type EntityCommentListProps,
} from './entity-comment-list'
import {
  EntityActivityList,
  type EntityActivityListProps,
} from './entity-activity-list'
import {
  EntityObjectAttachments,
  type EntityObjectAttachmentsProps,
} from './entity-object-attachments'
import {
  EntityObjectLinks,
  type EntityObjectLinksProps,
} from './entity-object-links'
import { entityAddress, entityAssets } from '../../lib/entity-endpoints'
import type { Person } from '../person-picker'
import type {
  EntityAccess,
  EntityDesign,
  EntityObject,
  EntityObjectCopy,
  EntityObjectLink,
} from '../../types/entity-object'

/** What `getObject` has to return. Apps may return more; the panel reads this.
 * The server sends the row and its values as siblings, so nothing here may
 * expect `values` on the row itself. */
export interface EntityObjectDetail<TObject extends EntityObject> {
  object: Omit<TObject, 'values'>
  values: Record<string, string>
  outgoing: EntityObjectLink[]
  incoming: EntityObjectLink[]
  watching: boolean
  comments: { count: number }
}

// A value picked from an option, date, person or tick shows everywhere at
// once. A typed one is already in its input, and showing it ahead would let a
// refusal reset that input once it loses focus, throwing the text away.
const PICKED_FIELD_TYPES = new Set(['enumerated', 'date', 'user', 'checkbox'])

type ValueChange = { field: string; value: string; picked: boolean }

/** A tab an app adds between Comments and Activity. */
export interface EntityObjectDetailTab {
  id: string
  label: string
  icon: ReactNode
  /** Rendered only while this tab is the active one. */
  content: ReactNode
}

/** The calls the panel makes itself. The rest come from the children's props. */
interface EntityObjectDetailOwnApi<
  TObject extends EntityObject,
  TDetail extends EntityObjectDetail<TObject>,
> {
  getObject: (
    containerId: string,
    objectId: string
  ) => Promise<{ data: TDetail }>
  setValue: (
    containerId: string,
    objectId: string,
    field: string,
    value: string
  ) => Promise<unknown>
  updateObject: (
    containerId: string,
    objectId: string,
    data: { parent: string }
  ) => Promise<unknown>
  deleteObject: (containerId: string, objectId: string) => Promise<unknown>
  addWatcher: (containerId: string, objectId: string) => Promise<unknown>
  removeWatcher: (containerId: string, objectId: string) => Promise<unknown>
  // Raw shape, as createEntityApi returns it. The panel unwraps `.data.results`
  // for the field editor, which each app's own binding used to do.
  searchUsers: (query: string) => Promise<{
    data: { results: { id: string; name: string; fingerprint: string }[] }
  }>
}

/**
 * Everything the panel and its children call. Both apps' api objects satisfy
 * it structurally, so an app passes its whole api rather than 18 functions.
 */
export type EntityObjectDetailPanelApi<
  TObject extends EntityObject,
  TDetail extends EntityObjectDetail<TObject>,
> = EntityObjectDetailOwnApi<TObject, TDetail> &
  Pick<
    EntityCommentListProps,
    | 'listComments'
    | 'listPeople'
    | 'createComment'
    | 'updateComment'
    | 'deleteComment'
  > &
  Pick<EntityActivityListProps, 'listActivity'> &
  Pick<
    EntityObjectAttachmentsProps,
    'listAttachments' | 'uploadAttachments' | 'deleteAttachment'
  > &
  Pick<
    EntityObjectLinksProps<TObject>,
    'listObjects' | 'createLink' | 'deleteLink'
  >

export interface EntityObjectDetailPanelProps<
  TObject extends EntityObject,
  TDetail extends EntityObjectDetail<TObject>,
> {
  containerId: string
  objectId: string | null
  design: EntityDesign
  access: EntityAccess
  api: EntityObjectDetailPanelApi<TObject, TDetail>
  /** Readable-id prefix (e.g. "PROJ"). Omit in apps that do not number objects. */
  prefix?: string
  /** Extra tabs, inserted between Comments and Activity. */
  extraTabs?: (detail: TDetail) => EntityObjectDetailTab[]
  /** The item's full address. With `labels.copyLink`, the header offers a
   *  button that copies it. */
  itemUrl?: (objectId: string) => string
  /** Wording each app passes, so the shared catalog does not grow. */
  labels?: EntityObjectDetailPanelLabels
  /** Opens a copy of the object as a new item, which the form's Create makes. */
  onCopy?: (copy: EntityObjectCopy) => void
  onClose: () => void
}

export interface EntityObjectDetailPanelLabels {
  copyLink?: string
  /** Delete confirm for an item with items under it, which the server
   *  deletes with it. Without it the plain confirm shows. */
  deleteWithChildren?: (title: string, count: number) => string
}

export function EntityObjectDetailPanel<
  TObject extends EntityObject,
  TDetail extends EntityObjectDetail<TObject>,
>({
  containerId,
  objectId,
  design,
  access,
  api,
  prefix,
  extraTabs,
  itemUrl,
  labels,
  onCopy,
  onClose,
}: EntityObjectDetailPanelProps<TObject, TDetail>) {
  useShellOverlay(!!objectId)
  const [activeTab, setActiveTab] = useState<string>('properties')
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  // Hold the heavy tab body behind a skeleton until the 500ms slide-in settles:
  // cold queries resolving mid-slide reflow the animating layer and stutter it.
  const [slideSettled, setSlideSettled] = useState(false)
  const queryClient = useQueryClient()

  // Closing is never blocked on an invalid date: the field never commits one,
  // and an emptied input fires no change event, so a guard could latch and
  // never release.
  const handleClose = () => {
    onClose()
  }

  const placeholderFromObjectsCache = (): TDetail | undefined => {
    const cached = queryClient.getQueryData<{
      objects: TObject[]
      watched?: string[]
    }>(['objects', containerId])
    if (!cached || !objectId) return undefined
    const obj = cached.objects.find((o) => o.id === objectId)
    if (!obj) return undefined
    // The cached list carries no readable id, so rebuild it from the prefix
    // for the placeholder frame. Without this the header's readable line and
    // anything an extra tab reads off it blink empty until the fetch lands.
    const readable =
      obj.readable ??
      (prefix !== undefined && typeof obj.number === 'number'
        ? `${prefix}-${obj.number}`
        : undefined)
    return {
      object: readable ? { ...obj, readable } : obj,
      values: obj.values,
      outgoing: [],
      incoming: [],
      watching: cached.watched?.includes(objectId) ?? false,
      comments: { count: 0 },
    } as unknown as TDetail
  }

  const { data, isPlaceholderData, isLoading, error, refetch } = useQuery({
    queryKey: ['object', containerId, objectId],
    queryFn: async () => {
      if (!objectId) throw new Error('No object ID')
      const response = await api.getObject(containerId, objectId)
      return response.data
    },
    enabled: !!objectId,
    // Use the cached objects list as placeholder so the panel renders at once.
    // The cast is TanStack's NonFunctionGuard: it rejects a function-valued
    // placeholder, and it cannot prove a generic TDetail is not one, so the
    // lazy form has to be smuggled past the guard. It is still called as a
    // function at runtime, which is what TanStack checks.
    placeholderData: placeholderFromObjectsCache as never,
  })

  // Reveal the tab body once the open slide (500ms, see sheet.tsx) has settled.
  // Only defer on a real closed -> open transition, which is the one that plays
  // the slide; switching directly from one object to another keeps the sheet in
  // place with no animation, so it should swap content immediately.
  const previousObjectId = useRef<string | null>(null)
  useEffect(() => {
    const wasClosed = previousObjectId.current === null
    previousObjectId.current = objectId
    if (!objectId) {
      setSlideSettled(false)
      return
    }
    if (!wasClosed) {
      setSlideSettled(true)
      return
    }
    setSlideSettled(false)
    const timer = setTimeout(() => setSlideSettled(true), 500)
    return () => clearTimeout(timer)
  }, [objectId])

  // The tab bodies wait for the slide, but their data need not: the comments
  // and attachments are asked for as the panel opens, with the bodies' own
  // options, so the bodies mount on the answers rather than ask then.
  const { listComments, listAttachments } = api
  useEffect(() => {
    if (!objectId) return
    void queryClient.prefetchQuery(
      entityCommentsQuery(listComments, containerId, objectId)
    )
    void queryClient.prefetchQuery(
      entityAttachmentsQuery(listAttachments, containerId, objectId)
    )
  }, [queryClient, listComments, listAttachments, containerId, objectId])

  // When opening a different object, default to comments if it has any.
  const tabInitializedFor = useRef<string | null>(null)
  useEffect(() => {
    if (objectId !== tabInitializedFor.current && data && !isPlaceholderData) {
      tabInitializedFor.current = objectId
      setActiveTab(data.comments.count > 0 ? 'comments' : 'properties')
    }
  }, [objectId, data, isPlaceholderData])

  const { data: peopleData } = useQuery(
    entityPeopleQuery(api.listPeople, containerId)
  )

  // All objects, for the parent picker. Shares the container page's cache.
  const { data: objectListData } = useQuery(
    entityObjectsQuery(api.listObjects, containerId)
  )
  const objectsData = objectListData?.objects

  // Edits show in the panel and on the list behind it at once, and go back if
  // refused. Each patches only what its onSuccess refetches.
  const detailFilters = {
    queryKey: ['object', containerId, objectId],
    exact: true,
  }
  const listFilters = { queryKey: ['objects', containerId], exact: true }
  const patchRow = (
    old: { objects: TObject[] },
    change: (row: TObject) => TObject
  ) => ({
    ...old,
    objects: old.objects.map((row) =>
      row.id === objectId ? change(row) : row
    ),
  })

  const valuePatch = optimistic(
    queryClient,
    ({ field, value, picked }: ValueChange) =>
      picked
        ? [
            {
              filters: detailFilters,
              update: (old: TDetail) => ({
                ...old,
                values: { ...old.values, [field]: value },
              }),
            },
            {
              filters: listFilters,
              update: (old: { objects: TObject[] }) =>
                patchRow(old, (row) => ({
                  ...row,
                  values: { ...row.values, [field]: value },
                })),
            },
          ]
        : []
  )

  const updateValueMutation = useMutation({
    mutationFn: async ({ field, value }: ValueChange) => {
      if (!objectId) return
      await api.setValue(containerId, objectId, field, value)
    },
    onMutate: valuePatch.onMutate,
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['object', containerId, objectId],
      })
      queryClient.invalidateQueries({ queryKey: ['objects', containerId] })
    },
    onError: (error, _variables, context) => {
      valuePatch.rollback(context)
      toast.error(getErrorMessage(error, t`Failed to save`))
    },
  })

  const watchPatch = optimistic(queryClient, (watching: boolean) => [
    {
      filters: detailFilters,
      update: (old: TDetail) => ({ ...old, watching: !watching }),
    },
  ])

  const watchMutation = useMutation({
    mutationFn: async (watching: boolean) => {
      if (!objectId) return
      return watching
        ? api.removeWatcher(containerId, objectId)
        : api.addWatcher(containerId, objectId)
    },
    onMutate: watchPatch.onMutate,
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['object', containerId, objectId],
      })
    },
    onError: (error, _variables, context) => {
      watchPatch.rollback(context)
      toast.error(getErrorMessage(error, t`Failed to update watching`))
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (!objectId) return
      return api.deleteObject(containerId, objectId)
    },
    onSuccess: () => {
      setShowDeleteDialog(false)
      queryClient.invalidateQueries({ queryKey: ['objects', containerId] })
      requestAnimationFrame(() => onClose())
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, t`Failed to delete`))
    },
  })

  // Only the panel shows the new parent at once. The server also copies the
  // new parent's column and row values, which only the board's view knows, so
  // a card moved here alone would sit in its old column. The board waits for
  // the refetch instead.
  const parentPatch = optimistic(queryClient, (parent: string) => [
    {
      filters: detailFilters,
      update: (old: TDetail) => ({
        ...old,
        object: { ...old.object, parent },
      }),
    },
  ])

  const updateParentMutation = useMutation({
    mutationFn: async (newParent: string) => {
      if (!objectId) return
      return api.updateObject(containerId, objectId, { parent: newParent })
    },
    onMutate: parentPatch.onMutate,
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['object', containerId, objectId],
      })
      queryClient.invalidateQueries({ queryKey: ['objects', containerId] })
    },
    onError: (error, _variables, context) => {
      parentPatch.rollback(context)
      toast.error(getErrorMessage(error, t`Failed to move`))
    },
  })

  // Parents allowed by the hierarchy, minus this object and its descendants.
  // Sorted here rather than in the JSX so the render does not copy an array.
  const validParentOptions = useMemo(() => {
    if (!objectsData || !data) return []

    const object = data.object
    const parentClassIds = (design.hierarchy[object.class] || []).filter(
      (c) => c !== ''
    )
    if (parentClassIds.length === 0) return []

    // One pass to index children by parent, then a walk over that index:
    // rescanning the whole list per node made this quadratic in the object
    // count, and the memo re-runs on every objects refetch.
    const children = new Map<string, string[]>()
    for (const obj of objectsData) {
      if (!obj.parent) continue
      const siblings = children.get(obj.parent)
      if (siblings) siblings.push(obj.id)
      else children.set(obj.parent, [obj.id])
    }
    const descendants = new Set<string>()
    const pending = [object.id]
    while (pending.length > 0) {
      const id = pending.pop() as string
      if (descendants.has(id)) continue
      descendants.add(id)
      pending.push(...(children.get(id) ?? []))
    }

    return objectsData
      .filter(
        (obj) => parentClassIds.includes(obj.class) && !descendants.has(obj.id)
      )
      .sort((a, b) =>
        naturalCompare(
          entityObjectTitle(a, design.classes, prefix),
          entityObjectTitle(b, design.classes, prefix)
        )
      )
  }, [objectsData, data, design.hierarchy, design.classes, prefix])

  // "None" moves the object to the top level, which the server refuses for a
  // class the hierarchy does not allow there.
  const canBeTopLevel = data
    ? (design.hierarchy[data.object.class] || []).includes('')
    : false

  // The server deletes everything under an item with it, so the confirm says
  // how much goes. Counted only while the confirm is open.
  const descendantCount = useMemo(
    () =>
      showDeleteDialog && objectId && objectsData
        ? countEntityDescendants(objectsData, objectId)
        : 0,
    [showDeleteDialog, objectId, objectsData]
  )

  const currentParent = useMemo(() => {
    if (!data?.object.parent || !objectsData) return null
    return objectsData.find((obj) => obj.id === data.object.parent)
  }, [data, objectsData])

  if (!objectId) {
    return null
  }

  if (isLoading) {
    return (
      <SidePanel
        open={true}
        onOpenChange={handleClose}
        size='xl'
        label={<Trans>Loading item</Trans>}
        description={<Trans>Loading item details</Trans>}
        dismissOnOutsideClick
      >
        <SidePanelHeader />
        <SidePanelBody>
          <ListSkeleton variant='simple' height='h-12' count={3} />
        </SidePanelBody>
      </SidePanel>
    )
  }

  if (error || !data) {
    return (
      <SidePanel
        open={true}
        onOpenChange={handleClose}
        size='xl'
        label={<Trans>Error</Trans>}
        description={<Trans>Failed to load item</Trans>}
        dismissOnOutsideClick
      >
        <SidePanelHeader />
        <SidePanelBody>
          <GeneralError
            error={error ?? new Error(t`Failed to load item`)}
            minimal
            mode='inline'
            reset={() => {
              void refetch()
            }}
          />
        </SidePanelBody>
      </SidePanel>
    )
  }

  const object = data.object

  // A copy carries the object's class, parent and values as they stand, and
  // its attachments, read afresh so none added meanwhile is left behind.
  const copy = async (open: (copy: EntityObjectCopy) => void) => {
    if (!objectId) return
    try {
      const attachments = await queryClient.fetchQuery({
        queryKey: ['attachments', containerId, objectId],
        queryFn: async () =>
          (await api.listAttachments(containerId, objectId)).data.attachments,
      })
      open({
        class: object.class,
        parent: object.parent,
        values: data.values,
        attachments: attachments.map(({ id, name }) => ({ id, name })),
      })
    } catch (error) {
      toast.error(getErrorMessage(error, t`Failed to load item`))
    }
  }

  const classFields = design.fields[object.class] || []
  const classOptions = design.options[object.class] || {}
  const cls = design.classes.find((c) => c.id === object.class)
  const titleField = cls?.title
    ? classFields.find((f) => f.id === cls.title)
    : undefined
  const title = entityObjectTitle(
    { ...object, values: data.values },
    design.classes,
    prefix
  )
  const objectTitle = (obj: EntityTitleObject) =>
    entityObjectTitle(obj, design.classes, prefix)

  const appTabs = extraTabs ? extraTabs(data) : []
  const tabs: { id: string; label: string; icon: ReactNode }[] = [
    {
      id: 'properties',
      label: t`Properties`,
      icon: <Settings2 className='size-4' />,
    },
    {
      id: 'comments',
      label: t`Comments (${data.comments.count || 0})`,
      icon: <MessageSquare className='size-4' />,
    },
    ...appTabs.map((tab) => ({ id: tab.id, label: tab.label, icon: tab.icon })),
    {
      id: 'activity',
      label: t`Activity`,
      icon: <Activity className='size-4' />,
    },
  ]

  const handleFieldChange = (fieldId: string, value: string) => {
    if (textUnchanged(value, data.values[fieldId] ?? '')) return
    const fieldtype = classFields.find((f) => f.id === fieldId)?.fieldtype
    updateValueMutation.mutate({
      field: fieldId,
      value,
      picked: PICKED_FIELD_TYPES.has(fieldtype ?? ''),
    })
  }

  const searchUsers = async (query: string) =>
    (await api.searchUsers(query)).data.results

  // A member's avatar and accent through the app's own user-asset route: the
  // picker cannot fetch the people app from inside the shell. Both apps mount
  // the route at the same path under the container.
  const personAsset = (person: Person, asset: 'avatar' | 'style') => {
    const address = entityAddress(() =>
      entityAssets.user(containerId, person.id)
    )
    return address && `${address}/${asset}`
  }

  return (
    <SidePanel
      open={true}
      onOpenChange={handleClose}
      size='xl'
      label={<Trans>Item details</Trans>}
      description={<Trans>View and edit item details</Trans>}
      dismissOnOutsideClick
      onOpenAutoFocus={(event) => event.preventDefault()}
    >
      {/* Header. The readable id shows only in apps that issue one. */}
      <SidePanelHeader
        actions={
          <>
            {itemUrl && labels?.copyLink && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <CopyButton
                    value={itemUrl(object.id)}
                    icon={<Link className='size-4' />}
                    aria-label={labels.copyLink}
                  />
                </TooltipTrigger>
                <TooltipContent>{labels.copyLink}</TooltipContent>
              </Tooltip>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant='ghost'
                  size='icon'
                  className='h-8 w-8'
                  onClick={() => watchMutation.mutate(data.watching)}
                  loading={watchMutation.isPending}
                  icon={
                    data.watching ? (
                      <Eye className='size-4' />
                    ) : (
                      <EyeOff className='size-4' />
                    )
                  }
                  aria-label={data.watching ? t`Stop watching` : t`Watch`}
                />
              </TooltipTrigger>
              <TooltipContent>
                {data.watching ? t`Stop watching` : t`Watch`}
              </TooltipContent>
            </Tooltip>
            {canWrite(access) && onCopy && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant='ghost'
                    size='icon'
                    className='h-8 w-8 text-muted-foreground'
                    onClick={() => void copy(onCopy)}
                    aria-label={t`Copy`}
                  >
                    <Copy className='size-4' />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t`Copy`}</TooltipContent>
              </Tooltip>
            )}
            {canWrite(access) && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant='ghost'
                    size='icon'
                    className='h-8 w-8 text-muted-foreground'
                    onClick={() => setShowDeleteDialog(true)}
                    aria-label={t`Delete item`}
                  >
                    <Trash2 className='size-4' />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t`Delete item`}</TooltipContent>
              </Tooltip>
            )}
          </>
        }
      >
        <div className='flex min-w-0 flex-1 flex-col gap-0.5 md:flex-row md:items-baseline md:gap-2'>
          <h2 className='min-w-0 line-clamp-2 text-lg leading-tight font-semibold md:truncate'>
            {title}
          </h2>
          {object.readable && (
            <>
              <span className='text-muted-foreground hidden shrink-0 md:block'>
                ·
              </span>
              <span
                data-testid='entity-readable'
                className='text-muted-foreground shrink-0 text-xs whitespace-nowrap md:text-sm'
              >
                {object.readable}
              </span>
            </>
          )}
        </div>
      </SidePanelHeader>

      {/* Tabs. The root is display: contents, so the strip and the body stay
          direct children of the panel's own layout. */}
      <Tabs
        value={activeTab}
        onValueChange={setActiveTab}
        variant='underline'
        className='contents'
      >
        <TabsList className='shrink-0 px-6'>
          {tabs.map((tab) => (
            <TabsTrigger key={tab.id} value={tab.id} className='gap-2'>
              {tab.icon}
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>

        {/* Tab content — deferred until the open slide settles so cold queries
            don't reflow the animating panel (first-open jank). */}
        <SidePanelBody>
          {!slideSettled ? (
            <div className='max-w-2xl space-y-6'>
              <ListSkeleton variant='simple' height='h-12' count={4} />
            </div>
          ) : (
            <>
              {/* Mounted while hidden, like comments below. */}
              <TabsContent
                value='properties'
                forceMount
                hidden={activeTab !== 'properties'}
                className='max-w-2xl space-y-6'
              >
                {titleField && (
                  <div className='grid grid-cols-[120px_1fr] gap-4 items-start'>
                    <label className='text-sm font-medium text-muted-foreground pt-2'>
                      {titleField.name}
                    </label>
                    <EntityFieldEditor
                      field={titleField}
                      value={data.values[titleField.id] || ''}
                      options={classOptions[titleField.id] || []}
                      onChange={(value) =>
                        handleFieldChange(titleField.id, value)
                      }
                      readOnly={!canWrite(access)}
                      hideLabel
                      localPeople={peopleData}
                      searchUsers={searchUsers}
                      personAsset={personAsset}
                    />
                  </div>
                )}

                {(validParentOptions.length > 0 || currentParent) && (
                  <div className='grid grid-cols-[120px_1fr] gap-4 items-start'>
                    <label className='text-sm font-medium text-muted-foreground pt-2'>
                      <Trans>Parent</Trans>
                    </label>
                    {!canWrite(access) ? (
                      <span className='text-sm h-9 flex items-center'>
                        {currentParent ? objectTitle(currentParent) : t`None`}
                      </span>
                    ) : (
                      <Select
                        value={object.parent || '_none_'}
                        onValueChange={(value) => {
                          const newParent = value === '_none_' ? '' : value
                          if (textUnchanged(newParent, object.parent ?? ''))
                            return
                          updateParentMutation.mutate(newParent)
                        }}
                        disabled={updateParentMutation.isPending}
                      >
                        <SelectTrigger
                          className='w-full'
                          aria-label={t`Parent`}
                        >
                          <SelectValue placeholder={t`None`}>
                            {currentParent
                              ? objectTitle(currentParent)
                              : t`None`}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {canBeTopLevel && (
                            <SelectItem value='_none_'>
                              <Trans>None</Trans>
                            </SelectItem>
                          )}
                          {validParentOptions.map((obj) => (
                            <SelectItem key={obj.id} value={obj.id}>
                              {objectTitle(obj)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                )}

                {classFields
                  .filter((f) => f.id !== cls?.title)
                  .map((field) => (
                    <div
                      key={field.id}
                      className='grid grid-cols-[120px_1fr] gap-4 items-start'
                    >
                      <label className='text-sm font-medium text-muted-foreground pt-2'>
                        {field.name}
                      </label>
                      <EntityFieldEditor
                        field={field}
                        value={data.values[field.id] || ''}
                        options={classOptions[field.id] || []}
                        onChange={(value) => handleFieldChange(field.id, value)}
                        readOnly={!canWrite(access)}
                        hideLabel
                        localPeople={peopleData}
                        searchUsers={searchUsers}
                        personAsset={personAsset}
                      />
                    </div>
                  ))}

                <EntityObjectAttachments
                  containerId={containerId}
                  objectId={objectId}
                  readOnly={!canWrite(access)}
                  listAttachments={api.listAttachments}
                  uploadAttachments={api.uploadAttachments}
                  deleteAttachment={api.deleteAttachment}
                />

                <EntityObjectLinks
                  containerId={containerId}
                  objectId={objectId}
                  outgoing={data.outgoing}
                  incoming={data.incoming}
                  prefix={prefix}
                  classes={design.classes}
                  readOnly={!canWrite(access)}
                  listObjects={api.listObjects}
                  createLink={api.createLink}
                  deleteLink={api.deleteLink}
                />
              </TabsContent>

              {appTabs.map((tab) => (
                <TabsContent key={tab.id} value={tab.id} className='max-w-2xl'>
                  {tab.content}
                </TabsContent>
              ))}

              {/* Comments stay mounted so the draft survives tab switches —
                  same pattern as the properties tab. */}
              <TabsContent
                value='comments'
                forceMount
                hidden={activeTab !== 'comments'}
                className='max-w-2xl'
              >
                <EntityCommentList
                  containerId={containerId}
                  objectId={objectId}
                  readOnly={!canComment(access)}
                  listComments={api.listComments}
                  listPeople={api.listPeople}
                  createComment={api.createComment}
                  updateComment={api.updateComment}
                  deleteComment={api.deleteComment}
                />
              </TabsContent>

              <TabsContent value='activity' className='max-w-2xl'>
                <EntityActivityList
                  containerId={containerId}
                  objectId={objectId}
                  fields={classFields}
                  listActivity={api.listActivity}
                />
              </TabsContent>
            </>
          )}
        </SidePanelBody>
      </Tabs>

      <EntityDeleteConfirm
        open={showDeleteDialog}
        onOpenChange={setShowDeleteDialog}
        title={t`Delete item`}
        name={title}
        desc={
          descendantCount > 0 && labels?.deleteWithChildren
            ? labels.deleteWithChildren(title, descendantCount)
            : undefined
        }
        isLoading={deleteMutation.isPending}
        onConfirm={() => deleteMutation.mutate()}
      />
    </SidePanel>
  )
}

interface EntityDeleteConfirmProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  /** What is deleted, as the user named it. */
  name: string
  /** The question, when it is other than whether to delete name. */
  desc?: string
  isLoading?: boolean
  /** Runs the delete; the caller closes the dialog. */
  onConfirm: () => void
}

/**
 * The question asked before an item, or a class, a field, an option or a view
 * of a design, is deleted: each goes for good, on the owner and every
 * subscriber. It lives beside the item delete that asked it first, so its
 * words keep the one place every app's catalogue names for them.
 */
export function EntityDeleteConfirm({
  open,
  onOpenChange,
  title,
  name,
  desc,
  isLoading,
  onConfirm,
}: EntityDeleteConfirmProps) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      desc={desc ?? deleteQuestion(name)}
      confirmText={t`Delete`}
      icon={<Trash2 className='size-4' />}
      destructive
      isLoading={isLoading}
      handleConfirm={onConfirm}
    />
  )
}

// The parameter is named title: the placeholder the message has always had.
function deleteQuestion(title: string) {
  return t`Are you sure you want to delete "${title}"? This action cannot be undone.`
}
