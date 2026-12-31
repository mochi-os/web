// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// The container page shared by crm and projects; the route, loader, detail
// panel and the five slot-rendered components stay app-side. Every visible
// string arrives resolved from the app, for the reason given in
// entity-list-page.tsx.

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import {
  Check,
  Columns3,
  Copy,
  Download,
  Ellipsis,
  FileDown,
  GripVertical,
  LogOut,
  Plus,
  SlidersHorizontal,
  X,
  type LucideIcon,
} from 'lucide-react'
import { Main } from '../layout/main'
import { PageHeader } from '../layout/page-header'
import { Button } from '../ui/button'
import { IconButton } from '../icon-button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { LoadingContent } from '../ui/loading-content'
import { Switch } from '../ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { ConfirmDialog } from '../confirm-dialog'
import { ShareSubmenu, type ShareLabels } from '../share-menu'
import { EntityOptionDialog } from './entity-option-dialog'
import { KeyboardShortcutsHelp } from './keyboard-shortcuts-help'
import type { EntityBoardContainerProps } from './entity-board-container'
import type { EntityCreateObjectDialogProps } from './entity-create-object-dialog'
import type { EntityTreeViewProps } from './entity-tree-view'
import type {
  EntityViewOptionsBarProps,
  FilterState,
} from './entity-view-options-bar'
import { EntityContentScroller } from './entity-content-scroller'
import {
  entityObjectsFetches,
  entityObjectsQuery,
  entityPeopleNames,
  entityPeopleQuery,
} from './entity-queries'
import { entityCascade, entityParentValues } from './entity-board-drop'
import {
  EntityDuplicateDialog,
  type EntityDuplicateDialogProps,
} from './entity-duplicate-dialog'
import { checklistItems } from './checklist'
import { useEntityWebsocket } from '../../hooks/use-entity-websocket'
import { useFormat } from '../../hooks/use-format'
import { useKeyboardShortcuts } from '../../hooks/use-keyboard-shortcuts'
import { usePageTitle } from '../../hooks/use-page-title'
import { usePoll } from '../../hooks/use-poll'
import { useShellStorage } from '../../hooks/use-shell-storage'
import { getAppPath } from '../../lib/app-path'
import { path, tryPath } from '../../lib/request-path'
import { arraysEqual } from '../../lib/change-detection'
import { canCreate, canDesign, canWrite } from '../../lib/entity-access'
import { GeneralError } from '../../features/errors/general-error'
import { getErrorMessage } from '../../lib/handle-server-error'
import { exportEntityArchive, exportName } from '../../lib/entity-export'
import { entityParentOf, isUnder } from '../../lib/entity-tree'
import { rankBetween, rankCompare, rankPlace } from '../../lib/rank'
import { shellSaveBlob } from '../../lib/shell-bridge'
import { toastAction } from '../../lib/toast-action'
import { toast } from '../../lib/toast-utils'
import type {
  EntityAccess,
  EntityDesign,
  EntityField,
  EntityObject,
  EntityObjectCopy,
  EntityPlace,
  EntitySortState,
} from '../../types/entity-object'

// Sort keys the board and list understand directly; anything else a view stores
// is a field id, which the sort state namespaces as "field:<id>".
const BUILT_IN_SORT_FIELDS = ['rank', 'created', 'updated', 'number']

// The default sort a view was designed with (design → view → Default sort).
// Empty means the designer left it unset, which is manual rank order.
function viewSortState(
  view?: { sort?: string; direction?: string } | null
): EntitySortState {
  const sort = view?.sort || ''
  if (!sort) return { field: 'rank', direction: 'asc' }
  return {
    field: BUILT_IN_SORT_FIELDS.includes(sort) ? sort : `field:${sort}`,
    direction: view?.direction === 'desc' ? 'desc' : 'asc',
  }
}

