// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// The field edit dialog from the design editor, shared by crm and projects.
// Their copies were identical apart from the object type.

import { useState, useEffect, type ReactNode } from 'react'
import { Trans } from '@lingui/react/macro'
import { t } from '@lingui/core/macro'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogFooter,
} from '../ui/responsive-dialog'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { useFieldTypeLabels } from '../../hooks/use-field-type-labels'
import { ENTITY_LIMIT, isStructuralId } from '../../lib/entity-api'
import { Label } from '../ui/label'
import { Switch, SwitchLabel } from '../ui/switch'
import { Tooltip, TooltipTrigger, TooltipContent } from '../ui/tooltip'
import { Check, Minus, Pencil, Plus, Trash2 } from 'lucide-react'
import { EntityDeleteConfirm } from './entity-object-detail-panel'
import { OptionDeleteLabel } from './entity-option-dialog'
import type { EntityField, EntityFieldOption } from '../../types/entity-object'

interface EditFieldDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  field: EntityField | null
  isSystemField?: boolean
  options: EntityFieldOption[]
  onUpdate: (updates: Partial<EntityField>) => void | Promise<void>
  onDelete: () => void
  onAddOption: () => void
  onEditOption: (option: EntityFieldOption) => void
  onDeleteOption: (optionId: string) => void
  /**
   * The words of the switch that has a select keep, for the next new item,
   * the value the last one was created with, from the app's own catalogue.
   * Offered on selects, and only where passed.
   */
  remember?: ReactNode
}

