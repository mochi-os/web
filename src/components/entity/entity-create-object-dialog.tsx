// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// Create-object sheet for the object/class/field apps. Two container ids
// deliberately: `containerId` is the route parameter the object list is cached
// under, `recordId` is the entity record id the write endpoints take.

import { Trans } from '@lingui/react/macro'
import { t } from '@lingui/core/macro'
import { useMutation, useQueryClient, useQuery } from '@tanstack/react-query'
import { Paperclip, Plus, Upload, X } from 'lucide-react'
import { useState, useMemo, useEffect, useRef, type ReactNode } from 'react'
import type { TransferProgress } from '../../lib/http'
import { Button } from '../ui/button'
import { Label } from '../ui/label'
import {
  SidePanel,
  SidePanelBody,
  SidePanelFooter,
  SidePanelHeader,
} from '../ui/side-panel'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select'
import {
  ComposerAttachments,
  dropActiveClass,
  useComposerDrop,
} from '../comment-composer'
import { UploadProgress } from '../ui/upload-progress'
import { cn, naturalCompare } from '../../lib/utils'
import { useImageObjectUrls } from '../../hooks/use-image-object-urls'
import { useUploadProgress } from '../../hooks/use-upload-progress'
import { useFormat } from '../../hooks/use-format'
import { useAttachmentError } from '../../hooks/use-attachment-error'
import { useShellStorage } from '../../hooks/use-shell-storage'
import { removePendingFile } from '../../lib/attachment-utils'
import { mergePendingFiles } from '../../lib/composer-files'
import { moveItem } from '../../lib/reorder'
import { rankBetween, rankCompare } from '../../lib/rank'
import { EntityFieldEditor } from './entity-field-editor'
import { entityObjectsQuery, entityPeopleQuery } from './entity-queries'
import type { EntityDesign, EntityObject } from '../../types/entity-object'
import {
  entityObjectTitle,
  type EntityTitleObject,
} from '../../lib/entity-title'

// The shell storage key of the values new items take from the last one
// created on this device, as the calendars app keeps an event's all-day.
const REMEMBERED = 'create:remembered'

export interface EntityCreateObjectDialogProps<TObject extends EntityObject> {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Route parameter the object list is cached under. */
  containerId: string
  /** The entity record's own id, which the write endpoints take. */
  recordId: string
  design: EntityDesign
  /** Readable-id prefix, when the app issues them. */
  prefix?: string
  defaultFields?: { field: string; value: string }[]
  defaultParent?: string
  /** The class the form opens on, when it can be created: a copy's. */
  defaultClass?: string
  /** Attachments of another object that Create copies onto the new one. */
  copied?: { id: string; name: string }[]
  allowedClasses?: string[]
  onCreated?: (id: string, number?: number, readable?: string) => void
  /** Screen-reader only sheet title and description; each app words its own. */
  srTitle: ReactNode
  srDescription: ReactNode
  /** Turns the shared fields into the app's object type for the cache write. */
  buildObject: (base: EntityObject) => TObject
  listObjects: (
    containerId: string
  ) => Promise<{ data: { objects: TObject[]; watched?: string[] } }>
  listPeople: (
    containerId: string
  ) => Promise<{ data: { people: { id: string; name: string }[] } }>
  createObject: (
    recordId: string,
    data: {
      class: string
      title?: string
      parent?: string
      values?: Record<string, string>
    }
  ) => Promise<{
    data: {
      id: string
      number?: number
      readable?: string
      parent?: string
      /** The values it was created with. Absent from an older server. */
      values?: Record<string, string>
    }
  }>
  setValue: (
    recordId: string,
    objectId: string,
    fieldId: string,
    value: string
  ) => Promise<unknown>
  uploadAttachments: (
    recordId: string,
    objectId: string,
    files: File[],
    onProgress?: (event: TransferProgress) => void
  ) => Promise<unknown>
  /** Copies attachments the container already holds onto an object. */
  copyAttachments?: (
    recordId: string,
    objectId: string,
    attachments: string[]
  ) => Promise<unknown>
  searchUsers: (query: string) => Promise<{
    data: { results: { id: string; name: string; fingerprint: string }[] }
  }>
}

