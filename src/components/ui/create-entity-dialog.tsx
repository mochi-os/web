// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { t } from '@lingui/core/macro'
import { useEffect, useMemo, useState } from 'react'
import { Trans } from '@lingui/react/macro'
import type { FieldPath } from 'react-hook-form'
import type * as Zod from 'zod'
import type * as FormModule from './create-entity-dialog-form'
import { Plus, type LucideIcon } from 'lucide-react'
import { Button } from './button'
import { prefetchAllowed } from '../../lib/route-prefetch'
import {
  ResponsiveDialog,
  ResponsiveDialogClose,
  ResponsiveDialogContent,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger,
} from './responsive-dialog'
import { Input } from './input'
import { Label } from './label'
import { ColourPicker, PRESET_COLOURS } from '../colour-picker'
import { Textarea } from './textarea'
import { Switch } from './switch'

// Characters the server refuses in an entity name (`^[^<>\r\n]{1,1000}$`).
// Every app's settings page checks the same set.
export const DISALLOWED_NAME_CHARS = /[<>\r\n]/

export interface CreateEntityToggle {
  name: string
  label: string
  defaultValue?: boolean
}

export interface CreateEntityDialogProps {
  // Dialog control
  open?: boolean
  onOpenChange?: (open: boolean) => void
  // Trigger button
  triggerIcon?: LucideIcon
  triggerLabel?: string
  hideTrigger?: boolean
  // Dialog content
  icon?: LucideIcon
  title: string
  /** The noun as it reads mid-sentence ("wiki"); it is never re-cased here. */
  entityLabel: string
  /** The longest name, in characters, the app accepts, where it is below core's 1000. */
  maximum?: number
  // Optional fields
  showDescription?: boolean
  descriptionLabel?: string
  showPrivacyToggle?: boolean
  privacyLabel?: string
  /** Offers a colour, as a calendar needs one at creation. */
  showColour?: boolean
  /** The colour the picker opens on; defaults to one of the presets. */
  defaultColour?: string
  extraToggles?: CreateEntityToggle[]
  // Submission
  onSubmit: (values: CreateEntityValues) => void | Promise<void>
  isPending?: boolean
  submitLabel?: string
}

export interface CreateEntityValues {
  name: string
  description?: string
  privacy?: 'public' | 'private'
  colour?: string
  toggles?: Record<string, boolean>
}

// The form packages load when a create dialog first opens, or when its button
// is pointed at or focused, not with every page whose layout mounts the dialog
// closed: zod, react-hook-form and its resolver came to about 95 KB on each of
// those pages. They come through create-entity-dialog-form.ts and are handed
// to the form, so its wording stays in this file, where every app's catalog
// already finds it.
type FormPackages = typeof FormModule

let formPackages: FormPackages | null = null
let formPackagesLoading: Promise<FormPackages> | null = null

// A failed load is forgotten so the next press asks again.
function loadFormPackages(): Promise<FormPackages> {
  formPackagesLoading ??= import('./create-entity-dialog-form').then(
    (module) => (formPackages = module),
    (error: unknown) => {
      formPackagesLoading = null
      throw error
    }
  )
  return formPackagesLoading
}

// The button's label, written once so every app's catalog finds it once
function createLabel(entityLabel: string): string {
  return t`Create ${entityLabel}`
}

function preloadFormPackages() {
  void loadFormPackages().catch(() => {})
}

// Every app mounts this dialog with its own button hidden and opens it from a
// menu, so nothing here is pointed at before the first open. The packages are
// asked for once the page has settled instead, off the first load, unless
// fetching ahead would cost the user (data saver, a slow link, offline).
function preloadWhenIdle(): () => void {
  if (formPackages || !prefetchAllowed()) return () => {}
  if (typeof window.requestIdleCallback === 'function') {
    const handle = window.requestIdleCallback(preloadFormPackages, {
      timeout: 5000,
    })
    return () => window.cancelIdleCallback(handle)
  }
  const timer = window.setTimeout(preloadFormPackages, 2000)
  return () => window.clearTimeout(timer)
}

export function CreateEntityDialog(props: CreateEntityDialogProps) {
  const {
    open,
    onOpenChange,
    triggerIcon: TriggerIcon,
    triggerLabel,
    hideTrigger,
    entityLabel,
  } = props
  const [internalOpen, setInternalOpen] = useState(false)
  const isOpen = open ?? internalOpen
  const setIsOpen = onOpenChange ?? setInternalOpen
  const [loaded, setPackages] = useState(formPackages)
  // Loaded since this dialog mounted, by its idle preload or another dialog
  const packages = loaded ?? formPackages

  useEffect(preloadWhenIdle, [])

  useEffect(() => {
    if (!isOpen || packages) return
    let current = true
    loadFormPackages().then(
      (ready) => {
        if (current) setPackages(ready)
      },
      () => {
        // Closed again, so the next press asks for the packages again
        if (current) setIsOpen(false)
      }
    )
    return () => {
      current = false
    }
  }, [isOpen, packages, setIsOpen])

  if (!packages) {
    // The same button the dialog renders as its trigger once loaded
    if (hideTrigger) return null
    return (
      <Button
        size='sm'
        className='text-sm'
        type='button'
        aria-haspopup='dialog'
        aria-expanded={isOpen}
        onClick={() => setIsOpen(true)}
        onPointerEnter={preloadFormPackages}
        onFocus={preloadFormPackages}
      >
        {TriggerIcon ? (
          <TriggerIcon className='size-4' />
        ) : (
          <Plus className='size-4' />
        )}
        {triggerLabel ?? createLabel(entityLabel)}
      </Button>
    )
  }

  return (
    <CreateEntityForm
      {...props}
      packages={packages}
      isOpen={isOpen}
      setIsOpen={setIsOpen}
    />
  )
}

