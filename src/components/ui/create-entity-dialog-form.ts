// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: Apache-2.0

// What the create dialog's form needs from zod, react-hook-form and ./form,
// loaded when the dialog first opens. Imported here statically and by name,
// so the build keeps only the parts used: a dynamic import('zod') takes the
// whole package, which outweighed the saving on pages that use zod already.
// The messages come in from the dialog, so its wording stays in its own file.

import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'

export { useForm } from 'react-hook-form'
export {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from './form'

export interface CreateEntityMessages {
  required: string
  tooLong: string
  disallowed: string
}

/** The create form's schema, with a boolean for each extra toggle */
export function createEntitySchema(
  toggles: string[],
  disallowed: RegExp,
  messages: CreateEntityMessages
) {
  return z.object({
    name: z
      .string()
      .min(1, messages.required)
      .max(1000, messages.tooLong)
      .refine((value: string) => !disallowed.test(value), {
        message: messages.disallowed,
      }),
    description: z.string().optional(),
    allowSearch: z.boolean(),
    ...Object.fromEntries(toggles.map((name) => [name, z.boolean()])),
  })
}

export function createEntityResolver(
  schema: ReturnType<typeof createEntitySchema>
) {
  return zodResolver(schema)
}