export function EntityCreateObjectDialog<TObject extends EntityObject>({
  open,
  onOpenChange,
  containerId,
  recordId,
  design,
  prefix,
  defaultFields,
  defaultParent,
  defaultClass,
  copied,
  allowedClasses,
  onCreated,
  srTitle,
  srDescription,
  buildObject,
  listObjects,
  listPeople,
  createObject,
  setValue,
  uploadAttachments,
  copyAttachments,
  searchUsers,
}: EntityCreateObjectDialogProps<TObject>) {
  const [error, setError] = useState<string | null>(null)
  const [selectedClass, setSelectedType] = useState(design.classes[0]?.id || '')
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({})
  const [parent, setParent] = useState('')
  const [pendingFiles, setPendingFiles] = useState<File[]>([])
  // The copied attachments the form still holds; any may be taken off.
  const [copies, setCopies] = useState<{ id: string; name: string }[]>([])
  const pendingFilePreviewUrls = useImageObjectUrls(pendingFiles)
  const fileInputRef = useRef<HTMLInputElement>(null)
  // The object the current attempt created. A retry after a failed value
  // write or upload resumes on it instead of creating a second one.
  const createdRef = useRef<{
    id: string
    number?: number
    readable?: string
    parent?: string
    savedValues: Map<string, string>
  } | null>(null)
  const { formatList } = useFormat()
  // The values each field the design flags "remember" held on the last item
  // created on this device, by container, then class, then field.
  const [remembered, setRemembered, rememberedKnown] = useShellStorage<
    Record<string, Record<string, Record<string, string>>>
  >(REMEMBERED, {})

  // Whether the attempt under way has copied its attachments, so a retry
  // after a later step failed does not copy them twice.
  const copiedRef = useRef(false)
  // How many files the step that failed was sending: the files go only in the
  // last step, so a failure before it is not theirs.
  const sendingRef = useRef(0)
  useEffect(() => {
    if (!open) {
      createdRef.current = null
      copiedRef.current = false
    }
  }, [open])

  // One staging path for the picker and for a drop, so the two cannot come to
  // disagree about what counts as a file already staged.
  const addFiles = (picked: File[]) => {
    if (picked.length === 0) return
    setPendingFiles((prev) => mergePendingFiles(prev, picked))
  }
  const queryClient = useQueryClient()
  const { progress: uploadProgress, upload } = useUploadProgress()
  const attachmentError = useAttachmentError()

  // Filter classes to those allowed by the current view
  const availableClasses = useMemo(() => {
    return allowedClasses?.length
      ? design.classes.filter((c) => allowedClasses.includes(c.id))
      : design.classes
  }, [allowedClasses, design.classes])

  // Load objects for parent selection (shares cache with design page)
  const { data: objectListData } = useQuery(
    entityObjectsQuery(listObjects, containerId)
  )
  const objectsData = objectListData?.objects

  // Filter out classes that cannot be created. One the hierarchy gives no
  // position at all never can, and the server refuses it; one that needs a
  // parent can once an object of an allowed parent class exists, which is
  // only known once the objects have loaded.
  const creatableClasses = useMemo(() => {
    return availableClasses.filter((cls) => {
      const parentClasses = design.hierarchy[cls.id] || []
      if (parentClasses.includes('')) return true
      if (!objectsData) return parentClasses.length > 0
      return objectsData.some((obj) => parentClasses.includes(obj.class))
    })
  }, [availableClasses, design.hierarchy, objectsData])

  // A value is usable when the field exists on the class and, for enumerated
  // fields, is one of that class's options. A board default comes from
  // whichever class the board renders, so on a multi-class view it can be
  // invalid (#467).
  const usableValue = (classId: string, fieldId: string, value: string) => {
    const field = (design.fields[classId] || []).find((f) => f.id === fieldId)
    if (!field) return false
    if (field.fieldtype !== 'enumerated') return true
    return (design.options[classId]?.[fieldId] || []).some(
      (o) => o.id === value
    )
  }

  // The first option of each required select the values leave empty, for the
  // class: such a field cannot be left without one.
  const fillRequired = (classId: string, values: Record<string, string>) => {
    const opts = design.options[classId] || {}
    for (const f of design.fields[classId] || []) {
      if (
        f.fieldtype === 'enumerated' &&
        f.flags?.split(',').includes('required') &&
        !values[f.id]
      ) {
        const fieldOpts = opts[f.id] || []
        if (fieldOpts.length > 0) {
          values[f.id] = fieldOpts[0].id
        }
      }
    }
    return values
  }

  // The class's fields whose value the next new item takes from the last.
  const rememberedFields = (classId: string) =>
    (design.fields[classId] || []).filter(
      (f) =>
        f.fieldtype === 'enumerated' &&
        (f.flags || '').split(',').includes('remember')
    )

  // The values a form starts with for a class: the defaults it can hold
  // (a column's or row's value, a copy's values), then the values the last
  // item created here left in the fields that remember theirs, then the
  // required selects. Applied where the form opens and where the class
  // changes, never on a design reload: the reload put them back over what the
  // user had typed. `memory` false leaves out the remembered values.
  const startValues = (classId: string, memory = true) => {
    const values: Record<string, string> = {}
    for (const df of defaultFields ?? []) {
      if (usableValue(classId, df.field, df.value)) {
        values[df.field] = df.value
      }
    }
    // A copy takes the copied item's values, empty ones included.
    if (memory && !defaultClass) {
      const kept = remembered[recordId]?.[classId] ?? {}
      for (const f of rememberedFields(classId)) {
        const value = kept[f.id]
        if (!values[f.id] && value && usableValue(classId, f.id, value)) {
          values[f.id] = value
        }
      }
    }
    return fillRequired(classId, values)
  }

  const resetRef = useRef({
    creatableClasses,
    defaultParent,
    defaultClass,
    copied,
    startValues,
  })
  resetRef.current = {
    creatableClasses,
    defaultParent,
    defaultClass,
    copied,
    startValues,
  }
  useEffect(() => {
    if (open) {
      const {
        creatableClasses,
        defaultParent,
        defaultClass,
        copied,
        startValues,
      } = resetRef.current
      const initialType =
        creatableClasses.find((c) => c.id === defaultClass)?.id ||
        creatableClasses[0]?.id ||
        ''
      setSelectedType(initialType)
      setParent(defaultParent || '')
      setPendingFiles([])
      setCopies(copied ?? [])
      setError(null)
      setFieldValues(startValues(initialType))
    }
  }, [open])

  // The remembered values arrived after the form opened (the shell answered
  // late): each field that remembers its value and still holds what the form
  // opened with takes it now. One the user has changed keeps their choice.
  const lateRef = useRef({ startValues, rememberedFields })
  lateRef.current = { startValues, rememberedFields }
  useEffect(() => {
    if (!open || !rememberedKnown || !selectedClass) return
    const { startValues, rememberedFields } = lateRef.current
    const opened = startValues(selectedClass, false)
    const kept = startValues(selectedClass)
    setFieldValues((prev) => {
      let next = prev
      for (const f of rememberedFields(selectedClass)) {
        if (kept[f.id] !== opened[f.id] && prev[f.id] === opened[f.id]) {
          next = { ...next, [f.id]: kept[f.id] }
        }
      }
      return next
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rememberedKnown])

  // The class the form was on can no longer be created (the objects it needs
  // a parent among have loaded): it moves to the first that can, with that
  // class's starting values.
  useEffect(() => {
    if (!open || creatableClasses.length === 0) return
    if (!creatableClasses.some((c) => c.id === selectedClass)) {
      const next = creatableClasses[0].id
      setSelectedType(next)
      setFieldValues(resetRef.current.startValues(next))
    }
  }, [open, creatableClasses, selectedClass])

  // The class or its design changed (another member's edit, a resync, a
  // poll while the container fills): drop only the values the class can no
  // longer hold - an option since deleted, a field another class lacks - and
  // fill a required select left empty. Typed values and chosen defaults stay.
  const pruneRef = useRef({ usableValue, fillRequired })
  pruneRef.current = { usableValue, fillRequired }
  useEffect(() => {
    if (!selectedClass) return
    const { usableValue, fillRequired } = pruneRef.current
    setFieldValues((prev) => {
      const next: Record<string, string> = {}
      for (const [fieldId, value] of Object.entries(prev)) {
        if (usableValue(selectedClass, fieldId, value)) {
          next[fieldId] = value
        }
      }
      return fillRequired(selectedClass, next)
    })
  }, [selectedClass, design.fields, design.options])

  // Fetch design members for the owner picker
  const { data: peopleData } = useQuery(
    entityPeopleQuery(listPeople, containerId)
  )

  // Get fields and options for selected type
  const classFields = useMemo(() => {
    return design.fields[selectedClass] || []
  }, [design.fields, selectedClass])

  const classOptions = useMemo(() => {
    return design.options[selectedClass] || {}
  }, [design.options, selectedClass])

  const missingRequired = classFields.some(
    (f) =>
      f.flags?.split(',').includes('required') && !fieldValues[f.id]?.trim()
  )

  // Get display title for any object using its class's title field
  const objectTitle = (obj: EntityTitleObject) =>
    entityObjectTitle(obj, design.classes, prefix)

  // Filter objects to only show valid parents based on hierarchy rules
  const allowedParentClasses = useMemo(() => {
    return design.hierarchy[selectedClass] || []
  }, [design.hierarchy, selectedClass])

  const canBeTopLevel = allowedParentClasses.includes('')
  const parentRequired = !canBeTopLevel && allowedParentClasses.length > 0

  // Human-readable names for required parent classes (used in "no parents" message)
  const parentClassNames = useMemo(() => {
    return formatList(
      allowedParentClasses
        .filter((t) => t !== '')
        .map((id) => design.classes.find((c) => c.id === id)?.name || id),
      'disjunction'
    )
  }, [allowedParentClasses, design.classes, formatList])

  const validParentOptions = useMemo(() => {
    if (!objectsData || !selectedClass) return []

    const parentClassIds = allowedParentClasses.filter((t) => t !== '')
    if (parentClassIds.length === 0) return []

    return objectsData
      .filter((obj) => parentClassIds.includes(obj.class))
      .sort((a, b) => naturalCompare(objectTitle(a), objectTitle(b)))
  }, [objectsData, selectedClass, allowedParentClasses])

  // Get current parent object info
  const currentParent = useMemo(() => {
    if (!parent || !objectsData) return null
    return objectsData.find((obj) => obj.id === parent)
  }, [parent, objectsData])

  const createMutation = useMutation({
    mutationFn: async () => {
      sendingRef.current = 0
      // Find the title field from the class
      const selectedCls = design.classes.find((c) => c.id === selectedClass)
      const titleFieldId = selectedCls?.title
      const validFields = new Set(
        (design.fields[selectedClass] || []).map((f) => f.id)
      )
      const values = Object.entries(fieldValues).filter(([fieldId]) =>
        validFields.has(fieldId)
      )

      let created = createdRef.current
      if (!created) {
        const title = titleFieldId ? fieldValues[titleFieldId] : undefined
        // The title has its own place in the request.
        const otherValues = values.filter(
          ([fieldId, value]) => fieldId !== titleFieldId && value
        )
        const { data } = await createObject(recordId, {
          class: selectedClass,
          title: title || undefined,
          parent: parent || undefined,
          // With the object, in one change: a request for each left a
          // half-filled item when one failed, and had every open board
          // reload once per field.
          values: otherValues.length
            ? Object.fromEntries(otherValues)
            : undefined,
        })
        // Older owners saved the title but did not echo the values.
        const savedValues = new Map(Object.entries(data.values ?? {}))
        if (titleFieldId && title && !savedValues.has(titleFieldId)) {
          savedValues.set(titleFieldId, title)
        }
        created = { ...data, savedValues }
        createdRef.current = created
      }

      // Write what the object does not hold: everything, where the container's
      // owner runs a server that takes no values in a create, and what was
      // changed in the form since, where this is a retry. Keep each successful
      // write so another retry compares against what the server now holds.
      const objectId = created.id
      for (const [fieldId, value] of values) {
        if ((created.savedValues.get(fieldId) ?? '') !== value) {
          await setValue(recordId, objectId, fieldId, value)
          created.savedValues.set(fieldId, value)
        }
      }

      // Copy the attachments the form kept from the object it copies
      if (copies.length > 0 && copyAttachments && !copiedRef.current) {
        await copyAttachments(
          recordId,
          objectId,
          copies.map((attachment) => attachment.id)
        )
        copiedRef.current = true
      }

      // Upload any attached files
      if (pendingFiles.length > 0) {
        sendingRef.current = pendingFiles.length
        await upload(
          (onProgress) =>
            uploadAttachments(recordId, objectId, pendingFiles, onProgress),
          { sizes: pendingFiles.map((file) => file.size) }
        )
      }

      return {
        ...created,
        fieldValues,
        parent,
      }
    },
    onSuccess: (data) => {
      createdRef.current = null
      copiedRef.current = false
      // What the next new item of the class starts with. A copy repeats
      // another item, so it is no choice for the next one and leaves none.
      const keep = rememberedFields(selectedClass)
      if (keep.length > 0 && !defaultClass) {
        const values = Object.fromEntries(
          keep.map((f) => [f.id, data.fieldValues[f.id] ?? ''])
        )
        setRemembered((previous) => ({
          ...previous,
          [recordId]: {
            ...previous[recordId],
            [selectedClass]: {
              ...previous[recordId]?.[selectedClass],
              ...values,
            },
          },
        }))
      }
      // Add new object to cache immediately for instant UI update
      queryClient.setQueryData(
        ['objects', containerId],
        (old: { objects: TObject[]; watched?: string[] } | undefined) => {
          // A reload while the fields were being written, such as the one the
          // server's object/create message starts, may already hold it.
          if (old?.objects.some((o) => o.id === data.id)) return old
          const maxRank =
            old?.objects.reduce(
              (max, o) =>
                max === null || rankCompare(o.rank, max) > 0 ? o.rank : max,
              null as string | null
            ) ?? null
          const newObject = buildObject({
            id: data.id,
            class: selectedClass,
            number: data.number,
            parent: data.parent || '',
            rank: rankBetween(maxRank, null),
            created: Math.floor(Date.now() / 1000),
            updated: Math.floor(Date.now() / 1000),
            values: { ...fieldValues },
          })
          if (!old) return { objects: [newObject], watched: [] }
          return { ...old, objects: [...old.objects, newObject] }
        }
      )
      queryClient.invalidateQueries({
        queryKey: ['objects', containerId],
      })
      onCreated?.(data.id, data.number, data.readable)
      onOpenChange(false)
    },
    onError: (err: Error) => {
      // The server's own message where it sent one; an oversized attachment
      // says so; anything else our own words, not the client's English.
      setError(
        attachmentError(err, t`Failed to create item`, sendingRef.current)
      )
    },
  })

  // Claims the drop for the whole dialog. Without this the browser takes it,
  // navigates to the dropped file, and the half-filled form goes with it.
  const { isDragActive, dropzoneProps } = useComposerDrop({
    onFiles: addFiles,
    disabled: createMutation.isPending,
  })

  // Shared by the Create button and the composer's retry, so a second attempt
  // clears the banner the same way the first one does.
  const submit = () => {
    setError(null)
    createMutation.mutate()
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    submit()
  }

  const handleFieldChange = (fieldId: string, value: string) => {
    setFieldValues((prev) => ({ ...prev, [fieldId]: value }))
  }

  // Auto-select first parent when parent is required, preferring one in the same column
  useEffect(() => {
    if (open && parentRequired && !parent && validParentOptions.length > 0) {
      if (defaultFields && defaultFields.length > 0) {
        const columnParent = validParentOptions.find((obj) =>
          defaultFields.every((df) => obj.values[df.field] === df.value)
        )
        if (columnParent) {
          setParent(columnParent.id)
          return
        }
      }
      setParent(validParentOptions[0].id)
    }
  }, [open, parentRequired, parent, validParentOptions, defaultFields])

  const handleTypeChange = (newType: string) => {
    setSelectedType(newType)
    setParent('')
    setFieldValues(startValues(newType))
  }

  const handleClose = () => {
    onOpenChange(false)
  }

  return (
    <SidePanel
      open={open}
      onOpenChange={handleClose}
      modal={false}
      size='lg'
      label={srTitle}
      description={srDescription}
      onOpenAutoFocus={(event) => event.preventDefault()}
    >
      <SidePanelHeader>
        {creatableClasses.length > 0 ? (
          <>
            <Label className='text-lg font-semibold'>
              <Trans>New</Trans>
            </Label>
            <Select value={selectedClass} onValueChange={handleTypeChange}>
              <SelectTrigger className='h-auto w-auto px-2 py-1 text-lg font-semibold'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {creatableClasses.map((type) => (
                  <SelectItem key={type.id} value={type.id}>
                    {type.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        ) : (
          <Label className='text-lg font-semibold'>
            <Trans>Create</Trans>
          </Label>
        )}
      </SidePanelHeader>

      {/* Content */}
      <form
        onSubmit={handleSubmit}
        className='flex min-h-0 flex-1 flex-col overflow-hidden'
        {...dropzoneProps}
      >
        <SidePanelBody>
          {/* The outline sits on the field stack rather than the form: the
                form is the scroll clip, and an outline on it would be cut off. */}
          <div
            className={cn(
              'max-w-2xl space-y-6',
              isDragActive && dropActiveClass
            )}
          >
            {creatableClasses.length === 0 && (
              <p className='text-sm text-muted-foreground'>
                <Trans>
                  No item types can be created yet. Create the required parent
                  items first.
                </Trans>
              </p>
            )}

            {/* Parent picker */}
            {(validParentOptions.length > 0 || parentRequired) && (
              <div className='grid grid-cols-[120px_1fr] gap-4 items-start'>
                <label className='text-sm font-medium text-muted-foreground pt-2'>
                  <Trans>Parent</Trans>
                </label>
                {validParentOptions.length > 0 ? (
                  <Select
                    value={parent || '_none_'}
                    onValueChange={(v) => setParent(v === '_none_' ? '' : v)}
                  >
                    <SelectTrigger className='w-full'>
                      <SelectValue placeholder={t`None`}>
                        {currentParent ? objectTitle(currentParent) : t`None`}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {!parentRequired && (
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
                ) : (
                  <p className='text-sm text-muted-foreground pt-2'>
                    {t`No ${parentClassNames} to add to`}
                  </p>
                )}
              </div>
            )}

            {/* Dynamic fields based on selected type */}
            {classFields.map((field, index) => {
              const isFirstTextField =
                field.fieldtype === 'text' &&
                classFields.findIndex((f) => f.fieldtype === 'text') === index
              return (
                <EntityFieldEditor
                  key={field.id}
                  field={field}
                  value={fieldValues[field.id] || ''}
                  options={classOptions[field.id] || []}
                  onChange={(value) => handleFieldChange(field.id, value)}
                  disabled={createMutation.isPending}
                  autoFocus={isFirstTextField}
                  immediate
                  layout='row'
                  localPeople={peopleData}
                  searchUsers={async (q) => (await searchUsers(q)).data.results}
                />
              )
            })}

            {/* File attachments */}
            <div className='grid grid-cols-[120px_1fr] gap-4 items-start'>
              <label className='text-sm font-medium text-muted-foreground pt-2 flex items-center gap-1.5'>
                <Paperclip className='size-3.5' />
                <Trans>Files</Trans>
              </label>
              <div className='space-y-2 pt-1'>
                {copies.length > 0 && (
                  <ul className='space-y-1'>
                    {copies.map((attachment) => {
                      const name = attachment.name
                      return (
                        <li
                          key={attachment.id}
                          className='flex items-center gap-2 text-sm'
                        >
                          <Paperclip className='text-muted-foreground size-3.5 shrink-0' />
                          <span className='min-w-0 flex-1 truncate'>
                            {name}
                          </span>
                          <Button
                            type='button'
                            variant='ghost'
                            size='icon'
                            className='size-6'
                            aria-label={t`Remove ${name}`}
                            disabled={createMutation.isPending}
                            onClick={() =>
                              setCopies((prev) =>
                                prev.filter((kept) => kept.id !== attachment.id)
                              )
                            }
                          >
                            <X className='size-3.5' />
                          </Button>
                        </li>
                      )
                    })}
                  </ul>
                )}
                <ComposerAttachments
                  files={pendingFiles}
                  previewUrls={pendingFilePreviewUrls}
                  // The object is created before the files upload, so the
                  // tiles sit inert for a moment - that gap is the write, not
                  // a stall.
                  state={
                    createMutation.isPending
                      ? 'uploading'
                      : error
                        ? 'error'
                        : 'idle'
                  }
                  onRetry={submit}
                  progress={uploadProgress?.slices}
                  onRemove={(file) =>
                    setPendingFiles((prev) => removePendingFile(prev, file))
                  }
                  onReorder={(from, to) =>
                    setPendingFiles((prev) => moveItem(prev, from, to))
                  }
                  groupMedia
                />
                <input
                  ref={fileInputRef}
                  type='file'
                  multiple
                  className='hidden'
                  onChange={(e) => {
                    // Copy the FileList before clearing the input: it is
                    // live, so resetting the value empties it and a deferred
                    // state updater would then read no files and drop the
                    // pick.
                    const picked = Array.from(e.target.files ?? [])
                    e.target.value = ''
                    addFiles(picked)
                  }}
                />
                <Button
                  type='button'
                  variant='outline'
                  size='sm'
                  className='h-7 text-xs'
                  onClick={() => fileInputRef.current?.click()}
                  disabled={createMutation.isPending}
                >
                  <Upload className='size-3 me-1.5' />
                  <Trans>Upload</Trans>
                </Button>
              </div>
            </div>

            {error && (
              <div className='text-sm text-destructive bg-destructive/10 p-3 rounded-md'>
                {error}
              </div>
            )}
          </div>
        </SidePanelBody>

        <UploadProgress progress={uploadProgress} className='px-6 pb-2' />
        <SidePanelFooter>
          <Button
            type='submit'
            disabled={
              (parentRequired && !parent) ||
              missingRequired ||
              creatableClasses.length === 0
            }
            loading={createMutation.isPending}
            icon={<Plus className='size-4' />}
          >
            {t`Create`}
          </Button>
        </SidePanelFooter>
      </form>
    </SidePanel>
  )
}