// Escape one CSV cell. Quoting parses correctly but does not stop Excel and
// Sheets EVALUATING a leading =, +, - or @ as a formula, so those cells take a
// leading apostrophe, which forces text and is not displayed.
function csvCell(value: unknown): string {
  const text = String(value ?? '')
  const escaped = text.replace(/"/g, '""')
  return /^[=+\-@\t\r]/.test(text) ? `'${escaped}` : escaped
}

/**
 * A move or reparent of one of a container's objects still being written,
 * drawn over the item list from the drop until a list asked for after the
 * server answered it lands: through the wait for the writes before it, which
 * go one at a time, and through any list fetched meanwhile, which the server
 * answered without it. The list itself is left alone, and each write is drawn
 * over it as those before it left it, so one refused is no longer drawn and
 * the others stand where they were dropped. `answered` is the count of list
 * fetches begun (entityObjectsFetches) when the server answered: a list whose
 * fetch began later holds the write.
 */
interface EntityWrite<TObject extends EntityObject> {
  container: string
  apply: (objects: TObject[]) => TObject[]
  answered?: number
  // For a move: the object moved and the place it is drawn and sent to,
  // which a refused move before it can change (see unanchor).
  object?: string
  place?: EntityPlace
}

/** Whether `write` is drawn over `container`'s list fetched at `fetch`. */
function entityWriteWaiting<TObject extends EntityObject>(
  write: EntityWrite<TObject>,
  container: string,
  fetch: number
) {
  return (
    write.container === container &&
    (write.answered === undefined || fetch <= write.answered)
  )
}

/** The container fields this page reads. Both `Crm` and `Project` are this. */
export interface EntityObjectsPageContainer {
  id: string
  fingerprint: string
  name: string
  owner: { local: boolean; name: string }
  access: EntityAccess
  /** 0 while a freshly-subscribed container is still filling over P2P. */
  populated: number
}

/**
 * The api calls this page makes. Every one is a `createEntityApi` method, so an
 * app passes its api module straight in.
 */
export interface EntityObjectsPageApi<TObject extends EntityObject> {
  share: (id: string) => Promise<{ data: { link: string } }>
  warmExport: (
    id: string
  ) => Promise<{ data?: { remaining: number; failed?: number } | null }>
  exportData: (id: string) => Promise<Blob>
  unsubscribe: (id: string) => Promise<unknown>
  listObjects: (containerId: string) => Promise<{
    data: {
      objects: TObject[]
      watched?: string[]
      /** Names of the people the objects' values name, by entity id. */
      people?: Record<string, string>
    }
  }>
  listPeople: (
    containerId: string
  ) => Promise<{ data: { people: { id: string; name: string }[] } }>
  moveObject: (
    containerId: string,
    objectId: string,
    data: {
      field: string
      value: string
      clear?: string
      after?: string
      before?: string
      row?: { field: string; value?: string }
      promote?: string
      parent?: string
      scope?: string
    }
  ) => Promise<unknown>
  updateObject: (
    containerId: string,
    objectId: string,
    data: { parent?: string; class?: string }
  ) => Promise<unknown>
  createOption: (
    containerId: string,
    classId: string,
    fieldId: string,
    data: { name: string; colour: string }
  ) => Promise<unknown>
  updateOption: (
    containerId: string,
    classId: string,
    fieldId: string,
    optionId: string,
    data: { name: string }
  ) => Promise<unknown>
  deleteOption: (
    containerId: string,
    classId: string,
    fieldId: string,
    optionId: string
  ) => Promise<unknown>
  reorderOptions: (
    containerId: string,
    classId: string,
    fieldId: string,
    order: string[]
  ) => Promise<unknown>
}

/** The CSV export crm offers. Left off entirely in apps that do not have it. */
export interface EntityObjectsCsvExport {
  menuAction: string
  noObjects: string
  idColumn: string
  classColumn: string
  parentColumn: string
}

/**
 * Every visible string, resolved by the app so each keeps its own wording and
 * its own catalog entries.
 */
export interface EntityObjectsPageLabels {
  /** Accessible name for the page menu button. */
  pageActions: string
  /** Primary action on a narrow screen, where the class name does not fit. */
  createShort: string
  /**
   * Primary action, given the active view's single class name where it has one.
   * The name arrives as the designer wrote it; each app lowercases it in its
   * own macro to keep its existing msgid.
   */
  createAction: (className?: string) => string
  /** Shown instead of opening the create dialog when nothing can be created. */
  noClasses: string
  viewOptions: string
  /** Menu entry, and the title of the add-column dialog. */
  addColumn: string
  reorderColumns: string
  reorderHint: string
  cancel: string
  save: string
  /** Hint over the board, until the reader dismisses it. */
  boardHint: string
  dismissBoardHint: string
  exportData: string
  loading: string
  downloaded: (filename: string) => string
  /** Shown instead of `downloaded` when the backup lacks attachments that
   *  could not be fetched. */
  exportMissing: (count: number) => string
  exportFailed: string
  /** Share's entries. */
  share: ShareLabels
  /** Toasts for the writes the board and tree make without a dialog. */
  moveFailed: string
  columnCreateFailed: string
  columnRenameFailed: string
  columnDeleteFailed: string
  columnReorderFailed: string
  unsubscribe: string
  unsubscribeTitle: string
  /** Already carries the container name. */
  unsubscribeDescription: string
  unsubscribing: string
  unsubscribed: string
  unsubscribeFailed: string
}

/** What the app's board binding leaves open. */
export type EntityObjectsBoardSlotProps<TObject extends EntityObject> = Omit<
  EntityBoardContainerProps<TObject>,
  'design' | 'containerId' | 'fallbackTitle'
>

/** What the app's tree binding leaves open. */
export type EntityObjectsTreeSlotProps<TObject extends EntityObject> = Omit<
  EntityTreeViewProps<TObject>,
  'design' | 'containerId' | 'storagePrefix' | 'prefix'
>

/** What the app's view-bar binding leaves open. */
export type EntityObjectsViewOptionsSlotProps = Omit<
  EntityViewOptionsBarProps,
  'views' | 'numbered'
>

/** What the app's create-dialog binding leaves open. */
export type EntityObjectsCreateSlotProps<TObject extends EntityObject> = Omit<
  EntityCreateObjectDialogProps<TObject>,
  | 'containerId'
  | 'recordId'
  | 'design'
  | 'prefix'
  | 'srTitle'
  | 'srDescription'
  | 'buildObject'
  | 'listObjects'
  | 'listPeople'
  | 'createObject'
  | 'setValue'
  | 'uploadAttachments'
  | 'copyAttachments'
  | 'searchUsers'
>

/** What the page needs from the app to offer Duplicate. */
export type EntityObjectsPageDuplicate = Omit<
  EntityDuplicateDialogProps,
  'open' | 'onOpenChange' | 'sourceId' | 'sourceName'
> & { menuAction: string }

export interface EntityObjectsPageProps<TObject extends EntityObject> {
  /** The app's details object: classes, fields, options, views, hierarchy. */
  design: EntityDesign
  container: EntityObjectsPageContainer
  /** Route parameter, which the object and option endpoints take. */
  containerId: string
  search: { view?: string }
  /** Set by the `$objectId` route, which opens the detail panel on mount. */
  initialObjectId?: string
  icon: LucideIcon
  labels: EntityObjectsPageLabels
  /** The full address of the container's page, which a post of it links to. */
  shareUrl: () => string
  api: EntityObjectsPageApi<TObject>
  /** Websocket entity name ("crm", "project"). */
  entity: string
  /** Namespace for the persisted view-bar and hint state ("crms", "projects"). */
  storagePrefix: string
  /** Query key the sidebar list is cached under ("crms", "projects"). */
  listKey: string
  /** Middle part of the backup filename: `<name>-<backupSlug>-<date>.zip`. */
  backupSlug: string
  refreshSidebar: () => void | Promise<unknown>
  /** Where an unsubscribe leaves the reader. */
  onLeave: () => void
  /** The view to fall back to while the container holds no objects, named by the
   *  class it shows. */
  emptyViewClass?: string
  csvExport?: EntityObjectsCsvExport
  /** Design entry in the page menu, when the reader may design. */
  designMenuItem?: ReactNode
  /** Offers Duplicate in the page menu: a copy of this container, with its
   *  items or its design alone. */
  duplicate?: EntityObjectsPageDuplicate
  settingsMenuItem: ReactNode
  renderViewOptionsBar: (props: EntityObjectsViewOptionsSlotProps) => ReactNode
  renderBoard: (props: EntityObjectsBoardSlotProps<TObject>) => ReactNode
  renderTree: (props: EntityObjectsTreeSlotProps<TObject>) => ReactNode
  renderCreateDialog: (
    props: EntityObjectsCreateSlotProps<TObject>
  ) => ReactNode
  renderDetailPanel: (props: {
    objectId: string | null
    onCopy: (copy: EntityObjectCopy) => void
    onClose: () => void
  }) => ReactNode
}

export function EntityObjectsPage<TObject extends EntityObject>({
  design,
  container,
  containerId,
  search,
  initialObjectId,
  icon: Icon,
  labels,
  shareUrl,
  api,
  entity,
  storagePrefix,
  listKey,
  backupSlug,
  refreshSidebar,
  onLeave,
  emptyViewClass,
  csvExport,
  designMenuItem,
  duplicate,
  settingsMenuItem,
  renderViewOptionsBar,
  renderBoard,
  renderTree,
  renderCreateDialog,
  renderDetailPanel,
}: EntityObjectsPageProps<TObject>) {
  const router = useRouter()
  const { formatDay } = useFormat()
  const access = container.access
  const isOwner = container.owner.local
  const [unsubscribeOpen, setUnsubscribeOpen] = useState(false)

  // Destructured so a callback's dependency list compares strings by value
  // rather than the labels object, which an app builds inline every render.
  const { noClasses } = labels

  const handleDataExport = useCallback(async () => {
    const warming = toast.loading(labels.loading)
    try {
      const { archive: blob, missing } = await exportEntityArchive(
        api,
        container.id
      )
      const today = new Date().toISOString().split('T')[0]
      const filename =
        [exportName(container.name), backupSlug, today]
          .filter(Boolean)
          .join('-') + '.zip'
      // A bare anchor-click save silently no-ops in the shell's sandboxed
      // iframe; shellSaveBlob hands the blob to the parent shell to save.
      if (!(await shellSaveBlob(blob, filename))) {
        toast.error(labels.exportFailed)
      } else if (missing > 0) {
        toast.warning(labels.exportMissing(missing))
      } else {
        toast.success(labels.downloaded(filename))
      }
    } catch (err) {
      toast.error(getErrorMessage(err, labels.exportFailed))
    } finally {
      toast.dismiss(warming)
    }
  }, [api, backupSlug, container.id, container.name, labels])

  usePageTitle(container.name)
  // onSync re-runs the route loader (where the container, schema, and
  // `populated` flag live) when a sync batch lands, flipping the board out of
  // its loading state once the freshly-subscribed data has arrived.
  useEntityWebsocket({
    entity,
    fingerprint: container.fingerprint,
    onSync: () => void router.invalidate(),
  })

  // Fallback for the websocket race: if the update event is missed (fired
  // before the socket connected), poll the loader while the container is still
  // filling so the board never stays stuck on the loading spinner. The polls
  // slow down and stop after ten minutes, since a subscription can stay filling
  // for good when its owner is gone; the update event still reloads the board
  // when a pull lands later.
  const populated = container.populated
  usePoll(!populated, () => void router.invalidate(), container.id)

  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(
    initialObjectId ?? null
  )
  const [createDialogOpen, setCreateDialogOpen] = useState(false)
  const [createDefaultFields, setCreateDefaultFields] = useState<
    { field: string; value: string }[] | undefined
  >()
  const [createDefaultParent, setCreateDefaultParent] = useState<
    string | undefined
  >()
  const [createChildClasses, setCreateChildClasses] = useState<
    string[] | undefined
  >()
  // The object a new item copies, which the form opens filled from.
  const [createCopy, setCreateCopy] = useState<EntityObjectCopy | undefined>()
  const [showShortcutsHelp, setShowShortcutsHelp] = useState(false)
  const [duplicateOpen, setDuplicateOpen] = useState(false)
  const [showViewOptions, setShowViewOptions] = useShellStorage(
    `${storagePrefix}-view-options-expanded`,
    true
  )
  // The item the j/k keys have selected while no panel is open, by id: an
  // index into the list as the server sent it named an item the reader
  // could not see.
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null)
  // Holds the active view, whose items in display order are its
  // [data-card-id] elements in document order.
  const contentRef = useRef<HTMLDivElement>(null)
  const [addColumnDialogOpen, setAddColumnDialogOpen] = useState(false)
  const [isReorderingColumns, setIsReorderingColumns] = useState(false)
  const [pendingColumnOrder, setPendingColumnOrder] = useState<string[] | null>(
    null
  )
  const [hintDismissed, setHintDismissed] = useShellStorage(
    `${storagePrefix}-hint-dismissed`,
    false
  )

  // Collapsed board columns, by board and then by column field, under one key
  // for the whole app: two views that group by the same field share them.
  const [collapsedColumns, setCollapsedColumns] = useShellStorage<
    Record<string, Record<string, string[]>>
  >(`${storagePrefix}:board:collapsed`, {})
  // Folded swimlane rows, kept the same way: by board, then by row field.
  const [collapsedRows, setCollapsedRows] = useShellStorage<
    Record<string, Record<string, string[]>>
  >(`${storagePrefix}:board:collapsedRows`, {})

  const dismissBoardHint = () => {
    setHintDismissed(true)
  }

  // View state - initialize from URL or first view
  const defaultViewId = design.views[0]?.id || 'board'
  const initialViewId =
    search.view && design.views.some((v) => v.id === search.view)
      ? search.view
      : defaultViewId
  const [activeViewId, setActiveViewId] = useState(initialViewId)
  const activeView =
    design.views.find((v) => v.id === activeViewId) || design.views[0]

  // Deduplicated field list across all classes (for sort dropdown)
  const allFields = useMemo(() => {
    const seen = new Set<string>()
    const result: EntityField[] = []
    for (const fields of Object.values(design.fields)) {
      for (const f of fields) {
        if (!seen.has(f.id)) {
          seen.add(f.id)
          result.push(f)
        }
      }
    }
    return result
  }, [design.fields])

  // Sync view and selected object to the URL. Suppress @tanstack/history's
  // subscriber notification or the router matches /$containerId/$objectId and
  // remounts; replaceState keeps the shell's URL-sync monkey-patch running.
  const isInitialMount = useRef(true)
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false
      return
    }
    const appPath = getAppPath() || ''
    // An id that cannot be one path segment leaves the address as it is,
    // rather than writing a query or fragment the id chose.
    const address = tryPath(() =>
      selectedObjectId
        ? path`${containerId}/${selectedObjectId}`
        : path`${containerId}`
    )
    if (!address) return
    const viewParam =
      activeViewId !== defaultViewId
        ? `?${new URLSearchParams({ view: activeViewId })}`
        : ''
    const routerHistory = router.history as unknown as {
      _ignoreSubscribers?: boolean
    }
    routerHistory._ignoreSubscribers = true
    try {
      window.history.replaceState(null, '', `${appPath}/${address}${viewParam}`)
    } finally {
      routerHistory._ignoreSubscribers = false
    }
  }, [selectedObjectId, activeViewId, defaultViewId, containerId, router])

  // Filter state
  const [filters, setFilters] = useState<FilterState>({
    search: '',
    watched: false,
  })

  // Sort state, seeded from the view's designed default sort
  const [sort, setSort] = useState<EntitySortState | null>(() =>
    viewSortState(activeView)
  )

  const queryClient = useQueryClient()

  // Load objects
  const {
    data: listed,
    isLoading: objectsLoading,
    isError: objectsError,
    error: objectsFailure,
    refetch: refetchObjects,
  } = useQuery(entityObjectsQuery(api.listObjects, containerId))
  // A failed first load is not an empty board. A list already held stays on
  // screen when a later reload fails.
  const objectsMissing = objectsError && !listed
  // The moves and reparents still being written, in the order made, drawn
  // over the list as the server sent it (see EntityWrite).
  const [writes, setWrites] = useState<EntityWrite<TObject>[]>([])
  const objectListData = useMemo(() => {
    if (!listed) return listed
    const drawn = writes.filter((write) =>
      entityWriteWaiting(write, containerId, listed.fetch ?? 0)
    )
    if (drawn.length === 0) return listed
    return {
      ...listed,
      objects: drawn.reduce(
        (objects, write) => write.apply(objects),
        listed.objects
      ),
    }
  }, [listed, writes, containerId])
  // A write the list now holds is let go, as is one answered for another
  // container, whose list is not drawn here.
  useEffect(() => {
    if (!listed) return
    setWrites((list) => {
      const kept = list.filter(
        (write) =>
          entityWriteWaiting(write, containerId, listed.fetch ?? 0) ||
          (write.container !== containerId && write.answered === undefined)
      )
      return kept.length === list.length ? list : kept
    })
  }, [listed, containerId])
  const objectsData = objectListData?.objects
  const watchedIds = objectListData?.watched

  // A container still filling has a list fetched before the sync landed; ask
  // again once it is filled, as the held list would otherwise stand.
  const filling = useRef(!container.populated)
  useEffect(() => {
    if (container.populated && filling.current) {
      void queryClient.invalidateQueries({ queryKey: ['objects', containerId] })
      void queryClient.invalidateQueries({ queryKey: ['people', containerId] })
    }
    filling.current = !container.populated
  }, [container.populated, containerId, queryClient])

  // While the container is empty and no view was specified in the URL, switch
  // to the view the app nominates (crm's companies view).
  const didAutoSwitch = useRef(false)
  useEffect(() => {
    if (!emptyViewClass || didAutoSwitch.current || search.view) return
    if (objectsData && objectsData.length === 0) {
      const fallbackView = design.views.find((v) =>
        v.classes?.includes(emptyViewClass)
      )
      if (fallbackView && fallbackView.id !== activeViewId) {
        didAutoSwitch.current = true
        setActiveViewId(fallbackView.id)
      }
    }
  }, [objectsData, design.views, search.view, activeViewId, emptyViewClass])

  // Load people for resolving user field values to names
  const { data: peopleData } = useQuery(
    entityPeopleQuery(api.listPeople, containerId)
  )

  // The names of everyone a value names: the members, and the names the item
  // list carries for anyone else (a server that sends them).
  const peopleMap = useMemo(
    () => entityPeopleNames(peopleData, listed),
    [peopleData, listed]
  )

  // An item's text as the reader sees it, lower-cased, for the search box:
  // an option's name and a person's, not the ids stored for them; a
  // checklist's items, not its JSON, whose keys ("done", "text") matched
  // every item holding one; a day as stored and as written; and the
  // readable id (PROJ-14), which is no value at all. Built once per list.
  const searchText = useMemo(() => {
    // By the object itself: a refetched list brings new ones.
    const texts = new WeakMap<TObject, string>()
    return (obj: TObject) => {
      const known = texts.get(obj)
      if (known !== undefined) return known
      const fields = design.fields[obj.class] || []
      const options = design.options[obj.class] || {}
      const parts: string[] = [obj.readable ?? '']
      for (const [fieldId, value] of Object.entries(obj.values)) {
        if (typeof value !== 'string' || !value) continue
        const field = fields.find((f) => f.id === fieldId)
        switch (field?.fieldtype) {
          case 'enumerated':
            parts.push(
              (options[fieldId] || []).find((o) => o.id === value)?.name ?? ''
            )
            break
          case 'user':
            parts.push(peopleMap[value] ?? '')
            break
          case 'checklist':
            parts.push(...checklistItems(value).map((item) => item.text))
            break
          case 'checkbox':
            break
          case 'date':
            parts.push(value, formatDay(value))
            break
          default:
            parts.push(value)
        }
      }
      const text = parts.join('\n').toLowerCase()
      texts.set(obj, text)
      return text
    }
  }, [design.fields, design.options, peopleMap, formatDay])

  // The moves not yet settled, in the order made. A refusal reads them at
  // once, before the next move's request is built, where `writes` holds them
  // only as of the last render.
  const moves = useRef<EntityWrite<TObject>[]>([])
  // A write drawn over the list until it holds it (see EntityWrite).
  const draw = (apply: (objects: TObject[]) => TObject[]) => {
    const write: EntityWrite<TObject> = { container: containerId, apply }
    setWrites((list) => [...list, write])
    return write
  }
  // A move's write, with the object moved and the place it is drawn and sent
  // to, which a refused move before it can change (unanchor).
  const drawMove = (
    object: string,
    place: EntityPlace | undefined,
    apply: (objects: TObject[]) => TObject[]
  ) => {
    const write = draw(apply)
    write.object = object
    write.place = place
    moves.current.push(write)
    return write
  }
  // A move waiting behind `refused` that was dropped beside its object, while
  // that was drawn where `refused` put it, keeps only its other neighbour:
  // beside the object it would land where the object still is, not where it
  // was dropped. A later move of the object draws it again, and drops after
  // that were made beside it there.
  const unanchor = (refused: EntityWrite<TObject> | undefined) => {
    const index = refused ? moves.current.indexOf(refused) : -1
    if (index < 0 || !refused?.object) return
    for (const later of moves.current.slice(index + 1)) {
      if (later.object === refused.object) break
      if (!later.place) continue
      if (later.place.after === refused.object) later.place.after = undefined
      if (later.place.before === refused.object) later.place.before = undefined
    }
  }
  // A write the server answered, drawn until a list fetched after `answered`.
  const answer = (write: EntityWrite<TObject> | undefined, answered: number) =>
    setWrites((list) =>
      list.map((item) => (item === write ? { ...item, answered } : item))
    )
  // A write the server refused, drawn no longer: the list shows what the
  // server holds, with the writes still waiting over it.
  const refuse = (write: EntityWrite<TObject> | undefined) =>
    setWrites((list) => list.filter((item) => item !== write))
  // One write of this container's objects at a time, in the order made, the
  // moves and reparents alike: on a subscribed container each is forwarded
  // to the owner, and two sent together could reach it the other way round.
  // A write waiting its turn is drawn from the drop all the same, since
  // onMutate runs at once and only the request waits. Each write names its
  // container in its variables: the page stays mounted when the reader opens
  // another container, and a write still waiting then takes the new render's
  // options, so a container read from the render would send it there.
  const writeScope = { id: `move:${containerId}` }

  // Move object mutation. An empty value keeps the column, as a reorder
  // sends; clear empties it, for a drop on the column for no value.
  const moveMutation = useMutation({
    scope: writeScope,
    mutationFn: async ({
      container: into,
      objectId,
      field,
      value,
      clear,
      place,
      rowField: rf,
      rowValue,
      promote,
      parent,
      scope,
    }: {
      container: string
      objectId: string
      field: string
      value: string
      clear?: boolean
      place?: EntityPlace
      rowField?: string
      rowValue?: string
      promote?: boolean
      parent?: string
      scope?: string
    }) => {
      await api.moveObject(into, objectId, {
        field,
        value,
        clear: clear ? 'true' : undefined,
        // Both neighbours the drop showed: the server places the object
        // beside the one after while it is still in the column or parent
        // moved into, and beside the one before when it is not.
        after: place?.after,
        before: place?.before,
        row: rf ? { field: rf, value: rowValue } : undefined,
        promote: promote ? 'true' : undefined,
        parent,
        scope,
      })
      // Read as the answer arrives, before the list is asked for again.
      return entityObjectsFetches()
    },
    onMutate: ({
      objectId,
      field,
      value,
      clear,
      place,
      rowField: rf,
      rowValue,
      promote,
      parent,
      scope,
    }) =>
      drawMove(objectId, place, (objects) => {
        // The keys the server will write: beside the first neighbour the
        // drop named that is in the column, lane and parent moved into, with
        // any object sharing that neighbour's key untied first, or after
        // every object's for a move to another column with neither.
        const moved = objects.find((o) => o.id === objectId)
        // The value written: the one sent, or none for a clear.
        const target = clear ? '' : value
        const current = (field && moved?.values[field]) || ''
        const changed =
          !!field && (clear ? current !== '' : !!value && value !== current)
        // The column the object ends in, which its own value keeps when
        // the move sends none.
        const into = clear ? '' : value || current
        // The lane it ends in, when the move names one.
        const lane = rf && rowValue !== undefined ? rowValue : undefined
        // A neighbour counts as the server counts it: in the column moved
        // into when the move names a field, in the lane moved into when it
        // names one, and among the children of the parent moved into or
        // reordered within when it names one.
        const within = parent !== undefined ? parent : scope
        // Whether `o` is in the column or lane holding `value` of `fieldId`.
        // The one for no value also holds, as boards draw them there, the
        // objects whose value no option of the field has for the moved
        // object's class, when the class enumerates it: a deleted option's,
        // or another class's.
        const holds = (o: TObject, fieldId: string, value: string) => {
          const held = o.values[fieldId] || ''
          if (held === value) return true
          if (value || !moved) return false
          const declared = (design.fields[moved.class] || []).find(
            (f) => f.id === fieldId
          )
          return (
            declared?.fieldtype === 'enumerated' &&
            !(design.options[moved.class]?.[fieldId] || []).some(
              (option) => option.id === held
            )
          )
        }
        let ranks = rankPlace(
          objects,
          objectId,
          place ?? {},
          (o) =>
            (within === undefined || (o.parent || '') === within) &&
            (!field || holds(o, field, into)) &&
            (lane === undefined || holds(o, rf || '', lane))
        )
        if (!ranks[objectId] && changed) {
          const last = objects.reduce<string | null>(
            (m, o) =>
              o.id !== objectId && (m === null || rankCompare(o.rank, m) > 0)
                ? o.rank
                : m,
            null
          )
          ranks = { [objectId]: rankBetween(last, null) }
        }

        // A move into another parent takes that parent's board column and
        // row, as the server copies them, so the card shows inside it at
        // once. The object and each descendant take only what their own
        // class accepts, and the move's own column and lane then cascade the
        // same way, a column or a lane alone as well as both.
        const newParent =
          parent !== undefined && parent !== moved?.parent
            ? objects.find((o) => o.id === parent)
            : undefined
        const inherited = newParent ? entityParentValues(design, newParent) : {}
        const cascaded: Record<string, string> = {}
        if (changed) {
          cascaded[field] = target
        }
        if (
          rf &&
          rowValue !== undefined &&
          rowValue !== (moved?.values[rf] || '')
        ) {
          cascaded[rf] = rowValue
        }

        const parentOf = entityParentOf(objects)
        return objects.map((item) => {
          // A neighbour that shared its key takes the one it was untied to.
          const obj =
            ranks[item.id] && item.id !== objectId
              ? { ...item, rank: ranks[item.id] }
              : item
          if (obj.id === objectId) {
            // An empty value keeps the column, as the server keeps it, and a
            // clear empties it.
            const placed = entityCascade(design, obj, inherited)
            const updatedValues = { ...placed.values }
            if (field && (clear || value)) updatedValues[field] = target
            if (rf && rowValue !== undefined) {
              updatedValues[rf] = rowValue
            }
            return {
              ...obj,
              rank: ranks[obj.id] ?? obj.rank,
              values: updatedValues,
              ...(promote ? { parent: '' } : {}),
              ...(parent !== undefined ? { parent } : {}),
            }
          }
          // Cascade column and row changes to descendants.
          if (isUnder(parentOf, obj.id, objectId)) {
            return entityCascade(
              design,
              entityCascade(design, obj, inherited),
              cascaded
            )
          }
          return obj
        })
      }),
    onSuccess: (answered, _variables, write) => answer(write, answered),
    onError: (err, _variables, write) => {
      unanchor(write)
      refuse(write)
      toast.error(getErrorMessage(err, labels.moveFailed))
    },
    onSettled: (_answered, _err, variables, write) => {
      moves.current = moves.current.filter((item) => item !== write)
      queryClient.invalidateQueries({
        queryKey: ['objects', variables.container],
      })
    },
  })

  // Reparent object mutation, in turn with the moves.
  const reparentMutation = useMutation({
    scope: writeScope,
    mutationFn: async ({
      container: into,
      objectId,
      parentId,
    }: {
      container: string
      objectId: string
      parentId: string | null
    }) => {
      await api.updateObject(into, objectId, {
        parent: parentId || '',
      })
      return entityObjectsFetches()
    },
    onMutate: ({ objectId, parentId }) =>
      draw((objects) => {
        // The object and its descendants take the new parent's board
        // columns and rows, each what its own class accepts, as the server
        // gives them.
        const moved = objects.find((o) => o.id === objectId)
        const newParent =
          parentId && parentId !== moved?.parent
            ? objects.find((o) => o.id === parentId)
            : undefined
        const inherited = newParent ? entityParentValues(design, newParent) : {}
        const parentOf = entityParentOf(objects)
        return objects.map((obj) => {
          if (obj.id === objectId) {
            return {
              ...entityCascade(design, obj, inherited),
              parent: parentId || '',
            }
          }
          if (isUnder(parentOf, obj.id, objectId)) {
            return entityCascade(design, obj, inherited)
          }
          return obj
        })
      }),
    onSuccess: (answered, _variables, write) => answer(write, answered),
    onError: (err, _variables, write) => {
      refuse(write)
      toast.error(getErrorMessage(err, labels.moveFailed))
    },
    onSettled: (_answered, _err, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['objects', variables.container],
      })
    },
  })

  // Delete column (option) mutation
  const deleteColumnMutation = useMutation({
    mutationFn: async ({
      classId,
      fieldId,
      optionId,
    }: {
      classId: string
      fieldId: string
      optionId: string
    }) => {
      return api.deleteOption(containerId, classId, fieldId, optionId)
    },
    onSuccess: () => {
      router.invalidate()
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, labels.columnDeleteFailed))
    },
  })

  // Rename column (option) mutation
  const renameColumnMutation = useMutation({
    mutationFn: async ({
      classId,
      fieldId,
      optionId,
      name,
    }: {
      classId: string
      fieldId: string
      optionId: string
      name: string
    }) => {
      return api.updateOption(containerId, classId, fieldId, optionId, { name })
    },
    onSuccess: () => {
      router.invalidate()
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, labels.columnRenameFailed))
    },
  })

  // Create column (option) mutation
  const createColumnMutation = useMutation({
    mutationFn: async ({
      classId,
      fieldId,
      name,
      colour,
    }: {
      classId: string
      fieldId: string
      name: string
      colour: string
    }) => {
      return api.createOption(containerId, classId, fieldId, { name, colour })
    },
    onSuccess: () => {
      router.invalidate()
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, labels.columnCreateFailed))
    },
  })

  // Reorder columns (options) mutation
  const reorderColumnsMutation = useMutation({
    mutationFn: async ({
      classId,
      fieldId,
      order,
    }: {
      classId: string
      fieldId: string
      order: string[]
    }) => {
      return api.reorderOptions(containerId, classId, fieldId, order)
    },
    onSuccess: () => {
      router.invalidate()
      setIsReorderingColumns(false)
      setPendingColumnOrder(null)
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, labels.columnReorderFailed))
    },
  })

  const unsubscribeMutation = useMutation({
    mutationFn: () => api.unsubscribe(container.id),
    onSuccess: () => {
      void refreshSidebar()
      queryClient.invalidateQueries({ queryKey: [listKey] })
    },
  })

  const handleUnsubscribe = async () => {
    try {
      await toastAction(unsubscribeMutation.mutateAsync(), {
        loading: labels.unsubscribing,
        success: labels.unsubscribed,
        error: (e) => getErrorMessage(e, labels.unsubscribeFailed),
      })
      setUnsubscribeOpen(false)
      onLeave()
    } catch {
      // toast already shown
    }
  }

  // Filter objects
  const filteredObjects = useMemo(() => {
    let result = objectsData || []

    // Apply view's class filter (if view has specific classes selected)
    const viewClasses = activeView?.classes || []
    if (viewClasses.length > 0) {
      result = result.filter((obj) => viewClasses.includes(obj.class))
    }

    // Apply search filter: over what the cards and rows show, not the stored
    // values (see searchText)
    if (filters.search) {
      const searchLower = filters.search.toLowerCase()
      result = result.filter((obj) => searchText(obj).includes(searchLower))
    }

    // Apply watched filter
    if (filters.watched && watchedIds) {
      const watchedSet = new Set(watchedIds)
      result = result.filter((obj) => watchedSet.has(obj.id))
    }

    return result
  }, [objectsData, watchedIds, filters, activeView?.classes, searchText])

  // Keyboard navigation helpers
  // The items in the order the active view draws them: its cards column by
  // column, its rows top to bottom, folded ones left out. Only the view
  // knows that order, and it marks each item drawn with data-card-id; a view
  // that marks none is stepped through in the list's own order.
  const displayOrder = useCallback(() => {
    const listed = new Set(filteredObjects.map((obj) => obj.id))
    const drawn: string[] = []
    const seen = new Set<string>()
    for (const element of contentRef.current?.querySelectorAll(
      '[data-card-id]'
    ) ?? []) {
      const id = element.getAttribute('data-card-id') ?? ''
      if (listed.has(id) && !seen.has(id)) {
        seen.add(id)
        drawn.push(id)
      }
    }
    return drawn.length > 0 ? drawn : filteredObjects.map((obj) => obj.id)
  }, [filteredObjects])

  // Step the selection, drawn by the view, with the focus following it so
  // Enter opens it and a screen reader says which it is. With the panel
  // open the panel follows instead, and keeps the focus.
  const step = useCallback(
    (offset: 1 | -1) => {
      const order = displayOrder()
      if (order.length === 0) return
      const current = order.indexOf(selectedObjectId ?? selectedCardId ?? '')
      const next =
        order[
          current === -1
            ? offset === 1
              ? 0
              : order.length - 1
            : (current + offset + order.length) % order.length
        ]
      setSelectedCardId(next)
      if (selectedObjectId) {
        setSelectedObjectId(next)
        return
      }
      const item = contentRef.current?.querySelector(
        `[data-card-id="${CSS.escape(next)}"]`
      )
      const target = item?.matches('[data-card-focus]')
        ? item
        : item?.querySelector('[data-card-focus]')
      if (target instanceof HTMLElement) {
        target.focus()
        target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
      }
    },
    [displayOrder, selectedCardId, selectedObjectId]
  )
  const handleSelectNext = useCallback(() => step(1), [step])
  const handleSelectPrevious = useCallback(() => step(-1), [step])

  const handleOpenSelected = useCallback(() => {
    if (
      selectedCardId &&
      filteredObjects.some((obj) => obj.id === selectedCardId)
    ) {
      setSelectedObjectId(selectedCardId)
    }
  }, [selectedCardId, filteredObjects])

  const handleSwitchView = useCallback(
    (index: number) => {
      if (index < design.views.length) {
        setActiveViewId(design.views[index].id)
        setSort(viewSortState(design.views[index]))
      }
    },
    [design.views]
  )

  // Get the column and row fields for the current view
  const columnField = activeView?.columns || ''
  const rowField = activeView?.rows || ''

  // How many objects hold each value of the column field, over the whole
  // list: the board draws only what the search, the Watched filter and the
  // view let through, and nests children inside parents, so a column can
  // draw no card while objects still hold its value. Deleting it then would
  // leave them holding an option that no longer exists.
  const columnCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    if (!columnField) return counts
    for (const obj of objectsData ?? []) {
      const value = obj.values[columnField]
      if (value) counts[value] = (counts[value] ?? 0) + 1
    }
    return counts
  }, [objectsData, columnField])

  // Get default column value (first option of column field for the view's class)
  const viewClasses = activeView?.classes
  const boardClass = useMemo(() => {
    if (viewClasses?.length) {
      return (
        design.classes.find((c) => c.id === viewClasses[0]) ?? design.classes[0]
      )
    }
    return design.classes[0]
  }, [design.classes, viewClasses])

  const getDefaultColumnValue = useCallback(() => {
    const effectiveType = boardClass?.id
    if (
      effectiveType &&
      design.options[effectiveType]?.[columnField]?.length > 0
    ) {
      return [
        {
          field: columnField,
          value: design.options[effectiveType][columnField][0].id,
        },
      ]
    }
    return undefined
  }, [boardClass, design.options, columnField])

  const baselineColumnOrder = useMemo(() => {
    const effectiveType = boardClass?.id
    if (!effectiveType || !columnField) return []
    return design.options[effectiveType]?.[columnField]?.map((o) => o.id) ?? []
  }, [boardClass, design.options, columnField])

  const handleOpenCreateDialog = useCallback(() => {
    if (design.classes.length === 0) {
      toast.error(noClasses)
      return
    }
    setSelectedObjectId(null)
    setCreateDefaultFields(getDefaultColumnValue())
    // Nothing of a child or a copy made before carries into a plain new item.
    setCreateDefaultParent(undefined)
    setCreateChildClasses(undefined)
    setCreateCopy(undefined)
    setCreateDialogOpen(true)
  }, [design.classes.length, getDefaultColumnValue, noClasses])

  // Keyboard shortcuts
  useKeyboardShortcuts({
    onCreateNew: canCreate(access) ? handleOpenCreateDialog : undefined,
    onFocusSearch: () => setShowViewOptions(!showViewOptions),
    onSwitchView: handleSwitchView,
    onSelectNext: handleSelectNext,
    onSelectPrevious: handleSelectPrevious,
    onOpenSelected: handleOpenSelected,
    onEditSelected: handleOpenSelected,
    onClose: () => {
      // The detail panel owns its own Escape (the sheet's dismiss handling →
      // onOpenChange → onClose). Also clearing the selection from here made two
      // handlers race on one keypress and unmounted the panel mid-dismiss.
      if (selectedObjectId) return
      setSelectedCardId(null)
    },
    // No flag for the page's own dialogs: the hook leaves every key a dialog,
    // menu or select has focus in to it.
    onShowHelp: () => setShowShortcutsHelp(true),
  })

  const handleCardClick = (object: TObject) => {
    setSelectedObjectId(object.id)
    // The keys go on from the item last opened.
    setSelectedCardId(object.id)
  }

  const handleCreateClick = (columnValue: string, rowValue?: string) => {
    if (design.classes.length === 0) {
      toast.error(noClasses)
      return
    }
    const fields = [{ field: columnField, value: columnValue }]
    if (rowValue !== undefined && rowField) {
      fields.push({ field: rowField, value: rowValue })
    }
    setSelectedObjectId(null)
    setCreateDefaultFields(fields)
    setCreateDefaultParent(undefined)
    setCreateChildClasses(undefined)
    setCreateCopy(undefined)
    setCreateDialogOpen(true)
  }

  // Copy in an object's panel: the panel gives way to the new-item form,
  // filled from the object, which makes the copy only on Create.
  const handleCopy = (copy: EntityObjectCopy) => {
    setSelectedObjectId(null)
    setCreateDefaultFields(
      Object.entries(copy.values).map(([field, value]) => ({ field, value }))
    )
    setCreateDefaultParent(copy.parent || undefined)
    setCreateChildClasses(undefined)
    setCreateCopy(copy)
    setCreateDialogOpen(true)
  }

  // Double-click on an object: create a child of that object
  const handleCreateChild = (parent: TObject) => {
    setSelectedObjectId(null)
    // Find all classes that can be children of this object's class
    const childClasses = design.classes
      .filter((c) => (design.hierarchy[c.id] || []).includes(parent.class))
      .map((c) => c.id)
    if (childClasses.length === 0) return
    // Pre-fill column fields from the parent's values
    const fields: { field: string; value: string }[] = []
    if (columnField && parent.values[columnField]) {
      fields.push({ field: columnField, value: parent.values[columnField] })
    }
    setCreateDefaultFields(fields.length > 0 ? fields : undefined)
    setCreateDefaultParent(parent.id)
    setCreateChildClasses(childClasses)
    setCreateCopy(undefined)
    setCreateDialogOpen(true)
  }

  const handleMoveObject = (
    objectId: string,
    newValue: string,
    place?: EntityPlace,
    newRow?: string,
    promote?: boolean,
    parent?: string,
    clear?: boolean,
    scope?: string
  ) => {
    moveMutation.mutate({
      container: containerId,
      objectId,
      // The column field only for a drop in a column drawn for a value, or a
      // clear, so the server takes the drop's neighbours from the cards
      // holding exactly that value. The column for no value also draws the
      // cards whose value no column is drawn for, and a card's children are
      // drawn whatever their own: naming the field there would refuse the
      // neighbours whose value is not the card's, and a class without the
      // field would be refused outright.
      field: newValue || clear ? columnField || '' : '',
      value: newValue,
      clear,
      // A place of the move's own: a refused move before it may change it.
      place: place && { ...place },
      rowField: newRow !== undefined ? rowField : undefined,
      rowValue: newRow,
      promote,
      parent,
      scope,
    })
  }

  // Destructured rather than closing over the mutation object, which react-query
  // rebuilds every render while `mutate` itself stays stable.
  const { mutate: mutateMove } = moveMutation

  // A row moved to another group: dropped on its heading, between its rows
  // (at the place among them), or chosen from the row's menu. The group for
  // no value clears the field, where an empty value would keep it.
  const handleListMoveObject = useCallback(
    (
      objectId: string,
      statusFieldId: string,
      newStatus: string,
      place?: EntityPlace
    ) => {
      mutateMove({
        container: containerId,
        objectId,
        field: statusFieldId,
        value: newStatus,
        clear: !newStatus,
        place: place && { ...place },
      })
    },
    [mutateMove, containerId]
  )

  const handleReparent = (objectId: string, newParentId: string | null) => {
    reparentMutation.mutate({
      container: containerId,
      objectId,
      parentId: newParentId,
    })
  }

  // Reorder among the object's siblings, between the two it was dropped
  // between, naming their parent, when the list drew only its children
  // there, so the server takes those two only from them.
  const handleReorder = (
    objectId: string,
    place: EntityPlace,
    scope?: string
  ) => {
    moveMutation.mutate({
      container: containerId,
      objectId,
      field: '',
      value: '',
      place: { ...place },
      scope,
    })
  }

  const handleDeleteColumn = async (
    classId: string,
    fieldId: string,
    optionId: string
  ) => {
    await deleteColumnMutation.mutateAsync({ classId, fieldId, optionId })
  }

  const handleRenameColumn = async (
    classId: string,
    fieldId: string,
    optionId: string,
    newName: string
  ) => {
    await renameColumnMutation.mutateAsync({
      classId,
      fieldId,
      optionId,
      name: newName,
    })
  }

  const handleExportCSV = useCallback(() => {
    if (!csvExport) return
    if (filteredObjects.length === 0) {
      toast.error(csvExport.noObjects)
      return
    }

    // Collect option name lookups: fieldId -> optionId -> displayName
    const optionNames: Record<string, Record<string, string>> = {}
    for (const classOptions of Object.values(design.options)) {
      for (const [fieldId, opts] of Object.entries(classOptions)) {
        if (!optionNames[fieldId]) optionNames[fieldId] = {}
        for (const opt of opts) {
          optionNames[fieldId][opt.id] = opt.name
        }
      }
    }

    const headers = [
      csvExport.idColumn,
      csvExport.classColumn,
      csvExport.parentColumn,
      ...allFields.map((f) => f.name),
    ]
    const rows = filteredObjects.map((obj) => {
      const cls = design.classes.find((c) => c.id === obj.class)
      const cells = [
        obj.id,
        cls?.name ?? obj.class,
        obj.parent,
        ...allFields.map((f) => {
          const raw = obj.values[f.id] ?? ''
          if (f.fieldtype === 'enumerated')
            return optionNames[f.id]?.[raw] ?? raw
          if (f.fieldtype === 'user') return peopleMap[raw] ?? raw
          return raw
        }),
      ]
      return cells.map((cell) => `"${csvCell(cell)}"`).join(',')
    })

    const csv = [headers.map((h) => `"${csvCell(h)}"`).join(','), ...rows].join(
      '\n'
    )
    // A byte order mark first: Excel opens a .csv without one in the
    // system's legacy code page, and every name outside ASCII arrives as
    // mojibake. The Blob's charset does not reach a saved file.
    const blob = new Blob([String.fromCharCode(0xfeff) + csv], {
      type: 'text/csv;charset=utf-8;',
    })
    const filename = (exportName(container.name) || backupSlug) + '.csv'
    // A bare anchor-click save silently no-ops in the shell's sandboxed
    // iframe; shellSaveBlob hands the blob to the parent shell to save.
    void shellSaveBlob(blob, filename).then((ok) => {
      if (ok) {
        toast.success(labels.downloaded(filename))
      } else {
        toast.error(labels.exportFailed)
      }
    })
  }, [
    csvExport,
    filteredObjects,
    allFields,
    design.options,
    design.classes,
    container.name,
    backupSlug,
    peopleMap,
    labels,
  ])

  const handleViewChange = (viewId: string) => {
    setActiveViewId(viewId)
    // Each view carries its own default sort
    setSort(viewSortState(design.views.find((v) => v.id === viewId)))
  }

  // The dialog waits on the request: it stays open and pending until the
  // server answers, and keeps the name typed when it refuses.
  const handleAddColumn = async (name: string, colour: string) => {
    if (!boardClass) return
    await createColumnMutation.mutateAsync({
      classId: boardClass.id,
      fieldId: columnField,
      name,
      colour,
    })
  }

  const handleReorderColumns = (order: string[]) => {
    setPendingColumnOrder(order)
  }

  const handleSaveColumnOrder = () => {
    if (!boardClass || !pendingColumnOrder) return
    if (arraysEqual(pendingColumnOrder, baselineColumnOrder)) {
      handleCancelReorder()
      return
    }
    reorderColumnsMutation.mutate({
      classId: boardClass.id,
      fieldId: columnField,
      order: pendingColumnOrder,
    })
  }

  const handleCancelReorder = () => {
    setIsReorderingColumns(false)
    setPendingColumnOrder(null)
  }

  const primaryActionLabel = (() => {
    const activeViewClasses = activeView?.classes || []
    if (activeViewClasses.length === 1) {
      const cls = design.classes.find((c) => c.id === activeViewClasses[0])
      if (cls) return labels.createAction(cls.name)
    }
    return labels.createAction()
  })()

  return (
    <>
      <PageHeader
        title={container.name}
        icon={<Icon className='size-4 md:size-5' />}
        primaryAction={
          canCreate(access) ? (
            <Button
              variant='outline'
              size='sm'
              className='px-2.5'
              onClick={handleOpenCreateDialog}
            >
              <Plus className='size-4' />
              <span className='md:hidden'>{labels.createShort}</span>
              <span className='hidden md:inline'>{primaryActionLabel}</span>
            </Button>
          ) : undefined
        }
        menuAction={
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton variant='ghost' label={labels.pageActions}>
                <Ellipsis className='size-4' />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align='end'>
              <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
                <SlidersHorizontal className='size-4 me-2' />
                {labels.viewOptions}
                <Switch
                  className='ms-auto'
                  checked={showViewOptions}
                  onCheckedChange={setShowViewOptions}
                />
              </DropdownMenuItem>
              {canDesign(access) && activeView?.viewtype !== 'list' && (
                <>
                  <DropdownMenuItem
                    onClick={() => setAddColumnDialogOpen(true)}
                  >
                    <Columns3 className='size-4 me-2' />
                    {labels.addColumn}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setIsReorderingColumns(true)}
                  >
                    <GripVertical className='size-4 me-2' />
                    {labels.reorderColumns}
                  </DropdownMenuItem>
                </>
              )}
              <DropdownMenuSeparator />
              {csvExport && (
                <DropdownMenuItem onClick={handleExportCSV}>
                  <Download className='size-4 me-2' />
                  {csvExport.menuAction}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={handleDataExport}>
                <FileDown className='size-4 me-2' />
                {labels.exportData}
              </DropdownMenuItem>
              {/* People who can edit only: a view-only subscriber is not
                  handed a one-click copy of someone else's data. */}
              {duplicate && canWrite(access) && (
                <DropdownMenuItem
                  // Whether the original has items decides how it is copied,
                  // so Duplicate waits for the list. A list that failed to
                  // load has not said either way.
                  disabled={!populated || !objectsData}
                  onClick={() => setDuplicateOpen(true)}
                >
                  <Copy className='size-4 me-2' />
                  {duplicate.menuAction}
                </DropdownMenuItem>
              )}
              {/* Canonical menu tail: Share, Design, Settings, Unsubscribe. */}
              {isOwner && (
                // A post or message of the container is its name and its
                // page's address; its link is the mochi:// one another
                // server joins by.
                <ShareSubmenu
                  share={() => ({ text: container.name, url: shareUrl() })}
                  link={async () => (await api.share(container.id)).data.link}
                  labels={labels.share}
                />
              )}
              {canDesign(access) && designMenuItem}
              {settingsMenuItem}
              {!isOwner && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => setUnsubscribeOpen(true)}>
                    <LogOut className='size-4 me-2' />
                    {labels.unsubscribe}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />
      {showViewOptions &&
        renderViewOptionsBar({
          fields: allFields,
          filters,
          onFilterChange: setFilters,
          activeViewId,
          onViewChange: handleViewChange,
          sort,
          onSortChange: setSort,
          showSort: true,
        })}
      {isReorderingColumns && (
        <div className='flex items-center justify-between px-4 py-2 bg-muted border-b'>
          <span className='text-sm text-muted-foreground'>
            {labels.reorderHint}
          </span>
          <div className='flex items-center gap-2'>
            <Button variant='outline' size='sm' onClick={handleCancelReorder}>
              {labels.cancel}
            </Button>
            <Button
              size='sm'
              onClick={handleSaveColumnOrder}
              disabled={
                !pendingColumnOrder ||
                arraysEqual(pendingColumnOrder, baselineColumnOrder)
              }
              loading={reorderColumnsMutation.isPending}
              icon={<Check className='size-4' />}
            >
              {labels.save}
            </Button>
          </div>
        </div>
      )}
      {!hintDismissed &&
        !isReorderingColumns &&
        activeView?.viewtype !== 'list' &&
        canCreate(access) && (
          <div className='flex items-center justify-between px-4 py-2 bg-muted border-b'>
            <span className='text-sm text-muted-foreground'>
              {labels.boardHint}
            </span>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant='ghost'
                  size='icon'
                  className='size-6'
                  onClick={dismissBoardHint}
                  aria-label={labels.dismissBoardHint}
                >
                  <X className='size-4' />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{labels.dismissBoardHint}</TooltipContent>
            </Tooltip>
          </div>
        )}
      <Main fluid className='flex flex-col min-h-0 min-w-0 flex-1 !p-0'>
        {/* Content area */}
        <EntityContentScroller
          layout={activeView?.viewtype === 'list' ? 'list' : 'board'}
          bare={!populated || objectsLoading || objectsMissing}
        >
          <div ref={contentRef} className='contents'>
            {!populated || objectsLoading ? (
              <LoadingContent />
            ) : objectsMissing ? (
              <div className='p-4'>
                <GeneralError
                  error={objectsFailure}
                  minimal
                  mode='inline'
                  reset={() => {
                    void refetchObjects()
                  }}
                />
              </div>
            ) : activeView?.viewtype === 'list' ? (
              renderTree({
                objects: filteredObjects,
                peopleMap,
                viewFields: activeView?.fields,
                viewShow: activeView?.show,
                viewClasses: activeView?.classes,
                statusField: activeView?.columns,
                borderField: activeView?.border,
                sort,
                onCardClick: handleCardClick,
                onReparent: canWrite(access) ? handleReparent : undefined,
                onReorder: canWrite(access) ? handleReorder : undefined,
                onMoveObject: canWrite(access)
                  ? handleListMoveObject
                  : undefined,
                selectedObjectId: selectedObjectId ?? selectedCardId,
                onCreateClick: canCreate(access)
                  ? handleOpenCreateDialog
                  : undefined,
              })
            ) : (
              renderBoard({
                objects: filteredObjects,
                statusField: columnField,
                rowField,
                borderField: activeView?.border,
                viewFields: activeView?.fields,
                viewClasses: activeView?.classes,
                sort,
                peopleMap,
                onCardClick: handleCardClick,
                onCardDoubleClick: canCreate(access)
                  ? handleCreateChild
                  : undefined,
                onCreateClick: canCreate(access)
                  ? handleCreateClick
                  : undefined,
                onMoveObject: canWrite(access) ? handleMoveObject : undefined,
                onReparentObject: canWrite(access) ? handleReparent : undefined,
                onRenameColumn: canDesign(access)
                  ? handleRenameColumn
                  : undefined,
                onDeleteColumn: canDesign(access)
                  ? handleDeleteColumn
                  : undefined,
                isReordering: isReorderingColumns,
                onReorderColumns: handleReorderColumns,
                collapsedColumns: collapsedColumns[containerId]?.[columnField],
                onToggleColumnCollapsed: (columnId) => {
                  // Folded or opened as the column on screen asks; the other
                  // boards and columns stored stay as they are.
                  const fold = !(
                    collapsedColumns[containerId]?.[columnField] ?? []
                  ).includes(columnId)
                  setCollapsedColumns((previous) => {
                    const board = previous[containerId] ?? {}
                    const others = (board[columnField] ?? []).filter(
                      (c) => c !== columnId
                    )
                    return {
                      ...previous,
                      [containerId]: {
                        ...board,
                        [columnField]: fold ? [...others, columnId] : others,
                      },
                    }
                  })
                },
                collapsedRows: rowField
                  ? collapsedRows[containerId]?.[rowField]
                  : undefined,
                onToggleRowCollapsed: (rowId) => {
                  if (!rowField) return
                  const fold = !(
                    collapsedRows[containerId]?.[rowField] ?? []
                  ).includes(rowId)
                  setCollapsedRows((previous) => {
                    const board = previous[containerId] ?? {}
                    const others = (board[rowField] ?? []).filter(
                      (r) => r !== rowId
                    )
                    return {
                      ...previous,
                      [containerId]: {
                        ...board,
                        [rowField]: fold ? [...others, rowId] : others,
                      },
                    }
                  })
                },
                selectedObjectId: selectedObjectId ?? selectedCardId,
                columnCounts,
              })
            )}
          </div>
        </EntityContentScroller>
      </Main>

      {/* Object detail dialog */}
      {renderDetailPanel({
        objectId: selectedObjectId,
        onCopy: handleCopy,
        onClose: () => setSelectedObjectId(null),
      })}

      {canCreate(access) &&
        renderCreateDialog({
          open: createDialogOpen,
          onOpenChange: setCreateDialogOpen,
          defaultFields: createDefaultFields,
          defaultParent: createDefaultParent,
          defaultClass: createCopy?.class,
          copied: createCopy?.attachments,
          // A copy keeps the class of the object it copies, whatever the
          // view shows.
          allowedClasses: createCopy
            ? undefined
            : createChildClasses ||
              (activeView?.classes?.length ? activeView.classes : undefined),
        })}

      {duplicate && canWrite(access) && (
        <EntityDuplicateDialog
          {...duplicate}
          open={duplicateOpen}
          onOpenChange={setDuplicateOpen}
          sourceId={container.id}
          sourceName={container.name}
          empty={objectsData?.length === 0}
        />
      )}

      <KeyboardShortcutsHelp
        open={showShortcutsHelp}
        onOpenChange={setShowShortcutsHelp}
      />

      <EntityOptionDialog
        open={addColumnDialogOpen}
        onOpenChange={setAddColumnDialogOpen}
        onAdd={handleAddColumn}
        title={labels.addColumn}
      />

      <ConfirmDialog
        open={unsubscribeOpen}
        onOpenChange={setUnsubscribeOpen}
        title={labels.unsubscribeTitle}
        desc={labels.unsubscribeDescription}
        confirmText={labels.unsubscribe}
        icon={<LogOut className='size-4' />}
        handleConfirm={() => void handleUnsubscribe()}
        isLoading={unsubscribeMutation.isPending}
      />
    </>
  )
}
