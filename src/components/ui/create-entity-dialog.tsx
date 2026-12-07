// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { t } from '@lingui/core/macro'
import { useEffect, useMemo, useState } from 'react'
import { Trans } from '@lingui/react/macro'
import type { FieldPath } from 'react-hook-form'
import type * as Zod from 'zod'
import type * as FormModule from './create-entity-dialog-form'
import { Loader2, Plus, type LucideIcon } from 'lucide-react'
import { Button } from './button'
import { prefetchAllowed } from '../../lib/route-prefetch'
import { connectionErrorMessage } from '../../lib/error-normalizer'
import { toast } from '../../lib/toast-utils'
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

// Every text that names the kind of thing created comes whole from the app's
// own catalogue: a sentence built here around the app's noun cannot inflect it
// ("Create {noun}" wants the accusative in Russian, "{noun} name" a genitive
// or a compound elsewhere).
export type CreateEntityDialogProps = {
  // Dialog control
  open?: boolean
  onOpenChange?: (open: boolean) => void
  // Trigger button
  triggerIcon?: LucideIcon
  /** The trigger's label; defaults to `submitLabel`. */
  triggerLabel?: string
  hideTrigger?: boolean
  // Dialog content
  icon?: LucideIcon
  title: string
  /** The name field's label; defaults to "Name". */
  nameLabel?: string
  /** The longest name, in characters, the app accepts, where it is below core's 1000. */
  maximum?: number
  // Optional fields
  showDescription?: boolean
  descriptionLabel?: string
  /** Offers a colour, as a calendar needs one at creation. */
  showColour?: boolean
  /** The colour the picker opens on; defaults to one of the presets. */
  defaultColour?: string
  extraToggles?: CreateEntityToggle[]
  // Submission
  onSubmit: (values: CreateEntityValues) => void | Promise<void>
  isPending?: boolean
  /** The create button's label, whole: "Create wiki". */
  submitLabel: string
} & (
  | { showPrivacyToggle?: false; privacyLabel?: never }
  | {
      showPrivacyToggle: true
      /** The switch's label, whole: "Allow anyone to search for wiki". */
      privacyLabel: string
    }
)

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

// A failed load is forgotten, here and by the app's module loader, so the next
// press asks again.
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

function preloadFormPackages() {
  void loadFormPackages().catch(() => {})
}

// Pointing at or focusing the dialog's own button fetches ahead where
// route-prefetch would fetch a page's code ahead, and nowhere else.
function preloadOnIntent() {
  if (prefetchAllowed()) preloadFormPackages()
}

// Every app mounts this dialog with its own button hidden and opens it from a
// menu, so nothing here is pointed at before the first open. The packages are
// asked for once the page has settled instead, off the first load, unless
// fetching ahead would cost the user (data saver, a slow link, offline). A page
// opened in a background tab waits until it is first shown: deciding once, at
// mount, left such a page without the form until its first press.
function preloadWhenIdle(): () => void {
  if (formPackages) return () => {}
  let cancel = () => {}
  const schedule = () => {
    if (formPackages || !prefetchAllowed()) return
    if (typeof window.requestIdleCallback === 'function') {
      const handle = window.requestIdleCallback(preloadFormPackages, {
        timeout: 5000,
      })
      cancel = () => window.cancelIdleCallback(handle)
    } else {
      const timer = window.setTimeout(preloadFormPackages, 2000)
      cancel = () => window.clearTimeout(timer)
    }
  }
  if (document.visibilityState !== 'hidden') {
    schedule()
    return () => cancel()
  }
  const shown = () => {
    if (document.visibilityState === 'hidden') return
    document.removeEventListener('visibilitychange', shown)
    schedule()
  }
  document.addEventListener('visibilitychange', shown)
  return () => {
    document.removeEventListener('visibilitychange', shown)
    cancel()
  }
}

export function CreateEntityDialog(props: CreateEntityDialogProps) {
  const {
    open,
    onOpenChange,
    triggerIcon: TriggerIcon,
    triggerLabel,
    hideTrigger,
    icon: Icon,
    title,
    submitLabel,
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
        // The dialog cannot work without its form. It closes and says why,
        // and the next press asks for the packages again.
        if (!current) return
        setIsOpen(false)
        toast.error(connectionErrorMessage())
      }
    )
    return () => {
      current = false
    }
  }, [isOpen, packages, setIsOpen])

  // One dialog from the first press: its title shows at once, and the form
  // takes the spinner's place when its packages arrive. The form lives inside
  // the content, which closing unmounts, so each open starts empty.
  return (
    <ResponsiveDialog
      open={isOpen}
      onOpenChange={setIsOpen}
      shouldCloseOnInteractOutside={false}
    >
      {!hideTrigger && (
        <ResponsiveDialogTrigger asChild>
          <Button
            size='sm'
            className='text-sm'
            onPointerEnter={preloadOnIntent}
            onFocus={preloadOnIntent}
          >
            {TriggerIcon ? (
              <TriggerIcon className='size-4' />
            ) : (
              <Plus className='size-4' />
            )}
            {triggerLabel ?? submitLabel}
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
        {packages ? (
          <CreateEntityForm
            {...props}
            open={isOpen}
            packages={packages}
            close={() => setIsOpen(false)}
          />
        ) : (
          <div className='flex justify-center py-8' aria-busy>
            <Loader2 className='size-6 animate-spin text-muted-foreground' />
          </div>
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

// The form inside the dialog, once its packages are here
function CreateEntityForm({
  open,
  packages,
  close,
  nameLabel = t`Name`,
  maximum,
  showDescription,
  descriptionLabel = t`Description`,
  showPrivacyToggle,
  privacyLabel,
  showColour,
  defaultColour = PRESET_COLOURS[8],
  extraToggles = [],
  onSubmit,
  isPending = false,
  submitLabel,
}: CreateEntityDialogProps & {
  packages: FormPackages
  close: () => void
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

  // The form stays on screen while the dialog or drawer animates closed, and
  // one reopened in that time keeps it, with whatever was typed. It is
  // cleared as the dialog closes, however it closes.
  useEffect(() => {
    if (open) return
    form.reset()
    setColour(defaultColour)
  }, [open, form, defaultColour])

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
    close()
  }

  return (
    <Form {...form}>
      <form className='space-y-4' onSubmit={form.handleSubmit(handleSubmit)}>
        <FormField
          control={form.control}
          name='name'
          render={({ field }) => (
            <FormItem>
              <FormLabel>{nameLabel}</FormLabel>
              <FormControl>
                <Input disabled={isPending} maxLength={maximum} {...field} />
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
            {submitLabel}
          </Button>
        </ResponsiveDialogFooter>
      </form>
    </Form>
  )
}
