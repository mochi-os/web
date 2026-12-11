// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

import { useState, useEffect, useId, useRef, type ReactNode } from 'react'
import { Trans } from '@lingui/react/macro'
import { t } from '@lingui/core/macro'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '../ui/button'
import { IconButton } from '../icon-button'
import { Switch } from '../ui/switch'
import { Input } from '../ui/input'
import { DatePicker } from '../ui/date-picker'
import { Textarea } from '../ui/textarea'
import { Progress } from '../ui/progress'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select'
import { PersonPicker, type Person } from '../person-picker'
import { useFormat } from '../../hooks/use-format'
import { decimalPlaces } from '../../lib/locale-format'
import { isComposing } from '../../lib/composing'
import { textUnchanged } from '../../lib/change-detection'
import { cn } from '../../lib/utils'
import { checklistItems } from './checklist'
import { personName } from './entity-queries'
import type {
  EntityField,
  EntityFieldOption,
  EntityChecklistItem,
} from '../../types/entity-object'

// The option select's "None": a Select item cannot hold "".
const NONE_VALUE = '_none_'

interface EntityFieldEditorProps {
  field: EntityField
  value: string
  options: EntityFieldOption[]
  onChange: (value: string) => void
  disabled?: boolean
  readOnly?: boolean
  autoFocus?: boolean
  immediate?: boolean
  localPeople?: Person[]
  onValidationError?: (hasError: boolean) => void
  /**
   * Directory lookup for `user` fields. Injected because each app queries its
   * own endpoint (crm's searchUsers, projects' searchUsers).
   */
  searchUsers: (query: string) => Promise<Person[]>
  /** A person's avatar or accent style through the app's own asset route. */
  personAsset?: (
    person: Person,
    asset: 'avatar' | 'style'
  ) => string | undefined
  /**
   * Where the field's name goes: above the control, or beside it in a
   * 120px column as the item panel and the new-item form lay fields out.
   */
  layout?: 'stack' | 'row'
  /** Names by entity id for a person field's read-only value (entityPeopleNames). */
  names?: Record<string, string>
}