export function EditFieldDialog({
  open,
  onOpenChange,
  field,
  isSystemField: isSystemFieldProp,
  options,
  onUpdate,
  onDelete,
  onAddOption,
  onEditOption,
  onDeleteOption,
  remember,
}: EditFieldDialogProps) {
  const fieldTypeLabels = useFieldTypeLabels()
  const [name, setName] = useState('')
  const [fieldId, setFieldId] = useState('')
  const [rows, setRows] = useState(1)
  const [pattern, setPattern] = useState('')
  const [minLength, setMinLength] = useState('')
  const [maxLength, setMaxLength] = useState('')
  // Deleting the field takes every value it holds with it, and an option
  // leaves the objects that chose it with none, so both ask first.
  const [confirmField, setConfirmField] = useState(false)
  const [confirmOption, setConfirmOption] = useState<EntityFieldOption | null>(
    null
  )

  useEffect(() => {
    if (field) {
      setName(field.name)
      setFieldId(field.id)
      setRows(field.rows || 1)
      setPattern(field.pattern || '')
      setMinLength(field.minlength ? String(field.minlength) : '')
      setMaxLength(field.maxlength ? String(field.maxlength) : '')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [field?.id])

  if (!field) return null

  const isSystemField = isSystemFieldProp ?? false
  // The button's label is the question's title.
  const deleteLabel = t`Delete field`

  const handleNameBlur = () => {
    if (name.trim() && name.trim() !== field.name) {
      onUpdate({ name: name.trim() })
    }
  }

  // Judged, never rewritten: the box used to strip every character outside
  // a-z, 0-9 and _ as it was typed, so touching an id holding "-" or written
  // in another script renamed the field on leaving.
  const idTyped = fieldId.trim().toLowerCase()
  const idInvalid = idTyped !== '' && !isStructuralId(idTyped)

  const handleIdBlur = async () => {
    const trimmed = idTyped
    if (trimmed && !idInvalid && trimmed !== field.id) {
      try {
        await onUpdate({ id: trimmed } as Partial<EntityField>)
      } catch {
        setFieldId(field.id)
      }
    }
  }

  const handleRowsBlur = () => {
    if (field.fieldtype === 'text' && rows !== (field.rows || 1)) {
      onUpdate({ rows })
    }
  }

  const handlePatternBlur = () => {
    const trimmed = pattern.trim()
    if (trimmed !== (field.pattern || '')) {
      onUpdate({ pattern: trimmed } as Partial<EntityField>)
    }
  }

  const handleMinLengthBlur = () => {
    const value = parseInt(minLength, 10) || 0
    if (value !== (field.minlength || 0)) {
      onUpdate({ minlength: value } as Partial<EntityField>)
    }
  }

  const handleMaxLengthBlur = () => {
    const value = parseInt(maxLength, 10) || 0
    if (value !== (field.maxlength || 0)) {
      onUpdate({ maxlength: value } as Partial<EntityField>)
    }
  }

  const hasFlag = (flag: string) => {
    return (field.flags || '').split(',').filter(Boolean).includes(flag)
  }

  const toggleFlag = (flag: string, checked: boolean) => {
    const current = (field.flags || '').split(',').filter(Boolean)
    const updated = checked
      ? [...current, flag]
      : current.filter((f) => f !== flag)
    onUpdate({ flags: updated.join(',') } as Partial<typeof field>)
  }

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent
        className='max-w-md flex flex-col max-h-[85vh]'
        showCloseButton={false}
      >
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>
            <Trans>Edit field</Trans>
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription className='sr-only'>
            <Trans>Edit field settings</Trans>
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <div className='flex-1 overflow-y-auto p-6 space-y-4'>
          <div className='space-y-2'>
            <Label htmlFor='field-name'>
              <Trans>Name</Trans>
            </Label>
            <Input
              id='field-name'
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={handleNameBlur}
              maxLength={ENTITY_LIMIT.name}
            />
          </div>

          <div className='space-y-2'>
            <Label htmlFor='field-id'>
              <Trans>ID</Trans>
            </Label>
            <Input
              id='field-id'
              value={fieldId}
              onChange={(e) => setFieldId(e.target.value)}
              onBlur={handleIdBlur}
              aria-invalid={idInvalid || undefined}
              aria-describedby={idInvalid ? 'field-id-error' : undefined}
            />
            {idInvalid && (
              <p id='field-id-error' className='text-xs text-destructive'>
                <Trans>Letters, numbers, hyphens, and underscores only</Trans>
              </p>
            )}
          </div>

          <div className='space-y-2'>
            <Label>
              <Trans>Type</Trans>
            </Label>
            <p className='text-sm text-muted-foreground'>
              {fieldTypeLabels[field.fieldtype] ?? t`Unknown`}
            </p>
          </div>

          {field.fieldtype === 'text' && (
            <div className='space-y-2'>
              <Label htmlFor='field-rows'>
                <Trans>Rows</Trans>
              </Label>
              <Input
                id='field-rows'
                type='number'
                min={1}
                max={20}
                value={rows}
                onChange={(e) => setRows(parseInt(e.target.value) || 1)}
                onBlur={handleRowsBlur}
              />
              <p
                className={`text-xs text-muted-foreground ${rows === 1 ? '' : 'invisible'}`}
              >
                <Trans>Single line of text only</Trans>
              </p>
            </div>
          )}

          {field.fieldtype === 'text' && (
            <>
              <div className='space-y-2'>
                <Label htmlFor='field-minlength'>
                  <Trans>Minimum length</Trans>
                </Label>
                <Input
                  id='field-minlength'
                  type='number'
                  min={0}
                  value={minLength}
                  onChange={(e) => setMinLength(e.target.value)}
                  onBlur={handleMinLengthBlur}
                />
              </div>
              <div className='space-y-2'>
                <Label htmlFor='field-maxlength'>
                  <Trans>Maximum length</Trans>
                </Label>
                <Input
                  id='field-maxlength'
                  type='number'
                  min={0}
                  value={maxLength}
                  onChange={(e) => setMaxLength(e.target.value)}
                  onBlur={handleMaxLengthBlur}
                />
              </div>
              <div className='space-y-2'>
                <Label htmlFor='field-pattern'>
                  <Trans>Pattern (regex)</Trans>
                </Label>
                <Input
                  id='field-pattern'
                  value={pattern}
                  onChange={(e) => setPattern(e.target.value)}
                  onBlur={handlePatternBlur}
                />
              </div>
            </>
          )}

          <div className='space-y-2'>
            <Label>
              <Trans>Flags</Trans>
            </Label>
            <div className='ps-4 space-y-2'>
              {[
                { id: 'required', label: <Trans>Required</Trans> },
                { id: 'sort', label: <Trans>Allow sort by</Trans> },
                ...(remember && field.fieldtype === 'enumerated'
                  ? [{ id: 'remember', label: remember }]
                  : []),
              ].map((flag) => (
                <SwitchLabel key={flag.id} label={flag.label}>
                  <Switch
                    checked={hasFlag(flag.id)}
                    onCheckedChange={(checked) => toggleFlag(flag.id, checked)}
                  />
                </SwitchLabel>
              ))}
            </div>
          </div>

          {field.fieldtype === 'enumerated' && (
            <div className='space-y-2'>
              <Label>
                <Trans>Options</Trans>
              </Label>
              <div className='space-y-1'>
                {options.map((opt) => (
                  <div
                    key={opt.id}
                    className='flex items-center justify-between p-2 border rounded'
                  >
                    <div className='flex items-center gap-2'>
                      <span
                        className='size-3 rounded-full'
                        style={{ backgroundColor: opt.colour }}
                      />
                      <span className='text-sm'>{opt.name}</span>
                    </div>
                    <div className='flex gap-1'>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type='button'
                            variant='ghost'
                            size='icon'
                            className='size-7'
                            onClick={() => onEditOption(opt)}
                            aria-label={t`Edit option ${opt.name}`}
                          >
                            <Pencil className='size-3.5' />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{t`Edit option ${opt.name}`}</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type='button'
                            variant='ghost'
                            size='icon'
                            className='size-7'
                            onClick={() => setConfirmOption(opt)}
                            aria-label={t`Delete option ${opt.name}`}
                          >
                            <Trash2 className='size-3.5' />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{t`Delete option ${opt.name}`}</TooltipContent>
                      </Tooltip>
                    </div>
                  </div>
                ))}
              </div>
              <Button
                type='button'
                variant='outline'
                size='sm'
                onClick={onAddOption}
              >
                <Plus className='size-3.5' />
                <Trans>Add option</Trans>
              </Button>
            </div>
          )}
        </div>
        <ResponsiveDialogFooter className='justify-between'>
          {!isSystemField ? (
            <Button
              type='button'
              variant='outline'
              onClick={() => setConfirmField(true)}
            >
              <Minus className='size-4' />
              {deleteLabel}
            </Button>
          ) : (
            <div />
          )}
          <Button type='button' onClick={() => onOpenChange(false)}>
            <Check className='size-4' />
            <Trans>Done</Trans>
          </Button>
        </ResponsiveDialogFooter>
        <EntityDeleteConfirm
          open={confirmField}
          onOpenChange={setConfirmField}
          title={deleteLabel}
          name={field.name}
          onConfirm={() => {
            setConfirmField(false)
            onDelete()
          }}
        />
        <EntityDeleteConfirm
          open={confirmOption !== null}
          onOpenChange={(open) => {
            if (!open) setConfirmOption(null)
          }}
          title={<OptionDeleteLabel />}
          name={confirmOption?.name ?? ''}
          onConfirm={() => {
            setConfirmOption(null)
            if (confirmOption) onDeleteOption(confirmOption.id)
          }}
        />
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