function CreateEntityForm({
  packages,
  isOpen,
  setIsOpen,
  triggerIcon: TriggerIcon,
  triggerLabel,
  hideTrigger,
  icon: Icon,
  title,
  entityLabel,
  maximum,
  showDescription,
  descriptionLabel = t`Description`,
  showPrivacyToggle,
  privacyLabel = t`Allow anyone to search for ${entityLabel}`,
  showColour,
  defaultColour = PRESET_COLOURS[8],
  extraToggles = [],
  onSubmit,
  isPending = false,
  submitLabel,
}: CreateEntityDialogProps & {
  packages: FormPackages
  isOpen: boolean
  setIsOpen: (open: boolean) => void
}) {
  const {
    useForm,
    Form,
    FormControl,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
  } = packages
  // The picker is its own control rather than a form field: it has no text
  // input to validate and nothing about it can fail.
  const [colour, setColour] = useState(defaultColour)

  // Build schema dynamically (memoized to prevent re-validation on every render)
  const schema = useMemo(
    () =>
      packages.createEntitySchema(
        extraToggles.map((toggle) => toggle.name),
        DISALLOWED_NAME_CHARS,
        {
          required: t`Name is required`,
          tooLong: t`Name must be 1000 characters or less`,
          disallowed: t`Name cannot contain < or > characters`,
        }
      ),
    [packages, extraToggles]
  )

  type FormValues = Zod.infer<typeof schema>

  const form = useForm<FormValues>({
    resolver: packages.createEntityResolver(schema),
    defaultValues: {
      name: '',
      description: '',
      allowSearch: true,
      ...Object.fromEntries(
        extraToggles.map((toggle) => [toggle.name, toggle.defaultValue ?? true])
      ),
    },
  })

  const handleSubmit = async (values: FormValues) => {
    const { name, description, allowSearch, ...rest } = values
    try {
      await onSubmit({
        name: name.trim(),
        description: showDescription ? description?.trim() : undefined,
        privacy: showPrivacyToggle
          ? allowSearch
            ? 'public'
            : 'private'
          : undefined,
        colour: showColour ? colour : undefined,
        toggles:
          extraToggles.length > 0
            ? (rest as Record<string, boolean>)
            : undefined,
      })
    } catch {
      // The caller has said what failed; the dialog stays open with what was
      // typed, so it can be tried again.
      return
    }
    form.reset()
    setColour(defaultColour)
    setIsOpen(false)
  }

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open)
    if (!open) {
      form.reset()
      setColour(defaultColour)
    }
  }

  const defaultSubmitLabel = createLabel(entityLabel)

  return (
    <ResponsiveDialog
      open={isOpen}
      onOpenChange={handleOpenChange}
      shouldCloseOnInteractOutside={false}
    >
      {!hideTrigger && (
        <ResponsiveDialogTrigger asChild>
          <Button size='sm' className='text-sm'>
            {TriggerIcon ? (
              <TriggerIcon className='size-4' />
            ) : (
              <Plus className='size-4' />
            )}
            {triggerLabel ?? defaultSubmitLabel}
          </Button>
        </ResponsiveDialogTrigger>
      )}
      <ResponsiveDialogContent className='sm:max-w-[520px]'>
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle className='flex items-center gap-2'>
            {Icon && <Icon className='size-5' />}
            {title}
          </ResponsiveDialogTitle>
        </ResponsiveDialogHeader>
        <Form {...form}>
          <form
            className='space-y-4'
            onSubmit={form.handleSubmit(handleSubmit)}
          >
            <FormField
              control={form.control}
              name='name'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    <Trans>{entityLabel} name</Trans>
                  </FormLabel>
                  <FormControl>
                    <Input
                      disabled={isPending}
                      maxLength={maximum}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {showDescription && (
              <FormField
                control={form.control}
                name='description'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{descriptionLabel}</FormLabel>
                    <FormControl>
                      <Textarea disabled={isPending} rows={3} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

            {showColour && (
              <div className='space-y-2'>
                <Label>
                  <Trans>Colour</Trans>
                </Label>
                <ColourPicker value={colour} onChange={setColour} />
              </div>
            )}

            {(showPrivacyToggle || extraToggles.length > 0) && (
              <div className='space-y-3'>
                {showPrivacyToggle && (
                  <FormField
                    control={form.control}
                    name='allowSearch'
                    render={({ field }) => (
                      <FormItem className='flex items-center justify-between rounded-lg border px-4 py-3'>
                        <FormLabel className='text-sm font-medium'>
                          {privacyLabel}
                        </FormLabel>
                        <FormControl>
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                            disabled={isPending}
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                )}

                {extraToggles.map((toggle) => (
                  <FormField
                    key={toggle.name}
                    control={form.control}
                    name={toggle.name as FieldPath<FormValues>}
                    render={({ field }) => (
                      <FormItem className='flex items-center justify-between rounded-lg border px-4 py-3'>
                        <FormLabel className='text-sm font-medium'>
                          {toggle.label}
                        </FormLabel>
                        <FormControl>
                          <Switch
                            checked={field.value === true}
                            onCheckedChange={field.onChange}
                            disabled={isPending}
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                ))}
              </div>
            )}

            <ResponsiveDialogFooter className='gap-2'>
              <ResponsiveDialogClose asChild>
                <Button type='button' variant='outline' disabled={isPending}>
                  <Trans>Cancel</Trans>
                </Button>
              </ResponsiveDialogClose>
              <Button
                type='submit'
                disabled={!form.formState.isValid}
                loading={isPending}
                icon={<Plus className='size-4' />}
              >
                {submitLabel ?? defaultSubmitLabel}
              </Button>
            </ResponsiveDialogFooter>
          </form>
        </Form>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