export function EntityFieldEditor({
  field,
  value,
  options,
  onChange,
  disabled,
  readOnly,
  layout = 'stack',
  names,
  autoFocus,
  immediate,
  localPeople = [],
  onValidationError,
  searchUsers,
  personAsset,
}: EntityFieldEditorProps) {
  const { formatDay, formatNumber } = useFormat()
  // The name is the editor's own label, tied to whichever control it draws,
  // so no caller can leave a control unnamed.
  const controlId = useId()
  const [localValue, setLocalValue] = useState(value)
  const [patternError, setPatternError] = useState(false)
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const focusedRef = useRef(false)
  const localValueRef = useRef(value)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  // Sync local state with prop value when it changes externally,
  // but not while the user is actively editing (focused)
  useEffect(() => {
    if (!focusedRef.current) {
      setLocalValue(value)
      localValueRef.current = value
    }
  }, [value])

  const handleFocus = () => {
    focusedRef.current = true
  }

  const commitChange = (newValue: string) => {
    // The server does not check a text field's `pattern` (Starlark has no
    // regex), so this editor is where the design's promise is kept. A pattern
    // that does not compile constrains nothing.
    if (field.fieldtype === 'text' && field.pattern && newValue) {
      let matches = true
      try {
        matches = new RegExp(field.pattern).test(newValue)
      } catch {
        matches = true
      }
      setPatternError(!matches)
      onValidationError?.(!matches)
      if (!matches) return
    } else if (patternError) {
      setPatternError(false)
      onValidationError?.(false)
    }
    if (!textUnchanged(newValue, value)) {
      onChangeRef.current(newValue)
    }
  }

  const patternMessage = patternError ? (
    <p className='text-xs text-destructive mt-1'>{t`Does not match the required pattern`}</p>
  ) : null

  const handleBlur = () => {
    focusedRef.current = false
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
    }
    commitChange(localValueRef.current)
  }

  const handleTextChange = (newValue: string) => {
    setLocalValue(newValue)
    localValueRef.current = newValue

    if (immediate) {
      commitChange(newValue)
      return
    }

    // Debounce auto-save for better UX
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current)
    }

    debounceTimerRef.current = setTimeout(() => {
      commitChange(localValueRef.current)
    }, 1000) // 1 second debounce
  }

  // Read-only display: render values as plain text with normal styling
  const renderDisplay = () => {
    switch (field.fieldtype) {
      case 'enumerated': {
        const opt = options.find((o) => o.id === value)
        if (!opt)
          return <span className='text-sm text-muted-foreground'>—</span>
        return (
          <div className='flex items-center gap-2 h-9 text-sm'>
            {opt.colour && (
              <div
                className='w-3 h-3 rounded-full shrink-0'
                style={{ backgroundColor: opt.colour }}
              />
            )}
            {opt.name}
          </div>
        )
      }
      case 'text':
        if (!value)
          return (
            <span className='text-sm text-muted-foreground h-9 flex items-center'>
              —
            </span>
          )
        if (field.rows > 1)
          return <p className='text-sm whitespace-pre-wrap pt-2'>{value}</p>
        return <span className='text-sm h-9 flex items-center'>{value}</span>
      case 'number': {
        if (!value)
          return (
            <span className='text-sm text-muted-foreground h-9 flex items-center'>
              —
            </span>
          )
        const numeric = Number(value)
        return (
          <span className='text-sm h-9 flex items-center'>
            {Number.isFinite(numeric)
              ? formatNumber(numeric, decimalPlaces(value))
              : value}
          </span>
        )
      }
      case 'date':
        if (!value)
          return (
            <span className='text-sm text-muted-foreground h-9 flex items-center'>
              —
            </span>
          )
        return (
          <span className='text-sm h-9 flex items-center'>
            {formatDay(value)}
          </span>
        )
      case 'user': {
        // The page's names reach people who are not members (picked from
        // the directory, departed, on a replica); the members alone, where
        // the page passes none.
        const name = value
          ? personName(
              names ??
                Object.fromEntries(localPeople.map((p) => [p.id, p.name])),
              value
            )
          : undefined
        if (!name)
          return (
            <span className='text-sm text-muted-foreground h-9 flex items-center'>
              —
            </span>
          )
        return <span className='text-sm h-9 flex items-center'>{name}</span>
      }
      case 'checkbox':
        return (
          <div className='pt-2'>
            <Switch checked={value === '1' || value === 'true'} disabled />
          </div>
        )
      case 'checklist': {
        // Field values reach crm and projects from remote peers over
        // values/update, so the reader takes anything.
        const items = checklistItems(value)
        if (items.length === 0)
          return <span className='text-sm text-muted-foreground'>—</span>
        const doneCount = items.filter((i) => i.done).length
        return (
          <div className='space-y-2'>
            <div className='flex items-center gap-2 text-sm text-muted-foreground'>
              <Progress
                aria-label={field.name}
                className='min-w-0 flex-1'
                value={(doneCount / items.length) * 100}
              />
              <span className='tabular-nums'>
                {doneCount}/{items.length}
              </span>
            </div>
            <div className='space-y-1'>
              {items.map((item) => (
                <div key={item.id} className='flex items-center gap-2'>
                  <Switch checked={item.done} disabled />
                  <span
                    className={`text-sm ${item.done ? 'line-through text-muted-foreground' : ''}`}
                  >
                    {item.text}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )
      }
      default:
        if (!value)
          return (
            <span className='text-sm text-muted-foreground h-9 flex items-center'>
              —
            </span>
          )
        return <span className='text-sm h-9 flex items-center'>{value}</span>
    }
  }

  // The name beside or above what is drawn: a label tied to the control, or
  // plain text where there is no one control to tie it to (a read-only
  // value, a checklist).
  const frame = (body: ReactNode, tied: boolean) => {
    const labelClass = cn(
      'text-sm font-medium text-muted-foreground',
      layout === 'row' && 'pt-2'
    )
    return (
      <div
        className={
          layout === 'row'
            ? 'grid grid-cols-[120px_1fr] gap-4 items-start'
            : 'space-y-1.5'
        }
      >
        {tied ? (
          <label htmlFor={controlId} className={labelClass}>
            {field.name}
          </label>
        ) : (
          <span className={labelClass}>{field.name}</span>
        )}
        {body}
      </div>
    )
  }

  if (readOnly) {
    return frame(renderDisplay(), false)
  }

  const renderEditor = () => {
    switch (field.fieldtype) {
      case 'enumerated': {
        // A field that need not hold a value can be cleared again, as the
        // board's "[not set]" column clears it. A Select cannot hold "" as an
        // item's value, so "None" goes by a sentinel.
        const optional = !(field.flags || '').split(',').includes('required')
        return (
          <Select
            value={value || (optional ? NONE_VALUE : value)}
            onValueChange={(next) => onChange(next === NONE_VALUE ? '' : next)}
            disabled={disabled}
          >
            <SelectTrigger id={controlId} className='h-9 w-full'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {optional && (
                <SelectItem value={NONE_VALUE}>
                  <Trans>None</Trans>
                </SelectItem>
              )}
              {options.map((opt) => (
                <SelectItem key={opt.id} value={opt.id}>
                  <div className='flex items-center gap-2'>
                    {opt.colour && (
                      <div
                        className='w-3 h-3 rounded-full'
                        style={{ backgroundColor: opt.colour }}
                      />
                    )}
                    {opt.name}
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )
      }

      case 'text':
        // If rows is 1, render single-line input; otherwise render textarea
        if (field.rows === 1) {
          return (
            <>
              <Input
                id={controlId}
                value={localValue}
                onChange={(e) => handleTextChange(e.target.value)}
                onFocus={handleFocus}
                onBlur={handleBlur}
                disabled={disabled}
                autoFocus={autoFocus}
                aria-invalid={patternError || undefined}
                className='h-9'
              />
              {patternMessage}
            </>
          )
        }
        return (
          <>
            <Textarea
              id={controlId}
              value={localValue}
              onChange={(e) => handleTextChange(e.target.value)}
              onFocus={handleFocus}
              onBlur={handleBlur}
              disabled={disabled}
              autoFocus={autoFocus}
              aria-invalid={patternError || undefined}
            />
            {patternMessage}
          </>
        )

      case 'number':
        return (
          <Input
            id={controlId}
            type='number'
            value={localValue}
            onChange={(e) => {
              if (e.target.validity?.badInput) return
              handleTextChange(e.target.value)
            }}
            onFocus={handleFocus}
            onBlur={handleBlur}
            disabled={disabled}
            className='h-9'
          />
        )

      case 'date':
        return (
          <DateEditor
            id={controlId}
            value={value}
            onChange={onChange}
            disabled={disabled}
            onErrorChange={(hasError) => onValidationError?.(hasError)}
          />
        )

      case 'user':
        return (
          <PersonPicker
            mode='single'
            value={value}
            onChange={(v) => onChange(v as string)}
            local={localPeople}
            localLabel={t`Members`}
            directoryFn={searchUsers}
            assetUrl={personAsset}
            disabled={disabled}
            placeholder={t`Select`}
            label={field.name}
            emptyMessage={t`No people found`}
          />
        )

      case 'checkbox':
        return (
          <div className='pt-2'>
            <Switch
              id={controlId}
              checked={value === '1' || value === 'true'}
              onCheckedChange={(checked) => onChange(checked ? '1' : '0')}
              disabled={disabled}
            />
          </div>
        )

      case 'checklist':
        return (
          <ChecklistEditor
            label={field.name}
            value={value}
            onChange={onChange}
            disabled={disabled}
          />
        )

      default:
        return (
          <Input
            id={controlId}
            value={localValue}
            onChange={(e) => handleTextChange(e.target.value)}
            onFocus={handleFocus}
            onBlur={handleBlur}
            disabled={disabled}
            className='h-9'
          />
        )
    }
  }

  return frame(
    renderEditor(),
    field.fieldtype !== 'checklist' && field.fieldtype !== 'user'
  )
}

// Date editor component with blur validation
interface DateEditorProps {
  id?: string
  value: string
  onChange: (value: string) => void
  disabled?: boolean
  onErrorChange: (error: boolean) => void
}

function DateEditor({
  id,
  value,
  onChange,
  disabled,
  onErrorChange,
}: DateEditorProps) {
  const [showError, setShowError] = useState(false)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const onErrorChangeRef = useRef(onErrorChange)
  onErrorChangeRef.current = onErrorChange

  return (
    <div className='space-y-1'>
      <DatePicker
        id={id}
        value={value}
        disabled={disabled}
        onChange={(day) => {
          setShowError(false)
          onErrorChangeRef.current(false)
          if (day !== value) onChangeRef.current(day)
        }}
        onInvalid={(invalid) => {
          setShowError(invalid)
          onErrorChangeRef.current(invalid)
        }}
      />
      {showError && (
        <p className='text-xs text-destructive'>
          <Trans>Invalid date</Trans>
        </p>
      )}
    </div>
  )
}

// Checklist editor component
interface ChecklistEditorProps {
  label: string
  value: string
  onChange: (value: string) => void
  disabled?: boolean
}

function ChecklistEditor({
  label,
  value,
  onChange,
  disabled,
}: ChecklistEditorProps) {
  const [newItemText, setNewItemText] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  // Read again on every render: a repaired item's id comes from its place in
  // the list, so it is the same on each read and a toggle finds that one item.
  const items = checklistItems(value)

  const doneCount = items.filter((item) => item.done).length
  const totalCount = items.length

  // Generate a simple unique ID
  const generateId = () => {
    return Math.random().toString(36).substring(2, 8)
  }

  // Update items and notify parent
  const updateItems = (newItems: EntityChecklistItem[]) => {
    onChange(JSON.stringify(newItems))
  }

  // Toggle item done status
  const toggleItem = (id: string) => {
    const newItems = items.map((item) =>
      item.id === id ? { ...item, done: !item.done } : item
    )
    updateItems(newItems)
  }

  // Add new item
  const addItem = () => {
    if (!newItemText.trim()) return
    const newItems = [
      ...items,
      { id: generateId(), text: newItemText.trim(), done: false },
    ]
    updateItems(newItems)
    setNewItemText('')
    inputRef.current?.focus()
  }

  // Remove item
  const removeItem = (id: string) => {
    const newItems = items.filter((item) => item.id !== id)
    updateItems(newItems)
  }

  // Update item text
  const updateItemText = (id: string, text: string) => {
    const newItems = items.map((item) =>
      item.id === id ? { ...item, text } : item
    )
    updateItems(newItems)
  }

  // Handle key press in new item input
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !isComposing(e)) {
      e.preventDefault()
      addItem()
    }
  }

  return (
    <div className='space-y-2'>
      {/* Progress indicator */}
      {totalCount > 0 && (
        <div className='flex items-center gap-2 text-sm text-muted-foreground'>
          <Progress
            aria-label={label}
            className='min-w-0 flex-1'
            value={(doneCount / totalCount) * 100}
          />
          <span className='tabular-nums'>
            {doneCount}/{totalCount}
          </span>
        </div>
      )}

      {/* Existing items */}
      <div className='space-y-1'>
        {items.map((item) => (
          <div key={item.id} className='flex items-center gap-2 group'>
            <Switch
              checked={item.done}
              onCheckedChange={() => toggleItem(item.id)}
              disabled={disabled}
            />
            <ChecklistItemText
              text={item.text}
              done={item.done}
              disabled={disabled}
              onCommit={(text) => updateItemText(item.id, text)}
            />
            {!disabled && (
              <IconButton
                variant='ghost'
                label={t`Remove item`}
                onClick={() => removeItem(item.id)}
                className='size-6 shrink-0 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100 text-muted-foreground hover:text-destructive transition-opacity'
              >
                <Trash2 className='h-3.5 w-3.5' />
              </IconButton>
            )}
          </div>
        ))}
      </div>

      {/* Add new item */}
      {!disabled && (
        <div className='flex items-center gap-2'>
          <IconButton
            variant='ghost'
            label={t`Add checklist item`}
            onClick={() => {
              if (newItemText.trim()) {
                addItem()
              } else {
                inputRef.current?.focus()
              }
            }}
            className='size-7 -m-1 shrink-0 text-muted-foreground hover:text-foreground'
          >
            <Plus className='h-4 w-4' />
          </IconButton>
          <input
            ref={inputRef}
            type='text'
            value={newItemText}
            onChange={(e) => setNewItemText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t`Add item`}
            className='flex-1 rounded-sm border-none bg-transparent text-sm placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none'
          />
          {newItemText && (
            <Button
              type='button'
              variant='ghost'
              size='sm'
              onClick={addItem}
              className='h-6 px-2 text-xs'
            >
              <Plus className='size-3.5' />
              <Trans>Add</Trans>
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

// One checklist item's text. The value lives here while it is being typed and
// reaches the parent - and so the server - on blur or Enter, not per keystroke.
function ChecklistItemText({
  text,
  done,
  disabled,
  onCommit,
}: {
  text: string
  done: boolean
  disabled?: boolean
  onCommit: (text: string) => void
}) {
  const [draft, setDraft] = useState(text)
  const editingRef = useRef(false)

  useEffect(() => {
    if (!editingRef.current) setDraft(text)
  }, [text])

  const commit = () => {
    editingRef.current = false
    if (draft !== text) onCommit(draft)
  }

  return (
    <input
      type='text'
      value={draft}
      onChange={(e) => {
        editingRef.current = true
        setDraft(e.target.value)
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !isComposing(e)) {
          e.preventDefault()
          e.currentTarget.blur()
        }
      }}
      disabled={disabled}
      className={`flex-1 rounded-sm border-none bg-transparent text-sm focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none ${
        done ? 'line-through text-muted-foreground' : ''
      }`}
    />
  )
}
